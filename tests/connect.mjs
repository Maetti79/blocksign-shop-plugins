import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync, chmodSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { completeUri, connect, credentialFor, fileStore, issuer } from "../packages/typescript/dist/connect.js";
const plugins = readdirSync("plugins", {withFileTypes:true}).filter(p => p.isDirectory()).map(p => p.name);
const config = JSON.parse(readFileSync(new URL("./connect-v1.json",import.meta.url)));
function mock(t, id = "lexware-office") {
  const dir = mkdtempSync(join(tmpdir(),"connect-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,"auth.json");
  const f = structuredClone(config);
  f.status.integration_id = id;
  f.manifest.integrations = {[id]:f.client};
  const store = fileStore(file);
  let ms = 100000;
  const calls = [], waits = [], errors = [];
  const deps = {now:()=>ms, wait:async n=>{ms+=n; waits.push(n);}, fetch:async (url, init)=>{
    assert.equal(init.redirect,"error");
    assert.equal(new URL(url).origin,issuer);
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === "/api/v1/connect/manifest") return Response.json(f.manifest);
    if (path === "/api/v1/connect/status") {
      assert.ok(init.headers.Authorization.startsWith("Bearer "));
      return Response.json(f.status);
    }
    assert.equal(init.body.get("client_id"),f.client.client_id);
    if (path === "/oauth/device/code") return Response.json(f.challenge);
    if (path === "/oauth/revoke") return new Response("");
    assert.equal(path,"/oauth/token");
    if (errors.length) {
      const error = errors.shift();
      if (error === "lost") throw Error();
      if (typeof error === "object") return Response.json({error:error.reason},{status:400,headers:{"retry-after":error.retry}});
      return Response.json({error},{status:400});
    }
    return Response.json(f.tokens);
  }};
  const client = connect(id,store,deps);
  return {client,file,f,calls,waits,store,errors,deps,advance:()=>{ms+=150000;}};
}
test("every plugin has one row in the Connect matrix",()=>{
  const matrix = readFileSync("docs/connect-matrix.md","utf8");
  const ids = [...matrix.matchAll(/^\| \[([a-z0-9-]+)\]\(\.\.\/plugins\//gm)].map(m=>m[1]);
  assert.deepEqual(ids.sort(),plugins.sort());
});
for (const id of plugins.filter(id=>!["openai-mcp","prestashop-checkout"].includes(id))) {
  test(id+" · simulated device approval, status, repeat setup and logout",async t=>{
    const {client,file,errors,waits,store} = mock(t,id);
    errors.push("authorization_pending","slow_down","authorization_pending");
    await client.login(data=>assert.deepEqual(data,{uri:issuer+"/connect",code:"ABCD-EFGH",seconds:120}));
    assert.deepEqual(waits,[2000,2000,7000,7000]);
    assert.equal(statSync(file).mode & 0o777,0o600);
    assert.equal((await client.status()).organization.id,7);
    await assert.rejects(client.login(()=>{}),/already_configured/);
    await client.logout();
    assert.equal(store.read(),undefined);
  });
}
for (const reason of ["access_denied","expired_token","connection_mismatch","invalid_challenge","connect_unavailable","unsupported_client"]) {
  test("fail closed · "+reason,async t=>{
    const {client,f,errors,store} = mock(t);
    if (reason === "invalid_challenge") f.challenge.verification_uri = "https://example.net";
    else if (reason === "connection_mismatch") f.status.integration_id = "other";
    else if (reason === "connect_unavailable") f.manifest.endpoints.token = "/wrong";
    else if (reason === "unsupported_client") f.client.enabled = false;
    else if (reason === "expired_token") f.challenge.expires_in=1;
    else errors.push(reason);
    await assert.rejects(client.login(()=>{}), new RegExp(reason));
    assert.equal(store.read(),undefined);
  });
}
test("rights, blocked billing and wrong tenant prevent writes",async t=>{
  const {client,f,file} = mock(t);
  await client.login(()=>{});
  f.status.scopes = f.status.scopes.filter(s=>s!=="signatures:write");
  await assert.rejects(client.credential("POST","/api/prepare"),/missing_scope/);
  assert.equal(await client.credential("POST","/api/invite-for-sign"),f.tokens.access_token);
  f.status.billing_state="past_due";
  await assert.rejects(client.credential("POST","/api/invite-for-sign"),/billing_or_rights/);
  f.status.organization.id++;
  await assert.rejects(client.status(),/connection_mismatch/);
  chmodSync(file,0o644);
  await assert.rejects(client.status(),/private_file_required/);
  assert.equal(credentialFor("ignored",{BLOCKSIGN_CONNECT_FILE:file,BLOCKSIGN_ESIGN_API_KEY:"legacy"}),"legacy");
});
test("two workers rotate once and never replay a lost response",async t=>{
  const {client,f,file,calls,advance,deps,errors} = mock(t);
  const worker = connect("lexware-office",fileStore(file),deps);
  await client.login(()=>{});
  advance();
  f.tokens.refresh_token="changed";
  await Promise.all([client.status(),worker.status()]);
  assert.equal(calls.filter(s=>s==="/oauth/token").length,2);
  advance();
  errors.push("lost");
  await assert.rejects(client.status(),/connection_failed/);
  await assert.rejects(worker.status(),/reauthorize/);
  assert.equal(calls.filter(s=>s==="/oauth/token").length,3);
});

test("logout preserves the tenant boundary for existing queues",async t=>{
  const {client,f,store} = mock(t);
  await client.login(()=>{});
  await client.logout();
  f.status.organization.id++;
  await assert.rejects(client.login(()=>{}),/connection_mismatch/);
  assert.equal(store.read(),undefined);
});

test("validate billing origin before requesting authorization and honor status headers", async t => {
  const {client, f, calls, deps, store} = mock(t);
  const original = f.manifest.billing_manage_url;
  f.manifest.billing_manage_url = original + "?secret=sensitive";
  await assert.rejects(client.login(()=>{}),/connect_unavailable/);
  assert.deepEqual(calls,["/api/v1/connect/manifest"]);
  f.manifest.billing_manage_url = original;
  await client.login(()=>{});
  const session = store.read();
  let attempts = 0;
  const poller = connect("lexware-office",store,{...deps,fetch:async(url,init)=>{
    assert.equal(url,issuer + "/api/v1/connect/status");
    assert.equal(init.method,"GET");
    attempts++;
    return Response.json(f.status,{status:[200,429,401][attempts-1],headers:{"retry-after":"47"}});
  }});
  assert.equal((await poller.pollStatus(10000)).retry_after,47);
  await assert.rejects(poller.pollStatus(10000),e=>e.message==="slow_down" && e.retryAfter===47);
  await assert.rejects(poller.pollStatus(10000),/reauthorize/);
  assert.deepEqual(store.read(),session);
});

test("matrix and CI agree on every release filename and versioned Node package",()=>{
  const workflow = readFileSync(".github/workflows/check.yml","utf8");
  const rows = readFileSync("docs/connect-matrix.md","utf8").split("\n").filter(l=>l.startsWith("| ["));
  const names = new Set();
  for (const row of rows) {
    const [,link,version,,,,,archive] = row.split("|").map(v=>v.trim());
    const id = link.split("]")[0].slice(1);
    assert.match(archive,/^blocksign-[a-z0-9-]+\.zip$/);
    assert.equal(names.has(archive),false);
    names.add(archive);
    assert.ok(workflow.includes("path: build/" + archive + "\n"),archive);
    if (readdirSync("plugins/"+id).includes("package.json")) {
      assert.equal(version,JSON.parse(readFileSync("plugins/"+id+"/package.json")).version,id);
    }
  }
  assert.equal(names.size,plugins.length);
});

test("browser code length boundaries apply before display and token polling",async t=>{
  const cases = JSON.parse(readFileSync(new URL("./connect-codes.json",import.meta.url)));
  for (const [mode,codes] of Object.entries(cases)) {
    for (const code of codes) {
      const {client,f,calls,store} = mock(t);
      const url = issuer + "/connect#code=" + encodeURIComponent(code);
      Object.assign(f.challenge,{user_code:code,verification_uri_complete:url});
      assert.equal(completeUri(code,url),mode === "direct" ? url : undefined);
      if (mode === "invalid") {
        await assert.rejects(client.login(()=>assert.fail("invalid code displayed")),/invalid_challenge/);
        assert.equal(calls.includes("/oauth/token"),false);
        assert.equal(store.read(),undefined);
      } else {
        const shown = [];
        await client.login(data=>shown.push(data));
        assert.deepEqual(shown,[{uri:issuer+"/connect",code,seconds:120,...(mode==="direct"?{complete:url}:{})}]);
      }
    }
  }
});

test("device display verifies the raw fragment and keeps all public codes out of storage",async t=>{
  const base = issuer+"/connect";
  const expected = base+"#code=F7%20P9";
  for (const complete of [expected, undefined, null, {}, base+"#code=F7+P9", base+"#code=F7 P9",
      expected+"#other", expected+"&next=1", expected+"?x=1", expected+"\n", base+"#code=F7%20P0",
      issuer+":443/connect#code=F7%20P9", issuer+"//connect#code=F7%20P9", issuer+".invalid/connect#code=F7%20P9"]) {
    const {client,f,file,errors,waits} = mock(t);
    Object.assign(f.challenge,{user_code:"F7 P9",verification_uri_complete:complete});
    errors.push({reason:"authorization_pending",retry:"9"},{reason:"slow_down",retry:"18"});
    await client.login(data=>assert.deepEqual(data,{uri:base, code:"F7 P9", seconds:120,
      ...(complete===expected?{complete:expected}:{})}));
    assert.deepEqual(waits,[2000,9000,18000]);
    assert.doesNotMatch(readFileSync(file,"utf8"),/F7|#code=|test-private/);
  }
  for (const invalid of [{user_code:"A\nB"}, {user_code:"   "}, {device_code:"ABCD-EFGH"},
      {verification_uri:base+"?invalid=1"}, {expires_in:3601}]) {
    const {client,f} = mock(t);
    Object.assign(f.challenge, invalid);
    await assert.rejects(client.login(()=>assert.fail("invalid challenge shown")),/invalid_challenge/);
  }
});
