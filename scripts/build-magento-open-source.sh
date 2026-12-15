#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/BlockSignEsignMagento"
mkdir -p "$root/Core" build
cp -R plugins/magento-open-source/. "$root/"
cp packages/php/src/*.php "$root/Core/"
cp LICENSE "$root/"
sed 's|@CORE@|Core|g;s|@INTEGRATION@|magento-open-source|g' scripts/shop-connect.php > "$root/blocksign.php"
bash scripts/attach-connect-docs.sh "$root"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-magento-open-source.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" BlockSignEsignMagento)
