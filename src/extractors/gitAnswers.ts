/** Answers Git gave, kept while nothing they depend on has changed. Every hook tells the decisions
 *  several times, and starting a process on Windows costs more than the answer (#794). What Git's
 *  own files say about the repository is the key, so a commit, a fetch, another branch or a staged
 *  file has it asked again. What leaves no trace there, a loose commit fetched by its id alone or pruned, is
 *  noticed at the next change. */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { gitDirs } from "./headfile.js";

/** A change this soon after another one may leave the same time on the file. */
const SETTLED_MS = 100;
const MAX_ANSWERS = 1_000;
/** These point Git at another repository, index or history than the files looked at here. */
const REDIRECTS = ["GIT_DIR", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_SHALLOW_FILE", "GIT_GRAFT_FILE", "GIT_REPLACE_REF_BASE", "GIT_NO_REPLACE_OBJECTS"];

type Answers = Map<string, unknown>;
let kept: { root: string; mark: string; answers: Answers } | null = null;
let open: { root: string; answers: Answers } | null = null;

/** The state of the repository as its files tell it; "" when they can't, or when it changed just now. */
function markOf(root: string): string {
  if (REDIRECTS.some((name) => process.env[name])) return "";
  // Git looks for the repository above the real folder, not above a link to it.
  let dirs: ReturnType<typeof gitDirs> = null;
  try { dirs = gitDirs(realpathSync.native(root)); } catch { /* no such folder */ }
  if (!dirs) return "";
  const parts = Object.entries(process.env).filter(([name]) => name.startsWith("GIT_CONFIG")).map((e) => e.join("="));
  let newest = 0;
  const look = (path: string): boolean => {
    const s = statSync(path, { throwIfNoEntry: false });
    parts.push(s ? `${s.mtimeMs}:${s.size}:${s.ino}` : "-");
    if (s) newest = Math.max(newest, s.mtimeMs);
    return !!s;
  };
  try {
    const head = readFileSync(join(dirs.own, "HEAD"), "utf8");
    parts.push(head);
    if (head.startsWith("ref: ")) look(join(dirs.common, head.slice(5).trim()));
    // Without a log of HEAD, or with refs kept another way, the files don't say enough.
    if (!look(join(dirs.own, "logs", "HEAD")) || statSync(join(dirs.common, "reftable"), { throwIfNoEntry: false })) return "";
    for (const f of ["index", "config.worktree"]) look(join(dirs.own, f));
    for (const f of ["packed-refs", "FETCH_HEAD", "config", "shallow", "info/grafts", "objects/pack", "objects/info/alternates"]) look(join(dirs.common, f));
    if (dirs.own !== dirs.common) look(join(dirs.own, "FETCH_HEAD"));
    // Git writes a ref beside its place and renames it, which changes the time of the folder.
    const refs = (dir: string): void => {
      look(dir);
      for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) { parts.push(e.name); refs(join(dir, e.name)); }
    };
    refs(join(dirs.common, "refs"));
    // A commit another worktree makes on no branch changes only its own log.
    if (look(join(dirs.common, "worktrees"))) for (const w of readdirSync(join(dirs.common, "worktrees"))) look(join(dirs.common, "worktrees", w, "logs", "HEAD"));
    if (dirs.own !== dirs.common) look(join(dirs.common, "logs", "HEAD"));
  } catch { return ""; }
  return Date.now() - newest < SETTLED_MS ? "" : parts.join("\n");
}

/** Run `fn`, which only reads: inside it each question goes to Git once, and an answer it gave
 *  earlier stands as long as the repository is the same. */
export function whileGitStands<T>(root: string, fn: () => T): T {
  if (open?.root === root) return fn();
  const mark = markOf(root), before = open;
  if (mark && !(kept?.root === root && kept.mark === mark)) kept = { root, mark, answers: new Map() };
  open = { root, answers: mark ? kept!.answers : new Map() };
  try { return fn(); } finally { open = before; }
}

/** Whether Git's files show that this ref is not there. Git says no as well about a ref file that
 *  is locked for a moment, and that answer must not be kept. */
export function refIsAbsent(root: string, ref: string): boolean {
  try {
    const dirs = gitDirs(realpathSync.native(root));
    if (!dirs || !ref.startsWith("refs/") || statSync(join(dirs.common, ref), { throwIfNoEntry: false })) return false;
    const packed = join(dirs.common, "packed-refs");
    return !statSync(packed, { throwIfNoEntry: false }) || !readFileSync(packed, "utf8").split(/\r?\n/).some((line) => line.endsWith(` ${ref}`));
  } catch { return false; }
}

/** Test hook: as in a process that has asked nothing yet. */
export function forgetAnswers(): void { kept = null; }

/** The kept answer, or `ask()`. No answer (undefined: Git failed or ran out of time) is not kept. */
export function askedOnce<T>(root: string, question: readonly string[], ask: () => T | undefined): T | undefined {
  if (open?.root !== root) return ask();
  const { answers } = open, asked = question.join("\0"), key = asked.length > 500 ? createHash("sha256").update(asked).digest("hex") : asked;
  if (answers.has(key)) return answers.get(key) as T;
  const answer = ask();
  if (answers.size >= MAX_ANSWERS) answers.clear();
  if (answer !== undefined) answers.set(key, answer);
  return answer;
}
