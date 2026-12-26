/**
 * Sign-off by conversation. Any rule or decision, waiting or long settled, can be laid out
 * (what it says, why, what it affects), talked through, and answered with one of four verdicts:
 *
 *   apply    it stands, and the person signs it
 *   discard  it was wrong or isn't wanted
 *   change   not like this; the agent redrafts and asks again
 *   archive  it was right once; keep it as history only
 *
 * What a person says in their own words about several records becomes a PLAN: a list of these
 * verdicts the agent writes down, Hunch reads back from the records, and one "apply" settles.
 *
 * WHO ANSWERED is the whole point. An agent can open a question and redraft one, but the
 * answer is only ever read from a channel the agent doesn't write: the person's own chat
 * message or menu choice as the host reports it to the Hunch hook, an MCP form the client
 * shows, or a terminal. This module is the pure part: queue, brief, answer grammar,
 * question state and the record each verdict produces. src/integrations/signoffSession.ts
 * does the writing.
 *
 * An answer counts only for the exact text that was asked about: every question carries a
 * hash of the record plus any redraft, and a record that changed since must be asked again.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConstraintSchema, DecisionSchema, type Constraint, type Decision } from "./types.js";
import { armTripwires, tripwiresOf, watchLines } from "./tripwires.js";
import { countersignConstraint, countersignDecision, isAgentTestimony } from "./countersign.js";
import { effectiveForbids } from "./constraintmatch.js";
import { stripHostBlocks, stripQuotedText, WANTS_BLOCKING } from "./correction.js";
import { retireRecord } from "./lifecycle.js";
import { applyImportedAdrReview, importedAdrReviewHash, importedAdrSourceHash, isImportedAdrDecision, isPendingImportedAdrReview } from "./importReview.js";
import { injectionReason, scanDecision, scanInstructionLike } from "./injectionScan.js";
import { writeFileAtomic } from "./io.js";
import { safeScopeEntry, toPosixTarget } from "./paths.js";
import { onlyExclusions } from "./ruleInput.js";
import { scopeWords } from "./glob.js";
import { isReviewDraft } from "./reviewqueue.js";
import { isHumanConfirmed } from "./strictgate.js";
import { isInForce } from "./topics.js";
import type { SpokenVerb } from "./spokenAnswer.js";

export const VERDICTS = ["apply", "discard", "change", "archive"] as const;
export type Verdict = (typeof VERDICTS)[number];
export type Severity = Constraint["severity"];

/** Redrafted fields. The stored record is untouched until a person applies them. */
export interface Revision {
  title?: string;
  text?: string;
  context?: string;
  rationale?: string;
  scope?: string[];
  severity?: Severity;
  /** Content check for a rule: what an edit has to contain to break it. */
  forbids?: { deps?: string[]; symbols?: string[]; patterns?: string[] };
}

export type SignoffRecord =
  /** `twin` is the public copy of a rule that a private overlay holds as well. */
  | { kind: "constraint"; record: Constraint; twin?: Constraint }
  | { kind: "decision"; record: Decision; twin?: undefined };
export type SignoffReason = "draft-rule" | "challenged-rule" | "unsigned-rule" | "imported-adr" | "draft-decision" | "unsigned-decision"
  /** Not waiting for anyone: only when a person brings the record up. */
  | "signed-rule" | "signed-decision" | "closed-rule" | "closed-decision"
  /** In force, and one of its recorded reasons no longer holds. */
  | "stale-decision";
export type SignoffItem = SignoffRecord & {
  reason: SignoffReason;
  /** Unsigned rules that this one was recorded to replace: applying it closes them. */
  replaces?: readonly Constraint[];
  /** Why the reason of a "stale-decision" no longer holds, and what "still right" leaves behind. */
  stale?: { why: readonly string[]; premises: NonNullable<Decision["premises"]>; gone: readonly string[]; days: number | null };
};

// ---- queue -----------------------------------------------------------------

const wantsBlocking = (c: Constraint): boolean => c.severity !== "blocking" && !isHumanConfirmed(c.provenance.source) && c.provenance.evidence.includes(WANTS_BLOCKING);

/** Only a rule that blocks, or that someone asked to block, needs a person. Everything else
 *  informs or reminds whether or not it is signed, so it is optional and never raised. A decision
 *  whose reason ran out is a question for a person too. */
export const isNeeded = (item: SignoffItem): boolean => item.reason === "stale-decision" || item.kind === "constraint" && (item.record.severity === "blocking" || wantsBlocking(item.record));

const ORDER: readonly SignoffReason[] = ["challenged-rule", "draft-rule", "unsigned-rule", "imported-adr", "draft-decision", "unsigned-decision"];
const SEVERITY_ORDER: Record<Severity, number> = { blocking: 0, warning: 1, advisory: 2 };

export function signoffReason(rec: SignoffRecord): SignoffReason | null {
  if (rec.kind === "constraint") {
    const c = rec.record;
    if (c.status === "retired" || c.valid_to) return null;
    if (c.status === "draft") return "draft-rule";
    if (c.challenge) return "challenged-rule";
    return isHumanConfirmed(c.provenance.source) ? null : "unsigned-rule";
  }
  const d = rec.record;
  if (isPendingImportedAdrReview(d)) return "imported-adr";
  if (isImportedAdrDecision(d)) return null;
  if (isReviewDraft(d)) return "draft-decision";
  return isAgentTestimony(d.provenance.source) && (d.status === "proposed" || isInForce(d)) ? "unsigned-decision" : null;
}

/** Why a record can be talked about at all, once a person asks for it by name. Null: an ADR
 *  file owns it, so the file is what has to change. */
export function manageReason(rec: SignoffRecord): SignoffReason | null {
  const waiting = signoffReason(rec);
  if (waiting) return waiting;
  if (rec.kind === "constraint") return rec.record.status === "retired" || rec.record.valid_to ? "closed-rule" : "signed-rule";
  if (isImportedAdrDecision(rec.record)) return null;
  return isInForce(rec.record) ? "signed-decision" : "closed-decision";
}

/** Everything a person could sign, most consequential first; stable for equal weight. */
export function signoffQueue(records: { constraints: readonly Constraint[]; decisions: readonly Decision[] }): SignoffItem[] {
  const out: SignoffItem[] = [];
  const add = (rec: SignoffRecord): void => {
    const reason = signoffReason(rec);
    if (reason) out.push({ ...rec, reason });
  };
  for (const record of records.constraints) add({ kind: "constraint", record });
  for (const record of records.decisions) add({ kind: "decision", record });
  const weight = (i: SignoffItem): number => (i.kind === "constraint" ? SEVERITY_ORDER[i.record.severity] : i.record.alternatives_rejected.length ? 0 : 1);
  return out.sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason) || weight(a) - weight(b) || a.record.id.localeCompare(b.record.id));
}

// ---- redraft ---------------------------------------------------------------

export type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string };
const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** The record as it would read with `rev`; the stored one is not touched. */
export function revised(rec: SignoffRecord, rev: Revision | null | undefined): Outcome<SignoffRecord> {
  if (!rev || !Object.values(rev).some((v) => v !== undefined)) return { ok: true, value: rec };
  for (const k of ["title", "text"] as const) if (rev[k] !== undefined && !rev[k]!.trim()) return refuse(`${k} can't be empty`);
  if (rec.kind === "decision") {
    if (isImportedAdrDecision(rec.record)) return refuse("this decision comes from an ADR file: change the file and import it again");
    if (rev.rationale !== undefined || rev.scope !== undefined || rev.severity !== undefined || rev.forbids !== undefined) return refuse("a decision takes title, text and context; rationale, scope, severity and forbids belong to a rule");
    const next = DecisionSchema.safeParse({
      ...rec.record,
      ...(rev.title !== undefined ? { title: rev.title.trim() } : {}),
      ...(rev.text !== undefined ? { decision: rev.text.trim() } : {}),
      ...(rev.context !== undefined ? { context: rev.context } : {}),
    });
    return next.success ? { ok: true, value: { kind: "decision", record: next.data } } : refuse(next.error.issues[0]?.message ?? "invalid decision");
  }
  if (rev.title !== undefined || rev.context !== undefined) return refuse("a rule has no title or context: use text, rationale, scope, severity or forbids");
  const scope: string[] = [];
  for (const raw of rev.scope ?? []) {
    const safe = safeScopeEntry(toPosixTarget(raw.trim()));
    if (!safe) return refuse(`"${raw}" must be a path or glob inside the repository`);
    if (!scope.includes(safe)) scope.push(safe);
  }
  if (rev.scope !== undefined && !scope.length) return refuse("a rule needs at least one path or glob");
  const uncovered = onlyExclusions(scope);
  if (uncovered) return refuse(uncovered);
  for (const p of rev.forbids?.patterns ?? []) {
    try { new RegExp(p); } catch { return refuse(`"${p}" is not a valid pattern`); }
  }
  const forbids = rev.forbids === undefined ? undefined : { deps: rev.forbids.deps ?? [], symbols: rev.forbids.symbols ?? [], patterns: rev.forbids.patterns ?? [] };
  const next = ConstraintSchema.safeParse({
    ...rec.record,
    ...(rev.text !== undefined ? { statement: rev.text.trim() } : {}),
    ...(rev.rationale !== undefined ? { rationale: rev.rationale } : {}),
    ...(rev.scope !== undefined ? { scope } : {}),
    ...(rev.severity !== undefined ? { severity: rev.severity } : {}),
    // A new content check replaces the old one, the legacy `match` line included.
    ...(forbids !== undefined ? { forbids, match: null } : {}),
  });
  return next.success ? { ok: true, value: { kind: "constraint", record: next.data } } : refuse(next.error.issues[0]?.message ?? "invalid rule");
}

const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
};

/** Whether a rule's public copy has the terms the person is shown, so that one answer may
 *  sign both. With other terms it is left alone: private words must not reach a public file. */
export function twinFollows(rec: SignoffRecord): boolean {
  if (rec.kind !== "constraint" || !rec.twin) return false;
  const terms = (c: Constraint): string => canonical([c.statement, c.rationale, [...c.scope].sort(), c.severity, c.status, c.valid_to ?? null, c.challenge ?? null, effectiveForbids(c)]);
  return terms(rec.record) === terms(rec.twin);
}

type Beside = Pick<SignoffItem, "replaces" | "stale">;
/** What the person is told beside the record itself, because the answer changes that too. */
const beside = (item: Beside): object => ({
  ...(item.replaces?.length ? { replaces: item.replaces.map((c) => ({ id: c.id, says: c.statement, severity: c.severity })) } : {}),
  ...(item.stale ? { stale: item.stale.why } : {}),
});

/** Identity of exactly what is being asked: the stored record and the redraft on top. */
export function questionHash(rec: SignoffRecord & Beside, rev?: Revision | null): string {
  return createHash("sha256").update(canonical({ record: rec.record, revision: rev ?? null, twin: rec.twin, ...beside(rec) })).digest("hex");
}

// ---- brief -----------------------------------------------------------------

const REASON_TEXT: Record<SignoffReason, string> = {
  "draft-rule": "a draft rule: it is only mentioned until you apply it",
  "challenged-rule": "a rule someone disputes: it stays in force until you answer",
  "unsigned-rule": "a rule nobody signed: it is advice until you apply it",
  "imported-adr": "a decision read from an ADR file: it is advice until you apply it",
  "draft-decision": "a decision Hunch drafted by itself",
  "unsigned-decision": "a decision an agent recorded: it is advice either way",
  "signed-rule": "a rule already in force",
  "signed-decision": "a decision already in force",
  "closed-rule": "a retired rule, kept as history: applying it brings it back",
  "closed-decision": "a closed decision, kept as history: applying it brings it back",
  "stale-decision": "a decision in force whose reason may be gone: it stays as it is until you answer",
};

/** What a rule does to an edit once signed, in words a person can weigh. */
export function ruleEffect(c: Constraint, stops = true): string {
  const f = effectiveForbids(c);
  if (c.severity !== "blocking") return c.severity === "warning" ? "Hunch warns when these files are edited. It never stops the edit." : "Hunch mentions it when these files are edited.";
  if (!f) return "Hunch shows it before these files are edited. It has no content check, so Hunch can't tell a good edit from a bad one and won't stop one. Say what breaking it looks like and it can.";
  const what = [f.deps.length ? `importing ${f.deps.join(", ")}` : "", f.symbols.length ? `adding ${f.symbols.join(", ")}` : "", f.patterns.length ? `a line matching ${f.patterns.map((p) => `/${p}/`).join(", ")}` : ""].filter(Boolean).join(", or ");
  return stops ? `Hunch stops an edit that breaks it: ${what}. Other edits go through.`
    : `Hunch warns about an edit that breaks it: ${what}. The strict commit and CI check fails on it; the edit itself is stopped only with enforcement set to strict.`;
}

function pointedQuestion(item: SignoffItem, now: SignoffRecord): string {
  if (item.stale) return "Is it still right? Apply keeps it, archive ends it.";
  if (item.reason === "closed-rule" || item.reason === "closed-decision") return "What changed since it was closed?";
  if (now.kind === "decision") {
    if (now.record.alternatives_rejected.length) return "Is what was rejected still the wrong choice today?";
    return now.record.status === "proposed" ? "Do you still intend to do this?" : "Is this still how it should work?";
  }
  const c = now.record;
  if (item.reason === "challenged-rule") return "Is the objection right, or should the rule stand?";
  if (c.scope.some((s) => s === "**" || s === "**/*")) return "Does this really hold for every file, or only for part of the repository?";
  if (c.severity === "blocking" && !effectiveForbids(c)) return "What would an edit that breaks this rule look like? With an answer, Hunch can stop just that.";
  return "When would you want someone to be allowed to break this?";
}

/** The whole question in plain text: generated from the record, never from an agent's words. */
export function signoffBrief(item: SignoffItem, rev: Revision | null | undefined, opts: { standing?: string; dependents?: number; remaining?: number; stops?: boolean } = {}): string {
  const applied = revised(item, rev);
  const now = applied.ok ? applied.value : item;
  const L: string[] = [];
  // One line per field: record text must not be able to add a field of its own.
  const line = (label: string, value: string | undefined | null): void => { if (value?.trim()) L.push(`${label}: ${value.replace(/\s+/g, " ").trim()}`); };
  L.push(`Sign-off ${item.record.id}${rev ? " (redrafted)" : ""} - ${REASON_TEXT[item.reason]}`);
  if (now.kind === "constraint") {
    const c = now.record, was = item.record as Constraint;
    line("Says", c.statement);
    if (rev?.text !== undefined) line("Before", was.statement);
    line("Why", c.rationale || "no reason was recorded");
    if (c.challenge) line("Objection", c.challenge.reason);
    for (const old of item.replaces ?? []) line("Replaces", `${old.id} "${old.statement}". Applying this one ends that one`);
    line("Covers", scopeWords(c.scope) || "the whole repository");
    line("Strength", `${c.severity}${c.severity !== was.severity ? ` (was ${was.severity})` : ""}`);
    line("If applied", ruleEffect(c, opts.stops));
    if (wantsBlocking(c)) line("Asked for", "blocking. A plain apply keeps it a reminder; say \"apply as blocking\" to let it block");
    if (item.twin) line("Public copy", twinFollows(item) ? "gets the same change, so these words are public" : "says something else, so it stays as it is");
    if (c.source_decision) line("Comes from", c.source_decision);
  } else {
    const d = now.record, was = item.record as Decision;
    line("Decided", `${d.title}${d.decision && d.decision !== d.title ? ` - ${d.decision}` : ""}`);
    // On another branch, or disputed: `standing` is the title with that said in front.
    if (opts.standing?.endsWith(` ${was.title}`)) line("Stands", opts.standing.slice(0, -was.title.length));
    if (rev?.text !== undefined || rev?.title !== undefined) line("Before", `${was.title} - ${was.decision}`);
    line("Why", d.context || "no context was recorded");
    if (d.alternatives_rejected.length) line("Rejected", d.alternatives_rejected.join(" | "));
    if (d.consequences.length) line("Follows from it", d.consequences.join(" | "));
    line("Replaces", d.supersedes);
    line("Replaced by", d.superseded_by);
    line("Covers", d.related_files.join(", "));
    line("No longer holds", item.stale?.why.join(" | "));
    line("If applied", item.stale ? `it stays in force as it is.${item.stale.days ? ` Hunch asks again in about ${item.stale.days} days.` : ""}` : d.status === "proposed" && item.reason === "unsigned-decision" ? "it is signed as planned work; it stays planned until it ships." : "it is signed as how this project works. Signing a decision never blocks an edit by itself.");
    if (d.alternatives_rejected.length && !CLOSED.has(item.reason) && item.reason !== "imported-adr") {
      const watched = tripwiresOf(d);
      line("Hunch notices", watched.length ? watchLines(d).join(" | ") : "nothing: none of the rejected options can be checked automatically");
      if (watched.some((tw) => !isHumanConfirmed(tw.provenance.source))) line("To block these", "say \"apply as blocking\". A plain apply keeps them a warning");
    }
  }
  // Memory is drafted from commits and PR text: say so when it talks to an agent.
  const hits = now.kind === "constraint" ? [...scanInstructionLike(now.record.statement, "statement"), ...scanInstructionLike(now.record.rationale, "rationale")] : scanDecision(now.record);
  if (hits.length) line("Careful", injectionReason(hits));
  if (opts.dependents) line("Reach", `${opts.dependents} other file(s) depend on what it covers`);
  line("Worth asking", pointedQuestion(item, now));
  if (opts.remaining !== undefined) line("After this", opts.remaining ? `${opts.remaining} more need you` : "nothing else needs you");
  return L.join("\n");
}

// ---- answers ---------------------------------------------------------------

export interface Answer {
  verdict: Verdict;
  id?: string;
  /** Strength granted with "apply as blocking". */
  severity?: Severity;
  /** The person's own words after discard / change / archive. */
  note?: string;
  /** Everyday words that were read as this answer; kept with the signature. */
  said?: string;
}

const APPLY = /^(?:yes[, ]+)?(?:apply|approve|sign|restore|bring back)(?: (?:it|this))?(?: (con_\w+|dec_\w+))?(?: as (advisory|warning|blocking))?[.!]?$/i;
const CLOSE = /^(discard|reject|archive|retire|stale|mark(?: (?:it|this))?(?: as)? stale)(?: (?:it|this))?(?: (con_\w+|dec_\w+))?(?:\s*[:,-]\s*(\S[\s\S]*)|\s+(because\s\S[\s\S]*))?[.!]?$/i;
const CHANGE = /^(?:change|reword)(?![\w])(?: it)?(?: (con_\w+|dec_\w+))?(?:\s*[:,-]?\s*(\S[\s\S]*))?$/i;
/** "apply, but only for src" asks for another version. Nothing is written for it. */
const APPLY_BUT = /^(?:yes[, ]+)?(?:apply|approve)(?: (?:it|this))?(?: (con_\w+|dec_\w+))?,? but (\S[\s\S]*)$/i;

/** Short proof that a message was written after the latest version of a question was opened. */
export const askCode = (hash: string): string => hash.slice(0, 4);
/** The line that ends a message asking about one record; a bare "apply" answers only that. */
export const askLine = (id: string, hash: string): string => `${id} (${askCode(hash)}) - apply, discard, change or archive?`;

/** Does this text end by asking about exactly this version of this record? */
export function endsWithAsk(text: string, id: string, hash: string): boolean {
  const last = (text.trimEnd().split("\n").pop() ?? "").replace(/[*_`]{0,3}$/, "");
  return idsIn(last).length === 1 && idsIn(last)[0] === id && last.includes(`(${askCode(hash)})`) && /\bapply, discard, change or archive\?/i.test(last);
}

/** The sign-off line a message ends with, whether or not that question is still open. */
export function askedAtEnd(text: string): { id?: string; code: string; line: string } | null {
  const last = (text.trimEnd().split("\n").pop() ?? "").replace(/[*_`]{0,3}$/, "");
  const one = /\b((?:con|dec)_\w+) \(([0-9a-f]{4})\) - apply, discard, change or archive\?$/i.exec(last);
  if (one) return { id: one[1]!, code: one[2]!.toLowerCase(), line: one[0] };
  const plan = /\bplan \(([0-9a-f]{4})\) - apply or change\?$/i.exec(last);
  return plan ? { code: plan[1]!.toLowerCase(), line: plan[0] } : null;
}

/** Read a person's reply. "apply" must stand alone: "apply but make it a warning" is not a
 *  yes, so it reads as a change to draft. `text` is already free of host blocks and quotes. */
export function parseAnswer(text: string): Answer | null {
  // Emphasis and the id in front ("**apply**", "con_a1 apply") don't change what was said.
  const t = text.trim().replace(/^[*`]+|[*`]+$/g, "").replace(/^(con_\w+|dec_\w+)[:,]?\s+(apply|approve|sign|restore|discard|reject|archive|retire|stale|change|reword)\b/i, "$2 $1")
    .replace(/^mark (con_\w+|dec_\w+)(?: as)? stale\b/i, "stale $1");
  let m = APPLY.exec(t);
  if (m) return { verdict: "apply", ...(m[1] ? { id: m[1] } : {}), ...(m[2] ? { severity: m[2].toLowerCase() as Severity } : {}) };
  m = CLOSE.exec(t);
  if (m) {
    const note = (m[3] ?? m[4])?.trim();
    return { verdict: /^(?:discard|reject)$/i.test(m[1]!) ? "discard" : "archive", ...(m[2] ? { id: m[2] } : {}), ...(note ? { note } : {}) };
  }
  m = APPLY_BUT.exec(t) ?? CHANGE.exec(t);
  if (m) return { verdict: "change", ...(m[1] ? { id: m[1] } : {}), ...(m[2]?.trim() ? { note: m[2].trim() } : {}) };
  return null;
}

/** One step of a plan. A redraft of the record waits beside its own open question. */
export interface PlanStep { id: string; verdict: Exclude<Verdict, "change">; note?: string; revision?: Revision }
export const PLAN_MAX = 25;

export const planHash = (steps: ReadonlyArray<{ item: SignoffItem; step: PlanStep }>): string =>
  createHash("sha256").update(canonical(steps.map(({ item, step }) => ({ record: item.record, step, twin: item.twin, ...beside(item) })))).digest("hex");
export const planLine = (hash: string): string => `plan (${askCode(hash)}) - apply or change?`;
export const endsWithPlan = (text: string, hash: string): boolean =>
  (text.trimEnd().split("\n").pop() ?? "").replace(/[*_`]{0,3}$/, "").toLowerCase().endsWith(planLine(hash));

/** The plan in plain text, from the records themselves. What changes force comes with its effect. */
export function planBrief(steps: ReadonlyArray<{ item: SignoffItem; step: PlanStep }>, stops: boolean): string {
  const flat = (v: string): string => v.replace(/\s+/g, " ").trim();
  return steps.map(({ item, step }, n) => {
    const drafted = revised(item, step.revision);
    const now = drafted.ok ? drafted.value : item;
    const says = now.kind === "constraint" ? now.record.statement : now.record.title;
    const back = item.reason === "closed-rule" || item.reason === "closed-decision";
    const verb = step.verdict === "apply" ? (back ? "bring back" : step.revision ? "reword and apply" : "apply") : step.verdict;
    const L = [`${n + 1}. ${verb} ${item.record.id}: ${flat(says)}`];
    if (step.revision) {
      if (item.kind === "constraint" && step.revision.text !== undefined) L.push(`   Before: ${flat(item.record.statement)}`);
      if (now.kind === "decision") L.push(`   Decided: ${flat(now.record.decision)}`);
    }
    if (step.verdict === "apply" && now.kind === "constraint") L.push(`   ${now.record.severity}, covers ${scopeWords(now.record.scope) || "the whole repository"}. ${ruleEffect(now.record, stops)}`);
    if (step.verdict === "apply") for (const old of item.replaces ?? []) L.push(`   Replaces ${old.id}: ${flat(old.statement)}. That one stops applying.`);
    if (item.stale) L.push(`   No longer holds: ${flat(item.stale.why.join(" | "))}`);
    if (step.verdict !== "apply" && item.kind === "constraint" && isHumanConfirmed(item.record.provenance.source)) L.push("   You signed this rule; it stops applying.");
    if (item.twin) L.push(twinFollows(item) ? "   The public copy gets the same change." : "   The public copy says something else, so it stays as it is.");
    if (step.note) L.push(`   Why: ${flat(step.note)}`);
    return L.join("\n");
  }).join("\n");
}

export type PlanAnswer = { verdict: "apply"; code?: string; except: string[] } | { verdict: "change" | "discard"; code?: string; note?: string };
const PLAN_APPLY = /^(?:yes[, ]+)?(?:apply|approve)(?: (?:it|this|all|everything|(?:the )?plan))?(?: \(?([0-9a-f]{4})\)?)?(?:,? (?:except|without|but not|but skip)((?:[\s,]+(?:and\s+)?(?:con|dec)_\w+)+))?[.!]?$/i;
const PLAN_OTHER = /^(change|discard|cancel)(?: (?:it|this|(?:the )?plan))?(?: \(?([0-9a-f]{4})\)?)?(?:\s*[:,-]?\s*(\S[\s\S]*))?$/i;

/** Read a person's reply to a plan: all of it, all but some, or not like this. */
export function parsePlanAnswer(text: string): PlanAnswer | null {
  const t = text.trim().replace(/^[*`]+|[*`]+$/g, "");
  let m = PLAN_APPLY.exec(t);
  if (m) return { verdict: "apply", ...(m[1] ? { code: m[1].toLowerCase() } : {}), except: idsIn(m[2] ?? "") };
  m = APPLY_BUT.exec(t);
  if (m) return { verdict: "change", note: m[2]!.trim() };
  m = PLAN_OTHER.exec(t);
  if (!m) return null;
  const verdict = m[1]!.toLowerCase() === "change" ? "change" : "discard";
  // "discard the old one" is about a record, not the plan.
  if (verdict === "discard" && m[3]) return null;
  return { verdict, ...(m[2] ? { code: m[2].toLowerCase() } : {}), ...(m[3]?.trim() ? { note: m[3].trim() } : {}) };
}

/** The plan as it can be read aloud: numbered, short, and what each step does. */
export function planAloud(steps: ReadonlyArray<{ item: SignoffItem; step: PlanStep }>): string {
  const flat = (v: string): string => v.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  return steps.map(({ item, step }, n) => {
    const drafted = revised(item, step.revision);
    const now = drafted.ok ? drafted.value : item;
    const says = flat(now.kind === "constraint" ? now.record.statement : now.record.title);
    const does = step.verdict !== "apply" ? "This one goes" : now.kind === "decision" ? "This informs, it never blocks"
      : now.record.severity !== "blocking" ? "This only reminds" : effectiveForbids(now.record) ? "This blocks work that breaks it" : "This is a blocking rule, with no check yet that could stop an edit";
    const ends = step.verdict === "apply" ? (item.replaces ?? []).map((old) => ` It ends the rule "${flat(old.statement)}".`).join("") : "";
    return `Number ${n + 1}: ${says}. ${does}.${ends}`;
  }).join(" ");
}

/** Does this answer decide about a rule that blocks, before or after it? */
export function touchesBlocking(item: SignoffItem, rev?: Revision | null): boolean {
  if (item.kind !== "constraint") return false;
  return item.record.severity === "blocking" || rev?.severity === "blocking" || item.twin?.severity === "blocking" || !!item.replaces?.some((c) => c.severity === "blocking");
}

const CLOSED: ReadonlySet<SignoffReason> = new Set(["closed-rule", "closed-decision"]);

/** What an everyday word means for one step, or why it is unclear. `null`: leave it alone. */
export function spokenVerdict(verb: SpokenVerb, item: SignoffItem, proposed: PlanStep["verdict"], rev?: Revision | null): Outcome<PlanStep["verdict"] | null> {
  const id = item.record.id;
  if (verb === "leave") return { ok: true, value: null };
  if (verb === "go") return { ok: true, value: proposed };
  if (proposed !== "apply") return { ok: true, value: verb === "keep" ? null : proposed };
  if (item.reason === "closed-rule" || item.reason === "closed-decision") return refuse(`${id} is closed now, so "${verb}" could mean bring it back or leave it closed`);
  // "keep it" and "drop it" about new words for something in force could mean the old or the new.
  if (rev && !item.reason.startsWith("draft-")) return refuse(`${id} was reworded, so "${verb}" could mean the old words or the new ones`);
  if (verb === "drop" && (item.reason.startsWith("signed-") || (item.stale && isHumanConfirmed(item.record.provenance.source)))) return refuse(`${id} was signed before, so say whether it was wrong (discard) or is outdated (archive)`);
  return { ok: true, value: verb === "keep" ? "apply" : "discard" };
}

/** A chat prompt as the person's own answer. Text typed next to a pasted or host block is not
 *  an answer; one that is wrapped or quoted leaves nothing to read. */
export function answerInPrompt(prompt: string | undefined): Answer | null {
  return prompt ? parseAnswer(stripQuotedText(stripHostBlocks(prompt))) : null;
}

export const stripForUndo = (prompt: string): string => stripQuotedText(stripHostBlocks(prompt)).trim();
export const UNDO_RE = /^undo (?:the |my )?(?:last )?sign[- ]?off[.!]?$/i;

/** Record ids named in a text, as whole tokens. */
export function idsIn(text: string): string[] {
  return [...new Set([...text.matchAll(/(?<![A-Za-z0-9_])(?:con|dec)_[A-Za-z0-9_]+/g)].map((m) => m[0]))];
}

// ---- open questions --------------------------------------------------------

export interface OpenQuestion { hash: string; at: string; revision?: Revision }
/** `by`: the session that laid it out, whose next plan takes its place. */
export interface OpenPlan { hash: string; at: string; steps: PlanStep[]; by?: string }
const MAX_PLANS = 20;
export interface SignoffState {
  open: Record<string, OpenQuestion>;
  /** Several verdicts waiting for one answer, by the plan's own code. */
  plans: Record<string, OpenPlan>;
  /** Questions about which the assistant was already told that a short reply was no answer. */
  told?: string[];
  /** What the last answer changed, so the person can take it back. */
  last?: Array<{ id: string; before: Constraint | Decision; after_hash: string; closed?: Decision; twin?: Constraint; beside?: Array<{ before: Constraint; after_hash: string }> }>;
}

/** A question nobody answered goes stale rather than waiting for a stray "apply". */
export const QUESTION_TTL_MS = 12 * 60 * 60 * 1000;
const stateFile = (root: string): string => join(root, ".hunch-cache", "signoff.json");

export function loadSignoff(root: string, now = Date.now()): SignoffState {
  try {
    const raw = JSON.parse(readFileSync(stateFile(root), "utf8")) as Partial<SignoffState> & { plan?: OpenPlan }; // `plan`: from an older Hunch
    const open: Record<string, OpenQuestion> = {};
    for (const [id, q] of Object.entries(raw.open ?? {})) {
      if (typeof q?.hash === "string" && typeof q.at === "string" && now - Date.parse(q.at) <= QUESTION_TTL_MS) open[id] = q;
    }
    const plans: Record<string, OpenPlan> = {};
    for (const p of [...Object.values(raw.plans ?? {}), ...(raw.plan ? [raw.plan] : [])].slice(-MAX_PLANS)) {
      if (typeof p?.hash === "string" && Array.isArray(p.steps) && now - Date.parse(p.at) <= QUESTION_TTL_MS) plans[askCode(p.hash)] = p;
    }
    return { open, plans, ...(Array.isArray(raw.told) ? { told: raw.told.slice(-MAX_PLANS) } : {}), ...(Array.isArray(raw.last) ? { last: raw.last } : {}) };
  } catch { return { open: {}, plans: {} }; }
}
/** Whether a question was ever put in this checkout: without one, no reply has to be read. */
export const signoffUsed = (root: string): boolean => existsSync(stateFile(root));

export function saveSignoff(root: string, state: SignoffState): void {
  mkdirSync(dirname(stateFile(root)), { recursive: true });
  writeFileAtomic(stateFile(root), JSON.stringify(state, null, 2) + "\n");
}

// ---- verdicts --------------------------------------------------------------

const noted = (text: string, note: string): string => (text ? `${text}\n${note}` : note);

const withWords = <T extends Constraint | Decision>(record: T, said: string | undefined, now: string): T =>
  (said ? { ...record, provenance: { ...record.provenance, evidence: [...record.provenance.evidence, `said at sign-off ${now}: "${said.replace(/\s+/g, " ").trim()}"`] } } : record);

/** The record a verdict leaves behind. "change" writes nothing, so it has no record. */
export function resolveVerdict(item: SignoffItem, answer: Answer, rev: Revision | null | undefined, now: string): Outcome<SignoffRecord> {
  const { verdict } = answer;
  if (verdict === "change") return refuse("change writes nothing");
  if (answer.severity && item.kind !== "constraint" && (answer.severity !== "blocking" || verdict !== "apply" || CLOSED.has(item.reason) || item.reason === "imported-adr")) return refuse("only a rule has a strength");
  if (verdict === "apply") {
    const drafted = revised(item, rev);
    if (!drafted.ok) return drafted;
    const rec = drafted.value;
    if (rec.kind === "constraint") {
      const signed = withWords(countersignConstraint(rec.record, now, answer.severity), answer.said, now);
      const challenge = rec.record.challenge;
      return { ok: true, value: { kind: "constraint", record: {
        ...signed, status: "active",
        ...(item.reason === "closed-rule" ? { valid_to: null, retired_from: undefined } : {}),
        ...(challenge ? { challenge: null, rationale: noted(signed.rationale, `Challenge cleared ${now}: ${challenge.reason}`) } : {}),
      } } };
    }
    if (item.reason === "imported-adr") return adr(rec.record, "approve", now);
    if (answer.severity && !tripwiresOf(rec.record).length) return refuse("nothing this decision rejected can be checked automatically, so it can't block; apply it without \"as blocking\"");
    const signed = withWords(countersignDecision(answer.severity ? armTripwires(rec.record, now) : rec.record, now), answer.said, now);
    if (item.reason === "closed-decision") return { ok: true, value: { kind: "decision", record: { ...signed, status: "accepted", valid_to: null, superseded_by: null } } };
    if (item.stale) return { ok: true, value: { kind: "decision", record: { ...signed, premises: item.stale.premises, ...(item.stale.gone.length ? { context: noted(signed.context, `Still right at sign-off ${now}, although this no longer holds: ${item.stale.gone.join(" | ")}`) } : {}) } } };
    return { ok: true, value: { kind: "decision", record: item.reason === "draft-decision" ? { ...signed, status: "accepted" } : signed } };
  }
  if (item.reason === "closed-rule" || item.reason === "closed-decision") return refuse(`${item.record.id} is already closed`);
  const why = `${verdict === "discard" ? "Discarded" : "Archived"} at sign-off ${now}${answer.note ? `: ${answer.note}` : ""}`;
  if (item.kind === "constraint") return { ok: true, value: { kind: "constraint", record: retireRecord(item.record, now, { rationale: noted(item.record.rationale, why), provenance: { ...item.record.provenance, last_verified: now } }) } };
  if (item.reason === "imported-adr") {
    if (verdict === "discard") return adr(item.record, "decline", now);
    return refuse("this decision comes from an ADR file: mark the file superseded or deprecated and import it again");
  }
  return { ok: true, value: { kind: "decision", record: {
    ...item.record,
    status: verdict === "discard" ? "rejected" : "superseded",
    valid_to: item.record.valid_to ?? now,
    context: noted(item.record.context, why),
    provenance: { ...item.record.provenance, last_verified: now },
  } } };
}

function adr(d: Decision, disposition: "approve" | "decline", now: string): Outcome<SignoffRecord> {
  try {
    return { ok: true, value: { kind: "decision", record: applyImportedAdrReview(d, { disposition, expectedSourceHash: importedAdrSourceHash(d) ?? "", expectedReviewHash: importedAdrReviewHash(d), reviewer: "sign-off", reviewedAt: now }) } };
  } catch (e) { return refuse(e instanceof Error ? e.message : String(e)); }
}

/** Exactly what a redrafted rule now holds, for the person who applied it. */
export function storedTerms(rec: SignoffRecord): string {
  if (rec.kind !== "constraint") return "";
  const f = effectiveForbids(rec.record);
  const check = f ? [...f.deps, ...f.symbols, ...f.patterns.map((p) => `/${p}/`)].join(", ") : "none";
  return ` Covers: ${scopeWords(rec.record.scope) || "the whole repository"}. Content check: ${check}.`;
}

/** One plain line saying what was just recorded, quoting the stored text. */
export function outcomeLine(rec: SignoffRecord, verdict: Verdict): string {
  const says = rec.kind === "constraint" ? rec.record.statement : rec.record.title;
  const text = says.length > 220 ? `${says.slice(0, 219)}…` : says;
  const did = rec.kind === "decision" && verdict === "discard" && isImportedAdrDecision(rec.record) ? "kept as advice, not signed"
    : verdict === "apply" ? (rec.kind === "constraint" ? `applied as ${rec.record.severity}` : `applied${rec.kind === "decision" && rec.record.rejected_tripwires.some((tw) => isHumanConfirmed(tw.provenance.source)) ? ", and a change that brings a rejected option back is now blocked" : ""}`)
      : verdict === "discard" ? "discarded" : "archived";
  return `${rec.record.id} ${did}: "${text}"`;
}

