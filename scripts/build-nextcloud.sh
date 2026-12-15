#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-nextcloud"
mkdir -p "$root/plugins/nextcloud" "$root/packages/typescript/src" "$root/tests" build
cp -R plugins/nextcloud/src plugins/nextcloud/README.md plugins/nextcloud/config.example.env \
  plugins/nextcloud/package.json plugins/nextcloud/package-lock.json plugins/nextcloud/tsconfig.json "$root/plugins/nextcloud/"
cp packages/typescript/src/{blocksign,crm-store,crm-workflow,crm-ui}.ts "$root/packages/typescript/src/"
cp packages/typescript/{package.json,package-lock.json,tsconfig.json} "$root/packages/typescript/"
cp tests/nextcloud.mjs "$root/tests/"
cp LICENSE "$root/"
bash scripts/attach-connect.sh "$root" "nextcloud"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-nextcloud.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-nextcloud)
