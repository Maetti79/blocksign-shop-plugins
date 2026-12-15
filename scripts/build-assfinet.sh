#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-assfinet"
mkdir -p "$root/plugins/assfinet" "$root/packages/typescript/src" "$root/tests" build
cp -R plugins/assfinet/src plugins/assfinet/README.md plugins/assfinet/config.example.env plugins/assfinet/package.json \
  plugins/assfinet/tsconfig.json "$root/plugins/assfinet/"
cp packages/typescript/src/{blocksign,crm-store,crm-workflow,crm-ui}.ts "$root/packages/typescript/src/"
cp packages/typescript/package.json packages/typescript/package-lock.json packages/typescript/tsconfig.json "$root/packages/typescript/"
cp tests/assfinet.mjs "$root/tests/"
cp LICENSE "$root/"
bash scripts/attach-connect.sh "$root" "assfinet"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-assfinet.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-assfinet)
