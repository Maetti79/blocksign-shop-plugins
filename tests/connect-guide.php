<?php
declare(strict_types=1);

use BlockSign\ESign\Connect;
use BlockSign\ESign\ConnectGuide;

require_once __DIR__ . '/../packages/php/src/Connect.php';
require_once __DIR__ . '/../packages/php/src/ConnectGuide.php';

function verifyGuide(bool $ok): void
{
    if (!$ok) {
        throw new LogicException('Connect guide assertion failed');
    }
}

$ready = json_decode(file_get_contents(__DIR__ . '/connect-v1.json'), true, 16, JSON_THROW_ON_ERROR)['status'];
$ready['integration_id'] = 'woocommerce';
$setup = ['billing_state'=>'setup_required', 'next_action'=>'complete_billing_setup', 'can_send'=>false] + $ready;
$debt = ['billing_state'=>'past_due', 'next_action'=>'resolve_billing_issue', 'can_send'=>false] + $ready;
foreach (['https://blocksign.io/connect', Connect::BILLING] as $url) {
    verifyGuide(substr_count(ConnectGuide::terminalQr($url), "\n") === 19);
}
verifyGuide(ConnectGuide::terminalQr(Connect::BILLING . '?code=private') === '');
function simulate(array $initial, array $response, string $id = 'woocommerce', bool $available = true, bool $wait = true): array
{
    $elapsed = $reads = $shown = 0;
    $result = ConnectGuide::guideBilling(
        $id, $initial,
        static function () use (&$reads, $response) { ++$reads; return $response; },
        static function ($url) use (&$shown) { verifyGuide($url === Connect::BILLING); ++$shown; },
        $wait, static fn() => $available,
        static function ($seconds) use (&$elapsed) { verifyGuide($seconds === 5); $elapsed += $seconds; },
        static function () use (&$elapsed) { return $elapsed; },
    );
    return [$result[0], $result[1], $elapsed, $reads, $shown];
}

foreach ([$setup, $debt] as $first) {
    verifyGuide(simulate($first, $ready) === [$ready, null, 5, 1, 1]);
}
$shop = ['integration_id'=>'shopify'] + $ready;
verifyGuide(simulate(['integration_id'=>'shopify'] + $setup, $shop, 'shopify') === [$shop, null, 5, 1, 1]);
verifyGuide(simulate($debt, $ready, 'woocommerce', false) === [$debt, 'billing_page_unavailable', 0, 0, 0]);
verifyGuide(simulate($setup, $ready, 'woocommerce', true, false) === [$setup, 'check_status_after_billing', 0, 0, 1]);
verifyGuide(simulate($debt, $debt) === [$debt, 'check_status_after_billing', 295, 59, 1]);
$wrong = ['billing_manage_url'=>'https://elsewhere.invalid'] + $setup;
verifyGuide(simulate($wrong, $ready) === [$wrong, 'billing_page_unavailable', 0, 0, 0]);
foreach (['contact_workspace_admin', 'reauthorize'] as $next) {
    $stop = ['next_action'=>$next] + $setup;
    verifyGuide(simulate($stop, $ready) === [$stop, null, 0, 0, 0]);
}
try {
    simulate($setup, ['installation_id'=>'other'] + $ready);
    throw new LogicException('Expected tenant mismatch');
} catch (RuntimeException $error) {
    verifyGuide($error->getMessage() === 'connection_mismatch');
}
echo "PASS PHP setup, payment issue, admin role, restricted URL, Shopify, timeout and installation checks\n";

$elapsed = $reads = 0;
$delays = [];
[$result, $action] = ConnectGuide::guideBilling(
    'woocommerce', ['retry_after' => 9] + $setup,
    static function (int $remaining) use (&$reads, &$elapsed, $setup, $ready) {
        verifyGuide($remaining === (300 - $elapsed) * 1000);
        if (++$reads === 1) { throw new RuntimeException('slow_down', 31); }
        return $reads === 2 ? ['retry_after' => 12] + $setup : $ready;
    },
    static fn() => null, true, static fn() => true,
    static function ($seconds) use (&$elapsed, &$delays) { $elapsed += $seconds; $delays[] = $seconds; },
    static function () use (&$elapsed) { return $elapsed; },
);
verifyGuide($result === $ready && $action === null && $delays === [9,31,12]);
$reduced = ['missing_scopes' => ['signatures:write']] + $setup;
verifyGuide(simulate($reduced, $ready) === [$reduced, null, 0, 0, 0]);
verifyGuide(simulate($setup, $reduced) === [$reduced, null, 5, 1, 1]);
foreach (['cancelled', 'reauthorize'] as $error) {
    try {
        ConnectGuide::guideBilling('woocommerce', $setup, static fn() => throw new RuntimeException($error),
            static fn() => null, true, static fn() => true, static fn() => null);
        throw new LogicException('Expected an interrupted poll');
    } catch (RuntimeException $e) { verifyGuide($e->getMessage() === $error); }
}
echo "PASS PHP server delay, throttling, reduced grant, cancellation and revoked access\n";

foreach ([$setup, $debt] as $initial) {
    $shown = 0;
    $result = ConnectGuide::guideBilling(
        'woocommerce', $initial, static fn() => $ready,
        static function ($url) use (&$shown) { verifyGuide($url === ''); ++$shown; },
        true, static fn() => throw new LogicException('Unexpected billing request'), static fn() => null,
        sameBrowser: true
    );
    verifyGuide($shown === 1 && $result === [$ready, null]);
}
$uri = 'https://blocksign.io/connect#code=ABCD-EFGH';
verifyGuide(str_contains(ConnectGuide::approvalSvg($uri, 'ABCD-EFGH'), '<svg'));
verifyGuide(ConnectGuide::approvalSvg($uri, 'ABCD-OTHER') === '');
verifyGuide(ConnectGuide::terminalQr($uri, 'ABCD-OTHER') === '');
