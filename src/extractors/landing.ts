/**
 * Where the work behind a decision is now. A decision made on a branch says so
 * (`unmerged:<branch>` in its evidence); whether that work has reached the reader is asked of
 * git each time, so an ordinary merge needs no write to the record. Only what git can't tell
 * later (a squash merge, a branch that is deleted) is written down, by `settleLandings`.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { decisionId } from "../core/ids.js";
import { writeFileAtomic } from "../core/io.js";
import { PATCH_ID_PREFIX, recordedPatchId } from "../core/commitrepair.js";
import { MAYBE_REVERTED, REVERTED, WORK_REVERTED } from "../core/standing.js";
import { pathMatchesGlob } from "../core/glob.js";
import { elsewhere } from "../core/topics.js";
import type { Decision } from "../core/types.js";
import type { HunchStore } from "../store/hunchStore.js";
import { askedOnce, whileGitStands } from "./gitAnswers.js";
import { branchesContaining, commitPatchIds, commitRepairStatus, isCompleteRepo, ownCommits } from "./git.js";
import { initiatorChildEnv } from "../synthesis/initiator.js";
import { currentSha, currentShas, recommitted, rewrittenFrom } from "./rewrites.js";
import { branchLanding, type BranchLanding } from "./workspaces.js";

const UNMERGED = "unmerged:", DROPPED = "dropped:", WORK = "work:", SQUASH = "squash:", LANDED = "landed:", AMENDS = "amends:", REVERTS = "reverts:";
const MARK = /^(?:unmerged|dropped|amends|reverts):/;
const tag = (d: Decision, prefix: string): string => d.provenance.evidence.find((e) => e.startsWith(prefix))?.slice(prefix.length) ?? "";
const branchOf = (d: Decision): string => tag(d, UNMERGED) || tag(d, DROPPED);
const shaOf = (d: Decision): string => d.commit ?? (tag(d, WORK) || tag(d, SQUASH));
const live = (d: Decision): boolean => d.status !== "rejected" && d.status !== "superseded" && !d.superseded_by && !d.valid_to;
export const sameCommit = (a: string, b: string): boolean => a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));

/** Stands where a branch name would, for a commit made on a detached HEAD. No branch can have it. */
export const DETACHED = "HEAD";
/** Evidence for a decision made on `branch` ("" when unknown), or nothing on the default one. */
export function unmergedTag(root: string, branch: string): string[] {
  if (!branch) return [];
  const { main } = readRefs(root);
  return main && main !== branch ? [`${UNMERGED}${branch}`] : [];
}
export const amendsTags = (root: string, sha: string): string[] => {
  const own = ownCommits(root);
  const out: string[] = [];
  for (let at = own.find((c) => c.sha === sha)?.amended; at && out.length < 20; at = own.find((c) => c.sha === at)?.amended) {
    // Still some branch's commit. A remote's copy of this very branch only has it until the next push.
    const mine = own.find((c) => c.sha === sha)!.branch;
    if (branchesContaining(at, root).some((ref) => !mine || (!/^refs\/remotes\/[^/]+\/HEAD$/.test(ref) && ref.replace(/^refs\/remotes\/[^/]+\//, "") !== mine))) break;
    out.push(`${AMENDS}${at}`);
  }
  for (const old of recommitted(root, sha)) if (!out.includes(`${AMENDS}${old}`)) out.push(`${AMENDS}${old}`);
  return out;
};
export const revertsTags = (body: string): string[] =>
  [...body.matchAll(/\bThis reverts commit ([0-9a-f]{40,64})\b/g)].map((m) => `${REVERTS}${m[1]}`);

export function git(args: string[], cwd: string, input?: string): string {
  return askedOnce(cwd, ["git", ...args, "", input ?? ""], () => askGit(args, cwd, input)) ?? "";
}
function askGit(args: string[], cwd: string, input?: string): string | undefined {
  try {
    return execFileSync("git", args, { cwd, env: initiatorChildEnv(), encoding: "utf8", input: input ?? "", stdio: ["pipe", "pipe", "ignore"], timeout: 10_000, maxBuffer: 64 * 1024 * 1024 });
  } catch { return undefined; }
}

/** Record files git has in its index. */
export const trackedRecords = (root: string, ids: readonly string[]): Set<string> =>
  new Set(ids.length ? git(["ls-files", "-z", "--", ".hunch/decisions"], root).split("\0").map((f) => /([^/]+)\.json$/.exec(f)?.[1] ?? "") : []);

export interface Refs { current: string; main: string; mains: string[]; branches: Set<string>; key: string }
/** The checked-out branch, the default branch's name and refs, and every branch there is. */
export function readRefs(root: string): Refs {
  const raw = git(["for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)%09%(HEAD)", "refs/heads", "refs/remotes"], root);
  const branches = new Set<string>(), full = new Set<string>();
  let current = "", main = "";
  for (const line of raw.split("\n")) {
    const [ref = "", , symref = "", head] = line.split("\t");
    if (!ref) continue;
    full.add(ref);
    if (head === "*") current = ref.slice("refs/heads/".length);
    if (ref === "refs/remotes/origin/HEAD") main = symref.replace(/^refs\/remotes\/origin\//, "");
    else branches.add(ref.replace(/^refs\/(?:heads|remotes\/[^/]+)\//, ""));
  }
  main ||= ["main", "master"].find((n) => full.has(`refs/remotes/origin/${n}`)) ?? ["main", "master"].find((n) => full.has(`refs/heads/${n}`)) ?? "";
  return { current, main, mains: main ? [`refs/remotes/origin/${main}`, `refs/heads/${main}`].filter((r) => full.has(r)) : [], branches, key: raw };
}

/** Of `shas`, those this repository has, and of those, the ones none of `refs` contains. */
export function outside(shas: readonly string[], refs: readonly string[], root: string): { known: Set<string>; outside: Set<string> } {
  const full = commitsHere(shas, root);
  const listed = new Set(full.size ? git(["rev-list", "--stdin"], root, [...full.values(), "--not", ...refs].join("\n") + "\n").split("\n") : []);
  return { known: new Set(full.keys()), outside: new Set([...full].filter(([, f]) => listed.has(f)).map(([s]) => s)) };
}

/** Of `shas`, the commits this repository has, each with its full id. */
function commitsHere(shas: readonly string[], root: string): Map<string, string> {
  if (!shas.length) return new Map();
  const rows = git(["cat-file", "--batch-check=%(objectname) %(objecttype)"], root, shas.map((s) => `${s}^{commit}\n`).join("")).split("\n");
  return new Map(shas.flatMap((s, i) => (rows[i]?.endsWith(" commit") ? [[s, rows[i]!.split(" ")[0]!] as const] : [])));
}

/** The commit that brought a record's file into this branch: proof, for a squash merge, of where
 *  the work it describes went. */
export const recordArrivedIn = (root: string, id: string): string =>
  git(["log", "-1", "--diff-filter=A", "--format=%H", "--", `.hunch/decisions/${id}.json`], root).trim();

/** Committed records whose own work isn't in this history. A record rides in its branch's next
 *  commit, so picking that one alone brings the record without the change it is about. The work
 *  came along when its commit is here or, after a squash or a rebase, when a commit since then
 *  changed one of its files. */
export function withoutItsCode(decisions: readonly Decision[], root: string): Decision[] {
  const named = decisions.filter((d) => d.related_files.length > 0);
  if (!named.length) return [];
  const head = headOf(root);
  const file = join(root, ".hunch-cache", "arrived.json");
  let kept: { head: string; here: Record<string, boolean> } = { head, here: {} };
  try { const raw = JSON.parse(readFileSync(file, "utf8")) as typeof kept; if (raw.head === head && raw.here && typeof raw.here === "object") kept = raw; } catch { /* not asked yet */ }
  const mark = (d: Decision): string => `${d.id} ${shaOf(d)}`;
  const ask = named.filter((d) => kept.here[mark(d)] === undefined);
  if (ask.length) {
    // About the commit read above, not "HEAD": a merge can land while this runs.
    const reach = outside([...new Set(ask.map(shaOf))], [asRevision(head)], root);
    const left = ask.filter((d) => !(reach.known.has(shaOf(d)) && !reach.outside.has(shaOf(d))));
    for (const d of ask) kept.here[mark(d)] = true;
    if (left.length) {
      const at = (d: Decision): number => Math.floor(Date.parse(d.date) / 1000) || 0;
      const changed = new Map<string, number>();
      for (const row of git(["log", `--since=${Math.min(...left.map(at)) - 1}`, "--no-renames", "--name-only", "--relative", "--format=%x1e%ct", asRevision(head)], root).split("\x1e")) {
        const [when = "", ...files] = row.split("\n").filter(Boolean);
        for (const f of files) changed.set(f, Math.max(changed.get(f) ?? 0, Number(when)));
      }
      for (const d of left) kept.here[mark(d)] = d.related_files.some((f) => (changed.get(f) ?? 0) >= at(d));
    }
    try { mkdirSync(dirname(file), { recursive: true }); writeFileAtomic(file, JSON.stringify(kept)); } catch { /* asked again next time */ }
  }
  return named.filter((d) => !kept.here[mark(d)]);
}

interface Away { state: "unmerged" | "dropped"; who: string }
let last: { key: string; states: Map<string, Away> } | null = null;

/** The marked decisions whose work isn't here: still on another branch, or left behind. */
function away(decisions: readonly Decision[], root: string, isPublic: (id: string) => boolean): Map<string, Away> {
  const marked = decisions.filter((d) => branchOf(d) && live(d));
  if (!marked.length) return new Map();
  const refs = readRefs(root);
  const head = headOf(root);
  // A committed record came with the branch or the merge that brought it.
  const tracked = trackedRecords(root, marked.map((d) => d.id).filter(isPublic));
  const key = [root, refs.key, head, ...marked.map((d) => `${d.id} ${branchOf(d)} ${shaOf(d)} ${tag(d, DROPPED)} ${tracked.has(d.id)}`)].join("\n");
  if (last?.key === key) return last.states;
  const states = new Map<string, Away>();
  const elsewhere = marked.filter((d) => branchOf(d) !== refs.current && branchOf(d) !== refs.main);
  const open = [...elsewhere.filter((d) => !tracked.has(d.id)), ...withoutItsCode(elsewhere.filter((d) => tracked.has(d.id) && !!shaOf(d)), root)];
  const shas = [...new Set(open.map(shaOf).filter(Boolean))];
  const here = shas.length ? outside(shas, [asRevision(head), ...refs.mains], root) : null;
  for (const d of open) {
    const sha = shaOf(d);
    if (sha && here!.known.has(sha) && !here!.outside.has(sha)) continue;
    states.set(d.id, { state: tag(d, DROPPED) ? "dropped" : "unmerged", who: "" });
  }
  // In a team's memory, whose branch it is: the author of the work, as far as it was fetched.
  const theirs = open.filter((d) => states.get(d.id)?.state === "unmerged" && !isPublic(d.id) && here?.known.has(shaOf(d)));
  if (theirs.length) {
    const authors = git(["log", "--no-walk=unsorted", "--stdin", "--format=%H%x1f%an"], root, theirs.map((d) => `${shaOf(d)}\n`).join("")).split("\n").map((row) => row.split("\x1f"));
    for (const d of theirs) states.get(d.id)!.who = authors.find(([sha]) => sameCommit(sha!, shaOf(d)))?.[1]?.trim() ?? "";
  }
  last = { key, states };
  return states;
}

/** What to ask Git about for a head read by `headOf`: the commit itself, since a merge can land in
 *  between. A branch that is an alias of another one reads as "ref: …", which only Git can follow. */
const asRevision = (head: string): string => (/^[0-9a-f]{40,64}$/.test(head) ? head : "HEAD");

/** The commit checked out, read from git's files because every hook asks; "" when they can't say. */
export function headOf(root: string): string {
  try {
    const dot = join(root, ".git");
    let dir = dot;
    try { dir = resolve(root, /^gitdir: (.+)$/m.exec(readFileSync(dot, "utf8"))![1]!.trim()); } catch { /* a plain checkout */ }
    const head = readFileSync(join(dir, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ")) return head;
    let common = dir;
    try { common = resolve(dir, readFileSync(join(dir, "commondir"), "utf8").trim()); } catch { /* the main checkout */ }
    return readFileSync(join(common, head.slice(5)), "utf8").trim();
  } catch { return git(["rev-parse", "--verify", "-q", "HEAD"], root).trim(); }
}

/** `files`: what the revert changed; `was`: what the work it names had changed; `all`: it undid a
 *  whole branch, not one commit. */
export interface Revert { by: string; at: string; undid: string[]; files: string[]; was: string[]; all: boolean }
let reverted: { root: string; head: string; undone: Map<string, Revert>; standing: Revert[] } | null = null;

/** The files each commit changed (a merge: all that it brought). */
function changedFiles(shas: readonly string[], root: string): Map<string, string[]> {
  if (!shas.length) return new Map();
  return new Map(git(["log", "--no-walk=unsorted", "--stdin", "-m", "--first-parent", "--name-only", "--relative", "-z", "--format=%x1e%H"], root, [...new Set(shas)].map((s) => `${s}\n`).join(""))
    .split("\x1e").filter(Boolean).map((row) => { const [sha = "", ...files] = row.split("\0").map((f) => f.trim()).filter(Boolean); return [sha, files]; }));
}

/** Commits undone by a revert this checkout has, whoever made it: a revert pressed on GitHub and
 *  pulled leaves no record here. Commit -> the revert. Only commits new since the last look are read. */
export function undoneHere(root: string): Map<string, Revert> {
  const head = headOf(root);
  if (!/^[0-9a-f]{40,64}$/.test(head)) return new Map();
  if (reverted?.root === root && reverted.head === head) return reverted.undone;
  const file = join(root, ".hunch-cache", "reverts.json");
  let seen: { head: string; reverts: Revert[] } | null = null;
  try { seen = JSON.parse(readFileSync(file, "utf8")) as { head: string; reverts: Revert[] }; if (!Array.isArray(seen.reverts) || seen.reverts.some((r) => !Array.isArray(r.files))) seen = null; } catch { /* first look */ }
  if (seen && seen.head !== head) {
    const from = seen.head;
    if (git(["merge-base", from, head], root).trim() !== from) seen = null; // another branch: look again from the start
  }
  let reverts = seen?.reverts ?? [];
  if (seen?.head !== head) {
    const found = git(["log", "-E", "--grep=^This reverts commit [0-9a-f]{40}", "--grep=^Reverts [^ ]*#[0-9]+$", ...(seen ? [] : ["--since=2 years ago"]), "--format=%H%x1f%cI%x1f%B%x1e", seen ? `${seen.head}..${head}` : head], root)
      .split("\x1e").flatMap((row): Revert[] => {
        const [by = "", at = "", body = ""] = row.trim().split("\x1f");
        if (!by) return [];
        const named = revertsTags(body).map((t) => t.slice(REVERTS.length));
        const pr = named.length ? undefined : /^Reverts \S*#(\d+)\s*$/m.exec(body)?.[1];
        if (pr) named.push(...git(["log", "-1", "-E", `--grep=\\(#${pr}\\)$`, `--grep=^Merge pull request #${pr} from `, "--format=%H", `${by}^`], root).split("\n").filter(Boolean));
        // Undoing a merge undoes every commit it brought.
        const undid = named.flatMap((sha) => [sha, ...git(["rev-list", "-n", "1000", `${sha}^1..${sha}^2`], root).split("\n").filter(Boolean)]);
        return [{ by, at, undid, files: [], was: named, all: undid.length > named.length }];
      });
    const files = changedFiles(found.flatMap((r) => [r.by, ...r.was]), root);
    reverts = [...found.map((r) => ({ ...r, files: files.get(r.by) ?? [], was: [...new Set(r.was.flatMap((sha) => files.get(sha) ?? []))] })), ...reverts];
    try { mkdirSync(dirname(file), { recursive: true }); writeFileAtomic(file, JSON.stringify({ head, reverts })); } catch { /* looked up again next time */ }
  }
  const undone = new Map<string, Revert>();
  // Newest first, so a revert that was itself undone is known to be before its turn comes.
  for (const r of reverts) if (!undone.has(r.by)) for (const sha of r.undid) if (!undone.has(sha)) undone.set(sha, r);
  reverted = { root, head, undone, standing: reverts.filter((r) => !undone.has(r.by)) };
  return undone;
}

/** The reverts of this history that were not undone themselves, newest first. */
export function standingReverts(root: string): Revert[] {
  undoneHere(root);
  return reverted?.root === root && reverted.head === headOf(root) ? reverted.standing : [];
}

/** What a revert means for a decision that was talked over and saved without a commit of its own:
 *  it goes with the files it is about. Undoing another part of the work leaves it standing, and
 *  where the files can't tell, that is said instead of guessed. */
function revertOf(d: Decision, r: Revert): "reverted" | "maybe" | null {
  const about = (files: readonly string[]): boolean => files.some((f) => d.related_files.some((g) => g === f || f.startsWith(`${g.replace(/\/$/, "")}/`) || pathMatchesGlob(f, g)));
  if (about(r.files)) return "reverted";
  if (about(r.was)) return null; // that part was kept
  const all = r.all || !!tag(d, SQUASH);
  if (d.related_files.length) return all ? "maybe" : null;
  return all && r.was.length > 0 && r.was.every((f) => r.files.includes(f)) ? "reverted" : "maybe";
}

/** Each decision on the commit a rebase made of its own. */
function followed(decisions: Decision[], root: string): Decision[] {
  const current = currentShas(root);
  const moved = decisions.map((d) => {
    const was = shaOf(d), now = was && current(was);
    if (now === was) return d;
    return d.commit ? { ...d, commit: now } : { ...d, provenance: { ...d.provenance, evidence: d.provenance.evidence.map((e) => (e === `${WORK}${was}` || e === `${SQUASH}${was}` ? e.replace(was, now) : e)) } };
  });
  return moved.some((d, i) => d !== decisions[i]) ? moved : decisions;
}

/** Written by a capture from the commit alone; nobody has stood behind it yet. */
const isDraft = (d: Decision): boolean => /^(?:inferred|llm_draft)/.test(d.provenance.source) && !d.provenance.source.includes("human");

/** Two commits of one second: git knows which came first. Where two commits meet never changes, so
 *  it is asked once (no answer is not kept: a commit may still be fetched). */
const bases = new Map<string, string>();
const olderCommit = (root: string, a: Decision, b: Decision, here: () => Map<string, string>): number => {
  if (!a.commit || !b.commit || sameCommit(a.commit, b.commit)) return 0;
  const key = [root, a.commit, b.commit].join("\0");
  const base = bases.get(key) ?? (here().has(a.commit) && here().has(b.commit) ? git(["merge-base", a.commit, b.commit], root).trim() : "");
  if (base && bases.size < 10_000) bases.set(key, base);
  if (base && sameCommit(base, a.commit)) return -1;
  if (base && sameCommit(base, b.commit)) return 1;
  // Side by side, one the other's amend: this checkout made them in an order (newest first here).
  const own = ownCommits(root), at = (d: Decision): number => own.findIndex((c) => sameCommit(c.sha, d.commit!));
  return at(a) < 0 || at(b) < 0 ? 0 : at(b) - at(a);
};

/** The same change recorded twice (picked to another branch that was then merged, or captured
 *  while a rebase gave the commit its new id) is one decision: what a person confirmed, else what
 *  somebody recorded, else the older one stands for both. Only a draft or a copy gives way: two
 *  different things decided about one change, or a squash of several, all stay. */
function onePerChange(told: Decision[], stored: readonly Decision[], root: string): Decision[] {
  const byPatch = new Map<string, number[]>();
  // A capture waits as `proposed`; somebody's own proposal is a plan, not a record of the change,
  // and what is told as another branch's is not in force here.
  const stands = (d: Decision): boolean => live(d) && !elsewhere(d) && (d.status === "accepted" || (d.status === "proposed" && isDraft(d)));
  stored.forEach((d, i) => {
    const patch = stands(d) ? recordedPatchId(d) : null;
    if (patch) byPatch.set(patch, [...(byPatch.get(patch) ?? []), i]);
  });
  const by = new Map<string, Decision>();
  const weight = (d: Decision): number => (d.provenance.source.includes("human") ? 2 : isDraft(d) ? 0 : 1);
  // Most of these commits were squashed away and are gone: one question says which are left.
  let known: Map<string, string> | undefined;
  const here = (): Map<string, string> => (known ??= commitsHere([...new Set([...byPatch.values()].flatMap((same) => (same.length < 2 ? [] : same.flatMap((i) => told[i]!.commit ?? []))))], root));
  for (const same of byPatch.values()) {
    if (same.length < 2) continue;
    // In force here, so not one that is told as another branch's, or as history.
    const first = same.map((i) => told[i]!).filter(stands).sort((a, b) => weight(b) - weight(a) || a.date.localeCompare(b.date) || olderCommit(root, a, b, here) || a.id.localeCompare(b.id))[0];
    if (!first) continue;
    const from = stored.find((d) => d.id === first.id)!;
    for (const i of same) {
      const d = stored[i]!;
      if (d.id === first.id || told[i]!.status === "superseded") continue;
      if ((isDraft(d) && !sameCommit(d.commit!, from.commit!)) || (d.title === from.title && d.decision === from.decision)) by.set(d.id, first);
    }
  }
  return by.size ? told.map((d, i) => { const first = by.get(d.id); return first ? { ...stored[i]!, commit: d.commit, status: "superseded", superseded_by: first.id, valid_to: d.valid_from ?? d.date } : d; }) : told;
}

/** Decisions as they should be told here. One whose work is on another branch says so and isn't
 *  current; one whose work was dropped, amended or reverted is history; a decision that such a
 *  one had replaced is current again. For reading only: never write these back. */
export function toldDecisions(stored: Decision[], root: string, isPublic: (id: string) => boolean): Decision[] {
  return whileGitStands(root, () => onePerChange(tell(followed(stored, root), root, isPublic), stored, root));
}

function tell(decisions: Decision[], root: string, isPublic: (id: string) => boolean): Decision[] {
  const undone = decisions.some(shaOf) ? undoneHere(root) : new Map<string, Revert>();
  if (!undone.size && !decisions.some((d) => d.provenance.evidence.some((e) => MARK.test(e)))) return decisions;
  const states = away(decisions, root, isPublic);
  const shas = [...undone];
  const undoOf = (d: Decision): Revert | undefined => { const sha = shas.length ? shaOf(d) : ""; return sha ? shas.find(([s]) => sameCommit(s, sha))?.[1] : undefined; };
  const closers = decisions.filter((d) => live(d) && !states.has(d.id) && !(d.commit && undoOf(d))).flatMap((by) => by.provenance.evidence.flatMap((e) => {
    const amended = e.startsWith(AMENDS);
    if (!amended && !e.startsWith(REVERTS)) return [];
    const sha = e.slice(e.indexOf(":") + 1);
    return decisions.filter((d) => d.id !== by.id && (amended ? (d.id === decisionId(sha) && !d.provenance.source.includes("human_confirmed")) || (isDraft(d) && !!d.commit && sameCommit(sha, d.commit)) : !!d.commit && sameCommit(sha, d.commit))).map((d) => ({ by, d, amended }));
  }));
  // A revert that was itself reverted closes nothing; what an amend replaced stays replaced.
  const closerOf = (id: string, seen: readonly string[] = []): (typeof closers)[number] | undefined =>
    seen.includes(id) ? undefined : closers.find(({ by, d, amended }) => d.id === id && (amended || !closerOf(by.id, [...seen, id])));
  const gone = new Set(states.keys());
  const told = decisions.map((d) => {
    if (!live(d)) return d;
    const closer = closers.length ? closerOf(d.id) : undefined;
    if (closer) {
      const { by, amended } = closer;
      if (!amended) gone.add(d.id);
      return { ...d, status: "superseded" as const, title: `${amended ? "" : REVERTED}${d.title}`, superseded_by: by.id, valid_to: by.valid_from ?? by.date };
    }
    const undo = states.has(d.id) ? undefined : undoOf(d);
    const how = undo && (d.commit ? "reverted" : revertOf(d, undo));
    if (how === "maybe") return { ...d, title: `${MAYBE_REVERTED}${d.title}` };
    if (how) {
      gone.add(d.id);
      return { ...d, status: "superseded" as const, title: `${d.commit ? REVERTED : WORK_REVERTED}${d.title}`, valid_to: undo!.at };
    }
    const at = states.get(d.id);
    if (!at) return d;
    return { ...d, status: at.state === "unmerged" ? "proposed" as const : "rejected" as const, title: at.state === "unmerged" ? `(${branchOf(d) === DETACHED ? "made with no branch checked out" : `on branch ${branchOf(d)}`}${at.who ? ` by ${at.who}` : ""}, not merged yet) ${d.title}` : `(from branch ${branchOf(d)}, never merged) ${d.title}` };
  });
  return gone.size ? told.map((d) => (d.superseded_by && gone.has(d.superseded_by) && !gone.has(d.id) ? { ...d, status: isDraft(d) ? "proposed" : "accepted", superseded_by: null, valid_to: null } : d)) : told;
}

/** `git pull --rebase` gives a commit a new id: the record of the old one, which no branch has any
 *  more, follows it instead of a second record being written. A commit made again on top of its own
 *  revert, a cherry-pick (the first is still on a branch) and an amend keep their own handling. */
export function followRebase(store: HunchStore, root: string, sha: string, patch: string | undefined, branch: string): { decision: Decision; changed: boolean } | null {
  const amended = amendsTags(root, sha).map((t) => t.slice(AMENDS.length));
  const olds = rewrittenFrom(root, sha);
  // One already linked again (`settleLandings`) names the new commit, but its id still tells the old one.
  const named = !olds.length ? undefined : store.recs("decisions").find((x) => live(x) && !!x.commit && (olds.some((old) => sameCommit(old, x.commit!)) || (sameCommit(x.commit, sha) && olds.some((old) => x.id === decisionId(old)))));
  const d = named ?? store.recs("decisions").find((x) => live(x) && !!x.commit && !sameCommit(x.commit, sha) && !!patch && recordedPatchId(x) === patch
    && !amended.some((a) => sameCommit(a, x.commit!)) && !branchesContaining(x.commit!, root).length
    && commitRepairStatus(x.commit!, sha, root) !== "current");
  if (!d) return null;
  // A committed record stays as it is: a changed file would stand in the way of the next checkout.
  if (!store.getPrivateRec("decisions", d.id) && trackedRecords(root, [d.id]).has(d.id)) return { decision: d, changed: false };
  if (sameCommit(d.commit!, sha)) return { decision: d, changed: false };
  const commit = sha.slice(0, d.commit!.length);
  const evidence = [`commit:${commit}`, ...d.provenance.evidence.filter((e) => !/^(?:commit|patch-id|unmerged|dropped):/.test(e)), ...(patch ? [`${PATCH_ID_PREFIX}${patch}`] : []), ...unmergedTag(root, branch)];
  return { decision: store.putWhereItLives("decisions", { ...d, commit, provenance: { ...d.provenance, evidence } }), changed: true };
}

/** A change picked from another branch brings what was decided about it: the copy names the new
 *  commit and claims nothing more, no topic, no place in a chain and no person's confirmation. So a
 *  copy of a draft is a draft, also when somebody accepted the first one. */
export function copyOfPicked(store: HunchStore, root: string, sha: string, patch: string, branch: string, home: "public" | "private"): Decision | null {
  const d = [...store.recsInHome("decisions", home), ...(home === "public" ? store.json.keptElsewhere("decisions") : [])].find((x) => live(x) && !!x.commit && !sameCommit(x.commit, sha) && recordedPatchId(x) === patch && commitRepairStatus(x.commit, sha, root) !== "current");
  if (!d) return null;
  const commit = sha.slice(0, d.commit!.length);
  const evidence = [`commit:${commit}`, ...d.provenance.evidence.filter((e) => !/^(?:commit|patch-id|branch|unmerged|dropped|landed|work|amends):/.test(e)), ...(branch ? [`branch:${branch}`, ...unmergedTag(root, branch)] : []), ...amendsTags(root, sha), `${PATCH_ID_PREFIX}${patch}`];
  const source = d.provenance.source.includes("human") ? "llm_draft" : d.provenance.source;
  const copy: Decision = { ...d, id: decisionId(sha), commit, topic: null, supersedes: null, provenance: { ...d.provenance, source, evidence } };
  return isDraft(copy) ? { ...copy, status: "proposed" } : copy;
}

/** One squash merge, one record. Whoever merged without the author's records got a draft of the
 *  squash commit; once those records are here and say they landed in it, the draft gives way. */
function closeSquashDrafts(store: HunchStore, put: (d: Decision) => void): void {
  const all = store.recs("decisions").filter((d) => live(d) && !!d.commit);
  const landed = all.filter((d) => tag(d, LANDED));
  for (const d of landed.length ? all : []) {
    if (tag(d, LANDED) || !tag(d, "synth:") || d.provenance.source.includes("human")) continue;
    const by = landed.find((x) => sameCommit(x.commit!, d.commit!));
    if (by) put({ ...d, status: "superseded", superseded_by: by.id, valid_to: d.valid_from ?? d.date });
  }
}

/** Write down what git won't be able to tell later, on records no branch carries yet (a changed
 *  committed file would stand in the way of the next checkout). Exact evidence only: the
 *  branch's own diff on the default branch, or this worktree's log of an amend. Returns the
 *  homes written to and the commits that brought a branch in. */
export function settleLandings(store: HunchStore, root: string, made?: { sha: string; branch: string }): { homes: Set<"public" | "private">; landed: Map<string, string> } {
  const homes = new Set<"public" | "private">(), landed = new Map<string, string>();
  if (store.workingPrivately) return { homes, landed }; // these are everyone's records
  const all = store.recs("decisions").filter(live);
  const marked = all.filter(branchOf);
  const amended = made ? amendsTags(root, made.sha).map((t) => t.slice(AMENDS.length)) : [];
  // Another process may have settled this commit first (git runs a hook for `merge --squash` too):
  // the records it moved name the commit, and the answer it kept covers the rest.
  if (made) for (const d of all) if (tag(d, LANDED) && d.commit && [made.sha, ...amended].some((sha) => sameCommit(sha, d.commit!))) landed.set(tag(d, LANDED), made.sha);
  const inPublic = (d: Decision): boolean => !store.getPrivateRec("decisions", d.id);
  const close = (): void => closeSquashDrafts(store, (d) => {
    if (inPublic(d) && trackedRecords(root, [d.id]).has(d.id)) return;
    store.putWhereItLives("decisions", d);
    homes.add(inPublic(d) ? "public" : "private");
  });
  close();
  const rebased = all.filter((d) => shaOf(d) && currentSha(root, shaOf(d)) !== shaOf(d));
  if (!marked.length && !amended.length && !rebased.length) return { homes, landed };
  const tracked = trackedRecords(root, all.filter(inPublic).map((d) => d.id));
  const put = (d: Decision, drop: RegExp, add: string[], commit = d.commit): void => {
    if (inPublic(d) && tracked.has(d.id)) return;
    store.putWhereItLives("decisions", { ...d, commit, provenance: { ...d.provenance, evidence: [...d.provenance.evidence.filter((e) => !drop.test(e)), ...add] } });
    homes.add(inPublic(d) ? "public" : "private");
  };
  const moved = (d: Decision, to: string, drop: string, add: string[], squash = false): void => {
    const patch = isCompleteRepo(root) ? commitPatchIds([to], root).get(to) : undefined;
    const on = d.commit ? to.slice(0, d.commit.length) : null;
    put(d, new RegExp(`^(?:${drop}${on ? `commit:|${PATCH_ID_PREFIX}|` : ""}work:|squash:)`), [...add, ...(on ? [] : [`${squash ? SQUASH : WORK}${to}`]), ...(on ? [`commit:${on}`, ...(patch ? [`${PATCH_ID_PREFIX}${patch}`] : [])] : [])], on);
  };
  for (const d of rebased) moved(d, currentSha(root, shaOf(d)), "", [], !!tag(d, SQUASH));
  // Linked by hand, or saved in talk, on a commit that was then amended. The commit's own draft is replaced instead.
  for (const d of all) {
    const from = shaOf(d) && amended.find((sha) => sameCommit(sha, shaOf(d)));
    if (from && (!d.commit || d.id !== decisionId(from) || d.provenance.source.includes("human_confirmed"))) moved(d, made!.sha, "", []);
  }
  if (made?.branch) for (const d of marked) if (tag(d, UNMERGED) === made.branch && !shaOf(d)) put(d, /^work:/, [`${WORK}${made.sha}`]);

  const refs = readRefs(root);
  const at = (ref: string): string => git(["rev-parse", "--verify", "-q", ref], root).trim();
  const heads = refs.mains.map(at);
  const file = join(root, ".hunch-cache", "landings.json");
  const asked = JSON.stringify([heads, [...refs.branches].sort(), store.recs("decisions").filter((d) => live(d) && tag(d, UNMERGED)).map((d) => `${d.id} ${shaOf(d)}`).sort()]);
  try {
    const kept = JSON.parse(readFileSync(file, "utf8")) as { asked?: string; landed?: [string, string][] };
    if (kept.asked === asked) return { homes, landed: new Map([...landed, ...(kept.landed ?? [])]) };
  } catch { /* never asked */ }
  const rest = store.recs("decisions").filter((d) => live(d) && tag(d, UNMERGED));
  const shas = [...new Set(rest.flatMap((d) => [shaOf(d), tag(d, WORK)]).filter(Boolean))];
  const { known, outside: open } = shas.length ? outside(shas, refs.mains, root) : { known: new Set<string>(), outside: new Set<string>() };
  const waiting = rest.filter((d) => !shaOf(d) || open.has(shaOf(d)));
  const own = waiting.length ? ownCommits(root) : [];
  for (const branch of [...new Set(waiting.map(branchOf))].slice(0, 20)) {
    const mine = waiting.filter((d) => branchOf(d) === branch);
    // Deleted already: this worktree's log still knows where it ended. If that is gone too, with the
    // worktree the work was done in, the last commit a record names does.
    const ref = at(`refs/heads/${branch}`) || at(`refs/remotes/origin/${branch}`);
    const seen = own.find((c) => c.branch === branch)?.sha;
    const named = ref || seen ? [] : rest.filter((d) => branchOf(d) === branch).map((d) => tag(d, WORK) || shaOf(d)).filter((sha) => known.has(sha));
    const tip = ref || seen || (named.length ? git(["rev-list", "--topo-order", "-n1", ...named, "--"], root).trim() : "");
    if (!tip) continue;
    let landing: BranchLanding | undefined;
    for (const [i, head] of heads.entries()) {
      landing = branchLanding(root, branch, tip, undefined, { name: refs.main, ref: refs.mains[i]!, head });
      if (landing.verdict.status === "merged") break;
    }
    // The default branch was moved up to it. Without a commit of its own a branch looks the same.
    const movedUp = landing?.verdict.status === "no-commits" && own.some((c) => c.branch === branch && sameCommit(currentSha(root, c.sha), tip));
    if (landing?.verdict.status !== "merged" && !movedUp) {
      // Deleted here, by the one who worked on it, and never merged.
      if (!ref && seen && landing?.verdict.status === "unmerged" && !branchesContaining(tip, root).length) for (const d of mine) put(d, /^unmerged:/, [`${DROPPED}${branch}`]);
      continue;
    }
    for (const d of mine) {
      // Saved after the branch's last commit: an ordinary merge brought it with the tip.
      const to = landing!.squash ?? [...(landing!.rebase ?? [])].find(([from]) => sameCommit(from, shaOf(d)))?.[1] ?? (shaOf(d) || landing!.rebase ? undefined : tip);
      if (!to) continue;
      if (landing!.squash) landed.set(branch, to);
      moved(d, to, "unmerged:|", [`${LANDED}${branch}`], !!landing!.squash);
    }
  }
  if (landed.size) close();
  try { mkdirSync(dirname(file), { recursive: true }); writeFileAtomic(file, JSON.stringify({ asked, landed: [...landed] })); } catch { /* asked again next time */ }
  return { homes, landed };
}
