<?php
declare(strict_types=1);
namespace BlockSign\Magento\Api;
use BlockSign\ESign\Client;
interface ClientProviderInterface { public function get(): Client; }
