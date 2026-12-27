/** A submodule, or another repository, inside the project the assistant works in, with a memory of its own:
 *  what is done there is answered from that memory too, not only from the project's. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { HunchHookInput } from "./agenthook.js";
import { injectionMode } from "./hookcache.js";
import { isDir, realpathNorm, toPosixTarget } from "./paths.js";
import { isReadOnlyCommand } from "./readOnlyCommand.js";

const MAX_NESTED = 2, MAX_WORDS = 80, MAX_COMMAND = 8_000;
/** A submodule the project registered, or a repository this person used Hunch in: Git never brings its
 *  "hunch" folder along. Somebody else's clone that lies here is not asked, whatever it holds. */
const isOurs = (top: string): boolean => {
  try { return /^gitdir:(?!.*[\\/]worktrees[\\/][^\\/]+\s*$).*[\\/]modules[\\/]/.test(readFileSync(join(top, ".git"), "utf8")); } catch { return existsSync(join(top, ".git", "hunch")); }
};
const hasOwnMemory = (top: string): boolean => isDir(join(top, ".hunch")) && !existsSync(join(top, ".hunch-removed"))
  && ["config.json", "manifest.json", "team.json"].some((f) => existsSync(join(top, ".hunch", f)));

/** The checkout with its own memory that holds this folder, strictly below `root`. Looks at the disk only. */
export function nestedAt(root: string, folder: string): string | null {
  const top = realpathNorm(root);
  for (let at = realpathNorm(folder); at.startsWith(top.endsWith(sep) ? top : top + sep); at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return isOurs(at) && hasOwnMemory(at) ? at : null;
  }
  return null;
}

/** A path of the project that lies in such a checkout, as that one has it. */
export function askedNested(root: string, path: string): { dir: string; path: string } | null {
  if (!path || path.length > 1_024 || /[\n\0]/.test(path) || !/[\\/]/.test(path)) return null;
  const fixed = /[*?{]/.test(path) ? path.slice(0, path.search(/[*?{]/)).replace(/[^\\/]*$/, "") : path;
  const abs = realpathNorm(resolve(root, toPosixTarget(fixed))), dir = nestedAt(root, abs);
  return dir ? { dir, path: `${toPosixTarget(relative(dir, abs))}${fixed === path ? "" : `/${path.slice(fixed.length)}`}`.replace(/^\//, "") || "**" } : null;
}

/** The folders a command works in: where it runs, where it goes, and those of the paths it names. */
function commandFolders(command: string, cwd: string): string[] {
  const out: string[] = [];
  let at = cwd, left = MAX_WORDS;
  for (const part of command.slice(0, MAX_COMMAND).split(/&&|\|\||[;|\n]/)) {
    const words = (part.match(/"[^"]*"|'[^']*'|[^\s<>()"']+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ""));
    if (words[0] === "cd" && words[1]) { const to = resolve(at, words[1].replace(/^~(?=\/|$)/, homedir())); if (isDir(to)) at = to; continue; }
    if (words[0]) out.push(at);
    for (const w of words) if (left-- > 0 && !w.startsWith("-") && w.length < 400 && /^[\w@.~-]*[\\/]|^\w[\w.-]*$/.test(w)) { const p = resolve(at, w); out.push(isDir(p) ? p : dirname(p)); }
  }
  return out;
}

/** The nested projects this event is about; none for most events, and then nothing was started to find out. */
export function nestedProjects(root: string, evt: HunchHookInput): string[] {
  const before = evt.hook_event_name === "PreToolUse";
  if (!before && evt.hook_event_name !== "PostToolUse" && evt.hook_event_name !== "PostToolUseFailure") return [];
  const shell = evt.tool_name === "Bash" || evt.tool_name === "PowerShell", input = evt.tool_input, cwd = evt.cwd ?? root;
  let folders: string[];
  if (shell) folders = typeof input?.command === "string" && !(before && isReadOnlyCommand(input.command)) ? commandFolders(input.command, cwd) : [];
  // What an edit tool wrote was judged before it wrote; opening a file is reported after.
  else if (before !== (evt.tool_name === "Read")) folders = [...(input?.patch_files ?? []).flatMap((f) => [f.path, f.moved_to]), input?.file_path].filter((p): p is string => !!p).map((p) => dirname(resolve(root, p)));
  else return [];
  return [...new Set([...new Set(folders)].map((f) => nestedAt(root, f)).filter((d): d is string => !!d))].slice(0, MAX_NESTED);
}

/** What the nested project's memory said, for the project's own hook to pass on. */
export interface Aside { dir: string; context: string[]; deny?: string; block?: string }

/** The same folder names stand in both projects, so what was told about one is no reason to be silent about the other. */
export const nestedSession = (session: string | undefined, dir: string): string | undefined =>
  session && `${session.slice(0, 60)}-${createHash("sha256").update(dir).digest("hex").slice(0, 12)}`;

/** The plugin and the project's own hooks may both answer for a nested project; the first one speaks. */
export function answeredAlready(evt: HunchHookInput, dir: string, aside: boolean): boolean {
  const started = process.env.CLAUDE_PROJECT_DIR;
  if (!evt.session_id || !evt.tool_use_id || !(aside || (process.env.HUNCH_BY_PLUGIN && started && nestedAt(started, dir)))) return false;
  return injectionMode(evt.session_id, `nested:${evt.hook_event_name}:${evt.tool_use_id}:${realpathNorm(dir)}`, "1") === "delta";
}

/** Runs `ask` in the nested project's folder. */
export async function inNested(root: string, dir: string, ask: () => Promise<void>): Promise<void> {
  const cwd = process.cwd(), started = process.env.CLAUDE_PROJECT_DIR;
  try {
    process.chdir(dir);
    process.env.CLAUDE_PROJECT_DIR = started ?? root;
    await ask();
  } finally {
    process.chdir(cwd);
    if (started === undefined) delete process.env.CLAUDE_PROJECT_DIR;
  }
}
