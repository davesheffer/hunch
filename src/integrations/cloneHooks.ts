/**
 * Git's own hooks for a clone that has none. Git never copies `.git/hooks`, while the assistant
 * hooks are files of the project and arrive with it. Until `hunch init` ran there, a record saved
 * in that clone was never put into a commit, and a cloud session, always a fresh clone, lost it.
 *
 * Done once per clone, by the project's own hooks only: a plugin that serves every project is not a
 * project's choice. Who takes the hooks out afterwards keeps them out. After an update of the
 * project, pulled or made here, or of Node, the hooks that are there follow. Never throws.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { carriedByPlugin, HUNCH_VERSION } from "../core/version.js";
import { writeFileAtomic } from "../core/io.js";
import type { HunchStore } from "../store/hunchStore.js";
import { checkoutCommonDir } from "../extractors/git.js";
import { hookReport, programFiles, installPostCheckoutHook, installPostCommitHook, installPostMergeHook, installPreCommitHook, refreshGitHooks } from "./hooks.js";
import { installMergeDriver } from "./mergeDriver.js";
import { resolveInvocation } from "../cli/invocation.js";
import { hasAnyHooks } from "./health.js";
import { branchHasHunch } from "./setUpHere.js";

export const CLONE_HOOKS_LINE = "Hunch added its Git hooks to this copy of the project, as `hunch init` does: what is saved here now goes along with the commits. Tell the user in one short line.";

const noted = (common: string): string => join(common, "hunch", "git-hooks.json");
interface Noted { version?: unknown; runs?: unknown }
function lookedWith(common: string): Noted | null {
  try { return JSON.parse(readFileSync(noted(common), "utf8")) as Noted; } catch { return null; }
}
function note(common: string, runs: string[] = []): void {
  mkdirSync(join(common, "hunch"), { recursive: true });
  writeFileAtomic(noted(common), `${JSON.stringify({ version: HUNCH_VERSION, runs })}\n`);
}
/** The project's own Hunch looks at the hooks once more, for a setup that could only name a pinned download. */
export function lookAgain(root: string): void {
  try {
    const common = checkoutCommonDir(root);
    // The note stays, so that hooks somebody took out are not put back.
    if (common && lookedWith(common)) writeFileAtomic(noted(common), "{}\n");
  } catch { /* the next version looks */ }
}
/** The Node and the Hunch that the working hooks name by full path: an upgrade can take them away. */
function programsOf(root: string): string[] {
  return [...new Set(Object.values(hookReport(root) as unknown as Record<string, { state: string; invocation?: string }>).filter((h) => h.state === "installed").flatMap((h) => (h.invocation ?? "").split(" · ").flatMap(programFiles)))];
}

/** Whether this version never looked at this clone, or the hooks lost their Node or Hunch: one
 *  small file, for every session start. */
export function cloneHooksPending(root: string): boolean {
  if (process.env.HUNCH_BY_PLUGIN || process.env.CI) return false;
  const common = checkoutCommonDir(root);
  if (!common || !branchHasHunch(root)) return false;
  const last = lookedWith(common);
  return last?.version !== HUNCH_VERSION || (Array.isArray(last.runs) && last.runs.some((f) => !existsSync(String(f))));
}

/** Both steps, where the project has assistant hooks of its own: the line to say, or "". The project's launcher can
 *  run the plugin's copy (hookLauncher.ts): its hooks name the pinned download, until an installed copy looks. */
export function cloneHooksLine(root: string, store: () => Overlay): string {
  if (!cloneHooksPending(root) || !hasAnyHooks(root)) return "";
  const carried = carriedByPlugin();
  // That copy only adds what is missing: hooks that are there may run an installed copy already.
  if (carried && (lookedWith(checkoutCommonDir(root)!) || anyThere(hookReport(root)))) return "";
  const line = addCloneHooks(root, resolveInvocation().shell, store());
  if (carried) lookAgain(root);
  return line;
}

const anyThere = (had: ReturnType<typeof hookReport>): boolean => [had.postCommit, had.preCommit, had.postMerge, had.postCheckout].some((h) => h.state !== "missing");

type Overlay = Pick<HunchStore, "privateDir" | "autoCommit" | "mode">;

/** Adds the hooks. Returns the line for the assistant, or "" when they were there already. */
export function addCloneHooks(root: string, invocation: string, store: Overlay): string {
  try {
    const common = checkoutCommonDir(root);
    if (!common) return "";
    const before = lookedWith(common), had = hookReport(root);
    // Noted before anything is written: a failure is not repeated at every session.
    note(common);
    // Any trace of them means that somebody set this clone up, and chose.
    if (before !== null || anyThere(had)) {
      refreshGitHooks(root, invocation);
      note(common, programsOf(root));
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
    note(common, programsOf(root));
    return done.some((h) => h.action === "created" || h.action === "appended") ? CLONE_HOOKS_LINE : "";
  } catch { return ""; }
}
