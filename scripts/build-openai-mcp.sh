#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
archive="$PWD/build/blocksign-mcp-openai.zip"
rm -f "$archive"
(cd plugins/openai-mcp && zip -q "$archive" plugin.json mcp.json assets/icon.png)
