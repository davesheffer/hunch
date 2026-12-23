/**
 * `auto_commit: "milestones"`: Hunch holds every memory change while work is going on and
 * makes ONE commit when an operation is finished. It waits, with a reason, whenever that
 * commit could get in the way: work not committed yet, anything staged, a merge or rebase in
 * progress, a detached HEAD, the default branch, a deployment branch, CI. It never pushes,
 * and it never touches a file outside .hunch/ (grounding docs included).
 */
import { execFileSync } from "node:child_process";
import { hunchPaths } from "../core/paths.js";
import { readAutoCommitPolicy } from "../core/config.js";
import { summarizeTaskReport } from "../core/taskReport.js";
import { commitAndPushHunch, foreignRepoEnv, gitHeadUnsettled, checkedOutBranch, hunchDirChangedPaths } from "../extractors/git.js";
import type { HunchStore } from "../store/hunchStore.js";
import { publicBranchHold, reconcileHeldCaptures } from "./sync.js";

export interface Milestone { committed: boolean; line: string }

const wait = (why: string): Milestone => ({ committed: false, line: `memory not committed: ${why}` });

/** Tracked changes, with paths from the top of the git repository (`prefix` is where `root`
 *  sits in it); `changes` is null when git can't answer. */
function trackedChanges(root: string): { prefix: string; changes: Array<{ staged: boolean; path: string }> | null } {
  try {
    const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args],
      { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], timeout: 20_000, maxBuffer: 64 * 1024 * 1024 });
    const out = git("status", "--porcelain=v1", "-z", "--untracked-files=no", "--no-renames");
    return { prefix: git("rev-parse", "--show-prefix").trim(), changes: out.split("\0").filter(Boolean).map((row) => ({ staged: row[0] !== " ", path: row.slice(3) })) };
  } catch { return { prefix: "", changes: null }; }
}

/** What the commit holds, by kind: a count, never a title, which may quote a prompt. */
function contents(paths: readonly string[]): string {
  const n = new Map<string, number>();
  for (const p of paths) { const kind = p.includes("/") ? p.split("/")[0]! : "settings"; n.set(kind, (n.get(kind) ?? 0) + 1); }
  return [...n].sort(([a], [b]) => a.localeCompare(b)).map(([kind, count]) => `${count} ${kind}`).join(", ");
}

/** Commit the held memory now, or say why it waits. `label` is the person's own words. */
export function commitMilestone(store: HunchStore, root: string, label?: string): Milestone {
  const dir = hunchPaths(root).hunch;
  const policy = readAutoCommitPolicy(dir);
  if (policy.kind !== "milestones") return wait('.hunch/config.json doesn\'t set "auto_commit": "milestones" (hunch quiet --apply --style milestones sets it)');
  if (!store.autoCommit) return wait("auto-commit is off on this machine");
  if (process.env.HUNCH_SYNC || (process.env.CI && process.env.CI !== "false")) return wait("this is a hook or CI run");
  const changed = hunchDirChangedPaths(dir);
  if (!changed) return wait("git can't answer here");
  if (!changed.all.length) return { committed: false, line: "nothing to commit: no memory changed" };
  const unsettled = gitHeadUnsettled(root);
  if (unsettled) return wait(unsettled === "detached-head" ? "no branch is checked out" : "a merge, rebase or similar is in progress");
  const branch = checkedOutBranch(root);
  if (policy.deny.includes(branch)) return wait(`auto_commit.milestones in .hunch/config.json excludes "${branch}"`);
  if (!policy.allow.includes(branch) && publicBranchHold(dir)) return wait(`"${branch}" is the default or a deployment branch (list it in auto_commit.milestones in .hunch/config.json to allow it)`);
  const { prefix, changes: tracked } = trackedChanges(root);
  if (!tracked) return wait("git can't answer here");
  if (tracked.some((c) => c.staged)) return wait("you have staged files");
  if (tracked.some((c) => !c.path.startsWith(`${prefix}.hunch/`))) return wait("your own work isn't committed yet");
  const what = contents([...changed.all]);
  const title = label?.replace(/\s+/g, " ").trim().slice(0, 72);
  if (!commitAndPushHunch(dir, `hunch: milestone${title ? ` - ${title}` : ""} (${what})`, { push: false })) return wait("git didn't take the commit; the files are still in .hunch/");
  reconcileHeldCaptures(dir);
  return { committed: true, line: `memory committed at this milestone (${what}); not pushed` };
}

/** A finished task is a milestone: one the agent closed with nothing failing, or one the host
 *  closed at the end of a turn after its checks passed. A turn that merely ended isn't one.
 *  Null when the mode is off or there is nothing to say. Never throws. */
export function milestoneAfterTask(store: HunchStore, root: string, taskId: string, by: "agent" | "host"): Milestone | null {
  try {
    if (readAutoCommitPolicy(hunchPaths(root).hunch).kind !== "milestones") return null;
    const { task, check } = summarizeTaskReport(root, taskId);
    if (task.state !== "completed" || (by === "host" ? check?.state !== "passed" : !!check && check.state !== "passed")) return null;
    return commitMilestone(store, root);
  } catch { return null; }
}
