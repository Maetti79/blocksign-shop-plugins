import assert from "node:assert/strict";
import { test } from "node:test";
import { HubSpot } from "../plugins/hubspot/src/hubspot.ts";
import { createApp } from "../plugins/hubspot/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const root = "/hubspot";
const config = { accessToken: "fixture-service-key", portalId: "123456" };

function jsonResponse(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers });
}

function hubspotFixture({ invalidDownload = false } = {}) {
  let uploaded;
  let createdNote;
  let sourceReads = 0;
  let writes = 0;
  const sourceNote = {
    id: "400", archived: false,
    properties: { hs_attachment_ids: "500;501", hs_note_body: "Proposal documents" },
  };
  const send = async (target, options = {}) => {
    const url = new URL(target);
    assert.equal(url.origin, "https://api.hubapi.com");
    const headers = new Headers(options.headers);
    assert.equal(headers.get("authorization"), "Bearer " + config.accessToken);
    if (url.pathname === "/account-info/2026-09/details") return jsonResponse({ portalId: 123456, accountType: "STANDARD" });
    if (url.pathname === "/crm/objects/2026-09/deals/123") {
      assert.equal(url.searchParams.get("properties"), "dealname");
      assert.equal(url.searchParams.get("associations"), "contacts,notes");
      return jsonResponse({
        id: "123", archived: false, properties: { dealname: "<Enterprise contract>" },
        associations: {
          contacts: { results: [{ id: "300", type: "deal_to_contact" }] },
          notes: { results: [{ id: "400", type: "deal_to_note" }, ...(createdNote ? [{ id: "800" }] : [])] },
        },
      });
    }
    if (url.pathname === "/crm/objects/2026-09/contacts/300") {
      return jsonResponse({ id: "300", archived: false, properties: { email: "customer@example.org" } });
    }
    if (url.pathname === "/crm/objects/2026-09/notes/batch/read") {
      assert.equal(options.method, "POST");
      const request = JSON.parse(options.body);
      assert.deepEqual(request.properties, ["hs_attachment_ids", "hs_note_body"]);
      const results = [sourceNote];
      if (createdNote && request.inputs.some(({ id }) => id === "800")) results.push(createdNote);
      return jsonResponse({ results });
    }
    if (url.pathname === "/files/2026-09/files/500") {
      return jsonResponse({ id: "500", name: "Proposal", extension: "pdf", size: pdf.length, access: "PRIVATE", archived: false });
    }
    if (url.pathname === "/files/2026-09/files/501") {
      return jsonResponse({ id: "501", name: "notes", extension: "txt", size: 12, access: "PRIVATE", archived: false });
    }
    if (url.pathname === "/files/2026-09/files/700") {
      return jsonResponse({ id: "700", name: uploaded.name.replace(/\.pdf$/i, ""), extension: "pdf", size: uploaded.size, access: "PRIVATE", archived: false });
    }
    if (url.pathname === "/v3/files/500/download") {
      sourceReads++;
      return new Response(invalidDownload ? "not a PDF" : pdf, { headers: { "Content-Type": invalidDownload ? "text/plain" : "application/pdf" } });
    }
    if (url.pathname === "/v3/files/700/download") {
      sourceReads++;
      return new Response(confirmed, { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.pathname === "/files/2026-09/files" && options.method === "POST") {
      writes++;
      const body = options.body;
      assert.equal(body.get("folderPath"), "/BlockSign/Deals/123");
      assert.deepEqual(JSON.parse(body.get("options")), { access: "PRIVATE" });
      uploaded = body.get("file");
      assert.equal(uploaded.type, "application/pdf");
      assert.deepEqual(Buffer.from(await uploaded.arrayBuffer()), confirmed);
      return jsonResponse({ id: "700", name: uploaded.name.replace(/\.pdf$/i, ""), extension: "pdf", size: uploaded.size, access: "PRIVATE", archived: false }, 201);
    }
    if (url.pathname === "/crm/objects/2026-09/notes" && options.method === "POST") {
      const request = JSON.parse(options.body);
      assert.equal(request.properties.hs_attachment_ids, "700");
      assert.match(request.properties.hs_note_body, /^BlockSign confirmed evidence\nSHA-256: [0-9a-f]{64}\nFile: BlockSign /);
      assert.deepEqual(request.associations, [{ to: { id: "123" }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 214 }] }]);
      createdNote = { id: "800", archived: false, properties: request.properties };
      return jsonResponse({ id: "800", archived: false, properties: request.properties }, 201);
    }
    if (url.pathname === "/crm/objects/2026-09/notes/800") {
      return jsonResponse({
        ...createdNote,
        associations: { deals: { results: [{ id: "123", type: "note_to_deal" }] } },
      });
    }
    assert.fail("Unexpected HubSpot request " + url.pathname + url.search);
  };
  return { send, counts: () => ({ sourceReads, writes }) };
}

test("HubSpot binds its service key to the configured portal", async () => {
  const crm = hubspotFixture();
  assert.equal(await new HubSpot(config, crm.send).verifyAccount(), config.portalId);
  await assert.rejects(new HubSpot({ ...config, portalId: "654321" }, crm.send).verifyAccount(), /Unexpected HubSpot account/);
});

test("HubSpot retries one safe read after a bounded Retry-After response", async () => {
  let calls = 0;
  const send = async (target, options) => {
    calls++;
    assert.equal(new URL(target).pathname, "/account-info/2026-09/details");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer " + config.accessToken);
    if (calls === 1) return new Response(null, { status: 429, headers: { "Retry-After": "0" } });
    return jsonResponse({ portalId: 123456 });
  };
  assert.equal(await new HubSpot(config, send).verifyAccount(), config.portalId);
  assert.equal(calls, 2);
});

test("HubSpot bounds the attachments inspected for one deal", async () => {
  const fileIds = Array.from({ length: 101 }, (_, index) => String(1000 + index));
  const send = async (target, options = {}) => {
    const url = new URL(target);
    if (url.pathname === "/crm/objects/2026-09/deals/123") {
      return jsonResponse({
        id: "123", archived: false, properties: { dealname: "Large deal" },
        associations: { contacts: { results: [] }, notes: { results: [{ id: "400" }] } },
      });
    }
    if (url.pathname === "/crm/objects/2026-09/notes/batch/read") {
      assert.equal(options.method, "POST");
      return jsonResponse({ results: [{
        id: "400", archived: false,
        properties: { hs_attachment_ids: fileIds.join(";"), hs_note_body: "Many files" },
      }] });
    }
    assert.fail("Unexpected HubSpot request " + url.pathname);
  };
  await assert.rejects(new HubSpot(config, send).files("123", 1), /Too many HubSpot file attachments/);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · HubSpot invitation, evidence and verified private write-back", async (t) => {
    const crm = hubspotFixture();
    const app = await fixture(t, { createApp, root, config, send: crm.send, level });
    const page = await (await app.get(root + "?record=123")).text();
    assert.match(page, /&lt;Enterprise contract&gt;/);
    assert.match(page, /Proposal\.pdf/);
    assert.doesNotMatch(page, /notes\.txt/);
    assert.match(page, /value="customer@example\.org"/);
    const session = field(page, "session");
    assert.equal((await app.start(session, "999:500")).headers.get("location").endsWith("error=1"), true);
    const preview = await app.post(session, "start", { file: "400:500", intent: "preview" });
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
    assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
    const send = () => app.post(session, "start", {
      file: "400:500", intent: "send", email: "customer@example.org", level, page: 2, x: 40, y: 55,
    });
    await Promise.all([send(), send()]);
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    const pending = await (await app.get(root + "?record=123")).text();
    const pendingSession = field(pending, "session");
    const job = field(pending, "job");
    app.finish();
    await app.post(pendingSession, "refresh", { job });
    assert.deepEqual(Buffer.from(await (await app.post(pendingSession, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(pendingSession, "audit", { job })).status, level === "pod" ? 303 : 200);
    const archived = await app.post(pendingSession, "archive", { job });
    assert.equal(archived.headers.get("location").includes("error"), false);
    assert.match(await (await app.get(root + "?record=123")).text(), /PDF in HubSpot abgelegt/);
    assert.equal(crm.counts().writes, 1);
  });
}

test("Separate HubSpot pages create one content-bound invitation", async (t) => {
  const crm = hubspotFixture();
  const app = await fixture(t, { createApp, root, config, send: crm.send, level: "qes" });
  const first = await (await app.get(root + "?record=123")).text();
  const second = await (await app.get(root + "?record=123")).text();
  const send = (session) => app.post(session, "start", {
    file: "400:500", intent: "send", email: "customer@example.org", level: "qes", page: 2, x: 40, y: 55,
  });
  await Promise.all([send(field(first, "session")), send(field(second, "session"))]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

test("HubSpot rejects ambiguous records, unassigned files and non-PDF downloads", async (t) => {
  const crm = hubspotFixture({ invalidDownload: true });
  const app = await fixture(t, { createApp, root, config, send: crm.send, level: "fes" });
  for (const query of ["record=123&record=124", "record=123&objectType=deal", "record=abc"]) {
    assert.equal((await app.get(root + "?" + query)).status, 422);
  }
  const page = await (await app.get(root + "?record=123")).text();
  const session = field(page, "session");
  assert.equal((await app.post(session, "start", { file: "400:500", intent: "preview" })).headers.get("location").endsWith("error=1"), true);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  assert.equal(crm.counts().sourceReads, 1);
});

test("HubSpot status refresh does not repeat an invitation after a lost send response", async (t) => {
  const crm = hubspotFixture();
  const loseResponse = (cfg, store, transport, send) => createApp(cfg, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Send response lost");
    return result;
  }, send);
  const app = await fixture(t, { createApp: loseResponse, root, config, send: crm.send, level: "qes" });
  const page = await (await app.get(root + "?record=123")).text();
  const session = field(page, "session");
  const send = () => app.post(session, "start", {
    file: "400:500", intent: "send", email: "customer@example.org", level: "qes", page: 2, x: 40, y: 55,
  });
  await send();
  const pending = await (await app.get(root + "?record=123")).text();
  assert.match(pending, /Versand unklar/);
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  await send();
  await app.post(pendingSession, "refresh", { job });
  app.finish();
  await app.post(pendingSession, "refresh", { job });
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  assert.match(await (await app.get(root + "?record=123")).text(), /Unterschrift bestätigt/);
});
