/**
 * Sibling-worktree overlap: which files THIS machine's other worktrees of the same
 * repository have uncommitted changes in. Two agents in two worktrees that both edit
 * the same file each believe they own it; neither can see the other's work until a
 * merge conflict (or a silent overwrite) says so. Read live from local git only —
 * `git worktree list --porcelain` and one `git status --porcelain` per worktree — with
 * short timeouts, a path cap and an overall deadline. Deterministic, no network, never
 * stored in a record (the ledger's own `dirty` flag stays the persisted fact).
 *
 * The pre-edit hook reads it through {@link cachedSiblingChanges}: a filesystem-only
 * fast path skips every git call for a repository with a single worktree, the other
 * worktrees are scanned concurrently, and the result is cached in the hook cache directory for a few seconds so a burst of edits
 * pays for the git calls once. Advisory only: nothing here can block an edit.
 */
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { foreignRepoEnv } from "./git.js";
import { listWorktrees } from "./workspaces.js";
import { hookCacheDir } from "../core/hookcache.js";
import { writeFileAtomic } from "../core/io.js";

/** Per-worktree `git status` timeout. A worktree that does not answer in time is
 *  reported as unknown (changed: null), never as clean. */
export const STATUS_TIMEOUT_MS = 1500;
/** The same question asked by the ledger view, which is not on an edit's hot path. */
const LEDGER_STATUS_TIMEOUT_MS = 10_000;
/** Changed paths kept per worktree; the count past it is still reported. */
export const MAX_CHANGED_PATHS = 2000;
/** Worktrees scanned at most (the ledger itself holds up to 512). */
export const MAX_SCANNED_WORKTREES = 32;
/** Total wall-clock budget for one scan; worktrees past it are left unknown. */
export const SCAN_DEADLINE_MS = 3000;
/** How long the hook reuses one scan. */
export const OVERLAP_CACHE_TTL_MS = 10_000;

export interface WorktreeChanges {
  path: string;
  branch: string | null;
  head: string;
  /** The worktree `root` lives in. */
  current: boolean;
  /** Repo-relative (POSIX) paths with uncommitted or untracked changes; null when git
   *  could not tell (timed out, path gone, over the deadline). Capped at MAX_CHANGED_PATHS. */
  changed: string[] | null;
  /** Total changed paths (≥ changed.length when capped); null when unknown. */
  count: number | null;
}

export interface SameBranchCheckout { branch: string; paths: string[] }

export interface LocalWorktreeChanges {
  /** Top of the worktree `root` lives in. */
  top: string;
  worktrees: WorktreeChanges[];
  /** One branch checked out in two or more worktrees (`git worktree add --force`):
   *  commits from either silently move the other's HEAD. */
  sameBranch: SameBranchCheckout[];
}

function gitEnv(): NodeJS.ProcessEnv {
  // Read-only: never take the index lock a refreshing `git status` would grab in a
  // worktree another agent is actively using.
  return { ...foreignRepoEnv(process.env), GIT_OPTIONAL_LOCKS: "0" };
}

function real(path: string): string {
  try { return realpathSync(path); } catch { return resolve(path); }
}

/** The checkout top above `start` (the directory holding `.git`) and whether this
 *  repository has any linked worktree. Filesystem only — no git process. null when no
 *  `.git` entry is found. */
export function worktreeLayout(start: string): { top: string; siblings: boolean } | null {
  let dir = resolve(start);
  for (;;) {
    const dotGit = join(dir, ".git");
    let stat;
    try { stat = lstatSync(dotGit); } catch { stat = null; }
    if (stat?.isDirectory()) {
      let entries: string[] = [];
      try { entries = readdirSync(join(dotGit, "worktrees")); } catch { /* no linked worktrees */ }
      return { top: dir, siblings: entries.length > 0 };
    }
    // A `.git` FILE is a linked worktree (or a submodule): the main worktree is a sibling
    // at least. A submodule with no worktrees costs one `git worktree list` and finds none.
    if (stat?.isFile()) return { top: dir, siblings: true };
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** `git status --porcelain -z` → repo-relative paths. A rename/copy contributes both its
 *  destination and its source (the source is the next NUL field). */
export function parsePorcelainZ(out: string): string[] {
  const fields = out.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    if (field.length < 4) continue;
    paths.push(field.slice(3));
    if (/^(?:[RC].|.[RC]) /.test(field) && i + 1 < fields.length && fields[i + 1]) paths.push(fields[++i]!);
  }
  return paths;
}

const STATUS_ARGS = ["status", "--porcelain", "-z", "--untracked-files=all"];
const STATUS_MAX_BUFFER = 16 * 1024 * 1024;
export type Scan = { changed: string[] | null; count: number | null };
const UNKNOWN: Scan = { changed: null, count: null };

function toScan(out: string, cap: number): Scan {
  const all = [...new Set(parsePorcelainZ(out))].sort();
  return { changed: all.slice(0, cap), count: all.length };
}

function changedPaths(path: string, timeout: number, cap: number): Scan {
  if (!existsSync(path)) return UNKNOWN;
  try {
    const out = execFileSync("git", STATUS_ARGS, {
      cwd: path, encoding: "utf8", env: gitEnv(), timeout, maxBuffer: STATUS_MAX_BUFFER, stdio: ["ignore", "pipe", "ignore"], windowsHide: true,
    });
    return toScan(out, cap);
  } catch {
    return UNKNOWN;
  }
}

/** The hook's form: the same `git status`, run concurrently across worktrees so a cold
 *  scan costs about one status call, not one per worktree. */
function changedPathsAsync(path: string, timeout: number, cap: number): Promise<Scan> {
  if (!existsSync(path)) return Promise.resolve(UNKNOWN);
  return new Promise((done) => {
    try {
      const child = execFile("git", STATUS_ARGS, { cwd: path, encoding: "utf8", env: gitEnv(), timeout, maxBuffer: STATUS_MAX_BUFFER, windowsHide: true },
        (error, stdout) => done(error ? UNKNOWN : toScan(stdout, cap)));
      child.stdin?.end();
    } catch {
      done(UNKNOWN);
    }
  });
}

export interface ScanOptions {
  statusTimeoutMs?: number;
  maxPaths?: number;
  maxWorktrees?: number;
  deadlineMs?: number;
  /** Also scan the current worktree (the CLI view needs it for overlap counts; the hook
   *  does not). Default true. */
  includeCurrent?: boolean;
  /** Results of {@link scanWorktreesAsync}, used instead of asking git again. */
  scans?: ReadonlyMap<string, Scan>;
}

/** One `git status` per worktree of the repository at `root`, run side by side, keyed by path.
 *  The ledger needs each worktree's dirty flag AND its changed paths; one after another, twice,
 *  that is most of what the view costs once several agents have a worktree each. */
export async function scanWorktreesAsync(root: string): Promise<Map<string, Scan>> {
  const top = worktreeLayout(root)?.top;
  const found = new Map<string, Scan>();
  if (!top) return found;
  const paths = listWorktrees(top, LEDGER_STATUS_TIMEOUT_MS).filter((w) => !w.prunable).map((w) => w.path);
  const next = async (): Promise<void> => {
    for (let path = paths.shift(); path !== undefined; path = paths.shift()) {
      const scan = await changedPathsAsync(path, LEDGER_STATUS_TIMEOUT_MS, MAX_CHANGED_PATHS);
      if (scan.count !== null) found.set(path, scan);
    }
  };
  await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, next));
  return found;
}

/** This machine's worktrees of the repository at `root`, live, each with its changed
 *  paths. null when `root` is not in a git checkout. */
export function localWorktreeChanges(root: string, opts: ScanOptions = {}): LocalWorktreeChanges | null {
  const layout = worktreeLayout(root);
  if (!layout) return null;
  const top = layout.top;
  const topReal = real(top);
  const timeout = opts.statusTimeoutMs ?? STATUS_TIMEOUT_MS;
  const cap = opts.maxPaths ?? MAX_CHANGED_PATHS;
  const deadline = Date.now() + (opts.deadlineMs ?? SCAN_DEADLINE_MS);
  const includeCurrent = opts.includeCurrent ?? true;
  const listed = layout.siblings ? listWorktrees(top, timeout) : [];
  // A single-worktree repo (or a failed list) is just the current checkout.
  const raw = listed.length ? listed : [{ path: top, head: "", branch: null, locked: false, prunable: false, bare: false }];
  const worktrees: WorktreeChanges[] = [];
  for (const w of raw.slice(0, opts.maxWorktrees ?? MAX_SCANNED_WORKTREES)) {
    const current = real(w.path) === topReal;
    const known = opts.scans?.get(w.path);
    const scan = known ? known : (current && !includeCurrent) || w.prunable || Date.now() > deadline
      ? { changed: null, count: null }
      : changedPaths(w.path, Math.max(1, Math.min(timeout, deadline - Date.now())), cap);
    worktrees.push({ path: w.path, branch: w.branch, head: w.head, current, ...scan });
  }
  const byBranch = new Map<string, string[]>();
  for (const w of listed) {
    if (!w.branch || w.prunable) continue;
    byBranch.set(w.branch, [...(byBranch.get(w.branch) ?? []), w.path]);
  }
  const sameBranch = [...byBranch].filter(([, paths]) => paths.length > 1).map(([branch, paths]) => ({ branch, paths }));
  return { top, worktrees, sameBranch };
}

/** Changed-path overlap between each worktree and the current one (CLI / MCP view). */
export function overlapWithCurrent(changes: LocalWorktreeChanges): Map<string, number | null> {
  const mine = changes.worktrees.find((w) => w.current)?.changed ?? null;
  const mineSet = mine ? new Set(mine) : null;
  const out = new Map<string, number | null>();
  for (const w of changes.worktrees) {
    if (w.current) continue;
    out.set(w.path, mineSet && w.changed ? w.changed.filter((p) => mineSet.has(p)).length : null);
  }
  return out;
}

/** Concurrent `git status` calls at most in one scan. */
const SCAN_CONCURRENCY = 8;

/** Every OTHER worktree of the checkout at `top`, scanned concurrently (bounded). */
async function siblingScanAsync(top: string): Promise<WorktreeChanges[]> {
  const topReal = real(top);
  const others = listWorktrees(top, STATUS_TIMEOUT_MS)
    .filter((w) => real(w.path) !== topReal)
    .slice(0, MAX_SCANNED_WORKTREES);
  const out: WorktreeChanges[] = [];
  for (let i = 0; i < others.length; i += SCAN_CONCURRENCY) {
    const batch = others.slice(i, i + SCAN_CONCURRENCY);
    const scans = await Promise.all(batch.map((w) => (w.prunable ? Promise.resolve(UNKNOWN) : changedPathsAsync(w.path, STATUS_TIMEOUT_MS, MAX_CHANGED_PATHS))));
    batch.forEach((w, j) => out.push({ path: w.path, branch: w.branch, head: w.head, current: false, ...scans[j]! }));
  }
  return out;
}

interface CacheFile { v: 1; at: number; top: string; worktrees: WorktreeChanges[] }

function cacheFile(topReal: string): string {
  return join(hookCacheDir(), `worktrees-${createHash("sha256").update(topReal).digest("hex").slice(0, 16)}.json`);
}

/** The OTHER worktrees' changes for the hook: [] (no git call) when the repository has a
 *  single worktree, otherwise a scan reused for OVERLAP_CACHE_TTL_MS. Never throws. */
export async function cachedSiblingChanges(root: string, opts: { now?: number; ttlMs?: number } = {}): Promise<{ top: string; siblings: WorktreeChanges[] } | null> {
  try {
    const layout = worktreeLayout(root);
    if (!layout) return null;
    if (!layout.siblings) return { top: layout.top, siblings: [] };
    const now = opts.now ?? Date.now();
    const ttl = opts.ttlMs ?? OVERLAP_CACHE_TTL_MS;
    const topReal = real(layout.top);
    const file = cacheFile(topReal);
    try {
      const cached = JSON.parse(readFileSync(file, "utf8")) as CacheFile;
      if (cached?.v === 1 && cached.top === topReal && Array.isArray(cached.worktrees) && now - cached.at >= 0 && now - cached.at < ttl) {
        return { top: layout.top, siblings: cached.worktrees };
      }
    } catch { /* missing or corrupt: rescan */ }
    const siblings = await siblingScanAsync(layout.top);
    try {
      mkdirSync(hookCacheDir(), { recursive: true, mode: 0o700 });
      writeFileAtomic(file, JSON.stringify({ v: 1, at: now, top: topReal, worktrees: siblings } satisfies CacheFile));
    } catch { /* an unwritable cache only costs the next edit a rescan */ }
    return { top: layout.top, siblings };
  } catch {
    return null;
  }
}

const MAX_NAMED = 3;

/** One advisory line when any of `targets` (paths relative to `root`) has uncommitted
 *  changes in a sibling worktree, or null. Exact file match only: a shared directory is
 *  where parallel work normally happens and would warn on nearly every edit.
 *  Kill switch: HUNCH_WORKTREE_OVERLAP=0. */
export async function worktreeOverlapWarning(root: string, targets: readonly string[], opts: { now?: number; ttlMs?: number } = {}): Promise<string | null> {
  if (process.env.HUNCH_WORKTREE_OVERLAP === "0" || !targets.length) return null;
  const sib = await cachedSiblingChanges(root, opts);
  if (!sib || !sib.siblings.length) return null;
  const hits: string[] = [];
  let total = 0;
  for (const target of targets) {
    const rel = relative(sib.top, join(root, target)).split(sep).join("/");
    if (!rel || rel.startsWith("..")) continue;
    for (const w of sib.siblings) {
      if (!w.changed?.includes(rel)) continue;
      total++;
      if (hits.length < MAX_NAMED) hits.push(`${target} in ${w.path} (${w.branch ? `branch ${w.branch}` : `detached ${w.head.slice(0, 10)}`})`);
    }
  }
  if (!total) return null;
  const more = total > hits.length ? ` and ${total - hits.length} more` : "";
  return `Hunch ⚠ worktree overlap: uncommitted changes to ${hits.join("; ")}${more} — another agent or session may be editing the same file; coordinate before overwriting (advisory, not blocking).`;
}
