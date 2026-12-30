/**
 * Multi-assistant compatibility (DESIGN §7, extended). The Hunch MCP server is
 * client-agnostic — any MCP-capable assistant can call the `hunch_*` tools. The
 * only per-tool difference is HOW each one is told to launch the server and where
 * its ambient grounding lives. This module scaffolds those surfaces for the major
 * assistants so the same `.hunch/` graph powers all of them:
 *
 *   Assistant   | MCP config              | root key       | grounding file
 *   ------------|-------------------------|----------------|---------------------------------
 *   Claude Code | .mcp.json               | mcpServers     | CLAUDE.md            (scaffold.ts)
 *   Cursor      | .cursor/mcp.json        | mcpServers     | .cursor/rules/hunch.mdc
 *   VS Code     | .vscode/mcp.json        | servers (+type)| .github/copilot-instructions.md
 *   Codex CLI   | .codex/config.toml      | [mcp_servers.*]| AGENTS.md
 *   Windsurf    | .windsurf/mcp_config.json| mcpServers    | .windsurf/rules/hunch.md
 *   (any other) | —                       | —              | AGENTS.md (cross-tool standard)
 *
 * Every writer MERGES into existing files (preserving other servers / user prose)
 * and is idempotent, so re-running `hunch init` is safe.
 */
import { bringRuleFiles } from "./historyNews.js";
import { readFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { writeFileAtomic, sameBytesRewriteIsNoop } from "../core/io.js";
import { homedir } from "node:os";
import { join, dirname, delimiter, relative, resolve } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import type { Invocation } from "./scaffold.js";
import type { HookProvider } from "../core/agenthook.js";
import { isHunchHookCommand } from "./hookmatch.js";
import { GIT_ASK_TIMEOUT_MS } from "./gitignore.js";
import { claudeImportsAgents, docFile, renderHunchSection, stripManagedSection, upsertSection, updateClaudeMd, preserveNewerTemplate, planSection, planClaudeMd, withGroundingRenderMemo, writeGroundingFile, HUNCH_START, renderedRules, type GroundingCarry, type SectionWriteOptions } from "./claudemd.js";
import { execFileSync } from "node:child_process";
import { normalizeEol } from "../core/eol.js";
import { parseGroundingCounts, stripCountsMatch, ACCRUING_COUNT_KINDS } from "../core/groundingLag.js";
import { lineEolAt, withEol } from "../core/eol.js";
import { gitCleanPaths, headFileContent, foreignRepoEnv } from "../extractors/git.js";
import { holdsEveryWrite, readAutoCommitPolicy } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { committedRecords } from "../store/committedRecords.js";
import { keepBom, parseJsonc } from "../core/jsonc.js";
import { parse as parseToml } from "smol-toml";
import { publishedMcpInvocation } from "../cli/invocation.js";

/** JSONC comments are user prose. A parsed object cannot retain their position,
 * so refuse a write rather than reserialize the file without them. */
function hasJsoncComments(raw: string): boolean {
  let inString = false;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === "/" && (raw[i + 1] === "/" || raw[i + 1] === "*")) {
      return true;
    }
  }
  return false;
}

/** Read a JSON/JSONC object. Returns {} only for an ABSENT or empty file. A
 *  non-empty file we cannot parse THROWS — overwriting it would silently wipe the
 *  user's other MCP servers. */
export function readJsonObj(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const raw = readFileSync(file, "utf8");
  if (!raw.trim()) return {};
  let value: Record<string, unknown>;
  try {
    const v = parseJsonc(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) value = v as Record<string, unknown>;
    else throw new Error("not a JSON object");
  } catch (e) {
    throw new Error(`refusing to overwrite ${file}: could not parse it (${(e as Error).message}). Fix or remove it, then re-run.`);
  }
  if (hasJsoncComments(raw)) {
    throw new Error(`refusing to edit ${file}: JSONC comments cannot be preserved by this writer. Edit the Hunch entry manually or remove the comments, then re-run.`);
  }
  return value;
}

/** Render a string as a TOML value: a literal '…' when safe (no escaping needed —
 *  ideal for Windows backslash paths), else a basic "…" with escapes. */
function tomlStr(s: string): string {
  // TOML literal '…' needs no escaping (ideal for Windows backslash paths) but
  // can't contain a quote or newline; otherwise a basic "…" with escapes.
  if (!/['\r\n]/.test(s)) return `'${s}'`;
  const esc = s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${esc}"`;
}
function writeJson(file: string, obj: unknown): string {
  mkdirSync(dirname(file), { recursive: true });
  // Atomic: these files hold the USER'S merged servers/hooks — a torn write would
  // leave them unparseable, which every writer here then refuses to touch (#43).
  writeFileAtomic(file, keepBom(existsSync(file) ? readFileSync(file, "utf8") : "", JSON.stringify(obj, null, 2) + "\n"));
  return file;
}

/** A present managed container must have the object shape its host expects.
 * Arrays and primitives are valid JSON/TOML values, but assigning properties to
 * them either throws or silently disappears during JSON serialization. Refuse
 * those shapes instead of claiming an install succeeded. */
function objectField(json: Record<string, unknown>, key: string, file: string): Record<string, unknown> {
  const value = json[key];
  if (value === undefined) return {};
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new Error(`refusing to edit ${file}: ${key} must be a JSON object when present; fix it, then re-run.`);
}

/** Quote one argv token only when it needs quoting. These commands are run by
 * whatever shell the host assistant uses, which on Windows is PowerShell — and
 * PowerShell parses a QUOTED first token as a string expression, not a command,
 * so the old quote-everything form died before the hook ever ran:
 *
 *   "npx" "-y" "--package=…" "hunch" "hook" "--provider" "vscode"
 *   → Unexpected token '"-y"' in expression or statement.
 *
 * A token of safe characters is a command/word in PowerShell, cmd AND POSIX sh,
 * so quote-only-when-needed is the one shape all three accept. Backslash is not
 * safe bare (sh eats it as an escape), so Windows paths still get quoted — those
 * appear only in per-machine source-checkout installs, never in the published
 * npx invocation that `hunch init` writes into tracked config. */
function shellToken(part: string): string {
  return /^[A-Za-z0-9_@:=+.,/-]+$/.test(part) ? part : JSON.stringify(part);
}

/** Provider hook commands live in tracked config files, so use the structured
 * invocation (the same portable npx package reference as MCP) rather than a
 * machine-local CLI path. */
function hookCommand(inv: Invocation, provider: HookProvider): string {
  return [inv.command, ...inv.args, "hook", "--provider", provider].map(shellToken).join(" ");
}

export function isHunchProviderHook(entry: unknown): boolean {
  const e = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
  // Codex (like Claude Code) nests commands under a matcher entry: an entry
  // whose every nested hook is ours is ours; a mixed entry stays foreign.
  if (e && Array.isArray(e.hooks) && e.hooks.length && typeof e.command !== "string") return e.hooks.every(isHunchProviderHook);
  return isHunchHookCommand(typeof e?.command === "string" ? e.command : "", true);
}

/** Merge our command entries into a standard `{ hooks: { Event: [] } }` file.
 * We replace only old Hunch commands and leave every foreign hook in place. */
function writeHookConfig(file: string, entries: Record<string, Array<Record<string, unknown>>>, wholeFile = false): string {
  const json = readJsonObj(file);
  const hooks = wholeFile ? json : objectField(json, "hooks", file);
  for (const [event, next] of Object.entries(entries)) {
    const existing = hooks[event];
    if (existing !== undefined && !Array.isArray(existing)) {
      throw new Error(`refusing to edit ${file}: hooks.${event} must be an array when present; fix it, then re-run.`);
    }
    const old = (existing ?? []) as unknown[];
    hooks[event] = [...old.filter((entry) => !isHunchProviderHook(entry)), ...next];
  }
  if (!wholeFile) json.hooks = hooks;
  return writeJson(file, json);
}

/** Cursor: .cursor/mcp.json — same `mcpServers` shape as Claude Desktop/Code. */
export function writeCursorMcp(root: string, inv: Invocation): string {
  const file = join(root, ".cursor", "mcp.json");
  const json = readJsonObj(file) as { mcpServers?: Record<string, unknown> };
  json.mcpServers = objectField(json, "mcpServers", file);
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  return writeJson(file, json);
}

/** VS Code (Copilot agent mode): .vscode/mcp.json — root key is `servers`, and
 *  each stdio entry carries an explicit `type: "stdio"` (VS Code's schema). */
export function writeVscodeMcp(root: string, inv: Invocation): string {
  const file = join(root, ".vscode", "mcp.json");
  const json = readJsonObj(file) as { servers?: Record<string, unknown> };
  json.servers = objectField(json, "servers", file);
  json.servers.hunch = { type: "stdio", command: inv.command, args: [...inv.args, "mcp"] };
  return writeJson(file, json);
}

/** Google Antigravity's global MCP config moved between releases. Resolve
 * adaptively: an existing config wins, else an existing parent dir, else null
 * (Antigravity not installed — we never create a global config for an absent
 * tool). The current project-local config is handled separately below. `home`
 * is injectable for tests so we never touch the real ~/.gemini. */
export function antigravityMcpFile(home = homedir()): string | null {
  const candidates = [
    join(home, ".gemini", "config", "mcp_config.json"),
    join(home, ".gemini", "antigravity", "mcp_config.json"), // legacy
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  for (const c of candidates) if (existsSync(dirname(c))) return c;
  return null;
}

/** Antigravity: merge the hunch stdio server into the global mcp_config.json — same
 *  `mcpServers` { command, args } shape as Cursor/Claude (stdio; `serverUrl` is only for
 *  HTTP servers). Returns null when Antigravity isn't detected. Grounding needs nothing
 *  extra: Antigravity reads the project-root AGENTS.md Hunch already writes. */
export function writeAntigravityMcp(inv: Invocation, home = homedir()): string | null {
  const file = antigravityMcpFile(home);
  if (!file) return null;
  const json = readJsonObj(file) as { mcpServers?: Record<string, unknown> };
  json.mcpServers = objectField(json, "mcpServers", file);
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  return writeJson(file, json);
}

/** Current Antigravity IDE/CLI project config. Unlike a global config this is
 * committed with the repository, so every clone gets the same private/local
 * Hunch server without touching a user's home directory. */
export function writeAntigravityWorkspaceMcp(root: string, inv: Invocation): string {
  const file = join(root, ".agents", "mcp_config.json");
  const json = readJsonObj(file) as { mcpServers?: Record<string, unknown> };
  json.mcpServers = objectField(json, "mcpServers", file);
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  return writeJson(file, json);
}

export const TOML_START = "# >>> hunch mcp (managed) >>>";
export const TOML_END = "# <<< hunch mcp <<<";

/** Codex CLI: .codex/config.toml — `[mcp_servers.hunch]` stdio entry. We own only
 *  a marker-delimited block; any other TOML the user has is preserved. Paths use
 *  TOML single-quote LITERAL strings so Windows backslashes need no escaping. */
export function writeCodexConfig(root: string, inv: Invocation): string {
  const file = join(root, ".codex", "config.toml");
  const argsToml = [...inv.args, "mcp"].map(tomlStr).join(", ");
  const block = [
    TOML_START,
    "[mcp_servers.hunch]",
    `command = ${tomlStr(inv.command)}`,
    `args = [${argsToml}]`,
    "# A cold npx install can exceed Codex's 10 s default; a slow start must not drop Hunch from the tool catalog.",
    "startup_timeout_sec = 60",
    TOML_END,
  ].join("\n");

  // Strip any prior managed block first, so `base` is the user's own TOML.
  const content = existsSync(file) ? readFileSync(file, "utf8") : "";
  const i = content.indexOf(TOML_START);
  const j = content.indexOf(TOML_END);
  let base: string;
  if (i >= 0 && j > i) base = content.slice(0, i) + content.slice(j + TOML_END.length);
  else if (i >= 0 || j >= 0) base = content.split("\n").filter((l) => !l.includes(TOML_START) && !l.includes(TOML_END)).join("\n");
  else base = content;

  // A user-authored [mcp_servers.hunch] outside our block would make TWO tables of
  // the same name → TOML duplicate-table error. Refuse rather than corrupt it.
  if (/^\s*\[mcp_servers\.hunch\]/m.test(base)) {
    throw new Error(`refusing to edit ${file}: it already defines [mcp_servers.hunch] outside Hunch's managed block. Remove it, then re-run.`);
  }

  // Validate the complete original document before stripping any managed block.
  // Even Hunch-owned malformed content must be preserved until the user reviews
  // it; otherwise a repair can silently erase an unparseable configuration.
  if (content.trim()) {
    try { parseToml(content); }
    catch (e) { throw new Error(`refusing to overwrite ${file}: could not parse TOML (${(e as Error).message}). Fix it, then re-run.`); }
  }

  base = base.trimEnd();
  // Keep the file's own line endings (LF for a new file) so a CRLF config is not left mixed.
  const eol = lineEolAt(content);
  const tomlBlock = withEol(block, eol);
  const next = base ? `${base}${eol}${eol}${tomlBlock}${eol}` : `${tomlBlock}${eol}`;
  // A syntactically valid parent value can still make the appended table
  // illegal (`mcp_servers = 42` followed by `[mcp_servers.hunch]`). Validate
  // the exact candidate before touching the user's file.
  try { parseToml(next); }
  catch (e) { throw new Error(`refusing to overwrite ${file}: resulting TOML is invalid (${(e as Error).message}). Fix it, then re-run.`); }
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, next);
  return file;
}

function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

/** AGENTS.md — the cross-tool ambient-instruction standard (Codex and a growing
 *  set of assistants read it). Marker-delimited so user prose is preserved. */
export function writeAgentsMd(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  return upsertSection(docFile(root, "AGENTS.md"), renderHunchSection(store, root, readIfExists(join(root, "AGENTS.md")), opts?.carry), "# AGENTS.md", opts);
}

function planAgentsMd(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  return planSection(join(root, "AGENTS.md"), renderHunchSection(store, root, readIfExists(join(root, "AGENTS.md")), opts?.carry), "# AGENTS.md", opts);
}

/** GitHub Copilot custom instructions (VS Code / github.com). Same grounding. */
export function writeCopilotInstructions(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  return upsertSection(docFile(root, join(".github", "copilot-instructions.md")), renderHunchSection(store, root, readIfExists(join(root, ".github", "copilot-instructions.md")), opts?.carry), "# Copilot instructions", opts);
}

function planCopilotInstructions(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  return planSection(join(root, ".github", "copilot-instructions.md"), renderHunchSection(store, root, readIfExists(join(root, ".github", "copilot-instructions.md")), opts?.carry), "# Copilot instructions", opts);
}

/** `force` re-renders even a block written by a newer Hunch template. */
export interface GroundingWriteOptions extends SectionWriteOptions {
  /** refreshExistingGrounding only: filled with the docs it left alone because their counts
   *  are ahead of an untracked local store (#674). `force` bypasses that guard. */
  skipped?: string[];
  /** refreshExistingGrounding only: collect a doc that cannot be refreshed and go on, instead of throwing. */
  failed?: Array<{ doc: string; error: string }>;
  /** refreshExistingGrounding only: refresh just these docs (repo-relative). */
  only?: ReadonlySet<string>;
  /** refreshExistingGrounding only: write exact record counts even when nothing else changed. */
  exact?: boolean;
  /** refreshExistingGrounding only: the person asked for the docs themselves (index, wiki, integrations).
   *  Without it (or `exact`/`force`), a repository whose memory rides the user's own commits keeps its
   *  docs as they are: the commit that carries the record would leave them behind as changed files.
   *  "text": they asked for order, so a doc that is only behind in its counts is left alone. */
  asked?: boolean | "text";
}

/** The block for a wholly-owned rule file, never downgrading newer prose (unless forced). */
function ownedSection(file: string, store: HunchStore, root: string, opts?: GroundingWriteOptions): string {
  const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
  const section = renderHunchSection(store, root, existing, opts?.carry);
  if (opts?.force) return section;
  return preserveNewerTemplate(existing, section);
}

/** Cursor project rule (.mdc = frontmatter + body). `alwaysApply` keeps the Hunch
 *  grounding in context for every request. Fully managed by Hunch (overwritten). */
export function writeCursorRule(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  const file = join(root, ".cursor", "rules", "hunch.mdc");
  writeGroundingFile(file, cursorRuleBody(root, store, opts));
  return file;
}

/** Windsurf (Cascade): .windsurf/mcp_config.json — same `mcpServers` shape as
 *  Cursor. Repo-local (committed, shared via git) to match Hunch's other configs,
 *  rather than the global ~/.codeium/windsurf path. Merges; refuses to clobber. */
export function writeWindsurfMcp(root: string, inv: Invocation): string {
  const file = join(root, ".windsurf", "mcp_config.json");
  const json = readJsonObj(file) as { mcpServers?: Record<string, unknown> };
  json.mcpServers = objectField(json, "mcpServers", file);
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  return writeJson(file, json);
}

/** Current Windsurf also discovers a user config at ~/.codeium/windsurf. Only
 * touch it when the tool is already installed/configured; Hunch never creates a
 * global configuration for an application the user does not have. */
export function windsurfMcpFile(home = homedir()): string | null {
  const file = join(home, ".codeium", "windsurf", "mcp_config.json");
  return existsSync(file) || existsSync(dirname(file)) ? file : null;
}

export function writeWindsurfGlobalMcp(inv: Invocation, home = homedir()): string | null {
  const file = windsurfMcpFile(home);
  if (!file) return null;
  const json = readJsonObj(file) as { mcpServers?: Record<string, unknown> };
  json.mcpServers = objectField(json, "mcpServers", file);
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  return writeJson(file, json);
}

/** A wholly-owned rule body in the EOL of the existing file's first line (LF for a new file). */
function ownedEol(file: string, body: string): string {
  return existsSync(file) ? withEol(body, lineEolAt(readFileSync(file, "utf8"))) : body;
}

/** Windsurf project rule (.windsurf/rules/hunch.md). `trigger: always_on` keeps the
 *  Hunch grounding in Cascade's context for every request. Fully managed (overwritten). */
function cursorRuleBody(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  const file = join(root, ".cursor", "rules", "hunch.mdc");
  return ownedEol(file, `---\ndescription: Hunch engineering memory — consult the hunch_* MCP tools before editing\nalwaysApply: true\n---\n\n${ownedSection(file, store, root, opts)}\n`);
}

function windsurfRuleBody(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  const file = join(root, ".windsurf", "rules", "hunch.md");
  return ownedEol(file, `---\ntrigger: always_on\ndescription: Hunch engineering memory — consult the hunch_* MCP tools before editing\n---\n\n${ownedSection(file, store, root, opts)}\n`);
}

export function writeWindsurfRule(root: string, store: HunchStore, opts?: GroundingWriteOptions): string {
  const file = join(root, ".windsurf", "rules", "hunch.md");
  writeGroundingFile(file, windsurfRuleBody(root, store, opts));
  return file;
}

/** Cursor's project hooks. Which of them can speak to the model: core/agenthook.ts. */
export function writeCursorHooks(root: string, inv: Invocation): string {
  const file = join(root, ".cursor", "hooks.json");
  const command = hookCommand(inv, "cursor");
  const written = writeHookConfig(file, {
    sessionStart: [{ command }],
    beforeSubmitPrompt: [{ command }],
    preToolUse: [{ command }],
    postToolUse: [{ command }],
    postToolUseFailure: [{ command }],
    preCompact: [{ command }],
    stop: [{ command }],
  });
  const json = readJsonObj(written);
  if (json.version === undefined) {
    json.version = 1;
    writeJson(written, json);
  }
  return written;
}

/** Codex CLI hooks (0.153+): `.codex/hooks.json`, the same event names, stdin
 * payload, and stdout contract as Claude Code, with `turn_id` as the per-prompt
 * identity and `apply_patch` as the edit tool. Project-layer hooks load only for
 * a trusted project and must be trusted once in Codex (`/hooks`), which the
 * scaffold output says. Codex's PreToolUse rejects `continue:false`, so the
 * strict gate answers with `permissionDecision` — the shape Hunch already emits. */
export function writeCodexHooks(root: string, inv: Invocation): string {
  const file = join(root, ".codex", "hooks.json");
  const command = hookCommand(inv, "codex");
  const entry = (matcher?: string) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command }] });
  return writeHookConfig(file, {
    SessionStart: [entry()],
    UserPromptSubmit: [entry()],
    // The shell entries take the baseline a shell write is measured from.
    PreToolUse: [entry("apply_patch|Bash|PowerShell|shell|local_shell")],
    // Codex's native command tool arrives as `Bash` (or `PowerShell` on
    // Windows), while older hosts may expose shell/local_shell names.
    PostToolUse: [entry("apply_patch|Bash|PowerShell|shell|local_shell|mcp__hunch__hunch_why")],
    Stop: [entry()],
    PreCompact: [entry()],
    SubagentStart: [entry()],
  });
}

/** Copilot's project hooks, read by VS Code, the Copilot app and its CLI. Copilot refuses the tool
 * call when a pre-tool hook fails, so there a failing Hunch counts as "nothing to say". */
export function writeVscodeHooks(root: string, inv: Invocation): string {
  const file = join(root, ".github", "hooks", "hunch.json");
  const command = hookCommand(inv, "vscode");
  return writeHookConfig(file, {
    SessionStart: [{ type: "command", command }],
    UserPromptSubmit: [{ type: "command", command }],
    PreToolUse: [{ type: "command", command, bash: `${command} || exit 0`, powershell: `${command}; exit 0` }],
    PostToolUse: [{ type: "command", command }],
    PostToolUseFailure: [{ type: "command", command }],
    SubagentStart: [{ type: "command", command }],
    PreCompact: [{ type: "command", command }],
    Stop: [{ type: "command", command }],
  });
}

/** Bring the hooks file of an assistant that is set up here to what this version listens to: the new
 *  event, or the new tool names. Events somebody removed stay removed. */
export function renewProviderHooks(root: string, assistant: "cursor" | "vscode" | "antigravity", inv: Invocation): void {
  if (assistant === "antigravity") writeAntigravityHooks(root, inv);
  else if (assistant === "cursor") writeHookConfig(join(root, ".cursor", "hooks.json"), { preCompact: [{ command: hookCommand(inv, "cursor") }] });
  else writeHookConfig(join(root, ".github", "hooks", "hunch.json"), { PreCompact: [{ type: "command", command: hookCommand(inv, "vscode") }] });
}

const WINDSURF_EVENTS = ["pre_user_prompt", "pre_write_code", "post_write_code", "post_run_command"] as const;

/** The published npx pin (any version), in the current spelling and in the fully
 * quoted one written before v1.21.1 (`"npx" "-y" "--package=…" …`). */
const PUBLISHED_PIN = /^\s*"?npx(?:\.cmd)?"?\s+"?-y"?\s+"?--package=(?:hunch-exact@npm:)?@davesheffer\/hunch/;

/** The events of `file` holding a Hunch hook entry, when it has at least one and
 * every one of them runs the published pin; null otherwise. Throws, like every
 * writer, on a file it cannot parse. */
function publishedPinEvents(file: string, wholeFile = false): Set<string> | null {
  const hooks = wholeFile ? readJsonObj(file) : objectField(readJsonObj(file), "hooks", file);
  const events = new Set<string>();
  let onlyPins = true;
  const collect = (event: string) => (entry: unknown): void => {
    const e = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
    if (Array.isArray(e?.hooks) && typeof e.command !== "string") e.hooks.forEach(collect(event));
    else if (typeof e?.command === "string") {
      if (PUBLISHED_PIN.test(e.command)) events.add(event);
      else onlyPins = false;
    }
  };
  for (const [event, entries] of Object.entries(hooks)) {
    if (Array.isArray(entries)) entries.filter(isHunchProviderHook).forEach(collect(event));
  }
  return onlyPins && events.size > 0 ? events : null;
}

/** Windsurf's documented workspace hooks. It only supports deterministic
 * pre-hook blocking via exit code 2, so Hunch uses rules + MCP for context and
 * reserves the hook for strict edit protection and pipeline observation.
 * Devin Desktop (formerly Windsurf) reads .devin/hooks.json and ignores the
 * legacy .windsurf/hooks.json whenever the former defines any hook, so Hunch
 * merges into both (docs.devin.ai/desktop/cascade/hooks, #494). Both files are
 * parsed before either is written: an unparseable one refuses the whole write. */
export function writeWindsurfHooks(root: string, inv: Invocation): string[] {
  const files = [join(root, ".windsurf", "hooks.json"), join(root, ".devin", "hooks.json")];
  const devin = join(root, DEVIN_V1_HOOKS);
  const current = readJsonObj(devin);
  for (const event of Object.keys(DEVIN_EVENTS)) {
    if (current[event] !== undefined && !Array.isArray(current[event])) {
      throw new Error(`refusing to edit ${devin}: ${event} must be an array when present; fix it, then re-run.`);
    }
  }
  // Same shape checks writeHookConfig applies at write time, so neither file is
  // written when the other would refuse.
  for (const file of files) {
    const hooks = objectField(readJsonObj(file), "hooks", file);
    for (const event of WINDSURF_EVENTS) {
      if (hooks[event] !== undefined && !Array.isArray(hooks[event])) {
        throw new Error(`refusing to edit ${file}: hooks.${event} must be an array when present; fix it, then re-run.`);
      }
    }
  }
  return [...files.map((file) => writeWindsurfHookFile(file, inv)), writeDevinHooks(devin, inv)];
}

/** Devin (docs.devin.ai/cli/extensibility/hooks): the whole file is the event map. The older
 *  .devin/hooks.json above holds Cascade's events, which carry no context. */
export const DEVIN_V1_HOOKS = ".devin/hooks.v1.json";
const DEVIN_EDITS = "edit|write|apply_patch|exec";
const DEVIN_EVENTS: Record<string, string | null> = {
  SessionStart: null, UserPromptSubmit: null, PreToolUse: `^(${DEVIN_EDITS})$`, PostToolUse: `^(${DEVIN_EDITS}|read|mcp__hunch__hunch_why)$`, Stop: null, PreCompact: null,
};
function writeDevinHooks(file: string, inv: Invocation): string {
  const published = hookCommand(publishedMcpInvocation(), "devin");
  let command = hookCommand(inv, "devin");
  if (command !== published) {
    const pinned = publishedPinEvents(file, true);
    if (pinned && Object.keys(DEVIN_EVENTS).every((event) => pinned.has(event))) return file;
    if (pinned) command = published;
  }
  return writeHookConfig(file, Object.fromEntries(Object.entries(DEVIN_EVENTS).map(([event, matcher]) => [event, [{ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command }] }]])), true);
}

function writeWindsurfHookFile(file: string, inv: Invocation): string {
  const published = hookCommand(publishedMcpInvocation(), "windsurf");
  let command = hookCommand(inv, "windsurf");
  // A source-checkout run (tsx / local dist) must never replace a tracked
  // published pin with a machine-local path (#466): a complete pinned file is
  // kept as is, and a partial one is completed with the published pin.
  if (command !== published) {
    const pinned = publishedPinEvents(file);
    if (pinned && WINDSURF_EVENTS.every((event) => pinned.has(event))) return file;
    if (pinned) command = published;
  }
  return writeHookConfig(file, Object.fromEntries(WINDSURF_EVENTS.map((event) => [event, [{ command, show_output: false }]])));
}

/** Seconds. Stop gets Antigravity's documented 30 s default: it closes the task and judges what the
 *  session wrote, each with its own budget, which can pass 15 s on slow git; a killed hook gives no
 *  verdict and loses its Stop bookkeeping. */
function antigravityHandler(command: string, timeout = 15): Record<string, unknown> {
  return { type: "command", command, timeout };
}

/** Matched as sent, so a renamed tool goes unseen: today's names, then those of versions before. */
export const ANTIGRAVITY_WRITES = "write_file|edit_file|run_command|write_to_file|replace_file_content|multi_replace_file_content";

/** Antigravity keeps hook groups at the top level (not under `hooks`). Hunch
 * owns only the `hunch` group and replaces its own old entries idempotently. */
export function writeAntigravityHooks(root: string, inv: Invocation): string {
  const file = join(root, ".agents", "hooks.json");
  const json = readJsonObj(file);
  const group = objectField(json, "hunch", file);
  for (const event of ["SessionStart", "PreInvocation", "PreToolUse", "PostToolUse", "Stop"]) {
    const existing = group[event];
    if (existing !== undefined && !Array.isArray(existing)) {
      throw new Error(`refusing to edit ${file}: hunch.${event} must be an array when present; fix it, then re-run.`);
    }
  }
  const command = hookCommand(inv, "antigravity");
  const keep = (event: string) => Array.isArray(group[event])
    ? group[event].filter((entry) => {
      const e = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
      if (isHunchProviderHook(e)) return false;
      return !Array.isArray(e?.hooks) || !e.hooks.some((hook) => isHunchProviderHook(hook));
    })
    : [];
  group.SessionStart = [...keep("SessionStart"), antigravityHandler(command)];
  group.PreInvocation = [...keep("PreInvocation"), antigravityHandler(command)];
  group.PreToolUse = [
    ...keep("PreToolUse"),
    {
      matcher: ANTIGRAVITY_WRITES,
      hooks: [antigravityHandler(command)],
    },
  ];
  group.PostToolUse = [...keep("PostToolUse"), { matcher: `${ANTIGRAVITY_WRITES}|read_file|view_file`, hooks: [antigravityHandler(command)] }];
  group.Stop = [...keep("Stop"), antigravityHandler(command, 30)];
  json.hunch = group;
  return writeJson(file, json);
}

/** Rewrite the auto-maintained Hunch section in every assistant grounding doc this
 *  repository already has (AGENTS.md when it has none) from the current store, without
 *  touching the MCP/provider config files. `hunch private --migrate` calls this AFTER emptying the public store so the committed public
 *  docs reflect that no engineering memory is published here (renderHunchSection
 *  reads the public store only, so private records never leak into them). */
export function regenerateGrounding(root: string, store: HunchStore): string[] {
  // FORCED: a block from a newer template would otherwise keep its prose — including
  // its Top-invariants list — so a constraint that just moved to the overlay would stay
  // printed in the committed public doc.
  // Only docs that exist: a file for a tool nobody here uses is noise, and the next
  // `hunch init` reads it as proof that the tool is used.
  const targets = groundingTargets(root, store, { force: true });
  const present = targets.filter(([rel]) => existsSync(join(root, rel)));
  return (present.length ? present : targets.filter(([rel]) => rel === "AGENTS.md")).map(([, write]) => write());
}

/** The five grounding docs, repo-relative (POSIX separators, as git prints them). */
export const GROUNDING_DOC_PATHS: readonly string[] = Object.freeze([
  "CLAUDE.md",
  "AGENTS.md",
  ".github/copilot-instructions.md",
  ".cursor/rules/hunch.mdc",
  ".windsurf/rules/hunch.md",
]);

/** Does this doc get its block through another one: as a link to it, or CLAUDE.md by its import? */
function servedByAnother(root: string, rel: string): boolean {
  const file = docFile(root, rel);
  if (file !== join(root, rel)) return GROUNDING_DOC_PATHS.some((doc) => file === join(root, doc));
  return rel === "CLAUDE.md" && claudeImportsAgents(root) && !readFileSync(file, "utf8").includes(HUNCH_START);
}

function groundingTargets(root: string, store: HunchStore, opts?: GroundingWriteOptions): Array<[string, () => string]> {
  const all: Array<[string, () => string]> = [
    ["CLAUDE.md", () => updateClaudeMd(root, store, opts)],
    ["AGENTS.md", () => writeAgentsMd(root, store, opts)],
    [join(".github", "copilot-instructions.md"), () => writeCopilotInstructions(root, store, opts)],
    [join(".cursor", "rules", "hunch.mdc"), () => writeCursorRule(root, store, opts)],
    [join(".windsurf", "rules", "hunch.md"), () => writeWindsurfRule(root, store, opts)],
  ];
  return all.filter(([rel]) => !servedByAnother(root, rel));
}

/** groundingTargets as content plans: what each writer would write, without writing. */
function groundingPlans(root: string, store: HunchStore): Array<[string, () => string]> {
  const all: Array<[string, () => string]> = [
    ["CLAUDE.md", () => planClaudeMd(root, store)],
    ["AGENTS.md", () => planAgentsMd(root, store)],
    [join(".github", "copilot-instructions.md"), () => planCopilotInstructions(root, store)],
    [join(".cursor", "rules", "hunch.mdc"), () => cursorRuleBody(root, store)],
    [join(".windsurf", "rules", "hunch.md"), () => windsurfRuleBody(root, store)],
  ];
  return all.filter(([rel]) => !servedByAnother(root, rel));
}

/** True when `root` is inside a linked git worktree whose `.hunch/` is NOT tracked: its
 *  local graph is a tiny slice, so refreshing tracked grounding docs from it would rewrite
 *  them with wrong counts (#727). Linked is detected by git itself (git dir != common dir),
 *  so a Hunch root in a SUBDIRECTORY of the main checkout (monorepo package), a bare-backed
 *  checkout or a submodule is never misread as linked. Any git failure returns false
 *  (refresh as before). Cached per root for the life of the process. */
const groundingSuppressedCache = new Map<string, boolean>();
export function groundingRefreshSuppressed(root: string): boolean {
  const key = process.platform === "win32" ? resolve(root).toLowerCase() : resolve(root);
  const cached = groundingSuppressedCache.get(key);
  if (cached !== undefined) return cached;
  let suppressed = false;
  try {
    const run = (args: string[]): string => execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_ASK_TIMEOUT_MS,
    });
    const [gitDir, commonDir] = run(["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"])
      .split(/\r?\n/).filter(Boolean);
    const norm = (p: string): string => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
    if (gitDir && commonDir && norm(gitDir) !== norm(commonDir)) {
      suppressed = run(["ls-files", "--", ".hunch"]).trim() === "";
    }
  } catch {
    suppressed = false;
  }
  groundingSuppressedCache.set(key, suppressed);
  return suppressed;
}

const COUNTED_KINDS = [...ACCRUING_COUNT_KINDS, "components"] as const;
type CountedKind = (typeof COUNTED_KINDS)[number];

const RECORD_PREFIX: Record<CountedKind, string> = { decisions: "dec", bugs: "bug", constraints: "con", policies: "pol", components: "cmp" };

/** A record file name of `kind`: an existing plainly named one, else one shaped like a generated id. */
function sampleRecordName(root: string, kind: CountedKind): string {
  let names: string[] = [];
  try { names = readdirSync(join(root, ".hunch", kind)); } catch { /* no such directory yet */ }
  return names.sort().find((name) => /^[A-Za-z0-9._-]+\.json$/.test(name)) ?? `${RECORD_PREFIX[kind]}_0123456789.json`;
}

/** The counted kinds whose records git does not carry from this repository, so every checkout or
 *  clone holds its OWN copies while the grounding docs are committed: all of them when nothing
 *  under `.hunch/` is tracked, else each kind with no tracked record whose files git ignores.
 *  The ignore rule may name record files (`dec_*.json`), so a real one is probed when there is one.
 *  A kind that is merely empty in a tracking repository is tracked: its count may fall to 0. */
function untrackedCountedKinds(root: string): ReadonlySet<CountedKind> {
  const run = (args: string[]): string => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env: foreignRepoEnv(process.env),
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
    timeout: GIT_ASK_TIMEOUT_MS,
  });
  try {
    const tracked = run(["ls-files", "-z", "--", ".hunch"]).split("\0").filter(Boolean);
    if (!tracked.length) return new Set(COUNTED_KINDS);
    const candidates = COUNTED_KINDS.filter((kind) => !tracked.some((path) => path.startsWith(`.hunch/${kind}/`) && path.endsWith(".json")));
    if (!candidates.length) return new Set();
    const probes = new Map(candidates.map((kind) => [kind, `.hunch/${kind}/${sampleRecordName(root, kind)}`]));
    let ignored: string[];
    try {
      ignored = run(["check-ignore", "--", ...probes.values()]).split(/\r?\n/);
    } catch (error) {
      if ((error as { status?: number }).status !== 1) throw error; // 1 = none of them is ignored
      ignored = [];
    }
    return new Set(candidates.filter((kind) => ignored.includes(probes.get(kind)!)));
  } catch {
    return new Set(); // not a git repo, or git failed: refresh as before
  }
}

/** #674: would `next` (the doc as the local store renders it) lower a committed count of records
 *  git does not track here? True = leave the doc: an accruing count is ahead, or the store has no
 *  records at all (a clone never indexed) under a non-empty doc. A lower components count alone
 *  still refreshes (index re-derives it). Unreadable counts: false. */
function lowersUntrackedCounts(root: string, current: string, next: string): boolean {
  const c = parseGroundingCounts(current);
  const g = parseGroundingCounts(next);
  if (!c || !g) return false;
  const empty = COUNTED_KINDS.every((kind) => g.counts[kind] === 0);
  const lowered = (empty ? COUNTED_KINDS : ACCRUING_COUNT_KINDS).filter((kind) => c.counts[kind] > g.counts[kind]);
  if (!lowered.length) return false;
  const untracked = untrackedCountedKinds(root);
  return lowered.some((kind) => untracked.has(kind));
}

function onlyCountsDiffer(current: string, next: string): boolean {
  const c = parseGroundingCounts(current);
  const g = parseGroundingCounts(next);
  return !!c && !!g && normalizeEol(stripCountsMatch(current, c.match)) === normalizeEol(stripCountsMatch(next, g.match));
}

/** The counts say roughly how big the graph is. A capture that only nudges them is not worth
 *  rewriting five tracked docs: that dirtied every checkout and made branches conflict. True when
 *  nothing but the counts differs, none is ahead of the store, and none grew by more than a tenth. */
function onlyCountsNudged(current: string, next: string): boolean {
  const c = parseGroundingCounts(current);
  const g = parseGroundingCounts(next);
  if (!c || !g || !onlyCountsDiffer(current, next)) return false;
  return COUNTED_KINDS.every((kind) => g.counts[kind] >= c.counts[kind] && (g.counts[kind] - c.counts[kind]) * 10 <= c.counts[kind])
    && Math.abs(g.counts.findings - c.counts.findings) * 10 <= Math.max(c.counts.findings, g.counts.decisions);
}

/** Docs left alone by the #674 guard since the last takeGroundingSkipNotice, per root. Every
 *  refresh path records here, so the CLI and the MCP server each report a skip in one place. */
const groundingSkips = new Map<string, { docs: Set<string>; counts: Set<string>; outdated: Set<string>; unreadable: Set<string> }>();

/** `kept`: the whole doc, only its record counts (setup rewrites the rest), or `outdated`: a doc
 *  whose text no longer matches memory, left alone because memory rides the user's own commits. */
function noteGroundingSkip(root: string, store: HunchStore, rel: string, kept: "docs" | "counts" | "outdated" = "docs"): void {
  const key = resolve(root);
  const skip = groundingSkips.get(key) ?? { docs: new Set(), counts: new Set(), outdated: new Set(), unreadable: new Set() };
  groundingSkips.set(key, skip);
  skip[kept].add(rel);
  if (kept === "outdated") return;
  // Policies are not listed: the policy loader refuses a corrupt file by name instead of skipping it.
  for (const kind of ["decisions", "bugs", "constraints", "components"] as const) {
    for (const file of store.json.unreadableRecordFiles(kind)) skip.unreadable.add(`.hunch/${file}`);
  }
}

/** The one-line notice for the docs the #674 guard kept (for `root`, or every root), or null.
 *  Taking it clears it, so each skip is reported once. */
export function takeGroundingSkipNotice(root?: string): string | null {
  const lines: string[] = [];
  for (const key of root === undefined ? [...groundingSkips.keys()] : [resolve(root)]) {
    const skip = groundingSkips.get(key);
    if (!skip) continue;
    groundingSkips.delete(key);
    if (skip.outdated.size) lines.push(`grounding: ${[...skip.outdated].join(", ")} no longer match${skip.outdated.size === 1 ? "es" : ""} the memory; \`hunch sync\` rewrites ${skip.outdated.size === 1 ? "it" : "them"} for you to commit.`);
    if (!skip.docs.size && !skip.counts.size) continue;
    const what = [
      ...(skip.docs.size ? [`${[...skip.docs].join(", ")} unchanged`] : []),
      ...(skip.counts.size ? [`the committed record counts in ${[...skip.counts].join(", ")}`] : []),
    ];
    // `grounding --refresh` refuses to run in such a worktree (#727).
    const where = groundingRefreshSuppressed(key) ? " in the main checkout" : "";
    lines.push(`grounding: kept ${what.join(" and ")}, because the committed counts are higher than what this checkout's .hunch/ holds and git does not track those records here.` +
      (skip.unreadable.size ? ` Not counted because they could not be read: ${[...skip.unreadable].join(", ")}; repair or remove them, then run \`hunch grounding --refresh\`${where}.` : "") +
      (where
        ? " A linked worktree whose .hunch/ is not tracked does not refresh them; run `hunch grounding --refresh` in the main checkout."
        : " To write this checkout's lower counts anyway, run `hunch grounding --refresh --force`."));
  }
  return lines.length ? lines.join("\n") : null;
}

/** The committed values of `text` to keep over `rendered` (the local store's) for the kinds in `keep`:
 *  the higher counts and, when `text` counts more rules, the lines of rules neither home holds here.
 *  For a rule this checkout holds, its record decides (retired, changed, or private). */
function carryFrom(root: string, store: HunchStore, text: string, rendered: string, keep: Iterable<CountedKind>): GroundingCarry | undefined {
  const committed = parseGroundingCounts(text)?.counts;
  const local = parseGroundingCounts(rendered)?.counts;
  if (!committed || !local) return undefined;
  const kinds = new Set(keep);
  const counts = { ...local, findings: committed.findings };
  for (const kind of kinds) counts[kind] = Math.max(committed[kind], local[kind]);
  const held = new Set([...committedRecords(store, root)("constraints"), ...store.recsInHome("constraints", "private")].map((c) => c.id));
  const rules = kinds.has("constraints") && committed.constraints > local.constraints
    ? renderedRules(text).filter((rule) => !held.has(rule.id))
    : [];
  return { counts, rules };
}

/** What a setup writer keeps from the committed docs when the #674 guard applies to doc `rel`. A doc
 *  with no counts of its own takes them from the first doc the guard applies to. Undefined: the
 *  local store decides everything. */
function committedCarry(root: string, rel: string, store: HunchStore): GroundingCarry | undefined {
  const read = (doc: string): string => { const file = join(root, doc); return existsSync(file) ? readFileSync(file, "utf8") : ""; };
  const own = read(rel);
  const sources = parseGroundingCounts(own) ? [own] : groundingPlans(root, store).map(([doc]) => read(doc));
  for (const text of sources) {
    const rendered = renderHunchSection(store, root, text);
    if (lowersUntrackedCounts(root, text, rendered)) return carryFrom(root, store, text, rendered, untrackedCountedKinds(root));
  }
  return undefined;
}

/** Run a setup writer (init, backfill) for doc `rel`: current prose always, but never counts lowered
 *  by an untracked smaller store (#674). `exact`: the store just grew, so counts are the point.
 *  Returns the file written. */
export function writeKeepingCounts(root: string, rel: string, store: HunchStore, write: (opts?: GroundingWriteOptions) => string, exact = false): string {
  // A clone setting itself up must not dirty a committed doc only to move its counts: the next
  // capture or `hunch grounding --refresh` does that.
  const file = join(root, rel);
  const plan = exact ? undefined : groundingPlans(root, store).find(([doc]) => doc === rel)?.[1];
  if (plan && existsSync(file) && onlyCountsDiffer(readFileSync(file, "utf8"), plan()) && gitCleanPaths(root, [rel]).has(rel)) return file;
  const carry = committedCarry(root, rel, store);
  if (!carry) return write();
  noteGroundingSkip(root, store, rel, "counts");
  return write({ carry });
}

/** Self-heal: refresh the Hunch section in each grounding doc that ALREADY exists,
 *  and report which ones actually changed. Unlike regenerateGrounding it NEVER creates
 *  a file (so it can't scaffold grounding into a project that opted out of an
 *  assistant). Run by `hunch index` and non-hook `hunch sync` so a project silently
 *  picks up generator fixes (e.g. corrected MCP tool param names) and fresh record
 *  counts on the next refresh — no manual `hunch init`. */
export function refreshExistingGrounding(root: string, store: HunchStore, opts?: GroundingWriteOptions): string[] {
  if (groundingRefreshSuppressed(root)) return [];
  return withGroundingRenderMemo(store, () => {
  const changed: string[] = [];
  const plans = new Map(groundingPlans(root, store));
  const nextCommit = opts?.asked !== true && !opts?.exact && !opts?.force && holdsEveryWrite(readAutoCommitPolicy(hunchPaths(root).hunch));
  const ridesAlong = nextCommit && !opts?.asked;
  for (const [rel, write] of groundingTargets(root, store, opts)) {
    const file = join(root, rel);
    if (opts?.only && !opts.only.has(rel)) continue;
    if (!existsSync(file)) continue; // refresh-only: never scaffold a doc the project doesn't have
    try {
      const before = readFileSync(file, "utf8");
      if (ridesAlong) {
        const next = plans.get(rel)!();
        if (next !== before && !onlyCountsDiffer(before, next)) noteGroundingSkip(root, store, rel, "outdated");
        continue;
      }
      if (nextCommit && onlyCountsDiffer(before, plans.get(rel)!())) continue;
      if (!opts?.force && lowersUntrackedCounts(root, before, plans.get(rel)!())) {
        noteGroundingSkip(root, store, rel);
        opts?.skipped?.push(rel);
        continue;
      }
      if (opts?.asked === "text" && onlyCountsDiffer(before, plans.get(rel)!())) continue;
      if (!opts?.force && !opts?.exact && onlyCountsNudged(before, plans.get(rel)!())) continue;
      write();
      if (readFileSync(file, "utf8") !== before) changed.push(rel);
    } catch (error) {
      if (!opts?.failed) throw error;
      opts.failed.push({ doc: rel, error: (error as Error).message });
    }
  }
  // Local, self-ignored copies: never in the returned list, which callers may commit.
  if (!opts?.only) {
    try { bringRuleFiles(root, store); }
    catch { /* the edit hook still shows the rules */ }
  }
  return changed;
  });
}

/** Wholly-Hunch-owned grounding docs (namespaced rule files the generators emit
 *  in full). Any dirt in these is generated dirt by contract — there is no user
 *  prose to protect, so a stale copy is always safe to regenerate and stage. */
const WHOLLY_OWNED_GROUNDING = new Set([
  join(".cursor", "rules", "hunch.mdc"),
  join(".windsurf", "rules", "hunch.md"),
]);

/** Is a DIRTY grounding doc's divergence from HEAD confined to generated content?
 *  Marker-managed docs (CLAUDE.md, AGENTS.md, copilot-instructions): compare
 *  worktree vs HEAD with the managed section stripped from both — equal outside
 *  the block means regenerating cannot lose user prose. Wholly-owned rule files
 *  need no comparison. Untracked files return false: a doc the user hasn't
 *  committed is theirs to stage. */
function generatedDirtOnly(root: string, rel: string, current: string): boolean {
  if (WHOLLY_OWNED_GROUNDING.has(rel)) return headFileContent(root, rel) !== null;
  const head = headFileContent(root, rel);
  if (head === null) return false;
  return stripManagedSection(head) === stripManagedSection(current);
}

/** Capture-commit refresh: rewrite grounding docs that are git-clean OR whose only
 *  divergence from HEAD is generated content, and return the absolute paths to fold
 *  into the memory commit (commitAndPushHunch alsoStage). This keeps committed record
 *  counts permanently true — every capture used to bump the count and re-stale the
 *  committed docs, failing the release gate's clean-tree check on the next CI index
 *  (the refresh-counts treadmill). The generated-dirt branch closes the second half
 *  (fnd_b269d5c422): once a doc went stale-dirty, the clean-only rule skipped it on
 *  every later flush FOREVER, and each release needed a manual chore commit. A doc
 *  whose USER PROSE differs from HEAD is still left completely untouched. */
export function refreshCommittableGrounding(root: string, store: HunchStore): string[] {
  if (groundingRefreshSuppressed(root)) return [];
  // Every doc renders the same section (per variant): render it once for the pass.
  return withGroundingRenderMemo(store, () => {
    const changed: string[] = [];
    const present = groundingPlans(root, store).filter(([rel]) => existsSync(join(root, rel)))
      .map(([rel, plan]) => [relative(root, docFile(root, rel)), plan] as const);
    // One status for every doc: a spawn each was the bulk of this refresh on every flush.
    const cleanRels = gitCleanPaths(root, present.map(([rel]) => rel));
    for (const [rel, plan] of present) {
      const file = join(root, rel);
      if (!existsSync(file)) continue;
      const raw = readFileSync(file);
      const before = raw.toString("utf8");
      const clean = cleanRels.has(rel);
      if (!clean && !generatedDirtOnly(root, rel, before)) continue;
      const next = plan();
      if (lowersUntrackedCounts(root, before, next)) { noteGroundingSkip(root, store, rel); continue; }
      if (clean && onlyCountsNudged(before, next)) continue;
      const bytes = Buffer.from(next, "utf8");
      // The writer's own write, skipped when it would put back the same bytes.
      if (!bytes.equals(raw) || !sameBytesRewriteIsNoop(file)) {
        mkdirSync(dirname(file), { recursive: true });
        writeFileAtomic(file, next);
      }
      // A doc that was stale-DIRTY must be staged even when the regeneration is a
      // byte no-op — the commit is what re-syncs HEAD with the worktree. (`bytes`
      // decoded is what reading the written doc back returns.)
      if (bytes.toString("utf8") !== before || !clean) changed.push(file);
    }
    return changed;
  });
}

export interface ProviderScaffold {
  assistant: string;
  files: string[];
  /** Set when this assistant was skipped (e.g. an unparseable existing config we
   *  refused to clobber) — surfaced as a warning, not a fatal init failure. */
  error?: string;
}

/** A malformed configuration for one surface (for example an MCP file) must not
 * prevent the same assistant's rule or lifecycle hook from being installed. */
function runProvider(writers: Array<() => string | string[]>): Omit<ProviderScaffold, "assistant"> {
  const files: string[] = [];
  const errors: string[] = [];
  for (const write of writers) {
    try {
      const result = write();
      files.push(...(Array.isArray(result) ? result : [result]));
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { files, ...(errors.length ? { error: errors.join("; ") } : {}) };
}

/** Scaffold MCP config + grounding for all supported assistants. Returns a
 *  per-assistant summary for `hunch init` to print. Each assistant is isolated:
 *  a writer that refuses to clobber a malformed file degrades to a warning rather
 *  than aborting the rest. Claude Code is handled separately by scaffold.ts. */
/** The assistants `scaffoldProviders` can configure, besides the always-written AGENTS.md. */
export const PROVIDER_ASSISTANTS = ["Cursor", "VS Code (Copilot)", "Codex CLI", "Windsurf", "Google Antigravity"] as const;
export type ProviderAssistant = typeof PROVIDER_ASSISTANTS[number];

function onPath(names: string[], env: NodeJS.ProcessEnv): boolean {
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").concat("") : [""];
  return dirs.some((dir) => names.some((name) => exts.some((ext) => existsSync(join(dir, name + ext)))));
}

/** Claude Code, by the same signs. Ask before init writes `.claude/` itself. */
export function hasClaudeCode(root: string, home = homedir(), env: NodeJS.ProcessEnv = process.env): boolean {
  return [join(root, ".claude"), join(root, "CLAUDE.md"), join(home, ".claude")].some((p) => existsSync(p)) || onPath(["claude"], env);
}

/** Assistants with a footprint here: a config already in the repository (a teammate
 *  set it up), a settings folder in the user's home, or a command on PATH. `hunch init`
 *  configures only these, so a repository is not filled with settings for tools nobody
 *  on it uses; when none is found, Claude Code included, it configures every assistant. */
export function detectAssistants(root: string, home = homedir(), env: NodeJS.ProcessEnv = process.env): Set<ProviderAssistant> {
  const has = (...paths: string[]) => paths.some((p) => existsSync(p));
  const found = new Set<ProviderAssistant>();
  if (has(join(root, ".cursor"), join(home, ".cursor")) || onPath(["cursor", "cursor-agent"], env)) found.add("Cursor");
  if (has(join(root, ".vscode"), join(root, ".github", "copilot-instructions.md"), join(home, ".vscode")) || onPath(["code", "code-insiders"], env)) found.add("VS Code (Copilot)");
  if (has(join(root, ".codex"), join(home, ".codex")) || onPath(["codex"], env)) found.add("Codex CLI");
  if (has(join(root, ".windsurf"), join(home, ".codeium", "windsurf"), join(root, ".devin")) || onPath(["windsurf", "devin"], env)) found.add("Windsurf");
  if (has(join(root, ".agents", "mcp_config.json"), join(home, ".gemini")) || onPath(["antigravity"], env)) found.add("Google Antigravity");
  return found;
}

export function scaffoldProviders(root: string, inv: Invocation, store: HunchStore, options: { agentHooks?: boolean; home?: string; only?: ReadonlySet<string> } = {}): ProviderScaffold[] {
  const hooks = options.agentHooks !== false;
  const home = options.home;
  const tasks: Array<[string, () => Omit<ProviderScaffold, "assistant">]> = [
    ["Cursor", () => runProvider([() => writeCursorMcp(root, inv), () => writeKeepingCounts(root, join(".cursor", "rules", "hunch.mdc"), store, (opts) => writeCursorRule(root, store, opts)), ...(hooks ? [() => writeCursorHooks(root, inv)] : [])])],
    ["VS Code (Copilot)", () => runProvider([() => writeVscodeMcp(root, inv), () => writeKeepingCounts(root, join(".github", "copilot-instructions.md"), store, (opts) => writeCopilotInstructions(root, store, opts)), ...(hooks ? [() => writeVscodeHooks(root, inv)] : [])])],
    ["Codex CLI", () => runProvider([() => writeCodexConfig(root, inv), ...(hooks ? [() => writeCodexHooks(root, inv)] : [])])],
    ["Windsurf", () => {
      return runProvider([
        () => writeWindsurfMcp(root, inv),
        () => writeKeepingCounts(root, join(".windsurf", "rules", "hunch.md"), store, (opts) => writeWindsurfRule(root, store, opts)),
        ...(hooks ? [() => writeWindsurfHooks(root, inv)] : []),
        () => { const global = writeWindsurfGlobalMcp(inv, home); return global ?? []; },
      ]);
    }],
    ["Google Antigravity", () => {
      return runProvider([
        () => writeAntigravityWorkspaceMcp(root, inv),
        ...(hooks ? [() => writeAntigravityHooks(root, inv)] : []),
        () => { const global = writeAntigravityMcp(inv, home); return global ?? []; },
      ]);
    }],
    ["Any (AGENTS.md)", () => runProvider([() => writeKeepingCounts(root, "AGENTS.md", store, (opts) => writeAgentsMd(root, store, opts))])],
  ];
  const only = options.only;
  return tasks
    .filter(([assistant]) => !only || only.has(assistant) || assistant === "Any (AGENTS.md)")
    .map(([assistant, run]) => ({ assistant, ...run() }));
}
