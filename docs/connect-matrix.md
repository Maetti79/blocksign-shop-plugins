# BlockSign Connect · 1.0

[Setup](connect.md) · [Anleitung](de/connect.md) · [CI packages](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

Each direct integration supports device authorization alongside the existing API key. PrestaShop Checkout inherits the parent connection. OpenAI MCP retains its dedicated OAuth client with PKCE. The version column refers to this source tree. Download the matching artifact from a successful build. Public release ZIPs may predate Connect.

**S** requires `documents:read`, `documents:write`, `signatures:read`, `signatures:write`, `signatures:send` and `offline_access`. The API key remains available. The runtime verifies the actual grant. Existing authorizations need renewed consent for additional rights.

## Single-scan setup · 15 December 2026

The production manifest lists all 36 entries, including Magento Open Source, Microsoft SharePoint, Paperless-ngx, Salesforce and weclapp. The public Connect page accepts a code before sign-in. Registration, workspace selection, approval and the Stripe test webhook require separate end-to-end verification.

`connect` and `setup` run the same wizard. Use `php blocksign.php connect` in PHP modules with a private `BLOCKSIGN_CONNECT_FILE`, or supply `--config`. Standalone CLIs require `--integration ID`. Run `npm run dependencies` first in Nextcloud. Odoo displays the trusted link in company administration. WooCommerce and PrestaShop also offer a protected local QR.

The public OpenAPI documents the optional `verification_uri_complete`. The clients accept only `https://blocksign.io/connect#code=` followed by the RFC 3986 encoded public code from the same response. The one-scan path continues billing in the browser. Node, PHP and Odoo validate the public code before display or polling. A code has 4–24 ASCII characters (letters, digits, spaces and hyphens) including at least one letter or digit. Padding cannot satisfy the minimum. The browser accepts at most 32 characters after `#code=`, where each space counts as three characters (`%20`). Longer encodings, missing links and mismatches fall back to manual entry. The CLI and admin panel use the bundled MIT-licensed QR Code Generator by Kazuhiko Arase. Both encoders include the license and upstream revision. No QR service receives user data.

CLI 0.3.1 and SDK 0.5.1 are distributed together in the CI artifact. There are 25 server applications, two automation adapters and five PHP shops with a command-line setup. The remaining integrations use the parent module, company settings or MCP authorization. The table tracks the source versions in CI. Check the tag before using older ZIPs.

Tests use simulated credentials. “Provider” means a read-only check is available during setup. “Settings” requires separate confirmation on the platform. Adapter tests run outside the automation editor. The original n8n workflows run in Docker in CI. The MCP check covers configuration only. No live tenant login, checkout or signature is included.

| Guide | Version | Setup | Tenant / storage | Grant | Checks | Build archive |
| --- | --- | --- | --- | --- | --- | --- |
| [assfinet](../plugins/assfinet/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + settings | blocksign-esign-assfinet.zip |
| [business-central](../plugins/business-central/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-business-central.zip |
| [casavi](../plugins/casavi/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-casavi.zip |
| [easyverein](../plugins/easyverein/README.md) | 0.2.3 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-easyverein.zip |
| [epilot](../plugins/epilot/README.md) | 0.2.3 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-epilot.zip |
| [erpnext](../plugins/erpnext/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-erpnext.zip |
| [dolibarr](../plugins/dolibarr/README.md) | 0.1.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-dolibarr.zip |
| [hubspot](../plugins/hubspot/README.md) | 0.1.3 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-hubspot.zip |
| [moco](../plugins/moco/README.md) | 0.1.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-moco.zip |
| [magento-open-source](../plugins/magento-open-source/README.md) | 0.1.2 | PHP CLI | Shop / env.php + private PHP file | S | PHP + Magento adapter | blocksign-esign-magento-open-source.zip |
| [jtl-shop](../plugins/jtl-shop/README.md) | 0.2.2 | PHP CLI | Shop / private PHP file | S | PHP | blocksign-esign-jtl-shop.zip |
| [jira-cloud](../plugins/jira-cloud/README.md) | 0.1.0 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-jira-cloud.zip |
| [jtl-wawi](../plugins/jtl-wawi/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + optional record | blocksign-esign-jtl-wawi.zip |
| [lexware-office](../plugins/lexware-office/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-lexware-office.zip |
| [n8n](../plugins/n8n/README.md) | main | ZIP · npm run connect | Dedicated instance / private Node file | S | Adapter + classic flows | blocksign-esign-n8n.zip |
| [nextcloud](../plugins/nextcloud/README.md) | 0.2.3 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-nextcloud.zip |
| [node-red](../plugins/node-red/README.md) | 0.2.2 | ZIP · npm run connect | Config node / private Node file | S | Node + adapter | blocksign-esign-node-red.zip |
| [odoo](../plugins/odoo/README.md) | 19.0.1.1.2 | Company administration | DB + company / private POSIX file | S | Python | blocksign-esign-odoo.zip |
| [onoffice](../plugins/onoffice/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + settings | blocksign-esign-onoffice.zip |
| [openai-mcp](../plugins/openai-mcp/README.md) | 1.0.1 | OAuth PKCE | MCP client / native OAuth | S | Package + manifest | blocksign-mcp-openai.zip |
| [openproject](../plugins/openproject/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-openproject.zip |
| [paperless-ngx](../plugins/paperless-ngx/README.md) | 0.1.0 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-paperless-ngx.zip |
| [personio](../plugins/personio/README.md) | 0.2.3 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-personio.zip |
| [pipedrive](../plugins/pipedrive/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-pipedrive.zip |
| [prestashop](../plugins/prestashop/README.md) | 0.16.2 | Admin + PHP CLI | Shop / private PHP file | S | PHP | blocksign-esign-prestashop.zip |
| [prestashop-checkout](../plugins/prestashop-checkout/README.md) | 0.1.0 | Inherited from PrestaShop | Parent shop | S | Parent + add-on | blocksign-checkout-prestashop.zip |
| [propstack](../plugins/propstack/README.md) | 0.3.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + optional record | blocksign-esign-propstack.zip |
| [qonekto](../plugins/qonekto/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-qonekto.zip |
| [rentman](../plugins/rentman/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-rentman.zip |
| [salesforce](../plugins/salesforce/README.md) | 0.1.0 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-salesforce.zip |
| [shopify](../plugins/shopify/README.md) | 0.3.0 | ZIP · npm run connect | One store per process / private Node file | S | Node + provider | blocksign-esign-shopify.zip |
| [sharepoint](../plugins/sharepoint/README.md) | 0.1.0 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-sharepoint.zip |
| [shopware](../plugins/shopware/README.md) | main | PHP CLI | Shop / private PHP file | S | PHP | blocksign-esign-shopware.zip |
| [smartrecruiters](../plugins/smartrecruiters/README.md) | 0.2.2 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-smartrecruiters.zip |
| [weclapp](../plugins/weclapp/README.md) | 0.1.0 | ZIP · npm run connect | Deployment / private Node file | S | Node + provider | blocksign-esign-weclapp.zip |
| [woocommerce](../plugins/woocommerce/README.md) | 0.20.2 | Admin + PHP CLI | Shop / private PHP file | S | PHP | blocksign-esign-woocommerce.zip |
