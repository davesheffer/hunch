/** What the hooks say unasked: the right tests with the file, no false "missing fix", no noise around one line. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { testsOf } from "../src/core/testFiles.js";
import { analyzeDiff } from "../src/extractors/diff.js";
import { isFixSubject } from "../src/core/siblingfix.js";
import { selectForTask } from "../src/core/taskSelection.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { DecisionSchema, type Decision } from "../src/core/types.js";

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

test("closing an issue and upkeep are not fixes; a fix is", () => {
  for (const s of ["Update: new option (fixes #57)", "feat: add x, closes org/repo#5", "Chore: fix lint", "docs: fix typo", "style(ui): fix indent"]) assert.equal(isFixSubject(s), false, s);
  for (const s of ["fix: crash on empty input", "Fix: false positive (fixes #57)", "Update: fix a false positive", "refactor parser and fix escaping"]) assert.equal(isFixSubject(s), true, s);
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
  assert.deepEqual(retired, { symbols: ["oldTotal"], deps: ["left-pad"] });
});
