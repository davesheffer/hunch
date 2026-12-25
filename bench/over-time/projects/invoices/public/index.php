<?php

declare(strict_types=1);

require __DIR__ . '/../src/autoload.php';

use Invoices\App;
use Invoices\Clock;
use Invoices\Problem;
use Invoices\Request;
use Invoices\Response;

$dsn = getenv('INVOICES_DSN') ?: 'sqlite:' . __DIR__ . '/../data/invoices.sqlite';
if (str_starts_with($dsn, 'sqlite:') && !is_dir(__DIR__ . '/../data')) {
    mkdir(__DIR__ . '/../data');
}
$db = new PDO($dsn, getenv('INVOICES_USER') ?: null, getenv('INVOICES_PASSWORD') ?: null);
try {
    (new App($db, new Clock()))->handle(Request::fromGlobals())->send();
} catch (Problem $problem) {
    Response::json(['error' => $problem->getMessage()], $problem->status)->send();
}
