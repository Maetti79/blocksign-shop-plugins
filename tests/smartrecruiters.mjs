import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/smartrecruiters/src/server.ts";
import { SmartRecruiters } from "../plugins/smartrecruiters/src/smartrecruiters.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = { clientId: "smart-client", clientSecret: "smart-secret" };
const root = "/smartrecruiters";
const candidateId = "candidate_123";
const jobId = "job-456";
const record = root + "?record=" + candidateId + "~" + jobId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="(attachment-source)">/);
  assert.ok(match, "Missing SmartRecruiters PDF selection");
  return match[1];
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    calls: [], writes: [], tokenCalls: 0, deny: false, lostArchive: false, changed: false,
    source: pdf, archived: [], nextArchive: 1,
  };
  const sourceRow = () => ({
    id: "attachment-source", fileName: state.changed ? "changed.pdf" : "Arbeitsvertrag.pdf",
    mimeType: "application/pdf", fileSize: state.source.length, attachmentType: "GENERIC_FILE",
  });
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(url.origin, "https://api.smartrecruiters.com");
    assert.equal(options.redirect, "error");
    if (url.pathname === "/identity/oauth/token") {
      state.tokenCalls++;
      assert.equal(new Headers(options.headers).get("Authorization"), null);
      assert.equal(options.body.get("grant_type"), "client_credentials");
      assert.equal(options.body.get("client_id"), config.clientId);
      assert.equal(options.body.get("client_secret"), config.clientSecret);
      return Response.json({ access_token: "smart-token", token_type: "bearer", expires_in: 1799 });
    }
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer smart-token");
    if (state.deny) return Response.json({ code: "PERMISSION_DENIED" }, { status: 403 });
    if (url.pathname === "/candidates" && url.searchParams.get("limit") === "1") {
      return Response.json({ content: [] });
    }
    if (url.pathname === `/candidates/${candidateId}`) {
      return Response.json({ id: candidateId, firstName: "Erika", lastName: "Musterfrau", email: input.email });
    }
    if (url.pathname === `/candidates/${candidateId}/jobs/${jobId}`) {
      return Response.json({ id: "application-789", status: "OFFERED" });
    }
    if (url.pathname === `/candidates/${candidateId}/jobs/${jobId}/attachments` && options.method !== "POST") {
      return Response.json({ content: [sourceRow(), ...state.archived.map((row) => row.metadata)] });
    }
    if (url.pathname === `/candidates/${candidateId}/jobs/${jobId}/attachments` && options.method === "POST") {
      const body = options.body;
      const file = body.get("file");
      const content = Buffer.from(await file.arrayBuffer());
      assert.equal(body.get("attachmentType"), "GENERIC_FILE");
      assert.equal(file.type, "application/pdf");
      const id = "attachment-archive-" + state.nextArchive++;
      const metadata = { id, fileName: file.name, mimeType: file.type, fileSize: content.length, attachmentType: "GENERIC_FILE" };
      state.archived.push({ metadata, content });
      state.writes.push({ metadata, content });
      if (state.lostArchive) throw new Error("SmartRecruiters stored the attachment but the response was lost");
      return Response.json(metadata, { status: 201 });
    }
    const download = /^\/candidates\/attachments\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (download) {
      const item = state.archived.find((row) => row.metadata.id === download[1]);
      const content = item ? item.content : state.source;
      if (download[1] === "attachment-source" && state.changeAfterDownload) state.changed = true;
      return new Response(content, { headers: { "Content-Type": "application/pdf", "Content-Length": String(content.length) } });
    }
    assert.fail("Unexpected SmartRecruiters path " + url.pathname);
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

test("SmartRecruiters OAuth, application assignment and source preview", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.match(await app.open(), /Erika Musterfrau/);
  assert.match(await app.open(), /value="customer@example.org"/);
  assert.match(await new SmartRecruiters(config, app.send).verify(), /^[0-9a-f]{32}$/);
  assert.equal(app.state.tokenCalls, 2);
  assert.equal((await app.get(root + `?record=${candidateId}~${jobId}&record=second~job`)).status, 422);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  const preview = await app.post(session, "start", { file, intent: "preview" });
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
  app.state.source = confirmed;
  assert.match((await app.start(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · invitation, evidence and verified filing on the application", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.match(await app.open(), /PDF in SmartRecruiters abgelegt/);
    assert.equal(app.state.writes.length, 1);
    assert.deepEqual(app.state.writes[0].content, confirmed);
  });
}

for (const level of ["qes", "pod"]) {
  test(level + " · an ambiguous invitation response never causes a second send", async (t) => {
    const loseResponse = (cfg, store, transport, smart) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Send response lost");
      return result;
    }, smart);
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

test("a lost SmartRecruiters upload is reconciled by application, name and PDF hash", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  await app.post(session, "archive", { job });
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /PDF in SmartRecruiters abgelegt/);
  assert.equal(app.state.writes.length, 1);
});

test("changed, oversized and inaccessible SmartRecruiters files are rejected", async (t) => {
  const app = await setup(t);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  app.state.changeAfterDownload = true;
  assert.match((await app.post(session, "start", { file, intent: "preview" })).headers.get("location"), /error=1/);
  app.state.changeAfterDownload = false;
  app.state.changed = false;
  app.state.source = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.source = pdf;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});
