/** The host's hooks, answered by the server that already runs instead of a process for each.
 *
 *  The answer is that of `hunch hook`, from the same handler: this server speaks over its stdout and
 *  serves other calls meanwhile, so the handler never runs in here but in the hook daemon or, with
 *  none up, in a `hunch hook` process, which starts one. The hook must never cost the user anything:
 *  whatever goes wrong, the answer is "{}", nothing to say. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { askHookDaemon, hookDaemonEnabled } from "../cli/hookDaemon.js";
import { markerFor } from "../cli/optOutGate.js";
import { findRoot, isDir, realpathNorm } from "../core/paths.js";
import { dropStandIn, hasStandIn, noteServerHeard, SERVER_HOOKS } from "../integrations/serverHooks.js";

const NOTHING = "{}";
const LIMIT_MS = 50_000;
/** Hooks of parallel tool calls come at once and the daemon runs one at a time. Past this, one that waits goes ahead. */
const TURN_MS = 1_000;
const JSON_FIELDS = new Set(["tool_input", "tool_response"]);

/** The event as `hunch hook` reads it, or null when it isn't one that comes this way. The host's
 *  template gives strings: objects as JSON, and "" for a field the event doesn't have. */
export function hookPayload(args: Record<string, unknown>): Record<string, unknown> | null {
  const event = String(args.hook_event_name ?? "");
  // A question's answer can be the user's signature: only the host's own command brings it.
  if (!Object.hasOwn(SERVER_HOOKS, event) || args.tool_name === "AskUserQuestion") return null;
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(args)) {
    if (value === "" || value === undefined || value === null || value === `\${${name}}`) continue;
    out[name] = name === "is_interrupt" ? value === true || value === "true" : value;
    if (!JSON_FIELDS.has(name) || typeof value !== "string") continue;
    try { const parsed: unknown = JSON.parse(value); if (parsed && typeof parsed === "object") out[name] = parsed; } catch { /* plain text */ }
  }
  return out;
}

/** `hunch hook` as a process, as the host would run it. */
function runHook(payload: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<string> {
  const js = fileURLToPath(new URL("../cli/index.js", import.meta.url));
  const entry = existsSync(js) ? js : js.replace(/\.js$/, ".ts");
  return new Promise((done) => {
    const child = spawn(process.execPath, [...process.execArgv, entry, "hook"], { cwd, env, signal, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.on("error", () => done(""));
    child.on("close", (code) => done(code === 0 ? out : ""));
    child.stdin.on("error", () => { /* it ended without reading */ });
    child.stdin.end(payload);
  });
}

let last: Promise<unknown> = Promise.resolve();

/** `started`: the project this server was started for. */
export async function answerHook(args: Record<string, unknown>, started: string): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  const stop = new AbortController();
  try {
    const event = hookPayload(args);
    if (!event) return NOTHING;
    const project = process.env.CLAUDE_PROJECT_DIR || started;
    const cwd = realpathNorm(typeof event.cwd === "string" && isDir(event.cwd) ? event.cwd : started);
    if (markerFor(cwd)) return NOTHING;
    if (typeof event.session_id === "string") noteServerHeard(event.session_id);
    // The commands that stood in for this server answer this one. From the next one on it is heard again.
    if (hasStandIn(project)) { dropStandIn(project); return NOTHING; }
    const env = { ...process.env, CLAUDE_PROJECT_DIR: project }, payload = JSON.stringify(event);
    const before = last;
    const run = (async (): Promise<string> => {
      await Promise.race([before, new Promise((ok) => setTimeout(ok, TURN_MS).unref())]);
      const reply = hookDaemonEnabled(env, findRoot(cwd)) ? await askHookDaemon("claude", payload, { cwd, env }) : null;
      if (reply) return reply.exitCode === 0 ? reply.stdout : "";
      return stop.signal.aborted ? "" : runHook(payload, cwd, env, stop.signal);
    })();
    last = run.catch(() => "");
    const said = (await Promise.race([run, new Promise<string>((ok) => { timer = setTimeout(() => ok(""), LIMIT_MS); })])).trim();
    const answer: unknown = said ? JSON.parse(said) : null;
    return answer && typeof answer === "object" ? said : NOTHING;
  } catch { return NOTHING; } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
