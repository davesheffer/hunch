/**
 * Reads and writes the thinking of src/core/thoughts.ts for one checkout: who is writing, which
 * store it belongs to, and the thread it joins.
 */
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { proseWithoutSecrets } from "../core/redaction.js";
import { thoughtId } from "../core/ids.js";
import type { DeliverySupplement } from "../core/delivery.js";
import { noteOpened, unopened } from "../core/hookcache.js";
import { liveSelectionRecords, promptPaths, selectForTask } from "../core/taskSelection.js";
import { loadOrCreateMachine } from "../core/machine.js";
import { NEWS_KEY, newsText, personName, questionKey, teamNews, threadFor, threadLine, threadsOf, threadTouches, thoughtAfter, type Thread, type ThoughtInput } from "../core/thoughts.js";
import type { Decision, Finding, Thought } from "../core/types.js";
import { currentBranch, gitCommonDir, gitUserName } from "../extractors/git.js";
import type { HunchStore, Privacy } from "../store/hunchStore.js";

/** The name teammates see, or "" when Git has none (an email is never used). */
export const me = (root: string): string => personName(gitUserName(root));

/** One id per clone, so the same person on two machines never writes the same file. */
function cloneKey(root: string): string {
  let machine: string;
  try { machine = loadOrCreateMachine().id; } catch { machine = hostname(); }
  return `${machine}\0${gitCommonDir(root)}`;
}

/** Records of one home only: a public record must not carry the words of a private thread. */
const homeRecs = (store: HunchStore, home: "public" | "private", isPrivate: Privacy): Thought[] =>
  isPrivate === "personal" ? store.allRecs("thoughts") : home === "public" ? store.json.loadAll("thoughts") : store.recs("thoughts");

export const threads = (store: HunchStore): Thread[] => threadsOf(store.allRecs("thoughts"));

export interface Recorded { thought: Thought; thread: Thread; home: "public" | "private"; isPrivate: Privacy; existed: boolean }
interface Facts { id: string; question: string; who: string; branch: string | null; now: string }

/** Save this person's view of a question. Refuses a tht_* id nobody has. */
export function recordThought(store: HunchStore, root: string, input: ThoughtInput, isPrivate: Privacy = false): Recorded {
  return write(store, root, input.question, isPrivate, (prior, facts) => thoughtAfter(prior, input, facts));
}

function write(store: HunchStore, root: string, ref: string, asked: Privacy, next: (prior: Thought | undefined, facts: Facts) => Thought): Recorded {
  const isPrivate: Privacy = store.keepsPersonal("thoughts", asked) ? "personal" : asked;
  const home = store.captureHome(isPrivate, "thoughts");
  const joined = threadFor(threadsOf(homeRecs(store, home, isPrivate)), ref);
  if (!joined && /^tht_[0-9a-f]+$/.test(ref.trim())) throw new Error(`no thinking ${ref.trim()} here; pass the question in words to start it`);
  const question = joined?.question ?? proseWithoutSecrets(ref).replace(/\s+/g, " ").trim().slice(0, 200);
  const key = questionKey(question);
  if (!key) throw new Error("the question is empty");
  const who = me(root);
  const id = thoughtId(key, who, `${cloneKey(root)}${isPrivate ? "\0private" : ""}`);
  const prior = home === "private" ? store.getPrivateRec("thoughts", id) : store.json.get("thoughts", id);
  const thought = store.putCapture("thoughts", next(prior, { id, question, who, branch: currentBranch(root) || null, now: new Date().toISOString() }), isPrivate);
  const thread = threadsOf([...homeRecs(store, home, isPrivate).filter((t) => t.id !== id), thought]).find((t) => t.key === key)!;
  return { thought, thread, home, isPrivate, existed: !!prior };
}

/** Say that a decision answers a question: only the settler's own record is written, and
 *  everyone's words stay. A public record never names a decision kept in the overlay. */
export function settleThought(store: HunchStore, root: string, ref: string, decisionId: string): Recorded {
  const thread = threadFor(threads(store), ref);
  if (!thread) throw new Error(`no thinking "${ref}" to settle`);
  const isPublic = thread.entries.some((e) => !!store.json.get("thoughts", e.id));
  const named = !isPublic || store.json.get("decisions", decisionId) ? decisionId : null;
  // In a split setup, thinking kept in the overlay is settled there too. What one person keeps
  // to themselves, the question or the answer, settles only there.
  const own = store.isPersonal("decisions", decisionId) || thread.entries.every((e) => store.isPersonal("thoughts", e.id));
  const isPrivate: Privacy = own ? "personal" : !isPublic && !store.unified && store.captureHome(false, "thoughts") === "public";
  return write(store, root, thread.question, isPrivate, (prior, facts) => ({
    ...thoughtAfter(prior, { question: thread.question }, facts), state: "settled", settled_by: named,
  }));
}

/** The thread a new decision answers: the one it names, else the open one with its topic or title. */
export function settledByDecision(store: HunchStore, root: string, decision: Decision, settles: string | undefined): Recorded | null {
  if (settles) return settleThought(store, root, settles, decision.id);
  if (decision.status !== "accepted") return null;
  const keys = new Set([decision.topic ?? "", decision.title].map(questionKey).filter(Boolean));
  const match = threads(store).find((t) => t.state === "open" && keys.has(t.key));
  return match ? settleThought(store, root, match.entries[0]!.id, decision.id) : null;
}

/** The thinking that led to a decision, one line per thread. */
export function thinkingBehind(store: HunchStore, decisionId: string): string[] {
  const led = threads(store).filter((t) => t.entries.some((e) => e.settled_by === decisionId));
  return led.length ? ["thinking that led here:", ...led.map((t) => `  • ${threadLine(t, Date.now())}`)] : [];
}

/** What teammates are weighing or just found on these files, or on what the prompt is about:
 *  each thing once per session, null when there is nothing new. */
export function newsForSession(store: HunchStore, root: string, session: string | undefined, about: { files?: readonly string[]; prompt?: string }): string | null {
  if (!session) return null;
  const all = store.recs("thoughts"), found = store.recs("findings").filter((f) => f.recorded_by);
  if (!all.length && !found.length) return null;
  const own = me(root);
  const threadList = threadsOf(all);
  const there = (p: string): boolean => existsSync(join(root, p));
  let matched: Set<string> | undefined, files = about.files ?? [];
  if (about.prompt) {
    files = promptPaths(about.prompt, root).filter(there);
    // Scored among everything else recorded, by the rules that pick records for a prompt.
    const asFindings = threadList.filter((t) => t.state === "open").map((t): Finding => ({
      id: t.entries[0]!.id, title: t.question, observation: t.entries.map((e) => `${e.considering} ${e.leaning ?? ""}`).join(" "), evidence: [], method: null,
      severity: "medium", triage: "open", affected_files: t.entries.flatMap((e) => e.files), affected_symbols: [], violates_constraint: null, spawned_decision: null,
      observed_at: t.entries[0]!.updated_at, resolved_commit: null, provenance: t.entries[0]!.provenance,
    }));
    matched = new Set(selectForTask(liveSelectionRecords({
      decisions: store.recs("decisions"), bugs: store.recs("bugs"), constraints: store.recs("constraints"), findings: [...store.recs("findings"), ...asFindings],
    }), about.prompt, { root, pathExists: there }).qualifying);
    // A prompt that names its files is about those: a shared word doesn't bring in what others
    // think about other files.
    if (files.length) for (const r of [...all, ...found]) if (("files" in r ? r.files : r.affected_files).length) matched.delete(r.id);
  }
  const items = teamNews({ threads: threadList, findings: found, files, me: own, now: Date.now(), ...(matched ? { matched } : {}) });
  const untold = new Set(unopened(session, NEWS_KEY, items.map((i) => i.key)));
  const { text, keys } = newsText(items.filter((i) => untold.has(i.key)));
  // Not told unless it can be remembered as told: silence beats saying it on every edit.
  return text && noteOpened(session, NEWS_KEY, keys) ? text : null;
}

/** For hosts without hooks: teammates' open thinking on this target, inside a context answer. */
export const thinkingSupplements = (store: HunchStore, root: string, target: string): DeliverySupplement[] =>
  teamNews({ threads: threads(store), findings: [], files: [target], me: me(root), now: Date.now() }).slice(0, 3)
    .map(({ line }, i) => ({ id: /tht_[0-9a-f]+/.exec(line)?.[0] ?? "thinking", kind: "undecided-thinking", text: line, priority: 90 - i }));

/** Threads for a scope (a path or glob), newest first; every thread without one. */
export function threadsForScope(store: HunchStore, scope: string | undefined, all: boolean): Thread[] {
  return threads(store).filter((t) => (all || t.state === "open") && (!scope || threadTouches(t, [scope])));
}
