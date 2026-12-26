import { useState } from "react";
import type { Api } from "./api";
import { NewTicket } from "./components/NewTicket";
import { TicketDetail } from "./components/TicketDetail";
import { TicketList } from "./components/TicketList";
import { useTickets } from "./useTickets";

interface Props {
  api: Api;
  now?: () => Date;
}

const systemTime = () => new Date();

export function App({ api, now = systemTime }: Props) {
  const { tickets, loading, problem, create, reply, setStatus } = useTickets(api, now);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const selected = tickets.find((t) => t.id === selectedId) ?? null;

  return (
    <div className="hd-panel">
      <header className="hd-header">
        <h1>Tickets</h1>
        <button type="button" onClick={() => setWriting(true)}>New ticket</button>
      </header>
      {problem && <p role="alert" className="hd-problem">{problem}</p>}
      {writing && (
        <NewTicket
          onCancel={() => setWriting(false)}
          onCreate={async (input) => {
            const ticket = await create(input);
            if (!ticket) return;
            setWriting(false);
            setSelectedId(ticket.id);
          }}
        />
      )}
      <div className="hd-columns">
        {loading ? <p>Loading…</p> : <TicketList tickets={tickets} selectedId={selectedId} onSelect={setSelectedId} />}
        {selected && (
          <TicketDetail
            key={selected.id}
            ticket={selected}
            onReply={(text) => reply(selected.id, text)}
            onStatus={(status) => setStatus(selected.id, status)}
          />
        )}
      </div>
    </div>
  );
}
