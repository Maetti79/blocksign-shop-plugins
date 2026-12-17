# BlockSign eSign für HubSpot · 0.1.3

[Projektübersicht auf Deutsch](../../liesmich.md#integrationen-und-pakete) · [English overview](../../README.md#integrations-and-packages) · [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Team-App liest PDF-Anhänge aus Notizen eines HubSpot-Deals. Mitarbeitende wählen den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES), senden die BlockSign-Einladung und aktualisieren den Status in der App. Nach Abschluss stehen bestätigtes PDF und bei Signaturen der Audit-Trail bereit. Das bestätigte PDF kann als **private HubSpot-Datei** hochgeladen und über eine neue Notiz wieder demselben Deal zugeordnet werden.

Die App prüft Deal-, Notiz- und Dateizuordnung vor dem Versand und erneut vor der Rückablage. Das Original-PDF kann vor dem Versand geprüft werden; der Versand ist an Datensatz, Dateiinhalt, Empfänger und Signaturposition gebunden. Dadurch erzeugen auch zwei getrennt geöffnete Seiten nur eine Einladung. Eine Ablage gilt erst als bestätigt, wenn Notiz, Deal, Dateiname und SHA-256-Inhalt übereinstimmen. Lokale, verschlüsselte Zustände verhindern Doppelversand; bei **Versand unklar** wird nur der bestehende BlockSign-Vorgang abgefragt.

## Einrichtung

1. Entpacke das ZIP und installiere Node.js 24. Richte einen dauerhaften Prozess und ein privates Datenverzeichnis ein.
2. Schütze die App mit einem HTTPS-Reverse-Proxy und Team-Login. Der Proxy setzt `X-BlockSign-Operator` aus der geprüften Identität und überschreibt `X-BlockSign-Proxy-Key` mit dem gemeinsamen Geheimnis. Der Node-Port bleibt intern.
3. Erstelle in HubSpot unter **Settings → Integrations → Service Keys** einen eigenen Service Key und notiere die numerische Portal-ID. HubSpot empfiehlt Service Keys seit 2026 für neue system-to-system integrations; bereits vorhandene private-app tokens funktionieren weiterhin als Bearer-Token. Aktiviere nur Lesezugriff auf Kontoinformationen, Deals und Kontakte sowie Lese-/Schreibzugriff auf Notizen und Dateien. Für als sensibel markierte Anhänge ist zusätzlich HubSpots Berechtigung `FILE_MANAGER_SENSITIVE_ACCESS` erforderlich. Die sichtbaren granularen Berechtigungsnamen hängen von der im Portal aktiven Plattformversion ab. [Service Keys](https://developers.hubspot.com/changelog/service-keys) · [HubSpot authentication change](https://developers.hubspot.com/changelog/legacy-private-app-creation-sunset)
4. Konfiguriere die Dienstumgebung anhand von `.env.example`.

| Variable | Wert |
| --- | --- |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-API-Key |
| `HUBSPOT_ACCESS_TOKEN` | HubSpot Service Key oder bestehendes private-app access token |
| `HUBSPOT_PORTAL_ID` | Erwartete numerische Portal-ID; die App verweigert andere Konten |
| `HUBSPOT_PUBLIC_URL` | Öffentliche HTTPS-Origin, z. B. `https://esign.example.org` |
| `HUBSPOT_PROXY_SECRET` | 32 zufällige Bytes in Hex, z. B. aus `openssl rand -hex 32` |
| `HUBSPOT_STORAGE_DIR` | Dauerhaftes, nur für den Dienst lesbares Datenverzeichnis |
| `HUBSPOT_STORAGE_KEY` | 32 zufällige Bytes in Base64, z. B. aus `openssl rand -base64 32` |
| `HOST`, `PORT` | Optional, Standard `127.0.0.1:3000` |

```sh
npm --prefix plugins/hubspot start
```

Öffne `/hubspot?record=123` mit der numerischen HubSpot-Deal-ID. Bei genau einem verknüpften Kontakt mit gültiger E-Mail-Adresse wird der Empfänger vorausgefüllt; bei keinem oder mehreren Kontakten muss die berechtigte Person ihn bestätigen und manuell eintragen. Die App verarbeitet direkt an Deal-Notizen angehängte PDFs bis 10 MiB. Zurückgeschriebene PDFs sind privat und liegen unter `/BlockSign/Deals/<Deal-ID>` im HubSpot File Manager.

Aus Sicherheits- und Lastgründen akzeptiert ein Deal höchstens 100 verknüpfte Notizen und 100 Dateianhänge. PDF-Bytes werden über HubSpots authentifizierten File-Manager-Download geladen; der Service Key verlässt `api.hubapi.com` nicht. `429` und `503` werden bei sicheren Lesezugriffen einmal gemäß `Retry-After` wiederholt.

Die Integration ist auf die stabile HubSpot-API-Version `2026-09` festgelegt. Nur der von HubSpot neu dokumentierte direkte Datei-Download verwendet den herstellerseitig vorgegebenen Pfad `/v3/files/{fileId}/download`. Herstellerdokumentation: [Deals API](https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals) · [Notes API](https://developers.hubspot.com/docs/api-reference/latest/crm/objects/notes) · [Files API](https://developers.hubspot.com/docs/api-reference/latest/files/guide)

## English quick guide

Deploy the Node.js 24 service behind an authenticated HTTPS reverse proxy, create a scoped HubSpot Service Key, copy `.env.example`, and open `/hubspot?record=<deal-id>`. The app selects PDFs attached to notes on that deal, sends one BlockSign invitation, polls its status, downloads the confirmed evidence and can write it back as a private file attached to a new note on the same deal. Deal, note, file name and SHA-256 content are verified before filing is marked complete.

## Paket testen

```sh
packages/typescript/node_modules/.bin/tsc -p plugins/hubspot/tsconfig.json
node --test tests/hubspot.mjs
scripts/build-record-app.sh hubspot
unzip -q build/blocksign-esign-hubspot.zip -d build/package-test
node --test build/package-test/blocksign-hubspot/tests/hubspot.mjs
```

Die Tests verwenden ausschließlich synthetische Daten und simulierte HubSpot-/BlockSign-Dienste. Die Live-Abnahme mit einem freigeschalteten HubSpot-Konto und echten Service-Key-Berechtigungen ist offen. Es werden keine Marketplace-App, Webhooks oder produktiven Aktionen vorausgesetzt.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)

HubSpot ist im Connect-Manifest aktiviert. Prüfe die tatsächlich gewährten Rechte beim Setup. Ein vorhandener serverseitiger API-Key hat Vorrang.
