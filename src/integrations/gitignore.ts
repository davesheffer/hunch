/**
 * Ensure the project's .gitignore excludes Hunch's DERIVED runtime artifacts: the
 * SQLite index (rebuilt from the committed .hunch/*.json source of truth) and the
 * atomic-write temp files. Without this the MCP server's constant index writes
 * leave the working tree perpetually dirty, which blocks branch switches, pulls,
 * and rebases. The .hunch/*.json graph itself stays TRACKED — only the regenerable
 * index is ignored.
 *
 * Idempotent + merge-safe (con_8460b6770f): appends a single marked block and
 * never rewrites the user's existing entries. Once the block exists, re-running
 * brings ONLY the content between its markers up to the current entry list (so a
 * block written by an older release gains entries added later) and is otherwise
 * byte-identical; everything outside the markers is left untouched.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, lstatSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { writeFileAtomic } from "../core/io.js";
import { lineContent } from "../core/eol.js";
import { memoryPolicy, memoryPolicyProblem, parseConfigText, readConfig } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { isSetUpHere } from "./setUpHere.js";
import { gitCommonDir, gitTrackedPaths, gitUntrackCached, isGitRepoRoot } from "../extractors/git.js";

const MARK = "# >>> hunch (derived runtime index — regenerable from .hunch/*.json) >>>";
const END = "# <<< hunch <<<";
const ENTRIES = [
  ".hunch/*.sqlite",
  ".hunch/*.sqlite-shm",
  ".hunch/*.sqlite-wal",
  ".hunch/*.sqlite-journal",
  ".hunch/**/*.tmp*",
  // Hunch's own locks, and the claim taken while clearing a stale one. Held while it writes.
  ".hunch/write.lock",
  ".hunch/write.lock.reclaim",
  ".hunch/.hunch-commit.lock",
  ".hunch/**/.rmw-lock/",
  ".hunch/**/.rmw-lock.reclaim",
  ".hunch-cache/",
  // Per-machine private-overlay pointer written by `hunch private` (holds the local
  // path to the private store) — never committed.
  ".hunch/local.json",
  // The strict hook's append-only catch-log: clone-local, never a memory record.
  ".hunch/events.log",
  // The post-merge hook's clone-local queue of unconfirmed provenance repairs —
  // never committed; cleared by `hunch repair-provenance --apply`.
  ".hunch/pending-commit-repairs.json",
  // Tombstones for matches rejected via `--drop` — clone-local, never committed.
  ".hunch/dropped-commit-repairs.json",
  // `hunch derive-rules --propose` drafts awaiting human review — clone-local, never committed.
  ".hunch/pending-doc-rules.json",
  // This person's list of words that must not be published: publishing it would publish them.
  ".hunch/publication.local.json",
  // A local PRIVATE overlay store (HUNCH_PRIVATE_DIR) for sensitive memory — never
  // committed. This is the conventional in-repo path; point the env elsewhere for a
  // fully separate private repo.
  ".hunch-private/",
];

// `hunch private --migrate` makes the repo CODE-ONLY: the engineering-memory tree
// (one curated subdir per kind) moves to a private overlay and must stop being
// published here. The derived index + pointer are already covered by the block
// above; this is a SEPARATE marked block so re-running `private` doesn't have to
// re-touch the block above, and so the two concerns read clearly in the file.
const MEM_MARK = "# >>> hunch private-only (engineering memory kept in a private overlay; not published here) >>>";
const MEM_END = "# <<< hunch private-only <<<";
// Every ENTITY_KINDS directory (src/core/types.ts) must be listed here — guarded by
// test/gitignore.test.ts — plus the non-entity Constitution/ledger directories.
const MEM_ENTRIES = [
  ".hunch/decisions/",
  ".hunch/bugs/",
  ".hunch/constraints/",
  ".hunch/components/",
  ".hunch/resources/",
  ".hunch/conventions/",
  ".hunch/workspaces/",
  ".hunch/thoughts/",
  ".hunch/evidence/",
  ".hunch/corpora/",
  ".hunch/policies/",
  ".hunch/proofs/",
  ".hunch/plans/",
  ".hunch/dispositions/",
  ".hunch/shadow/",
  ".hunch/symbols/",
  ".hunch/edges/",
  ".hunch/runbooks/",
  ".hunch/findings/",
  ".hunch/tasks/",
  // imported designs with a person's answers (core/hld.ts); .hunch/locks.json stays: CI checks it
  ".hunch/hld/",
  // nuryel.state/1 record kinds (state facets)
  ".hunch/receipts/",
  ".hunch/commitments/",
  ".hunch/derived/",
  ".hunch/entities/",
  ".hunch/relationships/",
  // nuryel.state/1 per-scope change ledgers (subscribe stream + idempotency table)
  ".hunch/changes/",
];

// `index: "local"` in .hunch/config.json (#740): the derived code graph stays out of git and
// every clone rebuilds its own. A separate block, so a repository opts in to exactly this.
const IDX_MARK = "# >>> hunch local index (derived code graph; every clone rebuilds it) >>>";
const IDX_END = "# <<< hunch local index <<<";
const IDX_ENTRIES = [".hunch/symbols/", ".hunch/edges/"];

/** A question to git that hangs (a stuck filesystem) must not hold its caller. */
export const GIT_ASK_TIMEOUT_MS = 5000;

// The same entries for this clone, in the git dir's info/exclude: .gitignore leaves with its branch,
// while the files stay on disk and Git would offer them for commit on a branch without Hunch.
const CLONE_MARK = "# >>> hunch (this machine's files, kept out of every branch) >>>";
const CLONE_END = "# <<< hunch <<<";

export interface GitignoreResult {
  path: string;
  /** `updated` = an existing managed block was brought up to the current entry list. */
  action: "created" | "appended" | "updated" | "unchanged";
  /** Entries this call newly wrote into the managed block (empty when unchanged). */
  added: string[];
}

function pathIsWithin(path: string, parent: string): boolean {
  const rel = relative(parent, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Defense in depth for integration files written automatically after a clone.
 * Refuse symlinks, directories/devices, and hard links; require the canonical
 * target to be the expected top-level file inside the canonical repository root. */
export function assertSafeTopLevelConfigFile(root: string, name: string): string {
  const lexicalRoot = resolve(root);
  const rootStat = lstatSync(lexicalRoot);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`refusing to write integration config through unsafe repository root: ${root}`);
  }
  if (name !== ".gitignore" && name !== ".gitattributes") {
    throw new Error(`refusing unexpected integration config path: ${name}`);
  }
  const canonicalRoot = realpathSync(lexicalRoot);
  const path = join(lexicalRoot, name);
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return path;
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1) {
    throw new Error(`refusing to write unsafe integration config: ${path}`);
  }
  const canonicalPath = realpathSync(path);
  if (!pathIsWithin(canonicalPath, canonicalRoot) || canonicalPath !== join(canonicalRoot, name)) {
    throw new Error(`refusing integration config outside repository root: ${path}`);
  }
  return path;
}

interface BlockSpan { start: number; end: number; inner: string[] }

const cleanLine = (line: string): string => lineContent(line).trim();

/** Locate a managed block as whole lines: the marker line and the FIRST end-marker
 *  line after it. `null` when either is missing — a hand-damaged block is never
 *  guessed at (con_8460b6770f). Indices are into `text.split("\n")`, whose items
 *  keep a trailing `\r` in a CRLF file. */
function findBlock(lines: string[], mark: string, end: string): BlockSpan | null {
  const start = lines.findIndex((l) => cleanLine(l) === mark);
  if (start < 0) return null;
  const stop = lines.findIndex((l, i) => i > start && cleanLine(l) === end);
  if (stop < 0) return null;
  return { start, end: stop, inner: lines.slice(start + 1, stop).map(cleanLine).filter(Boolean) };
}

/** Rewrite ONLY the lines between an existing block's markers to the current entry
 *  list, keeping the file's line-ending style and every byte outside the markers.
 *  No write (byte-identical) when the block is already current. */
function upgradeBlock(root: string, path: string, cur: string, mark: string, entries: string[], end: string): GitignoreResult {
  const lines = cur.split("\n");
  const span = findBlock(lines, mark, end);
  if (!span) return { path, action: "unchanged", added: [] };
  const cr = lines[span.start]!.endsWith("\r") ? "\r" : "";
  const endCr = lines[span.end]!.endsWith("\r") ? "\r" : "";
  const replacement = [mark + cr, ...entries.map((e) => e + cr), end + endCr];
  const next = [...lines.slice(0, span.start), ...replacement, ...lines.slice(span.end + 1)].join("\n");
  if (next === cur) return { path, action: "unchanged", added: [] };
  const had = new Set(span.inner);
  assertSafeTopLevelConfigFile(root, ".gitignore");
  writeFileAtomic(path, next);
  return { path, action: "updated", added: entries.filter((e) => !had.has(e)) };
}

/** Idempotent + merge-safe write of one marked block (con_8460b6770f): never
 *  rewrites the user's entries outside the markers. A present block is upgraded in
 *  place to the current entry list; an absent one is appended unless the user's own
 *  lines already cover every entry. Re-running on a current file is a no-op. */
function appendBlock(root: string, mark: string, entries: string[], end: string, upgrade = true): GitignoreResult {
  const path = assertSafeTopLevelConfigFile(root, ".gitignore");
  if (!existsSync(path)) {
    assertSafeTopLevelConfigFile(root, ".gitignore");
    writeFileAtomic(path, [mark, ...entries, end].join("\n") + "\n");
    return { path, action: "created", added: [...entries] };
  }
  const cur = readFileSync(path, "utf8");
  if (cur.includes(mark)) { // already managed
    return upgrade ? upgradeBlock(root, path, cur, mark, entries, end) : { path, action: "unchanged", added: [] };
  }
  // Already covered by the user's OWN entries (e.g. a hand-written, commented
  // section listing the same patterns)? Don't append a redundant managed block —
  // that would leave two copies of every ignore. Keep the .gitignore clean.
  const lines = new Set(cur.split("\n").map(cleanLine));
  if (entries.every((e) => lines.has(e))) return { path, action: "unchanged", added: [] };
  const eol = cur.includes("\r\n") ? "\r\n" : "\n";
  const gap = cur.endsWith("\n") || cur.length === 0 ? "" : eol;
  assertSafeTopLevelConfigFile(root, ".gitignore");
  writeFileAtomic(path, `${cur}${gap}${[mark, ...entries, end].join(eol)}${eol}`);
  return { path, action: "appended", added: [...entries] };
}

/** `upgradeExisting: false` only adds a missing block and never rewrites a present
 *  one — for `hunch index`, which also runs in CI and release gates where rewriting
 *  a tracked .gitignore would dirty the checkout. Setup and repair commands upgrade.
 *  Where the project keeps its code graph out of git, the graph's lines are committed here too:
 *  this clone's own exclude file says nothing to the next clone. */
export function ensureGitignore(root: string, opts: { upgradeExisting?: boolean } = {}): GitignoreResult {
  const upgrade = opts.upgradeExisting ?? true;
  const result = appendBlock(root, MARK, ENTRIES, END, upgrade);
  let graph: GitignoreResult | null = null;
  try {
    if (readConfig(hunchPaths(root)).index === "local" && !["ignored", "kept"].includes(graphIgnore(root))) graph = appendBlock(root, IDX_MARK, IDX_ENTRIES, IDX_END, upgrade);
  } catch { /* unreadable config: nothing says the graph is local */ }
  ensureCloneExclude(root);
  if (!graph || graph.action === "unchanged") return result;
  return { ...result, action: result.action === "unchanged" ? graph.action : result.action };
}

/** Whether an ignore file has a line that brings the code graph back, such as `!.hunch/symbols/`.
 *  Git names no rule for a file inside a folder brought back, so the files are read directly. */
function graphBroughtBack(root: string): boolean {
  const names = (file: string, prefixes: string[]): boolean => {
    let text: string;
    try { text = readFileSync(file, "utf8"); } catch { return false; }
    return text.split("\n").map(cleanLine).some((line) => {
      if (!line.startsWith("!")) return false;
      const pattern = line.slice(1);
      if (/^(\*\*\/)?(symbols|edges)\/?$/.test(pattern)) return true; // no other slash: any depth
      const anchored = pattern.replace(/^\//, "");
      return prefixes.some((prefix) => anchored.startsWith(prefix) && /^(\*\*\/)?(symbols|edges)(\/|$)/.test(anchored.slice(prefix.length)));
    });
  };
  const from = (dir: string): string[] => ["**/.hunch/", `${relative(dir, join(root, ".hunch")).split(sep).join("/")}/`];
  if (names(join(root, ".hunch", ".gitignore"), [""])) return true;
  const exclude = cloneExcludeFile(root);
  if (exclude && names(exclude, from(root))) return true;
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    if (names(join(dir, ".gitignore"), from(dir))) return true;
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return false;
  }
}

/** What git's ignore rules say about the derived code graph. "clone": only Hunch's own lines in this
 *  clone's exclude file, which no other clone has. "kept": a rule that brings it back (`!…`), so
 *  someone wants it committed. "unknown": git didn't answer. */
export function graphIgnore(root: string): "ignored" | "clone" | "kept" | "none" | "unknown" {
  const graph = IDX_ENTRIES.map((dir) => `${dir}index.json`);
  const neighbour = ".hunch/hunch-probe/index.json";
  const asked = spawnSync("git", ["check-ignore", "-z", "-v", "--no-index", "--stdin"], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS, input: [...graph, neighbour].map((path) => `${path}\0`).join(""),
  });
  if (asked.status !== 0 && asked.status !== 1) return graphBroughtBack(root) ? "kept" : "unknown";
  // Four fields a path: source, line, pattern, path. A path no rule names is left out.
  const fields = (asked.stdout ?? "").split("\0");
  const byPath = new Map<string, { source: string; pattern: string }>();
  for (let i = 0; i + 3 < fields.length; i += 4) byPath.set(fields[i + 3]!, { source: fields[i]!, pattern: fields[i + 2]! });
  const rules = graph.flatMap((path) => byPath.get(path) ?? []);
  if (rules.some((rule) => rule.pattern.startsWith("!"))) return "kept";
  if (rules.length < graph.length) {
    if (graphBroughtBack(root)) return "kept";
    // `.hunch/*` with `!.hunch/symbols/`: git names no rule for a file in a folder brought back, but
    // the folder next to it is hidden.
    const beside = byPath.get(neighbour);
    return beside && !beside.pattern.startsWith("!") ? "kept" : "none";
  }
  return rules.some((rule) => !/(^|[\\/])\.gitignore$/.test(rule.source) && IDX_ENTRIES.includes(rule.pattern)) ? "clone" : "ignored";
}

/** The clone's exclude file: shared by its worktrees, never committed. "" where `root` is not the
 *  top of a checkout. A linked file (dotfiles) is edited where it lives. */
export function cloneExcludeFile(root: string): string {
  if (!existsSync(join(root, ".git"))) return "";
  const common = gitCommonDir(root);
  if (!common) return "";
  const file = join(common, "info", "exclude");
  try { return realpathSync(file); } catch { return file; }
}

/** Keep Hunch's local files out of commits on every branch and worktree of this clone. The code
 *  graph and an unpublished memory tree join in when this checkout keeps them out of Git, and stay
 *  until a checkout that has Hunch says otherwise. `more`: files written on this machine only, which
 *  stay once named. Best effort: it never fails its caller. */
export function ensureCloneExclude(root: string, more: readonly string[] = []): void {
  try {
    const file = cloneExcludeFile(root);
    if (!file) return;
    const cur = existsSync(file) ? readFileSync(file, "utf8") : "";
    const lines = cur.split("\n");
    const span = findBlock(lines, CLONE_MARK, CLONE_END);
    if (!span && cur.includes(CLONE_MARK)) return; // damaged by hand: never guessed at
    const paths = hunchPaths(root);
    const wanted = (entries: string[], here: boolean): string[] => {
      if (here) return entries;
      if (!span || !entries.every((e) => span.inner.includes(e))) return [];
      // Still said by another branch, unless this one has Hunch and dropped it.
      return existsSync(paths.config) && !gitTrackedPaths(root, entries).length ? [] : entries;
    };
    let local = false;
    try { local = readConfig(paths).index === "local"; } catch { /* unreadable config: keep what is there */ }
    const named = span?.inner.filter((e) => e.startsWith(".claude/")) ?? [];
    const entries = [...new Set([...ENTRIES, ...named, ...more, ...wanted(IDX_ENTRIES, local), ...wanted(MEM_ENTRIES, memoryIsUnpublished(root))])];
    const block = [CLONE_MARK, ...entries, CLONE_END];
    const next = span
      ? [...lines.slice(0, span.start), ...block, ...lines.slice(span.end + 1)].join("\n")
      : `${cur}${cur === "" || cur.endsWith("\n") ? "" : "\n"}${block.join("\n")}\n`;
    if (next === cur) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, next);
  } catch { /* the branch's own .gitignore still covers it */ }
}

/** The exclude file without Hunch's block, or null when there is none to remove. */
export function stripCloneExclude(root: string): { file: string; remove: () => void } | null {
  const file = cloneExcludeFile(root);
  if (!file || !existsSync(file)) return null;
  const strip = (): string | null => {
    const lines = readFileSync(file, "utf8").split("\n");
    const span = findBlock(lines, CLONE_MARK, CLONE_END);
    return span ? [...lines.slice(0, span.start), ...lines.slice(span.end + 1)].join("\n") : null;
  };
  if (strip() === null) return null;
  return { file, remove: () => {
    const next = strip();
    if (next === "") rmSync(file, { force: true });
    else if (next !== null) writeFileAtomic(file, next);
  } };
}

/** Ignore the engineering-memory tree so a private-migrated repo stays code-only.
 *  The kind subdirs the user's records live in (decisions/, bugs/, …) move to the
 *  private overlay; this stops git from re-publishing them. The `.hunch/` dir, its
 *  manifest, and the local.json pointer are left tracked/managed elsewhere. */
export function ignoreHunchMemory(root: string): GitignoreResult {
  const result = appendBlock(root, MEM_MARK, MEM_ENTRIES, MEM_END);
  ensureCloneExclude(root);
  return result;
}

/** Take that back: records are committed here again. */
export function publishHunchMemory(root: string): void {
  const file = assertSafeTopLevelConfigFile(root, ".gitignore");
  if (existsSync(file)) {
    const lines = readFileSync(file, "utf8").split("\n"), span = findBlock(lines, MEM_MARK, MEM_END);
    if (span) writeFileAtomic(file, [...lines.slice(0, span.start), ...lines.slice(span.end + 1)].join("\n"));
  }
  ensureCloneExclude(root);
}

/** Ignore the derived code graph (`index: "local"`). */
export function ignoreLocalIndex(root: string): GitignoreResult {
  const result = appendBlock(root, IDX_MARK, IDX_ENTRIES, IDX_END);
  ensureCloneExclude(root);
  return result;
}

/** The derived-graph directories a local index keeps out of git (git pathspecs). */
export const LOCAL_INDEX_DIRS = IDX_ENTRIES.map((e) => e.replace(/\/$/, ""));

/** Files no release ever meant to be committed (git pathspecs). */
const LOCAL_FILES = [".hunch/*.sqlite", ".hunch/*.sqlite-shm", ".hunch/*.sqlite-wal", ".hunch/*.sqlite-journal", ".hunch-cache", ".hunch/local.json"];

/** The .hunch memory subdirs un-published by a private migration (git pathspecs). */
export const HUNCH_MEMORY_DIRS = MEM_ENTRIES.map((e) => e.replace(/\/$/, ""));

export interface ManagedGitignoreUpgrade {
  /** The base runtime block, when this repository already has it. */
  base: GitignoreResult | null;
  /** The private-only memory block, when this repository was migrated to an overlay. */
  memory: GitignoreResult | null;
  /** Tracked memory files removed from the git INDEX (the files stay on disk). */
  untracked: string[];
  /** Local files (the index, caches) an earlier release let into a commit: same treatment. */
  derived: string[];
}

/** Bring every EXISTING managed block up to the current entry lists without adding
 *  a block the repository never had (a repair path, not setup). A private-only
 *  block means the repository already declared its memory tree unpublished, so
 *  memory directories that a later release added to that block are also removed
 *  from the git index — never from disk — as `private --migrate` does for the whole
 *  list. */
export function upgradeManagedGitignore(root: string): ManagedGitignoreUpgrade {
  const result: ManagedGitignoreUpgrade = { base: null, memory: null, untracked: [], derived: [] };
  if (isSetUpHere(root)) ensureCloneExclude(root);
  if (isGitRepoRoot(root)) {
    result.derived = gitTrackedPaths(root, LOCAL_FILES);
    gitUntrackCached(root, LOCAL_FILES);
  }
  const path = assertSafeTopLevelConfigFile(root, ".gitignore");
  if (!existsSync(path)) return result;
  if (readFileSync(path, "utf8").includes(MARK)) result.base = ensureGitignore(root);
  if (readFileSync(path, "utf8").includes(MEM_MARK)) {
    result.memory = ignoreHunchMemory(root);
    const dirs = result.memory.added.map((e) => e.replace(/\/$/, ""));
    if (dirs.length && isGitRepoRoot(root)) {
      result.untracked = gitTrackedPaths(root, dirs);
      if (result.untracked.length) gitUntrackCached(root, dirs);
    }
  }
  return result;
}

/** Output lines describing what an upgrade changed; empty when nothing did. */
export function describeGitignoreUpgrade(upgrade: ManagedGitignoreUpgrade): string[] {
  const out: string[] = [];
  if (upgrade.base?.action === "updated") {
    out.push(`.gitignore: Hunch runtime block updated (added ${upgrade.base.added.join(", ") || "nothing; block normalized"})`);
  }
  if (upgrade.memory?.action === "updated") {
    out.push(`.gitignore: private-only memory block updated (added ${upgrade.memory.added.join(", ") || "nothing; block normalized"})`);
  }
  if (upgrade.derived.length) {
    out.push(`removed Hunch's local files from the git index, kept on disk (commit the removal): ${upgrade.derived.join(", ")}`);
  }
  if (upgrade.untracked.length) {
    const shown = upgrade.untracked.slice(0, 5).join(", ") + (upgrade.untracked.length > 5 ? ", ..." : "");
    out.push(`removed ${upgrade.untracked.length} newly ignored memory file(s) from the git index, kept on disk (commit the removal): ${shown}`);
  }
  return out;
}

export interface MemoryIgnoreRule {
  /** Ignore file that holds the rule, as git reports it (e.g. `.gitignore`). */
  source: string;
  /** 1-based line of the rule in `source`. */
  line: number;
  pattern: string;
}

/** The record kinds a clone needs. One probe each: a rule can name a single directory. */
const PROBED_KINDS = ["decisions", "bugs", "constraints", "components", "findings"] as const;

/** Whether line `line` (1-based) of `file` sits inside a block Hunch wrote. */
function inHunchBlock(file: string, line: number): boolean {
  if (!existsSync(file)) return false;
  const lines = readFileSync(file, "utf8").split("\n");
  return ([[MARK, END], [MEM_MARK, MEM_END], [IDX_MARK, IDX_END], [CLONE_MARK, CLONE_END]] as const).some(([mark, end]) => {
    const span = findBlock(lines, mark, end);
    return !!span && line - 1 > span.start && line - 1 < span.end;
  });
}

/** The user's ignore rule that keeps engineering memory out of Git, or null.
 *  A repository that ignores `.hunch/` (or one record directory in it) silently loses
 *  every capture: the records are written, never committed, and gone on a fresh clone.
 *  Git answers, so a global excludes file and `.git/info/exclude` count too. Nothing is
 *  reported for a private-only repository, for a rule inside a block Hunch wrote, or when
 *  the committed memory policy homes decisions in the overlay. Unknown git state yields
 *  null: the caller then says nothing rather than guessing. */
export function memoryIgnoreRule(root: string): MemoryIgnoreRule | null {
  const paths = hunchPaths(root);
  // An unreadable or typo'd policy is unknown (doctor reports it as blocking): readConfig
  // would fall back to defaults and advise un-ignoring memory the policy may home in the overlay.
  if (memoryPolicyProblem(paths) || memoryIsUnpublished(root)) return null;
  const policy = memoryPolicy(readConfig(paths));
  if (policy.home === "overlay" && !policy.publicKinds.has("decisions")) return null;
  const probes = PROBED_KINDS.filter((k) => policy.home !== "overlay" || policy.publicKinds.has(k))
    .map((k) => `.hunch/${k}/probe_0000000000.json`);
  // -z (stdin only): a global excludes path comes back unquoted.
  const r = spawnSync("git", ["check-ignore", "-z", "-v", "--no-index", "--stdin"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS, input: probes.map((p) => `${p}\0`).join("") });
  if (r.error || r.status !== 0) return null;
  const fields = (r.stdout ?? "").split("\0");
  // Git names an ignore file from the top of the repository, which can be above this folder.
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  const base = !top.error && top.status === 0 ? lineContent(top.stdout.replace(/\n$/, "")) : root;
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const rule: MemoryIgnoreRule = { source: fields[i]!, line: Number(fields[i + 1]), pattern: fields[i + 2]! };
    if (rule.pattern && !rule.pattern.startsWith("!") && !inHunchBlock(resolve(base, rule.source), rule.line)) return rule;
  }
  return null;
}

/** Every word a pattern needs to reach Hunch's records or its config. */
const RULE_WORDS = [".hunch", ...PROBED_KINDS, "config", "json"];

/** The ignore file in words this code chose. A folder can be named after a sentence, with or
 *  without spaces, so no folder name is repeated. */
function ruleSource(source: string): string {
  const path = source.replace(/\\/g, "/");
  if (path === ".gitignore") return "`.gitignore`";
  // A linked worktree gets the main checkout's file, by its full path.
  if (path.endsWith(".git/info/exclude")) return "`.git/info/exclude`";
  return !isAbsolute(source) && path.endsWith("/.gitignore") ? "a `.gitignore` in a subfolder" : "an ignore file";
}

/** Where a rule stands and what it says, for a person and for a model's context. The repository
 *  writes both, so the file is described and a pattern is quoted only when it is made of Hunch's
 *  own names and wildcards: anything else can hold a sentence. */
export function ruleReference(rule: MemoryIgnoreRule): string {
  const source = ruleSource(rule.source);
  const line = Number.isInteger(rule.line) && rule.line > 0 && rule.line < 1e7 ? ` line ${rule.line}` : "";
  const plain = /^[\w.*/!]{1,80}$/.test(rule.pattern)
    && (rule.pattern.toLowerCase().match(/\w+/g) ?? []).every((word) => RULE_WORDS.some((known) => known.includes(word)));
  return plain ? `${source}${line} (\`${rule.pattern}\`)` : `${source}${line}`;
}

/** One line telling the user their memory will not reach Git, and how to fix it. */
export function describeMemoryIgnoreRule(rule: MemoryIgnoreRule): string {
  return `${ruleReference(rule)} keeps Hunch's records out of git, so other clones and cloud sessions start with no memory. Remove it, or run \`hunch private\` if that is intended.`;
}

export type PolicyNotCommitted =
  | { reason: "untracked" }
  | { reason: "modified" }
  | { reason: "ignored"; rule: MemoryIgnoreRule; dirIgnored: boolean };

/** The `memory` block of config.json text, or undefined when it has none or cannot be parsed. */
function memoryBlockOf(text: string): unknown {
  try {
    const parsed = parseConfigText(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as { memory?: unknown }).memory : undefined;
  } catch {
    return undefined;
  }
}

/** Why the memory home policy in `.hunch/config.json` is not committed, or null.
 *  The policy is meant to travel with the repository: an untracked or ignored file,
 *  or a policy edit not yet committed, routes only this checkout, while worktrees,
 *  clones and CI use the committed policy (or the default home). Null when there is
 *  no policy, the committed policy matches, or git state is unknown. */
export function policyNotCommitted(root: string): PolicyNotCommitted | null {
  const config = hunchPaths(root).config;
  let working: unknown;
  try { working = existsSync(config) ? memoryBlockOf(readFileSync(config, "utf8")) : undefined; } catch { return null; }
  const file = ".hunch/config.json";
  const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  const tracked = git("ls-files", "--error-unmatch", "--", file);
  if (tracked.error) return null;
  if (tracked.status === 0) {
    // Tracked is not committed: compare the policy, not the file, so an unrelated local
    // edit (firmness) says nothing, while a policy removed here but still committed does.
    // Staged-only in a repo with no commit yet is not committed.
    const head = git("show", `HEAD:./${file}`);
    if (head.error) return null;
    if (head.status !== 0) {
      if (!setsPolicy(working)) return null;
      const hasHead = git("rev-parse", "--verify", "-q", "HEAD");
      if (hasHead.error) return null;
      return hasHead.status === 0 ? { reason: "modified" } : { reason: "untracked" };
    }
    const committed = memoryBlockOf(head.stdout);
    if (!setsPolicy(working) && !setsPolicy(committed)) return null;
    return isDeepStrictEqual(committed, working) ? null : { reason: "modified" };
  }
  if (!setsPolicy(working)) return null;
  // ls-files also fails outside a work tree: only an answer from inside one is trusted.
  const inside = git("rev-parse", "--is-inside-work-tree");
  if (inside.error || inside.status !== 0 || inside.stdout.trim() !== "true") return null;
  // -z (stdin only): the source path comes back unquoted (a core.excludesFile path is otherwise C-quoted).
  const ignored = spawnSync("git", ["check-ignore", "-z", "-v", "--stdin"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS, input: `${file}\0` });
  const [source, line, pattern] = !ignored.error && ignored.status === 0 ? (ignored.stdout ?? "").split("\0") : [];
  if (source && line && pattern && !pattern.startsWith("!")) {
    // A rule that excludes `.hunch` itself cannot be undone by a `!.hunch/config.json` line.
    const dir = git("check-ignore", "-q", "--", ".hunch");
    return { reason: "ignored", rule: { source, line: Number(line), pattern }, dirIgnored: !dir.error && dir.status === 0 };
  }
  return { reason: "untracked" };
}

/** Whether a `memory` block sets anything (home, public_kinds, min_version, a newer key). */
function setsPolicy(memory: unknown): boolean {
  return !!memory && typeof memory === "object" && !Array.isArray(memory) && Object.keys(memory).length > 0;
}

/** One warning line for doctor and `memory-policy status`. */
export function describePolicyNotCommitted(p: PolicyNotCommitted): string {
  const routes = "it routes only this checkout; other checkouts, clones and CI use the committed policy or the default home.";
  if (p.reason === "modified") return `memory policy: ⚠ the policy change in .hunch/config.json is not committed — ${routes} Commit it.`;
  if (p.reason === "untracked") return `memory policy: ⚠ .hunch/config.json is not committed — ${routes} Commit it.`;
  const fix = p.dirIgnored
    ? "add it anyway with `git add -f .hunch/config.json` (a `!` line cannot re-include a file inside an ignored directory)"
    : "re-include it with `!.hunch/config.json`";
  return `memory policy: ⚠ .hunch/config.json is gitignored (${ruleReference(p.rule)}) — ${routes} Commit it: ${fix}.`;
}

/** Whether `.gitignore` carries Hunch's private-only block: `hunch private --migrate` ran here. */
export function memoryIsUnpublished(root: string): boolean {
  try { return !!findBlock(readFileSync(join(root, ".gitignore"), "utf8").split("\n"), MEM_MARK, MEM_END); } catch { return false; }
}

/** Whether `.gitignore` carries Hunch's runtime block: Hunch was set up in this repository,
 *  even in a clone that got no `.hunch/` because another rule ignores all of it. */
export function hasRuntimeBlock(root: string): boolean {
  try { return !!findBlock(readFileSync(join(root, ".gitignore"), "utf8").split("\n"), MARK, END); } catch { return false; }
}

/** `.gitignore` text with every managed Hunch block removed (markers inclusive),
 *  every other byte kept, for `hunch uninstall --purge` (#449). `damaged` when a
 *  marker line has no matching end line: the block is never guessed at. */
export function stripManagedGitignore(text: string): { next: string; damaged: boolean } {
  let lines = text.split("\n");
  let damaged = false;
  for (const [mark, end] of [[MARK, END], [MEM_MARK, MEM_END], [IDX_MARK, IDX_END]] as const) {
    if (!lines.some((l) => cleanLine(l) === mark)) continue;
    const span = findBlock(lines, mark, end);
    if (!span) { damaged = true; continue; }
    lines = [...lines.slice(0, span.start), ...lines.slice(span.end + 1)];
  }
  return { next: lines.join("\n"), damaged };
}
