# BlockSign eSign für weclapp · 0.1.0

[Projektübersicht auf Deutsch](../../liesmich.md#integrationen-und-pakete) · [English overview](../../README.md#integrations-and-packages) · [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Node.js-App verbindet BlockSign mit weclapp API v2. Teams öffnen ein aktives Angebot, prüfen dessen aktuelles PDF, fordern eine Signatur oder einen Zustellnachweis mit EES, FES oder QES an und legen die bestätigte Fassung anschließend als neues, inhaltlich verifiziertes Dokument am selben Angebot ab. Die App akzeptiert, versendet oder bucht keine weclapp-Belege.

## Voraussetzungen

1. Verwende einen eigenen weclapp-Benutzer mit Leserechten für Angebote und Kunden sowie Lese-/Anlagerechten für Dokumente. Der persönliche API-Token übernimmt exakt dessen Rechte; ein neu erzeugter Token macht frühere Tokens ungültig. Die API ist laut Preismodell nur in passenden ERP-Tarifen verfügbar.
2. Kopiere die exakte Tenant-URL aus weclapp, zum Beispiel `https://firma.weclapp.com/webapp/api/v2/`, und erzeuge den Token unter **Meine Einstellungen > API**. Nutze keinen Administrator, wenn die Rolle enger zugeschnitten werden kann.
3. Erstelle einen BlockSign-eSign-API-Key. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Kopiere `.env.example`, setze die Werte und starte den Dienst hinter einem HTTPS-Reverse-Proxy mit Team-Login. Der Proxy setzt `X-BlockSign-Operator` und `X-BlockSign-Proxy-Key`; gleichnamige öffentliche Client-Header müssen überschrieben werden.

| Variable | Bedeutung |
| --- | --- |
| `WECLAPP_API_URL` | Exakte v2-API-URL des weclapp-Tenants unter `*.weclapp.com` |
| `WECLAPP_API_TOKEN` | Token eines dedizierten, rollenbeschränkten weclapp-Benutzers |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-eSign-API-Key |
| `WECLAPP_PUBLIC_URL`, `WECLAPP_PROXY_SECRET` | Öffentliche Origin und 64-Hex-Geheimnis zum Reverse-Proxy |
| `WECLAPP_STORAGE_DIR`, `WECLAPP_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis |

## Ablauf und Schutzmaßnahmen

1. Öffne `/weclapp` und wähle ein Angebot oder gib dessen numerische ID ein. Die App liest nur aktive, nicht als Vorlage markierte Angebote. weclapp prüft bei jedem Zugriff die Rollen des Token-Benutzers.
2. Als Quelle dient ausschließlich `GET /quotation/id/{id}/downloadLatestQuotationPdf`. Vor und nach dem Download werden Angebots-ID, Kunde, Belegnummer, interne Version, Angebotsversion und Änderungszeit geprüft. Das PDF muss die BlockSign-Grenzen und die PDF-Strukturprüfung bestehen.
3. Ist am Angebot genau eine gültige Empfängeradresse hinterlegt, wird sie zur ausdrücklichen Prüfung vorbelegt; bei keiner oder mehreren Adressen bleibt das Feld leer. Eine inhaltsgebundene Vorgangs-ID verhindert identische Einladungen auch aus parallel geöffneten Seiten. Nach unklarer Versandantwort wird nur der bestehende BlockSign-Vorgang abgefragt.
4. **Bestätigtes PDF in weclapp ablegen** nutzt den offiziellen Dokument-Upload mit `entityName=quotation` und der unveränderten Angebots-ID. Die App liest die Dokumentliste dieses Angebots erneut, lädt genau das neue PDF herunter und vergleicht Länge und SHA-256. Eine verlorene Upload-Antwort wird anhand Name, Zuordnung und Inhalt abgeglichen, ohne ein zweites Dokument anzulegen.

Die Integration verändert weder Angebotsstatus, Positionen, Preise, Empfänger noch Kundenstammdaten und löst keine weclapp-E-Mail aus. Quell-PDFs sind auf 10 MiB, bestätigte PDFs auf 16 MiB und die sichere Dokumentsuche auf 1.000 Dokumente je Angebot begrenzt. Lesezugriffe werden nach weclapps warteschlangenbasiertem Lastmanagement bei HTTP 429 höchstens einmal nach kurzer Wartezeit wiederholt.

Herstellerdokumentation: [API v2 und OpenAPI](https://www.weclapp.com/api/) · [OpenAPI-v2-Spezifikation](https://www.weclapp.com/api/openapi_v2.yaml) · [API-Zugang und Benutzerrechte](https://doc.weclapp.com/knowledgebase/gibt-es-eine-api-zu-weclapp/) · [API-v2-Changelog](https://www.weclapp.com/api/changelogV2.html)

## Funktionsstand

| Funktion | Stand |
| --- | --- |
| EES, FES, QES, Zustellnachweis | Implementiert |
| Einladung, Status, bestätigtes PDF, Audit-Trail | Implementiert |
| Sichere Rückablage | Neues PDF-Dokument am ursprünglichen Angebot; erneuter Download und SHA-256-Prüfung |
| Rechte- und Zuordnungsprüfung | Tenant, Token-Benutzerrechte, aktives Angebot, Kunde, Angebotsrevision und Dokumentzuordnung |
| Idempotenz und Schutz vor Doppelversand | Inhaltsgebundener stabiler Schlüssel, persistenter Zustand und Wiederfinden einer unbestätigten Rückablage |
| Plattformgrenze | Persönlicher API-Token statt OAuth; API nur in geeigneten weclapp-ERP-Tarifen |

## Bauen, testen und offene Live-Abnahme

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/weclapp/tsconfig.json
node --test tests/weclapp.mjs
scripts/build-record-app.sh weclapp
```

Die automatisierten Tests verwenden ausschließlich synthetische Daten und simulierte weclapp- und BlockSign-Dienste. Sie prüfen Tenant- und Rechtebindung, Angebots-/Kundenzuordnung, geänderte PDFs, EES/FES/QES, Zustellnachweis, Status, bestätigtes PDF, Audit-Trail, parallelen Doppelversandschutz und hash-geprüfte Rückablage nach verlorener Antwort.

Offen bleibt die Live-Abnahme mit einem rollenbeschränkten weclapp-Testbenutzer und einem BlockSign-Testkonto. Dabei sind Tarif/API-Freischaltung, Rollen, Tenant-spezifische Formularvarianten, Empfängerfelder, Dokumentgröße und Rückablage zu bestätigen. Es werden keine produktiven Angebote, E-Mails oder Unterschriften erzeugt.

## English quick guide

Configure the exact weclapp v2 tenant URL and a dedicated, least-privilege user's API token. The app reads the latest PDF of an active quotation, supports EES, FES, QES and proof of delivery, prevents content-identical invitations across parallel pages, and uploads the confirmed PDF as a new document assigned to the same quotation only after a SHA-256 re-download check. It never accepts, books or emails a weclapp record. Automated tests use simulated services; live acceptance remains open.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
