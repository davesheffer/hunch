/**
 * Fast, fail-safe Claude Code agent hooks. Every lifecycle hook used to run
 * `npx -y --package=… hunch hook`; npx alone costs seconds per call (3-4 s
 * measured on Windows), paid on every prompt, edit and tool call.
 *
 * The hook command is now a self-contained `node -e` bootstrap
 * (claudeHookLauncherCommand). It runs the committed launcher
 * `.claude/hunch-hook-launch.cjs` (next to settings.json, outside the .hunch/
 * memory store, whose auto-commit accepts only memory JSON) when CLAUDE_PROJECT_DIR is set and that file contains
 * the marker anywhere (bootstrapRunsLauncher; the shipped shapes are frozen). Hunch itself
 * treats the file as its own only by the stricter header rule (ownsLauncherText); in every other case (variable unset, file missing,
 * unreadable, markerless, or throwing on load) it runs the pinned npx command
 * itself. So a clone that lacks the launcher is slow, never broken. The bootstrap
 * text avoids every character bash, POSIX sh, PowerShell 5.1 or cmd would expand
 * inside double quotes ($, backtick, !, %, backslash, double quote), so one string
 * behaves the same in all four.
 *
 * Shape 3 (current) fails open: when the pinned npx fallback cannot run Hunch (error, signal, timeout,
 * any exit other than 0 or 2) the call runs without Hunch checks, a warning goes to stderr and to stdout as a
 * Claude Code systemMessage, and the exit is 0 (hosts that fail closed on a non-zero hook exit would block
 * every tool call). Exit 2 is a deliberate deny and passes through. HUNCH_HOOK_NPX_TIMEOUT_MS optionally
 * caps the npx run (unset: no cap, so a slow cold download still finishes within the host's own timeout).
 *
 * The launcher keeps the exact-version pin (a committed config must never run a
 * floating release): it looks for an installed @davesheffer/hunch whose
 * package.json version EQUALS the pin, reading files only: npx's own cache first,
 * then real (not symlinked, so not `npm link`ed) project and global node_modules
 * installs. The fast path therefore trusts any real install of that exact version;
 * a same-version local tarball install would run in-process (accepted). On a hit it runs that CLI entry in this process (stdin, args and exit code
 * are the CLI's own); on a miss, or a load error before the CLI read stdin, it
 * runs the same pinned npx fallback as the bootstrap.
 *
 * Last before npx comes the copy inside the Hunch plugin for a Claude account, when it is exactly
 * the pinned version: a new cloud session starts with an empty npm cache, and the download took 7 s
 * where this copy starts in 0.15. It has no parsers, so an installed copy always wins, and the
 * project's MCP server, which still comes from npm, leaves one in npx's cache for the next hook.
 *
 * npx is run as `<node> <npm's npx-cli.js>` found next to process.execPath, with
 * no shell; only when that file is absent does it fall back to `npx` through the
 * shell, as one command string, with NoDefaultCurrentDirectoryInExePath set so
 * cmd.exe never picks up an npx from the working directory.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { HOOK_LAUNCHER_FILE } from "../core/paths.js";
import { HUNCH_PACKAGE_NAME, HUNCH_VERSION } from "../core/version.js";

export { HOOK_LAUNCHER_FILE };
/** Where shape 1 kept it; a marker-owned file there is removed on re-init and uninstall. */
export const LEGACY_HOOK_LAUNCHER_FILE = ".hunch/hook-launch.cjs";

/** Launcher marker. On the header line (ownsLauncherText) it means Hunch owns the file and may
 *  rewrite or delete it; anywhere in the file (bootstrapRunsLauncher) the installed bootstrap
 *  runs it. The two rules differ on purpose: the bootstrap shapes are frozen once shipped. */
export const HOOK_LAUNCHER_MARKER = "hunch:hook-launcher";

/** Whether the frozen bootstrap shapes run this file: they test `indexOf(marker) >= 0`. */
export function bootstrapRunsLauncher(text: string): boolean {
  return text.includes(HOOK_LAUNCHER_MARKER);
}

/** The `const PIN` a launcher-shaped file declares, owned or not (for drift reporting only). */
export function declaredLauncherPin(text: string): string | null {
  return /^const PIN = "([^"]+)";\r?$/m.exec(text)?.[1] ?? null;
}

/** Whether a launcher file is Hunch's: the marker opens its header comment (the line
 *  `// hunch:hook-launcher <pin> …`, first or second line, after the shebang). The marker
 *  quoted anywhere else (a comment in a file the user took over, a string) is not
 *  ownership, so init, repair-pins and uninstall never rewrite or delete such a file. */
export function ownsLauncherText(text: string): boolean {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/, 2);
  return lines.some((line) => line === `// ${HOOK_LAUNCHER_MARKER}` || line.startsWith(`// ${HOOK_LAUNCHER_MARKER} `));
}

const npxSpec = (version: string) => `hunch-exact@npm:${HUNCH_PACKAGE_NAME}@${version}`;

/** The pinned-npx fallback, shared by the bootstrap and the launcher. Expects
 *  `e` (process.env), `P` (path), `F` (fs) and `a` (the hook args) in scope.
 *  HUNCH_HOOK_NPX_CLI names an npx-cli.js to use instead of npm's own. */
function npxFallbackJs(version: string): string {
  return "var N=P.dirname(process.execPath),c=e.HUNCH_HOOK_NPX_CLI||[P.join(N,'node_modules','npm','bin','npx-cli.js'),P.join(N,'..','lib','node_modules','npm','bin','npx-cli.js')].filter(F.existsSync)[0],"
    + `A=['-y','--package=${npxSpec(version)}','hunch'].concat(a),C=require('child_process'),`
    + "r=c?C.spawnSync(process.execPath,[c].concat(A),{stdio:'inherit',windowsHide:true}):C.spawnSync('npx '+A.join(' '),{stdio:'inherit',shell:true,windowsHide:true,env:Object.assign({},e,{NoDefaultCurrentDirectoryInExePath:'1'})});"
    + "process.exitCode=r.status==null?1:r.status;";
}

/** The pinned-npx fallback of shape 3 and the launcher: same resolution as npxFallbackJs, but an
 *  optional timeout (only when HUNCH_HOOK_NPX_TIMEOUT_MS is a positive number) and fail-open: when npx cannot run Hunch (error,
 *  timeout, signal, any exit but 0 or 2) it says so on stderr and as a Claude Code systemMessage on stdout, and exits 0, so a host that fails closed
 *  on a non-zero hook exit does not block the tool call. Exit 2 (a deliberate deny) passes through.
 *  Frozen text rules apply: no $, backtick, !, %, backslash or double quote. */
function npxFallbackJsV3(version: string): string {
  return "var N=P.dirname(process.execPath),c=e.HUNCH_HOOK_NPX_CLI||[P.join(N,'node_modules','npm','bin','npx-cli.js'),P.join(N,'..','lib','node_modules','npm','bin','npx-cli.js')].filter(F.existsSync)[0],"
    + `A=['-y','--package=${npxSpec(version)}','hunch'].concat(a),C=require('child_process'),U=Number(e.HUNCH_HOOK_NPX_TIMEOUT_MS),U=U>0&&U<2147483648?Math.floor(U):0,`
    + "r=c?C.spawnSync(process.execPath,[c].concat(A),{stdio:'inherit',windowsHide:true,timeout:U||undefined}):C.spawnSync('npx '+A.join(' '),{stdio:'inherit',shell:true,windowsHide:true,timeout:U||undefined,env:Object.assign({},e,{NoDefaultCurrentDirectoryInExePath:'1'})});"
    + "if(r.error||r.signal||(r.status==0||r.status==2)==false){var W=r.error?(r.error.code=='ETIMEDOUT'?'timed out':r.error.message):r.signal?'timed out or killed by '+r.signal:'exit '+r.status,M='hunch hook: could not run Hunch through npx ('+W+'); this call ran without Hunch checks. Run npx @davesheffer/hunch@"
    + `${version} init in the repo (writes .claude/hunch-hook-launch.cjs) or install @davesheffer/hunch@${version} to warm the cache.`
    + "';process.stderr.write(M+String.fromCharCode(10));process.stdout.write(JSON.stringify({systemMessage:M})+String.fromCharCode(10));process.exitCode=0}else process.exitCode=r.status;";
}

/** Shape 1 of the `node -e` program (launcher under .hunch/). Frozen: matched only. */
function hookBootstrapV1(version: string): string {
  return "(function(){var e=process.env,P=require('path'),F=require('fs'),a=process.argv.slice(1),d=e.CLAUDE_PROJECT_DIR,o=0;"
    + `try{var L=P.join(d,'.hunch','hook-launch.cjs');if(d&&F.readFileSync(L,'utf8').indexOf('${HOOK_LAUNCHER_MARKER}')>=0){process.argv=[process.argv[0],L].concat(a);o=1;require(L)}}catch(x){o=o?2:0}`
    + `if(o<1){${npxFallbackJs(version)}}else if(o>1){process.stderr.write('hunch hook launcher failed to load; using npx'+String.fromCharCode(10));${npxFallbackJs(version)}}})()`;
}

/** The `node -e` program the hook command runs (shape 2: the launcher in .claude/),
 *  wrapped in a function so it leaks no globals into the CLI it may load in-process. */
export function hookBootstrap(version: string = HUNCH_VERSION): string {
  return hookBootstrapV1(version).replace("P.join(d,'.hunch','hook-launch.cjs')", "P.join(d,'.claude','hunch-hook-launch.cjs')");
}

/** Shape 3: shape 2 with the fail-open, time-limited npx fallback. */
export function hookBootstrapV3(version: string = HUNCH_VERSION): string {
  return hookBootstrap(version).split(npxFallbackJs(version)).join(npxFallbackJsV3(version));
}

/** Every bootstrap shape a released Hunch has written, oldest first. The matcher owns
 *  exactly these texts (only the pinned version varies), so a later shape still lets
 *  `hunch init` replace an older one. Never edit a shipped shape: add a new function,
 *  append it here, and point claudeHookLauncherCommand at it. */
const BOOTSTRAP_SHAPES: ReadonlyArray<(version: string) => string> = [hookBootstrapV1, hookBootstrap, hookBootstrapV3];

/** The command `hunch init` writes into .claude/settings.json for every event. */
export function claudeHookLauncherCommand(version: string = HUNCH_VERSION): string {
  return `node -e "${hookBootstrapV3(version)}" hook`;
}
export const CLAUDE_HOOK_LAUNCHER_COMMAND = claudeHookLauncherCommand();

const VERSION_SLOT = "0.0.0-hunch-version-slot";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LAUNCHER_COMMAND_RES = BOOTSTRAP_SHAPES.map((shape) => new RegExp(
  `^\\s*${escapeRe(`node -e "${shape(VERSION_SLOT)}" hook`).split(escapeRe(VERSION_SLOT)).join("[0-9A-Za-z.+-]+")}\\s*$`,
));
/** Is this exactly a bootstrap command some `hunch init` wrote (any shape in
 *  BOOTSTRAP_SHAPES, any pinned version), as a whole command? Nothing chained,
 *  prefixed, appended or edited matches (con_8460b6770f). */
export function isLauncherHookCommand(command: string): boolean {
  return LAUNCHER_COMMAND_RES.some((re) => re.test(command));
}
/** Is this the shape-1 bootstrap (launcher under .hunch/)? */
export function isShape1LauncherHookCommand(command: string): boolean {
  return LAUNCHER_COMMAND_RES[0]!.test(command);
}
/** Is this a bootstrap of an older shape (not the one `hunch init` writes now)? */
export function isLegacyLauncherHookCommand(command: string): boolean {
  return LAUNCHER_COMMAND_RES.slice(0, -1).some((re) => re.test(command));
}

/** The launcher source for one pinned version. */
export function renderHookLauncher(version: string = HUNCH_VERSION): string {
  return `#!/usr/bin/env node
// ${HOOK_LAUNCHER_MARKER} ${version} (generated by \`hunch init\`; commit this file; delete this line to take ownership)
// Runs the installed Hunch CLI whose version is exactly the pin, or the Hunch plugin's copy of it; otherwise the pinned npx command.
"use strict";
const PIN = ${JSON.stringify(version)};
const NAME = ${JSON.stringify(HUNCH_PACKAGE_NAME)};
const PLUGIN = "hunch-global";
const e = process.env;
const P = require("path");
const F = require("fs");
const os = require("os");
const a = process.argv.slice(2);
const win = process.platform === "win32";
// Loaded by the node -e bootstrap, execArgv holds ["-e", <bootstrap>]; a CLI that re-spawns
// itself with [...process.execArgv, entry, ...] would run the bootstrap instead. Drop eval flags.
{
  const keep = [];
  for (let i = 0; i < process.execArgv.length; i++) {
    const v = process.execArgv[i];
    if (v === "-e" || v === "--eval" || v === "-p" || v === "--print" || v === "-pe") { i++; continue; }
    if (/^--(?:eval|print)=/.test(v)) continue;
    keep.push(v);
  }
  process.execArgv = keep;
}

// A real installed copy only: a symlinked or npm-linked package dir may hold unpublished code.
function entryIn(dir) {
  try {
    if (F.lstatSync(dir).isSymbolicLink()) return null;
    if (!F.realpathSync(dir).split(/[\\\\/]+/).includes("node_modules")) return null;
    const pkg = JSON.parse(F.readFileSync(P.join(dir, "package.json"), "utf8"));
    if (!pkg || pkg.name !== NAME || pkg.version !== PIN) return null;
    const bin = pkg.bin && typeof pkg.bin === "object" ? pkg.bin.hunch : pkg.bin;
    const entry = P.resolve(dir, typeof bin === "string" ? bin : "dist/cli/index.js");
    return F.statSync(entry).isFile() ? entry : null;
  } catch { return null; }
}

// npx's own cache first: it only ever holds published tarballs.
function candidates() {
  const dirs = [];
  const cache = e.npm_config_cache || (win
    ? P.join(e.LOCALAPPDATA || P.join(os.homedir(), "AppData", "Local"), "npm-cache")
    : P.join(os.homedir(), ".npm"));
  try {
    for (const h of F.readdirSync(P.join(cache, "_npx"))) {
      const nm = P.join(cache, "_npx", h, "node_modules");
      dirs.push(P.join(nm, "hunch-exact"), P.join(nm, "@davesheffer", "hunch"));
    }
  } catch { /* no npx cache */ }
  const roots = [P.join(__dirname, "..", "node_modules")];
  const globalModules = (prefix) => win ? P.join(prefix, "node_modules") : P.join(prefix, "lib", "node_modules");
  if (e.npm_config_prefix) roots.push(globalModules(e.npm_config_prefix));
  roots.push(globalModules(win ? P.dirname(process.execPath) : P.join(P.dirname(process.execPath), "..")));
  if (win && e.APPDATA) roots.push(P.join(e.APPDATA, "npm", "node_modules"));
  return dirs.concat(roots.map((r) => P.join(r, "@davesheffer", "hunch")));
}

// The Hunch plugin for Claude Code brings its own copy, so a new machine has nothing to download.
function pluginEntry() {
  const root = P.join(e.CLAUDE_CONFIG_DIR || P.join(os.homedir(), ".claude"), "plugins");
  const inside = (dir) => { try { return F.readdirSync(dir).map((n) => P.join(dir, n)); } catch { return []; } };
  const read = (f) => JSON.parse(F.readFileSync(f, "utf8"));
  const synced = inside(P.join(root, "synced")).map((d) => P.join(d, PLUGIN));
  const cached = inside(P.join(root, "cache")).flatMap((d) => inside(P.join(d, PLUGIN)));
  for (const dir of synced.concat(cached)) {
    try {
      const pkg = read(P.join(dir, "app", "package.json"));
      if (pkg.name !== NAME || pkg.version !== PIN || read(P.join(dir, ".claude-plugin", "plugin.json")).name !== PLUGIN) continue;
      const entry = P.join(dir, "app", "dist", "cli", "index.js");
      if (F.statSync(entry).isFile()) return entry;
    } catch { /* not this one */ }
  }
  return null;
}

function viaNpx() {
  try { ${npxFallbackJsV3(version)} } catch (x) {
    const m = "hunch hook: could not run Hunch through npx (" + (x && x.message ? x.message : String(x)) + "); this call ran without Hunch checks.";
    process.stderr.write(m + "\\n");
    process.stdout.write(JSON.stringify({ systemMessage: m }) + "\\n");
    process.exitCode = 0;
  }
}

let entry = null;
try { for (const dir of candidates()) { entry = entryIn(dir); if (entry) break; } } catch { entry = null; }
if (!entry) entry = pluginEntry();
if (!entry) viaNpx();
else {
  process.argv = [process.argv[0], entry].concat(a);
  import(require("url").pathToFileURL(entry).href).catch((x) => {
    // Once the CLI has read stdin a second run would see none: report instead.
    if (process.stdin.readableDidRead) {
      const m = "hunch hook: Hunch failed to load (" + (x && x.message ? x.message : String(x)) + "); this call ran without Hunch checks.";
      process.stderr.write(m + "\\n");
      process.stdout.write(JSON.stringify({ systemMessage: m }) + "\\n");
      process.exitCode = 0;
      return;
    }
    viaNpx();
  });
}
`;
}

/** The pinned version a launcher file carries, or null when it is not ours. */
export function launcherPinOf(text: string): string | null {
  if (!ownsLauncherText(text)) return null;
  return declaredLauncherPin(text);
}

export interface HookLauncherInstall {
  path: string;
  action: "created" | "updated" | "unchanged" | "kept";
  /** Why an existing path was kept without being read as ours (e.g. it is a directory). */
  reason?: string;
}

/** Write (or refresh) the launcher for `version`. A file without the ownership
 *  header (ownsLauncherText), or a symlink, is the user's and is kept as is (con_8460b6770f). */
export function writeHookLauncher(root: string, version: string = HUNCH_VERSION): HookLauncherInstall {
  const file = join(root, HOOK_LAUNCHER_FILE);
  const next = renderHookLauncher(version);
  if (existsSync(file)) {
    if (lstatSync(file).isSymbolicLink()) return { path: file, action: "kept" };
    let before: string;
    try { before = readFileSync(file, "utf8"); } catch (e) {
      return { path: file, action: "kept", reason: (e as Error).message };
    }
    if (!ownsLauncherText(before)) return { path: file, action: "kept" };
    // A CRLF checkout (core.autocrlf) of the same text is unchanged.
    if (before.replace(/\r\n/g, "\n") === next) return { path: file, action: "unchanged" };
    writeFileAtomic(file, next);
    return { path: file, action: "updated" };
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, next);
  return { path: file, action: "created" };
}

/** Whether a launcher's text is exactly the template for its own pin (line endings aside). */
export function launcherIsCurrent(text: string): boolean {
  const pin = launcherPinOf(text);
  return pin !== null && text.replace(/\r\n/g, "\n") === renderHookLauncher(pin);
}

/** The Claude Code hook command `hunch init` writes. A published install gets the
 *  bootstrap and a (re)written launcher; source/dev runs keep their per-machine command. */
export function claudeAgentHookCommand(root: string, inv: { installed: boolean; agentHookShell: string }, say: (line: string) => void, ignored = false): string {
  if (!inv.installed) return `${inv.agentHookShell} hook`;
  const l = writeHookLauncher(root);
  if (removeLegacyHookLauncher(root)) say(`  ✓ removed the old ${LEGACY_HOOK_LAUNCHER_FILE} (the launcher now lives in ${HOOK_LAUNCHER_FILE})`);
  if (l.action === "kept" && l.reason) say(`  ⚠ kept ${HOOK_LAUNCHER_FILE} as is: it could not be read (${l.reason}), so hooks run the slower pinned npx fallback; fix or remove it and re-run init to restore the fast path`);
  else if (l.action === "kept" && launcherKeptButRun(root)) say(`  ⚠ kept ${HOOK_LAUNCHER_FILE} as is: its ${HOOK_LAUNCHER_MARKER} marker is not on the header line, so Hunch will not refresh it, but the hook bootstrap still runs it on every hook; restore the header line (or delete the file) and re-run init, or remove every ${HOOK_LAUNCHER_MARKER} mention to make hooks use the pinned npx fallback`);
  else if (l.action === "kept") say(`  ⚠ kept your existing ${HOOK_LAUNCHER_FILE} (no ${HOOK_LAUNCHER_MARKER} header line), so hooks run the slower pinned npx fallback; delete it and re-run init to restore the fast path`);
  // Where git ignores it there is nothing to commit; init says what that means for other clones.
  else if (l.action !== "unchanged") say(ignored ? `  ✓ ${l.action} ${HOOK_LAUNCHER_FILE}` : `  ✓ ${l.action} ${HOOK_LAUNCHER_FILE}: commit it, or hooks in other clones and worktrees fall back to the slower npx path`);
  return CLAUDE_HOOK_LAUNCHER_COMMAND;
}

/** A kept launcher the bootstrap still runs (marker present, not on the header line). */
function launcherKeptButRun(root: string): boolean {
  try {
    const file = join(root, HOOK_LAUNCHER_FILE);
    if (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile()) return false;
    const text = readFileSync(file, "utf8");
    return !ownsLauncherText(text) && bootstrapRunsLauncher(text);
  } catch { return false; }
}

/** Delete a marker-owned regular launcher at the shape-1 location; true when one was removed. */
export function removeLegacyHookLauncher(root: string): boolean {
  const file = join(root, LEGACY_HOOK_LAUNCHER_FILE);
  try {
    if (!existsSync(file) || lstatSync(file).isSymbolicLink() || lstatSync(dirname(file)).isSymbolicLink()) return false;
    if (!ownsLauncherText(readFileSync(file, "utf8"))) return false;
    rmSync(file, { force: true });
    return true;
  } catch { return false; }
}
