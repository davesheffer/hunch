/**
 * Deterministic repair of a decision's commit provenance after a squash-merge.
 *
 * A squash-merge lands ONE new commit on the target branch; the original
 * per-commit SHAs are never its ancestors, so a decision citing one of them
 * becomes orphaned. This module matches each orphaned decision to exactly one
 * newly merged commit: the candidate
 * with the same patch-id, or failing that the ONE commit of the whole history
 * since then that carries most of the original's changed lines. File names only
 * say that it is worth looking. Zero or multiple qualifying commits means "don't
 * guess" — same discipline as repair.ts's rename-repair.
 */
import { createHash } from "node:crypto";
import type { Decision } from "./types.js";
import type { CommitCandidate, CommitRepairStatus } from "../extractors/git.js";
import { replaceExact } from "./refrepair.js";

/** One proposed provenance fix: decision `id` cites `from`, which should cite `to`. */
export interface CommitRewrite {
  id: string;
  from: string;
  to: string;
}

/** Bind review to the ordered queue and which targets are currently resolvable.
 * Queue order matters: duplicate decision ids use first-match selection. */
export function commitRepairReviewHash(queued: readonly CommitRewrite[], withheld: ReadonlySet<CommitRewrite> = new Set()): string {
  const snapshot = queued.map((r) => ({ id: r.id, from: r.from, to: r.to, withheld: withheld.has(r) }));
  return `sha256:${createHash("sha256").update(JSON.stringify(snapshot)).digest("hex")}`;
}

/**
 * Tombstone for a rewrite a human explicitly rejected with `--drop`. The key is
 * the full `{id, from, to}` triple, not just `{id, from}`: a later merge that
 * proposes a DIFFERENT `to` for the same `{id, from}` is a new proposal and
 * must surface normally.
 */
export interface DroppedRewrite {
  id: string;
  from: string;
  to: string;
}

export interface CommitRepairPlan {
  rewrites: CommitRewrite[];
  /** Distinct decision ids the rewrites touch. */
  records: string[];
  /** Decisions whose files point at a commit, while their content fits none or several. */
  unsure?: CommitDoubt[];
}

/** A decision whose new commit can't be told; `fits` holds the commits that carry its change. */
export interface CommitDoubt {
  id: string;
  from: string;
  /** The commits that carry its change; null when git could not compare them. */
  fits: string[] | null;
}

/** Evidence prefix for the `git patch-id --stable` recorded when the decision was captured. */
export const PATCH_ID_PREFIX = "patch-id:";

/** The patch-id recorded in a decision's evidence at capture time, or null. Trusted
 *  only while the evidence still cites the decision's own commit: a record re-pointed
 *  at another commit without its evidence would otherwise carry a stale tag. */
export function recordedPatchId(d: Decision): string | null {
  if (!d.commit || !d.provenance.evidence.includes(`commit:${d.commit}`)) return null;
  const hit = d.provenance.evidence.find((e) => e.startsWith(PATCH_ID_PREFIX));
  const id = hit?.slice(PATCH_ID_PREFIX.length) ?? "";
  return /^[0-9a-f]{40,64}$/.test(id) ? id : null;
}

/** True when a scope entry can serve as an exact match key (non-empty, no glob metacharacters). */
function isExactScope(entry: string): boolean {
  return entry.length > 0 && !/[*?[\]{}]/.test(entry);
}

/** Live decisions whose cited commit is orphaned (unresolvable/unknown/current are excluded).
 *  A "missing" commit (object gone from a complete clone) counts only when the
 *  decision recorded its patch-id at capture: that is the one signal still
 *  available to match it without the object. */
export function orphanedCommitDecisions(
  decisions: readonly Decision[],
  status: (sha: string) => CommitRepairStatus,
): Decision[] {
  return decisions.filter((d) => {
    if (d.status === "superseded" || d.status === "rejected" || !d.commit) return false;
    const s = status(d.commit);
    return s === "orphaned" || (s === "missing" && recordedPatchId(d) !== null);
  });
}

/** Match each orphaned decision to exactly one candidate. A candidate with the
 *  same `git patch-id --stable` as the orphaned commit (a rebase- or
 *  single-commit squash-merge of it) is the strong match and wins. Only when
 *  no candidate shares the patch-id, and a candidate changed all of the
 *  decision's related_files (non-empty, no globs), is the content compared --
 *  needed for a squash of several commits, whose patch-id never equals any one
 *  of them. `carrying` answers for the whole history, not only the candidates:
 *  shared files like README.md often have one wrong superset in a range (#450),
 *  while the right commit came in earlier. Null from it means git can't tell.
 *  When the orphaned commit object is gone (branch deleted + gc, or a clone
 *  that never fetched it), its patch-id can't be recomputed; the one recorded
 *  in evidence at capture time stands in, so a rebase/merge-queue rewrite
 *  still gets the strong match. */
export function planCommitRepair(
  orphaned: readonly Decision[],
  candidates: readonly CommitCandidate[],
  patchIdOf: (sha: string) => string | null = () => null,
  isMissing: (d: Decision) => boolean = () => false,
  carrying: (sha: string) => readonly string[] | null = () => null,
): CommitRepairPlan {
  const rewrites: CommitRewrite[] = [];
  const unsure: CommitDoubt[] = [];
  for (const d of orphaned) {
    const patchId = patchIdOf(d.commit!) ?? recordedPatchId(d);
    if (patchId) {
      const same = candidates.filter((c) => patchIdOf(c.sha) === patchId);
      if (same.length === 1) {
        rewrites.push({ id: d.id, from: d.commit!, to: same[0]!.sha });
        continue;
      }
      if (same.length > 1) continue; // ambiguous: never guess
    }
    // A missing commit's diff can't be inspected, so a file-overlap guess about it
    // can't be reviewed either: only the patch-id match above is allowed.
    if (isMissing(d)) continue;
    const scope = (d.related_files ?? []).filter(isExactScope);
    if (scope.length === 0) continue;
    if (!candidates.some((c) => scope.every((f) => c.files.includes(f)))) continue;
    const fits = carrying(d.commit!);
    if (!fits) { unsure.push({ id: d.id, from: d.commit!, fits: null }); continue; }
    if (fits.length === 1) rewrites.push({ id: d.id, from: d.commit!, to: fits[0]! });
    else unsure.push({ id: d.id, from: d.commit!, fits: [...fits] });
  }
  return { rewrites, records: [...new Set(rewrites.map((r) => r.id))], unsure };
}

/** Queued entries that are still answerable: the decision exists, still cites `from`, and is live. */
export function liveRewrites(queued: readonly CommitRewrite[], decisions: readonly Decision[]): CommitRewrite[] {
  const byId = new Map(decisions.map((d) => [d.id, d] as const));
  return queued.filter((r) => {
    const d = byId.get(r.id);
    return !!d && d.commit === r.from && d.status !== "superseded" && d.status !== "rejected";
  });
}

/**
 * Queued entries whose decision IS visible but moved on (different or null
 * commit) or was superseded/rejected. An id absent from `decisions` is never
 * dead: absence comes from the reader's view (a branch checkout, an unmounted
 * private overlay) and the CLI deletes whatever this returns. Caveat: a decision
 * that differs between branches could still read as "moved on".
 */
export function deadRewrites(queued: readonly CommitRewrite[], decisions: readonly Decision[]): CommitRewrite[] {
  const byId = new Map(decisions.map((d) => [d.id, d] as const));
  return queued.filter((r) => {
    const d = byId.get(r.id);
    if (!d) return false;
    return d.commit !== r.from || d.status === "superseded" || d.status === "rejected";
  });
}

/** Ids of `toApply` whose decision is visible, whether or not the rewrite changed it. */
export function resolvedRewriteIds(toApply: readonly CommitRewrite[], decisions: readonly Decision[]): Set<string> {
  const visible = new Set(decisions.map((d) => d.id));
  return new Set(toApply.filter((r) => visible.has(r.id)).map((r) => r.id));
}

const tripleKey = (r: { id: string; from: string; to: string }): string => JSON.stringify([r.id, r.from, r.to]);

/** Drop rewrites whose exact {id, from, to} triple is tombstoned. A plain filter: survivors keep identity. */
export function withoutDropped<T extends CommitRewrite>(rewrites: readonly T[], dropped: readonly DroppedRewrite[]): T[] {
  if (dropped.length === 0) return [...rewrites];
  const keys = new Set(dropped.map(tripleKey));
  return rewrites.filter((r) => !keys.has(tripleKey(r)));
}

/** `existing` followed by the entries of `newly` whose exact triple is not already tombstoned. */
export function addDropped(newly: readonly DroppedRewrite[], existing: readonly DroppedRewrite[]): DroppedRewrite[] {
  const keys = new Set(existing.map(tripleKey));
  const out = [...existing];
  for (const n of newly) {
    const k = tripleKey(n);
    if (keys.has(k)) continue;
    keys.add(k);
    out.push(n);
  }
  return out;
}

/**
 * Fresh detections first, then the queued entries they did not override. A fresh
 * entry overrides only the FIRST queued entry with its id (see `firstFor`);
 * later duplicate-id siblings survive untouched.
 */
export function mergeRewrites(fresh: readonly CommitRewrite[], queued: readonly CommitRewrite[]): CommitRewrite[] {
  const overridden = new Set<CommitRewrite>();
  for (const f of fresh) {
    const hit = firstFor(queued, f.id);
    if (hit) overridden.add(hit);
  }
  return [...fresh, ...queued.filter((q) => !overridden.has(q))];
}

/**
 * Split entries by whether their proposed `to` resolves here. `existing === null`
 * means the check could not run, so it fails open (everything applicable).
 * Order and object references are preserved.
 */
export function withheldForUnresolvableTo(
  toApply: readonly CommitRewrite[],
  existing: ReadonlySet<string> | null,
): { applicable: CommitRewrite[]; withheld: CommitRewrite[] } {
  if (existing === null) return { applicable: [...toApply], withheld: [] };
  const applicable: CommitRewrite[] = [];
  const withheld: CommitRewrite[] = [];
  for (const r of toApply) (existing.has(r.to) ? applicable : withheld).push(r);
  return { applicable, withheld };
}

/** The single first-match rule for duplicate decision ids. */
export function firstFor<T extends { id: string }>(entries: readonly T[], id: string): T | undefined {
  return entries.find((e) => e.id === id);
}

/** The plan's rewrite for `id` (first match). */
export function pickRewrite(plan: CommitRepairPlan, id: string): CommitRewrite | undefined {
  return firstFor(plan.rewrites, id);
}

/**
 * Pure: apply the plan's rewrite to a decision. Returns the same reference when
 * there is no entry or the record moved on (`commit` no longer equals `from`);
 * otherwise a copy with `commit` and the `commit:<from>` evidence moved to `to`
 * (deduped if `to` was already cited). The recorded `patch-id:` tag is replaced
 * with `to`'s patch-id when known, else removed: after a file-match repair onto a
 * multi-commit squash the old value no longer describes the cited commit.
 */
export function repairDecisionCommit(d: Decision, plan: CommitRepairPlan, toPatchId: string | null = null): Decision {
  const entry = pickRewrite(plan, d.id);
  if (!entry || d.commit !== entry.from) return d;
  const evidence = replaceExact(d.provenance.evidence, `commit:${entry.from}`, `commit:${entry.to}`).values
    .filter((e) => !e.startsWith(PATCH_ID_PREFIX));
  // The clone the work was done in still needs to know where the branch was (`settleLandings`).
  if (evidence.some((e) => e.startsWith("unmerged:")) && !evidence.some((e) => e.startsWith("work:"))) evidence.push(`work:${entry.from}`);
  if (toPatchId && evidence.includes(`commit:${entry.to}`)) evidence.push(`${PATCH_ID_PREFIX}${toPatchId}`);
  return {
    ...d,
    commit: entry.to,
    provenance: { ...d.provenance, evidence },
  };
}
