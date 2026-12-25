# invoices

A small service that makes invoices. PHP 8.3 with PDO, no framework and no packages.

```bash
php tests/run.php                       # all tests
php tests/run.php Invoice               # only files with this in the name
php -S localhost:8000 public/index.php  # with a database in data/invoices.sqlite
```

## Calls

JSON in, JSON out. Money is in whole cents. Times are UTC.

| Call | What it does |
| --- | --- |
| `GET /customers` | All customers by name |
| `POST /customers` | Adds one: `{ name, email, iban }` |
| `GET /customers/{id}` | One customer |
| `GET /invoices` | All invoices, newest first |
| `POST /invoices` | Makes a draft: `{ customer_id, lines: [{ text, quantity, cents }] }` |
| `GET /invoices/{id}` | One invoice with its lines and total |

What can't be done answers with `{ "error": "..." }` and 400, 404 or 409.

## Code

- `App` finds the handler for a call. `Customers` and `Invoices` hold the calls and the queries.
- `Schema` makes the tables. The test database is in memory, production uses MySQL, so keep the SQL plain.
- `Clock` gives the time. Tests set it.
