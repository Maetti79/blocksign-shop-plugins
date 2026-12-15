=== BlockSign eSign for WooCommerce ===
Tags: woocommerce, electronic signature, digital downloads, document workflow
Requires PHP: 8.1
Requires Plugins: woocommerce
Stable tag: 0.20.2
License: GPL-3.0-or-later
License URI: https://www.gnu.org/licenses/gpl-3.0.html

Collect electronic signatures or delivery proofs for WooCommerce orders and release protected content after confirmation.

== Description ==

BlockSign eSign for WooCommerce lets merchants assign PDF documents to products or product categories. Set the signature level, PDF page and X/Y coordinates. Depending on the configured rule, collect confirmations before order submission, before payment or after payment.

Use it for access to a free property brochure, member documents or an order with contract attachments. If a positive order amount is due, protected content also requires confirmed payment. The plugin supports the classic checkout and Checkout Blocks.

== External services ==

This plugin connects to the BlockSign service when a merchant or customer starts a configured confirmation workflow and when checking status or retrieving evidence. The plugin sends the selected PDF, the recipient email address, the requested signature or delivery-proof type and, for electronic signatures, the PDF page and coordinates. It uses document and request identifiers when querying status and downloading evidence. The site authenticates with BlockSign Connect or an existing BlockSign API key. BlockSign sends the invitation email and returns status or evidence to the store.

A BlockSign account is required. The BlockSign service may charge for signature and delivery-proof requests. For advanced or qualified signatures, identity verification or signing authorization may carry additional charges under the applicable service terms.

* Service: https://blocksign.io/
* Pricing: https://blocksign.io/pricing
* Terms: https://blocksign.io/terms
* Privacy policy: https://blocksign.io/privacy
* API documentation: https://blocksign.io/api/docs

== Installation ==

1. Install and activate WooCommerce, then install and activate BlockSign eSign for WooCommerce.
2. Sign in at https://blocksign.io/login, create an eSign API key and save it under Settings > BlockSign eSign.
3. Place template PDFs in the configured private directory and assign a test rule to a product.
4. Run a trial order with a dedicated test recipient and confirm the expected checkout and download behavior.

== Frequently Asked Questions ==

= How do I assign an uploaded agreement to a product? =

In Settings > BlockSign eSign, open Document library. Upload a PDF up to 10 MiB to the configured writable private directory and save its signature level, page and X/Y position. In Product data > General, select it under BlockSign document. It becomes the product's first required PDF. The product still needs a BlockSign protection rule. Placement edits apply to new orders.

= Can I use the plugin for a zero-price product? =

Yes. A free order can release protected content once all documents required by its configured rule are confirmed.

= Where do recipients confirm the document? =

They use the invitation sent by BlockSign. The shop checks the status and applies the configured download or fulfilment rules.

= How can I test the signature position? =

Under Settings > BlockSign eSign, upload a sample PDF up to 10 MiB and enter an agreed test recipient. Choose EES, FES or QES, the page number and X/Y coordinates. BlockSign sends the invitation using your saved key. A test may incur BlockSign charges. Check the latest test on the settings page and download the signed PDF after completion to confirm the placement.

== Changelog ==

= 0.20.2 =
* Add a local single-scan approval QR and the connect command.

= 0.20.1 =
* Add guided Connect setup, local QR codes and checks for billing and permissions.

= 0.20.0 =
* Optional BlockSign Connect in Settings and the server CLI.

= 0.19.1 =
* Reconcile an uncertain signature invitation through its stored request status without sending a second invitation.

= 0.19.0 =
* Added private agreement PDF uploads and per-document signature settings.
* Added a document library dropdown to the WooCommerce product editor.

= 0.18.2 =
* Added product editor help for signature rules, private access pages and PDF filenames.

= 0.18.1 =
* Aligned labels, fields and help text in the WordPress settings layout.

= 0.18.0 =
* Added account and API-key guidance in the BlockSign settings.
* Added a separate PDF test invitation, status check and signed PDF download.

= 0.17.0 =
* Initial package prepared for the WordPress.org listing.
