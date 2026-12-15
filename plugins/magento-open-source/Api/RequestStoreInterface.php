<?php
declare(strict_types=1);
namespace BlockSign\Magento\Api;
interface RequestStoreInterface {
    public function claim(array $request): array;
    public function save(array $request): array;
    public function pending(int $limit): array;
}
