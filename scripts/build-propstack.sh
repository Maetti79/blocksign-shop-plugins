#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-propstack"
mkdir -p "$root/plugins/propstack/src" "$root/packages/typescript/src" "$root/tests" build
cp plugins/propstack/src/{propstack,server}.ts "$root/plugins/propstack/src/"
cp plugins/propstack/{README.md,package.json,tsconfig.json,.env.example} "$root/plugins/propstack/"
cp packages/typescript/src/{blocksign,crm-store,crm-workflow,crm-ui}.ts "$root/packages/typescript/src/"
cp packages/typescript/package.json packages/typescript/package-lock.json packages/typescript/tsconfig.json "$root/packages/typescript/"
cp tests/propstack.mjs "$root/tests/"
cp LICENSE plugins/propstack/README.md "$root/"
bash scripts/attach-connect.sh "$root" "propstack"
# Stable ZIP timestamps, file modes and order for identical source trees.
export TZ=UTC LC_ALL=C
find "$root" -type f -exec chmod 644 {} + -exec touch -t 198001010000 {} +
archive=blocksign-esign-propstack.zip
(cd "$staging" && find blocksign-propstack -type f | sort | zip -X -q "$archive" -@)
unzip -tq "$staging/$archive"
mv "$staging/$archive" "build/$archive"
