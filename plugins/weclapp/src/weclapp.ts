import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/weclapp";

export type WeclappConfig = { apiUrl: string; apiToken: string };

type Quotation = {
  id: string; number: string; version: string; quotationVersion: number; modified: number;
  customerId: string; status: string; recipient: string; revision: string;
};
type Document = {
  id: string; name: string; size: number; mediaType: string; modified: number; description: string;
};

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function identifier(value: unknown, label: string): string {
  const result = text(String(value ?? ""), 20);
  if (!/^[1-9][0-9]{0,19}$/.test(result)) throw new Error("Invalid weclapp " + label);
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid weclapp file name");
  return result;
}

function integer(value: unknown, label: string, maximum = Number.MAX_SAFE_INTEGER): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0 || result > maximum) throw new Error("Invalid weclapp " + label);
  return result;
}

function resultRows(value: unknown): unknown[] {
  const result = object(value).result;
  if (!Array.isArray(result)) throw new Error("Invalid weclapp collection");
  return result;
}

function recipient(value: unknown): string {
  if (value == null) return "";
  const addresses = text(object(value).toAddresses, 1000).split(/[;,]/).map((entry) => entry.trim()).filter(Boolean);
  if (addresses.length !== 1) return "";
  const email = addresses[0].toLowerCase();
  return /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email) ? email : "";
}

export class Weclapp implements Records {
  private readonly api: URL;
  private readonly token: string;
  private readonly send: typeof fetch;

  constructor(config: WeclappConfig, send: typeof fetch = fetch) {
    const api = new URL(config.apiUrl);
    const token = text(config.apiToken, 2048);
    if (api.protocol !== "https:" || !/^[a-z0-9][a-z0-9-]{0,62}\.weclapp\.com$/i.test(api.hostname)
        || api.port || api.pathname !== "/webapp/api/v2/" || api.search || api.hash || api.username || api.password
        || !token || /[\r\n]/.test(token)) throw new Error("Invalid weclapp configuration");
    this.api = api;
    this.token = token;
    this.send = send;
  }

  private target(path: string): URL {
    const result = new URL(path, this.api);
    if (result.origin !== this.api.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe weclapp API path");
    return result;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("AuthenticationToken", this.token);
    headers.set("User-Agent", "BlockSign-weclapp/0.1.0");
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    const method = init.method ?? "GET";
    let response = await this.send(this.target(path), {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(65_000),
    });
    const retryAfter = response.headers.get("retry-after");
    const seconds = retryAfter == null ? 1 : Number(retryAfter);
    if (retry && method === "GET" && response.status === 429 && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      response = await this.request(path, init, false);
    }
    return response;
  }

  private quotation(value: unknown): Quotation {
    const row = object(value);
    const id = identifier(row.id, "quotation ID");
    const number = text(row.quotationNumber, 30);
    const version = text(row.version, 128);
    const quotationVersion = integer(row.quotationVersion, "quotation version", 1_000_000);
    const modified = integer(row.lastModifiedDate, "quotation timestamp");
    const customerId = identifier(row.customerId, "customer ID");
    const status = text(row.status, 64);
    if (!number || !version || !status || row.activeVersion !== true || row.template === true) {
      throw new Error("Invalid or inactive weclapp quotation");
    }
    const revision = sha256(Buffer.from(JSON.stringify([id, number, version, quotationVersion, modified, customerId])));
    return { id, number, version, quotationVersion, modified, customerId, status, recipient: recipient(row.recordEmailAddresses), revision };
  }

  private document(value: unknown): Document {
    const row = object(value);
    const id = identifier(row.id, "document ID");
    const name = filename(row.name);
    const size = integer(row.documentSize, "document size", 2_147_483_647);
    const mediaType = text(row.mediaType, 255).toLowerCase();
    const modified = integer(row.lastModifiedDate, "document timestamp");
    const description = text(row.description, 4000);
    if (size < 1 || !mediaType) throw new Error("Invalid weclapp document");
    return { id, name, size, mediaType, modified, description };
  }

  async verify(): Promise<string> {
    const params = new URLSearchParams({ pageSize: "1", page: "1", sort: "-lastModifiedDate" });
    const rows = resultRows(await json(await this.request("quotation?" + params)));
    if (rows.length > 1) throw new Error("Invalid weclapp quotation page");
    if (rows.length) this.quotation(rows[0]);
    return this.api.hostname;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Invalid weclapp quotation ID");
    return identifier(values[0].trim(), "quotation ID");
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid weclapp page");
    const params = new URLSearchParams({ pageSize: String(pageSize), page: String(page), sort: "-lastModifiedDate" });
    const rows = resultRows(await json(await this.request("quotation?" + params)));
    if (rows.length > pageSize) throw new Error("Invalid weclapp quotation page");
    const quotations = rows.map((entry) => this.quotation(entry));
    const links = quotations.map((entry) => {
      const href = root + "?" + new URLSearchParams({ record: entry.id });
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>${escapeHtml(entry.number)}</strong><span>${escapeHtml(entry.status)} · ${new Date(entry.modified).toISOString()}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>weclapp-Angebote</h2><p>Aktive Angebote, auf die der API-Benutzer Zugriff hat.</p>
      ${links || "<p>Keine Angebote gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${quotations.length === pageSize ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private async current(id: string | number): Promise<Quotation> {
    const expected = identifier(id, "quotation ID");
    const quotation = this.quotation(await json(await this.request(`quotation/id/${expected}`)));
    if (quotation.id !== expected) throw new Error("weclapp quotation mismatch");
    return quotation;
  }

  async title(id: string | number) {
    const quotation = await this.current(id);
    return { title: `${quotation.number} · Version ${quotation.quotationVersion}`, recipient: quotation.recipient };
  }

  async files(id: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid weclapp document page");
    const quotation = await this.current(id);
    return { files: [{ id: quotation.revision, name: `${quotation.number}.pdf` }], hasNext: false };
  }

  private async download(path: string, limit: number): Promise<Buffer> {
    const response = await this.request(path, { headers: { Accept: "application/pdf" } });
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/^application\/pdf(?:;|$)/i.test(contentType) && !/^application\/octet-stream(?:;|$)/i.test(contentType)) {
      await response.body?.cancel();
      throw new Error("weclapp did not return a PDF");
    }
    return pdf(await bytes(response, limit), limit);
  }

  async source(id: string | number, selected: string, page: number) {
    if (page !== 1) throw new Error("Invalid weclapp document page");
    const before = await this.current(id);
    if (selected !== before.revision) throw new Error("weclapp quotation changed");
    const content = await this.download(`quotation/id/${before.id}/downloadLatestQuotationPdf`, sourceLimit);
    const after = await this.current(before.id);
    if (after.revision !== selected) throw new Error("weclapp quotation changed during download");
    return { file: { id: selected, name: `${before.number}.pdf` }, pdf: content };
  }

  private async documents(quotationId: string): Promise<Document[]> {
    const collected: Document[] = [];
    for (let page = 1; page <= 50; page++) {
      const params = new URLSearchParams({
        entityName: "quotation", entityId: quotationId, pageSize: String(pageSize), page: String(page), sort: "-lastModifiedDate",
      });
      const rows = resultRows(await json(await this.request("document?" + params)));
      if (rows.length > pageSize) throw new Error("Invalid weclapp document page");
      collected.push(...rows.map((entry) => this.document(entry)));
      if (rows.length < pageSize) return collected;
    }
    throw new Error("Too many weclapp documents to verify safely");
  }

  private async matches(quotationId: string, name: string, hash: string, knownId?: string): Promise<Document | undefined> {
    const documents = await this.documents(quotationId);
    const candidates = documents.filter((entry) => entry.name === name && entry.mediaType === "application/pdf"
      && (!knownId || entry.id === knownId));
    for (const candidate of candidates) {
      const content = await this.download(`document/id/${candidate.id}/download`, archiveLimit);
      if (content.length === candidate.size && sha256(content) === hash) return candidate;
    }
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const quotation = await this.current(id);
    const safeName = filename(name);
    const confirmed = pdf(content, archiveLimit);
    const hash = sha256(confirmed);
    const existing = await this.matches(quotation.id, safeName, hash);
    if (existing) return existing.id;
    const params = new URLSearchParams({
      entityName: "quotation", entityId: quotation.id, name: safeName,
      description: `BlockSign evidence · SHA-256 ${hash}`, documentType: "QUOTATION",
    });
    const response = await this.request("document/upload?" + params, {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/pdf" }, body: new Uint8Array(confirmed),
    });
    const saved = this.document(object(await json(response)).result);
    if (!response.ok || saved.name !== safeName || saved.size !== confirmed.length || saved.mediaType !== "application/pdf"
        || !saved.description.includes(hash)) throw new Error("Unconfirmed weclapp document upload");
    const verified = await this.matches(quotation.id, safeName, hash, saved.id);
    if (!verified) throw new Error("weclapp document is not assigned to the source quotation");
    return saved.id;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const quotation = await this.current(id);
    const expectedId = knownId ? identifier(knownId, "document ID") : undefined;
    return Boolean(await this.matches(quotation.id, filename(name), hash, expectedId));
  }
}
