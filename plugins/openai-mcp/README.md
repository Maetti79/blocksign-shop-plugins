# BlockSign MCP für OpenAI

Das OpenAI-MCP-Plugin **1.0.2** verwendet den BlockSign-Server. Das zuletzt veröffentlichte Paket kann noch eine frühere Version enthalten. [OpenAI-MCP-ZIP herunterladen](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip)

Das Plugin verbindet sich über Streamable HTTP mit `https://blocksign.io/mcp` und verwendet OAuth für die Anmeldung. Die Manifestangaben setzen für den MCP-Zugang ein BlockSign-Abonnement voraus. [BlockSign](https://blocksign.io/) · [Kontakt](mailto:dennis@blocksign.io)

## PDF für eine Signatur oder einen Zustellnachweis

1. Hänge das Original-PDF aus dem Quellsystem an. Lade es mit `upload_document` hoch und verwende die erhaltene Dokument-ID für diesen Vorgang. Ein erneuter Statusabruf benötigt keinen weiteren Upload.
2. Gib die E-Mail-Adresse an. Vor- und Nachname sind optional. Wähle für eine Signatur oder einen Zustellnachweis jeweils die Stufe EES (`aes`), FES (`fes`) oder QES (`qes`). Nur Signaturen brauchen Seite ab 1 und X/Y in PDF-Punkten ab der linken oberen Ecke.
3. Für einen Zustellnachweis muss der Server `document_type=pod` und die gewählte Stufe über `signature_level` anbieten. Verwende dann `prepare_signature_request` ohne Signaturposition. Fehlt diese Möglichkeit, stoppe vor dem Versand. Eine Signatur wäre ein anderes Verfahren.
4. Prüfe den Empfänger und das Verfahren. Erst nach ausdrücklicher Freigabe mit `send_signature_request` versenden. Bei unklarer Antwort den bestehenden Vorgang prüfen.

BlockSign Billing zählt im gewählten Workspace je abgeschlossener Signatur oder bestätigter Zustellung eine Einheit. Ein PoD bleibt als Zustellnachweis gekennzeichnet. Die Verfügbarkeit der PoD-Option hängt vom veröffentlichten MCP-Server ab.

## Paket

Das ZIP enthält `plugin.json`, `mcp.json` und `assets/icon.png` im ursprünglichen Layout. Der enthaltene MCP-Endpunkt wird von BlockSign betrieben.

`scripts/build-openai-mcp.sh` baut das Paket. Die Aufnahme ins Repository stellt die Dateien und das ZIP bereit. Die Veröffentlichung in einem OpenAI-Verzeichnis ist ein eigener Vorgang.

## BlockSign Connect

Use the existing OAuth login for `https://blocksign.io/mcp`. The dedicated MCP client and audience are preserved. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
