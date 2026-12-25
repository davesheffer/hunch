/** What a change does to the signed rules themselves. A gate that read only the rules the change
 *  leaves behind would let one pull request delete a rule and break it. */
import type { RuleFileChange } from "../extractors/diff.js";
import { effectiveForbids } from "./constraintmatch.js";
import { pathMatchesGlob } from "./glob.js";
import { migrateRaw } from "./migrate.js";
import { isHumanConfirmed, isStrictBlocker } from "./strictgate.js";
import { ConstraintSchema, type Constraint } from "./types.js";

/** A blocking rule the change takes away or loosens, for a person to look at. */
export interface RuleChange { id: string; statement: string; how: string }

function parse(text: string, version: number): Constraint | null {
  try {
    const r = ConstraintSchema.safeParse(migrateRaw("constraints", JSON.parse(text), version));
    return r.success ? r.data : null;
  } catch { return null; }
}

/** How `now` asks less than `was`, in words that follow "this change"; null when it does not. */
function loosened(was: Constraint, now: Constraint): string | null {
  if (now.status === "retired") return "retires it";
  if (now.status === "draft") return "turns it back into a draft";
  if (now.severity !== "blocking") return `makes it ${now.severity === "warning" ? "a warning" : "advice"}`;
  if (!isStrictBlocker(now, false) || (isHumanConfirmed(was.provenance.source) && !isHumanConfirmed(now.provenance.source))) return "takes its signature off";
  if (was.scope.some((g) => !now.scope.some((n) => n === g || pathMatchesGlob(g, n)))) return "makes it cover fewer files";
  const a = effectiveForbids(was), b = effectiveForbids(now);
  if (a && (["deps", "symbols", "patterns"] as const).some((k) => a[k].some((x) => !b?.[k].includes(x)))) return "makes it check for less";
  return was.statement === now.statement ? null : "rewords it";
}

/** Split the rule records that differ from the base into the base's rules still to be enforced
 *  and what the change did to them. `current`: the rule the store enforces under that id. */
export function judgeRuleFiles(files: readonly RuleFileChange[], current: (id: string) => Constraint | undefined): { enforce: Array<{ rule: Constraint; how: string }>; changes: RuleChange[] } {
  const enforce: Array<{ rule: Constraint; how: string }> = [], changes: RuleChange[] = [];
  for (const f of files) {
    const rule = parse(f.base, f.version);
    if (!rule || !isStrictBlocker(rule, false)) continue;
    if (!f.touched) { enforce.push({ rule, how: "" }); continue; } // only the base moved on
    const now = f.head.trim() ? parse(f.head, f.version) : null;
    // Its file is gone, but the same rule may still stand elsewhere (moved to a memory repository).
    const stands = now ?? (f.head.trim() ? null : current(rule.id) ?? null);
    const how = stands ? loosened(rule, stands) : f.head.trim() ? "leaves its record unreadable" : "removes it";
    if (!how) continue;
    enforce.push({ rule, how });
    changes.push({ id: rule.id, statement: rule.statement, how });
  }
  return { enforce, changes };
}
