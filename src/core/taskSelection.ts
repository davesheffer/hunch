/**
 * Task-scored memory selection (memory-selection design, point 1-3; Gate A v5).
 *
 * The pre-edit hook used to deliver every record anchored to a file, so a hub
 * file filled the headline cap with memory unrelated to the task. This selector
 * scores the live store against the prompt ONCE per task; file grounding then
 * keeps only the decisions, bugs and findings that qualified (constraints are
 * exempt: they are scoped rules, not relevance guesses).
 *
 * PURE on purpose: no fs, no store. Inputs are passed in, so an offline replay
 * can run it against an old store snapshot. The rule is fixed before
 * measurement (no vectors in this step): a record qualifies on >= 2 distinct
 * task terms in its title/rationale, or on a repo path the prompt names that
 * matches the record's files or scope. Below that, nothing (silence, no filler).
 * A term common to many live records (document frequency above the cap) names
 * no task and does not count toward the two.
 */
import { bareTitle } from "./standing.js";
import type { Bug, Constraint, Decision, Finding } from "./types.js";
import { constraintScore, lexicalTokens, PROFILE_BASE_SCORE, SEVERITY } from "./delivery.js";
import { pathMatchesGlob } from "./glob.js";
import { stripHostBlocks, stripQuotedText } from "./correction.js";

export interface TaskSelectionRecords {
  decisions: readonly Decision[];
  bugs: readonly Bug[];
  constraints: readonly Constraint[];
  findings: readonly Finding[];
}

export type TaskSelectionKind = "decision" | "bug" | "constraint" | "finding";

export interface TaskSelection {
  /** Every record clearing the threshold (ids only). */
  qualifying: string[];
  /** At most k, ordered; blocking constraints are never listed (they arrive at edit time). */
  top: Array<{ id: string; kind: TaskSelectionKind; title: string }>;
}

/** Id prefixes of the kinds file grounding filters by a selection (ids.ts:
 *  decisionId/bugId/findingId). Constraints (con_) always pass, so a selection
 *  holding no id with one of these prefixes filters nothing useful — it would
 *  only hide every decision, bug and finding — and counts as no selection. */
const FILTERABLE_ID_PREFIXES = ["dec_", "bug_", "fnd_"] as const;
export function isFilterableSelectionId(id: string): boolean {
  return FILTERABLE_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** Words a bare follow-up is made of ("continue", "go on", "yes do it", "ok,
 *  next step please"). A prompt of only these names no task of its own and
 *  inherits the continued task's selection; any other word — a verb and an
 *  object ("fix sampler"), a path, another language — is a task of its own
 *  (fail-safe: its own selection, or unfiltered grounding). */
const CONTINUATION_WORDS: ReadonlySet<string> = new Set([
  "continue", "continuing", "go", "on", "ahead", "proceed", "resume", "carry", "keep", "going",
  "yes", "yep", "yeah", "y", "ok", "okay", "sure", "please", "pls", "do", "it", "that", "this",
  "thanks", "thank", "thx", "you", "great", "perfect", "nice", "cool", "next", "step", "again", "lgtm", "sounds", "good", "fine", "and", "the", "with", "now",
]);
export function isBareFollowUp(prompt: string): boolean {
  const words = (prompt ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.length > 0 && words.every((word) => CONTINUATION_WORDS.has(word));
}

/** Why a prompt is not a task the human named, or null when it may be one. Relay
 *  continuations, compaction summaries, interrupts and subagent hand-backs carry
 *  words (ids, summaries of old work) that select unrelated records: such a prompt
 *  inherits the continued task's selection like a bare follow-up. */
export function nonTaskPromptReason(text: string | undefined | null): string | null {
  if (typeof text !== "string" || !text) return null;
  // Quoted or pasted spans never classify a prompt; markers must open the human's own text.
  const own = stripQuotedText(text);
  const head = stripHostBlocks(own).trimStart();
  if (head.startsWith("relay-inplace plugin sent a message") || /^relay:[ 	]*[0-9a-f]{6,}/i.test(head)) return "relay-continuation";
  if (head.startsWith("This session is being continued from a previous conversation")) return "compaction-summary";
  if (head.startsWith("[Request interrupted by user")) return "interrupt";
  if (/^<agent-message[\s>]/.test(own.trimStart()) || head.startsWith("Another Claude session sent a message") || head.startsWith("[Subagent hand-back]")) return "subagent-hand-back";
  return null;
}

/** Fewer content tokens than this in the human's own words (host blocks and quoted or
 *  pasted spans removed): a record then qualifies only on a path or strong identifier hit. */
const MIN_CONTENT_TOKENS = 2;

const BRACKET_PAIRS: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };
const CLOSING_BRACKETS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };
/** Every `close` in text[from, to) follows its `open` (properly nested, none left open). */
function balanced(text: string, from: number, to: number, open: string, close: string): boolean {
  let depth = 0;
  for (let i = from; i < to; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth < 0) return false;
  }
  return depth === 0;
}
/** Strip quoting, sentence punctuation, unmatched or wrapping brackets and a
 *  possessive `'s` from a prompt token until stable. A bracket the path itself
 *  uses (`(auth)/x.ts`, `[id]/page.tsx`, `src/app/(auth)`) is balanced and stays.
 *  Works on [a, b) indices with bracket counts kept current, so trimming a run of
 *  n unmatched brackets is linear, not n rescans of the token. */
const MAX_PATH_TOKEN_CHARS = 1024;
/** Wrapping pairs unwrapped per token; each unwrap rescans the token, and prose never nests deeper. */
const MAX_UNWRAPS = 8;
function trimPathToken(raw: string): string {
  const counts: Record<string, number> = { "(": 0, ")": 0, "[": 0, "]": 0, "{": 0, "}": 0 };
  for (let i = 0; i < raw.length; i++) if (raw[i]! in counts) counts[raw[i]!]!++;
  const n = (ch: string) => counts[ch]!;
  const dropAt = (i: number) => { if (raw[i]! in counts) counts[raw[i]!]!--; };
  let a = 0;
  let b = raw.length;
  let unwraps = 0;
  for (let before = -1; a < b && before !== b - a;) {
    before = b - a;
    // A trailing opening bracket can never close, so it goes first (keeps `[id]/x.ts[` from losing its head).
    const lastOpen = raw[b - 1]!;
    if (BRACKET_PAIRS[lastOpen] && n(lastOpen) > n(BRACKET_PAIRS[lastOpen]!)) dropAt(--b);
    if (a >= b) break;
    const head = raw[a]!;
    const close = BRACKET_PAIRS[head];
    const headOpen = CLOSING_BRACKETS[head];
    if ("`'\"<\u2018\u201c".includes(head)) dropAt(a++);
    else if (close && unwraps < MAX_UNWRAPS && b - a >= 2 && raw[b - 1] === close && n(head) === n(close) && balanced(raw, a + 1, b - 1, head, close)) {
      unwraps++;
      dropAt(a++);
      dropAt(--b);
    }
    else if (close && n(head) > n(close)) dropAt(a++);
    else if (headOpen && n(head) > n(headOpen)) dropAt(a++);
    if (a >= b) break;
    const tail = raw[b - 1]!;
    const open = CLOSING_BRACKETS[tail];
    if ("`'\">,.;:!?\u2019\u201d".includes(tail)) dropAt(--b);
    else if (open && n(open) < n(tail)) dropAt(--b);
    if (b - a >= 2 && "sS".includes(raw[b - 1]!) && "'\u2019".includes(raw[b - 2]!)) b -= 2;
  }
  return raw.slice(a, b);
}

export interface TaskSelectionOptions {
  /** Prompt-time list size (design: K = 3). */
  k?: number;
  /** Optional existence check for a repo-relative path the prompt names. */
  pathExists?: (path: string) => boolean;
  /** Repository root, only to strip it from absolute paths in the prompt (string work, no fs). */
  root?: string;
}

const MIN_DISTINCT_TERMS = 2;
/** The same for a record about other files than the ones the prompt names: it arrives with its
 *  own file anyway, and two shared words ("customer", "total") say little. */
const MIN_TERMS_ELSEWHERE = 4;
/** Document-frequency cap, fixed before the pilot replay: a prompt term counts
 *  only when at most max(MIN_DF_CAP, ceil(DF_CAP_RATIO × live records)) records
 *  contain it. */
export const MIN_DF_CAP = 3;
export const DF_CAP_RATIO = 0.05;
const DEFAULT_K = 3;
const LIVE_FINDING_TRIAGE: ReadonlySet<string> = new Set(["open", "accepted-risk", "scheduled"]);

/** The live slice the pre-edit grounding would ever deliver at HEAD: decisions and
 *  constraints still in force (the store's why() window plus delivery's retired
 *  test), every bug (why() keeps fixed ones as lessons), and findings whose triage
 *  liveFindingsFor() keeps. */
export function liveSelectionRecords(all: TaskSelectionRecords): TaskSelectionRecords {
  return {
    decisions: all.decisions.filter((d) => d.status !== "rejected" && d.status !== "superseded" && !d.superseded_by && d.valid_to == null),
    bugs: [...all.bugs],
    constraints: all.constraints.filter((c) => c.status !== "retired" && c.valid_to == null),
    findings: all.findings.filter((f) => LIVE_FINDING_TRIAGE.has(f.triage)),
  };
}

/** Repo paths the prompt names: a markdown link `[label](target)` reads as its
 *  target, then a whitespace token containing `/` or ending in a file extension,
 *  stripped of quoting/punctuation/unmatched brackets, a trailing `:line[:col]`
 *  or `:start-end` and a possessive `'s`, forward-slashed, repo-relative. A drive-letter root compares
 *  case-insensitively (Windows paths are case-insensitive on every host). */
export function promptPaths(prompt: string, root?: string): string[] {
  const out = new Set<string>();
  const rootPrefix = root ? `${root.replace(/\\/g, "/").replace(/\/+$/, "")}/` : null;
  // Label and target may each hold one level of brackets (`[app/[id]/x.ts](app/[id]/x.ts)`,
  // a linked `src/app/(auth)/page.tsx`); the label never spans a `[`, so a run of `[` fails fast.
  const links = prompt.replace(/\[(?:[^[\]\n]|\[[^[\]\n]{0,256}\]){0,256}\]\(((?:[^()\s]|\([^()\s]{0,256}\)){1,1024})\)/g, " $1 ");
  for (const raw of links.split(/\s+/)) {
    // No repo path is this long; trimming pasted junk one bracket at a time would stall the prompt hook.
    if (raw.length > MAX_PATH_TOKEN_CHARS) continue;
    let token = trimPathToken(raw).replace(/\\/g, "/").replace(/:\d+(?:[:-]\d+)?$/, "");
    if (!token || /^[a-z][a-z0-9+.-]*:\/\//i.test(token)) continue;
    if (!token.includes("/") && !/\.[a-z0-9]{1,8}$/i.test(token)) continue;
    if (rootPrefix) {
      const foldCase = process.platform === "win32" || /^[a-z]:\//i.test(token);
      if (foldCase ? token.toLowerCase().startsWith(rootPrefix.toLowerCase()) : token.startsWith(rootPrefix)) token = token.slice(rootPrefix.length);
    }
    token = token.replace(/^(?:\.\/)+/, "");
    // Absolute (outside the root) or parent-relative paths name nothing in this repo.
    if (!token || token.startsWith("/") || /^[a-z]:/i.test(token) || token.split("/").includes("..")) continue;
    out.add(token);
  }
  return [...out];
}

const ID_PREFIX = "id:";
const MIN_IDENTIFIER_CHARS = 5;
const IDENTIFIER_WEIGHT = 2;
const CAMEL_IDENTIFIER = /(?<![A-Za-z0-9])[A-Za-z0-9]*(?:[a-z][A-Z]|[A-Z]{2,}[a-z])[A-Za-z0-9]*/g;
const SEPARATED_IDENTIFIER = /(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9]*(?:[_.\-][A-Za-z0-9]+)+/g;
const isCompound = (word: string) => /[a-z][A-Z]|[A-Z]{2,}[a-z]|_/.test(word);
const camelParts = (word: string) => word.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).length;

/** Compound identifiers in raw text (camel/Pascal, snake, dotted, kebab), lowercased with
 *  separators removed and marked `id:` so they never collide with word tokens. A dotted
 *  name also yields its last segment when that is itself compound (`dbo.ShowInForms` ->
 *  `id:dboshowinforms`, `id:showinforms`). `lexicalTokens` splits these into common words
 *  that the rare-term filter discards; the whole identifier is the rare, discriminating term.
 *  STRONG identifiers (3+ camel parts, or `_`/`.` between alphanumerics) may qualify a record
 *  alone; two-part camel words (GitHub, useEffect) are common prose and count as one word. */
function scanIdentifiers(text: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const add = (raw: string, strong: boolean) => {
    const id = raw.replace(/[_.\-]/g, "").toLowerCase();
    if (id.length >= MIN_IDENTIFIER_CHARS) out.set(ID_PREFIX + id, (out.get(ID_PREFIX + id) ?? false) || strong);
  };
  for (const m of text.match(CAMEL_IDENTIFIER) ?? []) add(m, camelParts(m) >= 3);
  for (const m of text.match(SEPARATED_IDENTIFIER) ?? []) {
    if (/^v?\d+(?:\.\d+)+/i.test(m)) continue; // version numbers
    if (m.includes(".")) {
      const last = m.slice(m.lastIndexOf(".") + 1);
      if (/^[a-z0-9]{1,8}$/.test(last)) continue; // file extension: paths own those
      add(m, true);
      if (isCompound(last)) add(last, true);
    } else if (m.includes("_")) {
      const parts = m.split(/[_\-]/);
      if (m.replace(/[_\-]/g, "").length >= 6 && parts.some((part) => part.length >= 3)) add(m, true);
    } else if (/(?<!^|-)[A-Z0-9]/.test(m)) {
      add(m, false); // kebab: a capital/digit past the first letter of a part; plain prose ("Pre-commit") is not an identifier
    }
  }
  return out;
}

export function identifierTokens(text: string): Set<string> {
  return new Set(scanIdentifiers(text).keys());
}

/** Word -> the `id:` terms of the camel compounds the prompt splits it out of (PowerShell ->
 *  power, shell; GitHubActions -> git, hub, actions), sorted so prompt word order never matters.
 *  A word the prompt also uses on its own belongs to no compound. */
function camelCompoundGroups(text: string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  const compounds = text.match(CAMEL_IDENTIFIER) ?? [];
  if (!compounds.length) return groups;
  const standalone = lexicalTokens(text.replace(CAMEL_IDENTIFIER, " "));
  for (const m of compounds) {
    const key = ID_PREFIX + m.toLowerCase();
    for (const word of lexicalTokens(m)) {
      if (standalone.has(word)) continue;
      const keys = groups.get(word) ?? [];
      if (!keys.includes(key)) keys.push(key);
      groups.set(word, keys.sort());
    }
  }
  return groups;
}

/** A pasted stack frame: `at fn (file:line:col)`, `at file:line:col`, `at X (<anonymous>)`, `at X (node:...)`.
 *  Prose that merely starts with "at" ("at startup the lock goes stale") has no such tail. */
const FRAME_LINE = /^\s*at\s+\S+.*(?::\d+:\d+\)?|\(<anonymous>\)|\(node:[^)]*\))\s*$/;
/** Text whose words count: every line, unless the prompt holds an actual trace (2+ frame
 *  lines), whose frames name library internals (process, tick, sync), not the task. A Node
 *  warning's `(node:<pid>)` prefix is noise either way; the words after it stay. */
function promptWordText(prompt: string): string {
  const lines = prompt.split(/\r?\n/);
  const trace = lines.filter((line) => FRAME_LINE.test(line)).length >= 2;
  return (trace ? lines.filter((line) => !FRAME_LINE.test(line)) : lines).join("\n").replace(/\(node:\d+\)/g, " ");
}

/** A pasted failure, in any language: `TypeError: ...`, `java.io.IOException: ...`, `Traceback (...`, `panic: ...`. */
const FAILURE_LINE = /^\s*(?:(?:Uncaught |Caused by: |Exception in thread .*? )?[\w.$:]*(?:Error|Exception)(?: \[\w+\])?:\s|Traceback \(most recent call last\)|panic: |thread '.*' panicked at)/m;

/** English two-letter words a shouted prompt or rule writes in capitals ("DO NOT", "NO"). */
const TWO_LETTER_WORDS: ReadonlySet<string> = new Set([
  "am", "an", "as", "at", "be", "by", "do", "go", "he", "if", "in", "is", "it", "me", "my", "no", "of", "ok", "on", "or", "so", "to", "up", "us", "we",
]);
const TWO_CAPITALS = /(?<![\p{L}\p{N}_])[A-Z]{2}(?![\p{L}\p{N}_])/gu;

/** Two-capital acronyms (PR, CI, DB), lowercased. `lexicalTokens` keeps no word under
 *  three characters, which loses the word a task can be about ("open a PR"). Word tokens
 *  are never two characters, so these cannot collide with them. Only the capitals count
 *  on both sides, and the DF cap drops a common one like any other term. */
function acronymTokens(text: string): string[] {
  return (text.match(TWO_CAPITALS) ?? []).map((m) => m.toLowerCase()).filter((m) => !TWO_LETTER_WORDS.has(m));
}

/** Hunch's own name (hunch-private #69): a prompt ABOUT Hunch ("is hunch helping") would
 *  otherwise select records that merely mention it, since in a product repo the word sits
 *  under the DF cap. */
const SELECTION_TOOL_TERMS: ReadonlySet<string> = lexicalTokens("hunch hunches");

/** Hunch's record vocabulary. These are ordinary words in a product repo ("drop the foreign
 *  key constraint", "the pricing decision screen"), so they count as meta terms only in a
 *  prompt that also names the tool ("every constraint decision in hunch-private"). The verb
 *  "find" (the stem of "finding") is never one: "find duplicates in hunch" stays a task. */
const SELECTION_VOCAB_TERMS: ReadonlySet<string> = (() => {
  const terms = lexicalTokens("decision decisions constraint constraints findings invariant invariants");
  for (const verb of lexicalTokens("find finds finding")) terms.delete(verb);
  return terms;
})();

/** A meta term is repo vocabulary once at least this many records (and this share of the live
 *  ones) carry it in their title or anchors. */
const META_DOMAIN_MIN_RECORDS = 3;
const META_DOMAIN_RATIO = 0.05;

const termTokens = (text: string): Set<string> => new Set([...lexicalTokens(text), ...identifierTokens(text), ...acronymTokens(text)]);
/** The records' words by their text, for a process that answers more than one prompt: reading them
 *  is most of the work, and few records change in between. Holds what the last selection used. */
let recordWords = new Map<string, ReadonlySet<string>>();
const MAX_KEPT_RECORDS = 5_000;

/** The option a rejected alternative names, without its reason: "Kafka: too heavy" -> "Kafka". */
const optionName = (alternative: string): string => alternative.split(/:\s|\s[-\u2013\u2014]\s|\s\(|\bbecause\b/)[0]!.trim();
const withoutShortName = (alternative: string): string => {
  const name = optionName(alternative);
  return name.split(/\s+/).length > 2 ? alternative : alternative.slice(name.length);
};
/** Words right before a name that bring the option in ("switch to X", "with X", "in X"), and
 *  those that take it out ("remove X", "away from X", "replace X with Y"). */
const BRINGS_IN = /(?:^|[^\p{L}\p{N}])(?:to|with|in|into|on|onto|via|through|use|using|try|adopt|add|introduce|choose|pick|install)\s+(?:(?:a|an|the|this|our)\s*)?:?\s*$/iu;
const TAKES_OUT = /(?:^|[^\p{L}\p{N}])(?:remove|removing|drop|dropping|delete|deleting|replace|replacing|from|instead of|rid of|than|without)\s+(?:(?:a|an|the|this|our)\s+)?$/iu;
/** Hebrew writes "to", "in", "the" and the like as a letter on the word itself. */
const HEBREW_PREFIX = "[ובהלמכש]?";
const PROPOSAL_CHARS = 4_000;

/** Whether the prompt proposes an option this decision rejected: it names the whole option, not
 *  to take it out, and either the name is several words, the prompt brings it in, or the prompt
 *  is about the same subject. One everyday word that happens to be a name is not enough. */
function proposedOption(prompt: string, alternatives: readonly string[], subject: ReadonlySet<string>): boolean {
  const lower = prompt.toLowerCase();
  for (const alternative of prompt ? alternatives : []) {
    const name = optionName(alternative);
    const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!words.length || words.join("").length < 3 || words.length > 8 || !lower.includes(words[0]!)) continue;
    // The words of the name, in order, in any spelling of the gaps between them.
    const at = new RegExp(`(?<![\\p{L}\\p{N}])${/^[א-ת]/.test(words[0]!) ? HEBREW_PREFIX : ""}${words.join("[^\\p{L}\\p{N}]{0,3}")}(?:s|es)?(?![\\p{L}\\p{N}])`, "iu");
    const found = at.exec(prompt);
    if (!found) continue;
    const before = prompt.slice(0, found.index).replace(/["'`\u201c\u2018]+$/, "");
    if (TAKES_OUT.test(before.slice(-40))) continue;
    const own = lexicalTokens(name);
    if (own.size > 1 || (words.length === 1 && BRINGS_IN.test(before.slice(-40)))) return true;
    if ([...lexicalTokens(prompt)].some((term) => !own.has(term) && subject.has(term))) return true;
  }
  return false;
}

/** Words every codebase is full of: alone they never point at one rule. */
const EVERYDAY_WORDS: ReadonlySet<string> = lexicalTokens("get set has make create update add delete remove list item name type value file data user id test index util utils helper main app config common base core shared service server client api page view model store state handler manager error result text string number read write load save run start stop open close check show send find build parse format init new old all one default options input output key code function module class component route request response query task job event log message content line path url code src lib first last next time");
const MAX_FILES_OF_A_HELPER_RULE = 3;
/** The subject of a rule about one helper ("always todayInShop", on dates.js): the words of the
 *  statement that its file or the code it names is called after. No edit elsewhere brings such a
 *  rule, so the prompt is its only chance and one of these words is enough. */
function helperSubject(c: Constraint): ReadonlySet<string> {
  if (!c.scope.length || c.scope.length > MAX_FILES_OF_A_HELPER_RULE || c.scope.some((s) => /[*?{]/.test(s) || !/\.\w+$/.test(s))) return new Set();
  const stated = lexicalTokens(`${c.statement} ${c.english ?? ""}`);
  const named = [...c.scope.map((s) => s.replace(/^.*\//, "").replace(/\..*$/, "")), ...(c.statement.match(CAMEL_IDENTIFIER) ?? []), ...(c.statement.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? [])];
  return new Set([...lexicalTokens(named.join(" "))].filter((word) => stated.has(word) && !EVERYDAY_WORDS.has(word)));
}

interface Scored {
  id: string;
  kind: TaskSelectionKind;
  title: string;
  /** How many distinct prompt-named paths the record's anchors cover. */
  pathHits: number;
  /** idf-weighted sum of the rare prompt terms the record shares (identifiers x2). */
  termScore: number;
  priority: number;
  listable: boolean;
}

/** An order to run something ("deploy the shop to production"). It opens no file, so no edit brings
 *  the rules for it, and its few words are too common to select any. What stands after the verb
 *  tells the order from work on the script or the lock of that name. */
const ORDER = String.raw`(?:^|[.!?;:,\n]\s*|\b(?:and|then)\s+)(?:(?:please|now|ok|okay|so|just|can you|could you|let'?s|go ahead and|we can|you can|i want to|i want you to|i need you to|time to|ready to)[ ,]+)*`;
const NOT_A_THING = String.raw`(?!\s+(?:the\s+|a\s+|our\s+)?(?:\w+\s+)?(?:script|button|workflow|job|step|page|config|configuration|action|hook|key|log|logs|command|pipeline|lock|memory|mutex|resource|resources|handle|event|events|notes)\b)`;
const OPERATIONS: ReadonlyArray<[order: RegExp, about: RegExp]> = [
  [new RegExp(`${ORDER}(?:re-?)?(?:deploy|ship|promote|roll\\s?out)\\b${NOT_A_THING}`, "i"), /\b(?:re-?)?(?:deploy\w*|roll-?\s?outs?|go(?:es|ing)? live)\b|\bto prod(?:uction)?\b/i],
  [new RegExp(`${ORDER}(?:release|publish|tag)\\b${NOT_A_THING}`, "i"), /\b(?:releas(?:e|es|ed|ing)|publish\w*)\b/i],
  [new RegExp(`${ORDER}roll\\s?back\\b`, "i"), /\broll(?:s|ed|ing)?[- ]?back\w*\b|\bdeploy\w*\b/i],
  [new RegExp(`${ORDER}(?:migrate|run (?:the |all )?(?:\\w+ )?migrations?)\\b`, "i"), /\bmigrat\w+\b/i],
];
const ENVIRONMENTS = [/\b(?:prod|production|live)\b/i, /\bstag(?:e|ing)\b/i];

/** Names so many folders have that one of them alone says nothing. */
const IN_EVERY_FOLDER = /^(?:index|main|mod|lib|init|__init__|app|page|layout|route|types?|utils?|helpers?|config|constants|styles?|test|readme|package|values|variables|outputs|dockerfile|makefile)\./i;
/** The files a prompt names. People say "total.ts" or "cart/total.ts" for src/cart/total.ts: that is
 *  the one recorded file with this name, when there is just one. */
function recordedPaths(named: readonly string[], records: TaskSelectionRecords, exists?: (path: string) => boolean): string[] {
  let files: Set<string> | null = null;
  const out = new Set<string>();
  for (const p of named) {
    if (exists ? exists(p) : p.includes("/")) { out.add(p); continue; }
    if (!exists || IN_EVERY_FOLDER.test(p)) continue;
    files ??= new Set([...records.constraints.map((c) => c.scope), ...records.decisions.map((d) => d.related_files), ...records.bugs.map((b) => b.affected_files), ...records.findings.map((f) => f.affected_files)].flat());
    const same = [...files].filter((f) => f.endsWith(`/${p}`) && exists(f));
    if (same.length === 1) out.add(same[0]!);
  }
  return [...out];
}

/** Score live records against one prompt. Text fields per kind (title + rationale):
 *  decision title/context/decision; bug title/symptom/root_cause; constraint
 *  statement/rationale; finding title/observation. Path anchors: decision
 *  related_files, bug/finding affected_files, constraint scope globs. Priority
 *  ties break on the builder profile's kind/severity score in delivery.ts. */
export function selectForTask(records: TaskSelectionRecords, promptText: string, opts: TaskSelectionOptions = {}): TaskSelection {
  const k = Math.max(0, opts.k ?? DEFAULT_K);
  // Stack-frame lines name library APIs (writeFileSync, processTicksAndRejections), not the task:
  // when the prompt holds a real trace, neither their words nor their identifiers count.
  const promptIdentifiers = promptWordText(promptText ?? "");
  let taskTerms = termTokens(promptIdentifiers);
  // Without an existence check (pure/offline) only a slashed token is trusted as a
  // path: "e.g.", "Node.js" or "v1.2" would otherwise match a broad glob.
  const paths = recordedPaths(promptPaths(promptText ?? "", opts.root), records, opts.pathExists);
  if (!taskTerms.size && !paths.length) return { qualifying: [], top: [] };
  const base = PROFILE_BASE_SCORE.builder;
  // A pasted log or document proposes nothing.
  const said = stripHostBlocks(promptText ?? "").replace(/```[\s\S]*?(?:```|$)/g, " ").trim();
  const own = said.length <= PROPOSAL_CHARS ? said : "";
  // Tokenize every record once: the same tokens feed the document frequency and the score.
  const candidates: Array<Omit<Scored, "pathHits" | "termScore"> & { tokens: ReadonlySet<string>; anchors: readonly string[]; proposed?: boolean; order?: number; subject?: ReadonlySet<string> }> = [];
  const orders = OPERATIONS.filter(([order]) => order.test(own)).map(([, about]) => about);
  // 2: what the order does, 3: also where it goes. Another place than the one named is no help.
  const answersOrder = (text: string): number => {
    if (!orders.some((about) => about.test(text))) return 0;
    const named = ENVIRONMENTS.filter((e) => e.test(own)), here = ENVIRONMENTS.filter((e) => e.test(text));
    return !named.length || !here.length ? 2 : here.some((e) => named.includes(e)) ? 3 : 0;
  };
  const used = new Map<string, ReadonlySet<string>>();
  const consider = (id: string, kind: TaskSelectionKind, title: string, text: string[], anchors: readonly string[], priority: number, listable: boolean) => {
    const words = text.join(" "), tokens = recordWords.get(words) ?? termTokens(words);
    used.set(words, tokens);
    candidates.push({ id, kind, title, tokens, anchors, priority, listable });
  };
  for (const c of records.constraints) {
    consider(c.id, "constraint", c.statement, [c.statement, c.rationale, c.english ?? ""], c.scope,
      paths.reduce((best, path) => Math.max(best, constraintScore(c, "builder", path)), constraintScore(c, "builder", "")), c.severity !== "blocking");
    if (orders.length) candidates[candidates.length - 1]!.order = answersOrder(c.statement);
    if (!paths.length) candidates[candidates.length - 1]!.subject = helperSubject(c);
  }
  for (const d of records.decisions) {
    // The short name of a rejected option doesn't count here: whether it is proposed or merely
    // mentioned is for proposedOption to tell.
    consider(d.id, "decision", d.title, [bareTitle(d.title), d.context, d.decision, ...d.alternatives_rejected.map(withoutShortName), d.english ?? ""], d.related_files,
      base.decisions + (d.status === "accepted" ? 20 : 0) + (d.provenance.confidence ?? 0), true);
    const last = candidates[candidates.length - 1]!;
    last.proposed = proposedOption(own, d.alternatives_rejected, last.tokens);
    if (orders.length) last.order = answersOrder(`${bareTitle(d.title)} ${d.decision}`);
  }
  for (const b of records.bugs) {
    consider(b.id, "bug", b.title, [b.title, b.symptom, b.root_cause], b.affected_files,
      base.bugs + SEVERITY[b.severity] * 10 + (b.status === "open" || b.status === "regressed" ? 10 : 0), true);
  }
  for (const f of records.findings) {
    consider(f.id, "finding", f.title, [f.title, f.observation], f.affected_files, base.findings + SEVERITY[f.severity] * 10, true);
  }
  // A meta term is dropped only when it is not this repo's own vocabulary: in a product repo
  // whose records are about "findings", it is a real domain word. Hunch's own text mined back
  // from a prompt reaches only a few titles/anchors; a domain word runs through many.
  const namesTool = [...taskTerms].some((term) => SELECTION_TOOL_TERMS.has(term));
  const isMeta = (term: string): boolean => SELECTION_TOOL_TERMS.has(term) || (namesTool && SELECTION_VOCAB_TERMS.has(term));
  if (namesTool) {
    const vocabDf = new Map<string, number>();
    for (const c of candidates) {
      for (const term of termTokens([c.title, ...c.anchors].join(" "))) vocabDf.set(term, (vocabDf.get(term) ?? 0) + 1);
    }
    const domainMin = Math.max(META_DOMAIN_MIN_RECORDS, Math.ceil(META_DOMAIN_RATIO * candidates.length));
    taskTerms = new Set([...taskTerms].filter((term) => !isMeta(term) || (vocabDf.get(term) ?? 0) >= domainMin));
    if (!taskTerms.size && !paths.length) return { qualifying: [], top: [] };
  }
  const dfCap = Math.max(MIN_DF_CAP, Math.ceil(DF_CAP_RATIO * candidates.length));
  const df = new Map<string, number>();
  if (used.size <= MAX_KEPT_RECORDS) recordWords = used;
  for (const c of candidates) for (const term of c.tokens) df.set(term, (df.get(term) ?? 0) + 1);
  // A camel compound in many records is a brand (GitHub, PowerShell, GitHubActions): in a record
  // holding it, its parts count as one word. A near-unique one (df <= MIN_DF_CAP, e.g. QuotaReaper)
  // names this project, and in a record without the compound a part is an ordinary word.
  const wordGroups = new Map<string, string[]>();
  for (const [word, keys] of camelCompoundGroups(promptIdentifiers)) {
    const common = keys.filter((key) => (df.get(key) ?? 0) > MIN_DF_CAP);
    if (common.length) wordGroups.set(word, common);
  }
  // "Up to date" is about no date.
  const spoken = termTokens((promptText ?? "").replace(/\bup[- ]to[- ]date\b/gi, " "));
  const shortPrompt = lexicalTokens(stripQuotedText(stripHostBlocks(promptText ?? ""))).size < MIN_CONTENT_TOKENS;
  const strongIds = new Set([...scanIdentifiers(promptIdentifiers)].filter(([, strong]) => strong).map(([term]) => term));
  const rareTerms = new Map<string, { weight: number; strong: boolean }>();
  for (const term of taskTerms) {
    const n = df.get(term) ?? 0;
    if (n > dfCap) continue;
    // Integer weights so equal sums tie exactly and fall through to the priority tiebreak.
    const idf = Math.round(Math.log(1 + candidates.length / Math.max(1, n)) * 1000);
    // Only a strong identifier that is near-unique (df <= MIN_DF_CAP) counts, at x2, and qualifies alone.
    // Weak ones (GitHub, useEffect) add nothing: their parts are already counted as words.
    const strong = strongIds.has(term) && n <= MIN_DF_CAP;
    if (term.startsWith(ID_PREFIX) && !strong) continue;
    rareTerms.set(term, { weight: strong ? idf * IDENTIFIER_WEIGHT : idf, strong });
  }
  // The files in a pasted failure say where it broke, not what to work on: a record about
  // another file, above all the past bug with this very symptom, keeps the normal bar.
  const namesItsFiles = paths.length > 0 && !FAILURE_LINE.test(promptText ?? "");
  const scored: Scored[] = [];
  for (const { tokens, anchors, proposed, order, subject, ...rest } of candidates) {
    const words = new Set<string>();
    let identifiers = 0;
    let termScore = 0;
    for (const [term, { weight, strong }] of rareTerms) {
      if (!tokens.has(term)) continue;
      if (strong) identifiers++; else words.add(wordGroups.get(term)?.find((key) => tokens.has(key)) ?? term);
      termScore += weight;
    }
    const pathHits = paths.filter((p) => anchors.some((anchor) => pathMatchesGlob(p, anchor))).length;
    // One rare identifier alone qualifies (it counts double); a lone rare word does not.
    const needed = namesItsFiles && !pathHits && anchors.length && rest.kind !== "constraint" ? MIN_TERMS_ELSEWHERE : MIN_DISTINCT_TERMS;
    const termsQualify = shortPrompt ? identifiers > 0 : words.size + IDENTIFIER_WEIGHT * identifiers >= needed;
    // A name the project turned down says as much as a near-unique identifier.
    if (proposed) termScore += Math.round(Math.log(1 + candidates.length) * 1000) * IDENTIFIER_WEIGHT;
    if (order) termScore += Math.round(Math.log(1 + candidates.length) * 1000) * order;
    // No edit follows an order, so a blocking rule about it is told here or not at all.
    const onSubject = shortPrompt || !subject ? [] : [...words].filter((word) => spoken.has(word) && subject.has(word) && (df.get(word) ?? 0) < MIN_DF_CAP);
    for (const word of onSubject) termScore += rareTerms.get(word)?.weight ?? 0;
    if (pathHits > 0 || termsQualify || proposed || order || onSubject.length) scored.push({ ...rest, pathHits, termScore, listable: rest.listable || !!order });
  }
  // A record anchored to more of the files the prompt names outranks one that
  // shares a single (often hub) file with it; idf-weighted rare terms break the remaining ties.
  scored.sort((a, b) => b.pathHits - a.pathHits || b.termScore - a.termScore || b.priority - a.priority || a.id.localeCompare(b.id));
  // What matches half as well as the best is mostly chance: it still qualifies, but is not told.
  const best = Math.max(0, ...scored.filter((s) => s.listable).map((s) => s.termScore));
  return {
    qualifying: scored.map((s) => s.id),
    top: scored.filter((s) => s.listable && (s.pathHits > 0 || s.termScore * 2 >= best)).slice(0, k).map(({ id, kind, title }) => ({ id, kind, title })),
  };
}
