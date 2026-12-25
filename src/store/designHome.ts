/** Where a design and the person's answers are kept (core/hld.ts drafts): with the memory, or in
 *  this person's own home once it is there or while they work privately. A design the team already
 *  has stays where it is, so a private change to it is refused (privateGate.ts). */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { draftPath, listDrafts, readDraft, writeDraft, type HldDraft, type HldHome } from "../core/hld.js";
import type { HunchStore } from "./hunchStore.js";

const ownFile = (store: HunchStore, source: string): string => join(store.personalHunch, draftPath(source).slice(".hunch/".length));

export function designHome(store: HunchStore, root: string, source: string): { dir: HldHome; own: boolean } {
  const shared = store.memoryOverlayDir;
  const own = existsSync(ownFile(store, source)) || (store.workingPrivately && !readDraft(root, source, shared));
  return own ? { dir: store.personalHunch, own } : { dir: shared, own };
}

export const ownDesigns = (store: HunchStore): HldDraft[] => listDrafts(store.personalHunch, store.personalHunch).filter((d) => existsSync(ownFile(store, d.source)));

/** Every design this person can see, each with the folder it is kept in. */
export function allDesigns(store: HunchStore, root: string): Array<{ draft: HldDraft; home: HldHome }> {
  const own = ownDesigns(store), mine = new Set(own.map((d) => d.source));
  return [...own.map((draft) => ({ draft, home: store.personalHunch as HldHome })),
    ...listDrafts(root, store.memoryOverlayDir).filter((d) => !mine.has(d.source)).map((draft) => ({ draft, home: store.memoryOverlayDir }))]
    .sort((a, b) => a.draft.source.localeCompare(b.draft.source));
}

/** Give a private design to everyone. The caller has asked the person. */
export function shareDesign(store: HunchStore, root: string, source: string): void {
  if (store.workingPrivately) throw new Error("you are still working privately; run `hunch work shared` first");
  const shared = store.memoryOverlayDir, draft = readDraft(store.personalHunch, source, store.personalHunch);
  if (!draft) throw new Error(`no private design ${source} on this machine`);
  if (readDraft(root, source, shared)) throw new Error(`${source} is already shared`);
  writeDraft(root, draft, shared);
  rmSync(ownFile(store, source), { force: true });
}
