# BlockSign eSign für Lexware Office

[Projektübersicht auf Deutsch](../../liesmich.md#erp-integrationen) · [English overview](../../README.md#erp-integrations)

Die selbst gehostete Web-App verbindet eine Lexware-Office-Firma mit einem BlockSign-Konto. Das Team wählt ein Angebot oder eine Auftragsbestätigung aus und verschickt das Original-PDF über BlockSign. Die App hat eine eigene Oberfläche unter `/lexware-office`.

## Einen Beleg versenden

1. Öffne `/lexware-office`. Standardmäßig erscheinen offene, nicht archivierte Belege. Wähle die Belegart und suche bei Bedarf nach der vollständigen Belegnummer.
2. Wähle einen Beleg. Prüfe Nummer, Kunde und bei Angeboten die Gültigkeit. **In Lexware Office öffnen** zeigt das Original in einem neuen Tab.
3. Trage die Empfängeradresse ein. Wähle den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES). Lege für Signaturen die PDF-Seite und die X/Y-Position fest. Prüfe die Kosten im BlockSign-Konto. Erst **BlockSign-Einladung senden** löst den Versand aus.
4. Klicke beim Vorgang auf **Status aktualisieren**. Nach Bestätigung kannst du das PDF herunterladen, bei Signaturen zusätzlich den Audit-Trail als JSON. Lege die Nachweise in deinem Dokumentenarchiv ab.
5. Über die Option **Auch abgeschlossene Belege, Entwürfe und Archiv anzeigen** findest du frühere Vorgänge am Beleg wieder. Vorgänge sind pro Teammitglied und Beleg getrennt.

Die App nutzt ausschließlich lesende Lexware-Aufrufe. Sie ändert keinen Angebotsstatus und schreibt keine PDF-Datei in die Buchhaltung. Die öffentliche Schnittstelle dokumentiert den Dateiupload für Buchhaltungsbelege und den PDF-Abruf für [Angebote](https://developers.lexware.io/docs/#quotations-endpoint-download-a-quotation-file) und [Auftragsbestätigungen](https://developers.lexware.io/docs/#order-confirmations-endpoint-download-an-order-confirmation-file). Eine Signatur markiert ein Angebot in Lexware Office daher nicht als angenommen.

## Installation

1. Entpacke das ZIP und wechsle in `blocksign-lexware-office`. Aus dem Repository kannst du es mit `scripts/build-record-app.sh lexware-office` bauen. Node.js 24 genügt zum Starten des Pakets. Die App benötigt keine zusätzlichen Laufzeitpakete.
2. Lege in [Lexware Office](https://app.lexware.de/addons/public-api) einen API-Schlüssel mit Lesezugriff für Firmenprofil, Belegliste, Angebote, Auftragsbestätigungen und den PDF-Abruf an. Der Dienst liest die Firmen-ID beim Start über `GET /v1/profile` und vergleicht sie mit jedem geöffneten Beleg.
3. Erstelle einen [BlockSign-API-Schlüssel](https://blocksign.io/api/docs) für die benötigten Dokument-, Signatur-, Status- und Nachweisfunktionen.
4. Verwende pro Firma einen eigenen Prozess, ein eigenes Datenverzeichnis und separate Schlüssel. Leite `/lexware-office` und `/lexware-office/action` über einen HTTPS-Reverse-Proxy mit Team-Login an den Dienst weiter. Der Proxy muss eingehende Client-Header überschreiben und selbst `X-BlockSign-Operator` aus der geprüften, stabilen Benutzerkennung sowie `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis setzen. Die Kennung darf bis zu 128 Zeichen enthalten, mit Buchstabe oder Ziffer beginnen und zusätzlich `@._+-` enthalten. Halte den Listen-Port intern.
5. Hinterlege die folgenden Umgebungsvariablen im Dienst. Alle zugelassenen Nutzer verwenden denselben Lexware-Schlüssel und können die für diesen Schlüssel sichtbaren Angebote und Auftragsbestätigungen lesen. Beschränke den Teamzugang entsprechend.

| Variable | Wert |
| --- | --- |
| `LEXWARE_OFFICE_API_KEY` | Lexware-Office-API-Schlüssel ohne Präfix |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-API-Schlüssel ohne Präfix |
| `LEXWARE_OFFICE_PUBLIC_URL` | Öffentliche HTTPS-Origin ohne Pfad, z. B. `https://esign.example.org` |
| `LEXWARE_OFFICE_PROXY_SECRET` | 32 zufällige Bytes als Hex, z. B. mit `openssl rand -hex 32` |
| `LEXWARE_OFFICE_STORAGE_DIR` | Absolutes, dauerhaftes und privates Verzeichnis außerhalb des Webroots |
| `LEXWARE_OFFICE_STORAGE_KEY` | 32 zufällige Bytes als Base64, z. B. mit `openssl rand -base64 32` |
| `HOST`, `PORT` | Optional, standardmäßig `127.0.0.1` und `3000` |

```sh
npm --prefix plugins/lexware-office start
```

Der Dienst speichert Vorgangsdaten und vorübergehend das Quell-PDF verschlüsselt in `lexware-office.sqlite`. Die Zuordnung zu Benutzer und Datensatz ist als Index lesbar. Sichere Datenbank und Schlüssel getrennt. Die Originaldatei wird nach Bestätigung des Uploads aus dem aktiven Datensatz entfernt. Bestätigte PDFs und Audit-Trails werden bei Abruf von BlockSign geladen. Für den Zugriff muss auch der Lexware-Beleg weiterhin erreichbar sein.

## Betrieb und Prüfung

- Die [Belegliste](https://developers.lexware.io/docs/#voucherlist-endpoint) zeigt bis zu 20 Einträge pro Seite. Direktlinks haben das Format `/lexware-office?record=quotation:UUID` oder `/lexware-office?record=orderconfirmation:UUID`.
- Das Quell-PDF darf höchstens 10 MiB groß sein. Beim Versand prüft die App Firma, Beleg-ID, Version, Status und Archivkennzeichen erneut. Lade die Seite bei Änderungen neu und prüfe das Dokument vor einem erneuten Versand.
- Die App verteilt Anfragen zeitlich auf alle [Lexware-Endpunkte](https://developers.lexware.io/docs/#api-rate-limits) und wiederholt einen Abruf nach einer kurzen Ratenbegrenzung höchstens einmal. Nutze einen eigenen Schlüssel für diese Instanz.
- Bei unklarem Versandstatus prüfe zuerst die angezeigte Referenz in BlockSign. Ein neues Formular startet einen neuen Vorgang. **Status aktualisieren** kann einen ausstehenden Versand fortsetzen.
- Vor dem EES-, FES- oder QES-Versand speichert die App die BlockSign-Vorgangs-ID. Geht die Versandantwort verloren, fragt **Status aktualisieren** genau diesen Vorgang ab und sendet keine zweite Einladung. Bei einer unklaren Zustellnachweis-Einladung bleibt der Vorgang zur manuellen Prüfung gesperrt.
- Die automatisierten Tests verwenden simulierte APIs. Für die Abnahme mit Testkonten jeweils ein offenes Angebot und eine Auftragsbestätigung prüfen, den Empfänger kontrollieren und mit autorisierter Testadresse signieren bzw. den Empfang bestätigen. PDF, Signaturprotokoll und unveränderten Lexware-Beleg vergleichen. Die Abnahme mit echten Konten steht aus.

```sh
node --test tests/lexware-office.mjs
```

## BlockSign Connect

The masked `LEXWARE_OFFICE_API_KEY` prompt is for Lexware Office. BlockSign credentials stay in the browser. Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
