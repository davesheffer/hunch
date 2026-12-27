import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  sameTopic
} from "./shared-QBC67WMA.js";
import {
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/core/dupdetect.ts
var COVER_WINDOW_DAYS = 14;
var STOP = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "not",
  "for",
  "with",
  "into",
  "onto",
  "over",
  "under",
  "this",
  "that",
  "when",
  "then",
  "than",
  "from",
  "are",
  "is",
  "was",
  "were",
  "will",
  "must",
  "never",
  "always",
  "via",
  "instead",
  "rather",
  "only",
  "every",
  "each",
  "its",
  "their",
  "our",
  "your",
  "has",
  "have",
  "had",
  "feat",
  "fix",
  "chore",
  "docs",
  "refactor",
  "test",
  "tests",
  "add",
  "adds",
  "added",
  "new",
  "now"
]);
function dupTerms(text) {
  const out = /* @__PURE__ */ new Set();
  for (const m of text.toLowerCase().matchAll(/[a-z][a-z0-9_-]{3,}/g)) if (!STOP.has(m[0])) out.add(m[0]);
  return out;
}
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
function fileSet(files) {
  return new Set((files ?? []).map(toPosixTarget).filter((f) => f && !f.includes("*")));
}
function commitCoveredBy(codeFiles, subject, existing, nowMs) {
  const commitFiles = fileSet(codeFiles);
  if (!commitFiles.size) return null;
  const subjectTerms2 = dupTerms(subject);
  let best = null;
  for (const d of existing) {
    if (!d.provenance.source.includes("human_confirmed")) continue;
    if (d.status === "superseded" || d.status === "rejected" || d.superseded_by || d.valid_to) continue;
    const at = Date.parse(d.valid_from ?? d.date);
    if (!Number.isFinite(at)) continue;
    const ageDays = (nowMs - at) / 864e5;
    if (ageDays < 0 || ageDays > COVER_WINDOW_DAYS) continue;
    const decFiles = fileSet(d.related_files);
    if (!decFiles.size) continue;
    let overlap = 0;
    for (const f of commitFiles) if (decFiles.has(f)) overlap++;
    const overlapRatio = overlap / commitFiles.size;
    const termSim = jaccard(subjectTerms2, dupTerms(`${d.title} ${d.decision}`));
    const covered = overlapRatio >= 0.6 || overlap >= 2 && overlapRatio >= 0.34 && termSim >= 0.15;
    if (!covered) continue;
    const cov = { id: d.id, title: d.title, hoursAgo: Math.round((nowMs - at) / 36e5), fileOverlapPct: Math.round(overlapRatio * 100) };
    if (!best || cov.fileOverlapPct > best.fileOverlapPct) best = cov;
  }
  return best;
}
function isAcceptedDuplicateAnchor(d) {
  return d.status === "accepted" && d.provenance.source.includes("human_confirmed") && !d.superseded_by && !d.valid_to;
}
function draftDuplicateOf(draft, existing) {
  const draftTerms = dupTerms(`${draft.title} ${draft.decision}`);
  const draftFiles = fileSet(draft.related_files);
  let best = null;
  for (const d of existing) {
    if (d.id === draft.id) continue;
    if (!isAcceptedDuplicateAnchor(d)) continue;
    const termSim = jaccard(draftTerms, dupTerms(`${d.title} ${d.decision}`));
    let fileBoost = 0;
    if (draftFiles.size) {
      const decFiles = fileSet(d.related_files);
      let overlap = 0;
      for (const f of draftFiles) if (decFiles.has(f)) overlap++;
      fileBoost = draftFiles.size ? overlap / draftFiles.size * 0.25 : 0;
    }
    const score = Math.min(1, termSim + fileBoost);
    if (score >= 0.35 && (!best || score > best.score)) best = { of: d, score };
  }
  return best;
}
function subjectTerms(d) {
  const out = /* @__PURE__ */ new Set();
  for (const m of `${d.title} ${d.decision} ${d.alternatives_rejected.join(" ")}`.toLowerCase().matchAll(/[\p{L}\p{N}_]{4,}/gu)) if (!STOP.has(m[0])) out.add(m[0]);
  return out;
}
var MAX_REPLACE_FILES = 12;
var REPLACE_SIMILARITY = 0.16;
function mayReplace(rec, live, max = 2) {
  const files = fileSet(rec.related_files);
  if (rec.status !== "accepted" || rec.superseded_by || rec.valid_to || !files.size || files.size > MAX_REPLACE_FILES) return [];
  const terms = subjectTerms(rec);
  const scored = [];
  for (const d of live) {
    if (d.id === rec.id || d.id === rec.supersedes || d.status !== "accepted" || d.superseded_by || d.valid_to) continue;
    if (rec.topic && d.topic && !sameTopic(rec.topic, d.topic)) continue;
    const theirs = fileSet(d.related_files);
    if (!theirs.size || theirs.size > MAX_REPLACE_FILES || ![...theirs].some((f) => files.has(f))) continue;
    const score = jaccard(terms, subjectTerms(d));
    if (score >= REPLACE_SIMILARITY) scored.push({ d, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id)).slice(0, max).map((s) => s.d);
}
var TAKEN_BACK = /\b(?:no|not|without|instead|drop(?:s|ped)?|remov\w*|replac\w*|stop\w*|avoid\w*|never|rather|away|off|from|leave|kill|retire\w*|over|than)\b|n't\b/i;
var wordsOf = (s) => (s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w) && !/^(?:a|an|use|using|used|keep|kept|to|of|on|in|by|as|at|it|be)$/.test(w));
function takesRejected(rec, live) {
  if (!live.length) return [];
  const files = fileSet(rec.related_files), title = wordsOf(rec.title), named = new Set(title);
  if (rec.status !== "accepted" || rec.superseded_by || rec.valid_to || !files.size || files.size > MAX_REPLACE_FILES || TAKEN_BACK.test(rec.title)) return [];
  const own = rec.alternatives_rejected.map((a) => wordsOf(a).join(" "));
  return live.flatMap((d) => {
    if (d.id === rec.id || d.id === rec.supersedes || d.status !== "accepted" || d.superseded_by || d.valid_to || d.date > rec.date) return [];
    if (rec.topic && d.topic && !sameTopic(rec.topic, d.topic)) return [];
    const theirs = fileSet(d.related_files), old = new Set(wordsOf(d.title));
    if (!theirs.size || theirs.size > MAX_REPLACE_FILES || ![...theirs].some((f) => files.has(f))) return [];
    const option = d.alternatives_rejected.find((a) => {
      const want = wordsOf(a.split(/[:;(,]|\s[-–—]\s|\s(?:because|since|as|for|due)\s/)[0]);
      return want.length > 0 && want.length <= 4 && want.every((w) => named.has(w)) && want.some((w) => !old.has(w)) && !own.includes(want.join(" ")) && [...title].some((w) => old.has(w) && !want.includes(w));
    });
    return option ? [{ of: d, option }] : [];
  });
}
function rejectedYetTaken(decisions) {
  const byFile = /* @__PURE__ */ new Map();
  for (const d of decisions) if (d.alternatives_rejected.length) for (const f of fileSet(d.related_files)) (byFile.get(f) ?? byFile.set(f, []).get(f)).push(d);
  return decisions.flatMap((d) => takesRejected(d, [...new Set([...fileSet(d.related_files)].flatMap((f) => byFile.get(f) ?? []))]).map((h) => ({ taken: d, ...h })));
}

export {
  commitCoveredBy,
  isAcceptedDuplicateAnchor,
  draftDuplicateOf,
  mayReplace,
  takesRejected,
  rejectedYetTaken
};
