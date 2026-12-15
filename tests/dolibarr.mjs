import assert from "node:assert/strict";
import { test } from "node:test";
import { Dolibarr } from "../plugins/dolibarr/src/dolibarr.ts";
import { createApp } from "../plugins/dolibarr/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const root = "/dolibarr";
const config = {
  baseUrl: "https://erp.example.org/api/index.php/",
  apiKey: "fixture-dolibarr-key",
  entity: "2",
};
const invitation = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function send(app, session, file, level, user) {
  return app.post(session, "start", { ...invitation, file, level, intent: "send" }, user);
}

function response(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers });
}

function apiFixture({ denied = false, invalidPath = false } = {}) {
  let uploaded;
  let sourceReads = 0;
  let writes = 0;
  const send = async (target, options = {}) => {
    const url = new URL(target);
    assert.equal(url.origin, "https://erp.example.org");
    assert.equal(new Headers(options.headers).get("dolapikey"), config.apiKey);
    assert.equal(new Headers(options.headers).get("dolapientity"), config.entity);
    if (url.pathname === "/api/index.php/status") {
      return response({ success: { code: 200, dolibarr_version: "24.0.4", access_locked: "0" } });
    }
    if (url.pathname === "/api/index.php/orders/42") {
      if (denied) return response({ error: { code: 403, message: "Forbidden" } }, 403);
      return response({ id: 42, ref: "SO24001", socid: 7 });
    }
    if (url.pathname === "/api/index.php/thirdparties/7") {
      return response({ id: 7, email: "customer@example.org" });
    }
    if (url.pathname === "/api/index.php/documents" && options.method !== "POST") {
      assert.equal(url.searchParams.get("modulepart"), "order");
      assert.equal(url.searchParams.get("id"), "42");
      assert.equal(url.searchParams.get("content_type"), "application/pdf");
      const data = [{
        name: "contract.pdf",
        relativename: invalidPath ? "../contract.pdf" : "SO24001/contract.pdf",
        size: pdf.length,
        "content-type": "application/pdf",
      }];
      if (uploaded) data.unshift({
        name: uploaded.name, relativename: "SO24001/" + uploaded.name,
        size: uploaded.content.length, "content-type": "application/pdf",
      });
      return response({ data, pagination: { total: data.length, page: 0, page_count: 1, limit: 100 } });
    }
    if (url.pathname === "/api/index.php/documents/download") {
      sourceReads++;
      const relative = url.searchParams.get("original_file");
      if (relative === "SO24001/contract.pdf") {
        return response({ filename: "contract.pdf", "content-type": "application/pdf", filesize: pdf.length, content: pdf.toString("base64"), encoding: "base64" });
      }
      if (uploaded && relative === "SO24001/" + uploaded.name) {
        return response({ filename: uploaded.name, "content-type": "application/pdf", filesize: uploaded.content.length, content: uploaded.content.toString("base64"), encoding: "base64" });
      }
    }
    if (url.pathname === "/api/index.php/documents/upload" && options.method === "POST") {
      writes++;
      const body = JSON.parse(options.body);
      assert.equal(body.modulepart, "order");
      assert.equal(body.ref, "SO24001");
      assert.equal(body.fileencoding, "base64");
      assert.equal(body.overwriteifexists, 0);
      assert.equal(body.share, 0);
      uploaded = { name: body.filename, content: Buffer.from(body.filecontent, "base64") };
      assert.deepEqual(uploaded.content, confirmed);
      return response("SO24001/" + body.filename, 201);
    }
    assert.fail("Unexpected Dolibarr request " + url.pathname + url.search);
  };
  return { send, counts: () => ({ sourceReads, writes }) };
}

test("Dolibarr verifies version 24 and binds storage to URL and entity", async () => {
  const api = apiFixture();
  const dolibarr = new Dolibarr(config, api.send);
  assert.equal(await dolibarr.verify(), "Dolibarr 24.0.4");
  assert.equal(dolibarr.namespace(), "https://erp.example.org/api/index.php/entity:2");
  assert.throws(() => new Dolibarr({ ...config, baseUrl: "http://erp.example.org/api/index.php/" }), /Invalid Dolibarr configuration/);
  assert.throws(() => new Dolibarr({ ...config, baseUrl: "https://erp.example.org/rest/" }), /Invalid Dolibarr API URL/);
});

test("Dolibarr sends an order PDF once and verifies private write-back", async (t) => {
  const api = apiFixture();
  const app = await fixture(t, { createApp, root, config, send: api.send, level: "pod" });
  const page = await (await app.get(root + "?record=42")).text();
  assert.match(page, /SO24001/);
  assert.match(page, /contract\.pdf/);
  assert.match(page, /value="customer@example\.org"/);
  const session = field(page, "session");
  assert.equal((await app.start(session, "SO24001/forged.pdf")).headers.get("location").endsWith("error=1"), true);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  assert.deepEqual(Buffer.from(await (await app.post(session, "start", { file: "SO24001/contract.pdf", intent: "preview" })).arrayBuffer()), pdf);
  const starts = await Promise.all([
    send(app, session, "SO24001/contract.pdf", "pod"),
    send(app, session, "SO24001/contract.pdf", "pod"),
  ]);
  assert.equal(starts[0].headers.get("location").includes("error"), false, starts[0].headers.get("location"));
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  const pending = await (await app.get(root + "?record=42")).text();
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.match(await (await app.get(root + "?record=42")).text(), /Zustellung bestätigt/);
  const archived = await app.post(pendingSession, "archive", { job });
  assert.equal(archived.headers.get("location").includes("error"), false);
  assert.match(await (await app.get(root + "?record=42")).text(), /PDF in Dolibarr abgelegt/);
  assert.equal(api.counts().writes, 1);
});

for (const [level, label] of [["aes", "EES"], ["fes", "FES"]]) test(`${label} · Dolibarr invitation, status and evidence`, async (t) => {
  const api = apiFixture();
  const app = await fixture(t, { createApp, root, config, send: api.send, level });
  const page = await (await app.get(root + "?record=42")).text();
  const session = field(page, "session");
  await app.post(session, "start", { file: "SO24001/contract.pdf", intent: "preview" });
  await send(app, session, "SO24001/contract.pdf", level);
  const pending = await (await app.get(root + "?record=42")).text();
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.deepEqual(Buffer.from(await (await app.post(pendingSession, "pdf", { job })).arrayBuffer()), confirmed);
  assert.equal((await app.post(pendingSession, "audit", { job })).status, 200);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("Dolibarr rejects ambiguous targets, denied orders and unsafe document paths", async (t) => {
  const denied = apiFixture({ denied: true });
  const app = await fixture(t, { createApp, root, config, send: denied.send, level: "fes" });
  for (const query of ["record=42&record=43", "record=42&ref=SO24001", "record=abc"]) {
    assert.equal((await app.get(root + "?" + query)).status, 422);
  }
  assert.equal((await app.get(root + "?record=42")).status, 422);

  const unsafe = apiFixture({ invalidPath: true });
  const unsafeApp = await fixture(t, { createApp, root, config, send: unsafe.send, level: "ees" });
  assert.equal((await unsafeApp.get(root + "?record=42")).status, 422);
  assert.deepEqual(unsafeApp.counts(), { uploads: 0, sent: 0 });
});

test("Dolibarr refresh never repeats a QES invitation after a lost response", async (t) => {
  const api = apiFixture();
  const loseResponse = (cfg, store, transport, send) => createApp(cfg, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Send response lost");
    return result;
  }, send);
  const app = await fixture(t, { createApp: loseResponse, root, config, send: api.send, level: "qes" });
  const page = await (await app.get(root + "?record=42")).text();
  const session = field(page, "session");
  assert.deepEqual(Buffer.from(await (await app.post(session, "start", { file: "SO24001/contract.pdf", intent: "preview" })).arrayBuffer()), pdf);
  const started = await send(app, session, "SO24001/contract.pdf", "qes");
  assert.equal(started.headers.get("location").endsWith("error=1"), true);
  const pending = await (await app.get(root + "?record=42")).text();
  assert.match(pending, /Versand unklar/);
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  await send(app, session, "SO24001/contract.pdf", "qes");
  await app.post(pendingSession, "refresh", { job });
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  assert.match(await (await app.get(root + "?record=42")).text(), /Unterschrift bestätigt/);
});
