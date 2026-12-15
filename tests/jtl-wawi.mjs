import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/jtl-wawi/src/server.ts";
import { Jtl } from "../plugins/jtl-wawi/src/jtl.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const orderId = "b45f6432-2462-4c6f-b00f-1d9d01000000";
const otherOrder = "b45f6432-2462-4c6f-b00f-1d9d02000000";
const fileId = "b45f6432-2462-4c6f-b00f-1d9d03000000";
const archiveId = "b45f6432-2462-4c6f-b00f-1d9d04000000";
const formId = "b45f6432-2462-4c6f-b00f-1d9d05000000";
const config = {
  base: "http://127.0.0.1:64110/api/eazybusiness/", appId: "BlockSign/0.1.0", appVersion: "0.1.0",
  apiKey: "wawi-fixture-key", challenge: "test-registration", company: "42", formId,
};
const root = "/jtl-wawi";

test("JTL-Wawi generates a PDF, sends a signature and recovers a confirmed filing after a lost response", async (t) => {
  let generated = 0;
  let uploads = 0;
  let archived;
  let alteredPdf = false;
  const send = async (target, options) => {
    const url = new URL(target);
    assert.equal(url.origin, "http://127.0.0.1:64110");
    assert.equal(options.headers.Authorization, "Wawi " + config.apiKey);
    assert.equal(options.headers["api-version"], "2.0");
    assert.equal(options.headers["x-appid"], config.appId);
    assert.equal(options.headers["x-appversion"], config.appVersion);
    assert.equal(options.headers["x-challengecode"], config.challenge);
    assert.equal(options.headers["x-companyid"], "42");
    assert.equal(options.redirect, "error");

    const prefix = "/api/eazybusiness/salesOrders/";
    if (url.pathname === prefix + otherOrder) return Response.json({ id: otherOrder, salesOrderNumber: "Other order" });
    if (url.pathname === prefix + otherOrder + "/files") return Response.json([]);
    const order = prefix + orderId;
    if (url.pathname === order) return Response.json({ id: orderId, salesOrderNumber: "SO-2026-311" });
    if (url.pathname === order + "/output/pdf") {
      assert.equal(options.method, "POST");
      assert.equal(url.searchParams.get("formId"), formId);
      generated++;
      return Response.json(pdf.toString("base64"));
    }
    if (url.pathname === order + "/files/" + archiveId) {
      return Response.json((alteredPdf ? pdf : confirmed).toString("base64"));
    }
    assert.equal(url.pathname, order + "/files");
    if (options.method === "POST") {
      uploads++;
      const data = JSON.parse(options.body);
      assert.deepEqual(Object.keys(data).sort(), ["fileData", "fileDataType", "fileName"]);
      assert.equal(data.fileDataType, "application/pdf");
      assert.deepEqual(Buffer.from(data.fileData, "base64"), confirmed);
      assert.match(data.fileName, /^BlockSign Signatur [0-9a-f-]+\.pdf$/);
      archived = { id: archiveId, salesOrderId: orderId, fileName: data.fileName, size: confirmed.length };
      throw new Error("Response lost after filing");
    }
    return Response.json([
      { id: fileId, salesOrderId: otherOrder, fileName: "Wrong record.pdf" }, ...(archived ? [archived] : []),
    ]);
  };
  const app = await fixture(t, { createApp, root, config, send, level: "qes" });
  const target = root + "?record=" + orderId;
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal((await app.get(root + "?record=../../other")).status, 422);
  const initial = await (await app.get(target)).text();
  assert.match(initial, /SO-2026-311/);
  assert.match(initial, /Auftrags-PDF aus JTL-Wawi erzeugen/);
  assert.doesNotMatch(initial, /Wrong record/);
  const session = field(initial, "session");
  assert.equal((await app.start(session, "generate", "bob")).status, 403);
  assert.equal((await app.start(session, "generate", "alice", "https://other.example")).status, 403);
  assert.equal((await app.start(session, fileId)).headers.get("location").endsWith("error=1"), true);
  assert.equal((await app.start(session, "generate", "alice", "null")).status, 303);
  await app.start(session, "generate");
  assert.equal(generated, 1);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });

  const pending = await (await app.get(target)).text();
  const job = field(pending, "job");
  const pendingSession = field(pending, "session");
  assert.match(pending, /Wartet auf Bestätigung/);
  assert.equal((await app.post(pendingSession, "pdf", { job })).headers.get("location").endsWith("error=1"), true);
  const wrongRecord = field(await (await app.get(root + "?record=" + otherOrder)).text(), "session");
  assert.equal((await app.post(wrongRecord, "refresh", { job })).status, 404);
  assert.doesNotMatch(await (await app.get(target, "bob")).text(), new RegExp(job));
  app.finish();
  assert.equal((await app.post(pendingSession, "refresh", { job })).status, 303);
  const evidence = await app.post(pendingSession, "pdf", { job });
  assert.equal(evidence.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await evidence.arrayBuffer()), confirmed);
  assert.deepEqual((await (await app.post(pendingSession, "audit", { job })).json()).signatures, []);
  assert.equal((await app.post(pendingSession, "archive", { job })).headers.get("location").endsWith("error=1"), true);
  assert.match(await (await app.get(target)).text(), /Ablage noch nicht bestätigt/);
  alteredPdf = true;
  await app.post(pendingSession, "check-archive", { job });
  assert.doesNotMatch(await (await app.get(target)).text(), /PDF in JTL-Wawi abgelegt/);
  alteredPdf = false;
  await app.post(pendingSession, "check-archive", { job });
  assert.match(await (await app.get(target)).text(), /PDF in JTL-Wawi abgelegt/);
  await app.post(pendingSession, "archive", { job });
  assert.equal(uploads, 1);
});

test("JTL Cloud uses the installed tenant and reuses a token to download an attached PDF", async () => {
  let tokens = 0;
  const send = async (target, options) => {
    const url = new URL(target);
    if (url.hostname === "id.jtl-cloud.com") {
      tokens++;
      assert.equal(url.href, "https://id.jtl-cloud.com/oauth/v2/token");
      assert.equal(options.headers.Authorization, "Basic " + Buffer.from("client:secret").toString("base64"));
      assert.equal(options.body.toString(), "grant_type=client_credentials&scope=openid");
      return Response.json({ access_token: "mock-token", expires_in: 3600 });
    }
    assert.equal(url.hostname, "api.jtl-cloud.com");
    assert.equal(options.headers.Authorization, "Bearer mock-token");
    assert.equal(options.headers["x-appid"], "BlockSign/0.1.2");
    assert.equal(options.headers["x-appversion"], "0.1.2");
    assert.equal(options.headers["x-tenant-id"], orderId);
    const order = "/erp/v2/salesOrders/" + orderId;
    if (url.pathname === order) return Response.json({ id: orderId, salesOrderNumber: "Cloud order" });
    if (url.pathname === order + "/files") return Response.json([{ id: fileId, salesOrderId: orderId, fileName: "attached.pdf" }]);
    assert.equal(url.pathname, order + "/files/" + fileId);
    return new Response(pdf, { headers: { "Content-Type": "application/pdf" } });
  };
  const api = new Jtl({
    tenant: orderId, clientId: "client", clientSecret: "secret", appId: "BlockSign/0.1.2", appVersion: "0.1.2",
  }, send);
  const [title, source] = await Promise.all([api.title(orderId), api.source(orderId, fileId, 1)]);
  assert.equal(title, "Cloud order");
  assert.equal(source.file.name, "attached.pdf");
  assert.deepEqual(source.pdf, pdf);
  assert.equal(tokens, 1);
});

test("JTL Cloud rejects a configuration without the required ERP v2 application identity", () => {
  assert.throws(() => new Jtl({
    tenant: orderId, clientId: "client", clientSecret: "secret", appId: "", appVersion: "",
  }), /Invalid JTL Cloud credentials/);
});

function attachedOrder(target, options) {
  const path = new URL(target).pathname;
  const order = "/api/eazybusiness/salesOrders/" + orderId;
  assert.equal(options.method, "GET");
  if (path === order) return Response.json({ id: orderId });
  if (path === order + "/files") return Response.json([{ id: fileId, salesOrderId: orderId, fileName: "order.pdf" }]);
  assert.equal(path, order + "/files/" + fileId);
  return new Response(pdf, { headers: { "Content-Type": "application/pdf" } });
}

test("JTL-Wawi never repeats a lost invitation and checks the signer and current order access before download", async (t) => {
  let allowed = true;
  let wrongSigner = true;
  let downloads = 0;
  const send = async (...args) => allowed ? attachedOrder(...args) : new Response(null, { status: 403 });
  const simulate = (settings, store, transport, erp) => createApp(settings, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Invitation accepted, response lost");
    if (args[1].endsWith("/document")) downloads++;
    if (result.completed && wrongSigner) result.signers[0].email = "different@example.org";
    return result;
  }, erp);
  const app = await fixture(t, { createApp: simulate, root, config, send, level: "fes" });
  const read = async () => (await app.get(root + "?record=" + orderId)).text();
  const session = field(await read(), "session");
  await app.start(session, fileId);
  const pending = await read();
  const job = field(pending, "job");
  await app.start(session, fileId);
  await app.post(session, "refresh", { job });
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  assert.match(pending, /Versand unklar/);
  app.finish();
  await app.post(session, "refresh", { job });
  assert.doesNotMatch(await read(), /Unterschrift bestätigt/);
  assert.match((await app.post(session, "pdf", { job })).headers.get("location"), /error=1/);
  wrongSigner = false;
  await app.post(session, "refresh", { job });
  assert.match(await read(), /Unterschrift bestätigt/);
  allowed = false;
  assert.equal((await app.post(session, "pdf", { job })).status, 422);
  assert.equal(downloads, 0);
  allowed = true;
  assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
  assert.equal(downloads, 1);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("JTL-Wawi rejects duplicate record parameters before reading an order", async (t) => {
  let calls = 0;
  const send = async (...args) => { calls++; return attachedOrder(...args); };
  const app = await fixture(t, { createApp, root, config, send, level: "aes" });
  for (const second of [otherOrder, orderId, ""]) {
    assert.equal((await app.get(root + "?record=" + orderId + "&record=" + second)).status, 422);
  }
  assert.equal(calls, 0);
});

test("JTL-Wawi delivery proof stays separate from signatures and repeated starts reuse the invitation", async (t) => {
  const app = await fixture(t, { createApp, root, config, send: attachedOrder, level: "pod" });
  const read = async () => (await app.get(root + "?record=" + orderId)).text();
  const session = field(await read(), "session");
  await Promise.all([app.start(session, fileId), app.start(session, fileId)]);
  const job = field(await read(), "job");
  app.finish();
  await app.post(session, "refresh", { job });
  const done = await read();
  assert.match(done, /Zustellung bestätigt/);
  assert.doesNotMatch(done, /Audit-Trail herunterladen/);
  assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});
