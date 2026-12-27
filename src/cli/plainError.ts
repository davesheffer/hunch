import { dirname, isAbsolute, relative } from "node:path";
import { findRoot } from "../core/paths.js";

/** A path the way a person knows it: from the folder they are in or the project's, or in full. */
function shown(path: string): string {
  for (const from of isAbsolute(path) ? [process.cwd(), findRoot()] : []) {
    const near = relative(from, path);
    if (near && !near.startsWith("..") && !isAbsolute(near)) return near;
  }
  return path;
}

/** The system's own words for a mistyped file, a folder where a file belongs or a missing program,
 *  said in plain ones. Any other text stays as it is. */
export function plainWords(message: string): string {
  return message
    .replace(/ENOENT: no such file or directory, \w+ '([^']+)'(?: -> '[^']+')?/g, (_, path: string) => `there is no ${shown(path)} here`)
    .replace(/EISDIR: illegal operation on a directory, \w+(?: '([^']+)')?/g, (_, path?: string) => `${path ? shown(path) : "that"} is a folder, and a file is needed`)
    .replace(/ENOTDIR: not a directory, \w+ '([^']+)'/g, (_, path: string) => `${shown(path)} is not a folder, or lies below a file`)
    .replace(/\bspawn(?:Sync)? (\S+) ENOENT\b/g, "$1 can't be found on this computer");
}

/** The sentence for an error that ends a command. */
export function plainError(e: unknown): string {
  const io = e as NodeJS.ErrnoException, refused = (io?.code === "EROFS" || io?.code === "EACCES") && io.path;
  if (refused) return `not done: ${dirname(refused)} can't be written to (${io.code === "EROFS" ? "it is read-only" : "no permission"})`;
  return plainWords(e instanceof Error ? e.message : String(e));
}
