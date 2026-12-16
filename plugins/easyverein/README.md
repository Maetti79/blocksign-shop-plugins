# BlockSign eSign für easyVerein

Die selbst gehostete Web-App liest das von easyVerein erzeugte PDF eines Mitgliedsantrags, zeigt das unveränderte Original vor dem Versand an und startet eine Signatur oder einen Zustellnachweis mit EES, FES oder QES über BlockSign. Nach Abschluss kann die bestätigte Fassung kontrolliert in das Feld **Antragserklärung** desselben Mitglieds zurückgeschrieben werden.

## Voraussetzungen und Einrichtung

1. In easyVerein unter **Einstellungen → API** einen eigenen API-Schlüssel für die Integration erzeugen. Ihm eine gesonderte Admin-Rolle mit ausschließlich den erforderlichen Lese- und Schreibrechten für Mitglieder und deren Antragsdateien zuweisen. Jeder API-Aufruf handelt als dieser technische Benutzer. [Authentifizierung und Rollen](https://docs.easyverein.com/api/authentication)
2. Der Schlüssel ist 30 Tage gültig und kann ab dem 15. Tag erneuert werden. easyVerein signalisiert dies mit `token_refresh_needed: True`; die App protokolliert dann eine Warnung. Den erneuerten Schlüssel rechtzeitig in der Serverkonfiguration ersetzen und den Dienst neu starten. Die Integration erneuert ihn nicht selbst, weil der neue geheime Wert dauerhaft in den verwalteten Secret Store übernommen werden muss. [Token-Erneuerung](https://docs.easyverein.com/api/authentication#token-erneuerung)
3. Ein BlockSign-Konto samt eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. `plugins/easyverein/.env.example` kopieren, Werte setzen und den Node.js-24-Dienst hinter einem HTTPS-Reverse-Proxy starten. Der Proxy authentifiziert Mitarbeitende und setzt `X-BlockSign-Operator` sowie `X-BlockSign-Proxy-Key`; diese Header dürfen nicht aus dem öffentlichen Internet übernommen werden.

| Variable | Bedeutung |
| --- | --- |
| `EASYVEREIN_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes. |
| `EASYVEREIN_PROXY_SECRET` | 64 Hex-Zeichen; gemeinsames Geheimnis zum Team-Proxy. |
| `EASYVEREIN_STORAGE_DIR`, `EASYVEREIN_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis. |
| `EASYVEREIN_API_KEY` | Eigener easyVerein-API-Schlüssel für den technischen Benutzer. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000`. |

## Ablauf und Schutzmaßnahmen

1. Den Aufnahmeantrag in easyVerein anlegen. easyVerein erzeugt dabei die Antrags-PDF. [Mitgliedsanträge](https://docs.easyverein.com/api/applications-resignations)
2. Die easyVerein-Mitglieds-ID öffnen, beispielsweise `/easyverein?record=123`. Die App liest ausschließlich API v3.0 und das Feld `declaration_of_application` dieses Mitglieds.
3. Das Original-PDF prüfen, Empfänger und Dokumenttyp (Signatur oder Zustellnachweis) und Stufe (EES, FES oder QES) wählen und senden. Der Download-Link muss auf `https://easyverein.com/app/file/` zeigen, wird mit demselben Bearer-Token abgerufen und vor dem Versand erneut dem Mitglied zugeordnet. PDFs sind auf 10 MiB begrenzt. [Datei-Abruf und -Upload](https://docs.easyverein.com/api/basics#datei-upload-und-download)
4. Status aktualisieren und bestätigtes PDF beziehungsweise Signatur-Audit-Trail herunterladen. Ein stabiler Schlüssel aus Bediener, Mitglied, geprüftem PDF-Inhalt, Empfänger und Verfahren verhindert dieselbe Einladung auch aus parallel geöffneten Seiten. Verlorene Versandantworten lösen ebenfalls keine zweite Einladung aus.
5. **In easyVerein ablegen** ersetzt die dortige Antrags-PDF erst nach einem abgeschlossenen BlockSign-Vorgang. Die App prüft die Mitglieds-ID, lädt ausschließlich dieses eine Feld per `PATCH multipart/form-data` hoch und liest die Datei anschließend erneut mit Bearer-Token. Erst wenn deren SHA-256 dem BlockSign-PDF entspricht, gilt die Ablage als bestätigt. Bei einer verlorenen Upload-Antwort führt **Ablage prüfen** nur diese Inhaltsprüfung aus und schreibt nicht erneut.

Die Rückablage ersetzt bewusst die ursprüngliche Antrags-PDF durch ihre bestätigte Fassung; andere Mitgliedsfelder werden nicht geändert. Wer das Original zusätzlich außerhalb des BlockSign-Vorgangs aufbewahren muss, sollte es vor der Rückablage nach dem eigenen Aufbewahrungskonzept sichern. API-Schlüssel, Dokumentinhalte und Mitgliedsdaten gehören nicht in Proxy- oder Zugriffslogs. easyVerein begrenzt die API auf 100 Anfragen pro Minute und bietet keine Webhooks; die App verwendet deshalb nur explizite, manuelle Statusabrufe. [Limits](https://docs.easyverein.com/api/errors), [API-Abgrenzung](https://docs.easyverein.com/api/)

## Funktionsumfang und offene Live-Abnahme

| Funktion | Stand |
| --- | --- |
| EES, FES und QES | Implementiert |
| Elektronischer Zustellnachweis | Implementiert |
| Einladung und manueller Statusabruf | Implementiert |
| Bestätigtes PDF und Signatur-Audit-Trail | Implementiert |
| Rückablage und Inhaltsprüfung | Implementiert · ersetzt `declaration_of_application` desselben Mitglieds |
| Rechte- und Zuordnungsprüfung | Implementiert · technische Rolle, Mitglieds-ID, Feld und autorisierter Download-Link |
| Idempotenz und Schutz vor Doppelversand | Implementiert · inhaltsgebunden und sitzungsübergreifend |
| Live-Abnahme | Offen |

- `npm --prefix plugins/easyverein test` führt die Tests mit synthetischen Mitgliedsdaten und simulierten easyVerein- und BlockSign-Diensten aus.
- `scripts/build-record-app.sh easyverein` baut `build/blocksign-esign-easyverein.zip`.
- Die Live-Abnahme mit einem freigeschalteten easyVerein-Verein und einem BlockSign-Testkonto ist offen. Dabei sind insbesondere die minimalen Rollenrechte, die Token-Erneuerung sowie der Download und die bestätigte Rückablage einer synthetischen Antrags-PDF zu prüfen. Es werden keine echten Aufnahmeanträge versendet oder unterschrieben.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
