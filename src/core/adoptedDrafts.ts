/** Drafts that were accepted in bulk, and taking that back (`hunch adopt-drafts --undo`). */
import type { Decision } from "./types.js";
import { machineMade } from "./statedReason.js";

/** Written into a draft's evidence by `hunch adopt-drafts`, so that it can be told from one accepted otherwise. */
const ADOPTED = "adopted in bulk ", UNADOPTED = "adoption taken back ";
export const adoptedNote = (now: string): string => `${ADOPTED}${now}`;

/** `edited 2026-01-01T…: reason`, as the commands that change one record write it. */
const HANDLED = /^(?:edited|relinked|restored) \d{4}-\d\d-\d\dT/;

/** Accepted, live, and written by a capture alone: nobody signed it, gave it a topic, put it in the
 *  place of another decision or changed it on purpose. */
export function mayGoBackToDraft(d: Decision, replaces: ReadonlySet<string>): boolean {
  return d.status === "accepted" && machineMade(d) && !d.superseded_by && !d.valid_to && !d.topic && !d.supersedes && !replaces.has(d.id)
    && !d.provenance.evidence.some((e) => HANDLED.test(e));
}
/** The decisions some other one says it was replaced by. */
export const replacers = (all: readonly Decision[]): Set<string> => new Set(all.flatMap((d) => d.superseded_by ? [d.superseded_by] : []));

export const knownAdopted = (d: Decision): boolean => d.provenance.evidence.some((e) => e.startsWith(ADOPTED));

export function backToDraft(d: Decision, now: string): Decision {
  return { ...d, status: "proposed", provenance: { ...d.provenance, last_verified: now, evidence: [...d.provenance.evidence.filter((e) => !e.startsWith(ADOPTED)), `${UNADOPTED}${now}`] } };
}
