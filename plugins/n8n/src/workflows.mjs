import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const origin = "https://blocksign.io";

function uuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : "";
}

function settings(value) {
  const names = {};
  for (const key of ["signer_firstname", "signer_lastname"]) {
    const part = value[key];
    if (part == null) continue;
    if (typeof part !== "string" || /[\u0000-\u001f\u007f]/u.test(part) || [...part.trim()].length > 100) {
      throw new Error("Invalid BlockSign recipient name.");
    }
    if (part.trim()) names[key] = part.trim();
  }
  const submittedLevel = (value.level ?? value.signature_level ?? "aes").toLowerCase();
  const document_type = (value.document_type ?? (submittedLevel === "pod" ? "pod" : "signature")).toLowerCase();
  const level = submittedLevel === "ees" || (submittedLevel === "pod" && document_type === "pod") ? "aes" : submittedLevel;
  const email = typeof value.email === "string" ? value.email.trim() : "";
  const { page = 1, x = 50, y = 50, reference } = value;
  if (!["signature", "pod"].includes(document_type) || !["aes", "fes", "qes"].includes(level)
      || email.length > 254 || !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email)
      || (reference !== undefined && (typeof reference !== "string" || reference.length > 120))) {
    throw new Error("BlockSign benötigt einen gültigen Dokumenttyp, eine Signaturstufe, eine gültige E-Mail-Adresse und optional reference (maximal 120 Zeichen).");
  }
  if (document_type !== "pod" && (!Number.isSafeInteger(page) || page < 1
      || ![x, y].every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0))) {
    throw new Error("Signaturposition ungültig. Seite ab 1 und X/Y als Zahlen ab 0 angeben.");
  }
  return {
    document_type, level, email, ...names, ...(document_type !== "pod" && { page, x, y }),
    ...(reference !== undefined && { reference }),
  };
}

function getState(value, evidence) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("state aus dem vorherigen Ergebnis fehlt.");
  const state = settings(value);
  const { phase } = value;
  const delivery = state.document_type === "pod";
  const phases = delivery ? ["delivery_invite", "delivery_status"] : ["prepare", "send", "status"];
  const statusPhases = delivery ? ["delivery_status", "completed", "review"] : ["status", "completed", "review"];
  if (!(evidence ? statusPhases : phases).includes(phase)) throw new Error("Für diesen Schritt ist die BlockSign-Phase ungültig.");
  const documentId = uuid(value.documentId);
  const requestId = uuid(value.requestId);
  if (!documentId || (!delivery && phase !== "prepare" && !requestId)) throw new Error("BlockSign-Vorgangs-ID fehlt oder ist ungültig.");
  return { ...state, phase, documentId, ...(!delivery && requestId && { requestId }) };
}

function pdfValid(bytes, limit) {
  return bytes.length <= limit && bytes.subarray(0, 5).toString() === "%PDF-"
    && /%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(bytes.subarray(-1024).toString("latin1"));
}

function result(state, status, extra = {}) {
  return { state, status, ...extra };
}

function pending(state, retryAfterSeconds, extra = {}) {
  return result(state, "pending", { retryAfterSeconds, ...extra });
}

function review(state, reason, httpStatus) {
  return result({ ...state, phase: "review" }, "review_required", { reason, ...(httpStatus ? { httpStatus } : {}) });
}

function responseError(state, httpStatus, write) {
  if (httpStatus === 401 || httpStatus === 403) return result(state, "blocked", { reason: "api_access", httpStatus });
  if (httpStatus === 402) return result(state, "blocked", { reason: "payment_required", httpStatus });
  if (write) return review(state, "unconfirmed_write", httpStatus);
  if (!httpStatus || httpStatus === 429 || httpStatus >= 500) {
    return pending(state, 60, { reason: "api_unavailable", ...(httpStatus ? { httpStatus } : {}) });
  }
  return result(state, "blocked", { reason: "api_response", httpStatus });
}

function signatureMatches(state, body, checkRequest = true) {
  return uuid(body?.document_id) === state.documentId
    && (!checkRequest || uuid(body?.request_id) === state.requestId)
    && body?.signature_level === state.level
    && Array.isArray(body.signers) && body.signers.some((signer) => typeof signer?.email === "string"
      && signer.email.toLowerCase() === state.email.toLowerCase()
      && (body.completed !== true || Boolean(signer.signed_at)));
}

function sendConfirmed(state, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (body.request_id !== undefined && uuid(body.request_id) !== state.requestId) return false;
  if (body.document_id !== undefined && uuid(body.document_id) !== state.documentId) return false;
  if (body.signature_level !== undefined && body.signature_level !== state.level) return false;
  if (body.signers !== undefined && (!Array.isArray(body.signers) || !body.signers.some((signer) =>
    typeof signer?.email === "string" && signer.email.toLowerCase() === state.email.toLowerCase()))) return false;
  return (typeof body.sent_at === "string" && body.sent_at.length > 0) || body.completed === true;
}

function statusPath(state) {
  return state.document_type === "pod"
    ? "/api/documents/signed_status?uuid=" + state.documentId + "&email=" + encodeURIComponent(state.email)
    : "/api/v1/signature-requests/" + state.requestId;
}

function statusResult(state, response) {
  const { statusCode: httpStatus, body } = response;
  const delivery = state.document_type === "pod";
  if (delivery && httpStatus === 404) return pending(state, 60);
  if (httpStatus !== 200) return responseError(state, httpStatus, false);
  if (delivery) {
    if (body?.success === "Document is signed") return result({ ...state, phase: "completed" }, "completed");
    return result(state, "blocked", { reason: "unexpected_status" });
  }
  if (!signatureMatches(state, body)) return result(state, "blocked", { reason: "status_mismatch" });
  if (body.completed === true) return result({ ...state, phase: "completed" }, "completed");
  if (["canceled", "cancelled", "declined", "expired"].includes(String(body.status))) {
    return result({ ...state, phase: "closed" }, "closed", { reason: body.status });
  }
  return pending(state, 60);
}

async function uploadInput() {
  const items = $input.all();
  if (items.length !== 1 || !items[0].binary?.file) throw new Error("Je Aufruf genau ein PDF in binary.file übergeben.");
  const state = { ...settings(items[0].json), phase: "upload" };
  const pdf = await this.helpers.getBinaryDataBuffer(0, "file");
  if (!pdfValid(pdf, 10 * 1024 * 1024)) throw new Error("Ein vollständiges PDF bis 10 MiB ist erforderlich.");
  const path = state.document_type === "pod" ? "/api/upload-document" : "/api/v1/documents";
  return [{ json: { state, url: ORIGIN + path }, binary: {
    file: { ...items[0].binary.file, fileName: "document.pdf", mimeType: "application/pdf" },
  } }];
}

async function uploadResult() {
  const { state } = $("Upload vorbereiten").first().json;
  const { statusCode: httpStatus, body } = $input.first().json;
  if ([400, 401, 403, 415, 422].includes(httpStatus)) {
    return [{ json: result(state, "blocked", { reason: "upload_rejected", httpStatus }) }];
  }
  if (httpStatus !== 202) return [{ json: responseError(state, httpStatus, true) }];
  const delivery = state.document_type === "pod";
  const documentId = uuid(body?.[delivery ? "uuid" : "document_id"]);
  if (!documentId) return [{ json: review(state, "missing_document_id", httpStatus) }];
  return [{ json: pending({ ...state, phase: delivery ? "delivery_invite" : "prepare", documentId }, 0) }];
}

async function planStep() {
  if ($input.all().length !== 1) throw new Error("Je Aufruf genau einen BlockSign-Vorgang übergeben.");
  const state = getState($input.first().json.state, false);
  const requestPath = "/api/v1/signature-requests";
  const { phase, documentId, requestId, email, level, page, x, y } = state;
  if (phase === "prepare") {
    return [{ json: { state, method: "POST", hasBody: true, url: ORIGIN + requestPath, body: {
      document_id: documentId, signer_email: email, signature_level: level, page, x, y,
      ...(state.signer_firstname && { signer_firstname: state.signer_firstname }),
      ...(state.signer_lastname && { signer_lastname: state.signer_lastname }),
    } } }];
  }
  if (phase === "send") return [{ json: { state, method: "POST", url: ORIGIN + requestPath + "/" + requestId + "/send" } }];
  if (phase === "delivery_invite") {
    return [{ json: { state, method: "POST", hasBody: true, url: ORIGIN + "/api/invite-for-sign", body: {
      uuid: documentId, email, type: "pod", signature_level: level,
      ...(state.signer_firstname && { firstname: state.signer_firstname }),
      ...(state.signer_lastname && { lastname: state.signer_lastname }),
    } } }];
  }
  return [{ json: { state, method: "GET", url: ORIGIN + statusPath(state) } }];
}

async function stepResult() {
  const { state, method } = $("Schritt planen").first().json;
  const response = $input.first().json;
  if (method === "GET") return [{ json: statusResult(state, response) }];
  const { statusCode: httpStatus, body } = response;
  const { phase } = state;
  if (httpStatus === 409 && phase !== "send") return [{ json: pending(state, 15, { httpStatus }) }];
  if ((phase === "prepare" && httpStatus === 422) || (phase === "delivery_invite" && [400, 404].includes(httpStatus))) {
    return [{ json: result(state, "blocked", { reason: "request_rejected", httpStatus }) }];
  }
  if (phase === "prepare" && httpStatus === 201) {
    const requestId = uuid(body?.request_id);
    if (!requestId || !signatureMatches(state, body, false)) return [{ json: review(state, "draft_mismatch", httpStatus) }];
    return [{ json: pending({ ...state, phase: "send", requestId }, 0) }];
  }
  if (phase === "send" && httpStatus === 200) {
    if (!sendConfirmed(state, body)) {
      return [{ json: review(state, "send_not_confirmed", httpStatus) }];
    }
    return [{ json: pending({ ...state, phase: "status" }, 60) }];
  }
  if (phase === "delivery_invite" && httpStatus === 200) {
    if (uuid(body?.uuid) !== state.documentId || typeof body.email !== "string"
        || body.email.toLowerCase() !== state.email.toLowerCase() || body.success !== "invitation email sent") {
      return [{ json: review(state, "invitation_not_confirmed", httpStatus) }];
    }
    return [{ json: pending({ ...state, phase: "delivery_status" }, 60) }];
  }
  return [{ json: responseError(state, httpStatus, true) }];
}

async function planEvidence() {
  if ($input.all().length !== 1) throw new Error("Je Aufruf genau einen BlockSign-Vorgang übergeben.");
  const input = $input.first().json;
  const state = getState(input.state, true);
  const artifact = input.artifact ?? "pdf";
  if (!["pdf", "audit"].includes(artifact) || (artifact === "audit" && state.document_type === "pod")) {
    throw new Error("Verfügbar ist pdf sowie audit für elektronische Signaturen.");
  }
  return [{ json: { state, artifact, url: ORIGIN + statusPath(state) } }];
}

async function verifyEvidence() {
  const { state, artifact } = $("Abfrage planen").first().json;
  const checked = statusResult(state, $input.first().json);
  if (checked.status !== "completed") return [{ json: { ...checked, fetch: false } }];
  const isPdf = artifact === "pdf";
  const path = state.document_type === "pod" ? "/api/download-document?uuid=" + state.documentId
    : "/api/v1/signature-requests/" + state.requestId + (isPdf ? "/document" : "/audit-trail");
  return [{ json: { ...checked, fetch: true, isPdf, url: ORIGIN + path } }];
}

async function noEvidence() {
  const { fetch, ...output } = $input.first().json;
  return [{ json: output }];
}

async function pdfResult() {
  const { state } = $("Bestätigung prüfen").first().json;
  const { statusCode: httpStatus } = $input.first().json;
  if (httpStatus !== 200) {
    return [{ json: httpStatus === 409 ? pending(state, 60) : responseError(state, httpStatus, false) }];
  }
  const bytes = await this.helpers.getBinaryDataBuffer(0, "file");
  if (!pdfValid(bytes, 16 * 1024 * 1024)) return [{ json: result(state, "blocked", { reason: "invalid_pdf" }) }];
  const fileName = state.document_type === "pod" ? state.documentId + ".delivery.pdf" : state.requestId + ".pdf";
  return [{ json: result(state, "completed", { artifact: "pdf", fileName }), binary: {
    file: { ...$input.first().binary.file, fileName, mimeType: "application/pdf" },
  } }];
}

async function auditResult() {
  const { state } = $("Bestätigung prüfen").first().json;
  const { statusCode: httpStatus, body } = $input.first().json;
  if (httpStatus !== 200) return [{ json: responseError(state, httpStatus, false) }];
  if (uuid(body?.request_id) !== state.requestId || !Array.isArray(body.signatures)) {
    return [{ json: result(state, "blocked", { reason: "audit_mismatch" }) }];
  }
  return [{ json: result(state, "completed", { artifact: "audit", audit: body }) }];
}

// n8n serializes Code nodes inline. Build each node from these self-contained functions.
function code(name, operation, position, helpers = []) {
  const jsCode = [`const ORIGIN = ${JSON.stringify(origin)};`, ...helpers.map(String), `return await (${operation}).call(this);`].join("\n\n");
  return { name, type: "n8n-nodes-base.code", typeVersion: 2, position, parameters: { jsCode } };
}

function entry() {
  return { name: "Eingang", type: "n8n-nodes-base.executeWorkflowTrigger", typeVersion: 1.1, position: [0, 0],
    parameters: { inputSource: "passthrough" } };
}

function request(name, position, format = "json", kind = "get") {
  const parameters = {
    method: kind === "step" ? "={{ $json.method }}" : ["upload", "json"].includes(kind) ? "POST" : "GET",
    url: "={{ $json.url }}",
    authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth",
    sendHeaders: true,
    headerParameters: { parameters: [{ name: "Accept", value: format === "file" ? "application/pdf" : "application/json" }] },
    options: {
      timeout: 25000,
      redirect: { redirect: { followRedirects: false } },
      response: { response: { fullResponse: true, neverError: true, responseFormat: format, ...(format === "file" && { outputPropertyName: "file" }) } },
    },
  };
  if (kind === "upload") Object.assign(parameters, {
    sendBody: true,
    contentType: "multipart-form-data",
    bodyParameters: { parameters: [{ parameterType: "formBinaryData", name: "file", inputDataFieldName: "file" }] },
  });
  if (kind === "json") Object.assign(parameters, {
    sendBody: true, contentType: "json",
    specifyBody: "json", jsonBody: "={{ JSON.stringify($json.body) }}",
  });
  return { name, type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position, parameters, onError: "continueRegularOutput" };
}

function condition(name, field, position) {
  return {
    name, type: "n8n-nodes-base.if", typeVersion: 2.2, position,
    parameters: { conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [{ id: id(name), leftValue: `={{ $json.${field} === true }}`, rightValue: "",
        operator: { type: "boolean", operation: "true", singleValue: true } }],
      combinator: "and",
    }, options: {} },
  };
}

function id(value) {
  const hex = createHash("sha256").update(value).digest("hex");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-4" + hex.slice(13, 16) + "-8" + hex.slice(17, 20) + "-" + hex.slice(20, 32);
}

function workflow(name, nodes, connections) {
  return {
    name: "BlockSign · " + name,
    nodes: nodes.map((node) => ({ ...node, id: id(name + "/" + node.name) })),
    connections: Object.fromEntries(connections.map(([node, ...outputs]) => [
      node, { main: outputs.map((target) => [{ node: target, type: "main", index: 0 }]) },
    ])),
    active: false, settings: {
      executionOrder: "v1", saveDataErrorExecution: "none", saveDataSuccessExecution: "none", saveManualExecutions: false,
      callerPolicy: "workflowsFromSameOwner",
    },
    pinData: {},
  };
}

const errors = [result, pending, review, responseError];
const statuses = [...errors, uuid, signatureMatches, statusResult];
const advance = [...statuses, sendConfirmed];

export const workflows = {
  "01-upload.json": workflow("PDF hochladen", [
    entry(), code("Upload vorbereiten", uploadInput, [220, 0], [settings, pdfValid]),
    request("PDF zu BlockSign", [440, 0], "json", "upload"),
    code("Upload auswerten", uploadResult, [660, 0], [...errors, uuid]),
  ], [["Eingang", "Upload vorbereiten"], ["Upload vorbereiten", "PDF zu BlockSign"], ["PDF zu BlockSign", "Upload auswerten"]]),

  "02-advance.json": workflow("Vorgang weiterführen", [
    entry(), code("Schritt planen", planStep, [220, 0], [settings, uuid, getState, statusPath]),
    condition("Mit JSON senden?", "hasBody", [440, 0]),
    request("Einladung vorbereiten", [660, -120], "json", "json"),
    request("Senden oder Status prüfen", [660, 120], "json", "step"),
    code("Schritt auswerten", stepResult, [880, 0], advance),
  ], [
    ["Eingang", "Schritt planen"], ["Schritt planen", "Mit JSON senden?"],
    ["Mit JSON senden?", "Einladung vorbereiten", "Senden oder Status prüfen"],
    ["Einladung vorbereiten", "Schritt auswerten"], ["Senden oder Status prüfen", "Schritt auswerten"],
  ]),

  "03-evidence.json": workflow("Nachweis abrufen", [
    entry(), code("Abfrage planen", planEvidence, [220, 0], [settings, uuid, getState, statusPath]),
    request("Status von BlockSign", [440, 0]), code("Bestätigung prüfen", verifyEvidence, [660, 0], statuses),
    condition("Bestätigt?", "fetch", [880, 0]), code("Status zurückgeben", noEvidence, [1100, 220]),
    condition("PDF?", "isPdf", [1100, -120]),
    request("PDF herunterladen", [1320, -220], "file"), code("PDF zurückgeben", pdfResult, [1540, -220], [...errors, pdfValid]),
    request("Audit-Trail herunterladen", [1320, 0]), code("Audit-Trail zurückgeben", auditResult, [1540, 0], [...errors, uuid]),
  ], [
    ["Eingang", "Abfrage planen"], ["Abfrage planen", "Status von BlockSign"], ["Status von BlockSign", "Bestätigung prüfen"],
    ["Bestätigung prüfen", "Bestätigt?"], ["Bestätigt?", "PDF?", "Status zurückgeben"], ["PDF?", "PDF herunterladen", "Audit-Trail herunterladen"],
    ["PDF herunterladen", "PDF zurückgeben"], ["Audit-Trail herunterladen", "Audit-Trail zurückgeben"],
  ]),
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(dirname(fileURLToPath(import.meta.url)), "../workflows");
  mkdirSync(out, { recursive: true });
  for (const [file, value] of Object.entries(workflows)) writeFileSync(resolve(out, file), JSON.stringify(value, null, 2) + "\n");
}
