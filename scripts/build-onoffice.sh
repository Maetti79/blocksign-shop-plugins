#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-onoffice"
mkdir -p "$root/plugins/onoffice" "$root/packages/typescript/src" "$root/tests" build
cp -R plugins/onoffice/src plugins/onoffice/README.md plugins/onoffice/config.example.env plugins/onoffice/package.json \
  plugins/onoffice/tsconfig.json "$root/plugins/onoffice/"
cp packages/typescript/src/{blocksign,crm-store,crm-workflow,crm-ui}.ts "$root/packages/typescript/src/"
cp packages/typescript/package.json packages/typescript/package-lock.json packages/typescript/tsconfig.json "$root/packages/typescript/"
cp tests/onoffice.mjs "$root/tests/"
cp LICENSE "$root/"
bash scripts/attach-connect.sh "$root" "onoffice"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-onoffice.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-onoffice)
