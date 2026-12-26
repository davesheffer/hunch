/** Rules that speak of the same thing in the same place. Hunch can't tell whether they agree: a person can. */
import { lexicalTokens } from "./delivery.js";
import { pathMatchesGlob } from "./glob.js";
import type { Constraint } from "./types.js";

const meet = (a: readonly string[], b: readonly string[]): boolean => a.some((x) => b.some((y) => x === y || pathMatchesGlob(x, y) || pathMatchesGlob(y, x)));

/** The live rules on the same files that share most of their words with this one, the closest first. */
export function closeRules(rule: Constraint, rules: readonly Constraint[]): Constraint[] {
  const words = (c: Constraint): Set<string> => lexicalTokens(`${c.statement} ${c.english ?? ""}`), own = words(rule);
  return rules.filter((c) => c.id !== rule.id && c.status !== "retired" && !c.challenge && c.id !== rule.replaces && meet(rule.scope, c.scope))
    .map((c) => { const other = words(c), shared = [...other].filter((w) => own.has(w)).length; return { c, shared, share: shared / Math.max(1, Math.min(own.size, other.size)) }; })
    .filter((x) => x.shared > 1 && x.share >= 0.5)
    .sort((a, b) => b.share - a.share || a.c.id.localeCompare(b.c.id)).map((x) => x.c);
}
