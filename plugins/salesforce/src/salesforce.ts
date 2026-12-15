import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/salesforce";
export type SalesforceConfig = { loginUrl: string; clientId: string; clientSecret: string };

type Token = { value: string; instance: string; identity: string; expires: number };
type File = { documentId: string; versionId: string; name: string; size: number; revision: string };

function value(input: unknown, maximum: number): string {
  return typeof input === "string" && input.trim() && input.length <= maximum ? input.trim() : "";
}

function salesforceUrl(input: unknown, label: string): URL {
  const url = new URL(value(input, 2048));
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash
      || (url.pathname !== "/" && url.pathname !== "")
      || !(host.endsWith(".my.salesforce.com") || host === "login.salesforce.com" || host === "test.salesforce.com")) {
    throw new Error("Unsafe Salesforce " + label);
  }
  return url;
}

function serviceUrl(input: unknown, label: string, allowPath = false): URL {
  const url = new URL(value(input, 4096));
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.hash
      || !(host.endsWith(".salesforce.com") || host.endsWith(".force.com"))
      || (!allowPath && (url.pathname !== "/" && url.pathname !== ""))) throw new Error("Unsafe Salesforce " + label);
  return url;
}

function opportunityId(input: unknown): string {
  const id = value(input, 18);
  if (!/^006[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) throw new Error("Invalid Salesforce Opportunity ID");
  return id;
}

function id(input: unknown, prefix: string, label: string): string {
  const result = value(input, 18);
  if (!new RegExp(`^${prefix}[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$`).test(result)) throw new Error("Invalid Salesforce " + label);
  return result;
}

function filename(input: unknown): string {
  const result = value(input, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid Salesforce file name");
  return result;
}

function evidenceName(input: unknown): { name: string; title: string } {
  const name = filename(input);
  if (!/^BlockSign (?:Signatur|Zustellnachweis) [0-9a-f]{64}\.pdf$/.test(name)) throw new Error("Invalid BlockSign evidence name");
  return { name, title: name.slice(0, -4) };
}

function records(input: unknown, maximum = 101): Record<string, unknown>[] {
  const page = object(input);
  if (!Array.isArray(page.records) || page.records.length > maximum || page.done !== true || page.nextRecordsUrl) {
    throw new Error("Unexpected Salesforce query page");
  }
  return page.records.map(object);
}

export class Salesforce implements Records {
  private readonly config: SalesforceConfig;
  private readonly send: typeof fetch;
  private token?: Token;

  constructor(config: SalesforceConfig, send: typeof fetch = fetch) {
    const login = salesforceUrl(config.loginUrl, "login URL");
    const clientId = value(config.clientId, 512);
    const clientSecret = value(config.clientSecret, 4096);
    if (!clientId || !clientSecret || /[\r\n]/.test(clientId + clientSecret)) throw new Error("Invalid Salesforce credentials");
    this.config = { loginUrl: login.origin, clientId, clientSecret };
    this.send = send;
  }

  private async accessToken(): Promise<Token> {
    if (this.token && this.token.expires > Date.now() + 60_000) return this.token;
    const response = await this.send(this.config.loginUrl + "/services/oauth2/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(35_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: this.config.clientId, client_secret: this.config.clientSecret }),
    });
    const body = object(await json(response));
    const token = value(body.access_token, 8192);
    const instance = serviceUrl(body.instance_url, "instance URL").origin;
    const identity = serviceUrl(body.id, "identity URL", true).href;
    if (!token || /[\r\n]/.test(token)) throw new Error("Salesforce authentication failed");
    this.token = { value: token, instance, identity, expires: Date.now() + 5 * 60_000 };
    return this.token;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    if (!path.startsWith("/services/data/latest/") || path.includes("#")) throw new Error("Unsafe Salesforce API path");
    const token = await this.accessToken();
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + token.value);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    const response = await this.send(token.instance + path, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(35_000) });
    if (retry && response.status === 401) {
      await response.body?.cancel();
      this.token = undefined;
      return this.request(path, init, false);
    }
    const seconds = Number(response.headers.get("retry-after"));
    if (retry && (init.method ?? "GET") === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      return this.request(path, init, false);
    }
    return response;
  }

  private async query(soql: string, maximum = 101): Promise<Record<string, unknown>[]> {
    return records(await json(await this.request("/services/data/latest/query?" + new URLSearchParams({ q: soql }))), maximum);
  }

  async verifyAccount(): Promise<string> {
    const token = await this.accessToken();
    const headers = { Authorization: "Bearer " + token.value, Accept: "application/json" };
    const response = await this.send(token.identity, { headers, redirect: "error", signal: AbortSignal.timeout(35_000) });
    const identity = object(await json(response));
    return id(identity.organization_id, "00D", "organization ID");
  }

  id(query: URLSearchParams): string | undefined {
    if (!query.has("record")) return;
    if (query.getAll("record").length !== 1 || query.has("object") || query.has("id")) throw new Error("Ambiguous Salesforce Opportunity");
    return opportunityId(query.get("record"));
  }

  private async opportunity(input: string | number): Promise<{ id: string; name: string }> {
    const expected = opportunityId(String(input));
    const row = object(await json(await this.request(`/services/data/latest/sobjects/Opportunity/${expected}?fields=Id,Name,IsDeleted`)));
    if (opportunityId(row.Id) !== expected || row.IsDeleted === true) throw new Error("Unexpected Salesforce Opportunity");
    return { id: expected, name: value(row.Name, 512) || expected };
  }

  async title(recordId: string | number): Promise<string> {
    return (await this.opportunity(recordId)).name;
  }

  private async available(recordId: string | number): Promise<File[]> {
    const opportunity = await this.opportunity(recordId);
    const links = await this.query(`SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = '${opportunity.id}' LIMIT 101`);
    if (links.length > 100) throw new Error("Too many Salesforce files on Opportunity");
    const documentIds = [...new Set(links.map((row) => id(row.ContentDocumentId, "069", "ContentDocument ID")))];
    if (!documentIds.length) return [];
    const where = documentIds.map((entry) => `'${entry}'`).join(",");
    const versions = await this.query(`SELECT Id,ContentDocumentId,Title,FileExtension,ContentSize,VersionNumber,LastModifiedDate FROM ContentVersion WHERE IsLatest = true AND ContentDocumentId IN (${where}) LIMIT 101`);
    if (versions.length > 100) throw new Error("Too many Salesforce file versions");
    return versions.map((row) => {
      const documentId = id(row.ContentDocumentId, "069", "ContentDocument ID");
      if (!documentIds.includes(documentId)) throw new Error("Unlinked Salesforce file");
      const versionId = id(row.Id, "068", "ContentVersion ID");
      const title = filename(row.Title);
      const extension = value(row.FileExtension, 16);
      const name = extension && !title.toLowerCase().endsWith("." + extension.toLowerCase()) ? filename(title + "." + extension) : title;
      const size = Number(row.ContentSize);
      const version = value(row.VersionNumber, 20);
      const modified = value(row.LastModifiedDate, 64);
      if (!Number.isSafeInteger(size) || size < 1 || !version || !Number.isFinite(Date.parse(modified))) throw new Error("Invalid Salesforce ContentVersion");
      const revision = sha256(Buffer.from(JSON.stringify([documentId, versionId, name, size, version, modified])));
      return { documentId, versionId, name, size, revision };
    });
  }

  async files(recordId: string | number, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 5) throw new Error("Invalid Salesforce file page");
    const eligible = (await this.available(recordId)).filter((file) => file.size <= sourceLimit
      && file.name.toLowerCase().endsWith(".pdf") && !file.name.startsWith("BlockSign "));
    const start = (page - 1) * pageSize;
    return { files: eligible.slice(start, start + pageSize).map((file) => ({ id: file.revision, name: file.name })), hasNext: eligible.length > start + pageSize };
  }

  private async download(versionId: string, limit: number): Promise<Buffer> {
    const response = await this.request(`/services/data/latest/sobjects/ContentVersion/${id(versionId, "068", "ContentVersion ID")}/VersionData`, {
      headers: { Accept: "application/pdf, application/octet-stream" },
    });
    const type = response.headers.get("content-type") ?? "";
    if (!/^(?:application\/pdf|application\/octet-stream)(?:;|$)/i.test(type)) {
      await response.body?.cancel();
      throw new Error("Salesforce did not return a PDF");
    }
    return pdf(await bytes(response, limit), limit);
  }

  async source(recordId: string | number, selected: string, page: number) {
    if (!/^[0-9a-f]{64}$/.test(selected)) throw new Error("Invalid Salesforce file selection");
    const eligible = (await this.available(recordId)).filter((file) => file.size <= sourceLimit
      && file.name.toLowerCase().endsWith(".pdf") && !file.name.startsWith("BlockSign "));
    const file = eligible.slice((page - 1) * pageSize, page * pageSize).find((entry) => entry.revision === selected);
    if (!file) throw new Error("Salesforce file changed");
    const content = await this.download(file.versionId, sourceLimit);
    const current = (await this.available(recordId)).find((entry) => entry.documentId === file.documentId);
    if (!current || current.revision !== file.revision || content.length !== file.size) throw new Error("Salesforce file changed during download");
    return { file: { id: file.revision, name: file.name }, pdf: content };
  }

  private async linked(recordId: string, documentId: string): Promise<boolean> {
    const links = await this.query(`SELECT Id FROM ContentDocumentLink WHERE LinkedEntityId = '${recordId}' AND ContentDocumentId = '${documentId}' LIMIT 1`, 1);
    return links.length === 1;
  }

  private async evidenceVersions(recordId: string, title: string): Promise<string[]> {
    const links = await this.query(`SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = '${recordId}' AND ContentDocument.Title = '${title}' LIMIT 2`, 2);
    const documentIds = links.map((row) => id(row.ContentDocumentId, "069", "ContentDocument ID"));
    if (!documentIds.length) return [];
    const where = documentIds.map((entry) => `'${entry}'`).join(",");
    return (await this.query(`SELECT Id,ContentDocumentId FROM ContentVersion WHERE IsLatest = true AND ContentDocumentId IN (${where}) LIMIT 2`, 2))
      .filter((row) => documentIds.includes(id(row.ContentDocumentId, "069", "ContentDocument ID")))
      .map((row) => id(row.Id, "068", "ContentVersion ID"));
  }

  private async versionDocument(versionId: string): Promise<string> {
    const rows = await this.query(`SELECT Id,ContentDocumentId FROM ContentVersion WHERE Id = '${id(versionId, "068", "ContentVersion ID")}' LIMIT 1`, 1);
    if (rows.length !== 1 || id(rows[0].Id, "068", "ContentVersion ID") !== versionId) throw new Error("Salesforce ContentVersion is unavailable");
    return id(rows[0].ContentDocumentId, "069", "ContentDocument ID");
  }

  async archive(recordId: string | number, inputName: string, content: Buffer): Promise<string> {
    const opportunity = await this.opportunity(recordId);
    const { name, title } = evidenceName(inputName);
    const confirmed = pdf(content, archiveLimit);
    const hash = sha256(confirmed);
    const existing = await this.evidenceVersions(opportunity.id, title);
    for (const versionId of existing) if (sha256(await this.download(versionId, archiveLimit)) === hash) return versionId;
    if (existing.length) throw new Error("Salesforce evidence conflict");
    const saved = object(await json(await this.request("/services/data/latest/sobjects/ContentVersion/", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Title: title, PathOnClient: name, VersionData: confirmed.toString("base64"), FirstPublishLocationId: opportunity.id }),
    })));
    if (saved.success !== true || !Array.isArray(saved.errors) || saved.errors.length) throw new Error("Unconfirmed Salesforce upload");
    const versionId = id(saved.id, "068", "ContentVersion ID");
    const documentId = await this.versionDocument(versionId);
    if (!await this.linked(opportunity.id, documentId)) throw new Error("Salesforce evidence is not linked to the Opportunity");
    return versionId;
  }

  async findArchive(recordId: string | number, inputName: string, hash: string, knownId?: string): Promise<boolean> {
    const opportunity = await this.opportunity(recordId);
    const { title } = evidenceName(inputName);
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid archive hash");
    const versions = knownId ? [id(knownId, "068", "ContentVersion ID")] : await this.evidenceVersions(opportunity.id, title);
    for (const versionId of versions) {
      const documentId = await this.versionDocument(versionId);
      if (await this.linked(opportunity.id, documentId)
          && sha256(await this.download(versionId, archiveLimit)) === hash) return true;
    }
    return false;
  }
}
