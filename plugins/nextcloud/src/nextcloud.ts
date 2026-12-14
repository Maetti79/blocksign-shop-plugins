import { XMLParser } from "fast-xml-parser";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import type { FileEntry } from "../../../packages/typescript/src/crm-store.ts";

export type NextcloudCode = "auth" | "permission" | "missing" | "changed" | "size" | "pdf" | "quota" | "conflict" | "limit" | "failed";

export class NextcloudError extends Error {
  readonly code: NextcloudCode;
  readonly status?: number;

  constructor(code: NextcloudCode, status?: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export type NextcloudFile = FileEntry & { id: string; path: string; revision: string; size: number };
export type ArchivedFile = { path: string; hash: string };
type Fetch = typeof fetch;

const propfind = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontenttype/><d:getcontentlength/><d:getetag/></d:prop></d:propfind>`;

function segments(value: string, allowEmpty = false): string[] {
  const clean = value.replace(/^\/+|\/+$/g, "");
  if (!clean && allowEmpty) return [];
  const parts = clean.split("/");
  if (!parts.length || parts.some((part) => !part || part === "." || part === ".." || part.includes("\0"))) {
    throw new NextcloudError("failed");
  }
  return parts;
}

function value(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function array<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function completePdf(bytes: Buffer): boolean {
  return bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))
    && /%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(bytes.subarray(-1024).toString("latin1"));
}

export class Nextcloud {
  private readonly origin: string;
  private readonly davPath: string;
  private readonly authorization: string;
  private readonly folderParts: string[];
  private readonly archiveParts: string[];
  private readonly request: Fetch;

  constructor(baseUrl: string, username: string, appPassword: string, folder: string, archiveFolder: string, request: Fetch = fetch) {
    const base = URL.parse(baseUrl);
    if (!base || base.protocol !== "https:" || base.search || base.hash || base.username || base.password) throw new NextcloudError("failed");
    if (!username || username.includes("/") || !appPassword) throw new NextcloudError("failed");
    this.origin = base.origin;
    const prefix = base.pathname.replace(/\/+$/, "");
    this.davPath = `${prefix}/remote.php/dav/files/${encodeURIComponent(username)}/`;
    this.authorization = "Basic " + Buffer.from(username + ":" + appPassword).toString("base64");
    this.folderParts = segments(folder, true);
    this.archiveParts = [...this.folderParts, ...segments(archiveFolder)];
    this.request = request;
  }

  private url(parts: string[]): string {
    return this.origin + this.davPath + parts.map(encodeURIComponent).join("/");
  }

  private path(value: string): string[] {
    return [...this.folderParts, ...segments(value)];
  }

  private async response(method: string, parts: string[], headers: Record<string, string> = {}, body?: string | Uint8Array): Promise<Response> {
    let response: Response;
    try {
      const requestBody = typeof body === "string" ? body : body ? Uint8Array.from(body).buffer : undefined;
      response = await this.request(this.url(parts), {
        method, body: requestBody, redirect: "error", signal: AbortSignal.timeout(25_000),
        headers: { Authorization: this.authorization, ...headers },
      });
    } catch (error) {
      if (error instanceof NextcloudError) throw error;
      throw new NextcloudError("failed");
    }
    const reject = async (code: NextcloudCode): Promise<never> => {
      await response.body?.cancel();
      throw new NextcloudError(code, response.status);
    };
    if (response.status === 401) return reject("auth");
    if (response.status === 403) return reject("permission");
    if (response.status === 404) return reject("missing");
    if (response.status === 429) return reject("limit");
    if (response.status === 507) return reject("quota");
    return response;
  }

  private async bytes(response: Response, limit: number): Promise<Buffer> {
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > limit) {
      await response.body?.cancel();
      throw new NextcloudError("size");
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > limit) {
            await reader.cancel();
            throw new NextcloudError("size");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    return Buffer.concat(chunks);
  }

  private relative(href: string): string | undefined {
    let url: URL;
    try {
      url = new URL(href, this.origin);
    } catch {
      throw new NextcloudError("failed");
    }
    if (url.origin !== this.origin || !url.pathname.startsWith(this.davPath)) throw new NextcloudError("failed");
    const encoded = url.pathname.slice(this.davPath.length).replace(/\/+$/, "");
    let decoded: string;
    try {
      decoded = encoded.split("/").map(decodeURIComponent).join("/");
    } catch {
      throw new NextcloudError("failed");
    }
    const prefix = this.folderParts.join("/");
    if (decoded === prefix) return undefined;
    const relative = prefix ? decoded.slice(prefix.length + 1) : decoded;
    if ((prefix && !decoded.startsWith(prefix + "/")) || !relative || relative.includes("/")) return undefined;
    segments(relative);
    return relative;
  }

  private async properties(parts: string[], depth: "0" | "1"): Promise<Record<string, unknown>[]> {
    const response = await this.response("PROPFIND", parts, { Depth: depth, "Content-Type": "application/xml; charset=utf-8" }, propfind);
    if (response.status !== 207) {
      await response.body?.cancel();
      throw new NextcloudError("failed", response.status);
    }
    const text = (await this.bytes(response, 2 * 1024 * 1024)).toString("utf8");
    let parsed: Record<string, unknown>;
    try {
      parsed = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false }).parse(text) as Record<string, unknown>;
    } catch {
      throw new NextcloudError("failed");
    }
    const multistatus = parsed.multistatus as Record<string, unknown> | undefined;
    return array(multistatus?.response as Record<string, unknown> | Record<string, unknown>[] | undefined);
  }

  private property(entry: Record<string, unknown>): Record<string, unknown> {
    for (const propstat of array(entry.propstat as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      if (/\s200\s/.test(value(propstat.status))) return (propstat.prop as Record<string, unknown>) ?? {};
    }
    return {};
  }

  async list(): Promise<NextcloudFile[]> {
    const responses = await this.properties(this.folderParts, "1");
    if (responses.length > 1001) throw new NextcloudError("size");
    const files: NextcloudFile[] = [];
    for (const entry of responses) {
      const path = this.relative(value(entry.href));
      if (!path) continue;
      const prop = this.property(entry);
      if ((prop.resourcetype as Record<string, unknown> | undefined)?.collection !== undefined) continue;
      const size = Number(value(prop.getcontentlength));
      const revision = value(prop.getetag);
      const contentType = value(prop.getcontenttype).toLowerCase();
      if (!path.toLowerCase().endsWith(".pdf") || (contentType && contentType !== "application/pdf")
          || !Number.isSafeInteger(size) || size < 1 || size > 10 * 1024 * 1024 || !revision) continue;
      files.push({ id: path, path, name: path, revision, size });
    }
    return files.sort((left, right) => left.name.localeCompare(right.name, "de"));
  }

  async source(path: string, revision: string): Promise<{ file: NextcloudFile; pdf: Buffer }> {
    const file = (await this.list()).find((candidate) => candidate.path === path && candidate.revision === revision);
    if (!file) throw new NextcloudError("changed");
    const response = await this.response("GET", this.path(path), { "If-Match": revision, Accept: "application/pdf" });
    if (response.status === 412) throw new NextcloudError("changed", response.status);
    if (!response.ok) {
      await response.body?.cancel();
      throw new NextcloudError("failed", response.status);
    }
    const bytes = await this.bytes(response, 10 * 1024 * 1024);
    if (!completePdf(bytes)) throw new NextcloudError("pdf");
    return { file, pdf: bytes };
  }

  private async ensureArchive(): Promise<void> {
    for (let count = this.folderParts.length + 1; count <= this.archiveParts.length; count++) {
      const parts = this.archiveParts.slice(0, count);
      try {
        const response = await this.response("PROPFIND", parts, { Depth: "0", "Content-Type": "application/xml; charset=utf-8" }, propfind);
        if (response.status === 207) {
          await response.body?.cancel();
          continue;
        }
        await response.body?.cancel();
        throw new NextcloudError("failed", response.status);
      } catch (error) {
        if (!(error instanceof NextcloudError) || error.code !== "missing") throw error;
      }
      const created = await this.response("MKCOL", parts);
      await created.body?.cancel();
      if (created.status !== 201 && created.status !== 405) throw new NextcloudError("failed", created.status);
    }
  }

  archivePaths(source: string, id: string, delivery: boolean): { pdf: string; audit?: string } {
    const base = segments(source).at(-1)!.replace(/\.pdf$/i, "").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80) || "document";
    const prefix = [...this.archiveParts, `${base}.blocksign-${id}`].map((part) => encodeURIComponent(part)).join("/");
    return delivery ? { pdf: prefix + ".delivered.pdf" } : { pdf: prefix + ".signed.pdf", audit: prefix + ".audit.json" };
  }

  private archivedParts(encodedPath: string): string[] {
    const decoded = encodedPath.split("/").map((part) => {
      try { return decodeURIComponent(part); } catch { throw new NextcloudError("failed"); }
    });
    if (decoded.length !== this.archiveParts.length + 1
        || decoded.some((part, index) => index < this.archiveParts.length && part !== this.archiveParts[index])) {
      throw new NextcloudError("failed");
    }
    return decoded;
  }

  async matches(file: ArchivedFile): Promise<boolean> {
    try {
      const response = await this.response("GET", this.archivedParts(file.path));
      if (!response.ok) {
        await response.body?.cancel();
        return false;
      }
      const bytes = await this.bytes(response, 16 * 1024 * 1024);
      return sha256(bytes) === file.hash;
    } catch (error) {
      if (error instanceof NextcloudError && error.code === "missing") return false;
      throw error;
    }
  }

  async archive(files: { path: string; content: Buffer; contentType: string }[]): Promise<ArchivedFile[]> {
    await this.ensureArchive();
    const archived: ArchivedFile[] = [];
    for (const file of files) {
      const record = { path: file.path, hash: sha256(file.content) };
      const response = await this.response("PUT", this.archivedParts(file.path), {
        "Content-Type": file.contentType, "If-None-Match": "*", "OC-Checksum": "SHA256:" + record.hash,
      }, file.content);
      await response.body?.cancel();
      if (response.status === 201) {
        archived.push(record);
        continue;
      }
      if (response.status === 412 && await this.matches(record)) {
        archived.push(record);
        continue;
      }
      if (response.status === 412) throw new NextcloudError("conflict", response.status);
      throw new NextcloudError("failed", response.status);
    }
    return archived;
  }
}
