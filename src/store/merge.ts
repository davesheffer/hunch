/**
 * Structured three-way merge of `.hunch/` JSON for TEAM workflows.
 *
 * Concurrent branches both writing the Hunch conflict on `git merge`: the
 * single-file symbols/edges index is rewritten wholesale by `hunch index`, and two
 * people can touch the same decision/bug/constraint. A registered git merge driver
 * (`hunch merge-driver`, wired up by `hunch init`) calls mergeHunchJson per
 * conflicted file so records merge BY ID instead of leaving conflict markers.
 *
 * Scope: git only invokes a content merge driver when the SAME path differs on both
 * sides — so this resolves (a) the symbols/edges index ARRAY and (b) edits to the
 * same id in the same per-record file. Per-record ADD/DELETE across branches are
 * distinct files and git handles them at the tree level (the driver isn't called).
 *
 * Resolution for a record changed on BOTH sides: human-confirmed beats auto, then
 * higher provenance.confidence, then the more recently verified, then a deterministic
 * content tiebreak (so both developers' merges converge on the same result). A lifecycle
 * move only the losing side made (a supersession, a fix, a reopen) is carried onto the
 * winner, so the ranking never undoes it. Edits to different fields both stand, and words
 * the winner overrode are kept beside it for a person to settle (keepBothEdits). Records are pure data here — no filesystem
 * access; the CLI reads/writes the files.
 */

import { LEDGER_SCHEMA_VERSION, LedgerSchema, mergeLedgers, type Ledger } from "./changeLedger.js";

type Rec = Record<string, unknown>;

export interface MergeResult {
  text: string;
  /** true → could not structurally merge (corrupt JSON / id-less records); the
   *  caller should fall back to git's normal conflict handling. */
  conflict: boolean;
}

/** Merge three versions of one `.hunch` JSON file (an index array OR a single
 *  record object). Returns the merged text, or conflict=true to fall back. */
export function mergeHunchJson(baseText: string, oursText: string, theirsText: string): MergeResult {
  // A per-scope change ledger is not a record array: two clones that both appended get the
  // union of their events, re-sequenced, and unioned idempotency tables (see mergeLedgers).
  const ledger = mergeLedgerText(baseText, oursText, theirsText);
  if (ledger) return ledger;
  const design = mergeDesignText(oursText, theirsText);
  if (design !== null) return { text: design, conflict: false };
  const ours = parseSide(oursText);
  const theirs = parseSide(theirsText);
  const base = parseSide(baseText);
  // Can't structurally merge non-JSON or id-less records → let git handle it.
  if (!ours.ok || !theirs.ok) return { text: oursText, conflict: true };
  if (!hasIds(ours.records) || !hasIds(theirs.records)) return { text: oursText, conflict: true };

  // The id comes from the words, so two branches can write one draft each: with nothing before
  // them, all that both say is an addition.
  const before = base.ok ? base.records : [];
  const known = byId(before), their = byId(theirs.records);
  const drafts = ours.records.filter((r) => /^(?:con|dec)_/.test(String(r.id)) && !known.has(String(r.id)) && !humanConfirmed(r)
    && their.has(String(r.id)) && !humanConfirmed(their.get(String(r.id))!));
  const merged = mergeRecordsById([...before, ...drafts.map((r) => ({ id: r.id }))], ours.records, theirs.records);
  merged.sort((a, b) => String(a.id).localeCompare(String(b.id)));

  // An index file stays an array; a per-record file stays a single object.
  const asArray = ours.isArray || theirs.isArray;
  if (asArray) return { text: serialize(merged), conflict: false };
  if (merged.length === 0) return { text: "", conflict: false }; // both deleted the record
  // A single-record file that produced >1 record means a side rewrote the `id`
  // (a logical rename). Don't silently drop one — fall back so git surfaces it.
  if (merged.length > 1) return { text: oursText, conflict: true };
  return { text: serialize(merged[0]!), conflict: false };
}

/** The versions a file holds between Git's conflict markers, as `[base, ours, theirs]`, or null when it has none or their end is missing.
 *  Without a base in the file, a field both have different counts as changed by both. */
export function conflictSides(text: string): [string, string, string] | null {
  if (!/^<{7}( |\r?$)/m.test(text)) return null;
  const sides: Record<"base" | "ours" | "theirs", string[]> = { base: [], ours: [], theirs: [] };
  let at: keyof typeof sides | null = null, based = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^<{7}( |$)/.test(line)) at = "ours";
    else if (at && /^\|{7}( |$)/.test(line)) { at = "base"; based = true; }
    else if (at && /^={7}$/.test(line)) at = "theirs";
    else if (at && /^>{7}( |$)/.test(line)) at = null;
    else for (const side of at ? [at] : (["base", "ours", "theirs"] as const)) sides[side].push(line);
  }
  if (at) return null; // the end is missing: what belongs to which side is a guess
  const [base, ours, theirs] = [sides.base, sides.ours, sides.theirs].map((l) => l.join("\n")) as [string, string, string];
  if (based) return [base, ours, theirs];
  const [o, t] = [parseSide(ours), parseSide(theirs)];
  if (o.isArray || t.isArray || o.records.length !== 1 || t.records.length !== 1) return ["", ours, theirs];
  const [mine, other] = [o.records[0]!, t.records[0]!];
  return [serialize(Object.fromEntries(Object.entries(mine).filter(([k, v]) => canon(v) === canon(other[k] ?? null)))), ours, theirs];
}

/** Two people answering one imported design (core/hld.ts): every answer is kept. An approved side
 *  stands whole; one question answered twice keeps the later answer and quotes the earlier one. */
function mergeDesignText(oursText: string, theirsText: string): string | null {
  type Answer = { text: string; skipped: boolean; at: string };
  type Draft = { source: string; status: string; imported_at: string; questions: Array<{ id: string; answer?: Answer | null }> };
  const parse = (text: string): Draft | null => {
    try { const d = JSON.parse(text) as Draft & { id?: unknown }; return d && d.id === undefined && typeof d.source === "string" && Array.isArray(d.questions) && typeof d.imported_at === "string" ? d : null; } catch { return null; }
  };
  const a = parse(oursText), b = parse(theirsText);
  if (!a || !b || a.source !== b.source) return null;
  const rank = (d: Draft): string => `${d.status === "approved" ? 1 : 0}${d.imported_at}${canon(d as unknown as Rec)}`;
  const [top, other] = rank(a) >= rank(b) ? [a, b] : [b, a];
  if (top.status === "approved") return serialize(top as unknown as Rec);
  const theirs = new Map(other.questions.map((q) => [q.id, q.answer ?? null]));
  const questions = top.questions.map((q) => {
    const x = q.answer ?? null, y = theirs.get(q.id) ?? null;
    if (!x || !y || x.text === y.text) return { ...q, answer: x ?? y };
    if (x.skipped !== y.skipped) return { ...q, answer: x.skipped ? y : x };
    const [late, early] = `${x.at}${x.text}` >= `${y.at}${y.text}` ? [x, y] : [y, x];
    return { ...q, answer: { ...late, text: `${late.text}\n\nEarlier answer: ${early.text}`.slice(0, 4000) } };
  });
  return serialize({ ...top, questions } as unknown as Rec);
}

function mergeLedgerText(baseText: string, oursText: string, theirsText: string): MergeResult | null {
  const parse = (text: string): Ledger | null => {
    if (!text.trim()) return null;
    try { const raw = JSON.parse(text) as { schema?: unknown }; return raw && raw.schema === LEDGER_SCHEMA_VERSION ? LedgerSchema.parse(raw) : null; } catch { return null; }
  };
  const ours = parse(oursText);
  const theirs = parse(theirsText);
  if (!ours && !theirs) return null;
  if (!ours || !theirs) return null; // one side is not a ledger (or deleted it): let git surface it
  try {
    const { ledger, conflicts } = mergeLedgers(parse(baseText), ours, theirs);
    if (conflicts.length) return { text: oursText, conflict: true };
    return { text: JSON.stringify(ledger, null, 2) + "\n", conflict: false };
  } catch {
    return { text: oursText, conflict: true };
  }
}

/** Three-way merge of record arrays keyed by `id`. Additions on either side are
 *  kept; a record changed on one side only takes that side; a delete is honored
 *  only if the other side left the record unchanged (a modification beats a delete);
 *  a both-sides change is resolved by `pickWinner`. */
export function mergeRecordsById(base: Rec[], ours: Rec[], theirs: Rec[]): Rec[] {
  const b = byId(base);
  const o = byId(ours);
  const t = byId(theirs);
  const ids = new Set<string>([...o.keys(), ...t.keys(), ...b.keys()]);
  const out: Rec[] = [];
  for (const id of ids) {
    const bv = b.get(id);
    const ov = o.get(id);
    const tv = t.get(id);
    if (ov && tv) {
      if (canon(ov) === canon(tv)) out.push(ov);
      else if (bv && canon(ov) === canon(bv)) out.push(tv); // only theirs changed
      else if (bv && canon(tv) === canon(bv)) out.push(ov); // only ours changed
      else out.push(pickWinner(ov, tv, bv)); // both changed (or both added differently)
    } else if (ov && !tv) {
      // theirs lacks it: a delete (bv present & ours unchanged) loses to a keep/modify
      if (bv && canon(ov) === canon(bv)) continue; // theirs deleted, ours unchanged → drop
      out.push(ov); // ours added, or ours modified vs a theirs-delete → keep ours
    } else if (!ov && tv) {
      if (bv && canon(tv) === canon(bv)) continue; // ours deleted, theirs unchanged → drop
      out.push(tv);
    }
    // neither side has it → both deleted → drop
  }
  return out;
}

/** Both sides changed the same record: pick the one to keep, then make sure the
 *  pick did not undo a lifecycle move only the OTHER side made (see carryLifecycle). */
export function pickWinner(ours: Rec, theirs: Rec, base?: Rec): Rec {
  if (isSymbolRecord(ours) && isSymbolRecord(theirs)) return mergeSymbol(ours, theirs, base);
  const winner = pickWhole(ours, theirs);
  const loser = winner === ours ? theirs : ours;
  return keepBothEdits(carryLifecycle(winner, loser, base), winner, loser, base);
}

/** Records people write in words. The rest (policies, proofs, tasks, receipts) carry hashes over
 *  their own content, so a blend of two of them would be neither. */
const WORDED = /^(?:dec|con|bug|fnd|tht)_/;
/** Fields whose lost wording is kept and asked about. */
const WORDS = ["title", "topic", "context", "decision", "statement", "rationale", "severity", "symptom", "root_cause", "fix", "observation", "considering", "leaning"];
/** Never blended: identity, authority, and what carryLifecycle already moved as one unit. */
const WHOLE = new Set<string>(["id", "provenance", "lineage", "status", "superseded_by", "valid_to"]);

/** Two edits to different fields both stand, and lists keep each side's changes. The same field
 *  written two ways keeps the winner's words and puts the other's in `provenance.other_edits`, which
 *  asks a person (core/escalations.ts). A signed record is never blended: the signature vouches for
 *  exactly its own words, so the other side's text is only kept beside it. */
function keepBothEdits(merged: Rec, winner: Rec, loser: Rec, base: Rec | undefined): Rec {
  if (!base || !WORDED.test(String(winner.id))) return merged;
  const signed = humanConfirmed(winner);
  const same = (a: unknown, b: unknown): boolean => canon(a ?? null) === canon(b ?? null);
  const out: Rec = { ...merged };
  const lost: Array<{ field: string; text: string }> = [];
  for (const key of new Set([...Object.keys(winner), ...Object.keys(loser)])) {
    const [w, l, b] = [winner[key], loser[key], base[key]];
    if (WHOLE.has(key) || same(l, b) || same(l, w)) continue;
    if (!signed && Array.isArray(w) && Array.isArray(l)) out[key] = mergeLists(w, l, Array.isArray(b) ? b : []);
    else if (!signed && same(w, b)) { if (l === undefined) delete out[key]; else out[key] = l; }
    else if (WORDS.includes(key) && typeof l === "string" && l.trim()) lost.push({ field: key, text: l });
  }
  const edits = (r: Rec): unknown[] => (isRec(r.provenance) && Array.isArray(r.provenance.other_edits) ? r.provenance.other_edits : []);
  const kept = mergeLists(mergeLists(edits(winner), edits(loser), edits(base)), lost, []);
  if (isRec(out.provenance) && (kept.length || edits(winner).length)) {
    const { other_edits: _, ...provenance } = out.provenance;
    out.provenance = kept.length ? { ...provenance, other_edits: kept } : provenance;
  }
  return out;
}

/** Three-way list merge: an entry of the base stays only while both sides keep it; additions stay. */
function mergeLists(first: unknown[], second: unknown[], base: unknown[]): unknown[] {
  const [f, s, b] = [first, second, base].map((l) => new Set(l.map(canon)));
  const seen = new Set<string>();
  return [...first, ...second].filter((x) => {
    const key = canon(x);
    if (seen.has(key) || (b!.has(key) && !(f!.has(key) && s!.has(key)))) return false;
    seen.add(key);
    return true;
  });
}

function isSymbolRecord(r: Rec): boolean {
  return typeof r.signature_hash === "string" && typeof r.file === "string" && Array.isArray(r.calls);
}

/** A symbol carries two independent facts: what the code IS (hash, calls, callers, size) and
 *  how often its file moved (churn, last commit). Any commit to a file moves the second, so
 *  picking one whole record dropped the other side's new calls whenever both branches touched
 *  the file (#740). Each field is merged three-way; a field both sides changed goes to the
 *  whole-record winner, except the call lists, where every addition and removal is kept. */
function mergeSymbol(ours: Rec, theirs: Rec, base: Rec | undefined): Rec {
  const winner = pickWhole(ours, theirs);
  if (!base) return winner;
  const pick = (o: unknown, t: unknown, b: unknown, w: unknown): unknown =>
    canon(o ?? null) === canon(b ?? null) ? t : canon(t ?? null) === canon(b ?? null) ? o : w;
  const out: Rec = { ...winner };
  for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const [o, t, b] = [ours[key], theirs[key], base[key]];
    if (key === "metrics" && isRec(o) && isRec(t)) {
      const bm = isRec(b) ? b : {};
      const wm = winner.metrics as Rec;
      const metrics: Rec = {};
      for (const m of Object.keys(wm)) metrics[m] = pick(o[m], t[m], bm[m], wm[m]);
      out[key] = metrics;
    } else if ((key === "calls" || key === "called_by") && Array.isArray(o) && Array.isArray(t)) {
      const was = new Set(Array.isArray(b) ? b : []);
      const [os, ts] = [new Set(o), new Set(t)];
      // In the base: kept only while both sides keep it. Not in the base: an addition.
      out[key] = [...new Set([...(winner[key] as unknown[]), ...o, ...t])].filter((id) => (was.has(id) ? os.has(id) && ts.has(id) : true));
    } else {
      const value = pick(o, t, b, winner[key]);
      if (value === undefined) delete out[key]; else out[key] = value;
    }
  }
  // The indexer counts exactly these lists (indexer.ts, fan-in/fan-out).
  if (isRec(out.metrics)) {
    if (Array.isArray(out.called_by)) out.metrics = { ...out.metrics, fan_in: out.called_by.length };
    if (Array.isArray(out.calls)) out.metrics = { ...(out.metrics as Rec), fan_out: out.calls.length };
  }
  return out;
}

/** Whole-record ranking: provenance first, lifecycle evidence, then a content tiebreak. */
function pickWhole(ours: Rec, theirs: Rec): Rec {
  const oc = humanConfirmed(ours);
  const tc = humanConfirmed(theirs);
  if (oc !== tc) return oc ? ours : theirs; // human-confirmed beats auto

  const od = confidence(ours);
  const td = confidence(theirs);
  if (od !== td) return od > td ? ours : theirs;

  const orr = recency(ours);
  const tr = recency(theirs);
  if (orr !== tr) return orr > tr ? ours : theirs;

  // A merge must never silently UNDO recorded progress. Closing a bug does not touch
  // `provenance` or `date` — captureTestRun writes
  // `{ ...bug, status: "fixed", lineage: { ...lineage, fixed_commit: sha } }` — so
  // recency() TIES against the still-open side and control always reached the
  // lexicographic tiebreak below. That tiebreak then picked the LESS-resolved record,
  // twice over: `"fixed_commit":null` sorts above `"fixed_commit":"<sha>"` (n > "), and
  // `"status":"open"` sorts above `"status":"fixed"` (o > f). So a clean merge reverted
  // the closure every time, in the subsystem whose entire job is not losing state.
  //
  // Prefer the side carrying more one-way lifecycle evidence. Deterministic and
  // side-independent (a pure function of each record), so A-merges-B and B-merges-A
  // still agree.
  const oe = closureEvidence(ours);
  const te = closureEvidence(theirs);
  if (oe !== te) return oe > te ? ours : theirs;

  // Deterministic, side-independent tiebreak so A-merges-B and B-merges-A agree.
  return canon(ours) >= canon(theirs) ? ours : theirs;
}

/** Count the one-way lifecycle facts a record carries: a fix commit, a spawned
 *  decision/constraint, a supersession, an end of validity. Each is something that
 *  HAPPENED and was recorded — never something a merge should quietly discard.
 *
 *  Deliberately counts EVIDENCE fields rather than reading `status`: a status string can
 *  be moved in either direction (a reopened bug goes fixed -> open), but a recorded
 *  `fixed_commit` is a fact about history. Ranking on evidence means a genuine reopen —
 *  which clears the commit — is still allowed to win, while a merge can no longer drop a
 *  closure that nobody reopened. */
function closureEvidence(r: Rec): number {
  let n = 0;
  const lineage = r.lineage;
  if (isRec(lineage)) {
    for (const key of ["fixed_commit", "spawned_decision", "spawned_constraint"]) {
      if (typeof lineage[key] === "string" && (lineage[key] as string).length > 0) n += 1;
    }
  }
  for (const key of ["superseded_by", "valid_to"]) {
    if (typeof r[key] === "string" && (r[key] as string).length > 0) n += 1;
  }
  return n;
}

/** The provenance ranking picks a whole record, and a lifecycle move never touches
 *  provenance: `hunch supersede` writes only status/superseded_by/valid_to, while
 *  `hunch review --accept` on the other branch raises provenance. The reviewed copy then
 *  won outright and the superseded decision came back live beside its successor, with no
 *  conflict reported (#290). Ranking closure evidence first would only move the loss: the
 *  review would be dropped, and a genuine reopen would lose to any provenance-only edit.
 *
 *  So the lifecycle is merged three-way on its own. When the winner left it as the base
 *  had it and the loser moved it, the move is carried onto the winner — a closure or a
 *  reopen alike. It moves as ONE unit (status with its evidence), never blended: if both
 *  sides moved it differently, the winner's stands. With no base (an add on both sides,
 *  the overlay migrate) nothing says which side moved — a live copy may be a reopen or
 *  simply older — so the whole-record ranking stands, as it did before. A pure function of (winner, loser, base), and the winner
 *  is side-independent, so A-merges-B and B-merges-A still agree. */
function carryLifecycle(winner: Rec, loser: Rec, base: Rec | undefined): Rec {
  if (!base) return winner;
  const was = canon(lifecycle(base));
  if (canon(lifecycle(winner)) !== was || canon(lifecycle(loser)) === was) return winner;
  const out: Rec = { ...winner };
  for (const key of LIFECYCLE_KEYS) {
    if (key in loser) out[key] = loser[key];
    else delete out[key];
  }
  if (isRec(loser.lineage)) {
    const lineage: Rec = isRec(winner.lineage) ? { ...winner.lineage } : {};
    for (const key of LIFECYCLE_LINEAGE_KEYS) {
      if (key in loser.lineage) lineage[key] = loser.lineage[key];
      else delete lineage[key];
    }
    out.lineage = lineage;
  }
  return out;
}

const LIFECYCLE_KEYS = ["status", "superseded_by", "valid_to"] as const;
const LIFECYCLE_LINEAGE_KEYS = ["fixed_commit", "spawned_decision", "spawned_constraint"] as const;

/** The lifecycle unit of a record, absent and null alike normalised to null so a side
 *  that merely materialised a default does not read as having moved it. */
function lifecycle(r: Rec): Rec {
  const lineage = isRec(r.lineage) ? r.lineage : {};
  const out: Rec = {};
  for (const key of LIFECYCLE_KEYS) out[key] = r[key] ?? null;
  for (const key of LIFECYCLE_LINEAGE_KEYS) out[`lineage.${key}`] = lineage[key] ?? null;
  return out;
}

// ---- helpers --------------------------------------------------------------

interface Side {
  ok: boolean;
  isArray: boolean;
  records: Rec[];
}

function parseSide(text: string): Side {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return { ok: true, isArray: false, records: [] }; // empty (e.g. deleted) side
  let v: unknown;
  try {
    v = JSON.parse(trimmed);
  } catch {
    return { ok: false, isArray: false, records: [] };
  }
  if (Array.isArray(v)) return { ok: true, isArray: true, records: v.filter(isRec) };
  if (isRec(v)) return { ok: true, isArray: false, records: [v] };
  return { ok: false, isArray: false, records: [] };
}

function isRec(v: unknown): v is Rec {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function hasIds(records: Rec[]): boolean {
  return records.every((r) => typeof r.id === "string" && r.id.length > 0);
}

function byId(records: Rec[]): Map<string, Rec> {
  const m = new Map<string, Rec>();
  for (const r of records) if (typeof r.id === "string") m.set(r.id, r);
  return m;
}

function humanConfirmed(r: Rec): boolean {
  return /human_confirmed/.test(provSource(r));
}

function provSource(r: Rec): string {
  const p = r.provenance;
  return isRec(p) && typeof p.source === "string" ? p.source : "";
}

function confidence(r: Rec): number {
  const p = r.provenance;
  return isRec(p) && typeof p.confidence === "number" ? p.confidence : 0;
}

/** Most recent timestamp on the record (verified / decided / updated), epoch ms. */
function recency(r: Rec): number {
  const p = r.provenance;
  const cands = [
    isRec(p) ? p.last_verified : undefined,
    r.date,
    r.updated_at,
  ];
  let best = 0;
  for (const c of cands) {
    if (typeof c === "string") {
      const t = Date.parse(c);
      if (!Number.isNaN(t) && t > best) best = t;
    }
  }
  return best;
}

/** Stable JSON with recursively SORTED keys, so equality/compare ignore key order. */
export function canon(v: unknown): string {
  return JSON.stringify(sortKeys(v));
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v !== null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Rec).sort()) out[k] = sortKeys((v as Rec)[k]);
    return out;
  }
  return v;
}

/** Match the store's on-disk format (2-space indent + trailing newline). */
function serialize(v: unknown): string {
  return JSON.stringify(v, null, 2) + "\n";
}
