/**
 * Whether anyone ever said why. A draft written from a commit that only says what it removed can't
 * stop a mistake, and it costs the assistant turns (bench/chat-ab: 39% more, nothing prevented).
 * Such a draft stays in the graph for links, blame and `hunch why`, but isn't put before the
 * assistant unasked. Read from the commit itself, never from what the drafting model wrote, and by
 * counting words, so it works in any language. When unsure the reason counts as stated.
 */
import { DIFF_TRUNCATED_LINE } from "../extractors/diff.js";
import { laterFixes, laterRewrites } from "./repairs.js";
import { elsewhere } from "./topics.js";
import type { Decision } from "./types.js";

/** On the evidence of a draft whose commit, chat and pull request gave no reason. */
export const UNSTATED = "why:unstated";

const SUBJECT_WORDS = 6;
const BODY_WORDS = 4;
const COMMENT_WORDS = 6;

const TRAILER = /^(?:[\p{L}][\p{L}-]*: \S|🤖|_?Generated (?:by|with)\b|https?:\/\/\S+$)/u;
const PREFIX = /^\p{L}+(?:\([^)]*\))?!?:\s*/u;
/** "Title (#12)": the reason may be in that pull request. */
const NAMES_PR = /\(#\d+\)\s*$|^Merge pull request #\d+/;
const COMMENT = /^(?:\/\/|\/\*|\*|#|--|<!--|;|"""|''')/;
const PROSE_FILE = /\.(?:md|mdx|txt|rst|adoc)$/i;
/** Written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;

const words = (text: string): number =>
  (text.replace(UNSPACED, " ").match(/[\p{L}\p{N}][^\s]*/gu)?.length ?? 0) + Math.floor((text.match(UNSPACED)?.length ?? 0) / 2);

/** The message holds more than the name of the change, or points to a pull request nobody read. */
export function messageSaysWhy(meta: { subject: string; body: string }, prRead = false): boolean {
  if (!prRead && NAMES_PR.test(meta.subject)) return true;
  if (words(meta.subject.replace(/\(#\d+\)\s*$/, "").replace(PREFIX, "")) >= SUBJECT_WORDS) return true;
  return words(meta.body.split("\n").map((l) => l.trim()).filter((l) => !TRAILER.test(l)).join(" ")) >= BODY_WORDS;
}

/** The commit adds a sentence of its own: a comment, or prose in a document. */
export function diffSaysWhy(diff: string): boolean {
  if (diff.includes(DIFF_TRUNCATED_LINE)) return true;
  const removed = new Set(diff.split("\n").filter((l) => l.startsWith("-") && !l.startsWith("--- ")).map((l) => l.slice(1).trim()));
  let prose = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) { prose = PROSE_FILE.test(line.replace(/\t$/, "")); continue; }
    if (!line.startsWith("+")) continue;
    const text = line.slice(1).trim();
    if ((prose || COMMENT.test(text)) && words(text) >= COMMENT_WORDS && !removed.has(text)) return true;
  }
  return false;
}

/** "The input does not state the motivation.": the drafting model on what it was given. It tells nobody
 *  anything about the code. */
const ABOUT_INPUT = /^(?:the|this|neither the|no)\b.{0,60}?\b(?:input|commit|message|subject|text|diff|changelog|description|reason|motivation)\b.{0,80}?\b(?:(?:do|does|did)(?: not|n't)|is not|isn't|are not|never|nor|no)\b.{0,30}?\b(?:state[ds]?|say|says|explain(?:s|ed)?|mention(?:s|ed)?|give[ns]?|record(?:s|ed)?|spell(?:s|ed)?)\b|^the input (?:does not|doesn't) (?:show|describe|confirm|name)\b/i;
export function withoutGaps(text: string): string {
  return text.split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter((s) => !ABOUT_INPUT.test(s)).join(" ");
}

/** Written by a capture alone: no person or assistant stood behind it. */
export const machineMade = (d: Decision): boolean => /\b(?:llm_draft|inferred)\b/.test(d.provenance.source) && !/\b(?:human_confirmed|agent_recorded)\b/.test(d.provenance.source);

/** A captured draft that still waits for a person. One told as another branch's doesn't speak here. */
export const awaitsPerson = (d: Decision): boolean => d.status === "proposed" && machineMade(d) && !elsewhere(d);

/** A machine-made draft that no person or assistant vouched for, tied to a commit. Before 2.5
 *  captures were saved as accepted, so both statuses count. */
export function isBareDraft(d: Decision): boolean {
  return !!d.commit && !d.topic && !d.caused_by_bug && (d.status === "accepted" ? machineMade(d) : awaitsPerson(d));
}

/** Ids to leave out of what the assistant gets unasked: drafts without a reason, and drafts whose
 *  code a later captured commit rewrote, unless they turned something down. `verdicts` holds the answer for commits
 *  drafted before the evidence carried it: commit -> did it say why. */
export function heldBackDecisions(decisions: readonly Decision[], verdicts: () => Readonly<Record<string, boolean | null>> = () => ({})): Set<string> {
  const out = new Set<string>();
  let known: Readonly<Record<string, boolean | null>> | undefined;
  for (const d of decisions) {
    if (!isBareDraft(d)) continue;
    if (d.provenance.evidence.includes(UNSTATED) || (known ??= verdicts())[d.commit!] === false) out.add(d.id);
  }
  const rewritten = laterRewrites(decisions);
  for (const d of decisions) if (rewritten.has(d.id) && !d.alternatives_rejected.length && isBareDraft(d)) out.add(d.id);
  // Code that later needed a fix has something to say after all.
  if (out.size) for (const id of laterFixes(decisions).keys()) out.delete(id);
  return out;
}
