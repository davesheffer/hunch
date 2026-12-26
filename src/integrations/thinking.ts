/**
 * Reads and writes the thinking of src/core/thoughts.ts for one checkout: who is writing, which
 * store it belongs to, and the thread it joins.
 */
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { proseWithoutSecrets } from "../core/redaction.js";
import { thoughtId } from "../core/ids.js";
import { lexicalTokens, type DeliverySupplement } from "../core/delivery.js";
import { noteOpened, sessionSince, unopened } from "../core/hookcache.js";
import { liveSelectionRecords, promptPaths, selectForTask } from "../core/taskSelection.js";
import { loadOrCreateMachine } from "../core/machine.js";
import { NEWS_KEY, newsText, personName, questionKey, teamNews, threadFor, threadKey, threadLine, threadsOf, threadTouches, thoughtAfter, withoutUndone, type Thread, type ThoughtInput } from "../core/thoughts.js";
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

/** Thoughts as they stand now: a decision thrown away since settles nothing. */
export const asStanding = (store: HunchStore, thoughts: Thought[]): Thought[] => withoutUndone(thoughts, (id) => store.wasDiscarded(id));
export const threads = (store: HunchStore): Thread[] => threadsOf(asStanding(store, store.allRecs("thoughts")));

const MAX_NAMED = 5;
const quoted = (list: readonly Thread[]): string => list.slice(0, MAX_NAMED).map((t) => `${t.entries[0]!.id} "${t.question.slice(0, 100)}"`).join(", ") + (list.length > MAX_NAMED ? ` and ${list.length - MAX_NAMED} more` : "");
/** The thread that is meant, or an error that names the open ones: a near miss closes nothing. */
function savedThread(store: HunchStore, ref: string, what: string): Thread {
  const all = threads(store), found = threadFor(all, ref);
  if (found) return found;
  const open = all.filter((t) => t.state === "open");
  throw new Error(`no thinking "${ref.trim().slice(0, 100)}" to ${what}, so nothing was written. ${open.length ? `Open now: ${quoted(open)}. Pass the tht_* id that is meant.` : "No thinking is open."}`);
}
/** Where a closing word about a thread belongs: beside it, never in a more public place. */
function besideThread(store: HunchStore, thread: Thread): Privacy {
  if (thread.entries.every((e) => store.isPersonal("thoughts", e.id))) return "personal";
  return !thread.entries.some((e) => !!store.json.get("thoughts", e.id)) && !store.unified && store.captureHome(false, "thoughts") === "public";
}

export interface Recorded { thought: Thought; thread: Thread; home: "public" | "private"; isPrivate: Privacy; existed: boolean }
interface Facts { id: string; question: string; who: string; branch: string | null; now: string }

/** Save this person's view of a question. Refuses a tht_* id nobody has. */
export function recordThought(store: HunchStore, root: string, input: ThoughtInput, isPrivate: Privacy = false): Recorded {
  if (input.state === "dropped") {
    const thread = savedThread(store, input.question, "drop");
    return write(store, root, thread.question, isPrivate || besideThread(store, thread), (prior, facts) => thoughtAfter(prior, input, facts));
  }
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
  const thread = threadsOf([...homeRecs(store, home, isPrivate).filter((t) => t.id !== id), thought]).find((t) => t.key === threadKey(question))!;
  return { thought, thread, home, isPrivate, existed: !!prior };
}

/** Say that a decision answers a question: only the settler's own record is written, and
 *  everyone's words stay. A public record never names a decision kept in the overlay. */
export function settleThought(store: HunchStore, root: string, ref: string, decisionId: string): Recorded {
  const thread = savedThread(store, ref, "settle");
  const isPublic = thread.entries.some((e) => !!store.json.get("thoughts", e.id));
  const named = !isPublic || store.json.get("decisions", decisionId) ? decisionId : null;
  // In a split setup, thinking kept in the overlay is settled there too. What one person keeps
  // to themselves, the question or the answer, settles only there.
  const isPrivate: Privacy = store.isPersonal("decisions", decisionId) ? "personal" : besideThread(store, thread);
  return write(store, root, thread.question, isPrivate, (prior, facts) => ({
    ...thoughtAfter(prior, { question: thread.question }, facts), state: "settled", settled_by: named,
  }));
}

/** The thread a new decision answers: the one it names, else the open one with its topic or title. */
export function settledByDecision(store: HunchStore, root: string, decision: Decision, settles: string | undefined): Recorded | null {
  if (settles) return settleThought(store, root, settles, decision.id);
  if (decision.status !== "accepted") return null;
  const keys = new Set([decision.topic ?? "", decision.title].map(threadKey).filter(Boolean));
  const match = threads(store).find((t) => t.state === "open" && keys.has(t.key));
  return match ? settleThought(store, root, match.entries[0]!.id, decision.id) : null;
}

const ASKING = new Set(["how", "what", "who", "why", "should", "would", "could", "do", "does", "did", "our", "we", "you", "not", "new", "add", "all", "any", "get", "let", "one", "still", "want", "need", "make"]);
/** Open thinking a decision may answer: about one of its files and a word in common, or most of
 *  the question's words. Only asked about, never settled by a guess. */
export function mayAnswer(store: HunchStore, decision: Decision, max = 2): Thread[] {
  if (decision.status !== "accepted") return [];
  const said = lexicalTokens(`${decision.title} ${decision.topic ?? ""} ${decision.decision}`);
  return threads(store).filter((t) => t.state === "open").map((t) => {
    const asked = [...lexicalTokens(t.question)].filter((w) => !ASKING.has(w)), shared = asked.filter((w) => said.has(w)).length;
    const near = threadTouches(t, decision.related_files);
    return { t, score: near && shared ? shared + 1 : shared >= 2 && shared * 2 >= asked.length ? shared : 0 };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.t);
}

/** The thinking that led to a decision, one line per thread. */
export function thinkingBehind(store: HunchStore, decisionId: string): string[] {
  const led = threadsOf(store.allRecs("thoughts")).filter((t) => t.entries.some((e) => e.settled_by === decisionId));
  return led.length ? ["thinking that led here:", ...led.map((t) => `  • ${threadLine(t, Date.now())}`)] : [];
}

/** What belongs to the reader, and what stays between them and Hunch. Somebody without a Git name is
 *  known by their clone. */
function reader(store: HunchStore, root: string): { me: string; isMine: (t: Thought) => boolean; isPrivate: (id: string) => boolean } {
  const own = me(root);
  let clone: string | undefined;
  return {
    me: own,
    isMine: (t) => (t.who ? t.who === own : ["", "\0private"].some((kept) => t.id === thoughtId(questionKey(t.question), "", `${clone ??= cloneKey(root)}${kept}`))),
    isPrivate: (id) => store.isPersonal("thoughts", id) || (!store.unified && !store.json.get("thoughts", id)),
  };
}

/** What was left open before this session, and what teammates are weighing or just found, on these
 *  files or on what the prompt is about: each thing once per session, null when there is nothing new. */
export function newsForSession(store: HunchStore, root: string, session: string | undefined, about: { files?: readonly string[]; prompt?: string }): string | null {
  if (!session) return null;
  const since = sessionSince(session);
  const all = store.allRecs("thoughts"), found = store.recs("findings").filter((f) => f.recorded_by);
  if (!all.length && !found.length) return null;
  const threadList = threadsOf(asStanding(store, all));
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
  const items = teamNews({ threads: threadList, findings: found, files, ...reader(store, root), since, now: Date.now(), ...(matched ? { matched } : {}) });
  const untold = new Set(unopened(session, NEWS_KEY, items.map((i) => i.key)));
  const { text, keys } = newsText(items.filter((i) => untold.has(i.key)));
  // Not told unless it can be remembered as told: silence beats saying it on every edit.
  return text && noteOpened(session, NEWS_KEY, keys) ? text : null;
}

/** This process may outlive a chat, so an older thought counts as one from before too. */
const EARLIER_MS = 8 * 3_600_000;
/** For hosts without hooks: open thinking on this target, inside a context answer. */
export const thinkingSupplements = (store: HunchStore, root: string, target: string): DeliverySupplement[] =>
  teamNews({ threads: threads(store), findings: [], files: [target], ...reader(store, root), since: Math.max(performance.timeOrigin, Date.now() - EARLIER_MS), now: Date.now() }).slice(0, 3)
    .map(({ line }, i) => ({ id: /tht_[0-9a-f]+/.exec(line)?.[0] ?? "thinking", kind: "undecided-thinking", text: line, priority: 90 - i }));

/** Threads for a scope (a path or glob), newest first; every thread without one. */
export function threadsForScope(store: HunchStore, scope: string | undefined, all: boolean): Thread[] {
  return threads(store).filter((t) => (all || t.state === "open") && (!scope || threadTouches(t, [scope])));
}
