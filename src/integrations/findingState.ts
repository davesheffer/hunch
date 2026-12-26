/** What the commits since say about a finding: one that names it as fixed settles it, and one that
 *  only changed its file makes it worth a second look. */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { settledBy, standing, type Told } from "../core/findingFix.js";
import { writeFileAtomic } from "../core/io.js";
import { isUnsettled, type Finding } from "../core/types.js";
import { changedSince, commitsSaying, currentBranch, headSha } from "../extractors/git.js";
import { resolveDefaultBranch } from "../extractors/workspaces.js";
import type { HunchStore } from "../store/hunchStore.js";

const FIXED_BY = "fixed-by:";
/** When somebody last looked at it. */
const seenAt = (f: Finding): number => Math.max(Date.parse(f.observed_at) || 0, Date.parse(f.provenance.last_verified ?? "") || 0);

export interface Settled { id: string; title: string; sha: string; reopened: boolean }
type Home = "public" | "private";

/** Settle the findings a commit says it fixes, and open one again whose fix was reverted. A record
 *  committed here follows this branch; one kept outside follows the default branch, since everybody
 *  reads it. */
export function settleFindings(store: HunchStore, root: string, which: readonly Home[] = ["public", "private"], write = true): { settled: Settled[]; homes: Set<Home> } {
  const settled: Settled[] = [], homes = new Set<Home>();
  if (store.workingPrivately) return { settled, homes };
  for (const home of which) {
    const byCommit = (f: Finding): boolean => f.triage === "resolved" && f.provenance.evidence.includes(`${FIXED_BY}${f.resolved_commit}`);
    const findings = store.recsInHome("findings", home).filter((f) => isUnsettled(f) || byCommit(f));
    if (!findings.length) continue;
    const main = home === "private" ? resolveDefaultBranch(root) : null;
    const refs = !main ? ["HEAD"] : currentBranch(root) === main.name ? ["HEAD", main.ref] : [main.ref];
    const { stand, undone } = standing(commitsSaying(["fnd_", "^Revert ", "This reverts commit "], Math.min(...findings.map((f) => Date.parse(f.observed_at) || 0)), refs, root));
    const fixes = new Map<string, Told>();
    for (const c of stand) for (const id of settledBy(c.subject, c.body)) if (!fixes.has(id)) fixes.set(id, c);
    for (const f of findings) {
      const fix = fixes.get(f.id), open = isUnsettled(f), undo = open ? undefined : undone.get(f.resolved_commit!);
      let next: Finding | null = null;
      // Git keeps whole seconds. A look at it after the commit counts for more than the commit.
      if (open && fix && fix.at + 1000 > seenAt(f)) next = { ...f, triage: "resolved", resolved_commit: fix.sha, provenance: { ...f.provenance, evidence: [...f.provenance.evidence, `${FIXED_BY}${fix.sha}`] } };
      else if (undo && !fix) next = { ...f, triage: "open", resolved_commit: null, provenance: { ...f.provenance, evidence: [...f.provenance.evidence, `fix-reverted-by:${undo}`] } };
      if (!next) continue;
      if (write) { if (home === "private") store.putPrivate("findings", next); else store.json.put("findings", next); }
      homes.add(home);
      settled.push({ id: f.id, title: f.title, sha: open ? fix!.sha : undo!, reopened: !open });
    }
  }
  return { settled, homes };
}

/** Left after a commit that settles a finding kept in this repository. Written at once, the finding
 *  would be a tracked file changed right after the commit, and `npm version` and other release tools
 *  refuse that: the next commit settles it and takes it along. */
const WAITING = [".hunch-cache", "findings-to-settle"];
export function settleWithNextCommit(store: HunchStore, root: string): void {
  if (!settleFindings(store, root, ["public"], false).settled.length) return;
  mkdirSync(join(root, WAITING[0]!), { recursive: true });
  writeFileAtomic(join(root, ...WAITING), "");
}
export const findingsWait = (root: string): boolean => existsSync(join(root, ...WAITING));
export function settleWaiting(store: HunchStore, root: string): boolean {
  rmSync(join(root, ...WAITING), { force: true });
  return settleFindings(store, root, ["public"]).settled.length > 0;
}

/** What `hunch sync` prints for each. */
export const settledLine = (s: Settled): string => s.reopened
  ? `Opened finding ${s.id} again, because commit ${s.sha.slice(0, 8)} reverted its fix: "${s.title}"`
  : `Settled finding ${s.id}, fixed by commit ${s.sha.slice(0, 8)}: "${s.title}"`;

const CACHE = [".hunch-cache", "findings-changed.json"];
/** Each finding with a note when a commit changed its file after it was last looked at. `again`
 *  asks Git, once per state of the code; without it a hook takes what is kept. */
export function withChanges(root: string, findings: readonly Finding[], again = false): (Finding & { changed?: true })[] {
  if (!findings.length) return [];
  let kept: { head?: string; asked?: string[]; changed?: string[] } = {};
  try { kept = JSON.parse(readFileSync(join(root, ...CACHE), "utf8")) as typeof kept ?? {}; } catch { /* nothing kept */ }
  const key = (f: Finding): string => `${f.id}@${seenAt(f)}`, keys = findings.map(key);
  let changed = new Set(Array.isArray(kept.changed) ? kept.changed : []);
  const head = again ? headSha(root) : "";
  if (head && (kept.head !== head || !keys.every((k) => kept.asked?.includes(k)))) {
    const files = [...new Set(findings.flatMap((f) => f.affected_files.filter((x) => x && !/[*?]/.test(x) && !x.startsWith("private:"))))];
    const last = changedSince(files, Math.min(...findings.map(seenAt)), root);
    const under = (named: string): number => Math.max(0, ...[...last].filter(([file]) => file === named || file.startsWith(`${named.replace(/\/$/, "")}/`)).map(([, at]) => at));
    changed = new Set(findings.filter((f) => f.affected_files.some((x) => under(x) > seenAt(f))).map(key));
    try {
      mkdirSync(join(root, CACHE[0]!), { recursive: true });
      writeFileAtomic(join(root, ...CACHE), JSON.stringify({ head, asked: keys, changed: [...changed] }));
    } catch { /* only a cache */ }
  }
  return findings.map((f) => (changed.has(key(f)) ? { ...f, changed: true as const } : f));
}
