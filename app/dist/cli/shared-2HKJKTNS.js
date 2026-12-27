import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  noteOpened,
  sessionSince,
  unopened
} from "./shared-D43OX3CA.js";
import {
  NEWS_KEY,
  loadOrCreateMachine,
  newsText,
  personName,
  questionKey,
  teamNews,
  thoughtAfter,
  threadFor,
  threadKey,
  threadLine,
  threadTouches,
  threadsOf,
  withoutUndone
} from "./shared-MNOYAKP7.js";
import {
  liveSelectionRecords,
  promptPaths,
  selectForTask
} from "./shared-5NCXN4AJ.js";
import {
  lexicalTokens
} from "./shared-SABKXKBF.js";
import {
  currentBranch,
  gitCommonDir,
  gitUserName
} from "./shared-NIY4H23U.js";
import {
  thoughtId
} from "./shared-XYNG3PFX.js";
import {
  proseWithoutSecrets
} from "./shared-5TTIZPL7.js";

// src/integrations/thinking.ts
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
var me = (root) => personName(gitUserName(root));
function cloneKey(root) {
  let machine;
  try {
    machine = loadOrCreateMachine().id;
  } catch {
    machine = hostname();
  }
  return `${machine}\0${gitCommonDir(root)}`;
}
var homeRecs = (store, home, isPrivate) => isPrivate === "personal" ? store.allRecs("thoughts") : home === "public" ? store.json.loadAll("thoughts") : store.recs("thoughts");
var asStanding = (store, thoughts) => withoutUndone(thoughts, (id) => store.wasDiscarded(id));
var threads = (store) => threadsOf(asStanding(store, store.allRecs("thoughts")));
var MAX_NAMED = 5;
var quoted = (list) => list.slice(0, MAX_NAMED).map((t) => `${t.entries[0].id} "${t.question.slice(0, 100)}"`).join(", ") + (list.length > MAX_NAMED ? ` and ${list.length - MAX_NAMED} more` : "");
function savedThread(store, ref, what) {
  const all = threads(store), found = threadFor(all, ref);
  if (found) return found;
  const open = all.filter((t) => t.state === "open");
  throw new Error(`no thinking "${ref.trim().slice(0, 100)}" to ${what}, so nothing was written. ${open.length ? `Open now: ${quoted(open)}. Pass the tht_* id that is meant.` : "No thinking is open."}`);
}
function besideThread(store, thread) {
  if (thread.entries.every((e) => store.isPersonal("thoughts", e.id))) return "personal";
  return !thread.entries.some((e) => !!store.json.get("thoughts", e.id)) && !store.unified && store.captureHome(false, "thoughts") === "public";
}
function recordThought(store, root, input, isPrivate = false) {
  if (input.state === "dropped") {
    const thread = savedThread(store, input.question, "drop");
    return write(store, root, thread.question, isPrivate || besideThread(store, thread), (prior, facts) => thoughtAfter(prior, input, facts));
  }
  return write(store, root, input.question, isPrivate, (prior, facts) => thoughtAfter(prior, input, facts));
}
function write(store, root, ref, asked, next) {
  const isPrivate = store.keepsPersonal("thoughts", asked) ? "personal" : asked;
  const home = store.captureHome(isPrivate, "thoughts");
  const joined = threadFor(threadsOf(homeRecs(store, home, isPrivate)), ref);
  if (!joined && /^tht_[0-9a-f]+$/.test(ref.trim())) throw new Error(`no thinking ${ref.trim()} here; pass the question in words to start it`);
  const question = joined?.question ?? proseWithoutSecrets(ref).replace(/\s+/g, " ").trim().slice(0, 200);
  const key = questionKey(question);
  if (!key) throw new Error("the question is empty");
  const who = me(root);
  const id = thoughtId(key, who, `${cloneKey(root)}${isPrivate ? "\0private" : ""}`);
  const prior = home === "private" ? store.getPrivateRec("thoughts", id) : store.json.get("thoughts", id);
  const thought = store.putCapture("thoughts", next(prior, { id, question, who, branch: currentBranch(root) || null, now: (/* @__PURE__ */ new Date()).toISOString() }), isPrivate);
  const thread = threadsOf([...homeRecs(store, home, isPrivate).filter((t) => t.id !== id), thought]).find((t) => t.key === threadKey(question));
  return { thought, thread, home, isPrivate, existed: !!prior };
}
function settleThought(store, root, ref, decisionId) {
  const thread = savedThread(store, ref, "settle");
  const isPublic = thread.entries.some((e) => !!store.json.get("thoughts", e.id));
  const named = !isPublic || store.json.get("decisions", decisionId) ? decisionId : null;
  const isPrivate = store.isPersonal("decisions", decisionId) ? "personal" : besideThread(store, thread);
  return write(store, root, thread.question, isPrivate, (prior, facts) => ({
    ...thoughtAfter(prior, { question: thread.question }, facts),
    state: "settled",
    settled_by: named
  }));
}
function settledByDecision(store, root, decision, settles) {
  if (settles) return settleThought(store, root, settles, decision.id);
  if (decision.status !== "accepted") return null;
  const keys = new Set([decision.topic ?? "", decision.title].map(threadKey).filter(Boolean));
  const match = threads(store).find((t) => t.state === "open" && keys.has(t.key));
  return match ? settleThought(store, root, match.entries[0].id, decision.id) : null;
}
var ASKING = /* @__PURE__ */ new Set(["how", "what", "who", "why", "should", "would", "could", "do", "does", "did", "our", "we", "you", "not", "new", "add", "all", "any", "get", "let", "one", "still", "want", "need", "make"]);
function mayAnswer(store, decision, max = 2) {
  if (decision.status !== "accepted") return [];
  const said = lexicalTokens(`${decision.title} ${decision.topic ?? ""} ${decision.decision}`);
  return threads(store).filter((t) => t.state === "open").map((t) => {
    const asked = [...lexicalTokens(t.question)].filter((w) => !ASKING.has(w)), shared = asked.filter((w) => said.has(w)).length;
    const near = threadTouches(t, decision.related_files);
    return { t, score: near && shared ? shared + 1 : shared >= 2 && shared * 2 >= asked.length ? shared : 0 };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.t);
}
function thinkingBehind(store, decisionId) {
  const led = threadsOf(store.allRecs("thoughts")).filter((t) => t.entries.some((e) => e.settled_by === decisionId));
  return led.length ? ["thinking that led here:", ...led.map((t) => `  \u2022 ${threadLine(t, Date.now())}`)] : [];
}
function reader(store, root) {
  const own = me(root);
  let clone;
  return {
    me: own,
    isMine: (t) => t.who ? t.who === own : ["", "\0private"].some((kept) => t.id === thoughtId(questionKey(t.question), "", `${clone ??= cloneKey(root)}${kept}`)),
    isPrivate: (id) => store.isPersonal("thoughts", id) || !store.unified && !store.json.get("thoughts", id)
  };
}
function newsForSession(store, root, session, about) {
  if (!session) return null;
  const since = sessionSince(session);
  const all = store.allRecs("thoughts"), found = store.recs("findings").filter((f) => f.recorded_by);
  if (!all.length && !found.length) return null;
  const threadList = threadsOf(asStanding(store, all));
  const there = (p) => existsSync(join(root, p));
  let matched, files = about.files ?? [];
  if (about.prompt) {
    files = promptPaths(about.prompt, root).filter(there);
    const asFindings = threadList.filter((t) => t.state === "open").map((t) => ({
      id: t.entries[0].id,
      title: t.question,
      observation: t.entries.map((e) => `${e.considering} ${e.leaning ?? ""}`).join(" "),
      evidence: [],
      method: null,
      severity: "medium",
      triage: "open",
      affected_files: t.entries.flatMap((e) => e.files),
      affected_symbols: [],
      violates_constraint: null,
      spawned_decision: null,
      observed_at: t.entries[0].updated_at,
      resolved_commit: null,
      provenance: t.entries[0].provenance
    }));
    matched = new Set(selectForTask(liveSelectionRecords({
      decisions: store.recs("decisions"),
      bugs: store.recs("bugs"),
      constraints: store.recs("constraints"),
      findings: [...store.recs("findings"), ...asFindings]
    }), about.prompt, { root, pathExists: there }).qualifying);
    if (files.length) {
      for (const r of [...all, ...found]) if (("files" in r ? r.files : r.affected_files).length) matched.delete(r.id);
    }
  }
  const items = teamNews({ threads: threadList, findings: found, files, ...reader(store, root), since, now: Date.now(), ...matched ? { matched } : {} });
  const untold = new Set(unopened(session, NEWS_KEY, items.map((i) => i.key)));
  const { text, keys } = newsText(items.filter((i) => untold.has(i.key)));
  return text && noteOpened(session, NEWS_KEY, keys) ? text : null;
}
var EARLIER_MS = 8 * 36e5;
var thinkingSupplements = (store, root, target) => teamNews({ threads: threads(store), findings: [], files: [target], ...reader(store, root), since: Math.max(performance.timeOrigin, Date.now() - EARLIER_MS), now: Date.now() }).slice(0, 3).map(({ line }, i) => ({ id: /tht_[0-9a-f]+/.exec(line)?.[0] ?? "thinking", kind: "undecided-thinking", text: line, priority: 90 - i }));
function threadsForScope(store, scope, all) {
  return threads(store).filter((t) => (all || t.state === "open") && (!scope || threadTouches(t, [scope])));
}

export {
  me,
  asStanding,
  threads,
  recordThought,
  settleThought,
  settledByDecision,
  mayAnswer,
  thinkingBehind,
  newsForSession,
  thinkingSupplements,
  threadsForScope
};
