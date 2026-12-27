import type { DriftFinding, DriftKind } from "./drift.js";

/** What to do about each kind of drift, in one line. Every kind has one: a finding without a way out
 *  reads as a broken loop. */
export const DRIFT_ADVICE: Record<DriftKind, string> = {
  "dead-ref": "Heal: update the decision's related_files, `hunch repair-ref <id> --from <old> --to <new>`, or replace the decision if it no longer applies.",
  "rule-covers-nothing": "Heal: a person decides. `hunch link <id> --add-file <new place>` if the code moved, `hunch remove <id>` if the rule went with it.",
  "rule-files-moved": "Heal: `hunch sync` follows files that went to one place. Otherwise a person decides: `hunch link <id> --add-file <new place>` if the rule still holds there, `hunch review --confirm <id>` if it stays as it is.",
  supersede: "Heal: `hunch supersede <old> --by <new>` closes the old decision and links the two.",
  "doc-stale": "Heal: update the document's status to match reality.",
  "anchor-stale": "Heal: bring the file in line with the current decision. Only if the decision itself is wrong now, record a new one.",
  "doc-anchor-stale": "Heal: bring the text in line with the current decision, then put its id in the marker. Only if the decision itself is wrong now, record a new one.",
  "doc-anchor-dangling": "Heal: put the id of a decision that exists in the marker, or remove the marker.",
  "doc-names-replaced": "Heal: bring the text in line with the current decision and name that one instead.",
  "doc-names-withdrawn": "Heal: nothing holds in its place. Take the passage out, or say that it was dropped and take the marker away.",
  "doc-left-behind": "Heal: read the line next to the decision. Where it still says the old thing, bring it in line. If it holds as it stands, leave it; this is said for a month at most.",
  "spec-file-moved": "Heal: put the new path in the document.",
  "doc-fence-unclosed": "Heal: close the code fence where the example ends; the markers below it count again.",
  "wiki-stale": "Heal: `hunch wiki --heal` writes only the outdated pages again.",
  "finding-stale": "Heal: look again. Settle it if it is solved, or save it again with the right file.",
  "premise-stale": "Heal: a person decides. Confirm the reason again, replace the decision or retire it; until then it keeps its authority.",
  "commit-unresolvable": "Heal: `hunch repair-provenance` shows a match if there is one. If the commit is gone from this clone, `git fetch origin refs/pull/<number>/head` usually brings it back.",
  "madr-stale": "Heal: `hunch export-adr` writes the decision documents again.",
  "madr-edited": "Heal: put the change into the decision and export again, or delete the hunch:generated marker to keep the file as your own.",
  "madr-orphan": "Heal: delete the file, or run `hunch export-adr`. If the decision became private, delete it: the file is public.",
  "adr-changed": "Heal: `hunch sync` takes over a new status by itself when nobody signed the decision. For the rest a person runs `hunch import-adr <folder>` again. A document that stays out of the memory gets `hunch: no` in its front matter.",
  "hld-stale": "Heal: `hunch sync` writes it again. A locked one a person unlocks first.",
  "rejected-taken": "Heal: ask the user. If the later one replaces the earlier: `hunch supersede <earlier> --by <later>`. If both hold, give each its own topic.",
};

/** The same for a topic with two current decisions, which is about records and not a kind of finding. */
export const TOPIC_ADVICE = "Heal: a person decides which one stands. `hunch supersede <old> --by <new>`, or give one its own topic: `hunch link <id> --feature <topic>`.";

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

/** The same for a person who only wants to know what is wrong. */
export const DRIFT_PLAIN: Record<DriftKind, string> = {
  "dead-ref": "A decision names a file that is gone",
  "rule-covers-nothing": "A rule covers no file any more",
  "rule-files-moved": "Most files of a rule moved out of its reach",
  supersede: "A decision says it replaces another, and the other does not know",
  "doc-stale": "A document's status is out of date",
  "anchor-stale": "A file still follows a replaced decision",
  "doc-anchor-stale": "A document still follows a replaced decision",
  "doc-anchor-dangling": "A document points to a decision that does not exist",
  "doc-names-replaced": "A document still names a replaced decision",
  "doc-names-withdrawn": "A document still follows a withdrawn decision",
  "doc-left-behind": "A document's line was written for a decision that no longer holds",
  "spec-file-moved": "A spec names a file that moved",
  "doc-fence-unclosed": "A document has a code block that never ends",
  "wiki-stale": "A wiki page is out of date",
  "finding-stale": "A finding is about a file or a rule that is gone",
  "premise-stale": "The reason for a decision may no longer hold",
  "commit-unresolvable": "A decision's commit is no longer in this clone",
  "madr-stale": "A decision document is out of date",
  "madr-edited": "A decision document was changed by hand",
  "madr-orphan": "A decision document has no decision any more",
  "adr-changed": "An imported decision document says something else than the memory",
  "hld-stale": "The exported design document is out of date",
  "rejected-taken": "A decision takes what another current one turned down",
};
