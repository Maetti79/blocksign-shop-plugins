import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/erpnext";

const kinds = {
  quotation: { doctype: "Quotation", label: "Angebot", party: "party_name" },
  "sales-order": { doctype: "Sales Order", label: "Verkaufsauftrag", party: "customer_name" },
} as const;

type Kind = keyof typeof kinds;
type RecordRef = { type: Kind; name: string; doctype: string; label: string; party: string };
export type FrappeConfig = { baseUrl: string; apiKey: string; apiSecret: string; printFormat?: string };

function safeText(value: unknown, maximum = 512): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function documentName(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 140 || /[\x00-\x1f:<>"]/u.test(value)) {
    throw new Error("Invalid ERPNext document name");
  }
  return value.trim();
}

function parseRecord(value: string | number): RecordRef {
  const [type, ...parts] = String(value).split(":");
  if (parts.length !== 1 || !(type in kinds)) throw new Error("Invalid ERPNext record");
  const config = kinds[type as Kind];
  return { type: type as Kind, name: documentName(parts[0]), ...config };
}

function formatDate(value: unknown): string {
  const match = typeof value === "string" && /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
}

function privatePath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/private/files/") || value.includes("..")
      || /[\x00-\x1f\\?#]/u.test(value)) throw new Error("Invalid private file URL");
  return value;
}

function fileId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9._ -]{1,140}$/.test(value)) throw new Error("Invalid File ID");
  return value;
}

function isPrivate(value: unknown): boolean {
  return value === 1 || value === true || value === "1";
}

export class ErpNext implements Records {
  private readonly base: URL;
  private readonly token: string;
  private readonly printFormat: string;
  private readonly send: typeof fetch;

  constructor(config: FrappeConfig, send: typeof fetch = fetch) {
    const base = new URL(config.baseUrl);
    const local = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
    if ((!local && base.protocol !== "https:") || base.pathname !== "/" || base.search || base.hash
        || base.username || base.password || !config.apiKey || !config.apiSecret
        || /[\s:]/.test(config.apiKey) || /[\s:]/.test(config.apiSecret)) throw new Error("Invalid Frappe configuration");
    const printFormat = (config.printFormat ?? "Standard").trim();
    if (!printFormat || printFormat.length > 140 || /[\x00-\x1f]/u.test(printFormat)) throw new Error("Invalid print format");
    this.base = base;
    this.token = `token ${config.apiKey}:${config.apiSecret}`;
    this.printFormat = printFormat;
    this.send = send;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", this.token);
    headers.set("Accept", headers.get("Accept") ?? "application/json");
    for (let attempt = 0; ; attempt++) {
      const response = await this.send(new URL(path, this.base), {
        ...init, headers, redirect: "error", signal: AbortSignal.timeout(35_000),
      });
      const method = init.method ?? "GET";
      const seconds = Number(response.headers.get("retry-after"));
      if (response.status !== 429 || attempt || method !== "GET" || !Number.isFinite(seconds) || seconds < 0 || seconds > 10) {
        return response;
      }
      await response.body?.cancel();
      await sleep(seconds * 1000);
    }
  }

  private async data(path: string): Promise<unknown> {
    return json(await this.request(path));
  }

  async verifyUser(): Promise<string> {
    const result = object(await this.data("api/method/frappe.auth.get_logged_user"));
    const user = safeText(result.message, 254);
    if (!user || user === "Guest") throw new Error("Frappe API user not authenticated");
    return user;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Ambiguous ERPNext record");
    const ref = parseRecord(values[0]);
    return `${ref.type}:${ref.name}`;
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const type = (fields?.get("type") ?? "quotation") as Kind;
    const query = fields?.get("query")?.trim() ?? "";
    const page = Number(fields?.get("page") ?? "1");
    if (!(type in kinds) || query.length > 100 || /[\x00-\x1f]/u.test(query)
        || !Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid ERPNext search");
    const makeForm = (body: string, hidden: Record<string, string> = {}) => form(root + "/action", session, "lookup", body, hidden);
    const controls = `<section><h2>ERP-Dokument suchen</h2>${makeForm(`
      <div class="filters"><label>Dokumentart<select name="type">
        <option value="quotation"${type === "quotation" ? " selected" : ""}>Angebote</option>
        <option value="sales-order"${type === "sales-order" ? " selected" : ""}>Verkaufsaufträge</option>
      </select></label><label>Nummer oder Kunde (optional)<input name="query" maxlength="100" value="${escapeHtml(query)}"></label></div>
      <p><button>Suchen</button></p>`)}</section>`;
    if (!fields) return controls;
    const config = kinds[type];
    const names = ["name", config.party, "customer_name", "transaction_date", "status", "modified", "docstatus"];
    const params = new URLSearchParams({
      fields: JSON.stringify([...new Set(names)]),
      filters: JSON.stringify([[config.doctype, "docstatus", "=", 1]]),
      order_by: "modified desc", limit_start: String((page - 1) * pageSize), limit_page_length: String(pageSize + 1),
    });
    if (query) params.set("or_filters", JSON.stringify([
      [config.doctype, "name", "like", `%${query}%`], [config.doctype, config.party, "like", `%${query}%`],
    ]));
    const result = object(await this.data(`api/resource/${encodeURIComponent(config.doctype)}?${params}`));
    if (!Array.isArray(result.data) || result.data.length > pageSize + 1) throw new Error("Invalid ERPNext result page");
    const more = result.data.length > pageSize;
    const rows = result.data.slice(0, pageSize).map((value) => {
      const row = object(value);
      const name = documentName(row.name);
      if (row.docstatus !== 1) throw new Error("Unexpected ERPNext draft");
      const record = `${type}:${name}`;
      const href = root + "?" + new URLSearchParams({ record });
      const details = [safeText(row[config.party]), formatDate(row.transaction_date), safeText(row.status)].filter(Boolean).join(" · ");
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>${escapeHtml(config.label)} ${escapeHtml(name)}</strong><span>${escapeHtml(details)}</span></a>`;
    });
    const pager = (caption: string, target: number) => makeForm(`<button>${caption}</button>`, { type, query, page: String(target) });
    return `${controls}<section><h2>Suchergebnisse</h2>${rows.join("") || "<p>Keine passenden Dokumente gefunden.</p>"}
      <nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""} Seite ${page} ${more ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private async document(record: string | number): Promise<{ ref: RecordRef; doc: Record<string, unknown> }> {
    const ref = parseRecord(record);
    const result = object(await this.data(`api/resource/${encodeURIComponent(ref.doctype)}/${encodeURIComponent(ref.name)}`));
    const doc = object(result.data);
    if (documentName(doc.name) !== ref.name || doc.doctype !== undefined && doc.doctype !== ref.doctype
        || !Number.isInteger(doc.docstatus) || !safeText(doc.modified, 64)) throw new Error("Unexpected ERPNext document");
    return { ref, doc };
  }

  private sendable(doc: Record<string, unknown>): boolean {
    const status = safeText(doc.status, 100).toLowerCase();
    return doc.docstatus === 1 && !["cancelled", "closed", "completed", "lost", "expired", "ordered"].includes(status);
  }

  private revision(record: string | number, doc: Record<string, unknown>): string {
    return sha256(Buffer.from(JSON.stringify([String(record), doc.modified, doc.docstatus, doc.status, this.printFormat])));
  }

  async title(record: string | number) {
    const { ref, doc } = await this.document(record);
    const party = safeText(doc[ref.party]) || safeText(doc.customer_name);
    const title = [ref.label + " " + ref.name, party, formatDate(doc.transaction_date), safeText(doc.status)].filter(Boolean).join(" · ");
    const recipient = safeText(doc.contact_email, 254);
    return { title, recipient: /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(recipient) ? recipient : "" };
  }

  async files(record: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid ERPNext page");
    const { ref, doc } = await this.document(record);
    const files = this.sendable(doc) ? [{ id: this.revision(record, doc), name: `${ref.label} ${ref.name}.pdf` }] : [];
    return { files, hasNext: false };
  }

  async source(record: string | number, selected: string, page: number) {
    const before = await this.files(record, page);
    const file = before.files.find((entry) => entry.id === selected);
    if (!file) throw new Error("ERPNext document changed");
    const ref = parseRecord(record);
    const params = new URLSearchParams({ doctype: ref.doctype, name: ref.name, format: this.printFormat, no_letterhead: "0" });
    const response = await this.request(`api/method/frappe.utils.print_format.download_pdf?${params}`, { headers: { Accept: "application/pdf" } });
    const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (response.status !== 200 || contentType !== "application/pdf") {
      await response.body?.cancel();
      throw new Error("ERPNext did not return a PDF");
    }
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    const after = await this.files(record, page);
    if (after.files.length !== 1 || after.files[0].id !== selected) throw new Error("ERPNext document changed during print");
    return { file, pdf: content };
  }

  async archive(record: string | number, name: string, content: Buffer): Promise<string> {
    const { ref } = await this.document(record);
    const body = new FormData();
    body.set("doctype", ref.doctype);
    body.set("docname", ref.name);
    body.set("folder", "Home/Attachments");
    body.set("is_private", "1");
    body.set("file", new Blob([new Uint8Array(pdf(content, sourceLimit))], { type: "application/pdf" }), name);
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      response = await this.request("api/method/upload_file", { method: "POST", body });
      const seconds = Number(response.headers.get("retry-after"));
      if (response.status !== 429 || attempt || !Number.isFinite(seconds) || seconds < 0 || seconds > 10) break;
      await response.body?.cancel();
      await sleep(seconds * 1000);
    }
    const result = object(await json(response));
    const uploaded = object(result.message);
    if (response.status !== 200 || fileId(uploaded.name).length === 0 || uploaded.file_name !== name
        || uploaded.attached_to_doctype !== ref.doctype || uploaded.attached_to_name !== ref.name
        || !isPrivate(uploaded.is_private)) throw new Error("Unconfirmed ERPNext file upload");
    privatePath(uploaded.file_url);
    return fileId(uploaded.name);
  }

  async findArchive(record: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const ref = parseRecord(record);
    const filters: unknown[][] = [
      ["File", "attached_to_doctype", "=", ref.doctype], ["File", "attached_to_name", "=", ref.name],
      ["File", "file_name", "=", name], ["File", "is_private", "=", 1],
    ];
    if (knownId) filters.push(["File", "name", "=", fileId(knownId)]);
    const params = new URLSearchParams({
      fields: JSON.stringify(["name", "file_name", "file_url", "is_private", "attached_to_doctype", "attached_to_name"]),
      filters: JSON.stringify(filters), limit_page_length: "2",
    });
    const result = object(await this.data(`api/resource/File?${params}`));
    if (!Array.isArray(result.data) || result.data.length !== 1) return false;
    const row = object(result.data[0]);
    const actualId = fileId(row.name);
    if ((knownId && actualId !== fileId(knownId)) || row.file_name !== name
        || row.attached_to_doctype !== ref.doctype || row.attached_to_name !== ref.name || !isPrivate(row.is_private)) return false;
    const path = privatePath(row.file_url);
    const response = await this.request(path, { headers: { Accept: "application/pdf" } });
    if (response.status !== 200) {
      await response.body?.cancel();
      return false;
    }
    return sha256(pdf(await bytes(response, sourceLimit), sourceLimit)) === hash;
  }

}
