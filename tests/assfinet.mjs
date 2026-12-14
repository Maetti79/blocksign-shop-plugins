import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../packages/typescript/src/crm-store.ts";
import { environments } from "../plugins/assfinet/src/assfinet.ts";
import { createApp } from "../plugins/assfinet/src/server.ts";

const storage = "assfinet-test.blob.core.windows.net";
const pdf = Buffer.from("%PDF-1.6\n%%EOF\n");
const fileId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const signerId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";
const blobId = "0b4d2def-fa05-4d6c-af72-ac7d791c479d";
const caseId = "fdc62cd7-a908-4bad-b0bf-ad078e11d7c3";
const email = "customer@example.org";
const config = {
  origin: "https://crm.example.com", clientId: "test-client", clientSecret: "test-secret", environment: "staging",
  license: "test-license", storageHosts: [storage], archiveEnabled: true,
};
const urls = environments.staging;

function hidden(html, name) {
  const match = html.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]+)">`));
  assert.ok(match, "Missing " + name);
  return match[1];
}

test("assfinet OAuth, document access, signatures and delivery proof, and DMS filing through HTTP", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-assfinet-"));
  const store = new Store(directory, randomBytes(32), config.license, "assfinet.sqlite");
  let wrongLicense = false;
  let inaccessible = false;
  let untrustedStorage = false;
  let failFiling = false;
  let visibleFiling;
  let challenge = "";
  let signed = false;
  let uploadCount = 0;
  let inviteCount = 0;
  let signatureSendCount = 0;
  let filingCount = 0;
  let expectedSignatureLevel = "qes";
  let loseSignatureResponse = true;
  let loseDeliveryResponse = false;

  const mockFetch = async (target, options) => {
    const url = new URL(target);
    assert.equal(options.redirect, "error");
    if (url.href === urls.auth + "/connect/token") {
      const fields = options.body;
      assert.equal(fields.get("client_id"), config.clientId);
      assert.equal(fields.get("client_secret"), config.clientSecret);
      assert.equal(fields.get("redirect_uri"), config.origin + "/assfinet/callback");
      assert.equal(fields.get("grant_type"), "authorization_code");
      assert.equal(createHash("sha256").update(fields.get("code_verifier")).digest("base64url"), challenge);
      return Response.json({ access_token: "bearer-" + fields.get("code"), expires_in: 1000, token_type: "Bearer" });
    }
    const token = options.headers?.Authorization;
    if (url.href === urls.auth + "/connect/userinfo") return Response.json({ sub: token.slice("Bearer bearer-".length) });
    if (url.hostname === storage) {
      assert.equal(token, undefined, "Bearer token must stay on the assfinet API");
      return new Response(pdf);
    }
    assert.equal(url.origin, urls.api);
    assert.match(token, /^Bearer bearer-(worker|colleague)$/);
    if (url.pathname === "/api/v1/File") {
      uploadCount++;
      assert.equal(JSON.parse(options.body).License, config.license);
      assert.equal(JSON.parse(options.body).Mime, "application/pdf");
      return Response.json({ FileGuid: blobId, UploadNeeded: true });
    }
    if (url.pathname === "/api/v1/File/" + blobId + "/FileData") {
      assert.equal(options.body.get("file").type, "application/pdf");
      assert.deepEqual(Buffer.from(await options.body.get("file").arrayBuffer()), pdf);
      return Response.json(true);
    }
    assert.equal(url.searchParams.get("accessMode"), "Mitarbeiter");
    const [, api, version, resource, type, record, ...path] = url.pathname.split("/");
    assert.deepEqual([api, version, resource, record], ["api", "v1", "Ams", caseId]);
    assert.ok(["Kunde", "Vertrag", "Schaden"].includes(type));
    if (!path.length) return inaccessible ? new Response("", { status: 403 })
      : Response.json({ Id: record, Amsidnr: "AMS-12345", License: wrongLicense ? "other-license" : config.license });
    assert.equal(path[0], "Brief");
    if (path.length === 3) {
      assert.equal(path[1], fileId);
      assert.equal(path[2], "Download");
      assert.equal(options.method, "POST");
      return Response.json({ Url: "https://" + (untrustedStorage ? "unexpected.blob.core.windows.net" : storage) + "/pdf?token=short" });
    }
    if (options.method === "GET") return Response.json([
      { Id: fileId, FileGuid: blobId, Lizenz: "unused", Brieftyp: "DMS-PDF", License: config.license, Titel: "<Maklervollmacht>.pdf" },
      { Id: signerId, FileGuid: blobId, Brieftyp: "DMS-PDF", License: "other-license", Titel: "fremdes-dokument.pdf" },
      ...(visibleFiling && type === "Schaden" ? [visibleFiling] : []),
    ]);
    assert.equal(url.searchParams.get("license"), config.license);
    const { Brief: letter } = JSON.parse(options.body);
    assert.equal(letter.Key, "AMS-12345");
    assert.equal(letter.Brieftyp, "DMS-PDF");
    assert.equal(letter.PublicAccess, false);
    assert.equal(letter.FileGuid, blobId);
    filingCount++;
    if (failFiling) {
      visibleFiling = { ...letter, FileGuid: signerId };
      throw new Error("Ambiguous filing");
    }
    return Response.json({ Id: letter.Id });
  };

  const blocksign = async (_method, path, _type, body) => {
    if (path === "/api/v1/documents") return { document_id: fileId };
    if (path === "/api/v1/signature-requests") {
      assert.deepEqual(JSON.parse(body), {
        document_id: fileId, signer_email: email, signature_level: expectedSignatureLevel, page: 1, x: 45, y: 55,
      });
      return { request_id: signerId };
    }
    if (path.endsWith("/send")) {
      signatureSendCount++;
      if (loseSignatureResponse) {
        loseSignatureResponse = false;
        throw new Error("Lost signature send response");
      }
      return { sent_at: new Date().toISOString() };
    }
    if (path.endsWith(signerId)) return {
      request_id: signerId, document_id: fileId, sent_at: "2026-11-30", completed: signed,
      signers: [{ email, signed_at: "2026-11-30" }],
    };
    if (path === "/api/upload-document") return { uuid: fileId };
    if (path === "/api/invite-for-sign") {
      inviteCount++;
      assert.equal(JSON.parse(body).type, "pod");
      if (loseDeliveryResponse) {
        loseDeliveryResponse = false;
        throw new Error("Lost delivery invitation response");
      }
      return { uuid: fileId, email, success: "invitation email sent" };
    }
    if (path.startsWith("/api/documents/signed_status?")) {
      assert.equal(new URLSearchParams(path.split("?")[1]).get("email"), email);
      return { success: "Document is signed" };
    }
    if (path.endsWith("/document") || path.startsWith("/api/download-document?")) return pdf;
    if (path.endsWith("/audit-trail")) return { request_id: signerId, signatures: [] };
    assert.fail("Unexpected BlockSign call: " + path);
  };
  const app = createApp(config, store, blocksign, mockFetch);
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + app.address().port;
  const get = (path, cookie = "") => fetch(base + path, { redirect: "manual", headers: { Cookie: cookie } });
  const post = (cookie, session, action, fields = {}, origin = config.origin) => fetch(base + "/assfinet/action", {
    method: "POST", redirect: "manual", headers: { Origin: origin, Cookie: cookie },
    body: new URLSearchParams({ session, action, ...fields }),
  });
  const login = async (code, entry = "/assfinet/login", expectedTarget = "/assfinet") => {
    const login = await get(entry);
    const oauth = new URL(login.headers.get("location"));
    assert.equal(oauth.origin, urls.auth);
    assert.equal(oauth.searchParams.get("code_challenge_method"), "S256");
    assert.equal(oauth.searchParams.get("scope"), "openid drive");
    challenge = oauth.searchParams.get("code_challenge");
    const loginHeader = login.headers.get("set-cookie");
    assert.match(loginHeader, /Secure; HttpOnly; SameSite=Lax/);
    const loginCookie = loginHeader.split(";")[0];
    const callback = "/assfinet/callback?code=" + code + "&state=";
    assert.equal((await get(callback + "invalid", loginCookie)).status, 422);
    const authorized = await get(callback + oauth.searchParams.get("state"), loginCookie);
    assert.equal(authorized.status, 303);
    assert.equal(authorized.headers.get("location"), expectedTarget);
    return authorized.headers.getSetCookie().find((field) => field.startsWith("__Host-blocksign-assfinet=")).split(";")[0];
  };
  assert.match(await (await get("/assfinet")).text(), /Mit assfinet anmelden/);
  const casePath = (type) => "/assfinet?case=" + type + "&record=" + caseId;
  const deepLink = await (await get(casePath("Kunde"))).text();
  const loginLink = deepLink.match(/href="([^"]+)">Mit assfinet anmelden/)[1].replaceAll("&amp;", "&");
  const worker = await login("worker", loginLink, casePath("Kunde"));
  const colleague = await login("colleague", "/assfinet/login?return=https://example.com");

  wrongLicense = true;
  assert.equal((await get(casePath("Kunde"), worker)).status, 422);
  wrongLicense = false;
  const customer = await (await get(casePath("Kunde"), worker)).text();
  assert.match(customer, /&lt;Maklervollmacht&gt;\.pdf/);
  assert.doesNotMatch(customer, /fremdes-dokument/);
  const customerForm = hidden(customer, "session");
  assert.equal((await post(colleague, customerForm, "start")).status, 403);
  assert.equal((await post(worker, customerForm, "start", {}, "https://foreign.example.org")).status, 403);
  const start = { level: "qes", email, file: fileId, page: "1", x: "45", y: "55" };
  untrustedStorage = true;
  assert.match((await post(worker, customerForm, "start", start)).headers.get("location"), /error=1/);
  untrustedStorage = false;
  assert.match((await post(worker, customerForm, "start", start)).headers.get("location"), /error=1/);
  const uncertainSignature = await (await get(casePath("Kunde"), worker)).text();
  assert.match(uncertainSignature, /Versand unklar/);
  assert.doesNotMatch((await post(worker, customerForm, "start", start)).headers.get("location"), /error=1/);
  assert.equal(signatureSendCount, 1, "a lost signature response must not repeat the invitation");
  const wait = await (await get(casePath("Kunde"), worker)).text();
  assert.match(wait, /Wartet auf Bestätigung/);
  const job = hidden(wait, "job");

  const otherWorker = await (await get(casePath("Kunde"), colleague)).text();
  assert.equal((await post(colleague, hidden(otherWorker, "session"), "pdf", { job })).status, 404);
  inaccessible = true;
  assert.equal((await post(worker, customerForm, "refresh", { job })).status, 422);
  inaccessible = false;
  signed = true;
  await post(worker, customerForm, "refresh", { job }, "null");
  const done = await (await get(casePath("Kunde"), worker)).text();
  assert.match(done, /Unterschrift bestätigt/);
  const audit = await post(worker, customerForm, "audit", { job });
  assert.equal((await audit.json()).request_id, signerId);

  for (const level of ["aes", "fes"]) {
    expectedSignatureLevel = level;
    const source = await (await get(casePath("Kunde"), worker)).text();
    const view = hidden(source, "session");
    const started = await post(worker, view, "start", { email, level, file: fileId, page: "1", x: "45", y: "55" });
    assert.doesNotMatch(started.headers.get("location"), /error=1/);
  }

  const uncertainDeliverySource = await (await get(casePath("Kunde"), worker)).text();
  const uncertainDeliveryView = hidden(uncertainDeliverySource, "session");
  loseDeliveryResponse = true;
  assert.match((await post(worker, uncertainDeliveryView, "start", { email, level: "pod", file: fileId })).headers.get("location"), /error=1/);
  assert.match(await (await get(casePath("Kunde"), worker)).text(), /Versandstatus unklar/);
  assert.doesNotMatch((await post(worker, uncertainDeliveryView, "start", { email, level: "pod", file: fileId })).headers.get("location"), /error=1/);
  assert.equal(inviteCount, 1, "a lost delivery response must not repeat the invitation");

  for (const type of ["Vertrag", "Schaden"]) {
    const source = await (await get(casePath(type), worker)).text();
    const view = hidden(source, "session");
    assert.equal((await post(worker, view, "pdf", { job })).status, 404);
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = await post(worker, view, "start", { email, level: "pod", file: fileId });
      assert.doesNotMatch(started.headers.get("location"), /error=1/);
    }
    const delivered = await (await get(casePath(type), worker)).text();
    assert.match(delivered, /Zustellung bestätigt/);
    const deliveryJob = hidden(delivered, "job");
    const result = await post(worker, view, "pdf", { job: deliveryJob });
    assert.match(result.headers.get("content-disposition"), /\.delivery\.pdf/);
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), pdf);
    failFiling = type === "Schaden";
    for (let attempt = 0; attempt < 2; attempt++) await post(worker, view, "archive", { job: deliveryJob });
    assert.match(await (await get(casePath(type), worker)).text(), failFiling ? /Ablagestatus unklar/ : /PDF in assfinet abgelegt/);
    if (failFiling) {
      assert.match(await (await get(casePath(type), worker)).text(), /Ablage prüfen/);
      await post(worker, view, "check-archive", { job: deliveryJob });
      assert.match(await (await get(casePath(type), worker)).text(), /Ablagestatus unklar/);
      visibleFiling.FileGuid = blobId;
      await post(worker, view, "check-archive", { job: deliveryJob });
      assert.match(await (await get(casePath(type), worker)).text(), /PDF in assfinet abgelegt/);
    }
  }
  assert.equal(inviteCount, 3);
  assert.equal(signatureSendCount, 3);
  assert.equal(uploadCount, 2);
  assert.equal(filingCount, 2);
  const overview = await (await get("/assfinet", worker)).text();
  assert.equal((await post(worker, hidden(overview, "session"), "logout")).status, 303);
  assert.match(await (await get("/assfinet", worker)).text(), /Mit assfinet anmelden/);
});
