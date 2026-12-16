import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../packages/typescript/src/crm-store.ts";

export const pdf = Buffer.from("%PDF-1.6\n%%EOF\n");
export const confirmed = Buffer.from("%PDF-1.7\n%%EOF\n");
export const origin = "https://esign.example.org";
const proxySecret = "testing-proxy-secret";
const email = "customer@example.org";
const documentId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const requestId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";

export function field(html, name) {
  const match = html.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]+)">`));
  assert.ok(match, "Missing " + name);
  return match[1];
}

export async function fixture(t, { createApp, root, config, send, level }) {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-record-"));
  const store = new Store(directory, randomBytes(32), origin, "test.sqlite");
  let done = false;
  let uploads = 0;
  let sent = 0;
  const blocksign = async (method, path, type, body) => {
    if (path === "/api/v1/documents" || path === "/api/upload-document") {
      assert.equal(method, "POST");
      assert.match(type, /^multipart\/form-data; boundary=/);
      assert.ok(Buffer.from(body).includes(pdf));
      uploads++;
      assert.equal(path === "/api/upload-document", level === "pod");
      return level === "pod" ? { uuid: documentId } : { document_id: documentId };
    }
    if (path === "/api/v1/signature-requests") {
      assert.deepEqual(JSON.parse(body), { document_id: documentId, signer_email: email, signer_firstname: "Jörg", signer_lastname: "Ng", signature_level: level, page: 2, x: 40, y: 55 });
      return { request_id: requestId };
    }
    if (path === "/api/invite-for-sign") {
      assert.equal(method, "POST");
      assert.deepEqual(JSON.parse(body), { uuid: documentId, email, type: "pod", signature_level: "qes", firstname: "Jörg", lastname: "Ng" });
      sent++;
      return { uuid: documentId, email, success: "invitation email sent" };
    }
    if (path === `/api/v1/signature-requests/${requestId}/send`) {
      assert.equal(method, "POST");
      sent++;
      return { sent_at: "2026-12-02" };
    }
    if (path === `/api/v1/signature-requests/${requestId}`) {
      return { request_id: requestId, document_id: documentId, completed: done, signers: [{ email, signed_at: "2026-12-02" }] };
    }
    if (path === `/api/documents/signed_status?uuid=${documentId}&email=${encodeURIComponent(email)}`) {
      return { success: done ? "Document is signed" : "Document is not signed" };
    }
    if (path === `/api/v1/signature-requests/${requestId}/document` || path === `/api/download-document?uuid=${documentId}`) {
      assert.ok(done);
      return confirmed;
    }
    if (path === `/api/v1/signature-requests/${requestId}/audit-trail`) {
      assert.ok(done);
      return { request_id: requestId, signatures: [] };
    }
    assert.fail("Unexpected BlockSign call: " + path);
  };
  const app = createApp({ origin, proxySecret, ...config }, store, blocksign, send);
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + app.address().port;
  const headers = (user = "alice") => ({ "X-BlockSign-Operator": user, "X-BlockSign-Proxy-Key": proxySecret });
  const get = (path, user) => fetch(base + path, { headers: headers(user) });
  const post = (session, action, fields = {}, user, requestOrigin = origin) => fetch(base + root + "/action", {
    method: "POST", redirect: "manual", headers: { ...headers(user), Origin: requestOrigin },
    body: new URLSearchParams({ session, action,
      ...(action === "start" && { signer_firstname: " Jörg ", signer_lastname: "Ng" }), ...fields,
      ...(action === "start" && fields.level === "pod" && { document_type: "pod", level: "qes" }) }),
  });
  const start = (session, file, user, requestOrigin) => post(session, "start", { file, email, level, page: 2, x: 40, y: 55 }, user, requestOrigin);
  return {
    unauthenticated: () => fetch(base + root), get, post, start,
    finish: () => { done = true; },
    counts: () => ({ uploads, sent }),
  };
}
