import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/epilot/src/server.ts";
import { Epilot } from "../plugins/epilot/src/epilot.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = { accessToken: "epilot-scoped-access-token", entitySchema: "contract", fileAttribute: "_files" };
const root = "/epilot";
const entityId = "123e4567-e89b-42d3-a456-426614174000";
const sourceId = "223e4567-e89b-42d3-a456-426614174000";
const archiveId = "323e4567-e89b-42d3-a456-426614174000";
const record = root + "?record=" + entityId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(new RegExp(`<option value="(${sourceId})">`));
  assert.ok(match, "Missing epilot PDF selection");
  return match[1];
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    calls: [], writes: [], source: pdf, temp: undefined, refs: [sourceId], archived: new Map(),
    deny: false, wrongOrg: false, changed: false, changeAfterDownload: false, changeEtagAfterDownload: false,
    omitFiles: false, unsafe: false, lostRelation: false, etag: "source-etag-v1",
  };
  const entity = () => ({
    _id: entityId, _org: "utility-42", _schema: "contract", _title: "Stromliefervertrag V-42",
    _updated_at: state.changed ? "2026-12-15T02:30:00Z" : "2026-12-15T02:00:00Z",
    ...(state.omitFiles ? {} : { _files: { $relation: state.refs.map((entity_id) => ({ entity_id })) } }),
  });
  const file = (id) => {
    if (id === sourceId) return {
      _id: sourceId, _org: state.wrongOrg ? "other-org" : "utility-42", _schema: "file", filename: "Liefervertrag.pdf",
      mime_type: "application/pdf", access_control: state.unsafe ? "public-read" : "private", size_bytes: state.source.length,
      _updated_at: "2026-12-15T02:00:00Z", etag: state.etag,
    };
    const saved = state.archived.get(id);
    if (!saved) return undefined;
    return {
      _id: id, _org: "utility-42", _schema: "file", filename: saved.name, mime_type: "application/pdf",
      access_control: "private", size_bytes: saved.content.length, _updated_at: "2026-12-15T02:10:00Z",
    };
  };
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(options.redirect, "error");
    const auth = new Headers(options.headers).get("Authorization");
    if (["entity.sls.epilot.io", "file.sls.epilot.io"].includes(url.hostname)) {
      assert.equal(auth, "Bearer " + config.accessToken);
      if (state.deny) return Response.json({ message: "forbidden" }, { status: 403 });
    } else assert.equal(auth, null);
    if (url.hostname === "entity.sls.epilot.io" && url.pathname === "/v1/entity:list") {
      const body = JSON.parse(options.body);
      assert.deepEqual(body.filter, [{ term: { _schema: "contract" } }]);
      return Response.json({ hits: 1, results: [{ _id: entityId }] });
    }
    if (url.hostname === "entity.sls.epilot.io" && url.pathname === `/v2/entity/contract/${entityId}`) {
      return Response.json(entity());
    }
    const fileMatch = /^\/v2\/entity\/file\/([0-9a-f-]+)$/.exec(url.pathname);
    if (url.hostname === "entity.sls.epilot.io" && fileMatch) {
      const row = file(fileMatch[1]);
      return row ? Response.json(row) : Response.json({ message: "not found" }, { status: 404 });
    }
    const download = /^\/v1\/files\/([0-9a-f-]+)\/download$/.exec(url.pathname);
    if (url.hostname === "file.sls.epilot.io" && download) {
      return Response.json({ download_url: `https://epilot-prod-user-content.s3.eu-central-1.amazonaws.com/org/${download[1]}.pdf?X-Amz-Signature=test` });
    }
    if (url.hostname === "epilot-prod-user-content.s3.eu-central-1.amazonaws.com" && options.method !== "PUT") {
      const id = /\/([0-9a-f-]+)\.pdf$/.exec(url.pathname)?.[1];
      const content = id === sourceId ? state.source : state.archived.get(id)?.content;
      assert.ok(content);
      if (id === sourceId && state.changeAfterDownload) state.changed = true;
      if (id === sourceId && state.changeEtagAfterDownload) state.etag = "source-etag-v2";
      return new Response(content, { headers: { "Content-Type": "application/pdf", "Content-Length": String(content.length) } });
    }
    if (url.hostname === "file.sls.epilot.io" && url.pathname === "/v2/files/upload") {
      const body = JSON.parse(options.body);
      assert.equal(body.mime_type, "application/pdf");
      return Response.json({
        s3ref: { bucket: "epilot-prod-user-content", key: "utility-42/temp/confirmed.pdf" },
        upload_url: "https://epilot-prod-user-content.s3.eu-central-1.amazonaws.com/utility-42/temp/confirmed.pdf?X-Amz-Signature=upload",
      }, { status: 201 });
    }
    if (url.hostname === "epilot-prod-user-content.s3.eu-central-1.amazonaws.com" && options.method === "PUT") {
      state.temp = Buffer.from(options.body);
      return new Response(null, { status: 200 });
    }
    if (url.hostname === "file.sls.epilot.io" && url.pathname === "/v2/files") {
      const body = JSON.parse(options.body);
      assert.equal(body.access_control, "private");
      assert.equal(body.size_bytes, confirmed.length);
      assert.deepEqual(body._tags, ["blocksign"]);
      state.archived.set(archiveId, { name: body.filename, content: state.temp });
      state.writes.push({ body, content: state.temp });
      return Response.json({ _id: archiveId, filename: body.filename, mime_type: "application/pdf", access_control: "private" }, { status: 201 });
    }
    if (url.hostname === "entity.sls.epilot.io" && url.pathname === `/v1/entity/contract/${entityId}/relations`) {
      const body = JSON.parse(options.body);
      assert.deepEqual(body, [{ attribute: "_files", entity_id: archiveId, _schema: "file", _tags: ["blocksign"] }]);
      if (!state.refs.includes(archiveId)) state.refs.push(archiveId);
      if (state.lostRelation) throw new Error("epilot stored the relation but the response was lost");
      return new Response(null, { status: 200 });
    }
    assert.fail("Unexpected epilot request " + url.href);
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const open = async (path = record, user) => (await app.get(path, user)).text();
  const start = (session, fileId, user) => app.post(session, "start", { ...input, level, file: fileId, intent: "send" }, user);
  const complete = async () => {
    const html = await open();
    const session = field(html, "session");
    const fileId = choice(html);
    await Promise.all([start(session, fileId), start(session, fileId)]);
    const pending = await open();
    const job = field(pending, "job");
    app.finish();
    await app.post(session, "refresh", { job });
    assert.match(await open(), /PDF herunterladen/);
    return { session, job };
  };
  return { ...app, state, send, open, start, complete };
}

test("epilot scoped token, entity assignment and private source preview", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.match(await app.open(), /Stromliefervertrag V-42/);
  assert.match(await new Epilot(config, app.send).verify(), /^[0-9a-f]{32}$/);
  assert.equal((await app.get(root + `?record=${entityId}&record=${archiveId}`)).status, 422);
  const html = await app.open();
  const session = field(html, "session");
  const fileId = choice(html);
  const preview = await app.post(session, "start", { file: fileId, intent: "preview" });
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
  app.state.source = confirmed;
  assert.match((await app.start(session, fileId)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

test("epilot accepts an entity without a populated file relation", async (t) => {
  const app = await setup(t);
  app.state.omitFiles = true;
  const response = await app.get(record);
  assert.equal(response.status, 200);
  assert.doesNotMatch(await response.text(), /<option value=/);
});

test("epilot rejects a source whose content ETag changes after download", async (t) => {
  const app = await setup(t);
  const html = await app.open();
  app.state.changeEtagAfterDownload = true;
  const response = await app.post(field(html, "session"), "start", { file: choice(html), intent: "preview" });
  assert.match(response.headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · invitation, evidence and verified private epilot filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.match(await app.open(), /PDF in epilot abgelegt/);
    assert.equal(app.state.writes.length, 1);
    assert.deepEqual(app.state.writes[0].content, confirmed);
  });
}

for (const level of ["qes", "pod"]) {
  test(level + " · an ambiguous invitation response never causes a second send", async (t) => {
    const loseResponse = (cfg, store, transport, epilot) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Send response lost");
      return result;
    }, epilot);
    const app = await setup(t, level, loseResponse);
    const html = await app.open();
    const session = field(html, "session");
    const fileId = choice(html);
    await app.start(session, fileId);
    const pending = await app.open();
    await app.start(session, fileId);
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

test("a lost epilot relation response is reconciled without a second file upload", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostRelation = true;
  await app.post(session, "archive", { job });
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /PDF in epilot abgelegt/);
  assert.equal(app.state.writes.length, 1);
});

test("public, foreign, changed, oversized and inaccessible epilot files are rejected", async (t) => {
  const app = await setup(t);
  app.state.unsafe = true;
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.unsafe = false;
  app.state.wrongOrg = true;
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.wrongOrg = false;
  app.state.source = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.source = pdf;
  const html = await app.open();
  const session = field(html, "session");
  const fileId = choice(html);
  app.state.changeAfterDownload = true;
  assert.match((await app.post(session, "start", { file: fileId, intent: "preview" })).headers.get("location"), /error=1/);
  app.state.changeAfterDownload = false;
  app.state.changed = false;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});
