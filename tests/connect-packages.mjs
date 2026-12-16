import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync, readFileSync, readdirSync, mkdirSync, rmSync, writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import assert from "node:assert/strict";
const work = mkdtempSync(join(tmpdir(),"blocksign-clean-"));
const apps = readdirSync("plugins").filter(id=>readdirSync("plugins/"+id).includes("tsconfig.json"));
const base = {PATH:process.env.PATH,HOME:work};
try {
  for (const id of apps) {
    const zip = "build/blocksign-esign-"+id+".zip";
    const list = execFileSync("unzip",["-Z1",zip],{encoding:"utf8"});
    assert.doesNotMatch(list,/\/(?:\.env|connection\.json|[^/]*\.app\.json|[^/]*\.sqlite|[^/]*\.pem)$/m);
    execFileSync("unzip",["-q",zip,"-d",work]);
    const cwd = join(work,"blocksign-"+id);
    const cli = spawnSync(process.execPath,["blocksign.mjs","setup","--non-interactive","--json"],{cwd,env:base,encoding:"utf8"});
    assert.equal(cli.status,2,cli.stderr);
    const setup = JSON.parse(cli.stdout);
    assert.equal(setup.next_action,"login");
    assert.ok(setup.missingSettings.length > 0, "Missing setup mapping for " + id);
    if (id === "moco") {
      assert.ok(setup.missingSettings.includes("MOCO_API_KEY"));
      assert.ok(setup.missingSettings.includes("MOCO_BASE_URL"));
    }
    if (id === "sharepoint") {
      assert.ok(setup.missingSettings.includes("SHAREPOINT_TENANT_ID"));
      assert.ok(setup.missingSettings.includes("SHAREPOINT_ARCHIVE_FOLDER_ID"));
    }
    if (id === "paperless-ngx") {
      assert.ok(setup.missingSettings.includes("PAPERLESS_NGX_API_URL"));
      assert.ok(setup.missingSettings.includes("PAPERLESS_NGX_API_TOKEN"));
    }
    if (id === "salesforce") {
      assert.ok(setup.missingSettings.includes("SALESFORCE_LOGIN_URL"));
      assert.ok(setup.missingSettings.includes("SALESFORCE_CLIENT_SECRET"));
    }
    assert.equal(cli.stderr.includes("▀"),false);
    for (const guide of ["CONNECT.md","CONNECT.de.md"]) {
      assert.match(readFileSync(join(cwd,guide),"utf8"),/npm run setup/);
    }
    const manifest = JSON.parse(readFileSync(join(cwd,"package.json")));
    assert.equal(manifest.version,JSON.parse(readFileSync("plugins/"+id+"/package.json")).version);
    assert.equal(manifest.scripts.connect,"node blocksign.mjs connect");
    assert.ok(list.includes("packages/typescript/src/qr-encoder.mjs"));
    assert.equal(manifest.scripts.setup,"node blocksign.mjs setup");
  }
  // Start the packed service with private settings and no network access to third parties.
  const cwd = join(work,"blocksign-qonekto");
  const file = join(work,"test.json");
  const config = {QONEKTO_TENANT:"test", QONEKTO_API_TOKEN:"demo",QONEKTO_PUBLIC_URL:"https://example.org",
    QONEKTO_PROXY_SECRET:"e".repeat(64),QONEKTO_STORAGE_KEY:Buffer.alloc(32,1).toString("base64"),QONEKTO_STORAGE_DIR:join(work,"data")};
  mkdirSync(config.QONEKTO_STORAGE_DIR,{mode:0o700});
  writeFileSync(file+".app.json",JSON.stringify(config),{mode:0o600});
  writeFileSync(file,JSON.stringify({format:"node-1",integration:"qonekto", access:"sample_access", installation:"test-install",
    organization:7, expires:Date.now()+180000}),{mode:0o600});
  const fixture = JSON.parse(readFileSync("tests/connect-v1.json")).status;
  fixture.integration_id = "qonekto";
  const script = resolve(work,"mock.mjs");
  writeFileSync(script,[
    'import {Server} from "node:http";',
    'globalThis.fetch = async (url,options) => {',
    ' if (options.redirect!=="error" || options.method!=="GET") throw Error("unsafe");',
    ' if (url === "https://blocksign.io/api/v1/connect/status") return Response.json('+JSON.stringify(fixture)+');',
    ' if (url !== "https://app.qonekto.de/api/test/whoami" || options.headers.Authorization!=="Bearer demo") throw Error("unexpected");',
    ' return Response.json({slug:"test"});',
    '};',
    'const listen = Server.prototype.listen;',
    'Server.prototype.listen=function(){return listen.call(this,0,"127.0.0.1",()=>{console.log("service ready");this.close();});};',
  ].join("\n"));
  const env = {...base,BLOCKSIGN_CONNECT_FILE:file,NODE_OPTIONS:"--import="+script};
  const run = (...args) => execFileSync(process.execPath,["blocksign.mjs",...args],{env,cwd,timeout:15000,encoding:"utf8"});
  const result = JSON.parse(run("test","--json"));
  assert.equal(result.provider,"verified");
  assert.equal(result.signatureReady,true);
  assert.equal(result.start,"npm start");
  for (let i=0;i<2;i++) assert.deepEqual(JSON.parse(run("setup","--json")),result);
  assert.deepEqual(JSON.parse(run("connect","--json")),result);
  assert.match(run("start"),/service ready/);
  for (const [id,dir] of Object.entries({woocommerce:"blocksign-esign",prestashop:"blocksignesign",
      shopware:"BlockSignEsign","jtl-shop":"blocksign_esign","magento-open-source":"BlockSignEsignMagento"})) {
    const archive = "build/blocksign-esign-" + id + ".zip";
    execFileSync("unzip",["-q",archive,"-d",work]);
    const cwd = join(work,dir);
    const help = JSON.parse(execFileSync("php",["blocksign.php","setup","--help","--json"],{cwd,env:base}));
    for (const flag of ["--no-qr","--no-wait"]) assert.ok(help.usage.includes(flag));
    for (const guide of ["CONNECT.md","CONNECT.de.md"]) assert.match(readFileSync(join(cwd,guide),"utf8"),/php blocksign.php setup/);
    assert.match(help.usage,/connect\|setup/);
    assert.ok(execFileSync("unzip",["-Z1",archive],{encoding:"utf8"}).includes("/QrEncoder.php"));
    const run = spawnSync("php",["blocksign.php","connect","--json","--config",join(work,id+".json")],{cwd,env:base});
    assert.equal(run.status,2,run.stderr.toString());
    assert.equal(JSON.parse(run.stdout).next_action,"login");
  }
  console.log("PASS isolated PHP shop CLIs and bilingual package guides");
  console.log("PASS setup in "+apps.length+" isolated ZIPs, Qonekto provider and service start with mock responses");
} finally {
  rmSync(work,{recursive:true,force:true});
}
