/**
 * Which earlier decisions a fix corrected. When a fix commit is captured, the lines it
 * replaced are traced to the commits that wrote them (fixedOrigins in extractors/git.ts), and
 * the decisions of those commits are named in the new record's evidence. Pure: no schema
 * change, no model call. It says where a fault came from, never that the choice was wrong.
 */
import type { Decision } from "./types.js";

export const REPAIRS_PREFIX = "repairs:";
/** An origin that wrote less than this share of the replaced lines is noise. */
const MIN_SHARE = 0.25;
const MAX_ORIGINS = 2;

/** "Fix" as teams that don't write English commit messages say it. Most still use `fix:`; a
 *  word missing here only means the fix isn't linked to the decision it corrected. */
const FIX_ELSEWHERE = /(?<!\p{L})(?:תיקון|תיקנתי|תוקן|לתקן|تصحيح|إصلاح|исправ\p{L}*|correg\p{L}*|corrig\p{L}*|arregl\p{L}*|behebt|behoben|korrigier\p{L}*)(?!\p{L})|修复|修正|수정/iu;

/** A commit whose subject says it repairs something: `fix: …`, `fix(pay): …`, `Hotfix …`, `תיקון: …`. */
export const isFixSubject = (subject: string): boolean =>
  FIX_ELSEWHERE.test(subject) ||
  /^(?:(?:hot|bug)[-_ ]?)?fix(?:es|ed|ing)?\b/i.test(subject.trim()) || /\b(?:hotfix|bugfix|regression)\b/i.test(subject);

export interface FixOrigin { sha: string; lines: number }

/** The commits that wrote a fair share of what a fix replaced, most lines first. */
export function mainOrigins(origins: readonly FixOrigin[]): FixOrigin[] {
  const total = origins.reduce((n, o) => n + o.lines, 0);
  return [...origins].filter((o) => o.lines / total >= MIN_SHARE).sort((a, b) => b.lines - a.lines || a.sha.localeCompare(b.sha)).slice(0, MAX_ORIGINS);
}

const madeBy = (d: Decision, sha: string): boolean => !!d.commit && d.commit.length >= 7 && (sha.startsWith(d.commit) || d.commit.startsWith(sha));

/** Evidence entries for a fix's own record. */
export function repairEvidence(origins: readonly FixOrigin[], decisions: readonly Decision[], selfId: string): string[] {
  const ids = mainOrigins(origins).flatMap((o) => decisions.filter((d) => d.id !== selfId && madeBy(d, o.sha)).map((d) => d.id));
  return [...new Set(ids)].map((id) => `${REPAIRS_PREFIX}${id}`);
}

export const repairedIds = (d: Decision): string[] =>
  d.provenance.evidence.filter((e) => e.startsWith(REPAIRS_PREFIX)).map((e) => e.slice(REPAIRS_PREFIX.length));

/** Decision id -> the later fixes that corrected it, newest first. */
export function laterFixes(decisions: readonly Decision[]): Map<string, Decision[]> {
  const out = new Map<string, Decision[]>();
  for (const d of decisions) {
    if (d.status === "rejected") continue;
    for (const id of repairedIds(d)) out.set(id, [...(out.get(id) ?? []), d]);
  }
  for (const list of out.values()) list.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return out;
}
