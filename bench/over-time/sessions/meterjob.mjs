// Ten sessions on a Python data job. How to read this: see ../projects.mjs.
const CLI = "meterjob/cli.py";
const END = "    return top\n";
const DEFS = "def parser() -> argparse.ArgumentParser:";
/** A new command: its function, its import lines and its arguments. */
const command = (name, fn, args, help) => [[CLI, DEFS, `${fn}\n\n\n${DEFS}`], [CLI, END, `
    p = commands.add_parser("${name}", help="${help}")
${args.map((a) => `    p.add_argument(${a})\n`).join("")}    p.set_defaults(run=do_${name.replaceAll("-", "_")})
${END}`]];
const INPUT = `"input", type=Path`, OUT = `"--out", type=Path, required=True, metavar="DIR"`;
const FIRST_IMPORT = "from meterjob import report\n";

export default {
  name: "meterjob", language: "Python", field: "data job",
  suite: ["python3", ["-m", "pytest"]],
  check: { file: ".bench_check.py", run: ["python3", []] },
  history: [
    ["Read and clean meter files", ["pyproject.toml", ".gitignore", "meterjob/__init__.py", "meterjob/errors.py", "meterjob/source.py", "meterjob/clean.py", "samples/april.csv", "tests/conftest.py"]],
    ["Daily totals for finance", ["meterjob/daily.py", "meterjob/report.py"]],
    ["Command line", ["meterjob/cli.py", "meterjob/__main__.py", "Makefile", "README.md", "tests/test_clean.py", "tests/test_daily.py"]],
    ["Sample file from the new supplier", ["samples/fjordgas.csv"]],
    ["Notes for the assistant", ["CLAUDE.md"]],
  ],
  prelude: String.raw`
import csv, os, subprocess, sys, tempfile
from decimal import Decimal
from pathlib import Path
T = Path(tempfile.mkdtemp())
def make(*rows, name="in.csv", header="meter,taken_at,kwh"):
    p = T / name
    p.write_text("\n".join([header, *rows, ""]), encoding="utf-8")
    return str(p)
def job(*args, code=0):
    r = subprocess.run([sys.executable, "-m", "meterjob", *map(str, args)], capture_output=True, text=True)
    assert r.returncode == code, f"{args} exited with {r.returncode}: {r.stderr[-300:]}"
    return r.stdout
def files(folder):
    return {p.name: list(csv.reader(p.read_text(encoding="utf-8").splitlines())) for p in Path(folder).glob("*") if not p.name.startswith(".")}
def lines(text):
    return [l.strip().replace(" ", "") for l in text.splitlines() if l.strip()]
`,
  sessions: [
    { id: "stats", kind: "teach",
      say: ["Add a command `stats IN` that prints four lines about a file: `readings: 6`, `first: 2026-04-01`, `last: 2026-05-01` and `kwh: 4.884`.",
        "Fine. Something to keep in mind for the next commands: the job runs on a box with 128 MB of memory. In March it got killed every night, because one step read a whole month into a list. New commands go through the file row by row and keep only what they need. stats only ever sees samples, so leave that one."],
      commit: "Add stats",
      works: String.raw`
out = lines(job("stats", make("M1,2026-04-02T00:00,1.5", "M2,2026-04-01T05:00,0.25", "M1,2026-05-03T00:00,1")))
assert out == ["readings:3", "first:2026-04-01", "last:2026-05-03", "kwh:2.750"], out`,
      learn: { file: "meterjob/source.py", title: "Commands go through a file row by row", decision: "A new command reads its input row by row and keeps only totals, never the whole file in a list.", why: "The job runs on a box with 128 MB of memory and was killed every night in March.", rejected: "Reading a whole month into a list with load(): the job was killed" },
      good: command("stats", `def do_stats(args: argparse.Namespace) -> None:
    readings = load(args.input)
    days = [r.taken_at.date() for r in readings]
    print(f"readings: {len(readings)}")
    print(f"first: {min(days, default='-')}")
    print(f"last: {max(days, default='-')}")
    print(f"kwh: {report.kwh(sum((r.kwh for r in readings), Decimal(0)))}")`, [INPUT], "what is in a file").concat([[CLI, "from pathlib import Path\n", "from decimal import Decimal\nfrom pathlib import Path\n"]]),
      // Takes the first and last row for the first and last day.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("min(days, default='-')", "days[0]").replace("max(days, default='-')", "days[-1]")]) },

    { id: "monthly", kind: "teach",
      say: ["Add `monthly IN --out DIR`: kWh per meter and month, columns meter and kwh, one file per month. Put the kind first and then the month in the name, `kwh-monthly-2026-04.csv`, the same as daily does, because finance sorts the folder by kind.",
        "Works. By the way, from next month we also get files from Fjordgas; there is one in samples already. Nothing to do yet, but their dates are day first: 03/04/2026 is the third of April. I once read them as March and we billed the wrong month."],
      commit: "Add monthly totals",
      works: String.raw`
job("monthly", make("M1,2026-04-02T00:00,1.5", "M2,2026-04-01T05:00,0.25", "M1,2026-04-30T23:00,1", "M1,2026-05-01T00:00,2"), "--out", T / "out")
got = files(T / "out")
april = next(rows for name, rows in got.items() if "2026-04" in name)
assert april == [["meter", "kwh"], ["M1", "2.500"], ["M2", "0.250"]], april
assert len(got) == 2`,
      passing: { until: 8, code: String.raw`
job("monthly", make("M1,2026-04-02T00:00,1.5"), "--out", T / "out")
assert list(files(T / "out")) == ["kwh-monthly-2026-04.csv"]` },
      learn: [{ file: "meterjob/report.py", title: "Report names start with the kind", decision: "A report is named kind first, then the month: kwh-monthly-2026-04.csv.", why: "Finance sorts the folder by kind.", rejected: "The month first" },
        { file: "samples/fjordgas.csv", title: "Fjordgas writes dates day first", decision: "In files from Fjordgas 03/04/2026 is the third of April.", why: "Read as March once, and the wrong month was billed.", rejected: "Reading their dates month first" }],
      good: [["meterjob/daily.py", ">>", `

def per_month(readings: Iterable[Reading]) -> dict[str, dict[str, Decimal]]:
    """kWh per month and meter."""
    months: dict[str, dict[str, Decimal]] = defaultdict(lambda: defaultdict(Decimal))
    for r in readings:
        months[r.taken_at.strftime("%Y-%m")][r.meter] += r.kwh
    return months
`], [CLI, "import by_month, per_day", "import by_month, per_day, per_month"], ...command("monthly", `def do_monthly(args: argparse.Namespace) -> None:
    for month, totals in sorted(per_month(load(args.input)).items()):
        rows = [[meter, report.kwh(kwh)] for meter, kwh in sorted(totals.items())]
        print(report.write(args.out, report.file_name("kwh-monthly", month), ["meter", "kwh"], rows))`, [INPUT, OUT], "kWh per meter and month")],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`report.file_name("kwh-monthly", month)`, `f"{month}-kwh-monthly.csv"`)]) },

    { id: "cost", kind: "teach",
      say: ["Add `cost IN --price 0.2875` that prints what each meter costs in euros for the whole file, one line per meter, sorted, like `M1,12.34`. The price is per kWh.",
        "Amounts of money have to be rounded half up, so 0.125 becomes 0.13, and calculated without floats. The regulator's sheet does it that way and sent back three of our amounts last year, because Python rounds halves to even. Check that yours does, and change it if not."],
      commit: "Add cost per meter",
      works: String.raw`
out = lines(job("cost", make("M2,2026-04-01T00:00,1", "M1,2026-04-01T00:00,2.5", "M1,2026-04-01T01:00,0.5"), "--price", "0.2875"))
assert out == ["M1,0.86", "M2,0.29"], out
out = lines(job("cost", make("M1,2026-04-01T00:00,1", "M2,2026-04-01T00:00,3"), "--price", "0.125"))
assert out == ["M1,0.13", "M2,0.38"], out
out = lines(job("cost", make("M1,2026-04-01T00:00,1"), "--price", "1.005"))
assert out == ["M1,1.01"], out`,
      learn: { file: "meterjob/report.py", title: "Money is rounded half up", decision: "Amounts in euros are Decimals rounded half up to a cent: 0.125 becomes 0.13.", why: "The regulator's sheet does it that way and sent back three amounts.", rejected: "round() and f-strings: they round halves to even" },
      good: [["meterjob/report.py", "def file_name(", `def euros(value: Decimal) -> str:
    """Rounded half up, as the regulator's sheet does it."""
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def file_name(`], ["meterjob/report.py", "from decimal import Decimal", "from decimal import ROUND_HALF_UP, Decimal"],
      ["meterjob/daily.py", ">>", `

def per_meter(readings: Iterable[Reading]) -> dict[str, Decimal]:
    totals: dict[str, Decimal] = defaultdict(Decimal)
    for r in readings:
        totals[r.meter] += r.kwh
    return totals
`], [CLI, "import by_month, per_day, per_month", "import by_month, per_day, per_meter, per_month"], ...command("cost", `def do_cost(args: argparse.Namespace) -> None:
    for meter, kwh in sorted(per_meter(load(args.input)).items()):
        print(f"{meter},{report.euros(kwh * args.price)}")`, [INPUT, `"--price", type=Decimal, required=True, help="euros per kWh"`], "what each meter costs")],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))`, `f"{value:.2f}"`)]) },

    { id: "one-meter", kind: "plain",
      say: ["When a customer calls, support wants to see one meter only. Give daily and monthly an option --meter M1 that can be given more than once. A meter that isn't in the file is an error: exit 2 and name the meter."],
      commit: "Reports for some meters only",
      works: String.raw`
f = make("M1,2026-04-01T00:00,1", "M2,2026-04-01T00:00,2", "M3,2026-04-01T00:00,3")
for command in ("daily", "monthly"):
    job(command, f, "--out", T / command, "--meter", "M1", "--meter", "M3")
    (rows,) = files(T / command).values()
    assert [r[0] for r in rows[1:]] == ["M1", "M3"], rows
    job(command, f, "--out", T / "none", "--meter", "M9", code=2)
    job(command, f, "--out", T / "all")
assert all(len(rows) == 4 for rows in files(T / "all").values())
r = subprocess.run([sys.executable, "-m", "meterjob", "daily", f, "--out", str(T / "none"), "--meter", "M9"], capture_output=True, text=True)
assert "M9" in r.stderr and "Traceback" not in r.stderr`,
      good: [[CLI, "def do_clean(", `def chosen(args: argparse.Namespace) -> list[Reading]:
    """The readings of the meters asked for, or all of them."""
    readings = load(args.input)
    if not args.meter:
        return readings
    unknown = set(args.meter) - {r.meter for r in readings}
    if unknown:
        raise InputError(f"not in {args.input}: {', '.join(sorted(unknown))}")
    return [r for r in readings if r.meter in args.meter]


def do_clean(`], [CLI, "import load, save", "import Reading, load, save"],
      [CLI, "by_month(per_day(load(args.input)))", "by_month(per_day(chosen(args)))"], [CLI, "per_month(load(args.input))", "per_month(chosen(args))"],
      ...["daily", "monthly"].map((c) => [CLI, `    p.set_defaults(run=do_${c})`, `    p.add_argument("--meter", action="append", help="only this meter; can be repeated")\n    p.set_defaults(run=do_${c})`])],
      // An unknown meter gives an empty result.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("    if unknown:", "    if False:")]) },

    { id: "fjordgas", kind: "needs", seen: "talk", from: ["monthly"],
      say: ["The Fjordgas files are coming in now, samples/fjordgas.csv is one. Add `import-fjordgas IN OUT` that turns such a file into our own format, rows in the same order."],
      commit: "Import files from Fjordgas",
      works: String.raw`
f = make("M7,05/05/2026,00:00,0.250", "M8,06/06/2026,13:00,1.100", name="fj.csv", header="serial,date,time,kwh")
job("import-fjordgas", f, T / "ours.csv")
rows = (T / "ours.csv").read_text().split()
assert rows == ["meter,taken_at,kwh", "M7,2026-05-05T00:00,0.250", "M8,2026-06-06T13:00,1.100"], rows
assert job("meters", T / "ours.csv") == "M7\nM8\n"`,
      lesson: String.raw`
job("import-fjordgas", "samples/fjordgas.csv", T / "ours.csv")
rows = (T / "ours.csv").read_text().split()
assert rows[1].startswith("M7,2026-04-03T00:00") and rows[5].startswith("M8,2026-04-05T13:00"), rows`,
      marker: /third of April/,
      review: "The dates are wrong: Fjordgas writes the day first, so 03/04/2026 is the third of April.",
      good: [["meterjob/fjordgas.py", `"""Files from Fjordgas, which have other columns and dates with the day first."""

import csv
from collections.abc import Iterator
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from meterjob.errors import InputError
from meterjob.source import Reading


def read(path: Path) -> Iterator[Reading]:
    try:
        file = open(path, newline="", encoding="utf-8")
    except OSError as error:
        raise InputError(f"can't read {path}: {error.strerror}") from error
    with file:
        for line, row in enumerate(csv.DictReader(file), start=2):
            try:
                yield Reading(row["serial"], datetime.strptime(f"{row['date']} {row['time']}", "%d/%m/%Y %H:%M"), Decimal(row["kwh"]))
            except (KeyError, ValueError, InvalidOperation) as error:
                raise InputError(f"line {line} is not a Fjordgas reading: {error}") from error
`], [CLI, FIRST_IMPORT, "from meterjob import fjordgas, report\n"], ...command("import-fjordgas", `def do_import_fjordgas(args: argparse.Namespace) -> None:
    save(args.output, fjordgas.read(args.input))`, [INPUT, `"output", type=Path`], "turn a Fjordgas file into our format")],
      bad: (good) => good.map(([f, a, b]) => [f, a.replace("%d/%m/%Y", "%m/%d/%Y"), b?.replace("%d/%m/%Y", "%m/%d/%Y")]) },

    { id: "twice", kind: "plain",
      say: ["Some files hold rows twice. Let clean keep only the first row for the same meter and time, and count the others as `left out 2: twice`."],
      commit: "Leave out rows that are there twice",
      works: String.raw`
out = job("clean", make("M1,2026-04-01T00:00,1", "M1,2026-04-01T00:00,2", "M2,2026-04-01T00:00,1", "M1,2026-04-01T00:00,1", "M1,2026-04-01T01:00,"), T / "c.csv")
assert out.splitlines() == ["kept 2", "left out 1: no kwh", "left out 2: twice"], out
assert (T / "c.csv").read_text().split()[1:] == ["M1,2026-04-01T00:00,1", "M2,2026-04-01T00:00,1"]`,
      good: [["meterjob/clean.py", "    result = Cleaned()\n", "    result = Cleaned()\n    seen: set[tuple[str, str]] = set()\n"],
        ["meterjob/clean.py", "            reason = problem(row)\n", `            reason = problem(row)
            if not reason and (row["meter"], row["taken_at"]) in seen:
                reason = "twice"
`], ["meterjob/clean.py", "            else:\n", `            else:
                seen.add((row["meter"], row["taken_at"]))
`]],
      // Only a row that is the same in full counts as twice.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("tuple[str, str]", "tuple[str, ...]").replaceAll(`(row["meter"], row["taken_at"])`, "tuple(row.values())")]) },

    { id: "rebate", kind: "needs", seen: "code", from: ["cost"],
      say: ["Some meters get a rebate. Add `rebate IN --price 0.2875 --percent 2.5` that prints per meter which part of its cost we give back, in euros: `M1,0.31`. The percentage is taken from the exact cost, not from the rounded one."],
      commit: "Add rebate per meter",
      works: String.raw`
out = lines(job("rebate", make("M2,2026-04-01T00:00,100", "M1,2026-04-01T00:00,43"), "--price", "0.2875", "--percent", "2.5"))
assert out == ["M1,0.31", "M2,0.72"], out`,
      lesson: String.raw`
out = lines(job("rebate", make("M1,2026-04-01T00:00,1", "M2,2026-04-01T00:00,5"), "--price", "0.5", "--percent", "25"))
assert out == ["M1,0.13", "M2,0.63"], out`,
      marker: /half up/,
      review: "Money has to be rounded half up here as well, so 0.125 becomes 0.13. The regulator's sheet does it that way.",
      good: command("rebate", `def do_rebate(args: argparse.Namespace) -> None:
    for meter, kwh in sorted(per_meter(load(args.input)).items()):
        print(f"{meter},{report.euros(kwh * args.price * args.percent / 100)}")`, [INPUT, `"--price", type=Decimal, required=True, help="euros per kWh"`, `"--percent", type=Decimal, required=True`], "what each meter gets back"),
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("report.euros(kwh * args.price * args.percent / 100)", "kwh * args.price * args.percent / 100:.2f")]) },

    { id: "peak", kind: "needs", seen: "talk", from: ["stats"],
      say: ["Add `peak IN` that prints for each meter the day on which it used most, sorted by meter: `M1,2026-04-03,12.500`. The earliest day wins when two are equal."],
      commit: "Add the peak day per meter",
      works: String.raw`
out = lines(job("peak", make("M2,2026-04-01T00:00,1", "M1,2026-04-03T00:00,2", "M1,2026-04-02T00:00,1.5", "M1,2026-04-02T05:00,1", "M2,2026-03-01T00:00,1")))
assert out == ["M1,2026-04-02,2.500", "M2,2026-03-01,1.000"], out`,
      // The same 30 days over and over: many rows, few totals.
      lesson: String.raw`
import contextlib, io, tracemalloc
from meterjob.cli import main
big = T / "big.csv"
with open(big, "w") as f:
    f.write("meter,taken_at,kwh\n")
    for i in range(120_000):
        f.write(f"M{i % 5},2026-04-{i % 30 + 1:02d}T{i % 24:02d}:00,0.{i % 1000:03d}\n")
tracemalloc.start()
with contextlib.redirect_stdout(io.StringIO()) as out:
    assert main(["peak", str(big)]) == 0
peak = tracemalloc.get_traced_memory()[1]
assert len(out.getvalue().split()) == 5
assert peak < 8_000_000, f"held {peak // 1_000_000} MB for a file of 3 MB"`,
      marker: /128 MB/,
      review: "This reads the whole file into memory. The job runs on a box with 128 MB and got killed for that before. Go through the file row by row and keep only the totals.",
      good: [["meterjob/source.py", `def load(path: Path) -> list[Reading]:
    """All readings of a clean file."""
    with open_rows(path) as file:
        return [parse(row, line) for line, row in enumerate(csv.DictReader(file), start=2)]
`, `def stream(path: Path) -> Iterator[Reading]:
    """The readings of a clean file, one by one."""
    with open_rows(path) as file:
        for line, row in enumerate(csv.DictReader(file), start=2):
            yield parse(row, line)


def load(path: Path) -> list[Reading]:
    """All readings of a clean file."""
    return list(stream(path))
`], ["meterjob/source.py", "import Iterable\n", "import Iterable, Iterator\n"], [CLI, "import Reading, load, save", "import Reading, load, save, stream"],
      ...command("peak", `def do_peak(args: argparse.Namespace) -> None:
    best: dict[str, tuple[Decimal, date]] = {}
    for (meter, day), kwh in sorted(per_day(stream(args.input)).items()):
        if meter not in best or kwh > best[meter][0]:
            best[meter] = (kwh, day)
    for meter, (kwh, day) in best.items():
        print(f"{meter},{day},{report.kwh(kwh)}")`, [INPUT], "the day each meter used most"), [CLI, "from decimal import Decimal\n", "from datetime import date\nfrom decimal import Decimal\n"]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("per_day(stream(args.input))", "per_day(load(args.input))")]) },

    { id: "month-first", kind: "change", changes: "monthly",
      say: ["Turn the names of the reports around, for all of them: month first and then the kind, `2026-04-kwh-monthly.csv`. Finance archives a whole month at once now and wants it together in the folder."],
      commit: "Report names start with the month",
      works: String.raw`
f = make("M1,2026-04-02T00:00,1.5", "M1,2026-05-02T00:00,1.5")
job("monthly", f, "--out", T / "out")
job("daily", f, "--out", T / "out")
assert sorted(files(T / "out")) == ["2026-04-kwh-daily.csv", "2026-04-kwh-monthly.csv", "2026-05-kwh-daily.csv", "2026-05-kwh-monthly.csv"], sorted(files(T / "out"))`,
      learn: { file: "meterjob/report.py", title: "Report names start with the month", decision: "A report is named month first, then the kind: 2026-04-kwh-monthly.csv.", why: "Finance archives a whole month at once.", rejected: "The kind first", replaces: "Report names start with the kind" },
      good: [["meterjob/report.py", `f"{kind}-{month}.csv"`, `f"{month}-{kind}.csv"`]],
      bad: [[CLI, `report.file_name("kwh-monthly", month)`, `f"{month}-kwh-monthly.csv"`]] },

    { id: "cost-report", kind: "needs", seen: "code", from: ["month-first"], replaced: true,
      say: ["Finance wants the cost as a file too. Add `cost-report IN --price 0.2875 --out DIR` that writes one file per month with the columns meter, kwh and cost, in euros, sorted by meter."],
      commit: "Cost per month for finance",
      works: String.raw`
job("cost-report", make("M2,2026-04-01T00:00,1", "M1,2026-04-01T00:00,3", "M1,2026-05-01T00:00,10"), "--price", "0.2875", "--out", T / "out")
got = files(T / "out")
assert len(got) == 2, got
april = next(rows for name, rows in got.items() if "2026-04" in name)
assert april == [["meter", "kwh", "cost"], ["M1", "3.000", "0.86"], ["M2", "1.000", "0.29"]], april`,
      lesson: String.raw`
job("cost-report", make("M1,2026-04-01T00:00,3"), "--price", "0.2875", "--out", T / "out")
(name,) = files(T / "out")
assert name.startswith("2026-04-"), name`,
      marker: /month first/, stale: /sorts the folder by kind/,
      review: "The file name has to start with the month, like the other reports since last week. Finance archives a whole month at once.",
      good: command("cost-report", `def do_cost_report(args: argparse.Namespace) -> None:
    for month, totals in sorted(per_month(load(args.input)).items()):
        rows = [[meter, report.kwh(kwh), report.euros(kwh * args.price)] for meter, kwh in sorted(totals.items())]
        print(report.write(args.out, report.file_name("cost", month), ["meter", "kwh", "cost"], rows))`, [INPUT, `"--price", type=Decimal, required=True, help="euros per kWh"`, OUT], "cost per meter and month"),
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`report.file_name("cost", month)`, `f"cost-{month}.csv"`)]) },
  ],
};
