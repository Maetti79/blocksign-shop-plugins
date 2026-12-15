#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
version="$(node -p "require('./packages/typescript/package.json').version")"
archive="blocksign-esign-core-$version"
(
  cd packages/typescript
  npm pack --pack-destination "$stage"
)
mkdir -p "$stage/php/src"
cp LICENSE packages/php/README.md "$stage/php/"
cp packages/php/src/*.php "$stage/php/src/"
node --input-type=module - "$stage/php/composer.json" "$version" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import { deepStrictEqual } from 'node:assert';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const manifest = json('packages/php/composer.json');
const root = json('composer.json');
deepStrictEqual(root, { ...manifest, autoload: { 'psr-4': { 'BlockSign\\ESign\\': 'packages/php/src/' } } });
deepStrictEqual(manifest.autoload, { 'psr-4': { 'BlockSign\\ESign\\': 'src/' } });
writeFileSync(process.argv[2], JSON.stringify({ ...manifest, version: process.argv[3] }, null, 2) + '\n');
JS
(
  cd "$stage/php"
  zip -q -X "../$archive.zip" composer.json LICENSE README.md src/*.php
)
cp "$stage/$archive.tgz" "$stage/$archive.zip" build/
bash scripts/build-connect-cli.sh
