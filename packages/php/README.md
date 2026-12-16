# blocksign/esign-core

BlockSign eSign for PHP 8.1+. Includes a PSR-4 API client, signature and delivery workflows, evidence handling and order gates. GPL-3.0-or-later.

To install a downloaded ZIP, place it in a dedicated local directory, e.g. `artifacts/`. Composer's artifact repository requires ext-zip.

```sh
composer config repositories.blocksign artifact "$PWD/artifacts"
composer require blocksign/esign-core:0.5.1
```

The GitHub repository also supports installation from source. Use `composer config repositories.blocksign vcs https://github.com/Maetti79/blocksign-shop-plugins` and `composer require blocksign/esign-core:dev-main`. Commit your lockfile. Once indexed on Packagist the VCS configuration is optional. The ZIP version is separate from repository tags.

```php
require 'vendor/autoload.php';
use BlockSign\ESign\Client;
use BlockSign\ESign\Gate;

$client = Client::withApiKey((string) getenv('BLOCKSIGN_API_KEY'));
$ready = Gate::allows('payment', [['timing' => 'before_payment', 'completed' => false]]);
// For an existing request associated with an authorized order:
// $status = $client->status($requestId);
```

The built-in HTTPS transport needs ext-curl. Alternatively inject a closure with `new Client($request)`. It receives method, path, content type and body, returns a decoded array or PDF bytes and throws RuntimeException with the HTTP status code on failure.

Use `signer_firstname` and `signer_lastname` for optional names in the signer array or workflow state. Page numbers start at 1 and X/Y are non-negative PDF points from the page’s top left. Set `document_type` to `signature` or `pod`. For either type use `signature_level` with `ees` (mapped to `aes`), `fes` or `qes`. For delivery, `upload($pdf, true)` and `inviteDelivery($documentId, $email, $signer, 'qes')` omit the signature position. Pass the original PDF bytes, up to 10 MiB. The workspace handles billing.

For an approved document, call `upload($pdf)`, then `prepare($documentId, ['signer_email' => $email], SignatureSettings::DEFAULTS)` and `send($requestId)`. These operations can trigger email and charges. Save each ID and mark the send attempt durably before calling send. If the result is uncertain, check status before any retry. Verify request, document, completion and expected signer before retrieving `signedPdf` and `auditTrail`. Keep credentials and evidence private. [API](https://blocksign.io/api/docs)

## BlockSign Connect

Use `Client::withConnect(new Connect($integration, $absolutePath))` for renewable access. [Setup and local CLI packages](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md)
