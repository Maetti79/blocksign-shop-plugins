# BlockSign eSign für Pipedrive · 0.2.2

[Projektübersicht auf Deutsch](../../liesmich.md#crm-integrationen) · [English overview](../../README.md#crm-integrations) · [ZIP herunterladen](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip)

Wähle ein PDF aus den Dateien eines Deals. Gib die E-Mail-Adresse des Empfängers ein und wähle den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES). Bei Signaturen legst du PDF-Seite, X- und Y-Position fest. BlockSign versendet die Einladung per E-Mail.

Klicke beim Vorgang auf **Status aktualisieren**. Nach der Bestätigung kannst du das PDF herunterladen und im selben Deal ablegen. Bei Signaturen steht der Audit-Trail als JSON zum Download bereit. Wenn der Ausgang einer Ablage unklar ist, prüft **Ablage prüfen** Dateiname und Inhalt am Deal.

Bei **Versand unklar** fragt die App über **Status aktualisieren** den vorhandenen Signaturauftrag ab. Sie sendet die Einladung dabei kein zweites Mal. Bleibt die Rückmeldung aus, prüfe die angezeigte Referenz in BlockSign, bevor du eine neue Einladung erstellst.

Die Auswahl verwendet den sichtbaren Dateinamen und berücksichtigt auch direkt bei Pipedrive gespeicherte PDFs mit internem S3-Speichernamen. Extern verknüpfte Dateien, etwa aus Google Drive, bleiben ausgeblendet. Die Ablage gilt erst als bestätigt, wenn Deal, Dateiname und SHA-256-Prüfsumme übereinstimmen.

## Einrichtung

1. Entpacke das ZIP. Installiere Node.js 24. Richte einen Prozess pro Pipedrive-Konto und ein dauerhaftes, nur für den Dienst zugängliches Datenverzeichnis ein.
2. Richte einen HTTPS-Reverse-Proxy mit SSO oder einem anderen Team-Login ein. Lasse ihn `X-BlockSign-Operator` aus der geprüften Benutzeridentität und `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis setzen. Der Proxy muss gleichnamige eingehende Client-Header überschreiben. Halte den Listen-Port intern.
3. Hinterlege das Pipedrive-API-Token eines Kontos mit den erforderlichen Deal- und Dateirechten. Alle Operatoren verwenden denselben API-Zugang. Vergib den Teamzugang nur an Personen, die auf die damit sichtbaren Deals und Dateien zugreifen dürfen. Die App speichert die Vorgänge je Operator und Deal. [Pipedrive API-Dokumentation](https://developers.pipedrive.com/docs/api/v1/) · [Files API](https://developers.pipedrive.com/docs/api/v1/Files)
4. Konfiguriere die Variablen in der Dienstumgebung.

| Variable | Wert |
| --- | --- |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-API-Key |
| `PIPEDRIVE_COMPANY_HOST` | Pipedrive-Kontodomain, z. B. `meinteam.pipedrive.com` |
| `PIPEDRIVE_API_TOKEN` | Pipedrive-API-Token |
| `PIPEDRIVE_PUBLIC_URL` | Öffentliche HTTPS-Origin des Proxys, z. B. `https://esign.example.org` |
| `PIPEDRIVE_PROXY_SECRET` | 32 zufällige Bytes in Hex, z. B. aus `openssl rand -hex 32` |
| `PIPEDRIVE_STORAGE_DIR` | Dauerhaftes, privates Datenverzeichnis |
| `PIPEDRIVE_STORAGE_KEY` | 32 zufällige Bytes in Base64, z. B. aus `openssl rand -base64 32` |
| `PIPEDRIVE_DOWNLOAD_HOSTS` | Optional. Kommagetrennte, exakte HTTPS-Hostnamen für signierte Weiterleitungen beim Dateidownload. Das API-Token wird nur an den ursprünglichen Pipedrive-Endpunkt gesendet. |
| `HOST`, `PORT` | Optional. Standard `127.0.0.1:3000` |

```sh
npm --prefix plugins/pipedrive start
```

Öffne `/pipedrive` und gib die Deal-ID ein. Für einen Direktlink nutze `/pipedrive?record=123`. Verwende direkt in Pipedrive abgelegte PDFs bis 10 MiB. Zurückgeschriebene Dateien übernehmen den Zugriff des Deals. Sichere die SQLite-Datenbank und den Schlüssel getrennt.

### Optionaler Menüeintrag am Deal

Für eine bereits beim Pipedrive Developer Hub registrierte App lege unter **App extensions → Links** einen Eintrag **Mit BlockSign senden** für die Deal-Detailansicht an. Als Ziel-URL dient z. B. `https://esign.example.org/pipedrive`. Die App öffnet den Deal anhand von `resource=deal&selectedIds=123` und prüft unabhängig davon den Teamzugang und die Deal-ID. [Pipedrive Link Actions](https://pipedrive.readme.io/docs/app-extensions-actions)

Verwende für Menüeinträge die URL ohne `record`. Die App lehnt mehrdeutige Links mit beiden Arten der Datensatzauswahl ab.

## Paket testen

```sh
node --test tests/pipedrive.mjs
```

Die Tests simulieren Pipedrive und BlockSign. Die Abnahme mit freigeschalteten Konten steht aus. Die Integration wird als selbst gehostete Web-App ausgeliefert.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
