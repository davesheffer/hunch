/** Several agents at once, and fewer steps for each: shared index, shared parse answers,
 *  worktree switches that wait, merged tools, and a task opened by its first question. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { DecisionSchema, type Decision } from "../src/core/types.js";
import { hunchPaths } from "../src/core/paths.js";
import { scanRepo } from "../src/extractors/indexer.js";
import { scanWorktreesAsync } from "../src/extractors/siblingWorktrees.js";
import { buildServer } from "../src/mcp/server.js";
import { MCP_MERGED_TOOLS } from "../src/mcp/toolset.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir, indexedFixtureStore, mkConstraint, seedRootLevelFileFixture, tempDir, tempStore, tsxLoaderUrl } from "./helpers.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const body = (r: unknown) => ((r as { content: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? "").join("\n");

const decision = (over: { id: string; title: string } & Partial<Decision>): Decision => DecisionSchema.parse({
  status: "accepted", context: "", decision: "", consequences: [], alternatives_rejected: [], related_files: [], related_components: [],
  supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, date: "2026-01-01T00:00:00.000Z",
  provenance: { source: "human_confirmed", confidence: 1, evidence: [] }, ...over,
});

async function connect(root: string) {
  const server = buildServer(root);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "many-agents", version: "1" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

const rows = (store: HunchStore) => ["search", "components", "edges", "symbols", "decisions", "bugs", "constraints"]
  .map((t) => JSON.stringify((store.db.prepare(`SELECT * FROM ${t}`).all() as object[]).map((r) => JSON.stringify(r)).sort()));

test("refreshing only what moved leaves the same index as a full rebuild", () => {
  const { store, root, cleanup } = indexedFixtureStore(seedRootLevelFileFixture);
  const other = new HunchStore(hunchPaths(root));
  try {
    store.reindexIfMoved();
    const component = store.recs("components")[0]!;
    other.json.put("decisions", decision({ id: "dec_00000000a1", title: "Page orders", related_components: [component.id], decision: "cursor" }));
    assert.equal(store.reindexIfMoved(), true);
    other.json.put("constraints", mkConstraint({ id: "con_00000000a1", statement: "never page by offset" }));
    // A renamed component changes the search text of the decisions that name it.
    other.json.put("components", { ...component, name: "Renamed place" });
    assert.equal(store.reindexIfMoved(), true);
    const partial = rows(store);
    assert.ok(store.search("Renamed").some((h) => h.ref === "dec_00000000a1"), "the decision is found by its component's new name");
    store.reindex();
    assert.deepEqual(partial, rows(store));
    assert.equal(store.reindexIfMoved(), false);
  } finally { other.close(); cleanup(); }
});

test("a store sees another process's records even when that process already rebuilt the shared index", () => {
  const { store, root, cleanup } = tempStore();
  const other = new HunchStore(hunchPaths(root));
  try {
    store.json.put("constraints", mkConstraint({ id: "con_00000000b1" }));
    store.reindexIfMoved();
    assert.equal(store.recs("constraints").length, 1);
    other.json.put("constraints", mkConstraint({ id: "con_00000000b2" }));
    other.reindexIfMoved();
    assert.equal(store.reindexIfMoved(), false, "nothing left to rebuild");
    assert.equal(store.recs("constraints").length, 2);
  } finally { other.close(); cleanup(); }
});

test("agents that start together share one rebuild instead of failing on a locked index", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    for (let i = 0; i < 40; i++) store.json.put("constraints", mkConstraint({ id: `con_${String(i).padStart(10, "0")}` }));
    const script = join(root, "open.mjs");
    writeFileSync(script, `import { HunchStore } from ${JSON.stringify(new URL("../src/store/hunchStore.ts", import.meta.url).href)};
import { hunchPaths } from ${JSON.stringify(new URL("../src/core/paths.ts", import.meta.url).href)};
const s = new HunchStore(hunchPaths(process.argv[2])); s.reindexIfMoved(); console.log(s.search("x").length); s.close();`);
    const runs = await Promise.all(Array.from({ length: 5 }, () => new Promise<{ code: number | null; err: string }>((done) => {
      const p = spawn(process.execPath, ["--import", tsxLoaderUrl(), script, root], { stdio: ["ignore", "ignore", "pipe"] });
      let err = ""; p.stderr.on("data", (d) => { err += d; }); p.on("close", (code) => done({ code, err }));
    })));
    for (const run of runs) assert.equal(run.code, 0, run.err);
  } finally { cleanup(); }
});

test("a kept parse answer gives the same graph, and a change proof can refuse it", () => {
  const { store, root, cleanup } = indexedFixtureStore(seedRootLevelFileFixture);
  const saved = process.env.HUNCH_PARSE_CACHE;
  try {
    process.env.HUNCH_PARSE_CACHE = "1";
    const scan = (parseCache: boolean) => scanRepo(store, root, { churn: false, parseCache });
    const fresh = scan(false);
    const db = join(root, ".hunch-cache", "parse.db");
    assert.equal(existsSync(db), false, "parseCache: false leaves nothing behind");
    assert.deepEqual(scan(true), fresh);
    assert.ok(existsSync(db));
    assert.deepEqual(scan(true), fresh, "served from the kept answers");
    writeFileSync(join(root, "config.ts"), "export function renamedConfig() { return {}; }\n");
    assert.ok(scan(true).symbols.some((s) => s.name === "renamedConfig"), "other bytes, other answer");
    process.env.HUNCH_PARSE_CACHE = "0";
    assert.deepEqual(scan(true), scan(false));
    process.env.HUNCH_PARSE_CACHE = "1";
    writeFileSync(db, "not a database");
    assert.deepEqual(scan(true), scan(false), "a broken cache only costs the parse");
  } finally {
    if (saved === undefined) delete process.env.HUNCH_PARSE_CACHE; else process.env.HUNCH_PARSE_CACHE = saved;
    cleanup();
  }
});

test("the merged tools are left out of the list, and old names and new views give one answer", async () => {
  const { store, root, cleanup } = indexedFixtureStore(seedRootLevelFileFixture);
  store.json.put("decisions", decision({ id: "dec_00000000c1", title: "Tokens are verified", topic: "auth.token", status: "accepted", decision: "verify", related_files: ["src/auth/session.ts"] }));
  const { client, close } = await connect(root);
  try {
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const old of Object.keys(MCP_MERGED_TOOLS)) assert.ok(!names.includes(old), `${old} is not listed`);
    const call = async (name: string, args: Record<string, unknown>) => body(await client.callTool({ name, arguments: args }));
    const file = "src/auth/session.ts";
    for (const [old, oldArgs, now, nowArgs] of [
      ["hunch_current_decision", { topic: "auth.token" }, "hunch_why", { target: "auth.token", view: "current" }],
      ["hunch_timeline", { target: file }, "hunch_why", { target: file, view: "timeline" }],
      ["hunch_bug_lineage", { symptom_or_symbol: "token expired" }, "hunch_why", { target: "token expired", view: "bugs" }],
      ["hunch_get_dependents", { symbol: file }, "hunch_blast_radius", { target: file, view: "dependents" }],
      ["hunch_path", { from: file, to: "config.ts" }, "hunch_blast_radius", { target: file, to: "config.ts" }],
      ["hunch_conformance", {}, "hunch_merge_verdict", { view: "conformance" }],
    ] as const) {
      const answer = await call(old, oldArgs);
      assert.ok(answer.trim(), old);
      assert.equal(await call(now, nowArgs), answer, `${old} = ${now} ${JSON.stringify(nowArgs)}`);
    }
    assert.match(await call("hunch_why", { target: "auth.token", view: "current" }), /dec_00000000c1/);
    assert.match(await call("hunch_merge_verdict", { view: "conformance", base: "HEAD" }), /^Invalid: /);
  } finally { await close(); cleanup(); }
});

test("wrong arguments are named in a line, not dumped as a schema error", async () => {
  const { root, cleanup } = tempStore();
  const { client, close } = await connect(root);
  try {
    const flat = await client.callTool({ name: "hunch_record_decision", arguments: { title: "Use Redis" } });
    assert.equal(flat.isError, true);
    assert.match(body(flat), /^Invalid: hunch_record_decision was not called \(input validation error\)\. Fix and call again:\n- .*\bdecision\b/);
    assert.doesNotMatch(body(flat), /"code"|MCP error/);
  } finally { await close(); cleanup(); }
});

test("hunch_context with a title opens the task and records its first delivery in one call", async () => {
  const { root, cleanup } = indexedFixtureStore((dir) => { seedRootLevelFileFixture(dir); git(dir, "init", "-q"); });
  const { client, close } = await connect(root);
  try {
    const first = body(await client.callTool({ name: "hunch_context", arguments: { target: "src/auth/session.ts", title: "Rotate tokens" } }));
    const id = /htask_[a-f0-9]{24}/.exec(first)?.[0];
    assert.ok(id, first);
    assert.match(first, /task verify/);
    const report = body(await client.callTool({ name: "hunch_report", arguments: { task_id: id } }));
    assert.match(report, /Rotate tokens/);
    const again = body(await client.callTool({ name: "hunch_context", arguments: { target: "src/auth/session.ts", task_id: id, title: "Something else" } }));
    assert.deepEqual([...new Set(again.match(/htask_[a-f0-9]{24}/g))], [id], "an open task is reused, never forked by a title");
  } finally { await close(); cleanup(); }
});

test("agents in different worktrees share one server: a call for another worktree waits its turn", async () => {
  const base = tempDir("hunch-many-");
  try {
    const main = join(base, "main");
    mkdirSync(join(main, ".hunch"), { recursive: true });
    writeFileSync(join(main, "a.ts"), "export const a = 1;\n");
    writeFileSync(join(main, ".gitignore"), ".hunch/\n.hunch-cache/\n");
    git(main, "init", "-q"); git(main, "add", "."); git(main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "a");
    const trees = ["one", "two", "three"].map((name) => { const dir = join(base, name); git(main, "worktree", "add", "-q", "-b", name, dir); mkdirSync(join(dir, ".hunch"), { recursive: true }); return dir; });
    const { client, close } = await connect(main);
    try {
      const answers = await Promise.all([...trees, ...trees].map((cwd, i) =>
        client.callTool({ name: "hunch_record_finding", arguments: { cwd, finding: { title: `Finding ${i}`, observation: "seen", evidence: ["a.ts:1"] } } })));
      for (const a of answers) assert.ok(!a.isError, body(a));
      trees.forEach((dir, i) => {
        const store = new HunchStore(hunchPaths(realpathSync(dir)));
        try { assert.deepEqual(store.recs("findings").map((f) => f.title).sort(), [`Finding ${i}`, `Finding ${i + 3}`]); } finally { store.close(); }
      });
    } finally { await close(); }
    writeFileSync(join(trees[0]!, "b.ts"), "export const b = 1;\n");
    const scans = await scanWorktreesAsync(main);
    assert.equal(scans.size, 4);
    assert.deepEqual([...scans].filter(([, s]) => s.count).map(([, s]) => s.changed), [["b.ts"]]);
  } finally { cleanupDir(base); }
});

test("the shipped instructions name only listed tools", () => {
  const text = ["CLAUDE.md", "AGENTS.md", "plugin/skills/fix/SKILL.md"].map((f) => readFileSync(f, "utf8")).join("\n");
  for (const old of Object.keys(MCP_MERGED_TOOLS)) assert.ok(!new RegExp(`\\b${old}\\b`).test(text), old);
});
