/** Which files of a commit changed only in what Hunch itself writes there. Setting Hunch up,
 *  updating it, or moving its memory elsewhere touches the assistants' configs and docs beside
 *  the person's own text in them; such a change is nobody's decision. */
import { blobTexts } from "../extractors/git.js";
import { isHunchHookCommand } from "./hookmatch.js";
import { SLASH_COMMAND_FILES } from "./scaffold.js";

const STORE = /(?:^|\/)\.hunch\//;
/** A folder of assistant or repository settings Hunch writes into. */
const TOOL_DIR = String.raw`(?:^|/)\.(?:claude|codex|cursor|vscode|windsurf|devin|agents|gemini|github)/`;
const NAMED = new RegExp(`${TOOL_DIR}(?:[^/]+/)*[^/]*hunch[^/]*(?:/.*)?$`, "i");
const JSON_CONFIG = new RegExp(String.raw`(?:^|/)\.mcp\.json$|${TOOL_DIR}[^/]+\.json$`);
const MANIFEST = /(?:^|\/)package\.json$/;
const TOML_CONFIG = /(?:^|\/)\.codex\/config\.toml$/;
const GIT_LIST = /(?:^|\/)\.git(?:ignore|attributes)$/;
const DOC = /(?:^|\/)(?:(?:AGENTS|CLAUDE|GEMINI)\.md|\.github\/copilot-instructions\.md)$/;
const COMMAND = new RegExp(String.raw`(?:^|/)\.claude/commands/(?:${SLASH_COMMAND_FILES.map((f) => f.replace(/\./g, "\\.")).join("|")})$`);
const HUNCH_BLOCK = /^[ \t]*# >>> hunch\b[\s\S]*?^[ \t]*# <<< hunch\b[^\n]*\n?/gim;
const HUNCH_REGION = /<!-- HUNCH:START\b[\s\S]*?<!-- HUNCH:END -->/g;

/** Assistant settings, git lists and the docs assistants read: where Hunch is set up. */
export const isSetupPlace = (f: string): boolean => [NAMED, JSON_CONFIG, TOML_CONFIG, GIT_LIST, DOC, COMMAND].some((re) => re.test(f));
/** A file only Hunch puts there, such as its hook launcher or a command. */
export const isHunchFile = (f: string): boolean => NAMED.test(f) || COMMAND.test(f);
const mayHoldOurs = (f: string): boolean => isSetupPlace(f) || MANIFEST.test(f);

/** `value` without Hunch's servers, hooks and permissions, and without what that leaves empty. */
function prune(value: unknown): unknown {
  if (typeof value === "string") return /\bhunch\b|^mcp__hunch/i.test(value) ? undefined : value;
  if (Array.isArray(value)) {
    const kept = value.map(prune).filter((v) => v !== undefined);
    return kept.length || !value.length ? kept : undefined;
  }
  if (!value || typeof value !== "object") return value;
  const command = (value as { command?: unknown }).command;
  if (typeof command === "string" && (isHunchHookCommand(command, true) || isHunchHookCommand(command, false))) return undefined;
  const entries = Object.entries(value).filter(([k]) => !/^hunch$|^HUNCH_|\/hunch$/.test(k)).map(([k, v]) => [k, prune(v)] as const).filter(([, v]) => v !== undefined);
  if ("hooks" in value && !entries.some(([k]) => k === "hooks")) return entries.every(([k]) => k === "matcher") ? undefined : Object.fromEntries(entries);
  return entries.length || !Object.keys(value).length ? Object.fromEntries(entries) : undefined;
}

/** What of a file is the person's own. */
function personal(file: string, text: string): string {
  if (!text || NAMED.test(file)) return "";
  if (COMMAND.test(file)) return /\bhunch/i.test(text) ? "" : text;
  if (JSON_CONFIG.test(file) || MANIFEST.test(file)) {
    try {
      const rest = prune(JSON.parse(text)) as Record<string, unknown> | undefined;
      return rest && Object.keys(rest).some((k) => k !== "version" && k !== "$schema") ? JSON.stringify(rest) : "";
    } catch { return text; }
  }
  const lines = (s: string): string => s.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean).join("\n");
  if (TOML_CONFIG.test(file)) return lines(text.replace(HUNCH_BLOCK, ""));
  if (GIT_LIST.test(file)) return lines(text.replace(HUNCH_BLOCK, "")).split("\n").filter((l) => !/hunch/i.test(l)).join("\n");
  const rest = lines(text.replace(HUNCH_REGION, ""));
  return /^#[^\n]*$/.test(rest) ? "" : rest; // a title alone, as in a doc Hunch creates
}

/** The files among `files` (relative to the repository's top) in which commit `sha` changed
 *  nothing but Hunch's own part. Costs git nothing when no path can hold any. */
export function hunchOnlyFiles(sha: string, files: readonly string[], cwd: string): Set<string> {
  const own = new Set(files.filter((f) => STORE.test(f)));
  const ask = files.filter((f) => !own.has(f) && mayHoldOurs(f));
  if (!ask.length) return own;
  const before = blobTexts(`${sha}^`, ask, cwd), after = blobTexts(sha, ask, cwd);
  for (const f of ask) {
    const was = before.get(f), now = after.get(f);
    if (typeof was === "string" && typeof now === "string" && was !== now && personal(f, was) === personal(f, now)) own.add(f);
  }
  return own;
}
