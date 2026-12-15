# SDKs and development

[Documentation index](../README.md) · [Deutsch](../de/development.md) · [Repository overview](../../README.md)

## Developer packages

Install the [Node.js and TypeScript package](../../packages/typescript/README.md) or [PHP Composer library](../../packages/php/README.md) from the `blocksign-esign-sdks` artifact in [Check packages](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml). Build locally with `npm --prefix packages/typescript ci` and `bash scripts/build-sdk.sh`.

## Development

The [PHP core](../../packages/php) contains the BlockSign REST client and shop release rules. The [TypeScript package](../../packages/typescript) contains the same release rules and the BlockSign client for Shopify, onOffice, assfinet, Propstack, Pipedrive, Qonekto, JTL-Wawi, Lexware Office, ERPNext, Business Central, Personio, easyVerein, epilot and Nextcloud. The integrations also share status handling and request storage. [BlockSign API documentation](https://blocksign.io/api/docs)

- PHP 8.1 or later with `php tests/gate.php`
- Node.js 24 with `npm --prefix packages/typescript ci` and `npm --prefix packages/typescript test`
- [Shared contract tests](../../tests/gate.json)

License [GPL-3.0-or-later](../../LICENSE).
