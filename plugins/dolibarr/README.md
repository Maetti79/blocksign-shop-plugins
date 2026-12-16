# BlockSign eSign for Dolibarr ERP & CRM · 0.1.2

[Deutsche Übersicht](../../liesmich.md#integrationen-und-pakete) · [English overview](../../README.md#integrations-and-packages) · [CI build artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

This self-hosted Node.js application connects Dolibarr 24.0 sales orders with BlockSign. An authenticated team member opens an order by its numeric ID, reviews an existing order PDF, sends an EES, FES, QES or electronic proof-of-delivery invitation, follows its status, downloads the confirmed PDF and audit trail, and files a content-verified copy in the same Dolibarr order directory.

## Requirements and permissions

1. Use Dolibarr **24.0.x** with the REST API enabled. Create a dedicated Dolibarr user and API key. Grant only read access to orders and third parties plus read/write access to documents for the order module. The adapter sends the key as `DOLAPIKEY`; an optional numeric entity is bound with `DOLAPIENTITY`. Always expose the API over HTTPS. [Official REST API guide](https://wiki.dolibarr.org/index.php?title=Module_Web_Services_API_REST_%28developer%29)
2. Obtain a BlockSign API key or use BlockSign Connect. Never place either credential in source control.
3. Copy `.env.example`, set the values and deploy the app behind an HTTPS reverse proxy with team authentication. The proxy must replace public values of `X-BlockSign-Operator` and set `X-BlockSign-Proxy-Key` itself.

| Variable | Purpose |
| --- | --- |
| `DOLIBARR_BASE_URL` | Exact API root, for example `https://erp.example.org/api/index.php/` |
| `DOLIBARR_API_KEY` | API key of the restricted Dolibarr service user |
| `DOLIBARR_ENTITY` | Optional positive entity number for MultiCompany installations |
| `BLOCKSIGN_ESIGN_API_KEY` | Existing BlockSign API key; omit when using Connect |
| `DOLIBARR_PUBLIC_URL` | Public HTTPS origin of this app |
| `DOLIBARR_PROXY_SECRET` | 64 hexadecimal characters shared only with the reverse proxy |
| `DOLIBARR_STORAGE_DIR`, `DOLIBARR_STORAGE_KEY` | Private SQLite directory and stable base64-encoded 32-byte key |
| `HOST`, `PORT` | Internal listener, defaults to `127.0.0.1:3000` |

## Workflow and safety

1. Open `/dolibarr?record=42` with exactly one numeric Dolibarr order ID. The app reloads the order and associated third party under the configured user's rights and offers the third party email only as a value that the operator must confirm.
2. The adapter lists at most 100 `application/pdf` files from the order document module. It rejects traversal paths, ambiguous records, oversized files and non-PDF responses. The operator must download and review the exact PDF before the invitation can be confirmed.
3. BlockSign handles EES, FES, QES and delivery proof, status, confirmed PDF and signature audit trail. The encrypted tenant-bound state and idempotency key prevent a second invitation. A lost send response becomes **send status unknown** and is checked without replaying the send.
4. Filing uploads a new access-controlled, non-shared file with overwrite disabled. The adapter lists the same order directory again, downloads the unique result and compares its SHA-256 digest. If an upload response is lost, **Check filing** can recover the verified file without uploading a duplicate.

The app does not change order state, prices, lines, stock or customer data and does not send mail through Dolibarr. Only safe GET requests are retried once after a short documented `Retry-After`; uploads are never automatically repeated.

## Build, tests and open live acceptance

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/dolibarr/tsconfig.json
node --test tests/dolibarr.mjs
scripts/build-record-app.sh dolibarr
```

Automated tests use synthetic orders, third parties and PDFs with simulated Dolibarr and BlockSign services. They cover version and entity binding, API-key headers, access denial, record and path validation, PDF review, EES/FES/QES/delivery workflow through the shared client, status and evidence, concurrent duplicate starts, ambiguous send recovery, private write-back and hash verification.

Live acceptance remains open for an authorized Dolibarr 24.0 test installation and BlockSign test account. Confirm the local module permissions, MultiCompany behavior and document paths before production use. Do not use customer data or trigger productive emails or signatures during acceptance.

## Deutsche Kurzfassung

Die App bindet Dolibarr 24.0.x über die offizielle REST-API an. Ein berechtigter Mitarbeitender prüft ein vorhandenes Auftrags-PDF, startet eine Signatur oder einen Zustellnachweis mit EES, FES oder QES, verfolgt den Status und legt die per SHA-256 geprüfte bestätigte Fassung ohne Überschreiben am selben Auftrag ab. Rechte und Mandant ergeben sich ausschließlich aus dem eingeschränkten Dolibarr-API-Benutzer und der optional fest konfigurierten Entity. Die Live-Abnahme mit freigeschalteten Testkonten ist noch offen.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Then run `npm run blocksign -- test` and `npm start` with the same profile. Dolibarr is listed in the Connect manifest. Check the granted permissions in setup. An existing BlockSign API key takes precedence. [Setup guide](../../docs/connect.md) · [Deutsch](../../docs/de/connect.md)
