import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/lexware-office/src/server.ts";
import { organization, pacedFetch, root } from "../plugins/lexware-office/src/lexware.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = { apiKey: "lexware-test-key", organizationId: "aa93e8a8-2aa3-470b-b914-caad8a255dd8" };
const id = "424f784e-1f4e-439e-8f71-19673e6d6583";
const other = "e9066f04-8cc7-4616-93f8-ac9ecc8479c8";

async function setup(t, level = "qes", type = "quotation", appFactory = createApp) {
  const resource = type === "quotation" ? "quotations" : "order-confirmations";
  const record = type + ":" + id;
  const target = root + "?record=" + encodeURIComponent(record);
  const doc = {
    id, organizationId: config.organizationId, version: 0, voucherNumber: type === "quotation" ? "AG0006" : "AB1019",
    address: { name: "Test <GmbH>" }, archived: false, voucherStatus: "open", voucherDate: "2026-03-16T12:43:03.900+01:00",
  };
  const page = { number: 0, last: true, content: [
    { ...doc, voucherType: type, totalAmount: 123.45, currency: "EUR", contactName: doc.address.name },
    { ...doc, id: other, voucherType: "purchaseinvoice", voucherNumber: "NO-ACCESS" },
  ] };
  const calls = [];
  const files = { read: () => new Response(pdf, { headers: { "Content-Type": "application/pdf" } }) };
  const send = async (target, options) => {
    const url = new URL(target);
    calls.push(url);
    assert.equal(url.origin, "https://api.lexware.io");
    assert.equal(options.headers.Authorization, "Bearer " + config.apiKey);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    if (url.pathname === "/v1/" + resource + "/" + id + "/file") {
      assert.equal(options.headers.Accept, "application/pdf");
      return files.read();
    }
    assert.equal(options.headers.Accept, "application/json");
    if (url.pathname === "/v1/profile") return Response.json({ organizationId: config.organizationId });
    if (url.pathname === "/v1/voucherlist") return Response.json(page);
    if (url.pathname === "/v1/" + resource + "/" + id) return Response.json(doc);
    assert.fail("Unexpected Lexware request");
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  return { ...app, doc, target, page, files, calls, send, resource, open: async (user) => (await app.get(target, user)).text() };
}

for (const level of ["qes", "pod"]) {
  test(level + " · a lost invitation response never causes Lexware to send twice", async (t) => {
    const loseResponse = (cfg, store, transport, send) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Invitation response lost");
      return result;
    }, send);
    const type = level === "pod" ? "orderconfirmation" : "quotation";
    const app = await setup(t, level, type, loseResponse);
    const html = await app.open();
    const session = field(html, "session");
    const file = field(html, "file");
    await app.start(session, file);
    const pending = await app.open();
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    app.doc.version++;
    app.doc.archived = true;
    if (level === "pod") {
      assert.match(pending, /Versandstatus unklar/);
      await app.start(session, file);
      assert.match(await app.open(), /Versandstatus unklar/);
    } else {
      const job = field(pending, "job");
      await app.post(session, "refresh", { job });
      app.finish();
      await app.post(session, "refresh", { job });
      assert.match(await app.open(), /PDF herunterladen/);
    }
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  });
}

test("Authenticated search filters both sales types, preserves filters and encodes special characters", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(app.calls.length, 0);
  assert.equal(await organization(config.apiKey, app.send), config.organizationId);
  const list = await (await app.get(root)).text();
  assert.match(list, /AG0006/);
  assert.match(list, /Test &lt;GmbH&gt;/);
  assert.match(list, /123,45/);
  assert.doesNotMatch(list, /NO-ACCESS|lexware-test-key/);
  assert.deepEqual(Object.fromEntries(app.calls.at(-1).searchParams), {
    voucherType: "quotation,orderconfirmation", voucherStatus: "open", archived: "false",
    page: "0", size: "20", sort: "voucherDate,DESC",
  });
  app.page.number = 1;
  app.page.last = false;
  const filtered = await (await app.get(root + "?type=quotation&number=AG%26%3C1%3E&page=2&history=1")).text();
  assert.match(filtered, /page=3/);
  assert.match(filtered, /page=1/);
  assert.match(filtered, /value="AG&amp;&lt;1&gt;"/);
  assert.deepEqual(Object.fromEntries(app.calls.at(-1).searchParams), {
    voucherType: "quotation", voucherStatus: "any", voucherNumber: "AG&amp;&lt;1&gt;",
    page: "1", size: "20", sort: "voucherDate,DESC",
  });
  const count = app.calls.length;
  for (const invalid of ["?type=invoice", "?record=quotation:../other", "?record=invoice:" + id,
    "?record=quotation:" + id + "&record=quotation:" + other, "?page=-1"]) {
    assert.equal((await app.get(root + invalid)).status, 422);
  }
  assert.equal(app.calls.length, count);
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  const type = level === "pod" || level === "fes" ? "orderconfirmation" : "quotation";
  test(type + " · " + level + " · send once, track, download evidence after closing, never post to Lexware", async (t) => {
    const app = await setup(t, level, type);
    const html = await app.open();
    assert.ok(html.includes("https://app.lexware.de/permalink/" + app.resource + "/view/" + id));
    assert.match(html, /Test &lt;GmbH&gt;/);
    const session = field(html, "session");
    const file = field(html, "file");
    assert.equal((await app.start(session, file, "bob")).status, 403);
    assert.equal((await app.start(session, file, "alice", "https://other.example")).status, 403);
    await Promise.all([app.start(session, file), app.start(session, file)]);
    await app.start(session, file);
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.equal(app.calls.filter((u) => u.pathname.endsWith("/file")).length, 1);
    const pending = await app.open();
    assert.match(pending, /Wartet auf Bestätigung/);
    const job = field(pending, "job");
    assert.equal((await app.post(session, "pdf", { job })).headers.get("location").endsWith("error=1"), true);
    assert.doesNotMatch(await app.open("bob"), /customer@example.org/);
    app.doc.archived = true;
    app.doc.version++;
    if (type === "quotation") app.doc.voucherStatus = "accepted";
    app.finish();
    assert.equal((await app.post(session, "refresh", { job })).status, 303);
    const result = await app.open();
    assert.match(result, /PDF herunterladen/);
    assert.doesNotMatch(result, /In Lexware Office ablegen|BlockSign-Einladung senden/);
    const download = await app.post(field(result, "session"), "pdf", { job });
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), confirmed);
    const audit = await app.post(session, "audit", { job });
    if (level === "pod") {
      assert.equal(audit.status, 303);
      assert.doesNotMatch(result, /Audit-Trail herunterladen/);
    } else {
      assert.equal(audit.status, 200);
      assert.deepEqual((await audit.json()).signatures, []);
    }
    assert.match((await app.post(session, "archive", { job })).headers.get("location"), /error=1/);
    assert.ok(app.calls.every((url) => url.pathname.startsWith("/v1/" + app.resource + "/" + id)));
  });
}

test("Reject foreign, stale, closed, archived and substituted records before uploading", async (t) => {
  const app = await setup(t);
  const initial = await app.open();
  const session = field(initial, "session");
  const file = field(initial, "file");
  const original = { ...app.doc };
  for (const change of [{ id: other }, { organizationId: other }, { version: 2 },
    { voucherStatus: "draft" }, { voucherStatus: "accepted" }, { voucherStatus: "rejected" }, { archived: true }]) {
    Object.assign(app.doc, original, change);
    const response = await app.start(session, file);
    assert.ok(response.status === 422 || response.headers.get("location")?.endsWith("error=1"));
    if (change.voucherStatus || change.archived) assert.doesNotMatch(await app.open(), /BlockSign-Einladung senden/);
  }
  Object.assign(app.doc, original);
  await app.start(session, file.replace(id, other));
  assert.equal(app.calls.some((url) => url.pathname.endsWith("/file")), false);
  const valid = app.files.read;
  app.files.read = () => { app.doc.version++; return valid(); };
  await app.start(session, file);
  assert.equal(app.calls.some((url) => url.pathname.endsWith("/file")), true);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

test("Incomplete, oversized and redirected downloads never reach BlockSign", async (t) => {
  const app = await setup(t);
  const html = await app.open();
  const headers = { "Content-Type": "application/pdf" };
  for (const response of [
    new Response("%PDF-invalid", { headers }), new Response(pdf, { headers: { ...headers, "Content-Length": "10485761" } }),
    new Response(pdf, { status: 206, headers }), new Response(pdf, { headers: { "Content-Type": "text/html" } }),
    Response.redirect("https://example.org/file"), new Response(null, { status: 409 }),
  ]) {
    app.files.read = () => response;
    const result = await app.start(field(html, "session"), field(html, "file"));
    assert.match(result.headers.get("location"), /error=1/);
  }
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

test("Lexware requests share the rate limit and back off once on 429", async () => {
  const calls = [];
  const send = pacedFetch(async () => {
    calls.push(Date.now());
    return new Response(null, { status: calls.length === 2 ? 429 : 200, headers: { "Retry-After": "1" } });
  });
  const responses = await Promise.all([send("a"), send("b")]);
  assert.ok(responses.every((response) => response.ok));
  assert.equal(calls.length, 3);
  assert.ok(calls[1] - calls[0] >= 500);
  assert.ok(calls[2] - calls[1] >= 950);
});
