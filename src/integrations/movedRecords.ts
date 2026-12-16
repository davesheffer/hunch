/**
 * After records move from the public store to the private overlay (`hunch memory-policy migrate`),
 * the committed grounding docs must not keep publishing their rule lines. Reports ids and file
 * names only, never a record's text.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EntityKind } from "../core/types.js";
import { foreignRepoEnv } from "../extractors/git.js";
import type { HunchStore } from "../store/hunchStore.js";
import { renderedRules, stripManagedSection } from "./claudemd.js";
import { GROUNDING_DOC_PATHS, refreshExistingGrounding } from "./providers.js";

export interface GroundingMoveRefresh {
  changed: string[];
  /** Docs that could not be read or written. */
  failed: Array<{ doc: string; error: string }>;
  /** Docs that still hold the rule line of a private-only constraint, in the managed block or outside it. */
  published: Array<{ doc: string; ids: string[]; inBlock: boolean; outside: boolean }>;
  /** Generated files that name a private-only record; null when they could not be checked. */
  generated: string[] | null;
}

function privateOnlyIds(store: HunchStore, kind: EntityKind): string[] {
  const open = new Set(store.recsInHome(kind, "public").map((r) => r.id));
  return store.recsInHome(kind, "private").map((r) => r.id).filter((id) => !open.has(id));
}

/** The docs on disk that hold a rendered rule line of one of `ids`. */
function auditDocs(root: string, ids: ReadonlySet<string>): Pick<GroundingMoveRefresh, "failed" | "published"> {
  const out: Pick<GroundingMoveRefresh, "failed" | "published"> = { failed: [], published: [] };
  const shown = (text: string): string[] => renderedRules(text).map((rule) => rule.id).filter((id) => ids.has(id));
  for (const path of GROUNDING_DOC_PATHS) {
    const doc = join(path); // native separators, as refreshExistingGrounding names docs
    const file = join(root, doc);
    if (!existsSync(file)) continue;
    try {
      const text = readFileSync(file, "utf8");
      const all = shown(text);
      const outside = shown(stripManagedSection(text));
      if (all.length) out.published.push({ doc, ids: [...new Set(all)], inBlock: all.length > outside.length, outside: outside.length > 0 });
    } catch (error) {
      out.failed.push({ doc, error: (error as Error).message });
    }
  }
  return out;
}

/** Generated wiki pages and exports (tracked or not, not ignored) that name one of `ids`. */
function generatedNaming(root: string, ids: readonly string[]): string[] | null {
  if (!ids.length) return [];
  const names = (text: string, id: string): boolean =>
    text.split(id).some((after, i, parts) => i > 0 && !/\w$/.test(parts[i - 1]!) && !/^\w/.test(after));
  try {
    return execFileSync("git", ["-C", root, "-c", "grep.fullName=false", "grep", "--no-color", "--untracked", "-lzF", "-e", "<!-- hunch:generated", "-e", "<!-- hunch:wiki ", "--", "*.md", "*.html", ":(exclude).hunch"], {
      encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024,
    }).split("\0").filter(Boolean).filter((file) => {
      const text = readFileSync(join(root, file), "utf8");
      return /<!-- hunch:(?:generated|wiki )/.test(text.slice(0, 1000)) && ids.some((id) => names(text, id));
    });
  } catch (error) {
    return (error as { status?: number }).status === 1 ? [] : null; // 1 = no match
  }
}

/** Rewrite the existing grounding docs from the public store, a newer Hunch's block included, and
 *  check what is on disk. When nothing moved, only a doc whose block shows a private rule is rewritten. */
export function refreshGroundingAfterMove(root: string, store: HunchStore, moved: boolean): GroundingMoveRefresh {
  const rules = new Set(privateOnlyIds(store, "constraints"));
  const only = moved ? undefined : new Set(auditDocs(root, rules).published.filter((p) => p.inBlock).map((p) => p.doc));
  const failed: GroundingMoveRefresh["failed"] = [];
  const changed = refreshExistingGrounding(root, store, { force: true, failed, only });
  const after = auditDocs(root, rules);
  const ids = (["decisions", "bugs", "findings", "runbooks"] as const).flatMap((kind) => privateOnlyIds(store, kind));
  return {
    changed,
    failed: [...failed, ...after.failed.filter((f) => !failed.some((g) => g.doc === f.doc))],
    published: after.published,
    generated: generatedNaming(root, [...rules, ...ids]),
  };
}
