<?php
declare(strict_types=1);
namespace BlockSign\Magento\Model;

use BlockSign\Magento\Api\ArchiveInterface;
use RuntimeException;

final class PrivateArchive implements ArchiveInterface
{
    public function __construct(private string $baseDirectory) {}
    public function store(int $orderId, string $requestId, string $pdf, ?array $audit): array
    {
        if ($orderId < 1 || !preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iD', $requestId)
            || strlen($pdf) > 16 * 1024 * 1024 || !str_starts_with($pdf, '%PDF-')
            || !preg_match('/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/D', substr($pdf, -1024))) {
            throw new RuntimeException('Refusing unbound or invalid BlockSign evidence.');
        }
        $root = rtrim($this->baseDirectory, DIRECTORY_SEPARATOR);
        if ($root === '' || !str_starts_with($root, DIRECTORY_SEPARATOR)) { throw new RuntimeException('Private archive path must be absolute.'); }
        $folder = $root . '/blocksign/' . $orderId;
        if ((!is_dir($folder) && !mkdir($folder, 0700, true) && !is_dir($folder)) || is_link($folder)) {
            throw new RuntimeException('Cannot create private BlockSign archive.');
        }
        chmod(dirname($folder), 0700); chmod($folder, 0700);
        $pdfPath = $folder . '/' . strtolower($requestId) . '.pdf';
        self::write($pdfPath, $pdf);
        $auditPath = null;
        if ($audit !== null) {
            if (($audit['request_id'] ?? null) !== $requestId || !is_array($audit['signatures'] ?? null)) {
                throw new RuntimeException('Audit trail does not match the request.');
            }
            $auditPath = $folder . '/' . strtolower($requestId) . '.audit.json';
            self::write($auditPath, json_encode($audit, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR) . "\n");
        }
        return ['pdf_path' => substr($pdfPath, strlen($root) + 1), 'audit_path' => $auditPath === null ? null : substr($auditPath, strlen($root) + 1)];
    }
    private static function write(string $path, string $contents): void
    {
        if (is_link($path)) { throw new RuntimeException('Refusing symlink evidence target.'); }
        $temporary = tempnam(dirname($path), '.blocksign-');
        if ($temporary === false) { throw new RuntimeException('Cannot create evidence file.'); }
        try {
            if (!chmod($temporary, 0600) || file_put_contents($temporary, $contents, LOCK_EX) !== strlen($contents)
                || !rename($temporary, $path) || !chmod($path, 0600)) {
                throw new RuntimeException('Cannot atomically store BlockSign evidence.');
            }
        } finally { if (is_file($temporary)) { unlink($temporary); } }
    }
}
