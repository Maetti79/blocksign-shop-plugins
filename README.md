# BlockSign eSign für Shops und Fachanwendungen

BlockSign eSign verknüpft Shop-Bestellungen mit elektronischen Unterschriften. Shopbetreiber hinterlegen PDF-Vorlagen und legen fest, welche Produkte die Dokumente erfordern. Ein geschützter PDF-Download wird freigegeben, sobald alle Pflichtsignaturen und bei bezahlten Bestellungen die Zahlungsbestätigung vorliegen.

## BlockSign-Konto, API-Key und Abrechnung

1. Lege ein BlockSign-Konto an. [blocksign.io](https://blocksign.io/)
2. Erstelle im Konto einen API-Key und hinterlege ihn in den Plugin-Einstellungen oder in der Serverkonfiguration des Shops. Die Einrichtung steht in der README der jeweiligen Integration. [BlockSign-API-Dokumentation](https://blocksign.io/api/docs)
3. Prüfe das Abrechnungsmodell für die benötigten Signaturen und Zustellnachweise. BlockSign nennt für anwendbare Dokumentprozesse **1 € je Signatur**. Bei FES und QES können zusätzlich Kosten für die persönliche Signaturberechtigung und Identifikation anfallen. [BlockSign-Preise](https://blocksign.io/pricing)

Bei Fragen zu Konto, API-Key, Abrechnung oder Anbindung erreichst du Dennis per E-Mail. [dennis@blocksign.io](mailto:dennis@blocksign.io)

## Funktionsumfang und Status

**Ja** steht für eine implementierte Funktion. **Teilweise** nennt die verfügbare Variante. **Offen** kennzeichnet ausstehende Funktionen oder Prüfungen.

| Funktion | WooCommerce | PrestaShop | Shopware | Shopify | JTL-Shop |
| --- | --- | --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-woocommerce.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-prestashop.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopware.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopify.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-shop.zip) |
| API-Key und privater PDF-Pfad in der Shop-Oberfläche | Ja | Ja | Ja | Teilweise · Serverkonfiguration | Teilweise · Serverkonfiguration |
| Regeln für ein Produkt oder alle geeigneten Produkte | Ja | Ja | Ja | Ja · auch je Variante | Ja |
| Produktkategorien oder -gruppen | Ja · Kategorie | Ja · Kategorie | Ja · Kategorie | Ja · Produkt-Tags | Ja · Kategorie |
| Markierung am Produkt | Ja · Checkbox | Ja · Checkbox | Ja · Zusatzfeld | Ja · Produkt-Tag | Offen · Regeln per Produkt-ID |
| Mehrere Pflichtdokumente je Bestellung | Ja | Ja | Ja | Ja | Ja |
| EES, FES und QES | Ja | Ja | Ja | Ja | Ja |
| PDF-Seite und X/Y-Position je Dokument | Ja | Ja | Ja | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja | Ja | Ja | Ja |
| Bestätigung ohne Zahlung bei 0 € | Ja | Ja | Ja | Ja | Ja · mit Kundenkonto |
| Bestätigung nach Zahlungseingang | Ja | Ja | Ja | Ja | Ja · über Zahlungsdatum in JTL-Shop |
| Bestätigung vor Zahlung | Ja · Bestellzahlungsseite oder vor Bestellabgabe | Teilweise · Vorkasse, Scheck und Stripe Checkout | Ja · vor Bestellabgabe im Standard-Checkout | Ja · eigener Kaufablauf mit Shopify-Rechnungslink | Offen |
| Bestätigung vor verbindlicher Bestellabgabe im regulären Checkout | Ja · klassischer Checkout und Checkout Blocks | Teilweise · 0 €, Vorkasse, Scheck und Stripe Checkout | Ja · Standard-Checkout | Offen | Offen |
| Zeitpunkt pro Produkt oder Kategorie | Ja · vor Bestellung, vor Zahlung oder nach Zahlung | Ja · vor Bestellung oder nach Zahlung | Ja · Produkt- und Kategorieregeln | Teilweise · Regeln je Variante, Produkt und Tag. Vor Zahlung je Variante über Bestellentwurf | Offen · 0 € oder nach Zahlung |
| Früh und spät zu bestätigende Dokumente im selben Warenkorb | Ja · drei getrennte Phasen | Ja · vor Bestellung und nach Zahlung im unterstützten Checkout | Ja · vor Bestellung und nach Zahlung | Teilweise · nach Zahlung im regulären Warenkorb. Vor Zahlung als Einzelvariante | Offen |
| Geschützter PDF-Download nach Bestätigung | Ja | Ja | Ja | Ja · im Käuferkonto | Ja · im Käuferkonto |
| Versand im Shop bis zur Bestätigung sperren | Ja · Bestellstatus | Ja · Versandstatus | Ja · Lieferstatus | Teilweise · Freigabe-Tag für Versand-Workflows | Offen |
| Automatischer Mitglieder- oder Kundenzugang | Ja · private Seite | Ja · Kundengruppe | Ja · Kundengruppe | Teilweise · private Mitglieder-PDFs | Teilweise · private PDFs im Käuferkonto |
| Privates Archiv für signierte PDFs, Audit-Trails und Zustellnachweise | Ja | Ja | Ja | Ja | Ja |
| Automatisierte Paket- und Funktionstests | Bestanden | Bestanden | Bestanden | Bestanden | Bestanden |
| End-to-End-Abnahme mit BlockSign und echtem Zahlungsanbieter im Testmodus | Offen | Offen | Offen | Offen | Offen |

In PrestaShop öffnet das optionale Zahlungsmodul Stripe Checkout nach der Vorab-Bestätigung. Kreditkarte, PayPal und SEPA-Lastschrift hängen vom Stripe-Konto ab. In Shopify legt der Shop die verfügbaren Zahlungsmethoden für den Rechnungslink fest. [PrestaShop-Zahlungsmodul](plugins/prestashop-checkout/README.md) · [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-checkout-prestashop.zip)

In WooCommerce, PrestaShop und Shopware können Dokumente desselben Warenkorbs zu verschiedenen Zeitpunkten bestätigt werden. Bei einer 0‑€‑Bestellung können die dafür vorgesehenen Dokumente direkt nach Bestellabgabe starten. Auslieferung und Zugriff setzen die vollständige Bestätigung der Pflichtdokumente und bei einem positiven Bestellwert die Zahlung voraus.

Die Einrichtung steht in den Shop-READMEs. [WooCommerce](plugins/woocommerce/README.md) · [PrestaShop 9](plugins/prestashop/README.md) · [Shopware 6.7](plugins/shopware/README.md) · [Shopify](plugins/shopify/README.md) · [JTL-Shop 5.5+](plugins/jtl-shop/README.md)

Die installierbaren ZIP-Pakete stehen in GitHub Releases. Ein Versions-Tag mit Präfix `v` startet den Pakettest und veröffentlicht die geprüften ZIPs. [Downloads](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest) · [Testläufe](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

## CRM-Integrationen

| Funktion | onOffice enterprise | assfinet Cloud | Propstack |
| --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) |
| Bedienung mit CRM-Datensatzbezug | Ja · Dienst im onOffice Marketplace | Ja · separate Web-App mit assfinet-Anmeldung | Ja · separate Web-App mit Teamzugang |
| PDFs aus vorhandenen CRM-Datensätzen auswählen | Ja · Kontakt oder Immobilienobjekt | Ja · Kunden-, Vertrags- oder Schadenakte | Ja · Kontakt, Immobilie oder Projekt |
| EES, FES und QES | Ja | Ja | Ja |
| PDF-Seite und X/Y-Position der Signatur festlegen | Ja | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja | Ja |
| Status pro Vorgang aktualisieren | Ja · manuell | Ja · manuell | Ja · manuell |
| Bestätigtes PDF herunterladen | Ja | Ja | Ja |
| Audit-Trail zu Signaturen als JSON herunterladen | Ja | Ja | Ja |
| Bestätigtes PDF in der Akte ablegen | Ja · Aktivität mit PDF im Maklerbuch | Ja · Rückablage per Konfiguration aktivierbar | Ja · private Datei am Datensatz |
| Unklar bestätigte Ablage prüfen | Ja · manuell im Maklerbuch | Ja · Datei in der Akte aus der App prüfen | Ja · Dateiinhalt in der Akte aus der App prüfen |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen | Offen | Offen |
| Marketplace-Veröffentlichung | Offen | Entfällt · selbst gehostete Web-App | Entfällt · selbst gehostete Web-App |

Die onOffice-Integration startet am Kontakt oder Immobilienobjekt und legt das bestätigte PDF auf Wunsch im Maklerbuch ab. [onOffice einrichten](plugins/onoffice/README.md)

Die assfinet-App arbeitet mit Kunden-, Vertrags- und Schadenakten der assfinet Cloud. Mitarbeitende melden sich mit ihrem assfinet-Konto an und können bestätigte PDFs in derselben Akte ablegen. [assfinet einrichten](plugins/assfinet/README.md)

Die Propstack-App verarbeitet PDFs an Kontakten, Immobilien und Projekten. Bestätigte PDFs lassen sich als private Datei am Datensatz ablegen. [Propstack einrichten](plugins/propstack/README.md)

## Automatisierung und MCP

| Funktion | n8n | OpenAI MCP |
| --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip) | [ZIP · 1.0.1](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip) |
| Einrichtung | [Teilworkflows importieren](plugins/n8n/README.md) | [BlockSign-MCP-Plugin](plugins/openai-mcp/README.md) |
| BlockSign-Anmeldung | API-Key als n8n-Credential | OAuth |
| PDF hochladen | Ja · Datei aus einem Workflow | Ja · PDF-Anhang |
| Signatur vorbereiten und versenden | Ja · EES, FES und QES | Ja · über MCP |
| Elektronischer Zustellnachweis | Ja | Offen · gesondert zu prüfen |
| Status abrufen | Ja · Signatur und Zustellnachweis | Ja · Signaturstatus |
| Bestätigtes PDF abrufen | Ja · Datei im Workflow | Ja · Download-Link |
| Audit-Trail zu Signaturen abrufen | Ja · JSON | Ja · über MCP |
| Rückablage im Quellsystem | Über den aufrufenden Workflow | Offen |

## Anwendungsfälle und Rechtsgrundlagen

Der Shop kann die Bestätigung vor der Bestellabgabe, vor der Zahlung, nach der Zahlung oder bei einer Bestellung ohne Zahlung einholen. Welche Abläufe sich mit welchen Zahlungsarten umsetzen lassen, steht in der jeweiligen Shop-README. Die Beispiele beziehen sich auf Deutschland und das EU-Recht.

| Anwendungsfall | Bestätigung und Freigabe | Rechtsgrundlage |
| --- | --- | --- |
| **Immobilienmakler, kostenloses Exposé** | Käufer oder Interessenten laden das Exposé nach der erforderlichen Erklärung herunter. Bei einem Fernabsatz-Maklervertrag kann der Makler die ausdrückliche Zustimmung zum vorzeitigen Tätigwerden und die Kenntnisbestätigung zum Erlöschen des Widerrufsrechts einholen. | Bei entgeltlichen Dienstleistungen erlischt das Widerrufsrecht unter den gesetzlichen Voraussetzungen mit vollständiger Leistung. Der Exposé-Download für 0 € allein entscheidet weder über das Bestehen eines Maklervertrags noch über dessen vollständige Erfüllung. [§ 356 Abs. 4 BGB](https://www.gesetze-im-internet.de/bgb/__356.html) |
| **Sofortdownload digitaler Inhalte** | Der Shop erfasst vor dem Abruf die ausdrückliche Zustimmung zum vorzeitigen Beginn und die Kenntnisbestätigung zum Verlust des Widerrufsrechts. | Bei entgeltlichen digitalen Inhalten gelten zusätzlich die Voraussetzungen zur Vertragsbestätigung, bei Verträgen ohne Zahlungspflicht gelten eigene Regeln. [§ 356 Abs. 5 BGB](https://www.gesetze-im-internet.de/bgb/__356.html), [§ 312f BGB](https://www.gesetze-im-internet.de/bgb/__312f.html) |
| **Importshop für Ersatzteile** | Vor der Freigabe für den Versand kann der Shop bei gebrauchten Ersatzteilen eine gesonderte Vereinbarung zur verkürzten Verjährungsfrist erfassen. | Im Verbrauchsgüterkauf gilt für gebrauchte Ware eine Mindestfrist von einem Jahr. Die Verkürzung setzt eine eigene Information vor der Vertragserklärung und eine ausdrückliche, gesonderte Vereinbarung voraus. Eine freiwillige Garantie ist davon getrennt. [§ 476 Abs. 2 BGB](https://www.gesetze-im-internet.de/bgb/__476.html), [§ 443 BGB](https://www.gesetze-im-internet.de/bgb/__443.html) |
| **Vereinsbeitritt mit SEPA-Lastschrift** | Beitrittsantrag und SEPA-Mandat können als getrennte Pflichtdokumente hinterlegt werden. Der Shop kann anschließend den Mitgliederzugang freischalten. | Die Satzung regelt die Aufnahme. Für das Mandat gelten das gewählte SEPA-Regelwerk und die Anforderungen des Zahlungsdienstleisters. [§§ 25](https://www.gesetze-im-internet.de/bgb/__25.html), [58 BGB](https://www.gesetze-im-internet.de/bgb/__58.html), [EPC-Regelwerk zur SEPA-Lastschrift](https://www.europeanpaymentscouncil.eu/what-we-do/sepa-direct-debit) |
| **Maßanfertigung mit Entwurfsfreigabe** | Der Kunde bestätigt Maße, Material und Entwurf. Der Betrieb kann die bestätigte Fassung als Auftragsgrundlage verwenden. | Bei eindeutig personalisierten Waren kann die gesetzliche Ausnahme vom Widerrufsrecht greifen. Entscheidend sind die Eigenschaften der Ware. [§ 312g Abs. 2 Nr. 1 BGB](https://www.gesetze-im-internet.de/bgb/__312g.html) |
| **B2B-Preisliste, Datenraum oder Händlerportal** | Der Käufer bestätigt eine Vertraulichkeitsvereinbarung. Der Shop schaltet den Zugang für das Kundenkonto frei, auch bei einer 0‑€‑Bestellung. | Eine Vertraulichkeitsvereinbarung kann Teil der angemessenen Geheimhaltungsmaßnahmen sein. [§ 2 Nr. 1 GeschGehG](https://www.gesetze-im-internet.de/geschgehg/__2.html) |
| **Abnahme eines Werks** | Nach erbrachter Leistung bestätigt der Auftraggeber ein Abnahmeprotokoll. Der Auftragnehmer kann das signierte Protokoll archivieren. | Bei einem Werkvertrag regelt das BGB die Abnahme und ihre Bedeutung für die Fälligkeit der Vergütung. [§§ 640](https://www.gesetze-im-internet.de/bgb/__640.html), [641 BGB](https://www.gesetze-im-internet.de/bgb/__641.html) |
| **Versand einer Vertragsmitteilung** | Eine Vertragsmitteilung wird per elektronischem Zustellnachweis übermittelt. Der Shop archiviert den Nachweis. | Für elektronische Zustelldienste gilt Art. 43 eIDAS. Die dort genannten gesetzlichen Vermutungen gelten für qualifizierte Dienste. [Art. 43 eIDAS](https://eur-lex.europa.eu/eli/reg/2014/910/oj) |

Das erforderliche Signaturniveau hängt vom Dokument und den geltenden Formvorschriften ab. Eine qualifizierte elektronische Signatur hat nach eIDAS die Rechtswirkung einer handschriftlichen Unterschrift. Für die Ersetzung der gesetzlichen Schriftform im deutschen Recht gilt § 126a BGB, soweit elektronische Form zulässig ist. [Art. 25 eIDAS](https://eur-lex.europa.eu/eli/reg/2014/910/oj), [§ 126a BGB](https://www.gesetze-im-internet.de/bgb/__126a.html)

## Entwicklung

Der [PHP-Kern](packages/php) enthält den BlockSign-REST-Client und die Freigabelogik der Shop-Module. Das [TypeScript-Paket](packages/typescript) enthält dieselben Freigaberegeln sowie den BlockSign-Client für Shopify, onOffice, assfinet und Propstack. Die CRM-Anbindungen teilen außerdem Statuslogik und Vorgangsspeicher. [BlockSign-API-Dokumentation](https://blocksign.io/api/docs)

- PHP ab 8.1 mit `php tests/gate.php`
- Node.js 24 mit `npm --prefix packages/typescript ci` und `npm --prefix packages/typescript test`
- [Gemeinsame Vertragstests](tests/gate.json)

Lizenz [GPL-3.0-or-later](LICENSE).
