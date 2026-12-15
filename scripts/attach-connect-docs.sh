#!/usr/bin/env bash
set -euo pipefail
root="$1"
english="${2:-CONNECT.md}"
sed 's|(de/connect.md)|(CONNECT.de.md)|g' docs/connect.md > "$root/$english"
sed -e 's|(../connect-matrix.md)|(https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect-matrix.md)|g' \
    -e "s|(../connect.md)|($english)|g" docs/de/connect.md > "$root/CONNECT.de.md"
