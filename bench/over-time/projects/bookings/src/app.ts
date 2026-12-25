import type { IncomingMessage, ServerResponse } from "node:http";
import { config } from "./config.ts";
import { HttpError, badRequest, notFound } from "./errors.ts";
import { log } from "./log.ts";
import type { Mailer } from "./mail.ts";
import { Router, type Response } from "./router.ts";
import { bookingRoutes } from "./routes/bookings.ts";
import { memberRoutes } from "./routes/members.ts";
import { roomRoutes } from "./routes/rooms.ts";
import type { Store } from "./store.ts";
import type { Clock, Member } from "./types.ts";

export interface Deps {
  store: Store;
  clock: Clock;
  mail: Mailer;
}

/** The request listener for node:http. Production runs several copies of it next to each other. */
export function createApp(deps: Deps) {
  const router = new Router();
  router.add("GET", "/health", () => ({ status: 200, body: { ok: true } }));
  roomRoutes(router);
  memberRoutes(router);
  bookingRoutes(router);

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = performance.now();
    let answer: Response;
    try {
      const url = new URL(req.url ?? "/", "http://local");
      const method = req.method ?? "GET";
      const found = router.find(method, url.pathname);
      if ("allowed" in found) {
        if (!found.allowed.length) throw notFound("page");
        throw new HttpError(405, "method_not_allowed", `Use ${found.allowed.join(" or ")}`);
      }
      const id = req.headers["x-member"];
      const member = typeof id === "string" ? await deps.store.get<Member>("members", id) : undefined;
      const body = method === "GET" || method === "DELETE" ? undefined : await readJson(req);
      answer = await found.handler({ method, path: url.pathname, params: found.params, query: url.searchParams, body, member }, deps);
    } catch (e) {
      if (!(e instanceof HttpError)) log("error", "request failed", { error: String(e) });
      const known = e instanceof HttpError ? e : new HttpError(500, "internal", "Something went wrong");
      answer = { status: known.status, body: { error: { code: known.code, message: known.message } } };
    }
    if (answer.text) res.writeHead(answer.status, { "content-type": answer.text.type }).end(answer.text.content);
    else if (answer.body === undefined) res.writeHead(answer.status).end();
    else res.writeHead(answer.status, { "content-type": "application/json" }).end(JSON.stringify(answer.body));
    log("debug", "request", { method: req.method, path: req.url, status: answer.status, ms: Math.round(performance.now() - started) });
  };
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > config.maxBody) throw new HttpError(413, "too_large", "The body is too large");
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw badRequest("The body is not JSON");
  }
}
