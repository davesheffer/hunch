/**
 * Which repository files a shell command printed. Agents open files with `cat` and `sed -n`
 * as often as with a read tool, and no host loads path-scoped rules for those, so the rules
 * would arrive only once the change is written. A missed file costs nothing: its rules then
 * arrive at the edit, as before.
 */
import { readdirSync, statSync, type Dirent } from "node:fs";
import { join, resolve } from "node:path";
import { shellSegments } from "./observedCheck.js";
import { pathMatchesGlob } from "./glob.js";

const PRINTS = new Set(["cat", "head", "tail", "nl", "less", "more", "bat", "sed"]);
export const MAX_SHOWN_FILES = 24;

/** A segment's words with their quotes removed. */
export const shellWords = (text: string): string[] => [...text.matchAll(/(?:[^\s'"\\]|\\.|'[^']*'|"(?:\\.|[^"\\])*")+/g)]
  .map((m) => m[0].replace(/'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)/g, (_, a, b, c) => a ?? b ?? c));
/** The same; null when one holds a variable. In single quotes a `$` is only a character: `sed -n '/x/,$p'`. */
const words = (text: string): string[] | null => (text.replace(/'[^']*'/g, "").includes("$") ? null : shellWords(text));

const isFile = (path: string): boolean => { try { return statSync(path).isFile(); } catch { return false; } };

/** `src/{app,store}.ts` as the shell reads it, up to the most files that are looked at. */
function spelledOut(word: string): string[] {
  let all = [word];
  for (;;) {
    const next = all.flatMap((w) => {
      const m = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/.exec(w);
      return m ? m[2]!.split(",").map((part) => m[1]! + part + m[3]!) : [w];
    }).slice(0, MAX_SHOWN_FILES);
    if (next.length === all.length && next.every((w, i) => w === all[i])) return all;
    all = next;
  }
}

/** Folders nobody opens files in with a pattern, and that can hold thousands. */
const SKIPPED = new Set(["node_modules", "vendor", "target"]);
const MAX_FOLDERS = 200;
const entries = (dir: string): Dirent[] => { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith(".")); } catch { return []; } };
/** Folders under this one, itself first, as far as a look may go. */
function foldersBelow(dir: string): string[] {
  const all = [dir];
  for (let i = 0; i < all.length && all.length < MAX_FOLDERS; i++) all.push(...entries(all[i]!).filter((e) => e.isDirectory() && !SKIPPED.has(e.name)).map((e) => join(all[i]!, e.name)));
  return all.slice(0, MAX_FOLDERS);
}

/** Files a word names: itself, or what its patterns match. */
function named(cwd: string, word: string): string[] {
  const path = resolve(cwd, word);
  if (!word.includes("*")) return isFile(path) ? [path] : [];
  // Up to the first pattern the path is a plain folder.
  const parts = path.split(/[\\/]/), first = parts.findIndex((p) => p.includes("*"));
  let dirs = [parts.slice(0, first).join("/") || "/"];
  for (const part of parts.slice(first, -1)) {
    dirs = dirs.flatMap((dir) => part === "**" ? foldersBelow(dir) : !part.includes("*") ? [join(dir, part)] : entries(dir).filter((e) => e.isDirectory() && pathMatchesGlob(e.name, part)).map((e) => join(dir, e.name))).slice(0, MAX_FOLDERS);
  }
  const last = parts.at(-1)!;
  return dirs.flatMap((dir) => last.includes("*") ? entries(dir).filter((e) => pathMatchesGlob(e.name, last)).map((e) => join(dir, e.name)) : [join(dir, last)]).filter(isFile);
}

/** `for f in a b; do cat $f.js; done` as `cat {a,b}.js`, and `$(git ls-files '*.js')` as the patterns it lists. */
function plainly(command: string, cwd: string): string {
  return command
    .replace(/\$\(\s*git ls-files((?:\s+(?:--\s+)?(?:'[^'$]*'|"[^"$]*"|[^\s'"$()|;&<>]+))+)\s*(?:\|\s*head(?:\s+-n?\s*\d+)?\s*)?\)/g, (_, list: string) =>
      shellWords(list).filter((w) => !w.startsWith("-")).map((w) => (w.includes("*") ? (w.includes("/") ? w : `**/${w}`) : isFile(resolve(cwd, w)) ? w : `${w.replace(/\/$/, "")}/**/*`)).join(" "))
    .replace(/\bfor\s+([A-Za-z_]\w*)\s+in\s+([^;\n$`(]+?)\s*[;\n]\s*do\b([\s\S]*?)[;\n]\s*done\b/g, (_, name: string, list: string, body: string) => {
      const each = shellWords(list), one = each.length > 1 ? `{${each.join(",")}}` : each[0] ?? "";
      return body.replace(new RegExp(`\\$(?:\\{${name}\\}|${name}\\b)`, "g"), () => one);
    });
}

/** Absolute paths, in the order the command names them. */
export function shownFiles(command: string, cwd: string): string[] {
  if (command.length > 4_000 || !/\b(?:cat|head|tail|nl|less|more|bat|sed)\b/.test(command)) return [];
  const found = new Set<string>();
  let at = cwd;
  for (const segment of shellSegments(plainly(command, cwd)) ?? []) {
    const parts = words(segment.text.replace(/\d?>&\d|&?\d?>>?\s*\/dev\/null(?=\s|$)/g, ""));
    // An unknown folder makes every later relative path a guess.
    if (parts?.[0] === "cd" || (!parts && /^cd\s/.test(segment.text))) {
      if (!parts || parts.length !== 2) break;
      at = resolve(at, parts[1]!);
      continue;
    }
    // What a redirect or an in-place edit touches is written, not shown.
    if (!parts || !PRINTS.has(parts[0]!) || /[<>]/.test(segment.text.replace(/'[^']*'|"(?:\\.|[^"\\])*"|\d?>&\d|&?\d?>>?\s*\/dev\/null/g, ""))) continue;
    if (parts[0] === "sed" && parts[1] !== "-n") continue;
    for (const word of parts.slice(parts[0] === "sed" ? 3 : 1)) {
      if (word.startsWith("-")) continue;
      for (const file of spelledOut(word).flatMap((w) => named(at, w))) {
        found.add(file);
        if (found.size >= MAX_SHOWN_FILES) return [...found];
      }
    }
  }
  return [...found];
}

/** Claude Code loads a file's rules itself when one plain command shows that one file, since 2.1.293. */
export const showsOneFile = (command: string): boolean => /^\s*(?:cat|head|tail|sed\s+-n)\s/.test(command) && !/[|;&<>$`*?{\n]/.test(command.trim());
const LOADS_ON_CAT = [2, 1, 293];
export function loadsRulesOnCat(transcriptTail: string): boolean {
  const at = transcriptTail.lastIndexOf('"version":"');
  const is = at < 0 ? null : /^"version":"(\d+)\.(\d+)\.(\d+)/.exec(transcriptTail.slice(at, at + 40))?.slice(1).map(Number);
  if (!is) return false;
  const i = LOADS_ON_CAT.findIndex((n, k) => is[k] !== n);
  return i < 0 || is[i]! > LOADS_ON_CAT[i]!;
}
