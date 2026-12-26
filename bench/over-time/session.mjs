// One conversation with Claude Code: messages in order, what they cost, and what was called.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export const TOOLS = ["Read", "Edit", "Write", "Glob", "Grep", "Bash", "mcp__hunch"];
const NOT_THE_ASSISTANT = /usage limit|limit reached|hit your (?:\w+ )?limit|rate.?limit|too many requests|overloaded|\b(?:429|500|502|503|504|529)\b|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network|socket hang up|fetch failed|connection (?:error|closed|reset|refused)|not logged in|please run \/login|invalid api key|authentication|oauth/i;
/** A run that ended for a reason that says nothing about the assistant. It is done again. */
export const isVoid = (failed) => NOT_THE_ASSISTANT.test(failed ?? "");
export const readLines = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
export const sum = (list) => list.reduce((a, b) => a + (b ?? 0), 0);

/** One person's conversation. `claude` is the program, `env` the person's environment, `mcp` a file with servers. */
export class Session {
  id = randomUUID();
  usd = 0;
  #reported = { usd: 0, out: 0 };
  #started = false;
  constructor({ root, env, claude, mcp, model, budget, minutes = 30 }) { Object.assign(this, { root, env, claude, mcp, model, budget, minutes }); }

  /** Sends a message and waits for the answer: { failed, answer, usd, turns, ms, tokens }. */
  async say(message) {
    const args = ["-p", message, "--output-format", "json", "--setting-sources", "project", "--strict-mcp-config", "--mcp-config", this.mcp ?? '{"mcpServers":{}}',
      "--permission-mode", "acceptEdits", "--allowedTools", TOOLS.join(","), "--disallowedTools", "WebFetch,WebSearch,Task,Agent", this.#started ? "--resume" : "--session-id", this.id, "--max-budget-usd", String(Math.max(0.05, this.budget - this.usd).toFixed(2))];
    if (this.model) args.push("--model", this.model);
    const { out, err, late } = await run(this.claude, args, { cwd: this.root, env: this.env, timeout: this.minutes * 60_000 });
    let r;
    try { r = JSON.parse(out); } catch { return { failed: late ? `took more than ${this.minutes} minutes` : (err || out || "no output").slice(0, 400), usd: 0, turns: 0, ms: 0 }; }
    this.#started = true;
    // A resumed session may report its cost from the start. Its models' tokens tell whether this one does.
    const all = { usd: r.total_cost_usd ?? 0, out: sum(Object.values(r.modelUsage ?? {}).map((m) => m.outputTokens)) }, before = this.#reported;
    const fromStart = before.usd > 0 && all.usd >= before.usd && all.out >= before.out + (r.usage?.output_tokens ?? 0);
    const usd = fromStart ? all.usd - before.usd : all.usd;
    this.#reported = fromStart || !before.usd ? all : { usd: before.usd + all.usd, out: before.out + all.out };
    this.usd += usd;
    const u = r.usage ?? {};
    return { failed: r.is_error ? String(r.result || r.errors?.join("; ") || r.subtype).slice(0, 400) : null, answer: String(r.result ?? ""), usd, turns: r.num_turns ?? 0, ms: r.duration_ms ?? 0, models: Object.keys(r.modelUsage ?? {}),
      tokens: { in: u.input_tokens ?? 0, out: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 } };
  }

  /** The tools called, from Claude Code's own log. The log is removed: the next session must not find it.
   *  `outside` is the calls that name a folder the session has no business in. */
  takeLog(forbidden = []) {
    const base = join(this.env.HOME, ".claude", "projects"), calls = {}, steps = [], outside = [];
    for (const folder of existsSync(base) ? readdirSync(base) : []) {
      for (const line of readLines(join(base, folder, `${this.id}.jsonl`))) for (const c of Array.isArray(line.message?.content) ? line.message.content : []) if (c.type === "tool_use") {
        calls[c.name] = (calls[c.name] ?? 0) + 1;
        const input = JSON.stringify(c.input);
        steps.push(`${c.name}: ${input.slice(0, 300)}`);
        if (forbidden.some((f) => input.includes(f))) outside.push(`${c.name}: ${input.slice(0, 300)}`);
      }
    }
    rmSync(base, { recursive: true, force: true });
    return { calls, steps, outside, hunchCalls: sum(Object.entries(calls).filter(([name]) => name.startsWith("mcp__hunch")).map(([, n]) => n)) };
  }
}

/** Adds up answers to a whole. */
export function total(answers) {
  const tokens = {};
  for (const a of answers) for (const [key, n] of Object.entries(a.tokens ?? {})) tokens[key] = (tokens[key] ?? 0) + n;
  return { usd: sum(answers.map((a) => a.usd)), turns: sum(answers.map((a) => a.turns)), ms: sum(answers.map((a) => a.ms)), tokens };
}

/** Runs a program and waits until it and whatever it left in the background with its output open are done. */
export function run(command, args, { cwd, env, timeout = 120_000, input } = {}) {
  return new Promise((done) => {
    // Windows starts no script by its first line, and the run's own `node` is one.
    const script = /\.m?js$/.test(command);
    const child = spawn(script || command === "node" ? process.execPath : command, script ? [command, ...args] : args, { cwd, env, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], detached: true });
    let out = "", err = "", late = false;
    const timer = setTimeout(() => { late = true; try { process.kill(-child.pid, "SIGKILL"); } catch { /* it just ended */ } }, timeout);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); done({ code: -1, out, err: e.message, late }); });
    child.on("close", (code) => { clearTimeout(timer); done({ code, out, err, late }); });
    if (input !== undefined) child.stdin.end(input);
  });
}

/** Stops what a run left running, such as Hunch's background process: only programs with this run's HOME. */
export function stopLeftovers(home) {
  if (process.platform !== "linux") return;
  let stopped = 0;
  for (const pid of readdirSync("/proc")) {
    if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
    try { if (readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes(`HOME=${home}`)) { process.kill(Number(pid), "SIGTERM"); stopped++; } } catch { /* gone, or not ours */ }
  }
  // A moment to close its files, which are copied next.
  if (stopped) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
}

/** Lets work start only while its whole budget still fits under the limit, next to what is running. */
export class Gate {
  constructor(max, spent = 0) { this.max = max; this.spent = spent; this.held = 0; this.waiting = []; }
  /** Resolves to true when there is room for `each`, or to false when there never will be. */
  async enter(each) {
    for (;;) {
      if (this.spent + this.held + each <= this.max + 1e-9) { this.held += each; return true; }
      if (!this.held) return false;
      await new Promise((done) => this.waiting.push(done));
    }
  }
  leave(each, usd) {
    this.held -= each;
    this.spent += usd;
    for (const wake of this.waiting.splice(0)) wake();
  }
}
