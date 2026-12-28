/**
 * `hunch worktree remove`: take a linked worktree away without losing memory that no commit has.
 *
 * Git refuses to remove a worktree with untracked files, and deletes ignored ones without a word.
 * Here every record goes to Git's common folder first, is read back and compared, and only then
 * leaves the worktree. Before anything is deleted the worktree gets another name (`git worktree
 * move`), so what a program writes to the path it knows lands beside it and not in what git deletes.
 * Git does the removing, never with --force. Nothing here runs by itself, and
 * whatever goes wrong leaves the worktree where it is.
 *
 * The copies have a folder of their own, apart from `hunch/kept`: they are not the clone's running
 * copy of its records but what one removed checkout had, in every version, until a person drops it.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { withoutCaptureLog, writeFileAtomic, writeFileAtomicIfAbsent } from "../core/io.js";
import { outwardLinks, unlinkHint } from "../core/worktreeHazards.js";
import { gitDirs, headOf } from "../extractors/headfile.js";
import { foreignRepoEnv, gitHeadUnsettled, isGroundingPath, onlyHunchBlockDiffers } from "../extractors/git.js";
import { isExtractorEdge } from "../extractors/indexer.js";
import type { Edge } from "../core/types.js";

/** What the file was in the worktree: Git had none, had another version, or had one that was deleted there. */
export type SavedState = "new" | "changed" | "deleted";
export interface SavedRecord {
  id: string;
  /** From the top of the repository, with forward slashes. */
  path: string;
  state: SavedState;
  branch: string;
  at: string;
  worktree: string;
  /** When, in ms. */
  saved: number;
  data: Buffer;
}
interface Loose { path: string; state: SavedState; data: Buffer; ignored: boolean }
export interface RemovalPlan {
  root: string;
  /** Where it is now, and the path it is known by: they differ after a removal that was cut short. */
  worktree: string;
  home: string;
  branch: string;
  at: string;
  refusals: string[];
  records: Loose[];
  /** What Hunch builds again and no ignore line covers: git would refuse over it. */
  derived: string[];
  /** Ignored files that are not Hunch's; git deletes them with the worktree. */
  ignored: string[];
  /** Those of them in a folder named node_modules: an install brings them back. */
  installed: string[];
}
/** Why the worktree stays. What it says is all the person needs. */
export class WorktreeStays extends Error {}

const git = (cwd: string, ...args: string[]): Buffer =>
  execFileSync("git", ["--literal-pathspecs", "-c", "core.quotePath=false", "-c", "status.showUntrackedFiles=normal", ...args], { cwd, env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1024 * 1024 * 1024, windowsHide: true });
const nul = (out: Buffer): string[] => out.toString("utf8").split("\0").filter(Boolean);
const samePath = (a: string, b: string): boolean => {
  const real = (p: string): string => { let r = resolve(p); try { r = realpathSync.native(p); } catch { /* as given */ } return process.platform === "win32" ? r.toLowerCase() : r; };
  return real(a) === real(b);
};
const within = (inner: string, outer: string): boolean => { const r = relative(outer, inner); return r === "" || (r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r)); };
/** The file's bytes, or null when there is none. Anything else that keeps it from being read throws: a
 *  record nobody could read must never pass for one that was deleted. */
function readOr(file: string): Buffer | null {
  let stat;
  try { stat = lstatSync(file); }
  catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
  if (!stat.isFile()) throw new Error(`${file} is not a plain file`);
  return readFileSync(file);
}
const same = (a: Buffer | null, b: Buffer | null): boolean => (a && b ? a.equals(b) : a === b);

/** The part of a path below its `.hunch/`, or null when it is not in one. */
function inHunch(path: string): string | null {
  const parts = path.split("/"), at = parts.indexOf(".hunch");
  return at < 0 || parts.slice(0, at).includes("node_modules") ? null : parts.slice(at + 1).join("/");
}
/** Hunch's caches and the files it makes again by itself. Anything it does not know is not one. */
const isCache = (path: string): boolean => path.split("/").includes(".hunch-cache");
const REBUILT = /^(?:hunch\.sqlite(?:-(?:shm|wal|journal))?|write\.lock(?:\.reclaim)?|\.hunch-commit\.lock|(?:.*\/)?\.rmw-lock(?:\.reclaim)?(?:\/.*)?|symbols\/index\.json)$/;
function rebuilt(rel: string, data: Buffer | null): boolean {
  if (REBUILT.test(rel)) return true;
  if (rel !== "edges/index.json" || !data) return false;
  // A scan finds these again; the ones a person reviewed have no other source.
  try { return (JSON.parse(data.toString("utf8")) as Edge[]).every((e) => isExtractorEdge(e) || e.type === "supersedes"); } catch { return false; }
}

/** A worktree on its way out has this after its name. */
const LEAVING = ".hunch-removing";
interface Entry { path: string; locked: string | null }
function worktrees(root: string): Entry[] {
  const all: Entry[] = [];
  for (const line of git(root, "worktree", "list", "--porcelain").toString("utf8").split(/\r?\n/)) {
    if (line.startsWith("worktree ")) all.push({ path: line.slice(9), locked: null });
    else if (all.length && (line === "locked" || line.startsWith("locked "))) all.at(-1)!.locked = line.slice(7) || "no reason given";
  }
  return all;
}

/** The linked worktree at `path`, by Git's own list. */
function linkedWorktree(root: string, path: string): Entry & { home: string } {
  const all = worktrees(root);
  let at = all.findIndex((w) => samePath(w.path, path));
  if (at < 0) at = all.findIndex((w) => samePath(w.path, `${path}${LEAVING}`)); // a removal was cut short
  if (at < 0) throw new WorktreeStays(`${path} is not a worktree of this repository. \`git worktree list\` shows them.`);
  if (at === 0) throw new WorktreeStays(`${path} is the main checkout, which can't be removed as a worktree.`);
  const found = all[at]!;
  if (!existsSync(join(found.path, ".git"))) throw new WorktreeStays(`the folder of ${path} is gone already. \`git worktree prune\` clears Git's entry.`);
  return { ...found, path: resolve(found.path), home: resolve(found.path.endsWith(LEAVING) ? found.path.slice(0, -LEAVING.length) : found.path) };
}
const registered = (root: string, worktree: string): boolean => { try { return worktrees(root).some((w) => samePath(w.path, worktree)); } catch { return true; } };

/** What git would delete with the worktree and no list of files shows: links to folders outside it (on
 *  Windows git deletes what is behind them), and other repositories and worktrees inside it. */
function hidden(worktree: string, home: string): { links: string[]; repositories: string[] } {
  const repositories: string[] = [];
  // One that points at the worktree by the name it had is not a way out.
  const out = outwardLinks(worktree).filter((l) => !within(l.target, home)).map((l) => l.path), top = realpathSync.native(worktree);
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (dir !== worktree && entry.name.toLowerCase() === ".git") repositories.push(relative(worktree, dir).split(sep).join("/"));
      else if (entry.isDirectory()) { if (path !== join(worktree, ".git")) walk(path); }
      else if (entry.isSymbolicLink() && dir !== worktree) {
        try { if (statSync(path).isDirectory() && !within(realpathSync.native(path), top)) out.push(path); } catch { /* it points at nothing */ }
      }
    }
  };
  walk(worktree);
  return { links: out, repositories };
}

/** What removing the worktree would take away, and why it must not go. Only reads. */
export function planRemoval(root: string, path: string): RemovalPlan {
  try { return look(root, path); }
  catch (error) {
    if (error instanceof WorktreeStays) throw error;
    throw new WorktreeStays(`${path} can't be looked through, so nothing says what would be lost: ${said(error)}`);
  }
}
function look(root: string, path: string): RemovalPlan {
  const { path: worktree, home, locked } = linkedWorktree(root, path);
  const { branch, sha: at } = headOf(worktree);
  const refusals: string[] = [], records: Loose[] = [], derived: string[] = [], ignored: string[] = [], installed: string[] = [];
  if (locked !== null) refusals.push(`it is locked (${locked}). \`git worktree unlock\` releases it`);
  if (within(realpathSync.native(process.cwd()), realpathSync.native(worktree))) refusals.push("this command runs inside it. Run it from another checkout");
  const unsettled = gitHeadUnsettled(worktree);
  if (unsettled === "git-operation-in-progress") refusals.push("a merge, rebase or similar is in progress there");
  if (!at) refusals.push("it has no commit yet");
  else if (!branch && !git(worktree, "for-each-ref", "--count=1", "--contains", at, "refs/heads", "refs/remotes", "refs/tags").toString().trim()) refusals.push(`no branch has its commit ${at.slice(0, 8)}, which would be lost. Give it one: git -C "${worktree}" switch -c <name>`);
  if (!at) return { root, worktree, home, branch, at, refusals, records, derived, ignored, installed };

  /** `undefined`: it is there and can't be read, which is a reason to stay. */
  const read = (rel: string): Buffer | null | undefined => {
    try { return readOr(join(worktree, rel)); }
    catch (error) { const why = `${rel} can't be read (${said(error)})`; if (!refusals.includes(why)) refusals.push(why); return undefined; }
  };
  const add = (rel: string, state: SavedState, isIgnored: boolean): void => {
    const data = read(rel);
    if (data === undefined) return;
    if (!data !== (state === "deleted")) { refusals.push(`${rel} changed while it was looked at`); return; }
    records.push({ path: rel, state, data: data ?? Buffer.alloc(0), ignored: isIgnored });
  };
  // Tracked files that differ from the commit, those Git was told not to look at included.
  const changed = new Set(nul(git(worktree, "diff", "--name-only", "-z", "--no-renames", "HEAD", "--")));
  for (const row of nul(git(worktree, "ls-files", "-v", "-z"))) {
    const file = row.slice(2);
    if (!/^[a-zS] /.test(row) || changed.has(file) || !existsSync(join(worktree, file))) continue;
    const now = git(worktree, "hash-object", "--", file).toString().trim();
    if (now !== git(worktree, "rev-parse", `:${file}`).toString().trim()) refusals.push(`${file} was changed, and Git was told to overlook it`);
  }
  const staged = new Set(nul(git(worktree, "diff", "--cached", "--name-only", "-z", "--no-renames", "HEAD", "--")));
  const unstaged = new Set(nul(git(worktree, "diff", "--name-only", "-z", "--no-renames", "--")));
  const mine: string[] = [];
  for (const file of new Set([...changed, ...staged])) {
    const head = nul(git(worktree, "ls-tree", "-z", "HEAD", "--", file)).length ? git(worktree, "show", `HEAD:${file}`) : null;
    const here = read(file);
    if (here === undefined) continue;
    const ours = inHunch(file) !== null || (isGroundingPath(file) && !!head && !!here && onlyHunchBlockDiffers(head, here));
    if (!ours) { mine.push(file); continue; }
    if (staged.has(file) && unstaged.has(file)) { refusals.push(`${file} is staged in one version and changed again since`); continue; }
    add(file, here ? (head ? "changed" : "new") : "deleted", false);
  }
  if (mine.length) refusals.push(`${mine.length} file(s) have changes that are not committed: ${some(mine)}`);

  const untracked = nul(git(worktree, "ls-files", "--others", "--exclude-standard", "-z", "--"));
  const others = untracked.filter((f) => inHunch(f) === null && !isCache(f));
  if (others.length) refusals.push(`${others.length} file(s) were never committed: ${some(others)}`);
  /** Folders git lists as one entry and doesn't look into: repositories. */
  const named = new Set<string>();
  const loose = (file: string, isIgnored: boolean): void => {
    const rel = inHunch(file)!;
    if (file.endsWith("/")) { named.add(file.slice(0, -1)); return; }
    if (records.some((r) => r.path === file)) return; // told as a change
    if (!rebuilt(rel, rel === "edges/index.json" ? read(file) ?? null : null)) add(file, "new", isIgnored);
    else if (!isIgnored) derived.push(file);
  };
  for (const file of untracked) if (inHunch(file) !== null) loose(file, false); else if (isCache(file)) derived.push(file);
  for (const file of nul(git(worktree, "ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--"))) {
    if (file.split("/").includes(".hunch-private")) { if (!refusals.some((r) => r.includes(".hunch-private"))) refusals.push(`it holds a memory of its own, ${file.slice(0, file.indexOf(".hunch-private") + 14)}. Move that folder out first`); }
    else if (inHunch(file) !== null) loose(file, true);
    else if (file.endsWith("/")) named.add(file.slice(0, -1));
    else if (inNodeModules(file)) installed.push(file);
    else if (!isCache(file)) ignored.push(file);
  }
  const { links, repositories } = hidden(worktree, home);
  // What either of the two finds counts, so that nothing falls between them.
  for (const dir of new Set([...repositories, ...named])) if (!dir.split("/").includes(".hunch-private")) refusals.push(`${dir} is a Git repository of its own, or another worktree. Move it out or remove it first`);
  for (const link of links) refusals.push(`${relative(worktree, link)} is a link to a folder outside it, and git can delete what is behind it. Remove the link first: ${unlinkHint(link)}`);
  records.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { root, worktree, home, branch, at, refusals, records, derived, ignored: ignored.sort(), installed: installed.sort() };
}
const some = (files: readonly string[], n = 5): string => `${files.slice(0, n).join(", ")}${files.length > n ? ` and ${files.length - n} more` : ""}`;

const inNodeModules = (file: string): boolean => file.split("/").slice(0, -1).includes("node_modules");
/** The outermost node_modules folders these files are in, each with their number. */
export function installFolders(files: readonly string[]): string[] {
  const n = new Map<string, number>();
  for (const f of files) { const parts = f.split("/"), top = parts.slice(0, parts.indexOf("node_modules") + 1).join("/"); n.set(top, (n.get(top) ?? 0) + 1); }
  return [...n].map(([top, count]) => `${top}/ (${count} files)`);
}

/** Folders with their number of files, for a list a person can read; a file at the top by its name. */
export function grouped(files: readonly string[]): string[] {
  const n = new Map<string, number>();
  for (const f of files) { const cut = f.indexOf("/"), top = cut < 0 ? f : f.slice(0, cut + 1); n.set(top, (n.get(top) ?? 0) + 1); }
  // A folder of few files is told file by file: `.env` is no less precious in one.
  return [...n].flatMap(([top, count]) => !top.endsWith("/") ? [top] : count <= 5 ? files.filter((f) => f.startsWith(top)) : [`${top} (${count} files${notable(files.filter((f) => f.startsWith(top)))})`]);
}
const notable = (files: readonly string[]): string => {
  const hits = files.filter((f) => /(?:^|\/)(?:\.env[^/]*|[^/]*\.(?:key|pem|p12|pfx|local)|[^/]*(?:secret|credential)[^/]*)$/i.test(f));
  return hits.length ? `, with ${some(hits)}` : "";
};

/** Everything in the plan a person is asked about, so that a second look can tell whether it moved. */
export const planMark = (p: RemovalPlan): string => createHash("sha256").update(JSON.stringify([p.branch, p.at, p.refusals, p.ignored, p.records.map((r) => [r.path, r.state, digest(r.data)])])).digest("hex");
const digest = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

// ---- the copies ------------------------------------------------------------------------------
/** In Git's common folder, and not in `hunch/` there: that folder goes when Hunch is uninstalled. */
export const WORKTREE_RECORDS = "hunch-worktree-records";
const savedDir = (root: string): string => {
  // A bare repository has no `.git` to go by, so git is asked there.
  const common = gitDirs(root)?.common ?? resolve(root, git(root, "rev-parse", "--git-common-dir").toString("utf8").trim());
  return join(common, WORKTREE_RECORDS);
};
const idOf = (r: Pick<SavedRecord, "path" | "state" | "branch" | "at" | "data">): string => createHash("sha256").update(JSON.stringify([r.path, r.state, r.branch, r.at, digest(r.data)])).digest("hex").slice(0, 16);

function readSaved(file: string): SavedRecord | null {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const str = (k: string): string => { if (typeof raw[k] !== "string") throw new Error(k); return raw[k]; };
    const data = Buffer.from(str("data"), "base64"), state = str("state") as SavedState;
    if (!["new", "changed", "deleted"].includes(state) || digest(data) !== str("sha256")) return null;
    return { id: basename(file, ".json"), path: str("path"), state, branch: str("branch"), at: str("at"), worktree: str("worktree"), saved: Number(raw.saved) || 0, data };
  } catch { return null; }
}

/** Write one copy and prove it. Another version of the same record has another id, so none is ever replaced. */
function save(plan: RemovalPlan, r: Loose): void {
  const base = { path: r.path, state: r.state, branch: plan.branch, at: plan.at, data: r.data };
  const id = idOf(base), dir = savedDir(plan.root), file = join(dir, `${id}.json`);
  const good = (): boolean => { const s = readSaved(file); return !!s && s.path === r.path && s.state === r.state && s.data.equals(r.data); };
  if (good()) return;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // `text` is for a person who opens the file; `data` is what counts.
  withoutCaptureLog(() => writeFileAtomic(file, `${JSON.stringify({ ...base, worktree: plan.home, saved: Date.now(), sha256: digest(r.data), data: r.data.toString("base64"), text: r.data.toString("utf8") }, null, 1)}\n`));
  if (!good()) throw new Error(`the copy of ${r.path} does not read back as it was written`);
}

/** The copies of this repository, newest first, and the files that can't be read. */
export function savedRecords(root: string): { records: SavedRecord[]; unreadable: string[] } {
  const dir = savedDir(root), records: SavedRecord[] = [], unreadable: string[] = [];
  let names: string[] = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith(".json")); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  for (const n of names) { const r = readSaved(join(dir, n)); if (r) records.push(r); else unreadable.push(join(dir, n)); }
  return { records: records.sort((a, b) => b.saved - a.saved || (a.path < b.path ? -1 : 1)), unreadable };
}

/** Put a copy's file in this checkout. Never over another version. */
export function restoreSaved(root: string, r: SavedRecord): "written" | "already-here" {
  if (r.state === "deleted") throw new WorktreeStays(`${r.path} was deleted in that worktree; there is no file to bring back.`);
  const top = git(root, "rev-parse", "--show-toplevel").toString("utf8").trim(), file = join(top, r.path);
  if (!r.path || r.path.split("/").some((p) => p === ".." || p === ".git") || isAbsolute(r.path)) throw new WorktreeStays(`${r.path} is not a path in this repository`);
  mkdirSync(dirname(file), { recursive: true });
  if (!within(realpathSync.native(dirname(file)), realpathSync.native(top))) throw new WorktreeStays(`${r.path} leads out of this checkout`);
  const here = (): boolean => same(readOr(file), r.data);
  if (here()) return "already-here";
  if (existsSync(file) || !writeFileAtomicIfAbsent(file, r.data)) throw new WorktreeStays(`${r.path} is here in another version, so it was left alone. To see the saved one: hunch worktree records --show ${r.id}`);
  if (!here()) throw new Error(`${r.path} does not read back as it was written`);
  return "written";
}

export function forgetSaved(root: string, id: string): void { rmSync(join(savedDir(root), `${id}.json`)); }

// ---- the removal -----------------------------------------------------------------------------
/** For tests: called at each point where a process could die or something could change, with where the worktree is then. */
export type Step = (at: "copied" | "moved" | "one-out" | "cleared" | "before-git", folder: string) => void;

let taken = 0;
/** Take `file` away if it still is `expected`, and say whether it was. It is renamed first and read
 *  after, so a version written in between is put back and never deleted. */
function takeIf(file: string, expected: Buffer): boolean {
  const aside = `${file}.hunch-taken-${process.pid}-${taken++}`;
  try { renameSync(file, aside); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
  if (readOr(aside)?.equals(expected)) { rmSync(aside); return true; }
  try { linkSync(aside, file); } catch { throw new Error(`${file} was written twice in the meantime; one version is now ${aside}`); }
  rmSync(aside);
  return false;
}

/** Move the worktree to another name. Windows refuses while a program has anything in it open, and
 *  that answer comes before anything is gone; git's own removal would find out halfway through. */
function rename(root: string, from: string, to: string, tries: number): void {
  for (;;) {
    if (existsSync(to)) throw new Error(`${to} is there already`); // git would move it into that folder
    try { git(root, "worktree", "move", "--", from, to); return; }
    catch (error) {
      if (--tries <= 0 || !registered(root, from)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

/** Save, look again, clear, look again, and let git remove the worktree. Throws `WorktreeStays` when it
 *  stays: then every record is in a copy, and back in its place unless something newer is there. */
export function removeWorktree(plan: RemovalPlan, step: Step = () => {}): void {
  const { root, home } = plan, aside = `${home}${LEAVING}`;
  if (plan.refusals.length) throw new WorktreeStays(plan.refusals.join("; "));
  try { for (const r of plan.records) save(plan, r); }
  catch (error) { throw new WorktreeStays(`the records could not be copied (${said(error)}). Nothing was deleted.`); }
  step("copied", plan.worktree);
  if (planMark(planRemoval(root, plan.worktree)) !== planMark(plan)) throw new WorktreeStays("something in it changed in the meantime. Nothing was deleted; run the command again to see it as it is now.");
  if (!samePath(plan.worktree, aside)) {
    try { rename(root, plan.worktree, aside, 3); }
    catch (error) { throw new WorktreeStays(`it could not be set aside, most likely because a program has something in it open: ${said(error)}. Nothing was deleted. Close that program and run the command again.`); }
  }

  /** What this run took out, with what it left in the place of each. */
  const out: Array<{ r: Loose; left: Buffer | null }> = [];
  const stays = (why: string): WorktreeStays => {
    const newer: string[] = [], failed: string[] = [];
    for (const { r, left } of out) {
      const file = join(aside, r.path), was = r.state === "deleted" ? null : r.data;
      try {
        const now = readOr(file);
        if (same(now, was)) continue;
        // Only what this run left there may go. Anything else was written since, and is in no copy.
        if (!same(now, left) || (left && !takeIf(file, left))) { newer.push(r.path); continue; }
        if (!was) continue;
        mkdirSync(dirname(file), { recursive: true });
        if (!withoutCaptureLog(() => writeFileAtomicIfAbsent(file, was))) newer.push(r.path);
      } catch { failed.push(r.path); }
    }
    let where = "";
    try { rename(root, aside, home, 20); }
    catch (error) { where = ` It is now at ${aside} and could not get its name back (${said(error)}).${existsSync(home) ? ` Something was written to ${home} in the meantime; it was left alone.` : ""}`; }
    return new WorktreeStays(`${why}. The worktree stays.${where}`
      + (newer.length ? ` ${some(newer)} was written again in the meantime, and that version was left as it is. The one before it is saved: hunch worktree records.` : "")
      + (failed.length ? ` ${some(failed)} could not be put back. The copy is safe: hunch worktree records.` : "")
      + (out.length && !newer.length && !failed.length ? " Its records are back in place." : ""));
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
        if (!r.ignored) git(aside, "rm", "-q", "--cached", "--ignore-unmatch", "--", r.path); // it may be staged
      } else {
        git(aside, "restore", "--source=HEAD", "--staged", "--worktree", "--", r.path);
        const left = readOr(file);
        if (r.state === "deleted") out.push({ r, left });
        else out.at(-1)!.left = left;
      }
      step("one-out", aside);
    }
    for (const file of planRemoval(root, aside).derived) {
      const data = readOr(join(aside, file));
      if (data && (isCache(file) || rebuilt(inHunch(file)!, data)) && !takeIf(join(aside, file), data)) throw new Error(`${file} changed in the meantime`);
    }
    step("cleared", aside);
    const now = planRemoval(root, aside);
    const more = [...now.records.map((r) => r.path), ...now.refusals, ...now.ignored.filter((f) => !plan.ignored.includes(f))];
    if (more.length) throw new Error(`something new is there: ${some(more)}`);
    step("before-git", aside);
    if (existsSync(home)) throw new Error(`something was written to ${home} in the meantime`);
  } catch (error) { throw stays(said(error)); }
  try { git(root, "worktree", "remove", "--", aside); }
  catch (error) {
    if (registered(root, aside)) throw stays(`git did not remove it: ${said(error)}`);
    // Git clears its own entry even when a file held open keeps the folder.
    throw new WorktreeStays(`git removed the worktree, but not all of its folder: ${said(error)}. What is left in ${aside} can be deleted once no program uses it.${plan.records.length ? " Its records are safe: hunch worktree records" : ""}`);
  }
}
const said = (error: unknown): string => {
  const e = error as { stderr?: Buffer; message?: string };
  return (e.stderr?.toString("utf8").trim() || e.message || String(error)).replace(/^(?:fatal|error): /, "").replace(/\s*\n\s*/g, "; ").replace(/\.$/, "");
};
