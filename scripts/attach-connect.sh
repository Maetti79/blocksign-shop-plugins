#!/usr/bin/env bash
set -euo pipefail
root="$1"
id="$2"
cp packages/typescript/src/{connect,connect-cli}.ts "$root/packages/typescript/src/"
cp scripts/connect-app.mjs "$root/blocksign.mjs"
cp docs/connect.md "$root/CONNECT.md"
node --input-type=module - "$root" "$id" <<'JS'
import {writeFileSync} from "node:fs";
const [, , root, integration] = process.argv;
const scripts = {setup:"node blocksign.mjs setup", start:"node blocksign.mjs start", blocksign:"node blocksign.mjs"};
if (integration === "nextcloud") scripts.dependencies = "npm --prefix plugins/nextcloud ci";
writeFileSync(root + "/package.json", JSON.stringify({private:true, type:"module", integration, scripts}, null, 2)+"\n");
JS
