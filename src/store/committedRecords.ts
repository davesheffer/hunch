import { readAutoCommitPolicy } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import type { EntityFor, EntityKind } from "../core/types.js";
import type { HunchStore } from "./hunchStore.js";

/** The records a committed file may tell (instruction files, design documents, ADRs, the public wiki):
 *  those with a file in this checkout, and with next-commit also those the next commit of this branch
 *  brings the file of. What another worktree recorded and never committed is neither (#783). */
export function committedRecords(store: HunchStore, root: string | undefined): <K extends EntityKind>(kind: K) => EntityFor[K][] {
  const waiting = !!root && readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit";
  return (kind) => store.json.loadFiles(kind, waiting);
}
