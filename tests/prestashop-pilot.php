<?php

declare(strict_types=1);

use BlockSign\ESign\Client;
use BlockSign\ESign\SignatureWorkflow;

define('_PS_VERSION_', '9.0.0');
define('_PS_ROOT_DIR_', __DIR__);
define('_DB_PREFIX_', 'ps_');
define('_COOKIE_KEY_', 'fixture');

$files = sys_get_temp_dir() . '/blocksign-presta-test-' . bin2hex(random_bytes(8));
putenv('BLOCKSIGN_ESIGN_FILES=' . $files);
mkdir($files, 0700);
file_put_contents($files . '/agreement.pdf', "%PDF-1.7\nagreement\n%%EOF\n");
file_put_contents($files . '/download.pdf', '%PDF download');
file_put_contents($files . '/mandate.pdf', "%PDF-1.7\nmandate\n%%EOF\n");
register_shutdown_function(static function () use ($files): void {
    unlink($files . '/agreement.pdf');
    unlink($files . '/download.pdf');
    unlink($files . '/mandate.pdf');
    unlink($files . '/custom-agreement.pdf');
    unlink($files . '/custom-download.pdf');
    if (file_exists($files . '/category-terms.pdf')) {
        unlink($files . '/category-terms.pdf');
    }
    rmdir($files);
});

#[AllowDynamicProperties]
class Module
{
    public object $context;
    public array $hooks = [];

    public function __construct()
    {
        $this->context = (object) ['shop' => (object) ['id' => 2]];
    }

    public function registerHook(array|string $hooks): bool
    {
        $this->hooks = (array) $hooks;
        return true;
    }
}

class Shop
{
    public static function isFeatureActive(): bool { return false; }
}

class Configuration
{
    public static array $productFlags = [];
    public static int $shippingStatus = 0;

    public static function getGlobalValue(string $key): int { return self::$shippingStatus; }
    public static function updateGlobalValue(string $key, int $value): bool
    {
        self::$shippingStatus = $value;
        return true;
    }

    public static function updateValue(string $key, int|string $value, bool $html, ?int $group, int $shop): bool
    {
        self::$productFlags[$shop][$key] = $value;
        return true;
    }

    public static function get(string $key, ...$context): int|string
    {
        if (str_starts_with($key, 'BLOCKSIGN_ESIGN_ACCESS_GROUP_') || str_starts_with($key, 'BLOCKSIGN_ESIGN_SHIPPING_FLAG_') || str_starts_with($key, 'BLOCKSIGN_ESIGN_PRODUCT_FLAG_') || str_starts_with($key, 'BLOCKSIGN_ESIGN_PRODUCT_FILES_')) {
            return self::$productFlags[$context[2]][$key] ?? 0;
        }
        return match ($key) {
            'BLOCKSIGN_ESIGN_PRODUCT' => 99,
            'BLOCKSIGN_ESIGN_PREORDER' => $GLOBALS['preorder_mode'] ?? 0,
            'BLOCKSIGN_ESIGN_TIMING_RULES' => $GLOBALS['timing_rules'] ?? '',
            'BLOCKSIGN_ESIGN_CATEGORY_DOCUMENTS' => $GLOBALS['category_documents'] ?? '',
            'BLOCKSIGN_ESIGN_SCOPE' => $GLOBALS['configured_scope'] ?? '',
            'BLOCKSIGN_ESIGN_DOCUMENTS' => 'mandate.pdf | FES | 3 | 25 | 40',
            'BLOCKSIGN_ESIGN_SIGNATURE' => '{"signature_level":"qes","page":2,"x":12.5,"y":0}',
            'PS_UNIDENTIFIED_GROUP' => 1,
            'PS_GUEST_GROUP' => 2,
            'PS_CUSTOMER_GROUP' => 3,
            'PS_OS_CANCELED' => 6,
            'PS_OS_REFUND' => 7,
            'PS_OS_ERROR' => 8,
        };
    }
}

class Order
{
    public int $id_shop = 2;
    public int $id_lang = 1;
    public int $id_customer = 81;
    public int $id_cart = 7;
    public static bool $paid = false;
    public static bool $paidOrder = false;
    public static int $storedShippingState = 0;
    public static array $storedShippingItems = [];
    public static string $storedCreatedAt = '';
    public string $date_add;
    public int $current_state = 2;

    public function getCurrentOrderState(): object
    {
        return (object) ['paid' => self::$paid, 'shipped' => false, 'delivery' => false];
    }

    public string $module = 'free_order';
    public string $total_paid_tax_incl = '0.000000';

    public function __construct(public int $id)
    {
        if (self::$paidOrder) {
            $this->module = 'ps_checkpayment';
            $this->total_paid_tax_incl = '10.000000';
        }
        if (self::$storedShippingState) {
            $this->current_state = self::$storedShippingState;
        }
        $this->items = self::$storedShippingItems;
        $this->date_add = self::$storedCreatedAt ?: date('Y-m-d H:i:s');
    }

    public array $items = [];

    public function getProductsDetail(): array
    {
        return $this->items ?: [['product_id' => '99', 'product_quantity' => '1', 'product_quantity_refunded' => '0']];
    }
}

#[AllowDynamicProperties]
class OrderState
{
    public bool $deleted = false;
    public array $name = [];

    public function __construct(public int $id = 0) {}

    public function add(): bool
    {
        $this->id = 19;
        check($this->paid && $this->logable && count($this->name) === 2, 'invalid dispatch status settings');
        return true;
    }
}

class Language
{
    public static function getLanguages(bool $active): array
    {
        return [['id_lang' => 1, 'iso_code' => 'de'], ['id_lang' => 2, 'iso_code' => 'en']];
    }
}

class OrderHistory
{
    public int $id_order;

    public function changeIdOrderState(int $id, Order $order, bool $existingPayment): void
    {
        $GLOBALS['module']->hookActionOrderStatusUpdate(['newOrderStatus' => (object) [
            'id' => $id, 'shipped' => false, 'delivery' => false,
        ], 'id_order' => $order->id]);
        Order::$storedShippingState = $id;
    }

    public function add(): bool
    {
        $GLOBALS['shipping_history_writes'] = ($GLOBALS['shipping_history_writes'] ?? 0) + 1;
        return true;
    }
}

class TestModuleError extends RuntimeException {}
class_alias(TestModuleError::class, 'PrestaShop\PrestaShop\Core\Module\Exception\ModuleErrorException');

class Product
{
    public bool $is_virtual;

    public function __construct(int $id)
    {
        $this->is_virtual = $id !== 100;
    }

    public function getCategories(): array { return ['21']; }
    public function getAttachments(int $language): array { return []; }
}

class ProductDownload
{
    public static bool $active = false;

    public static function getIdFromIdProduct(int $id): int
    {
        return self::$active ? 1 : 0;
    }
}

class Validate
{
    public static function isEmail(string $email): bool
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
    }

    public static function isLoadedObject(object $model): bool
    {
        return $model->id > 0;
    }
}

class Cart
{
    public const BOTH = 3;
    public int $id = 7;
    public int $id_shop = 2;
    public int $id_lang = 1;
    public int $id_customer = 81;
    public int $id_currency = 1;

    public function getOrderTotal(bool $tax, int $type): float { return 10.0; }
    public function getProducts(): array
    {
        return $GLOBALS['cart_items'] ?? [['id_product' => '99', 'id_product_attribute' => '0', 'cart_quantity' => '1']];
    }
    public function OrderExists(): bool { return false; }
}

class Customer
{
    public static bool $guest = false;
    public static string $accountEmail = 'guest@example.com';
    public bool $active = true;
    public bool $deleted = false;
    public bool $is_guest;
    public string $email;

    public function __construct(public int $id = 81)
    {
        $this->is_guest = self::$guest;
        $this->email = self::$accountEmail;
    }

    public function isLogged(bool $allowGuest): bool { return $allowGuest; }

    public function addGroups(array $groups): void
    {
        $GLOBALS['group_additions'][] = $groups;
        Db::$groups[$this->id] = array_values(array_unique(array_merge(Db::$groups[$this->id] ?? [], $groups)));
    }
}

class TestRedirect extends RuntimeException {}

class Tools
{
    public static function redirect(string $url): never { throw new TestRedirect($url); }
    public static function getToken(bool $page): string { return 'test-token'; }
}

class Db
{
    public const INSERT_IGNORE = 2;
    public static array $row = [];
    public static array $preorder = [];
    public static array $groups = [81 => [3]];

    public function getValue(string $query, bool $cache): int
    {
        if (str_contains($query, 'group_shop')) {
            return str_contains($query, 'gs.id_group = 20 AND gs.id_shop = 2') ? 20 : 0;
        }
        if (preg_match('/WHERE id_customer = (\d+) AND id_group = (\d+)$/D', $query, $parts)) {
            return in_array((int) $parts[2], self::$groups[(int) $parts[1]] ?? [], true) ? (int) $parts[2] : 0;
        }
        throw new RuntimeException('Unexpected customer-group query.');
    }

    public function delete(string $table, string $where): bool
    {
        return true;
    }

    public function Affected_Rows(): int
    {
        return 1;
    }

    public static function getInstance(): self
    {
        return new self();
    }

    public function insert(string $table, array $data, bool $nulls, bool $cache, int $mode): bool
    {
        if ($table === 'blocksign_esign_preorder') {
            self::$preorder = self::$preorder ?: $data + ['used' => 0];
            return true;
        }
        check($table === 'blocksign_esign' && $mode === self::INSERT_IGNORE, 'unexpected insertion');
        self::$row = self::$row ?: $data;
        return true;
    }

    public function getRow(string $sql, bool $cache): array
    {
        if (str_contains($sql, 'blocksign_esign_preorder')) {
            return self::$preorder;
        }
        check(str_ends_with($sql, 'id_order = 42') && !$cache, 'unexpected state lookup');
        return self::$row;
    }

    public function update(string $table, array $data, string $where): bool
    {
        if ($table === 'blocksign_esign_preorder') {
            self::$preorder = array_replace(self::$preorder, $data);
            return true;
        }
        check($table === 'blocksign_esign' && $where === 'id_order = 42', 'unexpected state update');
        self::$row = array_replace(self::$row, $data);
        return true;
    }
}

function pSQL(string $value, bool $html = false): string
{
    return $value;
}

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

require ($argv[1] ?? 'build/blocksignesign') . '/blocksignesign.php';

$order = new Order(42);
$module = new BlocksignEsign();
$customer = (object) ['id' => 81, 'email' => 'guest@example.com'];
$order->total_paid_tax_incl = '10.000000';
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(Db::$row === [], 'paid order should not be registered');

Order::$paidOrder = true;
$order = new Order(42);
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$row = Db::$row;
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(Db::$row === $row, 'duplicate order hook reset the workflow or access token');
check(strlen($row['access_token']) === 64, 'missing order token');
check(!BlocksignEsign::downloadAllowed($order, json_decode($row['state'], true)), 'unsigned download unlocked');

$documents = ['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'];
$requests = ['cccccccc-cccc-cccc-cccc-cccccccccccc', 'dddddddd-dddd-dddd-dddd-dddddddddddd'];
$uploads = 0;
$secondSigned = false;
$workflow = new SignatureWorkflow(new Client(static function (string $method, string $path, string $type, string $body) use (
    $documents, $requests, &$uploads, &$secondSigned
): array {
    if ($path === '/api/v1/documents') {
        check($method === 'POST' && $uploads < 2, 'duplicate upload');
        check(str_contains($body, $uploads === 0 ? "%PDF-1.7\nagreement\n%%EOF\n" : "%PDF-1.7\nmandate\n%%EOF\n"), 'wrong file uploaded');
        return ['document_id' => $documents[$uploads++]];
    }
    $index = $uploads - 1;
    $request = $requests[$index];
    $base = "/api/v1/signature-requests/$request";
    if ($path === '/api/v1/signature-requests') {
        $payload = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
        $expected = $index === 0 ? ['qes', 2, 12.5, 0] : ['fes', 3, 25, 40];
        check([$payload['signature_level'], $payload['page'], $payload['x'], $payload['y']] === $expected,
            'configured placement not sent to BlockSign');
        return ['request_id' => $request];
    }
    return match ([$method, $path]) {
        ['POST', "$base/send"] => ['sent_at' => '2026-11-26T10:00:00Z'],
        ['GET', $base] => [
            'document_id' => $documents[$index],
            'request_id' => $request,
            'completed' => $index === 0 || $secondSigned,
            'signers' => [['email' => 'guest@example.com', 'signed_at' => '2026-11-26T11:00:00Z']],
        ],
    };
}));
$before = Db::$row;
BlocksignEsign::processOrder(42, $workflow);
check($uploads === 0 && Db::$row === $before, 'unpaid order must wait untouched for payment');
Order::$paid = true;
check(!BlocksignEsign::downloadAllowed($order, json_decode(Db::$row['state'], true)), 'payment alone unlocked the download');
BlocksignEsign::processOrder(42, $workflow);
$state = json_decode(Db::$row['state'], true);
check($state['documents'][0]['completed'] && !$state['documents'][1]['completed'], 'each signature must be tracked separately');
check(!BlocksignEsign::downloadAllowed($order, $state), 'one signature must not unlock the download');
check(Db::$row['next_attempt'] > 0, 'next required document was not scheduled');
BlocksignEsign::processOrder(42, $workflow);
check(!BlocksignEsign::downloadAllowed($order, json_decode(Db::$row['state'], true)), 'pending second signature unlocked the download');
$secondSigned = true;
BlocksignEsign::processOrder(42, $workflow);
$state = json_decode(Db::$row['state'], true);
check($uploads === 2, 'expected exactly two uploads');
check(BlocksignEsign::downloadAllowed($order, $state), 'signed download remains locked');
check(Db::$row['next_attempt'] === 0, 'completed workflow should stop polling');
Order::$paid = false;
check(!BlocksignEsign::downloadAllowed($order, $state), 'unconfirmed payment must keep a signed download locked');
Order::$paid = true;
$order->current_state = 6;
check(!BlocksignEsign::downloadAllowed($order, $state), 'cancelled order remained eligible');
echo "PASS PrestaShop pilot with mocked BlockSign API\n";

Db::$row = [];
$configured_scope = '{"mode":"category","category_id":22}';
$order = new Order(42);
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(Db::$row === [], 'unrelated category matched');

$configured_scope = '{"mode":"category","category_id":21}';
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(isset(json_decode(Db::$row['state'], true)['downloads'][99]), 'configured category did not match');

Db::$row = [];
$configured_scope = '{"mode":"all","category_id":0}';
ProductDownload::$active = true;
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(Db::$row === [], 'catalog-wide scope selected a native download');
ProductDownload::$active = false;
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(isset(json_decode(Db::$row['state'], true)['downloads'][99]), 'catalog-wide scope did not select eligible product');
echo "PASS PrestaShop product scopes\n";

require ($argv[1] ?? 'build/blocksignesign') . '/upgrade/upgrade-0.6.0.php';
check(upgrade_module_0_6_0($module), 'product hooks could not be installed during upgrade');
check($module->hooks === ['actionProductFormBuilderModifier', 'actionAfterUpdateProductFormHandler'], 'upgrade omitted product form hooks');
$configured_scope = '{"mode":"flagged","category_id":0}';
Db::$row = [];
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(Db::$row === [], 'unmarked product was selected');

$module->hookActionAfterUpdateProductFormHandler([
    'id' => 99, 'form_data' => ['options' => ['blocksign_esign_required' => true]],
]);
class TestRegex
{
    public function __construct(string $pattern)
    {
    }
}
class_alias(TestRegex::class, 'Symfony\Component\Validator\Constraints\Regex');
$builder = new class {
    public array $checkbox = [];
    public function has(string $name): bool { return $name === 'options'; }
    public function get(string $name): self { return $this; }
    public function add(string $name, string $type, array $options): void { $this->checkbox[$name] = $options; }
};
$module->hookActionProductFormBuilderModifier(['id' => 99, 'form_builder' => $builder, 'options' => ['shop_id' => 2]]);
check($builder->checkbox['blocksign_esign_required']['data'] === true, 'checkbox did not load the saved flag');
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(isset(json_decode(Db::$row['state'], true)['downloads'][99]), 'saved product checkbox did not select the product');

$module->hookActionAfterUpdateProductFormHandler([
    'id' => 99, 'form_data' => ['options' => ['blocksign_esign_required' => false]],
]);
Db::$row = [];
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
check(Db::$row === [], 'unchecked product was still selected');
echo "PASS PrestaShop product checkbox and upgrade\n";

file_put_contents($files . '/custom-agreement.pdf', "%PDF-1.7\ncustom agreement\n%%EOF\n");
file_put_contents($files . '/custom-download.pdf', '%PDF custom download');
$module->hookActionAfterUpdateProductFormHandler([
    'id' => 99,
    'form_data' => ['options' => [
        'blocksign_esign_required' => true,
        'blocksign_esign_agreement_file' => 'custom-agreement.pdf',
        'blocksign_esign_download_file' => 'custom-download.pdf',
    ]],
]);
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$state = json_decode(Db::$row['state'], true);
check($state['documents'][0]['file'] === 'custom-agreement.pdf', 'custom agreement was not selected');
check($state['documents'][1]['file'] === 'mandate.pdf', 'additional documents were lost');
check($state['downloads'][99]['file'] === 'custom-download.pdf' && $state['downloads'][99]['hash'] === hash('sha256', '%PDF custom download'),
    'custom download was not pinned at checkout');
echo "PASS PrestaShop product-specific PDFs\n";

$configured_scope = '{"mode":"all","category_id":0}';
$order->items = [
    ['product_id' => '99', 'product_quantity' => '1', 'product_quantity_refunded' => '0'],
    ['product_id' => '100', 'product_quantity' => '1', 'product_quantity_refunded' => '0'],
    ['product_id' => '101', 'product_quantity' => '2', 'product_quantity_refunded' => '0'],
];
Db::$row = [];
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$state = json_decode(Db::$row['state'], true);
check(array_keys($state['downloads']) === [99, 101], 'mixed cart selected the wrong products');
check(count($state['documents']) === 3, 'the two agreements and shared mandate were not deduplicated correctly');
check(BlocksignEsign::orderEligible($order, $state), 'valid mixed order was rejected');
check(\BlockSign\ESign\OrderFiles::download($state, 100) === null, 'unprotected line has a private download');
$order->items[2]['product_quantity_refunded'] = '1';
check(!BlocksignEsign::orderEligible($order, $state), 'refunded protected line remained eligible');
echo "PASS PrestaShop mixed cart and shared-document deduplication\n";

file_put_contents($files . '/category-terms.pdf', "%PDF-1.7\ncategory terms\n%%EOF\n");
$category_documents = '21 | category-terms.pdf | FES | 1 | 50 | 50';
Db::$row = [];
$order = new Order(42);
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$state = json_decode(Db::$row['state'], true);
check(array_column($state['documents'], 'file') === ['custom-agreement.pdf', 'mandate.pdf', 'category-terms.pdf'],
    'matching category document was not included');
echo "PASS PrestaShop category-specific documents\n";

$preorder_mode = 1;
$configured_scope = '{"mode":"product","category_id":0}';
$module->context->cart = new Cart();
$module->context->customer = new Customer();
$module->context->controller = (object) ['module' => (object) ['name' => 'ps_checkpayment']];
$module->context->link = new class {
    public function getModuleLink(): string { return '/blocksign/preorder'; }
    public function getPageLink(): string { return '/order'; }
};
check(str_contains($module->hookDisplayPaymentTop(), 'Request BlockSign'), 'checkout did not offer a signing start');
$available = ['ps_checkpayment' => ['check'], 'stripe' => ['payment'], 'blocksigncheckout' => ['hosted checkout']];
$options = $available;
$module->hookActionPresentPaymentOptions(['paymentOptions' => &$options]);
check($options === [], 'unconfirmed cart still lists payment methods');
try {
    $module->hookActionValidateOrderBefore(['cart' => $module->context->cart]);
    check(false, 'direct payment validation bypassed the missing proof');
} catch (TestRedirect $error) {
    check($error->getMessage() === '/order', 'missing proof did not return the shopper to checkout');
}

$module->startCheckoutProof();
$proof = json_decode(Db::$preorder['state'], true);
foreach ($proof['documents'] as &$document) {
    $document['completed'] = true;
}
unset($document);
Db::$preorder['state'] = json_encode($proof);
$options = $available;
$module->hookActionPresentPaymentOptions(['paymentOptions' => &$options]);
check(array_keys($options) === ['ps_checkpayment', 'blocksigncheckout'] && $module->onlineCheckoutReady(),
    'an unsupported payment module remained available or the signed hosted checkout stayed closed');
$module->hookActionValidateOrderBefore(['cart' => $module->context->cart]);
check(Db::$preorder['used'] === 1, 'checkout proof was not consumed');

Db::$row = [];
$order = new Order(42);
$customer = $module->context->customer;
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$archived = json_decode(Db::$row['state'], true);
check($archived['timing'] === 'before_order' && \BlockSign\ESign\RequiredSignatures::complete($archived), 'order did not inherit completed cart proof');
check($archived['confirmed_currency_id'] === 1 && (float) $archived['confirmed_total'] === 10.0
    && $archived['confirmed_cart'] === [[99, 0, 1]], 'the signed cart, amount and currency were not pinned for online payment');
try {
    $module->hookActionValidateOrderBefore(['cart' => $module->context->cart]);
    check(false, 'consumed cart proof was reused');
} catch (TestRedirect $error) {
    check($error->getMessage() === '/order', 'proof replay did not return shopper to checkout');
}
echo "PASS PrestaShop confirmation before order and offline payment\n";

require ($argv[1] ?? 'build/blocksignesign') . '/upgrade/upgrade-0.11.0.php';
check(upgrade_module_0_11_0($module) && $module->hooks === ['actionOrderStatusUpdate'], 'shipping upgrade did not create status and hook');
$preorder_mode = 0;
$configured_scope = '{"mode":"product","category_id":0}';
Order::$storedShippingItems = [['product_id' => '100', 'product_quantity' => '1', 'product_quantity_refunded' => '0']];
Order::$paid = true;
$order = new Order(42);
$order->id_cart = 8;
$module->hookActionAfterUpdateProductFormHandler([
    'id' => 100, 'form_data' => ['options' => ['blocksign_esign_required' => false, 'blocksign_esign_shipping' => true]],
]);
$ship = ['newOrderStatus' => (object) ['id' => 4, 'shipped' => true, 'delivery' => false], 'id_order' => 42];
Db::$row = [];
Order::$storedCreatedAt = date('Y-m-d H:i:s', time() - 3600);
$module->hookActionOrderStatusUpdate($ship);
Order::$storedCreatedAt = '';
try {
    $module->hookActionOrderStatusUpdate($ship);
    check(false, 'marked physical order with missing state was allowed to ship');
} catch (TestModuleError $error) {
    check(str_contains($error->getMessage(), 'missing'), 'unexpected missing state error');
}

$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$shippingState = json_decode(Db::$row['state'], true);
check($shippingState['shipping_products'] === [100] && $shippingState['downloads'] === [], 'shipping order must not require a download');
try {
    $module->hookActionOrderStatusUpdate($ship);
    check(false, 'unconfirmed physical order was allowed to ship');
} catch (TestModuleError $error) {
    check(str_contains($error->getMessage(), 'required'), 'unexpected shipping hold error');
}
foreach ($shippingState['documents'] as &$document) {
    $document['completed'] = true;
}
unset($document);
Db::$row['state'] = json_encode($shippingState);
Order::$paid = false;
BlocksignEsign::processOrder(42, $workflow);
check(Order::$storedShippingState === 0, 'unpaid order became ready to ship');
Order::$paid = true;
BlocksignEsign::processOrder(42, $workflow);
check(Order::$storedShippingState === 19 && $shipping_history_writes === 1, 'paid confirmed order was not released');
BlocksignEsign::processOrder(42, $workflow);
check($shipping_history_writes === 1, 'repeat processing wrote duplicate shipping history');
$module->hookActionOrderStatusUpdate($ship);
echo "PASS PrestaShop physical order hold and shipping release\n";

Order::$storedShippingItems = [];
Order::$storedShippingState = 0;
Order::$paid = false;
$order = new Order(42);
$order->id_cart = 9;
$module->hookActionAfterUpdateProductFormHandler([
    'id' => 99, 'form_data' => ['options' => ['blocksign_esign_required' => false, 'blocksign_esign_access_group' => '20']],
]);
try {
    $module->hookActionAfterUpdateProductFormHandler([
        'id' => 99, 'form_data' => ['options' => ['blocksign_esign_required' => false, 'blocksign_esign_access_group' => '3']],
    ]);
    check(false, 'built-in customer group was accepted as membership group');
} catch (TestModuleError $error) {
    check(str_contains($error->getMessage(), 'custom BlockSign'), 'unexpected invalid group error');
}
Db::$row = [];
$group_additions = [];
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$access = json_decode(Db::$row['state'], true);
check($access['access_groups'] === [99 => 20] && $access['downloads'] === [], 'membership product did not pin its own access group');
BlocksignEsign::processOrder(42, $workflow);
check($group_additions === [], 'unpaid order activated a group');

foreach ($access['documents'] as &$document) {
    $document['completed'] = true;
}
unset($document);
Db::$row['state'] = json_encode($access);
Db::$row['created_at'] = time() - 8 * 86400;
Order::$paid = true;
Customer::$guest = true;
BlocksignEsign::processOrder(42, $workflow);
check($group_additions === [] && Db::$row['next_attempt'] > 0, 'guest acquired access or could not resume');
Customer::$guest = false;
Customer::$accountEmail = 'other@example.com';
BlocksignEsign::processOrder(42, $workflow);
check($group_additions === [], 'different account email acquired access');
Customer::$accountEmail = 'guest@example.com';
BlocksignEsign::processOrder(42, $workflow);
check($group_additions === [[20]] && Db::$groups[81] === [3, 20], 'confirmed account did not get group alongside existing membership');
check(json_decode(Db::$row['state'], true)['access_activated'] && Db::$row['next_attempt'] === 0, 'access activation was not recorded');
Db::$groups[81] = [3];
BlocksignEsign::processOrder(42, $workflow);
check($group_additions === [[20]], 'a retry re-added a manually removed group');
echo "PASS PrestaShop account access activation and idempotent retry\n";

$timing_rules = "category | 21 | before_order\nproduct | 101 | after_payment";
$configured_scope = '{"mode":"all","category_id":0}';
$preorder_mode = 0;
$category_documents = '';
Configuration::$productFlags = [2 => [
    'BLOCKSIGN_ESIGN_PRODUCT_FILES_101' => json_encode(['agreement' => 'custom-agreement.pdf']),
]];
Db::$preorder = Db::$row = [];
$module->context->cart->id = 8;
$cart_items = [
    ['id_product' => '99', 'id_product_attribute' => '0', 'cart_quantity' => '1'],
    ['id_product' => '101', 'id_product_attribute' => '0', 'cart_quantity' => '1'],
];
check(str_contains($module->hookDisplayPaymentTop(), 'Request BlockSign'), 'a category rule did not start preorder signing');
$module->startCheckoutProof();
$preview = json_decode(Db::$preorder['state'], true);
check(array_column($preview['documents'], 'timing') === ['before_order', 'before_order', 'after_payment'],
    'product override or shared-document deduplication selected the wrong timing');
foreach ($preview['documents'] as &$doc) {
    $doc['completed'] = $doc['timing'] === 'before_order';
}
unset($doc);
Db::$preorder['state'] = json_encode($preview);
$options = $available;
$module->hookActionPresentPaymentOptions(['paymentOptions' => &$options]);
check(array_keys($options) === ['ps_checkpayment', 'blocksigncheckout'], 'later documents still blocked the supported payment options');
$module->hookActionValidateOrderBefore(['cart' => $module->context->cart]);

Order::$paidOrder = true;
Order::$paid = false;
$order = new Order(42);
$order->id_cart = 8;
$order->items = [
    ['product_id' => '99', 'product_quantity' => '1', 'product_quantity_refunded' => '0'],
    ['product_id' => '101', 'product_quantity' => '1', 'product_quantity_refunded' => '0'],
];
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$state = json_decode(Db::$row['state'], true);
check(array_column($state['documents'], 'completed') === [true, true, false], 'the order did not inherit the mixed signing state');

$calls = 0;
$followup = new SignatureWorkflow(new Client(static function (string $method, string $path, string $type, string $body) use (&$calls, $documents, $requests): array {
    $calls++;
    $request = "/api/v1/signature-requests/" . $requests[0];
    if ($path === '/api/v1/documents') {
        check(str_contains($body, "%PDF-1.7\ncustom agreement\n%%EOF\n"), 'wrong document started after payment');
    }
    return match ([$method, $path]) {
        ['POST', '/api/v1/documents'] => ['document_id' => $documents[0]],
        ['POST', '/api/v1/signature-requests'] => ['request_id' => $requests[0]],
        ['POST', "$request/send"] => ['sent_at' => date(DATE_ATOM)],
        ['GET', $request] => [
            'document_id' => $documents[0], 'request_id' => $requests[0], 'completed' => true,
            'signers' => [['email' => 'guest@example.com', 'signed_at' => date(DATE_ATOM)]],
        ],
    };
}));
Order::$storedShippingItems = $order->items;
BlocksignEsign::processOrder(42, $followup);
check($calls === 0, 'the post-payment document started on an unpaid order');
Order::$paid = true;
BlocksignEsign::processOrder(42, $followup);
check($calls === 4 && BlocksignEsign::downloadAllowed($order, json_decode(Db::$row['state'], true)), 'payment did not start the remaining document');
Db::$row = [];
$order->items = [$order->items[1]];
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);
$split = json_decode(Db::$row['state'], true);
check(array_column($split['documents'], 'file') === ['mandate.pdf', 'custom-agreement.pdf']
    && array_keys($split['downloads']) === [101], 'a split order inherited documents or downloads for a different shipment');
echo "PASS PrestaShop product and category timing before order and after payment\n";

Db::$row = [];
$configured_scope = '{"mode":"all","category_id":0}';
$timing_rules = '';
$category_documents = '';
$preorder_mode = 0;
Order::$paidOrder = true;
Order::$paid = true;
Order::$storedShippingItems = [];
$order = new Order(42);
$order->id_cart = 999;
$module->hookActionValidateOrderAfter(['orders' => [$order], 'customer' => $customer]);

$lostSendDocument = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
$lostSendRequest = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
$lostSendCalls = 0;
$lostSendStatusCalls = 0;
$lostSendWorkflow = new SignatureWorkflow(new Client(static function (
    string $method,
    string $path,
    string $type,
    string $body
) use ($lostSendDocument, $lostSendRequest, &$lostSendCalls, &$lostSendStatusCalls): array {
    if ($method === 'POST' && $path === '/api/v1/documents') {
        return ['document_id' => $lostSendDocument];
    }
    if ($method === 'POST' && $path === '/api/v1/signature-requests') {
        return ['request_id' => $lostSendRequest];
    }
    $requestPath = '/api/v1/signature-requests/' . $lostSendRequest;
    if ($method === 'POST' && $path === $requestPath . '/send') {
        $lostSendCalls++;
        throw new RuntimeException('Response lost after BlockSign accepted the invitation.', 503);
    }
    if ($method === 'GET' && $path === $requestPath) {
        $lostSendStatusCalls++;
        return [
            'document_id' => $lostSendDocument,
            'request_id' => $lostSendRequest,
            'status' => 'sent',
            'sent_at' => '2026-12-15T08:30:00Z',
            'completed' => false,
            'signers' => [],
        ];
    }
    throw new RuntimeException('Unexpected BlockSign request in lost-response regression.');
}));

BlocksignEsign::processOrder(42, $lostSendWorkflow);
$lostSendState = json_decode(Db::$row['state'], true, 512, JSON_THROW_ON_ERROR);
check($lostSendCalls === 1 && $lostSendState['documents'][0]['phase'] === 'verify_send',
    'lost invitation response was not persisted for reconciliation');
check(Db::$row['next_attempt'] > 0, 'lost invitation response was not scheduled for reconciliation');

BlocksignEsign::processOrder(42, $lostSendWorkflow);
$lostSendState = json_decode(Db::$row['state'], true, 512, JSON_THROW_ON_ERROR);
check($lostSendCalls === 1, 'PrestaShop repeated an invitation after an ambiguous send response');
check($lostSendStatusCalls === 1 && $lostSendState['documents'][0]['phase'] === 'status',
    'PrestaShop did not reconcile the known request through status');
echo "PASS PrestaShop ambiguous invitation response without duplicate send\n";
