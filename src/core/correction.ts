/** "Never Twice" — turn a human correction of the agent into a first-class,
 *  enforced Constraint (DESIGN: Correction Capture → Enforced Constraint).
 *
 *  Two pure, client-agnostic pieces, factored out of the MCP server and the
 *  agent hook so they are unit-testable without spinning either up:
 *   - looksLikeCorrection(): does a user prompt read like "no / that's wrong /
 *     never do X" — the cue to nudge the agent to persist it.
 *   - buildCorrectionConstraint(): mint the Constraint record (human-confirmed
 *     only when vouched, scoped conservatively) that the pre-edit hook + CI guard then enforce.
 */
import { inEveryFolder, isExclusion, pathMatchesGlob } from "./glob.js";
import { isAbsolute } from "node:path";
import { constraintId } from "./ids.js";
import { toPosixTarget, repoRelativeTarget } from "./paths.js";
import { deriveForbids } from "./constraintmatch.js";
import type { Constraint } from "./types.js";

/** Correction cues. Deliberately conservative — anchored to imperative/rebuke
 *  phrasing, not bare "no", so ordinary conversational negation ("no idea",
 *  "no problem") doesn't train users to ignore the nudge (research risk #5). */
const CORRECTION_PATTERNS: RegExp[] = [
  // OPENS with a rebuke — but exclude benign "no problem / no idea / no test exists…".
  // The exclusion list guards against stateful conversational negation ("no tests pass",
  // "no way to fix this") firing the nudge and training users to ignore it.
  /^\s*no\b(?!\s+(problem|worries|idea|rush|need|biggie|thanks|thank|prob|clue|luck|difference|harm|reason|point|test|tests|way|ways|chance|context|functions?|method|file|files|change|changes|diff|other|more))/i,
  /^\s*(nope|stop)\b/i,
  // ['’]? accepts the curly apostrophe smart punctuation types ("don’t", "that’s").
  /\b(that['’]?s|that is|this is) (wrong|incorrect|not right|not what)\b/i,
  /\b(never|do not ever|don['’]?t ever) (do|use|call|add|write|put|import|commit|touch)\b/i,
  /\b(don['’]?t|do not) (do|use|call|add|write|put|commit) (that|this|it)\b/i,
  /\b(you must|must always|you should always|make sure (to|you|that you))\b/i,
  /\b(i (already )?told you|i said|as i said|like i said)\b/i,
  /\b(undo|revert) (that|this|it|your)\b/i,
  /\b(not like that|don['’]?t do (that|this)( again)?|stop doing (that|this))\b/i,
];

/** Kept on a rule an agent asked to block. Only a person can grant that, so the rule is a
 *  warning until then, and sign-off raises it (core/signoff.ts). */
export const WANTS_BLOCKING = "requested-severity:blocking";

/** Host-generated blocks a prompt can carry: a background task's completion
 *  (`<task-notification>`, which also wraps a subagent's hand-back report),
 *  injected context (`<system-reminder>`, hook output) and the browser
 *  extension's standing instructions (`<browser_instruction>`). Their words are not the
 *  human's, so "never use X" quoted from a constraint is not a correction. A tag
 *  left unclosed drops only the rest of its own line, never the human's text below. */
const HOST_TAGS = "task-notification|system-reminder|local-command-stdout|local-command-stderr|command-message|command-name|command-args|browser_instruction|agent-message|voice-call-talk";
const HOST_BLOCK = new RegExp(`<(${HOST_TAGS})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1>`, "gi");
const HOST_OPEN_LINE = new RegExp(`<(?:${HOST_TAGS})(?:\\s[^>]*)?>[^\\n]*`, "gi");

/** The prompt with host-generated blocks removed: what the human actually typed. */
export function stripHostBlocks(prompt: string): string {
  return prompt.replace(HOST_BLOCK, " ").replace(HOST_OPEN_LINE, " ");
}

/** Text the human quoted rather than said: pasted blocks, fenced and inline code,
 *  double-quoted strings and `>` blockquote lines. A correction phrase inside them
 *  is data (a command to run, a test fixture, a log), not a rebuke of the agent
 *  (#677). Single quotes are left alone: they double as apostrophes ("that's").
 *  A fenced block is a line holding only the fence (plus an info word such as
 *  `bash`) through a line holding only the closing fence. A fence left unclosed
 *  drops only its own line, never the human's text below, as for host tags; a
 *  ``` mid-line is prose, so it never pairs with a later fence line. A one-line
 *  ```x``` span is inline code. Inline spans must not start or end with a space,
 *  so a stray `"` or backtick does not swallow the words up to the next one, and a
 *  straight `"` opens only after a non-word character (an inch mark like 3" is not one). */
const QUOTED_SPANS: RegExp[] = [
  /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content>/gi,
  /```[^`\r\n\u2028\u2029]+```/g,
  /^[ \t]*```[\w+#.-]*[ \t]*\r?\n[\s\S]*?^[ \t]*```[ \t]*\r?$/gm,
  /^[ \t]*~~~[\w+#.-]*[ \t]*\r?\n[\s\S]*?^[ \t]*~~~[ \t]*\r?$/gm,
  /^[ \t]*(?:```|~~~)[\w+#.-]*[ \t]*\r?$/gm,
  /`(?!\s)[^`\r\n\u2028\u2029]*(?<!\s)`/g,
  /(?<!\w)"(?!\s)[^"\r\n\u2028\u2029]*(?<!\s)"(?!\w)/g,
  /“[^”\r\n\u2028\u2029]*”/g,
  /^[ \t]*>(?:[ \t][^\r\n\u2028\u2029]*)?\r?$/gm,
];

/** Stands in for a removed quote. Not whitespace, so a word right after a leading
 *  quote ("`npm test` no errors now") is not read as the prompt's opening word. */
const QUOTE_PLACEHOLDER = " … ";
/** Some spans backtrack quadratically on many unclosed openers. A prompt this long
 *  is a paste; it is read as typed (the pre-#677 behaviour) rather than stalling the hook. */
const MAX_QUOTE_SCAN = 64 * 1024;

/** The human's own words: quoted or pasted text replaced by a placeholder. */
export function stripQuotedText(text: string): string {
  if (text.length > MAX_QUOTE_SCAN) return text;
  return QUOTED_SPANS.reduce((acc, re) => acc.replace(re, QUOTE_PLACEHOLDER), text);
}

export function looksLikeCorrection(prompt: string | undefined | null): boolean {
  if (!prompt || typeof prompt !== "string") return false;
  const human = stripQuotedText(stripHostBlocks(prompt));
  return CORRECTION_PATTERNS.some((re) => re.test(human));
}

/** One-line nudge appended to the UserPromptSubmit hook context when a prompt
 *  reads like a correction — surfaces the write tool so the rule gets ENFORCED,
 *  not merely remembered. Client-agnostic (no Claude-only wording). */
export const CORRECTION_NUDGE =
  "This looks like a correction. If it's a rule the agent should never break again, " +
  "call hunch_record_correction({ rule, scope_hint_file, severity, applies_to_all }) so it " +
  "becomes an enforced, scoped constraint (held at edit-time and in CI) — not a one-off the next session forgets. " +
  "Use severity:\"blocking\" only when the human said never/must; set applies_to_all:true only if the rule is genuinely repo-wide.";

/** The patterns above read English only, and no list covers every language. The assistant reads
 *  them all, so it is told once per session what to look for, after its first edit: before
 *  that there is nothing to correct. */
export const CORRECTION_WATCH =
  "From here on, whatever language the user writes in: when a message corrects how the work is done and it should hold next time too, " +
  "save it with hunch_record_correction({ rule, scope_hint_file }) besides doing it. Not for a one-off change, and don't ask first; say in a few words that you saved it.";

export interface CorrectionInput {
  /** The invariant in the human's words, e.g. "never call the pay-per-token API here". */
  rule: string;
  /** A file the correction was about — scopes the constraint to it (conservative default). */
  scope_hint_file?: string;
  severity?: "advisory" | "warning" | "blocking";
  /** True only when the rule is genuinely repo-wide; required to scope to "**". */
  applies_to_all?: boolean;
  type?: "security" | "performance" | "correctness" | "architecture" | "compliance";
  rationale?: string;
  /** id of the decision this correction derives from, if any. */
  source_decision?: string;
  /** The repo's real dependency names (package.json). When given, a dep matcher is
   *  auto-derived ONLY for a dep that actually exists — so a non-dependency phrasing
   *  never silently mints a never-firing rule. */
  knownDeps?: string[];
  /** Repo root, used to relativize an ABSOLUTE `scope_hint_file`. Agents naturally
   *  produce absolute paths (edit-tool payloads and MCP roots are absolute), but every
   *  consumer matches repo-relative paths — so without this an absolute hint mints a
   *  scope that can never match. */
  root?: string;
  /** True only when a HUMAN confirmed this write outside the agent's channel (an MCP
   *  elicitation answered in the client UI). A consumed capture token alone is NOT
   *  enough — any agent can mint and consume one. Determines the TIER, never whether
   *  the write lands: an un-vouched correction still records immediately and still
   *  surfaces at edit time and in CI. Only the authority to DENY waits for a countersign
   *  (`hunch review --confirm <id>`). Omitted means false. */
  vouched?: boolean;
}

/** The reason a confirmed correction gets when none was given. An unconfirmed one stays without:
 *  text about its signature would still stand there once it is signed. Rules saved before that
 *  carry the testimony wording, which a countersign replaces. */
export const VOUCHED_CORRECTION_RATIONALE = "Captured from a human correction of the agent (Never Twice).";
export const TESTIMONY_CORRECTION_RATIONALE =
  "Recorded by the agent as a correction, without a human confirmation — advisory testimony until a human countersigns it (`hunch review --confirm`) (Never Twice).";

/** Normalize a scope hint to a repo-relative POSIX path.
 *
 *  An ABSOLUTE hint is the shape an agent naturally sends, but `checkConstraints`
 *  anchors its globs at `^` against repo-relative paths, so an absolute scope matches
 *  NOTHING — while the constraint keeps `severity: "blocking"` and
 *  `provenance: human_confirmed`, and the MCP tool affirmatively reports it as enforced
 *  at edit time and in CI. It also leaks the developer's local filesystem path into the
 *  committed graph and CLAUDE.md.
 *
 *  Returns "" when the hint cannot be made repo-relative (no root, or a path outside the
 *  repo). The caller then falls back to "**", where the existing severity guard
 *  down-ranks a non-explicit blocking rule to a warning — fail-safe and honest, rather
 *  than a blocking rule that is enforced nowhere.
 *
 *  This is a thin adapter over the shared `repoRelativeTarget`, which hands an
 *  unresolvable absolute hint back unchanged instead of signalling failure (other
 *  callers want the original target back). Here a result that is still absolute is
 *  turned into the empty string. */
function repoRelativeHint(rawHint: string, root?: string): string {
  if (!rawHint) return "";
  const looksAbsolute = isAbsolute(rawHint) || /^[a-zA-Z]:/.test(rawHint);
  if (!looksAbsolute) return rawHint;
  if (!root) return "";
  const rel = repoRelativeTarget(rawHint, root);
  if (isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return "";
  return rel;
}

/**
 * Build the Constraint a correction mints. Pure (caller passes `now`), so the
 * scope/severity policy is testable in isolation. Key safety rule (research
 * risk #2 — the scope footgun): a repo-wide ("**") constraint may only be
 * BLOCKING when the caller explicitly set applies_to_all; otherwise a single
 * mis-scoped correction would deny every edit under strict firmness, so we
 * down-rank it to a warning.
 */
export function buildCorrectionConstraint(input: CorrectionInput, now: string): Constraint {
  const rule = input.rule.trim();
  if (!rule) throw new Error("rule must not be empty");
  // A blank/"." scope hint would mint a meaningless or repo-wide constraint by
  // accident, so fall back to "**" (which the severity guard below then keeps
  // non-blocking unless applies_to_all was explicitly set).
  const hinted = repoRelativeHint(input.scope_hint_file ? toPosixTarget(input.scope_hint_file) : "", input.root);
  const scope = input.applies_to_all || !hinted || hinted === "." ? ["**"] : [inEveryFolder(hinted)];
  const repoWide = scope.length === 1 && scope[0] === "**";

  let severity: "advisory" | "warning" | "blocking" = input.severity ?? "warning";
  if (severity === "blocking" && repoWide && !input.applies_to_all) severity = "warning";
  // AUTHORSHIP TIER. This function hardcoded provenance human_confirmed @1, and
  // isStrictBlocker treats human_confirmed + blocking as a DENY — so an un-interviewed
  // agent call could mint a repo-wide deny carrying a signature nobody gave. That made
  // the highest-authority write path the least gated one, and strictly worse than
  // hunch_record_decision, which only ever produced advisory memory and is now tiered.
  //
  // A HUMAN confirmation sets the TIER (a capture token alone is not one — any agent can
  // mint and consume a token), never whether the write lands. An un-vouched correction is
  // still recorded immediately and still held against every assistant at edit time and
  // in CI — Never Twice keeps its promise. What waits for a countersign is only the
  // authority to DENY.
  // Fails closed: an omitted flag is testimony, never a signature.
  const vouched = input.vouched === true;
  const wanted = !vouched && severity === "blocking";
  if (wanted) severity = "warning";

  return {
    id: constraintId(rule),
    type: input.type ?? "correctness",
    statement: rule,
    scope,
    severity,
    enforcement: "advisory_v1",
    match: null,
    // Best-effort precise matcher from the rule text ("never import lodash" → forbids lodash),
    // so the seamless capture path mints enforcement that survives file churn, not a scope-only
    // rule that goes stale. Validated against the repo's real deps when supplied → never mints a
    // never-firing rule for a non-dependency. null when nothing derivable → falls back to scope.
    forbids: deriveForbids(rule, input.knownDeps),
    rationale: input.rationale ?? (vouched ? VOUCHED_CORRECTION_RATIONALE : ""),
    source_decision: input.source_decision ?? null,
    violations: [],
    status: "active",
    valid_from: now,
    valid_to: null,
    // The signature is EARNED, not assumed. isStrictBlocker treats human_confirmed as
    // authority to deny, so stamping it on an un-interviewed write forges the one thing
    // the strict gate trusts. agent_recorded is the same tier hunch_record_decision uses
    // for an un-token'd write — advisory, real, and honest about who wrote it.
    provenance: vouched
      ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: now }
      : { source: "agent_recorded", confidence: 0.75, evidence: wanted ? [WANTS_BLOCKING] : [], last_verified: now },
  } as Constraint;
}

/** The words of a rule without what may differ when it is said again: capitals, quotes, spaces and the last full stop. */
const ruleKey = (rule: string): string => rule.normalize("NFKC").toLowerCase().replace(/[`"'“”„‘’«»]/g, "").replace(/\s+/g, " ").trim().replace(/[\s.!。;]+$/, "");
/** The rule that already says this, in the same words. */
export function sameRule(rules: readonly Constraint[], rule: string): Constraint | undefined {
  const key = ruleKey(rule);
  return key ? rules.find((c) => c.status !== "retired" && ruleKey(c.statement) === key) : undefined;
}

/** A draft said again: it covers the new place too, and what was known about it stays. */
export function saidAgain(draft: Constraint, now: Constraint, input: CorrectionInput): Constraint {
  // Said for a file the draft leaves out: the later word counts.
  const kept = draft.scope.filter((g) => !(isExclusion(g) && now.scope.some((n) => n !== "**" && pathMatchesGlob(n, g.slice(1)))));
  const scope = [...new Set([...kept, ...now.scope])];
  const hadReason = !!draft.rationale.trim() && ![VOUCHED_CORRECTION_RATIONALE, TESTIMONY_CORRECTION_RATIONALE].includes(draft.rationale);
  return {
    ...now,
    scope: scope.includes("**") ? ["**", ...scope.filter(isExclusion)] : scope,
    rationale: hadReason ? draft.rationale : now.rationale,
    severity: input.severity ? now.severity : draft.severity,
    source_decision: now.source_decision ?? draft.source_decision,
    violations: draft.violations,
  };
}
