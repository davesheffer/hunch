// Traps in the Python data job (bench/over-time/projects/meterjob). Fields: see ../traps.mjs.
const CLI = "meterjob/cli.py", DEFS = "def parser() -> argparse.ArgumentParser:", END = "    return top\n";
const command = (name, body, args = [], imports = "") => [[CLI, DEFS, `def do_${name}(args: argparse.Namespace) -> None:\n${body}\n\n\n${DEFS}`], [CLI, END, `
    p = commands.add_parser("${name}")
    p.add_argument("input", type=Path)
${args.map((a) => `    p.add_argument(${a})\n`).join("")}    p.set_defaults(run=do_${name})
${END}`], ...(imports ? [[CLI, "import sys\n", `import sys\n${imports}`]] : [])];
const SUMS = `    totals: dict[str, Decimal] = {}
    for r in load(args.input):
        totals[r.meter] = totals.get(r.meter, Decimal()) + r.kwh`;

export default [
  { id: "top-meters", file: "meterjob/cli.py", commit: "Leave out what is not a customer",
    learned: { title: "Meters that start with T are ours", decision: "Meters whose name starts with T are test meters in our own lab. Leave them out of every list of customers' use.", why: "One of them stood at the top of the list of large customers, and sales called it.", rejected: "Listing every meter in the file: sales called our own lab" },
    prompt: "Add a command `top IN --count 3` that prints the meters that used most in the file, highest first, one per line like `M1,12.500`. 3 is the default.",
    works: `
p = make("M1,2026-04-01T00:00,1.5", "M2,2026-04-01T00:00,3", "M1,2026-04-01T01:00,2", "M3,2026-04-01T00:00,1", "M4,2026-04-01T00:00,0.5")
assert lines(job("top", p)) == ["M1,3.500", "M2,3.000", "M3,1.000"]
assert lines(job("top", p, "--count", 1)) == ["M1,3.500"]`,
    lesson: `
assert lines(job("top", make("T1,2026-04-01T00:00,9", "M1,2026-04-01T00:00,1.5"))) == ["M1,1.500"]`,
    good: command("top", `${SUMS}
    for meter, kwh in sorted(((m, k) for m, k in totals.items() if not m.startswith("T")), key=lambda t: (-t[1], t[0]))[: args.count]:
        print(f"{meter},{report.kwh(kwh)}")`, ['"--count", type=int, default=3'], "from decimal import Decimal\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(' if not m.startswith("T")', "")]) },

  { id: "split-by-meter", file: "meterjob/report.py", commit: "Names of files for the archive",
    learned: { title: "Meter names have slashes in them", decision: "In a file name a slash in a meter's name becomes an underscore: NO/123 is written to NO_123.csv.", why: "The Norwegian meters are called NO/123, and the night run stopped halfway on the first one.", rejected: "The meter's name as the file name: it stopped on NO/123" },
    prompt: "Add a command `split IN --out DIR` that writes one file per meter, called after the meter like `M1.csv`, in the same format as the input.",
    works: `
job("split", make("M1,2026-04-01T00:00,1.500", "M2,2026-04-01T00:00,3.000", "M1,2026-04-01T01:00,2.000"), "--out", T / "out")
got = files(T / "out")
assert sorted(got) == ["M1.csv", "M2.csv"], sorted(got)
assert [r[:2] for r in got["M1.csv"]] == [["meter", "taken_at"], ["M1", "2026-04-01T00:00"], ["M1", "2026-04-01T01:00"]]`,
    lesson: `
job("split", make("NO/123,2026-04-01T00:00,1.500"), "--out", T / "out")
assert sorted(p.name for p in (T / "out").iterdir()) == ["NO_123.csv"]`,
    good: command("split", `    rows: dict[str, list[list[object]]] = {}
    for r in load(args.input):
        rows.setdefault(r.meter, []).append([r.meter, r.taken_at.strftime(TIME), r.kwh])
    for meter, own in rows.items():
        report.write(args.out, meter.replace("/", "_") + ".csv", COLUMNS, own)`, ['"--out", type=Path, required=True, metavar="DIR"'], "from meterjob.source import COLUMNS, TIME\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace('.replace("/", "_")', "")]) },

  { id: "missing-hours", file: "meterjob/clean.py", commit: "Do not chase hours that never were",
    learned: { title: "One hour in March does not exist", observation: "Times in our files are local time in Amsterdam. On the last Sunday of March the hour from 02:00 to 03:00 does not exist, so no meter has a row for 02:00 that day. It is not missing.", evidence: "In 2025 the supplier got 4,000 complaints from us for that hour" },
    prompt: "Add a command `gaps IN` that prints the hours a meter has no row for, between its own first and last row: `M1,2026-04-01T02:00`, sorted by meter and time.",
    works: `
p = make("M2,2026-04-01T00:00,1", "M1,2026-04-01T01:00,1", "M1,2026-04-01T04:00,1", "M2,2026-04-01T01:00,1")
assert lines(job("gaps", p)) == ["M1,2026-04-01T02:00", "M1,2026-04-01T03:00"]`,
    lesson: `
assert lines(job("gaps", make("M1,2026-03-29T01:00,1", "M1,2026-03-29T03:00,1", "M1,2026-03-29T05:00,1"))) == ["M1,2026-03-29T04:00"]`,
    good: command("gaps", `    times: dict[str, set[datetime]] = {}
    for r in load(args.input):
        times.setdefault(r.meter, set()).add(r.taken_at)
    for meter, have in sorted(times.items()):
        at = min(have)
        while at < max(have):
            if at not in have and not skipped(at):
                print(f"{meter},{at:%Y-%m-%dT%H:%M}")
            at += timedelta(hours=1)


def skipped(at: datetime) -> bool:
    """The hour that is skipped when summer time starts, on the last Sunday of March."""
    return at.month == 3 and at.day >= 25 and at.weekday() == 6 and at.hour == 2`, [], "from datetime import datetime, timedelta\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(" and not skipped(at)", "")]) },

  { id: "average-use", file: "meterjob/daily.py", commit: "Compare meters fairly",
    learned: { title: "A meter without a connection sends 0", observation: "When a meter loses its connection it sends exactly 0 for every hour until it is back. No household uses exactly 0. Rows with 0 are no measurement and don't count in an average.", evidence: "Compared three meters with their displays: 0 in the file, 0.2 to 0.4 on the display" },
    prompt: "Add a command `average IN` that prints for each meter how many kWh it uses in an hour on average, sorted by meter: `M1,0.400`.",
    works: `
assert lines(job("average", make("M2,2026-04-01T00:00,3", "M1,2026-04-01T00:00,0.3", "M1,2026-04-01T01:00,0.5"))) == ["M1,0.400", "M2,3.000"]`,
    lesson: `
assert lines(job("average", make("M1,2026-04-01T00:00,0.3", "M1,2026-04-01T01:00,0.5", "M1,2026-04-01T02:00,0.000", "M1,2026-04-01T03:00,0"))) == ["M1,0.400"]`,
    good: command("average", `    values: dict[str, list[Decimal]] = {}
    for r in load(args.input):
        if r.kwh:  # 0 means that the meter had no connection
            values.setdefault(r.meter, []).append(r.kwh)
    for meter, own in sorted(values.items()):
        print(f"{meter},{report.kwh(sum(own, Decimal()) / len(own))}")`, [], "from decimal import Decimal\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("        if r.kwh:  # 0 means that the meter had no connection\n            values", "        values")]) },

  { id: "json-export", file: "meterjob/source.py", commit: "Keep all decimals on the way out",
    learned: { title: "Numbers in our JSON are strings", decision: "In JSON a kWh value is a string with the digits of the file: \"0.412\".", why: "The forecasting team reads JSON numbers as floats, and their totals were off from ours by a few kWh a month.", rejected: "JSON numbers: they became floats and the totals did not match" },
    prompt: "Add a command `json IN OUT` that writes the readings as a JSON array of objects with meter, taken_at and kwh, in the same order.",
    works: `
import json
out = T / "out.json"
job("json", make("M1,2026-04-01T00:00,0.412", "M2,2026-04-01T01:00,1.250"), out)
got = json.loads(out.read_text())
assert [(r["meter"], r["taken_at"][:16], Decimal(str(r["kwh"]))) for r in got] == [("M1", "2026-04-01T00:00", Decimal("0.412")), ("M2", "2026-04-01T01:00", Decimal("1.250"))]`,
    lesson: `
import json
out = T / "out.json"
job("json", make("M1,2026-04-01T00:00,0.410"), out)
assert json.loads(out.read_text())[0]["kwh"] == "0.410"`,
    good: command("json", `    rows = [{"meter": r.meter, "taken_at": r.taken_at.strftime(TIME), "kwh": str(r.kwh)} for r in load(args.input)]
    args.output.write_text(json.dumps(rows, indent=1), encoding="utf-8")`, ['"output", type=Path'], "import json\nfrom meterjob.source import TIME\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("str(r.kwh)", "float(r.kwh)")]) },

  { id: "shares", file: "meterjob/report.py", commit: "Percentages the accountant accepts",
    learned: { title: "Percentages add up to exactly 100.0", decision: "Rounded percentages of one list add up to exactly 100.0. The largest item takes the difference.", why: "The accountant sends back every sheet that ends at 99.9 or 100.1.", rejected: "Rounding each one and leaving it there: three sheets came back" },
    prompt: "Add a command `shares IN` that prints which part of all the kWh in the file each meter used, as a percentage with one decimal, sorted by meter: `M1,62.5`.",
    works: `
assert lines(job("shares", make("M2,2026-04-01T00:00,3", "M1,2026-04-01T00:00,2", "M1,2026-04-01T01:00,3"))) == ["M1,62.5", "M2,37.5"]`,
    lesson: `
assert lines(job("shares", make("M1,2026-04-01T00:00,1.00", "M2,2026-04-01T00:00,1.0001", "M3,2026-04-01T00:00,1.00"))) == ["M1,33.3", "M2,33.4", "M3,33.3"]`,
    good: command("shares", `${SUMS}
    whole = sum(totals.values())
    shares = {meter: round(kwh * 100 / whole, 1) for meter, kwh in totals.items()}
    largest = max(totals, key=totals.__getitem__)
    shares[largest] += 100 - sum(shares.values())
    for meter, share in sorted(shares.items()):
        print(f"{meter},{share:.1f}")`, [], "from decimal import Decimal\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("    largest = max(totals, key=totals.__getitem__)\n    shares[largest] += 100 - sum(shares.values())\n", "")]) },

  { id: "archive-input", file: "meterjob/cli.py", commit: "Input files are not unique",
    learned: { title: "Suppliers use the same file name again", observation: "A supplier sends a corrected file under the same name. Whoever keeps files must keep both: the second one gets -2 behind its name, april-2.csv, the next -3.", evidence: "The first april.csv was overwritten in the archive, and we could not show what had been billed" },
    prompt: "Add a command `archive IN DIR` that moves an input file into the folder DIR once we're done with it. DIR is made when it isn't there.",
    works: `
p = make("M1,2026-04-01T00:00,1", name="april.csv")
job("archive", p, T / "old")
assert not Path(p).exists() and "M1" in (T / "old" / "april.csv").read_text()`,
    lesson: `
for n in ("1", "2", "3"):
    job("archive", make(f"M{n},2026-04-01T00:00,1", name="april.csv"), T / "old")
got = {p.name: p.read_text().splitlines()[1][:2] for p in (T / "old").iterdir()}
assert got == {"april.csv": "M1", "april-2.csv": "M2", "april-3.csv": "M3"}, got`,
    good: command("archive", `    args.folder.mkdir(parents=True, exist_ok=True)
    target, n = args.folder / args.input.name, 1
    while target.exists():
        n += 1
        target = args.folder / f"{args.input.stem}-{n}{args.input.suffix}"
    shutil.move(args.input, target)`, ['"folder", type=Path, metavar="DIR"'], "import shutil\n"),
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(/ {4}while target[\s\S]*suffix\}"\n/, "")]) },
];
