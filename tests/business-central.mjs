import assert from "node:assert/strict";
import { test } from "node:test";
import { BusinessCentral } from "../plugins/business-central/src/business-central.ts";
import { createApp } from "../plugins/business-central/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const tenantId = "11111111-1111-4111-8111-111111111111";
const clientId = "22222222-2222-4222-8222-222222222222";
const companyId = "33333333-3333-4333-8333-333333333333";
const quoteId = "44444444-4444-4444-8444-444444444444";
const pdfId = "55555555-5555-4555-8555-555555555555";
const archiveId = "66666666-6666-4666-8666-666666666666";
const config = {
  tenantId, clientId, clientSecret: "business-central-secret", environment: "production", companyId, language: "de-DE",
};
const root = "/business-central";
const record = root + "?record=" + quoteId;
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing Business Central quote PDF");
  return match[1];
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    quote: {
      id: quoteId, number: "AN-2026-0042", customerName: "Muster & Sohn", email: input.email,
      status: "Draft", lastModifiedDateTime: "2026-12-15T05:30:00Z",
    },
    tokenCalls: 0, calls: [], writes: [], archived: [], source: pdf, deny: false, lostArchive: false,
    changeAfterPdf: false, firstUnauthorized: false,
  };
  const prefix = `/v2.0/${tenantId}/production/api/v2.0/companies(${companyId})/`;
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(options.redirect, "error");
    if (url.hostname === "login.microsoftonline.com") {
      state.tokenCalls++;
      assert.equal(url.pathname, `/${tenantId}/oauth2/v2.0/token`);
      assert.equal(options.method, "POST");
      assert.equal(options.body.get("client_id"), clientId);
      assert.equal(options.body.get("client_secret"), config.clientSecret);
      assert.equal(options.body.get("grant_type"), "client_credentials");
      assert.equal(options.body.get("scope"), "https://api.businesscentral.dynamics.com/.default");
      return Response.json({ access_token: "bc-token-" + state.tokenCalls, token_type: "Bearer", expires_in: 3600 });
    }
    assert.equal(url.hostname, "api.businesscentral.dynamics.com");
    assert.equal(url.pathname.startsWith(prefix), true);
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer bc-token-" + state.tokenCalls);
    if (state.firstUnauthorized) {
      state.firstUnauthorized = false;
      return new Response(null, { status: 401 });
    }
    if (state.deny) return Response.json({ error: { code: "Forbidden" } }, { status: 403 });
    const path = url.pathname.slice(prefix.length);
    if (path === "salesQuotes" && url.searchParams.get("$select") === "id" && url.searchParams.get("$top") === "1") {
      return Response.json({ value: [{ id: quoteId }] });
    }
    if (path === "salesQuotes") {
      assert.equal(url.searchParams.get("$orderby"), "lastModifiedDateTime desc");
      return Response.json({ value: [state.quote] });
    }
    if (path === `salesQuotes(${quoteId})`) return Response.json(state.quote);
    if (path === `salesQuotes(${quoteId})/pdfDocument`) {
      return Response.json({ value: [{ id: pdfId, "content@odata.mediaReadLink": "ignored" }] });
    }
    if (path === `salesQuotes(${quoteId})/pdfDocument(${pdfId})/content`) {
      assert.equal(new Headers(options.headers).get("Accept-Language"), "de-DE");
      if (state.changeAfterPdf) state.quote.lastModifiedDateTime = "2026-12-15T05:31:00Z";
      return new Response(state.source, { headers: { "Content-Type": "application/pdf" } });
    }
    if (path === "documentAttachments" && options.method === "POST") {
      const body = JSON.parse(options.body);
      assert.deepEqual(Object.keys(body).sort(), [
        "attachmentContent", "byteSize", "documentFlowSales", "fileName", "parentId", "parentType",
      ]);
      assert.equal(body.parentId, quoteId);
      assert.equal(body.parentType, "Sales Quote");
      assert.equal(body.documentFlowSales, false);
      const content = Buffer.from(body.attachmentContent, "base64");
      assert.equal(body.byteSize, content.length);
      assert.deepEqual(content, confirmed);
      const saved = { id: archiveId, ...body, lastModifiedDateTime: "2026-12-15T05:35:00Z" };
      state.archived = [saved];
      state.writes.push(saved);
      if (state.lostArchive) throw new Error("Business Central stored the attachment but the response was lost");
      return Response.json(saved, { status: 201 });
    }
    if (path === "documentAttachments") {
      assert.match(url.searchParams.get("$filter"), new RegExp(`parentId eq ${quoteId}`));
      return Response.json({ value: state.archived.map(({ attachmentContent, ...metadata }) => metadata) });
    }
    if (path === `documentAttachments(${archiveId})`) {
      assert.equal(state.archived.length, 1);
      return Response.json(state.archived[0]);
    }
    assert.fail("Unexpected Business Central path " + path);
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

test("Business Central authenticates, verifies access, lists quotes and protects the reviewed PDF revision", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(await new BusinessCentral(config, app.send).verify(), companyId);
  assert.match(await app.open(root), /AN-2026-0042/);
  assert.match(await app.open(), /Muster &amp; Sohn/);
  assert.equal((await app.get(root + `?record=${quoteId}&record=${quoteId}`)).status, 422);
  const html = await app.open();
  const session = field(html, "session");
  const file = choice(html);
  app.state.changeAfterPdf = true;
  assert.match((await app.preview(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeAfterPdf = false;
  app.state.deny = true;
  assert.equal((await app.get(record)).status, 422);
  assert.equal(app.state.writes.length, 0);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · Business Central invitation, evidence and verified filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(record, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.writes.length, 1);
    assert.match(await app.open(), /PDF in Business Central abgelegt/);
  });
}

test("Business Central reconciles a lost attachment response without a duplicate write", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lostArchive = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.writes.length, 1);
  assert.match(await app.open(), /PDF in Business Central abgelegt/);
});

test("Business Central refreshes one rejected token and then reuses the replacement", async (t) => {
  const app = await setup(t);
  app.state.firstUnauthorized = true;
  assert.match(await app.open(), /AN-2026-0042/);
  assert.equal(app.state.tokenCalls, 2);
  assert.match(await app.open(), /AN-2026-0042/);
  assert.equal(app.state.tokenCalls, 2);
});

test("Business Central never repeats an invitation after an ambiguous signature send", async (t) => {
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
