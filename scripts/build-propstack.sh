#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-propstack"
mkdir -p "$root/plugins/propstack" "$root/packages/typescript/src" "$root/tests" build
cp -R plugins/propstack/src plugins/propstack/README.md plugins/propstack/package.json \
  plugins/propstack/tsconfig.json "$root/plugins/propstack/"
cp packages/typescript/src/{blocksign,crm-store,crm-workflow,crm-ui}.ts "$root/packages/typescript/src/"
cp packages/typescript/package.json packages/typescript/package-lock.json packages/typescript/tsconfig.json "$root/packages/typescript/"
cp tests/propstack.mjs "$root/tests/"
cp LICENSE "$root/"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-propstack.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-propstack)
