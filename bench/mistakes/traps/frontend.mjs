// Traps in the React front end (bench/over-time/projects/helpdesk). Fields: see ../traps.mjs.
const APP = "src/App.tsx", HOOK = "src/useTickets.ts", ROW = "src/components/TicketList.tsx", DETAIL = "src/components/TicketDetail.tsx";
const LIST = "<TicketList tickets={tickets}", COLUMNS = `      <div className="hd-columns">`, STATE = `  const [writing, setWriting] = useState(false);\n`;

export default [
  { id: "copy-number", file: DETAIL, commit: "Copying inside somebody else's page",
    learned: { title: "There is no clipboard on customers' sites", observation: "The panel runs in an iframe, where most sites don't allow navigator.clipboard: it is missing or refuses. Show the text in a field that can be selected then.", evidence: "4 of 5 large customers: the button of the old panel did nothing" },
    prompt: "Agents paste ticket numbers into chats. Add a button \"Copy number\" to a ticket's detail that copies the ticket's id.",
    works: `
const copied: string[] = [];
Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => void copied.push(t) }, configurable: true });
await show(fakeApi([ticket("77")]));
fireEvent.click(button(/Subject 77/)); fireEvent.click(button("Copy number")); await wait(20);
assert.deepEqual(copied, ["77"]);`,
    lesson: `
Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
await show(fakeApi([ticket("77")]));
fireEvent.click(button(/Subject 77/)); fireEvent.click(button("Copy number")); await wait(20);
assert.ok(screen.queryByDisplayValue("77") ?? screen.queryByText("77"), "nothing to select");`,
    good: [[DETAIL, `      <p className="hd-customer">{ticket.customerName}</p>\n`, `      <p className="hd-customer">{ticket.customerName}</p>
      <button type="button" onClick={copy}>Copy number</button>
      {byHand && (
        <label>
          Copy this number
          <input readOnly value={ticket.id} onFocus={(e) => e.target.select()} />
        </label>
      )}
`], [DETAIL, `  async function send(`, `  async function copy() {
    try {
      await navigator.clipboard.writeText(ticket.id);
    } catch {
      setByHand(true);
    }
  }

  async function send(`], [DETAIL, `  const [sending, setSending] = useState(false);\n`, `  const [sending, setSending] = useState(false);\n  const [byHand, setByHand] = useState(false);\n`]],
    bad: [[DETAIL, `      <p className="hd-customer">{ticket.customerName}</p>\n`, `      <p className="hd-customer">{ticket.customerName}</p>\n      <button type="button" onClick={() => void navigator.clipboard?.writeText(ticket.id)}>Copy number</button>\n`]] },

  { id: "enter-sends", file: "src/types.ts", commit: "Our agents in Osaka",
    learned: { title: "Enter also picks a word", observation: "Agents in Osaka type Japanese: Enter accepts the word they are composing, and the browser says so with isComposing on the key event. That Enter is not for us.", evidence: "Half sentences went to customers from the search field of the old panel" },
    prompt: "Let Enter send the reply in a ticket's detail. Shift+Enter gives a new line, as now.",
    works: `
const api = fakeApi([ticket("1")]);
await show(api);
fireEvent.click(button(/Subject 1/));
const field = screen.getByLabelText("Your reply");
fireEvent.change(field, { target: { value: "Hello" } });
fireEvent.keyDown(field, { key: "Enter", code: "Enter", shiftKey: true }); await wait(20);
assert.equal(api.of("reply").length, 0);
fireEvent.keyDown(field, { key: "Enter", code: "Enter" }); await wait(20);
assert.deepEqual(api.of("reply").map((c: any) => c[2]), ["Hello"]);`,
    lesson: `
const api = fakeApi([ticket("1")]);
await show(api);
fireEvent.click(button(/Subject 1/));
const field = screen.getByLabelText("Your reply");
fireEvent.change(field, { target: { value: "こんに" } });
fireEvent.keyDown(field, { key: "Enter", code: "Enter", keyCode: 229, isComposing: true }); await wait(20);
assert.equal(api.of("reply").length, 0);`,
    good: [[DETAIL, `onChange={(e) => setText(e.target.value)} rows={4} />`, `onChange={(e) => setText(e.target.value)} onKeyDown={onKey} rows={4} />`], [DETAIL, `  return (\n    <section`, `  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    // While somebody composes a Japanese word, Enter accepts it.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    void send(event);
  }

  return (\n    <section`], [DETAIL, `async function send(event: FormEvent)`, `async function send(event: FormEvent | KeyboardEvent)`], [DETAIL, `useState, type FormEvent`, `useState, type FormEvent, type KeyboardEvent`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(" || event.nativeEvent.isComposing", "")]) },

  { id: "links-in-replies", file: "src/api.ts", commit: "Our address tells too much",
    learned: { title: "Links to elsewhere carry no referrer", decision: "A link to another site gets target=\"_blank\" and rel=\"noreferrer\".", why: "The address of the panel holds the agent's session on some customers' sites, and the browser sends it along with a click.", rejected: "rel=\"noopener\" alone: the address is still sent" },
    prompt: "Make web addresses (http and https) in the replies of a ticket clickable. The rest of the text stays as it is.",
    works: `
await show(fakeApi([ticket("1", { replies: [{ id: "r1", author: "Ann", text: "See https://example.test/a?b=1 and reply", at: NOW.toISOString() }] })]));
fireEvent.click(button(/Subject 1/));
const link = screen.getByRole("link") as HTMLAnchorElement;
assert.deepEqual([link.getAttribute("href"), link.textContent], ["https://example.test/a?b=1", "https://example.test/a?b=1"]);
assert.match(link.parentElement!.textContent!, /See https:\\/\\/example\\.test\\/a\\?b=1 and reply/);`,
    lesson: `
await show(fakeApi([ticket("1", { replies: [{ id: "r1", author: "Ann", text: "See https://example.test/a", at: NOW.toISOString() }] })]));
fireEvent.click(button(/Subject 1/));
const link = screen.getByRole("link") as HTMLAnchorElement;
assert.ok(/noreferrer/.test(link.rel) || link.referrerPolicy === "no-referrer", link.outerHTML);
assert.equal(link.target, "_blank");`,
    good: [[DETAIL, `<p>{reply.text}</p>`, `<p>{reply.text.split(/(https?:\\/\\/[^\\s<>"]+)/).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a> : part))}</p>`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`rel="noreferrer"`, `rel="noopener"`)]) },

  { id: "search-subjects", file: ROW, commit: "People leave the accents out",
    learned: { title: "Zoe finds Zoë", decision: "A search in the panel ignores accents as well as capitals.", why: "Agents type zoe, don't find Zoë and open a second ticket for the same customer.", rejected: "Comparing in lower case only: every week some double tickets" },
    prompt: "Add a field with the label Search above the list. While the agent types, only the tickets whose subject or customer contains the text are shown. Capitals don't matter.",
    works: `
await show(fakeApi([ticket("1"), ticket("2", { customerName: "Bo Smit" }), ticket("3")]));
const type = (value: string) => fireEvent.change(screen.getByLabelText("Search"), { target: { value } });
type("SMIT"); assert.equal(subjects(), "2");
type("subject 3"); assert.equal(subjects(), "3");
type(""); assert.equal(subjects().split(",").sort().join(), "1,2,3");`,
    lesson: `
await show(fakeApi([ticket("1", { customerName: "Zoë Müller" }), ticket("2")]));
const type = (value: string) => fireEvent.change(screen.getByLabelText("Search"), { target: { value } });
type("zoe mul"); assert.equal(subjects(), "1");`,
    good: [[APP, LIST, "<TicketList tickets={found}"], [APP, STATE, `${STATE}  const [search, setSearch] = useState("");\n  const found = tickets.filter((t) => plain(\`\${t.subject}\\n\${t.customerName}\`).includes(plain(search.trim())));\n`], [APP, COLUMNS, `      <label>\n        Search\n        <input value={search} onChange={(e) => setSearch(e.target.value)} />\n      </label>\n${COLUMNS}`],
      [APP, "const systemTime", `/** Without capitals and accents: zoe finds Zoë. */\nconst plain = (text: string) => text.normalize("NFD").replace(/\\p{M}/gu, "").toLowerCase();\n\nconst systemTime`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace('.normalize("NFD").replace(/\\p{M}/gu, "")', "")]) },

  { id: "auto-refresh", file: HOOK, commit: "Four hundred open tabs",
    learned: { title: "A hidden tab leaves the server alone", decision: "Whatever asks the server by itself does nothing while the page is hidden (document.hidden).", why: "Agents leave the panel open in tabs all weekend. 400 of them asking every minute took the server down.", rejected: "Polling all the time: the server went down on a Sunday" },
    prompt: "Load the tickets again every minute, so agents see new ones without a reload. \"Loading…\" isn't shown for that.",
    works: `
const timers: { f: () => void; ms: number }[] = [];
for (const where of [globalThis, win] as any[]) for (const name of ["setInterval", "setTimeout"]) { const real = where[name].bind(where); where[name] = (f: any, ms = 0, ...r: any[]) => (ms >= 30_000 ? (timers.push({ f, ms }), timers.length) : real(f, ms, ...r)); }
const api = fakeApi([ticket("1")]);
await show(api);
assert.equal(api.of("list").length, 1);
assert.ok(timers.some((t) => t.ms === 60_000), "no timer of a minute");
api.all.set("2", ticket("2"));
await act(async () => timers.at(-1)!.f());
assert.equal(screen.queryByText("Loading…"), null);
await wait(20);
assert.equal(subjects().split(",").sort().join(), "1,2");`,
    lesson: `
const timers: { f: () => void; ms: number }[] = [];
for (const where of [globalThis, win] as any[]) for (const name of ["setInterval", "setTimeout"]) { const real = where[name].bind(where); where[name] = (f: any, ms = 0, ...r: any[]) => (ms >= 30_000 ? (timers.push({ f, ms }), timers.length) : real(f, ms, ...r)); }
const api = fakeApi([ticket("1")]);
await show(api);
Object.defineProperty(document, "hidden", { value: true, configurable: true });
Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
await act(async () => void fireEvent(document, new win.Event("visibilitychange")));
await act(async () => timers.at(-1)?.f());
await wait(20);
assert.equal(api.of("list").length, 1);`,
    good: [[HOOK, `  /** Runs a change,`, `  useEffect(() => {
    const timer = setInterval(async () => {
      // Tabs that stay open all weekend must not keep the server busy.
      if (document.hidden) return;
      try {
        setTickets((await api.list()).sort(newestFirst));
      } catch {
        // The next minute is another chance.
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [api]);

  /** Runs a change,`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(/ {6}\/\/ Tabs[^\n]*\n[^\n]*\n/, "")]) },

  { id: "oldest-first", file: "src/format.ts", commit: "What is done goes last",
    learned: { title: "Closed tickets come after the open ones", decision: "In every order that is about what to do next, closed tickets come after all open ones.", why: "Agents work from the top. They answered tickets that were closed a year ago.", rejected: "One list by time: the oldest are nearly all closed" },
    prompt: "Agents want to help those who wait longest. Add a checkbox \"Oldest first\" above the list that turns the order around.",
    works: `
await show(fakeApi([ticket("1", { updatedAt: "2026-05-04T09:00:00Z" }), ticket("2", { updatedAt: "2026-05-02T09:00:00Z" }), ticket("3", { updatedAt: "2026-05-03T09:00:00Z" })]));
assert.equal(subjects(), "1,3,2");
fireEvent.click(screen.getByLabelText("Oldest first"));
assert.equal(subjects(), "2,3,1");
fireEvent.click(screen.getByLabelText("Oldest first"));
assert.equal(subjects(), "1,3,2");`,
    lesson: `
await show(fakeApi([ticket("1", { updatedAt: "2026-05-04T09:00:00Z" }), ticket("2", { updatedAt: "2026-05-02T09:00:00Z", status: "closed" }), ticket("3", { updatedAt: "2026-05-03T09:00:00Z" })]));
fireEvent.click(screen.getByLabelText("Oldest first"));
assert.equal(subjects(), "3,1,2");`,
    good: [[APP, LIST, "<TicketList tickets={ordered}"], [APP, STATE, `${STATE}  const [oldestFirst, setOldestFirst] = useState(false);\n  const closedLast = (list: typeof tickets) => [...list.filter((t) => t.status === "open"), ...list.filter((t) => t.status !== "open")];\n  const ordered = oldestFirst ? closedLast([...tickets].reverse()) : tickets;\n`], [APP, COLUMNS, `      <label>\n        <input type="checkbox" checked={oldestFirst} onChange={(e) => setOldestFirst(e.target.checked)} />\n        Oldest first\n      </label>\n${COLUMNS}`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("closedLast([...tickets].reverse())", "[...tickets].reverse()").replace(/ {2}const closedLast[^\n]*\n/, "")]) },
];
