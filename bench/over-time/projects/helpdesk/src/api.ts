import type { Customer, NewTicketInput, Reply, Status, Ticket } from "./types";

export interface Api {
  list(): Promise<Ticket[]>;
  create(input: NewTicketInput): Promise<Ticket>;
  reply(ticketId: string, text: string): Promise<Reply>;
  setStatus(ticketId: string, status: Status): Promise<Ticket>;
  remove(ticketId: string): Promise<void>;
  /** Customers whose name contains the text. */
  searchCustomers(text: string): Promise<Customer[]>;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export function httpApi(base: string, token: string): Api {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(base + path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new ApiError(response.status, `${method} ${path} answered ${response.status}`);
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  }
  const at = (id: string) => `/tickets/${encodeURIComponent(id)}`;
  return {
    list: () => call("GET", "/tickets"),
    create: (input) => call("POST", "/tickets", input),
    reply: (id, text) => call("POST", `${at(id)}/replies`, { text }),
    setStatus: (id, status) => call("PATCH", at(id), { status }),
    remove: (id) => call("DELETE", at(id)),
    searchCustomers: (text) => call("GET", `/customers?name=${encodeURIComponent(text)}`),
  };
}
