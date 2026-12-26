<?php

declare(strict_types=1);

// Runs every method that starts with "test" in tests/*Test.php.
require __DIR__ . '/../src/autoload.php';
require __DIR__ . '/Bench.php';

$failed = 0;
$ran = 0;
foreach (glob(__DIR__ . '/*Test.php') ?: [] as $file) {
    if (isset($argv[1]) && !str_contains($file, $argv[1])) {
        continue;
    }
    require $file;
    $class = basename($file, '.php');
    foreach (get_class_methods($class) as $method) {
        if (!str_starts_with($method, 'test')) {
            continue;
        }
        $ran++;
        try {
            (new $class())->$method();
        } catch (Throwable $e) {
            $failed++;
            echo "FAILED $class::$method: {$e->getMessage()} ({$e->getFile()}:{$e->getLine()})\n";
        }
    }
}
echo "$ran tests, $failed failed\n";
exit($failed || !$ran ? 1 : 0);
