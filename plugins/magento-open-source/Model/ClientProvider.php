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
        $key = trim(getenv('BLOCKSIGN_ESIGN_API_KEY') ?: (string) $this->config->getValue('blocksign_esign/general/api_key'));
        if ($key !== '') { return Client::withApiKey($key); }
        $connect = Connect::configured('magento-open-source');
        if ($connect !== null && $connect->linked()) { return Client::withConnect($connect); }
        throw new RuntimeException('Configure a server-side BlockSign key or connect this installation.');
    }
}
