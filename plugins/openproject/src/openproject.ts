import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/openproject";

export type OpenProjectConfig = { baseUrl: string; apiToken: string; workspaceId: number };

type WorkPackage = { id: number; subject: string; lockVersion: number; updated: string };
type Attachment = {
  id: number; name: string; size: number; contentType: string; status: string;
  digest: string; download: string; revision: string;
};

function integer(value: unknown, label: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new Error("Invalid OpenProject " + label);
  return result;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function timestamp(value: unknown): string {
  const result = text(value, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid OpenProject timestamp");
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid OpenProject file name");
  return result;
}

function link(value: unknown, label: string): string {
  const href = text(object(value).href, 2048);
  if (!href) throw new Error("Invalid OpenProject " + label + " link");
  return href;
}

function collection(value: unknown): { elements: unknown[]; total: number } {
  const row = object(value);
  const elements = object(row._embedded).elements;
  const total = Number(row.total);
  if (!Array.isArray(elements) || !Number.isSafeInteger(total) || total < elements.length) {
    throw new Error("Invalid OpenProject collection");
  }
  return { elements, total };
}

export class OpenProject implements Records {
  private readonly base: URL;
  private readonly api: URL;
  private readonly token: string;
  private readonly workspaceId: number;
  private readonly send: typeof fetch;
  private maximumAttachmentSize = archiveLimit;

  constructor(config: OpenProjectConfig, send: typeof fetch = fetch) {
    const base = new URL(config.baseUrl);
    const workspaceId = integer(config.workspaceId, "workspace ID");
    if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash
        || !config.apiToken.startsWith("opapi-") || config.apiToken.length > 512 || /[\r\n]/.test(config.apiToken)) {
      throw new Error("Invalid OpenProject configuration");
    }
    base.pathname = base.pathname.replace(/\/+$/, "") + "/";
    this.base = base;
    this.api = new URL("api/v3/", base);
    this.token = config.apiToken;
    this.workspaceId = workspaceId;
    this.send = send;
  }

  private target(path: string): URL {
    const result = new URL(path, this.api);
    if (result.origin !== this.api.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe OpenProject API link");
    return result;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + this.token);
    if (!headers.has("Accept")) headers.set("Accept", "application/hal+json");
    let response = await this.send(this.target(path), {
      ...init, headers, redirect: "manual", signal: AbortSignal.timeout(35_000),
    });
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

  private workspace(value: unknown): string {
    const row = object(value);
    if (row._type !== "Project" || integer(row.id, "workspace ID") !== this.workspaceId) {
      throw new Error("OpenProject workspace is not the configured project");
    }
    return text(row.name, 255) || String(this.workspaceId);
  }

  async verify(): Promise<string> {
    await this.attachmentLimit();
    return this.workspace(await json(await this.request(`workspaces/${this.workspaceId}`)));
  }

  private async attachmentLimit(): Promise<number> {
    const configuration = object(await json(await this.request("configuration")));
    const maximum = Number(configuration.maximumAttachmentFileSize);
    if (!Number.isSafeInteger(maximum) || maximum < 1) throw new Error("Invalid OpenProject attachment limit");
    this.maximumAttachmentSize = Math.min(maximum, archiveLimit);
    return this.maximumAttachmentSize;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1 || !/^[1-9][0-9]{0,14}$/.test(values[0].trim())) {
      throw new Error("Invalid OpenProject work package ID");
    }
    return values[0].trim();
  }

  private projectHref(value: unknown, id: number): void {
    const href = link(object(object(value)._links).project, "project");
    const path = this.target(href).pathname;
    const expected = new RegExp(`/api/v3/(?:projects|workspaces)/${this.workspaceId}$`);
    if (!expected.test(path)) throw new Error(`OpenProject work package ${id} belongs to another workspace`);
  }

  private workPackage(value: unknown): WorkPackage {
    const row = object(value);
    const id = integer(row.id, "work package ID");
    this.projectHref(row, id);
    const subject = text(row.subject, 255);
    const lockVersion = Number(row.lockVersion);
    if (row._type !== "WorkPackage" || !subject || !Number.isSafeInteger(lockVersion) || lockVersion < 0) {
      throw new Error("Invalid OpenProject work package");
    }
    return { id, subject, lockVersion, updated: timestamp(row.updatedAt) };
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid OpenProject page");
    const params = new URLSearchParams({
      offset: String(page), pageSize: String(pageSize), filters: "[]", sortBy: '[["updatedAt","desc"]]',
    });
    const result = collection(await json(await this.request(`workspaces/${this.workspaceId}/work_packages?${params}`)));
    if (result.elements.length > pageSize) throw new Error("Invalid OpenProject result page");
    const list = result.elements.map((row) => this.workPackage(row));
    const more = page * pageSize < result.total;
    const links = list.map((item) => {
      const href = root + "?" + new URLSearchParams({ record: String(item.id) });
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>#${item.id} ${escapeHtml(item.subject)}</strong><span>Version ${item.lockVersion} · ${escapeHtml(item.updated)}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>OpenProject-Arbeitspakete</h2><p>Arbeitspakete des fest konfigurierten Projekts.</p>
      ${links || "<p>Keine Arbeitspakete gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${more ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private async current(id: string | number): Promise<WorkPackage> {
    const expected = integer(id, "work package ID");
    const result = this.workPackage(await json(await this.request(`work_packages/${expected}`)));
    if (result.id !== expected) throw new Error("OpenProject work package mismatch");
    return result;
  }

  async title(id: string | number) {
    const item = await this.current(id);
    return `#${item.id} ${item.subject}`;
  }

  private attachment(value: unknown, workPackageId: number): Attachment {
    const row = object(value);
    const id = integer(row.id, "attachment ID");
    const links = object(row._links);
    const container = this.target(link(links.container, "attachment container")).pathname;
    const download = link(links.downloadLocation, "download");
    const digest = object(row.digest);
    const algorithm = text(digest.algorithm, 32).toLowerCase();
    const hash = text(digest.hash, 256).toLowerCase();
    const name = filename(row.fileName);
    const size = Number(row.fileSize);
    const status = text(row.status, 32);
    const contentType = text(row.contentType, 128).toLowerCase();
    if (row._type !== "Attachment" || container !== this.api.pathname + `work_packages/${workPackageId}`
        || !Number.isSafeInteger(size) || size < 1 || size > archiveLimit || !algorithm
        || !/^[a-f0-9]{16,256}$/.test(hash) || !["uploaded", "scanned"].includes(status)) {
      throw new Error("Invalid OpenProject attachment");
    }
    const revision = sha256(Buffer.from(JSON.stringify([id, name, size, status, contentType, algorithm, hash])));
    return { id, name, size, contentType, status, digest: `${algorithm}:${hash}`, download, revision };
  }

  private async attachmentPage(id: number, page: number): Promise<{ attachments: Attachment[]; hasNext: boolean }> {
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid OpenProject attachment page");
    const params = new URLSearchParams({ offset: String(page), pageSize: String(pageSize) });
    const result = collection(await json(await this.request(`work_packages/${id}/attachments?${params}`)));
    if (result.elements.length > pageSize) throw new Error("Invalid OpenProject attachment page");
    return {
      attachments: result.elements.map((row) => this.attachment(row, id)),
      hasNext: page * pageSize < result.total,
    };
  }

  async files(id: string | number, page: number) {
    const workPackage = await this.current(id);
    const result = await this.attachmentPage(workPackage.id, page);
    return {
      files: result.attachments.filter((entry) => entry.contentType === "application/pdf" && entry.size <= sourceLimit)
        .map((entry) => ({ id: entry.revision, name: entry.name })),
      hasNext: result.hasNext,
    };
  }

  private async download(path: string, limit: number): Promise<Buffer> {
    let response = await this.request(path, { headers: { Accept: "application/pdf" } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Invalid OpenProject storage redirect");
      const target = new URL(location, this.base);
      if (target.protocol !== "https:" || target.username || target.password) throw new Error("Unsafe OpenProject storage redirect");
      response = await this.send(target, {
        method: "GET", headers: { Accept: "application/pdf" }, redirect: "error", signal: AbortSignal.timeout(35_000),
      });
    }
    if (!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new Error("OpenProject did not return a PDF");
    }
    return pdf(await bytes(response, limit), limit);
  }

  async source(id: string | number, selected: string, page: number) {
    const workPackage = await this.current(id);
    const before = await this.attachmentPage(workPackage.id, page);
    const attachment = before.attachments.find((entry) => entry.revision === selected && entry.contentType === "application/pdf" && entry.size <= sourceLimit);
    if (!attachment) throw new Error("OpenProject attachment changed");
    const content = await this.download(attachment.download, sourceLimit);
    if (content.length !== attachment.size) throw new Error("OpenProject attachment size mismatch");
    const after = await this.attachmentPage(workPackage.id, page);
    if (!after.attachments.some((entry) => entry.revision === selected)) throw new Error("OpenProject attachment changed during download");
    return { file: { id: selected, name: attachment.name }, pdf: content };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const workPackage = await this.current(id);
    const safeName = filename(name);
    const confirmed = pdf(content, await this.attachmentLimit());
    const body = new FormData();
    body.append("metadata", new Blob([JSON.stringify({ fileName: safeName })], { type: "application/json" }));
    body.append("file", new Blob([new Uint8Array(confirmed)], { type: "application/pdf" }), safeName);
    const response = await this.request(`work_packages/${workPackage.id}/attachments`, { method: "POST", body });
    const saved = this.attachment(await json(response), workPackage.id);
    if (![200, 201].includes(response.status) || saved.name !== safeName || saved.size !== confirmed.length
        || saved.contentType !== "application/pdf") throw new Error("Unconfirmed OpenProject attachment");
    return String(saved.id);
  }

  private async allAttachments(id: number): Promise<Attachment[]> {
    const result: Attachment[] = [];
    for (let page = 1; page <= 50; page++) {
      const current = await this.attachmentPage(id, page);
      result.push(...current.attachments);
      if (!current.hasNext) return result;
    }
    throw new Error("Too many OpenProject attachment pages");
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const workPackage = await this.current(id);
    const safeName = filename(name);
    const matches = (await this.allAttachments(workPackage.id)).filter((entry) => entry.name === safeName);
    if (matches.length !== 1 || knownId && matches[0].id !== integer(knownId, "attachment ID")) return false;
    const content = await this.download(matches[0].download, this.maximumAttachmentSize);
    return content.length === matches[0].size && sha256(content) === hash;
  }
}
