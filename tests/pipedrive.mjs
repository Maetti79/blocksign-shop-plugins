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
