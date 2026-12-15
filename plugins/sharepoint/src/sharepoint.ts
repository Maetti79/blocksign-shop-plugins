import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/sharepoint";
export type SharePointConfig = {
  tenantId: string; clientId: string; clientSecret: string; siteId: string; driveId: string;
  sourceFolderId: string; archiveFolderId: string;
};

type DriveFile = { id: string; name: string; size: number; etag: string; modified: string; parentId: string; revision: string };

function value(input: unknown, maximum: number): string {
  return typeof input === "string" && input.trim() && input.length <= maximum ? input.trim() : "";
}

function identifier(input: unknown, label: string, maximum = 512): string {
  const result = value(input, maximum);
  if (!result || /[\x00-\x1f/?#\\]/u.test(result)) throw new Error("Invalid SharePoint " + label);
  return result;
}

function filename(input: unknown): string {
  const result = value(input, 255);
  if (!result || /[\x00-\x1f"*:<>?\\/|]/u.test(result)) throw new Error("Invalid SharePoint file name");
  return result;
}

function timestamp(input: unknown): string {
  const result = value(input, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid SharePoint timestamp");
  return result;
}

function storageUrl(input: unknown): URL {
  const target = new URL(value(input, 8192));
  if (target.protocol !== "https:" || target.username || target.password || target.hash) throw new Error("Unsafe SharePoint storage URL");
  return target;
}

export class SharePoint implements Records {
  private readonly tenantId: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly siteId: string;
  private readonly driveId: string;
  private readonly sourceFolderId: string;
  private readonly archiveFolderId: string;
  private readonly send: typeof fetch;
  private token?: { value: string; expires: number };

  constructor(config: SharePointConfig, send: typeof fetch = fetch) {
    this.tenantId = identifier(config.tenantId, "tenant ID", 255);
    this.clientId = identifier(config.clientId, "client ID", 255);
    this.clientSecret = value(config.clientSecret, 2048);
    this.siteId = identifier(config.siteId, "site ID");
    this.driveId = identifier(config.driveId, "drive ID");
    this.sourceFolderId = identifier(config.sourceFolderId, "source folder ID");
    this.archiveFolderId = identifier(config.archiveFolderId, "archive folder ID");
    if (!this.clientSecret || /[\r\n]/.test(this.clientSecret) || this.sourceFolderId === this.archiveFolderId) {
      throw new Error("Invalid SharePoint configuration");
    }
    this.send = send;
  }

  private graph(path: string): URL {
    const target = new URL(path, "https://graph.microsoft.com/v1.0/");
    if (target.origin !== "https://graph.microsoft.com" || !target.pathname.startsWith("/v1.0/") || target.hash) {
      throw new Error("Unsafe Microsoft Graph path");
    }
    return target;
  }

  private itemPath(itemId: string): string {
    return `drives/${encodeURIComponent(this.driveId)}/items/${encodeURIComponent(itemId)}`;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > Date.now() + 60_000) return this.token.value;
    const tenant = encodeURIComponent(this.tenantId);
    const response = await this.send(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(35_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret,
        scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
    });
    const row = object(await json(response));
    const token = value(row.access_token, 8192);
    const seconds = Number(row.expires_in);
    if (!token || !Number.isFinite(seconds) || seconds < 60 || seconds > 86_400) throw new Error("SharePoint authentication failed");
    this.token = { value: token, expires: Date.now() + seconds * 1000 };
    return token;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const token = await this.accessToken();
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + token);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send(this.graph(path), { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(35_000) });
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
      response = await this.request(path, init, false);
    }
    return response;
  }

  private async folder(id: string): Promise<{ id: string; name: string }> {
    const row = object(await json(await this.request(this.itemPath(id) + "?$select=id,name,folder,parentReference")));
    if (identifier(row.id, "folder ID") !== id || !row.folder) throw new Error("SharePoint folder is unavailable");
    return { id, name: filename(row.name) };
  }

  private driveFile(input: unknown, parentId: string): DriveFile {
    const row = object(input);
    const parent = object(row.parentReference);
    const file = object(row.file);
    const id = identifier(row.id, "item ID");
    const name = filename(row.name);
    const size = Number(row.size);
    const etag = value(row.eTag, 1024);
    const modified = timestamp(row.lastModifiedDateTime);
    if (identifier(parent.driveId, "parent drive ID") !== this.driveId
        || identifier(parent.id, "parent folder ID") !== parentId || !Object.keys(file).length
        || !Number.isSafeInteger(size) || size < 1 || !etag) throw new Error("Invalid SharePoint drive item");
    const revision = sha256(Buffer.from(JSON.stringify([id, name, size, etag, modified])));
    return { id, name, size, etag, modified, parentId, revision };
  }

  private async item(id: string, parentId: string): Promise<DriveFile> {
    const select = "$select=id,name,size,eTag,lastModifiedDateTime,file,parentReference";
    return this.driveFile(await json(await this.request(this.itemPath(id) + "?" + select)), parentId);
  }

  private async children(): Promise<DriveFile[]> {
    const query = new URLSearchParams({
      "$select": "id,name,size,eTag,lastModifiedDateTime,file,parentReference", "$top": "200",
    });
    const row = object(await json(await this.request(this.itemPath(this.sourceFolderId) + "/children?" + query)));
    if (!Array.isArray(row.value) || row.value.length > 200 || row["@odata.nextLink"]) throw new Error("SharePoint source folder is too large");
    return row.value.map((entry) => this.driveFile(entry, this.sourceFolderId));
  }

  async verify(): Promise<string> {
    const drive = object(await json(await this.request(
      `sites/${encodeURIComponent(this.siteId)}/drives/${encodeURIComponent(this.driveId)}?$select=id,name,driveType`,
    )));
    if (identifier(drive.id, "site drive ID") !== this.driveId || !value(drive.name, 255)) {
      throw new Error("SharePoint drive is outside the configured site");
    }
    const source = await this.folder(this.sourceFolderId);
    await this.folder(this.archiveFolderId);
    return source.name;
  }

  id(query: URLSearchParams): string {
    const values = query.getAll("record");
    if (!values.length) return this.sourceFolderId;
    if (values.length !== 1 || values[0] !== this.sourceFolderId) throw new Error("Invalid SharePoint folder ID");
    return this.sourceFolderId;
  }

  async title(id: string | number): Promise<string> {
    if (String(id) !== this.sourceFolderId) throw new Error("SharePoint folder mismatch");
    return (await this.folder(this.sourceFolderId)).name;
  }

  async files(id: string | number, page: number) {
    if (String(id) !== this.sourceFolderId || !Number.isSafeInteger(page) || page < 1 || page > 10) throw new Error("Invalid SharePoint page");
    const files = (await this.children()).filter((entry) => entry.name.toLowerCase().endsWith(".pdf") && entry.size <= sourceLimit);
    const offset = (page - 1) * 20;
    return { files: files.slice(offset, offset + 20).map((entry) => ({ id: entry.revision, name: entry.name })), hasNext: files.length > offset + 20 };
  }

  private async download(file: DriveFile, limit: number): Promise<Buffer> {
    const response = await this.request(this.itemPath(file.id) + "/content", { headers: { "If-Match": file.etag } });
    if (response.status !== 302) {
      await response.body?.cancel();
      throw new Error("SharePoint did not provide a download URL");
    }
    const location = response.headers.get("location");
    await response.body?.cancel();
    const target = storageUrl(location);
    const content = await this.send(target, { method: "GET", redirect: "error", signal: AbortSignal.timeout(35_000) });
    if (!/^application\/pdf(?:;|$)/i.test(content.headers.get("content-type") ?? "")) {
      await content.body?.cancel();
      throw new Error("SharePoint did not return a PDF");
    }
    return pdf(await bytes(content, limit), limit);
  }

  async source(id: string | number, selected: string, page: number) {
    if (String(id) !== this.sourceFolderId || !/^[a-f0-9]{64}$/.test(selected)) throw new Error("Invalid SharePoint selection");
    const entries = await this.children();
    const offset = (page - 1) * 20;
    const file = entries.filter((entry) => entry.name.toLowerCase().endsWith(".pdf") && entry.size <= sourceLimit)
      .slice(offset, offset + 20).find((entry) => entry.revision === selected);
    if (!file) throw new Error("SharePoint file changed");
    const content = await this.download(file, sourceLimit);
    const after = await this.item(file.id, this.sourceFolderId);
    if (after.revision !== file.revision || content.length !== file.size) throw new Error("SharePoint file changed during download");
    return { file: { id: file.revision, name: file.name }, pdf: content };
  }

  private archivePath(name: string): string {
    return `${this.itemPath(this.archiveFolderId)}:/${encodeURIComponent(filename(name))}`;
  }

  private async archived(name: string): Promise<DriveFile | undefined> {
    const response = await this.request(this.archivePath(name) + "?$select=id,name,size,eTag,lastModifiedDateTime,file,parentReference");
    if (response.status === 404) {
      await response.body?.cancel();
      return;
    }
    return this.driveFile(await json(response), this.archiveFolderId);
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    if (String(id) !== this.sourceFolderId) throw new Error("SharePoint folder mismatch");
    await this.folder(this.archiveFolderId);
    const confirmed = pdf(content, archiveLimit);
    const hash = sha256(confirmed);
    const existing = await this.archived(name);
    if (existing) {
      if (sha256(await this.download(existing, archiveLimit)) === hash) return existing.id;
      throw new Error("SharePoint archive conflict");
    }
    const sessionResponse = await this.request(this.archivePath(name) + ":/createUploadSession", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "fail", name: filename(name) } }),
    });
    if (sessionResponse.status === 409) {
      await sessionResponse.body?.cancel();
      const current = await this.archived(name);
      if (current && sha256(await this.download(current, archiveLimit)) === hash) return current.id;
      throw new Error("SharePoint archive conflict");
    }
    const session = object(await json(sessionResponse));
    const upload = storageUrl(session.uploadUrl);
    const response = await this.send(upload, {
      method: "PUT", redirect: "error", signal: AbortSignal.timeout(35_000), body: Uint8Array.from(confirmed).buffer,
      headers: { "Content-Length": String(confirmed.length), "Content-Range": `bytes 0-${confirmed.length - 1}/${confirmed.length}` },
    });
    const saved = this.driveFile(await json(response), this.archiveFolderId);
    if (saved.name !== name || saved.size !== confirmed.length) throw new Error("SharePoint archive mismatch");
    return saved.id;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    if (String(id) !== this.sourceFolderId || !/^[a-f0-9]{64}$/.test(hash)) return false;
    const file = await this.archived(name);
    return Boolean(file && (!knownId || file.id === knownId) && sha256(await this.download(file, archiveLimit)) === hash);
  }
}
