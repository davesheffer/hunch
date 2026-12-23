/** The blocking rules re-stated after context compaction (or /clear).
 *
 *  Compaction summarizes the conversation, and an instruction the agent was given
 *  ("ask before X", "never Y") can be summarized away — after which the agent acts
 *  as if it never existed. Grounding comes back on demand (the dedup map is reset),
 *  but only when the agent next touches a file; the rules that can block should be
 *  in its context from the first post-compaction turn. So SessionStart with source
 *  compact|clear re-states them: the host's PreCompact output does not reach the
 *  model, SessionStart's additionalContext does.
 *
 *  Which rules: in force (active, no closed window) and passing the same gate that
 *  lets a rule FAIL a commit (strictgate.isStrictBlocker: blocking severity and
 *  human-confirmed or high-confidence). Rules whose scope matches a file this session
 *  edited come first, then the rest of the repo's, capped. Same line format as the
 *  CLAUDE.md "Top invariants" block. No rule → no text (never an empty header).
 *
 *  Rules kept in a private overlay are counted, never quoted or named: a session
 *  transcript travels further than a terminal. Their text still reaches the agent
 *  when it edits a file they cover. */
import type { Constraint } from "./types.js";
import { isStrictBlocker } from "./strictgate.js";
import { ruleLine } from "../integrations/claudemd.js";

export const POST_COMPACT_RULE_CAP = 8;

export function postCompactRules(
  constraints: Constraint[],
  /** Ids of rules scoped to a file this session touched (ranked first). */
  sessionScoped: ReadonlySet<string> = new Set(),
  cap: number = POST_COMPACT_RULE_CAP,
  /** Overlay-only rules, when the overlay is a privacy boundary. */
  privateRules: Constraint[] = [],
): string {
  const canBlock = (c: Constraint): boolean => c.status === "active" && !c.valid_to && isStrictBlocker(c, false);
  const hidden = privateRules.filter(canBlock).length;
  const rules = constraints
    .filter(canBlock)
    .map((c, i) => ({ c, i, touched: sessionScoped.has(c.id) ? 0 : 1 }))
    .sort((a, b) => a.touched - b.touched || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : a.i - b.i))
    .map((x) => x.c);
  if ((!rules.length && !hidden) || cap <= 0) return "";
  const shown = rules.slice(0, cap);
  const L = [`⛔ Hunch — blocking rules still in force after context compaction (re-stated; they apply whether or not the summary kept them):`];
  for (const c of shown) L.push(ruleLine(c));
  if (rules.length > shown.length) L.push(`…and ${rules.length - shown.length} more blocking rule(s) — hunch_check_constraints(scope) before editing.`);
  if (hidden) L.push(`${shown.length ? "Also" : "-"} ${hidden} blocking rule${hidden === 1 ? "" : "s"} in the user's private memory, not quoted here. You get the text when you edit a file ${hidden === 1 ? "it covers" : "they cover"}.`);
  return L.join("\n");
}
