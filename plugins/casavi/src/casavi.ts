import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { bytes, json, object, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/casavi";

export type CasaviConfig = { apiUrl: string; apiKey: string; apiSecret: string; propertyId: string };

type Attachment = { id: number; name: string; title: string; type: string; size: number; url: string; revision: string };
type Ticket = {
  id: string; number: string; title: string; propertyId: string; unitId: string; contactId: string;
  contactEmail: string; sharedWithContacts: string[]; status: string; modified: string; attachments: Attachment[];
};
type TicketSummary = Pick<Ticket, "id" | "number" | "title" | "propertyId" | "status" | "modified">;

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function reference(value: unknown, label: string): string {
  const result = text(value, 160);
  if (!result || /[\x00-\x1f/?#\\]/u.test(result)) throw new Error("Invalid casavi " + label);
  return result;
}

function integer(value: unknown, label: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new Error("Invalid casavi " + label);
  return result;
}

function email(value: unknown): string {
  const result = text(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new Error("Invalid casavi contact email");
  return result;
}

function timestamp(value: unknown): string {
  const result = text(value, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid casavi timestamp");
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid casavi file name");
  return result;
}

function safeUrl(value: unknown, label: string): string {
  const result = new URL(text(value, 2048));
  if (result.protocol !== "https:" || result.username || result.password) throw new Error("Unsafe casavi " + label + " URL");
  return result.href;
}

function stringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error("Invalid casavi " + label);
  return value.map((entry) => reference(entry, label));
}

export class Casavi implements Records {
  private readonly api: URL;
  private readonly key: string;
  private readonly secret: string;
  private readonly propertyId: string;
  private readonly send: typeof fetch;
  private token?: { value: string; expires: number };

  constructor(config: CasaviConfig, send: typeof fetch = fetch) {
    const api = new URL(config.apiUrl);
    if (api.protocol !== "https:" || api.username || api.password || api.search || api.hash
        || !config.apiKey || config.apiKey.length > 512 || /[\r\n]/.test(config.apiKey)
        || !config.apiSecret || config.apiSecret.length > 512 || /[\r\n]/.test(config.apiSecret)) {
      throw new Error("Invalid casavi configuration");
    }
    api.pathname = api.pathname.replace(/\/+$/, "") + "/";
    this.api = api;
    this.key = config.apiKey;
    this.secret = config.apiSecret;
    this.propertyId = reference(config.propertyId, "property ID");
    this.send = send;
  }

  private target(path: string): URL {
    const result = new URL(path, this.api);
    if (result.origin !== this.api.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe casavi API path");
    return result;
  }

  private async authenticate(): Promise<string> {
    const response = await this.send(this.target("authenticate"), {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ key: this.key, secret: this.secret }), redirect: "error", signal: AbortSignal.timeout(35_000),
    });
    const row = object(await json(response));
    const value = text(row.token, 1024);
    const expires = Date.parse(text(row.expiresAt, 64));
    if (!response.ok || !value || !Number.isFinite(expires) || expires <= Date.now()) throw new Error("casavi authentication failed");
    this.token = { value, expires };
    return value;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const token = this.token && this.token.expires > Date.now() + 60_000 ? this.token.value : await this.authenticate();
    const headers = new Headers(init.headers);
    headers.set("token", token);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send(this.target(path), { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(35_000) });
    if (retry && response.status === 401) {
      await response.body?.cancel();
      this.token = undefined;
      return this.request(path, init, false);
    }
    const seconds = Number(response.headers.get("retry-after"));
    if (retry && (init.method ?? "GET") === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      response = await this.request(path, init, false);
    }
    return response;
  }

  private attachment(value: unknown): Attachment {
    const row = object(value);
    const id = integer(row.id, "attachment ID");
    const name = filename(row.name);
    const title = text(row.title, 255);
    const type = text(row.type, 128).toLowerCase();
    const size = integer(row.size, "attachment size");
    const url = safeUrl(row.url, "attachment");
    if (!title) throw new Error("Invalid casavi attachment");
    const revision = sha256(Buffer.from(JSON.stringify([id, name, title, type, size])));
    return { id, name, title, type, size, url, revision };
  }

  private ticket(value: unknown): Ticket {
    const row = object(value);
    const id = reference(row.id, "ticket ID");
    const propertyId = reference(row.propertyId, "property ID");
    const contactId = reference(row.contactId, "contact ID");
    const sharedWithContacts = stringArray(row.sharedWithContacts, "shared contacts");
    const details = row.attachmentDetails;
    if (propertyId !== this.propertyId || !sharedWithContacts.includes(contactId) || !Array.isArray(details) || details.length > 200) {
      throw new Error("casavi ticket is outside the configured property or contact scope");
    }
    return {
      id, propertyId, contactId, sharedWithContacts, contactEmail: email(row.contactEmail),
      number: text(row.number, 64) || id, title: text(row.title, 255) || id,
      unitId: row.unitId == null ? "" : reference(row.unitId, "unit ID"),
      status: text(row.status, 32), modified: timestamp(row.lastModified),
      attachments: details.map((entry) => this.attachment(entry)),
    };
  }

  private summary(value: unknown): TicketSummary {
    const row = object(value);
    const id = reference(row.id, "ticket ID");
    const propertyId = reference(row.propertyId, "property ID");
    if (propertyId !== this.propertyId) throw new Error("casavi ticket is outside the configured property");
    return {
      id, propertyId, number: text(row.number, 64) || id, title: text(row.title, 255) || id,
      status: text(row.status, 32), modified: timestamp(row.lastModified),
    };
  }

  async verify(): Promise<string> {
    const params = new URLSearchParams({ page: "1", propertyId: this.propertyId });
    const rows = await json(await this.request("tickets?" + params));
    if (!Array.isArray(rows) || rows.length > 25) throw new Error("Invalid casavi ticket list");
    for (const row of rows) this.summary(row);
    return this.propertyId;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Invalid casavi ticket ID");
    return reference(values[0].trim(), "ticket ID");
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid casavi page");
    const params = new URLSearchParams({ page: String(page), propertyId: this.propertyId });
    const value = await json(await this.request("tickets?" + params));
    if (!Array.isArray(value) || value.length > 25) throw new Error("Invalid casavi ticket list");
    const tickets = value.map((entry) => this.summary(entry));
    const links = tickets.map((ticket) => {
      const href = root + "?" + new URLSearchParams({ record: ticket.id });
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>#${escapeHtml(ticket.number)} ${escapeHtml(ticket.title)}</strong><span>${escapeHtml(ticket.status)} · ${escapeHtml(ticket.modified)}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>casavi-Tickets</h2><p>Tickets des fest konfigurierten Objekts ${escapeHtml(this.propertyId)}.</p>
      ${links || "<p>Keine Tickets gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${tickets.length === 25 ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private async current(id: string | number): Promise<Ticket> {
    const expected = reference(String(id), "ticket ID");
    const result = this.ticket(await json(await this.request("tickets/" + encodeURIComponent(expected))));
    if (result.id !== expected) throw new Error("casavi ticket mismatch");
    return result;
  }

  async title(id: string | number) {
    const ticket = await this.current(id);
    return { title: `#${ticket.number} ${ticket.title}`, recipient: ticket.contactEmail };
  }

  async files(id: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid casavi attachment page");
    const ticket = await this.current(id);
    return {
      files: ticket.attachments.filter((entry) => entry.type === "application/pdf" && entry.size <= sourceLimit)
        .map((entry) => ({ id: entry.revision, name: entry.name })),
      hasNext: false,
    };
  }

  private async download(url: string): Promise<Buffer> {
    let target = new URL(safeUrl(url, "attachment"));
    let response: Response | undefined;
    for (let redirects = 0; redirects < 3; redirects++) {
      response = await this.send(target, {
        method: "GET", headers: { Accept: "application/pdf" }, redirect: "manual", signal: AbortSignal.timeout(35_000),
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Invalid casavi storage redirect");
      target = new URL(safeUrl(new URL(location, target).href, "storage redirect"));
    }
    if (!response || [301, 302, 303, 307, 308].includes(response.status)
        || !/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response?.body?.cancel();
      throw new Error("casavi did not return a PDF");
    }
    return pdf(await bytes(response, sourceLimit), sourceLimit);
  }

  async source(id: string | number, selected: string, page: number) {
    if (page !== 1) throw new Error("Invalid casavi attachment page");
    const before = await this.current(id);
    const attachment = before.attachments.find((entry) => entry.revision === selected && entry.type === "application/pdf");
    if (!attachment) throw new Error("casavi attachment changed");
    const content = await this.download(attachment.url);
    if (content.length !== attachment.size) throw new Error("casavi attachment size mismatch");
    const after = await this.current(id);
    if (after.contactId !== before.contactId || after.propertyId !== before.propertyId
        || !after.attachments.some((entry) => entry.revision === selected)) throw new Error("casavi attachment changed during download");
    return { file: { id: selected, name: attachment.name }, pdf: content };
  }

  private document(id: string | number, name: string, hash: string): { id: string; title: string } {
    const ticketId = reference(String(id), "ticket ID");
    const safeName = filename(name);
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid archive hash");
    return {
      id: "blocksign-" + sha256(Buffer.from(ticketId + ":" + hash)).slice(0, 40),
      title: safeName.replace(/\.pdf$/i, "") + " · SHA-256 " + hash,
    };
  }

  private async savedDocument(ticket: Ticket, name: string, hash: string): Promise<boolean> {
    const expected = this.document(ticket.id, name, hash);
    const response = await this.request("documents/" + encodeURIComponent(expected.id));
    if (response.status === 404) {
      await response.body?.cancel();
      return false;
    }
    const row = object(await json(response));
    if (!response.ok || row.id !== expected.id || row.title !== expected.title || !Array.isArray(row.sharedWith)) return false;
    const contacts = row.sharedWith.map((entry) => object(entry));
    return contacts.length === 1 && contacts[0].with === "contact" && contacts[0].contactId === ticket.contactId;
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const ticket = await this.current(id);
    const confirmed = pdf(content, sourceLimit);
    const hash = sha256(confirmed);
    const document = this.document(ticket.id, name, hash);
    if (await this.savedDocument(ticket, name, hash)) return document.id;
    const response = await this.request("documents", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        id: document.id, title: document.title, name: filename(name),
        publishedAt: new Date().toISOString(), contentType: "application/pdf", content: confirmed.toString("base64"),
        sharedWith: [{ with: "contact", contactId: ticket.contactId }],
      }),
    });
    const job = object(await json(response));
    const jobId = reference(job.jobId, "job ID");
    if (!response.ok) throw new Error("casavi rejected the document");
    for (let attempt = 0; attempt < 20; attempt++) {
      const status = object(await json(await this.request("jobs/" + encodeURIComponent(jobId))));
      if (status.completed === true) {
        const documents = object(object(status.results).documents);
        if (!Array.isArray(documents.failed) || documents.failed.length) throw new Error("casavi document import failed");
        if (await this.savedDocument(ticket, name, hash)) return document.id;
        throw new Error("casavi did not confirm the document");
      }
      await sleep(500);
    }
    throw new Error("casavi document import is still pending");
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const ticket = await this.current(id);
    const expected = this.document(ticket.id, name, hash);
    return (!knownId || knownId === expected.id) && this.savedDocument(ticket, name, hash);
  }
}
