/** Records a revert deleted although it wasn't about them. The author's clone has copies
 *  (store/keptRecords.ts); in every other one only Git still has the text. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isLive } from "../core/topics.js";
import type { Constraint, Decision } from "../core/types.js";
import type { HunchStore } from "../store/hunchStore.js";
import { KEPT_KINDS } from "../store/keptRecords.js";
import { headOf } from "./headfile.js";
import { aboutAny, recordFiles } from "./keptHere.js";
import { git, sameCommit, standingReverts, undoneHere } from "./landing.js";

const RECORD = new RegExp(`^\\.hunch/(${KEPT_KINDS.join("|")})/([^/]+)\\.json$`);
const RECENT_MS = 30 * 86_400_000;
type Kind = (typeof KEPT_KINDS)[number];

const nameOf = (r: Record<string, unknown>): string => String(r.title ?? r.statement ?? r.text ?? "").replace(/\s+/g, " ").slice(0, 100);

/** Tell again what a revert took along by accident, and name the rules it took where their own files
 *  changed or nobody can tell. `name`: only for a while, since it may well have been meant. */
export function bringBackReverted(store: HunchStore, root: string): { back: string[]; name: string[] } {
  const back: string[] = [], name: string[] = [];
  const head = headOf(root);
  if (!head.sha || !head.branch || store.unified || store.workingPrivately) return { back, name };
  const seen = new Set<string>();
  let decisions: Decision[] | null = null;
  for (const r of standingReverts(root)) {
    const gone = r.files.filter((f) => RECORD.test(f) && !seen.has(f) && !existsSync(join(root, f)));
    if (!gone.length) continue;
    const code = r.files.filter((f) => !f.startsWith(".hunch/"));
    // Whoever deleted it again since then meant it.
    const last = new Map<string, string>();
    for (const row of git(["--literal-pathspecs", "log", "--diff-filter=D", "--no-renames", "-m", "--first-parent", "--relative", "--name-only", "--format=%x1e%H", `${r.by}^..HEAD`, "--", ...gone], root).split("\x1e")) {
      const [sha = "", ...files] = row.split("\n").filter(Boolean);
      for (const f of files) if (!last.has(f)) last.set(f, sha);
    }
    let version = 0;
    for (const file of gone) {
      seen.add(file);
      const [, kind, id] = RECORD.exec(file) as unknown as [string, Kind, string];
      if (last.get(file) !== r.by || store.getRec(kind, id)) continue;
      const text = git(["show", `${r.by}^:./${file}`], root);
      let rec: Record<string, unknown>;
      try { rec = JSON.parse(text) as Record<string, unknown>; } catch { continue; }
      if (typeof rec.commit === "string" && [...undoneHere(root).keys()].some((sha) => sameCommit(sha, rec.commit as string))) continue;
      const about = recordFiles(rec as never), label = `${id} "${nameOf(rec)}"`;
      if (about.length && !aboutAny(about, code)) {
        decisions ??= store.recs("decisions");
        // Decided anew in the meantime.
        if (decisions.some((d) => d.supersedes === id || (kind === "decisions" && isLive(rec as unknown as Decision) && !!rec.topic && d.topic === rec.topic && isLive(d)))) continue;
        version ||= versionAt(r.by, root);
        if (store.json.adoptKept({ path: `${kind}/${id}.json`, branch: head.branch, at: head.sha, made: Date.now(), version, text })) { back.push(label); continue; }
      }
      const rule = kind === "constraints" && (rec as unknown as Constraint).status !== "retired";
      if ((rule || !about.length) && Date.now() - Date.parse(r.at) < RECENT_MS) name.push(`${label}: git checkout ${r.by.slice(0, 7)}^ -- ${file}`);
    }
  }
  return { back, name };
}

function versionAt(revert: string, root: string): number {
  try { return Number((JSON.parse(git(["show", `${revert}^:./.hunch/manifest.json`], root)) as { schema_version?: unknown }).schema_version) || 1; } catch { return 1; }
}
