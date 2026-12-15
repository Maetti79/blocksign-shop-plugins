# BlockSign MCP für OpenAI

Dieses Verzeichnis enthält das von BlockSign bereitgestellte OpenAI-MCP-Plugin in Version **1.0.1**. Das Manifest, die MCP-Konfiguration und das Icon entsprechen dem bereitgestellten Paket. [OpenAI-MCP-ZIP herunterladen](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip)

Das Plugin verbindet sich über Streamable HTTP mit `https://blocksign.io/mcp` und verwendet OAuth für die Anmeldung. Die Manifestangaben setzen für den MCP-Zugang ein BlockSign-Abonnement voraus. [BlockSign](https://blocksign.io/) · [Kontakt](mailto:dennis@blocksign.io)

Das ZIP enthält `plugin.json`, `mcp.json` und `assets/icon.png` im ursprünglichen Layout. Der enthaltene MCP-Endpunkt wird von BlockSign betrieben.

`scripts/build-openai-mcp.sh` baut das Paket. Die Aufnahme ins Repository stellt die Dateien und das ZIP bereit. Die Veröffentlichung in einem OpenAI-Verzeichnis ist ein eigener Vorgang.

## BlockSign Connect

Use the existing OAuth login for `https://blocksign.io/mcp`. The dedicated MCP client and audience are preserved. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
