/**
 * Deterministic near-duplicate detection for auto-drafted decisions — hygiene,
 * not judgment (the human vouch stays untouchable; dec_a466655539 doctrine).
 *
 * The duplicate factory: a human records a decision via MCP (commit: null),
 * then commits the code — the post-commit hook synthesizes a SECOND record of
 * the same choice under a commit-keyed id. Review triage showed 7 of 14 queued
 * drafts were exactly this.
 *
 * Two layers, both model-free:
 *  - commitCoveredBy(): PRE-draft gate in syncCommit — a recent human-confirmed
 *    decision already claims this commit's files (+ subject terms) → skip the
 *    draft entirely (also saves the subscription call). Recency-windowed so an
 *    OLD decision on the same files can never suppress genuinely new work.
 *  - draftDuplicateOf(): review-time flag for drafts already in the store —
 *    full-text term overlap + file overlap against accepted records, so
 *    `hunch review` marks likely duplicates and can batch-reject them.
 */
import type { Decision } from "./types.js";
import { toPosixTarget } from "./paths.js";
import { sameTopic } from "./topics.js";

/** Days a human-confirmed decision "covers" its files against auto-drafts.
 *  Wide enough for record-then-commit workflows (even across a weekend),
 *  narrow enough that revisiting the same files next month drafts normally. */
const COVER_WINDOW_DAYS = 14;

const STOP = new Set([
  "the", "a", "an", "and", "or", "not", "for", "with", "into", "onto", "over", "under", "this", "that",
  "when", "then", "than", "from", "are", "is", "was", "were", "will", "must", "never", "always", "via",
  "instead", "rather", "only", "every", "each", "its", "their", "our", "your", "has", "have", "had",
  "feat", "fix", "chore", "docs", "refactor", "test", "tests", "add", "adds", "added", "new", "now",
]);

/** Lowercased salient terms (≥4 chars, non-stopword) — deliberately simple and
 *  deterministic; shared by both layers so their notion of "similar" agrees. */
export function dupTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.toLowerCase().matchAll(/[a-z][a-z0-9_-]{3,}/g)) if (!STOP.has(m[0])) out.add(m[0]);
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function fileSet(files: readonly string[] | undefined): Set<string> {
  return new Set((files ?? []).map(toPosixTarget).filter((f) => f && !f.includes("*")));
}

export interface Coverage {
  id: string;
  title: string;
  hoursAgo: number;
  fileOverlapPct: number;
}

/** Does a RECENT human-confirmed live decision already claim this commit's
 *  files (and roughly its subject)? Deterministic pre-draft gate. */
export function commitCoveredBy(
  codeFiles: readonly string[],
  subject: string,
  existing: readonly Decision[],
  nowMs: number,
): Coverage | null {
  const commitFiles = fileSet(codeFiles);
  if (!commitFiles.size) return null;
  const subjectTerms = dupTerms(subject);
  let best: Coverage | null = null;
  for (const d of existing) {
    if (!d.provenance.source.includes("human_confirmed")) continue;
    if (d.status === "superseded" || d.status === "rejected" || d.superseded_by || d.valid_to) continue;
    const at = Date.parse(d.valid_from ?? d.date);
    if (!Number.isFinite(at)) continue;
    const ageDays = (nowMs - at) / 86400000;
    if (ageDays < 0 || ageDays > COVER_WINDOW_DAYS) continue;
    const decFiles = fileSet(d.related_files);
    if (!decFiles.size) continue;
    let overlap = 0;
    for (const f of commitFiles) if (decFiles.has(f)) overlap++;
    const overlapRatio = overlap / commitFiles.size; // how much of the COMMIT the decision claims
    const termSim = jaccard(subjectTerms, dupTerms(`${d.title} ${d.decision}`));
    // Strong file claim alone, or a moderate claim corroborated by the subject.
    const covered = overlapRatio >= 0.6 || (overlap >= 2 && overlapRatio >= 0.34 && termSim >= 0.15);
    if (!covered) continue;
    const cov: Coverage = { id: d.id, title: d.title, hoursAgo: Math.round((nowMs - at) / 3600000), fileOverlapPct: Math.round(overlapRatio * 100) };
    if (!best || cov.fileOverlapPct > best.fileOverlapPct) best = cov;
  }
  return best;
}

export interface DupMatch {
  of: Decision;
  /** 0..1 combined similarity (term Jaccard, file-overlap boosted). */
  score: number;
}

/** Only a finalized, still-live human decision can justify deleting a draft as
 *  redundant. Proposed records may resemble one another, but choosing which one
 *  survives is review judgment—not deterministic hygiene. */
export function isAcceptedDuplicateAnchor(d: Decision): boolean {
  return d.status === "accepted"
    && d.provenance.source.includes("human_confirmed")
    && !d.superseded_by
    && !d.valid_to;
}

/** Is an existing DRAFT a near-duplicate of an accepted record? Review-time
 *  flag; threshold callers use 0.35 (batch-reject) — conservative on purpose. */
export function draftDuplicateOf(draft: Decision, existing: readonly Decision[]): DupMatch | null {
  const draftTerms = dupTerms(`${draft.title} ${draft.decision}`);
  const draftFiles = fileSet(draft.related_files);
  let best: DupMatch | null = null;
  for (const d of existing) {
    if (d.id === draft.id) continue;
    if (!isAcceptedDuplicateAnchor(d)) continue;
    const termSim = jaccard(draftTerms, dupTerms(`${d.title} ${d.decision}`));
    let fileBoost = 0;
    if (draftFiles.size) {
      const decFiles = fileSet(d.related_files);
      let overlap = 0;
      for (const f of draftFiles) if (decFiles.has(f)) overlap++;
      fileBoost = draftFiles.size ? (overlap / draftFiles.size) * 0.25 : 0;
    }
    const score = Math.min(1, termSim + fileBoost);
    if (score >= 0.35 && (!best || score > best.score)) best = { of: d, score };
  }
  return best;
}

/** Words that say what a record is about, in any script. */
function subjectTerms(d: Pick<Decision, "title" | "decision" | "alternatives_rejected">): Set<string> {
  const out = new Set<string>();
  for (const m of `${d.title} ${d.decision} ${d.alternatives_rejected.join(" ")}`.toLowerCase().matchAll(/[\p{L}\p{N}_]{4,}/gu)) if (!STOP.has(m[0])) out.add(m[0]);
  return out;
}

/** A record over more files than this is about the repository, not about these files. */
const MAX_REPLACE_FILES = 12;
const REPLACE_SIMILARITY = 0.16;

/** Live decisions the one just recorded may replace, closest first: they share a file and speak
 *  of the same things. Only asked about, never acted on. */
export function mayReplace(rec: Decision, live: readonly Decision[], max = 2): Decision[] {
  const files = fileSet(rec.related_files);
  if (rec.status !== "accepted" || rec.superseded_by || rec.valid_to || !files.size || files.size > MAX_REPLACE_FILES) return [];
  const terms = subjectTerms(rec);
  const scored: Array<{ d: Decision; score: number }> = [];
  for (const d of live) {
    if (d.id === rec.id || d.id === rec.supersedes || d.status !== "accepted" || d.superseded_by || d.valid_to) continue;
    if (rec.topic && d.topic && !sameTopic(rec.topic, d.topic)) continue; // a person split them already
    const theirs = fileSet(d.related_files);
    if (!theirs.size || theirs.size > MAX_REPLACE_FILES || ![...theirs].some((f) => files.has(f))) continue;
    const score = jaccard(terms, subjectTerms(d));
    if (score >= REPLACE_SIMILARITY) scored.push({ d, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id)).slice(0, max).map((s) => s.d);
}

const TAKEN_BACK = /\b(?:no|not|without|instead|drop(?:s|ped)?|remov\w*|replac\w*|stop\w*|avoid\w*|never|rather|away|off|from|leave|kill|retire\w*|over|than)\b|n't\b/i;
const wordsOf = (s: string): string[] => (s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w) && !/^(?:a|an|use|using|used|keep|kept|to|of|on|in|by|as|at|it|be)$/.test(w));

/** What an earlier decision turned down and this one, on the same file and matter, now takes. Only
 *  a plain case counts: the turned-down option is short and this title names all of it. */
export function takesRejected(rec: Decision, live: readonly Decision[]): { of: Decision; option: string }[] {
  if (!live.length) return [];
  const files = fileSet(rec.related_files), title = wordsOf(rec.title), named = new Set(title);
  if (rec.status !== "accepted" || rec.superseded_by || rec.valid_to || !files.size || files.size > MAX_REPLACE_FILES || TAKEN_BACK.test(rec.title)) return [];
  const own = rec.alternatives_rejected.map((a) => wordsOf(a).join(" "));
  return live.flatMap((d) => {
    if (d.id === rec.id || d.id === rec.supersedes || d.status !== "accepted" || d.superseded_by || d.valid_to || d.date > rec.date) return [];
    if (rec.topic && d.topic && !sameTopic(rec.topic, d.topic)) return []; // a person split them already
    const theirs = fileSet(d.related_files), old = new Set(wordsOf(d.title));
    if (!theirs.size || theirs.size > MAX_REPLACE_FILES || ![...theirs].some((f) => files.has(f))) return [];
    const option = d.alternatives_rejected.find((a) => {
      const want = wordsOf(a.split(/[:;(,]|\s[-–—]\s|\s(?:because|since|as|for|due)\s/)[0]!);
      return want.length > 0 && want.length <= 4 && want.every((w) => named.has(w)) && want.some((w) => !old.has(w)) && !own.includes(want.join(" "))
        && [...title].some((w) => old.has(w) && !want.includes(w));
    });
    return option ? [{ of: d, option }] : [];
  });
}

/** Every pair of recorded decisions where the later one takes what the earlier one turned down. */
export function rejectedYetTaken(decisions: readonly Decision[]): { taken: Decision; of: Decision; option: string }[] {
  const byFile = new Map<string, Decision[]>();
  for (const d of decisions) if (d.alternatives_rejected.length) for (const f of fileSet(d.related_files)) (byFile.get(f) ?? byFile.set(f, []).get(f)!).push(d);
  return decisions.flatMap((d) => takesRejected(d, [...new Set([...fileSet(d.related_files)].flatMap((f) => byFile.get(f) ?? []))]).map((h) => ({ taken: d, ...h })));
}
