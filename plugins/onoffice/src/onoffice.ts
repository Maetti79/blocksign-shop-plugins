import { createHmac, timingSafeEqual } from "node:crypto";

type Action = "read" | "get" | "create" | "do";
type Fields = Record<string, unknown>;
export type Credentials = { token: string; secret: string };
export type RecordScope = { module: "estate" | "address"; recordId: number };
export type Launch = { user: string; claim: string; until: number };
export type Activation = Launch & { token: string; cacheId: string };
export type FileEntry = { id: number; name: string };
export const pdfLimit = 10 * 1024 * 1024;

export function positiveId(value: unknown): number {
  const id = typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : 0;
}

// PHP http_build_query() defaults to RFC 1738, with spaces represented by "+".
function encode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*~]/g, (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase())
    .replaceAll("%20", "+");
}

export function marketplaceLaunch(
  url: URL, origin: string, secret: string, customer: string, now = Date.now(),
): Launch | null {
  const query = url.searchParams;
  const keys = [...query.keys()].sort();
  if (new Set(keys).size !== keys.length || keys.some((key) => !/^[a-zA-Z0-9_]+$/.test(key))) return null;
  const signature = query.get("signature") ?? "";
  if (!/^[0-9a-f]{64}$/.test(signature)) return null;

  const canonical = keys.filter((key) => key !== "signature")
    .map((key) => encode(key) + "=" + encode(query.get(key)!)).join("&");
  const expected = createHmac("sha256", secret).update(origin + url.pathname + "?" + canonical).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return null;

  const timestamp = positiveId(query.get("timestamp")) * 1000;
  const user = query.get("userId") ?? "";
  const claim = query.get("apiClaim") ?? "";
  if (Math.abs(now - timestamp) > 5 * 60_000 || query.get("customerWebId") !== customer
      || !/^[a-zA-Z0-9_-]{1,128}$/.test(user) || !claim || claim.length > 4096) return null;
  return { user, claim, until: timestamp + 5 * 60_000 };
}

async function responseJson(response: Response, maxBytes: number): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("onOffice HTTP error");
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
        throw new Error("onOffice response exceeds size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function object(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

export class OnOffice {
  private readonly credentials: Credentials;
  private readonly launch: Launch;
  private readonly request: typeof fetch;
  constructor(credentials: Credentials, launch: Launch, request = fetch) {
    this.credentials = credentials;
    this.launch = launch;
    this.request = request;
  }

  private async call(
    action: Action, resourcetype: string, resourceid: string | null, parameters: Fields, maxBytes = 1024 * 1024,
  ): Promise<Fields[]> {
    if (Date.now() > this.launch.until) throw new Error("onOffice launch expired");
    const { token, secret } = this.credentials;
    const timestamp = Math.floor(Date.now() / 1000);
    const actionid = "urn:onoffice-de-ns:smart:2.5:smartml:action:" + action;
    const hmac = createHmac("sha256", secret).update(timestamp + token + resourcetype + actionid).digest("base64");
    const response = await this.request("https://api.onoffice.de/api/stable/api.php", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        token,
        request: { actions: [{
          actionid, resourcetype, resourceid, identifier: "", timestamp, hmac_version: 2, hmac,
          parameters: { ...parameters, extendedclaim: this.launch.claim },
        }] },
      }),
    });
    const envelope = object(await responseJson(response, maxBytes));
    const status = object(envelope.status);
    const results = object(envelope.response).results;
    const result = Array.isArray(results) && results.length === 1 ? object(results[0]) : {};
    if (status.code !== 200 || status.errorcode !== 0 || object(result.status).errorcode !== 0) {
      throw new Error("onOffice action failed");
    }
    const records = object(result.data).records;
    return Array.isArray(records) ? records.map(object) : [];
  }

  private filesFor(scope: RecordScope, parameters: Fields, maxBytes?: number): Promise<Fields[]> {
    return this.call("get", "file", scope.module, { [scope.module + "id"]: scope.recordId, ...parameters }, maxBytes);
  }

  async canRead(scope: RecordScope): Promise<boolean> {
    const records = scope.module === "estate"
      ? await this.call("read", "estate", String(scope.recordId), { data: ["Id"] })
      : await this.call("read", "address", "", { recordids: [scope.recordId], data: ["Anrede"] });
    return records.length === 1 && positiveId(records[0].id) === scope.recordId;
  }

  async files(scope: RecordScope, offset: number): Promise<{ files: FileEntry[]; hasNext: boolean }> {
    const records = await this.filesFor(scope, { listlimit: 100, listoffset: offset });
    const files = records.flatMap((record) => {
      const fields = object(record.elements);
      const id = positiveId(record.id);
      if (!id || typeof fields.filename !== "string" || !/\.pdf$/i.test(fields.filename)
          || Number(fields.fileSize) > pdfLimit) return [];
      const name = typeof fields.originalname === "string" && fields.originalname ? fields.originalname : fields.filename;
      return [{ id, name: name.slice(0, 255) }];
    });
    return { files, hasNext: records.length === 100 };
  }

  async download(scope: RecordScope, fileId: number): Promise<{ file: FileEntry; pdf: Buffer }> {
    const records = await this.filesFor(scope, { fileid: fileId }, 15 * 1024 * 1024);
    const fields = object(records[0]?.elements);
    const { filename, originalname, content } = fields;
    if (records.length !== 1 || positiveId(records[0].id) !== fileId || typeof filename !== "string"
        || !/\.pdf$/i.test(filename) || typeof content !== "string") {
      throw new Error("Unexpected onOffice file");
    }
    const pdf = Buffer.from(content, "base64");
    if (pdf.length > pdfLimit || pdf.subarray(0, 5).toString() !== "%PDF-"
        || !/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(pdf.subarray(-1024).toString("latin1"))) {
      throw new Error("Invalid onOffice PDF");
    }
    return { file: { id: fileId, name: (typeof originalname === "string" && originalname ? originalname : filename).slice(0, 255) }, pdf };
  }

  async activate(cacheId: string): Promise<void> {
    await this.call("do", "unlockProvider", null, { parameterCacheId: cacheId });
  }

  async createActivity(scope: RecordScope, note: string): Promise<number> {
    const record = scope.module === "estate" ? { estateid: scope.recordId } : { addressids: [scope.recordId] };
    const [activity] = await this.call("create", "agentslog", "", { ...record, note });
    const id = positiveId(activity?.id);
    if (!id) throw new Error("onOffice did not confirm the activity ID");
    return id;
  }

  async stagePdf(pdf: Buffer): Promise<string> {
    const [record] = await this.call("do", "uploadfile", null, { data: pdf.toString("base64") });
    const uploadId = object(record?.elements).tmpUploadId;
    if (typeof uploadId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(uploadId)) {
      throw new Error("onOffice did not confirm the temporary upload");
    }
    return uploadId;
  }

  async attachPdf(activityId: number, filename: string, uploadId: string): Promise<number> {
    const [record] = await this.call("do", "uploadfile", null, {
      module: "agentsLog", relatedRecordId: activityId, file: filename, tmpUploadId: uploadId,
    });
    const fields = object(record?.elements);
    const fileId = positiveId(fields.fileId);
    if (!fileId || fields.success !== "success") {
      throw new Error("onOffice did not confirm the activity attachment");
    }
    return fileId;
  }
}
