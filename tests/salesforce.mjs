import assert from "node:assert/strict";
import { test } from "node:test";
import { Salesforce } from "../plugins/salesforce/src/salesforce.ts";
import { createApp } from "../plugins/salesforce/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const root = "/salesforce";
const opportunityId = "006000000000001";
const sourceDocumentId = "069000000000001";
const sourceVersionId = "068000000000001";
const savedDocumentId = "069000000000002";
const savedVersionId = "068000000000002";
const config = {
  loginUrl: "https://blocksign.my.salesforce.com", clientId: "fixture-consumer-key", clientSecret: "fixture-consumer-secret",
};

function choice(html) {
  const match = html.match(/<option value="([0-9a-f]{64})">Angebot\.pdf<\/option>/);
  assert.ok(match, "Missing Salesforce PDF");
  return match[1];
}

function queryPage(rows) {
  return Response.json({ totalSize: rows.length, done: true, records: rows });
}

async function setup(t, level = "qes") {
  const state = {
    tokens: 0, uploads: 0, saved: false, loseUpload: false, changeSource: false, denied: false, tooMany: false,
    calls: [], evidenceName: "",
  };
  const sourceRow = () => ({
    Id: sourceVersionId, ContentDocumentId: sourceDocumentId, Title: "Angebot", FileExtension: "pdf",
    ContentSize: pdf.length, VersionNumber: state.changeSource ? "2" : "1", LastModifiedDate: "2026-12-16T00:00:00.000+0000",
  });
  const send = async (target, options = {}) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    if (url.pathname === "/services/oauth2/token") {
      state.tokens++;
      assert.equal(url.origin, config.loginUrl);
      assert.equal(options.method, "POST");
      const body = new URLSearchParams(options.body);
      assert.deepEqual(Object.fromEntries(body), {
        grant_type: "client_credentials", client_id: config.clientId, client_secret: config.clientSecret,
      });
      return Response.json({
        access_token: "fixture-salesforce-token", instance_url: config.loginUrl,
        id: "https://login.salesforce.com/id/00D000000000001/005000000000001",
      });
    }
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer fixture-salesforce-token");
    if (url.hostname === "login.salesforce.com" && url.pathname.startsWith("/id/")) {
      return Response.json({ organization_id: "00D000000000001", user_id: "005000000000001" });
    }
    assert.equal(url.origin, config.loginUrl);
    if (url.pathname === `/services/data/latest/sobjects/Opportunity/${opportunityId}`) {
      if (state.denied) return Response.json([{ errorCode: "INSUFFICIENT_ACCESS", message: "Denied" }], { status: 403 });
      assert.equal(url.searchParams.get("fields"), "Id,Name,IsDeleted");
      return Response.json({ Id: opportunityId, Name: "Enterprise renewal", IsDeleted: false });
    }
    if (url.pathname === "/services/data/latest/query") {
      const soql = url.searchParams.get("q");
      assert.ok(soql);
      if (soql.includes("FROM ContentDocumentLink") && soql.includes("ContentDocument.Title")) {
        return queryPage(state.saved ? [{ ContentDocumentId: savedDocumentId }] : []);
      }
      if (soql.includes("FROM ContentDocumentLink") && soql.includes("ContentDocumentId =")) {
        return queryPage(state.saved ? [{ Id: "06A000000000001" }] : []);
      }
      if (soql.includes("FROM ContentDocumentLink")) {
        if (state.tooMany) return queryPage(Array.from({ length: 101 }, (_, index) => ({
          ContentDocumentId: "069" + String(index).padStart(12, "0"),
        })));
        return queryPage([{ ContentDocumentId: sourceDocumentId }, ...(state.saved ? [{ ContentDocumentId: savedDocumentId }] : [])]);
      }
      if (soql.includes(`WHERE Id = '${savedVersionId}'`)) {
        return queryPage(state.saved ? [{ Id: savedVersionId, ContentDocumentId: savedDocumentId }] : []);
      }
      if (soql.includes("FROM ContentVersion") && soql.includes(savedDocumentId) && !soql.includes(sourceDocumentId)) {
        return queryPage(state.saved ? [{ Id: savedVersionId, ContentDocumentId: savedDocumentId }] : []);
      }
      if (soql.includes("FROM ContentVersion") && soql.includes("IsLatest = true")) {
        return queryPage([
          sourceRow(),
          ...(state.saved ? [{
            Id: savedVersionId, ContentDocumentId: savedDocumentId, Title: state.evidenceName.slice(0, -4), FileExtension: "pdf",
            ContentSize: confirmed.length, VersionNumber: "1", LastModifiedDate: "2026-12-16T00:01:00.000+0000",
          }] : []),
        ]);
      }
      assert.fail("Unexpected Salesforce SOQL: " + soql);
    }
    if (url.pathname === `/services/data/latest/sobjects/ContentVersion/${sourceVersionId}/VersionData`) {
      return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.length) } });
    }
    if (url.pathname === `/services/data/latest/sobjects/ContentVersion/${savedVersionId}/VersionData`) {
      return new Response(confirmed, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(confirmed.length) } });
    }
    if (url.pathname === "/services/data/latest/sobjects/ContentVersion/" && options.method === "POST") {
      state.uploads++;
      const body = JSON.parse(options.body);
      assert.equal(body.FirstPublishLocationId, opportunityId);
      assert.match(body.Title, /^BlockSign (?:Signatur|Zustellnachweis) [0-9a-f]{64}$/);
      assert.equal(body.PathOnClient, body.Title + ".pdf");
      assert.deepEqual(Buffer.from(body.VersionData, "base64"), confirmed);
      state.saved = true;
      state.evidenceName = body.PathOnClient;
      if (state.loseUpload) throw new Error("Salesforce response lost");
      return Response.json({ id: savedVersionId, success: true, errors: [] }, { status: 201 });
    }
    assert.fail("Unexpected Salesforce request " + url.href);
  };
  const app = await fixture(t, { createApp, root, config, send, level });
  const open = async (user) => (await app.get(root + "?record=" + opportunityId, user)).text();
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

test("Salesforce client credentials are bound to an integration user organization", async (t) => {
  const app = await setup(t);
  assert.equal(await new Salesforce(config, app.send).verifyAccount(), "00D000000000001");
  assert.equal(app.state.tokens, 1);
  assert.equal((await app.unauthenticated()).status, 401);
});

test("Salesforce checks Opportunity assignment, PDF type and reviewed revision", async (t) => {
  const app = await setup(t);
  const html = await app.open();
  assert.match(html, /Enterprise renewal/);
  assert.match(html, /Angebot\.pdf/);
  for (const query of ["record=006000000000001&record=006000000000002", "record=001000000000001", "record=006000000000001&object=Account"]) {
    assert.equal((await app.get(root + "?" + query)).status, 422);
  }
  const session = field(html, "session");
  app.state.changeSource = true;
  assert.match((await app.preview(session, choice(html))).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.changeSource = false;
  app.state.denied = true;
  assert.equal((await app.get(root + "?record=" + opportunityId)).status, 422);
});

test("Separate Salesforce pages create one content-bound invitation", async (t) => {
  const app = await setup(t);
  const first = await app.open();
  const second = await app.open();
  await Promise.all([
    app.start(field(first, "session"), choice(first)),
    app.start(field(second, "session"), choice(second)),
  ]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("Salesforce bounds the number of Opportunity file links before reading versions", async (t) => {
  const app = await setup(t);
  app.state.tooMany = true;
  assert.equal((await app.get(root + "?record=" + opportunityId)).status, 422);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · Salesforce invitation, evidence and verified Opportunity filing", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open("bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.equal(app.state.uploads, 1);
    assert.match(await app.open(), /PDF in Salesforce abgelegt/);
  });
}

test("A lost Salesforce upload is reconciled without a duplicate ContentVersion", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.loseUpload = true;
  assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
  assert.equal(app.state.uploads, 1);
  await app.post(session, "check-archive", { job });
  assert.equal(app.state.uploads, 1);
  assert.match(await app.open(), /PDF in Salesforce abgelegt/);
});

test("Salesforce rejects unsafe tenant and token response URLs", () => {
  assert.throws(() => new Salesforce({ ...config, loginUrl: "https://example.invalid" }), /Unsafe Salesforce/);
  assert.throws(() => new Salesforce({ ...config, loginUrl: "http://blocksign.my.salesforce.com" }), /Unsafe Salesforce/);
});

test("Salesforce rejects a token response that points outside Salesforce", async () => {
  const send = async () => Response.json({
    access_token: "token", instance_url: "https://attacker.example", id: "https://login.salesforce.com/id/org/user",
  });
  await assert.rejects(new Salesforce(config, send).verifyAccount(), /Unsafe Salesforce instance URL/);
});
