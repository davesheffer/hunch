/**
 * Provider hook dialects → Hunch's one internal event shape.
 *
 * Hook payloads are an integration boundary: every provider is free to rename
 * fields or tools. Keep that variability here so the policy engine receives
 * the same small, fail-open shape regardless of the assistant that emitted it.
 */
import { isAbsolute, resolve } from "node:path";
export const HOOK_PROVIDERS = ["claude", "codex", "vscode", "windsurf", "antigravity", "cursor", "devin"] as const;
export type HookProvider = (typeof HOOK_PROVIDERS)[number];

/** What each host's hooks can do. A Record, so a new provider must declare every answer.
 *  - closing: the stop hook carries the assistant's closing message;
 *  - prompt: a hook carries the user's prompt text;
 *  - outcome: the hook after a command carries its result. Gates keyed on a result stay advisory
 *    elsewhere (Windsurf's post_run_command sends only the command line and cwd);
 *  - postTool: a hook fires after a tool call at all;
 *  - now: the events whose context answer the model reads at that moment. Text for any other event
 *    waits for the next of these; with none, the host's rules file and MCP carry the memory.
 *  Sources and dates: test/hook-contracts.test.ts. */
interface HostHooks { prompt: boolean; outcome: boolean; postTool: boolean; closing?: true; now: readonly HunchHookEvent[] }
/** How memory arrives while someone works in this host, in a line for the user. */
export function contextTiming(provider: HookProvider): string {
  if (contextReach(provider, "PreToolUse") === "now") return "memory arrives with the prompt and before each edit";
  if (contextReach(provider, "PostToolUse") === "never") return "this host shows the assistant nothing a hook says: memory comes from the rules file and the Hunch tools; edits are still checked";
  const prompt = contextReach(provider, "UserPromptSubmit") === "now" ? "with the prompt" : "with the first tool result after a prompt";
  return `memory arrives ${prompt}, when a file is opened, and right after an edit (this host takes no text before one); refusals still stop the edit`;
}
const ALL_CONTEXT = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"] as const;
const HOSTS: Record<HookProvider, HostHooks> = {
  claude: { prompt: true, outcome: true, postTool: true, closing: true, now: ALL_CONTEXT },
  codex: { prompt: true, outcome: true, postTool: true, closing: true, now: ALL_CONTEXT },
  // Copilot drops what a prompt or pre-tool hook answers beside a refusal.
  vscode: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "SubagentStart", "PostToolUse", "PostToolUseFailure"] },
  cursor: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "PostToolUse", "PostToolUseFailure"] },
  devin: { prompt: true, outcome: true, postTool: true, now: ["SessionStart", "UserPromptSubmit", "PostToolUse"] },
  // PreInvocation (our UserPromptSubmit) runs before every model call, so what waits for it is on
  // time. Its older versions send no result, so gates on one stay advisory.
  antigravity: { prompt: true, outcome: false, postTool: true, now: ["SessionStart", "UserPromptSubmit"] },
  windsurf: { prompt: true, outcome: false, postTool: true, now: [] },
};
export function deliversPromptEvent(provider: HookProvider): boolean { return HOSTS[provider].prompt; }
export function deliversCommandOutcome(provider: HookProvider): boolean { return HOSTS[provider].outcome; }
export function deliversClosingMessage(provider: HookProvider): boolean { return !!HOSTS[provider].closing; }
export function deliversPostToolEvent(provider: HookProvider): boolean { return HOSTS[provider].postTool; }
/** When the model reads what a hook answers to `event`: at once, with a later hook, or never. */
export function contextReach(provider: HookProvider, event: HunchHookEvent): "now" | "later" | "never" {
  const { now } = HOSTS[provider];
  return now.includes(event) ? "now" : now.length ? "later" : "never";
}

export type HunchHookEvent = "PreToolUse" | "PostToolUse" | "PostToolUseFailure" | "UserPromptSubmit" | "SessionStart" | "SubagentStart" | "PreCompact" | "Stop";

/** One file section of a Codex `apply_patch` payload. */
export interface HunchPatchFile {
  /** The path as written in the patch (may be absolute). */
  path: string;
  /** The path as the patch text has it, where `path` was resolved since. */
  written?: string;
  action: "update" | "add" | "delete";
  /** `*** Move to:` destination, when the section renames the file. */
  moved_to?: string;
  /** Only the lines this section adds (`+` prefix stripped). */
  added_lines: string[];
}

export interface HunchToolInput {
  file_path?: string;
  new_string?: string;
  /** The text `new_string` replaces, so the edit can be judged by the file it leaves. */
  old_string?: string;
  replace_all?: boolean;
  /** Claude Code's NotebookEdit: `new_string` is this cell's new source. */
  cell?: { id?: string; mode: string };
  content?: string;
  edits?: Array<{ new_string?: string; old_string?: string; replace_all?: boolean }>;
  command?: string;
  skill?: string;
  /** hunch_why target: the record id or path an MCP consult named. */
  target?: string;
  /** Codex `apply_patch` only: every file the patch touches. `file_path` is the
   * first entry's path and `content` the raw patch, for single-file consumers. */
  patch_files?: HunchPatchFile[];
}

/** A provider-neutral observation of the tool result. Output is ephemeral: the
 * pipeline compares it with bounded expectations but never persists it. */
export interface HunchToolOutcome {
  status: "success" | "failure" | "unknown";
  output: string;
  /** The command went to the background: it has no result yet. */
  running?: true;
}

export interface HunchHookInput {
  hook_event_name: HunchHookEvent;
  session_id?: string;
  /** Native Claude correlation; never synthesize these from prompt text/time. */
  prompt_id?: string;
  cwd?: string;
  agent_id?: string;
  tool_name?: string;
  tool_input?: HunchToolInput;
  tool_outcome?: HunchToolOutcome;
  /** The host's own id of this tool call, so a hook registered twice is counted once. */
  tool_use_id?: string;
  /** Claude Code's AskUserQuestion only. Before the call, `prefilled` says the agent put
   * answers into its own question; after it, `picks` holds what the person chose. */
  menu?: { prefilled: boolean; picks: Array<{ question: string; answer: string; options: string[] }> };
  prompt?: string;
  /** SessionStart origin ("startup" | "resume" | "clear" | "compact") — compaction
   * summarizes away injected grounding, so "compact" resets injection dedup. */
  source?: string;
  /** SubagentStart: the delegated agent's type (e.g. "Explore", "Plan"). */
  agent_type?: string;
  /** Stop: the user canceled the turn, or it broke off on an error. */
  interrupted?: true;
  /** SessionStart: this version of the host never sends a prompt. */
  no_prompts?: true;
  /** Stop: the host's session transcript (JSONL), when it supplies one. */
  transcript_path?: string;
  /** Stop: the host's final assistant message, when it supplies one. */
  last_assistant_message?: string;
}

type JsonObject = Record<string, unknown>;

function obj(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function stringAt(input: JsonObject, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = str(input[key]);
    if (value) return value;
  }
  return undefined;
}

function hunchToolName(name: string | undefined, input: HunchToolInput): string | undefined {
  if (!name) return undefined;
  const lower = name.toLowerCase();
  if (lower === "notebookedit") return "Edit";
  if (/multi.*(edit|replace)|edit.*files|multi_replace/.test(lower)) return "MultiEdit";
  if (/^(read|read_file|view|view_file|view_file_outline)$/.test(lower)) return "Read";
  if (/^(edit|edit_file|strreplace|str_replace_editor|insert_edit_into_file|replace_string_in_file|replace_file_content)$/.test(lower) || /replace.*(string|content)/.test(lower)) return "Edit";
  if (/^(write|create|create_file|write_to_file)$/.test(lower) || /write.*file/.test(lower)) return "Write";
  if (/(shell|bash|terminal|run_command|run.*command|powershell)|^exec$/.test(lower)) return "Bash";
  if (/skill/.test(lower)) return "Skill";
  // A provider can call an edit tool something new. A file path plus proposed
  // content is enough to safely treat it as a write for policy purposes.
  if (input.file_path && (input.new_string || input.content || input.edits?.length)) return "Edit";
  return name;
}

/** The text an edit replaces, under the name each host gives it. */
function oldText(raw: JsonObject): string | undefined {
  const old = raw.old_string ?? raw.oldString ?? raw.old_str ?? raw.TargetContent ?? raw.targetContent ?? raw.Target;
  return typeof old === "string" ? old : undefined;
}

function edits(value: unknown): HunchToolInput["edits"] {
  if (!Array.isArray(value)) return undefined;
  const normalized = value
    .map((item) => obj(item))
    .filter((item): item is JsonObject => !!item)
    .map((item) => {
      const old = oldText(item);
      return { new_string: stringAt(item, "new_string", "newString", "new_str", "ReplacementContent", "replacementContent"), ...(typeof old === "string" ? { old_string: old } : {}), ...((item.replace_all ?? item.replaceAll) === true ? { replace_all: true } : {}) };
    });
  return normalized.length ? normalized : undefined;
}

/** Parse Codex `apply_patch` text into one entry per touched file. Only `+` lines
 * inside a file section count as added: removed (`-`) and context (` `) lines are
 * text the edit takes away or leaves alone, so a content-matched gate must not read
 * them as proposed content. Paths are returned exactly as written in the patch;
 * the CLI normalizes them against the repository root. */
const PATCH_HEADER = /^\*\*\* (Update|Add|Delete) File: (.+?)\s*$/;
const PATCH_MOVE = /^\*\*\* Move to: (.+?)\s*$/;
export function parseApplyPatch(patch: string): HunchPatchFile[] {
  const files: HunchPatchFile[] = [];
  let current: HunchPatchFile | undefined;
  for (const line of patch.split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) {
      current = { path: header[2]!, action: header[1]!.toLowerCase() as HunchPatchFile["action"], added_lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    const move = PATCH_MOVE.exec(line);
    if (move) {
      current.moved_to = move[1]!;
      continue;
    }
    // `*** End Patch` / `*** End of File` close sections; they carry no content.
    if (line.startsWith("*** ")) continue;
    // A unified-diff style file header is not content; apply_patch has none, but
    // a model can still emit one.
    if (/^\+\+\+ (?:[ab]\/|\/dev\/null)/.test(line)) continue;
    if (line.startsWith("+")) current.added_lines.push(line.slice(1));
  }
  return files;
}

/** The text of `path` once `patch` is applied to `current`, with the lines the patch takes out;
 *  `after` null when a hunk does not fit the file. */
export function applyPatchTo(patch: string, path: string, current: string): { after: string | null; removed: string[] } {
  const removed: string[] = [];
  const hunks: Array<{ was: string[]; now: string[] }> = [];
  let mine = false, add = false;
  for (const line of patch.split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) { mine = header[2] === path; if (mine) add = header[1] === "Add"; continue; }
    if (!mine || line.startsWith("*** ")) continue;
    if (line.startsWith("@@") || !hunks.length) hunks.push({ was: [], now: [] });
    if (line.startsWith("@@")) continue;
    const hunk = hunks.at(-1)!, body = line.slice(1);
    if (!line.startsWith("+")) hunk.was.push(body);
    if (!line.startsWith("-")) hunk.now.push(body);
    else removed.push(body);
  }
  if (add) return { after: hunks.flatMap((h) => h.now).join("\n"), removed };
  const text = current.split(/\r?\n/);
  let from = 0;
  for (const { was, now } of hunks) {
    const fits = (at: number, same: (a: string, b: string) => boolean): boolean => was.every((l, i) => at + i < text.length && same(text[at + i]!, l));
    const find = (same: (a: string, b: string) => boolean): number => { for (let at = from; at + was.length <= text.length; at++) if (fits(at, same)) return at; return -1; };
    let at = was.length ? find((a, b) => a === b) : text.length;
    if (at < 0) at = find((a, b) => a.trim() === b.trim());
    if (at < 0) return { after: null, removed };
    text.splice(at, was.length, ...now);
    from = at + now.length;
  }
  return { after: text.join("\n"), removed };
}

/** Codex edits files through `apply_patch` and hands hooks the patch text as `command`
 * (`*** Update File: path`). Every touched file is listed in `patch_files` so the
 * pre-edit gate runs per file; the first path stays `file_path` and the whole patch
 * stays `content` for consumers that read the single-file shape.
 *
 * A patch a Codex script (code mode) applies fires the same event with the same payload. */
function applyPatchInput(raw: JsonObject): HunchToolInput | undefined {
  const patch = [raw.command, raw.input, raw.patch, raw.content].find((v): v is string => typeof v === "string" && /\*\*\* Begin Patch/.test(v));
  if (!patch) return undefined;
  const files = parseApplyPatch(patch);
  return files.length ? { file_path: files[0]!.path, content: patch, patch_files: files } : undefined;
}

/** VS Code's multi_replace_string_in_file edits several files in one call: one patch section each. */
function replacementsInput(value: unknown): HunchToolInput | undefined {
  if (!Array.isArray(value)) return undefined;
  const lines = (text: string | undefined, mark: string): string[] => text ? text.replace(/\r?\n$/, "").split(/\r?\n/).map((l) => mark + l) : [];
  const sections = value.map(obj).flatMap((item) => {
    const path = item && stringAt(item, "filePath", "file_path", "path");
    return path ? [`*** Update File: ${path}`, "@@", ...lines(oldText(item), "-"), ...lines(stringAt(item, "newString", "new_string"), "+")] : [];
  });
  return sections.length ? applyPatchInput({ patch: ["*** Begin Patch", ...sections, "*** End Patch"].join("\n") }) : undefined;
}

function normalizeToolInput(value: unknown, allowPatch = false): HunchToolInput | undefined {
  const raw = obj(value) ?? (allowPatch && typeof value === "string" ? { patch: value } : null);
  if (!raw) return undefined;
  const several = replacementsInput(raw.replacements);
  if (several) return several;
  // Only an apply_patch tool carries patch text in a generic `input`,
  // `patch`, or `content` field. A normal Write can contain documentation or
  // examples with these markers; interpreting those as a patch would retarget
  // policy to the first file named in the prose.
  const patched = allowPatch && !stringAt(raw, "file_path", "filePath", "path") ? applyPatchInput(raw) : undefined;
  if (patched) return patched;
  const replacementChunks = Array.isArray(raw.ReplacementChunks) ? raw.ReplacementChunks : raw.replacementChunks;
  const chunkEdits = Array.isArray(replacementChunks)
    ? replacementChunks.map((chunk) => obj(chunk)).filter((chunk): chunk is JsonObject => !!chunk)
      .map((chunk) => { const old = oldText(chunk); return { new_string: stringAt(chunk, "ReplacementContent", "replacementContent", "new_string", "newString"), ...(old === undefined ? {} : { old_string: old }) }; })
    : undefined;
  const out: HunchToolInput = {
    file_path: stringAt(raw, "file_path", "filePath", "path", "uri", "TargetFile", "targetFile", "AbsolutePath", "absolutePath", "Path", "notebook_path"),
    new_string: stringAt(raw, "new_string", "newString", "new_str", "ReplacementContent", "replacementContent", "Replacement", "new_source"),
    ...(typeof raw.notebook_path === "string" ? { cell: { id: stringAt(raw, "cell_id"), mode: stringAt(raw, "edit_mode") ?? "replace" } } : {}),
    ...(oldText(raw) === undefined ? {} : { old_string: oldText(raw) }),
    ...((raw.replace_all ?? raw.replaceAll) === true ? { replace_all: true } : {}),
    content: stringAt(raw, "content", "contents", "file_text", "CodeContent", "codeContent", "Content"),
    edits: edits(raw.edits) ?? edits(raw.files) ?? chunkEdits,
    // Codex's shell tools carry argv arrays (["bash", "-lc", "…"]); policies read one string.
    command: stringAt(raw, "command", "commandLine", "CommandLine", "cmd")
      ?? (Array.isArray(raw.command) && raw.command.every(p => typeof p === "string") ? (raw.command as string[]).join(" ") : undefined),
    skill: stringAt(raw, "skill", "skillName", "name"),
    ...(typeof raw.target === "string" ? { target: raw.target } : {}),
  };
  return Object.values(out).some((v) => v !== undefined) ? out : undefined;
}

const MAX_TOOL_OUTPUT = 200_000;

/** MCP results reach Claude Code hooks as a list of content blocks; join their texts so line structure survives. */
function textBlocks(value: unknown): string | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const texts: string[] = [];
  for (const item of value) {
    const b = obj(item);
    if (!b || b.type !== "text" || typeof b.text !== "string") return undefined;
    texts.push(b.text);
  }
  return texts.join("\n");
}

function toolOutput(value: unknown): string {
  if (typeof value === "string") return value.slice(0, MAX_TOOL_OUTPUT);
  const blocks = textBlocks(value) ?? textBlocks(obj(value)?.content);
  if (blocks !== undefined) return blocks.slice(0, MAX_TOOL_OUTPUT);
  const raw = obj(value);
  if (raw) {
    const parts = ["stdout", "stderr", "output", "content", "error", "message"]
      .map((key) => raw[key])
      .flatMap((item) => typeof item === "string" && item ? [item] : []);
    if (parts.length) return parts.join("\n").slice(0, MAX_TOOL_OUTPUT);
  }
  try {
    return JSON.stringify(value ?? "").slice(0, MAX_TOOL_OUTPUT);
  } catch {
    return "";
  }
}

function explicitToolOutcome(response: unknown): HunchToolOutcome["status"] {
  const raw = obj(response);
  // A bare string carries no status. Codex sends a Bash call's raw output this
  // way, without its exit code, and a failing test run prints output as readily
  // as a passing one. Status-looking text inside it ("Exit code: 0") is output
  // the command itself can print, so it is never parsed as a status either.
  if (!raw) return "unknown";
  if (raw.success === false || raw.is_error === true || raw.isError === true || (raw.error !== undefined && raw.error !== null)) return "failure";
  const status = raw.status;
  if (typeof status === "string") {
    if (/^(?:failure|failed|error|errored)$/i.test(status.trim())) return "failure";
  }
  // Still running, or cut off by the user: there is no result yet.
  if (typeof raw.backgroundTaskId === "string" || raw.interrupted === true) return "unknown";
  let explicitSuccess = raw.success === true || raw.is_error === false || raw.isError === false;
  for (const key of ["exit_code", "exitCode", "return_code", "returnCode"]) {
    const value = raw[key];
    const numeric = typeof value === "number" ? value : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : undefined;
    if (numeric === undefined || !Number.isFinite(numeric)) continue;
    if (numeric !== 0) return "failure";
    explicitSuccess = true;
  }
  if (typeof status === "string" && /^(?:success|succeeded|ok|completed)$/i.test(status.trim())) explicitSuccess = true;
  if (explicitSuccess) return "success";
  // Common successful tool-result shapes carry output fields even when the
  // output is empty (Claude Code routes failed calls to PostToolUseFailure
  // instead). An unstructured string remains unknown (see above).
  if (["stdout", "stderr", "output", "content"].some(key => Object.prototype.hasOwnProperty.call(raw, key))) return "success";
  return "unknown";
}

/** Copilot's `{ result_type, text_result_for_llm }`. "success" says the tool ran: whether a shell
 *  command also succeeded shows only where its text ends in an exit code. */
function copilotOutcome(raw: JsonObject, shell: boolean): HunchToolOutcome {
  const output = toolOutput(raw.text_result_for_llm);
  if (raw.result_type !== "success") return { status: raw.result_type === undefined ? "unknown" : "failure", output };
  if (!shell) return { status: "success", output };
  const code = /\bexit(?:ed with)? (?:exit )?code:? (\d+)\W*$/i.exec(output)?.[1];
  return { status: code === undefined ? "unknown" : code === "0" ? "success" : "failure", output };
}

/** Antigravity's result text. For a command it opens with the host's own exit line; without
 *  that line the command is still running. */
function antigravityOutcome(input: JsonObject, shell: boolean): HunchToolOutcome {
  const error = str(input.error), output = toolOutput(error ?? input.result ?? "");
  if (error) return { status: "failure", output };
  // Versions before the field existed: nothing is known, least of all that it still runs.
  if (input.result === undefined) return { status: "unknown", output };
  if (!shell) return { status: "success", output };
  const code = /^Command exited with code (-?\d+)/.exec(output)?.[1];
  return code === undefined ? { status: "unknown", output, running: true } : { status: code === "0" ? "success" : "failure", output };
}

/** Cursor's postToolUse carries `tool_output` as a JSON-stringified result
 * payload, e.g. `{"exitCode":0,"stdout":"..."}` (#496).
 * Parsed, its exit code reaches the probe gate; text that is not a JSON object
 * stays a bare string, which carries no status. */
function cursorToolOutput(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return obj(parsed) ?? value;
  } catch {
    return value;
  }
}

function normalizeToolOutcome(input: JsonObject, event: HunchHookEvent, provider?: HookProvider): HunchToolOutcome | undefined {
  if (event !== "PostToolUse" && event !== "PostToolUseFailure") return undefined;
  const copilot = obj(input.tool_result);
  if (event === "PostToolUse" && copilot && "text_result_for_llm" in copilot) return copilotOutcome(copilot, /bash|shell|terminal/i.test(stringAt(input, "tool_name") ?? ""));
  const response = input.tool_response ?? input.toolResponse ?? input.tool_result ?? input.toolResult
    ?? (provider === "cursor" ? cursorToolOutput(input.tool_output) ?? input.output : undefined);
  return {
    // Claude Code splits successful and failed calls into separate lifecycle
    // events. Providers without that split may expose an explicit result flag.
    status: event === "PostToolUseFailure" ? "failure" : explicitToolOutcome(response),
    output: event === "PostToolUseFailure"
      ? toolOutput(input.error ?? (provider === "cursor" ? input.error_message : undefined) ?? response)
      : toolOutput(response),
    ...(typeof obj(response)?.backgroundTaskId === "string" ? { running: true as const } : {}),
  };
}

function menuEvent(input: JsonObject, event: HunchHookEvent): HunchHookInput["menu"] {
  const given = obj(obj(input.tool_input)?.answers);
  const answers = event === "PostToolUse" ? obj(obj(input.tool_response)?.answers) : null;
  const questions = obj(input.tool_input)?.questions;
  const optionsOf = (question: string): string[] => {
    const q = (Array.isArray(questions) ? questions : []).map(obj).find((x) => x?.question === question);
    return (Array.isArray(q?.options) ? q.options : []).flatMap((o: unknown) => { const label = obj(o)?.label; return typeof label === "string" ? [label] : []; });
  };
  return {
    prefilled: event === "PreToolUse" && !!given && Object.keys(given).length > 0,
    picks: Object.entries(answers ?? {}).flatMap(([question, answer]) => typeof answer === "string" ? [{ question, answer, options: optionsOf(question) }] : []),
  };
}

function eventName(value: unknown, provider: HookProvider): HunchHookEvent | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.toLowerCase();
  const map: Record<string, HunchHookEvent> = {
    pretooluse: "PreToolUse",
    posttooluse: "PostToolUse",
    posttoolusefailure: "PostToolUseFailure",
    userpromptsubmit: "UserPromptSubmit",
    sessionstart: "SessionStart",
    subagentstart: "SubagentStart",
    precompact: "PreCompact",
    stop: "Stop",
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
  return undefined;
}

/** Relative paths are relative to where the assistant works, which can be a subfolder of the project
 *  or a folder above it. A path that only fits from the project's root stays as it is. */
export function resolveEventPaths(evt: HunchHookInput, root: string, exists: (path: string) => boolean): void {
  const input = evt.tool_input;
  if (!input || !evt.cwd || !isAbsolute(evt.cwd) || resolve(evt.cwd) === resolve(root)) return;
  const cwd = evt.cwd;
  const fromCwd = (path: string): boolean => !isAbsolute(path) && !/^(?:[A-Za-z]:|file:)/.test(path) && (exists(resolve(cwd, path)) || !exists(resolve(root, path)));
  for (const f of input.patch_files ?? []) {
    if (!fromCwd(f.path) || (f.moved_to && !exists(resolve(cwd, f.path)) && !exists(resolve(cwd, f.moved_to)) && exists(resolve(root, f.moved_to)))) continue;
    f.written = f.path;
    f.path = resolve(cwd, f.path);
    if (f.moved_to) f.moved_to = resolve(cwd, f.moved_to);
  }
  if (input.patch_files?.length) input.file_path = input.patch_files[0]!.path;
  else if (input.file_path && fromCwd(input.file_path)) input.file_path = resolve(cwd, input.file_path);
}

/** Parse a provider name supplied by a hook config. Unknown values intentionally
 * return null so a bad config cannot make an edit fail. */
export function hookProvider(value: unknown): HookProvider | null {
  return typeof value === "string" && (HOOK_PROVIDERS as readonly string[]).includes(value.toLowerCase())
    ? value.toLowerCase() as HookProvider
    : null;
}

/** The host a hook call really comes from. Cursor, Copilot and Devin also run the hooks of a
 *  project's Claude Code settings, with their own payload and their own reading of the answer. */
export function realHookProvider(configured: HookProvider, raw: unknown, env: NodeJS.ProcessEnv = process.env): HookProvider {
  const input = obj(raw);
  if (configured !== "claude" || !input) return configured;
  if (typeof input.cursor_version === "string") return "cursor";
  if (input.timestamp !== undefined && input.permission_mode === undefined && input.prompt_id === undefined) return "vscode";
  return env.DEVIN_PROJECT_DIR ? "devin" : configured;
}

/** Windsurf Cascade (docs.windsurf.com/windsurf/cascade/hooks) names the event in
 * top-level `agent_action_name` (`pre_write_code`, `post_run_command`, …) and
 * carries per-event data in `tool_info`. The tool is implied by the event. Payloads
 * written before #484 (`event` + `agent_action_name: "write_code"`) still parse. */
function normalizeWindsurfEvent(input: JsonObject): HunchHookInput | null {
  const action = stringAt(input, "agent_action_name")?.toLowerCase();
  const legacy = typeof input.event === "string" ? input.event : typeof input.hook_event_name === "string" ? input.hook_event_name : undefined;
  const name = eventName(action, "windsurf") ? action! : legacy?.toLowerCase();
  const event = eventName(name, "windsurf");
  if (!name || !event) return null;
  const info = obj(input.tool_info) ?? obj(input.toolInput) ?? obj(input.tool_input) ?? {};
  const kind = name.replace(/^(?:pre|post)_/, "");
  const base = {
    hook_event_name: event,
    session_id: stringAt(input, "trajectory_id", "session_id", "sessionId"),
  };
  if (event === "UserPromptSubmit") {
    return { ...base, prompt: stringAt(info, "user_prompt", "prompt") ?? stringAt(input, "prompt", "user_prompt", "userPrompt") };
  }
  const toolOutcome = normalizeToolOutcome(input, event);
  const outcome = toolOutcome ? { tool_outcome: toolOutcome } : {};
  if (kind === "run_command") {
    const command = stringAt(info, "command_line", "command", "commandLine");
    const cwd = stringAt(info, "cwd");
    return { ...base, ...(cwd ? { cwd } : {}), tool_name: "Bash", tool_input: command ? { command } : undefined, ...outcome };
  }
  // Reads and MCP calls are observed only: their arguments never reach the
  // pre-edit gate, which treats any file_path as an edit target.
  if (kind === "read_code") return { ...base, tool_name: "Read", ...outcome };
  if (kind === "mcp_tool_use") {
    const server = stringAt(info, "mcp_server_name", "server_name", "server");
    const tool = stringAt(info, "mcp_tool_name", "tool_name", "tool");
    return { ...base, tool_name: server && tool ? `mcp__${server}__${tool}` : tool ?? "mcp", ...outcome };
  }
  const toolInput = normalizeToolInput(info);
  return { ...base, tool_name: kind === "write_code" ? "Edit" : hunchToolName(stringAt(input, "tool_name", "toolName"), toolInput ?? {}), tool_input: toolInput, ...outcome };
}

/** Antigravity names the event in `hookEventName`. Versions before that field are told apart by what
 *  else they send, and carry no prompt: their PreInvocation is the session's orientation. */
function normalizeAntigravityEvent(input: JsonObject): HunchHookInput | null {
  const named = stringAt(input, "hookEventName");
  const event = named ? eventName(named, "antigravity")
    : input.toolCall ? "PreToolUse" : input.invocationNum !== undefined ? "SessionStart" : input.executionNum !== undefined ? "Stop" : undefined;
  if (!event) return null;
  const call = obj(input.toolCall);
  const toolInput = normalizeToolInput(call?.args);
  const tool = hunchToolName(stringAt(call ?? {}, "name"), toolInput ?? {});
  const cwd = stringAt(input, "cwd"), prompt = stringAt(input, "lastUserInput");
  const why = stringAt(input, "terminationReason");
  return {
    hook_event_name: event,
    session_id: stringAt(input, "conversationId"),
    ...(cwd ? { cwd } : {}),
    tool_name: tool,
    tool_input: toolInput,
    ...(event === "PostToolUse" ? { tool_outcome: antigravityOutcome(input, tool === "Bash") } : {}),
    ...(event === "UserPromptSubmit" && prompt ? { prompt } : {}),
    ...(event === "SessionStart" && !named ? { no_prompts: true as const } : {}),
    ...(event === "Stop" && why && /CANCEL|ERROR/.test(why) ? { interrupted: true as const } : {}),
  };
}

/** Normalize a hook stdin payload. Unknown/malformed events return null and the
 * CLI exits successfully without output — the Never Block on Hook Failure rule. */
export function normalizeHookEvent(raw: unknown, provider: HookProvider): HunchHookInput | null {
  const input = obj(raw);
  if (!input) return null;

  if (provider === "antigravity") return normalizeAntigravityEvent(input);

  if (provider === "windsurf") return normalizeWindsurfEvent(input);

  const event = eventName(input.hook_event_name ?? input.hookEventName ?? input.event, provider);
  if (!event) return null;
  // Cursor's before/afterShellExecution carry the command at top level and no
  // tool name. afterShellExecution has no exit status (only `output`), so its
  // outcome stays unknown; the installed postToolUse hook delivers the status.
  const cursorShell = provider === "cursor" && input.tool_name === undefined && input.tool_input === undefined && typeof input.command === "string";
  const rawToolName = cursorShell ? "Shell" : stringAt(input, "tool_name", "toolName");
  const toolInput = normalizeToolInput(cursorShell ? { command: input.command } : input.tool_input ?? input.toolInput,
    // Copilot reports its apply_patch as Edit, still with the patch as input.
    /^(?:apply_patch|patch)$/i.test(rawToolName ?? "") ? provider !== "claude" : provider === "vscode" && rawToolName === "Edit");
  const toolName = hunchToolName(rawToolName, toolInput ?? {});
  // An editor tool's `command` ("str_replace") is no shell command.
  if (toolInput?.file_path && toolInput.command && toolName !== "Bash") delete toolInput.command;
  const toolOutcome = normalizeToolOutcome(input, event, provider);
  const ids: Record<string, unknown> = {
    prompt_id: input.prompt_id ?? (provider === "codex" ? input.turn_id : provider === "cursor" ? input.generation_id : undefined),
    cwd: input.cwd ?? (provider === "cursor" && Array.isArray(input.workspace_roots) && typeof input.workspace_roots[0] === "string" ? input.workspace_roots[0].replace(/^\/(?=[A-Za-z]:)/, "") : undefined),
    agent_id: input.agent_id,
    tool_use_id: input.tool_use_id,
  };
  return {
    hook_event_name: event,
    session_id: stringAt(input, "session_id", "sessionId", "conversation_id", "conversationId"),
    // Codex says `turn_id` and Cursor `generation_id` where Claude Code says `prompt_id`; all are
    // the host's own per-prompt identities, never synthesized.
    ...Object.fromEntries(Object.entries(ids).filter(([, v]) => v !== undefined && v !== null).map(([key, v]) => [key, typeof v === "string" ? v : ""])),
    tool_name: toolName,
    tool_input: toolInput,
    ...(toolOutcome ? { tool_outcome: toolOutcome } : {}),
    ...(provider === "claude" && rawToolName === "AskUserQuestion" ? { menu: menuEvent(input, event) } : {}),
    prompt: stringAt(input, "prompt", "user_prompt", "userPrompt"),
    source: stringAt(input, "source"),
    agent_type: stringAt(input, "agent_type", "agentType", "subagent_type", "subagentType"),
    ...(event === "Stop" && (input.status === "aborted" || input.status === "error") ? { interrupted: true as const } : {}),
    ...(provider === "claude" && typeof input.transcript_path === "string" ? { transcript_path: input.transcript_path } : {}),
    ...(deliversClosingMessage(provider) && typeof input.last_assistant_message === "string" ? { last_assistant_message: input.last_assistant_message } : {}),
  };
}

/** The most bytes of context every host takes whole: past it Claude Code (10,000 characters), Codex
 *  (2,500 tokens of 4 bytes) and Copilot (10 KB) keep only a preview. */
export const MAX_CONTEXT_BYTES = 9_900;
const CUT_NOTE = "\n…cut here; hunch_context(<file or task>) has the rest.";
/** `text` cut at a line end to what a host takes. */
export function fitContext(text: string, max = MAX_CONTEXT_BYTES): string {
  if (Buffer.byteLength(text) <= max) return text;
  const head = Buffer.from(text).subarray(0, max - Buffer.byteLength(CUT_NOTE)).toString("utf8").replace(/\uFFFD+$/, "");
  const line = head.lastIndexOf("\n");
  return (line > head.length / 2 ? head.slice(0, line) : head) + CUT_NOTE;
}

/** Context in the host's own fields, or null where it would not reach the model (`contextReach`). */
export function contextHookOutput(provider: HookProvider, event: HunchHookEvent, full: string): object | null {
  if (contextReach(provider, event) !== "now") return null;
  const text = fitContext(full);
  if (provider === "antigravity") return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
  if (provider === "cursor") return { additional_context: text };
  const nested = { hookSpecificOutput: { hookEventName: event, additionalContext: text } };
  // Copilot reads the top level; VS Code's older Local harness reads the nested object.
  return provider === "vscode" ? { additionalContext: text, ...nested } : nested;
}

/** Strict-deny response in each native dialect. Windsurf uses documented exit
 * code 2; the caller writes this error to stderr and preserves exit success for
 * every accidental/malformed invocation. */
export function denyHookOutput(provider: HookProvider, reason: string): { output: object | null; exitCode?: number; stderr?: string } {
  if (provider === "windsurf") return { output: null, exitCode: 2, stderr: reason };
  if (provider === "antigravity") return { output: { decision: "deny", reason } };
  if (provider === "cursor") return { output: { permission: "deny", user_message: reason, agent_message: reason } };
  if (provider === "devin") return { output: { decision: "block", reason } };
  const deny = { permissionDecision: "deny", permissionDecisionReason: reason };
  return { output: { ...(provider === "vscode" ? deny : {}), hookSpecificOutput: { hookEventName: "PreToolUse", ...deny } } };
}

/** A post-tool reply that must interrupt the agent: the tool already ran, so it asks
 *  the agent to undo what it did. Claude Code feeds a PostToolUse `decision: "block"`
 *  reason back to the model, with any other grounding as context (the reason is not
 *  repeated there); a host with no post-tool block gets both as context, which
 *  informs without stopping. */
export function postToolBlockOutput(provider: HookProvider, event: "PostToolUse" | "PostToolUseFailure", reason: string, context = ""): object | null {
  if (provider === "claude") {
    // A failed tool's PostToolUseFailure carries no block reason to the model: the reason goes in context too.
    const text = event === "PostToolUseFailure" ? [reason, context].filter(Boolean).join("\n\n") : context;
    return text ? { decision: "block", reason, hookSpecificOutput: { hookEventName: event, additionalContext: text } } : { decision: "block", reason };
  }
  return contextHookOutput(provider, event, [reason, context].filter(Boolean).join("\n\n"));
}

/** Whether the reason of a post-tool block reaches the agent, at once or with the next hook. */
export function deliversPostToolBlock(provider: HookProvider): boolean {
  return contextReach(provider, "PostToolUse") !== "never";
}

/** Stop-gate output in each native dialect. */
export function stopHookOutput(provider: HookProvider, reason: string): object {
  // `continue: false` would end the session in VS Code instead of holding the turn open.
  if (provider === "vscode") return { decision: "block", reason, hookSpecificOutput: { hookEventName: "Stop", decision: "block", reason } };
  if (provider === "cursor") return { followup_message: reason };
  if (provider === "antigravity") return { decision: "continue", reason };
  return { decision: "block", reason };
}
