<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit;
}
require_once __DIR__ . '/@CORE@/Connect.php';
require_once __DIR__ . '/@CORE@/ConnectGuide.php';
require_once __DIR__ . '/@CORE@/ConnectCommand.php';
exit(\BlockSign\ESign\ConnectCommand::run($argv, '@INTEGRATION@'));
