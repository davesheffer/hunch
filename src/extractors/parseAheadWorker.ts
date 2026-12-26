/** The process parseAhead.ts starts. Reads one task from stdin. */
import { readFileSync } from "node:fs";
import type { ParseAheadTask } from "./parseAhead.js";
import { isParserLoadError } from "./nativeTreeSitter.js";
import { parseSource } from "./parse.js";
import { openParseCacheFile } from "./parseCache.js";
import { repoSourceInventory } from "./repoSource.js";

/** Trees held until the next pause; each one costs about half a MB. */
const PAUSE_EVERY = 25;

const task = JSON.parse(readFileSync(0, "utf8")) as ParseAheadTask;
const cache = openParseCacheFile(task.cache);
if (!cache.file) process.exit(1);
const { entries } = repoSourceInventory(task.root, task.source);
let done = 0;
for (const entry of entries.slice(entries.findIndex((e) => e.path === task.after) + 1)) {
  const { source } = entry.read();
  if (source === null) continue;
  try {
    cache.parsed(entry.path, source, () => parseSource(entry.path, source, { throwOnParseError: true }));
  } catch (error) {
    if (isParserLoadError(error)) process.exit(1); // the scan reports it
  }
  if (++done % PAUSE_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
}
cache.close();
