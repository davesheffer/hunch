/** The project's memory must not travel with its npm package. npm publishes every tracked file
 *  unless package.json has a `files` list. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { withoutBom } from "../core/jsonc.js";
import { memoryKeptElsewhere } from "./claudemd.js";

const MARK = "# >>> hunch (project memory stays out of the npm package) >>>";
const END = "# <<< hunch <<<";
/** With an .npmignore npm no longer reads .gitignore, so what that one keeps out is named here too. */
const ENTRIES = [".hunch/", ".hunch-cache/", ".hunch-private/", ".claude/rules/hunch/"];
const NPMIGNORE = ".npmignore";

const ignoresMemory = (text: string): boolean => text.split(/\r?\n/).some((l) => /^\/?(?:\.hunch|\.\*|\*\*?)(?:\/(?:\*\*?)?)?$/.test(l.trim()));

/** Would `npm publish` here take the memory along? */
function publishesEverything(root: string): boolean {
  try {
    const pkg = JSON.parse(withoutBom(readFileSync(join(root, "package.json"), "utf8"))) as Record<string, unknown>;
    // Without a name and a version npm publishes nothing.
    return !!pkg.name && !!pkg.version && pkg.private !== true && !Array.isArray(pkg.files) && !memoryKeptElsewhere(root);
  } catch { return false; }
}

/** One line for init and doctor, or null when the memory stays home. */
export function npmMemoryLine(root: string): string | null {
  if (!publishesEverything(root)) return null;
  const file = join(root, NPMIGNORE);
  if (existsSync(file) && ignoresMemory(readFileSync(file, "utf8"))) return null;
  return "`npm publish` would put this project's memory (.hunch/) into the package. Add a \"files\" list to package.json, or \"private\": true if you never publish it";
}

/** Name the memory in an .npmignore that is there. Never makes one: npm would stop reading .gitignore. */
export function keepOutOfNpm(root: string): boolean {
  const file = join(root, NPMIGNORE);
  if (!existsSync(file) || !npmMemoryLine(root)) return false;
  const text = readFileSync(file, "utf8"), eol = text.includes("\r\n") ? "\r\n" : "\n";
  writeFileAtomic(file, `${text}${text && !text.endsWith("\n") ? eol : ""}${[MARK, ...ENTRIES, END].join(eol)}${eol}`);
  return true;
}

/** An .npmignore without Hunch's lines, for uninstall. */
export function stripNpmignore(text: string): string {
  const lines = text.split("\n"), at = (mark: string) => lines.findIndex((l) => l.trim() === mark);
  const from = at(MARK), to = at(END);
  return from < 0 || to < from ? text : [...lines.slice(0, from), ...lines.slice(to + 1)].join("\n");
}
