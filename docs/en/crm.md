# CRM integrations

[Documentation index](../README.md) · [Deutsch](../de/crm.md) · [Repository overview](../../README.md)

## CRM integrations

| Feature | onOffice enterprise | assfinet Cloud | Propstack | Pipedrive | HubSpot | Salesforce | AMEISE via Qonekto |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ZIP package | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Tested CI ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Start from a CRM record | Yes · onOffice Marketplace service | Yes · separate web app with assfinet sign-in | Yes · separate web app with team access | Yes · team web app or optional deal link action | Yes · team web app with deal ID | Yes · team web app with Opportunity ID | Yes · team web app with record search |
| Select PDFs from existing CRM records | Yes · contact or property | Yes · customer, policy or claim file | Yes · contact, property or project | Yes · uploaded PDFs on a deal | Yes · PDFs attached to notes on a deal | Yes · Salesforce Files linked to an Opportunity | Yes · customer archive or policy |
| Simple, advanced and qualified electronic signatures | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Set the PDF page and X/Y signature position | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Electronic proof of delivery | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Refresh an individual request's status | Yes · manually | Yes · manually | Yes · manually | Yes · manually | Yes · manually | Yes · manually | Yes · manually |
| Download the confirmed PDF | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Download a signature audit trail as JSON | Yes | Yes | Yes | Yes | Yes | Yes · retained in BlockSign | Yes |
| Prevent a repeated invitation after an ambiguous send response | Yes | Yes | Yes | Yes | Yes · content-bound | Yes · content-bound | Yes |
| Save the confirmed PDF to the CRM record | Yes · activity with PDF attachment in the broker's log | Yes · configurable write-back | Yes · private file on the record | Yes · file on the same deal | Yes · private file attached to a note on the same deal | Yes · new Salesforce File on the same Opportunity | Yes · internal document with optional policy link |
| Verify an unconfirmed filing | Yes · manually in the broker's log | Yes · check the record from the app | Yes · verify the file content from the app | Yes · verify the file content from the app | Yes · note/deal association, file name and content hash | Yes · Opportunity link, unique title and content hash | Yes · visibility, association and file content |
| Automated package and functional tests | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs | Passed · simulated APIs |
| End-to-end acceptance with authorized accounts | Open | Open | Open | Open | Open | Open | Open |
| Marketplace publication | Open | N/A · self-hosted web app | N/A · self-hosted web app | Self-hosted web app | N/A · self-hosted service-key integration | N/A · self-hosted External Client App | Self-hosted web app |

The onOffice integration starts from a contact or property and can file the confirmed PDF in the broker's log. [Set up onOffice](../../plugins/onoffice/README.md)

The assfinet app works with customer, policy and claim files in assfinet Cloud. Staff sign in with their assfinet accounts and can save the confirmed PDF to the same file. [Set up assfinet](../../plugins/assfinet/README.md)

The Propstack app processes PDFs attached to contacts, properties and projects. Confirmed PDFs can be saved as private files on the same record. [Set up Propstack](../../plugins/propstack/README.md)

Pipedrive sends PDFs from deals and files the confirmed version on the same deal. Staff can open a deal by ID or through an optional link action. [Set up Pipedrive](../../plugins/pipedrive/README.md)

HubSpot reads PDFs attached to notes on a deal and files the confirmed version as a private file attached to a new note on the same deal. A Service Key provides scoped account-level access. [Set up HubSpot](../../plugins/hubspot/README.md)

Salesforce reads the latest PDFs linked to an Opportunity and files the confirmed version as a new Salesforce File on that same record. A dedicated External Client App Run As user controls record visibility and file permissions. [Set up Salesforce](../../plugins/salesforce/README.md)

Search AMEISE customers and policies via Qonekto, review the original PDF and request a signature or proof of delivery. Staff can file the confirmed PDF as an internal document in the same record. [Set up AMEISE via Qonekto](../../plugins/qonekto/README.md)
