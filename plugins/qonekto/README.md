# BlockSign eSign für AMEISE über Qonekto

Die Web-App läuft auf Ihrem Server und verbindet AMEISE über die [Qonekto-API](https://app.qonekto.de/api/docs) direkt mit der [BlockSign-API](https://blocksign.io/api/docs). Sie öffnen die App über einen geschützten Teamzugang. Eine Installation in AMEISE, n8n oder Make ist nicht erforderlich.

## Ein Dokument versenden

1. Öffnen Sie `/qonekto`. Suchen Sie nach Name oder E-Mail-Adresse, nach Versicherungsscheinnummer oder Risiko. Über **Verträge anzeigen** gelangen Sie von einer Kundenakte zu ihren Verträgen.
2. Wählen Sie die passende Akte. Die Kundenansicht liest das Kundenarchiv. Die Vertragsansicht prüft die Kundenzuordnung und zeigt Dokumente des Vertrags. Für einen direkten Aufruf eignen sich beispielsweise `/qonekto?kunde=4711` und `/qonekto?kunde=4711&vertrag=555`. Beide Werte sind numerische AMEISE-IDs.
3. Wählen Sie ein Dokument und laden Sie mit **Original-PDF prüfen** die Datei zur Kontrolle herunter. Dabei erhält BlockSign noch kein PDF. Prüfen Sie die vorausgefüllte E-Mail-Adresse oder tragen Sie den Empfänger ein.
4. Wählen Sie EES, FES, QES oder den elektronischen Zustellnachweis. Bei Signaturen legen Sie die Seite und die X/Y-Position fest. Erst **BlockSign-Einladung senden** startet den Auftrag bei BlockSign. Die App vergleicht ein zuvor im selben Formular geprüftes PDF vor dem Versand per SHA-256. Bei Abweichungen öffnen Sie die Akte erneut und prüfen die neue Fassung.
5. Öffnen Sie **Meine Vorgänge** in derselben Akte mit demselben Teamkonto. **Status aktualisieren** setzt einen ausstehenden Vorgang fort und kann einen noch offenen Versand auslösen. Bei unklarem Versandstatus prüfen Sie zuerst den bestehenden Vorgang in BlockSign. Nach Abschluss stehen das bestätigte PDF und bei Signaturen der Audit-Trail als JSON zum Download bereit.
6. Mit **In AMEISE über Qonekto ablegen** speichern Sie das bestätigte PDF als neues internes Dokument. Das Original bleibt erhalten. Der Abgleich und die Ablage erfolgen jeweils auf Anforderung.

Die Liste enthält mögliche PDF-Dokumente. Manche Archiveinträge liefern erst beim Abruf einen Fehler oder eine andere Dateiart. Unterstützt werden direkt abrufbare PDFs bis 10 MiB. Einzelne E-Mail-Anhänge werden nicht aufgelöst. Die App lädt die Dokumentliste vor dem Zugriff neu und ruft die kurzlebige Download-URL ohne API-Token ab. Sie prüft Ziel, Mandant, Kunden-ID, Dokument-ID, Ablauf, Größe sowie PDF-Anfang und -Ende. Eine vollständige PDF-Inhaltsprüfung oder ein Virenscan ist damit nicht verbunden.

## Server einrichten

Sie benötigen Node.js 24, einen Qonekto-Mandanten mit AMEISE-Zugang und einen BlockSign-eSign-API-Schlüssel. Die App benötigt zur Laufzeit keine zusätzlichen npm-Pakete. Entpacken Sie das ZIP und wechseln Sie in `blocksign-qonekto`. Alle folgenden Pfade gelten ab diesem Verzeichnis oder ab der Wurzel des Quellcode-Repositories.

Legen Sie als Dienstkonto eine private Kopie von [`.env.example`](.env.example) aus `plugins/qonekto` außerhalb des Webverzeichnisses an, beispielsweise unter `/etc/blocksign/qonekto.env`. Beschränken Sie die Leserechte auf das Dienstkonto (Modus `0600`).

| Variable | Wert |
| --- | --- |
| `QONEKTO_TENANT` | Mandantenkürzel aus der Qonekto-URL, ohne Host und Pfad |
| `QONEKTO_API_TOKEN` | API-Token aus **Admin → API Tokens**, ohne das Präfix `Bearer`. Nur für die benötigten Vermittler und Daten freischalten. Für die Rückablage sind Schreibrechte im Kundenarchiv erforderlich. |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-Schlüssel für den vorgesehenen Absender |
| `QONEKTO_PUBLIC_URL` | Öffentlicher HTTPS-Ursprung, etwa `https://esign.example.org`, ohne `/qonekto` |
| `QONEKTO_PROXY_SECRET` | Ausgabe von `openssl rand -hex 32`. Denselben Wert im geschützten Reverse-Proxy konfigurieren. |
| `QONEKTO_STORAGE_DIR` | Eigenes persistentes Verzeichnis, etwa `/var/lib/blocksign/qonekto`. Nur das Dienstkonto erhält Zugriff. |
| `QONEKTO_STORAGE_KEY` | Unabhängig erzeugter Schlüssel aus `openssl rand -base64 32`. Dauerhaft aufbewahren und getrennt von der Datenbank sichern. |
| `HOST`, `PORT` | Standardmäßig `127.0.0.1` und `3000` |

Starten Sie genau einen Prozess je Datenbank. Beim Start gleicht die App den Mandanten über `GET https://app.qonekto.de/api/{tenant}/whoami` ab. Bei falschem Mandanten oder einem fehlgeschlagenen Abruf öffnet sie keinen Port.

```sh
node --env-file=/etc/blocksign/qonekto.env plugins/qonekto/src/server.ts
```

### Teamzugang schützen

Stellen Sie vor die App einen Reverse-Proxy mit HTTPS, Anmeldung und Zugriffsprüfung. Leiten Sie `/qonekto` und `/qonekto/action` unverändert weiter. Der Proxy muss vom Browser gelieferte Werte beider Header immer überschreiben.

| Header | Vom Proxy zu setzen |
| --- | --- |
| `X-BlockSign-Operator` | Stabile, eindeutige Benutzerkennung aus der geprüften Anmeldung. Erlaubt sind bis zu 128 Zeichen entsprechend `[a-zA-Z0-9][a-zA-Z0-9@._+-]{0,127}`. |
| `X-BlockSign-Proxy-Key` | Der serverseitige Wert von `QONEKTO_PROXY_SECRET` |

Sperren Sie den direkten Zugriff auf den Node-Port. **Alle zugelassenen Mitarbeitenden können auf die vom gemeinsamen Qonekto-Token freigegebenen Akten zugreifen.** Die Benutzerkennung trennt persönliche BlockSign-Vorgänge. Für abweichende Aktenrechte oder Mandanten verwenden Sie getrennte Instanzen, Token, Speicherverzeichnisse und Schlüssel.

Die SQLite-Datei `qonekto.sqlite` enthält verschlüsselte Vorgangsdaten und bis zum erfolgreichen Upload das verschlüsselte Original (AES-256-GCM). Benutzerkennung, Modul, Akten- und Vorgangs-ID bleiben als Indexdaten lesbar. Schützen Sie das Verzeichnis und seine Sicherungen. Legen Sie Löschfristen fest. Vermeiden Sie Protokolle mit Zugangsdaten, Suchbegriffen, Akten-IDs, Download-URLs oder Dokumentinhalten. Formulare laufen nach 15 Minuten ab.

## Rückablage prüfen

Die App schreibt per `POST /api/{tenant}/kunde/{kunde}/archiveintrag` ein Dokument mit `meta[kundensichtbar]=0` und einer eindeutigen Vorgangsreferenz. Nur aus der Vertragsansicht setzt sie zusätzlich `zuordnung[vertrags_id]`. Für die Rückablage gilt auch nach der Signatur das Limit von 10 MiB. Größere bestätigte PDFs können Sie bei BlockSign abrufen.

Die App bestätigt die Ablage erst nach dem erneuten Lesen der Datei. Sie prüft Betreff, vorhandene Eintrags-ID, interne Sichtbarkeit, gegebenenfalls den Vertrag sowie den SHA-256-Hash. Bei einer unterbrochenen Übertragung oder einer verzögerten Auflistung wählt man **Ablage prüfen**. Diese Aktion liest das Archiv erneut und lädt kein zweites Exemplar hoch. Bleibt die Bestätigung aus, kontrollieren Sie die Sichtbarkeit und Zuordnung direkt in AMEISE und prüfen Sie die Token-Rechte, bevor Sie eine Datei manuell ergänzen.

## Test und Abnahme

```sh
node --test tests/qonekto.mjs
```

Die Tests simulieren beide APIs. Prüfen Sie vor der produktiven Nutzung mit einem freigegebenen Testkunden und einem eigenen Testempfänger die Rechte beider Systeme, das Original, die tatsächliche Zustellung und die interne Sichtbarkeit in AMEISE. Prüfen Sie separat die Rückablage aus der Kundenansicht und aus einem Vertrag. Ein echter Versand kann Kosten verursachen.

Im Quellcode-Repository erstellt `scripts/build-record-app.sh qonekto` das Paket `build/blocksign-esign-qonekto.zip`. GitHub Actions prüft das entpackte Paket. Der Download über die Release-Seite steht ab dem ersten Release mit Qonekto zur Verfügung.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. If the grant lacks `signatures:write`, signature preparation stays blocked. Keep a working API key until the required permission is granted. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
