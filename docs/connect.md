# BlockSign Connect

Use one service account, private configuration directory and connection per installation and organization. The login page is https://blocksign.io/connect. Approve only a code shown on a server you control. Sign in, choose the organization and confirm access in your browser. The service never needs your BlockSign password or card data. Keep existing API keys while evaluating Connect. A configured key takes precedence. Disconnecting an installation does not cancel the company's billing agreement.

## Server applications · Node.js 24

Unpack the complete archive. Run `npm run setup` in its top directory. For Nextcloud first run `npm run dependencies`. Use a private deployment directory and the same OS user for setup and runtime. Set `BLOCKSIGN_CONNECT_FILE` to an absolute path outside the web root for a second installation. The default path is `~/.config/blocksign/<integration>/connection.json`. Set existing service environment variables before setup. Follow the platform README for any provider-specific steps. The wizard asks for missing settings and writes a private adjacent file with suffix `.app.json`. Review the proxy configuration before starting the app with `npm start`.

## PHP shops · PHP 8.1+ with cURL

In the installed module directory use `php blocksign.php setup --config /private/shop/connection.json`. Set `BLOCKSIGN_CONNECT_FILE` to the same absolute path for the web process and every worker. Use a dedicated directory with mode 0700 owned by that account. For WooCommerce and PrestaShop you can set the path first and use **Mit BlockSign verbinden** in administration. A saved API key takes priority. PrestaShop Checkout inherits the main module's credentials.

## Operations

Run `npm run blocksign -- status` or `php blocksign.php status` with the same configuration. The commands `test` and `doctor` check BlockSign without uploading, inviting or charging. In a server ZIP, setup, test and doctor also run the available read-only provider check. A provider result of "settings only" requires separate confirmation on the platform. "signatureReady" refers to BlockSign alone. Confirm the organization, billing and granted scopes first. A missing `signatures:write` permission blocks signature preparation. Proof of delivery can use a narrower grant. Never bypass missing rights by switching credentials automatically.

For a new deployment use one connection file per organization and separate databases, queues and archive paths. Finish open requests before changing credentials. Never commit the private files or use them from two tenants. Use `logout --yes` for revocation. After an interrupted rotation, verify the old installation in BlockSign and revoke it before reconnecting. Remove an abandoned lock only after confirming that all workers have stopped. Never remove the storage encryption key of an existing database.

## Local SDK and CLI packages

The CI artifact `blocksign-esign-sdks` contains the two npm tarballs and the two Composer ZIPs. Registry publication is separate. Use the same runtime for setup and execution. PHP and Node profiles use distinct file formats.

```sh
npm install --ignore-scripts ./blocksign-esign-core-0.3.0.tgz ./blocksign-cli-0.1.0.tgz
node_modules/.bin/blocksign setup --integration qonekto --config /private/qonekto/connection.json
```

Copy only the two Composer ZIPs to a local `artifacts` directory. Enable PHP cURL and ZIP.

```sh
composer config repositories.blocksign artifact "$PWD/artifacts"
composer require blocksign/esign-core:0.3.0 blocksign/cli:0.1.0
vendor/bin/blocksign setup --integration woocommerce --config /private/shop/connection.json
```

For scripts use `--non-interactive --json`. Exit 0 means the check succeeded, 2 indicates outstanding requirements and 1 means an error. Use `--help` for commands. `billing` prints the approved URL except for Shopify. `update` points to the release list. Replacing a plugin requires a separate deployment. The standalone SDK command cannot verify a third-party platform without the packaged app.

See the individual guides for Odoo company settings, the automation packages and the existing OpenAI MCP OAuth flow. Use a separate worker environment for each shop organization. Never share a PHP connection across unrelated stores.

JTL-Wawi and Propstack can check an approved test record using `JTL_WAWI_TEST_ORDER_ID` or `PROPSTACK_TEST_CONTACT_ID`. Without one they only validate settings. onOffice and assfinet need a native launch or user authorization. Shopify validates the configured store through a read-only query.

For the standalone npm and Composer CLIs, place the matching blocksign-versions.json beside the trusted archives and run `blocksign update --from DIR --json` using the local project binary. Compare the installed and available CLI and SDK versions. Checksums check the contents, so obtain the entire artifact from a trusted CI run. To apply an eligible update from a local project explicitly add `--apply --yes`. Composer needs the same configured artifact directory. ZIP plugins use their native deployment process. Both SDKs keep a private .organization file after logout. Use a fresh profile and storage for a new organization.
