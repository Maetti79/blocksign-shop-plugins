<?php
declare(strict_types=1);

namespace Magento\Framework\App\Config {
    interface ScopeConfigInterface { public function getValue(string $path): string; }
}

namespace {
    use BlockSign\Magento\Model\ClientProvider;
    use Magento\Framework\App\Config\ScopeConfigInterface;

    require_once "$root/Model/ClientProvider.php";
    require_once "$core/Connect.php";

    $config = new class implements ScopeConfigInterface {
        public int $reads = 0;
        public function getValue(string $path): string
        {
            if ($path !== 'blocksign_esign/general/api_key') {
                throw new LogicException('Wrong Magento key path');
            }
            $this->reads++;
            return 'test-shop-key';
        }
    };
    $previous = [getenv('BLOCKSIGN_CONNECT_FILE'), getenv('BLOCKSIGN_ESIGN_API_KEY')];
    try {
        // If Connect is accessed before either higher-priority key the invalid path will fail.
        putenv('BLOCKSIGN_CONNECT_FILE=invalid-relative-path');
        putenv('BLOCKSIGN_ESIGN_API_KEY=test-server-key');
        $clients = new ClientProvider($config);
        $clients->get();
        if ($config->reads !== 0) { throw new LogicException('Server key did not take precedence'); }
        putenv('BLOCKSIGN_ESIGN_API_KEY');
        $clients->get();
        if ($config->reads !== 1) { throw new LogicException('Shop key was not used'); }
    } finally {
        foreach (['BLOCKSIGN_CONNECT_FILE', 'BLOCKSIGN_ESIGN_API_KEY'] as $i => $name) {
            putenv($previous[$i] === false ? $name : "$name=" . $previous[$i]);
        }
    }
    echo "PASS Magento server and shop keys precede Connect\n";
}
