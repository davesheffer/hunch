/**
 * What each assistant sends to a hook and what it does with the answer, as its own documentation
 * or source describes it on the date given. A renamed field or a wrong output key fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { contextHookOutput, contextReach, denyHookOutput, hookProvider, normalizeHookEvent, realHookProvider, stopHookOutput, type HookProvider, type HunchHookEvent } from "../src/core/agenthook.js";

const DOCS: Record<HookProvider, string> = {
  claude: "https://code.claude.com/docs/en/hooks.md (2026-12-25)",
  codex: "https://learn.chatgpt.com/docs/hooks.md and openai/codex f8cc658 codex-rs/hooks/schema/generated (2026-12-25)",
  cursor: "https://cursor.com/docs/hooks.md, served as https://docs.grok.com/build/agents-window/hooks.md (2026-12-25)",
  vscode: "https://docs.github.com/en/copilot/reference/hooks-reference (2026-12-25)",
  windsurf: "https://docs.windsurf.com/windsurf/cascade/hooks (withdrawn; now redirects to Devin)",
  devin: "https://docs.devin.ai/cli/extensibility/hooks/lifecycle-hooks.md (2026-12-25)",
  antigravity: "https://antigravity.google/docs/hooks (2026-12-25)",
};

const PATCH = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-old\n+new\n*** Add File: src/b.ts\n+b\n*** End Patch";
const cursorBase = { conversation_id: "c1", generation_id: "g1", model: "m", cursor_version: "3.2.0", workspace_roots: ["/r"], user_email: null, transcript_path: null };
const copilotBase = { session_id: "s1", timestamp: "2026-12-25T10:00:00.000Z", cwd: "/r" };
const devinBase = { session_id: "s1", prompt_id: "p1" };
const agBase = { conversationId: "c1", rootConversationId: "c1", workspacePaths: ["/r"], cwd: "/r", transcriptPath: "/t", artifactDirectoryPath: "/a", modelName: "gemini", lastUserInput: "Fix the failing unit test" };
const codexBase = { session_id: "s1", turn_id: "t1", transcript_path: null, cwd: "/r", model: "gpt", permission_mode: "default" };

interface Case { event: HunchHookEvent; tool?: string; file?: string; adds?: string; command?: string; status?: string; output?: string; prompt?: string; agent?: string; files?: string[]; interrupted?: true; running?: true; }
const CASES: Array<[HookProvider, string, Record<string, unknown>, Case | null]> = [
  // Codex
  ["codex", "patch about to run", { ...codexBase, hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_use_id: "u1", tool_input: { command: PATCH } }, { event: "PreToolUse", tool: "Edit", file: "src/a.ts", files: ["src/a.ts", "src/b.ts"] }],
  ["codex", "patch done", { ...codexBase, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_use_id: "u1", tool_input: { command: PATCH }, tool_response: "Success. Updated the following files:\nM src/a.ts" }, { event: "PostToolUse", tool: "Edit", files: ["src/a.ts", "src/b.ts"], status: "unknown" }],
  ["codex", "patch in a subagent", { ...codexBase, agent_id: "a1", agent_type: "worker", hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_use_id: "u1", tool_input: { command: PATCH } }, { event: "PreToolUse", tool: "Edit", file: "src/a.ts", agent: "a1" }],
  ["codex", "command done", { ...codexBase, hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "u1", tool_input: { command: "npm test" }, tool_response: "# pass 3\n# fail 0" }, { event: "PostToolUse", tool: "Bash", command: "npm test", status: "unknown", output: "# pass 3\n# fail 0" }],
  ["codex", "prompt", { ...codexBase, hook_event_name: "UserPromptSubmit", prompt: "go" }, { event: "UserPromptSubmit", prompt: "go" }],
  // Cursor
  ["cursor", "session", { ...cursorBase, hook_event_name: "sessionStart", session_id: "c1", is_background_agent: false, composer_mode: "agent" }, { event: "SessionStart" }],
  ["cursor", "prompt", { ...cursorBase, hook_event_name: "beforeSubmitPrompt", prompt: "go", attachments: [] }, { event: "UserPromptSubmit", prompt: "go" }],
  ["cursor", "write about to run", { ...cursorBase, hook_event_name: "preToolUse", tool_name: "Write", tool_input: { file_path: "/r/src/a.ts", content: "x" }, tool_use_id: "u1", cwd: "/r" }, { event: "PreToolUse", tool: "Write", file: "/r/src/a.ts", adds: "x" }],
  ["cursor", "command done", { ...cursorBase, hook_event_name: "postToolUse", tool_name: "Shell", tool_input: { command: "npm test" }, tool_output: '{"exitCode":0,"stdout":"All tests passed"}', tool_use_id: "u1", cwd: "/r", duration: 5432 }, { event: "PostToolUse", tool: "Bash", command: "npm test", status: "success", output: "All tests passed" }],
  ["cursor", "command failed", { ...cursorBase, hook_event_name: "postToolUseFailure", tool_name: "Shell", tool_input: { command: "npm test" }, tool_use_id: "u1", cwd: "/r", error_message: "Command timed out after 30s", failure_type: "timeout", duration: 5000, is_interrupt: false }, { event: "PostToolUseFailure", tool: "Bash", status: "failure", output: "Command timed out after 30s" }],
  ["cursor", "read done", { ...cursorBase, hook_event_name: "postToolUse", tool_name: "Read", tool_input: { file_path: "/r/src/a.ts" }, tool_output: "{}", tool_use_id: "u1", cwd: "/r" }, { event: "PostToolUse", tool: "Read", file: "/r/src/a.ts" }],
  ["cursor", "compaction", { ...cursorBase, hook_event_name: "preCompact", trigger: "auto", context_usage_percent: 85 }, { event: "PreCompact" }],
  ["cursor", "stop", { ...cursorBase, hook_event_name: "stop", status: "completed", loop_count: 0 }, { event: "Stop" }],
  ["cursor", "stop after the user interrupted", { ...cursorBase, hook_event_name: "stop", status: "aborted", loop_count: 0 }, { event: "Stop", interrupted: true }],
  // GitHub Copilot, the harness VS Code, the app and the CLI share (PascalCase events)
  ["vscode", "session", { ...copilotBase, hook_event_name: "SessionStart", source: "startup" }, { event: "SessionStart" }],
  ["vscode", "prompt", { ...copilotBase, hook_event_name: "UserPromptSubmit", prompt: "go" }, { event: "UserPromptSubmit", prompt: "go" }],
  ["vscode", "edit about to run", { ...copilotBase, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { path: "/r/src/a.ts", old_str: "old", new_str: "new" } }, { event: "PreToolUse", tool: "Edit", file: "/r/src/a.ts", adds: "new" }],
  ["vscode", "file about to be created", { ...copilotBase, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { path: "/r/src/a.ts", file_text: "x" } }, { event: "PreToolUse", tool: "Write", file: "/r/src/a.ts", adds: "x" }],
  ["vscode", "patch about to run, reported as Edit", { ...copilotBase, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: PATCH }, { event: "PreToolUse", tool: "Edit", files: ["src/a.ts", "src/b.ts"] }],
  ["vscode", "command done", { ...copilotBase, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_result: { result_type: "success", text_result_for_llm: "# fail 0" } }, { event: "PostToolUse", tool: "Bash", command: "npm test", status: "unknown", output: "# fail 0" }],
  ["vscode", "command failed", { ...copilotBase, hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command: "npm test" }, error: "exit 1" }, { event: "PostToolUseFailure", tool: "Bash", status: "failure", output: "exit 1" }],
  ["vscode", "read done", { ...copilotBase, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { path: "/r/src/a.ts" }, tool_result: { result_type: "success", text_result_for_llm: "x" } }, { event: "PostToolUse", tool: "Read", file: "/r/src/a.ts" }],
  ["vscode", "subagent", { ...copilotBase, hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "Plan" }, { event: "SubagentStart", agent: "a1" }],
  // VS Code's older Local harness
  ["vscode", "Local: several files in one edit", { hook_event_name: "PreToolUse", session_id: "s1", tool_use_id: "u", tool_name: "multi_replace_string_in_file", tool_input: { explanation: "x", replacements: [{ filePath: "/r/src/a.ts", oldString: "old", newString: "new" }, { filePath: "/r/src/b.ts", oldString: "", newString: "b" }] } }, { event: "PreToolUse", tool: "MultiEdit", files: ["/r/src/a.ts", "/r/src/b.ts"] }],
  // Devin
  ["devin", "session", { session_id: "s1", hook_event_name: "SessionStart", source: "startup" }, { event: "SessionStart" }],
  ["devin", "prompt", { ...devinBase, hook_event_name: "UserPromptSubmit", prompt: "go" }, { event: "UserPromptSubmit", prompt: "go" }],
  ["devin", "edit about to run", { ...devinBase, hook_event_name: "PreToolUse", tool_name: "edit", tool_input: { file_path: "/r/src/a.ts", old_string: "old", new_string: "new" } }, { event: "PreToolUse", tool: "Edit", file: "/r/src/a.ts", adds: "new" }],
  ["devin", "command done", { ...devinBase, hook_event_name: "PostToolUse", tool_name: "exec", tool_input: { command: "npm test", shell_id: "main" }, tool_response: { success: true, output: "ok", error: null } }, { event: "PostToolUse", tool: "Bash", command: "npm test", status: "success", output: "ok" }],
  ["devin", "command failed", { ...devinBase, hook_event_name: "PostToolUse", tool_name: "exec", tool_input: { command: "npm test" }, tool_response: { success: false, output: "", error: "exit 1" } }, { event: "PostToolUse", tool: "Bash", status: "failure", output: "exit 1" }],
  ["devin", "compaction", { ...devinBase, hook_event_name: "PreCompact", context_usage_percent: 90 }, { event: "PreCompact" }],
  // Antigravity
  ["antigravity", "session", { ...agBase, hookEventName: "SessionStart" }, { event: "SessionStart" }],
  ["antigravity", "before the model runs", { ...agBase, hookEventName: "PreInvocation", invocationNum: 3, initialNumSteps: 10 }, { event: "UserPromptSubmit", prompt: "Fix the failing unit test" }],
  ["antigravity", "edit about to run", { ...agBase, hookEventName: "PreToolUse", stepIdx: 4, toolCall: { id: "u", name: "edit_file", args: { Path: "/r/src/a.ts", Target: "old", Replacement: "new" } } }, { event: "PreToolUse", tool: "Edit", file: "/r/src/a.ts", adds: "new" }],
  ["antigravity", "file about to be written", { ...agBase, hookEventName: "PreToolUse", stepIdx: 4, toolCall: { id: "u", name: "write_file", args: { Path: "/r/src/a.ts", Content: "x" } } }, { event: "PreToolUse", tool: "Write", file: "/r/src/a.ts", adds: "x" }],
  ["antigravity", "command done", { ...agBase, hookEventName: "PostToolUse", stepIdx: 5, toolCall: { id: "u", name: "run_command", args: { CommandLine: "npm test", WaitMsBeforeAsync: 5000 } }, result: "Command exited with code 0.\n\nCommand output:\nok\n", error: "" }, { event: "PostToolUse", tool: "Bash", command: "npm test", status: "success" }],
  ["antigravity", "command failed", { ...agBase, hookEventName: "PostToolUse", stepIdx: 5, toolCall: { id: "u", name: "run_command", args: { CommandLine: "npm test" } }, result: "Command exited with code 1.\n\nCommand output:\nno\n", error: "" }, { event: "PostToolUse", tool: "Bash", status: "failure" }],
  ["antigravity", "command still running", { ...agBase, hookEventName: "PostToolUse", stepIdx: 5, toolCall: { id: "u", name: "run_command", args: { CommandLine: "npm test" } }, result: "Background command started", error: "" }, { event: "PostToolUse", tool: "Bash", status: "unknown", running: true }],
  ["antigravity", "command, a version that sends no result", { ...agBase, hookEventName: "PostToolUse", stepIdx: 5, toolCall: { id: "u", name: "run_command", args: { CommandLine: "npm test" } }, error: "" }, { event: "PostToolUse", tool: "Bash", command: "npm test", status: "unknown" }],
  ["antigravity", "stop", { ...agBase, hookEventName: "Stop", executionNum: 0, terminationReason: "NO_TOOL_CALL", error: "", fullyIdle: true }, { event: "Stop" }],
  ["antigravity", "stop after the user canceled", { ...agBase, hookEventName: "Stop", executionNum: 0, terminationReason: "USER_CANCELED", error: "", fullyIdle: true }, { event: "Stop", interrupted: true }],
  // Never an error, whatever arrives
  ["antigravity", "an event of a later version", { ...agBase, hookEventName: "PostInvocation", invocationNum: 3 }, null],
  ["vscode", "an event of a later version", { ...copilotBase, hook_event_name: "Notification", message: "x" }, null],
];

for (const [provider, what, payload, want] of CASES) {
  test(`${provider} sends: ${what}`, () => {
    const got = normalizeHookEvent(payload, provider);
    const where = DOCS[provider];
    if (!want) { assert.equal(got, null, where); return; }
    assert.equal(got?.hook_event_name, want.event, where);
    assert.ok(got?.session_id, `the session is known: ${where}`);
    if (want.tool) assert.equal(got?.tool_name, want.tool, where);
    if (want.file) assert.equal(got?.tool_input?.file_path, want.file, where);
    if (want.adds) assert.equal(got?.tool_input?.new_string ?? got?.tool_input?.content, want.adds, where);
    if (want.files) assert.deepEqual(got?.tool_input?.patch_files?.map((f) => f.path), want.files, where);
    if (want.command) assert.equal(got?.tool_input?.command, want.command, where);
    if (want.status) assert.equal(got?.tool_outcome?.status, want.status, where);
    assert.equal(got?.tool_outcome?.running, want.running, where);
    if (want.output) assert.equal(got?.tool_outcome?.output, want.output, where);
    if (want.prompt) assert.equal(got?.prompt, want.prompt, where);
    if (want.agent) assert.equal(got?.agent_id, want.agent, where);
    assert.equal(got?.interrupted, want.interrupted, where);
  });
}

/** Which answers reach the model at that moment, per the same pages. */
const REACHES: Record<HookProvider, HunchHookEvent[]> = {
  claude: ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"],
  codex: ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"],
  cursor: ["SessionStart", "PostToolUse", "PostToolUseFailure"],
  vscode: ["SessionStart", "PostToolUse", "PostToolUseFailure", "SubagentStart"],
  devin: ["SessionStart", "UserPromptSubmit", "PostToolUse"],
  antigravity: ["SessionStart", "UserPromptSubmit"],
  windsurf: [],
};
const EVENTS: HunchHookEvent[] = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"];

for (const provider of Object.keys(REACHES) as HookProvider[]) {
  test(`${provider}: context is answered only where the assistant reads it`, () => {
    for (const event of EVENTS) {
      const now = REACHES[provider].includes(event);
      assert.equal(contextReach(provider, event) === "now", now, `${event}: ${DOCS[provider]}`);
      assert.equal(contextHookOutput(provider, event, "x") !== null, now, `${event}: ${DOCS[provider]}`);
    }
  });
}

test("each assistant gets context, refusals and stop requests under its own field names", () => {
  assert.deepEqual(contextHookOutput("cursor", "SessionStart", "x"), { additional_context: "x" });
  assert.deepEqual(contextHookOutput("cursor", "PostToolUse", "x"), { additional_context: "x" });
  // Copilot reads the top level; VS Code's older Local harness reads the nested object.
  assert.deepEqual(contextHookOutput("vscode", "PostToolUse", "x"), { additionalContext: "x", hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "x" } });
  assert.deepEqual(contextHookOutput("devin", "UserPromptSubmit", "x"), { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "x" } });
  assert.deepEqual(contextHookOutput("antigravity", "UserPromptSubmit", "x"), { injectSteps: [{ systemMessage: { systemMessage: "x" } }] });
  assert.deepEqual(denyHookOutput("vscode", "no").output, { permissionDecision: "deny", permissionDecisionReason: "no", hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "no" } });
  assert.deepEqual(denyHookOutput("devin", "no"), { output: { decision: "block", reason: "no" } });
  assert.deepEqual(stopHookOutput("vscode", "verify"), { decision: "block", reason: "verify", hookSpecificOutput: { hookEventName: "Stop", decision: "block", reason: "verify" } });
  assert.deepEqual(stopHookOutput("devin", "verify"), { decision: "block", reason: "verify" });
  assert.equal(hookProvider("devin"), "devin");
});

test("a longer text than the assistant takes is cut at a line, and says so", () => {
  const long = Array.from({ length: 400 }, (_, i) => `- rule ${i} שלום ${"x".repeat(30)}`).join("\n");
  const said = (contextHookOutput("codex", "PreToolUse", long) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
  assert.ok(Buffer.byteLength(said) <= 10_000, `${Buffer.byteLength(said)} bytes`);
  assert.match(said, /x\n.*hunch_context/);
  assert.equal((contextHookOutput("codex", "PreToolUse", "short") as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext, "short");
});

test("Claude Code's hooks run by another assistant are answered in that assistant's terms", () => {
  assert.equal(realHookProvider("claude", { cursor_version: "3.2.0" }, {}), "cursor");
  assert.equal(realHookProvider("claude", { hook_event_name: "PostToolUse", tool_result: { text_result_for_llm: "x" }, timestamp: "2026-12-25T10:00:00Z" }, {}), "vscode");
  assert.equal(realHookProvider("claude", { session_id: "s", prompt_id: "p" }, { DEVIN_PROJECT_DIR: "/r" }), "devin");
  assert.equal(realHookProvider("claude", { session_id: "s", permission_mode: "default" }, {}), "claude");
  assert.equal(realHookProvider("codex", { cursor_version: "3.2.0" }, {}), "codex");
});

test("DEVIN_PROJECT_DIR names the calling assistant whatever the hook was installed for", () => {
  const event = { hook_event_name: "PostToolUse", prompt_id: "p", permission_mode: "default" };
  assert.equal(realHookProvider("claude", event, { DEVIN_PROJECT_DIR: "/r" }), "devin");
  assert.equal(realHookProvider("claude", event, {}), "claude");
  assert.equal(realHookProvider("codex", event, { DEVIN_PROJECT_DIR: "/r" }), "codex");
});
