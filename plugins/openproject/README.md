# BlockSign eSign für OpenProject · 0.2.2

[Projektübersicht auf Deutsch](../../liesmich.md#bau--und-projektmanagement-integrationen) · [English overview](../../README.md#construction-and-project-management-integrations) · [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Node.js-App verbindet BlockSign mit OpenProject 17.9+. Mitarbeitende wählen ein Arbeitspaket aus einem fest konfigurierten Projekt, prüfen eine vorhandene PDF-Anlage, fordern eine Signatur oder einen Zustellnachweis mit EES, FES oder QES an und legen die bestätigte Fassung anschließend als neue, inhaltlich geprüfte Anlage am selben Arbeitspaket ab. Das passt insbesondere zu Bauabnahmen, Freigaben, Nachträgen und Übergabeprotokollen.

## Voraussetzungen

1. Aktiviere die OpenProject-API v3. Erstelle unter **Mein Konto → Zugriffstoken** ein benanntes, zeitlich begrenztes persönliches API-Token für einen technischen Benutzer. Die App sendet es als Bearer-Token; alternativ unterstützt OpenProject OAuth 2.0, diese Paketversion verwendet aber bewusst das einfach widerrufbare persönliche Token. [Authentifizierung](https://www.openproject.org/docs/api/introduction/#authentication) · [Token verwalten](https://www.openproject.org/docs/user-guide/account-settings/access-tokens/)
2. Nimm den technischen Benutzer nur in das benötigte Projekt auf. Für Quellen genügt **Arbeitspakete anzeigen**; für die Rückablage braucht er zusätzlich **Arbeitspakete bearbeiten** oder **Arbeitspakete hinzufügen**. Verwende die numerische Projekt-/Workspace-ID, nicht den frei änderbaren Projektnamen. [Arbeitspaket-Anlagen](https://www.openproject.org/docs/api/endpoints/work-packages/#create-work-package-attachment)
3. Erstelle einen BlockSign-eSign-API-Key. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Kopiere `.env.example`, setze die Werte und starte den Dienst hinter einem HTTPS-Reverse-Proxy mit Team-Login. Der Proxy setzt `X-BlockSign-Operator` aus der geprüften Identität und `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis; gleichnamige öffentliche Client-Header müssen überschrieben werden.

| Variable | Bedeutung |
| --- | --- |
| `OPENPROJECT_BASE_URL` | HTTPS-Basis-URL der OpenProject-Instanz, einschließlich eines eventuellen Unterpfads |
| `OPENPROJECT_API_TOKEN` | Widerrufbares Token des projektbeschränkten technischen Benutzers |
| `OPENPROJECT_WORKSPACE_ID` | Numerische ID des fest gebundenen Projekts |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-eSign-API-Key |
| `OPENPROJECT_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes |
| `OPENPROJECT_PROXY_SECRET` | 64 Hex-Zeichen als Geheimnis zwischen Proxy und App |
| `OPENPROJECT_STORAGE_DIR`, `OPENPROJECT_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000` |

## Ablauf und Schutzmaßnahmen

1. Öffne `/openproject`. Die App listet nur Arbeitspakete des konfigurierten Projekts über `/api/v3/workspaces/{id}/work_packages`. Direkte Links akzeptieren genau eine numerische Arbeitspaket-ID. Bei jedem Zugriff wird der Projekt-Link des Arbeitspakets erneut geprüft. OpenProject blendet Ressourcen ohne Leserecht als `404` aus. [Workspaces und Arbeitspakete](https://www.openproject.org/docs/api/endpoints/workspaces/#get-work-packages-of-workspace)
2. Die App zeigt nur vollständig hochgeladene PDF-Anlagen bis 10 MiB. Vor und nach dem berechtigungsgeprüften Download vergleicht sie Anlagen-ID, Dateiname, Größe, Status, Content-Type und den von OpenProject gelieferten Digest. Eine geänderte Auswahl macht die Vorschau ungültig. Bei externem Objektspeicher folgt sie ausschließlich einem HTTPS-Redirect und gibt das OpenProject-Token nicht an den Speicher weiter. [Anlagen und Download-Link](https://www.openproject.org/docs/api/endpoints/attachments/)
3. Prüfe das Original-PDF und gib die Empfängeradresse manuell ein. OpenProject-Arbeitspakete besitzen kein einheitliches Empfänger-E-Mail-Feld. Ein dauerhaft gespeicherter BlockSign-Vorgang und die Statusabfrage verhindern erneuten Versand nach einer unklaren Antwort.
4. Nach Abschluss stehen bestätigtes PDF und bei Signaturen der Audit-Trail bereit. **In OpenProject ablegen** sendet exakt die beiden dokumentierten Multipart-Teile `metadata` und `file`. Die App prüft Projekt, Arbeitspaket, Anlagencontainer, Dateiname, Größe und den erneut heruntergeladenen SHA-256-Inhalt. Geht die Upload-Antwort verloren, findet **Ablage prüfen** genau diese Anlage wieder, ohne eine zweite anzulegen.

Die App verändert weder Status, Beschreibung, Termine, Kosten noch Zuständigkeiten des Arbeitspakets und versendet keine E-Mail über OpenProject. Die maximal erlaubte Anlagengröße wird aus `/api/v3/configuration` gelesen; zusätzlich gelten 10 MiB für Quellen und 16 MiB für bestätigte PDFs. Der Administrator kann die maximale API-Seitengröße und instanzspezifische Ratenlimits konfigurieren. Die App paginiert mit 20 Elementen und wiederholt nur sichere Lesezugriffe nach einem kurzen, gültigen `Retry-After` bei `429` oder `503`. [API-Einstellungen](https://www.openproject.org/docs/system-admin-guide/api-and-webhooks/) · [Konfiguration](https://www.openproject.org/docs/api/endpoints/configuration/)

## Funktionsstand

| Funktion | Stand |
| --- | --- |
| EES, FES, QES, Zustellnachweis | Implementiert |
| Einladung, Status, bestätigtes PDF, Audit-Trail | Implementiert |
| Sichere Rückablage | Neue PDF-Anlage am ursprünglichen Arbeitspaket mit erneutem Download und SHA-256-Prüfung |
| Rechte- und Zuordnungsprüfung | OpenProject-Projektrechte, feste Workspace-ID, Arbeitspaket- und Anlagencontainer |
| Idempotenz und Schutz vor Doppelversand | Persistenter Vorgang, Statusabgleich und Wiederfinden einer unbestätigten Rückablage |
| Plattformgrenze | Empfängeradresse wird manuell geprüft; kein standardisiertes E-Mail-Feld am Arbeitspaket |

## Bauen, testen und offene Live-Abnahme

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/openproject/tsconfig.json
node --test tests/openproject.mjs
scripts/build-record-app.sh openproject
```

Die automatisierten Tests verwenden ausschließlich synthetische Daten und simulierte OpenProject-, Objektspeicher- und BlockSign-Dienste. Sie prüfen Token-Weitergabe, Projekt-/Containerzuordnung, Rechtefehler, geänderte Anlagen, externe Downloads ohne Token-Leak, EES/FES/QES, Zustellnachweis, Status, bestätigtes PDF, Audit-Trail, Doppelversandschutz sowie hash-geprüfte Rückablage nach verlorener Antwort.

Offen bleibt die Live-Abnahme mit einem projektbeschränkten OpenProject-17.9-Testkonto und einem BlockSign-Testkonto. Dabei sind insbesondere kundenspezifische Rollen, maximale Dateigröße, eventueller externer Objektspeicher, Virenscanstatus und die Rückablage zu bestätigen. Es werden keine produktiven Arbeitspakete, E-Mails oder Unterschriften erzeugt.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
