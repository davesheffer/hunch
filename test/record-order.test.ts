import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { hunchPaths } from "../src/core/paths.js";
import { ConstraintSchema, DecisionSchema, type Constraint, type Decision } from "../src/core/types.js";
import { planHistoryFiles } from "../src/integrations/ruleFiles.js";
import { buildServer } from "../src/mcp/server.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir } from "./helpers.js";

const decision = (n: number, over: Partial<Decision> = {}): Decision => DecisionSchema.parse({
  // The newest has the last id, so an order by id shows the oldest.
  id: `dec_${String(n).padStart(10, "0")}`, title: `Choice ${n}`, status: "accepted", context: "pay", decision: `Pay uses variant ${n}.`,
  alternatives_rejected: [`variant ${n - 1}`], related_files: ["src/pay.ts"],
  provenance: { source: "agent_recorded", confidence: n < 10 ? 0.9 : 0.8, evidence: [] }, date: `2026-01-${String(n + 1).padStart(2, "0")}T00:00:00.000Z`, ...over,
});
const signed = decision(3, { provenance: { source: "human_confirmed", confidence: 0.7, evidence: [] } as never });
const twenty = Array.from({ length: 20 }, (_, i) => i === 3 ? signed : decision(i));
const rule = (n: number, over: Partial<Constraint> = {}): Constraint => ConstraintSchema.parse({
  id: `con_${String(n).padStart(10, "0")}`, statement: `Rule ${n} about this folder. ${"It says why at length. ".repeat(8)}`, scope: ["src/**"], severity: "warning",
  rationale: "Because of what happened. ".repeat(4), provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, valid_from: `2026-01-01T00:${String(n % 60).padStart(2, "0")}:00.000Z`, ...over,
});

/** What to close before the folder goes: Windows won't delete a database that is open. */
const open = new WeakMap<TestContext, Array<() => unknown>>();
const tidy = (t: TestContext, root: string): void => {
  open.set(t, []);
  t.after(async () => { for (const close of open.get(t)!.reverse()) await close(); cleanupDir(root); });
};

function repo(t: TestContext): { root: string; store: HunchStore } {
  const root = mkdtempSync(join(tmpdir(), "hunch-order-"));
  tidy(t, root);
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/pay.ts"), "export const pay = () => 1;\n");
  execFileSync("git", ["init", "-q"], { cwd: root });
  const store = new HunchStore(hunchPaths(root));
  open.get(t)!.push(() => store.close());
  store.json.ensureDirs();
  return { root, store };
}
async function ask(t: TestContext, root: string): Promise<(name: string, args: Record<string, unknown>) => Promise<string>> {
  const { server } = buildServer(root) as { server: ReturnType<typeof buildServer>["server"] };
  const client = new Client({ name: "test", version: "1.0.0" });
  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(theirs), client.connect(mine)]);
  open.get(t)!.push(async () => { await client.close(); await server.close(); });
  return async (name, args) => ((await client.callTool({ name, arguments: args })).content as Array<{ text: string }>)[0]!.text;
}
const named = (text: string): number[] => [...text.matchAll(/Choice (\d+)/g)].map((m) => Number(m[1])).filter((n, i, all) => all.indexOf(n) === i);

test("the edit hook and hunch_context name the signed decision first, then the newest, and how many more there are", (t) => {
  const { root, store } = repo(t);
  for (const d of twenty) store.json.put("decisions", d);
  const ctx = store.assembleContext("src/pay.ts");
  for (const brief of [true, false]) {
    const { text } = buildDeliveryEnvelope(ctx, { root, brief, commitReachability: () => "unknown" });
    assert.deepEqual(named(text), [3, 19, 18, 17, 16, 15, 14, 13], text);
    assert.match(text, /12 .*hunch_why\("src\/pay\.ts"\) lists them, and page: 2 the next ones/);
  }
  // Also where the budget cuts the list before the cap does.
  const { text, delivered } = buildDeliveryEnvelope({ ...ctx, budget_tokens: 400 }, { root, brief: true, commitReachability: () => "unknown" });
  assert.match(text, new RegExp(`${20 - delivered.length} more record\\(s\\) on this file not shown here`));
});

test("hunch_why lists all records of one file, page by page", async (t) => {
  const { root, store } = repo(t);
  for (const d of twenty) store.json.put("decisions", d);
  store.json.put("decisions", decision(20, { status: "superseded", superseded_by: twenty[19]!.id }));
  const call = await ask(t, root);
  const first = await call("hunch_why", { target: "src/pay.ts" });
  assert.deepEqual(named(first), [3, 19, 18, 17, 16, 15]);
  assert.match(first, /\+15 more: hunch_why\("src\/pay\.ts", page: 2\)/);
  const rest: number[] = [];
  for (let page = 2; page <= 4; page++) rest.push(...named(await call("hunch_why", { target: "src/pay.ts", page })));
  assert.deepEqual(rest, [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 2, 1, 0, 20]);
  assert.match(await call("hunch_why", { target: "src/pay.ts", page: 5 }), /Nothing more recorded/);
});

test("a file's history says how many more there are and where", () => {
  const [text] = [...planHistoryFiles({ decisions: twenty, bugs: [] }).values()];
  assert.deepEqual([...text!.matchAll(/variant (\d+)\. Why/g)].map((m) => Number(m[1])), [3, 19, 18, 17, 16, 15]);
  assert.match(text!, /- 14 more on this file: hunch_why\("src\/pay\.ts"\)/);
  assert.doesNotMatch([...planHistoryFiles({ decisions: twenty.slice(0, 6), bugs: [] }).values()][0]!, /more on this file/);
});

test("lookups in a very full memory stay short and say how to see the rest", async (t) => {
  const { root, store } = repo(t);
  for (let i = 0; i < 300; i++) store.json.put("constraints", rule(i, i === 7 ? { severity: "blocking" } : i === 9 ? { provenance: { source: "human_confirmed", confidence: 1, evidence: [] } as never } : {}));
  for (let i = 0; i < 200; i++) store.json.put("decisions", decision(i, { date: new Date(Date.UTC(2026, 0, 1, i)).toISOString(), decision: "A long decision text. ".repeat(40) }));
  const call = await ask(t, root);
  const rules = await call("hunch_check_constraints", { scope: "**" });
  assert.ok(rules.length < 8000, `${rules.length}`);
  assert.match(rules, /300, 1 of them blocking/);
  assert.match(rules, /con_0000000007[^]*con_0000000009/);
  assert.equal((rules.match(/• con_/g) ?? []).length + Number(/\+(\d+) more/.exec(rules)![1]), 300);
  for (const args of [{ target: "src/pay.ts" }, { target: "src/pay.ts", view: "timeline" }]) {
    const text = await call("hunch_why", args);
    assert.ok(text.length < 8000, `${JSON.stringify(args)}: ${text.length}`);
    assert.match(text, /page: 2/);
  }
  // Nothing was indexed here: no answer from the graph may read as "nothing depends on it".
  assert.match(await call("hunch_blast_radius", { target: "src/pay.ts" }), /no code graph yet, so dependents are unknown, not zero/);
  assert.match(await call("hunch_blast_radius", { target: "src/pay.ts", view: "dependents" }), /unknown, not zero/);
});
