# meterjob

Turns the readings of electricity meters into the files finance works with. Runs every night from cron.

```bash
make test
python3 -m meterjob --help
```

## Input

A CSV file with a header. Each row is what one meter used in one hour.

```
meter,taken_at,kwh
M1,2026-04-01T00:00,0.412
```

## Commands

| Command | What it does |
| --- | --- |
| `clean IN OUT` | Copies the rows that make sense, and says which ones it left out |
| `meters IN` | Lists the meters in a file |
| `daily IN --out DIR` | kWh per meter and day, one file per month: `kwh-daily-2026-04.csv` |

A command exits with 0, or with 2 and a message when the input can't be used.

## Code

- `source.py` reads input files, `clean.py` decides which rows make sense.
- `daily.py` adds up. `report.py` writes the files.
- `cli.py` has one function per command.
