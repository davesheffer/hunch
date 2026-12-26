/** Which older commits said why, kept in the local cache so no hook has to ask git. A commit
 *  never changes, so an answer never goes stale; a missing one means the draft is shown. */
import { isReadBug } from "../core/unreadBug.js";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { UNSTATED, diffSaysWhy, isBareDraft, messageSaysWhy, heldBackDecisions } from "../core/statedReason.js";
import { commitDiff, commitMessages } from "../extractors/git.js";
import { isUnsettled, type Decision } from "../core/types.js";
import type { HunchStore } from "../store/hunchStore.js";
import { withChanges } from "./findingState.js";
import { specsByFile } from "./docEcho.js";
import type { FileHistory } from "./ruleFiles.js";

const FILE = [".hunch-cache", "stated-reasons.json"];
/** Diffs read per run; the rest follow at the next one. */
const MAX_DIFFS = 60;

function read(root: string): Record<string, boolean | null> {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(root, ...FILE), "utf8"));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, boolean | null> : {};
  } catch { return {}; }
}

/** Ids of the drafts the assistant isn't shown unasked (core/statedReason.ts). */
export const heldBack = (root: string, decisions: readonly Decision[]): Set<string> => heldBackDecisions(decisions, () => read(root));

/** Look up the commits of drafts made before the answer was kept with the draft. */
export function learnStatedReasons(root: string, decisions: readonly Decision[]): void {
  const known = read(root);
  const open = decisions.filter((d) => isBareDraft(d) && !(d.commit! in known) && !d.provenance.evidence.some((e) => e === UNSTATED || /^synth:.*\b(?:chat|pr)=/.test(e)))
    .sort((a, b) => b.date.localeCompare(a.date)).map((d) => d.commit!);
  if (!open.length) return;
  const messages = commitMessages(open, root);
  let diffs = 0;
  for (const sha of open) {
    const message = messages.get(sha);
    if (!message) known[sha] = null; // not in this clone
    else if (messageSaysWhy(message)) known[sha] = true;
    else if (diffs++ < MAX_DIFFS) known[sha] = diffSaysWhy(commitDiff(sha, root));
  }
  mkdirSync(join(root, FILE[0]!), { recursive: true });
  writeFileAtomic(join(root, ...FILE), JSON.stringify(known));
}

/** What the rule files and the opened-file notice say about a file. */
export function fileHistory(root: string, store: HunchStore, opts: { again?: boolean } = {}): FileHistory {
  const decisions = store.told(store.advisoryRecs("decisions"));
  return { decisions, bugs: store.advisoryRecs("bugs").filter(isReadBug), findings: withChanges(root, store.advisoryRecs("findings").filter(isUnsettled), opts.again), heldBack: heldBack(root, decisions), specs: specsByFile(root, { ...opts, decisions }) };
}
