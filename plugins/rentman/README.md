# BlockSign eSign für Rentman · 0.2.2

[Deutsche Projektübersicht](../../liesmich.md#vermietungs-integrationen) · [English overview](../../README.md#rental-integrations) · [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Node.js-App verbindet BlockSign mit Rentman. Mitarbeitende wählen ein Projekt, prüfen eine dort vorhandene PDF-Datei, bestätigen den zugeordneten Kundenkontakt und fordern eine Signatur oder einen Zustellnachweis mit EES, FES oder QES an. Nach Abschluss bleiben bestätigtes PDF und Signatur-Audit-Trail über BlockSign abrufbar. Die App schreibt zusätzlich einen eindeutigen SHA-256-Nachweis in ein dafür reserviertes Rentman-Projektfeld.

Das eignet sich für Mietverträge, Übergabeprotokolle, Auftragsbestätigungen und Rückgaben von Veranstaltungstechnik oder anderem Mietinventar.

## Voraussetzungen

1. Erzeuge in Rentman unter **Konfiguration → Account → Integrationen → API** einen persönlichen API-Token für einen eigenen technischen Benutzer. Der Token übernimmt exakt die Rechte dieses Benutzers und muss wie ein Passwort behandelt werden. Gib nur Projekt-, Kontakt-, Datei-Download- und Projekt-Bearbeitungsrechte, die der Ablauf tatsächlich benötigt. [Rentman API](https://support.rentman.io/hc/de/articles/360013767839-Die-Rentman-API) · [Rollenrechte](https://support.rentman.io/hc/de/articles/22185539659666-Benutzerrollenberechtigungen-in-Rentman)
2. Lege in Rentman ein ausschließlich von BlockSign verwaltetes Projekt-Zusatzfeld vom Typ Text an. Ermittle dessen API-Schlüssel, beispielsweise `custom_123`. Das Feld darf keine vorhandenen Geschäftsdaten enthalten; die App verweigert sonst die Rückschreibung.
3. Erstelle einen BlockSign-eSign-API-Key. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Kopiere `.env.example`, setze die Werte und starte den Dienst hinter einem HTTPS-Reverse-Proxy mit Team-Login. Der Proxy setzt `X-BlockSign-Operator` aus der geprüften Identität und `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis. Gleichnamige öffentliche Client-Header müssen überschrieben werden.

| Variable | Bedeutung |
| --- | --- |
| `RENTMAN_API_URL` | Öffentliche API, normalerweise `https://api.rentman.net/` |
| `RENTMAN_API_TOKEN` | Persönlicher API-Token des eingeschränkten technischen Benutzers |
| `RENTMAN_BLOCKSIGN_FIELD` | Reservierter API-Schlüssel des Projekt-Zusatzfelds, z. B. `custom_123` |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-eSign-API-Key |
| `RENTMAN_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes |
| `RENTMAN_PROXY_SECRET` | 64 Hex-Zeichen als Geheimnis zwischen Proxy und App |
| `RENTMAN_STORAGE_DIR`, `RENTMAN_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000` |

## Ablauf und Schutzmaßnahmen

1. `/rentman` listet Projekte in Seiten zu 20 Einträgen. Direkte Links akzeptieren genau eine numerische Projekt-ID. Bei jedem Zugriff liest die App das Projekt erneut über `GET /projects/{id}`.
2. Die Empfängeradresse stammt aus `cust_contact`. Die App liest die Kontaktperson separat und prüft, dass deren Unternehmenskontakt exakt dem `customer` des Projekts entspricht. Die Adresse bleibt vor dem Versand sichtbar und editierbar.
3. Quelldateien stammen ausschließlich aus `GET /projects/{id}/files`. Angezeigt werden PDFs bis 10 MiB. Vor und nach dem Download prüft die App Datei-ID, Namen, Größe, Änderungszeit, Typ und Download-URL. Eine seit der Vorschau geänderte Auswahl wird nicht versendet. Externe HTTPS-Speicher erhalten niemals den Rentman-Bearer-Token.
4. Der BlockSign-Vorgang speichert Quelle, Verfahren, Empfänger und Status verschlüsselt. Nach einer unklaren Versandantwort wird keine zweite Einladung erzeugt. Bestätigtes PDF und bei Signaturen der Audit-Trail können einzeln abgerufen werden.
5. **Nachweis in Rentman vermerken** ergänzt im reservierten Zusatzfeld einen Eintrag aus Dateiname und vollständigem SHA-256-Hash. Alle anderen Projektfelder und Zusatzfelder bleiben erhalten. Nach verlorener API-Antwort liest **Ablage prüfen** das Projekt erneut, statt den Schreibvorgang zu wiederholen. Fremder oder ungültiger Inhalt im reservierten Feld wird nie überschrieben.

Die App verändert weder Projektstatus, Termine, Preise, Ausrüstung noch Zuständigkeiten und versendet keine E-Mail über Rentman. Sie wiederholt nur sichere Lesezugriffe nach einem kurzen `Retry-After` bei `429` oder `503`. Die öffentliche API nennt 50.000 Aufrufe pro Tag, 10 pro Sekunde, höchstens 20 gleichzeitige Aufrufe, 5 MiB je API-Antwort und maximal 1.500 Einträge je Seite; die App bleibt mit 20 Einträgen deutlich darunter. [API-Dokumentation](https://api.rentman.net/) · [API-Changelog](https://support.rentman.io/hc/en-us/articles/26707946497042-Rentman-API-Changelog)

## Funktionsstand

| Funktion | Stand |
| --- | --- |
| EES, FES, QES, Zustellnachweis | Implementiert |
| Einladung, Status, bestätigtes PDF, Audit-Trail | Implementiert |
| Rechte- und Zuordnungsprüfung | Token-Rolle, Projekt, Kundenunternehmen, Kundenkontakt und Dateirevision |
| Idempotenz und Schutz vor Doppelversand | Persistenter Vorgang, Statusabgleich und Wiederfinden eines unbestätigten Nachweisfelds |
| Sichere Rückablage | Teilweise · SHA-256-Nachweis am Projekt; PDF und Audit-Trail bleiben über BlockSign abrufbar |
| Plattformgrenze | Die öffentliche Rentman-API 1.22.1 bietet Lese-Endpunkte für Dateien, aber keinen Datei-Upload. Deshalb täuscht die App keine PDF-Rückablage in Rentman vor. |

## Bauen, testen und offene Live-Abnahme

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/rentman/tsconfig.json
node --test tests/rentman.mjs
scripts/build-record-app.sh rentman
```

Die automatisierten Tests verwenden ausschließlich synthetische Daten und simulierte Rentman-, Speicher- und BlockSign-Dienste. Sie prüfen Token und Rechtefehler, Projekt-/Kunden-/Kontaktzuordnung, geänderte PDFs, externe Downloads ohne Token-Leak, EES/FES/QES, Zustellnachweis, Status, bestätigtes PDF, Audit-Trail, Doppelversandschutz, Erhalt fremder Zusatzfelder, Ablehnung eines bereits belegten Nachweisfelds sowie Wiederabgleich nach verlorener Schreibantwort.

Offen bleibt die Live-Abnahme mit einem eingeschränkten Rentman-Testbenutzer und einem BlockSign-Testkonto. Dabei sind insbesondere die kundenspezifische Rolle, das konkrete Zusatzfeld, PDF-Download-URLs, Feldlänge und Ratenlimits zu bestätigen. Es werden keine produktiven Projekte, E-Mails, kostenpflichtigen Vorgänge oder Unterschriften erzeugt.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
