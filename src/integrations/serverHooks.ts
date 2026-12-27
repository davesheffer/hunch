/** Claude Code can let a tool server that already runs answer a hook, which saves starting a process
 *  for each one. The hooks that mostly have nothing to say go that way; the check before an edit and
 *  the hooks at a session's and a turn's ends keep their command, so that a rule on edits holds with
 *  no server at all. A question's answer keeps it too: it can be the user's signature, which a tool
 *  call must never carry.
 *
 *  Where the server isn't there (nobody approved it, or it doesn't start) Claude Code skips such a
 *  hook without a word. The Stop hook notices, and this machine gets the commands back through
 *  `.claude/settings.local.json`, until the server is heard again. */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { sessionNote, sessionSince } from "../core/hookcache.js";
import { writeFileAtomic } from "../core/io.js";
import { keepBom, withoutBom } from "../core/jsonc.js";
import { resolveSpawnCommand } from "../core/spawnCommand.js";
import { isNewerVersion } from "../core/updatecheck.js";
import { HUNCH_VERSION } from "../core/version.js";
import { ensureCloneExclude } from "./gitignore.js";
import { gitIgnored } from "./health.js";
import { HOOK_TOOL, isHunchHookCommand, isServerHook } from "./hookmatch.js";

/** An older one reads nothing of a settings file that holds such a hook: no hooks, no permissions. */
const READS_SERVER_HOOKS = "2.1.118";
/** From here on a lost server is retried and never blocks a tool. */
const SAFE_SERVER_HOOKS = "2.1.354";
/** The first Hunch whose server has the tool. */
const HAS_HOOK_TOOL = "2.4.0";

/** The hooks the server answers, with their matchers. */
export const SERVER_HOOKS = {
  PreToolUse: "Bash|PowerShell",
  PostToolUse: "Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|Skill|mcp__hunch__hunch_why|mcp__hunch__hunch_check_constraints",
  PostToolUseFailure: "Bash|PowerShell",
} as const;
/** What stays a command beside them, for the same events. */
export const COMMAND_BESIDE = { PreToolUse: "Edit|Write|MultiEdit|NotebookEdit|AskUserQuestion", PostToolUse: "AskUserQuestion" } as const;

/** What the host fills in from the event; a field the event doesn't have arrives empty. */
const FIELDS = ["hook_event_name", "session_id", "cwd", "transcript_path", "permission_mode", "tool_name", "tool_input", "tool_response", "tool_use_id", "prompt_id", "agent_id", "agent_type", "error", "is_interrupt"];
export const serverHook = (): Record<string, unknown> => ({
  type: "mcp_tool", server: "hunch", tool: HOOK_TOOL, onFailure: "continue",
  input: Object.fromEntries(FIELDS.map((f) => [f, `\${${f}}`])),
});

type Entry = { matcher?: unknown; hooks?: unknown };
type Settings = { hooks?: Record<string, Entry[]>; [k: string]: unknown };
const SETTINGS = [".claude", "settings.json"], LOCAL = [".claude", "settings.local.json"];

/** Null when there is no such file or it can't be read as settings. */
function settingsAt(root: string, parts: string[]): Settings | null {
  try {
    const v = JSON.parse(withoutBom(readFileSync(join(root, ...parts), "utf8"))) as Settings | null;
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}
const entriesOf = (s: Settings | null, event: string): Entry[] => { const e = s?.hooks?.[event]; return Array.isArray(e) ? e : []; };
const hooksOf = (entry: Entry): Array<{ command?: unknown }> => (Array.isArray(entry?.hooks) ? entry.hooks : []);
const ownCommand = (h: { command?: unknown } | null): h is { command: string } => typeof h?.command === "string" && isHunchHookCommand(h.command, false);

/** Whether the project's settings let the server answer. */
export function usesServerHooks(root: string): boolean {
  const s = settingsAt(root, SETTINGS);
  return Object.keys(SERVER_HOOKS).some((event) => entriesOf(s, event).some((e) => hooksOf(e).some(isServerHook)));
}

/** This machine's Claude Code, or null when none answers. HUNCH_CLAUDE_CODE_VERSION says it instead (tests). */
export function claudeCodeVersion(): string | null {
  let said = process.env.HUNCH_CLAUDE_CODE_VERSION;
  if (said === undefined) {
    try {
      const run = resolveSpawnCommand(["claude", "--version"]);
      // Not from the project's folder, where Windows would look for the program first.
      const r = spawnSync(run.file, run.args, { cwd: homedir(), encoding: "utf8", timeout: 10_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"], windowsVerbatimArguments: run.windowsVerbatimArguments });
      said = r.status === 0 ? r.stdout : "";
    } catch { said = ""; }
  }
  return /^\s*(\d+\.\d+\.\d+)/.exec(said)?.[1] ?? null;
}

/** Whether everybody who gets these settings gets the server with them, in a version that has the tool. */
function bringsServer(root: string): boolean {
  const servers = settingsAt(root, [".mcp.json"])?.mcpServers as Record<string, { args?: unknown; disabled?: unknown } | undefined> | undefined;
  const own = servers?.hunch;
  if (!own || own.disabled === true || !Array.isArray(own.args) || own.args.at(-1) !== "mcp") return false;
  const pin = /@davesheffer\/hunch@([0-9A-Za-z.+-]+)/.exec(own.args.join(" "))?.[1];
  if (pin && pin !== HUNCH_VERSION && isNewerVersion(HAS_HOOK_TOOL, pin)) return false;
  const off = settingsAt(root, SETTINGS)?.disabledMcpjsonServers;
  if (Array.isArray(off) && off.includes("hunch")) return false;
  const ignored = gitIgnored(root, [".mcp.json", ".claude/settings.json"]);
  return !ignored.includes(".mcp.json") || ignored.includes(".claude/settings.json");
}

/** Whether to write the server's hooks. Where no Claude Code answers (a build machine) the project keeps what it has,
 *  and so it does with one that reads them: colleagues with different versions must not undo each other's settings. */
export function wantsServerHooks(root: string): boolean {
  if (!bringsServer(root)) return false;
  const version = claudeCodeVersion();
  const used = usesServerHooks(root);
  return version ? !isNewerVersion(used ? READS_SERVER_HOOKS : SAFE_SERVER_HOOKS, version) : used;
}

/** For the server to say at the start: this client reads none of the project's settings. */
export function tooOldForSettings(root: string, client: { name?: string; version?: string } | undefined): string {
  if (client?.name !== "claude-code" || !client.version || !isNewerVersion(READS_SERVER_HOOKS, client.version) || !usesServerHooks(root)) return "";
  return `\nThis Claude Code (${client.version}) is too old for this project's .claude/settings.json and reads nothing in it, neither hooks nor permissions: tell the user now to update it with \`claude update\`.`;
}

// ---- without the server --------------------------------------------------------

const HEARD = "via-server";
/** The host reached the server in this session. */
export const noteServerHeard = (session: string): void => { if (!heard.has(session) && sessionNote(session, HEARD, "1")) heard.add(session); };
const heard = new Set<string>();

/** The command the project's other hooks run, to run for these too. */
function projectCommand(root: string): string | null {
  const s = settingsAt(root, SETTINGS);
  return ["SessionStart", "Stop"].flatMap((event) => entriesOf(s, event).flatMap(hooksOf)).find(ownCommand)?.command ?? null;
}
const isStandIn = (event: string, e: Entry): boolean => { const own = hooksOf(e); return e?.matcher === SERVER_HOOKS[event as keyof typeof SERVER_HOOKS] && own.length === 1 && ownCommand(own[0]!); };

/** Whether this machine runs commands in the server's place. */
export function hasStandIn(root: string): boolean {
  const s = settingsAt(root, LOCAL);
  return Object.keys(SERVER_HOOKS).some((event) => entriesOf(s, event).some((e) => isStandIn(event, e)));
}

function writeLocal(root: string, change: (s: Settings) => void): boolean {
  const file = join(root, ...LOCAL);
  try {
    for (const path of [dirname(file), file]) if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
    const before = existsSync(file) ? readFileSync(file, "utf8") : "";
    const s = before.trim() ? settingsAt(root, LOCAL) : {};
    if (!s || (s.hooks !== undefined && (!s.hooks || typeof s.hooks !== "object" || Array.isArray(s.hooks))) || Object.values(s.hooks ?? {}).some((v) => !Array.isArray(v))) return false;
    change(s);
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, keepBom(before, `${JSON.stringify(s, null, 2)}\n`));
    return true;
  } catch { return false; }
}

/** Commands in the server's place, on this machine only. False when that file is the team's or can't be edited. */
export function addStandIn(root: string): boolean {
  const command = projectCommand(root), rel = LOCAL.join("/");
  if (!command) return false;
  if (existsSync(join(root, ".git")) && !gitIgnored(root, [rel]).length) {
    ensureCloneExclude(root, [rel]);
    if (!gitIgnored(root, [rel]).length) return false;
  }
  return writeLocal(root, (s) => {
    s.hooks ??= {};
    for (const [event, matcher] of Object.entries(SERVER_HOOKS)) s.hooks[event] = [...entriesOf(s, event).filter((e) => !isStandIn(event, e)), { matcher, hooks: [{ type: "command", command }] }];
  });
}
export function dropStandIn(root: string): void {
  if (!hasStandIn(root)) return;
  writeLocal(root, (s) => {
    for (const event of Object.keys(SERVER_HOOKS)) {
      const kept = entriesOf(s, event).filter((e) => !isStandIn(event, e));
      if (kept.length) s.hooks![event] = kept; else delete s.hooks![event];
    }
    if (!Object.keys(s.hooks!).length) delete s.hooks;
  });
}

/** Settings that came back as commands (a teammate's change) need no stand-in. */
export function dropNeedlessStandIn(root: string): void {
  if (hasStandIn(root) && !usesServerHooks(root) && projectCommand(root)) dropStandIn(root);
}

/** A server started through npx can need a while; until then a missed hook says nothing about it. */
const STARTING_MS = 10_000;
/** The tools that ran in this session although the server heard of none, or null when all is well.
 *  `gone`: the server had time enough to start. */
export function unheardTools(root: string, session: string | undefined, transcript: string | undefined): { shell: boolean; gone: boolean } | null {
  if (!session || !transcript || process.env.HUNCH_BY_PLUGIN || process.env.HUNCH_HOOK_DEDUP === "0") return null;
  if (sessionNote(session, HEARD) || !usesServerHooks(root) || hasStandIn(root)) return null;
  const since = sessionSince(session), found = { shell: false, gone: false };
  let ran = false;
  try {
    for (const line of readFileSync(transcript, "utf8").split("\n")) {
      if (!line.includes('"tool_use"') || !/"name":"(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)"/.test(line)) continue;
      const row = JSON.parse(line) as { type?: string; timestamp?: string; isSidechain?: boolean; message?: { content?: Array<{ type?: string; name?: string }> } };
      const at = Date.parse(row.timestamp ?? "");
      if (row.type !== "assistant" || !since || !(at >= since) || !Array.isArray(row.message?.content)) continue;
      const names = row.message.content.filter((c) => c?.type === "tool_use").map((c) => c.name ?? "");
      if (!names.some((n) => /^(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)$/.test(n))) continue;
      ran = true;
      found.shell ||= names.some((n) => n === "Bash" || n === "PowerShell");
      found.gone ||= at - since > STARTING_MS;
    }
  } catch { return null; }
  return ran ? found : null;
}
