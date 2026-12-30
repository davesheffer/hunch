/**
 * Auto-maintained CLAUDE.md (DESIGN.md §7, integration layer 2: "ambient
 * context loaded every session for free"). We own ONLY the region between the
 * HUNCH markers — any user-authored content outside it is preserved verbatim.
 */
import { readFileSync, existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync } from "node:fs";
import { writeFileAtomic, sameBytesRewriteIsNoop } from "../core/io.js";
import { lineEolAt, withEol } from "../core/eol.js";
import { basename, join, dirname, isAbsolute, relative, resolve } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import { wikiSummary } from "../wiki/wiki.js";
import { PolicyRepository } from "../constitution/repository.js";
import { renderCountsMatch, parseGroundingCounts, groundingTemplate, groundingVariant, GROUNDING_VARIANT_LEAN } from "../core/groundingLag.js";
import { hunchPaths } from "../core/paths.js";
import { memoryPolicy, readAutoCommitPolicy, readConfig } from "../core/config.js";
import type { EntityFor, EntityKind } from "../core/types.js";
import { hookSwitch } from "../core/hookSwitches.js";
import type { GroundingCounts } from "../core/groundingLag.js";

export const HUNCH_START = "<!-- HUNCH:START — auto-generated, do not edit by hand -->";
export const HUNCH_END = "<!-- HUNCH:END -->";
const START = HUNCH_START;
const END = HUNCH_END;

/** Version of the block's PROSE. Bump it whenever renderHunchSection's wording
 *  changes. A block without the stamp is template 1. Skips 3-7: pre-release builds
 *  stamped 4 and 7, so it must stay monotonic across release and pre-release lines. */
export const GROUNDING_TEMPLATE = 13;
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
 *  Returns the section to write. */
export function preserveNewerTemplate(existing: string, section: string): string {
  const iStart = existing.indexOf(START);
  const iEnd = existing.indexOf(END);
  if (iStart < 0 || iEnd <= iStart) return section;
  const current = existing.slice(iStart, iEnd + END.length);
  if (groundingTemplate(current) <= groundingTemplate(section)) return section;
  // Never republish an invariant this version no longer renders: a constraint that
  // was retired, deleted, or moved to the private overlay drops out of the kept list.
  const rendered = new Set(section.split(/\r?\n/).map((line) => INVARIANT_LINE_RE.exec(line)?.[1]).filter(Boolean));
  const eol = current.includes("\r\n") ? "\r\n" : "\n";
  const lines = current.split(/\r?\n/).filter((line) => {
    const id = INVARIANT_LINE_RE.exec(line)?.[1];
    return !id || rendered.has(id);
  });
  // A heading left with no invariants under it goes too.
  const h = lines.findIndex((line) => line.startsWith(INVARIANTS_HEADING));
  if (h >= 0 && !lines.slice(h + 1).some((line) => INVARIANT_LINE_RE.test(line))) {
    lines.splice(lines[h - 1] === "" ? h - 1 : h, lines[h - 1] === "" ? 2 : 1);
  }
  const kept = lines.join(eol);
  const have = parseGroundingCounts(kept);
  const next = parseGroundingCounts(section);
  // Unreadable counts leave the counts sentence as written rather than downgrading
  // the block (two versions would flip-flop); `hunch grounding` reports countsReadable: false.
  return have && next ? kept.replace(have.match, next.match) : kept;
}

const INVARIANTS_HEADING = "### ⛔ Top invariants";
/** A Top-invariants line; group 1 is its constraint id: any id the store can hold as a file name. */
const INVARIANT_LINE_RE = /^- \*\*\[[a-z]+\]\*\* .*; ([A-Za-z0-9][A-Za-z0-9._-]*)\)_\r?$/;

/** The rendered rule lines of a doc with their constraint ids. */
export function renderedRules(text: string): Array<{ id: string; line: string }> {
  return text.split(/\r?\n/).flatMap((line) => {
    const id = INVARIANT_LINE_RE.exec(line)?.[1];
    return id ? [{ id, line }] : [];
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

/** Judged by committed files only, so every clone writes the same sentence whether or not it can
 *  reach that memory. */
export function memoryKeptElsewhere(root: string): boolean {
  return existsSync(join(root, ".hunch", "team.json")) || memoryPolicy(readConfig(hunchPaths(root))).home === "overlay";
}

/** The records the committed block may tell: those with a file in this checkout, and with next-commit
 *  also those the next commit of this branch brings the file of. What another worktree recorded and
 *  never committed is neither (#783). */
export function committedRecords(store: HunchStore, root: string | undefined): <K extends EntityKind>(kind: K) => EntityFor[K][] {
  const waiting = !!root && readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit";
  return (kind) => store.json.loadFiles(kind, waiting);
}

function renderSectionFresh(store: HunchStore, root: string | undefined, variant: "lean" | "full", carry?: GroundingCarry): string {
  const lean = variant === "lean";
  const records = committedRecords(store, root);
  const local = records("constraints")
    .filter((c) => c.status !== "retired" && !c.valid_to)
    .sort((a, b) => sev(b.severity) - sev(a.severity))
    .slice(0, TOP_INVARIANTS)
    .map((c) => ({ id: c.id, line: ruleLine(c) }));
  const lineSev = (line: string): number => sev(/\[([a-z]+)\]/.exec(line)?.[1] ?? "");
  const rules = [...(carry?.rules ?? []), ...local].map((r) => r.line).sort((a, b) => lineSev(b) - lineSev(a)).slice(0, TOP_INVARIANTS);

  const counts: GroundingCounts = carry?.counts ?? {
    decisions: records("decisions").length,
    bugs: records("bugs").length,
    constraints: records("constraints").length,
    components: records("components").length,
    // Public policies only: private-overlay policies must not change the committed block.
    policies: root ? new PolicyRepository(root, store).listPolicies({ publicOnly: true }).length : 0,
    findings: records("findings").filter((f) => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled").length,
  };

  // Name the policy tools only where the MCP server registers them by default
  // (src/mcp/toolset.ts: on once the repo holds a policy). Only committed evidence counts:
  // env and the gitignored .hunch/config.json would make the committed block differ by
  // machine. No root (a bare render) keeps the full list.
  const policyTools = !root || counts.policies > 0;

  // A repository that keeps its memory elsewhere must not claim there is none. The file is
  // committed and the records may not be, so a count is dated, never a claim about this checkout.
  const holds = !root || !memoryKeptElsewhere(root) ? `When this file was last written, its memory held ${renderCountsMatch(counts)}; a checkout without the records in \`.hunch/\` has fewer.`
    : Object.entries(counts).some(([kind, n]) => kind !== "components" && n > 0)
      ? `When this file was last written, this repository held ${renderCountsMatch(counts)}; the rest of the memory is kept outside it, where the \`hunch_*\` tools read it.`
      : "Its memory is kept outside this repository; the `hunch_*` tools read it from there.";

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
      `This repo has **Hunch**, a graph of *why* the code is the way it is. ${holds}`,
    );
    lines.push("");
    lines.push(LEAN_CONTRACT);
    pushInvariants(lines, rules);
    lines.push(END);
    return lines.join("\n");
  }
  lines.push(
    `This repo has **Hunch**, a graph of *why* the code is the way it is. ${holds} Use the \`hunch_*\` MCP tools by moment:`,
  );
  lines.push("");
  lines.push("- **Start:** reuse the task ID the prompt hook printed. Each file's rules, decisions and past bugs then arrive by themselves when you work on it: no lookup first. With no hook, `hunch_context(target, title)` starts the task in the same call. Orient with `hunch_structure`, `hunch_workspaces`, `hunch_runbook(task)`. When the prompt hook raises an escalation this task touches, ask the user; silence is never approval. `hunch_escalations()` lists the rest.");
  lines.push("- **Design:** `hunch_why(target)` (includes what was rejected), `hunch_why(topic, view: \"current\")`, `hunch_why(symptom, view: \"bugs\")`, `hunch_compare(candidates)`, `hunch_query(query)`.");
  lines.push("- **Edit:** `hunch_check_constraints(scope)`, `hunch_blast_radius(target)`, `hunch_findings(scope?)`.");
  lines.push(
    "- **Merge:** `hunch_merge_verdict(base?)`, with views `impact` and `conformance`." +
      (policyTools ? " Policy review: `hunch_policy(view, policy_id?)`, `hunch policy plan <id>`; only a human activates a policy." : ""),
  );
  lines.push("- **Record:** `hunch_capture_decision` → `hunch_record_decision`; `hunch_record_correction` turns a human correction into an enforced rule; `hunch_record_finding` keeps an observation with evidence, or `thinking` the user has not decided yet. Pass the task_id.");
  lines.push("- **Finish:** when a `task verify` command was printed, run checks through it; otherwise run them as usual. When the prompt hook said the stop hook closes the task, you are done; otherwise, or for a task you started, call `hunch_task(action: \"finish\", task_id)` and show its card verbatim. Its `applications` schema carries the claim rules.");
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
  lines.push("_Records carry provenance and confidence; treat low-confidence items as advisory._");
  lines.push(END);
  return lines.join("\n");
}

const LEAN_CONTRACT =
  'Its hooks bring each file\'s rules, decisions and past bugs by themselves: no lookup first. Only without a prompt hook: `hunch_context(target, title)` first, `hunch_check_constraints(scope)` before editing shared code, `hunch_task(action: "finish", task_id)` last, its card shown verbatim. Run checks through a `task verify` command if one was printed.';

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

/** One Top-invariants rule line; also the post-compaction rule list's format (core/compactRules.ts). */
export function ruleLine(c: { severity: string; status?: string; statement: string; scope: string[]; id: string }): string {
  return `- **[${c.severity}]**${c.status === "draft" ? " (draft)" : ""} ${c.severity === "blocking" ? c.statement : clip(c.statement, INVARIANT_CHARS)} _(scope: ${c.scope.join(", ") || "repo"}; ${c.id})_`;
}

/** How many rules the always-loaded block lists. */
const TOP_INVARIANTS = 8;

function pushInvariants(lines: string[], rules: string[]): void {
  if (!rules.length) return;
  lines.push("");
  lines.push(INVARIANTS_HEADING + " (do not break)", ...rules);
}

/** `force` replaces a newer template's block; `carry` keeps committed counts and rules. */
export interface SectionWriteOptions {
  force?: boolean;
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
  if (!opts?.force) section = preserveNewerTemplate(content, section);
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

/** The file behind a grounding doc: a team that links one to another (`CLAUDE.md -> AGENTS.md`)
 *  keeps its link. A link out of the repository is not followed: what is there serves other projects. */
export function docFile(root: string, rel: string): string {
  const file = join(root, rel);
  try {
    let to: string;
    if (lstatSync(file).isSymbolicLink()) to = readlinkSync(file);
    else {
      // Git without symlinks (Windows) checks a link out as a file holding only the target's name.
      to = lstatSync(file).size < 200 ? readFileSync(file, "utf8") : "";
      if (!/^\S+\.md$/.test(to) || !existsSync(resolve(dirname(file), to))) return file;
    }
    const target = resolve(dirname(file), to), there = existsSync(target);
    const inRepo = there ? relative(realpathSync(root), realpathSync(target)) : relative(root, target);
    return !inRepo || isAbsolute(inRepo) || /^\.\.(?:[\\/]|$)/.test(inRepo) ? file : join(root, inRepo);
  } catch { return file; }
}

/** Does CLAUDE.md bring AGENTS.md in with `@AGENTS.md`? Then one block serves both. */
export function claudeImportsAgents(root: string): boolean {
  const file = docFile(root, "CLAUDE.md"), agents = docFile(root, "AGENTS.md");
  if (file === agents) return false;
  // Claude Code reads no import inside code.
  const text = (readIfExists(file) ?? "").replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
  return /(?:^|\s)@(?:\.\/)?AGENTS\.md(?![\w/-])/m.test(text);
}

/** CLAUDE.md without the block: AGENTS.md, which it imports, has it. */
function withoutSection(text: string): string {
  const rest = stripManagedSection(text);
  return rest === text ? text : `${rest.trimEnd()}${lineEolAt(text)}`;
}

/** Insert/replace the HUNCH section in CLAUDE.md, preserving everything else. */
export function updateClaudeMd(root: string, store: HunchStore, opts?: SectionWriteOptions): string {
  const file = docFile(root, "CLAUDE.md"), at = claudeImportsAgents(root) ? docFile(root, "AGENTS.md") : file;
  if (at !== file) {
    const text = readFileSync(file, "utf8"), rest = withoutSection(text);
    if (rest !== text) writeGroundingFile(file, rest);
  }
  return upsertSection(at, renderHunchSection(store, root, readIfExists(at), opts?.carry), at === file ? `# ${basename(root)}` : "# AGENTS.md", opts);
}

/** The content updateClaudeMd writes to CLAUDE.md, without writing it. */
export function planClaudeMd(root: string, store: HunchStore, opts?: SectionWriteOptions): string {
  if (claudeImportsAgents(root)) return withoutSection(readFileSync(join(root, "CLAUDE.md"), "utf8"));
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
