# ERP integrations

[Documentation index](../README.md) · [Deutsch](../de/erp.md) · [Repository overview](../../README.md)

## ERP integrations

| Feature | JTL-Wawi | Odoo 19 | Lexware Office | ERPNext / Frappe | Dolibarr 24.0 | Dynamics 365 Business Central | weclapp |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ZIP package | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-wawi.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Supported editions and hosting | Yes · self-hosted web app for local ERP v2 or JTL Cloud | Yes · native addon for Odoo.sh and self-hosted Odoo | Self-hosted web app | Self-hosted web app for ERPNext / Frappe REST API | Self-hosted web app for Dolibarr 24.0 REST API | Self-hosted web app for Business Central Online Standard API v2.0 | Self-hosted web app for weclapp API v2 |
| Generate or retrieve a sales order PDF | Yes · optional form UUID | Yes · quotation or order report | Retrieve quotation and order confirmation PDFs | Generate quotation or sales order PDF from a configured print format | Retrieve existing order PDFs | Retrieve the localized sales quote PDF | Retrieve the latest quotation PDF |
| Select a sales order attachment | Yes · PDF | Yes · PDF | Sales document PDF only | Generated sales document PDF only | Yes · PDF from the order document directory | Generated sales quote PDF only | Latest active quotation PDF only |
| Simple, advanced and qualified electronic signatures | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Set the PDF page and X/Y signature position | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Electronic proof of delivery | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Refresh request status | Yes · manually | Yes · automatic or on request | Yes · manually | Yes · manually | Yes · manually | Yes · manually | Yes · manually |
| Download the confirmed PDF and signature audit trail | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes | Yes · signature send reconciled by status; uncertain delivery invitation requires review | Yes | Yes | Yes | Yes | Yes |
| File and verify the confirmed PDF on the order | Yes | Yes · automatic filing on the order | No · read-only access | Yes · private file on the original quotation or sales order | Yes · access-controlled non-shared file, overwrite disabled, SHA-256 checked | Yes · document attachment on the original sales quote | Yes · new document on the original quotation, SHA-256 checked |
| Rights and record assignment check | Yes | Yes | Yes · organization and document | Yes · Frappe user roles, DocType and document name | Yes · restricted API user, optional entity, order and document path | Yes · Entra app, company, sales quote and attachment | Yes · tenant, user role, customer, quotation revision and document assignment |
| Automated package and functional tests | Passed · simulated APIs | Odoo 19 integration tests · simulated BlockSign | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs |
| End-to-end acceptance with authorized accounts | Open | Open | Open | Open | Open | Open | Open |

JTL-Wawi works with sales orders through the local v2 API or JTL Cloud. Staff can generate an order PDF or select an existing attachment, send it through BlockSign, and file the confirmed version on the order. [Set up JTL-Wawi](../../plugins/jtl-wawi/README.md)

Odoo staff send PDFs directly from quotations and sales orders. Odoo checks the status and files the confirmed PDF on the original record. [Set up Odoo](../../plugins/odoo/README.md)

Staff can search Lexware Office for open quotations and order confirmations by document number, send their PDFs through BlockSign, and download the evidence. The sales document stays unchanged. [Set up Lexware Office](../../plugins/lexware-office/README.md)

ERPNext staff search submitted quotations and sales orders, review the generated print PDF, send it through BlockSign and file the confirmed version as a private attachment on the original document. [Set up ERPNext / Frappe](../../plugins/erpnext/README.md)

Dolibarr staff open a sales order by ID, review an existing PDF from its order document directory, send it through BlockSign and file an access-controlled, content-verified copy without overwriting an existing file. [Set up Dolibarr](../../plugins/dolibarr/README.md)

Business Central staff review the current localized PDF of a draft or sent sales quote, send it through BlockSign and file the content-verified result as a new document attachment on the same quote. [Set up Business Central](../../plugins/business-central/README.md)

weclapp staff review the latest PDF of an active quotation, send it through BlockSign and upload the confirmed, SHA-256-verified result as a new document assigned to that same quotation. The integration never accepts, books or emails the quotation. [Set up weclapp](../../plugins/weclapp/README.md)
