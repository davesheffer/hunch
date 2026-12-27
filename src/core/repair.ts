/**
 * Self-repair (Phase 5 slice 1): heal memory bindings after a rename/move, with
 * ZERO guessing. Git's own rename detection (-M) is the only source of old→new
 * pairs. An exact path follows its file; a folder, or a glob below one, follows
 * only when the whole folder moved to one new place. Anything ambiguous is left
 * alone. Deleted paths stay the drift detector's job.
 *
 * Per §59.5: safe repairs auto-apply in the background; anything this planner cannot
 * prove safe simply isn't in the plan. Pure — no store, no git, no IO; the sync path,
 * the pre-commit fold and `hunch repair` share it.
 */
import { isExclusion, pathMatchesGlob, scopeCovers } from "./glob.js";
import type { Bug, Constraint, Decision, Finding } from "./types.js";

export interface RenamePair {
  before: string;
  after: string;
}

export interface BindingRewrite {
  kind: "decisions" | "constraints" | "bugs" | "findings";
  id: string;
  /** which binding field was healed (for the receipt / commit message). */
  field: "related_files" | "tripwire.scope" | "scope" | "affected_files";
  from: string;
  to: string;
  /** `to` comes in addition to `from`, which stays. */
  grows?: true;
}

export interface RepairPlan {
  rewrites: BindingRewrite[];
  /** record ids touched, deduped — the mutation surface. */
  records: string[];
}

/** Whether `from` moved to `to` as a whole: nothing is left in the one, nothing else was in the other. */
export type MovedWhole = (from: string, to: string) => boolean;

/** What an entry stands on: its path, or the folder before the first wildcard. "" for the whole project. */
export function footing(entry: string): string {
  if (isExclusion(entry)) return footing(entry.slice(1));
  const at = entry.search(/[*?]|\{[^{}]*,/);
  return at < 0 ? entry.replace(/\/+$/, "") : entry.slice(0, Math.max(0, entry.lastIndexOf("/", at)));
}

/** Where a path or glob is after these renames, or null when Git does not prove one answer. */
export function follower(renames: readonly RenamePair[], movedWhole: MovedWhole = () => false): (entry: string) => string | null {
  const files = new Map(renames.map((r) => [r.before, r.after]));
  const folders = new Map<string, string | null>();
  const folderTo = (folder: string): string | null => {
    let to = folders.get(folder);
    if (to !== undefined) return to;
    const inside = renames.filter((r) => r.before.startsWith(`${folder}/`));
    const targets = new Set(inside.flatMap((r) => { const rest = r.before.slice(folder.length); return r.after.endsWith(rest) ? [r.after.slice(0, -rest.length)] : []; }));
    const [one = ""] = targets;
    to = targets.size === 1 && one && inside.every((r) => r.after.startsWith(`${one}/`)) && movedWhole(folder, one) ? one : null;
    folders.set(folder, to);
    return to;
  };
  const follow = (entry: string): string | null => {
    // What a scope leaves out follows its file too, or the move would put it under the rule.
    if (isExclusion(entry)) { const to = follow(entry.slice(1)); return to && `!${to}`; }
    const file = files.get(entry);
    if (file) return file;
    const folder = files.size ? footing(entry) : "";
    const to = folder && folderTo(folder);
    return to ? to + entry.slice(folder.length) : null;
  };
  return follow;
}

/** Files that left a rule's folders in one commit, of how many it covered before. `add`: the entries
 *  that keep them covered, null when they went to no single place. */
export interface ScopeGrowth { moved: number; of: number; from: string[]; places: string[]; add: Array<{ from: string; to: string }> | null }
export type FilesUnder = (folder: string, when: "before" | "after") => readonly string[] | null;

const MAX_ADDED = 20;

/** What a rule loses when at least half of its files leave a folder that stays: usually a package made
 *  of it, with a re-export left behind. Fewer than that is somebody taking a file out of the rule. */
export function scopeGrowth(scope: readonly string[], renames: readonly RenamePair[], movedWhole: MovedWhole, under: FilesUnder): ScopeGrowth | null {
  if (!renames.some((r) => scopeCovers(r.before, scope))) return null;
  const follow = follower(renames, movedWhole);
  const now = scope.map((e) => follow(e) ?? e);
  const left = renames.filter((r) => scopeCovers(r.before, scope) && !scopeCovers(r.after, now));
  const folders = left.length ? scope.filter((e, i) => !e.startsWith("!") && now[i] === e && footing(e) && left.some((r) => r.before.startsWith(`${footing(e)}/`) && pathMatchesGlob(r.before, e))) : [];
  if (!folders.length) return null;
  const had = new Set(folders.flatMap((e) => (under(footing(e), "before") ?? []).filter((f) => scopeCovers(f, scope))));
  const gone = left.filter((r) => had.has(r.before));
  if (!gone.length || gone.length * 2 < had.size) return null;
  const add = new Map<string, string>();
  let clear = true;
  for (const entry of folders) {
    const folder = footing(entry), mine = gone.filter((r) => pathMatchesGlob(r.before, entry));
    if (!mine.length) continue;
    const to = new Set(mine.map((r) => { const rest = r.before.slice(folder.length); return r.after.endsWith(rest) ? r.after.slice(0, -rest.length) : ""; }));
    const [one = ""] = to;
    const holds = to.size === 1 && one ? under(one, "after") : null;
    const came = new Set(mine.map((r) => r.after));
    if (holds?.length && holds.every((f) => came.has(f))) {
      add.set(one + entry.slice(folder.length), entry);
      for (const out of scope) if (out.startsWith(`!${folder}/`)) add.set(`!${one}${out.slice(folder.length + 1)}`, entry);
    } else if (mine.length <= MAX_ADDED && ((to.size === 1 && one) || new Set([...came].map(dirOf)).size === 1)) for (const f of came) add.set(f, entry);
    else clear = false;
  }
  return {
    moved: gone.length, of: had.size, from: folders, places: [...new Set(gone.map((r) => dirOf(r.after)))],
    add: clear ? [...add].filter(([e]) => !scope.includes(e)).map(([e, from]) => ({ from, to: e })) : null,
  };
}
const dirOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf("/")));

/** For a change being judged: the entries together with every renamed file they covered under its
 *  earlier name, where that place no longer exists. */
export function withEarlierNames(entries: readonly string[], renames: readonly RenamePair[], gone: (folder: string) => boolean): string[] {
  const out = new Set(entries);
  for (const entry of entries) {
    const folder = footing(entry);
    if (!folder) continue;
    const bang = isExclusion(entry) ? "!" : "", place = entry.slice(bang.length);
    for (const r of renames) {
      if (r.before === place || (r.before.startsWith(`${folder}/`) && pathMatchesGlob(r.before, place) && gone(folder))) out.add(bang + r.after);
    }
  }
  return out.size === entries.length ? entries as string[] : [...out];
}

/** Whether an entry of an old scope is only missing from `now` because its files moved: everything it
 *  covered is covered there under the new name. */
export function onlyMoved(entry: string, now: readonly string[], renames: readonly RenamePair[], gone: (folder: string) => boolean): boolean {
  const moved = withEarlierNames([entry], renames, gone).slice(1);
  return moved.length > 0 && moved.every((f) => now.some((n) => pathMatchesGlob(f, n)));
}

/** The same for a whole record. Untouched records come back as they are. For reading, never to be saved. */
export function readWithEarlierNames<R extends object>(record: R, renames: readonly RenamePair[], gone: (folder: string) => boolean): R {
  const more = (list: readonly string[]): string[] => withEarlierNames(list, renames, gone);
  let out = record as Record<string, unknown>;
  for (const field of ["related_files", "affected_files", "scope"]) {
    const list = out[field];
    if (!Array.isArray(list)) continue;
    const next = more(list as string[]);
    if (next !== list) out = { ...out, [field]: next };
  }
  const wires = out.rejected_tripwires;
  if (Array.isArray(wires) && wires.some((w: { scope: string[] }) => more(w.scope) !== w.scope)) {
    out = { ...out, rejected_tripwires: wires.map((w: { scope: string[] }) => ({ ...w, scope: more(w.scope) })) };
  }
  return out as R;
}

/** Extract the rename pairs from a commit's change records (already 1:1 by git -M). */
export function renamesOf(changes: ReadonlyArray<{ status: string; before: string | null; after: string | null }>): RenamePair[] {
  return changes
    .filter((c) => c.status === "renamed" && c.before && c.after && c.before !== c.after)
    .map((c) => ({ before: c.before!, after: c.after! }));
}

/** Plan every safe rewrite; live records only (a superseded/retired record's history stays as written). */
export function planRepair(
  renames: readonly RenamePair[],
  decisions: readonly Decision[],
  constraints: readonly Constraint[],
  more: { bugs?: readonly Bug[]; findings?: readonly Finding[]; movedWhole?: MovedWhole; under?: FilesUnder; mayGrow?: (c: Constraint) => boolean } = {},
): RepairPlan {
  const rewrites: BindingRewrite[] = [];
  if (!renames.length) return { rewrites, records: [] };
  const follow = follower(renames, more.movedWhole);
  const add = (kind: BindingRewrite["kind"], id: string, field: BindingRewrite["field"], entries: readonly string[] | undefined): void => {
    for (const from of entries ?? []) { const to = follow(from); if (to) rewrites.push({ kind, id, field, from, to }); }
  };

  for (const d of decisions) {
    if (d.status === "superseded" || d.status === "rejected") continue;
    add("decisions", d.id, "related_files", d.related_files);
    for (const tw of d.rejected_tripwires ?? []) add("decisions", d.id, "tripwire.scope", tw.scope);
  }
  for (const c of constraints) if (c.status !== "retired") {
    add("constraints", c.id, "scope", c.scope);
    const grown = more.under && more.movedWhole && more.mayGrow?.(c) !== false ? scopeGrowth(c.scope, renames, more.movedWhole, more.under) : null;
    for (const g of grown?.add ?? []) rewrites.push({ kind: "constraints", id: c.id, field: "scope", ...g, grows: true });
  }
  for (const b of more.bugs ?? []) add("bugs", b.id, "affected_files", b.affected_files);
  for (const f of more.findings ?? []) if (f.triage !== "resolved" && f.triage !== "stale") add("findings", f.id, "affected_files", f.affected_files);
  return { rewrites, records: [...new Set(rewrites.map((r) => `${r.kind}:${r.id}`))] };
}

function rewritten(entries: readonly string[] | undefined, mine: readonly BindingRewrite[], field: BindingRewrite["field"]): string[] {
  return [...new Set([...(entries ?? []).map((e) => mine.find((r) => r.field === field && !r.grows && r.from === e)?.to ?? e), ...mine.filter((r) => r.field === field && r.grows).map((r) => r.to)])];
}

/** Apply a plan's rewrites to one decision (pure — returns the healed copy, or the
 *  original reference when nothing in the plan touches it). */
export function repairDecision(d: Decision, plan: RepairPlan): Decision {
  const mine = plan.rewrites.filter((r) => r.kind === "decisions" && r.id === d.id);
  if (!mine.length) return d;
  return {
    ...d,
    related_files: rewritten(d.related_files, mine, "related_files"),
    rejected_tripwires: (d.rejected_tripwires ?? []).map((tw) => ({ ...tw, scope: rewritten(tw.scope, mine, "tripwire.scope") })),
  };
}

/** Apply a plan's rewrites to one constraint (pure). */
export function repairConstraint(c: Constraint, plan: RepairPlan): Constraint {
  const mine = plan.rewrites.filter((r) => r.kind === "constraints" && r.id === c.id);
  return mine.length ? { ...c, scope: rewritten(c.scope, mine, "scope") } : c;
}

/** The same for a bug or a finding. */
export function repairAffected<R extends Bug | Finding>(kind: "bugs" | "findings", r: R, plan: RepairPlan): R {
  const mine = plan.rewrites.filter((x) => x.kind === kind && x.id === r.id);
  return mine.length ? { ...r, affected_files: rewritten(r.affected_files, mine, "affected_files") } : r;
}
