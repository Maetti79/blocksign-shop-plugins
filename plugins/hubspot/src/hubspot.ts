import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

const origin = "https://api.hubapi.com";
const associationLimit = 100;

export type HubSpotConfig = { accessToken: string; portalId: string };

type Deal = { id: string; title: string; notes: string[]; contacts: string[] };
type Note = { id: string; attachments: string[]; body: string };

function id(value: unknown, label = "ID"): string {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,24}$/.test(value)) throw new Error("Invalid HubSpot " + label);
  return value;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function email(value: unknown): string {
  const candidate = text(value, 254);
  return /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(candidate) ? candidate : "";
}

function fileName(value: unknown): string {
  const candidate = text(value, 255);
  if (!candidate || /[\x00-\x1f\\/]/u.test(candidate)) throw new Error("Invalid HubSpot file name");
  return candidate;
}

function apiFileName(value: Record<string, unknown>): string {
  const name = fileName(value.name);
  const extension = text(value.extension, 32);
  return extension && !name.toLowerCase().endsWith("." + extension.toLowerCase()) ? fileName(name + "." + extension) : name;
}

function associations(value: unknown, type: string): string[] {
  const root = object(value);
  const group = root.associations && object(root.associations)[type];
  if (!group) return [];
  const page = object(group);
  if (!Array.isArray(page.results)) throw new Error("Invalid HubSpot associations");
  if (page.results.length > associationLimit || page.paging) throw new Error("Too many HubSpot " + type + " associations");
  return page.results.map((entry) => id(object(entry).id, type + " association"));
}

function properties(value: unknown): Record<string, unknown> {
  return object(object(value).properties);
}

function attachments(value: unknown): string[] {
  const raw = properties(value).hs_attachment_ids;
  if (raw === null || raw === undefined || raw === "") return [];
  if (typeof raw !== "string" || raw.length > 4096) throw new Error("Invalid HubSpot note attachments");
  return raw.split(";").filter(Boolean).map((item) => id(item, "attachment ID"));
}

export class HubSpot implements Records {
  private readonly config: HubSpotConfig;
  private readonly send: typeof fetch;

  constructor(config: HubSpotConfig, send: typeof fetch = fetch) {
    if (!config.accessToken || config.accessToken.length > 4096 || /[\r\n]/.test(config.accessToken)) {
      throw new Error("Invalid HubSpot configuration");
    }
    this.config = { ...config, portalId: id(config.portalId, "portal ID") };
    this.send = send;
  }

  async verifyAccount(): Promise<string> {
    const account = object(await json(await this.request("/account-info/2026-09/details")));
    const portalId = id(String(account.portalId), "portal ID");
    if (portalId !== this.config.portalId) throw new Error("Unexpected HubSpot account");
    return portalId;
  }

  id(query: URLSearchParams): string | undefined {
    if (!query.has("record")) return;
    if (query.getAll("record").length !== 1 || query.has("objectType") || query.has("objectId")) {
      throw new Error("Ambiguous HubSpot deal");
    }
    return id(query.get("record")?.trim(), "deal ID");
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    if (!path.startsWith("/")) throw new Error("Invalid HubSpot path");
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + this.config.accessToken);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    const response = await this.send(origin + path, {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(35_000),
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

  private async deal(dealId: string | number): Promise<Deal> {
    const expected = id(String(dealId), "deal ID");
    const params = new URLSearchParams({ properties: "dealname", associations: "contacts,notes", archived: "false" });
    const result = object(await json(await this.request(`/crm/objects/2026-09/deals/${expected}?${params}`)));
    if (id(result.id, "deal ID") !== expected || result.archived === true) throw new Error("Unexpected HubSpot deal");
    return {
      id: expected,
      title: text(properties(result).dealname, 512) || expected,
      contacts: associations(result, "contacts"),
      notes: associations(result, "notes"),
    };
  }

  private async recipient(contactId: string): Promise<string> {
    const params = new URLSearchParams({ properties: "email", archived: "false" });
    const result = object(await json(await this.request(`/crm/objects/2026-09/contacts/${id(contactId, "contact ID")}?${params}`)));
    if (id(result.id, "contact ID") !== contactId || result.archived === true) throw new Error("Unexpected HubSpot contact");
    return email(properties(result).email);
  }

  async title(dealId: string | number): Promise<string | { title: string; recipient: string }> {
    const deal = await this.deal(dealId);
    if (deal.contacts.length !== 1) return deal.title;
    const recipient = await this.recipient(deal.contacts[0]);
    return recipient ? { title: deal.title, recipient } : deal.title;
  }

  private async notes(deal: Deal): Promise<Note[]> {
    if (!deal.notes.length) return [];
    const response = object(await json(await this.request("/crm/objects/2026-09/notes/batch/read?archived=false", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ properties: ["hs_attachment_ids", "hs_note_body"], inputs: deal.notes.map((noteId) => ({ id: noteId })) }),
    })));
    if (!Array.isArray(response.results) || response.results.length > deal.notes.length) throw new Error("Invalid HubSpot notes");
    const expected = new Set(deal.notes);
    return response.results.map((value) => {
      const note = object(value);
      const noteId = id(note.id, "note ID");
      if (!expected.delete(noteId) || note.archived === true) throw new Error("Unexpected HubSpot note");
      return { id: noteId, attachments: attachments(note), body: text(properties(note).hs_note_body, 65_536) };
    });
  }

  private async file(fileId: string): Promise<{ id: string; name: string; size: number }> {
    const expected = id(fileId, "file ID");
    const result = object(await json(await this.request("/files/2026-09/files/" + expected)));
    const name = apiFileName(result);
    const size = Number(result.size);
    if (id(result.id, "file ID") !== expected || result.archived === true || !Number.isSafeInteger(size) || size < 0) {
      throw new Error("Unexpected HubSpot file");
    }
    return { id: expected, name, size };
  }

  private async available(dealId: string | number): Promise<Array<{ noteId: string; fileId: string }>> {
    const deal = await this.deal(dealId);
    const seen = new Set<string>();
    const available = (await this.notes(deal)).flatMap((note) => note.attachments.flatMap((fileId) => {
      if (seen.has(fileId)) return [];
      seen.add(fileId);
      return [{ noteId: note.id, fileId }];
    }));
    if (available.length > associationLimit) throw new Error("Too many HubSpot file attachments");
    return available;
  }

  async files(dealId: string | number, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 5) throw new Error("Invalid HubSpot file page");
    const available = await this.available(dealId);
    const start = (page - 1) * pageSize;
    const selected = available.slice(start, start + pageSize);
    const files = (await Promise.all(selected.map(async (entry) => ({ entry, file: await this.file(entry.fileId) }))))
      .filter(({ file }) => file.size <= sourceLimit && /\.pdf$/i.test(file.name) && !file.name.startsWith("BlockSign "))
      .map(({ entry, file }) => ({ id: entry.noteId + ":" + file.id, name: file.name }));
    return { files, hasNext: available.length > start + pageSize };
  }

  private async readPdf(fileId: string, limit: number): Promise<Buffer> {
    const response = await this.request(`/files/v3/files/${id(fileId, "file ID")}/download`, {
      headers: { Accept: "application/pdf" },
    });
    if (!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new Error("HubSpot did not return a PDF");
    }
    return pdf(await bytes(response, limit), limit);
  }

  async source(dealId: string | number, selected: string, page: number) {
    const file = (await this.files(dealId, page)).files.find((entry) => entry.id === selected);
    if (!file) throw new Error("File not available on HubSpot deal");
    const [, fileId] = file.id.split(":", 2);
    return { file, pdf: await this.readPdf(fileId, sourceLimit) };
  }

  async archive(dealId: string | number, name: string, content: Buffer): Promise<string> {
    const deal = await this.deal(dealId);
    const filename = fileName(name);
    const body = new FormData();
    body.set("file", new Blob([new Uint8Array(content)], { type: "application/pdf" }), filename);
    body.set("options", JSON.stringify({ access: "PRIVATE" }));
    body.set("folderPath", "/BlockSign/Deals/" + deal.id);
    const saved = object(await json(await this.request("/files/2026-09/files", { method: "POST", body })));
    const savedId = id(saved.id, "file ID");
    if (apiFileName(saved) !== filename || saved.access !== "PRIVATE" || saved.archived === true) {
      throw new Error("Unconfirmed HubSpot file upload");
    }
    const marker = sha256(content);
    const note = object(await json(await this.request("/crm/objects/2026-09/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        properties: {
          hs_timestamp: new Date().toISOString(),
          hs_note_body: `BlockSign confirmed evidence\nSHA-256: ${marker}\nFile: ${filename}`,
          hs_attachment_ids: savedId,
        },
        associations: [{ to: { id: deal.id }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 214 }] }],
      }),
    })));
    return id(note.id, "note ID");
  }

  private async verifyNote(dealId: string, noteId: string, name: string, hash: string): Promise<boolean> {
    const params = new URLSearchParams({ properties: "hs_attachment_ids,hs_note_body", associations: "deals", archived: "false" });
    const note = object(await json(await this.request(`/crm/objects/2026-09/notes/${id(noteId, "note ID")}?${params}`)));
    if (id(note.id, "note ID") !== noteId || note.archived === true || !associations(note, "deals").includes(dealId)) return false;
    for (const fileId of attachments(note)) {
      const file = await this.file(fileId);
      if (file.name === name && file.size <= archiveLimit && sha256(await this.readPdf(file.id, archiveLimit)) === hash) return true;
    }
    return false;
  }

  async findArchive(dealId: string | number, name: string, hash: string, noteId?: string): Promise<boolean> {
    const expected = id(String(dealId), "deal ID");
    fileName(name);
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid archive hash");
    if (noteId) return this.verifyNote(expected, id(noteId, "note ID"), name, hash);
    const deal = await this.deal(expected);
    const marker = "SHA-256: " + hash;
    for (const note of await this.notes(deal)) {
      if (note.body.includes(marker) && await this.verifyNote(expected, note.id, name, hash)) return true;
    }
    return false;
  }
}
