import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/personio/src/server.ts";
import { Personio } from "../plugins/personio/src/personio.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = {
  clientId: "papi-client", clientSecret: "personio-secret", sourceCategory: "7", archiveCategory: "9",
};
const root = "/personio";
const record = root + "?record=123";
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="(10000)">/);
  assert.ok(match, "Missing Personio PDF selection");
  return match[1];
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    calls: [], writes: [], tokenCalls: 0, deny: false, lostArchive: false, source: pdf, archived: [],
    unsafe: false, wrongOwner: false,
  };
  const metadata = (id, name, category, content, owner = "123") => ({
    id, name, date: "2026-12-15", category: { id: category }, owner: { id: owner }, document_type: "application/pdf",
    size: content.length, created_at: "2026-12-15T00:00:00Z", virus_scan: { status: state.unsafe && id === 10000 ? "unsafe" : "safe" },
    esignature: { status: "status_unspecified" },
  });
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(url.origin, "https://api.personio.de");
    assert.equal(options.redirect, "error");
    if (url.pathname === "/v2/auth/token") {
      state.tokenCalls++;
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.body.get("grant_type"), "client_credentials");
      assert.equal(options.body.get("client_id"), config.clientId);
      assert.equal(options.body.get("client_secret"), config.clientSecret);
      return Response.json({ access_token: "personio-token", token_type: "Bearer", expires_in: 3600 });
    }
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer personio-token");
    if (state.deny) return Response.json({ error: "forbidden" }, { status: 403 });
    if (url.pathname === "/v2/persons") return Response.json({ _data: [], _meta: { links: {} } });
    if (url.pathname === "/v2/persons/123") return Response.json({
      id: "123", first_name: "Erika", last_name: "Musterfrau", preferred_name: "Erika", email: input.email, status: "ACTIVE",
    });
    if (url.pathname === "/v2/document-management/documents") {
      assert.equal(url.searchParams.get("owner_id"), "123");
      const source = metadata(10000, "Arbeitsvertrag.pdf", 7, state.source, state.wrongOwner ? "999" : "123");
      const rows = url.searchParams.get("category_id") === "9" ? state.archived : [source];
      return Response.json({ _data: rows, _meta: { links: { self: { href: url.href } } } });
    }
    const download = /^\/v2\/document-management\/documents\/(\d+)\/download$/.exec(url.pathname);
    if (download) {
      const id = Number(download[1]);
      const item = state.archived.find((entry) => entry.id === id);
      return new Response(item ? item.content : state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.pathname === "/v1/company/documents") {
      const body = options.body;
      const file = body.get("file");
      const content = Buffer.from(await file.arrayBuffer());
      assert.equal(options.method, "POST");
      assert.equal(body.get("employee_id"), "123");
      assert.equal(body.get("category_id"), "9");
      assert.equal(file.type, "application/pdf");
      const row = { ...metadata(9001, body.get("title"), 9, content), content };
      state.archived.push(row);
      state.writes.push({ body, content });
      if (state.lostArchive) throw new Error("Personio stored the file but the response was lost");
      return Response.json({ success: true, data: { id: 9001, type: "Document" } }, { status: 201 });
    }
    assert.fail("Unexpected Personio path " + url.pathname);
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const open = async (path = record, user) => (await app.get(path, user)).text();
  const start = (session, file, user) => app.post(session, "start", { ...input, level, file, intent: "send" }, user);
  const complete = async () => {
    const html = await open();
    const session = field(html, "session");
    const file = choice(html);
    await Promise.all([start(session, file), start(session, file)]);
    const pending = await open();
    const job = field(pending, "job");
    app.finish();
    await app.post(session, "refresh", { job });
    assert.match(await open(), /PDF herunterladen/);
    return { session, job };
  };
  return { ...app, state, send, open, start, complete };
}

test("Personio OAuth, person rights and source preview", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.match(await app.open(), /Erika Musterfrau/);
  assert.match(await app.open(), /value="customer@example.org"/);
  assert.equal(await new Personio(config, app.send).verify(), "b2dba2313af9b99e34581050852dd94d");
  assert.equal(app.state.tokenCalls, 2);
  assert.equal((await app.get(root + "?record=123&record=456")).status, 422);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  const preview = await app.post(session, "start", { file, intent: "preview" });
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
  app.state.source = confirmed;
  assert.match((await app.start(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

test("Identical invitations from separate Personio pages are idempotent", async (t) => {
  const app = await setup(t, "qes");
  const first = await app.open();
  const second = await app.open();
  await Promise.all([
    app.start(field(first, "session"), choice(first)),
    app.start(field(second, "session"), choice(second)),
  ]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · invitation, evidence and verified filing in the employee record", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.match(await app.open(), /PDF in Personio abgelegt/);
    assert.equal(app.state.writes.length, 1);
    assert.deepEqual(app.state.writes[0].content, confirmed);
  });
}

for (const level of ["qes", "pod"]) {
  test(level + " · a lost invitation response never causes a second send", async (t) => {
    const loseResponse = (cfg, store, transport, personio) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Send response lost");
      return result;
    }, personio);
    const app = await setup(t, level, loseResponse);
    const html = await app.open();
    const session = field(html, "session");
    const file = choice(html);
    await app.start(session, file);
    const pending = await app.open();
    await app.start(session, file);
    if (level === "pod") assert.match(await app.open(), /Versandstatus unklar/);
    else {
      const job = field(pending, "job");
      await app.post(session, "refresh", { job });
      app.finish();
      await app.post(session, "refresh", { job });
      assert.match(await app.open(), /Unterschrift bestätigt/);
    }
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  });
}

test("A lost Personio upload is reconciled by owner, category, name and PDF hash", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  await app.post(session, "archive", { job });
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /PDF in Personio abgelegt/);
  assert.equal(app.state.writes.length, 1);
});

test("Unsafe, reassigned, oversized and inaccessible documents are rejected", async (t) => {
  const app = await setup(t);
  app.state.unsafe = true;
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.unsafe = false;
  app.state.wrongOwner = true;
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.wrongOwner = false;
  app.state.source = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.source = pdf;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});
