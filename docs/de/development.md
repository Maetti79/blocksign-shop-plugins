# SDKs und Entwicklung

[Dokumentationsindex](../README.md) · [English](../en/development.md) · [Repository-Übersicht](../../liesmich.md)

## Entwicklerpakete

Das [npm-Paket für Node.js und TypeScript](../../packages/typescript/README.md) und die [Composer-Bibliothek für PHP](../../packages/php/README.md) liegen im Artefakt `blocksign-esign-sdks` unter [Check packages](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml). Lokal mit `npm --prefix packages/typescript ci` und `bash scripts/build-sdk.sh` bauen.

## Entwicklung

Der [PHP-Kern](../../packages/php) enthält den BlockSign-REST-Client und die Freigabelogik der Shop-Module. Das [TypeScript-Paket](../../packages/typescript) enthält dieselben Freigaberegeln sowie den BlockSign-Client für Shopify, onOffice, assfinet, Propstack, Pipedrive, Qonekto, JTL-Wawi, Lexware Office, ERPNext, Business Central, Personio, easyVerein, epilot und Nextcloud. Die Integrationen teilen außerdem Statuslogik und Vorgangsspeicher. [BlockSign-API-Dokumentation](https://blocksign.io/api/docs)

- PHP ab 8.1 mit `php tests/gate.php`
- Node.js 24 mit `npm --prefix packages/typescript ci` und `npm --prefix packages/typescript test`
- [Gemeinsame Vertragstests](../../tests/gate.json)

Lizenz [GPL-3.0-or-later](../../LICENSE).
