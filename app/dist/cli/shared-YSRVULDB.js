import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  boundedSpawnSync,
  branchesContaining,
  commitPatchIds,
  commitRepairStatus,
  foreignRepoEnv,
  gitCommonDir,
  initiatorChildEnv,
  isCompleteRepo,
  mainWorktreeRoot,
  ownCommits,
  stableRepositoryName
} from "./shared-HWYFA3VJ.js";
import {
  MAYBE_REVERTED,
  REVERTED,
  WORK_REVERTED
} from "./shared-PK2O4M3T.js";
import {
  CONTROL_CHARS,
  MAX_BRANCHES,
  MAX_WORKTREES,
  WORKSPACE_SCHEMA_VERSION,
  WorkspaceSchema,
  extracted,
  isSafeBranchName,
  withoutCaptureLog,
  workspaceId,
  worktreeId,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  decisionId
} from "./shared-XYNG3PFX.js";
import {
  elsewhere
} from "./shared-QBC67WMA.js";
import {
  leavesOut,
  pathMatchesGlob,
  samePlace
} from "./shared-RMPEXU5T.js";

// src/store/keptRecords.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { mkdirSync as mkdirSync4, readFileSync as readFileSync5, readdirSync, realpathSync as realpathSync2, rmSync as rmSync2, statSync as statSync4 } from "node:fs";
import { dirname as dirname5, join as join7, relative, resolve as resolve4 } from "node:path";

// src/extractors/headfile.ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
var SHA = /^[0-9a-f]{40,64}$/;
function ask(root, ...args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5e3 }).trim();
  } catch {
    return "";
  }
}
function gitDirs(root) {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const dot = join(dir, ".git");
    let own = "";
    try {
      own = resolve(dir, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dot, "utf8"))[1]);
    } catch (e) {
      if (e.code === "EISDIR") own = dot;
    }
    if (own) {
      let common = own;
      try {
        common = resolve(own, readFileSync(join(own, "commondir"), "utf8").trim());
      } catch {
      }
      return { own, common };
    }
    if (dirname(dir) === dir) return null;
  }
}
function refSha(common, ref) {
  try {
    const sha2 = readFileSync(join(common, ref), "utf8").trim();
    if (SHA.test(sha2)) return sha2;
  } catch {
  }
  try {
    return new RegExp(`^([0-9a-f]{40,64}) ${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").exec(readFileSync(join(common, "packed-refs"), "utf8"))?.[1] ?? "";
  } catch {
    return "";
  }
}
function headOf(root) {
  const dirs = gitDirs(root);
  if (!dirs) return { branch: "", sha: "" };
  let raw = "";
  try {
    raw = readFileSync(join(dirs.own, "HEAD"), "utf8").trim();
  } catch {
  }
  if (SHA.test(raw)) return { branch: "", sha: raw };
  const ref = raw.startsWith("ref: refs/heads/") ? raw.slice(5) : "";
  if (!ref || ref === "refs/heads/.invalid") return { branch: ask(root, "symbolic-ref", "-q", "--short", "HEAD"), sha: ask(root, "rev-parse", "-q", "--verify", "HEAD") };
  return { branch: ref.slice("refs/heads/".length), sha: refSha(dirs.common, ref) };
}
function branchTip(root, branch) {
  const dirs = branch ? gitDirs(root) : null;
  return dirs ? refSha(dirs.common, `refs/heads/${branch}`) : "";
}

// src/extractors/keptHere.ts
import { existsSync as existsSync2 } from "node:fs";
import { join as join5 } from "node:path";

// src/extractors/landing.ts
import { execFileSync as execFileSync3 } from "node:child_process";
import { mkdirSync as mkdirSync2, readFileSync as readFileSync3 } from "node:fs";
import { dirname as dirname3, join as join4, resolve as resolve2 } from "node:path";

// src/core/commitrepair.ts
import { createHash } from "node:crypto";

// src/core/refrepair.ts
function replaceExact(refs, target, replacement) {
  let changed = 0;
  const replaced = refs.map((value) => {
    if (value !== target) return value;
    changed++;
    return replacement;
  });
  return { values: [...new Set(replaced)], changed };
}
function repairDecisionReference(decision, from, to) {
  const files = replaceExact(decision.related_files, from, to);
  const evidence = replaceExact(decision.provenance.evidence, from, to);
  if (!files.changed && !evidence.changed) return null;
  return {
    decision: {
      ...decision,
      related_files: files.values,
      provenance: { ...decision.provenance, evidence: evidence.values }
    },
    relatedFiles: files.changed,
    evidence: evidence.changed
  };
}

// src/core/commitrepair.ts
function commitRepairReviewHash(queued, withheld = /* @__PURE__ */ new Set()) {
  const snapshot = queued.map((r) => ({ id: r.id, from: r.from, to: r.to, withheld: withheld.has(r) }));
  return `sha256:${createHash("sha256").update(JSON.stringify(snapshot)).digest("hex")}`;
}
var PATCH_ID_PREFIX = "patch-id:";
function recordedPatchId(d) {
  if (!d.commit || !d.provenance.evidence.includes(`commit:${d.commit}`)) return null;
  const hit = d.provenance.evidence.find((e) => e.startsWith(PATCH_ID_PREFIX));
  const id = hit?.slice(PATCH_ID_PREFIX.length) ?? "";
  return /^[0-9a-f]{40,64}$/.test(id) ? id : null;
}
function isExactScope(entry) {
  return entry.length > 0 && !/[*?[\]{}]/.test(entry);
}
function orphanedCommitDecisions(decisions, status) {
  return decisions.filter((d) => {
    if (d.status === "superseded" || d.status === "rejected" || !d.commit) return false;
    const s = status(d.commit);
    return s === "orphaned" || s === "missing" && recordedPatchId(d) !== null;
  });
}
function planCommitRepair(orphaned, candidates, patchIdOf = () => null, isMissing = () => false, carrying = () => null) {
  const rewrites = [];
  const unsure = [];
  for (const d of orphaned) {
    const patchId = patchIdOf(d.commit) ?? recordedPatchId(d);
    if (patchId) {
      const same = candidates.filter((c) => patchIdOf(c.sha) === patchId);
      if (same.length === 1) {
        rewrites.push({ id: d.id, from: d.commit, to: same[0].sha });
        continue;
      }
      if (same.length > 1) continue;
    }
    if (isMissing(d)) continue;
    const scope = (d.related_files ?? []).filter(isExactScope);
    if (scope.length === 0) continue;
    if (!candidates.some((c) => scope.every((f) => c.files.includes(f)))) continue;
    const fits = carrying(d.commit);
    if (!fits) {
      unsure.push({ id: d.id, from: d.commit, fits: null });
      continue;
    }
    if (fits.length === 1) rewrites.push({ id: d.id, from: d.commit, to: fits[0] });
    else unsure.push({ id: d.id, from: d.commit, fits: [...fits] });
  }
  return { rewrites, records: [...new Set(rewrites.map((r) => r.id))], unsure };
}
function liveRewrites(queued, decisions) {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  return queued.filter((r) => {
    const d = byId.get(r.id);
    return !!d && d.commit === r.from && d.status !== "superseded" && d.status !== "rejected";
  });
}
function deadRewrites(queued, decisions) {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  return queued.filter((r) => {
    const d = byId.get(r.id);
    if (!d) return false;
    return d.commit !== r.from || d.status === "superseded" || d.status === "rejected";
  });
}
function resolvedRewriteIds(toApply, decisions) {
  const visible = new Set(decisions.map((d) => d.id));
  return new Set(toApply.filter((r) => visible.has(r.id)).map((r) => r.id));
}
var tripleKey = (r) => JSON.stringify([r.id, r.from, r.to]);
function withoutDropped(rewrites, dropped) {
  if (dropped.length === 0) return [...rewrites];
  const keys = new Set(dropped.map(tripleKey));
  return rewrites.filter((r) => !keys.has(tripleKey(r)));
}
function addDropped(newly, existing) {
  const keys = new Set(existing.map(tripleKey));
  const out = [...existing];
  for (const n of newly) {
    const k = tripleKey(n);
    if (keys.has(k)) continue;
    keys.add(k);
    out.push(n);
  }
  return out;
}
function mergeRewrites(fresh, queued) {
  const overridden = /* @__PURE__ */ new Set();
  for (const f of fresh) {
    const hit = firstFor(queued, f.id);
    if (hit) overridden.add(hit);
  }
  return [...fresh, ...queued.filter((q) => !overridden.has(q))];
}
function withheldForUnresolvableTo(toApply, existing) {
  if (existing === null) return { applicable: [...toApply], withheld: [] };
  const applicable = [];
  const withheld = [];
  for (const r of toApply) (existing.has(r.to) ? applicable : withheld).push(r);
  return { applicable, withheld };
}
function firstFor(entries, id) {
  return entries.find((e) => e.id === id);
}
function pickRewrite(plan, id) {
  return firstFor(plan.rewrites, id);
}
function repairDecisionCommit(d, plan, toPatchId = null) {
  const entry = pickRewrite(plan, d.id);
  if (!entry || d.commit !== entry.from) return d;
  const evidence = replaceExact(d.provenance.evidence, `commit:${entry.from}`, `commit:${entry.to}`).values.filter((e) => !e.startsWith(PATCH_ID_PREFIX));
  if (evidence.some((e) => e.startsWith("unmerged:")) && !evidence.some((e) => e.startsWith("work:"))) evidence.push(`work:${entry.from}`);
  if (toPatchId && evidence.includes(`commit:${entry.to}`)) evidence.push(`${PATCH_ID_PREFIX}${toPatchId}`);
  return {
    ...d,
    commit: entry.to,
    provenance: { ...d.provenance, evidence }
  };
}

// src/extractors/rewrites.ts
import { mkdirSync, readFileSync as readFileSync2, statSync } from "node:fs";
import { dirname as dirname2, join as join2 } from "node:path";
var KEEP = 5e3;
var MAX = 500;
var file = (root) => {
  const dirs = gitDirs(root);
  return dirs ? join2(dirs.common, "hunch", "rewrites.json") : "";
};
var byStart = (to) => {
  const out = /* @__PURE__ */ new Map();
  for (const k of Object.keys(to)) out.set(k.slice(0, 7), [...out.get(k.slice(0, 7)) ?? [], k]);
  return out;
};
var memo = null;
function read(root) {
  const empty = { done: [], to: {}, short: /* @__PURE__ */ new Map() };
  const f = file(root);
  const stat = f ? statSync(f, { throwIfNoEntry: false }) : void 0;
  if (!stat) return empty;
  const mark = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
  if (memo?.file === f && memo.mark === mark) return memo.data;
  let data = empty;
  try {
    const raw = JSON.parse(readFileSync2(f, "utf8"));
    if (Array.isArray(raw.done) && raw.to && typeof raw.to === "object") data = { done: raw.done, to: raw.to, short: byStart(raw.to) };
  } catch {
  }
  memo = { file: f, mark, data };
  return data;
}
var currentSha = (root, sha2) => currentShas(root)(sha2);
function currentShas(root) {
  const list = read(root);
  return (sha2) => follow(list, sha2);
}
function follow({ to, short }, sha2) {
  if (!short.size) return sha2;
  let at = sha2.toLowerCase();
  if (at.length < 7) return sha2;
  for (let i = 0; i < 50; i++) {
    const next = to[at] ?? (at.length < 40 ? to[short.get(at.slice(0, 7))?.find((k) => k.startsWith(at)) ?? ""] : void 0);
    if (!next) break;
    at = next;
  }
  return at.startsWith(sha2.toLowerCase()) ? sha2 : at.slice(0, sha2.length);
}
function rewrittenFrom(root, sha2) {
  const list = read(root);
  return Object.keys(list.to).filter((old) => old !== sha2 && follow(list, old) === sha2);
}
var reflog = (root, ref, max) => git(["log", "-g", `-n${max}`, "--format=%H%x1f%gs", ref, "--"], root).split("\n").filter(Boolean).map((r) => {
  const [sha2 = "", what = ""] = r.split("");
  return { sha: sha2, what };
});
function describe(root, range) {
  return git(["log", "--reverse", "--topo-order", `-n${MAX}`, "--no-merges", "--no-renames", "--name-only", "--format=%x1e%H%x1f%at %ae%x1f%s%x1f", ...range, "--"], root).split("").filter((r) => r.trim()).map((r) => {
    const [sha2 = "", when = "", subject = "", names = ""] = r.split("");
    return { sha: sha2.trim(), when, subject, files: names.split("\n").filter((f) => f && !/(?:^|\/)\.hunch\//.test(f)) };
  });
}
function learnRewrites(root) {
  const f = file(root);
  if (!f) return;
  const known = read(root);
  const finished = reflog(root, "HEAD", 200).filter((r) => /\(finish\):/.test(r.what) && !known.done.includes(r.sha)).slice(0, 5).reverse();
  if (!finished.length) return;
  const to = { ...known.to }, done = [...known.done];
  for (const { sha: tip, what } of finished) {
    done.push(tip);
    const branch = /returning to (refs\/heads\/\S+)/.exec(what)?.[1];
    if (!branch) continue;
    const own = reflog(root, branch, 200);
    const before = own[own.findIndex((r) => r.sha === tip && /\(finish\):/.test(r.what)) + 1]?.sha;
    if (!before || before === tip) continue;
    const old = describe(root, [before, `^${tip}`]), now = describe(root, [tip, `^${before}`]);
    if (!old.length || !now.length) continue;
    const patches = commitPatchIds([...old, ...now].map((c) => c.sha), root);
    const taken = /* @__PURE__ */ new Set();
    const found = /* @__PURE__ */ new Map();
    for (const same of [
      (a, b) => !!patches.get(a.sha) && patches.get(a.sha) === patches.get(b.sha),
      (a, b) => a.when === b.when && a.subject === b.subject,
      (a, b) => a.when === b.when
    ]) for (const o of old) {
      if (found.has(o.sha)) continue;
      const n = now.find((c) => !taken.has(c.sha) && same(o, c));
      if (n) {
        found.set(o.sha, n);
        taken.add(n.sha);
      }
    }
    let last2;
    for (const o of old) {
      const holds = (c) => !!c && o.files.length > 0 && o.files.every((x) => c.files.includes(x));
      if (!found.has(o.sha)) {
        const n = [last2, ...now].find(holds);
        if (n) found.set(o.sha, n);
      }
      last2 = found.get(o.sha) ?? last2;
    }
    for (const [o, n] of found) if (o !== n.sha) to[o] = n.sha;
  }
  try {
    mkdirSync(dirname2(f), { recursive: true });
    withoutCaptureLog(() => writeFileAtomic(f, `${JSON.stringify({ done: done.slice(-200), to: Object.fromEntries(Object.entries(to).slice(-KEEP)) })}
`));
  } catch {
  }
}
function recommitted(root, sha2) {
  if (!reflog(root, "HEAD", 200).some((r) => r.what.startsWith("reset:"))) return [];
  const own = ownCommits(root);
  const i = own.findIndex((c) => c.sha === sha2);
  if (i < 0) return [];
  const older = [...new Set(own.slice(i + 1).filter((c) => c.branch === own[i].branch).map((c) => c.sha))].filter((c) => c !== sha2 && currentSha(root, c) === c).slice(0, 50);
  if (!older.length) return [];
  const refs = git(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"], root).split("\n").filter(Boolean);
  const gone = [...outside(older, [...refs, sha2], root).outside];
  return gone.slice(0, 20).filter((old) => {
    const base = git(["merge-base", old, sha2], root).trim();
    const files = describe(root, ["-1", old])[0]?.files ?? [];
    if (!base || !files.length) return false;
    const since = describe(root, [sha2, `^${base}`]);
    const covers = (commits) => files.every((f) => commits.some((c) => c.files.includes(f)));
    return covers(since) && !covers(since.filter((c) => c.sha !== sha2));
  });
}
function madeTogether(root, sha2) {
  const rows = reflog(root, "HEAD", 200);
  const kind = (r) => /^(?:commit \()?(cherry-pick|revert)\)?:/.exec(r?.what ?? "")?.[1] ?? "";
  const from = rows.findIndex((r) => r.sha === sha2);
  if (from < 0 || !kind(rows[from])) return [];
  const end = rows.findIndex((r, i) => i > from && kind(r) !== kind(rows[from]));
  return rows.slice(from + 1, end < 0 ? void 0 : end).map((r) => r.sha).reverse();
}

// src/extractors/workspaces.ts
import { execFileSync as execFileSync2, spawnSync } from "node:child_process";
import { existsSync, statSync as statSync2 } from "node:fs";
import { join as join3 } from "node:path";
var SHA2 = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var MAX_OUTPUT = 64 * 1024 * 1024;
var DEFAULT_SQUASH_SEARCH_COMMITS = 2e3;
function env() {
  return { ...foreignRepoEnv(process.env), GIT_OPTIONAL_LOCKS: "0" };
}
function run(cwd, args, timeout = 1e4) {
  try {
    return execFileSync2("git", args, { cwd, encoding: "utf8", maxBuffer: MAX_OUTPUT, env: env(), timeout, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}
function predicate(cwd, args) {
  const r = spawnSync("git", args, { cwd, env: env(), timeout: 1e4, stdio: "ignore" });
  if (r.error || r.status === null) return null;
  if (r.status === 0) return true;
  return r.status === 1 ? false : null;
}
function sha(value) {
  const v = value?.trim() ?? "";
  return SHA2.test(v) ? v : null;
}
function iso(value) {
  const v = value?.trim() ?? "";
  if (!v || !Number.isFinite(Date.parse(v))) return null;
  return new Date(v).toISOString();
}
function defaultBranch(root) {
  const candidates = [];
  const symbolic = run(root, ["symbolic-ref", "-q", "refs/remotes/origin/HEAD"])?.trim();
  if (symbolic?.startsWith("refs/remotes/origin/")) {
    const name = symbolic.slice("refs/remotes/origin/".length);
    candidates.push({ name, ref: `origin/${name}`, full: symbolic });
  }
  for (const name of ["main", "master"]) {
    candidates.push({ name, ref: `origin/${name}`, full: `refs/remotes/origin/${name}` });
  }
  for (const name of ["main", "master"]) candidates.push({ name, ref: name, full: `refs/heads/${name}` });
  for (const c of candidates) {
    if (!isSafeBranchName(c.name)) continue;
    const head = sha(run(root, ["rev-parse", "--verify", "-q", "--end-of-options", `${c.full}^{commit}`]));
    if (head) return { name: c.name, ref: c.ref, head };
  }
  return null;
}
function listWorktrees(root, timeout = 1e4) {
  const out = run(root, ["worktree", "list", "--porcelain"], timeout) ?? "";
  const items = [];
  let cur = null;
  const flush = () => {
    if (cur?.path && cur.head) items.push({ path: cur.path, head: cur.head, branch: cur.branch ?? null, locked: !!cur.locked, prunable: !!cur.prunable, bare: !!cur.bare });
    cur = null;
  };
  for (const line of out.split("\n")) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (line.startsWith("worktree ")) {
      flush();
      cur = { path: line.slice(9) };
      continue;
    }
    if (!cur) continue;
    if (line.startsWith("HEAD ")) cur.head = sha(line.slice(5)) ?? void 0;
    else if (line.startsWith("branch refs/heads/")) {
      const b = line.slice("branch refs/heads/".length);
      cur.branch = isSafeBranchName(b) ? b : null;
    } else if (line === "detached") cur.branch = null;
    else if (line === "locked" || line.startsWith("locked ")) cur.locked = true;
    else if (line === "prunable" || line.startsWith("prunable ")) cur.prunable = true;
    else if (line === "bare") cur.bare = true;
  }
  flush();
  return items.filter((w) => !w.bare);
}
function isDirty(path) {
  if (!existsSync(path)) return null;
  const out = run(path, ["status", "--porcelain", "--untracked-files=all"]);
  return out === null ? null : out.trim().length > 0;
}
function dirtyFrom(count) {
  return typeof count === "number" ? count > 0 : null;
}
var MAX_IGNORED_SHOWN = 10;
function ignoredPaths(path, maxShown = MAX_IGNORED_SHOWN) {
  if (!existsSync(path)) return null;
  const out = run(path, ["status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=normal"]);
  if (out === null) return null;
  const fields = out.split("\0");
  const entries = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (field.startsWith("!! ")) entries.push(field.slice(3));
    else if (/^(?:[RC].|.[RC]) /.test(field)) i++;
  }
  entries.sort();
  return { shown: entries.slice(0, maxShown), total: entries.length };
}
function listBranches(root) {
  const format = ["%(refname)", "%(objectname)", "%(upstream)", "%(upstream:track,nobracket)", "%(committerdate:iso-strict)", "%(worktreepath)"].join("%00");
  const out = run(root, ["for-each-ref", `--format=${format}`, "refs/heads/"]) ?? "";
  const items = [];
  let skipped = 0;
  for (const line of out.split("\n")) {
    if (!line) continue;
    const [refname = "", objectname = "", upstream = "", track = "", date = "", worktreePath = ""] = line.split("\0");
    if (!refname.startsWith("refs/heads/")) continue;
    const name = refname.slice("refs/heads/".length);
    const head = sha(objectname);
    if (!head) continue;
    if (!isSafeBranchName(name)) {
      skipped++;
      continue;
    }
    const up = upstream.startsWith("refs/remotes/") ? upstream.slice("refs/remotes/".length) : null;
    items.push({ name, head, upstream: up, track, date: iso(date), worktreePath: worktreePath || null });
  }
  return { branches: items, skipped };
}
function newestFirst(items) {
  const stamp = (x) => x.date ?? x.last_commit_at ?? "";
  const key = (x) => x.name ?? x.path ?? "";
  return [...items].sort((a, b) => stamp(b).localeCompare(stamp(a)) || key(a).localeCompare(key(b)));
}
function parseTrack(track) {
  if (track.trim() === "gone") return { gone: true, ahead: null, behind: null };
  const ahead = /ahead (\d+)/.exec(track);
  const behind = /behind (\d+)/.exec(track);
  return { gone: false, ahead: ahead ? Number(ahead[1]) : 0, behind: behind ? Number(behind[1]) : 0 };
}
function combinedPatchId(root, base, head) {
  let diff;
  try {
    diff = execFileSync2(
      "git",
      ["diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", base, head, "--"],
      { cwd: root, env: env(), maxBuffer: MAX_OUTPUT, timeout: 15e3, stdio: ["ignore", "pipe", "ignore"] }
    );
  } catch {
    return null;
  }
  if (!diff.byteLength) return null;
  const r = spawnSync("git", ["patch-id", "--stable"], { cwd: root, env: env(), input: diff, encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout: 15e3 });
  if (r.error || r.status !== 0) return null;
  const id = r.stdout.trim().split(/\s+/)[0] ?? "";
  return SHA2.test(id) ? id : null;
}
function patchIdsOf(root, range, limit, timeout) {
  const map = /* @__PURE__ */ new Map();
  let log;
  try {
    log = execFileSync2(
      "git",
      ["log", "--format=%H", "-p", "--no-merges", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", ...limit ? [`-n${limit}`] : [], ...range, "--"],
      { cwd: root, env: env(), maxBuffer: MAX_OUTPUT, timeout, stdio: ["ignore", "pipe", "ignore"] }
    );
  } catch {
    return { map, ok: false };
  }
  if (!log.byteLength) return { map, ok: true };
  const r = spawnSync("git", ["patch-id", "--stable"], { cwd: root, env: env(), input: log, encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout });
  if (r.error || r.status !== 0) return { map, ok: false };
  for (const line of r.stdout.split("\n")) {
    const [patchId = "", commit = ""] = line.trim().split(/\s+/);
    if (SHA2.test(patchId) && SHA2.test(commit) && !map.has(patchId)) map.set(patchId, commit);
  }
  return { map, ok: true };
}
var MAX_LANDING_PATHS = 400;
function landingCandidates(root, base, head, def, searched) {
  const touched = run(root, ["log", "--format=", "--name-only", "--no-renames", "-z", `${base}..${head}`, "--"], 3e4);
  if (touched === null) return null;
  const paths = [...new Set(touched.split("\0").map((p) => p.replace(/^\n+/, "")).filter(Boolean))];
  if (!paths.length) return [];
  const out = run(root, [
    "--literal-pathspecs",
    "rev-list",
    "--no-merges",
    "--full-history",
    `-n${searched}`,
    `${base}..${def.head}`,
    "--",
    ...paths.length <= MAX_LANDING_PATHS ? paths : []
  ], 6e4);
  return out === null ? null : out.split("\n").filter((l) => SHA2.test(l));
}
function defaultPatchIds(root, def, searched) {
  const patchOf = /* @__PURE__ */ new Map();
  return (base, head) => {
    const map = /* @__PURE__ */ new Map();
    if (!def) return { map, ok: true };
    const commits = landingCandidates(root, base, head, def, searched);
    if (!commits) return { map, ok: false };
    const missing = commits.filter((c) => !patchOf.has(c));
    for (let i = 0; i < missing.length; i += 200) {
      const slice = missing.slice(i, i + 200);
      const read2 = patchIdsOf(root, ["--no-walk=unsorted", ...slice], null, 6e4);
      if (!read2.ok) return { map, ok: false };
      for (const c of slice) patchOf.set(c, null);
      for (const [patch, commit] of read2.map) patchOf.set(commit, patch);
    }
    for (const commit of commits) {
      const patch = patchOf.get(commit);
      if (patch && !map.has(patch)) map.set(patch, commit);
    }
    return { map, ok: true };
  };
}
function prFromMergeCommits(root, branch, range) {
  const out = run(root, ["log", "--merges", "--format=%s", "-n500", range, "--"]) ?? "";
  for (const subject of out.split("\n")) {
    const m = /^Merge pull request #(\d{1,9}) from [^/\s]+\/(\S+)$/.exec(subject.trim());
    if (m && m[2] === branch) return Number(m[1]);
  }
  return void 0;
}
function prFromSquashCommit(root, commit) {
  const subject = run(root, ["log", "-1", "--format=%s", "--end-of-options", commit, "--"])?.trim() ?? "";
  const m = /\(#(\d{1,9})\)$/.exec(subject);
  return m ? Number(m[1]) : void 0;
}
function withPr(verdict, pr) {
  return pr === void 0 ? verdict : { ...verdict, pr, evidence: [...verdict.evidence, `pull request #${pr} (from the local commit subject)`] };
}
function firstParentsOf(root, head) {
  const out = run(root, ["rev-list", "--first-parent", "--end-of-options", head, "--"], 6e4);
  if (out === null) return null;
  return new Set(out.split("\n").map((l) => l.trim()).filter((l) => SHA2.test(l)));
}
function committedOn(root, name, head) {
  const out = run(root, ["log", "-g", "--format=%H %gs", "--end-of-options", `refs/heads/${name}`, "--"]);
  return !!out?.split("\n").some((l) => l.startsWith(`${head} commit`));
}
function mergedVerdict(root, name, head, def, patchIds, firstParents, searched, landing = {}) {
  if (!def) return { status: "unknown", method: null, evidence: ["no default branch resolved (origin/HEAD, origin/main, origin/master, main, master)"] };
  const ancestor = predicate(root, ["merge-base", "--is-ancestor", head, def.head]);
  if (ancestor === null) return { status: "unknown", method: null, evidence: ["git merge-base failed"] };
  if (ancestor) {
    const line = firstParents();
    if (line === null) return { status: "unknown", method: null, evidence: [`${head.slice(0, 12)} is an ancestor of ${def.ref}; its first-parent history could not be read`] };
    if (line.has(head)) {
      if (committedOn(root, name, head)) return { status: "merged", method: "ancestry", evidence: [`${head.slice(0, 12)} was committed on this branch and is on ${def.ref}@${def.head.slice(0, 12)}: fast-forwarded`] };
      return { status: "no-commits", method: null, evidence: [`${head.slice(0, 12)} is on ${def.ref}@${def.head.slice(0, 12)} first-parent history: no commits of its own (or fast-forwarded)`] };
    }
    const verdict = { status: "merged", method: "ancestry", evidence: [`${head.slice(0, 12)} is an ancestor of ${def.ref}@${def.head.slice(0, 12)}`] };
    return withPr(verdict, prFromMergeCommits(root, name, `${head}..${def.head}`));
  }
  const base = sha(run(root, ["merge-base", head, def.head]));
  if (!base) return { status: "unknown", method: null, evidence: [`no merge base with ${def.ref}`] };
  const known = patchIds(base, head);
  if (!known.ok) {
    return { status: "unmerged", method: null, evidence: [`not an ancestor of ${def.ref}@${def.head.slice(0, 12)}; squash/rebase search unavailable (its diffs are too large, or git failed)`] };
  }
  const landedAfterBase = (commit) => {
    const behind = predicate(root, ["merge-base", "--is-ancestor", commit, base]);
    return behind === null ? null : !behind;
  };
  const combined = combinedPatchId(root, base, head);
  if (combined) {
    const commit = known.map.get(combined);
    if (commit) {
      const after = landedAfterBase(commit);
      if (after === null) return { status: "unknown", method: null, evidence: ["git merge-base failed"] };
      if (after) {
        const verdict = { status: "merged", method: "squash", evidence: [`patch-id of ${base.slice(0, 12)}..${head.slice(0, 12)} equals ${def.ref} commit ${commit.slice(0, 12)}`] };
        landing.squash = commit;
        return withPr(verdict, prFromSquashCommit(root, commit));
      }
    }
  }
  const own = patchIdsOf(root, [`${base}..${head}`], null, 3e4);
  if (own.ok && own.map.size) {
    let all = true;
    const copies = /* @__PURE__ */ new Map();
    for (const [id, mine] of own.map) {
      const commit = known.map.get(id);
      const after = commit ? landedAfterBase(commit) : false;
      if (after === null) return { status: "unknown", method: null, evidence: ["git merge-base failed"] };
      if (!after) {
        all = false;
        break;
      }
      copies.set(mine, commit);
    }
    if (all) {
      landing.rebase = copies;
      return { status: "merged", method: "rebase", evidence: [`all ${own.map.size} commit(s) have a patch-equivalent commit in ${def.ref} after the merge base (last ${searched} searched)`] };
    }
  }
  return { status: "unmerged", method: null, evidence: [`not in ${def.ref}@${def.head.slice(0, 12)}; squash/rebase searched last ${searched} commits`] };
}
function branchLanding(root, name, head, searched = DEFAULT_SQUASH_SEARCH_COMMITS, onto) {
  const main = mainWorktreeRoot(root);
  const def = onto ?? defaultBranch(main);
  const landing = {};
  let firstParents;
  const verdict = mergedVerdict(
    main,
    name,
    head,
    def,
    defaultPatchIds(main, def, searched),
    () => firstParents === void 0 ? firstParents = def ? firstParentsOf(main, def.head) : null : firstParents,
    searched,
    landing
  );
  return { verdict, defaultBranch: def, squash: landing.squash ?? null, rebase: landing.rebase ?? null };
}
function resolveDefaultBranch(root) {
  return defaultBranch(mainWorktreeRoot(root));
}
function fetchedAt(root) {
  const common = gitCommonDir(root);
  if (!common) return null;
  try {
    return statSync2(join3(common, "FETCH_HEAD")).mtime.toISOString();
  } catch {
    return null;
  }
}
function snapshotWorkspace(root, opts) {
  const now = opts.now ?? /* @__PURE__ */ new Date();
  const main = mainWorktreeRoot(root);
  if (opts.fetch) boundedSpawnSync("git", ["fetch", "--prune", "--quiet"], { cwd: main, env: env(), stdout: "ignore", timeout: 12e4 });
  const def = defaultBranch(main);
  const searched = opts.squashSearchCommits ?? DEFAULT_SQUASH_SEARCH_COMMITS;
  const patchIds = defaultPatchIds(main, def, searched);
  let firstParents;
  const lazyFirstParents = () => firstParents === void 0 ? firstParents = def ? firstParentsOf(main, def.head) : null : firstParents;
  const notes = [];
  const allWorktrees = listWorktrees(main).map((w) => ({ ...w, date: iso(run(main, ["log", "-1", "--format=%cI", "--end-of-options", w.head, "--"])) }));
  const rawWorktrees = allWorktrees.length > MAX_WORKTREES ? newestFirst(allWorktrees).slice(0, MAX_WORKTREES) : allWorktrees;
  if (rawWorktrees.length < allWorktrees.length) notes.push(`truncated: ${allWorktrees.length - rawWorktrees.length} older worktree(s) omitted (record holds ${MAX_WORKTREES})`);
  const mainReal = samePlace(main);
  const worktrees = rawWorktrees.map((w) => ({
    id: worktreeId(w.path),
    // A path with a control character (newline, ESC) is never recorded or printed; without a
    // path `prune --apply` refuses the worktree instead of guessing.
    path: opts.publish === "full" && !CONTROL_CHARS.test(w.path) ? w.path : null,
    branch: w.branch,
    head: w.head,
    is_main: samePlace(w.path) === mainReal,
    dirty: w.prunable ? null : dirtyFrom(opts.scans?.get(w.path)?.count) ?? isDirty(w.path),
    locked: w.locked,
    prunable: w.prunable,
    last_commit_at: w.date
  }));
  const worktreeByPath = new Map(rawWorktrees.map((w) => [w.path, worktreeId(w.path)]));
  const listed = listBranches(main);
  if (listed.skipped) notes.push(`skipped: ${listed.skipped} branch name(s) git would refuse as a branch argument`);
  const maxBranches = Math.min(MAX_BRANCHES, Math.max(1, opts.maxBranches ?? MAX_BRANCHES));
  const rawBranches = listed.branches.length > maxBranches ? newestFirst(listed.branches).slice(0, maxBranches) : listed.branches;
  if (rawBranches.length < listed.branches.length) notes.push(`truncated: ${listed.branches.length - rawBranches.length} older branch(es) omitted (record holds ${maxBranches})`);
  const branches = rawBranches.map((b) => {
    const track = b.upstream ? parseTrack(b.track) : { gone: false, ahead: null, behind: null };
    return {
      name: b.name,
      head: b.head,
      is_default: def?.name === b.name,
      upstream: b.upstream,
      upstream_gone: track.gone,
      ahead: track.ahead,
      behind: track.behind,
      last_commit_at: b.date,
      worktree: b.worktreePath && worktreeByPath.get(b.worktreePath) || null,
      merged: def?.name === b.name ? { status: "unmerged", method: null, evidence: ["default branch"] } : mergedVerdict(main, b.name, b.head, def, patchIds, lazyFirstParents, searched)
    };
  });
  const record = {
    schema: WORKSPACE_SCHEMA_VERSION,
    id: workspaceId(opts.machine.id),
    machine: { id: opts.machine.id, label: opts.machine.label, platform: process.platform },
    repository: stableRepositoryName(main),
    publish: opts.publish,
    observed_at: now.toISOString(),
    fetched_at: fetchedAt(main),
    default_branch: def,
    worktrees,
    branches,
    provenance: extracted(1, [
      "git worktree list --porcelain",
      "git for-each-ref refs/heads/",
      "git status --porcelain --untracked-files=all",
      "git merge-base --is-ancestor",
      "git rev-list --first-parent",
      "git diff | git patch-id --stable",
      "git log -p | git patch-id --stable",
      ...notes
    ])
  };
  return WorkspaceSchema.parse(record);
}

// src/extractors/landing.ts
var UNMERGED = "unmerged:";
var DROPPED = "dropped:";
var WORK = "work:";
var SQUASH = "squash:";
var LANDED = "landed:";
var AMENDS = "amends:";
var REVERTS = "reverts:";
var MARK = /^(?:unmerged|dropped|amends|reverts):/;
var tag = (d, prefix) => d.provenance.evidence.find((e) => e.startsWith(prefix))?.slice(prefix.length) ?? "";
var branchOf = (d) => tag(d, UNMERGED) || tag(d, DROPPED);
var shaOf = (d) => d.commit ?? (tag(d, WORK) || tag(d, SQUASH));
var live = (d) => d.status !== "rejected" && d.status !== "superseded" && !d.superseded_by && !d.valid_to;
var sameCommit = (a, b) => a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));
var DETACHED = "HEAD";
function unmergedTag(root, branch) {
  if (!branch) return [];
  const { main } = readRefs(root);
  return main && main !== branch ? [`${UNMERGED}${branch}`] : [];
}
var amendsTags = (root, sha2) => {
  const own = ownCommits(root);
  const out = [];
  for (let at = own.find((c) => c.sha === sha2)?.amended; at && out.length < 20; at = own.find((c) => c.sha === at)?.amended) {
    const mine = own.find((c) => c.sha === sha2).branch;
    if (branchesContaining(at, root).some((ref) => !mine || !/^refs\/remotes\/[^/]+\/HEAD$/.test(ref) && ref.replace(/^refs\/remotes\/[^/]+\//, "") !== mine)) break;
    out.push(`${AMENDS}${at}`);
  }
  for (const old of recommitted(root, sha2)) if (!out.includes(`${AMENDS}${old}`)) out.push(`${AMENDS}${old}`);
  return out;
};
var revertsTags = (body) => [...body.matchAll(/\bThis reverts commit ([0-9a-f]{40,64})\b/g)].map((m) => `${REVERTS}${m[1]}`);
function git(args, cwd, input) {
  try {
    return execFileSync3("git", args, { cwd, env: initiatorChildEnv(), encoding: "utf8", input: input ?? "", stdio: ["pipe", "pipe", "ignore"], timeout: 1e4, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return "";
  }
}
var trackedRecords = (root, ids) => new Set(ids.length ? git(["ls-files", "-z", "--", ".hunch/decisions"], root).split("\0").map((f) => /([^/]+)\.json$/.exec(f)?.[1] ?? "") : []);
function readRefs(root) {
  const raw = git(["for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)%09%(HEAD)", "refs/heads", "refs/remotes"], root);
  const branches = /* @__PURE__ */ new Set(), full = /* @__PURE__ */ new Set();
  let current = "", main = "";
  for (const line of raw.split("\n")) {
    const [ref = "", , symref = "", head] = line.split("	");
    if (!ref) continue;
    full.add(ref);
    if (head === "*") current = ref.slice("refs/heads/".length);
    if (ref === "refs/remotes/origin/HEAD") main = symref.replace(/^refs\/remotes\/origin\//, "");
    else branches.add(ref.replace(/^refs\/(?:heads|remotes\/[^/]+)\//, ""));
  }
  main ||= ["main", "master"].find((n) => full.has(`refs/remotes/origin/${n}`)) ?? ["main", "master"].find((n) => full.has(`refs/heads/${n}`)) ?? "";
  return { current, main, mains: main ? [`refs/remotes/origin/${main}`, `refs/heads/${main}`].filter((r) => full.has(r)) : [], branches, key: raw };
}
function outside(shas, refs, root) {
  const rows = git(["cat-file", "--batch-check=%(objectname) %(objecttype)"], root, shas.map((s) => `${s}^{commit}
`).join("")).split("\n");
  const full = new Map(shas.flatMap((s, i) => rows[i]?.endsWith(" commit") ? [[s, rows[i].split(" ")[0]]] : []));
  const listed = new Set(full.size ? git(["rev-list", "--stdin"], root, [...full.values(), "--not", ...refs].join("\n") + "\n").split("\n") : []);
  return { known: new Set(full.keys()), outside: new Set([...full].filter(([, f]) => listed.has(f)).map(([s]) => s)) };
}
var recordArrivedIn = (root, id) => git(["log", "-1", "--diff-filter=A", "--format=%H", "--", `.hunch/decisions/${id}.json`], root).trim();
function withoutItsCode(decisions, root) {
  const named = decisions.filter((d) => d.related_files.length > 0);
  if (!named.length) return [];
  const head = headOf2(root);
  const file2 = join4(root, ".hunch-cache", "arrived.json");
  let kept = { head, here: {} };
  try {
    const raw = JSON.parse(readFileSync3(file2, "utf8"));
    if (raw.head === head && raw.here && typeof raw.here === "object") kept = raw;
  } catch {
  }
  const mark = (d) => `${d.id} ${shaOf(d)}`;
  const ask2 = named.filter((d) => kept.here[mark(d)] === void 0);
  if (ask2.length) {
    const reach = outside([...new Set(ask2.map(shaOf))], ["HEAD"], root);
    const left = ask2.filter((d) => !(reach.known.has(shaOf(d)) && !reach.outside.has(shaOf(d))));
    for (const d of ask2) kept.here[mark(d)] = true;
    if (left.length) {
      const at = (d) => Math.floor(Date.parse(d.date) / 1e3) || 0;
      const changed = /* @__PURE__ */ new Map();
      for (const row of git(["log", `--since=${Math.min(...left.map(at)) - 1}`, "--no-renames", "--name-only", "--relative", "--format=%x1e%ct", "HEAD"], root).split("")) {
        const [when = "", ...files] = row.split("\n").filter(Boolean);
        for (const f of files) changed.set(f, Math.max(changed.get(f) ?? 0, Number(when)));
      }
      for (const d of left) kept.here[mark(d)] = d.related_files.some((f) => (changed.get(f) ?? 0) >= at(d));
    }
    try {
      mkdirSync2(dirname3(file2), { recursive: true });
      writeFileAtomic(file2, JSON.stringify(kept));
    } catch {
    }
  }
  return named.filter((d) => !kept.here[mark(d)]);
}
var last = null;
function away(decisions, root, isPublic) {
  const marked = decisions.filter((d) => branchOf(d) && live(d));
  if (!marked.length) return /* @__PURE__ */ new Map();
  const refs = readRefs(root);
  const head = headOf2(root);
  const tracked = trackedRecords(root, marked.map((d) => d.id).filter(isPublic));
  const key = [root, refs.key, head, ...marked.map((d) => `${d.id} ${branchOf(d)} ${shaOf(d)} ${tag(d, DROPPED)} ${tracked.has(d.id)}`)].join("\n");
  if (last?.key === key) return last.states;
  const states = /* @__PURE__ */ new Map();
  const elsewhere2 = marked.filter((d) => branchOf(d) !== refs.current && branchOf(d) !== refs.main);
  const open = [...elsewhere2.filter((d) => !tracked.has(d.id)), ...withoutItsCode(elsewhere2.filter((d) => tracked.has(d.id) && !!shaOf(d)), root)];
  const shas = [...new Set(open.map(shaOf).filter(Boolean))];
  const here = shas.length ? outside(shas, ["HEAD", ...refs.mains], root) : null;
  for (const d of open) {
    const sha2 = shaOf(d);
    if (sha2 && here.known.has(sha2) && !here.outside.has(sha2)) continue;
    states.set(d.id, { state: tag(d, DROPPED) ? "dropped" : "unmerged", who: "" });
  }
  const theirs = open.filter((d) => states.get(d.id)?.state === "unmerged" && !isPublic(d.id) && here?.known.has(shaOf(d)));
  if (theirs.length) {
    const authors = git(["log", "--no-walk=unsorted", "--stdin", "--format=%H%x1f%an"], root, theirs.map((d) => `${shaOf(d)}
`).join("")).split("\n").map((row) => row.split(""));
    for (const d of theirs) states.get(d.id).who = authors.find(([sha2]) => sameCommit(sha2, shaOf(d)))?.[1]?.trim() ?? "";
  }
  last = { key, states };
  return states;
}
function headOf2(root) {
  try {
    const dot = join4(root, ".git");
    let dir = dot;
    try {
      dir = resolve2(root, /^gitdir: (.+)$/m.exec(readFileSync3(dot, "utf8"))[1].trim());
    } catch {
    }
    const head = readFileSync3(join4(dir, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ")) return head;
    let common = dir;
    try {
      common = resolve2(dir, readFileSync3(join4(dir, "commondir"), "utf8").trim());
    } catch {
    }
    return readFileSync3(join4(common, head.slice(5)), "utf8").trim();
  } catch {
    return git(["rev-parse", "--verify", "-q", "HEAD"], root).trim();
  }
}
var reverted = null;
function changedFiles(shas, root) {
  if (!shas.length) return /* @__PURE__ */ new Map();
  return new Map(git(["log", "--no-walk=unsorted", "--stdin", "-m", "--first-parent", "--name-only", "--relative", "-z", "--format=%x1e%H"], root, [...new Set(shas)].map((s) => `${s}
`).join("")).split("").filter(Boolean).map((row) => {
    const [sha2 = "", ...files] = row.split("\0").map((f) => f.trim()).filter(Boolean);
    return [sha2, files];
  }));
}
function undoneHere(root) {
  const head = headOf2(root);
  if (!/^[0-9a-f]{40,64}$/.test(head)) return /* @__PURE__ */ new Map();
  if (reverted?.root === root && reverted.head === head) return reverted.undone;
  const file2 = join4(root, ".hunch-cache", "reverts.json");
  let seen = null;
  try {
    seen = JSON.parse(readFileSync3(file2, "utf8"));
    if (!Array.isArray(seen.reverts) || seen.reverts.some((r) => !Array.isArray(r.files))) seen = null;
  } catch {
  }
  if (seen && seen.head !== head) {
    const from = seen.head;
    if (git(["merge-base", from, head], root).trim() !== from) seen = null;
  }
  let reverts = seen?.reverts ?? [];
  if (seen?.head !== head) {
    const found = git(["log", "-E", "--grep=^This reverts commit [0-9a-f]{40}", "--grep=^Reverts [^ ]*#[0-9]+$", ...seen ? [] : ["--since=2 years ago"], "--format=%H%x1f%cI%x1f%B%x1e", seen ? `${seen.head}..${head}` : head], root).split("").flatMap((row) => {
      const [by = "", at = "", body = ""] = row.trim().split("");
      if (!by) return [];
      const named = revertsTags(body).map((t) => t.slice(REVERTS.length));
      const pr = named.length ? void 0 : /^Reverts \S*#(\d+)\s*$/m.exec(body)?.[1];
      if (pr) named.push(...git(["log", "-1", "-E", `--grep=\\(#${pr}\\)$`, `--grep=^Merge pull request #${pr} from `, "--format=%H", `${by}^`], root).split("\n").filter(Boolean));
      const undid = named.flatMap((sha2) => [sha2, ...git(["rev-list", "-n", "1000", `${sha2}^1..${sha2}^2`], root).split("\n").filter(Boolean)]);
      return [{ by, at, undid, files: [], was: named, all: undid.length > named.length }];
    });
    const files = changedFiles(found.flatMap((r) => [r.by, ...r.was]), root);
    reverts = [...found.map((r) => ({ ...r, files: files.get(r.by) ?? [], was: [...new Set(r.was.flatMap((sha2) => files.get(sha2) ?? []))] })), ...reverts];
    try {
      mkdirSync2(dirname3(file2), { recursive: true });
      writeFileAtomic(file2, JSON.stringify({ head, reverts }));
    } catch {
    }
  }
  const undone = /* @__PURE__ */ new Map();
  for (const r of reverts) if (!undone.has(r.by)) {
    for (const sha2 of r.undid) if (!undone.has(sha2)) undone.set(sha2, r);
  }
  reverted = { root, head, undone, standing: reverts.filter((r) => !undone.has(r.by)) };
  return undone;
}
function standingReverts(root) {
  undoneHere(root);
  return reverted?.root === root && reverted.head === headOf2(root) ? reverted.standing : [];
}
function revertOf(d, r) {
  const about = (files) => files.some((f) => d.related_files.some((g) => g === f || f.startsWith(`${g.replace(/\/$/, "")}/`) || pathMatchesGlob(f, g)));
  if (about(r.files)) return "reverted";
  if (about(r.was)) return null;
  const all = r.all || !!tag(d, SQUASH);
  if (d.related_files.length) return all ? "maybe" : null;
  return all && r.was.length > 0 && r.was.every((f) => r.files.includes(f)) ? "reverted" : "maybe";
}
function followed(decisions, root) {
  const current = currentShas(root);
  const moved = decisions.map((d) => {
    const was = shaOf(d), now = was && current(was);
    if (now === was) return d;
    return d.commit ? { ...d, commit: now } : { ...d, provenance: { ...d.provenance, evidence: d.provenance.evidence.map((e) => e === `${WORK}${was}` || e === `${SQUASH}${was}` ? e.replace(was, now) : e) } };
  });
  return moved.some((d, i) => d !== decisions[i]) ? moved : decisions;
}
var isDraft = (d) => /^(?:inferred|llm_draft)/.test(d.provenance.source) && !d.provenance.source.includes("human");
var bases = /* @__PURE__ */ new Map();
var olderCommit = (root, a, b) => {
  if (!a.commit || !b.commit || sameCommit(a.commit, b.commit)) return 0;
  const key = [root, a.commit, b.commit].join("\0");
  const base = bases.get(key) ?? git(["merge-base", a.commit, b.commit], root).trim();
  if (base && bases.size < 1e4) bases.set(key, base);
  if (base && sameCommit(base, a.commit)) return -1;
  if (base && sameCommit(base, b.commit)) return 1;
  const own = ownCommits(root), at = (d) => own.findIndex((c) => sameCommit(c.sha, d.commit));
  return at(a) < 0 || at(b) < 0 ? 0 : at(b) - at(a);
};
function onePerChange(told, stored, root) {
  const byPatch = /* @__PURE__ */ new Map();
  const stands = (d) => live(d) && !elsewhere(d) && (d.status === "accepted" || d.status === "proposed" && isDraft(d));
  stored.forEach((d, i) => {
    const patch = stands(d) ? recordedPatchId(d) : null;
    if (patch) byPatch.set(patch, [...byPatch.get(patch) ?? [], i]);
  });
  const by = /* @__PURE__ */ new Map();
  const weight = (d) => d.provenance.source.includes("human") ? 2 : isDraft(d) ? 0 : 1;
  for (const same of byPatch.values()) {
    if (same.length < 2) continue;
    const first = same.map((i) => told[i]).filter(stands).sort((a, b) => weight(b) - weight(a) || a.date.localeCompare(b.date) || olderCommit(root, a, b) || a.id.localeCompare(b.id))[0];
    if (!first) continue;
    const from = stored.find((d) => d.id === first.id);
    for (const i of same) {
      const d = stored[i];
      if (d.id === first.id || told[i].status === "superseded") continue;
      if (isDraft(d) && !sameCommit(d.commit, from.commit) || d.title === from.title && d.decision === from.decision) by.set(d.id, first);
    }
  }
  return by.size ? told.map((d, i) => {
    const first = by.get(d.id);
    return first ? { ...stored[i], commit: d.commit, status: "superseded", superseded_by: first.id, valid_to: d.valid_from ?? d.date } : d;
  }) : told;
}
function toldDecisions(stored, root, isPublic) {
  return onePerChange(tell(followed(stored, root), root, isPublic), stored, root);
}
function tell(decisions, root, isPublic) {
  const undone = decisions.some(shaOf) ? undoneHere(root) : /* @__PURE__ */ new Map();
  if (!undone.size && !decisions.some((d) => d.provenance.evidence.some((e) => MARK.test(e)))) return decisions;
  const states = away(decisions, root, isPublic);
  const shas = [...undone];
  const undoOf = (d) => {
    const sha2 = shas.length ? shaOf(d) : "";
    return sha2 ? shas.find(([s]) => sameCommit(s, sha2))?.[1] : void 0;
  };
  const closers = decisions.filter((d) => live(d) && !states.has(d.id) && !(d.commit && undoOf(d))).flatMap((by) => by.provenance.evidence.flatMap((e) => {
    const amended = e.startsWith(AMENDS);
    if (!amended && !e.startsWith(REVERTS)) return [];
    const sha2 = e.slice(e.indexOf(":") + 1);
    return decisions.filter((d) => d.id !== by.id && (amended ? d.id === decisionId(sha2) && !d.provenance.source.includes("human_confirmed") || isDraft(d) && !!d.commit && sameCommit(sha2, d.commit) : !!d.commit && sameCommit(sha2, d.commit))).map((d) => ({ by, d, amended }));
  }));
  const closerOf = (id, seen = []) => seen.includes(id) ? void 0 : closers.find(({ by, d, amended }) => d.id === id && (amended || !closerOf(by.id, [...seen, id])));
  const gone = new Set(states.keys());
  const told = decisions.map((d) => {
    if (!live(d)) return d;
    const closer = closers.length ? closerOf(d.id) : void 0;
    if (closer) {
      const { by, amended } = closer;
      if (!amended) gone.add(d.id);
      return { ...d, status: "superseded", title: `${amended ? "" : REVERTED}${d.title}`, superseded_by: by.id, valid_to: by.valid_from ?? by.date };
    }
    const undo = states.has(d.id) ? void 0 : undoOf(d);
    const how = undo && (d.commit ? "reverted" : revertOf(d, undo));
    if (how === "maybe") return { ...d, title: `${MAYBE_REVERTED}${d.title}` };
    if (how) {
      gone.add(d.id);
      return { ...d, status: "superseded", title: `${d.commit ? REVERTED : WORK_REVERTED}${d.title}`, valid_to: undo.at };
    }
    const at = states.get(d.id);
    if (!at) return d;
    return { ...d, status: at.state === "unmerged" ? "proposed" : "rejected", title: at.state === "unmerged" ? `(${branchOf(d) === DETACHED ? "made with no branch checked out" : `on branch ${branchOf(d)}`}${at.who ? ` by ${at.who}` : ""}, not merged yet) ${d.title}` : `(from branch ${branchOf(d)}, never merged) ${d.title}` };
  });
  return gone.size ? told.map((d) => d.superseded_by && gone.has(d.superseded_by) && !gone.has(d.id) ? { ...d, status: isDraft(d) ? "proposed" : "accepted", superseded_by: null, valid_to: null } : d) : told;
}
function followRebase(store, root, sha2, patch, branch) {
  const amended = amendsTags(root, sha2).map((t) => t.slice(AMENDS.length));
  const olds = rewrittenFrom(root, sha2);
  const named = !olds.length ? void 0 : store.recs("decisions").find((x) => live(x) && !!x.commit && (olds.some((old) => sameCommit(old, x.commit)) || sameCommit(x.commit, sha2) && olds.some((old) => x.id === decisionId(old))));
  const d = named ?? store.recs("decisions").find((x) => live(x) && !!x.commit && !sameCommit(x.commit, sha2) && !!patch && recordedPatchId(x) === patch && !amended.some((a) => sameCommit(a, x.commit)) && !branchesContaining(x.commit, root).length && commitRepairStatus(x.commit, sha2, root) !== "current");
  if (!d) return null;
  if (!store.getPrivateRec("decisions", d.id) && trackedRecords(root, [d.id]).has(d.id)) return { decision: d, changed: false };
  if (sameCommit(d.commit, sha2)) return { decision: d, changed: false };
  const commit = sha2.slice(0, d.commit.length);
  const evidence = [`commit:${commit}`, ...d.provenance.evidence.filter((e) => !/^(?:commit|patch-id|unmerged|dropped):/.test(e)), ...patch ? [`${PATCH_ID_PREFIX}${patch}`] : [], ...unmergedTag(root, branch)];
  return { decision: store.putWhereItLives("decisions", { ...d, commit, provenance: { ...d.provenance, evidence } }), changed: true };
}
function copyOfPicked(store, root, sha2, patch, branch, home) {
  const d = [...store.recsInHome("decisions", home), ...home === "public" ? store.json.keptElsewhere("decisions") : []].find((x) => live(x) && !!x.commit && !sameCommit(x.commit, sha2) && recordedPatchId(x) === patch && commitRepairStatus(x.commit, sha2, root) !== "current");
  if (!d) return null;
  const commit = sha2.slice(0, d.commit.length);
  const evidence = [`commit:${commit}`, ...d.provenance.evidence.filter((e) => !/^(?:commit|patch-id|branch|unmerged|dropped|landed|work|amends):/.test(e)), ...branch ? [`branch:${branch}`, ...unmergedTag(root, branch)] : [], ...amendsTags(root, sha2), `${PATCH_ID_PREFIX}${patch}`];
  const source = d.provenance.source.includes("human") ? "llm_draft" : d.provenance.source;
  const copy = { ...d, id: decisionId(sha2), commit, topic: null, supersedes: null, provenance: { ...d.provenance, source, evidence } };
  return isDraft(copy) ? { ...copy, status: "proposed" } : copy;
}
function closeSquashDrafts(store, put) {
  const all = store.recs("decisions").filter((d) => live(d) && !!d.commit);
  const landed = all.filter((d) => tag(d, LANDED));
  for (const d of landed.length ? all : []) {
    if (tag(d, LANDED) || !tag(d, "synth:") || d.provenance.source.includes("human")) continue;
    const by = landed.find((x) => sameCommit(x.commit, d.commit));
    if (by) put({ ...d, status: "superseded", superseded_by: by.id, valid_to: d.valid_from ?? d.date });
  }
}
function settleLandings(store, root, made) {
  const homes = /* @__PURE__ */ new Set(), landed = /* @__PURE__ */ new Map();
  if (store.workingPrivately) return { homes, landed };
  const all = store.recs("decisions").filter(live);
  const marked = all.filter(branchOf);
  const amended = made ? amendsTags(root, made.sha).map((t) => t.slice(AMENDS.length)) : [];
  if (made) {
    for (const d of all) if (tag(d, LANDED) && d.commit && [made.sha, ...amended].some((sha2) => sameCommit(sha2, d.commit))) landed.set(tag(d, LANDED), made.sha);
  }
  const inPublic = (d) => !store.getPrivateRec("decisions", d.id);
  const close = () => closeSquashDrafts(store, (d) => {
    if (inPublic(d) && trackedRecords(root, [d.id]).has(d.id)) return;
    store.putWhereItLives("decisions", d);
    homes.add(inPublic(d) ? "public" : "private");
  });
  close();
  const rebased = all.filter((d) => shaOf(d) && currentSha(root, shaOf(d)) !== shaOf(d));
  if (!marked.length && !amended.length && !rebased.length) return { homes, landed };
  const tracked = trackedRecords(root, all.filter(inPublic).map((d) => d.id));
  const put = (d, drop, add, commit = d.commit) => {
    if (inPublic(d) && tracked.has(d.id)) return;
    store.putWhereItLives("decisions", { ...d, commit, provenance: { ...d.provenance, evidence: [...d.provenance.evidence.filter((e) => !drop.test(e)), ...add] } });
    homes.add(inPublic(d) ? "public" : "private");
  };
  const moved = (d, to, drop, add, squash = false) => {
    const patch = isCompleteRepo(root) ? commitPatchIds([to], root).get(to) : void 0;
    const on = d.commit ? to.slice(0, d.commit.length) : null;
    put(d, new RegExp(`^(?:${drop}${on ? `commit:|${PATCH_ID_PREFIX}|` : ""}work:|squash:)`), [...add, ...on ? [] : [`${squash ? SQUASH : WORK}${to}`], ...on ? [`commit:${on}`, ...patch ? [`${PATCH_ID_PREFIX}${patch}`] : []] : []], on);
  };
  for (const d of rebased) moved(d, currentSha(root, shaOf(d)), "", [], !!tag(d, SQUASH));
  for (const d of all) {
    const from = shaOf(d) && amended.find((sha2) => sameCommit(sha2, shaOf(d)));
    if (from && (!d.commit || d.id !== decisionId(from) || d.provenance.source.includes("human_confirmed"))) moved(d, made.sha, "", []);
  }
  if (made?.branch) {
    for (const d of marked) if (tag(d, UNMERGED) === made.branch && !shaOf(d)) put(d, /^work:/, [`${WORK}${made.sha}`]);
  }
  const refs = readRefs(root);
  const at = (ref) => git(["rev-parse", "--verify", "-q", ref], root).trim();
  const heads = refs.mains.map(at);
  const file2 = join4(root, ".hunch-cache", "landings.json");
  const asked = JSON.stringify([heads, [...refs.branches].sort(), store.recs("decisions").filter((d) => live(d) && tag(d, UNMERGED)).map((d) => `${d.id} ${shaOf(d)}`).sort()]);
  try {
    const kept = JSON.parse(readFileSync3(file2, "utf8"));
    if (kept.asked === asked) return { homes, landed: new Map([...landed, ...kept.landed ?? []]) };
  } catch {
  }
  const rest = store.recs("decisions").filter((d) => live(d) && tag(d, UNMERGED));
  const shas = [...new Set(rest.flatMap((d) => [shaOf(d), tag(d, WORK)]).filter(Boolean))];
  const { known, outside: open } = shas.length ? outside(shas, refs.mains, root) : { known: /* @__PURE__ */ new Set(), outside: /* @__PURE__ */ new Set() };
  const waiting = rest.filter((d) => !shaOf(d) || open.has(shaOf(d)));
  const own = waiting.length ? ownCommits(root) : [];
  for (const branch of [...new Set(waiting.map(branchOf))].slice(0, 20)) {
    const mine = waiting.filter((d) => branchOf(d) === branch);
    const ref = at(`refs/heads/${branch}`) || at(`refs/remotes/origin/${branch}`);
    const seen = own.find((c) => c.branch === branch)?.sha;
    const named = ref || seen ? [] : rest.filter((d) => branchOf(d) === branch).map((d) => tag(d, WORK) || shaOf(d)).filter((sha2) => known.has(sha2));
    const tip = ref || seen || (named.length ? git(["rev-list", "--topo-order", "-n1", ...named, "--"], root).trim() : "");
    if (!tip) continue;
    let landing;
    for (const [i, head] of heads.entries()) {
      landing = branchLanding(root, branch, tip, void 0, { name: refs.main, ref: refs.mains[i], head });
      if (landing.verdict.status === "merged") break;
    }
    const movedUp = landing?.verdict.status === "no-commits" && own.some((c) => c.branch === branch && sameCommit(currentSha(root, c.sha), tip));
    if (landing?.verdict.status !== "merged" && !movedUp) {
      if (!ref && seen && landing?.verdict.status === "unmerged" && !branchesContaining(tip, root).length) for (const d of mine) put(d, /^unmerged:/, [`${DROPPED}${branch}`]);
      continue;
    }
    for (const d of mine) {
      const to = landing.squash ?? [...landing.rebase ?? []].find(([from]) => sameCommit(from, shaOf(d)))?.[1] ?? (shaOf(d) || landing.rebase ? void 0 : tip);
      if (!to) continue;
      if (landing.squash) landed.set(branch, to);
      moved(d, to, "unmerged:|", [`${LANDED}${branch}`], !!landing.squash);
    }
  }
  if (landed.size) close();
  try {
    mkdirSync2(dirname3(file2), { recursive: true });
    writeFileAtomic(file2, JSON.stringify({ asked, landed: [...landed] }));
  } catch {
  }
  return { homes, landed };
}

// src/extractors/keptHere.ts
var recordFiles = (r) => [r.related_files, r.affected_files, r.scope, r.files].flatMap((f) => Array.isArray(f) ? f : []);
var aboutAny = (about, files) => files.some((f) => about.some((g) => g === f || f.startsWith(`${g.replace(/\/$/, "")}/`) || pathMatchesGlob(f, g)) && !leavesOut(f, about));
var parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};
function goesNext(root, head, path, text, made) {
  const rec = parse(text);
  if (path.startsWith("decisions/") && typeof rec.commit === "string") {
    const evidence = Array.isArray(rec.provenance?.evidence) ? rec.provenance.evidence.filter((e) => typeof e === "string") : [];
    const branch = evidence.find((e) => e.startsWith("branch:"))?.slice(7) ?? (evidence.includes(`unmerged:${DETACHED}`) ? "" : made?.branch);
    if (branch === void 0 || branch && branch === head.branch) return true;
    return commitRepairStatus(currentSha(root, rec.commit), "HEAD", root, { probeMissing: false }) !== "orphaned";
  }
  if (!made || made.branch === head.branch) return true;
  const has = (ref) => commitRepairStatus(ref, "HEAD", root, { probeMissing: false }) === "current";
  if (!made.branch) return has(made.at);
  const tip = branchTip(root, made.branch);
  return !tip || tip !== made.at && has(tip) ? true : null;
}
function keptHere(root, hunchDir, head, entries) {
  if (!head.sha) return new Map(entries.filter((e) => e.branch === head.branch).map((e) => [e.path, e]));
  const refs = readRefs(root);
  const items = entries.map((e) => {
    const rec = parse(e.text);
    return { e, rec, commit: typeof rec.commit === "string" ? currentSha(root, rec.commit) : "" };
  });
  const tip = (branch) => `refs/heads/${branch}`;
  const asked = [...new Set(items.flatMap((i) => [i.commit, i.e.at, ...refs.branches.has(i.e.branch) ? [tip(i.e.branch)] : []]).filter(Boolean))];
  const seen = outside(asked, [head.sha], root);
  const reaches = (sha2) => seen.known.has(sha2) && !seen.outside.has(sha2);
  const mine = [];
  const adrift = [];
  const onLiveBranch = [];
  for (const i of items) {
    const { branch, at } = i.e;
    if (i.commit) {
      if (reaches(i.commit)) mine.push(i);
      else if (i.rec.provenance?.evidence?.some((x) => /^(?:unmerged|dropped):/.test(x) && (branch !== head.branch || x.slice(x.indexOf(":") + 1) !== head.branch))) adrift.push(i);
    } else if (branch ? branch === head.branch || branch === refs.main && reaches(at) : reaches(at)) mine.push(i);
    else if (branch && refs.branches.has(branch)) (branch !== refs.main && reaches(tip(branch)) && branchTip(root, branch) !== at ? mine : onLiveBranch).push(i);
    else if (branch) {
      const about = recordFiles(i.rec);
      if (!about.length || about.some((f) => existsSync2(join5(root, f.replace(/[*?{[].*$/, "") || ".")))) mine.push(i);
    }
  }
  const undone = mine.some((i) => i.commit) ? [...undoneHere(root).keys()] : [];
  let here = mine.filter((i) => !i.commit || !undone.some((sha2) => sameCommit(sha2, i.commit)));
  if (here.length || onLiveBranch.length) {
    const asked2 = [...here, ...onLiveBranch], paths = asked2.map((i) => i.e.path);
    const inHead = new Set(git(["--literal-pathspecs", "ls-tree", "-r", "-z", "--name-only", "HEAD", "--", ...paths], hunchDir).split("\0"));
    const since = Math.floor(Math.min(...asked2.map((i) => i.e.made)) / 1e3) - 60;
    const removals = git(["--literal-pathspecs", "log", `--since=${since}`, "--diff-filter=D", "--no-renames", "--relative", "--name-only", "--format=%x1e%H%x1f%B%x1f", "HEAD", "--", ...paths], hunchDir).split("").filter(Boolean).map((row) => {
      const [sha2 = "", body = "", names = ""] = row.split("");
      return { sha: sha2, body, names: names.split("\n").filter(Boolean) };
    });
    const stays = (i, removal) => {
      if (!/^(?:This reverts commit [0-9a-f]{40}|Reverts \S*#\d+\s*$)/m.test(removal.body)) return false;
      if (i.commit) return true;
      const files = git(["log", "-1", "-m", "--first-parent", "--name-only", "--relative", "-z", "--format=", removal.sha], root).split("\0").filter((f) => f && !f.startsWith(".hunch/"));
      return !aboutAny(recordFiles(i.rec), files);
    };
    const removalOf = (i) => removals.find((r) => r.names.includes(i.e.path));
    here = here.filter((i) => {
      const removal = removalOf(i);
      return !inHead.has(i.e.path) && (!removal || stays(i, removal));
    });
    here.push(...onLiveBranch.filter((i) => {
      const removal = removalOf(i);
      return !!removal && !inHead.has(i.e.path) && stays(i, removal) && git(["show", `${removal.sha}^:./${i.e.path}`], hunchDir) === i.e.text;
    }));
  }
  const carried = adrift.length ? carriedSomewhere(adrift.map((i) => i.e.path), hunchDir) : /* @__PURE__ */ new Set();
  return new Map([...here, ...adrift.filter((i) => !carried.has(i.e.path))].map((i) => [i.e.path, i.e]));
}
function carriedSomewhere(paths, hunchDir) {
  const refs = git(["for-each-ref", "--count=100", "--format=%(refname)", "refs/heads", "refs/remotes"], hunchDir).split("\n").filter(Boolean);
  const names = refs.flatMap((r) => paths.map((p) => ({ p, at: `${r}:./${p}` })));
  const rows = git(["cat-file", "--batch-check=%(objecttype)"], hunchDir, names.map((n) => `${n.at}
`).join("")).split("\n");
  return new Set(names.filter((_, i) => rows[i] === "blob").map((n) => n.p));
}

// src/store/personalHome.ts
import { existsSync as existsSync3, mkdirSync as mkdirSync3, readFileSync as readFileSync4, realpathSync, rmSync, statSync as statSync3 } from "node:fs";
import { dirname as dirname4, join as join6, resolve as resolve3 } from "node:path";
var PERSONAL_KINDS = /* @__PURE__ */ new Set(["decisions", "bugs", "constraints", "runbooks", "findings", "tasks", "thoughts"]);
var isPersonalKind = (kind) => !!kind && PERSONAL_KINDS.has(kind);
var SWITCH = "working-privately.json";
function commonDir(root) {
  for (let dir = resolve3(root); ; dir = dirname4(dir)) {
    const dotGit = join6(dir, ".git");
    try {
      let own = dotGit;
      if (!statSync3(dotGit).isDirectory()) {
        const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync4(dotGit, "utf8"))?.[1];
        if (!named) return null;
        own = resolve3(dir, named);
      }
      own = realpathSync(own);
      const shared = join6(own, "commondir");
      return existsSync3(shared) ? realpathSync(resolve3(own, readFileSync4(shared, "utf8").trim())) : own;
    } catch (e) {
      if (!["ENOENT", "ENOTDIR"].includes(e.code ?? "") || existsSync3(dotGit)) return null;
    }
    if (dirname4(dir) === dir) return null;
  }
}
function personalDir(root) {
  const common = commonDir(root);
  return common ? join6(common, "hunch", "personal") : join6(resolve3(root), ".hunch", "local", "personal");
}
function workingPrivately(dir) {
  return existsSync3(join6(dir, SWITCH));
}
function privateSince(dir) {
  try {
    return String(JSON.parse(readFileSync4(join6(dir, SWITCH), "utf8")).since ?? "");
  } catch (e) {
    return e.code === "ENOENT" ? null : "";
  }
}
function startWorkingPrivately(root, now = /* @__PURE__ */ new Date()) {
  const dir = personalDir(root);
  mkdirSync3(dir, { recursive: true, mode: 448 });
  if (dir.startsWith(join6(resolve3(root), ".hunch"))) writeFileAtomic(join6(resolve3(root), ".hunch", "local", ".gitignore"), "*\n");
  if (!workingPrivately(dir)) writeFileAtomic(join6(dir, SWITCH), `${JSON.stringify({ since: now.toISOString() })}
`);
}
function stopWorkingPrivately(root) {
  rmSync(join6(personalDir(root), SWITCH), { force: true });
}
var KIND_OF = { dec: "decisions", bug: "bugs", con: "constraints", fnd: "findings", rb: "runbooks", tht: "thoughts" };
var KEPT_HERE = "kept on this machine only";
var PRIVATE_SESSION_LINE = "Hunch: this clone is working privately. What you record stays on this machine and the team does not see it. Don't put it in commits, PRs or shared docs. Only the user can switch back.";
function privateNote(root, text) {
  if (!text || text.includes(KEPT_HERE)) return "";
  const records = join6(personalDir(root), ".hunch");
  if (!existsSync3(records)) return "";
  const own = [...new Set(text.match(/\b(?:dec|bug|con|fnd|rb|tht)_[A-Za-z0-9_]+/g) ?? [])].filter((id) => existsSync3(join6(records, KIND_OF[id.slice(0, id.indexOf("_"))], `${id}.json`)));
  return own.length ? `Private to this user, ${KEPT_HERE}: ${own.join(", ")}. The team can't see ${own.length === 1 ? "it" : "them"}; keep the content out of commits, PRs and shared records.` : "";
}

// src/store/keptRecords.ts
var KEPT_KINDS = ["decisions", "bugs", "constraints", "findings", "runbooks", "thoughts"];
var isKept = (kind) => KEPT_KINDS.includes(kind);
var KeptRecords = class _KeptRecords {
  constructor(root, hunch, dir) {
    this.root = root;
    this.hunch = hunch;
    this.dir = dir;
  }
  root;
  hunch;
  dir;
  memo = null;
  /** Null outside Git. */
  static open(root, hunchDir) {
    const common = commonDir(root);
    if (!common) return null;
    let prefix = "";
    try {
      let top = realpathSync2(resolve4(root));
      const from = top;
      while (!statSync4(join7(top, ".git"), { throwIfNoEntry: false }) && dirname5(top) !== top) top = dirname5(top);
      prefix = relative(top, from).replace(/\\/g, "/");
    } catch {
      return null;
    }
    return new _KeptRecords(root, hunchDir, join7(common, "hunch", "kept", prefix ? createHash2("sha256").update(prefix).digest("hex").slice(0, 12) : "root"));
  }
  file(path) {
    return join7(this.dir, path);
  }
  read(path) {
    try {
      const raw = JSON.parse(readFileSync5(this.file(path), "utf8"));
      return typeof raw.text === "string" && typeof raw.branch === "string" && typeof raw.at === "string" ? { path, branch: raw.branch, at: raw.at, made: Number(raw.made) || 0, version: Number(raw.version) || 1, text: raw.text } : null;
    } catch {
      return null;
    }
  }
  write(e) {
    const { path, ...rest } = e;
    mkdirSync4(dirname5(this.file(path)), { recursive: true, mode: 448 });
    withoutCaptureLog(() => writeFileAtomic(this.file(path), `${JSON.stringify(rest)}
`));
  }
  /** A record was written. `isNew`: no file held it before, so it was made here and now. */
  note(kind, id, text, version, isNew) {
    if (!isKept(kind)) return;
    try {
      const path = `${kind}/${id}.json`;
      const had = this.read(path);
      if (!had && !isNew) return;
      const { branch, sha: sha2 } = headOf(this.root);
      if (!had) return this.write({ path, branch, at: sha2, made: Date.now(), version, text });
      if (had.text !== text && (had.branch === branch || isNew || !branchTip(this.root, had.branch))) this.write({ ...had, version, text });
    } catch {
    }
  }
  /** A copy from Git's history, for a clone the record wasn't made in. */
  adopt(entry) {
    const had = this.read(entry.path);
    if (had && had.text !== entry.text) return false;
    try {
      this.write(entry);
      this.memo = null;
      return true;
    } catch {
      return false;
    }
  }
  forget(kind, id) {
    if (!isKept(kind)) return false;
    const file2 = this.file(`${kind}/${id}.json`);
    try {
      if (!statSync4(file2, { throwIfNoEntry: false })) return false;
      rmSync2(file2, { force: true });
      this.memo = null;
      return true;
    } catch {
      return false;
    }
  }
  forgetKind(kind) {
    if (isKept(kind)) try {
      rmSync2(join7(this.dir, kind), { recursive: true, force: true });
      this.memo = null;
    } catch {
    }
  }
  names(kind, dir) {
    try {
      return readdirSync(join7(dir, kind)).filter((n) => n.endsWith(".json"));
    } catch {
      return [];
    }
  }
  /** The kept records this checkout has no file for, and of those the ones that belong to it. */
  here() {
    const missing = [];
    const seen = [];
    for (const kind of KEPT_KINDS) {
      const kept = this.names(kind, this.dir);
      if (!kept.length) continue;
      const present = new Set(this.names(kind, this.hunch));
      const gone = kept.filter((n) => !present.has(n)).sort();
      if (!gone.length) continue;
      seen.push(`${kind}:${statSync4(join7(this.dir, kind), { throwIfNoEntry: false })?.mtimeMs}`);
      missing.push(...gone.map((n) => `${kind}/${n}`));
    }
    if (!missing.length) return /* @__PURE__ */ new Map();
    const head = headOf(this.root);
    const key = createHash2("sha256").update(JSON.stringify([head, seen, missing])).digest("hex");
    const known = this.memo ?? this.answered();
    if (known?.key === key && Object.entries(known.tips).every(([branch, sha2]) => branchTip(this.root, branch) === sha2)) {
      this.memo = "here" in known ? known : { ...known, here: new Map(known.paths.flatMap((p) => {
        const e = this.read(p);
        return e ? [[p, e]] : [];
      })) };
      return this.memo.here;
    }
    const entries = missing.flatMap((p) => this.read(p) ?? []);
    const tips = Object.fromEntries([...new Set(entries.map((e) => e.branch).filter(Boolean))].map((b) => [b, branchTip(this.root, b)]));
    let here = /* @__PURE__ */ new Map();
    try {
      here = keptHere(this.root, this.hunch, head, entries);
    } catch {
    }
    this.memo = { key, tips, here };
    try {
      withoutCaptureLog(() => writeFileAtomic(this.answerFile(), JSON.stringify({ key, tips, paths: [...here.keys()] })));
    } catch {
    }
    return here;
  }
  /** What the last process found out, per checkout: git is asked again only once something moved. */
  answerFile() {
    return join7(this.dir, `here-${createHash2("sha256").update(resolve4(this.root)).digest("hex").slice(0, 12)}.json`);
  }
  answered() {
    try {
      const a = JSON.parse(readFileSync5(this.answerFile(), "utf8"));
      return typeof a.key === "string" && Array.isArray(a.paths) && a.tips && typeof a.tips === "object" ? a : null;
    } catch {
      return null;
    }
  }
  /** Records of one kind that this checkout tells although it has no file for them. */
  records(kind) {
    return isKept(kind) ? [...this.here().values()].filter((e) => e.path.startsWith(`${kind}/`)) : [];
  }
  next = null;
  /** Of `records`, the ones the next commit on this branch brings the file of whatever it changes
   *  (next-commit only), unless Git ignores them. */
  goingNext(kind) {
    const here = this.here();
    if (this.next?.here !== here) {
      const head = headOf(this.root);
      let entries = head.branch ? [...here.values()].filter((e) => goesNext(this.root, head, e.path, e.text, e)) : [];
      if (entries.length) {
        const r = spawnSync2("git", ["-C", this.hunch, "check-ignore", "-z", "--stdin"], { env: foreignRepoEnv(process.env), encoding: "utf8", windowsHide: true, timeout: 1e4, input: `${entries.map((e) => e.path).join("\0")}\0` });
        if (r.status !== 0 && r.status !== 1) return [];
        const ignored = new Set(r.stdout.split("\0"));
        entries = entries.filter((e) => !ignored.has(e.path));
      }
      this.next = { here, entries };
    }
    return this.next.entries.filter((e) => e.path.startsWith(`${kind}/`));
  }
  /** "" while nothing is missing, so the store's revision marks stay what they were. */
  stamp(kind) {
    const here = [...this.here().values()].filter((e) => !kind || e.path.startsWith(`${kind}/`));
    return here.length ? createHash2("sha256").update(here.map((e) => `${e.path}
${e.text}`).join("\n")).digest("hex").slice(0, 16) : "";
  }
  all() {
    return KEPT_KINDS.flatMap((kind) => this.names(kind, this.dir).flatMap((n) => this.read(`${kind}/${n}`) ?? []));
  }
  /** Follow what Git brought to the branch a record was made on (a merged edit, a retirement),
   *  so an old wording never comes back. */
  refresh(version) {
    const { branch } = headOf(this.root);
    for (const e of this.all()) {
      if (e.branch !== branch) continue;
      let text = "";
      try {
        text = readFileSync5(join7(this.hunch, e.path), "utf8");
      } catch {
        continue;
      }
      if (text.trim() && text !== e.text) try {
        this.write({ ...e, version, text });
      } catch {
      }
    }
  }
};

export {
  repairDecisionReference,
  commitRepairReviewHash,
  PATCH_ID_PREFIX,
  recordedPatchId,
  orphanedCommitDecisions,
  planCommitRepair,
  liveRewrites,
  deadRewrites,
  resolvedRewriteIds,
  withoutDropped,
  addDropped,
  mergeRewrites,
  withheldForUnresolvableTo,
  firstFor,
  pickRewrite,
  repairDecisionCommit,
  gitDirs,
  headOf,
  learnRewrites,
  madeTogether,
  listWorktrees,
  ignoredPaths,
  branchLanding,
  resolveDefaultBranch,
  snapshotWorkspace,
  sameCommit,
  DETACHED,
  unmergedTag,
  amendsTags,
  revertsTags,
  git,
  trackedRecords,
  recordArrivedIn,
  withoutItsCode,
  headOf2,
  undoneHere,
  standingReverts,
  toldDecisions,
  followRebase,
  copyOfPicked,
  settleLandings,
  isPersonalKind,
  commonDir,
  personalDir,
  workingPrivately,
  privateSince,
  startWorkingPrivately,
  stopWorkingPrivately,
  KEPT_HERE,
  PRIVATE_SESSION_LINE,
  privateNote,
  recordFiles,
  aboutAny,
  goesNext,
  keptHere,
  KEPT_KINDS,
  KeptRecords
};
