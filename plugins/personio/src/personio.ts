import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/personio";

export type PersonioConfig = {
  clientId: string; clientSecret: string; archiveCategory: string; sourceCategory?: string;
};

type Document = {
  id: string; name: string; owner: string; category: string; size: number; safe: boolean; pdf: boolean;
};

function identifier(value: unknown, label = "identifier"): string {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : typeof value === "string" ? value : "";
  if (!/^[1-9][0-9]{0,15}$/.test(id)) throw new Error("Invalid Personio " + label);
  return id;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function document(value: unknown, owner: string): Document {
  const row = object(value);
  const category = object(row.category);
  const ownerObject = object(row.owner);
  const scan = object(row.virus_scan);
  const size = Number(row.size);
  return {
    id: identifier(row.id, "document ID"), name: text(row.name, 255), owner: identifier(ownerObject.id, "owner ID"),
    category: identifier(category.id, "category ID"), size,
    safe: scan.status === "safe", pdf: row.document_type === "application/pdf",
  };
}

export class Personio implements Records {
  private readonly config: PersonioConfig;
  private readonly send: typeof fetch;
  private access?: { token: string; until: number };

  constructor(config: PersonioConfig, send: typeof fetch = fetch) {
    if (!text(config.clientId, 512) || !text(config.clientSecret, 1024)) throw new Error("Invalid Personio credentials");
    identifier(config.archiveCategory, "archive category");
    if (config.sourceCategory) identifier(config.sourceCategory, "source category");
    this.config = config;
    this.send = send;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return undefined;
    if (values.length !== 1) throw new Error("Ambiguous Personio person");
    return identifier(values[0], "person ID");
  }

  private async token(): Promise<string> {
    if (this.access && Date.now() < this.access.until) return this.access.token;
    const response = await this.send("https://api.personio.de/v2/auth/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: this.config.clientId, client_secret: this.config.clientSecret }),
    });
    const result = object(await json(response));
    const token = text(result.access_token, 16_384);
    const seconds = Number(result.expires_in);
    if (!token || result.token_type !== "Bearer" || !Number.isSafeInteger(seconds) || seconds < 60 || seconds > 604_800) {
      throw new Error("Invalid Personio access token");
    }
    this.access = { token, until: Date.now() + (seconds - 30) * 1000 };
    return token;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + await this.token());
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send("https://api.personio.de" + path, {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(25_000),
    });
    if (response.status === 401 && retry) {
      await response.body?.cancel();
      delete this.access;
      return this.request(path, init, false);
    }
    if (response.status === 429 && retry) {
      const seconds = Number(response.headers.get("retry-after"));
      if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
        await response.body?.cancel();
        await sleep(seconds * 1000);
        response = await this.request(path, init, false);
      }
    }
    return response;
  }

  async verify(): Promise<string> {
    const result = object(await json(await this.request("/v2/persons?limit=1")));
    if (!Array.isArray(result._data)) throw new Error("Personio persons permission missing");
    return sha256(Buffer.from(this.config.clientId)).slice(0, 32);
  }

  private async person(id: string | number) {
    const expected = identifier(id, "person ID");
    const value = object(await json(await this.request("/v2/persons/" + expected)));
    const row = value._data && !Array.isArray(value._data) ? object(value._data) : value;
    if (identifier(row.id, "person ID") !== expected || !["ACTIVE", "INACTIVE"].includes(String(row.status))) {
      throw new Error("Personio person mismatch");
    }
    const first = text(row.preferred_name, 255) || text(row.first_name, 255);
    const last = text(row.last_name, 255);
    const email = text(row.email, 254);
    return { id: expected, title: [first, last].filter(Boolean).join(" ") || expected, email };
  }

  async title(id: string | number) {
    const person = await this.person(id);
    return { title: person.title, recipient: person.email };
  }

  private async metadata(owner: string, page = 1, category?: string): Promise<{ rows: Document[]; next: boolean }> {
    if (!Number.isSafeInteger(page) || page < 1 || page > 50) throw new Error("Invalid Personio page");
    let cursor = "";
    let result: Record<string, unknown> = {};
    for (let current = 1; current <= page; current++) {
      const query = new URLSearchParams({ owner_id: owner, limit: String(pageSize) });
      if (category) query.set("category_id", category);
      if (cursor) query.set("cursor", cursor);
      result = object(await json(await this.request("/v2/document-management/documents?" + query)));
      if (!Array.isArray(result._data)) throw new Error("Invalid Personio document list");
      const links = object(object(result._meta).links);
      const next = links.next ? new URL(text(object(links.next).href, 2048)) : undefined;
      if (next && (next.origin !== "https://api.personio.de" || next.pathname !== "/v2/document-management/documents")) {
        throw new Error("Invalid Personio pagination link");
      }
      cursor = next?.searchParams.get("cursor") ?? "";
      if (current < page && !cursor) throw new Error("Personio page does not exist");
    }
    const rows = (result._data as unknown[]).map((row) => document(row, owner));
    return { rows, next: Boolean(cursor) };
  }

  async files(id: string | number, page: number) {
    const owner = (await this.person(id)).id;
    const { rows, next } = await this.metadata(owner, page, this.config.sourceCategory);
    const files = rows.filter((row) => row.owner === owner && row.safe && row.pdf && row.name && row.size > 0 && row.size <= sourceLimit)
      .map((row) => ({ id: row.id, name: row.name }));
    return { files, hasNext: next };
  }

  async source(id: string | number, selected: string, page: number) {
    const owner = identifier(id, "person ID");
    const before = await this.metadata(owner, page, this.config.sourceCategory);
    const chosen = before.rows.find((row) => row.id === identifier(selected, "document ID") && row.owner === owner
      && row.safe && row.pdf && row.name && row.size > 0 && row.size <= sourceLimit);
    if (!chosen) throw new Error("Invalid Personio source document");
    const response = await this.request(`/v2/document-management/documents/${chosen.id}/download`, { headers: { Accept: "*/*" } });
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    if (content.length !== chosen.size) throw new Error("Personio document changed");
    const after = await this.metadata(owner, page, this.config.sourceCategory);
    const current = after.rows.find((row) => row.id === chosen.id);
    if (!current || current.owner !== owner || current.name !== chosen.name || current.size !== chosen.size
        || !current.safe || !current.pdf) throw new Error("Personio document changed");
    return { file: { id: chosen.id, name: chosen.name }, pdf: content };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const owner = (await this.person(id)).id;
    if (!name || name.length > 255) throw new Error("Invalid Personio document title");
    const body = new FormData();
    body.set("title", name);
    body.set("comment", "BlockSign confirmed document");
    body.set("employee_id", owner);
    body.set("category_id", identifier(this.config.archiveCategory, "archive category"));
    body.set("date", new Date().toISOString().slice(0, 10));
    body.set("file", new Blob([new Uint8Array(pdf(content, sourceLimit))], { type: "application/pdf" }), name);
    const response = await this.request("/v1/company/documents", { method: "POST", body });
    const result = object(await json(response));
    if (response.status !== 201 || result.success !== true) throw new Error("Unconfirmed Personio document upload");
    return identifier(object(result.data).id, "document ID");
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const owner = (await this.person(id)).id;
    const category = identifier(this.config.archiveCategory, "archive category");
    const matches: Document[] = [];
    for (let page = 1; page <= 10; page++) {
      const { rows, next } = await this.metadata(owner, page, category);
      matches.push(...rows.filter((row) => row.owner === owner && row.category === category && row.name === name
        && row.safe && row.pdf && row.size > 0 && row.size <= sourceLimit && (!knownId || row.id === identifier(knownId, "document ID"))));
      if (!next) break;
      if (page === 10) throw new Error("Too many Personio archive documents");
    }
    if (matches.length !== 1) return false;
    const candidate = matches[0];
    const response = await this.request(`/v2/document-management/documents/${candidate.id}/download`, { headers: { Accept: "*/*" } });
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    return content.length === candidate.size && sha256(content) === hash;
  }
}
