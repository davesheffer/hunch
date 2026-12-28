import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  HOOK_LAUNCHER_MARKER,
  LEGACY_HOOK_LAUNCHER_FILE,
  bootstrapRunsLauncher,
  claudeHookLauncherCommand,
  declaredLauncherPin,
  isHunchHookCommand,
  isLauncherHookCommand,
  isLegacyLauncherHookCommand,
  isServerHook,
  isShape1LauncherHookCommand,
  launcherIsCurrent,
  launcherPinOf,
  ownsLauncherText,
  parse,
  renderHookLauncher
} from "./shared-RHZMANYF.js";
import {
  GIT_ASK_TIMEOUT_MS
} from "./shared-Y6B7FAW5.js";
import {
  withServedDatabase
} from "./shared-VDWQ7ZAE.js";
import {
  isNewerVersion,
  readConfig
} from "./shared-HWYFA3VJ.js";
import {
  parseJsonc,
  withoutBom
} from "./shared-OCEYVUZF.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  HOOK_LAUNCHER_FILE,
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/integrations/health.ts
import { existsSync as existsSync2, readFileSync, lstatSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join as join2, resolve as resolve2 } from "node:path";

// src/core/hookObservations.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
function ensureTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS hook_observations (
    provider TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL, version TEXT NOT NULL,
    outcome TEXT,
    PRIMARY KEY (provider, event)
  )`);
  const columns = db.prepare("PRAGMA table_info(hook_observations)").all();
  if (!columns.some((column) => column.name === "outcome")) db.exec("ALTER TABLE hook_observations ADD COLUMN outcome TEXT");
}
function recordHookObservation(root, provider, event, outcome) {
  try {
    withServedDatabase(root, (db) => {
      ensureTable(db);
      const evidence = outcome === "failure" || outcome === "success" ? outcome : null;
      const at = (/* @__PURE__ */ new Date()).toISOString();
      db.prepare(`INSERT INTO hook_observations (provider, event, at, version, outcome)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(provider, event) DO UPDATE SET
          at = CASE WHEN excluded.outcome = 'failure' OR hook_observations.outcome IS NULL OR hook_observations.outcome != 'failure' THEN excluded.at ELSE hook_observations.at END,
          version = CASE WHEN excluded.outcome = 'failure' OR hook_observations.outcome IS NULL OR hook_observations.outcome != 'failure' THEN excluded.version ELSE hook_observations.version END,
          outcome = CASE WHEN excluded.outcome = 'failure' OR hook_observations.outcome = 'failure' THEN 'failure' ELSE excluded.outcome END`).run(provider, event, at, HUNCH_VERSION, evidence);
    });
  } catch {
  }
}
function readHookObservations(root) {
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return [];
  return withServedDatabase(root, (db) => {
    ensureTable(db);
    return db.prepare("SELECT provider, event, at, version, outcome FROM hook_observations ORDER BY at DESC").all();
  });
}

// src/core/agenthook.ts
import { isAbsolute, resolve } from "node:path";
var HOOK_PROVIDERS = ["claude", "codex", "vscode", "windsurf", "antigravity", "cursor", "devin"];
function contextTiming(provider) {
  if (contextReach(provider, "PreToolUse") === "now") return "memory arrives with the prompt and before each edit";
  if (contextReach(provider, "PostToolUse") === "never") return "this host shows the assistant nothing a hook says: memory comes from the rules file and the Hunch tools; edits are still checked";
  const prompt = contextReach(provider, "UserPromptSubmit") === "now" ? "with the prompt" : "with the first tool result after a prompt";
  return `memory arrives ${prompt}, when a file is opened, and right after an edit (this host takes no text before one); refusals still stop the edit`;
}
var ALL_CONTEXT = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"];
var HOSTS = {
  claude: { prompt: true, outcome: true, postTool: true, closing: true, now: ALL_CONTEXT },
  codex: { prompt: true, outcome: true, postTool: true, closing: true, now: ALL_CONTEXT },
  // Copilot drops what a prompt or pre-tool hook answers beside a refusal.
  vscode: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "SubagentStart", "PostToolUse", "PostToolUseFailure"] },
  cursor: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "PostToolUse", "PostToolUseFailure"] },
  devin: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "UserPromptSubmit", "PostToolUse"] },
  // PreInvocation (our UserPromptSubmit) runs before every model call, so what waits for it is on
  // time. Its older versions send no result, so gates on one stay advisory.
  antigravity: { prompt: true, outcome: false, postTool: true, now: ["SessionStart", "UserPromptSubmit"] },
  windsurf: { prompt: true, outcome: false, postTool: true, now: [] }
};
function deliversPromptEvent(provider) {
  return HOSTS[provider].prompt;
}
function deliversCommandOutcome(provider) {
  return HOSTS[provider].outcome;
}
function deliversClosingMessage(provider) {
  return !!HOSTS[provider].closing;
}
function deliversPostToolEvent(provider) {
  return HOSTS[provider].postTool;
}
function contextReach(provider, event) {
  const { now } = HOSTS[provider];
  return now.includes(event) ? "now" : now.length ? "later" : "never";
}
function obj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function str(value) {
  return typeof value === "string" && value.trim() ? value : void 0;
}
function stringAt(input, ...keys) {
  for (const key of keys) {
    const value = str(input[key]);
    if (value) return value;
  }
  return void 0;
}
function hunchToolName(name, input) {
  if (!name) return void 0;
  const lower = name.toLowerCase();
  if (lower === "notebookedit") return "Edit";
  if (/multi.*(edit|replace)|edit.*files|multi_replace/.test(lower)) return "MultiEdit";
  if (/^(read|read_file|view|view_file|view_file_outline)$/.test(lower)) return "Read";
  if (/^(edit|edit_file|strreplace|str_replace_editor|insert_edit_into_file|replace_string_in_file|replace_file_content)$/.test(lower) || /replace.*(string|content)/.test(lower)) return "Edit";
  if (/^(write|create|create_file|write_to_file)$/.test(lower) || /write.*file/.test(lower)) return "Write";
  if (/(shell|bash|terminal|run_command|run.*command|powershell)|^exec$/.test(lower)) return "Bash";
  if (/skill/.test(lower)) return "Skill";
  if (input.file_path && (input.new_string || input.content || input.edits?.length)) return "Edit";
  return name;
}
function oldText(raw) {
  const old = raw.old_string ?? raw.oldString ?? raw.old_str ?? raw.TargetContent ?? raw.targetContent ?? raw.Target;
  return typeof old === "string" ? old : void 0;
}
function edits(value) {
  if (!Array.isArray(value)) return void 0;
  const normalized = value.map((item) => obj(item)).filter((item) => !!item).map((item) => {
    const old = oldText(item);
    return { new_string: stringAt(item, "new_string", "newString", "new_str", "ReplacementContent", "replacementContent"), ...typeof old === "string" ? { old_string: old } : {}, ...(item.replace_all ?? item.replaceAll) === true ? { replace_all: true } : {} };
  });
  return normalized.length ? normalized : void 0;
}
var PATCH_HEADER = /^\*\*\* (Update|Add|Delete) File: (.+?)\s*$/;
var PATCH_MOVE = /^\*\*\* Move to: (.+?)\s*$/;
function parseApplyPatch(patch) {
  const files = [];
  let current;
  for (const line of patch.split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) {
      current = { path: header[2], action: header[1].toLowerCase(), added_lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    const move = PATCH_MOVE.exec(line);
    if (move) {
      current.moved_to = move[1];
      continue;
    }
    if (line.startsWith("*** ")) continue;
    if (/^\+\+\+ (?:[ab]\/|\/dev\/null)/.test(line)) continue;
    if (line.startsWith("+")) current.added_lines.push(line.slice(1));
  }
  return files;
}
function applyPatchTo(patch, path, current) {
  const removed = [];
  const hunks = [];
  let mine = false, add = false;
  for (const line of patch.split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) {
      mine = header[2] === path;
      if (mine) add = header[1] === "Add";
      continue;
    }
    if (!mine || line.startsWith("*** ")) continue;
    if (line.startsWith("@@") || !hunks.length) hunks.push({ was: [], now: [] });
    if (line.startsWith("@@")) continue;
    const hunk = hunks.at(-1), body = line.slice(1);
    if (!line.startsWith("+")) hunk.was.push(body);
    if (!line.startsWith("-")) hunk.now.push(body);
    else removed.push(body);
  }
  if (add) return { after: hunks.flatMap((h) => h.now).join("\n"), removed };
  const text = current.split(/\r?\n/);
  let from = 0;
  for (const { was, now } of hunks) {
    const fits = (at2, same) => was.every((l, i) => at2 + i < text.length && same(text[at2 + i], l));
    const find = (same) => {
      for (let at2 = from; at2 + was.length <= text.length; at2++) if (fits(at2, same)) return at2;
      return -1;
    };
    let at = was.length ? find((a, b) => a === b) : text.length;
    if (at < 0) at = find((a, b) => a.trim() === b.trim());
    if (at < 0) return { after: null, removed };
    text.splice(at, was.length, ...now);
    from = at + now.length;
  }
  return { after: text.join("\n"), removed };
}
function applyPatchInput(raw) {
  const patch = [raw.command, raw.input, raw.patch, raw.content].find((v) => typeof v === "string" && /\*\*\* Begin Patch/.test(v));
  if (!patch) return void 0;
  const files = parseApplyPatch(patch);
  return files.length ? { file_path: files[0].path, content: patch, patch_files: files } : void 0;
}
function replacementsInput(value) {
  if (!Array.isArray(value)) return void 0;
  const lines = (text, mark) => text ? text.replace(/\r?\n$/, "").split(/\r?\n/).map((l) => mark + l) : [];
  const sections = value.map(obj).flatMap((item) => {
    const path = item && stringAt(item, "filePath", "file_path", "path");
    return path ? [`*** Update File: ${path}`, "@@", ...lines(oldText(item), "-"), ...lines(stringAt(item, "newString", "new_string"), "+")] : [];
  });
  return sections.length ? applyPatchInput({ patch: ["*** Begin Patch", ...sections, "*** End Patch"].join("\n") }) : void 0;
}
function normalizeToolInput(value, allowPatch = false) {
  const raw = obj(value) ?? (allowPatch && typeof value === "string" ? { patch: value } : null);
  if (!raw) return void 0;
  const several = replacementsInput(raw.replacements);
  if (several) return several;
  const patched = allowPatch && !stringAt(raw, "file_path", "filePath", "path") ? applyPatchInput(raw) : void 0;
  if (patched) return patched;
  const replacementChunks = Array.isArray(raw.ReplacementChunks) ? raw.ReplacementChunks : raw.replacementChunks;
  const chunkEdits = Array.isArray(replacementChunks) ? replacementChunks.map((chunk) => obj(chunk)).filter((chunk) => !!chunk).map((chunk) => {
    const old = oldText(chunk);
    return { new_string: stringAt(chunk, "ReplacementContent", "replacementContent", "new_string", "newString"), ...old === void 0 ? {} : { old_string: old } };
  }) : void 0;
  const out = {
    file_path: stringAt(raw, "file_path", "filePath", "path", "uri", "TargetFile", "targetFile", "AbsolutePath", "absolutePath", "Path", "notebook_path"),
    new_string: stringAt(raw, "new_string", "newString", "new_str", "ReplacementContent", "replacementContent", "Replacement", "new_source"),
    ...typeof raw.notebook_path === "string" ? { cell: { id: stringAt(raw, "cell_id"), mode: stringAt(raw, "edit_mode") ?? "replace" } } : {},
    ...oldText(raw) === void 0 ? {} : { old_string: oldText(raw) },
    ...(raw.replace_all ?? raw.replaceAll) === true ? { replace_all: true } : {},
    content: stringAt(raw, "content", "contents", "file_text", "CodeContent", "codeContent", "Content"),
    edits: edits(raw.edits) ?? edits(raw.files) ?? chunkEdits,
    // Codex's shell tools carry argv arrays (["bash", "-lc", "…"]); policies read one string.
    command: stringAt(raw, "command", "commandLine", "CommandLine", "cmd") ?? (Array.isArray(raw.command) && raw.command.every((p) => typeof p === "string") ? raw.command.join(" ") : void 0),
    skill: stringAt(raw, "skill", "skillName", "name"),
    ...typeof raw.target === "string" ? { target: raw.target } : {}
  };
  return Object.values(out).some((v) => v !== void 0) ? out : void 0;
}
var MAX_TOOL_OUTPUT = 2e5;
function textBlocks(value) {
  if (!Array.isArray(value) || !value.length) return void 0;
  const texts = [];
  for (const item of value) {
    const b = obj(item);
    if (!b || b.type !== "text" || typeof b.text !== "string") return void 0;
    texts.push(b.text);
  }
  return texts.join("\n");
}
function toolOutput(value) {
  if (typeof value === "string") return value.slice(0, MAX_TOOL_OUTPUT);
  const blocks = textBlocks(value) ?? textBlocks(obj(value)?.content);
  if (blocks !== void 0) return blocks.slice(0, MAX_TOOL_OUTPUT);
  const raw = obj(value);
  if (raw) {
    const parts = ["stdout", "stderr", "output", "content", "error", "message"].map((key) => raw[key]).flatMap((item) => typeof item === "string" && item ? [item] : []);
    if (parts.length) return parts.join("\n").slice(0, MAX_TOOL_OUTPUT);
  }
  try {
    return JSON.stringify(value ?? "").slice(0, MAX_TOOL_OUTPUT);
  } catch {
    return "";
  }
}
function explicitToolOutcome(response) {
  const raw = obj(response);
  if (!raw) return "unknown";
  if (raw.success === false || raw.is_error === true || raw.isError === true || raw.error !== void 0 && raw.error !== null) return "failure";
  const status = raw.status;
  if (typeof status === "string") {
    if (/^(?:failure|failed|error|errored)$/i.test(status.trim())) return "failure";
  }
  if (typeof raw.backgroundTaskId === "string" || raw.interrupted === true) return "unknown";
  let explicitSuccess = raw.success === true || raw.is_error === false || raw.isError === false;
  for (const key of ["exit_code", "exitCode", "return_code", "returnCode"]) {
    const value = raw[key];
    const numeric = typeof value === "number" ? value : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : void 0;
    if (numeric === void 0 || !Number.isFinite(numeric)) continue;
    if (numeric !== 0) return "failure";
    explicitSuccess = true;
  }
  if (typeof status === "string" && /^(?:success|succeeded|ok|completed)$/i.test(status.trim())) explicitSuccess = true;
  if (explicitSuccess) return "success";
  if (["stdout", "stderr", "output", "content"].some((key) => Object.prototype.hasOwnProperty.call(raw, key))) return "success";
  return "unknown";
}
function copilotOutcome(raw, shell) {
  const output = toolOutput(raw.text_result_for_llm);
  if (raw.result_type !== "success") return { status: raw.result_type === void 0 ? "unknown" : "failure", output };
  if (!shell) return { status: "success", output };
  const code = /\bexit(?:ed with)? (?:exit )?code:? (\d+)\W*$/i.exec(output)?.[1];
  return { status: code === void 0 ? "unknown" : code === "0" ? "success" : "failure", output };
}
function antigravityOutcome(input, shell) {
  const error = str(input.error), output = toolOutput(error ?? input.result ?? "");
  if (error) return { status: "failure", output };
  if (input.result === void 0) return { status: "unknown", output };
  if (!shell) return { status: "success", output };
  const code = /^Command exited with code (-?\d+)/.exec(output)?.[1];
  return code === void 0 ? { status: "unknown", output, running: true } : { status: code === "0" ? "success" : "failure", output };
}
function cursorToolOutput(value) {
  if (typeof value !== "string") return value;
  try {
    const parsed = JSON.parse(value);
    return obj(parsed) ?? value;
  } catch {
    return value;
  }
}
function normalizeToolOutcome(input, event, provider) {
  if (event !== "PostToolUse" && event !== "PostToolUseFailure") return void 0;
  const copilot = obj(input.tool_result);
  if (event === "PostToolUse" && copilot && "text_result_for_llm" in copilot) return copilotOutcome(copilot, /bash|shell|terminal/i.test(stringAt(input, "tool_name") ?? ""));
  const response = input.tool_response ?? input.toolResponse ?? input.tool_result ?? input.toolResult ?? (provider === "cursor" ? cursorToolOutput(input.tool_output) ?? input.output : void 0);
  return {
    // Claude Code splits successful and failed calls into separate lifecycle
    // events. Providers without that split may expose an explicit result flag.
    status: event === "PostToolUseFailure" ? "failure" : explicitToolOutcome(response),
    output: event === "PostToolUseFailure" ? toolOutput(input.error ?? (provider === "cursor" ? input.error_message : void 0) ?? response) : toolOutput(response),
    ...typeof obj(response)?.backgroundTaskId === "string" ? { running: true } : {}
  };
}
function menuEvent(input, event) {
  const given = obj(obj(input.tool_input)?.answers);
  const answers = event === "PostToolUse" ? obj(obj(input.tool_response)?.answers) : null;
  const questions = obj(input.tool_input)?.questions;
  const optionsOf = (question) => {
    const q = (Array.isArray(questions) ? questions : []).map(obj).find((x) => x?.question === question);
    return (Array.isArray(q?.options) ? q.options : []).flatMap((o) => {
      const label = obj(o)?.label;
      return typeof label === "string" ? [label] : [];
    });
  };
  return {
    prefilled: event === "PreToolUse" && !!given && Object.keys(given).length > 0,
    picks: Object.entries(answers ?? {}).flatMap(([question, answer]) => typeof answer === "string" ? [{ question, answer, options: optionsOf(question) }] : [])
  };
}
function eventName(value, provider) {
  if (typeof value !== "string") return void 0;
  const name = value.toLowerCase();
  const map = {
    pretooluse: "PreToolUse",
    posttooluse: "PostToolUse",
    posttoolusefailure: "PostToolUseFailure",
    userpromptsubmit: "UserPromptSubmit",
    sessionstart: "SessionStart",
    subagentstart: "SubagentStart",
    precompact: "PreCompact",
    stop: "Stop"
  };
  if (map[name]) return map[name];
  if (provider === "cursor") {
    if (name === "beforesubmitprompt") return "UserPromptSubmit";
    if (name === "beforetoolexecution" || name === "beforefileedit" || name === "beforeshellexecution") return "PreToolUse";
    if (name === "afterfileedit" || name === "aftershellexecution") return "PostToolUse";
  }
  if (provider === "windsurf") {
    if (name === "pre_user_prompt") return "UserPromptSubmit";
    const action = /^(pre|post)_(write_code|run_command|read_code|mcp_tool_use)$/.exec(name);
    if (action) return action[1] === "pre" ? "PreToolUse" : "PostToolUse";
  }
  if (provider === "antigravity" && name === "preinvocation") return "UserPromptSubmit";
  return void 0;
}
function resolveEventPaths(evt, root, exists) {
  const input = evt.tool_input;
  if (!input || !evt.cwd || !isAbsolute(evt.cwd) || resolve(evt.cwd) === resolve(root)) return;
  const cwd = evt.cwd;
  const fromCwd = (path) => !isAbsolute(path) && !/^(?:[A-Za-z]:|file:)/.test(path) && (exists(resolve(cwd, path)) || !exists(resolve(root, path)));
  for (const f of input.patch_files ?? []) {
    if (!fromCwd(f.path) || f.moved_to && !exists(resolve(cwd, f.path)) && !exists(resolve(cwd, f.moved_to)) && exists(resolve(root, f.moved_to))) continue;
    f.written = f.path;
    f.path = resolve(cwd, f.path);
    if (f.moved_to) f.moved_to = resolve(cwd, f.moved_to);
  }
  if (input.patch_files?.length) input.file_path = input.patch_files[0].path;
  else if (input.file_path && fromCwd(input.file_path)) input.file_path = resolve(cwd, input.file_path);
}
function hookProvider(value) {
  return typeof value === "string" && HOOK_PROVIDERS.includes(value.toLowerCase()) ? value.toLowerCase() : null;
}
function realHookProvider(configured, raw, env = process.env) {
  const input = obj(raw);
  if (configured !== "claude" || !input) return configured;
  if (typeof input.cursor_version === "string") return "cursor";
  if (input.timestamp !== void 0 && input.permission_mode === void 0 && input.prompt_id === void 0) return "vscode";
  return env.DEVIN_PROJECT_DIR ? "devin" : configured;
}
function normalizeWindsurfEvent(input) {
  const action = stringAt(input, "agent_action_name")?.toLowerCase();
  const legacy = typeof input.event === "string" ? input.event : typeof input.hook_event_name === "string" ? input.hook_event_name : void 0;
  const name = eventName(action, "windsurf") ? action : legacy?.toLowerCase();
  const event = eventName(name, "windsurf");
  if (!name || !event) return null;
  const info = obj(input.tool_info) ?? obj(input.toolInput) ?? obj(input.tool_input) ?? {};
  const kind = name.replace(/^(?:pre|post)_/, "");
  const base = {
    hook_event_name: event,
    session_id: stringAt(input, "trajectory_id", "session_id", "sessionId")
  };
  if (event === "UserPromptSubmit") {
    return { ...base, prompt: stringAt(info, "user_prompt", "prompt") ?? stringAt(input, "prompt", "user_prompt", "userPrompt") };
  }
  const toolOutcome = normalizeToolOutcome(input, event);
  const outcome = toolOutcome ? { tool_outcome: toolOutcome } : {};
  if (kind === "run_command") {
    const command = stringAt(info, "command_line", "command", "commandLine");
    const cwd = stringAt(info, "cwd");
    return { ...base, ...cwd ? { cwd } : {}, tool_name: "Bash", tool_input: command ? { command } : void 0, ...outcome };
  }
  if (kind === "read_code") return { ...base, tool_name: "Read", ...outcome };
  if (kind === "mcp_tool_use") {
    const server = stringAt(info, "mcp_server_name", "server_name", "server");
    const tool = stringAt(info, "mcp_tool_name", "tool_name", "tool");
    return { ...base, tool_name: server && tool ? `mcp__${server}__${tool}` : tool ?? "mcp", ...outcome };
  }
  const toolInput = normalizeToolInput(info);
  return { ...base, tool_name: kind === "write_code" ? "Edit" : hunchToolName(stringAt(input, "tool_name", "toolName"), toolInput ?? {}), tool_input: toolInput, ...outcome };
}
function normalizeAntigravityEvent(input) {
  const named = stringAt(input, "hookEventName");
  const event = named ? eventName(named, "antigravity") : input.toolCall ? "PreToolUse" : input.invocationNum !== void 0 ? "SessionStart" : input.executionNum !== void 0 ? "Stop" : void 0;
  if (!event) return null;
  const call = obj(input.toolCall);
  const toolInput = normalizeToolInput(call?.args);
  const tool = hunchToolName(stringAt(call ?? {}, "name"), toolInput ?? {});
  const cwd = stringAt(input, "cwd"), prompt = stringAt(input, "lastUserInput");
  const why = stringAt(input, "terminationReason");
  return {
    hook_event_name: event,
    session_id: stringAt(input, "conversationId"),
    ...cwd ? { cwd } : {},
    tool_name: tool,
    tool_input: toolInput,
    ...event === "PostToolUse" ? { tool_outcome: antigravityOutcome(input, tool === "Bash") } : {},
    ...event === "UserPromptSubmit" && prompt ? { prompt } : {},
    ...event === "SessionStart" && !named ? { no_prompts: true } : {},
    ...event === "Stop" && why && /CANCEL|ERROR/.test(why) ? { interrupted: true } : {}
  };
}
function normalizeHookEvent(raw, provider) {
  const input = obj(raw);
  if (!input) return null;
  if (provider === "antigravity") return normalizeAntigravityEvent(input);
  if (provider === "windsurf") return normalizeWindsurfEvent(input);
  const event = eventName(input.hook_event_name ?? input.hookEventName ?? input.event, provider);
  if (!event) return null;
  const cursorShell = provider === "cursor" && input.tool_name === void 0 && input.tool_input === void 0 && typeof input.command === "string";
  const rawToolName = cursorShell ? "Shell" : stringAt(input, "tool_name", "toolName");
  const toolInput = normalizeToolInput(
    cursorShell ? { command: input.command } : input.tool_input ?? input.toolInput,
    // Copilot reports its apply_patch as Edit, still with the patch as input.
    /^(?:apply_patch|patch)$/i.test(rawToolName ?? "") ? provider !== "claude" : provider === "vscode" && rawToolName === "Edit"
  );
  const toolName = hunchToolName(rawToolName, toolInput ?? {});
  if (toolInput?.file_path && toolInput.command && toolName !== "Bash") delete toolInput.command;
  const toolOutcome = normalizeToolOutcome(input, event, provider);
  const ids = {
    prompt_id: input.prompt_id ?? (provider === "codex" ? input.turn_id : provider === "cursor" ? input.generation_id : void 0),
    cwd: input.cwd ?? (provider === "cursor" && Array.isArray(input.workspace_roots) && typeof input.workspace_roots[0] === "string" ? input.workspace_roots[0].replace(/^\/(?=[A-Za-z]:)/, "") : void 0),
    agent_id: input.agent_id,
    tool_use_id: input.tool_use_id
  };
  return {
    hook_event_name: event,
    session_id: stringAt(input, "session_id", "sessionId", "conversation_id", "conversationId"),
    // Codex says `turn_id` and Cursor `generation_id` where Claude Code says `prompt_id`; all are
    // the host's own per-prompt identities, never synthesized.
    ...Object.fromEntries(Object.entries(ids).filter(([, v]) => v !== void 0 && v !== null).map(([key, v]) => [key, typeof v === "string" ? v : ""])),
    tool_name: toolName,
    tool_input: toolInput,
    ...toolOutcome ? { tool_outcome: toolOutcome } : {},
    ...provider === "claude" && rawToolName === "AskUserQuestion" ? { menu: menuEvent(input, event) } : {},
    prompt: stringAt(input, "prompt", "user_prompt", "userPrompt"),
    source: stringAt(input, "source"),
    agent_type: stringAt(input, "agent_type", "agentType", "subagent_type", "subagentType"),
    ...event === "Stop" && (input.status === "aborted" || input.status === "error") ? { interrupted: true } : {},
    ...provider === "claude" && typeof input.transcript_path === "string" ? { transcript_path: input.transcript_path } : {},
    ...deliversClosingMessage(provider) && typeof input.last_assistant_message === "string" ? { last_assistant_message: input.last_assistant_message } : {}
  };
}
var MAX_CONTEXT_BYTES = 9900;
var CUT_NOTE = "\n\u2026cut here; hunch_context(<file or task>) has the rest.";
function fitContext(text, max = MAX_CONTEXT_BYTES) {
  if (Buffer.byteLength(text) <= max) return text;
  const head = Buffer.from(text).subarray(0, max - Buffer.byteLength(CUT_NOTE)).toString("utf8").replace(/\uFFFD+$/, "");
  const line = head.lastIndexOf("\n");
  return (line > head.length / 2 ? head.slice(0, line) : head) + CUT_NOTE;
}
function contextHookOutput(provider, event, full) {
  if (contextReach(provider, event) !== "now") return null;
  const text = fitContext(full);
  if (provider === "antigravity") return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
  if (provider === "cursor") return { additional_context: text };
  const nested = { hookSpecificOutput: { hookEventName: event, additionalContext: text } };
  return provider === "vscode" ? { additionalContext: text, ...nested } : nested;
}
function denyHookOutput(provider, reason) {
  if (provider === "windsurf") return { output: null, exitCode: 2, stderr: reason };
  if (provider === "antigravity") return { output: { decision: "deny", reason } };
  if (provider === "cursor") return { output: { permission: "deny", user_message: reason, agent_message: reason } };
  if (provider === "devin") return { output: { decision: "block", reason } };
  const deny = { permissionDecision: "deny", permissionDecisionReason: reason };
  return { output: { ...provider === "vscode" ? deny : {}, hookSpecificOutput: { hookEventName: "PreToolUse", ...deny } } };
}
function postToolBlockOutput(provider, event, reason, context = "") {
  if (provider === "claude") {
    const text = event === "PostToolUseFailure" ? [reason, context].filter(Boolean).join("\n\n") : context;
    return text ? { decision: "block", reason, hookSpecificOutput: { hookEventName: event, additionalContext: text } } : { decision: "block", reason };
  }
  return contextHookOutput(provider, event, [reason, context].filter(Boolean).join("\n\n"));
}
function deliversPostToolBlock(provider) {
  return contextReach(provider, "PostToolUse") !== "never";
}
function stopHookOutput(provider, reason) {
  if (provider === "vscode") return { decision: "block", reason, hookSpecificOutput: { hookEventName: "Stop", decision: "block", reason } };
  if (provider === "cursor") return { followup_message: reason };
  if (provider === "antigravity") return { decision: "continue", reason };
  return { decision: "block", reason };
}

// src/integrations/health.ts
var CAPABILITY_EVIDENCE = {
  context: ["SessionStart", "UserPromptSubmit"],
  "edit-blocking": ["PreToolUse"],
  // A successful PostToolUse only proves that the post hook ran. A provider
  // may instead include an explicit failure status in that same event.
  "failure-capture": ["PostToolUseFailure", "PostToolUse"],
  compaction: ["PreCompact"]
};
var OBSERVATION_FRESH_MS = 30 * 864e5;
var CAPABILITIES = ["mcp", "context", "edit-blocking", "failure-capture", "compaction"];
var HARNESSES = {
  claude: { mcp: ".mcp.json", hooks: ".claude/settings.json", key: "mcpServers", events: ["SessionStart", "PreToolUse", "PostToolUseFailure", "PreCompact"] },
  codex: { mcp: ".codex/config.toml", hooks: ".codex/hooks.json", key: "hooks", events: ["SessionStart", "PreToolUse", "PostToolUse", "PreCompact"] },
  cursor: { mcp: ".cursor/mcp.json", hooks: ".cursor/hooks.json", key: "mcpServers", events: ["sessionStart", "preToolUse", "postToolUse", "preCompact"] },
  vscode: { mcp: ".vscode/mcp.json", hooks: ".github/hooks/hunch.json", key: "servers", events: ["SessionStart", "PreToolUse", "PostToolUse", "PreCompact"] },
  windsurf: { mcp: ".windsurf/mcp_config.json", hooks: ".windsurf/hooks.json", key: "mcpServers", events: ["", "pre_write_code", "post_run_command", ""] },
  antigravity: { mcp: ".agents/mcp_config.json", hooks: ".agents/hooks.json", key: "mcpServers", events: ["PreInvocation", "PreToolUse", "PostToolUse", ""] }
};
var SINCE_2_2 = /* @__PURE__ */ new Set(["cursor:preCompact", "vscode:PreCompact", "antigravity:PostToolUse"]);
var DEVIN_HOOKS = ".devin/hooks.json";
var DEVIN_V1_HOOKS = ".devin/hooks.v1.json";
function hasOwnHooks(root, host) {
  const file = host === "devin" ? DEVIN_V1_HOOKS : HARNESSES[host].hooks;
  try {
    const text = readFileSync(join2(root, file), "utf8");
    if (new RegExp(`--provider\\W+${host}\\b`).test(text)) return true;
    return host === "claude" && commandsIn(parseJsonc(text)).some((c) => isHunchHookCommand(c, false));
  } catch {
    return false;
  }
}
function commandsIn(node) {
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) => k === "command" && typeof v === "string" ? [v] : commandsIn(v));
}
function hasAnyHooks(root) {
  return [...Object.keys(HARNESSES), "devin"].some((host) => hasOwnHooks(root, host));
}
function activeHooksFile(root, harness) {
  const legacy = HARNESSES[harness].hooks;
  if (harness !== "windsurf" || !existsSync2(join2(root, DEVIN_HOOKS))) return legacy;
  try {
    const hooks = parseJsonc(readFileSync(join2(root, DEVIN_HOOKS), "utf8"))?.hooks;
    if (hooks && typeof hooks === "object" && Object.values(hooks).some((v) => Array.isArray(v) && v.length > 0)) return DEVIN_HOOKS;
    return legacy;
  } catch {
    return DEVIN_HOOKS;
  }
}
var exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
var pinPattern = /@davesheffer\/hunch@([^\s"'\],;]+)/g;
var object = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("expected a configuration object");
  return v;
};
function evidenceFor(capability, harness, observed, expectedVersion2) {
  const matches = observed.filter((o) => o.provider === harness && (capability !== "failure-capture" ? CAPABILITY_EVIDENCE[capability].includes(o.event) : o.event === "PostToolUseFailure" || o.event === "PostToolUse" && o.outcome === "failure"));
  return matches.find((o) => o.version === expectedVersion2 && Date.now() - Date.parse(o.at) <= OBSERVATION_FRESH_MS) ?? matches[0];
}
function strings(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}
function hookCommands(value, includeDisabled = false) {
  if (Array.isArray(value)) return value.flatMap((v) => hookCommands(v, includeDisabled));
  if (!value || typeof value !== "object") return [];
  const obj2 = value;
  if (!includeDisabled && obj2.enabled === false || obj2.type !== void 0 && obj2.type !== "command") return [];
  const command = typeof obj2.command === "string" ? obj2.command : "";
  const own = publishedHookCommand(command) !== void 0 || isLauncherHookCommand(command) || /(?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)/.test(command) && /\s"?hook"?(?:\s+"?--provider"?\s+"?[a-z]+"?)?\s*$/.test(command);
  return [...own ? [command] : [], ...obj2.hooks ? hookCommands(obj2.hooks, includeDisabled) : []];
}
var asksServer = (entries) => Array.isArray(entries) && entries.some((e) => Array.isArray(e?.hooks) && e.hooks.some(isServerHook));
function shellVariants(value) {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const { command, bash, powershell } = entry ?? {};
    if (typeof command !== "string" || !hookCommands(entry, true).length) return [];
    return [bash, powershell].filter((v) => typeof v === "string" && v.startsWith(command));
  });
}
function publishedHookCommand(command) {
  const parts = command.trim().match(/"[^"\\]*"|'[^']*'|[^\s"'\\]+/g);
  if (!parts || parts.join(" ") !== command.trim().replace(/\s+/g, " ")) return void 0;
  const tokens = parts.map((p) => /^["']/.test(p) ? p.slice(1, -1) : p);
  if (tokens.some((token) => /\s/.test(token))) return void 0;
  const bare = tokens.join(" ");
  return /^npx(?:\.cmd)? (?:-y|--yes) --package=(?:hunch-exact@npm:)?@davesheffer\/hunch@[0-9A-Za-z.+-]+ (?:-- )?hunch (?:mcp )?hook(?: --provider [a-z]+)?$/.test(bare) ? bare : void 0;
}
function misroutedHook(command) {
  return publishedHookCommand(command)?.includes(" hunch mcp hook") ?? false;
}
function codexBlock(raw) {
  const start = "# >>> hunch mcp (managed) >>>";
  const end = "# <<< hunch mcp <<<";
  if (raw.split(start).length !== 2 || raw.split(end).length !== 2) throw new Error("managed Hunch TOML block missing or duplicated; run hunch init after reviewing custom configuration");
  const begin = raw.indexOf(start), finish = raw.indexOf(end);
  if (finish < begin) throw new Error("malformed managed Hunch TOML block");
  const block = raw.slice(begin + start.length, finish);
  if ((raw.match(/^\s*\[mcp_servers\.hunch\]/gm) ?? []).length !== 1) throw new Error("missing or duplicate Hunch MCP table");
  if (!/^\s*\[mcp_servers\.hunch\]\s*$/m.test(block)) throw new Error("Hunch table is outside its managed block");
  return block;
}
function readLauncher(root, harness) {
  const spec = HARNESSES[harness];
  const raw = readFileSync(join2(root, spec.mcp), "utf8");
  let config;
  if (harness === "codex") {
    config = object(object(parse(raw).mcp_servers).hunch);
  } else {
    config = object(object(object(parseJsonc(raw))[spec.key]).hunch);
  }
  if (config.enabled === false || config.disabled === true) throw new Error("Hunch MCP server is disabled");
  if (typeof config.command !== "string" || !config.command.trim() || !Array.isArray(config.args) || !config.args.every((a) => typeof a === "string")) throw new Error("expected a local stdio command and string arguments");
  return { command: config.command, args: config.args, customEnvironment: ["env", "env_vars", "cwd"].some((key) => config[key] !== void 0) };
}
function expectedVersion(root) {
  const file = join2(root, "package.json");
  if (!existsSync2(file)) return HUNCH_VERSION;
  const manifest = object(JSON.parse(withoutBom(readFileSync(file, "utf8"))));
  const declarations = [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies].filter(Boolean).map(object).map((deps) => deps["@davesheffer/hunch"]).filter((v) => v !== void 0);
  if (new Set(declarations).size > 1) throw new Error("conflicting Hunch dependency versions");
  const version = declarations[0] ?? (manifest.name === "@davesheffer/hunch" ? manifest.version : HUNCH_VERSION);
  if (typeof version !== "string" || !exactVersion.test(version)) throw new Error("pin @davesheffer/hunch to an exact version in package.json before checking integrations");
  return version;
}
function inspectIntegrations(root, selected) {
  const report = { schema: "hunch.integration-health/1", expectedVersion: HUNCH_VERSION, scope: "repository-config", issues: [], notes: [], harnesses: [], pins: [] };
  try {
    report.expectedVersion = expectedVersion(root);
  } catch (e) {
    report.issues.push({ file: "package.json", code: "dependency-version", detail: e.message });
  }
  const firmness = readConfig(hunchPaths(root)).firmness;
  const recordPins = (file, values) => {
    for (const value of values) {
      const pins = [...value.matchAll(pinPattern)];
      if (value.includes("@davesheffer/hunch") && !pins.length) report.issues.push({ file, code: "unpinned-package", detail: "Hunch npm launcher has no exact version; run hunch init with the intended version" });
      for (const [, version = ""] of pins) {
        if (report.pins.some((p) => p.file === file && p.version === version)) continue;
        report.pins.push({ file, version });
        if (version !== report.expectedVersion) report.issues.push({ file, code: "version-drift", detail: isNewerVersion(version, HUNCH_VERSION) ? `Hunch ${version} is newer than the ${HUNCH_VERSION} that runs here; run hunch update` : isNewerVersion(version, report.expectedVersion) ? `Hunch ${version} is newer than the ${report.expectedVersion} in package.json; run hunch update` : `Hunch ${version} differs from expected ${report.expectedVersion}; run hunch integrations repair-pins` });
      }
    }
  };
  let launcherChecked = false;
  const checkLauncher = () => {
    if (launcherChecked) return;
    launcherChecked = true;
    const path = join2(root, HOOK_LAUNCHER_FILE);
    if (!existsSync2(path)) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} is missing, so every hook runs the slower pinned npx fallback; run hunch update and commit it`);
      return;
    }
    let text = "";
    try {
      text = readFileSync(path, "utf8");
    } catch (e) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} is unreadable (${e.message}), so hooks run the slower pinned npx fallback`);
      return;
    }
    if (!ownsLauncherText(text) && bootstrapRunsLauncher(text)) {
      const declared = declaredLauncherPin(text);
      if (declared !== null) recordPins(HOOK_LAUNCHER_FILE, [`@davesheffer/hunch@${declared}`]);
      report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: `mentions ${HOOK_LAUNCHER_MARKER} off its header line, so Hunch will not refresh it, but the hook bootstrap still runs it on every hook${declared !== null ? ` (it pins ${declared})` : ""}; restore the header line (or delete the file) and run hunch init, or remove every ${HOOK_LAUNCHER_MARKER} mention to use the pinned npx fallback` });
      return;
    }
    if (!ownsLauncherText(text)) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} has no ${HOOK_LAUNCHER_MARKER} header line, so it is yours and hooks run the slower pinned npx fallback; delete it and run hunch init to restore the fast path`);
      return;
    }
    const first = report.issues.length;
    const pin = launcherPinOf(text);
    if (pin === null) {
      report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: `carries the ${HOOK_LAUNCHER_MARKER} marker but no readable pin; run hunch integrations repair-pins to regenerate it` });
    } else {
      recordPins(HOOK_LAUNCHER_FILE, [`@davesheffer/hunch@${pin}`]);
      if (!launcherIsCurrent(text)) report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: "modified, or written by an older Hunch template; run hunch integrations repair-pins to regenerate it" });
    }
    let linked = false;
    try {
      linked = lstatSync(path).isSymbolicLink() || lstatSync(dirname(path)).isSymbolicLink();
    } catch {
      linked = false;
    }
    if (linked) for (const issue of report.issues.slice(first)) {
      issue.detail = issue.detail.replace(/; run hunch integrations repair-pins.*$/, `; it or its directory is a symlink, which repair-pins never writes through: re-create it as a regular file in a real directory (delete it, then run hunch init)`);
    }
  };
  let observed = [];
  try {
    observed = readHookObservations(root);
  } catch {
    observed = [];
  }
  for (const harness of selected ? [selected] : Object.keys(HARNESSES)) {
    const spec = HARNESSES[harness];
    const hooksFile = activeHooksFile(root, harness);
    if (!selected && !existsSync2(join2(root, spec.mcp)) && (!hooksFile || !existsSync2(join2(root, hooksFile)))) continue;
    const capabilities = Object.fromEntries(CAPABILITIES.map((c) => [c, { status: "untested", detail: "No runtime evidence" }]));
    report.harnesses.push({ harness, capabilities });
    const mcpPath = join2(root, spec.mcp);
    const hooksFileExists = Boolean(hooksFile && existsSync2(join2(root, hooksFile)));
    let mcpEntryAbsent = false;
    try {
      lstatSync(mcpPath);
    } catch (e) {
      mcpEntryAbsent = e.code === "ENOENT";
    }
    try {
      const launcher = readLauncher(root, harness);
      recordPins(spec.mcp, [launcher.command, ...launcher.args]);
      capabilities.mcp.detail = `Configured locally; run \`hunch integrations check --probe --harness ${harness}\` to verify a fresh server, then reconnect the host`;
    } catch (e) {
      const notConfiguredHere = !selected && hooksFileExists && mcpEntryAbsent && e.code === "ENOENT";
      if (!notConfiguredHere) report.issues.push({ file: spec.mcp, code: "mcp-config", detail: e.message });
      capabilities.mcp.detail = notConfiguredHere ? "Not configured on this machine \u2014 a hooks file exists, but no local MCP config exists yet; run `hunch init` or set up this host" : "MCP configuration disabled, invalid, or outside supported inspection format";
    }
    let events = {};
    let disabled = false;
    const hooksAbsent = !!hooksFile && !existsSync2(join2(root, hooksFile));
    if (hooksFile && !hooksAbsent) {
      try {
        const config = object(parseJsonc(readFileSync(join2(root, hooksFile), "utf8")));
        disabled = config.disableAllHooks === true;
        events = object(harness === "antigravity" ? config.hunch : config.hooks);
        const commands = Object.values(events).flatMap((v) => hookCommands(v));
        if (harness === "antigravity" && commands.length && !JSON.stringify(events.PreToolUse ?? "").includes("edit_file")) {
          report.notes.push(`${hooksFile} names tools Antigravity has renamed, so its edits pass unseen; run \`hunch init\` to update it`);
        }
        recordPins(hooksFile, commands);
        if (commands.some(isShape1LauncherHookCommand)) report.notes.push(`${hooksFile} hooks run the legacy launcher (${LEGACY_HOOK_LAUNCHER_FILE}); run \`hunch init\` to migrate`);
        else if (commands.some(isLegacyLauncherHookCommand)) report.notes.push(`${hooksFile} hooks use an older hook command; run \`hunch init\` to get the fail-open npx fallback`);
        if (commands.some((c) => isLauncherHookCommand(c) && !isShape1LauncherHookCommand(c))) checkLauncher();
        if (commands.some(misroutedHook)) report.issues.push({
          file: hooksFile,
          code: "hook-command",
          detail: "Hunch hooks invoke the MCP subcommand instead of the hook handler; run hunch integrations repair-pins"
        });
      } catch (e) {
        report.issues.push({ file: hooksFile, code: "hook-config", detail: e.message });
      }
    }
    for (const [i, capability] of ["context", "edit-blocking", "failure-capture", "compaction"].entries()) {
      const event = spec.events[i];
      const status = capabilities[capability];
      const matchesProvider = (command) => {
        if (misroutedHook(command)) return false;
        const dialect = (publishedHookCommand(command) ?? command).match(/"?--provider"?\s+"?([a-z]+)"?/i)?.[1]?.toLowerCase() ?? "claude";
        return dialect === harness;
      };
      if (!event) {
        status.status = capability === "context" ? "advisory-only" : "unsupported";
        status.detail = capability === "context" ? "Hunch relies on instructions and voluntary MCP calls on this adapter" : "No Hunch lifecycle adapter for this capability";
      } else if (hooksAbsent) {
        status.detail = `No ${hooksFile}; run hunch init to install this host's lifecycle hooks`;
      } else if (disabled || firmness === "off" || capability === "failure-capture" && process.env.HUNCH_PIPELINE === "0") {
        status.status = "unsupported";
        status.detail = "Disabled by local hook settings, firmness, or HUNCH_PIPELINE";
      } else if (!hookCommands(events[event]).some(matchesProvider) && !(harness === "claude" && asksServer(events[event]))) {
        if (hookCommands(events[event], true).some(matchesProvider)) {
          status.status = "unsupported";
          status.detail = `Hunch ${event} handler disabled by local hook settings`;
        } else {
          status.detail = `Missing Hunch ${event} handler`;
          if (SINCE_2_2.has(`${harness}:${event}`)) report.notes.push(`${hooksFile} lacks the ${event} hook this version adds; run \`hunch init\` to add it`);
          else report.issues.push({ file: hooksFile, code: "missing-hook", detail: status.detail });
        }
      } else if (capability === "edit-blocking" && firmness !== "strict") {
        status.status = "advisory-only";
        status.detail = `firmness=${firmness}; edits are not blocked`;
      } else {
        const hit = evidenceFor(capability, harness, observed, report.expectedVersion);
        const fresh = hit !== void 0 && Date.now() - Date.parse(hit.at) <= OBSERVATION_FRESH_MS;
        if (hit && fresh && hit.version === report.expectedVersion) {
          status.status = "verified";
          status.detail = `${hit.event} observed from the ${harness} host at ${hit.at} on Hunch ${hit.version}; matchers and tool coverage beyond that event are not verified`;
        } else if (hit) {
          status.detail = `${event} configured; last observed ${hit.at} on Hunch ${hit.version}${hit.version === report.expectedVersion ? " (stale)" : `, not the expected ${report.expectedVersion}`}`;
        } else if (capability === "failure-capture" && observed.some((o) => o.provider === harness && o.event === "PostToolUse")) {
          status.detail = `${event} configured; PostToolUse was observed, but no explicit failed-tool event was delivered, so failure capture remains untested`;
        } else {
          status.detail = `${event} configured; host delivery, matchers, and tool coverage are not verified`;
        }
      }
    }
  }
  for (const { harness, capabilities } of report.harnesses) {
    const said = harness === "windsurf" && hasOwnHooks(root, "devin") ? `Windsurf: ${contextTiming("windsurf")}. Devin: ${contextTiming("devin")}` : contextTiming(harness);
    capabilities.context.detail += `. How it arrives: ${said}`;
  }
  if (!report.harnesses.length) report.issues.push({ file: ".", code: "no-integrations", detail: "No repository integrations found; global and managed host settings are not inspected" });
  return report;
}
function hooksLeftBehind(root, home = homedir()) {
  const absent = ["claude", "codex", "cursor"].filter((name) => {
    const { mcp, hooks } = HARNESSES[name];
    const says = (file) => {
      try {
        return /hunch/i.test(readFileSync(file, "utf8"));
      } catch {
        return false;
      }
    };
    return says(join2(root, mcp)) && !existsSync2(join2(root, hooks)) && ![join2(home, hooks), ...name === "claude" ? [join2(root, ".claude", "settings.local.json")] : []].some(says);
  }).map((name) => HARNESSES[name].hooks);
  return gitIgnored(root, absent);
}
function gitIgnored(root, files) {
  if (!files.length) return [];
  const r = spawnSync("git", ["check-ignore", "--", ...files], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  return r.status === 0 ? r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
}
function launcherIsOurs(root) {
  const file = join2(root, HOOK_LAUNCHER_FILE);
  try {
    if (lstatSync(dirname(file)).isSymbolicLink()) return false;
    const entry = lstatSync(file, { throwIfNoEntry: false });
    return !entry || entry.isFile() && ownsLauncherText(readFileSync(file, "utf8"));
  } catch {
    return false;
  }
}
function listenToNotebooks(text) {
  const OLD = /^Edit\|Write\|MultiEdit(?=\||$)/;
  const entries = Object.values(object(object(parseJsonc(text)).hooks)).flatMap((v) => Array.isArray(v) ? v.map(object) : []);
  const ours = (e) => {
    const own = hookCommands([e]);
    return own.length > 0 && own.length === (Array.isArray(e.hooks) ? e.hooks.length : 0);
  };
  let out = text;
  for (const matcher of new Set(entries.filter(ours).map((e) => e.matcher))) {
    if (typeof matcher !== "string" || !OLD.test(matcher) || /\bNotebookEdit\b/.test(matcher)) continue;
    const quoted = JSON.stringify(matcher), n = entries.filter((e) => e.matcher === matcher).length;
    if (entries.some((e) => e.matcher === matcher && !ours(e)) || out.split(quoted).length - 1 !== n) continue;
    out = out.split(quoted).join(JSON.stringify(matcher.replace(OLD, "$&|NotebookEdit")));
  }
  return out;
}
function hooksToRenew(root) {
  return ["cursor", "vscode", "antigravity"].filter((name) => {
    const file = HARNESSES[name].hooks;
    if (!inspectIntegrations(root, name).notes.some((n) => n.startsWith(`${file} `) && / (?:names tools|lacks the) /.test(n))) return false;
    try {
      const config = object(parseJsonc(readFileSync(join2(root, file), "utf8"))), events = object(name === "antigravity" ? config.hunch : config.hooks);
      const all = hookCommands(Object.values(events), true);
      return all.length > 0 && all.length === hookCommands(Object.values(events)).length;
    } catch {
      return false;
    }
  });
}
function newerHere(root, than = HUNCH_VERSION) {
  try {
    return inspectIntegrations(root).pins.map((p) => p.version).filter((v) => isNewerVersion(v, than)).sort((a, b) => isNewerVersion(a, b) ? -1 : 1)[0] ?? null;
  } catch {
    return null;
  }
}
var newerLine = (newer) => `this project uses Hunch ${newer}, newer than the ${HUNCH_VERSION} that runs here, so nothing was changed. Update yours first: npm i -g @davesheffer/hunch@${newer}`;
var newerThanDeclaredLine = (newer, declared) => `this project's assistants use Hunch ${newer}, newer than the ${declared} in its package.json, so nothing was changed. To bring both to the latest: hunch update`;
function assistantNeeds(root) {
  try {
    const broken = [...new Set(Object.values(HARNESSES).flatMap((spec) => [spec.mcp, spec.hooks]))].filter((file) => file?.endsWith(".json") && existsSync2(join2(root, file))).filter((file) => {
      const text = withoutBom(readFileSync(join2(root, file), "utf8"));
      try {
        if (text.trim()) parseJsonc(text);
        return false;
      } catch {
        return true;
      }
    });
    const needs = broken.map((file) => `${file} has a typing error, so nothing in it works: correct it, then run hunch init`);
    const manifest = join2(root, "package.json");
    if (existsSync2(manifest) && object(JSON.parse(withoutBom(readFileSync(manifest, "utf8")))).name === "@davesheffer/hunch") return needs;
    const report = inspectIntegrations(root), used = [.../* @__PURE__ */ new Set([...report.pins.map((p) => p.version), report.expectedVersion])], newer = newerHere(root);
    const behind = used.filter((v) => isNewerVersion(HUNCH_VERSION, v));
    if (newer) needs.push(`this project uses Hunch ${newer}, newer than the ${HUNCH_VERSION} that runs here: hunch update`);
    else if (behind.length) needs.push(`this project still uses Hunch ${behind.join(" and ")}, and this is ${HUNCH_VERSION}: hunch update`);
    return needs;
  } catch {
    return [];
  }
}
function repairIntegrationPins(root, opts = {}) {
  const version = expectedVersion(root);
  const pending = [];
  const read = (file) => existsSync2(join2(root, file)) ? readFileSync(join2(root, file), "utf8") : null;
  const mayLaunch = !!opts.fastHooks && !opts.skip?.(HOOK_LAUNCHER_FILE) && launcherIsOurs(root);
  let runsLauncher = false;
  for (const [name, spec] of Object.entries(HARNESSES)) {
    for (const file of [spec.mcp, spec.hooks, ...name === "windsurf" ? [DEVIN_HOOKS, DEVIN_V1_HOOKS] : []].filter(Boolean)) {
      const path = join2(root, file);
      if (!existsSync2(path) || opts.skip?.(file)) continue;
      let current = resolve2(root);
      for (const part of file.split("/")) {
        current = join2(current, part);
        if (lstatSync(current).isSymbolicLink()) throw new Error(`refusing to rewrite symlink: ${file}`);
      }
      const before = readFileSync(path, "utf8");
      const replace = (text) => text.replace(pinPattern, (match, old) => {
        if (!exactVersion.test(old)) throw new Error(`refusing non-exact Hunch pin in ${file}`);
        return `@davesheffer/hunch@${version}`;
      }).replace(/--package=@davesheffer\/hunch@/g, "--package=hunch-exact@npm:@davesheffer/hunch@");
      let after;
      if (name === "codex" && file === spec.mcp) {
        readLauncher(root, "codex");
        const block = codexBlock(before);
        const table = object(object(parse(block).mcp_servers).hunch);
        if (Object.keys(table).some((key) => !["command", "args", "startup_timeout_sec"].includes(key))) throw new Error(`custom managed settings require manual pin repair: ${file}`);
        const lines = block.split("\n");
        if (lines.some((line) => line.trim() && !line.trim().startsWith("#") && !/^\s*(?:\[mcp_servers\.hunch\]|command\s*=|args\s*=|startup_timeout_sec\s*=)/.test(line))) throw new Error(`custom managed TOML requires manual pin repair: ${file}`);
        const next = lines.map((line) => /^\s*args\s*=/.test(line) ? replace(line.split("#")[0]) + (line.includes("#") ? `#${line.split("#").slice(1).join("#")}` : "") : line).join("\n");
        after = before.replace(block, next);
        parse(after);
      } else {
        const config = object(parseJsonc(before));
        const values = file === spec.mcp ? strings(object(object(config[spec.key]).hunch).args) : Object.values(object(name === "antigravity" ? config.hunch : file === DEVIN_V1_HOOKS ? config : config.hooks)).flatMap((v) => [...hookCommands(v, true), ...shellVariants(v)]);
        const enabledHooks = new Set(file === spec.hooks ? Object.values(object(name === "antigravity" ? config.hunch : config.hooks)).flatMap((v) => hookCommands(v)) : []);
        const replacements = new Map(values.map((v) => {
          const published = file === spec.hooks || file === DEVIN_HOOKS || file === DEVIN_V1_HOOKS ? publishedHookCommand(v) : void 0;
          let repaired = published?.replace(" hunch mcp hook", " hunch hook") ?? v;
          if (name === "claude" && file === spec.hooks && enabledHooks.has(v) && isLegacyLauncherHookCommand(v) && !isShape1LauncherHookCommand(v)) {
            const pin = v.match(/@davesheffer\/hunch@([0-9A-Za-z.+-]+)/)?.[1];
            if (pin && exactVersion.test(pin)) repaired = claudeHookLauncherCommand(pin);
          }
          if (mayLaunch && name === "claude" && file === spec.hooks && enabledHooks.has(v) && published?.endsWith(" hook")) {
            const pin = v.match(/@davesheffer\/hunch@([0-9A-Za-z.+-]+)/)?.[1];
            if (pin && exactVersion.test(pin)) repaired = claudeHookLauncherCommand(pin);
          }
          if (name === "claude" && file === spec.hooks && enabledHooks.has(v) && isLauncherHookCommand(repaired) && !isShape1LauncherHookCommand(repaired)) runsLauncher = true;
          return [v, replace(repaired)];
        }).filter(([a, b]) => a !== b));
        const counts = /* @__PURE__ */ new Map();
        after = before.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"/g, (token) => {
          if (!token.startsWith('"')) return token;
          const value = JSON.parse(token);
          const replacement = replacements.get(value);
          if (replacement !== void 0) counts.set(value, (counts.get(value) ?? 0) + 1);
          return replacement !== void 0 && replacement !== value ? JSON.stringify(replacement) : token;
        });
        for (const [value, count] of counts) {
          if (count !== values.filter((v) => v === value).length) throw new Error(`ambiguous Hunch string also appears outside managed settings in ${file}; refusing repair`);
        }
      }
      if (name === "claude" && file === spec.hooks) after = listenToNotebooks(after);
      if (before !== after) pending.push({ file, before, after });
    }
  }
  const launcher = join2(root, HOOK_LAUNCHER_FILE);
  let launcherText = null;
  if (existsSync2(launcher) && !opts.skip?.(HOOK_LAUNCHER_FILE) && !opts.skip?.(HARNESSES.claude.hooks)) {
    try {
      if (lstatSync(launcher).isFile() && !lstatSync(dirname(launcher)).isSymbolicLink()) launcherText = readFileSync(launcher, "utf8");
    } catch {
      launcherText = null;
    }
  }
  if (launcherText !== null) {
    const before = launcherText;
    const pin = launcherPinOf(before);
    if (ownsLauncherText(before) && (pin !== version || !launcherIsCurrent(before))) {
      if (!exactVersion.test(version)) throw new Error(`refusing non-exact Hunch pin for ${HOOK_LAUNCHER_FILE}`);
      pending.push({ file: HOOK_LAUNCHER_FILE, before, after: renderHookLauncher(version) });
    }
  }
  if (mayLaunch && runsLauncher && !existsSync2(launcher)) {
    if (!exactVersion.test(version)) throw new Error(`refusing non-exact Hunch pin for ${HOOK_LAUNCHER_FILE}`);
    pending.unshift({ file: HOOK_LAUNCHER_FILE, before: null, after: renderHookLauncher(version) });
  }
  for (const { file, before } of pending) if (read(file) !== before) throw new Error(`${file} changed during repair; retry`);
  let done = 0;
  try {
    for (const { file, after } of pending) {
      writeFileAtomic(join2(root, file), after);
      done++;
    }
  } catch (error) {
    const failed = pending[done].file;
    const unrestored = [];
    const edited = [];
    for (const { file, before, after } of pending.slice(0, done).reverse()) {
      try {
        if (readFileSync(join2(root, file), "utf8") !== after) {
          edited.push(file);
          continue;
        }
        if (before === null) rmSync(join2(root, file));
        else writeFileAtomic(join2(root, file), before);
      } catch {
        unrestored.push(file);
      }
    }
    const notes = [
      ...unrestored.length ? [`could NOT restore ${unrestored.join(", ")}; check them by hand`] : [],
      ...edited.length ? [`left ${edited.join(", ")} as edited by someone else after repair wrote it; check them by hand`] : []
    ];
    const state = notes.length ? notes.join("; ") : done ? `restored ${done} already-updated file(s); nothing changed` : "nothing changed";
    throw new Error(`repair-pins could not write ${failed} (${error.message}); ${state}`, { cause: error });
  }
  return pending.map((p) => p.file);
}
function integrationHealthFails(report, required = []) {
  return report.issues.length > 0 || report.harnesses.some((h) => required.some((c) => h.capabilities[c].status !== "verified"));
}
function formatIntegrationHealth(report) {
  return [
    `Hunch integrations \u2014 expected ${report.expectedVersion} (repository configuration only)`,
    ...report.harnesses.map((h) => `${h.harness}:
${CAPABILITIES.map((c) => `  ${c}: ${h.capabilities[c].status} \u2014 ${h.capabilities[c].detail}`).join("\n")}`),
    ...report.issues.map((i) => `ERROR ${i.file}: ${i.detail}`),
    ...report.notes.map((n) => `NOTE ${n}`),
    "Hooks become verified only from lifecycle events observed inside the host on the expected version within 30 days. Global settings, active sessions, and model compliance are not verified."
  ].join("\n");
}
function integrationSessionWarning(root, harness) {
  if (process.env.HUNCH_BY_PLUGIN) return "";
  if (harness === "devin") return "";
  try {
    const report = inspectIntegrations(root, harness);
    if (!report.issues.length) return "";
    const issues = [...new Set(report.issues.map((i) => `${i.file}: ${i.detail}`))];
    return `Hunch integration needs attention: ${issues.slice(0, 3).join("; ").slice(0, 1200)}. Run hunch integrations check; do not assume full harness coverage.`;
  } catch {
    return "";
  }
}

export {
  recordHookObservation,
  deliversPromptEvent,
  deliversCommandOutcome,
  deliversClosingMessage,
  deliversPostToolEvent,
  contextReach,
  applyPatchTo,
  resolveEventPaths,
  hookProvider,
  realHookProvider,
  normalizeHookEvent,
  MAX_CONTEXT_BYTES,
  contextHookOutput,
  denyHookOutput,
  postToolBlockOutput,
  deliversPostToolBlock,
  stopHookOutput,
  CAPABILITIES,
  HARNESSES,
  hasOwnHooks,
  hasAnyHooks,
  readLauncher,
  expectedVersion,
  inspectIntegrations,
  hooksLeftBehind,
  gitIgnored,
  hooksToRenew,
  newerHere,
  newerLine,
  newerThanDeclaredLine,
  assistantNeeds,
  repairIntegrationPins,
  integrationHealthFails,
  formatIntegrationHealth,
  integrationSessionWarning
};
