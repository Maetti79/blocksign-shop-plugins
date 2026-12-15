#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-n8n"
mkdir -p "$root" build
cp -R plugins/n8n/workflows plugins/n8n/README.md LICENSE "$root/"
bash scripts/attach-automation.sh "$root" n8n
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-n8n.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-n8n)
