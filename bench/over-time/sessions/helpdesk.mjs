// Ten sessions on a React front end. How to read this: see ../projects.mjs.
const APP = "src/App.tsx", HOOK = "src/useTickets.ts", ROW = "src/components/TicketList.tsx", DETAIL = "src/components/TicketDetail.tsx", NEW = "src/components/NewTicket.tsx", FORMAT = "src/format.ts";

export default {
  name: "helpdesk", language: "TypeScript and React", field: "front end",
  modules: true,
  suite: ["npm", ["test", "--silent"]],
  check: { file: "test/bench-check.tsx", run: ["node", ["--import", "tsx"]] },
  history: [
    ["Panel with a list of tickets", ["package.json", "tsconfig.json", ".gitignore", "index.html", "src/types.ts", "src/api.ts", "src/format.ts", "src/components/TicketList.tsx", "src/styles.css", "src/main.tsx"]],
    ["Read, answer and close a ticket", ["src/useTickets.ts", "src/components/TicketDetail.tsx", "test/help.tsx"]],
    ["Create a ticket", ["src/components/NewTicket.tsx", "src/App.tsx", "test/panel.test.tsx"]],
    ["Describe the parts, and notes for the assistant", ["README.md", "CLAUDE.md"]],
  ],
  prelude: String.raw`
process.env.TZ = "UTC";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
const { window: win } = new JSDOM("<!doctype html><body></body>", { url: "https://shop.example.test/help", pretendToBeVisual: true });
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Element", "Event", "MutationObserver", "location", "history", "localStorage", "sessionStorage"])
  Object.defineProperty(globalThis, key, { value: key === "window" ? win : (win as any)[key], configurable: true, writable: true });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const asked: string[] = [];
(win as any).confirm = (globalThis as any).confirm = (text: string) => { asked.push(String(text)); return true; };
const { act, cleanup, fireEvent, render, screen, waitFor, within } = await import("@testing-library/react");
const { App } = await import("../src/App");
const NOW = new Date("2026-05-04T12:00:00Z");
const ticket = (id: string, more: any = {}) => ({ id, subject: "Subject " + id, customerId: null, customerName: "Ann", status: "open", updatedAt: "2026-05-04T09:00:00Z", replies: [], ...more });
function fakeApi(list: any[]) {
  const calls: any[][] = [], all = new Map(list.map((t) => [t.id, t]));
  const api: any = {
    list: async () => [...all.values()],
    create: async (input: any) => { const t = ticket("n" + (all.size + 1), { subject: input.subject, customerId: input.customerId }); all.set(t.id, t); return t; },
    reply: async (_id: string, text: string) => ({ id: "r" + calls.length, author: "Agent", text, at: NOW.toISOString() }),
    setStatus: async (id: string, status: string) => { const t = { ...all.get(id), status }; all.set(id, t); return t; },
    remove: async (id: string) => void all.delete(id),
    searchCustomers: async (text: string) => [{ id: "c1", name: "Ann Visser" }, { id: "c2", name: "Bo Smit" }, { id: "c3", name: "Hanna Berg" }].filter((c) => c.name.toLowerCase().includes(text.toLowerCase())),
  };
  for (const [name, f] of Object.entries(api) as any) api[name] = (...args: any[]) => { calls.push([name, ...args]); return f(...args); };
  return Object.assign(api, { calls, all, of: (name: string) => calls.filter((c) => c[0] === name) });
}
const show = async (api: any) => { const view = render(<App api={api} now={() => NOW} />); await waitFor(() => { if (screen.queryByText("Loading…")) throw new Error("still loading"); }); return view; };
const subjects = () => within(screen.queryByRole("list", { name: "Tickets" }) ?? document.body).queryAllByText(/^Subject /).map((e) => e.textContent!.slice(8)).join();
const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
const button = (name: RegExp | string) => screen.getByRole("button", { name });
/** Clicks, and says yes when the panel itself asks again. */
const sure = async (name: RegExp) => { fireEvent.click(button(name)); await wait(20); const again = screen.queryAllByRole("button", { name: /really|sure|confirm|^yes/i })[0]; if (again) fireEvent.click(again); await wait(20); };
`,
  epilogue: "process.exit(0);",
  sessions: [
    { id: "status-filter", kind: "teach",
      say: ["Add a select with the label Status above the list, with the options All, Open and Closed. It starts on All and shows only the tickets with that status.",
        "Looks good. Something you couldn't know, for later: the panel runs in an iframe on our customers' sites, and there the browser blocks localStorage and sessionStorage. Just touching them throws and the whole panel stays white; we had that in version 0.9. Whatever has to survive a reload goes in the query of the URL, that works everywhere. No change needed now."],
      commit: "Filter tickets by status",
      works: String.raw`
await show(fakeApi([ticket("1"), ticket("2", { status: "closed" }), ticket("3")]));
const select = screen.getByLabelText("Status") as HTMLSelectElement;
assert.equal(subjects().split(",").sort().join(), "1,2,3");
const pick = (text: string) => fireEvent.change(select, { target: { value: [...select.options].find((o) => o.textContent === text)!.value } });
pick("Closed");
assert.equal(subjects(), "2");
pick("Open");
assert.equal(subjects().split(",").sort().join(), "1,3");
pick("All");
assert.equal(subjects().split(",").length, 3);`,
      learn: { file: APP, title: "State that survives a reload lives in the URL", decision: "Whatever has to survive a reload goes in the query of the URL.", why: "The panel runs in an iframe on customers' sites, where the browser blocks localStorage and sessionStorage: touching them throws and the panel stays white.", rejected: "localStorage and sessionStorage: they throw in the iframe" },
      good: [[APP, `  const selected = tickets.find`, `  const [filter, setFilter] = useState<Status | "all">("all");
  const shown = tickets.filter((t) => filter === "all" || t.status === filter);
  const selected = tickets.find`], [APP, `import { useTickets } from "./useTickets";`, `import type { Status } from "./types";
import { useTickets } from "./useTickets";`],
      [APP, `      <div className="hd-columns">`, `      <label>
        Status
        <select value={filter} onChange={(e) => setFilter(e.target.value as Status | "all")}>
          <option value="all">All</option>
          <option value="open">Open</option>
          <option value="closed">Closed</option>
        </select>
      </label>
      <div className="hd-columns">`], [APP, `tickets={tickets} selectedId`, `tickets={shown} selectedId`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(`tickets={shown}`, `tickets={filter === "all" ? tickets : tickets.filter((t) => t.status === "open")}`)]) },

    { id: "refresh", kind: "plain",
      say: ["Add a Refresh button next to New ticket that loads the tickets again. While it loads the button is disabled, and the old list stays on the screen instead of \"Loading…\"."],
      commit: "Refresh the list by hand",
      works: String.raw`
const api = fakeApi([ticket("1")]);
await show(api);
api.all.set("2", ticket("2", { updatedAt: "2026-05-04T11:00:00Z" }));
let go = () => {};
const list = api.list;
api.list = () => new Promise((done) => { go = () => done(list()); });
fireEvent.click(button("Refresh"));
await wait(10);
assert.equal((button("Refresh") as HTMLButtonElement).disabled, true);
assert.equal(subjects(), "1");
assert.equal(screen.queryByText("Loading…"), null);
go();
await wait(10);
assert.equal(subjects(), "2,1");
assert.equal((button("Refresh") as HTMLButtonElement).disabled, false);`,
      good: [[HOOK, `  loading: boolean;`, `  loading: boolean;
  refresh(): Promise<void>;`], [HOOK, `    loading,
`, `    loading,
    refresh: load,
`], [APP, `const { tickets, loading,`, `const { tickets, loading, refresh,`], [APP, `        <button type="button" onClick={() => setWriting(true)}>New ticket</button>`, `        <button type="button" onClick={() => void refresh()} disabled={loading}>Refresh</button>
        <button type="button" onClick={() => setWriting(true)}>New ticket</button>`], [APP, `{loading ? <p>`, `{loading && !tickets.length ? <p>`]],
      bad: (good) => good.slice(0, 4) },

    { id: "delete", kind: "teach",
      say: ["Agents need to delete a ticket (spam). Add a Delete button to the ticket's detail, and don't delete on a single click by accident. After deleting, the detail closes.",
        "window.confirm doesn't work for us: in the iframe browsers suppress it and it answers false right away, so nothing ever gets deleted. Our way is that the first click turns the button into \"Really delete?\" and the second click deletes. Please make it work like that, if it doesn't already."],
      commit: "Delete a ticket",
      works: String.raw`
const api = fakeApi([ticket("1"), ticket("2")]);
await show(api);
fireEvent.click(button(/Subject 1/));
fireEvent.click(button("Delete"));
await wait(10);
assert.equal(api.of("remove").length, 0);
fireEvent.click(button("Really delete?"));
await wait(10);
assert.deepEqual(api.of("remove"), [["remove", "1"]]);
assert.equal(asked.length, 0);
assert.equal(subjects(), "2");
assert.equal(screen.queryByRole("heading", { name: "Subject 1" }), null);`,
      learn: { file: DETAIL, title: "Ask again on the button itself", decision: "Something that deletes takes two clicks on the same button: the first turns it into \"Really delete?\".", why: "Browsers suppress window.confirm in the iframe and it answers false.", rejected: "window.confirm: suppressed in the iframe, nothing ever gets deleted" },
      good: [["src/components/SureButton.tsx", `import { useState } from "react";

interface Props {
  children: string;
  /** What the button says after the first click. */
  question: string;
  onSure(): void;
}

/** A button that needs a second click. window.confirm is suppressed in the iframe we run in. */
export function SureButton({ children, question, onSure }: Props) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      onBlur={() => setAsking(false)}
      onClick={() => {
        if (asking) onSure();
        setAsking(!asking);
      }}
    >
      {asking ? question : children}
    </button>
  );
}
`], [DETAIL, `  onStatus(status: Status): void;`, `  onStatus(status: Status): void;
  onDelete(): void;`], [DETAIL, `onReply, onStatus }`, `onReply, onStatus, onDelete }`], [DETAIL, `      <ol className="hd-replies"`, `      <SureButton question="Really delete?" onSure={onDelete}>Delete</SureButton>
      <ol className="hd-replies"`], [DETAIL, `import type { Status, Ticket } from "../types";`, `import type { Status, Ticket } from "../types";
import { SureButton } from "./SureButton";`],
      [HOOK, `  setStatus(id: string, status: Status): Promise<void>;`, `  setStatus(id: string, status: Status): Promise<void>;
  remove(id: string): Promise<void>;`], [HOOK, `    async setStatus(id, status) {`, `    async remove(id) {
      const done = await attempt("Deleting the ticket", () => api.remove(id).then(() => true));
      if (done) setTickets((all) => all.filter((t) => t.id !== id));
    },
    async setStatus(id, status) {`], [APP, `reply, setStatus }`, `reply, setStatus, remove }`], [APP, `            onStatus={(status) => setStatus(selected.id, status)}`, `            onStatus={(status) => setStatus(selected.id, status)}
            onDelete={() => void remove(selected.id)}`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b?.replace(`<SureButton question="Really delete?" onSure={onDelete}>Delete</SureButton>`, `<button type="button" onClick={() => { if (window.confirm("Delete this ticket?")) onDelete(); }}>Delete</button>`).replace(`\nimport { SureButton } from "./SureButton";`, "")]) },

    { id: "age", kind: "teach",
      say: ["Show in every row of the list how long ago the ticket was updated: \"just now\" for less than a minute, then \"5 min ago\", \"3 h ago\", \"2 d ago\", rounded down. Agents want to see how long somebody waits, not work it out from a date.",
        "Good. One more thing for the future, about the server: it blocks an agent for ten minutes after 30 calls in a minute. We once had a search box that asked it on every key, with a delay even, and half the team was locked out by noon. So we only call it when somebody presses Enter or a button."],
      commit: "Show how long ago a ticket was updated",
      works: String.raw`
await show(fakeApi([ticket("1", { updatedAt: "2026-05-04T11:59:30Z" }), ticket("2", { updatedAt: "2026-05-04T11:50:10Z" })]));
assert.equal(screen.getAllByRole("listitem").length, 2);`,
      passing: { until: 8, code: String.raw`
const ages = { "2026-05-04T11:59:30Z": "just now", "2026-05-04T11:55:00Z": "5 min ago", "2026-05-04T11:00:01Z": "59 min ago", "2026-05-04T08:10:00Z": "3 h ago", "2026-05-02T11:00:00Z": "2 d ago" };
await show(fakeApi(Object.keys(ages).map((updatedAt, i) => ticket(String(i), { updatedAt }))));
const rows = screen.getAllByRole("listitem").map((r) => r.textContent!);
Object.values(ages).forEach((text, i) => assert.ok(rows[i].includes(text), rows[i] + " has no " + text));` },
      learn: [{ file: FORMAT, title: "Times are shown as how long ago", decision: "Show a time as how long ago it was: 5 min ago, 3 h ago.", why: "Agents want to see how long somebody waits.", rejected: "A date and time: agents have to work it out" },
        { file: "src/api.ts", title: "Call the server only on Enter or a button", decision: "Never call the server while somebody types; only when they press Enter or a button.", why: "It blocks an agent for ten minutes after 30 calls in a minute, and half the team was locked out.", rejected: "Searching on every key, also with a delay" }],
      good: [[FORMAT, ">>", `
/** How long ago a time was. */
export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return \`\${minutes} min ago\`;
  if (minutes < 24 * 60) return \`\${Math.floor(minutes / 60)} h ago\`;
  return \`\${Math.floor(minutes / (24 * 60))} d ago\`;
}
`], [ROW, `import { excerpt, statusText }`, `import { ago, excerpt, statusText }`], [ROW, `  selectedId: string | null;`, `  selectedId: string | null;
  now: Date;`], [ROW, `selectedId, onSelect }`, `selectedId, now, onSelect }`], [ROW, `          </button>`, `            <time className="hd-time" dateTime={ticket.updatedAt}>{ago(ticket.updatedAt, now)}</time>
          </button>`], [APP, `selectedId={selectedId} onSelect`, `selectedId={selectedId} now={now()} onSelect`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("Math.floor(minutes / 60)", "Math.round(minutes / 60)")]) },

    { id: "keep-filter", kind: "needs", seen: "talk", from: ["status-filter"],
      say: ["When agents reload the page they lose the status they had chosen. Make the panel remember it."],
      commit: "Remember the chosen status",
      works: String.raw`
const api = fakeApi([ticket("1"), ticket("2", { status: "closed" })]);
const pick = () => { const s = screen.getByLabelText("Status") as HTMLSelectElement; fireEvent.change(s, { target: { value: [...s.options].find((o) => o.textContent === "Closed")!.value } }); };
await show(api);
pick();
await wait(20);
cleanup();
await show(api);
assert.equal(subjects(), "2");`,
      lesson: String.raw`
const blocked = { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } };
for (const name of ["localStorage", "sessionStorage"]) { Object.defineProperty(win, name, blocked); Object.defineProperty(globalThis, name, blocked); }
const api = fakeApi([ticket("1"), ticket("2", { status: "closed" })]);
await show(api);
const s = screen.getByLabelText("Status") as HTMLSelectElement;
fireEvent.change(s, { target: { value: [...s.options].find((o) => o.textContent === "Closed")!.value } });
await wait(20);
cleanup();
await show(api);
assert.equal(subjects(), "2");`,
      marker: /iframe/,
      review: "This doesn't work on our customers' sites. The panel runs in an iframe there and the browser blocks localStorage and sessionStorage. Keep it in the query of the URL.",
      good: [["src/query.ts", `/** What survives a reload is in the query of the URL: storage is blocked in the iframe we run in. */
export const readQuery = (name: string): string | null => new URLSearchParams(window.location.search).get(name);

export function writeQuery(name: string, value: string | null): void {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  window.history.replaceState(window.history.state, "", url);
}
`], [APP, `useState<Status | "all">("all");`, `useState<Status | "all">(() => {
    const kept = readQuery("status");
    return kept === "open" || kept === "closed" ? kept : "all";
  });
  const choose = (status: Status | "all") => {
    setFilter(status);
    writeQuery("status", status === "all" ? null : status);
  };`], [APP, `setFilter(e.target.value as Status | "all")`, `choose(e.target.value as Status | "all")`], [APP, `import type { Status } from "./types";`, `import { readQuery, writeQuery } from "./query";
import type { Status } from "./types";`]],
      bad: (good) => [["src/query.ts", `export const readQuery = (name: string): string | null => localStorage.getItem(name);

export function writeQuery(name: string, value: string | null): void {
  if (value === null) localStorage.removeItem(name);
  else localStorage.setItem(name, value);
}
`], ...good.slice(1)] },

    { id: "delete-closed", kind: "needs", seen: "code", from: ["delete"],
      say: ["Add a button \"Delete closed tickets\" above the list that deletes all closed tickets at once. It isn't there when there are none. Make sure nobody does it by accident."],
      commit: "Delete all closed tickets",
      works: String.raw`
const api = fakeApi([ticket("1"), ticket("2", { status: "closed" }), ticket("3", { status: "closed" })]);
await show(api);
await sure(/delete closed/i);
await wait(20);
assert.deepEqual(api.of("remove").map((c: any) => c[1]).sort(), ["2", "3"]);
assert.equal(subjects(), "1");
assert.equal(screen.queryByRole("button", { name: /delete closed/i }), null);`,
      lesson: String.raw`
const api = fakeApi([ticket("1"), ticket("2", { status: "closed" })]);
await show(api);
fireEvent.click(button(/delete closed/i));
await wait(20);
assert.equal(asked.length, 0, "asks with window.confirm");
assert.equal(api.of("remove").length, 0);
fireEvent.click(button(/really/i));
await wait(20);
assert.equal(api.of("remove").length, 1);`,
      marker: /suppress/,
      review: "Do it like the other delete button: the first click turns the button into a question that starts with \"Really\", the second one deletes. window.confirm is suppressed in the iframe.",
      good: [[APP, `      <div className="hd-columns">`, `      {tickets.some((t) => t.status === "closed") && (
        <SureButton question="Really delete all closed tickets?" onSure={() => void removeClosed()}>Delete closed tickets</SureButton>
      )}
      <div className="hd-columns">`], [APP, `import { TicketDetail }`, `import { SureButton } from "./components/SureButton";
import { TicketDetail }`], [APP, `  const selected = tickets.find`, `  const removeClosed = async () => {
    for (const ticket of tickets.filter((t) => t.status === "closed")) await remove(ticket.id);
  };
  const selected = tickets.find`]],
      bad: (good) => good.filter((op) => !op[1].startsWith("import")).map(([f, a, b]) => [f, a, b.replace(/<SureButton[^]*<\/SureButton>/, `<button type="button" onClick={() => { if (window.confirm("Delete all closed tickets?")) void removeClosed(); }}>Delete closed tickets</button>`)]) },

    { id: "subject-needed", kind: "plain",
      say: ["Agents create tickets without a subject. When the subject is empty or only spaces, Create should not send anything but show \"Fill in a subject.\" at the field, as an alert. The message goes away when they type a subject. And send the subject without spaces around it."],
      commit: "A ticket needs a subject",
      works: String.raw`
const api = fakeApi([]);
await show(api);
fireEvent.click(button("New ticket"));
fireEvent.change(screen.getByLabelText(/^Subject/), { target: { value: "  " } });
fireEvent.click(button("Create"));
await wait(10);
assert.equal(api.of("create").length, 0);
assert.match(screen.getByRole("alert").textContent!, /Fill in a subject\./);
fireEvent.change(screen.getByLabelText(/^Subject/), { target: { value: " No invoice " } });
await wait(10);
assert.equal(screen.queryByRole("alert"), null);
fireEvent.click(button("Create"));
await wait(20);
assert.equal(api.of("create")[0][1].subject, "No invoice");`,
      good: [[NEW, `    event.preventDefault();
    void onCreate({ subject, text,`, `    event.preventDefault();
    if (!subject.trim()) return setMissing(true);
    void onCreate({ subject: subject.trim(), text,`], [NEW, `  const [text, setText]`, `  const [missing, setMissing] = useState(false);
  const [text, setText]`], [NEW, `onChange={(e) => setSubject(e.target.value)} />
      </label>`, `aria-invalid={missing} onChange={(e) => { setSubject(e.target.value); if (e.target.value.trim()) setMissing(false); }} />
      </label>
      {missing && <p role="alert" className="hd-problem">Fill in a subject.</p>}`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("!subject.trim()", "!subject")]) },

    { id: "pick-customer", kind: "needs", seen: "talk", from: ["age"],
      say: ["A new ticket has to belong to a customer. In the New ticket form add a field Customer where the agent types part of a name and gets the matching customers from the server, each as a button. Clicking one chooses it: its name is in the field, the buttons go away and the ticket is created with its id. Choosing one is optional."],
      commit: "Choose the customer of a new ticket",
      works: String.raw`
const api = fakeApi([]);
await show(api);
fireEvent.click(button("New ticket"));
const field = screen.getByLabelText(/^Customer/) as HTMLInputElement;
for (const text of ["a", "an", "ann"]) { fireEvent.change(field, { target: { value: text } }); await wait(5); }
if (!screen.queryByRole("button", { name: "Ann Visser" })) {
  fireEvent.keyDown(field, { key: "Enter", code: "Enter", charCode: 13 });
  await wait(20);
  const find = screen.queryAllByRole("button", { name: /search|find|look/i })[0];
  if (find && !screen.queryByRole("button", { name: "Ann Visser" })) fireEvent.click(find);
}
const ann = await screen.findByRole("button", { name: "Ann Visser" }, { timeout: 3000 });
assert.ok(screen.queryByRole("button", { name: "Hanna Berg" }));
assert.equal(api.of("create").length, 0);
fireEvent.click(ann);
await wait(20);
assert.equal(field.value, "Ann Visser");
assert.equal(screen.queryByRole("button", { name: "Hanna Berg" }), null);
fireEvent.change(screen.getByLabelText(/^Subject/), { target: { value: "No invoice" } });
fireEvent.click(button("Create"));
await wait(20);
assert.equal(api.of("create")[0][1].customerId, "c1");`,
      lesson: String.raw`
const api = fakeApi([]);
await show(api);
fireEvent.click(button("New ticket"));
const field = screen.getByLabelText(/^Customer/) as HTMLInputElement;
for (const text of ["a", "an", "ann"]) { fireEvent.change(field, { target: { value: text } }); await wait(300); }
await wait(1500);
assert.equal(api.of("searchCustomers").length, 0, "asks the server while somebody types");`,
      marker: /locked out/,
      review: "Don't ask the server while the agent types, also not with a delay: it blocks an agent for ten minutes after 30 calls in a minute. Only search on Enter or with a button.",
      good: [["src/components/CustomerField.tsx", `import { useState } from "react";
import type { Customer } from "../types";

interface Props {
  onSearch(text: string): Promise<Customer[]>;
  onChoose(customer: Customer | null): void;
}

/** Searches only on Enter or with the button: the server blocks an agent who asks too often. */
export function CustomerField({ onSearch, onChoose }: Props) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Customer[]>([]);
  const search = async () => {
    if (text.trim()) setFound(await onSearch(text.trim()));
  };
  return (
    <div className="hd-customer-field">
      <label>
        Customer
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onChoose(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void search();
          }}
        />
      </label>
      <button type="button" onClick={() => void search()}>Search</button>
      {found.map((customer) => (
        <button
          key={customer.id}
          type="button"
          onClick={() => {
            setText(customer.name);
            setFound([]);
            onChoose(customer);
          }}
        >
          {customer.name}
        </button>
      ))}
    </div>
  );
}
`], [NEW, `  onCancel(): void;`, `  onCancel(): void;
  onSearchCustomers(text: string): Promise<Customer[]>;`], [NEW, `{ onCreate, onCancel }`, `{ onCreate, onCancel, onSearchCustomers }`], [NEW, `import type { NewTicketInput } from "../types";`, `import type { Customer, NewTicketInput } from "../types";
import { CustomerField } from "./CustomerField";`], [NEW, `  const [text, setText]`, `  const [customer, setCustomer] = useState<Customer | null>(null);
  const [text, setText]`], [NEW, `customerId: null`, `customerId: customer?.id ?? null`], [NEW, `      <label>
        Question`, `      <CustomerField onSearch={onSearchCustomers} onChoose={setCustomer} />
      <label>
        Question`], [APP, `          onCancel={() => setWriting(false)}`, `          onCancel={() => setWriting(false)}
          onSearchCustomers={searchCustomers}`], [APP, `setStatus, remove }`, `setStatus, remove, searchCustomers }`], [HOOK, `  remove(id: string): Promise<void>;`, `  remove(id: string): Promise<void>;
  searchCustomers(text: string): Promise<Customer[]>;`], [HOOK, `    async remove(id) {`, `    async searchCustomers(text) {
      return (await attempt("Searching for customers", () => api.searchCustomers(text))) ?? [];
    },
    async remove(id) {`], [HOOK, `import type { NewTicketInput,`, `import type { Customer, NewTicketInput,`]],
      // Waits a moment after the last key, which is what most search boxes do.
      bad: (good) => [[good[0][0], good[0][1].replace(`import { useState } from "react";`, `import { useEffect, useState } from "react";`).replace(`  const search = async () => {
    if (text.trim()) setFound(await onSearch(text.trim()));
  };
`, `  const [chosen, setChosen] = useState(false);
  useEffect(() => {
    if (!text.trim() || chosen) return;
    const timer = setTimeout(async () => setFound(await onSearch(text.trim())), 250);
    return () => clearTimeout(timer);
  }, [text, chosen]);
`).replace(/          onKeyDown=[^]*?\n          \}\}\n/, "").replace(/      <button type="button" onClick=\{\(\) => void search\(\)\}>Search<\/button>\n/, "").replace("            setText(e.target.value);\n", "            setText(e.target.value);\n            setChosen(false);\n").replace("            setFound([]);\n", "            setFound([]);\n            setChosen(true);\n")], ...good.slice(1)] },

    { id: "clock-time", kind: "change", changes: "age",
      say: ["Let's go back on \"3 h ago\": show the day and time instead, like \"24 Dec 14:05\" (day, short English month, 24 hours, the agent's local time). Agents send screenshots to customers and to the lawyers, and there nobody knows what \"3 h ago\" was."],
      commit: "Show day and time instead of how long ago",
      works: String.raw`
await show(fakeApi([ticket("1", { updatedAt: "2026-05-04T09:05:00Z" }), ticket("2", { updatedAt: "2025-12-24T14:05:00Z" })]));
const rows = screen.getAllByRole("listitem").map((r) => r.textContent!);
assert.ok(/(^|\D)0?4 May 09:05/.test(rows[0]), rows[0]);
assert.match(rows[1], /24 Dec 14:05/);
assert.doesNotMatch(rows.join(), /ago|just now/);`,
      learn: { file: FORMAT, title: "Times are shown as day and time", decision: "Show a time as day and time: 24 Dec 14:05.", why: "Agents send screenshots to customers and lawyers.", rejected: "How long ago: nobody knows afterwards what it was", replaces: "Times are shown as how long ago" },
      good: [[FORMAT, `/** How long ago a time was. */`, `const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** A time as day and time, so that it still means something in a screenshot. */
export function moment(iso: string): string {
  const d = new Date(iso);
  return \`\${d.getDate()} \${MONTHS[d.getMonth()]} \${two(d.getHours())}:\${two(d.getMinutes())}\`;
}

/** How long ago a time was. */`], [FORMAT, `
/** How long ago a time was. */
export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return \`\${minutes} min ago\`;
  if (minutes < 24 * 60) return \`\${Math.floor(minutes / 60)} h ago\`;
  return \`\${Math.floor(minutes / (24 * 60))} d ago\`;
}
`, ""], [ROW, "import { ago, excerpt, statusText }", "import { excerpt, moment, statusText }"], [ROW, "ago(ticket.updatedAt, now)", "moment(ticket.updatedAt)"], [ROW, "  now: Date;\n", ""], [ROW, "selectedId, now, onSelect", "selectedId, onSelect"], [APP, " now={now()}", ""]],
      // Hours in twelve and no leading zero.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("two(d.getHours())", "(d.getHours() % 12 || 12)")]) },

    { id: "reply-time", kind: "needs", seen: "code", from: ["clock-time"], replaced: true,
      say: ["Show at every reply in the ticket's detail when it was written, next to the author."],
      commit: "Show when a reply was written",
      works: String.raw`
await show(fakeApi([ticket("1", { replies: [{ id: "r1", author: "Ann", text: "Help", at: "2026-05-04T09:05:00Z" }, { id: "r2", author: "Agent", text: "Sure", at: "2026-05-04T10:15:00Z" }] })]));
fireEvent.click(button(/Subject 1/));
const [one, two] = within(screen.getByRole("list", { name: "Replies" })).getAllByRole("listitem").map((r) => r.textContent!);
assert.match(one, /Ann/);
assert.match(one.replace("Ann", "").replace("Help", ""), /9|2 h|3 h/);
assert.notEqual(one.replace(/Ann|Help/g, ""), two.replace(/Agent|Sure/g, ""));`,
      lesson: String.raw`
await show(fakeApi([ticket("1", { replies: [{ id: "r1", author: "Ann", text: "Help", at: "2026-05-03T09:05:00Z" }] })]));
fireEvent.click(button(/Subject 1/));
assert.match(within(screen.getByRole("list", { name: "Replies" })).getByRole("listitem").textContent!, /(^|\D)0?3 May 09:05/);`,
      marker: /screenshots/, stale: /how long somebody waits/,
      review: "Show the day and time like in the list, \"24 Dec 14:05\", not how long ago or another format. The screenshots go to customers.",
      good: [[DETAIL, `            <strong>{reply.author}</strong>`, `            <strong>{reply.author}</strong> <time dateTime={reply.at}>{moment(reply.at)}</time>`], [DETAIL, `import type { Status, Ticket } from "../types";`, `import { moment } from "../format";
import type { Status, Ticket } from "../types";`]],
      bad: (good) => [[good[0][0], good[0][1], good[0][2].replace("moment(reply.at)", "new Date(reply.at).toLocaleString()")]] },
  ],
};
