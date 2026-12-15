#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
mkdir -p "$staging/blocksign-esign/core" build
cp plugins/woocommerce/{blocksign-esign.php,admin-document-library.php,admin-signature-test.php,composer.json,README.md,readme.txt} LICENSE "$staging/blocksign-esign/"
cp packages/php/src/*.php "$staging/blocksign-esign/core/"
sed 's|@CORE@|core|g;s|@INTEGRATION@|woocommerce|g' scripts/shop-connect.php > "$staging/blocksign-esign/blocksign.php"
bash scripts/attach-connect-docs.sh "$staging/blocksign-esign"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-woocommerce.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" blocksign-esign)
