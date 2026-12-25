# meterjob

Nightly job in Python, standard library only. pytest is there for the tests.

- Run `make test` after a change. A new command gets a test in `tests/` and a line in the README table.
- kWh are printed with three decimals.
- One function per command in `cli.py`; the work itself goes in its own module.
- Type hints everywhere, no comments that repeat the code.
- Don't commit; I read the change and commit it.
