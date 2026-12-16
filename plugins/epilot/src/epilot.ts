import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/epilot";
const entityOrigin = "https://entity.sls.epilot.io";
const fileOrigin = "https://file.sls.epilot.io";

export type EpilotConfig = { accessToken: string; entitySchema: string; fileAttribute: string };

type Entity = { id: string; org: string; title: string; updated: string; refs: string[] };
type FileEntity = { id: string; org: string; name: string; size: number; updated: string; etag?: string };

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function uuid(value: unknown, label = "identifier"): string {
  const result = text(value, 64).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(result)) {
    throw new Error("Invalid epilot " + label);
  }
  return result;
}

function relationIds(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const entries = object(value).$relation;
  if (!Array.isArray(entries) || entries.length > 500) throw new Error("Invalid epilot file relations");
  const result = entries.map((entry) => uuid(object(entry).entity_id, "file relation"));
  if (new Set(result).size !== result.length) throw new Error("Duplicate epilot file relation");
  return result;
}

function presigned(value: unknown): URL {
  let url: URL;
  try { url = new URL(text(value, 8192)); } catch { throw new Error("Invalid epilot presigned URL"); }
  const s3 = url.hostname.endsWith(".amazonaws.com") && (url.hostname.includes(".s3.") || url.hostname.includes(".s3-"));
  if (url.protocol !== "https:" || !s3 || url.username || url.password || url.hash || ![...url.searchParams.keys()].some((key) => key.toLowerCase().startsWith("x-amz-"))) {
    throw new Error("Invalid epilot presigned URL");
  }
  return url;
}

export class Epilot implements Records {
  private readonly config: EpilotConfig;
  private readonly send: typeof fetch;

  constructor(config: EpilotConfig, send: typeof fetch = fetch) {
    if (!text(config.accessToken, 8192) || !/^[a-z][a-z0-9_-]{0,63}$/.test(config.entitySchema)
        || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(config.fileAttribute)) throw new Error("Invalid epilot configuration");
    this.config = config;
    this.send = send;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return undefined;
    if (values.length !== 1) throw new Error("Ambiguous epilot entity");
    return uuid(values[0], "entity ID");
  }

  private async request(origin: string, path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + this.config.accessToken);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send(origin + path, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(25_000) });
    if (response.status === 429 && retry) {
      const seconds = Number(response.headers.get("retry-after"));
      if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
        await response.body?.cancel();
        await sleep(seconds * 1000);
        response = await this.request(origin, path, init, false);
      }
    }
    return response;
  }

  private entityPath(schema: string, id: string): string {
    return `/v2/entity/${encodeURIComponent(schema)}/${encodeURIComponent(id)}`;
  }

  async verify(): Promise<string> {
    const result = object(await json(await this.request(entityOrigin, "/v1/entity:list", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filter: [{ term: { _schema: this.config.entitySchema } }], from: 0, size: 1, hydrate: false, fields: ["_id"] }),
    })));
    if (!Array.isArray(result.results) || !Number.isSafeInteger(result.hits)) throw new Error("epilot entity permission missing");
    return sha256(Buffer.from(this.config.accessToken + "\0" + this.config.entitySchema)).slice(0, 32);
  }

  private async entity(value: string | number): Promise<Entity> {
    const id = uuid(value, "entity ID");
    const row = object(await json(await this.request(entityOrigin, this.entityPath(this.config.entitySchema, id))));
    if (uuid(row._id, "entity ID") !== id || row._schema !== this.config.entitySchema) throw new Error("epilot entity mismatch");
    const org = text(row._org, 128);
    const updated = text(row._updated_at, 64);
    if (!org || !updated) throw new Error("Invalid epilot entity metadata");
    return { id, org, title: text(row._title, 512) || id, updated, refs: relationIds(row[this.config.fileAttribute]) };
  }

  private async file(value: string, expectedOrg: string): Promise<FileEntity> {
    const id = uuid(value, "file ID");
    const row = object(await json(await this.request(entityOrigin, this.entityPath("file", id))));
    const size = Number(row.size_bytes);
    if (uuid(row._id, "file ID") !== id || row._schema !== "file" || text(row._org, 128) !== expectedOrg
        || row.access_control !== "private" || row.mime_type !== "application/pdf" || !Number.isSafeInteger(size) || size < 1) {
      throw new Error("Invalid epilot file entity");
    }
    const name = text(row.filename, 255);
    const updated = text(row._updated_at, 64);
    const etag = row.etag === undefined ? undefined : text(row.etag, 256);
    if (!name || !updated || row.etag !== undefined && !etag) throw new Error("Invalid epilot file metadata");
    return { id, org: expectedOrg, name, size, updated, ...(etag ? { etag } : {}) };
  }

  async title(id: string | number) {
    return (await this.entity(id)).title;
  }

  async files(id: string | number, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 25) throw new Error("Invalid epilot page");
    const record = await this.entity(id);
    const refs = record.refs.slice((page - 1) * pageSize, page * pageSize);
    const rows = await Promise.all(refs.map(async (ref) => {
      try { return await this.file(ref, record.org); } catch { return undefined; }
    }));
    return {
      files: rows.filter((row): row is FileEntity => row !== undefined && row.size <= sourceLimit).map((row) => ({ id: row.id, name: row.name })),
      hasNext: record.refs.length > page * pageSize,
    };
  }

  private async download(id: string, limit: number): Promise<Buffer> {
    const result = object(await json(await this.request(fileOrigin, `/v1/files/${encodeURIComponent(uuid(id, "file ID"))}/download`)));
    const url = presigned(result.download_url);
    const response = await this.send(url, { redirect: "error", signal: AbortSignal.timeout(25_000), headers: { Accept: "application/pdf" } });
    return pdf(await bytes(response, limit), limit);
  }

  async source(id: string | number, selected: string, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 25) throw new Error("Invalid epilot page");
    const record = await this.entity(id);
    const fileId = uuid(selected, "file ID");
    const pageRefs = record.refs.slice((page - 1) * pageSize, page * pageSize);
    if (!pageRefs.includes(fileId)) throw new Error("Invalid epilot source document");
    const before = await this.file(fileId, record.org);
    if (before.size > sourceLimit) throw new Error("Oversized epilot source document");
    const content = await this.download(fileId, sourceLimit);
    if (content.length !== before.size) throw new Error("epilot source document changed");
    const current = await this.entity(record.id);
    const after = await this.file(fileId, current.org);
    if (!current.refs.includes(fileId) || current.org !== record.org || current.updated !== record.updated
        || after.name !== before.name || after.size !== before.size || after.updated !== before.updated
        || after.etag !== before.etag) {
      throw new Error("epilot source document changed");
    }
    return { file: { id: fileId, name: before.name }, pdf: content };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const record = await this.entity(id);
    const confirmed = pdf(content, archiveLimit);
    if (!name || name.length > 255) throw new Error("Invalid epilot filename");
    const upload = object(await json(await this.request(fileOrigin, "/v2/files/upload", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename: name, mime_type: "application/pdf" }),
    })));
    const s3ref = object(upload.s3ref);
    const bucket = text(s3ref.bucket, 255);
    const key = text(s3ref.key, 2048);
    if (!bucket || !key) throw new Error("Invalid epilot upload reference");
    const target = presigned(upload.upload_url);
    const uploaded = await this.send(target, {
      method: "PUT", redirect: "error", signal: AbortSignal.timeout(25_000), headers: { "Content-Type": "application/pdf" },
      body: new Uint8Array(confirmed),
    });
    if (!uploaded.ok) {
      await uploaded.body?.cancel();
      throw new Error("epilot binary upload failed");
    }
    await uploaded.body?.cancel();
    const saved = object(await json(await this.request(fileOrigin, "/v2/files", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        s3ref: { bucket, key }, filename: name, type: "document", mime_type: "application/pdf",
        size_bytes: confirmed.length, access_control: "private", _tags: ["blocksign"],
      }),
    })));
    const fileId = uuid(saved._id, "file ID");
    if (saved.filename !== name || saved.access_control !== "private" || saved.mime_type !== "application/pdf") {
      throw new Error("Unconfirmed epilot file save");
    }
    const relation = await this.request(entityOrigin, `/v1/entity/${encodeURIComponent(this.config.entitySchema)}/${record.id}/relations`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([{
        attribute: this.config.fileAttribute, entity_id: fileId, _schema: "file", _tags: ["blocksign"],
      }]),
    });
    if (!relation.ok) {
      await relation.body?.cancel();
      throw new Error("Unconfirmed epilot file relation");
    }
    await relation.body?.cancel();
    return fileId;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const record = await this.entity(id);
    let candidates: string[];
    if (knownId) {
      const fileId = uuid(knownId, "archive file ID");
      candidates = record.refs.includes(fileId) ? [fileId] : [];
    } else {
      if (record.refs.length > 200) throw new Error("Too many epilot files for archive reconciliation");
      candidates = record.refs;
    }
    const matches: FileEntity[] = [];
    for (const candidate of candidates) {
      const row = await this.file(candidate, record.org);
      if (row.name === name && row.size > 0 && row.size <= archiveLimit) matches.push(row);
    }
    if (matches.length !== 1) return false;
    const content = await this.download(matches[0].id, archiveLimit);
    return content.length === matches[0].size && sha256(content) === hash;
  }
}
