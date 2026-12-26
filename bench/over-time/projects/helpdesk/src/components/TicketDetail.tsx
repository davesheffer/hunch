import { useState, type FormEvent } from "react";
import type { Status, Ticket } from "../types";

interface Props {
  ticket: Ticket;
  onReply(text: string): Promise<boolean>;
  onStatus(status: Status): void;
}

export function TicketDetail({ ticket, onReply, onStatus }: Props) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    if (await onReply(text.trim())) setText("");
    setSending(false);
  }

  return (
    <section className="hd-detail" aria-label={ticket.subject}>
      <h2>{ticket.subject}</h2>
      <p className="hd-customer">{ticket.customerName}</p>
      <button type="button" onClick={() => onStatus(ticket.status === "open" ? "closed" : "open")}>
        {ticket.status === "open" ? "Close ticket" : "Open again"}
      </button>
      <ol className="hd-replies" aria-label="Replies">
        {ticket.replies.map((reply) => (
          <li key={reply.id}>
            <strong>{reply.author}</strong>
            <p>{reply.text}</p>
          </li>
        ))}
      </ol>
      <form onSubmit={send}>
        <label>
          Your reply
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} />
        </label>
        <button type="submit" disabled={sending}>Send</button>
      </form>
    </section>
  );
}
