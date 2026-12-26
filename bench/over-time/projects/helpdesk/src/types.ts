export type Status = "open" | "closed";

export interface Reply {
  id: string;
  author: string;
  text: string;
  /** ISO time. */
  at: string;
}

export interface Ticket {
  id: string;
  subject: string;
  customerId: string | null;
  customerName: string;
  status: Status;
  /** ISO time of the last change. */
  updatedAt: string;
  replies: Reply[];
}

export interface Customer {
  id: string;
  name: string;
}

export interface NewTicketInput {
  subject: string;
  customerId: string | null;
  text: string;
}
