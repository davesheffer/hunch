import { cleanupDir } from "./fixtures.js";
/**
 * Delivery receipts (dec_925f4bcaad): the machine-local served ledger.
 * Observed telemetry, own database under .hunch-cache/ — never the reindexed
 * store — and never throwing: a lost receipt must never cost a delivery.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { recordServed, servedSummary, withServedDatabase } from "../src/core/served.js";
import { listReportTasks, startReportTask } from "../src/core/taskReport.js";

test("served ledger: receipts accrue, aggregate per record, and split serve from refresh", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-served-"));
  t.after(() => cleanupDir(root));

  recordServed(root, [
    { event: "served", kind: "constraints", record_id: "con_a", target: "src/a.ts", session_id: "s1", rank: 1, delivery_reason: "blocking-reserved", provenance_status: "current", token_cost: 42, delivery_profile: "reviewer", ranking_policy: "hunch.delivery-profile/1" },
    { event: "served", kind: "decisions", record_id: "dec_b", target: "src/a.ts", session_id: "s1", rank: 2, delivery_reason: "ranked", provenance_status: "unverified", token_cost: 35, delivery_profile: "reviewer", ranking_policy: "hunch.delivery-profile/1" },
  ]);
  recordServed(root, [
    { event: "refreshed", kind: "constraints", record_id: "con_a", target: "src/a.ts", session_id: "s2", rank: 1, delivery_reason: "blocking-reserved", provenance_status: "current", token_cost: 42 },
  ]);

  const summary = servedSummary(root);
  assert.equal(summary.total, 3);
  assert.equal(summary.distinct_records, 2);
  assert.equal(summary.distinct_sessions, 2);
  const conA = summary.rows.find((r) => r.record_id === "con_a");
  assert.deepEqual([conA?.serves, conA?.refreshes], [1, 1], "serve and refresh counted separately");
  assert.deepEqual([conA?.best_rank, conA?.average_token_cost], [1, 42]);
  assert.equal(summary.rows[0]?.record_id, "con_a", "ordered by serves+refreshes");
  assert.deepEqual(summary.recent[0], {
    at: summary.recent[0]?.at,
    session_id: "s2",
    event: "refreshed",
    kind: "constraints",
    record_id: "con_a",
    target: "src/a.ts",
    rank: 1,
    delivery_reason: "blocking-reserved",
    provenance_status: "current",
    token_cost: 42,
    delivery_profile: null,
    ranking_policy: null,
  });
});

test("served ledger: empty input is a no-op and an unwritable root reads as empty, never throws", () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-served-empty-"));
  recordServed(root, []);
  assert.equal(servedSummary(root).total, 0);
  cleanupDir(root);

  // A root that cannot exist: recording and reading must both swallow, not throw.
  const impossible = join(root, "gone", "\0bad");
  recordServed(impossible, [{ event: "served", kind: "decisions", record_id: "dec_x", target: "src/x.ts" }]);
  assert.equal(servedSummary(impossible).total, 0, "unreadable ledger reads as empty");
});

test("served ledger: an old receipt database gains metadata columns additively", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-served-legacy-"));
  t.after(() => cleanupDir(root));
  const cache = join(root, ".hunch-cache");
  mkdirSync(cache, { recursive: true });
  const require = createRequire(import.meta.url);
  const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(join(cache, "served.db"));
  db.exec(`CREATE TABLE served (
    at TEXT NOT NULL,
    session TEXT,
    event TEXT NOT NULL,
    kind TEXT NOT NULL,
    record_id TEXT NOT NULL,
    target TEXT NOT NULL
  )`);
  db.close();

  recordServed(root, [{
    event: "served",
    kind: "decisions",
    record_id: "dec_legacy",
    target: "src/legacy.ts",
    rank: 3,
    delivery_reason: "ranked",
    provenance_status: "unverified",
    token_cost: 19,
  }]);

  const summary = servedSummary(root);
  assert.equal(summary.total, 1);
  assert.deepEqual(
    [summary.recent[0]?.rank, summary.recent[0]?.delivery_reason, summary.recent[0]?.provenance_status, summary.recent[0]?.token_cost],
    [3, "ranked", "unverified", 19],
  );
});

test("a damaged ledger is set aside and started again; one another process holds is waited for, not replaced", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-served-damaged-"));
  t.after(() => cleanupDir(root));
  const file = join(root, ".hunch-cache", "served.db");
  const entry = { event: "served", kind: "constraints", record_id: "con_a", target: "src/a.ts" } as const;
  mkdirSync(join(root, ".hunch-cache"));
  writeFileSync(file, "{bad");
  recordServed(root, [entry]);
  assert.equal(servedSummary(root).total, 1);
  assert.equal(readFileSync(`${file}.damaged`, "utf8"), "{bad");

  // The header is fine, a later page is not: SQLite only notices while the work runs.
  startReportTask(root, "before");
  for (let i = 0; i < 40; i++) recordServed(root, Array.from({ length: 20 }, (_, n) => ({ ...entry, record_id: `con_${i}_${n}` })));
  const bytes = readFileSync(file);
  bytes.fill(0xff, 4096);
  writeFileSync(file, bytes);
  const task = startReportTask(root, "after");
  assert.deepEqual(listReportTasks(root).map((x) => x.task_id), [task.task_id]);

  rmSync(`${file}.damaged`);
  withServedDatabase(root, (db) => {
    db.exec("BEGIN EXCLUSIVE");
    assert.throws(() => startReportTask(root, "while held"), /locked/);
    db.exec("COMMIT");
  });
  assert.equal(existsSync(`${file}.damaged`), false);
  assert.equal(listReportTasks(root).length, 1);
});
