<?php
declare(strict_types=1);
namespace BlockSign\Magento\Model;

use BlockSign\ESign\RequiredSignatures;
use BlockSign\ESign\SignatureSettings;
use BlockSign\ESign\SignatureWorkflow;
use BlockSign\Magento\Api\ArchiveInterface;
use BlockSign\Magento\Api\ClientProviderInterface;
use BlockSign\Magento\Api\DocumentProviderInterface;
use BlockSign\Magento\Api\RequestStoreInterface;
use RuntimeException;

final class Processor
{
    public function __construct(
        private ClientProviderInterface $clients,
        private DocumentProviderInterface $documents,
        private RequestStoreInterface $requests,
        private ArchiveInterface $archive
    ) {}

    public function start(int $invoiceId, string $level, int $page = 1, float $x = 50, float $y = 50, ?string $documentType = null): array
    {
        $document = $this->documents->get($invoiceId);
        $placement = SignatureSettings::validate([
            'document_type' => $documentType, 'signature_level' => $level, 'page' => $page, 'x' => $x, 'y' => $y,
        ]);
        $state = ['signer_email' => $document['email'],
            'signer_firstname' => $document['signer_firstname'] ?? '',
            'signer_lastname' => $document['signer_lastname'] ?? '',
            'phase' => 'upload', 'completed' => false,
            'agreement_hash' => hash('sha256', $document['pdf']), 'placement' => $placement];
        $row = $this->requests->claim(['invoice_id' => $document['invoice_id'], 'order_id' => $document['order_id'],
            'recipient_email' => $document['email'], 'pdf_hash' => $state['agreement_hash'],
            'document_type' => $placement['document_type'], 'level' => $placement['signature_level'],
            'state' => $state, 'pdf_path' => null, 'audit_path' => null]);
        return $this->process($row, $document);
    }

    public function sync(int $limit = 50): array
    {
        $results = [];
        foreach ($this->requests->pending($limit) as $row) {
            $document = $this->documents->get((int) $row['invoice_id']);
            $results[] = $this->process($row, $document);
        }
        return $results;
    }

    private function process(array $row, array $document): array
    {
        if ((int) $row['invoice_id'] !== $document['invoice_id'] || (int) $row['order_id'] !== $document['order_id']
            || !hash_equals((string) $row['recipient_email'], $document['email'])
            || !hash_equals((string) $row['pdf_hash'], hash('sha256', $document['pdf']))) {
            throw new RuntimeException('Magento invoice, recipient or content changed after the request was claimed.');
        }
        if (($row['status'] ?? '') === 'completed' || RequiredSignatures::needsReview($row['state'])) { return $row; }
        $client = $this->clients->get();
        $workflow = new SignatureWorkflow($client);
        $persist = function (array $state) use (&$row): void {
            $row['state'] = $state;
            $row['status'] = RequiredSignatures::needsReview($state) ? 'review_required'
                : (RequiredSignatures::complete($state) ? 'evidence' : 'pending');
            $row = $this->requests->save($row);
        };
        $workflow->advance($row['state'], $persist, static fn () => $document['pdf']);
        if (!RequiredSignatures::complete($row['state'])) { return $row; }
        $delivery = SignatureSettings::isDelivery($row['state']['placement']);
        $requestId = (string) ($delivery ? $row['state']['document_id'] : $row['state']['request_id']);
        $pdf = $delivery ? $client->deliveryPdf($requestId) : $client->signedPdf($requestId);
        $audit = $delivery ? null : $client->auditTrail($requestId);
        $paths = $this->archive->store((int) $row['order_id'], $requestId, $pdf, $audit);
        $row = array_merge($row, $paths, ['status' => 'completed']);
        return $this->requests->save($row);
    }
}
