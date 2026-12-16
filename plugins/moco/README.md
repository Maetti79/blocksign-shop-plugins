# BlockSign eSign for MOCO · 0.1.2

[Deutsche Übersicht](../../liesmich.md#integrationen-und-pakete) · [English overview](../../README.md#integrations-and-packages) · [CI build artifact](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml)

This self-hosted Node.js application connects MOCO offers with BlockSign. An authenticated team member selects an offer, reviews the current MOCO-generated PDF, sends an EES, FES, QES or electronic proof-of-delivery invitation, follows its status, downloads the confirmed PDF and audit trail, and explicitly files a content-addressed copy as an attachment on the same offer.

## Requirements and permissions

1. Create a dedicated MOCO API key for the account. The application needs read access to offers and the session plus read/write access to offer attachments. Use a full-access account or user key only when the restricted key really needs the attachment write. [Current official OpenAPI description](https://docs.mocoapp.com/api/docs/v1) · [MOCO API integration](https://www.mocoapp.com/en/integrations/34-moco-api)
2. Set up the offer's customer approval in MOCO with the intended customer email. The adapter only reads this offer-bound email; it does not activate, send, accept or deactivate MOCO customer approval.
3. Obtain a BlockSign API key or use BlockSign Connect. Never place either credential in source control.
4. Copy `.env.example`, set the values and deploy the app behind an HTTPS reverse proxy with team authentication. The proxy must replace public values of `X-BlockSign-Operator` and set `X-BlockSign-Proxy-Key` itself.

| Variable | Purpose |
| --- | --- |
| `MOCO_BASE_URL` | Exact account API root, for example `https://example.mocoapp.com/api/v1/` |
| `MOCO_API_KEY` | Dedicated MOCO account or user API key |
| `BLOCKSIGN_ESIGN_API_KEY` | Existing BlockSign API key; omit when using Connect |
| `MOCO_PUBLIC_URL` | Public HTTPS origin of this app |
| `MOCO_PROXY_SECRET` | 64 hexadecimal characters shared only with the reverse proxy |
| `MOCO_STORAGE_DIR`, `MOCO_STORAGE_KEY` | Private SQLite directory and stable base64-encoded 32-byte key |
| `HOST`, `PORT` | Internal listener, defaults to `127.0.0.1:3000` |

## Workflow and safety

1. Open `/moco?record=991122` with exactly one numeric offer ID or select an offer in the built-in list. Every step reloads that exact offer under the API user's rights. The customer-approval email is displayed as a proposed recipient and must be confirmed by the operator.
2. The adapter hashes the offer ID, identifier, state, approval assignment, email and update time into the selectable PDF revision. It downloads only `GET /offers/{id}.pdf`, accepts a bounded PDF response and reloads the offer afterwards. A changed offer cannot be sent from an older review.
3. BlockSign handles EES, FES, QES and delivery proof, status, confirmed PDF and signature audit trail. Encrypted tenant- and user-bound state plus an idempotency key prevent a second invitation. A lost send response becomes **send status unknown** and is checked without replaying the send.
4. Filing creates a new offer attachment without changing the offer. Its deterministic filename contains the complete SHA-256 digest of the confirmed PDF. The returned attachment ID and title are checked. If the upload response is lost, **Check filing** finds the unique content-addressed attachment instead of uploading again.

MOCO's current attachment API does not expose an attachment-content download. Therefore the adapter cannot independently re-download the filed bytes; it records and verifies the API response plus the full digest-bearing name and documents this platform limitation instead of claiming byte-for-byte retrieval. The audit trail remains available from BlockSign. The app never changes an offer, activates MOCO approval, sends MOCO mail, accepts an offer, creates an invoice or changes billing data. Only safe GET requests are retried after a short `Retry-After`; attachment writes are never automatically repeated. MOCO documents a shared limit of 120 requests per two minutes (1,200 on Unlimited), so the application uses bounded pages and no polling loop.

## Build, tests and open live acceptance

```sh
npm --prefix packages/typescript ci
packages/typescript/node_modules/.bin/tsc -p plugins/moco/tsconfig.json
node --test tests/moco.mjs
scripts/build-record-app.sh moco
```

Automated tests use synthetic offers and PDFs with simulated MOCO and BlockSign services. They cover account/user binding, token headers, offer and customer-approval assignment, record ambiguity, PDF revision changes, EES/FES/QES/delivery workflow, status and evidence, concurrent duplicate starts, ambiguous send recovery, operator separation, deterministic return filing and lost-upload recovery.

Live acceptance remains open for an authorized MOCO test account and BlockSign test account. Confirm API-key permissions, current rate-limit headers, PDF generation timing and attachment visibility before production use. Do not use customer data or trigger productive emails, offers or signatures during acceptance.

## Deutsche Kurzfassung

Die App bindet MOCO-Angebote über die aktuelle offizielle API an. Ein berechtigter Mitarbeitender prüft das aktuelle Angebots-PDF, bestätigt die am Angebot hinterlegte Empfängeradresse, startet eine Signatur oder einen Zustellnachweis mit EES, FES oder QES, verfolgt den Status und legt die bestätigte Fassung als neuen, über den vollständigen SHA-256-Wert benannten Anhang am selben Angebot ab. Die App aktiviert oder versendet die MOCO-Kundenfreigabe nicht und verändert weder Angebot noch Abrechnung. Die Live-Abnahme mit freigeschalteten Testkonten ist noch offen.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Then run `npm run blocksign -- test` and `npm start` with the same profile. MOCO is listed in the Connect manifest. Check the granted permissions in setup. An existing BlockSign API key takes precedence. [Setup guide](../../docs/connect.md) · [Deutsch](../../docs/de/connect.md)
