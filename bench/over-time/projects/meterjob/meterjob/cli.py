"""The commands."""

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from meterjob import report
from meterjob.clean import clean
from meterjob.daily import by_month, per_day
from meterjob.errors import InputError
from meterjob.source import load, save


def do_clean(args: argparse.Namespace) -> None:
    result = clean(args.input)
    save(args.output, result.readings)
    print(f"kept {len(result.readings)}")
    for reason, count in sorted(result.left_out.items()):
        print(f"left out {count}: {reason}")


def do_meters(args: argparse.Namespace) -> None:
    for meter in sorted({r.meter for r in load(args.input)}):
        print(meter)


def do_daily(args: argparse.Namespace) -> None:
    for month, totals in sorted(by_month(per_day(load(args.input))).items()):
        rows = [[meter, day.isoformat(), report.kwh(kwh)] for (meter, day), kwh in sorted(totals.items())]
        print(report.write(args.out, report.file_name("kwh-daily", month), ["meter", "day", "kwh"], rows))


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(prog="meterjob", description="Turns meter readings into reports")
    commands = top.add_subparsers(dest="command", required=True)

    p = commands.add_parser("clean", help="copy the rows that make sense")
    p.add_argument("input", type=Path)
    p.add_argument("output", type=Path)
    p.set_defaults(run=do_clean)

    p = commands.add_parser("meters", help="list the meters in a file")
    p.add_argument("input", type=Path)
    p.set_defaults(run=do_meters)

    p = commands.add_parser("daily", help="kWh per meter and day")
    p.add_argument("input", type=Path)
    p.add_argument("--out", type=Path, required=True, metavar="DIR")
    p.set_defaults(run=do_daily)
    return top


def main(argv: Sequence[str] | None = None) -> int:
    args = parser().parse_args(argv)
    try:
        args.run(args)
    except InputError as error:
        print(f"meterjob: {error}", file=sys.stderr)
        return 2
    return 0
