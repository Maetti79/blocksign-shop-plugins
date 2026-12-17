# BlockSign eSign für Nextcloud WebDAV · 0.2.3

[Deutsche Projektübersicht](../../liesmich.md#dokumentablage) · [English project overview](../../README.md#document-storage)

Die selbst gehostete Node.js-App liest PDFs aus einem fest konfigurierten Nextcloud-Vertragsordner. Ein Teammitglied wählt ein PDF, Empfänger, den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES) sowie bei Signaturen die PDF-Position. Nach der Bestätigung können das signierte PDF und der Audit-Trail beziehungsweise das PDF mit Zustellnachweis heruntergeladen und in einen Unterordner derselben Nextcloud-Ablage geschrieben werden.

## Einrichtung

1. Erstelle in Nextcloud einen eigenen technischen Benutzer oder einen entsprechend begrenzten Benutzerzugang. Gib diesem Konto nur Zugriff auf den vorgesehenen Vertragsordner.
2. Erzeuge unter **Persönliche Einstellungen → Sicherheit** ein widerrufbares App-Passwort. Verwende den tatsächlichen Nextcloud-Benutzernamen. Eine E-Mail-Adresse, die nur für die Anmeldung funktioniert, muss nicht dem Benutzernamen im WebDAV-Pfad entsprechen.
3. Kopiere `config.example.env` in die geheime Prozesskonfiguration. Setze `NEXTCLOUD_BASE_URL` auf die öffentliche Nextcloud-Basis-URL, bei einer Unterverzeichnisinstallation beispielsweise `https://example.org/nextcloud`. `NEXTCLOUD_FOLDER` ist relativ zum persönlichen Dateibereich.
4. Erzeuge `NEXTCLOUD_STORAGE_KEY` mit `openssl rand -hex 32`. Das Datenverzeichnis und die Konfiguration müssen ausschließlich für den Dienstbenutzer lesbar sein.
5. Installiere Node.js 24 und führe `npm ci --prefix plugins/nextcloud` aus. Starte danach `node plugins/nextcloud/src/server.ts` hinter einem TLS-Reverse-Proxy und einem Team-Login.
6. Der Proxy setzt nach erfolgreicher Anmeldung `X-BlockSign-Operator` auf eine stabile Benutzerkennung und `X-BlockSign-Proxy-Key` auf das gemeinsame Secret. Entferne gleichnamige Client-Header vor dem Weiterleiten.

Der Dienst ist unter `/nextcloud` erreichbar. Der WebDAV-Endpunkt wird als `/remote.php/dav/files/<benutzer>/` aus Basis-URL und Benutzername gebildet. Bei SSO oder erzwungener Zwei-Faktor-Anmeldung ist das App-Passwort erforderlich.

## Rechte und Nebenwirkungen

- Zum Anzeigen und Senden benötigt der technische Benutzer Leserechte auf `NEXTCLOUD_FOLDER`.
- Erst **Nachweise in Nextcloud ablegen** benötigt Schreibrechte. Die App erstellt bei Bedarf `NEXTCLOUD_ARCHIVE_FOLDER` unterhalb des Vertragsordners.
- Quelldateien werden nicht geändert, verschoben, geteilt oder gelöscht.
- Ablagen verwenden `If-None-Match: *`. Eine vorhandene Datei wird nur als erfolgreich erkannt, wenn ihr SHA-256-Wert exakt dem erwarteten Nachweis entspricht. Abweichende Inhalte werden niemals überschrieben.
- Ein Signaturvorgang legt das signierte PDF und den JSON-Audit-Trail ab. Ein Zustellvorgang legt das PDF mit Zustellnachweis ab.
- Die App verarbeitet nur vollständige PDFs bis 10 MiB direkt im konfigurierten Ordner. Unterordner werden nicht rekursiv durchsucht. Mehr als 1.000 WebDAV-Antworten werden abgelehnt.

Nextcloud unterstützt reguläre `PUT`-Uploads und für große Dateien eine eigene Chunking-v2-Schnittstelle. Diese Integration schreibt nur die kleinen BlockSign-Nachweise per regulärem `PUT`. Serverkontingente, Webserver-Zeitlimits und externe Speicher können die Ablage zusätzlich begrenzen.

## Schutz vor Doppelversand und falscher Zuordnung

Vor dem Upload wird die WebDAV-ETag erneut geprüft und das PDF über `If-Match` gelesen. Eine zwischenzeitlich geänderte Auswahl muss erneut bestätigt werden. Der lokale Status wird vor schreibenden BlockSign-Aufrufen verschlüsselt gespeichert. Datei, ETag, Bediener, Empfänger und Verfahren bilden einen stabilen Idempotenzschlüssel; dadurch erzeugen auch mehrere parallel geöffnete Seiten nur einen Vorgang. Bei einem unklaren Versand wird der bekannte BlockSign-Vorgang abgefragt, ohne eine zweite Einladung anzulegen. Teammitglieder sehen nur ihre eigenen lokalen Vorgänge, obwohl der technische Nextcloud-Benutzer gemeinsam verwendet wird.

## Test und Live-Abnahme

`npm --prefix plugins/nextcloud test` simuliert Nextcloud WebDAV und BlockSign. Die Tests decken App-Passwort-Authentifizierung, Ordnerlisting, ETag-Wechsel, PDF-Grenzen, EES/FES/QES, Zustellnachweis, Status, Audit-Trail, sichere Ablage, Wiederaufnahme nach unklarer Antwort, Konflikte, Kontingentfehler, Bedienertrennung und parallele identische Einladungen aus getrennten Seiten ab.

Offen bleibt die Live-Abnahme mit einer unterstützten Nextcloud-Version, dem vorgesehenen Speicher-Backend, einem BlockSign-Testkonto und dem produktionsnahen Reverse-Proxy. Prüfe dabei insbesondere externe Speicher, Quoten, Dateisperren und die Anzeige der neu geschriebenen Nachweise im Nextcloud-Webinterface.

## English summary

This self-hosted Node.js app reads PDFs from one configured Nextcloud folder through WebDAV. It supports EES, FES, QES and proof of delivery, status checks, evidence downloads and explicit write-back of the confirmed PDF plus the audit trail. Use a revocable app password and a least-privilege Nextcloud account. Source files are never modified or deleted. Live acceptance with the intended Nextcloud storage backend remains open.

## BlockSign Connect

Use Node.js 24 and run `npm run dependencies`, then `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
