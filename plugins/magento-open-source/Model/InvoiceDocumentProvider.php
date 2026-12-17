<?php
declare(strict_types=1);
namespace BlockSign\Magento\Model;

use BlockSign\Magento\Api\DocumentProviderInterface;
use Magento\Sales\Api\InvoiceRepositoryInterface;
use Magento\Sales\Api\OrderRepositoryInterface;
use Magento\Sales\Model\Order\Pdf\Invoice as InvoicePdf;
use RuntimeException;

final class InvoiceDocumentProvider implements DocumentProviderInterface
{
    public function __construct(
        private InvoiceRepositoryInterface $invoices,
        private OrderRepositoryInterface $orders,
        private InvoicePdf $pdf
    ) {}
    public function get(int $invoiceId): array
    {
        if ($invoiceId < 1) { throw new RuntimeException('A positive Magento invoice ID is required.'); }
        $invoice = $this->invoices->get($invoiceId);
        if ((int) $invoice->getEntityId() !== $invoiceId || (int) $invoice->getOrderId() < 1) {
            throw new RuntimeException('Magento returned the wrong invoice.');
        }
        $order = $this->orders->get((int) $invoice->getOrderId());
        if ((int) $order->getEntityId() !== (int) $invoice->getOrderId()) {
            throw new RuntimeException('Invoice/order assignment mismatch.');
        }
        $email = trim((string) $order->getCustomerEmail());
        if (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new RuntimeException('The assigned order customer has no valid email address.');
        }
        $pdf = $this->pdf->getPdf([$invoice])->render();
        if (!is_string($pdf) || strlen($pdf) > 10 * 1024 * 1024 || !str_starts_with($pdf, '%PDF-')
            || !preg_match('/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/D', substr($pdf, -1024))) {
            throw new RuntimeException('Magento did not generate a complete invoice PDF up to 10 MiB.');
        }
        return ['invoice_id' => $invoiceId, 'order_id' => (int) $order->getEntityId(),
            'signer_firstname' => (string) $order->getCustomerFirstname(),
            'signer_lastname' => (string) $order->getCustomerLastname(),
            'order_increment' => (string) $order->getIncrementId(), 'email' => $email, 'pdf' => $pdf];
    }
}
