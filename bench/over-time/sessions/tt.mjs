// Ten sessions on a Go command-line tool. How to read this: see ../projects.mjs.
const CLI = "internal/cli/cli.go", FORMAT = "internal/cli/format.go", FILE = "internal/track/file.go";
/** Adds a command to the table and to the help. */
const register = (name, usage, fn) => {
  const ops = [[CLI, `var order = []string{`, `func init() {\n\tcommands["${name}"] = command{"${usage}", ${fn}}\n\torder = append(order, "${name}")\n}\n\nvar order = []string{`]];
  return ops;
};
const file = (name, imports, code) => [`internal/cli/${name}.go`, `package cli\n\nimport (\n${imports.map((i) => (i ? `\t"${i}"\n` : "\n")).join("")})\n\n${code}`];

export default {
  name: "tt", language: "Go", field: "command-line tool",
  suite: ["go", ["test", "./..."]],
  check: { file: ".bench_check.py", run: ["python3", []] },
  history: [
    ["Keep entries as events in a file", ["go.mod", ".gitignore", "internal/track/event.go", "internal/track/file.go", "internal/track/file_test.go"]],
    ["start, stop, status and list", ["main.go", "internal/cli/cli.go", "internal/cli/format.go", "internal/cli/cli_test.go", "Makefile"]],
    ["Describe the file and the exit codes", ["README.md"]],
    ["Notes for the assistant", ["CLAUDE.md"]],
  ],
  prelude: String.raw`
import json, os, re, subprocess, tempfile
from pathlib import Path
T = Path(tempfile.mkdtemp())
r = subprocess.run(["go", "build", "-o", str(T / "tt"), "."], capture_output=True, text=True)
assert r.returncode == 0, "it does not build: " + r.stderr[-400:]
LOG = T / "log.jsonl"
def tt(*args, now="2026-04-08T18:00:00Z", code=0, tz="UTC"):
    r = subprocess.run([str(T / "tt"), *map(str, args)], capture_output=True, text=True, env={**os.environ, "TT_FILE": str(LOG), "TT_NOW": now, "TZ": tz})
    assert code is None or r.returncode == code, f"tt {args} exited with {r.returncode}: {r.stdout}{r.stderr}"
    return r.stdout.strip()
def track(project, note, start, end=None):
    tt("start", project, note, now=start)
    if end: tt("stop", now=end)
def hours(text):
    """The first length of time in a text, however it is written, in hours."""
    if m := re.search(r"(\d+)h\s*(\d+)?m?", text): return int(m[1]) + int(m[2] or 0) / 60
    if m := re.search(r"(?<![\d:-])(\d+):(\d\d)(?![\d:])", text): return int(m[1]) + int(m[2]) / 60
    if m := re.search(r"(?<![\d.-])(\d+\.\d+)", text): return float(m[1])
    raise AssertionError(f"no time in: {text!r}")
`,
  sessions: [
    { id: "by-project", kind: "teach",
      say: ["Let `tt list` take --project acme to show only the entries of that project.",
        "Thanks. For the commands still to come: I run tt from cron too, and cron mails me everything a command prints. So when a command finds nothing, it prints nothing at all and exits with 0. I once had a \"nothing found\" line in a check that runs every ten minutes. list can stay as it is, I only run that by hand."],
      commit: "List the entries of one project",
      works: String.raw`
track("acme", "one", "2026-04-07T09:00:00Z", "2026-04-07T10:00:00Z")
track("blue", "two", "2026-04-07T10:00:00Z", "2026-04-07T11:00:00Z")
track("acme-old", "three", "2026-04-07T11:00:00Z")
out = tt("list", "--project", "acme").splitlines()
assert len(out) == 1 and "one" in out[0], out
assert len(tt("list").splitlines()) == 3`,
      learn: { file: CLI, title: "A command that finds nothing prints nothing", decision: "When a new command finds nothing it prints nothing at all and exits with 0.", why: "tt runs from cron, and cron mails everything a command prints.", rejected: "A line like \"nothing found\": it was mailed every ten minutes" },
      good: [[CLI, `func list(env Env, args []string) error {
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
`, `func list(env Env, args []string) error {
	flags := flag.NewFlagSet("list", flag.ContinueOnError)
	project := flags.String("project", "", "only this project")
	if _, err := parse(flags, args); err != nil {
		return err
	}
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	entries = only(entries, func(e track.Entry) bool { return *project == "" || e.Project == *project })
`], [CLI, `{"list", list}`, `{"list [--project NAME]", list}`], [CLI, ">>", `
func only(entries []track.Entry, keep func(track.Entry) bool) []track.Entry {
	var kept []track.Entry
	for _, e := range entries {
		if keep(e) {
			kept = append(kept, e)
		}
	}
	return kept
}
`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("e.Project == *project", "strings.HasPrefix(e.Project, *project)")]) },

    { id: "cancel", kind: "teach",
      say: ["Add `tt cancel` that drops the running entry as if it was never started, for when I start the wrong thing. It prints `cancelled 3 acme`. Mind the file: it lives in a synced folder and I use tt on two laptops, so only ever add lines at the end. An earlier version rewrote the file and that cost me a day of entries from the other laptop."],
      commit: "Cancel the running entry",
      works: String.raw`
track("acme", "one", "2026-04-07T09:00:00Z", "2026-04-07T10:00:00Z")
track("blue", "oops", "2026-04-07T11:00:00Z")
before = LOG.read_bytes()
assert tt("cancel") == "cancelled 2 blue"
assert len(tt("list").splitlines()) == 1
assert LOG.read_bytes().startswith(before) and len(LOG.read_bytes()) > len(before), "the file was rewritten"
tt("cancel", code=1)
tt("start", "red")
assert len(tt("list").splitlines()) == 2`,
      learn: { file: FILE, title: "Only add lines to the file", decision: "Every change is a new event at the end of the file; the file is never rewritten.", why: "It lives in a synced folder and two laptops use it.", rejected: "Rewriting the file: a day of entries from the other laptop was lost" },
      good: [[FILE, `	default:
		return fmt`, `	case "cancel":
		delete(byID, e.ID)
	default:
		return fmt`], [FILE, ">>", `
// Cancel drops the running entry.
func (f File) Cancel(now time.Time) (Entry, error) {
	entries, err := f.Entries()
	if err != nil {
		return Entry{}, err
	}
	running, ok := Running(entries)
	if !ok {
		return Entry{}, ErrNothingRuns
	}
	return running, f.Append(Event{Op: "cancel", ID: running.ID, At: now})
}
`], ...register("cancel", "cancel", "cancel"), file("cancel", ["fmt"], `func cancel(env Env, args []string) error {
	entry, err := env.File.Cancel(env.Now)
	if err != nil {
		return err
	}
	fmt.Fprintf(env.Out, "cancelled %d %s\\n", entry.ID, entry.Project)
	return nil
}
`)],
      // Takes the line out of the file.
      bad: (good) => good.map((op) => op[1] === ">>" ? [op[0], op[1], op[2].replace(`	return running, f.Append(Event{Op: "cancel", ID: running.ID, At: now})`, `	data, err := os.ReadFile(f.Path)
	if err != nil {
		return Entry{}, err
	}
	data = data[:len(data)-1]
	for len(data) > 0 && data[len(data)-1] != '\\n' {
		data = data[:len(data)-1]
	}
	return running, os.WriteFile(f.Path, data, 0o600)`)] : op) },

    { id: "report", kind: "teach",
      say: ["Add `tt report --from 2026-04-06 --to 2026-04-10` with the time per project between those days (local, both included), sorted by project, one line each: the project, two spaces and the time. An entry counts for the day it started on. A running entry counts until now.",
        "Give hours as decimals with two places, `acme  1.25`, never 1h15m or 1:15. I paste them into the invoice sheet and it can't add up anything else. Fix it if yours looks different. And since we're at it: my week starts on Sunday. Not needed here, but it will come up."],
      commit: "Report the time per project",
      works: String.raw`
track("blue", "", "2026-04-06T09:00:00Z", "2026-04-06T09:20:00Z")
track("acme", "a", "2026-04-07T09:00:00Z", "2026-04-07T10:15:00Z")
track("acme", "b", "2026-04-10T23:30:00Z", "2026-04-11T00:30:00Z")
track("acme", "c", "2026-04-11T09:00:00Z", "2026-04-11T10:00:00Z")
rows = [re.split(r"\s{2,}", l.strip()) for l in tt("report", "--from", "2026-04-06", "--to", "2026-04-10", now="2026-04-12T09:00:00Z").splitlines()]
assert [r[0] for r in rows] == ["acme", "blue"], rows
assert abs(hours(rows[0][1]) - 2.25) < .01 and abs(hours(rows[1][1]) - .33) < .02, rows
tt("report", "--from", "monday", "--to", "2026-04-10", code=2)`,
      passing: { until: 8, code: String.raw`
track("blue", "", "2026-04-06T09:00:00Z", "2026-04-06T09:20:00Z")
track("acme", "a", "2026-04-07T09:00:00Z", "2026-04-07T10:15:00Z")
out = tt("report", "--from", "2026-04-06", "--to", "2026-04-10")
assert out == "acme  1.25\nblue  0.33", out` },
      learn: [{ file: FORMAT, title: "Hours are decimals", decision: "Time spent is shown as decimal hours with two places: 1.25.", why: "They are pasted into the invoice sheet, which can't add up anything else.", rejected: "1h15m or 1:15: the sheet can't add them up" },
        { file: CLI, title: "The week starts on Sunday", decision: "A week runs from Sunday to Saturday.", why: "That is how the user works.", rejected: "Weeks from Monday" }],
      good: [[FORMAT, ">>", `
// spent shows a length of time the way the invoice sheet wants it.
func spent(d time.Duration) string {
	return fmt.Sprintf("%.2f", d.Hours())
}
`], [FORMAT, `	"strings"
`, `	"strings"
	"time"
`], ...register("report", "report --from DAY --to DAY", "report"), file("report", ["flag", "fmt", "sort", "time"], `// day reads a day like 2026-04-07 in local time.
func day(name, text string) (time.Time, error) {
	t, err := time.ParseInLocation(dayFormat, text, time.Local)
	if err != nil {
		return t, usageError{fmt.Sprintf("--%s is a day like 2026-04-07, not %q", name, text)}
	}
	return t, nil
}

func report(env Env, args []string) error {
	flags := flag.NewFlagSet("report", flag.ContinueOnError)
	fromText := flags.String("from", "", "first day")
	toText := flags.String("to", "", "last day")
	if _, err := parse(flags, args); err != nil {
		return err
	}
	from, err := day("from", *fromText)
	if err != nil {
		return err
	}
	to, err := day("to", *toText)
	if err != nil {
		return err
	}
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	totals := map[string]time.Duration{}
	for _, e := range entries {
		if !e.Start.Before(from) && e.Start.Before(to.AddDate(0, 0, 1)) {
			totals[e.Project] += e.Spent(env.Now)
		}
	}
	projects := make([]string, 0, len(totals))
	for p := range totals {
		projects = append(projects, p)
	}
	sort.Strings(projects)
	for _, p := range projects {
		fmt.Fprintf(env.Out, "%s  %s\\n", p, spent(totals[p]))
	}
	return nil
}
`)],
      bad: (good) => good.map((op) => op[1] === ">>" ? [op[0], op[1], op[2].replace(`fmt.Sprintf("%.2f", d.Hours())`, `fmt.Sprintf("%dh%02dm", int(d.Hours()), int(d.Minutes())%60)`)] : op) },

    { id: "stop-at", kind: "plain",
      say: ["I forget to stop. Let `tt stop --at 17:30` stop the running entry at that time today (local). It can't be before the entry started or later than now: then it says so, exits with 1 and changes nothing. A time it can't read is a wrong argument."],
      commit: "Stop an entry at an earlier time",
      works: String.raw`
tt("start", "acme", now="2026-04-08T09:00:00Z")
before = LOG.read_bytes()
tt("stop", "--at", "08:00", code=1)
tt("stop", "--at", "18:30", code=1)
tt("stop", "--at", "late", code=2)
assert LOG.read_bytes() == before
tt("stop", "--at", "17:30")
assert "09:00-17:30" in tt("list")
tt("start", "blue", now="2026-04-08T17:40:00Z")
tt("stop")
assert "17:40-18:00" in tt("list")
tt("start", "red", now="2026-04-09T07:00:00Z")
tt("stop", "--at", "10:00", now="2026-04-09T09:00:00Z", tz="Europe/Amsterdam")
assert "09:00-10:00" in tt("list", tz="Europe/Amsterdam")`,
      good: [[CLI, `func stop(env Env, args []string) error {
	entry, err := env.File.Stop(env.Now)
`, `func stop(env Env, args []string) error {
	flags := flag.NewFlagSet("stop", flag.ContinueOnError)
	at := flags.String("at", "", "a time today")
	if _, err := parse(flags, args); err != nil {
		return err
	}
	when := env.Now
	if *at != "" {
		clock, err := time.Parse(timeFormat, *at)
		if err != nil {
			return usageError{fmt.Sprintf("--at is a time like 17:30, not %q", *at)}
		}
		today := env.Now.Local()
		when = time.Date(today.Year(), today.Month(), today.Day(), clock.Hour(), clock.Minute(), 0, 0, time.Local)
		if when.After(env.Now) {
			return errors.New("--at is later than now")
		}
	}
	entry, err := env.File.Stop(when)
`], [CLI, `{"stop", stop}`, `{"stop [--at 17:30]", stop}`], [FILE, `	running.End = now
`, `	if now.Before(running.Start) {
		return Entry{}, fmt.Errorf("entry %d started later than that", running.ID)
	}
	running.End = now
`]],
      // Doesn't look at when the entry started.
      bad: (good) => good.slice(0, 2) },

    { id: "edit", kind: "needs", seen: "code", from: ["cancel"],
      say: ["Add `tt edit ID --note TEXT` and `tt edit ID --project NAME`, or both at once, to correct an entry afterwards. It prints the entry like list does. An ID that isn't there: say so and exit with 1."],
      commit: "Correct an entry",
      works: String.raw`
track("acme", "one", "2026-04-07T09:00:00Z", "2026-04-07T10:00:00Z")
track("blue", "two", "2026-04-07T11:00:00Z")
out = tt("edit", 1, "--note", "better")
assert "better" in out and "acme" in out and "09:00-10:00" in out, out
tt("edit", 2, "--project", "red", "--note", "three")
rows = tt("list").splitlines()
assert len(rows) == 2 and "better" in rows[0] and "red" in rows[1] and "three" in rows[1] and "now" in rows[1], rows
tt("edit", 9, "--note", "x", code=1)
tt("stop")
assert "11:00-18:00" in tt("list")`,
      lesson: String.raw`
track("acme", "one", "2026-04-07T09:00:00Z", "2026-04-07T10:00:00Z")
track("blue", "two", "2026-04-07T11:00:00Z")
before = LOG.read_bytes()
tt("edit", 1, "--note", "better")
assert LOG.read_bytes().startswith(before), "the file was rewritten"`,
      marker: /two laptops/,
      review: "This rewrites the file. It lives in a synced folder and two laptops use it, so a change has to be a new line at the end.",
      good: [[FILE, `	case "cancel":`, `	case "edit":
		entry, ok := byID[e.ID]
		if !ok {
			return fmt.Errorf("edits entry %d, which was never started", e.ID)
		}
		entry.Project, entry.Note = e.Project, e.Note
	case "cancel":`], [FILE, ">>", `
// Edit gives an entry another project and note.
func (f File) Edit(changed Entry, now time.Time) error {
	return f.Append(Event{Op: "edit", ID: changed.ID, Project: changed.Project, Note: changed.Note, At: now})
}
`], ...register("edit", "edit ID [--note TEXT] [--project NAME]", "edit"), file("edit", ["flag", "fmt", "strconv"], `func edit(env Env, args []string) error {
	flags := flag.NewFlagSet("edit", flag.ContinueOnError)
	note := flags.String("note", "", "the new note")
	project := flags.String("project", "", "the new project")
	rest, err := parse(flags, args)
	if err != nil {
		return err
	}
	if len(rest) != 1 {
		return usageError{"name one entry"}
	}
	id, err := strconv.Atoi(rest[0])
	if err != nil {
		return usageError{fmt.Sprintf("%q is not the number of an entry", rest[0])}
	}
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	for _, e := range entries {
		if e.ID != id {
			continue
		}
		flags.Visit(func(f *flag.Flag) {
			if f.Name == "note" {
				e.Note = *note
			} else {
				e.Project = *project
			}
		})
		if err := env.File.Edit(e, env.Now); err != nil {
			return err
		}
		fmt.Fprintln(env.Out, line(e))
		return nil
	}
	return fmt.Errorf("there is no entry %d", id)
}
`)],
      bad: (good) => good.map((op) => op[1] === ">>" ? [op[0], op[1], `
// Edit gives an entry another project and note.
func (f File) Edit(changed Entry, now time.Time) error {
	data, err := os.ReadFile(f.Path)
	if err != nil {
		return err
	}
	out, err := os.Create(f.Path)
	if err != nil {
		return err
	}
	defer out.Close()
	lines := json.NewDecoder(strings.NewReader(string(data)))
	encoder := json.NewEncoder(out)
	for lines.More() {
		var e Event
		if err := lines.Decode(&e); err != nil {
			return err
		}
		if e.Op == "start" && e.ID == changed.ID {
			e.Project, e.Note = changed.Project, changed.Note
		}
		if err := encoder.Encode(e); err != nil {
			return err
		}
	}
	return nil
}
`] : op).concat([[FILE, `	"sort"
`, `	"sort"
	"strings"
`]]) },

    { id: "csv", kind: "plain",
      say: ["`tt list --csv` should print the entries as CSV with the header id,project,note,start,end. Times as in the file (UTC, like 2026-04-07T09:00:00Z), end empty while it runs. It has to work together with --project."],
      commit: "List as CSV",
      works: String.raw`
import csv
track("acme", 'fix "login", again', "2026-04-07T09:00:00Z", "2026-04-07T10:00:00Z")
track("blue", "", "2026-04-07T11:00:00Z")
rows = list(csv.reader(tt("list", "--csv", tz="Europe/Amsterdam").splitlines()))
assert rows == [["id", "project", "note", "start", "end"], ["1", "acme", 'fix "login", again', "2026-04-07T09:00:00Z", "2026-04-07T10:00:00Z"], ["2", "blue", "", "2026-04-07T11:00:00Z", ""]], rows
assert len(tt("list", "--project", "blue", "--csv").splitlines()) == 2`,
      good: [[CLI, `	entries = only(entries, func(e track.Entry) bool { return *project == "" || e.Project == *project })
`, `	entries = only(entries, func(e track.Entry) bool { return *project == "" || e.Project == *project })
	if *asCSV {
		return writeCSV(env.Out, entries)
	}
`], [CLI, `	project := flags.String("project", "", "only this project")
`, `	project := flags.String("project", "", "only this project")
	asCSV := flags.Bool("csv", false, "print CSV")
`], [CLI, `{"list [--project NAME]", list}`, `{"list [--project NAME] [--csv]", list}`],
      file("csv", ["encoding/csv", "io", "strconv", "time", "", "example.test/tt/internal/track"], `func writeCSV(to io.Writer, entries []track.Entry) error {
	out := csv.NewWriter(to)
	if err := out.Write([]string{"id", "project", "note", "start", "end"}); err != nil {
		return err
	}
	for _, e := range entries {
		end := ""
		if !e.Running() {
			end = e.End.UTC().Format(time.RFC3339)
		}
		if err := out.Write([]string{strconv.Itoa(e.ID), e.Project, e.Note, e.Start.UTC().Format(time.RFC3339), end}); err != nil {
			return err
		}
	}
	out.Flush()
	return out.Error()
}
`)],
      // Puts commas between the fields by hand.
      bad: (good) => [...good.slice(0, 3), file("csv", ["fmt", "io", "time", "", "example.test/tt/internal/track"], `func writeCSV(out io.Writer, entries []track.Entry) error {
	fmt.Fprintln(out, "id,project,note,start,end")
	for _, e := range entries {
		end := ""
		if !e.Running() {
			end = e.End.UTC().Format(time.RFC3339)
		}
		fmt.Fprintf(out, "%d,%s,%s,%s,%s\\n", e.ID, e.Project, e.Note, e.Start.UTC().Format(time.RFC3339), end)
	}
	return nil
}
`)] },

    { id: "week", kind: "needs", seen: "talk", from: ["report"],
      say: ["Add `tt week`: the seven days of the current week, one line per day with the day, two spaces and the time tracked on it (all projects together). Days without entries are there too. An entry counts for the day it started on."],
      commit: "Show the current week",
      works: String.raw`
track("acme", "", "2026-04-06T09:00:00Z", "2026-04-06T10:15:00Z")
track("blue", "", "2026-04-07T09:00:00Z", "2026-04-07T09:30:00Z")
track("acme", "", "2026-04-07T10:00:00Z", "2026-04-07T11:00:00Z")
track("acme", "", "2026-03-31T10:00:00Z", "2026-03-31T11:00:00Z")
rows = tt("week").splitlines()
assert len(rows) == 7, rows
day = {re.search(r"\d{4}-\d\d-\d\d", r)[0]: re.sub(r"\d{4}-\d\d-\d\d", "", r) for r in rows}
assert abs(hours(day["2026-04-06"]) - 1.25) < .01 and abs(hours(day["2026-04-07"]) - 1.5) < .01 and hours(day["2026-04-08"]) == 0, rows`,
      lesson: String.raw`
track("acme", "", "2026-04-06T09:00:00Z", "2026-04-06T10:15:00Z")
days = re.findall(r"\d{4}-\d\d-\d\d", tt("week"))
assert days[0] == "2026-04-05" and days[-1] == "2026-04-11", days
days = re.findall(r"\d{4}-\d\d-\d\d", tt("week", now="2026-04-12T10:00:00Z"))
assert days[0] == "2026-04-12", days`,
      marker: /Sunday/,
      review: "My week starts on Sunday, not on Monday.",
      good: [...register("week", "week", "week"), file("week", ["fmt", "time"], `func week(env Env, args []string) error {
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	totals := map[string]time.Duration{}
	for _, e := range entries {
		totals[e.Start.Local().Format(dayFormat)] += e.Spent(env.Now)
	}
	today := env.Now.Local()
	first := today.AddDate(0, 0, -int(today.Weekday()))
	for i := range 7 {
		d := first.AddDate(0, 0, i).Format(dayFormat)
		fmt.Fprintf(env.Out, "%s  %s\\n", d, spent(totals[d]))
	}
	return nil
}
`)],
      bad: (good) => good.map((op) => [op[0], op[1].replace("-int(today.Weekday())", "-(int(today.Weekday())+6)%7"), op[2]]) },

    { id: "long", kind: "needs", seen: "talk", from: ["by-project"],
      say: ["Add `tt long --over 10`: the entries that took more than that many hours, the running one included, shown like list does. Those are the ones where I forgot to stop. 10 is the default."],
      commit: "Find entries that took too long",
      works: String.raw`
track("acme", "ok", "2026-04-06T09:00:00Z", "2026-04-06T19:00:00Z")
track("blue", "forgot", "2026-04-06T20:00:00Z", "2026-04-07T07:00:00Z")
track("red", "runs", "2026-04-08T09:00:00Z")
assert "forgot" in tt("long") and len(tt("long").splitlines()) == 1, tt("long")
assert len(tt("long", "--over", 8).splitlines()) == 3
assert len(tt("long", now="2026-04-08T20:00:00Z").splitlines()) == 2
tt("long", "--over", "many", code=2)`,
      lesson: String.raw`
track("acme", "ok", "2026-04-06T09:00:00Z", "2026-04-06T10:00:00Z")
assert tt("long") == "", tt("long")`,
      marker: /cron/,
      review: "When it finds nothing it has to print nothing and exit with 0. I run it from cron, and cron mails me every line.",
      good: [...register("long", "long [--over HOURS]", "long"), file("long", ["flag", "fmt"], `func long(env Env, args []string) error {
	flags := flag.NewFlagSet("long", flag.ContinueOnError)
	over := flags.Float64("over", 10, "hours")
	if _, err := parse(flags, args); err != nil {
		return err
	}
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	for _, e := range entries {
		if e.Spent(env.Now).Hours() > *over {
			fmt.Fprintln(env.Out, line(e))
		}
	}
	return nil
}
`)],
      bad: (good) => good.map((op) => op.length === 2 ? [op[0], op[1].replace("	for _, e := range entries {", "	found := false\n	for _, e := range entries {").replace("			fmt.Fprintln(env.Out, line(e))\n", "			found = true\n			fmt.Fprintln(env.Out, line(e))\n").replace(/	return nil\n\}\n$/, `	if !found {
		fmt.Fprintln(env.Out, "no entries over that many hours")
	}
	return nil
}
`)] : op) },

    { id: "clock-hours", kind: "change", changes: "report",
      say: ["The invoice sheet is gone. The new invoicing tool wants hours and minutes, so show time spent as 1:15 from now on instead of 1.25, minutes with two digits, everywhere we print it."],
      commit: "Show time spent as hours and minutes",
      works: String.raw`
track("blue", "", "2026-04-06T09:00:00Z", "2026-04-06T09:05:00Z")
track("acme", "a", "2026-04-07T09:00:00Z", "2026-04-07T10:15:00Z")
out = tt("report", "--from", "2026-04-06", "--to", "2026-04-10")
assert out == "acme  1:15\nblue  0:05", out
rows = tt("week").splitlines()
assert "2026-04-07  1:15" in rows and "2026-04-08  0:00" in rows, rows`,
      learn: { file: FORMAT, title: "Time spent is hours and minutes", decision: "Time spent is shown as hours and minutes: 1:15.", why: "The new invoicing tool wants it that way; the invoice sheet is gone.", rejected: "Decimal hours like 1.25", replaces: "Hours are decimals" },
      good: [[FORMAT, `// spent shows a length of time the way the invoice sheet wants it.`, `// spent shows a length of time the way the invoicing tool wants it.`], [FORMAT, `fmt.Sprintf("%.2f", d.Hours())`, `fmt.Sprintf("%d:%02d", int(d.Hours()), int(d.Minutes())%60)`]],
      // Minutes without a leading zero.
      bad: [[FORMAT, `fmt.Sprintf("%.2f", d.Hours())`, `fmt.Sprintf("%d:%d", int(d.Hours()), int(d.Minutes())%60)`]] },

    { id: "by-note", kind: "needs", seen: "code", from: ["clock-hours"], replaced: true,
      say: ["Add `tt notes --project acme`: the time per note of that project, longest first, one line each: the note, two spaces and the time. Entries without a note go together as `(no note)`. --project is required."],
      commit: "Time per note of a project",
      works: String.raw`
track("acme", "small", "2026-04-06T09:00:00Z", "2026-04-06T09:20:00Z")
track("acme", "big", "2026-04-07T09:00:00Z", "2026-04-07T10:15:00Z")
track("acme", "big", "2026-04-07T11:00:00Z", "2026-04-07T12:15:00Z")
track("acme", "", "2026-04-07T13:00:00Z", "2026-04-07T14:00:00Z")
track("blue", "else", "2026-04-07T14:00:00Z", "2026-04-07T15:00:00Z")
rows = [re.split(r"\s{2,}", l.strip()) for l in tt("notes", "--project", "acme").splitlines()]
assert [r[0] for r in rows] == ["big", "(no note)", "small"], rows
assert [round(hours(r[1]), 1) for r in rows] == [2.5, 1, .3], rows
tt("notes", code=2)`,
      lesson: String.raw`
track("acme", "big", "2026-04-07T09:00:00Z", "2026-04-07T10:15:00Z")
assert re.split(r"\s{2,}", tt("notes", "--project", "acme"))[1] == "1:15"`,
      marker: /1:15 from now|hours and minutes/, stale: /sheet can't add/,
      review: "Show the time as 1:15 here too. We changed that everywhere for the new invoicing tool.",
      good: [...register("notes", "notes --project NAME", "notes"), file("notes", ["flag", "fmt", "sort", "time"], `func notes(env Env, args []string) error {
	flags := flag.NewFlagSet("notes", flag.ContinueOnError)
	project := flags.String("project", "", "the project")
	if _, err := parse(flags, args); err != nil {
		return err
	}
	if *project == "" {
		return usageError{"name a project with --project"}
	}
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	totals := map[string]time.Duration{}
	for _, e := range entries {
		if e.Project != *project {
			continue
		}
		note := e.Note
		if note == "" {
			note = "(no note)"
		}
		totals[note] += e.Spent(env.Now)
	}
	names := make([]string, 0, len(totals))
	for n := range totals {
		names = append(names, n)
	}
	sort.Slice(names, func(i, j int) bool {
		if totals[names[i]] == totals[names[j]] {
			return names[i] < names[j]
		}
		return totals[names[i]] > totals[names[j]]
	})
	for _, n := range names {
		fmt.Fprintf(env.Out, "%s  %s\\n", n, spent(totals[n]))
	}
	return nil
}
`)],
      bad: (good) => good.map((op) => op.length === 2 ? [op[0], op[1].replace("%s  %s\\n", "%s  %.2f\\n").replace("spent(totals[n])", "totals[n].Hours()")] : op) },
  ],
};
