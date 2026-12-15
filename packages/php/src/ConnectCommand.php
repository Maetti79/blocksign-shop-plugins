<?php
declare(strict_types=1);

namespace BlockSign\ESign;

final class ConnectCommand
{
    public static function run(array $argv, ?string $integration = null): int
    {
        $json = in_array('--json', $argv, true);
        $option = static function (string $flag) use ($argv): ?string {
            $i = array_search($flag, $argv, true);
            return $i === false ? null : ($argv[$i + 1] ?? null);
        };
        $write = static function (array $message) use ($json): void {
            if ($json) {
                echo json_encode($message, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . PHP_EOL;
            } else {
                foreach ($message as $key => $value) {
                    echo $key . '  ' . (is_string($value) ? $value : json_encode($value)) . PHP_EOL;
                }
            }
        };
        $cmd = $argv[1] ?? '--help';
        if (in_array('--help', $argv, true) || $cmd === '--help' || $cmd === 'help') {
            $write(['usage' => 'blocksign setup|login|status|test|doctor|billing|logout|update --integration ID --config FILE [--json] [--non-interactive]']);
            return 0;
        }
        if ($cmd === 'billing' && ($integration ?? $option('--integration')) === 'shopify') {
            $write(['error' => 'use_shop_admin']);
            return 2;
        }
        if ($cmd === 'billing' || $cmd === 'update') {
            $write(['url' => $cmd === 'billing' ? Connect::BILLING : 'https://github.com/Maetti79/blocksign-shop-plugins/releases']);
            return 0;
        }
        try {
            $integration ??= $option('--integration');
            $file = $option('--config') ?: getenv('BLOCKSIGN_CONNECT_FILE');
            if (!$integration || !$file || !in_array($cmd, ['setup','login','status','test','doctor','logout'], true)) {
                $write(['error' => 'check_command_integration_and_config']);
                return 2;
            }
            $client = new Connect($integration, $file);
            $key = getenv('BLOCKSIGN_ESIGN_API_KEY');
            if ($cmd === 'logout') {
                if ($key || !in_array('--yes', $argv, true)) {
                    $write(['error' => $key ? 'externally_managed' : 'confirm_with_--yes']);
                    return 2;
                }
                $client->logout();
                $write(['disconnected' => true]);
                return 0;
            }
            if ($key) {
                $status = $client->testKey($key);
            } elseif ($client->linked()) {
                $status = $client->status();
            } elseif (in_array($cmd, ['setup','login'], true) && !in_array('--non-interactive', $argv, true) && stream_isatty(STDIN)) {
                $device = $client->begin('cli');
                fwrite(STDERR, $device['uri'] . '  ' . $device['code'] . '  (' . $device['seconds'] . ' s)' . PHP_EOL);
                $wait = $device['interval'];
                do {
                    sleep($wait);
                    $status = $client->poll('cli');
                    $wait = $status['wait'] ?? 0;
                } while ($wait);
            } else {
                $write(['connected' => false, 'next_action' => 'login']);
                return 2;
            }
            $ready = $status['can_send'] && $status['billing_state'] === 'ready' &&
                $status['next_action'] === 'none' && empty($status['missing_scopes']);
            $write(['connected' => true, 'integration' => $integration, 'organization' => $status['organization']['name'] ?? '-',
                'billing' => $status['billing_state'], 'next_action' => $status['next_action'],
                'signatureReady' => $ready, 'missingScopes' => $status['missing_scopes'] ?? []]);
            return $ready ? 0 : 2;
        } catch (\Throwable $error) {
            $write(['error' => in_array($error->getMessage(), ['access_denied','reauthorize','expired_token','connect_unavailable',
                'connection_mismatch','private_directory_required','invalid_config_path'], true) ? $error->getMessage() : 'connection_failed']);
            return 1;
        }
    }
}
