/** Sibling-fix lessons: carry a fix made to one function over to the
 * same-shaped function it was never applied to.
 *
 * A constraint states the rule ("merge idempotently, never clobber"); the
 * concrete lesson lives in the commit that hardened ONE copy of a pattern. When
 * a near-identical function elsewhere never received that change, an agent
 * extending it inherits the old flaw while believing the rule is satisfied.
 *
 * Deterministic, no records required — git history is the evidence:
 *   1. parse the target file (tree-sitter) and pair each function with indexed
 *      functions whose NAME tokens and BODY tokens overlap (Jaccard),
 *   2. `git log -L` both functions; commits that substantively changed the
 *      sibling but never touched the target are the divergence,
 *   3. surface a pair only when at least one divergent commit is a fix, with
 *      the sibling's current body — its code and comments carry the lesson.
 *
 * Bounded like cochange.ts: few pairs, one wall-clock budget for all git calls,
 * a content-keyed cache under .hunch-cache (a commit that touches neither the
 * file nor its candidate siblings, and renames no function, keeps the answer;
 * an incomplete run is cached as no answer), and any failure yields no lessons — never an error. */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { writeFileAtomic } from "./io.js";
import { recall, remember, type HeadBlob } from "./hookMemo.js";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { parseSource } from "../extractors/parse.js";
import { languageFor } from "../extractors/languages.js";
import { isGeneratedPath, looksGenerated } from "./codeFiles.js";
import { isTestFile } from "./testFiles.js";

export interface SiblingCommit {
  sha: string;
  subject: string;
  fix: boolean;
  /** The commit's changed lines inside the sibling, in hunk order, `+`/`-` prefixed. */
  change: string[];
  /** Test files the same commit changed: the proof that came with the fix. */
  tests?: string[];
}
export interface SiblingLesson {
  symbol: string;
  file: string;
  line: number;
  sibling: string;
  siblingFile: string;
  siblingStart: number;
  siblingEnd: number;
  similarity: number;
  commits: SiblingCommit[];
}
export interface SiblingOptions {
  /** Candidate pairs whose history is inspected (best similarity first). */
  maxPairs?: number;
  /** Lessons returned. */
  maxLessons?: number;
  /** Per git call; each call is also capped by what is left of `budgetMs`. */
  timeoutMs?: number;
  /** Wall-clock budget for the whole computation; past it the result is incomplete. */
  budgetMs?: number;
  /** Cap on the no-index inventory scan (tests force truncation with it). */
  inventoryBudgetMs?: number;
  /** Set false to bypass the .hunch-cache read/write (tests). */
  cache?: boolean;
  /** Clock for the incomplete-run retry window (tests). */
  now?: number;
  /** Hook path: serve the cached answer only; a miss schedules a background
   *  warm and returns no lessons (the edit hook must never pay for git history). */
  cacheOnly?: boolean;
  /** Called on a cacheOnly miss (test seam); default spawns the background warm worker. */
  onMiss?: () => void;
}
interface IndexedSymbol { file: string; name: string; kind: string }
interface FnRange { name: string; start: number; end: number; body: string }

const FN_KINDS = new Set(["function", "method"]);
/** Holds no copy worth fixing: a test, or a file some tool writes. */
const setAside = (file: string): boolean => isTestFile(file) || isGeneratedPath(file);
const MIN_NAME_JACCARD = 0.5;
const MIN_BODY_OVERLAP = 0.5;
/** Mean of name and body similarity. Measured on this repo's own history:
 *  below 0.6 the pairs were mostly unrelated helpers sharing a verb. */
const MIN_SIMILARITY = 0.6;
const MIN_BODY_LINES = 3;
/** A copy still has much of the original's text; two functions that only use the same words don't. */
const MIN_SHARED_LINES = 0.4;
/** Containment is shared / SMALLER set, so a small body is "contained" in any
 *  larger one that uses its words: a 6-line console.log renderer (26 tokens)
 *  scored 0.7 against the 53-line planner whose output it prints (59 tokens).
 *  So both sides need some code of their own (the smallest real copies in this
 *  repo, duplicated gitEnv helpers, have 8 tokens), and the pair must be of
 *  comparable size: a hardened copy grows by a guard or two, and every pair
 *  here 2x or more apart (ratios 0.16-0.5) was a consumer/producer or a thin
 *  wrapper, not a copy. */
const MIN_BODY_TOKENS = 8;
/** Exclusive: exactly 2x apart (writeVscodeMcp 21 ~ writeMcpJson 42) is not a copy. */
const MIN_SIZE_RATIO = 0.5;
const MAX_COMMITS_SHOWN = 4;
/** Changed lines shown per commit: the change itself is the lesson, a subject
 *  like "feat(codex): …" rarely names the behaviour it fixed. */
const MAX_CHANGE_LINES = 12;
/** A fix commit's change is the lesson itself: capping it at 12 hid the second
 *  half of a two-commit fix (trap-310 v5 carried one commit, missed the other). */
const MAX_FIX_CHANGE_LINES = 32;
/** Bumped when the cached lesson shape or the divergence filter changes. */
const CACHE_VERSION = 13;
/** Cached answers kept; past it the least recently written go (pruned on write). */
const MAX_CACHE_ENTRIES = 256;
const INVENTORY_FILE = "inventory.json";
const INVENTORY_VERSION = 2;
/** Candidate files whose bodies are parsed (best name match first). */
const MAX_CANDIDATE_FILES = 8;
/** Same-named files across this many sibling directories, each defining the
 *  name, make it a per-variant interface (see `candidatesFor`). Two copies
 *  stay a copy. */
const MIN_VARIANT_IMPLEMENTERS = 3;
/** Words too common in code to count as shared shape. */
const STOP = new Set([
  "const", "let", "var", "return", "function", "if", "else", "for", "while", "new", "this", "true", "false",
  "null", "undefined", "typeof", "instanceof", "string", "number", "boolean", "void", "async", "await",
  "export", "import", "from", "def", "self", "none", "fn", "pub", "func", "err", "nil", "the", "and",
]);

/** `isHunchProviderHook` → {is, hunch, provider, hook}. */
export function nameTokens(name: string): Set<string> {
  return new Set(name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
}

/** Identifier-ish tokens of a body's CODE, including those inside regex/string
 *  literals. Comment lines are dropped: a fix usually adds an explanation, and
 *  its prose would otherwise swamp the shared shape. */
export function codeTokens(text: string): Set<string> {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/)
    .filter((line) => !/^\s*(\/\/|#|--|\*)/.test(line)).join("\n");
  const out = new Set<string>();
  for (const word of code.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
    for (const t of nameTokens(word)) if (t.length > 2 && !STOP.has(t)) out.add(t);
  }
  return out;
}

/** Overlap coefficient: shared / smaller set. A hardened copy grows, so
 *  containment — not Jaccard — is what "same shape" means for bodies. */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return shared / Math.min(a.size, b.size);
}

function mentions(body: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`).test(body.slice(body.indexOf("\n") + 1));
}


/** `git log -L` follows lines, not names: a function written over another
 *  one's lines arrives as a change. It adds the definition line while no
 *  removed line names the function, so it is a creation. */
export function writtenOver(commit: LineLogCommit, fn: Pick<FnRange, "name" | "body">): boolean {
  const signature = (fn.body.split("\n", 1)[0] ?? "").trim();
  const escaped = fn.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const named = new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`);
  return signature !== "" && commit.added.some((l) => l.trim() === signature)
    && !commit.removed.some((l) => named.test(l));
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return shared / (a.size + b.size - shared);
}

export function isFixSubject(subject: string): boolean {
  // "New option (fixes #12)" closes an issue; that says nothing about a fault.
  const own = subject.replace(/\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|refs?)\s+(?:[\w./-]*#|gh-)\d+/gi, "");
  return !isUpkeep(subject) && /\b(?:fix(?:e[sd])?|bug|hotfix|bugfix|regression)\b/i.test(own);
}

/** Formatting, tooling and wording: a copy that lacks it lacks nothing. */
const isUpkeep = (subject: string): boolean => /^(?:chore|docs?|style|test|tests|ci|build|lint|deps)(?:\([^)]*\))?!?:/i.test(subject.trim());

export interface LineLogCommit {
  sha: string;
  subject: string;
  added: string[];
  removed: string[];
  /** Added and removed lines in hunk order, `+`/`-` prefixed. */
  diff: string[];
  /** Largest old/new line span of any hunk — how far git's range reached. */
  span: number;
  /** The change with the unchanged lines around it, one entry per hunk. */
  hunks?: string[][];
  /** Every hunk starts from nothing (`@@ -0,0 …`): the function was created here. */
  created: boolean;
}

/** Parse `git log -L … --format=%x1eC %H%x1f%s` output. */
export function parseLineLog(output: string): LineLogCommit[] {
  const commits: LineLogCommit[] = [];
  for (const chunk of output.split("\x1e").slice(1)) {
    const nl = chunk.indexOf("\n");
    const head = nl < 0 ? chunk : chunk.slice(0, nl);
    const m = /^C ([0-9a-f]{40})\x1f(.*)$/.exec(head);
    if (!m) continue;
    const commit: LineLogCommit = { sha: m[1]!, subject: m[2]!.trim(), added: [], removed: [], diff: [], span: 0, created: false, hunks: [] };
    let hunks = 0, fromNothing = 0;
    for (const line of (nl < 0 ? "" : chunk.slice(nl + 1)).split("\n")) {
      if (line.startsWith("+++") || line.startsWith("---")) continue;
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (hunk) {
        commit.span = Math.max(commit.span, Number(hunk[1] ?? 1), Number(hunk[2] ?? 1));
        hunks++;
        if (hunk[1] === "0") fromNothing++;
        commit.hunks!.push([]);
        continue;
      }
      if (/^[-+ ]/.test(line)) commit.hunks!.at(-1)?.push(line);
      if (line.startsWith("+")) { commit.added.push(line.slice(1)); commit.diff.push(line); }
      else if (line.startsWith("-")) { commit.removed.push(line.slice(1)); commit.diff.push(line); }
    }
    commit.created = hunks > 0 && fromNothing === hunks;
    commits.push(commit);
  }
  return commits;
}

/** A Python type comment (`# type: (int) -> str`) on its own line: read by
 *  type checkers only, never by the interpreter. The only comment shape
 *  stripped: a line-start test cannot tell a comment from code in general
 *  (code after an inline block comment, `#` inside a string, `* rate`
 *  continuations), so wider
 *  stripping hides real sibling fixes. */
const PY_TYPE_COMMENT = /^#\s*type:/;
const PY_FILE = /\.pyi?$/i;

/** A commit whose removed and added lines differ only in whitespace/line
 *  endings (a reformat, a CRLF→LF sweep, a re-indent) or, in a Python file, in
 *  `# type:` comments (sphinx's "Fix annotations of process_link()") changed
 *  nothing. The subject is never consulted: "Fix typo" and "refactor … and
 *  fix …" commits change behaviour often enough that only the diff can tell.
 *  A `# type:` line inside a triple-quoted string (a docstring) is content, not a
 *  comment, so it is dropped only outside one: the added and removed lines are
 *  each walked in order, toggling on an odd count of the opening `"""`/`'''`. */
export function isSubstantive(commit: LineLogCommit, file = ""): boolean {
  const typed = PY_FILE.test(file);
  const dropTypeComments = (lines: string[]): string[] => {
    let open: string | null = null;
    return lines.filter((l) => {
      const t = l.trim();
      const inside = open !== null;
      if (open !== null) {
        if ((t.split(open).length - 1) % 2 === 1) open = null;
      } else if (!t.startsWith("#")) {
        // Whichever delimiter appears first opens the string; a comment line never toggles.
        const dq = t.indexOf('"""');
        const sq = t.indexOf("'''");
        const d = dq < 0 ? (sq < 0 ? null : "'''") : sq < 0 || dq < sq ? '"""' : "'''";
        if (d && (t.split(d).length - 1) % 2 === 1) open = d;
      }
      return !(!inside && PY_TYPE_COMMENT.test(t));
    });
  };
  const norm = (lines: string[]) => (typed ? dropTypeComments(lines) : lines).map((l) => l.replace(/\s+/g, "")).filter(Boolean).sort().join("\n");
  return norm(commit.added) !== norm(commit.removed);
}

/** Code as a sequence of tokens: spacing, comments, quote style, semicolons and trailing commas say nothing. The
 *  function's own name is `@` in both copies. */
function sequence(text: string, name: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*(?:\/\/|#(?!\[)|--\s|\*(?:\s|\/|$))/.test(l)).map((l) => l.replace(/\s\/\/ .*$/, "")).join("\n");
  const tokens = code.replace(/['`]/g, '"').match(/[\w$]+|[^\s\w$]/g) ?? [];
  return tokens.filter((t, i) => t !== ";" && !(t === "," && /^[)\]}]$/.test(tokens[i + 1] ?? ""))).map((t) => (t === name ? "@" : t));
}
const joined = (tokens: readonly string[]): string => ` ${tokens.join(" ")} `;
/** Enough to recognise a place by: several words that are the code's own, not a brace or `return null`; in a longer run
 *  two will do. */
function telling(tokens: readonly string[]): boolean {
  const words = new Set(tokens.filter((t) => /^[A-Za-z_$][\w$]{2,}$/.test(t) && !STOP.has(t.toLowerCase()))).size;
  return (tokens.length >= 6 && words >= 3) || (tokens.length >= 12 && words >= 2);
}

/** The parts of a commit's hunks that changed, each with the code just before and after it. */
function changedParts(commit: Pick<LineLogCommit, "hunks">, name: string): Array<{ before: string[]; removed: string[]; added: string[]; after: string[] }> {
  return (commit.hunks ?? []).flatMap((lines) => {
    const parts: Array<{ before: string[]; removed: string[]; added: string[]; after: string[] }> = [];
    for (let i = 0; i < lines.length;) {
      if (lines[i]![0] === " ") { i++; continue; }
      const start = i;
      while (i < lines.length && lines[i]![0] !== " ") i++;
      const of = (sign: string): string[] => sequence(lines.slice(start, i).filter((l) => l[0] === sign).map((l) => l.slice(1)).join("\n"), name);
      const near = (from: number, to: number): string[] => sequence(lines.slice(Math.max(0, from), to).filter((l) => l[0] === " ").map((l) => l.slice(1)).join("\n"), name);
      parts.push({ before: near(start - 3, start), removed: of("-"), added: of("+"), after: near(i, i + 3) });
    }
    return parts;
  });
}

/** Whether this copy still has the very code the commit replaced in the sibling, and not what replaced it. For added code:
 *  whether it still has the two neighbours the code was put between, side by side. A copy without that code was
 *  never open to the fault, or handles it in its own way; code the sibling itself lost since says nothing. */
export function stillLacks(commit: Pick<LineLogCommit, "hunks">, target: Pick<FnRange, "name" | "body">, sibling: Pick<FnRange, "name" | "body">): boolean {
  const here = joined(sequence(target.body, target.name)), there = joined(sequence(sibling.body, sibling.name));
  let open = 0, closed = 0;
  for (const { before, removed, added, after } of changedParts(commit, sibling.name)) {
    if (joined(removed) === joined(added)) continue;
    if (added.length ? !there.includes(joined(added)) : there.includes(joined([...before.slice(-6), ...removed, ...after.slice(0, 6)]))) continue;
    if (added.length && here.includes(joined(added))) { closed++; continue; }
    let old = removed;
    // Too little to go by: its surroundings have to match too.
    if (!telling(old)) old = [...before.slice(-12), ...removed, ...after.slice(0, 12)];
    if (telling(old) && here.includes(joined(old))) open++; else closed++;
  }
  return open > closed;
}

/** Share of the smaller function's own lines that stand in the other one too, word for word. */
export function sharedLines(a: Pick<FnRange, "name" | "body">, b: Pick<FnRange, "name" | "body">): number {
  const lines = (fn: Pick<FnRange, "name" | "body">): Set<string> => new Set(fn.body.split("\n").slice(1).map((l) => sequence(l, fn.name)).filter((t) => t.length >= 4).map(joined));
  const [few, many] = [lines(a), lines(b)].sort((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  return few.size ? [...few].filter((l) => many.has(l)).length / few.size : 0;
}

/** Declared parameter types, in order, where the language writes them; null where it doesn't. */
export function parameterTypes(fn: Pick<FnRange, "name" | "body">): string[] | null {
  const at = new RegExp(`(?<![\\w$])${fn.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(?:<[^(]*>)?\\s*\\(`).exec(fn.body);
  if (!at) return null;
  const parts: string[] = [""];
  let depth = 0;
  for (let i = at.index + at[0].length; i < fn.body.length; i++) {
    const c = fn.body[i]!;
    if (c === ")" && depth === 0) break;
    if ("([{<".includes(c)) depth++; else if (")]}".includes(c) || (c === ">" && fn.body[i - 1] !== "=")) depth--;
    if (c === "," && depth === 0) parts.push(""); else parts[parts.length - 1] += c;
  }
  const params = parts.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const types = params.map((p) => (/^[^:=]*?:\s*(.+)$/.exec(p.replace(/=(?!>).*$/, "")) ?? /^\??([\w\\|.?]+) [&.]*\$/.exec(p) ?? /^\w+ (\S.*)$/.exec(p.replace(/=.*$/, "")))?.[1]?.replace(/\s/g, "") ?? "");
  return params.length && types.some(Boolean) ? types : null;
}

/** Copies take the same things: one's declared types all appear among the other's. A fix for an upload's file headers says
 *  nothing about a map of form values. */
function sameInputs(a: FnRange, b: FnRange): boolean {
  const x = parameterTypes(a), y = parameterTypes(b);
  if (!x || !y) return true;
  const [few, many] = x.length <= y.length ? [x, [...y]] : [y, [...x]];
  return few.every((t) => { const at = many.indexOf(t); if (at < 0) return false; many.splice(at, 1); return true; });
}

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GIT_")) env[k] = v;
  env.GIT_OPTIONAL_LOCKS = "0";
  env.GIT_TERMINAL_PROMPT = "0";
  return env;
}

/** One wall-clock deadline shared by every git call of a computation. A call
 *  that timed out or found the budget spent marks it `exhausted`. */
interface Budget { deadline: number; timeoutMs: number; exhausted: boolean }

function git(root: string, args: string[], env: NodeJS.ProcessEnv, budget: Budget): string | null {
  const ms = Math.min(budget.timeoutMs, budget.deadline - Date.now());
  if (ms <= 0) { budget.exhausted = true; return null; }
  try {
    // windowsHide (CREATE_NO_WINDOW): the detached warm worker has no console, so
    // without it Windows builds a console host per git call — 4x slower (28-37s vs 8s).
    return execFileSync("git", ["-C", root, ...args], {
      env, timeout: ms, encoding: "utf8", maxBuffer: 16_000_000, stdio: ["ignore", "pipe", "ignore"], windowsHide: true,
    });
  } catch (error) {
    const e = error as { signal?: unknown; code?: unknown };
    if (e.signal || e.code === "ETIMEDOUT") budget.exhausted = true;
    return null;
  }
}

/** Functions of one file AS COMMITTED at `rev` — `git log -L` line numbers
 *  refer to that content, not to an in-progress working-tree edit. */
function functionsAt(root: string, file: string, env: NodeJS.ProcessEnv, budget: Budget, rev = "HEAD"): FnRange[] {
  const source = git(root, ["show", `${rev}:${file}`], env, budget);
  return source == null ? [] : functionsIn(file, source);
}

function functionsIn(file: string, source: string): FnRange[] {
  const parsed = looksGenerated(source) ? null : parseSource(file, source);
  if (!parsed) return [];
  // tree-sitter's node indices here are string offsets (parse.ts slices
  // bodyText the same way), so lines are counted on the string itself.
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const lineAt = (index: number) => {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= index) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const out: FnRange[] = [];
  for (const s of parsed.symbols) {
    if (!FN_KINDS.has(s.kind)) continue;
    const start = lineAt(s.startByte);
    const end = lineAt(Math.max(s.startByte, s.endByte - 1));
    if (end - start + 1 < MIN_BODY_LINES) continue;
    out.push({ name: s.name, start, end, body: source.slice(lineStarts[start - 1]!, s.endByte) });
  }
  return out;
}

const MAX_LOG_COMMITS = 40;
const MAX_REANCHORS = 3;
/** Wall-clock budget for the no-index function inventory (nearest files first). */
const INVENTORY_BUDGET_MS = 4_000;
/** Wall-clock budget for one whole computation. */
const TOTAL_BUDGET_MS = 5_000;
/** An incomplete run is retried after this long, at most this many times per cached key. */
const INCOMPLETE_RETRY_MS = 60_000;
const MAX_INCOMPLETE_ATTEMPTS = 3;

/** The function's attributable history, newest first. Where git loses the
 *  range at a whole-file rewrite, the rewrite itself is skipped (its hunk says
 *  nothing about the function) and the walk RE-ANCHORS: the same-named function
 *  nearest the previous range is located in the rewrite's parent and followed
 *  from there. `lost` lists those rewrites: each DID touch the file, and may
 *  have changed the function too. */
function lineLog(root: string, file: string, fn: FnRange, env: NodeJS.ProcessEnv, budget: Budget): { commits: LineLogCommit[]; lost: string[] } | null {
  const out: LineLogCommit[] = [];
  const lost: string[] = [];
  let rev = "HEAD";
  let range: FnRange = fn;
  for (let anchor = 0; anchor <= MAX_REANCHORS && out.length < MAX_LOG_COMMITS; anchor++) {
    const raw = git(root, ["log", "--no-color", "-n", String(MAX_LOG_COMMITS), "--format=%x1eC %H%x1f%s", "-L", `${range.start},${range.end}:${file}`, rev], env, budget);
    if (raw == null) return null;
    const { kept, lostAt } = attributable(parseLineLog(raw), range.end - range.start + 1);
    out.push(...kept);
    if (!lostAt) break;
    lost.push(lostAt);
    const parent = `${lostAt}^`;
    const previous = range.start;
    const again = functionsAt(root, file, env, budget, parent).filter((f) => f.name === fn.name)
      .sort((a, b) => Math.abs(a.start - previous) - Math.abs(b.start - previous))[0];
    if (!again) break;
    rev = parent;
    range = again;
  }
  return { commits: out.slice(0, MAX_LOG_COMMITS), lost };
}

/** git follows a line range backwards only while it can map it. A whole-file
 *  rewrite (a line-ending sweep, a reformat) breaks the mapping: from that
 *  commit on, every hunk spans the whole file and nothing in it is attributable
 *  to the function. Keep the history before that commit and report where the
 *  mapping was lost. */
export function attributable(commits: readonly LineLogCommit[], fnLines: number): { kept: LineLogCommit[]; lostAt: string | null } {
  const limit = fnLines * 3 + 20;
  const kept: LineLogCommit[] = [];
  for (const c of commits) {
    if (c.span > limit) return { kept, lostAt: c.sha };
    kept.push(c);
  }
  return { kept, lostAt: null };
}

/** Path proximity: how many leading directories `p` shares with `target`. */
function proximityTo(target: string): (p: string) => number {
  const dir = (p: string) => p.split("/").slice(0, -1);
  const own = dir(target);
  return (p: string) => {
    const d = dir(p);
    let i = 0;
    while (i < d.length && i < own.length && d[i] === own[i]) i++;
    return i;
  };
}

/** HEAD's blob id per tracked path, from one `git ls-tree` call: the content
 *  key for every cached answer, so a commit that did not touch a file keeps
 *  what was learned about it. */
function headBlobs(root: string, env: NodeJS.ProcessEnv, budget: Budget): Map<string, string> | null {
  const raw = git(root, ["ls-tree", "-r", "-z", "--full-tree", "HEAD"], env, budget);
  if (raw == null) return null;
  const out = new Map<string, string>();
  for (const entry of raw.split("\0")) {
    const tab = entry.indexOf("\t");
    const meta = entry.slice(0, tab).split(" ");
    if (tab > 0 && meta[1] === "blob" && meta[2]) out.set(entry.slice(tab + 1), meta[2]);
  }
  return out;
}

interface InventoryCache { version: number; files: Record<string, { blob: string; fns: { name: string; kind: string }[] }> }

/** Function names per tracked source file, kept per file by HEAD blob so a
 *  commit re-parses only the files it changed. A scan the budget cuts short
 *  keeps what it parsed (nearest the target first) and the next call carries
 *  on from there. */
function functionInventory(root: string, target: string, blobs: ReadonlyMap<string, string>, budget: Budget, scanMs: number, useCache = true): IndexedSymbol[] {
  siblingCounters.inventoryScans++;
  const cacheFile = join(root, ".hunch-cache", "siblingfix", INVENTORY_FILE);
  let cached: InventoryCache["files"] = {};
  if (useCache) {
    try {
      const raw = JSON.parse(readFileSync(cacheFile, "utf8")) as InventoryCache;
      if (raw.version === INVENTORY_VERSION && raw.files && typeof raw.files === "object") cached = raw.files;
    } catch { /* rebuild */ }
  }
  const proximity = proximityTo(target);
  const files = [...blobs.keys()].filter((f) => f !== target && !setAside(f) && languageFor(f))
    .sort((a, b) => proximity(b) - proximity(a) || a.localeCompare(b));
  const deadline = Math.min(Date.now() + scanMs, budget.deadline);
  const next: InventoryCache["files"] = {};
  let changed = false;
  for (const f of files) {
    const blob = blobs.get(f)!;
    const hit = cached[f];
    if (hit?.blob === blob) { next[f] = hit; continue; }
    changed = true;
    if (Date.now() >= deadline) continue;
    let source: string;
    // An unreadable path is recorded empty, or every call would rewrite the cache.
    try { source = readFileSync(join(root, f), "utf8"); } catch { next[f] = { blob, fns: [] }; continue; }
    const fns = source.length > 400_000 || looksGenerated(source) ? [] : (parseSource(f, source)?.symbols ?? []).filter((s) => FN_KINDS.has(s.kind)).map((s) => ({ name: s.name, kind: s.kind }));
    next[f] = { blob, fns };
  }
  // A path gone from HEAD is dropped too.
  if (useCache && (changed || Object.keys(cached).some((f) => !(f in next) && f !== target))) {
    try {
      mkdirSync(join(root, ".hunch-cache", "siblingfix"), { recursive: true });
      writeFileAtomic(cacheFile, JSON.stringify({ version: INVENTORY_VERSION, files: { ...(cached[target] ? { [target]: cached[target] } : {}), ...next } } satisfies InventoryCache));
    } catch { /* cache is a convenience */ }
  }
  return Object.entries(next).flatMap(([file, e]) => e.fns.map((fn) => ({ file, name: fn.name, kind: fn.kind })));
}

interface Candidates { files: string[]; names: Map<string, Set<string>> }

/** Candidate scans run (tests: a cache hit must not run one). */
export const siblingCounters = { candidateScans: 0, lessonComputes: 0, inventoryScans: 0 };

/** Whether a symbol can ever be matched by `candidatesFor`: shared with
 *  `inventoryDigest` so the two can't drift — a symbol the scan ignores must
 *  not be able to invalidate a cached digest. */
function matchable(s: IndexedSymbol): boolean {
  return FN_KINDS.has(s.kind) && !setAside(s.file) && nameTokens(s.name).size >= 2;
}

/** What decides the candidate set besides the target's own names: every
 *  function name the scan can match. A commit that adds, removes or renames no
 *  MATCHABLE function anywhere keeps it, so a cached answer is validated by
 *  comparing this digest instead of re-running the scan. */
function inventoryDigest(ownNames: readonly string[], inventory: readonly IndexedSymbol[]): string {
  const keys = inventory.filter(matchable).map((s) => `${s.file}\u0000${s.name}`).sort();
  return createHash("sha256").update(`${ownNames.join("\u0000")}\u0001${keys.join("\u0001")}`).digest("hex");
}

/** Cheap retrieval by name shape: the files holding a function whose name
 *  tokens overlap one of the target's, closest names first. Bodies are parsed
 *  only for these. Null when the budget ran out mid-scan: a partial candidate
 *  set is not an answer. */
function candidatesFor(ownNames: readonly string[], target: string, inventory: readonly IndexedSymbol[], budget: Budget): Candidates | null {
  siblingCounters.candidateScans++;
  const names = new Map<string, Set<string>>();
  const bestName = new Map<string, number>();
  // Tokens once per distinct name, not once per (own name, symbol) pair.
  const tokensOf = new Map<string, Set<string>>();
  const tokenize = (name: string) => {
    let tokens = tokensOf.get(name);
    if (!tokens) { tokens = nameTokens(name); tokensOf.set(name, tokens); }
    return tokens;
  };
  const pool: { s: IndexedSymbol; tokens: Set<string> }[] = [];
  let step = 0;
  const late = () => (++step & 1023) === 0 && Date.now() >= budget.deadline;
  for (const s of inventory) {
    if (late()) { budget.exhausted = true; return null; }
    if (!matchable(s)) continue;
    pool.push({ s, tokens: tokenize(s.name) });
  }
  // A name every variant directory implements in its same-named file
  // (backends/{base,mysql,postgresql}/schema.py: quote_value) is an interface,
  // overridden per variant, not a copy: each variant's fixes are its own.
  const variantKey = (file: string, name: string): string | null => {
    const parts = file.split("/");
    return parts.length < 3 ? null : `${parts.slice(0, -2).join("/")}\0${parts[parts.length - 1]}\0${name}`;
  };
  const implementers = new Map<string, Set<string>>();
  for (const { s } of pool) {
    const key = variantKey(s.file, s.name);
    if (!key || s.file === target) continue;
    const files = implementers.get(key) ?? new Set<string>();
    files.add(s.file);
    implementers.set(key, files);
  }
  const isOverride = (name: string, file: string): boolean => {
    const key = variantKey(target, name);
    return key !== null && key === variantKey(file, name) && (implementers.get(key)?.size ?? 0) + 1 >= MIN_VARIANT_IMPLEMENTERS;
  };
  for (const name of ownNames) {
    const tokens = tokenize(name);
    if (tokens.size < 2) continue;
    for (const { s, tokens: other } of pool) {
      if (late()) { budget.exhausted = true; return null; }
      if (s.file === target && s.name === name) continue;
      if (s.name === name && isOverride(name, s.file)) continue;
      let shared = 0;
      for (const t of tokens) if (other.has(t)) shared++;
      const nameSim = jaccard(tokens, other);
      if (shared < 2 || nameSim < MIN_NAME_JACCARD) continue;
      const set = names.get(s.file) ?? new Set<string>();
      set.add(s.name);
      names.set(s.file, set);
      bestName.set(s.file, Math.max(bestName.get(s.file) ?? 0, nameSim));
    }
  }
  const proximity = proximityTo(target);
  const files = [...names.keys()]
    .sort((a, b) => bestName.get(b)! - bestName.get(a)! || proximity(b) - proximity(a) || a.localeCompare(b))
    .slice(0, MAX_CANDIDATE_FILES);
  return { files, names };
}

/** What a cached answer was computed from: the target's HEAD blob, its function
 *  names (they decide the candidates), and each candidate file's HEAD blob. */
interface LessonCache {
  /** HEAD it was computed at: lessons cite commit SHAs and subjects, which an
   *  amend, rebase or squash rewrites while every blob stays the same. */
  head: string;
  targetBlob: string;
  ownNames: string[];
  /** inventoryDigest() the candidate set was computed from. */
  inventory: string;
  candidates: Record<string, string>;
  complete: boolean;
  lessons: SiblingLesson[];
  attempts?: number;
  at?: number;
}

function candidateBlobs(files: readonly string[], blobs: ReadonlyMap<string, string>): Record<string, string> {
  return Object.fromEntries(files.map((f) => [f, blobs.get(f) ?? ""]));
}

/** Least recently written entries go once the directory passes its bound;
 *  run on write only, so a cache hit never pays for it. */
function pruneCache(cacheDir: string): void {
  try {
    const names = readdirSync(cacheDir).filter((n) => n.endsWith(".json") && n !== INVENTORY_FILE);
    if (names.length <= MAX_CACHE_ENTRIES) return;
    const aged = names.map((n) => ({ n, t: statSync(join(cacheDir, n)).mtimeMs })).sort((a, b) => a.t - b.t);
    for (const { n } of aged.slice(0, aged.length - MAX_CACHE_ENTRIES)) unlinkSync(join(cacheDir, n));
  } catch { /* cache is a convenience */ }
}

const PENDING_TTL_MS = 180_000;
const DEFAULT_MAX_PAIRS = 4;
const DEFAULT_MAX_LESSONS = 2;
const MAX_LIVE_WARMS = 2;
/** Detached background warm of one file's cache via the hidden `sibling-warm`
 *  command. A `.pending` marker dedupes: one worker per key per TTL. Never throws.
 *  HUNCH_SIBLING_WARM=0 turns it off (the test runner sets it: a detached worker
 *  would outlive the test and its fixture). */
/** A marker dated in the future (a skewed mount clock) counts as stale, so an
 *  orphan can never block warming forever. */
function markerLive(path: string): boolean {
  const age = Date.now() - statSync(path).mtimeMs;
  return age >= 0 && age < PENDING_TTL_MS;
}

function spawnWarm(root: string, target: string, cacheDir: string, cacheFile: string): void {
  if (process.env.HUNCH_SIBLING_WARM === "0") return;
  try {
    const entry = process.argv[1];
    if (!entry) return;
    const pending = cacheFile.replace(/\.json$/, ".pending");
    try { if (markerLive(pending)) return; } catch { /* no marker */ }
    // A multi-file edit after a commit misses on every file: cap live workers per repo.
    try {
      const live = readdirSync(cacheDir).filter((n) => n.endsWith(".pending")
        && markerLive(join(cacheDir, n))).length;
      if (live >= MAX_LIVE_WARMS) return;
    } catch { /* no cache dir yet */ }
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(pending, String(Date.now()));
    // execArgv carries the tsx loader in dev, so the same entry runs the same way.
    const child = spawn(process.execPath, [...process.execArgv, entry, "sibling-warm", target], {
      cwd: root, env: gitEnv(), detached: true, stdio: "ignore", windowsHide: true,
    });
    child.once("error", () => {});
    child.unref();
  } catch { /* warming is a convenience */ }
}

/** The worker runs off the edit path, so it can afford the history a large,
 *  long-lived file needs (the hook-path default exhausts on such files). A fully
 *  cold django checkout (inventory plus lessons) takes ~8s; the margin is for
 *  larger repos. Budget plus one last git call stays under PENDING_TTL_MS. */
const WARM_BUDGET_MS = 90_000;
const WARM_TIMEOUT_MS = 10_000;

/** Worker body: compute (budgeted, synchronous) and cache, then drop the marker.
 *  A failed or slow compute leaves an incomplete entry, whose attempt count is
 *  the negative cache that stops the hook from respawning it. */
export function warmSiblingCache(root: string, file: string, symbols: readonly IndexedSymbol[]): void {
  const target = file.replace(/\\/g, "/");
  const cacheDir = join(root, ".hunch-cache", "siblingfix");
  const cacheFile = join(cacheDir, `${cacheKeyFor(target, DEFAULT_MAX_PAIRS, DEFAULT_MAX_LESSONS)}.json`);
  try {
    if (process.env.HUNCH_SIBLING_WARM_FAIL === "1") throw new Error("injected warm failure");
    siblingLessonsFor(root, target, symbols, { budgetMs: WARM_BUDGET_MS, timeoutMs: WARM_TIMEOUT_MS });
  } catch { /* best effort */ } finally {
    // A run that bailed or threw before its write (a tree listing too big or too
    // slow, a parser that will not load) leaves a spent entry for this HEAD and
    // blob, so the hook stops respawning a worker that fails the same way.
    try { if (!existsSync(cacheFile)) writeSpent(root, target, cacheDir, cacheFile); } catch { /* best effort */ }
    try { unlinkSync(cacheFile.replace(/\.json$/, ".pending")); } catch { /* best effort */ }
  }
}

function writeSpent(root: string, target: string, cacheDir: string, cacheFile: string): void {
  const [head, targetBlob] = (git(root, ["rev-parse", "HEAD", `HEAD:${target}`], gitEnv(), { deadline: Date.now() + WARM_TIMEOUT_MS, timeoutMs: WARM_TIMEOUT_MS, exhausted: false }) ?? "").trim().split(/\r?\n/);
  if (!head || !targetBlob) return;
  const spent: LessonCache = { head, targetBlob, ownNames: [], inventory: "", candidates: {}, complete: false, lessons: [], attempts: MAX_INCOMPLETE_ATTEMPTS, at: Date.now() };
  mkdirSync(cacheDir, { recursive: true });
  writeFileAtomic(cacheFile, JSON.stringify(spent));
  pruneCache(cacheDir);
}

function cacheKeyFor(target: string, maxPairs: number, maxLessons: number): string {
  return createHash("sha256").update(`${CACHE_VERSION}
${target}
${maxPairs}
${maxLessons}`).digest("hex").slice(0, 16);
}

interface Pair { target: FnRange; sibling: FnRange; siblingFile: string; similarity: number }

/** The hook's read of the cache: one git call, no inventory scan, no candidate
 *  retry, no ancestry walk. Served only when computed at this exact HEAD for
 *  this exact target blob (same HEAD: same candidates and history); anything
 *  else is the worker's job, and the worker re-stamps a still-valid entry.
 *  A target HEAD does not hold (new untracked file, unborn HEAD) has no history
 *  to learn from and no entry the worker could write, so it never schedules one. */
function cachedOnly(root: string, target: string, cacheFile: string, env: NodeJS.ProcessEnv, budget: Budget, now: number, miss: () => SiblingLesson[]): SiblingLesson[] {
  // Inside a hook invocation the HEAD lookup may already have happened (co-change
  // ranking asks the same question for the same file).
  // A failed lookup (timeout) is not an answer: take its own budgeted try.
  const recalled = recall<HeadBlob>("headblob", root, target);
  const known = recalled?.head ? recalled : undefined;
  const [head, targetBlob] = known ? [known.head, known.blob] : (git(root, ["rev-parse", "HEAD", `HEAD:${target}`], env, budget) ?? "").trim().split(/\r?\n/);
  if (!known && head && targetBlob) { remember<HeadBlob>("headblob", root, target, { head, blob: targetBlob }); remember("head", root, "", head); }
  if (!head || !targetBlob) return [];
  let cached: LessonCache;
  try { cached = JSON.parse(readFileSync(cacheFile, "utf8")) as LessonCache; } catch { return miss(); }
  if (cached.head !== head || cached.targetBlob !== targetBlob) return miss();
  if (cached.complete) return Array.isArray(cached.lessons) ? cached.lessons : [];
  // Incomplete at this HEAD: the full path's retry window and attempt cap.
  const attempts = cached.attempts ?? MAX_INCOMPLETE_ATTEMPTS;
  if (attempts >= MAX_INCOMPLETE_ATTEMPTS || now - (cached.at ?? 0) < INCOMPLETE_RETRY_MS) return [];
  return miss();
}

/** Sibling-fix lessons for one repo-relative file. */
export function siblingLessonsFor(
  root: string,
  file: string,
  symbols: readonly IndexedSymbol[],
  options: SiblingOptions = {},
): SiblingLesson[] {
  const maxPairs = options.maxPairs ?? DEFAULT_MAX_PAIRS;
  const maxLessons = options.maxLessons ?? DEFAULT_MAX_LESSONS;
  const budget: Budget = { deadline: Date.now() + (options.budgetMs ?? TOTAL_BUDGET_MS), timeoutMs: options.timeoutMs ?? 2_000, exhausted: false };
  const target = file.replace(/\\/g, "/");
  if (setAside(target)) return [];
  const cacheDir = join(root, ".hunch-cache", "siblingfix");
  const cacheFile = join(cacheDir, `${cacheKeyFor(target, maxPairs, maxLessons)}.json`);
  // The worker warms the default-limits key only, so only that key may schedule it.
  const warmable = maxPairs === DEFAULT_MAX_PAIRS && maxLessons === DEFAULT_MAX_LESSONS;
  const miss = (): SiblingLesson[] => {
    if (options.onMiss) options.onMiss(); else if (warmable) spawnWarm(root, target, cacheDir, cacheFile);
    return [];
  };
  const env = gitEnv();
  if (options.cacheOnly) return cachedOnly(root, target, cacheFile, env, budget, options.now ?? Date.now(), miss);
  const head = git(root, ["rev-parse", "HEAD"], env, budget)?.trim();
  const blobs = head ? headBlobs(root, env, budget) : null;
  const targetBlob = blobs?.get(target);
  if (!head || !blobs || !targetBlob) return [];
  const scanMs = Math.min(options.inventoryBudgetMs ?? INVENTORY_BUDGET_MS, budget.deadline - Date.now());
  // HEAD is scanned even when an index exists: a derived index can lag HEAD
  // or hold a partial subset, and a missing sibling means a missed lesson.
  // Indexed names only add candidates; bodies always come from HEAD.
  const inventory = [...functionInventory(root, target, blobs, budget, scanMs, options.cache !== false), ...symbols];
  const now = options.now ?? Date.now();
  let attempts = 0;
  if (options.cache !== false && existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(readFileSync(cacheFile, "utf8")) as LessonCache;
      // Valid while the target, its candidate set and every candidate's
      // content are what the answer was computed from, and the history it
      // read is still ours: HEAD moved only forward from where it was computed.
      // The candidate set is not recomputed here: same names in, same set out.
      const targetOk = cached.targetBlob === targetBlob && Array.isArray(cached.ownNames)
        && !!cached.candidates && typeof cached.candidates === "object";
      const digestSame = targetOk && cached.inventory === inventoryDigest(cached.ownNames, inventory);
      const contentSame = targetOk
        && Object.entries(cached.candidates).every(([f, blob]) => (blobs.get(f) ?? "") === blob);
      const descends = targetOk && contentSame && typeof cached.head === "string"
        && (cached.head === head || git(root, ["merge-base", "--is-ancestor", cached.head, head], env, budget) !== null);
      if (descends && digestSame && cached.complete) {
        // Re-stamp a forward-moved HEAD so the hook's exact-HEAD read serves it.
        if (cached.head !== head) {
          try { writeFileAtomic(cacheFile, JSON.stringify({ ...cached, head })); } catch { /* cache is a convenience */ }
        }
        return cached.lessons;
      }
      // The digest moved (some function, anywhere matchable, was added,
      // removed or renamed) but the candidate set it actually drives may not
      // have: fall back ONCE to recomputing candidates and compare the result
      // against what the cached answer used. Equal candidate content means the
      // cached lessons are still right; only the digest itself is stale, so it
      // is rewritten and the next call is a pure digest hit again.
      if (descends && targetOk && !digestSame && cached.complete) {
        const retried = candidatesFor(cached.ownNames, target, inventory, budget);
        if (retried) {
          const retriedBlobs = candidateBlobs(retried.files, blobs);
          if (JSON.stringify(retriedBlobs) === JSON.stringify(cached.candidates)) {
            const healed: LessonCache = { ...cached, head, inventory: inventoryDigest(cached.ownNames, inventory) };
            try {
              mkdirSync(cacheDir, { recursive: true });
              writeFileAtomic(cacheFile, JSON.stringify(healed));
            } catch { /* cache is a convenience */ }
            return cached.lessons;
          }
        }
        // No match (or the retry hit the budget): fall through to a full miss.
      }
      // Attempts count per HEAD: a new commit earns an incomplete run a fresh try.
      if (descends && digestSame && cached.head === head) {
        // An incomplete run is "no answer" for a while, not for good: a
        // momentarily loaded machine must not silence the lesson, and a
        // history that is always too slow stops being retried after a few tries.
        attempts = cached.attempts ?? MAX_INCOMPLETE_ATTEMPTS;
        if (attempts >= MAX_INCOMPLETE_ATTEMPTS || now - (cached.at ?? 0) < INCOMPLETE_RETRY_MS) return [];
      }
    } catch { /* recompute */ }
  }
  const own = functionsAt(root, target, env, budget);
  const ownNames = own.map((f) => f.name);
  const candidates = candidatesFor(ownNames, target, inventory, budget);
  const computed = candidates
    ? computeLessons(root, target, own, candidates, env, budget, maxPairs, maxLessons)
    : { lessons: [], complete: false };
  const complete = computed.complete && !budget.exhausted;
  if (options.cache !== false) {
    const entry: LessonCache = {
      head, targetBlob, ownNames, inventory: inventoryDigest(ownNames, inventory), candidates: candidateBlobs(candidates?.files ?? [], blobs),
      complete, lessons: complete ? computed.lessons : [], ...(complete ? {} : { attempts: attempts + 1, at: now }),
    };
    try {
      mkdirSync(cacheDir, { recursive: true });
      writeFileAtomic(cacheFile, JSON.stringify(entry));
      pruneCache(cacheDir);
    } catch { /* cache is a convenience */ }
  }
  // A git call that failed or timed out is not an answer.
  return complete ? computed.lessons : [];
}

function computeLessons(
  root: string,
  target: string,
  own: readonly FnRange[],
  candidates: Candidates,
  env: NodeJS.ProcessEnv,
  budget: Budget,
  maxPairs: number,
  maxLessons: number,
): { lessons: SiblingLesson[]; complete: boolean } {
  siblingCounters.lessonComputes++;
  let complete = true;
  if (!own.length) return { lessons: [], complete };
  const pairs: Pair[] = [];
  for (const siblingFile of candidates.files) {
    if (budget.deadline <= Date.now()) return { lessons: [], complete: false };
    const names = candidates.names.get(siblingFile)!;
    const fns = siblingFile === target ? own : functionsAt(root, siblingFile, env, budget);
    for (const sibling of fns) {
      if (!names.has(sibling.name)) continue;
      for (const fn of own) {
        if (siblingFile === target && fn.name === sibling.name) continue;
        const nameSim = jaccard(nameTokens(fn.name), nameTokens(sibling.name));
        if (nameSim < MIN_NAME_JACCARD) continue;
        // A function that calls the other delegates to it; it is not a copy.
        if (mentions(fn.body, sibling.name) || mentions(sibling.body, fn.name)) continue;
        const a = codeTokens(fn.body), b = codeTokens(sibling.body);
        const small = Math.min(a.size, b.size);
        if (small < MIN_BODY_TOKENS || small / Math.max(a.size, b.size) <= MIN_SIZE_RATIO) continue;
        const bodySim = overlap(a, b);
        if (bodySim < MIN_BODY_OVERLAP) continue;
        if (sharedLines(fn, sibling) < MIN_SHARED_LINES || !sameInputs(fn, sibling)) continue;
        const similarity = Math.round(((nameSim + bodySim) / 2) * 100) / 100;
        if (similarity < MIN_SIMILARITY) continue;
        pairs.push({ target: fn, sibling, siblingFile, similarity });
      }
    }
  }
  pairs.sort((a, b) => b.similarity - a.similarity || a.siblingFile.localeCompare(b.siblingFile) || a.sibling.name.localeCompare(b.sibling.name));

  const lessons: SiblingLesson[] = [];
  const ownHistory = new Map<string, { touched: Set<string>; incomplete: boolean } | null>();
  for (const pair of pairs.slice(0, maxPairs)) {
    if (lessons.length >= maxLessons) break;
    if (budget.deadline <= Date.now()) { complete = false; break; }
    const key = `${pair.target.name}@${pair.target.start}`;
    if (!ownHistory.has(key)) {
      const log = lineLog(root, target, pair.target, env, budget);
      // A rewrite where tracking was lost touched the file: count it as touched.
      ownHistory.set(key, log ? { touched: new Set([...log.commits.map((c) => c.sha), ...log.lost]), incomplete: log.lost.length > 0 } : null);
    }
    const history = ownHistory.get(key);
    if (!history) { complete = false; continue; }
    const siblingLog = lineLog(root, pair.siblingFile, pair.sibling, env, budget);
    if (!siblingLog) { complete = false; continue; }
    // Divergence: substantive changes to the sibling that never touched the
    // target. Shared commits already carried their change to both copies.
    // The sibling's creation is not a change made to it.
    let divergent = siblingLog.commits.filter((c) => !history.touched.has(c.sha) && !c.created && !writtenOver(c, pair.sibling) && !isUpkeep(c.subject) && isSubstantive(c, pair.siblingFile));
    // A reverted fix is no longer in the sibling, and its revert carries the
    // fix's subject: the pair cancels out.
    if (divergent.some((c) => isFixSubject(c.subject))) {
      const reverted = revertedPairs(root, siblingLog.commits, env, budget);
      if (!reverted) { complete = false; continue; }
      divergent = divergent.filter((c) => !reverted.has(c.sha));
    }
    // A commit that also modified the target file was made with this file in
    // hand: whoever wrote the fix saw it and may have carried the change in
    // another form. Where the target's own walk lost tracking this is also the
    // only evidence left. A same-file pair always shares the file, so there it
    // applies only to a lost walk.
    if (divergent.length && (history.incomplete || pair.siblingFile !== target)) {
      const modifiedTarget = new Set<string>();
      for (const c of divergent) {
        const files = git(root, ["show", "--no-color", "--name-only", "--format=", c.sha, "--", target], env, budget);
        if (files == null) { complete = false; break; }
        if (files.trim()) modifiedTarget.add(c.sha);
      }
      if (!complete) continue;
      divergent = divergent.filter((c) => !modifiedTarget.has(c.sha));
    }
    divergent = divergent.filter((c) => stillLacks(c, pair.target, pair.sibling));
    if (!divergent.some((c) => isFixSubject(c.subject))) continue;
    const commits = divergent.slice(0, MAX_COMMITS_SHOWN).map((c) => ({ sha: c.sha, subject: c.subject, fix: isFixSubject(c.subject), change: changeLines(c.diff, isFixSubject(c.subject)), tests: commitTests(root, c.sha, env, budget) }));
    lessons.push({
      symbol: pair.target.name,
      file: target,
      line: pair.target.start,
      sibling: pair.sibling.name,
      siblingFile: pair.siblingFile,
      siblingStart: pair.sibling.start,
      siblingEnd: pair.sibling.end,
      similarity: pair.similarity,
      commits,
    });
  }
  return { lessons, complete };
}

/** Commits of a newest-first range that cancel out. Reverts toggle: a commit
 *  whose message names a prior commit with git's default `This reverts commit
 *  <sha>` cancels every live sha it names (not just the nearest one); a revert
 *  of a REVERT (git's `Revert "Revert …"` / `Reapply …`) restores what that
 *  revert cancelled, and reverting the reapply cancels it again. A revert
 *  commit is itself always cancelled, even when none of its refs match a
 *  commit in this log (its target lies outside the window): it must never
 *  surface as a fix. Null when the messages could not be read. */
function revertedPairs(root: string, commits: readonly LineLogCommit[], env: NodeJS.ProcessEnv, budget: Budget): Set<string> | null {
  const cancelled = new Set<string>();
  if (!commits.length) return cancelled;
  const raw = git(root, ["show", "-s", "--no-color", "--format=%x1e%H%x1f%B", ...commits.map((c) => c.sha)], env, budget);
  if (raw == null) return null;
  const message = new Map<string, string>();
  for (const chunk of raw.split("\x1e").slice(1)) {
    const sep = chunk.indexOf("\x1f");
    if (sep > 0) message.set(chunk.slice(0, sep).trim(), chunk.slice(sep + 1));
  }
  // What each revert did, per original (non-revert) sha: true = it cancelled that
  // sha, false = it restored it. Per sha, because one revert can do both.
  const effect = new Map<string, Map<string, boolean>>();
  // Oldest first: a revert can only act on a commit that came before it.
  const seen: string[] = [];
  for (const c of [...commits].reverse()) {
    const body = message.get(c.sha) ?? "";
    const refs = [...body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)].map((m) => m[1]!);
    seen.push(c.sha);
    // A revert whose body lost the `This reverts commit` line (a squash merge that
    // dropped it) still names itself in git's subject; it just cancels nothing.
    if (!refs.length && !/^(?:Revert|Reapply) "/.test(body)) continue;
    const mine = new Map<string, boolean>();
    for (const target of seen) {
      if (target === c.sha || !refs.some((ref) => target.startsWith(ref))) continue;
      const prior = effect.get(target);
      if (!prior) { mine.set(target, true); continue; }
      // Reverting a revert undoes each of its effects individually; a fix this
      // commit ALSO names directly stays cancelled (git reverts both changes).
      for (const [sha, didCancel] of prior) {
        if (!refs.some((ref) => sha.startsWith(ref))) mine.set(sha, !didCancel);
      }
    }
    for (const [sha, cancel] of mine) {
      if (cancel) cancelled.add(sha);
      else cancelled.delete(sha);
    }
    effect.set(c.sha, mine);
    // A revert is never itself a fix lesson.
    cancelled.add(c.sha);
  }
  return cancelled;
}

const MAX_TESTS_SHOWN = 2;
/** Test files a commit changed (best effort: a failed call just shows none). */
function commitTests(root: string, sha: string, env: NodeJS.ProcessEnv, budget: Budget): string[] {
  const files = git(root, ["show", "--no-color", "--name-only", "--format=", sha], env, budget);
  return (files ?? "").split("\n").map((f) => f.trim()).filter((f) => f && isTestFile(f)).slice(0, MAX_TESTS_SHOWN);
}


/** Stable identity for hook dedupe: which fixes were surfaced, not the wording. */
export function siblingLessonsIdentity(lessons: readonly SiblingLesson[]): string {
  return lessons.map((l) => `${l.symbol}~${l.siblingFile}:${l.sibling}@${l.commits.map((c) => c.sha.slice(0, 12)).join(",")}`).join(";");
}

/** A commit's diff inside the function, blank-only lines dropped, capped
 *  (a fix commit gets the larger cap). */
export function changeLines(diff: readonly string[], fix = false): string[] {
  const max = fix ? MAX_FIX_CHANGE_LINES : MAX_CHANGE_LINES;
  const lines = diff.filter((l) => l.slice(1).trim()).map((l) => l.replace(/\s+$/, ""));
  return lines.length > max ? [...lines.slice(0, max), `  … ${lines.length - max} more changed line(s)`] : lines;
}

const CUT = /^\s*… (\d+) more changed line\(s\)$/;

/** A capped change, rendered: the cut marker moves out of the diff fence and
 *  says how to read the rest, so a truncated fix is fetched, not skipped. */
function renderChange(c: SiblingCommit, siblingFile: string): string[] {
  if (!c.change.length) return [];
  const last = c.change.at(-1)!;
  const cut = CUT.exec(last);
  const shown = cut ? c.change.slice(0, -1) : c.change;
  return [
    "  ```diff", ...shown.map((line) => `  ${line}`), "  ```",
    ...(cut ? [`  ${cut[1]} more changed line(s) not shown are part of this change; read them before carrying it: git show ${c.sha.slice(0, 8)} -- ${siblingFile}`] : []),
  ];
}

export const SIBLING_HEADING = "## ⚠ Fix not carried to this function";

/** Callers of each lesson's function, by lesson symbol: names of functions in
 *  the same working-tree file whose body calls it. */
export type SiblingCallers = ReadonlyMap<string, readonly string[]>;

/** Written to be acted on, not skimmed: an agent reads "possible, heuristic,
 *  elsewhere" as out of scope and moves on (trap-310: three deliveries, zero
 *  follow-ups). So the lesson says what this copy lacks, which code here runs
 *  through it, and asks for an explicit outcome. It stays advisory: "does not
 *  apply, because …" is always an accepted answer. */
/** A blocking invariant whose scope covers the lesson's file. */
export interface SiblingInvariant { id: string; statement: string }

/** "Pre-existing" and "outside this task" are how an agent that agrees with the
 *  lesson still leaves it (trap-310 v4: gap confirmed, reported, not fixed).
 *  The change in hand runs through the copy, so only "cannot reach it" or
 *  "already handled" count as not applying. */
export const NOT_A_REASON = "\"Pre-existing\" or \"outside this task\" does not count: the change you are making runs through this copy, so leaving it ships the gap again inside your change.";

export function renderSiblingLessons(lessons: readonly SiblingLesson[], callers: SiblingCallers = new Map(), invariants: readonly SiblingInvariant[] = []): string {
  if (!lessons.length) return "";
  const blocks = lessons.map((l) => {
    const via = callers.get(l.symbol) ?? [];
    const tests = [...new Set(l.commits.flatMap((c) => c.tests ?? []))];
    return [
      `- \`${l.symbol}\` (${l.file}:${l.line}) has the same shape as \`${l.sibling}\` (${l.siblingFile}:${l.siblingStart}, similarity ${l.similarity}). The sibling was later changed; git shows this copy never received the change:`,
      ...l.commits.flatMap((c) => [`  ${c.sha.slice(0, 8)} ${c.subject}`, ...renderChange(c, l.siblingFile)]),
      ...(l.commits.length > 1 ? [`  All ${l.commits.length} commits above are part of what this copy lacks; carrying one of them leaves the rest of the gap.`] : []),
      ...(tests.length ? [`  The fix came with tests in ${tests.join(", ")}; the same input against \`${l.symbol}\` needs its own test.`] : []),
      ...(via.length ? [`  In this file ${via.slice(0, 3).map((v) => `\`${v}\``).join(", ")} call${via.length === 1 ? "s" : ""} \`${l.symbol}\`, so a change here runs through the copy that lacks it.`] : []),
      ...(invariants.length ? [`  This file is covered by blocking invariant${invariants.length === 1 ? "" : "s"} ${invariants.slice(0, 2).map((c) => `${c.id} ("${c.statement.length > 140 ? `${c.statement.slice(0, 139)}…` : c.statement}")`).join("; ")}: if the gap is real, it violates ${invariants.length === 1 ? "it" : "them"}.`] : []),
      `  Treat this as part of the task. If the input the sibling now handles can reach \`${l.symbol}\`, carry the change and a test for it. It does not apply only if that input cannot reach \`${l.symbol}\` or is already handled another way; then say which, in your final answer. ${NOT_A_REASON} Full history: git log -L ${l.siblingStart},${l.siblingEnd}:${l.siblingFile}`,
    ].join("\n");
  });
  return `${SIBLING_HEADING}\nMatched by code shape and git history, so check before copying: the change may already be present in another form.\n${blocks.join("\n")}`;
}

/** The working-tree function named `symbol` in `file` (never HEAD: the agent's
 *  own edits are what the reminder has to see). */
function workingFunctions(root: string, file: string): FnRange[] {
  try {
    return functionsIn(file, readFileSync(join(root, file), "utf8"));
  } catch {
    return [];
  }
}

/** Hash of the function's current body, or null when it cannot be found. A
 *  changed hash means the agent touched the function after the lesson. */
export function functionBodyHash(root: string, file: string, symbol: string): string | null {
  const fn = workingFunctions(root, file).find((f) => f.name === symbol);
  return fn ? createHash("sha256").update(fn.body).digest("hex").slice(0, 16) : null;
}

/** Lessons are computed from HEAD; the fix may already stand in the file, not committed yet. */
function notYetCarried(lessons: readonly SiblingLesson[], fns: readonly FnRange[]): SiblingLesson[] {
  const plain = (line: string): string => line.replace(/\s+/g, "");
  return lessons.flatMap((lesson) => {
    const fn = fns.find((f) => f.name === lesson.symbol);
    if (!fn) return [lesson];
    const here = new Set(fn.body.split("\n").map(plain));
    const carried = (c: SiblingCommit): boolean => {
      const of = (sign: string): string[] => c.change.filter((l) => l[0] === sign && /\w/.test(l)).map((l) => plain(l.slice(1)));
      const added = of("+"), removed = of("-");
      return added.length ? added.every((l) => here.has(l)) : removed.length > 0 && !removed.some((l) => here.has(l));
    };
    const commits = lesson.commits.filter((c) => !carried(c));
    return commits.some((c) => c.fix) ? [{ ...lesson, commits }] : [];
  });
}

function callersIn(fns: readonly FnRange[], symbol: string): string[] {
  return [...new Set(fns.filter((f) => f.name !== symbol && mentions(f.body, symbol)).map((f) => f.name))];
}

export interface SiblingGrounding { text: string; identity: string; lessons: SiblingLesson[]; callers: SiblingCallers }
/** Grounding-path entry: the rendered block plus its dedupe identity for one
 *  repo-relative file. Never throws — a parser load failure or a git error
 *  means no sibling lessons, not a failed edit hook. */
export function siblingGrounding(root: string, file: string, symbols: readonly IndexedSymbol[], invariants: readonly SiblingInvariant[] = [], options: SiblingOptions = {}): SiblingGrounding {
  const none: SiblingGrounding = { text: "", identity: "", lessons: [], callers: new Map() };
  try {
    if (!existsSync(join(root, file))) return none;
    const found = siblingLessonsFor(root, file, symbols, options);
    if (!found.length) return none;
    const fns = workingFunctions(root, file);
    const lessons = notYetCarried(found, fns);
    if (!lessons.length) return none;
    const callers = new Map(lessons.map((l) => [l.symbol, callersIn(fns, l.symbol)]));
    return { text: renderSiblingLessons(lessons, callers, invariants), identity: siblingLessonsIdentity(lessons), lessons, callers };
  } catch {
    return none;
  }
}
