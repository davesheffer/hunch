import { useState, type FormEvent } from "react";
import type { NewTicketInput } from "../types";

interface Props {
  onCreate(input: NewTicketInput): Promise<void>;
  onCancel(): void;
}

export function NewTicket({ onCreate, onCancel }: Props) {
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    void onCreate({ subject, text, customerId: null });
  }

  return (
    <form className="hd-new" aria-label="New ticket" onSubmit={submit}>
      <label>
        Subject
        <input value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label>
        Question
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} />
      </label>
      <button type="submit">Create</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </form>
  );
}
