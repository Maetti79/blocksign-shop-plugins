# BlockSign eSign für ERPNext und Frappe

[Deutsche Projektübersicht](../../liesmich.md#erp-integrationen) · [English overview](../../README.md#erp-integrations)

Diese selbst gehostete Node.js-App verbindet eine ERPNext-/Frappe-Instanz mit BlockSign. Mitarbeitende suchen ein eingereichtes Angebot oder einen aktiven Verkaufsauftrag, prüfen das von ERPNext erzeugte PDF und versenden es mit EES, FES, QES oder elektronischem Zustellnachweis. Nach Abschluss kann die bestätigte Fassung als private Datei am ursprünglichen ERPNext-Dokument abgelegt und per SHA-256 geprüft werden.

## Ablauf

1. Öffnen Sie `/erpnext` über den geschützten Teamzugang und suchen Sie nach Dokumentnummer oder Kunde.
2. Öffnen Sie ein Angebot oder einen Verkaufsauftrag. Die App übernimmt eine vorhandene `contact_email`, die vor dem Versand geprüft werden muss.
3. Laden Sie mit **Original-PDF prüfen** die aktuelle ERPNext-Druckfassung. Die Einladung kann nur aus demselben kurzlebigen Formular erfolgen. Ändert sich Dokument oder PDF zwischen Prüfung und Versand, bricht die App ab.
4. Wählen Sie den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES). Für Signaturen geben Sie Seite und X/Y-Position an. Erst **BlockSign-Einladung senden** löst den Versand aus.
5. Aktualisieren Sie den Status. Nach Bestätigung stehen PDF und bei Signaturen der Audit-Trail bereit. **In ERPNext ablegen** lädt das bestätigte PDF als privaten Anhang am Angebot oder Verkaufsauftrag hoch.

Die Integration ändert keinen ERPNext-Status und erzeugt keine Folgebelege. Versendbar sind eingereichte Dokumente (`docstatus = 1`), sofern ihr Status nicht abgeschlossen, geschlossen, storniert, verloren, abgelaufen oder vollständig bestellt ist. Vorhandene BlockSign-Vorgänge bleiben auch nach einer späteren Statusänderung am Datensatz sichtbar.

## ERPNext-Benutzer und Rechte

Erstellen Sie einen eigenen Frappe-API-Benutzer und erzeugen Sie unter **Settings → API Access** API Key und API Secret. Jeder API-Aufruf wird diesem Benutzer zugerechnet und unterliegt dessen Rollen und Benutzerberechtigungen. Die App benötigt:

- Lesen und Drucken für `Quotation` und `Sales Order`
- Schreiben für dieselben Dokumente, wenn bestätigte PDFs zurückgelegt werden sollen
- Lesen für `File`, um die private Rückablage zu bestätigen

Frappe stellt DocTypes über `/api/resource` bereit und unterstützt Token-Authentifizierung im Header `Authorization: token api_key:api_secret`. Der PDF-Abruf prüft die Druckberechtigung. Der Upload über `/api/method/upload_file` prüft die Schreibberechtigung des Zieldokuments. Private Anhänge übernehmen die Leserechte des verknüpften Angebots oder Verkaufsauftrags.

Offizielle Dokumentation:

- [Frappe REST API und Token-Authentifizierung](https://docs.frappe.io/framework/user/en/api/rest)
- [Rechte privater Anhänge](https://docs.frappe.io/framework/help/how-do-i-control-who-can-see-uploaded-files-and-attachments)
- [ERPNext-Druckformate](https://docs.frappe.io/erpnext/print-format)
- [Frappe Rate Limiting](https://docs.frappe.io/framework/deployment/rate-limiting)

Alle Mitarbeitenden, die den Teamzugang dieser App nutzen, greifen mit demselben Frappe-API-Benutzer auf ERPNext zu. Dessen Rechte sind daher die gemeinsame Obergrenze. Verwenden Sie getrennte Instanzen und Token, wenn Teams unterschiedliche ERPNext-Rechte benötigen.

## Installation

1. Entpacken Sie das ZIP und wechseln Sie in `blocksign-erpnext`. Aus dem Repository erzeugt `scripts/build-record-app.sh erpnext` das Paket.
2. Kopieren Sie `plugins/erpnext/.env.example` in die Konfiguration Ihres Dienstes und setzen Sie die Geheimnisse außerhalb des Webroots.
3. Starten Sie mit Node.js 24:

```sh
npm --prefix plugins/erpnext start
```

4. Leiten Sie `/erpnext` und `/erpnext/action` über einen HTTPS-Reverse-Proxy mit Team-Anmeldung an den internen Node-Port. Der Proxy muss eingehende gleichnamige Browser-Header verwerfen und selbst setzen:

| Header | Wert |
| --- | --- |
| `X-BlockSign-Operator` | Stabile, eindeutige Benutzerkennung aus der geprüften Anmeldung. Erlaubt sind bis zu 128 Zeichen entsprechend `[a-zA-Z0-9][a-zA-Z0-9@._+-]{0,127}`. |
| `X-BlockSign-Proxy-Key` | Serverseitiger Wert von `ERPNEXT_PROXY_SECRET` |

Sperren Sie den direkten Zugriff auf den Node-Port.

## Konfiguration

| Variable | Wert |
| --- | --- |
| `FRAPPE_BASE_URL` | HTTPS-Origin der ERPNext-Instanz ohne Pfad, zum Beispiel `https://erp.example.org` |
| `FRAPPE_API_KEY` | API Key des eigenen Integrationsbenutzers |
| `FRAPPE_API_SECRET` | Nur einmal angezeigtes API Secret |
| `FRAPPE_PRINT_FORMAT` | Optionales Druckformat, standardmäßig `Standard` |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-API-Schlüssel |
| `ERPNEXT_PUBLIC_URL` | Öffentliche HTTPS-Origin der App ohne Pfad |
| `ERPNEXT_PROXY_SECRET` | 32 zufällige Bytes als Hex, zum Beispiel mit `openssl rand -hex 32` |
| `ERPNEXT_STORAGE_DIR` | Absolutes, dauerhaftes und privates Verzeichnis außerhalb des Webroots |
| `ERPNEXT_STORAGE_KEY` | 32 zufällige Bytes als Base64, zum Beispiel mit `openssl rand -base64 32` |
| `HOST`, `PORT` | Optional, standardmäßig `127.0.0.1` und `3000` |

Der Dienst speichert Vorgangsdaten und das Quell-PDF bis zum bestätigten BlockSign-Upload verschlüsselt in `erpnext.sqlite`. Benutzerkennung, Modul, Dokumentname und Vorgangs-ID bleiben als Indexdaten lesbar. Sichern Sie Schlüssel und Datenbank getrennt und legen Sie Löschfristen fest.

## Rückablage und Fehlerfälle

Die App lädt bestätigte PDFs mit `is_private=1` und einer festen Zuordnung zu `Quotation` oder `Sales Order` hoch. Sie bestätigt die Ablage erst, nachdem sie Dateiname, Datenschutzkennzeichen, Zuordnung und SHA-256-Inhalt erneut gelesen hat. Geht die Upload-Antwort verloren, wird derselbe Upload nicht wiederholt. **Ablage prüfen** sucht die bereits gespeicherte Datei und bestätigt sie, sobald sie eindeutig und unverändert lesbar ist.

Frappe kann standortweite oder endpunktspezifische Ratenbegrenzungen aktivieren. Sichere Lesezugriffe und ein ausdrücklich mit HTTP 429 abgewiesener Upload werden nach einer Wartezeit bis zehn Sekunden höchstens einmal wiederholt. Netzwerkfehler oder unklare Upload-Antworten lösen keinen zweiten Upload aus. Die App folgt keinen HTTP-Weiterleitungen und begrenzt Quell- und Rückablage-PDFs auf 10 MiB.

## Tests und offene Live-Abnahme

```sh
node --test tests/erpnext.mjs
```

Die automatisierten Tests verwenden synthetische Dokumente und simulierte Frappe- und BlockSign-Dienste. Sie prüfen EES, FES, QES, Zustellnachweis, Rechtefehler, Dokumentänderungen, Doppelversand, Status, PDF, Audit-Trail, private Zuordnung und verlorene Upload-Antworten. Die Live-Abnahme mit einer autorisierten ERPNext-Instanz und einem BlockSign-Testkonto ist offen. Prüfen Sie dabei ein Angebot und einen Verkaufsauftrag, das konfigurierte Druckformat, `contact_email`, Rollen, private Dateirechte sowie die maximale Dateigröße der Frappe-Instanz.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
