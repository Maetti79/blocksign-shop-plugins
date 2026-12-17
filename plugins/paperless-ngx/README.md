# BlockSign eSign for Paperless-ngx · 0.1.0

[Deutsche Projektübersicht](../../liesmich.md#integrationen-und-pakete) · [English overview](../../README.md#integrations-and-packages) · [Build and test artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

The self-hosted Node.js app connects BlockSign to the official Paperless-ngx REST API version 10. Teams select a writable PDF, review its unchanged original, request a signature or proof of delivery at EES, FES or QES level, and explicitly file the confirmed PDF as a new version of the same Paperless document. It never replaces or deletes an existing version.

## Requirements and installation

1. Use Paperless-ngx with API version 10 and document-version support. Create a dedicated regular user with global **View** and **Change Document** permissions plus object-level access only to the intended documents. Do not use a superuser for daily operation.
2. Generate an API token in **My Profile**. The app always sends `Authorization: Token …` and `Accept: application/json; version=10`.
3. Create a BlockSign eSign API key. Dennis can help with the account, API key and billing: [dennis@blocksign.io](mailto:dennis@blocksign.io).
4. Copy `.env.example`, set the values and place the service behind an HTTPS reverse proxy with team login. The proxy must overwrite public `X-BlockSign-Operator` and `X-BlockSign-Proxy-Key` headers.

| Variable | Purpose |
| --- | --- |
| `PAPERLESS_NGX_API_URL` | Exact HTTPS root of the Paperless-ngx instance, including a possible path prefix and trailing slash |
| `PAPERLESS_NGX_API_TOKEN` | Token of the dedicated least-privilege user |
| `BLOCKSIGN_ESIGN_API_KEY` | BlockSign eSign API key |
| `PAPERLESS_NGX_PUBLIC_URL`, `PAPERLESS_NGX_PROXY_SECRET` | Public origin and 64-hex reverse-proxy secret |
| `PAPERLESS_NGX_STORAGE_DIR`, `PAPERLESS_NGX_STORAGE_KEY` | Private SQLite directory and stable Base64-encoded 32-byte key |

## Workflow and safeguards

1. Open `/paperless-ngx`, select a writable PDF or enter its numeric document ID. The API token and Paperless object permissions determine which documents are visible. Read-only documents are not offered and cannot be opened through the integration.
2. The app reads the original PDF with `GET /api/documents/{id}/download/?original=true`. Document ID, MIME type, SHA-256 checksum, modification time and `user_can_change` are checked before and after the download. The downloaded bytes must match Paperless' checksum and BlockSign's PDF structure and size limits.
3. The operator reviews that exact PDF before sending. A content-bound stable operation key prevents identical invitations from separate browser pages. An ambiguous BlockSign send response is reconciled by status instead of sending again.
4. **File confirmed PDF as a new Paperless version** calls the official `update_version` endpoint with a deterministic label. Paperless processes the upload asynchronously; the app follows the task UUID, then requires a version on the same root document with the exact label and SHA-256 checksum. A lost upload response is reconciled from the version list without uploading a duplicate.

Source PDFs are limited to 10 MiB and confirmed PDFs to 16 MiB. At most 1,000 versions are inspected. GET requests receiving HTTP 429 or 503 are retried once after a short server-approved delay. The integration never changes tags, correspondent, document type, storage path, owner, permissions or archive serial number and never invokes Paperless email features.

Official documentation: [REST API, authentication, versioning and document versions](https://docs.paperless-ngx.com/api/) · [Users, groups and object permissions](https://docs.paperless-ngx.com/usage/#permissions) · [Paperless-ngx project](https://docs.paperless-ngx.com/)

## Feature status

| Feature | Status |
| --- | --- |
| EES, FES, QES and electronic proof of delivery | Implemented |
| Invitation, status, confirmed PDF and signature audit trail | Implemented; audit trail remains downloadable from BlockSign |
| Secure return filing | Confirmed PDF becomes a new version of the same root document; label and SHA-256 are verified after asynchronous processing |
| Rights and assignment checks | Instance, API version, token rights, document ID, object `user_can_change`, MIME type, checksum and version/root assignment |
| Idempotency and duplicate-send protection | Content-bound stable key, persistent state, send reconciliation and lost-version-response reconciliation |
| Platform constraints | Paperless processes new versions asynchronously; recipient email is entered manually because documents have no standard signer field |

## Build, tests and open live acceptance

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/paperless-ngx/tsconfig.json
node --test tests/paperless-ngx.mjs
scripts/build-record-app.sh paperless-ngx
```

Automated tests use synthetic PDFs and simulated Paperless-ngx and BlockSign services. They cover API-version and permission binding, source changes and checksum mismatches, EES/FES/QES, proof of delivery, status, confirmed PDF, audit trail, parallel duplicate protection, asynchronous version failure, hash-verified write-back and recovery after a lost upload response.

Live acceptance with a non-production Paperless-ngx instance and a least-privilege user remains open. Confirm API v10, token and object permissions, reverse-proxy path prefixes, worker/task processing, version labels and write-back without using customer documents or sending real invitations.

## Deutsche Kurzanleitung

Die App nutzt die offizielle Paperless-ngx-REST-API v10 mit dem Token eines eigenen, möglichst eng berechtigten Benutzers. Sie liest ausschließlich beschreibbare PDF-Dokumente, bindet die geprüfte Originaldatei an ID, SHA-256 und Änderungsstand und unterstützt EES, FES, QES sowie Zustellnachweis. Das bestätigte PDF wird ausdrücklich als neue Version desselben Dokuments abgelegt und nach Abschluss des asynchronen Tasks über Versionszuordnung, Bezeichnung und SHA-256 geprüft. Automatisierte Tests verwenden nur simulierte Dienste; die Live-Abnahme bleibt offen.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
