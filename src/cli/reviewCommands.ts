// Deciding on drafts and repairing records: review, auto-review, migrate, log, repair-provenance.
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { hunchPaths, hunchPathsForDir, findRoot, isDir } from "../core/paths.js";
import { HUNCH_VERSION } from "../core/version.js";
import { TOPIC_ADVICE } from "../core/driftAdvice.js";
import { settleFindings } from "../integrations/findingState.js";
import { HunchStore } from "../store/hunchStore.js";
import { JsonStore } from "../store/jsonStore.js";
import { recordArrivedIn, settleLandings, trackedRecords } from "../extractors/landing.js";
import { selectProvider } from "../synthesis/provider.js";
import { isGitRepo, headSha, revExists, gitMemoryLog, memoryMoveDiff, revertMemoryMove, pushCurrentBranch, commitRepairStatusAgainst, commitPatchIds, commitsCarrying, isCompleteRepo, mergeRangeChanges, commitsExist } from "../extractors/git.js";
import { parseMemoryLog, type MemoryMove } from "../core/memorylog.js";
import { memoryFor, type MemoryFor } from "../extractors/featurelog.js";
import { commitMoves } from "../extractors/moves.js";
import { orphanedCommitDecisions, planCommitRepair, recordedPatchId, repairDecisionCommit, pickRewrite, commitRepairReviewHash, mergeRewrites, firstFor, deadRewrites, resolvedRewriteIds, withoutDropped, addDropped, withheldForUnresolvableTo, type CommitDoubt, type CommitRewrite, type DroppedRewrite } from "../core/commitrepair.js";
import { readPendingRepairs, writePendingRepairs, readDroppedRepairs, writeDroppedRepairs, withheldRewrites } from "../core/repairqueue.js";
import { unconnectedTeam, UNCONNECTED_LINE } from "../integrations/team.js";
import { effectiveForbids } from "../core/constraintmatch.js";
import { replacedRules } from "../core/lifecycle.js";
import { partitionReview, isReviewDraft, READY_MIN_GROUNDED, type ReviewItem } from "../core/reviewqueue.js";
import { refreshLocalIndex } from "../integrations/gitFootprint.js";
import type { MemoryHome } from "../integrations/sync.js";
import { refreshExistingGrounding } from "../integrations/providers.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { draftDuplicateOf, isAcceptedDuplicateAnchor } from "../core/dupdetect.js";
import { planAutoReview, planMutations, type AutoReviewPlan, type AutoReviewEntry } from "../core/autoreview.js";
import { scanDecision, injectionReason } from "../core/injectionScan.js";
import type { RelevanceVerdict, ExistingDecisionRef } from "../synthesis/provider.js";
import { topicCollisions } from "../core/topics.js";
import { unsign } from "../core/memoryEdit.js";
import { countersignConstraint, countersignDecision, planBatchConfirm } from "../core/countersign.js";
import { SEEN_BY_ALL } from "../store/privateGate.js";
import { personalDir, workingPrivately } from "../store/personalHome.js";
import { applyImportedAdrReview, importedAdrReviewHash, importedAdrSourceHash, isImportedAdrDecision, pendingImportedAdrReviews } from "../core/importReview.js";
import { actionableEscalations, escalationHeadline } from "../core/escalations.js";
import { openQuestions } from "./openQuestions.js";
import { armTripwires, isEmpty, tripwiresOf, watchLines } from "../core/tripwires.js";
import type { Constraint, Decision } from "../core/types.js";
import { readManifest, writeManifest, SCHEMA_VERSION } from "../core/migrate.js";
import { bareTitle } from "../core/standing.js";
import { mendLeftConflicts } from "../integrations/leftConflicts.js";
import { reviewJson } from "./jsonViews.js";
import { dim } from "./invocation.js";
import { leftOutLine } from "../integrations/sparse.js";
import {
  storeFor, publicFlushCommitsGrounding, pumpMemoryHome, pumpMemoryHomes, decisionMemoryHome,
  putDecisionInHome, runRepair, catchUpMoves, gatePerson, fail,
} from "./commandShared.js";

/** Accept a decision as confirmed by a person. `arm`: the person was shown what would bring a
 *  rejected approach back, so that blocks from now on; otherwise it goes on as a warning.
 *  Returns how many of them block, so it is never silent. */
function acceptDecision(store: HunchStore, d: Decision, home = decisionMemoryHome(store, d.id), arm = false): { source: string; armed: number; home: MemoryHome } {
  const source = d.provenance.source.includes("llm_draft") ? "llm_draft+human_confirmed" : "human_confirmed";
  const now = new Date().toISOString();
  const next = arm ? armTripwires(d, now) : d;
  putDecisionInHome(store, { ...next, status: "accepted", provenance: { ...d.provenance, source, confidence: 0.95, last_verified: now } }, home);
  const armed = next.rejected_tripwires.filter((tw) => isHumanConfirmed(tw.provenance.source) && !isEmpty(tw.forbids)).length;
  return { source, armed, home };
}

/** Close a proposed decision without deleting its Git-native history. Shared-memory
 * publishing is intentionally additive, so a lifecycle tombstone is both safer and
 * publishable while a raw file deletion would remain dirty behind the additive guard. */
function rejectDecision(store: HunchStore, d: Decision, home = decisionMemoryHome(store, d.id)): MemoryHome {
  if (d.status !== "proposed") throw new Error(`refusing to reject ${d.status} decision ${d.id}; review --reject only rejects proposed drafts`);
  const now = new Date().toISOString();
  putDecisionInHome(store, {
    ...d,
    status: "rejected",
    valid_to: d.valid_to ?? now,
    provenance: { ...d.provenance, last_verified: now },
  }, home);
  return home;
}

/** Print one draft for the review listing: id/status/source/confidence, the Critic's
 *  prune count (its visible value), the title, a decision snippet, and the raw synth line. */
function printReviewItem(it: ReviewItem): void {
  const { d, synth } = it;
  const pruneNote = synth.pruned ? `  · Critic pruned ${synth.pruned} unsupported` : "";
  const synthLine = synth.raw ? `\n      ↳ ${synth.raw}` : "";
  console.log(`  ${d.id} [${d.status}, ${d.provenance.source} ${d.provenance.confidence}]${pruneNote}\n      ${d.title}\n      ${d.decision.slice(0, 120)}${synthLine}`);
}

// ---- auto-review (harness-driven triage) ----------------------------------
/** One line per plan entry. */
function printAutoEntry(e: AutoReviewEntry): void {
  console.log(`  ${e.d.id}  ${e.d.title.slice(0, 66)}\n      ${dim(e.reason)}`);
}

/** Print the four buckets of an auto-review plan (skipping empty ones). */
function printAutoReviewPlan(plan: AutoReviewPlan): void {
  if (plan.accept.length) { console.log(`\n✓ ACCEPT — verified, grounded, harness-relevant (${plan.accept.length}):`); plan.accept.forEach(printAutoEntry); }
  if (plan.rejectDuplicate.length) { console.log(`\n✗ REJECT (duplicate) — restates an accepted record (${plan.rejectDuplicate.length}):`); plan.rejectDuplicate.forEach(printAutoEntry); }
  if (plan.rejectIrrelevant.length) { console.log(`\n✗ REJECT (irrelevant) — harness judged not worth keeping (${plan.rejectIrrelevant.length}):`); plan.rejectIrrelevant.forEach(printAutoEntry); }
  if (plan.keep.length) { console.log(`\n⏳ KEEP for human review (${plan.keep.length}):`); plan.keep.forEach(printAutoEntry); }
}

export function registerReviewCommands(program: Command): void {
  program
    .command("review")
    .description("Confirm, accept or drop one record by its id, or answer questions about imported documents.")
    .option("--accept <id>", "promote a decision to accepted/human-confirmed (shows, then blocks, what would bring a rejected approach back)")
    .option("--reject <id>", "reject a draft decision with a durable lifecycle tombstone")
    .option("--confirm <id>", "countersign an agent-recorded decision (dec_…) or correction (con_…) as human-confirmed WITHOUT changing its status or content — the human act a capture token alone cannot stand in for")
    .option("--confirm-file <file>", "countersign every dec_/con_ id listed in a file (- reads stdin) with one confirmation; records already signed are skipped, severities are kept")
    .option("--unconfirm <id>", "take your countersign back: the decision (dec_…) or correction (con_…) is agent testimony again; status and content are untouched")
    .option("--severity <s>", "with --confirm on a correction: the severity you grant (advisory | warning | blocking); with --unconfirm: the severity it goes back to (advisory | warning); default keeps its current severity, except blocking becomes warning")
    .option("--json", "with --confirm or --unconfirm: print { changed, id, kind, home, before, after, flush } as one JSON object; with no action: print the review groups and draft rules as JSON")
    .option("--approve-import <id>", "approve one exact imported ADR as human-confirmed authority")
    .option("--decline-import <id>", "record that one exact imported ADR was reviewed and must stay advisory")
    .option("--expected-source-hash <hash>", "exact sha256 source hash printed with the imported-ADR question")
    .option("--expected-review-hash <hash>", "exact sha256 mapped-meaning hash printed with the imported-ADR question")
    .option("--reviewed-by <label>", "credential-free human reviewer label for an imported-ADR answer")
    .option("--accept-verified", "batch-accept every Critic-verified, well-grounded draft (>= --min-grounded)")
    .option("--reject-duplicates", "batch-reject drafts that near-duplicate an accepted record (deterministic term+file similarity — hygiene, not judgment)")
    .option("--min-grounded <n>", "grounded-ness threshold for the ready group / --accept-verified", String(READY_MIN_GROUNDED))
    .option("--private", "include local private/shared-overlay drafts; terminal output may contain private memory")
    .action(async (opts: { accept?: string; reject?: string; confirm?: string; confirmFile?: string; unconfirm?: string; severity?: string; json?: boolean; approveImport?: string; declineImport?: string; expectedSourceHash?: string; expectedReviewHash?: string; reviewedBy?: string; acceptVerified?: boolean; rejectDuplicates?: boolean; minGrounded?: string; private?: boolean }) => {
      if (opts.confirm && !opts.unconfirm && !await gatePerson("approve a draft or countersign a record", opts.confirm)) return;
      if (opts.unconfirm && !opts.confirm && !await gatePerson("take back a countersign", opts.unconfirm)) return;
      const { store, root } = storeFor();
      const minGrounded = Number.isFinite(Number(opts.minGrounded)) ? Number(opts.minGrounded) : READY_MIN_GROUNDED;
      if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
      if (store.memoryOverlayDir) opts.private = true; // the drafts are where the memory is
      const actionCount = [opts.accept, opts.reject, opts.confirm, opts.confirmFile, opts.unconfirm, opts.approveImport, opts.declineImport, opts.acceptVerified, opts.rejectDuplicates].filter(Boolean).length;
      if (actionCount > 1) { store.close(); return fail("choose exactly one review action at a time"); }
      if (opts.severity && !opts.confirm && !opts.unconfirm) { store.close(); return fail("--severity applies only with --confirm or --unconfirm on a correction"); }
      if (opts.json && actionCount && !opts.confirm && !opts.unconfirm) { store.close(); return fail("--json applies only with --confirm or --unconfirm, or with no action"); }
      const decisions = () => opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
      let publicGroundingChanged = false;
      const touchedHomes = new Set<MemoryHome>();
      if (opts.approveImport || opts.declineImport) {
        const id = opts.approveImport ?? opts.declineImport!;
        if (!await gatePerson(opts.approveImport ? "approve an imported ADR" : "decline an imported ADR", id)) { store.close(); return; }
        if (!opts.expectedSourceHash || !opts.expectedReviewHash || !opts.reviewedBy) {
          store.close();
          return fail("an imported-ADR answer requires --expected-source-hash <hash>, --expected-review-hash <hash>, and --reviewed-by <label>");
        }
        const d = opts.private ? store.getRec("decisions", id) : store.json.get("decisions", id);
        if (!d) { store.close(); return fail(`decision ${id} not found`); }
        try {
          const reviewed = applyImportedAdrReview(d, {
            disposition: opts.approveImport ? "approve" : "decline",
            expectedSourceHash: opts.expectedSourceHash,
            expectedReviewHash: opts.expectedReviewHash,
            reviewer: opts.reviewedBy,
          });
          const home = opts.private ? decisionMemoryHome(store, id) : "public";
          putDecisionInHome(store, reviewed, home);
          touchedHomes.add(home);
          store.reindex();
          if (home === "public") {
            publicGroundingChanged = true;
            if (!publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
          }
          console.log(opts.approveImport
            ? `✓ approved ${id} for exact source ${opts.expectedSourceHash} (now human-confirmed authority)`
            : `✓ declined authority for ${id} at exact source ${opts.expectedSourceHash} (reviewed; remains advisory)`);
        } catch (error) {
          store.close();
          return fail(error instanceof Error ? error.message : String(error));
        }
      } else if (opts.confirmFile) {
        let listed: string;
        try { listed = readFileSync(opts.confirmFile === "-" ? 0 : opts.confirmFile, "utf8"); }
        catch (error) { store.close(); return fail(`could not read ${opts.confirmFile}: ${error instanceof Error ? error.message : String(error)}`); }
        const batch = planBatchConfirm(listed, (kind, id) => (opts.private ? store.getRec(kind, id) : store.json.get(kind, id)) as Decision | Constraint | undefined);
        if (batch.signed.length) console.log(`· ${batch.signed.length} already signed, skipped`);
        for (const x of batch.skipped) console.log(`· ${x.id} skipped: ${x.why}`);
        if (!batch.ready.length) { store.close(); console.log("Nothing left to sign."); return; }
        console.log(`\n${batch.ready.length} to sign:`);
        for (const x of batch.ready) console.log(`  ${x.id}  ${x.label}`);
        if (!await gatePerson(`sign these ${batch.ready.length} record(s)`, `sign-${batch.ready.length}`, batch.ready.map((x) => x.id))) { store.close(); return; }
        const now = new Date().toISOString();
        const homes = new Map<MemoryHome, number>();
        for (const x of batch.ready) {
          const home: MemoryHome = !opts.private ? "public" : x.kind === "decisions" ? decisionMemoryHome(store, x.id) : store.getPrivateRec("constraints", x.id) ? "private" : "public";
          if (x.kind === "decisions") putDecisionInHome(store, countersignDecision(x.rec as Decision, now), home);
          else {
            const signed = countersignConstraint(x.rec as Constraint, now);
            const next = (signed.status as string) === "draft" ? { ...signed, status: "active" as const } : signed;
            if (home === "private") store.putPrivate("constraints", next);
            else store.json.put("constraints", next);
          }
          homes.set(home, (homes.get(home) ?? 0) + 1);
        }
        store.reindex();
        if (homes.has("public") && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        for (const [home, n] of homes) pumpMemoryHome(store, root, home, `hunch: confirm ${n} record(s)`);
        console.log(`✓ signed ${batch.ready.length} record(s)`);
      } else if (opts.confirm || opts.unconfirm) {
        // Human countersign of agent testimony. A capture token proves only that the
        // interview tool was called (inside the agent's channel), so agent-written records
        // land as agent_recorded; this is the out-of-channel human act that signs them.
        // Content and status are untouched: confirming a proposed decision is not shipping it.
        // --unconfirm takes the signature back again. It only lowers authority —
        // never grants blocking — and `hunch edit` already drops a signature, so it opens
        // no new channel. Each is one move with its own commit, so `--json` can report it.
        const signing = !!opts.confirm;
        const id = (opts.confirm ?? opts.unconfirm)!;
        const SEV: readonly Constraint["severity"][] = signing ? ["advisory", "warning", "blocking"] : ["advisory", "warning"];
        if (opts.severity && !(SEV as readonly string[]).includes(opts.severity)) {
          store.close();
          return fail(signing ? `--severity must be one of: ${SEV.join(", ")}` : `--unconfirm takes --severity ${SEV.join(" or ")}: an unconfirmed rule cannot block edits`);
        }
        const severity = opts.severity as Constraint["severity"] | undefined;
        const now = new Date().toISOString();
        const d = opts.private ? store.getRec("decisions", id) : store.json.get("decisions", id);
        const c = d ? undefined : opts.private ? store.getRec("constraints", id) : store.json.get("constraints", id);
        if (!d && !c) { store.close(); return fail(`no decision or constraint ${id} found${opts.private ? "" : " in the public home (add --private for overlay records)"}`); }
        if (!signing && !isHumanConfirmed((d ?? c)!.provenance.source)) { store.close(); return fail(`${id} is not confirmed; there is no signature to take back`); }
        let home: MemoryHome;
        let after: Decision | Constraint;
        if (d) {
          if (severity) { store.close(); return fail(`--severity applies only when ${signing ? "confirming" : "unconfirming"} a correction (con_…), not a decision`); }
          if (isImportedAdrDecision(d)) { store.close(); return fail(`imported ADR ${d.id} requires the hash-bound --approve-import flow shown by hunch review`); }
          home = opts.private ? decisionMemoryHome(store, d.id) : "public";
          after = signing ? countersignDecision(d, now) : unsign(d, false);
          putDecisionInHome(store, after, home);
          if (!opts.json) {
            console.log(signing
              ? `✓ confirmed decision ${id} as human_confirmed (status ${d.status} unchanged)`
              : `✓ unconfirmed decision ${id}: agent testimony again (status ${d.status} unchanged)`);
            const armed = d.rejected_tripwires.filter((tw) => isHumanConfirmed(tw.provenance.source)).length;
            if (!signing && armed) console.log(`  ⚠ ${armed} rejected approach(es) a person confirmed are still blocked from coming back: unconfirming the decision doesn't change that.`);
          }
        } else {
          home = opts.private && store.getPrivateRec("constraints", id) ? "private" : "public";
          // Blocking is a person's call, so an unconfirmed rule never stays blocking.
          const signed = signing ? countersignConstraint(c!, now, severity)
            : { ...unsign(c!, false), severity: severity ?? (c!.severity === "blocking" ? "warning" : c!.severity) };
          const next = signing && (signed.status as string) === "draft" ? { ...signed, status: "active" as const } : signed;
          after = next;
          if (home === "private") store.putPrivate("constraints", next);
          else store.json.put("constraints", next);
          const repoWide = next.scope.length === 1 && next.scope[0] === "**";
          if (!opts.json && signing) {
            console.log(`✓ confirmed ${next.severity} constraint ${id} as human_confirmed (scope: ${next.scope.join(", ")})`);
            for (const old of replacedRules(store, id)) console.log(`  ⚠ it was recorded to replace ${old.id} ("${old.statement}"), which still counts too. To end that one: hunch replace ${old.id} --with ${id} --reason "<why>"`);
            if (next.severity === "blocking" && repoWide && effectiveForbids(next)) console.log("  ⚠ repo-wide blocking rule: at strict firmness it denies any edit that breaks it, and hunch check --strict fails.");
          } else if (!opts.json) {
            console.log(`✓ unconfirmed ${next.severity} constraint ${id}: agent testimony again (scope: ${next.scope.join(", ")})`);
          }
        }
        store.reindex();
        if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        const flush = pumpMemoryHome(store, root, home, `hunch: ${signing ? "confirm" : "unconfirm"} ${id}`);
        if (opts.json) console.log(JSON.stringify({ changed: true, id, kind: d ? "decision" : "constraint", home, before: (d ?? c)!, after, flush }));
      } else if (opts.accept) {
        const d = opts.private ? store.getRec("decisions", opts.accept) : store.json.get("decisions", opts.accept);
        // Shown before the person confirms: accepting blocks exactly these.
        if (d?.alternatives_rejected.length && !isImportedAdrDecision(d)) {
          console.log(`Accepting ${d.id} "${d.title}" also ${tripwiresOf(d).length ? "blocks a change that brings a rejected approach back" : "blocks nothing"}:`);
          for (const l of watchLines(d)) console.log(`  ${l}`);
        }
        if (!await gatePerson("accept a draft", opts.accept)) { store.close(); return; }
        if (!d) { store.close(); return fail(`decision ${opts.accept} not found`); }
        if (isImportedAdrDecision(d)) {
          store.close();
          return fail(`imported ADR ${d.id} requires the hash-bound --approve-import flow shown by hunch review`);
        }
        const { source, armed, home } = acceptDecision(store, d, opts.private ? decisionMemoryHome(store, d.id) : "public", true);
        touchedHomes.add(home);
        store.reindex();
        if (home === "public") {
          publicGroundingChanged = true;
          if (!publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        }
        console.log(`✓ accepted ${opts.accept} (now ${source}, confidence 0.95${armed ? `, ${armed} rejected approach(es) now blocked from coming back` : ""})`);
      } else if (opts.reject) {
        if (!await gatePerson("reject a draft", opts.reject)) { store.close(); return; }
        const d = opts.private ? store.getRec("decisions", opts.reject) : store.json.get("decisions", opts.reject);
        if (!d) { store.close(); return fail(`decision ${opts.reject} not found`); }
        if (d.status !== "proposed") {
          store.close();
          return fail(`refusing to reject ${d.status} decision ${d.id}; review --reject only rejects proposed drafts`);
        }
        touchedHomes.add(rejectDecision(store, d, opts.private ? decisionMemoryHome(store, d.id) : "public"));
        store.reindex();
        console.log(`✓ rejected ${d.id} (lifecycle retained for history and team sync)`);
      } else if (opts.rejectDuplicates) {
        if (!await gatePerson("reject duplicate drafts", "reject-duplicates", decisions().filter((d) => d.status === "proposed").map((d) => d.id))) { store.close(); return; }
        // Deterministic hygiene, not a trust decision (dec_a466655539 stays intact):
        // only drafts, only against ACCEPTED records, conservative threshold.
        const all = decisions();
        const drafts = all.filter((d) => d.status === "proposed" && !d.provenance.source.includes("human_confirmed"));
        const dupes = drafts
          .map((d) => ({ d, m: draftDuplicateOf(d, all) }))
          .filter((x): x is { d: Decision; m: NonNullable<ReturnType<typeof draftDuplicateOf>> } => !!x.m);
        if (!dupes.length) {
          console.log("✓ No near-duplicate drafts.");
        } else {
          let rejected = 0;
          for (const { d, m } of dupes) {
            touchedHomes.add(rejectDecision(store, d, opts.private ? decisionMemoryHome(store, d.id) : "public"));
            rejected++;
            console.log(`  ✗ ${d.id} — "${d.title}"\n      duplicate of ${m.of.id} — "${m.of.title}" (${Math.round(m.score * 100)}%)`);
          }
          store.reindex();
          console.log(`\n✓ Rejected ${rejected} duplicate draft(s). Accepted records untouched.`);
        }
      } else if (opts.acceptVerified) {
        if (!await gatePerson("accept verified drafts", "accept-verified", decisions().filter((d) => d.status === "proposed").map((d) => d.id))) { store.close(); return; }
        // Batch path: only Critic-verified, well-grounded drafts qualify — still the
        // human-driven accept gate (the operator runs this), just over a safe subset.
        const proposed = decisions().filter((d) => d.status === "proposed");
        const { ready: verified } = partitionReview(proposed, minGrounded);
        // Memory is data: a draft whose text reads as instructions to an agent is
        // never batch-accepted. A person reviews it and accepts it one at a time.
        const ready = verified.filter((it) => {
          const hits = scanDecision(it.d);
          if (hits.length) console.log(`  ⚠ skipped ${it.d.id} — ${injectionReason(hits)} (hunch review --accept ${it.d.id} after reading it)`);
          return !hits.length;
        });
        if (!ready.length) {
          console.log(`✓ No Critic-verified drafts at grounded ≥ ${minGrounded} to batch-accept.`);
        } else {
          let armedTotal = 0;
          for (const it of ready) {
            const accepted = acceptDecision(store, it.d, opts.private ? decisionMemoryHome(store, it.d.id) : "public");
            touchedHomes.add(accepted.home);
            if (accepted.home === "public") publicGroundingChanged = true;
            armedTotal += accepted.armed;
          }
          store.reindex();
          if (publicGroundingChanged && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
          console.log(`✓ accepted ${ready.length} verified draft(s). What they rejected goes on as a warning${armedTotal ? ` (${armedTotal} confirmed before still block)` : ""}; to block it, look at one with hunch review --accept <id>.`);
          for (const it of ready) console.log(`   ${it.d.id}  grounded=${it.synth.grounded ?? "?"}  ${it.d.title}`);
        }
      } else {
        const allDecisions = decisions();
        const imported = pendingImportedAdrReviews(allDecisions);
        // As they stand in this checkout: what was reverted or never merged waits for nobody.
        const told = new Map(store.told(allDecisions).map((d) => [d.id, d]));
        const drafts = allDecisions.filter((d) => isReviewDraft(d) && told.get(d.id)!.status === "proposed").map((d) => ({ ...d, title: told.get(d.id)!.title }));
        const { ready, scrutiny } = partitionReview(drafts, minGrounded);
        const draftRules = (opts.private ? store.allRecs("constraints") : store.recs("constraints")).filter((c) => c.status === "draft");
        if (opts.json) {
          console.log(JSON.stringify(reviewJson({ imported, ready, scrutiny, rules: draftRules, minGrounded }), null, 2));
        } else if (!ready.length && !scrutiny.length && !imported.length) {
          console.log(`✓ No ${draftRules.length ? "decision " : ""}drafts awaiting review.`);
        } else {
          if (imported.length) {
            const d = imported[0]!;
            const sourceHash = importedAdrSourceHash(d)!;
            const reviewHash = importedAdrReviewHash(d);
            console.log(`⚖ ${imported.length} imported live ADR(s) need a human answer (one at a time):\n`);
            console.log(`  ${d.id}  ${d.title}`);
            console.log(`      ${d.related_files[0] ?? "source unknown"}  source ${sourceHash}  review ${reviewHash}`);
            console.log(`      ${d.decision.slice(0, 180)}`);
            console.log("\n  Approve as human-confirmed authority, or decline and keep advisory?");
            console.log(`  Approve: hunch review --approve-import ${d.id} --expected-source-hash ${sourceHash} --expected-review-hash ${reviewHash} --reviewed-by <you>`);
            console.log(`  Decline: hunch review --decline-import ${d.id} --expected-source-hash ${sourceHash} --expected-review-hash ${reviewHash} --reviewed-by <you>\n`);
          }
          if (ready.length) {
            console.log(`✓ ${ready.length} ready to confirm — Critic-verified, grounded ≥ ${minGrounded} (best first):\n`);
            for (const it of ready) printReviewItem(it);
            console.log(`\n   Batch-confirm all: hunch review --accept-verified\n`);
          }
          if (scrutiny.length) {
            console.log(`⚠ ${scrutiny.length} need scrutiny — unverified / low-grounded (lowest confidence first):\n`);
            const all = decisions();
            let dupCount = 0;
            for (const it of scrutiny) {
              printReviewItem(it);
              const m = draftDuplicateOf(all.find((d) => d.id === it.d.id) ?? it.d, all);
              if (m) { dupCount++; console.log(`      ⚠ likely DUPLICATE of ${m.of.id} — "${m.of.title}" (${Math.round(m.score * 100)}%)`); }
            }
            if (dupCount) console.log(`\n   Batch-reject the ${dupCount} duplicate(s): hunch review --reject-duplicates`);
          }
          console.log(`\nAccept: hunch review --accept <id>   Reject: hunch review --reject <id>   Confirm (sign, keep status): hunch review --confirm <id>`);
        }
        if (draftRules.length && !opts.json) console.log(`${draftRules.length} draft rule(s) only warn until you sign them: hunch signoff --all`);
      }
      if (touchedHomes.size) pumpMemoryHomes(store, root, touchedHomes, "hunch: review decision lifecycle");
      store.close();
    });

  program
    .command("auto-review")
    .description("Let your assistant sort old drafts.")
    .option("--apply", "execute the plan (accept/reject) only after a complete requested harness batch; person-only, since accepting confirms drafts. Without it, print the plan and change nothing.")
    .option("--min-grounded <n>", "grounded-ness threshold for the auto-accept gate", String(READY_MIN_GROUNDED))
    .option("--min-reject-confidence <n>", "minimum harness confidence to DELETE an irrelevant draft (else kept for a human)", "0.7")
    .option("--no-llm", "skip the harness judgment (dedup + grounding only — no relevance deletion)")
    .option("--private", "include local private/shared-overlay drafts; private drafts are never sent to an LLM judge")
    .action(async (opts: { apply?: boolean; minGrounded?: string; minRejectConfidence?: string; llm?: boolean; private?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
        const minGrounded = Number.isFinite(Number(opts.minGrounded)) ? Number(opts.minGrounded) : READY_MIN_GROUNDED;
        const minRejectConfidence = Number.isFinite(Number(opts.minRejectConfidence)) ? Number(opts.minRejectConfidence) : 0.7;
        const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
        // Same draft set `hunch review` / `hunch status` triage.
        const drafts = all.filter(isReviewDraft);
        if (!drafts.length) { console.log("✓ No drafts to auto-review."); return; }

        // Delegate relevance to the configured LLM provider — feature-detected.
        // A dry-run may remain partial (missing verdicts are kept), but --apply is
        // all-or-nothing when judgment was requested: a provider outage must never
        // turn an incomplete batch into an apparently safe mutation plan.
        const verdicts = new Map<string, RelevanceVerdict>();
        const judgmentRequested = opts.llm !== false && !opts.private;
        const judgmentFailures: Array<{ id: string; error: string }> = [];
        if (judgmentRequested) {
          const provider = await selectProvider({ root });
          if (provider.judgeDraft) {
            // Deletion anchors are only finalized, live, human-confirmed records.
            const existing: ExistingDecisionRef[] = all
              .filter(isAcceptedDuplicateAnchor)
              .map((d) => ({ id: d.id, title: d.title, decision: d.decision }));
            console.log(`Judging ${drafts.length} draft(s) via ${provider.name} (subscription)…`);
            for (const d of drafts) {
              try {
                verdicts.set(d.id, await provider.judgeDraft(d, existing.filter((e) => e.id !== d.id)));
              } catch (e) {
                // Preserve the safe keep-for-human plan while making the missing
                // evidence observable. The apply gate below binds to this exact
                // draft set, so partial provider success cannot mutate the store.
                const error = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").trim();
                judgmentFailures.push({ id: d.id, error: error.slice(0, 240) || "unknown provider failure" });
              }
            }
          } else {
            console.log(dim("No LLM synthesis provider available — relevance judgment skipped (dedup + grounding only)."));
            judgmentFailures.push(...drafts.map((d) => ({ id: d.id, error: "no subscription relevance judge available" })));
          }
        } else if (opts.private && opts.llm !== false) {
          console.log(dim("Private review stays local — harness judgment skipped (dedup + grounding only)."));
        }

        const plan = planAutoReview(drafts, all, verdicts, { minGrounded, minRejectConfidence });
        printAutoReviewPlan(plan);

        if (judgmentRequested) {
          const coverage = `${verdicts.size}/${drafts.length} judged`;
          if (judgmentFailures.length) {
            console.error(`\n⚠ Incomplete harness batch: ${coverage}; ${judgmentFailures.length} failure(s).`);
            for (const failure of judgmentFailures.slice(0, 5)) console.error(`   ${failure.id}: ${failure.error}`);
            if (judgmentFailures.length > 5) console.error(`   … ${judgmentFailures.length - 5} more failure(s)`);
          } else {
            console.log(`\n✓ Harness batch complete: ${coverage}.`);
          }
        }

        if (!opts.apply) {
          const n = planMutations(plan);
          console.log(`\n${dim(`Dry run — nothing changed. Re-run with --apply to ${n ? `apply ${n} change(s)` : "confirm (no changes)"}.`)}`);
          return;
        }

        if (judgmentRequested && judgmentFailures.length) {
          fail(`incomplete harness batch (${verdicts.size}/${drafts.length} judged); no changes applied. Re-run when the provider is healthy, or explicitly choose deterministic-only triage with --no-llm --apply.`);
          return;
        }

        // Accepting stamps human_confirmed and arms blocking tripwires, so applying a
        // plan is a person act exactly like `review --accept-verified` /
        // `--reject-duplicates`. Gate BEFORE any store mutation; an empty plan
        // changes nothing and needs no person.
        if (planMutations(plan) && !await gatePerson("apply an auto-review plan (accept/reject drafts)", "auto-review", [...plan.accept, ...plan.rejectDuplicate, ...plan.rejectIrrelevant].map((e) => e.d.id))) return;

        // Apply: accept the verified+relevant, lifecycle-reject duplicates + irrelevant.
        let accepted = 0, rejected = 0, armedTotal = 0, publicAccepted = false;
        const touchedHomes = new Set<MemoryHome>();
        for (const e of plan.accept) {
          const result = acceptDecision(store, e.d, opts.private ? decisionMemoryHome(store, e.d.id) : "public");
          touchedHomes.add(result.home);
          if (result.home === "public") publicAccepted = true;
          armedTotal += result.armed;
          accepted++;
        }
        for (const e of [...plan.rejectDuplicate, ...plan.rejectIrrelevant]) {
          touchedHomes.add(rejectDecision(store, e.d, opts.private ? decisionMemoryHome(store, e.d.id) : "public"));
          rejected++;
        }
        if (accepted || rejected) {
          store.reindex();
          if (publicAccepted && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
          pumpMemoryHomes(store, root, touchedHomes, "hunch: auto-review decision lifecycle");
        }
        console.log(`\n✓ auto-review applied: ${accepted} accepted${armedTotal ? ` (${armedTotal} rejected approach(es) confirmed before still block)` : ""}, ${rejected} rejected, ${plan.keep.length} kept for review.`);
      } finally {
        store.close();
      }
    });

  // ---- mcp ------------------------------------------------------------------
  program
    .command("mcp")
    .description("Start the tools for an assistant. Your assistant runs this.")
    .option("--root <dir>", "serve exactly this store or served partition and ignore the client's workspace roots and cwd hints")
    .action(async (opts: { root?: string }) => {
      const { startServer } = await import("../mcp/server.js");
      if (opts.root) {
        const pinned = resolve(opts.root);
        if (!isDir(join(pinned, ".hunch"))) throw new Error(`--root ${pinned} has no .hunch/ store`);
        await startServer(pinned, { pinned: true });
        return;
      }
      // Someone without access to the team's memory gets a server with nothing in it, not a failed one.
      const here = findRoot();
      const away = unconnectedTeam(here) ? UNCONNECTED_LINE : leftOutLine(here);
      if (away) {
        const [{ McpServer }, { StdioServerTransport }] = await Promise.all([import("@modelcontextprotocol/sdk/server/mcp.js"), import("@modelcontextprotocol/sdk/server/stdio.js")]);
        console.error(`[hunch-mcp] ${away}`);
        const idle = new McpServer({ name: "hunch", version: HUNCH_VERSION }, { instructions: away, capabilities: { tools: {} } });
        idle.server.setRequestHandler((await import("@modelcontextprotocol/sdk/types.js")).ListToolsRequestSchema, () => ({ tools: [] }));
        await idle.connect(new StdioServerTransport());
        return;
      }
      await startServer(process.cwd());
    });

  // ---- migrate (schema versioning) ------------------------------------------
  program
    .command("migrate")
    .description("Bring the records to the current format.")
    .action(() => {
      const { root, store } = storeFor();
      // Unified shared mode has one source of truth: migrate and stamp the overlay
      // itself, never the empty/public routing shell in the code repository.
      const paths = store.unified && store.privateDir
        ? hunchPathsForDir(store.privateDir)
        : hunchPaths(root);
      const target = store.unified ? new JsonStore(paths) : store.json;
      const from = readManifest(paths).schema_version;
      if (from > SCHEMA_VERSION) {
        store.close();
        return fail(`.hunch/ is schema v${from}, newer than this hunch (v${SCHEMA_VERSION}). Upgrade hunch.`);
      }
      if (from === SCHEMA_VERSION) {
        writeManifest(paths, SCHEMA_VERSION); // record the version even if the manifest was absent
        pumpMemoryHome(store, root, store.unified ? "private" : "public", `hunch: stamp schema v${SCHEMA_VERSION}`);
        console.log(`✓ Already at schema v${SCHEMA_VERSION} — nothing to migrate.`);
        store.close();
        return;
      }
      const res = target.persistMigration();
      writeManifest(paths, res.version); // held at `from` while any record failed to migrate
      store.reindex();
      pumpMemoryHome(store, root, store.unified ? "private" : "public", `hunch: migrate schema v${from} to v${res.version}`);
      console.log(`✓ Migrated v${from} → v${res.version}: ${res.migrated} record(s) upgraded.`);
      if (res.skipped) {
        console.warn(`⚠ ${res.skipped} record(s) could not be migrated. They are preserved on disk in their old shape under .hunch/ for manual recovery; the schema stays at v${res.version}, so re-running \`hunch migrate\` after a fix completes the migration to v${SCHEMA_VERSION}.`);
      }
      if (res.invalid) {
        console.warn(`⚠ ${res.invalid} record(s) are invalid or unreadable and no pending migration applies to them. They were left untouched under .hunch/; fix them by hand.`);
      }
      store.close();
    });

  // ---- reconcile-topics (decision-grounding §4 Enforcement) -----------------
  // Part of `hunch drift` since 2.4.0. The docs told people to put this one in CI and in Git hooks of
  // their own, so the old name keeps its answer and its exit code.
  program
    .command("reconcile-topics", { hidden: true })
    .description("Find topics with two current decisions. `hunch drift` does this now.")
    .action(() => {
      console.error("hunch reconcile-topics is part of `hunch drift` now; put that in its place.");
      const { store } = storeFor();
      try {
        const collisions = topicCollisions(store.told());
        if (collisions.size === 0) {
          console.log("✓ No topic collisions — every topic has at most one live decision.");
          return;
        }
        console.error(`⚠ ${collisions.size} topic(s) have more than one live decision — the graph cannot say which is current. Resolve each (supersede one, or split the topic):\n`);
        for (const [topic, decs] of collisions) {
          console.error(`  topic "${topic}":`);
          for (const d of decs) console.error(`    - ${d.id} — "${bareTitle(d.title)}" (${d.status})`);
        }
        console.error(`\n${TOPIC_ADVICE}`);
        process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  // ---- escalations (the inline "ask the human" surface) ---------------------
  program
    .command("escalations")
    .description("List what only a person can decide now.")
    .option("--json", "emit the escalation entries as JSON (the VS Code panel's data source)")
    .action(async (opts: { json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const items = await openQuestions(store, root);
        // The exit code and tallies gate only on the actionable subset: a duplicate-id
        // commit-repair follower whose own resolution says to act on a different entry
        // first still surfaces for transparency, but is not its own decision. --json
        // keeps the full list.
        const actionable = actionableEscalations(items);
        if (opts.json) {
          console.log(JSON.stringify(items));
          if (actionable.length) process.exitCode = 1;
          return;
        }
        if (!items.length) {
          console.log("✓ Nothing needs your decision: the memory does not contradict itself.");
          return;
        }
        // The headline's "nothing actionable, N shown for context" fallback is currently
        // unreachable (every producer guarantees at least one actionable entry), but that
        // guarantee lives in the producers, not in Escalation.actionable's contract.
        console.log(`${escalationHeadline(items, "cli")}\n`);
        for (const e of items) {
          // A non-actionable follower is shown for context only, so it gets a quieter marker.
          console.log(`  ${e.actionable === false ? "·" : "⚖"} ${e.question}`);
          console.log(`      ${dim(e.detail)}`);
          console.log(`      ${dim("→ " + e.resolution)}\n`);
        }
        process.exitCode = actionable.length ? 1 : 0;
      } finally {
        store.close();
      }
    });

  // ---- log / revert-move (the memory-move timeline — VS Code Source Control) -
  program
    .command("log")
    .description("Show every change to the memory, newest first.")
    .option("--json", "emit the moves as JSON for tooling")
    .option("-n, --limit <n>", "max moves to show", "100")
    .option("--diff <sha>", "print one move's .hunch/ diff (the click-through), instead of the list")
    .option("--for <commit|branch>", "group the memory by the feature commit it led to, for one commit or branch (--limit caps the commits searched on the default branch or below a commit; feature branches are searched back to where they fork, up to 500 commits)")
    .action((opts: { json?: boolean; limit?: string; diff?: string; for?: string }) => {
      const root = findRoot();
      if (!isGitRepo(root)) return fail("not a git repo — the memory timeline needs git history.");
      if (opts.diff) { process.stdout.write(memoryMoveDiff(opts.diff, root)); return; }
      const limit = Number.isFinite(Number(opts.limit)) ? Number(opts.limit) : 100;
      const icon: Record<MemoryMove["kind"], string> = { capture: "✚", adopt: "✓", supersede: "↻", prune: "✗", repair: "🔧", edit: "•" };
      const line = (m: MemoryMove, indent = ""): string => {
        const ids = [...m.decisionIds, ...m.otherIds].slice(0, 4).join(",");
        return `${indent}${m.date.slice(0, 10)}  ${icon[m.kind]} ${m.kind.padEnd(9)} ${m.shortSha}  ${m.subject.slice(0, 60)}${ids ? "  " + dim(ids) : ""}`;
      };
      if (opts.for !== undefined) {
        let r: MemoryFor;
        try { r = memoryFor(root, opts.for, { limit }); } catch (e) { return fail((e as Error).message); }
        if (opts.json) { console.log(JSON.stringify(r)); return; }
        const v = r.merged;
        const how = !v ? "" : v.status === "merged" ? ` — merged (${v.method}${v.pr ? `, PR #${v.pr}` : ""})` : ` — ${v.status}`;
        console.log(`${r.kind === "branch" ? r.branch : r.sha.slice(0, 12)}${how}`);
        if (!r.groups.length) console.log(dim("  No memory attributed."));
        for (const g of r.groups) {
          const landed = g.landed ? dim(`  → landed ${g.landed.slice(0, 7)}`) : "";
          console.log(g.commit
            ? `  ● ${g.commit.shortSha}  ${g.commit.subject.slice(0, 60)}${landed}`
            : `  ○ after the last code commit${g.landed ? "" : " (in progress)"}${landed}`);
          for (const m of g.moves) console.log(line(m, "      "));
        }
        for (const note of r.notes) console.log(dim(`  note: ${note}`));
        return;
      }
      const moves = parseMemoryLog(gitMemoryLog(root, limit));
      if (opts.json) { console.log(JSON.stringify(moves)); return; }
      if (!moves.length) { console.log("No memory moves yet — nothing has changed .hunch/."); return; }
      for (const m of moves) console.log(line(m));
    });

  program
    .command("repair")
    .description("Follow renamed files after a commit.")
    .argument("[sha]", "commit whose renames to heal (default: HEAD)")
    .option("--apply", "rewrite the bindings (auto-commits each touched store as a `repair` move)")
    .action((sha: string | undefined, opts: { apply?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (!isGitRepo(root)) return fail("repair needs a git repo.");
        if (sha && !revExists(sha, root)) return fail(`no commit "${sha}" in this repository`);
        const res = runRepair(store, root, commitMoves(sha ?? headSha(root), root), !!opts.apply);
        if (!res) { console.log("✓ Nothing to repair — the commit renamed nothing that memory names."); return; }
        const total = res.plan.rewrites.length + res.policyRewrites.length;
        console.log(`${res.applied ? "✓ Repaired" : "Would repair"} ${total} binding(s):`);
        for (const r of res.plan.rewrites) console.log(`  ${r.id}  ${r.field}: ${r.grows ? "also" : `${r.from} →`} ${r.to}`);
        for (const r of res.policyRewrites) console.log(`  ${r.id}  ${r.field}: ${r.from} → ${r.to}`);
        if (res.policyRewrites.length && res.applied) console.log(dim("\nRepaired policies need a fresh proof — they ask via `hunch escalations`."));
        if (!res.applied) console.log(dim("\nDry run — nothing changed. Re-run with --apply."));
      } finally {
        store.close();
      }
    });

  // ---- repair-provenance (squash-merge commit-provenance self-repair) -------
  program
    .command("repair-provenance")
    .description("Reconnect decisions to commits after a squash merge.")
    .option("--apply", "apply the reviewed queued candidates (requires --expect; does not scan for new matches)")
    .option("--expect <hash>", "exact queue review hash printed by the preview or escalation; required for --apply/--drop")
    .option("--only <dec_id>", "with --apply, rewrite only this decision id; everything else stays queued untouched")
    .option("--drop <dec_id>", "reject the queued match for this decision id without applying it; tombstoned so an identical future match for the same still-orphaned commit does not resurface (a genuinely different candidate still can)")
    .option("--from-hook", "invoked by the git post-merge hook")
    .option("--quiet", "minimal output")
    .option("--range <old..new>", "commit range to scan for replacement commits (default ORIG_HEAD..HEAD)")
    .action((opts: { apply?: boolean; only?: string; drop?: string; expect?: string; fromHook?: boolean; quiet?: boolean; range?: string }) => {
      const { store, root } = storeFor();
      try {
        if (!isGitRepo(root)) {
          if (!opts.fromHook) fail("repair-provenance needs a git repo.");
          return;
        }
        // Post-merge: HEAD moved, so a local graph is behind (or was removed by the merge).
        if (opts.fromHook) { try { refreshLocalIndex(store, root, { force: true }); } catch { /* best effort */ } }
        let oldRef = "ORIG_HEAD";
        let newRef = "HEAD";
        if (opts.range) {
          const parts = opts.range.split("..");
          if (parts.length !== 2 || !parts[0] || !parts[1]) {
            if (!opts.fromHook) fail(`--range must look like "old..new"`);
            return;
          }
          oldRef = parts[0];
          newRef = parts[1];
        }
        const rangeResolves = revExists(oldRef, root) && revExists(newRef, root);
        if (!rangeResolves && opts.range) {
          if (!opts.fromHook) fail(`range "${oldRef}..${newRef}" does not resolve in this repository`);
          return;
        }
        // An unresolvable DEFAULT range just means no merge happened: detection is skipped below.
        if (opts.fromHook) {
          const { homes } = settleLandings(store, root);
          if (!store.workingPrivately) try { for (const home of catchUpMoves(store, root).homes) homes.add(home); } catch { /* hunch sync tries again */ }
          try { for (const home of mendLeftConflicts(store).homes) homes.add(home); } catch { /* hunch sync tries again */ }
          // A finding committed here waits for the next commit, or every clone would commit the same.
          try { if (settleFindings(store, root, ["private"]).settled.length) { homes.add("private"); store.reindex(); } } catch { /* the next commit tries again */ }
          if (homes.size) pumpMemoryHomes(store, root, homes, "hunch: note where branch work went");
        }
        const decisions = store.recs("decisions");
        // One save path per file, so queue semantics cannot drift across write sites.
        let queue = readPendingRepairs(root);
        const saveQueue = (next: CommitRewrite[]): void => {
          queue = next;
          writePendingRepairs(root, queue);
        };
        // Tombstones hold the exact {id, from, to} triples a human rejected, so a later
        // merge re-deriving the identical match does not re-queue it; a different `to`
        // is a new proposal.
        let dropped = readDroppedRepairs(root);
        const saveDropped = (next: DroppedRewrite[]): void => {
          dropped = next;
          writeDroppedRepairs(root, dropped);
        };
        // Review commands act only on the queue that was presented. Validate
        // before pruning or writing either queue file; stale approval is inert.
        if (opts.apply || opts.drop) {
          const reviewed = withoutDropped(queue, dropped);
          const expected = commitRepairReviewHash(reviewed, withheldRewrites(root, reviewed));
          if (!opts.expect || opts.expect !== expected) {
            // A hash was given but what it reviewed is gone: say so. Sending the reviewer
            // to re-review "the current queue" reads as a failure when a second session
            // (or a retry) simply arrived after the entry was settled. Still refused.
            const target = opts.drop ?? opts.only;
            const gone = !!opts.expect && (target ? !reviewed.some((r) => r.id === target) : reviewed.length === 0);
            if (gone) {
              return fail(`repair review is stale: ${target ? `"${target}" is not` : "nothing is"} in the repair queue any more — already applied, dropped or pruned by an earlier run or another session. Nothing changed; run hunch repair-provenance to see the current queue.`);
            }
            return fail("repair review is missing or stale; run hunch repair-provenance and use its --expect hash to review the current queue.");
          }
          if (opts.fromHook) return fail("the post-merge hook may only detect repairs, never approve them.");
        }

        // Sweep: entries whose exact triple is tombstoned. Deleted unconditionally since
        // the triple survives in the tombstone file.
        const activeQueue = withoutDropped(queue, dropped);
        const activeSet = new Set(activeQueue);
        const swept = queue.filter((r) => !activeSet.has(r));
        const onlySwept = !!opts.only && swept.some((r) => r.id === opts.only);
        if (swept.length) {
          saveQueue(activeQueue);
          if (!opts.quiet) console.log(`Swept ${swept.length} already-rejected match${swept.length === 1 ? "" : "es"} from the queue: ${swept.map((r) => r.id).join(", ")}`);
        }
        // Prune: proven-dead entries only (never ones whose decision is merely absent this run).
        // Removed by object identity, not id: a corrupted queue may hold a dead and a live
        // entry sharing an id, and the live sibling must survive.
        const dead = deadRewrites(queue, decisions);
        const onlyPruned = !!opts.only && dead.some((r) => r.id === opts.only);
        if (dead.length) {
          const deadSet = new Set(dead);
          saveQueue(queue.filter((r) => !deadSet.has(r)));
          if (!opts.quiet) console.log(`Pruned ${dead.length} dead queue ${dead.length === 1 ? "entry" : "entries"} (decision moved on, has no commit on record, or was superseded/rejected): ${dead.map((r) => r.id).join(", ")}`);
        }

        const candidates = rangeResolves && !opts.apply && !opts.drop ? mergeRangeChanges(oldRef, newRef, root) : [];
        // Orphaned means HEAD no longer reaches the commit either: a historical
        // --range tip alone would flag every newer, perfectly reachable commit (#450).
        const statusMemo = new Map<string, ReturnType<typeof commitRepairStatusAgainst>>();
        // Only decisions with a recorded patch-id can act on "missing": skip that probe for the rest.
        const taggedShas = new Set(decisions.filter((d) => d.commit && recordedPatchId(d) !== null).map((d) => d.commit!));
        const statusOf = (sha: string) => statusMemo.get(sha) ?? statusMemo.set(sha, commitRepairStatusAgainst(sha, [newRef, "HEAD"], root, { probeMissing: taggedShas.has(sha) })).get(sha)!;
        const orphaned = candidates.length ? orphanedCommitDecisions(decisions, statusOf) : [];
        // The whole history HEAD has, not only the range: the commit that took the work in may be older.
        const tip = !rangeResolves || commitRepairStatusAgainst(newRef, ["HEAD"], root) === "current" ? "HEAD" : newRef;
        const carryMemo = new Map<string, string[] | null>();
        const carrying = (sha: string): string[] | null => {
          if (!carryMemo.has(sha)) carryMemo.set(sha, commitsCarrying(sha, tip, root));
          return carryMemo.get(sha)!;
        };
        const patchIds = orphaned.length ? commitPatchIds([...orphaned.map((d) => d.commit!), ...candidates.map((c) => c.sha)], root) : new Map<string, string>();
        const freshPlan = candidates.length
          ? planCommitRepair(orphaned, candidates, (sha) => patchIds.get(sha) ?? null, (d) => statusOf(d.commit!) === "missing", carrying)
          : { rewrites: [], records: [] };
        // Always persisted (local-only file): a hook-time detection survives for a later human --apply.
        let freshMatches = withoutDropped(freshPlan.rewrites, dropped);
        if (freshMatches.length && (opts.fromHook || !opts.range)) {
          // Settled without a person: the same diff under a new id, or a record that itself came in
          // with the commit. A committed record is left as it is (changing it here would stand in
          // the way of the next checkout); only a match by file names is a question. Someone who only
          // looks must not raise a question the merge has already answered; naming a --range asks for it.
          const tracked = trackedRecords(root, freshMatches.map((r) => r.id));
          const same = (r: CommitRewrite): boolean => {
            const from = patchIds.get(r.from) ?? recordedPatchId(firstFor(decisions, r.id)!);
            return !!from && from === patchIds.get(r.to);
          };
          const inPublic = (id: string): boolean => tracked.has(id) && decisionMemoryHome(store, id) === "public";
          const settled = freshMatches.filter((r) => inPublic(r.id) && (same(r) || recordArrivedIn(root, r.id).startsWith(r.to)));
          const write = opts.fromHook && !store.workingPrivately ? freshMatches.filter((r) => !inPublic(r.id) && same(r)) : [];
          const touched = new Set<MemoryHome>();
          for (const r of write) {
            const d = firstFor(decisions, r.id)!;
            touched.add(decisionMemoryHome(store, r.id));
            store.putWhereItLives("decisions", repairDecisionCommit(d, { rewrites: [r], records: [r.id] }, isCompleteRepo(root) ? patchIds.get(r.to) ?? null : null));
          }
          if (touched.size) pumpMemoryHomes(store, root, touched, `hunch: repair ${write.length} commit reference(s) after a merge`);
          const done = new Set([...settled, ...write]);
          freshMatches = freshMatches.filter((r) => !done.has(r));
        }
        if (freshMatches.length) saveQueue(mergeRewrites(freshMatches, queue));

        // Before 2.5 a match by file names alone was queued. Look at what each entry's commits changed:
        // the preview puts the right commit in, or takes the entry out and says why; an apply that was
        // reviewed before this look writes nothing. The hook leaves it to the next look.
        const sameSha = (a: string, b: string): boolean => a.startsWith(b) || b.startsWith(a);
        const doubts: CommitDoubt[] = [...freshPlan.unsure ?? []];
        const contentAgrees = new Set<CommitRewrite>();
        if (!opts.fromHook && !opts.drop && queue.length) {
          const here = commitsExist(queue.map((r) => r.to), root);
          const ids = commitPatchIds(queue.flatMap((r) => [r.from, r.to]), root);
          const checked = queue.map((r): { was: CommitRewrite; now: CommitRewrite | null } => {
            const d = firstFor(decisions, r.id);
            if (!d || (here && !here.has(r.to))) return { was: r, now: r };
            const from = ids.get(r.from) ?? recordedPatchId(d);
            if (from && from === ids.get(r.to)) return { was: r, now: r };
            const fits = carrying(r.from);
            if (!fits) return { was: r, now: r }; // git can't tell: the preview says so
            const [fit] = fits;
            if (fits.length !== 1 || !fit) {
              if (!doubts.some((x) => x.id === r.id)) doubts.push({ id: r.id, from: r.from, fits });
              return { was: r, now: null };
            }
            const now = sameSha(fit, r.to) ? r : { id: r.id, from: r.from, to: fit };
            contentAgrees.add(now);
            return { was: r, now };
          });
          const wrong = checked.filter((c) => c.now !== c.was);
          if (opts.apply && wrong.some((c) => !opts.only || c.was.id === opts.only)) {
            return fail(`the proposed commit does not carry the change of ${wrong.map((c) => c.was.id).join(", ")}. Nothing changed; run hunch repair-provenance to see the corrected list.`);
          }
          if (!opts.apply && wrong.length) saveQueue(withoutDropped(checked.flatMap((c) => c.now ?? []), dropped));
        }
        if (!opts.quiet && !opts.apply) for (const x of doubts.filter((d) => !opts.only || d.id === opts.only)) {
          console.log(`Not sure about ${x.id} (${x.from}): ${!x.fits ? "git could not compare the commits here" : x.fits.length ? `${x.fits.length} commits carry its change (${x.fits.join(", ")})` : "no commit here carries most of its change"}, so none was picked.`);
        }

        if (opts.drop) {
          const before = queue.length;
          const target = firstFor(queue, opts.drop);
          saveQueue(queue.filter((r) => r !== target));
          if (target) {
            saveDropped(addDropped([{ id: target.id, from: target.from, to: target.to }], dropped));
            // Re-sweep so an identical sibling cannot be applied later in this invocation.
            saveQueue(withoutDropped(queue, dropped));
          }
          if (!opts.quiet) {
            if (queue.length === before && !target) console.log(`Nothing queued or matched for "${opts.drop}" to drop.`);
            else console.log(`Dropped "${opts.drop}" from the queue — the same match won't resurface on its own; a genuinely different candidate for this decision still can.`);
          }
          if (!opts.apply) return;
        }

        // Deliberately before the --only messages.
        if (!queue.length) {
          if (!opts.quiet) console.log(doubts.length ? "Nothing to repair by itself." : "✓ Nothing to repair — no orphaned commit reference matched unambiguously, and nothing queued from an earlier run.");
          return;
        }

        const toApply = opts.only ? queue.filter((r) => r.id === opts.only) : queue;
        if (opts.only && !toApply.length) {
          if (onlySwept) {
            if (!opts.quiet) console.log(`"${opts.only}" was already rejected via --drop — nothing left to do.`);
            return;
          }
          if (onlyPruned) {
            if (!opts.quiet) console.log(`"${opts.only}" was pruned earlier in this run — nothing left to do.`);
            return;
          }
          if (doubts.some((x) => x.id === opts.only)) return;
          if (!opts.fromHook) fail(`no queued or matched entry for "${opts.only}"`);
          return;
        }

        // Apply-ability is computed before the dry-run branch so preview and apply agree.
        const visibleIds = new Set(decisions.map((d) => d.id));
        // A null existence result is fail-open (treated as existing): isGitRepo already
        // passed, so null is a rare timeout, and a bad write is recoverable whereas
        // failing closed would withhold every entry indefinitely.
        const { applicable, withheld } = withheldForUnresolvableTo(toApply, commitsExist(toApply.map((r) => r.to), root));
        const applicableSet = new Set(applicable);
        const withheldSet = new Set(withheld);
        const plan = { rewrites: applicable, records: [...new Set(applicable.map((r) => r.id))] };
        const isChosen = (r: CommitRewrite): boolean => pickRewrite(plan, r.id) === r;
        type StayReason = "invisible" | "withheld" | "duplicate";
        const stayReason = (r: CommitRewrite): StayReason | null =>
          !visibleIds.has(r.id) ? "invisible"
          : withheldSet.has(r) ? "withheld"
          : applicableSet.has(r) && !isChosen(r) ? "duplicate"
          : null;
        const staysQueued = (r: CommitRewrite): boolean => stayReason(r) !== null;

        if (!opts.apply) {
          if (!opts.quiet) {
            const stayingCount = toApply.filter(staysQueued).length;
            console.log(stayingCount > 0
              ? `Would repair ${toApply.length - stayingCount} of ${toApply.length} listed:`
              : `Would repair ${toApply.length} commit reference(s):`);
            // Match strength, so a reviewer can tell an identical change from a
            // file-overlap guess before applying it into shared memory (#450).
            const previewPatchIds = commitPatchIds(toApply.flatMap((r) => [r.from, r.to]), root);
            for (const r of toApply) {
              const reason = stayReason(r);
              // A gc'd/never-fetched `from` has no recomputable patch-id: use the one recorded at capture.
              const recorded = firstFor(decisions, r.id);
              const fromPatch = previewPatchIds.get(r.from) ?? (recorded ? recordedPatchId(recorded) : null);
              const samePatch = !!fromPatch && fromPatch === previewPatchIds.get(r.to);
              const label = reason === "invisible" ? "not visible this run — --apply would leave it queued"
                : reason === "withheld" ? "proposed replacement commit doesn't resolve in this repository — --apply would leave it queued"
                : reason === "duplicate" ? "another queued entry for this same decision would be applied instead — --apply would leave this one queued"
                : samePatch ? "same patch-id: identical change"
                : contentAgrees.has(r) ? "the only commit that carries this change"
                : "file match only — the changes could not be compared; check the diff before applying";
              console.log(`  ${r.id}  ${r.from} → ${r.to}${label ? `  (${label})` : ""}`);
            }
            const reviewHash = commitRepairReviewHash(queue, withheldRewrites(root, queue));
            const only = opts.only ? ` --only ${opts.only}` : "";
            console.log(dim(`\nDry run — no decision was rewritten. Review this queue, then run hunch repair-provenance --apply${only} --expect ${reviewHash}.`));
            for (const id of new Set(toApply.map((r) => r.id))) {
              console.log(dim(`Reject: hunch repair-provenance --drop ${id} --expect ${reviewHash}`));
            }
          }
          return;
        }

        const homes = new Set<MemoryHome>();
        const appliedIds = new Set<string>();
        // Shallow clone: boundary commits get a wrong patch-id, so drop the tag rather than record it.
        const toPatchIds = isCompleteRepo(root) ? commitPatchIds(plan.rewrites.map((r) => r.to), root) : new Map<string, string>();
        for (const d of decisions) {
          const healed = repairDecisionCommit(d, plan, toPatchIds.get(pickRewrite(plan, d.id)?.to ?? "") ?? null);
          if (healed === d) continue;
          const home = decisionMemoryHome(store, d.id);
          store.putWhereItLives("decisions", healed);
          homes.add(home);
          appliedIds.add(d.id);
        }

        // Invisible / unresolvable / beaten-out entries are never deleted just because they
        // were targeted. Identity-keyed checks come first so same-id pairs are handled per entry.
        const resolved = resolvedRewriteIds(applicable, decisions);
        const keep = (r: CommitRewrite): boolean => staysQueued(r) || !resolved.has(r.id);
        saveQueue(queue.filter(keep));

        if (!appliedIds.size) {
          // Counted per entry (not per distinct id), the same way the post-apply
          // "left queued" summary below counts, so two same-id entries read as two.
          const invisibleIds = toApply.filter((r) => stayReason(r) === "invisible").map((r) => r.id);
          const withheldIds = toApply.filter((r) => stayReason(r) === "withheld").map((r) => r.id);
          if (!opts.quiet) {
            if (invisibleIds.length) {
              console.log(`Nothing applied — none of the targeted decision(s) are visible this run (branch checkout, or a private overlay not mounted?): ${invisibleIds.join(", ")}. Left queued for a run where they are — or \`hunch repair-provenance --drop <dec_id>\` if a decision is gone for good.`);
            }
            if (withheldIds.length) {
              const subject = withheldIds.length === 1 ? "an entry whose proposed replacement commit doesn't" : "entries whose proposed replacement commits don't";
              console.log(`${invisibleIds.length ? "Also nothing" : "Nothing"} applied for ${subject} resolve in this repository: ${withheldIds.join(", ")}. Left queued — this won't self-heal on its own; \`hunch repair-provenance --drop <dec_id>\` to reject it.`);
            }
          }
          return;
        }

        store.reindex();
        // Approval never scans: it applies the reviewed queue. Only a range the caller
        // named belongs in the subject — the default ORIG_HEAD..HEAD is whatever merge
        // happened last, usually not the one that produced these entries.
        const rangeLabel = opts.range ? `${oldRef}..${newRef}` : "reviewed queue";
        pumpMemoryHomes(store, root, homes, `hunch: repair ${appliedIds.size} commit reference(s) after squash-merge (${rangeLabel})`);

        if (!opts.quiet) {
          console.log(`✓ Repaired ${appliedIds.size} commit reference(s):`);
          for (const r of applicable) {
            // A losing same-id sibling must not be listed.
            if (appliedIds.has(r.id) && isChosen(r)) console.log(`  ${r.id}  ${r.from} → ${r.to}`);
          }
          const left = toApply.filter(keep);
          const plural = (n: number): string => (n === 1 ? "entry" : "entries");
          const invisibleLeft = left.filter((r) => stayReason(r) === "invisible");
          const withheldLeft = left.filter((r) => stayReason(r) === "withheld");
          const duplicateLeft = left.filter((r) => stayReason(r) === "duplicate");
          if (invisibleLeft.length) {
            console.log(`\n${invisibleLeft.length} ${plural(invisibleLeft.length)} not visible this run, left queued: ${invisibleLeft.map((r) => r.id).join(", ")} — or \`hunch repair-provenance --drop <dec_id>\` if a decision is gone for good.`);
          }
          if (withheldLeft.length) {
            console.log(`\n${withheldLeft.length} ${plural(withheldLeft.length)} left queued — the proposed replacement commit doesn't resolve in this repository: ${withheldLeft.map((r) => r.id).join(", ")} — \`hunch repair-provenance --drop <dec_id>\` to reject it.`);
          }
          if (duplicateLeft.length) {
            // No --drop pointer: drop targets the first match, which is the winner already gone.
            console.log(`\n${duplicateLeft.length} ${plural(duplicateLeft.length)} left queued — a sibling entry for the same decision was applied instead (only the first queued match per decision is ever applied): ${duplicateLeft.map((r) => `${r.id} (${r.to})`).join(", ")}`);
          }
        }
      } catch (err) {
        if (!opts.fromHook) throw err;
      } finally {
        store.close();
      }
    });

  program
    .command("revert-move <sha>")
    .description("Undo one memory commit.")
    .action((sha: string) => {
      const root = findRoot();
      if (!isGitRepo(root)) return fail("not a git repo.");
      if (workingPrivately(personalDir(root))) return fail(SEEN_BY_ALL);
      if (!revertMemoryMove(sha, root)) {
        return fail(`refused to revert ${sha}: require a reachable, non-merge, append-only Hunch JSON/grounding commit and a clean checkout/index; conflicts are aborted. Nothing changed.`);
      }
      console.log(`✓ reverted memory move ${sha} (local; not pushed).`);
    });

  program
    .command("push")
    .description("Push the current branch, memory included.")
    .action(() => {
      const root = findRoot();
      if (!isGitRepo(root)) return fail("not a git repo.");
      if (!pushCurrentBranch(root)) return fail("push failed — no upstream, offline, or nothing to push.");
      console.log("✓ pushed the current branch to its remote.");
    });

  // ---- footprint (how much text Hunch injects into an agent's context) -------
  program
    .command("footprint")
    .description("Show how much text Hunch adds to your assistant's conversation.")
    .option("--json", "emit the report (hunch.footprint/1) as JSON")
    .option("--target <file>", "file to measure the hunch_context result for (default: the file most decisions cite)")
    .action(async (opts: { json?: boolean; target?: string }) => {
      // Lazy: footprint builds the whole MCP server, which a hook process must not load.
      const { measureFootprint } = await import("../core/footprint.js");
      const report = await measureFootprint(findRoot(), { target: opts.target });
      if (opts.json) return console.log(JSON.stringify(report, null, 2));
      const width = Math.max(...report.surfaces.map((s) => s.id.length));
      for (const s of report.surfaces) console.log(`${s.id.padEnd(width)}  ${String(s.chars).padStart(7)}  ~${s.est_tokens}`);
      console.log("\nNot measured in-process:");
      for (const u of report.unmeasured) console.log(`· ${u}`);
      console.log(dim("\nTokens estimated as characters / 4, not a tokenizer."));
    });
}
