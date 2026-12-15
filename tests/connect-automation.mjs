import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { randomBytes } from "node:crypto";

const [n8n, red] = process.argv.slice(2).map(p=>resolve(p));
for (const dir of [n8n,red]) {
  const help = execFileSync(process.execPath,[join(dir,"blocksign.mjs"),"setup","--help","--json"]);
  assert.ok(JSON.parse(help).usage.includes("connect|setup"));
  assert.equal(JSON.parse(readFileSync(join(dir,"package.json"))).scripts.connect,"node blocksign.mjs connect");
  assert.ok(readdirSync(join(dir,"connect")).includes("qr-encoder.mjs"));
  assert.equal(JSON.parse(readFileSync(join(dir,"package.json"))).scripts.setup,"node blocksign.mjs setup");
  assert.match(readFileSync(join(dir,"CONNECT.de.md"),"utf8"),/npm run setup/);
}
const root = mkdtempSync(join(tmpdir(),"connect-automation-"));
try {
  const { BlockSignConnect } = await import(join(n8n, "custom/BlockSignConnect.credentials.js"));
  const client = new BlockSignConnect();
  const file = join(root,"auth.json");
  process.env.BLOCKSIGN_CONNECT_FILE = file;
  const profile = process.env.BLOCKSIGN_N8N_PROFILE = randomBytes(32).toString("hex");
  const session = {format:"node-1",integration:"n8n",access:"sample_access",organization:7,
    installation:"test-install",expires:Date.now()+180_000};
  writeFileSync(file, JSON.stringify(session), {mode:0o600});
  const url = "https://blocksign.io/api/v1/signature-requests/123";
  await assert.rejects(client.authenticate({}, {url}));
  await assert.rejects(client.authenticate({profile}, {url:"https://example.net/api/v1/documents"}));
  const result = await client.authenticate({profile}, {url});
  assert.equal(result.headers.Authorization,"Bearer sample_access");
  assert.equal(result.followRedirect,false);
  const variants = readdirSync(join(n8n,"connect-workflows"));
  assert.equal(variants.length,3);
  for (const name of variants) {
    const raw = readFileSync(join(n8n,"connect-workflows",name),"utf8");
    assert.doesNotMatch(raw,/Authorization|Bearer |"credentials":|refresh_token|device_code/i);
    const nodes = JSON.parse(raw).nodes.filter(n=>n.type.endsWith(".httpRequest"));
    assert.ok(nodes.length);
    for (const node of nodes) {
      assert.equal(node.parameters.nodeCredentialType,client.name);
      assert.equal(node.parameters.options.redirect.redirect.followRedirects,false);
    }
  }
  session.integration = "node-red";
  writeFileSync(file,JSON.stringify(session));
  const {credentialFor} = await import(join(red,"lib/connect.mjs"));
  const {createClient} = await import(join(red,"lib/client.js"));
  const request = createClient(credentialFor("node-red",{BLOCKSIGN_CONNECT_FILE:file}),{
    fetch: async (_url, init)=>{
      assert.equal(init.headers.Authorization,"Bearer sample_access");
      return Response.json({ok:true});
    },
  });
  assert.equal((await request("GET","/api/v1/test")).ok,true);
  console.log("PASS n8n private credential, workflow exports and packaged Node-RED transport");
} finally {
  rmSync(root,{recursive:true,force:true});
}
