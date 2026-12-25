/**
 * Worktree wiring — make a repo's private-overlay memory seamless across every git
 * worktree (v0.32+). A worktree's gitignored `.hunch/local.json` pointer doesn't exist
 * in a fresh checkout, so we register the overlay at the SHARED git common dir
 * (`git rev-parse --git-common-dir`), which every linked worktree resolves identically.
 */
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkoutCommonDir, claimSeparateGitDir } from "../extractors/git.js";
import { readConfig } from "../core/config.js";
import { writeFileAtomic } from "../core/io.js";
import { hunchPaths } from "../core/paths.js";

/** Register the resolved private overlay at the shared git common dir, so every worktree
 *  of this repo auto-discovers the same memory. Idempotent (writes only when missing or
 *  changed). Stored ABSOLUTE — a worktree resolves relative paths from its OWN root.
 *  Carries the overlay MODE so every worktree routes captures identically (shared =
 *  unified store, private = split). Returns true once the shared pointer is in place
 *  (memory is worktree-shared), false when there's no overlay configured or no git
 *  common dir. Reused by `init`/`worktree`/`private`/`shared`, which pass
 *  `claimSeparateGitDirLayout` (see claimSeparateGitDir). */
export function ensureSharedOverlayPointer(root: string, overlayDir: string | undefined, autoCommit: boolean, mode: "private" | "shared" = "private", claimSeparateGitDirLayout = false): boolean {
  // Only an explicit setup command the user ran in this checkout may claim a
  // `git init --separate-git-dir` layout — never a store open or team auto-wiring.
  const common = overlayDir ? checkoutCommonDir(root) || (claimSeparateGitDirLayout ? claimSeparateGitDir(root) : "") : "";
  if (!common || !overlayDir) return false;
  const file = join(common, "hunch", "local.json");
  try {
    const now = existsSync(file) ? readFileSync(file, "utf8") : "";
    const memory = rememberedMemory(root, now);
    const want = JSON.stringify({ privateDir: resolve(overlayDir), autoCommit, mode, ...(memory ? { memory } : {}) }, null, 2) + "\n";
    if (now !== want) {
      mkdirSync(join(common, "hunch"), { recursive: true });
      writeFileAtomic(file, want);
    }
    return true;
  } catch {
    return false;
  }
}

/** The memory policy this clone keeps for branches from before it was committed: without it, saving on
 *  an older branch would put new records back into the code repository. A branch that says
 *  `"memory": { "home": "repo" }` goes back on purpose. */
function rememberedMemory(root: string, pointer: string): object | undefined {
  const here = readConfig(hunchPaths(root)).memory;
  if (here) return here.home === "overlay" ? { home: "overlay", ...(here.public_kinds ? { public_kinds: here.public_kinds } : {}) } : undefined;
  try { return (JSON.parse(pointer) as { memory?: object }).memory; } catch { return undefined; }
}
