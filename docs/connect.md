# BlockSign Connect

[Deutsch](de/connect.md)

Use one service account, private configuration directory and connection per installation and organization. The login page is https://blocksign.io/connect. Approve only a code shown on a server you control. Sign in, choose the organization and confirm access in your browser. The service never needs your BlockSign password or card data. Keep existing API keys while evaluating Connect. A configured key takes precedence. Disconnecting an installation does not cancel the company's billing agreement.

## From the source PDF to a confirmation

1. Select the original PDF in the shop, CRM, ERP or document store. A generated invoice or a workflow’s binary PDF also works. The integration uploads a copy from this source. An existing BlockSign ID is for resuming a request.
2. Connect the workspace using BlockSign Connect or an API key. The OpenAI MCP client uses its own OAuth login. PrestaShop Checkout uses the parent module’s connection.
3. Enter the recipient’s email. First and last name are optional, up to 100 characters each. Select Signature (`signature`) or Proof of Delivery (`pod`). Both support EES (`aes`), FES (`fes`) and QES (`qes`). Only signatures use a page (starting at 1) and X/Y coordinates in PDF points from the top left of that page.
4. Save the document and request IDs. After an uncertain send, check the existing request or review it in BlockSign before starting another. An invitation alone does not confirm signing or delivery.

BlockSign checks the recipient’s enrollment before signing or acknowledging receipt. If the level requires enrollment, BlockSign reuses a valid enrollment or guides the recipient through it once and resumes the same request. The integration does not send another invitation. Legacy `level=pod` settings represent PoD with EES. To use FES or QES for delivery, first ensure the eSign server supports the selected level for PoD.

BlockSign bills the selected workspace for direct integrations, API and MCP activity, including this repository’s self-hosted Shopify package. Only a verified Shopify App Store request can use Shopify App Pricing. One completed signature or confirmed delivery (PoD) counts as one `signature` unit. For App Store activity, report that unit exclusively as a Shopify `digital-signatur` event with quantity 1. Upload, invitation and opening alone do not count. A delivery receipt remains a delivery receipt throughout status checks and downloads. A failed Shopify event must stay on the Shopify channel. The shop’s checkout payment is separate.

## Server applications · Node.js 24

Unpack the complete archive. Run `npm run connect` in its top directory. For Nextcloud first run `npm run dependencies`. Use a private deployment directory and the same OS user for setup and runtime. Set `BLOCKSIGN_CONNECT_FILE` to an absolute path outside the web root for a second installation. The default path is `~/.config/blocksign/<integration>/connection.json`. Set existing service environment variables before setup. Follow the platform README for any provider-specific steps. The wizard asks for missing settings and writes a private adjacent file with suffix `.app.json`. Review the proxy configuration and check `signatureReady=true` before using `npm start`. Look for `provider=verified` where a provider check is available. If the result is `settings only`, follow the platform’s manual verification steps.

## PHP shops · PHP 8.1+ with cURL

In the installed module directory use `php blocksign.php connect --config /private/shop/connection.json`. Set `BLOCKSIGN_CONNECT_FILE` to the same absolute path for the web process and every worker. Use a dedicated directory with mode 0700 owned by that account. For WooCommerce and PrestaShop you can set the path first and use **Mit BlockSign verbinden** in administration. A saved API key takes priority. PrestaShop Checkout inherits the main module's credentials.

## Guided setup

Run `npm run connect` or `php blocksign.php connect`. The previous commands `npm run setup` and `php blocksign.php setup` run the same wizard. With the standalone CLI use `blocksign connect --integration ID --config /private/profile/connection.json`. The existing server key takes precedence. An existing profile is checked before requesting any missing provider settings. For Lexware Office the masked `LEXWARE_OFFICE_API_KEY` belongs to Lexware.

1. Scan the locally generated QR or open https://blocksign.io/connect and enter the short code (4–24 characters). When eSign supplies a matching `verification_uri_complete`, the QR includes the public code in the URL fragment. If the encoded code exceeds 32 characters or the link is missing or invalid, enter the displayed code manually. Use `--no-qr` for text only. In Node ZIPs pass flags after `--`.
2. Sign in or register in the browser. Choose or create the workspace. Compare the code, integration and requested permissions before confirming. Reject a mismatch. Keep the terminal private. Never save or share a QR, code or terminal recording.
3. For a matching link continue any necessary billing in the same browser. Only the payment provider collects card details. On older servers, when resuming or using `billing`, the CLI checks the fixed billing page before offering a separate link. If unavailable, it reports `billing_page_unavailable`. Contact the workspace owner if required.

Interactive setup checks the connection status at most once every five seconds, respecting longer server delays, for up to five minutes during billing. Press Ctrl+C to stop or use `--no-wait` to check later. Rerun `connect` with the same profile to resume. JSON and non-interactive checks never wait for a billing change. A successful browser redirect does not establish readiness. Check the actual grant, the organization, billing and the provider result.

## Operations

Run `npm run blocksign -- status` or `php blocksign.php status` with the same configuration. The commands `test` and `doctor` check BlockSign without uploading, inviting or charging. In a server ZIP, setup, test and doctor also run the available read-only provider check. A provider result of "settings only" requires separate confirmation on the platform. "signatureReady" refers to BlockSign alone. Confirm the organization, billing and granted scopes first. A missing `signatures:write` permission blocks signature preparation. Proof of delivery can use a narrower grant. Never bypass missing rights by switching credentials automatically.

For a new deployment use one connection file per organization and separate databases, queues and archive paths. Finish open requests before changing credentials. Never commit the private files or use them from two tenants. Use `logout --yes` for revocation. After an interrupted rotation, verify the old installation in BlockSign and revoke it before reconnecting. Remove an abandoned lock only after confirming that all workers have stopped. Never remove the storage encryption key of an existing database.

## Local SDK and CLI packages

The CI artifact `blocksign-esign-sdks` contains the two npm tarballs and the two Composer ZIPs. Registry publication is separate. Use the same runtime for setup and execution. PHP and Node profiles use distinct file formats.

```sh
npm install --ignore-scripts ./blocksign-esign-core-0.5.1.tgz ./blocksign-cli-0.3.1.tgz
node_modules/.bin/blocksign connect --integration qonekto --config /private/qonekto/connection.json
```

Copy only the two Composer ZIPs to a local `artifacts` directory. Enable PHP cURL and ZIP.

```sh
composer config repositories.blocksign artifact "$PWD/artifacts"
composer require blocksign/esign-core:0.5.1 blocksign/cli:0.3.1
vendor/bin/blocksign connect --integration woocommerce --config /private/shop/connection.json
```

For scripts use `--non-interactive --json`. Exit 0 means the check succeeded, 2 indicates outstanding requirements and 1 means an error. Use `--help` for commands. The billing command requires an existing connection, checks permissions and verifies the public entry point before printing a link. `update` points to the release list. Replacing a plugin requires a separate deployment. The standalone SDK command cannot verify a third-party platform without the packaged app.

Odoo offers a validated link in company settings when available. See the individual guides for the automation packages and the existing OpenAI MCP OAuth flow. Use a separate worker environment for each shop organization. Never share a PHP connection across unrelated stores.

JTL-Wawi and Propstack can check an approved test record using `JTL_WAWI_TEST_ORDER_ID` or `PROPSTACK_TEST_CONTACT_ID`. Without one they only validate settings. onOffice and assfinet need a native launch or user authorization. Shopify validates the configured store through a read-only query.

For the standalone npm and Composer CLIs, place the matching blocksign-versions.json beside the trusted archives and run `blocksign update --from DIR --json` using the local project binary. Compare the installed and available CLI and SDK versions. Checksums check the contents, so obtain the entire artifact from a trusted CI run. To apply an eligible update from a local project explicitly add `--apply --yes`. Composer needs the same configured artifact directory. ZIP plugins use their native deployment process. Both SDKs keep a private .organization file after logout. Use a fresh profile and storage for a new organization.

## Remote setup and consent

Over SSH use an interactive terminal. In Docker mount a private persistent directory and use the same user, environment and `BLOCKSIGN_CONNECT_FILE` in setup and runtime. For example, with a Compose service called `worker` run `docker compose exec worker npm run connect` or `docker compose exec worker php blocksign.php connect` in the package directory. Only the public BlockSign URL and a short code are needed on the second device. Never copy a token or payment details into the command. Use `--no-qr` for plain text and `--no-wait` to resume later. For a narrow terminal the link and manual code remain available. In an automated job use `--non-interactive --json`. It shows no code, QR or prompt. A terminal is required for both standard input and standard error.

The same setup command works for the n8n and Node-RED ZIPs. Follow the platform instructions for their credential adapters. In Magento the server environment takes precedence over the stored shop key and Connect.

A missing permission requires fresh consent after outstanding operations are resolved. Existing authorizations do not gain rights automatically. For `contact_workspace_admin` or `blocked` ask the organization administrator to review access. For `past_due` review the existing subscription. Do not start a second subscription. A new customer confirms any subscription and usage charges in the browser. At the end of the wait, run setup again with the same profile.
