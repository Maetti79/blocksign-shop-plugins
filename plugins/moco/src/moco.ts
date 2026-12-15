import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/moco";
export type MocoConfig = { baseUrl: string; apiKey: string };

type Offer = {
  id: string; identifier: string; title: string; status: string; company: string;
  recipient: string; approvalId: string; updated: string;
};
type Attachment = { id: string; title: string };

function numeric(value: unknown, label: string): string {
  const result = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(result)) throw new Error("Invalid MOCO " + label);
  return result;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function email(value: unknown): string {
  const result = text(value, 254);
  return /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(result) ? result : "";
}

function timestamp(value: unknown): string {
  const result = text(value, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid MOCO timestamp");
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result) || result === "." || result === "..") {
    throw new Error("Invalid MOCO file name");
  }
  return result;
}

function offer(value: unknown, requireAssignment = true): Offer {
  const row = object(value);
  const approval = row.customer_approval && typeof row.customer_approval === "object" && !Array.isArray(row.customer_approval)
    ? object(row.customer_approval) : {};
  const company = object(row.company);
  const status = text(row.status, 32);
  if (!['created', 'sent', 'accepted', 'partially_billed', 'billed', 'archived'].includes(status)) {
    throw new Error("Invalid MOCO offer status");
  }
  const recipient = email(approval.customer_email);
  if (requireAssignment && !recipient) throw new Error("MOCO offer has no assigned customer approval email");
  return {
    id: numeric(row.id, "offer ID"), identifier: filename(row.identifier), title: text(row.title, 300),
    status, company: text(company.name, 300), recipient,
    approvalId: recipient ? numeric(approval.id, "customer approval ID") : "", updated: timestamp(row.updated_at),
  };
}

function attachment(value: unknown): Attachment {
  const row = object(value);
  timestamp(row.created_at);
  timestamp(row.updated_at);
  return { id: numeric(row.id, "attachment ID"), title: filename(row.title) };
}

export class Moco implements Records {
  private readonly api: URL;
  private readonly apiKey: string;
  private readonly send: typeof fetch;

  constructor(config: MocoConfig, send: typeof fetch = fetch) {
    const api = new URL(config.baseUrl);
    if (api.protocol !== "https:" || !api.hostname.endsWith(".mocoapp.com")
        || api.username || api.password || api.search || api.hash
        || !config.apiKey || config.apiKey.length > 4096 || /[\r\n]/.test(config.apiKey)) {
      throw new Error("Invalid MOCO configuration");
    }
    api.pathname = api.pathname.replace(/\/+$/, "") + "/";
    if (api.pathname !== "/api/v1/") throw new Error("Invalid MOCO API URL");
    this.api = api;
    this.apiKey = config.apiKey;
    this.send = send;
  }

  namespace(): string { return this.api.origin; }

  private target(path: string): URL {
    if (!path || path.startsWith("/") || path.includes("\\")) throw new Error("Unsafe MOCO API path");
    const result = new URL(path, this.api);
    if (result.origin !== this.api.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe MOCO API path");
    return result;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Token token=" + this.apiKey);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const response = await this.send(this.target(path), {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(35_000),
    });
    const seconds = Number(response.headers.get("retry-after"));
    if (retry && (init.method ?? "GET") === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      return this.request(path, init, false);
    }
    return response;
  }

  async verify(): Promise<string> {
    const session = object(await json(await this.request("session")));
    numeric(session.id, "user ID");
    const uuid = text(session.uuid, 36);
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid)) throw new Error("Invalid MOCO user UUID");
    return uuid.toLowerCase();
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Ambiguous MOCO offer");
    return numeric(values[0].trim(), "offer ID");
  }

  private async current(value: string | number): Promise<Offer> {
    const expected = numeric(value, "offer ID");
    const result = offer(await json(await this.request("offers/" + expected)));
    if (result.id !== expected) throw new Error("Unexpected MOCO offer");
    return result;
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid MOCO page");
    const params = new URLSearchParams({ page: String(page), per_page: String(pageSize), sort_by: "updated_at desc" });
    const result = await json(await this.request("offers?" + params));
    if (!Array.isArray(result) || result.length > pageSize) throw new Error("Invalid MOCO offer page");
    const rows = result.map((entry) => offer(entry, false));
    const links = rows.map((item) => {
      const href = root + "?" + new URLSearchParams({ record: item.id });
      const details = [item.company, item.status, item.recipient || "keine Kundenfreigabe-E-Mail"].filter(Boolean).join(" · ");
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>${escapeHtml(item.identifier)}</strong><span>${escapeHtml(details)}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>MOCO-Angebote</h2><p>Die zuletzt geänderten Angebote des konfigurierten Kontos.</p>
      ${links || "<p>Keine Angebote gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${rows.length === pageSize ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private revision(item: Offer): string {
    return sha256(Buffer.from(JSON.stringify([item.id, item.identifier, item.status, item.approvalId, item.recipient, item.updated])));
  }

  async title(value: string | number) {
    const item = await this.current(value);
    return { title: [item.identifier, item.title, item.company, item.status].filter(Boolean).join(" · "), recipient: item.recipient };
  }

  async files(value: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid MOCO file page");
    const item = await this.current(value);
    return { files: [{ id: this.revision(item), name: item.identifier + ".pdf" }], hasNext: false };
  }

  async source(value: string | number, selected: string, page: number) {
    const before = await this.files(value, page);
    const file = before.files.find((entry) => entry.id === selected);
    if (!file) throw new Error("MOCO offer changed");
    const id = numeric(value, "offer ID");
    const response = await this.request(`offers/${id}.pdf`, { headers: { Accept: "application/pdf" } });
    if (!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new Error("MOCO did not return a PDF");
    }
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    const after = await this.files(value, page);
    if (after.files.length !== 1 || after.files[0].id !== selected) throw new Error("MOCO offer changed during PDF generation");
    return { file, pdf: content };
  }

  private storedName(name: string, hash: string): string {
    const safeName = filename(name);
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid archive hash");
    const stem = safeName.replace(/\.pdf$/i, "").slice(0, 180);
    return filename(`${stem}-${hash}.pdf`);
  }

  private async attachments(value: string | number): Promise<Attachment[]> {
    const id = numeric(value, "offer ID");
    await this.current(id);
    const result = await json(await this.request(`offers/${id}/attachments`));
    if (!Array.isArray(result) || result.length > 1000) throw new Error("Invalid MOCO attachment list");
    return result.map(attachment);
  }

  async archive(value: string | number, name: string, content: Buffer): Promise<string> {
    const id = numeric(value, "offer ID");
    await this.current(id);
    const confirmed = pdf(content, archiveLimit);
    const savedName = this.storedName(name, sha256(confirmed));
    const response = await this.request(`offers/${id}/attachments`, {
      method: "POST",
      body: JSON.stringify({ attachment: { filename: savedName, base64: confirmed.toString("base64") } }),
    });
    const saved = attachment(await json(response));
    if (response.status !== 201 || saved.title !== savedName) throw new Error("Unconfirmed MOCO attachment");
    return saved.id;
  }

  async findArchive(value: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const savedName = this.storedName(name, hash);
    const matches = (await this.attachments(value)).filter((entry) => entry.title === savedName);
    if (matches.length !== 1) return false;
    return knownId === undefined || matches[0].id === numeric(knownId, "attachment ID");
  }
}
