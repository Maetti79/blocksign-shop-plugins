import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/business-central";

export type BusinessCentralConfig = {
  tenantId: string; clientId: string; clientSecret: string; environment: string; companyId: string; language?: string;
};

type Quote = {
  id: string; number: string; customer: string; email: string; status: string; modified: string;
};

function guid(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)) {
    throw new Error("Invalid Business Central " + label);
  }
  return value.toLowerCase();
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function email(value: unknown): string {
  const candidate = text(value, 254);
  return /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(candidate) ? candidate : "";
}

function timestamp(value: unknown): string {
  const candidate = text(value, 64);
  if (!candidate || !Number.isFinite(Date.parse(candidate))) throw new Error("Invalid Business Central timestamp");
  return candidate;
}

function filename(value: unknown): string {
  const candidate = text(value, 255);
  if (!candidate || /[\x00-\x1f\\/]/u.test(candidate)) throw new Error("Invalid Business Central file name");
  return candidate;
}

function base64(value: unknown, limit: number): Buffer {
  if (typeof value !== "string" || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("Invalid Business Central attachment encoding");
  }
  return pdf(Buffer.from(value, "base64"), limit);
}

function rows(value: unknown): unknown[] {
  const result = object(value);
  if (!Array.isArray(result.value)) throw new Error("Invalid Business Central result page");
  return result.value;
}

function quote(value: unknown): Quote {
  const row = object(value);
  const status = text(row.status, 32);
  if (!status || !["Draft", "Sent", "Accepted", "Expired"].includes(status)) {
    throw new Error("Invalid Business Central quote status");
  }
  return {
    id: guid(row.id, "quote ID"), number: text(row.number, 64), customer: text(row.customerName, 200),
    email: email(row.email), status, modified: timestamp(row.lastModifiedDateTime),
  };
}

function fileLimit(limit: number): number {
  return Math.ceil(limit / 3) * 4 + 4 * 1024 * 1024;
}

export class BusinessCentral implements Records {
  private readonly config: BusinessCentralConfig;
  private readonly base: URL;
  private readonly tokenUrl: URL;
  private readonly language: string;
  private readonly send: typeof fetch;
  private access?: { token: string; until: number };
  private refreshing?: Promise<string>;

  constructor(config: BusinessCentralConfig, send: typeof fetch = fetch) {
    const tenantId = guid(config.tenantId, "tenant ID");
    const clientId = guid(config.clientId, "client ID");
    const companyId = guid(config.companyId, "company ID");
    const environment = text(config.environment, 80);
    const language = text(config.language ?? "de-DE", 16);
    if (!config.clientSecret || config.clientSecret.length > 2048 || /[\r\n]/.test(config.clientSecret)
        || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(environment)
        || !/^[A-Za-z]{2,3}(?:-[A-Za-z]{2}|-[0-9]{3})?$/.test(language)) {
      throw new Error("Invalid Business Central configuration");
    }
    this.config = { ...config, tenantId, clientId, companyId, environment };
    this.base = new URL(`https://api.businesscentral.dynamics.com/v2.0/${tenantId}/${environment}/api/v2.0/companies(${companyId})/`);
    this.tokenUrl = new URL(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`);
    this.language = language;
    this.send = send;
  }

  private async token(): Promise<string> {
    if (this.access && Date.now() < this.access.until) return this.access.token;
    this.refreshing ??= (async () => {
      const response = await this.send(this.tokenUrl, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(35_000),
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          client_id: this.config.clientId, client_secret: this.config.clientSecret,
          grant_type: "client_credentials", scope: "https://api.businesscentral.dynamics.com/.default",
        }),
      });
      const result = object(await json(response));
      const value = text(result.access_token, 16_384);
      const expires = Number(result.expires_in);
      if (!value || String(result.token_type).toLowerCase() !== "bearer"
          || !Number.isSafeInteger(expires) || expires < 60 || expires > 86_400) {
        throw new Error("Invalid Business Central access token");
      }
      this.access = { token: value, until: Date.now() + (expires - 30) * 1000 };
      return value;
    })().finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + await this.token());
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send(new URL(path, this.base), {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(35_000),
    });
    if (response.status === 401 && retry) {
      await response.body?.cancel();
      this.access = undefined;
      return this.request(path, init, false);
    }
    const method = init.method ?? "GET";
    const seconds = Number(response.headers.get("retry-after"));
    if (retry && method === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      response = await this.request(path, init, false);
    }
    return response;
  }

  async verify(): Promise<string> {
    rows(await json(await this.request("salesQuotes?$select=id&$top=1")));
    return this.config.companyId;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Ambiguous Business Central quote");
    return guid(values[0].trim(), "quote ID");
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid Business Central page");
    const params = new URLSearchParams({
      "$select": "id,number,customerName,email,status,lastModifiedDateTime",
      "$orderby": "lastModifiedDateTime desc", "$top": String(pageSize + 1), "$skip": String((page - 1) * pageSize),
    });
    const list = rows(await json(await this.request("salesQuotes?" + params))).map(quote);
    if (list.length > pageSize + 1) throw new Error("Invalid Business Central result page");
    const more = list.length > pageSize;
    const links = list.slice(0, pageSize).map((item) => {
      const href = root + "?" + new URLSearchParams({ record: item.id });
      const details = [item.customer, item.status, item.email].filter(Boolean).join(" · ");
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>Angebot ${escapeHtml(item.number || item.id)}</strong><span>${escapeHtml(details)}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>Business-Central-Angebote</h2><p>Die zuletzt geänderten Angebote des konfigurierten Unternehmens.</p>
      ${links || "<p>Keine Angebote gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${more ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private async current(id: string | number): Promise<Quote> {
    const expected = guid(String(id), "quote ID");
    const params = new URLSearchParams({ "$select": "id,number,customerName,email,status,lastModifiedDateTime" });
    const result = quote(await json(await this.request(`salesQuotes(${expected})?${params}`)));
    if (result.id !== expected) throw new Error("Business Central quote mismatch");
    return result;
  }

  private revision(item: Quote): string {
    return sha256(Buffer.from(JSON.stringify([item.id, item.number, item.status, item.modified, this.language])));
  }

  async title(id: string | number) {
    const item = await this.current(id);
    return { title: ["Angebot " + (item.number || item.id), item.customer, item.status].filter(Boolean).join(" · "), recipient: item.email };
  }

  async files(id: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid Business Central file page");
    const item = await this.current(id);
    const files = ["Draft", "Sent"].includes(item.status)
      ? [{ id: this.revision(item), name: `Angebot ${filename(item.number || item.id)}.pdf` }] : [];
    return { files, hasNext: false };
  }

  async source(id: string | number, selected: string, page: number) {
    const before = await this.files(id, page);
    const file = before.files.find((entry) => entry.id === selected);
    if (!file) throw new Error("Business Central quote changed");
    const quoteId = guid(String(id), "quote ID");
    const documents = rows(await json(await this.request(`salesQuotes(${quoteId})/pdfDocument`)));
    if (documents.length !== 1) throw new Error("Missing Business Central quote PDF");
    const documentId = guid(object(documents[0]).id, "PDF ID");
    const response = await this.request(`salesQuotes(${quoteId})/pdfDocument(${documentId})/content`, {
      headers: { Accept: "application/pdf", "Accept-Language": this.language },
    });
    if (!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new Error("Business Central did not return a PDF");
    }
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    const after = await this.files(id, page);
    if (after.files.length !== 1 || after.files[0].id !== selected) throw new Error("Business Central quote changed during PDF generation");
    return { file, pdf: content };
  }

  private attachment(value: unknown, expectedParent: string, expectedName: string) {
    const row = object(value);
    const size = Number(row.byteSize);
    if (guid(row.parentId, "attachment parent") !== expectedParent || filename(row.fileName) !== expectedName
        || row.parentType !== "Sales Quote" || !Number.isSafeInteger(size) || size < 1 || size > archiveLimit) {
      throw new Error("Invalid Business Central document attachment");
    }
    return { id: guid(row.id, "attachment ID"), size, content: row.attachmentContent };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const quoteId = guid(String(id), "quote ID");
    await this.current(quoteId);
    const safeName = filename(name);
    const confirmed = pdf(content, archiveLimit);
    const response = await this.request("documentAttachments", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: safeName, byteSize: confirmed.length, attachmentContent: confirmed.toString("base64"),
        parentType: "Sales Quote", parentId: quoteId, documentFlowSales: false,
      }),
    });
    const saved = this.attachment(JSON.parse((await bytes(response, fileLimit(archiveLimit))).toString("utf8")), quoteId, safeName);
    if (response.status !== 201 || saved.size !== confirmed.length
        || saved.content !== undefined && sha256(base64(saved.content, archiveLimit)) !== sha256(confirmed)) {
      throw new Error("Unconfirmed Business Central document attachment");
    }
    return saved.id;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const quoteId = guid(String(id), "quote ID");
    await this.current(quoteId);
    const safeName = filename(name);
    const filter = `parentId eq ${quoteId} and fileName eq '${safeName.replaceAll("'", "''")}'`;
    const params = new URLSearchParams({
      "$filter": filter, "$select": "id,parentId,fileName,byteSize,parentType", "$top": "2",
    });
    const matches = rows(await json(await this.request("documentAttachments?" + params)));
    if (matches.length !== 1) return false;
    const summary = this.attachment(matches[0], quoteId, safeName);
    if (knownId && summary.id !== guid(knownId, "attachment ID")) return false;
    const detail = this.attachment(JSON.parse((await bytes(
      await this.request(`documentAttachments(${summary.id})?$select=id,parentId,fileName,byteSize,parentType,attachmentContent`),
      fileLimit(archiveLimit),
    )).toString("utf8")), quoteId, safeName);
    if (detail.id !== summary.id || detail.size !== summary.size) return false;
    return sha256(base64(detail.content, archiveLimit)) === hash;
  }
}
