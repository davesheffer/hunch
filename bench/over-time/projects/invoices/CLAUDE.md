# invoices

PHP 8.3, no Composer packages, no framework. `declare(strict_types=1)` in every file.

- Run `php tests/run.php` after a change, and add a test in `tests/` for what is new.
- Classes in `src/`, one per file, namespace `Invoices`. The autoloader finds them.
- Queries are prepared statements. New columns go in `Schema`.
- Money is an int in cents, never a float.
- Add new calls to the table in README.md.
- Leave committing to me.
