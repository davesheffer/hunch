/**
 * Git post-commit hook installer (DESIGN.md §4 / §6). The hook fires the
 * learning loop after every commit. Loop-guarded via the HUNCH_SYNC env var, and
 * backgrounded so it never slows a commit down. Existing hooks are preserved —
 * we append a guarded block rather than clobbering.
 *
 * Hook managers (issue #311): an appended block is only worth writing when git
 * will actually reach it and the file is this machine's own. The pre-commit
 * framework's generated hook ends in `exec`, husky v9 routes every hook through
 * `.husky/_/h` (which ends in `exit $c` and is regenerated on `npm install`), and
 * husky ≤8 / any committed `core.hooksPath` would put this machine's absolute
 * CLI path into tracked files. In those cases nothing is written: the installer
 * returns a portable snippet for the manager's own configuration instead, and
 * `hookReport` tells a present-but-dead block apart from a working one.
 */
import { readFileSync, writeFileSync, existsSync, chmodSync, mkdirSync, realpathSync, accessSync, constants, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, isAbsolute, dirname, basename, relative, resolve } from "node:path";
import { homedir } from "node:os";
import { hooksDir, gitCommonDir, isLinkedWorktree, mainWorktreeRoot } from "../extractors/git.js";
import { initiatorChildEnv } from "../synthesis/initiator.js";
import { isOptedOut, OPT_OUT_FILE } from "./optout.js";
import { SET_UP_HERE_SH } from "./setUpHere.js";
import { HUNCH_NPX_PACKAGE_SPEC, HUNCH_PACKAGE_NAME } from "../core/version.js";
import { eolLengthAt, normalizeEol } from "../core/eol.js";
import { GIT_ASK_TIMEOUT_MS } from "./gitignore.js";

/** In the Git folder: the records that went along with a commit of chosen files. */
export const PARTIAL_FOLD = "hunch-partial-fold";

const MARK = "# >>> hunch post-commit >>>";
const ENDMARK = "# <<< hunch post-commit <<<";

/** Per-runner shell details a block may depend on. git passes post-checkout's
 *  checkout type as `$3`; the pre-commit framework runs hooks without git's
 *  positional arguments and exposes the same value as an environment variable.
 *  Portable snippets are committed by the user and must not select local paths. */
interface BlockContext { checkoutType: string; portable: boolean }
const GIT_CONTEXT: BlockContext = { checkoutType: "$3", portable: false };
const PRE_COMMIT_CONTEXT: BlockContext = { checkoutType: "$PRE_COMMIT_CHECKOUT_TYPE", portable: true };
/** lefthook fills in git's positional arguments itself. */
const LEFTHOOK_CONTEXT: BlockContext = { checkoutType: "{3}", portable: true };

/** What an existing SHARED block carries that a worktree-local re-run must not
 *  take away (issue #316): its own option flags (BLOCK_FLAGS), and the
 *  post-commit block's local-only provider line. A builder ORs these into the
 *  caller's options; one with no options ignores them. */
interface KeptOptions { flags: readonly string[]; localOnly: boolean }

type BlockBuilder = (invocation: string, ctx: BlockContext, keep?: KeptOptions) => string;

const LOCAL_ONLY_LINE = "  export HUNCH_SYNTH_PROVIDER=deterministic";
// Tolerates hand-added quotes: missing the line would let a re-run delete it.
const LOCAL_ONLY_RE = /^\s*export HUNCH_SYNTH_PROVIDER=["']?deterministic["']?\s*$/m;
/** How the provider line is named among a result's kept/added options. */
const LOCAL_ONLY_LABEL = "HUNCH_SYNTH_PROVIDER=deterministic";

function block(invocation: string, opts: { private?: boolean; commit?: boolean; localOnly?: boolean } = {}, keep?: KeptOptions): string {
  // --private routes the auto-synthesized decision into the HUNCH_PRIVATE_DIR overlay
  // instead of the public repo. --commit (opt-in) also commits & pushes the repo the
  // decision landed in (the private store under --private, else this repo). The hook
  // script is local (.git/hooks/), never committed.
  const priv = opts.private || keep?.flags.includes("--private") ? " --private" : "";
  const commit = opts.commit || keep?.flags.includes("--commit") ? " --commit" : "";
  return [
    MARK,
    // `git commit <paths>` commits from an index of its own; what the fold added there is brought
    // into the real one, or Git would show it as deleted.
    `if [ -f "$(git rev-parse --git-dir 2>/dev/null)/${PARTIAL_FOLD}" ]; then`,
    `  HUNCH_PARTIAL="$(git rev-parse --git-dir)/${PARTIAL_FOLD}"`,
    '  git --literal-pathspecs reset -q --pathspec-from-file="$HUNCH_PARTIAL" >/dev/null 2>&1 && rm -f "$HUNCH_PARTIAL"',
    "fi",
    `if [ -z "$HUNCH_SYNC" ] && ${SET_UP_HERE_SH}; then`,
    "  export HUNCH_SYNC=1",
    // Named here, before the work goes to the background: by the time it starts, a checkout or
    // the next commit may have moved HEAD.
    '  HUNCH_COMMIT="$(git rev-parse -q --verify HEAD 2>/dev/null)"',
    '  HUNCH_COMMIT_BRANCH="$(git symbolic-ref -q --short HEAD 2>/dev/null)"',
    "  export HUNCH_COMMIT HUNCH_COMMIT_BRANCH",
    // A split-private capture must not make a storage-private promise and then
    // ship the commit diff to a subscription CLI. Shared overlays are a separate
    // team policy, so only the explicit local-only mode forces deterministic.
    ...(opts.localOnly || keep?.localOnly ? [LOCAL_ONLY_LINE] : []),
    // A rebase, or a cherry-pick of several commits, runs this hook for each one. The first call
    // waits for Git to finish (its folder, and the mark in it, go then) and the others do nothing.
    '  HUNCH_DURING="$(git rev-parse --git-dir 2>/dev/null)"',
    '  if [ -d "$HUNCH_DURING/rebase-merge" ]; then HUNCH_DURING="$HUNCH_DURING/rebase-merge"',
    '  elif [ -d "$HUNCH_DURING/rebase-apply" ]; then HUNCH_DURING="$HUNCH_DURING/rebase-apply"',
    '  elif [ -d "$HUNCH_DURING/sequencer" ]; then HUNCH_DURING="$HUNCH_DURING/sequencer"',
    '  else HUNCH_DURING=""; fi',
    '  if [ -z "$HUNCH_DURING" ]; then',
    // The whole group lets go of Git's output: whoever reads that waits until the last holder is gone.
    `    ( ${invocation} sync --from-hook --quiet${priv}${commit} || true ) >/dev/null 2>&1 </dev/null &`,
    '  elif mkdir "$HUNCH_DURING/hunch-waits" 2>/dev/null; then',
    "    (",
    "      HUNCH_LEFT=60",
    '      while [ -d "$HUNCH_DURING" ] && [ "$HUNCH_LEFT" -gt 0 ]; do sleep 1; HUNCH_LEFT=$((HUNCH_LEFT - 1)); done',
    // Stopped at a conflict: the next commit of the rebase waits again.
    '      if [ -d "$HUNCH_DURING" ]; then rmdir "$HUNCH_DURING/hunch-waits"; exit 0; fi',
    '      HUNCH_COMMIT="$(git rev-parse -q --verify HEAD)"',
    '      HUNCH_COMMIT_BRANCH="$(git symbolic-ref -q --short HEAD)"',
    `      ${invocation} sync --from-hook --quiet${priv}${commit} || true`,
    "    ) >/dev/null 2>&1 </dev/null &",
    "  fi",
    // Deliberately NO workspace-ledger snapshot here (docs/workspace-ledger.md): a commit
    // changes HEAD, not which branches and worktrees exist — post-checkout covers that, and
    // a ledger read publishes a fresh observation when someone actually asks. Snapshotting
    // per commit would add git work (up to a patch-id walk) to the most frequent operation
    // there is, and its backgrounded child outliving `git commit` is what held a Windows
    // clone directory open and broke team-matrix-e2e's teardown with EBUSY.
    "fi",
    ENDMARK,
  ].join("\n");
}

/** Which hook manager (if any) owns the hook file git would run.
 *  - `none`: a plain local hooks dir Hunch may write into.
 *  - `pre-commit`: the pre-commit framework's generated hook (ends in `exec`).
 *  - `lefthook`: lefthook's generated hook; `lefthook install` (every `npm install`) rewrites it.
 *  - `husky`: husky v9 (`core.hooksPath=.husky/_`, stubs source `h`, which exits).
 *  - `husky-legacy`: husky ≤8 (`core.hooksPath=.husky`, a tracked directory).
 *  - `tracked-hooks-path`: any other `core.hooksPath` inside the work tree that git tracks.
 *  - `exec-exit`: no known manager, but the existing hook ends in exec/exit before our block.
 *  - `not-shell`: the existing hook is a program in another language; shell lines would break it. */
export type HookManagerKind = "none" | "pre-commit" | "lefthook" | "husky" | "husky-legacy" | "tracked-hooks-path" | "exec-exit" | "not-shell";

export interface HookInstall {
  /** The hook file written; for a non-writing result, the file the user should edit. */
  path: string;
  /** created/appended/updated/unchanged: the block is (now) in a file git reaches.
   *  kept-shared: the shared hook already runs a Hunch that is not inside a
   *  linked worktree, so it was deliberately left as it is rather than
   *  re-pointed at one (issue #316); a success, not a failure.
   *  managed-elsewhere: a hook manager owns the hook — nothing was written.
   *  unreachable: the existing hook ends in exec/exit before our block, or the
   *  block in it has no closing marker and so cannot be replaced in place —
   *  nothing was written.
   *  opted-out: the main checkout opted out (#488) and git hooks live in the
   *  common dir every worktree shares — nothing was written, on purpose. */
  action: "created" | "appended" | "updated" | "unchanged" | "kept-shared" | "managed-elsewhere" | "unreachable" | "opted-out";
  manager?: HookManagerKind;
  /** Why nothing was written (non-writing actions only). */
  reason?: string;
  /** What to add to `path` by hand (non-writing actions only). */
  snippet?: string;
  /** The file already carries a Hunch block — a dead one, or one that cannot be
   *  updated in place: the snippet REPLACES it rather than being added
   *  (non-writing actions only). */
  stale?: boolean;
  /** The block that could not be updated still RUNS as it is (it only lacks its
   *  closing marker), so the failure is this run's update, not the install. */
  live?: boolean;
  /** The block in the file deliberately runs the repo's EXISTING shared
   *  invocation instead of the caller's worktree-bound one (issue #316). Set on
   *  kept-shared, and on created/appended/updated when that substitution happened. */
  sharedInvocation?: string;
  /** The options the existing SHARED block carries that this run did not ask for
   *  and that were kept anyway — its own flags (BLOCK_FLAGS), e.g. a strict
   *  pre-commit guard that a worktree's advisory re-run must not silently
   *  downgrade, and the post-commit block's local-only provider line (named
   *  `HUNCH_SYNTH_PROVIDER=deterministic`). Set on kept-shared, and on updated
   *  when the run also added an option of its own. */
  keptFlags?: string[];
  /** The options this run ADDED to the existing shared block (updated only). */
  addedFlags?: string[];
  /** Set when a DEAD block was rebuilt from the repo's shared launcher and the
   *  previous block's own option flags were not requested again. Reported, not
   *  restored: the flags come from the caller's options, so re-adding one would
   *  invent a request nobody made — but losing a strict guard in silence is
   *  exactly the issue-#316 failure mode. */
  droppedFlags?: string[];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Portable invocation for text that lands in a TRACKED file (a husky script, a
 *  committed hooks dir, .pre-commit-config.yaml): the same exact-version npx
 *  package reference the committed MCP/provider configs use — never this
 *  machine's absolute node/CLI path. */
export const PORTABLE_HOOK_INVOCATION = `npx -y --package=${HUNCH_NPX_PACKAGE_SPEC} hunch`;

const EXIT_LINE = /^(?:exec|exit)(?:\s|;|$)/;
const INDENTED_EXIT_LINE = /^\s*(?:exec|exit)(?:\s|;|$)/;
const BLOCK_OPEN = /^(?:if|case|for|while|until|select)\b|\{\s*$/;
const BLOCK_CLOSE = /^(?:fi|esac|done)\b|^\}|[;\s](?:fi|esac|done|\})\s*;?\s*$/;

/** The line that ends the script unconditionally before anything appended after
 *  it could run, or null. Deliberately conservative (a heuristic, not a shell
 *  parser): an `exec`/`exit` statement outside any if/case/loop/function block,
 *  or a trailing top-level `if … else … fi` whose every branch ends in
 *  `exec`/`exit` — the shape of the pre-commit framework's generated hook. */
export function terminalExitLine(content: string): string | null {
  const lines = normalizeEol(content).split("\n");
  let depth = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (depth === 0 && EXIT_LINE.test(line)) return line;
    depth = Math.max(0, depth + (BLOCK_OPEN.test(line) ? 1 : 0) - (BLOCK_CLOSE.test(line) ? 1 : 0));
  }
  const meaningful = lines.filter((l) => l.trim() !== "" && !/^\s*#/.test(l));
  const last = meaningful.at(-1);
  if (last === undefined || !/^fi\s*(?:;|$)/.test(last)) return null;
  const start = meaningful.slice(0, -1).findLastIndex((l) => /^if\s/.test(l));
  if (start < 0) return null;
  const branches: string[][] = [];
  let current: string[] = [];
  let hasElse = false;
  for (const line of meaningful.slice(start + 1, -1)) {
    if (/^elif\s/.test(line) || /^else\s*(?:;|$)/.test(line)) {
      if (/^else/.test(line)) hasElse = true;
      branches.push(current);
      current = [];
      continue;
    }
    current.push(line);
  }
  branches.push(current);
  if (!hasElse) return null;
  const allExit = branches.every((b) => {
    const tail = b.filter((l) => !/^\s*then\s*$/.test(l)).at(-1);
    return tail !== undefined && INDENTED_EXIT_LINE.test(tail);
  });
  return allExit ? last.trim() : null;
}

const SHELLS = new Set(["sh", "bash", "dash", "ash", "zsh", "ksh", "ksh93", "mksh", "yash", "posh", "rbash", "busybox"]);

/** What a hook is written in when it is not a shell script ("a python3 script"), or null when
 *  shell lines can be appended. Git runs a file without a `#!` line with sh. */
export function foreignHookLanguage(text: string): string | null {
  if (text.includes("\0")) return "a compiled program";
  const words = /^#!\s*(.+)/.exec(text)?.[1]?.trim().split(/\s+/);
  if (!words) return null;
  const program = base(words[0]!) === "env" ? words.slice(1).find((w) => !w.startsWith("-") && !w.includes("=")) : words[0];
  return !program || SHELLS.has(base(program)) ? null : `a ${base(program)} script`;
}

function readText(path: string): string | null {
  try { return readFileSync(path, "utf8"); } catch { return null; }
}

/** Whether `mark` is present in `file`, and if so whether git would reach it. */
function markerState(file: string, mark: string): "reachable" | "unreachable" | "absent" {
  const text = readText(file);
  if (text === null) return "absent";
  const at = text.indexOf(mark);
  if (at < 0) return "absent";
  return terminalExitLine(text.slice(0, at)) ? "unreachable" : "reachable";
}

function realish(p: string): string {
  try { return realpathSync.native(p); } catch { return resolve(p); }
}

export function isInside(parent: string, child: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? realish(p).toLowerCase() : realish(p));
  const rel = relative(norm(parent), norm(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function gitRun(args: string[], cwd: string): { status: number | null; stdout: string } {
  const p = spawnSync("git", args, { cwd, encoding: "utf8", timeout: GIT_ASK_TIMEOUT_MS, env: initiatorChildEnv(), stdio: ["ignore", "pipe", "ignore"] });
  return { status: p.status, stdout: (p.stdout ?? "").trim() };
}

function isPreCommitFrameworkHook(text: string): boolean {
  return /File generated by pre-commit/i.test(text) || /-m\s*pre_commit\b/.test(text) || /^\s*exec\s+pre-commit\b/m.test(text);
}

/** lefthook's config files here, the one to edit first. A TOML or JSON config can't take our YAML
 *  snippet, so there it goes to lefthook's own per-machine file. */
function lefthookConfigs(top: string): string[] {
  const names = ["lefthook.yml", "lefthook.yaml", ".lefthook.yml", ".lefthook.yaml", ".config/lefthook.yml", ".config/lefthook.yaml", "lefthook-local.yml", "lefthook-local.yaml", ".lefthook-local.yml", ".lefthook-local.yaml"];
  const found = names.map((n) => join(top, n)).filter((p) => existsSync(p));
  return found.length ? found : [join(top, "lefthook-local.yml")];
}

/** Whether a YAML config names one of our jobs outside a comment. */
function lefthookHas(file: string, id: string): boolean {
  return new RegExp(`^[^#\\n]*\\b${escapeRe(id)}(?![\\w-])`, "m").test(readText(file) ?? "");
}

interface HookTarget {
  hookName: string;
  /** The file git runs for this hook. */
  hookPath: string;
  manager: HookManagerKind;
  reason?: string;
  /** The file the user edits instead (manager script/config, or the hook itself). */
  ownerFile: string;
}

/** Work out who owns `hookName` in `root` and whether an appended block would run.
 *  `mark` is our block's marker: when an existing block sits BEFORE a trailing
 *  exec/exit it is reachable, so only the text above it is inspected. Read-only. */
function resolveHookTarget(root: string, hookName: string, mark: string): HookTarget {
  const dir = hooksDir(root);
  // `git rev-parse --git-path hooks` returns a path relative to the repo in a
  // normal checkout, but an ABSOLUTE one inside a linked worktree (the shared
  // hooks dir). isAbsolute() handles both POSIX (/…) and Windows (C:\… / C:/…);
  // a bare startsWith("/") misfired on Windows worktrees → a doubled junk path.
  const abs = isAbsolute(dir) ? dir : join(root, dir);
  const hookPath = join(abs, hookName);
  const slashed = abs.replace(/\\/g, "/").replace(/\/+$/, "");

  const huskyH = readText(join(abs, "h"));
  if (slashed.endsWith(".husky/_") || (huskyH !== null && /husky/.test(huskyH))) {
    return {
      hookName, hookPath, manager: "husky", ownerFile: join(dirname(abs), hookName),
      reason: "husky v9 runs every hook through .husky/_/h, which exits before any appended line (and regenerates .husky/_ on install)",
    };
  }

  const common = gitCommonDir(root);
  const insideGitDir = common !== "" && isInside(common, abs);
  if (insideGitDir && huskyWaits(root)) {
    return {
      hookName, hookPath, manager: "husky", ownerFile: join(root, ".husky", hookName),
      reason: "husky takes over Git's hooks at the next install of this project's packages",
    };
  }
  if (!insideGitDir) {
    const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
    if (top && isInside(top, abs)) {
      const rel = relative(realish(top), realish(abs)).replace(/\\/g, "/") || ".";
      const tracked = gitRun(["ls-files", "--", rel], top).stdout !== "";
      // Not yet committed but not ignored either: the next `git add -A` would commit it.
      // No answer (null: git was stopped) counts as committable, so no hook lands in a shared folder on a guess.
      const ignored = gitRun(["check-ignore", "-q", "--", `${rel}/${hookName}`], top).status;
      const committable = tracked || ignored === 1 || ignored === null;
      if (committable) {
        const legacy = basename(abs) === ".husky";
        return {
          hookName, hookPath, ownerFile: hookPath,
          manager: legacy ? "husky-legacy" : "tracked-hooks-path",
          reason: `${rel}/ is ${tracked ? "tracked by git" : "inside the work tree and not ignored"}${legacy ? " (husky ≤8)" : ""} — Hunch will not write this machine's CLI path into a committed hook`,
        };
      }
    }
  }

  const text = readText(hookPath);
  if (text !== null && isPreCommitFrameworkHook(text)) {
    const config = /--config=(\S+?)["')\s]/.exec(text)?.[1] ?? ".pre-commit-config.yaml";
    const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout || root;
    return {
      hookName, hookPath, manager: "pre-commit", ownerFile: isAbsolute(config) ? config : join(top, config),
      reason: `the pre-commit framework generated ${hookName}; it ends in exec, so an appended block never runs (and \`pre-commit install\` rewrites the file)`,
    };
  }
  // A block an earlier release appended still runs until lefthook rewrites the file: keep it current.
  if (text !== null && !text.includes(mark) && /lefthook"?\s+run\s/.test(text)) {
    const configs = lefthookConfigs(gitRun(["rev-parse", "--show-toplevel"], root).stdout || root);
    return {
      hookName, hookPath, manager: "lefthook", ownerFile: configs.find((f) => lefthookHas(f, preCommitId(mark))) ?? configs[0]!,
      reason: `lefthook generated ${hookName} and rewrites it on every \`lefthook install\``,
    };
  }
  const language = text === null ? null : foreignHookLanguage(text);
  if (language) {
    return { hookName, hookPath, manager: "not-shell", ownerFile: hookPath, reason: `your ${hookName} hook is ${language}, and Hunch's shell lines would break it` };
  }
  if (text !== null) {
    const at = text.indexOf(mark);
    const terminal = terminalExitLine(at >= 0 ? text.slice(0, at) : text);
    if (terminal) {
      return {
        hookName, hookPath, manager: "exec-exit", ownerFile: hookPath,
        reason: `${hookName} ends in \`${terminal}\`, so a block after it never runs`,
      };
    }
  }
  return { hookName, hookPath, manager: "none", ownerFile: hookPath };
}

/** A project with husky whose packages are not installed here yet: hooks written now would be left behind. */
function huskyWaits(root: string): boolean {
  if (!existsSync(join(root, ".husky"))) return false;
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { devDependencies?: Record<string, unknown>; dependencies?: Record<string, unknown> };
    return "husky" in { ...pkg.dependencies, ...pkg.devDependencies };
  } catch { return false; }
}

/** Stable id per managed block in a hook manager's config (detection + snippet). */
function preCommitId(mark: string): string {
  return ({
    [MARK]: "hunch-post-commit",
    [PRE_MARK]: "hunch-pre-commit",
    [GROUNDING_MERGE_MARK]: "hunch-post-merge-grounding",
    [REPAIR_MERGE_MARK]: "hunch-post-merge-repair-provenance",
    [CHECKOUT_MARK]: "hunch-post-checkout",
  } as Record<string, string>)[mark] ?? "hunch";
}

type BlockState = "installed" | "unreachable" | "stale" | "missing";

/** The result of inspecting the command a managed block actually runs (issue #315). */
export type HookInvocationHealth =
  | { ok: true; invocation: string }
  | { ok: false; invocation: string; reason: string };

const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=\S*$/;
const UNQUOTED_META = /[;|&$`<>()]/;
const LAUNCHER_EXT = /\.(?:exe|cmd|bat|ps1)$/;
const HUNCH_ENTRY = /\/cli\/index\.(?:js|ts)$/;

/** Split an invocation into simple shell words. Hunch writes its own paths with
 *  JSON.stringify, so a double-quoted token decodes with JSON.parse. Anything a
 *  shell would treat as more than a plain command (metacharacters, expansions,
 *  an unterminated quote) yields null — we refuse to guess. */
function shellWords(s: string): string[] | null {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"' || c === "'") {
      const end = s.indexOf(c, i + 1);
      if (end < 0) return null;
      const raw = s.slice(i, end + 1);
      if (c === '"') {
        if (/[$`]/.test(raw)) return null;
        try { out.push(JSON.parse(raw) as string); } catch { return null; }
      } else out.push(raw.slice(1, -1));
      i = end + 1;
      continue;
    }
    let j = i;
    while (j < s.length && !/\s/.test(s[j]!)) j++;
    const word = s.slice(i, j);
    if (UNQUOTED_META.test(word)) return null;
    out.push(word);
    i = j;
  }
  return out;
}

/** The launcher's own name: last path segment, lower-cased, without a Windows
 *  executable extension — so `/usr/local/bin/hunch`, `hunch.cmd` and `hunch` all match. */
function base(tok: string): string {
  return (tok.split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(LAUNCHER_EXT, "");
}

function isAbs(tok: string): boolean {
  return isAbsolute(tok) || /^[A-Za-z]:[\\/]/.test(tok);
}

function isPathish(tok: string): boolean {
  return tok.includes("/") || tok.includes("\\") || isAbs(tok);
}

function pathExists(tok: string, root: string): boolean {
  // A hand-written hook may spell this machine's install as `~/…`; the shell
  // expands it, so we must too before asking the filesystem.
  const path = tok === "~" ? homedir() : tok.startsWith("~/") ? join(homedir(), tok.slice(2)) : tok;
  return existsSync(isAbs(path) ? path : resolve(root, path));
}

const NOT_OURS = "not a command Hunch writes";
const GONE = "does not exist";

/** The files a command can't do without: the Node and the Hunch it names by full path. */
export function programFiles(invocation: string): string[] {
  return (shellWords(invocation) ?? []).filter(isAbs);
}

/** Whether the command in front of a managed block's subcommand is a Hunch
 *  launcher that could actually run (issue #315): a block whose command was
 *  hand-edited into something else, or whose absolute node/CLI path no longer
 *  exists after a reinstall, is present but dead. `command` is the text BEFORE
 *  the subcommand; env assignments and a leading `(` belong to the block's own
 *  shape and are stripped. Never spawns anything, never touches the network. */
export function hookInvocationHealth(command: string, root: string): HookInvocationHealth {
  let rest = command.trim().replace(/^\(\s*/, "");
  for (;;) {
    const m = /^(\S+)\s+/.exec(rest);
    if (!m || !ENV_ASSIGN.test(m[1]!)) break;
    rest = rest.slice(m[0].length);
  }
  const invocation = rest.trim();
  const bad = (reason: string): HookInvocationHealth => ({ ok: false, invocation, reason });
  const toks = shellWords(invocation);
  if (toks === null || toks.length === 0) return bad(NOT_OURS);

  const [head, ...rest2] = toks as [string, ...string[]];
  const missing = (tok: string) => `${tok} ${GONE}`;
  // `<runtime> <script…>`: every non-flag token after the runtime is a script
  // path (`<node> <cli>`, or tsx's `<node> <tsx> <cli>`) — a runtime flag like
  // `--no-warnings` is not a path, but a runtime with no script at all is not ours.
  const runtime = (): HookInvocationHealth => {
    if (isPathish(head) && !pathExists(head, root)) return bad(missing(head));
    const scripts = rest2.filter((t) => !t.startsWith("-"));
    if (scripts.length === 0) return bad(NOT_OURS);
    const gone = scripts.find((t) => !pathExists(t, root));
    return gone === undefined ? { ok: true, invocation } : bad(missing(gone));
  };
  switch (base(head)) {
    case "hunch":
      if (rest2.length > 0) return bad(NOT_OURS);
      if (isPathish(head) && !pathExists(head, root)) return bad(missing(head));
      return { ok: true, invocation };
    case "node":
      return rest2.length === 0 ? bad(NOT_OURS) : runtime();
    case "npx":
    case "pnpm":
    case "yarn":
    case "bunx":
    case "npm":
    case "env": {
      // A package runner in front of the launcher: `npx -y --package=…@x.y.z hunch`
      // (PORTABLE_HOOK_INVOCATION), `npx hunch`, and the shapes users adapt the
      // snippet into by hand (`pnpm exec hunch`, `yarn run hunch`, `npm exec --
      // hunch`, `env X=1 hunch`). What the runner would resolve is never verified —
      // doing so would mean a network install — so only the launcher it ends in is read.
      const args = rest2.filter((t) => !t.startsWith("-"));
      const last = args.at(-1);
      if (last !== undefined && (base(last) === "hunch" || /^@davesheffer\/hunch(?:@\S+)?$/.test(last))) return { ok: true, invocation };
      const tsx = args.indexOf("tsx");
      if (tsx >= 0 && args.length === tsx + 2) {
        return pathExists(args[tsx + 1]!, root) ? { ok: true, invocation } : bad(missing(args[tsx + 1]!));
      }
      return bad(NOT_OURS);
    }
    default:
      // `resolveInvocation` writes process.execPath, which is not always named
      // `node` (Debian's `nodejs`, a version-suffixed binary). Any other runtime
      // is ours only as an absolute path running Hunch's own CLI entry — else
      // `hunch init` would rewrite the same block and doctor would call it stale forever.
      return isAbs(head) && rest2.length > 0 && HUNCH_ENTRY.test(rest2.at(-1)!.replace(/\\/g, "/")) ? runtime() : bad(NOT_OURS);
  }
}

/** The command each managed block runs, keyed by mark. Resolved inside a
 *  function (like `preCommitId`) because the marks are declared further down. */
function blockSubcommand(mark: string): { re: RegExp; words: string } {
  return ({
    [MARK]: { re: /(?:^|\s)sync\s+--from-hook\b/, words: "sync --from-hook" },
    [PRE_MARK]: { re: /(?:^|\s)check\s+--staged\b/, words: "check --staged" },
    [GROUNDING_MERGE_MARK]: { re: /(?:^|\s)grounding\s+--refresh\b/, words: "grounding --refresh" },
    [REPAIR_MERGE_MARK]: { re: /(?:^|\s)repair-provenance\b/, words: "repair-provenance" },
    [CHECKOUT_MARK]: { re: /(?:^|\s)workspaces\s+snapshot\b/, words: "workspaces snapshot" },
  } as Record<string, { re: RegExp; words: string }>)[mark] ?? { re: /(?:^|\s)hunch\b/, words: "hunch" };
}

/** Hunch's OWN option flags a block's command line may carry after the
 *  subcommand — the ones `hunch init` decides from its options, so a regenerated
 *  block silently drops any the re-run does not ask for again. Fixed set, in a
 *  stable order; anything else on the line is not ours to report. */
const BLOCK_FLAGS = ["--private", "--commit", "--strict"] as const;

function blockFlags(line: string): string[] {
  return BLOCK_FLAGS.filter((f) => new RegExp(`(?:^|\\s)${escapeRe(f)}(?=\\s|$)`).test(line));
}

/** The flags a freshly BUILT block carries, read the way `inspectBlock` reads an
 *  installed one: per command line, only from the text after the subcommand. A
 *  whole-block scan would count a flag that is merely part of the launcher path
 *  (a Hunch installed under `…/opt --strict x/…`), and so miss a real downgrade.
 *
 *  With `liveRoot`, only lines whose launcher works are read — for an INSTALLED
 *  block's text, where a dead hand-kept line's `--commit` was never in effect
 *  and carrying it into a rebuild would switch it on. */
function builtFlags(blk: string, mark: string, liveRoot?: string): string[] {
  const { re } = blockSubcommand(mark);
  const found = new Set<string>();
  for (const line of normalizeEol(blk).split("\n")) {
    if (line.trim().startsWith("#")) continue;
    const m = re.exec(line);
    if (!m) continue;
    if (liveRoot !== undefined && !hookInvocationHealth(line.slice(0, m.index), liveRoot).ok) continue;
    for (const f of blockFlags(line.slice(m.index))) found.add(f);
  }
  return BLOCK_FLAGS.filter((f) => found.has(f));
}

/** The text of `mark`'s block in `cur` (which must contain `mark`): through its
 *  closing marker, or — when that is missing — up to the next Hunch marker line,
 *  so another block's command further down is never read as this block's. */
function ownBlockText(cur: string, mark: string, blockRe: RegExp): string {
  const m = blockRe.exec(cur);
  if (m) return m[0];
  const lines = cur.slice(cur.indexOf(mark)).split("\n");
  const stop = lines.findIndex((l, i) => i > 0 && /^# (?:<<<|>>>) hunch /.test(l));
  return (stop < 0 ? lines : lines.slice(0, stop)).join("\n");
}

/** A block's health plus Hunch's own option flags the reported line carried
 *  after the subcommand (an intersection: the health stays a discriminated union). */
type BlockInspection = HookInvocationHealth & { flags: string[] };

/** Inspect the command inside `mark`'s block in `file`: the block body is the
 *  lines between the mark and the closing marker. A block may legitimately carry
 *  several command lines (or a hand-added one); any working line makes it live. */
function inspectBlock(file: string, mark: string, root: string): BlockInspection {
  const { re, words } = blockSubcommand(mark);
  const text = readText(file) ?? "";
  const at = text.indexOf(mark);
  const body = at < 0 ? [] : normalizeEol(text.slice(at)).split("\n").slice(1);
  let first: BlockInspection | null = null;
  for (const line of body) {
    if (/^# <<< hunch /.test(line)) break;
    if (line.trim().startsWith("#")) continue;
    const m = re.exec(line);
    if (!m) continue;
    // Flags belong to the SUBCOMMAND, so they are read from the text after it.
    const health = { ...hookInvocationHealth(line.slice(0, m.index), root), flags: blockFlags(line.slice(m.index)) };
    if (health.ok) return health;
    first ??= health;
  }
  return first ?? { ok: false, invocation: "", reason: `the block has no \`hunch ${words}\` command`, flags: [] };
}

interface BlockInfo {
  state: BlockState;
  /** Where the block's command points (empty when there is no command to read). */
  invocation?: string;
  /** Why a `stale` block's command could never do its job. */
  staleReason?: string;
  /** Hunch's own option flags the block's command carried (see BLOCK_FLAGS). */
  flags?: string[];
  /** The file the block was read from. */
  file: string;
}

/** Whether our block for `mark` is present where git will actually run it AND
 *  its command is a Hunch launcher that exists (issue #315 — a marker alone
 *  proves nothing about what the block does). */
function blockInfo(t: HookTarget, mark: string, root: string): BlockInfo {
  const inHook = markerState(t.hookPath, mark);
  // A reachable marker only earns "installed" once its command checks out.
  const live = (file: string): BlockInfo => {
    const health = inspectBlock(file, mark, root);
    return health.ok
      ? { state: "installed", invocation: health.invocation, flags: health.flags, file }
      : { state: "stale", invocation: health.invocation, staleReason: health.reason, flags: health.flags, file };
  };
  switch (t.manager) {
    case "none":
      return inHook === "reachable" ? live(t.hookPath) : { state: inHook === "unreachable" ? "unreachable" : "missing", file: t.hookPath };
    case "husky":
      if (markerState(t.ownerFile, mark) === "reachable") return live(t.ownerFile);
      if (markerState(t.ownerFile, mark) === "unreachable" || inHook !== "absent") return { state: "unreachable", file: t.hookPath };
      return { state: "missing", file: t.ownerFile };
    case "pre-commit": {
      const config = readText(t.ownerFile);
      // The framework's own config carries the command in its own format; the
      // `id:` is the contract, so it is taken at face value.
      if (config !== null && new RegExp(`\\bid:\\s*["']?${escapeRe(preCommitId(mark))}["']?\\s*$`, "m").test(config)) return { state: "installed", file: t.ownerFile };
      // Migration mode: `pre-commit install` moved the previous hook to <hook>.legacy and runs it first.
      const legacy = `${t.hookPath}.legacy`;
      if (markerState(legacy, mark) === "reachable") return live(legacy);
      return inHook !== "absent" ? { state: "unreachable", file: t.hookPath } : { state: "missing", file: t.ownerFile };
    }
    case "lefthook":
      return { state: lefthookHas(t.ownerFile, preCommitId(mark)) ? "installed" : "missing", file: t.ownerFile };
    case "not-shell":
      return { state: inHook === "absent" ? "missing" : "unreachable", file: t.hookPath };
    default: // husky-legacy, tracked-hooks-path, exec-exit: the hook file itself
      return inHook === "reachable" ? live(t.hookPath) : { state: inHook === "unreachable" ? "unreachable" : "missing", file: t.hookPath };
  }
}

function stripMarkers(blk: string): string {
  return blk.split("\n").filter((l) => !/^# (?:>>>|<<<) hunch /.test(l)).join("\n");
}

/** The hand-applied equivalent of our block, in the manager's own format. */
function snippetFor(t: HookTarget, mark: string, build: BlockBuilder, localInvocation: string): string {
  if (t.manager === "pre-commit") {
    const script = stripMarkers(build(PORTABLE_HOOK_INVOCATION, PRE_COMMIT_CONTEXT));
    return [
      `# under \`repos:\` in ${basename(t.ownerFile)} (and run \`pre-commit install --hook-type ${t.hookName}\`)`,
      "- repo: local",
      "  hooks:",
      `    - id: ${preCommitId(mark)}`,
      `      name: hunch ${t.hookName}`,
      "      entry: sh",
      `      args: ["-c", ${JSON.stringify(script)}]`,
      "      language: system",
      `      stages: [${t.hookName}]`,
      "      always_run: true",
      "      pass_filenames: false",
      // The framework hides what a passing hook says, and warnings pass.
      ...(t.hookName === "pre-commit" ? ["      verbose: true"] : []),
    ].join("\n");
  }
  if (t.manager === "lefthook") {
    return [
      `# under \`${t.hookName}:\` in ${basename(t.ownerFile)}`,
      "  commands:",
      `    ${preCommitId(mark)}:`,
      "      run: |",
      ...stripMarkers(build(PORTABLE_HOOK_INVOCATION, LEFTHOOK_CONTEXT)).split("\n").map((l) => `        ${l}`),
    ].join("\n");
  }
  if (t.manager === "exec-exit") {
    // Untracked local hook: this machine's invocation is fine; placement is the fix.
    return `# insert ABOVE the final exec/exit in ${t.hookName}\n${build(localInvocation, GIT_CONTEXT)}`;
  }
  if (t.manager === "not-shell") {
    const own = `${t.hookName}.own`;
    return `# rename ${t.hookName} to ${own}, then save this as ${t.hookName} (executable)\n#!/bin/sh\n"$(dirname "$0")/${own}" "$@" || exit $?\n${build(localInvocation, GIT_CONTEXT)}`;
  }
  return build(PORTABLE_HOOK_INVOCATION, { ...GIT_CONTEXT, portable: true });
}

/** The repo's worktree tops as `git worktree list --porcelain` reports them:
 *  `linked` is every entry AFTER the first (the first is always the main
 *  worktree, or the bare repo) that is not the bare entry, and `count` is how
 *  many non-bare worktrees the repo has — the number the shared-hooks note
 *  quotes, which must not include a bare repo's phantom entry. `main` is the
 *  first entry when it is a checkout, null when the common dir is bare (no
 *  main checkout exists). Entries are
 *  separated by blank lines and each starts with a `worktree <path>` line.
 *  Read straight from git rather than the workspace ledger: this runs during
 *  `hunch init`, before any ledger exists. */
export function worktreeTops(root: string): { linked: string[]; count: number; main: string | null } {
  const out = gitRun(["worktree", "list", "--porcelain"], root).stdout;
  if (!out) return { linked: [], count: 0, main: null };
  const entries = normalizeEol(out).split(/\n\s*\n/).map((e) => e.split("\n"));
  const parsed = entries
    .map((lines) => ({
      path: lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length) ?? "",
      bare: lines.some((l) => l.trim() === "bare"),
    }))
    .filter((e) => e.path !== "");
  const first = parsed[0];
  return {
    linked: parsed.slice(1).filter((e) => !e.bare).map((e) => e.path),
    count: parsed.filter((e) => !e.bare).length,
    main: first && !first.bare ? first.path : null,
  };
}

/** The LINKED worktree an invocation is bound to — one it can only work from
 *  inside, because some token is an absolute path under it (that worktree's own
 *  node_modules install, its own source checkout) — or null.
 *
 *  "Inside" counts textually OR physically: a node_modules symlinked out of a
 *  worktree still dies with `git worktree remove`, and a path spelled through
 *  the main checkout that realpaths into a worktree is just as bound. A
 *  RELATIVE path token is bound to nothing: the shell resolves it against the
 *  hook's own cwd at run time, which is whichever worktree git is running in,
 *  so it stays correct for all of them. */
function worktreeBound(invocation: string, tops: string[]): string | null {
  const toks = shellWords(invocation);
  if (toks === null) return null;
  const norm = (p: string) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  const textuallyInside = (top: string, tok: string): boolean => {
    const rel = relative(norm(top), norm(tok));
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  };
  for (const top of tops) {
    if (toks.some((t) => isAbs(t) && (textuallyInside(top, t) || isInside(top, t)))) return top;
  }
  return null;
}

/** The (hookName, mark) pairs of every managed block Hunch writes — the sibling
 *  blocks that share one hooks dir, scanned for a working shared launcher.
 *  Resolved inside a function (like `preCommitId`) because the marks are
 *  declared further down. */
function managedBlocks(): [string, string][] {
  return [
    ["post-commit", MARK],
    ["pre-commit", PRE_MARK],
    ["post-merge", GROUNDING_MERGE_MARK],
    ["post-merge", REPAIR_MERGE_MARK],
    ["post-checkout", CHECKOUT_MARK],
  ];
}

/** The repo's existing SHARED invocation to install instead of `invocation`, or
 *  null to go on as normal (issue #316).
 *
 *  Linked worktrees share ONE `<git-common-dir>/hooks` directory. Rebuilding a
 *  block from a path inside a linked worktree therefore re-points the main
 *  checkout's and every sibling worktree's hooks at code that disappears with
 *  `git worktree remove` — leaving all of them dead. So when the repo already
 *  runs a Hunch bound to NO linked worktree, that invocation wins. The gate is
 *  the caller's invocation, not `root`: an install run from the MAIN checkout
 *  with a worktree-bound launcher poisons the shared hooks exactly the same way.
 *
 *  `own: true` means the block for THIS mark already carries it (the caller must
 *  also preserve the flags it carries). Otherwise the answer came from a sibling
 *  block: `hunch index` self-heals a missing post-merge/post-checkout hook and
 *  agents run it from worktrees constantly — a missing block must not become the
 *  way a worktree path gets into the shared hooks while the repo already has a
 *  working shared launcher. */
function sharedInvocationFor(root: string, mark: string, invocation: string, own: BlockInfo): { invocation: string; own: boolean; flags: string[] } | null {
  const tops = worktreeTops(root).linked;
  if (tops.length === 0 || !worktreeBound(invocation, tops)) return null;

  if (own.state === "installed") {
    // A bound invocation always differs from an unbound one, so no separate
    // "did it change?" test is needed to avoid a pointless rewrite.
    return own.invocation && !worktreeBound(own.invocation, tops)
      ? { invocation: own.invocation, own: true, flags: own.flags ?? [] }
      : null;
  }

  for (const [hookName, m] of managedBlocks()) {
    if (m === mark) continue;
    const info = blockInfo(resolveHookTarget(root, hookName, m), m, root);
    if (info.state === "installed" && info.invocation && !worktreeBound(info.invocation, tops)) {
      // A rebuilt block gets its options from the CALLER, so `own.flags` are
      // the ones the old block carried that this run may be dropping — reported
      // (droppedFlags), never restored: restoring one would fabricate a request
      // nobody made.
      return { invocation: info.invocation, own: false, flags: own.flags ?? [] };
    }
  }
  return null;
}

/** The one idempotent install path every Hunch git hook goes through: create the
 *  hook file when there is none; rewrite our own managed block in place when its
 *  invocation moved; otherwise append the block after whatever non-Hunch body the
 *  file already holds, never clobbering it. Each installer used to carry its own
 *  copy of this, and the copies drifted (one forgot to chmod the file on its
 *  update path), hence a single shared implementation.
 *
 *  When a hook manager owns the file, or the block would land after an `exec` /
 *  `exit` that stops it from ever running, nothing is written: the result
 *  carries the snippet for the user to add by hand instead (issue #311). */
function installManagedBlock(root: string, hookName: string, mark: string, end: string, build: BlockBuilder, invocation: string): HookInstall {
  // A linked worktree whose branch predates the opt-out marker shares the main
  // checkout's hooks dir: never re-hook a repository `hunch uninstall` opted out (#488).
  const main = mainWorktreeRoot(root);
  if (isOptedOut(main)) return { path: resolve(root, hooksDir(root), hookName), action: "opted-out", reason: `${join(main, OPT_OUT_FILE)} opts this repository out` };
  const t = resolveHookTarget(root, hookName, mark);
  if (t.manager !== "none") {
    const repaired = t.manager === "not-shell" && repairForeignHooks(root, hookName).length > 0;
    const info = blockInfo(t, mark, root);
    if (info.state === "installed") return { path: t.ownerFile, action: "unchanged", manager: t.manager };
    return {
      path: t.ownerFile,
      action: t.manager === "exec-exit" || t.manager === "not-shell" ? "unreachable" : "managed-elsewhere",
      manager: t.manager,
      // A stale block IS reachable — the manager's file already carries one, it
      // just cannot run. Saying "a hook manager owns this hook" would send the
      // user looking for a block that is right there (issue #315).
      reason: info.state === "stale"
        ? `the Hunch block in ${basename(info.file)} is stale (${info.staleReason ?? "its command is not a Hunch launcher"}) — replace it with the snippet below`
        : repaired ? `${t.reason}; the lines an earlier release put in it are removed` : t.reason,
      snippet: snippetFor(t, mark, build, invocation),
      ...(info.state === "stale" ? { stale: true } : {}),
    };
  }

  // Issue #316: the hooks dir is shared with every linked worktree, so prefer
  // the repo's existing unbound command over a caller path that dies with a
  // worktree. The invocation text comes from blockInfo, i.e. straight out of the block's
  // command line with its quoting intact, and inspectBlock only calls a block
  // healthy when shellWords parsed it into plain words with no shell
  // metacharacters — so re-embedding that exact text in build() is safe.
  const info = blockInfo(t, mark, root);
  const shared = sharedInvocationFor(root, mark, invocation, info);
  const blk = build(shared?.invocation ?? invocation, GIT_CONTEXT);
  // A dead own block rebuilt from a SIBLING's launcher keeps neither its command
  // nor its options; say which options went, so a downgraded strict guard is not
  // the user's to discover later.
  // The local-only provider line is such an option too: a privacy promise that
  // goes must be named, exactly like a flag.
  const hookPath = t.hookPath;
  const cur = existsSync(hookPath) ? readFileSync(hookPath, "utf8") : null;
  const blockRe = new RegExp(`${escapeRe(mark)}[\\s\\S]*?${escapeRe(end)}`);
  const own = cur?.includes(mark) ? ownBlockText(cur, mark, blockRe) : "";
  const lost = shared && !shared.own
    ? [...shared.flags.filter((f) => !builtFlags(blk, mark).includes(f)), ...(LOCAL_ONLY_RE.test(own) && !LOCAL_ONLY_RE.test(blk) ? [LOCAL_ONLY_LABEL] : [])]
    : [];
  const sharedNote = shared ? { sharedInvocation: shared.invocation, ...(lost.length > 0 ? { droppedFlags: lost } : {}) } : {};
  const barred = notWritable(dirname(hookPath));
  if (barred) return { path: hookPath, action: "unreachable", reason: `Git's hooks can't be kept in ${dirname(hookPath)} (${barred})` };

  if (cur === null) {
    writeFileSync(hookPath, `#!/bin/sh\n${blk}\n`);
    chmodSync(hookPath, 0o755);
    return { path: hookPath, action: "created", ...sharedNote };
  }

  if (cur.includes(mark)) {
    const closed = blockRe.test(cur);
    let next = blk;
    let note: Partial<HookInstall> = sharedNote;
    if (shared?.own) {
      // A worktree-local re-run may ADD options to the shared block, never
      // remove them or re-point it: an advisory `hunch init` from a worktree
      // must not silently downgrade the repo's strict pre-commit guard. So the
      // block is rebuilt as the UNION of what it carries and what this run asks
      // for. Refusing the whole write over one omitted option would also discard
      // the one the run DID ask for — a `hunch private` whose --private never
      // lands keeps capturing into the public store behind a ✓ line.
      //
      // What the block carries is read from ALL its WORKING command lines (the
      // options of a hand-added second line are merged in — the line itself is
      // not kept: the block is rebuilt from the template), and the provider line
      // is an option like any flag: a privacy promise is not a re-run's to withdraw.
      const carried = builtFlags(own, mark, root);
      const asked = builtFlags(blk, mark);
      const keepsLocalOnly = LOCAL_ONLY_RE.test(own);
      const kept = [...carried.filter((f) => !asked.includes(f)), ...(keepsLocalOnly && !LOCAL_ONLY_RE.test(blk) ? [LOCAL_ONLY_LABEL] : [])];
      const added = [...asked.filter((f) => !carried.includes(f)), ...(!keepsLocalOnly && LOCAL_ONLY_RE.test(blk) ? [LOCAL_ONLY_LABEL] : [])];
      const keptNote = { ...sharedNote, ...(kept.length > 0 ? { keptFlags: kept } : {}) };
      // Nothing to add: the block stays byte-identical. Rebuilding it anyway would
      // let a re-run that asked for nothing rewrite a line someone shaped by hand
      // (a `--strict || true` softened guard would come back blocking).
      if (added.length === 0) return { path: hookPath, action: "kept-shared", ...keptNote };
      next = build(shared.invocation, GIT_CONTEXT, { flags: carried, localOnly: keepsLocalOnly });
      note = { ...keptNote, addedFlags: added };
    }
    // No closing marker: there is nothing to replace in place, and saying
    // "unchanged" (or "kept") would hide that this run's block never landed.
    if (!closed) {
      return {
        path: hookPath,
        action: "unreachable",
        reason: `the Hunch block in ${basename(hookPath)} has no closing \`${end}\` line, so it cannot be updated in place — replace it with the snippet below`,
        snippet: next,
        stale: true,
        live: true,
      };
    }
    const updated = cur.replace(blockRe, () => next);
    if (updated === cur) return { path: hookPath, action: "unchanged", ...sharedNote };
    writeFileSync(hookPath, updated);
    chmodSync(hookPath, 0o755);
    return { path: hookPath, action: "updated", ...note };
  }

  const appended = cur.endsWith("\n") ? `${cur}${blk}\n` : `${cur}\n${blk}\n`;
  writeFileSync(hookPath, appended);
  chmodSync(hookPath, 0o755);
  return { path: hookPath, action: "appended", ...sharedNote };
}

/** Why no hook can be put into `dir` (`core.hooksPath=/dev/null` switches hooks off), or null. */
function notWritable(dir: string): string | null {
  try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); return statSync(dir).isDirectory() ? null : "not a folder"; }
  catch (e) { return (e as NodeJS.ErrnoException).code ?? "not writable"; }
}

/** True when `root` is a checkout of Hunch's OWN source tree (its own
 *  package.json declares this exact package name), not merely a project that
 *  depends on Hunch — the same detection `hunch update` already uses to
 *  refuse running inside this repo (src/cli/update.ts). */
function isHunchRepoRoot(root: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { name?: unknown };
    return pkg.name === HUNCH_PACKAGE_NAME;
  } catch {
    return false;
  }
}

/** For a doc-regenerating hook (post-commit's `sync`, post-merge's grounding
 *  refresh) installed inside Hunch's own checkout, force the invocation to
 *  that checkout's own in-tree build; every other project keeps the passed
 *  invocation unchanged. Without this, the hook bakes in whatever build the
 *  INSTALLING process happened to be running (a stale/newer global install,
 *  npx, another checkout) — which then regenerates CLAUDE.md/AGENTS.md/etc.
 *  from a DIFFERENT generator than this checkout's own, silently drifting the
 *  committed docs out of sync (caught only by a doc-freshness test).
 *
 *  Anchored to the MAIN worktree, not `root` itself: the hook FILE this
 *  produces is the one `hooksDir` resolves to, shared across every linked
 *  worktree of the repo, but `root` is merely whichever worktree happened to
 *  run the install — often an ephemeral one under an agent-worktree workflow.
 *  Baking in a linked worktree's own path would silently break every OTHER
 *  worktree's shared hook the moment that one is `git worktree remove`d.
 *
 *  Existence-checked rather than assumed: a Hunch-named checkout that ships
 *  no `src/` (a sparse checkout, or one built from the published tarball —
 *  `dist/**` only) would otherwise get a hook block that silently no-ops
 *  forever (it's wrapped `|| true`) — the exact invisible-staleness failure
 *  this override exists to close, just moved one step. */
function selfBuildInvocation(root: string, invocation: string): string {
  const main = mainWorktreeRoot(root);
  if (!isHunchRepoRoot(main)) return invocation;
  const entry = join(main, "src", "cli", "index.ts");
  const tsx = join(main, "node_modules", "tsx", "dist", "cli.mjs");
  if (!existsSync(entry) || !existsSync(tsx)) return invocation;
  // process.execPath against tsx's own cli.mjs, not a bare `npx tsx`: a GUI git
  // client or non-interactive shell commonly lacks nvm's npx/tsx on PATH — the
  // same reason resolveInvocation's installed/dist branches avoid a bare `node`
  // (src/cli/invocation.ts).
  return `${JSON.stringify(process.execPath)} ${JSON.stringify(tsx)} ${JSON.stringify(entry)}`;
}

export function installPostCommitHook(root: string, invocation: string, opts: { private?: boolean; commit?: boolean; localOnly?: boolean } = {}): HookInstall {
  // Resolve shared invocation/flags before selecting the in-tree generator.
  // Rewriting the caller first hides that it came from a linked worktree.
  return installManagedBlock(root, "post-commit", MARK, ENDMARK, (inv, ctx, keep) => block(ctx.portable ? inv : selfBuildInvocation(root, inv), opts, keep), invocation);
}

const PRE_MARK = "# >>> hunch pre-commit (constraint guard) >>>";
const PRE_END = "# <<< hunch pre-commit <<<";

/** Install a pre-commit constraint guard (DESIGN §4 enforcement). Advisory by
 *  default (prints invariants in scope, never blocks); pass strict to fail the
 *  commit — but even strict only fails on a DIRECT, high-confidence, non-stale
 *  blocking invariant (see strictgate.ts), so it's safe on a shared repo.
 *  Preserves any existing pre-commit hook. */
export function installPreCommitHook(root: string, invocation: string, strict = false): HookInstall {
  const build: BlockBuilder = (inv, ctx, keep) => {
    const on = strict || keep?.flags.includes("--strict");
    // One process for both: the check stages the waiting records too, once it lets the commit through.
    const cmd = `${inv} check --staged${on ? " --strict" : ""}`;
    // auto_commit "next-commit", where the check didn't get to it: stage the held .hunch/ files. The shell checks
    // the mode and the held list itself (hooks run at the worktree root), so no process is spawned
    // in any other mode or with nothing held, and it can never fail the commit.
    const fold = `if [ -z "$HUNCH_FOLDED$HUNCH_SYNC" ] && [ -f .hunch-cache/held-captures.json ] && grep -q '"next-commit"' .hunch/config.json 2>/dev/null; then ${inv} fold-held --quiet || true; fi`;
    // git takes the hook's last status as its answer, so a check above that failed without an
    // `exit` still has to stop the commit. `! :` fails without tripping `set -e` mid-file.
    const alone = ctx.checkoutType !== GIT_CONTEXT.checkoutType; // a manager's config runs it by itself
    // The Node or the Hunch this names may be gone after an upgrade. That is no broken rule: the
    // commit goes through, and the next session points the hook at what is there.
    const needs = programFiles(inv), there = needs.map((f) => `[ -e ${JSON.stringify(f)} ]`).join(" && ");
    const run = [...(on ? [`${cmd} || exit $?`, "HUNCH_FOLDED=1"] : [`${cmd} && HUNCH_FOLDED=1 || true`]), "unset HUNCH_WITH_HELD", fold];
    return [PRE_MARK, ...(alone ? [] : ["hunch_before=$?"]), `if ${SET_UP_HERE_SH}; then`, ...(there ? [`if ${there}; then`] : []), "export HUNCH_WITH_HELD=1", ...run,
      ...(there ? ["else", '  echo "Hunch did not check this commit: the Node or the Hunch its hook runs is gone. Your next assistant session or \\`hunch init\\` repairs that." >&2', "fi"] : []), "fi", ...(alone ? [] : ['[ "$hunch_before" -eq 0 ] || ! :']), PRE_END].join("\n");
  };
  return installManagedBlock(root, "pre-commit", PRE_MARK, PRE_END, build, invocation);
}

// The original grounding marker is kept unchanged for backward compatibility, so an
// existing grounding block is still found and updated in place.
const GROUNDING_MERGE_MARK = "# >>> hunch post-merge >>>";
const GROUNDING_MERGE_END = "# <<< hunch post-merge <<<";
// The repair-provenance block gets a SEPARATE marker so the two blocks never collide
// in one post-merge file and each can be created, updated or removed on its own.
const REPAIR_MERGE_MARK = "# >>> hunch post-merge (repair-provenance) >>>";
const REPAIR_MERGE_END = "# <<< hunch post-merge (repair-provenance) <<<";

function groundingMergeBlock(invocation: string): string {
  return [
    GROUNDING_MERGE_MARK,
    `if [ -z "$HUNCH_SYNC" ] && ${SET_UP_HERE_SH}; then`,
    "  if ! git diff --quiet ORIG_HEAD HEAD -- .hunch 2>/dev/null; then",
    `    ( HUNCH_SYNC=1 ${invocation} grounding --refresh 2>/dev/null || true )`,
    "  fi",
    "fi",
    GROUNDING_MERGE_END,
  ].join("\n");
}

function repairProvenanceMergeBlock(invocation: string): string {
  return [
    REPAIR_MERGE_MARK,
    `if [ -z "$HUNCH_MERGE_SYNC" ] && ${SET_UP_HERE_SH}; then`,
    "  export HUNCH_MERGE_SYNC=1",
    // Detect-and-queue only, never --apply: the file-overlap match is not strong
    // enough to trust an unattended write to shared memory. A human confirms the
    // queue (.hunch/pending-commit-repairs.json) with `repair-provenance --apply`.
    `  ( ${invocation} repair-provenance --from-hook --quiet || true ) >/dev/null 2>&1 </dev/null &`,
    "fi",
    REPAIR_MERGE_END,
  ].join("\n");
}

/** Rank used to pick ONE HookInstall action out of two independent sub-installs
 *  into the same file. "created" (the file itself is new) outranks "appended" /
 *  "updated" (an existing file
 *  changed), which outrank "unchanged". Non-writing results are handled before
 *  ranking (they must never be masked by a sibling's success). */
const ACTION_RANK: Record<HookInstall["action"], number> = { created: 3, appended: 2, updated: 2, unchanged: 1, "kept-shared": 1, "managed-elsewhere": 0, unreachable: 0, "opted-out": 0 };

const writes = (h: HookInstall): boolean => h.action !== "managed-elsewhere" && h.action !== "unreachable" && h.action !== "opted-out";

/** Install the post-merge hook. It carries two independently managed blocks:
 *  - grounding: when a merge brought in memory, takes back what an older branch moved and
 *    updates the local rule files. It leaves the committed grounding docs alone, so the
 *    checkout stays clean after a merge.
 *    Guarded by HUNCH_SYNC, runs in the foreground, never fails the merge.
 *  - repair: detects a decision's commit provenance being orphaned by a
 *    squash-merge (including a fast-forward from `git pull`) and queues the match
 *    for `hunch repair-provenance --apply`. Guarded by HUNCH_MERGE_SYNC, runs in
 *    the background.
 *  Each block is keyed by its own marker pair, so a re-run updates only its own
 *  block, and a hook that has only one half gets the other appended, not clobbered. */
export function installPostMergeHook(root: string, invocation: string): HookInstall {
  // Only the grounding half regenerates committed docs; repair-provenance writes
  // no docs (it only queues a match for a human to confirm), so it keeps the
  // passed invocation unchanged — see selfBuildInvocation.
  const grounding = installManagedBlock(root, "post-merge", GROUNDING_MERGE_MARK, GROUNDING_MERGE_END, (inv, ctx) => groundingMergeBlock(ctx.portable ? inv : selfBuildInvocation(root, inv)), invocation);
  const repair = installManagedBlock(root, "post-merge", REPAIR_MERGE_MARK, REPAIR_MERGE_END, repairProvenanceMergeBlock, invocation);
  if (grounding.action === "opted-out") return grounding;
  if (!writes(grounding) && !writes(repair)) {
    if (!grounding.snippet) return grounding;
    return { ...grounding, snippet: `${grounding.snippet}\n${stripComment(repair.snippet ?? "", grounding.manager)}` };
  }
  if (!writes(grounding)) return grounding;
  if (!writes(repair)) return repair;
  const picked = ACTION_RANK[repair.action] >= ACTION_RANK[grounding.action] ? repair : grounding;
  const other = picked === repair ? grounding : repair;
  // Either half may be the one that kept the repo's shared invocation (issue
  // #316); the ranking above can pick the other one. Carry the shared-hook facts
  // over so the CLI line stays true about what the file now runs.
  return {
    ...picked,
    ...(picked.sharedInvocation ?? other.sharedInvocation ? { sharedInvocation: picked.sharedInvocation ?? other.sharedInvocation } : {}),
    ...(picked.keptFlags ?? other.keptFlags ? { keptFlags: picked.keptFlags ?? other.keptFlags } : {}),
    ...(picked.droppedFlags ?? other.droppedFlags ? { droppedFlags: picked.droppedFlags ?? other.droppedFlags } : {}),
  };
}

/** When two snippets for the same file are joined, drop the second's leading
 *  instruction comment (the first already says where it goes). */
function stripComment(snippet: string, manager: HookManagerKind | undefined): string {
  // The shell wrapper around a foreign hook stands once; the second block follows it.
  if (manager === "not-shell") return snippet.split("\n").slice(3).join("\n");
  // One `commands:` key holds both.
  if (manager === "lefthook") return snippet.split("\n").slice(2).join("\n");
  if (manager !== "pre-commit" && manager !== "exec-exit") return snippet;
  return snippet.split("\n").filter((l, i) => !(i === 0 && l.startsWith("# "))).join("\n");
}

const CHECKOUT_MARK = "# >>> hunch post-checkout (workspace ledger) >>>";
const CHECKOUT_END = "# <<< hunch post-checkout (workspace ledger) <<<";

/** post-checkout is where branches and worktrees actually change (`git checkout`,
 *  `git switch`, `git worktree add`). git passes `$3 = 1` for a branch checkout and `0`
 *  for a file checkout; only the former can change the ledger. Constant argv (nothing
 *  from repository content), HUNCH_SYNC-guarded, backgrounded, offline. */
function checkoutBlock(invocation: string, ctx: BlockContext = GIT_CONTEXT): string {
  return [
    CHECKOUT_MARK,
    `if [ -z "$HUNCH_SYNC" ] && [ "${ctx.checkoutType}" = "1" ] && ${SET_UP_HERE_SH}; then`,
    // Records that wait for a commit of the branch just left. Put aside before git returns, so that
    // the next `git add -A` can't meet them here.
    `  if grep -q '\\.json"' .hunch-cache/held-captures.json 2>/dev/null; then ${invocation} fold-held --stow >/dev/null 2>&1 || true; fi`,
    `  ( HUNCH_SYNC=1 ${invocation} workspaces snapshot --quiet || true ) >/dev/null 2>&1 </dev/null &`,
    `elif [ -z "$HUNCH_SYNC" ] && [ "${ctx.checkoutType}" = "1" ] && grep -q '\\.json"' .hunch-cache/held-captures.json 2>/dev/null; then`,
    `  ${invocation} fold-held --stow >/dev/null 2>&1 || true`,
    "fi",
    CHECKOUT_END,
  ].join("\n");
}

export function installPostCheckoutHook(root: string, invocation: string): HookInstall {
  return installManagedBlock(root, "post-checkout", CHECKOUT_MARK, CHECKOUT_END, checkoutBlock, invocation);
}

export type HookState = BlockState;
export interface HookReportEntry {
  state: HookState;
  manager: HookManagerKind;
  /** The file where the block lives (or should live). */
  path: string;
  /** Why an `unreachable` block never runs, or why a `stale` one could not work. */
  reason?: string;
  /** Where the hook points: the distinct invocations of its marks' blocks. */
  invocation?: string;
  /** Hunch's own option flags the hook's blocks carry (`--private`, `--commit`,
   *  `--strict`) — what a plain `hunch init` re-run would drop. Omitted when none. */
  flags?: string[];
}
export interface HookReport {
  postCommit: HookReportEntry;
  preCommit: HookReportEntry;
  postMerge: HookReportEntry;
  postCheckout: HookReportEntry;
}

function reportEntry(root: string, hookName: string, marks: string[]): HookReportEntry {
  const states = marks.map((mark) => {
    const t = resolveHookTarget(root, hookName, mark);
    return { t, ...blockInfo(t, mark, root) };
  });
  const unreachable = states.find((s) => s.state === "unreachable");
  const stale = states.find((s) => s.state === "stale");
  // A dead block outranks a stale one, which outranks a missing one: each is a
  // stronger statement about why this hook is not doing its job.
  const pick = unreachable ?? stale ?? states.find((s) => s.state === "missing") ?? states[0];
  if (!pick) throw new Error("reportEntry needs at least one marker");
  const state: HookState = unreachable ? "unreachable" : stale ? "stale" : states.every((s) => s.state === "installed") ? "installed" : "missing";
  const invocation = [...new Set(states.map((s) => s.invocation).filter((i): i is string => !!i))].join(" · ");
  // Union across the hook's marks, in BLOCK_FLAGS order — a hook is re-installed
  // as a whole, so a flag on any of its blocks is one a bare re-run would drop.
  const flags = BLOCK_FLAGS.filter((f) => states.some((s) => s.flags?.includes(f)));
  return {
    state,
    manager: pick.t.manager,
    path: state === "unreachable" && pick.t.manager !== "husky" ? pick.t.hookPath : state === "stale" ? pick.file : pick.t.ownerFile,
    ...(state === "unreachable" ? { reason: pick.t.reason } : state === "stale" ? { reason: pick.staleReason } : {}),
    ...(invocation ? { invocation } : {}),
    ...(flags.length ? { flags } : {}),
  };
}

/** Read-only diagnostic (used by `hunch doctor`): each managed hook's state —
 *  `installed` (present where git will run it, running a Hunch launcher that
 *  exists), `unreachable` (present, but after an exec/exit or in a
 *  manager-owned file git never reaches), `stale` (present where git runs it,
 *  but its command is not a working Hunch launcher — issue #315), or
 *  `missing`. postMerge requires BOTH halves (grounding-refresh and
 *  repair-provenance) — a repo carrying only one is a partial install, same as
 *  `installPostMergeHook` self-healing it. Never writes anything. */
export function hookReport(root: string): HookReport {
  return {
    postCommit: reportEntry(root, "post-commit", [MARK]),
    preCommit: reportEntry(root, "pre-commit", [PRE_MARK]),
    postMerge: reportEntry(root, "post-merge", [GROUNDING_MERGE_MARK, REPAIR_MERGE_MARK]),
    postCheckout: reportEntry(root, "post-checkout", [CHECKOUT_MARK]),
  };
}

/** Under `auto_commit: "next-commit"`: whether the pre-commit hook git runs lacks the
 *  `fold-held` line (or there is no pre-commit hook at all), so held records would never fold. */
export function preCommitFoldMissing(root: string): boolean {
  try {
    const t = resolveHookTarget(root, "pre-commit", PRE_MARK);
    if (blockInfo(t, PRE_MARK, root).state === "stale") return true;
    const text = [t.ownerFile, t.hookPath].map((p) => (existsSync(p) ? readText(p) : null)).filter((x): x is string => x !== null).join("\n");
    return !/\bfold-held\b/.test(text);
  } catch { return false; }
}

/** Whether the post-commit hook here settles the real index after a commit of chosen files. */
export function takesPartialFold(root: string): boolean {
  try {
    const t = resolveHookTarget(root, "post-commit", MARK);
    return blockInfo(t, MARK, root).state === "installed" && [t.ownerFile, t.hookPath].some((p) => readText(p)?.includes(PARTIAL_FOLD));
  } catch { return false; }
}

/** Whether someone softened a strict guard by hand, so that it only reminds. */
export function strictGuardSoftened(file: string): boolean {
  return /--strict\s*\|\|\s*true\b/.test(readText(file) ?? "");
}

/** Boolean view of `hookReport`: a hook counts as installed only when its
 *  managed block is present where git will actually run it AND the command
 *  inside it is a Hunch launcher that exists. An unreachable block (issue #311)
 *  and a stale one (issue #315) are both NOT installed. */
export function hookStatus(root: string): { postCommit: boolean; preCommit: boolean; postMerge: boolean; postCheckout: boolean } {
  const r = hookReport(root);
  return {
    postCommit: r.postCommit.state === "installed",
    preCommit: r.preCommit.state === "installed",
    postMerge: r.postMerge.state === "installed",
    postCheckout: r.postCheckout.state === "installed",
  };
}

/** One git hook file `hunch uninstall` would change. `next === null` deletes the
 *  file (only a shebang was left); a `reason` means nothing is edited and the
 *  user removes the block by hand. */
export interface HookRemoval {
  path: string;
  hookName: string;
  next?: string | null;
  reason?: string;
}

/** Plan the removal of every Hunch-managed block from the hooks git runs (#449).
 *  Read-only. Only a hook file Hunch itself writes (manager "none", or an
 *  exec/exit file whose block it appended) is edited, and only a block with both
 *  markers; a hook manager's file, a tracked hooks dir, or an unclosed block is
 *  reported instead — the same lines Hunch refuses to write on install. */
export function planHookRemoval(root: string): HookRemoval[] {
  const ends: Record<string, string> = {
    [MARK]: ENDMARK, [PRE_MARK]: PRE_END, [GROUNDING_MERGE_MARK]: GROUNDING_MERGE_END,
    [REPAIR_MERGE_MARK]: REPAIR_MERGE_END, [CHECKOUT_MARK]: CHECKOUT_END,
  };
  const byHook = new Map<string, string[]>();
  for (const [hookName, mark] of managedBlocks()) byHook.set(hookName, [...(byHook.get(hookName) ?? []), mark]);
  const out: HookRemoval[] = [];
  for (const [hookName, marks] of byHook) {
    const t = resolveHookTarget(root, hookName, marks[0]!);
    if (t.manager !== "none" && t.manager !== "exec-exit" && t.manager !== "not-shell") {
      const owner = readText(t.ownerFile);
      const inConfig = t.manager === "pre-commit" || t.manager === "lefthook"; // those carry an id, not our markers
      if (owner !== null && marks.some((m) => owner.includes(m) || (inConfig && owner.includes(preCommitId(m))))) {
        out.push({ path: t.ownerFile, hookName, reason: `${t.manager} owns this hook; remove the Hunch block from it by hand` });
      }
      continue;
    }
    const cur = readText(t.hookPath);
    if (cur === null || !marks.some((m) => cur.includes(m))) continue;
    let next = cur;
    let damaged = false;
    for (const mark of marks) {
      if (!next.includes(mark)) continue;
      const m = new RegExp(`${escapeRe(mark)}[\\s\\S]*?${escapeRe(ends[mark]!)}`).exec(next);
      if (!m) { damaged = true; continue; }
      const end = m.index + m[0].length;
      next = next.slice(0, m.index) + next.slice(end + eolLengthAt(next, end));
    }
    if (damaged) {
      out.push({ path: t.hookPath, hookName, reason: "a Hunch block here has no closing marker; remove it by hand" });
      continue;
    }
    const body = normalizeEol(next).split("\n").filter((l, i) => !(i === 0 && l.startsWith("#!")));
    out.push({ path: t.hookPath, hookName, next: body.every((l) => l.trim() === "") ? null : next });
  }
  return out;
}

/** Take Hunch's shell lines back out of hooks in another language, where an earlier release put
 *  them and so broke every commit. Returns what was repaired. */
function repairForeignHooks(root: string, only?: string): string[] {
  const repaired: string[] = [];
  for (const h of planHookRemoval(root)) {
    const language = foreignHookLanguage(readText(h.path) ?? "");
    if (!language || !h.next || (only !== undefined && h.hookName !== only)) continue;
    writeFileSync(h.path, h.next);
    repaired.push(`${h.hookName} (it is ${language}: took out the lines that broke it; \`hunch init\` prints how to add them)`);
  }
  return repaired;
}

/** The hooks folder when it is neither this clone's nor inside this checkout: `core.hooksPath`
 *  points at one that other repositories use too. */
export function machineHooksDir(root: string): string | null {
  const dir = resolve(root, hooksDir(root));
  const common = gitCommonDir(root);
  const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
  return common && top && !isInside(common, dir) && !isInside(top, dir) ? dir : null;
}

/** Said by every setup command that writes hooks there. */
export function machineHooksLine(root: string): string[] {
  const dir = machineHooksDir(root);
  return dir ? [`  ⚠ your git hooks folder (core.hooksPath: ${dir}) is shared with other repositories; Hunch's hooks there do nothing in one where Hunch isn't set up`] : [];
}

/** Doctor lines for where each installed/stale hook points (issue #315): hooks
 *  sharing one invocation share one line, and a line whose invocation is not the
 *  Hunch currently running says so. Informational — a hook may legitimately
 *  point at a different install. Pure; the caller adds indentation and dim(). */
export function hookInvocationLines(report: HookReport, running: string): string[] {
  const named = ([["post-commit", report.postCommit], ["post-merge", report.postMerge], ["pre-commit", report.preCommit], ["post-checkout", report.postCheckout]] as const)
    .filter(([, e]) => e.invocation && (e.state === "installed" || e.state === "stale"));
  const grouped = new Map<string, string[]>();
  for (const [name, e] of named) grouped.set(e.invocation!, [...(grouped.get(e.invocation!) ?? []), name]);
  return [...grouped].map(([inv, names]) =>
    `${names.join(", ")} → ${inv}${running && inv !== running ? ` (differs from the running Hunch: ${running})` : ""}`);
}

const KEPT_HOW = " — to change its options, re-run `hunch init` with a Hunch that is not inside a linked worktree (a global install, or the main checkout's)";

/** CLI lines for one install result: the usual ✓ line when the block is in a
 *  file git runs, otherwise a warning with the reason and the snippet to add to
 *  the manager's own file. */
export function formatHookInstall(root: string, label: string, h: HookInstall, detail = ""): string[] {
  // kept-shared deliberately drops `detail`: it describes the options this run
  // ASKED for, and a run that asked for FEWER than the shared block carries (an
  // advisory re-run of a strict guard) would describe a block that is not there
  // (issue #316).
  if (h.action === "kept-shared") {
    const flags = h.keptFlags?.length ? ` with ${h.keptFlags.join(" ")}` : "";
    // The block kept options this run did not ask for, so the way to remove them
    // is the one thing worth saying next.
    const how = h.keptFlags?.length ? KEPT_HOW : "";
    return [`  ✓ ${label} kept — the shared hook keeps running ${h.sharedInvocation}${flags} (not re-pointed at this worktree)${how}`];
  }
  if (h.action === "opted-out") return [`  - ${label} skipped — ${h.reason}`];
  if (writes(h)) {
    // A union write (issue #316). Once an option was KEPT, `detail` — which
    // describes only what this run asked for — is no longer the truth about the
    // block: an "advisory" detail beside a kept --strict contradicts itself.
    const opts = [h.addedFlags?.length ? `added ${h.addedFlags.join(" ")}` : "", h.keptFlags?.length ? `kept its existing ${h.keptFlags.join(" ")}` : ""].filter(Boolean).join(", ");
    const union = opts ? ` — ${opts} (a worktree re-run adds options, never removes them)${h.keptFlags?.length ? KEPT_HOW : ""}` : "";
    const said = h.keptFlags?.length ? "" : detail;
    const lost = h.droppedFlags?.length ? ` — the previous block's ${h.droppedFlags.join(" ")} was not carried over; re-run with the option to restore it` : "";
    if (h.sharedInvocation) return [`  ✓ ${label} ${h.action}${said} — runs the repo's shared Hunch (${h.sharedInvocation}), not this worktree's${union}${lost}`];
    return [`  ✓ ${label} ${h.action}${detail}${lost}`];
  }
  const shown = isInside(root, h.path) ? relative(realish(root), realish(h.path)).replace(/\\/g, "/") : h.path;
  return [
    `  ⚠ ${label} NOT ${h.live ? "updated" : "installed"} — ${h.reason ?? "a hook manager owns this hook"}`,
    // A stale block is already there and the reason said to replace it; anything
    // else is missing and has to be added.
    ...(h.snippet ? [`    ${h.stale ? "replace the Hunch block in" : "add this to"} ${shown} yourself:`, ...h.snippet.split("\n").map((l) => `      ${l}`)] : []),
  ];
}

/** The closing line `hunch init` prints about the SHARED hooks dir (issue #316).
 *  Setup used to claim "sharing the repo's hooks + memory" unconditionally —
 *  true of memory, but the hooks dir is genuinely shared, so a block pointing
 *  inside a linked worktree dies for every checkout when that worktree goes.
 *
 *  The verdict is read from what the shared blocks ACTUALLY run, not from this
 *  run's actions: a second `hunch init` writes nothing yet the hooks are just as
 *  broken, and the main checkout — which never used to get a note at all — is
 *  where the user can most easily fix it. `installs` only decides between the
 *  healthy variants. `[]` when the repo has no linked worktree. Read-only. */
export function sharedHooksNote(root: string, installs: HookInstall[]): string[] {
  const { linked, count } = worktreeTops(root);
  if (linked.length === 0) return [];
  const d = hooksDir(root);
  const dir = isAbsolute(d) ? d : join(root, d);

  // A hooks dir is shared when git resolves it inside the COMMON dir, or points
  // outside this checkout entirely. A relative `core.hooksPath` (husky's
  // `.husky/_`) resolves per checkout, so it is this worktree's alone.
  const common = gitCommonDir(root);
  const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
  const dirShared = (common !== "" && isInside(common, dir)) || (top !== "" && !isInside(top, dir));

  if (dirShared) {
    const bound: string[] = [];
    const tops = new Set<string>();
    for (const [hookName, m] of managedBlocks()) {
      const info = blockInfo(resolveHookTarget(root, hookName, m), m, root);
      const at = info.invocation ? worktreeBound(info.invocation, linked) : null;
      if (!at) continue;
      tops.add(at);
      if (!bound.includes(hookName)) bound.push(hookName);
    }
    if (bound.length > 0) {
      const one = bound.length === 1;
      // Several blocks may be bound to different worktrees; naming the first one
      // is enough to find the problem, and the plural says there are more.
      const where = tops.size > 1 ? `linked worktrees (${[...tops][0]})` : `a linked worktree (${[...tops][0]})`;
      return [`  ⚠ shared hooks dir (${dir}) — ${bound.join(", ")} run${one ? "s" : ""} Hunch from inside ${where}; removing that worktree breaks ${one ? "it" : "them"} for every checkout of this repo — install Hunch globally or in the main checkout, then re-run \`hunch init\` with it to re-point ${one ? "it" : "them"}`];
    }
  }

  if (!isLinkedWorktree(root)) return [];
  const wrote = installs.some((h) => writes(h));
  if (!dirShared || !wrote) return ["  ✓ linked worktree — sharing the repo's memory"];
  if (installs.some((h) => h.sharedInvocation)) {
    return [`  ✓ linked worktree — sharing the repo's memory; the hooks dir is shared by ${count} worktrees (${dir}) and keeps running the repo's Hunch, not this worktree's`];
  }
  return [`  ✓ linked worktree — sharing the repo's hooks + memory (hooks dir is shared by ${count} worktrees: ${dir})`];
}

/** Bring the git hooks this clone already has to this release: rewrite each managed block, keep
 *  its options, and re-point one that is pinned to an old copy (npx's cache, or an exact
 *  version). A hook that runs an installed Hunch keeps that command: updating the install
 *  updated it. Never adds a hook that is not there, and leaves a hand-softened strict guard, a
 *  hook manager's file and a linked worktree's shared hooks alone. Returns what changed. */
export function refreshGitHooks(root: string, invocation: string): string[] {
  const changed = repairForeignHooks(root);
  if (isLinkedWorktree(root)) return changed;
  const report = hookReport(root);
  const run = (entry: HookReportEntry): string | null => {
    // npm cleans its cache, and an upgrade takes the old Node away: such a hook is dead, and ours to point anew.
    const gone = entry.state === "stale" && (entry.reason?.endsWith(GONE) ?? false);
    if ((entry.state !== "installed" && !gone) || entry.manager !== "none") return null;
    if (gone) return invocation;
    if (!entry.invocation || entry.invocation.includes(" · ")) return invocation;
    return /[\\/]_npx[\\/]|@davesheffer\/hunch@\d/.test(entry.invocation) ? invocation : entry.invocation;
  };
  const has = (entry: HookReportEntry, flag: string): boolean => entry.flags?.includes(flag) ?? false;
  const text = (entry: HookReportEntry): string => readText(entry.path) ?? "";
  const done = (name: string, h: HookInstall): void => { if (h.action === "updated") changed.push(name); };
  const pc = run(report.postCommit), pre = run(report.preCommit), pm = run(report.postMerge), co = run(report.postCheckout);
  if (pc) done("post-commit", installPostCommitHook(root, pc, { private: has(report.postCommit, "--private"), commit: has(report.postCommit, "--commit"), localOnly: LOCAL_ONLY_RE.test(text(report.postCommit)) }));
  if (pre && !strictGuardSoftened(report.preCommit.path)) done("pre-commit", installPreCommitHook(root, pre, has(report.preCommit, "--strict")));
  if (pm) done("post-merge", installPostMergeHook(root, pm));
  if (co) done("post-checkout", installPostCheckoutHook(root, co));
  return changed;
}
