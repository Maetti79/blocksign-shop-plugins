import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/pipedrive/src/server.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const root = "/pipedrive";
const config = {
  company: "team.pipedrive.com", apiToken: "pipedrive-fixture-token", downloadHosts: ["cdn.example.org"],
};

test("Pipedrive opens a deal from a link action and files a verified delivery PDF", async (t) => {
  let wrongRedirect = true;
  let archived;
  let writes = 0;
  let sourceReads = 0;
  const send = async (target, options) => {
    const url = new URL(target);
    if (url.hostname === "cdn.example.org") {
      assert.equal(Object.keys(options.headers).length, 0);
      assert.equal(url.pathname, "/document.pdf");
      return new Response(pdf);
    }
    assert.equal(url.hostname, config.company);
    assert.equal(options.headers["x-api-token"], config.apiToken);
    if (url.pathname === "/api/v2/deals/123") {
      return Response.json({ success: true, data: { id: 123, title: "<Office lease>" } });
    }
    if (url.pathname === "/api/v1/deals/123/files") {
      const start = Number(url.searchParams.get("start"));
      const limit = Number(url.searchParams.get("limit"));
      assert.ok([20, 100].includes(limit));
      assert.equal(url.searchParams.get("sort"), "id ASC");
      const data = (start === 0 && limit === 20) ? [
        { id: 92, deal_id: 123, file_name: "Remote.pdf", remote_location: "googledrive" },
        { id: 95, deal_id: 234, file_name: "Wrong deal.pdf", active_flag: true },
      ] : [
        { id: 90, deal_id: 123, file_name: "Contract.pdf", file_size: pdf.length, active_flag: true },
        ...(archived ? [archived] : []),
      ];
      return Response.json({
        success: true, data,
        additional_data: { pagination: { more_items_in_collection: start === 0 && limit === 20, next_start: 20 } },
      });
    }
    if (url.pathname === "/api/v1/files" && options.method === "POST") {
      writes++;
      assert.equal(options.body.get("deal_id"), "123");
      assert.deepEqual([...options.body.keys()], ["deal_id", "file"]);
      const file = options.body.get("file");
      assert.equal(file.type, "application/pdf");
      assert.match(file.name, /^BlockSign Zustellnachweis [0-9a-f-]+\.pdf$/);
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), confirmed);
      archived = { id: 91, deal_id: 123, file_name: file.name, file_size: file.size };
      return Response.json({ success: true, data: archived });
    }
    if (url.pathname === "/api/v1/files/90/download") {
      sourceReads++;
      assert.equal(options.redirect, "manual");
      return new Response(null, { status: 302, headers: {
        Location: wrongRedirect ? "https://not-on-allowlist.example/document.pdf" : "https://cdn.example.org/document.pdf",
      } });
    }
    if (url.pathname === "/api/v1/files/91/download") return new Response(confirmed);
    assert.fail("Unexpected Pipedrive request " + url.pathname);
  };
  const app = await fixture(t, { createApp, root, config, send, level: "pod" });
  assert.equal((await app.get(root + "?resource=deal&selectedIds=123,124")).status, 422);
  assert.equal((await app.get(root + "?resource=person&selectedIds=123")).status, 422);
  assert.equal((await app.get(root + "?record=123&record=124")).status, 422);
  const target = root + "?resource=deal&view=details&selectedIds=123";
  const firstPage = await (await app.get(target)).text();
  assert.match(firstPage, /&lt;Office lease&gt;/);
  assert.match(firstPage, /Weitere Dateien/);
  assert.doesNotMatch(firstPage, /Remote.pdf|Wrong deal.pdf/);
  const secondPath = target + "&files=2";
  const secondPage = await (await app.get(secondPath)).text();
  assert.match(secondPage, /Contract.pdf/);
  const session = field(secondPage, "session");
  assert.equal((await app.start(session, "95")).headers.get("location").endsWith("error=1"), true);
  assert.equal(sourceReads, 0);
  assert.equal((await app.start(session, "90")).headers.get("location").endsWith("error=1"), true);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  wrongRedirect = false;
  await Promise.all([app.start(session, "90"), app.start(session, "90")]);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });

  const pending = await (await app.get(secondPath)).text();
  assert.match(pending, /Wartet auf Bestätigung/);
  const pendingSession = field(pending, "session");
  const job = field(pending, "job");
  app.finish();
  assert.equal((await app.post(pendingSession, "refresh", { job })).status, 303);
  const completed = await (await app.get(secondPath)).text();
  assert.match(completed, /Zustellung bestätigt/);
  assert.doesNotMatch(completed, /Audit-Trail herunterladen/);
  const evidence = await app.post(pendingSession, "pdf", { job });
  assert.match(evidence.headers.get("content-disposition"), /\.delivery\.pdf/);
  assert.deepEqual(Buffer.from(await evidence.arrayBuffer()), confirmed);
  assert.equal((await app.post(pendingSession, "archive", { job })).headers.get("location").includes("error"), false);
  assert.match(await (await app.get(secondPath)).text(), /PDF in Pipedrive abgelegt/);
  assert.equal(writes, 1);
});

test("Pipedrive accepts hosted files and verifies the visible archive name when the storage name differs", async (t) => {
  const files = [
    { id: 1, deal_id: 123, name: "Proposal.pdf", file_name: "stored-1.pdf", remote_location: "s3", active_flag: true },
    { id: 2, deal_id: 123, name: "Inactive.pdf", file_name: "stored-2.pdf", remote_location: "s3", active_flag: false },
    { id: 3, deal_id: 123, name: "External.pdf", file_name: "stored-3.pdf", remote_location: "googledrive" },
    { id: 4, deal_id: 123, name: "Oversize.pdf", file_name: "stored-4.pdf", file_size: 10 * 1024 * 1024 + 1 },
  ];
  let writes = 0;
  let storedContent = pdf;
  const send = async (target, options) => {
    const { pathname } = new URL(target);
    if (pathname === "/api/v2/deals/123") return Response.json({ success: true, data: { id: 123 } });
    if (pathname === "/api/v1/deals/123/files") return Response.json({ success: true, data: files });
    if (pathname === "/api/v1/files/1/download") return new Response(pdf);
    if (pathname === "/api/v1/files/5/download") return new Response(storedContent);
    if (pathname === "/api/v1/files" && options.method === "POST") {
      writes++;
      const file = options.body.get("file");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), confirmed);
      const data = { id: 5, deal_id: 123, name: file.name, file_name: "stored-5.pdf", remote_location: "s3" };
      files.push(data);
      return Response.json({ success: true, data });
    }
    assert.fail("Unexpected path " + pathname);
  };
  const app = await fixture(t, { createApp, root, config, send, level: "fes" });
  const read = async () => (await app.get(root + "?record=123")).text();
  const original = await read();
  assert.ok(original.includes("Proposal.pdf"), "Use the visible Pipedrive file name");
  assert.doesNotMatch(original, /Inactive.pdf|External.pdf|Oversize.pdf|stored-/);
  const session = field(original, "session");
  await app.start(session, "1");
  const job = field(await read(), "job");
  app.finish();
  await app.post(session, "refresh", { job });
  const filed = await app.post(session, "archive", { job });
  assert.doesNotMatch(filed.headers.get("location"), /error/);
  const uncertain = await read();
  assert.match(uncertain, /Ablage noch nicht bestätigt/);
  assert.doesNotMatch(uncertain, /<option value="5">/);
  storedContent = confirmed;
  await app.post(session, "check-archive", { job });
  assert.match(await read(), /PDF in Pipedrive abgelegt/);
  assert.equal(writes, 1);
});

test("Pipedrive status refresh never replays an invitation when the send response was lost", async (t) => {
  const send = async (target) => {
    const { pathname } = new URL(target);
    if (pathname === "/api/v2/deals/123") return Response.json({ success: true, data: { id: 123 } });
    if (pathname === "/api/v1/deals/123/files") return Response.json({
      success: true, data: [{ id: 90, file_name: "Agreement.pdf", deal_id: 123 }],
    });
    if (pathname === "/api/v1/files/90/download") return new Response(pdf);
    assert.fail("Unexpected path " + pathname);
  };
  const loseResponse = (cfg, store, transport, crm) => createApp(cfg, store, async (...args) => {
    const result = await transport(...args);
    if (args[1].endsWith("/send")) throw new Error("Send response lost");
    return result;
  }, crm);
  const app = await fixture(t, { createApp: loseResponse, root, config, send, level: "qes" });
  const read = async () => (await app.get(root + "?record=123")).text();
  const session = field(await read(), "session");
  await app.start(session, "90");
  const pending = await read();
  const job = field(pending, "job");
  await app.start(session, "90");
  await app.post(session, "refresh", { job });
  app.finish();
  await app.post(session, "refresh", { job });
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
  assert.match(pending, /Versand unklar/);
  assert.match(await read(), /Unterschrift bestätigt/);
});

test("Ambiguous deal targets are rejected before contacting the CRM", async (t) => {
  let calls = 0;
  const send = async () => {
    calls++;
    return Response.json({ success: true, data: { id: 123 } });
  };
  const app = await fixture(t, { createApp, root, config, send, level: "aes" });
  for (const query of ["record=123&resource=deal&selectedIds=124", "resource=deal&resource=person&selectedIds=123",
    "record=123&selectedIds=124", "record=123&resource=person"]) {
    assert.equal((await app.get(root + "?" + query)).status, 422);
  }
  assert.equal(calls, 0);
});

test("provider probe reads only the current Pipedrive user and checks the company",async ()=>{
  const {Pipedrive} = await import("../plugins/pipedrive/src/pipedrive.ts");
  let company_domain = "team";
  const api = new Pipedrive(config,async (url,options)=>{
    assert.equal(url,"https://team.pipedrive.com/api/v1/users/me");
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    return Response.json({success:true,data:{id:5,company_id:123,company_domain}});
  });
  await api.verifyAccount();
  company_domain = "other";
  await assert.rejects(api.verifyAccount(),/Unexpected Pipedrive account/);
});
