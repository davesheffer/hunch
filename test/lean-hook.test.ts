/** What the hooks say unasked: the right tests with the file, no noise around one line. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { joinTestsLines, testsLine, testsOf } from "../src/core/testFiles.js";
import { analyzeDiff } from "../src/extractors/diff.js";
import { selectForTask } from "../src/core/taskSelection.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { hooksLeftBehind } from "../src/integrations/health.js";
import { mcpInstructions } from "../src/mcp/server.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupDir } from "./fixtures.js";
import { BugSchema, DecisionSchema, type Decision } from "../src/core/types.js";

const provenance = { source: "human_confirmed" as const, confidence: 0.95, evidence: [] };
const dec = (id: string, over: Partial<Decision> = {}): Decision =>
  DecisionSchema.parse({ id, title: id, status: "accepted", decision: "", context: "", date: "2026-01-01", provenance, ...over });

test("the tests that changed with a file: its namesake first, then the most frequent; wide changes, fixtures and missing files don't count", () => {
  const src = "lib/cart.js";
  const wide = Array.from({ length: 20 }, (_, i) => `test/wide-${i}.test.js`);
  const decisions = [
    dec("dec_1", { related_files: [src, "test/order.test.js", "test/fixtures/a.js", "test/__snapshots__/cart.snap"] }),
    dec("dec_2", { related_files: [src, "test/order.test.js", "test/cart.test.js"] }),
    dec("dec_3", { related_files: [src, "test/gone.test.js"] }),
    dec("dec_4", { related_files: [src, ...wide] }),
    dec("dec_5", { related_files: ["lib/other.js", "test/other.test.js"] }),
  ];
  const found = testsOf([src, "test/order.test.js", "lib/unknown.js"], decisions, (file) => file !== "test/gone.test.js");
  assert.deepEqual([...found], [[src, ["test/cart.test.js", "test/order.test.js"]]]);
});

test("files opened together share one line about their tests, and a README has none", () => {
  const decisions = [dec("dec_t", { related_files: ["README.md", "src/a.js", "src/b.js", "test/a.test.js"] })];
  const tests = testsOf(["README.md", "src/a.js", "src/b.js"], decisions, () => true);
  assert.deepEqual([...tests.keys()].sort(), ["src/a.js", "src/b.js"]);
  const lines = ["- a rule", ...[...tests].map(([file, own]) => testsLine(file, own))];
  const said = joinTestsLines(lines, tests);
  assert.equal(said.length, 2, said.join("\n"));
  assert.match(said[1]!, /src\/a\.js, src\/b\.js before: test\/a\.test\.js/);
});

test("a prompt that names a file isn't told of another file's record that shares two words", () => {
  const decisions = [
    dec("dec_here", { title: "Round totals once", related_files: ["lib/cart.js"] }),
    dec("dec_elsewhere", { title: "Customer totals are cached", related_files: ["lib/report.js"] }),
    ...Array.from({ length: 60 }, (_, i) => dec(`dec_fill_${i}`, { title: "Unrelated note" })),
  ];
  const records = { decisions, bugs: [], constraints: [], findings: [] };
  const ids = (prompt: string): string[] => selectForTask(records, prompt, { k: 5 }).top.map((x) => x.id);
  assert.deepEqual(ids("Show the customer name next to the totals in lib/cart.js please"), ["dec_here"]);
  assert.ok(ids("Show the customer name next to the totals everywhere in the shop").includes("dec_elsewhere"));
});

test("the files in a pasted failure are where it broke: the past bug with that symptom still arrives", () => {
  const records = { decisions: [], constraints: [], findings: [], bugs: [BugSchema.parse({ severity: "high", status: "fixed", date: "2026-01-01", provenance, ...{ id: "bug_same", title: "Totals crashed on an empty basket", symptom: "Cannot reduce an empty basket", affected_files: ["lib/basket.js"] } })] };
  const ids = (prompt: string): string[] => selectForTask(records, prompt, { k: 5 }).top.map((x) => x.id);
  for (const failure of ["TypeError: empty basket\n    at sum (lib/report.js:4:2)\n    at main (lib/app.js:9:1)", 'Traceback (most recent call last):\n  File "lib/report.py", line 4\nValueError: empty basket', "java.lang.IllegalStateException: empty basket\n\tat shop/Report.java", "panic: empty basket\n\tlib/report.go:4"]) assert.deepEqual(ids(failure), ["bug_same"], failure);
  assert.deepEqual(ids("In lib/report.js print an empty line when the basket is new"), []);
});

test("a hook's text holds what is known and nothing else", () => {
  const ctx = { target: "lib/cart.js", constraints: [], decisions: [], bugs: [], findings: [], components: [], budget_tokens: 1500,
    blast_radius: [{ id: "sym_1", depth: 1, via: "total @ lib/shop.js" }] } as unknown as Parameters<typeof buildDeliveryEnvelope>[0];
  const supplements = [{ id: "retired-code", kind: "retired-code", priority: 1, text: "RETIRED: oldTotal (dec_1)." }];
  assert.equal(buildDeliveryEnvelope(ctx, { supplements, brief: true }).text.trim().split("\n").length, 2);
  assert.ok(buildDeliveryEnvelope(ctx, { supplements }).text.trim().split("\n").length > 2);
});

test("retired names: what the code no longer has, not a test's helper and not what moved", () => {
  const removed = (file: string, line: string): string => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +0,0 @@\n-${line}\n`;
  const added = (file: string, line: string): string => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -0,0 +1 @@\n+${line}\n`;
  const { retired } = analyzeDiff([
    removed("lib/a.js", "function oldTotal() {}"), removed("lib/b.js", "function movedTotal() {}"), added("lib/c.js", "function movedTotal() {}"),
    removed("test/a.test.js", "function makeCart() {}"), removed("test/b.test.js", 'import x from "sinon";'), removed("lib/d.js", 'import y from "left-pad";'),
  ].join(""));
  assert.deepEqual(retired, { symbols: ["oldTotal"], deps: ["left-pad"], by_file: { "lib/a.js": ["oldTotal"], "lib/d.js": ["left-pad"] } }, "each under the file it was taken out of");
});

test("a checkout whose hooks git left behind says so; one that has them, or whose project never ignored them, doesn't", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-behind-")), home = join(root, "home");
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(root, ".mcp.json"), '{"mcpServers":{"hunch":{}}}');
  assert.deepEqual(hooksLeftBehind(root, home), [], "absent, but git would have brought them: left out on purpose");
  writeFileSync(join(root, ".gitignore"), ".claude/\n");
  assert.deepEqual(hooksLeftBehind(root, home), [".claude/settings.json"]);
  const own = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(() => { for (const [k, v] of Object.entries(own)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  process.env.HOME = process.env.USERPROFILE = home;
  assert.match(mcpInstructions(root), /Git ignores \.claude\/settings\.json.*`hunch init`/);
  writeFileSync(join(home, ".claude", "settings.json"), '{"hooks":{"x":"npx hunch hook"}}');
  assert.deepEqual(hooksLeftBehind(root, home), [], "the user's own settings run it");
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".claude", "settings.json"), "{}");
  assert.deepEqual(hooksLeftBehind(root, join(root, "nobody")), []);
});
