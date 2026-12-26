/** The documents `hunch export-hld` and `hunch export-adr` made from the public records. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { approvalState, exportState, exportTitle, HLD_MARKER_PREFIX, listDrafts, renderHld } from "../core/hld.js";
import { writeFileAtomic } from "../core/io.js";
import { readLocks } from "../core/locks.js";
import { foreignRepoEnv } from "../extractors/git.js";
import type { HunchStore } from "../store/hunchStore.js";
import { refreshMadrCorpus } from "./madrManifest.js";

/** The standard design document as the PUBLIC records make it: it is committed, so overlay records never reach it. */
export const renderPublicHld = (store: HunchStore, root: string): string => renderHld({
  title: exportTitle(root),
  approval: (d) => approvalState(root, d),
  components: store.json.loadAll("components"),
  edges: store.json.loadAll("edges"),
  decisions: store.json.loadAll("decisions"),
  constraints: store.json.loadAll("constraints"),
  drafts: listDrafts(root),
});

/** After records left the public store: write those documents again without them. `kept` are the ones
 *  a person edited or locked, which may still tell what moved. */
export function refreshExportsAfterMove(store: HunchStore, root: string): { changed: string[]; kept: string[] } {
  const changed: string[] = [], kept: string[] = [];
  const adr = refreshMadrCorpus(store.json.loadAll("decisions"), root, new Date().toISOString());
  if (adr && (adr.written || adr.removed)) changed.push(`${adr.dir}/`);
  if (adr) kept.push(...adr.skippedEdited.map((name) => `${adr.dir}/${name}`));
  let files: string[] = [];
  try {
    files = execFileSync("git", ["-C", root, "-c", "grep.fullName=false", "grep", "--no-color", "--untracked", "-lzF", "-e", HLD_MARKER_PREFIX, "--", ":(exclude).hunch"], {
      encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024,
    }).split("\0").filter(Boolean);
  } catch { /* none, or no Git here */ }
  if (!files.length) return { changed, kept };
  const fresh = renderPublicHld(store, root), locked = new Set(readLocks(root).locks.map((l) => l.path));
  for (const file of files) {
    const state = exportState(readFileSync(join(root, file), "utf8"), fresh);
    if (state === "edited" || (state === "stale" && locked.has(file))) kept.push(file);
    if (state !== "stale" || locked.has(file)) continue;
    writeFileAtomic(join(root, file), fresh);
    changed.push(file);
  }
  return { changed, kept };
}
