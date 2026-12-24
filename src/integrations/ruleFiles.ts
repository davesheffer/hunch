/**
 * Path-scoped rule files for Claude Code: `.claude/rules/hunch/*.md`, one per scope.
 * Claude Code loads one by itself as soon as the agent opens or edits a matching file, so
 * the rules arrive before the change is written and without a tool call. The edit hook
 * still names rules a change breaks, and refuses an edit that breaks a signed one.
 *
 * The files are a local, derived copy of the rules: the folder ignores itself, so they never
 * reach a commit, a diff or the repository's own .gitignore. A clone without them loses
 * nothing: the edit hook shows a file's rules as before. Written at session start and with
 * the other grounding docs; `rule_files` in core/hookSwitches.ts turns them off.
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { hookSwitch } from "../core/hookSwitches.js";
import type { Constraint } from "../core/types.js";

export const RULE_FILES_DIR = ".claude/rules/hunch";
const MARKER = "<!-- hunch:generated: written from this repository's Hunch rules, do not edit -->";
const IGNORE = "# Written by Hunch: this folder is a local copy and is never committed.\n*\n";
/** Claude Code reads only the start of a rule file over 40,000 characters. */
const MAX_CHARS = 30_000;

const RANK: Record<string, number> = { blocking: 3, warning: 2, advisory: 1 };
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
    rules.sort((a, b) => (RANK[b.severity] ?? 0) - (RANK[a.severity] ?? 0) || (a.id < b.id ? -1 : 1));
    let text = `---\npaths:\n${paths.map((p) => `  - ${JSON.stringify(p)}`).join("\n")}\n---\n${MARKER}\n# Rules for these files\n\n`;
    let left = rules.length;
    for (const c of rules) {
      const why = oneLine(c.rationale ?? "");
      const line = `- ${c.status === "draft" ? "(draft) " : ""}${ruleText(c)}${why ? ` Why: ${why}` : ""} (${c.id})\n`;
      if (text.length + line.length > MAX_CHARS) break;
      text += line;
      left--;
    }
    if (left) text += `- and ${left} more, shown when you edit a file.\n`;
    files.set(fileName(paths), text);
  }
  return files;
}

const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
const readText = (file: string): string | null => { try { return readFileSync(file, "utf8"); } catch { return null; } };

/** Hunch's own files in the folder. A file without the marker belongs to the user. */
export function ownRuleFiles(root: string): string[] {
  const dir = join(root, RULE_FILES_DIR);
  if (isLink(dir) || !existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md") && (readText(join(dir, f)) ?? "").includes(MARKER));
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
export function syncRuleFiles(root: string, constraints: readonly Constraint[]): boolean {
  if (!existsSync(join(root, ".claude"))) return false;
  // Never write through a link to somewhere else.
  if ([".claude", ".claude/rules", RULE_FILES_DIR].some((p) => isLink(join(root, p)))) return false;
  const wanted = hookSwitch("rule_files", root).value === true ? planRuleFiles(constraints) : new Map<string, string>();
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
