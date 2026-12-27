/**
 * The writing half of sign-off (src/core/signoff.ts): open a question, then settle it with an
 * answer whose origin the CALLER has established. Callers are the hook (the person's own
 * prompt or menu choice), the MCP form and the terminal command. Nothing here may be called
 * with an answer that came from a tool argument.
 */
import type { HunchStore } from "../store/hunchStore.js";
import type { Constraint, Decision } from "../core/types.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readConfig } from "../core/config.js";
import { captureConflicts, isLive } from "../core/topics.js";
import { evaluatePremises, premiseEscalations, stillRight, type PremiseEnv } from "../core/premises.js";
import { hunchPaths } from "../core/paths.js";
import { appendRuleLog, currentRunContext, replacedRules, retireRecord, supersededNote } from "../core/lifecycle.js";
import {
  answerInPrompt, askCode, askedAtEnd, askLine, endsWithAsk, endsWithPlan, idsIn, isNeeded, loadSignoff, manageReason, outcomeLine, parseAnswer, parsePlanAnswer, PLAN_MAX, planAloud, planBrief, planHash, planLine,
  questionHash, resolveVerdict, revised, saveSignoff, signoffUsed, signoffBrief, signoffQueue, storedTerms, spokenVerdict, stripForUndo, touchesBlocking, twinFollows, UNDO_RE, VERDICTS,
  type Answer, type OpenPlan, type Outcome, type PlanAnswer, type PlanStep, type Revision, type SignoffItem, type SignoffRecord, type SignoffState,
} from "../core/signoff.js";
import { signingAs } from "../core/approvers.js";
import { signerHere } from "./approval.js";
import { refreshExistingGrounding } from "./providers.js";
import { maybeMeantAsAnswer, parseSpoken, SPOKEN_UNDO, type SpokenVerb } from "../core/spokenAnswer.js";
import { flushMemoryHome, heldNotice, inNextCommitMode, type MemoryHome } from "./sync.js";

/** `hash` is the version asked about: hand it back to settleSignoff. */
export interface Asked { item: SignoffItem; brief: string; hash: string }

const premiseEnv = (store: HunchStore): PremiseEnv => ({ now: new Date().toISOString(), exists: (p) => existsSync(join(store.paths.root, p)) });

/** What the answer about this record changes or settles besides the record itself. */
function withBeside(store: HunchStore, item: SignoffItem): SignoffItem {
  if (item.kind === "constraint") {
    const replaces = replacedRules(store, item.record.id);
    return replaces.length ? { ...item, replaces } : item;
  }
  if ((item.reason !== "signed-decision" && item.reason !== "unsigned-decision") || !isLive(item.record) || !item.record.premises?.length) return item;
  const env = premiseEnv(store);
  const why = evaluatePremises(item.record, env).filter((v) => !v.holds).map((v) => `${v.claim}: ${v.reason.replace(/^attestation expired (\S+).*$/, "due for another look since $1")}`);
  return why.length ? { ...item, reason: "stale-decision", stale: { why, ...stillRight(item.record, env) } } : item;
}

/** Why the person here can't sign for these records, or null. What only they have is theirs to sign. */
export function notTheirs(store: HunchStore, ids: readonly string[]): string | null {
  const here = signerHere(store.paths.root);
  return here.may || !ids.some((id) => !isPrivateRecord(store, id)) ? null : here.why;
}
/** The name that goes with what the person here signs, when the project has a list of approvers. */
export const signerName = (root: string): string | null => { const here = signerHere(root); return here.may ? here.email : null; };

/** Everything waiting, private records included: this is only read when a person asks for sign-off,
 *  never put in a chat unasked. What only an approver of the project can sign is `elsewhere`. The items are as stored, because the answer changes those; `title`
 *  says how one stands in this checkout. What was reverted or never merged waits for nobody. */
export function pendingSignoffs(store: HunchStore): { needed: SignoffItem[]; optional: SignoffItem[]; title: (item: SignoffItem) => string; elsewhere?: { items: SignoffItem[]; who: string } } {
  const decisions = store.allRecs("decisions");
  const told = new Map(store.told(decisions).map((d) => [d.id, d]));
  // The decisions whose reason ran out, as `hunch escalations` counts them.
  const asked = new Set(premiseEscalations(store.told(), premiseEnv(store)).flatMap((e) => e.decisionIds));
  const stale = decisions.filter((d) => asked.has(d.id)).flatMap((record): SignoffItem[] => {
    const reason = manageReason({ kind: "decision", record });
    const item = reason && withBeside(store, { kind: "decision", record, reason });
    return item?.stale ? [item] : [];
  });
  const isStale = new Set(stale.map((i) => i.record.id));
  const all = [...stale, ...signoffQueue({ constraints: store.allRecs("constraints"), decisions: decisions.filter((d) => !isLive(d) || !/^(?:superseded|rejected)$/.test(told.get(d.id)!.status)) }).filter((i) => !isStale.has(i.record.id))];
  const here = all.length ? signerHere(store.paths.root) : null;
  const queue = here && !here.may ? all.filter((i) => isPrivateRecord(store, i.record.id)) : all;
  const items = queue === all ? [] : all.filter((i) => isNeeded(i) && !queue.includes(i));
  return {
    ...(here && !here.may && items.length ? { elsewhere: { items, who: here.who } } : {}),
    needed: queue.filter(isNeeded), optional: queue.filter((i) => !isNeeded(i)),
    title: (i) => (i.kind === "constraint" ? i.record.statement : told.get(i.record.id)?.title ?? i.record.title),
  };
}

function find(store: HunchStore, id: string): SignoffRecord | null {
  if (id.startsWith("con_")) {
    const record = store.getRec("constraints", id);
    const twin = record && store.getPrivateRec("constraints", id) ? store.json.get("constraints", id) : undefined;
    return record ? { kind: "constraint", record, ...(twin ? { twin } : {}) } : null;
  }
  if (id.startsWith("dec_")) { const record = store.getRec("decisions", id); return record ? { kind: "decision", record } : null; }
  return null;
}

function itemFor(store: HunchStore, id: string): Outcome<SignoffItem> {
  const rec = find(store, id);
  if (!rec) return { ok: false, reason: `${id} was not found` };
  const reason = manageReason(rec);
  return reason ? { ok: true, value: withBeside(store, { ...rec, reason }) } : { ok: false, reason: `${id} comes from an ADR file: change the file and import it again` };
}

/** Kept on this machine, or in an overlay beside a public store: its text has no place in a commit, PR or public
 *  file. A rule whose public copy has the same terms is public already. */
export function isPrivateRecord(store: HunchStore, id: string): boolean {
  if (store.isPersonalId(id)) return true;
  if (store.unified || !store.getPrivateRec(id.startsWith("con_") ? "constraints" : "decisions", id)) return false;
  const rec = find(store, id);
  return !rec || !twinFollows(rec);
}

export interface MemoryRow { id: string; state: string; text: string }

/** Records about a topic, in force or closed, best match first: what a person can bring up. */
export function findMemory(store: HunchStore, about: string): MemoryRow[] {
  const words = [...new Set(about.toLowerCase().split(/[^\p{L}\p{N}_./-]+/u).filter((w) => w.length > 1))];
  const rows: Array<MemoryRow & { score: number; closed: boolean }> = [];
  const add = (rec: SignoffRecord): void => {
    const reason = manageReason(rec);
    const text = rec.kind === "constraint" ? rec.record.statement : rec.record.title;
    const main = `${rec.record.id} ${text} ${rec.kind === "decision" ? rec.record.topic ?? "" : ""}`.toLowerCase();
    const rest = (rec.kind === "constraint" ? `${rec.record.rationale} ${rec.record.scope.join(" ")}` : `${rec.record.decision} ${rec.record.context} ${rec.record.related_files.join(" ")}`).toLowerCase();
    const score = words.reduce((n, w) => n + (main.includes(w) ? 3 : rest.includes(w) ? 1 : 0), 0);
    if (!score) return;
    const closed = reason === "closed-rule" || reason === "closed-decision";
    rows.push({ id: rec.record.id, state: closed ? "closed" : `${rec.kind === "constraint" ? `${rec.record.severity} rule` : rec.record.status}, ${isHumanConfirmed(rec.record.provenance.source) ? "signed" : "not signed"}${isPrivateRecord(store, rec.record.id) ? ", private" : ""}`, text, score, closed });
  };
  for (const record of store.allRecs("constraints")) add({ kind: "constraint", record });
  for (const record of store.allRecs("decisions")) add({ kind: "decision", record });
  return rows.sort((a, b) => b.score - a.score || Number(a.closed) - Number(b.closed) || a.id.localeCompare(b.id)).map(({ id, state, text }) => ({ id, state, text }));
}

function dependents(store: HunchStore, item: SignoffItem): number {
  const files = (item.kind === "constraint" ? item.record.scope : item.record.related_files).filter((f) => !/[*?[\]{}]/.test(f)).slice(0, 5);
  try { return new Set(files.flatMap((f) => store.blastRadiusFiles(f).map((b) => b.file))).size; } catch { return 0; }
}

/** Open the question about `id`, or about the next record that needs one. A `revision` is
 *  kept beside the question; the stored record doesn't change until a person applies it. */
export function openSignoff(store: HunchStore, root: string, opts: { id?: string; skip?: readonly string[]; optional?: boolean; revision?: Revision } = {}): Outcome<Asked | null> {
  const { needed, optional, title } = pendingSignoffs(store);
  let item: SignoffItem | undefined;
  if (opts.id) {
    const found = itemFor(store, opts.id);
    if (!found.ok) return found;
    item = found.value;
  } else {
    const next = [...needed, ...(opts.optional ? optional : [])].find((i) => !opts.skip?.includes(i.record.id));
    const found = next && itemFor(store, next.record.id); // with its public copy, if it has one
    item = found?.ok ? found.value : next;
  }
  if (!item) return { ok: true, value: null };
  const theirs = notTheirs(store, [item.record.id]);
  if (theirs) return { ok: false, reason: `${theirs}, so ${item.record.id} stays as it is and waits for them` };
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
  return { ok: true, value: { item, hash, brief: signoffBrief(item, revision, { standing: title(item), dependents: dependents(store, item), remaining, stops: readConfig(hunchPaths(root)).firmness === "strict" }) } };
}

const homeOf = (store: HunchStore, rec: SignoffRecord): MemoryHome =>
  store.getPrivateRec(rec.kind === "constraint" ? "constraints" : "decisions", rec.record.id) ? "private" : "public";

/** Put one record where it lives, closing the decision it replaces and reopening one it had
 *  closed. Nothing is indexed or committed until `finish`. */
function put(store: HunchStore, rec: SignoffRecord, also: { closes?: string; reopens?: Decision; twin?: Constraint; beside?: readonly Constraint[] } = {}): MemoryHome[] {
  const home = homeOf(store, rec);
  const others = (also.beside ?? []).map((c) => { store.putWhereItLives("constraints", c); return homeOf(store, { kind: "constraint", record: c }); });
  if (rec.kind === "constraint") {
    store.putWhereItLives("constraints", rec.record);
    if (also.twin) store.json.put("constraints", also.twin);
  } else {
    store.putWhereItLives("decisions", rec.record);
    if (also.closes) { if (home === "private") store.supersedePrivate(also.closes, rec.record); else store.supersede(also.closes, rec.record); }
    if (also.reopens) store.putWhereItLives("decisions", also.reopens);
  }
  return [home, ...others, ...(also.twin && home === "private" ? ["public" as const] : [])];
}

/** Index and commit where the repository's own setting says so, as one commit. Returns why
 *  something is not committed, or "". */
function finish(store: HunchStore, root: string, homes: ReadonlySet<MemoryHome>, message: string): string {
  store.reindexIfMoved();
  const hunchDir = hunchPaths(root).hunch;
  if (homes.has("public") && !store.autoCommit && !inNextCommitMode(hunchDir)) refreshExistingGrounding(root, store);
  let pending = "";
  for (const home of homes) {
    const flushed = flushMemoryHome(store, hunchDir, home, message);
    if (home === "public" && flushed !== "committed" && flushed !== "pushed") pending = flushed === "held" ? heldNotice(hunchDir) : "it is saved in .hunch/ but not committed yet";
  }
  return pending;
}

/** Accepting `d` must leave its topic with one live decision: what it replaces is closed, and
 *  any other live one, or one that replaced it, has to be settled first. `leaving` are ids the
 *  same answer closes. */
function topicClash(store: HunchStore, d: Decision, home: MemoryHome, leaving: ReadonlySet<string>, successor?: string | null): Outcome<string | undefined> {
  const newer = successor && !leaving.has(successor) ? store.getRec("decisions", successor) : undefined;
  if (newer && isLive(newer)) return { ok: false, reason: `${newer.id} replaced ${d.id} and still stands: archive that one first` };
  const closes = d.supersedes && !leaving.has(d.supersedes) && store.decisionInStore(d.supersedes, home === "private") ? d.supersedes : undefined;
  const others = d.topic ? captureConflicts(store.isPersonal("decisions", d.id) ? store.personalRecs("decisions") : store.recsInHome("decisions", home), d.topic, d.id, closes ?? null).filter((o) => !leaving.has(o.id)) : [];
  return others.length ? { ok: false, reason: `${others.map((o) => o.id).join(", ")} already decides "${d.topic}": archive it first, or discard this one` } : { ok: true, value: closes };
}

interface Todo { item: SignoffItem; answer: Answer; revision?: Revision }
/** `beside`: the older rules this answer closes, or takes the "being replaced" mark off. */
interface Ready extends Todo { next: SignoffRecord; closes?: string; twin?: Constraint; beside?: Constraint[] }

/** Work out every record an answer leaves behind, or the first reason it can't. Writes nothing.
 *  `spared`: records the person said to leave alone. */
function prepare(store: HunchStore, todo: readonly Todo[], now: string, spared: readonly string[] = []): Outcome<Ready[]> {
  const theirs = notTheirs(store, todo.flatMap((t) => [t.item.record.id, ...(t.item.replaces ?? []).map((c) => c.id)]));
  if (theirs) return { ok: false, reason: `${theirs}, so nothing was signed and it waits for them` };
  const leaving = new Set(todo.filter((t) => t.answer.verdict !== "apply").map((t) => t.item.record.id));
  const topics = new Map<string, string>();
  const out: Ready[] = [];
  const verdicts = new Map(todo.map((t) => [t.item.record.id, t.answer.verdict]));
  const settled = new Set<string>();
  for (const t of todo) {
    const beside: Constraint[] = [];
    for (const old of t.item.replaces ?? []) {
      const own = verdicts.get(old.id);
      if (t.answer.verdict === "apply" && own === "apply") return { ok: false, reason: `${t.item.record.id} replaces ${old.id}: only one can stand` };
      if (own || spared.includes(old.id) || settled.has(old.id)) continue;
      settled.add(old.id);
      beside.push(t.answer.verdict === "apply" ? retireRecord(old, now, { rationale: supersededNote(old, t.item.record.id, now) }) : { ...old, challenge: null });
    }
    const next = resolveVerdict(t.item, t.answer, t.revision, now);
    if (!next.ok) return next;
    let closes: string | undefined;
    if (next.value.kind === "decision" && t.item.kind === "decision" && isLive(next.value.record) && !isLive(t.item.record)) {
      const clash = topicClash(store, next.value.record, homeOf(store, next.value), leaving, t.item.record.superseded_by);
      if (!clash.ok) return clash;
      closes = clash.value;
      const topic = next.value.record.topic;
      const twin = topic ? topics.get(topic) : undefined;
      if (twin) return { ok: false, reason: `${twin} and ${t.item.record.id} both decide "${topic}": only one can stand` };
      if (topic) topics.set(topic, t.item.record.id);
    }
    // The public copy gets the same answer on its own record, so its other fields stay.
    let twin: Constraint | undefined;
    if (t.item.kind === "constraint" && t.item.twin && twinFollows(t.item)) {
      const same: SignoffRecord = { kind: "constraint", record: t.item.twin };
      const both = resolveVerdict({ ...same, reason: manageReason(same) ?? t.item.reason }, t.answer, t.revision, now);
      if (!both.ok) return both;
      if (both.value.kind === "constraint") twin = both.value.record;
    }
    out.push({ ...t, next: next.value, ...(closes ? { closes } : {}), ...(twin ? { twin } : {}), ...(beside.length ? { beside } : {}) });
  }
  return { ok: true, value: out };
}

export interface Settled { id: string; changed: boolean; line: string; note?: string; detail?: string }

/** Write what `prepare` worked out as one commit, and remember how to take it back. */
function carryOut(store: HunchStore, root: string, state: SignoffState, ready: readonly Ready[], message: string): { lines: string[]; pending: string } {
  const homes = new Set<MemoryHome>();
  const closed = new Map<string, Decision>();
  const name = signerName(root);
  for (const r of ready) {
    const was = r.closes ? store.getRec("decisions", r.closes) : undefined;
    if (was) closed.set(r.item.record.id, was);
    for (const home of signingAs(name, () => put(store, r.next, { closes: r.closes, twin: r.twin, beside: r.beside }))) homes.add(home);
    if (r.item.kind === "constraint" && r.item.record.challenge && r.answer.verdict === "apply") {
      const ctx = currentRunContext();
      try { appendRuleLog(root, { kind: "challenge_clear", at: new Date().toISOString(), rule_id: r.item.record.id, reason: "kept at sign-off", session_id: ctx.session_id, run_id: ctx.run_id }); } catch { /* the log is optional */ }
    }
  }
  const pending = finish(store, root, homes, message);
  const lines: string[] = [];
  state.last = [];
  for (const r of ready) {
    const id = r.item.record.id;
    const stored = find(store, id)!;
    const replaced = closed.get(id);
    delete state.open[id];
    state.last.push({ id, before: r.item.record, after_hash: questionHash(stored), ...(replaced ? { closed: replaced } : {}), ...(r.twin && r.item.twin ? { twin: r.item.twin } : {}),
      ...(r.beside ? { beside: r.beside.map((c) => ({ before: r.item.replaces!.find((o) => o.id === c.id)!, after_hash: questionHash(find(store, c.id)!) })) } : {}) });
    const ended = r.answer.verdict === "apply" && r.beside ? `. It replaces ${r.beside.map((c) => `${c.id} ("${c.statement}")`).join(", ")}` : "";
    const again = r.answer.verdict === "apply" && r.item.stale?.days ? `. Hunch asks again in about ${r.item.stale.days} days` : "";
    lines.push(`${outcomeLine(stored, r.answer.verdict)}${replaced ? `. It replaces ${replaced.id}` : ""}${ended}${again}${r.twin ? ". The public copy too" : r.item.twin ? ". The public copy was not changed, because it says something else" : ""}`);
  }
  saveSignoff(root, state);
  return { lines, pending };
}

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
  const ready = prepare(store, [{ item, answer, revision: question.revision }], new Date().toISOString());
  if (!ready.ok) return ready;
  const done = carryOut(store, root, state, ready.value, `hunch: ${answer.verdict === "apply" ? "confirm" : "remove"} ${id}`);
  return { ok: true, value: { id, changed: true, line: done.lines[0]!, detail: `${answer.verdict === "apply" && question.revision ? storedTerms(find(store, id)!) : ""}${done.pending ? ` Note: ${done.pending}.` : ""}` } };
}

function planTodo(store: HunchStore, steps: readonly PlanStep[]): Outcome<Array<{ item: SignoffItem; step: PlanStep }>> {
  const out: Array<{ item: SignoffItem; step: PlanStep }> = [];
  for (const step of steps) {
    const found = itemFor(store, step.id);
    if (!found.ok) return found;
    if (out.some((o) => o.item.record.id === step.id)) return { ok: false, reason: `${step.id} is in the plan twice` };
    out.push({ item: found.value, step });
  }
  return { ok: true, value: out };
}
const planned = ({ item, step }: { item: SignoffItem; step: PlanStep }): Todo => ({ item, answer: { verdict: step.verdict, ...(step.note ? { note: step.note } : {}) }, revision: step.revision });

/** Lay out several verdicts for one answer. A record's own open redraft is what gets applied.
 *  Anything that couldn't be carried out is refused here, before a person is asked. */
export function openPlan(store: HunchStore, root: string, steps: ReadonlyArray<Omit<PlanStep, "revision">>, by = currentRunContext().session_id ?? String(process.pid)): Outcome<{ brief: string; aloud: string; hash: string }> {
  if (!steps.length) return { ok: false, reason: "a plan needs at least one step" };
  if (steps.length > PLAN_MAX) return { ok: false, reason: `a plan holds at most ${PLAN_MAX} steps, so that it can be read before it is answered` };
  const state = loadSignoff(root);
  const drafted: PlanStep[] = steps.map((s) => {
    const revision = s.verdict === "apply" ? state.open[s.id]?.revision : undefined;
    return { ...s, ...(revision ? { revision } : {}) };
  });
  const todo = planTodo(store, drafted);
  if (!todo.ok) return todo;
  const check = prepare(store, todo.value.map(planned), new Date().toISOString());
  if (!check.ok) return check;
  const hash = planHash(todo.value);
  // A session's new plan takes the place of its last one; another session's keeps waiting.
  for (const [code, p] of Object.entries(state.plans)) if (p.by === by) delete state.plans[code];
  state.plans[askCode(hash)] = { hash, at: new Date().toISOString(), steps: drafted, by };
  saveSignoff(root, state);
  return { ok: true, value: { hash, aloud: planAloud(todo.value), brief: planBrief(todo.value, readConfig(hunchPaths(root)).firmness === "strict") } };
}

export interface PlanSettled { lines: string[]; changed: boolean; note?: string; detail: string }

/** Record a person's answer to the open plan: all of it, all but what they name, or none. */
export function settlePlan(store: HunchStore, root: string, answer: PlanAnswer, askedHash: string): Outcome<PlanSettled> {
  const state = loadSignoff(root);
  const plan = state.plans[askCode(askedHash)];
  if (!plan || plan.hash !== askedHash) return { ok: false, reason: "the plan was rewritten since, so it has to be shown again" };
  delete state.plans[askCode(askedHash)];
  if (answer.verdict !== "apply") {
    saveSignoff(root, state);
    return { ok: true, value: { changed: false, lines: [answer.verdict === "change" ? "the plan was not applied: you want it changed" : "the plan was dropped"], detail: "", ...(answer.note ? { note: answer.note } : {}) } };
  }
  const todo = planTodo(store, plan.steps);
  if (!todo.ok) return todo;
  if (planHash(todo.value) !== plan.hash) { saveSignoff(root, state); return { ok: false, reason: "a record in the plan changed after it was shown, so it has to be shown again" }; }
  const stray = answer.except.filter((id) => !plan.steps.some((s) => s.id === id));
  if (stray.length) return { ok: false, reason: `${stray.join(", ")} is not in the plan` };
  const rest = todo.value.filter((t) => !answer.except.includes(t.item.record.id));
  if (!rest.length) return { ok: false, reason: "that leaves nothing in the plan" };
  const ready = prepare(store, rest.map(planned), new Date().toISOString(), answer.except);
  if (!ready.ok) return ready;
  const done = carryOut(store, root, state, ready.value, `hunch: sign-off of ${rest.length} record(s)\n\n${rest.map((t) => `${t.step.verdict} ${t.item.record.id}`).join("\n")}`);
  return { ok: true, value: { changed: true, lines: done.lines, detail: done.pending ? ` Note: ${done.pending}.` : "" } };
}

/** An answer in everyday words, spoken or typed. It settles reminders and decisions. A rule
 *  that blocks is never settled this way: it is asked again on its own, to be tapped or
 *  answered with the exact word, because loose words are easy to mishear. */
function settleSpoken(store: HunchStore, root: string, plan: OpenPlan, verbs: ReadonlyMap<number, SpokenVerb>, said: string): HumanReply {
  const state = loadSignoff(root);
  const drop = (): void => { delete state.plans[askCode(plan.hash)]; };
  const no = (reason: string): HumanReply => reportPlan({ ok: false, reason });
  const todo = planTodo(store, plan.steps);
  if (!todo.ok) return no(todo.reason);
  if (planHash(todo.value) !== plan.hash) { drop(); saveSignoff(root, state); return no("a record in the plan changed after it was shown, so it has to be shown again"); }
  const now: Todo[] = [];
  const firm: PlanStep[] = [];
  const left: string[] = [];
  for (const [n, { item, step }] of todo.value.entries()) {
    const verb = verbs.get(n + 1);
    const meant = verb ? spokenVerdict(verb, item, step.verdict, step.revision) : { ok: true as const, value: null };
    if (!meant.ok) return no(meant.reason);
    if (!meant.value) { left.push(item.record.id); continue; }
    if (touchesBlocking(item, step.revision)) { firm.push({ id: step.id, verdict: meant.value, ...(step.note && meant.value === step.verdict ? { note: step.note } : {}) }); continue; }
    const note = meant.value === "apply" ? undefined : [step.note, `"${said}"`].filter(Boolean).join(" - ");
    now.push({ item, answer: { verdict: meant.value, said, ...(note ? { note } : {}) }, ...(meant.value === "apply" && step.revision ? { revision: step.revision } : {}) });
  }
  const ready = prepare(store, now, new Date().toISOString(), [...left, ...firm.map((s) => s.id)]);
  if (!ready.ok) return no(ready.reason);
  drop();
  const done = now.length ? carryOut(store, root, state, ready.value, `hunch: sign-off of ${now.length} record(s)\n\n${now.map((t) => `${t.answer.verdict} ${t.item.record.id}`).join("\n")}`) : { lines: [], pending: "" };
  if (!now.length) saveSignoff(root, state);
  const lines = [...done.lines, ...(left.length ? [`left as ${left.length === 1 ? "it was" : "they were"}: ${left.join(", ")}`] : [])];
  const detail = done.pending ? `Note: ${done.pending}.` : "";
  const settled = lines.length ? `Hunch ${now.length ? "recorded" : "changed nothing"}:\n${lines.map((l) => `- ${l}`).join("\n")}${detail ? `\n${detail}` : ""}` : "";
  const undo = now.length ? "\nSay \"undo sign-off\", or \"undo that\" right away, to take it back." : "";
  if (!firm.length) return { context: `Hunch plan: ${settled || "nothing changed"}\nSay so in a line or two and name the records by id, then go back to what the user was doing.`, notice: `${settled}${undo}` };
  const again = openPlan(store, root, firm, plan.by);
  if (!again.ok) return { context: `Hunch plan: ${settled}\nThe blocking part could not be asked: ${again.reason}. Tell the user.`, notice: `${settled}${undo}\nHunch: not asked, ${again.reason}.` };
  return {
    context: `Hunch plan: ${settled || "nothing recorded yet"}\nBlocking rules need one clear confirmation, so they are NOT recorded:\n${again.value.brief}\nRead this back: ${again.value.aloud}\nThen ask with a menu whose question contains "plan (${askCode(again.value.hash)})" and whose options are exactly Apply, Change. Without a menu, end your message with exactly: ${planLine(again.value.hash)}`,
    notice: `${settled}${undo}${settled ? "\n" : ""}Hunch: ${firm.length === 1 ? "a blocking rule still needs" : `${firm.length} blocking rules still need`} one tap, or the word apply.`,
  };
}

/** The same for the one record that was just asked about. */
function settleSpokenOne(store: HunchStore, root: string, id: string, verb: SpokenVerb, said: string): HumanReply {
  const question = loadSignoff(root).open[id]!;
  const found = itemFor(store, id);
  if (!found.ok) return report(found);
  if (touchesBlocking(found.value, question.revision)) {
    return {
      context: `Hunch sign-off: nothing was recorded. ${id} is about blocking, so everyday words aren't enough. Ask with a menu whose question contains "${id} (${askCode(question.hash)})" and whose options are exactly Apply, Discard, Change, Archive. Without a menu, end with its question line again.`,
      notice: `Hunch: ${id} is a blocking rule, so it needs one tap or the exact word: apply, discard, change or archive.`,
    };
  }
  const meant = spokenVerdict(verb, found.value, "apply", question.revision);
  if (!meant.ok) return report(meant);
  if (!meant.value) return { context: `Hunch sign-off: ${id} was left as it was. Nothing was written.`, notice: `Hunch: ${id} was left as it was.` };
  return report(settleSignoff(store, root, id, { verdict: meant.value, said, ...(meant.value === "apply" ? {} : { note: `"${said}"` }) }, question.hash));
}

/** Put back everything the last answer changed, unless something changed since. */
export function undoSignoff(store: HunchStore, root: string): Outcome<Settled> {
  const state = loadSignoff(root);
  const last = state.last;
  if (!last?.length) return { ok: false, reason: "there is no sign-off to undo" };
  const ids = last.map((e) => e.id);
  const theirs = notTheirs(store, ids);
  if (theirs) return { ok: false, reason: theirs };
  const back: Array<{ rec: SignoffRecord; reopens?: Decision; twin?: Constraint; beside?: Constraint[] }> = [];
  for (const entry of last) {
    const current = find(store, entry.id);
    if (!current || questionHash(current) !== entry.after_hash) return { ok: false, reason: `${entry.id} changed since, so ${ids.length > 1 ? "nothing was undone" : "it was left alone"}` };
    const moved = entry.beside?.find((b) => { const now = find(store, b.before.id); return !now || questionHash(now) !== b.after_hash; });
    if (moved) return { ok: false, reason: `${moved.before.id} changed since, so ${ids.length > 1 ? "nothing was undone" : "it was left alone"}` };
    const before = (current.kind === "constraint" ? { kind: "constraint", record: entry.before } : { kind: "decision", record: entry.before }) as SignoffRecord;
    if (before.kind === "decision" && isLive(before.record) && current.kind === "decision" && !isLive(current.record)) {
      const clash = topicClash(store, before.record, homeOf(store, before), new Set(ids));
      if (!clash.ok) return clash;
    }
    back.push({ rec: before, ...(entry.closed ? { reopens: entry.closed } : {}), ...(entry.twin ? { twin: entry.twin } : {}), ...(entry.beside ? { beside: entry.beside.map((b) => b.before) } : {}) });
  }
  const homes = signingAs(signerName(root), () => new Set(back.flatMap((b) => put(store, b.rec, { reopens: b.reopens, twin: b.twin, beside: b.beside }))));
  finish(store, root, homes, ids.length === 1 ? `hunch: restore ${ids[0]}` : `hunch: undo sign-off of ${ids.length} record(s)`);
  delete state.last;
  saveSignoff(root, state);
  return { ok: true, value: { id: ids[0]!, changed: true, line: `${ids.join(", ")} ${ids.length === 1 ? "is back as it was" : "are back as they were"} before you answered` } };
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

const reportPlan = (r: Outcome<PlanSettled>): HumanReply => {
  if (!r.ok) return { context: `Hunch plan: NOT recorded. ${r.reason}. Nothing was changed. Tell the user, and lay out a new plan if they want one.`, notice: `Hunch: not recorded. ${r.reason}.` };
  const { lines, changed, note, detail } = r.value;
  if (!changed) return { context: `Hunch plan: ${lines[0]}.${note ? ` Their words: "${note}". Write a new plan with that and show it.` : " Ask what should be different."} Nothing was written.`, notice: `Hunch: ${lines[0]}. Nothing was written.` };
  return {
    context: `Hunch plan: recorded.\n${lines.map((l) => `- ${l}`).join("\n")}\n${detail.trim()}${detail ? " " : ""}Say so in a line or two, then go back to what the user was doing.`,
    notice: `Hunch recorded:\n${lines.map((l) => `- ${l}`).join("\n")}${detail ? `\n${detail.trim()}` : ""}\nSay "undo sign-off" to take all of it back.`,
  };
};

const VERDICT_FIRST = /^\W*(?:yes[, ]+)?(?:(?:apply|approve|discard|reject|archive|retire|keep|drop)\b|(?:תשאירי?|תמחקי?|תאשרי?)(?![א-ת]))/i;

/** What the assistant hears when its message ended with a question and the reply isn't an answer
 *  Hunch can read, or the question is no longer open. Nothing is ever recorded here. */
function unanswered(root: string, state: SignoffState, said: string, last: string): HumanReply | null {
  const asked = askedAtEnd(last);
  if (!asked) return null;
  const hash = asked.id ? state.open[asked.id]?.hash : state.plans[asked.code]?.hash;
  const answered = !!(parseAnswer(said) ?? parsePlanAnswer(said) ?? (asked.id ? parseSpoken(said, 1, true) : parseSpoken(said, PLAN_MAX)));
  const meant = answered ? "sure" : maybeMeantAsAnswer(said);
  if (!meant) return null;
  if (meant === "maybe") { // a word or two in any language: worth one line, not one each time
    if (state.told?.includes(asked.line)) return null;
    saveSignoff(root, { ...state, told: [...(state.told ?? []), asked.line] });
  }
  const show = asked.id ? `hunch_signoff(action:"show", id:"${asked.id}")` : "a new plan";
  if (!hash || askCode(hash) !== asked.code) {
    return {
      context: `Hunch sign-off: nothing was recorded. The question your last message ended with is no longer open: it was answered, changed, or is older than 12 hours. If the user's reply was an answer to it, tell them so and ask again with ${show}. Never take the reply as a yes yourself.`,
      notice: answered ? "Hunch: nothing was recorded, because that question is no longer open. Your assistant can ask it again." : "",
    };
  }
  return {
    context: `Hunch sign-off: nothing was recorded. Your last message ended with a sign-off question, and the user's reply is not an answer Hunch can read. If it was meant as one, tell them in a line that it didn't count, ask what they mean, and end that message with: ${asked.line}\nNever take the reply as a yes yourself. If they went on with something else, don't mention this.`,
    notice: "",
  };
}

/** The person's chat message, if it answers an open question. It counts only right after the
 *  assistant's message ended with that question, in its latest version: "apply" about
 *  something else, in another session or after an unseen redraft never signs anything. A host
 *  that hands over no transcript can't show that, so there the person names the record.
 *  Null = not an answer. */
export function answerFromPrompt(openStore: () => HunchStore, root: string, prompt: string | undefined, lastAssistantText: () => string, hasTranscript = true): HumanReply | null {
  if (!signoffUsed(root)) return null;
  const state = loadSignoff(root);
  const said = prompt ? stripForUndo(prompt) : "";
  let text: string | undefined;
  const last = (): string => (text ??= lastAssistantText());
  if (UNDO_RE.test(said)) return state.last ? report(undoSignoff(openStore(), root), true) : null;
  // "Undo that" is ordinary talk, unless the last message was about what was just signed.
  if (hasTranscript && state.last?.length && SPOKEN_UNDO.test(said) && idsIn(last()).some((id) => state.last!.some((e) => e.id === id))) return report(undoSignoff(openStore(), root), true);
  if (!said) return null;
  const open = Object.keys(state.open);
  if (Object.keys(state.plans).length) {
    const reply = parsePlanAnswer(said);
    // Without a transcript the person has to name the plan's own code.
    const plan = hasTranscript ? Object.values(state.plans).find((p) => endsWithPlan(last(), p.hash)) : reply?.code ? state.plans[reply.code] : undefined;
    if (plan && reply && (!reply.code || reply.code === askCode(plan.hash))) return reportPlan(settlePlan(openStore(), root, reply, plan.hash));
    const spoken = plan && hasTranscript ? parseSpoken(said, plan.steps.length) : null;
    if (spoken) return settleSpoken(openStore(), root, plan!, spoken, said);
    if (plan && hasTranscript && VERDICT_FIRST.test(said)) return { context: "Hunch plan: nothing was recorded, because the reply says more than apply. Ask what they mean, or write a new plan with their changes.", notice: "Hunch: nothing was recorded. To answer, say apply, \"keep the first, drop the second\", or change: what should be different." };
  }
  const answer = open.length ? answerInPrompt(prompt) : null;
  const nothing = (context: string, notice: string): HumanReply => ({ context: `Hunch sign-off: nothing was recorded. ${context}`, notice: `Hunch: nothing was recorded. ${notice}` });
  if (!hasTranscript) {
    if (answer?.id) return open.includes(answer.id) ? report(settleSignoff(openStore(), root, answer.id, answer)) : null;
    return answer && answer.verdict !== "change" && !answer.note
      ? { context: `Hunch sign-off: the user said "${answer.verdict}" and nothing was recorded, because this client doesn't show Hunch what it answers. If they meant a sign-off, ask them to name the record: "${answer.verdict} ${open[0]}". Otherwise ignore this.`, notice: "" }
      : null;
  }
  const asked = open.find((id) => endsWithAsk(last(), id, state.open[id]!.hash));
  if (asked && answer && (!answer.id || answer.id === asked)) return report(settleSignoff(openStore(), root, asked, answer));
  const spoken = asked && !answer ? parseSpoken(said, 1, true)?.get(1) : undefined;
  if (asked && spoken) return settleSpokenOne(openStore(), root, asked, spoken, said);
  if (asked && !answer && VERDICT_FIRST.test(said)) return nothing(`The user's reply about ${asked} starts with a verdict but says more, so it isn't a clear answer. Ask what they mean.`, `To answer, send just one word: apply, discard, change or archive.`);
  if (answer?.id && open.includes(answer.id)) return nothing(`The user answered about ${answer.id}, but your last message didn't end with its current question. Show it with hunch_signoff(action:"show", id:"${answer.id}") and ask again.`, `${answer.id} has to be shown first.`);
  // Anything else, "apply" about a migration included, is ordinary work.
  const named = idsIn(last()).filter((id) => open.includes(id));
  if (!named.length || !answer || answer.verdict === "change" || answer.note) return unanswered(root, state, said, last());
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
    const plan = Object.values(state.plans).find((p) => pick.question.includes(`plan (${askCode(p.hash)})`));
    if (plan && pick.options.map((o) => o.trim().toLowerCase()).sort().join() === "apply,change") {
      const reply = parsePlanAnswer(pick.answer);
      if (reply) { replies.push(reportPlan(settlePlan(openStore(), root, reply, plan.hash))); continue; }
    }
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
