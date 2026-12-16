<?php
declare(strict_types=1);

namespace Magento\Framework\Setup {
    interface ModuleDataSetupInterface {
        public function getConnection(): object;
        public function getTable(string $name): string;
    }
}

namespace Magento\Framework\Setup\Patch {
    interface DataPatchInterface {
        public function apply();
        public function getAliases();
        public static function getDependencies();
    }
}

namespace {
    use BlockSign\Magento\Setup\Patch\Data\SeparateDeliveryType;
    use Magento\Framework\Setup\ModuleDataSetupInterface;

    require_once "$root/Setup/Patch/Data/SeparateDeliveryType.php";

    $setup = new class implements ModuleDataSetupInterface {
        public array $rows = [
            ['entity_id'=>7, 'level'=>'pod', 'document_type'=>'signature', 'state_json'=>'{"phase":"delivery_status","document_id":"original"}'],
            ['entity_id'=>8, 'level'=>'aes', 'document_type'=>'signature', 'state_json'=>'{"phase":"send"}'],
        ];
        public function getConnection(): object { return $this; }
        public function getTable(string $name): string { return 'shop_' . $name; }
        public function update(string $table, array $fields, array $where): void
        {
            ok($table === 'shop_blocksign_esign_request' && $where === ['level = ?'=>'pod'], 'Wrong Magento update scope');
            foreach ($this->rows as &$row) {
                if ($row['level'] === $where['level = ?']) { $row = array_replace($row, $fields); }
            }
        }
    };
    $expectedRows = $setup->rows;
    $expectedRows[0]['level'] = 'aes';
    $expectedRows[0]['document_type'] = 'pod';
    $patch = new SeparateDeliveryType($setup);
    $patch->apply();
    $patch->apply();
    ok($setup->rows === $expectedRows, 'The Magento upgrade lost an existing job');
    echo "PASS Magento upgrade retains job IDs, progress and signature rows\n";
}
