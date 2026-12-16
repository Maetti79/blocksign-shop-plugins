# BlockSign eSign for Node-RED

Installable Node-RED 4 nodes for PDF upload, signature or delivery invitations, status checks and evidence downloads. The module uses only Node.js built-ins and supports Node.js 18 or newer. Node-RED currently recommends Node.js 24.

## Install

Build and unpack `blocksign-esign-node-red.zip`, then run this in the Node-RED user directory (normally `~/.node-red`):

```bash
npm install /path/to/blocksign-node-red
```

Restart Node-RED. Import `examples/blocksign-flow.json`, open the **BlockSign** configuration node and store the API key there. Node-RED keeps password credentials outside exported flows. Do not put an API key in a Function or Change node.

The example is disabled and uses `/data/agreement.pdf`, `recipient@example.org` and a demo key. Adjust all three values before enabling it. An imported flow does not contain a credential.

## Nodes and message contract

| Node | Input | Result |
| --- | --- | --- |
| BlockSign PDF | Complete PDF Buffer in `msg.payload`; `msg.blocksign.idempotencyKey` and recipient | Uploads once and returns a resumable state |
| BlockSign invite | The same idempotency key | Prepares and sends EES/FES/QES or a delivery invitation |
| BlockSign status | The same idempotency key | Read-only status check |
| BlockSign evidence | The same key and optional `artifact: "audit"` | Confirmed PDF Buffer or JSON audit trail |

Example input:

```js
msg.blocksign = {
  idempotencyKey: "contract-2026-000123",
  email: "recipient@example.org",
  signer_firstname: "Alex",  // optional
  signer_lastname: "Kim",    // optional
  document_type: "signature", // signature or pod
  level: "aes", // aes/ees, fes or qes for either type
  page: 1,
  x: 50,
  y: 50,
  reference: "2026-000123"
};
```

Every output contains `msg.blocksign.status` and a diagnostic copy of `msg.blocksign.state`:

- `pending`: the context retains the state; schedule a status check with the same idempotency key.
- `completed`: the expected recipient was confirmed; evidence can be fetched.
- `closed`: the request was declined, canceled or expired.
- `blocked`: BlockSign explicitly rejected a write, for example because of a missing permission.
- `review_required`: a write may have reached BlockSign but its response was lost. The node does not repeat that write.

Use a stable key from the source record. The persistent Node-RED context is authoritative: message-supplied state is never trusted to select a BlockSign request. A reused key with a different PDF, recipient or signature level is rejected. One Node-RED runtime serializes calls for the same key. If multiple Node-RED instances share work, use one queue consumer or a source-system lock as well.

## Persistence and security

The nodes store only workflow state, hashes and BlockSign identifiers in Node-RED flow context. Configure a persistent context store for production and enter its name in the BlockSign configuration node. The default Node-RED context store is memory-only, so a restart otherwise loses duplicate-send protection.

The PDF input is limited to 10 MiB. JSON responses are limited to 1 MiB and PDF downloads to 16 MiB. The production API origin is fixed to `https://blocksign.io`, redirects are rejected, requests time out after 25 seconds, and API error bodies are not copied into logs.

`document_type: "pod"` creates a delivery-proof invitation at the selected level, without page or coordinates. Older `level: "pod"` jobs resume as proof of delivery with EES. The audit trail is available only for signatures. A PDF or audit artifact is returned only after a fresh BlockSign status check confirms completion for the expected recipient.

## Test and package

```bash
npm --prefix plugins/node-red test
npm --prefix plugins/node-red run pack:check
scripts/build-node-red.sh
```

Tests use a simulated BlockSign service and cause no email, signature, delivery or billing event. A live acceptance test with an authorized BlockSign account remains open.

---

# BlockSign eSign für Node-RED

Das installierbare Modul für Node-RED 4 stellt vier Nodes für PDF-Upload, Signatur- oder Zustelleinladung, Statusabfrage und Nachweisabruf bereit. Es benötigt Node.js ab Version 18; Node-RED empfiehlt aktuell Node.js 24.

Nach dem Entpacken im Node-RED-Benutzerverzeichnis installieren:

```bash
npm install /pfad/zu/blocksign-node-red
```

Danach Node-RED neu starten, `examples/blocksign-flow.json` importieren und den API-Key ausschließlich im **BlockSign**-Konfigurationsknoten hinterlegen. Credential-Werte werden von Node-RED getrennt gespeichert und nicht mit dem Flow exportiert.

Für produktive Abläufe einen persistenten Context Store konfigurieren und dessen Namen im BlockSign-Knoten eintragen. Der Standard-Store liegt nur im Speicher. Ohne persistenten Store geht der Schutz vor Doppelversand beim Neustart verloren. Nur dieser Context-State ist maßgeblich; ein per Nachricht mitgelieferter State darf keine BlockSign-Anfrage auswählen.

Der Beispiel-Flow ist deaktiviert. Dateipfad, Empfänger und stabilen Vorgangsschlüssel vor dem Aktivieren ersetzen. Bei `review_required` wurde die Antwort auf einen Schreibvorgang möglicherweise verloren; die Integration wiederholt ihn deshalb nicht automatisch. Der Live-Test mit einem freigeschalteten BlockSign-Konto ist offen.

## BlockSign Connect

From the extracted ZIP on the server run `npm run connect -- --config /private/profile/connection.json` with Node.js 24. Set `BLOCKSIGN_CONNECT_FILE_<id>` for the configuration node ID to that absolute path. Enable Connect in this node and leave its API key empty. Restart Node-RED. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
