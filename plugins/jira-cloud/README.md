# BlockSign eSign für Jira Cloud · 0.1.0

[Projektübersicht auf Deutsch](../../liesmich.md#integrationen-und-pakete) · [English overview](../../README.md#integrations-and-packages) · [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Node.js-App verbindet BlockSign mit Jira Cloud. Projektteams öffnen einen Vorgang aus einem fest konfigurierten Projekt, prüfen eine vorhandene PDF-Anlage, fordern eine Signatur oder einen Zustellnachweis mit EES, FES oder QES an und legen die bestätigte Fassung anschließend als neue, inhaltlich geprüfte Anlage am selben Vorgang ab. Das passt zu Freigaben, Abnahmen, Leistungsverzeichnissen, Nachträgen und Übergabeprotokollen.

## Voraussetzungen

1. Verwende ein eigenes technisches Atlassian-Konto mit Zugriff nur auf das benötigte Jira-Projekt. Es braucht **Browse Projects** und, für die Rückablage, **Create Attachments**; Issue Security und eingeschränkte Kommentare gelten auch über die API.
2. Erzeuge für diese interne, selbst gehostete Automatisierung ein widerrufbares Atlassian-API-Token und ermittle die unveränderliche `accountId` des Kontos über `GET /rest/api/3/myself`. Das Paket sendet E-Mail und Token als Basic-Auth, niemals das Atlassian-Passwort. Für einen öffentlich vertriebenen SaaS-/Marketplace-Dienst verlangt Atlassian stattdessen eine zentrale OAuth-2.0-3LO-App; dieses Paket sammelt keine Tokens als fremder Cloud-Dienst.
3. Erstelle einen BlockSign-eSign-API-Key. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Kopiere `.env.example`, setze die Werte und starte den Dienst hinter einem HTTPS-Reverse-Proxy mit Team-Login. Der Proxy setzt `X-BlockSign-Operator` und `X-BlockSign-Proxy-Key`; gleichnamige öffentliche Client-Header müssen überschrieben werden.

| Variable | Bedeutung |
| --- | --- |
| `JIRA_CLOUD_BASE_URL` | Exakte HTTPS-Origin des Jira-Cloud-Tenants unter `*.atlassian.net` |
| `JIRA_CLOUD_EMAIL`, `JIRA_CLOUD_API_TOKEN` | Technisches Konto und widerrufbares API-Token |
| `JIRA_CLOUD_ACCOUNT_ID` | Erwartete unveränderliche Atlassian-Konto-ID |
| `JIRA_CLOUD_PROJECT_KEY` | Fest gebundener Jira-Projektschlüssel |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-eSign-API-Key |
| `JIRA_CLOUD_PUBLIC_URL`, `JIRA_CLOUD_PROXY_SECRET` | Öffentliche Origin und 64-Hex-Geheimnis zum Reverse-Proxy |
| `JIRA_CLOUD_STORAGE_DIR`, `JIRA_CLOUD_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis |

## Ablauf und Schutzmaßnahmen

1. Öffne `/jira-cloud` und gib einen Vorgangsschlüssel des konfigurierten Projekts ein, zum Beispiel `BUILD-42`. Die App liest nur Zusammenfassung, Projekt und Anlagen; Jira wendet Projekt-, Vorgangs- und Kommentarrechte des technischen Kontos an.
2. Es erscheinen nur PDF-Anlagen bis 10 MiB. Vor dem Versand werden Vorgang, Projekt, Anlagen-ID, Dateiname, Größe, Zeitstempel und PDF-Inhalt erneut geprüft. Der offizielle Download `/rest/api/3/attachment/content/{id}?redirect=false` bleibt auf der Tenant-Origin; Zugangsdaten gelangen nicht an Weiterleitungsziele.
3. Prüfe das Original-PDF und gib die Empfängeradresse manuell ein, weil Jira-Vorgänge kein einheitliches Empfängerfeld besitzen. Eine inhaltsgebundene Vorgangs-ID verhindert identische Einladungen auch aus parallel geöffneten Seiten. Nach unklarer Versandantwort wird ausschließlich der bestehende BlockSign-Vorgang abgefragt.
4. **In Jira Cloud ablegen** lädt das bestätigte PDF als Multipart-Feld `file` mit `X-Atlassian-Token: no-check` am selben Vorgang hoch. Die App liest den Vorgang erneut, lädt genau die neue Anlage herunter und vergleicht Länge sowie SHA-256. Eine verlorene Upload-Antwort wird ohne zweite Ablage abgeglichen.

Die Integration verändert weder Vorgangsstatus, Beschreibung, Termine noch Zuständigkeiten und versendet keine E-Mail über Jira. Sie verarbeitet höchstens 100 Anlagen je Vorgang, 20 pro UI-Seite, 10 MiB pro Quelle und 16 MiB pro bestätigtem PDF. Sichere Lesezugriffe werden bei `429` oder `503` einmal mit einem kurzen gültigen `Retry-After` wiederholt.

Herstellerdokumentation: [REST API v3](https://developer.atlassian.com/cloud/jira/platform/rest/v3/) · [Anhänge lesen und hinzufügen](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-attachments/) · [Basic Auth mit API-Token](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/) · [Rate Limits](https://developer.atlassian.com/cloud/jira/platform/rate-limiting/)

## Funktionsstand

| Funktion | Stand |
| --- | --- |
| EES, FES, QES, Zustellnachweis | Implementiert |
| Einladung, Status, bestätigtes PDF, Audit-Trail | Implementiert |
| Sichere Rückablage | Neue PDF-Anlage am ursprünglichen Jira-Vorgang mit erneutem Download und SHA-256-Prüfung |
| Rechte- und Zuordnungsprüfung | Jira-Rechte, erwartete Konto-ID, fester Projektschlüssel, Vorgang und Anlagenrevision |
| Idempotenz und Schutz vor Doppelversand | Inhaltsgebundener stabiler Schlüssel, persistenter Zustand und Wiederfinden einer unbestätigten Rückablage |
| Plattformgrenze | Empfängeradresse wird manuell geprüft; API-Token-Variante nur für interne, selbst gehostete Nutzung |

## Bauen, testen und offene Live-Abnahme

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/jira-cloud/tsconfig.json
node --test tests/jira-cloud.mjs
scripts/build-record-app.sh jira-cloud
```

Die automatisierten Tests verwenden ausschließlich synthetische Daten und simulierte Jira- und BlockSign-Dienste. Sie prüfen Konto-/Projektbindung, Rechtefehler, geänderte Anlagen, EES/FES/QES, Zustellnachweis, Status, bestätigtes PDF, Audit-Trail, parallelen Doppelversandschutz und hash-geprüfte Rückablage nach verlorener Antwort.

Offen bleibt die Live-Abnahme mit einem projektbeschränkten Jira-Cloud-Testkonto und einem BlockSign-Testkonto. Dabei sind kundenspezifische Projektrollen, Issue Security, Kommentarbeschränkungen, Anlagengröße und Rückablage zu bestätigen. Es werden keine produktiven Vorgänge, E-Mails oder Unterschriften erzeugt.

## English quick guide

Configure a dedicated Jira Cloud account, immutable account ID and one fixed project key. The app reads PDFs attached to an issue, supports EES, FES, QES and proof of delivery, prevents content-identical invitations across parallel pages, and writes the confirmed PDF back to the same issue only after a SHA-256 re-download check. Recipient entry is manual. Automated tests use simulated services; live acceptance remains open.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
