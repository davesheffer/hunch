import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  isExtractorEdge
} from "./shared-FDEP3WEQ.js";
import {
  gitDirs,
  headOf
} from "./shared-SBNEF27G.js";
import {
  foreignRepoEnv,
  gitHeadUnsettled,
  isGroundingPath,
  onlyHunchBlockDiffers
} from "./shared-HWYFA3VJ.js";
import {
  withoutCaptureLog,
  writeFileAtomic,
  writeFileAtomicIfAbsent
} from "./shared-HMA7YFDM.js";

// src/core/worktreeHazards.ts
import { lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
var key = (path) => process.platform === "win32" ? path.toLowerCase() : path;
function real(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}
function outwardLinks(worktree) {
  const root = real(worktree);
  if (!root) return [];
  let names;
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names.sort()) {
    const path = resolve(root, name);
    try {
      if (!lstatSync(path).isSymbolicLink()) continue;
    } catch {
      continue;
    }
    let target = real(path);
    if (target) {
      try {
        if (!statSync(target).isDirectory()) continue;
      } catch {
        continue;
      }
    }
    if (!target) {
      try {
        const raw = readlinkSync(path).replace(/^\\\\\?\\/, "");
        target = isAbsolute(raw) ? resolve(raw) : resolve(dirname(path), raw);
      } catch {
        target = path;
      }
    }
    const rel = relative(key(root), key(target));
    const inside = rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
    if (!inside) out.push({ name, path, target });
  }
  return out;
}
function unlinkHint(path) {
  return process.platform === "win32" ? `cmd /c rmdir "${path}"` : `rm "${path}"`;
}

// src/integrations/worktreeRemoval.ts
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, lstatSync as lstatSync2, mkdirSync, readFileSync, readdirSync as readdirSync2, realpathSync as realpathSync2, renameSync, rmSync, statSync as statSync2 } from "node:fs";
import { basename, dirname as dirname2, isAbsolute as isAbsolute2, join, relative as relative2, resolve as resolve2, sep as sep2 } from "node:path";
var WorktreeStays = class extends Error {
};
var git = (cwd, ...args) => execFileSync("git", ["--literal-pathspecs", "-c", "core.quotePath=false", "-c", "status.showUntrackedFiles=normal", ...args], { cwd, env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1024 * 1024 * 1024, windowsHide: true });
var nul = (out) => out.toString("utf8").split("\0").filter(Boolean);
var samePath = (a, b) => {
  const real2 = (p) => {
    let r = resolve2(p);
    try {
      r = realpathSync2.native(p);
    } catch {
    }
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  return real2(a) === real2(b);
};
var within = (inner, outer) => {
  const r = relative2(outer, inner);
  return r === "" || r !== ".." && !r.startsWith(`..${sep2}`) && !isAbsolute2(r);
};
function readOr(file) {
  let stat;
  try {
    stat = lstatSync2(file);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code ?? "")) return null;
    throw error;
  }
  if (!stat.isFile()) throw new Error(`${file} is not a plain file`);
  return readFileSync(file);
}
var same = (a, b) => a && b ? a.equals(b) : a === b;
function inHunch(path) {
  const parts = path.split("/"), at = parts.indexOf(".hunch");
  return at < 0 || parts.slice(0, at).includes("node_modules") ? null : parts.slice(at + 1).join("/");
}
var isCache = (path) => path.split("/").includes(".hunch-cache");
var REBUILT = /^(?:hunch\.sqlite(?:-(?:shm|wal|journal))?|write\.lock(?:\.reclaim)?|\.hunch-commit\.lock|(?:.*\/)?\.rmw-lock(?:\.reclaim)?(?:\/.*)?|symbols\/index\.json)$/;
function rebuilt(rel, data) {
  if (REBUILT.test(rel)) return true;
  if (rel !== "edges/index.json" || !data) return false;
  try {
    return JSON.parse(data.toString("utf8")).every((e) => isExtractorEdge(e) || e.type === "supersedes");
  } catch {
    return false;
  }
}
var LEAVING = ".hunch-removing";
function worktrees(root) {
  const all = [];
  for (const line of git(root, "worktree", "list", "--porcelain").toString("utf8").split(/\r?\n/)) {
    if (line.startsWith("worktree ")) all.push({ path: line.slice(9), locked: null });
    else if (all.length && (line === "locked" || line.startsWith("locked "))) all.at(-1).locked = line.slice(7) || "no reason given";
  }
  return all;
}
function linkedWorktree(root, path) {
  const all = worktrees(root);
  let at = all.findIndex((w) => samePath(w.path, path));
  if (at < 0) at = all.findIndex((w) => samePath(w.path, `${path}${LEAVING}`));
  if (at < 0) throw new WorktreeStays(`${path} is not a worktree of this repository. \`git worktree list\` shows them.`);
  if (at === 0) throw new WorktreeStays(`${path} is the main checkout, which can't be removed as a worktree.`);
  const found = all[at];
  if (!existsSync(join(found.path, ".git"))) throw new WorktreeStays(`the folder of ${path} is gone already. \`git worktree prune\` clears Git's entry.`);
  return { ...found, path: resolve2(found.path), home: resolve2(found.path.endsWith(LEAVING) ? found.path.slice(0, -LEAVING.length) : found.path) };
}
var registered = (root, worktree) => {
  try {
    return worktrees(root).some((w) => samePath(w.path, worktree));
  } catch {
    return true;
  }
};
function hidden(worktree, home) {
  const repositories = [];
  const out = outwardLinks(worktree).filter((l) => !within(l.target, home)).map((l) => l.path), top = realpathSync2.native(worktree);
  const walk = (dir) => {
    for (const entry of readdirSync2(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (dir !== worktree && entry.name.toLowerCase() === ".git") repositories.push(relative2(worktree, dir).split(sep2).join("/"));
      else if (entry.isDirectory()) {
        if (path !== join(worktree, ".git")) walk(path);
      } else if (entry.isSymbolicLink() && dir !== worktree) {
        try {
          if (statSync2(path).isDirectory() && !within(realpathSync2.native(path), top)) out.push(path);
        } catch {
        }
      }
    }
  };
  walk(worktree);
  return { links: out, repositories };
}
function planRemoval(root, path) {
  try {
    return look(root, path);
  } catch (error) {
    if (error instanceof WorktreeStays) throw error;
    throw new WorktreeStays(`${path} can't be looked through, so nothing says what would be lost: ${said(error)}`);
  }
}
function look(root, path) {
  const { path: worktree, home, locked } = linkedWorktree(root, path);
  const { branch, sha: at } = headOf(worktree);
  const refusals = [], records = [], derived = [], ignored = [], installed = [];
  if (locked !== null) refusals.push(`it is locked (${locked}). \`git worktree unlock\` releases it`);
  if (within(realpathSync2.native(process.cwd()), realpathSync2.native(worktree))) refusals.push("this command runs inside it. Run it from another checkout");
  const unsettled = gitHeadUnsettled(worktree);
  if (unsettled === "git-operation-in-progress") refusals.push("a merge, rebase or similar is in progress there");
  if (!at) refusals.push("it has no commit yet");
  else if (!branch && !git(worktree, "for-each-ref", "--count=1", "--contains", at, "refs/heads", "refs/remotes", "refs/tags").toString().trim()) refusals.push(`no branch has its commit ${at.slice(0, 8)}, which would be lost. Give it one: git -C "${worktree}" switch -c <name>`);
  if (!at) return { root, worktree, home, branch, at, refusals, records, derived, ignored, installed };
  const read = (rel) => {
    try {
      return readOr(join(worktree, rel));
    } catch (error) {
      const why = `${rel} can't be read (${said(error)})`;
      if (!refusals.includes(why)) refusals.push(why);
      return void 0;
    }
  };
  const add = (rel, state, isIgnored) => {
    const data = read(rel);
    if (data === void 0) return;
    if (!data !== (state === "deleted")) {
      refusals.push(`${rel} changed while it was looked at`);
      return;
    }
    records.push({ path: rel, state, data: data ?? Buffer.alloc(0), ignored: isIgnored });
  };
  const changed = new Set(nul(git(worktree, "diff", "--name-only", "-z", "--no-renames", "HEAD", "--")));
  for (const row of nul(git(worktree, "ls-files", "-v", "-z"))) {
    const file = row.slice(2);
    if (!/^[a-zS] /.test(row) || changed.has(file) || !existsSync(join(worktree, file))) continue;
    const now = git(worktree, "hash-object", "--", file).toString().trim();
    if (now !== git(worktree, "rev-parse", `:${file}`).toString().trim()) refusals.push(`${file} was changed, and Git was told to overlook it`);
  }
  const staged = new Set(nul(git(worktree, "diff", "--cached", "--name-only", "-z", "--no-renames", "HEAD", "--")));
  const unstaged = new Set(nul(git(worktree, "diff", "--name-only", "-z", "--no-renames", "--")));
  const mine = [];
  for (const file of /* @__PURE__ */ new Set([...changed, ...staged])) {
    const head = nul(git(worktree, "ls-tree", "-z", "HEAD", "--", file)).length ? git(worktree, "show", `HEAD:${file}`) : null;
    const here = read(file);
    if (here === void 0) continue;
    const ours = inHunch(file) !== null || isGroundingPath(file) && !!head && !!here && onlyHunchBlockDiffers(head, here);
    if (!ours) {
      mine.push(file);
      continue;
    }
    if (staged.has(file) && unstaged.has(file)) {
      refusals.push(`${file} is staged in one version and changed again since`);
      continue;
    }
    add(file, here ? head ? "changed" : "new" : "deleted", false);
  }
  if (mine.length) refusals.push(`${mine.length} file(s) have changes that are not committed: ${some(mine)}`);
  const untracked = nul(git(worktree, "ls-files", "--others", "--exclude-standard", "-z", "--"));
  const others = untracked.filter((f) => inHunch(f) === null && !isCache(f));
  if (others.length) refusals.push(`${others.length} file(s) were never committed: ${some(others)}`);
  const named = /* @__PURE__ */ new Set();
  const loose = (file, isIgnored) => {
    const rel = inHunch(file);
    if (file.endsWith("/")) {
      named.add(file.slice(0, -1));
      return;
    }
    if (records.some((r) => r.path === file)) return;
    if (!rebuilt(rel, rel === "edges/index.json" ? read(file) ?? null : null)) add(file, "new", isIgnored);
    else if (!isIgnored) derived.push(file);
  };
  for (const file of untracked) if (inHunch(file) !== null) loose(file, false);
  else if (isCache(file)) derived.push(file);
  for (const file of nul(git(worktree, "ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--"))) {
    if (file.split("/").includes(".hunch-private")) {
      if (!refusals.some((r) => r.includes(".hunch-private"))) refusals.push(`it holds a memory of its own, ${file.slice(0, file.indexOf(".hunch-private") + 14)}. Move that folder out first`);
    } else if (inHunch(file) !== null) loose(file, true);
    else if (file.endsWith("/")) named.add(file.slice(0, -1));
    else if (inNodeModules(file)) installed.push(file);
    else if (!isCache(file)) ignored.push(file);
  }
  const { links, repositories } = hidden(worktree, home);
  for (const dir of /* @__PURE__ */ new Set([...repositories, ...named])) if (!dir.split("/").includes(".hunch-private")) refusals.push(`${dir} is a Git repository of its own, or another worktree. Move it out or remove it first`);
  for (const link of links) refusals.push(`${relative2(worktree, link)} is a link to a folder outside it, and git can delete what is behind it. Remove the link first: ${unlinkHint(link)}`);
  records.sort((a, b) => a.path < b.path ? -1 : 1);
  return { root, worktree, home, branch, at, refusals, records, derived, ignored: ignored.sort(), installed: installed.sort() };
}
var some = (files, n = 5) => `${files.slice(0, n).join(", ")}${files.length > n ? ` and ${files.length - n} more` : ""}`;
var inNodeModules = (file) => file.split("/").slice(0, -1).includes("node_modules");
function installFolders(files) {
  const n = /* @__PURE__ */ new Map();
  for (const f of files) {
    const parts = f.split("/"), top = parts.slice(0, parts.indexOf("node_modules") + 1).join("/");
    n.set(top, (n.get(top) ?? 0) + 1);
  }
  return [...n].map(([top, count]) => `${top}/ (${count} files)`);
}
function grouped(files) {
  const n = /* @__PURE__ */ new Map();
  for (const f of files) {
    const cut = f.indexOf("/"), top = cut < 0 ? f : f.slice(0, cut + 1);
    n.set(top, (n.get(top) ?? 0) + 1);
  }
  return [...n].flatMap(([top, count]) => !top.endsWith("/") ? [top] : count <= 5 ? files.filter((f) => f.startsWith(top)) : [`${top} (${count} files${notable(files.filter((f) => f.startsWith(top)))})`]);
}
var notable = (files) => {
  const hits = files.filter((f) => /(?:^|\/)(?:\.env[^/]*|[^/]*\.(?:key|pem|p12|pfx|local)|[^/]*(?:secret|credential)[^/]*)$/i.test(f));
  return hits.length ? `, with ${some(hits)}` : "";
};
var planMark = (p) => createHash("sha256").update(JSON.stringify([p.branch, p.at, p.refusals, p.ignored, p.records.map((r) => [r.path, r.state, digest(r.data)])])).digest("hex");
var digest = (data) => createHash("sha256").update(data).digest("hex");
var WORKTREE_RECORDS = "hunch-worktree-records";
var savedDir = (root) => {
  const common = gitDirs(root)?.common ?? resolve2(root, git(root, "rev-parse", "--git-common-dir").toString("utf8").trim());
  return join(common, WORKTREE_RECORDS);
};
var idOf = (r) => createHash("sha256").update(JSON.stringify([r.path, r.state, r.branch, r.at, digest(r.data)])).digest("hex").slice(0, 16);
function readSaved(file) {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const str = (k) => {
      if (typeof raw[k] !== "string") throw new Error(k);
      return raw[k];
    };
    const data = Buffer.from(str("data"), "base64"), state = str("state");
    if (!["new", "changed", "deleted"].includes(state) || digest(data) !== str("sha256")) return null;
    return { id: basename(file, ".json"), path: str("path"), state, branch: str("branch"), at: str("at"), worktree: str("worktree"), saved: Number(raw.saved) || 0, data };
  } catch {
    return null;
  }
}
function save(plan, r) {
  const base = { path: r.path, state: r.state, branch: plan.branch, at: plan.at, data: r.data };
  const id = idOf(base), dir = savedDir(plan.root), file = join(dir, `${id}.json`);
  const good = () => {
    const s = readSaved(file);
    return !!s && s.path === r.path && s.state === r.state && s.data.equals(r.data);
  };
  if (good()) return;
  mkdirSync(dir, { recursive: true, mode: 448 });
  withoutCaptureLog(() => writeFileAtomic(file, `${JSON.stringify({ ...base, worktree: plan.home, saved: Date.now(), sha256: digest(r.data), data: r.data.toString("base64"), text: r.data.toString("utf8") }, null, 1)}
`));
  if (!good()) throw new Error(`the copy of ${r.path} does not read back as it was written`);
}
function savedRecords(root) {
  const dir = savedDir(root), records = [], unreadable = [];
  let names = [];
  try {
    names = readdirSync2(dir).filter((n) => n.endsWith(".json"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const n of names) {
    const r = readSaved(join(dir, n));
    if (r) records.push(r);
    else unreadable.push(join(dir, n));
  }
  return { records: records.sort((a, b) => b.saved - a.saved || (a.path < b.path ? -1 : 1)), unreadable };
}
function restoreSaved(root, r) {
  if (r.state === "deleted") throw new WorktreeStays(`${r.path} was deleted in that worktree; there is no file to bring back.`);
  const top = git(root, "rev-parse", "--show-toplevel").toString("utf8").trim(), file = join(top, r.path);
  if (!r.path || r.path.split("/").some((p) => p === ".." || p === ".git") || isAbsolute2(r.path)) throw new WorktreeStays(`${r.path} is not a path in this repository`);
  mkdirSync(dirname2(file), { recursive: true });
  if (!within(realpathSync2.native(dirname2(file)), realpathSync2.native(top))) throw new WorktreeStays(`${r.path} leads out of this checkout`);
  const here = () => same(readOr(file), r.data);
  if (here()) return "already-here";
  if (existsSync(file) || !writeFileAtomicIfAbsent(file, r.data)) throw new WorktreeStays(`${r.path} is here in another version, so it was left alone. To see the saved one: hunch worktree records --show ${r.id}`);
  if (!here()) throw new Error(`${r.path} does not read back as it was written`);
  return "written";
}
function forgetSaved(root, id) {
  rmSync(join(savedDir(root), `${id}.json`));
}
var taken = 0;
function takeIf(file, expected) {
  const aside = `${file}.hunch-taken-${process.pid}-${taken++}`;
  try {
    renameSync(file, aside);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  if (readOr(aside)?.equals(expected)) {
    rmSync(aside);
    return true;
  }
  try {
    linkSync(aside, file);
  } catch {
    throw new Error(`${file} was written twice in the meantime; one version is now ${aside}`);
  }
  rmSync(aside);
  return false;
}
function rename(root, from, to, tries) {
  for (; ; ) {
    if (existsSync(to)) throw new Error(`${to} is there already`);
    try {
      git(root, "worktree", "move", "--", from, to);
      return;
    } catch (error) {
      if (--tries <= 0 || !registered(root, from)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}
function removeWorktree(plan, step = () => {
}) {
  const { root, home } = plan, aside = `${home}${LEAVING}`;
  if (plan.refusals.length) throw new WorktreeStays(plan.refusals.join("; "));
  try {
    for (const r of plan.records) save(plan, r);
  } catch (error) {
    throw new WorktreeStays(`the records could not be copied (${said(error)}). Nothing was deleted.`);
  }
  step("copied", plan.worktree);
  if (planMark(planRemoval(root, plan.worktree)) !== planMark(plan)) throw new WorktreeStays("something in it changed in the meantime. Nothing was deleted; run the command again to see it as it is now.");
  if (!samePath(plan.worktree, aside)) {
    try {
      rename(root, plan.worktree, aside, 3);
    } catch (error) {
      throw new WorktreeStays(`it could not be set aside, most likely because a program has something in it open: ${said(error)}. Nothing was deleted. Close that program and run the command again.`);
    }
  }
  const out = [];
  const stays = (why) => {
    const newer = [], failed = [];
    for (const { r, left } of out) {
      const file = join(aside, r.path), was = r.state === "deleted" ? null : r.data;
      try {
        const now = readOr(file);
        if (same(now, was)) continue;
        if (!same(now, left) || left && !takeIf(file, left)) {
          newer.push(r.path);
          continue;
        }
        if (!was) continue;
        mkdirSync(dirname2(file), { recursive: true });
        if (!withoutCaptureLog(() => writeFileAtomicIfAbsent(file, was))) newer.push(r.path);
      } catch {
        failed.push(r.path);
      }
    }
    let where = "";
    try {
      rename(root, aside, home, 20);
    } catch (error) {
      where = ` It is now at ${aside} and could not get its name back (${said(error)}).${existsSync(home) ? ` Something was written to ${home} in the meantime; it was left alone.` : ""}`;
    }
    return new WorktreeStays(`${why}. The worktree stays.${where}` + (newer.length ? ` ${some(newer)} was written again in the meantime, and that version was left as it is. The one before it is saved: hunch worktree records.` : "") + (failed.length ? ` ${some(failed)} could not be put back. The copy is safe: hunch worktree records.` : "") + (out.length && !newer.length && !failed.length ? " Its records are back in place." : ""));
  };
  try {
    step("moved", aside);
    if (planMark(planRemoval(root, aside)) !== planMark(plan)) throw new Error("something in it changed in the meantime");
    for (const r of plan.records) {
      const file = join(aside, r.path);
      if (r.state !== "deleted") {
        if (!takeIf(file, r.data)) throw new Error(`${r.path} changed in the meantime`);
        out.push({ r, left: null });
      } else if (readOr(file)) throw new Error(`${r.path} was written again in the meantime`);
      if (r.state === "new") {
        if (!r.ignored) git(aside, "rm", "-q", "--cached", "--ignore-unmatch", "--", r.path);
      } else {
        git(aside, "restore", "--source=HEAD", "--staged", "--worktree", "--", r.path);
        const left = readOr(file);
        if (r.state === "deleted") out.push({ r, left });
        else out.at(-1).left = left;
      }
      step("one-out", aside);
    }
    for (const file of planRemoval(root, aside).derived) {
      const data = readOr(join(aside, file));
      if (data && (isCache(file) || rebuilt(inHunch(file), data)) && !takeIf(join(aside, file), data)) throw new Error(`${file} changed in the meantime`);
    }
    step("cleared", aside);
    const now = planRemoval(root, aside);
    const more = [...now.records.map((r) => r.path), ...now.refusals, ...now.ignored.filter((f) => !plan.ignored.includes(f))];
    if (more.length) throw new Error(`something new is there: ${some(more)}`);
    step("before-git", aside);
    if (existsSync(home)) throw new Error(`something was written to ${home} in the meantime`);
  } catch (error) {
    throw stays(said(error));
  }
  try {
    git(root, "worktree", "remove", "--", aside);
  } catch (error) {
    if (registered(root, aside)) throw stays(`git did not remove it: ${said(error)}`);
    throw new WorktreeStays(`git removed the worktree, but not all of its folder: ${said(error)}. What is left in ${aside} can be deleted once no program uses it.${plan.records.length ? " Its records are safe: hunch worktree records" : ""}`);
  }
}
var said = (error) => {
  const e = error;
  return (e.stderr?.toString("utf8").trim() || e.message || String(error)).replace(/^(?:fatal|error): /, "").replace(/\s*\n\s*/g, "; ").replace(/\.$/, "");
};

export {
  outwardLinks,
  unlinkHint,
  WorktreeStays,
  planRemoval,
  installFolders,
  grouped,
  WORKTREE_RECORDS,
  savedRecords,
  restoreSaved,
  forgetSaved,
  removeWorktree
};
