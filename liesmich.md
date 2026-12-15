# BlockSign eSign für Shops und Fachanwendungen

[English](README.md)

BlockSign eSign verknüpft Shop-Bestellungen mit elektronischen Unterschriften. Shopbetreiber hinterlegen PDF-Vorlagen und legen fest, welche Produkte die Dokumente erfordern. Ein geschützter PDF-Download wird freigegeben, sobald alle Pflichtsignaturen und bei bezahlten Bestellungen die Zahlungsbestätigung vorliegen.

## Dokumentablauf

```mermaid
flowchart LR
    PDF["PDF-Dokument"] --> BLOCKSIGN["BlockSign<br/>Seite, X, Y, Signaturstufe"]
    BLOCKSIGN --> EMAIL["Einladung per E-Mail"]
    EMAIL --> CONFIRM["Signatur oder Empfangsbestätigung"]
    CONFIRM --> CALLBACK["Callback, falls verfügbar"]
    CONFIRM --> POLL["Statusabfrage"]
    CALLBACK --> VERIFY["Abschluss bei BlockSign prüfen"]
    POLL --> VERIFY
    VERIFY --> DOWNLOAD["Bestätigtes PDF herunterladen"]
```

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

| Funktion | onOffice enterprise | assfinet Cloud | Propstack | Pipedrive | AMEISE über Qonekto |
| --- | --- | --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip) | [ZIP ab Release](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-qonekto.zip) |
| Bedienung mit CRM-Datensatzbezug | Ja · Dienst im onOffice Marketplace | Ja · separate Web-App mit assfinet-Anmeldung | Ja · separate Web-App mit Teamzugang | Ja · Team-Web-App oder optionaler Menüeintrag am Deal | Ja · Team-Web-App mit Aktensuche |
| PDFs aus vorhandenen CRM-Datensätzen auswählen | Ja · Kontakt oder Immobilienobjekt | Ja · Kunden-, Vertrags- oder Schadenakte | Ja · Kontakt, Immobilie oder Projekt | Ja · hochgeladene PDFs am Deal | Ja · Kundenarchiv oder Vertrag |
| EES, FES und QES | Ja | Ja | Ja | Ja | Ja |
| PDF-Seite und X/Y-Position der Signatur festlegen | Ja | Ja | Ja | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja | Ja | Ja | Ja |
| Status pro Vorgang aktualisieren | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell |
| Bestätigtes PDF herunterladen | Ja | Ja | Ja | Ja | Ja |
| Audit-Trail zu Signaturen als JSON herunterladen | Ja | Ja | Ja | Ja | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja | Ja | Ja | Ja | Ja |
| Bestätigtes PDF in der Akte ablegen | Ja · Aktivität mit PDF im Maklerbuch | Ja · Rückablage per Konfiguration aktivierbar | Ja · private Datei am Datensatz | Ja · Datei im selben Deal | Ja · intern mit optionaler Vertragszuordnung |
| Unklar bestätigte Ablage prüfen | Ja · manuell im Maklerbuch | Ja · Datei in der Akte aus der App prüfen | Ja · Dateiinhalt in der Akte aus der App prüfen | Ja · Dateiinhalt am Deal aus der App prüfen | Ja · Sichtbarkeit, Zuordnung und Dateiinhalt |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen | Offen | Offen | Offen | Offen |
| Marketplace-Veröffentlichung | Offen | Entfällt · selbst gehostete Web-App | Entfällt · selbst gehostete Web-App | Selbst gehostete Web-App | Selbst gehostete Web-App |

Die onOffice-Integration startet am Kontakt oder Immobilienobjekt und legt das bestätigte PDF auf Wunsch im Maklerbuch ab. [onOffice einrichten](plugins/onoffice/README.md)

Die assfinet-App arbeitet mit Kunden-, Vertrags- und Schadenakten der assfinet Cloud. Mitarbeitende melden sich mit ihrem assfinet-Konto an und können bestätigte PDFs in derselben Akte ablegen. [assfinet einrichten](plugins/assfinet/README.md)

Die Propstack-App verarbeitet PDFs an Kontakten, Immobilien und Projekten. Bestätigte PDFs lassen sich als private Datei am Datensatz ablegen. [Propstack einrichten](plugins/propstack/README.md)

Pipedrive versendet PDFs aus Deals und legt die bestätigte Fassung im selben Deal ab. Der Deal lässt sich per ID oder über einen optionalen Menüeintrag öffnen. [Pipedrive einrichten](plugins/pipedrive/README.md)

Über Qonekto können Sie Kunden und Verträge in AMEISE suchen, ein PDF prüfen und zur Unterschrift oder zum Zustellnachweis versenden. Die bestätigte Fassung lässt sich intern in derselben Akte ablegen. [AMEISE über Qonekto einrichten](plugins/qonekto/README.md)

## ERP-Integrationen

| Funktion | JTL-Wawi | Odoo 19 | Lexware Office | ERPNext / Frappe | Dynamics 365 Business Central |
| --- | --- | --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-wawi.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-lexware-office.zip) | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Betriebsvarianten | Ja · selbst gehostete Web-App für lokale ERP-API v2 oder JTL Cloud | Ja · natives Modul für Odoo.sh und selbst betriebenes Odoo | Selbst gehostete Web-App | Selbst gehostete Web-App für die ERPNext-/Frappe-REST-API | Selbst gehostete Web-App für die Business-Central-Online-Standard-API v2.0 |
| Auftrags-PDF erzeugen oder abrufen | Ja · optionale Vorlagen-UUID | Ja · Angebots- oder Auftragsbericht | PDF-Abruf für Angebote und Auftragsbestätigungen | Angebots- oder Auftrags-PDF aus konfiguriertem Druckformat erzeugen | Lokalisiertes Angebots-PDF abrufen |
| Anhang aus Verkaufsauftrag auswählen | Ja · PDF | Ja · PDF | Nur das Beleg-PDF | Nur das erzeugte Beleg-PDF | Nur das erzeugte Angebots-PDF |
| EES, FES und QES | Ja | Ja | Ja | Ja | Ja |
| PDF-Seite und X/Y-Position der Signatur festlegen | Ja | Ja | Ja | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja | Ja | Ja | Ja |
| Status pro Vorgang aktualisieren | Ja · manuell | Ja · automatisch oder auf Abruf | Ja · manuell | Ja · manuell | Ja · manuell |
| Bestätigtes PDF und Signatur-Audit-Trail herunterladen | Ja | Ja | Ja | Ja | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja | Ja · Signaturversand per Status abgeglichen; unklare Zustelleinladung erfordert Prüfung | Ja | Ja | Ja |
| Bestätigtes PDF am Auftrag ablegen und Ablage prüfen | Ja | Ja · automatische Ablage am Auftrag | Nein · nur Lesezugriff | Ja · private Datei am ursprünglichen Angebot oder Verkaufsauftrag | Ja · Dokumentanlage am ursprünglichen Angebot |
| Rechte und Datensatzzuordnung prüfen | Ja | Ja | Ja · Organisation und Beleg | Ja · Frappe-Benutzerrollen, DocType und Dokumentname | Ja · Entra-App, Mandant, Angebot und Dokumentanlage |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs | Odoo-19-Integrationstests · simuliertes BlockSign | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen | Offen | Offen | Offen | Offen |

Die JTL-Wawi-Anbindung arbeitet mit Verkaufsaufträgen über die lokale v2-API oder JTL Cloud. Das Team kann ein Auftrags-PDF erzeugen oder einen vorhandenen Anhang auswählen, ihn über BlockSign versenden und die bestätigte Fassung am Auftrag ablegen. [JTL-Wawi einrichten](plugins/jtl-wawi/README.md)

In Odoo versendet das Team PDFs direkt aus Angeboten und Verkaufsaufträgen. Odoo prüft den Status und legt das bestätigte PDF am selben Datensatz ab. [Odoo einrichten](plugins/odoo/README.md)

In Lexware Office sucht das Team offene Angebote und Auftragsbestätigungen nach Belegnummer. Die App versendet das jeweilige PDF über BlockSign und stellt die Nachweise zum Download bereit. Der Beleg bleibt unverändert. [Lexware Office einrichten](plugins/lexware-office/README.md)

In ERPNext sucht das Team eingereichte Angebote und Verkaufsaufträge, prüft das erzeugte Druck-PDF, versendet es über BlockSign und legt die bestätigte Fassung als privaten Anhang am ursprünglichen Dokument ab. [ERPNext / Frappe einrichten](plugins/erpnext/README.md)

In Business Central prüft das Team das aktuelle lokalisierte PDF eines offenen oder versendeten Angebots, versendet es über BlockSign und legt die inhaltlich verifizierte Fassung als neue Dokumentanlage am selben Angebot ab. [Business Central einrichten](plugins/business-central/README.md)

## HR-Integrationen

| Funktion | Personio |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | Sichere PDFs aus der Personalakte, optional auf eine Kategorie begrenzt |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF in der Personalakte ablegen und prüfen | Ja · konfigurierte Dokumentkategorie und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · Rechte der Custom Integration, Person, Eigentümer und Kategorie |
| Plattformbeschränkung | Personio-Payroll- und DATEV-Dokumente sind nicht über Documents v2 verfügbar |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen |

Das HR-Team prüft ein sicheres PDF aus der Personio-Personalakte, fordert eine Signatur oder einen Zustellnachweis an und legt die bestätigte Fassung in einer konfigurierten Dokumentkategorie ab. [Personio einrichten](plugins/personio/README.md)

## Personalvermittlungs-Integrationen

| Funktion | SmartRecruiters |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anhänge eines Kandidaten im Kontext eines zugeordneten Jobs |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF an der Bewerbung ablegen und prüfen | Ja · neuer `GENERIC_FILE`-Anhang und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · OAuth-Scopes, Systemrolle/Access Group, Kandidat, Job und Bewerbungskontext |
| Plattformbeschränkungen | OAuth-Credential durch Kundenadmin erforderlich; Rückablage auf 2 MiB begrenzt; adaptive Drosselung und Malware-Prüfung |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Recruiter prüfen ein PDF am Kandidaten für einen konkreten Job, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte, inhaltlich geprüfte Fassung an derselben Bewerbung ab. [SmartRecruiters einrichten](plugins/smartrecruiters/README.md)

## Vereins-Integrationen

| Funktion | easyVerein |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokument | Von easyVerein erzeugte PDF des Mitgliedsantrags |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF am Mitglied ablegen und prüfen | Ja · ersetzt nach ausdrücklicher Aktion die Antragserklärung und prüft SHA-256 |
| Rechte und Datensatzzuordnung prüfen | Ja · eigene Rolle, Mitglieds-ID, Dateifeld und authentifizierter Download-Link |
| Plattformbeschränkungen | API-Schlüssel alle 30 Tage erneuern; keine Webhooks; Rückablage ersetzt die ursprüngliche Antrags-PDF |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Das Vereinsteam prüft die von easyVerein erzeugte Antrags-PDF, fordert eine Signatur oder einen Zustellnachweis an und ersetzt die Antragserklärung anschließend ausdrücklich durch die bestätigte, inhaltlich geprüfte Fassung. [easyVerein einrichten](plugins/easyverein/README.md)

## Stadtwerke-Integrationen

| Funktion | epilot |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | Private PDFs an einem konfigurierten Vertrags-, Auftrags- oder eigenen Entitätsschema |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF am ursprünglichen Vorgang ablegen und prüfen | Ja · neue private Dateirelation und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · begrenzter Access Token, Schema, Vorgang, Organisation, Relation und private Dateisichtbarkeit |
| Plattformbeschränkungen | Empfänger wird wegen anpassbarer epilot-Schemas manuell eingetragen; Live-Abnahme der Rollen- und Attributrechte offen |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und S3 |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Das Stadtwerke-Team prüft ein privates PDF aus einem epilot-Vertrag, Auftrag oder anderen konfigurierten Vorgang, fordert eine Signatur oder einen Zustellnachweis an und legt die bestätigte Fassung als neue private Datei am selben Vorgang ab. [epilot einrichten](plugins/epilot/README.md)

## Hausverwaltungs-Integrationen

| Funktion | casavi |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anlagen an Tickets eines fest konfigurierten Objekts |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF sicher ablegen | Ja · deterministische casavi-Dokument-ID, vollständiger SHA-256-Marker und Freigabe nur an den aktuellen Kontakt |
| Rechte und Datensatzzuordnung prüfen | Ja · API-Zugang zum Konto, festes Objekt, Ticket, aktueller Kontakt und Anlagenrevision |
| Plattformbeschränkungen | API-Zugang erfordert casavi-Connectivity-Freigabe und gilt für das ganze Konto; die Manager API liefert Metadaten, aber keinen erneuten Download des abgelegten Inhalts |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und Dateispeicher |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Hausverwaltungen prüfen ein PDF am casavi-Ticket, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte Fassung unter einer stabilen Dokument-ID ausschließlich für den aktuellen Ticketkontakt ab. [casavi einrichten](plugins/casavi/README.md)

## Bau- und Projektmanagement-Integrationen

| Funktion | OpenProject 17.9+ |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anlagen an Arbeitspaketen eines fest konfigurierten Projekts |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF am ursprünglichen Arbeitspaket ablegen und prüfen | Ja · neue Anlage, authentifizierter erneuter Download und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · Rechte des API-Benutzers, festes Projekt, Arbeitspaket und Anlagencontainer |
| Plattformbeschränkungen | Empfänger wird manuell eingetragen, da Arbeitspakete kein Standardfeld für eine Empfänger-E-Mail besitzen |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und Objektspeicher |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Bau- und Projektteams prüfen ein Abnahme-, Nachtrags- oder Übergabe-PDF am OpenProject-Arbeitspaket, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte, inhaltlich geprüfte Fassung am selben Arbeitspaket ab. [OpenProject einrichten](plugins/openproject/README.md)

## Vermietungs-Integrationen

| Funktion | Rentman |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Dateien am Projekt, etwa Mietverträge und Übergabeprotokolle |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Sichere Rückablage | Teilweise · vollständiger SHA-256-Nachweis in einem reservierten Projekt-Zusatzfeld; bestätigtes PDF und Audit-Trail bleiben über BlockSign abrufbar |
| Rechte und Datensatzzuordnung prüfen | Ja · Token-Rolle, Projekt, Kunde, Kundenkontakt und Dateirevision |
| Plattformbeschränkungen | Die öffentliche API 1.22.1 bietet Datei-Lesezugriffe, aber keinen Datei-Upload; die Integration täuscht keine PDF-Rückablage in Rentman vor |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und Dateispeicher |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Das Vermietungsteam prüft einen Mietvertrag oder ein Übergabe-PDF am Rentman-Projekt, fordert eine Signatur oder einen Zustellnachweis an und schreibt einen verifizierten SHA-256-Nachweis an dasselbe Projekt zurück. [Rentman einrichten](plugins/rentman/README.md)

## Dokumentablage

| Funktion | Nextcloud WebDAV |
| --- | --- |
| Paket | [Artefakt des jeweiligen Prüflaufs](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDFs in einem fest konfigurierten persönlichen Nextcloud-Ordner |
| Anmeldung | Eigener Benutzername und widerrufbares App-Passwort |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status und Nachweise herunterladen | Ja |
| Bestätigtes PDF und Signatur-Audit-Trail ablegen | Ja · ausdrückliche Rückablage in einen konfigurierten Unterordner |
| Änderungen an Quelldateien | Keine |
| Automatisierte Funktionstests | Bestanden · simuliertes WebDAV und BlockSign |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Die Nextcloud-App prüft vor dem Versand die WebDAV-ETag der ausgewählten Datei. Nachweise werden ausschließlich neu angelegt und anschließend per SHA-256 geprüft. Vorhandene Inhalte werden nicht überschrieben. [Nextcloud WebDAV einrichten](plugins/nextcloud/README.md)

## Automatisierung und MCP

| Funktion | n8n | Node-RED | OpenAI MCP |
| --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-node-red.zip) | [ZIP · 1.0.1](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip) |
| Einrichtung | [Teilworkflows importieren](plugins/n8n/README.md) | [Node-Modul installieren](plugins/node-red/README.md) | [BlockSign-MCP-Plugin](plugins/openai-mcp/README.md) |
| BlockSign-Anmeldung | API-Key als n8n-Credential | API-Key im Node-RED-Konfigurations-Credential | OAuth |
| PDF hochladen | Ja · Datei aus einem Workflow | Ja · Buffer aus einem Flow | Ja · PDF-Anhang |
| Signatur vorbereiten und versenden | Ja · EES, FES und QES | Ja · EES, FES und QES | Ja · über MCP |
| Elektronischer Zustellnachweis | Ja | Ja | Offen · gesondert zu prüfen |
| Status abrufen | Ja · Signatur und Zustellnachweis | Ja · Signatur und Zustellnachweis | Ja · Signaturstatus |
| Bestätigtes PDF abrufen | Ja · Datei im Workflow | Ja · Buffer im Flow | Ja · Download-Link |
| Audit-Trail zu Signaturen abrufen | Ja · JSON | Ja · JSON | Ja · über MCP |
| Rückablage im Quellsystem | Über den aufrufenden Workflow | Über den aufrufenden Flow | Offen |

Das Node-RED-Modul enthält getrennte Nodes für Upload, Einladung, Status und Nachweise. Ein stabiler Idempotenzschlüssel und persistenter Flow-Context schützen nach unklaren Antworten vor wiederholten Schreibvorgängen. [Node-RED einrichten](plugins/node-red/README.md)
## Anwendungsfälle und Rechtsgrundlagen

Der Shop kann die Bestätigung vor der Bestellabgabe, vor der Zahlung, nach der Zahlung oder bei einer Bestellung ohne Zahlung einholen. Welche Abläufe sich mit welchen Zahlungsarten umsetzen lassen, steht in der jeweiligen Shop-README. CRM- und ERP-Prozesse starten am jeweiligen Datensatz. Die Beispiele beziehen sich auf Deutschland und das EU-Recht.

| Anwendungsfall | Bestätigung und Freigabe | Rechtsgrundlage |
| --- | --- | --- |
| **Immobilienmakler, kostenloses Exposé** | Käufer oder Interessenten laden das Exposé nach der erforderlichen Erklärung herunter. Bei einem Fernabsatz-Maklervertrag kann der Makler die ausdrückliche Zustimmung zum vorzeitigen Tätigwerden und die Kenntnisbestätigung zum Erlöschen des Widerrufsrechts einholen. | Bei entgeltlichen Dienstleistungen erlischt das Widerrufsrecht bei vollständiger Leistung und unter den gesetzlichen Voraussetzungen. Dazu zählen die ausdrückliche Zustimmung zum vorzeitigen Beginn und die Kenntnisbestätigung vor Leistungsbeginn. Ob ein Maklervertrag besteht und vollständig erfüllt ist, richtet sich nach dem konkreten Auftrag. [§ 356 Abs. 5 Nr. 2 BGB](https://www.gesetze-im-internet.de/bgb/__356.html) |
| **Sofortdownload digitaler Inhalte** | Der Shop erfasst vor dem Abruf die ausdrückliche Zustimmung zum vorzeitigen Beginn und die Kenntnisbestätigung zum Verlust des Widerrufsrechts. | Bei kostenpflichtigen digitalen Inhalten erlischt das Widerrufsrecht mit dem Beginn der Vertragserfüllung, wenn Zustimmung und Kenntnisbestätigung vorliegen und die Vertragsbestätigung bereitgestellt wurde. Bei Verträgen ohne Preiszahlungspflicht sieht Absatz 6 Nr. 1 den Beginn der Vertragserfüllung vor. [§ 356 Abs. 6 BGB](https://www.gesetze-im-internet.de/bgb/__356.html), [§ 312f Abs. 3 BGB](https://www.gesetze-im-internet.de/bgb/__312f.html) |
| **Importshop für Ersatzteile** | Der Shop informiert vor der Vertragserklärung über die verkürzte Verjährungsfrist und erfasst bei gebrauchten Ersatzteilen die gesonderte Vereinbarung im Vertrag. | Im Verbrauchsgüterkauf gilt für gebrauchte Ware eine Mindestfrist von einem Jahr. Die Verkürzung setzt eine eigene Information vor der Vertragserklärung und eine ausdrückliche, gesonderte Vereinbarung voraus. Für freiwillige Garantien gilt § 443 BGB. [§ 476 Abs. 2 BGB](https://www.gesetze-im-internet.de/bgb/__476.html), [§ 443 BGB](https://www.gesetze-im-internet.de/bgb/__443.html) |
| **Vereinsbeitritt mit SEPA-Lastschrift** | Beitrittsantrag und SEPA-Mandat können als getrennte Pflichtdokumente hinterlegt werden. Der Shop kann anschließend den Mitgliederzugang freischalten. | Die Satzung regelt die Aufnahme. Für das Mandat gelten das gewählte SEPA-Regelwerk und die Anforderungen des Zahlungsdienstleisters. [§§ 25](https://www.gesetze-im-internet.de/bgb/__25.html), [58 BGB](https://www.gesetze-im-internet.de/bgb/__58.html), [EPC-Regelwerk zur SEPA-Lastschrift](https://www.europeanpaymentscouncil.eu/what-we-do/sepa-direct-debit) |
| **Maßanfertigung mit Entwurfsfreigabe** | Der Kunde bestätigt Maße, Material und Entwurf. Der Betrieb kann die bestätigte Fassung als Auftragsgrundlage verwenden. | Bei eindeutig personalisierten Waren kann die gesetzliche Ausnahme vom Widerrufsrecht greifen. Entscheidend sind die Eigenschaften der Ware. [§ 312g Abs. 2 Nr. 1 BGB](https://www.gesetze-im-internet.de/bgb/__312g.html) |
| **B2B-Preisliste, Datenraum oder Händlerportal** | Der Käufer bestätigt eine Vertraulichkeitsvereinbarung. Der Shop schaltet den Zugang für das Kundenkonto frei, auch bei einer 0‑€‑Bestellung. | Eine Vertraulichkeitsvereinbarung kann Teil der angemessenen Geheimhaltungsmaßnahmen sein. [§ 2 Nr. 1 GeschGehG](https://www.gesetze-im-internet.de/geschgehg/__2.html) |
| **Abnahme eines Werks** | Nach erbrachter Leistung bestätigt der Auftraggeber ein Abnahmeprotokoll. Der Auftragnehmer kann das signierte Protokoll archivieren. | Bei einem Werkvertrag regelt das BGB die Abnahme und ihre Bedeutung für die Fälligkeit der Vergütung. [§§ 640](https://www.gesetze-im-internet.de/bgb/__640.html), [641 BGB](https://www.gesetze-im-internet.de/bgb/__641.html) |
| **Versand einer Vertragsmitteilung** | Eine Vertragsmitteilung wird mit Zustellnachweis übermittelt. Die Integration hält den Nachweis am Vorgang bereit. | Empfangsbedürftige Willenserklärungen werden mit Zugang wirksam. Die besonderen Beweisvermutungen nach Art. 43 Abs. 2 eIDAS gelten bei qualifizierten Diensten für die Zustellung elektronischer Einschreiben. [§ 130 Abs. 1 BGB](https://www.gesetze-im-internet.de/bgb/__130.html), [Art. 43 und 44 eIDAS](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A02014R0910-20241018) |
| **Maklerauftrag am CRM-Datensatz** | Der Makler versendet den Auftrag aus onOffice oder Propstack und legt die bestätigte Fassung am Kontakt oder Immobilienobjekt ab. | Für Maklerverträge über den Nachweis oder die Vermittlung eines Wohnungskaufs oder des Kaufs eines Einfamilienhauses gilt Textform. Sie verlangt eine lesbare Erklärung mit dem Namen des Erklärenden auf einem dauerhaften Datenträger. [§§ 656a](https://www.gesetze-im-internet.de/bgb/__656a.html), [126b BGB](https://www.gesetze-im-internet.de/bgb/__126b.html) |
| **Beratungsdokumentation im Versicherungsvertrieb** | Der Vermittler übermittelt das Protokoll aus der Kunden- oder Vertragsakte in assfinet. Der Zustellnachweis kann die Übermittlung dokumentieren. | § 61 VVG regelt die Beratungs- und Dokumentationspflichten. Die Informationen nach § 61 Abs. 1 sind grundsätzlich vor Vertragsschluss klar und verständlich in Textform zu übermitteln. [§§ 61](https://www.gesetze-im-internet.de/vvg_2008/__61.html), [62 VVG](https://www.gesetze-im-internet.de/vvg_2008/__62.html) |
| **B2B-Angebot oder Auftragsannahme aus dem ERP** | Das Team versendet ein Auftrags-PDF oder Angebotsanhang aus JTL-Wawi oder erzeugt das Angebot direkt in Odoo. Die bestätigte Fassung wird am ursprünglichen Datensatz abgelegt. | Für die Bindung an ein Angebot und die Annahmefrist gelten die allgemeinen Regeln zum Vertragsschluss. Etwaige Formvorschriften richten sich nach dem Geschäft. [§§ 145](https://www.gesetze-im-internet.de/bgb/__145.html), [147 BGB](https://www.gesetze-im-internet.de/bgb/__147.html) |
| **B2B-Vertrag oder Änderungsvereinbarung im Pipedrive-Deal** | Der Vertrieb versendet das vereinbarte PDF aus dem Deal und legt die bestätigte Fassung dort ab. | Ob eine Unterschrift erforderlich ist, richtet sich nach dem Geschäft. Art. 25 eIDAS regelt die Rechtswirkung elektronischer Signaturen. §§ 126 und 126a BGB regeln, wann die elektronische Form die gesetzliche Schriftform ersetzen kann. [Art. 25 eIDAS](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A02014R0910-20241018), [§§ 126](https://www.gesetze-im-internet.de/bgb/__126.html), [126a BGB](https://www.gesetze-im-internet.de/bgb/__126a.html) |
| **Automatisierter Versand und Ablage personenbezogener PDFs** | Ein n8n-Workflow übermittelt die erforderlichen Daten und ordnet PDF und Nachweis dem Quellvorgang zu. | Zweckbindung, Datenminimierung, Speicherbegrenzung und angemessene Schutzmaßnahmen gelten auch im automatisierten Ablauf. Bei Auftragsverarbeitung gelten die Vorgaben des Art. 28 DSGVO. [Art. 5, 28 und 32 DSGVO](https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=de) |

### Form und Pflichten im Online-Shop

- **Signaturform.** Eine qualifizierte elektronische Signatur hat nach Art. 25 Abs. 2 eIDAS die Rechtswirkung einer handschriftlichen Unterschrift. Wo die gesetzliche Schriftform elektronisch ersetzt werden darf, verlangt § 126a BGB den Namen des Erklärenden und seine QES. Bei Verträgen müssen die Parteien jeweils ein gleichlautendes Dokument entsprechend signieren. § 623 BGB schließt die elektronische Form für Kündigungen und Aufhebungsverträge im Arbeitsverhältnis aus. [Art. 25 eIDAS](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A02014R0910-20241018), [§§ 126](https://www.gesetze-im-internet.de/bgb/__126.html), [126a](https://www.gesetze-im-internet.de/bgb/__126a.html), [623 BGB](https://www.gesetze-im-internet.de/bgb/__623.html)
- **Zahlungspflichtige Bestellung.** Im Anwendungsbereich von § 312j Abs. 3 und 4 BGB muss der Verbraucher die Zahlungspflicht ausdrücklich bestätigen. Wird eine Bestellschaltfläche verwendet, muss sie die Zahlungspflicht eindeutig benennen. [§ 312j Abs. 3 und 4 BGB](https://www.gesetze-im-internet.de/bgb/__312j.html)
- **Elektronische Widerrufsfunktion.** Für erfasste Verbraucher-Fernabsatzverträge über eine Online-Benutzeroberfläche verlangt § 356a BGB während der Widerrufsfrist eine leicht zugängliche Widerrufsfunktion und nach Abgabe unverzüglich eine Eingangsbestätigung auf einem dauerhaften Datenträger. Der Unternehmer muss die Funktion bereitstellen. [§ 356a BGB](https://www.gesetze-im-internet.de/bgb/__356a.html)

## Entwicklerpakete

Das [npm-Paket für Node.js und TypeScript](packages/typescript/README.md) und die [Composer-Bibliothek für PHP](packages/php/README.md) liegen im Artefakt `blocksign-esign-sdks` unter [Check packages](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml). Lokal mit `npm --prefix packages/typescript ci` und `bash scripts/build-sdk.sh` bauen.

## Entwicklung

Der [PHP-Kern](packages/php) enthält den BlockSign-REST-Client und die Freigabelogik der Shop-Module. Das [TypeScript-Paket](packages/typescript) enthält dieselben Freigaberegeln sowie den BlockSign-Client für Shopify, onOffice, assfinet, Propstack, Pipedrive, Qonekto, JTL-Wawi, Lexware Office, ERPNext, Business Central, Personio, easyVerein, epilot und Nextcloud. Die Integrationen teilen außerdem Statuslogik und Vorgangsspeicher. [BlockSign-API-Dokumentation](https://blocksign.io/api/docs)

- PHP ab 8.1 mit `php tests/gate.php`
- Node.js 24 mit `npm --prefix packages/typescript ci` und `npm --prefix packages/typescript test`
- [Gemeinsame Vertragstests](tests/gate.json)

Lizenz [GPL-3.0-or-later](LICENSE).
