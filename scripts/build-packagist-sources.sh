#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/build-woocommerce.sh
scripts/build-prestashop.sh
scripts/build-prestashop-checkout.sh
scripts/build-shopware.sh
scripts/build-jtl-shop.sh

output="$PWD/build/packagist"
rm -rf "$output"
mkdir -p "$output"

extract_package() {
    local archive="$1"
    local package_root="$2"
    local repository="$3"
    local staging
    staging="$(mktemp -d)"
    unzip -q "$archive" -d "$staging"
    mv "$staging/$package_root" "$output/$repository"
    rmdir "$staging"
    test -f "$output/$repository/composer.json"
    test -f "$output/$repository/LICENSE"
}

extract_package "$PWD/build/blocksign-esign-shopware.zip" BlockSignEsign blocksign-shopware-esign
extract_package "$PWD/build/blocksign-esign-woocommerce.zip" blocksign-esign blocksign-woocommerce-esign
extract_package "$PWD/build/blocksign-esign-prestashop.zip" blocksignesign blocksign-prestashop-esign
extract_package "$PWD/build/blocksign-checkout-prestashop.zip" blocksigncheckout blocksign-prestashop-checkout
extract_package "$PWD/build/blocksign-esign-jtl-shop.zip" blocksign_esign blocksign-jtl-shop-esign

find "$output" -type f -name composer.json -print0 | while IFS= read -r -d '' manifest; do
    node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$manifest"
done
