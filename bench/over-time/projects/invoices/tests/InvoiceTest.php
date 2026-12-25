<?php

declare(strict_types=1);

final class InvoiceTest extends Bench
{
    public function testMakesADraft(): void
    {
        $made = $this->call('POST', '/invoices', ['customer_id' => $this->customer(), 'lines' => [
            ['text' => 'Bread', 'quantity' => 3, 'cents' => 250],
            ['text' => 'Delivery', 'quantity' => 1, 'cents' => 500],
        ]]);
        self::same(201, $made->status);
        self::same(['draft', 1250], [$made->data()['status'], $made->data()['net']]);
        self::same($made->data(), $this->call('GET', '/invoices/' . $made->data()['id'])->data());
        self::same(1, count($this->call('GET', '/invoices')->data()['invoices']));
    }

    public function testNeedsLinesAndACustomer(): void
    {
        $id = $this->customer();
        self::same(400, $this->call('POST', '/invoices', ['customer_id' => $id])->status);
        self::same(400, $this->call('POST', '/invoices', ['customer_id' => $id, 'lines' => [['text' => 'x', 'quantity' => 0, 'cents' => 1]]])->status);
        self::same(400, $this->call('POST', '/invoices', ['customer_id' => $id, 'lines' => [['text' => 'x', 'quantity' => 1, 'cents' => 1.5]]])->status);
        self::same(404, $this->call('POST', '/invoices', ['customer_id' => 9, 'lines' => [['text' => 'x', 'quantity' => 1, 'cents' => 1]]])->status);
    }
}
