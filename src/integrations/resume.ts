/** Gathers what core/resumeBrief.ts says when a session picks up a branch it didn't start. */
import { isReadBug } from "../core/unreadBug.js";
import { lastChat } from "../core/chatNotes.js";
import { injectionMode, noteOpened, sessionFiles } from "../core/hookcache.js";
import { branchThinking, resumeBrief } from "../core/resumeBrief.js";
import { branchWork, checkedOutBranch, isDeployBranch } from "../extractors/git.js";
import { resolveDefaultBranch } from "../extractors/workspaces.js";
import { heldBack } from "./statedReasons.js";
import { NEWS_KEY, threadsOf } from "../core/thoughts.js";
import { asStanding } from "./thinking.js";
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
  const read = <K extends "decisions" | "findings" | "bugs" | "thoughts">(kind: K) => (include.private ? store.allRecs(kind) : store.advisoryRecs(kind));
  const recorded = store.told(read("decisions")), quiet = heldBack(root, recorded);
  const decisions = recorded.filter((d) => !quiet.has(d.id)), findings = read("findings"), bugs = read("bugs").filter(isReadBug);
  const privateIds = !include.private ? undefined : new Set((["decisions", "findings", "bugs", "thoughts"] as const).flatMap((k) => [...(store.unified ? [] : store.recsInHome(k, "private")), ...store.personalRecs(k)].map((r) => r.id)));
  const thinking = threadsOf(asStanding(store, read("thoughts")));
  const brief = resumeBrief({
    branch, ...work, now, thinking,
    decisions, findings, bugs, ...(privateIds ? { privateIds } : {}),
    chat: include.chat ? lastChat(root, branch, session, now) : [],
  });
  // Said here, so the team's news doesn't say it again.
  if (brief) noteOpened(session, NEWS_KEY, branchThinking({ branch, files: work.files, thinking }).map((t) => t.key));
  return brief;
}
