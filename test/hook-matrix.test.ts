import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
/**
 * Hook matrix: every assistant hook works end to end, and a new provider or a
 * new hook event without a row here fails CI.
 *
 * One temp repo after `hunch init --all-assistants`, a decision + blocking
 * constraint seeded on src/api/orders.ts. The provider×event table is DISCOVERED
 * from the hook configs init wrote and must equal EXPECTED below. Each cell then
 * runs the real `hunch hook --provider <p>` with a payload in that host's native
 * shape; robustness inputs and an opted-out repo must stay silent; and every
 * installed config command string is executed through the shell. No network:
 * deterministic synthesis, npm offline, isolated HOME/TEMP.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { delimiter, join, relative } from "node:path";
import { HOOK_PROVIDERS, contextReach, type HookProvider, type HunchHookEvent } from "../src/core/agenthook.js";
import { readHookObservations } from "../src/core/hookObservations.js";
import { hunchCliArgs } from "./cli-invocation.js";

/** provider → native hook events Hunch installs. A new provider or event must be added here. */
const EXPECTED: Record<HookProvider, string[]> = {
  claude: ["PreToolUse", "UserPromptSubmit", "SessionStart", "SubagentStart", "PreCompact", "PostToolUse", "PostToolUseFailure", "Stop"],
  codex: ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "PreCompact", "SubagentStart"],
  vscode: ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart", "PreCompact", "Stop"],
  cursor: ["sessionStart", "beforeSubmitPrompt", "preToolUse", "postToolUse", "postToolUseFailure", "preCompact", "stop"],
  windsurf: ["pre_user_prompt", "pre_write_code", "post_write_code", "post_run_command"],
  antigravity: ["SessionStart", "PreInvocation", "PreToolUse", "PostToolUse", "Stop"],
  devin: ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "PreCompact"],
};

/** Native event → Hunch's internal event (what hook observations record). */
const NORMALIZED: Record<string, string> = {
  sessionStart: "SessionStart", beforeSubmitPrompt: "UserPromptSubmit", preToolUse: "PreToolUse", postToolUse: "PostToolUse", stop: "Stop",
  pre_user_prompt: "UserPromptSubmit", pre_write_code: "PreToolUse", post_write_code: "PostToolUse", post_run_command: "PostToolUse",
  PreInvocation: "UserPromptSubmit", postToolUseFailure: "PostToolUseFailure", preCompact: "PreCompact",
};
const normalized = (event: string): string => NORMALIZED[event] ?? event;

const NOW = new Date(Date.now() - 86_400_000).toISOString();
const CON_STATEMENT = "API handlers must route persistence through OrderService";
const FILE = "src/api/orders.ts";
const PROJECT_ROOT = process.cwd();
const RUN = Math.random().toString(36).slice(2, 8);

interface Run { status: number | null; stdout: string; stderr: string }
let sandbox = "";
let root = "";
let env: NodeJS.ProcessEnv = {};
/** Windsurf's documented payload names its event in `agent_action_name` and carries
 * prompt/command in `tool_info`; failures are collected here and asserted below. */
const windsurfFailures: string[] = [];

function hunch(args: string[], input?: string, cwd = root): Run {
  const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env, input, encoding: "utf8", timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
function ok(args: string[]): Run {
  const r = hunch(args);
  assert.equal(r.status, 0, `hunch ${args.join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
  return r;
}
function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
}
function initGitRepo(dir: string): void {
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "matrix@example.com");
  git(dir, "config", "user.name", "Hook Matrix");
  git(dir, "config", "commit.gpgsign", "false");
}

/** A realistic native payload for `provider`'s `event` (unique session per cell). */
function payload(provider: HookProvider, event: string): Record<string, unknown> {
  const abs = join(root, FILE);
  const sid = `${provider}-${event}-${RUN}`;
  const patch = `*** Begin Patch\n*** Update File: ${FILE}\n@@\n-export const orders = 1;\n+export const orders = 2;\n*** End Patch\n`;
  switch (provider) {
    case "claude": {
      const base = { session_id: sid, transcript_path: join(sandbox, "t.jsonl"), cwd: root, permission_mode: "default", hook_event_name: event };
      const edit = { tool_name: "Edit", tool_input: { file_path: abs, old_string: "orders = 1", new_string: "orders = 2" } };
      switch (event) {
        case "SessionStart": return { ...base, source: "startup" };
        case "UserPromptSubmit": return { ...base, prompt_id: `p-${RUN}`, prompt: "Refactor the orders API handler" };
        case "PreToolUse": return { ...base, ...edit };
        case "PostToolUse": return { ...base, ...edit, tool_response: { filePath: abs, success: true } };
        case "PostToolUseFailure": return { ...base, tool_name: "Bash", tool_input: { command: "npm test" }, error: "Command failed with exit code 1" };
        case "SubagentStart": return { ...base, agent_id: `a-${RUN}`, agent_type: "general-purpose" };
        case "PreCompact": return { ...base, trigger: "auto", custom_instructions: "" };
        case "Stop": return { ...base, stop_hook_active: false };
      }
      break;
    }
    case "codex": {
      const base = { session_id: sid, turn_id: `t-${RUN}`, cwd: root, model: "gpt-5", hook_event_name: event };
      switch (event) {
        case "SessionStart": return { ...base, source: "startup" };
        case "UserPromptSubmit": return { ...base, prompt: "Refactor the orders API handler" };
        case "PreToolUse": return { ...base, tool_name: "apply_patch", tool_input: { command: patch } };
        case "PostToolUse": return { ...base, tool_name: "apply_patch", tool_input: { command: patch }, tool_response: "Success. Updated the following files:\nM src/api/orders.ts" };
        case "SubagentStart": return { ...base, agent_id: `a-${RUN}`, agent_type: "worker" };
        case "PreCompact": return { ...base, trigger: "auto" };
        case "Stop": return { ...base, stop_hook_active: false };
      }
      break;
    }
    case "vscode": {
      const base = { hook_event_name: event, session_id: sid, timestamp: NOW, cwd: root };
      const edit = { tool_name: "Edit", tool_input: { path: abs, old_str: "orders = 1", new_str: "orders = 2" } };
      switch (event) {
        case "SessionStart": return { ...base, source: "startup" };
        case "UserPromptSubmit": return { ...base, prompt: "Refactor the orders API handler" };
        case "PreToolUse": return { ...base, ...edit };
        case "PostToolUse": return { ...base, ...edit, tool_result: { result_type: "success", text_result_for_llm: "ok" } };
        case "PostToolUseFailure": return { ...base, tool_name: "Bash", tool_input: { command: "npm test" }, error: "exit 1" };
        case "SubagentStart": return { ...base, agent_id: `a-${RUN}`, agent_type: "general-purpose" };
        case "PreCompact": return { ...base, trigger: "auto" };
        case "Stop": return { ...base, stop_hook_active: false };
      }
      break;
    }
    case "cursor": {
      const base = { hook_event_name: event, conversation_id: sid, generation_id: `g-${RUN}`, cursor_version: "3.2.0", workspace_roots: [root] };
      const edit = { tool_name: "Write", tool_input: { file_path: abs, content: "export const orders = 2;\n" }, tool_use_id: "u1", cwd: root };
      switch (event) {
        case "sessionStart": return { ...base, session_id: sid, is_background_agent: false };
        case "beforeSubmitPrompt": return { ...base, prompt: "Refactor the orders API handler", attachments: [] };
        case "preToolUse": return { ...base, ...edit };
        case "postToolUse": return { ...base, ...edit, tool_output: "{}" };
        case "postToolUseFailure": return { ...base, tool_name: "Shell", tool_input: { command: "npm test" }, tool_use_id: "u2", cwd: root, error_message: "exit 1", failure_type: "error" };
        case "preCompact": return { ...base, trigger: "auto" };
        case "stop": return { ...base, status: "completed", loop_count: 0 };
      }
      break;
    }
    case "devin": {
      const base = { hook_event_name: event, session_id: sid, prompt_id: `p-${RUN}` };
      const edit = { tool_name: "edit", tool_input: { file_path: abs, old_string: "orders = 1", new_string: "orders = 2" } };
      switch (event) {
        case "SessionStart": return { hook_event_name: event, session_id: sid, source: "startup" };
        case "UserPromptSubmit": return { ...base, prompt: "Refactor the orders API handler" };
        case "PreToolUse": return { ...base, ...edit };
        case "PostToolUse": return { ...base, ...edit, tool_response: { success: true, output: "ok", error: null } };
        case "Stop": return { ...base, stop_hook_active: false };
        case "PreCompact": return { ...base, context_usage_percent: 90 };
      }
      break;
    }
    case "windsurf": {
      // Documented Cascade hook shape: the event name arrives as agent_action_name.
      const base = { agent_action_name: event, trajectory_id: sid, execution_id: `e-${RUN}`, timestamp: NOW };
      switch (event) {
        case "pre_user_prompt": return { ...base, tool_info: { user_prompt: "Refactor the orders API handler" } };
        case "pre_write_code":
        case "post_write_code": return { ...base, tool_info: { file_path: abs, edits: [{ old_string: "orders = 1", new_string: "orders = 2" }] } };
        case "post_run_command": return { ...base, tool_info: { command_line: "npm test", cwd: root } };
      }
      break;
    }
    case "antigravity": {
      const base = { hookEventName: event, conversationId: sid, rootConversationId: sid, workspacePaths: [root], cwd: root, lastUserInput: "Refactor the orders API handler" };
      const edit = { toolCall: { id: "u1", name: "edit_file", args: { Path: abs, Target: "orders = 1", Replacement: "orders = 2" } } };
      switch (event) {
        case "SessionStart": return base;
        case "PreInvocation": return { ...base, invocationNum: 0 };
        case "PreToolUse": return { ...base, ...edit };
        case "PostToolUse": return { ...base, ...edit, result: "ok", error: "" };
        case "Stop": return { ...base, executionNum: 1, terminationReason: "NO_TOOL_CALL", error: "" };
      }
      break;
    }
  }
  throw new Error(`no native payload for ${provider}:${event} — add one`);
}

/** Parse stdout in the host's dialect; returns delivered context text (or null). */
function hostOutput(provider: HookProvider, event: string, stdout: string): { json: Record<string, unknown> | null; context: string | null } {
  const text = stdout.trim();
  if (!text) return { json: null, context: null };
  const json = JSON.parse(text) as Record<string, unknown>;
  assert.ok(json && typeof json === "object" && !Array.isArray(json), `${provider}:${event} stdout must be one JSON object`);
  const keys = Object.keys(json);
  const allowed: Record<HookProvider, string[]> = {
    claude: ["hookSpecificOutput", "systemMessage", "decision", "reason", "continue", "stopReason"],
    codex: ["hookSpecificOutput", "systemMessage", "decision", "reason", "continue", "stopReason"],
    vscode: ["hookSpecificOutput", "additionalContext", "permissionDecision", "permissionDecisionReason", "decision", "reason"],
    cursor: ["permission", "agent_message", "user_message", "additional_context", "followup_message"],
    devin: ["hookSpecificOutput", "decision", "reason"],
    windsurf: [],
    antigravity: ["injectSteps", "decision", "reason"],
  };
  assert.deepEqual(keys.filter((k) => !allowed[provider].includes(k)), [], `${provider}:${event} emitted keys outside its dialect: ${text.slice(0, 300)}`);
  const hso = json.hookSpecificOutput as Record<string, unknown> | undefined;
  if (hso) assert.equal(hso.hookEventName, normalized(event), `${provider}:${event} hookEventName`);
  const steps = json.injectSteps as Array<{ systemMessage?: { systemMessage?: string } }> | undefined;
  const context = provider === "cursor" ? (json.additional_context as string | undefined)
    : provider === "antigravity" ? steps?.[0]?.systemMessage?.systemMessage
    : hso?.additionalContext as string | undefined;
  return { json, context: context ?? null };
}

/** Every (provider, native event, command) Hunch wrote into a JSON hook config under `dir`. */
function discoverHooks(dir: string): Array<{ file: string; provider: string; event: string; command: string }> {
  const found: Array<{ file: string; provider: string; event: string; command: string }> = [];
  const commandsOf = (entry: unknown): string[] => {
    const e = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
    if (!e) return [];
    const own = typeof e.command === "string" ? [e.command] : [];
    return [...own, ...(Array.isArray(e.hooks) ? e.hooks.flatMap(commandsOf) : [])];
  };
  const visit = (file: string, node: unknown): void => {
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        for (const command of value.flatMap(commandsOf)) {
          if (!/\shook(\s|$)/.test(command)) continue;
          found.push({ file, event: key, command, provider: /--provider\s+"?([a-z]+)/.exec(command)?.[1] ?? "claude" });
        }
      } else visit(file, value);
    }
  };
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      if ([".git", ".hunch", ".hunch-cache", "node_modules"].includes(name)) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".json")) {
        try { visit(relative(dir, p).replace(/\\/g, "/"), JSON.parse(readFileSync(p, "utf8"))); } catch { /* not a config */ }
      }
    }
  };
  walk(dir);
  return found;
}

before(() => {
  sandbox = tempDir("hunch-hook-matrix-");
  root = join(sandbox, "repo");
  const home = join(sandbox, "home");
  const tmp = join(sandbox, "tmp");
  for (const d of [root, home, tmp]) mkdirSync(d, { recursive: true });
  const path = process.env.PATH ?? process.env.Path ?? "";
  env = isolatedCliEnv({
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), APPDATA: join(home, "AppData"),
    TEMP: tmp, TMP: tmp, TMPDIR: tmp,
    GIT_CONFIG_NOSYSTEM: "1", HUNCH_PRIVATE_DIR: "", HUNCH_SYNC: "1", HUNCH_SYNTH_PROVIDER: "deterministic",
    NO_COLOR: "1", CI: "1", npm_config_offline: "true",
    PATH: `${join(PROJECT_ROOT, "node_modules", ".bin")}${delimiter}${path}`,
  });
  delete env.Path;
  initGitRepo(root);
  mkdirSync(join(root, "src", "api"), { recursive: true });
  writeFileSync(join(root, FILE), "export const orders = 1;\nexport function listOrders() { return orders; }\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "seed");
  ok(["init", "--all-assistants"]);
  const dec = {
    id: "dec_a1b2c3d4e5", title: "Orders API goes through OrderService", topic: "orders.api-boundary", status: "accepted",
    context: "Direct DB access from handlers caused an N+1 incident.", decision: "Handlers call OrderService.",
    consequences: ["Handlers stay thin."], alternatives_rejected: ["Direct database access from handlers."], rejected_tripwires: [],
    related_components: [], related_files: [FILE], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
    valid_from: NOW, valid_to: null, retired: { symbols: [], deps: [] },
    provenance: { source: "human_confirmed", confidence: 1, evidence: ["review-1"] }, date: NOW,
  };
  const con = {
    id: "con_a1b2c3d4e5", type: "architecture", statement: CON_STATEMENT, scope: ["src/api/**"], severity: "blocking",
    enforcement: "advisory_v1", match: null, forbids: null, rationale: "service boundary", source_decision: dec.id,
    violations: [], status: "active", valid_from: NOW, valid_to: null,
    provenance: { source: "human_confirmed", confidence: 1, evidence: ["review-1"] },
  };
  for (const [kind, rec] of [["decisions", dec], ["constraints", con]] as const) {
    mkdirSync(join(root, ".hunch", kind), { recursive: true });
    writeFileSync(join(root, ".hunch", kind, `${rec.id}.json`), `${JSON.stringify(rec, null, 2)}\n`);
  }
  ok(["index"]);
});
after(() => { if (sandbox) cleanupDir(sandbox); });

describe("hook matrix", () => {
  test("discovered provider×event table equals EXPECTED", () => {
    assert.deepEqual([...HOOK_PROVIDERS].sort(), Object.keys(EXPECTED).sort(), "HOOK_PROVIDERS changed: add the provider to EXPECTED");
    const table: Record<string, string[]> = {};
    for (const h of discoverHooks(root)) (table[h.provider] ??= []).includes(h.event) || table[h.provider]!.push(h.event);
    const sorted = (t: Record<string, string[]>) => Object.fromEntries(Object.entries(t).sort().map(([k, v]) => [k, [...v].sort()]));
    assert.deepEqual(sorted(table), sorted(EXPECTED));
  });

  const ruleFileHolds = (statement: string): boolean => {
    const dir = join(root, ".claude", "rules", "hunch");
    return existsSync(dir) && readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => readFileSync(join(dir, f), "utf8"))
      .some((text) => text.includes(statement) && /^---\npaths:\n {2}- "src\/api\/\*\*"\n/.test(text));
  };

  test("every provider×event runs the real CLI with a native payload", { timeout: 300_000 }, () => {
    const failures: string[] = [];
    for (const provider of HOOK_PROVIDERS) {
      for (const event of EXPECTED[provider]) {
        const cell = `${provider}:${event}`;
        const r = hunch(["hook", "--provider", provider], JSON.stringify(payload(provider, event)));
        if (r.status !== 0) { failures.push(`${cell} exit ${r.status}: ${r.stderr.slice(0, 300)}`); continue; }
        let out: ReturnType<typeof hostOutput>;
        try { out = hostOutput(provider, event, r.stdout); } catch (e) { failures.push(`${cell} bad output: ${(e as Error).message}`); continue; }
        if (/grounding unavailable/.test(out.context ?? "")) failures.push(`${cell} hook errored: ${out.context}`);
        if (provider === "windsurf" && r.stdout.trim()) failures.push(`${cell} windsurf has no context channel, got ${r.stdout.slice(0, 200)}`);
        const n = normalized(event);
        const delivers = contextReach(provider, n as HunchHookEvent) === "now";
        const want = !delivers ? null
          : n === "SessionStart" ? /Hunch orientation/
          : n === "PreToolUse" ? new RegExp(CON_STATEMENT)
          : n === "UserPromptSubmit" ? new RegExp(`hunch|${CON_STATEMENT}`, "i")
          : n === "SubagentStart" ? new RegExp(CON_STATEMENT)
          : null;
        // Claude Code loads the rule itself from its path-scoped rule file; the edit hook then
        // must not repeat it, so the rule has to stand in a file that covers this path.
        if (provider === "claude" && n === "PreToolUse") {
          const said = want!.test(out.context ?? ""), held = ruleFileHolds(CON_STATEMENT);
          if (said === held) failures.push(`${cell} rule must arrive exactly once: hook ${said}, rule file ${held}`);
          continue;
        }
        if (want && !want.test(out.context ?? "")) failures.push(`${cell} missing ${want}: stdout=${r.stdout.slice(0, 300) || "<empty>"}`);
      }
    }
    // The host's delivery was recognized: one observation per provider × internal event.
    const seen = new Set(readHookObservations(root).map((o) => `${o.provider}:${o.event}`));
    for (const provider of HOOK_PROVIDERS) {
      for (const event of EXPECTED[provider]) {
        if (!seen.has(`${provider}:${normalized(event)}`)) failures.push(`${provider}:${event} not recognized (no hook observation for ${normalized(event)})`);
      }
    }
    windsurfFailures.push(...failures.filter((f) => f.startsWith("windsurf:")));
    assert.deepEqual([...new Set(failures.filter((f) => !f.startsWith("windsurf:")))], []);
  });

  test("a host that takes no text before an edit gets it once, with the next hook it reads", { timeout: 300_000 }, () => {
    const failures: string[] = [];
    for (const provider of HOOK_PROVIDERS) {
      if (contextReach(provider, "PreToolUse") !== "later") continue;
      const own = (event: string): string => EXPECTED[provider].find((e) => normalized(e) === event)!;
      const read = own(contextReach(provider, "PostToolUse") === "now" ? "PostToolUse" : "UserPromptSubmit");
      const session = `${provider}-later-${RUN}`;
      const run = (event: string): string => {
        const p = payload(provider, event);
        for (const key of ["session_id", "conversation_id", "conversationId"]) if (key in p) p[key] = session;
        const r = hunch(["hook", "--provider", provider], JSON.stringify(p));
        assert.equal(r.status, 0, r.stderr);
        return hostOutput(provider, event, r.stdout).context ?? "";
      };
      const said = [run(own("PreToolUse")), run(read), run(own("PreToolUse")), run(read)].map((t) => t.split(`| «${CON_STATEMENT}`).length - 1);
      if (said.join() !== "0,1,0,0") failures.push(`${provider}: ${said.join()}`);
    }
    assert.deepEqual(failures, []);
  });

  test("windsurf native payloads are recognized end to end", () => {
    assert.deepEqual(windsurfFailures, []);
  });

  test("robustness: empty, garbage, wrong-shape and 1 MB input exit 0 silently", { timeout: 300_000 }, () => {
    const junk = "x".repeat(1024 * 1024);
    const inputs: Array<[string, string]> = [
      ["empty", ""],
      ["garbage", "{not json"],
      ["array", "[1,2,3]"],
      ["wrong-shape", JSON.stringify({ hook_event_name: 42, tool_input: "x", event: { nested: true } })],
      ["huge", JSON.stringify({ hook_event_name: "NotAnEvent", junk })],
    ];
    const failures: string[] = [];
    for (const provider of HOOK_PROVIDERS) {
      for (const [label, input] of inputs) {
        const r = hunch(["hook", "--provider", provider], input);
        if (r.status !== 0 || r.stdout.trim()) failures.push(`${provider}/${label}: exit ${r.status} stdout=${r.stdout.slice(0, 200)}`);
      }
    }
    assert.deepEqual(failures, []);
  });

  test("opted-out repo (.hunch-removed): every provider exits 0 silently", { timeout: 300_000 }, () => {
    const out = join(sandbox, "optout");
    mkdirSync(out, { recursive: true });
    initGitRepo(out);
    writeFileSync(join(out, ".hunch-removed"), "removed\n");
    const failures: string[] = [];
    for (const provider of HOOK_PROVIDERS) {
      const event = EXPECTED[provider][0]!;
      const r = hunch(["hook", "--provider", provider], JSON.stringify({ ...payload(provider, event), cwd: out }), out);
      if (r.status !== 0 || r.stdout.trim() || r.stderr.trim()) failures.push(`${provider}: exit ${r.status} stdout=${r.stdout.slice(0, 200)} stderr=${r.stderr.slice(0, 200)}`);
    }
    assert.deepEqual(failures, []);
  });

  test("every installed hook config command launches hunch through the shell", { timeout: 300_000 }, () => {
    const hooks = discoverHooks(root);
    // One run per distinct (provider, command): the event key does not change what is launched.
    const unique = new Map<string, { file: string; provider: string; event: string; command: string }>();
    for (const h of hooks) if (!unique.has(`${h.provider}\n${h.command}`)) unique.set(`${h.provider}\n${h.command}`, h);
    assert.ok(unique.size >= HOOK_PROVIDERS.length, "every provider has an installed command");
    // PowerShell is not exercised: whether npx.ps1 may run depends on the machine's
    // execution policy, not on what Hunch wrote.
    const shells: Array<[string, string, string[]]> = process.platform === "win32"
      ? [["cmd", process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c"]]]
      : [["sh", "/bin/sh", ["-c"]]];
    const failures: string[] = [];
    for (const h of unique.values()) {
      const provider = h.provider as HookProvider;
      const event = EXPECTED[provider][0]!;
      for (const [label, shell, flags] of shells) {
        const beforeAt = readHookObservations(root).find((o) => o.provider === provider && o.event === normalized(event))?.at ?? "";
        const r = spawnSync(shell, [...flags, label === "cmd" ? `"${h.command}"` : h.command], {
          cwd: root, env, input: JSON.stringify(payload(provider, event)), encoding: "utf8", timeout: 120_000, windowsVerbatimArguments: label === "cmd",
        });
        const afterAt = readHookObservations(root).find((o) => o.provider === provider && o.event === normalized(event))?.at ?? "";
        if (r.status !== 0) failures.push(`${h.file} ${h.event} via ${label}: exit ${r.status} ${String(r.stderr).slice(0, 300)}`);
        else if (!(afterAt > beforeAt)) failures.push(`${h.file} ${h.event} via ${label}: exit 0 but hunch never handled the event (${h.command})`);
      }
    }
    windsurfFailures.push(...failures.filter((f) => f.startsWith(".windsurf/")));
    assert.deepEqual(failures.filter((f) => !f.startsWith(".windsurf/")), []);
  });

  test("windsurf installed command is handled when launched", () => {
    assert.deepEqual(windsurfFailures.filter((f) => f.startsWith(".windsurf/")), []);
  });
});
