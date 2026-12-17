<?php

declare(strict_types=1);

namespace JTL\DB {
    interface DbInterface {}
}

namespace {
    use BlockSign\ESign\Client;
    use BlockSign\ESign\EvidenceArchive;
    use BlockSign\ESign\SignatureWorkflow;
    use JTL\DB\DbInterface;
    use Plugin\blocksign_esign\Orders;
    use Plugin\blocksign_esign\Settings;
    use Plugin\blocksign_esign\Worker;

    define('C_WARENKORBPOS_TYP_ARTIKEL', 1);
    define('BESTELLUNG_STATUS_STORNO', -1);

    final class FixtureDb implements DbInterface
    {
        public array $orders = [];
        public array $jobs = [];
        public bool $locked = false;

        public function getSingleObject(string $sql, array $params): ?stdClass
        {
            return str_contains($sql, 'FROM tbestellung b') ? ($this->orders[$params['id']] ?? null)
                : (isset($this->jobs[$params['id']]) ? (object) $this->jobs[$params['id']] : null);
        }

        public function getObjects(string $sql, array $params): array
        {
            return [(object) ['kArtikel' => 7, 'nAnzahl' => '1.000']];
        }

        public function getInts(string $sql, string $column, array $params): array
        {
            return $column === 'kKategorie' ? [21] : array_keys(array_filter(
                $this->jobs, static fn (array $job): bool => $job['next'] > 0 && $job['next'] <= time()
            ));
        }

        public function getSingleInt(string $sql, string $column): int
        {
            if (str_contains($sql, 'RELEASE_LOCK')) {
                $this->locked = false;
                return 1;
            }
            if ($this->locked) {
                return 0;
            }
            $this->locked = true;
            return 1;
        }

        public function getAffectedRows(string $sql, array $params): int
        {
            $this->jobs[$params['id']] = ['state' => $params['state'], 'next' => $params['next']];
            return 1;
        }
    }

    function requireState(bool $condition, string $failure): void
    {
        if (!$condition) {
            throw new RuntimeException($failure);
        }
    }

    require ($argv[1] ?? 'build/blocksign_esign') . '/src/load.php';
    $files = sys_get_temp_dir() . '/blocksign-jtl-' . bin2hex(random_bytes(8));
    mkdir($files, 0700);
    foreach (['agreement.pdf', 'category.pdf', 'download.pdf', 'ees.pdf', 'fes.pdf', 'qes.pdf', 'pod.pdf'] as $name) {
        file_put_contents($files . '/' . $name, "%PDF-1.7\nfixture\n%%EOF\n");
    }
    register_shutdown_function(static function () use ($files): void {
        foreach (glob($files . '/*.pdf') as $file) {
            unlink($file);
        }
        rmdir($files);
    });

    $settings = new Settings(['files' => $files, 'categories' => [21 => [
        'agreement' => 'category.pdf', 'placement' => ['signature_level' => 'fes', 'page' => 2],
    ]]], __DIR__);
    $db = new FixtureDb();
    foreach ([42, 43, 44] as $id) {
        $db->orders[$id] = (object) [
            'kBestellung' => $id, 'kWarenkorb' => $id + 5, 'kKunde' => 2, 'kWaehrung' => 1,
            'cStatus' => 1, 'cRegistriert' => $id === 44 ? 'N' : 'Y', 'cMail' => 'member@example.test',
            'fGesamtsumme' => $id === 43 ? '0.00' : '25.00', 'refunded' => false, 'dBezahltDatum' => '0000-00-00 00:00:00',
        ];
    }
    $orders = new Orders($db);
    $orders->register(42, $settings);
    $orders->register(42, $settings);
    $orders->register(43, $settings);
    $orders->register(44, $settings);
    requireState(array_keys($db->jobs) === [42, 43], 'a duplicate or unsigned guest enrollment was accepted');
    $snapshot = $orders->find(42);
    requireState($snapshot['documents'][0]['file'] === 'category.pdf' && $snapshot['documents'][0]['placement']['signature_level'] === 'fes',
        'the configuration did not select the category document and its placement');

    $documentId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    $requestId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    $base = '/api/v1/signature-requests/' . $requestId;
    $calls = 0;
    $workflow = new SignatureWorkflow(new Client(static function (string $method, string $path, string $type, string $body) use (&$calls, $documentId, $requestId, $base): array {
        ++$calls;
        if ($path === '/api/v1/signature-requests') {
            $settings = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
            requireState($settings['signature_level'] === 'fes' && $settings['page'] === 2, 'configured placement was not sent');
        }
        return match ([$method, $path]) {
            ['POST', '/api/v1/documents'] => ['document_id' => $documentId],
            ['POST', '/api/v1/signature-requests'] => ['request_id' => $requestId],
            ['POST', $base . '/send'] => ['sent_at' => date(DATE_ATOM)],
            ['GET', $base] => ['document_id' => $documentId, 'request_id' => $requestId, 'completed' => true,
                'signers' => [['email' => 'member@example.test', 'signed_at' => date(DATE_ATOM)]]],
        };
    }));
    $worker = new Worker($orders, $settings);
    $worker->run($workflow);
    requireState($calls === 4 && !$orders->allowed($db->orders[42], $orders->find(42)) && $orders->allowed($db->orders[43], $orders->find(43)),
        'the worker did not distinguish an unpaid order from a free order');

    $db->orders[42]->dBezahltDatum = '2026-11-26 12:00:00';
    $worker->run($workflow);
    requireState($calls === 8 && $orders->allowed($db->orders[42], $orders->find(42)), 'the paid order did not unlock after its signature');

    $db->orders[42]->kKunde = 99;
    requireState(!$orders->allowed($db->orders[42], $orders->find(42)), 'a different customer retained the protected download');
    $db->orders[42]->kKunde = 2;
    $db->orders[42]->cMail = 'other@example.test';
    requireState(!$orders->allowed($db->orders[42], $orders->find(42)), 'a reassigned signer retained the protected download');
    $db->orders[42]->cMail = 'member@example.test';

    $db->orders[45] = (object) [
        'kBestellung' => 45, 'kWarenkorb' => 50, 'kKunde' => 2, 'kWaehrung' => 1,
        'cStatus' => 1, 'cRegistriert' => 'Y', 'cMail' => 'member@example.test',
        'fGesamtsumme' => '25.00', 'refunded' => false, 'dBezahltDatum' => '2026-11-26 12:00:00',
    ];
    $orders->register(45, $settings);
    $sendCalls = 0;
    $statusCalls = 0;
    $complete = false;
    $ambiguousSend = new SignatureWorkflow(new Client(static function (string $method, string $path) use (
        &$sendCalls, &$statusCalls, &$complete, $documentId, $requestId, $base
    ): array {
        return match ([$method, $path]) {
            ['POST', '/api/v1/documents'] => ['document_id' => $documentId],
            ['POST', '/api/v1/signature-requests'] => ['request_id' => $requestId],
            ['POST', $base . '/send'] => (static function () use (&$sendCalls): never {
                ++$sendCalls;
                throw new RuntimeException('Simulated lost response after accepting the invitation.');
            })(),
            ['GET', $base] => (static function () use (&$statusCalls, &$complete, $documentId, $requestId): array {
                ++$statusCalls;
                return ['document_id' => $documentId, 'request_id' => $requestId, 'sent_at' => date(DATE_ATOM),
                    'completed' => $complete, 'signers' => $complete
                        ? [['email' => 'member@example.test', 'signed_at' => date(DATE_ATOM)]] : []];
            })(),
        };
    }));
    $worker->run($ambiguousSend);
    requireState($sendCalls === 1 && $orders->find(45)['documents'][0]['phase'] === 'verify_send',
        'an ambiguous invitation result was not persisted for reconciliation');
    $db->jobs[45]['next'] = time();
    $worker->run($ambiguousSend);
    requireState($sendCalls === 1 && $statusCalls === 1 && $orders->find(45)['documents'][0]['phase'] === 'status',
        'the worker repeated an email-producing invitation instead of reconciling its status');
    $complete = true;
    $db->jobs[45]['next'] = time();
    $worker->run($ambiguousSend);
    requireState($sendCalls === 1 && $statusCalls === 2 && $orders->allowed($db->orders[45], $orders->find(45)),
        'the reconciled invitation did not complete without a duplicate send');

    $db->orders[42]->refunded = true;
    requireState(!$orders->allowed($db->orders[42], $orders->find(42)), 'a refunded order retained its download');
    $db->orders[43]->cStatus = BESTELLUNG_STATUS_STORNO;
    requireState(!$orders->allowed($db->orders[43], $orders->find(43)), 'a cancelled order retained its download');
    requireState(!$db->locked, 'the worker did not release its advisory lock');

    $archive = sys_get_temp_dir() . '/blocksign-jtl-archive-' . bin2hex(random_bytes(8));
    mkdir($archive, 0700);
    register_shutdown_function(static function () use ($archive): void {
        foreach (glob($archive . '/jtl-*/*') ?: [] as $file) {
            unlink($file);
        }
        foreach (glob($archive . '/jtl-*') ?: [] as $folder) {
            rmdir($folder);
        }
        rmdir($archive);
    });

    $paritySettings = new Settings([
        'files' => $files,
        'archive' => $archive,
        'categories' => [21 => [
            'agreement' => 'ees.pdf',
            'download' => 'download.pdf',
            'placement' => ['signature_level' => 'aes', 'page' => 1, 'x' => 10, 'y' => 20],
            'documents' => implode("\n", [
                'fes.pdf | FES | 1 | 30 | 40',
                'qes.pdf | QES | 1 | 50 | 60',
                'pod.pdf | POD',
            ]),
        ]],
    ], __DIR__);
    $parityDb = new FixtureDb();
    $parityDb->orders[46] = (object) [
        'kBestellung' => 46, 'kWarenkorb' => 51, 'kKunde' => 2, 'kWaehrung' => 1,
        'cStatus' => 1, 'cRegistriert' => 'Y', 'cMail' => 'member@example.test',
        'fGesamtsumme' => '0.00', 'refunded' => false, 'dBezahltDatum' => '0000-00-00 00:00:00',
    ];
    $parityOrders = new Orders($parityDb);
    $parityOrders->register(46, $paritySettings);

    $sequence = 0;
    $documents = [];
    $requests = [];
    $levels = [];
    $sendCounts = [];
    $deliveryInvites = 0;
    $pdf = "%PDF-1.4\nBlockSign JTL evidence\n%%EOF\n";
    $parityClient = new Client(static function (string $method, string $path, string $type, string $body) use (
        &$sequence, &$documents, &$requests, &$levels, &$sendCounts, &$deliveryInvites, $pdf
    ): array|string {
        if ($method === 'POST' && ($path === '/api/v1/documents' || $path === '/api/upload-document')) {
            $id = sprintf('10000000-0000-0000-0000-%012d', ++$sequence);
            $documents[$id] = $path === '/api/upload-document' ? 'pod' : 'signature';
            return [$path === '/api/upload-document' ? 'uuid' : 'document_id' => $id];
        }
        if ($method === 'POST' && $path === '/api/v1/signature-requests') {
            $payload = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
            $request = sprintf('20000000-0000-0000-0000-%012d', ++$sequence);
            $requests[$request] = $payload['document_id'];
            $levels[] = $payload['signature_level'];
            return ['request_id' => $request];
        }
        if ($method === 'POST' && preg_match('~/api/v1/signature-requests/([^/]+)/send$~D', $path, $match)) {
            $sendCounts[$match[1]] = ($sendCounts[$match[1]] ?? 0) + 1;
            return ['sent_at' => date(DATE_ATOM)];
        }
        if ($method === 'GET' && preg_match('~/api/v1/signature-requests/([^/]+)$~D', $path, $match)) {
            return ['document_id' => $requests[$match[1]], 'request_id' => $match[1], 'completed' => true,
                'signers' => [['email' => 'member@example.test', 'signed_at' => date(DATE_ATOM)]]];
        }
        if ($method === 'POST' && $path === '/api/invite-for-sign') {
            ++$deliveryInvites;
            $payload = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
            return ['uuid' => $payload['uuid'], 'email' => $payload['email'], 'success' => 'invitation email sent'];
        }
        if ($method === 'GET' && str_starts_with($path, '/api/documents/signed_status?')) {
            return ['success' => 'Document is signed'];
        }
        if ($method === 'GET' && str_starts_with($path, '/api/download-document?')) {
            return $pdf;
        }
        if ($method === 'GET' && preg_match('~/api/v1/signature-requests/([^/]+)/document$~D', $path)) {
            return $pdf;
        }
        if ($method === 'GET' && preg_match('~/api/v1/signature-requests/([^/]+)/audit-trail$~D', $path, $match)) {
            return ['request_id' => $match[1], 'signatures' => []];
        }
        throw new RuntimeException('Unexpected parity request: ' . $method . ' ' . $path);
    });
    $parityWorker = new Worker($parityOrders, $paritySettings);
    $parityArchive = new EvidenceArchive($parityClient);
    for ($attempt = 0; $attempt < 12 && $parityDb->jobs[46]['next'] !== 0; ++$attempt) {
        $parityDb->jobs[46]['next'] = time();
        $parityWorker->run(new SignatureWorkflow($parityClient), $parityArchive);
    }

    $parityState = $parityOrders->find(46);
    requireState($parityDb->jobs[46]['next'] === 0 && $parityOrders->allowed($parityDb->orders[46], $parityState),
        'the complete EES/FES/QES/POD workflow did not unlock the JTL-Shop order');
    requireState($levels === ['aes', 'fes', 'qes'], 'the configured EES, FES and QES levels were not preserved');
    requireState(count($sendCounts) === 3 && max($sendCounts) === 1 && $deliveryInvites === 1,
        'the parity workflow sent a duplicate signature or delivery invitation');
    requireState(count(glob($archive . '/jtl-46/*.pdf') ?: []) === 4
        && count(glob($archive . '/jtl-46/*.audit.json') ?: []) === 3,
        'the signed PDFs, delivery proof or audit trails were not archived completely');
    requireState(!$parityDb->locked, 'the parity worker did not release its advisory lock');
    echo "PASS JTL-Shop payments, assignments, EES/FES/QES/POD, evidence archive, duplicate-send protection, and revoked downloads\n";
}
