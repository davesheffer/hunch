import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  LEDGER_SCHEMA_VERSION,
  LedgerSchema,
  mergeLedgers
} from "./shared-3T4LU3K4.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";

// src/core/driftAdvice.ts
var DRIFT_ADVICE = {
  "dead-ref": "Heal: update the decision's related_files, `hunch repair-ref <id> --from <old> --to <new>`, or replace the decision if it no longer applies.",
  "rule-covers-nothing": "Heal: a person decides. `hunch link <id> --add-file <new place>` if the code moved, `hunch remove <id>` if the rule went with it.",
  "rule-files-moved": "Heal: `hunch sync` follows files that went to one place. Otherwise a person decides: `hunch link <id> --add-file <new place>` if the rule still holds there, `hunch review --confirm <id>` if it stays as it is.",
  supersede: "Heal: `hunch supersede <old> --by <new>` closes the old decision and links the two.",
  "doc-stale": "Heal: update the document's status to match reality.",
  "anchor-stale": "Heal: bring the file in line with the current decision. Only if the decision itself is wrong now, record a new one.",
  "doc-anchor-stale": "Heal: bring the text in line with the current decision, then put its id in the marker. Only if the decision itself is wrong now, record a new one.",
  "doc-anchor-dangling": "Heal: put the id of a decision that exists in the marker, or remove the marker.",
  "doc-names-replaced": "Heal: bring the text in line with the current decision and name that one instead.",
  "doc-names-withdrawn": "Heal: nothing holds in its place. Take the passage out, or say that it was dropped and take the marker away.",
  "doc-left-behind": "Heal: read the line next to the decision. Where it still says the old thing, bring it in line. If it holds as it stands, leave it; this is said for a month at most.",
  "spec-file-moved": "Heal: put the new path in the document.",
  "doc-fence-unclosed": "Heal: close the code fence where the example ends; the markers below it count again.",
  "wiki-stale": "Heal: `hunch wiki --heal` writes only the outdated pages again.",
  "finding-stale": "Heal: look again. Settle it if it is solved, or save it again with the right file.",
  "premise-stale": "Heal: a person decides. Confirm the reason again, replace the decision or retire it; until then it keeps its authority.",
  "commit-unresolvable": "Heal: `hunch repair-provenance` shows a match if there is one. If the commit is gone from this clone, `git fetch origin refs/pull/<number>/head` usually brings it back.",
  "madr-stale": "Heal: `hunch export-adr` writes the decision documents again.",
  "madr-edited": "Heal: put the change into the decision and export again, or delete the hunch:generated marker to keep the file as your own.",
  "madr-orphan": "Heal: delete the file, or run `hunch export-adr`. If the decision became private, delete it: the file is public.",
  "adr-changed": "Heal: `hunch sync` takes over a new status by itself when nobody signed the decision. For the rest a person runs `hunch import-adr <folder>` again. A document that stays out of the memory gets `hunch: no` in its front matter.",
  "hld-stale": "Heal: `hunch sync` writes it again. A locked one a person unlocks first.",
  "rejected-taken": "Heal: ask the user. If the later one replaces the earlier: `hunch supersede <earlier> --by <later>`. If both hold, give each its own topic."
};
var TOPIC_ADVICE = "Heal: a person decides which one stands. `hunch supersede <old> --by <new>`, or give one its own topic: `hunch link <id> --feature <topic>`.";
function driftLines(findings, max = 50) {
  const out = [];
  const shown = findings.slice(0, max);
  for (const kind of new Set(shown.map((f) => f.kind))) {
    for (const f of shown) if (f.kind === kind) out.push(`\xB7 [${kind}] ${f.id} \u2014 ${f.detail}`);
    out.push(`  ${DRIFT_ADVICE[kind]}`);
  }
  if (findings.length > max) out.push(`\xB7 and ${findings.length - max} more`);
  return out;
}
var DRIFT_PLAIN = {
  "dead-ref": "A decision names a file that is gone",
  "rule-covers-nothing": "A rule covers no file any more",
  "rule-files-moved": "Most files of a rule moved out of its reach",
  supersede: "A decision says it replaces another, and the other does not know",
  "doc-stale": "A document's status is out of date",
  "anchor-stale": "A file still follows a replaced decision",
  "doc-anchor-stale": "A document still follows a replaced decision",
  "doc-anchor-dangling": "A document points to a decision that does not exist",
  "doc-names-replaced": "A document still names a replaced decision",
  "doc-names-withdrawn": "A document still follows a withdrawn decision",
  "doc-left-behind": "A document's line was written for a decision that no longer holds",
  "spec-file-moved": "A spec names a file that moved",
  "doc-fence-unclosed": "A document has a code block that never ends",
  "wiki-stale": "A wiki page is out of date",
  "finding-stale": "A finding is about a file or a rule that is gone",
  "premise-stale": "The reason for a decision may no longer hold",
  "commit-unresolvable": "A decision's commit is no longer in this clone",
  "madr-stale": "A decision document is out of date",
  "madr-edited": "A decision document was changed by hand",
  "madr-orphan": "A decision document has no decision any more",
  "adr-changed": "An imported decision document says something else than the memory",
  "hld-stale": "The exported design document is out of date",
  "rejected-taken": "A decision takes what another current one turned down"
};

// src/integrations/leftConflicts.ts
import { readFileSync } from "node:fs";
import { basename, sep } from "node:path";

// src/store/merge.ts
function mergeHunchJson(baseText, oursText, theirsText) {
  const ledger = mergeLedgerText(baseText, oursText, theirsText);
  if (ledger) return ledger;
  const design = mergeDesignText(oursText, theirsText);
  if (design !== null) return { text: design, conflict: false };
  const ours = parseSide(oursText);
  const theirs = parseSide(theirsText);
  const base = parseSide(baseText);
  if (!ours.ok || !theirs.ok) return { text: oursText, conflict: true };
  if (!hasIds(ours.records) || !hasIds(theirs.records)) return { text: oursText, conflict: true };
  const before = base.ok ? base.records : [];
  const known = byId(before), their = byId(theirs.records);
  const drafts = ours.records.filter((r) => /^(?:con|dec)_/.test(String(r.id)) && !known.has(String(r.id)) && !humanConfirmed(r) && their.has(String(r.id)) && !humanConfirmed(their.get(String(r.id))));
  const merged = mergeRecordsById([...before, ...drafts.map((r) => ({ id: r.id }))], ours.records, theirs.records);
  merged.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const asArray = ours.isArray || theirs.isArray;
  if (asArray) return { text: serialize(merged), conflict: false };
  if (merged.length === 0) return { text: "", conflict: false };
  if (merged.length > 1) return { text: oursText, conflict: true };
  return { text: serialize(merged[0]), conflict: false };
}
function conflictSides(text) {
  if (!/^<{7}( |\r?$)/m.test(text)) return null;
  const sides = { base: [], ours: [], theirs: [] };
  let at = null, based = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^<{7}( |$)/.test(line)) at = "ours";
    else if (at && /^\|{7}( |$)/.test(line)) {
      at = "base";
      based = true;
    } else if (at && /^={7}$/.test(line)) at = "theirs";
    else if (at && /^>{7}( |$)/.test(line)) at = null;
    else for (const side of at ? [at] : ["base", "ours", "theirs"]) sides[side].push(line);
  }
  if (at) return null;
  const [base, ours, theirs] = [sides.base, sides.ours, sides.theirs].map((l) => l.join("\n"));
  if (based) return [base, ours, theirs];
  const [o, t] = [parseSide(ours), parseSide(theirs)];
  if (o.isArray || t.isArray || o.records.length !== 1 || t.records.length !== 1) return ["", ours, theirs];
  const [mine, other] = [o.records[0], t.records[0]];
  return [serialize(Object.fromEntries(Object.entries(mine).filter(([k, v]) => canon(v) === canon(other[k] ?? null)))), ours, theirs];
}
function mergeDesignText(oursText, theirsText) {
  const parse = (text) => {
    try {
      const d = JSON.parse(text);
      return d && d.id === void 0 && typeof d.source === "string" && Array.isArray(d.questions) && typeof d.imported_at === "string" ? d : null;
    } catch {
      return null;
    }
  };
  const a = parse(oursText), b = parse(theirsText);
  if (!a || !b || a.source !== b.source) return null;
  const rank = (d) => `${d.status === "approved" ? 1 : 0}${d.imported_at}${canon(d)}`;
  const [top, other] = rank(a) >= rank(b) ? [a, b] : [b, a];
  if (top.status === "approved") return serialize(top);
  const theirs = new Map(other.questions.map((q) => [q.id, q.answer ?? null]));
  const questions = top.questions.map((q) => {
    const x = q.answer ?? null, y = theirs.get(q.id) ?? null;
    if (!x || !y || x.text === y.text) return { ...q, answer: x ?? y };
    if (x.skipped !== y.skipped) return { ...q, answer: x.skipped ? y : x };
    const [late, early] = `${x.at}${x.text}` >= `${y.at}${y.text}` ? [x, y] : [y, x];
    return { ...q, answer: { ...late, text: `${late.text}

Earlier answer: ${early.text}`.slice(0, 4e3) } };
  });
  return serialize({ ...top, questions });
}
function mergeLedgerText(baseText, oursText, theirsText) {
  const parse = (text) => {
    if (!text.trim()) return null;
    try {
      const raw = JSON.parse(text);
      return raw && raw.schema === LEDGER_SCHEMA_VERSION ? LedgerSchema.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const ours = parse(oursText);
  const theirs = parse(theirsText);
  if (!ours && !theirs) return null;
  if (!ours || !theirs) return null;
  try {
    const { ledger, conflicts } = mergeLedgers(parse(baseText), ours, theirs);
    if (conflicts.length) return { text: oursText, conflict: true };
    return { text: JSON.stringify(ledger, null, 2) + "\n", conflict: false };
  } catch {
    return { text: oursText, conflict: true };
  }
}
function mergeRecordsById(base, ours, theirs) {
  const b = byId(base);
  const o = byId(ours);
  const t = byId(theirs);
  const ids = /* @__PURE__ */ new Set([...o.keys(), ...t.keys(), ...b.keys()]);
  const out = [];
  for (const id of ids) {
    const bv = b.get(id);
    const ov = o.get(id);
    const tv = t.get(id);
    if (ov && tv) {
      if (canon(ov) === canon(tv)) out.push(ov);
      else if (bv && canon(ov) === canon(bv)) out.push(tv);
      else if (bv && canon(tv) === canon(bv)) out.push(ov);
      else out.push(pickWinner(ov, tv, bv));
    } else if (ov && !tv) {
      if (bv && canon(ov) === canon(bv)) continue;
      out.push(ov);
    } else if (!ov && tv) {
      if (bv && canon(tv) === canon(bv)) continue;
      out.push(tv);
    }
  }
  return out;
}
function pickWinner(ours, theirs, base) {
  if (isSymbolRecord(ours) && isSymbolRecord(theirs)) return mergeSymbol(ours, theirs, base);
  const winner = pickWhole(ours, theirs);
  const loser = winner === ours ? theirs : ours;
  return keepBothEdits(carryLifecycle(winner, loser, base), winner, loser, base);
}
var WORDED = /^(?:dec|con|bug|fnd|tht)_/;
var WORDS = ["title", "topic", "context", "decision", "statement", "rationale", "severity", "symptom", "root_cause", "fix", "observation", "considering", "leaning"];
var WHOLE = /* @__PURE__ */ new Set(["id", "provenance", "lineage", "status", "superseded_by", "valid_to"]);
function keepBothEdits(merged, winner, loser, base) {
  if (!base || !WORDED.test(String(winner.id))) return merged;
  const signed = humanConfirmed(winner);
  const same = (a, b) => canon(a ?? null) === canon(b ?? null);
  const out = { ...merged };
  const lost = [];
  for (const key of /* @__PURE__ */ new Set([...Object.keys(winner), ...Object.keys(loser)])) {
    const [w, l, b] = [winner[key], loser[key], base[key]];
    if (WHOLE.has(key) || same(l, b) || same(l, w)) continue;
    if (!signed && Array.isArray(w) && Array.isArray(l)) out[key] = mergeLists(w, l, Array.isArray(b) ? b : []);
    else if (!signed && same(w, b)) {
      if (l === void 0) delete out[key];
      else out[key] = l;
    } else if (WORDS.includes(key) && typeof l === "string" && l.trim()) lost.push({ field: key, text: l });
  }
  const edits = (r) => isRec(r.provenance) && Array.isArray(r.provenance.other_edits) ? r.provenance.other_edits : [];
  const kept = mergeLists(mergeLists(edits(winner), edits(loser), edits(base)), lost, []);
  if (isRec(out.provenance) && (kept.length || edits(winner).length)) {
    const { other_edits: _, ...provenance } = out.provenance;
    out.provenance = kept.length ? { ...provenance, other_edits: kept } : provenance;
  }
  return out;
}
function mergeLists(first, second, base) {
  const [f, s, b] = [first, second, base].map((l) => new Set(l.map(canon)));
  const seen = /* @__PURE__ */ new Set();
  return [...first, ...second].filter((x) => {
    const key = canon(x);
    if (seen.has(key) || b.has(key) && !(f.has(key) && s.has(key))) return false;
    seen.add(key);
    return true;
  });
}
function isSymbolRecord(r) {
  return typeof r.signature_hash === "string" && typeof r.file === "string" && Array.isArray(r.calls);
}
function mergeSymbol(ours, theirs, base) {
  const winner = pickWhole(ours, theirs);
  if (!base) return winner;
  const pick = (o, t, b, w) => canon(o ?? null) === canon(b ?? null) ? t : canon(t ?? null) === canon(b ?? null) ? o : w;
  const out = { ...winner };
  for (const key of /* @__PURE__ */ new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const [o, t, b] = [ours[key], theirs[key], base[key]];
    if (key === "metrics" && isRec(o) && isRec(t)) {
      const bm = isRec(b) ? b : {};
      const wm = winner.metrics;
      const metrics = {};
      for (const m of Object.keys(wm)) metrics[m] = pick(o[m], t[m], bm[m], wm[m]);
      out[key] = metrics;
    } else if ((key === "calls" || key === "called_by") && Array.isArray(o) && Array.isArray(t)) {
      const was = new Set(Array.isArray(b) ? b : []);
      const [os, ts] = [new Set(o), new Set(t)];
      out[key] = [.../* @__PURE__ */ new Set([...winner[key], ...o, ...t])].filter((id) => was.has(id) ? os.has(id) && ts.has(id) : true);
    } else {
      const value = pick(o, t, b, winner[key]);
      if (value === void 0) delete out[key];
      else out[key] = value;
    }
  }
  if (isRec(out.metrics)) {
    if (Array.isArray(out.called_by)) out.metrics = { ...out.metrics, fan_in: out.called_by.length };
    if (Array.isArray(out.calls)) out.metrics = { ...out.metrics, fan_out: out.calls.length };
  }
  return out;
}
function pickWhole(ours, theirs) {
  const oc = humanConfirmed(ours);
  const tc = humanConfirmed(theirs);
  if (oc !== tc) return oc ? ours : theirs;
  const od = confidence(ours);
  const td = confidence(theirs);
  if (od !== td) return od > td ? ours : theirs;
  const orr = recency(ours);
  const tr = recency(theirs);
  if (orr !== tr) return orr > tr ? ours : theirs;
  const oe = closureEvidence(ours);
  const te = closureEvidence(theirs);
  if (oe !== te) return oe > te ? ours : theirs;
  return canon(ours) >= canon(theirs) ? ours : theirs;
}
function closureEvidence(r) {
  let n = 0;
  const lineage = r.lineage;
  if (isRec(lineage)) {
    for (const key of ["fixed_commit", "spawned_decision", "spawned_constraint"]) {
      if (typeof lineage[key] === "string" && lineage[key].length > 0) n += 1;
    }
  }
  for (const key of ["superseded_by", "valid_to"]) {
    if (typeof r[key] === "string" && r[key].length > 0) n += 1;
  }
  return n;
}
function carryLifecycle(winner, loser, base) {
  if (!base) return winner;
  const was = canon(lifecycle(base));
  if (canon(lifecycle(winner)) !== was || canon(lifecycle(loser)) === was) return winner;
  const out = { ...winner };
  for (const key of LIFECYCLE_KEYS) {
    if (key in loser) out[key] = loser[key];
    else delete out[key];
  }
  if (isRec(loser.lineage)) {
    const lineage = isRec(winner.lineage) ? { ...winner.lineage } : {};
    for (const key of LIFECYCLE_LINEAGE_KEYS) {
      if (key in loser.lineage) lineage[key] = loser.lineage[key];
      else delete lineage[key];
    }
    out.lineage = lineage;
  }
  return out;
}
var LIFECYCLE_KEYS = ["status", "superseded_by", "valid_to"];
var LIFECYCLE_LINEAGE_KEYS = ["fixed_commit", "spawned_decision", "spawned_constraint"];
function lifecycle(r) {
  const lineage = isRec(r.lineage) ? r.lineage : {};
  const out = {};
  for (const key of LIFECYCLE_KEYS) out[key] = r[key] ?? null;
  for (const key of LIFECYCLE_LINEAGE_KEYS) out[`lineage.${key}`] = lineage[key] ?? null;
  return out;
}
function parseSide(text) {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return { ok: true, isArray: false, records: [] };
  let v;
  try {
    v = JSON.parse(trimmed);
  } catch {
    return { ok: false, isArray: false, records: [] };
  }
  if (Array.isArray(v)) return { ok: true, isArray: true, records: v.filter(isRec) };
  if (isRec(v)) return { ok: true, isArray: false, records: [v] };
  return { ok: false, isArray: false, records: [] };
}
function isRec(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function hasIds(records) {
  return records.every((r) => typeof r.id === "string" && r.id.length > 0);
}
function byId(records) {
  const m = /* @__PURE__ */ new Map();
  for (const r of records) if (typeof r.id === "string") m.set(r.id, r);
  return m;
}
function humanConfirmed(r) {
  return /human_confirmed/.test(provSource(r));
}
function provSource(r) {
  const p = r.provenance;
  return isRec(p) && typeof p.source === "string" ? p.source : "";
}
function confidence(r) {
  const p = r.provenance;
  return isRec(p) && typeof p.confidence === "number" ? p.confidence : 0;
}
function recency(r) {
  const p = r.provenance;
  const cands = [
    isRec(p) ? p.last_verified : void 0,
    r.date,
    r.updated_at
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
function canon(v) {
  return JSON.stringify(sortKeys(v));
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v !== null && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}
function serialize(v) {
  return JSON.stringify(v, null, 2) + "\n";
}

// src/integrations/leftConflicts.ts
function mendLeftConflicts(store) {
  const mended = [], homes = /* @__PURE__ */ new Set();
  if (store.workingPrivately) return { mended, homes };
  for (const { file, loads } of store.damagedFiles()) {
    const sides = conflictSides(readFileSync(file, "utf8"));
    const merged = sides && mergeHunchJson(...sides);
    if (!merged || merged.conflict || !loads(merged.text)) continue;
    writeFileAtomic(file, merged.text);
    mended.push(basename(file, ".json"));
    homes.add(store.privateDir && file.startsWith(store.privateDir + sep) ? "private" : "public");
  }
  return { mended, homes };
}

export {
  TOPIC_ADVICE,
  driftLines,
  DRIFT_PLAIN,
  mergeHunchJson,
  mergeRecordsById,
  mendLeftConflicts
};
