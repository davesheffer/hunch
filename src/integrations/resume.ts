/** Gathers what core/resumeBrief.ts says when a session picks up a branch it didn't start. */
import { lastChat } from "../core/chatNotes.js";
import { injectionMode, sessionFiles } from "../core/hookcache.js";
import { resumeBrief } from "../core/resumeBrief.js";
import { branchWork, checkedOutBranch, isDeployBranch } from "../extractors/git.js";
import { resolveDefaultBranch } from "../extractors/workspaces.js";
import { heldBack } from "./statedReasons.js";
import type { HunchStore } from "../store/hunchStore.js";

/** The brief for this session's first prompt on a branch, or null. Said once per session and
 *  branch, never on the default or a release branch, and never about the session's own work. */
export function resumeForSession(openStore: () => HunchStore, root: string, session: string | undefined, include: { chat: boolean; private: boolean }, now = Date.now()): string | null {
  if (!session) return null;
  const branch = checkedOutBranch(root);
  if (!branch || isDeployBranch(branch)) return null;
  // Marked before any work: a branch with nothing to say is not looked at again either.
  if (injectionMode(session, "resume", branch, branch) === "delta") return null;
  const base = resolveDefaultBranch(root);
  if (!base || base.name === branch) return null;
  const work = branchWork(root, base.head);
  if (!work) return null;
  const own = new Set(sessionFiles(session));
  if (work.files.some((f) => own.has(f))) return null;
  const store = openStore();
  // Coming back to a feature needs the whole story, so a private overlay is read as well,
  // marked as private. `hunch switches resume_private off` leaves it out.
  const read = <K extends "decisions" | "findings" | "bugs">(kind: K) => (include.private ? store.recs(kind) : store.advisoryRecs(kind));
  const recorded = read("decisions"), quiet = heldBack(root, recorded);
  const decisions = recorded.filter((d) => !quiet.has(d.id)), findings = read("findings"), bugs = read("bugs");
  const privateIds = store.unified || !include.private ? undefined : new Set((["decisions", "findings", "bugs"] as const).flatMap((k) => store.recsInHome(k, "private").map((r) => r.id)));
  return resumeBrief({
    branch, ...work, now,
    decisions, findings, bugs, ...(privateIds ? { privateIds } : {}),
    chat: include.chat ? lastChat(root, branch, session, now) : [],
  });
}
