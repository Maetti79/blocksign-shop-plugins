<?php
declare(strict_types=1);

namespace BlockSign\ESign;

require getcwd() . '/vendor/autoload.php';

function ensure(bool $condition): void
{
    if (!$condition) {
        throw new \RuntimeException('SDK check failed');
    }
}

// Intercept the PHP transport in its own namespace. No network connection.
function curl_init(string $url): object
{
    ensure(str_starts_with($url, 'https://blocksign.io/api/'));
    return (object) ['url' => $url, 'status' => 200];
}

function curl_setopt_array(object $handle, array $options): bool
{
    ensure($options[CURLOPT_FOLLOWLOCATION] === false);
    ensure(in_array('Authorization: Bearer synthetic', $options[CURLOPT_HTTPHEADER], true));
    $handle->options = $options;
    return true;
}

function curl_exec(object $handle): bool
{
    $options = $handle->options;
    if (str_ends_with($handle->url, '/documents')) {
        ensure(str_contains($options[CURLOPT_POSTFIELDS], '%PDF-'));
        $body = json_encode(['document_id' => ID]);
    } elseif (str_ends_with($handle->url, '/' . ID . '/document')) {
        ensure(!isset($options[CURLOPT_POSTFIELDS]));
        $body = PDF;
    } else {
        $handle->status = 403;
        $body = 'private response';
    }
    return $options[CURLOPT_WRITEFUNCTION]($handle, $body) === strlen($body);
}

function curl_getinfo(object $handle, int $option): int
{
    ensure($option === CURLINFO_RESPONSE_CODE);
    return $handle->status;
}

const ID = '11111111-1111-4111-8111-111111111111';
const PDF = "%PDF-1.4\n%%EOF";
ensure(!Gate::allows('payment', [['timing' => 'before_payment', 'completed' => false]]));
$client = Client::withApiKey('synthetic');
ensure($client->upload(PDF) === ID);
ensure($client->signedPdf(ID) === PDF);
try {
    $client->status(ID);
    throw new \LogicException('Expected HTTP rejection');
} catch (\RuntimeException $error) {
    ensure($error->getCode() === 403 && !str_contains($error->getMessage(), 'private'));
}
echo "PASS installed Composer package, autoload, upload, download and HTTP errors\n";
