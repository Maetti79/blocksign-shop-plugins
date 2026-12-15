#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-node-red"
mkdir -p "$root" build
cp -R plugins/node-red/lib plugins/node-red/nodes plugins/node-red/examples "$root/"
bash scripts/attach-automation.sh "$root" node-red
license=LICENSE
if [[ ! -f "$license" && -f ../LICENSE ]]; then license=../LICENSE; fi
cp plugins/node-red/package.json plugins/node-red/README.md "$license" "$root/"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-node-red.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-node-red)
