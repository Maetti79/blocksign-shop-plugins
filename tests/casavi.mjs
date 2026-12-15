import assert from "node:assert/strict";
import { test } from "node:test";
import { Casavi } from "../plugins/casavi/src/casavi.ts";
import { createApp } from "../plugins/casavi/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const propertyId = "P-00451";
const ticketId = "T-20131";
const contactId = "C-0000312";
const config = {
  apiUrl: "https://api.mycasavi.com/v1/", apiKey: "test-key", apiSecret: "test-secret", propertyId,
};
const root = "/casavi";
const record = root + "?record=" + ticketId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing casavi PDF attachment");
  return match[1];
}

function sourceAttachment(content = pdf) {
  return {
    id: 123, name: "Übergabeprotokoll.pdf", title: "Übergabe Wohnung 5",
    type: "application/pdf", size: content.length, url: "https://files.mycasavi.com/source-123",
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    ticket: {
      id: ticketId, number: "414", title: "Wohnungsübergabe", propertyId, unitId: "P-00451-0001",
      status: "OPEN", contactId, contactName: "John Doe", contactEmail: "customer@example.org",
      sharedWithContacts: [contactId], sharedWithProperty: false, assignedToId: "M-000113",
      createdAt: "2026-12-15T08:00:00.000Z", lastModified: "2026-12-15T08:15:00.000Z",
      attachmentDetails: [sourceAttachment()], appLink: "https://app.mycasavi.com/tenant/1/manage/tickets/12345",
    },
    source: pdf, documents: new Map(), writes: [], calls: [], auths: 0, deny: false,
    changeAfterDownload: false, redirectDownload: false, lostArchive: false, force401: false,
  };
  const token = "token-for-tests";
  const send = async (target, options = {}) => {
    const url = new URL(target);
    const headers = new Headers(options.headers);
    state.calls.push({ url, options });
    if (url.pathname === "/v1/authenticate") {
      assert.equal(headers.has("token"), false);
      assert.deepEqual(JSON.parse(options.body), { key: config.apiKey, secret: config.apiSecret });
      state.auths++;
      return Response.json({ token, expiresAt: "2099-12-15T10:00:00.000Z" });
    }
    if (url.hostname === "files.mycasavi.com") {
      assert.equal(headers.has("token"), false);
      if (state.redirectDownload) return new Response(null, { status: 302, headers: { Location: "https://storage.example.org/source" } });
      if (state.changeAfterDownload) state.ticket.attachmentDetails[0] = { ...sourceAttachment(), name: "Geändert.pdf" };
      return new Response(state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.hostname === "storage.example.org") {
      assert.equal(headers.has("token"), false);
      return new Response(state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    assert.equal(url.origin, "https://api.mycasavi.com");
    assert.equal(headers.get("token"), token);
    if (state.force401) {
      state.force401 = false;
      return Response.json({ message: "expired" }, { status: 401 });
    }
    if (state.deny) return Response.json({ message: "forbidden" }, { status: 403 });
    if (url.pathname === "/v1/tickets" && (options.method ?? "GET") === "GET") {
      assert.equal(url.searchParams.get("propertyId"), propertyId);
      return Response.json([state.ticket, {
        id: "T-UNASSIGNED", number: "415", title: "Noch nicht zugeordnet", propertyId,
        status: "OPEN", lastModified: "2026-12-15T08:16:00.000Z",
      }]);
    }
    if (url.pathname === `/v1/tickets/${ticketId}`) return Response.json(state.ticket);
    if (url.pathname.startsWith("/v1/documents/") && (options.method ?? "GET") === "GET") {
      const id = decodeURIComponent(url.pathname.slice("/v1/documents/".length));
      const document = state.documents.get(id);
      return document ? Response.json(document) : Response.json({ message: "not found" }, { status: 404 });
    }
    if (url.pathname === "/v1/documents" && options.method === "POST") {
      assert.equal(headers.get("content-type"), "application/json");
      const payload = JSON.parse(options.body);
      assert.match(payload.id, /^blocksign-[a-f0-9]{40}$/);
      assert.match(payload.title, /SHA-256 [a-f0-9]{64}$/);
      assert.equal(payload.contentType, "application/pdf");
      assert.deepEqual(Buffer.from(payload.content, "base64"), confirmed);
      assert.deepEqual(payload.sharedWith, [{ with: "contact", contactId }]);
      assert.equal("propertyId" in payload.sharedWith[0], false);
      const saved = { id: payload.id, title: payload.title, resource: "casavi", sharedWith: payload.sharedWith };
      state.documents.set(payload.id, saved);
      state.writes.push(payload);
      if (state.lostArchive) throw new Error("casavi accepted the document but the response was lost");
      return Response.json({ jobId: "J-1001" });
    }
    if (url.pathname === "/v1/jobs/J-1001") {
      return Response.json({ id: "J-1001", completed: true, progress: 1, results: { documents: { created: 1, updated: 0, deleted: 0, failed: [] } } });
    }
    assert.fail("Unexpected casavi path " + url.pathname);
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

test("casavi authenticates, scopes tickets and protects contact and PDF assignment", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new Casavi(config, app.send).verify(), propertyId);
  assert.equal(app.state.auths, 1);
  assert.match(await app.open(root), /Wohnungsübergabe/);
  assert.match(await app.open(), /Übergabeprotokoll\.pdf/);
  assert.match(await app.open(), /value="customer@example\.org"/);
  assert.equal((await app.get(root + `?record=${ticketId}&record=${ticketId}`)).status, 422);
  const html = await app.open();
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(field(html, "session"), choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.ticket.attachmentDetails[0] = sourceAttachment();
  app.state.ticket.sharedWithContacts = [];
  assert.equal((await app.get(record)).status, 422);
  app.state.ticket.sharedWithContacts = [contactId];
  app.state.ticket.propertyId = "P-OTHER";
  assert.equal((await app.get(record)).status, 422);
  app.state.ticket.propertyId = propertyId;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});

test("casavi refreshes an expired API token and never sends it to file storage", async (t) => {
  const app = await setup(t);
  app.state.force401 = true;
  assert.equal(await new Casavi(config, app.send).verify(), propertyId);
  assert.equal(app.state.auths, 2);
  app.state.redirectDownload = true;
  const html = await app.open();
  const response = await app.preview(field(html, "session"), choice(html));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
  assert.equal(app.state.calls.some(({ url }) => url.hostname === "storage.example.org"), true);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · casavi invitation, evidence and contact-only filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.writes.length, 1);
    assert.match(await app.open(), /PDF in casavi abgelegt/);
  });
}

test("casavi reconciles a lost asynchronous document response without duplicate filing", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /PDF in casavi abgelegt/);
});

test("casavi never repeats an invitation after an ambiguous signature send", async (t) => {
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
