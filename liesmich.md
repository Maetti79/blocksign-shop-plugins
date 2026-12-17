# BlockSign-Integrationen

[English](README.md)

BlockSign-Integrationen verbinden Dokumente aus Shops und Geschäftsanwendungen mit elektronischen Signaturen, Zustellnachweis, Statusabfrage und sicherer Rückablage.

## BlockSign

[BlockSign](https://blocksign.io/) stellt elektronische Signaturen und Zustellnachweise für Dokumentenprozesse bereit. Jede Integration besitzt eine eigene Installations- und Konfigurationsanleitung im Katalog.

## Konto, Abrechnung, 0-€-Abonnement und Pay-per-Use

Die aktuellen CI-Pakete unterstützen [BlockSign Connect](docs/de/connect.md) oder einen vorhandenen API-Key. Starte im Node-ZIP `npm run connect` oder im PHP-Modul mit eingerichtetem privatem Profil `php blocksign.php connect`. Die [Übersicht](docs/connect-matrix.md) zeigt den Einrichtungsweg je Plattform. Veröffentlichte ZIPs können noch den bisherigen Stand enthalten. Das Basisabo beginnt bei **0 €**. Für genutzte Leistungen gelten die [aktuellen Preise](https://blocksign.io/pricing).

Direkte Integrationen nutzen BlockSign Billing im gewählten Workspace. Das gilt auch für das selbst gehostete Shopify-Paket. Nur verifizierte Aufträge der separaten Shopify-App-Store-Installation können über Shopify App Pricing abgerechnet werden. Alle übrigen Vorgänge im selben Workspace behalten ihre bisherige Abrechnung. Eine abgeschlossene Signatur oder eine bestätigte Zustellung zählt als eine Einheit. Upload und Einladung allein zählen nicht.

## API

[Wähle die PDF im Quellsystem](docs/de/connect.md#vom-original-pdf-zur-bestätigung) und lade sie über die Integration hoch. Für die Einladung genügt die E-Mail-Adresse. Den Namen kannst du ergänzen. Wähle Signatur oder Zustellnachweis (PoD) und für beide Typen die Stufe EES, FES oder QES. Seite und X/Y legst du nur für Signaturen fest.

Direkte Integrationen verwenden die [BlockSign-API](https://blocksign.io/api/docs). Die gemeinsame [PHP-Composer-Bibliothek](packages/php/README.md) und das [Node.js-/TypeScript-npm-Paket](packages/typescript/README.md) stellen Clients, Statuslogik und Nachweisdownloads bereit.

## MCP

Die [BlockSign-MCP-Integration](plugins/openai-mcp/README.md) macht den Dokumentenprozess über OAuth 2.0 mit PKCE für kompatible Assistenten verfügbar. Ihr ZIP wird zusammen mit den anderen Paketen gebaut und getestet.

## Kernfunktionen

Plattformspezifische Unterstützung und Einschränkungen stehen in den Detailmatrizen. Eine Funktion wird nicht ausgewiesen, wenn die angebundene Plattform den erforderlichen Zugriff technisch nicht bereitstellt.

| Kernfunktion | Gemeinsame Implementierung |
| --- | --- |
| Signaturstufen | EES, FES und QES |
| Dokumenttypen | Signatur oder Zustellnachweis (PoD), jeweils mit allen drei Stufen |
| Ablauf | Einladung, Status und Abschlussprüfung |
| Nachweise | Bestätigtes PDF, bei Signaturen zusätzlich der Audit-Trail |
| Ablage | Sichere Rückablage, soweit von der Plattform unterstützt |
| Zugriffsschutz | Rechte-, Mandanten- und Datensatzzuordnungsprüfung |
| Zuverlässigkeit | Idempotenz und Schutz vor doppelten Einladungen |
| Verifikation | Inhalts- und Datensatzprüfung vor der Rückablage |

## Integrationen und Pakete

Die Versionen beziehen sich auf diesen Quellstand. Für die geführte Einrichtung die [aktuellen CI-Pakete](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) verwenden. Release-Links zeigen auf die letzte Veröffentlichung.

**Release-ZIP** verweist auf das aktuell veröffentlichte Paket. **Getestetes CI-ZIP** öffnet den Workflow, der das Paket baut, entpackt und testet; im erfolgreichen Lauf steht das namentlich bezeichnete Artefakt bereit.

| Typ | Integration / Plugin | Version | Dokumentation | ZIP / getesteter Build |
| --- | --- | ---: | --- | --- |
| Shop | WooCommerce | 0.20.2 | [Anleitung](plugins/woocommerce/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-woocommerce.zip) |
| Shop | PrestaShop | 0.16.2 | [Anleitung](plugins/prestashop/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-prestashop.zip) |
| Shop | PrestaShop Checkout | 0.1.0 | [Anleitung](plugins/prestashop-checkout/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-checkout-prestashop.zip) |
| Shop | Shopware | main (nicht versioniert) | [Anleitung](plugins/shopware/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopware.zip) |
| Shop | Shopify | 0.4.0 | [Anleitung](plugins/shopify/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopify.zip) |
| Shop | JTL-Shop | 0.2.2 | [Anleitung](plugins/jtl-shop/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-shop.zip) |
| Shop | Magento Open Source / Adobe Commerce | 0.1.2 | [Anleitung](plugins/magento-open-source/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| CRM | onOffice enterprise | 0.2.2 | [Anleitung](plugins/onoffice/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) |
| CRM | assfinet Cloud | 0.2.2 | [Anleitung](plugins/assfinet/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) |
| CRM | Propstack | 0.3.2 | [Anleitung](plugins/propstack/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) |
| CRM | Pipedrive | 0.2.2 | [Anleitung](plugins/pipedrive/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip) |
| CRM | HubSpot | 0.1.3 | [Anleitung](plugins/hubspot/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| CRM | Salesforce | 0.1.0 | [Anleitung](plugins/salesforce/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| CRM | AMEISE über Qonekto | 0.2.2 | [Anleitung](plugins/qonekto/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | JTL-Wawi | 0.2.2 | [Anleitung](plugins/jtl-wawi/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-wawi.zip) |
| ERP | Odoo 19 | 19.0.1.3.0 | [Anleitung](plugins/odoo/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip) |
| ERP | Lexware Office | 0.2.2 | [Anleitung](plugins/lexware-office/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | ERPNext / Frappe | 0.2.2 | [Anleitung](plugins/erpnext/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | Dolibarr ERP & CRM | 0.1.2 | [Anleitung](plugins/dolibarr/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | Dynamics 365 Business Central | 0.2.2 | [Anleitung](plugins/business-central/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | weclapp | 0.1.0 | [Anleitung](plugins/weclapp/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Dienstleistungen | MOCO | 0.1.2 | [Anleitung](plugins/moco/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| HR | Personio | 0.2.3 | [Anleitung](plugins/personio/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Personalvermittlung | SmartRecruiters | 0.2.2 | [Anleitung](plugins/smartrecruiters/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Verein | easyVerein | 0.2.3 | [Anleitung](plugins/easyverein/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Stadtwerke | epilot | 0.2.3 | [Anleitung](plugins/epilot/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Hausverwaltung | casavi | 0.2.2 | [Anleitung](plugins/casavi/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Bau | OpenProject | 0.2.2 | [Anleitung](plugins/openproject/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Projektmanagement | Jira Cloud | 0.1.0 | [Anleitung](plugins/jira-cloud/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Vermietung | Rentman | 0.2.2 | [Anleitung](plugins/rentman/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Ablage | Nextcloud | 0.2.3 | [Anleitung](plugins/nextcloud/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Ablage | Microsoft SharePoint | 0.1.0 | [Anleitung](plugins/sharepoint/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Dokumentenmanagement | Paperless-ngx | 0.1.0 | [Anleitung](plugins/paperless-ngx/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Automatisierung | n8n | main (nicht versioniert) | [Anleitung](plugins/n8n/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip) |
| Automatisierung | Node-RED | 0.2.2 | [Anleitung](plugins/node-red/README.md) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| MCP | OpenAI MCP | 1.0.2 | [Anleitung](plugins/openai-mcp/README.md) | [Release-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip) |

## Dokumentation nach Systemtyp

| Systemtyp | Funktionsmatrizen und Details |
| --- | --- |
| Shops | [Shop-Integrationen](docs/de/shops.md) |
| CRM | [CRM-Integrationen](docs/de/crm.md) |
| ERP | [ERP-Integrationen](docs/de/erp.md) |
| Dienstleistungen | [Dienstleistungs-Integrationen](docs/de/others.md#dienstleistungs-integrationen) |
| HR | [HR-Integrationen](docs/de/others.md#hr-integrationen) |
| Personalvermittlung | [Personalvermittlungs-Integrationen](docs/de/others.md#personalvermittlungs-integrationen) |
| Vereine | [Vereins-Integrationen](docs/de/others.md#vereins-integrationen) |
| Stadtwerke | [Stadtwerke-Integrationen](docs/de/others.md#stadtwerke-integrationen) |
| Hausverwaltung | [Hausverwaltungs-Integrationen](docs/de/others.md#hausverwaltungs-integrationen) |
| Bau | [Bau- und Projektmanagement-Integrationen](docs/de/others.md#bau--und-projektmanagement-integrationen) |
| Vermietung | [Vermietungs-Integrationen](docs/de/others.md#vermietungs-integrationen) |
| Ablage und Dokumentenmanagement | [Dokumentablage](docs/de/others.md#dokumentablage) |
| Automatisierung und MCP | [Automatisierung und MCP](docs/de/others.md#automatisierung-und-mcp) |
| Anwendungsfälle | [Anwendungsfälle und Rechtsgrundlagen](docs/de/use-cases.md) |
| Entwicklung | [SDKs, Tests und Entwicklung](docs/de/development.md) |

[Vollständiger Dokumentationsindex](docs/README.md) · [CI-Testläufe](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) · Lizenz [GPL-3.0-or-later](LICENSE)
