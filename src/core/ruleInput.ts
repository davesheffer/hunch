/** What a new rule must be to work at all. A rule that can never match looks like protection and
 *  gives none, so it is refused with what to write instead. Only for new rules: a stored record
 *  with such content keeps loading. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { braceProblem, included, isExclusion } from "./glob.js";

/** Why a scope that only takes files out covers nothing, or null. */
export const onlyExclusions = (scope: readonly string[]): string | null =>
  scope.length && !included(scope).length ? `${scope.map((g) => `"${g}"`).join(", ")} only leaves files out; also say what the rule covers, e.g. "src/**, ${scope[0]}"` : null;

/** Why these globs can't be a rule's scope, or null. */
export function scopeProblem(scope: readonly string[]): string | null {
  if (!scope.length) return 'say which files the rule covers, e.g. "src/**", or "**" for the whole repository';
  const only = onlyExclusions(scope);
  if (only) return only;
  for (const entry of scope) {
    const g = isExclusion(entry) ? entry.slice(1).trim() : entry;
    if (!g || isExclusion(g)) return `"${entry}": write a file or folder after one "!", e.g. "!src/old/**"`;
    if (braceProblem(g)) return `"${g}": the braces don't match up; write e.g. "src/{api,web}/**"`;
    if (/^(?:\/|[a-z]:)/i.test(g) || g.split("/").includes("..")) return `"${g}": use a path inside the repository, e.g. "src/**"`;
  }
  return null;
}

/** Why this regular expression can't be a rule's check, or null. */
export function patternProblem(source: string): string | null {
  if (!source.trim()) return "the pattern is empty";
  try { return new RegExp(source).test("") ? `"${source}" matches every line` : null; }
  catch (e) { return `"${source}" is not a valid regular expression (${(e as Error).message.replace(/^Invalid regular expression: /, "")})`; }
}

/** Split a comma list of globs, leaving a comma inside braces alone. */
export function splitGlobs(list: string): string[] {
  const out = [""];
  let depth = 0;
  for (const ch of list) {
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    if (ch === "," && depth <= 0) out.push(""); else out[out.length - 1] += ch;
  }
  return out.map((g) => g.trim()).filter(Boolean);
}

/** Languages whose imports a dependency rule reads, by file extension. */
const IMPORTS_READ = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)\b/i;
/** A caution for a dependency rule whose scope only names files Hunch reads no imports in. */
export function dependencyNote(scope: readonly string[]): string | null {
  const typed = scope.filter((g) => /\.[a-z0-9{][^/]*$/i.test(g));
  return typed.length && typed.length === scope.length && !typed.some((g) => IMPORTS_READ.test(g) || /\.\{[^}]*\b[cm]?[jt]sx?\b/i.test(g))
    ? "--forbid-dep reads JavaScript and TypeScript imports only, so it can't check these files; use --match with a line of code, e.g. --match '^import requests'"
    : null;
}
/** A caution for a scope that names a folder or file that isn't there. */
export function missingScopeNote(root: string, scope: readonly string[]): string | null {
  const missing = included(scope).filter((g) => { const fixed = g.split(/[*?{]/)[0]!.replace(/[^/]*$/, (last) => (/[*?{]/.test(g) ? "" : last)); return fixed && !existsSync(join(root, fixed)); });
  return missing.length ? `nothing is at ${missing.join(", ")} yet, so the rule covers no file until there is` : null;
}
