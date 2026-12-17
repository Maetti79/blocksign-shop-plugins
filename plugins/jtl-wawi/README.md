# BlockSign eSign für JTL-Wawi · 0.2.2

[Projektübersicht auf Deutsch](../../liesmich.md#erp-integrationen) · [English overview](../../README.md#erp-integrations) · [ZIP im jeweiligen Prüflauf unter blocksign-esign-jtl-wawi](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Die Web-App arbeitet mit Verkaufsaufträgen der JTL-Wawi-API v2. Öffne einen Auftrag über seine interne UUID, erzeuge ein PDF aus dem Auftrag oder wähle einen PDF-Anhang. Gib die E-Mail-Adresse des Empfängers ein und wähle den Dokumenttyp (Signatur oder Zustellnachweis) und die Stufe (EES, FES oder QES). Bei Signaturen legst du PDF-Seite, X- und Y-Position fest. BlockSign versendet die Einladung per E-Mail.

Öffne den Auftrag später erneut und wähle **Status aktualisieren**. Nach Bestätigung kannst du das PDF herunterladen und direkt am Auftrag ablegen. Bei Signaturen steht außerdem der Audit-Trail als JSON zum Download bereit. Wenn der Ausgang einer Ablage unklar ist, prüft **Ablage prüfen** Dateiname und Inhalt am Auftrag.

Bei **Versand unklar** fragt **Status aktualisieren** den vorhandenen Signaturauftrag bei BlockSign ab. Auch ein erneutes Absenden desselben Formulars löst dann keine zweite Einladung aus. Das gilt auch für alte Vorgänge in der Phase `send`. Bleibt der Versand unklar, prüfe die angezeigte Referenz in BlockSign, bevor du einen neuen Vorgang startest.

## Einrichtung

1. Entpacke das ZIP. Installiere Node.js 24 und richte einen einzelnen Prozess pro Wawi-Mandant und Konfiguration ein. Lege ein dauerhaftes, nur für den Dienst zugängliches Datenverzeichnis an.
2. Richte einen HTTPS-Reverse-Proxy mit SSO oder einem anderen Team-Login ein. Lasse ihn `X-BlockSign-Operator` aus der geprüften Benutzeridentität und `X-BlockSign-Proxy-Key` aus dem gemeinsamen Geheimnis setzen. Der Proxy muss gleichnamige eingehende Client-Header überschreiben. Halte den Listen-Port intern. Vergib den Teamzugang nur an Personen, die auf die Daten des angeschlossenen Wawi-Mandanten im Umfang des API-Schlüssels zugreifen dürfen. Die App speichert die Vorgänge je Operator und Auftrag.
3. Konfiguriere diese Variablen in der Dienstumgebung.

| Variable | Wert |
| --- | --- |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign-API-Key |
| `JTL_WAWI_PUBLIC_URL` | Öffentliche HTTPS-Origin des Proxys, z. B. `https://esign.example.org` |
| `JTL_WAWI_PROXY_SECRET` | 32 zufällige Bytes in Hex, z. B. aus `openssl rand -hex 32` |
| `JTL_WAWI_STORAGE_DIR` | Dauerhaftes, privates Datenverzeichnis |
| `JTL_WAWI_STORAGE_KEY` | 32 zufällige Bytes in Base64, z. B. aus `openssl rand -base64 32` |
| `JTL_WAWI_FORM_ID` | Optional. Vorlagen-UUID für den PDF-Export |
| `JTL_WAWI_COMPANY_ID` | Optional. Firmen-ID für den API-Header `x-companyid` |
| `HOST`, `PORT` | Optional. Standard `127.0.0.1:3000` |

Beispiel für einen lokalen Dienst mit vorgeschaltetem Team-Login. Ersetze die leeren Werte gemäß den Tabellen und halte die Konfiguration außerhalb öffentlich zugänglicher Verzeichnisse.

```dotenv
BLOCKSIGN_ESIGN_API_KEY=
JTL_WAWI_PUBLIC_URL=https://esign.example.org
JTL_WAWI_PROXY_SECRET=
JTL_WAWI_STORAGE_DIR=/var/lib/blocksign/jtl-wawi
JTL_WAWI_STORAGE_KEY=
JTL_WAWI_API_BASE=http://127.0.0.1:64110/api/eazybusiness/
JTL_WAWI_API_KEY=
JTL_WAWI_APP_ID=
JTL_WAWI_APP_VERSION=
JTL_WAWI_CHALLENGE=
```

### Lokale JTL-Wawi-API

Starte die JTL-Wawi-API und aktiviere die App-Registrierung in der Wawi. Sende den Registrierungs-POST für API-Version 2.0 mit einem Challenge-Code (maximal 30 Zeichen) an den in JTL beschriebenen Endpunkt `authentication`. Bestätige die Berechtigungen in der Wawi und rufe anschließend mit derselben Challenge den API-Key über `GET authentication/{registrationId}` ab. Verwende die Rechte für Lesen und Schreiben von Verkaufsaufträgen und Anhängen, die deine v2-Swagger-Dokumentation anzeigt. [JTL-App-Registrierung und HTTP-Header](https://developer.jtl-software.com/cloud/guides/essentials/authentication/oauth2-flow.md) · [JTL-Wawi-API im JTL-Guide](https://guide.jtl-software.com/jtl-wawi/jtl-wawi-api/)

| Variable | Wert |
| --- | --- |
| `JTL_WAWI_API_BASE` | Standard `http://127.0.0.1:64110/api/eazybusiness/`. Für Zugriff über das Netzwerk verwende HTTPS. |
| `JTL_WAWI_ORDER_RESOURCE` | Standard `salesOrders` gemäß ERP REST v2. Nur für eine ältere lokale API mit abweichendem Swagger auf `sales-orders` setzen. |
| `JTL_WAWI_API_KEY` | Permanenter API-Key aus der Registrierung |
| `JTL_WAWI_APP_ID` | App-Kennung aus der Registrierung für `x-appid` |
| `JTL_WAWI_APP_VERSION` | Registrierte App-Version |
| `JTL_WAWI_CHALLENGE` | Challenge-Code aus der Registrierung |

### JTL Cloud

Registriere die App im JTL Partner Portal und stelle sicher, dass der Zielmandant verbunden und die App installiert ist. Gib der Installation nur die in der aktuellen API-Referenz ausgewiesenen Rechte zum Lesen von Verkaufsaufträgen sowie zum Lesen und Erstellen ihrer Dateien. Die Cloud-Aufrufe senden neben OAuth und Mandanten-ID auch die registrierte App-Kennung und Version. [Auftragsdatei lesen](https://developer.jtl-software.com/api-reference/v2.0/salesorder/query-sales-order-file-data) · [Auftragsdatei erstellen](https://developer.jtl-software.com/api-reference/v2.0/salesorder/create-sales-order-file) · [Auftrags-PDF erzeugen](https://developer.jtl-software.com/api-reference/v2.0/salesorder/pdf-sales-order)

| Variable | Wert |
| --- | --- |
| `JTL_WAWI_TENANT_ID` | UUID des freigeschalteten Zielmandanten, aktiviert den Cloud-Modus |
| `JTL_WAWI_CLIENT_ID` | Client-ID aus dem JTL Partner Portal |
| `JTL_WAWI_CLIENT_SECRET` | Client-Secret aus dem JTL Partner Portal |
| `JTL_WAWI_APP_ID` | Registrierte App-Kennung für den erforderlichen Header `x-appid` |
| `JTL_WAWI_APP_VERSION` | Registrierte App-Version für den erforderlichen Header `x-appversion` |

### Dienst starten

Übergebe die Variablen an den Dienstprozess. Verwende in Direktlinks genau einen `record`-Parameter mit der Auftrags-UUID. Mehrere Angaben führen zu HTTP 422.

```sh
npm --prefix plugins/jtl-wawi start
```

Der Teamzugang liegt unter `/jtl-wawi`. Ein vorhandenes ERP-Leseverfahren kann aus `SalesOrder.id` die UUID übernehmen und einen Direktlink wie `/jtl-wawi?record=…` erzeugen. Das Quell-PDF darf bis zu 10 MiB groß sein. Der Dienst legt seine verschlüsselten Vorgangsdaten in SQLite ab. Sichere Datenbank und Schlüssel getrennt. Der Ablauf wird über die Team-App bedient und eignet sich für Vorgänge unabhängig vom Zahlungszeitpunkt.

```sh
node --test tests/jtl-wawi.mjs
```

Die Tests simulieren JTL-Wawi, JTL Cloud und BlockSign. Die Abnahme mit einem freigeschalteten Wawi-Mandanten und einem BlockSign-Konto steht aus.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
