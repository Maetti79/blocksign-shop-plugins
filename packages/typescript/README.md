# @blocksign/esign-core

Node.js 22+ ESM client and TypeScript declarations for BlockSign eSign. Supports signatures and proof of delivery at EES (`aes`), FES and QES, plus PDF and signature audit downloads. GPL-3.0-or-later.

Install the downloaded package with `npm install ./blocksign-esign-core-0.5.1.tgz`. After npm publication use `npm install @blocksign/esign-core`. TypeScript users need TypeScript 5.7+ and matching `@types/node`.

```js
import { allows, placement, transport } from "@blocksign/esign-core";

const position = placement({ signature_level: "aes", page: 1, x: 50, y: 50 });
const ready = allows("fulfillment", [{ timing: "after_payment", completed: false }]);
const key = process.env.BLOCKSIGN_API_KEY;
if (!key) throw new Error("Missing API key");
const request = transport(key);
```

For each approved PDF, initialize a job once with
`{ file, hash: sha256(pdf), placement: position, phase: "upload", completed: false }`.
Set optional names on `job.signer` using `{ signer_firstname: "Alex", signer_lastname: "Kim" }`. Page numbers start at 1. Non-negative X/Y coordinates are measured in PDF points from the page’s top left. Set `document_type` to `signature` or `pod`. For either type use `signature_level` with `ees` (mapped to `aes`), `fes` or `qes`. For PoD the SDK sends the names without a signature position. Pass the original PDF bytes, up to 10 MiB. The workspace handles billing.

Bind the recipient and source ID to that job. Serialize calls and persist every transition synchronously and durably. Import `advance`, `sha256` and `evidence` from the package or its `/blocksign` subpath.

```js
// This operation can upload a PDF, send an invitation and incur charges.
const again = await advance(job, email, () => saveSync(job), async () => pdf,
  request, { verifySendOnRetry: true });
if (job.completed) {
  const files = await evidence(job, request);
  // Store each { name, content } outside public directories.
}
```

Supply your own synchronous `saveSync` that throws on failure. Reload the persisted job on retry. Check `job.completed` before releasing anything. A false return can also mean manual review or cancellation. Never restart an ambiguous write with a fresh job. Check payment separately. Keep keys server-side. [API](https://blocksign.io/api/docs)

## BlockSign Connect

Use `transport(credentialFor(integration, process.env))` to prefer an existing key and otherwise load the configured Connect profile. [Setup and local CLI packages](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md)
