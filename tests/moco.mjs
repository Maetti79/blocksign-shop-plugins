import assert from "node:assert/strict";
import { test } from "node:test";
import { Moco } from "../plugins/moco/src/moco.ts";
import { createApp } from "../plugins/moco/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const root = "/moco";
const config = { baseUrl: "https://agency.mocoapp.com/api/v1/", apiKey: "fixture-moco-key" };
const invitation = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function send(app, session, file, level, user) {
  return app.post(session, "start", { ...invitation, file, level, intent: "send" }, user);
}

function fileChoice(html) {
  const match = html.match(/<option value="([0-9a-f]{64})">A-2026-014\.pdf<\/option>/);
  assert.ok(match, "Missing MOCO file choice");
  return match[1];
}

function apiFixture({ denied = false, changeAfterDownload = false, loseUpload = false, wrongEmail = false } = {}) {
  let updated = "2026-12-15T16:00:00Z";
  let attachment;
  let writes = 0;
  let sourceReads = 0;
  let lost = false;
  const offer = () => ({
    id: 991122, identifier: "A-2026-014", title: "Website Relaunch", status: "sent",
    company: { id: 77, name: "Example AG" }, updated_at: updated,
    customer_approval: { id: 8866, active: true, customer_email: wrongEmail ? "" : "customer@example.org" },
  });
  const response = (value, status = 200, headers = {}) => value instanceof Buffer
    ? new Response(value, { status, headers }) : Response.json(value, { status, headers });
  const request = async (target, options = {}) => {
    const url = new URL(target);
    assert.equal(url.origin, "https://agency.mocoapp.com");
    assert.ok(url.pathname.startsWith("/api/v1/"));
    assert.equal(new Headers(options.headers).get("authorization"), "Token token=" + config.apiKey);
    if (url.pathname === "/api/v1/session") {
      return response({ id: 42, uuid: "7a60719d-912d-43e4-a1dc-7480effb4db0" });
    }
    if (url.pathname === "/api/v1/offers") {
      assert.equal(url.searchParams.get("per_page"), "20");
      return response([offer(), { ...offer(), id: 991123, identifier: "A-2026-015", customer_approval: null }]);
    }
    if (url.pathname === "/api/v1/offers/991122") {
      if (denied) return response({ message: "Unauthorized" }, 403);
      return response(offer());
    }
    if (url.pathname === "/api/v1/offers/991122.pdf") {
      sourceReads++;
      assert.equal(new Headers(options.headers).get("accept"), "application/pdf");
      if (changeAfterDownload) updated = "2026-12-15T16:01:00Z";
      return response(pdf, 200, { "Content-Type": "application/pdf" });
    }
    if (url.pathname === "/api/v1/offers/991122/attachments" && options.method === "POST") {
      writes++;
      const body = JSON.parse(options.body);
      assert.match(body.attachment.filename, /^BlockSign (?:Signatur|Zustellnachweis) .+-[0-9a-f]{64}\.pdf$/);
      assert.deepEqual(Buffer.from(body.attachment.base64, "base64"), confirmed);
      attachment = {
        id: 5521, title: body.attachment.filename,
        created_at: "2026-12-15T16:10:00Z", updated_at: "2026-12-15T16:10:00Z",
      };
      if (loseUpload && !lost) { lost = true; throw new Error("MOCO upload response lost"); }
      return response(attachment, 201);
    }
    if (url.pathname === "/api/v1/offers/991122/attachments") {
      return response(attachment ? [attachment] : []);
    }
    assert.fail("Unexpected MOCO request " + url.pathname + url.search);
  };
  return { request, counts: () => ({ writes, sourceReads }) };
}

test("MOCO validates the account API and binds storage to account and API user", async () => {
  const api = apiFixture();
  const moco = new Moco(config, api.request);
  assert.equal(await moco.verify(), "7a60719d-912d-43e4-a1dc-7480effb4db0");
  assert.equal(moco.namespace(), "https://agency.mocoapp.com");
  assert.throws(() => new Moco({ ...config, baseUrl: "http://agency.mocoapp.com/api/v1/" }), /Invalid MOCO configuration/);
  assert.throws(() => new Moco({ ...config, baseUrl: "https://agency.mocoapp.com/rest/" }), /Invalid MOCO API URL/);
  assert.throws(() => new Moco({ ...config, baseUrl: "https://mocoapp.com/api/v1/" }), /Invalid MOCO configuration/);
});

test("MOCO lists, reviews, sends and files an offer exactly once", async (t) => {
  const api = apiFixture();
  const app = await fixture(t, { createApp, root, config, send: api.request, level: "pod" });
  const list = await (await app.get(root)).text();
  assert.match(list, /A-2026-014/);
  assert.match(list, /A-2026-015/);
  assert.match(list, /keine Kundenfreigabe-E-Mail/);
  const page = await (await app.get(root + "?record=991122")).text();
  assert.match(page, /Website Relaunch/);
  assert.match(page, /value="customer@example\.org"/);
  const session = field(page, "session");
  const file = fileChoice(page);
  assert.deepEqual(Buffer.from(await (await app.post(session, "start", { file, intent: "preview" })).arrayBuffer()), pdf);
  const starts = await Promise.all([send(app, session, file, "pod"), send(app, session, file, "pod")]);
  assert.equal(starts[0].headers.get("location").includes("error"), false);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  const pending = await (await app.get(root + "?record=991122")).text();
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.match(await (await app.get(root + "?record=991122")).text(), /Zustellung bestätigt/);
  assert.deepEqual(Buffer.from(await (await app.post(pendingSession, "pdf", { job })).arrayBuffer()), confirmed);
  const archived = await app.post(pendingSession, "archive", { job });
  assert.equal(archived.headers.get("location").includes("error"), false);
  assert.match(await (await app.get(root + "?record=991122")).text(), /PDF in MOCO abgelegt/);
  assert.equal(api.counts().writes, 1);
});

for (const [level, label] of [["aes", "EES"], ["fes", "FES"], ["qes", "QES"]]) {
  test(`${label} · MOCO invitation, status and evidence`, async (t) => {
    const api = apiFixture();
    const app = await fixture(t, { createApp, root, config, send: api.request, level });
    const page = await (await app.get(root + "?record=991122")).text();
    const session = field(page, "session");
    const file = fileChoice(page);
    await app.post(session, "start", { file, intent: "preview" });
    await send(app, session, file, level);
    const pending = await (await app.get(root + "?record=991122")).text();
    const pendingSession = field(pending, "session");
    const job = field(pending, "job");
    app.finish();
    await app.post(pendingSession, "refresh", { job });
    assert.deepEqual(Buffer.from(await (await app.post(pendingSession, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(pendingSession, "audit", { job })).status, 200);
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  });
}

test("MOCO rejects ambiguous, denied, unassigned and changed offers", async (t) => {
  const denied = apiFixture({ denied: true });
  const app = await fixture(t, { createApp, root, config, send: denied.request, level: "fes" });
  for (const query of ["record=991122&record=991123", "record=abc"]) {
    assert.equal((await app.get(root + "?" + query)).status, 422);
  }
  assert.equal((await app.get(root + "?record=991122")).status, 422);

  const unassigned = apiFixture({ wrongEmail: true });
  const unassignedApp = await fixture(t, { createApp, root, config, send: unassigned.request, level: "ees" });
  assert.equal((await unassignedApp.get(root + "?record=991122")).status, 422);

  const changed = apiFixture({ changeAfterDownload: true });
  const changedApp = await fixture(t, { createApp, root, config, send: changed.request, level: "qes" });
  const page = await (await changedApp.get(root + "?record=991122")).text();
  const session = field(page, "session");
  const file = fileChoice(page);
  assert.equal((await changedApp.post(session, "start", { file, intent: "preview" })).headers.get("location").endsWith("error=1"), true);
  assert.deepEqual(changedApp.counts(), { uploads: 0, sent: 0 });
});

test("MOCO recovers a content-addressed attachment after a lost upload response", async (t) => {
  const api = apiFixture({ loseUpload: true });
  const app = await fixture(t, { createApp, root, config, send: api.request, level: "fes" });
  const page = await (await app.get(root + "?record=991122")).text();
  const session = field(page, "session");
  const file = fileChoice(page);
  await app.post(session, "start", { file, intent: "preview" });
  await send(app, session, file, "fes");
  const pending = await (await app.get(root + "?record=991122")).text();
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.equal((await app.post(pendingSession, "archive", { job })).headers.get("location").endsWith("error=1"), true);
  assert.equal(api.counts().writes, 1);
  const recovery = await app.post(pendingSession, "check-archive", { job });
  assert.equal(recovery.headers.get("location").includes("error"), false);
  assert.equal(api.counts().writes, 1);
  assert.match(await (await app.get(root + "?record=991122")).text(), /PDF in MOCO abgelegt/);
});

test("MOCO never repeats an invitation after an ambiguous send and isolates operators", async (t) => {
  const api = apiFixture();
  const loseResponse = (cfg, store, transport, sendApi) => createApp(cfg, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Send response lost");
    return result;
  }, sendApi);
  const app = await fixture(t, { createApp: loseResponse, root, config, send: api.request, level: "qes" });
  const page = await (await app.get(root + "?record=991122")).text();
  const session = field(page, "session");
  const file = fileChoice(page);
  await app.post(session, "start", { file, intent: "preview" });
  assert.equal((await send(app, session, file, "qes")).headers.get("location").endsWith("error=1"), true);
  assert.equal((await app.get(root + "?record=991122", "bob")).status, 200);
  assert.doesNotMatch(await (await app.get(root + "?record=991122", "bob")).text(), /Versand unklar/);
  const pending = await (await app.get(root + "?record=991122")).text();
  assert.match(pending, /Versand unklar/);
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  await send(app, session, file, "qes");
  await app.post(pendingSession, "refresh", { job });
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});
