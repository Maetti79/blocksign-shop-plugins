<?php
declare(strict_types=1);

namespace BlockSign\ESign;

use Closure;
use RuntimeException;

final class ConnectGuide
{
    // Static QR v3-M matrices, four-module border, 37 bits per row, MSB first.
    // The operator enters the user code separately. Neither URL contains credentials.
    private const MATRICES = [
        'https://blocksign.io/connect' => 'AAAAAAAAAAAAAAAAAAAAAAAAAP7AY/gEEwaQQC6DfLoBdUdF0Auo7i6AQWupBAP6qq/gABpLAACLp8/IAkWDX8AG7csiAEGbsrALNUTBADxXU/wC/AO7oBUOTBMA1h/MEAZMgR7AC6XBSgAjm/UwDnLE/IAAd0xEA/vD66AQRkkTALrfv9gF06OggC6Uzx4BBKMXsA/soO0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        'https://blocksign.io/workspace/billing' => 'AAAAAAAAAAAAAAAAAAAAAAAAAP5yI/gEFvZQQC6wRroBdbuF0Auhia6AQTs1BAP6qq/gABpXAACCiFZwA+o7zYA0pdvAAftZPYAAaEiwgBz8z8wCf6e1gAqjEaUAqyhQYAcnPN3AMY5/cgFzCnoAC/+1+4AAWZRgA/iG64AQQXERALoGn8gF0lljQC6a//wBBMQM0A/v9SoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    ];

    public static function terminalQr(string $url): string
    {
        if (!isset(self::MATRICES[$url])) {
            return '';
        }
        $bytes = base64_decode(self::MATRICES[$url], true);
        $pixel = static fn(int $n): int => (ord($bytes[$n >> 3]) >> (7 - ($n & 7))) & 1;
        $result = '';
        for ($y = 0; $y < 37; $y += 2) {
            $line = '';
            for ($x = 0; $x < 37; ++$x) {
                $n = $y * 37 + $x;
                $line .= [' ', '▀', '▄', '█'][$pixel($n) + 2 * $pixel($n + 37)];
            }
            $result .= "\033[30;107m" . $line . "\033[0m\n";
        }
        return $result;
    }

    /** Public reachability check. Never attach credentials or follow a redirect. */
    public static function billingAvailable(): bool
    {
        $ch = curl_init(Connect::BILLING);
        if (!$ch || !curl_setopt_array($ch, [
            CURLOPT_HTTPHEADER => ['Accept: text/html', 'Cache-Control: no-cache'],
            CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => 15,
            CURLOPT_WRITEFUNCTION => static fn($handle, string $chunk): int => strlen($chunk),
        ]) || curl_exec($ch) === false) {
            return false;
        }
        $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        if ($code === 200) {
            return preg_match('~^text/html(?:;|$)~i', (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE)) === 1;
        }
        return in_array($code, [302, 303], true) &&
            curl_getinfo($ch, CURLINFO_REDIRECT_URL) === 'https://blocksign.io/login';
    }

    private static function needsBilling(array $info): bool
    {
        return ($info['billing_state'] === 'setup_required' && $info['next_action'] === 'complete_billing_setup')
            || ($info['billing_state'] === 'past_due' && $info['next_action'] === 'resolve_billing_issue');
    }

    public static function guideBilling(
        string $id, array $initial, Closure $status, Closure $show, bool $wait,
        ?Closure $available = null, ?Closure $pause = null, ?Closure $clock = null,
    ): array {
        $info = $initial;
        if (!self::needsBilling($info)) {
            return [$info, null];
        }
        if (($info['connected'] ?? false) !== true || !is_int($info['organization']['id'] ?? null) ||
            ($info['integration_id'] ?? $id) !== $id) {
            throw new RuntimeException('connection_mismatch');
        }
        if (!empty($info['missing_scopes'])) {
            return [$info, null];
        }
        if ($id === 'shopify') {
            return [$info, 'use_shop_admin'];
        }
        if (($info['billing_manage_url'] ?? '') !== Connect::BILLING || !($available ? $available() : self::billingAvailable())) {
            return [$info, 'billing_page_unavailable'];
        }
        $show(Connect::BILLING, $info['billing_state'], $wait);
        if (!$wait) {
            return [$info, 'check_status_after_billing'];
        }
        $clock ??= static fn(): float => hrtime(true) / 1e9;
        $pause ??= static fn(int $seconds): int => sleep($seconds);
        $deadline = $clock() + 300;
        $delay = max(5, (int) ceil((float) ($info['retry_after'] ?? 0)));
        while (self::needsBilling($info) && empty($info['missing_scopes']) && $clock() + $delay < $deadline) {
            $pause($delay);
            $remaining = (int) floor(($deadline - $clock()) * 1000);
            if ($remaining < 1) {
                break;
            }
            try {
                $info = $status($remaining);
            } catch (RuntimeException $error) {
                if ($error->getMessage() !== 'slow_down') {
                    throw $error;
                }
                $delay = max($delay + 5, $error->getCode());
                continue;
            }
            $delay = max(5, (int) ceil((float) ($info['retry_after'] ?? 0)));
            if (($info['connected'] ?? false) !== true ||
                ($info['installation_id'] ?? null) !== ($initial['installation_id'] ?? null) ||
                ($info['organization']['id'] ?? null) !== ($initial['organization']['id'] ?? null) ||
                ($info['integration_id'] ?? null) !== ($initial['integration_id'] ?? null)) {
                throw new RuntimeException('connection_mismatch');
            }
            if (self::needsBilling($info) && ($info['billing_manage_url'] ?? '') !== Connect::BILLING) {
                return [$info, 'billing_page_unavailable'];
            }
        }
        return [$info, self::needsBilling($info) && empty($info['missing_scopes']) ? 'check_status_after_billing' : null];
    }
}
