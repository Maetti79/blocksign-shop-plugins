<?php
declare(strict_types=1);

namespace BlockSign\ESign;

use Closure;
use RuntimeException;

final class ConnectGuide
{
    // Four white modules on all sides. Only public, validated URLs reach the encoder.
    private static function matrix(string $url, string $code): array
    {
        if ($url !== 'https://blocksign.io/connect' && $url !== 'https://blocksign.io/workspace/billing'
            && !Connect::completeUri($code, $url)) {
            return [];
        }
        require_once __DIR__ . '/QrEncoder.php';
        $qr = Internal\Qr\QRCode::getMinimumQRCode($url, Internal\Qr\QR_ERROR_CORRECT_LEVEL_M);
        $size = $qr->getModuleCount() + 8;
        $matrix = array_fill(0, $size, array_fill(0, $size, 0));
        for ($y = 4; $y < $size - 4; ++$y) {
            for ($x = 4; $x < $size - 4; ++$x) {
                $matrix[$y][$x] = (int) $qr->isDark($y - 4, $x - 4);
            }
        }
        return $matrix;
    }

    public static function terminalQr(string $url, string $code = '', int $columns = 0): string
    {
        $rows = self::matrix($url, $code);
        if ($columns && $columns <= count($rows)) {
            return '';
        }
        $result = '';
        for ($y = 0; $y < count($rows); $y += 2) {
            $line = '';
            foreach ($rows[$y] as $x => $pixel) {
                $line .= [' ', '▀', '▄', '█'][$pixel + 2 * ($rows[$y + 1][$x] ?? 0)];
            }
            $result .= "\033[30;107m" . $line . "\033[0m\n";
        }
        return $result;
    }

    public static function approvalSvg(string $complete, string $code): string
    {
        if (!Connect::completeUri($code, $complete)) {
            return '';
        }
        $rows = self::matrix($complete, $code);
        $size = count($rows);
        $path = '';
        foreach ($rows as $y => $row) {
            foreach ($row as $x => $bit) {
                if ($bit) {
                    $path .= "M$x {$y}h1v1h-1z";
                }
            }
        }
        return '<svg role="img" aria-label="BlockSign Connect" width="205" height="205" shape-rendering="crispEdges" viewBox="0 0 '
            . $size . ' ' . $size . '"><rect width="100%" height="100%" fill="white"/><path fill="black" d="' . $path . '"/></svg>';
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
        ?Closure $available = null, ?Closure $pause = null, ?Closure $clock = null, bool $sameBrowser = false,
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
        // Direct installations use their workspace. The hosted Shopify app handles App Store plans.
        if (($info['billing_manage_url'] ?? '') !== Connect::BILLING ||
            (!$sameBrowser && !($available ? $available() : self::billingAvailable()))) {
            return [$info, 'billing_page_unavailable'];
        }
        $show($sameBrowser ? '' : Connect::BILLING, $info['billing_state'], $wait);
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
