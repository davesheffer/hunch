/**
 * Which records this checkout has no file for still belong to it (store/keptRecords.ts holds the
 * copies). Asked of Git, never guessed: a record belongs where the work it describes is, and one
 * without a commit of its own to the branch it was made on and whatever took that branch in.
 *
 * It doesn't belong where somebody removed it. Git shows that as a commit that deletes the file;
 * only a revert deletes files it doesn't mean, and then the record stays unless its own code went.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { leavesOut, pathMatchesGlob } from "../core/glob.js";
import type { KeptEntry } from "../store/keptRecords.js";
import { commitRepairStatus } from "./git.js";
import { branchTip, type Head } from "./headfile.js";
import { DETACHED, git, outside, readRefs, sameCommit, undoneHere } from "./landing.js";
import { currentSha } from "./rewrites.js";

interface Said { commit?: string | null; related_files?: string[]; affected_files?: string[]; scope?: string[]; files?: string[]; provenance?: { evidence?: string[] } }

/** What a record is about: paths or globs, whatever its kind calls them. */
export const recordFiles = (r: Said): string[] => [r.related_files, r.affected_files, r.scope, r.files].flatMap((f) => (Array.isArray(f) ? f : []));
export const aboutAny = (about: readonly string[], files: readonly string[]): boolean =>
  files.some((f) => about.some((g) => g === f || f.startsWith(`${g.replace(/\/$/, "")}/`) || pathMatchesGlob(f, g)) && !leavesOut(f, about));

const parse = (text: string): Said => { try { return JSON.parse(text) as Said; } catch { return {}; } };

/** Does a waiting record go into the next commit of this checkout, whatever that commit changes?
 *  Null: that depends on the commit. Asked by the fold (sync.ts ridesAlong) and by the instruction
 *  files, which have to tell what the commit carries. */
export function goesNext(root: string, head: Head, path: string, text: string, made: KeptEntry | null | undefined): boolean | null {
  const rec = parse(text);
  if (path.startsWith("decisions/") && typeof rec.commit === "string") {
    const evidence = Array.isArray(rec.provenance?.evidence) ? rec.provenance.evidence.filter((e): e is string => typeof e === "string") : [];
    const branch = evidence.find((e) => e.startsWith("branch:"))?.slice(7) ?? (evidence.includes(`unmerged:${DETACHED}`) ? "" : made?.branch);
    if (branch === undefined || (branch && branch === head.branch)) return true;
    return commitRepairStatus(currentSha(root, rec.commit), "HEAD", root, { probeMissing: false }) !== "orphaned";
  }
  if (!made || made.branch === head.branch) return true;
  const has = (ref: string): boolean => commitRepairStatus(ref, "HEAD", root, { probeMissing: false }) === "current";
  if (!made.branch) return has(made.at);
  const tip = branchTip(root, made.branch);
  return !tip || (tip !== made.at && has(tip)) ? true : null;
}

export function keptHere(root: string, hunchDir: string, head: Head, entries: readonly KeptEntry[]): Map<string, KeptEntry> {
  if (!head.sha) return new Map(entries.filter((e) => e.branch === head.branch).map((e) => [e.path, e]));
  const refs = readRefs(root);
  const items = entries.map((e) => { const rec = parse(e.text); return { e, rec, commit: typeof rec.commit === "string" ? currentSha(root, rec.commit) : "" }; });
  const tip = (branch: string): string => `refs/heads/${branch}`;
  const asked = [...new Set(items.flatMap((i) => [i.commit, i.e.at, ...(refs.branches.has(i.e.branch) ? [tip(i.e.branch)] : [])]).filter(Boolean))];
  const seen = outside(asked, [head.sha], root);
  const reaches = (sha: string): boolean => seen.known.has(sha) && !seen.outside.has(sha);

  const mine: typeof items = [];
  const adrift: typeof items = [];
  const onLiveBranch: typeof items = [];
  for (const i of items) {
    const { branch, at } = i.e;
    if (i.commit) {
      if (reaches(i.commit)) mine.push(i);
      // Work of another branch is told as such, but only if no branch has the record itself.
      // The copy may have been written while another branch than its own was checked out.
      else if (i.rec.provenance?.evidence?.some((x) => /^(?:unmerged|dropped):/.test(x) && (branch !== head.branch || x.slice(x.indexOf(":") + 1) !== head.branch))) adrift.push(i);
    } else if (branch ? branch === head.branch || (branch === refs.main && reaches(at)) : reaches(at)) mine.push(i);
    else if (branch && refs.branches.has(branch)) (branch !== refs.main && reaches(tip(branch)) && branchTip(root, branch) !== at ? mine : onLiveBranch).push(i);
    else if (branch) {
      // Its branch is gone, merged or not. What it says about files that are here still helps.
      const about = recordFiles(i.rec);
      if (!about.length || about.some((f) => existsSync(join(root, f.replace(/[*?{[].*$/, "") || ".")))) mine.push(i);
    }
  }

  const undone = mine.some((i) => i.commit) ? [...undoneHere(root).keys()] : [];
  let here = mine.filter((i) => !i.commit || !undone.some((sha) => sameCommit(sha, i.commit)));
  if (here.length || onLiveBranch.length) {
    const asked = [...here, ...onLiveBranch], paths = asked.map((i) => i.e.path);
    // In the commit but not on disk: the person is removing it, or left it out of a sparse checkout.
    const inHead = new Set(git(["--literal-pathspecs", "ls-tree", "-r", "-z", "--name-only", "HEAD", "--", ...paths], hunchDir).split("\0"));
    const since = Math.floor(Math.min(...asked.map((i) => i.e.made)) / 1000) - 60;
    const removals = git(["--literal-pathspecs", "log", `--since=${since}`, "--diff-filter=D", "--no-renames", "--relative", "--name-only", "--format=%x1e%H%x1f%B%x1f", "HEAD", "--", ...paths], hunchDir)
      .split("\x1e").filter(Boolean).map((row) => { const [sha = "", body = "", names = ""] = row.split("\x1f"); return { sha, body, names: names.split("\n").filter(Boolean) }; });
    const stays = (i: typeof items[number], removal: typeof removals[number]): boolean => {
      if (!/^(?:This reverts commit [0-9a-f]{40}|Reverts \S*#\d+\s*$)/m.test(removal.body)) return false;
      if (i.commit) return true;
      const files = git(["log", "-1", "-m", "--first-parent", "--name-only", "--relative", "-z", "--format=", removal.sha], root).split("\0").filter((f) => f && !f.startsWith(".hunch/"));
      return !aboutAny(recordFiles(i.rec), files);
    };
    const removalOf = (i: typeof items[number]): typeof removals[number] | undefined => removals.find((r) => r.names.includes(i.e.path));
    here = here.filter((i) => { const removal = removalOf(i); return !inHead.has(i.e.path) && (!removal || stays(i, removal)); });
    // Its branch is still there, but what a revert took out here had arrived here before.
    here.push(...onLiveBranch.filter((i) => { const removal = removalOf(i); return !!removal && !inHead.has(i.e.path) && stays(i, removal) && git(["show", `${removal.sha}^:./${i.e.path}`], hunchDir) === i.e.text; }));
  }
  const carried = adrift.length ? carriedSomewhere(adrift.map((i) => i.e.path), hunchDir) : new Set<string>();
  return new Map([...here, ...adrift.filter((i) => !carried.has(i.e.path))].map((i) => [i.e.path, i.e]));
}

/** Of these record files, those some branch has in its tree. */
function carriedSomewhere(paths: readonly string[], hunchDir: string): Set<string> {
  const refs = git(["for-each-ref", "--count=100", "--format=%(refname)", "refs/heads", "refs/remotes"], hunchDir).split("\n").filter(Boolean);
  const names = refs.flatMap((r) => paths.map((p) => ({ p, at: `${r}:./${p}` })));
  const rows = git(["cat-file", "--batch-check=%(objecttype)"], hunchDir, names.map((n) => `${n.at}\n`).join("")).split("\n");
  return new Set(names.filter((_, i) => rows[i] === "blob").map((n) => n.p));
}
