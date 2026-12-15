import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/easyverein/src/server.ts";
import { EasyVerein } from "../plugins/easyverein/src/easyverein.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = { apiKey: "easyverein-technical-user-token" };
const root = "/easyverein";
const record = root + "?record=123";
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };
const originalUrl = "https://easyverein.com/app/file/?category=member&path=applications%2F123.pdf";
const signedUrl = "https://easyverein.com/app/file/?category=member&path=applications%2F123-blocksign.pdf";

function choice(html) {
  const match = html.match(/<option value="(declaration_of_application)">/);
  assert.ok(match, "Missing easyVerein application PDF");
  return match[1];
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    calls: [], writes: [], source: pdf, sourceUrl: originalUrl, deny: false, wrongMember: false,
    lostArchive: false, refreshNeeded: false,
  };
  const member = () => ({
    id: state.wrongMember ? 999 : 123,
    membership_number: "V-0042",
    is_application: true,
    email_or_user_name: input.email,
    contact_details: { first_name: "Erika", family_name: "Musterfrau", name: "Erika Musterfrau", primary_email: input.email },
    declaration_of_application: state.sourceUrl,
  });
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(url.origin, "https://easyverein.com");
    assert.equal(options.redirect, "error");
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer " + config.apiKey);
    const headers = state.refreshNeeded ? { token_refresh_needed: "True" } : {};
    if (state.deny) return Response.json({ detail: "forbidden" }, { status: 403, headers });
    if (url.pathname === "/api/v3.0/member" && url.searchParams.get("limit") === "1") {
      assert.equal(url.searchParams.get("query"), "{id}");
      return Response.json({ results: [{ id: 123 }], next: null }, { headers });
    }
    if (url.pathname === "/api/v3.0/member/123") {
      if (options.method === "PATCH") {
        const file = options.body.get("declaration_of_application");
        const content = Buffer.from(await file.arrayBuffer());
        assert.equal(file.type, "application/pdf");
        assert.match(file.name, /^BlockSign (Signatur|Zustellnachweis) /);
        state.source = content;
        state.sourceUrl = signedUrl;
        state.writes.push(content);
        if (state.lostArchive) throw new Error("easyVerein stored the file but the response was lost");
        return new Response(null, { status: 200, headers });
      }
      assert.match(url.searchParams.get("query") ?? "", /declaration_of_application/);
      return Response.json(member(), { headers });
    }
    if (url.pathname === "/app/file/") {
      assert.equal(url.searchParams.get("category"), "member");
      assert.match(url.searchParams.get("path"), /^applications\/123/);
      assert.equal(new Headers(options.headers).get("Accept"), "application/pdf");
      return new Response(state.source, { headers: { ...headers, "Content-Type": "application/pdf", "Content-Length": String(state.source.length) } });
    }
    assert.fail("Unexpected easyVerein path " + url.pathname);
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

test("easyVerein token, member assignment and source preview", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.match(await app.open(), /V-0042 · Erika Musterfrau/);
  assert.match(await app.open(), /value="customer@example.org"/);
  assert.match(await new EasyVerein(config, app.send).verify(), /^[0-9a-f]{32}$/);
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

test("separate easyVerein pages use one content-bound invitation", async (t) => {
  const app = await setup(t);
  const first = await app.open();
  const second = await app.open();
  await Promise.all([
    app.start(field(first, "session"), choice(first)),
    app.start(field(second, "session"), choice(second)),
  ]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · invitation, evidence and verified filing on the member", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.match(await app.open(), /PDF in easyVerein abgelegt/);
    assert.equal(app.state.writes.length, 1);
    assert.deepEqual(app.state.writes[0], confirmed);
  });
}

for (const level of ["qes", "pod"]) {
  test(level + " · an ambiguous invitation response never causes a second send", async (t) => {
    const loseResponse = (cfg, store, transport, easyverein) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Send response lost");
      return result;
    }, easyverein);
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

test("a lost easyVerein upload is reconciled by member, field and PDF hash", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  await app.post(session, "archive", { job });
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /PDF in easyVerein abgelegt/);
  assert.equal(app.state.writes.length, 1);
});

test("missing, foreign, reassigned, oversized and inaccessible files are rejected", async (t) => {
  const app = await setup(t);
  app.state.sourceUrl = "";
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.sourceUrl = "https://attacker.example/app/file/?category=member&path=123.pdf";
  assert.equal((await app.get(record)).status, 422);
  app.state.sourceUrl = originalUrl;
  app.state.wrongMember = true;
  assert.equal((await app.get(record)).status, 422);
  app.state.wrongMember = false;
  app.state.source = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  assert.match((await app.post(session, "start", { file, intent: "preview" })).headers.get("location"), /error=1/);
  app.state.source = pdf;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});
