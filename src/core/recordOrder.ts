/** The one order in which the records on a file are listed wherever a list is cut (edit hook, hunch_why,
 *  hunch_context, history files): what a person signed first, then the newest. Ids are hashes, so an
 *  order that ends in the id shows an arbitrary selection. */
import type { Bug, Constraint, Decision, Finding } from "./types.js";

type Listed = Decision | Constraint | Bug | Finding;

export const isSigned = (record: { provenance: { source?: string } }): boolean =>
  (record.provenance.source ?? "").split("+").includes("human_confirmed");

/** When a record was made, as far as it says; "" when it doesn't. */
export function recordedAt(record: Listed): string {
  if ("date" in record && record.date) return record.date;
  if ("observed_at" in record) return record.observed_at;
  return ("valid_from" in record && record.valid_from) || record.provenance.last_verified || "";
}

const over = (record: Listed): boolean => ("valid_to" in record && !!record.valid_to)
  || ("superseded_by" in record && !!record.superseded_by)
  || ("status" in record && ["superseded", "rejected", "retired"].includes(record.status));

export const signedThenNewest = (a: Listed, b: Listed): number =>
  Number(isSigned(b)) - Number(isSigned(a)) || newestFirst(a, b);

export function newestFirst(a: Listed, b: Listed): number {
  const at = recordedAt(b).localeCompare(recordedAt(a));
  return at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const SEVERITY: Record<string, number> = { advisory: 1, warning: 2, blocking: 3, low: 1, medium: 2, high: 3, critical: 4 };

/** What holds before what is over, then the most severe, then signed before unsigned, then the newest. */
export const listingOrder = (a: Listed, b: Listed): number =>
  Number(over(a)) - Number(over(b))
  || (SEVERITY[(b as { severity?: string }).severity ?? ""] ?? 0) - (SEVERITY[(a as { severity?: string }).severity ?? ""] ?? 0)
  || signedThenNewest(a, b);
