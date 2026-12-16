"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const { BlockSignResponseError } = require("../lib/client");
const workflow = require("../lib/workflow");

const DOCUMENT = "11111111-1111-4111-8111-111111111111";
const REQUEST = "22222222-2222-4222-8222-222222222222";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

function memoryStore() {
  const values = new Map();
  return {
    load: async key => values.get(key),
    save: async (key, value) => values.set(key, JSON.parse(JSON.stringify(value))),
    values,
  };
}

function input(overrides = {}) {
  return { idempotencyKey: "contract-0001", email: "signer@example.org", level: "aes", page: 1, x: 50, y: 50, pdf: PDF, ...overrides };
}

test("uploads, sends, confirms and downloads a signed PDF", async () => {
  const store = memoryStore();
  const calls = [];
  const request = async (method, path, type, body, responseType) => {
    calls.push({ method, path, type, body, responseType });
    if (path === "/api/v1/documents") return { document_id: DOCUMENT };
    if (path === "/api/v1/signature-requests" && method === "POST") return { request_id: REQUEST };
    if (path.endsWith("/send")) return { sent_at: "2026-12-14T17:00:00Z" };
    if (path === `/api/v1/signature-requests/${REQUEST}`) return { request_id: REQUEST, document_id: DOCUMENT, completed: true, signers: [{ email: "signer@example.org", signed_at: "2026-12-14T17:01:00Z" }] };
    if (path.endsWith("/document")) return PDF;
    if (path.endsWith("/audit-trail")) return { request_id: REQUEST, signatures: [{ email: "signer@example.org" }] };
    throw new Error(`Unexpected ${method} ${path}`);
  };
  const contact = input({ level: "EES", signer_firstname: " Jörg ", signer_lastname: "Ng", billing_channel: "shopify_app_pricing" });
  const uploaded = await workflow.upload(contact, store, request);
  await assert.rejects(() => workflow.upload({ ...contact, signer_firstname: "Else" }, store, request), /different document or recipient/);
  assert.equal(uploaded.state.phase, "prepare");
  const invited = await workflow.invite(input(), store, request);
  assert.equal(invited.state.phase, "status");
  assert.deepEqual(JSON.parse(calls.find(c => c.path === "/api/v1/signature-requests").body), {
    document_id: DOCUMENT, signer_email: contact.email, signature_level: "aes", page: 1, x: 50, y: 50,
    signer_firstname: "Jörg", signer_lastname: "Ng",
  });
  const checked = await workflow.status(input(), store, request);
  assert.equal(checked.status, "completed");
  const evidence = await workflow.evidence(input(), store, request);
  assert.equal(evidence.artifact.filename, `${REQUEST}.pdf`);
  assert.deepEqual(evidence.artifact.content, PDF);
  const audit = await workflow.evidence(input({ artifact: "audit" }), store, request);
  assert.equal(audit.artifact.filename, `${REQUEST}.audit.json`);
  assert.equal(audit.artifact.content.request_id, REQUEST);
  assert.equal(calls.filter(call => call.path.endsWith("/send")).length, 1);
});

test("does not repeat a send after the response is lost", async () => {
  const store = memoryStore();
  let sends = 0;
  const request = async (method, path) => {
    if (path === "/api/v1/documents") return { document_id: DOCUMENT };
    if (path === "/api/v1/signature-requests" && method === "POST") return { request_id: REQUEST };
    if (path.endsWith("/send")) { sends += 1; throw new Error("connection reset"); }
    if (path === `/api/v1/signature-requests/${REQUEST}`) return { request_id: REQUEST, document_id: DOCUMENT, sent_at: "2026-12-14T17:00:00Z", completed: false, status: "pending" };
    throw new Error(`Unexpected ${method} ${path}`);
  };
  await workflow.upload(input(), store, request);
  const first = await workflow.invite(input(), store, request);
  assert.equal(first.status, "review_required");
  assert.equal(first.state.phase, "verify_send");
  const second = await workflow.invite(input(), store, request);
  assert.equal(second.status, "pending");
  assert.equal(second.state.phase, "status");
  assert.equal(sends, 1);
});

test("does not repeat an ambiguous upload and rejects changed input", async () => {
  const store = memoryStore();
  let uploads = 0;
  const request = async () => { uploads += 1; throw new Error("timeout"); };
  const first = await workflow.upload(input(), store, request);
  assert.equal(first.status, "review_required");
  const second = await workflow.upload(input(), store, request);
  assert.equal(second.status, "review_required");
  assert.equal(uploads, 1);
  await assert.rejects(() => workflow.upload(input({ email: "other@example.org" }), store, request), /different document or recipient/);
});

test("requires idempotency-bound context state for status and evidence", async () => {
  const store = memoryStore();
  let calls = 0;
  const request = async () => { calls += 1; return {}; };
  const suppliedState = {
    version: 1,
    keyFingerprint: "0".repeat(64),
    phase: "status",
    completed: false,
    requestId: REQUEST,
    documentId: DOCUMENT,
    email: "victim@example.org",
    placement: { signature_level: "aes", page: 1, x: 50, y: 50 },
  };

  await assert.rejects(
    () => workflow.status(input({ state: suppliedState }), store, request),
    /persisted BlockSign state/i,
  );
  await assert.rejects(
    () => workflow.evidence(input({ state: suppliedState }), store, request),
    /persisted BlockSign state/i,
  );

  store.values.set("contract-0001", suppliedState);
  await assert.rejects(
    () => workflow.status(input(), store, request),
    /does not belong to this idempotency key/i,
  );
  assert.equal(calls, 0);
});

test("delivery proof uses legacy endpoints and validates the expected recipient", async () => {
  const store = memoryStore();
  const request = async (method, path, type, body) => {
    if (path === "/api/upload-document") return { uuid: DOCUMENT };
    if (path === "/api/invite-for-sign") {
      assert.deepEqual(JSON.parse(body), { uuid: DOCUMENT, email: "signer@example.org", type: "pod", signature_level: "fes", lastname: "Ng" });
      return { uuid: DOCUMENT, email: "signer@example.org", success: "invitation email sent" };
    }
    if (path.startsWith("/api/documents/signed_status?")) return { success: "Document is signed" };
    if (path.startsWith("/api/download-document?")) return PDF;
    throw new Error(`Unexpected ${method} ${path}`);
  };
  const pod = input({ document_type: "pod", level: "FES", signer_lastname: "Ng" });
  assert.equal((await workflow.upload(pod, store, request)).state.phase, "delivery_invite");
  assert.equal((await workflow.invite(pod, store, request)).state.phase, "delivery_status");
  assert.equal((await workflow.status(pod, store, request)).status, "completed");
  const proof = await workflow.evidence(pod, store, request);
  assert.equal(proof.artifact.filename, `${DOCUMENT}.delivery.pdf`);
  await assert.rejects(() => workflow.evidence({ ...pod, artifact: "audit" }, store, request), /do not expose/);
});

test("explicit API rejection can be fixed and retried", async () => {
  const store = memoryStore();
  let attempt = 0;
  const request = async () => {
    attempt += 1;
    if (attempt === 1) throw new BlockSignResponseError(403);
    return { document_id: DOCUMENT };
  };
  const blocked = await workflow.upload(input(), store, request);
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.httpStatus, 403);
  const retried = await workflow.upload(input(), store, request);
  assert.equal(retried.state.phase, "prepare");
});

test("validates PDF, placement and idempotency boundaries", async () => {
  const store = memoryStore();
  const request = async () => ({ document_id: DOCUMENT });
  await assert.rejects(() => workflow.upload(input({ pdf: Buffer.from("not a pdf") }), store, request), /complete PDF/);
  await assert.rejects(() => workflow.upload(input({ idempotencyKey: "short" }), store, request), /8 to 200/);
  await assert.rejects(() => workflow.upload(input({ page: 0 }), store, request), /placement/);
});

test("registers four runtime nodes and keeps the API key in credentials", () => {
  const definitions = new Map();
  const RED = { nodes: { registerType: (name, ctor, options) => definitions.set(name, { ctor, options }) } };
  require("../nodes/blocksign")(RED);
  assert.deepEqual([...definitions.keys()], ["blocksign-config", "blocksign-upload", "blocksign-invite", "blocksign-status", "blocksign-evidence"]);
  assert.equal(definitions.get("blocksign-config").options.credentials.apiKey.type, "password");
  const exportedFlow = fs.readFileSync(require.resolve("../examples/blocksign-flow.json"), "utf8");
  assert.equal(exportedFlow.includes("apiKey"), false);
});

test("serializes concurrent work for one idempotency key", async () => {
  const runtime = require("../nodes/blocksign");
  let active = 0;
  let maximum = 0;
  const action = () => runtime._runLocked("account:key", async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active -= 1;
  });
  await Promise.all([action(), action(), action()]);
  assert.equal(maximum, 1);
});

test("a resumed legacy PoD reuses its upload, recipient and level", async () => {
  const store = memoryStore();
  const old = input({ level: "pod" });
  let calls = 0;
  const request = async (method, path, type, body) => {
    calls++;
    if (path === "/api/upload-document") return { uuid: DOCUMENT };
    assert.deepEqual(JSON.parse(body), { uuid: DOCUMENT, email: old.email, type: "pod", signature_level: "aes" });
    return { uuid: DOCUMENT, email: old.email, success: "invitation email sent" };
  };
  await workflow.upload(old, store, request);
  const state = await store.load(old.idempotencyKey);
  state.placement = { signature_level: "pod", page: 1, x: 50, y: 50 };
  await store.save(old.idempotencyKey, state);
  const current = input({ document_type: "pod" });
  await workflow.upload(current, store, request);
  await assert.rejects(() => workflow.upload({ ...current, level: "qes" }, store, request), /different document/);
  assert.equal((await workflow.invite(current, store, request)).state.phase, "delivery_status");
  assert.equal(calls, 2);
});
