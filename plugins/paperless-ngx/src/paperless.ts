import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/paperless-ngx";
export type PaperlessConfig = { apiUrl: string; apiToken: string };

type PaperlessDocument = {
  id: string; title: string; filename: string; checksum: string; modified: string; revision: string;
};
type PaperlessVersion = { id: string; checksum: string; label: string };

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function identifier(value: unknown, label: string): string {
  const result = String(value ?? "");
  if (!/^[1-9][0-9]{0,9}$/.test(result)) throw new Error("Invalid Paperless-ngx " + label);
  return result;
}

function checksum(value: unknown): string {
  const result = text(value, 64).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(result)) throw new Error("Invalid Paperless-ngx checksum");
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid Paperless-ngx file name");
  return result;
}

function timestamp(value: unknown): string {
  const result = text(value, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid Paperless-ngx timestamp");
  return result;
}

function taskId(value: unknown): string {
  const result = text(value, 36).toLowerCase();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(result)) {
    throw new Error("Invalid Paperless-ngx task ID");
  }
  return result;
}

export class Paperless implements Records {
  private readonly base: URL;
  private readonly token: string;
  private readonly send: typeof fetch;

  constructor(config: PaperlessConfig, send: typeof fetch = fetch) {
    const base = new URL(config.apiUrl);
    const token = text(config.apiToken, 2048);
    if (base.protocol !== "https:" || base.search || base.hash || base.username || base.password
        || !base.pathname.endsWith("/") || !token || /[\r\n]/.test(token)) {
      throw new Error("Invalid Paperless-ngx configuration");
    }
    this.base = base;
    this.token = token;
    this.send = send;
  }

  private target(path: string): URL {
    const target = new URL("api/" + path, this.base);
    if (target.origin !== this.base.origin || !target.pathname.startsWith(this.base.pathname + "api/")
        || target.username || target.password || target.hash) throw new Error("Unsafe Paperless-ngx API path");
    return target;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Token " + this.token);
    if (!headers.has("Accept")) headers.set("Accept", "application/json; version=10");
    const method = init.method ?? "GET";
    let response = await this.send(this.target(path), {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(65_000),
    });
    const seconds = Number(response.headers.get("retry-after") ?? "1");
    if (retry && method === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      response = await this.request(path, init, false);
    }
    return response;
  }

  private document(value: unknown, requireChange = true): PaperlessDocument {
    const row = object(value);
    const id = identifier(row.id, "document ID");
    const title = text(row.title, 1024);
    const original = filename(row.original_file_name ?? `${title || id}.pdf`);
    const digest = checksum(row.checksum);
    const modified = timestamp(row.modified);
    if (!title || text(row.mime_type, 255).toLowerCase() !== "application/pdf"
        || (requireChange && row.user_can_change !== true)) throw new Error("Paperless-ngx document is unavailable");
    const revision = sha256(Buffer.from(JSON.stringify([id, digest, modified])));
    return { id, title, filename: original, checksum: digest, modified, revision };
  }

  private async current(id: string | number): Promise<PaperlessDocument> {
    const expected = identifier(id, "document ID");
    const fields = "id,title,mime_type,checksum,modified,original_file_name,user_can_change";
    const response = await this.request(`documents/${expected}/?full_perms=true&fields=${encodeURIComponent(fields)}`);
    const document = this.document(await json(response));
    if (document.id !== expected) throw new Error("Paperless-ngx document mismatch");
    return document;
  }

  async verify(): Promise<string> {
    const response = await this.request("documents/?page=1&page_size=1&full_perms=true&fields=id,title,mime_type,checksum,modified,original_file_name,user_can_change");
    const body = object(await json(response));
    if (response.headers.get("x-api-version") !== "10" || !Array.isArray(body.results) || body.results.length > 1) {
      throw new Error("Paperless-ngx API version 10 is required");
    }
    return this.base.hostname;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Invalid Paperless-ngx document ID");
    return identifier(values[0].trim(), "document ID");
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid Paperless-ngx page");
    const query = new URLSearchParams({
      page: String(page), page_size: String(pageSize), ordering: "-modified", full_perms: "true",
      fields: "id,title,mime_type,checksum,modified,original_file_name,user_can_change",
    });
    const body = object(await json(await this.request("documents/?" + query)));
    if (!Array.isArray(body.results) || body.results.length > pageSize) throw new Error("Invalid Paperless-ngx document page");
    const documents = body.results
      .filter((entry) => {
        const row = object(entry);
        return text(row.mime_type, 255).toLowerCase() === "application/pdf" && row.user_can_change === true;
      })
      .map((entry) => this.document(entry));
    const links = documents.map((entry) => {
      const href = root + "?" + new URLSearchParams({ record: entry.id });
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>${escapeHtml(entry.title)}</strong><span>${escapeHtml(entry.filename)} · ${escapeHtml(entry.modified)}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>Paperless-ngx-Dokumente</h2><p>Beschreibbare PDF-Dokumente, die der API-Benutzer sehen darf.</p>
      ${links || "<p>Keine geeigneten PDF-Dokumente gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${body.next ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  async title(id: string | number): Promise<string> {
    return (await this.current(id)).title;
  }

  async files(id: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid Paperless-ngx document page");
    const document = await this.current(id);
    return { files: [{ id: document.revision, name: document.filename }], hasNext: false };
  }

  async source(id: string | number, selected: string, page: number) {
    if (page !== 1) throw new Error("Invalid Paperless-ngx document page");
    const before = await this.current(id);
    if (selected !== before.revision) throw new Error("Paperless-ngx document changed");
    const response = await this.request(`documents/${before.id}/download/?original=true`, { headers: { Accept: "application/pdf" } });
    const type = response.headers.get("content-type") ?? "";
    if (type && !/^application\/pdf(?:;|$)/i.test(type) && !/^application\/octet-stream(?:;|$)/i.test(type)) {
      await response.body?.cancel();
      throw new Error("Paperless-ngx did not return a PDF");
    }
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    if (sha256(content) !== before.checksum) throw new Error("Paperless-ngx checksum mismatch");
    const after = await this.current(before.id);
    if (after.revision !== selected) throw new Error("Paperless-ngx document changed during download");
    return { file: { id: selected, name: before.filename }, pdf: content };
  }

  private version(value: unknown): PaperlessVersion {
    const row = object(value);
    return {
      id: identifier(row.id, "version ID"), checksum: checksum(row.checksum),
      label: row.version_label == null ? "" : text(row.version_label, 128),
    };
  }

  private async versions(id: string): Promise<PaperlessVersion[]> {
    await this.current(id);
    const row = object(await json(await this.request(`documents/${id}/?fields=id,versions`)));
    if (identifier(row.id, "version root ID") !== id || !Array.isArray(row.versions) || row.versions.length > 1000) {
      throw new Error("Invalid Paperless-ngx version list");
    }
    return row.versions.map((entry) => this.version(entry));
  }

  private async matches(id: string, name: string, hash: string, knownVersion?: string): Promise<PaperlessVersion | undefined> {
    return (await this.versions(id)).find((entry) => entry.label === name && entry.checksum === hash
      && (!knownVersion || entry.id === knownVersion));
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const document = await this.current(id);
    const label = filename(name);
    if (label.length > 128) throw new Error("Paperless-ngx version label is too long");
    const confirmed = pdf(content, archiveLimit);
    const hash = sha256(confirmed);
    const existing = await this.matches(document.id, label, hash);
    if (existing) return existing.id;
    const form = new FormData();
    form.set("document", new Blob([Uint8Array.from(confirmed)], { type: "application/pdf" }), label);
    form.set("version_label", label);
    const response = await this.request(`documents/${document.id}/update_version/`, { method: "POST", body: form });
    return taskId(await json(response));
  }

  private async task(id: string): Promise<{ status: string }> {
    const body = object(await json(await this.request("tasks/?" + new URLSearchParams({ task_id: id }))));
    if (!Array.isArray(body.results) || body.results.length > 1) throw new Error("Invalid Paperless-ngx task result");
    if (!body.results.length) return { status: "PENDING" };
    const row = object(body.results[0]);
    if (taskId(row.task_id) !== id) throw new Error("Paperless-ngx task mismatch");
    const status = text(row.status, 32).toUpperCase();
    if (!status) throw new Error("Invalid Paperless-ngx task status");
    if (row.related_document != null) identifier(row.related_document, "related document ID");
    return { status };
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const document = await this.current(id);
    const label = filename(name);
    checksum(hash);
    let version: string | undefined;
    if (knownId && /^[0-9]+$/.test(knownId)) version = identifier(knownId, "version ID");
    else if (knownId) {
      const task = await this.task(taskId(knownId));
      if (task.status === "FAILURE") throw new Error("Paperless-ngx version processing failed");
      if (task.status !== "SUCCESS") return false;
    }
    return Boolean(await this.matches(document.id, label, hash, version));
  }
}
