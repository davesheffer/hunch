<?php

declare(strict_types=1);

namespace Invoices;

final class Invoices
{
    public function __construct(private \PDO $db, private Clock $clock, private Customers $customers)
    {
    }

    public function list(Request $request): Response
    {
        $rows = $this->db->query('SELECT * FROM invoices ORDER BY id DESC')->fetchAll();
        return Response::json(['invoices' => array_map($this->view(...), $rows)]);
    }

    public function show(Request $request, int $id): Response
    {
        return Response::json($this->view($this->find($id)));
    }

    public function create(Request $request): Response
    {
        $customer = $this->customers->find((int) ($request->body['customer_id'] ?? 0));
        $lines = $this->lines($request);
        $this->db->beginTransaction();
        $this->db->prepare("INSERT INTO invoices (customer_id, status, created_at) VALUES (?, 'draft', ?)")
            ->execute([$customer['id'], $this->clock->now()->format('Y-m-d\TH:i:s\Z')]);
        $id = (int) $this->db->lastInsertId();
        $insert = $this->db->prepare('INSERT INTO invoice_lines (invoice_id, text, quantity, cents) VALUES (?, ?, ?, ?)');
        foreach ($lines as $line) {
            $insert->execute([$id, $line['text'], $line['quantity'], $line['cents']]);
        }
        $this->db->commit();
        return Response::json($this->view($this->find($id)), 201);
    }

    /** @return array<string, mixed> */
    private function find(int $id): array
    {
        $query = $this->db->prepare('SELECT * FROM invoices WHERE id = ?');
        $query->execute([$id]);
        return $query->fetch() ?: throw new Problem(404, "There is no invoice $id");
    }

    /**
     * The lines of a request, checked. `cents` is the price of one.
     *
     * @return list<array{text: string, quantity: int, cents: int}>
     */
    private function lines(Request $request): array
    {
        $lines = $request->body['lines'] ?? null;
        if (!is_array($lines) || $lines === []) {
            throw new Problem(400, 'An invoice needs lines');
        }
        $checked = [];
        foreach (array_values($lines) as $i => $line) {
            $n = $i + 1;
            if (!is_array($line) || !is_string($line['text'] ?? null) || trim($line['text']) === '') {
                throw new Problem(400, "Line $n has no text");
            }
            if (!is_int($line['quantity'] ?? null) || $line['quantity'] < 1) {
                throw new Problem(400, "The quantity of line $n is a whole number above 0");
            }
            if (!is_int($line['cents'] ?? null)) {
                throw new Problem(400, "The price of line $n is in whole cents");
            }
            $checked[] = ['text' => trim($line['text']), 'quantity' => $line['quantity'], 'cents' => $line['cents']];
        }
        return $checked;
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function view(array $row): array
    {
        $query = $this->db->prepare('SELECT text, quantity, cents FROM invoice_lines WHERE invoice_id = ? ORDER BY id');
        $query->execute([$row['id']]);
        $lines = array_map(static fn (array $l): array => ['text' => $l['text'], 'quantity' => (int) $l['quantity'], 'cents' => (int) $l['cents']], $query->fetchAll());
        return [
            'id' => (int) $row['id'],
            'customer_id' => (int) $row['customer_id'],
            'status' => $row['status'],
            'created_at' => $row['created_at'],
            'sent_at' => $row['sent_at'],
            'due_on' => $row['due_on'],
            'lines' => $lines,
            'net' => array_sum(array_map(static fn (array $l): int => $l['quantity'] * $l['cents'], $lines)),
        ];
    }
}
