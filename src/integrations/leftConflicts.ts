import { readFileSync } from "node:fs";
import { basename, sep } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import type { HunchStore } from "../store/hunchStore.js";
import { conflictSides, mergeHunchJson } from "../store/merge.js";
import type { MemoryHome } from "./sync.js";

/** Somebody without Hunch merged two edits of one record and committed the file with Git's markers in
 *  it. Both versions are still there: they are merged as Hunch's own merge driver would have done, and
 *  words that differ are kept for a person to settle. Returns the records that are whole again. */
export function mendLeftConflicts(store: HunchStore): { mended: string[]; homes: Set<MemoryHome> } {
  const mended: string[] = [], homes = new Set<MemoryHome>();
  if (store.workingPrivately) return { mended, homes }; // these are everyone's records
  for (const { file, loads } of store.damagedFiles()) {
    const sides = conflictSides(readFileSync(file, "utf8"));
    const merged = sides && mergeHunchJson(...sides);
    if (!merged || merged.conflict || !loads(merged.text)) continue;
    writeFileAtomic(file, merged.text);
    mended.push(basename(file, ".json"));
    homes.add(store.privateDir && file.startsWith(store.privateDir + sep) ? "private" : "public");
  }
  return { mended, homes };
}
