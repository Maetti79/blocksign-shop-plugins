import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { bytes, json, object, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/smartrecruiters";
export const attachmentLimit = 2 * 1024 * 1024;

export type SmartRecruitersConfig = { clientId: string; clientSecret: string };

type Scope = { candidate: string; job: string };
type Attachment = { id: string; name: string; mime: string; size?: number };

function value(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function identifier(input: unknown, label: string): string {
  const id = value(input, 128);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id)) throw new Error("Invalid SmartRecruiters " + label);
  return id;
}

function scope(input: string | number): Scope {
  if (typeof input !== "string") throw new Error("Invalid SmartRecruiters application reference");
  const parts = input.split("~");
  if (parts.length !== 2) throw new Error("Invalid SmartRecruiters application reference");
  return { candidate: identifier(parts[0], "candidate ID"), job: identifier(parts[1], "job ID") };
}

function attachment(input: unknown): Attachment {
  const row = object(input);
  const id = identifier(row.id ?? row.attachmentId, "attachment ID");
  const name = value(row.fileName ?? row.name, 255);
  const mime = value(row.mimeType ?? row.contentType ?? row.mime_type, 128).toLowerCase();
  const rawSize = row.fileSize ?? row.size;
  const size = rawSize === undefined || rawSize === null ? undefined : Number(rawSize);
  if (!name || (size !== undefined && (!Number.isSafeInteger(size) || size < 1))) {
    throw new Error("Invalid SmartRecruiters attachment");
  }
  return { id, name, mime, size };
}

function attachmentList(input: unknown): Attachment[] {
  let rows: unknown;
  if (Array.isArray(input)) rows = input;
  else {
    const result = object(input);
    rows = result.content ?? result.attachments;
  }
  if (!Array.isArray(rows)) throw new Error("Invalid SmartRecruiters attachment list");
  return rows.map(attachment);
}

function isPdf(item: Attachment): boolean {
  return item.mime === "application/pdf" || (!item.mime && item.name.toLowerCase().endsWith(".pdf"));
}

export class SmartRecruiters implements Records {
  private readonly config: SmartRecruitersConfig;
  private readonly send: typeof fetch;
  private access?: { token: string; until: number };

  constructor(config: SmartRecruitersConfig, send: typeof fetch = fetch) {
    if (!value(config.clientId, 512) || !value(config.clientSecret, 1024)) throw new Error("Invalid SmartRecruiters credentials");
    this.config = config;
    this.send = send;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return undefined;
    if (values.length !== 1) throw new Error("Ambiguous SmartRecruiters application");
    const parsed = scope(values[0]);
    return parsed.candidate + "~" + parsed.job;
  }

  private async token(): Promise<string> {
    if (this.access && Date.now() < this.access.until) return this.access.token;
    const response = await this.send("https://api.smartrecruiters.com/identity/oauth/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(130_000),
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, grant_type: "client_credentials" }),
    });
    const result = object(await json(response));
    const token = value(result.access_token, 16_384);
    const seconds = Number(result.expires_in);
    if (!token || String(result.token_type).toLowerCase() !== "bearer" || !Number.isSafeInteger(seconds) || seconds < 60 || seconds > 86_400) {
      throw new Error("Invalid SmartRecruiters access token");
    }
    this.access = { token, until: Date.now() + (seconds - 30) * 1000 };
    return token;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + await this.token());
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send("https://api.smartrecruiters.com" + path, {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(130_000),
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
    const result = object(await json(await this.request("/candidates?limit=1")));
    if (!Array.isArray(result.content)) throw new Error("SmartRecruiters candidates_read permission missing");
    return sha256(Buffer.from(this.config.clientId)).slice(0, 32);
  }

  private async candidate(id: string) {
    const expected = identifier(id, "candidate ID");
    const row = object(await json(await this.request("/candidates/" + expected)));
    if (identifier(row.id, "candidate ID") !== expected) throw new Error("SmartRecruiters candidate mismatch");
    const first = value(row.firstName, 128);
    const last = value(row.lastName, 128);
    const email = value(row.email, 254);
    if (!email || !email.includes("@")) throw new Error("Invalid SmartRecruiters candidate email");
    return { title: [first, last].filter(Boolean).join(" ") || expected, email };
  }

  private async application(record: string | number) {
    const selected = scope(record);
    await json(await this.request(`/candidates/${selected.candidate}/jobs/${selected.job}`));
    return selected;
  }

  async title(id: string | number) {
    const selected = await this.application(id);
    const candidate = await this.candidate(selected.candidate);
    return { title: `${candidate.title} · Bewerbung ${selected.job}`, recipient: candidate.email };
  }

  private async attachments(selected: Scope): Promise<Attachment[]> {
    return attachmentList(await json(await this.request(`/candidates/${selected.candidate}/jobs/${selected.job}/attachments`)));
  }

  async files(id: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid SmartRecruiters attachment page");
    const selected = await this.application(id);
    const rows = await this.attachments(selected);
    return {
      files: rows.filter((item) => isPdf(item) && (!item.size || item.size <= sourceLimit)).map((item) => ({ id: item.id, name: item.name })),
      hasNext: false,
    };
  }

  private async download(id: string): Promise<Buffer> {
    const response = await this.request("/candidates/attachments/" + identifier(id, "attachment ID"), { headers: { Accept: "application/pdf" } });
    return pdf(await bytes(response, sourceLimit), sourceLimit);
  }

  async source(id: string | number, fileId: string, page: number) {
    if (page !== 1) throw new Error("Invalid SmartRecruiters attachment page");
    const selected = await this.application(id);
    const before = await this.attachments(selected);
    const chosen = before.find((item) => item.id === identifier(fileId, "attachment ID") && isPdf(item) && (!item.size || item.size <= sourceLimit));
    if (!chosen) throw new Error("Invalid SmartRecruiters source document");
    const content = await this.download(chosen.id);
    if (chosen.size && content.length !== chosen.size) throw new Error("SmartRecruiters attachment changed");
    const after = await this.attachments(selected);
    const current = after.find((item) => item.id === chosen.id);
    if (!current || current.name !== chosen.name || current.mime !== chosen.mime || current.size !== chosen.size || !isPdf(current)) {
      throw new Error("SmartRecruiters attachment changed");
    }
    return { file: { id: chosen.id, name: chosen.name }, pdf: content };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const selected = await this.application(id);
    if (!value(name, 255)) throw new Error("Invalid SmartRecruiters attachment name");
    const confirmed = pdf(content, attachmentLimit);
    const body = new FormData();
    body.set("attachmentType", "GENERIC_FILE");
    body.set("file", new Blob([new Uint8Array(confirmed)], { type: "application/pdf" }), name);
    const response = await this.request(`/candidates/${selected.candidate}/jobs/${selected.job}/attachments`, { method: "POST", body });
    if (response.status !== 201) {
      await response.body?.cancel();
      throw new Error("Unconfirmed SmartRecruiters attachment upload");
    }
    return attachment(await json(response)).id;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const selected = await this.application(id);
    const expectedId = knownId ? identifier(knownId, "attachment ID") : undefined;
    const matches = (await this.attachments(selected)).filter((item) => item.name === name && isPdf(item)
      && (!expectedId || item.id === expectedId) && (!item.size || item.size <= attachmentLimit));
    if (matches.length !== 1) return false;
    const content = await this.download(matches[0].id);
    return content.length <= attachmentLimit && sha256(content) === hash;
  }
}
