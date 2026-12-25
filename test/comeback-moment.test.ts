// The moment it is said: at the edit, before a shell command, when a decision is recorded and
// when a person accepts one. Through the real hook, the real server and the real command line.
import { cleanupDir, isolatedCliEnv, sharedPersonEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
Object.assign(process.env, sharedPersonEnv());
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { DecisionSchema, type Decision } from "../src/core/types.js";
import { armTripwires } from "../src/core/tripwires.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { buildServer } from "../src/mcp/server.js";

const env = isolatedCliEnv();
const dec = (over: Partial<Decision> = {}): Decision => DecisionSchema.parse({
  id: "dec_dates", title: "Dates", decision: "date-fns", status: "accepted", date: "2026-02-03T00:00:00Z", related_files: ["src/api/a.ts"],
  alternatives_rejected: ["moment: too big", "Microservices"], provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, ...over,
});
/** What to close before the folder goes: Windows won't delete a database that is toClose. */
const toClose = new WeakMap<TestContext, Array<() => unknown>>();
const tidy = (t: TestContext, root: string): void => {
  toClose.set(t, []);
  t.after(async () => { for (const close of toClose.get(t)!.reverse()) await close(); cleanupDir(root); });
};

function repo(t: TestContext, seed: Decision[], firmness = "advisory") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-moment-")));
  tidy(t, root);
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  mkdirSync(join(root, "src", "ui"), { recursive: true });
  writeFileSync(join(root, "src", "ui", "b.ts"), "export const b = 1;\n");
  writeFileSync(join(root, ".hunch", "local.json"), '{"autoCommit":false}\n');
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness }));
  const open = <T>(use: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(root)); try { return use(s); } finally { s.close(); } };
  open((s) => { s.json.ensureDirs(); for (const d of seed) s.json.put("decisions", d); s.reindex(); });
  const session = `moment-${root.slice(-6)}`;
  const hook = (tool_name: string, tool_input: Record<string, unknown>) => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ session_id: session, cwd: root, hook_event_name: "PreToolUse", tool_name, tool_input }) });
    assert.equal(r.status, 0, r.stderr);
    const out = (r.stdout.trim() ? JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string; permissionDecision?: string; permissionDecisionReason?: string } } : {}).hookSpecificOutput;
    return { said: out?.additionalContext ?? "", denied: out?.permissionDecision === "deny" ? out.permissionDecisionReason ?? "" : "" };
  };
  return { root, open, hook };
}
const EDIT = (root: string) => ({ file_path: join(root, "src", "ui", "b.ts"), old_string: "export const b = 1;", new_string: 'import moment from "moment";\nexport const b = moment();' });

test("an edit that brings it back gets one line, once per session, and goes through", (t) => {
  const r = repo(t, [dec()], "strict");
  const first = r.hook("Edit", EDIT(r.root));
  assert.match(first.said, /This project decided against "moment: too big".*src\/ui\/b\.ts brings it back \(moment\)\. Chosen instead: date-fns/);
  assert.equal(first.denied, "");
  assert.doesNotMatch(r.hook("Edit", EDIT(r.root)).said, /decided against/);
});

test("what a person confirmed is stopped at strict, in words that say why", (t) => {
  const r = repo(t, [armTripwires(dec(), "2026-02-04T00:00:00Z")], "strict");
  assert.match(r.hook("Edit", EDIT(r.root)).denied, /Hunch stopped this edit\. This project decided against "moment: too big"/);
});

test("a command that installs it is told before it runs, never stopped", (t) => {
  const r = repo(t, [armTripwires(dec(), "2026-02-04T00:00:00Z")], "strict");
  assert.equal(r.hook("Bash", { command: "npm test" }).said, "");
  const out = r.hook("Bash", { command: "npm install moment" });
  assert.match(out.said, /this command brings it back \(moment\)/);
  assert.equal(out.denied, "");
});

test("recording says what is watched and what can't be, keeps what the assistant gave, and follows new alternatives", async (t) => {
  const r = repo(t, []);
  const server = buildServer(r.root), client = new Client({ name: "comeback", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  toClose.get(t)!.push(async () => { await client.close().catch(() => {}); await server.close().catch(() => {}); });
  const record = async (decision: Record<string, unknown>): Promise<string> => {
    const res = await client.callTool({ name: "hunch_record_decision", arguments: { decision: { title: "Dates", decision: "date-fns", related_files: ["src/ui/b.ts"], ...decision } } }) as { isError?: boolean; content: Array<{ text?: string }> };
    const text = res.content.map((c) => c.text ?? "").join("\n");
    assert.ok(!res.isError, text);
    return text;
  };
  const only = (): Decision => r.open((s) => s.json.loadAll("decisions")[0]!);
  const watched = (line: string): string[] => r.open((s) => s.vetoForFileEdit("lib/x.ts", [line]).map((v) => v.alternative));

  assert.match(await record({ alternatives_rejected: ["moment", "Microservices"] }), /Hunch warns when a change brings back "moment" \(the package moment.*Can't be checked automatically: "Microservices"/);
  assert.deepEqual(only().rejected_tripwires, [], "a draft is never written down");
  assert.deepEqual(watched('import moment from "moment";'), ["moment"]);

  await record({ alternatives_rejected: ["luxon"] });
  assert.deepEqual(watched('import moment from "moment";'), [], "the option changed, so does the check");
  assert.deepEqual(watched('import { DateTime } from "luxon";'), ["luxon"]);

  assert.match(await record({ alternatives_rejected: ["The old calendar thing"], comeback: ["npm:@acme/calendar npm:date-fns"] }), /Not used from `comeback`: .*date-fns is what the decision chose/);
  assert.deepEqual(only().rejected_tripwires.map((w) => [w.forbids.deps, w.provenance.source]), [[["npm:@acme/calendar"], "agent_recorded"]]);
  assert.deepEqual(watched('import c from "@acme/calendar/week";'), ["The old calendar thing"]);
});

test("accepting shows what would be blocked and blocks exactly that; the list tells what can't be checked", (t) => {
  const r = repo(t, [dec({ status: "proposed" })]);
  const cli = (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: r.root, env: { ...env, ...sharedPersonEnv() }, encoding: "utf8" });
  const list = cli("veto", "backfill");
  assert.match(list.stdout, /brings back 1 of 2 rejected alternative\(s\).*1 can't be checked automatically/);
  assert.match(list.stdout, /"Microservices": can't be checked automatically/);
  const out = cli("review", "--accept", "dec_dates");
  assert.match(out.stdout, /also blocks a change that brings a rejected approach back:\n {2}"moment: too big": the package moment/, out.stderr);
  assert.deepEqual(r.open((s) => s.json.get("decisions", "dec_dates")!).rejected_tripwires.map((w) => [w.alternative, w.provenance.source]), [["moment: too big", "llm_draft+human_confirmed"]]);
});
