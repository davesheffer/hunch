/**
 * "Work privately": while it is on in a clone, every new record stays on this machine, whatever
 * the repository's memory setup is. Shared is the default; a person asks for private.
 *
 * The records and the switch live in Git's own directory (`<git common dir>/hunch/personal`):
 * no commit, clone or push can carry them, `git clean` and removing a worktree leave them alone,
 * and every worktree of the clone agrees. Outside Git they fall back to `.hunch/local`, which
 * ignores itself. A clone cannot arrive with the switch on.
 *
 * Paths come from the filesystem alone, because every store open and every hook asks.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import type { EntityKind } from "../core/types.js";

/** Kinds that carry someone's words or work. The rest is derived from code, or is partner state. */
const PERSONAL_KINDS: ReadonlySet<string> = new Set<string>(["decisions", "bugs", "constraints", "runbooks", "findings", "tasks", "thoughts"]);
export const isPersonalKind = (kind: EntityKind | null): boolean => !!kind && PERSONAL_KINDS.has(kind);

const SWITCH = "working-privately.json";

/** The clone's common Git directory, read from the nearest `.git`; null outside Git. */
function commonDir(root: string): string | null {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const dotGit = join(dir, ".git");
    try {
      let own = dotGit;
      if (!statSync(dotGit).isDirectory()) {
        const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
        if (!named) return null;
        own = resolve(dir, named);
      }
      own = realpathSync(own);
      const shared = join(own, "commondir");
      return existsSync(shared) ? realpathSync(resolve(own, readFileSync(shared, "utf8").trim())) : own;
    } catch (e) {
      if (!["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "") || existsSync(dotGit)) return null;
    }
    if (dirname(dir) === dir) return null;
  }
}

/** The directory whose `.hunch` holds this person's private records. */
export function personalDir(root: string): string {
  const common = commonDir(root);
  return common ? join(common, "hunch", "personal") : join(resolve(root), ".hunch", "local", "personal");
}

export function workingPrivately(dir: string): boolean {
  return existsSync(join(dir, SWITCH));
}

/** Since when, or null when the switch is off. */
export function privateSince(dir: string): string | null {
  try { return String((JSON.parse(readFileSync(join(dir, SWITCH), "utf8")) as { since?: unknown }).since ?? ""); }
  catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : ""; }
}

export function startWorkingPrivately(root: string, now = new Date()): void {
  const dir = personalDir(root);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Only the fallback sits in the checkout, where a later `git init` could pick it up.
  if (dir.startsWith(join(resolve(root), ".hunch"))) writeFileSync(join(resolve(root), ".hunch", "local", ".gitignore"), "*\n");
  if (!workingPrivately(dir)) writeFileAtomic(join(dir, SWITCH), `${JSON.stringify({ since: now.toISOString() })}\n`);
}

/** From here on new records follow the repository's memory setup again. What was kept stays kept. */
export function stopWorkingPrivately(root: string): void {
  rmSync(join(personalDir(root), SWITCH), { force: true });
}

const KIND_OF: Readonly<Record<string, EntityKind>> = { dec: "decisions", bug: "bugs", con: "constraints", fnd: "findings", rb: "runbooks", tht: "thoughts" };
export const KEPT_HERE = "kept on this machine only";

/** What the assistant is told at session start while the switch is on. */
export const PRIVATE_SESSION_LINE = "Hunch: this clone is working privately. What you record stays on this machine and the team does not see it. Don't put it in commits, PRs or shared docs. Only the user can switch back.";

/** The label for an answer that names something private, or "": every surface that hands records
 *  to an assistant ends with it, so none has to know which record came from where. */
export function privateNote(root: string, text: string): string {
  if (!text || text.includes(KEPT_HERE)) return "";
  const records = join(personalDir(root), ".hunch");
  if (!existsSync(records)) return "";
  const own = [...new Set(text.match(/\b(?:dec|bug|con|fnd|rb|tht)_[A-Za-z0-9_]+/g) ?? [])]
    .filter((id) => existsSync(join(records, KIND_OF[id.slice(0, id.indexOf("_"))]!, `${id}.json`)));
  return own.length ? `Private to this user, ${KEPT_HERE}: ${own.join(", ")}. The team can't see ${own.length === 1 ? "it" : "them"}; keep the content out of commits, PRs and shared records.` : "";
}
