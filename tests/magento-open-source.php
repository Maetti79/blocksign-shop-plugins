<?php
declare(strict_types=1);

$root = $argv[1] ?? __DIR__ . '/../plugins/magento-open-source';
$core = is_dir($root . '/Core') ? $root . '/Core' : __DIR__ . '/../packages/php/src';
foreach (['Client', 'SignatureSettings', 'SignatureWorkflow', 'RequiredSignatures'] as $name) { require_once "$core/$name.php"; }
foreach (['ClientProviderInterface', 'DocumentProviderInterface', 'RequestStoreInterface', 'ArchiveInterface'] as $name) { require_once "$root/Api/$name.php"; }
require_once "$root/Model/PrivateArchive.php";
require_once __DIR__ . '/magento-connect-provider.php';
require_once __DIR__ . '/magento-upgrade.php';
require_once "$root/Model/Processor.php";

use BlockSign\ESign\Client;
use BlockSign\Magento\Api\ClientProviderInterface;
use BlockSign\Magento\Api\DocumentProviderInterface;
use BlockSign\Magento\Api\RequestStoreInterface;
use BlockSign\Magento\Model\PrivateArchive;
use BlockSign\Magento\Model\Processor;

function ok(bool $condition, string $message): void { if (!$condition) { throw new RuntimeException($message); } }

final class MemoryStore implements RequestStoreInterface
{
    public ?array $row = null; public int $saves = 0;
    public function claim(array $request): array {
        if ($this->row === null) { $this->row = $request + ['entity_id'=>1,'version'=>1,'status'=>'pending']; }
        return $this->row;
    }
    public function save(array $request): array {
        if ($this->row !== null && $request['version'] !== $this->row['version']) { throw new RuntimeException('concurrent'); }
        $request['version']++; $this->row = $request; $this->saves++; return $request;
    }
    public function pending(int $limit): array { return $this->row && $this->row['status'] === 'pending' ? [$this->row] : []; }
}

$pdf = "%PDF-1.7\nsynthetic invoice\n%%EOF\n";
$signed = "%PDF-1.7\nconfirmed\n%%EOF\n";
$documentId = '11111111-1111-4111-8111-111111111111';
$requestId = '22222222-2222-4222-8222-222222222222';
$email = 'buyer+test@example.org';
$provider = new class($pdf, $email) implements DocumentProviderInterface {
    public function __construct(public string $pdf, private string $email) {}
    public function get(int $invoiceId): array { return ['invoice_id'=>$invoiceId,'order_id'=>7,'order_increment'=>'1000007','email'=>$this->email,'pdf'=>$this->pdf]; }
};
$calls = []; $loseSendResponse = true;
$client = new Client(static function(string $method, string $path, string $type, string $body) use (&$calls, &$loseSendResponse, $documentId, $requestId, $email, $signed): array|string {
    $calls[] = "$method $path";
    if ($method === 'POST' && $path === '/api/v1/documents') { ok(str_contains($body, 'synthetic invoice'), 'wrong uploaded invoice'); return ['document_id'=>$documentId]; }
    if ($method === 'POST' && $path === '/api/v1/signature-requests') {
        $json = json_decode($body, true); ok($json['document_id'] === $documentId && $json['signer_email'] === $email && $json['signature_level'] === 'qes', 'wrong assignment or level');
        return ['request_id'=>$requestId];
    }
    if ($method === 'POST' && $path === "/api/v1/signature-requests/$requestId/send") {
        if ($loseSendResponse) { $loseSendResponse = false; throw new RuntimeException('simulated lost response', 503); }
        throw new RuntimeException('duplicate send');
    }
    if ($method === 'GET' && $path === "/api/v1/signature-requests/$requestId") {
        return ['request_id'=>$requestId,'document_id'=>$documentId,'sent_at'=>'2026-12-15T20:00:00Z','completed'=>true,'signers'=>[['email'=>$email,'signed_at'=>'2026-12-15T20:01:00Z']]];
    }
    if ($method === 'GET' && $path === "/api/v1/signature-requests/$requestId/document") { return $signed; }
    if ($method === 'GET' && $path === "/api/v1/signature-requests/$requestId/audit-trail") { return ['request_id'=>$requestId,'signatures'=>[['email'=>$email]]]; }
    throw new RuntimeException("unexpected $method $path");
});
$clients = new class($client) implements ClientProviderInterface { public function __construct(private Client $client) {} public function get(): Client { return $this->client; } };
$store = new MemoryStore();
$dir = sys_get_temp_dir() . '/blocksign-magento-' . bin2hex(random_bytes(6)); mkdir($dir, 0700);
try {
    $processor = new Processor($clients, $provider, $store, new PrivateArchive($dir));
    try { $processor->start(9, 'qes', 2, 25, 30); throw new RuntimeException('lost response should surface'); } catch (RuntimeException $e) { ok($e->getMessage() === 'simulated lost response', 'unexpected send failure'); }
    ok($store->row['state']['phase'] === 'verify_send', 'state not persisted before send');
    $row = $processor->start(9, 'qes', 2, 25, 30);
    ok($row['status'] === 'completed', 'request not completed after reconciliation');
    ok(count(array_filter($calls, static fn($x)=>str_ends_with($x, '/send'))) === 1, 'invitation was sent twice');
    ok(file_get_contents($dir . '/' . $row['pdf_path']) === $signed, 'confirmed PDF missing');
    $audit = json_decode(file_get_contents($dir . '/' . $row['audit_path']), true);
    ok($audit['request_id'] === $requestId, 'audit mismatch');
    $before = count($calls); $processor->start(9, 'qes', 2, 25, 30); ok(count($calls) === $before, 'completed request performed another API call');
    $provider->pdf .= 'changed';
    try { $processor->start(9, 'qes', 2, 25, 30); throw new RuntimeException('changed PDF accepted'); } catch (RuntimeException $e) { ok(str_contains($e->getMessage(), 'changed'), 'wrong assignment guard'); }
    $provider->pdf = $pdf;
    $deliveryId = '33333333-3333-4333-8333-333333333333';
    $deliveryCalls = [];
    $deliveryClient = new Client(static function(string $method, string $path, string $type, string $body) use (&$deliveryCalls, $deliveryId, $email, $signed): array|string {
        $deliveryCalls[] = "$method $path";
        if ($method === 'POST' && $path === '/api/upload-document') { return ['uuid'=>$deliveryId]; }
        if ($method === 'POST' && $path === '/api/invite-for-sign') {
            ok(json_decode($body, true) === ['uuid'=>$deliveryId,'email'=>$email,'type'=>'pod','signature_level'=>'fes'], 'wrong POD invitation');
            return ['uuid'=>$deliveryId,'email'=>$email,'success'=>'invitation email sent'];
        }
        if ($method === 'GET' && str_starts_with($path, '/api/documents/signed_status?')) { return ['success'=>'Document is signed']; }
        if ($method === 'GET' && $path === '/api/download-document?uuid=' . $deliveryId) { return $signed; }
        throw new RuntimeException("unexpected delivery $method $path");
    });
    $deliveryClients = new class($deliveryClient) implements ClientProviderInterface { public function __construct(private Client $client) {} public function get(): Client { return $this->client; } };
    $delivery = (new Processor($deliveryClients, $provider, new MemoryStore(), new PrivateArchive($dir)))->start(10, 'fes', documentType: 'pod');
    ok($delivery['level'] === 'fes' && $delivery['document_type'] === 'pod', 'Magento must retain both dimensions');
    ok($delivery['status'] === 'completed' && $delivery['audit_path'] === null, 'POD was not archived without audit');
    ok(count(array_filter($deliveryCalls, static fn($x)=>$x === 'POST /api/invite-for-sign')) === 1, 'POD invitation duplicated');
    echo "PASS Magento assignment, QES/POD, lost-response recovery, duplicate-send guard, PDF and audit filing\n";
} finally {
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($iterator as $item) { $item->isDir() ? rmdir($item->getPathname()) : unlink($item->getPathname()); }
    rmdir($dir);
}
