/** The npm packages a repository names in its package.json, for rules drafted from words. */
import { existsSync, readFileSync } from "node:fs";

/** External dependency names declared in the repo's package.json (every section),
 *  used to recognise a dep named in a rejected-alternative sentence. */
export function knownRepoDeps(root: string): string[] {
  const p = `${root}/package.json`;
  if (!existsSync(p)) return [];
  try {
    const pkg = JSON.parse(readFileSync(p, "utf8")) as Record<string, Record<string, string> | undefined>;
    return Object.keys({
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
      ...pkg.optionalDependencies,
    });
  } catch {
    return []; // unparseable package.json → no auto-deps, never throw
  }
}
