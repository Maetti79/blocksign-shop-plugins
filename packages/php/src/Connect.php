<?php
declare(strict_types=1);

namespace BlockSign\ESign;

use Closure;
use RuntimeException;

/** Device authorization for a single server-side installation. */
final class Connect
{
    private const ORIGIN = 'https://blocksign.io';
    private const STATUS = '/api/v1/connect/status';
    private const REQUIRED = ['documents:read', 'documents:write', 'signatures:read', 'signatures:write', 'signatures:send', 'offline_access'];
    public const BILLING = self::ORIGIN . '/workspace/billing';

    public function __construct(
        private string $integration,
        private string $file,
        private ?Closure $transport = null,
        private ?Closure $clock = null,
    ) {
        $dir = dirname($file);
        if (!preg_match('/\A[a-z0-9-]{1,63}\z/', $integration) || !str_starts_with($file, '/') ||
            $dir === '/' || in_array(basename($file), ['.', '..', ''], true)) {
            throw new RuntimeException('invalid_config_path');
        }
        if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new RuntimeException('private_directory_required');
        }
        if (realpath($dir) !== $dir || (fileperms($dir) & 0077) !== 0 ||
            (function_exists('posix_geteuid') && fileowner($dir) !== posix_geteuid())) {
            throw new RuntimeException('private_directory_required');
        }
        foreach ([$_SERVER['DOCUMENT_ROOT'] ?? '', defined('ABSPATH') ? ABSPATH : ''] as $root) {
            if ($root && realpath($root) && str_starts_with($dir . '/', rtrim(realpath($root), '/') . '/')) {
                throw new RuntimeException('config_inside_webroot');
            }
        }
    }

    public static function configured(string $id): ?self
    {
        $file = getenv('BLOCKSIGN_CONNECT_FILE');
        return $file ? new self($id, $file) : null;
    }

    private function now(): int
    {
        return $this->clock ? ($this->clock)() : time();
    }

    private function locked(Closure $operation): mixed
    {
        $handle = fopen($this->file . '.lock', 'c');
        if (!$handle || !flock($handle, LOCK_EX)) {
            throw new RuntimeException('connection_locked');
        }
        try {
            return $operation();
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    private function read(string $path): ?array
    {
        clearstatcache(true, $path);
        if (is_link($path)) {
            throw new RuntimeException('invalid_config_path');
        }
        if (!file_exists($path)) {
            return null;
        }
        if (!is_file($path) || stat($path)['nlink'] !== 1 || (fileperms($path) & 0077) || fileowner($path) !== fileowner(dirname($path))) {
            throw new RuntimeException('private_file_required');
        }
        $data = json_decode(file_get_contents($path), true, 16, JSON_THROW_ON_ERROR);
        if (($data['format'] ?? '') !== 'php-1' || ($data['integration'] ?? null) !== $this->integration) {
            throw new RuntimeException('connection_mismatch');
        }
        if ($path === $this->file && $data['organization'] !== ($this->read($path . '.organization')['organization'] ?? null)) {
            throw new RuntimeException('connection_mismatch');
        }
        return $data;
    }

    private function save(string $path, array $data): void
    {
        $temp = tempnam(dirname($path), 'connect-');
        $json = json_encode(['format' => 'php-1', 'integration' => $this->integration] + $data, JSON_THROW_ON_ERROR);
        if (!$temp || dirname($temp) !== dirname($path) || !chmod($temp, 0600) ||
            file_put_contents($temp, $json) !== strlen($json) || !rename($temp, $path)) {
            if ($temp && file_exists($temp)) {
                unlink($temp);
            }
            throw new RuntimeException('storage_failed');
        }
    }

    private function request(string $path, ?array $form = null, ?string $bearer = null, int $timeoutMs = 20000): array
    {
        if ($this->transport) {
            return ($this->transport)($path, $form, $bearer);
        }
        $ch = curl_init(self::ORIGIN . $path);
        $headers = ['Accept: application/json'];
        if ($bearer !== null) {
            $headers[] = 'Authorization: Bearer ' . self::secret($bearer);
        }
        $body = '';
        $retry = 0;
        $options = [
            CURLOPT_HTTPHEADER => $headers, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT_MS => max(1, min(20000, $timeoutMs)),
            CURLOPT_HEADERFUNCTION => function ($ch, string $header) use (&$retry): int {
                if (stripos($header, 'Retry-After:') === 0) {
                    $value = trim(substr($header, 12));
                    $retry = preg_match('/^\d+$/D', $value) ? (int) $value : max(0, (int) strtotime($value) - $this->now());
                }
                return strlen($header);
            },
            CURLOPT_WRITEFUNCTION => static function ($ch, string $part) use (&$body): int {
                if (strlen($body) + strlen($part) > 1048576) {
                    return 0;
                }
                $body .= $part;
                return strlen($part);
            },
        ];
        if ($form !== null) {
            $options[CURLOPT_POSTFIELDS] = http_build_query($form);
        }
        if (!curl_setopt_array($ch, $options) || curl_exec($ch) === false) {
            throw new RuntimeException('connection_failed');
        }
        $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        if ($code === 200 && $path === '/oauth/revoke') {
            return [];
        }
        if ($code === 429) {
            return ['error' => 'slow_down', 'retry_after' => $retry];
        }
        if ($code === 401) {
            throw new RuntimeException('reauthorize');
        }
        $result = json_decode($body, true);
        if (!str_starts_with((string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE), 'application/json') ||
            !is_array($result) || ($code !== 200 && !isset($result['error']))) {
            throw new RuntimeException('invalid_response');
        }
        if ($retry > 0) {
            $result['retry_after'] = max($retry, (int) ($result['retry_after'] ?? 0));
        }
        return $result;
    }

    private static function secret(mixed $value): string
    {
        if (!is_string($value) || !preg_match('/\A[!-~]{1,16384}\z/', $value)) {
            throw new RuntimeException('invalid_token');
        }
        return $value;
    }

    public function checkBinding(array $status): void
    {
        $pin = $this->read($this->file . '.organization');
        if ($pin && $pin['organization'] !== ($status['organization']['id'] ?? null)) {
            throw new RuntimeException('connection_mismatch');
        }
    }

    public function linked(): bool
    {
        return $this->read($this->file) !== null;
    }

    // /connect checks the decoded code after trimming and limits the encoded fragment separately.
    private static function validUserCode(mixed $code): bool
    {
        return is_string($code) && preg_match('/^[A-Za-z0-9 -]{4,24}$/D', $code)
            && strlen(trim($code)) >= 4 && preg_match('/[A-Za-z0-9]/', $code);
    }

    public static function completeUri(string $code, mixed $candidate): ?string
    {
        if (!self::validUserCode($code)) {
            return null;
        }
        $encoded = rawurlencode($code);
        if (strlen($encoded) > 32) {
            return null;
        }
        $expected = self::ORIGIN . '/connect#code=' . $encoded;
        return $candidate === $expected ? $expected : null;
    }

    public function begin(string $owner): array
    {
        if ($this->linked()) {
            throw new RuntimeException('already_configured');
        }
        $m = $this->request('/api/v1/connect/manifest');
        $client = $m['integrations'][$this->integration] ?? [];
        $paths = ['device_authorization' => '/oauth/device/code', 'verification' => '/connect',
            'token' => '/oauth/token', 'status' => self::STATUS, 'revocation' => '/oauth/revoke'];
        if (($m['ready'] ?? false) !== true || ($m['environment'] ?? '') !== 'production' ||
            ($m['issuer'] ?? '') !== self::ORIGIN || !preg_match('/^1\.\d+$/D', $m['contract_version'] ?? '') ||
            ($m['billing_manage_url'] ?? '') !== self::BILLING ||
            ($m['openapi_url'] ?? '') !== self::ORIGIN . '/api/v1/connect/openapi.json' ||
            array_diff_assoc($paths, $m['endpoints'] ?? []) || ($client['enabled'] ?? false) !== true ||
            isset($client['inherits_from']) || !in_array('device_code', $client['flows'] ?? [], true) ||
            !in_array('offline_access', $client['scopes'] ?? [], true) ||
            !preg_match('/^[0-9a-f-]{36}$/iD', $client['client_id'] ?? '')) {
            throw new RuntimeException('connect_unavailable');
        }
        $result = $this->request('/oauth/device/code', [
            'client_id' => $client['client_id'], 'scope' => implode(' ', array_intersect(self::REQUIRED, $client['scopes'])),
        ]);
        if (($result['verification_uri'] ?? '') !== self::ORIGIN . '/connect' ||
            !self::validUserCode($result['user_code'] ?? null) || $result['user_code'] === ($result['device_code'] ?? null) ||
            !is_int($result['expires_in'] ?? null) || $result['expires_in'] < 1 || $result['expires_in'] > 3600) {
            throw new RuntimeException('invalid_challenge');
        }
        $complete = self::completeUri($result['user_code'], $result['verification_uri_complete'] ?? null);
        $interval = min($result['expires_in'], max(1, (int) ($result['interval'] ?? 5), (int) ($result['retry_after'] ?? 0)));
        $this->save($this->pendingFile($owner), [
            'device' => self::secret($result['device_code'] ?? null), 'client' => $client['client_id'],
            'expires' => $this->now() + $result['expires_in'], 'interval' => $interval, 'after' => $this->now() + $interval,
        ]);
        return ['uri' => self::ORIGIN . '/connect', 'code' => $result['user_code'], 'interval' => $interval,
            'seconds' => $result['expires_in']] + ($complete ? ['complete' => $complete] : []);
    }

    private function pendingFile(string $owner): string
    {
        return $this->file . '.pending-' . hash('sha256', $owner);
    }

    public function poll(string $owner): array
    {
        return $this->locked(function () use ($owner) {
            $file = $this->pendingFile($owner);
            $state = $this->read($file);
            if (!$state || $this->now() >= $state['expires'] || $this->linked()) {
                if ($state) {
                    unlink($file);
                }
                throw new RuntimeException('expired_token');
            }
            if ($state['after'] > $this->now()) {
                return ['wait' => $state['after'] - $this->now()];
            }
            $token = $this->request('/oauth/token', [
                'client_id' => $state['client'], 'device_code' => $state['device'],
                'grant_type' => 'urn:ietf:params:oauth:grant-type:device_code',
            ]);
            $error = $token['error'] ?? null;
            if (in_array($error, ['authorization_pending', 'slow_down'], true)) {
                $state['interval'] += $error === 'slow_down' ? 5 : 0;
                $state['interval'] = min(max($state['interval'], (int) ($token['retry_after'] ?? 0)), $state['expires'] - $this->now());
                $state['interval'] = max(1, $state['interval']);
                $state['after'] = $this->now() + $state['interval'];
                $this->save($file, $state);
                return ['wait' => $state['interval']];
            }
            unlink($file);
            if ($error) {
                throw new RuntimeException(in_array($error, ['expired_token', 'access_denied'], true) ? $error : 'authorization_failed');
            }
            return $this->accept($state['client'], $token);
        });
    }

    public function testKey(string $key, int $timeoutMs = 20000): array
    {
        $info = $this->request(self::STATUS, null, $key, $timeoutMs);
        if (($info['error'] ?? null) === 'slow_down') {
            throw new RuntimeException('slow_down', (int) ($info['retry_after'] ?? 0));
        }
        if (isset($info['integration_id']) && $info['integration_id'] !== $this->integration) {
            throw new RuntimeException('connection_mismatch');
        }
        if (($info['connected'] ?? false) !== true || !is_bool($info['can_send'] ?? null) ||
            !is_array($info['scopes'] ?? null) || !in_array($info['billing_state'] ?? null, ['ready', 'setup_required', 'past_due', 'blocked'], true) ||
            !in_array($info['next_action'] ?? null, ['none', 'complete_billing_setup', 'contact_workspace_admin', 'resolve_billing_issue', 'reauthorize'], true)) {
            throw new RuntimeException('invalid_status');
        }
        $info['missing_scopes'] = array_values(array_diff(self::REQUIRED, $info['scopes'], ['offline_access']));
        return $info;
    }

    private function inspect(string $access, ?array $old, int $timeoutMs = 20000): array
    {
        $info = $this->testKey($access, $timeoutMs);
        if (($info['integration_id'] ?? null) !== $this->integration || empty($info['installation_id']) ||
            !is_int($info['organization']['id'] ?? null) || ($old && ($old['installation'] !== $info['installation_id'] ||
            $old['organization'] !== $info['organization']['id']))) {
            throw new RuntimeException('connection_mismatch');
        }
        return $info;
    }

    private function accept(string $client, array $token, ?array $old = null): array
    {
        $access = self::secret($token['access_token'] ?? null);
        $refresh = self::secret($token['refresh_token'] ?? null);
        if (!is_int($token['expires_in'] ?? null) || $token['expires_in'] < 1 || $refresh === ($old['refresh'] ?? null)) {
            throw new RuntimeException('reauthorize');
        }
        $info = $this->inspect($access, $old);
        $binding = $this->file . '.organization';
        $pinned = $this->read($binding);
        if (!$pinned) {
            $this->save($binding, ['organization' => $info['organization']['id']]);
        } elseif ($pinned['organization'] !== $info['organization']['id']) {
            throw new RuntimeException('connection_mismatch');
        }
        $this->save($this->file, [
            'organization' => $info['organization']['id'], 'installation' => $info['installation_id'],
            'access' => $access, 'refresh' => $refresh, 'client' => $client, 'expires' => $this->now() + $token['expires_in'],
        ]);
        return $info;
    }

    public function access(): string
    {
        return $this->locked(function () {
            $state = $this->read($this->file);
            if (!$state || !empty($state['rotating'])) {
                throw new RuntimeException('reauthorize');
            }
            if ($state['expires'] <= $this->now() + 60) {
                $this->save($this->file, ['rotating' => true] + $state);
                $token = $this->request('/oauth/token', [
                    'grant_type' => 'refresh_token', 'client_id' => $state['client'], 'refresh_token' => $state['refresh'],
                ]);
                $this->accept($state['client'], $token, $state);
                $state = $this->read($this->file);
            }
            return self::secret($state['access']);
        });
    }

    public function status(): array
    {
        $token = $this->access();
        return $this->inspect($token, $this->read($this->file));
    }

    /** Poll an existing installation without exchanging or rotating any grants. */
    public function pollStatus(int $remainingMs): array
    {
        $state = $this->read($this->file);
        if (!$state || !empty($state['rotating'])) {
            throw new RuntimeException('reauthorize');
        }
        return $this->inspect(self::secret($state['access']), $state, $remainingMs);
    }

    public function credential(string $method, string $path): string
    {
        $token = $this->access();
        if ($method !== 'GET') {
            $info = $this->inspect($token, $this->read($this->file));
            $delivery = in_array($path, ['/api/upload-document', '/api/invite-for-sign'], true);
            if (!$info['can_send'] || $info['billing_state'] !== 'ready' || $info['next_action'] !== 'none' ||
                array_diff($info['missing_scopes'], $delivery ? ['signatures:write'] : [])) {
                throw new RuntimeException('billing_or_rights_required');
            }
        }
        return $token;
    }

    public function logout(): void
    {
        $this->locked(function () {
            $state = $this->read($this->file);
            if (!$state) {
                return;
            }
            $reply = $this->request('/oauth/revoke', [
                'client_id' => $state['client'], 'token' => $state['refresh'], 'token_type_hint' => 'refresh_token',
            ]);
            if (isset($reply['error']) || !unlink($this->file)) {
                throw new RuntimeException('revocation_failed');
            }
        });
    }
}
