/** Does a change BREAK a content rule? One answer for every guard: `hunch check`, the merge
 *  verdict, the edit hook, the shell-write check and the task report.
 *
 *  A change breaks a rule when a file the rule covers has more forbidden code after it than
 *  before: an import, an identifier or a pattern. Counting what is there before and after (and
 *  not the lines a diff marks with "+") is what keeps innocent work free: a line that is only
 *  re-indented, moved or given a comment is the same code. It also sees what a diff hides: code
 *  that stops being commented out, a file moved into the rule's scope, a file git was told not
 *  to diff. A removal cancels an addition in the same file, or in another file of the same rule.
 *
 *  Reading and parsing whole files costs time, so it happens only for a file whose changed
 *  lines could matter. Without the files (a bare diff) the changed lines are judged alone. */
import type { Forbids, ForbidMatch } from "./constraintmatch.js";
import { codeView, isProse, lineCode, namesProse, type CodeView } from "./codeView.js";
import { expandBraces, pathMatchesGlob } from "./glob.js";

/** One changed file, as a diff tells it. */
export interface FileChange {
  file: string;
  /** Where a renamed file came from. */
  from?: string;
  /** Copied from another file, which still exists: everything in it is new here. */
  copied?: boolean;
  added: string[];
  removed: string[];
  /** Git showed no text for it: a binary file, or one marked `-diff`. */
  hidden?: boolean;
}

/** Whole files before and after the change: "" for a file that isn't there, null when it can't be read. */
export interface ChangeTexts {
  before(files: readonly string[]): Map<string, string | null>;
  after(files: readonly string[]): Map<string, string | null>;
}

export interface BrokenFile { file: string; match: ForbidMatch }

/** Hunch's own records quote the very code a rule forbids. */
const OWN_STATE = /(?:^|\/)\.hunch(?:-cache)?\//;
/** A line that may open or close a comment or a text, so code elsewhere in the file changes with it. */
const toggles = (l: string): boolean =>
  count(l, "/*") !== count(l, "*/") || count(l, "<!--") !== count(l, "-->")
  || count(l, "`") % 2 === 1 || count(l, '"""') % 2 === 1 || count(l, "'''") % 2 === 1;
const count = (s: string, part: string): number => { let n = 0; for (let i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + part.length)) n++; return n; };

const IMPORT = /(?<![\w$.])(?:(?:import|require)\s*\(\s*|(?:import|from|require)\s*)(["'])([^"'\n]+)\1/g;
/** An import on one line judged alone, where a string can't be told from code. */
const LINE_IMPORT = /(?:^\s*import\b[^'"]*|^\s*export\b[^'"]*\bfrom\s*|^\s*\}?\s*from\s+|\b(?:require|import)\(\s*)['"]([^'"]+)['"]/;

interface Item { tier: ForbidMatch["tier"]; key: string; evidence: string; line?: string; raw?: string }

const patterns = new Map<string, RegExp | null>();
function pattern(p: string): RegExp | null {
  let re = patterns.get(p);
  if (re === undefined) {
    try { re = new RegExp(p); } catch { re = null; }
    patterns.set(p, re);
  }
  return re;
}
const wholeWord = (s: string): RegExp => pattern(`\\b${escape(s)}\\b`)!;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const squash = (l: string): string => l.replace(/\s+/g, "");
const satisfies = (spec: string, dep: string): boolean => spec === dep || spec.startsWith(`${dep}/`);

/** An annotation alone on its line, with what it stands on: `@Autowired` + `private Foo foo;`. A
 *  pattern written for one line means both. */
function annotated(lines: readonly string[]): string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (/^[\s+]*except\b[^#]*:\s*$/.test(l) && lines[i + 1]?.trim()) out.push(`${l.trimEnd()} ${lines[i + 1]!.trim()}`); // Python: `except Exception:` + `pass`
    if (/^[\s+]*@[A-Za-z][\w.]*(?:\([^()]*\))?\s*$/.test(l) && lines[i + 1]?.trim()) out.push(`${l.trimEnd()} ${lines[i + 1]!.trim()}`);
  });
  return out;
}

/** What a comment can switch off: a rule against `@ts-ignore` is about comments. */
const DIRECTIVE = /@ts-|go:build|\+build|go:generate|eslint-|type\s*:?(?:\\s\*?|\s)*:?(?:\\s\*?|\s)*ignore|\bnoqa\b|\bnolint\b|\bnosec\b|NOSONAR|pylint|rubocop|phpstan-|psalm-|phpcs|noinspection|prettier-ignore|stylelint-|(?:istanbul|c8|v8) ignore|pragma:? no/i;

/** Every place `view` breaks the rule. `alone`: the lines are not a whole file. `raw`: them with their comments. */
function breaks(f: Forbids, view: CodeView, alone: boolean, used = false, raw?: readonly string[]): Item[] {
  const out: Item[] = [];
  if (used) { // Rust keeps a file's tests at its end
    const at = view.code.findIndex((l) => /^\s*#\[cfg\(test\)\]/.test(l));
    if (at >= 0) view = { code: view.code.slice(0, at), text: view.text.slice(0, at) };
  }
  if (f.deps.length) {
    const specs = alone
      ? view.code.flatMap((l) => LINE_IMPORT.exec(l)?.[1] ?? [])
      : [...view.code.join("\n").matchAll(IMPORT)].map((m) => m[2]!);
    for (const spec of specs) if (f.deps.some((d) => satisfies(spec, d))) out.push({ tier: "dep", key: `d ${spec}`, evidence: `+import ${spec}` });
  }
  for (const s of f.symbols) {
    // A lone lower-case word is an identifier only where it is called.
    const re = used ? pattern(/^[a-z]+$/.test(s) ? `(?<![\\w$.])${s}\\s*\\(` : `(?<![\\w$])${escape(s)}(?![\\w$])`)! : wholeWord(s);
    for (const l of used ? view.code.map(usedCode) : view.code) if (re.test(l)) out.push({ tier: "symbol", key: `s ${s} ${squash(l)}`, evidence: `+${s}` });
  }
  for (const p of f.patterns) {
    const re = pattern(p);
    const lines = raw && DIRECTIVE.test(p) ? raw : used ? [...view.text, ...annotated(view.text)] : view.text;
    if (re) for (const l of lines) if (re.test(l)) out.push({ tier: "pattern", key: `p ${p} ${squash(l)}`, line: squash(l), raw: l, evidence: `/${p}/ matched: ${l.trim().slice(0, 80)}` });
  }
  return out;
}

/** A line without what its strings say and without the words between tags. */
const usedCode = (l: string): string => l.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/>[^<>{}=;()]*</g, "><").replace(/^\s*\w+(?:[ ,]+[\w']+){2,}[.!?]?\s*$/, "");

/** Could these raw lines break the rule at all? Cheap, and never misses what `breaks` finds. */
function mayBreak(f: Forbids, lines: readonly string[], file: string): boolean {
  const deps = f.deps.length ? pattern(`["'\`](?:${f.deps.map(escape).join("|")})(?:/[^"'\`]*)?["'\`]`) : null;
  const words = f.symbols.map(wholeWord);
  const pats = f.patterns.map(pattern);
  return (pats.length ? [...lines, ...annotated(lines)] : lines).some((l) => deps?.test(l) || words.some((re) => re.test(l)) || pats.some((re) => re && (re.test(l) || re.test(lineCode(l, file)) || re.test(l.trimEnd()))));
}

/** `a` without what `b` holds, each entry of `b` cancelling one of `a`. */
function without(a: Item[], b: Item[]): Item[] {
  if (!a.length || !b.length) return a;
  const n = new Map<string, number>();
  for (const { key } of b) n.set(key, (n.get(key) ?? 0) + 1);
  return a.filter(({ key }) => { const left = n.get(key) ?? 0; if (left) n.set(key, left - 1); return !left; });
}

/** Code words in a document are not code. A rule reaches documents when its scope names them,
 *  or when it is only about text: no import, no identifier, no pattern of a call (`name\(`). */
function judgesProse(f: Forbids, scope: readonly string[]): boolean {
  return scope.some((g) => expandBraces(g).some(namesProse)) || (!f.deps.length && !f.symbols.length && !f.patterns.some((p) => /[\w$](?:\\s[*+?]?|\\b)*\\\(/.test(p)));
}

export class ChangeContent {
  private readonly views = new Map<string, CodeView>();
  constructor(readonly changes: ReadonlyMap<string, FileChange>, readonly texts?: ChangeTexts) {}

  /** The files of this change that break the rule, with what breaks it, and the covered files
   *  nobody could judge. `scope` empty: the rule covers every file. `used`: an identifier counts
   *  only where code uses it, not inside a string or the text of a page. */
  judge(f: Forbids, scope: readonly string[], files: Iterable<string>, used = false, excused?: (line: string) => boolean): { broken: BrokenFile[]; unseen: string[] } {
    const prose = judgesProse(f, scope);
    const covers = (file: string): boolean => !OWN_STATE.test(file) && (prose || !isProse(file)) && (!scope.length || scope.some((g) => pathMatchesGlob(file, g)));
    const moved = (c: FileChange): boolean => !!c.copied || (!!c.from && !covers(c.from));
    const suspects: FileChange[] = [];
    for (const file of files) {
      const c = this.changes.get(file);
      if (!c || !covers(file)) continue;
      if (mayBreak(f, c.added, file) || (this.texts && (c.hidden || moved(c) || c.added.some(toggles) || c.removed.some(toggles)))) suspects.push(c);
    }
    if (!suspects.length) return { broken: [], unseen: [] };
    const after = this.texts?.after(suspects.map((c) => c.file));
    const near = suspects.filter((c) => !moved(c));
    const before = this.texts?.before(near.map((c) => c.from ?? c.file));
    const unseen: string[] = [];
    let gained = suspects.flatMap((c) => {
      const now = after?.get(c.file);
      if (c.hidden) {
        if (now === null) unseen.push(c.file);
        if (!now || now.slice(0, 8000).includes("\0")) return []; // binary by content
      }
      const was = moved(c) ? "" : before?.get(c.from ?? c.file);
      return [{ file: c.file, items: this.gain(f, c, was, now, false, used).filter((i) => !i.raw || !excused?.(i.raw)) }];
    }).filter((g) => g.items.length);
    if (gained.length) {
      // What left a file of this rule: moved code is not new code.
      const left = [...this.changes.values()].filter((c) => !c.copied && covers(c.from ?? c.file) && mayBreak(f, c.removed, c.file));
      const were = left.length ? this.texts?.before(left.map((c) => c.from ?? c.file)) : undefined;
      const are = left.length ? this.texts?.after(left.map((c) => c.file)) : undefined;
      let lost = left.flatMap((c) => this.gain(f, { ...c, added: c.removed, removed: c.added }, covers(c.file) ? are?.get(c.file) : "", were?.get(c.from ?? c.file), true, used));
      gained = gained.map(({ file, items }) => {
        const rest = without(items, lost);
        lost = without(lost, items);
        return { file, items: rest };
      }).filter((g) => g.items.length);
    }
    return { broken: gained.map(({ file, items }) => ({ file, match: strongest(items) })), unseen };
  }

  /** What `now` breaks that `was` did not. */
  private gain(f: Forbids, c: FileChange, was: string | null | undefined, now: string | null | undefined, reversed = false, used = false): Item[] {
    if (typeof was === "string" && typeof now === "string") {
      const items = (text: string, side: string): Item[] =>
        mayBreak(f, text.split(/\r?\n/), c.file) ? breaks(f, this.view(c.file, text, side), false, used, text.split(/\r?\n/)) : [];
      const [here, there] = reversed ? ["was", "now"] as const : ["now", "was"] as const;
      const found = items(now, here);
      if (!found.length) return found;
      const old = items(was, there);
      if (!old.length) return found;
      return [...without(found, old), ...this.copies(found, old, () => [this.view(c.file, now, here).text, this.view(c.file, was, there).text])];
    }
    const alone = (lines: string[]): Item[] => { const code = isProse(c.file) ? lines : lines.map((l) => lineCode(l, c.file)); return breaks(f, { code, text: code }, true, used, lines); };
    const found = alone(c.added);
    return found.length ? without(found, alone(c.removed)) : found;
  }

  /** A pattern tied to a line's start (`^import`) stops matching a line that got indented, which
   *  would then excuse a new copy of it. So a line there are now more of is new, whatever matched. */
  private copies(found: Item[], old: Item[], texts: () => [string[], string[]]): Item[] {
    const by = (items: Item[]): Map<string, Item[]> => { const m = new Map<string, Item[]>(); for (const i of items) if (i.tier === "pattern") m.set(i.key, [...(m.get(i.key) ?? []), i]); return m; };
    const was = by(old), both = [...by(found)].filter(([key]) => was.has(key));
    if (!both.length) return [];
    const [now, before] = texts().map((lines) => { const n = new Map<string, number>(); for (const l of lines) { const k = squash(l); n.set(k, (n.get(k) ?? 0) + 1); } return n; }) as [Map<string, number>, Map<string, number>];
    return both.flatMap(([key, items]) => {
      const more = Math.min(items.length, (now.get(items[0]!.line!) ?? 0) - (before.get(items[0]!.line!) ?? 0));
      return items.slice(0, Math.max(0, more - Math.max(0, items.length - was.get(key)!.length)));
    });
  }

  private view(file: string, text: string, side: string): CodeView {
    const key = `${side} ${file}`;
    let v = this.views.get(key);
    if (!v) this.views.set(key, (v = codeView(file, text)));
    return v;
  }
}

const TIERS = ["dep", "symbol", "pattern"] as const;
/** The most precise kind of evidence there is: an import, then an identifier, then a pattern. */
function strongest(items: Item[]): ForbidMatch {
  const tier = TIERS.find((t) => items.some((i) => i.tier === t))!;
  const evidence = [...new Set(items.filter((i) => i.tier === tier).map((i) => i.evidence))];
  return { tier, evidence: tier === "pattern" ? evidence.slice(0, 1) : evidence };
}
/** The same over several files. */
export function strongestMatch(broken: readonly BrokenFile[]): ForbidMatch {
  const tier = TIERS.find((t) => broken.some((b) => b.match.tier === t))!;
  return { tier, evidence: [...new Set(broken.filter((b) => b.match.tier === tier).flatMap((b) => b.match.evidence))] };
}

/** One file an agent is about to change, or a shell command changed: the lines it adds and,
 *  when known, the whole file before and after. */
export interface EditedFile {
  added: string[];
  removed?: string[];
  before?: string;
  after?: string;
  /** Where the file was moved from. */
  from?: string;
}

/** The change of one file, to judge rules on. A bare list is the added lines alone. */
export function editContent(file: string, edit: string[] | EditedFile): ChangeContent {
  return editsContent([{ file, change: Array.isArray(edit) ? { added: edit } : edit }]);
}
/** The change of several files made in one go. */
export function editsContent(edits: ReadonlyArray<{ file: string; change: EditedFile }>): ChangeContent {
  const known = new Map(edits.map(({ file, change: e }) => [file, e]));
  const from = new Map(edits.flatMap(({ file, change: e }) => (e.from ? [[e.from, file] as const] : [])));
  const whole = edits.some(({ change: e }) => typeof e.before === "string" && typeof e.after === "string");
  const text = (which: "before" | "after") => (files: readonly string[]) => new Map(files.map((f) => [f, (known.get(f) ?? known.get(from.get(f) ?? ""))?.[which] ?? null]));
  return new ChangeContent(
    new Map(edits.map(({ file, change: e }) => [file, { file, ...(e.from ? { from: e.from } : {}), added: e.added, removed: e.removed ?? [] }])),
    whole ? { before: text("before"), after: text("after") } : undefined,
  );
}
