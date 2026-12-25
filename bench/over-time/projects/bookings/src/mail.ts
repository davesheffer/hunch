import type { Store } from "./store.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  queue(mail: Mail): Promise<void>;
}

/** Mail waits in the store until the mail worker, a separate process, sends it. */
export function outbox(store: Store): Mailer {
  return {
    async queue(mail) {
      const n = await store.increment("mail");
      await store.put("outbox", { id: String(n), ...mail });
    },
  };
}
