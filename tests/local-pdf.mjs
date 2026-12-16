import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { advance, placement, placementIdentity, sha256, signerName } from "../packages/typescript/src/blocksign.ts";
import { inviteForm } from "../packages/typescript/src/crm-ui.ts";
import { setting } from "../packages/typescript/src/crm-workflow.ts";
import { workflows } from "../plugins/n8n/src/workflows.mjs";

const email = "test+one@example.org";
const pdf = Buffer.from("%PDF-1.6\nlocal source\n%%EOF\n");
const documentId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const requestId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";
const extra = { billing_channel: "shopify_app_pricing", document_id: "fake", signer_email: "other@example.org" };
const input = { email, signer_firstname: " Jörg ", signer_lastname: "Ng", page: 2, x: 0, y: 55.25, ...extra };

// Exercise the exact Code nodes included in the exported n8n workflows.
async function runNode(file, name, item) {
  const script = workflows[file].nodes.find(node => node.name === name).parameters.jsCode;
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const [result] = await new AsyncFunction("$input", script).call(
    { helpers: { getBinaryDataBuffer: async () => pdf } }, { all: () => [item], first: () => item },
  );
  return result.json;
}

test("the invitation form offers independent document types and signature levels", () => {
  const form = inviteForm("/start", "view", [{ id: "1", name: "terms.pdf" }], "PDF");
  function choices(name) {
    const html = form.split('<select name="' + name + '">')[1].split("</select>")[0];
    return [...html.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  }
  assert.deepEqual(choices("document_type"), ["signature", "pod"]);
  assert.deepEqual(choices("level"), ["aes", "fes", "qes"]);
  assert.ok(form.indexOf('name="level"') < form.indexOf("<fieldset data-position>"));
});

const levels = [["EES", "aes"], ["FES", "fes"], ["QES", "qes"]];
for (const [document_type, level, apiLevel] of ["signature", "pod"].flatMap(kind => levels.map(pair => [kind, ...pair]))) {
  const delivery = document_type === "pod";
  const expected = delivery
    ? { uuid: documentId, email, firstname: "Jörg", lastname: "Ng", type: "pod", signature_level: apiLevel }
    : { document_id: documentId, signer_email: email, signer_firstname: "Jörg", signer_lastname: "Ng",
      page: 2, x: 0, y: 55.25, signature_level: apiLevel };

  test(document_type + " " + level + " uses exactly the local PDF and recipient, with no client billing override", async () => {
    const data = setting(new URLSearchParams({ ...input, document_type, level }));
    const doc = { phase: "upload", hash: sha256(pdf), file: "terms.pdf", completed: false,
      signer: { ...data.signer, ...extra }, placement: { ...data.placement, signature_level: level, ...extra } };
    let uploads = 0, invitations = 0;
    const run = () => advance(doc, data.email, () => {}, async () => pdf, async (method, path, type, body) => {
      if (path === (delivery ? "/api/upload-document" : "/api/v1/documents")) {
        assert.match(type, /^multipart\/form-data/);
        assert.ok(body.includes(pdf));
        uploads++;
        return delivery ? { uuid: documentId } : { document_id: documentId };
      }
      if (path === (delivery ? "/api/invite-for-sign" : "/api/v1/signature-requests")) {
        assert.deepEqual(JSON.parse(body), expected);
        if (!delivery) return { request_id: requestId };
        invitations++;
        return { uuid: documentId, email, success: "invitation email sent" };
      }
      if (path.endsWith("/send") && !delivery) {
        invitations++;
        throw new Error("response lost");
      }
      assert.equal(method, "GET");
      if (delivery) return { success: "Document is signed" };
      return { request_id: requestId, document_id: documentId, completed: true, signers: [{ email, signed_at: "2026-12-01" }] };
    });
    if (!delivery) await assert.rejects(run, /response lost/);
    await run();
    await run();
    assert.equal(doc.completed, true);
    assert.equal(doc.placement.signature_level, apiLevel);
    assert.equal(doc.placement.document_type, document_type);
    assert.equal("page" in doc.placement, !delivery);
    assert.deepEqual([uploads, invitations], [1, 1]);
  });

  test("n8n " + document_type + " " + level + " retains names and only sends the allowed fields", async () => {
    const upload = await runNode("01-upload.json", "Upload vorbereiten", { json: { ...input, document_type, level }, binary: { file: {} } });
    assert.equal(upload.url, "https://blocksign.io" + (delivery ? "/api/upload-document" : "/api/v1/documents"));
    const state = { ...upload.state, ...extra, documentId, phase: delivery ? "delivery_invite" : "prepare" };
    const plan = await runNode("02-advance.json", "Schritt planen", { json: { state } });
    assert.deepEqual(plan.body, expected);
  });
}

test("legacy PoD keeps the same invitation identity and never becomes a signature", async () => {
  const old = { signature_level: "pod", page: 1, x: 50, y: 50 };
  const migrated = { document_type: "pod", signature_level: "aes" };
  assert.deepEqual(placement(old), migrated);
  assert.deepEqual(placementIdentity(migrated), old);
  assert.deepEqual(placementIdentity(placement()), { ...old, signature_level: "aes" });
  assert.notDeepEqual(placementIdentity({ ...migrated, signature_level: "fes" }), old);
  assert.deepEqual(setting(new URLSearchParams({ email, level: "pod" })).placement, migrated);
  const state = { email, documentId, phase: "delivery_invite", level: "pod" };
  const plan = await runNode("02-advance.json", "Schritt planen", { json: { state } });
  assert.deepEqual(plan.body, { uuid: documentId, email, type: "pod", signature_level: "aes" });
});

test("untrusted or incomplete source data fails before a network write", async () => {
  const doc = { phase: "upload", placement: placement(), completed: false, hash: sha256(pdf) };
  for (const [patch, source] of [
    [{ signer: { signer_firstname: "bad\nheader" } }, pdf],
    [{ signer: { signer_lastname: "x".repeat(101) } }, pdf],
    [{ placement: { signature_level: "unknown" } }, pdf],
    [{ placement: { document_type: "signature", signature_level: "pod" } }, pdf],
    [{ placement: { document_type: "other", signature_level: "qes" } }, pdf],
    [{ placement: { document_type: "pod", signature_level: "bad" } }, pdf],
    [{ placement: { page: 0 } }, pdf],
    [{ placement: { x: -0.5 } }, pdf],
    [{}, Buffer.from("%PDF-different\n%%EOF")],
    [{ hash: sha256(Buffer.from("not pdf")) }, Buffer.from("not pdf")],
  ]) {
    const state = { ...doc, ...patch };
    let network = false;
    await assert.rejects(advance(state, email, () => {}, async () => source, async () => { network = true; }));
    assert.equal(network, false);
    assert.equal(state.phase, "upload");
  }
  assert.deepEqual(signerName({ signer_firstname: "   " }), {});
});

test("n8n exports match their source", () => {
  for (const [file, value] of Object.entries(workflows)) {
    assert.equal(readFileSync("plugins/n8n/workflows/" + file, "utf8"), JSON.stringify(value, null, 2) + "\n");
  }
});
