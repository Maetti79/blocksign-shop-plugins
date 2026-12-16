import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { Paperless } from "../plugins/paperless-ngx/src/paperless.ts";
import { createApp } from "../plugins/paperless-ngx/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const documentId = "42";
const versionId = "43";
const taskId = "123e4567-e89b-42d3-a456-426614174000";
const config = { apiUrl: "https://paperless.example.org/", apiToken: "paperless-test-token" };
const root = "/paperless-ngx";
const record = root + "?record=" + documentId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };
const hash = (content) => createHash("sha256").update(content).digest("hex");

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing Paperless-ngx PDF");
  return match[1];
}

function state() {
  return {
    source: pdf, checksum: hash(pdf), modified: "2026-12-16T05:10:00Z", title: "Rahmenvertrag 2027",
    filename: "Rahmenvertrag.pdf", canChange: true, wrongId: false, changeAfterDownload: false,
    corruptDownload: false, deny: false, writes: [], lostArchive: false, taskStatus: "SUCCESS", calls: [],
    versions: [{ id: documentId, checksum: hash(pdf), version_label: null }],
  };
}

function document(current) {
  return {
    id: current.wrongId ? 99 : Number(documentId), title: current.title, mime_type: "application/pdf",
    checksum: current.checksum, modified: current.modified, original_file_name: current.filename,
    user_can_change: current.canChange,
  };
}

function paperlessFixture(current) {
  return async (target, options = {}) => {
    const url = new URL(target);
    const headers = new Headers(options.headers);
    current.calls.push({ url, options });
    assert.equal(url.origin, "https://paperless.example.org");
    assert.ok(url.pathname.startsWith("/api/"));
    assert.equal(options.redirect, "error");
    assert.equal(headers.get("Authorization"), "Token " + config.apiToken);
    if (current.deny) return Response.json({ detail: "Forbidden" }, { status: 403 });
    const path = url.pathname.slice("/api/".length);
    const jsonHeaders = { "X-Api-Version": "10", "X-Version": "3.0.2" };
    if (path === "documents/" && (options.method ?? "GET") === "GET") {
      assert.equal(headers.get("Accept"), "application/json; version=10");
      const results = Number(url.searchParams.get("page_size")) === 1 ? [] : [document(current)];
      return Response.json({ count: results.length, next: null, previous: null, results }, { headers: jsonHeaders });
    }
    if (path === `documents/${documentId}/` && url.searchParams.get("fields") === "id,versions") {
      return Response.json({ id: Number(documentId), versions: current.versions }, { headers: jsonHeaders });
    }
    if (path === `documents/${documentId}/` && (options.method ?? "GET") === "GET") {
      return Response.json(document(current), { headers: jsonHeaders });
    }
    if (path === `documents/${documentId}/download/`) {
      assert.equal(url.searchParams.get("original"), "true");
      assert.equal(headers.get("Accept"), "application/pdf");
      const content = current.corruptDownload ? Buffer.from("%PDF-corrupt\n%%EOF\n") : current.source;
      if (current.changeAfterDownload) {
        current.checksum = "a".repeat(64);
        current.modified = "2026-12-16T05:11:00Z";
      }
      return new Response(content, { headers: { "Content-Type": "application/pdf" } });
    }
    if (path === `documents/${documentId}/update_version/` && options.method === "POST") {
      assert.ok(options.body instanceof FormData);
      const file = options.body.get("document");
      const label = options.body.get("version_label");
      assert.ok(file instanceof Blob);
      assert.match(String(label), /^BlockSign (?:Signatur|Zustellnachweis) /);
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), confirmed);
      current.writes.push({ label, content: confirmed });
      current.source = confirmed;
      current.checksum = hash(confirmed);
      current.modified = "2026-12-16T05:12:00Z";
      current.versions.push({ id: versionId, checksum: hash(confirmed), version_label: label });
      if (current.lostArchive) throw new Error("Paperless-ngx stored the version but the response was lost");
      return Response.json(taskId, { headers: jsonHeaders });
    }
    if (path === "tasks/" && url.searchParams.get("task_id") === taskId) {
      return Response.json({ count: 1, next: null, previous: null, results: [{
        task_id: taskId, status: current.taskStatus,
        related_document: current.taskStatus === "SUCCESS" ? Number(versionId) : null,
      }] }, { headers: jsonHeaders });
    }
    assert.fail("Unexpected Paperless-ngx path " + path + url.search);
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const current = state();
  const send = paperlessFixture(current);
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
    const job = field(await open(), "job");
    app.finish();
    await app.post(session, "refresh", { job });
    return { session, job };
  };
  return { ...app, state: current, send, open, preview, start, complete };
}

test("Paperless-ngx binds API v10, document rights and reviewed source checksum", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new Paperless(config, app.send).verify(), "paperless.example.org");
  assert.match(await app.open(root), /Rahmenvertrag 2027/);
  assert.match(await app.open(), /Rahmenvertrag\.pdf/);
  assert.equal((await app.get(root + `?record=${documentId}&record=${documentId}`)).status, 422);
  const html = await app.open();
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(field(html, "session"), choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.checksum = hash(pdf);
  app.state.modified = "2026-12-16T05:10:00Z";
  app.state.canChange = false;
  assert.equal((await app.get(record)).status, 422);
  app.state.canChange = true;
  app.state.wrongId = true;
  assert.equal((await app.get(record)).status, 422);
});

test("Paperless-ngx rejects unsafe configuration and content checksum mismatches", async (t) => {
  assert.throws(() => new Paperless({ ...config, apiUrl: "http://paperless.example.org/" }), /Invalid Paperless-ngx configuration/);
  assert.throws(() => new Paperless({ ...config, apiUrl: "https://paperless.example.org/?token=leak" }), /Invalid Paperless-ngx configuration/);
  const app = await setup(t);
  const html = await app.open();
  app.state.corruptDownload = true;
  assert.match((await app.preview(field(html, "session"), choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · Paperless-ngx invitation, evidence and version write-back", async (t) => {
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

test("parallel Paperless-ngx pages create one content-bound invitation", async (t) => {
  const app = await setup(t, "qes");
  const first = await app.open();
  const second = await app.open();
  const firstFile = choice(first);
  const secondFile = choice(second);
  await Promise.all([app.preview(field(first, "session"), firstFile), app.preview(field(second, "session"), secondFile)]);
  await Promise.all([app.start(field(first, "session"), firstFile), app.start(field(second, "session"), secondFile)]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("Paperless-ngx reconciles a lost version response without duplicate filing", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /per SHA-256 geprüft/);
});

test("Paperless-ngx fails closed while asynchronous version processing fails", async () => {
  const current = state();
  const api = new Paperless(config, paperlessFixture(current));
  const id = await api.archive(documentId, "BlockSign Signatur job-1.pdf", confirmed);
  current.taskStatus = "FAILURE";
  current.versions = current.versions.filter((entry) => entry.id !== versionId);
  await assert.rejects(() => api.findArchive(documentId, "BlockSign Signatur job-1.pdf", hash(confirmed), id), /processing failed/);
});

test("Paperless-ngx never repeats an invitation after an ambiguous signature send", async (t) => {
  const uncertain = (settings, store, transport, paperless) => createApp(settings, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Invitation accepted, response lost");
    return result;
  }, paperless);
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
