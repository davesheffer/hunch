import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  hookCacheDir
} from "./shared-O2ZQAVMB.js";
import {
  listWorktrees
} from "./shared-YSRVULDB.js";
import {
  foreignRepoEnv
} from "./shared-HWYFA3VJ.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  samePlace
} from "./shared-RMPEXU5T.js";

// src/extractors/siblingWorktrees.ts
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
var STATUS_TIMEOUT_MS = 1500;
var LEDGER_STATUS_TIMEOUT_MS = 1e4;
var MAX_CHANGED_PATHS = 2e3;
var MAX_SCANNED_WORKTREES = 32;
var SCAN_DEADLINE_MS = 3e3;
var OVERLAP_CACHE_TTL_MS = 1e4;
function gitEnv() {
  return { ...foreignRepoEnv(process.env), GIT_OPTIONAL_LOCKS: "0" };
}
function worktreeLayout(start) {
  let dir = resolve(start);
  for (; ; ) {
    const dotGit = join(dir, ".git");
    let stat;
    try {
      stat = lstatSync(dotGit);
    } catch {
      stat = null;
    }
    if (stat?.isDirectory()) {
      let entries = [];
      try {
        entries = readdirSync(join(dotGit, "worktrees"));
      } catch {
      }
      return { top: dir, siblings: entries.length > 0 };
    }
    if (stat?.isFile()) return { top: dir, siblings: true };
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function parsePorcelainZ(out) {
  const fields = out.split("\0");
  const paths = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (field.length < 4) continue;
    paths.push(field.slice(3));
    if (/^(?:[RC].|.[RC]) /.test(field) && i + 1 < fields.length && fields[i + 1]) paths.push(fields[++i]);
  }
  return paths;
}
var STATUS_ARGS = ["status", "--porcelain", "-z", "--untracked-files=all"];
var STATUS_MAX_BUFFER = 16 * 1024 * 1024;
var UNKNOWN = { changed: null, count: null };
function toScan(out, cap) {
  const all = [...new Set(parsePorcelainZ(out))].sort();
  return { changed: all.slice(0, cap), count: all.length };
}
function changedPaths(path, timeout, cap) {
  if (!existsSync(path)) return UNKNOWN;
  try {
    const out = execFileSync("git", STATUS_ARGS, {
      cwd: path,
      encoding: "utf8",
      env: gitEnv(),
      timeout,
      maxBuffer: STATUS_MAX_BUFFER,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
    return toScan(out, cap);
  } catch {
    return UNKNOWN;
  }
}
function changedPathsAsync(path, timeout, cap) {
  if (!existsSync(path)) return Promise.resolve(UNKNOWN);
  return new Promise((done) => {
    try {
      const child = execFile(
        "git",
        STATUS_ARGS,
        { cwd: path, encoding: "utf8", env: gitEnv(), timeout, maxBuffer: STATUS_MAX_BUFFER, windowsHide: true },
        (error, stdout) => done(error ? UNKNOWN : toScan(stdout, cap))
      );
      child.stdin?.end();
    } catch {
      done(UNKNOWN);
    }
  });
}
async function scanWorktreesAsync(root) {
  const top = worktreeLayout(root)?.top;
  const found = /* @__PURE__ */ new Map();
  if (!top) return found;
  const paths = listWorktrees(top, LEDGER_STATUS_TIMEOUT_MS).filter((w) => !w.prunable).map((w) => w.path);
  const next = async () => {
    for (let path = paths.shift(); path !== void 0; path = paths.shift()) {
      const scan = await changedPathsAsync(path, LEDGER_STATUS_TIMEOUT_MS, MAX_CHANGED_PATHS);
      if (scan.count !== null) found.set(path, scan);
    }
  };
  await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, next));
  return found;
}
function localWorktreeChanges(root, opts = {}) {
  const layout = worktreeLayout(root);
  if (!layout) return null;
  const top = layout.top;
  const topReal = samePlace(top);
  const timeout = opts.statusTimeoutMs ?? STATUS_TIMEOUT_MS;
  const cap = opts.maxPaths ?? MAX_CHANGED_PATHS;
  const deadline = Date.now() + (opts.deadlineMs ?? SCAN_DEADLINE_MS);
  const includeCurrent = opts.includeCurrent ?? true;
  const listed = layout.siblings ? listWorktrees(top, timeout) : [];
  const raw = listed.length ? listed : [{ path: top, head: "", branch: null, locked: false, prunable: false, bare: false }];
  const worktrees = [];
  for (const w of raw.slice(0, opts.maxWorktrees ?? MAX_SCANNED_WORKTREES)) {
    const current = samePlace(w.path) === topReal;
    const known = opts.scans?.get(w.path);
    const scan = known ? known : current && !includeCurrent || w.prunable || Date.now() > deadline ? { changed: null, count: null } : changedPaths(w.path, Math.max(1, Math.min(timeout, deadline - Date.now())), cap);
    worktrees.push({ path: w.path, branch: w.branch, head: w.head, current, ...scan });
  }
  const byBranch = /* @__PURE__ */ new Map();
  for (const w of listed) {
    if (!w.branch || w.prunable) continue;
    byBranch.set(w.branch, [...byBranch.get(w.branch) ?? [], w.path]);
  }
  const sameBranch = [...byBranch].filter(([, paths]) => paths.length > 1).map(([branch, paths]) => ({ branch, paths }));
  return { top, worktrees, sameBranch };
}
function overlapWithCurrent(changes) {
  const mine = changes.worktrees.find((w) => w.current)?.changed ?? null;
  const mineSet = mine ? new Set(mine) : null;
  const out = /* @__PURE__ */ new Map();
  for (const w of changes.worktrees) {
    if (w.current) continue;
    out.set(w.path, mineSet && w.changed ? w.changed.filter((p) => mineSet.has(p)).length : null);
  }
  return out;
}
var SCAN_CONCURRENCY = 8;
async function siblingScanAsync(top) {
  const topReal = samePlace(top);
  const others = listWorktrees(top, STATUS_TIMEOUT_MS).filter((w) => samePlace(w.path) !== topReal).slice(0, MAX_SCANNED_WORKTREES);
  const out = [];
  for (let i = 0; i < others.length; i += SCAN_CONCURRENCY) {
    const batch = others.slice(i, i + SCAN_CONCURRENCY);
    const scans = await Promise.all(batch.map((w) => w.prunable ? Promise.resolve(UNKNOWN) : changedPathsAsync(w.path, STATUS_TIMEOUT_MS, MAX_CHANGED_PATHS)));
    batch.forEach((w, j) => out.push({ path: w.path, branch: w.branch, head: w.head, current: false, ...scans[j] }));
  }
  return out;
}
function cacheFile(topReal) {
  return join(hookCacheDir(), `worktrees-${createHash("sha256").update(topReal).digest("hex").slice(0, 16)}.json`);
}
async function cachedSiblingChanges(root, opts = {}) {
  try {
    const layout = worktreeLayout(root);
    if (!layout) return null;
    if (!layout.siblings) return { top: layout.top, siblings: [] };
    const now = opts.now ?? Date.now();
    const ttl = opts.ttlMs ?? OVERLAP_CACHE_TTL_MS;
    const topReal = samePlace(layout.top);
    const file = cacheFile(topReal);
    try {
      const cached = JSON.parse(readFileSync(file, "utf8"));
      if (cached?.v === 1 && cached.top === topReal && Array.isArray(cached.worktrees) && now - cached.at >= 0 && now - cached.at < ttl) {
        return { top: layout.top, siblings: cached.worktrees };
      }
    } catch {
    }
    const siblings = await siblingScanAsync(layout.top);
    try {
      mkdirSync(hookCacheDir(), { recursive: true, mode: 448 });
      writeFileAtomic(file, JSON.stringify({ v: 1, at: now, top: topReal, worktrees: siblings }));
    } catch {
    }
    return { top: layout.top, siblings };
  } catch {
    return null;
  }
}
var MAX_NAMED = 3;
async function worktreeOverlapWarning(root, targets, opts = {}) {
  if (process.env.HUNCH_WORKTREE_OVERLAP === "0" || !targets.length) return null;
  const sib = await cachedSiblingChanges(root, opts);
  if (!sib || !sib.siblings.length) return null;
  const hits = [];
  let total = 0;
  for (const target of targets) {
    const rel = relative(sib.top, join(root, target)).split(sep).join("/");
    if (!rel || rel.startsWith("..")) continue;
    for (const w of sib.siblings) {
      if (!w.changed?.includes(rel)) continue;
      total++;
      if (hits.length < MAX_NAMED) hits.push(`${target} in ${w.path} (${w.branch ? `branch ${w.branch}` : `detached ${w.head.slice(0, 10)}`})`);
    }
  }
  if (!total) return null;
  const more = total > hits.length ? ` and ${total - hits.length} more` : "";
  return `Hunch \u26A0 worktree overlap: uncommitted changes to ${hits.join("; ")}${more} \u2014 another agent or session may be editing the same file; coordinate before overwriting (advisory, not blocking).`;
}

export {
  scanWorktreesAsync,
  localWorktreeChanges,
  overlapWithCurrent,
  worktreeOverlapWarning
};
