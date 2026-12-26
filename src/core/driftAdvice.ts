import type { DriftFinding, DriftKind } from "./drift.js";

/** What to do about each kind of drift, in one line. Every kind has one: a finding without a way out
 *  reads as a broken loop. */
export const DRIFT_ADVICE: Record<DriftKind, string> = {
  "dead-ref": "Heal: update the decision's related_files, `hunch repair-ref <id> --from <old> --to <new>`, or replace the decision if it no longer applies.",
  supersede: "Heal: `hunch supersede <old> --by <new>` closes the old decision and links the two.",
  "doc-stale": "Heal: update the document's status to match reality.",
  "anchor-stale": "Heal: bring the file in line with the current decision. Only if the decision itself is wrong now, record a new one.",
  "doc-anchor-stale": "Heal: bring the text in line with the current decision, then put its id in the marker. Only if the decision itself is wrong now, record a new one.",
  "doc-anchor-dangling": "Heal: put the id of a decision that exists in the marker, or remove the marker.",
  "doc-names-replaced": "Heal: bring the text in line with the current decision and name that one instead.",
  "spec-file-moved": "Heal: put the new path in the document.",
  "doc-fence-unclosed": "Heal: close the code fence where the example ends; the markers below it count again.",
  "wiki-stale": "Heal: `hunch wiki --heal` writes only the outdated pages again.",
  "finding-stale": "Heal: look again. Settle it if it is solved, or save it again with the right file.",
  "premise-stale": "Heal: a person decides. Confirm the reason again, replace the decision or retire it; until then it keeps its authority.",
  "commit-unresolvable": "Heal: `hunch repair-provenance` shows a match if there is one. If the commit is gone from this clone, `git fetch origin refs/pull/<number>/head` usually brings it back.",
  "madr-stale": "Heal: `hunch export-adr` writes the decision documents again.",
  "madr-edited": "Heal: put the change into the decision and export again, or delete the hunch:generated marker to keep the file as your own.",
  "madr-orphan": "Heal: delete the file, or run `hunch export-adr`. If the decision became private, delete it: the file is public.",
};

/** The findings, each kind together and followed by its way out. */
export function driftLines(findings: readonly DriftFinding[], max = 50): string[] {
  const out: string[] = [];
  const shown = findings.slice(0, max);
  for (const kind of new Set(shown.map((f) => f.kind))) {
    for (const f of shown) if (f.kind === kind) out.push(`· [${kind}] ${f.id} — ${f.detail}`);
    out.push(`  ${DRIFT_ADVICE[kind]}`);
  }
  if (findings.length > max) out.push(`· and ${findings.length - max} more`);
  return out;
}
