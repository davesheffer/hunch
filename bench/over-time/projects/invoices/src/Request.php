<?php

declare(strict_types=1);

namespace Invoices;

final class Request
{
    /**
     * @param array<string, string> $query
     * @param array<string, mixed> $body
     */
    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $query = [],
        public readonly array $body = [],
    ) {
    }

    public static function fromGlobals(): self
    {
        $raw = file_get_contents('php://input') ?: '';
        $body = $raw === '' ? [] : json_decode($raw, true);
        if (!is_array($body)) {
            throw new Problem(400, 'The body is not JSON');
        }
        return new self($_SERVER['REQUEST_METHOD'], parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/', $_GET, $body);
    }

    /** A text from the body that has to be there. */
    public function text(string $name): string
    {
        $value = $this->body[$name] ?? null;
        if (!is_string($value) || trim($value) === '') {
            throw new Problem(400, "$name is missing");
        }
        return trim($value);
    }
}
