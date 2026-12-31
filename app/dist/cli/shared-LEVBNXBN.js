import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  ADR_FILE_RE,
  adrDecisionId,
  isAdrCorpusTemplate,
  keptOutOfMemory,
  mapAdrCorpus,
  parseAdrMarkdown
} from "./shared-RQ66X5P3.js";
import {
  computeMadrDrift,
  exportedHlds,
  isRegenerableMadr,
  readMadrManifest
} from "./shared-5UA4XLXF.js";
import {
  rejectedYetTaken
} from "./shared-D6LIY247.js";
import {
  detachedNodeArgs,
  rulesLeftBehind,
  rulesWithoutFiles
} from "./shared-YRMQK4WN.js";
import {
  evaluatePremises
} from "./shared-3JUSFTJH.js";
import {
  SRC_REF,
  STALE_MARKER,
  committedRecords,
  computeWikiDrift,
  importedAdrReview,
  isBareDraft,
  isImportedAdrDecision,
  leftLines,
  namesGone,
  readDocs,
  readSpecs,
  scanDocAnchors,
  withdrawnOnly
} from "./shared-OWIFZUAA.js";
import {
  hookSwitch
} from "./shared-MP4WVL64.js";
import {
  liveSuccessor
} from "./shared-JQ7LE4GJ.js";
import {
  readStoreArtifact,
  storeArtifactPath
} from "./shared-EVSZWU4K.js";
import {
  resolveDefaultBranch,
  trackedRecords,
  withoutItsCode
} from "./shared-CNHXLZWO.js";
import {
  absentInCommit,
  commitsExist,
  commitsOf,
  currentBranch,
  fileAtRef,
  gitCleanPaths,
  isCompleteRepo,
  isGitRepo,
  lastChangeDate,
  lastRemovalOf
} from "./shared-IY3PERCQ.js";
import {
  bareTitle,
  isDisputed
} from "./shared-PK2O4M3T.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  isHumanConfirmed
} from "./shared-5TTIZPL7.js";
import {
  canReplace,
  currentForTopic,
  elsewhere,
  isLive,
  liveForTopic,
  topicCollisions
} from "./shared-QBC67WMA.js";
import {
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/core/events.ts
import { appendFileSync, closeSync, constants, fstatSync, lstatSync, openSync } from "node:fs";
function appendEvent(paths, event) {
  let fd;
  try {
    const file2 = storeArtifactPath(paths.hunch, "events.log");
    fd = openSync(file2, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW);
    const opened = fstatSync(fd);
    const current = lstatSync(storeArtifactPath(paths.hunch, "events.log"));
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== current.dev || opened.ino !== current.ino) return;
    appendFileSync(fd, `${JSON.stringify(event)}
`);
  } catch {
  } finally {
    if (fd !== void 0) {
      try {
        closeSync(fd);
      } catch {
      }
    }
  }
}
function readEvents(paths) {
  let raw;
  try {
    raw = readStoreArtifact(paths.hunch, ["events.log"]) ?? "";
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split("\n")) {
    const s = line.trim();
    if (!s) continue;
    try {
      const e = JSON.parse(s);
      if (e && typeof e.at === "string" && typeof e.kind === "string") out.push(e);
    } catch {
    }
  }
  return out;
}

// src/core/drift.ts
import { existsSync as existsSync2 } from "node:fs";
import { dirname as dirname2, isAbsolute, join as join2, relative, resolve, sep } from "node:path";

// src/integrations/adrFollow.ts
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
var evidence = (d, prefix) => d.provenance.evidence.find((e) => e.startsWith(prefix)) ?? "";
var says = (d) => JSON.stringify([bareTitle(d.title), d.context, d.decision, d.consequences, d.alternatives_rejected]);
function adrChanges(store, root) {
  const out = [], git = isGitRepo(root);
  const onMain = () => {
    const main = git ? resolveDefaultBranch(root) : null;
    return !main || currentBranch(root) === main.name;
  };
  const homes = ["public", "private"].map((home) => ({ home, records: store.recsInHome("decisions", home).filter(isImportedAdrDecision) }));
  const known = new Set(homes.flatMap((h) => h.records.map((d) => d.id)));
  for (const { home, records } of homes) {
    if (!records.length || home === "private" && !onMain()) continue;
    const byRel = new Map(records.map((d) => [d.provenance.evidence[0] ?? "", d]).filter(([rel, d]) => ADR_FILE_RE.test(posix.basename(rel)) && adrDecisionId(rel) === d.id));
    for (const dir of new Set([...byRel.keys()].map((rel) => posix.dirname(rel)))) {
      if (!existsSync(join(root, dir))) continue;
      const files = readdirSync(join(root, dir)).filter((f) => ADR_FILE_RE.test(f) && !isAdrCorpusTemplate(f)).sort().map((f) => posix.join(dir, f));
      const sources = files.map((relPath) => ({ relPath, text: readFileSync(join(root, relPath), "utf8") }));
      const hash = new Map(sources.map((s) => [s.relPath, `sha256:${parseAdrMarkdown(s.text, s.relPath)?.sourceHash ?? ""}`]));
      const moved = files.filter((rel) => byRel.has(rel) && hash.get(rel) !== evidence(byRel.get(rel), "sha256:"));
      const fresh = sources.filter((s) => !known.has(adrDecisionId(s.relPath)) && s.text.trim() && !isRegenerableMadr(s.text) && !keptOutOfMemory(s.text)).map((s) => s.relPath);
      if (!moved.length && !fresh.length) continue;
      const settled = git ? gitCleanPaths(root, [...moved, ...fresh]) : /* @__PURE__ */ new Set([...moved, ...fresh]);
      const added = fresh.filter((rel) => settled.has(rel));
      if (added.length) out.push({ rel: dir, home, next: null, text: `${added.length === 1 ? `${posix.basename(added[0])} is` : `${added.length} documents (${posix.basename(added[0])}, \u2026) are`} not in the memory, while others of this folder are` });
      const mapped = new Map(moved.length ? mapAdrCorpus(sources).decisions.map((d) => [d.id, d]) : []);
      for (const rel of moved) {
        const had = byRel.get(rel), now = mapped.get(had.id);
        if (!now || !settled.has(rel) || home === "private" && git && !isLater(rel, evidence(had, "sha256:"), root)) continue;
        const status = evidence(now, "status: "), sameText = says(now) === says(had), newStatus = status.toLowerCase() !== evidence(had, "status: ").toLowerCase();
        if (newStatus && now.status !== had.status) out.push(change(store, root, git, rel, home, had, now, sameText));
        else if (!sameText || newStatus) out.push({ rel, home, next: null, text: `it changed since it was imported as ${had.id}` });
      }
    }
  }
  return out;
}
function change(store, root, git, rel, home, had, now, sameText) {
  const text = `it says "${evidence(now, "status: ").slice("status: ".length)}" now, and the memory has ${had.id} as ${had.status}`;
  if (isHumanConfirmed(had.provenance.source) || importedAdrReview(had)?.disposition === "approve") return { rel, home, next: null, text: `${text}, signed by a person` };
  const next = now.superseded_by && store.decisionInStore(now.superseded_by, home === "private") ? now.superseded_by : null;
  const closed = now.status === "superseded" || now.status === "rejected";
  const day = (git ? lastChangeDate(rel, root) : "") || (/* @__PURE__ */ new Date()).toISOString();
  const live = now.status === "accepted" && had.topic && liveForTopic(store.recs("decisions").filter((d) => d.id !== had.id), had.topic).length;
  return { rel, home, text, next: {
    ...had,
    status: now.status,
    superseded_by: next,
    ...live ? { topic: null } : {},
    valid_to: !closed ? null : now.superseded_by && now.valid_to ? now.valid_to : day,
    provenance: { ...had.provenance, evidence: had.provenance.evidence.map((e) => e.startsWith("status: ") ? evidence(now, "status: ") : sameText && e.startsWith("sha256:") ? evidence(now, "sha256:") : e) }
  } };
}
function isLater(rel, imported, root) {
  return commitsOf(rel, 50, root).some((sha) => `sha256:${parseAdrMarkdown(fileAtRef(sha, rel, root) ?? "", rel)?.sourceHash ?? ""}` === imported);
}
function followAdrs(store, root) {
  const did = [], homes = /* @__PURE__ */ new Set();
  if (store.workingPrivately) return { did, homes };
  for (const { rel, home, next } of adrChanges(store, root)) {
    if (!next) continue;
    if (home === "private") store.putPrivate("decisions", next);
    else store.json.put("decisions", next);
    homes.add(home);
    did.push(`Took over from ${rel}: ${next.id} is ${next.status} now`);
  }
  return { did, homes };
}

// src/core/drift.ts
var DRIFT_KINDS = ["dead-ref", "rule-covers-nothing", "rule-files-moved", "supersede", "doc-stale", "anchor-stale", "doc-anchor-stale", "doc-anchor-dangling", "doc-names-replaced", "doc-names-withdrawn", "doc-left-behind", "spec-file-moved", "doc-fence-unclosed", "wiki-stale", "finding-stale", "premise-stale", "commit-unresolvable", "madr-stale", "madr-edited", "madr-orphan", "adr-changed", "hld-stale", "rejected-taken"];
var EARLY_MS = 14 * 864e5;
var goneOf = (all) => new Map([...all.filter((d) => d.superseded_by), ...withdrawnOnly(all)].map((d) => [d.id, d]));
function followsGone(doc, gone, byId, all) {
  return (gone.size ? namesGone(doc, gone) : []).flatMap(({ line, id }) => {
    const d = gone.get(id), current = liveSuccessor(d, byId, all)?.decision;
    if (!current && !d.superseded_by) return [{ kind: "doc-names-withdrawn", id: doc.rel, detail: `line ${line}: follows ${id}, which was withdrawn, and nothing replaces it` }];
    return current ? [{ kind: "doc-names-replaced", id: doc.rel, detail: `line ${line}: follows ${id}, which was replaced by ${current.id} \u2014 "${current.title}"` }] : [];
  });
}
function docsLeftBehind(decisions, root, changed) {
  const touched = new Set(changed), byId = new Map(decisions.map((d) => [d.id, d]));
  const gone = new Map([...goneOf(decisions)].filter(([id]) => touched.has(`.hunch/decisions/${id}.json`)));
  return gone.size ? readDocs(root).flatMap((doc) => followsGone(doc, gone, byId, decisions)) : [];
}
function computeDrift(store, root, deps = {}) {
  const { recordsOnly = false } = deps;
  const findings = [];
  const decisions = store.told();
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const liveFiles = new Set(decisions.filter(isLive).flatMap((d) => (d.related_files ?? []).map(toPosixTarget)));
  const liveDirs = [...liveFiles].filter((f) => f.endsWith("/"));
  const governedByLiveDecision = (file2) => {
    const p = toPosixTarget(file2);
    return liveFiles.has(p) || liveDirs.some((dir) => p.startsWith(dir));
  };
  const premiseEnv = { now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync2(join2(root, p)) };
  let commitResolvable = recordsOnly ? () => true : deps.commitResolvable;
  if (!commitResolvable) {
    const inRepo = isGitRepo(root);
    const shas = inRepo ? [...new Set(decisions.map((d) => d.commit).filter((c) => !!c))] : [];
    let resolvable = inRepo ? commitsExist(shas, root) : null;
    if (resolvable && shas.some((sha) => !resolvable.has(sha)) && !isCompleteRepo(root)) resolvable = null;
    commitResolvable = (sha) => !inRepo || resolvable === null || resolvable.has(sha);
  }
  const outside = new Set(recordsOnly ? [] : [...store.recsInHome("decisions", "private"), ...store.recsInHome("findings", "private")].map((r) => r.id));
  const early = /* @__PURE__ */ new Set(), known = /* @__PURE__ */ new Map();
  const isEarly = (id, at, file2) => {
    if (!outside.has(id) || !(Date.now() - Date.parse(at) < EARLY_MS)) return false;
    if (file2 !== null) {
      if (!known.has(file2)) known.set(file2, !isGitRepo(root) || !!lastRemovalOf(file2, root));
      if (known.get(file2)) return false;
    }
    early.add(id);
    return true;
  };
  const exported = readMadrManifest(root)?.dir;
  const renumbered = (file2) => !!exported && file2.startsWith(`${exported}/`) && ADR_FILE_RE.test(file2.slice(exported.length + 1));
  const gone = recordsOnly ? /* @__PURE__ */ new Set() : absentInCommit(decisions.filter((d) => d.commit && !isBareDraft(d)).flatMap((d) => d.related_files.filter((f) => f && !f.includes("*") && !existsSync2(join2(root, f))).map((file2) => ({ commit: d.commit, file: file2 }))), root);
  const adrift = recordsOnly || deps.commitResolvable ? [] : decisions.filter((d) => d.commit && !outside.has(d.id) && !commitResolvable(d.commit));
  const tracked = trackedRecords(root, adrift.map((d) => d.id)), missing = new Set(withoutItsCode(adrift, root).map((d) => d.id));
  const merged = new Set(adrift.filter((d) => d.related_files.length && tracked.has(d.id) && !missing.has(d.id)).map((d) => d.id));
  for (const d of decisions) {
    const inForce = d.status !== "superseded" && !d.superseded_by && !elsewhere(d);
    const lost = !!d.commit && !commitResolvable(d.commit);
    if (inForce && !(lost && isEarly(d.id, d.date, null))) {
      for (const f of isBareDraft(d) ? [] : d.related_files ?? []) {
        if (!f || f.includes("*") || renumbered(f)) continue;
        if (!referenceExists(store, root, "decisions", d.id, f) && !gone.has(`${d.commit}:${f}`) && !isEarly(d.id, d.date, f)) {
          findings.push({ kind: "dead-ref", id: d.id, detail: `references missing file "${f}"`, path: f });
        }
      }
      if (lost && d.status !== "rejected" && !merged.has(d.id)) {
        findings.push({
          kind: "commit-unresolvable",
          id: d.id,
          detail: `commit ${d.commit} no longer resolves in this repository \u2014 provenance may need manual repair`
        });
      }
    }
    if (d.supersedes && canReplace(d, d.supersedes, (id) => byId.get(id))) {
      const target = byId.get(d.supersedes);
      if (!target) {
        findings.push({ kind: "supersede", id: d.id, detail: `supersedes "${d.supersedes}", which does not exist` });
      } else if (isDisputed(target) && isDisputed(d)) {
      } else if (target.status !== "superseded" || target.superseded_by !== d.id) {
        findings.push({
          kind: "supersede",
          id: d.id,
          detail: `supersedes "${d.supersedes}", but it is still in force (status=${target.status}, superseded_by=${target.superseded_by ?? "null"})`
        });
      }
    }
    if (d.topic && (d.status === "superseded" || d.superseded_by)) {
      const current = currentForTopic(decisions, d.topic);
      if (current && current.id !== d.id) {
        for (const f of d.related_files ?? []) {
          if (!f || f.includes("*") || governedByLiveDecision(f)) continue;
          if (!referenceExists(store, root, "decisions", d.id, f)) continue;
          findings.push({
            kind: "anchor-stale",
            id: d.id,
            detail: `"${f}" is anchored to superseded decision ${d.id} (topic "${d.topic}"); the current decision is ${current.id} \u2014 "${current.title}". Reconcile the file with the current decision.`
          });
        }
      }
    }
    if (isLive(d) && d.premises?.length) {
      for (const v of evaluatePremises(d, premiseEnv)) {
        if (!v.holds) {
          findings.push({ kind: "premise-stale", id: d.id, detail: `premise "${v.claim}" no longer holds \u2014 ${v.reason}. Re-attest, supersede, or retire; authority unchanged until a human decides.` });
        }
      }
    }
  }
  const noLonger = goneOf(decisions), docs = recordsOnly ? [] : readDocs(root);
  for (const [file2, all] of recordsOnly ? [] : readSpecs(root, docs).passages) for (const p of all) {
    if (p.was) findings.push({ kind: "spec-file-moved", id: p.rel, detail: `line ${p.line}: ${p.was} is now ${file2}` });
  }
  for (const l of docs.length ? leftLines(root, decisions, docs) : []) findings.push({ kind: "doc-left-behind", id: l.rel, detail: `line ${l.line}: written for ${l.old}, which ${l.now}` });
  for (const doc of docs) {
    const { text } = doc;
    if (!text.startsWith("<!-- hunch:wiki ") && STALE_MARKER.test(text.slice(0, 1500))) {
      const existing = (text.match(SRC_REF) ?? []).find((r) => existsSync2(join2(root, r)));
      if (existing) {
        findings.push({ kind: "doc-stale", id: doc.rel, detail: `marked proposed/not-implemented but references shipped code (${existing})` });
      }
    }
    findings.push(...followsGone(doc, noLonger, byId, decisions));
    const scan = scanDocAnchors(text);
    if (scan.unclosedFence) {
      const { line, hidden } = scan.unclosedFence;
      findings.push({ kind: "doc-fence-unclosed", id: doc.rel, detail: `fence opened at line ${line} never closes; ${hidden} marker(s) below it are hidden` });
    }
    for (const a of scan.anchors) {
      if (!a.pin) continue;
      const pinned = byId.get(a.pin);
      if (!pinned) {
        findings.push({ kind: "doc-anchor-dangling", id: doc.rel, detail: `line ${a.line}: pinned to ${a.pin} (topic "${a.topic}"), which does not exist` });
        continue;
      }
      const current = currentForTopic(decisions, a.topic) ?? liveSuccessor(pinned, byId, decisions)?.decision;
      if ((pinned.status === "superseded" || pinned.superseded_by) && current && current.id !== a.pin) {
        findings.push({
          kind: "doc-anchor-stale",
          id: doc.rel,
          detail: `line ${a.line}: prose pinned to superseded ${a.pin} (topic "${a.topic}"); the current decision is ${current.id} \u2014 "${current.title}". Reconcile the prose with it, then re-pin.`
        });
      } else if (!current && noLonger.has(a.pin) && !pinned.superseded_by) {
        findings.push({ kind: "doc-names-withdrawn", id: doc.rel, detail: `line ${a.line}: pinned to ${a.pin} (topic "${a.topic}"), which was withdrawn, and nothing replaces it` });
      }
    }
  }
  if (!recordsOnly) findings.push(...computeWikiDrift(store, root));
  if (!recordsOnly) findings.push(...computeMadrDrift(committedRecords(store, root)("decisions"), root));
  if (!recordsOnly) findings.push(...adrChanges(store, root).map((c) => ({ kind: "adr-changed", id: c.rel, detail: c.text })));
  if (!recordsOnly && !store.graphMissing()) for (const { file: file2, state } of exportedHlds(store, root)) {
    if (state === "stale") findings.push({ kind: "hld-stale", id: file2, detail: "written before the memory last changed" });
  }
  for (const { taken, of, option } of rejectedYetTaken(decisions.filter((d) => isLive(d) && !isBareDraft(d) && !elsewhere(d)))) {
    findings.push({ kind: "rejected-taken", id: taken.id, detail: `"${taken.title}" takes what ${of.id} "${of.title}" turned down (${option.replace(/\s+/g, " ").slice(0, 80)}), and both are current` });
  }
  const bare = new Set(recordsOnly ? [] : rulesWithoutFiles(store, root));
  for (const id of bare) {
    const c = store.getRec("constraints", id);
    findings.push({ kind: "rule-covers-nothing", id, detail: `"${c.statement.replace(/\s+/g, " ").slice(0, 120)}" covers no file any more (${c.scope.slice(0, 3).join(", ")}${c.scope.length > 3 ? ", \u2026" : ""})` });
  }
  if (!recordsOnly) for (const { sha, id, growth } of rulesLeftBehind(store, root)) {
    if (bare.has(id)) continue;
    const c = store.getRec("constraints", id);
    findings.push({ kind: "rule-files-moved", id, detail: `"${c.statement.replace(/\s+/g, " ").slice(0, 120)}": ${growth.moved} of ${growth.of} files moved out of ${growth.from.slice(0, 2).join(", ")} in ${sha.slice(0, 7)}, to ${growth.places.slice(0, 3).map((p) => p || "the top folder").join(", ")}${growth.places.length > 3 ? ", \u2026" : ""}` });
  }
  for (const f of store.recs("findings")) {
    if (f.triage === "resolved" || f.triage === "stale") continue;
    for (const file2 of f.affected_files) {
      if (!file2 || file2.includes("*")) continue;
      if (!referenceExists(store, root, "findings", f.id, file2) && !isEarly(f.id, f.observed_at, file2)) {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" references missing file "${file2}" \u2014 re-verify${f.method ? ` (${f.method})` : ""} and re-record, or mark it stale`, path: file2 });
      }
    }
    if (f.violates_constraint) {
      const con = store.getRec("constraints", f.violates_constraint);
      if (!con) {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" claims to violate ${f.violates_constraint}, which does not exist \u2014 link the real rule or record it (hunch_record_correction)` });
      } else if (con.status === "retired") {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" violates ${f.violates_constraint}, but that constraint is RETIRED \u2014 resolve the finding or re-link it` });
      }
    }
  }
  return { findings, early: [...early] };
}
function referenceExists(store, root, kind, id, ref) {
  const prefix = "private:";
  if (!ref.startsWith(prefix)) return existsSync2(join2(root, ref));
  const privatePath = ref.slice(prefix.length);
  if (!privatePath || isAbsolute(privatePath) || !store.privateDir || !store.getPrivateRec(kind, id)) return false;
  const privateRoot = dirname2(store.privateDir);
  const candidate = resolve(privateRoot, privatePath);
  const rel = relative(privateRoot, candidate);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  return existsSync2(candidate);
}

// src/core/leftovers.ts
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync as existsSync3, mkdirSync, readFileSync as readFileSync2, rmSync, statSync, writeFileSync } from "node:fs";
import { join as join3 } from "node:path";
var collisionText = (topic, both) => `"${topic}" has ${both.length} current decisions: ${both.map((d) => `"${bareTitle(d.title)}" (${d.id})`).join(" or ")}`;
var FOLLOWS = /* @__PURE__ */ new Set(["anchor-stale", "doc-anchor-stale", "doc-names-replaced", "doc-names-withdrawn", "doc-left-behind"]);
var DAY_MS = 20 * 36e5;
var CLAIM_MS = 10 * 6e4;
var LATELY_MS = 7 * 864e5;
var TELL = 3;
var file = (root) => join3(root, ".hunch-cache", "daily-check.json");
var claim = (root) => join3(root, ".hunch-cache", "daily-check.claim");
function read(root) {
  try {
    const c = JSON.parse(readFileSync2(file(root), "utf8"));
    return {
      at: typeof c.at === "number" ? c.at : 0,
      left: Array.isArray(c.left) ? c.left.filter((l) => typeof l?.key === "string" && typeof l.text === "string") : [],
      told: Array.isArray(c.told) ? c.told.filter((k) => typeof k === "string") : []
    };
  } catch {
    return { at: 0, left: [], told: [] };
  }
}
function write(root, checked) {
  mkdirSync(join3(root, ".hunch-cache"), { recursive: true });
  writeFileAtomic(file(root), JSON.stringify(checked) + "\n");
}
function findLeftovers(store, root, since = 0) {
  const decisions = store.told();
  const recent = new Set(decisions.filter((d) => Date.parse(d.date) >= since).map((d) => d.id));
  const lately = (text) => !since || (text.match(/\bdec_\w+/g) ?? []).some((id) => recent.has(id));
  const out = computeDrift(store, root).findings.filter((f) => FOLLOWS.has(f.kind)).map((f) => `${f.id}: ${f.detail}`).filter(lately);
  const asked = /* @__PURE__ */ new Set();
  for (const [topic, both] of topicCollisions(decisions)) {
    if (!since || both.some((d) => Date.parse(d.date) >= since)) {
      out.push(collisionText(topic, both));
      asked.add(collisionText(topic, both));
    }
  }
  return [...new Set(out)].map((text) => ({ key: createHash("sha256").update(text).digest("hex").slice(0, 12), text, ...asked.has(text) ? { asked: true } : {} }));
}
function runDailyCheck(store, root, now = Date.now()) {
  try {
    const left = findLeftovers(store, root, process.env.CLAUDE_CODE_REMOTE ? now - LATELY_MS : 0);
    write(root, { at: now, left, told: read(root).told.filter((k) => left.some((l) => l.key === k)) });
  } finally {
    rmSync(claim(root), { force: true });
  }
}
function leftoverNote(root, now = Date.now()) {
  if (hookSwitch("daily_check", root).value !== true) return "";
  const checked = read(root);
  if (now - checked.at > DAY_MS || checked.at > now) start(root, now);
  const fresh = checked.left.filter((l) => !checked.told.includes(l.key));
  if (!fresh.length) return "";
  write(root, { ...checked, told: [...checked.told, ...fresh.map((l) => l.key)] });
  return [
    "Hunch's daily check found text or files here that still follow a decision that was replaced or withdrawn:",
    ...fresh.slice(0, TELL).map((l) => `- ${l.text}`),
    ...fresh.length > TELL ? [`- and ${fresh.length - TELL} more (\`hunch sync\`)`] : [],
    "Do the user's request first. At the end tell them this in one sentence and offer to fix it; change nothing for it before they say yes."
  ].join("\n");
}
function start(root, now) {
  const entry = process.argv[1];
  if (!entry || process.env.CI) return;
  try {
    mkdirSync(join3(root, ".hunch-cache"), { recursive: true });
    if (existsSync3(claim(root))) {
      if (now - statSync(claim(root)).mtimeMs < CLAIM_MS) return;
      rmSync(claim(root), { force: true });
    }
    writeFileSync(claim(root), String(process.pid), { flag: "wx" });
    const child = spawn(process.execPath, detachedNodeArgs([...process.execArgv, entry, "daily-check"]), { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", () => rmSync(claim(root), { force: true }));
    child.unref();
  } catch {
  }
}

export {
  appendEvent,
  readEvents,
  followAdrs,
  DRIFT_KINDS,
  docsLeftBehind,
  computeDrift,
  collisionText,
  findLeftovers,
  runDailyCheck,
  leftoverNote
};
