/** What a change does to the signed rules themselves. A gate that read only the rules the change
 *  leaves behind would let one pull request delete a rule and break it. */
import type { RuleFileChange } from "../extractors/diff.js";
import { effectiveForbids } from "./constraintmatch.js";
import { included, isExclusion, pathMatchesGlob } from "./glob.js";
import { withoutBom } from "./jsonc.js";
import { migrateRaw } from "./migrate.js";
import { isHumanConfirmed, isStrictBlocker } from "./strictgate.js";
import { isInForce } from "./topics.js";
import { ConstraintSchema, DecisionSchema, type Constraint, type Decision } from "./types.js";

/** A blocking rule, decision or policy the change takes away or loosens, for a person to look at. */
export interface RuleChange { id: string; statement: string; how: string }

export function parseRecord<K extends "constraints" | "decisions">(kind: K, text: string, version: number): (K extends "decisions" ? Decision : Constraint) | null {
  try {
    const r = (kind === "decisions" ? DecisionSchema : ConstraintSchema).safeParse(migrateRaw(kind, JSON.parse(withoutBom(text)), version));
    return r.success ? r.data as K extends "decisions" ? Decision : Constraint : null;
  } catch { return null; }
}

/** Whether a scope entry is missing from the new scope only because its files were renamed. */
export type OnlyMoved = (entry: string, now: readonly string[]) => boolean;

/** Whether `now` takes out files that `was` covered. */
const leavesOutMore = (was: readonly string[], now: readonly string[], moved: OnlyMoved): boolean =>
  now.some((n) => isExclusion(n) && !was.some((w) => isExclusion(w) && (w === n || pathMatchesGlob(n.slice(1), w.slice(1)) || moved(w, [n]))));

/** How `now` asks less than `was`, in words that follow "this change"; null when it does not. */
export function loosened(was: Constraint, now: Constraint, moved: OnlyMoved): string | null {
  if (now.status === "retired") return "retires it";
  if (now.status === "draft") return "turns it back into a draft";
  if (now.severity !== "blocking") return `makes it ${now.severity === "warning" ? "a warning" : "advice"}`;
  if (!isStrictBlocker(now, false) || (isHumanConfirmed(was.provenance.source) && !isHumanConfirmed(now.provenance.source))) return "takes its signature off";
  if (included(was.scope).some((g) => !now.scope.some((n) => n === g || pathMatchesGlob(g, n)) && !moved(g, now.scope)) || leavesOutMore(was.scope, now.scope, moved)) return "makes it cover fewer files";
  const a = effectiveForbids(was), b = effectiveForbids(now);
  if (a && (["deps", "symbols", "patterns"] as const).some((k) => a[k].some((x) => !b?.[k].includes(x)))) return "makes it check for less";
  return was.statement === now.statement ? null : "rewords it";
}

/** Split the rule records that differ from the base into the base's rules still to be enforced
 *  and what the change did to them. `current`: the rule the store enforces under that id. */
export function judgeRuleFiles(files: readonly RuleFileChange[], current: (id: string) => Constraint | undefined, moved: OnlyMoved = () => false): { enforce: Array<{ rule: Constraint; how: string }>; changes: RuleChange[] } {
  const enforce: Array<{ rule: Constraint; how: string }> = [], changes: RuleChange[] = [];
  for (const f of files) {
    const rule = parseRecord("constraints", f.base, f.version);
    if (!rule || !isStrictBlocker(rule, false)) continue;
    if (!f.touched) { enforce.push({ rule, how: "" }); continue; } // only the base moved on
    const now = f.head.trim() ? parseRecord("constraints", f.head, f.version) : null;
    // Its file is gone, but the same rule may still stand elsewhere (moved to a memory repository).
    const stands = now ?? (f.head.trim() ? null : current(rule.id) ?? null);
    const how = stands ? loosened(rule, stands, moved) : f.head.trim() ? "leaves its record unreadable" : "removes it";
    if (!how) continue;
    enforce.push({ rule, how });
    changes.push({ id: rule.id, statement: rule.statement, how });
  }
  return { enforce, changes };
}

/** What a check holds a change to because a person signed it in this decision. */
export interface SignedPart { what: string; scope: readonly string[] }
export const signedParts = (d: Decision): SignedPart[] => [
  ...d.rejected_tripwires.filter((t) => isHumanConfirmed(t.provenance.source)).map((t) => ({ what: JSON.stringify([t.alternative, t.forbids]), scope: t.scope })),
  ...(isHumanConfirmed(d.provenance.source) && d.status !== "proposed" ? d.conformance ?? [] : []).map((p) => ({ what: JSON.stringify([p.assert, p.subject, p.object ?? null, p.transitive]), scope: [] })),
];
const stillThere = (part: SignedPart, now: readonly SignedPart[], moved: OnlyMoved): boolean => now.some((n) => n.what === part.what
  && (JSON.stringify(n.scope) === JSON.stringify(part.scope) || (part.scope.length > 0 && n.scope.length > 0 && included(part.scope).every((g) => n.scope.includes(g) || moved(g, n.scope)) && !leavesOutMore(part.scope, n.scope, moved))));

/** The same for decisions. One that a person signed and that replaces the old one ends it at once:
 *  a change of mind and the code for it belong together. `how` is "" when only the base moved on. */
export function judgeDecisionFiles(files: readonly RuleFileChange[], current: (id: string) => Decision | undefined, moved: OnlyMoved = () => false): { enforce: Array<{ decision: Decision; how: string }>; changes: RuleChange[] } {
  const enforce: Array<{ decision: Decision; how: string }> = [], changes: RuleChange[] = [];
  for (const f of files) {
    const was = parseRecord("decisions", f.base, f.version);
    if (!was || !isInForce(was)) continue;
    const parts = signedParts(was);
    if (!parts.length) continue;
    if (!f.touched) { enforce.push({ decision: was, how: "" }); continue; }
    const now = f.head.trim() ? parseRecord("decisions", f.head, f.version) : current(was.id) ?? null;
    const kept = now && isInForce(now) ? signedParts(now) : [];
    if (parts.every((p) => stillThere(p, kept, moved))) continue;
    const next = now?.superseded_by ? current(now.superseded_by) : undefined;
    const how = !now ? f.head.trim() ? "leaves its record unreadable" : "removes it"
      : next ? `replaces it with “${next.title}”` : !isInForce(now) ? "ends it" : "makes it check for less";
    if (!(next && isInForce(next) && isHumanConfirmed(next.provenance.source))) enforce.push({ decision: was, how });
    changes.push({ id: was.id, statement: was.title, how });
  }
  return { enforce, changes };
}
