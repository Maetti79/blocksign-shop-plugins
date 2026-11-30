import { createHash, randomBytes } from "node:crypto";

type Fields = Record<string, unknown>;
export type CaseType = "Kunde" | "Vertrag" | "Schaden";
export type CaseScope = { module: CaseType; recordId: string };
type OAuthOptions = { origin: string; clientId: string; clientSecret: string };
export type Identity = { subject: string; token: string; until: number };
export type CaseRecord = { scope: CaseScope; amsidnr: string };

export const caseLabels: Record<CaseType, string> = { Kunde: "Kunde", Vertrag: "Vertrag", Schaden: "Schaden" };
export const environments = {
  production: { auth: "https://account.assfinetcloud.de", api: "https://drive-azure.assfinet.de" },
  staging: { auth: "https://account-staging.assfinetcloud.de", api: "https://drive-staging.assfinetcloud.de" },
};
export const callbackPath = "/assfinet/callback";
const pdfLimit = 10 * 1024 * 1024;

export function uuid(value: unknown): string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    && value !== "00000000-0000-0000-0000-000000000000" ? value.toLowerCase() : "";
}

export function caseScope(fields: URLSearchParams): CaseScope | undefined {
  const module = fields.get("case");
  const recordId = uuid(fields.get("record")?.trim());
  return module && Object.hasOwn(caseLabels, module) && recordId ? { module: module as CaseType, recordId } : undefined;
}

function object(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

async function bytes(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("assfinet API request failed");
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
        throw new Error("assfinet response exceeds size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

async function json(response: Response, maxBytes = 1024 * 1024): Promise<unknown> {
  return JSON.parse((await bytes(response, maxBytes)).toString("utf8"));
}

export function authorize(options: OAuthOptions, auth: string) {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const params = new URLSearchParams({
    response_type: "code", client_id: options.clientId, scope: "openid drive", state,
    redirect_uri: options.origin + callbackPath, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return { verifier, state, location: auth + "/connect/authorize?" + params };
}

export async function exchange(
  options: OAuthOptions, auth: string, code: string, verifier: string, request: typeof fetch,
): Promise<Identity> {
  const credentials = await request(auth + "/connect/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({
      grant_type: "authorization_code", code, client_id: options.clientId, client_secret: options.clientSecret,
      redirect_uri: options.origin + callbackPath, code_verifier: verifier,
    }),
  });
  const result = object(await json(credentials, 64 * 1024));
  const { access_token: token, expires_in: expiry, token_type: type } = result;
  if (typeof token !== "string" || !/^[a-zA-Z0-9._~+\/-]+={0,2}$/.test(token) || token.length > 16_384
      || typeof type !== "string" || type.toLowerCase() !== "bearer" || !Number.isSafeInteger(expiry) || Number(expiry) < 1) {
    throw new Error("Unusable assfinet OAuth token");
  }
  const until = Date.now() + Math.min(Number(expiry), 3600) * 1000;
  const profile = await request(auth + "/connect/userinfo", {
    redirect: "error", signal: AbortSignal.timeout(15_000), headers: { Authorization: "Bearer " + token },
  });
  const { sub } = object(await json(profile, 64 * 1024));
  if (typeof sub !== "string" || !sub || sub.length > 255) throw new Error("No assfinet account identity");
  return { token, until, subject: sub };
}

export class Assfinet {
  private readonly origin: string;
  private readonly identity: Identity;
  private readonly license: string;
  private readonly storageHosts: Set<string>;
  private readonly request: typeof fetch;

  constructor(origin: string, identity: Identity, license: string, storageHosts: string[], request: typeof fetch = fetch) {
    this.origin = origin;
    this.identity = identity;
    this.license = license;
    this.storageHosts = new Set(storageHosts);
    this.request = request;
  }

  private call(path: string, method: "GET" | "POST" = "GET", data?: Fields | FormData): Promise<Response> {
    if (Date.now() >= this.identity.until) throw new Error("assfinet login expired");
    const headers: Record<string, string> = { Authorization: "Bearer " + this.identity.token, Accept: "application/json" };
    if (data && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
    return this.request(this.origin + path, {
      method, headers, body: data instanceof FormData ? data : data && JSON.stringify(data),
      redirect: "error", signal: AbortSignal.timeout(20_000),
    });
  }

  private casePath({ module, recordId }: CaseScope): string {
    return `/api/v1/Ams/${module}/${recordId}`;
  }

  async record(scope: CaseScope): Promise<CaseRecord> {
    const data = object(await json(await this.call(this.casePath(scope) + "?accessMode=Mitarbeiter&fields=Id,Amsidnr,License")));
    if (uuid(data.Id) !== scope.recordId || data.License !== this.license
        || typeof data.Amsidnr !== "string" || !data.Amsidnr || data.Amsidnr.length > 128) {
      throw new Error("assfinet record outside configured license");
    }
    return { scope, amsidnr: data.Amsidnr };
  }

  private async briefs(record: CaseRecord): Promise<Fields[]> {
    const path = this.casePath(record.scope) + "/Brief?accessMode=Mitarbeiter&fields=Id,Titel,DmsTitel,Brieftyp,License,FileGuid";
    const documents = await json(await this.call(path), 4 * 1024 * 1024);
    if (!Array.isArray(documents)) throw new Error("Unexpected assfinet document list");
    return documents.map(object);
  }

  async files(record: CaseRecord): Promise<{ id: string; name: string }[]> {
    return (await this.briefs(record)).flatMap(({ Id, Titel, DmsTitel, Brieftyp, License, FileGuid }) => {
      const id = uuid(Id);
      if (!id || !uuid(FileGuid) || License !== this.license || String(Brieftyp).toUpperCase() !== "DMS-PDF") return [];
      const name = [Titel, DmsTitel].find((label) => typeof label === "string" && label.trim());
      return [{ id, name: typeof name === "string" ? name.slice(0, 255) : id + ".pdf" }];
    });
  }

  async hasArchived(record: CaseRecord, id: string, fileId: string): Promise<boolean> {
    return (await this.briefs(record)).some((brief) => uuid(brief.Id) === id
      && uuid(brief.FileGuid) === fileId && brief.License === this.license);
  }

  async download(record: CaseRecord, documentId: string): Promise<{ file: { id: string; name: string }; pdf: Buffer }> {
    const file = (await this.files(record)).find(({ id }) => id === documentId);
    if (!file) throw new Error("Invalid source document");
    const path = this.casePath(record.scope) + "/Brief/" + file.id + "/Download?accessMode=Mitarbeiter&showInline=false";
    const { Url } = object(await json(await this.call(path, "POST")));
    if (typeof Url !== "string") throw new Error("assfinet did not provide a download URL");
    const url = new URL(Url);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !this.storageHosts.has(url.hostname)) {
      throw new Error("Unapproved assfinet storage origin");
    }
    const result = await this.request(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
    const pdf = await bytes(result, pdfLimit);
    if (pdf.subarray(0, 5).toString() !== "%PDF-" || !/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(pdf.subarray(-1024).toString("latin1"))) {
      throw new Error("Invalid assfinet PDF");
    }
    return { file, pdf };
  }

  async upload(pdf: Buffer<ArrayBuffer>, filename: string): Promise<string> {
    const result = object(await json(await this.call("/api/v1/File", "POST", {
      License: this.license, Name: filename, Mime: "application/pdf",
    })));
    const fileId = uuid(result.FileGuid);
    if (!fileId) throw new Error("Missing assfinet storage file ID");
    if (result.UploadNeeded !== false) {
      const form = new FormData();
      form.set("fileToUpload", "fileToUpload");
      form.set("file", new Blob([pdf], { type: "application/pdf" }), filename);
      if (await json(await this.call(`/api/v1/File/${fileId}/FileData`, "POST", form)) !== true) {
        throw new Error("assfinet rejected the file");
      }
    }
    return fileId;
  }

  async archive(record: CaseRecord, id: string, fileId: string, title: string): Promise<void> {
    const query = new URLSearchParams({ accessMode: "Mitarbeiter", license: this.license });
    const date = new Date().toISOString();
    const response = await this.call(this.casePath(record.scope) + "/Brief?" + query, "POST", {
      Brief: {
        Id: id, Amsidnr: "P-" + id, Key: record.amsidnr, Brieftyp: "DMS-PDF",
        License: this.license, FileGuid: fileId, Titel: title, Erstellt: date, ArchiviertAm: date,
        Bearbeiter: "BlockSign", PublicAccess: false,
      },
    });
    if (response.status === 204) return;
    const created = object(await json(response));
    if (uuid(created.Id) !== id) throw new Error("Unconfirmed assfinet filing");
  }
}
