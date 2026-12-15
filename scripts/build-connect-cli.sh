#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p build "$stage/js" "$stage/php"
cp packages/cli-node/{package.json,blocksign.mjs} LICENSE "$stage/js/"
cp -R packages/cli-php/{bin,composer.json} LICENSE "$stage/php/"
for dest in "$stage/js" "$stage/php"; do
  bash scripts/attach-connect-docs.sh "$dest" README.md
done
out="$PWD/build"
(cd "$stage/js" && npm pack --ignore-scripts --pack-destination "$out")
node --input-type=module - "$stage/php/composer.json" <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
const name = process.argv[2];
const php = JSON.parse(readFileSync(name));
php.version = JSON.parse(readFileSync("packages/cli-node/package.json")).version;
writeFileSync(name,JSON.stringify(php,null,2));
JS
version=$(node -p "require('./packages/cli-node/package.json').version")
rm -f "$out/blocksign-cli-$version.zip"
(cd "$stage/php" && zip -q -X "$out/blocksign-cli-$version.zip" composer.json LICENSE README.md CONNECT.de.md bin/blocksign)
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
const version = dir => JSON.parse(readFileSync("packages/"+dir+"/package.json")).version;
const cli = version("cli-node"), core = version("typescript");
const hashes = {};
for (const name of ["blocksign-cli-"+cli,"blocksign-esign-core-"+core]) {
  for (const ext of [".zip",".tgz"]) {
    const file = name+ext;
    hashes[file] = createHash("sha256").update(readFileSync("build/"+file)).digest("hex");
  }
}
writeFileSync("build/blocksign-versions.json",JSON.stringify({cli,core,hashes},null,2)+"\n");
JS
