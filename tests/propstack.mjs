import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../packages/typescript/src/crm-store.ts";
import { ArchiveRejected, Propstack, readScope } from "../plugins/propstack/src/propstack.ts";
import { CrmWorkflow } from "../packages/typescript/src/crm-workflow.ts";
import { sha256 } from "../packages/typescript/src/blocksign.ts";
import { createApp } from "../plugins/propstack/src/server.ts";

const config = {
  origin: "https://esign.example.org", apiKey: "propstack-api-secret", proxySecret: "private-proxy-secret",
  downloadHosts: ["files.propstack.example", "cdn.propstack.example"],
};
const pdf = Buffer.from("%PDF-1.6\n%%EOF\n");
const wrongPdf = Buffer.from("%PDF-1.7\n%%EOF\n");
const documentId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const signerId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";
const email = "customer@example.org";
const records = { client: 44, property: 88, project: 23 };

function hidden(html, name) {
  const match = html.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]+)">`));
  assert.ok(match, "Missing " + name);
  return match[1];
}

test("Propstack sends signatures and delivery proof, restricts document access and confirms private filing", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-propstack-"));
  const store = new Store(directory, randomBytes(32), config.origin, "propstack.sqlite");
  const calls = [];
  const archived = new Map();
  let unreadable = false;
  let externalRedirect = true;
  let failArchive = false;
  let rejectArchive = false;
  let updated = "v1";
  let alteredArchivePdf = false;
  let archivingCount = 0;
  let signed = false;
  let signingUploads = 0;
  let deliveryInvites = 0;
  const propstackFetch = async (target, options) => {
    const url = new URL(target);
    calls.push(url.href);
    if (url.hostname === "files.propstack.example") {
      assert.equal(options.headers, undefined, "Download hosts must never receive the Propstack key");
      assert.equal(options.redirect, "manual");
      if (url.pathname === "/source.pdf") {
        return new Response(null, { status: 302, headers: {
          Location: externalRedirect ? "https://unexpected.example/file.pdf" : "https://cdn.propstack.example/file.pdf",
        } });
      }
      assert.equal(url.pathname, "/archived.pdf");
      return new Response(alteredArchivePdf ? wrongPdf : pdf);
    }
    if (url.hostname === "cdn.propstack.example") {
      assert.equal(options.headers, undefined);
      return new Response(pdf);
    }
    assert.equal(url.origin, "https://api.propstack.de");
    assert.equal(options.headers["X-API-KEY"], config.apiKey);
    assert.equal(options.redirect, "error");
    if (url.pathname !== "/v1/documents") {
      assert.ok([
        "/v1/contacts/44", "/v1/units/88?new=1", "/v1/projects/23",
      ].includes(url.pathname + url.search));
      const id = Number(url.pathname.split("/").at(-1));
      return unreadable ? new Response("", { status: 403 }) : Response.json({ id, email: "team+office@example.org", title: { value: "<Atelier>" } });
    }
    if (options.method === "POST") {
      if (rejectArchive) return new Response(null, { status: 403 });
      archivingCount++;
      const { document } = JSON.parse(options.body);
      const destination = ["client_id", "property_id", "project_id"].filter((field) => Object.hasOwn(document, field));
      assert.equal(destination.length, 1);
      const type = destination[0].slice(0, -3);
      assert.equal(document[destination[0]], records[type]);
      assert.equal(document.is_private, true);
      assert.equal(document.on_landing_page, false);
      assert.equal(document.is_exposee, false);
      assert.equal(document.is_floorplan, false);
      assert.match(document.title, /^BlockSign (Signatur|Zustellnachweis) [0-9a-f-]+\.pdf$/);
      assert.equal(document.doc, "data:application/pdf;base64," + pdf.toString("base64"));
      assert.deepEqual(document.tags, ["BlockSign"]);
      archived.set(type, { ...document, id: 100, url: "https://files.propstack.example/archived.pdf" });
      if (failArchive) throw new Error("Uncertain archive response");
      return new Response(null, { status: 201 });
    }
    const filters = Object.keys(records).filter((type) => url.searchParams.has(type));
    assert.equal(filters.length, 1);
    const type = filters[0];
    assert.equal(Number(url.searchParams.get(type)), records[type]);
    assert.equal(url.searchParams.get("per"), "50");
    const page = Number(url.searchParams.get("page"));
    if (url.searchParams.get("tag") === "BlockSign") {
      const file = archived.get(type);
      return Response.json({ documents: file ? [file] : [], meta: { total_count: file ? 1 : 0 } });
    }
    const file = { id: type === "client" ? 9 : 11, title: "<Auftrag>.pdf", updated_at: updated, url: "https://files.propstack.example/source.pdf?token=short" };
    return Response.json({
      documents: type !== "client" || page === 2 ? [file] : [],
      meta: { total_count: type === "client" ? 51 : 1 },
    });
  };

  const blocksign = async (_method, path, _type, body) => {
    if (path === "/api/v1/documents") {
      signingUploads++;
      return { document_id: documentId };
    }
    if (path === "/api/v1/signature-requests") {
      assert.deepEqual(JSON.parse(body), {
        document_id: documentId, signer_email: email, signature_level: "fes", page: 2, x: 40, y: 55,
      });
      return { request_id: signerId };
    }
    if (path.endsWith("/send")) return { sent_at: new Date().toISOString() };
    if (path.endsWith(signerId)) {
      return { request_id: signerId, document_id: documentId, completed: signed, signers: [{ email, signed_at: "2026-11-30" }] };
    }
    if (path === "/api/upload-document") return { uuid: documentId };
    if (path === "/api/invite-for-sign") {
      deliveryInvites++;
      assert.deepEqual(JSON.parse(body), { uuid: documentId, email, type: "pod", signature_level: "aes" });
      return { uuid: documentId, email, success: "invitation email sent" };
    }
    if (path.startsWith("/api/documents/signed_status?")) {
      assert.equal(new URLSearchParams(path.split("?")[1]).get("email"), email);
      return { success: "Document is signed" };
    }
    if (path.endsWith("/document") || path.startsWith("/api/download-document?")) return pdf;
    if (path.endsWith("/audit-trail")) return { request_id: signerId, signatures: [] };
    assert.fail("Unexpected BlockSign call: " + path);
  };
  const app = createApp(config, store, blocksign, propstackFetch);
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + app.address().port;
  const auth = (user = "alice") => ({
    "X-BlockSign-Operator": user, "X-BlockSign-Proxy-Key": config.proxySecret,
  });
  const get = (path, user) => fetch(base + path, { headers: auth(user) });
  const post = (session, action, fields = {}, user, origin = config.origin) => fetch(base + "/propstack/action", {
    method: "POST", redirect: "manual", headers: { ...auth(user), Origin: origin },
    body: new URLSearchParams({ session, action, ...fields }),
  });
  const casePath = (type) => "/propstack?case=" + type + "&record=" + records[type];
  assert.equal((await fetch(base + "/propstack", { headers: { "X-BlockSign-Operator": "alice" } })).status, 401);
  assert.equal(calls.length, 0);
  assert.match(await (await get("/propstack")).text(), /Datensatz öffnen/);

  const firstPage = await (await get(casePath("client"))).text();
  assert.match(firstPage, /Weitere Dateien/);
  const contactPath = casePath("client") + "&files=2";
  const contact = await (await get(contactPath)).text();
  assert.match(contact, /&lt;Auftrag&gt;\.pdf/);
  assert.match(contact, /&lt;Atelier&gt;/);
  assert.ok(contact.includes('value="team+office@example.org"'));
  assert.ok(contact.includes("ID 9 · &lt;Auftrag&gt;"));
  assert.doesNotMatch(contact, /files\.propstack\.example|token=short|propstack-api-secret/);
  const form = hidden(contact, "session");
  assert.equal((await post(form, "start", {}, "bob")).status, 403);
  assert.equal((await post(form, "start", {}, "alice", "https://other.example")).status, 403);

  const start = { level: "fes", email, file: "9", page: "2", x: "40", y: "55" };
  const result = async (data) => (await post(form, "start", data)).headers.get("location");
  assert.match(await result({ ...start, file: "11" }), /error=changed/);
  assert.match(await result({ ...start, email: "invalid" }), /error=invalid/);
  updated = "v2";
  const changed = await result(start);
  assert.match(changed, /error=changed/);
  assert.match(await (await get(changed)).text(), /Dateiauswahl hat sich geändert/);
  assert.equal(calls.some((url) => url.includes("source.pdf")), false);
  updated = "v1";
  assert.match(await result(start), /error=host/);
  assert.equal(calls.some((url) => url.includes("unexpected.example")), false);
  assert.equal(signingUploads, 0);
  externalRedirect = false;
  const started = await Promise.all([post(form, "start", start), post(form, "start", start)]);
  assert.ok(started.every((response) => response.status === 303));
  assert.equal(signingUploads, 1);
  assert.equal(calls.filter((url) => url.includes("cdn.propstack.example")).length, 1);
  const waiting = await (await get(contactPath)).text();
  assert.match(waiting, /Wartet auf Bestätigung/);
  const job = hidden(waiting, "job");
  const colleagueForm = hidden(await (await get(contactPath, "bob")).text(), "session");
  assert.equal((await post(colleagueForm, "refresh", { job }, "bob")).status, 404);
  unreadable = true;
  assert.equal((await post(form, "refresh", { job })).status, 422);
  unreadable = false;
  signed = true;
  await post(form, "refresh", { job }, "alice", "null");
  assert.match(await (await get(contactPath)).text(), /Unterschrift bestätigt/);
  const audit = await post(form, "audit", { job });
  assert.equal((await audit.json()).request_id, signerId);
  rejectArchive = true;
  const rejected = (await post(form, "archive", { job })).headers.get("location");
  assert.match(rejected, /error=permission/);
  const retry = await (await get(rejected)).text();
  assert.match(retry, /Schreibrechte/);
  assert.match(retry, /Privat in Propstack ablegen/);
  assert.doesNotMatch(retry, /Ablage prüfen/);
  rejectArchive = false;
  await post(form, "archive", { job });
  assert.match(await (await get(contactPath)).text(), /PDF privat in Propstack abgelegt/);

  for (const type of ["property", "project"]) {
    const record = await get(casePath(type));
    assert.match(record.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    const markup = await record.text();
    assert.doesNotMatch(markup, /team\+office/);
    const view = hidden(markup, "session");
    assert.equal((await post(view, "pdf", { job })).status, 404);
    await post(view, "start", { level: "pod", email, file: "11" });
    const delivery = await (await get(casePath(type))).text();
    assert.match(delivery, /Zustellung bestätigt/);
    const deliveryJob = hidden(delivery, "job");
    const downloaded = await post(view, "pdf", { job: deliveryJob });
    assert.match(downloaded.headers.get("content-disposition"), /\.delivery\.pdf/);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf);

    failArchive = type === "project";
    await post(view, "archive", { job: deliveryJob });
    if (failArchive) {
      assert.match(await (await get(casePath(type))).text(), /Ablage prüfen/);
      archived.get(type).is_floorplan = true;
      await post(view, "archive", { job: deliveryJob });
      assert.match(await (await get(casePath(type))).text(), /Ablage noch nicht bestätigt/);
      archived.get(type).is_floorplan = false;
      alteredArchivePdf = true;
      await post(view, "check-archive", { job: deliveryJob });
      assert.match(await (await get(casePath(type))).text(), /Ablage noch nicht bestätigt/);
      alteredArchivePdf = false;
      await post(view, "check-archive", { job: deliveryJob });
    }
    assert.match(await (await get(casePath(type))).text(), /PDF privat in Propstack abgelegt/);
    await post(view, "archive", { job: deliveryJob });
  }
  assert.equal(deliveryInvites, 2);
  assert.equal(archivingCount, 3);
});

const scope = { module: "client", recordId: records.client };

test("Only matching documents are offered and rotating URLs do not invalidate the selection", async () => {
  const file = { id: 5, name: "test.PDF", title: "Test", updated_at: "2026-01-01", client_id: 44 };
  let round = 0;
  const crm = new Propstack(config.apiKey, config.downloadHosts, async (target) => {
    const url = new URL(target);
    if (url.hostname === "files.propstack.example") {
      assert.equal(url.search, "?signature=2");
      return new Response(pdf);
    }
    const link = "https://files.propstack.example/a.pdf?signature=" + ++round;
    return Response.json({ documents: [
      { ...file, url: link }, { ...file, id: 6, url: link, client_id: 45 },
      { ...file, id: 7, url: link, project_id: 33 }, { ...file, id: 8, name: "memo.txt", url: link },
    ], meta: { total_count: "51" } });
  });
  const { files, hasNext } = await crm.files(scope, 1);
  assert.equal(hasNext, true);
  assert.deepEqual(files.map((file) => file.id), [5]);
  assert.deepEqual((await crm.source(scope, 5, 1, files[0].revision)).pdf, pdf);
  assert.equal(readScope(new URLSearchParams("case=client&record=44&record=45")), undefined);
  assert.equal(readScope(new URLSearchParams("case=client&case=project&record=44")), undefined);
});

test("Incomplete and oversized PDFs cannot start an invitation", async () => {
  for (const [body, code] of [[Buffer.from("%PDF-1.6"), "pdf"], [Buffer.alloc(10 * 1024 * 1024 + 1), "size"]]) {
    const crm = new Propstack(config.apiKey, config.downloadHosts, async (target) =>
      new URL(target).hostname === "files.propstack.example" ? new Response(body) : Response.json({
        documents: [{ id: 1, name: "a.pdf", url: "https://files.propstack.example/a.pdf" }],
      }));
    const { files } = await crm.files(scope, 1);
    await assert.rejects(crm.source(scope, 1, 1, files[0].revision), { code });
  }
});

test("Archive failures distinguish definite rejections from uncertain writes", async () => {
  for (const status of [400, 401, 403, 404, 413, 415, 422, 429, 408, 409, 500, 503]) {
    const crm = new Propstack(config.apiKey, config.downloadHosts, async () => new Response(null, { status }));
    const explicit = ![408, 409, 500, 503].includes(status);
    await assert.rejects(crm.archive(scope, "confirmed.pdf", pdf), (e) =>
      (e instanceof ArchiveRejected) === explicit && ["permission", "rejected", "limit"].includes(e.code) === explicit);
  }
});

test("A lost send response survives a restart and recovers via status without resending", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-recovery-"));
  const key = randomBytes(32);
  const open = () => new Store(directory, key, config.origin, "propstack.sqlite");
  let store = open();
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let sends = 0;
  let checks = 0;
  const transport = async (method, path) => {
    if (path === "/api/v1/documents") return { document_id: documentId };
    if (path === "/api/v1/signature-requests") return { request_id: signerId };
    if (path.endsWith("/send")) {
      sends++;
      assert.equal(store.get("job", "alice", scope).document.phase, "verify_send");
      throw new Error("Lost send response");
    }
    assert.equal(method, "GET");
    assert.equal(path, "/api/v1/signature-requests/" + signerId);
    checks++;
    return {
      document_id: documentId, request_id: signerId, sent_at: checks >= 2 ? "2026-12-01" : null,
      completed: checks >= 3, signers: [{ email: checks === 3 ? "other@example.org" : email, signed_at: "2026-12-02" }],
    };
  };
  const makeWorkflow = () => new CrmWorkflow(store, transport, { verifySendOnRetry: true });
  const workflow = makeWorkflow();
  const placement = { signature_level: "qes", page: 1, x: 10, y: 20 };
  const job = await workflow.start("job", "alice", scope, email, placement, async () => ({ file: { id: 7, name: "a.pdf" }, pdf }));
  await assert.rejects(workflow.advance(job.id, "alice", scope), /Lost send response/);
  store.close();
  store = open();
  const resumed = makeWorkflow();
  const refresh = () => resumed.advance(job.id, "alice", scope);
  const current = () => store.get(job.id, "alice", scope).document;
  assert.equal(current().hash, sha256(pdf));
  assert.equal(current().phase, "verify_send");
  await refresh();
  assert.equal(current().phase, "verify_send");
  await refresh();
  assert.equal(current().phase, "status");
  await assert.rejects(refresh(), /expected signer/);
  assert.equal(current().completed, false);
  await refresh();
  assert.equal(current().completed, true);
  assert.equal(sends, 1);
  assert.equal(checks, 4);
  // A v0.1.0 job stored just before a POST must not be sent twice on upgrade either.
  store.insert({ ...job, id: "legacy", document: { ...current(), completed: false, phase: "send" } }, "alice", scope, pdf);
  await resumed.advance("legacy", "alice", scope);
  assert.equal(store.get("legacy", "alice", scope).document.completed, true);
  assert.equal(sends, 1);
});

test("A full page of files fits the form limit and refresh never repeats an uncertain send", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-propstack-http-"));
  const store = new Store(directory, randomBytes(32), config.origin, "propstack.sqlite");
  const documents = Array.from({ length: 50 }, (_, index) => ({
    id: 1000000000 + index, name: "Maklerauftrag.pdf", url: "https://files.propstack.example/source.pdf",
  }));
  const crm = async (target) => {
    const url = new URL(target);
    if (url.hostname === "files.propstack.example") return new Response(pdf);
    if (url.pathname === "/v1/documents") return Response.json({ documents });
    return Response.json({ id: 44, email });
  };
  let sends = 0;
  let checks = 0;
  const blocksign = async (method, path) => {
    if (path === "/api/v1/documents") return { document_id: documentId };
    if (path === "/api/v1/signature-requests") return { request_id: signerId };
    if (path.endsWith("/send")) {
      sends++;
      return {}; // No confirmation from the send endpoint.
    }
    assert.equal(method, "GET");
    checks++;
    return { document_id: documentId, request_id: signerId, sent_at: "2026-12-01", completed: false };
  };
  const app = createApp(config, store, blocksign, crm);
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + app.address().port;
  const headers = { "X-BlockSign-Operator": "alice", "X-BlockSign-Proxy-Key": config.proxySecret, Origin: config.origin };
  const get = async (page) => (await fetch(base + "/propstack?case=client&record=44&jobs=" + page, { headers })).text();
  const post = (values) => fetch(base + "/propstack/action", {
    method: "POST", headers, redirect: "manual", body: new URLSearchParams(values),
  });
  const session = hidden(await get(2), "session");
  const start = { session, action: "start", file: "1000000049", email, level: "aes", page: 1, x: 10, y: 20 };
  const response = await post(start);
  assert.match(response.headers.get("location"), /jobs=1$/);
  await post(start);
  const waiting = await get(1);
  assert.match(waiting, /Versand unklar/);
  assert.ok(waiting.includes(signerId));
  assert.equal(checks, 0);
  const refresh = waiting.slice(waiting.indexOf("<h2>Meine Vorgänge"));
  await post({ session: hidden(refresh, "session"), action: "refresh", job: hidden(refresh, "job") });
  assert.match(await get(1), /Wartet auf Bestätigung/);
  assert.equal(sends, 1);
  assert.equal(checks, 1);
});
