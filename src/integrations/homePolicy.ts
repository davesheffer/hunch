/** Records the memory policy keeps out of this repository, found inside it: into the memory they go. */
import { basename } from "node:path";
import { ENTITY_KINDS } from "../core/types.js";
import { memoryPolicy, memoryPolicyProblem, readConfig } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { gitTrackedPaths } from "../extractors/git.js";
import { sameCanonical } from "../core/stateCanonical.js";
import type { HunchStore } from "../store/hunchStore.js";
import { refreshExportsAfterMove } from "./generatedExports.js";
import { refreshGroundingAfterMove } from "./movedRecords.js";

export interface OverlayMove { moved: string[]; conflicts: number; leftovers: number; skipped: number }

/** Move them. Each step is told through `log`; one that needs a person stays where it is. */
export function moveToOverlay(store: HunchStore, { dryRun = false, log = () => {} }: { dryRun?: boolean; log?: (line: string) => void } = {}): OverlayMove {
  const moved: string[] = [];
  let conflicts = 0, leftovers = 0, skipped = 0;
  for (const kind of ENTITY_KINDS) {
    if (store.memoryPolicy.publicKinds.has(kind)) continue;
    const deleted: string[] = [];
    const seen = new Set<string>();
    // Only records the validating loader returned are moved; anything it skipped
    // stays in place (never silently dropped, con_947c578b2c).
    for (const record of store.json.loadAll(kind)) {
      const id = (record as { id: string }).id;
      // The loader returns every copy it reads; the first one decides the id.
      if (seen.has(id)) continue;
      seen.add(id);
      // The loader keeps a misnamed file whose id no file name can hold; it can be
      // neither written to the overlay nor deleted by id, so a human renames it.
      if (!store.json.isSafeRecordId(kind, id)) {
        log(`conflict: ${kind} ${id} has an unsafe id no file name can hold — kept it; give it a safe id by hand, then re-run`);
        conflicts++;
        continue;
      }
      // delete() drops every index entry with the id, so moving one of two entries
      // would destroy the other (a differing copy, or one the loader skipped).
      if (store.json.isSingleFileKind(kind)) {
        let entries: number | undefined;
        try {
          entries = store.json.rawIdCount(kind, id);
        } catch { /* a corrupt index: reported below as unreadable */ }
        if (entries !== 1) {
          log(`conflict: ${kind} ${id} ${entries === undefined ? "is in a public index that could not be read" : `is held by ${entries} public index entries`} — kept them all; leave one by hand, then re-run`);
          conflicts++;
          continue;
        }
      }
      // An overlay copy that differs is a conflict a human settles: deleting the public
      // copy would lose whichever version is newer.
      const existing = store.getPrivateRec(kind, id);
      // A file the overlay loader skipped (invalid, corrupt, 0-byte tombstone) is not
      // an absence: writing over it would destroy it.
      let unreadable: boolean;
      try {
        unreadable = !existing && store.hasPrivateRecordFile(kind, id);
      } catch {
        unreadable = true;
      }
      const tombstone = unreadable && !existing && store.hasPrivateTombstone(kind, id);
      if (unreadable || (existing && !sameCanonical(existing, record))) {
        log(`conflict: ${kind} ${id} ${tombstone ? "was deleted by a merge (0-byte tombstone in the overlay); remove the tombstone to restore it" : unreadable ? "has an overlay file the loader could not read" : "differs between the public store and the overlay"} — kept both; reconcile by hand, then re-run`);
        conflicts++;
        continue;
      }
      if (dryRun) {
        // Only a misnamed file holds it: the move would delete nothing and leave it public.
        if (!store.json.hasRecordFile(kind, id)) {
          log(`leftover: ${kind} ${id} is held only by a misnamed public file — moving it would leave it public; rename or delete that file by hand, then re-run`);
          leftovers++;
          continue;
        }
        log(`would move ${kind} ${id}`);
        moved.push(id);
        continue;
      }
      // A write or delete that fails (a file another process holds open) must not
      // abort the run: the moves already made and the summary still get reported.
      try {
        if (!existing) store.putPrivate(kind, record, { asIs: true });
        store.json.delete(kind, id);
      } catch (error) {
        log(`conflict: ${kind} ${id} could not be moved: ${(error as Error).message} — kept the public copy; re-run`);
        conflicts++;
        continue;
      }
      deleted.push(id);
    }
    // delete() removes only the canonical `<id>.json`; a misnamed copy the loader
    // still reads (`<id>.orig.json`, a mergetool `<id>_BASE_1.json`) keeps the record
    // public. Never delete it unseen, never report it moved. One read per kind: a
    // read per record would re-scan the directory after every delete.
    const loaded = store.json.loadAll(kind);
    const stillPublic = new Set(loaded.map((r) => (r as { id: string }).id));
    for (const id of deleted) {
      if (stillPublic.has(id)) {
        log(store.json.isSingleFileKind(kind)
          ? `leftover: ${kind} ${id} is in the overlay, but the public index still holds it — check it matches, remove it from the index by hand, then re-run`
          : `leftover: ${kind} ${id} is in the overlay, but a misnamed public file still holds it — check it matches, delete it by hand, then re-run`);
        leftovers++;
        continue;
      }
      log(`moved ${kind} ${id} → overlay`);
      moved.push(id);
    }
    // A public file the loader skipped (a stray copy beside its canonical file, an
    // invalid, corrupt or unreadable record) is never moved, so the kind is not clean.
    let unloaded: number;
    try {
      unloaded = store.json.rawRecordCount(kind) - loaded.length;
    } catch (error) {
      log(`⛔ ${kind}: could not count the public files: ${(error as Error).message}`);
      unloaded = 1;
    }
    if (unloaded > 0) {
      log(`⛔ ${kind}: ${unloaded} public file(s) the loader skipped stay public (see the warnings above) — fix or remove them by hand, then re-run`);
      skipped += unloaded;
    }
  }
  return { moved, conflicts, leftovers, skipped };
}

/** A branch from before the memory left the repository brings its records back with a merge. Takes them
 *  out again, and says so; null when there are none. The caller saves the memory. A branch that says
 *  itself where records go is asked, so a checkout of the old branch keeps its files. */
export function moveCameBack(store: HunchStore, root: string): { did: string | null; needs: string | null } | null {
  const paths = hunchPaths(root);
  if (!store.privateDir || store.workingPrivately || memoryPolicyProblem(paths) || memoryPolicy(readConfig(paths)).home !== "overlay") return null;
  const committed = new Set(gitTrackedPaths(root, [".hunch"]).map((file) => basename(file, ".json")));
  const { moved, conflicts, leftovers, skipped } = moveToOverlay(store), left = conflicts + leftovers + skipped;
  if (!moved.length && !left) return null;
  const docs = moved.length ? [...refreshGroundingAfterMove(root, store, true).changed, ...refreshExportsAfterMove(store, root).changed] : [];
  const few = (ids: readonly string[]): string => ids.slice(0, 5).join(", ") + (ids.length > 5 ? ` and ${ids.length - 5} more` : "");
  // Saved here before the memory moved and never committed: nobody brought it back, and Git knows nothing of it.
  const waited = moved.filter((id) => !committed.has(id)), back = moved.filter((id) => committed.has(id)), n = back.length;
  const took = waited.length ? `Took ${waited.length} record${waited.length === 1 ? "" : "s"} that waited here for a commit into the memory outside this repository: ${few(waited)}` : null;
  if (!n) return { did: took, needs: left ? leftBehind(left) : null };
  return {
    did: n ? `${took ? `${took}. ` : ""}Moved ${n} record${n === 1 ? "" : "s"} that an older branch brought back out of this repository again: ${few(back)}. Commit the deleted files${docs.length ? ` and ${docs.join(", ")}` : ""}; what was pushed stays readable in Git's history` : null,
    needs: left ? leftBehind(left) : null,
  };
}
const leftBehind = (left: number): string => `${left} record${left === 1 ? "" : "s"} an older branch brought back ${left === 1 ? "is" : "are"} still in this repository, because the memory holds another version or the file can't be read. See which: hunch memory-policy migrate`;
