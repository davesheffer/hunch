import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  onlyExclusions,
  retireRecord
} from "./shared-DKJH5257.js";
import {
  isImportedAdrDecision,
  withoutHumanSignature
} from "./shared-V35NNO2Y.js";
import {
  TESTIMONY_CORRECTION_RATIONALE,
  VOUCHED_CORRECTION_RATIONALE
} from "./shared-5NCXN4AJ.js";
import {
  withoutSignoffMark
} from "./shared-OCEYVUZF.js";
import {
  isHumanConfirmed
} from "./shared-5TTIZPL7.js";
import {
  captureConflicts,
  isLive
} from "./shared-QBC67WMA.js";
import {
  isExclusion,
  safeRepoScope,
  safeScopeEntry,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/core/memoryEdit.ts
var PREFIXES = [
  ["dec_", "decision", "decisions"],
  ["con_", "constraint", "constraints"],
  ["bug_", "bug", "bugs"],
  ["fnd_", "finding", "findings"]
];
function kindOfId(id) {
  for (const [prefix, kind, collection] of PREFIXES) if (id.startsWith(prefix) && id.length > prefix.length) return { kind, collection };
  return null;
}
var refuse = (reason) => ({ ok: false, reason });
function stamp(rec, patch, now) {
  return { ...rec, ...patch, provenance: { ...rec.provenance, last_verified: now } };
}
function editRecord(kind, rec, change, now) {
  const given = ["title", "text", "context", "rationale"].filter((k) => change[k] !== void 0);
  const others = rec.provenance.other_edits ?? [];
  if (change.keepCurrent) {
    if (given.length) return refuse("--keep-current keeps the text as it is \u2014 leave out --title, --text, --context and --rationale");
    return { ok: true, record: withoutOtherEdits(rec, () => true), changed: others.length > 0 };
  }
  if (change.english !== void 0) {
    const english = change.english.trim();
    if (kind !== "decision" && kind !== "constraint") return refuse(`--english applies to decisions and constraints only, not a ${kind}`);
    if (given.length) return refuse("--english goes by itself: change the words first, then add the line");
    if (!english || /[\r\n]/.test(english)) return refuse("--english needs one line of text");
    return { ok: true, record: { ...rec, english }, changed: rec.english !== english };
  }
  if (!given.length) return refuse("nothing to edit \u2014 pass at least one of --title, --text, --context, --rationale, --english");
  for (const k of ["title", "text"]) {
    if (change[k] !== void 0 && !change[k].trim()) return refuse(`--${k} can't be empty`);
  }
  if (change.title !== void 0 && kind === "constraint") return refuse("a constraint has no title \u2014 edit its statement with --text");
  if (change.context !== void 0 && kind !== "decision") return refuse(`--context applies to decisions only, not a ${kind}`);
  if (change.rationale !== void 0 && kind !== "constraint") return refuse(`--rationale applies to constraints only, not a ${kind}`);
  if (kind === "decision" && isImportedAdrDecision(rec)) return refuse("this decision was imported from an ADR file \u2014 edit the ADR markdown and re-run hunch import adrs");
  let patch = {};
  if (change.title !== void 0) patch.title = change.title;
  if (change.context !== void 0) patch.context = change.context;
  if (change.rationale !== void 0) patch.rationale = change.rationale;
  if (change.text !== void 0) {
    const field = kind === "decision" ? "decision" : kind === "constraint" ? "statement" : kind === "finding" ? "observation" : "symptom";
    patch[field] = change.text;
  }
  const before = rec;
  patch = Object.fromEntries(Object.entries(patch).filter(([k, v]) => before[k] !== v));
  if (!Object.keys(patch).length) return { ok: true, record: rec, changed: false };
  if (("title" in patch || change.text !== void 0) && before.english) patch.english = void 0;
  const next = withoutOtherEdits(stamp(rec, patch, now), (field) => field in patch);
  return { ok: true, record: kind === "decision" || kind === "constraint" ? unsign(next, "rationale" in patch) : next, changed: true };
}
function withoutOtherEdits(rec, settled) {
  const { other_edits: others = [], ...provenance } = rec.provenance;
  const left = others.filter((o) => !settled(o.field));
  return { ...rec, provenance: left.length ? { ...provenance, other_edits: left } : provenance };
}
var TESTIMONY_CONFIDENCE = 0.75;
function unsign(rec, rationaleEdited) {
  if (!rec.provenance.source.split("+").includes("human_confirmed")) return rec;
  const out = {
    ...rec,
    provenance: {
      ...rec.provenance,
      source: withoutHumanSignature(rec.provenance.source),
      evidence: withoutSignoffMark(rec.provenance.evidence),
      confidence: Math.min(rec.provenance.confidence ?? TESTIMONY_CONFIDENCE, TESTIMONY_CONFIDENCE)
    }
  };
  const con = out;
  if (!rationaleEdited && con.rationale === VOUCHED_CORRECTION_RATIONALE) con.rationale = TESTIMONY_CORRECTION_RATIONALE;
  return out;
}
function fileField(kind) {
  return kind === "decision" ? "related_files" : kind === "constraint" ? "scope" : "affected_files";
}
function applyList(list, add, remove) {
  const out = [...list];
  for (const a of add) if (!out.includes(a)) out.push(a);
  return out.filter((x) => !remove.includes(x));
}
function topicConflict(rec, topic, decisions, isNew = false) {
  const others = captureConflicts(decisions, topic, rec.id, null);
  if (!others.length) return null;
  return `topic "${topic}" already has a live decision: ${others.map((o) => `${o.id} ("${o.title}")`).join(", ")}. To replace it: ${isNew ? `add \`--supersedes ${others[0].id}\`` : `\`hunch supersede ${others[0].id} --by ${rec.id}\`, then run this again`}`;
}
function fileLink(raw, home, leaveOut = false) {
  const value = toPosixTarget(raw.trim());
  if (value.startsWith("private:")) {
    if (home !== "private") return refuse(`"${raw}" is a private reference; only a record in the private overlay can link one`);
    const rest = safeRepoScope(value.slice("private:".length));
    return rest ? { ok: true, link: `private:${rest}` } : refuse(`"${raw}" must be a path relative to the overlay repo (no absolute path, no "..")`);
  }
  const link = isExclusion(value) && !leaveOut ? null : safeScopeEntry(value);
  return link ? { ok: true, link } : refuse(`"${raw}" must be a path relative to the repo root (no absolute path, no "..")`);
}
function linkRecord(kind, rec, change, now) {
  const addFiles = [];
  for (const raw of change.addFiles ?? []) {
    if (!raw.trim()) continue;
    const r = fileLink(raw, change.home, kind === "constraint");
    if (!r.ok) return r;
    addFiles.push(r.link);
  }
  const removeFiles = (change.removeFiles ?? []).map((f) => toPosixTarget(f.trim())).filter(Boolean);
  const addComponents = (change.addComponents ?? []).map((c) => c.trim()).filter(Boolean);
  const removeComponents = (change.removeComponents ?? []).map((c) => c.trim()).filter(Boolean);
  const touchesFeature = change.feature !== void 0 || !!change.clearFeature;
  if (!touchesFeature && !addFiles.length && !removeFiles.length && !addComponents.length && !removeComponents.length) {
    return refuse("nothing to link \u2014 pass --feature, --clear-feature, --add-file, --remove-file, --add-component or --remove-component");
  }
  if (change.feature !== void 0 && change.clearFeature) return refuse("--feature and --clear-feature are mutually exclusive");
  if (change.feature !== void 0 && !change.feature.trim()) return refuse("--feature can't be empty (use --clear-feature to unset it)");
  if (touchesFeature && kind !== "decision") return refuse(`a feature (topic) belongs to decisions only, not a ${kind}`);
  if ((addComponents.length || removeComponents.length) && kind !== "decision") return refuse(`components link to decisions only, not a ${kind}`);
  const patch = {};
  const before = rec;
  if (addFiles.length || removeFiles.length) {
    const field = fileField(kind);
    const next = applyList(before[field] ?? [], addFiles, removeFiles);
    if (kind === "constraint" && !next.length) return refuse("a constraint needs at least one file or glob in its scope \u2014 remove the constraint instead");
    const uncovered = kind === "constraint" && onlyExclusions(next);
    if (uncovered) return refuse(uncovered);
    if (next.join("\n") !== (before[field] ?? []).join("\n")) patch[field] = next;
  }
  if (kind === "decision") {
    const dec = rec;
    for (const c of addComponents) {
      if (!change.knownComponents?.has(c)) return refuse(`component "${c}" not found`);
    }
    if (addComponents.length || removeComponents.length) {
      const next = applyList(dec.related_components, addComponents, removeComponents);
      if (next.join("\n") !== dec.related_components.join("\n")) patch.related_components = next;
    }
    if (touchesFeature) {
      const topic = change.clearFeature ? null : change.feature.trim();
      if (topic !== dec.topic) {
        if (topic !== null && isLive(dec)) {
          const conflict = topicConflict(dec, topic, change.decisions ?? [], change.isNew);
          if (conflict) return refuse(conflict);
        }
        patch.topic = topic;
      }
    }
  }
  if (!Object.keys(patch).length) return { ok: true, record: rec, changed: false };
  return { ok: true, record: stamp(rec, patch, now), changed: true };
}
function removeRecord(kind, rec, now, change = {}) {
  if (kind === "bug") return refuse("a bug is the record of what broke; it can't be removed");
  if (kind !== "decision" && change.supersededBy !== void 0) return refuse("--superseded-by is only for decisions");
  if (kind === "decision") {
    const dec = rec;
    if (dec.status === "rejected" || dec.status === "superseded") return refuse(`decision "${dec.id}" is already ${dec.status}`);
    if (dec.valid_to) return refuse(`decision "${dec.id}" already stopped applying on ${dec.valid_to}`);
    if (change.supersededBy !== void 0) {
      const by = change.supersededBy, next = change.successor;
      if (by === dec.id) return refuse("a decision can't replace itself");
      if (!next) return refuse(`decision "${by}" not found in the same store as "${dec.id}"`);
      if (next.supersedes !== dec.id) return refuse(`decision "${by}" doesn't say it replaces "${dec.id}"`);
      if (!isLive(next)) return refuse(`decision "${by}" is ${next.status}, not live, so it can't replace "${dec.id}"`);
      return { ok: true, changed: true, record: stamp(dec, { status: "superseded", valid_to: now, superseded_by: by }, now) };
    }
    const status = dec.status === "proposed" ? "rejected" : "superseded";
    return { ok: true, changed: true, record: stamp(dec, { status, valid_to: now }, now) };
  }
  if (kind === "constraint") {
    const con = rec;
    if (con.status === "retired") return refuse(`constraint "${con.id}" is already retired${con.valid_to ? ` \u2014 it stopped applying on ${con.valid_to.slice(0, 10)}` : ""}`);
    if (con.valid_to) return refuse(`constraint "${con.id}" already stopped applying on ${con.valid_to}`);
    return { ok: true, changed: true, record: stamp(retireRecord(con, now), {}, now) };
  }
  const fnd = rec;
  if (fnd.triage === "stale" || fnd.triage === "resolved") return refuse(`finding "${fnd.id}" is already ${fnd.triage}`);
  return { ok: true, changed: true, record: stamp(fnd, { triage: "stale" }, now) };
}
var RESTORABLE_FINDING_TRIAGE = ["open", "accepted-risk", "scheduled"];
function restoreRecord(kind, rec, change, now) {
  if (kind === "bug") return refuse("a bug can't be removed, so there is nothing to restore");
  if (kind !== "decision" && change.clearSupersededBy) return refuse("--clear-superseded-by is only for decisions");
  if (kind === "decision") {
    const dec = rec;
    if (dec.status !== "rejected" && dec.status !== "superseded") return refuse(`decision "${dec.id}" is ${dec.status}, not removed`);
    if (dec.superseded_by && !change.clearSupersededBy) return refuse(`decision "${dec.id}" was replaced by ${dec.superseded_by}; restoring it would fork the history. To undo the replacement, pass --clear-superseded-by`);
    const status = change.status ?? (dec.status === "rejected" ? "proposed" : "accepted");
    if (status !== "proposed" && status !== "accepted") return refuse(`--status for a decision must be proposed or accepted, not "${status}"`);
    const next = stamp(dec, { status, valid_to: null, ...change.clearSupersededBy ? { superseded_by: null } : {} }, now);
    if (dec.topic && isLive(next)) {
      const conflict = topicConflict(next, dec.topic, change.decisions ?? []);
      if (conflict) return refuse(conflict);
    }
    return { ok: true, changed: true, record: next };
  }
  if (kind === "constraint") {
    const con = rec;
    if (con.status !== "retired") return refuse(`constraint "${con.id}" is ${con.status}, not removed`);
    if (change.status !== void 0) return refuse("--status doesn't apply to a constraint; it returns to its status before removal");
    const back = con.retired_from ?? (isHumanConfirmed(con.provenance?.source) ? "active" : "draft");
    return { ok: true, changed: true, record: stamp(con, { status: back, valid_to: null, retired_from: void 0 }, now) };
  }
  const fnd = rec;
  if (fnd.triage !== "stale" && fnd.triage !== "resolved") return refuse(`finding "${fnd.id}" is ${fnd.triage}, not removed`);
  const triage = change.status ?? "open";
  if (!RESTORABLE_FINDING_TRIAGE.includes(triage)) {
    return refuse(`--status for a finding must be one of ${RESTORABLE_FINDING_TRIAGE.join(", ")}, not "${triage}"`);
  }
  return { ok: true, changed: true, record: stamp(fnd, { triage }, now) };
}

export {
  kindOfId,
  editRecord,
  unsign,
  fileLink,
  linkRecord,
  removeRecord,
  restoreRecord
};
