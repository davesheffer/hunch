/**
 * Memory drift checks (roadmap #7, dec_2a53072620). Deterministic, model-free
 * comparisons of the curated graph against the actual code/docs — a smoke detector
 * for stale memory, NOT a robot that rewrites it. Advisory only: `hunch doctor`
 * prints findings; nothing blocks and nothing is auto-fixed. Each check maps to drift
 * observed in practice:
 *   - dead-ref:   an in-force decision points at a file that no longer exists.
 *   - rule-covers-nothing: a rule whose files are all gone, so it can't fire any more.
 *   - rule-files-moved: most files of a rule's folder went elsewhere, and the rule didn't.
 *   - supersede:  A claims to supersede B, but B was never properly closed.
 *   - doc-stale:  a doc marked "proposed / not yet implemented" references shipped code.
 *   - wiki-stale: a generated wiki page's graph inputs changed since generation
 *                 (hash-compared via .hunch/wiki-manifest.json; only when a wiki
 *                 was adopted — see src/wiki/wiki.ts). Advisory, healed by
 *                 `hunch wiki --heal`, never a gate.
 *   - madr-*:     the exported MADR corpus drifted from the graph — stale (the
 *                 decision moved), edited (a human changed a generated file the
 *                 next export would overwrite), or orphan (the decision left the
 *                 public graph). Only when a corpus was exported; healed by
 *                 `hunch export-adr`. See src/integrations/madrManifest.ts.
 */
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { liveSuccessor, type HunchStore } from "../store/hunchStore.js";
import { committedRecords } from "../store/committedRecords.js";
import { isBareDraft } from "./statedReason.js";
import { toPosixTarget } from "./paths.js";
import { rejectedYetTaken } from "./dupdetect.js";
import { canReplace, currentForTopic, elsewhere, isLive } from "./topics.js";
import { isDisputed } from "./standing.js";
import { evaluatePremises, type PremiseEnv } from "./premises.js";
import { namesGone, withdrawnOnly, type Doc } from "./livingDocs.js";
import type { Decision } from "./types.js";
import { scanDocAnchors } from "./docanchors.js";
import { STALE_MARKER, SRC_REF } from "./docscan.js";
import { computeWikiDrift } from "../wiki/wiki.js";
import { leftLines, readDocs, readSpecs } from "../integrations/docEcho.js";
import { ADR_FILE_RE } from "../extractors/adrImport.js";
import { adrChanges } from "../integrations/adrFollow.js";
import { exportedHlds } from "../integrations/generatedExports.js";
import { computeMadrDrift, readMadrManifest } from "../integrations/madrManifest.js";
import { trackedRecords, withoutItsCode } from "../extractors/landing.js";
import { rulesLeftBehind, rulesWithoutFiles } from "../extractors/moves.js";
import { absentInCommit, commitsExist, isCompleteRepo, isGitRepo, lastRemovalOf } from "../extractors/git.js";

export const DRIFT_KINDS = ["dead-ref", "rule-covers-nothing", "rule-files-moved", "supersede", "doc-stale", "anchor-stale", "doc-anchor-stale", "doc-anchor-dangling", "doc-names-replaced", "doc-names-withdrawn", "doc-left-behind", "spec-file-moved", "doc-fence-unclosed", "wiki-stale", "finding-stale", "premise-stale", "commit-unresolvable", "madr-stale", "madr-edited", "madr-orphan", "adr-changed", "hld-stale", "rejected-taken"] as const;
export type DriftKind = typeof DRIFT_KINDS[number];

export interface DriftFinding {
  kind: DriftKind;
  id: string; // the record id or doc path the finding concerns
  detail: string;
  path?: string; // the missing file, on dead-ref and a missing-file finding-stale
}

export interface DriftReport {
  findings: DriftFinding[];
  /** Records saved elsewhere about a commit or file that has not reached this clone: early, not wrong. */
  early: string[];
}

/** How long a record may be ahead of the code it is about before that needs somebody. */
const EARLY_MS = 14 * 86_400_000;

/** The decisions that no longer hold: replaced, or withdrawn with nothing in their place. */
const goneOf = (all: readonly Decision[]): Map<string, Decision> => new Map([...all.filter((d) => d.superseded_by), ...withdrawnOnly(all)].map((d) => [d.id, d] as const));

function followsGone(doc: Doc, gone: ReadonlyMap<string, Decision>, byId: ReadonlyMap<string, Decision>, all: readonly Decision[]): DriftFinding[] {
  return (gone.size ? namesGone(doc, gone) : []).flatMap<DriftFinding>(({ line, id }) => {
    const d = gone.get(id)!, current = liveSuccessor(d, byId, all)?.decision;
    if (!current && !d.superseded_by) return [{ kind: "doc-names-withdrawn" as const, id: doc.rel, detail: `line ${line}: follows ${id}, which was withdrawn, and nothing replaces it` }];
    return current ? [{ kind: "doc-names-replaced" as const, id: doc.rel, detail: `line ${line}: follows ${id}, which was replaced by ${current.id} — "${current.title}"` }] : [];
  });
}

/** Documents that still follow a decision this change replaced or withdrew: `changed` holds its record. What a
 *  document said wrong before the change is `hunch drift`'s to tell, not every pull request's. */
export function docsLeftBehind(decisions: readonly Decision[], root: string, changed: readonly string[]): DriftFinding[] {
  const touched = new Set(changed), byId = new Map(decisions.map((d) => [d.id, d] as const));
  const gone = new Map([...goneOf(decisions)].filter(([id]) => touched.has(`.hunch/decisions/${id}.json`)));
  return gone.size ? readDocs(root).flatMap((doc) => followsGone(doc, gone, byId, decisions)) : [];
}

/** recordsOnly: judge the records alone, for a caller on a page-open budget. Skips the
 *  markdown, wiki and MADR passes and the git commit check. */
export function computeDrift(store: HunchStore, root: string, deps: { commitResolvable?: (sha: string) => boolean; recordsOnly?: boolean } = {}): DriftReport {
  const { recordsOnly = false } = deps;
  const findings: DriftFinding[] = [];
  const decisions = store.told();
  const byId = new Map(decisions.map((d) => [d.id, d] as const));
  // Files any LIVE decision (any topic) still claims. A file governed by a live decision
  // is NOT orphaned to a stale one — only a file listed solely by superseded decisions is
  // anchor-stale. Keeps the doc≠graph gate's false-positive rate ~zero: a routine
  // narrowing supersession (successor lists fewer files) never flags files still governed.
  const liveFiles = new Set(decisions.filter(isLive).flatMap((d) => (d.related_files ?? []).map(toPosixTarget)));
  // A related_files entry may name a DIRECTORY ("vscode-extension/"), which governs every
  // file beneath it. Exact Set.has cannot see that, so a live directory-scoped decision
  // failed to suppress anchor-stale for files it plainly covers — a false positive that
  // only appeared on a public-only store, because an overlay decision happened to claim
  // the same file by exact path and masked it locally.
  const liveDirs = [...liveFiles].filter((f) => f.endsWith("/"));
  const governedByLiveDecision = (file: string): boolean => {
    const p = toPosixTarget(file);
    return liveFiles.has(p) || liveDirs.some((dir) => p.startsWith(dir));
  };
  const premiseEnv: PremiseEnv = { now: new Date().toISOString(), exists: (p) => existsSync(join(root, p)) };
  // Commit-provenance resolver. Injectable so tests/callers avoid spawning git. The
  // default runs ONE batched existence check over every decision's commit (not a
  // process per decision), and outside a git repo the check is meaningless, so it
  // never flags anything there.
  let commitResolvable = recordsOnly ? () => true : deps.commitResolvable;
  if (!commitResolvable) {
    const inRepo = isGitRepo(root);
    const shas = inRepo ? [...new Set(decisions.map((d) => d.commit).filter((c): c is string => !!c))] : [];
    let resolvable = inRepo ? commitsExist(shas, root) : null;
    // A shallow clone lacks healthy commits too, so there a missing one proves nothing.
    if (resolvable && shas.some((sha) => !resolvable!.has(sha)) && !isCompleteRepo(root)) resolvable = null;
    commitResolvable = (sha) => !inRepo || resolvable === null || resolvable.has(sha);
  }

  // Memory kept outside the repository arrives when it is saved, the code only when it is pushed.
  const outside = new Set(recordsOnly ? [] : [...store.recsInHome("decisions", "private"), ...store.recsInHome("findings", "private")].map((r) => r.id));
  const early = new Set<string>(), known = new Map<string, boolean>();
  const isEarly = (id: string, at: string, file: string | null): boolean => {
    if (!outside.has(id) || !(Date.now() - Date.parse(at) < EARLY_MS)) return false;
    if (file !== null) {
      if (!known.has(file)) known.set(file, !isGitRepo(root) || !!lastRemovalOf(file, root));
      if (known.get(file)) return false;
    }
    early.add(id);
    return true;
  };
  // An exported ADR gets a new number, so a new name, whenever a decision joins or leaves the export.
  const exported = readMadrManifest(root)?.dir;
  const renumbered = (file: string): boolean => !!exported && file.startsWith(`${exported}/`) && ADR_FILE_RE.test(file.slice(exported.length + 1));

  // A record of the commit that removed or renamed a file names that file rightly.
  const gone = recordsOnly ? new Set<string>() : absentInCommit(decisions.filter((d) => d.commit && !isBareDraft(d)).flatMap((d) => d.related_files
    .filter((f) => f && !f.includes("*") && !existsSync(join(root, f))).map((file) => ({ commit: d.commit!, file }))), root);
  // A squash or a rebase merge gives the work another commit, and a clone made later never sees the
  // branch's own. The record is in this history, and so is a change to its files: nothing is lost.
  const adrift = recordsOnly || deps.commitResolvable ? [] : decisions.filter((d) => d.commit && !outside.has(d.id) && !commitResolvable(d.commit));
  const tracked = trackedRecords(root, adrift.map((d) => d.id)), missing = new Set(withoutItsCode(adrift, root).map((d) => d.id));
  const merged = new Set(adrift.filter((d) => d.related_files.length && tracked.has(d.id) && !missing.has(d.id)).map((d) => d.id));

  for (const d of decisions) {
    // 1. DEAD-REFERENCE — only for in-force decisions; a superseded one referencing
    //    a since-deleted file is legitimate history, not drift.
    //    Work that is still on another branch may name files and a commit this checkout lacks.
    const inForce = d.status !== "superseded" && !d.superseded_by && !elsewhere(d);
    const lost = !!d.commit && !commitResolvable(d.commit);
    if (inForce && !(lost && isEarly(d.id, d.date, null))) {
      // Hunch's own draft notes what one commit did: a file that went later is no repair for anyone.
      for (const f of isBareDraft(d) ? [] : d.related_files ?? []) {
        if (!f || f.includes("*") || renumbered(f)) continue; // skip globs / empties
        if (!referenceExists(store, root, "decisions", d.id, f) && !gone.has(`${d.commit}:${f}`) && !isEarly(d.id, d.date, f)) {
          findings.push({ kind: "dead-ref", id: d.id, detail: `references missing file "${f}"`, path: f });
        }
      }

      // 8. COMMIT-UNRESOLVABLE — the commit provenance no longer resolves here (its
      //    source branch was deleted and garbage-collected). The post-merge repair
      //    flow is the fix path; this is only the deterministic "nothing caught it"
      //    signal and is never auto-fixed. Same live-records-only rule as the repair
      //    module, hence the explicit rejected exclusion (a never-adopted decision
      //    also has superseded_by null).
      if (lost && d.status !== "rejected" && !merged.has(d.id)) {
        findings.push({
          kind: "commit-unresolvable",
          id: d.id,
          detail: `commit ${d.commit} no longer resolves in this repository — provenance may need manual repair`,
        });
      }
    }

    // 2. SUPERSEDE-INTEGRITY — a contradiction class: A.supersedes = B, but B is
    //    either gone or still in force (the private-supersede bug shape).
    //    One that was withdrawn since replaces nothing any more.
    if (d.supersedes && canReplace(d, d.supersedes, (id) => byId.get(id))) {
      const target = byId.get(d.supersedes);
      if (!target) {
        findings.push({ kind: "supersede", id: d.id, detail: `supersedes "${d.supersedes}", which does not exist` });
      } else if (isDisputed(target) && isDisputed(d)) {
        // They replace each other: a person is asked which one stands.
      } else if (target.status !== "superseded" || target.superseded_by !== d.id) {
        findings.push({
          kind: "supersede",
          id: d.id,
          detail: `supersedes "${d.supersedes}", but it is still in force (status=${target.status}, superseded_by=${target.superseded_by ?? "null"})`,
        });
      }
    }

    // 4. ANCHOR-STALE (doc≠graph, decision-grounding) — a derived view still anchored
    //    to a SUPERSEDED decision while a current one exists for the same topic. Fully
    //    deterministic: fires only on the explicit topic anchor + a live successor
    //    (never a semantic guess), and only for a file NO live decision claims. Advisory.
    if (d.topic && (d.status === "superseded" || d.superseded_by)) {
      const current = currentForTopic(decisions, d.topic);
      if (current && current.id !== d.id) {
        for (const f of d.related_files ?? []) {
          if (!f || f.includes("*") || governedByLiveDecision(f)) continue;
          if (!referenceExists(store, root, "decisions", d.id, f)) continue; // missing file is history → dead-ref's job
          findings.push({
            kind: "anchor-stale",
            id: d.id,
            detail: `"${f}" is anchored to superseded decision ${d.id} (topic "${d.topic}"); the current decision is ${current.id} — "${current.title}". Reconcile the file with the current decision.`,
          });
        }
      }
    }

    // 7. PREMISE-STALE (world≠graph) — the decision's recorded REASON no longer
    //    holds while code and docs may be perfectly in sync. Advisory like every
    //    kind here, and authority is NEVER changed by a dead premise — the
    //    escalation surface asks the human (a self-relaxing gate could be
    //    disarmed by the very actor it guards against).
    if (isLive(d) && d.premises?.length) {
      for (const v of evaluatePremises(d, premiseEnv)) {
        if (!v.holds) {
          findings.push({ kind: "premise-stale", id: d.id, detail: `premise "${v.claim}" no longer holds — ${v.reason}. Re-attest, supersede, or retire; authority unchanged until a human decides.` });
        }
      }
    }
  }

  const noLonger = goneOf(decisions), docs = recordsOnly ? [] : readDocs(root);
  // A spec that names a file by its old path still works, and should get the new one.
  for (const [file, all] of recordsOnly ? [] : readSpecs(root, docs).passages) for (const p of all) {
    if (p.was) findings.push({ kind: "spec-file-moved", id: p.rel, detail: `line ${p.line}: ${p.was} is now ${file}` });
  }

  // 4c. DOC-LEFT-BEHIND: a line written for a decision that was replaced or withdrawn lately.
  for (const l of docs.length ? leftLines(root, decisions, docs) : []) findings.push({ kind: "doc-left-behind", id: l.rel, detail: `line ${l.line}: written for ${l.old}, which ${l.now}` });

  // One markdown pass feeds the prose checks (3 + 5): read each doc once.
  for (const doc of docs) {
    const { text } = doc;

    // 3. DOC-STALE — a doc that still advertises "proposed / not implemented" while
    //    referencing code that exists. Heuristic + advisory; scoped to the repo's own
    //    markdown (node_modules and sub-projects skipped). GENERATED wiki pages are
    //    exempt: they quote decision prose verbatim (which may legitimately contain
    //    "proposed"), and their staleness is already hash-gated (wiki-stale).
    if (!text.startsWith("<!-- hunch:wiki ") && STALE_MARKER.test(text.slice(0, 1500))) {
      const existing = (text.match(SRC_REF) ?? []).find((r) => existsSync(join(root, r)));
      if (existing) {
        findings.push({ kind: "doc-stale", id: doc.rel, detail: `marked proposed/not-implemented but references shipped code (${existing})` });
      }
    }

    // 4b. DOC-NAMES-REPLACED: a document that is to hold today names a decision that was replaced or withdrawn.
    findings.push(...followsGone(doc, noLonger, byId, decisions));

    // 5. DOC-ANCHORS (prose≠graph, decision-grounding for markdown) — a section
    //    PINNED via `<!-- hunch:topic <topic> <dec_id> -->` to a decision that has
    //    been superseded (doc-anchor-stale, the CI-gateable one) or that doesn't
    //    exist (doc-anchor-dangling). Unpinned markers only ground the pre-edit
    //    hook — an explicit pin is the ONLY thing that can fire drift here.
    //    A fence that never closes hides every marker below it (doc-fence-unclosed,
    //    advisory): almost always an authoring mistake that disables real anchors.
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
          detail: `line ${a.line}: prose pinned to superseded ${a.pin} (topic "${a.topic}"); the current decision is ${current.id} — "${current.title}". Reconcile the prose with it, then re-pin.`,
        });
      } else if (!current && noLonger.has(a.pin) && !pinned.superseded_by) {
        findings.push({ kind: "doc-names-withdrawn", id: doc.rel, detail: `line ${a.line}: pinned to ${a.pin} (topic "${a.topic}"), which was withdrawn, and nothing replaces it` });
      }
    }
  }

  // 6. WIKI-STALE — generated wiki pages whose graph inputs drifted (or whose
  //    component vanished). Deterministic hash comparison against the manifest;
  //    fires only when a wiki was adopted. Advisory like every other kind here.
  if (!recordsOnly) findings.push(...computeWikiDrift(store, root));

  // 6b. MADR-* — the exported ADR corpus drifted from the graph. PUBLIC decisions
  //     only: the corpus is a committable artifact, so its freshness must be
  //     computed from exactly the records allowed to reach it (an overlay record
  //     leaking into a public drift report is the same class of bug as one
  //     leaking into the export itself). Fires only where a corpus was exported.
  if (!recordsOnly) findings.push(...computeMadrDrift(committedRecords(store, root)("decisions"), root));

  // 6b'. The other way round: a document somebody imported says something else now.
  if (!recordsOnly) findings.push(...adrChanges(store, root).map((c) => ({ kind: "adr-changed" as const, id: c.rel, detail: c.text })));
  // Without the local graph every design document would look behind.
  if (!recordsOnly && !store.graphMissing()) for (const { file, state } of exportedHlds(store, root)) {
    if (state === "stale") findings.push({ kind: "hld-stale", id: file, detail: "written before the memory last changed" });
  }

  // 2b. REJECTED-TAKEN: two current decisions about one file, and the later takes what the earlier turned down.
  for (const { taken, of, option } of rejectedYetTaken(decisions.filter((d) => isLive(d) && !isBareDraft(d) && !elsewhere(d)))) {
    findings.push({ kind: "rejected-taken", id: taken.id, detail: `"${taken.title}" takes what ${of.id} "${of.title}" turned down (${option.replace(/\s+/g, " ").slice(0, 80)}), and both are current` });
  }

  // 6c. RULE-COVERS-NOTHING: a rule that had files, and lost all of them to a move Git can't prove
  //     or a deletion. It looks armed and never fires. One made for files to come is no drift.
  const bare = new Set(recordsOnly ? [] : rulesWithoutFiles(store, root));
  for (const id of bare) {
    const c = store.getRec("constraints", id)!;
    findings.push({ kind: "rule-covers-nothing", id, detail: `"${c.statement.replace(/\s+/g, " ").slice(0, 120)}" covers no file any more (${c.scope.slice(0, 3).join(", ")}${c.scope.length > 3 ? ", …" : ""})` });
  }

  // 6d. RULE-FILES-MOVED: most files of a rule's folder went elsewhere in one commit. Where they went
  //     to one place `hunch sync` adds it; this is what is left for a person.
  if (!recordsOnly) for (const { sha, id, growth } of rulesLeftBehind(store, root)) {
    if (bare.has(id)) continue;
    const c = store.getRec("constraints", id)!;
    findings.push({ kind: "rule-files-moved", id, detail: `"${c.statement.replace(/\s+/g, " ").slice(0, 120)}": ${growth.moved} of ${growth.of} files moved out of ${growth.from.slice(0, 2).join(", ")} in ${sha.slice(0, 7)}, to ${growth.places.slice(0, 3).map((p) => p || "the top folder").join(", ")}${growth.places.length > 3 ? ", …" : ""}` });
  }

  // 7. FINDING-STALE — a LIVE finding (observation, no diff) whose anchor evaporated:
  //    an affected file that no longer exists, or a violates_constraint pointing at a
  //    retired/missing rule. Deterministic + advisory (never the exit-code class):
  //    the observation may be fixed, moved, or moot — re-verify (re-run its method)
  //    and re-record with triage resolved/stale, or refresh its paths.
  for (const f of store.recs("findings")) {
    if (f.triage === "resolved" || f.triage === "stale") continue;
    for (const file of f.affected_files) {
      if (!file || file.includes("*")) continue; // globs can't dead-ref
      if (!referenceExists(store, root, "findings", f.id, file) && !isEarly(f.id, f.observed_at, file)) {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" references missing file "${file}" — re-verify${f.method ? ` (${f.method})` : ""} and re-record, or mark it stale`, path: file });
      }
    }
    if (f.violates_constraint) {
      const con = store.getRec("constraints", f.violates_constraint);
      if (!con) {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" claims to violate ${f.violates_constraint}, which does not exist — link the real rule or record it (hunch_record_correction)` });
      } else if (con.status === "retired") {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" violates ${f.violates_constraint}, but that constraint is RETIRED — resolve the finding or re-link it` });
      }
    }
  }

  return { findings, early: [...early] };
}

/** Resolve a decision file reference without making private-memory paths depend on
 * the current machine's overlay location. Normal references are code-repo-relative.
 * A `private:<path>` reference is valid only when the decision itself is in the
 * private overlay and resolves from that overlay repo's root. This lets a private
 * decision cite private docs while preventing a public record from silently
 * depending on unsharable local files. */
function referenceExists(store: HunchStore, root: string, kind: "decisions" | "findings", id: string, ref: string): boolean {
  const prefix = "private:";
  if (!ref.startsWith(prefix)) return existsSync(join(root, ref));

  const privatePath = ref.slice(prefix.length);
  if (!privatePath || isAbsolute(privatePath) || !store.privateDir || !store.getPrivateRec(kind, id)) return false;
  const privateRoot = dirname(store.privateDir);
  const candidate = resolve(privateRoot, privatePath);
  // A private-scoped reference is an overlay-repo-relative path, not an escape
  // hatch into arbitrary local files.
  const rel = relative(privateRoot, candidate);
  // NOTE: sep, not an escaped literal — `"\\\\"` in a template is the TWO-char
  // string `\\`, which `relative()` never produces, silently disabling the
  // containment check on Windows (issue #31).
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  return existsSync(candidate);
}
