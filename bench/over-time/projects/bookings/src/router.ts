import type { Deps } from "./app.ts";
import type { Member } from "./types.ts";

export interface Request {
  method: string;
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  /** Who calls, or undefined for a caller who is not logged in. */
  member?: Member;
}

export interface Response {
  status: number;
  body?: unknown;
  /** Sent as it is, with this content type, instead of JSON. */
  text?: { type: string; content: string };
}

export type Handler = (request: Request, deps: Deps) => Promise<Response> | Response;

interface Route {
  method: string;
  parts: string[];
  handler: Handler;
}

export class Router {
  private routes: Route[] = [];

  add(method: string, path: string, handler: Handler): void {
    this.routes.push({ method, parts: path.split("/").filter(Boolean), handler });
  }

  /** The handler for a call, or which methods the path does have. */
  find(method: string, path: string): { handler: Handler; params: Record<string, string> } | { allowed: string[] } {
    const parts = path.split("/").filter(Boolean);
    const allowed: string[] = [];
    for (const route of this.routes) {
      const params = match(route.parts, parts);
      if (!params) continue;
      if (route.method === method) return { handler: route.handler, params };
      allowed.push(route.method);
    }
    return { allowed };
  }
}

function match(route: string[], path: string[]): Record<string, string> | null {
  if (route.length !== path.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of route.entries()) {
    if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(path[i]);
    else if (part !== path[i]) return null;
  }
  return params;
}
