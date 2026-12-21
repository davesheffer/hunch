/** Decision logic for the strict agent hook (`hunch hook`): does editing a file
 *  hit a BLOCKING invariant — directly (its scope matches) or via blast radius
 *  (a guarded dependency)? Extracted from the CLI so it is unit-testable against a
 *  real HunchStore, and so the model-facing refusal text lives in one audited
 *  place. Mirrors the `hunch check` direct/near logic, blocking-severity only. */
import type { HunchStore } from "../store/hunchStore.js";
import type { Constraint } from "./types.js";
import { effectiveForbids, matchForbids, importedDeps } from "./constraintmatch.js";

export interface BlockingHit {
  /** Refusal text fed back to the model as the deny reason. Deliberately states
   *  ONLY the invariant — never how to disable the guard, so an autonomous agent
   *  cannot be coached into lowering enforcement to get its edit through. */
  reason: string;
  /** Structured provenance for the catch-log (core/events.ts). `reason` alone can't
   *  be aggregated; these carry which rule earned its keep. A constraint block sets
   *  `constraint`; a veto block sets `decision`. IDS ONLY — never rule TEXT: the hook
   *  writes to the PUBLIC repo's events.log but can enforce a PRIVATE overlay rule, so
   *  the log must stay leak-safe (an opaque id resolves to text only where that record
   *  is visible). No subject/object/assert here — a plain block has no conformance
   *  predicate to report (dec_6253f7e6d6). */
  event: { kind: "constraint" | "veto"; constraint?: string; decision?: string };
  /** The rule's own wording and what in THIS edit tripped it — kept apart from
   *  `reason` so a repeated block can quote both (repeatedBlockReason). Model-facing
   *  only: never written to the catch-log, which stays ids-only. */
  detail?: { statement: string; matched: string };
}

/** Return a BlockingHit if editing `file` (repo-relative) hits a blocking
 *  invariant directly or through its blast radius, else null. `proposedAddedLines`
 *  are the lines the edit would ADD: a CONTENT-MATCHED invariant (one carrying a
 *  `match` regex) denies ONLY when those lines actually trip it — so it stays quiet
 *  on edits that don't break the rule, instead of blocking every edit in scope
 *  (dec_e0a36efbf5). Scope-only invariants keep the blunt scope-touch behavior. */
export function blockingInScope(store: HunchStore, file: string, proposedAddedLines: string[] = []): BlockingHit | null {
  const addedDeps = importedDeps(proposedAddedLines); // parse imports out of the proposed edit
  for (const c of store.checkConstraints(file)) {
    if (c.severity !== "blocking" || c.status === "draft") continue;
    const forbids = effectiveForbids(c);
    // content-matched & not tripped by the proposed edit → allow (don't block every edit in scope)
    const m = forbids ? matchForbids(forbids, addedDeps, proposedAddedLines) : null;
    if (forbids && !m) continue;
    return {
      reason: `Hunch: editing ${file} would touch a BLOCKING invariant — "${c.statement}" (${c.id}). Do not proceed unless this change is meant to modify that invariant; otherwise preserve it.`,
      event: { kind: "constraint", constraint: c.id },
      detail: {
        statement: c.statement,
        matched: m ? `the proposed lines (${m.evidence.join(", ")})` : `the rule's scope (${c.scope.join(", ")}) covers ${file}`,
      },
    };
  }
  for (const b of store.blastRadiusFiles(file)) {
    for (const c of store.checkConstraints(b.file)) {
      if (c.severity !== "blocking" || c.status === "draft") continue;
      // A content matcher tests the EDITED file's own added lines; it has nothing to
      // assert about a transitive dependency, so content-matched invariants don't fire
      // via blast radius — only scope-only invariants keep the blast-radius warning.
      if (effectiveForbids(c)) continue;
      return {
        reason: `Hunch: ${file} is in the blast radius of a BLOCKING invariant — "${c.statement}" (${c.id}; via ${b.file}, ${b.via} depth ${b.depth}). Verify the invariant still holds before editing.`,
        event: { kind: "constraint", constraint: c.id },
        detail: { statement: c.statement, matched: `${file} is a dependency of ${b.file} (${b.via}, depth ${b.depth}), which the rule's scope covers` },
      };
    }
  }
  return null;
}

/** Do `lines`, already written to `file` outside the edit tools, break a
 *  CONTENT-MATCHED blocking invariant? Only content matchers apply: the write is a
 *  fact, and a scope-only invariant cannot tell a breaking write from a harmless one
 *  (that file still gets the scope grounding). The shell-write counterpart of the
 *  pre-edit gate, judged by shellveto.ts on the lines a file gained against HEAD, so
 *  a violation already committed is never blamed on the write. Like the Veto's text,
 *  the reason names the invariant and never a way around it. */
export function constraintInLines(store: HunchStore, file: string, lines: string[], only: (c: Constraint) => boolean = () => true): BlockingHit | null {
  if (!lines.length) return null;
  let deps: Set<string> | undefined;
  for (const c of store.checkConstraints(file)) {
    if (c.severity !== "blocking" || c.status === "draft" || !only(c)) continue;
    const forbids = effectiveForbids(c);
    if (!forbids) continue;
    const m = matchForbids(forbids, (deps ??= importedDeps(lines)), lines);
    if (!m) continue;
    return {
      reason: `Hunch: ${file} now has uncommitted lines that break a BLOCKING invariant — "${c.statement}" (${c.id}; ${m.evidence.join(", ")}). Remove them unless this change is meant to modify that invariant; if you did not add them, ask the user.`,
      event: { kind: "constraint", constraint: c.id },
    };
  }
  return null;
}

/** Whether a content-matched blocking invariant covers `file` at all (no file read). */
export function forbidsCover(store: HunchStore, file: string): boolean {
  return store.checkConstraints(file).some((c) => c.severity === "blocking" && c.status !== "draft" && !!effectiveForbids(c));
}

/** Return a BlockingHit if the proposed added lines for `file` re-introduce an
 *  approach an in-force decision deliberately REJECTED (a blocking veto), else null.
 *  The deny text states ONLY the decision + receipt (what was rejected, what was
 *  chosen) — never how to supersede or disable the guard, so an autonomous agent
 *  cannot be coached into reversing a decision to land its edit (dec_a466655539). */
/** Flatten the proposed-edit text from a PreToolUse `tool_input` across all three
 *  edit tools — Edit (`new_string`), Write (`content`), MultiEdit (`edits[].new_string`)
 *  — into candidate added lines for the Veto Guard. Empty input → []. */
export function proposedEditLines(
  toolInput: { new_string?: string; content?: string; edits?: Array<{ new_string?: string }> } | undefined,
): string[] {
  const parts = [toolInput?.new_string, toolInput?.content, ...(toolInput?.edits ?? []).map((e) => e?.new_string)]
    .filter((s): s is string => !!s);
  return parts.length ? parts.join("\n").split("\n") : [];
}

export function vetoInScope(store: HunchStore, file: string, proposedAddedLines: string[]): BlockingHit | null {
  const hit = store.vetoForFileEdit(file, proposedAddedLines).find((v) => v.blocks);
  if (!hit) return null;
  return {
    reason: `Hunch: editing ${file} would REVERSE decision ${hit.decision} — you rejected "${hit.alternative}" and chose "${hit.chosen}". Do not re-introduce the rejected approach; preserve the chosen design.`,
    event: { kind: "veto", decision: hit.decision },
    detail: {
      statement: `decision ${hit.decision} rejected "${hit.alternative}" and chose "${hit.chosen}"`,
      matched: hit.evidence.length ? `the proposed lines (${hit.evidence.join(", ")})` : `the proposed lines re-introduce the rejected approach`,
    },
  };
}

/** How many IDENTICAL blocks in a row (same rule, same file, one session) before
 *  the deny text escalates. An edit-blocking linter that repeats the same refusal
 *  verbatim can trap an agent in a loop of near-identical retries; the escalated
 *  text names the loop and points at the ways out. */
export const REPEAT_BLOCK_THRESHOLD = 3;

/** The current run of identical blocks in a session. Stored in the hook's session
 *  state (core/pipeline.ts PipelineState.blockStreak). */
export interface BlockStreak { key: string; count: number }

/** Identity of a block: which rule, on which file. */
export function blockKey(file: string, hit: BlockingHit): string {
  return `${hit.event.kind}:${hit.event.constraint ?? hit.event.decision ?? "?"}@${file}`;
}

/** Advance the streak for a new block: the same rule on the same file extends it,
 *  anything else starts a new run at 1. */
export function nextBlockStreak(prev: BlockStreak | undefined, key: string): BlockStreak {
  return prev && prev.key === key ? { key, count: prev.count + 1 } : { key, count: 1 };
}

const ordinal = (n: number): string => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
};

/** The deny text for the Nth identical block (N >= REPEAT_BLOCK_THRESHOLD). The
 *  edit is STILL denied; the text only breaks the retry loop. Like every deny
 *  reason here it never says how to switch the guard off: the ways out are a
 *  different approach, or the user, who alone can retire or replace the rule. */
export function repeatedBlockReason(file: string, hit: BlockingHit, count: number): string {
  const id = hit.event.constraint ?? hit.event.decision ?? "this rule";
  const rule = hit.detail?.statement ?? hit.reason;
  const matched = hit.detail?.matched ?? "the same edit target";
  return `Hunch: this is the ${ordinal(count)} identical block of an edit to ${file} by ${id} in this session — retrying a variation of the same edit will be blocked again.\n`
    + `Rule: "${rule}"\n`
    + `What matched: ${matched}.\n`
    + `Instead: (1) change approach so the edit no longer trips this rule (a different design, file, or API that preserves it), or (2) stop and ask the user — if the rule is wrong for this change, only a person can retire or replace it.`;
}
