import { existsSync } from "node:fs";
import { join } from "node:path";
import { commitRepairEscalations, editConflictEscalations, pendingEscalations, policyEscalations, type Escalation } from "../core/escalations.js";
import { premiseEscalations } from "../core/premises.js";
import { readActivePendingRepairs, withheldRewrites } from "../core/repairqueue.js";
import type { HunchStore } from "../store/hunchStore.js";

/** Everything only a person can settle, as `hunch escalations` lists it and the start page counts it. */
export async function openQuestions(store: HunchStore, root: string): Promise<Escalation[]> {
  const decisions = store.told();
  const queuedRepairs = readActivePendingRepairs(root);
  const items = [
    ...pendingEscalations(decisions),
    ...premiseEscalations(decisions, { now: new Date().toISOString(), exists: (p) => existsSync(join(root, p)) }),
    ...editConflictEscalations([...store.recs("decisions"), ...store.recs("constraints"), ...store.recs("bugs"), ...store.recs("findings")]),
    ...commitRepairEscalations(queuedRepairs, decisions, decisions, withheldRewrites(root, queuedRepairs)),
  ];
  // Fail open: a broken policy store must not take the memory questions down.
  try {
    const { ConstitutionService } = await import("../constitution/service.js");
    items.push(...policyEscalations(new ConstitutionService(store, root).list().map((p) => ({ ...p, last_action: p.audit.at(-1)?.action ?? null }))));
  } catch { /* the memory questions still show */ }
  return items;
}
