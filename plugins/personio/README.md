# BlockSign eSign für Personio · 0.2.3

Die selbst gehostete Web-App liest freigegebene PDF-Dokumente aus der Personalakte eines Mitarbeiters, zeigt das Original vor dem Versand an und startet eine Signatur oder einen Zustellnachweis mit EES, FES oder QES über BlockSign. Bestätigte PDFs können anschließend in eine fest konfigurierte Personio-Dokumentkategorie zurückgeschrieben werden.

## Voraussetzungen und Einrichtung

1. In Personio unter **Marketplace → Connected integrations** eine Custom Integration anlegen. Nur die benötigten Lese- und Schreibrechte für Personen und Dokumente freigeben. Personio verwendet OAuth 2.0 Client Credentials; die Zugangsdaten gehören ausschließlich auf den Server. [Personio API – Einstieg](https://developer.personio.de/docs/getting-started-with-the-personio-api), [OAuth-Token](https://developer.personio.de/reference/post_v2-auth-token)
2. Die IDs der optionalen Quellkategorie und der Zielkategorie bestimmen. Die Zielkategorie muss Dokument-Uploads erlauben. Die v1-Upload-API akzeptiert höchstens 30 MB und begrenzt Uploads auf 60 Anfragen pro Minute. Die Integration begrenzt PDFs wegen des BlockSign-Ablaufs auf 10 MiB. [Personio Dokument-Upload](https://developer.personio.de/v1.0/reference/post_company-documents)
3. Ein BlockSign-Konto samt eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. `plugins/personio/.env.example` kopieren, Werte setzen und den Node.js-24-Dienst hinter einem HTTPS-Reverse-Proxy starten. Der Proxy authentifiziert Mitarbeitende und setzt `X-BlockSign-Operator` sowie `X-BlockSign-Proxy-Key`; diese Header dürfen nicht aus dem öffentlichen Internet übernommen werden.

| Variable | Bedeutung |
| --- | --- |
| `PERSONIO_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes. |
| `PERSONIO_PROXY_SECRET` | 64 Hex-Zeichen; gemeinsames Geheimnis zum Team-Proxy. |
| `PERSONIO_STORAGE_DIR`, `PERSONIO_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis. |
| `PERSONIO_CLIENT_ID`, `PERSONIO_CLIENT_SECRET` | Zugangsdaten der Personio Custom Integration. |
| `PERSONIO_SOURCE_CATEGORY_ID` | Optional: nur PDFs dieser Kategorie anbieten. Leer bedeutet alle lesbaren Kategorien. |
| `PERSONIO_ARCHIVE_CATEGORY_ID` | Kategorie für bestätigte BlockSign-PDFs. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000`. |

## Ablauf und Schutzmaßnahmen

1. Die Personio-Personen-ID öffnen, beispielsweise `/personio?record=123`.
2. Die App prüft die Person über `/v2/persons/{id}` und listet höchstens 20 Dokumente pro Seite. Nur PDFs bis 10 MiB mit Personio-Virenscanstatus `safe` werden angeboten. Payroll- und DATEV-Dokumente sind laut Personio nicht über die Documents-v2-Endpunkte verfügbar. [Dokumentliste](https://developer.personio.de/reference/get_v2-document-management-documents), [Dokumentdownload](https://developer.personio.de/reference/get_v2-document-management-documents-document-id-download)
3. Original-PDF prüfen, Empfänger und Dokumenttyp (Signatur oder Zustellnachweis) und Stufe (EES, FES oder QES) wählen und senden. Der Vorgang bleibt dem angemeldeten Operator und dem Personio-Mitarbeiter zugeordnet.
4. Status aktualisieren und bestätigtes PDF beziehungsweise Signatur-Audit-Trail herunterladen. Bediener, Mitarbeiter, Dokument-ID, geprüfter PDF-Inhalt, Empfänger und Verfahren bilden einen stabilen Vorgangsschlüssel. Dadurch erzeugen auch mehrere parallel geöffnete Seiten nur eine Einladung; verlorene Versandantworten lösen ebenfalls keine zweite Einladung aus.
5. **In Personio ablegen** schreibt das bestätigte PDF in die konfigurierte Kategorie. Bei unklarer Upload-Antwort sucht **Ablage prüfen** ausschließlich nach derselben Personen-ID, Kategorie und dem eindeutigen BlockSign-Dateinamen und vergleicht anschließend den SHA-256-Inhalt. Es wird nicht automatisch erneut hochgeladen.

Die App verändert oder löscht keine Quelldokumente. API-Schlüssel, Dokumentinhalte und Personendaten gehören nicht in Proxy- oder Zugriffslogs. Ein eigenes, auf die erforderlichen Attribute und Dokumentrechte beschränktes Personio-Credential wird empfohlen.

## Tests und offene Live-Abnahme

- `npm --prefix plugins/personio test` prüft OAuth, Rechte und Zuordnung, PDF-Auswahl und Vorschau, EES/FES/QES, Zustellnachweis, Status, Nachweise, Doppelversandschutz innerhalb einer und über getrennte Seiten sowie sichere Rückablage mit simulierten Diensten.
- `scripts/build-record-app.sh personio` baut `build/blocksign-esign-personio.zip`.
- Die Abnahme mit einer freigeschalteten Personio Custom Integration und einem BlockSign-Testkonto ist offen. Dabei sind insbesondere die tatsächlich vergebenen Dokumentrechte, Kategorien und das zeitverzögerte Ergebnis des Personio-Virenscans zu prüfen.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
