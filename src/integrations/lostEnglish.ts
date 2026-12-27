import { execFileSync } from "node:child_process";
import { notEnglish } from "../core/saidRules.js";
import type { Constraint, Decision } from "../core/types.js";
import { foreignRepoEnv } from "../extractors/git.js";
import type { HunchStore } from "../store/hunchStore.js";
import type { MemoryHome } from "./sync.js";

type Worded = Pick<Decision, "title" | "decision"> | Pick<Constraint, "statement">;
/** The words the English line stands for. */
const words = (r: Worded): string => JSON.stringify("statement" in r ? [r.statement] : [r.title, r.decision ?? ""]);

function git(dir: string, args: string[]): string {
  try {
    return execFileSync("git", ["-C", dir, "-c", "core.quotePath=false", ...args], { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 15_000 });
  } catch { return ""; }
}

/** An older Hunch doesn't know a record's English line and drops it when it saves the record. Where
 *  Git still has the line and the text is the same, it comes back. Returns how many did, per home. */
export function bringBackEnglish(store: HunchStore, publicHunchDir: string): { count: number; homes: Set<MemoryHome> } {
  const done = { count: 0, homes: new Set<MemoryHome>() };
  for (const [home, dir] of [["public", publicHunchDir], ["private", store.privateDir]] as const) {
    if (!dir) continue;
    const records = (["decisions", "constraints"] as const).flatMap((kind) => store.recsInHome(kind, home).map((r) => ({ kind, r: r as Decision | Constraint })));
    if (!records.some(({ r }) => r.english || notEnglish("statement" in r ? r.statement : `${r.title}. ${r.decision}`))) continue;
    const without = new Map(records.filter(({ r }) => !r.english).map((x) => [`${x.kind}/${x.r.id}.json`, x]));
    if (!without.size) continue;
    // Each change that added or removed such a line, newest first, with the file before and after it.
    for (const line of git(dir, ["log", "--no-renames", "--raw", "--no-abbrev", "--relative", "--format=", "-S", "\"english\":", "HEAD", "--", "decisions", "constraints"]).split("\n")) {
      const [, before, after, path] = /^:\d+ \d+ (\w+) (\w+) \w+\t(.+)$/.exec(line) ?? [];
      const lost = path ? without.get(path) : undefined;
      if (!lost) continue;
      for (const oid of [after!, before!]) {
        if (/^0+$/.test(oid)) continue;
        try {
          const old = JSON.parse(git(dir, ["cat-file", "blob", oid])) as Worded & { english?: unknown };
          if (typeof old.english !== "string" || !old.english.trim() || words(old) !== words(lost.r)) continue;
          store.putWhereItLives(lost.kind, { ...lost.r, english: old.english } as never);
          without.delete(path!);
          done.count++;
          done.homes.add(home);
          break;
        } catch { /* that version can't be read; an older one may */ }
      }
    }
  }
  return done;
}
