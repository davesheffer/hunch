import { JSDOM } from "jsdom";

const { window } = new JSDOM("<!doctype html><body></body>", { url: "https://shop.example.test/help", pretendToBeVisual: true });
for (const key of ["window", "document", "navigator", "HTMLElement", "Node", "Element", "MutationObserver", "location", "history", "localStorage", "sessionStorage"]) {
  Object.defineProperty(globalThis, key, { value: key === "window" ? window : window[key as keyof typeof window], configurable: true, writable: true });
}
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const { cleanup, fireEvent, render, screen, waitFor, within } = await import("@testing-library/react");
const { App } = await import("../src/App");
import type { Api } from "../src/api";
import type { Ticket } from "../src/types";

export { cleanup, fireEvent, screen, waitFor, within };

export const NOW = new Date("2026-05-04T12:00:00Z");

export const ticket = (id: string, more: Partial<Ticket> = {}): Ticket => ({
  id, subject: `Subject ${id}`, customerId: null, customerName: "Ann", status: "open", updatedAt: "2026-05-04T09:00:00Z", replies: [], ...more,
});

/** An api that keeps tickets in memory and remembers what was called. */
export function fakeApi(tickets: Ticket[], replace: Partial<Api> = {}): Api & { calls: string[] } {
  const calls: string[] = [];
  const all = new Map(tickets.map((t) => [t.id, t]));
  const api: Api = {
    list: async () => [...all.values()],
    create: async (input) => {
      const made = ticket(`n${all.size + 1}`, { subject: input.subject, customerId: input.customerId, replies: [{ id: "r1", author: "Agent", text: input.text, at: NOW.toISOString() }] });
      all.set(made.id, made);
      return made;
    },
    reply: async (_id, text) => ({ id: `r${calls.length}`, author: "Agent", text, at: NOW.toISOString() }),
    setStatus: async (id, status) => {
      const changed = { ...all.get(id)!, status };
      all.set(id, changed);
      return changed;
    },
    remove: async (id) => void all.delete(id),
    searchCustomers: async (text) => [{ id: "c1", name: "Ann" }, { id: "c2", name: "Anton" }].filter((c) => c.name.toLowerCase().includes(text.toLowerCase())),
    ...replace,
  };
  const noted = Object.fromEntries(Object.entries(api).map(([name, f]) => [name, (...args: unknown[]) => {
    calls.push(`${name}(${args.map((a) => JSON.stringify(a)).join(", ")})`);
    return (f as (...a: unknown[]) => unknown)(...args);
  }]));
  return { ...(noted as unknown as Api), calls };
}

/** Shows the panel and waits until the tickets are there. */
export async function show(api: Api) {
  const view = render(<App api={api} now={() => NOW} />);
  await waitFor(() => { if (screen.queryByText("Loading…")) throw new Error("still loading"); });
  return view;
}
