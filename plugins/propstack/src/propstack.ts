import { sha256 } from "../../../packages/typescript/src/blocksign.ts";

type Fields = Record<string, unknown>;
export const recordLabels = { client: "Kontakt", property: "Immobilie", project: "Projekt" } as const;
const recordPaths = { client: "contacts", property: "units", project: "projects" } as const;
export type Scope = { module: keyof typeof recordLabels; recordId: number };
type RecordFile = { id: number; name: string; url: string; revision: string };
const apiOrigin = "https://api.propstack.de";
const pageSize = 50;
const sourceLimit = 10 * 1024 * 1024;
const evidenceLimit = 16 * 1024 * 1024;
const archiveTag = "BlockSign";

export class PropstackError extends Error {
  readonly code: "changed" | "host" | "size" | "pdf" | "rejected" | "permission" | "limit" | "invalid";

  constructor(code: PropstackError["code"]) {
    super(code);
    this.code = code;
  }
}

export class ArchiveRejected extends PropstackError {}

export function positiveId(value: unknown): number {
  const number = typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  return typeof number === "number" && Number.isSafeInteger(number) && number > 0 ? number : 0;
}

export function readScope(query: URLSearchParams): Scope | undefined {
  if (query.getAll("case").length !== 1 || query.getAll("record").length !== 1) return;
  const module = query.get("case");
  const recordId = positiveId(query.get("record")?.trim());
  return module && Object.hasOwn(recordLabels, module) && recordId ? { module: module as Scope["module"], recordId } : undefined;
}

function object(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

async function bytes(response: Response, maxBytes: number, file = false): Promise<Buffer> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 429) throw new PropstackError("limit");
    throw new Error("Propstack request failed");
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) {
        await reader.cancel();
        if (file) throw new PropstackError("size");
        throw new Error("Propstack response exceeds the size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

export class Propstack {
  private readonly apiKey: string;
  private readonly downloadHosts: Set<string>;
  private readonly request: typeof fetch;

  constructor(apiKey: string, downloadHosts: string[], request: typeof fetch = fetch) {
    this.apiKey = apiKey;
    this.downloadHosts = new Set(downloadHosts);
    this.request = request;
  }

  private call(path: string, document?: Fields): Promise<Response> {
    return this.request(apiOrigin + "/v1" + path, {
      method: document ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: {
        "X-API-KEY": this.apiKey, Accept: "application/json",
        ...(document ? { "Content-Type": "application/json" } : {}),
      },
      body: document && JSON.stringify({ document }),
    });
  }

  private async json(path: string): Promise<Fields> {
    return object(JSON.parse((await bytes(await this.call(path), 4 * 1024 * 1024)).toString()));
  }

  async record(scope: Scope): Promise<{ title: string; recipient: string }> {
    const { module, recordId } = scope;
    const record = await this.json(`/${recordPaths[module]}/${recordId}` + (module === "property" ? "?new=1" : ""));
    if (positiveId(record.id) !== recordId) throw new Error("Propstack did not confirm the requested record");
    const title = [record.title, object(record.title).value, record.name].find((item) => typeof item === "string" && item.trim());
    const email = module === "client" && typeof record.email === "string" ? record.email.trim() : "";
    return {
      title: typeof title === "string" ? title.slice(0, 255) : "",
      recipient: email.length <= 254 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email) ? email : "",
    };
  }

  private async documents(scope: Scope, page: number, tag?: string): Promise<{ documents: Fields[]; hasNext: boolean }> {
    const query = new URLSearchParams({
      [scope.module]: String(scope.recordId), page: String(page), per: String(pageSize),
      order_by: "created_at,desc",
    });
    if (tag) query.set("tag", tag);
    const data = await this.json("/documents?" + query);
    if (!Array.isArray(data.documents)) throw new Error("Unexpected Propstack document list");
    const total = positiveId(object(data.meta).total_count);
    const hasNext = total ? page * pageSize < total : data.documents.length === pageSize;
    // V1 normally omits the parent IDs. Never use an explicitly conflicting association.
    const documents = data.documents.map(object).filter((document) =>
      Object.keys(recordLabels).every((key) => {
        const id = document[key + "_id"];
        return id == null || (key === scope.module && positiveId(id) === scope.recordId);
      }));
    return { documents, hasNext };
  }

  async files(scope: Scope, page: number): Promise<{ files: RecordFile[]; hasNext: boolean }> {
    const { documents, hasNext } = await this.documents(scope, page);
    const files = documents.flatMap((document) => {
      const { title, name, url } = document;
      const id = positiveId(document.id);
      if (!id || typeof url !== "string" || ![title, name].some((value) => typeof value === "string" && /\.pdf$/i.test(value))) return [];
      const label = typeof title === "string" && title.trim() ? title : typeof name === "string" ? name : String(id);
      // Signed URLs can rotate between the form and the submission.
      const revision = sha256(Buffer.from(JSON.stringify([id, title, name, document.token, document.updated_at])));
      return [{ id, name: label.slice(0, 255), url, revision }];
    });
    return { files, hasNext };
  }

  private async pdf(link: string, maxBytes: number): Promise<Buffer> {
    let url = new URL(link);
    const signal = AbortSignal.timeout(20_000);
    for (let redirects = 0; redirects < 4; redirects++) {
      if (url.protocol !== "https:" || url.port || url.username || url.password || !this.downloadHosts.has(url.hostname)) {
        throw new PropstackError("host");
      }
      // The document link is already issued by Propstack. The API key never follows it.
      const response = await this.request(url, { redirect: "manual", signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error("Invalid Propstack download redirect");
        url = new URL(location, url);
        continue;
      }
      const pdf = await bytes(response, maxBytes, true);
      if (pdf.subarray(0, 5).toString() !== "%PDF-" || !/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(pdf.subarray(-1024).toString("latin1"))) {
        throw new PropstackError("pdf");
      }
      return pdf;
    }
    throw new Error("Too many Propstack download redirects");
  }

  async source(scope: Scope, documentId: number, page: number, revision: string): Promise<{ file: { id: number; name: string }; pdf: Buffer }> {
    const { files } = await this.files(scope, page);
    const file = files.find((item) => item.id === documentId);
    if (!file || file.revision !== revision) throw new PropstackError("changed");
    return { file: { id: file.id, name: file.name }, pdf: await this.pdf(file.url, sourceLimit) };
  }

  async archive(scope: Scope, title: string, pdf: Buffer): Promise<void> {
    const response = await this.call("/documents", {
      [scope.module + "_id"]: scope.recordId,
      title, doc: "data:application/pdf;base64," + pdf.toString("base64"), tags: [archiveTag],
      is_private: true, on_landing_page: false, is_exposee: false, is_floorplan: false,
    });
    await response.body?.cancel();
    // Only explicit refusals allow a new, manual POST. Timeouts, conflicts and 5xx stay uncertain.
    if ([401, 403].includes(response.status)) throw new ArchiveRejected("permission");
    if (response.status === 429) throw new ArchiveRejected("limit");
    if ([400, 404, 413, 415, 422].includes(response.status)) throw new ArchiveRejected("rejected");
    if (!response.ok) throw new Error("Propstack did not confirm the document creation");
  }

  async findArchive(scope: Scope, title: string, expectedHash: string): Promise<boolean> {
    for (let page = 1; page <= 10; page++) {
      const { documents, hasNext } = await this.documents(scope, page, archiveTag);
      for (const document of documents) {
        if (document.title !== title || document.is_private !== true || document.on_landing_page !== false
            || document.is_exposee !== false || document.is_floorplan !== false || typeof document.url !== "string") continue;
        if (sha256(await this.pdf(document.url, evidenceLimit)) === expectedHash) return true;
      }
      if (!hasNext) return false;
    }
    return false;
  }
}
