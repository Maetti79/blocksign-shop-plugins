# BlockSign eSign für epilot

Die selbst gehostete Web-App verbindet private PDF-Dateien aus einem epilot-Vorgang mit BlockSign. Mitarbeitende prüfen das unveränderte PDF, starten eine Signatur oder einen Zustellnachweis mit EES, FES oder QES und legen die bestätigte Fassung anschließend als neue private Datei am selben epilot-Vorgang ab. Der Quellvorgang und seine Originaldatei werden nicht überschrieben.

## Voraussetzungen und Einrichtung

1. In epilot unter **Settings → Access Tokens** einen eigenen Access Token für die Integration erzeugen, auf eine gesonderte Rolle begrenzen und ein Ablaufdatum setzen. epilot verwendet Bearer-Token; ein Token übernimmt standardmäßig die Rollen des erzeugenden Benutzers und bleibt ohne Ablaufdatum bis zum Widerruf gültig. [Authentifizierung](https://docs.epilot.io/docs/auth/authentication/) · [Access Tokens](https://docs.epilot.io/docs/auth/access-tokens/)
2. Der Rolle nur die für das gewählte Vorgangsschema und Dateien erforderlichen Grants geben: `entity:view` für das Vorgangsschema und `file`, `entity:download` für `file`, `entity:create` für `file` sowie `entity:edit` für die Relation am Vorgang. Falls Attributrechte aktiv sind, zusätzlich Lesezugriff auf das konfigurierte Dateifeld und Bearbeitungszugriff für dessen Relation erlauben. Die epilot-Rechte sind nach Schema und Attribut einschränkbar. [Grant Actions](https://docs.epilot.io/docs/auth/grant-actions/) · [Permissions](https://docs.epilot.io/docs/auth/permissions/)
3. Im epilot-Schema ein Dateifeld auswählen. Standardmäßig verwendet die App `_files`; ein eigenes File-Attribut kann konfiguriert werden. Die App akzeptiert nur direkte `$relation`-Einträge auf private epilot-File-Entitäten. [Relationen](https://docs.epilot.io/docs/entities/relations/) · [File Entities](https://docs.epilot.io/docs/files/file-entity/)
4. Ein BlockSign-Konto samt eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
5. `plugins/epilot/.env.example` kopieren, Werte setzen und den Node.js-24-Dienst hinter einem HTTPS-Reverse-Proxy starten. Der Proxy authentifiziert Mitarbeitende und setzt `X-BlockSign-Operator` sowie `X-BlockSign-Proxy-Key`; diese Header dürfen nicht aus dem öffentlichen Internet übernommen werden.

| Variable | Bedeutung |
| --- | --- |
| `EPILOT_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes. |
| `EPILOT_PROXY_SECRET` | 64 Hex-Zeichen; gemeinsames Geheimnis zum Team-Proxy. |
| `EPILOT_STORAGE_DIR`, `EPILOT_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis. |
| `EPILOT_ACCESS_TOKEN` | Auf die benötigte Rolle begrenzter epilot Access Token. |
| `EPILOT_ENTITY_SCHEMA` | Slug des Vorgangsschemas, beispielsweise `contract`, `order` oder ein eigenes Schema. |
| `EPILOT_FILE_ATTRIBUTE` | File-Relationsattribut dieses Schemas, standardmäßig `_files`. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000`. |

## Ablauf und Schutzmaßnahmen

1. Einen Vorgang in epilot öffnen und dessen UUID an die App übergeben, beispielsweise `/epilot?record=123e4567-e89b-42d3-a456-426614174000`.
2. Die App liest ausschließlich direkte File-Relationen aus dem konfigurierten Attribut. Ein noch unbelegtes oder fehlendes optionales Dateiattribut wird als leere Dokumentliste behandelt. Angezeigt werden private PDFs aus derselben epilot-Organisation bis 10 MiB. Vor dem Versand werden Vorgang, Organisation, Relation, Dateiname, Größe, Änderungszeit und – sofern von epilot geliefert – der Datei-ETag erneut geprüft. epilot liefert für Downloads einen 15 Minuten gültigen, vorsignierten S3-Link; der Access Token wird nicht an S3 gesendet. [File API](https://docs.epilot.io/docs/files/file-api/) · [API-Changelog](https://docs.epilot.io/api/changelog/)
3. Empfängeradresse eingeben, Signatur oder Zustellnachweis wählen und EES, FES oder QES festlegen. Bei Signaturen Seite und Position ergänzen. epilot-Schemas sind anpassbar, daher liest die App keine vermeintliche Empfängeradresse aus einem kundenspezifischen Feld aus.
4. Nach Abschluss Status, bestätigtes PDF und Signatur-Audit-Trail abrufen. Eine unklare Versandantwort wird geprüft und niemals durch eine zweite Einladung aufgelöst.
5. **In epilot ablegen** lädt das bestätigte PDF über epilots dreistufigen Ablauf hoch: Upload-URL anfordern, Binärdaten per `PUT` übertragen, private File-Entität speichern und diese am ursprünglichen Vorgang referenzieren. Anschließend werden Organisation, Sichtbarkeit, Relation, Größe und SHA-256 des erneut heruntergeladenen PDFs geprüft. [Upload-Ablauf](https://docs.epilot.io/docs/files/file-api/#uploading-files)

Scheitert die Antwort nach dem Speichern der File-Entität, aber vor der bestätigten Relation, verhindert der lokale Vorgangsstatus einen automatischen zweiten Upload. Eine solche verwaiste Datei muss in epilot geprüft und gegebenenfalls manuell bereinigt werden. Geht nur die Antwort auf das Anlegen der Relation verloren, findet **Ablage prüfen** die bereits verknüpfte Datei anhand von UUID, Dateiname und SHA-256, ohne erneut zu schreiben. Token, Dokumentinhalte und personenbezogene Daten gehören nicht in Proxy- oder Zugriffslogs.

## Funktionsumfang und offene Live-Abnahme

| Funktion | Stand |
| --- | --- |
| EES, FES und QES | Implementiert |
| Elektronischer Zustellnachweis | Implementiert |
| Einladung und manueller Statusabruf | Implementiert |
| Bestätigtes PDF und Signatur-Audit-Trail | Implementiert |
| Sichere Rückablage | Implementiert · neue private File-Entität am selben Vorgang, SHA-256-verifiziert |
| Rechte- und Zuordnungsprüfung | Implementiert · begrenzter Token, Schema, Vorgang, Organisation, File-Relation und private Sichtbarkeit |
| Idempotenz und Schutz vor Doppelversand | Implementiert |
| Live-Abnahme | Offen |

- `npm --prefix plugins/epilot test` führt die Tests mit synthetischen Vorgängen und simulierten epilot-, S3- und BlockSign-Diensten aus.
- `scripts/build-record-app.sh epilot` baut `build/blocksign-esign-epilot.zip`.
- Die Live-Abnahme mit einer freigeschalteten epilot-Organisation und einem BlockSign-Testkonto ist offen. Dabei sind insbesondere die minimalen Rollen- und Attributrechte, ein kundenspezifisches Vorgangsschema, private PDF-Downloads sowie Upload und Relation einer synthetischen bestätigten PDF zu prüfen. Es werden keine echten Kundenverträge versendet oder unterschrieben.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
