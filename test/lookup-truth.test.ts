/** What the lookup tools say must be true for the target asked about: the whole memory for a
 *  phrase, nothing borrowed for a file without records, and a plain word when something is
 *  unknown, unreadable or on another branch. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/mcp/server.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { indexRepo } from "../src/extractors/indexer.js";
import { cleanupDir, tempDir } from "./fixtures.js";

const prov = { source: "human_confirmed", confidence: 0.95, evidence: [] };
const at = "2026-01-01T00:00:00.000Z";
const decision = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id: `dec_${id}`, title, status: "accepted", decision: title, valid_from: at, date: at, provenance: prov, ...over });
const bug = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id: `bug_${id}`, title, symptom: title, root_cause: "x", severity: "high", status: "fixed", provenance: prov, ...over });

const RECORDS: Record<string, Array<Record<string, unknown> & { id: string }>> = {
  decisions: [
    decision("00000000a1", "Sessions are kept in Redis, not in JWT", { topic: "sessions", related_files: ["src/auth/session.ts"], alternatives_rejected: ["JWT: a stolen token stays valid"] }),
    decision("00000000a2", "Passwords use argon2id", { related_files: ["src/auth/hash.ts"] }),
    decision("00000000a3", "Emails go through Postmark", { related_files: ["src/mail/send.ts"] }),
    decision("00000000a4", "Migrations only add columns", { context: "A dropped column broke the old version", related_files: ["src/db/migrate.ts"] }),
  ],
  bugs: [
    bug("00000000b1", "Login loop after password reset", { root_cause: "The old session cookie was kept", affected_files: ["src/auth/login.ts"] }),
    bug("00000000b2", "Order list deadlock in src worker", { affected_files: ["src/orders/lock.ts"] }),
  ],
  constraints: [{ id: "con_00000000c1", type: "security", statement: "A user session never appears in a URL, as a JWT or otherwise", severity: "warning", scope: ["src/auth/**"], provenance: prov }],
};

async function setup(t: TestContext) {
  const root = tempDir("hunch-lookup-");
  execFileSync("git", ["init", "-q", root]);
  for (const f of ["src/auth/session.ts", "src/auth/hash.ts", "src/mail/send.ts", "src/db/migrate.ts", "src/orders/lock.ts"]) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), `export function ${f.replace(/\W/g, "_")}() { return 1; }\n`);
  }
  for (const [kind, records] of Object.entries(RECORDS)) {
    mkdirSync(join(root, ".hunch", kind), { recursive: true });
    for (const r of records) writeFileSync(join(root, ".hunch", kind, `${r.id}.json`), JSON.stringify(r));
  }
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ autoCommit: false }));
  const store = new HunchStore(hunchPaths(root));
  try { await indexRepo(store, root); store.reindex(); } finally { store.close(); }
  const server = buildServer(root);
  const client = new Client({ name: "lookup", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  t.after(async () => { await client.close(); await server.close(); cleanupDir(root); });
  const call = async (name: string, args: Record<string, unknown>) =>
    ((await client.callTool({ name, arguments: args })) as { content: Array<{ text?: string }> }).content.map((c) => c.text ?? "").join("\n");
  return { root, call };
}

test("a phrase brings its decisions and rules even when a past bug shares a word with it", async (t) => {
  const { call } = await setup(t);
  const text = await call("hunch_context", { target: "Why don't we use JWT for the user session?" });
  assert.match(text, /dec_00000000a1/);
  assert.match(text, /con_00000000c1/);
});

test("a file without records borrows none from files that share its folder or extension", async (t) => {
  const { call } = await setup(t);
  for (const target of ["src/new/feature.ts", "src/orders/new.ts"]) {
    assert.doesNotMatch(await call("hunch_context", { target }), /(dec|bug|con)_0/, target);
  }
});

test("a long pasted log still finds the memory about it, and is not sent back", async (t) => {
  const { call } = await setup(t);
  const line = (i: number) => `10:${i % 60}:0${i % 10} [worker-${i}] step${i} (value*${i}) at fn${i} /app/src/mod${i}.ts:${i}\n`;
  const log = `${Array.from({ length: 900 }, (_, i) => line(i)).join("")}ERROR: deadlock while listing orders\n`;
  assert.ok(log.length > 50_000);
  const text = await call("hunch_context", { target: log });
  assert.match(text, /bug_00000000b2/);
  assert.doesNotMatch(text, /Invalid regular expression/);
  assert.ok(text.length < 4_000, `${text.length} characters`);
});

test("sentence words and short words bring no records of their own", async (t) => {
  const { call } = await setup(t);
  // "to" is no prefix of "token", and "the"/"is" are in every record.
  assert.match(await call("hunch_query", { query: "what is the way to do it" }), /^No matches/);
  assert.match(await call("hunch_query", { query: "passwords" }), /dec_00000000a2/);
});

test("a record that shares only a common word is left out, except in a small memory", (t) => {
  const root = tempDir("hunch-relevant-");
  const store = new HunchStore(hunchPaths(root));
  t.after(() => { store.close(); cleanupDir(root); });
  const put = (id: string, title: string) => store.json.put("decisions", decision(id, title) as never);
  store.json.ensureDirs();
  put("00000000f1", "Export invoices as a nightly archive");
  put("00000000f2", "Orders are archived after a year, invoices never");
  const found = () => { store.reindex(); return store.rankedSearch("nightly invoices export").map((h) => h.ref); };
  assert.deepEqual(found().sort(), ["dec_00000000f1", "dec_00000000f2"]);
  for (let i = 0; i < 30; i++) put(`0000000e${String(i).padStart(2, "0")}`, i < 8 ? `Invoices rule ${i}` : `Subject number ${i}`);
  assert.deepEqual(found(), ["dec_00000000f1"]);
});

test("a folder is explained by the records of its files", async (t) => {
  const { call } = await setup(t);
  for (const args of [{ target: "src/auth" }, { target: "src/auth/", view: "timeline" }]) {
    const text = await call("hunch_why", args);
    assert.match(text, /dec_00000000a1[\s\S]*dec_00000000a2|dec_00000000a2[\s\S]*dec_00000000a1/);
    assert.doesNotMatch(text, /dec_00000000a3/);
  }
});

test("a file nobody knows has an unknown blast radius, not an empty one", async (t) => {
  const { call } = await setup(t);
  assert.match(await call("hunch_blast_radius", { target: "nope/missing.ts" }), /no file here and no indexed symbol/);
  assert.match(await call("hunch_blast_radius", { target: "src/auth/hash.ts" }), /0 dependent file/);
});

test("an unreadable decision file is named where the answer says nothing is recorded", async (t) => {
  const { root, call } = await setup(t);
  assert.doesNotMatch(await call("hunch_why", { target: "cart", view: "current" }), /could not be read/);
  rmSync(join(root, ".hunch", "decisions", "dec_00000000a1.json")); // git replaces the file, it does not write into it
  writeFileSync(join(root, ".hunch", "decisions", "dec_00000000a1.json"), "<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> x\n");
  assert.match(await call("hunch_why", { target: "sessions", view: "current" }), /could not be read.*decisions\/dec_00000000a1\.json/);
  assert.match(await call("hunch_why", { target: "src/auth/session.ts" }), /dec_00000000a1\.json/);
  assert.match(await call("hunch_why", { target: "dec_00000000a1" }), /dec_00000000a1\.json/);
});

test("the structure lists only files of this working tree", async (t) => {
  const { root, call } = await setup(t);
  assert.match(await call("hunch_structure", { target: "src/mail" }), /send\.ts/);
  rmSync(join(root, "src/mail"), { recursive: true }); // what switching to a branch without it does
  assert.doesNotMatch(await call("hunch_structure", {}), /src\/mail —/);
  assert.match(await call("hunch_structure", { target: "src/mail/send.ts" }), /not in this working tree/);
  assert.match(await call("hunch_structure", { target: "src/auth" }), /hash\.ts/);
});

test("a settled question is not called open under a teammate's entry", async (t) => {
  const { root, call } = await setup(t);
  mkdirSync(join(root, ".hunch", "thoughts"), { recursive: true });
  const thought = (id: string, who: string, over: Record<string, unknown>) => writeFileSync(join(root, ".hunch", "thoughts", `${id}.json`), JSON.stringify({
    id, question: "Which queue broker?", considering: "broker", leaning: null, ruled_out: [], files: [], who, branch: null, settled_by: null, started_at: at, provenance: { source: "agent_recorded", confidence: 0.5, evidence: [] }, ...over,
  }));
  thought("tht_00000000d1", "Ann", { state: "open", updated_at: "2026-01-01T00:00:00.000Z" });
  thought("tht_00000000d2", "Ben", { state: "settled", settled_by: "dec_00000000a1", updated_at: "2026-01-02T00:00:00.000Z" });
  const text = await call("hunch_query", { query: "queue broker" });
  assert.match(text, /tht_00000000d1/);
  assert.doesNotMatch(text, /not agreed/);
});
