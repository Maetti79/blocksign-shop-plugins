<?php

declare(strict_types=1);

namespace BlockSign\ESign;

use InvalidArgumentException;

final class SignatureSettings
{
    public const DELIVERY_PROOF = 'pod';
    public const DEFAULTS = ['signature_level' => 'aes', 'page' => 1, 'x' => 50, 'y' => 50];

    /** Only recipient data can cross from an order into an invitation. */
    public static function recipient(array $input): array
    {
        $email = $input['signer_email'] ?? '';
        if (!is_string($email) || strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException('Invalid BlockSign recipient.');
        }
        $recipient = ['signer_email' => $email];
        foreach (['signer_firstname', 'signer_lastname'] as $key) {
            $name = $input[$key] ?? '';
            if (!is_string($name) || !preg_match('/\A[^\x00-\x1f\x7f]*\z/u', $name)
                || !preg_match('/\A.{0,100}\z/u', trim($name))) {
                throw new InvalidArgumentException('Invalid BlockSign recipient name.');
            }
            if (trim($name) !== '') {
                $recipient[$key] = trim($name);
            }
        }
        return $recipient;
    }

    /** Legacy snapshots encoded the type as a fourth level. */
    public static function isDelivery(array $input): bool
    {
        return self::typeAndLevel($input)['document_type'] === self::DELIVERY_PROOF;
    }

    private static function typeAndLevel(array $input): array
    {
        $raw = $input['signature_level'] ?? 'aes';
        $level = is_string($raw) ? strtolower($raw) : '';
        $rawType = $input['document_type'] ?? ($level === 'pod' ? 'pod' : 'signature');
        $type = is_string($rawType) ? strtolower($rawType) : '';
        if ($level === 'ees' || ($level === 'pod' && $type === 'pod')) {
            $level = 'aes';
        }
        if (!in_array($type, ['signature', 'pod'], true) || !in_array($level, ['aes', 'fes', 'qes'], true)) {
            throw new InvalidArgumentException('Choose a document type and an EES, FES or QES level.');
        }
        return ['document_type' => $type, 'signature_level' => $level];
    }

    public static function validate(array $input): array
    {
        $spec = self::typeAndLevel($input);
        if ($spec['document_type'] === self::DELIVERY_PROOF) {
            // Editors can switch back to signature. These defaults never go on a delivery invitation.
            return $spec + self::DEFAULTS;
        }
        $page = filter_var($input['page'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $x = filter_var($input['x'] ?? null, FILTER_VALIDATE_FLOAT);
        $y = filter_var($input['y'] ?? null, FILTER_VALIDATE_FLOAT);
        if ($page === false
            || $x === false || $y === false || !is_finite($x) || !is_finite($y) || $x < 0 || $y < 0) {
            throw new InvalidArgumentException('Choose a signature level, a page starting at 1 and non-negative X/Y coordinates.');
        }
        return $spec + ['page' => $page, 'x' => $x, 'y' => $y];
    }
}
