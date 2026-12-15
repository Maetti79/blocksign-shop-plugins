import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/easyverein";
const field = "declaration_of_application";

export type EasyVereinConfig = { apiKey: string };

function identifier(value: unknown, label = "identifier"): string {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : typeof value === "string" ? value : "";
  if (!/^[1-9][0-9]{0,15}$/.test(id)) throw new Error("Invalid easyVerein " + label);
  return id;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function email(value: unknown): string {
  const result = text(value, 254);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result) ? result : "";
}

function fileUrl(value: unknown): URL | undefined {
  if (value === null || value === "") return undefined;
  const raw = text(value, 4096);
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Invalid easyVerein file URL"); }
  if (url.origin !== "https://easyverein.com" || url.pathname !== "/app/file/" || url.username || url.password || url.hash
      || url.searchParams.getAll("category").length !== 1 || !url.searchParams.get("category")
      || url.searchParams.getAll("path").length !== 1 || !url.searchParams.get("path")) {
    throw new Error("Invalid easyVerein file URL");
  }
  return url;
}

type Member = { id: string; title: string; recipient: string; source?: URL };

export class EasyVerein implements Records {
  private readonly config: EasyVereinConfig;
  private readonly send: typeof fetch;
  private warned = false;

  constructor(config: EasyVereinConfig, send: typeof fetch = fetch) {
    if (!text(config.apiKey, 4096)) throw new Error("Invalid easyVerein API key");
    this.config = config;
    this.send = send;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return undefined;
    if (values.length !== 1) throw new Error("Ambiguous easyVerein member");
    return identifier(values[0], "member ID");
  }

  private async request(target: string | URL, init: RequestInit = {}, retry = true): Promise<Response> {
    const url = typeof target === "string" ? new URL("https://easyverein.com/api/v3.0" + target) : target;
    if (url.origin !== "https://easyverein.com") throw new Error("Invalid easyVerein URL");
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + this.config.apiKey);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send(url, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(25_000) });
    if (response.headers.get("token_refresh_needed")?.toLowerCase() === "true" && !this.warned) {
      this.warned = true;
      console.warn("easyVerein API token must be refreshed and replaced before it expires.");
    }
    if (response.status === 429 && retry) {
      const seconds = Number(response.headers.get("retry-after"));
      if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
        await response.body?.cancel();
        await sleep(seconds * 1000);
        response = await this.request(url, init, false);
      }
    }
    return response;
  }

  async verify(): Promise<string> {
    const result = object(await json(await this.request("/member?query={id}&limit=1")));
    if (!Array.isArray(result.results)) throw new Error("easyVerein member permission missing");
    return sha256(Buffer.from(this.config.apiKey)).slice(0, 32);
  }

  private async member(value: string | number): Promise<Member> {
    const id = identifier(value, "member ID");
    const query = encodeURIComponent("{id,membership_number,is_application,email_or_user_name,contact_details{first_name,family_name,name,primary_email},declaration_of_application}");
    const row = object(await json(await this.request(`/member/${id}?query=${query}`)));
    if (identifier(row.id, "member ID") !== id) throw new Error("easyVerein member mismatch");
    const contact = object(row.contact_details);
    const first = text(contact.first_name, 255);
    const last = text(contact.family_name, 255);
    const name = text(contact.name, 511) || [first, last].filter(Boolean).join(" ");
    const number = text(row.membership_number, 128);
    return {
      id, title: [number, name].filter(Boolean).join(" · ") || id,
      recipient: email(contact.primary_email) || email(row.email_or_user_name),
      source: fileUrl(row[field]),
    };
  }

  async title(id: string | number) {
    const member = await this.member(id);
    return { title: member.title, recipient: member.recipient };
  }

  async files(id: string | number, page: number) {
    if (page !== 1) throw new Error("Invalid easyVerein page");
    const member = await this.member(id);
    return { files: member.source ? [{ id: field, name: "Mitgliedsantrag.pdf" }] : [], hasNext: false };
  }

  private async download(url: URL, limit: number): Promise<Buffer> {
    const response = await this.request(url, { headers: { Accept: "application/pdf" } });
    return pdf(await bytes(response, limit), limit);
  }

  async source(id: string | number, selected: string, page: number) {
    if (page !== 1 || selected !== field) throw new Error("Invalid easyVerein source document");
    const member = await this.member(id);
    if (!member.source) throw new Error("Missing easyVerein application PDF");
    const expected = member.source.href;
    const content = await this.download(member.source, sourceLimit);
    const current = await this.member(member.id);
    if (current.source?.href !== expected) throw new Error("easyVerein application PDF changed");
    return { file: { id: field, name: "Mitgliedsantrag.pdf" }, pdf: content };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const member = await this.member(id);
    if (!member.source || !name || name.length > 255) throw new Error("Invalid easyVerein archive target");
    const confirmed = pdf(content, archiveLimit);
    const body = new FormData();
    body.set(field, new Blob([new Uint8Array(confirmed)], { type: "application/pdf" }), name);
    const response = await this.request(`/member/${member.id}`, { method: "PATCH", body });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Unconfirmed easyVerein application upload");
    }
    await response.body?.cancel();
    return field;
  }

  async findArchive(id: string | number, _name: string, hash: string, knownId?: string): Promise<boolean> {
    if (knownId && knownId !== field) throw new Error("Invalid easyVerein archive ID");
    const member = await this.member(id);
    if (!member.source) return false;
    const content = await this.download(member.source, archiveLimit);
    return sha256(content) === hash;
  }
}
