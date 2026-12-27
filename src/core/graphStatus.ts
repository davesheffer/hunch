/**
 * Why this checkout has no code graph.
 *
 * A project can be too large to index, or the attempt can fail for another reason. Without a
 * note of it, each commit and check tried the whole work again, and every reader took the
 * empty graph for an answer ("0 dependents"). The note is local to the checkout and gone once
 * an index succeeds.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./io.js";
import { hunchPaths } from "./paths.js";
import { carriedByPlugin, HUNCH_VERSION } from "./version.js";

export interface GraphFailure {
  reason: string;
  at: string;
  version: string;
}

/** Automatic rebuilds wait this long after a failed one. `hunch index` always tries. */
const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

const fileFor = (root: string): string => join(root, ".hunch-cache", "graph-failed.json");

export function graphFailure(root: string): GraphFailure | null {
  try {
    const raw = JSON.parse(readFileSync(fileFor(root), "utf8")) as Partial<GraphFailure>;
    return typeof raw.reason === "string" && typeof raw.at === "string" && typeof raw.version === "string" ? raw as GraphFailure : null;
  } catch { return null; }
}

/** Best effort: a note that cannot be written only costs another attempt. */
export function noteGraphFailure(root: string, reason: string): void {
  // The plugin has no parsers. Its failure says nothing about the project's own Hunch, which builds the graph.
  if (carriedByPlugin()) return;
  try {
    if (!existsSync(join(root, ".hunch"))) return;
    mkdirSync(join(root, ".hunch-cache"), { recursive: true });
    writeFileAtomic(fileFor(root), JSON.stringify({ reason, at: new Date().toISOString(), version: HUNCH_VERSION }) + "\n");
  } catch { /* tried again next time */ }
}

export function clearGraphFailure(root: string): void {
  try { rmSync(fileFor(root), { force: true }); } catch { /* read again next time */ }
}

/** Whether an automatic rebuild should stay out: this version failed less than a day ago. */
export function graphRetryHeld(root: string): boolean {
  if (carriedByPlugin()) return true;
  const failed = graphFailure(root);
  return !!failed && failed.version === HUNCH_VERSION && Date.now() - Date.parse(failed.at) < RETRY_AFTER_MS;
}

/** One sentence for anyone about to answer from the graph, or null when there is one. */
export function graphMissing(root: string): string | null {
  const paths = hunchPaths(root);
  const built = (["symbols", "edges"] as const).every((kind) => existsSync(join(paths.dir(kind), "index.json")));
  const failed = graphFailure(root);
  if (failed) {
    return built
      ? `The code graph is out of date: the last index failed (${failed.reason}). Dependents may be missing. Run \`hunch index\` to try again.`
      : `There is no code graph for this project, so its dependents are unknown, not zero: the index failed (${failed.reason}). Run \`hunch index\` to try again.`;
  }
  return built ? null : "There is no code graph yet, so dependents are unknown, not zero. Run `hunch index` to build it.";
}

/** `text`, led by the reason its graph answers cannot be complete, if there is one. */
export const withGraphNote = (missing: string | null, text: string): string => missing ? `⚠ ${missing}\n\n${text}` : text;
