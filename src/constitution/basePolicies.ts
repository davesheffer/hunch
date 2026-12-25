/** One change must not drop a blocking policy and break it. The policies of the base that a change
 *  takes away or alters are judged once more, as the base had them, against the code it leaves. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { RuleChange } from "../core/ruleChanges.js";
import type { DiffStatus } from "../extractors/diff.js";
import { filesAtRev } from "../extractors/git.js";
import type { HunchStore } from "../store/hunchStore.js";
import type { PolicySpec } from "./schema.js";
import { ConstitutionService, type PolicyEvaluationSet } from "./service.js";

export interface BasePolicies {
  policies: PolicySpec[];
  changes: RuleChange[];
  evaluate(opts: Parameters<ConstitutionService["evaluate"]>[0]): PolicyEvaluationSet[];
  close(): void;
}

/** Null when the change leaves every blocking policy of the base as it was. */
export function basePolicies(store: HunchStore, root: string, gate: Pick<DiffStatus, "policies" | "baseRev">): BasePolicies | null {
  const touched = (gate.policies ?? []).filter((p) => p.touched);
  if (!touched.length || !gate.baseRev) return null;
  const home = join(mkdtempSync(join(tmpdir(), "hunch-base-")), ".hunch");
  const close = (): void => rmSync(dirname(home), { recursive: true, force: true });
  try {
    mkdirSync(home);
    for (const kind of ["policies", "proofs", "dispositions"]) {
      for (const [path, text] of filesAtRev(gate.baseRev, [`.hunch/${kind}/`], root)) {
        if (text === null) continue;
        mkdirSync(join(home, kind), { recursive: true });
        writeFileSync(join(home, kind, basename(path)), text);
      }
    }
    const service = new ConstitutionService(store, root, home);
    const now = new Map(new ConstitutionService(store, root).list().map((p) => [p.id, p]));
    const how = new Map<string, string>();
    const policies = service.list({ publicOnly: true }).filter((p) => {
      if (p.state !== "active_blocking" || !touched.some((t) => t.name === `${p.id}.json`)) return false;
      const is = now.get(p.id);
      if (!is) how.set(p.id, "removes it");
      else if (is.state !== "active_blocking") how.set(p.id, "turns it off");
      else if (JSON.stringify([is.assertion, is.scope]) !== JSON.stringify([p.assertion, p.scope])) how.set(p.id, "changes what it checks");
      return how.has(p.id);
    });
    if (!policies.length) { close(); return null; }
    return {
      policies,
      changes: policies.map((p) => ({ id: p.id, statement: p.statement, how: how.get(p.id)! })),
      evaluate: (opts) => policies.flatMap((p) => service.evaluate({ ...opts, id: p.id, publicOnly: true })).filter((r) => r.blocks)
        .map((r) => ({ ...r, evaluation: { ...r.evaluation, explanation: `This change also ${how.get(r.policy.id)}; to drop a policy, do that in a change of its own first. ${r.evaluation.explanation}` } })),
      close,
    };
  } catch (error) { close(); throw error; }
}
