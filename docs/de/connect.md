# BlockSign Connect einrichten

[Alle Integrationen und Pakete](../connect-matrix.md) · [English](../connect.md)

Verwende das ZIP aus einem erfolgreichen CI-Lauf mit Connect. Ein älteres Release kann noch ausschließlich API-Keys unterstützen. Melde dich auf der von BlockSign angezeigten Seite an, wähle deine Organisation und bestätige den angezeigten Code. Falls erforderlich, schließe die Abrechnung dort ab. Das Plugin braucht weder dein BlockSign-Passwort noch Kartendaten. Bestätige nur Codes, die du selbst angefordert hast.

## Vom Original-PDF zur Bestätigung

1. Wähle die PDF im Shop, CRM, ERP oder Dokumentensystem aus. Auch eine dort erzeugte Rechnung oder die PDF-Datei eines Workflows ist geeignet. Die Integration lädt eine Kopie hoch. Eine vorhandene BlockSign-ID dient zum Fortsetzen eines Vorgangs.
2. Verbinde den Workspace mit BlockSign Connect oder einem API-Key. Der OpenAI-MCP-Client nutzt seine eigene OAuth-Anmeldung. PrestaShop Checkout übernimmt die Verbindung des Hauptmoduls.
3. Gib die E-Mail-Adresse an. Vor- und Nachname sind optional und dürfen jeweils bis zu 100 Zeichen enthalten. Wähle Signatur (`signature`) oder Zustellnachweis (`pod`). Beide unterstützen EES (`aes`), FES (`fes`) und QES (`qes`). Nur für eine Signatur gibst du die Seite ab 1 und X/Y in PDF-Punkten ab der linken oberen Ecke der Seite an.
4. Speichere die Dokument- und Vorgangs-ID. Prüfe bei unklarem Versand den vorhandenen Status in BlockSign, bevor du einen weiteren Vorgang startest. Eine Einladung allein bestätigt weder Unterschrift noch Zustellung.

Vor der Unterschrift oder Empfangsbestätigung prüft BlockSign das Enrollment des Empfängers für die gewählte Stufe. Ist es erforderlich und fehlt es, führt BlockSign einmalig durch das Enrollment und setzt denselben Vorgang fort. Ein gültiges passendes Enrollment wird wiederverwendet. Eine weitere Einladung entfällt. Alte Angaben wie `level=pod` entsprechen PoD mit EES. Prüfe vor dem Einsatz von PoD mit FES oder QES, ob der eSign-Server die gewählte Stufe für PoD unterstützt.

BlockSign Billing rechnet direkte Integrationen, API und MCP über den gewählten Workspace ab. Das gilt auch für das selbst gehostete Shopify-Paket. Nur ein verifizierter Auftrag aus der Shopify-App-Store-Installation kann Shopify App Pricing nutzen. Eine abgeschlossene Signatur oder bestätigte Zustellung (PoD) zählt als eine Einheit `signature`. Bei einem App-Store-Auftrag wird diese Einheit ausschließlich als Shopify-Ereignis `digital-signatur` mit Menge 1 gemeldet. Upload, Einladung und bloßes Öffnen zählen nicht. Im Status und im Nachweis bleibt die Zustellung als PoD gekennzeichnet. Bei einem Fehler bleibt das Ereignis dem Shopify-Kanal zugeordnet. Die Zahlung für die Bestellung im Shop ist davon unabhängig.

## Server-Apps mit Node.js 24

Entpacke das ZIP vollständig. Wechsle in das Verzeichnis mit `blocksign.mjs`. Nur bei Nextcloud ist vorher `npm run dependencies` erforderlich. Nutze für alle Schritte dasselbe Dienstkonto und pro Mandant eine eigene Konfiguration.

```sh
export BLOCKSIGN_CONNECT_FILE="$HOME/.config/blocksign/mandant-a/connection.json"
npm run connect
npm run blocksign -- test
```

Die Standarddatei liegt unter `~/.config/blocksign/<integration>/connection.json`. Der Assistent fragt fehlende Fremdzugänge ab und speichert sie getrennt in `connection.json.app.json`. Die Datei enthält auch lokal erzeugte Schlüssel. Bewahre sie außerhalb des Webroots auf. Richte den Reverse Proxy und plattformspezifische Freigaben gemäß der jeweiligen Anleitung ein. Nutze für einen zweiten Mandanten einen eigenen Speicher, eine eigene Warteschlange und eine andere Verbindung.

Starte den Dienst mit `npm start` erst nach erfolgreicher Prüfung. `signatureReady` bezieht sich auf BlockSign. Die Fremdplattform wird separat unter `provider` ausgewiesen. Bei `verified` war die lesende Prüfung erfolgreich. Bei `settings only` fehlen die Bestätigung durch das Fremdsystem und gegebenenfalls dessen eigener Anmeldevorgang. Bei `failed` die Konfiguration überprüfen. Bei `missingScopes` mit `signatures:write` ist die Signaturvorbereitung gesperrt.

## PHP-Shops

Installiere das komplette Plugin über die Shopverwaltung. Für die CLI im Modulverzeichnis brauchst du PHP 8.1 oder neuer und cURL sowie die vom jeweiligen Shop geforderte PHP-Version.

```sh
export BLOCKSIGN_CONNECT_FILE=/var/lib/blocksign/shop-a/connection.json
php blocksign.php connect
php blocksign.php status
```

Setze denselben absoluten Pfad für Webprozess und Worker. Das übergeordnete Verzeichnis muss dem Dienstkonto gehören und Modus 0700 haben. WooCommerce und PrestaShop bieten auch einen geschützten Admin-Dialog. PrestaShop Checkout übernimmt die Verbindung des Hauptmoduls. Shopware, JTL-Shop und Magento nutzen die CLI. Bei Magento hat der serverseitige API-Key Vorrang vor dem gespeicherten Shop-Schlüssel und Connect. Eine gemeinsame PHP-Umgebung darf nur einer BlockSign-Organisation zugeordnet werden. Für getrennte Organisationen getrennte Worker und Verzeichnisse verwenden.

## Anmeldung und Abrechnung

`npm run setup` und `php blocksign.php setup` bleiben als gleichwertige Befehle erhalten. Mit der eigenständigen CLI verwende `blocksign connect --integration ID --config /private/profil/connection.json`. Bei einem vorhandenen Profil prüft die CLI zuerst den Status. Die verdeckte Abfrage `LEXWARE_OFFICE_API_KEY` gehört zu Lexware Office.

1. Der Kurzcode hat 4 bis 24 Zeichen. Scanne den lokal erzeugten QR-Code. Liefert eSign eine zum Kurzcode passende `verification_uri_complete`, übernimmt der Browser den öffentlichen Code aus dem URL-Fragment. Fehlt der Link, passt er nicht zum Code oder ist der kodierte Wert länger als 32 Zeichen, öffne https://blocksign.io/connect und gib den angezeigten Kurzcode ein. Auf schmalen Terminals bleibt der Textweg verfügbar. Für reine Textausgabe nutze `npm run connect -- --no-qr` oder `php blocksign.php connect --no-qr`.
2. Melde dich im Browser an oder registriere dich. Wähle den Workspace oder lege ihn an. Vergleiche Kurzcode, Integration und Rechte vor der Bestätigung. Bei Abweichungen brich ab. Gib Code, QR und Terminalmitschnitte nicht weiter.
3. Schließe bei Bedarf die Abrechnung im selben Browser ab. Kartendaten gibst du ausschließlich beim Zahlungsanbieter ein. Bei älteren Servern, beim Fortsetzen oder mit `billing` kann die CLI einen geprüften Link zur Abrechnung anzeigen. Falls die Seite nicht erreichbar ist, meldet sie `billing_page_unavailable`.

Während der Abrechnung prüft der Assistent bis zu fünf Minuten lang höchstens alle fünf Sekunden den Verbindungsstatus. Längere Wartezeiten des Servers haben Vorrang. Mit Strg+C kannst du abbrechen. `--no-wait`, `--json` und `--non-interactive` überspringen das Warten auf die Abrechnung. Starte `connect` mit demselben Profil erneut, um fortzufahren. Ein Browser-Rücksprung allein reicht für die Versandfreigabe nicht aus.

## Sonderfälle und Betrieb

Odoo zeigt im BlockSign-Reiter des Unternehmens den geprüften Direktlink an, wenn er verfügbar ist. Bei n8n und Node-RED funktioniert auch `npm run connect` im jeweiligen ZIP. Für n8n erfordert Connect einen eigenen Server mit der privaten Erweiterung. Die bisherigen Vorlagen mit Header Auth bleiben erhalten. OpenAI MCP nutzt weiterhin OAuth mit PKCE. Shopify benötigt einen eigenen Prozess je Shop und die Shopify-Freigabe.

Ein bereits konfigurierter API-Key hat Vorrang. Beim Wechsel alle offenen Aufträge abschließen und Datenbank, Archiv sowie Verschlüsselungsschlüssel sichern. Bei abgebrochenem Tokenwechsel die alte Installation in BlockSign prüfen und widerrufen. Eine verwaiste Sperrdatei erst entfernen, wenn alle Worker gestoppt sind. `logout --yes` trennt die ausgewählte Installation. Das Firmenabo bleibt bestehen.

Für Skripte stehen `--config`, `--non-interactive` und `--json` bereit. Exitcode 0 meldet eine erfolgreich ausgeführte Prüfung, 2 meldet fehlende Voraussetzungen und 1 einen Fehler. `billing` prüft die bestehende Verbindung, Rechte und Erreichbarkeit der Abrechnungsseite, `update` den Weg zum Paketupdate. Der Assistent führt kein stilles Update durch.

JTL-Wawi und Propstack können mit `JTL_WAWI_TEST_ORDER_ID` und `PROPSTACK_TEST_CONTACT_ID` jeweils einen freigegebenen Testdatensatz lesen. Ohne diese Angabe prüfen sie die Einstellungen. onOffice und assfinet benötigen einen Start über die jeweilige Plattform oder die Benutzerfreigabe. Shopify prüft die konfigurierte Shop-Domain über eine lesende Abfrage.

Die eigenständigen npm- und Composer-CLIs vergleichen mit `blocksign update --from VERZEICHNIS --json` die installierten Versionen mit den lokalen Paketen. Lege die passende blocksign-versions.json zu den Archiven aus demselben vertrauenswürdigen CI-Lauf. Mit `--apply --yes` bestätigst du das lokale Update ausdrücklich. Composer verwendet dafür das konfigurierte Artefaktverzeichnis. ZIP-Plugins aktualisierst du separat. In PHP und Node bleibt nach dem Abmelden eine private .organization-Datei erhalten. Verwende für eine neue Organisation ein neues Profil und einen eigenen Datenspeicher.

## SSH, Docker und Berechtigungen

Nutze für SSH ein interaktives Terminal. In Docker ein privates Verzeichnis dauerhaft einbinden und denselben Benutzer, dieselbe Umgebung und denselben Konfigurationspfad für Einrichtung und Betrieb verwenden. Für einen Compose-Dienst namens `worker` im Modulverzeichnis eignet sich `docker compose exec worker npm run connect` oder `docker compose exec worker php blocksign.php connect`. Die Freigabe am Handy benötigt nur den Link und den Kurzcode. In automatisierten Jobs mit `--non-interactive --json` entfallen Dialoge, Kurzcode und QR. Für die Freigabe müssen Standardeingabe und Fehlerausgabe mit dem Terminal verbunden sein.

Fehlen Rechte, schließe laufende Vorgänge ab und bestätige die notwendigen Berechtigungen erneut in BlockSign. Die Freigaben bestehender Installationen ändern sich nicht automatisch. Bei `contact_workspace_admin` oder `blocked` prüft die Administration der Organisation den Zugang. Bei `past_due` das bestehende Abo klären. Kein weiteres Abo abschließen. Neukunden bestätigen die Konditionen für das Basisabo und die nutzungsabhängigen Kosten im Browser selbst.

## CLI-Pakete aus dem CI-Build

Lade das Artefakt `blocksign-esign-sdks` aus einem erfolgreichen Build. Die Pakete sind lokal installierbar. Für Composer nur die beiden ZIP-Dateien in das Verzeichnis `artifacts` legen und die PHP-Erweiterungen cURL und ZIP aktivieren. Verwende pro Installation eine Laufzeit und ein eigenes Profil.

```sh
npm install --ignore-scripts ./blocksign-esign-core-0.5.1.tgz ./blocksign-cli-0.3.1.tgz
node_modules/.bin/blocksign connect --integration lexware-office --config /private/lexware/connection.json
```

```sh
composer config repositories.blocksign artifact "$PWD/artifacts"
composer require blocksign/esign-core:0.5.1 blocksign/cli:0.3.1
vendor/bin/blocksign connect --integration woocommerce --config /private/shop/connection.json
```

Die eigenständige CLI prüft die BlockSign-Verbindung. Für die Fremdsystemprüfung nutze das jeweilige Integrationspaket.
