import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { liveSelectionRecords, nonTaskPromptReason, selectForTask } from "../src/core/taskSelection.js";
import { blockingFloor, rankRecordsForBrief } from "../src/core/subagentGrounding.js";
import { recordSubagentBrief, takeSubagentBrief } from "../src/core/subagentBriefs.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { finishReportTask, listReportTasks, readReportConsults, readTaskReport, recordTaskDelivery, reportHash, summarizeTaskReport, taskReportStats } from "../src/core/taskReport.js";
import { inferApplications } from "../src/core/inferredApplications.js";
import { renderTaskReport } from "../src/core/taskReportRender.js";
import type { AssembledContext } from "../src/store/hunchStore.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { DecisionSchema } from "../src/core/types.js";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";
import { withServedDatabase } from "../src/core/served.js";

const cli = resolve("src/cli/index.ts");
function fixture(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-sba-"));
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
    input: JSON.stringify({ hook_event_name: event, cwd: root, session_id: "session-s", prompt_id: "prompt-s", ...extra }), encoding: "utf8",
  }).trim();
  return output ? JSON.parse(output) : null;
}
const recs = (constraints: ReturnType<typeof mkConstraint>[]) => ({ decisions: [], bugs: [], constraints, findings: [] });

test("nonTaskPromptReason classifies relay, compaction, interrupt and hand-back prompts; normal prompts give null", () => {
  assert.equal(nonTaskPromptReason("relay-inplace plugin sent a message"), "relay-continuation");
  assert.equal(nonTaskPromptReason("relay:abcdef123456"), "relay-continuation");
  assert.equal(nonTaskPromptReason("[Request interrupted by user for tool use]"), "interrupt");
  assert.equal(nonTaskPromptReason("<agent-message from=x>done</agent-message>"), "subagent-hand-back");
  assert.equal(nonTaskPromptReason("Please fix the relay bug.\nrelay: deadbeef1234 printed but no tab opened"), null);
  assert.equal(nonTaskPromptReason("look at this log\nrelay-inplace plugin sent a message appears twice"), null);
  assert.equal(nonTaskPromptReason("fix the invoice rounding in billing"), null);
  assert.equal(nonTaskPromptReason("why does the hook print <agent-message> in the middle of my text"), null);
  assert.equal(nonTaskPromptReason("explain this: This session is being continued from a previous conversation"), null);
});

test("short prompts select nothing on word overlap alone; a descriptive prompt still selects", () => {
  const c = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/billing/**"], statement: "Approve every refund before the release is left open", severity: "blocking" });
  assert.deepEqual(selectForTask(recs([c]), "do all i approve").qualifying, []);
  assert.deepEqual(selectForTask(recs([c]), "so what is left?").qualifying, []);
  assert.deepEqual(selectForTask(recs([c]), "refund approval must happen before the release step in src/billing/refund.ts").qualifying, ["con_aaaaaaaaaa"]);
});

test("brief ranking: a brief naming a file gets that file's constraint; the blocking floor adds the unrelated blocking one ahead of it", () => {
  const mine = mkConstraint({ id: "con_1111111111", scope: ["src/billing/**"], statement: "Billing totals round half even", severity: "warning" });
  const other = mkConstraint({ id: "con_2222222222", scope: ["src/auth/**"], statement: "Auth tokens expire", severity: "blocking" });
  const out = rankRecordsForBrief(recs([mine, other]), "Review src/billing/totals.ts for rounding mistakes");
  assert.deepEqual(out.map(r => r.id), ["con_2222222222", "con_1111111111"]);
});

test("brief ranking: a path-less brief keeps the constraint it matches by words, labels it brief-derived and the unrelated blocking ones as floor only", () => {
  const cons = [
    mkConstraint({ id: "con_aaaaaaaaa1", statement: "Unrelated billing rule one never break invoices", scope: ["billing/**"], severity: "blocking" }),
    mkConstraint({ id: "con_aaaaaaaaa2", statement: "Unrelated billing rule two never break receipts", scope: ["billing/**"], severity: "blocking" }),
    mkConstraint({ id: "con_aaaaaaaaa3", statement: "Unrelated mailer rule never spam customers", scope: ["mailer/**"], severity: "blocking" }),
    mkConstraint({ id: "con_aaaaaaaaa4", statement: "Session refresh token rotation must revoke the previous refresh token", scope: ["src/auth/session.ts"], severity: "blocking" }),
  ];
  const out = rankRecordsForBrief(recs(cons), "Review the session refresh token rotation logic and check that the previous refresh token is revoked.", { root: "/x", pathExists: () => false });
  assert.ok(out.some(r => r.id === "con_aaaaaaaaa4"), "the term-matched constraint is delivered");
  const floorIds = (out as unknown as { floorIds: Set<string> }).floorIds;
  assert.equal(floorIds.has("con_aaaaaaaaa4"), false, "it came from the brief");
  for (const u of ["con_aaaaaaaaa1", "con_aaaaaaaaa2", "con_aaaaaaaaa3"]) assert.equal(!out.some(r => r.id === u) || floorIds.has(u), true, "unrelated blocking constraints are floor, never brief matches");
});

test("brief ranking: a brief matching nothing yields no records, so SubagentStart falls through to task selection", t => {
  const c = mkConstraint({ id: "con_bbbbbbbbbb", statement: "Billing totals round half even", scope: ["billing/**"], severity: "blocking" });
  assert.deepEqual(rankRecordsForBrief(recs([c]), "Summarize the weather forecast for tomorrow afternoon please", { root: "/x", pathExists: () => false }).map(r => r.id), []);
  const root = fixture(t);
  const store = new HunchStore(hunchPaths(root));
  store.json.put("constraints", mkConstraint({ id: "con_eeeeeeeeee", scope: ["src/z.ts"], statement: "Never break zebra", severity: "blocking" }));
  store.reindex();
  store.close();
  hook(root, "UserPromptSubmit", { prompt: "change zebra handling in src/z.ts please" });
  recordSubagentBrief(root, { session_id: "session-s", subagent_type: "builder", prompt: "Summarize the weather forecast for tomorrow afternoon please" });
  const out = JSON.stringify(hook(root, "SubagentStart", { agent_type: "builder" }));
  assert.doesNotMatch(out, /matching its brief/);
  assert.match(out, /Never break zebra/);
});

test("brief cache: take removes the entry, an expired entry is ignored, no entry gives null", t => {
  const root = fixture(t);
  assert.equal(takeSubagentBrief(root, "s1", "Explore"), null);
  recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "edit src/a.ts" }, 1_000);
  assert.match(takeSubagentBrief(root, "s1", "builder", 2_000) ?? "", /src\/a\.ts/);
  assert.equal(takeSubagentBrief(root, "s1", "builder", 2_000), null);
  recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "old" }, 1_000);
  assert.equal(takeSubagentBrief(root, "s1", "builder", 1_000 + 61_000), null);
});

test("PreToolUse for the Agent tool caches the brief and prints nothing new", t => {
  const root = fixture(t);
  const out = hook(root, "PreToolUse", { tool_name: "Agent", tool_input: { subagent_type: "builder", prompt: "touch src/a.ts", description: "x" } });
  assert.equal(out, null);
  assert.ok(existsSync(join(root, ".hunch-cache", "subagent-briefs.json")));
});

function deliver(root: string, taskId: string, id: string) {
  const ctx = { target: "src/a.ts", constraints: [{ id, type: "architecture", statement: "x", scope: ["src/a.ts"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } }], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  const env = buildDeliveryEnvelope(ctx);
  recordTaskDelivery(root, taskId, env, [{ record_id: id, kind: "constraints", title: "Rule", lesson: "Keep it.", content_hash: reportHash(`rev ${id}`), recorded_at: null }], undefined, "src/a.ts");
}
function transcript(root: string, lines: unknown[]) {
  const p = join(root, "t.jsonl");
  writeFileSync(p, lines.map(l => JSON.stringify(l)).join("\n"));
  return p;
}
const later = () => new Date(Date.now() + 60_000).toISOString();

test("PostToolUse hunch_check_constraints ids become consults, deduped; hunch_context records none", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_context", tool_response: "see con_dddddddddd" });
  assert.deepEqual(readReportConsults(root, id), []);
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_check_constraints", tool_response: "• con_aaaaaaaaaa [blocking/advisory_v1] one\n    rationale: see con_cccccccccc\n• dec_bbbbbbbbbb [accepted] two\n• con_aaaaaaaaaa [blocking/advisory_v1] again; not con_short" });
  assert.deepEqual(readReportConsults(root, id).sort(), ["con_aaaaaaaaaa", "dec_bbbbbbbbbb"]);
});

test("hunch_check_constraints consults: repo-wide constraints and ids quoted in rationale are not credited; the claim names check_constraints", t => {
  const root = fixture(t);
  const store = new HunchStore(hunchPaths(root));
  store.json.put("constraints", mkConstraint({ id: "con_ffffffffff", scope: ["**"], statement: "Never log secrets", severity: "blocking" }));
  store.json.put("constraints", mkConstraint({ id: "con_5555555555", scope: ["src/a.ts"], statement: "Keep a.ts stable", severity: "blocking" }));
  store.reindex();
  store.close();
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_5555555555");
  deliver(root, id, "con_ffffffffff");
  deliver(root, id, "con_1111111111");
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_check_constraints", tool_response: "• con_ffffffffff [blocking/advisory_v1] Never log secrets\n    rationale: x\n• con_5555555555 [blocking/advisory_v1] Keep a.ts stable\n    rationale: relates to con_1111111111" });
  assert.deepEqual(readReportConsults(root, id), ["con_5555555555"]);
  hook(root, "Stop", {});
  const claims = readTaskReport(root, id).claims;
  assert.deepEqual(claims.map(c => c.record_id), ["con_5555555555"]);
  assert.match(claims[0]!.action, /hunch_check_constraints after delivery/);
});

test("FIFO brief take: A then B, the first take gets A; explore start consumes its brief", t => {
  const root = fixture(t);
  recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "A: edit client/tasks" }, 1_000);
  recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "B: edit backend/reports" }, 2_000);
  assert.match(takeSubagentBrief(root, "s1", "builder", 3_000) ?? "", /A: edit/);
  assert.match(takeSubagentBrief(root, "s1", "builder", 3_000) ?? "", /B: edit/);
  assert.equal(takeSubagentBrief(root, "s1", "other", 3_000), null, "no cross-type fallback");
  hook(root, "PreToolUse", { session_id: "s2", tool_name: "Agent", tool_input: { subagent_type: "Explore", prompt: "look at src/a.ts" } });
  hook(root, "SubagentStart", { session_id: "s2", agent_type: "Explore" });
  assert.equal(takeSubagentBrief(root, "s2", "Explore"), null, "explore consumed it");
});

test("selection fallback keeps blocking constraints with 10+ other records", t => {
  const root = fixture(t);
  const store = new HunchStore(hunchPaths(root));
  store.json.put("constraints", mkConstraint({ id: "con_eeeeeeeeee", scope: ["src/z.ts"], statement: "Never break zebra", severity: "blocking" }));
  for (let i = 0; i < 10; i++) store.json.put("decisions", DecisionSchema.parse({ id: `dec_${String(i).padStart(10, "0")}`, title: `Zebra rule ${i}`, status: "accepted", decision: "", date: "2026-09-11", related_files: ["src/z.ts"], provenance: { source: "human_confirmed", confidence: 1, evidence: [] } }));
  store.reindex();
  store.close();
  hook(root, "UserPromptSubmit", { prompt: "change zebra handling in src/z.ts please" });
  const out = hook(root, "SubagentStart", { agent_type: "builder" });
  assert.match(JSON.stringify(out), /Never break zebra/);
});

const dec = (i: number, title: string, file: string) => DecisionSchema.parse({ id: `dec_${String(i).padStart(10, "0")}`, title, status: "accepted", decision: "", date: "2026-09-11", related_files: [file], provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });

test("brief ranking: an in-scope blocking constraint stays first ahead of 10 matching decisions", () => {
  const c = mkConstraint({ id: "con_ffffffffff", scope: ["src/billing/**"], statement: "Never break zebra", severity: "blocking" });
  const decisions = Array.from({ length: 10 }, (_, i) => dec(i, `Ledger handling rule ${i}`, "src/billing/ledger.ts"));
  const out = rankRecordsForBrief({ decisions, bugs: [], constraints: [c], findings: [] }, "update ledger handling rule in src/billing/ledger.ts", { pathExists: () => true });
  assert.equal(out[0]?.id, "con_ffffffffff");
  assert.equal(out.length, 8);
});

test("selection fallback: 10 blocking constraints, 5 selected decisions -> 3 constraints, 5 decisions, pointer line", t => {
  const root = fixture(t);
  const store = new HunchStore(hunchPaths(root));
  for (let i = 0; i < 10; i++) store.json.put("constraints", mkConstraint({ id: `con_${String(i).padStart(10, "a")}`, scope: ["src/other/**"], statement: `Quokka invariant number ${i}`, severity: "blocking" }));
  const names = ["alphaRetry", "betaBackoff", "gammaJitter", "deltaBudget", "epsilonCircuit"];
  names.forEach((n, i) => store.json.put("decisions", dec(i, `Zebra rule ${n}`, "src/z.ts")));
  store.reindex();
  store.close();
  hook(root, "UserPromptSubmit", { prompt: `change zebra handling in src/z.ts around ${names.join(" ")} please` });
  const text = JSON.stringify(hook(root, "SubagentStart", { agent_type: "builder" }));
  assert.equal((text.match(/Quokka invariant/g) ?? []).length, 3);
  assert.equal((text.match(/Zebra rule/g) ?? []).length, 5);
  assert.match(text, /and 7 more/);
  assert.doesNotMatch(text, /from the parent task/, "generic blocking digest is not labelled as the parent task's selection");
  assert.match(text, /blocking invariants first/);
});

test("brief ranking: a repo-wide blocking constraint is delivered even when the brief matches only a decision with no files", () => {
  const c = mkConstraint({ id: "con_ffffffffff", scope: ["**"], statement: "Never log secrets", severity: "blocking" });
  const d = DecisionSchema.parse({ id: "dec_0000000099", title: "Invoice banker rounding for ledger totals", status: "accepted", decision: "", date: "2026-09-11", related_files: [], provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  const out = rankRecordsForBrief({ decisions: [d], bugs: [], constraints: [c], findings: [] }, "Implement invoice banker rounding for ledger totals in the billing module", {});
  assert.ok(out.some((r) => r.id === "con_ffffffffff"), "blocking constraint delivered");
  assert.ok(out.some((r) => r.id === "dec_0000000099"));
});

test("brief cache: a stale sibling is evicted, parallel spawns survive in FIFO order, TTL is 30s", () => {
  const root = fixture({ after: () => {} } as never);
  try {
    recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "denied call" }, 1_000);
    recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "fresh one" }, 11_000);
    assert.match(takeSubagentBrief(root, "s1", "builder", 11_050) ?? "", /fresh one/);
    assert.equal(takeSubagentBrief(root, "s1", "builder", 11_050), null, "stale brief was evicted");
    recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "first" }, 20_000);
    recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "second" }, 20_100);
    assert.match(takeSubagentBrief(root, "s1", "builder", 20_200) ?? "", /first/);
    assert.match(takeSubagentBrief(root, "s1", "builder", 20_200) ?? "", /second/);
    recordSubagentBrief(root, { session_id: "s1", subagent_type: "builder", prompt: "aging" }, 30_000);
    assert.equal(takeSubagentBrief(root, "s1", "builder", 30_000 + 31_000), null, "expired after 30s");
  } finally { cleanupDir(root); }
});

test("SubagentStart consumes the brief on the cwd-mismatch path too", t => {
  const root = fixture(t);
  const other = fixture(t);
  hook(root, "PreToolUse", { session_id: "s3", tool_name: "Agent", tool_input: { subagent_type: "builder", prompt: "edit src/a.ts" } });
  hook(root, "SubagentStart", { session_id: "s3", agent_type: "builder", cwd: join(other, "nope") });
  assert.equal(takeSubagentBrief(root, "s3", "builder"), null, "consumed despite the early return");
});

test("inferred applications: edit of an anchored file, a cited id, and neither", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa");
  deliver(root, id, "con_cccccccccc");
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/a.ts"] }), c2 = mkConstraint({ id: "con_cccccccccc", scope: ["src/zzz.ts"] });
  const edit = { type: "assistant", timestamp: later(), message: { content: [{ type: "tool_use", id: "t9", name: "Edit", input: { file_path: join(root, "src", "a.ts") } }, { type: "text", text: "done, honoured con_cccccccccc" }] } };
  const editRes = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t9", is_error: false }] } };
  assert.equal(inferApplications(root, id, recs([c1, c2]), transcript(root, [edit, editRes])), 2);
  const r = readTaskReport(root, id);
  assert.deepEqual(r.inferred_applications.map(a => `${a.record_id}:${a.signal}`).sort(), ["con_aaaaaaaaaa:edit", "con_cccccccccc:cited"]);
  assert.equal(r.claims.length, 0);
  assert.match(renderTaskReport(r), /Inferred/);
  assert.equal(taskReportStats(root).with_inferred, 1);
  assert.equal(summarizeTaskReport(root, id).claims, 0);
  assert.equal(inferApplications(root, id, recs([c1, c2]), transcript(root, [edit, editRes])), 0, "deduped per record");
});

test("inferred rows: no history link, closed task still accepts, denied and outside-repo edits do not count", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa");
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/a.ts"] });
  const use = (tid: string, file: string) => ({ type: "assistant", timestamp: later(), message: { content: [{ type: "tool_use", id: tid, name: "Edit", input: { file_path: file } }] } });
  const res = (tid: string, isError: boolean) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: tid, is_error: isError }] } });
  const denied = transcript(root, [use("t1", join(root, "src", "a.ts")), res("t1", true)]);
  assert.equal(inferApplications(root, id, recs([c1]), denied), 0, "denied edit not counted");
  const outside = transcript(root, [use("t2", join(root, "..", "x", "src", "a.ts")), res("t2", false)]);
  assert.equal(inferApplications(root, id, recs([c1]), outside), 0, "outside the repo not matched");
  finishReportTask(root, id, "completed");
  const ok = transcript(root, [use("t3", join(root, "src", "a.ts")), res("t3", false)]);
  assert.equal(inferApplications(root, id, recs([c1]), ok), 1, "closed task still gets the row");
  assert.equal(readTaskReport(root, id).task.state, "completed", "inference does not reopen");
  const links = withServedDatabase(root, db => db.prepare("SELECT COUNT(*) AS n FROM report_record_links l JOIN report_events e ON e.event_id = l.event_id WHERE e.kind NOT IN ('delivery','save')").get() as { n: number });
  assert.equal(links?.n, 0);
});

test("a constraint scoped only to repo-wide globs is never an inferred application", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa");
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["**", "**/*", "*"] });
  const use = { type: "assistant", timestamp: later(), message: { content: [{ type: "tool_use", id: "tw", name: "Edit", input: { file_path: join(root, "src", "a.ts") } }] } };
  const res = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tw", is_error: false }] } };
  assert.equal(inferApplications(root, id, recs([c1]), transcript(root, [use, res])), 0);
});

test("no edit and no citation, or no transcript, infers nothing", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa");
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/a.ts"] });
  const quiet = { type: "assistant", timestamp: later(), message: { content: [{ type: "text", text: "all good" }] } };
  assert.equal(inferApplications(root, id, recs([c1]), transcript(root, [quiet])), 0);
  assert.equal(inferApplications(root, id, recs([c1]), join(root, "missing.jsonl")), 0);
  assert.deepEqual(readTaskReport(root, id).inferred_applications, []);
});

test("blocking floor: a warning-only selection still gets the blocking constraints first, and the pointer counts every blocking one left out", () => {
  const warn = mkConstraint({ id: "con_warn000000", scope: ["src/a/**"], statement: "Warn only", severity: "warning" });
  const blocking = [1, 2, 3, 4, 5].map((n) => mkConstraint({ id: `con_block0000${n}`, scope: [`src/b${n}/**`], statement: `Blocking ${n}`, severity: "blocking" }));
  const live = liveSelectionRecords(recs([warn, ...blocking]));
  const onlyWarn = blockingFloor(live, [{ kind: "constraint", id: warn.id, rec: warn }]);
  assert.deepEqual(onlyWarn.records.map((r) => r.id), ["con_block00001", "con_block00002", "con_block00003", "con_warn000000"]);
  assert.equal(onlyWarn.more, 2);
  const hasOne = blockingFloor(live, [{ kind: "constraint", id: blocking[4]!.id, rec: blocking[4]! }]);
  assert.deepEqual(hasOne.records.map((r) => r.id), ["con_block00005"]);
  assert.equal(hasOne.more, 4);
});

test("brief ranking: scope-adjacent extras never displace a brief-matched decision and are reported apart", () => {
  const d = DecisionSchema.parse({ id: "dec_0000000001", title: "Fix the invoice rounding so banker rounding applies to totals", status: "accepted", decision: "", date: "2026-09-11", related_files: ["src/board.ts"], provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  const cons = Array.from({ length: 9 }, (_, i) => mkConstraint({ id: `con_bbbbbbbbb${i}`, scope: ["src/board.ts"], statement: `Zzz unrelated board rule number ${i} never drag lanes`, severity: "blocking" }));
  const out = rankRecordsForBrief({ decisions: [d], bugs: [], constraints: cons, findings: [] }, "Fix the invoice rounding so banker rounding applies to totals");
  assert.equal(out[0]!.id, "dec_0000000001");
  const extraIds = (out as unknown as { extraIds: Set<string> }).extraIds;
  assert.ok(extraIds.size >= 1 && extraIds.size <= 7, "extras fill at most cap-1 slots");
  assert.ok(out.length <= 8);
  assert.equal(out.filter(r => !extraIds.has(r.id)).length, 1, "only the decision is brief-qualified");
});

test("brief ranking: a brief-matched warning constraint is not pushed out by extra blocking ones", () => {
  const d = DecisionSchema.parse({ id: "dec_0000000002", title: "Fix the invoice rounding so banker rounding applies to totals", status: "accepted", decision: "", date: "2026-09-11", related_files: ["src/board.ts"], provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  const w = mkConstraint({ id: "con_wwwwwwwww1", scope: ["src/money.ts"], statement: "Invoice rounding must use banker rounding on totals", severity: "warning" });
  const cons = Array.from({ length: 9 }, (_, i) => mkConstraint({ id: `con_bbbbbbbbb${i}`, scope: ["src/board.ts"], statement: `Zzz unrelated board rule number ${i} never drag lanes`, severity: "blocking" }));
  const out = rankRecordsForBrief({ decisions: [d], bugs: [], constraints: [w, ...cons], findings: [] }, "Fix the invoice rounding so banker rounding applies to totals");
  const extraIds = (out as unknown as { extraIds: Set<string> }).extraIds;
  assert.ok(out.some(r => r.id === "con_wwwwwwwww1" && !extraIds.has(r.id)));
  assert.ok(out.some(r => r.id === "dec_0000000002"));
});

test("PostToolUse content-block tool_response lists (and {content:[...]}) yield consult ids", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_check_constraints", tool_response: [{ type: "text", text: "Checked 2 constraints\n\n• con_0e68bd5ea8 [warning/advisory_v1] Rule" }] });
  assert.deepEqual(readReportConsults(root, id), ["con_0e68bd5ea8"]);
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_check_constraints", tool_response: { content: [{ type: "text", text: "intro\n• dec_1111111111 [accepted] two" }] } });
  assert.deepEqual(readReportConsults(root, id).sort(), ["con_0e68bd5ea8", "dec_1111111111"]);
});
