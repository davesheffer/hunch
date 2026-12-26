/** What to say when nothing is recorded under the name somebody asked `why` for. */
import { holdsEverywhere } from "./glob.js";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { Decision } from "./types.js";
import { UNSTATED } from "./statedReason.js";

/** How many letters to add, drop, change or swap to get from one name to the other; stops at `max`. */
function typos(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      now[j] = Math.min(last[j]! + 1, now[j - 1]! + 1, last[j - 1]! + same,
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2]! + 1 : Infinity);
    }
    [before, last] = [last, now];
  }
  return last[b.length]!;
}

/** The project's file whose name is closest to a mistyped one, or null. */
export function nearestFile(root: string, target: string): string | null {
  let files: string[];
  try {
    files = execFileSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 10_000 }).split("\0").filter(Boolean);
  } catch { return null; }
  const asked = target.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase(), name = basename(asked), max = Math.min(2, Math.floor(name.length / 4));
  let best: { file: string; far: number } | null = null;
  for (const file of files) {
    const at = file.toLowerCase(), off = typos(name, basename(at), max);
    if (off > max) continue;
    // Among files of that name, the one in the folder that was asked for.
    const far = off * 1000 + (at.slice(0, -basename(at).length) === asked.slice(0, -name.length) ? 0 : 1);
    if (!best || far < best.far) best = { file, far };
  }
  return best?.file ?? null;
}

export const looksLikePath = (target: string): boolean => !/\s/.test(target) && (/[\\/]/.test(target) || /\.\w{1,8}$/.test(target));

/** "There is no src/sesion.js here. Did you mean src/session.js?", or null when it exists or names no file. */
export function noSuchFile(root: string, target: string): string | null {
  if (!looksLikePath(target) || /[*?]/.test(target) || existsSync(join(root, target))) return null;
  const near = nearestFile(root, target);
  return `There is no ${target} here.${near ? ` Did you mean ${near}?` : ""}`;
}

/** That line, when what is recorded for the target is only what holds for every file: a mistyped name must not look like an answer. */
export const noSuchFileFor = (root: string, target: string, w: { decisions: readonly unknown[]; bugs: readonly unknown[]; constraints: ReadonlyArray<{ scope: string[] }> }): string | null =>
  w.decisions.length || w.bugs.length || !w.constraints.every((c) => holdsEverywhere(c.scope)) ? null : noSuchFile(root, target);

/** The line of a decision in a list. A draft made without a model knows only what changed; where the
 *  commit message said why, that is what was asked for. */
export function whyLine(d: Decision): string {
  if (d.provenance.source !== "inferred" || d.provenance.evidence.includes(UNSTATED)) return d.decision;
  const said = d.context.split(/\s*(?:What changed: |Touches invariant\(s\): )/)[0]!.trim();
  if (!said || /^Touched \d+ file\(s\) across /.test(said)) return d.decision;
  return /^[\s\S]*?[.!?。！？](?=\s|$)/.exec(said)?.[0].replace(/\s+/g, " ") ?? said.replace(/\s+/g, " ");
}
