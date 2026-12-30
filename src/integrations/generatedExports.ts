/** The documents `hunch export-hld` and `hunch export-adr` made from the public records. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { approvalState, type ExportState, exportState, exportTitle, HLD_MARKER_PREFIX, listDrafts, renderHld } from "../core/hld.js";
import { writeFileAtomic } from "../core/io.js";
import { readLocks } from "../core/locks.js";
import { foreignRepoEnv } from "../extractors/git.js";
import { committedRecords } from "../store/committedRecords.js";
import type { HunchStore } from "../store/hunchStore.js";
import { type MadrRefreshResult, refreshMadrCorpus } from "./madrManifest.js";

/** The standard design document as the PUBLIC records make it: it is committed, so overlay records and
 *  those of another worktree never reach it. */
export function renderPublicHld(store: HunchStore, root: string): string {
  const records = committedRecords(store, root);
  return renderHld({
    title: exportTitle(root),
    approval: (d) => approvalState(root, d),
    components: records("components"),
    edges: records("edges"),
    decisions: records("decisions"),
    constraints: records("constraints"),
    drafts: listDrafts(root),
  });
}

/** Bring the exported ADRs up to date; null where none were exported. */
export const refreshAdrs = (store: HunchStore, root: string): MadrRefreshResult | null =>
  refreshMadrCorpus(committedRecords(store, root)("decisions"), root, new Date().toISOString());

/** After records left the public store: write those documents again without them. `kept` are the ones
 *  a person edited or locked, which may still tell what moved. */
export function refreshExportsAfterMove(store: HunchStore, root: string): { changed: string[]; kept: string[] } {
  const changed: string[] = [], kept: string[] = [];
  const adr = refreshAdrs(store, root);
  if (adr && (adr.written || adr.removed)) changed.push(`${adr.dir}/`);
  if (adr) kept.push(...adr.skippedEdited.map((name) => `${adr.dir}/${name}`));
  const hld = refreshHlds(store, root);
  return { changed: [...changed, ...hld.changed], kept: [...kept, ...hld.kept] };
}

/** The exported design documents in this repository, each with how it stands to the records. */
export function exportedHlds(store: HunchStore, root: string): { file: string; state: ExportState; fresh: string }[] {
  let files: string[] = [];
  try {
    files = execFileSync("git", ["-C", root, "-c", "grep.fullName=false", "grep", "--no-color", "--untracked", "-lzF", "-e", HLD_MARKER_PREFIX, "--", ":(exclude).hunch"], {
      encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024,
    }).split("\0").filter(Boolean);
  } catch { /* none, or no Git here */ }
  if (!files.length) return [];
  const fresh = renderPublicHld(store, root);
  return files.flatMap((file) => {
    try { return [{ file, fresh, state: exportState(readFileSync(join(root, file), "utf8"), fresh) }]; } catch { return []; }
  });
}

/** Write the outdated ones again; one that a person edited or locked stays. */
export function refreshHlds(store: HunchStore, root: string): { changed: string[]; kept: string[] } {
  const changed: string[] = [], kept: string[] = [], locked = new Set(readLocks(root).locks.map((l) => l.path));
  for (const { file, state, fresh } of exportedHlds(store, root)) {
    if (state === "edited" || (state === "stale" && locked.has(file))) kept.push(file);
    if (state !== "stale" || locked.has(file)) continue;
    writeFileAtomic(join(root, file), fresh);
    changed.push(file);
  }
  return { changed, kept };
}
