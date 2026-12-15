import assert from "node:assert/strict";
import { test } from "node:test";
import { Rentman } from "../plugins/rentman/src/rentman.ts";
import { createApp } from "../plugins/rentman/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const projectId = 4101;
const contactId = 701;
const customerId = 55;
const evidenceField = "custom_123";
const config = { apiUrl: "https://api.rentman.net/", apiToken: "rentman-test-token", evidenceField };
const root = "/rentman";
const record = root + "?record=" + projectId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing Rentman PDF file");
  return match[1];
}

function project(custom = {}) {
  return {
    id: projectId, created: "2026-12-15T08:00:00Z", modified: "2026-12-15T10:00:00Z",
    displayname: "#R-2026-0042 Vermietung Messestand", name: "Vermietung Messestand", number: "R-2026-0042",
    customer: `/contacts/${customerId}`, cust_contact: `/contactpersons/${contactId}`,
    loc_contact: `/contactpersons/702`, custom,
  };
}

function sourceFile(content = pdf) {
  return {
    id: 991, created: "2026-12-15T08:30:00Z", modified: "2026-12-15T09:30:00Z",
    displayname: "Mietvertrag.pdf", name_without_extension: "Mietvertrag", extension: "pdf",
    size: content.length, type: "application/pdf", item: `/projects/${projectId}`, itemtype: "project",
    url: "https://files.rentman.example/source-991", proxy_url: "https://files.rentman.example/proxy/source-991",
    parent_api_path: `/projects/${projectId}/files`,
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    project: project({ custom_other: "preserve-me" }), source: pdf, file: sourceFile(), writes: [], calls: [],
    deny: false, changeAfterDownload: false, contactMismatch: false, redirectDownload: false, lostWrite: false,
  };
  const send = async (target, options = {}) => {
    const url = new URL(target);
    const headers = new Headers(options.headers);
    state.calls.push({ url, options });
    if (url.hostname === "files.rentman.example") {
      assert.equal(headers.has("Authorization"), false);
      if (state.redirectDownload) return new Response(null, { status: 302, headers: { Location: "https://storage.example.org/source" } });
      if (state.changeAfterDownload) state.file = { ...sourceFile(), modified: "2026-12-15T09:31:00Z" };
      return new Response(state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.hostname === "storage.example.org") {
      assert.equal(headers.has("Authorization"), false);
      return new Response(state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    assert.equal(url.origin, "https://api.rentman.net");
    assert.equal(headers.get("Authorization"), "Bearer " + config.apiToken);
    if (state.deny) return Response.json({ message: "forbidden" }, { status: 403 });
    if (url.pathname === "/projects" && (options.method ?? "GET") === "GET") {
      assert.ok(Number(url.searchParams.get("limit")) <= 20);
      return Response.json({ data: [state.project], itemCount: 1, limit: 20, offset: 0 });
    }
    if (url.pathname === `/projects/${projectId}` && (options.method ?? "GET") === "GET") {
      return Response.json({ data: state.project });
    }
    if (url.pathname === `/contactpersons/${contactId}`) {
      return Response.json({ data: {
        id: contactId, displayname: "Jane Customer", contact: `/contacts/${state.contactMismatch ? 99 : customerId}`,
        firstname: "Jane", lastname: "Customer", email: "customer@example.org", custom: {},
      } });
    }
    if (url.pathname === `/projects/${projectId}/files`) {
      assert.ok(Number(url.searchParams.get("limit")) <= 20);
      return Response.json({ data: [state.file], itemCount: 1, limit: 20, offset: 0 });
    }
    if (url.pathname === `/projects/${projectId}` && options.method === "PUT") {
      assert.equal(headers.get("content-type"), "application/json");
      const payload = JSON.parse(options.body);
      assert.equal(payload.custom.custom_other, "preserve-me");
      const ledger = JSON.parse(payload.custom[evidenceField]);
      assert.equal(ledger.version, 1);
      assert.equal(ledger.entries.length, 1);
      assert.match(ledger.entries[0].name, /^BlockSign (?:Signatur|Zustellnachweis) /);
      assert.match(ledger.entries[0].sha256, /^[a-f0-9]{64}$/);
      state.project = project(payload.custom);
      state.writes.push(payload);
      if (state.lostWrite) throw new Error("Rentman stored the marker but the response was lost");
      return Response.json({ data: state.project });
    }
    assert.fail("Unexpected Rentman path " + url.pathname);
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

test("Rentman scopes project, customer contact and reviewed source PDF", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new Rentman(config, app.send).verify(), "Rentman API");
  assert.match(await app.open(root), /Vermietung Messestand/);
  assert.match(await app.open(), /Mietvertrag\.pdf/);
  assert.match(await app.open(), /value="customer@example\.org"/);
  assert.equal((await app.get(root + `?record=${projectId}&record=${projectId}`)).status, 422);
  const html = await app.open();
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(field(html, "session"), choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.file = sourceFile();
  app.state.contactMismatch = true;
  assert.equal((await app.get(record)).status, 422);
  app.state.contactMismatch = false;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});

test("Rentman never leaks its bearer token to file storage redirects", async (t) => {
  const app = await setup(t);
  app.state.redirectDownload = true;
  const html = await app.open();
  const response = await app.preview(field(html, "session"), choice(html));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
  assert.equal(app.state.calls.some(({ url }) => url.hostname === "storage.example.org"), true);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · Rentman invitation, evidence and verified project marker", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.writes.length, 1);
    assert.match(await app.open(), /SHA-256-Nachweis in Rentman vermerkt/);
  });
}

test("Rentman reconciles a lost update without duplicate project writes", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostWrite = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /SHA-256-Nachweis in Rentman vermerkt/);
});

test("Rentman refuses to overwrite an unmanaged custom field", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.project.custom[evidenceField] = "existing business value";
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 0);
});

test("Rentman never repeats an invitation after an ambiguous signature send", async (t) => {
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
