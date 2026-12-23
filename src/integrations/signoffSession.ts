/**
 * The writing half of sign-off (src/core/signoff.ts): open a question, then settle it with an
 * answer whose origin the CALLER has established. Callers are the hook (the person's own
 * prompt or menu choice), the MCP form and the terminal command. Nothing here may be called
 * with an answer that came from a tool argument.
 */
import type { HunchStore } from "../store/hunchStore.js";
import type { Decision } from "../core/types.js";
import { readConfig } from "../core/config.js";
import { captureConflicts, isLive } from "../core/topics.js";
import { hunchPaths } from "../core/paths.js";
import { appendRuleLog, currentRunContext } from "../core/lifecycle.js";
import {
  answerInPrompt, askCode, askLine, endsWithAsk, idsIn, isNeeded, loadSignoff, outcomeLine, parseAnswer, questionHash, resolveVerdict, revised, saveSignoff,
  signoffBrief, signoffQueue, signoffReason, storedTerms, stripForUndo, UNDO_RE, VERDICTS,
  type Answer, type Outcome, type Revision, type SignoffItem, type SignoffRecord,
} from "../core/signoff.js";
import { refreshExistingGrounding } from "./providers.js";
import { flushMemoryHome, heldNotice, inNextCommitMode, type MemoryHome } from "./sync.js";

/** `hash` is the version asked about: hand it back to settleSignoff. */
export interface Asked { item: SignoffItem; brief: string; hash: string }

/** `advisory` keeps a private overlay's records out of a chat, as every chat-facing tool does. */
export function pendingSignoffs(store: HunchStore, advisory = false): { needed: SignoffItem[]; optional: SignoffItem[] } {
  const queue = signoffQueue({ constraints: advisory ? store.advisoryRecs("constraints") : store.recs("constraints"), decisions: advisory ? store.advisoryRecs("decisions") : store.recs("decisions") });
  return { needed: queue.filter(isNeeded), optional: queue.filter((i) => !isNeeded(i)) };
}

function find(store: HunchStore, id: string): SignoffRecord | null {
  if (id.startsWith("con_")) { const record = store.getRec("constraints", id); return record ? { kind: "constraint", record } : null; }
  if (id.startsWith("dec_")) { const record = store.getRec("decisions", id); return record ? { kind: "decision", record } : null; }
  return null;
}

function itemFor(store: HunchStore, id: string): Outcome<SignoffItem> {
  const rec = find(store, id);
  if (!rec) return { ok: false, reason: `${id} was not found` };
  const reason = signoffReason(rec);
  return reason ? { ok: true, value: { ...rec, reason } } : { ok: false, reason: `${id} isn't waiting for sign-off` };
}

function dependents(store: HunchStore, item: SignoffItem): number {
  const files = (item.kind === "constraint" ? item.record.scope : item.record.related_files).filter((f) => !/[*?[\]{}]/.test(f)).slice(0, 5);
  try { return new Set(files.flatMap((f) => store.blastRadiusFiles(f).map((b) => b.file))).size; } catch { return 0; }
}

/** Open the question about `id`, or about the next record that needs one. A `revision` is
 *  kept beside the question; the stored record doesn't change until a person applies it. */
export function openSignoff(store: HunchStore, root: string, opts: { id?: string; skip?: readonly string[]; optional?: boolean; revision?: Revision; advisory?: boolean } = {}): Outcome<Asked | null> {
  const { needed, optional } = pendingSignoffs(store, opts.advisory);
  let item: SignoffItem | undefined;
  if (opts.id) {
    const found = itemFor(store, opts.id);
    if (!found.ok) return found;
    if (opts.advisory && ![...needed, ...optional].some((i) => i.record.id === opts.id)) return { ok: false, reason: `${opts.id} is private to this machine: sign it off in a terminal with hunch signoff ${opts.id}` };
    item = found.value;
  } else item = [...needed, ...(opts.optional ? optional : [])].find((i) => !opts.skip?.includes(i.record.id));
  if (!item) return { ok: true, value: null };
  const state = loadSignoff(root);
  const id = item.record.id;
  if (opts.revision) {
    const check = revised(item, opts.revision);
    if (!check.ok) return check;
  }
  // Asking again about an unchanged record keeps the redraft already on the table.
  const kept = state.open[id];
  const revision = opts.revision ? { ...kept?.revision, ...opts.revision } : kept && kept.hash === questionHash(item, kept.revision) ? kept.revision : undefined;
  const hash = questionHash(item, revision);
  state.open[id] = { hash, at: new Date().toISOString(), ...(revision ? { revision } : {}) };
  saveSignoff(root, state);
  const remaining = needed.filter((i) => i.record.id !== id && !opts.skip?.includes(i.record.id)).length;
  return { ok: true, value: { item, hash, brief: signoffBrief(item, revision, { dependents: dependents(store, item), remaining, stops: readConfig(hunchPaths(root)).firmness === "strict" }) } };
}

const homeOf = (store: HunchStore, rec: SignoffRecord): MemoryHome =>
  store.getPrivateRec(rec.kind === "constraint" ? "constraints" : "decisions", rec.record.id) ? "private" : "public";

/** Store the record (closing the decision it replaces, if any) and commit it where the
 *  repository's own setting says so. Returns why it is not committed, or "". */
function write(store: HunchStore, root: string, rec: SignoffRecord, message: string, also: { closes?: string; reopens?: Decision } = {}): string {
  const home = homeOf(store, rec);
  if (rec.kind === "constraint") store.putWhereItLives("constraints", rec.record);
  else {
    store.putWhereItLives("decisions", rec.record);
    if (also.closes) { if (home === "private") store.supersedePrivate(also.closes, rec.record); else store.supersede(also.closes, rec.record); }
    if (also.reopens) store.putWhereItLives("decisions", also.reopens);
  }
  store.reindex();
  const hunchDir = hunchPaths(root).hunch;
  if (home === "public" && !store.autoCommit && !inNextCommitMode(hunchDir)) refreshExistingGrounding(root, store);
  const flushed = flushMemoryHome(store, hunchDir, home, message);
  if (home === "private" || flushed === "committed" || flushed === "pushed") return "";
  return flushed === "held" ? heldNotice(hunchDir) : "it is saved in .hunch/ but not committed yet";
}

/** Accepting `d` must leave its topic with one live decision: what it replaces is closed,
 *  and any other live one has to be settled first. */
function topicClash(store: HunchStore, d: Decision, home: MemoryHome): Outcome<string | undefined> {
  const closes = d.supersedes && store.decisionInStore(d.supersedes, home === "private") ? d.supersedes : undefined;
  const others = d.topic ? captureConflicts(store.recsInHome("decisions", home), d.topic, d.id, closes ?? null) : [];
  return others.length ? { ok: false, reason: `${others.map((o) => o.id).join(", ")} already decides "${d.topic}": archive it first, or discard this one` } : { ok: true, value: closes };
}

export interface Settled { id: string; changed: boolean; line: string; note?: string; detail?: string }

/** Record a person's answer to an open question. Refuses when the record is no longer the
 *  one that was asked about, so nobody signs text they didn't see. */
export function settleSignoff(store: HunchStore, root: string, id: string, answer: Answer, askedHash?: string): Outcome<Settled> {
  const state = loadSignoff(root);
  const question = state.open[id];
  if (!question) return { ok: false, reason: `no open question about ${id}` };
  if (askedHash && askedHash !== question.hash) return { ok: false, reason: `${id} was redrafted while you were answering, so it has to be asked again` };
  const found = itemFor(store, id);
  if (!found.ok) return found;
  const item = found.value;
  if (questionHash(item, question.revision) !== question.hash) {
    delete state.open[id];
    saveSignoff(root, state);
    return { ok: false, reason: `${id} changed after the question was asked, so it has to be asked again` };
  }
  if (answer.verdict === "change") {
    // The question on the table is withdrawn: a later "apply" has to be about the redraft.
    // What was already redrafted stays, so the next redraft builds on it.
    if (question.revision) state.open[id] = { ...question, hash: "withdrawn" };
    else delete state.open[id];
    saveSignoff(root, state);
    return { ok: true, value: { id, changed: false, line: `${id} not applied: you want it changed`, ...(answer.note ? { note: answer.note } : {}) } };
  }
  const next = resolveVerdict(item, answer, question.revision, new Date().toISOString());
  if (!next.ok) return next;
  let closes: string | undefined;
  if (next.value.kind === "decision" && item.kind === "decision" && isLive(next.value.record) && !isLive(item.record)) {
    const clash = topicClash(store, next.value.record, homeOf(store, next.value));
    if (!clash.ok) return clash;
    closes = clash.value;
  }
  const closed = closes ? store.getRec("decisions", closes) : undefined;
  const pending = write(store, root, next.value, `hunch: ${answer.verdict === "apply" ? "confirm" : "remove"} ${id}`, { closes });
  if (item.kind === "constraint" && item.record.challenge && answer.verdict === "apply") {
    const ctx = currentRunContext();
    try { appendRuleLog(root, { kind: "challenge_clear", at: new Date().toISOString(), rule_id: id, reason: "kept at sign-off", session_id: ctx.session_id, run_id: ctx.run_id }); } catch { /* the log is optional */ }
  }
  const stored = find(store, id)!;
  delete state.open[id];
  state.last = { id, verdict: answer.verdict, before: item.record, after_hash: questionHash(stored), ...(closed ? { closed } : {}) };
  saveSignoff(root, state);
  return { ok: true, value: { id, changed: true, line: `${outcomeLine(stored, answer.verdict)}${closed ? `. It replaces ${closed.id}` : ""}`, detail: `${answer.verdict === "apply" && question.revision ? storedTerms(stored) : ""}${pending ? ` Note: ${pending}.` : ""}` } };
}

/** Put the last answered record back as it was, unless something changed it since. */
export function undoSignoff(store: HunchStore, root: string): Outcome<Settled> {
  const state = loadSignoff(root);
  const last = state.last;
  if (!last) return { ok: false, reason: "there is no sign-off to undo" };
  const current = find(store, last.id);
  if (!current || questionHash(current) !== last.after_hash) return { ok: false, reason: `${last.id} changed since, so it was left alone` };
  const before = (current.kind === "constraint" ? { kind: "constraint", record: last.before } : { kind: "decision", record: last.before }) as SignoffRecord;
  if (before.kind === "decision" && isLive(before.record) && current.kind === "decision" && !isLive(current.record)) {
    const clash = topicClash(store, before.record, homeOf(store, before));
    if (!clash.ok) return clash;
  }
  write(store, root, before, `hunch: restore ${last.id}`, { reopens: last.closed });
  delete state.last;
  saveSignoff(root, state);
  return { ok: true, value: { id: last.id, changed: true, line: `${last.id} is back as it was before you answered` } };
}

export interface HumanReply { context: string; notice: string }

const report = (r: Outcome<Settled>, undone = false): HumanReply => {
  if (!r.ok) return { context: `Hunch sign-off: NOT recorded. ${r.reason}. Tell the user, and ask again if they want to.`, notice: `Hunch: not recorded. ${r.reason}.` };
  if (!r.value.changed) {
    return {
      context: `Hunch sign-off: ${r.value.line}.${r.value.note ? ` Their words: "${r.value.note}".` : " Ask what should change."} Redraft it with hunch_signoff(action:"revise", id:"${r.value.id}", revision:{…}), show them the new version and ask again. Nothing is written until they say apply.`,
      notice: `Hunch: ${r.value.line}. Nothing was written.`,
    };
  }
  return {
    context: `Hunch sign-off: recorded, ${r.value.line}.${r.value.detail ?? ""} Say so in one line, then go on with hunch_signoff(action:"next") if the user is in a sign-off session, or back to their work if not.`,
    notice: `Hunch: ${r.value.line}.${r.value.detail ?? ""}${undone ? "" : " Say \"undo sign-off\" to take it back."}`,
  };
};

const VERDICT_FIRST = /^\W*(?:yes[, ]+)?(apply|discard|archive)\b/i;

/** The person's chat message, if it answers an open question. It counts only right after the
 *  assistant's message ended with that question, in its latest version: "apply" about
 *  something else, in another session or after an unseen redraft never signs anything. A host
 *  that hands over no transcript can't show that, so there the person names the record.
 *  Null = not an answer. */
export function answerFromPrompt(openStore: () => HunchStore, root: string, prompt: string | undefined, lastAssistantText: () => string, hasTranscript = true): HumanReply | null {
  const state = loadSignoff(root);
  const said = prompt ? stripForUndo(prompt) : "";
  if (UNDO_RE.test(said)) return state.last ? report(undoSignoff(openStore(), root), true) : null;
  const open = Object.keys(state.open);
  if (!open.length || !said) return null;
  const answer = answerInPrompt(prompt);
  const nothing = (context: string, notice: string): HumanReply => ({ context: `Hunch sign-off: nothing was recorded. ${context}`, notice: `Hunch: nothing was recorded. ${notice}` });
  if (!hasTranscript) {
    if (answer?.id) return open.includes(answer.id) ? report(settleSignoff(openStore(), root, answer.id, answer)) : null;
    return answer && answer.verdict !== "change" && !answer.note
      ? { context: `Hunch sign-off: the user said "${answer.verdict}" and nothing was recorded, because this client doesn't show Hunch what it answers. If they meant a sign-off, ask them to name the record: "${answer.verdict} ${open[0]}". Otherwise ignore this.`, notice: "" }
      : null;
  }
  const last = lastAssistantText();
  const asked = open.find((id) => endsWithAsk(last, id, state.open[id]!.hash));
  if (asked && answer && (!answer.id || answer.id === asked)) return report(settleSignoff(openStore(), root, asked, answer));
  if (asked && !answer && VERDICT_FIRST.test(said)) return nothing(`The user's reply about ${asked} starts with a verdict but says more, so it isn't a clear answer. Ask what they mean.`, `To answer, send just one word: apply, discard, change or archive.`);
  if (answer?.id && open.includes(answer.id)) return nothing(`The user answered about ${answer.id}, but your last message didn't end with its current question. Show it with hunch_signoff(action:"show", id:"${answer.id}") and ask again.`, `${answer.id} has to be shown first.`);
  // Anything else, "apply" about a migration included, is ordinary work.
  const named = idsIn(last).filter((id) => open.includes(id));
  if (!named.length || !answer || answer.verdict === "change" || answer.note) return null;
  return {
    context: `Hunch sign-off: the user said "${answer.verdict}" and nothing was recorded. If they meant ${named.join(" or ")}, end your message with the exact question line for one record, for example "${askLine(named[0]!, state.open[named[0]!]!.hash)}". Otherwise ignore this.`,
    notice: "",
  };
}

/** Menu answers (Claude Code's AskUserQuestion): the question has to name the record and its
 *  current code, and the options have to be the four verdicts, so no other menu counts. */
export function answersFromMenu(openStore: () => HunchStore, root: string, picks: ReadonlyArray<{ question: string; answer: string; options: readonly string[] }>): HumanReply | null {
  const replies: HumanReply[] = [];
  for (const pick of picks) {
    const state = loadSignoff(root);
    const named = idsIn(pick.question);
    const id = named.length === 1 ? named[0]! : "";
    const question = state.open[id];
    const answer = parseAnswer(pick.answer);
    const options = pick.options.map((o) => o.trim().toLowerCase()).sort().join();
    if (!question || options !== [...VERDICTS].sort().join() || !answer || (answer.id && answer.id !== id)) continue;
    if (!pick.question.includes(`(${askCode(question.hash)})`)) { replies.push(report({ ok: false, reason: `${id} was redrafted since this menu was written` })); continue; }
    replies.push(report(settleSignoff(openStore(), root, id, answer)));
  }
  return replies.length ? { context: replies.map((r) => r.context).join("\n"), notice: replies.map((r) => r.notice).filter(Boolean).join("\n") } : null;
}
