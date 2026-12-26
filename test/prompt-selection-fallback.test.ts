import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promptTaskSelection } from "../src/cli/hookCommand.js";
import { startHookReport } from "../src/core/taskReportHook.js";
import { listReportTasks, readTaskReport } from "../src/core/taskReport.js";
import { servedSummary } from "../src/core/served.js";
import { HunchStore } from "../src/store/hunchStore.js";
import type { TaskSelection } from "../src/core/taskSelection.js";
import { hunchPaths } from "../src/core/paths.js";
import { DecisionSchema } from "../src/core/types.js";
import { mkConstraint } from "./helpers.js";

function setup(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-prompt-fallback-"));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  const evt = { hook_event_name: "UserPromptSubmit", cwd: root, session_id: `session-fb-${basename(root)}`, prompt_id: "prompt-fb", prompt: "fix the invoice rounding" } as const;
  assert.ok(startHookReport(root, "claude", evt), "the prompt must open a task");
  return { root, evt };
}

test("promptTaskSelection: when the delivery envelope cannot be built, every selected id still prints and no receipt is written", (t) => {
  const { root, evt } = setup(t);
  const selection: TaskSelection = {
    qualifying: ["dec_one", "dec_two"],
    top: [
      { id: "dec_one", kind: "decision", title: "Invoice rounding uses banker rounding" },
      { id: "dec_two", kind: "decision", title: "Invoice totals are cached" },
    ],
  };
  const broken = { recs() { throw new Error("store unavailable"); } } as unknown as HunchStore;
  const out = promptTaskSelection(root, "claude", evt, selection, broken);
  assert.match(out, /^Hunch memory for this task: dec_one — «Invoice rounding uses banker rounding» · dec_two — «Invoice totals are cached/);
  assert.equal(servedSummary(root).total, 0, "no served receipt");
  const [task] = listReportTasks(root);
  assert.deepEqual(readTaskReport(root, task!.task_id).deliveries, [], "no task delivery");
});

test("promptTaskSelection: a glob-scoped constraint and a moved-file decision still print (stale provenance is not an abstention)", (t) => {
  const { root, evt } = setup(t);
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "guide.md"), "# guide\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.put("decisions", DecisionSchema.parse({ id: "dec_moved", title: "Invoice rounding uses banker rounding", status: "accepted", decision: "x", related_files: ["src/old/invoice.ts"], provenance: { source: "human_confirmed", confidence: 0.9, evidence: [] }, date: "2026-09-01" }));
  store.json.put("constraints", mkConstraint({ id: "con_docs", statement: "Docs invoice pages keep rounding examples", scope: ["docs/**/*.md"], severity: "warning" }));
  store.reindex(); store.close();
  const selection: TaskSelection = {
    qualifying: ["dec_moved", "con_docs"],
    top: [
      { id: "dec_moved", kind: "decision", title: "Invoice rounding uses banker rounding" },
      { id: "con_docs", kind: "constraint", title: "Docs invoice pages keep rounding examples" },
    ],
  };
  const out = promptTaskSelection(root, "claude", evt, selection);
  assert.match(out, /dec_moved — «Invoice rounding uses banker rounding\. x»/);
  assert.match(out, /con_docs — «Docs invoice pages keep rounding examples»/);
});

test("promptTaskSelection: a rule is said whole, not cut at a title's length", (t) => {
  const { root, evt } = setup(t);
  const statement = "Invoice rounding must happen once, on the total, after every discount and before the tax line is added to the page";
  const store = new HunchStore(hunchPaths(root));
  store.json.put("constraints", mkConstraint({ id: "con_whole", statement, scope: ["src/**"], severity: "warning" }));
  store.reindex(); store.close();
  const out = promptTaskSelection(root, "claude", evt, { qualifying: ["con_whole"], top: [{ id: "con_whole", kind: "constraint", title: statement }] });
  assert.ok(out.includes(`«${statement}»`), out);
});
