/**
 * Whether Hunch was set up in a checkout, the one rule every git hook starts with.
 *
 * Git hooks belong to the clone, or with `core.hooksPath` to every repository of the machine, while
 * Hunch belongs to a branch. So a hook also fires where nobody set Hunch up, and there it must do
 * nothing. `.hunch/` itself proves nothing: ignored files (the index, caches) stay behind in it when
 * a branch without Hunch is checked out. The files below are committed and leave with the branch.
 * A private or shared overlay counts wherever the clone registered it (integrations/worktree.ts),
 * also on a branch that has no `.hunch/`.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { checkoutCommonDir } from "../extractors/git.js";

const SET_UP_FILES = ["manifest.json", "config.json", "team.json"];

/** The committed part of the rule: this branch, as checked out here, has Hunch. */
export function branchHasHunch(root: string): boolean {
  return SET_UP_FILES.some((file) => existsSync(join(root, ".hunch", file)));
}

export function isSetUpHere(root: string): boolean {
  if (process.env.HUNCH_PRIVATE_DIR?.trim() || branchHasHunch(root)) return true;
  const common = checkoutCommonDir(root);
  return !!common && existsSync(join(common, "hunch", "local.json"));
}

/** The same rule as a shell condition for the hook files, which git runs at the top of the work tree.
 *  Built-in tests only; a linked worktree without `.hunch/` asks git once where the clone is. */
export const SET_UP_HERE_SH = "{ "
  + [...SET_UP_FILES.map((file) => `[ -f .hunch/${file} ]`), '[ -n "$HUNCH_PRIVATE_DIR" ]', "[ -f .git/hunch/local.json ]"].join(" || ")
  + ' || { [ -f .git ] && [ -f "$(git rev-parse --git-common-dir 2>/dev/null)/hunch/local.json" ]; }; }';
