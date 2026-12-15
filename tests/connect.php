<?php
declare(strict_types=1);

use BlockSign\ESign\Connect;

require __DIR__ . '/../packages/php/src/Connect.php';

function checkConnect(bool $value): void
{
    if (!$value) {
        throw new LogicException('Connect assertion failed');
    }
}
function failsWith(Closure $operation, string $reason): void
{
    try {
        $operation();
    } catch (RuntimeException $error) {
        checkConnect($error->getMessage() === $reason);
        return;
    }
    throw new LogicException('Expected ' . $reason);
}

$folder = sys_get_temp_dir() . '/blocksign-' . bin2hex(random_bytes(8));
mkdir($folder, 0700);
try {
    foreach (['woocommerce', 'prestashop', 'shopware', 'jtl-shop', 'magento-open-source'] as $id) {
        $file = "$folder/$id.json";
        $f = json_decode(file_get_contents(__DIR__ . '/connect-v1.json'), true, 16, JSON_THROW_ON_ERROR);
        $f['manifest']['integrations'][$id] = $f['client'];
        $f['status']['integration_id'] = $id;
        $now = 100;
        $clock = static function () use (&$now) { return $now; };
        $errors = ['authorization_pending', 'slow_down'];
        $count = 0;
        $send = static function ($path, $form, $bearer) use (&$f, &$errors, &$count) {
            if ($path === '/api/v1/connect/manifest') {
                return $f['manifest'];
            }
            if ($path === '/api/v1/connect/status') {
                checkConnect(!empty($bearer));
                return $f['status'];
            }
            checkConnect($form['client_id'] === $f['client']['client_id']);
            if ($path === '/oauth/device/code') {
                return $f['challenge'];
            }
            if ($path === '/oauth/revoke') {
                return [];
            }
            checkConnect($path === '/oauth/token');
            ++$count;
            $error = array_shift($errors);
            if ($error === 'lost') {
                throw new RuntimeException('connection_failed');
            }
            return $error ? ['error' => $error] : $f['tokens'];
        };
        $client = new Connect($id, $file, $send, $clock);
        $worker = new Connect($id, $file, $send, $clock);
        checkConnect(!$client->linked());
        $base = 'https://blocksign.io/connect';
        $cases = json_decode(file_get_contents(__DIR__ . '/connect-codes.json'), true, 16, JSON_THROW_ON_ERROR);
        foreach ($cases as $mode => $codes) {
            foreach ($codes as $code) {
                $uri = $base . '#code=' . rawurlencode($code);
                $f['challenge']['user_code'] = $code;
                $f['challenge']['verification_uri_complete'] = $uri;
                $link = $mode === 'direct' ? $uri : null;
                checkConnect(Connect::completeUri($code, $uri) === $link);
                if ($mode === 'invalid') {
                    failsWith(fn() => $client->begin('invalid'), 'invalid_challenge');
                    checkConnect(!file_exists($file . '.pending-' . hash('sha256', 'invalid')));
                } else {
                    $display = $client->begin('boundary');
                    checkConnect($display['code'] === $code && ($display['complete'] ?? null) === $link);
                }
            }
        }
        $expected = $base . '#code=F7%20P9';
        $f['challenge']['user_code'] = 'F7 P9';
        foreach ([$expected, null, [], $base . '#code=F7+P9', $base . '#code=F7 P9',
                  $expected . '#bad', $expected . '&extra=1', $expected . '?extra=1', $expected . "\n",
                  'https://blocksign.io:443/connect#code=F7%20P9', 'https://blocksign.io//connect#code=F7%20P9'] as $candidate) {
            $f['challenge']['verification_uri_complete'] = $candidate;
            $result = $client->begin('test');
            checkConnect(($result['complete'] ?? null) === ($candidate === $expected ? $expected : null));
            checkConnect(!str_contains(file_get_contents($file . '.pending-' . hash('sha256','test')), 'F7'));
        }
        $f['challenge']['user_code'] = 'ABCD-EFGH';
        unset($f['challenge']['verification_uri_complete']);
        $f['challenge']['verification_uri'] .= '?next=x';
        failsWith(fn() => $client->begin('a'), 'invalid_challenge');
        $f['challenge']['verification_uri'] = $base;
        checkConnect($client->begin('a')['code'] === 'ABCD-EFGH');
        failsWith(fn() => $client->poll('b'), 'expired_token');
        checkConnect($client->poll('a')['wait'] === 2);
        $now += 2;
        checkConnect($client->poll('a')['wait'] === 2);
        $now += 2;
        checkConnect($client->poll('a')['wait'] === 7);
        $now += 7;
        checkConnect($client->poll('a')['can_send']);
        checkConnect((fileperms($file) & 0777) === 0600);
        failsWith(fn() => $worker->begin('a'), 'already_configured');
        $f['status']['organization']['id']++;
        failsWith(fn() => $worker->status(), 'connection_mismatch');
        $f['status']['organization']['id']--;
        $f['status']['billing_state'] = 'blocked';
        failsWith(fn() => $client->credential('POST','/api/upload-document'), 'billing_or_rights_required');
        $f['status']['billing_state'] = 'ready';
        $f['status']['scopes'] = array_values(array_diff($f['status']['scopes'], ['signatures:write']));
        failsWith(fn() => $client->credential('POST','/api/prepare'), 'billing_or_rights_required');
        checkConnect($worker->credential('POST', '/api/invite-for-sign') === 'sample_access');
        $now += 150;
        $f['tokens']['refresh_token'] = 'rotated';
        $client->status();
        $worker->status();
        checkConnect($count === 4);
        $now += 150;
        $errors = ['lost'];
        failsWith(fn() => $client->access(), 'connection_failed');
        failsWith(fn() => $worker->access(), 'reauthorize');
        checkConnect($count === 5);
        $client->logout();
        checkConnect(!$client->linked());
        $client->begin('a');
        $now += 150;
        failsWith(fn() => $client->poll('a'), 'expired_token');
        $client->begin('a');
        $errors = ['access_denied'];
        $now += 2;
        failsWith(fn() => $client->poll('a'), 'access_denied');
        $client->begin('a');
        $now += 2;
        ++$f['status']['organization']['id'];
        failsWith(fn() => $client->poll('a'), 'connection_mismatch');
        checkConnect(!$client->linked());
        $f['manifest']['issuer'] = 'https://example.net';
        failsWith(fn() => $client->begin('a'), 'connect_unavailable');
        echo "PASS $id device flow, scopes, billing, rotation, logout and failed authorization\n";
    }
} finally {
    foreach (glob($folder . '/*') as $path) {
        unlink($path);
    }
    rmdir($folder);
}
