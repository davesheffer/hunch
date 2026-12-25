/** What stands between an imported name and the file that defines it: an index that passes names on, and a package of the
 *  same repository imported by its name. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { resolveRelativeImport } from "../core/relativeImports.js";
import { foreignRepoEnv } from "./git.js";

const TS_PASSES_ON = /^\s*export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*["']([^"']+)["']/gm;
const PY_PASSES_ON = /^from\s+([.\w]+)\s+import\b/gm;

/** The modules whose names a file hands on as its own: `export … from`, and the imports of a Python package's `__init__`. */
export function passedOn(file: string, source: string): string[] {
  const re = /(?:^|\/)__init__\.pyi?$/.test(file) ? PY_PASSES_ON : /\.[cm]?[jt]sx?$/.test(file) && source.includes(" from ") ? TS_PASSES_ON : null;
  return re ? [...new Set([...source.matchAll(re)].map((m) => m[1]!).filter((spec) => !/^\.+$/.test(spec)))] : [];
}

const MAX_MANIFESTS = 2000;
/** A resolver from the name of one of this repository's npm packages (`@app/core`, `@app/core/date`) to the file it opens
 *  with. Manifests are read on the first question, so other repositories pay nothing. A hint like go.mod: read best-effort
 *  from the checkout; an unknown layout resolves to nothing. */
export function workspacePackages(root: string, tracked: ReadonlySet<string>): (specifier: string) => string[] {
  let dirs: Map<string, { dir: string; main?: string } | null> | undefined;
  const load = (): NonNullable<typeof dirs> => {
    const found: NonNullable<typeof dirs> = new Map();
    let files: string[] = [];
    try { files = execFileSync("git", ["-C", root, "ls-files", "-z", "--", "package.json", "*/package.json"], { encoding: "utf8", env: foreignRepoEnv(process.env), maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean); } catch { return found; }
    if (files.length < 2 || files.length > MAX_MANIFESTS) return found;
    for (const file of files) try {
      const { name, source, main } = JSON.parse(readFileSync(join(root, file), "utf8")) as Record<string, unknown>;
      if (typeof name !== "string") continue;
      const opens = [source, main].find((v): v is string => typeof v === "string");
      // One name twice (examples, fixtures): which one is meant is a guess.
      found.set(name, found.has(name) ? null : { dir: posix.dirname(file), ...(opens ? { main: opens } : {}) });
    } catch { /* not a manifest that says anything */ }
    return found;
  };
  return (specifier) => {
    const m = /^((?:@[^/]+\/)?[^./@][^/]*)(?:\/(.+))?$/.exec(specifier);
    if (!m) return [];
    const at = (dirs ??= load()).get(m[1]!);
    if (!at) return [];
    const from = posix.join(at.dir, "package.json");
    const tries = m[2] ? [`./src/${m[2]}`, `./${m[2]}`] : ["./src/index", "./index", "./lib/index", ...(at.main ? [`./${at.main.replace(/^\.\//, "")}`] : [])];
    for (const path of tries) {
      const hit = resolveRelativeImport(from, path, tracked).path;
      if (hit) return [hit];
    }
    return [];
  };
}
