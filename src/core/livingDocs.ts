/**
 * Documents people keep by hand, next to the memory: which of them are specs, which are a record of
 * their day, and which paragraphs still say what a decision said before it was replaced.
 * Only certain links count: a paragraph names the decision, or was written in the decision's own
 * commit. Sharing a subject is no link. No model, no git and no writes in here.
 */
import type { Decision } from "./types.js";

export interface Doc { rel: string; text: string }

const FRONT = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
/** The plain `key: value` lines of a document's front matter; null when it has none. */
export function frontMatter(text: string): Map<string, string> | null {
  const block = FRONT.exec(text)?.[1];
  if (block === undefined) return null;
  const out = new Map<string, string>();
  for (const line of block.split(/\r?\n/)) {
    const m = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
    if (m) out.set(m[1]!.toLowerCase(), m[2]!.replace(/[ \t]+#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2"));
  }
  return out;
}

/** What Hunch itself keeps in a document, emptied line by line so the numbers stay right. */
const stripHunchBlocks = (text: string): string => text.replace(/<!-- HUNCH:START[^]*?<!-- HUNCH:END -->/g, (m) => m.replace(/[^\n]/g, ""));

const HISTORY_DIR = /(?:^|\/)(?:archive|archived|done|releases|reports|audits|handoffs|postmortems|changelogs?|templates|examples)\//i;
const HISTORY_NAME = /(?:^|\/)(?:changelog|history|log|migration_log)\.mdx?$/i;
/** One decision each, in a folder of decision documents: what was decided on its day. */
const ADR = /(?:^|\/)(?:adrs?|decisions)\/\d{1,5}-[^/]+\.mdx?$/i;
const DATED = /(?:^|\/)\d{4}-\d{2}(?:-\d{2})?[-_ .]/;
const CLOSED = /^(?:superseded|shipped|archived|done|deprecated|historical|obsolete|rejected|draft|proposed)\b/i;
const TEST_DATA = /(?:^|\/)(?:tests?|__tests__|fixtures?|testdata)\//i;
const SPEC_NAME = /(?:^|[-_ ./])(?:spec|specs|specification|design|designs|requirements|prd|rfc)(?=[-_ ./]|$)/i;

/** "spec": marked as one and in force. "likely": reads like one, nobody marked it. "history": tells
 *  of its own day, or says itself that it no longer (or not yet) holds. */
export type DocKind = "spec" | "likely" | "history" | "other";
export function docKind({ rel, text }: Doc): DocKind {
  if (byHunch(text)) return "other";
  const head = frontMatter(text);
  const mark = head?.get("hunch")?.toLowerCase();
  if (CLOSED.test(head?.get("status") ?? "")) return "history";
  if (mark === "spec") return "spec";
  if (mark) return "other";
  if (HISTORY_DIR.test(rel) || HISTORY_NAME.test(rel) || DATED.test(rel) || ADR.test(rel)) return "history";
  if (head?.get("type")?.toLowerCase() === "spec") return "spec";
  if (TEST_DATA.test(rel)) return "other";
  const title = /^#[ \t]+(.+)$/m.exec(text)?.[1] ?? "";
  return SPEC_NAME.test(rel.replace(/\.mdx?$/i, "")) || SPEC_NAME.test(title) ? "likely" : "other";
}

/** The status by which a marked document stays silent all the same, such as "draft"; null when it speaks. */
export function silencedBy(text: string): string | null {
  const head = frontMatter(text), status = head?.get("status") ?? "";
  return head?.get("hunch")?.toLowerCase() === "spec" && CLOSED.test(status) ? status : null;
}

/** A page Hunch generates from the memory: brought up to date by writing it again. */
export const byHunch = (text: string): boolean => /^\uFEFF?\s*(?:---[^]{0,2000}?\n---\s*)?<!-- hunch:(?:wiki|generated)\b/.test(text.slice(0, 2400));

export interface Section { rel: string; heading: string; line: number; lines: string[] }
/** A document cut at its headings. What Hunch itself wrote into it is left out. */
export function docSections({ rel, text }: Doc): Section[] {
  const out: Section[] = [];
  const front = FRONT.exec(text)?.[0].split("\n").length ?? 1;
  let at: Section = { rel, heading: "", line: 1, lines: [] }, fence = "";
  for (const [i, line] of stripHunchBlocks(text).split(/\r?\n/).entries()) {
    if (i < front - 1) { at.lines.push(""); continue; }
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) fence = !fence ? mark : mark[0] === fence[0] && mark.length >= fence.length ? "" : fence;
    const heading = fence || mark ? null : /^#{1,6}[ \t]+(.+?)[ \t]*#*$/.exec(line);
    if (!heading) { at.lines.push(line); continue; }
    out.push(at);
    at = { rel, heading: heading[1]!, line: i + 1, lines: [""] };
  }
  out.push(at);
  return out.filter((s) => s.lines.some((l) => l.trim()));
}

const COMMON = new Set("the and for with from that this into not are was were has have had but only its via when than then per all any new use used add set can must now out off our you your who which will each both more less same over under after before still also they them does did done instead never always every one two".split(" "));
/** The words of a text, in any script, each with the parts a path or a name is made of. */
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const [word] of text.matchAll(/[\p{L}\p{N}_$][\p{L}\p{N}_$.\/-]*[\p{L}\p{N}_$]|\p{N}/gu)) {
    for (const part of [word, ...word.split(/[-/.]/)]) {
      const w = part.toLowerCase().replace(/(?<=[a-z]{3})(?:ing|ed|es|s|e)$/, "");
      if ((w.length > 2 || /^\p{N}+$/u.test(w)) && !COMMON.has(w)) out.add(w);
    }
  }
  return out;
}

/** The sentence a line belongs to: with the lines it wraps onto, up to a blank line or the next item. */
function wrapped(lines: readonly string[], at: number): string {
  let text = lines[at]!.trim();
  for (let i = at + 1; i < lines.length && text.length < 400; i++) {
    const next = lines[i]!;
    if (!next.trim() || /^\s*(?:[-*+>|]|\d+[.)]|`{3,}|~{3,}|<!--)/.test(next) || text.startsWith("|")) break;
    text += ` ${next.trim()}`;
  }
  return text;
}

export interface Paragraph { rel: string; line: number; text: string; named: boolean }
/** How much of one sentence of the decision a sentence of the document has to say, when only their
 *  commit links them: a share of its words, the rare ones counting most. */
const ALIKE = 0.6, MIN_WORDS = 2;
const sentences = (text: string): string[] => text.split(/(?<=[.!?:;])\s+|\n+/).filter((s) => s.trim());
const REPLACED = /\b(?:supersed\w*|replac\w*|retire[sd]?|was|formerly|previously|no longer|instead of|until)\b/i;

const WITHDRAWN = /\b(?:withdr\w*|reject\w*|dropped|abandon\w*|revert\w*|removed|obsolete)\b/i;
const tellsItIsGone = (line: string): boolean => REPLACED.test(line) || WITHDRAWN.test(line);

/** Paragraphs that may still say what `old` said, the surest first. `next`: what replaced it, null
 *  when it was only withdrawn. `written`: per document, the
 *  lines `old`'s own commit added to it. */
export function stillSaying(docs: readonly Doc[], old: Decision, next: Decision | null, written: ReadonlyMap<string, ReadonlySet<string>>): Paragraph[] {
  // Learned from one commit, both were already true when the document was written.
  const sameCommit = !!old.commit && old.commit === next?.commit;
  const sections = docs.filter((d) => !byHunch(d.text) && docKind(d) !== "history" || frontMatter(d.text)?.get("hunch") === "spec").flatMap(docSections);
  if (!sections.some((s) => written.has(s.rel) || s.lines.some((l) => l.includes(old.id)))) return [];
  const df = new Map<string, number>();
  for (const s of sections) for (const w of wordsOf(`${s.heading}\n${s.lines.join("\n")}`)) df.set(w, (df.get(w) ?? 0) + 1);
  // The added sections stand for ordinary prose, so a project with three documents can judge too.
  const rare = (w: string): number => Math.log((sections.length + 25) / (df.get(w) ?? 0.5));
  const weight = (words: readonly string[]): number => words.reduce((n, w) => n + rare(w), 0);
  // What the new decision says as well is not out of date.
  const kept = next ? wordsOf(`${next.title} ${next.decision}`) : new Set<string>();
  const said = [old.title, ...sentences(old.decision)].map((s) => [...wordsOf(s)]).filter((words) => words.length >= MIN_WORDS && words.some((w) => !kept.has(w)));
  const alike = (text: string): number => {
    let best = 0;
    for (const sentence of sentences(text)) {
      const here = wordsOf(sentence);
      for (const words of said) {
        const shared = words.filter((w) => here.has(w));
        if (shared.length < MIN_WORDS || !shared.some((w) => !kept.has(w))) continue;
        best = Math.max(best, weight(shared) / weight(words));
      }
    }
    return best;
  };
  const found: (Paragraph & { score: number })[] = [];
  for (const s of sections) {
    const own = sameCommit ? undefined : written.get(s.rel);
    let best: (Paragraph & { score: number }) | null = null, code = false;
    for (const [i, line] of s.lines.entries()) {
      if (/^\s{0,3}(?:`{3,}|~{3,})/.test(line)) code = !code;
      const named = line.includes(old.id);
      // It already tells what came of the decision.
      if (named && (next ? line.includes(next.id) || REPLACED.test(line) : tellsItIsGone(line))) continue;
      if (!named && !own?.has(line.trim())) continue;
      const text = code ? line.trim() : wrapped(s.lines, i), score = alike(text) + (named ? 1 : 0);
      if (score >= ALIKE && (!best || score > best.score)) best = { rel: s.rel, line: s.line + i, text, named, score };
    }
    if (best) found.push(best);
  }
  return found.sort((a, b) => b.score - a.score).map(({ score: _, ...p }) => p);
}

const CODE = /[\w@.-]+(?:\/[\w@.[\]-]+)*\.[A-Za-z][\w]{0,9}\b/g;
/** `was`: the name the document gives a file that has been renamed since. `outdated`: what became of
 *  the decision this line was written for. */
export interface SpecPassage { rel: string; line: number; heading: string; text: string; was?: string; outdated?: string; /** Other specs that name the file and are not shown. */ also?: string[] }
const baseName = (f: string): string => f.slice(f.lastIndexOf("/") + 1);
const extension = (f: string): string => f.slice(f.lastIndexOf(".") + 1);
/** How a document's name for a file is read: the file, null for one two files share, and undefined
 *  for one no file has. */
function fileNames(files: readonly string[]): (name: string) => string | null | undefined {
  const known = new Set(files), byName = new Map<string, string | null>();
  for (const f of files) byName.set(baseName(f), byName.has(baseName(f)) ? null : f);
  return (name) => {
    if (known.has(name)) return name;
    const only = byName.get(baseName(name));
    return only && !(only === name || only.endsWith(`/${name}`)) ? undefined : only;
  };
}
const namesIn = (line: string): string[] => [...line.matchAll(CODE)].map(([raw]) => raw.replace(/^(?:\.{1,2}\/)+/, ""));

/** Names in the specs that look like code files of this project and fit none of them. */
export function unknownNames(docs: readonly Doc[], files: readonly string[]): string[] {
  const read = fileNames(files), kinds = new Set(files.map(extension));
  return [...new Set(docs.filter((d) => docKind(d) === "spec").flatMap(docSections).flatMap((s) => s.lines).flatMap(namesIn))]
    .filter((name) => kinds.has(extension(name)) && !/\.mdx?$/i.test(name) && read(name) === undefined);
}

/** Code file -> the spec sections that name it, those about the fewest files first, then the
 *  newest. `moved`: what a file is called now, by the name a document still gives it. `show`: how
 *  many for each file; the last one names the documents left out. */
export function specPassages(docs: readonly Doc[], files: readonly string[], moved: ReadonlyMap<string, string> = new Map(), show = Infinity, changed: (rels: string[]) => ReadonlyMap<string, number> = () => new Map()): Map<string, SpecPassage[]> {
  const read = fileNames(files);
  const found = new Map<string, (SpecPassage & { names: number })[]>();
  for (const s of docs.filter((d) => docKind(d) === "spec").flatMap(docSections)) {
    const here = new Map<string, { line: number; text: string; was?: string }>();
    for (const [i, line] of s.lines.entries()) for (const name of namesIn(line)) {
      const same = read(name), file = same ?? moved.get(name);
      if (file && !/\.mdx?$/i.test(file) && !here.has(file)) here.set(file, { line: s.line + i, text: wrapped(s.lines, i), ...(same ? {} : { was: name }) });
    }
    for (const [file, at] of here) (found.get(file) ?? found.set(file, []).get(file)!).push({ rel: s.rel, heading: s.heading, ...at, names: here.size });
  }
  const crowded = [...found.values()].filter((all) => all.length > show).flat();
  const at = crowded.length ? changed([...new Set(crowded.map((p) => p.rel))]) : new Map<string, number>();
  return new Map([...found].map(([file, all]) => {
    const sorted = all.sort((a, b) => a.names - b.names || (at.get(b.rel) ?? 0) - (at.get(a.rel) ?? 0) || a.line - b.line).map(({ names: _, ...p }): SpecPassage => p);
    const shown = sorted.slice(0, show), also = [...new Set(sorted.slice(show).map((p) => p.rel))].filter((rel) => !shown.some((p) => p.rel === rel));
    if (also.length) shown.at(-1)!.also = also;
    return [file, shown];
  }));
}

/** The document marked as a spec, everything else in it untouched; null when its front matter can't
 *  be read or says something else about Hunch. */
export function markSpec(text: string): string | null {
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = text.slice(bom.length);
  const head = frontMatter(text);
  if (!head) return /^---[ \t]*\r?\n/.test(body) ? null : `${bom}---${eol}hunch: spec${eol}---${eol}${eol}${body}`;
  if (head.has("hunch")) return head.get("hunch")!.toLowerCase() === "spec" ? text : null;
  return `${bom}${body.replace(/^---[ \t]*\r?\n/, (open) => `${open}hunch: spec${eol}`)}`;
}

/** Withdrawn, and nothing took its place. */
export function withdrawnOnly(decisions: readonly Decision[]): Decision[] {
  const taken = new Set(decisions.flatMap((d) => d.supersedes ?? []));
  return decisions.filter((d) => (d.status === "superseded" || d.status === "rejected") && !!d.valid_to && !d.superseded_by && !taken.has(d.id));
}

/** Lines of a document meant to hold today that name a decision as if it still stood. `gone`: the
 *  decisions that were replaced or withdrawn. */
export function namesGone(doc: Doc, gone: ReadonlyMap<string, Decision>): { line: number; id: string }[] {
  if (!doc.text.includes("dec_") || byHunch(doc.text) || docKind(doc) === "history") return [];
  const out: { line: number; id: string }[] = [];
  for (const s of docSections(doc)) for (const [i, line] of s.lines.entries()) {
    // Topic markers have their own check.
    if (line.includes("hunch:topic")) continue;
    for (const [id] of line.matchAll(/\bdec_[0-9a-f]{10}\b/g)) {
      const d = gone.get(id);
      if (d && !(d.superseded_by ? line.includes(d.superseded_by) || REPLACED.test(line) : tellsItIsGone(line))) out.push({ line: s.line + i, id });
    }
  }
  return out;
}
