import { useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import type { NewTicketInput, Status, Ticket } from "./types";

export interface Tickets {
  tickets: Ticket[];
  loading: boolean;
  /** What went wrong last, for the agent to read. */
  problem: string | null;
  create(input: NewTicketInput): Promise<Ticket | null>;
  reply(id: string, text: string): Promise<boolean>;
  setStatus(id: string, status: Status): Promise<void>;
}

const newestFirst = (a: Ticket, b: Ticket) => b.updatedAt.localeCompare(a.updatedAt);

export function useTickets(api: Api, now: () => Date): Tickets {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTickets((await api.list()).sort(newestFirst));
      setProblem(null);
    } catch {
      setProblem("The tickets could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, and tells the agent when it failed. */
  async function attempt<T>(what: string, change: () => Promise<T>): Promise<T | null> {
    try {
      const result = await change();
      setProblem(null);
      return result;
    } catch {
      setProblem(`${what} did not work. Try again.`);
      return null;
    }
  }

  const put = (ticket: Ticket) => setTickets((all) => [ticket, ...all.filter((t) => t.id !== ticket.id)].sort(newestFirst));

  return {
    tickets,
    loading,
    problem,
    async create(input) {
      const ticket = await attempt("Creating the ticket", () => api.create(input));
      if (ticket) put(ticket);
      return ticket;
    },
    async reply(id, text) {
      const reply = await attempt("Sending the reply", () => api.reply(id, text));
      const ticket = tickets.find((t) => t.id === id);
      if (reply && ticket) put({ ...ticket, replies: [...ticket.replies, reply], updatedAt: now().toISOString() });
      return reply !== null;
    },
    async setStatus(id, status) {
      const ticket = await attempt("Changing the status", () => api.setStatus(id, status));
      if (ticket) put(ticket);
    },
  };
}
