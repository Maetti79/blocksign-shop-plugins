import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../packages/typescript/src/crm-store.ts";
import { createApp } from "../plugins/nextcloud/src/server.ts";
import { Nextcloud, NextcloudError } from "../plugins/nextcloud/src/nextcloud.ts";

const config = {
  origin: "https://esign.example.org",
  proxySecret: "proxy-secret",
  baseUrl: "https://cloud.example.org/nextcloud",
  username: "blocksign-service",
  appPassword: "app-password-secret",
  folder: "Vertraege",
  archiveFolder: "BlockSign",
};
const pdf = Buffer.from("%PDF-1.7\ncontract\n%%EOF\n");
const signedPdf = Buffer.from("%PDF-1.7\nsigned\n%%EOF\n");
const documentId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const requestId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";
const email = "customer@example.org";

function hidden(markup, name) {
  const found = markup.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]+)">`));
  assert.ok(found, "Missing " + name);
  return found[1].replaceAll("&amp;", "&").replaceAll("&#39;", "'").replaceAll("&quot;", '"');
}

function webdavMock() {
  const files = new Map();
  let revision = '"v1"';
  let archiveFolder = false;
  let failAfterPdfWrite = false;
  let rejectWrites = false;
  const calls = [];

  const xml = () => `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">
    <d:response><d:href>/nextcloud/remote.php/dav/files/blocksign-service/Vertraege/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
    <d:response><d:href>/nextcloud/remote.php/dav/files/blocksign-service/Vertraege/Vertrag%20%26%20Anlage.pdf</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontenttype>application/pdf</d:getcontenttype><d:getcontentlength>${pdf.length}</d:getcontentlength><d:getetag>${revision.replaceAll('"', '&quot;')}</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
    <d:response><d:href>/nextcloud/remote.php/dav/files/blocksign-service/Vertraege/notiz.txt</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontenttype>text/plain</d:getcontenttype><d:getcontentlength>5</d:getcontentlength><d:getetag>&quot;text&quot;</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
    <d:response><d:href>/nextcloud/remote.php/dav/files/blocksign-service/Vertraege/gross.pdf</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontenttype>application/pdf</d:getcontenttype><d:getcontentlength>${11 * 1024 * 1024}</d:getcontentlength><d:getetag>&quot;large&quot;</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
    <d:response><d:href>/nextcloud/remote.php/dav/files/blocksign-service/Vertraege/Unterordner/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
  </d:multistatus>`;

  const request = async (target, options = {}) => {
    const url = new URL(target);
    calls.push({ url: url.href, method: options.method, headers: options.headers });
    assert.equal(url.origin, "https://cloud.example.org");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Basic " + Buffer.from("blocksign-service:app-password-secret").toString("base64"));
    const decoded = url.pathname.split("/").map((part) => decodeURIComponent(part)).join("/");
    if (options.method === "PROPFIND") {
      assert.match(options.body, /getetag/);
      if (decoded.endsWith("/Vertraege")) return new Response(xml(), { status: 207, headers: { "Content-Type": "application/xml" } });
      if (decoded.endsWith("/Vertraege/BlockSign")) {
        return archiveFolder ? new Response("<d:multistatus xmlns:d=\"DAV:\"/>", { status: 207 }) : new Response("", { status: 404 });
      }
      return new Response("", { status: 404 });
    }
    if (options.method === "MKCOL") {
      assert.ok(decoded.endsWith("/Vertraege/BlockSign"));
      archiveFolder = true;
      return new Response("", { status: 201 });
    }
    if (options.method === "GET" && decoded.endsWith("/Vertrag & Anlage.pdf")) {
      assert.equal(options.headers["If-Match"], revision);
      return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.length) } });
    }
    const archivePrefix = "/nextcloud/remote.php/dav/files/blocksign-service/Vertraege/BlockSign/";
    if (decoded.startsWith(archivePrefix)) {
      if (options.method === "PUT") {
        if (rejectWrites) return new Response("", { status: 507 });
        assert.equal(options.headers["If-None-Match"], "*");
        const body = Buffer.from(options.body);
        if (files.has(decoded)) return new Response("", { status: 412 });
        files.set(decoded, body);
        if (failAfterPdfWrite && decoded.endsWith(".signed.pdf")) {
          failAfterPdfWrite = false;
          throw new TypeError("connection lost after write");
        }
        return new Response("", { status: 201 });
      }
      if (options.method === "GET") {
        const body = files.get(decoded);
        return body ? new Response(body, { headers: { "Content-Length": String(body.length) } }) : new Response("", { status: 404 });
      }
    }
    assert.fail(`Unexpected WebDAV call ${options.method} ${decoded}`);
  };
  return {
    request, calls, files,
    set revision(value) { revision = value; },
    get revision() { return revision; },
    set failAfterPdfWrite(value) { failAfterPdfWrite = value; },
    set rejectWrites(value) { rejectWrites = value; },
  };
}

test("Nextcloud WebDAV lists and reads only unchanged, eligible PDFs", async () => {
  const mock = webdavMock();
  const cloud = new Nextcloud(config.baseUrl, config.username, config.appPassword, config.folder, config.archiveFolder, mock.request);
  assert.deepEqual(await cloud.list(), [{
    id: "Vertrag & Anlage.pdf", path: "Vertrag & Anlage.pdf", name: "Vertrag & Anlage.pdf", revision: '"v1"', size: pdf.length,
  }]);
  const source = await cloud.source("Vertrag & Anlage.pdf", '"v1"');
  assert.deepEqual(source.pdf, pdf);
  mock.revision = '"v2"';
  await assert.rejects(() => cloud.source("Vertrag & Anlage.pdf", '"v1"'), (error) => error instanceof NextcloudError && error.code === "changed");
  assert.throws(() => new Nextcloud(config.baseUrl, config.username, config.appPassword, "../private", "BlockSign", mock.request));
});

test("Nextcloud app sends one invitation, keeps operators separate and safely files evidence", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-nextcloud-"));
  const store = new Store(directory, randomBytes(32), config.baseUrl, "nextcloud.sqlite");
  const dav = webdavMock();
  let signed = false;
  let uploads = 0;
  let sends = 0;
  let deliveryInvites = 0;
  const signatureLevels = [];
  const blocksign = async (_method, path, _contentType, body) => {
    if (path === "/api/v1/documents") { uploads++; return { document_id: documentId }; }
    if (path === "/api/v1/signature-requests") {
      const invitation = JSON.parse(body);
      assert.deepEqual(invitation, {
        document_id: documentId, signer_email: email, signature_level: invitation.signature_level, page: 2, x: 40, y: 55,
      });
      assert.ok(["aes", "fes", "qes"].includes(invitation.signature_level));
      signatureLevels.push(invitation.signature_level);
      return { request_id: requestId };
    }
    if (path.endsWith("/send")) { sends++; return { sent_at: "2026-12-14T19:00:00Z" }; }
    if (path.endsWith(requestId)) return { request_id: requestId, document_id: documentId, completed: signed, signers: [{ email, signed_at: signed ? "2026-12-14" : null }] };
    if (path.endsWith("/document")) return signedPdf;
    if (path.endsWith("/audit-trail")) return { request_id: requestId, signatures: [{ email, signed_at: "2026-12-14" }] };
    if (path === "/api/upload-document") return { uuid: documentId };
    if (path === "/api/invite-for-sign") {
      deliveryInvites++;
      assert.deepEqual(JSON.parse(body), { uuid: documentId, email, type: "pod", signature_level: "aes" });
      return { uuid: documentId, email, success: "invitation email sent" };
    }
    if (path.startsWith("/api/documents/signed_status?")) return { success: "Document is signed" };
    if (path.startsWith("/api/download-document?")) return signedPdf;
    assert.fail("Unexpected BlockSign call " + path);
  };
  const app = createApp(config, store, blocksign, dav.request);
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + app.address().port;
  const auth = (user = "alice") => ({ "X-BlockSign-Operator": user, "X-BlockSign-Proxy-Key": config.proxySecret });
  const get = (path = "/nextcloud", user) => fetch(base + path, { headers: auth(user) });
  const post = (session, action, fields = {}, user = "alice", origin = config.origin) => fetch(base + "/nextcloud/action", {
    method: "POST", redirect: "manual", headers: { ...auth(user), Origin: origin },
    body: new URLSearchParams({ session, action, ...fields }),
  });

  assert.equal((await fetch(base + "/nextcloud", { headers: { "X-BlockSign-Operator": "alice" } })).status, 401);
  const page = await (await get()).text();
  assert.match(page, /Vertrag &amp; Anlage\.pdf/);
  assert.doesNotMatch(page, /app-password-secret|cloud\.example\.org/);
  const form = hidden(page, "session");
  assert.equal((await post(form, "start", {}, "bob")).status, 403);
  assert.equal((await post(form, "start", {}, "alice", "https://wrong.example")).status, 403);
  const secondForm = hidden(await (await get()).text(), "session");

  dav.revision = '"v2"';
  const changed = await post(form, "start", { file: "Vertrag & Anlage.pdf", email, level: "fes", page: "2", x: "40", y: "55" });
  assert.match(changed.headers.get("location"), /error=changed/);
  assert.equal(uploads, 0);
  dav.revision = '"v1"';
  const fields = { file: "Vertrag & Anlage.pdf", email, level: "fes", page: "2", x: "40", y: "55" };
  const started = await Promise.all([
    post(form, "start", fields), post(form, "start", fields), post(secondForm, "start", fields),
  ]);
  assert.ok(started.every((response) => response.status === 303));
  assert.equal(uploads, 1);
  assert.equal(sends, 1);

  let waiting = await (await get()).text();
  assert.match(waiting, /Wartet auf Bestätigung/);
  const job = hidden(waiting, "job");
  const bobPage = await (await get("/nextcloud", "bob")).text();
  assert.doesNotMatch(bobPage, /Wartet auf Bestätigung/);
  assert.equal((await post(hidden(bobPage, "session"), "refresh", { job }, "bob")).status, 404);

  signed = true;
  await post(hidden(waiting, "session"), "refresh", { job });
  const complete = await (await get()).text();
  assert.match(complete, /Unterschrift bestätigt/);
  const completedSession = hidden(complete, "session");
  const audit = await post(completedSession, "audit", { job });
  assert.equal((await audit.json()).request_id, requestId);

  dav.failAfterPdfWrite = true;
  const uncertain = await post(completedSession, "archive", { job });
  assert.match(uncertain.headers.get("location"), /error=failed/);
  const review = await (await get()).text();
  assert.match(review, /Ablage prüfen/);
  await post(hidden(review, "session"), "check-archive", { job });
  const retry = await (await get()).text();
  assert.match(retry, /Nachweise in Nextcloud ablegen/);
  await post(hidden(retry, "session"), "archive", { job });
  assert.match(await (await get()).text(), /Signiertes PDF und vorhandener Audit-Trail wurden/i);
  assert.equal([...dav.files.keys()].filter((path) => path.endsWith(".signed.pdf")).length, 1);
  assert.equal([...dav.files.keys()].filter((path) => path.endsWith(".audit.json")).length, 1);

  for (const level of ["aes", "qes"]) {
    const levelPage = await (await get()).text();
    await post(hidden(levelPage, "session"), "start", {
      file: "Vertrag & Anlage.pdf", email, level, page: "2", x: "40", y: "55",
    });
  }
  assert.deepEqual(signatureLevels, ["fes", "aes", "qes"]);
  assert.equal(uploads, 3);
  assert.equal(sends, 3);

  const storedCount = dav.files.size;
  await post(hidden(await (await get()).text(), "session"), "archive", { job });
  assert.equal(dav.files.size, storedCount);

  const deliveryPage = await (await get()).text();
  await post(hidden(deliveryPage, "session"), "start", {
    file: "Vertrag & Anlage.pdf", email, level: "pod", page: "", x: "", y: "",
  });
  const delivered = await (await get()).text();
  assert.match(delivered, /Zustellung bestätigt/);
  assert.equal(deliveryInvites, 1);
  const deliveryJob = [...delivered.matchAll(/name="job" value="([^"]+)"/g)].at(0)?.[1];
  assert.ok(deliveryJob);
  await post(hidden(delivered, "session"), "archive", { job: deliveryJob });
  assert.equal([...dav.files.keys()].filter((path) => path.endsWith(".delivered.pdf")).length, 1);
});

test("Nextcloud refuses archive overwrites and reports quota failures", async () => {
  const mock = webdavMock();
  const cloud = new Nextcloud(config.baseUrl, config.username, config.appPassword, config.folder, config.archiveFolder, mock.request);
  const paths = cloud.archivePaths("Vertrag & Anlage.pdf", "job-1", false);
  const first = await cloud.archive([{ path: paths.pdf, content: signedPdf, contentType: "application/pdf" }]);
  assert.equal(first.length, 1);
  await assert.rejects(() => cloud.archive([{ path: paths.pdf, content: Buffer.from("different"), contentType: "application/pdf" }]),
    (error) => error instanceof NextcloudError && error.code === "conflict");
  mock.rejectWrites = true;
  const other = cloud.archivePaths("Vertrag & Anlage.pdf", "job-2", true);
  await assert.rejects(() => cloud.archive([{ path: other.pdf, content: signedPdf, contentType: "application/pdf" }]),
    (error) => error instanceof NextcloudError && error.code === "quota");
});
