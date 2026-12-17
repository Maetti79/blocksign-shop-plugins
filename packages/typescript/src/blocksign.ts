import { createHash, randomBytes } from "node:crypto";

export type DocumentType = "signature" | "pod";
export type Level = "aes" | "fes" | "qes";
export type Placement =
  | { document_type: "signature"; signature_level: Level; page: number; x: number; y: number }
  | { document_type: "pod"; signature_level: Level };

export interface SignerName {
  signer_firstname?: string;
  signer_lastname?: string;
}

export function signerName(input: SignerName = {}): SignerName {
  const name: SignerName = {};
  for (const key of ["signer_firstname", "signer_lastname"] as const) {
    const value = input[key];
    if (value == null) continue;
    if (typeof value !== "string" || /[\u0000-\u001f\u007f]/u.test(value) || [...value.trim()].length > 100) {
      throw new Error("Invalid recipient name.");
    }
    if (value.trim()) name[key] = value.trim();
  }
  return name;
}

export interface Document {
  signer?: SignerName;
  file: string;
  hash: string;
  placement: PlacementInput;
  phase: "upload" | "upload_pending_review" | "prepare" | "prepare_pending_review" | "send" | "verify_send" | "status" | "delivery_invite" | "delivery_invite_pending_review" | "delivery_status";
  completed: boolean;
  documentId?: string;
  requestId?: string;
}
export class BlockSignResponseError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function sha256(body: Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

export interface PlacementInput {
  document_type?: DocumentType | "PoD" | "POD" | "Signature";
  // Older packages wrote "pod" into the level. It is an input alias only.
  signature_level?: Level | "ees" | Uppercase<Level | "ees"> | "pod" | "POD" | "PoD";
  page?: number;
  x?: number;
  y?: number;
}

export function placement(value: PlacementInput = {}): Placement {
  const { signature_level = "aes", page = 1, x = 50, y = 50 } = value;
  const raw = signature_level.toLowerCase();
  const kind = value.document_type === undefined ? (raw === "pod" ? "pod" : "signature") : value.document_type.toLowerCase();
  const level = raw === "ees" || (raw === "pod" && kind === "pod") ? "aes" : raw;
  if (level !== "aes" && level !== "fes" && level !== "qes") throw new Error("Invalid BlockSign signature level.");
  if (kind === "pod") return { document_type: "pod", signature_level: level };
  if (kind !== "signature" || !Number.isSafeInteger(page) || page < 1
      || ![x, y].every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0)) {
    throw new Error("Invalid BlockSign document type or placement.");
  }
  return { document_type: "signature", signature_level: level, page, x, y };
}

export function isDelivery(value: PlacementInput): boolean {
  return placement(value).document_type === "pod";
}

// Preserve pre-upgrade invitation keys for existing signatures and legacy delivery proofs.
export function placementIdentity(value: PlacementInput) {
  const spec = placement(value);
  if (spec.document_type === "pod") {
    return spec.signature_level === "aes" ? { signature_level: "pod", page: 1, x: 50, y: 50 } : spec;
  }
  return { signature_level: spec.signature_level, page: spec.page, x: spec.x, y: spec.y };
}

function completePdf(pdf: unknown): pdf is Buffer {
  return Buffer.isBuffer(pdf) && pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))
    && /%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(pdf.subarray(-1024).toString("latin1"));
}

function uuid(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("Invalid BlockSign response identifier.");
  }
  return value;
}

export type Transport = (method: string, path: string, contentType: string, body?: string | Uint8Array<ArrayBuffer>) => Promise<unknown>;

export function transport(key: import("./connect.ts").Credential): Transport {
  return async (method, path, contentType, body) => {
    if (!path.startsWith("/api/")) throw new Error("Invalid API path");
    const apiKey = typeof key === "string" ? key : await key(method, path);
    const response = await fetch("https://blocksign.io" + path, {
      method, body, redirect: "error", signal: AbortSignal.timeout(25_000),
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": contentType, Accept: contentType === "application/pdf" ? contentType : "application/json" },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new BlockSignResponseError("BlockSign API request failed.", response.status);
    }

    const limit = contentType === "application/pdf" ? 16 * 1024 * 1024 : 1024 * 1024;
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > limit) {
            await reader.cancel();
            throw new Error("BlockSign response exceeds the size limit.");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    const data = Buffer.concat(chunks);
    return contentType === "application/pdf" ? data : JSON.parse(data.toString("utf8"));
  };
}

function json(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid BlockSign response.");
  return value as Record<string, unknown>;
}

export type AdvanceOptions = { verifySendOnRetry?: boolean };

export async function advance(
  document: Document, email: string, persist: () => void, read: () => Promise<Buffer>, request: Transport,
  options: AdvanceOptions = {},
): Promise<boolean> {
  if (document.completed || document.phase.endsWith("_pending_review")) return false;
  const position = placement(document.placement);
  const delivery = position.document_type === "pod";
  const name = signerName(document.signer);
  document.placement = position;
  if (document.signer) document.signer = name;
  if (typeof email !== "string" || email.length > 254 || /[\x00-\x1f\x7f]/.test(email)
      || !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email)) {
    throw new Error("Invalid BlockSign recipient.");
  }
  const stage = (phase: Document["phase"]): void => {
    document.phase = phase;
    persist();
  };
  // A stored "send" from an earlier version may already have reached BlockSign.
  if (options.verifySendOnRetry !== false && document.phase === "send") stage("verify_send");
  if (document.phase === "upload") {
    const pdf = await read();
    if (!completePdf(pdf) || pdf.length > 10 * 1024 * 1024 || sha256(pdf) !== document.hash) {
      throw new Error("Agreement content has changed or is not a complete PDF.");
    }
    const boundary = randomBytes(24).toString("hex");
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="agreement.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      pdf, Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    stage("upload_pending_review");
    const uploaded = json(await request("POST", delivery ? "/api/upload-document" : "/api/v1/documents", "multipart/form-data; boundary=" + boundary, body));
    document.documentId = uuid(uploaded[delivery ? "uuid" : "document_id"]);
    stage(delivery ? "delivery_invite" : "prepare");
  }

  if (document.phase === "prepare" || document.phase === "delivery_invite") {
    if ((document.phase === "delivery_invite") !== delivery) throw new Error("BlockSign document type mismatch.");
    const sendingDelivery = delivery;
    const fileId = uuid(document.documentId);
    stage(sendingDelivery ? "delivery_invite_pending_review" : "prepare_pending_review");
    try {
      if (sendingDelivery) {
        const invitation = json(await request("POST", "/api/invite-for-sign", "application/json", JSON.stringify({
          uuid: fileId, email, type: "pod", signature_level: position.signature_level,
          firstname: name.signer_firstname, lastname: name.signer_lastname,
        })));
        if (invitation.uuid !== fileId || String(invitation.email).toLowerCase() !== email.toLowerCase()
            || invitation.success !== "invitation email sent") throw new Error("BlockSign did not confirm the expected recipient.");
        stage("delivery_status");
      } else {
        const prepared = json(await request("POST", "/api/v1/signature-requests", "application/json", JSON.stringify({
          document_id: fileId, signer_email: email, ...name, signature_level: position.signature_level,
          page: position.page, x: position.x, y: position.y,
        })));
        document.requestId = uuid(prepared.request_id);
        stage("send");
      }
    } catch (error) {
      if (!(error instanceof BlockSignResponseError) || error.status !== 409) throw error;
      stage(sendingDelivery ? "delivery_invite" : "prepare");
      return true;
    }
  }

  if (document.phase === "send") {
    // Persist before the POST. On a lost response, reconcile via GET using the known request ID.
    if (options.verifySendOnRetry !== false) stage("verify_send");
    const sent = json(await request("POST", `/api/v1/signature-requests/${uuid(document.requestId)}/send`, "application/json"));
    if (!sent.sent_at && sent.completed !== true) return true;
    stage("status");
  }

  if (document.phase === "status" || document.phase === "verify_send") {
    const status = json(await request("GET", `/api/v1/signature-requests/${uuid(document.requestId)}`, "application/json"));
    if (status.request_id !== document.requestId || status.document_id !== document.documentId) {
      throw new Error("BlockSign status does not match the requested document.");
    }
    if (status.completed === true) {
      if (!Array.isArray(status.signers) || !status.signers.some((signer) => signer?.signed_at && typeof signer.email === "string" && signer.email.toLowerCase() === email.toLowerCase())) {
        throw new Error("BlockSign has not confirmed the expected signer.");
      }
      document.phase = "status";
      document.completed = true;
      persist();
      return false;
    }
    if (document.phase === "verify_send" && status.sent_at) stage("status");
    return !["canceled", "cancelled", "declined", "expired"].includes(String(status.status));
  }

  if (document.phase === "delivery_status") {
    const query = new URLSearchParams({ uuid: uuid(document.documentId), email });
    try {
      const delivered = json(await request("GET", "/api/documents/signed_status?" + query, "application/json"));
      if (delivered.success !== "Document is signed") return true;
    } catch (error) {
      if (error instanceof BlockSignResponseError && error.status === 404) return true;
      throw error;
    }
    document.completed = true;
    persist();
  }
  return false;
}

export async function evidence(
  document: Document, request: Transport, kind?: "pdf" | "audit",
): Promise<{ name: string; content: Buffer }[]> {
  if (!document.completed) throw new Error("Unconfirmed BlockSign document.");
  const delivery = isDelivery(document.placement);
  const id = uuid(delivery ? document.documentId : document.requestId);
  const files: { name: string; content: Buffer }[] = [];
  if (kind !== "audit") {
    const path = delivery ? "/api/download-document?uuid=" + id : `/api/v1/signature-requests/${id}/document`;
    const pdf = await request("GET", path, "application/pdf");
    if (!completePdf(pdf)) {
      throw new Error("BlockSign did not return a complete PDF.");
    }
    files.push({ name: id + (delivery ? ".delivery.pdf" : ".pdf"), content: pdf });
  }
  if (!delivery && kind !== "pdf") {
    const audit = json(await request("GET", `/api/v1/signature-requests/${id}/audit-trail`, "application/json"));
    if (audit.request_id !== id || !Array.isArray(audit.signatures)) throw new Error("Invalid BlockSign audit trail.");
    files.push({ name: id + ".audit.json", content: Buffer.from(JSON.stringify(audit, null, 2) + "\n") });
  }
  return files;
}
