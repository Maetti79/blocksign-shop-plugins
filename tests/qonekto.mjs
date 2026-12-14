import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../plugins/qonekto/src/server.ts";
import { Qonekto } from "../plugins/qonekto/src/qonekto.ts";
import { confirmed, field, fixture, pdf } from "./record-app-fixture.mjs";

const config = { tenant: "team-1", token: "test-qonekto-key" };
const origin = "https://app.qonekto.de";
const base = "/api/team-1/";
const root = "/qonekto";
const customer = root + "?record=4711";
const contract = customer + ":555";
const input = { email: "customer@example.org", page: 2, x: 40, y: 55 };

function choice(html) {
  const match = html.match(/<option value="([a-f0-9]{64})">/);
  assert.ok(match, "Missing document selection");
  return match[1];
}

function signed(id, owner = "4711", signature = "temporary-secret") {
  return origin + base + "archiveintrag/" + id + "/download?kunde=" + owner + "&expires=4102444800&signature=" + signature;
}

function entry(id, subject) {
  return {
    id, typ: "dokument", betreff: subject, datum: "2026-03-21T09:09:09+02:00", download_url: signed(id),
    zuordnungen: [{ typ: "vertrag", id: "555" }], metadaten: [{ value: "_kundensichtbar", text: "0" }],
  };
}

async function setup(t, level = "qes", appFactory = createApp) {
  const state = {
    person: { ameise_id: 4711, vorname: "Anna", nachname: "<Muster>", email: input.email },
    policy: { ameise_id: 555, kunde_id: 4711, gesellschaft: "Versicherung", versicherungsscheinnummer: "ABC123" },
    entries: [entry("12345", "Beratung & Antrag")], calls: [], downloads: [], writes: [],
    uploaded: undefined, lost: false, verifiedFile: confirmed, sourceResponse: () => new Response(pdf),
  };
  const send = async (target, options) => {
    const url = new URL(target);
    state.calls.push(url);
    assert.equal(url.origin, origin);
    assert.equal(options.redirect, "error");
    assert.ok(url.pathname.startsWith(base));
    const path = url.pathname.slice(base.length);
    if (path.startsWith("archiveintrag/")) {
      assert.equal(options.headers?.Authorization, undefined);
      assert.equal(options.method, "GET");
      state.downloads.push(url);
      if (path === "archiveintrag/900/download") return new Response(state.verifiedFile);
      return state.sourceResponse();
    }
    assert.equal(options.headers.Authorization, "Bearer " + config.token);
    if (options.method === "POST") {
      const file = options.body.get("file");
      state.writes.push({ path, data: options.body, key: options.headers["Idempotency-Key"], content: Buffer.from(await file.arrayBuffer()) });
      state.uploaded = entry("900", file.name);
      state.entries.push(state.uploaded);
      if (state.lost) throw new Error("Response lost after filing");
      return Response.json({ Id: "900", Typ: "dokument", Betreff: file.name }, { status: 201 });
    }
    assert.equal(options.method, "GET");
    switch (path) {
      case "whoami": return Response.json({ slug: config.tenant });
      case "kunde":
      case "vertrag": return Response.json({
        data: [path === "kunde" ? state.person : state.policy],
        meta: { current_page: Number(url.searchParams.get("page")), last_page: 2 },
      });
      case "kunde/4711":
        assert.equal(url.searchParams.get("with-kommunikationen"), "1");
        return Response.json(state.person);
      case "vertrag/555": return Response.json(state.policy);
      case "kunde/4711/archiveintrag": return Response.json(state.entries);
      case "vertrag/555/dokument": return Response.json(state.entries.map((row) => ({ ...row, typ: null })));
      default: assert.fail("Unexpected Qonekto path " + path);
    }
  };
  const app = await fixture(t, { createApp: appFactory, root, config, send, level });
  const start = (session, file, user) => app.post(session, "start", { ...input, level, file, intent: "send" }, user);
  const open = async (path = customer, user) => (await app.get(path, user)).text();
  const complete = async (path) => {
    const page = await open(path);
    const session = field(page, "session");
    const file = choice(page);
    await Promise.all([start(session, file), start(session, file)]);
    const pending = await open(path);
    assert.match(pending, /Wartet auf Bestätigung/);
    const job = field(pending, "job");
    await app.post(session, "archive", { job });
    assert.equal(state.writes.length, 0);
    app.finish();
    await app.post(session, "refresh", { job });
    assert.match(await open(path), /PDF herunterladen/);
    return { job, session };
  };
  return { ...app, state, start, open, complete, send };
}

test("Qonekto tenant and operator checks precede access to AMEISE", async (t) => {
  const app = await setup(t);
  assert.equal((await app.unauthenticated()).status, 401);
  assert.equal(app.state.calls.length, 0);
  await new Qonekto(config, app.send).verifyTenant();
  await assert.rejects(new Qonekto(config, async () => Response.json({ slug: "wrong" })).verifyTenant());
  assert.throws(() => new Qonekto({ ...config, tenant: "other/tenant" }));
  const session = field(await app.open(root), "session");
  assert.equal((await app.start(session, "12345")).status, 403);
  const lookup = { type: "kunde", query: "Anna & Co" };
  assert.equal((await app.post(session, "lookup", lookup, "bob")).status, 403);
  assert.equal((await app.post(session, "lookup", lookup, "alice", "https://other.invalid")).status, 403);
  const list = await (await app.post(session, "lookup", lookup)).text();
  assert.match(list, /Anna &lt;Muster&gt;/);
  assert.match(list, /Verträge anzeigen/);
  assert.match(list, /Weiter/);
  assert.equal(app.state.calls.at(-1).searchParams.get("search"), "Anna & Co");
  const contracts = await (await app.post(session, "lookup", { type: "vertrag", customer: "4711" })).text();
  assert.match(contracts, /record=4711:555/);
  assert.match(contracts, /ABC123/);
  assert.equal(app.state.calls.at(-1).searchParams.get("kunde_id"), "4711");
  const found = await app.post(session, "lookup", { type: "vertrag", query: "ABC", page: "2" });
  assert.match(await found.text(), /Zurück/);
  assert.equal(app.state.calls.at(-1).searchParams.get("page"), "2");
  assert.equal(app.state.calls.at(-1).searchParams.get("search"), "ABC");
  assert.equal(app.state.writes.length, 0);
});

test("Display document candidates, paginate, refresh signed URLs and preview without sending", async (t) => {
  const app = await setup(t);
  app.state.entries.push({ ...entry("44", "Note"), typ: "email" }, entry("45", "Anhang.jpg"), entry("46", "BlockSign Signatur old.pdf"));
  for (let id = 100; id < 120; id++) app.state.entries.push(entry(String(id), "Police " + id));
  const html = await app.open(root + "?kunde=4711&vertrag=");
  assert.match(html, /Beratung &amp; Antrag/);
  assert.match(html, /value="customer@example.org"/);
  assert.match(html, /Weitere Dateien/);
  assert.doesNotMatch(html, /Note|Anhang.jpg|old.pdf|temporary-secret|test-qonekto-key|Police 119/);
  const second = await app.open(customer + "&files=2");
  assert.match(second, /Police 119/);
  const session = field(html, "session");
  await app.start(session, choice(second));
  await app.start(session, choice(html), "bob");
  await app.post(session, "start", { ...input, level: "qes", file: choice(html) });
  assert.equal(app.state.downloads.length, 0);
  app.state.entries[0].download_url = signed("12345", "4711", "fresh");
  const preview = await app.post(session, "start", { file: choice(html), intent: "preview" });
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
  assert.equal(app.state.downloads[0].searchParams.get("signature"), "fresh");
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

test("A PDF replaced after review under the same ID and subject cannot be sent from the form", async (t) => {
  const app = await setup(t);
  const html = await app.open(contract);
  const session = field(html, "session");
  const file = choice(html);
  const preview = await app.post(session, "start", { file, intent: "preview" });
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf);
  app.state.sourceResponse = () => new Response(confirmed);
  assert.match((await app.start(session, file)).headers.get("location"), /error=1/);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
  app.state.sourceResponse = () => new Response(pdf);
  await app.start(session, file);
  assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
});

for (const level of ["aes", "fes", "qes", "pod"]) {
  const path = level === "qes" || level === "pod" ? contract : customer;
  test(level + " · single invitation, download, internal archive and verified customer/contract association", async (t) => {
    const app = await setup(t, level);
    const { session, job } = await app.complete(path);
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.doesNotMatch(await app.open(path, "bob"), /PDF herunterladen/);
    const other = await app.open(path === customer ? contract : customer);
    assert.equal((await app.post(field(other, "session"), "pdf", { job })).status, 404);
    assert.deepEqual(Buffer.from(await (await app.post(session, "pdf", { job })).arrayBuffer()), confirmed);
    const audit = await app.post(session, "audit", { job });
    assert.equal(audit.status, level === "pod" ? 303 : 200);
    await Promise.all([app.post(session, "archive", { job }), app.post(session, "archive", { job })]);
    const html = await app.open(path);
    assert.match(html, /PDF in AMEISE über Qonekto abgelegt/);
    assert.doesNotMatch(html, /ID 900/);
    await app.post(session, "archive", { job });
    assert.equal(app.state.writes.length, 1);
    const write = app.state.writes[0];
    assert.equal(write.path, "kunde/4711/archiveintrag");
    assert.equal(write.data.get("meta[kundensichtbar]"), "0");
    assert.equal(write.data.get("zuordnung[vertrags_id]"), path === contract ? "555" : null);
    assert.equal(write.data.get("typ"), "dokument");
    assert.equal(write.data.get("file").type, "application/pdf");
    assert.equal(write.data.get("betreff"), write.data.get("file").name);
    assert.ok(write.data.get("betreff").includes(job));
    assert.match(write.key, /^[a-f0-9]{64}$/);
    assert.deepEqual(write.content, confirmed);
    assert.equal(app.state.downloads.at(-1).pathname, base + "archiveintrag/900/download");
  });
}

for (const level of ["qes", "pod"]) {
  test(level + " · a lost invitation response never triggers a second send", async (t) => {
    const loseResponse = (cfg, store, transport, crm) => createApp(cfg, store, async (...args) => {
      const result = await transport(...args);
      if (args[1].endsWith("/send") || args[1] === "/api/invite-for-sign") throw new Error("Send response lost");
      return result;
    }, crm);
    const app = await setup(t, level, loseResponse);
    const html = await app.open(contract);
    const session = field(html, "session");
    const file = choice(html);
    await app.start(session, file);
    const pending = await app.open(contract);
    assert.match(pending, /Referenz /);
    await app.start(session, file);
    if (level === "pod") {
      assert.match(await app.open(contract), /Versandstatus unklar/);
      assert.doesNotMatch(pending, /Status aktualisieren/);
    } else {
      const job = field(pending, "job");
      await app.post(session, "refresh", { job });
      assert.match(await app.open(contract), /Versand unklar/);
      app.finish();
      await app.post(session, "refresh", { job });
      assert.match(await app.open(contract), /Unterschrift bestätigt/);
    }
    assert.deepEqual(app.counts(), { uploads: 1, sent: 1 });
    assert.equal(app.state.writes.length, 0);
  });
}

test("Recover a lost upload response by reading the same private PDF without another POST", async (t) => {
  const app = await setup(t);
  const { session, job } = await app.complete(contract);
  app.state.lost = true;
  app.state.verifiedFile = pdf;
  await app.post(session, "archive", { job });
  const check = () => app.post(session, "check-archive", { job });
  await check();
  assert.match(await app.open(contract), /Ablage prüfen/);
  app.state.verifiedFile = confirmed;
  app.state.uploaded.metadaten[0].text = "1";
  await check();
  assert.match(await app.open(contract), /Ablage prüfen/);
  app.state.uploaded.metadaten[0].text = "0";
  app.state.uploaded.zuordnungen[0].id = "556";
  await check();
  assert.match(await app.open(contract), /Ablage prüfen/);
  app.state.uploaded.zuordnungen[0].id = "555";
  await check();
  assert.match(await app.open(contract), /PDF in AMEISE über Qonekto abgelegt/);
  assert.equal(app.state.writes.length, 1);
});

test("Reject a reassigned contract, ambiguous IDs and changed sources", async (t) => {
  const app = await setup(t);
  for (const q of ["?kunde=1&kunde=2", "?vertrag=555", "?record=4711&kunde=4711", "?record=1:2:3", "?record=../1"]) {
    assert.equal((await app.get(root + q)).status, 422);
  }
  const html = await app.open(root + "?kunde=4711&vertrag=555");
  const session = field(html, "session");
  app.state.policy.kunde_id = 999;
  assert.equal((await app.start(session, choice(html))).status, 422);
  app.state.policy.kunde_id = 4711;
  app.state.entries[0].betreff = "Changed";
  await app.start(session, choice(html));
  assert.equal(app.state.downloads.length, 0);
  app.state.person.ameise_id = 999;
  assert.equal((await app.get(customer)).status, 422);
  assert.equal(app.state.writes.length, 0);
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});

test("Reject incorrect download targets, bad PDFs, excessive size and failed downloads", async (t) => {
  const app = await setup(t);
  const html = await app.open();
  const session = field(html, "session");
  for (const url of [signed("12345", "1"), signed("12345").replace("team-1", "other"), signed("12345").replace("app.qonekto.de", "example.org"),
    signed("12345").replace("4102444800", "1"), signed("44"), signed("12345") + "&kunde=4711", signed("12345", "4711", "")]) {
    app.state.entries[0].download_url = url;
    await app.start(session, choice(html));
  }
  assert.equal(app.state.downloads.length, 0);
  app.state.entries[0].download_url = signed("12345");
  for (const response of [new Response("invalid"), new Response(pdf, { headers: { "Content-Length": "10485761" } }),
    Response.redirect("https://example.org/"), new Response(null, { status: 404 })]) {
    app.state.sourceResponse = () => response;
    const result = await app.start(session, choice(html));
    assert.match(result.headers.get("location"), /error=1/);
  }
  assert.deepEqual(app.counts(), { uploads: 0, sent: 0 });
});
