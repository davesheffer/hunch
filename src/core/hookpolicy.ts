/** Decision logic for the strict agent hook (`hunch hook`): does this edit break a
 *  blocking rule a person signed? Extracted from the CLI so it is unit-testable against a
 *  real HunchStore, and so the model-facing refusal text lives in one audited
 *  place. */
import type { HunchStore, VetoHit } from "../store/hunchStore.js";
import { comebackLine } from "./comeback.js";
import type { Constraint } from "./types.js";
import { isHumanConfirmed } from "./strictgate.js";
import { quoteRecord } from "./injectionScan.js";
import { effectiveForbids, type ForbidMatch } from "./constraintmatch.js";
import { editContent, type EditedFile } from "./changeContent.js";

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

/** May this rule stop an edit at all? Only a blocking rule a person signed. */
function enforceable(c: Constraint): boolean {
  return c.severity === "blocking" && c.status !== "draft" && isHumanConfirmed(c.provenance.source);
}

/** What `edit` breaks of rule `c`, or null. */
function broken(content: ReturnType<typeof editContent>, file: string, c: Constraint): ForbidMatch | null {
  const forbids = effectiveForbids(c);
  return forbids ? content.judge(forbids, c.scope, [file]).broken[0]?.match ?? null : null;
}

/** Return a BlockingHit if the proposed edit of `file` BREAKS a signed blocking rule, else
 *  null. `edit` is the lines it would add, with the whole file on both sides when known; only
 *  a rule with a content check (`forbids`, or a legacy `match`) can be broken (dec_e0a36efbf5). Touching a
 *  file a rule covers is not breaking it: a rule without a content check used to refuse
 *  every edit of its file, and of every file near it, harmless ones included. Those rules
 *  now reach the agent as signedRuleNote, before the edit. */
export function blockingInScope(store: HunchStore, file: string, edit: string[] | EditedFile = []): BlockingHit | null {
  const content = editContent(file, edit);
  for (const c of store.checkConstraints(file)) {
    if (!enforceable(c)) continue;
    const m = broken(content, file, c);
    if (!m) continue;
    return {
      reason: `Hunch: this edit of ${file} breaks a BLOCKING invariant — "${c.statement}" (${c.id}; ${m.evidence.join(", ")}). Do not proceed unless this change is meant to modify that invariant; otherwise preserve it.`,
      event: { kind: "constraint", constraint: c.id },
      detail: {
        statement: c.statement,
        matched: `the proposed lines (${m.evidence.join(", ")})`,
      },
    };
  }
  return null;
}

/** How many broken rules one note names. */
const MAX_BROKEN_NAMED = 5;

/** Rules the proposed lines break that the strict gate does not refuse: a draft, an unsigned
 *  or non-blocking rule, or any rule where the gate is off. The ranked memory slice lists only
 *  a few unsigned rules, so on a file many rules cover the broken one was often left out.
 *  A note, never a refusal. Empty when no such rule is broken. */
export function brokenRuleNote(store: HunchStore, file: string, edit: string[] | EditedFile): string {
  const content = editContent(file, edit);
  const hits = store.checkConstraints(file).flatMap((c) => { const m = broken(content, file, c); return m ? [{ c, m }] : []; });
  if (!hits.length) return "";
  return [
    `Hunch: lines in this edit of ${file} break ${hits.length === 1 ? "a recorded rule" : `${hits.length} recorded rules`}. The edit is not refused; fix the lines, or tell the user why they should stay.`,
    ...hits.slice(0, MAX_BROKEN_NAMED).map(({ c, m }) => `- ${quoteRecord(c.statement, 360)} (${c.id}, ${c.status === "draft" ? "draft " : ""}${c.severity}; ${m.evidence.join(", ")})`),
    ...(hits.length > MAX_BROKEN_NAMED ? [`- and ${hits.length - MAX_BROKEN_NAMED} more: hunch_check_constraints("${file}")`] : []),
  ].join("\n");
}

/** Signed blocking rules on `file` that have no content check, as one note for the agent.
 *  Empty when there are none. A rule whose full text is already in `shown` is named only. */
export function signedRuleNote(store: HunchStore, file: string, shown = ""): string {
  const rules = store.checkConstraints(file).filter((c) => enforceable(c) && !effectiveForbids(c));
  if (!rules.length) return "";
  const isShown = (c: Constraint): boolean => shown.includes(c.statement.replace(/\s+/g, " ").trim().replace(/[«»]/g, '"'));
  const below = rules.filter(isShown), here = rules.filter((c) => !isShown(c));
  return [
    `Hunch: ${file} is covered by ${rules.length === 1 ? "a rule" : `${rules.length} rules`} the user signed${below.length ? ` (${below.map((c) => c.id).join(", ")}, in full below)` : ""}. Your edit goes through; keep ${rules.length === 1 ? "it" : "them"} true${here.length ? ":" : "."}`,
    ...here.map((c) => `- "${c.statement}" (${c.id})`),
    `If the task needs ${rules.length === 1 ? "it" : "one of these"} broken, say so to the user before you do it.`,
  ].join("\n");
}

/** Does `edit`, already written to `file` outside the edit tools, break a
 *  CONTENT-MATCHED blocking invariant? Only content matchers apply: the write is a
 *  fact, and a scope-only invariant cannot tell a breaking write from a harmless one
 *  (that file still gets the scope grounding). The shell-write counterpart of the
 *  pre-edit gate, judged by shellveto.ts on the lines a file gained against HEAD, so
 *  a violation already committed is never blamed on the write. Like the Veto's text,
 *  the reason names the invariant and never a way around it. */
export function constraintInLines(store: HunchStore, file: string, edit: string[] | EditedFile, only: (c: Constraint) => boolean = () => true, committed = false): BlockingHit | null {
  const content = editContent(file, edit);
  for (const c of store.checkConstraints(file)) {
    if (!enforceable(c) || !only(c)) continue;
    const m = broken(content, file, c);
    if (!m) continue;
    return {
      reason: `Hunch: ${file} now has ${committed ? "" : "uncommitted "}lines that break a BLOCKING invariant — "${c.statement}" (${c.id}; ${m.evidence.join(", ")}). Remove them unless this change is meant to modify that invariant; if you did not add them, ask the user.`,
      event: { kind: "constraint", constraint: c.id },
    };
  }
  return null;
}

/** Whether a content-matched blocking invariant covers `file` at all (no file read). */
export function forbidsCover(store: HunchStore, file: string): boolean {
  return store.checkConstraints(file).some((c) => enforceable(c) && !!effectiveForbids(c));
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

interface EditInput { cell?: { id?: string; mode: string }; old_string?: string; new_string?: string; replace_all?: boolean; content?: string; edits?: Array<{ old_string?: string; new_string?: string; replace_all?: boolean }> }

/** The file this edit would leave behind, or null when that can't be told from the input
 *  (a host that sends only the new text, or an `old_string` the file doesn't hold). */
export function editedText(current: string | null, input: EditInput | undefined): string | null {
  if (!input) return null;
  if (typeof input.content === "string") return input.content;
  const steps = input.edits?.length ? input.edits : [input];
  let text = (current ?? "").replace(/\r\n/g, "\n");
  for (const { old_string, new_string = "", replace_all } of steps) {
    if (typeof old_string !== "string") return null;
    const from = old_string.replace(/\r\n/g, "\n");
    if (!from) { if (text) return null; text = new_string; continue; }
    if (!text.includes(from)) return null;
    text = replace_all ? text.split(from).join(new_string) : text.replace(from, () => new_string);
  }
  return text;
}

/** The source of one notebook cell, by its id or by the "cell-N" Claude Code gives one without. */
function cellLines(notebook: string | null, id: string | undefined): string[] {
  try {
    const cells = (JSON.parse(notebook ?? "") as { cells: Array<{ id?: string; source?: string | string[] }> }).cells;
    const cell = cells.find((c) => c.id !== undefined && c.id === id) ?? cells[Number(/^cell-(\d+)$/.exec(id ?? "")?.[1] ?? NaN)];
    return [cell?.source ?? []].flat().join("").split("\n");
  } catch { return []; }
}

/** What an edit really changes: the lines of the resulting file that weren't there before, with
 *  the file on both sides. A fragment ("dayjs" → "moment") is judged by the line it lands in. A
 *  host that sends only the new text leaves the file unknown; then a line the file already holds
 *  counts as kept, since nothing says it was added. */
export function editChange(current: string | null, input: EditInput | undefined): EditedFile {
  if (input?.cell) {
    const was = input.cell.mode === "insert" ? [] : cellLines(current, input.cell.id);
    return lineChange(was, input.cell.mode === "delete" ? [] : proposedEditLines(input));
  }
  const had = (current ?? "").split(/\r?\n/);
  const after = editedText(current, input);
  if (after === null) return { added: proposedEditLines(input), removed: had };
  return { ...lineChange(had, after.split(/\r?\n/)), before: current ?? "", after };
}

/** The lines `now` has and `was` hasn't, and the other way round, each occurrence counted. */
export function lineChange(was: readonly string[], now: readonly string[]): { added: string[]; removed: string[] } {
  const only = (a: readonly string[], b: readonly string[]): string[] => {
    const n = new Map<string, number>();
    for (const l of b) n.set(l, (n.get(l) ?? 0) + 1);
    return a.filter((l) => { const left = n.get(l) ?? 0; if (left) n.set(l, left - 1); return !left; });
  };
  return { added: only(now, was), removed: only(was, now) };
}

const RECORD_FILE = /^\.hunch\/(?:constraints|decisions)\/[^/]+\.json$/;

/** An edit tool may not write a person's signature, nor change what one covers: that is what
 *  sign-off is for. A file that doesn't parse (a merge conflict being resolved) is let through. */
export function signatureEditReason(target: string, current: string | null, input: EditInput | undefined, patchLines: readonly string[] = []): string | null {
  if (target === ".hunch-cache/signoff.json") return "Hunch: this file holds the open sign-off questions and is written only by Hunch.";
  if (!RECORD_FILE.test(target)) return null;
  const deny = `Hunch: ${target} would carry the user's signature on text they didn't sign. Only the user signs a record: use hunch_signoff to go through it with them.`;
  const signed = (r: unknown): boolean => String((r as { provenance?: { source?: unknown } } | null)?.provenance?.source ?? "").includes("human_confirmed");
  const parse = (t: string): unknown => { try { return JSON.parse(t); } catch { return undefined; } };
  const after = editedText(current, input);
  if (after === null) return patchLines.some((l) => l.includes("human_confirmed")) ? deny : null;
  const next = parse(after);
  if (!next || !signed(next)) return null;
  if (current === null) return deny;
  const was = parse(current);
  return was === undefined || JSON.stringify(was) === JSON.stringify(next) ? null : deny;
}

export function vetoInScope(store: HunchStore, file: string, edit: string[] | EditedFile): BlockingHit | null {
  const hit = store.vetoForFileEdit(file, edit).find((v) => v.blocks);
  return hit ? vetoDenial(file, hit) : null;
}
/** The refusal for an edit that brings back what a person decided to keep out. */
export function vetoDenial(file: string, hit: VetoHit): BlockingHit {
  const found = hit.evidence.filter((e) => !hit.files.includes(e));
  return {
    reason: `Hunch stopped this edit. ${comebackLine(hit, file, true)}`,
    event: { kind: "veto", decision: hit.decision },
    detail: {
      statement: `decision ${hit.decision} rejected "${hit.alternative}" and chose "${hit.chosen}"`,
      matched: found.length ? `the proposed lines (${found.join(", ")})` : `the proposed lines bring the rejected approach back`,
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
    + `Instead: (1) change approach so the edit no longer trips this rule (a different design, file, or API that preserves it), or (2) stop and ask the user — if the rule is wrong for this change, only a person can retire or replace it. hunch_challenge records your reason, and hunch_signoff lays the rule out for them to decide.`;
}
