<?php

declare(strict_types=1);

namespace Invoices;

final class Schema
{
    public static function create(\PDO $db): void
    {
        $id = $db->getAttribute(\PDO::ATTR_DRIVER_NAME) === 'mysql' ? 'INTEGER PRIMARY KEY AUTO_INCREMENT' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
        $db->exec("CREATE TABLE IF NOT EXISTS customers (
            id $id,
            name VARCHAR(200) NOT NULL,
            email VARCHAR(200) NOT NULL,
            iban VARCHAR(34) NOT NULL,
            created_at VARCHAR(20) NOT NULL,
            archived_at VARCHAR(20) NULL
        )");
        $db->exec("CREATE TABLE IF NOT EXISTS invoices (
            id $id,
            customer_id INTEGER NOT NULL REFERENCES customers (id),
            status VARCHAR(10) NOT NULL,
            created_at VARCHAR(20) NOT NULL,
            sent_at VARCHAR(20) NULL,
            due_on VARCHAR(10) NULL
        )");
        $db->exec("CREATE TABLE IF NOT EXISTS invoice_lines (
            id $id,
            invoice_id INTEGER NOT NULL REFERENCES invoices (id),
            text VARCHAR(200) NOT NULL,
            quantity INTEGER NOT NULL,
            cents INTEGER NOT NULL
        )");
    }
}
