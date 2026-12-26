/**
 * Git's own hooks for a clone that has none. Git never copies `.git/hooks`, while the assistant
 * hooks are files of the project and arrive with it. Until `hunch init` ran there, a record saved
 * in that clone was never put into a commit, and a cloud session, always a fresh clone, lost it.
 *
 * Done once per clone, by the project's own hooks only: a plugin that serves every project is not a
 * project's choice. Who takes the hooks out afterwards keeps them out. After an update of the
 * project, pulled or made here, the hooks that are there follow to the new version. Never throws.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HUNCH_VERSION } from "../core/version.js";
import { writeFileAtomic } from "../core/io.js";
import type { HunchStore } from "../store/hunchStore.js";
import { checkoutCommonDir } from "../extractors/git.js";
import { hookReport, installPostCheckoutHook, installPostCommitHook, installPostMergeHook, installPreCommitHook, refreshGitHooks } from "./hooks.js";
import { installMergeDriver } from "./mergeDriver.js";
import { branchHasHunch } from "./setUpHere.js";

export const CLONE_HOOKS_LINE = "Hunch added its Git hooks to this copy of the project, as `hunch init` does: what is saved here now goes along with the commits. Tell the user in one short line.";

const noted = (common: string): string => join(common, "hunch", "git-hooks.json");
function lookedWith(common: string): string | null {
  try { return String((JSON.parse(readFileSync(noted(common), "utf8")) as { version?: unknown }).version ?? ""); } catch { return null; }
}

/** Whether this version never looked at this clone: one small file, for every session start. */
export function cloneHooksPending(root: string): boolean {
  if (process.env.HUNCH_BY_PLUGIN || process.env.CI) return false;
  const common = checkoutCommonDir(root);
  return !!common && branchHasHunch(root) && lookedWith(common) !== HUNCH_VERSION;
}

/** Adds the hooks. Returns the line for the assistant, or "" when they were there already. */
export function addCloneHooks(root: string, invocation: string, store: HunchStore): string {
  try {
    const common = checkoutCommonDir(root);
    if (!common) return "";
    const before = lookedWith(common), had = hookReport(root);
    // Noted before anything is written: a failure is not repeated at every session.
    mkdirSync(join(common, "hunch"), { recursive: true });
    writeFileAtomic(noted(common), `${JSON.stringify({ version: HUNCH_VERSION })}\n`);
    // Any trace of them means that somebody set this clone up, and chose.
    if (before !== null || [had.postCommit, had.preCommit, had.postMerge, had.postCheckout].some((h) => h.state !== "missing")) {
      refreshGitHooks(root, invocation);
      return "";
    }
    const overlay = !!store.privateDir;
    const done = [
      installPostCommitHook(root, invocation, { private: overlay, commit: store.autoCommit, localOnly: overlay && store.mode !== "shared" }),
      installPreCommitHook(root, invocation),
      installPostMergeHook(root, invocation),
      installPostCheckoutHook(root, invocation),
    ];
    // Its routing is a committed file; where the project has none, none is added.
    const routing = join(root, ".gitattributes");
    if (existsSync(routing) && readFileSync(routing, "utf8").includes("merge=hunch")) installMergeDriver(root, invocation);
    return done.some((h) => h.action === "created" || h.action === "appended") ? CLONE_HOOKS_LINE : "";
  } catch { return ""; }
}
