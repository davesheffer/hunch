/** A path said in a folder of the repository, such as a package of a monorepo. Memory keeps paths from
 *  the repository's top, so `src/config.ts` said in packages/api is packages/api/src/config.ts there. */
import { existsSync, statSync } from "node:fs";
import { isAbsolute, join, posix, relative } from "node:path";
import { realpathNorm, toPosixTarget } from "./paths.js";

export interface CallerFolder {
  root: string;
  /** Where the caller works; undefined when that isn't known, and then nothing is guessed. */
  folder: string | undefined;
}
export interface CallerPath {
  path: string;
  /** The same words also name something at the repository's top: how to say that one from here. */
  also?: string;
}

const absolute = (p: string): boolean => isAbsolute(p) || /^[A-Za-z]:/.test(p);
const fromTop = (prefix: string, path: string): string => `${prefix.split("/").map(() => "..").join("/")}/${path}`;
const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };

/** The folder from the root, or "" when the caller is at the root, elsewhere, or nowhere known. */
export function folderInRoot({ root, folder }: CallerFolder): string {
  if (!folder || !isAbsolute(folder)) return "";
  const rel = toPosixTarget(relative(realpathNorm(root), realpathNorm(folder)));
  return !rel || rel === ".." || rel.startsWith("../") || absolute(rel) ? "" : rel;
}

/** How many leading folders of `parts` exist below `base`. */
function depth(base: string, parts: readonly string[]): number {
  let at = base, n = 0;
  for (const part of parts) { at = join(at, part); if (!existsSync(at)) break; n++; }
  return n;
}

/** What else the words can be: "file" nothing, "scope" a symbol when no such file is there, "any" a
 *  symbol, a topic or a task, so one bare word counts only when it is a file. */
export type SaidAs = "file" | "scope" | "any";

export function callerPath(said: string, where: CallerFolder, as: SaidAs = "file"): CallerPath {
  const keep = { path: said }, raw = said.trim();
  if (!raw || raw.length > 1_024 || /[\0\n]/.test(raw) || absolute(raw) || raw.startsWith("private:")) return keep;
  const prefix = folderInRoot(where);
  if (!prefix) return keep;
  const { root } = where;
  if (raw.includes("\\") && process.platform !== "win32" && existsSync(join(root, raw))) return keep;
  const flat = raw.replace(/\\/g, "/"), not = flat.startsWith("!") ? "!" : "", body = flat.slice(not.length);
  const fromHere = `${prefix}/${body.replace(/^(?:\.\/+)+/, "")}`;
  // Said relative to the folder in so many words.
  if (/^\.\.?(?:\/|$)/.test(body)) {
    const path = posix.normalize(fromHere).replace(/\/\.?$/, "/");
    return path === ".." || path.startsWith("../") ? keep : { path: not + path };
  }
  const parts = body.split("/").filter(Boolean), wild = parts.findIndex((p) => /[*?[{]/.test(p) && !existsSync(join(root, p)) && !existsSync(join(root, prefix, p)));
  // A pattern without a folder of its own is about the whole repository.
  if (!parts.length || wild === 0) return keep;
  const fixed = wild < 0 ? parts : parts.slice(0, wild), name = fixed.join("/");
  if (as === "any" && parts.length === 1 && !body.endsWith("/") && !isFile(join(root, prefix, name))) return keep;
  const here = existsSync(join(root, prefix, name)), top = existsSync(join(root, name));
  if (here || top) return here ? { path: not + fromHere, ...(top ? { also: fromTop(prefix, body) } : {}) } : keep;
  // Not there yet, or gone: it belongs where more of its folders are.
  if (parts.length === 1 && (as !== "file" || !body.includes("."))) return keep;
  const folders = wild < 0 ? fixed.slice(0, -1) : fixed, below = depth(join(root, prefix), folders), above = depth(root, folders);
  if (below < above || (folders.length && !below)) return keep;
  return { path: not + fromHere, ...(folders.length && below === above ? { also: fromTop(prefix, body) } : {}) };
}

/** The line to say when the same words also name something at the repository's top. */
export const takenAs = (found: readonly CallerPath[]): string => {
  const both = found.filter((f) => f.also);
  return both.length ? `Taken from the folder you are in: ${both.map((f) => f.path).join(", ")}. The top of the repository has the same name: say ${both.map((f) => f.also).join(", ")} for that one.` : "";
};


const MAX_LOOKED_AT = 100;
/** A sentence with its paths as the repository has them. */
export function textFromFolder(text: string, where: CallerFolder): string {
  if (!folderInRoot(where)) return text;
  let looked = 0;
  return text.replace(/(?<![\w./\\@:-])(?:\.{1,2}[\\/])*[\w@.-]+(?:[\\/][\w@.()[\]-]+)*(?![\w/\\])/gu, (said) => {
    if (!/[\\/]|\.[a-z]\w{0,7}$/i.test(said) || looked++ > MAX_LOOKED_AT) return said;
    const tail = /[.)\]]+$/.exec(said)?.[0] ?? "", bare = said.slice(0, said.length - tail.length);
    for (const p of tail ? [said, bare] : [said]) {
      const { path } = callerPath(p, where, "any");
      if (path !== p && existsSync(join(where.root, path))) return path + (p === said ? "" : tail);
    }
    return said;
  });
}
