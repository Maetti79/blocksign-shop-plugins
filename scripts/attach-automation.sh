#!/usr/bin/env bash
set -euo pipefail
root="$1"
id="$2"
packages/typescript/node_modules/.bin/tsc -p packages/typescript
mkdir -p "$root/connect"
cp packages/typescript/dist/{connect,connect-cli,connect-guide}.js "$root/connect/"
cp packages/typescript/dist/qr-encoder.mjs "$root/connect/"
echo '{"type":"module","private":true}' > "$root/connect/package.json"
printf 'import { cli } from "./connect/connect-cli.js";\nawait cli(process.argv.slice(2), "%s");\n' "$id" > "$root/blocksign.mjs"
bash scripts/attach-connect-docs.sh "$root"
if [[ "$id" == node-red ]]; then
  cp packages/typescript/dist/connect.js "$root/lib/connect.mjs"
else
  echo '{"private":true,"scripts":{"connect":"node blocksign.mjs connect","setup":"node blocksign.mjs setup"}}' > "$root/package.json"
  mkdir -p "$root/custom" "$root/connect-workflows"
  cp packages/typescript/dist/connect.js "$root/custom/connect.mjs"
  cp plugins/n8n/src/BlockSignConnect.credentials.js "$root/custom/"
  node --input-type=module - "$root" <<'JS'
import {writeFileSync} from "node:fs";
import {workflows} from "./plugins/n8n/src/workflows.mjs";
for (const [file, flow] of Object.entries(workflows)) {
  flow.name += " · Connect";
  for (const {type, parameters} of flow.nodes) {
    if (type !== "n8n-nodes-base.httpRequest") continue;
    delete parameters.genericAuthType;
    parameters.authentication = "predefinedCredentialType";
    parameters.nodeCredentialType = "blockSignConnect";
  }
  writeFileSync(process.argv[2] + "/connect-workflows/" + file,JSON.stringify(flow,null,2)+"\n");
}
JS
fi
