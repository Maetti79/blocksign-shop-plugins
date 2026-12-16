import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { billing, ConnectError } from "../packages/typescript/dist/connect.js";
import { billingAvailable, guideBilling, terminalQr } from "../packages/typescript/dist/connect-guide.js";

const ready = JSON.parse(readFileSync(new URL("./connect-v1.json", import.meta.url))).status;
const setup = {...ready, billing_state:"setup_required",next_action:"complete_billing_setup",can_send:false};
const debt = {...ready, billing_state:"past_due",next_action:"resolve_billing_issue",can_send:false};
function mock(next = ready) {
  const calls = {shown:0, reads:0, elapsed:0};
  const flow = {
    available:async()=>true, wait:true,
    show(url){assert.equal(url,billing);calls.shown++;},
    now:()=>calls.elapsed, pause:async ms=>{assert.equal(ms,5000);calls.elapsed+=ms;},
    status:async()=>{calls.reads++;return next;},
  };
  return {calls, flow};
}
test("terminal QR without a matching challenge only allows the two public URLs",()=>{
  for (const url of ["https://blocksign.io/connect",billing]) {
    const qr = terminalQr(url);
    assert.equal(qr.trimEnd().split("\n").length,19);
    assert.doesNotMatch(qr,/access|token|secret|device/i);
  }
  assert.equal(terminalQr(billing+"?code=private"),"");
});
test("public billing check never follows redirects or sends account credentials",async ()=>{
  for (const [status,location,allowed] of [
    [404,"",false], [200,"",true], [302,"/login",true], [303,"https://blocksign.io/login",true],
    [302,"https://elsewhere.invalid/login",false], [302,"//elsewhere.invalid",false], [401,"",false],
  ]) {
    let request;
    const ok = await billingAvailable(async (url,init)=>{
      request = {url,...init};
      return new Response("",{status,headers:{location,"content-type":"text/html; charset=utf-8"}});
    });
    assert.equal(request.url,billing);
    assert.equal(request.method,"GET");
    assert.equal(request.redirect,"manual");
    assert.equal(request.credentials,"omit");
    assert.equal(new Headers(request.headers).has("authorization"),false);
    assert.equal(ok,allowed);
  }
  assert.equal(await billingAvailable(async()=>Response.json({})),false);
  assert.equal(await billingAvailable(async()=>{throw Error();}),false);
});
test("setup and past_due both refresh only the existing installation", async()=>{
  for (const first of [setup,debt]) {
    const {calls,flow} = mock();
    const result = await guideBilling("lexware-office",first,flow);
    assert.equal(result.info,ready);
    assert.deepEqual(calls,{shown:1,reads:1,elapsed:5000});
  }
});
test("self-hosted Shopify checks BlockSign workspace billing for the authorized installation", async () => {
  const shop = { ...ready, integration_id: "shopify" };
  const { calls, flow } = mock(shop);
  const result = await guideBilling("shopify", { ...setup, integration_id: "shopify" }, flow);
  assert.equal(result.info, shop);
  assert.deepEqual(calls, {shown:1,reads:1,elapsed:5000});
});
test("blocked, wrong URL, unavailable and administrator paths do not wait",async()=>{
  for (const [id,info,action] of [
    ["qonekto",{...setup,billing_manage_url:"https://elsewhere.invalid"},"billing_page_unavailable"],
    ["qonekto",setup,"billing_page_unavailable"],
    ["qonekto",{...setup,next_action:"contact_workspace_admin"},undefined],
    ["qonekto",{...setup,billing_state:"blocked"},undefined],
    ["qonekto",{...setup,next_action:"reauthorize"},undefined],["qonekto",ready,undefined],
  ]) {
    const {calls,flow} = mock();
    flow.available=async()=>false;
    assert.equal((await guideBilling(id,{...info,integration_id:id},flow)).action,action);
    assert.equal(calls.shown+calls.reads,0);
  }
});
test("bounded wait, manual resumption and tenant change",async()=>{
  const {calls,flow} = mock(debt);
  assert.equal((await guideBilling("lexware-office",debt,flow)).action,"check_status_after_billing");
  assert.deepEqual(calls,{shown:1,reads:59,elapsed:295000});
  flow.wait=false;
  await guideBilling("lexware-office",debt,flow);
  assert.equal(calls.reads,59);
  const mismatch = mock({...ready,organization:{id:99}});
  await assert.rejects(guideBilling("lexware-office",setup,mismatch.flow),/connection_mismatch/);
});

test("honor server delays, throttling and the total wait budget", async () => {
  const {flow,calls} = mock();
  const waits = [];
  flow.pause = async ms => { waits.push(ms); calls.elapsed += ms; };
  flow.status = async remaining => {
    assert.equal(remaining, 300000 - calls.elapsed);
    if (++calls.reads === 1) throw Object.assign(new ConnectError("slow_down"),{retryAfter:31});
    if (calls.reads === 2) return {...setup,retry_after:12};
    return ready;
  };
  assert.equal((await guideBilling("lexware-office",{...setup,retry_after:9},flow)).info,ready);
  assert.deepEqual(waits,[9000,31000,12000]);
  const slow = mock();
  await guideBilling("lexware-office",{...setup,retry_after:301},slow.flow);
  assert.equal(slow.calls.reads,0);
});

test("incomplete grants, cancellation and revoked sessions never trigger another action", async () => {
  const reduced = {...setup,scopes:["documents:read"]};
  const {flow,calls} = mock(reduced);
  await guideBilling("lexware-office",reduced,flow);
  assert.equal(calls.shown,0);
  assert.equal((await guideBilling("lexware-office",setup,flow)).info,reduced);
  assert.equal(calls.reads,1);
  flow.status = async () => { throw new ConnectError("reauthorize"); };
  await assert.rejects(guideBilling("lexware-office",setup,flow),/reauthorize/);
  flow.pause = async () => { throw new Error("cancelled"); };
  await assert.rejects(guideBilling("lexware-office",setup,flow),/cancelled/);
  await assert.rejects(guideBilling("qonekto",setup,flow),/connection_mismatch/);
});

test("single scan continues in the same browser without a billing preflight or second QR",async()=>{
  for (const first of [setup,debt]) {
    const {flow,calls} = mock();
    flow.sameBrowser = true;
    flow.available = () => assert.fail("unexpected public billing request");
    flow.show = (url,state,waiting) => {
      assert.equal(url,"");
      assert.equal(state,first.billing_state);
      assert.equal(waiting,true);
      calls.shown++;
    };
    assert.deepEqual(await guideBilling(first.integration_id,first,flow),{info:ready});
    assert.deepEqual(calls,{shown:1,reads:1,elapsed:5000});
  }
});
