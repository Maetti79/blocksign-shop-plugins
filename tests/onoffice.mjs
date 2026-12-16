import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BlockSignResponseError } from "../packages/typescript/src/blocksign.ts";
import { marketplaceLaunch } from "../plugins/onoffice/src/onoffice.ts";
import { createApp } from "../plugins/onoffice/src/server.ts";
import { Store } from "../packages/typescript/src/crm-store.ts";

const config = { origin: "https://esign.example.org", providerSecret: "marketplace-secret", customer: "customer-7" };
const fixture = { token: "onoffice-token", secret: "onoffice-secret", claim: "a claim +/~!", email: "signer@example.org" };
const pdf = Buffer.from("%PDF-1.6\n%%EOF\n");
const documentId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const requestId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";
const uploadId = "0b4d2def-fa05-4d6c-af72-ac7d791c479d";

const now = () => Math.floor(Date.now() / 1000);
function signed(path, extra = {}) {
  const values = { apiClaim: fixture.claim, customerWebId: config.customer, timestamp: now(), userId: "123", ...extra };
  const toQuery = (value) => new URLSearchParams(value).toString().replaceAll("*", "%2A");
  const encoded = toQuery(Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b, "en", { caseFirst: "upper" }))));
  const sig = createHmac("sha256", config.providerSecret).update(config.origin + path + "?" + encoded).digest("hex");
  return path + "?signature=" + sig + "&" + toQuery(values);
}

function field(html, name) {
  const capture = html.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]+)">`));
  assert.ok(capture, "Missing " + name);
  return capture[1];
}

test("onOffice uses PHP-style canonical encoding and verifies timestamp, tenant and query fields", () => {
  const path = signed("/onoffice/service", { estateid: "88" });
  const check = (resource) => marketplaceLaunch(new URL(resource, config.origin), config.origin, config.providerSecret, config.customer);
  assert.equal(check(path).claim, fixture.claim);
  assert.equal(check(path.replace("estateid=88", "estateid=89")), null);
  assert.equal(check(path + "&estateid=88"), null);
  assert.equal(check(signed("/onoffice/service", { customerWebId: "other-customer" })), null);
  assert.equal(check(signed("/onoffice/service", { timestamp: now() - 301 })), null);
});

test("onOffice activation, case-scoped signatures and delivery evidence through the HTTP app", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "blocksign-onoffice-"));
  const key = randomBytes(32);
  const store = new Store(directory, key, config.customer);
  assert.throws(() => new Store(directory, key, config.customer), /locked/);
  const crmCalls = [];
  let badAttachmentAck = false;
  let canReadEstate = true;
  const crmFetch = async (url, options) => {
    assert.equal(url, "https://api.onoffice.de/api/stable/api.php");
    assert.equal(options.redirect, "error");
    const { token, request } = JSON.parse(options.body);
    const [action] = request.actions;
    const { actionid, hmac, hmac_version, resourcetype, resourceid, parameters, timestamp } = action;
    assert.equal(token, fixture.token);
    assert.equal(hmac_version, 2);
    assert.equal(hmac, createHmac("sha256", fixture.secret).update(timestamp + token + resourcetype + actionid).digest("base64"));
    assert.equal(parameters.extendedclaim, fixture.claim);
    crmCalls.push(action);
    let records = [];
    if (resourcetype === "unlockProvider") assert.equal(parameters.parameterCacheId, "cache-id");
    else if (resourcetype === "estate" || resourcetype === "address") {
      assert.match(actionid, /:read$/);
      if (resourcetype === "estate") {
        assert.equal(resourceid, "88");
        assert.deepEqual(parameters.data, ["Id"]);
        if (canReadEstate) records = [{ id: 88 }];
      } else {
        assert.equal(resourceid, "");
        assert.deepEqual(parameters.recordids, [44]);
        records = [{ id: 44 }];
      }
    } else if (resourcetype === "file") {
      assert.equal(parameters[resourceid + "id"], resourceid === "estate" ? 88 : 44);
      if (parameters.fileid) assert.equal(parameters.fileid, 14);
      records = [{ id: 14, elements: {
        filename: "file.pdf", originalname: "<Dokument>.pdf", fileSize: pdf.length,
        ...(parameters.fileid && { content: pdf.toString("base64") }),
      } }];
    } else if (resourcetype === "agentslog") {
      assert.match(parameters.note, /BlockSign/);
      assert.ok(parameters.estateid === 88 || parameters.addressids?.[0] === 44);
      records = [{ id: 970, elements: [] }];
    } else if (resourcetype === "uploadfile") {
      assert.equal(resourceid, null);
      if (parameters.data) {
        assert.equal(parameters.data, pdf.toString("base64"));
        records = [{ id: 0, elements: { tmpUploadId: uploadId } }];
      } else {
        assert.equal(parameters.module, "agentsLog");
        assert.equal(parameters.relatedRecordId, 970);
        assert.equal(parameters.tmpUploadId, uploadId);
        assert.match(parameters.file, /^BlockSign-.+\.pdf$/);
        records = [{ id: 0, elements: badAttachmentAck ? {} : { fileId: "3539", success: "success" } }];
      }
    } else assert.fail("Unexpected onOffice call: " + resourcetype);
    return Response.json({ status: { code: 200, errorcode: 0 }, response: { results: [{ status: { errorcode: 0 }, data: { records } }] } });
  };
  const blockCalls = [];
  let completed = false;
  let failAudit = false;
  let failPdf = false;
  let failSendOnce = true;
  let sent = false;
  const signatureLevels = [];
  const blocksign = async (method, path, type, body) => {
    blockCalls.push([method, path]);
    if (path === "/api/v1/documents") return { document_id: documentId };
    if (path === "/api/upload-document") return { uuid: documentId };
    if (path === "/api/v1/signature-requests") {
      const invitation = JSON.parse(body);
      assert.deepEqual(invitation, {
        document_id: documentId, signer_email: fixture.email, signature_level: invitation.signature_level, page: 2, x: 30, y: 40,
      });
      assert.ok(["aes", "fes", "qes"].includes(invitation.signature_level));
      signatureLevels.push(invitation.signature_level);
      return { request_id: requestId };
    }
    if (path.endsWith("/send")) {
      sent = true;
      if (failSendOnce) {
        failSendOnce = false;
        throw new Error("Invitation accepted, response lost");
      }
      return { sent_at: new Date().toISOString() };
    }
    if (path === "/api/v1/signature-requests/" + requestId) {
      return {
        request_id: requestId, document_id: documentId, completed, sent_at: sent ? "2026-12-14T20:00:00Z" : null,
        signers: [{ email: fixture.email, signed_at: "2026-11-30" }],
      };
    }
    if (path === "/api/invite-for-sign") {
      assert.deepEqual(JSON.parse(body), { uuid: documentId, email: fixture.email, type: "pod", signature_level: "aes" });
      return { uuid: documentId, email: fixture.email, success: "invitation email sent" };
    }
    if (path.startsWith("/api/documents/signed_status?")) {
      assert.equal(new URLSearchParams(path.split("?")[1]).get("email"), fixture.email);
      return { success: "Document is signed" };
    }
    if (path.endsWith("/audit-trail")) {
      if (failAudit) throw new BlockSignResponseError("Audit temporarily unavailable", 502);
      return { request_id: requestId, signatures: [] };
    }
    if (path.endsWith("/document") || path.startsWith("/api/download-document?")) {
      assert.equal(type, "application/pdf");
      if (failPdf) throw new BlockSignResponseError("PDF temporarily unavailable", 409);
      return pdf;
    }
    assert.fail("Unexpected BlockSign call: " + path);
  };
  const app = createApp(config, store, blocksign, crmFetch);
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.close();
    store.close();
    const restarted = new Store(directory, key, config.customer);
    assert.equal(restarted.credentials().token, fixture.token);
    const jobs = restarted.list("123", { module: "estate", recordId: 88 }, 0);
    assert.ok(jobs.some((job) => job.archive === "done" && job.archiveFileId === "3539"));
    restarted.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const local = "http://127.0.0.1:" + app.address().port;
  const get = (path) => fetch(local + path);
  const post = (session, action, fields = {}, origin = config.origin) => fetch(local + "/onoffice/action", {
    method: "POST", headers: { Origin: origin }, body: new URLSearchParams({ session, action, ...fields }),
  });

  const activation = await (await get(signed("/onoffice/activate", { apiToken: fixture.token, parameterCacheId: "cache-id" }))).text();
  const activate = await post(field(activation, "session"), "activate", { secret: fixture.secret }, "null");
  const activationResult = await activate.text();
  assert.match(activationResult, /BlockSign ist aktiv/);
  assert.match(activationResult, /https:\/\/crm\.onoffice\.de/);
  assert.equal(crmCalls.length, 1);

  const firstView = await get(signed("/onoffice/service", { estateid: "88" }));
  const csp = firstView.headers.get("content-security-policy");
  assert.match(csp, /frame-ancestors https:\/\/crm\.onoffice\.de https:\/\/crm-beta\.onoffice\.de/);
  assert.doesNotMatch(csp, /smart\.onoffice\.de/);
  const startView = await firstView.text();
  assert.match(startView, /&lt;Dokument&gt;\.pdf/);
  const launch = field(startView, "session");
  assert.equal((await post(launch, "list", {}, "https://other.example")).status, 403);
  assert.equal((await post("tampered", "list")).status, 403);

  const form = { file: "14", email: fixture.email, level: "fes", page: "2", x: "30", y: "40" };
  const starts = await Promise.all([post(launch, "start", form), post(launch, "start", form)]);
  await Promise.all(starts.map((response) => response.text()));
  const start = await (await post(launch, "list")).text();
  assert.match(start, /Wartet auf Bestätigung/);
  const job = field(start, "job");
  await (await post(launch, "start", form)).text();
  assert.equal(blockCalls.filter(([, path]) => path === "/api/v1/documents").length, 1);
  assert.equal(blockCalls.filter(([, path]) => path.endsWith("/send")).length, 1);
  assert.ok(blockCalls.some(([method, path]) => method === "GET" && path === "/api/v1/signature-requests/" + requestId));
  assert.equal((await post(launch, "pdf", { job })).status, 422);

  const other = await (await get(signed("/onoffice/service", { estateid: "88", userId: "124" }))).text();
  assert.equal((await post(field(other, "session"), "refresh", { job })).status, 404);
  const address = await (await get(signed("/onoffice/service", { addressid: "44" }))).text();
  const addressLaunch = field(address, "session");
  assert.equal((await post(addressLaunch, "pdf", { job })).status, 404);

  completed = true;
  const refreshed = await (await post(launch, "refresh", { job })).text();
  assert.match(refreshed, /Unterschrift bestätigt/);

  canReadEstate = false;
  const callCount = blockCalls.length;
  assert.equal((await get(signed("/onoffice/service", { estateid: "88" }))).status, 403);
  for (const action of ["list", "pdf", "audit", "archive", "refresh"]) {
    assert.equal((await post(launch, action, { job })).status, 403);
  }
  assert.equal((await post(launch, "start", form)).status, 403);
  assert.equal(blockCalls.length, callCount);
  canReadEstate = true;

  failAudit = true;
  const download = await post(launch, "pdf", { job });
  assert.match(download.headers.get("content-disposition"), /attachment/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);
  assert.match(await (await post(launch, "archive", { job })).text(), /PDF im Maklerbuch abgelegt/);
  failAudit = false;
  failPdf = true;
  assert.equal((await (await post(launch, "audit", { job })).json()).request_id, requestId);
  failPdf = false;

  for (const level of ["aes", "qes"]) {
    const levelView = await (await get(signed("/onoffice/service", { estateid: "88" }))).text();
    await (await post(field(levelView, "session"), "start", {
      file: "14", email: fixture.email, level, page: "2", x: "30", y: "40",
    })).text();
  }
  assert.deepEqual(signatureLevels, ["fes", "aes", "qes"]);

  const delivery = await (await post(addressLaunch, "start", { file: "14", email: fixture.email, level: "pod" })).text();
  assert.match(delivery, /Zustellung bestätigt/);
  assert.doesNotMatch(delivery, /Audit-Trail herunterladen/);
  const deliveryId = field(delivery, "job");
  const deliveryPdf = await post(addressLaunch, "pdf", { job: deliveryId });
  assert.match(deliveryPdf.headers.get("content-disposition"), /\.delivery\.pdf/);
  assert.deepEqual(Buffer.from(await deliveryPdf.arrayBuffer()), pdf);

  badAttachmentAck = true;
  assert.match(await (await post(addressLaunch, "archive", { job: deliveryId })).text(), /Ablagestatus unklar/);
  const actions = crmCalls.filter(({ resourcetype }) => resourcetype === "agentslog" || resourcetype === "uploadfile").length;
  await (await post(addressLaunch, "archive", { job: deliveryId })).text();
  assert.equal(crmCalls.filter(({ resourcetype }) => resourcetype === "agentslog" || resourcetype === "uploadfile").length, actions);
});
