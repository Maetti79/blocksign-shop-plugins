import assert from "node:assert/strict";
import { test } from "node:test";
import { JiraCloud } from "../plugins/jira-cloud/src/jira-cloud.ts";
import { createApp } from "../plugins/jira-cloud/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = {
  baseUrl: "https://blocksign-test.atlassian.net/", email: "service@example.org",
  apiToken: "jira-test-token", accountId: "557058:test-account", projectKey: "BUILD",
};
const root = "/jira-cloud";
const record = root + "?record=BUILD-42";
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing Jira PDF attachment");
  return match[1];
}

function setupState() {
  return {
    source: pdf, archived: [], writes: [], calls: [], deny: false, changeAfterDownload: false,
    lostArchive: false, wrongProject: false, accountId: config.accountId,
  };
}

function jiraFixture(state) {
  const attachment = (id, name, content, mimeType = "application/pdf") => ({
    id: String(id), filename: name, size: content.length, mimeType, created: "2026-12-16T01:20:00.000+0000",
    content: config.baseUrl + "rest/api/3/attachment/content/" + id,
    self: config.baseUrl + "rest/api/3/attachment/" + id,
  });
  const issue = () => ({
    id: "10042", key: "BUILD-42",
    fields: {
      summary: "Freigabe Leistungsverzeichnis",
      project: { id: "10001", key: state.wrongProject ? "OTHER" : "BUILD" },
      attachment: [
        attachment(200, "Leistungsverzeichnis.pdf", state.source),
        attachment(201, "Notiz.txt", Buffer.from("notes"), "text/plain"),
        ...state.archived,
      ],
    },
  });
  const expectedAuth = "Basic " + Buffer.from(config.email + ":" + config.apiToken).toString("base64");
  return async (target, options) => {
    const url = new URL(target);
    const headers = new Headers(options.headers);
    state.calls.push({ url, options });
    assert.equal(url.origin, "https://blocksign-test.atlassian.net");
    assert.equal(options.redirect, "error");
    assert.equal(headers.get("Authorization"), expectedAuth);
    if (state.deny) return Response.json({ errorMessages: ["Forbidden"] }, { status: 403 });
    if (url.pathname === "/rest/api/3/myself") {
      return Response.json({ accountId: state.accountId, displayName: "BlockSign Service", active: true });
    }
    if (url.pathname === "/rest/api/3/issue/BUILD-42" && (options.method ?? "GET") === "GET") {
      assert.equal(url.searchParams.get("fields"), "summary,project,attachment");
      return Response.json(issue());
    }
    if (url.pathname === "/rest/api/3/attachment/content/200") {
      assert.equal(url.searchParams.get("redirect"), "false");
      if (state.changeAfterDownload) state.source = Buffer.from("%PDF-1.6\nchanged\n%%EOF\n");
      return new Response(pdf, { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.pathname === "/rest/api/3/issue/BUILD-42/attachments" && options.method === "POST") {
      assert.equal(headers.get("X-Atlassian-Token"), "no-check");
      assert.ok(options.body instanceof FormData);
      const upload = options.body.get("file");
      const content = Buffer.from(await upload.arrayBuffer());
      assert.match(upload.name, /^BlockSign (?:Signatur|Zustellnachweis) /);
      assert.deepEqual(content, confirmed);
      const saved = attachment(300, upload.name, content);
      state.archived = [saved];
      state.writes.push(saved);
      if (state.lostArchive) throw new Error("Jira stored the attachment but the response was lost");
      return Response.json([saved], { status: 200 });
    }
    if (url.pathname === "/rest/api/3/attachment/content/300") {
      assert.equal(url.searchParams.get("redirect"), "false");
      return new Response(confirmed, { headers: { "Content-Type": "application/pdf" } });
    }
    assert.fail("Unexpected Jira path " + url.pathname);
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = setupState();
  const send = jiraFixture(state);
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
    const pending = await open();
    const job = field(pending, "job");
    app.finish();
    await app.post(session, "refresh", { job });
    return { session, job };
  };
  return { ...app, state, send, open, preview, start, complete };
}

test("Jira Cloud binds the account, project, issue and reviewed attachment revision", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new JiraCloud(config, app.send).verify(), "BlockSign Service");
  assert.match(await app.open(), /BUILD-42 Freigabe Leistungsverzeichnis/);
  assert.match(await app.open(), /Leistungsverzeichnis\.pdf/);
  assert.doesNotMatch(await app.open(), /Notiz\.txt/);
  assert.equal((await app.get(root + "?record=BUILD-42&record=BUILD-42")).status, 422);
  assert.equal((await app.get(root + "?record=OTHER-42")).status, 422);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  app.state.changeAfterDownload = true;
  assert.match((await app.preview(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterDownload = false;
  app.state.source = pdf;
  app.state.wrongProject = true;
  assert.equal((await app.get(record)).status, 422);
  app.state.wrongProject = false;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});

test("Jira Cloud rejects unsafe tenants and a different API account", async () => {
  assert.throws(() => new JiraCloud({ ...config, baseUrl: "https://example.org/" }), /Invalid Jira Cloud configuration/);
  const state = setupState();
  state.accountId = "557058:other";
  await assert.rejects(new JiraCloud(config, jiraFixture(state)).verify(), /configured active account/);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · Jira invitation, evidence and verified filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.writes.length, 1);
    assert.match(await app.open(), /PDF in Jira Cloud abgelegt/);
  });
}

test("Separate Jira pages create one content-bound invitation", async (t) => {
  const app = await setup(t, "qes");
  const first = await app.open();
  const second = await app.open();
  const firstFile = choice(first);
  const secondFile = choice(second);
  await Promise.all([
    app.preview(field(first, "session"), firstFile),
    app.preview(field(second, "session"), secondFile),
  ]);
  await Promise.all([
    app.start(field(first, "session"), firstFile),
    app.start(field(second, "session"), secondFile),
  ]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("Jira reconciles a lost attachment response without a duplicate write", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /PDF in Jira Cloud abgelegt/);
});

test("Jira never repeats an invitation after an ambiguous signature send", async (t) => {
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
