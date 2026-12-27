/** Recording again must never lose or silently close what is on record, and must say what it did. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/mcp/server.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { topicCollisions, topicKey } from "../src/core/topics.js";
import type { Decision } from "../src/core/types.js";
import { cleanupDir, tempDir } from "./fixtures.js";

async function setup(t: TestContext) {
  const root = tempDir("hunch-history-");
  mkdirSync(join(root, ".hunch", "decisions"), { recursive: true });
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/store.ts"), "export const x = 1;\n");
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ autoCommit: false }));
  execFileSync("git", ["init", "-q", root]);
  const server = buildServer(root);
  const client = new Client({ name: "history", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  t.after(async () => { await client.close(); await server.close(); cleanupDir(root); });
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text?: string }>; isError?: boolean };
    return { text: r.content.map((c) => c.text ?? "").join("\n"), refused: !!r.isError };
  };
  const record = (decision: Record<string, unknown>) => call("hunch_record_decision", { decision });
  const idOf = (r: { text: string }) => /Recorded decision (dec_[0-9a-f]{10})/.exec(r.text)![1]!;
  const read = (id: string) => JSON.parse(readFileSync(join(root, ".hunch", "decisions", `${id}.json`), "utf8")) as Decision;
  return { root, call, record, idOf, read };
}

test("going back to an earlier decision makes it current again and keeps the history", async (t) => {
  const { call, record, idOf, read } = await setup(t);
  const redis = idOf(await record({ title: "Use Redis", decision: "Redis", topic: "store", alternatives_rejected: ["Memcached: no persistence"], related_files: ["src/store.ts"] }));
  const postgres = idOf(await record({ title: "Use Postgres", decision: "Postgres", topic: "store", supersedes: redis }));
  const first = read(redis);
  const back = idOf(await record({ title: "Use Redis", topic: "store", supersedes: postgres }));

  assert.match((await call("hunch_why", { target: "store", view: "current" })).text, new RegExp(`${back} — "Use Redis"`));
  assert.deepEqual(read(redis), first, "the first record keeps its window");
  assert.equal(read(postgres).superseded_by, back);
  assert.deepEqual([read(back).supersedes, read(back).valid_to, read(back).decision], [postgres, null, "Redis"]);
  assert.deepEqual([read(back).related_files, read(back).alternatives_rejected], [["src/store.ts"], ["Memcached: no persistence"]]);

  // The same title now refines the reopened record, not the closed one.
  assert.equal(idOf(await record({ title: "Use Redis", decision: "Redis 8" })), back);
  assert.equal(read(back).decision, "Redis 8");
  // Without naming what it replaces, a closed decision does not come back beside the live one.
  assert.equal((await record({ title: "Use Postgres", decision: "Postgres" })).refused, true);
});

test("recording again without the rejected options and consequences keeps them; an empty list clears them", async (t) => {
  const { record, idOf, read } = await setup(t);
  const id = idOf(await record({ title: "Cart on the server", decision: "Persist it", alternatives_rejected: ["localStorage: lost on another device"], consequences: ["one more table"] }));
  await record({ title: "Cart on the server", decision: "Persist it for 30 days" });
  assert.deepEqual([read(id).alternatives_rejected, read(id).consequences], [["localStorage: lost on another device"], ["one more table"]]);
  await record({ title: "Cart on the server", consequences: [] });
  assert.deepEqual([read(id).alternatives_rejected.length, read(id).consequences.length], [1, 0]);
});

test("absolute paths are stored relative to the repository, and paths outside it are left out and named", async (t) => {
  const { root, call, record, idOf, read } = await setup(t);
  const made = await record({ title: "Absolute", decision: "x", related_files: [join(root, "src/store.ts"), "src/store.ts", "/etc/hosts", "../other/a.ts"] });
  assert.deepEqual(read(idOf(made)).related_files, ["src/store.ts"]);
  assert.match(made.text, /Left out, not in this repository: \/etc\/hosts, \.\.\/other\/a\.ts\./);
  assert.match((await call("hunch_why", { target: "src/store.ts" })).text, /Absolute/);
  const found = await call("hunch_record_finding", { finding: { title: "Seen", observation: "o", evidence: ["e"], affected_files: [join(root, "src/store.ts")] } });
  assert.match(found.text, /grounds edits to: src\/store\.ts\./);
  assert.match((await call("hunch_findings", { scope: "src/store.ts" })).text, /Seen/);
});

test("one topic in another spelling is the same topic", async (t) => {
  const { root, call, record, idOf, read } = await setup(t);
  const id = idOf(await record({ title: "Sessions in Redis", decision: "Redis", topic: "session-store" }));
  for (const topic of ["Session_Store", " session store ", "SESSION-STORE"]) {
    assert.equal((await record({ title: `Other for ${topic}`, decision: "x", topic })).refused, true, topic);
    assert.match((await call("hunch_why", { target: topic, view: "current" })).text, new RegExp(id));
  }
  await record({ title: "Sessions in Redis", decision: "Redis 8", topic: "Session Store" });
  assert.equal(read(id).topic, "session-store", "the stored spelling stays");
  assert.notEqual(topicKey("session-store"), topicKey("session-storage"));
  assert.equal(topicKey("אחסון עגלה"), topicKey("אחסון_עגלה"));

  // A graph from before that already holds two spellings loads and is reported, not dropped.
  const twin = "dec_00000000aa";
  writeFileSync(join(root, ".hunch", "decisions", `${twin}.json`), JSON.stringify({ ...read(id), id: twin, title: "Twin", topic: "Session_Store" }));
  const store = new HunchStore(hunchPaths(root));
  try { assert.deepEqual([...topicCollisions(store.recs("decisions")).values()].map((l) => l.map((d) => d.id).sort()), [[id, twin].sort()]); }
  finally { store.close(); }
});

test("an unknown supersedes id and a blank title are refused, and nothing is written", async (t) => {
  const { record } = await setup(t);
  for (const supersedes of ["dec_1111111111", "nope"]) {
    const r = await record({ title: "Typo", decision: "z", supersedes });
    assert.ok(r.refused && r.text.includes(`"${supersedes}" is no decision on record`), r.text);
  }
  assert.match((await record({ title: "  ", decision: "z" })).text, /title is required/);
});

test("a topic answered by another process between the check and the write is still refused", async (t) => {
  const { root, record } = await setup(t);
  const real = HunchStore.prototype.captureExclusively;
  t.after(() => { HunchStore.prototype.captureExclusively = real; });
  const other = { id: "dec_00000000bb", title: "First", topic: "race", status: "accepted", decision: "a", valid_from: "2026-01-01T00:00:00.000Z", date: "2026-01-01T00:00:00.000Z", provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] } };
  HunchStore.prototype.captureExclusively = function (kind, privacy, fn) {
    writeFileSync(join(root, ".hunch", "decisions", `${other.id}.json`), JSON.stringify(other));
    return real.call(this, kind, privacy, fn) as ReturnType<typeof fn>;
  };
  const r = await record({ title: "Second", decision: "b", topic: "race" });
  assert.ok(r.refused && r.text.includes(other.id), r.text);
});

test("more words about a plan or a rejection leave it one; an explicit status changes it, and the answer says so", async (t) => {
  const { record, idOf, read } = await setup(t);
  const plan = await record({ title: "Move billing to Stripe", decision: "Maybe next year", status: "proposed" }), id = idOf(plan);
  const more = await record({ title: "Move billing to Stripe", context: "The contract ends in March" });
  assert.equal(read(id).status, "proposed"); assert.match(more.text, /stays proposed/);
  assert.match((await record({ title: "Move billing to Stripe", status: "accepted" })).text, /It was proposed, now accepted/);
  assert.equal(read(id).status, "accepted");

  const no = idOf(await record({ title: "Use GraphQL", decision: "No GraphQL", status: "rejected" }));
  await record({ title: "Use GraphQL", context: "Two clients only" });
  assert.deepEqual([read(no).status, read(no).valid_to], ["rejected", null]);
});

test("a decision the user threw away comes back only when that is said, and the answer names why it was thrown away", async (t) => {
  const { root, record, idOf, read } = await setup(t);
  const id = idOf(await record({ title: "Prices in Memcached", decision: "Memcached" }));
  const at = new Date().toISOString();
  writeFileSync(join(root, ".hunch", "decisions", `${id}.json`), JSON.stringify({ ...read(id), status: "rejected", valid_to: at, context: `Prices are read often\nDiscarded at sign-off ${at}: only thought aloud` }));
  const again = await record({ title: "Prices in Memcached", decision: "Memcached" });
  assert.ok(again.refused); assert.match(again.text, new RegExp(`${id}\\) was discarded: "only thought aloud"`));
  const back = await record({ title: "Prices in Memcached", status: "accepted" });
  assert.notEqual(idOf(back), id); assert.match(back.text, /was discarded: "only thought aloud"/);
  assert.equal(read(idOf(back)).context, "Prices are read often");
  assert.equal(idOf(await record({ title: "Prices in Memcached", context: "And rarely change" })), idOf(back), "from then on it is the live one");
});

test("a finding that is seen again after it was resolved is open again", async (t) => {
  const { root, call } = await setup(t);
  const save = (finding: Record<string, unknown>) => call("hunch_record_finding", { finding: { title: "Bank call times out", evidence: ["log"], affected_files: ["src/store.ts"], ...finding } });
  await save({ observation: "30s timeouts" });
  await save({ observation: "30s timeouts", triage: "resolved", resolved_commit: "abc1234" });
  assert.match((await save({ observation: "30s timeouts", evidence: ["log 2"] })).text, /resolved\/medium/, "the same words say nothing new");
  const back = await save({ observation: "It is back: 45s timeouts" });
  assert.match(back.text, /open\/medium/); assert.match(back.text, /It was resolved, now open/);
  assert.match((await call("hunch_findings", { scope: "src/store.ts" })).text, /45s timeouts/);
  const store = new HunchStore(hunchPaths(root));
  try { assert.equal(store.recs("findings")[0]!.resolved_commit, null); } finally { store.close(); }
});

test("a thought that may be answered is named, never closed by a guess; a near miss closes nothing", async (t) => {
  const { root, call, record, idOf, read } = await setup(t);
  const think = (thinking: Record<string, unknown>) => call("hunch_record_finding", { thinking });
  const open = async () => (await call("hunch_findings", { scope: "src/store.ts" })).text;
  const tht = /tht_[0-9a-f]+/.exec((await think({ question: "How do we queue retries for payments?", leaning: "Postgres", ruled_out: [{ option: "Redis" }], files: ["src/store.ts"] })).text)![0];
  const missed = await think({ question: "Queueing payment retries", state: "dropped" });
  assert.ok(missed.refused); assert.match(missed.text, new RegExp(`nothing was written\\. Open now: ${tht}`));
  assert.ok((await think({ question: "Another thing", settled_by: "dec_1111111111" })).refused);

  assert.doesNotMatch((await record({ title: "Logs go to stdout", decision: "stdout", related_files: ["src/store.ts"] })).text, /Still open/);
  const decided = await record({ title: "Payment retries go through Redis", decision: "Redis", topic: "payment-retries", related_files: ["src/store.ts"] });
  assert.match(decided.text, new RegExp(`Still open: "How do we queue retries for payments\\?" \\(${tht}\\)`));
  assert.match(await open(), /being considered/);
  const id = idOf(await record({ title: "Payment retries go through Redis", settles: tht }));
  assert.doesNotMatch(await open(), /being considered/);

  // Thrown away after all: the question is open again.
  assert.match((await record({ title: "Payment retries go through Redis", status: "rejected" })).text, /It was accepted, now rejected/);
  assert.ok(read(id).valid_to);
  assert.match(await open(), /being considered/);
  const store = new HunchStore(hunchPaths(root));
  try { store.reindexIfMoved(); assert.match(JSON.stringify(store.search("queue retries payments", 5)), /Thinking, not agreed/); } finally { store.close(); }
});
