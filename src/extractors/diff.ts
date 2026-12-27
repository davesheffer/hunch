/**
 * Structured analysis of a git unified diff (deterministic, no LLM). Turns raw
 * patch text into "what actually changed" — added/removed/changed symbols, new
 * and dropped dependencies, file add/delete/rename — so the synthesis layer can
 * write an INFORMATIVE decision even with no model available.
 *
 * Parsing is hunk-state-aware: file headers ("--- "/"+++ ") are only honored in
 * the pre-hunk region, so a CONTENT line like `+++counter` (source `++counter`)
 * is never mistaken for a header. Symbol classification is PER FILE, so moving a
 * function between files isn't misread as a signature change.
 */

export interface SymbolChange {
  name: string;
  kind: "function" | "class" | "interface" | "trait" | "enum" | "type" | "const";
}

export interface RenamePair {
  from: string;
  to: string;
}

export interface DiffAnalysis {
  filesAdded: string[];
  filesDeleted: string[];
  filesModified: string[];
  filesRenamed: RenamePair[];
  addedSymbols: SymbolChange[];
  removedSymbols: SymbolChange[];
  changedSymbols: SymbolChange[]; // appeared on both sides of the SAME file
  addedDeps: string[]; // new external (non-relative) imports
  removedDeps: string[];
  /** Names and packages the code no longer has, tests left out: a test's own helper says nothing. */
  retired: { symbols: string[]; deps: string[]; by_file?: Record<string, string[]> };
  addedLines: number; // substantive files only (code + prose, per isSubstantive)
  removedLines: number;
  /** Added line bodies (content after the `+`) per file, for EVERY file, not only
   *  substantive ones. The text veto's symbol/pattern tiers match call sites, which
   *  `addedSymbols` cannot see. Keyed by the same new-side path as the per-file
   *  declarations map. */
  addedLinesByFile: Map<string, string[]>;
  /** Every file in the diff with its added and removed lines, a rename or copy with its source,
   *  and a file git printed no text for. What content rules are judged on. */
  changes: Map<string, FileChange>;
}

const DECL_PATTERNS: Array<{ kind: SymbolChange["kind"]; re: RegExp }> = [
  { kind: "class", re: /^\s*(?:(?:final|abstract|readonly)\s+)+class\s+([A-Za-z_][\w]*)/ },
  { kind: "trait", re: /^\s*trait\s+([A-Za-z_][\w]*)/ },
  { kind: "enum", re: /^\s*enum\s+([A-Za-z_][\w]*)/ },
  { kind: "function", re: /^\s*(?:(?:public|protected|private|final|abstract|static)\s+)*function\s*&?\s*([A-Za-z_][\w]*)\s*\(/ },
  { kind: "function", re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/ },
  { kind: "class", re: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
  { kind: "interface", re: /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
  { kind: "type", re: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*[=<]/ },
  { kind: "const", re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
  { kind: "const", re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function/ },
  // No Python class pattern: the generic class pattern above already matches a
  // Python class header, and the first match wins.
  { kind: "function", re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/ },
];
import type { ChangeTexts, FileChange } from "../core/changeContent.js";
import { isTestFile } from "../core/testFiles.js";
import { languageFor, isSubstantive as substantiveByName } from "./languages.js";

const IMPORT_RE = /^\s*import\s+(?:[^'"]*from\s+)?['"]([^'"]+)['"]/;
const CONT_IMPORT_RE = /^\s*\}?\s*from\s+['"]([^'"]+)['"]/; // multi-line: "} from 'x'"
const EXPORT_FROM_RE = /^\s*export\s+[^'"]*\bfrom\s*['"]([^'"]+)['"]/;
const REQUIRE_RE = /\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/;
const PHP_REQUIRE_RE = /\b(?:require|require_once|include|include_once)\s*(?:\(\s*)?['"]([^'"]+)['"]/;
// A COMPLETE Python import statement: comma-separated dotted modules, each with an
// optional alias, an optional trailing comment, and nothing else. The anchoring is
// what rejects TypeScript's `import Foo = Bar.Baz;`.
const PY_IMPORT_RE = /^\s*import\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\s+as\s+\w+)?(?:\s*,\s*[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*(?:\s+as\s+\w+)?)*\s*(?:#.*)?$/;
const PY_FROM_RE = /^\s*from\s+(\.*[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|\.+)\s+import\b/;

const isCode = (p: string): boolean => p.length > 0 && languageFor(p) !== null;

function declOf(line: string): SymbolChange | null {
  for (const { kind, re } of DECL_PATTERNS) {
    const m = re.exec(line);
    if (m) return { name: m[1]!, kind };
  }
  return null;
}
function importOf(line: string): string | null {
  const m =
    IMPORT_RE.exec(line) ??
    CONT_IMPORT_RE.exec(line) ??
    EXPORT_FROM_RE.exec(line) ??
    REQUIRE_RE.exec(line) ??
    PHP_REQUIRE_RE.exec(line) ??
    PY_FROM_RE.exec(line) ??
    PY_IMPORT_RE.exec(line);
  return m ? m[1]! : null;
}
function stripAB(p: string): string {
  return p.replace(/^[ab]\//, "");
}

const C_ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };

/** Undo git's C-style path quoting. Even with core.quotePath=false, git quotes a
 *  path holding `"`, `\`, or a control character (`"src/a\"b.ts"`); with the
 *  default quotePath it also octal-escapes every byte above 0x7F. Octal escapes
 *  are raw bytes, so the unescaped byte string is decoded as UTF-8. An unquoted
 *  or malformed value is returned unchanged. */
export function unquoteGitPath(p: string): string {
  if (p.length < 2 || !p.startsWith('"') || !p.endsWith('"')) return p;
  const body = p.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch !== "\\") {
      for (const b of Buffer.from(ch, "utf8")) bytes.push(b);
      continue;
    }
    const next = body[i + 1];
    if (next === undefined) return p;
    if (/[0-7]/.test(next)) {
      const oct = /^[0-7]{1,3}/.exec(body.slice(i + 1))![0];
      bytes.push(parseInt(oct, 8) & 0xff);
      i += oct.length;
      continue;
    }
    const code = C_ESCAPES[next];
    if (code === undefined) return p;
    bytes.push(code);
    i += 1;
  }
  return Buffer.from(bytes).toString("utf8");
}

/** A `---`/`+++` header path: strip git's trailing tab (added after names with
 *  spaces), unquote, then drop the a/ b/ prefix. */
function headerPath(raw: string): string {
  const value = raw.replace(/\r$/, "").replace(/\t$/, "").trim();
  return value.startsWith('"') ? unquoteGitPath(value) : value;
}

/** The final line a budget-capped diff ends with (see SYNTHESIS_DIFF_BUDGET in git.ts). */
export const DIFF_TRUNCATED_LINE = "…(diff truncated)…";

/** Does this diff end with the truncation marker (i.e. is it a prefix of the change)? */
export function isTruncatedDiff(diff: string): boolean {
  return diff === DIFF_TRUNCATED_LINE || diff.endsWith(`\n${DIFF_TRUNCATED_LINE}`);
}

/** The (new-side) path of every file block in a unified diff, in order — including
 *  blocks with no hunks (binary, mode-only). Paths use the same keys as
 *  DiffAnalysis.addedLinesByFile. */
export function diffBlockFiles(diff: string): string[] {
  const out: string[] = [];
  let cur: { path: string; inHunk: boolean } | null = null;
  const flush = () => { if (cur?.path) out.push(cur.path); };
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      flush();
      cur = { path: gitHeaderNewPath(raw.slice("diff --git ".length)), inHunk: false };
      continue;
    }
    if (!cur) continue;
    if (raw.startsWith("@@")) { cur.inHunk = true; continue; }
    if (cur.inHunk) continue;
    if (raw.startsWith("rename to ") || raw.startsWith("copy to ")) {
      cur.path = headerPath(raw.slice(raw.indexOf(" to ") + 4));
    } else if (raw.startsWith("+++ ")) {
      const p = headerPath(raw.slice(4));
      if (p !== "/dev/null") cur.path = stripAB(p);
    } else if (raw.startsWith("--- ")) {
      const p = headerPath(raw.slice(4));
      if (p !== "/dev/null") cur.path = stripAB(p);
    }
  }
  flush();
  return out;
}

/** How complete a gate's diff is (git.ts GateDiff satisfies this shape). */
export interface DiffStatus {
  /** Why the diff as a whole cannot be trusted as complete. */
  incomplete?: string;
  /** The diff is a byte prefix of the change, so its last block may be cut. */
  truncated?: boolean;
  /** Files whose content could not be read into the diff. */
  unreadFiles?: string[];
  /** Whether the state this change leads to has no file below a folder any more. */
  folderGone?: (folder: string) => boolean;
  /** The changed files whole, so a hit can be checked against the code around it. */
  texts?: ChangeTexts;
  /** Rule, decision and policy records that differ between the base and this change. */
  rules?: RuleFileChange[];
  decisions?: RuleFileChange[];
  policies?: RuleFileChange[];
  /** The revision whose records these were. */
  baseRev?: string;
  /** For the project's list of approvers: read only by a check that needs it. Null: the base has none. */
  signoffs?: () => SignoffFacts | null;
}

/** What says who signed what a change does to the memory. */
export interface SignoffFacts {
  /** config.json where the change began and where it leads; the base's own list is what counts. */
  config: { base: string | null; start: string | null; head: string | null };
  /** The commits of this change that touch config.json: before, after and by whom. */
  configCommits: Array<{ before: string | null; after: string | null; by: string }>;
  /** Records the base does not have. */
  added: Array<RuleFileChange & { kind: string }>;
  /** Who made the last commit of this change to a record ("constraints/con_1.json"). */
  lastBy: (name: string) => string | null;
}

/** A record file under `.hunch/` on both sides ("" when absent), read from git. */
export interface RuleFileChange {
  name: string;
  base: string;
  head: string;
  /** False when only the base moved on: this change did not touch the file. */
  touched: boolean;
  /** Schema version of the base's store. */
  version: number;
}

export interface DiffContentGaps {
  /** True when this file's added lines may be missing from the diff. */
  missing(file: string): boolean;
  /** A human-readable reason for the given missing files. */
  reason(files: string[]): string;
}

/** Which files a content check cannot trust "no added lines" for. Null when the
 *  diff is complete, so callers keep the exact small-diff behavior. A truncated
 *  diff (ends with DIFF_TRUNCATED_LINE) covers only the blocks before its last,
 *  possibly cut, block; an `incomplete` status covers only the blocks present. */
export function diffContentGaps(diff: string, status?: DiffStatus): DiffContentGaps | null {
  const truncated = !!status?.truncated || isTruncatedDiff(diff);
  const unread = new Set(status?.unreadFiles ?? []);
  const wholeReason = status?.incomplete ?? (truncated ? "the diff was truncated before this file's changes" : undefined);
  if (!wholeReason && !unread.size) return null;
  let covered: Set<string> | null = null;
  if (wholeReason) {
    const blocks = diffBlockFiles(diff);
    if (truncated) blocks.pop();
    covered = new Set(blocks);
  }
  const outsideDiff = (f: string) => covered !== null && !covered.has(f);
  return {
    missing: (f) => unread.has(f) || outsideDiff(f),
    reason: (files) => {
      const parts: string[] = [];
      if (files.some(outsideDiff)) parts.push(wholeReason!);
      if (files.some((f) => unread.has(f))) parts.push("file content could not be read");
      return parts.join("; ");
    },
  };
}

/** Best-effort new path from a `diff --git <a> <b>` line, used only when a block
 *  has no ---/+++ header (binary or mode-only). Unambiguous when both sides are
 *  the same path, which is the case for every non-rename block. */
function gitHeaderNewPath(rest: string): string {
  const line = rest.replace(/\r$/, "");
  if (line.startsWith('"')) {
    const close = /^"(?:[^"\\]|\\.)*"/.exec(line);
    if (!close) return "";
    const second = line.slice(close[0].length + 1);
    return stripAB(unquoteGitPath(second.startsWith('"') ? second : second.trim()));
  }
  if (line.endsWith('"')) {
    const open = line.lastIndexOf(' "');
    return open >= 0 ? stripAB(unquoteGitPath(line.slice(open + 1))) : "";
  }
  // "a/P b/P": both halves have equal length when old and new path agree.
  if ((line.length - 1) % 2 === 0) {
    const half = (line.length - 1) / 2;
    const a = line.slice(0, half), b = line.slice(half + 1);
    if (stripAB(a) === stripAB(b)) return stripAB(b);
  }
  const lastB = line.lastIndexOf(" b/");
  return lastB >= 0 ? line.slice(lastB + 3) : "";
}

interface FileDecls {
  added: Map<string, SymbolChange>;
  removed: Map<string, SymbolChange>;
}

/** `written`: the files that count, when the caller has looked (else their names and a `#!` line in the diff tell). */
export function analyzeDiff(diff: string, written?: ReadonlySet<string>): DiffAnalysis {
  const isSubstantive = (file: string): boolean => (written ? written.has(file) : scripts.has(file) || substantiveByName(file));
  const scripts = new Set<string>();
  const filesAdded = new Set<string>();
  const filesDeleted = new Set<string>();
  const filesModified = new Set<string>();
  const filesRenamed: RenamePair[] = [];
  const perFile = new Map<string, FileDecls>();
  const addedImports = new Set<string>();
  const removedImports = new Set<string>(), codeImports = new Set<string>();
  const addedLinesBy = new Map<string, string[]>();
  /** Names and packages by the file they were taken out of. */
  const takenOut = new Map<string, Set<string>>();
  const takeOut = (file: string, name: string): void => void (takenOut.get(file) ?? takenOut.set(file, new Set()).get(file)!).add(name);
  const changes = new Map<string, FileChange>();
  let change: FileChange = { file: "", added: [], removed: [] };
  const fileIs = (file: string): void => {
    if (changes.get(change.file) === change) changes.delete(change.file);
    change.file = file;
    if (file) changes.set(file, change);
  };
  let addedLines = 0;
  let removedLines = 0;

  let curFile = "";
  let inHunk = false;
  let curAdded = false;
  let curDeleted = false;
  let renameFrom = "";

  const declsFor = (f: string): FileDecls | null => {
    if (!isCode(f)) return null;
    let e = perFile.get(f);
    if (!e) {
      e = { added: new Map(), removed: new Map() };
      perFile.set(f, e);
    }
    return e;
  };

  for (const raw of diff.split("\n")) {
    if (raw.startsWith("diff --git")) {
      curFile = "";
      inHunk = false;
      curAdded = curDeleted = false;
      renameFrom = "";
      change = { file: "", added: [], removed: [] };
      fileIs(gitHeaderNewPath(raw.slice("diff --git ".length)));
      continue;
    }
    if (raw.startsWith("@@")) {
      inHunk = true;
      continue;
    }

    if (!inHunk) {
      // ---- pre-hunk header region (file metadata) ----
      if (raw.startsWith("new file mode")) {
        curAdded = true;
      } else if (raw.startsWith("deleted file mode")) {
        curDeleted = true;
      } else if (raw.startsWith("rename from ")) {
        renameFrom = headerPath(raw.slice("rename from ".length));
      } else if (raw.startsWith("copy from ")) {
        renameFrom = headerPath(raw.slice("copy from ".length));
      } else if (raw.startsWith("rename to ") || raw.startsWith("copy to ")) {
        const to = headerPath(raw.slice(raw.indexOf(" to ") + 4));
        curFile = to;
        fileIs(to);
        if (raw.startsWith("copy ")) change.copied = true; else change.from = renameFrom;
        if (isSubstantive(to)) filesRenamed.push({ from: renameFrom, to });
      } else if (raw.startsWith("--- ")) {
        const p = headerPath(raw.slice(4));
        if (p !== "/dev/null") curFile = stripAB(p); // old path (may be replaced by +++)
        fileIs(curFile);
      } else if (raw.startsWith("+++ ")) {
        const p = headerPath(raw.slice(4));
        if (p !== "/dev/null") curFile = stripAB(p); // new path preferred
        fileIs(curFile);
        if (isSubstantive(curFile)) {
          if (curAdded) filesAdded.add(curFile);
          else if (curDeleted) filesDeleted.add(curFile);
        }
      } else if (raw.startsWith("Binary files ") || raw.startsWith("GIT binary patch")) {
        change.hidden = true;
      }
      continue;
    }

    // ---- inside a hunk: content lines ----
    if (/^[+ ]#!/.test(raw) && substantiveByName(curFile, raw.slice(1))) {
      scripts.add(curFile);
      if (curAdded) filesAdded.add(curFile);
    }
    if (raw.startsWith("+")) {
      const body = raw.slice(1);
      // Raw added lines are captured for every file, before the substantive gate:
      // content-matched constraints and Veto tripwires are not code-only rules
      // (a blocking invariant legitimately scopes .github/workflows/**, *.sql,
      // Dockerfile). Skipping them here left `scopedAdded` empty, which
      // buildCheckReport reads as "cannot prove a violation ⇒ complies" — so the
      // pre-edit hook denied the edit while `hunch check --strict` passed the
      // same diff. Churn counters below now include prose (isSubstantive, issue
      // #12), while symbol/import extraction stays code-only (isCode): a
      // declaration is a code concept.
      let lines = addedLinesBy.get(curFile);
      if (!lines) { lines = []; addedLinesBy.set(curFile, lines); }
      lines.push(body);
      change.added.push(body);
      if (!isSubstantive(curFile)) continue;
      addedLines++;
      if (!curAdded && !curDeleted) filesModified.add(curFile);
      if (isCode(curFile)) {
        const decl = declOf(body);
        if (decl) declsFor(curFile)!.added.set(decl.name, decl);
        const spec = importOf(body);
        if (spec && !spec.startsWith(".")) addedImports.add(spec);
      }
    } else if (raw.startsWith("-")) {
      change.removed.push(raw.slice(1));
      if (!isSubstantive(curFile)) continue;
      removedLines++;
      if (!curAdded && !curDeleted) filesModified.add(curFile);
      if (isCode(curFile)) {
        const body = raw.slice(1);
        const decl = declOf(body);
        if (decl) declsFor(curFile)!.removed.set(decl.name, decl);
        const spec = importOf(body);
        if (spec && !spec.startsWith(".")) { removedImports.add(spec); if (!isTestFile(curFile)) { codeImports.add(spec); takeOut(curFile, spec); } }
      }
    }
  }

  // per-file symbol classification (added/removed/changed within the same file)
  const addedSymbols: SymbolChange[] = [];
  const removedSymbols: SymbolChange[] = [];
  const changedSymbols: SymbolChange[] = [];
  const retiredSymbols: string[] = [];
  for (const [file, { added, removed }] of perFile) {
    for (const [name, sc] of added) {
      if (removed.has(name)) changedSymbols.push(sc);
      else addedSymbols.push(sc);
    }
    for (const [name, sc] of removed) {
      if (!added.has(name)) {
        removedSymbols.push(sc);
        if (!isTestFile(file)) { retiredSymbols.push(name); takeOut(file, name); }
      }
    }
  }

  const stillHere = new Set([...addedSymbols, ...changedSymbols].map((a) => a.name).concat(...addedImports));
  const byFile = Object.fromEntries([...takenOut].map(([file, names]) => [file, [...names].filter((name) => !stillHere.has(name))] as const).filter(([, names]) => names.length));
  const renamedSet = new Set(filesRenamed.map((r) => r.to));
  return {
    filesAdded: [...filesAdded],
    filesDeleted: [...filesDeleted],
    filesModified: [...filesModified].filter((f) => !filesAdded.has(f) && !filesDeleted.has(f) && !renamedSet.has(f)),
    filesRenamed,
    addedSymbols,
    removedSymbols,
    changedSymbols,
    addedDeps: [...addedImports].filter((d) => !removedImports.has(d)),
    removedDeps: [...removedImports].filter((d) => !addedImports.has(d)),
    // A name that turns up in another file moved; it was not taken out.
    retired: { symbols: [...new Set(retiredSymbols)].filter((name) => !addedSymbols.some((a) => a.name === name)), deps: [...codeImports].filter((d) => !addedImports.has(d)), ...(Object.keys(byFile).length ? { by_file: byFile } : {}) },
    addedLines,
    removedLines,
    addedLinesByFile: addedLinesBy,
    changes,
  };
}

/** A compact human-readable summary of a DiffAnalysis (used in decision text). */
export function summarizeDiff(a: DiffAnalysis): string {
  const parts: string[] = [];
  const names = (arr: SymbolChange[]) => arr.map((s) => s.name).slice(0, 8).join(", ");
  if (a.addedSymbols.length) parts.push(`added ${names(a.addedSymbols)}`);
  if (a.removedSymbols.length) parts.push(`removed ${names(a.removedSymbols)}`);
  if (a.changedSymbols.length) parts.push(`changed ${names(a.changedSymbols)}`);
  if (a.addedDeps.length) parts.push(`new import(s): ${a.addedDeps.slice(0, 6).join(", ")}`);
  if (a.removedDeps.length) parts.push(`dropped import(s): ${a.removedDeps.slice(0, 6).join(", ")}`);
  if (a.filesRenamed.length) parts.push(`renamed ${a.filesRenamed.map((r) => `${r.from}→${r.to}`).slice(0, 4).join(", ")}`);
  if (a.filesAdded.length) parts.push(`${a.filesAdded.length} new file(s)`);
  if (a.filesDeleted.length) parts.push(`${a.filesDeleted.length} deleted file(s)`);
  return parts.join("; ");
}
