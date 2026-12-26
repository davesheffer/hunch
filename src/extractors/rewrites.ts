/**
 * Commits a rebase gave a new id. The records of the old ones follow: a record nobody has
 * committed yet is linked again, and a committed one, which must not become a changed file in the
 * checkout, is read as if it were (`currentSha`). The list is per clone, in Git's own folder; for
 * everyone else the patch-id in the record says the same.
 */
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { withoutCaptureLog, writeFileAtomic } from "../core/io.js";
import { commitPatchIds, ownCommits } from "./git.js";
import { gitDirs } from "./headfile.js";
import { git, outside } from "./landing.js";

interface Rewrites { done: string[]; to: Record<string, string>; /** Old ids by their first seven characters. */ short: Map<string, string[]> }
const KEEP = 5_000;
const MAX = 500;
const file = (root: string): string => { const dirs = gitDirs(root); return dirs ? join(dirs.common, "hunch", "rewrites.json") : ""; };

const byStart = (to: Record<string, string>): Map<string, string[]> => {
  const out = new Map<string, string[]>();
  for (const k of Object.keys(to)) out.set(k.slice(0, 7), [...(out.get(k.slice(0, 7)) ?? []), k]);
  return out;
};

let memo: { file: string; mark: string; data: Rewrites } | null = null;
function read(root: string): Rewrites {
  const empty: Rewrites = { done: [], to: {}, short: new Map() };
  const f = file(root);
  const stat = f ? statSync(f, { throwIfNoEntry: false }) : undefined;
  if (!stat) return empty;
  const mark = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
  if (memo?.file === f && memo.mark === mark) return memo.data;
  let data = empty;
  try {
    const raw = JSON.parse(readFileSync(f, "utf8")) as Partial<Rewrites>;
    if (Array.isArray(raw.done) && raw.to && typeof raw.to === "object") data = { done: raw.done, to: raw.to, short: byStart(raw.to) };
  } catch { /* learned again from the log */ }
  memo = { file: f, mark, data };
  return data;
}

/** What a commit is now: itself, or the commit a rebase made of it. Keeps the length it was given in. */
export const currentSha = (root: string, sha: string): string => currentShas(root)(sha);

/** The same for many commits, with one look at the list. */
export function currentShas(root: string): (sha: string) => string {
  const list = read(root);
  return (sha) => follow(list, sha);
}

function follow({ to, short }: Rewrites, sha: string): string {
  if (!short.size) return sha;
  let at = sha.toLowerCase();
  if (at.length < 7) return sha;
  for (let i = 0; i < 50; i++) {
    const next = to[at] ?? (at.length < 40 ? to[short.get(at.slice(0, 7))?.find((k) => k.startsWith(at)) ?? ""] : undefined);
    if (!next) break;
    at = next;
  }
  return at.startsWith(sha.toLowerCase()) ? sha : at.slice(0, sha.length);
}

/** The commits that became `sha`, through any number of rebases. */
export function rewrittenFrom(root: string, sha: string): string[] {
  const list = read(root);
  return Object.keys(list.to).filter((old) => old !== sha && follow(list, old) === sha);
}

interface Row { sha: string; what: string }
const reflog = (root: string, ref: string, max: number): Row[] =>
  git(["log", "-g", `-n${max}`, "--format=%H%x1f%gs", ref, "--"], root).split("\n").filter(Boolean).map((r) => { const [sha = "", what = ""] = r.split("\x1f"); return { sha, what }; });

interface Info { sha: string; when: string; subject: string; files: string[] }
function describe(root: string, range: string[]): Info[] {
  return git(["log", "--reverse", "--topo-order", `-n${MAX}`, "--no-merges", "--no-renames", "--name-only", "--format=%x1e%H%x1f%at %ae%x1f%s%x1f", ...range, "--"], root).split("\x1e").filter((r) => r.trim())
    .map((r) => { const [sha = "", when = "", subject = "", names = ""] = r.split("\x1f"); return { sha: sha.trim(), when, subject, files: names.split("\n").filter((f) => f && !/(?:^|\/)\.hunch\//.test(f)) }; });
}

/** Read the rebases of this worktree that nobody has looked at yet. */
export function learnRewrites(root: string): void {
  const f = file(root);
  if (!f) return;
  const known = read(root);
  const finished = reflog(root, "HEAD", 200).filter((r) => /\(finish\):/.test(r.what) && !known.done.includes(r.sha)).slice(0, 5).reverse();
  if (!finished.length) return;
  const to = { ...known.to }, done = [...known.done];
  for (const { sha: tip, what } of finished) {
    done.push(tip);
    const branch = /returning to (refs\/heads\/\S+)/.exec(what)?.[1];
    if (!branch) continue;
    // The branch's own log says where it was: HEAD may have come from another branch.
    const own = reflog(root, branch, 200);
    const before = own[own.findIndex((r) => r.sha === tip && /\(finish\):/.test(r.what)) + 1]?.sha;
    if (!before || before === tip) continue;
    const old = describe(root, [before, `^${tip}`]), now = describe(root, [tip, `^${before}`]);
    if (!old.length || !now.length) continue;
    const patches = commitPatchIds([...old, ...now].map((c) => c.sha), root);
    const taken = new Set<string>();
    const found = new Map<string, Info>();
    // The same change; then the same author at the same second, which a rebase keeps when a
    // conflict or a fixup changed the patch.
    for (const same of [
      (a: Info, b: Info) => !!patches.get(a.sha) && patches.get(a.sha) === patches.get(b.sha),
      (a: Info, b: Info) => a.when === b.when && a.subject === b.subject,
      (a: Info, b: Info) => a.when === b.when,
    ]) for (const o of old) {
      if (found.has(o.sha)) continue;
      const n = now.find((c) => !taken.has(c.sha) && same(o, c));
      if (n) { found.set(o.sha, n); taken.add(n.sha); }
    }
    // Folded into another commit: the one before it, else one that changed the same files.
    let last: Info | undefined;
    for (const o of old) {
      const holds = (c: Info | undefined): c is Info => !!c && o.files.length > 0 && o.files.every((x) => c.files.includes(x));
      if (!found.has(o.sha)) { const n = [last, ...now].find(holds); if (n) found.set(o.sha, n); }
      last = found.get(o.sha) ?? last;
    }
    for (const [o, n] of found) if (o !== n.sha) to[o] = n.sha;
  }
  try {
    mkdirSync(dirname(f), { recursive: true });
    withoutCaptureLog(() => writeFileAtomic(f, `${JSON.stringify({ done: done.slice(-200), to: Object.fromEntries(Object.entries(to).slice(-KEEP)) })}\n`));
  } catch { /* learned again next time */ }
}

/** Commits of this worktree that `sha` was made in place of, after a reset took them off the
 *  branch: together with the commits before it, it changes every file they changed. */
export function recommitted(root: string, sha: string): string[] {
  if (!reflog(root, "HEAD", 200).some((r) => r.what.startsWith("reset:"))) return [];
  const own = ownCommits(root);
  const i = own.findIndex((c) => c.sha === sha);
  if (i < 0) return [];
  const older = [...new Set(own.slice(i + 1).filter((c) => c.branch === own[i]!.branch).map((c) => c.sha))].filter((c) => c !== sha && currentSha(root, c) === c).slice(0, 50);
  if (!older.length) return [];
  const refs = git(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"], root).split("\n").filter(Boolean);
  const gone = [...outside(older, [...refs, sha], root).outside];
  return gone.slice(0, 20).filter((old) => {
    const base = git(["merge-base", old, sha], root).trim();
    const files = describe(root, ["-1", old])[0]?.files ?? [];
    if (!base || !files.length) return false;
    const since = describe(root, [sha, `^${base}`]);
    const covers = (commits: Info[]): boolean => files.every((f) => commits.some((c) => c.files.includes(f)));
    return covers(since) && !covers(since.filter((c) => c.sha !== sha));
  });
}

/** The cherry-picks and reverts one command made before `sha`, oldest first: the hook waits for
 *  the command to end and then hears of its last commit only. */
export function madeTogether(root: string, sha: string): string[] {
  const rows = reflog(root, "HEAD", 200);
  const kind = (r: Row | undefined): string => /^(?:commit \()?(cherry-pick|revert)\)?:/.exec(r?.what ?? "")?.[1] ?? "";
  const from = rows.findIndex((r) => r.sha === sha);
  if (from < 0 || !kind(rows[from])) return [];
  const end = rows.findIndex((r, i) => i > from && kind(r) !== kind(rows[from]));
  return rows.slice(from + 1, end < 0 ? undefined : end).map((r) => r.sha).reverse();
}

/** Whether `sha` was made by a cherry-pick in this worktree. */
export const wasPicked = (root: string, sha: string): boolean =>
  reflog(root, "HEAD", 200).some((r) => r.sha === sha && /^(?:commit \()?cherry-pick\)?:/.test(r.what));
