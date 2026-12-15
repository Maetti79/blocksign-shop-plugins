# Shops

[Documentation index](../README.md) · [Deutsch](../de/shops.md) · [Repository overview](../../README.md)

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

### Magento Open Source / Adobe Commerce invoice workflow

Magento is intentionally scoped to already issued invoices and does not change checkout or payment state.

| Feature | Magento Open Source / Adobe Commerce 2.4 |
| --- | --- |
| Package | Tested CI ZIP · version 0.1.1 |
| Source document | Existing Magento invoice PDF |
| Recipient and record binding | Yes · assigned order customer, invoice ID, order ID and PDF SHA-256 |
| EES, FES and QES | Yes |
| PDF page and X/Y position | Yes |
| Electronic proof of delivery | Yes |
| Invitation and status reconciliation | Yes · CLI plus scheduled sync |
| Confirmed PDF and audit trail | Yes · audit trail for signatures |
| Secure write-back | Yes · private `var/blocksign/<order-id>/` archive and database paths |
| Duplicate-send protection | Yes · unique revision key, optimistic version and persisted pre-write state |
| Native checkout, payment or fulfilment gate | Not implemented · invoice-only workflow |
| Live Magento and BlockSign acceptance | Open |

The optional PrestaShop payment module opens Stripe Checkout after confirmation. Card, PayPal and SEPA direct debit availability depends on the Stripe account. In Shopify, the merchant controls which payment methods are available on the invoice link. [PrestaShop payment module](../../plugins/prestashop-checkout/README.md) · [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-checkout-prestashop.zip)

WooCommerce, PrestaShop and Shopware support documents due at different stages in the same cart. On free orders, applicable documents can be sent for confirmation as soon as the order is placed. Fulfilment and access require all mandatory documents to be confirmed and any amount due to be paid.

See the individual setup guides for each shop. [WooCommerce](../../plugins/woocommerce/README.md) · [PrestaShop 9](../../plugins/prestashop/README.md) · [Shopware 6.7](../../plugins/shopware/README.md) · [Shopify](../../plugins/shopify/README.md) · [JTL-Shop 5.5+](../../plugins/jtl-shop/README.md) · [Magento Open Source / Adobe Commerce](../../plugins/magento-open-source/README.md)

Installable ZIP packages are available in GitHub Releases. A version tag starting with `v` runs the package tests and publishes the tested ZIPs. [Downloads](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest) · [Test runs](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)
