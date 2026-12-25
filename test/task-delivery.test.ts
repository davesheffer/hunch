import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { taskSelectionSupplements } from "../src/core/taskDelivery.js";
import { finishReportTask, recordTaskDelivery, reportHash, startReportTask } from "../src/core/taskReport.js";
import { persistTaskRecord } from "../src/core/taskRecord.js";
import { buildTaskRankingQuery } from "../src/core/taskQuery.js";
import { selectLatestTasks, type RankingContext } from "../src/core/taskRanking.js";
import { TaskRecordSchema, type TaskRecord } from "../src/core/types.js";
import { HunchStore, type AssembledContext } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { mkSymbol } from "./helpers.js";

function taskRecord(over: Partial<TaskRecord> & { id: string; finished_at: string }): TaskRecord {
  return TaskRecordSchema.parse({
    title: `Task ${over.id}`, state: "completed", started_at: over.finished_at, coverage: "delivered",
    lessons: [{ kind: "constraints", record_id: "con_preserve", content_hash: reportHash("rev"), title: "Preserve existing settings" }],
    checks: [{ label: "npm test", state: "passed", exit_code: 0 }],
    files: ["src/config.js"], report_hash: reportHash(over.id),
    provenance: { source: "task_report", confidence: 1, evidence: [] },
    ...over,
  });
}

test("recent tasks reach the delivered brief as supplements next to the invariants", () => {
  const ctx = { target: "src/config.js", constraints: [], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  ctx.constraints.push({ id: "con_preserve", type: "architecture", statement: "Preserve existing settings", scope: ["src/config.js"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_from: "2026-09-11T00:00:00.000Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  const ranking = { dependents: new Set<string>(), cochange: new Map(), ruleStats: () => ({ idf: 0, df: 0 }), lexical: new Map(), anchorsAlive: () => 1, now: new Date("2026-09-15T00:00:00.000Z") } as unknown as RankingContext;
  const sup = taskSelectionSupplements(selectLatestTasks([taskRecord({ id: "htask_000000000000000000000009", finished_at: "2026-09-14T00:00:00.000Z" })], buildTaskRankingQuery(tmpdir(), null, "src/config.js"), ranking), "src/config.js");
  const envelope = buildDeliveryEnvelope(ctx, { supplements: sup });
  assert.match(envelope.text, /supplemental\/recent-tasks \| RECENT TASKS on src\/config\.js/);
  assert.match(envelope.text, /supplemental\/recent-task \| latest\s+htask_000000000000000000000009/);
  assert.ok(envelope.supplements.filter(s => s.kind.startsWith("recent-task")).every(s => s.delivered), "delivered within budget");
  assert.equal(envelope.delivered.some(d => d.kind === ("tasks" as string)), false, "tasks are supplements, never ranked memory records");
});

test("a persisted task is found for its file and delivered on the next context request", t => {
  const root = mkdtempSync(join(tmpdir(), "hunch-task-delivery-"));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n");
  writeFileSync(join(root, "src", "config.js"), "export const preserve = true;\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  t.after(() => { store.close(); cleanupDir(root); });
  const ctx = { target: "src/config.js", constraints: [], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  ctx.constraints.push({ id: "con_preserve", type: "architecture", statement: "Preserve existing settings", scope: ["src/config.js"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_from: "2026-09-11T00:00:00.000Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  const record = { record_id: "con_preserve", kind: "constraints", title: "Preserve existing settings", lesson: "Merge settings.", content_hash: reportHash("fixture record revision"), recorded_at: "2026-09-11T00:00:00.000Z" };
  const task = startReportTask(root, "Earlier settings work");
  recordTaskDelivery(root, task.task_id, buildDeliveryEnvelope(ctx), [record], undefined, "src/config.js");
  finishReportTask(root, task.task_id);
  assert.ok(persistTaskRecord(root, store, task.task_id, { flush: false }));
  const found = store.tasksFor("src/config.js", 3);
  assert.deepEqual(found.map(r => r.id), [task.task_id]);
  const next = buildDeliveryEnvelope(ctx, { supplements: taskSelectionSupplements(store.selectTasksAuto("src/config.js", buildTaskRankingQuery(root, null, "src/config.js")), "src/config.js") });
  assert.match(next.text, new RegExp(`${task.task_id} · \\d{4}-\\d{2}-\\d{2} · "Earlier settings work"`));
  assert.equal(store.tasksFor("src/other.js").length, 0, "unrelated files see nothing");
});

test("tasksFor rewrites an absolute target to repo-relative and never suffix-leaks a same-basename file (issue #299)", () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-task-delivery-abs-"));
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  try {
    store.json.put("symbols", mkSymbol("sym_auth", "src/auth/session.ts", "verifySession"));
    store.json.put("tasks", taskRecord({ id: "htask_000000000000000000000020", finished_at: "2026-09-14T00:00:00.000Z", files: ["session.ts"] }));
    store.json.put("tasks", taskRecord({ id: "htask_000000000000000000000021", finished_at: "2026-09-15T00:00:00.000Z", files: ["src/auth/session.ts"] }));
    assert.deepEqual(
      store.tasksFor(join(root, "src", "auth", "session.ts")).map((r) => r.id),
      ["htask_000000000000000000000021"],
      "only the nested file's task answers; the bare-basename task does not leak",
    );
  } finally {
    store.close();
    cleanupDir(root);
  }
});

test("tasksFor: a REAL working-tree file the index cannot see must not suffix-leak a nested same-basename file's tasks (issue #334)", () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-task-delivery-real-"));
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  try {
    // A comment-only root file: zero tree-sitter symbols and no covering component,
    // so graph data alone calls it unreal and the suffix tier would serve
    // a/empty.ts's task. The working tree is the last-resort answer.
    mkdirSync(join(root, "a"), { recursive: true });
    writeFileSync(join(root, "empty.ts"), "// only a comment — no symbols at all\n");
    writeFileSync(join(root, "a", "empty.ts"), "export function nestedEmpty(){ return 1; }\n");
    store.json.put("tasks", taskRecord({ id: "htask_000000000000000000000012", finished_at: "2026-09-16T00:00:00.000Z", files: ["a/empty.ts"] }));
    assert.deepEqual(store.tasksFor("empty.ts").map((r) => r.id), [], "the real root file inherits nothing");
    assert.deepEqual(store.tasksFor("a/empty.ts").map((r) => r.id), ["htask_000000000000000000000012"], "the nested file still answers for itself");
  } finally {
    store.close();
    cleanupDir(root);
  }
});
