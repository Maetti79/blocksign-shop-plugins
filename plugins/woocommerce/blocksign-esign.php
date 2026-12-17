<?php
/**
 * Plugin Name: BlockSign eSign for WooCommerce
 * Description: Collect BlockSign confirmations and release protected WooCommerce orders.
 * Version: 0.20.2
 * Requires PHP: 8.1
 * Requires Plugins: woocommerce
 * License: GPL-3.0-or-later
 */

declare(strict_types=1);

namespace BlockSign\WooCommerce;

use BlockSign\ESign\Client;
use BlockSign\ESign\DocumentSchedule;
use BlockSign\ESign\EvidenceArchive;
use BlockSign\ESign\ProductScope;
use BlockSign\ESign\ProductFiles;
use BlockSign\ESign\OrderFiles;
use BlockSign\ESign\CategoryDocuments;
use BlockSign\ESign\RequiredSignatures;
use BlockSign\ESign\SignatureSettings;
use BlockSign\ESign\SignatureWorkflow;
use BlockSign\ESign\ShopConfiguration;
use InvalidArgumentException;
use RuntimeException;
use Automattic\WooCommerce\StoreApi\Exceptions\RouteException;
use Automattic\WooCommerce\StoreApi\Payments\PaymentResult;
use Automattic\WooCommerce\StoreApi\SchemaController;
use Automattic\WooCommerce\StoreApi\Schemas\V1\CheckoutSchema;
use Automattic\WooCommerce\StoreApi\StoreApi;
use Throwable;
use WC_Order;
use WC_Product;

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/core/Gate.php';
require_once __DIR__ . '/core/Connect.php';
require_once __DIR__ . '/core/ConnectPanel.php';
require_once __DIR__ . '/core/Client.php';
require_once __DIR__ . '/core/SignatureSettings.php';
require_once __DIR__ . '/core/SignatureWorkflow.php';
require_once __DIR__ . '/core/RequiredSignatures.php';
require_once __DIR__ . '/core/ProductScope.php';
require_once __DIR__ . '/core/ProductFiles.php';
require_once __DIR__ . '/core/OrderFiles.php';
require_once __DIR__ . '/core/CategoryDocuments.php';
require_once __DIR__ . '/core/EvidenceArchive.php';
require_once __DIR__ . '/core/ShopConfiguration.php';
require_once __DIR__ . '/core/DocumentSchedule.php';
require_once __DIR__ . '/admin-signature-test.php';
require_once __DIR__ . '/admin-document-library.php';

const META = '_blocksign_esign';
const JOB = 'blocksign_esign_check';
const GROUP = 'blocksign-esign';
const PRODUCT_FLAG = '_blocksign_esign_required';
const ACCESS_PAGE = '_blocksign_esign_access_page';
const SHIPPING_FLAG = '_blocksign_esign_shipping';
const SHIPPING_HOLD = 'bsesign-hold';
const CHECKOUT_DEFERRED = 'blocksign_esign_payment_deferred';
const PREORDER_JOB = 'blocksign_esign_preorder_check';
const PREORDER_NOTICE = 'Check your email for BlockSign. After confirming all documents, submit the checkout again.';

function configured_product(): int
{
    return absint(get_option('blocksign_esign_product', 0));
}

function product_scope(): array
{
    return ProductScope::validate(get_option('blocksign_esign_scope', ProductScope::DEFAULTS));
}

function paid_timing(): string
{
    $timing = get_option('blocksign_esign_paid_timing');
    return in_array($timing, ['before_order', 'before_payment'], true) ? $timing : 'after_payment';
}

function timing_rules(): array
{
    return DocumentSchedule::parse((string) get_option('blocksign_esign_timing_rules', ''), true);
}

function preorder_configured(): bool
{
    $rules = timing_rules();
    return paid_timing() === 'before_order' || in_array('before_order', $rules['product'] ?? [], true)
        || in_array('before_order', $rules['category'] ?? [], true);
}

function document_type_field(string $name, array $settings): void
{
    printf('<tr><th scope="row"><label for="%1$s">Document type</label></th><td><select id="%1$s" name="%1$s">',
        esc_attr($name));
    foreach (['signature' => 'Signature', 'pod' => 'Proof of delivery'] as $type => $label) {
        printf('<option value="%s"%s>%s</option>', esc_attr($type),
            selected($settings['document_type'] ?? 'signature', $type, false), esc_html($label));
    }
    echo '</select><p class="description">Only signatures use the page and X/Y position.</p></td></tr>';
}

function signature_settings(): array
{
    return SignatureSettings::validate(get_option('blocksign_esign_signature', SignatureSettings::DEFAULTS));
}

function api_key(): string|\BlockSign\ESign\Connect
{
    $key = defined('BLOCKSIGN_ESIGN_API_KEY') ? (string) BLOCKSIGN_ESIGN_API_KEY
        : (getenv('BLOCKSIGN_ESIGN_API_KEY') ?: (string) (get_option('blocksign_esign_connection', [])['key'] ?? ''));
    if ($key !== '' || !getenv('BLOCKSIGN_CONNECT_FILE')) {
        return $key;
    }
    $client = \BlockSign\ESign\Connect::configured('woocommerce');
    return $client?->linked() ? $client : '';
}

add_action('admin_init', static function (): void {
    register_setting('blocksign_esign', 'blocksign_esign_connection', [
        'type' => 'array',
        'sanitize_callback' => static function ($value): array {
            $previous = (array) get_option('blocksign_esign_connection', []);
            try {
                return ShopConfiguration::credentials((array) $value, $previous['key'] ?? '', [ABSPATH, $_SERVER['DOCUMENT_ROOT'] ?? '']);
            } catch (InvalidArgumentException $error) {
                add_settings_error('blocksign_esign_connection', 'invalid_connection', $error->getMessage());
                return $previous;
            }
        },
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_signature', [
        'type' => 'array',
        'sanitize_callback' => static function ($value): array {
            try {
                return SignatureSettings::validate((array) $value);
            } catch (InvalidArgumentException $error) {
                add_settings_error('blocksign_esign_signature', 'invalid_placement', $error->getMessage());
                return signature_settings();
            }
        },
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_documents', [
        'type' => 'string',
        'sanitize_callback' => static function ($value): string {
            try {
                if (!is_string($value)) {
                    throw new InvalidArgumentException('Enter one PDF per line.');
                }
                RequiredSignatures::parseAdditional($value);
                return trim($value);
            } catch (InvalidArgumentException $error) {
                add_settings_error('blocksign_esign_documents', 'invalid_documents', $error->getMessage());
                return (string) get_option('blocksign_esign_documents', '');
            }
        },
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_category_documents', [
        'type' => 'string',
        'sanitize_callback' => static function ($value): string {
            try {
                if (!is_string($value)) {
                    throw new InvalidArgumentException('Enter one category document per line.');
                }
                CategoryDocuments::parse($value);
                return trim($value);
            } catch (InvalidArgumentException $error) {
                add_settings_error('blocksign_esign_category_documents', 'invalid_category_documents', $error->getMessage());
                return (string) get_option('blocksign_esign_category_documents', '');
            }
        },
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_scope', [
        'type' => 'array',
        'sanitize_callback' => static function ($value): array {
            try {
                return ProductScope::validate((array) $value);
            } catch (InvalidArgumentException $error) {
                add_settings_error('blocksign_esign_scope', 'invalid_scope', $error->getMessage());
                return product_scope();
            }
        },
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_paid_timing', [
        'type' => 'string',
        'sanitize_callback' => static fn ($value): string => in_array($value, ['before_order', 'before_payment'], true) ? $value : 'after_payment',
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_timing_rules', [
        'type' => 'string',
        'sanitize_callback' => static function ($value): string {
            try {
                if (!is_string($value)) {
                    throw new InvalidArgumentException('Enter one timing per product or category.');
                }
                DocumentSchedule::parse($value, true);
                return trim($value);
            } catch (InvalidArgumentException $error) {
                add_settings_error('blocksign_esign_timing_rules', 'invalid_timing_rules', $error->getMessage());
                return (string) get_option('blocksign_esign_timing_rules', '');
            }
        },
    ]);
    register_setting('blocksign_esign', 'blocksign_esign_product', [
        'type' => 'integer',
        'sanitize_callback' => 'absint',
    ]);
});

add_action('admin_menu', static function (): void {
    add_options_page('BlockSign eSign', 'BlockSign eSign', 'manage_options', 'blocksign-esign', static function (): void {
        echo '<div class="wrap"><h1>BlockSign eSign</h1>';
        settings_errors();
        if (getenv('BLOCKSIGN_CONNECT_FILE') && current_user_can('manage_options') &&
            !defined('BLOCKSIGN_ESIGN_API_KEY') && !getenv('BLOCKSIGN_ESIGN_API_KEY') && empty(get_option('blocksign_esign_connection', [])['key'])) {
            $action = '';
            if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['blocksign_connect'])) {
                check_admin_referer('blocksign_connect');
                $action = sanitize_key(wp_unslash($_POST['blocksign_connect']));
            }
            echo \BlockSign\ESign\ConnectPanel::render(\BlockSign\ESign\Connect::configured('woocommerce'),
                'wp-' . get_current_blog_id() . '-' . get_current_user_id(), $action,
                wp_nonce_field('blocksign_connect', '_wpnonce', false, false));
        }
        echo '<p>Connect your shop to BlockSign, choose which orders require a confirmation, <a href="#blocksign-library-title">upload agreements</a> and <a href="#blocksign-test-title">test a signature position</a>.</p>';
        echo '<form action="options.php" method="post">';
        echo '<h2>BlockSign connection</h2>';
        printf('<p>For manual setup, create an API key in your <a href="%s">BlockSign account</a>. A configured key takes priority over Connect. <a href="%s">BlockSign API documentation</a></p>',
            esc_url('https://blocksign.io/login'), esc_url('https://blocksign.io/api/docs'));
        settings_fields('blocksign_esign');
        $connection = (array) get_option('blocksign_esign_connection', []);
        echo '<table class="form-table"><tbody>';
        echo '<tr><th scope="row"><label for="blocksign-key">BlockSign API key</label></th><td>';
        echo '<input id="blocksign-key" class="regular-text" type="password" name="blocksign_esign_connection[key]" autocomplete="new-password" aria-describedby="blocksign-key-help">';
        printf('<p class="description" id="blocksign-key-help">%s</p>',
            esc_html(defined('BLOCKSIGN_ESIGN_API_KEY') || getenv('BLOCKSIGN_ESIGN_API_KEY') ? 'Server-managed key takes precedence.' :
                (api_key() instanceof \BlockSign\ESign\Connect ? 'Using BlockSign Connect. Leave the key empty.' :
                (api_key() !== '' ? 'Key saved. Leave blank to keep it.' : 'No key saved.'))));
        echo '<p><label><input type="checkbox" name="blocksign_esign_connection[remove_key]" value="1"> Remove the saved key</label></p></td></tr>';
        echo '<tr><th scope="row"><label for="blocksign-pdf-directory">Private PDF directory</label></th><td>';
        printf('<input id="blocksign-pdf-directory" class="regular-text" name="blocksign_esign_connection[directory]" value="%s" aria-describedby="blocksign-pdf-directory-help"><p class="description" id="blocksign-pdf-directory-help">%s</p></td></tr>',
            esc_attr($connection['directory'] ?? ''), esc_html(defined('BLOCKSIGN_ESIGN_FILES') ? 'Server-managed directory takes precedence.' : 'Absolute path outside the web root.'));
        echo '</tbody></table><h2>Order and document settings</h2>';
        $scope = product_scope();
        echo '<table class="form-table"><tbody>';
        echo '<tr><th scope="row"><label for="blocksign-scope">Protected products</label></th><td><select id="blocksign-scope" name="blocksign_esign_scope[mode]">';
        foreach (['product' => 'Single product', 'category' => 'Product category', 'flagged' => 'Products marked on their edit screen', 'all' => 'All eligible virtual products'] as $value => $label) {
            printf('<option value="%s"%s>%s</option>', esc_attr($value), selected($scope['mode'], $value, false), esc_html($label));
        }
        echo '</select></td></tr>';
        printf('<tr><th scope="row"><label for="blocksign-category">Category ID (category scope)</label></th><td><input id="blocksign-category" type="number" min="0" name="blocksign_esign_scope[category_id]" value="%d" required></td></tr>', $scope['category_id']);
        printf('<tr><th scope="row"><label for="blocksign_esign_product">Protected product ID</label></th><td><input id="blocksign_esign_product" type="number" min="0" name="blocksign_esign_product" value="%d"></td></tr>', configured_product());
        printf('<tr><th scope="row"><label for="blocksign-paid-timing">Signature timing</label></th><td><select id="blocksign-paid-timing" name="blocksign_esign_paid_timing"><option value="after_payment"%s>After payment</option><option value="before_payment"%s>Before payment</option><option value="before_order"%s>Before order</option></select></td></tr>',
            selected(paid_timing(), 'after_payment', false), selected(paid_timing(), 'before_payment', false), selected(paid_timing(), 'before_order', false));
        printf('<tr><th scope="row"><label for="blocksign-timing-rules">Signature timing by product or category</label></th><td><textarea id="blocksign-timing-rules" class="large-text code" name="blocksign_esign_timing_rules" rows="5" aria-describedby="blocksign-timing-rules-help">%s</textarea><p class="description" id="blocksign-timing-rules-help">Example: product | 42 | before_order</p></td></tr>',
            esc_textarea(get_option('blocksign_esign_timing_rules', '')));
        $settings = signature_settings();
        document_type_field('blocksign_esign_signature[document_type]', $settings);
        echo '<tr><th scope="row"><label for="blocksign-signature-level">Signature level</label></th><td><select id="blocksign-signature-level" name="blocksign_esign_signature[signature_level]">';
        foreach (['aes' => 'EES', 'fes' => 'FES', 'qes' => 'QES'] as $value => $label) {
            printf('<option value="%s"%s>%s</option>', esc_attr($value), selected($settings['signature_level'], $value, false), esc_html($label));
        }
        echo '</select></td></tr>';
        foreach (['page' => 'PDF page', 'x' => 'X from left', 'y' => 'Y from top'] as $key => $label) {
            printf('<tr><th scope="row"><label for="blocksign-%1$s">%2$s</label></th><td><input id="blocksign-%1$s" name="blocksign_esign_signature[%1$s]" type="number" min="%3$d" step="%4$s" value="%5$s" required></td></tr>',
                esc_attr($key), esc_html($label), $key === 'page' ? 1 : 0, $key === 'page' ? '1' : 'any', esc_attr((string) $settings[$key]));
        }
        printf('<tr><th scope="row"><label for="blocksign-esign-documents">Additional required PDFs</label></th><td><textarea id="blocksign-esign-documents" class="large-text code" name="blocksign_esign_documents" rows="5" aria-describedby="blocksign-documents-help">%s</textarea><p class="description" id="blocksign-documents-help">One private PDF per line, for example: mandate.pdf | EES | 1 | 50 | 50</p></td></tr>',
            esc_textarea(get_option('blocksign_esign_documents', '')));
        printf('<tr><th scope="row"><label for="blocksign-category-documents">Additional PDFs by product category</label></th><td><textarea id="blocksign-category-documents" class="large-text code" name="blocksign_esign_category_documents" rows="5" aria-describedby="blocksign-category-documents-help">%s</textarea><p class="description" id="blocksign-category-documents-help">Example: 21 | mandate.pdf | EES | 1 | 50 | 50</p></td></tr>',
            esc_textarea(get_option('blocksign_esign_category_documents', '')));
        echo '</tbody></table>';
        submit_button();
        echo '</form>';
        document_library_form();
        signature_test_form();
        echo '</div>';
    });
});

add_action('woocommerce_product_options_general_product_data', static function (): void {
    global $product_object;
    if (!$product_object instanceof WC_Product) {
        return;
    }
    $scopeLabel = 'Protected products';
    if (current_user_can('manage_options')) {
        $scopeLabel = sprintf('<a href="%s">Protected products</a>', esc_url(admin_url('options-general.php?page=blocksign-esign#blocksign-scope')));
    }

    // Distinguish an unchecked field from an update made outside the full product editor.
    foreach ([
        PRODUCT_FLAG => ['Require BlockSign eSign', 'Use for a simple virtual product with Downloadable unchecked. This checkbox applies when <strong>Products marked on their edit screen</strong> is selected under ' . $scopeLabel . ' in the BlockSign settings.'],
        SHIPPING_FLAG => ['Require BlockSign before shipping', 'Use for a simple product with Virtual and Downloadable unchecked. WooCommerce holds the whole order for shipping until all required documents are confirmed.'],
    ] as $key => [$label, $description]) {
        $helpId = $key . '_help';
        printf('<input type="hidden" name="%s" value="no">', esc_attr($key));
        woocommerce_wp_checkbox([
            'id' => $key,
            'label' => $label,
            'description' => '<span id="' . esc_attr($helpId) . '">' . $description . '</span>',
            'custom_attributes' => ['aria-describedby' => $helpId],
            'value' => $product_object->get_meta($key) === 'yes' ? 'yes' : 'no',
            'wrapper_class' => 'show_if_simple',
        ]);
    }
    woocommerce_wp_text_input([
        'id' => ACCESS_PAGE,
        'label' => 'BlockSign private access page ID',
        'type' => 'number',
        'custom_attributes' => ['min' => 0, 'step' => 1, 'aria-describedby' => ACCESS_PAGE . '_help'],
        'value' => $product_object->get_meta(ACCESS_PAGE),
        'description' => '<span id="' . ACCESS_PAGE . '_help">For a simple virtual product with Downloadable unchecked. Open a WordPress page set to Private with no password and copy the number after <code>post=</code> in its edit URL. Eligible buyers get the link in My Account. Leave blank to disable page access.</span>',
        'wrapper_class' => 'show_if_simple',
    ]);
    $documentOptions = ['' => 'Use the agreement filename below'];
    foreach (library_documents() as $document) {
        $documentOptions[$document->ID] = $document->post_title;
    }
    $documentId = (string) $product_object->get_meta(DOCUMENT_META);
    if ($documentId !== '' && !isset($documentOptions[$documentId])) {
        $documentOptions[$documentId] = 'Saved document is unavailable';
    }
    $libraryLabel = current_user_can('manage_options')
        ? '<a href="' . esc_url(library_url()) . '">BlockSign document library</a>'
        : 'BlockSign document library';
    woocommerce_wp_select([
        'id' => DOCUMENT_META,
        'label' => 'BlockSign document',
        'value' => $documentId,
        'options' => $documentOptions,
        'description' => 'Choose an agreement from the ' . $libraryLabel . '. It becomes the first required PDF and uses its own signature position.',
        'wrapper_class' => 'show_if_simple',
    ]);
    foreach (ProductFiles::DEFAULTS as $kind => $default) {
        $key = '_blocksign_esign_' . $kind . '_file';
        $helpId = $key . '_help';
        $purpose = $kind === 'agreement'
            ? 'Used when the BlockSign document above is set to the agreement filename.'
            : 'The PDF buyers receive after confirmation and any required payment.';
        woocommerce_wp_text_input([
            'id' => $key,
            'label' => $kind === 'agreement' ? 'BlockSign primary agreement PDF' : 'BlockSign protected download PDF',
            'placeholder' => $default,
            'value' => $product_object->get_meta($key),
            'description' => sprintf('<span id="%s">%s Enter the filename from the private BlockSign PDF directory. Leave blank to use <code>%s</code>.</span>',
                esc_attr($helpId), esc_html($purpose), esc_html($default)),
            'custom_attributes' => ['aria-describedby' => $helpId],
            'wrapper_class' => 'show_if_simple',
        ]);
    }
});

add_action('woocommerce_admin_process_product_object', static function (WC_Product $product): void {
    foreach ([PRODUCT_FLAG, SHIPPING_FLAG] as $key) {
        $value = $_POST[$key] ?? null;
        if ($value === 'yes') {
            $product->update_meta_data($key, 'yes');
        } elseif ($value === 'no') {
            $product->delete_meta_data($key);
        }
    }
    $document = $_POST[DOCUMENT_META] ?? null;
    if (is_string($document)) {
        $document = wp_unslash($document);
        $id = filter_var($document, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($document === '') {
            $product->delete_meta_data(DOCUMENT_META);
        } elseif ($id !== false && library_document_data(get_post($id)) !== null) {
            $product->update_meta_data(DOCUMENT_META, $id);
        } else {
            \WC_Admin_Meta_Boxes::add_error('Choose a document from the BlockSign document library.');
        }
    }
    $page = $_POST[ACCESS_PAGE] ?? null;
    if (is_string($page)) {
        $page = filter_var(trim($page) === '' ? '0' : wp_unslash($page), FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);
        if ($page === false || ($page && (!$product->is_type('simple') || !$product->is_virtual() || $product->is_downloadable()
            || !current_user_can('edit_post', $page) || !private_access_page($page)))) {
            \WC_Admin_Meta_Boxes::add_error('Select an editable private WordPress page for a simple virtual product without a native download.');
        } elseif ($page === 0) {
            $product->delete_meta_data(ACCESS_PAGE);
        } else {
            $product->update_meta_data(ACCESS_PAGE, $page);
        }
    }
    foreach (array_keys(ProductFiles::DEFAULTS) as $kind) {
        $key = '_blocksign_esign_' . $kind . '_file';
        if (!isset($_POST[$key]) || !is_string($_POST[$key])) {
            continue;
        }
        try {
            $file = ProductFiles::validate(wp_unslash($_POST[$key]));
            $product->update_meta_data($key, $file);
        } catch (InvalidArgumentException $error) {
            \WC_Admin_Meta_Boxes::add_error($error->getMessage());
        }
    }
});

function private_access_page(int $id): ?\WP_Post
{
    $page = get_post($id);
    return $page instanceof \WP_Post && $page->post_type === 'page' && $page->post_status === 'private' && $page->post_password === ''
        ? $page : null;
}

function private_pdf_directory(): ?string
{
    $path = defined('BLOCKSIGN_ESIGN_FILES') ? (string) BLOCKSIGN_ESIGN_FILES
        : (string) (get_option('blocksign_esign_connection', [])['directory'] ?? '');
    return ShopConfiguration::privateDirectory($path, [ABSPATH, $_SERVER['DOCUMENT_ROOT'] ?? '']);
}

function asset(string $name): string
{
    $directory = private_pdf_directory();
    $file = $directory !== null ? realpath($directory . '/' . $name) : false;
    if (!$file || dirname($file) !== $directory || !is_file($file) || !is_readable($file)) {
        throw new RuntimeException('BlockSign private file unavailable.');
    }

    return $file;
}

function snapshot(WC_Order $order, bool $preview = false): void
{
    $existing = $order->get_meta(META);
    $items = $order->get_items();
    $cart = [];
    foreach ($items as $item) {
        $cart[] = [(int) $item->get_product_id(), (int) $item->get_variation_id(), (int) $item->get_quantity()];
    }
    sort($cart);
    $total = (float) $order->get_total();

    if ($existing) {
        if (!empty($existing['access_pages']) && (int) $order->get_customer_id() !== $existing['access_customer_id']) {
            throw new RuntimeException('The customer account for the BlockSign access product cannot be changed.');
        }
        $previousCart = $existing['cart'] ?? [[(int) $existing['product_id'], 0, 1]];
        if ($previousCart !== $cart) {
            throw new RuntimeException('The protected order items cannot be changed.');
        }
        $timing = $existing['timing'] ?? 'without_payment';
        if ($total < 0 || ($timing !== 'before_order' && ($timing === 'without_payment') !== ($total === 0.0))
            || strcasecmp($existing['signer_email'], $order->get_billing_email()) !== 0) {
            throw new RuntimeException('The protected order payment requirement and email cannot be changed.');
        }
        if (DocumentSchedule::has($existing, 'before_order') && isset($existing['confirmed_total'])
            && ($existing['confirmed_total'] !== preorder_total($total)
                || $existing['confirmed_currency'] !== get_woocommerce_currency()
                || ($order->has_status(['checkout-draft']) && ($existing['confirmed_expires'] ?? 0) <= time()))) {
            throw new RuntimeException('The confirmed checkout has expired or its total or currency has changed.');
        }
        if ($timing !== 'without_payment' && $order->get_payment_method() === 'cod') {
            throw new RuntimeException('Cash on delivery is unavailable for protected BlockSign orders.');
        }
        if ($timing === 'before_payment' && !payment_allowed($order, $existing)) {
            $order->set_payment_method('');
        }
        return;
    }

    $scope = product_scope();
    $configuredProduct = configured_product();
    $products = [];
    $shipping = [];
    $access = [];
    foreach ($items as $item) {
        $id = (int) $item->get_product_id();
        $product = $item->get_product();
        if ($product instanceof WC_Product && $product->is_type('simple') && !$product->is_virtual()
            && !$product->is_downloadable() && $product->get_meta(SHIPPING_FLAG) === 'yes') {
            $shipping[$id] = true;
            $products[$id] = $product;
            continue;
        }
        $page = $product instanceof WC_Product ? (int) $product->get_meta(ACCESS_PAGE) : 0;
        if ($page > 0) {
            if (!$product->is_type('simple') || !$product->is_virtual() || $product->is_downloadable() || !private_access_page($page)) {
                throw new RuntimeException('A BlockSign access product is unavailable. Contact the shop.');
            }
            if (!(int) $order->get_customer_id()) {
                throw new RuntimeException('Sign in to a customer account before ordering a BlockSign access product.');
            }
            $access[$id] = $page;
            $products[$id] = $product;
            continue;
        }
        if ($scope['mode'] === 'product' && !ProductScope::matches($scope, $configuredProduct, $id)) {
            continue;
        }
        $eligible = $product instanceof WC_Product && $product->is_type('simple')
            && $product->is_virtual() && !$product->is_downloadable();
        $categories = $scope['mode'] === 'category' && $eligible ? $product->get_category_ids() : [];
        $flagged = $scope['mode'] === 'flagged' && $eligible && $product->get_meta(PRODUCT_FLAG) === 'yes';
        if ($scope['mode'] !== 'product'
            && (!$eligible || !ProductScope::matches($scope, $configuredProduct, $id, $categories, $flagged))) {
            continue;
        }
        if (!$eligible) {
            throw new RuntimeException('The BlockSign product must be a simple virtual product without a native download.');
        }
        $products[$id] = $product;
    }
    if (!$products) {
        return;
    }
    if ($total < 0 || !is_email($order->get_billing_email())) {
        throw new RuntimeException('The protected order requires a valid email address and a non-negative total.');
    }
    $configuredTiming = paid_timing();
    $timing = $total > 0 || $configuredTiming === 'before_order' ? $configuredTiming : 'without_payment';
    if ($total > 0 && $order->get_payment_method() === 'cod') {
        throw new RuntimeException('Cash on delivery is unavailable for protected BlockSign orders.');
    }
    if (api_key() === '') {
        throw new RuntimeException('BlockSign is not configured.');
    }
    $placement = signature_settings();
    $additional = RequiredSignatures::parseAdditional(get_option('blocksign_esign_documents', ''));
    $categoryDocuments = CategoryDocuments::parse(get_option('blocksign_esign_category_documents', ''));
    $rules = timing_rules();
    if ($rules) {
        ksort($products);
    }
    foreach ($products as $id => $product) {
        $categories = $categoryDocuments || isset($rules['category']) ? $product->get_category_ids() : [];
        $document = null;
        $documentId = (string) $product->get_meta(DOCUMENT_META);
        if ($documentId !== '') {
            $document = library_document_data(get_post((int) $documentId));
            if ($document === null) {
                throw new RuntimeException('A required BlockSign document is unavailable. Contact the shop.');
            }
        }
        $products[$id] = ProductFiles::snapshot(
            [
                'agreement' => $document['file'] ?? $product->get_meta('_blocksign_esign_agreement_file'),
                'download' => $product->get_meta('_blocksign_esign_download_file'),
            ],
            $document['placement'] ?? $placement,
            CategoryDocuments::forProduct($additional, $categoryDocuments, $categories),
            asset(...),
            !isset($shipping[$id]) && !isset($access[$id])
        );
        if ($rules) {
            $products[$id]['timing'] = DocumentSchedule::resolve($rules, $id, $categories, $configuredTiming, $total === 0.0);
        }
    }
    $state = OrderFiles::combine($products);
    if ($rules) {
        $timing = DocumentSchedule::has($state, 'before_payment') ? 'before_payment'
            : (DocumentSchedule::has($state, 'before_order') ? 'before_order' : ($total === 0.0 ? 'without_payment' : 'after_payment'));
    }
    $state += [
        'cart' => $cart,
        'timing' => $timing,
        'signer_email' => $order->get_billing_email(),
        'signer_firstname' => method_exists($order, 'get_billing_first_name') ? $order->get_billing_first_name() : '',
        'signer_lastname' => method_exists($order, 'get_billing_last_name') ? $order->get_billing_last_name() : '',
    ];
    if ($shipping) {
        $state['hold_shipping'] = true;
    }
    if ($access) {
        $state['access_pages'] = $access;
        $state['access_customer_id'] = (int) $order->get_customer_id();
    }
    if (DocumentSchedule::has($state, 'before_order') && !$preview) {
        $state = consume_preorder($state, $total);
    }
    $order->update_meta_data(META, $state);
    if ($timing === 'before_payment' && !$preview) {
        // Suppress gateway instructions until the buyer actually submits the order-pay form.
        $order->set_payment_method('');
    }
}

function preorder_total(float $total): string
{
    return wc_format_decimal($total, wc_get_price_decimals());
}

function preorder_key(array $state, float $total): string
{
    $identity = json_encode([
        WC()->session->get_customer_id(),
        get_woocommerce_currency(),
        preorder_total($total),
        $state,
    ], JSON_THROW_ON_ERROR);
    return hash_hmac('sha256', $identity, wp_salt('auth'));
}

function consume_preorder(array $state, float $total): array
{
    $key = preorder_key($state, $total);
    $lock = 'bs_esign_pre_lock_' . $key;
    if (!add_option($lock, 1, '', false)) {
        throw new RuntimeException('The signature is being checked. Please try again.');
    }
    try {
        $pending = get_transient('bs_esign_pre_' . $key);
        if (!$pending || !DocumentSchedule::allows('order', $pending['state']) || !delete_transient('bs_esign_pre_' . $key)) {
            throw new RuntimeException('Confirm all required BlockSign documents before placing the order.');
        }
        return $pending['state'] + [
            'confirmed_total' => preorder_total($total),
            'confirmed_currency' => get_woocommerce_currency(),
            'confirmed_expires' => $pending['expires'],
        ];
    } finally {
        delete_option($lock);
    }
}

function request_preorder(array $state, float $total): bool
{
    $key = preorder_key($state, $total);
    $name = 'bs_esign_pre_' . $key;
    $lock = 'bs_esign_pre_lock_' . $key;
    if (!add_option($lock, 1, '', false)) {
        return false;
    }
    try {
        $pending = get_transient($name);
        if ($pending) {
            return DocumentSchedule::allows('order', $pending['state']);
        }
        if (!set_transient($name, ['state' => $state, 'expires' => time() + WEEK_IN_SECONDS], WEEK_IN_SECONDS)) {
            throw new RuntimeException('Could not start BlockSign signing. Please try again.');
        }
        as_enqueue_async_action(PREORDER_JOB, [$key], GROUP, true);
        return false;
    } finally {
        delete_option($lock);
    }
}

add_action('woocommerce_after_checkout_validation', static function (array $data, \WP_Error $errors): void {
    if ($errors->has_errors() || !preorder_configured()) {
        return;
    }
    try {
        // Build an unsaved order from the validated cart. No order or payment is created here.
        $draft = new WC_Order();
        $draft->set_billing_email($data['billing_email'] ?? '');
        $draft->set_customer_id(get_current_user_id());
        $draft->set_payment_method($data['payment_method'] ?? '');
        $total = (float) WC()->cart->get_total('edit');
        $draft->set_total($total);
        foreach (WC()->cart->get_cart() as $line) {
            $item = new \WC_Order_Item_Product();
            $item->set_product($line['data']);
            $item->set_quantity($line['quantity']);
            $draft->add_item($item);
        }
        snapshot($draft, true);
        $state = $draft->get_meta(META);
        if (!$state || !DocumentSchedule::has($state, 'before_order')) {
            return;
        }

        if (!request_preorder($state, $total)) {
            $errors->add('blocksign_preorder', PREORDER_NOTICE);
        }
    } catch (RuntimeException | InvalidArgumentException $error) {
        $errors->add('blocksign_preorder', $error->getMessage());
    }
}, 10, 2);

add_action(PREORDER_JOB, static function (string $key): void {
    if (!preg_match('/^[a-f0-9]{64}$/D', $key)) {
        return;
    }
    $name = 'bs_esign_pre_' . $key;
    $lock = 'bs_esign_pre_lock_' . $key;
    if (!add_option($lock, 1, '', false)) {
        as_schedule_single_action(time() + 120, PREORDER_JOB, [$key], GROUP);
        return;
    }
    try {
        $pending = get_transient($name);
        if (!$pending || $pending['expires'] <= time()) {
            return;
        }
        try {
            $retry = DocumentSchedule::advance(
                new SignatureWorkflow(client()),
                $pending['state'],
                ['before_order'],
                static function (array $state) use (&$pending, $name): void {
                    $pending['state'] = $state;
                    $remaining = $pending['expires'] - time();
                    if ($remaining <= 0 || !set_transient($name, $pending, $remaining)) {
                        throw new RuntimeException('Could not save BlockSign checkout progress.');
                    }
                },
                static fn (string $file) => file_get_contents(asset($file), false, null, 0, 10 * 1024 * 1024 + 1)
            );
        } catch (Throwable $error) {
            $retry = !RequiredSignatures::needsReview($pending['state']);
        }
        if ($retry && time() + 120 < $pending['expires']) {
            as_schedule_single_action(time() + 120, PREORDER_JOB, [$key], GROUP);
        }
    } finally {
        delete_option($lock);
    }
});

add_action('woocommerce_checkout_create_order', __NAMESPACE__ . '\\snapshot');
add_action('woocommerce_store_api_checkout_update_order_from_request', static function (WC_Order $order, \WP_REST_Request $request): void {
    if ($request->get_method() !== 'POST') {
        return;
    }
    if (!(int) $order->get_customer_id()) {
        foreach ($order->get_items() as $item) {
            $product = $item->get_product();
            if ($product instanceof WC_Product && (int) $product->get_meta(ACCESS_PAGE) > 0) {
                throw new RouteException('blocksign_access_account', 'Sign in to a customer account before ordering a BlockSign access product.', 400);
            }
        }
    }
    if (!preorder_configured() || $order->get_meta(META)) {
        return;
    }
    try {
        snapshot($order, true);
        $state = $order->get_meta(META);
        if (!$state) {
            return;
        }

        // Only a completed proof may remain attached when WooCommerce persists this draft.
        $order->delete_meta_data(META);
        if (!DocumentSchedule::has($state, 'before_order')) {
            return;
        }
        $total = (float) $order->get_total();
        if (!request_preorder($state, $total)) {
            throw new RuntimeException(PREORDER_NOTICE);
        }
        $order->update_meta_data(META, consume_preorder($state, $total));
    } catch (RuntimeException | InvalidArgumentException $error) {
        throw new RouteException('blocksign_checkout', $error->getMessage(), 400);
    }
}, 1, 2);

add_action('woocommerce_store_api_checkout_order_processed', static function (WC_Order $order): void {
    try {
        snapshot($order);
        $stored = $order->get_meta(META);
        if ($stored && !DocumentSchedule::allows('order', $stored, strcasecmp($stored['signer_email'], $order->get_billing_email()) === 0)) {
            throw new RuntimeException(PREORDER_NOTICE);
        }
    } catch (RuntimeException | InvalidArgumentException $error) {
        throw new RouteException('blocksign_checkout', $error->getMessage(), 400);
    }

    $state = $order->get_meta(META);
    if (($state['timing'] ?? '') !== 'before_payment') {
        $order->save_meta_data();
        enqueue($order);
        return;
    }

    // Stop the Store API before it calls any gateway and keep the order payable on the native order-pay page.
    $order->set_payment_method('');
    $order->save();
    enqueue($order);
    WC()->session->set('order_awaiting_payment', $order->get_id());
    WC()->session->save_data();
    throw new RouteException(CHECKOUT_DEFERRED, 'Payment is waiting for BlockSign confirmation.', 409, ['order_id' => $order->get_id()]);
}, 1);

add_filter('rest_request_after_callbacks', static function ($response, array $handler, \WP_REST_Request $request) {
    if (!$response instanceof \WP_REST_Response || $response->get_status() !== 409
        || $request->get_method() !== 'POST' || !preg_match('~^/wc/store/v1/checkout(?:/[0-9]+)?/?$~D', $request->get_route())) {
        return $response;
    }

    $error = $response->get_data();
    if (($error['code'] ?? '') !== CHECKOUT_DEFERRED) {
        return $response;
    }
    $order = wc_get_order((int) ($error['data']['order_id'] ?? 0));
    if (!$order instanceof WC_Order || ($order->get_meta(META)['timing'] ?? '') !== 'before_payment'
        || !$order->needs_payment()) {
        return $response;
    }

    // Reuse the Store API schema and response object so checkout extensions and session headers are preserved.
    $result = new PaymentResult();
    $result->set_status('pending');
    $result->set_redirect_url($order->get_checkout_order_received_url());
    $schema = StoreApi::container()->get(SchemaController::class)->get(CheckoutSchema::IDENTIFIER);
    $data = $schema->get_item_response((object) ['order' => $order, 'payment_result' => $result]);
    $response->set_data($data);
    $response->set_status(200);
    return $response;
}, 10, 3);

function enqueue(WC_Order $order): void
{
    $state = $order->get_meta(META);
    if ($state && ((active_signature_timings($order, $state) && !RequiredSignatures::complete($state))
        || (($state['timing'] ?? '') === 'before_order' && defined('BLOCKSIGN_ESIGN_ARCHIVE') && BLOCKSIGN_ESIGN_ARCHIVE))) {
        as_enqueue_async_action(JOB, [$order->get_id()], GROUP, true);
    }
}

add_action('woocommerce_checkout_order_processed', static function (int $id, array $data, WC_Order $order): void {
    enqueue($order);
    if (($order->get_meta(META)['timing'] ?? '') !== 'before_payment') {
        return;
    }

    // WooCommerce's checkout would otherwise call the selected gateway in this request.
    WC()->session->set('order_awaiting_payment', $id);
    WC()->session->save_data();
    $statusUrl = $order->get_checkout_order_received_url();
    if (wp_doing_ajax()) {
        wp_send_json(['result' => 'success', 'redirect' => $statusUrl]);
    }
    wp_safe_redirect($statusUrl);
    exit;
}, 1, 3);

function active_signature_timings(WC_Order $order, array $state): array
{
    if (($state['timing'] ?? '') === 'before_payment') {
        if ((float) $order->get_total() > 0.0 && $order->needs_payment() && !$order->is_paid()) {
            return RequiredSignatures::complete(DocumentSchedule::view($state, ['before_payment'])) ? [] : ['before_payment'];
        }
        if (empty($state['scheduled_documents'])) {
            return [];
        }
    }
    return payment_ready($order, $state) ? ['after_payment', 'without_payment'] : [];
}

function payment_allowed(WC_Order $order, array $state): bool
{
    return DocumentSchedule::allows('payment', $state, strcasecmp($state['signer_email'] ?? '', $order->get_billing_email()) === 0);
}

add_action('woocommerce_before_pay_action', static function (WC_Order $order): void {
    $state = $order->get_meta(META);
    if (!payment_allowed($order, (array) $state)) {
        wp_die('Confirm all required signatures and delivery confirmations before paying for this order.', '', ['response' => 409]);
    }
    if ($state && ($_POST['payment_method'] ?? '') === 'cod') {
        wp_die('Cash on delivery is unavailable for protected BlockSign orders.', '', ['response' => 409]);
    }
}, 1);

function enqueue_paid_order(int $id): void
{
    $order = wc_get_order($id);
    if ($order && ($state = $order->get_meta(META)) && (float) $order->get_total() > 0 && payment_ready($order, $state)) {
        enqueue($order);
    }
}

add_action('woocommerce_payment_complete', __NAMESPACE__ . '\enqueue_paid_order');
add_action('woocommerce_order_status_changed', __NAMESPACE__ . '\enqueue_paid_order');

add_action('init', static function (): void {
    register_post_status('wc-' . SHIPPING_HOLD, [
        'label' => 'Awaiting BlockSign confirmation',
        'public' => false,
        'exclude_from_search' => true,
        'show_in_admin_all_list' => true,
        'show_in_admin_status_list' => true,
        'label_count' => _n_noop('Awaiting BlockSign confirmation <span class="count">(%s)</span>',
            'Awaiting BlockSign confirmation <span class="count">(%s)</span>'),
    ]);
});

add_filter('wc_order_statuses', static function (array $statuses): array {
    $statuses['wc-' . SHIPPING_HOLD] = 'Awaiting BlockSign confirmation';
    return $statuses;
});

add_action('woocommerce_order_status_' . SHIPPING_HOLD, static function (int $id, WC_Order $order): void {
    if ((float) $order->get_total() === 0.0 || $order->get_date_paid('edit')) {
        wc_maybe_reduce_stock_levels($id);
    }
}, 10, 2);

function shipping_locked(WC_Order $order, array $state): bool
{
    return !empty($state['hold_shipping'])
        && (!RequiredSignatures::complete($state) || strcasecmp($state['signer_email'], $order->get_billing_email()) !== 0);
}

add_filter('woocommerce_payment_complete_order_status', static function (string $status, int $id, WC_Order $order): string {
    return shipping_locked($order, (array) $order->get_meta(META)) ? SHIPPING_HOLD : $status;
}, PHP_INT_MAX, 3);

add_action('woocommerce_before_order_object_save', static function (WC_Order $order): void {
    if (!in_array($order->get_changes()['status'] ?? '', ['processing', 'completed'], true)
        || !shipping_locked($order, (array) $order->get_meta(META))) {
        return;
    }

    // Match WooCommerce's treatment of processing/completed as paid when a gateway or an operator sets the status directly.
    if ($order->get_payment_method() !== 'cod' && !$order->get_date_paid('edit')) {
        $order->set_date_paid(time());
    }
    $order->set_date_completed(null);
    $order->set_status(SHIPPING_HOLD, 'Waiting for BlockSign confirmation before shipping.');
}, PHP_INT_MAX);

function release_shipping(int $id): void
{
    $order = wc_get_order($id);
    if (!$order instanceof WC_Order || !$order->has_status([SHIPPING_HOLD])) {
        return;
    }
    $state = (array) $order->get_meta(META);
    if (!empty($state['hold_shipping']) && !shipping_locked($order, $state) && payment_ready($order, $state)) {
        if (!$order->update_status('processing', 'BlockSign confirmation complete. Order released for shipping.')) {
            throw new RuntimeException('Could not release the confirmed order for shipping.');
        }
    }
}

function payment_ready(WC_Order $order, array $state): bool
{
    $total = (float) $order->get_total();
    $timing = $state['timing'] ?? 'without_payment';
    if ($timing === 'before_order') {
        $timing = $total === 0.0 ? 'without_payment' : 'before_payment';
    }
    return match ($timing) {
        'without_payment' => $total === 0.0,
        'after_payment', 'before_payment' => $total > 0.0 && $order->get_payment_method() !== 'cod'
            && ($order->is_paid() || (!empty($state['hold_shipping']) && $order->has_status([SHIPPING_HOLD])))
            && $order->get_date_paid() !== null && (float) $order->get_total_refunded() === 0.0,
        default => false,
    };
}

function client(?\Closure $beforeSignatureSend = null, int $timeout = 25): Client
{
    $apiKey = api_key();
    return new Client(static function (string $method, string $path, string $type, string $body) use ($apiKey, $beforeSignatureSend, $timeout): array|string {
        if ($beforeSignatureSend !== null && $method === 'POST' && str_ends_with($path, '/send')) {
            $beforeSignatureSend();
        }
        $response = wp_remote_request('https://blocksign.io' . $path, [
            'method' => $method,
            'headers' => [
                'Authorization' => 'Bearer ' . ($apiKey instanceof \BlockSign\ESign\Connect ? $apiKey->credential($method, $path) : $apiKey),
                'Content-Type' => $type,
                'Accept' => $type === 'application/pdf' ? $type : 'application/json',
            ],
            'body' => $body,
            'timeout' => $timeout,
            'redirection' => 0,
            'limit_response_size' => $type === 'application/pdf' ? Client::MAX_SIGNED_PDF_BYTES + 1 : 1048576,
        ]);
        $code = wp_remote_retrieve_response_code($response);
        if (is_wp_error($response) || $code < 200 || $code >= 300) {
            throw new RuntimeException('BlockSign API request failed.', (int) $code);
        }

        if ($type === 'application/pdf') {
            return wp_remote_retrieve_body($response);
        }
        $result = json_decode(wp_remote_retrieve_body($response), true, 512, JSON_THROW_ON_ERROR);
        if (!is_array($result)) {
            throw new RuntimeException('Unexpected BlockSign response.');
        }

        return $result;
    });
}

function persist(WC_Order $order, array $state): void
{
    $order->update_meta_data(META, $state);
    $order->save_meta_data();
}

function advance(WC_Order $order, array $state): bool
{
    $timings = active_signature_timings($order, $state);
    if (!$timings) {
        return false;
    }

    return DocumentSchedule::advance(
        new SignatureWorkflow(client()),
        $state,
        $timings,
        static fn (array $next) => persist($order, $next),
        static fn (string $file) => file_get_contents(asset($file), false, null, 0, 10 * 1024 * 1024 + 1)
    );
}

add_action(JOB, static function (int $id): void {
    $lock = 'blocksign_esign_lock_' . $id;
    if (!add_option($lock, '1', '', false)) {
        return;
    }

    try {
        $order = wc_get_order($id);
        $state = $order ? $order->get_meta(META) : [];
        if (!$state || $order->has_status(['cancelled', 'refunded', 'failed'])) {
            return;
        }

        try {
            $retry = advance($order, $state);
            $state = $order->get_meta(META);
            if (!empty($state['hold_shipping']) && RequiredSignatures::complete($state)) {
                release_shipping($id);
            }
            if (defined('BLOCKSIGN_ESIGN_ARCHIVE') && BLOCKSIGN_ESIGN_ARCHIVE && RequiredSignatures::complete($state)) {
                try {
                    $root = ($_SERVER['DOCUMENT_ROOT'] ?? '') ?: ABSPATH;
                    $retry = (new EvidenceArchive(client()))->storeNext(
                        BLOCKSIGN_ESIGN_ARCHIVE, $root, 'woocommerce-' . get_current_blog_id() . '-' . $id, $state
                    );
                } catch (Throwable $error) {
                    wc_get_logger()->warning('BlockSign evidence could not be archived for order ' . $id, ['source' => GROUP]);
                    $retry = true;
                }
            }
        } catch (Throwable $error) {
            $state = $order->get_meta(META);
            $retry = !RequiredSignatures::needsReview($state);
            if (!$retry) {
                $order->add_order_note('BlockSign creation needs review before retrying.');
            }
        }

        $since = (float) $order->get_total() > 0.0 && payment_ready($order, $state) ? $order->get_date_paid() : $order->get_date_created();
        if ($retry && $since && time() - $since->getTimestamp() < WEEK_IN_SECONDS) {
            as_schedule_single_action(time() + 120, JOB, [$id], GROUP);
        }
    } finally {
        delete_option($lock);
    }
});

function download_allowed(WC_Order $order, array $state): bool
{
    return $state && payment_ready($order, $state) && !$order->has_status(['cancelled', 'refunded', 'failed', 'checkout-draft'])
        && DocumentSchedule::allows('fulfillment', $state);
}

function show_order_state(WC_Order $order): void
{
    $state = $order->get_meta(META);
    if (!$state) {
        return;
    }
    if (($state['timing'] ?? '') === 'before_payment' && $order->needs_payment()) {
        if (payment_allowed($order, $state)) {
            printf('<p><a href="%s">Continue to payment</a></p>', esc_url($order->get_checkout_payment_url()));
        } else {
            echo '<p>BlockSign: check your email for the signature invitations. Reload this page after signing.</p>';
        }
        return;
    }
    if (!download_allowed($order, $state)) {
        echo ($state['timing'] ?? 'without_payment') !== 'without_payment' && !payment_ready($order, $state)
            ? '<p>BlockSign: fulfillment is on hold while payment is unconfirmed.</p>'
            : '<p>BlockSign: fulfillment is on hold until all required signatures and delivery confirmations are complete.</p>';
        return;
    }
    if (!empty($state['hold_shipping'])) {
        echo '<p>BlockSign: all required confirmations are complete.</p>';
    }
    foreach ($state['access_pages'] ?? [] as $product => $pageId) {
        $page = entitled_page($order, $state, (int) $product, get_current_user_id());
        if ($page) {
            $url = add_query_arg([
                'action' => 'blocksign_esign_access',
                'order' => $order->get_id(),
                'product' => $product,
            ], admin_url('admin-post.php'));
            printf('<p><a href="%s">Open %s</a></p>', esc_url($url), esc_html($page->post_title));
        }
    }
    foreach (OrderFiles::downloads($state) as $product => $file) {
        $url = add_query_arg([
            'action' => 'blocksign_esign_download',
            'order' => $order->get_id(),
            'key' => $order->get_order_key(),
            'product' => $product,
        ], admin_url('admin-post.php'));
        printf('<p><a href="%s">Download %s</a></p>', esc_url($url), esc_html($file['file']));
    }
}

add_action('woocommerce_order_details_after_order_table', __NAMESPACE__ . '\show_order_state');

add_action('woocommerce_thankyou', static function (int $orderId): void {
    // The block confirmation template calls this hook after removing the classic order details table.
    if (!has_action('woocommerce_thankyou', 'woocommerce_order_details_table')) {
        $order = wc_get_order($orderId);
        if ($order instanceof WC_Order) {
            show_order_state($order);
        }
    }

});

function entitled_page(WC_Order $order, array $state, int $product, int $userId): ?\WP_Post
{
    $pageId = (int) ($state['access_pages'][$product] ?? 0);
    if (!$pageId || $userId < 1 || $userId !== ($state['access_customer_id'] ?? 0)
        || $userId !== (int) $order->get_customer_id() || (float) $order->get_total_refunded() > 0
        || !download_allowed($order, $state)) {
        return null;
    }

    foreach ($order->get_items() as $item) {
        if ((int) $item->get_product_id() === $product && (int) $item->get_quantity() > 0) {
            return private_access_page($pageId);
        }
    }
    return null;
}

function open_access_page(): void
{
    nocache_headers();
    $id = filter_var($_GET['order'] ?? 0, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $product = filter_var($_GET['product'] ?? 0, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $userId = get_current_user_id();
    $order = $id && $userId ? wc_get_order($id) : null;
    $page = $order instanceof WC_Order && $product
        ? entitled_page($order, (array) $order->get_meta(META), $product, $userId) : null;
    if (!$page) {
        wp_die('Access unavailable.', '', ['response' => 404]);
    }

    header('Cache-Control: private, no-store, max-age=0');
    header('Content-Type: text/html; charset=UTF-8');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('X-Frame-Options: DENY');
    printf('<!doctype html><html lang="%s"><meta charset="utf-8"><title>%s</title><main><h1>%s</h1>%s</main></html>',
        esc_attr(get_bloginfo('language')),
        esc_html($page->post_title),
        esc_html($page->post_title),
        wp_kses_post(wpautop($page->post_content))
    );
    exit;
}

add_action('admin_post_blocksign_esign_access', __NAMESPACE__ . '\open_access_page');
add_action('admin_post_nopriv_blocksign_esign_access', __NAMESPACE__ . '\open_access_page');

function download(): void
{
    $id = isset($_GET['order']) && is_string($_GET['order']) ? absint($_GET['order']) : 0;
    $key = isset($_GET['key']) && is_string($_GET['key']) ? wp_unslash($_GET['key']) : '';
    $order = wc_get_order($id);
    if (!$order || !$key || !hash_equals($order->get_order_key(), $key)
        || ($order->get_customer_id() && $order->get_customer_id() !== get_current_user_id())) {
        wp_die('Download unavailable.', '', ['response' => 404]);
    }

    $state = $order->get_meta(META);
    if (!download_allowed($order, (array) $state)) {
        wp_die('Download unavailable.', '', ['response' => 404]);
    }

    $product = filter_var($_GET['product'] ?? 0, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);
    $download = $product === false ? null : OrderFiles::download($state, $product);
    if (!$download) {
        wp_die('Download unavailable.', '', ['response' => 404]);
    }

    try {
        $file = asset($download['file']);
        $stream = fopen($file, 'rb');
        if ($stream === false) {
            throw new RuntimeException('Download could not be opened.');
        }
        $hash = hash_init('sha256');
        hash_update_stream($hash, $stream);
        if (!hash_equals($download['hash'], hash_final($hash)) || !rewind($stream)) {
            fclose($stream);
            throw new RuntimeException('Download does not match the order.');
        }
    } catch (RuntimeException $error) {
        wp_die('Download unavailable.', '', ['response' => 404]);
    }

    nocache_headers();
    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="download.pdf"');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    fpassthru($stream);
    fclose($stream);
    exit;
}

add_action('admin_post_blocksign_esign_download', __NAMESPACE__ . '\\download');
add_action('admin_post_nopriv_blocksign_esign_download', __NAMESPACE__ . '\\download');
