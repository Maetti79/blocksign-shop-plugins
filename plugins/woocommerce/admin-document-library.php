<?php

declare(strict_types=1);

namespace BlockSign\WooCommerce;

use BlockSign\ESign\SignatureSettings;
use InvalidArgumentException;
use RuntimeException;
use Throwable;
use WP_Post;

defined('ABSPATH') || exit;

const DOCUMENT_TYPE = 'bsesign_document';
const DOCUMENT_META = '_blocksign_esign_document';
const DOCUMENT_ACTION = 'blocksign_esign_save_document';

add_action('init', static function (): void {
    register_post_type(DOCUMENT_TYPE, [
        'public' => false,
        'rewrite' => false,
        'query_var' => false,
        'capability_type' => DOCUMENT_TYPE,
        'map_meta_cap' => true,
    ]);
});

add_action('admin_post_' . DOCUMENT_ACTION, __NAMESPACE__ . '\handle_document_save');

function library_documents(): array
{
    return get_posts([
        'post_type' => DOCUMENT_TYPE,
        'post_status' => 'private',
        'posts_per_page' => -1,
        'orderby' => 'title ID',
        'order' => 'ASC',
    ]);
}

function library_document_data(?WP_Post $post): ?array
{
    if ($post === null || $post->post_type !== DOCUMENT_TYPE || $post->post_status !== 'private') {
        return null;
    }
    $data = json_decode($post->post_content, true);
    if (!is_array($data) || !is_string($data['file'] ?? null)
        || !preg_match('/\Ablocksign-doc-[a-f0-9-]{36}\.pdf\z/', $data['file'])
        || !is_array($data['placement'] ?? null)) {
        return null;
    }
    return ['file' => $data['file'], 'placement' => SignatureSettings::validate($data['placement'])];
}

function library_url(int $document = 0): string
{
    $url = admin_url('options-general.php?page=blocksign-esign');
    return ($document ? add_query_arg('blocksign_document', $document, $url) : $url) . '#blocksign-library-title';
}

function document_library_form(): void
{
    $id = absint(is_string($_GET['blocksign_document'] ?? null) ? $_GET['blocksign_document'] : 0);
    $document = $id ? get_post($id) : null;
    $data = library_document_data($document);
    $noticeKey = DOCUMENT_ACTION . '_' . get_current_user_id();
    $notice = get_transient($noticeKey);
    delete_transient($noticeKey);
    $levels = ['aes' => 'EES', 'fes' => 'FES', 'qes' => 'QES'];

    echo '<hr><section aria-labelledby="blocksign-library-title"><h2 id="blocksign-library-title">Document library</h2>';
    echo '<p>Upload an agreement PDF and set where recipients sign. Select the saved document in a product’s General settings to use it as that product’s first required PDF.</p>';
    if (is_array($notice)) {
        printf('<div class="notice notice-%s inline"><p>%s</p></div>', $notice['success'] ? 'success' : 'error', esc_html($notice['message']));
    }

    $documents = library_documents();
    if ($documents) {
        echo '<ul class="ul-disc">';
        foreach ($documents as $entry) {
            $placement = library_document_data($entry)['placement'] ?? null;
            if ($placement === null) {
                continue;
            }
            $summary = (SignatureSettings::isDelivery($placement) ? 'Proof of delivery' : 'Signature')
                . ' · ' . $levels[$placement['signature_level']];
            if (!SignatureSettings::isDelivery($placement)) {
                $summary .= sprintf(' · Page %d · X %s · Y %s', $placement['page'], $placement['x'], $placement['y']);
            }
            printf('<li><a href="%s" aria-label="%s">%s</a> · %s</li>',
                esc_url(library_url($entry->ID)), esc_attr('Edit ' . $entry->post_title),
                esc_html($entry->post_title), esc_html($summary));
        }
        echo '</ul>';
    }

    $editing = $data !== null;
    $directory = private_pdf_directory();
    if (!$editing && ($directory === null || !is_writable($directory))) {
        echo '<p>Save a private PDF directory that WordPress can write to before uploading a document.</p></section>';
        return;
    }
    $placement = $data['placement'] ?? signature_settings();
    echo $editing ? '<h3>Edit document</h3>' : '<h3>Add a PDF</h3>';
    printf('<form method="post" enctype="multipart/form-data" action="%s">', esc_url(admin_url('admin-post.php')));
    printf('<input type="hidden" name="action" value="%s"><input type="hidden" name="document_id" value="%d">',
        esc_attr(DOCUMENT_ACTION), $editing ? $id : 0);
    $upload = $editing ? '' : wp_generate_uuid4();
    printf('<input type="hidden" name="document_upload" value="%s">', esc_attr($upload));
    wp_nonce_field(DOCUMENT_ACTION . '_' . ($editing ? $id : $upload));
    echo '<table class="form-table"><tbody>';
    printf('<tr><th scope="row"><label for="blocksign-document-name">Document name</label></th><td><input id="blocksign-document-name" class="regular-text" name="document_name" maxlength="120" value="%s" required></td></tr>',
        esc_attr($editing ? $document->post_title : ''));
    if (!$editing) {
        echo '<tr><th scope="row"><label for="blocksign-document-pdf">Agreement PDF</label></th><td><input id="blocksign-document-pdf" name="document_pdf" type="file" accept=".pdf,application/pdf" aria-describedby="blocksign-document-pdf-help" required><p class="description" id="blocksign-document-pdf-help">Up to 10 MiB. The PDF stays in the private BlockSign directory.</p></td></tr>';
    }
    document_type_field('document_type', $placement);
    echo '<tr><th scope="row"><label for="blocksign-document-level">Signature level</label></th><td><select id="blocksign-document-level" name="document_level" aria-describedby="blocksign-document-level-help">';
    foreach ($levels as $value => $label) {
        printf('<option value="%s"%s>%s</option>', esc_attr($value), selected($placement['signature_level'], $value, false), esc_html($label));
    }
    echo '</select><p class="description" id="blocksign-document-level-help">Proof of delivery does not use a signature position.</p></td></tr>';
    foreach (['page' => ['PDF page', 'Pages start at 1.'], 'x' => ['X from left', 'Distance from the left edge in PDF units.'], 'y' => ['Y from top', 'Distance from the top edge in PDF units.']] as $key => [$label, $help]) {
        printf('<tr><th scope="row"><label for="blocksign-document-%1$s">%2$s</label></th><td><input id="blocksign-document-%1$s" name="document_%1$s" type="number" min="%3$s" step="%4$s" value="%5$s" aria-describedby="blocksign-document-%1$s-help" required><p class="description" id="blocksign-document-%1$s-help">%6$s</p></td></tr>',
            esc_attr($key), esc_html($label), $key === 'page' ? '1' : '0', $key === 'page' ? '1' : 'any',
            esc_attr((string) $placement[$key]), esc_html($help));
    }
    echo '</tbody></table>';
    submit_button($editing ? 'Save document settings' : 'Upload and save document');
    if ($editing) {
        printf('<p><a href="%s">Add another PDF</a></p>', esc_url(library_url()));
    }
    echo '</form></section>';
}

function handle_document_save(): never
{
    if (!current_user_can('manage_options')) {
        wp_die('You do not have permission to manage BlockSign documents.', '', ['response' => 403]);
    }
    $id = filter_var(admin_post_field('document_id'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);
    $upload = admin_post_field('document_upload');
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || $id === false || ($id === 0 && !wp_is_uuid($upload, 4))) {
        wp_die('Invalid BlockSign document request.', '', ['response' => 400]);
    }
    check_admin_referer(DOCUMENT_ACTION . '_' . ($id ?: $upload));

    $uploaded = null;
    try {
        $title = sanitize_text_field(admin_post_field('document_name'));
        if (!preg_match('/\A.{1,120}\z/us', $title)) {
            throw new InvalidArgumentException('Enter a document name of up to 120 characters.');
        }
        $placement = SignatureSettings::validate([
            'document_type' => admin_post_field('document_type') ?: null,
            'signature_level' => admin_post_field('document_level'), 'page' => admin_post_field('document_page'),
            'x' => admin_post_field('document_x'), 'y' => admin_post_field('document_y'),
        ]);

        if ($id) {
            $data = library_document_data(get_post($id));
            if ($data === null) {
                throw new InvalidArgumentException('This BlockSign document is no longer available.');
            }
            $file = $data['file'];
        } else {
            $file = 'blocksign-doc-' . $upload . '.pdf';
            $uploaded = store_library_pdf($file, read_uploaded_pdf($_FILES['document_pdf'] ?? null));
        }
        $post = [
            'post_type' => DOCUMENT_TYPE, 'post_status' => 'private', 'post_title' => $title,
            'post_content' => json_encode(['file' => $file, 'placement' => $placement], JSON_THROW_ON_ERROR),
        ];
        $saved = $id ? wp_update_post(wp_slash($post + ['ID' => $id]), true) : wp_insert_post(wp_slash($post), true);
        if (is_wp_error($saved) || !$saved) {
            throw new RuntimeException('WordPress could not save the document.');
        }
        $id = $saved;
        $uploaded = null;
        $notice = ['success' => true, 'message' => 'Document saved.'];
    } catch (Throwable $error) {
        if ($uploaded !== null) {
            unlink($uploaded);
        }
        $notice = ['success' => false, 'message' => $error instanceof InvalidArgumentException
            ? $error->getMessage() : 'The document could not be saved. Check the private PDF directory and try again.'];
    }
    set_transient(DOCUMENT_ACTION . '_' . get_current_user_id(), $notice, 120);
    wp_safe_redirect(library_url($id), 303);
    exit;
}

function store_library_pdf(string $file, string $pdf): string
{
    $directory = private_pdf_directory();
    if ($directory === null || !is_writable($directory)) {
        throw new InvalidArgumentException('Configure a private PDF directory that WordPress can write to.');
    }
    $path = $directory . DIRECTORY_SEPARATOR . $file;
    $handle = @fopen($path, 'xb');
    if ($handle === false) {
        throw new RuntimeException('Could not create the private PDF.');
    }
    try {
        if (!chmod($path, 0600) || fwrite($handle, $pdf) !== strlen($pdf) || !fflush($handle)) {
            throw new RuntimeException('Could not write the private PDF.');
        }
    } catch (Throwable $error) {
        fclose($handle);
        unlink($path);
        throw $error;
    }
    fclose($handle);
    return $path;
}
