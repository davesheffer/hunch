/**
 * After records move from the public store to the private overlay (`hunch memory-policy migrate`),
 * no committed doc may keep publishing them. This refreshes the grounding docs and then checks, in
 * what is on disk, that no private-only record is left: in the docs, the generated wiki, and the
 * generated exports. It reports ids and file names only, never a private record's text.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { EntityKind } from "../core/types.js";
import { foreignRepoEnv } from "../extractors/git.js";
import type { HunchStore } from "../store/hunchStore.js";
import { outdatedPublicPages } from "../wiki/wiki.js";
import { GROUNDING_TEMPLATE, HUNCH_END, HUNCH_START, canRebuildRules, groundingTemplate, hasUnknownRules, managedSection, renderHunchSectionAs, renderedRules, stripManagedSection } from "./claudemd.js";
import { GROUNDING_DOC_PATHS, groundingRefreshSuppressed, refreshExistingGrounding } from "./providers.js";

/** Kinds whose prose a doc or a generated page can render, and the fields it comes from. */
const PROSE_KINDS = ["constraints", "decisions", "bugs", "findings", "runbooks"] as const satisfies readonly EntityKind[];
const PROSE_FIELDS = ["statement", "title", "decision", "context", "root_cause", "symptom", "observation", "task"] as const;
/** Shorter texts match ordinary prose; their records are still found by id. */
const MIN_TEXT = 12;
/** A shortened copy counts as the record's text from this many matching characters on (or fewer, when it ends in an ellipsis). */
const PREFIX = 40;

interface PrivateRecord {
  id: string;
  kind: EntityKind;
  /** Normalized texts; `shared` = the leading characters a public record or Hunch's own prose has too. */
  texts: Array<{ text: string; shared: number }>;
}

export interface GroundingMoveRefresh {
  changed: string[];
  failed: Array<{ doc: string; error: string }>;
  /** Docs whose newer-Hunch prose was kept, whose rule list was rebuilt, and that show no private record. */
  rebuilt: string[];
  /** Docs where rules this version cannot recognize may remain. */
  uncertain: Array<{ doc: string; why: string; newer: boolean }>;
  /** Docs that still show private records, inside Hunch's block and/or in the text around it. */
  published: Array<{ doc: string; ids: string[]; inBlock: boolean; outside: boolean }>;
  /** Generated wiki pages and exports that still show private records. */
  generated: Array<{ file: string; ids: string[]; fix: string }>;
  /** What could not be checked. */
  unchecked: Array<{ what: string; error: string }>;
}

/** Whitespace, case and markdown emphasis do not hide a copy. */
const normalize = (text: string): string => text.replace(/[*_`~\\]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

const proseOf = (record: object): string[] => PROSE_FIELDS
  .map((field) => (record as Record<string, unknown>)[field])
  .filter((value): value is string => typeof value === "string")
  .map(normalize)
  .filter((text) => text.length >= MIN_TEXT);

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

const isWord = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Every place `text` starts in normalized `doc` on a word boundary, with how many characters match. */
function* matches(doc: string, text: string): Generator<{ at: number; n: number }> {
  const head = text.slice(0, MIN_TEXT);
  for (let at = doc.indexOf(head); at >= 0; at = doc.indexOf(head, at + 1)) {
    if (isWord(text[0]) && isWord(doc[at - 1])) continue;
    yield { at, n: commonPrefix(doc.slice(at, at + text.length), text) };
  }
}

/** Longest common prefix of `text` with any of the `sorted` texts: a neighbour of its sorted place has it. */
function sharedPrefix(text: string, sorted: readonly string[]): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < text) lo = mid + 1; else hi = mid;
  }
  return Math.max(commonPrefix(text, sorted[lo] ?? ""), commonPrefix(text, sorted[lo - 1] ?? ""));
}

function privateOnlyRecords(root: string, store: HunchStore): PrivateRecord[] {
  const own = normalize([
    renderHunchSectionAs(store, undefined, "full"), renderHunchSectionAs(store, undefined, "lean"), renderHunchSectionAs(store, root, "full"),
  ].join("\n"));
  const open = PROSE_KINDS.flatMap((kind) => store.recsInHome(kind, "public") as Array<{ id: string }>);
  const openIds = new Set(open.map((r) => r.id));
  const openTexts = open.flatMap(proseOf).sort();
  return PROSE_KINDS.flatMap((kind) => (store.recsInHome(kind, "private") as Array<{ id: string }>)
    .filter((r) => !openIds.has(r.id))
    .map((r) => ({
      id: r.id,
      kind,
      texts: proseOf(r)
        .map((text) => ({ text, shared: Math.max(sharedPrefix(text, openTexts), ...[...matches(own, text)].map((m) => m.n)) }))
        .filter(({ text, shared }) => shared < text.length), // public already: not private
    })));
}

/** Does normalized `doc` hold the text, whole or shortened? */
function holdsText(doc: string, { text, shared }: PrivateRecord["texts"][number]): boolean {
  for (const { at, n } of matches(doc, text)) {
    if (n <= shared) continue;
    if (n >= PREFIX || (n === text.length && !(isWord(text[n - 1]) && isWord(doc[at + n]))) || /^\s?(?:…|\.\.\.)/.test(doc.slice(at + n))) return true;
  }
  return false;
}

const holdsId = (text: string, id: string): boolean =>
  new RegExp(`(?<![\\w-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(text);

/** Ids of the records `text` shows, by id or by text. */
function shownIn(text: string, records: readonly PrivateRecord[]): string[] {
  const doc = normalize(text);
  return records.filter((r) => holdsId(text, r.id) || r.texts.some((t) => holdsText(doc, t))).map((r) => r.id);
}

/** `none`: no Hunch block at all. `damaged`: its markers do not enclose exactly one block. */
function markers(text: string): "ok" | "none" | "damaged" {
  const starts = text.split(HUNCH_START).length - 1, ends = text.split(HUNCH_END).length - 1;
  if (!starts && !ends) return "none";
  return starts === 1 && ends === 1 && text.indexOf(HUNCH_END) > text.indexOf(HUNCH_START) ? "ok" : "damaged";
}

type DocAudit = Pick<GroundingMoveRefresh, "failed" | "uncertain" | "published"> & {
  /** Newer blocks whose rule list this version can place. */
  placed: string[];
};

function auditDocs(root: string, store: HunchStore, records: readonly PrivateRecord[], moved: boolean): DocAudit {
  const out: DocAudit = { failed: [], uncertain: [], published: [], placed: [] };
  const rules = records.filter((r) => r.kind === "constraints");
  const ruleIds = new Set(rules.map((r) => r.id));
  const publicIds = new Set(store.recsInHome("constraints", "public").map((c) => c.id));
  for (const path of GROUNDING_DOC_PATHS) {
    const doc = join(...path.split("/"));
    const file = join(root, doc);
    if (!existsSync(file)) continue;
    let text: string;
    try { text = readFileSync(file, "utf8"); } catch (error) {
      out.failed.push({ doc, error: (error as Error).message });
      continue;
    }
    const state = markers(text);
    const block = state === "ok" ? managedSection(text) : "";
    // Around the block is the user's own prose: a bare id there (a `hunch:topic` pin, a citation)
    // publishes nothing, so only a rule's text or a rendered rule line counts.
    const around = state === "ok" ? stripManagedSection(text) : text;
    const aroundText = normalize(around);
    const inBlock = block ? shownIn(block, records) : [];
    const outside = [...new Set([
      ...rules.filter((r) => r.texts.some((t) => holdsText(aroundText, t))).map((r) => r.id),
      ...renderedRules(around).map((r) => r.id).filter((id) => ruleIds.has(id)),
    ])];
    if (inBlock.length || outside.length) {
      out.published.push({ doc, ids: [...new Set([...inBlock, ...outside])], inBlock: inBlock.length > 0, outside: outside.length > 0 });
    }
    if (state === "damaged") {
      out.uncertain.push({ doc, newer: false, why: "its HUNCH:START / HUNCH:END markers are damaged, so old rule text may remain in the file; read all of it" });
    } else if (block && groundingTemplate(block) > GROUNDING_TEMPLATE) {
      if (canRebuildRules(block)) out.placed.push(doc);
      if ((moved || rules.length) && hasUnknownRules(block, publicIds)) out.uncertain.push({ doc, newer: true, why: "a newer Hunch wrote its block, and this version cannot tell for certain which lines are rules" });
    }
  }
  return out;
}

/** Every markdown file below `dir`, outside the store, git and installed packages. */
function markdownFiles(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) return [".git", ".hunch", "node_modules"].includes(e.name) ? [] : markdownFiles(root, rel);
    return e.isFile() && e.name.endsWith(".md") ? [rel] : [];
  });
}

/** Files carrying Hunch's generated marker near the top (ADR corpus, HLD): tracked or not, not ignored. */
function generatedExports(root: string): string[] {
  try {
    return execFileSync("git", ["-C", root, "grep", "--untracked", "-lzF", "hunch:generated", "--", "*.md", ":(exclude).hunch"], {
      encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024,
    }).split("\0").filter(Boolean);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return []; // no match
    return markdownFiles(root); // not a git repo
  }
}

function auditGenerated(root: string, store: HunchStore, records: readonly PrivateRecord[]): Pick<GroundingMoveRefresh, "generated" | "unchecked"> {
  const out: GroundingMoveRefresh["generated"] = [];
  const unchecked: GroundingMoveRefresh["unchecked"] = [];
  // A JSON syntax error quotes the text it failed on.
  const skip = (what: string, error: unknown) => unchecked.push({ what, error: error instanceof SyntaxError ? "invalid JSON" : (error as Error).message });
  let files: string[] = [];
  try { files = generatedExports(root); } catch (error) { skip("the generated exports", error); }
  for (const file of files) {
    let text: string;
    try { text = readFileSync(join(root, ...file.split("/")), "utf8"); } catch (error) { skip(file, error); continue; }
    if (!text.slice(0, 1000).includes("hunch:generated")) continue;
    const ids = shownIn(text, records);
    if (ids.length) out.push({ file, ids, fix: "a generated export: delete it, or write it again with `hunch export-adr` / `hunch export-hld`" });
  }
  // Last, because the wiki lists the repo's docs: the exports above are fixed first.
  try {
    for (const { page, text } of outdatedPublicPages(store, root)) {
      const ids = shownIn(text, records);
      if (ids.length) out.push({ file: page, ids, fix: "run `hunch wiki --heal`" });
    }
  } catch (error) {
    skip("the generated wiki", error);
  }
  return { generated: out, unchecked };
}

/** Refresh the existing grounding docs past the #674 count guard and check every committed rendering.
 *  Without a move in this run only a doc whose block shows a private record is rewritten, with its
 *  counts kept. A newer Hunch's block keeps its prose; its rule list is rebuilt. */
export function refreshGroundingAfterMove(root: string, store: HunchStore, moved: boolean): GroundingMoveRefresh {
  const records = privateOnlyRecords(root, store);
  const before = auditDocs(root, store, records, moved);
  const failed: GroundingMoveRefresh["failed"] = [];
  const only = moved ? undefined : new Set(before.published.filter((p) => p.inBlock).map((p) => p.doc));
  const changed = moved || only?.size
    ? refreshExistingGrounding(root, store, { allowLower: true, rebuildRules: true, failed, only })
    : [];
  if (!moved && !records.length) return { changed, failed, rebuilt: [], uncertain: [], published: [], generated: [], unchecked: [] };
  const after = auditDocs(root, store, records, moved);
  // A refresh repairs damaged markers by appending a clean block, which hides that old text stayed behind.
  const repaired = before.uncertain.filter((u) => !u.newer && !after.uncertain.some((a) => a.doc === u.doc));
  const bad = new Set([...failed, ...after.failed].map((f) => f.doc));
  const shows = new Set(after.published.map((p) => p.doc));
  // The list this run wrote needs no recognizing, whatever its rules look like.
  const rebuilt = groundingRefreshSuppressed(root) ? [] : before.placed.filter((doc) => (moved || only?.has(doc)) && !bad.has(doc));
  return {
    changed,
    failed: [...failed, ...after.failed.filter((f) => !failed.some((g) => g.doc === f.doc))],
    rebuilt: rebuilt.filter((doc) => !shows.has(doc)),
    uncertain: [...repaired, ...after.uncertain.filter((u) => !rebuilt.includes(u.doc))],
    published: after.published,
    ...auditGenerated(root, store, records),
  };
}
