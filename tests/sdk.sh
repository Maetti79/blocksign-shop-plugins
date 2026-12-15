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
cli="$repo/build/blocksign-cli-$(node -p "require('./packages/cli-node/package.json').version")"
composer validate --strict packages/cli-php/composer.json
cp "$archive.zip" "$cli.zip" "$work/artifacts/"
cd "$work"
npm install --offline --ignore-scripts --no-audit --no-fund --no-save "$archive.tgz" "$cli.tgz"
node_modules/.bin/blocksign setup --help --json | grep -q usage
cp "$repo/tests/sdk.mjs" .
node sdk.mjs
export COMPOSER_DISABLE_NETWORK=1
composer init --no-interaction --name=example/consumer
composer config repositories.local artifact "$work/artifacts"
composer config repositories.packagist.org false
composer require --no-plugins --no-scripts --no-interaction "blocksign/esign-core:$version" blocksign/cli
vendor/bin/blocksign setup --help --json | grep -q usage
php "$repo/tests/sdk.php"
