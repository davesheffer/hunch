/** Rendering for `hunch check` — pure, so the terminal output and the CI/PR
 *  comment share one source of truth and stay unit-testable. The CLI builds a
 *  CheckReport from the store (direct/near/regression + the hardened strict gate),
 *  then renders it as text (terminal, unchanged) or markdown (a PR comment posted
 *  by the GitHub Action). The exit-code decision lives with the caller. */
import { unreadLanguage, unreadLine } from "../extractors/unread.js";

import type { RuleChange } from "./ruleChanges.js";
import type { SignoffProblem } from "./signoffCheck.js";

/** The causal chain behind an invariant — the WHY a diff-only reviewer can't see:
 *  the decision that motivated the guard, and the bug whose root cause spawned it.
 *  Resolved deterministically from the graph (constraint→source_decision→bug). */
export interface CausalWhy {
  constraint_id: string;
  decision?: { id: string; title: string; decision: string };
  bug?: { id: string; title: string; root_cause: string };
}

export interface CheckDirect {
  id: string;
  severity: string;
  statement: string;
  rationale: string;
  files: string[];
  /** Does this invariant FAIL the commit under --strict? Only one with a content check the
   *  diff breaks (or that could not be evaluated), at high confidence. */
  strictBlocks: boolean;
  /** If a blocking invariant is downgraded to advisory under strict, why. */
  downgrade?: "stale" | "low-confidence" | "no-content-check";
  /** Set when a content-matched blocking invariant could NOT be evaluated because the
   *  added lines of some scoped files are missing from the diff (truncated diff, git
   *  failure, unreadable file). Reported as a hit, never as compliance: it fails closed. */
  unevaluable?: { reason: string; files: string[] };
  /** Where the diff breaks the rule's content check, and with what. Absent for a rule without
   *  a content check: the diff only touches files it covers. */
  broken?: Array<{ file: string; evidence: string[] }>;
  /** The causal citation (the "why this guard exists") — present when the graph links it. */
  why?: CausalWhy;
  /** Nobody signed it yet, so it never blocks. */
  draft?: true;
  /** It names no part of the project, so every commit touches it. */
  everywhere?: true;
  /** A rule of the base, enforced on the change that did this to it ("" when only the base has it). */
  ruleChange?: string;
}
/** Why a blocking rule doesn't stop this change, in words. */
const WHY_NOT_BLOCKING: Record<NonNullable<CheckDirect["downgrade"]>, string> = {
  stale: "only a reminder: its files have changed since it was last confirmed",
  "low-confidence": "only a reminder: nobody has confirmed this rule yet",
  "no-content-check": "please check: Hunch can't tell from the diff whether this holds",
};
export interface CheckNear { id: string; severity: string; statement: string; via: string[]; draft?: true; }
export interface CheckRegression { kind: string; name: string; decision: string; title: string; reason: string; blocking: boolean; }
/** A diff re-introducing an approach an in-force decision deliberately REJECTED. */
export interface CheckVeto { decision: string; title: string; alternative: string; chosen: string; tier: string; evidence: string[]; blocking: boolean; /** Who decided and when, in words. */ by?: string; /** As in CheckDirect. */ ruleChange?: string }
/** A diff that ADDS a symbol already defined elsewhere in the graph — likely a
 *  re-implementation the local-context-window agent couldn't see. Advisory only. */
export interface CheckRedundant { name: string; kind: string; existingFile: string; }

export interface CheckReport {
  fileCount: number;
  /** Changed source files the graph has no parser for: what depends on them was not looked at. */
  unread?: string[];
  strict: boolean;
  direct: CheckDirect[];
  near: CheckNear[];
  regressions: CheckRegression[];
  vetoes: CheckVeto[];
  /** Advisory: symbols this diff adds that already exist elsewhere (possible sprawl). Never blocks. */
  redundant: CheckRedundant[];
  /** Count of direct invariants that pass the hardened strict gate. */
  strictBlockers: number;
  /** Count of blocking-linked regressions. */
  regBlocking: number;
  /** Count of vetoes that pass the veto gate (human-confirmed, in-force, non-stale). */
  vetoBlocking: number;
  /** Signed blocking rules this change takes away or loosens. Allowed, but somebody should look. */
  ruleChanges?: RuleChange[];
  /** Signatures by somebody the project's list of approvers does not name. */
  signoffs?: SignoffProblem[];
  /** Rule files nobody can read. What they forbid is unknown, so strict fails. */
  unreadable?: string[];
}

export function reportIsClean(r: CheckReport): boolean {
  return r.direct.length === 0 && r.near.length === 0 && r.regressions.length === 0 && r.vetoes.length === 0 && r.redundant.length === 0 && !r.ruleChanges?.length && !r.signoffs?.length && !r.unreadable?.length;
}

/** PR impact (read-only, advisory): the dependency + memory surface of a change.
 *  Composes the SAME primitives as CheckReport so impact and gating never disagree. */
export interface ImpactReport {
  files: string[];
  /** Files whose code (in)directly depends on the changed files — nearest depth wins. */
  blast: Array<{ file: string; via: string; depth: number }>;
  report: CheckReport;
  /** In-force decisions concerning the touched files. */
  decisions: Array<{ id: string; title: string; status: string }>;
}

/** Terminal/markdown-lite rendering of an ImpactReport (hunch impact / hunch_pr_impact). */
export function renderImpact(im: ImpactReport, scope: string): string {
  const out: string[] = [];
  out.push(`Impact of ${scope} — ${im.files.length} changed file(s) → ${im.blast.length} dependent file(s):`);
  if (im.blast.length) {
    const cap = 20;
    for (const b of im.blast.slice(0, cap)) out.push(`  • [depth ${b.depth}] ${b.file} (via ${b.via})`);
    if (im.blast.length > cap) out.push(`  …(+${im.blast.length - cap} more, closest first)`);
  } else if (!im.files.every(unreadLanguage)) {
    out.push("  (nothing in the graph depends on these files)");
  }
  if (unreadLine(im.files)) out.push(`  ${unreadLine(im.files)}`);
  const r = im.report;
  if (r.direct.length) {
    out.push(`\nInvariants DIRECTLY in scope (${r.direct.length}):`);
    for (const d of r.direct) out.push(`  ${mark(d.severity)} ${d.id} [${d.severity}] ${d.statement}`);
  }
  if (r.near.length) {
    out.push(`\nInvariants reached via blast radius (${r.near.length}, advisory):`);
    for (const n of r.near) out.push(`  ${mark(n.severity)} ${n.id} [${n.severity}] ${n.statement}\n      via ${n.via[0] ?? ""}`);
  }
  if (im.decisions.length) {
    const cap = 10;
    out.push(`\nDecisions concerning the touched files (${im.decisions.length}):`);
    for (const d of im.decisions.slice(0, cap)) out.push(`  • ${d.id} [${d.status}] ${clip(d.title, 100)}`);
    if (im.decisions.length > cap) out.push(`  …(+${im.decisions.length - cap} more)`);
  }
  if (!r.direct.length && !r.near.length && !im.decisions.length) {
    out.push("\nNo recorded invariants or decisions touch this change.");
  }
  return out.join("\n");
}

/** Strict-failure reason fragments for direct invariants: proven hits and the
 *  content-matched invariants that could not be evaluated are named separately. */
function strictBlockerReasons(r: CheckReport): string[] {
  const unevaluable = r.direct.filter((d) => d.strictBlocks && d.unevaluable).length;
  const proven = r.strictBlockers - unevaluable;
  return [
    proven > 0 ? `${proven} high-confidence blocking invariant(s) broken` : "",
    unevaluable > 0 ? `${unevaluable} blocking invariant(s) that could not be evaluated against the complete diff` : "",
    r.unreadable?.length ? `${r.unreadable.length} unreadable rule file(s)` : "",
    r.signoffs?.some((s) => s.fails) ? `${r.signoffs.filter((s) => s.fails).length} change(s) that only an approver of this project can sign off` : "",
    r.regBlocking ? `${r.regBlocking} blocking-linked regression(s)` : "",
    r.vetoBlocking ? `${r.vetoBlocking} rejected approach(es) brought back` : "",
  ].filter(Boolean);
}

/** The first few file names, and how many more. */
const FILES_SHOWN = 10;
const some = (files: readonly string[], show: (f: string) => string = (f) => f, max = FILES_SHOWN): string =>
  [...files.slice(0, max).map(show), ...(files.length > max ? [`and ${files.length - max} more`] : [])].join(", ");

/** Why a decision the change itself takes away still counts. */
export const decisionChangeText = (how: string): string =>
  how ? `This change also ${how}. To drop a signed decision, do that in a change of its own first, or have a person sign the one that replaces it.` : "This decision is new on the base branch.";
const vetoChange = (v: CheckVeto): string[] => (v.ruleChange === undefined ? [] : [decisionChangeText(v.ruleChange)]);
/** Why a rule the change itself takes away still counts. */
const ruleChangeText = (c: CheckDirect): string =>
  c.ruleChange === undefined ? "" : c.ruleChange ? `This change also ${c.ruleChange}. To drop a rule, retire it in a change of its own first.` : "This rule is new on the base branch.";
const unreadableText = (f: string): string => `cannot be read, so what it forbids is unknown: ${f}`;

/** GitHub refuses a comment over 65,536 characters. */
const MARKDOWN_MAX = 60_000;
/** `body` cut at a line so that it fits with `tail`, saying so. */
export function capMarkdown(body: string, tail = "", max = MARKDOWN_MAX): string {
  if (body.length + tail.length <= max) return body + tail;
  const note = "\n\n_…the rest is left out: this report is too long for a comment. Run `hunch check` for all of it._\n";
  const cut = body.slice(0, Math.max(0, max - tail.length - note.length));
  return cut.slice(0, Math.max(0, cut.lastIndexOf("\n"))) + note + tail;
}

/** True when --strict should FAIL the commit/PR. */
export function reportFailsStrict(r: CheckReport): boolean {
  return r.strict && verdict(r) === "block";
}

/** How to go on when it is meant. */
const BACK_ON_PURPOSE = "If this is on purpose, record a new decision that supersedes the old one.";

const mark = (s: string): string => (s === "blocking" ? "⛔" : s === "warning" ? "⚠" : "·");

const clip = (s: string, n = 160): string => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

/** The deterministic VERDICT for a merge: block (a hard gate fired), warn (touches
 *  memory but nothing hard-blocks), or pass (touches no recorded memory at all). */
export function verdict(r: CheckReport): "block" | "warn" | "pass" {
  if (r.strictBlockers > 0 || r.regBlocking > 0 || r.vetoBlocking > 0 || r.unreadable?.length || r.signoffs?.some((s) => s.fails)) return "block";
  return reportIsClean(r) ? "pass" : "warn";
}

/** Causal "why" citation, terminal form (appended to a direct hit). */
function whyText(why?: CausalWhy): string {
  if (!why) return "";
  const out: string[] = [];
  if (why.decision) out.push(`\n      ↳ why: “${why.decision.title}” (${why.decision.id})${why.decision.decision ? ` — ${clip(why.decision.decision)}` : ""}`);
  if (why.bug) out.push(`\n      ↳ guards against: ${why.bug.title} — ${clip(why.bug.root_cause)} (${why.bug.id})`);
  return out.join("");
}

/** Causal "why" citation, markdown form (returns bullet lines). */
function whyMd(why?: CausalWhy): string[] {
  if (!why) return [];
  const out: string[] = [];
  if (why.decision) out.push(`  - 🧠 _why:_ “${why.decision.title}” (\`${why.decision.id}\`)`);
  if (why.bug) out.push(`  - 🐞 _guards against:_ ${clip(why.bug.title, 100)} — ${clip(why.bug.root_cause)} (\`${why.bug.id}\`)`);
  return out;
}

/** Broken, or not provably kept; anything else is a rule that merely covers a changed file. */
const isBroken = (c: CheckDirect): boolean => c.strictBlocks || !!c.broken?.length || !!c.unevaluable;

/** "sql/a.sql: +import { unreadLanguage, unreadLine } from "../extractors/unread.js";
import lodash" per broken file, capped. */
function brokenLines(c: CheckDirect): string[] {
  const all = c.broken ?? [];
  return [...all.slice(0, 5).map((b) => `${b.file}: ${b.evidence.slice(0, 3).join(", ")}`), ...(all.length > 5 ? [`…+${all.length - 5} more file(s)`] : [])];
}

/** A code span whatever the text holds: added lines come from the PR's author. */
function codeSpan(text: string): string {
  const flat = text.replace(/\s+/g, " ");
  const fence = "`".repeat(Math.max(0, ...(flat.match(/`+/g) ?? []).map((t) => t.length)) + 1);
  return fence.length > 1 ? `${fence} ${flat} ${fence}` : `${fence}${flat}${fence}`;
}

// ---------------------------------------------------------------------------
// Terminal text (unchanged from the inline CLI output it replaces)
// ---------------------------------------------------------------------------
/** `brief`, for the commit hook: a rule that only covers a changed file gets one line. */
export function renderText(r: CheckReport, alsoFails: readonly string[] = [], brief = false): string {
  const unread = unreadLine(r.unread ?? []);
  const text = checkText(r, alsoFails, brief);
  return unread ? `${text.trimEnd()}\n${unread}${reportIsClean(r) ? "" : "\n"}` : text;
}

/** So many of one kind fit where a commit is being made. */
const BRIEF_ITEMS = 8;

function checkText(r: CheckReport, alsoFails: readonly string[], brief: boolean): string {
  if (reportIsClean(r)) {
    return `✓ ${r.fileCount} changed file(s) touch no recorded invariants (directly or via blast radius) and re-introduce nothing deliberately retired.`;
  }
  const out: string[] = [];
  const few = <T>(all: readonly T[]): readonly T[] => (brief ? all.slice(0, BRIEF_ITEMS) : all);
  const rest = (all: readonly unknown[]): void => { if (brief && all.length > BRIEF_ITEMS) out.push(`  …and ${all.length - BRIEF_ITEMS} more: hunch check`); };
  for (const f of r.unreadable ?? []) out.push(`  ⛔ A rule file ${unreadableText(f)}\n`);
  if (r.signoffs?.length) {
    out.push("Not signed off by an approver of this project:\n");
    for (const s of few(r.signoffs)) out.push(`  ${s.fails ? "⛔" : "⚠"} ${s.text}${s.statement ? `\n      ${clip(s.statement, 240)}` : ""}\n      ${s.id}\n`);
    rest(r.signoffs);
  }
  if (r.ruleChanges?.length) {
    out.push(`Takes away or loosens ${r.ruleChanges.length} signed record(s) (have a person look):\n`);
    for (const c of few(r.ruleChanges)) out.push(`  ⚠ ${c.how}: ${clip(c.statement, 240)}\n      ${c.id}\n`);
    rest(r.ruleChanges);
  }
  if (r.direct.length) {
    out.push(`Directly touches ${r.direct.length} invariant(s):\n`);
    // What is broken comes first: the rest of a long list is only counted.
    const weight = (c: (typeof r.direct)[number]): number => (isBroken(c) || c.ruleChange !== undefined ? (c.severity === "blocking" ? 0 : 1) : 2);
    // An unsigned rule for every file would come back at every commit: one line for all of those.
    const always = brief ? r.direct.filter((c) => c.draft && c.everywhere && weight(c) === 2) : [], shown = r.direct.filter((c) => !always.includes(c));
    for (const c of few(brief ? [...shown].sort((a, b) => weight(a) - weight(b)) : shown)) {
      const note = c.draft ? "  (draft: nobody signed it yet)" : r.strict && c.severity === "blocking" && !c.strictBlocks
        ? `  (${WHY_NOT_BLOCKING[c.downgrade ?? "low-confidence"]})`
        : "";
      if (brief && !isBroken(c) && c.ruleChange === undefined) {
        out.push(`  ${mark(c.severity)} [${c.severity}] ${clip(c.statement.replace(/\s+/g, " "))}${note} (${c.id} · ${c.files.length === 1 ? c.files[0] : `${c.files.length} files`})`);
        continue;
      }
      const unevaluable = c.unevaluable
        ? `\n      ‼ NOT EVALUATED — ${c.unevaluable.reason}; added lines unavailable for: ${some(c.unevaluable.files)} (fails closed)`
        : "";
      out.push(`  ${mark(c.severity)} [${c.severity}] ${c.statement}${note}\n      ${c.id} · in: ${some(c.files)}${c.rationale ? `\n      rationale: ${c.rationale}` : ""}${unevaluable}${brokenLines(c).map((l) => `\n      ✗ breaks it — ${l}`).join("")}${c.ruleChange !== undefined ? `\n      ${ruleChangeText(c)}` : ""}${whyText(c.why)}`);
    }
    rest(shown);
    if (always.length) out.push(`  ${shown.length ? "…and " : ""}${always.length} rule(s) for every file that nobody signed yet: hunch check`);
  }
  if (r.near.length) {
    out.push(`${r.direct.length ? "\n" : ""}Near ${r.near.length} invariant(s) via blast radius (a guarded dependency changed — review; never blocks):\n`);
    for (const c of few(r.near)) {
      out.push(`  ${mark(c.severity)} [${c.severity}] ${c.statement}${c.draft ? "  (draft)" : ""}\n      ${c.id}\n      ${c.via.slice(0, 4).join("\n      ")}${c.via.length > 4 ? `\n      …+${c.via.length - 4} more path(s)` : ""}`);
    }
    rest(r.near);
  }
  if (r.regressions.length) {
    out.push(`${r.direct.length || r.near.length ? "\n" : ""}Re-introduces ${r.regressions.length} deliberately-retired item(s):\n`);
    for (const h of few(r.regressions)) {
      out.push(`  ${h.blocking ? "⛔" : "⚠"} re-adds ${h.kind} \`${h.name}\` — ${h.decision} removed it${h.blocking ? " (blocking-linked)" : ""}\n      “${h.title}”\n      ${h.reason}`);
    }
    rest(r.regressions);
  }
  if (r.vetoes.length) {
    out.push(`${r.direct.length || r.near.length || r.regressions.length ? "\n" : ""}Brings back ${r.vetoes.length} approach(es) this project decided against:\n`);
    for (const v of few(brief ? [...r.vetoes].sort((a, b) => Number(!!b.blocking) - Number(!!a.blocking)) : r.vetoes)) {
      out.push(`  ${v.blocking ? "⛔" : "⚠"} “${clip(v.title)}” (${v.decision})${v.blocking ? " blocks this" : " (a warning)"}\n      rejected: ${clip(v.alternative)}\n      chosen:   ${clip(v.chosen)}\n      seen in:  ${v.evidence.slice(0, 4).join(", ")}${v.by ? `\n      decided:  ${v.by}` : ""}${vetoChange(v).map((t) => `\n      ${t}`).join("")}`);
    }
    rest(r.vetoes);
    out.push(`\n  ${BACK_ON_PURPOSE}`);
  }
  if (r.redundant.length) {
    out.push(`${r.direct.length || r.near.length || r.regressions.length || r.vetoes.length ? "\n" : ""}Possibly re-implements ${r.redundant.length} symbol(s) that already exist (advisory — review, never blocks):\n`);
    for (const x of few(r.redundant)) {
      out.push(`  ⟲ adds ${x.kind} \`${x.name}\` — already defined in ${x.existingFile}`);
    }
    rest(r.redundant);
  }
  if (reportFailsStrict(r) || (r.strict && alsoFails.length)) {
    out.push(`\n✗ ${[...strictBlockerReasons(r), ...alsoFails].join(" + ")} — review before committing.`);
  } else if (r.strict) {
    out.push(`\nReview these. None of them blocks the commit.`);
  } else {
    out.push(`\nReview that this still holds. (Nothing is blocked here; --strict fails on what a person confirmed as blocking.)`);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Markdown (a PR comment posted by the CI Constraint Guard)
// ---------------------------------------------------------------------------
export function renderMarkdown(r: CheckReport, alsoFails: readonly string[] = []): string {
  const unread = unreadLine(r.unread ?? []);
  return unread ? `${checkMarkdown(r, alsoFails).trimEnd()}\n\n${unread}` : checkMarkdown(r, alsoFails);
}

function checkMarkdown(r: CheckReport, alsoFails: readonly string[]): string {
  const H = "## 🧠 Hunch — Engineering Memory Guard";
  if (reportIsClean(r)) {
    return `${H}\n\n✅ This PR touches **no recorded invariants** (directly or via blast radius) and re-introduces nothing deliberately retired across ${r.fileCount} changed file(s).${r.strict && alsoFails.length ? `\n\n❌ **It still needs review: ${alsoFails.join(" + ")}.** See below.` : ""}`;
  }
  const out: string[] = [H, ""];
  if (r.unreadable?.length) out.push("### ⛔ Rule files nobody can read", ...r.unreadable.map((f) => `- A rule file ${unreadableText(`\`${f}\``)}`), "");
  if (r.signoffs?.length) out.push("### Not signed off by an approver of this project", ...r.signoffs.map((s) => `- ${s.fails ? "⛔" : "⚠"} ${signoffMd(s)}`), "");
  if (r.ruleChanges?.length) out.push("### ⚠ Signed records this change takes away or loosens", ...r.ruleChanges.map(ruleChangeMd), "");
  const broken = r.direct.filter(isBroken), covering = r.direct.filter((c) => !isBroken(c));
  for (const [title, rules] of [["### ⛔ This change breaks", broken], ["### ℹ️ Rules covering files you changed (a reminder, not a failure)", covering]] as const) {
    if (!rules.length) continue;
    out.push(title);
    for (const c of rules) {
      const note = c.draft ? " _(draft: nobody signed it yet)_" : r.strict && c.severity === "blocking" && !c.strictBlocks
        ? ` _(${WHY_NOT_BLOCKING[c.downgrade ?? "low-confidence"]})_`
        : "";
      out.push(`- **[${c.severity}] ${c.statement}** — \`${c.id}\`${note}`);
      out.push(`  - in: ${some(c.files, (f) => `\`${f}\``)}`);
      for (const l of brokenLines(c)) out.push(`  - ✗ ${codeSpan(l)}`);
      if (c.unevaluable) out.push(`  - ‼ **Not evaluated** — ${c.unevaluable.reason}; added lines unavailable for ${some(c.unevaluable.files, (f) => `\`${f}\``)} _(fails closed)_`);
      if (c.ruleChange !== undefined) out.push(`  - ${ruleChangeText(c)}`);
      if (c.rationale) out.push(`  - _${c.rationale}_`);
      for (const line of whyMd(c.why)) out.push(line);
    }
    out.push("");
  }
  if (r.near.length) {
    out.push(`### ⚠ Near-invariants (reached via blast radius — review, never blocks)`);
    for (const c of r.near) {
      out.push(`- **[${c.severity}] ${c.statement}** — \`${c.id}\`${c.draft ? " _(draft)_" : ""}`);
      out.push(`  - ${c.via.slice(0, 3).join("\n  - ")}${c.via.length > 3 ? `\n  - …+${c.via.length - 3} more path(s)` : ""}`);
    }
    out.push("");
  }
  if (r.regressions.length) {
    out.push(`### ♻️ Re-introduces deliberately-retired code`);
    for (const h of r.regressions) {
      out.push(`- ${h.blocking ? "⛔" : "⚠"} re-adds ${h.kind} \`${h.name}\` — \`${h.decision}\` removed it${h.blocking ? " **(blocking-linked)**" : ""}`);
      out.push(`  - _${h.title}_`);
    }
    out.push("");
  }
  if (r.vetoes.length) {
    out.push(`### ${r.vetoBlocking ? "⛔" : "⚠"} Brings back an approach this project decided against`);
    for (const v of r.vetoes) {
      out.push(`- ${v.blocking ? "⛔" : "⚠"} ${clip(v.title)} (\`${v.decision}\`)${v.blocking ? " **blocks this**" : " _(a warning)_"}`);
      out.push(`  - rejected: _${clip(v.alternative)}_`);
      out.push(`  - chosen: ${clip(v.chosen)}`);
      out.push(`  - seen in: ${v.evidence.slice(0, 4).map((e) => `\`${e}\``).join(", ")}${v.by ? `\n  - decided: ${v.by}` : ""}${vetoChange(v).map((t) => `\n  - ${t}`).join("")}`);
    }
    out.push(BACK_ON_PURPOSE, "");
  }
  if (r.redundant.length) {
    out.push(`### ⟲ Possibly re-implements existing code (advisory)`);
    for (const x of r.redundant) {
      out.push(`- \`${x.name}\` (${x.kind}) — already defined in \`${x.existingFile}\``);
    }
    out.push("");
  }
  const body = out.splice(0).join("\n") + "\n";
  out.push("---");
  if (reportFailsStrict(r) || (r.strict && alsoFails.length)) {
    out.push(`❌ **Merge requires review: ${[...strictBlockerReasons(r), ...alsoFails].join(" + ")}.** Check the cited evidence and verify that the recorded requirements still hold before merging.`);
  } else if (r.strict) {
    out.push(`ℹ️ These are reminders, **not blocking** this PR.`);
  } else {
    out.push(`ℹ️ Advisory — review that these invariants still hold.`);
  }
  out.push(`\n<sub>🧠 Hunch · engineering memory · run \`hunch why <file>\` for the full reasoning.</sub>`);
  return capMarkdown(body, out.join("\n"), MARKDOWN_MAX - 10_000); // room for the sections the check adds
}

// ---------------------------------------------------------------------------
// The pull request comment: only what somebody has to act on
// ---------------------------------------------------------------------------
const COMMENT_ITEMS = 8;
const ruleChangeMd = (c: RuleChange): string => `- This change ${c.how}: **${clip(c.statement, 240)}** (\`${c.id}\`)`;

const signoffMd = (s: SignoffProblem): string => `${s.text}${s.statement ? `: **${clip(s.statement, 240)}**` : ""} (\`${s.id}\`)`;

/** Empty when nothing is wrong: a rule that merely covers a changed file, a kept policy and a
 *  dependency of a guarded file stay in the full report. Every reason `--strict` fails for is
 *  named here, so a red check always comes with a comment. */
export function renderComment(r: CheckReport, extras: SarifExtras = {}): string {
  const fix: string[] = (r.unreadable ?? []).map((f) => `- A rule file ${unreadableText(codeSpan(f))}`);
  const broken = new Set([...r.direct.filter((c) => c.ruleChange && c.strictBlocks).map((c) => c.id), ...r.vetoes.filter((v) => v.ruleChange).map((v) => v.decision), ...(extras.conformance ?? []).map((c) => c.decision), ...(extras.policies ?? []).filter((p) => p.blocks).map((p) => p.id)]);
  const look: string[] = (r.ruleChanges ?? []).filter((c) => !broken.has(c.id)).map(ruleChangeMd);
  for (const s of r.signoffs ?? []) (s.fails ? fix : look).push(`- ${signoffMd(s)}`);
  for (const c of r.direct.filter(isBroken)) {
    const why = c.why?.decision ? `${clip(c.why.decision.title)} (\`${c.why.decision.id}\`)` : clip(c.rationale);
    (c.strictBlocks ? fix : look).push([
      `- **${clip(c.statement, 240)}** (\`${c.id}\`${c.draft ? ", a draft nobody signed yet" : ""})`,
      ...(c.ruleChange !== undefined ? [`  - ${ruleChangeText(c)}`] : []),
      ...brokenLines(c).map((l) => `  - ${codeSpan(l.replace(/: \/.*?\/[a-z]* matched: /, ": "))}`),
      ...(c.unevaluable ? [`  - could not be checked (${c.unevaluable.reason}): ${c.unevaluable.files.slice(0, 5).map(codeSpan).join(", ")}`] : []),
      ...(why ? [`  - Why: ${why}`] : []),
    ].join("\n"));
  }
  for (const h of r.regressions) {
    (h.blocking ? fix : look).push(`- Brings back ${codeSpan(h.name)}, which was removed on purpose: ${clip(h.title)} (\`${h.decision}\`)`);
  }
  for (const v of r.vetoes) {
    (v.blocking ? fix : look).push(`- Goes back to an approach that was turned down: ${clip(v.alternative)}\n  - Chosen instead: ${clip(v.chosen)} (\`${v.decision}\`)\n  - Seen in: ${v.evidence.slice(0, 4).map(codeSpan).join(", ")}${vetoChange(v).map((t) => `\n  - ${t}`).join("")}`);
  }
  for (const c of extras.conformance ?? []) {
    fix.push(`- **${clip(c.title)}** no longer holds (\`${c.decision}\`)\n  - ${clip(c.detail, 240)}${c.why ? `\n  - Why: ${clip(c.why)}` : ""}`);
  }
  for (const p of extras.policies ?? []) {
    if (p.blocks || p.gateError || p.result === "error") fix.push(`- Policy \`${p.id}\`: ${clip(p.explanation, 240)}${p.gateError ? `\n  - ${clip(p.gateError, 240)}` : ""}`);
    else if (p.result === "violated") look.push(`- Policy \`${p.id}\`: ${clip(p.explanation, 240)}`);
  }
  for (const s of extras.scanIssues ?? []) fix.push(`- ${codeSpan(s.path)} could not be read, so nothing in it was checked: ${clip(s.detail, 240)}`);
  for (const d of extras.docs ?? []) look.push(`- ${codeSpan(d.id)} ${clip(d.detail, 240)}`);
  if (!fix.length && !look.length) return "";

  const things = (n: number): string => `${n} thing${n === 1 ? "" : "s"}`;
  const list = (items: string[]): string[] =>
    [...items.slice(0, COMMENT_ITEMS), ...(items.length > COMMENT_ITEMS ? [`- …and ${items.length - COMMENT_ITEMS} more in the full report`] : [])];
  const out = [fix.length ? `## ⛔ Hunch: ${things(fix.length)} to fix before merging` : `## Hunch: ${things(look.length)} worth a look`, ""];
  if (fix.length) out.push(...list(fix));
  if (look.length) out.push(...(fix.length ? ["", "### Worth a look"] : []), ...list(look));
  out.push("", "<sub>From the decisions and rules this project keeps for its people and AI assistants. `hunch why <file>` has the full story.</sub>");
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// SARIF 2.1.0 (GitHub code scanning, IDE problem panes, enterprise dashboards)
// ---------------------------------------------------------------------------

/** Conformance/policy/scan findings arrive from the CLI already flattened, so this
 *  renderer stays pure and every output channel shares one gate semantics. */
export interface SarifExtras {
  /** What the reader should know about the check itself; no finding. */
  note?: string;
  conformance?: Array<{ decision: string; title: string; detail: string; why?: string; bug?: string }>;
  policies?: Array<{ id: string; result: string; explanation: string; blocks: boolean; receipt: string; gateError?: string }>;
  scanIssues?: Array<{ path: string; detail: string; code: string }>;
  /** Documents that still follow a decision this change replaced. */
  docs?: Array<{ id: string; detail: string }>;
}

interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: { text: string };
  locations?: Array<{ physicalLocation: { artifactLocation: { uri: string } } }>;
}

const sarifLoc = (file?: string): SarifResult["locations"] =>
  file ? [{ physicalLocation: { artifactLocation: { uri: file.replace(/\\/g, "/") } } }] : undefined;

/** Render the full check verdict as a SARIF 2.1.0 document. Level mapping is
 *  severity-truth, independent of the exit code: `error` = would fail --strict
 *  (strict-blocking invariants, blocking-linked regressions/vetoes, conformance
 *  violations, authorized policy blocks, incomplete scans), `warning` = blocking
 *  records the strict gate downgraded plus warning-severity hits, `note` = advisory
 *  (near, redundant, non-blocking receipts). */
export function renderSarif(r: CheckReport, version: string, extras: SarifExtras = {}): string {
  const rules = new Map<string, { id: string; shortDescription: { text: string }; defaultConfiguration: { level: SarifResult["level"] } }>();
  const results: SarifResult[] = [];
  const add = (ruleId: string, level: SarifResult["level"], text: string, ruleText: string, file?: string): void => {
    if (!rules.has(ruleId)) rules.set(ruleId, { id: ruleId, shortDescription: { text: clip(ruleText, 300) }, defaultConfiguration: { level } });
    results.push({ ruleId, level, message: { text }, ...(sarifLoc(file) ? { locations: sarifLoc(file) } : {}) });
  };

  for (const c of r.direct) {
    const level: SarifResult["level"] = c.strictBlocks ? "error" : c.severity === "advisory" ? "note" : "warning";
    let text = `[${c.severity}] ${c.statement}`;
    if (c.draft) text += " (draft: nobody signed it yet)";
    if (c.rationale) text += ` — ${c.rationale}`;
    if (c.ruleChange !== undefined) text += `\n${ruleChangeText(c)}`;
    if (c.downgrade) text += ` (${WHY_NOT_BLOCKING[c.downgrade]})`;
    if (c.unevaluable) text += `\nNOT EVALUATED (fails closed): ${c.unevaluable.reason}; added lines unavailable for ${some(c.unevaluable.files)}`;
    for (const l of brokenLines(c)) text += `\nbreaks it: ${l}`;
    if (c.why?.decision) text += `\nwhy: “${c.why.decision.title}” (${c.why.decision.id})`;
    if (c.why?.bug) text += `\nguards against: ${c.why.bug.title} (${c.why.bug.id})`;
    add(c.id, level, text, c.statement, c.files[0]);
  }
  for (const f of r.unreadable ?? []) add("hunch/unreadable-rule", "error", `A rule file ${unreadableText(f)}`, "A rule file cannot be read", f);
  for (const s of r.signoffs ?? []) add(s.id, s.fails ? "error" : "warning", s.statement ? `${s.text}: ${s.statement}` : s.text, s.statement || s.text);
  for (const c of r.ruleChanges ?? []) add(c.id, "warning", `This change ${c.how}: ${c.statement}`, c.statement);
  for (const n of r.near) {
    add(n.id, "note", `[${n.severity}] near via blast radius: ${n.statement}${n.via[0] ? `\nvia ${n.via[0]}` : ""}`, n.statement);
  }
  for (const h of r.regressions) {
    add(h.decision, h.blocking ? "error" : "warning", `re-adds ${h.kind} \`${h.name}\` — ${h.decision} deliberately removed it: “${h.title}”. ${h.reason}`, h.title);
  }
  for (const v of r.vetoes) {
    add(v.decision, v.blocking ? "error" : "warning", `brings back “${clip(v.alternative)}”, which this project decided against; chosen instead: “${clip(v.chosen)}” (${v.decision})${vetoChange(v).map((t) => `\n${t}`).join("")}`, v.title);
  }
  for (const x of r.redundant) {
    add("hunch/redundant-symbol", "note", `adds ${x.kind} \`${x.name}\` — already defined in ${x.existingFile}`, "Possibly re-implements an existing symbol", x.existingFile);
  }
  for (const c of extras.conformance ?? []) {
    let text = `architectural conformance violated: ${c.detail} (“${c.title}”)`;
    if (c.why) text += `\nwhy: ${c.why}`;
    if (c.bug) text += `\nprevents recurrence of: ${c.bug}`;
    add(c.decision, "error", text, c.title);
  }
  for (const p of extras.policies ?? []) {
    const level: SarifResult["level"] = p.blocks || p.gateError ? "error" : p.result === "satisfied" ? "note" : "warning";
    let text = `policy ${p.result}${p.blocks ? " (authorized block)" : ""}: ${p.explanation}\nreceipt: ${p.receipt}`;
    if (p.gateError) text += `\ngate error: ${p.gateError}`;
    add(p.id, level, text, `Constitution policy ${p.id}`);
  }
  for (const s of extras.scanIssues ?? []) {
    add("hunch/incomplete-scan", "error", `semantic source scan rejected ${s.path}: ${s.detail} [${s.code}] — an omitted file could hide a violation, so strict fails closed`, "Incomplete semantic source scan", s.path);
  }

  const doc = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0" as const,
    runs: [{
      tool: {
        driver: {
          name: "hunch",
          informationUri: "https://github.com/davesheffer/hunch",
          version,
          rules: [...rules.values()],
        },
      },
      ...(extras.note ? { invocations: [{ executionSuccessful: true, toolExecutionNotifications: [{ level: "note" as const, message: { text: extras.note } }] }] } : {}),
      results,
    }],
  };
  return JSON.stringify(doc, null, 2);
}
