/**
 * How much Hunch shows up in a repository's git history, and the switch that takes it out.
 *
 * Two defaults of older installs interfere with ordinary git work. Captures were committed
 * separately, seconds after the user's own commit, so HEAD could move after a deploy script or
 * review gate had read it. And the derived code graph (.hunch/symbols, .hunch/edges) was
 * committed, so any two branches conflicted on it on GitHub, where the local merge driver does
 * not run (#740). `hunch quiet --apply` (and `hunch init` in a new repository) sets
 * `auto_commit: "next-commit"` and `index: "local"`, which removes both.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { styleSetting, suggestCommitStyle, type CommitStyle } from "./commitStyle.js";
import { indexIsLocal, parseConfigText, readAutoCommitPolicy, writeConfig, type AutoCommitPolicy } from "../core/config.js";
import { graphRetryHeld, noteGraphFailure } from "../core/graphStatus.js";
import { hunchPaths } from "../core/paths.js";
import { gitTrackedPaths, gitUntrackCached, isGitRepo, revExists } from "../extractors/git.js";
import { indexRepo, isExtractorEdge, LanguageUnreadableError } from "../extractors/indexer.js";
import { resolveDefaultBranch } from "../extractors/workspaces.js";
import type { HunchStore } from "../store/hunchStore.js";
import { GIT_ASK_TIMEOUT_MS, graphIgnore, ignoreLocalIndex, LOCAL_INDEX_DIRS } from "./gitignore.js";
import { hasAnyHooks } from "./health.js";
import { hookReport, installPreCommitHook, preCommitFoldMissing, type HookInstall, type HookReportEntry } from "./hooks.js";

export interface GitFootprint {
  autoCommit: AutoCommitPolicy;
  indexLocal: boolean;
  /** Tracked derived-graph files and their size in the working tree. */
  trackedIndex: string[];
  trackedIndexBytes: number;
  /** Non-merge commits reachable from HEAD in the last 30 days, and those Hunch wrote. */
  commits30d: number;
  hunchCommits30d: number;
}

export function gitFootprint(root: string): GitFootprint {
  const paths = hunchPaths(root);
  const log = spawnSync("git", ["log", "--since=30 days ago", "--no-merges", "--format=%s"], { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const subjects = log.status === 0 ? log.stdout.split("\n").filter(Boolean) : [];
  const trackedIndex = gitTrackedPaths(root, LOCAL_INDEX_DIRS);
  return {
    autoCommit: readAutoCommitPolicy(paths.hunch),
    indexLocal: indexIsLocal(paths),
    trackedIndex,
    trackedIndexBytes: trackedIndex.reduce((sum, file) => { const f = join(root, file); return sum + (existsSync(f) ? statSync(f).size : 0); }, 0),
    commits30d: subjects.length,
    hunchCommits30d: subjects.filter((s) => s.startsWith("hunch: ")).length,
  };
}

/** Why the graph cannot be made local: edges a person reviewed exist nowhere but the index,
 *  so ignoring it would lose them on the next clone. Null when it can. */
export function localIndexBlocker(store: HunchStore): string | null {
  const reviewed = store.json.loadAll("edges").filter((e) => !isExtractorEdge(e) && e.type !== "supersedes").length;
  return reviewed ? `${reviewed} reviewed relationship(s) live only in .hunch/edges/index.json, so it stays committed` : null;
}

/** Keep the derived graph out of git: ignore it, untrack it (files stay on disk), record the
 *  choice. Returns the files removed from the git index. */
export function makeIndexLocal(root: string): string[] {
  const paths = hunchPaths(root);
  // The config first: it refuses an unparseable file before anything else is touched.
  writeConfig(paths, { index: "local" });
  ignoreLocalIndex(root);
  const tracked = gitTrackedPaths(root, LOCAL_INDEX_DIRS);
  if (tracked.length) gitUntrackCached(root, LOCAL_INDEX_DIRS);
  return tracked;
}

/** The project's config already says where the graph goes, in any spelling. Throws when unreadable. */
function graphSettingChosen(root: string): boolean {
  const file = hunchPaths(root).config;
  if (!existsSync(file)) return false;
  const parsed = parseConfigText(readFileSync(file, "utf8"));
  return !!parsed && typeof parsed === "object" && "index" in parsed;
}

/** The default branch commits the graph, though this branch doesn't have it. True when git can't say. */
function defaultBranchHasGraph(root: string): boolean {
  const branch = resolveDefaultBranch(root);
  if (!branch) return false;
  const listed = spawnSync("git", ["ls-tree", "-r", "--name-only", branch.head, "--", ...LOCAL_INDEX_DIRS], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  return listed.status !== 0 || listed.stdout.trim() !== "";
}

/** Before the code is read: a graph that isn't in git yet stays out of it. Without this, the first
 *  `hunch index` in a project set up by an older release put megabytes of generated files into a
 *  commit. A graph the project already commits (here or on the default branch), or already ignores,
 *  stays as the team has it. */
export function keepNewGraphLocal(store: HunchStore, root: string): boolean {
  try {
    if (!isGitRepo(root) || indexIsLocal(hunchPaths(root)) || gitTrackedPaths(root, LOCAL_INDEX_DIRS).length) return false;
    if (graphSettingChosen(root) || !["none", "clone"].includes(graphIgnore(root))) return false;
    if (localIndexBlocker(store) || defaultBranchHasGraph(root)) return false;
    ignoreLocalIndex(root); // first: if .gitignore can't be written, the config stays as it was
    makeIndexLocal(root);
    return true;
  } catch { return false; } // an unreadable config is reported by the commands that need it
}

export const GRAPH_KEPT_LOCAL = "The code graph (.hunch/symbols, .hunch/edges) stays out of git; every clone rebuilds it. Commit .gitignore and .hunch/config.json so the whole team has this.";

/** Set `auto_commit: "next-commit"`, but only where the installed pre-commit hook really
 *  carries held records: without the fold line they would never reach a commit. `awaited`: the
 *  person was just given that line to add to their hook manager; until then records wait. */
export function useNextCommit(root: string, awaited = false): boolean {
  if (!awaited && preCommitFoldMissing(root)) return false;
  writeConfig(hunchPaths(root), { auto_commit: "next-commit" });
  return true;
}

export interface QuietResult {
  hook: HookInstall | null;
  /** null: left as the team set it. false: the pre-commit hook could not be installed. */
  nextCommit: boolean | null;
  untracked: string[];
  indexBlocker: string | null;
}

/** Turn both switches on in an existing repository. An explicit team choice for `auto_commit`
 *  is kept unless a style is asked for by name. Stages the untracking; never commits. */
export function applyQuiet(store: HunchStore, root: string, invocation: string, asked?: CommitStyle): QuietResult {
  const policy = readAutoCommitPolicy(hunchPaths(root).hunch);
  if (policy.kind === "invalid") throw new Error(policy.problem);
  let hook: HookInstall | null = null;
  let nextCommit: boolean | null = null;
  // Asked for by name wins; an existing choice is kept; otherwise what the history suggests.
  const advice = suggestCommitStyle(root);
  const style = asked ?? (policy.kind === "default" ? advice.style : policy.kind);
  if (style === "milestones") {
    if (policy.kind !== "milestones") writeConfig(hunchPaths(root), { auto_commit: styleSetting("milestones", advice.exclude) });
  } else if (style === "next-commit") {
    if (preCommitFoldMissing(root)) hook = installPreCommitHook(root, invocation, !!hookReport(root).preCommit.flags?.includes("--strict"));
    nextCommit = useNextCommit(root);
  }
  const indexBlocker = localIndexBlocker(store);
  return { hook, nextCommit, indexBlocker, untracked: indexBlocker ? [] : makeIndexLocal(root) };
}

/** Records wait for the next commit and nothing will carry them there: the pre-commit hook lost
 *  Hunch's lines (a hook manager rewrote it), or never got them. */
export function memoryStranded(root: string): boolean {
  return existsSync(join(root, ".hunch-cache", "held-captures.json"))
    && readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && preCommitFoldMissing(root);
}

/** The file a person has to add Hunch's lines to, where a hook manager (husky, lefthook, …) runs the
 *  hooks of this project and doesn't call Hunch: nothing learns from commits or goes along with
 *  them, though nothing waits yet. Null where Hunch writes its hooks itself, or comes from the plugin. */
export function hooksWaitForLines(root: string): { path: string; hook: string } | null {
  if (!isGitRepo(root) || !hasAnyHooks(root)) return null;
  const { preCommit, postCommit } = hookReport(root), carries = readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit";
  const off = (h: HookReportEntry): boolean => h.manager !== "none" && h.state !== "installed";
  // With memory riding the person's own commits the pre-commit hook is the one that counts; sync catches up on the rest.
  if (carries) return off(preCommit) && (preCommit.state === "unreachable" || preCommitFoldMissing(root)) ? { path: preCommit.path, hook: "pre-commit" } : null;
  return off(postCommit) ? { path: postCommit.path, hook: "post-commit" } : null;
}

/** Rebuild a local graph from HEAD: when it is missing (a fresh clone, a new worktree, or a
 *  merge that removed the once-tracked files), or always with `force` (HEAD moved). A no-op
 *  while the graph is committed, and for a day after an attempt failed: that is minutes of work
 *  in a large project, at every commit. Touches only ignored files; after the
 *  user's own commit (`components`) also the components, where there are none yet: only looking at a project
 *  leaves nothing in it. Returns whether it rebuilt. */
export function refreshLocalIndex(store: HunchStore, root: string, opts: { force?: boolean; components?: boolean } = {}): boolean {
  if (!indexIsLocal(hunchPaths(root)) || !isGitRepo(root) || !revExists("HEAD", root)) return false;
  if (!opts.force && LOCAL_INDEX_DIRS.every((dir) => existsSync(join(root, dir, "index.json")))) return false;
  if (graphRetryHeld(root)) return false;
  store.json.ensureDirs();
  try {
    // A setup that could not read the code yet (the plugin's, or one before the first commit) has no components either.
    indexRepo(store, root, { source: { kind: "commit", ref: "HEAD" }, churn: false, graphOnly: !opts.components || !!store.privateDir || store.allRecs("components").length > 0 });
  } catch (error) {
    // A file that does not parse is fixed by the next commit, so that one is tried again.
    if (!(error instanceof LanguageUnreadableError) && !graphRetryHeld(root)) noteGraphFailure(root, (error as Error).message);
    throw error;
  }
  store.reindexIfMoved();
  return true;
}
