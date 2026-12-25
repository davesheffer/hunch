import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { outbox } from "../src/mail.ts";
import { seed } from "../src/seed.ts";
import { memoryStore, type Store } from "../src/store.ts";

export interface Answer {
  status: number;
  // eslint-disable-next-line
  body: any;
  type: string;
}

/** A running app with the seeded rooms and members, at a time a test can move. */
export async function start({ store, now = "2026-05-04T07:00:00.000Z" }: { store?: Store; now?: string } = {}) {
  const own = store ?? memoryStore();
  if (!store) await seed(own);
  const time = { now: new Date(now) };
  const server: Server = createServer(createApp({ store: own, clock: () => new Date(time.now), mail: outbox(own) }));
  await new Promise<void>((done) => server.listen(0, done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    store: own,
    time,
    async call(method: string, path: string, { as, body }: { as?: string; body?: unknown } = {}): Promise<Answer> {
      const r = await fetch(base + path, { method, headers: { ...(as ? { "x-member": as } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const content = await r.text();
      const type = r.headers.get("content-type") ?? "";
      return { status: r.status, type, body: type.includes("json") && content ? JSON.parse(content) : content };
    },
    stop: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}
