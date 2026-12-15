<?php
declare(strict_types=1);
namespace BlockSign\Magento\Model;

use BlockSign\ESign\Client;
use BlockSign\ESign\Connect;
use BlockSign\Magento\Api\ClientProviderInterface;
use Magento\Framework\App\Config\ScopeConfigInterface;
use RuntimeException;

final class ClientProvider implements ClientProviderInterface
{
    public function __construct(private ScopeConfigInterface $config) {}
    public function get(): Client
    {
        $connect = Connect::configured('magento-open-source');
        if ($connect !== null && $connect->linked()) { return Client::withConnect($connect); }
        $key = trim((string) $this->config->getValue('blocksign_esign/general/api_key'));
        if ($key === '') { throw new RuntimeException('Configure blocksign_esign/general/api_key with --lock-env.'); }
        return Client::withApiKey($key);
    }
}
