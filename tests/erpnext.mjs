import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/erpnext/src/server.ts";
import { ErpNext } from "../plugins/erpnext/src/erpnext.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = {
  baseUrl: "https://erp.example.org", apiKey: "integration-key", apiSecret: "integration-secret", printFormat: "Standard",
};
const root = "/erpnext";
const quotation = root + "?record=quotation%3AQTN-0001";
const order = root + "?record=sales-order%3ASO-0002";
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing ERPNext PDF selection");
  return match[1];
}

function document(type) {
  return {
    doctype: type === "quotation" ? "Quotation" : "Sales Order", name: type === "quotation" ? "QTN-0001" : "SO-0002",
    docstatus: 1, modified: "2026-12-14 20:10:11.123456", status: "Open", transaction_date: "2026-12-14",
    party_name: "Muster <GmbH>", customer_name: "Muster <GmbH>", contact_email: input.email,
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    quotation: document("quotation"), order: document("sales-order"), calls: [], writes: [], uploaded: undefined,
    print: pdf, verified: confirmed, lost: false, deny: false, uploadRateLimits: 0,
  };
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push({ url, options });
    assert.equal(url.origin, "https://erp.example.org");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.get("Authorization"), "token integration-key:integration-secret");
    if (state.deny) return Response.json({ exc_type: "PermissionError" }, { status: 403 });
    if (url.pathname === "/api/method/frappe.auth.get_logged_user") return Response.json({ message: "blocksign@example.org" });
    if (url.pathname === "/api/method/frappe.utils.print_format.download_pdf") {
      assert.equal(options.method, undefined);
      assert.equal(options.headers.get("Accept"), "application/pdf");
      assert.equal(url.searchParams.get("format"), "Standard");
      return new Response(state.print, { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.pathname === "/api/method/upload_file") {
      assert.equal(options.method, "POST");
      if (state.uploadRateLimits > 0) {
        state.uploadRateLimits--;
        return new Response(null, { status: 429, headers: { "Retry-After": "0" } });
      }
      const body = options.body;
      const file = body.get("file");
      state.writes.push({ body, content: Buffer.from(await file.arrayBuffer()) });
      state.uploaded = {
        name: "FILE-900", file_name: file.name, file_url: "/private/files/" + file.name,
        is_private: 1, attached_to_doctype: body.get("doctype"), attached_to_name: body.get("docname"),
      };
      if (state.lost) throw new Error("Response lost after ERPNext stored the file");
      return Response.json({ message: state.uploaded });
    }
    if (url.pathname === "/api/resource/File") return Response.json({ data: state.uploaded ? [state.uploaded] : [] });
    if (url.pathname.startsWith("/private/files/")) return new Response(state.verified, { headers: { "Content-Type": "application/pdf" } });
    if (url.pathname === "/api/resource/Quotation" || url.pathname === "/api/resource/Sales%20Order") {
      const doc = url.pathname.endsWith("Quotation") ? state.quotation : state.order;
      return Response.json({ data: [doc, { ...doc, name: doc.name + "-NEXT" }] });
    }
    if (url.pathname === "/api/resource/Quotation/QTN-0001") return Response.json({ data: state.quotation });
    if (url.pathname === "/api/resource/Sales%20Order/SO-0002") return Response.json({ data: state.order });
    assert.fail("Unexpected ERPNext path " + url.pathname);
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const start = (session, file, user) => app.post(session, "start", { ...input, level, file, intent: "send" }, user);
  const open = async (path = quotation, user) => (await app.get(path, user)).text();
  const complete = async (path = quotation) => {
    const html = await open(path);
    const session = field(html, "session");
    const file = choice(html);
    await Promise.all([start(session, file), start(session, file)]);
    const pending = await open(path);
    assert.match(pending, /Wartet auf Bestätigung/);
    const job = field(pending, "job");
    app.finish();
    await app.post(session, "refresh", { job });
    assert.match(await open(path), /PDF herunterladen/);
    return { session, job };
  };
  return { ...app, state, send, start, open, complete };
}

test("Frappe authentication, role-scoped lookup and operator sessions", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(app.state.calls.length, 0);
  assert.equal(await new ErpNext(config, app.send).verifyUser(), "blocksign@example.org");
  let limited = 0;
  assert.equal(await new ErpNext(config, async () => ++limited === 1
    ? new Response(null, { status: 429, headers: { "Retry-After": "0" } })
    : Response.json({ message: "blocksign@example.org" })).verifyUser(), "blocksign@example.org");
  assert.equal(limited, 2);
  await assert.rejects(new ErpNext(config, async () => Response.json({ message: "Guest" })).verifyUser());
  assert.throws(() => new ErpNext({ ...config, baseUrl: "http://remote.example.org" }));
  const home = await app.open(root);
  const session = field(home, "session");
  assert.doesNotMatch(home, /integration-secret|integration-key/);
  assert.equal((await app.post(session, "lookup", { type: "quotation", query: "Muster & Co" }, "bob")).status, 403);
  assert.equal((await app.post(session, "lookup", { type: "quotation" }, "alice", "https://evil.example")).status, 403);
  const results = await (await app.post(session, "lookup", { type: "quotation", query: "Muster & Co" })).text();
  assert.match(results, /QTN-0001/);
  assert.match(results, /Muster &lt;GmbH&gt;/);
  const call = app.state.calls.at(-1).url;
  assert.deepEqual(JSON.parse(call.searchParams.get("filters")), [["Quotation", "docstatus", "=", 1]]);
  assert.equal(JSON.parse(call.searchParams.get("or_filters"))[0][3], "%Muster & Co%");
  assert.equal(app.state.writes.length, 0);
});

test("Preview pins the generated ERPNext PDF and rejects a changed print", async (t) => {
  const app = await setup(t);
  const html = await app.open();
  assert.match(html, /Muster &lt;GmbH&gt;/);
  assert.match(html, /value="customer@example.org"/);
  const session = field(html, "session");
  const file = choice(html);
  const preview = await app.post(session, "start", { file, intent: "preview" });
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
  app.state.print = confirmed;
  assert.match((await app.start(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.print = pdf;
  await app.start(session, file);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  test(level + " · invitation, evidence and verified private ERPNext attachment", async (t) => {
    const app = await setup(t, level);
    if (level === "qes") app.state.uploadRateLimits = 1;
    const path = level === "aes" || level === "fes" ? quotation : order;
    const { session, job } = await app.complete(path);
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(path, "bob"), /PDF herunterladen/);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    assert.equal((await app.post(session, "audit", { job })).status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    assert.match(await app.open(path), /PDF in ERPNext abgelegt/);
    assert.equal(app.state.writes.length, 1);
    const write = app.state.writes[0];
    assert.equal(write.body.get("is_private"), "1");
    assert.equal(write.body.get("folder"), "Home/Attachments");
    assert.equal(write.body.get("doctype"), path === quotation ? "Quotation" : "Sales Order");
    assert.equal(write.body.get("docname"), path === quotation ? "QTN-0001" : "SO-0002");
    assert.equal(write.body.get("file").type, "application/pdf");
    assert.deepEqual(write.content, confirmed);
  });
}

for (const level of ["qes", "pod"]) {
  test(level + " · a lost invitation response cannot cause a repeated send", async (t) => {
    const loseResponse = (cfg, store, transport, erp) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Send response lost");
      return result;
    }, erp);
    const app = await setup(t, level, loseResponse);
    const html = await app.open();
    const session = field(html, "session");
    const file = choice(html);
    await app.start(session, file);
    const pending = await app.open();
    await app.start(session, file);
    if (level === "pod") assert.match(await app.open(), /Versandstatus unklar/);
    else {
      const job = field(pending, "job");
      await app.post(session, "refresh", { job });
      assert.match(await app.open(), /Versand unklar/);
      app.finish();
      await app.post(session, "refresh", { job });
      assert.match(await app.open(), /Unterschrift bestätigt/);
    }
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  });
}

test("A lost upload response is reconciled without a second attachment", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete();
  app.state.lost = true;
  app.state.verified = pdf;
  await app.post(session, "archive", { job });
  assert.equal(app.state.writes.length, 1);
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /Ablage prüfen/);
  app.state.verified = confirmed;
  app.state.uploaded.is_private = 0;
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /Ablage prüfen/);
  app.state.uploaded.is_private = 1;
  app.state.uploaded.attached_to_name = "QTN-WRONG";
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /Ablage prüfen/);
  app.state.uploaded.attached_to_name = "QTN-0001";
  await app.post(session, "check-archive", { job });
  assert.match(await app.open(), /PDF in ERPNext abgelegt/);
  assert.equal(app.state.writes.length, 1);
});

test("Reject drafts, changed records, invalid IDs, bad PDFs and denied permissions", async (t) => {
  const app = await setup(t);
  for (const suffix of ["?record=quotation%3AQTN-1&record=quotation%3AQTN-2", "?record=invoice%3AINV-1", "?record=quotation%3A..%3Asecret"]) {
    assert.equal((await app.get(root + suffix)).status, 422);
  }
  let html = await app.open();
  let session = field(html, "session");
  const selected = choice(html);
  app.state.quotation.modified = "2026-12-14 20:11:12.123456";
  assert.match((await app.start(session, selected)).headers.get("location"), /error=1/);
  app.state.quotation.docstatus = 0;
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.quotation.docstatus = 1;
  app.state.quotation.status = "Cancelled";
  assert.doesNotMatch(await app.open(), /<option value=/);
  app.state.quotation.status = "Open";
  html = await app.open();
  session = field(html, "session");
  app.state.print = Buffer.from("not a pdf");
  assert.match((await app.start(session, choice(html))).headers.get("location"), /error=1/);
  app.state.print = pdf;
  app.state.deny = true;
  assert.equal((await app.get(quotation)).status, 422);
  assert.equal(app.state.writes.length, 0);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});
