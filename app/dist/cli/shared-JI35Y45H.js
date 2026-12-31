import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  displayState
} from "./shared-3JUSFTJH.js";

// src/cli/jsonViews.ts
var KIND_OF = { dec: "decisions", bug: "bugs", con: "constraints", fnd: "findings", rb: "runbooks", tht: "thoughts" };
function isPrivateHere(store, id) {
  const kind = KIND_OF[id.slice(0, id.indexOf("_"))];
  return !!kind && (store.isPersonal(kind, id) || !store.unified && !store.json.get(kind, id) && !!store.getPrivateRec(kind, id));
}
function ruleJson(c) {
  return {
    id: c.id,
    statement: c.statement,
    severity: c.severity,
    scope: c.scope,
    status: c.status,
    displayState: displayState(c),
    challenge: c.challenge ?? null,
    source_decision: c.source_decision ?? null
  };
}
function decisionJson(d) {
  return { id: d.id, title: d.title, decision: d.decision, status: d.status, ...d.superseded_by ? { superseded_by: d.superseded_by } : {}, source: d.provenance.source, confidence: d.provenance.confidence };
}
function reviewJson(o) {
  const item = (it) => ({ ...decisionJson(it.d), grounded: it.synth.grounded ?? null, pruned: it.synth.pruned ?? 0, critic: it.synth.raw ?? null });
  return {
    minGrounded: o.minGrounded,
    imported: o.imported.map(decisionJson),
    ready: o.ready.map(item),
    scrutiny: o.scrutiny.map(item),
    rules: o.rules.map(ruleJson)
  };
}
function whyJson(target, w, staleIds, isPrivate = () => false) {
  const stale = (id) => staleIds.has(id);
  if (w.byId) {
    const r = w.byId.record;
    if (!r) return { target, record: null };
    return { target, kind: r.kind, record: r.record, private: isPrivate(w.byId.id), ...r.kind === "constraint" ? { displayState: displayState(r.record) } : {} };
  }
  return {
    target,
    decisions: w.decisions.map((d) => ({ ...decisionJson(d), stale: stale(d.id), private: isPrivate(d.id) })),
    constraints: w.constraints.map((c) => ({ ...ruleJson(c), stale: stale(c.id), private: isPrivate(c.id) })),
    bugs: w.bugs.map((b) => ({ id: b.id, title: b.title, status: b.status, root_cause: b.root_cause, private: isPrivate(b.id) })),
    symbols: w.symbols.map((s) => ({ name: s.name, fan_in: s.metrics.fan_in, churn_90d: s.metrics.churn_90d }))
  };
}

export {
  isPrivateHere,
  reviewJson,
  whyJson
};
