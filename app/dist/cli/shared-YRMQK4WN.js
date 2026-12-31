import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  footing,
  renamesOf,
  scopeGrowth
} from "./shared-JQ7LE4GJ.js";
import {
  git
} from "./shared-CNHXLZWO.js";
import {
  commitChanges,
  earlierPaths,
  filesUnder,
  foreignRepoEnv
} from "./shared-IY3PERCQ.js";
import {
  withoutCaptureLog,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  gitDirs,
  headOf
} from "./shared-R6AXVSNL.js";
import {
  included,
  scopeCovers
} from "./shared-RMPEXU5T.js";

// src/extractors/moves.ts
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
function indexGit(args, root, env = process.env) {
  try {
    return execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1e4, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return "";
  }
}
function pairs(raw) {
  const f = raw.split("\0"), out = [];
  for (let i = 0; i + 2 < f.length; i += 3) out.push({ before: f[i + 1], after: f[i + 2] });
  return out;
}
var RENAMES = ["-M", "--diff-filter=R", "--name-status", "-z"];
var commitMoves = (sha, root) => ({ renames: renamesOf(commitChanges(sha, root)), before: `${sha}^`, after: sha });
var stagedMoves = (root) => ({ renames: pairs(indexGit(["diff", "--cached", ...RENAMES, "--no-ext-diff", "HEAD"], root)), before: "HEAD", after: null });
function movedWhole({ before, after }, root) {
  return (from, to) => filesUnder(from, after, root)?.length === 0 && !!filesUnder(to, before, root)?.every((f) => f.startsWith(`${from}/`));
}
function under({ before, after }, root) {
  const known = /* @__PURE__ */ new Map();
  return (folder, when) => {
    const key = `${when} ${folder}`;
    if (!known.has(key)) known.set(key, filesUnder(folder, when === "before" ? before : after, root));
    return known.get(key);
  };
}
function namedButGone(store, root) {
  const there = /* @__PURE__ */ new Map(), out = /* @__PURE__ */ new Set();
  const look = (entries) => {
    for (const e of entries) {
      const at = footing(e);
      if (!at || at.startsWith("private:")) continue;
      if (!there.has(at)) there.set(at, existsSync(join(root, at)));
      if (!there.get(at)) out.add(e);
    }
  };
  for (const d of store.allRecs("decisions")) if (d.status !== "superseded" && d.status !== "rejected") {
    look(d.related_files);
    for (const t of d.rejected_tripwires) look(t.scope);
  }
  for (const c of store.allRecs("constraints")) if (c.status !== "retired") look(c.scope);
  for (const b of store.allRecs("bugs")) look(b.affected_files);
  for (const f of store.allRecs("findings")) if (f.triage !== "resolved" && f.triage !== "stale") look(f.affected_files);
  return out;
}
var MAX_GONE = 1e3;
function lastRemovals(gone, root) {
  const at = new Map(gone.slice(0, MAX_GONE).map((e) => [e, footing(e)]));
  if (!at.size) return /* @__PURE__ */ new Map();
  const file = join(root, ".hunch-cache", "gone.json"), head = headOf(root).sha;
  let known = { head: "", at: {} };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (typeof raw.head === "string" && raw.at && typeof raw.at === "object") known = raw;
  } catch {
  }
  const wanted = [...new Set(at.values())];
  if (known.head !== head || wanted.some((p) => known.at[p] === void 0)) {
    const on = !!known.head && (known.head === head || git(["merge-base", known.head, "HEAD"], root).trim() === known.head);
    const found = on ? { ...known.at } : {};
    const look = (places, range) => {
      const left = new Set(places);
      if (!left.size) return;
      const log = git(["log", "--diff-filter=D", "--no-renames", "--name-only", "-z", "--format=%x01%H", range, "--", ...places.map((p) => `:(top,literal)${p}`)], root);
      for (const row of log.split("").slice(1)) {
        if (!left.size) break;
        const [sha = "", ...files] = row.split(/[\0\n]+/).filter(Boolean);
        for (const p of left) if (files.some((f) => f === p || f.startsWith(`${p}/`))) {
          found[p] = sha;
          left.delete(p);
        }
      }
    };
    if (on && known.head !== head) look(Object.keys(known.at), `${known.head}..HEAD`);
    const unknown = wanted.filter((p) => found[p] === void 0);
    for (const p of unknown) found[p] = "";
    look(unknown, "HEAD");
    known = { head, at: Object.fromEntries(Object.entries(found).slice(-2 * MAX_GONE)) };
    try {
      withoutCaptureLog(() => writeFileAtomic(file, JSON.stringify(known)));
    } catch {
    }
  }
  return new Map([...at].flatMap(([e, p]) => known.at[p] ? [[e, known.at[p]]] : []));
}
function rulesWithoutFiles(store, root) {
  const doubtful = store.recs("constraints").filter((c) => c.status !== "retired" && c.scope.length && !included(c.scope).some((g) => !footing(g) || existsSync(join(root, g))));
  if (!doubtful.length) return [];
  const files = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], root).split("\0").filter((f) => f && existsSync(join(root, f)));
  const empty = doubtful.filter((c) => !files.some((f) => scopeCovers(f, c.scope)));
  if (!empty.length) return [];
  const had = lastRemovals([...new Set(empty.flatMap((c) => included(c.scope)))].filter((g) => !existsSync(join(root, footing(g)))), root);
  return empty.filter((c) => c.scope.some((g) => had.has(g))).map((c) => c.id);
}
var MAX_LOOKED = 50;
var YEAR_S = 365 * 86400;
var settledAt = (c) => Math.floor(Math.max(0, ...[c.valid_from, c.provenance.last_verified].map((d) => Date.parse(d ?? "") || 0)) / 1e3);
function rulesLeftBehind(store, root) {
  const folderOf = (e) => e.startsWith("!") ? "" : footing(e);
  const rules = store.recs("constraints").filter((c) => c.status !== "retired" && c.scope.some((e) => folderOf(e) && existsSync(join(root, folderOf(e))) && !statSync(join(root, folderOf(e)), { throwIfNoEntry: false })?.isFile()));
  const head = headOf(root).sha;
  if (!rules.length || !head) return [];
  const file = join(root, ".hunch-cache", "left-scopes.json");
  const key = JSON.stringify(rules.map((c) => [c.id, c.scope, settledAt(c)]));
  let old = null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (raw.rules === key && Array.isArray(raw.found)) old = raw;
  } catch {
  }
  let found = old?.found ?? [];
  if (old?.head !== head) {
    const on = !!old && git(["merge-base", old.head, "HEAD"], root).trim() === old.head;
    if (!on) found = [];
    const since = Math.max(Math.floor(Date.now() / 1e3) - YEAR_S, Math.min(...rules.map(settledAt)));
    const places = [...new Set(rules.flatMap((c) => c.scope.map(folderOf)).filter(Boolean))];
    const log = git(["log", `-n${MAX_LOOKED}`, `--since=${since}`, "--diff-filter=D", "--no-renames", "--format=%H %ct", on ? `${old.head}..HEAD` : "HEAD", "--", ...places.map((p) => `:(top,literal)${p}`)], root);
    const news = log.split("\n").filter(Boolean).map((row) => {
      const [sha = "", at = ""] = row.split(" ");
      return { sha, at: Number(at) };
    });
    found = [...news, ...found].filter(({ sha, at }) => leftIn(rules, sha, at, root).length).slice(0, MAX_LOOKED);
    try {
      withoutCaptureLog(() => writeFileAtomic(file, JSON.stringify({ head, rules: key, found })));
    } catch {
    }
  }
  const seen = /* @__PURE__ */ new Set();
  return found.flatMap(({ sha, at }) => leftIn(rules, sha, at, root)).filter((l) => !seen.has(l.id) && !!seen.add(l.id));
}
function leftIn(rules, sha, at, root) {
  const moves = commitMoves(sha, root);
  const renames = moves.renames.filter((r) => existsSync(join(root, r.after)));
  if (!renames.length) return [];
  const whole = movedWhole(moves, root), files = under(moves, root);
  return rules.flatMap((c) => {
    const settled = settledAt(c);
    if (settled > at) return [];
    const growth = scopeGrowth(c.scope, renames, whole, files);
    return growth && growth.add?.length !== 0 && (settled || wasThere(c, sha, root)) ? [{ sha, id: c.id, growth }] : [];
  });
}
var wasThere = (c, sha, root) => !!git(["ls-tree", "--name-only", `${sha}^`, "--", `.hunch/constraints/${c.id}.json`], root).trim();
function followMoves(store, root, repair) {
  let moved = 0;
  for (let round = 0; round < 3; round++) {
    const bySha = /* @__PURE__ */ new Map();
    for (const [entry, sha] of lastRemovals([...namedButGone(store, root)], root)) bySha.set(sha, (bySha.get(sha) ?? /* @__PURE__ */ new Set()).add(entry));
    let now = 0;
    for (const [sha, only] of bySha) now += repair(sha, only, /* @__PURE__ */ new Set());
    if (!now) break;
    moved += now;
  }
  const grow = /* @__PURE__ */ new Map();
  for (const { sha, id, growth } of rulesLeftBehind(store, root)) if (growth.add) grow.set(sha, (grow.get(sha) ?? /* @__PURE__ */ new Set()).add(id));
  for (const [sha, ids] of grow) moved += repair(sha, new Set(store.recs("constraints").filter((c) => ids.has(c.id)).flatMap((c) => c.scope)), ids);
  return moved;
}
var MAX_ASKED = 200;
var MAX_FOLLOWED = 3;
function renamesFor(store, root, targets) {
  const gone = namedButGone(store, root);
  if (!gone.size) return [];
  const dirs = gitDirs(root);
  if (!dirs) return [];
  const stat = statSync(join(dirs.own, "index"), { throwIfNoEntry: false });
  const head = headOf(root).sha, index = stat ? `${stat.mtimeMs}:${stat.size}` : "";
  if (!head) return [];
  const file = join(root, ".hunch-cache", "renames.json");
  let old = {};
  try {
    old = JSON.parse(readFileSync(file, "utf8"));
  } catch {
  }
  const same = old.head === head && old.index === index && Array.isArray(old.work);
  const now = {
    head,
    index,
    work: same ? old.work : pairs(git(["diff", ...RENAMES, "--relative", "--no-ext-diff", "HEAD"], root)),
    fresh: same ? old.fresh ?? {} : {},
    committed: old.head === head ? old.committed ?? {} : {}
  };
  let news = !same;
  const ask = targets.filter((t) => now.fresh[t] === void 0 && now.committed[t] === void 0 && !now.work.some((r) => r.after === t) && existsSync(join(root, t))).slice(0, MAX_ASKED);
  if (ask.length) {
    news = true;
    const tracked = new Set(git(["--literal-pathspecs", "ls-files", "-z", "--", ...ask], root).split("\0"));
    const untracked = ask.filter((t) => !tracked.has(t));
    const before = untracked.length ? beforePlainMove(untracked, dirs.own, root) : [];
    for (const t of untracked) now.fresh[t] = before.filter((r) => r.after === t).map((r) => r.before);
    let left = MAX_FOLLOWED;
    const near = (t) => [...gone].some((g) => basename(g) === basename(t) || dirname(g) === dirname(t));
    for (const t of ask) if (tracked.has(t)) now.committed[t] = near(t) && left-- > 0 ? earlierPaths(t, root) : [];
  }
  if (news) try {
    withoutCaptureLog(() => writeFileAtomic(file, JSON.stringify(now)));
  } catch {
  }
  return [...now.work, ...targets.flatMap((t) => [...now.fresh[t] ?? [], ...now.committed[t] ?? []].map((before) => ({ before, after: t })))];
}
function beforePlainMove(targets, gitDir, root) {
  const dir = mkdtempSync(join(tmpdir(), "hunch-index-"));
  try {
    const env = { ...foreignRepoEnv(process.env), GIT_INDEX_FILE: join(dir, "index") };
    copyFileSync(join(gitDir, "index"), env.GIT_INDEX_FILE);
    indexGit(["--literal-pathspecs", "add", "-N", "--", ...targets], root, env);
    return pairs(indexGit(["diff", ...RENAMES, "--relative", "--no-ext-diff", "HEAD"], root, env));
  } catch {
    return [];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// src/core/detachedNode.ts
var HOST = 'require("node:child_process").spawnSync(process.execPath, process.argv.slice(1), { stdio: "ignore", windowsHide: true });';
function detachedNodeArgs(args, platform = process.platform) {
  return platform === "win32" ? ["-e", HOST, "--", ...args] : [...args];
}

export {
  detachedNodeArgs,
  commitMoves,
  stagedMoves,
  movedWhole,
  under,
  rulesWithoutFiles,
  rulesLeftBehind,
  followMoves,
  renamesFor
};
