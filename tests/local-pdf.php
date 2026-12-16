<?php

declare(strict_types=1);

use BlockSign\ESign\Client;
use BlockSign\ESign\RequiredSignatures;
use BlockSign\ESign\SignatureSettings;
use BlockSign\ESign\SignatureWorkflow;

foreach (['Client', 'SignatureSettings', 'SignatureWorkflow', 'RequiredSignatures'] as $class) {
    require __DIR__ . '/../packages/php/src/' . $class . '.php';
}

function ensure(bool $ok): void
{
    if (!$ok) {
        throw new RuntimeException('Unexpected local PDF workflow result.');
    }
}

$email = 'buyer@example.org';
$pdf = "%PDF-1.6\nLocal agreement\n%%EOF\n";
$id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
$request = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
$extra = ['billing_channel' => 'shopify_app_pricing', 'document_id' => 'wrong', 'signer_email' => 'other@example.org'];
foreach (['EES' => 'aes', 'FES' => 'fes', 'QES' => 'qes', 'PoD' => 'pod'] as $level => $api) {
    $position = ['signature_level' => $level, 'x' => 0, 'y' => 55.25, 'page' => 2];
    $uploads = $invitations = 0;
    $order = [
        'signer_email' => $email, 'signer_firstname' => ' Jörg ', 'signer_lastname' => 'Ng',
        'documents' => [[
            'phase' => 'upload', 'file' => 'local.pdf', 'completed' => false, 'signer_email' => 'wrong@example.org',
            'agreement_hash' => hash('sha256', $pdf), 'placement' => $position + $extra,
        ]],
    ] + $extra;
    $client = new Client(static function ($method, $path, $type, $body) use (
        $api, $pdf, $id, $request, $email, &$uploads, &$invitations
    ): array {
        if ($path === ($api === 'pod' ? '/api/upload-document' : '/api/v1/documents')) {
            ensure($method === 'POST' && str_starts_with($type, 'multipart/form-data') && str_contains($body, $pdf));
            $uploads++;
            return $api === 'pod' ? ['uuid' => $id] : ['document_id' => $id];
        }
        if ($api === 'pod') {
            if ($method === 'GET') {
                ensure(str_starts_with($path, '/api/documents/signed_status?'));
                return ['success' => 'Document is signed'];
            }
            ensure($path === '/api/invite-for-sign' && json_decode($body, true) == [
                'uuid' => $id, 'email' => $email, 'type' => 'pod', 'firstname' => 'Jörg', 'lastname' => 'Ng',
            ]);
            $invitations++;
            return ['uuid' => $id, 'email' => $email, 'success' => 'invitation email sent'];
        }
        if ($path === '/api/v1/signature-requests') {
            ensure(json_decode($body, true) == [
                'document_id' => $id, 'signer_email' => $email, 'signer_firstname' => 'Jörg', 'signer_lastname' => 'Ng',
                'signature_level' => $api, 'x' => 0, 'y' => 55.25, 'page' => 2,
            ]);
            return ['request_id' => $request];
        }
        if ($path === "/api/v1/signature-requests/$request/send") {
            $invitations++;
            return ['sent_at' => '2026-12-01'];
        }
        ensure($method === 'GET' && $path === "/api/v1/signature-requests/$request");
        return ['request_id' => $request, 'document_id' => $id, 'completed' => true,
            'signers' => [['email' => $email, 'signed_at' => '2026-12-01']]];
    });
    for ($i = 0; $i < 2; $i++) {
        RequiredSignatures::advance(new SignatureWorkflow($client), $order,
            static function ($next) use (&$order) { $order = $next; },
            static fn ($file) => $file === 'local.pdf' ? $pdf : false);
    }
    ensure(RequiredSignatures::complete($order) && $uploads === 1 && $invitations === 1);
    ensure(!isset($order['documents'][0]['signer_firstname']));
    ensure($order['documents'][0]['placement']['signature_level'] === $api);
    echo "PASS $level with local PDF, order recipient and no billing override\n";
}

foreach ([
    static fn () => Client::validatePdf('%PDF-incomplete'),
    static fn () => SignatureSettings::recipient(['signer_email' => 'invalid']),
    static fn () => SignatureSettings::recipient(['signer_email' => $email, 'signer_firstname' => "bad\nname"]),
    static fn () => SignatureSettings::recipient(['signer_email' => $email, 'signer_lastname' => str_repeat('ä', 101)]),
    static fn () => SignatureSettings::validate(['page' => 0] + SignatureSettings::DEFAULTS),
    static fn () => SignatureSettings::validate(['x' => -0.5] + SignatureSettings::DEFAULTS),
] as $invalid) {
    try {
        $invalid();
        throw new RuntimeException('Invalid input accepted');
    } catch (InvalidArgumentException $expected) {
    }
}
echo "PASS input validation before upload\n";
