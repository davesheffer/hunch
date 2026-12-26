/** When a decision is replaced: the paragraphs in this repository's own documents that may still say
 *  what it said, so whoever replaces it can bring them along in the same commit. Only looks. */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { markdownDocs } from "../core/docscan.js";
import { quoteRecord } from "../core/injectionScan.js";
import { docKind, specPassages, stillSaying, type Doc, type Paragraph, type SpecPassage } from "../core/livingDocs.js";
import type { Decision } from "../core/types.js";
import { commitThatAdded, linesAddedToDocs, trackedFiles } from "../extractors/git.js";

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
/** Code file -> what the team's specs say where they name it. Read again when the rule files are
 *  written; a hook takes what is kept, so opening a file costs no walk through the documents. */
export function specsByFile(root: string, opts: { again?: boolean } = {}): Map<string, SpecPassage[]> {
  const file = join(root, ...CACHE);
  if (!opts.again) {
    try {
      const kept: unknown = JSON.parse(readFileSync(file, "utf8"));
      return new Map(Array.isArray(kept) ? kept as [string, SpecPassage[]][] : []);
    } catch { return new Map(); }
  }
  const specs = readDocs(root).filter((d) => docKind(d) === "spec");
  const found = specs.length ? specPassages(specs, trackedFiles(root, [""])) : new Map<string, SpecPassage[]>();
  if (found.size || existsSync(file)) {
    try {
      mkdirSync(join(root, CACHE[0]!), { recursive: true });
      writeFileAtomic(file, JSON.stringify([...found].map(([f, all]) => [f, all.slice(0, MAX_SHOWN)])));
    } catch { /* only a cache */ }
  }
  return found;
}
