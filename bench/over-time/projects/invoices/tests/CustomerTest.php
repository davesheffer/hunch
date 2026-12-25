<?php

declare(strict_types=1);

final class CustomerTest extends Bench
{
    public function testAddsAndLists(): void
    {
        $this->customer('Zuid');
        $id = $this->customer('Noord');
        self::same(['Noord', 'Zuid'], array_column($this->call('GET', '/customers')->data()['customers'], 'name'));
        self::same('NL91ABNA0417164300', $this->call('GET', "/customers/$id")->data()['iban']);
        self::same(404, $this->call('GET', '/customers/99')->status);
    }

    public function testRefusesWhatMakesNoSense(): void
    {
        self::same(400, $this->call('POST', '/customers', ['name' => 'X', 'email' => 'x', 'iban' => 'NL91ABNA0417164300'])->status);
        self::same(400, $this->call('POST', '/customers', ['name' => 'X', 'email' => 'x@example.test', 'iban' => '12'])->status);
        self::same(400, $this->call('POST', '/customers', ['email' => 'x@example.test'])->status);
    }

    public function testOtherCalls(): void
    {
        self::same(404, $this->call('GET', '/nothing')->status);
        self::same(405, $this->call('PUT', '/customers')->status);
    }
}
