import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  localWorktreeChanges,
  overlapWithCurrent
} from "./shared-Q6Y45XWJ.js";
import {
  flushCapture
} from "./shared-3JUSFTJH.js";
import {
  loadOrCreateMachine
} from "./shared-JQ7LE4GJ.js";
import {
  ignoredPaths,
  snapshotWorkspace
} from "./shared-CNHXLZWO.js";
import {
  foreignRepoEnv,
  gitHeadUnsettled,
  mainWorktreeRoot,
  readConfig,
  workspacesConfig
} from "./shared-IY3PERCQ.js";
import {
  CONTROL_CHARS,
  ago,
  branchRows,
  isSafeBranchName,
  isUnverified,
  latestPerMachine,
  planPrune,
  sameWorkspaceContent,
  withPublishMode,
  worktreeRows
} from "./shared-HMA7YFDM.js";
import {
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/integrations/workspaceLedger.ts
import { execFileSync, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
function localChangeRows(local) {
  if (!local) return [];
  const overlap = overlapWithCurrent(local);
  const mine = new Set(local.worktrees.find((w) => w.current)?.changed ?? []);
  return local.worktrees.map((w) => ({
    path: w.path,
    branch: w.branch,
    current: w.current,
    changed: w.count,
    overlap: w.current ? null : overlap.get(w.path) ?? null,
    overlapping: w.current || !w.changed ? [] : w.changed.filter((p) => mine.has(p)).slice(0, 20)
  }));
}
function workspaceLedgerView(store, root, opts = {}) {
  const machine = loadOrCreateMachine();
  const config = workspacesConfig(readConfig(hunchPaths(root)));
  const live = snapshotWorkspace(root, { machine, publish: "full", fetch: !!opts.fetch, scans: opts.scans });
  const others = store.recs("workspaces").filter((r) => r.machine.id !== machine.id);
  const local = opts.localChanges ? localWorktreeChanges(root, { scans: opts.scans }) : void 0;
  return { machine, live, records: [live, ...others], config, ...local !== void 0 ? { local } : {} };
}
function recordWorkspaceSnapshot(store, root, opts = {}) {
  const config = workspacesConfig(readConfig(hunchPaths(root)));
  if (config.publish === "off") return { status: "off" };
  if (store.workingPrivately) return { status: "private" };
  const machine = loadOrCreateMachine();
  const record = opts.live && !opts.fetch ? withPublishMode(opts.live, config.publish) : snapshotWorkspace(root, { machine, publish: config.publish, fetch: !!opts.fetch });
  if (opts.dryRun) return { status: "dry-run", record };
  const isPrivate = store.hasPrivate;
  if (!isPrivate && !config.publish_public) return { status: "no-home", record };
  if (!isPrivate && (store.memoryPolicyProblem || store.memoryPolicy.home === "overlay" && !store.memoryPolicy.publicKinds.has("workspaces"))) return { status: "no-home", record };
  const previous = store.getRec("workspaces", record.id);
  if (previous && Date.now() - Date.parse(previous.observed_at) < 864e5 && sameWorkspaceContent(previous, record)) {
    return { status: "unchanged", record, previous };
  }
  if (!isPrivate) {
    const unsettled = gitHeadUnsettled(root);
    if (unsettled) return { status: "deferred", record, reason: unsettled };
  }
  try {
    store.putCapture("workspaces", record, isPrivate);
  } catch (error) {
    const reason = error.message;
    if (/already exists in the other memory home/.test(reason)) return { status: "collision", record, reason };
    throw error;
  }
  const flushed = flushCapture(store, hunchPaths(root).hunch, isPrivate, `hunch: workspace snapshot ${machine.label}`, void 0, void 0, "workspaces");
  return { status: "written", record, home: isPrivate ? "private" : "public", flushed };
}
function snapshotHasHome(store, root) {
  const config = workspacesConfig(readConfig(hunchPaths(root)));
  return config.publish !== "off" && !store.workingPrivately && (store.hasPrivate || config.publish_public);
}
function padTable(header, rows) {
  const all = [header, ...rows];
  const widths = header.map((_, i) => Math.max(...all.map((r) => (r[i] ?? "").length)));
  return all.map((r) => r.map((c, i) => i === r.length - 1 ? c ?? "" : (c ?? "").padEnd(widths[i])).join("  ").trimEnd()).join("\n");
}
function renderWorktreeTable(view, rows, now = /* @__PURE__ */ new Date()) {
  const local = view.local && view.local.worktrees.length > 1 ? new Map(localChangeRows(view.local).map((c) => [c.path, c])) : null;
  const changedCell = (r) => {
    const c = r.machine === view.machine.label && r.path ? local?.get(r.path) : void 0;
    if (!c) return "-";
    if (c.changed === null) return "?";
    if (c.current) return `${c.changed} (here)`;
    return c.overlap ? `${c.changed} (${c.overlap} overlap)` : String(c.changed);
  };
  const header = ["MACHINE", "WORKTREE", "BRANCH", "DIRTY", ...local ? ["CHANGED"] : [], "LAST COMMIT", "SEEN"];
  const table = padTable(header, rows.map((r) => [
    r.machine + (r.machine === view.machine.label ? " (this)" : ""),
    r.path ?? "yes",
    r.branch ?? `(detached ${r.head.slice(0, 10)})`,
    r.dirty === null ? "?" : r.dirty ? "yes" : "-",
    ...local ? [changedCell(r)] : [],
    r.last_commit_at ? ago(r.last_commit_at, now) : "-",
    (r.machine === view.machine.label ? "live" : ago(r.seen_at, now)) + (r.unverified ? " (unverified)" : "") + (r.prunable ? " (path missing)" : "") + (r.locked ? " (locked)" : "")
  ]));
  const notes = [];
  for (const c of local?.values() ?? []) {
    if (c.overlap) notes.push(`\u26A0 ${c.path} (${c.branch ?? "detached"}) has uncommitted changes to ${c.overlap} file(s) also changed here: ${c.overlapping.slice(0, 5).join(", ")}${c.overlap > 5 ? ", \u2026" : ""}`);
  }
  for (const s of view.local?.sameBranch ?? []) notes.push(`\u26A0 branch ${s.branch} is checked out in ${s.paths.length} worktrees (${s.paths.join(", ")}): a commit in one moves the other's HEAD`);
  return `${table}

${rows.length} worktree(s) \xB7 this machine is ${view.machine.label} \xB7 ${view.records.length - 1} other machine(s) in memory${notes.length ? `
${notes.join("\n")}` : ""}`;
}
function describeUpstream(r) {
  if (r.upstream === null) return "never pushed";
  if (r.upstream_gone) return "gone";
  return [r.ahead ? `ahead ${r.ahead}` : "", r.behind ? `behind ${r.behind}` : ""].filter(Boolean).join(", ") || "synced";
}
function renderBranchTable(view, rows) {
  const table = padTable(["BRANCH", "MACHINES", "WORKTREE", "UPSTREAM", "MERGED", "ACTION"], rows.map((r) => [
    r.name,
    r.machines.join(","),
    r.worktree_on.length ? r.worktree_on.join(",") + (r.dirty_on.length ? " (dirty)" : "") : "-",
    describeUpstream(r),
    r.merged.status === "merged" ? `yes (${r.merged.method}${r.merged.pr ? `, PR #${r.merged.pr}` : ""})` : r.merged.status === "unmerged" ? "no" : r.merged.status === "no-commits" ? "no commits" : "unknown",
    r.action
  ]));
  const deletable = rows.filter((r) => r.action.startsWith("delete local")).length;
  const warn = view.live.default_branch === null ? "\n  \u26A0 no default branch resolved (origin/HEAD, origin/main|master, main|master) \u2014 merge verdicts are unknown" : "";
  return `${table}

${rows.length} branch(es) \xB7 ${deletable} deletable \xB7 this machine is ${view.machine.label}${warn}`;
}
function workspaceSummaryLine(records, config, now = /* @__PURE__ */ new Date()) {
  const latest = latestPerMachine(records);
  if (!latest.length) return null;
  const opts = { staleAfterDays: config.stale_after_days, now };
  const worktrees = worktreeRows(latest, opts);
  const branches = branchRows(latest, opts);
  const unverified = latest.filter((r) => isUnverified(r, opts)).length;
  const deletable = branches.filter((b) => b.action.startsWith("delete local")).length;
  const dirty = worktrees.filter((w) => w.dirty === true).length;
  return `\u{1F5C2} Workspaces in memory: ${latest.length} machine(s)${unverified ? ` (${unverified} unverified)` : ""} \xB7 ${worktrees.length} worktree(s)${dirty ? ` (${dirty} dirty)` : ""} \xB7 ${branches.length} branch(es), ${deletable} deletable \u2014 \`hunch branches\` for the verdicts`;
}
function prunePlanFor(view, root) {
  const plan = planPrune(view.live, view.records);
  const local = [];
  for (const step of plan.local) {
    const refusal = branchDeleteRefusal(root, step);
    if (refusal) {
      plan.skipped.push({ branch: step.branch, reason: refusal });
      continue;
    }
    if (step.worktree?.path) {
      const ignored = ignoredPaths(step.worktree.path);
      if (ignored === null) {
        plan.skipped.push({ branch: step.branch, reason: "the worktree's ignored files could not be listed" });
        continue;
      }
      if (ignored.total) step.ignored = ignored;
    }
    local.push(step);
  }
  plan.local = local;
  return plan;
}
function gitEnv() {
  return { ...foreignRepoEnv(process.env), GIT_OPTIONAL_LOCKS: "0" };
}
var SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
function branchDeleteRefusal(root, step) {
  const main = mainWorktreeRoot(root);
  const env = gitEnv();
  const read = (args) => {
    try {
      return execFileSync("git", args, { cwd: main, env, encoding: "utf8", timeout: 3e4, stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return null;
    }
  };
  const unchecked = "git branch -d precondition could not be checked; nothing was changed";
  const refs = read(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(upstream)", "refs/heads/"]);
  if (refs === null) return unchecked;
  const entry = refs.split("\n").map((line) => line.split("\0")).find(([ref]) => ref === `refs/heads/${step.branch}`);
  if (!entry) return "branch no longer exists";
  const [, head = "", upstream = ""] = entry;
  if (head !== step.head) return `branch moved since the snapshot (now ${head.slice(0, 12)})`;
  let reference = null;
  let referenceName = "HEAD";
  if (upstream.startsWith("refs/")) {
    const resolved = read(["rev-parse", "--verify", "-q", "--end-of-options", `${upstream}^{commit}`]);
    if (resolved && SHA.test(resolved)) {
      reference = resolved;
      referenceName = upstream.replace(/^refs\/(?:remotes|heads)\//, "");
    }
  }
  if (!reference) {
    const resolved = read(["rev-parse", "--verify", "-q", "--end-of-options", "HEAD^{commit}"]);
    if (!resolved || !SHA.test(resolved)) return "git branch -d would refuse: the main worktree's HEAD does not resolve; delete manually after checking";
    reference = resolved;
  }
  const r = spawnSync("git", ["merge-base", "--is-ancestor", step.head, reference], { cwd: main, env, timeout: 3e4, stdio: "ignore" });
  if (r.error || r.status === null || r.status !== 0 && r.status !== 1) return unchecked;
  if (r.status === 0) return null;
  return step.method === "squash" || step.method === "rebase" ? `${step.method}-merged: git branch -d would refuse (not merged into ${referenceName}); delete manually after checking` : `git branch -d would refuse: not merged into ${referenceName}; update it, or delete manually after checking`;
}
function applyPrune(root, steps) {
  const main = mainWorktreeRoot(root);
  const env = gitEnv();
  const git = (args) => execFileSync("git", args, { cwd: main, env, encoding: "utf8", timeout: 6e4, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const results = [];
  for (const step of steps) {
    if (!isSafeBranchName(step.branch)) {
      results.push({ step, outcome: "failed", detail: "refused: unsafe branch name" });
      continue;
    }
    const refusal = branchDeleteRefusal(root, step);
    if (refusal) {
      results.push({ step, outcome: "skipped", detail: `skipped (worktree and branch kept): ${refusal}` });
      continue;
    }
    try {
      const detail = [];
      if (step.worktree?.path) {
        git(["worktree", "remove", "--", step.worktree.path]);
        detail.push(`removed worktree ${step.worktree.path}`);
      } else if (step.worktree) {
        results.push({ step, outcome: "failed", detail: "refused: the worktree's path is not known on this machine" });
        continue;
      }
      git(["branch", "-d", "--", step.branch]);
      detail.push(`deleted branch ${step.branch} (was ${step.head.slice(0, 12)})`);
      results.push({ step, outcome: "deleted", detail: detail.join("; ") });
    } catch (error) {
      const stderr = error.stderr?.toString().trim().split("\n")[0] ?? error.message;
      results.push({ step, outcome: "failed", detail: `git refused: ${stderr}` });
    }
  }
  return results;
}
function printable(text) {
  return text.replace(new RegExp(CONTROL_CHARS.source, "g"), (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
}
function describeIgnored(ignored) {
  const more = ignored.total - ignored.shown.length;
  return `${ignored.total} ignored path(s) in the worktree: ${ignored.shown.map(printable).join(", ")}${more > 0 ? `, \u2026 and ${more} more` : ""}`;
}
function pruneConfirmQuestion(view, plan) {
  const worktrees = plan.local.filter((s) => s.worktree).length;
  const details = plan.local.filter((s) => s.ignored).map((s) => `  ${s.branch}: removing its worktree also deletes ${describeIgnored(s.ignored)}`);
  return [...details, `Delete ${plan.local.length} branch(es)${worktrees ? ` and remove ${worktrees} worktree(s)` : ""} on ${view.machine.label}?`].join("\n");
}
async function confirmPrune(question) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await new Promise((resolve) => rl.question(`${question} [y/N] `, resolve));
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}
function renderPrunePlan(view, plan) {
  const L = [];
  L.push(`This machine (${view.machine.label}) \u2014 ${plan.local.length} branch(es) provably merged and safe to delete:`);
  if (!plan.local.length) L.push("  (nothing)");
  for (const step of plan.local) {
    L.push(`  ${step.branch}  \u2014 ${step.why}`);
    for (const c of step.commands) L.push(`    ${c}`);
    if (step.ignored) L.push(`    \u26A0 also deletes ${describeIgnored(step.ignored)}`);
  }
  if (plan.skipped.length) {
    L.push("", "Merged but left alone on this machine:");
    for (const s of plan.skipped) L.push(`  ${s.branch}  \u2014 ${s.reason}`);
  }
  for (const [label, steps] of Object.entries(plan.others)) {
    const record = view.records.find((r) => r.machine.label === label);
    const stale = record && isUnverified(record, { staleAfterDays: view.config.stale_after_days }) ? " (unverified \u2014 the record is old)" : "";
    L.push("", `On ${label}${stale} \u2014 run there, from that machine's stored record (never executed from here):`);
    for (const step of steps) for (const c of step.commands) L.push(`  ${c}`);
  }
  return L.join("\n");
}

export {
  localChangeRows,
  workspaceLedgerView,
  recordWorkspaceSnapshot,
  snapshotHasHome,
  renderWorktreeTable,
  renderBranchTable,
  workspaceSummaryLine,
  prunePlanFor,
  applyPrune,
  pruneConfirmQuestion,
  confirmPrune,
  renderPrunePlan
};
