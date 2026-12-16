<?php

declare(strict_types=1);

namespace BlockSign\ESign;

use Closure;
use RuntimeException;

final class Client
{
    public const MAX_SIGNED_PDF_BYTES = 16 * 1024 * 1024;
    public function __construct(private Closure $request)
    {
    }

    public static function withConnect(Connect $connect): self
    {
        return new self(static function (string $method, string $path, string $type, string $body) use ($connect) {
            $client = self::withApiKey($connect->credential($method, $path));
            return ($client->request)($method, $path, $type, $body);
        });
    }

    public static function withApiKey(string $apiKey): self
    {
        if ($apiKey === '' || preg_match('/[\x00-\x20\x7f]/', $apiKey)) {
            throw new \InvalidArgumentException('A BlockSign API key is required.');
        }
        if (!extension_loaded('curl')) {
            throw new RuntimeException('Client::withApiKey requires ext-curl.');
        }

        return new self(static function (string $method, string $path, string $type, string $body) use ($apiKey) {
            $pdf = $type === 'application/pdf';
            $limit = $pdf ? self::MAX_SIGNED_PDF_BYTES : 1024 * 1024;
            $data = '';
            $handle = curl_init('https://blocksign.io' . $path);
            if ($handle === false) {
                throw new RuntimeException('Cannot initialize BlockSign transport.');
            }
            $options = [
                CURLOPT_CONNECTTIMEOUT => 10,
                CURLOPT_TIMEOUT => 25,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_HTTPHEADER => [
                    'Authorization: Bearer ' . $apiKey,
                    'Content-Type: ' . $type,
                    'Accept: ' . ($pdf ? 'application/pdf' : 'application/json'),
                ],
                CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$data, $limit): int {
                    if (strlen($data) + strlen($chunk) > $limit) {
                        return 0;
                    }
                    $data .= $chunk;
                    return strlen($chunk);
                },
            ];
            if ($method === 'POST') {
                $options[CURLOPT_POSTFIELDS] = $body;
            }
            if (!curl_setopt_array($handle, $options) || curl_exec($handle) === false) {
                throw new RuntimeException('BlockSign transport failed or response too large.');
            }
            $status = curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
            if ($status < 200 || $status >= 300) {
                throw new RuntimeException('BlockSign API request failed.', $status);
            }
            if ($pdf) {
                return $data;
            }
            $json = json_decode($data, true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($json)) {
                throw new RuntimeException('Invalid BlockSign JSON response.');
            }
            return $json;
        });
    }

    public static function validatePdf(string $pdf): void
    {
        if (strlen($pdf) > 10 * 1024 * 1024 || !str_starts_with($pdf, '%PDF-')
            || !preg_match('/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*\z/', substr($pdf, -1024))) {
            throw new \InvalidArgumentException('A complete PDF up to 10 MiB is required.');
        }
    }

    public function upload(string $pdf, bool $deliveryProof = false): string
    {
        self::validatePdf($pdf);
        $boundary = bin2hex(random_bytes(24));
        $body = "--$boundary\r\n"
            . "Content-Disposition: form-data; name=\"file\"; filename=\"agreement.pdf\"\r\n"
            . "Content-Type: application/pdf\r\n\r\n"
            . $pdf . "\r\n--$boundary--\r\n";

        $path = $deliveryProof ? '/api/upload-document' : '/api/v1/documents';
        $result = ($this->request)('POST', $path, "multipart/form-data; boundary=$boundary", $body);

        return self::uuid($result[$deliveryProof ? 'uuid' : 'document_id'] ?? '');
    }

    public function prepare(string $document, array $signer, array $placement): string
    {
        $position = SignatureSettings::validate($placement);
        if (SignatureSettings::isDelivery($position)) {
            throw new \InvalidArgumentException('Use inviteDelivery for proof of delivery.');
        }
        unset($position['document_type']); // API v1 defaults to a signature request.
        $body = ['document_id' => self::uuid($document)] + SignatureSettings::recipient($signer) + $position
            + array_intersect_key($placement + $signer, array_flip(['width', 'height', 'legal_regime']));
        $result = ($this->request)('POST', '/api/v1/signature-requests', 'application/json', json_encode($body, JSON_THROW_ON_ERROR));

        return self::uuid($result['request_id'] ?? '');
    }

    public function send(string $request): array
    {
        return ($this->request)('POST', self::path($request) . '/send', 'application/json', '');
    }

    public function status(string $request): array
    {
        return ($this->request)('GET', self::path($request), 'application/json', '');
    }

    public function documentStatus(string $document): array
    {
        return ($this->request)('GET', '/api/v1/documents/' . self::uuid($document), 'application/json', '');
    }

    public function inviteDelivery(string $document, string $recipient, array $names = [], string $level = 'aes'): void
    {
        $spec = SignatureSettings::validate(['document_type' => 'pod', 'signature_level' => $level]);
        $signer = SignatureSettings::recipient(['signer_email' => $recipient] + $names);
        $body = json_encode(array_filter([
            'uuid' => self::uuid($document), 'email' => $recipient, 'type' => 'pod', 'signature_level' => $spec['signature_level'],
            'firstname' => $signer['signer_firstname'] ?? null, 'lastname' => $signer['signer_lastname'] ?? null,
        ], static fn ($value) => $value !== null), JSON_THROW_ON_ERROR);
        $result = ($this->request)('POST', '/api/invite-for-sign', 'application/json', $body);
        if (($result['uuid'] ?? null) !== $document || strcasecmp($result['email'] ?? '', $recipient) !== 0
            || ($result['success'] ?? null) !== 'invitation email sent') {
            throw new RuntimeException('BlockSign did not confirm the expected delivery invitation.');
        }
    }

    public function deliveryAccepted(string $document, string $recipient): bool
    {
        $query = http_build_query(['uuid' => self::uuid($document), 'email' => $recipient], '', '&', PHP_QUERY_RFC3986);
        try {
            $result = ($this->request)('GET', '/api/documents/signed_status?' . $query, 'application/json', '');
        } catch (RuntimeException $error) {
            if ($error->getCode() === 404) {
                return false;
            }
            throw $error;
        }
        return ($result['success'] ?? null) === 'Document is signed';
    }

    public function deliveryPdf(string $document): string
    {
        return $this->pdf('/api/download-document?uuid=' . self::uuid($document));
    }

    public function auditTrail(string $request): array
    {
        $audit = ($this->request)('GET', self::path($request) . '/audit-trail', 'application/json', '');
        if (($audit['request_id'] ?? null) !== $request || !is_array($audit['signatures'] ?? null)) {
            throw new RuntimeException('BlockSign audit trail does not match the signature request.');
        }
        return $audit;
    }

    public function signedPdf(string $request): string
    {
        return $this->pdf(self::path($request) . '/document');
    }

    private function pdf(string $path): string
    {
        $pdf = ($this->request)('GET', $path, 'application/pdf', '');
        if (!is_string($pdf) || strlen($pdf) > self::MAX_SIGNED_PDF_BYTES || !str_starts_with($pdf, '%PDF-')
            || !preg_match('/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/D', substr($pdf, -1024))) {
            throw new RuntimeException('BlockSign did not return a complete signed PDF.');
        }
        return $pdf;
    }

    private static function path(string $request): string
    {
        return '/api/v1/signature-requests/' . self::uuid($request);
    }

    private static function uuid(string $value): string
    {
        if (!preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iD', $value)) {
            throw new RuntimeException('Invalid BlockSign identifier.');
        }

        return $value;
    }
}
