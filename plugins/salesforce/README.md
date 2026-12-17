# BlockSign eSign for Salesforce · 0.1.0

Self-hosted Node.js integration for sending PDFs from **Salesforce Opportunity Files** through BlockSign and filing the confirmed PDF back on the same Opportunity.

## Workflow

1. Open `/salesforce?record=<Opportunity-ID>` behind your authenticated team proxy.
2. Select a current PDF linked to the Opportunity and download the preview.
3. Confirm recipient, document type (signature or proof of delivery), level (EES, FES or QES) and, for signatures, the PDF position.
4. Refresh the individual request until it is complete.
5. Download the confirmed PDF or signature audit trail and file the confirmed PDF on the same Opportunity.

The app validates the Opportunity, `ContentDocumentLink`, latest `ContentVersion`, revision, size and PDF bytes before sending. A content-bound invitation key prevents two browser pages from creating duplicate invitations. Filing uses a new `ContentVersion` with `FirstPublishLocationId`, verifies the Opportunity link, downloads the stored file again and compares its SHA-256 hash. A lost upload response is reconciled by the unique BlockSign title and file content without uploading a second file.

## Salesforce setup

Create an **External Client App** (preferred for new Salesforce setups) with OAuth client credentials enabled. Select a dedicated **Run As** integration user. Give that user only the required object and field permissions:

- API Enabled;
- read access to Opportunities and their `Id` and `Name` fields;
- read access to `ContentDocumentLink` and `ContentVersion`;
- create access to `ContentVersion`, including `Title`, `PathOnClient`, `VersionData` and `FirstPublishLocationId`.

Do not grant delete, email or broad administrative permissions. Record sharing for the Run As user determines which Opportunities and Files the service can read and modify. Salesforce actions are attributed to that integration user.

Use the org's My Domain URL, for example `https://example.my.salesforce.com`. The app accepts only HTTPS Salesforce domains, rejects redirects for authenticated requests, uses the current `/services/data/latest` REST resources and never sends the bearer token outside Salesforce domains.

Official references:

- [External/Connected Apps and OAuth](https://developer.salesforce.com/docs/platform/api-rest/guide/intro-oauth-and-connected-apps.html)
- [Client credentials and integration users](https://developer.salesforce.com/blogs/2024/02/invoke-rest-apis-with-the-salesforce-integration-user-and-oauth-client-credentials)
- [SOQL Query REST resource](https://developer.salesforce.com/docs/platform/api-rest/guide/resources-query)
- [ContentVersion](https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-contentversion.html)
- [ContentDocumentLink](https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-contentdocumentlink.html)

## Install

Requires Node.js 24 or newer. Unpack the tested CI ZIP on a private host, copy `.env.example` to the service configuration and replace every example value. Keep the storage key, proxy secret, Salesforce client secret and BlockSign credential in a secret store.

```bash
npm run connect
npm start
```

`npm run connect` can create the private BlockSign connection instead of a static `BLOCKSIGN_ESIGN_API_KEY`. Put an authenticating reverse proxy in front of the service and set these headers only after successful team login:

```text
X-BlockSign-Operator: stable-user-id
X-BlockSign-Proxy-Key: value-of-SALESFORCE_PROXY_SECRET
```

The public URL must exactly match `SALESFORCE_PUBLIC_URL`. Never expose the Node service or these headers directly to browsers.

## Limits and side effects

- This version intentionally supports Opportunities, not arbitrary sObjects. That keeps record assignment and permissions explicit.
- Up to 100 linked files are inspected; only PDFs up to 10 MiB can be sent. Confirmed PDFs up to 16 MiB can be filed.
- Salesforce REST/API, daily Content publication and file storage limits apply. The app performs reads for listing, revision checks and hash verification and creates one Salesforce File only when the operator chooses filing.
- BlockSign sends the invitation; Salesforce email functionality is not used.
- The audit trail remains available from BlockSign and is not represented as a separate Salesforce file.
- Tests use synthetic records and simulated Salesforce and BlockSign services. Live acceptance with an authorized Salesforce org remains open.

## Test and build

```bash
packages/typescript/node_modules/.bin/tsc -p plugins/salesforce/tsconfig.json
node --test tests/salesforce.mjs
scripts/build-record-app.sh salesforce
unzip -t build/blocksign-esign-salesforce.zip
```

The ZIP contains no credentials, database or connection file. License: GPL-3.0-or-later.
