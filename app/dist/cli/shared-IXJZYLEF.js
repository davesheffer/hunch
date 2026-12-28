import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  hookReport,
  installPreCommitHook,
  preCommitFoldMissing,
  styleSetting,
  suggestCommitStyle
} from "./shared-DKJH5257.js";
import {
  LanguageUnreadableError,
  indexRepo,
  isExtractorEdge
} from "./shared-FDEP3WEQ.js";
import {
  hasAnyHooks
} from "./shared-VBI4RFF3.js";
import {
  graphRetryHeld,
  noteGraphFailure
} from "./shared-W2V2XMCD.js";
import {
  GIT_ASK_TIMEOUT_MS,
  LOCAL_INDEX_DIRS,
  graphIgnore,
  ignoreLocalIndex
} from "./shared-Y6B7FAW5.js";
import {
  resolveDefaultBranch
} from "./shared-SBNEF27G.js";
import {
  gitTrackedPaths,
  gitUntrackCached,
  indexIsLocal,
  isGitRepo,
  parseConfigText,
  readAutoCommitPolicy,
  revExists,
  writeConfig
} from "./shared-HWYFA3VJ.js";
import {
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/integrations/gitFootprint.ts
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
function gitFootprint(root) {
  const paths = hunchPaths(root);
  const log = spawnSync("git", ["log", "--since=30 days ago", "--no-merges", "--format=%s"], { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const subjects = log.status === 0 ? log.stdout.split("\n").filter(Boolean) : [];
  const trackedIndex = gitTrackedPaths(root, LOCAL_INDEX_DIRS);
  return {
    autoCommit: readAutoCommitPolicy(paths.hunch),
    indexLocal: indexIsLocal(paths),
    trackedIndex,
    trackedIndexBytes: trackedIndex.reduce((sum, file) => {
      const f = join(root, file);
      return sum + (existsSync(f) ? statSync(f).size : 0);
    }, 0),
    commits30d: subjects.length,
    hunchCommits30d: subjects.filter((s) => s.startsWith("hunch: ")).length
  };
}
function localIndexBlocker(store) {
  const reviewed = store.json.loadAll("edges").filter((e) => !isExtractorEdge(e) && e.type !== "supersedes").length;
  return reviewed ? `${reviewed} reviewed relationship(s) live only in .hunch/edges/index.json, so it stays committed` : null;
}
function makeIndexLocal(root) {
  const paths = hunchPaths(root);
  writeConfig(paths, { index: "local" });
  ignoreLocalIndex(root);
  const tracked = gitTrackedPaths(root, LOCAL_INDEX_DIRS);
  if (tracked.length) gitUntrackCached(root, LOCAL_INDEX_DIRS);
  return tracked;
}
function graphSettingChosen(root) {
  const file = hunchPaths(root).config;
  if (!existsSync(file)) return false;
  const parsed = parseConfigText(readFileSync(file, "utf8"));
  return !!parsed && typeof parsed === "object" && "index" in parsed;
}
function defaultBranchHasGraph(root) {
  const branch = resolveDefaultBranch(root);
  if (!branch) return false;
  const listed = spawnSync("git", ["ls-tree", "-r", "--name-only", branch.head, "--", ...LOCAL_INDEX_DIRS], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  return listed.status !== 0 || listed.stdout.trim() !== "";
}
function keepNewGraphLocal(store, root) {
  try {
    if (!isGitRepo(root) || indexIsLocal(hunchPaths(root)) || gitTrackedPaths(root, LOCAL_INDEX_DIRS).length) return false;
    if (graphSettingChosen(root) || !["none", "clone"].includes(graphIgnore(root))) return false;
    if (localIndexBlocker(store) || defaultBranchHasGraph(root)) return false;
    ignoreLocalIndex(root);
    makeIndexLocal(root);
    return true;
  } catch {
    return false;
  }
}
var GRAPH_KEPT_LOCAL = "The code graph (.hunch/symbols, .hunch/edges) stays out of git; every clone rebuilds it. Commit .gitignore and .hunch/config.json so the whole team has this.";
function useNextCommit(root, awaited = false) {
  if (!awaited && preCommitFoldMissing(root)) return false;
  writeConfig(hunchPaths(root), { auto_commit: "next-commit" });
  return true;
}
function applyQuiet(store, root, invocation, asked) {
  const policy = readAutoCommitPolicy(hunchPaths(root).hunch);
  if (policy.kind === "invalid") throw new Error(policy.problem);
  let hook = null;
  let nextCommit = null;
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
function memoryStranded(root) {
  return existsSync(join(root, ".hunch-cache", "held-captures.json")) && readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && preCommitFoldMissing(root);
}
function hooksWaitForLines(root) {
  if (!isGitRepo(root) || !hasAnyHooks(root)) return null;
  const { preCommit, postCommit } = hookReport(root), carries = readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit";
  const off = (h) => h.manager !== "none" && h.state !== "installed";
  if (carries) return off(preCommit) && (preCommit.state === "unreachable" || preCommitFoldMissing(root)) ? { path: preCommit.path, hook: "pre-commit" } : null;
  return off(postCommit) ? { path: postCommit.path, hook: "post-commit" } : null;
}
function refreshLocalIndex(store, root, opts = {}) {
  if (!indexIsLocal(hunchPaths(root)) || !isGitRepo(root) || !revExists("HEAD", root)) return false;
  if (!opts.force && LOCAL_INDEX_DIRS.every((dir) => existsSync(join(root, dir, "index.json")))) return false;
  if (graphRetryHeld(root)) return false;
  store.json.ensureDirs();
  try {
    indexRepo(store, root, { source: { kind: "commit", ref: "HEAD" }, churn: false, graphOnly: !opts.components || !!store.privateDir || store.allRecs("components").length > 0 });
  } catch (error) {
    if (!(error instanceof LanguageUnreadableError) && !graphRetryHeld(root)) noteGraphFailure(root, error.message);
    throw error;
  }
  store.reindexIfMoved();
  return true;
}

export {
  gitFootprint,
  localIndexBlocker,
  makeIndexLocal,
  keepNewGraphLocal,
  GRAPH_KEPT_LOCAL,
  useNextCommit,
  applyQuiet,
  memoryStranded,
  hooksWaitForLines,
  refreshLocalIndex
};
