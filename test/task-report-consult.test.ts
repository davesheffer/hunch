import { cleanupDir, tidyUp } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { startReportTask, finishReportTask, isEmptyTaskReport, listReportTasks, renderTaskStatusLine, summarizeTaskReport, taskReportStats, reportActivity, readReportConsults, recordInferredConsultClaims, settleSessionTasks, readTaskReport, recordReportClaim, recordReportConsult, recordTaskDelivery, reportHash, resolveBareClaim, unseenLessons } from "../src/core/taskReport.js";
import { persistTaskRecord, taskRecordFromReport } from "../src/core/taskRecord.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { publicTaskReport } from "../src/core/taskReportPublic.js";
import { runReportConformance, snapshotDeliveredRecords } from "../src/core/taskReportEvidence.js";
import { renderTaskReport, renderTaskReportHtml } from "../src/core/taskReportRender.js";
import { withServedDatabase } from "../src/core/served.js";
import { hunchPaths } from "../src/core/paths.js";
import { buildTaskRankingQuery } from "../src/core/taskQuery.js";
import { closeHookTask, INFERRED_CONSULT_ACTION } from "../src/core/taskReportHook.js";
import type { AssembledContext } from "../src/store/hunchStore.js";
import { installClaudeHooks } from "../src/integrations/scaffold.js";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";

const cli = resolve("src/cli/index.ts");
const INFERRED = /^consulted \(inferred at host close/;
function fixture(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-consult-"));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  return root;
}
function hook(root: string, event: string, extra: Record<string, unknown> = {}) {
  const tmp = join(root, ".tmp");
  mkdirSync(tmp, { recursive: true });
  const output = execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", "claude"], {
    cwd: root, env: { ...process.env, HUNCH_PIPELINE: "0", HUNCH_QUIET_EMPTY: "0", TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    input: JSON.stringify({ hook_event_name: event, cwd: root, session_id: "session-c", prompt_id: "prompt-c", ...extra }), encoding: "utf8",
  }).trim();
  return output ? JSON.parse(output) : null;
}
const rec = (id: string) => ({ record_id: id, kind: "constraints", title: `Rule ${id}`, lesson: "Keep it.", content_hash: reportHash(`rev ${id}`), recorded_at: "2026-09-11T00:00:00.000Z" });
function envelope() {
  const ctx = { target: "src/a.ts", constraints: [], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  for (const cid of ["con_x", "con_y", "con_z"]) ctx.constraints.push({ id: cid, type: "architecture", statement: "x", scope: ["src/a.ts"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_from: "2026-09-11T00:00:00.000Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } } as never);
  return buildDeliveryEnvelope(ctx);
}
function openTask(root: string) {
  hook(root, "UserPromptSubmit", { prompt: "work" });
  return listReportTasks(root)[0]!.task_id;
}
const claimsOf = (root: string, id: string) => readTaskReport(root, id).claims;

test("a PostToolUse hunch_why(record id) payload records a consult on the prompt's task; non-ids and other tools do not", t => {
  const root = fixture(t);
  const id = openTask(root);
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_why", tool_input: { target: "con_x" } });
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_why", tool_input: { target: "src/a.ts" } });
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_query", tool_input: { target: "con_y" } });
  assert.deepEqual(readReportConsults(root, id), ["con_x"]);
});

test("host close credits a consulted claim only for a record delivered and opened, never as applied", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x"), rec("con_y"), rec("con_z")]);
  for (const r of ["con_x", "con_z", "con_undelivered"]) recordReportConsult(root, id, r);
  recordReportClaim(root, id, resolveBareClaim(root, id, { record_id: "con_z", action: "applied" }));
  assert.deepEqual(closeHookTask(root, "claude", { hook_event_name: "Stop", cwd: root, session_id: "session-c", prompt_id: "prompt-c" }), [id]);
  const claims = claimsOf(root, id);
  const inferred = claims.filter(c => INFERRED.test(c.action));
  assert.deepEqual(inferred.map(c => c.record_id), ["con_x"]);
  assert.equal(claims.some(c => c.record_id === "con_y"), false, "delivered but never opened: no claim");
  assert.equal(claims.some(c => c.record_id === "con_undelivered"), false, "consulted but never delivered: no claim");
  assert.equal(claims.filter(c => c.record_id === "con_z").length, 1, "an existing claim is not duplicated");
  assert.equal(claims.some(c => c.action === "applied" && c.record_id === "con_x"), false);
});

test("no inference when the agent finished the task itself", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")]);
  recordReportConsult(root, id, "con_x");
  finishReportTask(root, id, "completed");
  closeHookTask(root, "claude", { hook_event_name: "Stop", cwd: root, session_id: "session-c", prompt_id: "prompt-c" });
  assert.equal(claimsOf(root, id).length, 0);
});

test("the hooks Hunch writes hear hunch_why, as commands and through the server", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-consult-hooks-")); tidyUp(t, root);
  for (const server of [false, true]) {
    installClaudeHooks(root, "npx hunch hook", server);
    const all = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")).hooks.PostToolUse as Array<{ matcher: string }>;
    for (const tool of ["hunch_why", "hunch_check_constraints"]) assert.equal(all.filter((e) => e.matcher.split("|").includes(`mcp__hunch__${tool}`)).length, 1);
  }
});

test("host close with an inferred consult leaves the task completed by host and persistable", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")]);
  recordReportConsult(root, id, "con_x");
  closeHookTask(root, "claude", { hook_event_name: "Stop", cwd: root, session_id: "session-c", prompt_id: "prompt-c" });
  const report = readTaskReport(root, id);
  assert.equal(report.task.state, "completed");
  assert.equal(report.task.closed_by, "host");
  assert.ok(report.claims.some(c => INFERRED.test(c.action)));
  const store = new HunchStore(hunchPaths(root));
  try {
    assert.ok(persistTaskRecord(root, store, id, { flush: false }), "a record is written");
  } finally {
    store.close();
  }
});

test("a task whose only evidence is a prompt-list delivery is empty; a claim on it is not", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "(prompt)");
  assert.equal(isEmptyTaskReport(readTaskReport(root, id)), true);
  recordReportClaim(root, id, resolveBareClaim(root, id, { record_id: "con_x", action: "applied" }));
  assert.equal(isEmptyTaskReport(readTaskReport(root, id)), false);
});

test("a prompt-list delivery does not hide the later file grounding from unseenLessons", t => {
  const root = fixture(t);
  const id = openTask(root);
  const r = rec("con_x") as never;
  recordTaskDelivery(root, id, envelope(), [r], undefined, "(prompt)");
  assert.equal(unseenLessons(root, id, [r]).length, 1, "prompt delivery alone does not count as seen");
  recordTaskDelivery(root, id, envelope(), [r], undefined, "src/a.ts");
  assert.equal(unseenLessons(root, id, [r]).length, 0, "a file delivery does");
});

test("a hunch_why PostToolUse does not re-fingerprint the tree", t => {
  const root = fixture(t);
  openTask(root);
  const dir = join(root, ".tmp", "hunch-hookcache");
  const baselines = () => (existsSync(dir) ? readdirSync(dir).filter(f => f.startsWith("shell-")) : []);
  hook(root, "PostToolUse", { tool_name: "Skill", tool_input: {} });
  assert.ok(baselines().length > 0, "the Skill event writes a baseline (fixture sanity)");
  for (const f of baselines()) rmSync(join(dir, f));
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_why", tool_input: { target: "con_x" } });
  assert.deepEqual(baselines(), []);
});

test("a task whose only deliveries are prompt-list ones is not with_delivery, is empty in stats, and is not 'delivered'; a file delivery changes that", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "(prompt)");
  finishReportTask(root, id, "completed", { by: "host" });
  const s1 = taskReportStats(root, 7);
  assert.equal(s1.with_delivery, 0);
  assert.equal(s1.empty, 1);
  assert.notEqual(summarizeTaskReport(root, id).coverage, "delivered");
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "src/a.ts");
  const s2 = taskReportStats(root, 7);
  assert.equal(s2.with_delivery, 1);
  assert.equal(s2.empty, 0);
  assert.equal(summarizeTaskReport(root, id).coverage, "delivered");
});

test("an inferred consult is host-inferred: not counted as applied, in the durable record's consulted[] not applied[], not with_claim, rendered separately", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x"), rec("con_z")], undefined, "src/a.ts");
  recordReportConsult(root, id, "con_x");
  recordReportClaim(root, id, resolveBareClaim(root, id, { record_id: "con_z", action: "applied" }));
  closeHookTask(root, "claude", { hook_event_name: "Stop", cwd: root, session_id: "session-c", prompt_id: "prompt-c" });
  const report = readTaskReport(root, id);
  const byId = (r: string) => report.claims.find(c => c.record_id === r)!;
  assert.equal(byId("con_x").attribution, "host-inferred");
  assert.equal(byId("con_z").attribution, "agent-reported");
  assert.equal(summarizeTaskReport(root, id).claims, 1, "only the agent claim counts");
  assert.match(renderTaskStatusLine(summarizeTaskReport(root, id)), /1 applied/);
  const rcd = taskRecordFromReport(report)!;
  assert.deepEqual(rcd.applied.map(a => a.record_id), ["con_z"]);
  assert.deepEqual(rcd.consulted.map(a => a.record_id), ["con_x"]);
  assert.equal(taskReportStats(root, 7).with_claim, 1);
  const html = renderTaskReportHtml(report);
  assert.match(html, /Consulted \(inferred by host\)/);
  assert.match(html, /HOST-INFERRED/);
});

test("a task whose only claim is an inferred consult has no with_claim and a 'no applied' status line", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "src/a.ts");
  recordReportConsult(root, id, "con_x");
  closeHookTask(root, "claude", { hook_event_name: "Stop", cwd: root, session_id: "session-c", prompt_id: "prompt-c" });
  assert.equal(taskReportStats(root, 7).with_claim, 0);
  assert.doesNotMatch(renderTaskStatusLine(summarizeTaskReport(root, id)), /applied/);
});

test("the public export marks an inferred consult host-inferred, never agent-reported", t => {
  const root = fixture(t), store = new HunchStore(hunchPaths(root));
  try {
    store.json.ensureDirs();
    store.json.put("constraints", mkConstraint({ id: "con_preserve", statement: "Preserve existing settings", scope: ["src/config.js"], severity: "blocking" }));
    const delivered = (() => { const c = { target: "src/config.js", constraints: store.recs("constraints"), decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext; return buildDeliveryEnvelope(c); })();
    const snaps = snapshotDeliveredRecords(store, delivered);
    const task = startReportTask(root, "t");
    const occ = recordTaskDelivery(root, task.task_id, delivered, snaps, undefined, "src/config.js");
    void occ;
    recordReportConsult(root, task.task_id, snaps[0]!.record_id);
    recordInferredConsultClaims(root, task.task_id, INFERRED_CONSULT_ACTION);
    const pub = publicTaskReport(root, task.task_id);
    assert.equal(pub.applications.length, 1);
    assert.equal(pub.applications[0]!.attribution, "host-inferred");
  } finally { store.close(); }
});

const stop = { hook_event_name: "Stop", cwd: "", session_id: "session-c", prompt_id: "prompt-c" };
const BASE_EVENT_KINDS = ["delivery", "claim", "conformance", "save", "durability", "refusal", "check", "check-start"];

test("a consult never writes an event kind the base build rejects, and the reader skips unknown kinds", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "src/a.ts");
  recordReportConsult(root, id, "con_x");
  closeHookTask(root, "claude", { ...stop, cwd: root });
  const kinds = withServedDatabase(root, db => (db.prepare("SELECT DISTINCT kind FROM report_events WHERE task_id = ?").all(id) as Array<{ kind: string }>).map(r => r.kind));
  assert.deepEqual(kinds.filter(k => !BASE_EVENT_KINDS.includes(k)), [], "every stored kind parses under the base schema");
  const body = JSON.stringify({ x: 1 });
  withServedDatabase(root, db => { db.prepare("INSERT INTO report_events VALUES (?, ?, ?, ?, ?, ?)").run(`hev_${"a".repeat(24)}`, id, "from-a-newer-build", new Date().toISOString(), body, reportHash({ x: 1 })); });
  assert.doesNotThrow(() => readTaskReport(root, id));
});

test("prompt-list deliveries stay out of lessons, the card, rule input and activity counts but remain claimable", t => {
  const root = fixture(t), store = new HunchStore(hunchPaths(root));
  try {
    store.json.ensureDirs();
    store.json.put("constraints", mkConstraint({ id: "con_p", statement: "Prompt only", scope: ["src/config.js"], severity: "blocking" }));
    const id = openTask(root);
    const ctx = { target: "src/config.js", constraints: store.recs("constraints"), decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
    const env = buildDeliveryEnvelope(ctx);
    recordTaskDelivery(root, id, env, snapshotDeliveredRecords(store, env), undefined, "(prompt)");
    recordReportClaim(root, id, resolveBareClaim(root, id, { record_id: "con_p", action: "applied" }));
    finishReportTask(root, id, "completed", { by: "host" });
    const report = readTaskReport(root, id);
    assert.deepEqual(taskRecordFromReport(report)!.lessons, [], "no lessons[] from a prompt list");
    assert.doesNotMatch(renderTaskReport(report), /Recalled/);
    assert.equal(summarizeTaskReport(root, id).lessons, 0);
    assert.match(reportActivity(root), /, 0 linked context delivery/);
    assert.deepEqual(runReportConformance(root, store, id), [], "a prompt list is not rule-evaluation input");
  } finally { store.close(); }
});

test("a consult before the record's delivery infers nothing; one after it does", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordReportConsult(root, id, "con_x");
  recordTaskDelivery(root, id, envelope(), [rec("con_x"), rec("con_y")], undefined, "src/a.ts");
  recordReportConsult(root, id, "con_y");
  closeHookTask(root, "claude", { ...stop, cwd: root });
  assert.deepEqual(claimsOf(root, id).map(c => c.record_id), ["con_y"]);
  const root2 = fixture(t), id2 = openTask(root2);
  recordReportConsult(root2, id2, "con_x");
  recordTaskDelivery(root2, id2, envelope(), [rec("con_x")], undefined, "src/a.ts");
  recordReportConsult(root2, id2, "con_x");
  closeHookTask(root2, "claude", { ...stop, cwd: root2 });
  assert.deepEqual(claimsOf(root2, id2).map(c => c.record_id), ["con_x"], "a later consult after delivery counts");
});

test("an agent claim carrying the inferred action text stays agent-reported", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "src/a.ts");
  recordReportClaim(root, id, resolveBareClaim(root, id, { record_id: "con_x", action: INFERRED_CONSULT_ACTION }));
  finishReportTask(root, id, "completed", { by: "host" });
  const report = readTaskReport(root, id);
  assert.equal(report.claims[0]!.attribution, "agent-reported");
  assert.deepEqual(taskRecordFromReport(report)!.consulted, []);
  assert.equal(taskRecordFromReport(report)!.applied.length, 1);
  assert.equal(summarizeTaskReport(root, id).claims, 1);
  assert.equal(taskReportStats(root, 7).with_claim, 1);
});

test("a failed link step leaves no orphan claim, and a retry yields a host-inferred claim", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")]);
  recordReportConsult(root, id, "con_x");
  withServedDatabase(root, db => { db.exec("CREATE TRIGGER fail_link BEFORE UPDATE ON report_consults BEGIN SELECT RAISE(ABORT, 'link failed'); END"); });
  assert.throws(() => recordInferredConsultClaims(root, id, INFERRED_CONSULT_ACTION), /link failed/);
  assert.equal(claimsOf(root, id).length, 0, "no orphan claim event remains");
  withServedDatabase(root, db => { db.exec("DROP TRIGGER fail_link"); });
  assert.deepEqual(recordInferredConsultClaims(root, id, INFERRED_CONSULT_ACTION), ["con_x"]);
  const claims = claimsOf(root, id);
  assert.equal(claims.length, 1);
  assert.equal(claims[0]!.attribution, "host-inferred");
});

test("a delivery that reuses a deleted rowid after the consult is not credited", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_y")]);
  recordTaskDelivery(root, id, envelope(), [rec("con_y")]);
  recordReportConsult(root, id, "con_x");
  withServedDatabase(root, db => {
    const top = db.prepare("SELECT rowid AS r, event_id FROM report_events ORDER BY rowid DESC LIMIT 1").get() as { r: number; event_id: string };
    db.prepare("DELETE FROM report_events WHERE rowid = ?").run(top.r);
    db.prepare("DELETE FROM report_record_links WHERE event_id = ?").run(top.event_id);
  });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")]);
  const reused = withServedDatabase(root, db => (db.prepare("SELECT MAX(rowid) AS r FROM report_events").get() as { r: number }).r);
  const watermark = withServedDatabase(root, db => (db.prepare("SELECT after_rowid AS a FROM report_consults").get() as { a: number }).a);
  assert.ok(reused <= watermark, "fixture: the new delivery reuses a rowid at or below the watermark");
  assert.deepEqual(recordInferredConsultClaims(root, id, INFERRED_CONSULT_ACTION), []);
});

test("prompt-list deliveries do not feed the ranking query or the report's unknowns", t => {
  const root = fixture(t);
  const id = openTask(root);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "(prompt)");
  const query = buildTaskRankingQuery(root, id, "src/z.ts");
  assert.equal(query.recordIds.has("con_x"), false, "a prompt delivery adds no ranking record ids");
  const unknowns = readTaskReport(root, id).unknowns.join("\n");
  assert.doesNotMatch(unknowns, /exact retained snapshot/);
  recordTaskDelivery(root, id, envelope(), [rec("con_x")], undefined, "src/a.ts");
  assert.match(readTaskReport(root, id).unknowns.join("\n"), /exact retained snapshot/);
  assert.equal(buildTaskRankingQuery(root, id, "src/z.ts").recordIds.has("con_x"), true);
});

test("settling a session's stale open task infers its consult claims", t => {
  const root = fixture(t);
  const task = startReportTask(root, "Stale task", undefined, { session_key: reportHash("sess-settle") });
  recordTaskDelivery(root, task.task_id, envelope(), [rec("con_x")]);
  recordReportConsult(root, task.task_id, "con_x");
  assert.deepEqual(settleSessionTasks(root, reportHash("sess-settle")), [task.task_id]);
  const report = readTaskReport(root, task.task_id);
  assert.equal(report.task.state, "completed");
  assert.deepEqual(report.claims.map(c => c.attribution), ["host-inferred"]);
});

test("prompt-list-only report: card says so, no #delivery--1 link, no lesson history entry", async t => {
  const { readLessonHistory } = await import("../src/core/taskReport.js");
  const root = fixture(t);
  const id = openTask(root);
  const r = rec("con_x") as never;
  recordTaskDelivery(root, id, envelope(), [r], undefined, "(prompt)");
  recordReportClaim(root, id, resolveBareClaim(root, id, { record_id: "con_x", action: "applied" }));
  const report = readTaskReport(root, id);
  const card = renderTaskReport(report);
  assert.match(card, /Shown only in the prompt list/);
  assert.doesNotMatch(card, /connection\/use is unverified/);
  const html = renderTaskReportHtml(report);
  assert.doesNotMatch(html, /delivery--1/);
  const ref = { kind: (r as { kind: string }).kind, record_id: (r as { record_id: string }).record_id } as never;
  assert.equal(readLessonHistory(root, ref).entries.length, 0);
  recordTaskDelivery(root, id, envelope(), [r], undefined, "src/a.ts");
  assert.equal(readLessonHistory(root, ref).entries.length, 1);
});
