import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  UNSTATED
} from "./shared-OWIFZUAA.js";
import {
  holdsEverywhere
} from "./shared-RMPEXU5T.js";

// src/core/whyNothing.ts
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
function typos(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      now[j] = Math.min(
        last[j] + 1,
        now[j - 1] + 1,
        last[j - 1] + same,
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2] + 1 : Infinity
      );
    }
    [before, last] = [last, now];
  }
  return last[b.length];
}
function nearestFile(root, target) {
  let files;
  try {
    files = execFileSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 1e4 }).split("\0").filter(Boolean);
  } catch {
    return null;
  }
  const asked = target.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase(), name = basename(asked), max = Math.min(2, Math.floor(name.length / 4));
  let best = null;
  for (const file of files) {
    const at = file.toLowerCase(), off = typos(name, basename(at), max);
    if (off > max) continue;
    const far = off * 1e3 + (at.slice(0, -basename(at).length) === asked.slice(0, -name.length) ? 0 : 1);
    if (!best || far < best.far) best = { file, far };
  }
  return best?.file ?? null;
}
var looksLikePath = (target) => !/\s/.test(target) && (/[\\/]/.test(target) || /\.\w{1,8}$/.test(target));
function noSuchFile(root, target) {
  if (!looksLikePath(target) || /[*?]/.test(target) || existsSync(join(root, target))) return null;
  const near = nearestFile(root, target);
  return `There is no ${target} here.${near ? ` Did you mean ${near}?` : ""}`;
}
var noSuchFileFor = (root, target, w) => w.decisions.length || w.bugs.length || !w.constraints.every((c) => holdsEverywhere(c.scope)) ? null : noSuchFile(root, target);
function whyLine(d) {
  if (d.provenance.source !== "inferred" || d.provenance.evidence.includes(UNSTATED)) return d.decision;
  const said = d.context.split(/\s*(?:What changed: |Touches invariant\(s\): )/)[0].trim();
  if (!said || /^Touched \d+ file\(s\) across /.test(said)) return d.decision;
  return /^[\s\S]*?[.!?。！？](?=\s|$)/.exec(said)?.[0].replace(/\s+/g, " ") ?? said.replace(/\s+/g, " ");
}

export {
  noSuchFile,
  noSuchFileFor,
  whyLine
};
