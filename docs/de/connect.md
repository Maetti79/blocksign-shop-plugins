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

Setze denselben absoluten Pfad für Webprozess und Worker. Das übergeordnete Verzeichnis muss dem Dienstkonto gehören und Modus 0700 haben. WooCommerce und PrestaShop bieten auch einen geschützten Admin-Dialog. PrestaShop Checkout übernimmt die Verbindung des Hauptmoduls. Shopware und JTL-Shop verwenden die CLI. Eine gemeinsame PHP-Umgebung darf nur einer BlockSign-Organisation zugeordnet werden. Für getrennte Organisationen getrennte Worker und Verzeichnisse verwenden.

## Sonderfälle und Betrieb

Odoo nutzt den BlockSign-Reiter des Unternehmens. Bei n8n und Node-RED liegt der Einstieg `node blocksign.mjs setup` im jeweiligen ZIP. Für n8n erfordert Connect einen eigenen Server mit der privaten Erweiterung. Die bisherigen Vorlagen mit Header Auth bleiben erhalten. OpenAI MCP nutzt weiterhin OAuth mit PKCE. Shopify benötigt einen eigenen Prozess je Shop und die Shopify-Freigabe.

Ein bereits konfigurierter API-Key hat Vorrang. Beim Wechsel alle offenen Aufträge abschließen und Datenbank, Archiv sowie Verschlüsselungsschlüssel sichern. Bei abgebrochenem Tokenwechsel die alte Installation in BlockSign prüfen und widerrufen. Eine verwaiste Sperrdatei erst entfernen, wenn alle Worker gestoppt sind. `logout --yes` trennt die ausgewählte Installation. Das Firmenabo bleibt bestehen.

Für Skripte stehen `--config`, `--non-interactive` und `--json` bereit. Exitcode 0 meldet eine erfolgreich ausgeführte Prüfung, 2 meldet fehlende Voraussetzungen und 1 einen Fehler. `billing` zeigt die Abrechnungsseite, `update` den Weg zum Paketupdate. Der Assistent führt kein stilles Update durch.

JTL-Wawi und Propstack können mit `JTL_WAWI_TEST_ORDER_ID` und `PROPSTACK_TEST_CONTACT_ID` jeweils einen freigegebenen Testdatensatz lesen. Ohne diese Angabe prüfen sie die Einstellungen. onOffice und assfinet benötigen einen Start über die jeweilige Plattform oder die Benutzerfreigabe. Shopify prüft die konfigurierte Shop-Domain über eine lesende Abfrage.

Die eigenständigen npm- und Composer-CLIs vergleichen mit `blocksign update --from VERZEICHNIS --json` die installierten Versionen mit den lokalen Paketen. Lege die passende blocksign-versions.json zu den Archiven aus demselben vertrauenswürdigen CI-Lauf. Mit `--apply --yes` bestätigst du das lokale Update ausdrücklich. Composer verwendet dafür das konfigurierte Artefaktverzeichnis. ZIP-Plugins aktualisierst du separat. In PHP und Node bleibt nach dem Abmelden eine private .organization-Datei erhalten. Verwende für eine neue Organisation ein neues Profil und einen eigenen Datenspeicher.
