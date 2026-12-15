<?php
declare(strict_types=1);
namespace BlockSign\Magento\Api;
interface ArchiveInterface { /** @return array{pdf_path:string,audit_path:?string} */ public function store(int $orderId, string $requestId, string $pdf, ?array $audit): array; }
