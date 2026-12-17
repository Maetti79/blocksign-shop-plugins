<?php
declare(strict_types=1);
namespace BlockSign\Magento\Api;
interface DocumentProviderInterface { /** @return array{invoice_id:int,order_id:int,order_increment:string,email:string,signer_firstname?:string,signer_lastname?:string,pdf:string} */ public function get(int $invoiceId): array; }
