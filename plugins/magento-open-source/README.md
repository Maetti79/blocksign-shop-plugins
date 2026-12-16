# BlockSign eSign for Magento Open Source / Adobe Commerce

Native Magento 2 module for sending an existing invoice PDF to the invoice's assigned order customer. The command supports signatures and electronic proof of delivery at EES, FES or QES level, reconciles status without repeating uncertain invitations, and writes the confirmed PDF plus the signature audit trail to private Magento `var/blocksign/<order-id>/` storage.

## Requirements and installation

- Magento Open Source or Adobe Commerce 2.4 with PHP 8.1 or later
- An existing Magento invoice; the module never creates, captures or changes an invoice or payment
- A BlockSign API key with document and signature permissions

Install the extracted package as a Composer artifact or copy it to `app/code/BlockSign/ESign`, then run:

```bash
bin/magento module:enable BlockSign_ESign
bin/magento setup:upgrade
bin/magento setup:di:compile
bin/magento cache:clean
```

Use the deployment secret manager to set `BLOCKSIGN_ESIGN_API_KEY` for the worker and CLI. It takes precedence over the existing protected `blocksign_esign/general/api_key` value and Connect. Keep local Magento configuration in `app/etc/env.php` private. Never pass a key as a command argument.

To use BlockSign Connect, set `BLOCKSIGN_CONNECT_FILE` to an absolute private path and run `php blocksign.php connect` from the extracted package.

## Use

Choose `--type=signature` or `--type=pod` and independently set `--level=aes` (EES), `--level=fes` or `--level=qes`. Run `bin/magento setup:upgrade` before resuming existing jobs. It retains legacy PoD requests as delivery with EES and preserves request IDs. Only signatures use page and coordinates.

Send the invoice identified by its numeric Magento `sales_invoice.entity_id`:

```bash
bin/magento blocksign:esign:send 42 --level=ees
bin/magento blocksign:esign:send 43 --level=fes --page=1 --x=50 --y=50
bin/magento blocksign:esign:send 44 --level=qes --page=1 --x=50 --y=50
bin/magento blocksign:esign:send 45 --type=pod --level=fes
```

Run reconciliation from cron, with only one active worker per installation:

```bash
bin/magento blocksign:esign:sync --limit=50
```

The recipient is always read from the invoice's assigned order and cannot be overridden on the command line. Before every API step, the module verifies invoice ID, order ID, recipient and the SHA-256 digest of the newly generated PDF. A unique database key prevents the same invoice revision, recipient and signature level from being started twice. State is persisted before every write operation; after a lost response the next run performs a status read and does not send another invitation.

Completed PDFs and audit trails are stored outside `pub/`, with directories mode `0700` and files mode `0600`. Magento has no native order-attachment API, so this first version records the private relative paths in `blocksign_esign_request`; authorized operators retrieve them from Magento `var/`. POD produces a confirmed delivery PDF but no signature audit trail.

Rows with `review_required` are intentionally excluded from automatic reconciliation. Inspect the corresponding BlockSign request and database state before any manual recovery.

## Permissions, limits and side effects

- Running `blocksign:esign:send` sends an invitation and can cause BlockSign usage charges. Test only with synthetic invoices and a designated test account.
- The module reads Magento invoices and orders and writes only its own request table and private evidence directory.
- Generated invoice PDFs are limited to 10 MiB; confirmed PDFs are limited to 16 MiB by the shared client.
- The API origin is fixed to `https://blocksign.io`, redirects are disabled and the shared client uses bounded timeouts.
- Live acceptance on a real Magento tenant and BlockSign test workspace remains open; automated tests use simulated services only.

## Package and tests

`scripts/build-magento-open-source.sh` builds `build/blocksign-esign-magento-open-source.zip`. CI validates PHP and Composer metadata, executes transport-loss, assignment, idempotency, status, PDF, audit and POD tests, builds the ZIP, extracts it and repeats the tests against the extracted package.
