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
 *  CLAUDE.md "Top invariants" block. No rule → no text (never an empty header). */
import type { Constraint } from "./types.js";
import { isStrictBlocker } from "./strictgate.js";
import { ruleLine } from "../integrations/claudemd.js";

export const POST_COMPACT_RULE_CAP = 8;

export function postCompactRules(
  constraints: Constraint[],
  /** Ids of rules scoped to a file this session touched (ranked first). */
  sessionScoped: ReadonlySet<string> = new Set(),
  cap: number = POST_COMPACT_RULE_CAP,
): string {
  const rules = constraints
    .filter((c) => c.status === "active" && !c.valid_to && isStrictBlocker(c, false))
    .map((c, i) => ({ c, i, touched: sessionScoped.has(c.id) ? 0 : 1 }))
    .sort((a, b) => a.touched - b.touched || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : a.i - b.i))
    .map((x) => x.c);
  if (!rules.length || cap <= 0) return "";
  const shown = rules.slice(0, cap);
  const L = [`⛔ Hunch — blocking rules still in force after context compaction (re-stated; they apply whether or not the summary kept them):`];
  for (const c of shown) L.push(ruleLine(c));
  if (rules.length > shown.length) L.push(`…and ${rules.length - shown.length} more blocking rule(s) — hunch_check_constraints(scope) before editing.`);
  return L.join("\n");
}
