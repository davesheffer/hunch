/** Which project a memory of its own belongs to. A memory holds paths and topics, so two projects in
 *  one would each be told the other's reasons, and be asked to repair the other's records. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeConfig } from "../core/config.js";
import { writeFileAtomic } from "../core/io.js";
import { hunchPaths } from "../core/paths.js";
import { repoIdOf } from "../core/repoProfile.js";
import { checkoutCommonDir, foreignRepoEnv, isCompleteRepo, sameFilesystemEntry } from "../extractors/git.js";

interface Owner { id: string; first_commits: string[] }
// One file per project, so that two machines never write the same file differently.
const ownersDir = (hunchDir: string): string => join(hunchDir, "projects");

function owners(hunchDir: string): Owner[] {
  let names: string[];
  try { names = readdirSync(ownersDir(hunchDir)).filter((n) => n.endsWith(".json")); } catch { return []; }
  return names.flatMap((name) => {
    try {
      const o = JSON.parse(readFileSync(join(ownersDir(hunchDir), name), "utf8")) as Partial<Owner>;
      return typeof o.id === "string" ? [{ id: o.id, first_commits: Array.isArray(o.first_commits) ? o.first_commits.filter((c) => typeof c === "string") : [] }] : [];
    } catch { return []; }
  });
}

/** The commits the project began with: the same in every clone. Empty when they can't be known. */
function firstCommits(root: string): string[] {
  if (!isCompleteRepo(root)) return [];
  try {
    return execFileSync("git", ["-C", root, "rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).split("\n").filter(Boolean).sort();
  } catch { return []; }
}

const connectedTo = (root: string, hunchDir: string): boolean => {
  const common = checkoutCommonDir(root);
  try {
    const { privateDir } = JSON.parse(readFileSync(join(common, "hunch", "local.json"), "utf8")) as { privateDir?: unknown };
    return typeof privateDir === "string" && sameFilesystemEntry(privateDir, hunchDir);
  } catch { return false; }
};
const holdsRecords = (hunchDir: string): boolean => ["decisions", "constraints", "bugs", "findings"].some((kind) => {
  try { return readdirSync(join(hunchDir, kind)).some((n) => n.endsWith(".json")); } catch { return false; }
});

/** Asked before a project connects to a memory. `refused` when it is another project's; `warn` when it
 *  holds records from before owners were noted, which stays usable. */
export function memoryFits(root: string, hunchDir: string): { refused?: string; warn?: string } {
  const known = owners(hunchDir), id = repoIdOf(root);
  if (connectedTo(root, hunchDir) || known.some((o) => o.id === id)) return {};
  if (!known.length) return holdsRecords(hunchDir) && !id ? { warn: "this memory already holds records. If they are another project's, use a repository or folder of its own for each project" } : {};
  const first = firstCommits(root), same = known.find((o) => o.first_commits.some((c) => first.includes(c)));
  if (same) {
    if (!id) writeConfig(hunchPaths(root), { repo_id: same.id });
    return {};
  }
  if (!id && !first.length) return {};
  return { refused: "this is the memory of another project. Two projects in one memory would be told each other's reasons, so use a repository or folder of its own for each project" };
}

/** Do the files that the records name exist here? Two projects may have shared a memory before owners
 *  were noted, and the one that saves first is not always the one it is about. */
function aboutThisProject(root: string, hunchDir: string): boolean {
  const named = new Set<string>();
  for (const [kind, field] of [["decisions", "related_files"], ["bugs", "affected_files"], ["constraints", "scope"], ["findings", "affected_files"]] as const) {
    let files: string[] = [];
    try { files = readdirSync(join(hunchDir, kind)).filter((n) => n.endsWith(".json")).slice(0, 200); } catch { /* none of these */ }
    for (const f of files) {
      try {
        const list = (JSON.parse(readFileSync(join(hunchDir, kind, f), "utf8")) as Record<string, unknown>)[field];
        for (const path of Array.isArray(list) ? list : []) if (typeof path === "string" && path && !/[*?{[!]|^\/|\.\./.test(path)) named.add(path);
      } catch { /* not readable here either */ }
    }
  }
  return [...named].filter((path) => existsSync(join(root, path))).length * 2 >= named.size;
}

/** Note whose memory this is, with the first save: an empty memory repository has nothing to commit yet. */
export function claimMemory(root: string, hunchDir: string): void {
  try {
    if (existsSync(ownersDir(hunchDir)) || !holdsRecords(hunchDir)) return;
    const id = repoIdOf(root);
    if (!id || !aboutThisProject(root, hunchDir)) return;
    mkdirSync(ownersDir(hunchDir), { recursive: true });
    writeFileAtomic(join(ownersDir(hunchDir), `${id}.json`), `${JSON.stringify({ id, first_commits: firstCommits(root) }, null, 2)}\n`);
  } catch { /* the next save notes it */ }
}
