/** A sparse checkout that leaves the memory's folder out: the memory is there, only not on this disk.
 *  Nothing may be set up over it, or an empty memory would replace the team's with the next commit. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { foreignRepoEnv } from "../extractors/git.js";

const git = (root: string, args: string[], timeout = 10_000) =>
  spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout, windowsHide: true, env: foreignRepoEnv(process.env) });
/** The memory's folder, and those of the assistants, which hold the hooks. */
const FOLDERS = [".hunch", ".claude", ".codex", ".cursor", ".agents", ".windsurf", ".vscode"];

/** Git keeps a list for every checkout that was ever sparse: without it there is nothing to ask Git. */
function hasSparseList(root: string): boolean {
  for (let at = resolve(root); ; at = dirname(at)) {
    const dot = join(at, ".git");
    if (existsSync(dot)) {
      try {
        const dir = statSync(dot).isDirectory() ? dot : resolve(at, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dot, "utf8"))![1]!);
        return existsSync(join(dir, "info", "sparse-checkout"));
      } catch { return false; }
    }
    if (dirname(at) === at) return false;
  }
}

/** The folders Hunch needs that this sparse checkout leaves out; none when the memory itself is here. */
export function foldersLeftOut(root: string): string[] {
  if (!hasSparseList(root) || git(root, ["config", "--bool", "core.sparseCheckout"]).stdout?.trim() !== "true") return [];
  const listed = git(root, ["ls-files", "-t", "-z", "--", ...FOLDERS]).stdout ?? "";
  const out = new Set(listed.split("\0").filter((l) => l.startsWith("S ")).map((l) => l.slice(2).split("/")[0]!));
  return out.has(".hunch") ? FOLDERS.filter((f) => out.has(f)) : [];
}

const isCone = (root: string): boolean => git(root, ["config", "--bool", "core.sparseCheckoutCone"]).stdout?.trim() === "true";
const addArgs = (root: string, folders: readonly string[]): string[] => ["sparse-checkout", "add", ...folders.map((f) => (isCone(root) ? f : `/${f}/`))];

/** One line for whoever asks, or "" when nothing is left out. */
export function leftOutLine(root: string): string {
  const folders = foldersLeftOut(root);
  return folders.length ? `This project has a Hunch memory, but your sparse checkout leaves it out. To bring it in: git ${addArgs(root, folders).join(" ")}` : "";
}

/** Brings them in with Git's own command, which never overwrites a file. False when that didn't work. */
export function bringLeftOut(root: string, folders: readonly string[]): boolean {
  const r = git(root, addArgs(root, folders), 120_000);
  return r.status === 0 && !foldersLeftOut(root).length;
}
