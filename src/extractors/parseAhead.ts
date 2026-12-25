/**
 * Parsing the rest of a large project in a process of its own.
 *
 * A native syntax tree is released only when the event loop turns, and a scan is one
 * synchronous call: every tree of the project stayed in memory until its end (10 GB for
 * 17,000 files). The helper pauses between files, so its memory stays flat, and leaves the
 * answers in a parse cache file the scan reads from. Whatever goes wrong here only means the
 * scan parses those files itself.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openParseCacheFile, type ParseCache, type ParseCacheFile } from "./parseCache.js";
import type { RepoScanSource } from "./repoSource.js";

export interface ParseAheadTask {
  root: string;
  source?: RepoScanSource;
  /** The last path the scan parsed itself. */
  after: string;
  cache: ParseCacheFile;
}

/** Files a scan parses itself before handing over the rest, when at least as many remain.
 *  Below that a second process costs more than the memory it saves. */
export const PARSE_AHEAD_FILES = 400;

function workerArgs(): string[] {
  // Via ../extractors/ so the published bundle (dist/cli/index.bundle.js) finds the
  // unbundled dist/extractors/parseAheadWorker.js.
  const source = fileURLToPath(new URL("../extractors/parseAheadWorker.ts", import.meta.url));
  return existsSync(source)
    ? ["--import", import.meta.resolve("tsx"), source]
    : [fileURLToPath(new URL("../extractors/parseAheadWorker.js", import.meta.url))];
}

/** Parse everything after `after`; returns a cache that has the answers. It is `cache` itself
 *  when that one keeps its answers in a file, else a throwaway one removed on close. */
export function parseAhead(cache: ParseCache | null, root: string, source: RepoScanSource | undefined, after: string): ParseCache | null {
  let own: string | null = null;
  try {
    if (!cache?.file) own = mkdtempSync(join(tmpdir(), "hunch-parse-"));
    const file = cache?.file ?? { path: join(own!, "parse.db"), build: "once" };
    const task: ParseAheadTask = { root, after, cache: file, ...(source ? { source } : {}) };
    const run = spawnSync(process.execPath, workerArgs(), { input: JSON.stringify(task), stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    if (!own) return cache;
    if (run.status === 0) {
      const opened = openParseCacheFile(file);
      const dir = own;
      return { ...opened, file: null, close: () => { opened.close(); rmSync(dir, { recursive: true, force: true }); } };
    }
  } catch { /* the scan parses the rest itself */ }
  if (own) rmSync(own, { recursive: true, force: true });
  return cache;
}
