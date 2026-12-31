import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  commitRepairEscalations,
  editConflictEscalations,
  pendingEscalations,
  policyEscalations,
  readActivePendingRepairs,
  withheldRewrites
} from "./shared-2ZJLGWTN.js";
import {
  premiseEscalations
} from "./shared-3JUSFTJH.js";

// src/cli/openQuestions.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
async function openQuestions(store, root) {
  const decisions = store.told();
  const queuedRepairs = readActivePendingRepairs(root);
  const items = [
    ...pendingEscalations(decisions),
    ...premiseEscalations(decisions, { now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync(join(root, p)) }),
    ...editConflictEscalations([...store.recs("decisions"), ...store.recs("constraints"), ...store.recs("bugs"), ...store.recs("findings")]),
    ...commitRepairEscalations(queuedRepairs, decisions, decisions, withheldRewrites(root, queuedRepairs))
  ];
  try {
    const { ConstitutionService } = await import("./shared-42VBP33B.js");
    items.push(...policyEscalations(new ConstitutionService(store, root).list().map((p) => ({ ...p, last_action: p.audit.at(-1)?.action ?? null }))));
  } catch {
  }
  return items;
}

export {
  openQuestions
};
