<?php

declare(strict_types=1);

namespace Invoices;

final class Response
{
    private function __construct(
        public readonly int $status,
        public readonly string $type,
        public readonly string $body,
    ) {
    }

    public static function json(mixed $data, int $status = 200): self
    {
        return new self($status, 'application/json', json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    }

    public static function text(string $body, string $type = 'text/plain; charset=utf-8'): self
    {
        return new self(200, $type, $body);
    }

    public static function nothing(): self
    {
        return new self(204, 'text/plain', '');
    }

    /** @return array<mixed> */
    public function data(): array
    {
        return json_decode($this->body, true, flags: JSON_THROW_ON_ERROR);
    }

    public function send(): void
    {
        http_response_code($this->status);
        header("Content-Type: $this->type");
        echo $this->body;
    }
}
