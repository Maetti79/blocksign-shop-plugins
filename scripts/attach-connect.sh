#!/usr/bin/env bash
set -euo pipefail
root="$1"
id="$2"
cp packages/typescript/src/{connect,connect-cli,connect-guide}.ts "$root/packages/typescript/src/"
cp packages/typescript/src/qr-encoder.mjs "$root/packages/typescript/src/"
cp scripts/connect-app.mjs "$root/blocksign.mjs"
bash scripts/attach-connect-docs.sh "$root"
node --input-type=module - "$root" "$id" <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
const [, , root, integration] = process.argv;
const scripts = {connect:"node blocksign.mjs connect", setup:"node blocksign.mjs setup", start:"node blocksign.mjs start", blocksign:"node blocksign.mjs"};
if (integration === "nextcloud") scripts.dependencies = "npm --prefix plugins/nextcloud ci";
const {version} = JSON.parse(readFileSync("plugins/" + integration + "/package.json", "utf8"));
writeFileSync(root + "/package.json", JSON.stringify({private:true, type:"module", integration, version, scripts}, null, 2)+"\n");
JS
