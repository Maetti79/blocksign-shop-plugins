import assert from "node:assert/strict";
import { test } from "node:test";
import { Weclapp } from "../plugins/weclapp/src/weclapp.ts";
import { createApp } from "../plugins/weclapp/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const quotationId = "4201";
const config = { apiUrl: "https://blocksign-test.weclapp.com/webapp/api/v2/", apiToken: "weclapp-test-token" };
const root = "/weclapp";
const record = root + "?record=" + quotationId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing weclapp quotation PDF");
  return match[1];
}

function quotation(state) {
  return {
    id: quotationId, version: state.version, createdDate: 1797415200000,
    lastModifiedDate: state.modified, quotationVersion: 3, quotationNumber: "AN-2026-0042",
    customerId: state.customerId, invoiceRecipientId: state.customerId,
    status: "OPEN", activeVersion: true, template: false,
    recordEmailAddresses: { toAddresses: state.recipient, ccAddresses: "", bccAddresses: "" },
  };
}

function document(id, name, content, description) {
  return {
    id: String(id), version: "1", createdDate: 1797415500000, lastModifiedDate: 1797415500000,
    name, description, documentSize: content.length, mediaType: "application/pdf", documentType: "QUOTATION",
    versions: [], userId: "77",
  };
}

function state() {
  return {
    version: "7", modified: 1797415400000, customerId: "9001", recipient: "customer@example.org",
    source: pdf, archived: [], writes: [], calls: [], deny: false, changeAfterDownload: false,
    lostArchive: false, wrongQuotation: false,
  };
}

function weclappFixture(current) {
  return async (target, options = {}) => {
    const url = new URL(target);
    const headers = new Headers(options.headers);
    current.calls.push({ url, options });
    assert.equal(url.origin, "https://blocksign-test.weclapp.com");
    assert.equal(url.pathname.startsWith("/webapp/api/v2/"), true);
    assert.equal(options.redirect, "error");
    assert.equal(headers.get("AuthenticationToken"), config.apiToken);
    assert.equal(headers.get("User-Agent"), "BlockSign-weclapp/0.1.0");
    if (current.deny) return Response.json({ title: "Forbidden" }, { status: 403 });
    const path = url.pathname.slice("/webapp/api/v2/".length);
    if (path === "quotation" && (options.method ?? "GET") === "GET") {
      assert.ok(Number(url.searchParams.get("pageSize")) <= 20);
      return Response.json({ result: [quotation(current)] });
    }
    if (path === `quotation/id/${quotationId}` && (options.method ?? "GET") === "GET") {
      return Response.json({ ...quotation(current), id: current.wrongQuotation ? "4202" : quotationId });
    }
    if (path === `quotation/id/${quotationId}/downloadLatestQuotationPdf`) {
      assert.equal(headers.get("Accept"), "application/pdf");
      if (current.changeAfterDownload) {
        current.modified += 1;
        current.version = "8";
      }
      return new Response(current.source, { headers: { "Content-Type": "application/pdf" } });
    }
    if (path === "document" && (options.method ?? "GET") === "GET") {
      assert.equal(url.searchParams.get("entityName"), "quotation");
      assert.equal(url.searchParams.get("entityId"), quotationId);
      assert.ok(Number(url.searchParams.get("pageSize")) <= 20);
      return Response.json({ result: current.archived });
    }
    if (path === "document/upload" && options.method === "POST") {
      assert.equal(url.searchParams.get("entityName"), "quotation");
      assert.equal(url.searchParams.get("entityId"), quotationId);
      assert.equal(url.searchParams.get("documentType"), "QUOTATION");
      assert.equal(headers.get("Content-Type"), "application/pdf");
      const content = Buffer.from(options.body);
      assert.deepEqual(content, confirmed);
      const name = url.searchParams.get("name");
      const description = url.searchParams.get("description");
      assert.match(name, /^BlockSign (?:Signatur|Zustellnachweis) /);
      assert.match(description, /^BlockSign evidence · SHA-256 [a-f0-9]{64}$/);
      const saved = document(300, name, content, description);
      current.archived = [saved];
      current.writes.push(saved);
      if (current.lostArchive) throw new Error("weclapp stored the document but the response was lost");
      return Response.json({ result: saved });
    }
    if (path === "document/id/300/download") {
      assert.equal(headers.get("Accept"), "application/pdf");
      return new Response(confirmed, { headers: { "Content-Type": "application/pdf" } });
    }
    assert.fail("Unexpected weclapp path " + path);
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const current = state();
  const send = weclappFixture(current);
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const open = async (path = record, user) => (await app.get(path, user)).text();
  const preview = (session, file) => app.post(session, "start", { file, intent: "preview" });
  const start = (session, file) => app.post(session, "start", { ...input, level, file, intent: "send" });
  const complete = async () => {
    const html = await open();
    const session = field(html, "session");
    const file = choice(html);
    assert.deepEqual(Buffer.from(await (await preview(session, file)).arrayBuffer()), pdf);
    await Promise.all([start(session, file), start(session, file)]);
    const pending = await open();
    const job = field(pending, "job");
    app.finish();
    await app.post(session, "refresh", { job });
    return { session, job };
  };
  return { ...app, state: current, send, open, preview, start, complete };
}

test("weclapp binds tenant, quotation revision, recipient and reviewed PDF", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new Weclapp(config, app.send).verify(), "blocksign-test.weclapp.com");
  assert.match(await app.open(root), /AN-2026-0042/);
  assert.match(await app.open(), /AN-2026-0042\.pdf/);
  assert.match(await app.open(), /value="customer@example\.org"/);
  assert.equal((await app.get(root + `?record=${quotationId}&record=${quotationId}`)).status, 422);
  const html = await app.open();
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(field(html, "session"), choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.version = "7";
  app.state.modified = 1797415400000;
  app.state.wrongQuotation = true;
  assert.equal((await app.get(record)).status, 422);
  app.state.wrongQuotation = false;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});

test("weclapp rejects unsafe tenants and ambiguous record recipients", async (t) => {
  assert.throws(() => new Weclapp({ ...config, apiUrl: "https://example.org/webapp/api/v2/" }), /Invalid weclapp configuration/);
  const app = await setup(t);
  app.state.recipient = "first@example.org; second@example.org";
  assert.doesNotMatch(await app.open(), /value="first@example\.org"/);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · weclapp invitation, evidence and verified filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.writes.length, 1);
    assert.match(await app.open(), /per SHA-256 geprüft/);
  });
}

test("separate weclapp pages create one content-bound invitation", async (t) => {
  const app = await setup(t, "qes");
  const first = await app.open();
  const second = await app.open();
  const firstFile = choice(first);
  const secondFile = choice(second);
  await Promise.all([
    app.preview(field(first, "session"), firstFile),
    app.preview(field(second, "session"), secondFile),
  ]);
  await Promise.all([
    app.start(field(first, "session"), firstFile),
    app.start(field(second, "session"), secondFile),
  ]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("weclapp reconciles a lost document response without duplicate filing", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /per SHA-256 geprüft/);
});

test("weclapp never repeats an invitation after an ambiguous signature send", async (t) => {
  const uncertain = (settings, store, transport, business) => createApp(settings, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Invitation accepted, response lost");
    return result;
  }, business);
  const app = await setup(t, "qes", uncertain);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  await app.preview(session, file);
  await app.start(session, file);
  const job = field(await app.open(), "job");
  await app.start(session, file);
  await app.post(session, "refresh", { job });
  app.finish();
  await app.post(session, "refresh", { job });
  assert.match(await app.open(), /Unterschrift bestätigt/);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});
