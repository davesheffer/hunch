/** When a decision is replaced: the paragraphs in this repository's own documents that may still say
 *  what it said, so whoever replaces it can bring them along in the same commit. Only looks. */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { markdownDocs } from "../core/docscan.js";
import { quoteRecord } from "../core/injectionScan.js";
import { docKind, specPassages, stillSaying, unknownNames, type Doc, type Paragraph, type SpecPassage } from "../core/livingDocs.js";
import type { Decision } from "../core/types.js";
import { commitThatAdded, linesAddedToDocs, trackedFiles, whereMoved, writtenByMe } from "../extractors/git.js";

const MAX_SHOWN = 2;

/** The repository's hand-kept markdown. */
export function readDocs(root: string): Doc[] {
  return markdownDocs(root).flatMap(({ path, rel }) => { try { return [{ rel, text: readFileSync(path, "utf8") }]; } catch { return []; } });
}

export function docsStillSaying(root: string, old: Decision, next: Decision): Paragraph[] {
  const docs = readDocs(root);
  if (!docs.length) return [];
  // A decision saved in a chat names no commit; the one that carried its record is the same work.
  const origin = (d: Decision): string | null => d.commit ?? commitThatAdded(`.hunch/decisions/${d.id}.json`, root);
  const commit = origin(old);
  return stillSaying(docs, { ...old, commit }, next, commit ? linesAddedToDocs(commit, root) : new Map());
}

/** What to tell the assistant that just replaced `old`; "" when no document needs a look. */
export function docEchoNote(root: string, old: Decision, next: Decision): string {
  try {
    const found = docsStillSaying(root, old, next);
    if (!found.length) return "";
    const more = found.length - MAX_SHOWN;
    return `\n\nWritten for the replaced decision:\n${found.slice(0, MAX_SHOWN).map((p) => `- ${p.rel}:${p.line} ${quoteRecord(p.text, 240)}`).join("\n")}${more > 0 ? `\n- and ${more} more` : ""}\nWhere it still says the old thing, suggest the new wording to the user and change it in the same commit.`;
  } catch { return ""; } // The decision is saved; a document that can't be read must not undo that.
}

const CACHE = [".hunch-cache", "spec-passages.json"];
/** `moved`: names the specs give files that no longer have them, "" where git knows no new one.
 *  `offered`: the documents somebody was asked about already. */
interface Kept { files: [string, SpecPassage[]][]; moved: Record<string, string>; likely: string[]; offered?: string[] }
function kept(root: string): Kept | null {
  try {
    const k = JSON.parse(readFileSync(join(root, ...CACHE), "utf8")) as Kept;
    return Array.isArray(k?.files) && Array.isArray(k.likely) && typeof k.moved === "object" && k.moved ? k : null;
  } catch { return null; }
}
function keep(root: string, k: Kept): void {
  try {
    mkdirSync(join(root, CACHE[0]!), { recursive: true });
    writeFileAtomic(join(root, ...CACHE), JSON.stringify(k));
  } catch { /* only a cache */ }
}

/** The specs as they are now. Git is asked only about names it was not asked about before. */
export function readSpecs(root: string): { passages: Map<string, SpecPassage[]>; specs: string[]; likely: string[]; moved: Record<string, string> } {
  const docs = readDocs(root), kind = (k: string): Doc[] => docs.filter((d) => docKind(d) === k);
  const specs = kind("spec"), likely = kind("likely").map((d) => d.rel).sort();
  if (!specs.length) return { passages: new Map(), specs: [], likely, moved: {} };
  const files = trackedFiles(root, [""]), known = new Set(files), before = kept(root)?.moved ?? {};
  const names = unknownNames(specs, files), stillFits = (n: string): boolean => before[n] === "" || known.has(before[n] ?? "");
  const asked = whereMoved(names.filter((n) => !stillFits(n)), known, root);
  const moved = Object.fromEntries(names.map((n) => [n, stillFits(n) ? before[n]! : asked.get(n) ?? ""]));
  return { passages: specPassages(specs, files, new Map(Object.entries(moved).filter(([, to]) => to))), specs: specs.map((d) => d.rel).sort(), likely, moved };
}

/** Code file -> what the team's specs say where they name it. Read again when the rule files are
 *  written; a hook takes what is kept, so opening a file costs no walk through the documents. */
export function specsByFile(root: string, opts: { again?: boolean } = {}): Map<string, SpecPassage[]> {
  const had = kept(root);
  if (!opts.again) return new Map(had?.files);
  const { passages, specs, likely, moved } = readSpecs(root);
  // Where a team already marks its specs, the documents it left out were left out on purpose.
  const offered = had?.offered ?? (specs.length ? likely : undefined);
  if (had || passages.size || likely.length) {
    keep(root, { files: [...passages].map(([f, all]) => [f, all.slice(0, MAX_SHOWN)]), moved, likely, ...(offered ? { offered } : {}) });
  }
  return passages;
}

const MAX_OFFERED = 5;
/** Documents that read like a spec and that nobody was asked about, said once in each clone: all of
 *  them while the team marks none, later only a new one this person wrote. */
export function offerSpecs(root: string): string {
  const had = kept(root);
  if (!had) return "";
  const fresh = had.likely.filter((rel) => !had.offered?.includes(rel) && /^[\p{L}\p{N}_./ @()-]+$/u.test(rel));
  if (!fresh.length) return "";
  keep(root, { ...had, offered: [...new Set([...(had.offered ?? []), ...had.likely])] });
  const ask = had.offered ? fresh.filter((rel) => writtenByMe(rel, root)) : fresh;
  if (!ask.length) return "";
  const more = ask.length - MAX_OFFERED;
  return `These documents read like specs: ${ask.slice(0, MAX_OFFERED).join(", ")}${more > 0 ? ` and ${more} more (\`hunch specs\`)` : ""}. Marked as one, a spec's sentences reach you with the code they name. Once the user's request is done, ask in one line which of them still hold, then put \`hunch: spec\` in the front matter of those (the \`---\` block at the very top). Don't mark any without a yes.`;
}
