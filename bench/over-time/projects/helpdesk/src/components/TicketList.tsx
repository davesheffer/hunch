import { excerpt, statusText } from "../format";
import type { Ticket } from "../types";

interface Props {
  tickets: Ticket[];
  selectedId: string | null;
  onSelect(id: string): void;
}

export function TicketList({ tickets, selectedId, onSelect }: Props) {
  if (!tickets.length) return <p className="hd-empty">No tickets.</p>;
  return (
    <ul className="hd-list" aria-label="Tickets">
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <button type="button" className="hd-row" aria-current={ticket.id === selectedId} onClick={() => onSelect(ticket.id)}>
            <span className="hd-subject">{excerpt(ticket.subject)}</span>
            <span className="hd-customer">{ticket.customerName}</span>
            <span className={`hd-status hd-status-${ticket.status}`}>{statusText(ticket.status)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
