/**
 * Commits the post-commit hook never got to: the machine went to sleep, the process was killed,
 * an older hook read HEAD after it had moved. The next capture picks them up, without a model.
 *
 * Only commits made in this worktree (its HEAD log says which), still on some branch, and older
 * than a capture that may still be running. `.hunch-cache/captured-commits.json` lists the ones
 * already looked at; a repository without the list starts from now, so an update never opens a
 * backlog.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { branchesContaining, ownCommits, type OwnCommit } from "../extractors/git.js";

const MAX_CATCH_UP = 10;
const SETTLE_MS = 10 * 60_000;
const KEEP = 400;
const file = (root: string): string => join(root, ".hunch-cache", "captured-commits.json");

function read(root: string): string[] | null {
  try {
    const list: unknown = JSON.parse(readFileSync(file(root), "utf8"));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : null;
  } catch { return null; }
}

/** Two captures writing at once can drop an entry; its commit is looked at again and skipped. */
export function markCaptured(root: string, shas: readonly string[]): void {
  try {
    const all = [...new Set([...(read(root) ?? ownCommits(root).map((c) => c.sha)), ...shas])];
    mkdirSync(dirname(file(root)), { recursive: true });
    writeFileAtomic(file(root), JSON.stringify(all.slice(-KEEP)) + "\n");
  } catch { /* only costs a second look */ }
}

/** Missed commits, oldest first. */
export function missedCommits(root: string, now = Date.now()): OwnCommit[] {
  const seen = read(root);
  if (!seen) return [];
  const known = new Set(seen);
  const own = ownCommits(root);
  const replaced = new Set(own.flatMap((c) => c.amended ?? []));
  return own.filter((c) => !known.has(c.sha) && !replaced.has(c.sha) && now - c.at > SETTLE_MS)
    .slice(0, MAX_CATCH_UP).filter((c) => branchesContaining(c.sha, root).length > 0).reverse();
}
