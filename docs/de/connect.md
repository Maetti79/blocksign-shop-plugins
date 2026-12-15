# BlockSign Connect einrichten

[Alle Integrationen und Pakete](../connect-matrix.md) · [English](../connect.md)

Verwende das ZIP aus einem erfolgreichen CI-Lauf mit Connect. Ein älteres Release kann noch ausschließlich API-Keys unterstützen. Melde dich auf der von BlockSign angezeigten Seite an, wähle deine Organisation und bestätige den angezeigten Code. Falls erforderlich, schließe die Abrechnung dort ab. Das Plugin braucht weder dein BlockSign-Passwort noch Kartendaten. Bestätige nur Codes, die du selbst angefordert hast.

## Server-Apps mit Node.js 24

Entpacke das ZIP vollständig. Wechsle in das Verzeichnis mit `blocksign.mjs`. Nur bei Nextcloud ist vorher `npm run dependencies` erforderlich. Nutze für alle Schritte dasselbe Dienstkonto und pro Mandant eine eigene Konfiguration.

```sh
export BLOCKSIGN_CONNECT_FILE="$HOME/.config/blocksign/mandant-a/connection.json"
npm run setup
npm run blocksign -- test
npm start
```

Die Standarddatei liegt unter `~/.config/blocksign/<integration>/connection.json`. Der Assistent fragt fehlende Fremdzugänge ab und speichert sie getrennt in `connection.json.app.json`. Die Datei enthält auch lokal erzeugte Schlüssel. Bewahre sie außerhalb des Webroots auf. Richte den Reverse Proxy und plattformspezifische Freigaben gemäß der jeweiligen Anleitung ein. Nutze für einen zweiten Mandanten einen eigenen Speicher, eine eigene Warteschlange und eine andere Verbindung.

`signatureReady` bezieht sich auf BlockSign. Die Fremdplattform wird separat unter `provider` ausgewiesen. Bei `verified` war die lesende Prüfung erfolgreich. Bei `settings only` fehlen die Bestätigung durch das Fremdsystem und gegebenenfalls dessen eigener Anmeldevorgang. Bei `failed` die Konfiguration überprüfen. Bei `missingScopes` mit `signatures:write` ist die Signaturvorbereitung gesperrt.

## PHP-Shops

Installiere das komplette Plugin über die Shopverwaltung. Für die CLI im Modulverzeichnis brauchst du PHP 8.1 oder neuer und cURL sowie die vom jeweiligen Shop geforderte PHP-Version.

```sh
export BLOCKSIGN_CONNECT_FILE=/var/lib/blocksign/shop-a/connection.json
php blocksign.php setup
php blocksign.php status
```

Setze denselben absoluten Pfad für Webprozess und Worker. Das übergeordnete Verzeichnis muss dem Dienstkonto gehören und Modus 0700 haben. WooCommerce und PrestaShop bieten auch einen geschützten Admin-Dialog. PrestaShop Checkout übernimmt die Verbindung des Hauptmoduls. Shopware, JTL-Shop und Magento nutzen die CLI. Bei Magento hat der serverseitige API-Key Vorrang vor dem gespeicherten Shop-Schlüssel und Connect. Bis zur Freischaltung im Manifest den API-Key verwenden. Eine gemeinsame PHP-Umgebung darf nur einer BlockSign-Organisation zugeordnet werden. Für getrennte Organisationen getrennte Worker und Verzeichnisse verwenden.

## Anmeldung und Abrechnung

Im interaktiven Terminal zeigt `setup` einen QR-Code und einen separaten Kurzcode. Scanne den QR-Code mit deinem Smartphone oder öffne den angezeigten Link. Melde dich an oder registriere dich und wähle deine Organisation. Gib nur einen Kurzcode ein, den du selbst angefordert hast. Die QR-Codes enthalten ausschließlich feste öffentliche BlockSign-Adressen. Mit `--no-qr` verwendest du nur Text.

Falls BlockSign eine Einrichtung oder Prüfung der Abrechnung verlangt, überprüfe im Browser zuerst die Organisation. Zahlungsdaten gibst du ausschließlich beim Zahlungsanbieter ein. Ist die Abrechnungsseite nicht erreichbar, meldet die CLI `billing_page_unavailable`. Shopify verwendet den für den Shop vorgesehenen Weg.

Nach Anzeige des Abrechnungslinks prüft der Assistent bis zu fünf Minuten lang höchstens alle fünf Sekunden den Verbindungsstatus. Längere Wartezeiten des Servers haben Vorrang. Mit Strg+C kannst du abbrechen. `--no-wait`, `--json` und `--non-interactive` überspringen das Warten auf die Abrechnung. Starte `setup` mit demselben Profil erneut, um fortzufahren. Ein Browser-Rücksprung allein reicht für die Versandfreigabe nicht aus.

## Sonderfälle und Betrieb

Odoo nutzt den BlockSign-Reiter des Unternehmens. Bei n8n und Node-RED funktioniert auch `npm run setup` im jeweiligen ZIP. Für n8n erfordert Connect einen eigenen Server mit der privaten Erweiterung. Die bisherigen Vorlagen mit Header Auth bleiben erhalten. OpenAI MCP nutzt weiterhin OAuth mit PKCE. Shopify benötigt einen eigenen Prozess je Shop und die Shopify-Freigabe.

Ein bereits konfigurierter API-Key hat Vorrang. Beim Wechsel alle offenen Aufträge abschließen und Datenbank, Archiv sowie Verschlüsselungsschlüssel sichern. Bei abgebrochenem Tokenwechsel die alte Installation in BlockSign prüfen und widerrufen. Eine verwaiste Sperrdatei erst entfernen, wenn alle Worker gestoppt sind. `logout --yes` trennt die ausgewählte Installation. Das Firmenabo bleibt bestehen.

Für Skripte stehen `--config`, `--non-interactive` und `--json` bereit. Exitcode 0 meldet eine erfolgreich ausgeführte Prüfung, 2 meldet fehlende Voraussetzungen und 1 einen Fehler. `billing` prüft die bestehende Verbindung, Rechte und Erreichbarkeit der Abrechnungsseite, `update` den Weg zum Paketupdate. Der Assistent führt kein stilles Update durch.

JTL-Wawi und Propstack können mit `JTL_WAWI_TEST_ORDER_ID` und `PROPSTACK_TEST_CONTACT_ID` jeweils einen freigegebenen Testdatensatz lesen. Ohne diese Angabe prüfen sie die Einstellungen. onOffice und assfinet benötigen einen Start über die jeweilige Plattform oder die Benutzerfreigabe. Shopify prüft die konfigurierte Shop-Domain über eine lesende Abfrage.

Die eigenständigen npm- und Composer-CLIs vergleichen mit `blocksign update --from VERZEICHNIS --json` die installierten Versionen mit den lokalen Paketen. Lege die passende blocksign-versions.json zu den Archiven aus demselben vertrauenswürdigen CI-Lauf. Mit `--apply --yes` bestätigst du das lokale Update ausdrücklich. Composer verwendet dafür das konfigurierte Artefaktverzeichnis. ZIP-Plugins aktualisierst du separat. In PHP und Node bleibt nach dem Abmelden eine private .organization-Datei erhalten. Verwende für eine neue Organisation ein neues Profil und einen eigenen Datenspeicher.

## SSH, Docker und Berechtigungen

Nutze für SSH ein interaktives Terminal. In Docker ein privates Verzeichnis dauerhaft einbinden und denselben Benutzer, dieselbe Umgebung und denselben Konfigurationspfad für Einrichtung und Betrieb verwenden. Für einen Compose-Dienst namens `worker` im Modulverzeichnis eignet sich `docker compose exec worker npm run setup` oder `docker compose exec worker php blocksign.php setup`. Die Freigabe am Handy benötigt nur den Link und den Kurzcode. In automatisierten Jobs mit `--non-interactive --json` bleiben alle Dialoge aus.

Fehlen Rechte, schließe laufende Vorgänge ab und bestätige die notwendigen Berechtigungen erneut in BlockSign. Die Freigaben bestehender Installationen ändern sich nicht automatisch. Bei `contact_workspace_admin` oder `blocked` prüft die Administration der Organisation den Zugang. Bei `past_due` das bestehende Abo klären. Kein weiteres Abo abschließen. Neukunden bestätigen die Konditionen für das Basisabo und die nutzungsabhängigen Kosten im Browser selbst.

## CLI-Pakete aus dem CI-Build

Lade das Artefakt `blocksign-esign-sdks` aus einem erfolgreichen Build. Die Pakete sind lokal installierbar. Für Composer nur die beiden ZIP-Dateien in das Verzeichnis `artifacts` legen und die PHP-Erweiterungen cURL und ZIP aktivieren. Verwende pro Installation eine Laufzeit und ein eigenes Profil.

```sh
npm install --ignore-scripts ./blocksign-esign-core-0.4.0.tgz ./blocksign-cli-0.2.0.tgz
node_modules/.bin/blocksign setup --integration lexware-office --config /private/lexware/connection.json
```

```sh
composer config repositories.blocksign artifact "$PWD/artifacts"
composer require blocksign/esign-core:0.4.0 blocksign/cli:0.2.0
vendor/bin/blocksign setup --integration woocommerce --config /private/shop/connection.json
```

Die eigenständige CLI prüft die BlockSign-Verbindung. Für die Fremdsystemprüfung nutze das jeweilige Integrationspaket.
