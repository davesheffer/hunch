/**
 * Rank the live store by a delegated agent's brief (Fix: a subagent used to get
 * the same fixed top-8 constraints whatever it was asked to do).
 *
 * The brief goes through the same selection machinery as a prompt (selectForTask).
 * Every record it qualifies is kept (a constraint the brief matches by words needs no
 * path hit); the scope filter only governs ADDING further constraints, those whose scope
 * matches a path the brief names or a file of a selected record. Blocking come first.
 * Records the blocking floor adds are reported apart (`floorIds`): they are not matches
 * for the brief. Constraints reached only through a selected record's files are reported apart
 * too (`extraIds`) and only fill slots left after the brief-qualified records. PURE: no fs, no store.
 */
import { stripHostBlocks } from "./correction.js";
import { pathMatchesGlob } from "./glob.js";
import { liveSelectionRecords, promptPaths, selectForTask, type TaskSelectionKind, type TaskSelectionRecords } from "./taskSelection.js";
import type { Bug, Constraint, Decision, Finding } from "./types.js";

export const SUBAGENT_GROUNDING_CAP = 8;

export type BriefRecord =
  | { kind: "constraint"; id: string; rec: Constraint }
  | { kind: "decision"; id: string; rec: Decision }
  | { kind: "bug"; id: string; rec: Bug }
  | { kind: "finding"; id: string; rec: Finding };

const SEV_RANK = { blocking: 0, warning: 1, advisory: 2 } as const;

function filesOf(r: BriefRecord): readonly string[] {
  return r.kind === "constraint" ? r.rec.scope : r.kind === "decision" ? r.rec.related_files : r.rec.affected_files;
}

export function rankRecordsForBrief(all: TaskSelectionRecords, brief: string, opts: { root?: string; pathExists?: (p: string) => boolean; cap?: number } = {}): BriefRecord[] {
  const cap = opts.cap ?? SUBAGENT_GROUNDING_CAP;
  const live = liveSelectionRecords(all);
  const text = stripHostBlocks(brief);
  const selection = selectForTask(live, text, { k: cap, root: opts.root, pathExists: opts.pathExists });
  if (!selection.qualifying.length) return [];
  const byId = new Map<string, BriefRecord>();
  for (const rec of live.constraints) byId.set(rec.id, { kind: "constraint", id: rec.id, rec });
  for (const rec of live.decisions) byId.set(rec.id, { kind: "decision", id: rec.id, rec });
  for (const rec of live.bugs) byId.set(rec.id, { kind: "bug", id: rec.id, rec });
  for (const rec of live.findings) byId.set(rec.id, { kind: "finding", id: rec.id, rec });
  const ordered = selection.qualifying.map((id) => byId.get(id)).filter((r): r is BriefRecord => !!r);
  const briefPaths = promptPaths(text, opts.root).filter((p) => opts.pathExists ? opts.pathExists(p) : p.includes("/"));
  const knownFiles = [...briefPaths, ...ordered.filter((r) => r.kind !== "constraint").flatMap((r) => [...filesOf(r)])];
  const inScope = (c: Constraint) => c.scope.some((glob) => knownFiles.some((file) => pathMatchesGlob(file, glob)));
  const kept = ordered;
  // Constraints a selected record's files reach but the term score missed.
  const have = new Set(kept.map((r) => r.id));
  const extra: BriefRecord[] = live.constraints.filter((c) => !have.has(c.id) && inScope(c)).map((rec) => ({ kind: "constraint" as const, id: rec.id, rec }));
  // Brief-qualified records keep their own rank; scope-adjacent constraints only fill the slots left under the cap.
  const extraSorted = extra.filter((r): r is Extract<BriefRecord, { kind: "constraint" }> => r.kind === "constraint")
    .sort((a, b) => SEV_RANK[a.rec.severity] - SEV_RANK[b.rec.severity])
    .slice(0, Math.max(0, cap - kept.length));
  const ordered2: BriefRecord[] = [...kept, ...extraSorted];
  if (!ordered2.length) return [];
  const floored = blockingFloor(live, ordered2, cap);
  const fromBrief = new Set(ordered2.map((r) => r.id));
  const floorIds = new Set(floored.records.filter((r) => !fromBrief.has(r.id)).map((r) => r.id));
  const extraIds = new Set(extraSorted.filter((r) => floored.records.some((x) => x.id === r.id)).map((r) => r.id));
  return Object.assign(floored.records, { moreBlocking: floored.more, floorIds, extraIds });
}

/** A delegated agent never starts without the blocking invariants: when `ranked` carries none, prepend up to 3
 *  live blocking constraints (the rest are counted in `more` for a pointer line), then apply the cap. */
export function blockingFloor(live: TaskSelectionRecords, ranked: BriefRecord[], cap = SUBAGENT_GROUNDING_CAP): { records: BriefRecord[]; more: number } {
  const blocking = live.constraints.filter((c) => c.severity === "blocking").map((rec) => ({ kind: "constraint" as const, id: rec.id, rec }));
  const records = ranked.some((r) => r.kind === "constraint" && r.rec.severity === "blocking")
    ? ranked.slice(0, cap)
    : [...blocking.slice(0, 3), ...ranked].slice(0, cap);
  // `more` counts every live blocking constraint the subagent did not get, so the pointer line shows whenever one is left out.
  const got = new Set(records.map((r) => r.id));
  return { records, more: blocking.filter((b) => !got.has(b.id)).length };
}

export const KIND_PLURAL: Record<TaskSelectionKind, "constraints" | "decisions" | "bugs" | "findings"> = {
  constraint: "constraints", decision: "decisions", bug: "bugs", finding: "findings",
};
