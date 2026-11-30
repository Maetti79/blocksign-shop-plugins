import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../packages/typescript/src/crm-store.ts";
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
      return unreadable ? new Response("", { status: 403 }) : Response.json({ id, title: { value: "<Atelier>" } });
    }
    if (options.method === "POST") {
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
    const file = { id: type === "client" ? 9 : 11, title: "<Auftrag>.pdf", url: "https://files.propstack.example/source.pdf?token=short" };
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
      assert.deepEqual(JSON.parse(body), { uuid: documentId, email, type: "pod" });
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
  const form = hidden(contact, "session");
  assert.equal((await post(form, "start", {}, "bob")).status, 403);
  assert.equal((await post(form, "start", {}, "alice", "https://other.example")).status, 403);

  const start = { level: "fes", email, file: "9", page: "2", x: "40", y: "55" };
  assert.match((await post(form, "start", { ...start, file: "11" })).headers.get("location"), /error=1/);
  assert.match((await post(form, "start", start)).headers.get("location"), /error=1/);
  assert.equal(calls.some((url) => url.includes("unexpected.example")), false);
  assert.equal(signingUploads, 0);
  externalRedirect = false;
  const started = await Promise.all([post(form, "start", start), post(form, "start", start)]);
  assert.ok(started.every((response) => response.status === 303));
  assert.equal(signingUploads, 1);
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
  await post(form, "archive", { job });
  assert.match(await (await get(contactPath)).text(), /PDF privat in Propstack abgelegt/);

  for (const type of ["property", "project"]) {
    const record = await get(casePath(type));
    assert.match(record.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    const view = hidden(await record.text(), "session");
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
