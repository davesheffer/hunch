<?php

declare(strict_types=1);

namespace Invoices;

final class Clock
{
    public function __construct(private ?\DateTimeImmutable $fixed = null)
    {
    }

    public function now(): \DateTimeImmutable
    {
        return $this->fixed ?? new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
    }

    /** For tests: from now on it is this time. */
    public function set(string $time): void
    {
        $this->fixed = new \DateTimeImmutable($time, new \DateTimeZone('UTC'));
    }
}
