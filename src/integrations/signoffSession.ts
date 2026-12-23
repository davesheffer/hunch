/**
 * The writing half of sign-off (src/core/signoff.ts): open a question, then settle it with an
 * answer whose origin the CALLER has established. Callers are the hook (the person's own
 * prompt or menu choice), the MCP form and the terminal command. Nothing here may be called
 * with an answer that came from a tool argument.
 */
import type { HunchStore } from "../store/hunchStore.js";
import { hunchPaths } from "../core/paths.js";
import { appendRuleLog, currentRunContext } from "../core/lifecycle.js";
import {
  answerInPrompt, idsIn, isNeeded, loadSignoff, outcomeLine, parseAnswer, questionHash, resolveVerdict, revised, saveSignoff,
  signoffBrief, signoffQueue, signoffReason, stripForUndo, UNDO_RE,
  type Answer, type Outcome, type Revision, type SignoffItem, type SignoffRecord,
} from "../core/signoff.js";
import { refreshExistingGrounding } from "./providers.js";
import { flushMemoryHome, inNextCommitMode, type MemoryHome } from "./sync.js";

export interface Asked { item: SignoffItem; brief: string }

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
  state.open[id] = { hash: questionHash(item, revision), at: new Date().toISOString(), ...(revision ? { revision } : {}) };
  saveSignoff(root, state);
  const remaining = needed.filter((i) => i.record.id !== id && !opts.skip?.includes(i.record.id)).length;
  return { ok: true, value: { item, brief: signoffBrief(item, revision, { dependents: dependents(store, item), remaining }) } };
}

function write(store: HunchStore, root: string, rec: SignoffRecord, message: string): MemoryHome {
  const kind = rec.kind === "constraint" ? "constraints" as const : "decisions" as const;
  const home: MemoryHome = store.getPrivateRec(kind, rec.record.id) ? "private" : "public";
  if (rec.kind === "constraint") store.putWhereItLives("constraints", rec.record);
  else store.putWhereItLives("decisions", rec.record);
  store.reindex();
  const hunchDir = hunchPaths(root).hunch;
  if (home === "public" && !store.autoCommit && !inNextCommitMode(hunchDir)) refreshExistingGrounding(root, store);
  flushMemoryHome(store, hunchDir, home, message);
  return home;
}

export interface Settled { id: string; changed: boolean; line: string; note?: string }

/** Record a person's answer to an open question. Refuses when the record is no longer the
 *  one that was asked about, so nobody signs text they didn't see. */
export function settleSignoff(store: HunchStore, root: string, id: string, answer: Answer): Outcome<Settled> {
  const state = loadSignoff(root);
  const question = state.open[id];
  if (!question) return { ok: false, reason: `no open question about ${id}` };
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
    delete state.open[id];
    saveSignoff(root, state);
    return { ok: true, value: { id, changed: false, line: `${id} not applied: you want it changed`, ...(answer.note ? { note: answer.note } : {}) } };
  }
  const next = resolveVerdict(item, answer, question.revision, new Date().toISOString());
  if (!next.ok) return next;
  write(store, root, next.value, `hunch: ${answer.verdict === "apply" ? "confirm" : "remove"} ${id}`);
  if (item.kind === "constraint" && item.record.challenge && answer.verdict === "apply") {
    const ctx = currentRunContext();
    try { appendRuleLog(root, { kind: "challenge_clear", at: new Date().toISOString(), rule_id: id, reason: "kept at sign-off", session_id: ctx.session_id, run_id: ctx.run_id }); } catch { /* the log is optional */ }
  }
  const stored = find(store, id)!;
  delete state.open[id];
  state.last = { id, verdict: answer.verdict, before: item.record, after_hash: questionHash(stored) };
  saveSignoff(root, state);
  return { ok: true, value: { id, changed: true, line: outcomeLine(stored, answer.verdict) } };
}

/** Put the last answered record back as it was, unless something changed it since. */
export function undoSignoff(store: HunchStore, root: string): Outcome<Settled> {
  const state = loadSignoff(root);
  const last = state.last;
  if (!last) return { ok: false, reason: "there is no sign-off to undo" };
  const current = find(store, last.id);
  if (!current || questionHash(current) !== last.after_hash) return { ok: false, reason: `${last.id} changed since, so it was left alone` };
  write(store, root, (current.kind === "constraint" ? { kind: "constraint", record: last.before } : { kind: "decision", record: last.before }) as SignoffRecord, `hunch: restore ${last.id}`);
  delete state.last;
  saveSignoff(root, state);
  return { ok: true, value: { id: last.id, changed: true, line: `${last.id} is back as it was before you answered` } };
}

export interface HumanReply { context: string; notice: string }

const report = (r: Outcome<Settled>): HumanReply => {
  if (!r.ok) return { context: `Hunch sign-off: NOT recorded. ${r.reason}. Tell the user, and ask again if they want to.`, notice: `Hunch: not recorded. ${r.reason}.` };
  if (!r.value.changed) {
    return {
      context: `Hunch sign-off: ${r.value.line}.${r.value.note ? ` Their words: "${r.value.note}".` : " Ask what should change."} Redraft it with hunch_signoff(action:"revise", id:"${r.value.id}", revision:{…}), show them the new version and ask again. Nothing is written until they say apply.`,
      notice: `Hunch: ${r.value.line}. Nothing was written.`,
    };
  }
  return {
    context: `Hunch sign-off: recorded, ${r.value.line}. Say so in one line, then go on with hunch_signoff(action:"next") if the user is in a sign-off session, or back to their work if not.`,
    notice: `Hunch: ${r.value.line}. Say "undo sign-off" to take it back.`,
  };
};

/** The person's chat message, if it answers an open question. A bare verdict counts only when
 *  the assistant's last message named exactly one open record: otherwise the person has to
 *  name it, so "apply" about something else never signs anything. Null = not an answer. */
export function answerFromPrompt(openStore: () => HunchStore, root: string, prompt: string | undefined, lastAssistantText: () => string): HumanReply | null {
  const state = loadSignoff(root);
  if (prompt && UNDO_RE.test(stripForUndo(prompt))) return state.last ? report(undoSignoff(openStore(), root)) : null;
  const open = Object.keys(state.open);
  if (!open.length) return null;
  const answer = answerInPrompt(prompt);
  if (!answer) return null;
  if (answer.id) return open.includes(answer.id) ? report(settleSignoff(openStore(), root, answer.id, answer)) : null;
  const named = idsIn(lastAssistantText()).filter((id) => open.includes(id));
  if (named.length === 1) return report(settleSignoff(openStore(), root, named[0]!, answer));
  // An ordinary "change the header" with a question open somewhere is not about sign-off.
  if (!named.length && (answer.verdict === "change" || answer.note)) return null;
  const which = named.length ? named : open;
  return {
    context: `Hunch sign-off: the user said "${answer.verdict}", but it isn't clear which record they mean (${which.join(", ")}). Nothing was recorded. If they meant a sign-off, ask about one record and end the message with its id; otherwise ignore this.`,
    notice: "",
  };
}

/** Menu answers (Claude Code's AskUserQuestion): the question has to name the record. */
export function answersFromMenu(openStore: () => HunchStore, root: string, picks: ReadonlyArray<{ question: string; answer: string }>): HumanReply | null {
  const open = Object.keys(loadSignoff(root).open);
  const replies: HumanReply[] = [];
  for (const pick of picks) {
    const named = idsIn(pick.question).filter((id) => open.includes(id));
    const answer = parseAnswer(pick.answer);
    if (named.length !== 1 || !answer || (answer.id && answer.id !== named[0])) continue;
    replies.push(report(settleSignoff(openStore(), root, named[0]!, answer)));
  }
  return replies.length ? { context: replies.map((r) => r.context).join("\n"), notice: replies.map((r) => r.notice).filter(Boolean).join("\n") } : null;
}
