# BlockSign eSign for shops and business applications

[Deutsch](liesmich.md)

BlockSign eSign connects shop orders with electronic signatures. Merchants upload PDF templates and define which products require which documents. Protected downloads become available once all mandatory signatures are confirmed and payment has cleared on paid orders.

## Document workflow

```mermaid
flowchart LR
    PDF["PDF document"] --> BLOCKSIGN["BlockSign<br/>Page, X, Y, signature level"]
    BLOCKSIGN --> EMAIL["Email invitation"]
    EMAIL --> CONFIRM["Signature or confirmation of receipt"]
    CONFIRM --> CALLBACK["Callback, when available"]
    CONFIRM --> POLL["Status check"]
    CALLBACK --> VERIFY["Verify completion with BlockSign"]
    POLL --> VERIFY
    VERIFY --> DOWNLOAD["Download confirmed PDF"]
```

## BlockSign account, API key and billing

1. Create a BlockSign account. [blocksign.io](https://blocksign.io/)
2. Generate an API key in your account and add it to the plugin settings or shop server configuration. See the installation guide for your integration. [BlockSign API documentation](https://blocksign.io/api/docs)
3. Check the pricing for the signatures and delivery proofs you need. BlockSign lists **€1 per signature** for applicable document workflows. Advanced and qualified signatures may incur additional charges for personal signing authorization and identity verification. [BlockSign pricing](https://blocksign.io/pricing)

For questions about your account, API key, billing or integration, contact Dennis. [dennis@blocksign.io](mailto:dennis@blocksign.io)

## Feature coverage and status

**Yes** means the feature is implemented. **Partial** describes the supported option. **Open** indicates a feature or check that is still pending.

| Feature | WooCommerce | PrestaShop | Shopware | Shopify | JTL-Shop |
| --- | --- | --- | --- | --- | --- |
| ZIP package | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-woocommerce.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-prestashop.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopware.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-shopify.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-shop.zip) |
| API key and private PDF path in the shop UI | Yes | Yes | Yes | Partial · server configuration | Partial · server configuration |
| Rules for one product or all eligible products | Yes | Yes | Yes | Yes · including variants | Yes |
| Product categories or groups | Yes · category | Yes · category | Yes · category | Yes · product tags | Yes · category |
| Product-level flag | Yes · checkbox | Yes · checkbox | Yes · custom field | Yes · product tag | Open · rules by product ID |
| Multiple required documents per order | Yes | Yes | Yes | Yes | Yes |
| Simple, advanced and qualified electronic signatures | Yes | Yes | Yes | Yes | Yes |
| PDF page and X/Y position per document | Yes | Yes | Yes | Yes | Yes |
| Electronic proof of delivery | Yes | Yes | Yes | Yes | Yes |
| Confirmation on free orders | Yes | Yes | Yes | Yes | Yes · customer account required |
| Confirmation after payment | Yes | Yes | Yes | Yes | Yes · based on the JTL-Shop payment date |
| Confirmation before payment | Yes · order payment page or before order placement | Partial · bank transfer in advance, cheque and Stripe Checkout | Yes · before order placement in standard checkout | Yes · dedicated purchase flow with a Shopify invoice link | Open |
| Confirmation before order placement in regular checkout | Yes · classic checkout and Checkout Blocks | Partial · free orders, bank transfer in advance, cheque and Stripe Checkout | Yes · standard checkout | Open | Open |
| Timing per product or category | Yes · before order placement, before payment or after payment | Yes · before order placement or after payment | Yes · product and category rules | Partial · variant, product and tag rules. Before payment by variant via draft order | Open · free orders or after payment |
| Documents due at different stages in one cart | Yes · three separate stages | Yes · before order placement and after payment in supported checkout | Yes · before order placement and after payment | Partial · after payment in the regular cart. Before payment for a single variant | Open |
| Protected PDF download after confirmation | Yes | Yes | Yes | Yes · customer account | Yes · customer account |
| Hold fulfilment until confirmation | Yes · order status | Yes · shipping status | Yes · delivery status | Partial · release tag for fulfilment workflows | Open |
| Automatic member or customer access | Yes · private page | Yes · customer group | Yes · customer group | Partial · private member PDFs | Partial · private PDFs in the customer account |
| Private archive for signed PDFs, audit trails and delivery proofs | Yes | Yes | Yes | Yes | Yes |
| Automated package and functional tests | Passed | Passed | Passed | Passed | Passed |
| End-to-end acceptance with BlockSign and a payment provider in test mode | Open | Open | Open | Open | Open |

The optional PrestaShop payment module opens Stripe Checkout after confirmation. Card, PayPal and SEPA direct debit availability depends on the Stripe account. In Shopify, the merchant controls which payment methods are available on the invoice link. [PrestaShop payment module](plugins/prestashop-checkout/README.md) · [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-checkout-prestashop.zip)

WooCommerce, PrestaShop and Shopware support documents due at different stages in the same cart. On free orders, applicable documents can be sent for confirmation as soon as the order is placed. Fulfilment and access require all mandatory documents to be confirmed and any amount due to be paid.

See the individual setup guides for each shop. [WooCommerce](plugins/woocommerce/README.md) · [PrestaShop 9](plugins/prestashop/README.md) · [Shopware 6.7](plugins/shopware/README.md) · [Shopify](plugins/shopify/README.md) · [JTL-Shop 5.5+](plugins/jtl-shop/README.md)

Installable ZIP packages are available in GitHub Releases. A version tag starting with `v` runs the package tests and publishes the tested ZIPs. [Downloads](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest) · [Test runs](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

## CRM integrations

| Feature | onOffice enterprise | assfinet Cloud | Propstack | Pipedrive | AMEISE via Qonekto |
| --- | --- | --- | --- | --- | --- |
| ZIP package | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip) | [ZIP after release](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-qonekto.zip) |
| Start from a CRM record | Yes · onOffice Marketplace service | Yes · separate web app with assfinet sign-in | Yes · separate web app with team access | Yes · team web app or optional deal link action | Yes · team web app with record search |
| Select PDFs from existing CRM records | Yes · contact or property | Yes · customer, policy or claim file | Yes · contact, property or project | Yes · uploaded PDFs on a deal | Yes · customer archive or policy |
| Simple, advanced and qualified electronic signatures | Yes | Yes | Yes | Yes | Yes |
| Set the PDF page and X/Y signature position | Yes | Yes | Yes | Yes | Yes |
| Electronic proof of delivery | Yes | Yes | Yes | Yes | Yes |
| Refresh an individual request's status | Yes · manually | Yes · manually | Yes · manually | Yes · manually | Yes · manually |
| Download the confirmed PDF | Yes | Yes | Yes | Yes | Yes |
| Download a signature audit trail as JSON | Yes | Yes | Yes | Yes | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes | Yes | Yes | Yes | Yes |
| Save the confirmed PDF to the CRM record | Yes · activity with PDF attachment in the broker's log | Yes · configurable write-back | Yes · private file on the record | Yes · file on the same deal | Yes · internal document with optional policy link |
| Verify an unconfirmed filing | Yes · manually in the broker's log | Yes · check the record from the app | Yes · verify the file content from the app | Yes · verify the file content from the app | Yes · visibility, association and file content |
| Automated package and functional tests | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs |
| End-to-end acceptance with authorized accounts | Open | Open | Open | Open | Open |
| Marketplace publication | Open | N/A · self-hosted web app | N/A · self-hosted web app | Self-hosted web app | Self-hosted web app |

The onOffice integration starts from a contact or property and can file the confirmed PDF in the broker's log. [Set up onOffice](plugins/onoffice/README.md)

The assfinet app works with customer, policy and claim files in assfinet Cloud. Staff sign in with their assfinet accounts and can save the confirmed PDF to the same file. [Set up assfinet](plugins/assfinet/README.md)

The Propstack app processes PDFs attached to contacts, properties and projects. Confirmed PDFs can be saved as private files on the same record. [Set up Propstack](plugins/propstack/README.md)

Pipedrive sends PDFs from deals and files the confirmed version on the same deal. Staff can open a deal by ID or through an optional link action. [Set up Pipedrive](plugins/pipedrive/README.md)

Search AMEISE customers and policies via Qonekto, review the original PDF and request a signature or proof of delivery. Staff can file the confirmed PDF as an internal document in the same record. [Set up AMEISE via Qonekto](plugins/qonekto/README.md)

## ERP integrations

| Feature | JTL-Wawi | Odoo 19 | Lexware Office | ERPNext / Frappe | Dynamics 365 Business Central |
| --- | --- | --- | --- | --- | --- |
| ZIP package | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-wawi.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-lexware-office.zip) | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Supported editions and hosting | Yes · self-hosted web app for local ERP v2 or JTL Cloud | Yes · native addon for Odoo.sh and self-hosted Odoo | Self-hosted web app | Self-hosted web app for ERPNext / Frappe REST API | Self-hosted web app for Business Central Online Standard API v2.0 |
| Generate or retrieve a sales order PDF | Yes · optional form UUID | Yes · quotation or order report | Retrieve quotation and order confirmation PDFs | Generate quotation or sales order PDF from a configured print format | Retrieve the localized sales quote PDF |
| Select a sales order attachment | Yes · PDF | Yes · PDF | Sales document PDF only | Generated sales document PDF only | Generated sales quote PDF only |
| Simple, advanced and qualified electronic signatures | Yes | Yes | Yes | Yes | Yes |
| Set the PDF page and X/Y signature position | Yes | Yes | Yes | Yes | Yes |
| Electronic proof of delivery | Yes | Yes | Yes | Yes | Yes |
| Refresh request status | Yes · manually | Yes · automatic or on request | Yes · manually | Yes · manually | Yes · manually |
| Download the confirmed PDF and signature audit trail | Yes | Yes | Yes | Yes | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes | Yes · signature send reconciled by status; uncertain delivery invitation requires review | Yes | Yes | Yes |
| File and verify the confirmed PDF on the order | Yes | Yes · automatic filing on the order | No · read-only access | Yes · private file on the original quotation or sales order | Yes · document attachment on the original sales quote |
| Rights and record assignment check | Yes | Yes | Yes · organization and document | Yes · Frappe user roles, DocType and document name | Yes · Entra app, company, sales quote and attachment |
| Automated package and functional tests | Passed · simulated APIs | Odoo 19 integration tests · simulated BlockSign | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs |
| End-to-end acceptance with authorized accounts | Open | Open | Open | Open | Open |

JTL-Wawi works with sales orders through the local v2 API or JTL Cloud. Staff can generate an order PDF or select an existing attachment, send it through BlockSign, and file the confirmed version on the order. [Set up JTL-Wawi](plugins/jtl-wawi/README.md)

Odoo staff send PDFs directly from quotations and sales orders. Odoo checks the status and files the confirmed PDF on the original record. [Set up Odoo](plugins/odoo/README.md)

Staff can search Lexware Office for open quotations and order confirmations by document number, send their PDFs through BlockSign, and download the evidence. The sales document stays unchanged. [Set up Lexware Office](plugins/lexware-office/README.md)

ERPNext staff search submitted quotations and sales orders, review the generated print PDF, send it through BlockSign and file the confirmed version as a private attachment on the original document. [Set up ERPNext / Frappe](plugins/erpnext/README.md)

Business Central staff review the current localized PDF of a draft or sent sales quote, send it through BlockSign and file the content-verified result as a new document attachment on the same quote. [Set up Business Central](plugins/business-central/README.md)

## HR integrations

| Feature | Personio |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | Safe PDF documents from an employee record, optionally limited to one category |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| File and verify the confirmed PDF in the employee record | Yes · configured document category and SHA-256 verification |
| Rights and record assignment check | Yes · Personio custom-integration permissions, person, owner and category |
| Platform limitation | Personio Payroll and DATEV documents are unavailable through Documents v2 |
| Automated package and functional tests | Passed · simulated APIs |
| End-to-end acceptance with authorized accounts | Open |

Personio staff review a safe PDF from an employee record, request a signature or proof of delivery and file the confirmed version in a configured document category. [Set up Personio](plugins/personio/README.md)

## Recruitment integrations

| Feature | SmartRecruiters |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | PDF attachments from one candidate in the context of one assigned job |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| File and verify the confirmed PDF on the application | Yes · new `GENERIC_FILE` attachment and SHA-256 verification |
| Rights and record assignment check | Yes · OAuth scopes, system role/access group, candidate, job and application context |
| Platform constraints | OAuth credential must be provisioned by a customer admin; archive PDF limited to 2 MiB; adaptive throttling and malware checks |
| Automated package and functional tests | Passed · simulated APIs |
| End-to-end acceptance with an authorized account | Open |

Recruiters review a PDF attached to a candidate for a specific job, request a signature or proof of delivery and file the confirmed, content-verified version on the same application. [Set up SmartRecruiters](plugins/smartrecruiters/README.md)

## Association integrations

| Feature | easyVerein |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source document | Membership application PDF generated by easyVerein |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| File and verify the confirmed PDF on the member | Yes · replaces the application declaration after explicit action and verifies SHA-256 |
| Rights and record assignment check | Yes · dedicated role, member ID, file field and authenticated download URL |
| Platform constraints | API token rotation every 30 days; no webhooks; write-back replaces the original application PDF |
| Automated package and functional tests | Passed · simulated APIs |
| End-to-end acceptance with an authorized account | Open |

Association staff review the application PDF generated by easyVerein, request a signature or proof of delivery and explicitly replace the application declaration with the confirmed, content-verified version. [Set up easyVerein](plugins/easyverein/README.md)

## Utility integrations

| Feature | epilot |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | Private PDFs related to a configured contract, order or custom entity schema |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| File and verify the confirmed PDF on the original entity | Yes · new private file relation and SHA-256 verification |
| Rights and record assignment check | Yes · scoped access token, schema, entity, organization, relation and private file visibility |
| Platform constraints | Recipient is entered manually because epilot schemas are customizable; live role and attribute grants remain to be accepted |
| Automated package and functional tests | Passed · simulated APIs and S3 |
| End-to-end acceptance with an authorized account | Open |

Utility staff review a private PDF from an epilot contract, order or other configured entity, request a signature or proof of delivery, and file the confirmed version as a new private file on the same entity. [Set up epilot](plugins/epilot/README.md)

## Property management integrations

| Feature | casavi |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | PDF attachments on tickets in one configured property |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| Secure filing of the confirmed PDF | Yes · deterministic casavi document ID, full SHA-256 marker and contact-only sharing |
| Rights and record assignment check | Yes · account API credential, fixed property, ticket, current contact and attachment revision |
| Platform constraints | API credentials require casavi connectivity approval and cover the whole account; the Manager API exposes archive metadata but no content re-download |
| Automated package and functional tests | Passed · simulated APIs and file storage |
| End-to-end acceptance with an authorized account | Open |

Property managers review a PDF attached to a casavi ticket, request a signature or proof of delivery and file the confirmed version as a deterministic document visible only to the current ticket contact. [Set up casavi](plugins/casavi/README.md)

## Construction and project management integrations

| Feature | OpenProject 17.9+ |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | Uploaded PDFs on work packages in one configured project |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| File and verify the confirmed PDF on the original work package | Yes · new attachment, authenticated re-download and SHA-256 verification |
| Rights and record assignment check | Yes · API user permissions, fixed project, work package and attachment container |
| Platform constraints | Recipient is entered manually because work packages have no standard recipient email field |
| Automated package and functional tests | Passed · simulated APIs and object storage |
| End-to-end acceptance with an authorized account | Open |

Construction and project teams review an acceptance report, variation or handover PDF attached to an OpenProject work package, request a signature or proof of delivery and file the confirmed, content-verified version on the same work package. [Set up OpenProject](plugins/openproject/README.md)

## Rental integrations

| Feature | Rentman |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | PDFs attached to a project, such as rental contracts and handover reports |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status, confirmed PDF and signature audit trail | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes |
| Secure return filing | Partial · full SHA-256 evidence marker in a reserved project custom field; confirmed PDF and audit trail remain available through BlockSign |
| Rights and record assignment check | Yes · token role, project, customer, customer contact and file revision |
| Platform constraints | Public API 1.22.1 exposes file reads but no file-upload endpoint; the integration does not pretend to file a PDF in Rentman |
| Automated package and functional tests | Passed · simulated APIs and file storage |
| End-to-end acceptance with an authorized account | Open |

Rental staff review a contract or handover PDF attached to a Rentman project, request a signature or proof of delivery and write a verified SHA-256 evidence marker back to that project. [Set up Rentman](plugins/rentman/README.md)

## Document storage

| Feature | Nextcloud WebDAV |
| --- | --- |
| Package | [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Source documents | PDFs in one configured personal Nextcloud folder |
| Authentication | Dedicated username and revocable app password |
| Simple, advanced and qualified electronic signatures | Yes |
| Electronic proof of delivery | Yes |
| Status and evidence download | Yes |
| File confirmed PDF and signature audit trail | Yes · explicit write-back to a configured subfolder |
| Source-file changes | None |
| Automated functional tests | Passed · simulated WebDAV and BlockSign |
| End-to-end acceptance with an authorized account | Open |

The Nextcloud app verifies the selected file's WebDAV ETag before sending it. Evidence is written with create-only semantics and verified by SHA-256, so existing content is never overwritten. [Set up Nextcloud WebDAV](plugins/nextcloud/README.md)

## Automation and MCP

| Feature | n8n | Node-RED | OpenAI MCP |
| --- | --- | --- | --- |
| ZIP package | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-node-red.zip) | [ZIP · 1.0.1](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip) |
| Setup | [Import the sub-workflows](plugins/n8n/README.md) | [Install the node module](plugins/node-red/README.md) | [BlockSign MCP plugin](plugins/openai-mcp/README.md) |
| BlockSign authentication | API key stored as an n8n credential | API key stored in a Node-RED configuration credential | OAuth |
| Upload a PDF | Yes · file from a workflow | Yes · Buffer from a flow | Yes · PDF attachment |
| Prepare and send a signature request | Yes · simple, advanced and qualified signatures | Yes · simple, advanced and qualified signatures | Yes · via MCP |
| Electronic proof of delivery | Yes | Yes | Open · verification pending |
| Check status | Yes · signatures and delivery proofs | Yes · signatures and delivery proofs | Yes · signature status |
| Retrieve the confirmed PDF | Yes · file in the workflow | Yes · Buffer in the flow | Yes · download link |
| Retrieve a signature audit trail | Yes · JSON | Yes · JSON | Yes · via MCP |
| Save the result to the source system | Via the calling workflow | Via the calling flow | Open |

The Node-RED module contains separate nodes for upload, invitation, status and evidence. A stable idempotency key and persistent flow context prevent repeated writes after ambiguous responses. [Set up Node-RED](plugins/node-red/README.md)
## Use cases and legal basis

Shops can collect confirmation before order placement, before payment, after payment or on free orders. Each shop guide describes the supported workflows and payment methods. CRM and ERP workflows start from the relevant business record. The examples below refer to German and EU law.

| Use case | Confirmation and release | Legal basis |
| --- | --- | --- |
| **Real estate broker, free property brochure** | Buyers or prospective clients download the brochure after providing the required declaration. For a distance brokerage contract, the broker can collect express consent to start work early and acknowledgment of when the right of withdrawal will expire. | For paid services, the right of withdrawal expires on full performance if the statutory conditions are met. These include express prior consent to start early and acknowledgment before performance begins. Whether a brokerage contract exists and has been fully performed depends on the specific engagement. [German Civil Code (BGB), section 356(5), no. 2](https://www.gesetze-im-internet.de/bgb/__356.html) |
| **Instant download of digital content** | Before making the content available, the shop records express consent to start early and acknowledgment of the loss of the right of withdrawal. | For paid digital content, the right expires once performance starts if consent and acknowledgment are in place and the contract confirmation has been provided. For contracts with no price payable, section 356(6), no. 1 provides for expiry when performance starts. [BGB, section 356(6)](https://www.gesetze-im-internet.de/bgb/__356.html), [section 312f(3)](https://www.gesetze-im-internet.de/bgb/__312f.html) |
| **Spare parts import shop** | The shop informs the consumer about the shorter limitation period before the consumer makes their contractual declaration and records the separate agreement for used parts in the contract. | For used goods sold to consumers, the minimum limitation period is one year. A reduction requires separate advance notice and an express, separate agreement. Section 443 governs voluntary guarantees. [BGB, section 476(2)](https://www.gesetze-im-internet.de/bgb/__476.html), [section 443](https://www.gesetze-im-internet.de/bgb/__443.html) |
| **Association membership with SEPA direct debit** | The membership application and SEPA mandate can be separate required documents. The shop can then grant member access. | The association's statutes govern admission. The applicable SEPA scheme and the payment service provider's requirements govern the mandate. [BGB, section 25](https://www.gesetze-im-internet.de/bgb/__25.html), [section 58](https://www.gesetze-im-internet.de/bgb/__58.html), [EPC SEPA Direct Debit rulebooks](https://www.europeanpaymentscouncil.eu/what-we-do/sepa-direct-debit) |
| **Made-to-order goods with design approval** | The customer confirms dimensions, materials and design. The business can use the confirmed version as the basis for the order. | The statutory withdrawal exception may apply to clearly personalized goods. Applicability depends on the characteristics of the goods. [BGB, section 312g(2), no. 1](https://www.gesetze-im-internet.de/bgb/__312g.html) |
| **B2B price list, data room or dealer portal** | The buyer confirms a confidentiality agreement. The shop grants access through the customer account, including on free orders. | A confidentiality agreement can form part of reasonable measures to protect trade secrets. [German Trade Secrets Act, section 2, no. 1](https://www.gesetze-im-internet.de/geschgehg/__2.html) |
| **Acceptance of contracted work** | After performance, the customer confirms an acceptance report. The contractor can archive the signed report. | The BGB governs acceptance under a contract for work and its effect on when payment becomes due. [BGB, section 640](https://www.gesetze-im-internet.de/bgb/__640.html), [section 641](https://www.gesetze-im-internet.de/bgb/__641.html) |
| **Sending a contractual notice** | The integration sends the notice with proof of delivery and keeps the evidence on the relevant request. | Declarations that require receipt take effect upon receipt. The specific evidentiary presumptions under Article 43(2) eIDAS apply to qualified electronic registered delivery services. [BGB, section 130(1)](https://www.gesetze-im-internet.de/bgb/__130.html), [eIDAS, Articles 43 and 44](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A02014R0910-20241018) |
| **Brokerage engagement from a CRM record** | The broker sends the engagement from onOffice or Propstack and files the confirmed version on the contact or property. | Brokerage contracts for identifying or brokering a purchase of an apartment or a single-family home require text form. This requires a legible declaration naming the person making it, on a durable medium. [BGB, section 656a](https://www.gesetze-im-internet.de/bgb/__656a.html), [section 126b](https://www.gesetze-im-internet.de/bgb/__126b.html) |
| **Insurance advice documentation** | The intermediary sends the advice record from the customer or policy file in assfinet. Proof of delivery can document that it was sent. | Section 61 governs advice and documentation duties. As a rule, the information under section 61(1) must be communicated clearly and understandably in text form before the contract is concluded. [German Insurance Contract Act (VVG), section 61](https://www.gesetze-im-internet.de/vvg_2008/__61.html), [section 62](https://www.gesetze-im-internet.de/vvg_2008/__62.html) |
| **B2B quotation or order acceptance from an ERP** | Staff send a sales order or attached quotation from JTL-Wawi, or generate the quote directly in Odoo. The confirmed version is filed on the original record. | General contract formation rules apply to the binding effect of an offer and the time allowed for acceptance. Any form requirements depend on the transaction. [BGB, section 145](https://www.gesetze-im-internet.de/bgb/__145.html), [section 147](https://www.gesetze-im-internet.de/bgb/__147.html) |
| **B2B agreement or change request on a Pipedrive deal** | Sales sends the agreed PDF from the deal and files the confirmed version with the commercial record. | Whether an agreement requires a signature depends on the transaction. Article 25 governs the legal effect of electronic signatures, and sections 126 and 126a govern when electronic form can replace statutory written form in Germany. [eIDAS, Article 25](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A02014R0910-20241018), [BGB, sections 126](https://www.gesetze-im-internet.de/bgb/__126.html) and [126a](https://www.gesetze-im-internet.de/bgb/__126a.html) |
| **Automated sending and filing of PDFs containing personal data** | An n8n workflow sends the necessary data and links the PDF and evidence to the source record. | Purpose limitation, data minimization, storage limitation and appropriate safeguards also apply to automation. Article 28 GDPR applies to processing on behalf of a controller. [GDPR, Articles 5, 28 and 32](https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=de) |

### Signature form and online shop obligations

- **Signature form.** Under Article 25(2) eIDAS, a qualified electronic signature has the legal effect of a handwritten signature. Where electronic form can replace statutory written form, section 126a requires the declarant's name and qualified electronic signature. For contracts, each party must sign a document with identical wording in that form. Section 623 excludes electronic form for notices of termination and termination agreements in employment relationships. [eIDAS, Article 25](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A02014R0910-20241018), [BGB, section 126](https://www.gesetze-im-internet.de/bgb/__126.html), [section 126a](https://www.gesetze-im-internet.de/bgb/__126a.html), [section 623](https://www.gesetze-im-internet.de/bgb/__623.html)
- **Orders requiring payment.** Where section 312j(3) and (4) applies, the consumer must expressly acknowledge that the order obliges them to pay. If the order is placed with a button, its label must state the payment obligation unambiguously. [BGB, section 312j(3) and (4)](https://www.gesetze-im-internet.de/bgb/__312j.html)
- **Online withdrawal function.** For covered consumer distance contracts concluded through an online interface, section 356a requires the trader to provide an easily accessible withdrawal function during the withdrawal period and promptly confirm receipt of a submitted withdrawal on a durable medium. [BGB, section 356a](https://www.gesetze-im-internet.de/bgb/__356a.html)

## Developer packages

Install the [Node.js and TypeScript package](packages/typescript/README.md) or [PHP Composer library](packages/php/README.md) from the `blocksign-esign-sdks` artifact in [Check packages](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml). Build locally with `npm --prefix packages/typescript ci` and `bash scripts/build-sdk.sh`.

## Development

The [PHP core](packages/php) contains the BlockSign REST client and shop release rules. The [TypeScript package](packages/typescript) contains the same release rules and the BlockSign client for Shopify, onOffice, assfinet, Propstack, Pipedrive, Qonekto, JTL-Wawi, Lexware Office, ERPNext, Business Central, Personio, easyVerein, epilot and Nextcloud. The integrations also share status handling and request storage. [BlockSign API documentation](https://blocksign.io/api/docs)

- PHP 8.1 or later with `php tests/gate.php`
- Node.js 24 with `npm --prefix packages/typescript ci` and `npm --prefix packages/typescript test`
- [Shared contract tests](tests/gate.json)

License [GPL-3.0-or-later](LICENSE).
