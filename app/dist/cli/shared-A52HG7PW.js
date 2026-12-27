import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  hasAnyHooks
} from "./shared-NGL7W2XQ.js";
import {
  hookReport,
  installPreCommitHook,
  preCommitFoldMissing,
  styleSetting,
  suggestCommitStyle
} from "./shared-HQ6PNNIS.js";
import {
  LanguageUnreadableError,
  indexRepo,
  isExtractorEdge
} from "./shared-TNMPZEHE.js";
import {
  graphRetryHeld,
  noteGraphFailure
} from "./shared-MNOYAKP7.js";
import {
  LOCAL_INDEX_DIRS,
  ignoreLocalIndex
} from "./shared-Z326DIVC.js";
import {
  gitTrackedPaths,
  gitUntrackCached,
  indexIsLocal,
  isGitRepo,
  readAutoCommitPolicy,
  revExists,
  writeConfig
} from "./shared-NIY4H23U.js";
import {
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/integrations/gitFootprint.ts
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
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
  useNextCommit,
  applyQuiet,
  memoryStranded,
  hooksWaitForLines,
  refreshLocalIndex
};
