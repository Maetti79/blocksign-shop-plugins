import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/rentman";

export type RentmanConfig = { apiUrl: string; apiToken: string; evidenceField: string };

type Project = {
  id: number; name: string; number: string; modified: string; customer: string;
  customerContact: string; custom: Record<string, unknown>;
};
type ProjectSummary = Pick<Project, "id" | "name" | "number" | "modified">;
type ProjectFile = {
  id: number; name: string; size: number; modified: string; extension: string;
  contentType: string; download: string; revision: string;
};
type EvidenceEntry = { name: string; sha256: string };

function integer(value: unknown, label: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new Error("Invalid Rentman " + label);
  return result;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function timestamp(value: unknown): string {
  const result = text(value, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid Rentman timestamp");
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid Rentman file name");
  return result;
}

function apiReference(value: unknown, kind: string): string {
  const result = text(value, 128);
  if (!new RegExp(`^/${kind}/[1-9][0-9]{0,14}$`).test(result)) throw new Error("Invalid Rentman " + kind + " reference");
  return result;
}

function safeUrl(value: unknown): string {
  const result = new URL(text(value, 4096));
  if (result.protocol !== "https:" || result.username || result.password || result.hash) throw new Error("Unsafe Rentman file URL");
  return result.href;
}

function rows(value: unknown): unknown[] {
  const result = object(value).data;
  if (!Array.isArray(result)) throw new Error("Invalid Rentman collection");
  return result;
}

export class Rentman implements Records {
  private readonly api: URL;
  private readonly token: string;
  private readonly evidenceField: string;
  private readonly send: typeof fetch;

  constructor(config: RentmanConfig, send: typeof fetch = fetch) {
    const api = new URL(config.apiUrl);
    if (api.protocol !== "https:" || api.username || api.password || api.search || api.hash
        || !config.apiToken || config.apiToken.length > 2048 || /[\r\n]/.test(config.apiToken)
        || !/^custom_[1-9][0-9]{0,9}$/.test(config.evidenceField)) {
      throw new Error("Invalid Rentman configuration");
    }
    api.pathname = api.pathname.replace(/\/+$/, "") + "/";
    this.api = api;
    this.token = config.apiToken;
    this.evidenceField = config.evidenceField;
    this.send = send;
  }

  private target(path: string): URL {
    const result = new URL(path, this.api);
    if (result.origin !== this.api.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe Rentman API path");
    return result;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + this.token);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    let response = await this.send(this.target(path), {
      ...init, headers, redirect: "manual", signal: AbortSignal.timeout(35_000),
    });
    const seconds = Number(response.headers.get("retry-after"));
    if (retry && (init.method ?? "GET") === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      response = await this.request(path, init, false);
    }
    return response;
  }

  private project(value: unknown): Project {
    const row = object(value);
    const id = integer(row.id, "project ID");
    const name = text(row.name, 255);
    const number = text(row.number, 64);
    const custom = object(row.custom);
    if (!name) throw new Error("Invalid Rentman project");
    return {
      id, name, number: number || String(id), modified: timestamp(row.modified), custom,
      customer: apiReference(row.customer, "contacts"),
      customerContact: apiReference(row.cust_contact, "contactpersons"),
    };
  }

  private summary(value: unknown): ProjectSummary {
    const row = object(value);
    const id = integer(row.id, "project ID");
    const name = text(row.name, 255);
    const number = text(row.number, 64);
    if (!name) throw new Error("Invalid Rentman project");
    return { id, name, number: number || String(id), modified: timestamp(row.modified) };
  }

  private file(value: unknown): ProjectFile {
    const row = object(value);
    const id = integer(row.id, "file ID");
    const name = filename(row.name_without_extension ? `${text(row.name_without_extension, 240)}.${text(row.extension, 12)}` : row.name);
    const size = integer(row.size, "file size");
    const extension = text(row.extension, 12).toLowerCase();
    const contentType = text(row.type, 128).toLowerCase();
    const modified = timestamp(row.modified);
    const download = safeUrl(row.proxy_url || row.url);
    const revision = sha256(Buffer.from(JSON.stringify([id, name, size, modified, extension, contentType, download])));
    return { id, name, size, modified, extension, contentType, download, revision };
  }

  async verify(): Promise<string> {
    const result = rows(await json(await this.request("projects?limit=1&offset=0")));
    if (result.length > 1) throw new Error("Invalid Rentman project page");
    if (result.length) this.summary(result[0]);
    return "Rentman API";
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1 || !/^[1-9][0-9]{0,14}$/.test(values[0].trim())) throw new Error("Invalid Rentman project ID");
    return values[0].trim();
  }

  async lookup(session: string, fields?: URLSearchParams): Promise<string> {
    const page = Number(fields?.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid Rentman page");
    const params = new URLSearchParams({ limit: String(pageSize), offset: String((page - 1) * pageSize) });
    const value = rows(await json(await this.request("projects?" + params)));
    if (value.length > pageSize) throw new Error("Invalid Rentman project page");
    const projects = value.map((entry) => this.summary(entry));
    const links = projects.map((project) => {
      const href = root + "?" + new URLSearchParams({ record: String(project.id) });
      return `<a class="record-link" href="${escapeHtml(href)}"><strong>#${escapeHtml(project.number)} ${escapeHtml(project.name)}</strong><span>${escapeHtml(project.modified)}</span></a>`;
    }).join("");
    const pager = (caption: string, target: number) => form(root + "/action", session, "lookup", `<button>${caption}</button>`, { page: String(target) });
    return `<section><h2>Rentman-Projekte</h2><p>Projekte, auf die der persönliche API-Token Zugriff hat.</p>
      ${links || "<p>Keine Projekte gefunden.</p>"}<nav class="list-nav">${page > 1 ? pager("Zurück", page - 1) : ""}
      Seite ${page} ${projects.length === pageSize ? pager("Weiter", page + 1) : ""}</nav></section>`;
  }

  private async current(id: string | number): Promise<Project> {
    const expected = integer(id, "project ID");
    const result = this.project(object(await json(await this.request(`projects/${expected}`))).data);
    if (result.id !== expected) throw new Error("Rentman project mismatch");
    return result;
  }

  private async recipient(project: Project): Promise<string> {
    const id = integer(project.customerContact.split("/").at(-1), "contact person ID");
    const row = object(object(await json(await this.request(`contactpersons/${id}`))).data);
    if (apiReference(row.contact, "contacts") !== project.customer) throw new Error("Rentman customer contact mismatch");
    const email = text(row.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Invalid Rentman customer email");
    return email;
  }

  async title(id: string | number) {
    const project = await this.current(id);
    return { title: `#${project.number} ${project.name}`, recipient: await this.recipient(project) };
  }

  private async filePage(projectId: number, page: number): Promise<{ files: ProjectFile[]; hasNext: boolean }> {
    if (!Number.isSafeInteger(page) || page < 1 || page > 9999) throw new Error("Invalid Rentman file page");
    const params = new URLSearchParams({ limit: String(pageSize), offset: String((page - 1) * pageSize) });
    const value = rows(await json(await this.request(`projects/${projectId}/files?${params}`)));
    if (value.length > pageSize) throw new Error("Invalid Rentman file page");
    return { files: value.map((entry) => this.file(entry)), hasNext: value.length === pageSize };
  }

  async files(id: string | number, page: number) {
    const project = await this.current(id);
    const result = await this.filePage(project.id, page);
    return {
      files: result.files.filter((entry) => entry.extension === "pdf" && entry.size <= sourceLimit)
        .map((entry) => ({ id: entry.revision, name: entry.name })),
      hasNext: result.hasNext,
    };
  }

  private async download(url: string): Promise<Buffer> {
    let target = new URL(safeUrl(url));
    let response: Response | undefined;
    for (let redirects = 0; redirects < 3; redirects++) {
      if (target.origin === this.api.origin && target.pathname.startsWith(this.api.pathname)) {
        response = await this.request(target.pathname.slice(this.api.pathname.length) + target.search, { headers: { Accept: "application/pdf" } });
      } else {
        response = await this.send(target, {
          method: "GET", headers: { Accept: "application/pdf" }, redirect: "manual", signal: AbortSignal.timeout(35_000),
        });
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Invalid Rentman storage redirect");
      target = new URL(safeUrl(new URL(location, target).href));
    }
    if (!response || [301, 302, 303, 307, 308].includes(response.status)
        || !/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response?.body?.cancel();
      throw new Error("Rentman did not return a PDF");
    }
    return pdf(await bytes(response, sourceLimit), sourceLimit);
  }

  async source(id: string | number, selected: string, page: number) {
    const project = await this.current(id);
    const before = await this.filePage(project.id, page);
    const chosen = before.files.find((entry) => entry.revision === selected && entry.extension === "pdf" && entry.size <= sourceLimit);
    if (!chosen) throw new Error("Rentman file changed");
    const content = await this.download(chosen.download);
    if (content.length !== chosen.size) throw new Error("Rentman file size mismatch");
    const after = await this.filePage(project.id, page);
    if (!after.files.some((entry) => entry.revision === selected)) throw new Error("Rentman file changed during download");
    return { file: { id: selected, name: chosen.name }, pdf: content };
  }

  private evidence(value: unknown): EvidenceEntry[] {
    if (value == null || value === "") return [];
    const raw = text(value, 12_000);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error("Rentman evidence field is not managed by BlockSign"); }
    const row = object(parsed);
    if (row.version !== 1 || !Array.isArray(row.entries) || row.entries.length > 50) throw new Error("Invalid Rentman evidence ledger");
    return row.entries.map((entry) => {
      const item = object(entry);
      const name = filename(item.name);
      const digest = text(item.sha256, 64).toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid Rentman evidence hash");
      return { name, sha256: digest };
    });
  }

  private marker(entries: EvidenceEntry[]): string {
    return JSON.stringify({ version: 1, entries });
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const project = await this.current(id);
    const safeName = filename(name);
    const hash = sha256(pdf(content, sourceLimit));
    const entries = this.evidence(project.custom[this.evidenceField]);
    if (!entries.some((entry) => entry.name === safeName && entry.sha256 === hash)) entries.push({ name: safeName, sha256: hash });
    if (entries.length > 50) throw new Error("Rentman evidence ledger is full");
    const custom = { ...project.custom, [this.evidenceField]: this.marker(entries) };
    const response = await this.request(`projects/${project.id}`, { method: "PUT", body: JSON.stringify({ custom }) });
    const saved = this.project(object(await json(response)).data);
    if (!response.ok || !this.evidence(saved.custom[this.evidenceField]).some((entry) => entry.name === safeName && entry.sha256 === hash)) {
      throw new Error("Unconfirmed Rentman evidence marker");
    }
    return this.evidenceField;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    if (knownId && knownId !== this.evidenceField) return false;
    const project = await this.current(id);
    const safeName = filename(name);
    return this.evidence(project.custom[this.evidenceField]).some((entry) => entry.name === safeName && entry.sha256 === hash);
  }
}
