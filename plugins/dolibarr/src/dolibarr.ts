import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/dolibarr";

export type DolibarrConfig = { baseUrl: string; apiKey: string; entity?: string };

type Order = { id: string; ref: string; thirdparty: string };
type Document = { name: string; relative: string; size: number };

function numeric(value: unknown, label: string): string {
  const result = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(result)) throw new Error("Invalid Dolibarr " + label);
  return result;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function reference(value: unknown): string {
  const result = text(value, 128);
  if (!result || /[\x00-\x1f\\/]/u.test(result) || result === "." || result === "..") {
    throw new Error("Invalid Dolibarr reference");
  }
  return result;
}

function filename(value: unknown): string {
  const result = text(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result) || result === "." || result === "..") {
    throw new Error("Invalid Dolibarr file name");
  }
  return result;
}

function relativeName(value: unknown): string {
  const result = text(value, 512);
  if (!result || result.startsWith("/") || /[\x00-\x1f\\<>|]/u.test(result)
      || result.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Invalid Dolibarr document path");
  }
  return result;
}

function email(value: unknown): string {
  const result = text(value, 254);
  return /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(result) ? result : "";
}

export class Dolibarr implements Records {
  private readonly api: URL;
  private readonly apiKey: string;
  private readonly entity?: string;
  private readonly send: typeof fetch;

  constructor(config: DolibarrConfig, send: typeof fetch = fetch) {
    const api = new URL(config.baseUrl);
    const entity = config.entity?.trim() || undefined;
    if (api.protocol !== "https:" || api.username || api.password || api.search || api.hash
        || !config.apiKey || config.apiKey.length > 4096 || /[\r\n]/.test(config.apiKey)
        || (entity !== undefined && !/^[1-9][0-9]{0,9}$/.test(entity))) {
      throw new Error("Invalid Dolibarr configuration");
    }
    api.pathname = api.pathname.replace(/\/+$/, "") + "/";
    if (!api.pathname.endsWith("/api/index.php/")) throw new Error("Invalid Dolibarr API URL");
    this.api = api;
    this.apiKey = config.apiKey;
    this.entity = entity;
    this.send = send;
  }

  namespace(): string {
    return this.api.href + (this.entity ? "entity:" + this.entity : "default");
  }

  private target(path: string): URL {
    if (!path || path.startsWith("/") || path.includes("\\")) throw new Error("Unsafe Dolibarr API path");
    const result = new URL(path, this.api);
    if (result.origin !== this.api.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe Dolibarr API path");
    return result;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("DOLAPIKEY", this.apiKey);
    if (this.entity) headers.set("DOLAPIENTITY", this.entity);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const response = await this.send(this.target(path), {
      ...init, headers, redirect: "manual", signal: AbortSignal.timeout(35_000),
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
    const status = object(await json(await this.request("status")));
    const success = object(status.success);
    const version = text(success.dolibarr_version, 32);
    if (Number(success.code) !== 200 || !/^24\.0\.[0-9]+$/.test(version)) throw new Error("Unsupported Dolibarr version");
    return "Dolibarr " + version;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1 || query.has("ref")) throw new Error("Ambiguous Dolibarr order");
    return numeric(values[0].trim(), "order ID");
  }

  private async order(value: string | number): Promise<Order> {
    const expected = numeric(value, "order ID");
    const result = object(await json(await this.request("orders/" + expected)));
    if (numeric(result.id, "order ID") !== expected) throw new Error("Unexpected Dolibarr order");
    return { id: expected, ref: reference(result.ref), thirdparty: numeric(result.socid, "third-party ID") };
  }

  async title(value: string | number): Promise<string | { title: string; recipient: string }> {
    const order = await this.order(value);
    const thirdparty = object(await json(await this.request("thirdparties/" + order.thirdparty)));
    if (numeric(thirdparty.id, "third-party ID") !== order.thirdparty) throw new Error("Unexpected Dolibarr third party");
    const recipient = email(thirdparty.email);
    return recipient ? { title: order.ref, recipient } : order.ref;
  }

  private document(value: unknown): Document {
    const row = object(value);
    const name = filename(row.name);
    const relative = relativeName(row.relativename);
    const size = Number(row.size);
    const type = text(row["content-type"] ?? row.type, 128).toLowerCase();
    if (!Number.isSafeInteger(size) || size < 1 || type !== "application/pdf"
        || !/\.pdf$/i.test(name) || !relative.endsWith("/" + name)) {
      throw new Error("Invalid Dolibarr document");
    }
    return { name, relative, size };
  }

  private async documents(value: string | number): Promise<Document[]> {
    const order = await this.order(value);
    const params = new URLSearchParams({
      modulepart: "order", id: order.id, limit: "100", page: "0",
      content_type: "application/pdf", pagination_data: "true", sortfield: "date", sortorder: "desc",
    });
    const response = object(await json(await this.request("documents?" + params)));
    if (!Array.isArray(response.data)) throw new Error("Invalid Dolibarr document list");
    const pagination = object(response.pagination);
    const total = Number(pagination.total);
    if (!Number.isSafeInteger(total) || total < response.data.length || total > 100) {
      throw new Error("Too many Dolibarr documents");
    }
    return response.data.map((entry) => this.document(entry));
  }

  async files(value: string | number, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 5) throw new Error("Invalid Dolibarr file page");
    const available = (await this.documents(value))
      .filter((entry) => entry.size <= sourceLimit && !entry.name.startsWith("BlockSign "));
    const start = (page - 1) * pageSize;
    return {
      files: available.slice(start, start + pageSize).map((entry) => ({ id: entry.relative, name: entry.name })),
      hasNext: available.length > start + pageSize,
    };
  }

  private async download(relative: string, limit: number): Promise<Buffer> {
    const expected = relativeName(relative);
    const params = new URLSearchParams({ modulepart: "order", original_file: expected });
    const result = object(await json(await this.request("documents/download?" + params)));
    if (relativeName(expected).split("/").at(-1) !== filename(result.filename)
        || text(result["content-type"], 128).toLowerCase() !== "application/pdf"
        || result.encoding !== "base64" || typeof result.content !== "string") {
      throw new Error("Invalid Dolibarr document download");
    }
    const content = Buffer.from(result.content, "base64");
    if (content.toString("base64").replace(/=+$/, "") !== result.content.replace(/\s+/g, "").replace(/=+$/, "")) {
      throw new Error("Invalid Dolibarr document encoding");
    }
    return pdf(content, limit);
  }

  async source(value: string | number, selected: string, page: number) {
    const file = (await this.files(value, page)).files.find((entry) => entry.id === selected);
    if (!file) throw new Error("File not available on Dolibarr order");
    return { file, pdf: await this.download(file.id, sourceLimit) };
  }

  async archive(value: string | number, name: string, content: Buffer): Promise<string> {
    const order = await this.order(value);
    const safeName = filename(name);
    const confirmed = pdf(content, archiveLimit);
    const body = {
      filename: safeName, modulepart: "order", ref: order.ref, subdir: "",
      filecontent: confirmed.toString("base64"), fileencoding: "base64",
      overwriteifexists: 0, createdirifnotexists: 1, share: 0,
    };
    const response = await json(await this.request("documents/upload", { method: "POST", body: JSON.stringify(body) }));
    if (typeof response !== "string" || !response.includes(safeName)) throw new Error("Unconfirmed Dolibarr upload");
    return safeName;
  }

  async findArchive(value: string | number, name: string, hash: string, knownName?: string): Promise<boolean> {
    const safeName = filename(name);
    if (knownName && knownName !== safeName) return false;
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid archive hash");
    const matches = (await this.documents(value)).filter((entry) => entry.name === safeName && entry.size <= archiveLimit);
    if (matches.length !== 1) return false;
    return sha256(await this.download(matches[0].relative, archiveLimit)) === hash;
  }
}
