<?php

declare(strict_types=1);

use Invoices\App;
use Invoices\Clock;
use Invoices\Request;
use Invoices\Response;

/** What every test starts with: an app with an empty database, at a fixed time. */
abstract class Bench
{
    protected PDO $db;
    protected Clock $clock;
    protected App $app;

    public function __construct()
    {
        $this->db = new PDO('sqlite::memory:');
        $this->clock = new Clock();
        $this->clock->set('2026-03-02 10:00:00');
        $this->app = new App($this->db, $this->clock);
    }

    /** @param array<string, mixed> $body */
    protected function call(string $method, string $path, array $body = []): Response
    {
        $parts = parse_url($path);
        parse_str($parts['query'] ?? '', $query);
        return $this->app->handle(new Request($method, $parts['path'], $query, $body));
    }

    protected function customer(string $name = 'Bakery Noord'): int
    {
        return $this->call('POST', '/customers', ['name' => $name, 'email' => 'info@example.test', 'iban' => 'NL91 ABNA 0417 1643 00'])->data()['id'];
    }

    protected static function same(mixed $expected, mixed $got): void
    {
        if ($expected !== $got) {
            throw new Exception('expected ' . json_encode($expected) . ', got ' . json_encode($got));
        }
    }
}
