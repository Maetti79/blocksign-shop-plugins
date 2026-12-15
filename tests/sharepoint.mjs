import assert from "node:assert/strict";
import { test } from "node:test";
import { SharePoint } from "../plugins/sharepoint/src/sharepoint.ts";
import { createApp } from "../plugins/sharepoint/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = {
  tenantId: "00000000-0000-0000-0000-000000000001", clientId: "00000000-0000-0000-0000-000000000002",
  clientSecret: "fixture-secret", siteId: "contoso.sharepoint.com,site-collection,site-id",
  driveId: "drive-42", sourceFolderId: "source-folder", archiveFolderId: "archive-folder",
};
const root = "/sharepoint";

function item(id, name, content, parentId, etag = '"revision-1"') {
  return {
    id, name, size: content.length, eTag: etag, lastModifiedDateTime: "2026-12-15T20:00:00Z",
    file: { mimeType: "application/pdf", hashes: {} }, parentReference: { driveId: config.driveId, id: parentId },
  };
}

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">Mietvertrag\.pdf<\/option>/);
  assert.ok(match, "Missing SharePoint PDF");
  return match[1];
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    etag: '"revision-1"', archived: undefined, uploads: 0, tokens: 0, lostUpload: false,
    changeAfterDownload: false, wrongParent: false, denied: false, calls: [],
  };
  const source = () => item("source-pdf", "Mietvertrag.pdf", pdf,
    state.wrongParent ? "other-folder" : config.sourceFolderId, state.etag);
  const send = async (target, options = {}) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    if (url.hostname === "login.microsoftonline.com") {
      state.tokens++;
      assert.equal(url.pathname, `/${config.tenantId}/oauth2/v2.0/token`);
      assert.equal(options.method, "POST");
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("client_id"), config.clientId);
      assert.equal(body.get("client_secret"), config.clientSecret);
      assert.equal(body.get("scope"), "https://graph.microsoft.com/.default");
      assert.equal(body.get("grant_type"), "client_credentials");
      return Response.json({ access_token: "graph-token", expires_in: 3600 });
    }
    if (url.hostname === "storage.example.org") {
      assert.equal(new Headers(options.headers).has("Authorization"), false);
      if (url.pathname === "/source") {
        if (state.changeAfterDownload) state.etag = '"revision-2"';
        return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.length) } });
      }
      if (url.pathname === "/archive") {
        return new Response(confirmed, { headers: { "Content-Type": "application/pdf", "Content-Length": String(confirmed.length) } });
      }
      if (url.pathname === "/upload") {
        assert.equal(options.method, "PUT");
        assert.equal(new Headers(options.headers).get("Content-Range"), `bytes 0-${confirmed.length - 1}/${confirmed.length}`);
        assert.deepEqual(Buffer.from(await new Response(options.body).arrayBuffer()), confirmed);
        state.uploads++;
        state.archived = item("archive-pdf", state.pendingName, confirmed, config.archiveFolderId, '"archive-1"');
        if (state.lostUpload) throw new Error("SharePoint stored the PDF but the upload response was lost");
        return Response.json(state.archived, { status: 201 });
      }
      assert.fail("Unexpected storage URL " + url.href);
    }
    assert.equal(url.origin, "https://graph.microsoft.com");
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer graph-token");
    if (state.denied) return Response.json({ error: { code: "accessDenied" } }, { status: 403 });
    const path = decodeURIComponent(url.pathname);
    const prefix = `/v1.0/drives/${config.driveId}/items/`;
    if (path === `/v1.0/sites/${config.siteId}/drives/${config.driveId}`) {
      return Response.json({ id: config.driveId, name: "Verträge", driveType: "documentLibrary" });
    }
    if (path === prefix + config.sourceFolderId && !url.searchParams.has("$select")) assert.fail("Missing select");
    if (path === prefix + config.sourceFolderId) return Response.json({ id: config.sourceFolderId, name: "Verträge", folder: {}, parentReference: {} });
    if (path === prefix + config.archiveFolderId) return Response.json({ id: config.archiveFolderId, name: "BlockSign", folder: {}, parentReference: {} });
    if (path === prefix + config.sourceFolderId + "/children") {
      return Response.json({ value: [source(), item("notes", "Notizen.txt", Buffer.from("txt"), config.sourceFolderId)] });
    }
    if (path === prefix + "source-pdf") return Response.json(source());
    if (path === prefix + "source-pdf/content") {
      assert.equal(new Headers(options.headers).get("If-Match"), state.changeAfterDownload ? '"revision-1"' : state.etag);
      return new Response(null, { status: 302, headers: { Location: "https://storage.example.org/source" } });
    }
    if (path === prefix + "archive-pdf/content") {
      return new Response(null, { status: 302, headers: { Location: "https://storage.example.org/archive" } });
    }
    if (path.startsWith(prefix + config.archiveFolderId + ":/") && path.endsWith(":/createUploadSession")) {
      assert.equal(options.method, "POST");
      const body = JSON.parse(options.body);
      assert.equal(body.item["@microsoft.graph.conflictBehavior"], "fail");
      state.pendingName = body.item.name;
      return Response.json({ uploadUrl: "https://storage.example.org/upload" });
    }
    if (path.startsWith(prefix + config.archiveFolderId + ":/")) {
      const name = path.slice((prefix + config.archiveFolderId + ":/").length);
      if (!state.archived || state.archived.name !== name) return Response.json({ error: { code: "itemNotFound" } }, { status: 404 });
      return Response.json(state.archived);
    }
    assert.fail("Unexpected Microsoft Graph path " + url.href);
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const open = async (user) => (await app.get(root, user)).text();
  const preview = (session, file) => app.post(session, "start", { file, intent: "preview" });
  const start = (session, file, user) => app.post(session, "start", {
    file, intent: "send", email: "customer@example.org", level, page: 2, x: 40, y: 55,
  }, user);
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

test("SharePoint authenticates, scopes folders and protects the reviewed file revision", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new SharePoint(config, app.send).verify(), "Verträge");
  const html = await app.open();
  assert.match(html, /Mietvertrag\.pdf/);
  assert.doesNotMatch(html, /Notizen\.txt/);
  assert.equal(app.state.tokens, 2);
  const session = field(html, "session");
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(session, choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.wrongParent = true;
  assert.equal((await app.get(root)).status, 422);
  app.state.wrongParent = false;
  app.state.denied = true;
  assert.equal((await app.get(root)).status, 422);
});

test("Separate SharePoint pages use one content-bound invitation", async (t) => {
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
  test(level + " · SharePoint invitation, evidence and verified filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open("bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.uploads, 1);
    assert.match(await app.open(), /PDF in Microsoft SharePoint abgelegt/);
  });
}

test("A lost SharePoint upload is reconciled without replacing the stored PDF", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostUpload = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.uploads, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.uploads, 1);
  assert.match(await app.open(), /PDF in Microsoft SharePoint abgelegt/);
  const storageCalls = app.state.calls.filter(({ url }) => url.hostname === "storage.example.org");
  assert.equal(storageCalls.every(({ options }) => !new Headers(options.headers).has("Authorization")), true);
});
