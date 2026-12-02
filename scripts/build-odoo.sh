#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
addon="$staging/blocksign_esign"
mkdir -p "$addon" build
cp -R plugins/odoo/blocksign_esign/. "$addon/"
cp LICENSE plugins/odoo/README.md "$addon/"
find "$addon" -type d -name __pycache__ -prune -exec rm -rf {} +
find "$addon" -type d -exec chmod 755 {} +
find "$addon" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-odoo.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign_esign)
