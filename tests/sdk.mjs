import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { allows, advance, evidence, placement, sha256 } from "@blocksign/esign-core";
import { advance as subpath } from "@blocksign/esign-core/blocksign";

assert.equal(subpath, advance);
assert.equal(allows("payment", [{ timing: "before_payment", completed: false }]), false);
assert.deepEqual(readdirSync("node_modules/@blocksign/esign-core/dist").sort(),
  ["LICENSE", "blocksign.d.ts", "blocksign.js", "connect-cli.d.ts", "connect-cli.js", "connect-guide.d.ts", "connect-guide.js", "connect.d.ts", "connect.js", "gate.d.ts", "gate.js", "index.d.ts", "index.js", "qr-encoder.mjs"]);
const pdf = Buffer.from("%PDF-1.4\n%%EOF");
const document_id = "11111111-1111-4111-8111-111111111111";
const request_id = "22222222-2222-4222-8222-222222222222";
const email = "test@example.org";
const state = { file: "test.pdf", hash: sha256(pdf), placement: placement(), phase: "upload", completed: false };
let saved;
const persist = () => { saved = structuredClone(state); };
let sends = 0;
const mock = async (method, path) => {
  switch (method + " " + path) {
    case "POST /api/v1/documents": return { document_id };
    case "POST /api/v1/signature-requests": return { request_id };
    case "POST /api/v1/signature-requests/" + request_id + "/send":
      sends++;
      throw new Error("lost response");
    case "GET /api/v1/signature-requests/" + request_id:
      return { document_id, request_id, completed: true, signers: [{ email, signed_at: "2026-01-01" }] };
    case "GET /api/v1/signature-requests/" + request_id + "/document": return pdf;
    case "GET /api/v1/signature-requests/" + request_id + "/audit-trail": return { request_id, signatures: [] };
    default: assert.fail(path);
  }
};
const step = () => advance(state, email, persist, async () => pdf, mock, { verifySendOnRetry: true });
await assert.rejects(step, /lost response/);
assert.equal(saved.phase, "verify_send");
assert.equal(await step(), false);
assert.equal(sends, 1);
assert.equal(saved.completed, true);
assert.equal((await evidence(saved, mock)).length, 2);
console.log("PASS installed npm package, exports, recovery and evidence");
