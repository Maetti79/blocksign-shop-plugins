#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
mkdir -p "$staging/blocksign_esign/core" build
cp -R plugins/jtl-shop/. "$staging/blocksign_esign/"
cp LICENSE "$staging/blocksign_esign/"
cp packages/php/src/*.php "$staging/blocksign_esign/core/"
sed 's|@CORE@|core|g;s|@INTEGRATION@|jtl-shop|g' scripts/shop-connect.php > "$staging/blocksign_esign/blocksign.php"
bash scripts/attach-connect-docs.sh "$staging/blocksign_esign"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-jtl-shop.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign_esign)
