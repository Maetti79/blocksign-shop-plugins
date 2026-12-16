#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
integration="${1:-}"
case "$integration" in
  jtl-wawi|pipedrive|hubspot|salesforce|lexware-office|qonekto|erpnext|dolibarr|weclapp|moco|personio|easyverein|epilot|smartrecruiters|business-central|openproject|jira-cloud|casavi|rentman|sharepoint|paperless-ngx) ;;
  *) printf 'Usage: %s <jtl-wawi|pipedrive|hubspot|salesforce|lexware-office|qonekto|erpnext|dolibarr|weclapp|moco|personio|easyverein|epilot|smartrecruiters|business-central|openproject|jira-cloud|casavi|rentman|sharepoint|paperless-ngx>\n' "$0" >&2; exit 2 ;;
esac
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
root="$staging/blocksign-$integration"
plugin="plugins/$integration"
mkdir -p "$root/$plugin" "$root/packages/typescript/src" "$root/tests" build
cp -R "$plugin/src" "$plugin/README.md" "$plugin/package.json" "$plugin/tsconfig.json" "$root/$plugin/"
if [[ -f "$plugin/.env.example" ]]; then
  cp "$plugin/.env.example" "$root/$plugin/"
fi
cp packages/typescript/src/{blocksign,crm-store,crm-workflow,crm-ui,record-api,record-app}.ts "$root/packages/typescript/src/"
cp packages/typescript/{package.json,package-lock.json,tsconfig.json} "$root/packages/typescript/"
cp "tests/$integration.mjs" tests/record-app-fixture.mjs "$root/tests/"
cp LICENSE "$root/"
bash scripts/attach-connect.sh "$root" "$integration"
find "$staging" -mindepth 1 -type d -exec chmod 755 {} +
find "$staging" -type f -exec chmod 644 {} +
archive="$PWD/build/blocksign-esign-$integration.zip"
rm -f "$archive"
(cd "$staging" && zip -q -r "$archive" "blocksign-$integration")
