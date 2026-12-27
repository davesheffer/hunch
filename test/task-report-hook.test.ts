import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ABANDONED_AFTER_MS, settleAbandonedTasks, finishReportTask, listReportTasks, listTaskSummaries, readTaskReport, recordTaskDelivery, reportHash, startReportTask } from "../src/core/taskReport.js";
import type { HookProvider } from "../src/core/agenthook.js";
import { promptTaskId, taskInstruction } from "../src/core/taskReportHook.js";
import { verificationLauncher } from "../src/core/verifyLauncher.js";
import { DEFAULT_CHECK_TIMEOUT_MS } from "../src/core/taskReportEvidence.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import type { AssembledContext } from "../src/store/hunchStore.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";

const cli = resolve("src/cli/index.ts");
function fixture(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-report-hook-"));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  return root;
}
// The per-session injection cache lives in the OS tmpdir keyed by session_id, and
// these tests reuse session ids; a per-fixture tmpdir keeps one test's dedup state
// out of the next.
function hook(root: string, event: string, extra: Record<string, unknown> = {}, provider = "claude") {
  const tmp = join(root, ".tmp");
  mkdirSync(tmp, { recursive: true });
  const output = execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", provider], {
    cwd: root, env: { ...process.env, HUNCH_PIPELINE: "0", HUNCH_QUIET_EMPTY: "0", TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    input: JSON.stringify({ hook_event_name: event, cwd: root, session_id: "session-a", prompt_id: "prompt-a", ...extra }), encoding: "utf8",
  }).trim();
  return output ? JSON.parse(output) : null;
}

/** These tests read the whole card; the default shows one line, and only when something happened. */
function showCard(root: string) {
  const file = join(root, ".hunch", "local.json");
  writeFileSync(file, JSON.stringify({ ...(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}), reportPresentation: "full" }));
}

test("native Stop stays silent for a prompt with no observation, closes the task as a host close, and the empty row stays ledger-only", t => {
  const root = fixture(t);
  const prompt = hook(root, "UserPromptSubmit", { prompt: "PRIVATE_PROMPT_SENTINEL" });
  const [task] = listReportTasks(root);
  assert.ok(task, "host must start reporting before the model can skip its instructions");
  // The title lives in the ledger; the instruction spends no characters on it.
  assert.equal(task.title, "Assistant task");
  assert.doesNotMatch(prompt.hookSpecificOutput.additionalContext, /Claude task/);
  assert.match(prompt.hookSpecificOutput.additionalContext, new RegExp(task.task_id));
  assert.equal(hook(root, "Stop"), null, "no delivery, check, save or denial: nothing to print (dec_77d99014e0's sibling: silence only where there is no evidence to show)");
  assert.equal(readFileSync(join(root, ".hunch-cache", "served.db")).includes(Buffer.from("PRIVATE_PROMPT_SENTINEL")), false);
  const closed = listReportTasks(root)[0]!;
  assert.equal(closed.state, "completed", "the turn ended: the ledger says so without the agent's cooperation");
  assert.equal(closed.closed_by, "host");
  assert.equal(existsSync(join(root, ".hunch", "tasks")), false, "an empty task never becomes a graph record");
  const [summary] = listTaskSummaries(root);
  assert.equal(summary?.task.task_id, task.task_id);
  assert.equal(summary?.empty, true, "the ledger still shows the prompt never touched Hunch");
});

test("a prompt that follows another in the same session continues its task; the episode's record is written under the first task's id", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskRecordsFlush: "batch" }));
  hook(root, "UserPromptSubmit", { prompt_id: "p1" });
  const [first] = listReportTasks(root);
  assert.ok(first);
  assert.equal(first.continues, undefined, "the first prompt of a session starts an episode");
  assert.ok(first.session_key?.startsWith("sha256:"), "the session is kept as a hash, never as the identifier");
  assert.equal(readFileSync(join(root, ".hunch-cache", "served.db")).includes(Buffer.from("session-a")), false, "the host session identifier is not retained");
  hook(root, "Stop", { prompt_id: "p1" });
  // "next": a follow-up prompt within the window in the same session.
  hook(root, "UserPromptSubmit", { prompt_id: "p2" });
  const second = listReportTasks(root).find(x => x.task_id !== first.task_id)!;
  assert.equal(second.continues, first.task_id);
  assert.equal(second.episode, first.task_id);
  execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", second.task_id, "--json", "--", process.execPath, "-e", "process.exit(0)"], { cwd: root, encoding: "utf8" });
  hook(root, "Stop", { prompt_id: "p2" });
  assert.equal(existsSync(join(root, ".hunch", "tasks", `${second.task_id}.json`)), false, "no record per prompt");
  const episode = JSON.parse(readFileSync(join(root, ".hunch", "tasks", `${first.task_id}.json`), "utf8")) as { id: string; checks: unknown[]; provenance: { evidence: string[] } };
  assert.equal(episode.id, first.task_id, "the episode's record carries the head's id");
  assert.equal(episode.checks.length, 1, "the follow-up prompt's check lives in the episode record");
  assert.deepEqual(episode.provenance.evidence, [`hunch report ${first.task_id}`, `hunch report ${second.task_id}`]);
  // A third prompt continues the same episode; another session never does.
  hook(root, "UserPromptSubmit", { prompt_id: "p3" });
  const third = listReportTasks(root).find(x => ![first.task_id, second.task_id].includes(x.task_id))!;
  assert.equal(third.continues, second.task_id);
  assert.equal(third.episode, first.task_id);
  hook(root, "UserPromptSubmit", { session_id: "session-b", prompt_id: "p1" });
  const other = listReportTasks(root).find(x => x.session_key !== first.session_key)!;
  assert.equal(other.continues, undefined);
  assert.equal(other.episode, undefined);
  const [row] = listTaskSummaries(root).filter(s => s.task.task_id === second.task_id);
  assert.equal(row?.task.episode, first.task_id, "summaries expose the episode for host views");
});

test("Stop keeps the record of a task with observations, a continuation reopens it, and an explicit finish overrides the host close", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskRecordsFlush: "batch" }));
  hook(root, "UserPromptSubmit");
  const [task] = listReportTasks(root);
  const verify = () => execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", task!.task_id, "--json", "--", process.execPath, "-e", "process.exit(0)"], { cwd: root, encoding: "utf8" });
  verify();
  showCard(root);
  const stop = hook(root, "Stop");
  assert.match(stop.systemMessage, /Checked .*passed/);
  let row = listReportTasks(root)[0]!;
  assert.equal(row.state, "completed");
  assert.equal(row.closed_by, "host");
  const recordPath = join(root, ".hunch", "tasks", `${task!.task_id}.json`);
  assert.ok(existsSync(recordPath), "the host close persists the graph record; the agent never called finish");
  const first = JSON.parse(readFileSync(recordPath, "utf8")) as { checks: unknown[]; state: string };
  assert.equal(first.checks.length, 1);
  assert.equal(first.state, "completed");
  // The turn continued (another hook blocked, or the prompt resumed): a new
  // observation reopens the host-closed task instead of failing.
  verify();
  row = listReportTasks(root)[0]!;
  assert.equal(row.state, "open", "a host close is provisional");
  assert.equal(row.closed_by, undefined);
  hook(root, "Stop");
  row = listReportTasks(root)[0]!;
  assert.equal(row.state, "completed");
  assert.equal((JSON.parse(readFileSync(recordPath, "utf8")) as { checks: unknown[] }).checks.length, 2, "the record is refreshed from the report at the next Stop");
  // The agent's explicit outcome wins over the host's provisional one.
  const explicit = finishReportTask(root, task!.task_id, "interrupted");
  assert.equal(explicit.state, "interrupted");
  assert.equal(explicit.closed_by, "agent");
  assert.throws(() => finishReportTask(root, task!.task_id, "completed"), /different outcome/, "an agent close is final");
});

const verifyTask = (root: string, taskId: string) => execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", taskId, "--json", "--", process.execPath, "-e", "process.exit(0)"], { cwd: root, encoding: "utf8" });
function deliverTo(root: string, taskId: string): string {
  const ctx = { target: "src/config.js", constraints: [], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  ctx.constraints.push({ id: "con_preserve", type: "architecture", statement: "Preserve existing settings", scope: ["src/config.js"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_from: "2026-09-11T00:00:00.000Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  const record = { record_id: "con_preserve", kind: "constraints", title: "Preserve existing settings", lesson: "Merge settings.", content_hash: reportHash("fixture record revision"), recorded_at: "2026-09-11T00:00:00.000Z" };
  return recordTaskDelivery(root, taskId, buildDeliveryEnvelope(ctx), [record], undefined, "src/config.js");
}

test("a prompt interrupted before its Stop is closed when the session's next prompt arrives, and its evidence reaches the episode record (#263)", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskRecordsFlush: "batch" }));
  hook(root, "UserPromptSubmit", { prompt_id: "p1" });
  const [first] = listReportTasks(root);
  verifyTask(root, first!.task_id);
  // No Stop: the user interrupted the turn. The session's next prompt arrives.
  hook(root, "UserPromptSubmit", { prompt_id: "p2" });
  const rows = listReportTasks(root);
  const interrupted = rows.find(r => r.task_id === first!.task_id)!;
  assert.equal(interrupted.state, "completed", "the interrupted prompt's task is over once the session moved on");
  assert.equal(interrupted.closed_by, "host");
  const second = rows.find(r => r.task_id !== first!.task_id)!;
  assert.equal(second.state, "open", "the new prompt's own task stays open");
  assert.equal(second.continues, first!.task_id, "an open task is the session's current work whatever its age");
  const recordPath = join(root, ".hunch", "tasks", `${first!.task_id}.json`);
  assert.ok(existsSync(recordPath), "the interrupted prompt's evidence became a record without any Stop");
  assert.equal((JSON.parse(readFileSync(recordPath, "utf8")) as { checks: unknown[] }).checks.length, 1);
  hook(root, "Stop", { prompt_id: "p2" });
  const episode = JSON.parse(readFileSync(recordPath, "utf8")) as { provenance: { evidence: string[] } };
  assert.deepEqual(episode.provenance.evidence, [`hunch report ${first!.task_id}`, `hunch report ${second.task_id}`]);
});

test("an observation naming an older host-closed task lands on the session's newest task; verification keeps its own task; an agent close stays closed (#266)", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskRecordsFlush: "batch" }));
  hook(root, "UserPromptSubmit", { prompt_id: "p1" });
  const [first] = listReportTasks(root);
  hook(root, "Stop", { prompt_id: "p1" });
  hook(root, "UserPromptSubmit", { prompt_id: "p2" });
  const second = listReportTasks(root).find(r => r.task_id !== first!.task_id)!;
  // The agent reuses p1's id for p2's context call, as the grounding tells it to.
  deliverTo(root, first!.task_id);
  assert.equal(readTaskReport(root, first!.task_id).task.state, "completed", "the old task is not reopened: no Stop would close it again");
  assert.equal(readTaskReport(root, first!.task_id).deliveries.length, 0);
  assert.equal(readTaskReport(root, second.task_id).deliveries.length, 1, "the observation is the current prompt's work");
  // A verification result must match its start, so a check on the old id stays there and reopens it.
  verifyTask(root, first!.task_id);
  assert.equal(readTaskReport(root, first!.task_id).task.state, "open");
  hook(root, "Stop", { prompt_id: "p2" });
  assert.equal(listReportTasks(root).find(r => r.task_id === first!.task_id)!.state, "completed", "Stop closes what an earlier prompt left open");
  assert.equal(readTaskReport(root, first!.task_id).checks.length, 1);
  // The agent closed the newest task for good: a late observation naming the old one falls back to reopening it.
  finishReportTask(root, second.task_id, "completed");
  deliverTo(root, first!.task_id);
  assert.equal(readTaskReport(root, second.task_id).task.closed_by, "agent");
  assert.equal(readTaskReport(root, first!.task_id).task.state, "open");
  assert.equal(readTaskReport(root, first!.task_id).deliveries.length, 1);
});

test("a host notification turn continues the session's latest task instead of opening a row of its own (#269)", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt_id: "p1", prompt: "do it" });
  const [first] = listReportTasks(root);
  hook(root, "Stop", { prompt_id: "p1" });
  const notice = hook(root, "UserPromptSubmit", { prompt_id: "n1", prompt: "<task-notification>\n<task-id>abc</task-id>\n<status>completed</status>\n</task-notification>" });
  assert.equal(listReportTasks(root).length, 1, "no ledger row for a notification");
  assert.match(notice.hookSpecificOutput.additionalContext, new RegExp(first!.task_id), "the instruction names the task the notification belongs to");
  assert.equal(hook(root, "Stop", { prompt_id: "n1" }), null);
  assert.equal(listReportTasks(root)[0]!.state, "completed");
  // Without a session task, a notification is just a prompt.
  hook(root, "UserPromptSubmit", { session_id: "session-b", prompt_id: "n2", prompt: "<task-notification>\n</task-notification>" });
  assert.equal(listReportTasks(root).length, 2);
});

test("native Stop shows the card as soon as a check is observed, even when the agent never called a tool", t => {
  const root = fixture(t);
  showCard(root);
  hook(root, "UserPromptSubmit");
  const [task] = listReportTasks(root);
  execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", task!.task_id, "--json", "--", process.execPath, "-e", "process.exit(0)"], { cwd: root, encoding: "utf8" });
  const stop = hook(root, "Stop");
  assert.match(stop.systemMessage, /No task-linked delivery observed/);
  assert.match(stop.systemMessage, /Checked .*passed/);
  assert.match(stop.systemMessage, /Evidence  hunch report htask_[a-f0-9]{24} --html/, "the evidence view is rendered on demand, not written per prompt");
  assert.equal(stop.decision, undefined, "report presentation never blocks Stop");
  assert.equal(stop.hookSpecificOutput, undefined, "report does not ask the model to continue");
});

test("host identities separate prompts and sessions; old hosts never borrow a recent task", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit");
  showCard(root);
  const first = listReportTasks(root)[0]!;
  hook(root, "UserPromptSubmit");
  assert.equal(listReportTasks(root).length, 1);
  hook(root, "UserPromptSubmit", { prompt_id: "prompt-b" });
  hook(root, "UserPromptSubmit", { session_id: "session-b" });
  assert.equal(listReportTasks(root).length, 3);
  execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", first.task_id, "--json", "--", process.execPath, "-e", "process.exit(0)"], { cwd: root, encoding: "utf8" });
  assert.match(hook(root, "Stop").systemMessage, new RegExp(first.task_id));
  const legacy = hook(root, "Stop", { prompt_id: undefined });
  assert.match(legacy.systemMessage, /exact prompt identifier/);
  assert.doesNotMatch(legacy.systemMessage, /htask_/);
  assert.match(hook(root, "Stop", { prompt_id: "never-started" }).systemMessage, /unavailable/);
});

test("presentation opt-out, disabled hooks, wrong worktree and malformed identifiers stay safe", t => {
  const root = fixture(t), other = fixture(t);
  hook(root, "UserPromptSubmit");
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ reportPresentation: false }));
  assert.equal(hook(root, "Stop"), null);
  assert.equal(hook(root, "Stop", { prompt_id: undefined }), null);
  writeFileSync(join(root, ".hunch", "local.json"), "{}");
  assert.equal(hook(root, "Stop", { cwd: other }), null);
  assert.equal(hook(root, "Stop", { prompt_id: "x".repeat(1025) }), null);
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: "off" }));
  assert.equal(hook(root, "Stop"), null);
});

test("native pre-edit injections appear in the exact prompt report; deltas do not invent deliveries", t => {
  const root = fixture(t);
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "config.ts"), "export const settings = {};\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.json.put("constraints", mkConstraint({ id: "con_hook_report", statement: "Preserve existing settings", scope: ["src/config.ts"], severity: "blocking" }));
  store.reindex(); store.close();
  hook(root, "UserPromptSubmit");
  const first = listReportTasks(root)[0]!;
  const input = { tool_name: "Edit", tool_input: { file_path: join(root, "src", "config.ts"), new_string: "merge settings" } };
  const edit = hook(root, "PreToolUse", input);
  assert.match(edit.hookSpecificOutput.additionalContext, /Preserve existing settings/);
  assert.match(edit.systemMessage, /^Hunch recalled: Preserve existing settings$/, "the first delivery in a prompt shows the user one line");
  assert.equal(readTaskReport(root, first.task_id).deliveries.length, 1);
  const repeat = hook(root, "PreToolUse", input);
  assert.equal(repeat, null, "a repeat delivery says nothing, to the agent or the person");
  assert.equal(readTaskReport(root, first.task_id).deliveries.length, 1);
  assert.equal(hook(root, "Stop"), null, "memory that only arrived is not news: the person was told once, at the edit");
  showCard(root);
  assert.match(hook(root, "Stop").systemMessage, /Recalled.*Preserve existing settings/);
  hook(root, "UserPromptSubmit", { prompt_id: "prompt-b" });
  const second = listReportTasks(root)[0]!;
  const fresh = hook(root, "PreToolUse", { ...input, prompt_id: "prompt-b" });
  assert.match(fresh.systemMessage, /Hunch recalled: Preserve existing settings/, "deduplication is per task, so a new prompt hears the lesson once more");
  assert.equal(readTaskReport(root, second.task_id).deliveries.length, 1, "a previous prompt's delta cannot substitute for a full receipt");
  assert.notEqual(readTaskReport(root, first.task_id).deliveries[0]!.occurrence_id, readTaskReport(root, second.task_id).deliveries[0]!.occurrence_id);
});

test("strict denial is retained in its prompt report without claiming host compliance", t => {
  const root = fixture(t);
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "config.ts"), "export const settings = {};\n");
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: "strict" }));
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.json.put("constraints", mkConstraint({ id: "con_denial_report", statement: "PRIVATE_REFUSAL_SENTINEL", scope: ["src/config.ts"], severity: "blocking", match: "replace settings" }));
  store.reindex(); store.close();
  hook(root, "UserPromptSubmit");
  const task = listReportTasks(root)[0]!;
  const input = { tool_name: "Edit", tool_input: { file_path: join(root, "src", "config.ts"), new_string: "replace settings" } };
  const denied = hook(root, "PreToolUse", input);
  assert.equal(denied.hookSpecificOutput.permissionDecision, "deny");
  const report = readTaskReport(root, task.task_id) as unknown as { refusals?: Array<{ kind: string; record_id: string; outcome: string }> };
  assert.equal(report.refusals?.length, 1, "an emitted denial must be visible in the exact task report");
  assert.equal(report.refusals[0]!.record_id, "con_denial_report");
  assert.equal(report.refusals[0]!.outcome, "denial-emitted");
  assert.equal(hook(root, "Stop").systemMessage, `Hunch: stopped an edit (con_denial_report). Details: hunch report ${task.task_id}`);
  showCard(root);
  assert.match(hook(root, "Stop").systemMessage, /Denial emitted/);
  // An unidentified prompt must not attach to the most recent task.
  hook(root, "PreToolUse", { ...input, prompt_id: undefined });
  assert.equal((readTaskReport(root, task.task_id) as unknown as typeof report).refusals?.length, 1);
});

test("Codex hooks open the same per-prompt report from turn_id and never share a task with Claude Code", t => {
  const root = fixture(t);
  const prompt = hook(root, "UserPromptSubmit", { prompt_id: undefined, turn_id: "turn-1", prompt: "codex prompt" }, "codex");
  const [task] = listReportTasks(root);
  assert.ok(task, "Codex's UserPromptSubmit opens the report natively");
  assert.equal(task.title, "Assistant task");
  assert.match(prompt.hookSpecificOutput.additionalContext, new RegExp(task.task_id));
  assert.equal(hook(root, "Stop", { prompt_id: undefined, turn_id: "turn-1" }, "codex"), null, "nothing observed yet: silent");
  execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", task.task_id, "--json", "--", process.execPath, "-e", "process.exit(0)"], { cwd: root, encoding: "utf8" });
  showCard(root);
  const stop = hook(root, "Stop", { prompt_id: undefined, turn_id: "turn-1" }, "codex").systemMessage;
  assert.match(stop, new RegExp(task.task_id));
  assert.match(stop, /Hunch · Assistant task/);
  assert.doesNotMatch(stop, /Claude task/);
  hook(root, "UserPromptSubmit", { prompt_id: "turn-1" }, "claude");
  assert.equal(listReportTasks(root).length, 2, "same session/prompt strings on another host are a different task");
});

test("native SubagentStart grounding carries exact cwd and fails closed on supplied invalid cwd", t => {
  const root = fixture(t), other = fixture(t);
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.json.put("constraints", mkConstraint({ id: "con_subagent_cwd", statement: "PRIVATE_NONEMPTY_STORE_SENTINEL", scope: ["src/**"], severity: "blocking" }));
  store.reindex(); store.close();
  for (const provider of ["claude", "codex"]) {
    const routed = hook(root, "SubagentStart", { agent_type: "general" }, provider);
    assert.ok(routed, `${provider} delegated agents need a routing instruction`);
    assert.match(routed.hookSpecificOutput.additionalContext, /PRIVATE_NONEMPTY_STORE_SENTINEL/);
    assert.match(routed.hookSpecificOutput.additionalContext, new RegExp(`cwd: ${JSON.stringify(realpathSync.native(root)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.equal(hook(root, "SubagentStart", { agent_type: "general", cwd: other }, provider), null, "a foreign payload cwd must suppress current-root memory too");
    assert.equal(hook(root, "SubagentStart", { agent_type: "general", cwd: 42 }, provider), null, "a malformed supplied cwd must suppress current-root memory too");
  }
});

test("an in-flight pre-upgrade native task keeps its legacy title and still receives its task ID", t => {
  const root = fixture(t);
  const id = promptTaskId(root, "session-a", "turn-legacy", null, "codex");
  startReportTask(root, "Claude task", id);
  const prompt = hook(root, "UserPromptSubmit", { prompt_id: undefined, turn_id: "turn-legacy" }, "codex");
  assert.match(prompt.hookSpecificOutput.additionalContext, new RegExp(id));
  assert.equal(listReportTasks(root).length, 1);
  assert.equal(listReportTasks(root)[0]!.title, "Claude task", "the persisted legacy title is untouched");
});

test("prompt-derived titles are opt-in: the default retains no prompt text, the opt-in keeps a bounded first line", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskTitles: "prompt" }));
  const prompt = hook(root, "UserPromptSubmit", { prompt: "Fix the settings merge so nested overrides survive\nsecond line is never used" });
  const [task] = listReportTasks(root);
  assert.equal(task!.title, "Fix the settings merge so nested overrides survive");
  assert.match(prompt.hookSpecificOutput.additionalContext, new RegExp(task!.task_id));
  // A credential-looking prompt keeps the generic title even when opted in.
  const secret = hook(root, "UserPromptSubmit", { prompt: "-----BEGIN PRIVATE KEY-----\nabc", prompt_id: "prompt-b" });
  const secretTask = listReportTasks(root).find(x => secret.hookSpecificOutput.additionalContext.includes(x.task_id));
  assert.equal(secretTask?.title, "Assistant task", "a credential-looking prompt never names itself");
  assert.equal(readFileSync(join(root, ".hunch-cache", "served.db")).includes(Buffer.from("BEGIN PRIVATE KEY")), false);
  // The model paraphrasing the title on hunch_task start must not fork a task: the same
  // identity re-opened with the persisted title is the only valid answer.
  const again = hook(root, "UserPromptSubmit", { prompt: "Fix the settings merge so nested overrides survive\nsecond line is never used" });
  assert.equal(listReportTasks(root).filter(x => x.task_id === task!.task_id).length, 1);
  assert.match(again.hookSpecificOutput.additionalContext, new RegExp(task!.task_id));
});

test("where the host reports check results, the prompt hook asks for no start, finish or verify command", t => {
  const root = fixture(t);
  const prompt = hook(root, "UserPromptSubmit");
  const [task] = listReportTasks(root);
  const text = prompt.hookSpecificOutput.additionalContext as string;
  assert.ok(text.includes(`Hunch task for this prompt: ${task!.task_id}`), text);
  assert.doesNotMatch(text, /task verify|hunch_task|verification_argv/);
  assert.match(text, /records your test runs and closes by itself/);
  assert.match(text, /tests that cover your change/, "the hint steers to targeted tests");
  assert.match(text, /CI's job/, "the hint leaves the full suite to CI");
});

test("where the host reports no check result, the verify command is printed inline and no start call is asked for (dec_0bf3bda2c1)", () => {
  const id = "htask_0123456789abcdef01234567";
  const text = taskInstruction({ task_id: id, title: "t" }, "\"/repo\"", "codex");
  // The one thing hunch_task start used to supply is now in the instruction.
  assert.ok(text.includes(` task verify ${id} -- `), `no inline verify command in: ${text}`);
  assert.ok(text.includes(verificationLauncher().argv.at(-1)!), "the inline command names this installation's CLI entry");
  assert.doesNotMatch(text, /action: "start"/, "the hook must not ask for a start call");
  assert.doesNotMatch(text, /verification_argv/);
  assert.match(text, /Never call hunch_task start for it/, "the no-start clause belongs to the path that printed the command");
  assert.match(text, /--timeout <seconds>/, "the timeout budget survives the inline form");
  assert.match(text, /tests that cover your change/, "the hint steers to targeted tests");
  assert.match(text, /CI's job/, "the hint leaves the full suite to CI");
  // No finish call is asked for, and the host close is what makes that safe.
  assert.match(text, /The stop hook closes this task and shows its card, so no hunch_task\(action: "finish"\) call is needed/);
});

test("the prompt hook prints the reminder and full task rules once per session, then a compact line; compaction restores the full form (#370)", t => {
  const root = fixture(t);
  const ctx = (prompt_id: string, extra: Record<string, unknown> = {}) =>
    hook(root, "UserPromptSubmit", { prompt_id, ...extra }).hookSpecificOutput.additionalContext as string;
  const first = ctx("p1");
  assert.match(first, /Hunch, this project's memory,/, "the first prompt carries the availability reminder");
  assert.match(first, /tests that cover your change/, "the first prompt carries the full rules");
  const second = ctx("p2");
  const id2 = /htask_[a-f0-9]{24}/.exec(second)?.[0];
  assert.ok(id2 && !first.includes(id2), "each prompt still gets its own ID");
  assert.doesNotMatch(second, /this project's memory,/, "the reminder is not repeated alongside the task report");
  assert.doesNotMatch(second, /tests that cover your change/, "the generic rules are not repeated");
  assert.match(second, /closes by itself/);
  // A correction is never deduped, even mid-session.
  assert.match(ctx("p3", { prompt: "no, that's wrong — never do that again" }), /this project's memory,/);
  // Context cleared under the same session id: full rules again.
  hook(root, "SessionStart", { source: "clear" });
  assert.match(ctx("p3b"), /tests that cover your change/);
  // Compaction summarizes the rules away; the next prompt gets them in full again.
  hook(root, "PreCompact");
  assert.match(ctx("p4"), /tests that cover your change/);
});

test("the task instruction is identical in substance for every hook provider, and keeps finish mandatory where no host stop hook closes the task", () => {
  const task = { task_id: "htask_0123456789abcdef01234567", title: "Assistant task" };
  const cwd = JSON.stringify("/repo");
  // These reach this (NATIVE_PROMPT_HOSTS) and wire Stop with the prompt's id, so none is asked
  // to finish. Cursor (generation_id) and Devin (prompt_id) joined in 2.2.0, once their hooks'
  // documented ids were read. Only codex still needs the verify command.
  const claude = taskInstruction(task, cwd, "claude");
  const codex = taskInstruction(task, cwd, "codex");
  for (const text of [claude, codex, taskInstruction(task, cwd, "cursor"), taskInstruction(task, cwd, "devin")]) {
    assert.doesNotMatch(text, /Claude Code|Codex/, "host-neutral prose (con_e04226bd05)");
    assert.match(text, /The stop hook closes this task|closes by itself/);
  }
  // Every other provider — including one whose stop payload carries no native
  // prompt identity, so closeHookTask resolves nothing — keeps finish mandatory,
  // and an unknown provider falls on that same safe default.
  for (const provider of ["vscode", "antigravity", "windsurf", "nosuchhost" as HookProvider, undefined as unknown as HookProvider] as HookProvider[]) {
    let text = "";
    assert.doesNotThrow(() => { text = taskInstruction(task, cwd, provider); }, `${provider} must not throw`);
    assert.doesNotMatch(text, /no hunch_task/, `${provider}: finish is not optional where nothing is proven to close the task`);
    assert.match(text, /No stop hook closes this task, so finish it yourself/);
    assert.match(text, new RegExp(` task verify ${task.task_id} -- `), "the inline verify command is provider-independent");
    assert.doesNotMatch(text, /action: "start"/);
  }
});

test("the task instruction fails open: a launcher that throws falls back to the start-call wording and never throws (con_03a0b94b2e)", () => {
  const task = { task_id: "htask_0123456789abcdef01234567", title: "Assistant task" };
  const cwd = JSON.stringify("/repo");
  const broken = () => { throw new Error("tsx is not installed"); };
  let text = "";
  assert.doesNotThrow(() => { text = taskInstruction(task, cwd, "codex", broken); });
  assert.match(text, /action: "start"/, "the fallback asks for the start call, as before this change");
  assert.match(text, /verification_argv/);
  assert.doesNotMatch(text, / task verify /, "no half-built command when the launcher is unavailable");
  assert.ok(text.includes(task.task_id));
  // The fallback asks for the start call, so it must never also forbid it.
  assert.doesNotMatch(text, /never[^.]*hunch_task start/i, "the fallback must not contradict its own start call");
  assert.match(text, /action: "finish"/, "the fallback is the only source of the finish instruction on this path");
  assert.match(text, /show its card/);
  // The fallback applies whatever the provider is.
  assert.match(taskInstruction(task, cwd, "windsurf", broken), /action: "start"/);
});

test("the default verify budget stays under the 10-minute agent shell cap, and the hints state it (#42)", () => {
  // A full suite that outlives the host's Bash cap is moved to the background
  // and waited on again; the budget must make it fail fast instead.
  const BASH_CAP_MS = 10 * 60_000;
  assert.ok(DEFAULT_CHECK_TIMEOUT_MS < BASH_CAP_MS, `default ${DEFAULT_CHECK_TIMEOUT_MS} ms is not under the ${BASH_CAP_MS} ms cap`);
  const minutes = DEFAULT_CHECK_TIMEOUT_MS / 60_000;
  const text = taskInstruction({ task_id: "htask_0123456789abcdef01234567", title: "t" }, "\"/repo\"", "codex", () => ({ shell: "hunch" }));
  assert.ok(text.includes(`default budget is ${minutes} min`), `hook hint does not state the ${minutes}-minute default: ${text}`);
  const tools = readFileSync(resolve("src/mcp/taskReportTools.ts"), "utf8");
  assert.doesNotMatch(tools, /default budget is \d+ minutes/, "the MCP hint must derive its number from DEFAULT_CHECK_TIMEOUT_MS, not hard-code it");
});

test("by default a finished prompt says one line, and only when a check still fails", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit");
  const [task] = listReportTasks(root);
  const verify = (code: number) => { try { execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "task", "verify", task!.task_id, "--label", "unit tests", "--", process.execPath, "-e", `process.exit(require("fs").existsSync("ok") ? 0 : ${code})`], { cwd: root, encoding: "utf8", stdio: "pipe" }); } catch { /* the command failed on purpose */ } };
  verify(1);
  assert.equal(hook(root, "Stop").systemMessage, `Hunch: still failing: unit tests. Details: hunch report ${task!.task_id}`);
  writeFileSync(join(root, "ok"), "");
  verify(1);
  assert.equal(hook(root, "Stop"), null, "the same check passed later: nothing to say");
  assert.equal(hook(root, "Stop", { prompt_id: undefined }), null, "a host without prompt ids gets no notice per turn");
});

test("a prompt that was given in the folder above the project has no task here, and its end says nothing", t => {
  const root = fixture(t);
  assert.equal(hook(root, "Stop", { prompt_id: "given-above" }), null);
});

test("a bare follow-up goes on in the task before it: no new line, and what is recorded lands there", t => {
  const root = fixture(t);
  hook(root, "UserPromptSubmit", { prompt_id: "p1", prompt: "add the orders page" });
  const [task] = listReportTasks(root);
  hook(root, "Stop", { prompt_id: "p1" });
  for (const [i, prompt] of ["yes", "ok, go on", "thanks"].entries()) {
    assert.equal(hook(root, "UserPromptSubmit", { prompt_id: `f${i}`, prompt }), null, prompt);
    assert.equal(listReportTasks(root)[0]!.state, "open");
    deliverTo(root, task!.task_id);
    hook(root, "Stop", { prompt_id: `f${i}` });
  }
  assert.equal(listReportTasks(root).length, 1);
  assert.equal(readTaskReport(root, task!.task_id).deliveries.length, 3);
  assert.equal(readTaskReport(root, task!.task_id).task.state, "completed");
  // The line went with the context: it comes again.
  hook(root, "PreCompact");
  assert.match(JSON.stringify(hook(root, "UserPromptSubmit", { prompt_id: "p5", prompt: "go on" })), new RegExp(task!.task_id));
  // A real request is a task of its own, and a session's first word has nothing to go on with.
  assert.match(JSON.stringify(hook(root, "UserPromptSubmit", { prompt_id: "p6", prompt: "now the invoices" })), /htask_/);
  assert.equal(listReportTasks(root).length, 2);
  hook(root, "UserPromptSubmit", { session_id: "session-b", prompt_id: "p1", prompt: "go on" });
  assert.equal(listReportTasks(root).length, 3);
});

test("the task of a killed session is closed and recorded a day later, as of when it was last seen", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskRecordsFlush: "batch" }));
  hook(root, "UserPromptSubmit", { prompt_id: "p1", prompt: "add the orders page" });
  const [task] = listReportTasks(root);
  deliverTo(root, task!.task_id);
  const none = () => new Set<string>(), later = Date.now() + ABANDONED_AFTER_MS + 120_000;
  assert.deepEqual(settleAbandonedTasks(root, none), [], "today it may still be at work");
  assert.deepEqual(settleAbandonedTasks(root, (keys) => keys, later), [], "a session that still does something keeps its task");
  assert.deepEqual(settleAbandonedTasks(root, none, later), [task!.task_id]);
  const closed = listReportTasks(root)[0]!;
  assert.equal(closed.closed_by, "host");
  assert.ok(Date.parse(closed.finished_at!) < Date.now() + 61_000, "not a day of other people's work");
  assert.deepEqual(settleAbandonedTasks(root, none, later), []);
  deliverTo(root, task!.task_id);
  assert.equal(readTaskReport(root, task!.task_id).task.state, "open", "the session came back after all");
});

test("a session that starts closes and records what a killed one left open", t => {
  const root = fixture(t);
  writeFileSync(join(root, ".hunch", "local.json"), JSON.stringify({ taskRecordsFlush: "batch" }));
  hook(root, "UserPromptSubmit", { prompt_id: "p1", prompt: "add the orders page" });
  const [task] = listReportTasks(root);
  verifyTask(root, task!.task_id);
  const ago = new Date(Date.now() - 2 * ABANDONED_AFTER_MS).toISOString();
  const db = new DatabaseSync(join(root, ".hunch-cache", "served.db"));
  db.prepare("UPDATE report_tasks SET body = json_set(body, '$.started_at', ?)").run(ago);
  db.prepare("UPDATE report_events SET at = ?").run(ago);
  db.close();
  hook(root, "SessionStart", { session_id: "session-b", source: "startup" });
  assert.equal(listReportTasks(root)[0]!.state, "completed");
  assert.ok(existsSync(join(root, ".hunch", "tasks", `${task!.task_id}.json`)));
});
