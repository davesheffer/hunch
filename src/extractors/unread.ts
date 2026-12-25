/** What the code graph cannot speak for: source files in a language Hunch has no parser for. "Nothing depends on it" is only
 *  true of a file the graph has read. */
import { execFileSync } from "node:child_process";
import { codeLanguage, isGeneratedPath } from "../core/codeFiles.js";
import { foreignRepoEnv } from "./git.js";
import { languageFor } from "./languages.js";

/** Settings and markup: nobody asks what calls them. */
const NOT_CALLED = new Set(["Config", "JSON", "YAML", "MSBuild", "Notebook", "CSS"]);

/** The language of a source file the graph has no parser for; null for one it can read, and for anything that is not code. */
export function unreadLanguage(file: string): string | null {
  const language = languageFor(file) ? null : codeLanguage(file);
  return language && !NOT_CALLED.has(language) ? language : null;
}

/** "not indexed (Rust isn't supported yet)", or null. */
export function notIndexed(file: string): string | null {
  const language = unreadLanguage(file);
  return language && `not indexed (${language} isn't supported yet)`;
}

/** One line for the files of a change the graph knows nothing about, or "". */
export function unreadLine(files: readonly string[]): string {
  const unread = files.filter(unreadLanguage);
  if (!unread.length) return "";
  const languages = [...new Set(unread.map((f) => unreadLanguage(f)!))];
  return `Not indexed: ${unread.slice(0, 5).join(", ")}${unread.length > 5 ? ` and ${unread.length - 5} more` : ""} (${languages.join(", ")} ${languages.length > 1 ? "aren't" : "isn't"} supported yet). What depends on ${unread.length > 1 ? "them" : "it"} is unknown.`;
}

export interface UnreadLanguage { language: string; files: number }

/** How many source files under a folder the graph cannot read, by language, most first. */
export function unreadLanguages(root: string, dir = ""): UnreadLanguage[] {
  let files: string[];
  try {
    files = execFileSync("git", ["-C", root, "ls-files", "-z", ...(dir ? ["--", `:(literal)${dir}`] : [])], { encoding: "utf8", env: foreignRepoEnv(process.env), maxBuffer: 1 << 28, timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).split("\0");
  } catch { return []; }
  const count = new Map<string, number>();
  for (const file of files) {
    const language = file && !isGeneratedPath(file) ? unreadLanguage(file) : null;
    if (language) count.set(language, (count.get(language) ?? 0) + 1);
  }
  return [...count].map(([language, files]) => ({ language, files })).sort((a, b) => b.files - a.files || a.language.localeCompare(b.language));
}

/** "Rust (120 files), Shell (3 files)" */
export const listUnread = (unread: readonly UnreadLanguage[]): string => unread.slice(0, 8).map((u) => `${u.language} (${u.files} file${u.files === 1 ? "" : "s"})`).join(", ") + (unread.length > 8 ? ` and ${unread.length - 8} more` : "");
