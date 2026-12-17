# BlockSign eSign für Microsoft Dynamics 365 Business Central · 0.2.2

[Projektübersicht auf Deutsch](../../liesmich.md#erp-integrationen) · [English overview](../../README.md#erp-integrations) · [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Node.js-App listet Verkaufsangebote des konfigurierten Business-Central-Unternehmens. Mitarbeitende prüfen das aktuell von Business Central erzeugte Angebots-PDF, fordern über BlockSign eine Signatur oder einen Zustellnachweis mit EES, FES oder QES an und legen die bestätigte Fassung anschließend als neue Dokumentanlage am selben Angebot ab.

## Voraussetzungen

1. Registriere eine einzelne Microsoft-Entra-Anwendung für den Business-Central-Mandanten und erteile ihr für die Business-Central-API die **Application Permission `API.ReadWrite.All`** mit Adminzustimmung. Hinterlege dieselbe Client-ID unter **Microsoft Entra Applications** in Business Central, aktiviere sie und weise nur die benötigten Objekt- und Unternehmensrechte für Verkaufsangebote, deren PDF-Ausgabe und Dokumentanlagen zu. Anwendungen können und sollen laut Microsoft nicht den Berechtigungssatz `SUPER` erhalten. [Service-to-Service-Authentifizierung](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/administration/automation-apis-using-s2s-authentication)
2. Notiere Mandanten-, Client- und Unternehmens-UUID, Client-Secret sowie den exakten Namen der Business-Central-Umgebung. Der Dienst verwendet den OAuth-Client-Credentials-Ablauf mit `https://api.businesscentral.dynamics.com/.default`; es findet keine Benutzeranmeldung im Dienst statt.
3. Erstelle einen BlockSign-eSign-API-Key. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Kopiere `.env.example`, setze die Werte und starte den Dienst hinter einem HTTPS-Reverse-Proxy mit Team-Login. Der Proxy setzt `X-BlockSign-Operator` aus der geprüften Identität und `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis; gleichnamige öffentliche Client-Header müssen überschrieben werden.

| Variable | Bedeutung |
| --- | --- |
| `BUSINESS_CENTRAL_TENANT_ID` | UUID des Microsoft-Entra-Mandanten |
| `BUSINESS_CENTRAL_CLIENT_ID`, `BUSINESS_CENTRAL_CLIENT_SECRET` | Zugang der registrierten Anwendung |
| `BUSINESS_CENTRAL_ENVIRONMENT` | Exakter Umgebungsname, standardmäßig `production` |
| `BUSINESS_CENTRAL_COMPANY_ID` | UUID des fest gebundenen Business-Central-Unternehmens |
| `BUSINESS_CENTRAL_LANGUAGE` | Sprache für die PDF-Ausgabe, standardmäßig `de-DE` |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-eSign-API-Key |
| `BUSINESS_CENTRAL_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes |
| `BUSINESS_CENTRAL_PROXY_SECRET` | 64 Hex-Zeichen als Geheimnis zwischen Proxy und App |
| `BUSINESS_CENTRAL_STORAGE_DIR`, `BUSINESS_CENTRAL_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000` |

## Ablauf und Schutzmaßnahmen

1. Öffne `/business-central`. Die App listet die zuletzt geänderten Verkaufsangebote aus Standard API v2.0 und bleibt fest an das konfigurierte Unternehmen gebunden. Direkte Links verwenden die Angebots-UUID als genau einen `record`-Parameter. [API-Endpunktstruktur](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/webservices/api-endpoint-structure) · [Verkaufsangebot abrufen](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/api-reference/v2.0/api/dynamics_salesquote_get)
2. Nur Angebote im Status `Draft` oder `Sent` können neu versendet werden. Vor dem Versand erzeugt Business Central die PDF-Ausgabe in der konfigurierten Sprache. Die App prüft UUID, Angebotsstatus und Änderungszeitpunkt vor und nach der PDF-Erzeugung; eine zwischenzeitliche Änderung macht die Freigabe ungültig. [Angebots-PDF](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/api-reference/v2.0/api/dynamics_salesquote_pdfdocument)
3. Prüfe das Original-PDF, kontrolliere die aus dem Angebot übernommene Empfängeradresse und wähle den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES). Ein dauerhaft gespeicherter BlockSign-Vorgang und die Statusabfrage verhindern erneuten Versand nach einer unklaren Antwort.
4. Nach Abschluss stehen bestätigtes PDF und bei Signaturen der Audit-Trail bereit. **In Business Central ablegen** erstellt eine neue `documentAttachment` mit PDF-Inhalt in einem atomaren API-Aufruf. Die App prüft anschließend Angebotszuordnung, Dateiname, Größe und SHA-256-Inhalt. Geht die Upload-Antwort verloren, findet **Ablage prüfen** genau diese Anlage wieder, ohne eine zweite anzulegen. [Dokumentanlage erstellen](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/api-reference/v2.0/api/dynamics_documentattachment_create) · [Dokumentanlage abrufen](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/api-reference/v2.0/api/dynamics_documentattachment_get)

Die App verändert weder Angebotsstatus noch Preise, Positionen oder Original-PDF. Sie versendet keine E-Mail über Business Central. Microsoft dokumentiert für Business Central Online unter anderem fünf gleichzeitige Webservice-Anfragen pro Identität, eine Warteschlange und Drosselung; die App arbeitet seriell pro Vorgang und wiederholt nur sichere Lesezugriffe kurz nach `429` oder `503`. [Aktuelle API-Limits](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/service-scalability)

## Bauen, testen und offene Live-Abnahme

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/business-central/tsconfig.json
node --test tests/business-central.mjs
scripts/build-record-app.sh business-central
```

Die automatisierten Tests verwenden ausschließlich synthetische Daten und simulierte Microsoft-, Business-Central- und BlockSign-Dienste. Sie prüfen OAuth und Tokenwechsel, Unternehmens- und Angebotszuordnung, Rechtefehler, geänderte PDFs, EES/FES/QES, Zustellnachweis, Status, bestätigtes PDF, Audit-Trail, Doppelversandschutz sowie hash-geprüfte Rückablage nach verlorener Antwort.

Offen bleibt die Live-Abnahme mit einem freigeschalteten Business-Central-Testmandanten und einem BlockSign-Testkonto. Dabei sind insbesondere die kundenspezifischen Berechtigungssätze, Umgebungs- und Unternehmensbindung, lokalisierte Berichtsausgabe, Statuswerte und Dokumentanlagen zu bestätigen. Es werden keine produktiven Angebote, E-Mails oder Unterschriften erzeugt.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
