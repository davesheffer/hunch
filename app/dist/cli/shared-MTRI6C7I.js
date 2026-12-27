import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  draftPath,
  listDrafts,
  readDraft,
  writeDraft
} from "./shared-LXRGFP7Q.js";

// src/store/designHome.ts
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
var ownFile = (store, source) => join(store.personalHunch, draftPath(source).slice(".hunch/".length));
function designHome(store, root, source) {
  const shared = store.memoryOverlayDir;
  const own = existsSync(ownFile(store, source)) || store.workingPrivately && !readDraft(root, source, shared);
  return own ? { dir: store.personalHunch, own } : { dir: shared, own };
}
var ownDesigns = (store) => listDrafts(store.personalHunch, store.personalHunch).filter((d) => existsSync(ownFile(store, d.source)));
function allDesigns(store, root) {
  const own = ownDesigns(store), mine = new Set(own.map((d) => d.source));
  return [
    ...own.map((draft) => ({ draft, home: store.personalHunch })),
    ...listDrafts(root, store.memoryOverlayDir).filter((d) => !mine.has(d.source)).map((draft) => ({ draft, home: store.memoryOverlayDir }))
  ].sort((a, b) => a.draft.source.localeCompare(b.draft.source));
}
function shareDesign(store, root, source) {
  if (store.workingPrivately) throw new Error("you are still working privately; run `hunch work shared` first");
  const shared = store.memoryOverlayDir, draft = readDraft(store.personalHunch, source, store.personalHunch);
  if (!draft) throw new Error(`no private design ${source} on this machine`);
  if (readDraft(root, source, shared)) throw new Error(`${source} is already shared`);
  writeDraft(root, draft, shared);
  rmSync(ownFile(store, source), { force: true });
}

// src/synthesis/tripwires.ts
import { existsSync as existsSync2, readFileSync } from "node:fs";
function knownRepoDeps(root) {
  const p = `${root}/package.json`;
  if (!existsSync2(p)) return [];
  try {
    const pkg = JSON.parse(readFileSync(p, "utf8"));
    return Object.keys({
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
      ...pkg.optionalDependencies
    });
  } catch {
    return [];
  }
}

export {
  designHome,
  ownDesigns,
  allDesigns,
  shareDesign,
  knownRepoDeps
};
