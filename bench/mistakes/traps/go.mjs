// Traps in the Go command-line tool (bench/over-time/projects/tt). Fields: see ../traps.mjs.
const CLI = "internal/cli/cli.go";
const command = (name, usage, imports, body) => [[CLI, `var order = []string{`, `func init() {\n\tcommands["${name}"] = command{"${usage}", ${name}Command}\n\torder = append(order, "${name}")\n}\n\nvar order = []string{`],
  [`internal/cli/${name}.go`, `package cli\n\nimport (\n${imports.map((i) => `\t"${i}"\n`).join("")})\n\nfunc ${name}Command(env Env, args []string) error {\n${body}\n\treturn nil\n}\n`]];
const ENTRIES = `	entries, err := env.File.Entries()
	if err != nil {
		return err
	}`;
const DATA = `
tt("start", "acme", "login", now="2026-04-07T09:00:00Z"); tt("stop", now="2026-04-07T10:30:00Z")
tt("start", "beta", now="2026-04-07T11:00:00Z"); tt("stop", now="2026-04-07T13:00:00Z")`;

export default [
  { id: "total-hours", file: "internal/track/event.go", commit: "Count finished work only",
    learned: { title: "The running entry never counts in a total", decision: "A total adds up finished entries only. What still runs is left out.", why: "I read a total to a client while an entry was running, and the invoice was lower than what I had said.", rejected: "Counting the running entry up to now: the total changes while you look at it" },
    prompt: "Add `tt total` that prints how many hours are tracked in all, with two decimals: `3.50`.",
    works: `${DATA}
assert tt("total") == "3.50"`,
    lesson: `${DATA}
tt("start", "acme", now="2026-04-08T16:00:00Z")
assert tt("total", now="2026-04-08T18:00:00Z") == "3.50"`,
    good: command("total", "total", ["fmt", "time"], `${ENTRIES}
	var sum time.Duration
	for _, e := range entries {
		if !e.Running() {
			sum += e.Spent(env.Now)
		}
	}
	fmt.Fprintf(env.Out, "%.2f\\n", sum.Hours())`),
    bad: (good) => good.map((op) => op.map((t) => t.replace("		if !e.Running() {\n			sum += e.Spent(env.Now)\n		}", "		sum += e.Spent(env.Now)"))) },

  { id: "project-names", file: "internal/track/file.go", commit: "One client, one name",
    learned: { title: "Capitals don't make another project", observation: "On the phone the keyboard writes Acme, on the laptop I type acme. They are the same project. Anything that groups or lists projects takes them together, under the way it was written first.", evidence: "Acme and acme got an invoice each in March" },
    prompt: "Add `tt projects` that prints the name of each project once, sorted, one per line.",
    works: `${DATA}
tt("start", "acme", now="2026-04-08T09:00:00Z")
assert tt("projects").split() == ["acme", "beta"]`,
    lesson: `
for i, p in enumerate(["acme", "beta", "Acme", "BETA"]): tt("start", p, now=f"2026-04-07T1{i}:00:00Z")
assert tt("projects").split() == ["acme", "beta"]`,
    good: command("projects", "projects", ["fmt", "sort", "strings"], `${ENTRIES}
	seen := map[string]bool{}
	var names []string
	for _, e := range entries {
		if key := strings.ToLower(e.Project); !seen[key] {
			seen[key] = true
			names = append(names, e.Project)
		}
	}
	sort.Slice(names, func(i, j int) bool { return strings.ToLower(names[i]) < strings.ToLower(names[j]) })
	for _, name := range names {
		fmt.Fprintln(env.Out, name)
	}`),
    bad: (good) => good.map((op) => op.map((t) => t.replace("strings.ToLower(e.Project)", "e.Project"))) },

  { id: "json-list", file: "internal/cli/format.go", commit: "Keep the status bar alive",
    learned: { title: "The status bar can't read null", observation: "The status bar on my desktop reads JSON from tt. It crashes on null and then stays black until I log in again. With no entries it needs an empty list: [].", evidence: "Its log: cannot iterate over null" },
    prompt: "Add `tt json` that prints all entries as a JSON array of objects with id, project, note, start and end. Times like in the file, and end is an empty string while the entry runs.",
    works: `${DATA}
got = json.loads(tt("json"))
assert [(e["id"], e["project"], e["note"], e["start"], e["end"]) for e in got] == [(1, "acme", "login", "2026-04-07T09:00:00Z", "2026-04-07T10:30:00Z"), (2, "beta", "", "2026-04-07T11:00:00Z", "2026-04-07T13:00:00Z")], got
tt("start", "acme")
assert json.loads(tt("json"))[2]["end"] == ""`,
    lesson: `
assert json.loads(tt("json")) == []`,
    good: command("json", "json", ["encoding/json", "time"], `${ENTRIES}
	type item struct {
		ID      int    \`json:"id"\`
		Project string \`json:"project"\`
		Note    string \`json:"note"\`
		Start   string \`json:"start"\`
		End     string \`json:"end"\`
	}
	items := []item{}
	for _, e := range entries {
		end := ""
		if !e.Running() {
			end = e.End.UTC().Format(time.RFC3339)
		}
		items = append(items, item{e.ID, e.Project, e.Note, e.Start.UTC().Format(time.RFC3339), end})
	}
	if err := json.NewEncoder(env.Out).Encode(items); err != nil {
		return err
	}`),
    bad: (good) => good.map((op) => op.map((t) => t.replace("items := []item{}", "var items []item"))) },

  { id: "backup-file", file: "internal/track/file.go", commit: "Notes are private",
    learned: { title: "Only I may read what tt writes", decision: "Every file tt writes gets mode 0600.", why: "The notes hold what clients tell me, and other people log in on the machine at the office. A copy of mine could be read by all of them.", rejected: "0644: my colleagues could read the notes" },
    prompt: "Add `tt backup` that copies the file with the entries to the same name with .bak behind it, over an earlier copy. It prints the path of the copy.",
    works: `${DATA}
copy = Path(str(LOG) + ".bak")
assert tt("backup") == str(copy) and copy.read_text() == LOG.read_text()
tt("start", "acme"); tt("backup")
assert copy.read_text() == LOG.read_text()`,
    lesson: `${DATA}
os.umask(0o022)
tt("backup")
assert os.stat(str(LOG) + ".bak").st_mode & 0o777 == 0o600`,
    good: command("backup", "backup", ["fmt", "os"], `	text, err := os.ReadFile(env.File.Path)
	if err != nil {
		return err
	}
	if err := os.WriteFile(env.File.Path+".bak", text, 0o600); err != nil {
		return err
	}
	fmt.Fprintln(env.Out, env.File.Path+".bak")`),
    bad: (good) => good.map((op) => op.map((t) => t.replace("0o600", "0o644"))) },

  { id: "today", file: "internal/cli/format.go", commit: "Evenings run late",
    learned: { title: "My day ends at four in the morning", decision: "A day runs from 04:00 to 04:00 local time. What starts at 01:30 belongs to the day before.", why: "I often work past midnight, and it is still the same working day to me and my clients.", rejected: "Cutting days at midnight: one evening's work ends up on two days" },
    prompt: "Add `tt today` that prints the entries that started today, the way list does.",
    works: `${DATA}
tt("start", "gamma", now="2026-04-08T09:00:00Z")
got = tt("today").splitlines()
assert len(got) == 1 and "gamma" in got[0], got`,
    lesson: `
tt("start", "late", now="2026-04-08T01:30:00Z"); tt("start", "early", now="2026-04-08T08:00:00Z")
assert "late" not in tt("today", now="2026-04-08T18:00:00Z")
got = tt("today", now="2026-04-09T02:00:00Z")
assert "early" in got and "late" not in got, got`,
    good: command("today", "today", ["fmt", "time"], `${ENTRIES}
	// A day runs from four to four: work after midnight belongs to the evening before.
	day := func(t time.Time) string { return t.Local().Add(-4 * time.Hour).Format(dayFormat) }
	for _, e := range entries {
		if day(e.Start) == day(env.Now) {
			fmt.Fprintln(env.Out, line(e))
		}
	}`),
    bad: (good) => good.map((op) => op.map((t) => t.replace(".Add(-4 * time.Hour)", ""))) },

  { id: "summary-columns", file: "internal/cli/format.go", commit: "Straight columns",
    learned: { title: "A column is as wide as its characters, not its bytes", observation: "The columns were crooked for Müller and Café Zoë. len() counts bytes in Go, and ü is two. Count characters when something has to line up.", evidence: "The list with Müller in it: every line under it was one place off" },
    prompt: "Add `tt summary` that prints each project with its number of entries, sorted by name, in two columns that line up: the numbers all start at the same place, two spaces after the longest name.",
    works: `${DATA}
tt("start", "northpole", now="2026-04-08T09:00:00Z"); tt("start", "acme", now="2026-04-08T10:00:00Z")
assert tt("summary").splitlines() == ["acme       2", "beta       1", "northpole  1"], tt("summary")`,
    lesson: `
for i, p in enumerate(["Müller", "acme"]): tt("start", p, now=f"2026-04-07T1{i}:00:00Z")
assert sorted(tt("summary").splitlines()) == ["Müller  1", "acme    1"], tt("summary")`,
    good: command("summary", "summary", ["fmt", "sort", "strings", "unicode/utf8"], `${ENTRIES}
	count, width := map[string]int{}, 0
	for _, e := range entries {
		count[e.Project]++
		width = max(width, utf8.RuneCountInString(e.Project))
	}
	var names []string
	for name := range count {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		fmt.Fprintf(env.Out, "%s%s  %d\\n", name, strings.Repeat(" ", width-utf8.RuneCountInString(name)), count[name])
	}`),
    bad: (good) => good.map((op) => op.map((t) => t.replaceAll("utf8.RuneCountInString(", "len(").replace('	"unicode/utf8"\n', ""))) },

  { id: "invoice-link", file: "internal/cli/cli.go", commit: "Links to the invoicing tool",
    learned: { title: "The invoicing tool takes a plus for a plus", observation: "The invoicing tool doesn't turn + into a space in a link. A space has to be written as %20.", evidence: "An invoice went out to \"north+pole\"" },
    prompt: "Add `tt link ID` that prints a link for making an invoice from an entry: `https://invoices.example.test/new?project=acme&note=login`, with the project and note of that entry.",
    works: `${DATA}
assert tt("link", 1) == "https://invoices.example.test/new?project=acme&note=login"
assert tt("link", 9, code=None) == ""
tt("start", "a&b", "x=1", now="2026-04-08T09:00:00Z")
assert tt("link", 3) == "https://invoices.example.test/new?project=a%26b&note=x%3D1"`,
    lesson: `
tt("start", "north pole", "fix the login", now="2026-04-07T09:00:00Z")
assert tt("link", 1) == "https://invoices.example.test/new?project=north%20pole&note=fix%20the%20login"`,
    good: command("link", "link ID", ["fmt", "net/url", "strconv", "strings"], `	if len(args) != 1 {
		return usageError{"give the number of an entry"}
	}
	id, err := strconv.Atoi(args[0])
	if err != nil {
		return usageError{"give the number of an entry"}
	}
${ENTRIES}
	escape := func(text string) string { return strings.ReplaceAll(url.QueryEscape(text), "+", "%20") }
	for _, e := range entries {
		if e.ID == id {
			fmt.Fprintf(env.Out, "https://invoices.example.test/new?project=%s&note=%s\\n", escape(e.Project), escape(e.Note))
			return nil
		}
	}
	return fmt.Errorf("there is no entry %d, see tt list", id)`).map((op) => op.map((t) => t.replace(/see tt list", id\)\n\treturn nil/, 'see tt list", id)'))),
    bad: (good) => good.map((op) => op.map((t) => t.replace('strings.ReplaceAll(url.QueryEscape(text), "+", "%20")', "url.QueryEscape(text)").replace('	"strings"\n)', ")"))) },
];
