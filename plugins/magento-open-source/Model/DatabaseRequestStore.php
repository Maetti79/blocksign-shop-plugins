<?php
declare(strict_types=1);
namespace BlockSign\Magento\Model;

use BlockSign\Magento\Api\RequestStoreInterface;
use Magento\Framework\App\ResourceConnection;
use RuntimeException;

final class DatabaseRequestStore implements RequestStoreInterface
{
    public function __construct(private ResourceConnection $resource) {}
    public function claim(array $request): array
    {
        $db = $this->resource->getConnection(); $table = $this->resource->getTableName('blocksign_esign_request');
        $data = self::encode($request + ['status' => 'pending', 'version' => 1]);
        $db->insertOnDuplicate($table, $data, ['updated_at']);
        $select = $db->select()->from($table)->where('invoice_id = ?', $request['invoice_id'])
            ->where('recipient_email = ?', $request['recipient_email'])->where('pdf_hash = ?', $request['pdf_hash'])
            ->where('document_type = ?', $request['document_type'])->where('level = ?', $request['level']);
        $row = $db->fetchRow($select);
        if (!is_array($row)) { throw new RuntimeException('Could not claim the Magento invoice request.'); }
        return self::decode($row);
    }
    public function save(array $request): array
    {
        $db = $this->resource->getConnection(); $table = $this->resource->getTableName('blocksign_esign_request');
        $version = (int) ($request['version'] ?? 0);
        $data = self::encode($request); unset($data['entity_id'], $data['created_at']); $data['version'] = $version + 1;
        $count = $db->update($table, $data, ['entity_id = ?' => (int) $request['entity_id'], 'version = ?' => $version]);
        if ($count !== 1) { throw new RuntimeException('Concurrent BlockSign processing detected; no external action was repeated.'); }
        $request['version'] = $version + 1;
        return $request;
    }
    public function pending(int $limit): array
    {
        $limit = max(1, min(100, $limit)); $db = $this->resource->getConnection();
        $rows = $db->fetchAll($db->select()->from($this->resource->getTableName('blocksign_esign_request'))
            ->where('status = ?', 'pending')->order('updated_at ASC')->limit($limit));
        return array_map([self::class, 'decode'], $rows);
    }
    private static function encode(array $row): array
    {
        $copy = $row;
        if (isset($copy['state'])) { $copy['state_json'] = json_encode($copy['state'], JSON_THROW_ON_ERROR); unset($copy['state']); }
        return $copy;
    }
    private static function decode(array $row): array
    {
        $row['entity_id'] = (int) $row['entity_id']; $row['invoice_id'] = (int) $row['invoice_id'];
        $row['order_id'] = (int) $row['order_id']; $row['version'] = (int) $row['version'];
        $row['state'] = json_decode($row['state_json'], true, 32, JSON_THROW_ON_ERROR); unset($row['state_json']);
        return $row;
    }
}
