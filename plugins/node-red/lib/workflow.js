"use strict";

const { createHash } = require("node:crypto");
const { BlockSignResponseError, multipartPdf } = require("./client");

const LEVELS = new Set(["aes", "fes", "qes"]);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TERMINAL = new Set(["canceled", "cancelled", "declined", "expired"]);

function object(value, label = "value") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid ${label}.`);
  return value;
}

function uuid(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw new Error("Invalid BlockSign response identifier.");
  return value;
}

function email(value) {
  if (typeof value !== "string" || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new Error("A valid signer email address is required.");
  }
  return value.toLowerCase();
}

function signerName(value = {}) {
  const names = {};
  for (const key of ["signer_firstname", "signer_lastname"]) {
    const part = value[key];
    if (part == null) continue;
    if (typeof part !== "string" || /[\u0000-\u001f\u007f]/u.test(part) || [...part.trim()].length > 100) {
      throw new Error("Invalid BlockSign recipient name.");
    }
    if (part.trim()) names[key] = part.trim();
  }
  return names;
}

function placement(input = {}) {
  const submitted = (input.level ?? input.signature_level ?? "aes").toLowerCase();
  const document_type = (input.document_type ?? (submitted === "pod" ? "pod" : "signature")).toLowerCase();
  const level = submitted === "ees" || (submitted === "pod" && document_type === "pod") ? "aes" : submitted;
  if (!["signature", "pod"].includes(document_type) || !LEVELS.has(level)) {
    throw new Error("Invalid BlockSign document type or signature level.");
  }
  if (document_type === "pod") return { document_type, signature_level: level };
  const result = {
    document_type, signature_level: level,
    page: input.page === undefined ? 1 : Number(input.page),
    x: input.x === undefined ? 50 : Number(input.x),
    y: input.y === undefined ? 50 : Number(input.y),
  };
  if (!Number.isSafeInteger(result.page) || result.page < 1
      || ![result.x, result.y].every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error("Invalid BlockSign signature placement.");
  }
  return result;
}

function validatePdf(pdf) {
  if (!Buffer.isBuffer(pdf)) throw new Error("msg.payload must contain a PDF Buffer.");
  if (pdf.length > 10 * 1024 * 1024) throw new Error("The PDF exceeds the 10 MiB limit.");
  if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))
      || !/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(pdf.subarray(-1024).toString("latin1"))) {
    throw new Error("msg.payload is not a complete PDF.");
  }
}

function validateIdempotencyKey(value) {
  if (typeof value !== "string" || value.length < 8 || value.length > 200 || /[\r\n]/.test(value)) {
    throw new Error("blocksign.idempotencyKey must contain 8 to 200 characters.");
  }
  return value;
}

function fingerprint(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function loadState(key, store) {
  const state = object(await store.load(key), "persisted BlockSign state");
  if (state.version !== 1 || state.keyFingerprint !== fingerprint(key)) {
    throw new Error("Persisted BlockSign state does not belong to this idempotency key.");
  }
  return state;
}

function sameJob(state, pdfHash, recipient, signaturePlacement, signer) {
  return state.pdfHash === pdfHash && state.email === recipient
    && JSON.stringify(signerName(state.signer)) === JSON.stringify(signer)
    && JSON.stringify(placement(state.placement)) === JSON.stringify(signaturePlacement);
}

function definitiveRejection(error) {
  return error instanceof BlockSignResponseError && [400, 401, 403, 404, 413, 422].includes(error.status);
}

async function upload(input, store, request) {
  const key = validateIdempotencyKey(input.idempotencyKey);
  const recipient = email(input.email);
  const signer = signerName(input);
  const signaturePlacement = placement(input);
  validatePdf(input.pdf);
  const pdfHash = fingerprint(input.pdf);
  const stored = await store.load(key);
  if (stored) {
    if (!sameJob(stored, pdfHash, recipient, signaturePlacement, signer)) {
      throw new Error("The idempotency key already belongs to a different document or recipient.");
    }
    if (stored.phase !== "upload") return result(stored);
  }
  const state = stored || {
    version: 1,
    keyFingerprint: fingerprint(key),
    pdfHash,
    email: recipient,
    signer,
    placement: signaturePlacement,
    phase: "upload",
    completed: false,
    reference: typeof input.reference === "string" ? input.reference.slice(0, 200) : undefined,
  };
  if (!stored) await store.save(key, state);
  state.phase = "upload_pending_review";
  await store.save(key, state);
  try {
    const multipart = multipartPdf(input.pdf);
    const path = signaturePlacement.document_type === "pod" ? "/api/upload-document" : "/api/v1/documents";
    const response = object(await request("POST", path, multipart.contentType, multipart.body), "BlockSign upload response");
    state.documentId = uuid(response[signaturePlacement.document_type === "pod" ? "uuid" : "document_id"]);
    state.phase = signaturePlacement.document_type === "pod" ? "delivery_invite" : "prepare";
    await store.save(key, state);
    return result(state);
  } catch (error) {
    if (definitiveRejection(error)) {
      state.phase = "upload";
      await store.save(key, state);
      return result(state, "blocked", error);
    }
    return result(state, "review_required", error);
  }
}

async function invite(input, store, request) {
  const key = validateIdempotencyKey(input.idempotencyKey);
  const state = await loadState(key, store);
  if (state.completed) return result(state, "completed");
  if (state.phase.endsWith("_pending_review")) return result(state, "review_required");
  if (state.phase === "verify_send") return signatureStatus(key, state, store, request);
  if (state.phase === "status" || state.phase === "delivery_status") return status(input, store, request);
  if (!state.documentId) throw new Error("Upload the PDF before sending the invitation.");

  const { document_type, ...coordinates } = placement(state.placement);
  if ((document_type === "pod") !== (state.phase === "delivery_invite")) {
    throw new Error("The document type does not match the stored BlockSign phase.");
  }
  if (state.phase === "prepare") {
    state.phase = "prepare_pending_review";
    await store.save(key, state);
    try {
      const prepared = object(await request("POST", "/api/v1/signature-requests", "application/json", JSON.stringify({
        document_id: uuid(state.documentId), signer_email: email(state.email), ...signerName(state.signer),
        ...coordinates,
      })), "BlockSign prepare response");
      state.requestId = uuid(prepared.request_id);
      state.phase = "send";
      await store.save(key, state);
    } catch (error) {
      if (error instanceof BlockSignResponseError && error.status === 409) {
        state.phase = "prepare";
        await store.save(key, state);
        return result(state, "pending", error);
      }
      if (definitiveRejection(error)) {
        state.phase = "prepare";
        await store.save(key, state);
        return result(state, "blocked", error);
      }
      return result(state, "review_required", error);
    }
  }

  if (state.phase === "send") {
    state.phase = "verify_send";
    await store.save(key, state);
    try {
      const sent = object(await request("POST", `/api/v1/signature-requests/${uuid(state.requestId)}/send`, "application/json"), "BlockSign send response");
      if (!sent.sent_at && sent.completed !== true) return result(state, "review_required");
      state.phase = "status";
      await store.save(key, state);
      return result(state);
    } catch (error) {
      if (definitiveRejection(error)) {
        state.phase = "send";
        await store.save(key, state);
        return result(state, "blocked", error);
      }
      return result(state, "review_required", error);
    }
  }

  if (state.phase === "delivery_invite") {
    state.phase = "delivery_invite_pending_review";
    await store.save(key, state);
    try {
      const invited = object(await request("POST", "/api/invite-for-sign", "application/json", JSON.stringify({
        uuid: uuid(state.documentId), email: email(state.email), type: "pod", signature_level: coordinates.signature_level,
        firstname: state.signer?.signer_firstname, lastname: state.signer?.signer_lastname,
      })), "BlockSign delivery response");
      if (invited.uuid !== state.documentId || String(invited.email).toLowerCase() !== state.email
          || invited.success !== "invitation email sent") throw new Error("BlockSign did not confirm the expected recipient.");
      state.phase = "delivery_status";
      await store.save(key, state);
      return result(state);
    } catch (error) {
      if (error instanceof BlockSignResponseError && error.status === 409) {
        state.phase = "delivery_invite";
        await store.save(key, state);
        return result(state, "pending", error);
      }
      if (definitiveRejection(error)) {
        state.phase = "delivery_invite";
        await store.save(key, state);
        return result(state, "blocked", error);
      }
      return result(state, "review_required", error);
    }
  }
  throw new Error(`Cannot send an invitation from phase ${state.phase}.`);
}

async function signatureStatus(key, state, store, request) {
  const response = object(await request("GET", `/api/v1/signature-requests/${uuid(state.requestId)}`, "application/json"), "BlockSign status response");
  if (response.request_id !== state.requestId || response.document_id !== state.documentId) throw new Error("BlockSign status does not match the request.");
  if (response.completed === true) {
    if (!Array.isArray(response.signers) || !response.signers.some(signer => signer && signer.signed_at && String(signer.email).toLowerCase() === state.email)) {
      throw new Error("BlockSign has not confirmed the expected signer.");
    }
    state.completed = true;
    state.phase = "status";
    await store.save(key, state);
    return result(state, "completed");
  }
  if (state.phase === "verify_send" && response.sent_at) {
    state.phase = "status";
    await store.save(key, state);
  }
  if (TERMINAL.has(String(response.status))) return result(state, "closed");
  return result(state, "pending");
}

async function status(input, store, request) {
  const key = validateIdempotencyKey(input.idempotencyKey);
  const state = await loadState(key, store);
  if (state.completed && input.force !== true) return result(state, "completed");
  if (placement(state.placement).document_type !== "pod") return signatureStatus(key, state, store, request);
  const query = new URLSearchParams({ uuid: uuid(state.documentId), email: email(state.email) });
  try {
    const response = object(await request("GET", `/api/documents/signed_status?${query}`, "application/json"), "BlockSign delivery status");
    if (response.success !== "Document is signed") return result(state, "pending");
  } catch (error) {
    if (error instanceof BlockSignResponseError && error.status === 404) return result(state, "pending");
    throw error;
  }
  state.completed = true;
  state.phase = "delivery_status";
  await store.save(key, state);
  return result(state, "completed");
}

async function evidence(input, store, request) {
  const checked = await status({ ...input, force: true }, store, request);
  if (checked.status !== "completed") return checked;
  const state = checked.state;
  const delivery = placement(state.placement).document_type === "pod";
  const kind = input.artifact || "pdf";
  if (kind === "audit" && delivery) throw new Error("Delivery proofs do not expose a signature audit trail.");
  if (!new Set(["pdf", "audit"]).has(kind)) throw new Error("artifact must be pdf or audit.");
  const id = uuid(delivery ? state.documentId : state.requestId);
  if (kind === "pdf") {
    const path = delivery ? `/api/download-document?uuid=${id}` : `/api/v1/signature-requests/${id}/document`;
    const pdf = await request("GET", path, "application/json", undefined, "application/pdf");
    validatePdf(pdf);
    return { ...checked, artifact: { kind, filename: `${id}${delivery ? ".delivery" : ""}.pdf`, content: pdf } };
  }
  const audit = object(await request("GET", `/api/v1/signature-requests/${id}/audit-trail`, "application/json"), "BlockSign audit trail");
  if (audit.request_id !== id || !Array.isArray(audit.signatures)) throw new Error("Invalid BlockSign audit trail.");
  return { ...checked, artifact: { kind, filename: `${id}.audit.json`, content: audit } };
}

function result(state, statusValue, error) {
  const inferred = state.completed ? "completed" : state.phase.endsWith("_pending_review") ? "review_required" : "pending";
  const output = { status: statusValue || inferred, state: JSON.parse(JSON.stringify(state)) };
  if (error) {
    output.reason = error.message;
    if (error instanceof BlockSignResponseError) output.httpStatus = error.status;
  }
  return output;
}

module.exports = { evidence, invite, placement, status, upload, validatePdf };
