<?php

declare(strict_types=1);

namespace BlockSign\WooCommerce;

use BlockSign\ESign\Client;
use BlockSign\ESign\SignatureSettings;
use BlockSign\ESign\SignatureWorkflow;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

defined('ABSPATH') || exit;

const SIGNATURE_TEST_ACTION = 'blocksign_esign_signature_test';
const PDF_UPLOAD_LIMIT = 10 * 1024 * 1024;
const SIGNATURE_TEST_TTL = 86400;

add_action('admin_post_' . SIGNATURE_TEST_ACTION, __NAMESPACE__ . '\handle_signature_test');

function signature_test_form(): void
{
    $user = get_current_user_id();
    $state = get_transient(SIGNATURE_TEST_ACTION . '_' . $user);
    $notice = get_transient(SIGNATURE_TEST_ACTION . '_notice_' . $user);
    if (is_string($notice) && $notice !== '') {
        delete_transient(SIGNATURE_TEST_ACTION . '_notice_' . $user);
        printf('<div class="notice notice-error inline" role="status"><p>%s</p></div>', esc_html($notice));
    }
    echo '<hr><section aria-labelledby="blocksign-test-title"><h2 id="blocksign-test-title">Test a signature position</h2>';
    echo '<p>Send a separate test invitation using a sample PDF and your own email address or an agreed test recipient. Open the invitation to inspect the signature field. After signing, check the status here and download the signed PDF to confirm the placement.</p>';
    printf('<p>This uses your BlockSign account and may incur charges. Use a sample PDF without customer data. <a href="%s">BlockSign pricing</a></p>', esc_url('https://blocksign.io/pricing'));
    if (is_array($state)) {
        signature_test_result($state);
    }

    $configured = api_key() !== '';
    if (!$configured) {
        echo '<p><strong>Save a BlockSign API key above to enable the test.</strong></p>';
    }
    $defaults = signature_settings();
    $levels = ['aes' => 'EES', 'fes' => 'FES', 'qes' => 'QES'];
    echo '<form method="post" enctype="multipart/form-data" action="' . esc_url(admin_url('admin-post.php')) . '">';
    signature_test_fields('start');
    printf('<fieldset%s><table class="form-table"><tbody>', $configured ? '' : ' disabled');
    echo '<tr><th scope="row"><label for="blocksign-test-pdf">Test PDF</label></th><td><input id="blocksign-test-pdf" name="test_pdf" type="file" accept=".pdf,application/pdf" aria-describedby="blocksign-test-file-help" required><p class="description" id="blocksign-test-file-help">Up to 10 MiB. WordPress forwards the PDF to BlockSign without adding it to the Media Library or changing your order templates.</p></td></tr>';
    echo '<tr><th scope="row"><label for="blocksign-test-email">Recipient email</label></th><td><input id="blocksign-test-email" name="test_email" class="regular-text" type="email" autocomplete="email" maxlength="254" required></td></tr>';
    foreach (['firstname' => 'First name', 'lastname' => 'Last name'] as $field => $label) {
        printf('<tr><th scope="row"><label for="blocksign-test-%1$s">%2$s (optional)</label></th><td><input id="blocksign-test-%1$s" name="test_%1$s" maxlength="100"></td></tr>',
            esc_attr($field), esc_html($label));
    }
    echo '<tr><th scope="row"><label for="blocksign-test-level">Signature level</label></th><td><select id="blocksign-test-level" name="test_level">';
    $level = $defaults['signature_level'] === SignatureSettings::DELIVERY_PROOF ? 'aes' : $defaults['signature_level'];
    foreach ($levels as $value => $label) {
        printf('<option value="%s"%s>%s</option>', esc_attr($value), selected($level, $value, false), esc_html($label));
    }
    echo '</select><p class="description">Proof of delivery has no signature field.</p></td></tr>';
    foreach (['page' => ['PDF page', 'Pages start at 1.'], 'x' => ['X from left', 'Distance from the left edge in PDF units.'], 'y' => ['Y from top', 'Distance from the top edge in PDF units.']] as $key => [$label, $help]) {
        printf('<tr><th scope="row"><label for="blocksign-test-%1$s">%2$s</label></th><td><input id="blocksign-test-%1$s" name="test_%1$s" class="small-text" type="number" min="%3$s" step="%4$s" value="%5$s" aria-describedby="blocksign-test-%1$s-help" required><p class="description" id="blocksign-test-%1$s-help">%6$s</p></td></tr>',
            esc_attr($key), esc_html($label), $key === 'page' ? '1' : '0', $key === 'page' ? '1' : 'any', esc_attr((string) $defaults[$key]), esc_html($help));
    }
    echo '</tbody></table><p class="description">The test starts with your saved position. Changing these fields only changes this test.</p>';
    submit_button('Send test invitation', 'secondary');
    echo '</fieldset></form></section>';
}

function signature_test_fields(string $operation, string $test = ''): void
{
    $test = $operation === 'start' ? wp_generate_uuid4() : $test;
    printf('<input type="hidden" name="action" value="%s"><input type="hidden" name="operation" value="%s"><input type="hidden" name="test" value="%s">',
        esc_attr(SIGNATURE_TEST_ACTION), esc_attr($operation), esc_attr($test));
    wp_nonce_field(SIGNATURE_TEST_ACTION . '_' . $operation . '_' . $test);
}

function signature_test_result(array $state): void
{
    $placement = $state['placement'];
    $label = match (true) {
        $state['completed'] => 'Signed. Download the PDF to review the position.',
        $state['phase'] === 'closed' => 'The test ended without a signature.',
        $state['phase'] === 'rejected' => 'BlockSign rejected the test request. Check the API key, account and test details.',
        $state['phase'] === 'status' => 'Invitation sent. Check the recipient’s inbox and open the signing page.',
        $state['phase'] === 'prepare' => 'PDF uploaded. Continue when BlockSign is ready to prepare the invitation.',
        $state['phase'] === 'send_pending_review' => 'The invitation could not be confirmed. Check its status before creating another test.',
        default => 'BlockSign did not confirm the action. Review the reference in BlockSign before starting another test.',
    };
    echo '<h3>Latest test</h3>';
    printf('<p role="status"><strong>%s</strong> %s</p>', esc_html($label),
        esc_html(sprintf('%s · %s · Page %d · X %s · Y %s', $state['signer_email'], match ($placement['signature_level']) {
            'fes' => 'FES', 'qes' => 'QES', default => 'EES',
        }, $placement['page'], $placement['x'], $placement['y'])));
    $reference = $state['request_id'] ?? $state['document_id'] ?? '';
    if ($reference !== '') {
        printf('<p class="description">BlockSign reference <code>%s</code></p>', esc_html($reference));
    }

    $operation = $state['completed'] ? 'download' : 'continue';
    if ($state['completed'] || in_array($state['phase'], ['prepare', 'send', 'send_pending_review', 'status'], true)) {
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
        signature_test_fields($operation, $state['test']);
        submit_button(match (true) {
            $state['completed'] => 'Download signed test PDF',
            in_array($state['phase'], ['prepare', 'send'], true) => 'Continue test invitation',
            default => 'Check test status',
        }, 'secondary', 'submit', false);
        echo '</form>';
    }
}

function handle_signature_test(): void
{
    if (!current_user_can('manage_options')) {
        wp_die('You do not have permission to manage BlockSign tests.', '', ['response' => 403]);
    }
    $operation = admin_post_field('operation');
    $test = admin_post_field('test');
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !in_array($operation, ['start', 'continue', 'download'], true)
        || !wp_is_uuid($test, 4)) {
        wp_die('Invalid BlockSign test request.', '', ['response' => 400]);
    }
    check_admin_referer(SIGNATURE_TEST_ACTION . '_' . $operation . '_' . $test);

    $user = get_current_user_id();
    $key = SIGNATURE_TEST_ACTION . '_' . $user;
    $lock = SIGNATURE_TEST_ACTION . '_lock_' . $user;
    if (!add_option($lock, '1', '', false)) {
        signature_test_redirect($user, 'A test action is already running. Check the latest test before trying again.');
    }
    $locked = true;
    $release = static function () use ($lock, &$locked): void {
        if ($locked) {
            delete_option($lock);
            $locked = false;
        }
    };
    register_shutdown_function($release);

    try {
        $state = get_transient($key);
        if ($operation === 'start') {
            if (!get_transient(SIGNATURE_TEST_ACTION . '_used_' . $user . '_' . $test)) {
                start_signature_test($key, $user, $test);
            }
        } elseif (!is_array($state) || $state['test'] !== $test) {
            throw new InvalidArgumentException('This test is no longer available. Open the latest test.');
        } elseif ($operation === 'download') {
            if (!$state['completed'] || empty($state['request_id'])) {
                throw new InvalidArgumentException('The test PDF is available once the signature is confirmed.');
            }
            $signed = client()->signedPdf($state['request_id']);
        } elseif (!$state['completed'] && in_array($state['phase'], ['prepare', 'send', 'send_pending_review', 'status'], true)) {
            advance_signature_test($key, $state, '');
        }
    } catch (InvalidArgumentException $error) {
        $notice = $error->getMessage();
    } catch (Throwable $error) {
        $notice = signature_test_error($error);
    } finally {
        $release();
    }

    if (isset($signed)) {
        nocache_headers();
        header('Content-Type: application/pdf');
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: attachment; filename="blocksign-test-signed.pdf"');
        header('Content-Length: ' . strlen($signed));
        echo $signed;
        exit;
    }
    signature_test_redirect($user, $notice ?? '');
}

function start_signature_test(string $key, int $user, string $test): void
{
    if (api_key() === '') {
        throw new InvalidArgumentException('Use BlockSign Connect or save an API key before starting the test.');
    }
    $email = trim(admin_post_field('test_email'));
    if (strlen($email) > 254 || !is_email($email)) {
        throw new InvalidArgumentException('Enter a valid recipient email address.');
    }
    $placement = SignatureSettings::validate([
        'signature_level' => admin_post_field('test_level'), 'page' => admin_post_field('test_page'),
        'x' => admin_post_field('test_x'), 'y' => admin_post_field('test_y'),
    ]);
    if ($placement['signature_level'] === SignatureSettings::DELIVERY_PROOF) {
        throw new InvalidArgumentException('Choose EES, FES or QES to test a signature position.');
    }
    $recipient = SignatureSettings::recipient([
        'signer_email' => $email, 'signer_firstname' => admin_post_field('test_firstname'),
        'signer_lastname' => admin_post_field('test_lastname'),
    ]);
    $pdf = read_uploaded_pdf($_FILES['test_pdf'] ?? null);
    Client::validatePdf($pdf);
    if (!set_transient(SIGNATURE_TEST_ACTION . '_used_' . $user . '_' . $test, true, SIGNATURE_TEST_TTL)) {
        throw new RuntimeException('Unable to reserve the test request.');
    }
    $state = $recipient + [
        'test' => $test, 'phase' => 'upload', 'placement' => $placement,
        'agreement_hash' => hash('sha256', $pdf), 'completed' => false,
    ];
    advance_signature_test($key, $state, $pdf);
}

function admin_post_field(string $key): string
{
    return is_string($_POST[$key] ?? null) ? wp_unslash($_POST[$key]) : '';
}

function read_uploaded_pdf(mixed $file): string
{
    if (!is_array($file) || ($file['error'] ?? null) !== UPLOAD_ERR_OK || !is_string($file['tmp_name'] ?? null)
        || !is_uploaded_file($file['tmp_name']) || !is_string($file['name'] ?? null)
        || strtolower(pathinfo($file['name'], PATHINFO_EXTENSION)) !== 'pdf') {
        throw new InvalidArgumentException('Choose a PDF file to upload. If the upload failed, check the server’s upload limit.');
    }
    $pdf = file_get_contents($file['tmp_name'], false, null, 0, PDF_UPLOAD_LIMIT + 1);
    if (!is_string($pdf) || strlen($pdf) > PDF_UPLOAD_LIMIT || !str_starts_with($pdf, '%PDF-')
        || !preg_match('/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/D', substr($pdf, -1024))) {
        throw new InvalidArgumentException('Upload a complete PDF of at most 10 MiB.');
    }
    return $pdf;
}

function advance_signature_test(string $key, array $state, string $pdf): void
{
    $save = static function (array $next) use ($key, &$state): void {
        if (!set_transient($key, $next, SIGNATURE_TEST_TTL) && get_transient($key) !== $next) {
            throw new RuntimeException('Unable to save the test request.');
        }
        $state = $next;
    };
    $testClient = client(static function () use (&$state, $save): void {
        $save(array_replace($state, ['phase' => 'send_pending_review']));
    }, 10);

    if ($state['phase'] === 'send_pending_review') {
        $remote = $testClient->status($state['request_id']);
        if (($remote['request_id'] ?? null) !== $state['request_id'] || ($remote['document_id'] ?? null) !== $state['document_id']) {
            throw new RuntimeException('BlockSign returned a different test request.');
        }
        if (empty($remote['sent_at']) && ($remote['completed'] ?? false) !== true) {
            return;
        }
        $save(array_replace($state, ['phase' => 'status']));
    }

    try {
        $waiting = (new SignatureWorkflow($testClient))->advance($state, $save, static fn (): string => $pdf);
        if (!$waiting && !$state['completed']) {
            $save(array_replace($state, ['phase' => 'closed']));
        }
    } catch (Throwable $error) {
        if (str_ends_with($state['phase'], '_pending_review') && in_array($error->getCode(), [400, 401, 403, 404, 422], true)) {
            $save(array_replace($state, ['phase' => 'rejected']));
        }
        throw $error;
    }
}

function signature_test_error(Throwable $error): string
{
    return match ($error->getCode()) {
        401, 403 => 'BlockSign denied access. Check the saved API key and your account permissions.',
        402 => 'BlockSign reported a payment requirement. Check billing in your BlockSign account.',
        429 => 'BlockSign is receiving too many requests. Wait and review the latest test before trying again.',
        default => 'The test action could not be confirmed. Check the latest test before trying again.',
    };
}

function signature_test_redirect(int $user, string $notice = ''): never
{
    if ($notice !== '') {
        set_transient(SIGNATURE_TEST_ACTION . '_notice_' . $user, $notice, 120);
    }
    wp_safe_redirect(admin_url('options-general.php?page=blocksign-esign#blocksign-test-title'), 303);
    exit;
}
