import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  externalImportNodeId,
  withFileImports
} from "./shared-GPIGIWGS.js";
import {
  isInForce
} from "./shared-QBC67WMA.js";

// src/core/conformance.ts
function resolveSymbols(graph, ref) {
  const syms = graph.symbols;
  if (ref.startsWith("sym_")) return syms.filter((s) => s.id === ref);
  if (ref.includes(":")) {
    const split = ref.lastIndexOf(":");
    const file = ref.slice(0, split);
    const name = ref.slice(split + 1);
    return syms.filter((s) => s.name === name && (s.file === file || s.file.endsWith("/" + file)));
  }
  return syms.filter((s) => s.name === ref);
}
function reaches(graph, id, transitive) {
  const reached = /* @__PURE__ */ new Set();
  const seen = /* @__PURE__ */ new Set([id]);
  const queue = [{ id, depth: 0 }];
  const maxDepth = transitive ? 6 : 1;
  const traversable = /* @__PURE__ */ new Set(["calls", "depends_on", "imports", "contains"]);
  const outgoing = /* @__PURE__ */ new Map();
  for (const edge of graph.edges) {
    if (!traversable.has(edge.type)) continue;
    const targets = outgoing.get(edge.from) ?? [];
    targets.push(edge.to);
    outgoing.set(edge.from, targets);
  }
  while (queue.length) {
    const current = queue.shift();
    if (current.depth >= maxDepth) continue;
    for (const next of outgoing.get(current.id) ?? []) {
      reached.add(next);
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push({ id: next, depth: current.depth + 1 });
    }
  }
  return reached;
}
function evalPredicate(graph, d, p) {
  const base = { decision: d.id, title: d.title, assert: p.assert, subject: p.subject, object: p.object };
  const subjects = resolveSymbols(graph, p.subject);
  if (p.assert === "exists") {
    return { ...base, satisfied: subjects.length > 0, detail: subjects.length ? `${p.subject} exists (${subjects.map((subject) => subject.file).join(", ")})` : `${p.subject} no longer exists in the graph` };
  }
  if (!subjects.length) return { ...base, satisfied: false, detail: `subject "${p.subject}" not found in the graph \u2014 intent's subject is gone` };
  const wantReach = p.assert === "calls" || p.assert === "imports";
  const objects = p.object ? resolveSymbols(graph, p.object) : [];
  const externalId = p.object ? externalImportNodeId(p.object) : null;
  const objectIds = objects.length ? objects.map((o) => o.id) : externalId && graph.edges.some((e) => e.to === externalId) ? [externalId] : [];
  if (!objectIds.length) {
    return { ...base, satisfied: !wantReach, detail: `target "${p.object ?? ""}" not found in the graph` };
  }
  if (wantReach && (subjects.length !== 1 || objectIds.length !== 1)) {
    return {
      ...base,
      satisfied: false,
      detail: `ambiguous required binding (${subjects.length} subject, ${objectIds.length} target matches) \u2014 qualify as file:symbol; intent VIOLATED`
    };
  }
  const linked = subjects.some((subject) => {
    const reached = reaches(graph, subject.id, p.transitive);
    return objectIds.some((id) => reached.has(id));
  });
  const satisfied = wantReach ? linked : !linked;
  const via = p.transitive ? " (transitively)" : "";
  const detail = satisfied ? wantReach ? `${p.subject} \u2192${via} ${p.object} \u2713` : `${p.subject} does not reach ${p.object} \u2713` : wantReach ? `${p.subject} no longer reaches${via} ${p.object} \u2014 intent VIOLATED` : `${p.subject} now reaches${via} ${p.object} \u2014 intent VIOLATED`;
  return { ...base, satisfied, detail };
}
function checkConformance(store, opts = {}) {
  const load = (kind) => opts.publicOnly ? store.json.loadAll(kind) : store.recs(kind);
  const given = opts.graph ?? { symbols: load("symbols"), edges: load("edges") };
  const graph = { symbols: given.symbols, edges: withFileImports(given.symbols, given.edges) };
  const out = [];
  for (const d of store.told(opts.decisions ?? load("decisions"))) {
    if (!isInForce(d)) continue;
    for (const p of d.conformance ?? []) out.push({ ...evalPredicate(graph, d, p), ...d.status === "proposed" ? { draft: true } : {} });
  }
  return out;
}

export {
  checkConformance
};
