/** What `hunch private` and `hunch shared` say when nobody named a store: how things are, and what setting it up would change. Only reads. */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { memoryPolicy, readConfig } from "../core/config.js";
import { hunchPaths, realpathNorm } from "../core/paths.js";
import { ENTITY_KINDS } from "../core/types.js";
import { hasRemote } from "../extractors/git.js";
import { HUNCH_MEMORY_DIRS } from "../integrations/gitignore.js";
import { commonDir, personalDir, workingPrivately } from "../store/personalHome.js";
import { overlayAnchor, readOverlaySetupLocal } from "./commandShared.js";

export interface OverlayPreview { lines: string[]; /** Records that would leave this repository. */ moves: number }

const DERIVED = new Set(["edges", "symbols"]);
const files = (dir: string): number => {
  try { return readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".json")).length; } catch { return 0; }
};

/** Whether plain `hunch private` moves the records out: not where this repository says what stays public. */
export const movesRecordsOut = (root: string, mode: "private" | "shared"): boolean =>
  mode === "private" && readConfig(hunchPaths(root)).memory === undefined && !workingPrivately(personalDir(root));

export function overlayPreview(root: string, mode: "private" | "shared", opts: { hook: boolean; autoCommit?: boolean }): OverlayPreview {
  const paths = hunchPaths(root), common = commonDir(root);
  const pointers = [join(paths.hunch, "local.json"), ...(common ? [join(common, "hunch", "local.json")] : [])];
  // Throws on a damaged file: what it says is not to be guessed.
  const [connected] = pointers.map(readOverlaySetupLocal).filter((p) => typeof p.privateDir === "string");
  const store = connected ? resolve(root, String(connected.privateDir)) : null;
  const target = join(overlayAnchor(root), ".hunch-private", ".hunch");
  const kinds = [...new Set([...ENTITY_KINDS, ...HUNCH_MEMORY_DIRS.map((d) => d.replace(/^\.hunch\//, ""))])].filter((k) => !DERIVED.has(k));
  const counts = kinds.map((kind) => [kind, files(join(paths.hunch, kind))] as const).filter(([, n]) => n > 0);
  const total = counts.reduce((n, [, c]) => n + c, 0), list = counts.map(([kind, n]) => `${n} ${kind}`).join(", ");
  const moves = movesRecordsOut(root, mode) ? total : 0;
  const home = memoryPolicy(readConfig(paths)).home;
  const other = store !== null && realpathNorm(store) !== realpathNorm(target);
  return {
    moves,
    lines: [
      "Now:",
      store ? `  · connected to a ${connected!.mode === "shared" ? "shared" : "private"} memory: ${store}${existsSync(store) ? hasRemote(store) ? "" : " (only on this machine: it has no remote)" : " (the folder is missing)"}` : "  · no memory outside this repository is connected",
      `  · ${total ? `${total} record(s) in this repository: ${list}` : "no records in this repository"}`,
      `  · new records are saved ${home === "overlay" || connected?.mode === "shared" ? "outside this repository" : store ? "in this repository, except what is marked private and what is learned from commits" : "in this repository"}`,
      `Setting up a ${mode} memory here would:`,
      `  · ${existsSync(target) ? "use" : "make"} ${target}${other ? ", in place of the one connected now" : ""}`,
      ...(moves ? [`  · move all ${moves} record(s) there and take them out of this repository's Git`, "  · write .gitignore, .hunch/config.json and the assistants' instruction files to match"]
        : mode === "private" ? [] : ["  · save every new record there"]),
      ...(opts.hook ? [`  · change Hunch's Git hooks, so what is learned from commits is saved there${opts.autoCommit ? " and committed" : ""}`] : []),
      ...(mode === "private" && moves ? ["  · to connect it and leave the records here: hunch private --keep-public"] : []),
    ],
  };
}
