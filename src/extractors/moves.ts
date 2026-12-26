/** What Git proves about files that moved: the renames of a commit, of the commit being made and of
 *  the work not committed yet, and whether a folder moved as a whole. */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { withoutCaptureLog, writeFileAtomic } from "../core/io.js";
import { included, scopeCovers } from "../core/glob.js";
import { footing, renamesOf, scopeGrowth, type FilesUnder, type MovedWhole, type RenamePair, type ScopeGrowth } from "../core/repair.js";
import type { Constraint } from "../core/types.js";
import type { HunchStore } from "../store/hunchStore.js";
import { commitChanges, earlierPaths, filesUnder, foreignRepoEnv } from "./git.js";
import { gitDirs, headOf } from "./headfile.js";
import { git } from "./landing.js";

/** Renames with the two states they lead from and to. `after` null: the index, as the hook of a commit sees it. */
export interface Moves { renames: RenamePair[]; before: string; after: string | null }

function indexGit(args: string[], root: string, env: NodeJS.ProcessEnv = process.env): string {
  try { return execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, maxBuffer: 64 * 1024 * 1024 }); } catch { return ""; }
}
function pairs(raw: string): RenamePair[] {
  const f = raw.split("\0"), out: RenamePair[] = [];
  for (let i = 0; i + 2 < f.length; i += 3) out.push({ before: f[i + 1]!, after: f[i + 2]! });
  return out;
}
const RENAMES = ["-M", "--diff-filter=R", "--name-status", "-z"];

export const commitMoves = (sha: string, root: string): Moves =>
  ({ renames: renamesOf(commitChanges(sha, root)), before: `${sha}^`, after: sha });
/** What the commit being made renames, read from the index Git gave the hook. */
export const stagedMoves = (root: string): Moves =>
  ({ renames: pairs(indexGit(["diff", "--cached", ...RENAMES, "--no-ext-diff", "HEAD"], root)), before: "HEAD", after: null });

export function movedWhole({ before, after }: Pick<Moves, "before" | "after">, root: string): MovedWhole {
  return (from, to) => filesUnder(from, after, root)?.length === 0 && !!filesUnder(to, before, root)?.every((f) => f.startsWith(`${from}/`));
}

/** The files below a folder before and after these moves. */
export function under({ before, after }: Pick<Moves, "before" | "after">, root: string): FilesUnder {
  const known = new Map<string, string[] | null>();
  return (folder, when) => {
    const key = `${when} ${folder}`;
    if (!known.has(key)) known.set(key, filesUnder(folder, when === "before" ? before : after, root));
    return known.get(key)!;
  };
}

/** Places records name that are not there any more: paths, folders and globs below a folder. */
export function namedButGone(store: HunchStore, root: string): Set<string> {
  const there = new Map<string, boolean>(), out = new Set<string>();
  const look = (entries: readonly string[]): void => {
    for (const e of entries) {
      const at = footing(e);
      if (!at || at.startsWith("private:")) continue;
      if (!there.has(at)) there.set(at, existsSync(join(root, at)));
      if (!there.get(at)) out.add(e);
    }
  };
  for (const d of store.allRecs("decisions")) if (d.status !== "superseded" && d.status !== "rejected") { look(d.related_files); for (const t of d.rejected_tripwires) look(t.scope); }
  for (const c of store.allRecs("constraints")) if (c.status !== "retired") look(c.scope);
  for (const b of store.allRecs("bugs")) look(b.affected_files);
  for (const f of store.allRecs("findings")) if (f.triage !== "resolved" && f.triage !== "stale") look(f.affected_files);
  return out;
}

const MAX_GONE = 1_000;
/** For each of these places, the last commit that took it away, and nothing for one Git never had.
 *  A place asked about before is only looked for in the commits since then. */
export function lastRemovals(gone: readonly string[], root: string): Map<string, string> {
  const at = new Map(gone.slice(0, MAX_GONE).map((e) => [e, footing(e)]));
  if (!at.size) return new Map();
  const file = join(root, ".hunch-cache", "gone.json"), head = headOf(root).sha;
  let known: { head: string; at: Record<string, string> } = { head: "", at: {} };
  try { const raw = JSON.parse(readFileSync(file, "utf8")) as typeof known; if (typeof raw.head === "string" && raw.at && typeof raw.at === "object") known = raw; } catch { /* not asked yet */ }
  const wanted = [...new Set(at.values())];
  if (known.head !== head || wanted.some((p) => known.at[p] === undefined)) {
    const on = !!known.head && (known.head === head || git(["merge-base", known.head, "HEAD"], root).trim() === known.head);
    const found: Record<string, string> = on ? { ...known.at } : {};
    const look = (places: string[], range: string): void => {
      const left = new Set(places);
      if (!left.size) return;
      const log = git(["log", "--diff-filter=D", "--no-renames", "--name-only", "-z", "--format=%x01%H", range, "--", ...places.map((p) => `:(top,literal)${p}`)], root);
      for (const row of log.split("\x01").slice(1)) {
        if (!left.size) break;
        const [sha = "", ...files] = row.split(/[\0\n]+/).filter(Boolean);
        for (const p of left) if (files.some((f) => f === p || f.startsWith(`${p}/`))) { found[p] = sha; left.delete(p); }
      }
    };
    if (on && known.head !== head) look(Object.keys(known.at), `${known.head}..HEAD`);
    const unknown = wanted.filter((p) => found[p] === undefined);
    for (const p of unknown) found[p] = "";
    look(unknown, "HEAD");
    known = { head, at: Object.fromEntries(Object.entries(found).slice(-2 * MAX_GONE)) };
    try { withoutCaptureLog(() => writeFileAtomic(file, JSON.stringify(known))); } catch { /* asked again next time */ }
  }
  return new Map([...at].flatMap(([e, p]) => (known.at[p] ? [[e, known.at[p]!] as const] : [])));
}

/** Rules in force whose scope matches no file, although Git shows that it once did. */
export function rulesWithoutFiles(store: HunchStore, root: string): string[] {
  const doubtful = store.recs("constraints").filter((c) => c.status !== "retired" && c.scope.length && !included(c.scope).some((g) => !footing(g) || (existsSync(join(root, g)))));
  if (!doubtful.length) return [];
  const files = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], root).split("\0").filter((f) => f && existsSync(join(root, f)));
  const empty = doubtful.filter((c) => !files.some((f) => scopeCovers(f, c.scope)));
  if (!empty.length) return [];
  const had = lastRemovals([...new Set(empty.flatMap((c) => included(c.scope)))].filter((g) => !existsSync(join(root, footing(g)))), root);
  return empty.filter((c) => c.scope.some((g) => had.has(g))).map((c) => c.id);
}

/** One commit that took most files out of a rule's folder, which is still there. */
export interface LeftScope { sha: string; id: string; growth: ScopeGrowth }
interface Looked { head: string; rules: string; found: Array<{ sha: string; at: number }> }
const MAX_LOOKED = 50, YEAR_S = 365 * 86_400;

/** When somebody last looked at a rule's scope, in seconds; 0 when the record doesn't say. */
const settledAt = (c: Constraint): number => Math.floor(Math.max(0, ...[c.valid_from, c.provenance.last_verified].map((d) => Date.parse(d ?? "") || 0)) / 1000);

/** Rules most of whose files moved out in a commit since then, and are not covered any more. */
export function rulesLeftBehind(store: HunchStore, root: string): LeftScope[] {
  const folderOf = (e: string): string => (e.startsWith("!") ? "" : footing(e));
  const rules = store.recs("constraints").filter((c) => c.status !== "retired" && c.scope.some((e) => folderOf(e) && existsSync(join(root, folderOf(e))) && !statSync(join(root, folderOf(e)), { throwIfNoEntry: false })?.isFile()));
  const head = headOf(root).sha;
  if (!rules.length || !head) return [];
  const file = join(root, ".hunch-cache", "left-scopes.json");
  const key = JSON.stringify(rules.map((c) => [c.id, c.scope, settledAt(c)]));
  let old: Looked | null = null;
  try { const raw = JSON.parse(readFileSync(file, "utf8")) as Looked; if (raw.rules === key && Array.isArray(raw.found)) old = raw; } catch { /* first look */ }
  let found = old?.found ?? [];
  if (old?.head !== head) {
    const on = !!old && git(["merge-base", old.head, "HEAD"], root).trim() === old.head;
    if (!on) found = [];
    const since = Math.max(Math.floor(Date.now() / 1000) - YEAR_S, Math.min(...rules.map(settledAt)));
    const places = [...new Set(rules.flatMap((c) => c.scope.map(folderOf)).filter(Boolean))];
    const log = git(["log", `-n${MAX_LOOKED}`, `--since=${since}`, "--diff-filter=D", "--no-renames", "--format=%H %ct", on ? `${old!.head}..HEAD` : "HEAD", "--", ...places.map((p) => `:(top,literal)${p}`)], root);
    const news = log.split("\n").filter(Boolean).map((row) => { const [sha = "", at = ""] = row.split(" "); return { sha, at: Number(at) }; });
    found = [...news, ...found].filter(({ sha, at }) => leftIn(rules, sha, at, root).length).slice(0, MAX_LOOKED);
    try { withoutCaptureLog(() => writeFileAtomic(file, JSON.stringify({ head, rules: key, found } satisfies Looked))); } catch { /* asked again next time */ }
  }
  const seen = new Set<string>();
  return found.flatMap(({ sha, at }) => leftIn(rules, sha, at, root)).filter((l) => !seen.has(l.id) && !!seen.add(l.id));
}

function leftIn(rules: readonly Constraint[], sha: string, at: number, root: string): LeftScope[] {
  const moves = commitMoves(sha, root);
  const renames = moves.renames.filter((r) => existsSync(join(root, r.after)));
  if (!renames.length) return [];
  const whole = movedWhole(moves, root), files = under(moves, root);
  return rules.flatMap((c) => {
    const settled = settledAt(c);
    if (settled > at) return [];
    const growth = scopeGrowth(c.scope, renames, whole, files);
    return growth && growth.add?.length !== 0 && (settled || wasThere(c, sha, root)) ? [{ sha, id: c.id, growth }] : [];
  });
}
/** For a rule without a date: whether it stood in the repository before this commit. */
const wasThere = (c: Constraint, sha: string, root: string): boolean => !!git(["ls-tree", "--name-only", `${sha}^`, "--", `.hunch/constraints/${c.id}.json`], root).trim();

/** Correct what records name after moves that are already in the history: a teammate's, or ones
 *  committed without Hunch. `repair` handles one commit, for these places only. */
export function followMoves(store: HunchStore, root: string, repair: (sha: string, only: ReadonlySet<string>, mayGrow: ReadonlySet<string>) => number): number {
  let moved = 0;
  // A file can have moved more than once.
  for (let round = 0; round < 3; round++) {
    const bySha = new Map<string, Set<string>>();
    for (const [entry, sha] of lastRemovals([...namedButGone(store, root)], root)) bySha.set(sha, (bySha.get(sha) ?? new Set()).add(entry));
    let now = 0;
    for (const [sha, only] of bySha) now += repair(sha, only, new Set());
    if (!now) break;
    moved += now;
  }
  const grow = new Map<string, Set<string>>();
  for (const { sha, id, growth } of rulesLeftBehind(store, root)) if (growth.add) grow.set(sha, (grow.get(sha) ?? new Set()).add(id));
  for (const [sha, ids] of grow) moved += repair(sha, new Set(store.recs("constraints").filter((c) => ids.has(c.id)).flatMap((c) => c.scope)), ids);
  return moved;
}

const MAX_ASKED = 200, MAX_FOLLOWED = 3;
interface Asked { head: string; index: string; work: RenamePair[]; fresh: Record<string, string[]>; committed: Record<string, string[]> }
/** The renames a hook has to know about these files: the ones not committed yet, and a committed one
 *  that no record follows so far. Git is asked only when a record names a place that is gone, and
 *  once for each state of the checkout. */
export function renamesFor(store: HunchStore, root: string, targets: readonly string[]): RenamePair[] {
  const gone = namedButGone(store, root);
  if (!gone.size) return [];
  const dirs = gitDirs(root);
  if (!dirs) return [];
  const stat = statSync(join(dirs.own, "index"), { throwIfNoEntry: false });
  const head = headOf(root).sha, index = stat ? `${stat.mtimeMs}:${stat.size}` : "";
  if (!head) return [];
  const file = join(root, ".hunch-cache", "renames.json");
  let old: Partial<Asked> = {};
  try { old = JSON.parse(readFileSync(file, "utf8")) as Partial<Asked>; } catch { /* not asked yet */ }
  const same = old.head === head && old.index === index && Array.isArray(old.work);
  const now: Asked = {
    head, index,
    work: same ? old.work! : pairs(git(["diff", ...RENAMES, "--relative", "--no-ext-diff", "HEAD"], root)),
    fresh: same ? old.fresh ?? {} : {},
    committed: old.head === head ? old.committed ?? {} : {},
  };
  let news = !same;
  const ask = targets.filter((t) => now.fresh[t] === undefined && now.committed[t] === undefined && !now.work.some((r) => r.after === t) && existsSync(join(root, t))).slice(0, MAX_ASKED);
  if (ask.length) {
    news = true;
    const tracked = new Set(git(["--literal-pathspecs", "ls-files", "-z", "--", ...ask], root).split("\0"));
    const untracked = ask.filter((t) => !tracked.has(t));
    const before = untracked.length ? beforePlainMove(untracked, dirs.own, root) : [];
    for (const t of untracked) now.fresh[t] = before.filter((r) => r.after === t).map((r) => r.before);
    // Following a file through the whole history is slow in a large project.
    let left = MAX_FOLLOWED;
    const near = (t: string): boolean => [...gone].some((g) => basename(g) === basename(t) || dirname(g) === dirname(t));
    for (const t of ask) if (tracked.has(t)) now.committed[t] = near(t) && left-- > 0 ? earlierPaths(t, root) : [];
  }
  if (news) try { withoutCaptureLog(() => writeFileAtomic(file, JSON.stringify(now))); } catch { /* asked again next time */ }
  return [...now.work, ...targets.flatMap((t) => [...now.fresh[t] ?? [], ...now.committed[t] ?? []].map((before) => ({ before, after: t })))];
}

/** Where files Git does not track yet were before somebody moved them without telling Git. */
function beforePlainMove(targets: readonly string[], gitDir: string, root: string): RenamePair[] {
  const dir = mkdtempSync(join(tmpdir(), "hunch-index-"));
  try {
    const env = { ...foreignRepoEnv(process.env), GIT_INDEX_FILE: join(dir, "index") };
    copyFileSync(join(gitDir, "index"), env.GIT_INDEX_FILE);
    indexGit(["--literal-pathspecs", "add", "-N", "--", ...targets], root, env);
    return pairs(indexGit(["diff", ...RENAMES, "--relative", "--no-ext-diff", "HEAD"], root, env));
  } catch { return []; } finally { rmSync(dir, { recursive: true, force: true }); }
}
