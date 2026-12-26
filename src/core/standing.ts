/**
 * How a decision stands for whoever reads it here. `HunchStore.told()` is the one place that works
 * it out (extractors/landing.ts asks git, `withDisputes` compares topics) and writes it in front of
 * the title, so a reader that prints a title can't leave it out. The status slot is `standing()`.
 * Decisions told this way are for reading only: never write one back.
 */
import type { Constraint, Decision } from "./types.js";
import { reopened, replacedInCircle, topicCollisions } from "./topics.js";

export const REVERTED = "(its commit was reverted) ";
export const WORK_REVERTED = "(the work it was decided for was reverted) ";
export const MAYBE_REVERTED = "(work done along with it was reverted: check that it still holds) ";
const DISPUTED = "(UNRESOLVED, ask the user which stands; also live: ";
const NOTE = /^(?:\((?:(?:on branch .+?|made with no branch checked out.*?), not merged yet|from branch .+?, never merged|its commit was reverted|the work it was decided for was reverted|work done along with it was reverted: check that it still holds|UNRESOLVED, ask the user which stands; also live: [^)]+)\) )+/;

/** The notes in front of a told title, with its trailing space, or "". */
export const standingNote = (title: string): string => NOTE.exec(title)?.[0] ?? "";
/** The title as recorded: for hashes, for matching, and where the note was already said. */
export const bareTitle = (title: string): string => title.slice(standingNote(title).length);
export const isDisputed = (d: Pick<Decision, "title">): boolean => d.title.startsWith(DISPUTED);

/** The status slot: what replaced a decision, or that nobody settled it. */
export function standing(d: Pick<Decision, "status" | "superseded_by" | "title">): string {
  if (d.superseded_by) return `superseded → ${d.superseded_by}`;
  return isDisputed(d) ? "UNRESOLVED" : d.status;
}

/** Two live decisions on one topic: neither is what was decided. Nor is either of two that replace each
 *  other; those are both told as in force, under one topic, so that every reader asks. */
export function withDisputes(stored: Decision[]): Decision[] {
  const circles = new Map(replacedInCircle(stored).flatMap((all) => all.map((d) => [d.id, all.find((o) => o.topic)?.topic ?? all[0]!.title] as const)));
  const decisions = circles.size ? stored.map((d) => (circles.has(d.id) ? { ...reopened(d), topic: circles.get(d.id)! } : d)) : stored;
  const open = topicCollisions(decisions);
  if (!open.size) return decisions;
  const rivals = new Map([...open.values()].flatMap((all) => all.map((d) => [d.id, all.filter((o) => o.id !== d.id).map((o) => o.id)] as const)));
  return decisions.map((d) => (rivals.has(d.id) ? { ...d, title: `${DISPUTED}${rivals.get(d.id)!.join(", ")}) ${d.title}` } : d));
}

/** The newer rule that reverses this one, which nobody signed; null when there is none. */
export function replacedBy(c: Pick<Constraint, "provenance"> & Partial<Pick<Constraint, "challenge">>): string | null {
  const next = /^superseded by (con_\w+)$/.exec(c.challenge?.reason ?? "")?.[1];
  return next && !c.provenance.source.split("+").includes("human_confirmed") ? next : null;
}

/** " (being replaced by con_x)": told side by side without it, the two contradict each other. With
 *  `all` rules at hand, nothing is said for a newer rule that was itself thrown away. */
export function replacedNote(c: Parameters<typeof replacedBy>[0], all?: readonly Constraint[]): string {
  const next = replacedBy(c);
  return next && (!all || all.some((o) => o.id === next && o.status !== "retired" && !o.valid_to)) ? ` (being replaced by ${next})` : "";
}
