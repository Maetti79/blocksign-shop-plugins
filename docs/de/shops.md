# Shops

[Dokumentationsindex](../README.md) · [English](../en/shops.md) · [Repository-Übersicht](../../liesmich.md)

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

### Magento Open Source / Adobe Commerce: Rechnungsablauf

Magento ist bewusst auf bereits ausgestellte Rechnungen begrenzt und ändert weder Checkout noch Zahlungsstatus.

| Funktion | Magento Open Source / Adobe Commerce 2.4 |
| --- | --- |
| Paket | Getestetes CI-ZIP · Version 0.1.1 |
| Quelldokument | Vorhandenes Magento-Rechnungs-PDF |
| Empfänger- und Datensatzbindung | Ja · zugeordneter Bestellkunde, Rechnungs-ID, Bestell-ID und PDF-SHA-256 |
| EES, FES und QES | Ja |
| PDF-Seite und X/Y-Position | Ja |
| Elektronischer Zustellnachweis | Ja |
| Einladung und Statusabgleich | Ja · CLI und geplanter Sync |
| Bestätigtes PDF und Audit-Trail | Ja · Audit-Trail bei Signaturen |
| Sichere Rückablage | Ja · privates Archiv `var/blocksign/<order-id>/` und Datenbankpfade |
| Doppelversandschutz | Ja · eindeutiger Revisionsschlüssel, optimistische Version und Zustand vor Schreibzugriff |
| Checkout-, Zahlungs- oder Versandsperre | Nicht umgesetzt · reiner Rechnungsablauf |
| Live-Abnahme mit Magento und BlockSign | Offen |

In PrestaShop öffnet das optionale Zahlungsmodul Stripe Checkout nach der Vorab-Bestätigung. Kreditkarte, PayPal und SEPA-Lastschrift hängen vom Stripe-Konto ab. In Shopify legt der Shop die verfügbaren Zahlungsmethoden für den Rechnungslink fest. [PrestaShop-Zahlungsmodul](../../plugins/prestashop-checkout/README.md) · [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-checkout-prestashop.zip)

In WooCommerce, PrestaShop und Shopware können Dokumente desselben Warenkorbs zu verschiedenen Zeitpunkten bestätigt werden. Bei einer 0‑€‑Bestellung können die dafür vorgesehenen Dokumente direkt nach Bestellabgabe starten. Auslieferung und Zugriff setzen die vollständige Bestätigung der Pflichtdokumente und bei einem positiven Bestellwert die Zahlung voraus.

Die Einrichtung steht in den Shop-READMEs. [WooCommerce](../../plugins/woocommerce/README.md) · [PrestaShop 9](../../plugins/prestashop/README.md) · [Shopware 6.7](../../plugins/shopware/README.md) · [Shopify](../../plugins/shopify/README.md) · [JTL-Shop 5.5+](../../plugins/jtl-shop/README.md) · [Magento Open Source / Adobe Commerce](../../plugins/magento-open-source/README.md)

Die installierbaren ZIP-Pakete stehen in GitHub Releases. Ein Versions-Tag mit Präfix `v` startet den Pakettest und veröffentlicht die geprüften ZIPs. [Downloads](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest) · [Testläufe](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)
