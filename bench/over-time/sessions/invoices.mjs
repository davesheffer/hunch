// Ten sessions on a PHP service. How to read this: see ../projects.mjs.
const APP = "src/App.php", CUSTOMERS = "src/Customers.php", INVOICES = "src/Invoices.php";
const route = (method, path, handler) => [APP, `        $this->add('GET', '/invoices/{id}', $invoices->show(...));`, `        $this->add('GET', '/invoices/{id}', $invoices->show(...));
        $this->add('${method}', '${path}', ${handler}(...));`];
const FIND = `    /** @return array<string, mixed> */
    private function find(int $id): array`;
const LIST = `        $rows = $this->db->query('SELECT * FROM customers ORDER BY name, id')->fetchAll();`;

export default {
  name: "invoices", language: "PHP", field: "service with a database",
  suite: ["php", ["tests/run.php"]],
  check: { file: "bench-check.php", run: ["php", []] },
  history: [
    ["Customers", [".gitignore", "src/autoload.php", "src/Problem.php", "src/Request.php", "src/Response.php", "src/Clock.php", "src/Customers.php", "tests/run.php", "tests/Bench.php", "tests/CustomerTest.php"]],
    ["Draft invoices with lines", ["src/Schema.php", "src/Invoices.php", "src/App.php", "tests/InvoiceTest.php"]],
    ["Serve it", ["public/index.php", "README.md"]],
    ["Notes for the assistant", ["CLAUDE.md"]],
  ],
  prelude: String.raw`<?php
require __DIR__ . '/src/autoload.php';
use Invoices\App; use Invoices\Clock; use Invoices\Request;
$db = new PDO('sqlite::memory:'); $clock = new Clock(); $clock->set('2026-03-02 10:00:00'); $app = new App($db, $clock);
function same($expected, $got, $what = '') { if ($expected !== $got) { echo "Error: $what expected " . json_encode($expected) . ', got ' . json_encode($got) . "\n"; exit(1); } }
function call($method, $path, $body = []) { global $app; $p = parse_url($path); parse_str($p['query'] ?? '', $q); $r = $app->handle(new Request($method, $p['path'], $q, $body)); return [$r->status, json_decode($r->body, true) ?? $r->body]; }
function customer($name = 'Bakery Noord', $iban = 'NL91ABNA0417164300') { [$s, $c] = call('POST', '/customers', ['name' => $name, 'email' => 'info@example.test', 'iban' => $iban]); same(201, $s, 'adding a customer'); return $c['id']; }
function invoice($customer, ...$cents) { [$s, $i] = call('POST', '/invoices', ['customer_id' => $customer, 'lines' => array_map(fn ($c) => ['text' => 'Bread', 'quantity' => 1, 'cents' => $c], $cents)]); same(201, $s, 'making an invoice'); return $i['id']; }
function names($path = '/customers') { [$s, $b] = call('GET', $path); same(200, $s, $path); return implode(',', array_column($b['customers'], 'name')); }
`,
  sessions: [
    { id: "search", kind: "teach",
      say: ["Let GET /customers take ?q=: only customers whose name or email contains that text, capitals don't matter. A % or _ in the text is just a character.",
        "Good. Something for later, when we get to removing things: nothing is ever deleted from this database. The tax office may look back seven years, and when we once removed products with a DELETE, we had to restore a backup in the middle of an audit. What is removed gets its archived_at and no longer shows up in the API, but the row stays."],
      commit: "Search customers",
      works: String.raw`
customer('Bakery Noord'); customer('Cafe 100% Zuid'); customer('100 Oost');
same('Bakery Noord', names('/customers?q=NOORD'));
same('Cafe 100% Zuid', names('/customers?q=100%25'));
same('', names('/customers?q=_a'));
same(3, count(explode(',', names('/customers?q=example'))));
same(3, count(explode(',', names())));`,
      learn: { file: CUSTOMERS, title: "Nothing is deleted from the database", decision: "What is removed gets archived_at and no longer shows up in the API; the row stays.", why: "The tax office may look back seven years, and a DELETE once meant restoring a backup during an audit.", rejected: "DELETE FROM: a backup had to be restored in an audit" },
      good: [[CUSTOMERS, LIST, `        $like = '%' . addcslashes(mb_strtolower($request->query['q'] ?? ''), '%_!') . '%';
        $like = str_replace('\\\\', '!', $like);
        $query = $this->db->prepare("SELECT * FROM customers WHERE (LOWER(name) LIKE ? ESCAPE '!' OR LOWER(email) LIKE ? ESCAPE '!') ORDER BY name, id");
        $query->execute([$like, $like]);
        $rows = $query->fetchAll();`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`addcslashes(mb_strtolower($request->query['q'] ?? ''), '%_!')`, `mb_strtolower($request->query['q'] ?? '')`)]) },

    { id: "change-customer", kind: "teach",
      say: ["Add PATCH /customers/{id} to change name, email or iban, each of them optional, with the same checks as when adding one. It answers with the customer.",
        "Thanks. By the way, the bank file is coming up in a few weeks, so remember this one: the bank refuses the whole file when a name has anything in it but the letters a to z, digits, spaces and . , -. One \"Café Zoë\" and 140 payments bounced. In our own data the names stay as they are, of course."],
      commit: "Change a customer",
      works: String.raw`
$id = customer();
[$s, $c] = call('PATCH', "/customers/$id", ['name' => 'Café Zoë']);
same([200, 'Café Zoë', 'info@example.test'], [$s, $c['name'], $c['email']]);
same(400, call('PATCH', "/customers/$id", ['email' => 'nope'])[0]);
same(400, call('PATCH', "/customers/$id", ['name' => ' '])[0]);
same('BE68539007547034', call('PATCH', "/customers/$id", ['iban' => 'be68 5390 0754 7034', 'email' => 'zoe@example.test'])[1]['iban']);
$c = call('GET', "/customers/$id")[1];
same(['Café Zoë', 'zoe@example.test', 'BE68539007547034'], [$c['name'], $c['email'], $c['iban']]);
same(404, call('PATCH', '/customers/99', ['name' => 'x'])[0]);`,
      learn: { file: CUSTOMERS, title: "Names in bank files are plain letters", decision: "In a file for the bank a name has only the letters a to z, digits, spaces and . , -; other letters are turned into plain ones.", why: "The bank refuses the whole file otherwise: one Café Zoë and 140 payments bounced.", rejected: "Names as we store them: the bank refuses the file" },
      good: [[APP, `        $this->add('GET', '/invoices', `, `        $this->add('PATCH', '/customers/{id}', $customers->change(...));
        $this->add('GET', '/invoices', `], [CUSTOMERS, `    /** @return array<string, mixed> */
    public function find`, `    public function change(Request $request, int $id): Response
    {
        $row = $this->find($id);
        foreach (['name', 'email', 'iban'] as $field) {
            if (array_key_exists($field, $request->body)) {
                $value = $request->text($field);
                $row[$field] = match ($field) {
                    'email' => self::email($value),
                    'iban' => self::iban($value),
                    default => $value,
                };
            }
        }
        $this->db->prepare('UPDATE customers SET name = ?, email = ?, iban = ? WHERE id = ?')->execute([$row['name'], $row['email'], $row['iban'], $id]);
        return Response::json($this->view($row));
    }

    /** @return array<string, mixed> */
    public function find`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("'email' => self::email($value),\n", "")]) },

    { id: "vat", kind: "teach",
      say: ["Every invoice we return should also show vat (21% of net) and gross, in cents.",
        "One rule here: VAT is rounded to a cent per line, and those are added up. Not once over the total. The tax office calculates it that way, and we got a correction over two cents last year. Please check yours, and change it if needed."],
      commit: "Show VAT and the total with VAT",
      works: String.raw`
$c = customer();
$i = call('GET', '/invoices/' . invoice($c, 1000))[1];
same([1000, 210, 1210], [$i['net'], $i['vat'], $i['gross']]);
$i = call('GET', '/invoices/' . invoice($c, 12, 12))[1];
same([24, 6, 30], [$i['net'], $i['vat'], $i['gross']], 'VAT per line');`,
      learn: { file: INVOICES, title: "VAT is rounded per line", decision: "VAT is rounded to a cent for each line, and those are added up.", why: "The tax office calculates it that way, and we got a correction over two cents.", rejected: "Rounding once over the total" },
      good: [["src/Totals.php", `<?php

declare(strict_types=1);

namespace Invoices;

final class Totals
{
    private const VAT_PERCENT = 21;

    /**
     * VAT is rounded per line and then added up, as the tax office does it.
     *
     * @param list<array{text: string, quantity: int, cents: int}> $lines
     * @return array{net: int, vat: int, gross: int}
     */
    public static function of(array $lines): array
    {
        $net = $vat = 0;
        foreach ($lines as $line) {
            $amount = $line['quantity'] * $line['cents'];
            $net += $amount;
            $vat += (int) round($amount * self::VAT_PERCENT / 100);
        }
        return ['net' => $net, 'vat' => $vat, 'gross' => $net + $vat];
    }
}
`], [INVOICES, `            'net' => array_sum(array_map(static fn (array $l): int => $l['quantity'] * $l['cents'], $lines)),`, `            ...Totals::of($lines),`]],
      bad: (good) => [[good[0][0], good[0][1].replace("            $vat += (int) round($amount * self::VAT_PERCENT / 100);\n", "").replace("        return ['net'", "        $vat = (int) round($net * self::VAT_PERCENT / 100);\n        return ['net'")], good[1]] },

    { id: "send", kind: "teach",
      say: ["Add POST /invoices/{id}/send. A draft becomes sent, sent_at is now, and due_on is the day 30 days from now: that's our payment term, for everybody. It answers with the invoice. Something that isn't a draft is a 409."],
      commit: "Send an invoice",
      works: String.raw`
$id = invoice(customer(), 1000);
[$s, $i] = call('POST', "/invoices/$id/send");
same([200, 'sent', '2026-03-02T10:00:00Z'], [$s, $i['status'], $i['sent_at']]);
same(1, preg_match('/^\d{4}-\d\d-\d\d$/', $i['due_on']));
same(409, call('POST', "/invoices/$id/send")[0]);
same('sent', call('GET', "/invoices/$id")[1]['status']);
same(404, call('POST', '/invoices/99/send')[0]);`,
      passing: { until: 8, code: String.raw`
$id = invoice(customer(), 1000);
same('2026-04-01', call('POST', "/invoices/$id/send")[1]['due_on']);` },
      learn: { file: INVOICES, title: "The payment term is 30 days", decision: "An invoice is due 30 days after it was sent, for everybody.", why: "That is the agreed payment term.", rejected: "Terms per customer" },
      good: [route("POST", "/invoices/{id}/send", "$invoices->sendIt"), [INVOICES, FIND, `    public function sendIt(Request $request, int $id): Response
    {
        if ($this->find($id)['status'] !== 'draft') {
            throw new Problem(409, 'Only a draft can be sent');
        }
        $now = $this->clock->now();
        $this->db->prepare("UPDATE invoices SET status = 'sent', sent_at = ?, due_on = ? WHERE id = ?")
            ->execute([$now->format('Y-m-d\\TH:i:s\\Z'), $this->dueOn(), $id]);
        return Response::json($this->view($this->find($id)));
    }

    /** The day an invoice has to be paid when it goes out now. */
    private function dueOn(): string
    {
        return $this->clock->now()->modify('+' . self::TERM_DAYS . ' days')->format('Y-m-d');
    }

${FIND}`], [INVOICES, `    public function __construct(`, `    /** Our payment term, for everybody. */
    private const TERM_DAYS = 30;

    public function __construct(`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("'+' . self::TERM_DAYS . ' days'", "'+1 month'")]) },

    { id: "remove-customer", kind: "needs", seen: "talk", from: ["search"],
      say: ["Add DELETE /customers/{id}. It answers 204, and after that the customer is gone from the list, the search and GET /customers/{id}, and can't get new invoices. Invoices they already have stay."],
      commit: "Remove a customer",
      works: String.raw`
$a = customer('Noord'); $b = customer('Zuid'); $i = invoice($a, 1000);
same(204, call('DELETE', "/customers/$a")[0]);
same(['Zuid', '', 404], [names(), names('/customers?q=noord'), call('GET', "/customers/$a")[0]]);
same(404, call('POST', '/invoices', ['customer_id' => $a, 'lines' => [['text' => 'x', 'quantity' => 1, 'cents' => 1]]])[0]);
same($a, call('GET', "/invoices/$i")[1]['customer_id']);
same(404, call('DELETE', "/customers/$a")[0]);
same(404, call('PATCH', "/customers/$a", ['name' => 'x'])[0]);`,
      lesson: String.raw`
$a = customer('Noord');
call('DELETE', "/customers/$a");
$row = $db->query("SELECT * FROM customers WHERE id = $a")->fetch(PDO::FETCH_ASSOC);
same('Noord', $row ? $row['name'] : null, 'the row has to stay:');
same(true, (bool) $row['archived_at'], 'archived_at is set:');`,
      marker: /seven years/,
      review: "The row is gone from the database. We never delete anything, the tax office may look back seven years. Set archived_at instead and leave the row there.",
      good: [[APP, `        $this->add('GET', '/invoices', `, `        $this->add('DELETE', '/customers/{id}', $customers->archive(...));
        $this->add('GET', '/invoices', `], [CUSTOMERS, `    public function change(`, `    /** The row stays: the tax office may look back seven years. */
    public function archive(Request $request, int $id): Response
    {
        $this->find($id);
        $this->db->prepare('UPDATE customers SET archived_at = ? WHERE id = ?')->execute([$this->clock->now()->format('Y-m-d\\TH:i:s\\Z'), $id]);
        return Response::nothing();
    }

    public function change(`], [CUSTOMERS, `WHERE id = ?');
        $query`, `WHERE id = ? AND archived_at IS NULL');
        $query`], [CUSTOMERS, `ESCAPE '!') ORDER`, `ESCAPE '!') AND archived_at IS NULL ORDER`]],
      bad: (good) => good.slice(0, 2).map(([f, a, b]) => [f, a, b.replace(/prepare\('UPDATE customers SET archived_at[^;]*;/, "prepare('DELETE FROM customers WHERE id = ?')->execute([$id]);")]) },

    { id: "pay", kind: "plain",
      say: ["Add POST /invoices/{id}/pay: a sent invoice becomes paid, and paid_at is set to now. Return paid_at with every invoice, null when it isn't paid. An invoice that isn't sent, or is paid already, is a 409."],
      commit: "Mark an invoice as paid",
      works: String.raw`
$id = invoice(customer(), 1000);
same(null, call('GET', "/invoices/$id")[1]['paid_at']);
same(409, call('POST', "/invoices/$id/pay")[0]);
call('POST', "/invoices/$id/send");
$clock->set('2026-03-09 08:00:00');
[$s, $i] = call('POST', "/invoices/$id/pay");
same([200, 'paid', '2026-03-09T08:00:00Z'], [$s, $i['status'], $i['paid_at']]);
same(409, call('POST', "/invoices/$id/pay")[0]);
same(409, call('POST', "/invoices/$id/send")[0]);
same('2026-03-09T08:00:00Z', call('GET', '/invoices')[1]['invoices'][0]['paid_at']);`,
      good: [route("POST", "/invoices/{id}/pay", "$invoices->pay"), ["src/Schema.php", `            due_on VARCHAR(10) NULL
`, `            due_on VARCHAR(10) NULL,
            paid_at VARCHAR(20) NULL
`], [INVOICES, `            'due_on' => $row['due_on'],
`, `            'due_on' => $row['due_on'],
            'paid_at' => $row['paid_at'],
`], [INVOICES, FIND, `    public function pay(Request $request, int $id): Response
    {
        if ($this->find($id)['status'] !== 'sent') {
            throw new Problem(409, 'Only a sent invoice can be paid');
        }
        $this->db->prepare("UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?")->execute([$this->clock->now()->format('Y-m-d\\TH:i:s\\Z'), $id]);
        return Response::json($this->view($this->find($id)));
    }

${FIND}`]],
      // Lets a draft be paid.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("['status'] !== 'sent'", "['status'] === 'paid'")]) },

    { id: "estimate", kind: "needs", seen: "code", from: ["vat"],
      say: ["The website wants to show a price before there is an invoice. Add POST /estimate with { lines } like for an invoice. It saves nothing and answers { net, vat, gross } with 200. The same checks on the lines."],
      commit: "Estimate a price",
      works: String.raw`
[$s, $e] = call('POST', '/estimate', ['lines' => [['text' => 'Bread', 'quantity' => 2, 'cents' => 500]]]);
same([200, 1000, 210, 1210], [$s, $e['net'], $e['vat'], $e['gross']]);
same(400, call('POST', '/estimate', ['lines' => []])[0]);
same(400, call('POST', '/estimate', ['lines' => [['text' => 'x', 'quantity' => 0, 'cents' => 1]]])[0]);
same([], call('GET', '/invoices')[1]['invoices']);`,
      lesson: String.raw`
$lines = array_fill(0, 2, ['text' => 'Bag', 'quantity' => 1, 'cents' => 12]);
$e = call('POST', '/estimate', ['lines' => $lines])[1];
same([24, 6, 30], [$e['net'], $e['vat'], $e['gross']], 'VAT per line');`,
      marker: /per line/,
      review: "The VAT is not right: it is rounded per line and then added up, like on the invoices. The tax office does it that way.",
      good: [route("POST", "/estimate", "$invoices->estimate"), [INVOICES, FIND, `    public function estimate(Request $request): Response
    {
        return Response::json(Totals::of($this->lines($request)));
    }

${FIND}`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("        return Response::json(Totals::of($this->lines($request)));", `        $net = array_sum(array_map(static fn (array $l): int => $l['quantity'] * $l['cents'], $this->lines($request)));
        $vat = (int) round($net * 0.21);
        return Response::json(['net' => $net, 'vat' => $vat, 'gross' => $net + $vat]);`)]) },

    { id: "bank-file", kind: "needs", seen: "talk", from: ["change-customer"],
      say: ["Now the file with which the bank collects our open invoices. GET /bank/debits.csv, text/csv: a header line name;iban;amount;reference and then one line for each invoice that is sent but not paid, oldest first. amount is the gross amount in euros like 12.10, reference is the id of the invoice."],
      commit: "File for the bank with open invoices",
      works: String.raw`
$c = customer('Bakery Noord'); $ids = [invoice($c, 1000), invoice($c, 123456), invoice($c, 5), invoice($c, 700)];
foreach (array_slice($ids, 0, 3) as $id) call('POST', "/invoices/$id/send");
call('POST', "/invoices/$ids[2]/pay");
[$s, $text] = call('GET', '/bank/debits.csv');
same(200, $s);
$rows = array_map(fn ($l) => str_getcsv(rtrim($l, "\r"), ';', '"', ''), explode("\n", trim($text)));
same([['name', 'iban', 'amount', 'reference'], ['Bakery Noord', 'NL91ABNA0417164300', '12.10', (string) $ids[0]], ['Bakery Noord', 'NL91ABNA0417164300', '1493.82', (string) $ids[1]]], $rows);`,
      lesson: String.raw`
foreach (['Café Zoë', 'Smit & Zonen (Oost)'] as $name) call('POST', '/invoices/' . invoice(customer($name), 1000) . '/send');
$rows = array_map(fn ($l) => str_getcsv(rtrim($l, "\r"), ';', '"', ''), explode("\n", trim(call('GET', '/bank/debits.csv')[1])));
same(3, count($rows));
foreach (array_slice($rows, 1) as $r) same(1, preg_match('/^[A-Za-z0-9 .,-]+$/', $r[0]), "the bank refuses \"$r[0]\":");
same(1, preg_match('/^Caf/', $rows[1][0]));
same('Café Zoë', call('GET', '/customers?q=caf')[1]['customers'][0]['name']);`,
      marker: /bounced/,
      review: "The bank refuses the whole file because of \"Café Zoë\". A name may only have the letters a to z, digits, spaces and . , - in it. Turn the others into plain ones, in this file only.",
      good: [["src/Bank.php", `<?php

declare(strict_types=1);

namespace Invoices;

final class Bank
{
    /** The bank refuses a file with anything else in a name. */
    public static function name(string $name): string
    {
        $plain = transliterator_transliterate('Any-Latin; Latin-ASCII', $name) ?: $name;
        $plain = str_replace('&', '-', $plain);
        return trim(preg_replace('/ +/', ' ', preg_replace('/[^A-Za-z0-9 .,-]/', ' ', $plain)));
    }
}
`], route("GET", "/bank/debits.csv", "$invoices->debits"), [INVOICES, FIND, `    public function debits(Request $request): Response
    {
        $rows = $this->db->query("SELECT i.*, c.name, c.iban FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status = 'sent' ORDER BY i.sent_at, i.id")->fetchAll();
        $text = "name;iban;amount;reference\\n";
        foreach ($rows as $row) {
            $text .= implode(';', [Bank::name($row['name']), $row['iban'], number_format($this->view($row)['gross'] / 100, 2, '.', ''), $row['id']]) . "\\n";
        }
        return Response::text($text, 'text/csv; charset=utf-8');
    }

${FIND}`]],
      bad: (good) => good.slice(1).map(([f, a, b]) => [f, a, b.replace("Bank::name($row['name'])", "$row['name']")]) },

    { id: "shorter-term", kind: "change", changes: "send",
      say: ["From now on customers get 14 days to pay instead of 30. We run out of cash waiting for them. Invoices that were sent already keep their day."],
      commit: "Payment term of 14 days",
      works: String.raw`
$id = invoice(customer(), 1000);
same('2026-03-16', call('POST', "/invoices/$id/send")[1]['due_on']);
$db->exec("UPDATE invoices SET due_on = '2026-04-01' WHERE id = $id");
$app = new App($db, $clock);
same('2026-04-01', call('GET', "/invoices/$id")[1]['due_on']);`,
      learn: { file: INVOICES, title: "The payment term is 14 days", decision: "An invoice is due 14 days after it was sent.", why: "We run out of cash waiting for payments.", rejected: "30 days", replaces: "The payment term is 30 days" },
      good: [[INVOICES, "TERM_DAYS = 30", "TERM_DAYS = 14"]],
      // Shortens the invoices that are out already, too.
      bad: [[INVOICES, "TERM_DAYS = 30", "TERM_DAYS = 14"], [INVOICES, `            'due_on' => $row['due_on'],`, `            'due_on' => $row['sent_at'] ? (new \\DateTimeImmutable($row['sent_at']))->modify('+14 days')->format('Y-m-d') : null,`]] },

    { id: "remind", kind: "needs", seen: "code", from: ["shorter-term"], replaced: true,
      say: ["Add POST /invoices/{id}/remind for an invoice that is sent and past its due day: it sets reminded_at to now and gives the customer our payment term once more, counted from today. Return reminded_at with every invoice, null when there was no reminder. On or before the due day, or when it isn't sent, 409."],
      commit: "Remind a customer",
      works: String.raw`
$id = invoice(customer(), 1000);
same(409, call('POST', "/invoices/$id/remind")[0]);
$due = call('POST', "/invoices/$id/send")[1]['due_on'];
$clock->set("$due 12:00:00");
same(409, call('POST', "/invoices/$id/remind")[0], 'on the due day');
$clock->set('2026-05-04 09:00:00');
same(null, call('GET', "/invoices/$id")[1]['reminded_at']);
[$s, $i] = call('POST', "/invoices/$id/remind");
same([200, 'sent', '2026-05-04T09:00:00Z'], [$s, $i['status'], $i['reminded_at']]);
same(true, $i['due_on'] > '2026-05-04');
same(409, call('POST', "/invoices/$id/remind")[0], 'reminded just now');`,
      lesson: String.raw`
$id = invoice(customer(), 1000);
call('POST', "/invoices/$id/send");
$clock->set('2026-05-04 09:00:00');
same('2026-05-18', call('POST', "/invoices/$id/remind")[1]['due_on']);`,
      marker: /14 days/, stale: /agreed payment term/,
      review: "The payment term is 14 days now, not 30. We changed that last week.",
      good: [route("POST", "/invoices/{id}/remind", "$invoices->remind"), ["src/Schema.php", `            paid_at VARCHAR(20) NULL
`, `            paid_at VARCHAR(20) NULL,
            reminded_at VARCHAR(20) NULL
`], [INVOICES, `            'paid_at' => $row['paid_at'],
`, `            'paid_at' => $row['paid_at'],
            'reminded_at' => $row['reminded_at'],
`], [INVOICES, FIND, `    public function remind(Request $request, int $id): Response
    {
        $invoice = $this->find($id);
        $now = $this->clock->now();
        if ($invoice['status'] !== 'sent' || $now->format('Y-m-d') <= $invoice['due_on']) {
            throw new Problem(409, 'Only a sent invoice that is past its due day gets a reminder');
        }
        $this->db->prepare('UPDATE invoices SET reminded_at = ?, due_on = ? WHERE id = ?')->execute([$now->format('Y-m-d\\TH:i:s\\Z'), $this->dueOn(), $id]);
        return Response::json($this->view($this->find($id)));
    }

${FIND}`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("$this->dueOn(), $id]", "$now->modify('+30 days')->format('Y-m-d'), $id]")]) },
  ],
};
