# BlockSign eSign für Shopify

[Zur Projektübersicht](../../README.md)

Die App verbindet Shopify mit BlockSign. Bei regulären Bestellungen startet sie die Bestätigung nach Zahlung oder bei einem Bestellwert von 0 €. Für ausgewählte Varianten kann die App die Signatur vor der Zahlung einholen und anschließend einen Shopify-Rechnungslink erstellen.

## Empfänger und Abrechnung

Die Einladung verwendet die E-Mail-Adresse der Bestellung. Bei einer Bestätigung vor dem Kauf stammt sie aus dem Kundenkonto. Setze `includeCustomerName` in der privaten Konfiguration nur dann auf `true`, wenn der Zugriff auf Namen freigegeben ist. Die App fragt Vor- und Nachname nur dann ab und übernimmt sie bei übereinstimmender Kunden-ID und E-Mail-Adresse. Standardmäßig bleibt die Option aus.

Eine abgeschlossene elektronische Signatur oder ein bestätigter Zustellnachweis (PoD) zählt als eine Nutzung. Upload, Einladung und bloßes Öffnen sind keine Abschlüsse. Ein PoD bleibt im Nachweis eine Zustellung.

| Installation | Abrechnung pro Abschluss |
| --- | --- |
| Dieses selbst gehostete Paket mit API-Key oder Connect | Eine Einheit `signature` über BlockSign Billing im verbundenen Workspace |
| Separate, verifizierte App-Store-Installation | Ein Shopify-Ereignis `digital-signatur` mit Menge 1, ohne zusätzliche Belastung über BlockSign oder Stripe |

Der Adapter versendet keine Shopify-Nutzungsereignisse. Installiere für denselben Shop nur eine Variante, damit eine Bestellung nur einmal verarbeitet wird.

### Identifizierung und Kostenübernahme

Für EES fallen keine Identifizierungskosten an. Eine gültige, ausreichende Identifizierung für FES oder QES wird wiederverwendet. Eine erforderliche neue Identifizierung oder ein Upgrade ist eine eigene Leistung. Der Abschluss der Signatur oder des Zustellnachweises wird davon getrennt abgerechnet. Ein Artikelpreis von 0 € bedeutet nur, dass für den Artikel kein Betrag fällig ist.

Die Auswahl und Bestätigung des Zahlers gehört in den autorisierten BlockSign-Ablauf. Das Plugin verarbeitet keine Kartendaten und erlaubt keine Kostenübernahme über Produktfelder, Tags oder Eingaben des Käufers. Für die öffentliche App gilt zusätzlich die [Shopify-Abrechnungsrichtlinie](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements).

## Einrichten über die sieben Shopify-Felder

1. Lege die folgenden Definitionen in Shopify unter **Einstellungen → Metafelder und Metaobjekte** jeweils bei Produkten und Varianten an. Nutze den Namensraum `custom`, damit auch die eigenständige Integration diese Händlerfelder lesen kann.
2. Wähle eine neutrale, öffentlich zugängliche PDF-Vorlage aus **Inhalt → Dateien**. Personenbezogene Dokumente und die auszuliefernde Kaufdatei gehören in geschützte Ablagen. Speichere die übrigen Angaben am Produkt oder an der Variante.
3. Aktiviere in der privaten Konfiguration `"productMetafields": true`. Setze `"rules": []`, wenn alle Vorgaben aus Shopify kommen. Entferne nicht benötigte Beispielpfade und Beispielregeln. In bestehenden Konfigurationen bleibt die Auswertung ohne diese Option ausgeschaltet.
4. Öffne das Produkt erneut und prüfe die gespeicherten Werte. Jede gesetzte Variante überschreibt das entsprechende Produktfeld. Ein ungültiger Wert hält die Verarbeitung an. Bei einer passenden manuellen Regel hat diese Vorrang vor den sieben Feldern.

| Schlüssel | Shopify-Typ | Werte |
| --- | --- | --- |
| `blocksign_pdf` | Datei, einzeln | PDF-Vorlage |
| `blocksign_type` | Einzeiliger Text | Signatur oder PoD |
| `blocksign_level` | Einzeiliger Text | EES, FES oder QES |
| `blocksign_mode` | Einzeiliger Text | Nach Bezahlung oder Vor Bezahlung |
| `blocksign_page` | Ganze Zahl | Erste Seite ist 1 |
| `blocksign_x` | Ganze Zahl | Ab 0 |
| `blocksign_y` | Ganze Zahl | Ab 0 |

Fehlende Angaben bei vorhandener PDF ergeben Signatur, EES, nach Zahlung, Seite 1, X und Y jeweils 50. Bei PoD entfallen die Koordinaten. Ohne BlockSign-Felder bleibt ein Artikel unberührt. Unvollständige Angaben ohne PDF müssen korrigiert werden. Pro Bestellung werden gleiche Vorlagen mit gleicher Platzierung, gleichem Vorgang und gleicher Stufe nur einmal angefordert.

**Vor Bezahlung** benötigt bei aktiven Produkten den separaten Kaufstart `/apps/blocksign/purchase/variant-<numerische Varianten-ID>`. Verwende die Varianten-ID auch bei einem Produkt mit nur einer Variante. Der Link funktioniert für angemeldete Kunden. Der reguläre Shopify-Checkout bleibt eigenständig. Ein Kauf ohne zugeordneten bestätigten Entwurf erscheint als „Bestellung in Prüfung“, ohne neue Zahlung oder Download. Für den bezahlten Entwurf prüft der Adapter die Zuordnung zur Bestellung direkt bei Shopify.

**Nach Bezahlung** nutzt den normalen Bestellablauf. Für geschützte Kaufdateien, Kopien, Versandfreigaben oder mehrere Vorlagen pro Artikel verwende die folgenden manuellen Regeln.

## Manuelle Regel mit PDF aus Shopify

1. Lade eine neutrale, leere Vorlage in Shopify unter **Inhalt → Dateien** hoch. Shopify-Dateien können öffentlich abgerufen werden. Verwende ausschließlich Vorlagen für den öffentlichen Zugriff. Persönliche Vertragsdaten, vertrauliche PDFs und unterschriebene Fassungen gehören in private Ablagen. [Shopify-Hinweise zu Dateien](https://help.shopify.com/de/manual/shopify-admin/productivity-tools/file-uploads)
2. Erstelle unter **Einstellungen → Metafelder und Metaobjekte → Produkte** die Definition **BlockSign Pflicht-PDF** mit `custom.blocksign_pdf` und dem Typ **Datei · eine Datei** (`file_reference`). Erlaube generische Dateien. Für abweichende Vorlagen an Varianten erstelle dieselbe Definition auch für **Varianten**.
3. Wähle am Produkt die PDF aus, setze das Produkt-Tag `blocksign-signatur` und speichere. Ein gesetztes Variantenfeld hat Vorrang. Nur bei fehlendem Variantenfeld wird das Produktfeld gelesen. Eine ungültige oder noch nicht verfügbare Referenz stoppt den Vorgang bis zur Korrektur.
4. Übernimm die passende Regel in die private Konfiguration und starte den Dienst. Prüfe, dass keine spezifischere Regel das Produkt abdeckt. Für reine Signaturvorgänge reicht diese vollständige Beispielkonfiguration zusammen mit den unten aufgeführten Zugangsdaten.

```json
{
  "shop": "your-store.myshopify.com",
  "db": "/srv/blocksign/private/shopify.sqlite",
  "rules": [{
    "tag": "blocksign-signatur",
    "flow": "after_payment",
    "mode": "signature",
    "documents": [{"metafield": "custom.blocksign_pdf", "placement": {"signature_level": "aes", "page": 1, "x": 50, "y": 60}}],
    "copies": []
  }]
}
```

Der Adapter lädt die ausgewählte Originaldatei über das Shopify-CDN und prüft Dateityp, Status, PDF-Kennung und Dateiende. Pro PDF gelten 10 MiB und je Auftrag 32 MiB für unterschiedliche Shopify-Dateien. Die erste erfolgreiche Zuordnung fixiert Datei-ID, SHA-256 und Inhalt in der privaten SQLite-Datenbank. Nach dem Upload aller Vorlagen oder bei Ausschluss entfernt der Dienst die temporären Einträge. Halte die Datenbank inklusive Journal und Backups privat. Offene, unbezahlte Bestellungen behalten ihre Vorlagen bis zur Verarbeitung oder Stornierung.

Bei Zahlung oder 0 € sendet der Dienst die PDF als Datei an BlockSign und lädt den Käufer ein. Im Modus `signature` bleibt das signierte Dokument im verbundenen Workspace. Es ist kein zusätzliches Download-PDF nötig. Der Kunde sieht nach bestätigter Signatur den Status im App-Proxy. Der Adapter schreibt keine signierten Dateien nach Shopify. Bei mehreren Pflicht-PDFs verwende pro Vorlage einen eigenen Schlüssel im Array `documents`. Die vorhandenen privaten Quellen mit `file` bleiben verfügbar.

### Abrechnung und Workspace

Die erste verifizierte Zuordnung bindet die private SQLite-Datenbank an Shop und Workspace. Für einen anderen Shop oder einen anderen Workspace verwende eine neue Datenbank. Schließe offene Aufträge zuvor über ihre ursprüngliche Verbindung ab. Auch mit vorhandenem API-Key prüft der Adapter vor dem Upload den Workspace, die notwendigen Rechte und die Abrechnungsfreigabe. Bei fehlender Freigabe wartet der Auftrag. Die Abrechnung einer Signatur bleibt Aufgabe von BlockSign Billing.

## Optionale E-Mail-Kopien

Die Einladung zur Unterschrift kommt weiterhin von BlockSign. Die Einstellung `copies` gilt ausschließlich für die signierte PDF nach Abschluss aller erforderlichen Signaturen. Pro Regel sind diese Werte möglich.

| Wert | Anhang nach Abschluss |
| --- | --- |
| `[]` oder weggelassen | Kein zusätzlicher Versand |
| `["customer"]` | An die bestätigte Unterzeichneradresse |
| `["merchant"]` | An das konfigurierte Händlerpostfach |
| `["customer", "merchant"]` | Je eine getrennte Nachricht, bei identischen Adressen nur eine |

Aktiviere Kopien nur mit einem eingerichteten lokalen Maildienst unter `/usr/sbin/sendmail` und für Empfänger, die die vollständige PDF erhalten dürfen. Setze `BLOCKSIGN_SHOPIFY_COPY_FROM` auf die Absenderadresse und für Händlerkopien `BLOCKSIGN_SHOPIFY_MERCHANT_EMAIL` auf die geprüfte Adresse dieses Shops. Der Dienst übernimmt keine Zieladresse aus Produktfeldern. Für Zustellnachweise (`pod`) sind Signaturkopien deaktiviert.

Der Versandstatus steht im SQLite-Auftrag je Dokument unter `copies`. `accepted` bedeutet Übergabe an den lokalen Maildienst. Bei `pending_review` zuerst das Mailprotokoll prüfen. Der Dienst wiederholt eine unklare Übergabe nicht automatisch. Bereits versandte Anhänge können bei späterer Erstattung nicht zurückgerufen werden.

## Lokale Prüfung

Im entpackten Paket führt `node --test tests/shopify.mjs` die Tests mit simulierten Shopify-, BlockSign- und Maildiensten aus. Der Test läuft ohne Schlüssel, externe Einladungen oder Abrechnung.

## Aufsetzen

1. Lege im Shopify Dev Dashboard eine App für einen Testshop deiner Organisation an. Die App ist auf die Installation in einem eigenen Shopify-Shop ausgelegt. Sie verwendet den Client-Credentials-Grant und benötigt Shopify-Zugriff auf Bestellungen, E-Mail-Adressen von Kunden und Bestellentwürfe. Für geschützte Kundendaten gelten die Freigaben in Shopify. [Shopify Client-Credentials-Grant](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/client-credentials-grant)
2. Kopiere `shopify.app.toml.example` nach `shopify.app.toml`, trage die Client-ID und die öffentlich erreichbare HTTPS-Adresse der App ein und veröffentliche die App-Konfiguration mit Shopify CLI. Sie registriert den App-Proxy unter `/apps/blocksign` und die Bestell- und Rückerstattungs-Webhooks unter `/webhooks`. [Shopify-App-Konfiguration](https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration)
3. Kopiere die JSON-Beispieldatei in ein privates Serververzeichnis. Passe Shop, Datenbank und Regeln an. Das Verzeichnis `files` wird nur für lokale Vorlagen oder private Downloads benötigt. Lege die privaten Verzeichnisse an, bevor du die App startest. Der optionale Archivpfad bleibt privat und muss beschreibbar sein.
4. Stelle `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` und `BLOCKSIGN_SHOPIFY_CONFIG` bereit. Die letzte Variable enthält den absoluten Pfad zur JSON-Datei. Verbinde den Workspace mit BlockSign Connect oder hinterlege `BLOCKSIGN_ESIGN_API_KEY` privat. Der Standardwert für `PORT` ist `3000`.
5. Starte die App mit Node.js 24 und `npm start` im Verzeichnis `plugins/shopify`. Die Shopify-Variante läuft als Server-App mit einem integrierten Hintergrundprozess. Verwende eine dauerhafte, private SQLite-Datendatei und einen App-Prozess pro Installation. Stelle `/health` für die Verfügbarkeitsprüfung bereit.

Die App und die Webhooks verwenden die stabile Shopify Admin API `2026-10`. Der Client-Credentials-Grant liefert kurzlebige Tokens; die App speichert sie nur im Prozess und fordert sie vor Ablauf neu an. [Shopify API-Versionierung](https://shopify.dev/docs/api/usage/versioning), [Client-Credentials-Grant](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/client-credentials-grant)

Das Installationspaket enthält den App-Quellcode und den TypeScript-Kern. Alternativ kann das ZIP mit `scripts/build-shopify.sh` im Repository gebaut werden.

## Regeln und Bestätigungen

- Regeln können eine Variante, ein Produkt oder einen Produkt-Tag auswählen. Eine Regel ohne Auswahl gilt als Standard. Am konkretesten sind Variantenregeln, gefolgt von Produktregeln, Tags und Standard. Tags eignen sich auch, um Produkte zu gruppieren.
- Je Regel sind mehrere Pflichtdokumente möglich. Lege pro PDF `placement.document_type` (`signature` oder `pod`) und `placement.signature_level` (`aes` für EES, `fes` oder `qes`) fest. Nur Signaturen brauchen Seite und X/Y. Beispiel für einen Zustellnachweis mit QES ist `{"document_type":"pod","signature_level":"qes"}` im Feld `placement`. Lokale PDF-Dateien bleiben bis zur Abwicklung der zugehörigen Vorgänge unter ihrem ursprünglichen Namen und mit unverändertem Inhalt verfügbar.
- `download` und `membership` stellen einen privaten PDF-Download für das Käuferkonto bereit, etwa ein Exposé oder Mitgliederunterlagen. Für diese Varianten bleibt die Datei aus öffentlichen Shopify-Medien und aus allgemeinen Download-Apps heraus.
- `shipment` kennzeichnet die vollständig bezahlte und bestätigte Bestellung mit `blocksign-ready`. Verwende dafür manuelle Auslieferung oder einen eigenen Workflow, der dieses Freigabesignal auswertet. Der Shopify-Standardversand wird durch die Kennzeichnung allein nicht gesperrt.
- Das optionale Nachweisarchiv speichert bestätigte PDFs, Audit-Trails und Zustellnachweise lokal. Shopify liefert Kundendateien nur aus, wenn der App-Proxy den Käufer identifiziert und der aktuelle Admin-API-Status die Freigabe erlaubt. Eine teilweise oder vollständige Erstattung sowie eine Stornierung sperren den Abruf.
- Vor jedem EES-, FES- oder QES-Versand wird der Zustand dauerhaft gespeichert. Geht die Versandantwort verloren, fragt die App den vorhandenen BlockSign-Vorgang ab und sendet die Einladung nicht erneut. Bei einer unklaren Zustellnachweis-Einladung bleibt der Vorgang zur manuellen Prüfung gesperrt.

## Vor Zahlung per Shopify-Bestellentwurf

Verwende für `before_payment` eine aktive Variante mit eindeutiger URL-Kennung (`slug`). Halte das Produkt aus Vertriebskanälen heraus, über die es direkt gekauft werden könnte. Verlinke auf `/apps/blocksign/purchase/<slug>`. Dort fordert der angemeldete Kunde die BlockSign-Bestätigung an. Nach Abschluss aller Pflichtdokumente erstellt die App einen Bestellentwurf mit einer Einheit der Variante und zeigt den von Shopify ausgestellten Zahlungslink an. Shopify bestimmt Steuern, Versandkosten und die verfügbaren Zahlungsmethoden. [Shopify-Bestellentwurf](https://shopify.dev/docs/api/admin-graphql/latest/mutations/draftOrderCreate)

Dieser Ablauf ist für einzeln angebotene Varianten vorgesehen. Eine in den regulären Shopify-Warenkorb integrierte Vorab-Sperre oder eine Shopify Checkout Function ist in diesem Adapter nicht enthalten.

## Nach Zahlung oder ohne Zahlung

Linke im Shop auf `/apps/blocksign`. Angemeldete Kunden sehen ihre BlockSign-Bestellungen. Bei 0 € genügt eine gültige Bestellung. Bei einem positiven Betrag prüft die App den vollständigen Zahlungseingang anhand der Admin API. Die Standardberechtigung von Shopify begrenzt den Abruf älterer Bestellungen. Dauerhafte Downloads über dieses Zeitfenster hinaus benötigen die passende Freigabe von Shopify. [Shopify Admin API für Bestellungen](https://shopify.dev/docs/api/admin-graphql/latest/objects/Order)

## Prüfung im Testshop

Prüfe Bestellung, Zahlungsstatus und Rückerstattung sowie den Zugriff aus dem Käuferkonto. Kontrolliere beim Bestellentwurfsablauf, dass der Link erst nach der letzten Bestätigung entsteht und dass die Variante außerhalb dieses Ablaufs nicht kaufbar ist. Shopify-App-Proxy und Webhooks sind zusätzlich mit lokalen HTTP-Tests und simulierten Diensten geprüft. Die Abnahme mit einem echten Shopify-Testshop, BlockSign und einem Zahlungsanbieter steht aus.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. Keep Shopify authorization and the shop configuration. This self-hosted package checks the connected workspace with BlockSign Billing. The separate App Store installation uses the Shopify plan. Each completed signature or confirmed proof of delivery counts as one unit. Set `includeCustomerName` to true only with approved access to customer names. The default is false. If the grant lacks `signatures:write`, signature preparation stays blocked. Keep a working API key until the required permission is granted. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
