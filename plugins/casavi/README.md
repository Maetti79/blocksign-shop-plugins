# BlockSign eSign für casavi · 0.2.2

[Projektübersicht auf Deutsch](../../liesmich.md#hausverwaltungs-integrationen) · [English overview](../../README.md#property-management-integrations) · [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die selbst gehostete Node.js-App verbindet BlockSign mit der casavi Manager API. Mitarbeitende wählen ein Ticket aus einem fest konfigurierten Objekt, prüfen eine PDF-Anlage, fordern eine Signatur oder einen Zustellnachweis mit EES, FES oder QES an und legen die bestätigte Fassung anschließend als casavi-Dokument ausschließlich für den aktuellen Ticketkontakt ab. Typische Fälle sind Übergaben, Vollmachten, Verwalterzustimmungen, Abnahmeprotokolle und zustellpflichtige Mitteilungen.

## Voraussetzungen

1. Fordere für das casavi-Kundenkonto bei deinem casavi-Connectivity-Ansprechpartner einen API-Key und ein API-Secret für die Manager API an. Diese Zugangsdaten gelten laut Hersteller für das gesamte casavi-Konto; die App begrenzt ihren Arbeitsbereich deshalb zusätzlich fest auf genau eine `CASAVI_PROPERTY_ID`. [Manager API und Authentifizierung](https://api.mycasavi.com/v1/docs/manager)
2. Ermittle die externe Referenz-ID des Objekts und stelle sicher, dass relevante Tickets eine PDF-Anlage, einen aktuellen `contactId`, eine gültige Kontakt-E-Mail und diesen Kontakt in `sharedWithContacts` enthalten. Die App lehnt Tickets außerhalb des Objekts oder ohne diese Zuordnung ab.
3. Erstelle einen BlockSign-eSign-API-Key. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Kopiere `.env.example`, setze die Werte und starte den Dienst hinter einem HTTPS-Reverse-Proxy mit Team-Login. Der Proxy setzt `X-BlockSign-Operator` aus der geprüften Identität und `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis; gleichnamige öffentliche Client-Header müssen überschrieben werden.

| Variable | Bedeutung |
| --- | --- |
| `CASAVI_API_URL` | HTTPS-Basis-URL der Manager API, normalerweise `https://api.mycasavi.com/v1/` |
| `CASAVI_API_KEY`, `CASAVI_API_SECRET` | Von casavi bereitgestellte Connectivity-Zugangsdaten |
| `CASAVI_PROPERTY_ID` | Externe Referenz-ID des fest gebundenen Objekts |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-eSign-API-Key |
| `CASAVI_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes |
| `CASAVI_PROXY_SECRET` | 64 Hex-Zeichen als Geheimnis zwischen Proxy und App |
| `CASAVI_STORAGE_DIR`, `CASAVI_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000` |

## Ablauf und Schutzmaßnahmen

1. Öffne `/casavi`. Die App fragt nur Tickets mit der fest konfigurierten `propertyId` ab. Auch bei einer direkt eingegebenen Ticket-ID werden Objekt, Ticketkontakt und Freigabe an diesen Kontakt erneut geprüft. Suchbegriffe und Credentials erscheinen nicht in der URL.
2. Die Manager API liefert kurzlebige Tokens über `POST /authenticate`. Die App hält Key und Secret serverseitig, erneuert abgelaufene Tokens und sendet das Token nie an den Dateispeicher. Downloads erlauben ausschließlich HTTPS und höchstens zwei kontrollierte Weiterleitungen.
3. Vor dem Versand lädt die Bedienperson die Original-PDF zur Prüfung herunter. Beim anschließenden Versand werden Anlage, Größe, Ticket, Objekt und Kontakt erneut gelesen. Eine geänderte Auswahl oder Zuordnung stoppt den Vorgang. PDFs sind auf 10 MiB begrenzt und werden anhand von MIME-Typ, PDF-Kopf und PDF-Ende geprüft.
4. Die im Ticket hinterlegte Kontaktadresse wird vorgeschlagen, muss aber vor dem Versand bestätigt werden. BlockSign unterstützt EES, FES, QES und Zustellnachweis sowie Status, bestätigte PDF und Audit-Trail. Ein dauerhafter lokaler Idempotenzdatensatz und die BlockSign-Statusprüfung verhindern Doppelversand nach einer unklaren Antwort.
5. Die Rückablage verwendet `POST /documents` mit einer stabilen, aus Ticket und SHA-256 abgeleiteten externen Dokument-ID. Ein Wiederholungsversuch aktualisiert daher denselben casavi-Datensatz statt einen zweiten anzulegen. Die App wartet auf `GET /jobs/{jobId}` und bestätigt danach Dokument-ID, SHA-256-Marker im Titel und genau eine Freigabe `{with: "contact", contactId}`.
6. Die App teilt das Dokument bewusst **nicht** über Objekt- oder Einheitsrollen. Laut casavi können solche Rollen auch künftige Eigentümer oder Mieter umfassen. Es werden keine Posts erzeugt und keine `isImportant`-Benachrichtigungen ausgelöst.

## Plattformgrenzen und offene Live-Abnahme

- Die Manager API liefert für hochgeladene Dokumente nur Metadaten, aber keinen dokumentierten Download des gespeicherten Inhalts. Deshalb kann die App die stabile Dokument-ID, den vollständigen SHA-256-Marker und die Kontaktfreigabe prüfen, die abgelegten Bytes aber nicht unabhängig aus casavi zurückladen. Vorgangsreferenz und Hash bleiben in der verschlüsselten lokalen Historie; das bestätigte Original bleibt über BlockSign abrufbar.
- casavi-Zugangsdaten werden vom Connectivity-Ansprechpartner freigeschaltet und gelten für das Kundenkonto. Der Live-Test mit einem berechtigten Testobjekt ist noch offen; alle Paket- und Funktionstests verwenden synthetische Daten und simulierte APIs und lösen weder E-Mails noch produktive Dokumentvorgänge aus.
- Die App pollt den asynchronen Import für bis zu zehn Sekunden. Bleibt der Job länger offen oder geht die Antwort verloren, wird nicht blind erneut hochgeladen. Die Bedienperson kann die Ablage später anhand der deterministischen Dokument-ID erneut prüfen.

## Installation und Test

```bash
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/casavi/tsconfig.json
node --test tests/casavi.mjs
scripts/build-record-app.sh casavi
mkdir -p build/casavi-package
unzip -q build/blocksign-esign-casavi.zip -d build/casavi-package
node --test build/casavi-package/blocksign-casavi/tests/casavi.mjs
```

Der Test deckt Token-Erneuerung, Objekt-/Kontakt-/Dateizuordnung, Vorschauänderungen, sichere Storage-Weiterleitungen ohne Token, EES/FES/QES/Zustellnachweis, Status und Nachweise, parallele Aktionen, verlorene API-Antworten, idempotente kontaktbeschränkte Rückablage und Schutz vor doppelter Einladung ab.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
