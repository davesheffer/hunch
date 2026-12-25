/** What is checked out, read from Git's own files: every hook and every store read asks, and a
 *  process for it would cost more than the answer. Git itself is asked where the files can't say
 *  (another ref storage). */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface Head { branch: string; sha: string }
const SHA = /^[0-9a-f]{40,64}$/;

function ask(root: string, ...args: string[]): string {
  try { return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5_000 }).trim(); } catch { return ""; }
}

/** This checkout's git directory and the one its worktrees share. */
export function gitDirs(root: string): { own: string; common: string } | null {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const dot = join(dir, ".git");
    let own = "";
    try { own = resolve(dir, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dot, "utf8"))![1]!); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "EISDIR") own = dot; }
    if (own) {
      let common = own;
      try { common = resolve(own, readFileSync(join(own, "commondir"), "utf8").trim()); } catch { /* the main checkout */ }
      return { own, common };
    }
    if (dirname(dir) === dir) return null;
  }
}

/** The commit a full ref name points at, or "" when there is no such ref. */
function refSha(common: string, ref: string): string {
  try { const sha = readFileSync(join(common, ref), "utf8").trim(); if (SHA.test(sha)) return sha; } catch { /* packed, or none */ }
  try { return new RegExp(`^([0-9a-f]{40,64}) ${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").exec(readFileSync(join(common, "packed-refs"), "utf8"))?.[1] ?? ""; } catch { return ""; }
}

/** The checked-out branch ("" when detached) and commit ("" before the first one). */
export function headOf(root: string): Head {
  const dirs = gitDirs(root);
  if (!dirs) return { branch: "", sha: "" };
  let raw = "";
  try { raw = readFileSync(join(dirs.own, "HEAD"), "utf8").trim(); } catch { /* ask */ }
  if (SHA.test(raw)) return { branch: "", sha: raw };
  const ref = raw.startsWith("ref: refs/heads/") ? raw.slice(5) : "";
  if (!ref || ref === "refs/heads/.invalid") return { branch: ask(root, "symbolic-ref", "-q", "--short", "HEAD"), sha: ask(root, "rev-parse", "-q", "--verify", "HEAD") };
  return { branch: ref.slice("refs/heads/".length), sha: refSha(dirs.common, ref) };
}

/** Where a local branch points, or "" when it is gone. */
export function branchTip(root: string, branch: string): string {
  const dirs = branch ? gitDirs(root) : null;
  return dirs ? refSha(dirs.common, `refs/heads/${branch}`) : "";
}
