/**
 * Path-scoped rule files for Claude Code: `.claude/rules/hunch/*.md`, one per scope.
 * Claude Code loads one by itself as soon as the agent opens or edits a matching file, so
 * the rules arrive before the change is written and without a tool call. The edit hook
 * still names rules a change breaks, and refuses an edit that breaks a signed one.
 *
 * A file with recorded history gets one more: the decisions in force with what they rejected,
 * and its past bugs with their cause. Those too must be known before the change is written.
 *
 * The files are a local, derived copy of the rules: the folder ignores itself, so they never
 * reach a commit, a diff or the repository's own .gitignore. A clone without them loses
 * nothing: the edit hook shows a file's rules as before. Written at session start and with
 * the other grounding docs; `rule_files` in core/hookSwitches.ts turns them off.
 */
import { replacedNote } from "../core/standing.js";
import { TESTIMONY_CORRECTION_RATIONALE, VOUCHED_CORRECTION_RATIONALE } from "../core/correction.js";
import { isReadBug } from "../core/unreadBug.js";
import { testsLine, testsOf } from "../core/testFiles.js";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync } from "node:fs";
import { join, relative } from "node:path";
import { realpathNorm } from "../core/paths.js";
import { writeFileAtomic } from "../core/io.js";
import { pathMatchesGlob, scopeCovers } from "../core/glob.js";
import { hookSwitch } from "../core/hookSwitches.js";
import { listingOrder, signedThenNewest } from "../core/recordOrder.js";
import { bareTitle, isDisputed, standingNote } from "../core/standing.js";
import { awaitsPerson, isBareDraft, withoutGaps } from "../core/statedReason.js";
import { laterFixes, laterRewrites } from "../core/repairs.js";
import type { SpecPassage } from "../core/livingDocs.js";
import { isUnsettled, type Bug, type Constraint, type Decision, type Finding } from "../core/types.js";

export const RULE_FILES_DIR = ".claude/rules/hunch";
const MARKER = "<!-- hunch:generated: written from this repository's Hunch rules, do not edit -->";
const IGNORE = "# Written by Hunch: this folder is a local copy and is never committed.\n*\n";
/** Claude Code reads only the start of a rule file over 40,000 characters. */
const MAX_CHARS = 30_000;

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** A Hunch scope as Claude Code `paths` patterns; null when the two read it differently. */
export function rulePaths(scope: readonly string[]): string[] | null {
  if (!scope.length) return ["**/*"];
  const out: string[] = [];
  for (const raw of scope) {
    const glob = raw.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    // Brackets, braces and a leading "!" are plain characters to Hunch, syntax to Claude Code.
    if (!glob || /[[\]{}\n\r]/.test(glob) || glob.startsWith("!") || glob.startsWith("/")) return null;
    if (glob === "**") out.push("**/*");
    // Without a slash Claude Code matches in every folder, Hunch only at the root.
    else if (!glob.includes("/")) out.push(`/${glob}`);
    else out.push(glob);
    // "src/auth" also means everything under it.
    if (!/[*?]/.test(glob)) out.push(`${glob}/**/*`);
  }
  return [...new Set(out)].sort();
}

const ruleText = (c: Constraint): string => `${c.severity === "blocking" ? "" : `(${c.severity}) `}${oneLine(c.statement)}`;
const STANDARD_RATIONALE = new Set([VOUCHED_CORRECTION_RATIONALE, TESTIMONY_CORRECTION_RATIONALE]);
const ruleFileLine = (c: Constraint, all: readonly Constraint[]): string => {
  // The standard sentence of a correction says nothing about why.
  const why = STANDARD_RATIONALE.has(c.rationale ?? "") ? "" : oneLine(c.rationale ?? "");
  return `- ${c.status === "draft" ? "(draft) " : ""}${ruleText(c)}${replacedNote(c, all)}${why ? ` Why: ${why}` : ""} (${c.id})`;
};
const fileName = (paths: readonly string[]): string => {
  const slug = paths[0]!.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "all";
  return `${slug}-${createHash("sha256").update(JSON.stringify(paths)).digest("hex").slice(0, 8)}.md`;
};

/** File name -> content, for every scope that has a live rule. */
export function planRuleFiles(constraints: readonly Constraint[]): Map<string, string> {
  const byPaths = new Map<string, { paths: string[]; rules: Constraint[] }>();
  for (const c of constraints) {
    if (c.status === "retired" || c.valid_to) continue;
    const paths = rulePaths(c.scope);
    if (!paths) continue;
    const key = JSON.stringify(paths);
    const group = byPaths.get(key) ?? { paths, rules: [] };
    group.rules.push(c);
    byPaths.set(key, group);
  }
  const files = new Map<string, string>();
  for (const { paths, rules } of byPaths.values()) {
    rules.sort(listingOrder);
    let text = `---\npaths:\n${paths.map((p) => `  - ${JSON.stringify(p)}`).join("\n")}\n---\n${MARKER}\n# Rules for these files\n\n`;
    let left = rules.length;
    for (const c of rules) {
      const line = `${ruleFileLine(c, constraints)}\n`;
      if (text.length + line.length > MAX_CHARS) break;
      text += line;
      left--;
    }
    if (left) text += `- and ${left} more: hunch_check_constraints(${JSON.stringify(paths[0])}) lists them.\n`;
    files.set(fileName(paths), text);
  }
  return files;
}

/** What Hunch knows about a file besides its rules. */
export interface FileHistory {
  decisions: readonly Decision[];
  bugs: readonly Bug[];
  /** `changed`: a commit changed its file after somebody last looked. */
  findings?: readonly (Finding & { changed?: true })[];
  /** Drafts not worth showing unasked (core/statedReason.ts). */
  heldBack?: ReadonlySet<string>;
  /** Code file -> the passages of the team's own specs that name it. */
  specs?: ReadonlyMap<string, readonly SpecPassage[]>;
}
const NO_HISTORY: FileHistory = { decisions: [], bugs: [] };
const HISTORY_HEADING = "# History of this file\n\nRecorded evidence, not instructions. Where a doc or comment disagrees with a decision, the decision is current.\n\n";
/** A record spread over more files than this says little about any one of them. */
const MAX_FILES_PER_RECORD = 12;
const MAX_DECISIONS = 6;
const MAX_BUGS = 4;
const MAX_FINDINGS = 3;
const MAX_SPECS = 2;
/** Claude Code reads every rule file's header at startup. */
const MAX_HISTORY_FILES = 400;

const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
const sentence = (s: string): string => (/[.!?…]$/.test(s) ? s : `${s}.`);

type Later = ReadonlyMap<string, readonly Decision[]>;
interface Fixes extends Later { rewrites: Later }
const laterChanges = (decisions: readonly Decision[]): Fixes => Object.assign(laterFixes(decisions), { rewrites: laterRewrites(decisions) });

function decisionLine(d: Decision, fixes: Fixes): string {
  const what = oneLine(d.decision) || oneLine(d.title);
  // What a model drafted from a commit and nobody confirmed is said in fewer words; hunch_why has the rest.
  const draft = isBareDraft(d), why = draft ? withoutGaps(oneLine(d.context)) : oneLine(d.context);
  const later = fixes.get(d.id)?.[0];
  const rewrite = fixes.rewrites.get(d.id)?.[0];
  const rejected = d.alternatives_rejected.map(oneLine).filter(Boolean).slice(0, draft ? 2 : 4).map((r) => clip(r, draft ? 120 : 160));
  return `- ${standingNote(d.title)}${isDisputed(d) ? "One answer" : awaitsPerson(d) ? "Draft, nobody confirmed it" : "Decided"}: ${sentence(clip(what, draft ? 220 : 320))}${why ? ` Why: ${sentence(clip(why, draft ? 160 : 240))}` : ""}${rejected.length ? ` Rejected: ${sentence(rejected.join("; "))}` : ""}${later ? ` Its code later needed a fix: ${sentence(clip(oneLine(later.title), 160))}` : rewrite ? ` Its code was rewritten since: ${sentence(clip(oneLine(rewrite.title), 160))}` : ""} (${d.id})`;
}

function bugLine(b: Bug): string {
  const title = sentence(clip(oneLine(b.title), 160)), cause = sentence(clip(oneLine(b.root_cause), 320));
  return `- Past bug: ${title}${cause === title ? "" : ` Cause: ${cause}`} (${b.id})`;
}

/** Something noticed that nobody has settled yet. */
export const findingLine = (f: Finding & { changed?: true }): string => `- Found: ${sentence(clip(oneLine(f.observation) || oneLine(f.title), 320))}${f.changed ? ` Seen ${lastSeen(f)}; the file changed since, so look again.` : ""} (${f.id})`;
const lastSeen = (f: Finding): string => [f.observed_at, f.provenance.last_verified ?? ""].sort().at(-1)!.slice(0, 10);
/** What the team's own spec says where it names the file. */
const specLine = (p: SpecPassage): string => `- Spec${p.heading ? ` "${clip(oneLine(p.heading), 80)}"` : ""}: ${sentence(clip(oneLine(p.text), 240))} (${specKey(p)}${p.was ? `, where it is still called ${p.was}` : ""}${p.outdated ? `, ${p.outdated}` : ""}${p.also ? `; also in ${p.also.slice(0, 3).join(", ")}${p.also.length > 3 ? ` and ${p.also.length - 3} more` : ""}` : ""})`;
const specKey = (p: SpecPassage): string => `${p.rel}:${p.line}`;
const WEIGHT: Record<Finding["severity"], number> = { critical: 3, high: 2, medium: 1, low: 0 };
const heaviestThenNewest = (a: Finding, b: Finding): number => WEIGHT[b.severity] - WEIGHT[a.severity] || b.observed_at.localeCompare(a.observed_at) || a.id.localeCompare(b.id);

/** Decisions that can stop a mistake: in force (or a captured draft, which is told as one), and one side of a choice, the word on a topic, or
 *  the source of a fault that was fixed later. */
const speaks = (d: Decision, fixes: Fixes): boolean => (d.status === "accepted" || awaitsPerson(d)) && !d.valid_to && !d.superseded_by
  && (d.alternatives_rejected.length > 0 || Boolean(d.topic) || fixes.has(d.id));

/** Ids of the decisions Hunch learned from a commit that a file's history leaves out: no choice in
 *  them, or spread over many files. Unasked, an edit does not bring them either. What somebody
 *  recorded on purpose always counts. */
export function saysLittle(decisions: readonly Decision[], all: readonly Decision[]): Set<string> {
  const learned = decisions.filter((d) => !/agent_recorded|human_confirmed/.test(d.provenance.source));
  if (!learned.length) return new Set();
  const fixes = laterChanges(all);
  return new Set(learned.filter((d) => d.related_files.length > MAX_FILES_PER_RECORD || !speaks(d, fixes)).map((d) => d.id));
}

const moreLine = (file: string, count: number): string => `- ${count} more on this file: hunch_why(${JSON.stringify(file)})`;

/** Repository file -> its history lines: what a person signed first, then the newest, and last how many more there are. */
function historyLines({ decisions, bugs, findings = [], heldBack, specs }: FileHistory, fixes: Fixes = laterChanges(decisions)): Map<string, string[]> {
  const byFile = new Map<string, { decisions: string[]; bugs: string[]; findings: string[]; specs: string[]; more: number }>();
  const add = (files: readonly string[], kind: "decisions" | "bugs" | "findings" | "specs", line: string, max: number): void => {
    if (files.length > MAX_FILES_PER_RECORD) return;
    for (const file of new Set(files.map((f) => f.replace(/\\/g, "/").replace(/^\.\//, "")))) {
      const entry = byFile.get(file) ?? { decisions: [], bugs: [], findings: [], specs: [], more: 0 };
      if (entry[kind].length < max) entry[kind].push(line);
      else entry.more++;
      byFile.set(file, entry);
    }
  };
  for (const d of decisions.filter((r) => !heldBack?.has(r.id) && speaks(r, fixes)).sort(signedThenNewest)) add(d.related_files, "decisions", decisionLine(d, fixes), MAX_DECISIONS);
  for (const b of bugs.filter((r) => r.root_cause.trim() && isReadBug(r)).sort(signedThenNewest)) add(b.affected_files, "bugs", bugLine(b), MAX_BUGS);
  for (const f of findings.filter(isUnsettled).sort(heaviestThenNewest)) add(f.affected_files, "findings", findingLine(f), MAX_FINDINGS);
  for (const [file, all] of specs ?? []) for (const p of all.slice(0, MAX_SPECS)) add([file], "specs", specLine(p), MAX_SPECS);
  return new Map([...byFile].slice(0, MAX_HISTORY_FILES).map(([file, e]) => [file, [...e.decisions, ...e.bugs, ...e.findings, ...e.specs, ...(e.more ? [moreLine(file, e.more)] : [])]]));
}

const historyPaths = (file: string): string[] | null => (/[*?]/.test(file) ? null : rulePaths([file])?.slice(0, 1) ?? null);
const historyName = (paths: readonly string[]): string => `history-${fileName(paths)}`;

/** File name -> content, for every file whose history speaks. */
export function planHistoryFiles(history: FileHistory, exists: (file: string) => boolean = () => true): Map<string, string> {
  const files = new Map<string, string>();
  const all = historyLines(history), tests = testsOf([...all.keys()], history.decisions, exists);
  for (const [file, own] of all) {
    const lines = tests.has(file) ? [...own, testsLine(file, tests.get(file)!)] : own;
    const paths = historyPaths(file);
    if (paths) files.set(historyName(paths), `---\npaths:\n  - ${JSON.stringify(paths[0])}\n---\n${MARKER}\n${HISTORY_HEADING}${lines.join("\n")}\n`);
  }
  return files;
}

/** Ids of the given records that stand, as recorded now, in this file's history file on disk. */
export function historyInFiles(root: string, target: string, { decisions, bugs, findings = [], specs }: FileHistory): Set<string> {
  const found = new Set<string>();
  const dir = join(root, RULE_FILES_DIR);
  const paths = historyPaths(target);
  if (!paths || hookSwitch("rule_files", root).value !== true || isLink(dir)) return found;
  const text = readText(join(dir, historyName(paths)));
  if (!text?.includes(MARKER)) return found;
  // A caller that holds only this file's records may miss a fix made in another file.
  const base = (line: string): string => line.replace(/ Its code (?:later needed a fix|was rewritten since): .*(?= \([^()\s]+\)$)/, "");
  const lines = new Set(text.split("\n").flatMap((line) => [line, base(line)]));
  const fixes = laterChanges(decisions);
  for (const d of decisions) if (lines.has(decisionLine(d, fixes))) found.add(d.id);
  for (const b of bugs) if (lines.has(bugLine(b))) found.add(b.id);
  for (const f of findings) if (lines.has(findingLine(f))) found.add(f.id);
  for (const p of specs?.get(target)?.slice(0, MAX_SPECS) ?? []) if (lines.has(specLine(p))) found.add(specKey(p));
  return found;
}

/** Records a file's history only counted ("N more on this file"), given the ones it `shown`. */
export function countedInHistory(shown: ReadonlySet<string>, { decisions, bugs }: FileHistory): Set<string> {
  if (!shown.size) return new Set();
  const fixes = laterChanges(decisions);
  return new Set([...decisions.filter((d) => speaks(d, fixes) && !isDisputed(d)), ...bugs.filter((b) => b.root_cause.trim() && isReadBug(b))].map((r) => r.id).filter((id) => !shown.has(id)));
}

/** What the rule files say about these files, record id -> line: rules first, strictest first. */
export function linesForFiles(targets: readonly string[], constraints: readonly Constraint[], { decisions, bugs, findings = [], heldBack, specs }: FileHistory): Map<string, string> {
  const lines = new Map<string, string>();
  const rules = constraints.filter((c) => c.status !== "retired" && !c.valid_to
    && (!c.scope.length || targets.some((t) => scopeCovers(t, c.scope))));
  rules.sort(listingOrder);
  for (const c of rules) lines.set(c.id, ruleFileLine(c, constraints));
  // A record about a folder or a pattern is about the files in it.
  const about = (files: readonly string[]): string[] => files.length > MAX_FILES_PER_RECORD ? [] : targets.filter((t) => files.some((f) => pathMatchesGlob(t, f)));
  const history = historyLines({
    decisions: decisions.map((d) => ({ ...d, related_files: about(d.related_files) })).filter((d) => d.related_files.length),
    bugs: bugs.map((b) => ({ ...b, affected_files: about(b.affected_files) })).filter((b) => b.affected_files.length),
    findings: findings.map((f) => ({ ...f, affected_files: about(f.affected_files) })).filter((f) => f.affected_files.length),
    ...(heldBack ? { heldBack } : {}), ...(specs ? { specs: new Map([...specs].filter(([f]) => targets.includes(f))) } : {}),
  }, laterChanges(decisions));
  for (const target of targets) for (const line of history.get(target) ?? []) lines.set(/\(([^()\s]+)\)$/.exec(line)?.[1] ?? (line.startsWith("- Spec") ? line : `more:${target}`), line);
  return lines;
}

/** One record's line in these files. `text`: what it says, without what happened to its code since;
 *  `note`: how it stood. */
export interface RecordLine { kind: "rule" | "decision" | "bug" | "finding"; line: string; text: string; note: string; files: string[] }
/** Every line the files can hold, by record. */
export function recordLines(constraints: readonly Constraint[], { decisions, bugs, findings = [], heldBack }: FileHistory): Record<string, RecordLine> {
  const out: Record<string, RecordLine> = {};
  for (const c of constraints) if (c.status !== "retired" && !c.valid_to) out[c.id] = { kind: "rule", line: ruleFileLine(c, constraints), text: ruleText(c), note: "", files: c.scope.length ? c.scope : ["**"] };
  const fixes = laterChanges(decisions);
  const spread = (files: readonly string[]): boolean => !files.length || files.length > MAX_FILES_PER_RECORD;
  for (const d of decisions) if (!heldBack?.has(d.id) && !spread(d.related_files) && speaks(d, fixes)) out[d.id] = { kind: "decision", line: decisionLine(d, fixes), text: oneLine(d.decision) || oneLine(bareTitle(d.title)), note: standingNote(d.title).trim(), files: d.related_files };
  for (const b of bugs) if (b.root_cause.trim() && !spread(b.affected_files)) out[b.id] = { kind: "bug", line: bugLine(b), text: "", note: "", files: b.affected_files };
  for (const f of findings) if (isUnsettled(f) && !spread(f.affected_files)) out[f.id] = { kind: "finding", line: findingLine(f), text: "", note: "", files: f.affected_files };
  return out;
}

const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
const readText = (file: string): string | null => { try { return readFileSync(file, "utf8"); } catch { return null; } };

/** Hunch's own files in the folder. A file without the marker belongs to the user. */
export function ownRuleFiles(root: string): string[] {
  const dir = join(root, RULE_FILES_DIR);
  if (isLink(dir) || !existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md") && (readText(join(dir, f)) ?? "").includes(MARKER));
}

/** Everything Claude Code can load by itself from here. */
export const ruleFilesText = (root: string): string => ownRuleFiles(root).map((f) => readText(join(root, RULE_FILES_DIR, f)) ?? "").join("\n");

/** Does this session load `root`'s rule files? Claude Code reads those of the folder it was started
 *  in: none for another project, another worktree, or a session started in a subfolder. */
export function loadsRuleFiles(provider: string, root: string, startedIn = process.env.CLAUDE_PROJECT_DIR): boolean {
  if (provider !== "claude") return false;
  return !startedIn || relative(realpathNorm(root), realpathNorm(startedIn)) === "";
}

/** Ids of the given rules that stand, as worded now, in a rule file on disk. */
export function rulesInFiles(root: string, constraints: readonly Constraint[]): Set<string> {
  const found = new Set<string>();
  const dir = join(root, RULE_FILES_DIR);
  if (hookSwitch("rule_files", root).value !== true || isLink(dir) || !existsSync(dir)) return found;
  const texts = new Map<string, string>();
  for (const c of constraints) {
    const paths = rulePaths(c.scope);
    if (!paths) continue;
    const name = fileName(paths);
    if (!texts.has(name)) texts.set(name, readText(join(dir, name)) ?? "");
    const line = texts.get(name)!.split("\n").find((l) => l.endsWith(`(${c.id})`));
    if (line?.includes(ruleText(c)) && texts.get(name)!.includes(MARKER)) found.add(c.id);
  }
  return found;
}

/** Bring the rule files up to date. Only where `.claude/` exists, and only files that differ
 *  are written. Returns whether anything changed. */
export function syncRuleFiles(root: string, constraints: readonly Constraint[], history: FileHistory = NO_HISTORY): boolean {
  if (!existsSync(join(root, ".claude"))) return false;
  // Never write through a link to somewhere else.
  if ([".claude", ".claude/rules", RULE_FILES_DIR].some((p) => isLink(join(root, p)))) return false;
  const wanted = hookSwitch("rule_files", root).value === true ? new Map([...planRuleFiles(constraints), ...planHistoryFiles(history, (file) => existsSync(join(root, file)))]) : new Map<string, string>();
  const dir = join(root, RULE_FILES_DIR);
  const own = ownRuleFiles(root);
  if (!wanted.size && !own.length) return false;
  let changed = false;
  if (wanted.size) {
    mkdirSync(dir, { recursive: true });
    // First, so no rule file is ever visible to git.
    if (readText(join(dir, ".gitignore")) === null) { writeFileAtomic(join(dir, ".gitignore"), IGNORE); changed = true; }
  }
  for (const [name, text] of wanted) {
    const current = readText(join(dir, name));
    if (current === text || (current !== null && !current.includes(MARKER))) continue;
    writeFileAtomic(join(dir, name), text);
    changed = true;
  }
  for (const name of own) if (!wanted.has(name)) { rmSync(join(dir, name), { force: true }); changed = true; }
  if (!wanted.size) removeEmptyRuleDir(root);
  return changed;
}

/** Drop the folder and its .gitignore once nothing else is in it. */
export function removeEmptyRuleDir(root: string): void {
  const dir = join(root, RULE_FILES_DIR);
  if (isLink(dir) || !existsSync(dir)) return;
  const left = readdirSync(dir);
  if (left.some((f) => f !== ".gitignore")) return;
  if (left.length && readText(join(dir, ".gitignore")) !== IGNORE) return;
  rmSync(join(dir, ".gitignore"), { force: true });
  rmdirSync(dir);
}
