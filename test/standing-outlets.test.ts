/** Every way out of the memory tells how a decision stands for this reader: current, replaced,
 *  disputed, not merged yet, left on a dead branch, reverted, or that it can't be known. One
 *  repository with a decision in each state; the test walks all outlets. A new outlet belongs in the list. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { cli, hook, mcp, type Member } from "./team-fixture.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import type { Decision } from "../src/core/types.js";

/** State -> what a text that names the decision must say, and must not. */
const STATES = {
  current: { mark: null },
  replaced: { mark: /superseded|replaced by|superseded_by|now follow/i },
  disputed: { mark: /UNRESOLVED|has 2 live decisions/ },
  unmerged: { mark: /on branch exp, not merged yet/ },
  dropped: { mark: /from branch gone, never merged/ },
  reverted: { mark: /its commit was reverted/ },
  work: { mark: /the work it was decided for was reverted/ },
  maybe: { mark: /work done along with it was reverted: check that it still holds/ },
} as const;
type State = keyof typeof STATES;
const ANY_NOTE = /UNRESOLVED|not merged yet|never merged|was reverted/;

const root = tempDir("hunch-outlets-");
const env: NodeJS.ProcessEnv = { ...process.env, HOME: join(root, "../"), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_EMBEDDINGS: "off", HUNCH_DAEMON: "0", NO_COLOR: "1" };
const me: Member = { name: "t", root, env };
const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const file = (state: State): string => `src/${state}.ts`;
const touch = (name: string, text: string): void => writeFileSync(join(root, name), `export const x = ${JSON.stringify(text)};\n`);
const commit = (message: string): string => { git("add", "src"); git("commit", "-qm", message); return git("rev-parse", "HEAD"); };

before(() => {
  env.HOME = tempDir("hunch-outlets-home-");
  git("init", "-q", "-b", "main");
  for (const dir of ["src", ".hunch", ".claude"]) mkdirSync(join(root, dir));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/\n.claude/\n");
  writeFileSync(join(root, ".hunch/config.json"), JSON.stringify({ firmness: "advisory" }));
  for (const state of Object.keys(STATES) as State[]) touch(file(state), "start");
  git("add", "-A"); commit("start");
  const made: Decision[] = [];
  const put = (state: State, over: Partial<Decision> = {}, evidence: string[] = []): void => {
    const id = over.id ?? `dec_${state}`;
    made.push({
      id, title: `Handle ${state} widgets`, topic: `${state}-widgets`, status: "accepted", context: `The ${state} widgets broke.`, decision: `Use the ${id.slice(4)} plan for ${state} widgets`, consequences: [],
      alternatives_rejected: [`the old ${state} plan`], rejected_tripwires: [], premises: [], related_components: [], related_files: [file(state)], supersedes: null, superseded_by: null,
      caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null, retired: { symbols: [], deps: [] },
      provenance: { source: "agent_recorded", confidence: 0.8, evidence: [file(state), ...evidence] }, date: "2026-01-01T00:00:00.000Z", ...over,
    } as Decision);
  };
  put("current");
  put("replaced", { status: "superseded", superseded_by: "dec_next", valid_to: "2026-02-01T00:00:00.000Z" });
  put("replaced", { id: "dec_next", supersedes: "dec_replaced", valid_from: "2026-02-01T00:00:00.000Z" });
  put("disputed"); put("disputed", { id: "dec_rival" });
  git("branch", "exp"); put("unmerged", {}, ["unmerged:exp"]);
  put("dropped", {}, ["dropped:gone"]);
  touch(file("reverted"), "new"); const undone = commit("change it");
  put("reverted", { commit: undone }); git("revert", "--no-edit", undone);
  // Two parts of a branch, squashed; only one is undone. What was said about neither can't be known.
  touch(file("work"), "new"); touch("src/other.ts", "new"); const squash = commit("a branch");
  put("work", {}, ["unmerged:side", `squash:${squash}`]);
  put("maybe", { related_files: [file("maybe")] }, ["unmerged:side", `squash:${squash}`]);
  git("checkout", "-q", `${squash}~1`, "--", "src"); git("rm", "-qf", "--cached", "src/other.ts"); git("add", file("work"));
  git("commit", "-qm", `Undo a part\n\nThis reverts commit ${squash}.`);
  const store = new HunchStore(hunchPaths(root));
  try { store.json.ensureDirs(); for (const d of made) store.json.put("decisions", d); store.reindex(); } finally { store.close(); }
});
after(() => { cleanupDir(root); cleanupDir(env.HOME!); });

/** The lines that name the decision, each with the ones next to it. */
function about(text: string, id: string): string[] {
  const lines = text.split("\n");
  return lines.flatMap((l, i) => (l.includes(id) ? [lines.slice(Math.max(0, i - 2), i + 3).join("\n")] : []));
}
function check(outlet: string, state: State, text: string, mustName = true): void {
  const id = `dec_${state}`, named = about(text, id);
  if (mustName) assert.ok(named.length, `${outlet} names ${id}:\n${text}`);
  const { mark } = STATES[state];
  if (!mark) for (const part of named) assert.doesNotMatch(part.split(/\n| • /).find((l) => l.includes(id))!, ANY_NOTE, `${outlet}: ${id} simply stands`);
  else if (named.length) {
    assert.match(named.join("\n"), mark, `${outlet} tells that ${id} is ${state}`);
    if (state !== "maybe") for (const line of text.split("\n").filter((l) => l.includes(id))) assert.doesNotMatch(line, /\[accepted\]|· accepted|- Decided: /, `${outlet} calls ${id} decided: ${line}`);
  }
}
const each = Object.keys(STATES) as State[];

test("lookups", { timeout: 600_000 }, async () => {
  const out = new Map<string, string>();
  const calls: Array<[string, State, string, Record<string, unknown>]> = [];
  for (const s of each) {
    calls.push(["mcp why id", s, "hunch_why", { target: `dec_${s}` }], ["mcp why file", s, "hunch_why", { target: file(s) }],
      ["mcp why topic", s, "hunch_why", { target: `${s}-widgets`, view: "current" }], ["mcp query", s, "hunch_query", { query: `${s} widgets` }],
      ["mcp context", s, "hunch_context", { target: file(s) }], ["mcp context words", s, "hunch_context", { target: `${s} widgets plan` }],
      ["mcp timeline", s, "hunch_timeline", { target: file(s) }], ["mcp now", s, "hunch_now", {}], ["mcp escalations", s, "hunch_escalations", {}]);
  }
  const replies = await mcp(me, calls.map(([, , name, args]) => [name, args]));
  calls.forEach(([outlet, s], i) => out.set(`${outlet} · ${s}`, replies[i]!));
  for (const s of each) {
    for (const [name, args] of [["why id", ["why", `dec_${s}`]], ["why file", ["why", file(s)]], ["query", ["query", `${s} widgets`]], ["context", ["context", file(s)]], ["context words", ["context", `${s} widgets plan`]]] as const) out.set(`cli ${name} · ${s}`, cli(me, [...args]));
  }
  if (process.env.SHOW) writeFileSync(process.env.SHOW, [...out].map(([k, v]) => `##### ${k}\n${v}`).join("\n\n"));
  for (const [key, text] of out) {
    const [outlet, s] = key.split(" · ") as [string, State];
    check(outlet, s, text, /why id|why file|query|timeline/.test(outlet) || (outlet === "mcp why topic" && s !== "replaced"));
  }
});

test("a session: its start, its files, a prompt, an edit", { timeout: 600_000 }, () => {
  const out = new Map<string, string>();
  const start = hook(me, { hook_event_name: "SessionStart", session_id: randomUUID(), source: "startup" });
  const now = cli(me, ["now"]);
  const dir = join(root, ".claude/rules/hunch");
  const files = existsSync(dir) ? readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n") : "";
  for (const s of each) {
    out.set(`session start · ${s}`, start); out.set(`cli now · ${s}`, now); out.set(`history files · ${s}`, files);
    out.set(`prompt · ${s}`, hook(me, { hook_event_name: "UserPromptSubmit", session_id: randomUUID(), prompt: `Change how ${file(s)} handles ${s} widgets` }));
    out.set(`edit · ${s}`, hook(me, { hook_event_name: "PreToolUse", session_id: randomUUID(), tool_name: "Edit", tool_input: { file_path: join(root, file(s)), old_string: "start", new_string: "next" } }));
  }
  if (process.env.SHOW) writeFileSync(`${process.env.SHOW}.hooks`, [...out].map(([k, v]) => `##### ${k}\n${v}`).join("\n\n"));
  for (const [key, text] of out) { const [outlet, s] = key.split(" · ") as [string, State]; check(outlet, s, text, false); }
  for (const id of ["dec_current", "dec_next", "dec_maybe"]) assert.ok(files.includes(id), `${id} is in the history files`);
  for (const id of ["dec_replaced", "dec_unmerged", "dec_dropped", "dec_reverted", "dec_work"]) assert.ok(!files.includes(id), `${id} is not told as decided for its file`);
  assert.match(out.get("edit · disputed")!, /dec_disputed[\s\S]*dec_rival|dec_rival[\s\S]*dec_disputed/, "both sides are named at the edit");
});

test("counts", { timeout: 120_000 }, () => {
  const stats = JSON.parse(cli(me, ["stats", "--json"])) as { stock: { decisions: { accepted: number; disputed: number; total?: number } } };
  assert.equal(stats.stock.decisions.disputed, 2);
  assert.equal(stats.stock.decisions.accepted, 5, "current, its successor, the two sides and the unclear one");
  assert.match(cli(me, ["stats"]), /2 of them UNRESOLVED/);
});
