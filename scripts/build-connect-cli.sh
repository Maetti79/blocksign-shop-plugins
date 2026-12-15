#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p build "$stage/js" "$stage/php"
cp packages/cli-node/{package.json,blocksign.mjs} LICENSE "$stage/js/"
cp -R packages/cli-php/{bin,composer.json} LICENSE "$stage/php/"
for dest in "$stage/js" "$stage/php"; do cp docs/connect.md "$dest/README.md"; done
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
(cd "$stage/php" && zip -q -X "$out/blocksign-cli-$version.zip" composer.json LICENSE README.md bin/blocksign)
