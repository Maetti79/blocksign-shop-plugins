import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { OpenProject } from "../plugins/openproject/src/openproject.ts";
import { createApp } from "../plugins/openproject/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const workspaceId = 42;
const workPackageId = 101;
const sourceId = 201;
const archiveId = 202;
const config = { baseUrl: "https://projects.example.org/", apiToken: "opapi-test-token", workspaceId };
const root = "/openproject";
const record = root + "?record=" + workPackageId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function md5(content) { return createHash("md5").update(content).digest("hex"); }

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing OpenProject PDF attachment");
  return match[1];
}

function attachment(id, name, content, status = "uploaded") {
  return {
    _type: "Attachment", id, fileName: name, fileSize: content.length, status, contentType: "application/pdf",
    digest: { algorithm: "md5", hash: md5(content) }, createdAt: "2026-12-15T07:30:00Z",
    _links: {
      self: { href: `/api/v3/attachments/${id}` },
      container: { href: `/api/v3/work_packages/${workPackageId}` },
      downloadLocation: { href: `/api/v3/attachments/${id}/content` },
      author: { href: "/api/v3/users/7" },
    },
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    workPackage: {
      _type: "WorkPackage", id: workPackageId, subject: "Abnahme Brandschutztüren", lockVersion: 4,
      updatedAt: "2026-12-15T07:20:00Z", _links: { project: { href: `/api/v3/projects/${workspaceId}` } },
    },
    source: pdf, archived: [], writes: [], calls: [], deny: false, changeAfterDownload: false,
    lostArchive: false, redirectDownload: false,
  };
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(options.redirect, url.hostname === "storage.example.org" ? "error" : "manual");
    if (url.hostname === "storage.example.org") {
      assert.equal(new Headers(options.headers).has("Authorization"), false);
      return new Response(state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    assert.equal(url.origin, "https://projects.example.org");
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer " + config.apiToken);
    if (state.deny) return Response.json({ _type: "Error", message: "Forbidden" }, { status: 403 });
    const path = url.pathname;
    if (path === "/api/v3/configuration") return Response.json({ _type: "Configuration", maximumAttachmentFileSize: 16 * 1024 * 1024 });
    if (path === `/api/v3/workspaces/${workspaceId}`) return Response.json({ _type: "Project", id: workspaceId, name: "Baustelle Nord" });
    if (path === `/api/v3/workspaces/${workspaceId}/work_packages`) {
      assert.equal(url.searchParams.get("filters"), "[]");
      assert.equal(url.searchParams.get("sortBy"), '[["updatedAt","desc"]]');
      return Response.json({ _type: "WorkPackageCollection", total: 1, _embedded: { elements: [state.workPackage] } });
    }
    if (path === `/api/v3/work_packages/${workPackageId}`) return Response.json(state.workPackage);
    if (path === `/api/v3/work_packages/${workPackageId}/attachments` && (options.method ?? "GET") === "GET") {
      const source = attachment(sourceId, "Abnahmeprotokoll.pdf", state.source);
      const elements = [source, ...state.archived];
      return Response.json({ _type: "Collection", total: elements.length, _embedded: { elements } });
    }
    if (path === `/api/v3/attachments/${sourceId}/content`) {
      if (state.redirectDownload) return new Response(null, { status: 302, headers: { Location: "https://storage.example.org/signed/source" } });
      if (state.changeAfterDownload) state.source = Buffer.from("%PDF-1.6\nchanged\n%%EOF\n");
      return new Response(pdf, { headers: { "Content-Type": "application/pdf" } });
    }
    if (path === `/api/v3/work_packages/${workPackageId}/attachments` && options.method === "POST") {
      assert.ok(options.body instanceof FormData);
      const metadata = JSON.parse(await options.body.get("metadata").text());
      const file = Buffer.from(await options.body.get("file").arrayBuffer());
      assert.match(metadata.fileName, /^BlockSign (?:Signatur|Zustellnachweis) /);
      assert.deepEqual(file, confirmed);
      const saved = attachment(archiveId, metadata.fileName, file);
      state.archived = [saved];
      state.writes.push(saved);
      if (state.lostArchive) throw new Error("OpenProject stored the attachment but the response was lost");
      return Response.json(saved, { status: 200 });
    }
    if (path === `/api/v3/attachments/${archiveId}/content`) {
      return new Response(confirmed, { headers: { "Content-Type": "application/pdf" } });
    }
    assert.fail("Unexpected OpenProject path " + path);
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const open = async (path = record, user) => (await app.get(path, user)).text();
  const preview = (session, file) => app.post(session, "start", { file, intent: "preview" });
  const start = (session, file, user) => app.post(session, "start", { ...input, level, file, intent: "send" }, user);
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
  return { ...app, state, send, open, preview, start, complete };
}

test("OpenProject authenticates, scopes work packages and protects the reviewed attachment revision", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new OpenProject(config, app.send).verify(), "Baustelle Nord");
  assert.match(await app.open(root), /Abnahme Brandschutztüren/);
  assert.match(await app.open(), /Abnahmeprotokoll\.pdf/);
  assert.equal((await app.get(root + `?record=${workPackageId}&record=${workPackageId}`)).status, 422);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.source = pdf;
  app.state.workPackage._links.project.href = "/api/v3/projects/99";
  assert.equal((await app.get(record)).status, 422);
  app.state.workPackage._links.project.href = `/api/v3/projects/${workspaceId}`;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · OpenProject invitation, evidence and verified filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.writes.length, 1);
    assert.match(await app.open(), /PDF in OpenProject abgelegt/);
  });
}

test("OpenProject reconciles a lost attachment response without a duplicate write", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /PDF in OpenProject abgelegt/);
});

test("OpenProject follows an authorized content redirect without leaking the API token", async (t) => {
  const app = await setup(t);
  app.state.redirectDownload = true;
  const html = await app.open();
  const response = await app.preview(field(html, "session"), choice(html));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
  assert.equal(app.state.calls.some(({ url }) => url.hostname === "storage.example.org"), true);
});

test("OpenProject never repeats an invitation after an ambiguous signature send", async (t) => {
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
  const pending = await app.open();
  const job = field(pending, "job");
  await app.start(session, file);
  await app.post(session, "refresh", { job });
  app.finish();
  await app.post(session, "refresh", { job });
  assert.match(await app.open(), /Unterschrift bestätigt/);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});
