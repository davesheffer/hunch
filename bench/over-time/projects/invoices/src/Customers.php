<?php

declare(strict_types=1);

namespace Invoices;

final class Customers
{
    public function __construct(private \PDO $db, private Clock $clock)
    {
    }

    public function list(Request $request): Response
    {
        $rows = $this->db->query('SELECT * FROM customers ORDER BY name, id')->fetchAll();
        return Response::json(['customers' => array_map($this->view(...), $rows)]);
    }

    public function show(Request $request, int $id): Response
    {
        return Response::json($this->view($this->find($id)));
    }

    public function create(Request $request): Response
    {
        $email = self::email($request->text('email'));
        $iban = self::iban($request->text('iban'));
        $this->db->prepare('INSERT INTO customers (name, email, iban, created_at) VALUES (?, ?, ?, ?)')
            ->execute([$request->text('name'), $email, $iban, $this->clock->now()->format('Y-m-d\TH:i:s\Z')]);
        return Response::json($this->view($this->find((int) $this->db->lastInsertId())), 201);
    }

    /** @return array<string, mixed> */
    public function find(int $id): array
    {
        $query = $this->db->prepare('SELECT * FROM customers WHERE id = ?');
        $query->execute([$id]);
        return $query->fetch() ?: throw new Problem(404, "There is no customer $id");
    }

    private static function email(string $email): string
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false ? $email : throw new Problem(400, 'email is not an email address');
    }

    private static function iban(string $iban): string
    {
        $iban = strtoupper(str_replace(' ', '', $iban));
        return preg_match('/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/', $iban) ? $iban : throw new Problem(400, 'iban is not an IBAN');
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function view(array $row): array
    {
        return ['id' => (int) $row['id'], 'name' => $row['name'], 'email' => $row['email'], 'iban' => $row['iban']];
    }
}
