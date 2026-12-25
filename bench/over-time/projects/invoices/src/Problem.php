<?php

declare(strict_types=1);

namespace Invoices;

/** Something the caller did that can't be done. Becomes an answer with this status. */
final class Problem extends \Exception
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}
