/**
 * Auto-maintained CLAUDE.md (DESIGN.md §7, integration layer 2: "ambient
 * context loaded every session for free"). We own ONLY the region between the
 * HUNCH markers — any user-authored content outside it is preserved verbatim.
 */
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { writeFileAtomic, sameBytesRewriteIsNoop } from "../core/io.js";
import { lineEolAt, withEol } from "../core/eol.js";
import { basename, join, dirname } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import { wikiSummary } from "../wiki/wiki.js";
import { PolicyRepository } from "../constitution/repository.js";
import { renderCountsMatch, parseGroundingCounts, groundingTemplate, groundingVariant, GROUNDING_VARIANT_LEAN } from "../core/groundingLag.js";
import { hookSwitch } from "../core/hookSwitches.js";
import type { GroundingCounts } from "../core/groundingLag.js";

export const HUNCH_START = "<!-- HUNCH:START — auto-generated, do not edit by hand -->";
export const HUNCH_END = "<!-- HUNCH:END -->";
const START = HUNCH_START;
const END = HUNCH_END;

/** Version of the block's PROSE. Bump it whenever renderHunchSection's wording
 *  changes. A block without the stamp is template 1. Skips 3-7: pre-release builds
 *  stamped 4 and 7, so it must stay monotonic across release and pre-release lines. */
export const GROUNDING_TEMPLATE = 8;
/** The pre-edit hook injects each in-scope invariant in full; the always-loaded
 *  list only has to name it (fnd_a65f71f38f, #369). Blocking statements are never
 *  clipped; others are cut at a word boundary within this many chars. */
const INVARIANT_CHARS = 200;

export { groundingTemplate };

/** Never downgrade a block's prose (fnd_f6875f475b). The post-commit capture runs
 *  the PINNED hunch, which can be older than the renderer that wrote the committed
 *  block (a branch that develops the renderer, or a repo whose pin lags its docs).
 *  When the existing block carries a newer template than `section`, keep its prose
 *  and move only the record counts, so the counts stay true without reverting text
 *  this version did not author. The preserved block keeps its wiki line and those
 *  Top-invariants lines whose constraint this version still renders.
 *  `rebuildRules` (records just left the public store) trusts no kept rule line at all: the
 *  whole list is replaced by this version's, when locateRuleList can place it.
 *  Returns the section to write. */
export function preserveNewerTemplate(existing: string, section: string, opts?: { rebuildRules?: boolean }): string {
  const iStart = existing.indexOf(START);
  const iEnd = existing.indexOf(END);
  if (iStart < 0 || iEnd <= iStart) return section;
  const current = existing.slice(iStart, iEnd + END.length);
  if (groundingTemplate(current) <= groundingTemplate(section)) return section;
  // Never republish an invariant this version no longer renders: a constraint that
  // was retired, deleted, or moved to the private overlay drops out of the kept list.
  const rendered = new Set(section.split(/\r?\n/).map((line) => INVARIANT_LINE_RE.exec(line)?.[1]).filter(Boolean));
  const eol = current.includes("\r\n") ? "\r\n" : "\n";
  const all = blockLines(current);
  const list = opts?.rebuildRules ? locateRuleList(all) : null;
  if (list) all.splice(list.start, list.end - list.start, ...ruleListLines(section));
  const lines = all.filter((line) => {
    const id = INVARIANT_LINE_RE.exec(line)?.[1];
    return !id || rendered.has(id);
  });
  // A heading left with no invariants under it goes too.
  const h = lines.findIndex((line) => line.startsWith(INVARIANTS_HEADING));
  if (h >= 0 && !lines.slice(h + 1).some((line) => INVARIANT_LINE_RE.test(line) || line === NO_RULES)) {
    lines.splice(lines[h - 1] === "" ? h - 1 : h, lines[h - 1] === "" ? 2 : 1);
  }
  if (lines.at(-1) !== "") lines.push(""); // the end marker gets a line of its own
  const kept = lines.join(eol) + END;
  const have = parseGroundingCounts(kept);
  const next = parseGroundingCounts(section);
  // Unreadable counts leave the counts sentence as written rather than downgrading
  // the block (two versions would flip-flop); `hunch grounding` reports countsReadable: false.
  return have && next ? kept.replace(have.match, next.match) : kept;
}

const INVARIANTS_HEADING = "### ⛔ Top invariants";
/** A Top-invariants line; group 1 is its constraint id. */
const INVARIANT_LINE_RE = /^- \*\*\[[a-z]+\]\*\* .*; (con_[A-Za-z0-9_]+)\)_\r?$/;

/** What a rule line or a rule list's heading can look like in a block this version did not write. */
const RULE_LIKE = /\bcon_[A-Za-z0-9_]+|[[(](?:blocking|warning|advisory)[\])]|^#{1,6}\s.*\b(?:invariants?|constraints?|rules?)\b/i;

const LIST_ITEM = /^\s*(?:[-*+•|>]|\d+[.)])/;
/** The bullets every known template writes around the list. */
const PROSE_ITEM = /^- (?:\*\*(?:Start|Design|Edit|Merge|Record|Finish):\*\*|To update Hunch)/;
/** Could this line outside the list be a rule, or open another list of them? */
const maybeRule = (line: string): boolean =>
  RULE_LIKE.test(line) || /^#{3,6}\s/.test(line) || (LIST_ITEM.test(line) && !PROSE_ITEM.test(line));

/** Stands under the heading when a rebuilt list is empty, so a later check still finds the list. */
const NO_RULES = "_No public rules are recorded._";

/** The lines of a block before its end marker, which may share its line with other content. */
const blockLines = (block: string): string[] => block.slice(0, block.indexOf(END)).split(/\r?\n/);

/** The Top-invariants list of a block: its heading and the list items under it (with their indented
 *  or blank-separated continuations). Null when it cannot be placed for certain: no heading, text
 *  that is not a list item where an item should start or end, or lines elsewhere that could be rules. */
function locateRuleList(lines: string[]): { start: number; end: number } | null {
  const start = lines.findIndex((line) => line.startsWith(INVARIANTS_HEADING));
  if (start < 0) return null;
  const isItem = (line: string): boolean => line === NO_RULES || (LIST_ITEM.test(line) && !PROSE_ITEM.test(line));
  let end = start + 1;
  for (let i = end; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "") continue;
    if (isItem(line) || (end > start + 1 && /^\s/.test(line))) { end = i + 1; continue; }
    // Text directly under an item continues it; text where the first item belongs may be a rule.
    if (!/^#{1,6}\s/.test(line) && (i === end || end === start + 1)) return null;
    break;
  }
  return lines.some((line, i) => (i < start || i >= end) && maybeRule(line)) ? null : { start, end };
}

/** This version's own list under its heading. */
function ruleListLines(section: string): string[] {
  const lines = blockLines(section);
  const start = lines.findIndex((line) => line.startsWith(INVARIANTS_HEADING));
  if (start < 0) return [`${INVARIANTS_HEADING} (do not break)`, "", NO_RULES];
  const list = lines.slice(start);
  while (list.at(-1) === "" || list.at(-1) === FOOTER) list.pop();
  return list;
}

/** The rendered rule lines of a doc with their constraint ids. */
export function renderedRules(text: string): Array<{ id: string; line: string }> {
  return text.split(/\r?\n/).flatMap((line) => {
    const id = INVARIANT_LINE_RE.exec(line)?.[1];
    return id ? [{ id, line }] : [];
  });
}

/** Can preserveNewerTemplate's `rebuildRules` replace this block's rule list? */
export const canRebuildRules = (block: string): boolean => locateRuleList(blockLines(block)) !== null;

/** May a block from a newer template list rules this version cannot account for? True when its list
 *  cannot be placed, or holds an item that is not a known rule line of a `publicIds` constraint. */
export function hasUnknownRules(block: string, publicIds: ReadonlySet<string>): boolean {
  const lines = blockLines(block);
  const list = locateRuleList(lines);
  if (!list) return true;
  return lines.slice(list.start + 1, list.end).some((line) => {
    if (!LIST_ITEM.test(line)) return false;
    const id = INVARIANT_LINE_RE.exec(line)?.[1];
    return !id || !publicIds.has(id);
  });
}

/** Remove the managed HUNCH section (markers inclusive), leaving only the
 *  user-authored surroundings. Lets a caller decide whether two versions of a
 *  doc differ ONLY in generated content (the stranded-grounding heal,
 *  fnd_b269d5c422): equal outside the block ⇒ regenerating cannot lose prose. */
export function stripManagedSection(text: string): string {
  const iStart = text.indexOf(START);
  const iEnd = text.indexOf(END);
  if (iStart < 0 || iEnd <= iStart) return text;
  return text.slice(0, iStart) + text.slice(iEnd + END.length);
}

/** The managed HUNCH section alone (the whole text when its markers are missing or malformed). */
export function managedSection(text: string): string {
  const iStart = text.indexOf(START);
  const iEnd = text.indexOf(END);
  return iStart < 0 || iEnd <= iStart ? text : text.slice(iStart, iEnd + END.length);
}

/** Committed values a render keeps instead of the local store's (#674: an untracked, smaller store). */
export interface GroundingCarry {
  counts: GroundingCounts;
  /** Committed rule lines to keep beside the local store's. */
  rules?: Array<{ id: string; line: string }>;
}

export function renderHunchSection(store: HunchStore, root?: string, existing?: string, carry?: GroundingCarry): string {
  const variant = resolveGroundingVariant(existing, root);
  return carry ? renderSectionFresh(store, root, variant, carry) : renderHunchSectionAs(store, root, variant);
}

/** Render in an explicit variant, ignoring the env: freshness checks judge a committed
 *  block against a render in the variant it was written in (stamp-driven). */
export function renderHunchSectionAs(store: HunchStore, root: string | undefined, variant: "lean" | "full"): string {
  if (!renderMemo || renderMemo.store !== store) return renderSectionFresh(store, root, variant);
  const key = `${variant}\0${root ?? ""}`;
  let section = renderMemo.sections.get(key);
  if (section === undefined) renderMemo.sections.set(key, section = renderSectionFresh(store, root, variant));
  return section;
}

/** Set only inside withGroundingRenderMemo: one render per variant for one store. */
let renderMemo: { store: HunchStore; sections: Map<string, string> } | null = null;

/** Run `fn` with renders of `store` memoized per variant and root. For a caller that
 *  renders several grounding docs in one synchronous pass while nothing a render reads
 *  (the store's records, policies, the wiki manifest, the switches) changes. */
export function withGroundingRenderMemo<T>(store: HunchStore, fn: () => T): T {
  const outer = renderMemo;
  renderMemo = { store, sections: new Map() };
  try { return fn(); } finally { renderMemo = outer; }
}

function renderSectionFresh(store: HunchStore, root: string | undefined, variant: "lean" | "full", carry?: GroundingCarry): string {
  const lean = variant === "lean";
  const local = store.json
    .loadAll("constraints")
    .filter((c) => c.status !== "retired" && !c.valid_to)
    .sort((a, b) => sev(b.severity) - sev(a.severity))
    .slice(0, 8)
    .map((c) => ({ id: c.id, line: ruleLine(c) }));
  const lineSev = (line: string): number => sev(/\[([a-z]+)\]/.exec(line)?.[1] ?? "");
  const rules = [...(carry?.rules ?? []), ...local].map((r) => r.line).sort((a, b) => lineSev(b) - lineSev(a)).slice(0, 8);

  const counts: GroundingCounts = carry?.counts ?? {
    decisions: store.json.loadAll("decisions").length,
    bugs: store.json.loadAll("bugs").length,
    constraints: store.json.loadAll("constraints").length,
    components: store.json.loadAll("components").length,
    // Public policies only: private-overlay policies must not change the committed block.
    policies: root ? new PolicyRepository(root, store).listPolicies({ publicOnly: true }).length : 0,
    findings: store.json.loadAll("findings").filter((f) => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled").length,
  };

  // Name the policy tools only where the MCP server registers them by default
  // (src/mcp/toolset.ts: on once the repo holds a policy). Only committed evidence counts:
  // env and the gitignored .hunch/config.json would make the committed block differ by
  // machine. No root (a bare render) keeps the full list.
  const policyTools = !root || counts.policies > 0;

  const lines: string[] = [];
  lines.push(START);
  lines.push(`<!-- hunch:template ${GROUNDING_TEMPLATE} -->`);
  if (lean) lines.push(GROUNDING_VARIANT_LEAN);
  lines.push("## 🧠 Hunch (Engineering Memory)");
  lines.push("");
  if (lean) {
    // Experimental lean block: the per-moment tool list repeats the MCP server's
    // instructions, which every MCP client already loads. Same template number on
    // purpose: a variant, not newer prose, so a default render may replace it.
    lines.push(
      "This repo has **Hunch**, a graph of *why* the code is the way it is. It holds " +
        `${renderCountsMatch(counts)}. The \`hunch_*\` MCP tools and hooks deliver it; their instructions say when.`,
    );
    lines.push("");
    lines.push(LEAN_CONTRACT);
    pushInvariants(lines, rules);
    lines.push(END);
    return lines.join("\n");
  }
  lines.push(
    "This repo has **Hunch**, a graph of *why* the code is the way it is. It holds " +
      `${renderCountsMatch(counts)}. Use the \`hunch_*\` MCP tools by moment:`,
  );
  lines.push("");
  lines.push("- **Start:** reuse the task ID and `task verify` command the prompt hook printed; with none, call `hunch_task(action: \"start\", title)` once. Then `hunch_context(target, task_id)` first. Orient with `hunch_structure`, `hunch_workspaces`, `hunch_runbook(task)`. When the prompt hook raises an escalation this task touches, ask the user; silence is never approval. `hunch_escalations()` lists the rest.");
  lines.push("- **Design:** `hunch_why(target)` (includes what was rejected), `hunch_current_decision(topic)`, `hunch_bug_lineage(symptom_or_symbol)`, `hunch_compare(candidates)`, `hunch_query(query)`.");
  lines.push("- **Edit:** `hunch_check_constraints(scope)`, `hunch_get_dependents(symbol)` / `hunch_blast_radius(target)`, `hunch_findings(scope?)`.");
  lines.push(
    "- **Merge:** `hunch_conformance()`, `hunch_pr_impact(base?)`, `hunch_merge_verdict`." +
      (policyTools ? " Policy review: `hunch_policy_evaluate`, `hunch_policy_plan(policy_id)`, `hunch_policy_card(policy_id)`, `hunch_policy_proof`; only a human activates a policy." : ""),
  );
  lines.push("- **Record:** `hunch_capture_decision` → `hunch_record_decision`; `hunch_record_correction` turns a human correction into an enforced rule; `hunch_record_finding` keeps an observation with evidence. Pass the task_id.");
  lines.push("- **Finish:** run checks through the `task verify` launcher. If the task used Hunch, you started it, or no host stop hook closes it, call `hunch_task(action: \"finish\", task_id)` and show its card verbatim. Its `applications` schema carries the claim rules.");
  lines.push("- To update Hunch, run `hunch update` from the repo root.");
  const wiki = root ? wikiSummary(root) : null;
  if (wiki) {
    lines.push("");
    lines.push(
      `📖 Component wiki: \`${wiki.dir}/\` (${wiki.pages} page(s)) — a GENERATED view of this graph; the graph stays the source of truth. Stale pages surface in \`hunch drift\`; regenerate with \`hunch wiki --heal\`.`,
    );
  }
  pushInvariants(lines, rules);
  lines.push("");
  lines.push(FOOTER);
  lines.push(END);
  return lines.join("\n");
}

const FOOTER = "_Records carry provenance and confidence; treat low-confidence items as advisory._";

const LEAN_CONTRACT =
  'Per task: reuse the hook\'s task or `hunch_task(action: "start", title)` once; `hunch_context(target, task_id)` first; `hunch_check_constraints(scope)` before editing shared code; run checks through the hook\'s `task verify` launcher; `hunch_task(action: "finish", task_id)` and show its card verbatim at the end; record only what the human decides or corrects.';

/** Lean variant: the block keeps the counts, one contract line and the Top
 *  invariants. Resolved at call time from HUNCH_LEAN_GROUNDING, then `.hunch/config.json`
 *  hooks.lean_grounding, then the default; see hookSwitches.ts. An explicit true → lean,
 *  false → full, "preserve" → the variant of the block being replaced (`existing`, the
 *  doc text or block), full when there is none.
 *  The default keeps an existing block's variant and writes lean only for a new block:
 *  an automatic full→lean rewrite on one branch conflicts with a counts bump on another
 *  (the merge driver resolves counts-only conflicts), and older Hunch versions read the
 *  same template stamp and would rewrite it back to full. Migrating is a deliberate
 *  `hunch switches lean_grounding on` + refresh, committed once. */
export function resolveGroundingVariant(existing?: string, root?: string): "lean" | "full" {
  const { value, source } = hookSwitch("lean_grounding", root);
  // Either marker, in any case, means a block exists (a lost or hand-edited marker must
  // not read as "no block" and flip it); its variant comes from the stamp when the
  // markers are malformed.
  const hasBlock = existing !== undefined && /<!--\s*hunch:(start|end)\b/i.test(existing);
  const wellFormed = existing !== undefined && existing.indexOf(START) >= 0 && existing.indexOf(END) > existing.indexOf(START);
  const kept = existing === undefined ? "full"
    : (wellFormed ? groundingVariant(existing) === "lean" : existing.includes(GROUNDING_VARIANT_LEAN)) ? "lean" : "full";
  if (source === "default") return hasBlock ? kept : "lean";
  if (value === "preserve") return kept;
  return value ? "lean" : "full";
}

/** MCP-side switch (the server has no existing block): lean unless the switch is false;
 *  "preserve" only concerns committed blocks, so the instructions stay lean. */
export function leanGroundingEnabled(root?: string): boolean {
  return hookSwitch("lean_grounding", root).value !== false;
}

function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

function ruleLine(c: { severity: string; status?: string; statement: string; scope: string[]; id: string }): string {
  return `- **[${c.severity}]**${c.status === "draft" ? " (draft)" : ""} ${c.severity === "blocking" ? c.statement : clip(c.statement, INVARIANT_CHARS)} _(scope: ${c.scope.join(", ") || "repo"}; ${c.id})_`;
}

function pushInvariants(lines: string[], rules: string[]): void {
  if (!rules.length) return;
  lines.push("");
  lines.push(INVARIANTS_HEADING + " (do not break)", ...rules);
}

/** `force` replaces a newer template's block; `rebuildRules` is preserveNewerTemplate's; `carry`
 *  keeps committed counts and rules (GroundingCarry). */
export interface SectionWriteOptions {
  force?: boolean;
  rebuildRules?: boolean;
  carry?: GroundingCarry;
}

/** Insert/replace the marker-delimited HUNCH section in a markdown doc, preserving
 *  all user-authored content outside the markers. Shared by CLAUDE.md, AGENTS.md,
 *  and .github/copilot-instructions.md so every assistant gets the same grounding. */
export function upsertSection(file: string, section: string, fallbackTitle: string, opts?: SectionWriteOptions): string {
  // Atomic: this file carries the USER'S prose around the managed block — a torn
  // write must not be able to truncate it (issue #43).
  writeGroundingFile(file, planSection(file, section, fallbackTitle, opts));
  return file;
}

/** Write a grounding doc, skipping a rewrite that would put back the same bytes
 *  (a CRLF checkout must not go mtime-dirty) when sameBytesRewriteIsNoop allows. */
export function writeGroundingFile(file: string, content: string): void {
  if (existsSync(file) && readFileSync(file).equals(Buffer.from(content, "utf8")) && sameBytesRewriteIsNoop(file)) return;
  mkdirSync(dirname(file), { recursive: true }); // e.g. .github/ for copilot-instructions
  writeFileAtomic(file, content);
}

/** The content upsertSection writes, without writing it. */
export function planSection(file: string, section: string, fallbackTitle: string, opts?: SectionWriteOptions): string {
  let content = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (!opts?.force) section = preserveNewerTemplate(content, section, opts);
  // User prose is spliced byte-for-byte; only the generated block (and the separators
  // we add) take one EOL: the existing block's, else the file's first line's, else LF.
  const iStart = content.indexOf(START);
  const iEnd = content.indexOf(END);
  if (iStart >= 0 && iEnd > iStart) {
    content = content.slice(0, iStart) + withEol(section, lineEolAt(content, iStart)) + content.slice(iEnd + END.length);
  } else if (iStart >= 0 || iEnd >= 0) {
    // partial/corrupt markers: strip stray marker lines, then append ONE clean section.
    const eol = lineEolAt(content, iStart >= 0 ? iStart : iEnd);
    const body = content.split("\n").filter((l) => !l.includes(START) && !l.includes(END)).join("\n").trimEnd();
    const block = withEol(section, eol);
    content = body ? `${body}${eol}${eol}${block}${eol}` : `${block}${eol}`;
  } else if (content.trim()) {
    const eol = lineEolAt(content);
    content = `${content.trimEnd()}${eol}${eol}${withEol(section, eol)}${eol}`;
  } else {
    const eol = lineEolAt(content);
    content = withEol(`${fallbackTitle}\n\n${section}\n`, eol);
  }
  return content;
}

/** Insert/replace the HUNCH section in CLAUDE.md, preserving everything else. */
export function updateClaudeMd(root: string, store: HunchStore, opts?: SectionWriteOptions): string {
  return upsertSection(join(root, "CLAUDE.md"), renderHunchSection(store, root, readIfExists(join(root, "CLAUDE.md")), opts?.carry), `# ${basename(root)}`, opts);
}

/** The content updateClaudeMd writes, without writing it. */
export function planClaudeMd(root: string, store: HunchStore, opts?: SectionWriteOptions): string {
  return planSection(join(root, "CLAUDE.md"), renderHunchSection(store, root, readIfExists(join(root, "CLAUDE.md")), opts?.carry), `# ${basename(root)}`, opts);
}

/** Cut at the last whitespace at or before `max - 1` chars, so a word is never split. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const cut = head.search(/\s\S*$/);
  return `${(cut > 0 ? text.slice(0, cut) : text.slice(0, max - 1)).trimEnd()}…`;
}

function sev(s: string): number {
  return ({ blocking: 3, warning: 2, advisory: 1 } as Record<string, number>)[s] ?? 0;
}
