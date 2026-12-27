import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isolatedCliEnv, mkConstraint, tempStore, tsxLoaderUrl } from "./helpers.js";
import { observedCheck, summaryResult } from "../src/core/observedCheck.js";
import { normalizeHookEvent } from "../src/core/agenthook.js";
import { listReportTasks, readTaskReport } from "../src/core/taskReport.js";
import { currentSource } from "../src/core/taskReportEvidence.js";
import { syncRuleFiles } from "../src/integrations/ruleFiles.js";

const ok = (output = "") => ({ status: "success" as const, output });
const bad = (output = "") => ({ status: "failure" as const, output });
const verdict = (command: string, outcome: Parameters<typeof observedCheck>[1]) => observedCheck(command, outcome)?.passed ?? null;

test("observed check: the exit status counts when nothing after the check can hide it", () => {
  for (const c of ["npm test", "npm run test:unit", "cd app && npm test", "CI=1 npx --yes vitest run src/a.test.ts 2>&1", "node --test test/a.test.js", "'/opt/node22/bin/node' --import tsx --test a.ts",
    "timeout 60 pytest -q", "python3 -m pytest", "npm run lint && npm test", "npm test && echo done", "go test ./...", "cargo test", "npx tsc --noEmit", "cd app; npm test"]) {
    assert.equal(verdict(c, ok()), true, c);
  }
  for (const c of ["npm test", "cd app && npm test", "npm run lint && npm test", "cd app\nnpm test"]) assert.equal(verdict(c, bad()), false, c);
});

test("observed check: a hidden or doubtful result is never called passed", () => {
  for (const c of ["npm test | tail -5", "npm test; git status --short", "npm test || true", "npm test\necho done", "npm test &", "false || npm test", "npm test; npm run lint"]) assert.equal(verdict(c, ok("all good")), null, c);
  for (const c of ["echo npm test", "cat vitest.config.ts", "git commit -m 'npm test'", "npm test --help", "npx vitest --watch", "grep -r jest .", "npm install", "node -e 'x()'", "for f in a b; do npm test; done", "x=$(npm test)", "npm test <<EOF\nEOF", "npm 'test"]) assert.equal(verdict(c, ok("# fail 0")), null, c);
  assert.equal(verdict("npm test && npm run deploy", bad()), null, "the deploy may be what failed");
  assert.equal(verdict("npm test", { status: "unknown", output: "" }), null);
});

test("observed check: behind a pipe, the runner's own summary decides", () => {
  assert.equal(verdict("npm test 2>&1 | tail -8", ok("ℹ tests 3\nℹ pass 3\nℹ fail 0\n")), true);
  assert.equal(verdict("npm test 2>&1 | tail -8", ok("ℹ tests 3\nℹ pass 2\nℹ fail 1\n")), false);
  assert.equal(verdict("npm test; git status", ok("# pass 1\n# fail 0\n M a.js")), true);
  for (const [text, want] of [["Tests:       1 failed, 4 passed, 5 total", false], ["Tests:       5 passed, 5 total", true], ["\u001b[32m      Tests  12 passed (12)\u001b[0m", true], ["===== 3 passed in 0.12s =====", true], ["== 1 failed, 2 passed in 0.12s ==", false],
    ["test result: ok. 5 passed", true], ["test result: ok. 5 passed\ntest result: FAILED. 1 passed", false], ["ok  \texample.com/a\t0.01s\nFAIL\texample.com/b\t0.01s", false], ["  4 passing (10ms)", true], ["  4 passing (10ms)\n  1 failing", false], ["nothing here", null]] as const) assert.equal(summaryResult(text), want, text);
  const seen = observedCheck("cd a && npm test 2>&1 | tail -8", ok("# fail 0"));
  assert.deepEqual(seen, { command: "npm test", passed: true, basis: "summary" });
});

test("observed check: a command still running in the background has no result", () => {
  const post = (tool_response: unknown) => normalizeHookEvent({ hook_event_name: "PostToolUse", session_id: "s", tool_name: "Bash", tool_input: { command: "npm test" }, tool_response }, "claude")?.tool_outcome?.status;
  assert.equal(post({ stdout: "", stderr: "", backgroundTaskId: "b1" }), "unknown");
  assert.equal(post({ stdout: "x", stderr: "", interrupted: true }), "unknown");
  assert.equal(post({ stdout: "x", stderr: "", interrupted: false }), "success");
});

function session(t: { after(fn: () => void): void }) {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/\n");
  writeFileSync(join(root, "src", "a.js"), "export const a = 1;\n");
  store.json.put("constraints", mkConstraint({ id: "con_look000001", statement: "Keep a small.", scope: ["src/**"], severity: "blocking" }));
  const hook = (event: string, extra: Record<string, unknown> = {}) => {
    const r = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), resolve("src/cli/index.ts"), "hook"], { cwd: root, encoding: "utf8", env: isolatedCliEnv({ HUNCH_HOOK_DAEMON: "0", CLAUDE_PROJECT_DIR: root }),
      input: JSON.stringify({ hook_event_name: event, session_id: `look-${root}`, prompt_id: "p1", cwd: root, ...extra }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } } : {};
  };
  return { root, store, hook };
}

test("observed check: a normal test run is the task's check, once, and goes stale with the source", (t) => {
  const { root, hook } = session(t);
  const said = hook("UserPromptSubmit", { prompt: "change a" }).hookSpecificOutput!.additionalContext!;
  assert.match(said, /records your test runs and closes by itself/);
  assert.doesNotMatch(said, /task verify/);
  const task = listReportTasks(root)[0]!.task_id;
  const run = { tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "toolu_1", tool_response: { stdout: "", stderr: "" } };
  hook("PostToolUse", run);
  hook("PostToolUse", run);
  hook("PostToolUseFailure", { tool_name: "Bash", tool_input: { command: "npx tsc --noEmit" }, tool_use_id: "toolu_2", error: "Exit code 2\nsrc/a.js(1,1): error" });
  hook("PostToolUse", { tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: "toolu_3", tool_response: { stdout: "a", stderr: "" } });
  const checks = () => readTaskReport(root, task, currentSource(root)).checks;
  assert.deepEqual(checks().map((c) => [c.label, c.exit_code, c.source, c.current]), [["npm test", 0, "host-observed", true], ["npx tsc --noEmit", 2, "host-observed", true]]);
  writeFileSync(join(root, "src", "a.js"), "export const a = 2;\n");
  assert.deepEqual(checks().map((c) => c.current), [false, false]);
});

test("rule files: the edit hook does not repeat a rule Claude Code loads by itself, but still records it", (t) => {
  const { root, store, hook } = session(t);
  const edit = (prompt_id: string) => hook("PreToolUse", { prompt_id, tool_name: "Edit", tool_input: { file_path: join(root, "src", "a.js"), old_string: "1", new_string: "2" } }).hookSpecificOutput?.additionalContext ?? "";
  hook("UserPromptSubmit", { prompt: "change a" });
  assert.match(edit("p1"), /Keep a small/, "no rule file: the hook says it");
  assert.equal(syncRuleFiles(root, store.advisoryRecs("constraints")), true);
  hook("UserPromptSubmit", { prompt: "change a again", prompt_id: "p2" });
  assert.doesNotMatch(edit("p2"), /Keep a small/);
  const task = /htask_[a-f0-9]{24}/.exec(hook("UserPromptSubmit", { prompt: "change a again", prompt_id: "p2" }).hookSpecificOutput!.additionalContext!)![0];
  assert.ok(readTaskReport(root, task).deliveries.some((d) => d.records.some((r) => r.record_id === "con_look000001")));
  store.json.put("constraints", mkConstraint({ id: "con_look000001", statement: "Keep a tiny.", scope: ["src/**"], severity: "blocking" }));
  hook("UserPromptSubmit", { prompt: "and again", prompt_id: "p3" });
  assert.match(edit("p3"), /Keep a tiny/, "a rule changed since the file was written is said by the hook");
  assert.match(readFileSync(join(root, "src", "a.js"), "utf8"), /1/);
});
