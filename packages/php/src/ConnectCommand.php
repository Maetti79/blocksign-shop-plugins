<?php
declare(strict_types=1);

namespace BlockSign\ESign;

final class ConnectCommand
{
    public static function run(array $argv, ?string $integration = null): int
    {
        $json = in_array('--json', $argv, true);
        $interactive = !$json && !in_array('--non-interactive', $argv, true) && stream_isatty(STDIN);
        $showLink = static function (string $url) use ($interactive, $argv): void {
            fwrite(STDERR, $url . PHP_EOL);
            if ($interactive && stream_isatty(STDERR) && !in_array('--no-qr', $argv, true)
                && !getenv('NO_COLOR') && getenv('TERM') !== 'dumb' && (!getenv('COLUMNS') || (int) getenv('COLUMNS') > 37)) {
                fwrite(STDERR, ConnectGuide::terminalQr($url));
            }
        };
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
            $write(['usage' => 'blocksign setup|login|status|test|doctor|billing|logout|update --integration ID --config FILE [--json] [--non-interactive] [--no-qr] [--no-wait]']);
            return 0;
        }
        if ($cmd === 'billing' && ($integration ?? $option('--integration')) === 'shopify') {
            $write(['error' => 'use_shop_admin']);
            return 2;
        }
        if ($cmd === 'update') {
            $write(['url' => 'https://github.com/Maetti79/blocksign-shop-plugins/releases']);
            return 0;
        }
        try {
            $integration ??= $option('--integration');
            $file = $option('--config') ?: getenv('BLOCKSIGN_CONNECT_FILE');
            if (!$integration || !$file || !in_array($cmd, ['setup','login','status','test','doctor','logout','billing'], true)) {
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
                $client->checkBinding($status);
            } elseif ($client->linked()) {
                $status = $client->status();
            } elseif (in_array($cmd, ['setup','login'], true) && $interactive) {
                $device = $client->begin('cli');
                fwrite(STDERR, "Bei BlockSign anmelden oder registrieren und die Organisation auswählen." . PHP_EOL);
                $showLink($device['uri']);
                fwrite(STDERR, 'Code: ' . $device['code'] . '  (' . $device['seconds'] . ' s)' . PHP_EOL);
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
            $action = null;
            $publicLink = null;
            if (($cmd === 'billing' || ($cmd === 'setup' && $interactive)) && empty($status['missing_scopes'])) {
                [$status, $action] = ConnectGuide::guideBilling(
                    $integration, $status, static fn(int $ms) => $key ? $client->testKey($key, $ms) : $client->pollStatus($ms),
                    static function (string $url, string $state, bool $waiting) use ($showLink, $interactive, $status, &$publicLink): void {
                        if (!$interactive) {
                            $publicLink = $url;
                            return;
                        }
                        fwrite(STDERR, 'Organisation  ' . self::name($status) . PHP_EOL);
                        fwrite(STDERR, ($state === 'past_due' ? 'Bitte Abrechnung im Browser prüfen.' :
                            'Bitte Abrechnung im Browser einrichten. Die CLI erfasst keine Zahlungsdaten.') . PHP_EOL);
                        $showLink($url);
                        if ($waiting) {
                            fwrite(STDERR, 'Warte bis zu fünf Minuten auf die Bestätigung von BlockSign.' . PHP_EOL);
                        }
                    }, $cmd === 'setup' && !in_array('--no-wait', $argv, true)
                );
            }
            $ready = $status['can_send'] && $status['billing_state'] === 'ready' &&
                $status['next_action'] === 'none' && empty($status['missing_scopes']);
            $guidance = self::instructions($action ?? $status['next_action'], $status['billing_state'], !empty($status['missing_scopes']));
            $write(['connected' => true, 'integration' => $integration, 'organization' => self::name($status),
                'billing' => $status['billing_state'], 'next_action' => $status['next_action'],
                'signatureReady' => $ready, 'missingScopes' => $status['missing_scopes'] ?? []] +
                array_filter(['action' => $action, 'guidance' => $guidance, 'url' => $publicLink]));
            return $ready || ($cmd === 'billing' && $action === 'check_status_after_billing') ? 0 : 2;
        } catch (\Throwable $error) {
            $code = in_array($error->getMessage(), ['slow_down','access_denied','reauthorize','expired_token','connect_unavailable',
                'connection_mismatch','private_directory_required','invalid_config_path'], true) ? $error->getMessage() : 'connection_failed';
            $write(array_filter(['error' => $code, 'guidance' => self::instructions($code)]));
            return 1;
        }
    }

    private static function name(array $status): string
    {
        return preg_replace('/[\x00-\x1f\x7f-\x9f]/u', '', (string) ($status['organization']['name'] ?? '-')) ?? '-';
    }

    private static function instructions(string $action, string $billing = '', bool $missing = false): ?string
    {
        if ($missing) {
            return 'Signaturrechte fehlen. Bestehende Aufträge prüfen und die benötigten Rechte in BlockSign neu bestätigen.';
        }
        return match ($action) {
            'reauthorize' => 'Zugriff in BlockSign prüfen und die Installation erneut autorisieren.',
            'contact_workspace_admin' => 'Die Administration der Organisation muss die Freigabe prüfen.',
            'use_shop_admin' => 'Abrechnung in der Shopify-Administration prüfen.',
            'billing_page_unavailable' => 'Abrechnung derzeit nicht erreichbar. Später setup erneut starten.',
            'check_status_after_billing' => 'Nach der Bestätigung im Browser setup mit demselben Profil erneut starten.',
            'connection_mismatch' => 'Installation oder Organisation stimmt nicht überein. Das zugehörige Profil prüfen.',
            'connect_unavailable' => 'Connect-Verfügbarkeit für diese Integration prüfen. Vorhandene API-Key-Einrichtung beibehalten.',
            'slow_down' => 'BlockSign bittet um eine Pause. Status später erneut prüfen.',
            default => match ($billing) {
                'blocked' => 'Versand gesperrt. Die Administration der Organisation kontaktieren.',
                'past_due' => 'Bestehende Abrechnung durch den zuständigen Administrator prüfen lassen.',
                'setup_required' => 'Abrechnung für diese Organisation ist noch nicht eingerichtet.',
                default => null,
            },
        };
    }
}
