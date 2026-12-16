<?php
declare(strict_types=1);

namespace BlockSign\Magento\Setup\Patch\Data;

use Magento\Framework\Setup\ModuleDataSetupInterface;
use Magento\Framework\Setup\Patch\DataPatchInterface;

final class SeparateDeliveryType implements DataPatchInterface
{
    public function __construct(private ModuleDataSetupInterface $setup) {}

    public function apply(): self
    {
        // Keep the original request, document ID, archive and retry phase intact.
        // Old snapshots in state_json are normalized when the workflow resumes.
        $this->setup->getConnection()->update(
            $this->setup->getTable('blocksign_esign_request'),
            ['document_type' => 'pod', 'level' => 'aes'],
            ['level = ?' => 'pod']
        );
        return $this;
    }

    public static function getDependencies(): array { return []; }
    public function getAliases(): array { return []; }
}
