import { edgeId } from "./ids.js";
import type { Edge } from "./types.js";

/** The graph edge a supersession implies. Built in one place because it has two writers: the
 *  store when a decision is superseded, and the indexer when a local graph is rebuilt. */
export function supersedesEdge(byId: string, oldId: string): Edge {
  return {
    schema: "hunch.edge/1",
    id: edgeId(byId, oldId, "supersedes"),
    from: byId,
    to: oldId,
    type: "supersedes",
    reason: `${byId} supersedes ${oldId}`,
    strength: 1,
    provenance: { source: "derived", confidence: 1, evidence: [byId, oldId] },
    environment: null,
    metadata: {},
  };
}
