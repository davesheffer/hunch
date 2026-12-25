/**
 * The one place that decides what may change while a clone works privately (`hunch work private`).
 * Everything under a memory folder others can read, this repository's `.hunch/` and the overlay,
 * is refused; what a person records then goes to their own home (personalHome.ts), which is never
 * registered here. The atomic writers ask on every write and git asks before a memory commit is
 * made or pushed, so a new command or tool is covered without knowing about any of this.
 */
import { guardMemoryHome } from "../core/io.js";
import { workingPrivately } from "./personalHome.js";

export const SEEN_BY_ALL = "Refused: this clone is working privately, and this change would be seen by everyone who has this memory. Nothing was written. To make it anyway, a person first runs `hunch work shared`.";

/** Not memory: settings, this machine's own files, the format marker. */
const SETTINGS = new Set(["", "config.json", "local.json", "team.json", "manifest.json", "person-token.json", "publication.local.json",
  "spec-sync.json", "events.log", "pending-commit-repairs.json", "dropped-commit-repairs.json", "pending-doc-rules.json"]);
/** Rebuilt from the code beside it, or from records that are public already. */
const FROM_CODE = /^(?:(?:symbols|edges|components)\/|(?:wiki|madr)-manifest\.json$)/;

export function guardHome(hunchDir: string, personalRoot: string, home: "code" | "overlay"): void {
  guardMemoryHome(hunchDir, personalRoot, (rel) => {
    if (SETTINGS.has(rel) || rel.startsWith("local/") || (home === "code" && FROM_CODE.test(rel))) return null;
    return workingPrivately(personalRoot) ? SEEN_BY_ALL : null;
  });
}
