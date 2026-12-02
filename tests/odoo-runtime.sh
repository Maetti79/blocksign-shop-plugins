#!/usr/bin/env bash
set -euo pipefail
addons="$(realpath "${1:?pass the directory containing the extracted blocksign_esign module}")"
test -f "$addons/blocksign_esign/__manifest__.py"
suffix="$(date +%s)-$$"
network="blocksign-odoo-$suffix"
postgres="blocksign-postgres-$suffix"
odoo="blocksign-odoo-runtime-$suffix"
cleanup() {
  docker rm -fv "$odoo" "$postgres" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker pull postgres:16
docker pull odoo:19.0
docker network create --internal "$network" >/dev/null
docker run -d --name "$postgres" --network "$network" --network-alias db \
  -e POSTGRES_USER=odoo -e POSTGRES_PASSWORD=blocksign-test-password -e POSTGRES_DB=postgres \
  postgres:16 >/dev/null
for attempt in $(seq 1 30); do
  if docker exec "$postgres" pg_isready -h 127.0.0.1 -U odoo -d postgres >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
docker exec "$postgres" pg_isready -h 127.0.0.1 -U odoo -d postgres
timeout 240s docker run --name "$odoo" --network "$network" \
  -e HOST=db -e USER=odoo -e PASSWORD=blocksign-test-password \
  --mount "type=bind,source=$addons,target=/mnt/extra-addons,readonly" \
  odoo:19.0 --database blocksign_test --init blocksign_esign --without-demo=all \
  --test-tags /blocksign_esign --stop-after-init --max-cron-threads=0 --log-level=test
