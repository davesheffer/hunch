/**
 * Repo-doc scanner — the "specs" half of the doc≠graph spoke. Reads the repo's
 * own markdown (the same documents `hunch drift` uses) and grades every doc with
 * a DETERMINISTIC freshness status from signals that already exist:
 *
 *   - grounded   — carries `<!-- hunch:topic … -->` anchors and every pin points
 *                  at the CURRENT decision for its topic: safe to trust.
 *   - stale      — a pin points at a superseded/missing decision, the doc still
 *                  says "proposed / not yet implemented" while referencing shipped
 *                  code, or it references src files that no longer exist.
 *   - unverified — no anchors and no stale signal: Hunch can't vouch either way
 *                  (the honest tier; ground it by adding a topic marker).
 *
 * No semantic guessing and no LLM — same philosophy as drift.ts. The wiki uses
 * these statuses to become the trusted READING surface over the repo's docs
 * (route to grounded prose, warn on stale) without ever rewriting prose.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Decision } from "./types.js";
import { parseDocAnchors } from "./docanchors.js";
import { currentForTopic } from "./topics.js";
import { compareCodeUnits } from "./canonicalOrder.js";
import { isGeneratedPath } from "./codeFiles.js";
import { listedFiles } from "../extractors/git.js";

// Self-referential status declarations only. A bare "proposed" is too loose:
// the auto-generated grounding block in AGENTS.md legitimately DESCRIBES the
// proposed decision status ("candidate/proposed rules") and was graded stale
// for it — a false alarm in the machinery that polices false alarms.
export const STALE_MARKER = /\b(?:status|state)\s*[:\-—]\s*(?:proposed|draft)\b|\bnot yet implemented\b|\bno code yet\b/i;
export const SRC_REF = /\bsrc\/[A-Za-z0-9_\-/]+\.ts\b/g;

const MARKDOWN = /\.mdx?$/i;
/** Agent-facing prose in dot-folders: skills and commands rot against the memory like any document. */
const AGENT_DOCS = [".claude/skills", ".claude/commands"], AGENT_FILES = ["AGENTS.md", "CLAUDE.md"];

/** Why a markdown file of this folder is not read as one of its documents; null when it is. */
export function docLeftOut(rel: string): "not markdown" | "in a hidden folder" | "somebody else's or generated" | null {
  if (!MARKDOWN.test(rel)) return "not markdown";
  if (AGENT_DOCS.some((dir) => rel.startsWith(`${dir}/`))) return null;
  if (/(?:^|\/)\.[^/]+\//.test(rel)) return "in a hidden folder";
  // Inside a docs folder a name like "vendor" is a subject, not a package folder.
  const docs = /(?:^|\/)docs?\//i.exec(rel);
  const theirs = docs ? isGeneratedPath(rel.slice(0, docs.index + 1)) || rel.includes("node_modules/") : isGeneratedPath(rel);
  return theirs ? "somebody else's or generated" : null;
}

const MAX_DEPTH = 12, MAX_ENTRIES = 20_000;
/** Markdown below a folder, the nearest first. Bounded: outside Git it can be somebody's home folder. */
function walk(root: string, from: string): string[] {
  const out: string[] = [];
  let level = [from], seen = 0;
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries;
      try { entries = readdirSync(join(root, dir), { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (++seen > MAX_ENTRIES) return out;
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (!e.isDirectory()) { if (MARKDOWN.test(e.name)) out.push(rel); }
        else if (!e.name.startsWith(".") && !docLeftOut(`${rel}/x.md`)) next.push(rel);
      }
    }
    level = next;
  }
  return out;
}

/** The markdown documents of a project: what Git has or would take, wherever it lies. */
export function markdownDocs(root: string): Array<{ path: string; rel: string }> {
  const found = listedFiles(root, [":(icase)*.md", ":(icase)*.mdx"])?.filter((rel) => existsSync(join(root, rel))) ?? walk(root, "");
  // A project may keep these out of Git and still work by them.
  const all = new Set([...found, ...AGENT_FILES.filter((rel) => existsSync(join(root, rel))), ...AGENT_DOCS.flatMap((dir) => walk(root, dir))]);
  return [...all].filter((rel) => !docLeftOut(rel)).sort(compareCodeUnits).map((rel) => ({ path: join(root, rel), rel }));
}

export type DocStatus = "grounded" | "stale" | "unverified";

export interface RepoDoc {
  /** repo-relative POSIX path. */
  rel: string;
  /** First `# ` heading, or the path when the doc has none. */
  title: string;
  /** Topics the doc declares via hunch:topic markers. */
  topics: string[];
  /** src/*.ts files the doc mentions (the component-association signal). */
  srcRefs: string[];
  status: DocStatus;
  /** Human-readable reasons behind a "stale" grade (empty otherwise). */
  issues: string[];
}

/** Grade every repo doc. GENERATED wiki pages (hunch:wiki header) are views of
 *  the graph, not specs — they are excluded here and freshness-gated by their
 *  own manifest hash instead. */
export function scanRepoDocs(decisions: readonly Decision[], root: string): RepoDoc[] {
  const byId = new Map(decisions.map((d) => [d.id, d] as const));
  const out: RepoDoc[] = [];

  for (const doc of markdownDocs(root)) {
    let text: string;
    try {
      text = readFileSync(doc.path, "utf8");
    } catch {
      continue;
    }
    if (text.startsWith("<!-- hunch:wiki ")) continue; // generated view, not a spec

    const anchors = parseDocAnchors(text);
    const topics = [...new Set(anchors.map((a) => a.topic))];
    const srcRefs = [...new Set(text.match(SRC_REF) ?? [])];
    const issues: string[] = [];
    let groundedPins = 0;

    for (const a of anchors) {
      if (!a.pin) continue;
      const pinned = byId.get(a.pin);
      const current = currentForTopic(decisions, a.topic);
      const superseded = !!pinned && (pinned.status === "superseded" || !!pinned.superseded_by);
      if (!pinned) {
        issues.push(`line ${a.line}: pinned to ${a.pin} (topic "${a.topic}"), which does not exist`);
      } else if (superseded && current && current.id !== a.pin) {
        issues.push(`line ${a.line}: pinned to superseded ${a.pin}; current for "${a.topic}" is ${current.id}`);
      } else if (pinned.status === "rejected") {
        // The ledger tells readers to "Trust ✅". A doc pinned to an approach the team
        // explicitly REJECTED is the opposite of grounded — and the pre-edit hook, which
        // only injects live decisions, already disagrees with the ✅ this used to award.
        issues.push(`line ${a.line}: pinned to ${a.pin}, a REJECTED decision (topic "${a.topic}")${current ? `; current is ${current.id}` : ""}`);
      } else if (pinned.status === "proposed") {
        // Roadmap intent, not an in-force answer: it neither grounds the doc nor makes
        // it stale, so the doc falls to the honest "unverified" tier.
      } else if (!superseded) {
        groundedPins++;
      }
      // superseded with NO visible successor: this store cannot vouch either way
      // (the successor may live in a private overlay) → neither grounds nor stales,
      // mirroring drift's explicit-pin-plus-live-successor rule.
    }

    if (STALE_MARKER.test(text.slice(0, 1500)) && srcRefs.some((r) => existsSync(join(root, r)))) {
      issues.push("marked proposed/not-implemented but references shipped code");
    }
    const missing = srcRefs.filter((r) => !existsSync(join(root, r)));
    if (missing.length && missing.length === srcRefs.length) {
      // every code reference is gone — the doc describes code that no longer exists
      issues.push(`references only missing files (${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ", …" : ""})`);
    }

    const status: DocStatus = issues.length
      ? "stale"
      : anchors.length && (groundedPins > 0 || anchors.some((a) => !a.pin && currentForTopic(decisions, a.topic)))
        ? "grounded"
        : "unverified";

    const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? doc.rel;
    out.push({ rel: doc.rel, title, topics, srcRefs, status, issues });
  }
  return out.sort((a, b) => compareCodeUnits(a.rel, b.rel));
}
