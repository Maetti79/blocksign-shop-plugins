# BlockSign integrations

[Deutsch](liesmich.md)

BlockSign integrations connect documents from shops and business applications with electronic signatures, delivery proof, status tracking and secure filing.

## BlockSign

[BlockSign](https://blocksign.io/) provides electronic signatures and delivery proof for document workflows. Each integration has its own installation and configuration guide in the catalog below.

## Account, billing, €0 subscription and pay per use

Use [BlockSign Connect](docs/connect.md) in the current CI packages or keep your existing API key. In a Node ZIP run `npm run connect`. In a PHP module with a configured private profile run `php blocksign.php connect`. Check the [setup matrix](docs/connect-matrix.md) for your platform. Published ZIPs may still use the previous setup. The base subscription starts at **€0**. Usage follows [current pricing](https://blocksign.io/pricing).

Direct integrations use BlockSign Billing for the selected workspace, including the self-hosted Shopify package. Only verified Shopify App Store activity can use Shopify App Pricing. Other requests in the same workspace keep their usual billing. Each completed signature or confirmed delivery counts as one usage unit. Uploads and invitations alone do not count.

## API

[Choose a local PDF](docs/connect.md#from-the-source-pdf-to-a-confirmation), upload it and invite the recipient by email with an optional name. Choose Signature or Proof of Delivery (PoD), then select EES, FES or QES for either type. Set page and X/Y only for Signature.

Direct integrations use the [BlockSign API](https://blocksign.io/api/docs). The shared [PHP Composer library](packages/php/README.md) and [Node.js/TypeScript npm package](packages/typescript/README.md) provide the common clients, status handling and evidence downloads.

## MCP

The [BlockSign MCP integration](plugins/openai-mcp/README.md) exposes the document workflow to compatible assistants using OAuth 2.0 with PKCE. Its ZIP is built and tested together with the other packages.

## Core features

Platform-specific support and limitations are documented in the detailed matrices; a feature is never claimed where the connected platform cannot provide the required access.

| Core feature | Common implementation |
| --- | --- |
| Signature levels | EES, FES and QES |
| Document types | Signature or proof of delivery (PoD), each with all three levels |
| Workflow | Invitation, status and completion verification |
| Evidence | Confirmed PDF, plus an audit trail for signatures |
| Filing | Secure write-back where the platform supports it |
| Access control | Rights, tenant and record-assignment checks |
| Reliability | Idempotency and protection against duplicate invitations |
| Verification | Content and record checks before write-back |

## Integrations and packages

Versions refer to this source tree. For guided setup use the [current CI packages](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml). Release links point to the last published tag.

**Release ZIP** links point to the current published package. **Tested CI ZIP** links open the workflow that builds, unpacks and tests the package; select the successful run and download its named artifact.

| Type | Integration / plugin | Version | Documentation | ZIP / tested build |
| --- | --- | ---: | --- | --- |
| Shop | WooCommerce | 0.20.2 | [Guide](plugins/woocommerce/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-woocommerce.zip) |
| Shop | PrestaShop | 0.16.2 | [Guide](plugins/prestashop/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-prestashop.zip) |
| Shop | PrestaShop Checkout | 0.1.0 | [Guide](plugins/prestashop-checkout/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-checkout-prestashop.zip) |
| Shop | Shopware | main (unversioned) | [Guide](plugins/shopware/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopware.zip) |
| Shop | Shopify | 0.3.0 | [Guide](plugins/shopify/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopify.zip) |
| Shop | JTL-Shop | 0.2.2 | [Guide](plugins/jtl-shop/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-shop.zip) |
| Shop | Magento Open Source / Adobe Commerce | 0.1.2 | [Guide](plugins/magento-open-source/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| CRM | onOffice enterprise | 0.2.2 | [Guide](plugins/onoffice/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) |
| CRM | assfinet Cloud | 0.2.2 | [Guide](plugins/assfinet/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) |
| CRM | Propstack | 0.3.2 | [Guide](plugins/propstack/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) |
| CRM | Pipedrive | 0.2.2 | [Guide](plugins/pipedrive/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip) |
| CRM | HubSpot | 0.1.3 | [Guide](plugins/hubspot/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| CRM | Salesforce | 0.1.0 | [Guide](plugins/salesforce/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| CRM | AMEISE via Qonekto | 0.2.2 | [Guide](plugins/qonekto/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | JTL-Wawi | 0.2.2 | [Guide](plugins/jtl-wawi/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-wawi.zip) |
| ERP | Odoo 19 | 19.0.1.3.0 | [Guide](plugins/odoo/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip) |
| ERP | Lexware Office | 0.2.2 | [Guide](plugins/lexware-office/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | ERPNext / Frappe | 0.2.2 | [Guide](plugins/erpnext/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | Dolibarr ERP & CRM | 0.1.2 | [Guide](plugins/dolibarr/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | Dynamics 365 Business Central | 0.2.2 | [Guide](plugins/business-central/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| ERP | weclapp | 0.1.0 | [Guide](plugins/weclapp/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Professional services | MOCO | 0.1.2 | [Guide](plugins/moco/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| HR | Personio | 0.2.3 | [Guide](plugins/personio/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Recruitment | SmartRecruiters | 0.2.2 | [Guide](plugins/smartrecruiters/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Association | easyVerein | 0.2.3 | [Guide](plugins/easyverein/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Utility | epilot | 0.2.3 | [Guide](plugins/epilot/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Property management | casavi | 0.2.2 | [Guide](plugins/casavi/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Construction | OpenProject | 0.2.2 | [Guide](plugins/openproject/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Project management | Jira Cloud | 0.1.0 | [Guide](plugins/jira-cloud/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Rental | Rentman | 0.2.2 | [Guide](plugins/rentman/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Storage | Nextcloud | 0.2.3 | [Guide](plugins/nextcloud/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Storage | Microsoft SharePoint | 0.1.0 | [Guide](plugins/sharepoint/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Document management | Paperless-ngx | 0.1.0 | [Guide](plugins/paperless-ngx/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Automation | n8n | main (unversioned) | [Guide](plugins/n8n/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip) |
| Automation | Node-RED | 0.2.2 | [Guide](plugins/node-red/README.md) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| MCP | OpenAI MCP | 1.0.2 | [Guide](plugins/openai-mcp/README.md) | [Release ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip) |

## Documentation by system type

| System type | Feature matrices and details |
| --- | --- |
| Shops | [Shop integrations](docs/en/shops.md) |
| CRM | [CRM integrations](docs/en/crm.md) |
| ERP | [ERP integrations](docs/en/erp.md) |
| Professional services | [Professional-services integrations](docs/en/others.md#professional-services-integrations) |
| HR | [HR integrations](docs/en/others.md#hr-integrations) |
| Recruitment | [Recruitment integrations](docs/en/others.md#recruitment-integrations) |
| Associations | [Association integrations](docs/en/others.md#association-integrations) |
| Utilities | [Utility integrations](docs/en/others.md#utility-integrations) |
| Property management | [Property management integrations](docs/en/others.md#property-management-integrations) |
| Construction | [Construction and project management integrations](docs/en/others.md#construction-and-project-management-integrations) |
| Rental | [Rental integrations](docs/en/others.md#rental-integrations) |
| Storage and document management | [Document storage integrations](docs/en/others.md#document-storage) |
| Automation and MCP | [Automation and MCP integrations](docs/en/others.md#automation-and-mcp) |
| Use cases | [Use cases and legal basis](docs/en/use-cases.md) |
| Development | [SDKs, tests and development](docs/en/development.md) |

[Complete documentation index](docs/README.md) · [CI test runs](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) · License [GPL-3.0-or-later](LICENSE)
