/** Filesystem layout for the Hunch (DESIGN.md §6 folder structure). */
import { join } from "node:path";
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { inEveryFolder } from "./glob.js";

export const HUNCH_DIR = ".hunch";

/** Repo-relative path of the committed Claude Code hook launcher (src/integrations/hookLauncher.ts);
 *  here so the indexer can skip it without importing integrations. */
export const HOOK_LAUNCHER_FILE = ".claude/hunch-hook-launch.cjs";

/** Convert a user- or agent-supplied path/target to forward-slash form. Hunch
 *  stores every path with "/" (git emits it on every OS), so a Windows-style
 *  backslash path would otherwise never match the stored form. Harmless on
 *  symbol names, which carry no backslashes. It does NOT make a path
 *  repo-relative: an absolute path only has its separators flipped and is left
 *  unchanged otherwise; use `repoRelativeTarget` for that.
 *
 *  Inherently ambiguous for a string like `docs/notes\notes.md`: it could be a
 *  Windows-style path with a literal separator, or a POSIX path whose filename
 *  legitimately contains a backslash BYTE (illegal on Windows, legal on
 *  POSIX/git) — the string alone can't say which, and this function always
 *  assumes the former. A caller that can check the filesystem/git history and
 *  needs the correct answer for a real file should decide from that evidence
 *  instead of trusting this blindly. */
export function toPosixTarget(target: string): string {
  return target.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** A repo-relative path or glob safe to store as a file link / scope, or null: refuses
 *  empty, absolute (POSIX or drive-letter), `..`-escaping, NUL-bearing, oversized, and
 *  `private:` references. Backslashes are flipped and a leading "./" dropped. */
export function safeRepoScope(value: string): string | null {
  const normalized = toPosixTarget(value.trim());
  if (!normalized || normalized.length > 1_024 || normalized.includes("\0")
    || isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized)
    || normalized === ".." || normalized.startsWith("../") || normalized.includes("/../")
    || normalized.startsWith("private:")) return null;
  return normalized.replace(/^\.\//, "");
}

/** An entry of a rule's scope: like `safeRepoScope`, with a "!" in front of one that takes files out. */
export function safeScopeEntry(value: string): string | null {
  const text = value.trim();
  if (!text.startsWith("!")) { const scope = safeRepoScope(text); return scope && inEveryFolder(scope); }
  const rest = safeRepoScope(text.slice(1));
  return rest && !rest.startsWith("!") ? inEveryFolder(`!${rest}`) : null;
}

/** Canonical real path of `p`, tolerant of paths that do not exist yet (a file
 *  about to be written, a glob with non-literal segments): the longest existing
 *  ancestor is resolved through the native realpath and the missing trailing
 *  segments are re-appended unchanged. Terminates at the filesystem root,
 *  is idempotent on a resolved path and never throws for a missing one. */
export function realpathNorm(p: string): string {
  const tail: string[] = [];
  let cur = p;
  for (;;) {
    try {
      const real = realpathSync.native(cur);
      return tail.length ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return p;
      tail.push(basename(cur));
      cur = parent;
    }
  }
}

/** The one spelling to compare a directory or file by, or to key anything on it: absolute,
 *  links resolved, and as the disk writes it. The assistant, the shell and Git spell one
 *  folder differently (`c:\` and `C:/`, `RUNNER~1` and `runneradmin`, `/var` and
 *  `/private/var`), and Node's plain realpathSync keeps the drive letter, letter case and
 *  short names it was given. A path that is gone still compares equal to itself. */
export function samePlace(p: string): string {
  return realpathNorm(resolve(p));
}

/** Rewrite an ABSOLUTE `target` to repo-relative forward-slash form when it lies
 *  inside `root`. Stored Hunch paths are always repo-relative, so an absolute
 *  path lifted from an edit payload otherwise matches nothing (issue #296).
 *  Both ends go through `realpathNorm`, so a symlinked root (macOS /var vs
 *  /private/var, /tmp, a symlinked home) cancels out (dec_e0a36efbf5). Anything
 *  with no safe repo-relative form (the root itself, an escape, a drive-letter
 *  remainder) is returned in its normalized form unchanged. */
export function repoRelativeTarget(target: string, root: string): string {
  const norm = toPosixTarget(target);
  if (!isAbsolute(norm) && !/^[A-Za-z]:/.test(norm)) return norm;
  const rel = relative(realpathNorm(toPosixTarget(root)), realpathNorm(norm)).replace(/\\/g, "/");
  if (rel === "" || rel === ".." || rel.startsWith("../") || isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return norm;
  return rel;
}

/** File links as a record stores them: repo-relative, once each. A path outside the repository
 *  names nothing here and would put a local path into git, so it is left out. */
export function repoFiles(files: readonly string[], root: string): string[] {
  const rel = files.map((f) => inEveryFolder(repoRelativeTarget(f.trim(), root)));
  return [...new Set(rel)].filter((f) => f && !isAbsolute(f) && !/^[A-Za-z]:/.test(f) && !f.split("/").includes(".."));
}

/** True when `target` (already repo-relative POSIX form) names a regular FILE
 *  that really exists inside `root`. The LAST-RESORT half of the "is this a real
 *  path" question: `isIndexedPath` answers it from graph data alone, but a real
 *  working-tree file with zero tree-sitter symbols and no covering component
 *  glob is invisible to it, so it fell through to the suffix tier and leaked an
 *  unrelated same-basename file's records (issue #334). Callers consult the
 *  index FIRST and only fall back here, so a deleted-but-still-indexed path and
 *  a time-travel (`asOf`) query keep answering exactly as before.
 *
 *  Deliberately narrow: an absolute path (or a Windows drive letter) and any
 *  target escaping `root` via ".." are rejected rather than resolved — the
 *  caller has already run `repoRelativeTarget`, so anything still absolute is
 *  outside the repo. A DIRECTORY is false: directory targets must keep flowing
 *  to `structure()`'s dir tier. Any fs error (missing, EACCES, ...) → false.
 *
 *  Containment is checked twice: lexically, then again on the REALPATHS. `statSync`
 *  follows symlinks, so an in-repo `link -> /outside` would otherwise make
 *  `isRepoFile(root, "link/secret.ts")` true and turn this into a one-bit existence
 *  oracle for paths outside the repo. A symlinked file pointing at another file
 *  INSIDE the repo stays true. */
export function isRepoFile(root: string, target: string): boolean {
  const t = toPosixTarget(target);
  if (!t || isAbsolute(t) || /^[a-zA-Z]:/.test(t)) return false;
  const abs = resolve(root, t);
  const rel = relative(resolve(root), abs);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  try {
    if (!statSync(abs).isFile()) return false;
    const realRel = relative(realpathNorm(resolve(root)), realpathSync.native(abs));
    return !!realRel && realRel !== ".." && !realRel.startsWith(`..${sep}`) && !isAbsolute(realRel);
  } catch {
    return false;
  }
}

export interface HunchPaths {
  /** Repo root (where .hunch/ lives). */
  root: string;
  hunch: string;
  sqlite: string;
  /** `.hunch/manifest.json` — records the on-disk schema version. */
  manifest: string;
  /** `.hunch/config.json` — user runtime config (firmness, etc.). */
  config: string;
  dir(kind: string): string;
}

export function hunchPaths(root: string): HunchPaths {
  const hunch = join(root, HUNCH_DIR);
  return {
    root,
    hunch,
    sqlite: join(hunch, "hunch.sqlite"),
    manifest: join(hunch, "manifest.json"),
    config: join(hunch, "config.json"),
    dir: (kind: string) => join(hunch, kind),
  };
}

/** Build paths for a hunch-layout directory given DIRECTLY — i.e. `hunchDir` IS
 *  the dir holding the kind subdirs (decisions/, bugs/, …). Used for an external
 *  PRIVATE overlay store (HUNCH_PRIVATE_DIR), which lives in a separate repo the
 *  user controls rather than under the current repo's `.hunch/`. */
export function hunchPathsForDir(hunchDir: string): HunchPaths {
  const lexical = resolve(hunchDir);
  // An explicitly configured PRIVATE overlay may intentionally be a
  // final-component symlink to a distinct physical repository. Resolve that
  // user-selected root before handing it to JsonStore; public hunchPaths()
  // deliberately does not do this, so a committed public `.hunch` symlink and
  // every kind/record symlink remain fail-closed.
  let hunch = lexical;
  try {
    if (statSync(lexical).isDirectory()) hunch = realpathSync(lexical);
  } catch { /* missing overlay root is created at the lexical location */ }
  return {
    root: dirname(hunch),
    hunch,
    sqlite: join(hunch, "hunch.sqlite"),
    manifest: join(hunch, "manifest.json"),
    config: join(hunch, "config.json"),
    dir: (kind: string) => join(hunch, kind),
  };
}

/** Walk up from `start` to the nearest dir containing a .hunch/ dir OR a .git
 *  (repo boundary), else `start`. Lets `hunch` run from subdirs. A `.git`
 *  WITHOUT `.hunch` stops the walk: an ancestor `.hunch` above the repo
 *  boundary belongs to some other scope (e.g. a stray ~/.hunch) and must never
 *  hijack a fresh repo — init would scaffold, index, and scan OUTSIDE the repo. */
export function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** ~/.hunch with a person token and no memory (`hunch person-token init`): the home folder is no project
 *  for it, or `hunch init` in a new folder below would set up every assistant of the whole account. */
const onlyPersonToken = (dir: string): boolean =>
  existsSync(join(dir, HUNCH_DIR, "person-token.json")) && !["config.json", "manifest.json"].some((f) => existsSync(join(dir, HUNCH_DIR, f)));

export function findRoot(start: string = process.cwd()): string {
  let cur = resolve(start);
  for (;;) {
    if (isDir(join(cur, HUNCH_DIR)) && !onlyPersonToken(cur)) return cur; // a `.hunch` regular file is not a root
    if (existsSync(join(cur, ".git"))) return cur; // repo boundary — .git file (worktree) counts
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return resolve(start);
}
