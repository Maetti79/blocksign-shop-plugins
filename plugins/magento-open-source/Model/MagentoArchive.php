<?php
declare(strict_types=1);
namespace BlockSign\Magento\Model;

use BlockSign\Magento\Api\ArchiveInterface;
use Magento\Framework\App\Filesystem\DirectoryList;

final class MagentoArchive implements ArchiveInterface
{
    public function __construct(private DirectoryList $directories) {}
    public function store(int $orderId, string $requestId, string $pdf, ?array $audit): array
    {
        return (new PrivateArchive($this->directories->getPath(DirectoryList::VAR_DIR)))->store($orderId, $requestId, $pdf, $audit);
    }
}
