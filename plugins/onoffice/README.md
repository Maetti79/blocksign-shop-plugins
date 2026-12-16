# BlockSign eSign für onOffice enterprise · 0.2.2

BlockSign öffnet sich als Dienst im onOffice Marketplace. Das Plugin lädt ein vorhandenes PDF aus einem **Kontakt** oder **Immobilienobjekt** und versendet eine Einladung zur elektronischen Signatur oder zum bestätigten Empfang (Zustellnachweis). Für beide Typen stehen EES, FES und QES zur Wahl. Typische Dokumente sind Makleraufträge, Besichtigungsbestätigungen, Sondervereinbarungen und Objektunterlagen.

## Einrichtung

1. Ein [BlockSign-Konto](https://blocksign.io/) mit eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar. [dennis@blocksign.io](mailto:dennis@blocksign.io)
2. Als onOffice Marketplace-Anbieter den Dienst für Kontakte und Immobilienobjekte konfigurieren. Die App verwendet pro Installation einen onOffice-Mandanten und einen BlockSign-Account. [onOffice Marketplace](https://www.marketplacedoc.onoffice.de/en/), [Anbieteraktivierung](https://www.marketplacedoc.onoffice.de/en/activation/)
3. Den Dienst mit Node.js 24 oder neuer und einem persistenten lokalen Datenträger hinter einem HTTPS-Reverse-Proxy betreiben. Der Proxy reicht die Originalpfade durch. Querystrings und Formularinhalte gehören wegen der onOffice-Zugangsdaten nicht in die Zugriffslogs.
4. `config.example.env` in die geheime Prozesskonfiguration übernehmen, die folgenden Werte setzen und aus dem Repository oder dem entpackten ZIP mit `npm --prefix plugins/onoffice start` starten. Die Beispieldatei enthält keine Zugangsdaten.

| Variable | Wert |
| --- | --- |
| `ONOFFICE_PUBLIC_URL` | Öffentliche HTTPS-Origin der App, z. B. `https://esign.example.org`. |
| `ONOFFICE_CUSTOMER_WEB_ID` | `customerWebId` des freigeschalteten onOffice-Mandanten. |
| `ONOFFICE_PROVIDER_SECRET` | Anbietersecret für onOffice-Marketplace-Aufrufe. |
| `ONOFFICE_STORAGE_DIR` | Privates persistentes Verzeichnis für SQLite, außerhalb öffentlicher Webpfade. Pro Installation ein eigener Pfad. |
| `ONOFFICE_STORAGE_KEY` | Stabiles Base64-kodiertes 32-Byte-Geheimnis aus `openssl rand -base64 32`. Verschlüsselt Zugangsdaten, Sitzungen und Vorgänge. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `HOST`, `PORT` | Interne Bind-Adresse und Port. Standard `127.0.0.1:3000`. |

5. Im Marketplace die Aktivierungs-URL `https://esign.example.org/onoffice/activate` und die Service-URL `https://esign.example.org/onoffice/service` hinterlegen. onOffice fügt den signierten Kontext hinzu. Die Makro-Parameter `addressid` und `estateid` so konfigurieren, dass jeweils genau eine positive Datensatz-ID ankommt. Der Dienst braucht Leserechte für Adressen und Immobilienobjekte sowie Rechte für Dateien, Aktivitäten und das Hochladen von Dateien zu Aktivitäten. Die App akzeptiert Einbettungen von `crm.onoffice.de` und `crm-beta.onoffice.de`. [Service-Integration](https://www.marketplacedoc.onoffice.de/en/integration/), [API-Benutzerrechte](https://apidoc.onoffice.de/marketplace/)
6. Den Dienst in onOffice öffnen. Zur erstmaligen Freischaltung im Aktivierungsfenster den API-Schlüssel einsetzen, den onOffice für den Dienst bereitstellt. Der Server speichert API-Token und Schlüssel verschlüsselt, sobald onOffice die Freischaltung bestätigt.

## Ablauf

1. BlockSign im Marketplace aus einem Kontakt oder Immobilienobjekt öffnen.
2. PDF bis 10 MiB auswählen, Empfänger-E-Mail eingeben und Verfahren festlegen. Bei Signatur die Seite und X/Y-Koordinaten des Signaturfelds angeben.
3. Einladung senden. Unter **Meine Vorgänge** den Status aktualisieren. Die Einladung wird an eine Person gesendet. Vorgänge gehören zum angemeldeten Nutzer und zum geöffneten Datensatz.
4. Nach Bestätigung das PDF herunterladen. Zu Signaturen steht zusätzlich der Audit-Trail als separater JSON-Download bereit. Der Zustellnachweis wird als PDF bereitgestellt.
5. Mit **Im Maklerbuch ablegen** die Bestätigung als Aktivität mit PDF-Anhang am Datensatz erfassen.

Die Statusabfrage erfolgt im geöffneten Dienst. Nach Ablauf der signierten Sitzung den Dienst erneut in onOffice öffnen. Wenn BlockSign die letzte Versandantwort nicht eindeutig bestätigt, fragt die App den bereits angelegten Vorgang ab und sendet nicht erneut. Bei der Ablage gilt erst die von onOffice zurückgegebene Datei-ID zusammen mit `success` als Bestätigung. Eine verlorene oder unvollständige Ablageantwort bleibt zur manuellen Prüfung markiert und löst keine zweite Aktivität aus.

## Betrieb und Prüfung

- Die Anwendung hält SQLite exklusiv. Pro Verzeichnis eine laufende Instanz betreiben. Datenbank und Schlüssel getrennt sichern. Die Originaldatei wird nach bestätigtem Upload an BlockSign aus dem Vorgang entfernt. Vorgangsdaten bleiben lokal in SQLite gespeichert.
- `npm --prefix plugins/onoffice test` prüft die HTTP-Abläufe mit simulierten APIs, einschließlich Aktivierung, Benutzer- und Datensatzbindung, EES, FES, QES, Zustellnachweis, Wiederaufnahme nach verlorener Versandantwort und bestätigter beziehungsweise unklarer Ablage.
- `scripts/build-onoffice.sh` baut `build/blocksign-esign-onoffice.zip`.
- Die Aktivierung und die beiden Verfahren mit einem freigeschalteten onOffice-Testmandanten und einem BlockSign-Konto sind noch offen. Die Veröffentlichung im Marketplace erfolgt über onOffice. [Marketplace-Integration](https://www.marketplacedoc.onoffice.de/en/integration/)

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
