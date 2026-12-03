import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { liveSelectionRecords, nonTaskPromptReason, selectForTask } from "../src/core/taskSelection.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { finishReportTask, listReportTasks, readReportConsults, readTaskReport, recordTaskDelivery, reportHash, PROMPT_DELIVERY_TARGET, summarizeTaskReport, taskReportStats } from "../src/core/taskReport.js";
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

function deliver(root: string, taskId: string, id: string, target = "src/a.ts") {
  const ctx = { target: "src/a.ts", constraints: [{ id, type: "architecture", statement: "x", scope: ["src/a.ts"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } }], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  const env = buildDeliveryEnvelope(ctx);
  recordTaskDelivery(root, taskId, env, [{ record_id: id, kind: "constraints", title: "Rule", lesson: "Keep it.", content_hash: reportHash(`rev ${id}`), recorded_at: null }], undefined, target);
}
function transcript(root: string, lines: unknown[]) {
  const p = join(root, "t.jsonl");
  writeFileSync(p, lines.map(l => JSON.stringify(l)).join("\n"));
  return p;
}
const later = () => new Date(Date.now() + 60_000).toISOString();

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

test("an edit's own pre-edit grounding counts: the edit is timed by its tool_result", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  const asked = new Date(Date.now() - 60_000).toISOString();
  deliver(root, id, "con_aaaaaaaaaa"); // PreToolUse grounding: after the tool_use, before the result
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/a.ts"] });
  const use = { type: "assistant", timestamp: asked, message: { content: [{ type: "tool_use", id: "tg", name: "Edit", input: { file_path: join(root, "src", "a.ts") } }] } };
  const before = { type: "user", timestamp: asked, message: { content: [{ type: "tool_result", tool_use_id: "tg", is_error: false }] } };
  assert.equal(inferApplications(root, id, recs([c1]), transcript(root, [use, before])), 0, "edit finished before delivery does not count");
  const after = { type: "user", timestamp: later(), message: { content: [{ type: "tool_result", tool_use_id: "tg", is_error: false }] } };
  assert.equal(inferApplications(root, id, recs([c1]), transcript(root, [use, after])), 1);
  assert.deepEqual(readTaskReport(root, id).inferred_applications.map(a => `${a.record_id}:${a.signal}`), ["con_aaaaaaaaaa:edit"]);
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

test("PostToolUse content-block tool_response lists (and {content:[...]}) yield consult ids", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_check_constraints", tool_response: [{ type: "text", text: "Checked 2 constraints\n\n• con_0e68bd5ea8 [warning/advisory_v1] Rule" }] });
  assert.deepEqual(readReportConsults(root, id), ["con_0e68bd5ea8"]);
  hook(root, "PostToolUse", { tool_name: "mcp__hunch__hunch_check_constraints", tool_response: { content: [{ type: "text", text: "intro\n• dec_1111111111 [accepted] two" }] } });
  assert.deepEqual(readReportConsults(root, id).sort(), ["con_0e68bd5ea8", "dec_1111111111"]);
});

test("a (prompt)-list delivery is never grounding: nothing inferred", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa", PROMPT_DELIVERY_TARGET);
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/a.ts"] });
  const use = { type: "assistant", timestamp: later(), message: { content: [{ type: "tool_use", id: "tp", name: "Edit", input: { file_path: join(root, "src", "a.ts") } }] } };
  const res = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tp", is_error: false }] } };
  assert.equal(inferApplications(root, id, recs([c1]), transcript(root, [use, res])), 0);
  const s = taskReportStats(root);
  assert.ok(s.with_inferred <= s.with_delivery);
});

test("final text: host last_assistant_message overrides the transcript; absent falls back", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa");
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/zzz.ts"] });
  const old = { type: "assistant", timestamp: later(), message: { content: [{ type: "text", text: "stale: nothing here" }] } };
  const p = transcript(root, [old]);
  assert.equal(inferApplications(root, id, recs([c1]), p), 0);
  assert.equal(inferApplications(root, id, recs([c1]), p, "honoured con_aaaaaaaaaa"), 1, "override wins");
  const root2 = fixture(t);
  hook(root2, "UserPromptSubmit", { prompt: "work" });
  const id2 = listReportTasks(root2)[0]!.task_id;
  deliver(root2, id2, "con_aaaaaaaaaa");
  const cited = { type: "assistant", timestamp: later(), message: { content: [{ type: "text", text: "see con_aaaaaaaaaa" }] } };
  assert.equal(inferApplications(root2, id2, recs([c1]), transcript(root2, [cited]), undefined), 1, "fallback to transcript");
});

test("subagent transcript edits count as edit", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "con_aaaaaaaaaa");
  const c1 = mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/a.ts"] });
  const quiet = { type: "assistant", timestamp: later(), message: { content: [{ type: "text", text: "all good" }] } };
  const p = transcript(root, [quiet]);
  assert.equal(inferApplications(root, id, recs([c1]), p), 0);
  mkdirSync(join(root, "t", "subagents"), { recursive: true });
  const use = { type: "assistant", timestamp: later(), message: { content: [{ type: "tool_use", id: "ts", name: "Edit", input: { file_path: join(root, "src", "a.ts") } }] } };
  const res = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "ts", is_error: false }] } };
  writeFileSync(join(root, "t", "subagents", "agent-1.jsonl"), [use, res].map(l => JSON.stringify(l)).join("\n"));
  assert.equal(inferApplications(root, id, recs([c1]), p), 1);
  assert.deepEqual(readTaskReport(root, id).inferred_applications.map(a => a.signal), ["edit"]);
});

test("cited uses an id boundary", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt: "work" });
  const id = listReportTasks(root)[0]!.task_id;
  deliver(root, id, "dec_abc123");
  const d = { id: "dec_abc123", related_files: ["src/zzz.ts"] };
  const r = { decisions: [d], bugs: [], constraints: [], findings: [] } as unknown as Parameters<typeof inferApplications>[2];
  const say = (text: string) => transcript(root, [{ type: "assistant", timestamp: later(), message: { content: [{ type: "text", text }] } }]);
  assert.equal(inferApplications(root, id, r, say("saw dec_abc123x here")), 0);
  assert.equal(inferApplications(root, id, r, say("applied (dec_abc123).")), 1);
});
