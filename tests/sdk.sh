#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
repo="$PWD"
version="$(node -p "require('./packages/typescript/package.json').version")"
archive="$repo/build/blocksign-esign-core-$version"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
composer validate --strict
composer validate --strict packages/php/composer.json
unzip -tq "$archive.zip"
mkdir "$work/artifacts"
cp "$archive.zip" "$work/artifacts/"
cd "$work"
npm install --offline --ignore-scripts --no-audit --no-fund --no-save "$archive.tgz"
cp "$repo/tests/sdk.mjs" .
node sdk.mjs
export COMPOSER_DISABLE_NETWORK=1
composer init --no-interaction --name=example/consumer
composer config repositories.local artifact "$work/artifacts"
composer config repositories.packagist.org false
composer require --no-plugins --no-scripts --no-interaction "blocksign/esign-core:$version"
php "$repo/tests/sdk.php"
