#!/usr/bin/env node
/**
 * `hunch` CLI (DESIGN.md §6). Subcommands:
 *   init      scaffold .hunch/, install hook, write .mcp.json + CLAUDE.md + slash cmds
 *   index     parse repo -> symbol/dependency graph + components (no LLM)
 *   backfill  replay git history -> seed decisions (cold-start fix)
 *   sync      commit diff -> Claude/heuristic -> decision write-back (post-commit hook)
 *   query     FTS + graph query over Hunch
 *   why       decisions/bugs/constraints explaining a file/symbol
 *   fragile   ranked fragility report with evidence
 *   record-bug  capture a Bug from a (failing) test
 *   test      run the suite, auto-capture failures as Bugs, resolve fixed ones
 *   mcp       start the MCP server (Claude Code connects here)
 *   doctor    environment diagnostics
 */
import { z } from "zod";
import "./preflight.js"; // MUST stay the first import — Node-version gate before node:sqlite loads
import { chmodSync, existsSync, lstatSync, statSync, readFileSync, readdirSync, readlinkSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, rmdirSync, symlinkSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { leftOutNote, recordWithoutSecrets, takeLeftOut } from "../core/redaction.js";
import { homedir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { join, relative, dirname, basename, resolve, isAbsolute, sep, posix } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { HOOK_LAUNCHER_FILE, hunchPaths, hunchPathsForDir, type HunchPaths, findRoot, toPosixTarget, isDir, realpathNorm, repoRelativeTarget, safeRepoScope } from "../core/paths.js";
import { writeFileAtomic } from "../core/io.js";
import { boundedSpawnSync } from "../core/boundedSpawn.js";
import { looksLikeCorrection, sameRule, CORRECTION_NUDGE, stripHostBlocks } from "../core/correction.js";
import { roleHasHunchTools } from "../core/subagentrole.js";
import { HUNCH_VERSION } from "../core/version.js";
import { registerIntegrationCommands } from "./integrations.js";
import { recordCliTrace } from "./testTrace.js";
import { registerTaskReportCommands } from "./taskReport.js";
import { registerStateCommands } from "./state.js";
import { DEFAULT_CONFIG as SERVE_DEFAULT_CONFIG_FILE, registerServeCommands } from "./serve.js";
import { readServeConfig } from "../serve/config.js";
import { registerRemovedCommands } from "./removed.js";
import { noSuchFile, noSuchFileFor, whyLine } from "../core/whyNothing.js";
import { plainError, plainWords } from "./plainError.js";
import { assistantNames, assistantTroubles, doctorCard, type Trouble } from "./doctorCard.js";
import { answeredAbove, hasMemory, homeCard, many } from "./homeCommand.js";
import { notHereYet, putInOrder } from "./putInOrder.js";
import { runDailyCheck } from "../core/leftovers.js";
import { shortenHelp } from "./seldomUsed.js";
import { registerUpdateCommand } from "./update.js";
import { registerVerifyCommand } from "./verify.js";
import { registerSpecsCommand } from "./specsCommand.js";
import { driftLines } from "../core/driftAdvice.js";
import { registerReviewMemoryCommands } from "./reviewMemory.js";
import { detectInitiator, normalizeInitiator } from "../synthesis/initiator.js";
import { findingsWait, settledLine, settleFindings, settleWaiting, settleWithNextCommit } from "../integrations/findingState.js";
import { docEchoNote } from "../integrations/docEcho.js";
import { gitIgnored, inspectIntegrations, formatIntegrationHealth, integrationHealthFails, integrationSessionWarning, newerHere, newerLine } from "../integrations/health.js";
import { publishedStatus, type PublishedStatus } from "../integrations/registry.js";
import { KeptRecords } from "../store/keptRecords.js";
import { cameAlong, committedAt, HunchStore, PRIVATE_IN_TEAM } from "../store/hunchStore.js";
import { JsonStore } from "../store/jsonStore.js";
import { selectEmbedder } from "../store/embedder.js";
import { assertCompleteRepoScan, assertParserReads, describeUnreadLanguages, indexRepo, LanguageUnreadableError, mergeScannedEdges, scanRepo } from "../extractors/indexer.js";
// Importing this module is free (the addon load is a function call, not a
// top-level side effect); only `doctor` below actually calls the loader.
import { isParserLoadError, loadNativeTreeSitter } from "../extractors/nativeTreeSitter.js";
import { syncCommit, recordFailure, captureTestRun, testCaptureSummary, type SyncResult } from "../synthesis/synthesize.js";
import { rangeCommits as syncRangeCommits, syncRange } from "../synthesis/syncrange.js";
import { learnRewrites, madeTogether } from "../extractors/rewrites.js";
import { recordArrivedIn, settleLandings, trackedRecords } from "../extractors/landing.js";
import { markCaptured, missedCommits } from "../synthesis/catchup.js";
import { parseTestReport } from "../extractors/testreport.js";
import {
  readSynthesisPreference,
  resolveSynthesisProvider,
  selectProvider,
  SYNTH_PREFERENCES,
  writeSynthesisPreference,
  normalizeProviderName,
  extractJson,
  type SynthPreference,
} from "../synthesis/provider.js";
import { hasRemote, isGitRepo, isGitRepoRoot, parallelLastChange, sameGitPublication, sameRemoteUrl, canonicalRemoteUrl, repositoryUsesRemote, headSha, isolatedHeadSha, logSince, lastChangeDate, checkFreshnessRevision, teamPullIsFresh, firstCommitForFile, fileAtRef, stagedFiles, workingFiles, commitFiles, asOfDate, stagedGateDiff, workingGateDiff, commitGateDiff, rangeFiles, rangeFilesOrNull, rangeGateDiff, rangeCommits, revExists, revParse, sameFilesystemEntry, commitAndPushHunch, pullHunchStatus, pullHunchStatusDetailed, describePullFailure, syncExistingHunch, unpushedMemory, gitUntrackCached, gitTrackedPaths, gitCommonDir, checkoutCommonDir, separateGitDirCandidate, separateGitDirLink, hooksDir, isLinkedWorktree, mainWorktreeRoot, gitMemoryLog, memoryMoveDiff, revertMemoryMove, pushCurrentBranch, commitRepairStatusAgainst, commitPatchIds, isCompleteRepo, mergeRangeChanges, commitsExist, worktreePaths, type HunchPullStatus, type HunchPullFailureDetail, foreignRepoEnv, readGate, type GateSource, type GateDiff } from "../extractors/git.js";
import { runbookDraft } from "../core/runbookDraft.js";
import { parseMemoryLog, type MemoryMove } from "../core/memorylog.js";
import { memoryFor, type MemoryFor } from "../extractors/featurelog.js";
import { footing, planRepair, repairAffected, repairDecision, repairConstraint, type RepairPlan } from "../core/repair.js";
import { commitMoves, followMoves, movedWhole, rulesWithoutFiles, stagedMoves, under, type Moves } from "../extractors/moves.js";
import { orphanedCommitDecisions, planCommitRepair, recordedPatchId, repairDecisionCommit, pickRewrite, commitRepairReviewHash, mergeRewrites, firstFor, deadRewrites, resolvedRewriteIds, withoutDropped, addDropped, withheldForUnresolvableTo, type CommitRewrite, type DroppedRewrite } from "../core/commitrepair.js";
import { readPendingRepairs, writePendingRepairs, readDroppedRepairs, writeDroppedRepairs, withheldRewrites } from "../core/repairqueue.js";
import { planPolicyRepair, repairPolicySpec, type PolicyBindingRewrite } from "../constitution/repairPolicies.js";
import { ELSEWHERE, memoryElsewhere, writeTeamConfig, migrateCommand, unconnectedTeam, UNCONNECTED_LINE, ensureTeamOverlay, readTeamConfig, isTeamStoreTrusted, teamWiringConsented, trustTeamStore, teamTrustFile, untrustedTeamStoreMessage, safeGitUrl, safeTeamRef, overlayMatchesTeamRemote, advertisedTeamRemoteContract, boundedTeamGitEnv, cloneValidatedTeamOverlay, explicitTeamRemoteContract, teamRemoteContract } from "../integrations/team.js";
import { runbookId, decisionId } from "../core/ids.js";
import { deriveForbids, effectiveForbids } from "../core/constraintmatch.js";
import type { EntityFor, Runbook } from "../core/types.js";
import { EXIT_PERSON_REQUIRED, requirePerson, personTokenVerified, personTokenHome, initPersonToken, takePersonToken } from "../core/personGate.js";
import { replacedRules, appendRuleLog, displayId, finishReplaceHint, pendingReplaces, challengeRule, clearChallenge, currentRunContext, replaceRule, ruleDetail, ruleView } from "../core/lifecycle.js";
import { extractInlineIntent } from "../extractors/comments.js";
import { parseDocRules, planDocRules, docRulePlanIsDirty, withoutMarkedRules, recordedDocRuleKey, recordedDocRuleSource, recordedDocRuleHash, docRuleHash, type DocRule, type DocRuleIssue } from "../extractors/docRules.js";
import { currentBranch, gitUserName, hasOwnChanges, hunchDirHasChanges, trackedFiles } from "../extractors/git.js";
import { createRepoFileReader } from "../core/safeRepoFile.js";
import { proposalPrompt, validateProposals, readProposalQueue, writeProposalQueue, enqueueProposals, acceptProposal, type DocRuleProposal } from "../core/docRuleProposals.js";
import { KEEP_OUT, NOT_CHECKED, showsOverlayMemory } from "../integrations/keepOut.js";
import { decisionChangeText, renderComment, renderText, renderMarkdown, renderSarif, renderImpact, reportFailsStrict, type CheckReport, type SarifExtras, capMarkdown, reportIsClean } from "../core/checkreport.js";
import { dependencyNote, missingScopeNote, patternProblem, scopeProblem, splitGlobs } from "../core/ruleInput.js";
import { partitionReview, isReviewDraft, READY_MIN_GROUNDED, type ReviewItem } from "../core/reviewqueue.js";
import { installPostCommitHook, installPreCommitHook, installPostMergeHook, installPostCheckoutHook, hookStatus, hookReport, preCommitFoldMissing, machineHooksLine, strictGuardSoftened, hookInvocationLines, formatHookInstall, sharedHooksNote, type HookInstall } from "../integrations/hooks.js";
import { ensureSharedOverlayPointer } from "../integrations/worktree.js";
import { branchHasHunch, isSetUpHere } from "../integrations/setUpHere.js";
import { gitFootprint, localIndexBlocker, makeIndexLocal, refreshLocalIndex, useNextCommit } from "../integrations/gitFootprint.js";
import { graphRetryHeld, noteGraphFailure, withGraphNote } from "../core/graphStatus.js";
import { registerMilestoneCommand } from "./milestoneCommand.js";
import { footprintAdvice, registerQuietCommand } from "./quietCommand.js";
import { registerWorkCommand, workLine } from "./workCommand.js";
import { registerThoughtsCommand } from "./thoughtsCommand.js";
import { thinkingBehind } from "../integrations/thinking.js";
import { registerSignoffCommand } from "./signoffCommand.js";
import { pendingSignoffs } from "../integrations/signoffSession.js";
import { mayCompileCorrection } from "../constitution/correctionPolicyMaterializer.js";
import { flushCapture, flushMemoryHome, flushMemoryHomes, pinSharedRemote, sharedRemoteFor, holdsOnDefaultBranch, heldNotice, inNextCommitMode, recordHeldCaptures, reconcileHeldCaptures, commitsSomething, foldHeldCaptures, foldsMemory, stowWaiting, type MemoryHome } from "../integrations/sync.js";
import { installMergeDriver } from "../integrations/mergeDriver.js";
import { ensureGitignore, ignoreHunchMemory, publishHunchMemory, HUNCH_MEMORY_DIRS, upgradeManagedGitignore, describeGitignoreUpgrade, memoryIgnoreRule, memoryIsUnpublished, describeMemoryIgnoreRule, policyNotCommitted, describePolicyNotCommitted } from "../integrations/gitignore.js";
import { writeCiWorkflow } from "../integrations/ciAction.js";
import { keepOutOfNpm, npmMemoryLine } from "../integrations/npmPackage.js";
import { learnStatedReasons } from "../integrations/statedReasons.js";
import { replacedHistoryNote } from "../integrations/replacedHistory.js";
import { bringRuleFiles } from "../integrations/historyNews.js";
import { applyUninstall, formatUninstallPlan, isOptedOut, OPT_OUT_FILE, optOutMarkerAt, optOutMessage, planUninstall, uninstallObstacle, uninstallSummary } from "../integrations/uninstall.js";
import { claudeImportsAgents, memoryKeptElsewhere, updateClaudeMd, renderHunchSectionAs, HUNCH_START } from "../integrations/claudemd.js";
import { HOOK_REMINDER } from "../core/hookText.js";
import { classifyGroundingBlock, groundingVariant, describeGroundingFreshness } from "../core/groundingLag.js";
import { mergeGroundingFile } from "../core/groundingMerge.js";
import { writeMcpJson, writeSlashCommands, installClaudeHooks } from "../integrations/scaffold.js";
import { claudeAgentHookCommand } from "../integrations/hookLauncher.js";
import { scaffoldProviders, detectAssistants, hasClaudeCode, PROVIDER_ASSISTANTS, regenerateGrounding, refreshExistingGrounding, refreshCommittableGrounding, groundingRefreshSuppressed, writeKeepingCounts, takeGroundingSkipNotice, GROUNDING_DOC_PATHS } from "../integrations/providers.js";
import { refreshGroundingAfterMove, type GroundingMoveRefresh } from "../integrations/movedRecords.js";
import { healClaudeConfigCaseSplit } from "../integrations/claudeConfig.js";
import { formatContext, ruleStateTag, formatSearchHit, formatStructure } from "../core/format.js";
import { isLocked } from "../store/db.js";
import { isStateKind, renderStateLine, stateSupplements, type StateRecord } from "../core/stateDelivery.js";
import { taskSelectionSupplements } from "../core/taskDelivery.js";
import { buildTaskRankingQuery } from "../core/taskQuery.js";
import { rankingStatusLine, resolveTaskRankingMode } from "../core/taskRankingMode.js";
import { buildDeliveryEnvelope, deliveryDedupeInput, DELIVERY_PROFILES, type DeliveryProfile } from "../core/delivery.js";
import { deriveChangeIdentity } from "../core/changeIdentity.js";
import { deriveChangeProof } from "../core/changeProof.js";
import { discoverProjectDna, evaluateProjectDnaMatch, type ProjectDnaArtifact } from "../core/projectDna.js";
import { diffProjectDna } from "../core/projectDnaDelta.js";
import { projectDnaDeliverySupplement } from "../core/projectDnaDelivery.js";
import { HOOK_SWITCH_ENV, HOOK_SWITCH_NAMES, hookSwitch, ignoredHookSwitchValues, hookConfigProblems, parseHookSwitch, type HookSwitchName } from "../core/hookSwitches.js";
import { configNeeds, readConfig, savingStopped, indexIsLocal, readAutoCommitPolicy, readSharedConfig, firmnessHere, writeFirmnessHere, writeConfig, writeHookSwitchConfig, parseConfigText, FIRMNESS_LEVELS, isFirmness, type Firmness, workspacesConfig, memoryPolicy, memoryPolicyProblem, memoryConfigTextProblem, type HunchConfig } from "../core/config.js";
import { readRepoProfile, resolveRepoProfile, removeRepoProfile, repoIdForgetConflict, repoProfileKey, repoIdOf, ensureRepoId, writeRepoProfileOrWarn, repoProfileFile } from "../core/repoProfile.js";
import { moveCameBack, moveToOverlay } from "../integrations/homePolicy.js";
import { outwardLinks, unlinkHint } from "../core/worktreeHazards.js";
import { findStrays, importStrays } from "../store/strays.js";
import { loadOrCreateMachine, setMachineLabel, machineFile, labelLeaksIdentity } from "../core/machine.js";
import { worktreeRows, branchRows, publicWorkspaceRemovalRecipe } from "../core/workspace.js";
import { scanWorktreesAsync } from "../extractors/siblingWorktrees.js";
import { workspaceLedgerView, localChangeRows, recordWorkspaceSnapshot, renderWorktreeTable, renderBranchTable, workspaceSummaryLine, prunePlanFor, renderPrunePlan, applyPrune, confirmPrune, pruneConfirmQuestion } from "../integrations/workspaceLedger.js";
import { blockingInScope, vetoInScope, proposedEditLines, type BlockingHit } from "../core/hookpolicy.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { appendEvent, readEvents } from "../core/events.js";
import { computeStats, formatStats } from "../core/stats.js";
import { clearTaskSelection, injectionMode, loadTaskSelection, resetSessionInjections, saveTaskSelection, taskSelectionEnabled } from "../core/hookcache.js";
import { isBareFollowUp, isFilterableSelectionId, liveSelectionRecords, promptPaths, selectForTask } from "../core/taskSelection.js";
import { recordServed, servedSummary } from "../core/served.js";
import { readTaskReport, recordTaskDelivery, reportActivity, reportHash, reportPresentationEnabled, unseenLessons } from "../core/taskReport.js";
import { snapshotDeliveredRecords } from "../core/taskReportEvidence.js";
import { renderRecalledLine } from "../core/taskReportRender.js";
import { closeHookTask, hookReportTaskId, isNotificationPrompt, nativeHookCwd, settleHookSession, startHookReport, stopHookReport, observeHookDenial } from "../core/taskReportHook.js";
import { persistTaskRecord } from "../core/taskRecord.js";
import { recordHookObservation } from "../core/hookObservations.js";
import { contextHookOutput, deliversCommandOutcome, deliversPromptEvent, denyHookOutput, hookProvider, normalizeHookEvent, stopHookOutput, type HookProvider, type HunchHookEvent, type HunchHookInput, type HunchToolInput } from "../core/agenthook.js";
import {
  PIPELINE_LOOP,
  armExecutionObligations,
  beforeEditProbeVerdict,
  compileExecutableProbes,
  environmentExecutableProbes,
  environmentExecutionObligations,
  executionObligationBrief,
  isProductPath,
  loadPipelineState,
  onCommand,
  onEdit,
  onPrompt,
  onSkill,
  pipelineEnabled,
  proofCheckpoint,
  savePipelineState,
  stopVerdict,
  unverifiedNag,
} from "../core/pipeline.js";
import { recallFailures, type FailureRecall } from "../core/failureRecall.js";
import { draftDuplicateOf, isAcceptedDuplicateAnchor, mayReplace, takesRejected } from "../core/dupdetect.js";
import { planAutoReview, planMutations, type AutoReviewPlan, type AutoReviewEntry } from "../core/autoreview.js";
import { scanDecision, injectionReason } from "../core/injectionScan.js";
import type { RelevanceVerdict, ExistingDecisionRef } from "../synthesis/provider.js";
import { loadGoldenSet, evaluateRetrieval, evaluateTraversalLift } from "../eval/harness.js";
import { loadGuardCases, evalGuards, generateGuardCases } from "../eval/guards.js";
import { loadGroundingCases, evaluateGroundingSelection } from "../eval/grounding.js";
import { DRIFT_KINDS, computeDrift, docsLeftBehind } from "../core/drift.js";
import { renderCompilerScorecard, scoreCompilerCaseBank } from "../constitution/scorecard.js";
import { generateWiki, wikiIsHere, wikiStatus, wikiPrompt, publicHome, privateHome, readWikiManifestAt, nowData, unconfirmedRoadmapMarker, type WikiPack } from "../wiki/wiki.js";
import { adoptProsePrompt } from "../wiki/adopt.js";
import { canReplace, topicCollisions, isInForce, liveForTopic } from "../core/topics.js";
import { kindOfId, editRecord, linkRecord, removeRecord, restoreRecord, unsign, type EditResult, type MemoryKind, type MemoryRecord } from "../core/memoryEdit.js";
import { NEW_KINDS, isNewKind, newRecord } from "../core/memoryNew.js";
import { ADR_DIR_CANDIDATES, ADR_FILE_RE, looksLikeAdr, mapAdrCorpus } from "../extractors/adrImport.js";
import { confirmCommand, countersignConstraint, countersignDecision, planBatchConfirm, resign } from "../core/countersign.js";
import { LOCK_KINDS, LOCKS_FILE, fileSha, lockFor, lockablePath, readLocks, removeLock, setLock, verifyLocks, type LockKind } from "../core/locks.js";
import { createInterface } from "node:readline/promises";
import { DEFAULT_HLD_EXPORT, answerQuestion as answerHldQuestion, approvalState as hldApprovalState, approveDraft as approveHldDraft, canonicalSource as hldCanonicalSource, draftPath as hldDraftPath, exportState as hldExportState, importHld, isHunchPath, reimportBlock as hldReimportBlock, listDrafts as listHldDrafts, nextQuestion as nextHldQuestion, openCount as hldOpenCount, readDraft as readHldDraft, sourceSha as hldSourceSha, writeDraft as writeHldDraft, type HldDraft, type HldQuestion, externalAnswersNote as externalHldAnswersNote, moveDraftsToOverlay as moveHldDraftsToOverlay } from "../core/hld.js";
import { dropChat } from "../core/chatNotes.js";
import { allDesigns, designHome } from "../store/designHome.js";
import { guardHome, SEEN_BY_ALL } from "../store/privateGate.js";
import { personalDir, workingPrivately } from "../store/personalHome.js";
import { applyImportedAdrReview, carryImportedAdrReview, importedAdrReviewHash, importedAdrSourceHash, isImportedAdrDecision, pendingImportedAdrReviews } from "../core/importReview.js";
import { exportMadrCorpus, isRegenerableMadr } from "../integrations/madrExport.js";
import { claimMemory, memoryFits } from "../integrations/memoryOwner.js";
import { refreshExportsAfterMove, renderPublicHld } from "../integrations/generatedExports.js";
import { buildMadrManifest, writeMadrManifest, refreshMadrCorpus } from "../integrations/madrManifest.js";
import { actionableEscalations, escalationHeadline } from "../core/escalations.js";
import { openQuestions } from "./openQuestions.js";
import { parseDocAnchors, renderDocGrounding } from "../core/docanchors.js";
import { inEveryFolder, pathMatchesGlob } from "../core/glob.js";
import { listUnread, notIndexed, unreadLanguages } from "../extractors/unread.js";
import { refreshShellBaseline, shellWrittenFiles } from "../core/shellwrites.js";
import { compareCandidates } from "../core/compare.js";
import { compareCodeUnits } from "../core/canonicalOrder.js";
import {
  MAX_LANDSCAPE_REFRESH_REVISIONS,
  planLandscapeAdoption,
} from "../core/landscapeAdoption.js";
import { discoverRepositoryLandscape } from "../extractors/landscapeDiscovery.js";
import { judgeDecisionFiles } from "../core/ruleChanges.js";
import { checkConformance } from "../core/conformance.js";
import { basePolicies } from "../constitution/basePolicies.js";
import { ConstitutionService, policyEvaluationEnvelope, type PolicyEvaluationSet } from "../constitution/service.js";
import { renderPolicyEvaluations } from "../constitution/renderEvaluations.js";
import { sourceGraphSnapshot } from "../constitution/evaluator.js";
import { renderProofCard } from "../constitution/card.js";
import { movePolicyArtifactsToPrivate } from "../constitution/repository.js";
import { HistoryDispositionClassificationSchema } from "../constitution/schema.js";
import { G2_RUNBOOK_CATEGORIES, type CompileG2PlanInput } from "../constitution/g2.js";
import type { CompileExperimentPreregistrationInput, CompileG3PlanInput } from "../constitution/g3.js";
import { subscriptionCliVersion } from "../constitution/experimentRunner.js";
import type { CompileExperimentCaseBankInput } from "../constitution/experiment.js";
import { knownRepoDeps } from "../synthesis/tripwires.js";
import { armTripwires, isEmpty, tripwiresOf, uncheckable, watchLines } from "../core/tripwires.js";
import { constraintId } from "../core/ids.js";
import type { Constraint, Decision, EntityKind, Finding } from "../core/types.js";
import { readManifest, writeManifest, SCHEMA_VERSION } from "../core/migrate.js";
import { mergeHunchJson } from "../store/merge.js";
import { CHANGES_DIR, ledgerFile } from "../store/changeLedger.js";
import { verifyReplay } from "../store/replay.js";
import { partitionOf, stateHomeFor } from "../store/stateBinding.js";
import { scopePath } from "../core/stateContract.js";
import { movePublicMemoryToPrivate } from "../store/privateMigrate.js";
import { ENTITY_KINDS } from "../core/types.js";
import { formatWhyRecord, WHY_RECORD_ID } from "../core/whyRecord.js";
import { bareTitle, isDisputed, standing } from "../core/standing.js";
import { mendLeftConflicts } from "../integrations/leftConflicts.js";
import { isPrivateHere, reviewJson, whyJson } from "./jsonViews.js";
import { planCompaction } from "../store/compact.js";
import { repairDecisionReference } from "../core/refrepair.js";
import { resolveInvocation, dim, synthesisStatusLines, maybeWarnOllamaContext } from "./invocation.js";
import { formatUpdateNotice, isNewerVersion, scheduleUpdateCheck, shouldCheckForUpdate } from "../core/updatecheck.js";
import { bringLeftOut, foldersLeftOut, leftOutLine } from "../integrations/sparse.js";
import { askNestedToo, readPathsFromHere } from "./callerPaths.js";
import { runHookCommand } from "./hookCommand.js";
import { openTeamStore, clearTrackedStore, trackedStore, type TeamStoreOptions, teamRefresh } from "./teamStore.js";
import { markerFor } from "./optOutGate.js";

takePersonToken(); // hold the token in memory and keep it out of every child process environment
const program = new Command();
program.name("hunch").description("Hunch — engineering memory and a deterministic Change Gate for AI-assisted codebases.").version(HUNCH_VERSION);
program.option("--initiator <name>", "bind agent launches to the originating CLI (Claude, Codex, Kimi, or a configured adapter)")
  .option("--cli-config <file>", "explicit local CLI adapter configuration")
  .hook("preAction", (_rootCommand, actionCommand) => {
    // First, before any later preAction hook can exit (the opt-out gate).
    recordCliTrace(actionCommand);
    const options = actionCommand.optsWithGlobals();
    // A mistyped number is refused by name; falling back to a default would answer another question.
    for (const o of actionCommand.options) {
      const value: unknown = options[o.attributeName()];
      if (typeof value === "string" && /<(?:n|count|days|seconds|limit|rate|fraction)>$/.test(o.flags) && !(value.trim() && Number(value) >= 0 && Number.isFinite(Number(value)))) {
        throw new Error(`${o.long} must be a number, 0 or more (got "${value}")`);
      }
    }
    // One CLI invocation has one origin. MCP uses request-local AsyncLocalStorage instead.
    if (options.initiator) process.env.HUNCH_INITIATOR = normalizeInitiator(options.initiator);
    else if (actionCommand.name() === "hook") {
      process.env.HUNCH_INITIATOR = ["claude", "cursor"].includes(options.provider)
        ? normalizeInitiator(options.provider) : "unknown";
    }
    else {
      const origin = detectInitiator();
      if (origin.provider) process.env.HUNCH_INITIATOR = origin.provider;
      else if (origin.source === "ambiguous") process.env.HUNCH_INITIATOR = "unknown";
    }
    if (options.cliConfig) process.env.HUNCH_CLI_CONFIG = options.cliConfig;
  });
registerIntegrationCommands(program, () => {
  const { store, root } = storeFor();
  try { return refreshExistingGrounding(root, store, { asked: true }); } finally { store.close(); }
});
registerTaskReportCommands(program, () => { const { store, root } = storeFor(); return { store, root }; });
registerServeCommands(program);
registerRemovedCommands(program);
registerStateCommands(program);
registerUpdateCommand(program);
registerQuietCommand(program);
registerWorkCommand(program);
registerMilestoneCommand(program);
registerSignoffCommand(program);
registerThoughtsCommand(program, storeFor);
registerVerifyCommand(program);
registerSpecsCommand(program);
registerReviewMemoryCommands(program, (records, repository, privateOnly) => {
  const { store, root } = storeFor();
  if (!repositoryUsesRemote(root, `https://github.com/${repository}.git`)) {
    throw new Error("review packet repository does not match this checkout's remotes");
  }
  store.refusePrivateInTeam(privateOnly);
  const home = store.captureHome(!!privateOnly, "constraints");
  // Preflight the whole batch. A repeated import must never revive a retired rule,
  // replace a countersigned constraint, or change its scope/evidence silently.
  for (const record of records) {
    if (!existsSync(join(root, record.scope[0]!))) throw new Error(`review scope ${record.scope[0]} no longer exists; review the current code before capturing this rule`);
    const existing = store.recs("constraints").find(r => r.id === record.id);
    if (existing) throw new Error(`constraint ${record.id} already exists; use the existing correction review flow to change it`);
  }
  // Without a verified person the captured rules are drafts: they warn but never block until approved.
  const byPerson = personTokenVerified();
  const written = records.map((record) => byPerson ? record : { ...record, status: "draft" as const });
  for (const record of written) store.putCapture("constraints", record, privateOnly);
  store.reindex();
  if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
  pumpMemoryHome(store, root, home, `hunch: capture ${records.length} sourced review rule(s)`);
  return written;
}, (repository, privateOnly) => {
  const { store, root } = storeFor();
  if (!repositoryUsesRemote(root, `https://github.com/${repository}.git`)) {
    throw new Error("review repository does not match this checkout's remotes");
  }
  store.refusePrivateInTeam(privateOnly);
  if (privateOnly !== undefined && store.captureHome(!!privateOnly, "constraints") === "private" && !store.privateDir && !store.keepsPersonal("constraints")) {
    throw new Error("--private requires a configured private overlay");
  }
  // A public artifact must never be model-derived from private overlay statements.
  return { root, existing: store.captureHome(!!privateOnly, "constraints") === "private"
    ? store.recs("constraints") : store.json.loadAll("constraints") };
});

// Opt-out gate (#449): a repository `hunch uninstall` opted out stays out. Setup
// and every other command refuse; the commands a leftover git or agent hook may
// still call exit 0 so they never break the user's commit, merge or agent turn
// (`hook` silently: its stdout is the agent's context). The merge drivers still
// run: a leftover driver that exits without writing %A would let git drop `theirs`.
const OPT_OUT_ALLOWED = new Set(["uninstall", "doctor", "help", "merge-driver", "merge-driver-grounding"]);
const OPT_OUT_QUIET = new Set(["hook", "sync", "check", "grounding", "repair-provenance", "workspaces", "team-refresh"]);
/** Locations a command writes to (#488), keyed by command path: an opted-out repository
 *  must never receive them, so their repository is gated IN ADDITION to the cwd's.
 *  `base` is what the command itself resolves a relative value against: the cwd's
 *  repository root (`findRoot`), Git's top level (`verify`), or the cwd; `join` marks a
 *  command that joins the value onto that base even when absolute (`export-adr`).
 *  `checkout` marks a command that also writes into the MAIN checkout (the overlay
 *  anchor) and the git common dir (the shared-overlay pointer, the shared git hooks),
 *  so both are gated; with no target (`init`) only those are. */
const OPT_OUT_OUTPUTS: Record<string, { arg?: number; option?: string; base: "root" | "toplevel" | "cwd"; join?: boolean; checkout?: boolean }> = {
  "init": { base: "root", checkout: true },
  "private": { arg: 0, base: "root", checkout: true },
  "shared": { arg: 0, base: "root", checkout: true },
  "worktree": { arg: 0, base: "root", checkout: true },
  "export-adr": { arg: 0, base: "root", join: true },
  "review-memory auto": { option: "output", base: "cwd" },
  "verify": { option: "map", base: "toplevel" },
  "check": { option: "comment", base: "cwd" },
};

/** Where `hunch private`/`shared` anchor the default overlay store: the MAIN worktree
 *  root, shared by the write and the opt-out gate so they cannot diverge. */
function overlayAnchor(root: string): string {
  return mainWorktreeRoot(root);
}

/** Git's top level for the cwd, as `hunch verify` resolves it; findRoot() outside Git. */
function gitToplevel(): string {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim() || findRoot();
  } catch { return findRoot(); }
}

/** Every location whose repository the opt-out gate judges for this invocation (#458,
 *  #488). A `--root` or a `serve` config names the repository the command acts on, so
 *  it REPLACES the cwd; `serve` also gates every partition root its config names (an
 *  unreadable config gates its directory only; the command itself then fails). An
 *  output location only ADDS to the cwd. */
function optOutTargets(top: Command, action: Command): { targets: string[]; outputs: string[]; cwd: boolean } {
  const path: string[] = [];
  for (let c: Command | null = action; c && c !== program; c = c.parent) path.unshift(c.name());
  const given = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
  const actionOpts = action.opts() as Record<string, unknown>;
  const targets: string[] = [];
  let cwd = true;
  if (given(actionOpts.root)) { targets.push(resolve(actionOpts.root)); cwd = false; }
  if (top.name() === "serve" && (path[1] === "init" || cwd)) {
    // `serve` and `serve init` both take --config; the command reads the parent's first.
    const configOpt = (top.opts() as { config?: unknown }).config ?? actionOpts.config;
    const configFile = resolve(given(configOpt) ? configOpt : SERVE_DEFAULT_CONFIG_FILE);
    targets.push(dirname(configFile));
    if (cwd) {
      try { for (const p of readServeConfig(configFile).partitions) targets.push(p.root); } catch { /* the command reports it */ }
    }
    cwd = false;
  }
  // Output locations follow the cwd rule: a marker gates them only inside a repository,
  // never from a non-repository ancestor (bare / --separate-git-dir common dirs included).
  const outputs: string[] = [];
  const out = OPT_OUT_OUTPUTS[path.join(" ")];
  if (out) {
    const value: unknown = out.option !== undefined ? actionOpts[out.option] : action.processedArgs[out.arg ?? 0];
    if (given(value)) {
      const base = out.base === "root" ? findRoot() : out.base === "toplevel" ? gitToplevel() : process.cwd();
      // `join`: the path the command writes, plus the absolute path the user named.
      if (out.join) outputs.push(join(base, toPosixTarget(value)));
      outputs.push(resolve(base, value));
    }
    if (out.checkout) {
      const root = findRoot();
      const common = gitCommonDir(root);
      // Only a real linked worktree shares a common dir with a main checkout; a submodule's
      // common dir (super/.git/modules/x) must not pull the superproject's marker in.
      if (common && mainWorktreeRoot(root) !== root) outputs.push(overlayAnchor(root), resolve(root, common));
    }
  }
  return { targets, outputs, cwd };
}

program.hook("preAction", (_thisCommand, actionCommand) => {
  let top = actionCommand;
  while (top.parent && top.parent !== program) top = top.parent;
  const name = top.name();
  if (OPT_OUT_ALLOWED.has(name)) return;
  // Gate the repository each location acts on (#458, #488): its real path is walked up
  // through its ancestors to its repository, past any nested `.hunch` store (fail
  // closed, so a cwd inside a nested store is gated too), and the refusal names the
  // marker that actually gates it.
  const { targets, outputs, cwd } = optOutTargets(top, actionCommand);
  // Typing `hunch init` in the project that said no is a yes: init itself takes the no back.
  const own = join(realpathNorm(findRoot()), OPT_OUT_FILE);
  let marker = cwd ? markerFor(process.cwd()) : null;
  if (name === "init" && marker && realpathNorm(marker) === realpathNorm(own)) marker = null;
  for (const target of targets) {
    if (marker) break;
    marker = optOutMarkerAt(realpathNorm(target));
  }
  for (const target of outputs) {
    if (marker) break;
    marker = markerFor(target);
  }
  if (!marker) return;
  // A colleague removed Hunch and this clone still has its git hooks (git sets GIT_INDEX_FILE for a
  // commit's hook): the person committing did nothing to be told about. `hunch doctor` lists them.
  const fromCommit = !!process.env.GIT_INDEX_FILE && OPT_OUT_QUIET.has(name);
  if (name !== "hook" && !fromCommit) console.error(optOutMessage(marker));
  process.exit(OPT_OUT_QUIET.has(name) ? 0 : 1);
});

// Git runs a hook on every branch of the clone, and with a machine-wide core.hooksPath in every
// repository. The hook files check this themselves (hooks.ts); this covers files written by an
// earlier release and snippets pasted into a hook manager.
program.hook("preAction", (_thisCommand, action) => {
  const opts = action.opts() as { fromHook?: boolean; staged?: boolean; stow?: boolean };
  const name = action.parent && action.parent !== program ? `${action.parent.name()} ${action.name()}` : action.name();
  const byGit = !!opts.fromHook || (name === "fold-held" && !opts.stow)
    || (process.env.HUNCH_SYNC === "1" && (name === "grounding" || name === "workspaces snapshot"))
    || (!!process.env.GIT_INDEX_FILE && name === "check" && !!opts.staged);
  if (byGit && !isSetUpHere(findRoot())) process.exit(0);
});

// `--public-only` on any command: only this repository's committed records, whatever this machine has.
let publicOnly = false;
program.hook("preAction", (_thisCommand, actionCommand) => { publicOnly = !!(actionCommand.opts() as { publicOnly?: boolean }).publicOnly; });

// While this clone works privately nothing others can read may change (store/privateGate.ts). A
// command that opens no store writes too (locks, setup), so the folder is guarded here already.
program.hook("preAction", () => {
  const root = findRoot();
  try { guardHome(hunchPaths(root).hunch, personalDir(root), "code"); } catch { /* the command reports what is wrong with the folder */ }
});

// A path is read from the folder it was typed in.
program.hook("preAction", (_thisCommand, actionCommand) => readPathsFromHere(actionCommand));
program.hook("postAction", (_thisCommand, actionCommand) => askNestedToo(actionCommand));

// What a sparse checkout leaves out is not "no memory": setting up brings it in, and nothing else is written over it.
program.hook("preAction", (_thisCommand, actionCommand) => {
  const name = actionCommand.name();
  if (["hook", "mcp"].includes(name)) return;
  const root = findRoot(), folders = foldersLeftOut(root);
  if (!folders.length) return;
  if (name === "init" && bringLeftOut(root, folders)) return console.log(`✓ Your sparse checkout left out this project's memory. Added to it: ${folders.join(", ")}`);
  if (OPT_OUT_QUIET.has(name) && process.env.GIT_INDEX_FILE) process.exit(0);
  console.error(leftOutLine(root));
  if (!["doctor", "uninstall", "update", "verify"].includes(name)) process.exit(1);
});

/** Commands about a change in Git or the memory of a Git project. Elsewhere an empty answer would look like a pass. */
const NEEDS_GIT = new Set(["check", "veto", "impact", "conform", "shared", "private"]);
/** Commands that answer from the memory. */
const READS_MEMORY = new Set(["check", "veto", "impact", "why", "query", "context", "now", "log", "timeline", "fragile", "stats", "rules", "rule", "findings", "thoughts", "status", "drift", "stale", "escalations", "signoff", "review", "conform", "locks", "hld", "served", "ci"]);
program.hook("preAction", (_thisCommand, actionCommand) => {
  let top = actionCommand;
  while (top.parent && top.parent !== program) top = top.parent;
  const name = top.name(), root = findRoot();
  if (NEEDS_GIT.has(name) && !existsSync(join(root, ".git")) && !isGitRepo(root)) {
    console.error(`✗ hunch ${name} works in a Git project, and ${root} is not one.`);
    process.exit(1);
  }
  if (READS_MEMORY.has(name) && !existsSync(hunchPaths(root).hunch) && !isSetUpHere(root)) console.error("· There is no Hunch memory in this project yet. `hunch init` sets it up.");
});

// Read an already-known update and schedule any registry refresh in a detached
// worker. No network handle is opened in this command's process, so the
// advisory cannot delay command completion or process exit.
program.hook("preAction", (_thisCommand, actionCommand) => {
  try {
    const path = [actionCommand.name()];
    for (let parent = actionCommand.parent; parent && parent !== program; parent = parent.parent) path.unshift(parent.name());
    const gate = {
      commandName: path.join(" "),
      isTTY: process.stderr.isTTY === true,
      installed: resolveInvocation().installed,
    };
    if (!shouldCheckForUpdate(gate)) return;
    const result = scheduleUpdateCheck();
    if (result) console.error(dim(formatUpdateNotice(result)));
  } catch {
    // Never let the update-check advisory abort the command it's piggybacking on.
  }
});

// Docs a capture or refresh left alone (#674) are reported once per command, on stderr:
// stdout may be a --json payload. The agent hook and quiet runs stay silent.
program.hook("postAction", (_thisCommand, actionCommand) => {
  const notice = takeGroundingSkipNotice();
  const { quiet, fromHook } = actionCommand.opts() as { quiet?: boolean; fromHook?: boolean };
  if (notice && actionCommand.name() !== "hook" && !quiet && !fromHook) console.error(`  ⚠ ${notice}`);
  const leftOut = leftOutNote(takeLeftOut());
  if (leftOut && actionCommand.name() !== "hook" && !quiet) console.error(`  ⚠ ${leftOut}`);
});

/** `only`: the record ids whose staleness will be shown; every file asked about is a git spawn. */
async function staleBatched(store: HunchStore, root: string, only?: ReadonlySet<string>) {
  const b = parallelLastChange(root);
  await b.prefetch(store.stalenessFiles(only));
  const found = store.changedSince(b.lastChange, only);
  await b.prefetch(found.map(committedAt));
  return found.filter((s) => !cameAlong(s, b.lastChange));
}

/** Somebody waits for a commit check, and its rules come from the records, not from the index. */
const CHECK_INDEX_WAIT_MS = 2_000;

function storeFor(opts: TeamStoreOptions = {}): { store: HunchStore; root: string; teamPullStatus: HunchPullStatus | null; teamPullDetail?: HunchPullFailureDetail } {
  const root = findRoot();
  const { store, teamPullStatus, teamPullDetail } = openTeamStore(root, { publicOnly, ...opts });
  let said = false;
  store.onIndexBusy = () => {
    if (said) return;
    said = true;
    console.error("⚠ another Hunch process is using this project's index. Records and rules are read from their files; search and dependents come from the last index and may miss the newest changes.");
  };
  return { store, root, teamPullStatus, teamPullDetail };
}

/** Whether a public memory flush commits the tracked grounding docs itself. When it
 *  won't (auto-commit off, or held on this branch), a by-hand command refreshes them on disk
 *  instead, so CLAUDE.md never keeps enforcing what the command just changed. Where memory rides
 *  the user's own commits, refreshExistingGrounding leaves them and says which are outdated. */
function publicFlushCommitsGrounding(store: HunchStore, root: string): boolean {
  return store.autoCommit && !holdsOnDefaultBranch(hunchPaths(root).hunch);
}

// A held public flush says so once per command, on stderr: stdout may be a --json payload.
let heldNoticePrinted = false;
function noteHeld(publicHunchDir: string): void {
  if (heldNoticePrinted) return;
  heldNoticePrinted = true;
  console.error(`  ↳ ${heldNotice(publicHunchDir)}`);
}

function pumpMemoryHome(store: HunchStore, root: string, home: MemoryHome, message: string): ReturnType<typeof flushMemoryHome> {
  const flush = flushMemoryHome(store, hunchPaths(root).hunch, home, message);
  if (flush === "held") noteHeld(hunchPaths(root).hunch);
  return flush;
}

/** The record with the person's `--reason` on it. The commit body carries it too, but a repository
 *  whose memory rides the person's own commits, or that never commits it, has no such body. */
const withReason = <T extends { provenance: { evidence: string[] } }>(record: T, did: string, reason: string | undefined): T =>
  reason?.trim() ? { ...record, provenance: { ...record.provenance, evidence: [...record.provenance.evidence, `${did} ${new Date().toISOString()}: ${reason.replace(/\s+/g, " ").trim()}`] } } : record;

const notCommitted = (home: MemoryHome): string => `saved, but not committed: git was busy, or other staged work or a stray file blocked the auto-commit. Check git status${home === "private" ? " in the memory overlay repo" : ""}, then commit it yourself. A later memory change tries again.`;

/** A flush's null also means auto-commit is off or there was nothing to commit: only changes left behind mean it failed. */
function commitFailed(store: HunchStore, root: string, home: MemoryHome, flush: ReturnType<typeof flushMemoryHome>): boolean {
  if (flush !== null) return false;
  if (home === "private") return store.privateAutoCommit && !!store.privateDir && hunchDirHasChanges(store.privateDir);
  return store.autoCommit && hunchDirHasChanges(hunchPaths(root).hunch);
}

function pumpPolicyHome(store: HunchStore, root: string, service: ConstitutionService, policyId: string, message: string): void {
  const home = service.repository.homeOfPolicy(policyId);
  if (!home) throw new Error(`policy ${policyId} has no exact storage home`);
  pumpMemoryHome(store, root, home, message);
}

function pumpMemoryHomes(store: HunchStore, root: string, homes: Iterable<MemoryHome>, message: string): void {
  const flushes = flushMemoryHomes(store, hunchPaths(root).hunch, homes, message);
  if (flushes.public === "held") noteHeld(hunchPaths(root).hunch);
}

// ---- init -----------------------------------------------------------------
/** Whether a person ran init in this repository before, with any release: one of these is
 *  left even where a team keeps the others out of git. */
function initRanHere(root: string): boolean {
  const says = (file: string, text: string): boolean => { try { return readFileSync(join(root, file), "utf8").includes(text); } catch { return false; } };
  return says("CLAUDE.md", HUNCH_START) || says("AGENTS.md", HUNCH_START) || says(".mcp.json", '"hunch"') || says(".gitattributes", "merge=hunch");
}

/** Whether this repository commits a memory already, made by another command or a teammate. */
function memoryInGit(root: string): boolean {
  try { return execFileSync("git", ["ls-files", "--", ".hunch"], { cwd: root, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim() !== ""; } catch { return false; }
}

/** What happens to captured memory in Git, as this repository is set right now. */
function commitHabit(hunchDir: string, autoCommit: boolean, overlay: boolean, awaited = false): string {
  if (!autoCommit) return "auto-commit off, you commit memory yourself";
  if (overlay) return "memory is committed and pushed in its own repository";
  switch (readAutoCommitPolicy(hunchDir).kind) {
    case "next-commit": return awaited ? "Hunch makes no commits of its own; memory waits in .hunch/ until you add the pre-commit lines below" : "Hunch makes no commits of its own, memory rides your next commit";
    case "milestones": return "one memory commit per finished operation";
    case "off": case "invalid": return "auto-commit off, you commit memory yourself";
    case "branches": return "auto-commit on for the branches in .hunch/config.json";
    default: return "auto-commit on, except on the default branch";
  }
}

/** The memory folder and nothing else: hooks and tools come from the plugin. */
function memoryOnly(root: string): void {
  if (!isGitRepo(root)) return fail("Hunch keeps its memory in a git project, and this folder is not one.");
  if (memoryPolicyProblem(hunchPaths(root))) return fail(unreadablePolicyLine(memoryPolicyProblem(hunchPaths(root))!));
  takeBackNo(root);
  if (hasMemory(root)) { console.log(`${basename(root)} has Hunch memory already.`); return; }
  const { store } = storeFor();
  try {
    store.json.ensureDirs();
    ensureGitignore(root);
    makeIndexLocal(root);
    // The assistant's own commits carry the records here, and the pre-commit hook once it is added.
    writeConfig(hunchPaths(root), { auto_commit: "next-commit" });
  } finally { store.close(); }
  console.log(`✓ Hunch remembers in ${basename(root)} from now on. New: .hunch/ and its lines in .gitignore.`);
}

/** Removes the answer that kept Hunch out of this project; true if there was one. */
function takeBackNo(root: string): boolean {
  if (!isOptedOut(root)) return false;
  rmSync(join(root, OPT_OUT_FILE));
  return true;
}

program
  .command("init")
  .description("Set Hunch up in this project. Safe to run again.")
  .option("--no-index", "skip the initial repo index")
  .option("--no-enforce", "do not install the advisory pre-commit constraint guard")
  .option("--enforce-strict", "make the pre-commit guard FAIL the commit on a direct, high-confidence, non-stale blocking invariant (kept on later runs)")
  .option("--no-enforce-strict", "make a strict pre-commit guard advisory again")
  .option("--no-providers", "skip scaffolding non-Claude assistant configs (Cursor / VS Code / Windsurf / Antigravity / Codex / AGENTS.md)")
  .option("--no-agent-hooks", "skip installing all assistant lifecycle hooks (MCP + grounding are still configured)")
  .option("--firmness <level>", "agent-hook firmness: off | advisory | firm | strict")
  .option("--private-sync", "post-commit synthesis writes captured decisions into the overlay repo (HUNCH_PRIVATE_DIR), never the public store")
  .option("--shared-sync", "alias of --private-sync (for teams using one shared overlay repo for any code repo)")
  .option("--auto-commit", "let captures be committed again after --no-auto-commit")
  .option("--no-auto-commit", "never commit captures, here or in the overlay repo (kept on later runs). By default an overlay repo is committed and pushed, and in a new repository memory rides your own next commit (see hunch quiet)")
  .option("--memory-only", "only the memory folder: for a project that gets Hunch from the plugin for a Claude account")
  .option("--all-assistants", "configure every supported assistant, not only those found on this machine or in this repository")
  .option("--details", "print every setup step and the per-assistant integration status")
  .action((opts: { index: boolean; enforce: boolean; enforceStrict?: boolean; providers: boolean; agentHooks: boolean; firmness?: string; privateSync?: boolean; sharedSync?: boolean; memoryOnly?: boolean; autoCommit?: boolean; allAssistants?: boolean; details?: boolean }) => {
    // The settings an assistant keeps for every project live here: they would get this project's hooks.
    if (samePathLoose(findRoot(), homedir()) && !isGitRepo(findRoot())) return fail(samePathLoose(process.cwd(), homedir())
      ? "this is your home folder, not a project, so nothing was set up. Go into your project and run hunch init there."
      : "Hunch is set up in your home folder, and this folder counts as part of it, so nothing was changed. Run git init here first, then hunch init.");
    if (opts.memoryOnly) return memoryOnly(findRoot());
    // Validate --firmness up front, before any side effects (indexing, git hooks,
    // .mcp.json) or opening the store — a bad value must not leave a half-init.
    if (opts.firmness !== undefined && !isFirmness(opts.firmness)) {
      return fail(`--firmness must be one of: ${FIRMNESS_LEVELS.join(", ")}`);
    }
    const root = findRoot();
    const newer = newerHere(root);
    if (newer) return fail(newerLine(newer));
    const paths = hunchPaths(root);
    // Every later step needs this file, so an unreadable one stops init before the first.
    const unreadable = existsSync(paths.config) && configAbortsInit(paths);
    if (unreadable) {
      console.log(unreadablePolicyLine(memoryPolicyProblem(paths) ?? ".hunch/config.json is not a JSON object"));
      return fail(`nothing was set up or changed: ${paths.config} can't be read. Fix or remove it, then re-run \`hunch init\`.`);
    }
    const cameBack = takeBackNo(root);
    // A repository Hunch has never touched starts out of the way: no commits of its own, no
    // derived graph in git. An existing one keeps its behavior (`hunch quiet --apply`). A store some
    // other command made, or an init that was interrupted, is not one.
    const firstInit = isGitRepo(root) && !initRanHere(root) && !memoryInGit(root);
    const usesClaude = hasClaudeCode(root); // before init writes .claude/ itself
    // Team auto-discovery FIRST: a committed .hunch/team.json advertises the shared
    // store — a fresh clone wires itself to it before anything reads memory, so every
    // teammate/agent resolves the same single source of truth with zero manual setup.
    // Trusting that store is the person's step, so without it only this clone's own part is set up.
    // Where this machine already resolves a store for it, openTeamStore decides, and refuses.
    let untrusted = unconnectedTeam(root);
    const own = untrusted ? new HunchStore(paths) : null;
    if (own?.privateDir) { own.close(); untrusted = null; }
    const { store, teamWired } = own && untrusted ? { store: own, teamWired: null } : openTeamStore(root);
    const inv = resolveInvocation();
    // Step lines are collected: the default output is a short summary with one next
    // step; `--details` prints every step as written. Warnings always print.
    const lines: Array<{ text: string; warn: boolean }> = [];
    const say = (text: string) => { lines.push({ text, warn: text.includes("⚠") }); };
    // A hook warning is followed by the snippet to add by hand: keep the group together.
    const sayHook = (group: string[], installed: string) => {
      const warn = group.some((l) => l.includes("⚠"));
      for (const text of group) lines.push({ text, warn });
      if (!warn) summary.hooks.push(installed);
    };
    const summary = { index: "", commits: "", hooks: [] as string[], assistants: ["Claude Code"] as string[], skipped: [] as string[] };
    say(`🧠 Initializing Hunch at ${root}`);
    if (cameBack) say(`  ✓ removed ${OPT_OUT_FILE}: Hunch is back in this project`);

    store.json.ensureDirs(); // stamps the manifest at the current version when fresh
    say(`  ✓ .hunch/ scaffolded (schema v${readManifest(paths).schema_version})`);
    if (teamWired) say(`  ✓ connected to the team's shared memory store (from .hunch/team.json) → ${teamWired}`);

    // Exclude the derived SQLite index BEFORE it's written, so the working tree
    // never goes dirty on the MCP server's index writes (which blocks branch
    // switches). The .hunch/*.json graph stays tracked.
    const gi = ensureGitignore(root);
    if (gi.action !== "unchanged") say(`  ✓ .gitignore ${gi.action} (Hunch runtime index excluded)`);
    if (firstInit && !localIndexBlocker(store)) {
      makeIndexLocal(root);
      say("  ✓ derived code graph kept out of git (every clone rebuilds it)");
    }
    // A repo migrated to a private overlay by an older release: bring its private-only
    // block up to date (and stop publishing newly ignored memory dirs).
    for (const line of describeGitignoreUpgrade(upgradeManagedGitignore(root))) lines.push({ text: `  ✓ ${line}`, warn: line.includes("git index") });
    if (keepOutOfNpm(root)) say("  ✓ .npmignore: Hunch's memory stays out of the npm package");
    const npmLine = npmMemoryLine(root);
    if (npmLine) lines.push({ text: `  ⚠ ${npmLine}.`, warn: true });
    if (!store.privateDir) {
      const ignored = memoryIgnoreRule(root);
      if (ignored) say(`  ⚠ ${describeMemoryIgnoreRule(ignored)}`);
      // The same refusal doctor reports, so a fresh clone does not read init's success as "ready".
      // It joins the summary's warnings, above "Next:".
      const policyProblem = memoryPolicyProblem(paths);
      if (policyProblem) lines.push({ text: unreadablePolicyLine(policyProblem), warn: true });
      else if (untrusted) lines.push({ text: `  ⚠ this project's shared memory (${untrusted.shared_repo}) isn't connected on this machine, so none of it is shown and nothing can be saved. If this is your team's: hunch shared --trust`, warn: true });
      else if (store.memoryPolicy.home === "overlay") lines.push({ text: NO_OVERLAY_POLICY_LINE, warn: true });
    }

    // A fresh clone resolved its overlay from this machine's profile: persist it in the
    // checkout (local.json + the common-dir registration + overlay-routed hooks) so every
    // later open, hook, and worktree resolves it the ordinary way. Idempotent: the next
    // init sees the local config, not the profile.
    let restoredOverlay = false;
    if (store.overlaySource === "machine-profile" && store.privateDir) {
      const localFile = join(paths.hunch, "local.json");
      let existingLocal: Record<string, unknown> | null;
      try { existingLocal = readOverlaySetupLocal(localFile); } catch { existingLocal = null; }
      if (existingLocal === null) {
        say(`  ⚠ refusing to rewrite ${localFile} to restore the overlay from this machine's profile: it is not a JSON object. Fix or remove it, then re-run \`hunch init\`.`);
      } else {
        const overlayMode = store.mode === "shared" ? "shared" : "private";
        writeFileAtomic(localFile, JSON.stringify({ ...existingLocal, privateDir: store.privateDir, autoCommit: store.autoCommit, mode: overlayMode }, null, 2) + "\n");
        ensureSharedOverlayPointer(root, store.privateDir, store.autoCommit, overlayMode, true);
        restoredOverlay = true;
        console.log(`memory: restored overlay ${store.privateDir} (${overlayMode}) from this machine's profile`);
      }
    }

    if (opts.index !== false) {
      if (isGitRepo(root) && revExists("HEAD", root)) {
        // Without a graph the rest of Hunch still works, so a project that cannot be indexed
        // gets its hooks and assistants all the same.
        let res: ReturnType<typeof indexRepo> | null = null;
        try {
          res = indexRepo(store, root, { source: { kind: "commit", ref: "HEAD" } });
        } catch (error) {
          if (!(error instanceof LanguageUnreadableError) && !graphRetryHeld(root)) noteGraphFailure(root, (error as Error).message);
          lines.push({ text: `  ⚠ no code graph: ${(error as Error).message.replace(/^the project was not indexed: /, "").replace(/\.$/, "")}. Try again later with \`hunch index\`.`, warn: true });
        }
        store.reindex();
        if (res) {
          say(`  ✓ indexed committed HEAD (${res.files} files) → ${res.symbols} symbols, ${res.edges} edges, ${res.components} components`);
          summary.index = `indexed committed HEAD (${many(res.files, "file")}, ${many(res.symbols, "symbol")})`;
          for (const item of res.coverage) {
            const reasons = Object.entries(item.reasons).map(([reason, count]) => `${reason}:${count}`).join(", ");
            say(`    coverage ${item.language}: ${item.eligible} eligible · ${item.parsed} parsed · ${item.skipped} skipped${reasons ? ` (${reasons})` : ""}`);
          }
          if (res.skipped) say(`  ⚠ ${res.skipped} file(s) could not be parsed (skipped)`);
          for (const line of describeUnreadLanguages(res)) lines.push({ text: `  ⚠ ${line}`, warn: true });
        }
        sayUnread(root, say);
      } else {
        // A checkout-derived graph can be swept into a later memory commit by
        // any mutator. With no commit identity there is no safe public source,
        // so leave no source-derived records behind for a future pump.
        store.json.replaceAll("symbols", []);
        store.json.replaceAll("edges", mergeScannedEdges(store.json.loadAll("edges"), []));
        store.json.replaceAll("components", []);
        store.reindex();
        say("  ⚠ skipped code graph: no committed HEAD — your first commit builds it");
      }
    }

    // --no-auto-commit persists the opt-out in the gitignored local.json (merge — never clobber
    // an existing overlay pointer); --auto-commit takes it back. Neither: the choice made before.
    const autoCommit = opts.autoCommit ?? store.autoCommit;
    if (opts.autoCommit === false || (opts.autoCommit && !store.autoCommit)) {
      const localFile = join(paths.hunch, "local.json");
      let existing: Record<string, unknown> | null = {};
      if (existsSync(localFile)) {
        // Same contract as every other writer of this file (issue #40): an
        // unparseable or non-object local.json may hold the private-overlay
        // pointer — rewriting it from a swallowed parse failure silently
        // re-routes private captures into the committed public store.
        try {
          const parsed: unknown = JSON.parse(readFileSync(localFile, "utf8"));
          existing = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
        } catch {
          existing = null;
        }
      }
      if (existing === null) {
        say(`  ⚠ refusing to rewrite ${localFile}: it is not a JSON object and may hold your private-overlay pointer. Fix or remove it, then re-run \`hunch init ${opts.autoCommit ? "--auto-commit" : "--no-auto-commit"}\`.`);
      } else {
        writeFileAtomic(localFile, JSON.stringify({ ...existing, autoCommit }, null, 2) + "\n");
        say(`  ✓ local auto-commit preference ${autoCommit ? "ON" : "OFF (an explicit hook --commit flag still takes precedence)"}`);
      }
    }

    // Collected so the linked-worktree note below can say what actually happened
    // to the SHARED hooks dir (issue #316) rather than assuming.
    const installs: HookInstall[] = [];
    let hookCommit = autoCommit;
    if (isGitRepo(root)) {
      // An overlay this checkout resolves keeps the overlay-routed hook its setup (or the
      // profile restore above) installed: a bare re-run must not downgrade it to public.
      const existingPostCommit = hookReport(root).postCommit;
      const overlayHook = restoredOverlay
        || (!!store.privateDir && existingPostCommit.state === "installed" && !!existingPostCommit.flags?.includes("--private"));
      const syncToOverlay = !!(opts.privateSync || opts.sharedSync) || overlayHook;
      // A default is not an explicit request to change the repo-wide hook.
      // Linked init keeps an installed shared block's existing commit choice.
      if (hookCommit && opts.autoCommit === undefined && isLinkedWorktree(root)) {
        const existingHook = hookReport(root).postCommit;
        if (existingHook.state === "installed") hookCommit = existingHook.flags?.includes("--commit") ?? false;
      }
      // An overlay hook is the one its setup command installs: only a private-mode
      // overlay is local-only (shared overlays follow the team's synthesis policy).
      const localOnly = overlayHook ? store.mode !== "shared" : syncToOverlay;
      const h = installPostCommitHook(root, inv.shell, { private: syncToOverlay, commit: hookCommit, localOnly });
      installs.push(h);
      sayHook(formatHookInstall(root, "post-commit hook", h, ` (learning loop)${syncToOverlay ? " — syncs to the shared overlay" : ""}`), "post-commit");
      if (opts.autoCommit === false && hookReport(root).postCommit.flags?.includes("--commit")) {
        say("  ⚠ the shared post-commit hook still auto-commits. To change it, re-run `hunch init --no-auto-commit` using a global install or the main checkout's Hunch.");
      }
      const pm = installPostMergeHook(root, inv.shell);
      installs.push(pm);
      sayHook(formatHookInstall(root, "post-merge hook", pm, " (squash-merge provenance repair + re-syncs grounding docs after a merge that brought memory in)"), "post-merge");
      const pc = installPostCheckoutHook(root, inv.shell);
      installs.push(pc);
      sayHook(formatHookInstall(root, "post-checkout hook", pc, " (workspace ledger: records this machine's branches + worktrees on checkout)"), "post-checkout");
      const m = installMergeDriver(root, inv.shell);
      say(`  ✓ team merge driver ${m.action}`);
      // Auto-install the pre-commit guard by default (advisory: flags invariants
      // touched directly OR via blast radius, never blocks). Opt out with
      // --no-enforce; --enforce-strict makes a broken blocking invariant fail the commit.
      let awaited = false; // the person has to add the pre-commit lines by hand
      if (opts.enforce !== false || opts.enforceStrict) {
        // A guard someone softened by hand (`--strict || true`) reminds, so it stays advisory.
        const guard = hookReport(root).preCommit;
        const strict = opts.enforceStrict ?? (!!guard.flags?.includes("--strict") && !strictGuardSoftened(guard.path));
        const p = installPreCommitHook(root, inv.shell, strict);
        installs.push(p);
        awaited = !!p.snippet && preCommitFoldMissing(root);
        sayHook(formatHookInstall(root, "pre-commit constraint guard", p, ` (${strict ? "strict — fails only on a change that breaks a high-confidence blocking invariant" : "advisory — flags invariants in scope or blast radius"})`), `pre-commit guard (${strict ? "strict" : "advisory"})`);
      }
      if (firstInit && readAutoCommitPolicy(paths.hunch).kind === "default") useNextCommit(root, awaited);
      summary.commits = commitHabit(paths.hunch, hookCommit, syncToOverlay || store.unified, awaited);
      say(`  ✓ ${summary.commits}`);
      for (const line of machineHooksLine(root)) say(line);
    } else {
      say("  ⚠ not a git repo — skipped hooks, so nothing is learned from commits: run `git init`, then `hunch sync`");
    }

    // .mcp.json is the CANONICAL registration: Claude Code resolves it by file path,
    // so it's immune to the Windows ~/.claude.json drive-letter case-split that a
    // global `claude mcp add` is prone to (see `hunch doctor`). An unparseable
    // existing file is refused (con_8460b6770f) — warn and continue, never clobber.
    // What a file that can't be edited kept from being set up; everything else still is.
    const unfinished: string[] = [];
    try {
      const mcp = writeMcpJson(root, inv.mcp);
      say(`  ✓ wrote ${rel(root, mcp)} (registers the Hunch MCP server — canonical, path-keyed; prefer over a global \`claude mcp add\`)`);
    } catch (e) {
      unfinished.push(`.mcp.json: ${(e as Error).message}`);
    }
    const cmds = writeSlashCommands(root);
    say(`  ✓ wrote ${cmds.written.length} slash commands (/hunch-why, /hunch-fix, /hunch-fragile, /capture, /heal, /audit)`);
    for (const s of cmds.skipped) {
      say(`  ⚠ kept your existing ${rel(root, s)} (no hunch:generated marker — delete the file and re-run init to adopt Hunch's version)`);
    }
    const cmd = writeKeepingCounts(root, "CLAUDE.md", store, (o) => updateClaudeMd(root, store, o));
    say(`  ✓ updated ${rel(root, cmd)} with ambient Hunch context`);
    bringRuleFiles(root, store);

    // Firmness: stamp .hunch/config.json (default advisory) so `hunch hook` reads a
    // level even before the user runs `hunch firmness` (--firmness validated above).
    const firmness = writeConfig(paths, opts.firmness ? { firmness: opts.firmness as Firmness } : {}).firmness;

    // Claude's native hooks run alongside provider-specific hooks below. Every
    // adapter reads firmness at run time, so changing it needs no config rewrite.
    if (opts.agentHooks !== false) {
      // A published install writes the self-contained bootstrap hook (hookLauncher.ts): the
      // committed .claude/hunch-hook-launch.cjs when present and ours, else the same pinned npx.
      // Its lines (commit the launcher, or why it was kept) show in the default summary too; the first
      // setup says to commit all of it.
      const hookCmd = claudeAgentHookCommand(root, inv, (text) => lines.push({ text, warn: !firstInit || text.includes("⚠") }), gitIgnored(root, [HOOK_LAUNCHER_FILE]).length > 0);
      try {
        const a = installClaudeHooks(root, hookCmd);
        say(`  ✓ Claude Code agent hooks ${a.action} (firmness: ${firmness} — change with \`hunch firmness <level>\`)`);
      } catch (e) {
        unfinished.push(`Claude Code hooks: ${(e as Error).message}`);
      }
      if (!unfinished.length && gitIgnored(root, [".claude/settings.json"]).length) lines.push({ text: "  ⚠ git ignores .claude/settings.json, so these hooks stay on this checkout: run `hunch init` once in every clone and worktree, or let git track that file", warn: true });
    }

    // Multi-assistant compatibility: MCP + grounding + lifecycle adapters share
    // the same .hunch/ graph across Cursor / VS Code / Windsurf / Antigravity.
    if (opts.providers !== false) {
      const detected = detectAssistants(root);
      // With no assistant found at all, every one is configured: nothing says which to leave out.
      const only = opts.allAssistants || (detected.size === 0 && !usesClaude) ? undefined : detected;
      const ps = scaffoldProviders(root, inv.mcp, store, { agentHooks: opts.agentHooks !== false, only });
      const ok = ps.filter((p) => !p.error);
      summary.assistants.push(...ok.map((p) => p.assistant === "Any (AGENTS.md)" ? "any tool that reads AGENTS.md" : p.assistant));
      if (only) summary.skipped = PROVIDER_ASSISTANTS.filter((a) => !only.has(a));
      if (summary.skipped.length) say(`  ✓ not configured (not found on this machine or in this repository): ${summary.skipped.join(", ")} — add them with \`hunch init --all-assistants\``);
      const total = ok.reduce((a, p) => a + p.files.length, 0);
      say(`  ✓ wrote ${total} multi-assistant config file(s) → ${ok.map((p) => p.assistant).join(", ")}`);
      for (const p of ps) if (p.error) unfinished.push(`${p.assistant}: ${p.error}`);
    }

    // Windows self-heal: if an earlier global `claude mcp add` left a drive-letter
    // case-split in ~/.claude.json, merge it so hunch resolves under either casing.
    // No-op (silent) off Windows; the no-op line belongs to --details (#493).
    reportClaudeConfigHeal(say);

    // Worktree-seamless: register any configured overlay at the git common dir so EVERY
    // worktree of this repo auto-discovers it (also backfills pre-0.32 single-worktree setups),
    // and note when we're initializing inside a linked worktree (memory is shared, not separate).
    if (ensureSharedOverlayPointer(root, store.privateDir, store.privateAutoCommit, store.mode === "shared" ? "shared" : "private", true)) {
      say(`  ✓ private overlay registered at the git common dir — shared by every worktree of this repo`);
    }
    for (const line of sharedHooksNote(root, installs)) say(line);

    const draftable = isGitRepo(root) && revExists("HEAD", root) && !store.allRecs("decisions").length && !store.allRecs("constraints").length;
    store.close();
    if (unfinished.length) {
      summary.assistants = summary.assistants.filter((a) => !unfinished.some((u) => u.startsWith(a)));
      lines.push(...["  ⚠ not set up, because a file can't be edited as it is (everything else is done):", ...unfinished.map((u) => `    ${u}`)].map((text) => ({ text, warn: true })));
      if (unfinished.some((u) => u.startsWith("Claude Code"))) process.exitCode = 1;
    }
    if (opts.details) {
      for (const l of lines) console.log(l.text);
      console.log("\n" + formatIntegrationHealth(inspectIntegrations(root)));
      console.log("\nTask reporting is configured through Hunch's agent instructions; actual agent activity has not been verified by setup. Reconnect the agent, then work normally. Completed task reports are available with `hunch report`.");
      console.log(reportActivity(root));
      console.log("Cold start? Seed from history:  hunch backfill --since 90d");
      console.log("\n⭐ If Hunch earns its keep, a star helps others find it → https://github.com/davesheffer/hunch");
      return;
    }
    console.log(`🧠 Hunch is ${unfinished.length ? "partly " : ""}set up in ${root}`);
    if (!untrusted) console.log(`  ✓ memory: .hunch/${teamWired ? ` (connected to your team's shared store)` : ""}`);
    if (summary.index) console.log(`  ✓ code index: ${summary.index}`);
    if (summary.hooks.length) console.log(`  ✓ git hooks: ${summary.hooks.join(", ")} (${summary.commits})`);
    else if (summary.commits) console.log(`  ✓ commits: ${summary.commits}`);
    if (cameBack) console.log(`  ✓ back in this project: ${OPT_OUT_FILE} is gone; commit that too`);
    console.log(`  ✓ assistants: ${summary.assistants.join(", ")}`);
    if (summary.skipped.length) console.log(`    not found here, so not configured: ${summary.skipped.join(", ")} (add with --all-assistants)`);
    for (const l of lines) if (l.warn) console.log(l.text);
    if (!untrusted) console.log(`\nNext: reload your assistant${firstInit ? ", and commit the new files: teammates and other copies of this project get Hunch from them." : ", then ask it why a file you're about to change is built that way."}`);
    if (!untrusted && draftable) console.log("No memory yet? Draft it from this repository's history: hunch backfill --since 90d");
    console.log("More: hunch init --details (everything that was written) · hunch doctor (check the setup)");
  });

// ---- uninstall ------------------------------------------------------------
program
  .command("uninstall")
  .description("Remove what Hunch installed in this project. Your memory in `.hunch/` stays unless you ask otherwise.")
  .option("--dry-run", "print what would change and write nothing")
  .option("--purge", "also delete .hunch/ (the engineering memory), the derived cache, Hunch's .gitignore blocks and this clone's pointer in the git dir")
  .option("--details", "list every file that was changed or left alone")
  .action((opts: { dryRun?: boolean; purge?: boolean; details?: boolean }) => {
    const root = findRoot();
    const plan = planUninstall(root, { purge: !!opts.purge });
    if (plan.refused.length) {
      console.error(`Hunch uninstall at ${root}: nothing was changed — fix the file(s) below, then re-run.`);
      for (const line of formatUninstallPlan(plan, !!opts.dryRun)) console.error(line);
      process.exitCode = 1;
      return;
    }
    const { applied, failed } = opts.dryRun ? { applied: plan.steps, failed: [] } : applyUninstall(plan);
    // The header follows what actually ran: a failed opt-out marker stops
    // everything, and saying "uninstalled" then would be a lie.
    const header = opts.dryRun ? "Hunch uninstall (dry run — nothing written)"
      : !failed.length ? "Hunch uninstalled"
      : applied.some((s) => s.kind !== "keep") ? "Hunch partly uninstalled"
      : "Hunch uninstall: nothing was changed";
    console.log(`${header} at ${root}${opts.purge ? " (--purge)" : ""}`);
    if (!plan.steps.some((s) => s.kind !== "keep")) console.log("  nothing to remove — Hunch is not installed here");
    // What a dry run is asked for is the list, and so it is where not everything worked.
    const all = opts.details || opts.dryRun || failed.length > 0;
    for (const line of all ? formatUninstallPlan({ ...plan, steps: applied }, !!opts.dryRun) : uninstallSummary(plan, applied)) console.log(line);
    if (failed.length) {
      console.error(`
✗ ${uninstallObstacle(root, failed)}`);
      // Where one sentence says it all, the system's own words are only for --details.
      const plain = !opts.details && failed.every((f) => ["EROFS", "EACCES", "EPERM", "EBUSY"].includes(f.code ?? ""));
      if (!plain || !failed.every((f) => f.code === "EROFS")) for (const f of failed) console.error(`  ✗ ${f.path}${plain ? "" : `: ${f.error}`}`);
      process.exitCode = 1;
      return;
    }
    if (!opts.dryRun && plan.steps.some((s) => s.path === OPT_OUT_FILE)) {
      console.log(`\n${isGitRepo(root) ? `Commit this, ${OPT_OUT_FILE} included, so that Hunch stays out of every copy of the project. ` : ""}To use it again: hunch init`);
    }
  });

// ---- index ----------------------------------------------------------------
program
  .command("index")
  .description("Read the code again.")
  .option("--no-auto-commit", "refresh the graph without committing it (for validation and release gates)")
  .option("--public-only", "use only the records committed here, as CI without the shared memory does; commits nothing")
  .action((opts: { autoCommit: boolean; publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    store.json.ensureDirs();
    // Keep the derived SQLite index out of git (idempotent). Adds a missing block but
    // never rewrites an existing one: `index` runs in CI/release gates on a clean
    // checkout. Older blocks are upgraded by `hunch update` / init / private setup.
    ensureGitignore(root, { upgradeExisting: false });
    // The post-merge hook used to be installed only by init / private / shared, so a
    // repo initialized before it existed never got it. `index` already self-heals the
    // gitignore and does the same for the hooks, so upgrading needs no re-init. The
    // heal is gated on post-commit already being present: `index` is not a setup
    // command (it runs in CI on arbitrary repos) and so it must
    // never be what FIRST hooks a repo that never ran init at all. A STALE
    // post-commit block counts too (issue #315): it proves init ran, so the
    // missing post-merge/post-checkout hooks are still this repo's to heal.
    if (isGitRepo(root) && ["installed", "stale"].includes(hookReport(root).postCommit.state)) {
      const inv = resolveInvocation().shell;
      installPostMergeHook(root, inv);
      installPostCheckoutHook(root, inv); // same upgrade path for the workspace-ledger hook
    }
    const res = indexRepo(store, root, { requireClean: true });
    const { counts } = store.reindex();
    try { learnStatedReasons(root, store.recs("decisions")); } catch { /* those drafts stay visible */ }
    const correctionSweep = store.workingPrivately ? { scanned: 0, proved: 0, already_proved: 0, pending: 0, legacy_only: 0, conflicted: 0, failed: [] } : new ConstitutionService(store, root).upgradeCorrections();
    const shouldAutoCommit = opts.autoCommit !== false && !opts.publicOnly && store.autoCommit;
    // With auto-commit on, the central public flush must perform the refresh
    // while the docs are still Git-clean so it can stage them atomically with
    // the graph. Pre-refreshing would make the safety filter treat generated
    // docs as user-dirty and leave them stranded outside the memory commit.
    const healed = shouldAutoCommit && publicFlushCommitsGrounding(store, root) ? [] : refreshExistingGrounding(root, store, { asked: true });
    console.log(`Indexed ${res.files} files:`);
    console.log(`  ${counts.symbols} symbols, ${counts.edges} edges, ${counts.components} components`);
    for (const item of res.coverage) {
      const reasons = Object.entries(item.reasons).map(([reason, count]) => `${reason}:${count}`).join(", ");
      console.log(`  coverage ${item.language}: ${item.eligible} eligible · ${item.parsed} parsed · ${item.skipped} skipped${reasons ? ` (${reasons})` : ""}`);
    }
    if (correctionSweep.scanned) {
      console.log(`  correction reviews: ${correctionSweep.proved} proved · ${correctionSweep.already_proved} current · ${correctionSweep.pending} pending · ${correctionSweep.legacy_only} legacy-only · ${correctionSweep.conflicted} conflicted · ${correctionSweep.failed.length} failed; authority none`);
    }
    if (healed.length) console.log(`  grounding refreshed: ${healed.join(", ")}`);
    if (res.skipped) console.log(`  ⚠ ${res.skipped} file(s) could not be parsed (skipped)`);
    sayUnread(root, console.log);
    for (const line of describeUnreadLanguages(res)) console.log(`  ⚠ ${line}`);
    if (shouldAutoCommit) {
      pumpMemoryHomes(store, root, store.privateDir ? ["public", "private"] : ["public"],
        "hunch: refresh index and correction reviews");
    }
    store.close();
  });

// ---- backfill -------------------------------------------------------------
/** Run an async fn over items with at most `limit` in flight. A fixed pool of
 *  workers pulls from a shared cursor — no per-batch barrier, so a slow item
 *  never stalls the others. Used by backfill to overlap per-commit LLM spawns. */
async function mapPool<T>(items: T[], limit: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

/** Parse a `--samples` flag into a finite positive count, or undefined so the ensemble
 *  uses its default depth. A typo'd value (`--samples abc`) must NOT become NaN — that
 *  would silently collapse --deep to the deterministic fallback. */
function parseSamples(v: string | undefined): number | undefined {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? Math.trunc(n) : undefined;
}

program
  .command("backfill")
  .description("Draft decisions from the project's history.")
  .option("--since <spec>", "how far back, e.g. 90d", "90d")
  .option("--max <n>", "max commits to process", "40")
  .option("--concurrency <n>", "commits to synthesize in parallel (the LLM call is the bottleneck)", "4")
  .option("--deep", "Deep Synthesis: sample the initiating provider repeatedly and reconcile advisory drafts")
  .option("--verify", "Critic pass: audit each draft against its commit, prune unsupported alternatives/consequences, down-weight weak grounding (extra provider call; advisory)")
  .option("--samples <n>", "sample the initiating provider n times per commit and reconcile (default 2 under --deep)")
  .action(async (opts: { since: string; max: string; concurrency: string; deep?: boolean; verify?: boolean; samples?: string }) => {
    const { store, root } = storeFor();
    if (!isGitRepo(root)) return fail("backfill needs a git repo");
    // Git reads any other word as "now", which would look like a history without commits.
    if (!/\d|\b(?:last|ago|yesterday|today|midnight|noon)\b/i.test(opts.since)) return fail(`--since takes a time span like 90d or a date like 2026-01-31 (got "${opts.since}")`);
    store.json.ensureDirs();
    const commits = logSince(opts.since, root, Number(opts.max));
    const conc = Math.max(1, Math.min(16, Number(opts.concurrency) || 4));
    console.log(`Backfilling from ${commits.length} commit(s) since ${opts.since} (concurrency ${conc})…`);
    // One-time, best-effort context-window advisory: printed once before any commit is
    // drafted (never per commit), and skipped under --deep since an ensemble may fan out
    // to several workers with differing configurations.
    if (!opts.deep && commits.length > 0) {
      // { root }: the advisory must resolve the SAME provider the synthesis
      // inside syncCommit resolves (persisted local.json preference included) —
      // rootless resolution could grade a different provider and swallow the
      // num_ctx warning for an actual Ollama run (issue #46).
      const ctxProvider = await selectProvider({ root });
      const ctxWarning = await maybeWarnOllamaContext(ctxProvider.name, process.env);
      if (ctxWarning !== null) console.log(ctxWarning);
    }
    let written = 0, skipped = 0, llm = 0, heuristic = 0, fellBack = 0;
    const home = store.captureHome(false, "decisions");
    // The per-commit cost is the Claude synthesis spawn; run several at once. Safe:
    // each commit drafts independently and writes its OWN decision file atomically,
    // and the store's JS-side reads/writes run synchronously between awaits (single
    // thread) — only the LLM spawns overlap. reindex() runs once, after the pool.
    const samples = parseSamples(opts.samples);
    await mapPool(commits, conc, async (sha) => {
      const r = await syncCommit(store, root, sha, { deep: opts.deep, verify: opts.verify, samples });
      if (r.status === "written") {
        written++;
        // Any non-deterministic provider (claude/codex/cursor/ensemble) is an LLM draft.
        // A provider failure that fell back is counted apart from the commits the
        // significance gate sent to the heuristic on purpose (issue #561).
        if (r.fallbackReason) fellBack++;
        else if (r.provider && r.provider !== "deterministic") llm++; else heuristic++;
        process.stdout.write(`  ${r.fallbackReason ? "⚠" : "✓"} ${sha.slice(0, 8)} ${r.decision?.title.slice(0, 64) ?? ""}\n`);
        if (r.fallbackReason) process.stdout.write(`      heuristic draft instead: ${r.fallbackReason}\n`);
      } else skipped++;
    });
    store.reindex();
    if (written && home === "public" && !store.autoCommit) writeKeepingCounts(root, "CLAUDE.md", store, (o) => updateClaudeMd(root, store, o), true);
    if (written) pumpMemoryHome(store, root, home, `hunch: backfill ${written} decision(s)`);
    // Honest tally of where the tokens went: trivial commits are seeded by the
    // free deterministic heuristic, only substantive ones spend the LLM.
    const fellBackNote = fellBack ? `, ${fellBack} heuristic after the LLM failed` : "";
    console.log(`Done: ${written} decision(s) seeded (${llm} via LLM, ${heuristic} heuristic${fellBackNote}), ${skipped} skipped (trivial/not substantive/already-captured).`);
    store.close();
  });

// ---- fold-held (pre-commit hook, auto_commit "next-commit") ---------------
program
  .command("fold-held")
  .description("Add waiting memory to the commit being made. The git hook runs this.")
  .option("--quiet", "no output on success (a reason for staging nothing still prints)")
  .option("--stow", "instead: put records aside that wait for a commit on another branch (run by the post-checkout hook)")
  .action((opts: { quiet?: boolean; stow?: boolean }) => {
    if (opts.stow) stowWaiting(hunchPaths(findRoot()).hunch);
    else foldHeld(findRoot(), !!opts.quiet);
    process.exitCode = 0;
  });

function foldHeld(root: string, quiet: boolean): void {
  try {
    if (foldsMemory(hunchPaths(root).hunch)) {
      if (!commitsSomething(hunchPaths(root).hunch)) return;
      correctStagedMoves(root);
      settleEarlierFixes(root);
    }
    const folded = foldHeldCaptures(hunchPaths(root).hunch);
    if (folded.notice) console.error(`hunch: ${folded.notice}`);
    if (folded.reason) console.error(`hunch: ${folded.reason}`);
    else if (folded.staged.length && !quiet) console.log(`hunch: staged ${folded.staged.length} held .hunch/ file(s) into this commit`);
  } catch { /* a fold never blocks a commit */ }
}

/** The commit that renames a file corrects what the records name too, so every clone gets both at
 *  once. The rest of the memory's homes follow after the commit. */
function correctStagedMoves(root: string): void {
  const moves = stagedMoves(root);
  if (!moves.renames.length) return;
  const { store } = storeFor();
  try {
    if (!store.workingPrivately && runRepair(store, root, moves, true, { commitMode: "deferred", publicOnly: true })?.publicTouched) recordHeldCaptures(hunchPaths(root).hunch);
  } finally { store.close(); }
}

/** Findings an earlier commit fixed (integrations/findingState.ts). */
function settleEarlierFixes(root: string): void {
  if (!findingsWait(root)) return;
  const { store } = storeFor();
  try { if (settleWaiting(store, root)) recordHeldCaptures(hunchPaths(root).hunch); } finally { store.close(); }
}

// ---- sync (post-commit hook) ----------------------------------------------
program
  .command("sync")
  .description("Put memory, documents and team in order, and say what needs you. With a commit or an option it saves a decision from a commit; the git hook does that for you.")
  .argument("[sha]", "save a decision from this commit")
  .option("--from-hook", "invoked by the git hook")
  .option("--quiet", "minimal output")
  .option("--force", "re-synthesize even if a decision already exists for the commit")
  .option("--private", "write the synthesized decision into the configured overlay (HUNCH_PRIVATE_DIR), not the public store")
  .option("--overlay", "alias of --private")
  .option("--commit", "after a capture, also git add+commit the repo the decision landed in (default: follows auto-commit, ON unless opted out) — the overlay is also pushed; the public .hunch/ rides your next push")
  .option("--no-commit", "skip the auto-commit for this capture even when auto-commit is on")
  .option("--deep", "Deep Synthesis: sample the initiating provider repeatedly; never switch accounts")
  .option("--verify", "Critic pass: audit the draft against its commit, prune unsupported alternatives/consequences, down-weight weak grounding (extra provider call; advisory)")
  .option("--samples <n>", "sample the initiating provider n times and reconcile (default 2 under --deep)")
  .option("--range <a..b>", "capture every non-merge commit in a range (e.g. ORIG_HEAD..HEAD after a pull or server-side merge); deterministic drafts unless --synthesize")
  .option("--max <n>", "with --range: capture at most the newest n commits (default 20, max 500)")
  .option("--synthesize", "with --range: use the configured synthesis provider, like plain sync")
  .action(async (sha: string | undefined, opts: { fromHook?: boolean; quiet?: boolean; force?: boolean; private?: boolean; overlay?: boolean; commit?: boolean; deep?: boolean; verify?: boolean; samples?: string; range?: string; max?: string; synthesize?: boolean }) => {
    const quietFail = (msg: string) => { if (opts.quiet) process.exitCode = 1; else fail(msg); };
    if (!sha && !Object.keys(opts).length) {
      if (answeredAbove(findRoot(), ["sync"])) return;
      const { store, root, teamPullStatus, teamPullDetail } = storeFor({ requireFreshTeamMemory: true });
      try {
        const own = store.mode === "private" && store.privateDir && !store.workingPrivately && hasRemote(store.privateDir) ? pullHunchStatusDetailed(store.privateDir, { waitForLockMs: 5_000 }) : null;
        const detail = own?.detail ?? teamPullDetail;
        console.log(await putInOrder(store, root, { pulled: own?.status ?? teamPullStatus, why: detail && describePullFailure(detail) }, () => catchUpMoves(store, root)));
      } finally { store.close(); }
      return;
    }
    if (opts.range !== undefined && sha) return quietFail("pass either a [sha] or --range, not both");
    if (opts.range === undefined && (opts.max !== undefined || opts.synthesize)) return quietFail("--max/--synthesize need --range");
    if (opts.range !== undefined && !opts.synthesize && (opts.deep || opts.verify)) return quietFail("--deep/--verify need --synthesize with --range");
    if (opts.range !== undefined && !opts.synthesize && opts.samples !== undefined) return quietFail("--samples needs --synthesize with --range");
    let max = 20;
    if (opts.max !== undefined) {
      max = /^\d+$/.test(opts.max) ? Number(opts.max) : NaN;
      if (!Number.isInteger(max) || max < 1 || max > 500) return quietFail(`--max must be a positive integer up to 500 (got "${opts.max}")`);
    }
    if (sha && !opts.fromHook && isGitRepo(findRoot()) && !revExists(sha, findRoot())) return quietFail(`no commit "${sha}" in this repository`);
    // Range mode resolves its commits BEFORE opening the store, so a rejected range
    // never scaffolds .hunch/ in an uninitialised repo.
    let rangeShas: { shas: string[]; total: number } | null = null;
    if (opts.range !== undefined) {
      const gitRoot = findRoot();
      if (!isGitRepo(gitRoot)) return quietFail("sync needs a git repo");
      try {
        rangeShas = syncRangeCommits(opts.range, gitRoot, max);
      } catch (e) {
        return quietFail((e as Error).message);
      }
      // An empty range writes nothing, so it must not scaffold .hunch/ either.
      if (!rangeShas.total) {
        if (!opts.quiet) console.log(`Range ${opts.range}: no commits.`);
        return;
      }
    }
    const { store, root } = storeFor();
    if (!isGitRepo(root)) return opts.quiet ? undefined : fail("sync needs a git repo");
    // In unified ("shared") mode every capture routes to the overlay — the sync path
    // must agree with captureHome so all writers home records identically.
    const toOverlay = !!(opts.private || opts.overlay || store.unified);
    // The hook may still carry --private from an earlier split overlay; there it means "the overlay".
    if (opts.private && !opts.fromHook && store.refusesPrivate) { store.close(); return quietFail(PRIVATE_IN_TEAM); }
    if (toOverlay && !store.hasPrivate) { store.close(); return opts.quiet ? undefined : fail("--private/--overlay needs HUNCH_PRIVATE_DIR set to an overlay store"); }
    // From a hook on a branch without `.hunch/` (memory is in an overlay): it stays without one.
    if (!opts.fromHook || branchHasHunch(root)) store.json.ensureDirs();
    // next-commit: the user's commit may have taken held files with it; drop them first.
    if (opts.fromHook) {
      reconcileHeldCaptures(hunchPaths(root).hunch);
      try { learnRewrites(root); store.json.refreshKept(); } catch { /* the next commit tries again */ }
    }
    // The hook names the commit it ran for; HEAD may have moved on since (hooks.ts block()).
    const hooked = opts.fromHook && !sha && !!process.env.HUNCH_COMMIT;
    const made = { branch: hooked ? process.env.HUNCH_COMMIT_BRANCH ?? "" : currentBranch(root) };
    const target = sha || (hooked ? process.env.HUNCH_COMMIT! : headSha(root));
    // Self-repair rides every sync (Phase 5, §59.5): a commit's renames heal the
    // exact-path bindings they break. Sync defers the repair commit so every
    // touched home is flushed at most once after all capture/review writes.
    // Fail open — a repair error must never take the capture path down.
    // Range mode is capture-only: renames inside a range are not healed here (no repair,
    // no binding rewrites). Drift surfaces any stale binding and `hunch repair --apply`
    // heals it.
    let publicRepairTouched = false;
    let privateRepairTouched = false;
    let repairedBindings = 0;
    let landedHere = "";
    if (opts.fromHook) {
      try {
        const settled = settleLandings(store, root, { sha: revParse(target, root), branch: made.branch });
        publicRepairTouched = settled.homes.has("public");
        privateRepairTouched = settled.homes.has("private");
        landedHere = [...settled.landed].find(([, to]) => to === target)?.[0] ?? "";
      } catch { /* the next commit or merge tries again */ }
    }
    // These two change records others have: they wait until the clone is shared again.
    const alone = store.workingPrivately;
    if (!rangeShas && !alone) {
      try {
        const repaired = runRepair(store, root, commitMoves(target, root), true, { commitMode: "deferred" });
        if (repaired?.applied) {
          publicRepairTouched ||= repaired.publicTouched;
          privateRepairTouched ||= repaired.privateTouched;
          repairedBindings = repaired.plan.rewrites.length + repaired.policyRewrites.length;
          if (!opts.quiet) console.log(`  ↳ repaired ${repairedBindings} memory binding(s) after rename`);
        }
        // Moves a `git pull --rebase` brought: no hook ran for those.
        if (opts.fromHook) {
          const caught = catchUpMoves(store, root);
          publicRepairTouched ||= caught.homes.has("public");
          privateRepairTouched ||= caught.homes.has("private");
          repairedBindings += caught.count;
        }
      } catch { /* repair is best-effort; drift still surfaces anything left behind */ }
    }
    let findingsSettled = 0;
    if (!alone) try {
      const later = !!opts.fromHook && inNextCommitMode(hunchPaths(root).hunch);
      const { settled, homes } = settleFindings(store, root, later ? ["private"] : undefined);
      if (later) settleWithNextCommit(store, root);
      publicRepairTouched ||= homes.has("public");
      privateRepairTouched ||= homes.has("private");
      findingsSettled = settled.length;
      if (!opts.quiet) for (const s of settled) console.log(`  ↳ ${settledLine(s)}`);
      if (settled.length) store.reindex();
    } catch { /* the next commit tries again */ }
    let results: SyncResult[];
    if (opts.range !== undefined && rangeShas) {
      const ranged = await syncRange(store, root, rangeShas, {
        force: opts.force,
        private: toOverlay,
        localOnly: !opts.synthesize || (toOverlay && store.mode === "private"),
        deep: opts.deep,
        verify: opts.verify,
        samples: parseSamples(opts.samples),
        onCommit: (commitSha, out) => {
          if (opts.quiet) return;
          if (out.status === "written") console.log(`  ✓ ${commitSha.slice(0, 8)} ${(out.decision?.title ?? "").slice(0, 64)}`);
          if (out.status === "written" && out.fallbackReason) console.log(`    ⚠ heuristic draft instead: ${out.fallbackReason}`);
          else if (out.status !== "written") console.log(`  · ${commitSha.slice(0, 8)} skipped: ${out.reason}`);
        },
      });
      results = ranged.results.map((x) => x.result);
      if (!opts.quiet) {
        if (ranged.total > ranged.shas.length) console.log(`  ↳ ${ranged.total - ranged.shas.length} older commit(s) not captured (raise --max)`);
        const w = results.filter((x) => x.status === "written").length;
        console.log(`Range ${opts.range}: ${w} captured, ${results.length - w} skipped.`);
      }
      if (results.some((x) => x.status === "written")) store.reindex();
    } else {
      const capture = {
        force: opts.force,
        private: toOverlay,
        // A split-private overlay is sensitive/local by definition. A shared store
        // is an explicit team policy and may keep its configured synthesis provider.
        localOnly: toOverlay && store.mode === "private",
        deep: opts.deep,
        verify: opts.verify,
        samples: parseSamples(opts.samples),
      };
      const r: SyncResult = landedHere ? { status: "skipped", reason: `this commit is branch ${landedHere}, squashed: its decisions are already recorded` } : await syncCommit(store, root, target, { ...capture, ...(opts.fromHook ? { from: made } : {}) });
      results = [r];
      if (opts.fromHook) {
        const missed = missedCommits(root).filter((c) => c.sha !== target);
        for (const picked of madeTogether(root, target)) if (!missed.some((c) => c.sha === picked)) missed.push({ sha: picked, branch: made.branch ?? "", at: 0, amended: null });
        for (const c of missed) {
          try { results.push(await syncCommit(store, root, c.sha, { private: toOverlay, localOnly: true, from: { branch: c.branch } })); } catch { /* the next capture tries again */ }
        }
        markCaptured(root, [target, ...missed.map((c) => c.sha)]);
        if (r.status !== "written" && results.some((x) => x.status === "written")) store.reindex();
      }
      if (r.status === "written") {
        store.reindex();
        if (!opts.quiet) console.log(`✓ captured decision ${r.decision?.id} via ${r.provider}: "${r.decision?.title}"`);
        if (!opts.quiet && r.fallbackReason) console.log(`  ⚠ heuristic draft instead: ${r.fallbackReason}`);
      } else if (!opts.quiet) {
        console.log(`· skipped: ${r.reason}`);
      }
    }
    const doCommit = opts.commit ?? store.autoCommit;
    const written = results.filter((x) => x.status === "written");
    const captureMessage = (home: SyncResult[]) => home.length === 1
      ? `hunch: capture ${home[0]!.decision?.id ?? "decision"}`
      : `hunch: capture ${home.length} decisions`;
    // The MADR projection tracks the graph automatically once adopted, the way the
    // SQLite index does — a user who ran `hunch export-adr` once never runs it again.
    // Best-effort and last-write-wins-free: a hand-edited file is skipped, not
    // clobbered, and any failure here must never affect the capture that preceded it.
    try {
      const refreshed = refreshMadrCorpus(store.json.loadAll("decisions"), root, new Date().toISOString());
      if (refreshed && !opts.quiet && (refreshed.written || refreshed.removed || refreshed.skippedEdited.length)) {
        const skipped = refreshed.skippedEdited.length ? `, ${refreshed.skippedEdited.length} hand-edited file(s) left alone` : "";
        console.log(`  ↳ ADR corpus refreshed: ${refreshed.written} written, ${refreshed.removed} removed${skipped} (${refreshed.dir}/)`);
      }
    } catch (e) {
      if (!opts.quiet) console.log(`  ↳ ADR corpus refresh skipped safely: ${(e as Error).message}`);
    }
    let graphRefreshed = false;
    let publicCorrectionQueued = false;
    let privateCorrectionQueued = false;
    let g2Recorded = 0;
    if (!alone) try {
      publicCorrectionQueued = store.recsInHome("constraints", "public").some(mayCompileCorrection);
      privateCorrectionQueued = store.recsInHome("constraints", "private").some(mayCompileCorrection);
      if (publicCorrectionQueued || privateCorrectionQueued) {
        // A captured Constraint is the durable correction-review queue. Refresh
        // and retry even when synthesis skipped, so fixing the code is enough.
        indexRepo(store, root, { churn: false, requireClean: true });
        store.reindex();
        graphRefreshed = true;
        const correctionSweep = new ConstitutionService(store, root).upgradeCorrections();
        if (correctionSweep.scanned && !opts.quiet) {
          console.log(`  ↳ correction reviews: ${correctionSweep.proved} proved · ${correctionSweep.already_proved} current · ${correctionSweep.pending} pending · ${correctionSweep.legacy_only} legacy-only · ${correctionSweep.conflicted} conflicted · ${correctionSweep.failed.length} failed; authority none`);
        }
      }
    } catch (e) {
      // Post-commit learning is background/best-effort and never changes source
      // commit success, constraint enforcement, or policy authority.
      if (!opts.quiet) console.log(`  ↳ correction reviews skipped safely: ${(e as Error).message}`);
    }
    if (!alone) try {
      const constitution = new ConstitutionService(store, root);
      if (constitution.g2Repository.currentPlan()) {
        if (!graphRefreshed) {
          indexRepo(store, root, { churn: false, requireClean: true });
          store.reindex();
          graphRefreshed = true;
        }
        const sweep = constitution.g2ShadowSweep();
        g2Recorded = sweep.recorded.length;
        if (!opts.quiet) {
          console.log(`  ↳ G2 shadow: ${sweep.recorded.length} recorded · ${sweep.existing.length} existing · ${sweep.failures.length} failed${sweep.retired.length ? ` · ${sweep.retired.length} retired (skipped)` : ""}; authority none`);
        }
      }
    } catch (e) {
      if (!opts.quiet) console.log(`  ↳ G2 shadow skipped safely: ${(e as Error).message}`);
    }
    // A local graph follows HEAD here; it is gitignored, so it never needs a commit.
    if (opts.fromHook && !graphRefreshed) {
      try { refreshLocalIndex(store, root, { force: true }); } catch { /* the next commit retries */ }
    }
    // Refresh grounding once, after every capture/review/shadow write, then fold
    // each home's artifacts into at most one memory commit.
    // The home syncCommit wrote, not the flag: a memory policy can home decisions in the
    // overlay without --private, and a public commit there would land nothing but grounding.
    const writtenPublic = written.filter((x) => x.home !== "private");
    const writtenPrivate = written.filter((x) => x.home === "private" && !store.keepsPersonal("decisions")); // kept on this machine: nothing to push
    const publicCapture = writtenPublic.length > 0;
    const privateCapture = writtenPrivate.length > 0;
    const publicNeedsFlush = publicCapture || graphRefreshed || publicRepairTouched;
    // The auto-commit policy hold (publicCommitHold) covers the post-commit hook too. Its
    // baked-in --commit is the installed auto-commit default, so only a --commit typed by
    // hand overrides it.
    // Decided before the grounding refresh: a held capture leaves tracked docs at HEAD,
    // so `git commit -a` cannot commit counts whose record it leaves untracked.
    const publicHeld = doCommit && publicNeedsFlush && (opts.fromHook || opts.commit === undefined) && holdsOnDefaultBranch(hunchPaths(root).hunch);
    // next-commit (#729): the hook never touches a grounding doc, whatever this machine's autoCommit says.
    const hookInNextCommit = !!opts.fromHook && inNextCommitMode(hunchPaths(root).hunch);
    const groundingToStage = publicNeedsFlush && !publicHeld && !hookInNextCommit ? refreshCommittableGrounding(root, store) : [];
    if (!opts.fromHook && (written.length > 0 || graphRefreshed || publicRepairTouched)) {
      const healed = refreshExistingGrounding(root, store);
      const refreshed = [...new Set([...groundingToStage.map((file) => relative(root, file)), ...healed])];
      if (refreshed.length && !opts.quiet) console.log(`  ↳ grounding refreshed: ${refreshed.join(", ")}`);
    }
    if (doCommit) {
      const privateNeedsFlush = privateCapture || (privateCorrectionQueued && graphRefreshed) || g2Recorded > 0 || privateRepairTouched;
      // Record what the hold leaves behind, so a later state write does not sweep it in.
      if (publicHeld) recordHeldCaptures(hunchPaths(root).hunch);
      if (publicHeld && !opts.quiet) console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
      const publicResult = publicNeedsFlush && !publicHeld
        ? commitAndPushHunch(
            hunchPaths(root).hunch,
            publicCapture
              ? captureMessage(writtenPublic)
              : graphRefreshed
                ? "hunch: refresh derived graph and correction reviews"
                : repairedBindings ? `hunch: repair ${repairedBindings} binding(s) after rename` : findingsSettled ? "hunch: settle what a commit fixed" : "hunch: note where branch work went",
            { push: false, alsoStage: groundingToStage },
          )
        : null;
      const privateResult = privateNeedsFlush && store.privateDir
        ? commitAndPushHunch(
            store.privateDir,
            privateCapture
              ? captureMessage(writtenPrivate)
              : g2Recorded
                ? `hunch: record ${g2Recorded} G2 shadow observation(s) and correction reviews`
                : privateCorrectionQueued && graphRefreshed
                  ? "hunch: refresh correction review proposals"
                  : repairedBindings ? `hunch: repair ${repairedBindings} binding(s) after rename` : findingsSettled ? "hunch: settle what a commit fixed" : "hunch: note where branch work went",
            {
              push: true,
              protectedRepoRoot: root,
              remote: sharedRemoteFor(store),
            },
          )
        : null;
      if (!opts.quiet) {
        for (const [group, captureResult, commitTarget, isPrivate] of [
          [writtenPrivate, privateResult, store.privateDir, true],
          [writtenPublic, publicResult, hunchPaths(root).hunch, false],
        ] as const) {
          if (!group.length || !captureResult || !commitTarget) continue;
          const what = group.length === 1 ? group[0]!.decision?.id : `${group.length} decisions`;
          console.log(`  ↳ ${captureResult === "pushed" ? "committed + pushed" : "committed"} ${what} (${commitTarget}${isPrivate ? "" : " — rides your next push"})`);
        }
      }
    }
    if (opts.fromHook) stowWaiting(hunchPaths(root).hunch);
    store.close();
  });

// ---- private (one-command setup for the private memory overlay) ------------
type OverlaySetupOpts = { repo?: string; hook: boolean; autoCommit?: boolean; sync?: boolean; migrate?: boolean; keepPublic?: boolean; trust?: boolean };

function canonicalSharedRef(repoRoot: string): string | null {
  const env = boundedTeamGitEnv();
  const refs = spawnSync("git", ["-C", repoRoot, "for-each-ref", "--format=%(refname)", "refs/remotes/origin"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
  });
  const branches = refs.status === 0
    ? refs.stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && line !== "refs/remotes/origin/HEAD")
    : [];
  if (branches.length === 1) {
    return safeTeamRef(branches[0]!.replace(/^refs\/remotes\/origin\//, "refs/heads/"));
  }
  if (branches.length > 1) return null;
  const current = spawnSync("git", ["-C", repoRoot, "symbolic-ref", "--quiet", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
  });
  return current.status === 0 ? safeTeamRef(`refs/heads/${current.stdout.trim()}`) : null;
}

/** Discover the one graph branch without consulting the overlay repository's
 * ambient remote/refspec/transport settings. An empty remote has no selected
 * ref yet; the initialized overlay's current branch supplies it afterward. */
function discoverSharedRemote(remoteUrl: string): { ref: string | null; empty: boolean } | null {
  if (!safeGitUrl(remoteUrl)) return null;
  const probe = mkdtempSync(join(tmpdir(), "hunch-shared-probe-"));
  const hooksDir = join(probe, "hooks");
  mkdirSync(hooksDir);
  try {
    const configured = spawnSync("git", ["-C", probe, "config", "--includes", "--show-scope", "--null", "--list"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: boundedTeamGitEnv(),
    });
    if (configured.status !== 0) return null;
    const fields = configured.stdout.split("\0").filter(Boolean);
    if (fields.length % 2 !== 0) return null;
    for (let i = 1; i < fields.length; i += 2) {
      const entry = fields[i]!;
      const newline = entry.indexOf("\n");
      if (newline < 1) return null;
      const key = entry.slice(0, newline).toLowerCase();
      const prefix = entry.slice(newline + 1);
      if (prefix && (/^url\..*\.insteadof$/.test(key) || /^url\..*\.pushinsteadof$/.test(key))
        && remoteUrl.startsWith(prefix)) return null;
    }
    // Bounded so a timeout kills git's whole tree, not just the root (#498).
    const listed = boundedSpawnSync("git", [
      "-C", probe,
      "-c", `core.hooksPath=${hooksDir}`,
      "ls-remote", "--refs", "--heads", "--upload-pack=git-upload-pack", remoteUrl,
    ], {
      env: boundedTeamGitEnv(),
      timeout: 15_000,
    });
    if (listed.status !== 0) return null;
    const refs: string[] = [];
    for (const line of listed.stdout.split(/\r?\n/).filter(Boolean)) {
      const match = line.match(/^[0-9a-f]{40,64}\t(refs\/heads\/.+)$/i);
      if (!match) return null;
      const ref = safeTeamRef(match[1]!);
      if (!ref) return null;
      refs.push(ref);
    }
    if (refs.length > 1) return null;
    return refs.length === 1 ? { ref: refs[0]!, empty: false } : { ref: null, empty: true };
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

function configureExistingValidatedOverlay(
  destRoot: string,
  codeRoot: string,
  requestedRemote: string,
  hasOrigin: boolean,
): { ref: string; empty: boolean } | null {
  const env = boundedTeamGitEnv();
  let addedOrigin = false;
  const rollback = (): void => {
    if (addedOrigin) spawnSync("git", ["-C", destRoot, "remote", "remove", "origin"], { stdio: "ignore", env });
  };
  if (!hasOrigin) {
    const added = spawnSync("git", ["-C", destRoot, "remote", "add", "origin", requestedRemote], { stdio: "ignore", env });
    if (added.status !== 0) return null;
    addedOrigin = true;
  }
  if (sameGitPublication(destRoot, codeRoot)) {
    rollback();
    return null;
  }

  // Prove the pre-existing local config before even branch discovery performs
  // network I/O. This catches upload/receive-pack, refspec, pushurl, mirror, URL
  // rewrite, and wrong-upstream traps before any of them can run.
  const provisionalRef = canonicalSharedRef(destRoot);
  if (!provisionalRef
    || !explicitTeamRemoteContract(destRoot, requestedRemote, destRoot, provisionalRef)) {
    rollback();
    return null;
  }
  const discovered = discoverSharedRemote(requestedRemote);
  const ref = discovered?.ref ?? (discovered?.empty ? provisionalRef : null);
  if (!discovered || !ref) {
    rollback();
    return null;
  }
  const contract = explicitTeamRemoteContract(destRoot, requestedRemote, destRoot, ref);
  if (!contract) {
    rollback();
    return null;
  }

  const hunchDir = join(destRoot, ".hunch");
  // Git needs a contained cwd, but writing the default manifest before pull
  // would make an existing committed overlay look dirty and block convergence.
  // The normal setup phase creates the actual Hunch layout after sync.
  mkdirSync(hunchDir, { recursive: true });
  if (discovered.empty) {
    if (isolatedHeadSha(destRoot)) {
      const synced = syncExistingHunch(hunchDir, codeRoot, 15_000, contract);
      if (synced !== "pushed" && synced !== "current") {
        rollback();
        return null;
      }
    }
  } else {
    const pulled = pullHunchStatus(hunchDir, {
      remote: contract,
      allowUnrelatedHistories: true,
      waitForLockMs: 5_000, // a save of a moment ago may still be on its way
    });
    if (pulled !== "updated" && pulled !== "current") {
      rollback();
      return null;
    }
    const synced = syncExistingHunch(hunchDir, codeRoot, 15_000, contract);
    if (synced !== "pushed" && synced !== "current") {
      rollback();
      return null;
    }
  }
  if (!contract.verify()) {
    rollback();
    return null;
  }
  return { ref, empty: discovered.empty };
}

type SetupPathSnapshot =
  | { kind: "missing" }
  | { kind: "file"; contents: string; mode: number }
  | { kind: "symlink"; target: string }
  | { kind: "other" };

function setupPathSnapshot(path: string): SetupPathSnapshot {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return { kind: "symlink", target: readlinkSync(path) };
    if (stat.isFile()) return { kind: "file", contents: readFileSync(path, "utf8"), mode: stat.mode & 0o777 };
    return { kind: "other" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    throw error;
  }
}

function sameSetupPathSnapshot(a: SetupPathSnapshot, b: SetupPathSnapshot): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "file" && b.kind === "file") return a.contents === b.contents && a.mode === b.mode;
  if (a.kind === "symlink" && b.kind === "symlink") return a.target === b.target;
  return true;
}

function restoreSetupPath(path: string, before: SetupPathSnapshot): void {
  const current = setupPathSnapshot(path);
  if (sameSetupPathSnapshot(current, before)) return;
  // Setup only creates/replaces ordinary files. Never recursively remove a
  // directory/device that appeared at a route path outside this invocation.
  if (current.kind === "other") return;
  if (current.kind !== "missing") rmSync(path, { force: true });
  if (before.kind === "file") {
    writeFileAtomic(path, before.contents);
    chmodSync(path, before.mode);
  } else if (before.kind === "symlink") {
    symlinkSync(before.target, path);
  }
}

function readOverlaySetupLocal(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("not an object");
  return parsed as Record<string, unknown>;
}

type FreshOverlaySetupTransaction = {
  existingLocal: Record<string, unknown>;
  markOverlayCreated(): void;
  markLocalWrite(): void;
  markGitignoreWrite(): void;
  markTeamWrite(): void;
  markSharedPointerWrite(): void;
  markProfileWrite(): void;
  markConfigWrite(): void;
  markHookWrite(): void;
  preserveOverlayOnRollback(): void;
  rollback(): void;
};

/** Snapshot only state a fresh overlay setup can mutate outside its new clone.
 * Rollback is ownership-scoped: an overlay is removed only after this invocation
 * successfully installed it, and pre-existing route/config bytes are restored. */
function beginFreshOverlaySetup(
  root: string,
  dest: string,
  existingLocal: Record<string, unknown>,
  includeHook: boolean,
): FreshOverlaySetupTransaction {
  const localFile = join(hunchPaths(root).hunch, "local.json");
  const teamFile = join(hunchPaths(root).hunch, "team.json");
  const codeGitignore = join(root, ".gitignore");
  const commonDir = checkoutCommonDir(root) || separateGitDirCandidate(root)?.gitDir || "";
  const sharedPointer = commonDir ? join(commonDir, "hunch", "local.json") : "";
  // Registering the shared pointer can also claim a separate git dir (claimSeparateGitDir),
  // writing its checkout back-link beside the pointer; a failed setup must not leave it.
  const backLink = commonDir ? separateGitDirLink(commonDir) : "";
  const configuredHooks = includeHook ? hooksDir(root) : "";
  const hookDir = configuredHooks ? (isAbsolute(configuredHooks) ? configuredHooks : join(root, configuredHooks)) : "";
  // Setup installs both hooks together, so both must be snapshotted: restoring only one
  // while the other still points at a deleted overlay is not a rollback.
  const hookFiles = hookDir ? [join(hookDir, "post-commit"), join(hookDir, "post-merge")] : [];
  // The machine profile lives outside the repository, but a failed setup must not leave
  // an entry that would restore a removed overlay into every future clone.
  const profileFile = repoProfileFile();
  // Setup mints the committed repo_id here; a failed setup must not leave it behind.
  const configFile = hunchPaths(root).config;
  const paths = [localFile, codeGitignore, teamFile, profileFile, configFile, ...(sharedPointer ? [sharedPointer, backLink] : []), ...hookFiles];
  const snapshots = new Map(paths.map((path) => [path, setupPathSnapshot(path)] as const));
  const parentExisted = new Map([
    [dirname(localFile), existsSync(dirname(localFile))],
    ...(sharedPointer ? [[dirname(sharedPointer), existsSync(dirname(sharedPointer))] as const] : []),
    ...(hookDir ? [[hookDir, existsSync(hookDir)] as const] : []),
  ]);
  const touched: string[] = [];
  let ownsOverlay = false;
  const mark = (path: string): void => {
    if (path && !touched.includes(path)) touched.push(path);
  };
  return {
    existingLocal,
    markOverlayCreated: () => { ownsOverlay = true; },
    markLocalWrite: () => mark(localFile),
    markGitignoreWrite: () => mark(codeGitignore),
    markTeamWrite: () => mark(teamFile),
    markSharedPointerWrite: () => { mark(backLink); mark(sharedPointer); },
    markProfileWrite: () => mark(profileFile),
    markConfigWrite: () => mark(configFile),
    markHookWrite: () => { for (const f of hookFiles) mark(f); },
    // Migration is a one-way ownership handoff. Once public records have been
    // durably copied into this clone, a later setup failure may restore routing
    // files but must not delete the clone that now holds their surviving copy.
    preserveOverlayOnRollback: () => { ownsOverlay = false; },
    rollback: () => {
      for (const path of [...touched].reverse()) {
        const before = snapshots.get(path);
        if (!before) continue;
        try { restoreSetupPath(path, before); } catch { /* preserve the original setup failure */ }
      }
      if (ownsOverlay) rmSync(dest, { recursive: true, force: true });
      for (const [dir, existed] of [...parentExisted].reverse()) {
        if (!existed) {
          try { rmdirSync(dir); } catch { /* keep non-empty or concurrently-created directories */ }
        }
      }
    },
  };
}

/** `hunch shared --trust`: the one explicit step that lets this machine auto-wire
 *  the store a committed team.json advertises. Shows the exact URL being trusted. */
function trustAdvertisedTeamStore(root: string, dir: string | undefined, opts: OverlaySetupOpts): void {
  if (dir || opts.repo || opts.sync || opts.migrate) {
    return fail("--trust takes no directory and cannot be combined with --repo, --sync, or --migrate");
  }
  if (process.env.HUNCH_PRIVATE_DIR?.trim()) {
    return fail("HUNCH_PRIVATE_DIR is set, so .hunch/team.json is bypassed; unset it before trusting the team store");
  }
  const team = readTeamConfig(root);
  if (!team) {
    return fail(existsSync(join(hunchPaths(root).hunch, "team.json"))
      ? ".hunch/team.json is invalid or unsafe; refusing to trust it"
      : "no .hunch/team.json in this repository; nothing to trust");
  }
  // Consent persists only after a successful connect: openTeamStore reads the trust
  // entry, so it is written first and restored to the exact prior state on failure.
  // The connect can also write routing BEFORE it fails (this checkout's pointer, the
  // registered common-dir pointer, a separate git dir's back-link), and a registered
  // pointer is itself consent, so those are snapshotted and restored too — otherwise
  // "trust was NOT recorded" would be false in substance.
  const priorTrust = isTeamStoreTrusted(root, team);
  const commonDir = checkoutCommonDir(root) || separateGitDirCandidate(root)?.gitDir || "";
  const routing = [
    join(hunchPaths(root).hunch, "local.json"),
    ...(commonDir ? [join(commonDir, "hunch", "local.json"), separateGitDirLink(commonDir)] : []),
  ];
  const routingBefore = routing.map((path) => [path, setupPathSnapshot(path)] as const);
  const undoTrust = trustTeamStore(root, team);
  let opened: ReturnType<typeof openTeamStore>;
  try {
    opened = openTeamStore(root);
  } catch (error) {
    let reverted = true;
    for (const [path, before] of routingBefore) {
      try { restoreSetupPath(path, before); } catch { reverted = false; }
    }
    try { undoTrust(); } catch { reverted = false; }
    // The undo only removes THIS invocation's own entry: a trust entry this checkout
    // already had stays, and a concurrent process may have recorded (and kept) its own.
    const stillConsented = reverted && isTeamStoreTrusted(root, team);
    return fail(
      `could not connect to the team store: ${error instanceof Error ? error.message : String(error)}\n` +
      (stillConsented
        ? priorTrust
          ? `  · this checkout's earlier trust entry is kept (${teamTrustFile()})\n`
          : `  · trust for this checkout was recorded by another process meanwhile (${teamTrustFile()})\n`
        : reverted
        ? `  · trust was NOT recorded for this checkout (${teamTrustFile()} and its store pointers are unchanged)\n`
        : `  · trust could not be fully rolled back: remove this checkout's entry from ${teamTrustFile()} and its .hunch/local.json store pointer\n`) +
      "  · retry: `hunch shared --trust` once the store is reachable",
    );
  }
  console.log(`✓ trusted the team memory store on this machine → ${team.shared_repo}`);
  const { store, teamWired } = opened;
  console.log(teamWired
    ? `  ✓ connected to the team's shared memory store → ${teamWired}`
    : `  · already connected → ${store.privateDir}`);
  // Nothing was captured while this machine was not connected.
  const before = teamWired && revParse("@{upstream}", root) ? rangeCommits("@{upstream}", root).length : 0;
  if (before && !savingStopped(hunchPaths(root))) {
    console.log(`  · adding ${before} commit(s) you made before this to the memory:`);
    store.close();
    spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, "sync", "--range", "@{upstream}..HEAD"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  }
  console.log("  · restart your assistant in this repository so it reads the memory");
}

/** Decisions, bugs, rules and findings still in the code repository once memory lives elsewhere. */
function leftInCode(paths: ReturnType<typeof hunchPaths>): number {
  const pub = new JsonStore(paths);
  return (["decisions", "bugs", "constraints", "findings"] as const).reduce((n, kind) => n + pub.loadAll(kind).length, 0);
}

/** Records on this machine that can't be read: which file, and how to get the last good copy back. */
function brokenRecords(store: HunchStore): Array<{ what: string; todo: string }> {
  return store.damagedFiles().map(({ file, why, loads }) => {
    const dir = dirname(file), name = basename(file);
    const git = (...args: string[]): string => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env: foreignRepoEnv(process.env) }).stdout ?? "";
    // The committed copy may be the damaged one.
    const good = ["HEAD", ...git("log", "-n", "50", "--format=%h", "--", name).split("\n").filter(Boolean)].find((rev) => loads(git("show", `${rev}:./${name}`)));
    return { what: `${file} can't be read, so Hunch doesn't use it (${why})`, todo: good ? `Correct it, or get the last good copy back: git -C ${JSON.stringify(dir)} checkout ${good} -- ${name}` : "Git has no good copy of it: repair the JSON by hand" };
  });
}

/** Memory saved here that the remote does not have, or "". */
function unpushedLine(store: HunchStore): string {
  const replaced = store.privateDir ? replacedHistoryNote(store.privateDir, store.mode) : "";
  if (replaced) return replaced;
  const n = store.privateDir ? unpushedMemory(store.privateDir) : 0;
  return n ? `${n} memory commit(s) on this machine only, not pushed yet. ${store.privateAutoCommit ? "Hunch keeps trying; to" : "To"} try now: hunch ${store.mode === "shared" ? "shared" : "private"} --sync` : "";
}

/** The store in a folder a person named: the folder itself when it is one already, else a `.hunch` in it. */
function overlayDirIn(named: string): string {
  return basename(realpathNorm(named)) === ".hunch" || existsSync(join(named, "manifest.json")) || existsSync(join(named, "decisions")) ? named : join(named, ".hunch");
}

/** Why a store can't be made here, or null. Its repository is the folder around it, so that folder
 *  must hold nothing else, and must not hold the code or be published with it. */
function overlayUnfit(root: string, hunchDir: string, named: string | undefined): string | null {
  const code = realpathNorm(root), store = realpathNorm(hunchDir), around = dirname(store);
  const holds = (outer: string, inner: string): boolean => { const r = relative(outer, inner); return !r || (!r.startsWith("..") && !isAbsolute(r)); };
  const elsewhere = `Choose a folder outside this repository, or run \`hunch private\` for the ignored .hunch-private/ folder in it.`;
  if (holds(store, code) || (named && realpathNorm(resolve(root, named)) === code)) return `${named ?? hunchDir} is this code repository, or holds it: memory saved there would be published with the code. ${elsewhere}`;
  if (existsSync(around) && isGitRepoRoot(around) && around !== code) return null;
  if (holds(around, code)) return `${around} holds this code repository, so it can't become the memory's own Git repository. ${elsewhere}`;
  if (holds(code, around) && basename(around) !== ".hunch-private"
    && spawnSync("git", ["-C", root, "check-ignore", "-q", "--", around], { stdio: "ignore", env: foreignRepoEnv(process.env) }).status !== 0) {
    return `${around} is inside this code repository and Git does not ignore it, so memory saved there would be published with the code. ${elsewhere}`;
  }
  // A folder named by the person becomes the repository; one they did not name must be empty.
  if (!named || overlayDirIn(resolve(root, named)) !== resolve(root, named) || !existsSync(around)) return null;
  const others = readdirSync(around).filter((f) => f !== basename(store));
  return others.length ? `The memory needs a Git repository of its own around ${store}, but ${around} holds other files. Name an empty or new folder instead.` : null;
}

function configureOverlay(dir: string | undefined, opts: OverlaySetupOpts, mode: "private" | "shared"): void {
  let freshSetup: FreshOverlaySetupTransaction | null = null;
  let setupComplete = false;
  try {
    const root = findRoot();
    const paths = hunchPaths(root);
    const commandName = mode === "private" ? "private" : "shared";
  if (opts.trust) return trustAdvertisedTeamStore(root, dir, opts);
  if (opts.keepPublic && opts.migrate) return fail("--keep-public leaves the memory here and --migrate moves it out: choose one");
  // A repository URL reaches Git before the overlay is trusted in BOTH modes.
  // Keep private split stores private by omitting team.json, not by weakening the
  // clone transport gate: credentials stay in normal Git helpers and every setup
  // path receives the same no-checkout validation boundary.
  if (opts.repo && !safeGitUrl(opts.repo)) {
    return fail(`refusing to attach the overlay: the ${mode} remote must be a safe Git URL or absolute local path without embedded credentials`);
  }

  if ((opts.sync || opts.migrate) && workingPrivately(personalDir(root))) {
    return fail(`this clone is working privately, so nothing is sent or moved. A person first runs \`hunch work shared\`, then \`hunch ${commandName} --${opts.sync ? "sync" : "migrate"}\`.`);
  }
  if (opts.sync) {
    const s = openTeamStore(root).store;
    const target = s.privateDir;
    const remote = target ? sharedRemoteFor(s) : undefined;
    s.close();
    clearTrackedStore();
    if (!target) return fail(`no overlay configured — run \`hunch ${commandName}\` first`);
    const commitResult = commitAndPushHunch(target, "hunch: sync overlay memory", {
      push: true,
      protectedRepoRoot: root,
      remote,
    });
    if (commitResult === "pushed") console.log(`✓ committed + pushed overlay store → ${target}`);
    else {
      // A prior capture may already be committed but stranded locally after an
      // offline or raced push. Explicit --sync must retry that history even when
      // there is no fresh JSON to commit in this invocation.
      const syncResult = syncExistingHunch(target, root, undefined, remote);
      if (syncResult === "pushed") console.log(`✓ pushed existing overlay memory → ${target}`);
      else if (syncResult === "current") console.log(`· overlay memory is already current → ${target}`);
      else {
        // Nothing was sent: say why when it is known, and let scripts see it.
        console.log(commitResult === "committed" ? `✓ committed overlay store locally; push did not complete → ${target}` : `· overlay sync did not complete → ${target}`);
        const replaced = replacedHistoryNote(target, mode);
        if (replaced) console.error(`⚠ ${replaced}`);
        if (hasRemote(target)) process.exitCode = 1;
      }
    }
    return;
  }

  // 1) resolve the overlay store's hunch dir (holds decisions/, bugs/, …)
  let hunchDir: string;
  let selectedSharedRef: string | null = null;
  // Anchor the default store at the MAIN worktree root: a linked worktree can be
  // `git worktree remove`d, which would take the store (and every other worktree's
  // absolute pointer to it) down with it. An explicit [dir] still resolves from here.
  const anchor = overlayAnchor(root);
  if (opts.repo) {
    const dest = join(anchor, ".hunch-private");
    // Canonicalize once in the invocation context so clone, attach, fetch, and
    // push cannot reinterpret a relative local URL. Also preflight the old
    // destination-relative interpretation: an existing overlay may already
    // have been vulnerable to that spelling, and no external operation is safe
    // until BOTH interpretations are known to be outside the code publication.
    const requestedRemote = canonicalRemoteUrl(opts.repo, process.cwd());
    if (!requestedRemote
      || repositoryUsesRemote(root, requestedRemote)
      || repositoryUsesRemote(root, opts.repo, dest)) {
      return fail("the private/shared overlay remote must be different from every remote configured for the code repository and from the code repository itself");
    }
    if (!existsSync(dest)) {
      const localFile = join(paths.hunch, "local.json");
      let existingLocal: Record<string, unknown>;
      try {
        existingLocal = readOverlaySetupLocal(localFile);
      } catch {
        return fail(`refusing to overwrite malformed local configuration: ${localFile}`);
      }
      freshSetup = beginFreshOverlaySetup(root, dest, existingLocal, opts.hook);
      const cloned = cloneValidatedTeamOverlay(requestedRemote, process.cwd(), dest, { timeoutMs: 15_000 });
      if (!cloned) {
        return fail(`could not clone and validate exactly one safe ${mode} overlay branch (or an empty repository) at ${opts.repo}`);
      }
      freshSetup.markOverlayCreated();
      selectedSharedRef = cloned.sharedRef;
    } else {
      // Establish an exact repository boundary BEFORE any remote inspection or
      // mutation. `git -C dest` otherwise walks up to the code repo; an empty
      // code-repo origin once caused this branch to attach the memory remote and
      // push source code into it.
      const destRoot = realpathNorm(dest);
      const overlayEnv = boundedTeamGitEnv();
      if (!isGitRepoRoot(destRoot)) spawnSync("git", ["init", "-q", destRoot], { stdio: "ignore", env: overlayEnv });
      if (!isGitRepoRoot(destRoot) || sameGitPublication(destRoot, root)) {
        return fail(`refusing to attach the overlay remote: ${dest} is not a standalone Git repository distinct from the code repository`);
      }
      // NEVER silently ignore --repo when the store dir already exists: same remote →
      // freshen; no remote → attach + converge; different remote → refuse loudly.
      const cur = spawnSync("git", ["-C", dest, "remote", "get-url", "origin"], { encoding: "utf8", env: overlayEnv });
      const existingUrl = cur.status === 0 ? cur.stdout.trim() : "";
      if (existingUrl && sameRemoteUrl(existingUrl, destRoot, requestedRemote, destRoot)) {
        const configured = configureExistingValidatedOverlay(destRoot, root, requestedRemote, true);
        if (!configured) {
          return fail(`could not prove and converge ${dest} with the exact ${mode} URL and canonical branch at ${opts.repo}`);
        }
        selectedSharedRef = configured.ref;
        console.log(`  · ${dest} already tracks ${opts.repo} — safely refreshed the latest memory`);
      } else if (!existingUrl) {
        const configured = configureExistingValidatedOverlay(destRoot, root, requestedRemote, false);
        if (!configured) {
          return fail(`could not attach ${dest}: the exact ${mode} URL, transport, and canonical branch could not be proved`);
        }
        selectedSharedRef = configured.ref;
        console.log(configured.empty
          ? `  · attached the existing local store ${dest} to the empty remote ${opts.repo}`
          : `  · attached the existing local store ${dest} to ${opts.repo} (merged + pushed)`);
      } else {
        return fail(
          `${dest} already tracks a DIFFERENT remote:\n    current: ${existingUrl}\n    requested: ${opts.repo}\n` +
          `Refusing to silently re-point your memory. Move that directory aside, or pass an explicit dir: \`hunch ${commandName} <dir> --repo <url>\`.`,
        );
      }
    }
    const destRoot = realpathNorm(dest);
    if (!isGitRepoRoot(destRoot) || sameGitPublication(destRoot, root)) {
      return fail(`refusing to use the overlay clone: ${dest} is not a standalone Git repository distinct from the code repository`);
    }
    hunchDir = join(dest, ".hunch");
  } else {
    hunchDir = dir ? overlayDirIn(resolve(root, dir)) : join(anchor, ".hunch-private", ".hunch");
    // An empty store beside a team's advertised one is neither: every later command refuses it.
    const team = dir || existsSync(hunchDir) ? null : readTeamConfig(root);
    if (team) return fail(`this repository already has a shared memory (${team.shared_repo}). To join it, run \`hunch shared --trust\`; to keep your work to yourself after that, \`hunch work private\`.`);
  }

  // 2) create the layout (decisions/, manifest, …) so it's queryable immediately.
  // Resolve final-component symlinks before choosing the overlay repository root:
  // setup and later commits must operate on the same physical repository.
  const unfit = opts.repo ? null : overlayUnfit(root, hunchDir, dir);
  if (realpathNorm(hunchDir) === realpathNorm(paths.hunch) && !(unfit && dir && realpathNorm(resolve(root, dir)) === realpathNorm(root))) {
    return fail("the private/shared overlay must not resolve to the public .hunch directory");
  }
  if (unfit) return fail(unfit);
  const fits = memoryFits(root, hunchDir);
  if (fits.refused) return fail(`${opts.repo ?? hunchDir}: ${fits.refused}`);
  mkdirSync(dirname(hunchDir), { recursive: true });
  new JsonStore(hunchPathsForDir(hunchDir)).ensureDirs();
  const inv = resolveInvocation();
  // Install the structured merge driver IN the overlay repo so concurrent captures from
  // multiple machines/worktrees merge by RECORD ID (no manual conflict resolution) when the
  // two-way auto-sync pulls before pushing. The overlay repo root is the parent of its .hunch.
  const overlayRoot = dirname(realpathNorm(hunchDir));
  // CRITICAL (bug_overlay_clobber): the overlay is always its own repository,
  // even with auto-commit disabled. This makes the privacy boundary structural
  // rather than dependent on a later staged-file heuristic.
  if (!isGitRepoRoot(overlayRoot)) spawnSync("git", ["init", "-q", overlayRoot], {
    stdio: "ignore",
    env: boundedTeamGitEnv(),
  });
  if (!isGitRepoRoot(overlayRoot) || sameGitPublication(overlayRoot, root)) {
    return fail("the private/shared overlay must be a standalone Git repository distinct from the code repository");
  }
  installMergeDriver(overlayRoot, inv.shell);
  // The overlay can itself host a Hunch CLI process (most notably Git invoking
  // `hunch merge-driver` with the overlay as cwd). Keep its derived SQLite files
  // out of the memory repo, or the next JSON-only auto-flush correctly refuses
  // the non-memory stage and strands an otherwise valid team capture.
  ensureGitignore(overlayRoot);

  // 3) record the path in a GITIGNORED local config — auto-detected, no env var, and
  //    the MCP server picks it up too. Atomic write (con_902759b3dc) since it's under .hunch/.
  mkdirSync(paths.hunch, { recursive: true }); // tolerate a repo where `hunch init` hasn't run yet
  // Store a repo-relative POSIX path when the store lives INSIDE the repo (portable +
  // OS-clean — survives a repo move, resolves the same on any OS); an absolute path for
  // a store elsewhere on disk. Resolution (env || local.json) re-resolves against root.
  const rel = relative(root, hunchDir);
  const stored = rel && !rel.startsWith("..") && !isAbsolute(rel) ? toPosixTarget(rel) : hunchDir;
  const localFile = join(paths.hunch, "local.json");
  let existingLocal: Record<string, unknown>;
  try {
    existingLocal = freshSetup?.existingLocal ?? readOverlaySetupLocal(localFile);
  } catch {
    return fail(`refusing to overwrite malformed local configuration: ${localFile}`);
  }
  freshSetup?.markLocalWrite();
  writeFileAtomic(localFile, JSON.stringify({ ...existingLocal, privateDir: stored, autoCommit: !!opts.autoCommit, mode }, null, 2) + "\n");
  freshSetup?.markGitignoreWrite();
  ensureGitignore(root); // keeps .hunch/local.json + .hunch-private/ out of git

  // SHARED mode with a remote: publish the store's URL in a COMMITTED team.json, so a
  // fresh clone / new teammate / headless agent auto-connects on `hunch init` (or MCP
  // server start) — everyone resolves the same single source of truth. Private mode
  // never publishes its URL.
  let teamNote = "";
  let setupSharedRemote: ReturnType<typeof teamRemoteContract> = null;
  if (mode === "shared" && opts.repo) {
    const sharedRef = selectedSharedRef ?? canonicalSharedRef(overlayRoot);
    if (!sharedRef) return fail("could not select one canonical branch for the shared memory repository");
    freshSetup?.markTeamWrite();
    writeTeamConfig(root, { shared_repo: opts.repo, shared_ref: sharedRef });
    // The author typed this URL, which is the consent teammates give with --trust.
    const published = readTeamConfig(root);
    if (published) trustTeamStore(root, published);
    // Bind the graph epoch immediately, in clone-local Git metadata. Waiting
    // until the next command would let a coherent team.json+origin repoint
    // relabel this clone after setup but before its first normal open.
    setupSharedRemote = teamRemoteContract(root, overlayRoot);
    if (!setupSharedRemote) {
      return fail("the shared overlay route could not be bound to this clone after setup");
    }
    teamNote = "  ✓ published .hunch/team.json (commit it) — teammates, worktrees, and agents auto-connect\n";
  }

  // Also register the overlay at the SHARED git common dir, so EVERY worktree of this repo
  // (current + future, any branch) auto-discovers the same memory with zero per-worktree
  // setup. Stored ABSOLUTE — a linked worktree resolves relative paths from its OWN root, so
  // only an absolute path survives the move. Lives under .git/ (never tracked; nothing to ignore).
  let worktreeNote = "";
  freshSetup?.markSharedPointerWrite();
  if (ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode, true)) {
    worktreeNote = "  ✓ registered in the git common dir — shared by every worktree of this repo, on any branch\n";
    // This machine's profile for the origin lets a fresh clone restore the same overlay; the
    // committed repo id lets a clone with no network origin (a local path) find it too.
    freshSetup?.markConfigWrite();
    worktreeNote += repoIdNote(root);
    if (fits.warn) worktreeNote += `  ⚠ ${fits.warn}\n`;
    freshSetup?.markProfileWrite();
    writeRepoProfileOrWarn(root, { privateDir: resolve(hunchDir), mode, autoCommit: !!opts.autoCommit });
  } else {
    worktreeNote = "  ⚠ could not register the overlay in this checkout's git common dir, so Hunch will not use .hunch/local.json here; set HUNCH_PRIVATE_DIR to this overlay instead\n";
  }

  // 4) route post-commit synthesis to the overlay (local hook, never committed)
  let hookNote = "";
  if (opts.hook && isGitRepo(root)) {
    freshSetup?.markHookWrite();
    const h = installPostCommitHook(root, inv.shell, { private: true, commit: opts.autoCommit, localOnly: mode === "private" });
    const note = (lines: string[]): string => lines.map((l) => `${l}\n`).join("");
    hookNote = note(formatHookInstall(root, "post-commit hook", h, ` — captured decisions route here${opts.autoCommit ? " (auto-commit+push on)" : ""}`));
    const pm = installPostMergeHook(root, inv.shell);
    hookNote += note(formatHookInstall(root, "post-merge hook", pm, " (squash-merge provenance repair + re-syncs grounding docs after a merge that brought memory in)"));
    const pc = installPostCheckoutHook(root, inv.shell);
    hookNote += note(formatHookInstall(root, "post-checkout hook", pc, " (workspace ledger: this machine's branches + worktrees sync through the overlay)"));
    hookNote += note(machineHooksLine(root));
  }

  // Private means private: unless the person keeps the records here, or this repository says which
  // kinds stay public, `hunch private` moves the memory out and lets none back in.
  const moveAll = !!opts.migrate || (mode === "private" && !opts.keepPublic && readConfig(paths).memory === undefined && !workingPrivately(personalDir(root)));

  // 5) one-time migration: MOVE existing public memory INTO the overlay, then make
  //    THIS repo code-only. Records are absorbed (union by id) BEFORE the public
  //    store is emptied, so an interrupted run never loses memory.
  let migrateNote = "";
  const keptOut = (): boolean => { const now = new HunchStore(paths); try { return now.memoryPolicy.home === "overlay"; } finally { now.close(); } };
  if (opts.keepPublic && keptOut()) {
    // "repo" said out loud, because a clone keeps the old answer for branches that say nothing.
    writeConfig(paths, { memory: { home: "repo" } });
    ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode);
    publishHunchMemory(root);
    migrateNote = "  ✓ new records are saved in this repository again. Commit .hunch/config.json and .gitignore\n" +
      `  · what moved out before stays in ${hunchDir}, and your assistant still reads it\n`;
  } else if (moveAll) {
    const real = realpathNorm(hunchDir); // the folder may be a link; what moves goes to the place itself
    const pub = new JsonStore(paths);
    pub.attachKept(KeptRecords.open(root, paths.hunch));
    const priv = new JsonStore(hunchPathsForDir(real));
    const res = movePublicMemoryToPrivate(pub, priv);
    // The Constitution migration below deletes each public artifact category
    // after copying it. Transfer ownership of a fresh clone before that first
    // destructive seam: failures before here leave public memory intact and may
    // remove the clone; failures from here onward retain the migrated clone.
    freshSetup?.preserveOverlayOnRollback();
    const constitutionMoved = movePolicyArtifactsToPrivate(paths.hunch, real);
    const designsMoved = moveHldDraftsToOverlay(root, real);
    for (const kind of ENTITY_KINDS) pub.dropAll(kind); // public store now empty on disk
    if (process.env.HUNCH_TEST_FAIL_OVERLAY_MIGRATION_AFTER_PUBLIC_DROP === "1") {
      throw new Error("injected late overlay migration failure after public memory drop");
    }
    const wasPublished = isGitRepo(root) && gitTrackedPaths(root, HUNCH_MEMORY_DIRS).length > 0;
    if (isGitRepo(root)) gitUntrackCached(root, HUNCH_MEMORY_DIRS); // stop publishing it
    ignoreHunchMemory(root);
    // Without a policy a record not marked private still landed in the public store: gitignored,
    // so it never left this machine, while a rule's text went into the committed AGENTS.md.
    if (memoryPolicy(readConfig(paths)).home !== "overlay") writeConfig(paths, { memory: { home: "overlay", public_kinds: [] } });
    ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode); // this clone keeps the policy too, for older branches
    const gstore = new HunchStore(paths); // public store is empty → grounding shows no memory
    const grounding = opts.migrate ? regenerateGrounding(root, gstore) : refreshExistingGrounding(root, gstore, { asked: true });
    // A document made from those records tells the same story, and is committed with the move.
    const documents = refreshExportsAfterMove(gstore, root);
    const telling = refreshGroundingAfterMove(root, gstore, false);
    const leftDocs = [...new Set([...documents.kept, ...(telling.generated ?? []), ...telling.published.map((p) => p.doc), ...telling.failed.map((f) => f.doc)])];
    gstore.close();
    claimMemory(root, real);
    const migrationCommit = !opts.migrate && !opts.autoCommit ? null : commitAndPushHunch(real, "hunch: absorb public memory into private overlay", {
      push: true,
      protectedRepoRoot: root,
      remote: setupSharedRemote ?? undefined,
    }); // durable
    const breakdownParts = Object.entries(res.moved).map(([k, n]) => `${n} ${k}`);
    if (constitutionMoved.policies) breakdownParts.push(`${constitutionMoved.policies} policies`);
    if (constitutionMoved.proofs) breakdownParts.push(`${constitutionMoved.proofs} proofs`);
    if (constitutionMoved.plans) breakdownParts.push(`${constitutionMoved.plans} proof plans`);
    if (constitutionMoved.evidence) breakdownParts.push(`${constitutionMoved.evidence} evidence events`);
    if (constitutionMoved.corpora) breakdownParts.push(`${constitutionMoved.corpora} proof corpora`);
    if (constitutionMoved.dispositions) breakdownParts.push(`${constitutionMoved.dispositions} history dispositions`);
    if (constitutionMoved.shadow) breakdownParts.push(`${constitutionMoved.shadow} shadow records`);
    if (designsMoved) breakdownParts.push(`${designsMoved} design draft(s)`);
    const breakdown = breakdownParts.join(", ") || "0 records";
    migrateNote =
      `  ✓ migrated public memory → overlay (${breakdown}); public store emptied\n` +
      `  ✓ untracked + gitignored the .hunch memory tree — this repo is now CODE-ONLY\n` +
      "  ✓ every new record goes to the overlay from now on (memory.home in .hunch/config.json, commit it)\n" +
      (grounding.length ? `  ✓ regenerated ${grounding.length} grounding file(s) (CLAUDE.md, AGENTS.md, …) — no public memory shown\n` : "") +
      (migrationCommit === "pushed"
        ? "  ✓ committed + pushed the private overlay\n"
        : migrationCommit === "committed"
          ? `  ✓ committed the private overlay locally${hasRemote(overlayRoot) ? "; push did not complete" : ""}\n`
          : "  ⚠ private overlay files remain local; no memory commit was created\n") +
      (wasPublished ? "  ⚠ what was already committed here stays readable in this repository's git history; Hunch does not rewrite history\n" : "") +
      (documents.changed.length ? `  ✓ ${documents.changed.join(", ")} written again without what moved\n` : "") +
      (leftDocs.length ? `  ⛔ still tell${leftDocs.length === 1 ? "s" : ""} what moved: ${leftDocs.join(", ")}. Remove it there before you commit\n` : "") +
      `  next: review, then commit the PUBLIC repo:\n` +
      `      git add -A && git commit -m "chore: move engineering memory to a private overlay" && git push\n`;
  } else {
    // Re-running setup on a repo migrated by an older release upgrades its private-only
    // block in place and stops publishing memory dirs that block did not yet list.
    const upgraded = describeGitignoreUpgrade(upgradeManagedGitignore(root));
    if (upgraded.length) migrateNote = upgraded.map((line) => `  ✓ ${line}\n`).join("");
    const left = mode === "shared" && memoryPolicy(readConfig(paths)).home !== "overlay" ? leftInCode(paths) : 0;
    if (left) migrateNote += `  ⚠ ${left} older record(s) stay committed in THIS repository. They are still read, but a new decision can't replace one of them there.\n    Move them to the shared memory: ${migrateCommand(root)}\n`;
  }
  // team.json changes what the assistant docs say about where memory is. Write that now, so it is
  // committed with it, and not later as a change on every teammate's machine.
  if (teamNote && !opts.migrate) {
    const gstore = new HunchStore(paths);
    try {
      const docs = refreshExistingGrounding(root, gstore, { asked: true });
      if (docs.length) teamNote += `  ✓ ${docs.join(", ")} now say${docs.length === 1 ? "s" : ""} the memory is kept outside this repository (commit too)\n`;
    } finally { gstore.close(); }
  }

  const lead = mode === "private"
    ? `✓ private overlay enabled → ${hunchDir}\n`
    : `✓ shared overlay enabled → ${hunchDir}\n`;
  const tail = mode === "private" && memoryPolicy(readConfig(paths)).home === "overlay"
    ? "  every record routes to the overlay; none is written to this repository.\n  override per-shell with HUNCH_PRIVATE_DIR; CI / public PR comments stay public-only."
    : mode === "private"
    ? "  ⚠ only commit captures and records marked private go to the overlay. Any other record is still committed in THIS repository.\n    To keep all of it out of this repository: hunch private --migrate\n  record sensitive items with private:true (any hunch_record_* tool)\n  override per-shell with HUNCH_PRIVATE_DIR; CI / public PR comments stay public-only."
    : "  UNIFIED: every capture (decisions, bugs, constraints, runbooks) routes HERE — one source of truth\n  across branches, worktrees, teammates, and agents. Override per-shell with HUNCH_PRIVATE_DIR if needed.";
  console.log(
    lead +
    "  ✓ recorded in .hunch/local.json (gitignored) — auto-detected, no env var or shell-profile edit\n" +
    worktreeNote +
    teamNote +
    hookNote +
    migrateNote +
    tail,
  );
  setupComplete = true;
  } finally {
    if (freshSetup && !setupComplete) freshSetup.rollback();
  }
}

program
  .command("private [dir]")
  .description("Keep the memory outside this repository.")
  .option("--repo <url>", "clone a private git repo to use as the store (into ./.hunch-private)")
  .option("--no-hook", "don't switch the post-commit hook to private sync")
  .option("--no-auto-commit", "DON'T auto commit+push the overlay after each capture (default: ON — fully automated two-way sync, never push by hand)")
  .option("--sync", "flush the configured private store now (git add+commit+push) — catches records made via MCP between commits")
  .option("--keep-public", "leave the memory in this repository: only commit captures and records marked private go to the overlay")
  .option("--migrate", "move the memory out even where .hunch/config.json says what stays public (without that setting it is moved anyway)")
  .action((dir: string | undefined, opts: OverlaySetupOpts) => configureOverlay(dir, opts, "private"));

program
  .command("shared [dir]")
  .description("Keep the project's memory in one repository the whole team uses.")
  .option("--repo <url>", "clone a git repo to use as the shared memory store (into ./.hunch-private)")
  .option("--no-hook", "don't switch the post-commit hook to overlay sync")
  .option("--no-auto-commit", "DON'T auto commit+push the overlay after each capture (default: ON — fully automated two-way sync)")
  .option("--sync", "flush the configured overlay store now (git add+commit+push)")
  .option("--migrate", "ONE-TIME: move this repo's EXISTING public .hunch memory into the shared overlay, then make the public repo code-only")
  .option("--trust", "trust the shared store advertised in the committed .hunch/team.json on this machine, then connect to it")
  .action((dir: string | undefined, opts: OverlaySetupOpts) => configureOverlay(dir, opts, "shared"));

// ---- memory-policy (dec_66636a2b1b) -----------------------------------------
const CONSTITUTION_DIRS = ["policies", "proofs", "plans", "evidence", "corpora", "dispositions", "shadow"];
const memoryPolicyCmd = program
  .command("memory-policy")
  .description("See which records live in this repository and which live outside it.");

memoryPolicyCmd
  .command("status")
  .description("Show where records go now.")
  .action(() => {
    const root = findRoot();
    const store = new HunchStore(hunchPaths(root)), policy = store.memoryPolicy;
    const remembered = policy.home === "overlay" && readConfig(hunchPaths(root)).memory === undefined;
    const problem = memoryPolicyProblem(hunchPaths(root));
    if (problem) {
      console.log(unreadablePolicyLine(problem));
      process.exitCode = 1;
    } else console.log(policy.home === "overlay"
      ? `memory policy: home=overlay; public kinds: ${[...policy.publicKinds].join(", ")}${remembered ? " (kept by this clone; this branch's .hunch/config.json doesn't say it)" : ""}`
      : "memory policy: home=repo");
    if (policy.unknownKinds.length) console.log(unknownPublicKindsWarning(policy.unknownKinds));
    const notCommitted = problem ? null : policyNotCommitted(root);
    if (notCommitted) console.log(describePolicyNotCommitted(notCommitted));
    try {
      console.log(store.privateDir
        ? `overlay:       ${store.privateDir} (${store.mode}; source: ${store.overlaySource})`
        : "overlay:       none configured");
    } finally {
      store.close();
    }
    const { entry: profile, conflict } = resolveRepoProfile(root);
    const repoId = repoIdOf(root);
    const identity = [repoProfileKey(root), repoId && `repo id ${repoId}`].filter(Boolean).join(" / ");
    console.log(profile
      ? `profile:       ${profile.privateDir} (${profile.mode}, auto-commit ${profile.autoCommit ? "on" : "off"}${profile.updated_at ? `, updated ${profile.updated_at}` : ""})`
      : `profile:       none for ${identity || "this checkout (no origin remote, no repo_id)"}`);
    if (conflict) console.log(`profile:       ⚠ ${conflict}`);
  });

memoryPolicyCmd
  .command("check")
  .description("Fail when a branch adds a record that belongs outside this repository.")
  .option("--base <ref>", "the ref the branch is compared against", "origin/main")
  .action((opts: { base: string }) => {
    const root = findRoot();
    // Never open the store: public CI has no overlay, and the gate only judges paths.
    // Fail before judging policy: an unfetched base would otherwise read as "no policy"
    // and skip the base-side rule below.
    if (!revExists(opts.base, root)) return fail(`base ref "${opts.base}" not found — fetch it before running the memory policy check`);
    // The branch is judged by the stricter of its own policy and the base's, so a branch
    // cannot lift the gate by dropping the policy in the same change.
    // An unreadable head config fails: the branch's intent is unknown. An unreadable base
    // config is judged as the strictest policy (home=overlay, default public kinds), so a
    // branch that only repairs it merges while dropping it lifts nothing.
    const headProblem = memoryPolicyProblem(hunchPaths(root));
    if (headProblem) return fail(`${headProblem}, so the memory policy cannot be judged — fix the file`);
    let baseConfig: Pick<HunchConfig, "memory"> = {};
    const baseText = fileAtRef(opts.base, ".hunch/config.json", root);
    if (baseText) {
      const baseProblem = memoryConfigTextProblem(baseText);
      if (baseProblem) {
        console.log(`⚠ base ${opts.base}: ${baseProblem}; judging it as home=overlay`);
        baseConfig = { memory: { home: "overlay" } };
      } else baseConfig = parseConfigText(baseText) as Pick<HunchConfig, "memory">;
    }
    // Deletions are allowed (rangeFilesOrNull excludes them): removing a public record is
    // the migration direction.
    const changed = rangeFilesOrNull(opts.base, root);
    if (changed === null) return fail(`cannot diff ${opts.base}...HEAD (no merge base?) — fetch full history before running the memory policy check`);
    // Constitution artifacts are public or private per record (data_class), not per policy,
    // and the repository refuses to write a non-public one into the public home, so one
    // committed here as non-public was written around it: a leak under any policy. Hunch's
    // writers always store data_class, so one without it (which some schemas would read as
    // public) must declare it before it is committed.
    const artifactProblems = changed.flatMap((path) => {
      const parts = path.split("/");
      if (parts[0] !== ".hunch" || parts.length < 3 || !CONSTITUTION_DIRS.includes(parts[1]!) || !path.endsWith(".json")) return [];
      let record: unknown;
      try { record = parseConfigText(fileAtRef("HEAD", path, root) ?? ""); }
      catch { return [`${path} (not readable JSON)`]; }
      const dataClass = record && typeof record === "object" ? (record as { data_class?: unknown }).data_class : undefined;
      return dataClass === "public" ? [] : [`${path} (data_class ${dataClass === undefined ? "missing" : JSON.stringify(dataClass)})`];
    });
    if (artifactProblems.length) {
      console.log(`⛔ memory policy: ${artifactProblems.length} constitution artifact(s) committed public without data_class "public" since ${opts.base}:`);
      for (const problem of artifactProblems) console.log(`  ${problem}`);
      console.log("Fix: move them to the private overlay (data_class private/secret lives there), or declare data_class \"public\" if they are meant to be public.");
      process.exitCode = 1;
    }
    const policies = [memoryPolicy(readConfig(hunchPaths(root))), memoryPolicy(baseConfig)].filter((p) => p.home === "overlay");
    if (!policies.length) {
      console.log("no overlay memory policy");
      return;
    }
    const policy = { home: "overlay" as const, publicKinds: new Set([...policies[0]!.publicKinds].filter((k) => policies.every((p) => p.publicKinds.has(k)))) };
    // The state ledger (.hunch/changes/) lives with the partition's records, so under an
    // overlay policy it is overlay-homed too.
    const kinds = [...ENTITY_KINDS, CHANGES_DIR] as readonly string[];
    const offending = changed.filter((path) => {
      const parts = path.split("/");
      // A file at `.hunch/<kind>` itself is checked too: it can carry records just as well.
      return parts[0] === ".hunch" && parts.length >= 2 && kinds.includes(parts[1]!) && !policy.publicKinds.has(parts[1]!);
    });
    if (!offending.length) {
      console.log(`✓ memory policy: no overlay-homed record added or modified in the public store since ${opts.base}`);
      return;
    }
    console.log(`⛔ memory policy: ${offending.length} public record(s) of overlay-homed kinds added or modified since ${opts.base}:`);
    for (const path of offending) console.log(`  ${path}`);
    console.log(`The policy in .hunch/config.json homes every kind except ${[...policy.publicKinds].join(", ")} in the overlay, so these must not be committed here.`);
    console.log("Fix: capture them through the overlay, or move them with `hunch memory-policy migrate` and commit the deletions.");
    process.exitCode = 1;
  });

/** Print what `migrate` did to, and found in, the committed docs: names and ids only, never the
 *  private text. True when a grounding doc still needs work. */
function reportMigratedGrounding(root: string, docs: GroundingMoveRefresh, moved: boolean): boolean {
  if (docs.changed.length) console.log(`grounding docs updated (commit them with the deletions): ${docs.changed.join(", ")}`);
  else if (moved) console.log("grounding docs: none changed");
  const refresh = groundingRefreshSuppressed(root)
    ? "remove those rule lines by hand (Hunch does not refresh docs in a linked worktree whose .hunch/ is not tracked)"
    : "run `hunch grounding --refresh --force`";
  for (const { doc, error } of docs.failed) console.log(`⛔ ${doc} could not be updated and may still show private records: ${error}. Finish: fix that, then ${refresh}`);
  for (const { doc, ids, outside } of docs.published) {
    console.log(`⛔ ${doc} STILL PUBLISHES private record(s): ${ids.join(", ")}. Finish: ${outside ? "remove those rule lines by hand (they are outside Hunch's block)" : refresh}`);
  }
  if (!docs.generated) console.log("⚠ generated wiki pages and exports were not checked for private records (git grep failed)");
  else if (docs.generated.length) console.log(`⚠ generated files that may still show private records: ${docs.generated.join(", ")}. Regenerate them with \`hunch wiki --heal\`, \`hunch export-adr\` or \`hunch export-hld\``);
  return docs.failed.length > 0 || docs.published.length > 0;
}

memoryPolicyCmd
  .command("migrate")
  .description("Move such records to their place.")
  .option("--dry-run", "list what would move and write nothing")
  .action((opts: { dryRun?: boolean }) => {
    const root = findRoot();
    const store = new HunchStore(hunchPaths(root));
    try {
      if (store.memoryPolicy.home !== "overlay") {
        console.log("no overlay memory policy — nothing to migrate");
        return;
      }
      if (!store.privateDir) {
        return fail("Refused: memory-policy migrate needs an overlay to move records into, and none is configured. Configure one with `hunch private <dir>`, `hunch shared --repo <url>`, or HUNCH_PRIVATE_DIR; nothing was moved.");
      }
      const { moved, conflicts, leftovers, skipped } = moveToOverlay(store, { dryRun: opts.dryRun, log: (line) => console.log(line) });
      console.log(opts.dryRun
        ? `${moved.length} record(s) would move to ${store.privateDir}; nothing was written`
        : `${moved.length} record(s) moved to ${store.privateDir}; review, then commit the public deletions (and the overlay)`);
      if (conflicts) console.log(`⛔ ${conflicts} conflicting record(s) were not moved`);
      if (leftovers) console.log(`⛔ ${leftovers} record(s) still have a public copy in a misnamed file`);
      if (skipped) console.log(`⛔ ${skipped} public file(s) the loader skipped stay public`);
      // A private record's text must not stay published in the committed docs, so this refresh goes past the
      // #674 guard. Checked on every run: an earlier run may have moved the records and failed on a doc.
      const docsUnfinished = !opts.dryRun && reportMigratedGrounding(root, refreshGroundingAfterMove(root, store, moved.length > 0), moved.length > 0);
      if (conflicts || leftovers || skipped || docsUnfinished) process.exitCode = 1;
    } finally {
      store.close();
    }
  });

memoryPolicyCmd
  .command("strays")
  .description("List records left behind in this copy or a worktree.")
  .option("--import", "copy missing records into the overlay; quarantine differing or unreadable files under <overlay>/strays/ for a human")
  .action((opts: { import?: boolean }) => {
    const root = findRoot();
    const store = new HunchStore(hunchPaths(root));
    try {
      if (store.memoryPolicyProblem) return fail(`refused: ${store.memoryPolicyProblem}`);
      if (store.memoryPolicy.home !== "overlay") {
        console.log("no overlay memory policy — nothing is overlay-homed");
        return;
      }
      if (!store.privateDir) {
        return fail("Refused: the memory policy homes records in an overlay, but no overlay is configured. Configure one with `hunch private <dir>`, `hunch shared --repo <url>`, or HUNCH_PRIVATE_DIR.");
      }
      const scan = findStrays(store, root);
      if (scan.refused) return fail(`refused: ${scan.refused}`);
      for (const s of scan.strays) {
        console.log(`• [${s.status}] ${s.kind} ${s.id ?? "(no id)"}  ${s.source}${s.note ? ` — ${s.note}` : ""}`);
      }
      if (!scan.strays.length) console.log(`no strays — every overlay-homed record in this repo's checkouts is in ${scan.home}`);
      if (scan.tracked) console.log(`${scan.tracked} committed record(s) of overlay-homed kinds — hunch memory-policy migrate moves them`);
      if (!opts.import || !scan.strays.length) return;
      const result = importStrays(store, scan);
      for (const q of result.quarantined) console.log(`  quarantined ${q.stray.kind} ${q.stray.id ?? "(no id)"} → ${q.file}`);
      for (const x of result.failed) console.error(`  ⛔ ${x.stray.kind} ${x.stray.id ?? "(no id)"}: ${x.error}`);
      console.log(`imported ${result.imported.length}, quarantined ${result.quarantined.length}, failed ${result.failed.length}`);
      if (result.failed.length) process.exitCode = 1;
    } finally {
      store.close();
    }
  });

memoryPolicyCmd
  .command("forget")
  .description("Forget where this machine keeps the memory of this project.")
  .action(() => {
    const root = findRoot();
    const key = repoProfileKey(root);
    const refused = repoIdForgetConflict(root);
    if (removeRepoProfile(root)) {
      console.log(`removed the machine profile entry for ${key || "this checkout's repo_id"}`);
      if (refused) console.error(`⚠ kept ${refused}`);
    } else if (refused) {
      console.error(`refused: ${refused}`);
      process.exitCode = 1;
    } else console.log(`no profile entry for ${key || "this checkout (no origin remote)"}`);
  });

// ---- worktree (one-command worktree wired into Hunch) ----------------------
program
  .command("worktree <path>")
  .description("Create a git worktree that already has the project's memory.")
  .option("-b, --branch <name>", "create the worktree on a NEW branch")
  .option("--no-share", "don't register the overlay at the git common dir (the worktree won't see private memory)")
  .option("--no-index", "don't build the new worktree's code graph (skip if you'll index later)")
  .action((path: string, opts: { branch?: string; share: boolean; index: boolean }) => {
    const root = findRoot();
    if (!isGitRepo(root)) return fail("`hunch worktree` needs a git repo");
    const dest = resolve(root, path);
    if (existsSync(dest)) return fail(`path already exists: ${dest}`);
    // Validate the advertised team route before `git worktree add` creates any
    // external state. A dead/mismatched overlay must not turn this command into
    // an implicit public-memory initializer in the new checkout.
    const rootStore = openTeamStore(root).store;
    const overlay = rootStore.privateDir;
    const autoCommit = rootStore.privateAutoCommit;
    const overlayMode = rootStore.mode === "shared" ? "shared" : "private";
    rootStore.close();
    clearTrackedStore();
    // 1) create the worktree (on a new branch if asked, else a checkout of HEAD)
    const r = spawnSync("git", ["-C", root, "worktree", "add", ...(opts.branch ? ["-b", opts.branch] : []), dest], { stdio: "inherit" });
    if (r.status !== 0) return fail("git worktree add failed");
    // 2) register the overlay at the SHARED git common dir so the new worktree (and every
    //    other) auto-discovers the same memory — also backfills pre-0.32 single-worktree setups.
    let shareNote: string;
    if (!opts.share) {
      shareNote = `  · --no-share — the worktree will NOT see private memory`;
    } else if (overlay && ensureSharedOverlayPointer(root, overlay, autoCommit, overlayMode, true)) {
      shareNote = `  ✓ memory shared via the git common dir — this worktree sees the same decisions / bugs / constraints`;
    } else if (overlay) {
      shareNote = `  · could not register the shared overlay pointer (no git common dir?)`;
    } else {
      shareNote = "  ✓ the memory is part of this repository, so the worktree has what its branch has committed";
    }
    // 3) build the new worktree's CODE GRAPH (symbols/edges → blast-radius / dependents).
    //    Indexed IN-PROCESS (uses THIS install's tree-sitter, so the worktree needs no
    //    node_modules) and ONLY when the graph isn't already committed in the checkout —
    //    re-parsing a normal repo would just dirty its tracked .hunch/*.json. Writes the
    //    derived (gitignored) index, never the working tree.
    let indexNote = "";
    if (opts.index !== false) {
      const wstore = openTeamStore(dest).store;
      try {
        wstore.json.ensureDirs();
        if (wstore.json.loadAll("symbols").length === 0) {
          const res = indexRepo(wstore, dest, { source: { kind: "commit", ref: "HEAD" } });
          wstore.reindex();
          indexNote = `\n  ✓ indexed ${res.files} file(s) → ${res.symbols} symbols — blast-radius ready (code graph isn't committed here)`;
        } else {
          wstore.reindex(); // committed graph already in the checkout → just build the derived SQLite
          indexNote = `\n  ✓ code graph present in the checkout — blast-radius ready`;
        }
      } catch (error) {
        // The code graph is this command's CONVENIENCE; the worktree + branch
        // are its promise, and git has already created them. A dead native
        // parser (loaded on first parse, so it surfaces here rather than at
        // import) used to abort between the two: no success line, the ledger
        // step skipped, and a re-run then hitting "path already exists" with no
        // way forward. Downgrade it to the same note channel the other optional
        // steps use — the worktree stands, the user is told the index was
        // skipped and why, and `hunch index` there fixes it once TMPDIR/the
        // install is sound. Anything else is still a real failure of this step.
        if (!isParserLoadError(error)) throw error;
        indexNote = `\n  · code graph skipped — ${(error as Error).message}\n    (the worktree is ready; run \`hunch index\` there once the parser loads)`;
      } finally {
        wstore.close();
        clearTrackedStore();
      }
    }
    // 4) the workspace ledger: the new worktree is exactly what other machines want to know about.
    let ledgerNote = "";
    try {
      const lstore = openTeamStore(root).store;
      try {
        const out = recordWorkspaceSnapshot(lstore, root);
        if (out.status === "written") ledgerNote = `\n  ✓ workspace ledger updated (${out.record.worktrees.length} worktree(s) on this machine → ${out.home === "private" ? "overlay" : "public .hunch/"})`;
      } finally { lstore.close(); clearTrackedStore(); }
    } catch { /* the ledger is a side effect; the worktree itself is what this command promised */ }
    console.log(
      `✓ worktree created → ${dest}${opts.branch ? ` (new branch ${opts.branch})` : ""}\n` +
      `${shareNote}${indexNote}${ledgerNote}\n` +
      `  hooks + MCP server are shared (worktree-aware) — open your assistant in the new worktree to start.\n` +
      `  (needs \`hunch\` installed globally; a worktree has no node_modules of its own)`,
    );
  });

// ---- workspaces / branches (workspace ledger — docs/workspace-ledger.md) ---------------
// One shared code path (src/integrations/workspaceLedger.ts): this machine is always read
// LIVE from git, other machines from the store, and stored records are display-only.
const workspacesCmd = program
  .command("workspaces")
  .description("See which worktrees are open on which machine.");

workspacesCmd
  .command("list", { isDefault: true })
  .description("List the worktrees on every machine.")
  .option("--machine <label>", "only this machine")
  .option("--branch <name>", "only worktrees on this branch")
  .option("--fetch", "run `git fetch --prune` first (network; off by default)")
  .option("--json", "emit the rows as JSON")
  .action(async (opts: { machine?: string; branch?: string; fetch?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch workspaces` needs a git repo");
      const view = workspaceLedgerView(store, root, { fetch: opts.fetch, localChanges: true, scans: await scanWorktreesAsync(root) });
      let rows = worktreeRows(view.records, { staleAfterDays: view.config.stale_after_days });
      if (opts.machine) rows = rows.filter((r) => r.machine === opts.machine);
      if (opts.branch) rows = rows.filter((r) => r.branch === opts.branch);
      if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, worktrees: rows, local_changes: localChangeRows(view.local), same_branch: view.local?.sameBranch ?? [] }, null, 2));
      console.log(renderWorktreeTable(view, rows));
    } finally {
      store.close();
    }
  });

workspacesCmd
  .command("snapshot")
  .description("Record this machine's worktrees and branches.")
  .option("--fetch", "run `git fetch --prune` first (network; off by default)")
  .option("--dry-run", "print the record that WOULD be written and write nothing")
  .option("--json", "print the record as JSON")
  .option("--quiet", "no output on success (for hooks)")
  .action((opts: { fetch?: boolean; dryRun?: boolean; json?: boolean; quiet?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch workspaces snapshot` needs a git repo");
      // The post-checkout hook runs this: a new worktree, or a switch from a branch that still
      // tracked the graph, leaves none on disk.
      if (!opts.dryRun) stowWaiting(hunchPaths(root).hunch);
      if (!opts.dryRun) { try { refreshLocalIndex(store, root); } catch { /* the ledger does not depend on it */ } }
      const out = recordWorkspaceSnapshot(store, root, { fetch: opts.fetch, dryRun: opts.dryRun });
      const record = out.status === "off" || out.status === "private" ? null : out.record;
      if (opts.json || (opts.dryRun && record)) console.log(JSON.stringify(record, null, 2));
      const say = opts.json ? console.error : console.log; // with --json, stdout is the record alone
      if (opts.quiet || out.status === "dry-run") return;
      switch (out.status) {
        case "private":
          return say("Working privately (hunch work): this machine's branches stay on it, nothing recorded.");
        case "off":
          return say("workspaces.publish is \"off\" in .hunch/config.json — nothing recorded.");
        case "no-home":
          say("No memory overlay is configured, so this machine's record is not written (queries read this machine live).");
          say("  · run `hunch private` or `hunch shared --repo <url>` to sync workspaces across machines");
          return say("  · or set .hunch/config.json {\"workspaces\":{\"publish_public\":true}} to commit it into this repo's .hunch/");
        case "unchanged":
          return say(`✓ unchanged since ${out.previous.observed_at} (${out.record.id}) — nothing written`);
        case "deferred":
          return say(out.reason === "detached-head"
            ? "deferred: HEAD is detached — the next checkout or ledger read records this machine"
            : "deferred: a git operation is in progress — the next checkout or ledger read records this machine");
        case "collision":
          // The capture is routed to the overlay, so the only home it can collide with is
          // this repo's committed `.hunch/`. `forget` refuses that record (an additive pump
          // never stages a deletion), so the recipe here is the manual git removal.
          return fail(`not written: ${out.reason}\n  the stale copy lives in this repo's .hunch/ — remove it by hand, then snapshot again:\n${publicWorkspaceRemovalRecipe(out.record.id, out.record.machine.label)}`);
        case "written":
          return say(`✓ recorded ${out.record.worktrees.length} worktree(s), ${out.record.branches.length} branch(es) as ${out.record.machine.label} (${out.record.id}, publish=${out.record.publish}) → ${out.home === "private" ? "overlay" : "public .hunch/"}${out.flushed ? `, ${out.flushed}` : ""}`);
      }
    } finally {
      store.close();
    }
  });

workspacesCmd
  .command("prune")
  .description("List branches and worktrees that are safe to delete.")
  .option("--apply", "execute this machine's commands (asks for confirmation; --yes in a non-interactive shell)")
  .option("--yes", "skip the confirmation prompt (required with --apply when stdin is not a terminal)")
  .option("--fetch", "run `git fetch --prune` first (network; off by default)")
  .option("--json", "emit the plan (and results) as JSON")
  .action(async (opts: { apply?: boolean; yes?: boolean; fetch?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch workspaces prune` needs a git repo");
      const view = workspaceLedgerView(store, root, { fetch: opts.fetch, scans: await scanWorktreesAsync(root) });
      const plan = prunePlanFor(view, root);
      if (!opts.apply) {
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan }, null, 2));
        console.log(renderPrunePlan(view, plan));
        return console.log(plan.local.length ? "\n(dry run — `hunch workspaces prune --apply` runs this machine's commands after confirmation)" : "\n(dry run — nothing to apply on this machine)");
      }
      if (!plan.local.length) {
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan, results: [] }, null, 2));
        console.log(renderPrunePlan(view, plan));
        return console.log("\nnothing to apply on this machine");
      }
      if (!opts.json) console.log(renderPrunePlan(view, plan));
      if (!opts.yes) {
        const ok = await confirmPrune(pruneConfirmQuestion(view, plan));
        if (!ok) return fail(process.stdin.isTTY ? "not confirmed — nothing was deleted" : "refusing to apply without confirmation: stdin is not a terminal; pass --yes to confirm explicitly");
      }
      const results = applyPrune(root, plan.local);
      // Memory follows what actually happened: re-snapshot so other machines see the change.
      // Best effort — the deletions above are real whatever the ledger write says.
      let recorded: string;
      try { recorded = recordWorkspaceSnapshot(store, root).status; } catch (error) { recorded = `failed: ${(error as Error).message}`; }
      if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan, results, recorded }, null, 2));
      console.log("");
      for (const r of results) console.log(`  ${r.outcome === "deleted" ? "✓" : r.outcome === "skipped" ? "–" : "✗"} ${r.step.branch}: ${r.detail}`);
      const failed = results.filter((r) => r.outcome === "failed").length;
      const skipped = results.filter((r) => r.outcome === "skipped").length;
      const ledger = recorded === "written" ? " · ledger updated" : recorded === "unchanged" || recorded === "no-home" || recorded === "off" ? "" : recorded === "deferred" ? " · ledger deferred (git operation in progress or detached HEAD)" : ` · ledger not updated (${recorded})`;
      console.log(`\n${results.length - failed - skipped} deleted, ${skipped ? `${skipped} skipped (nothing changed), ` : ""}${failed} refused by git${ledger}`);
      if (failed || skipped) process.exitCode = 1;
    } finally {
      store.close();
    }
  });

workspacesCmd
  .command("label [label]")
  .description("Show or set this machine's name.")
  .action((label?: string) => {
    const identity = label ? setMachineLabel(label) : loadOrCreateMachine();
    console.log(`${identity.label}  (${identity.id}, ${machineFile()})`);
    const leak = labelLeaksIdentity(identity.label);
    if (leak) console.log(`  ⚠ the label equals this machine's ${leak}; in a shared store every teammate sees it`);
  });

workspacesCmd
  .command("forget <machine>")
  .description("Remove a machine you no longer use.")
  .action((machine: string) => {
    const { store, root } = storeFor();
    try {
      const victims = store.recs("workspaces").filter((r) => r.machine.label === machine || r.machine.id === machine || r.id === machine);
      if (!victims.length) return fail(`no workspace record for "${machine}" — \`hunch workspaces\` lists the machines in memory`);
      // Decide each record's home BEFORE deleting anything, then flush exactly those homes.
      // A PUBLIC record (workspaces.publish_public) is refused rather than deleted: the
      // memory pump never stages a tracked deletion, so removing the file here would strand
      // `D .hunch/workspaces/<id>.json` and wedge every later auto-commit — see
      // publicWorkspaceRemovalRecipe.
      const overlay = victims.filter((v) => store.getPrivateRec("workspaces", v.id));
      const refused = victims.filter((v) => !store.getPrivateRec("workspaces", v.id));
      for (const v of overlay) store.deleteWhereItLives("workspaces", v.id);
      if (overlay.length) {
        pumpMemoryHome(store, root, "private", `hunch: forget workspace ${machine}`);
        console.log(`✓ forgot ${overlay.length} record(s) for ${machine}`);
      }
      for (const v of refused) {
        console.log(
          `refused: ${v.id} (${v.machine.label}) lives in this repo's .hunch/ — Hunch publication is additive and never stages a deletion, so it is removed by hand:\n`
          + publicWorkspaceRemovalRecipe(v.id, v.machine.label),
        );
      }
      if (refused.length && !overlay.length) process.exitCode = 1;
    } finally {
      store.close();
    }
  });

program
  .command("branches")
  .description("List every branch: merged, pushed, or with unsaved changes.")
  .option("--merged", "only branches proven merged")
  .option("--unpushed", "only branches with no upstream")
  .option("--stale <days>", "only branches whose last commit is older than N days")
  .option("--machine <label>", "only branches present on this machine")
  .option("--fetch", "run `git fetch --prune` first (network; off by default)")
  .option("--json", "emit the rows as JSON")
  .action(async (opts: { merged?: boolean; unpushed?: boolean; stale?: string; machine?: string; fetch?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch branches` needs a git repo");
      const view = workspaceLedgerView(store, root, { fetch: opts.fetch, scans: await scanWorktreesAsync(root) });
      const now = new Date();
      let rows = branchRows(view.records, { staleAfterDays: view.config.stale_after_days, now });
      if (opts.merged) rows = rows.filter((r) => r.merged.status === "merged");
      if (opts.unpushed) rows = rows.filter((r) => r.upstream === null);
      if (opts.machine) rows = rows.filter((r) => r.machines.includes(opts.machine!));
      if (opts.stale) {
        const days = Number(opts.stale);
        if (!Number.isFinite(days) || days < 0) return fail("--stale takes a number of days");
        rows = rows.filter((r) => !r.last_commit_at || now.getTime() - Date.parse(r.last_commit_at) > days * 86_400_000);
      }
      if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, branches: rows }, null, 2));
      console.log(renderBranchTable(view, rows));
    } finally {
      store.close();
    }
  });

// ---- query ----------------------------------------------------------------
program
  .command("query")
  .description("Search the memory and the code by words.")
  .argument("<question...>", "what to search for")
  .option("--semantic", "blend in local semantic search (requires `hunch embed`)")
  .action(async (parts: string[], opts: { semantic?: boolean }) => {
    const { store } = storeFor();
    store.reindexIfMoved(); // reflect any out-of-band JSON edits before searching
    const q = parts.join(" ");
    let hits;
    let how = "";
    if (opts.semantic) {
      // Same gate hybridSearch uses internally (store.semanticReady), so the flag's
      // messaging can't drift from what actually runs. If unusable, say so and use FTS
      // rather than silently returning identical keyword results under the flag.
      const emb = await selectEmbedder();
      if (!store.semanticReady(emb)) {
        console.log("· semantic search isn't enabled yet — run `hunch embed` (using keyword search for now).\n");
        hits = store.rankedSearch(q, 12);
      } else {
        hits = await store.hybridSearch(q, 12, { embedder: emb });
        how = " (semantic + keyword)";
      }
    } else {
      hits = store.rankedSearch(q, 12);
    }
    if (!hits.length) {
      console.log(`No matches for "${q}".`);
    } else {
      console.log(`Top matches for "${q}"${how}:\n`);
      const record = store.toldRecords();
      for (const h of hits) console.log(formatSearchHit(h, isStateKind(h.kind) || h.kind === "decisions" || h.kind === "constraints" ? record(h.ref) : undefined, isPrivateHere(store, h.ref)));
    }
    store.close();
  });

// ---- eval (retrieval quality; measures the graph-stream lift) --------------
program
  .command("eval")
  .description("Measure search quality on your own list of questions.")
  .option("--file <path>", "golden set JSON — retrieval: [{ query, expected }]; guards: [{ name, files, expect }]; grounding: [{ name, prompt, eligible, allowed? }]")
  .option("--guards", "score the GUARDS instead of retrieval: did the gate block the bad changes and pass the good ones?")
  .option("--grounding", "score what the prompt hook DELIVERS per task: precision (delivered records that belong) and recall (needed records delivered)")
  .option("--generate", "with --guards: scaffold a starter golden set from the live graph (and run it)")
  .option("--k <n>", "top-k cutoff", "10")
  .option("--semantic", "also blend the semantic stream (requires `hunch embed`; default is deterministic FTS + graph)")
  .option("--kind <kind>", "restrict scoring to one record kind (e.g. runbooks) — scoped retrieval")
  .action(async (opts: { file?: string; guards?: boolean; grounding?: boolean; generate?: boolean; k: string; semantic?: boolean; kind?: string }) => {
    const { store, root } = storeFor();
    store.reindexIfMoved(); // reflect any out-of-band JSON edits before scoring

    // ── Grounding eval: replay each prompt through the SAME selectForTask call the
    //    prompt hook makes, over the live records, and score what it qualifies. ──
    if (opts.grounding) {
      if (opts.guards) { store.close(); return fail("--grounding and --guards are separate evals; pass one"); }
      if (!opts.file) { store.close(); return fail("grounding eval needs --file <golden.json>"); }
      let gcases;
      try {
        gcases = loadGroundingCases(readFileSync(opts.file, "utf8"));
      } catch (e) {
        store.close();
        return fail(`grounding eval: ${(e as Error).message}`);
      }
      if (!gcases.length) { store.close(); return fail("golden set is empty"); }
      const r = evaluateGroundingSelection(liveSelectionRecords({
        decisions: store.recs("decisions"),
        bugs: store.recs("bugs"),
        constraints: store.recs("constraints"),
        findings: store.recs("findings"),
      }), gcases, { root, pathExists: (p) => existsSync(join(root, p)) });
      const a = r.aggregate;
      const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
      console.log(`Grounding eval over ${a.cases} case(s) — what the prompt hook delivers for each task\n`);
      console.log(`  PRECISION  ${pct(a.precision).padStart(6)}  over ${a.precision_cases} judged case(s) — delivered records that belong`);
      console.log(`  RECALL     ${pct(a.recall).padStart(6)}  over ${a.recall_cases} case(s) — needed records delivered\n`);
      const off = r.cases.filter((c) => c.missed.length || c.false_positives.length);
      if (off.length) {
        console.log(`  ${off.length} case(s) to review (curate the case, or tune the selector):`);
        for (const c of off.slice(0, 12)) {
          const parts = [c.missed.length ? `missed ${c.missed.join(", ")}` : "", c.false_positives.length ? `unexpected ${c.false_positives.join(", ")}` : ""].filter(Boolean);
          console.log(`    · ${c.name} — ${parts.join("; ")}`);
        }
        if (off.length > 12) console.log(`    … +${off.length - 12} more`);
      } else {
        console.log(`  ✓ every case delivered exactly its eligible records.`);
      }
      store.close();
      return;
    }

    // ── Guard eval: did the gate BLOCK the bad changes and PASS the good ones? Runs each
    //    case through the SAME buildCheckReport → verdict path the live guards use. ──
    if (opts.guards) {
      if (!opts.generate && !opts.file) { store.close(); return fail("guard eval needs --file <golden.json> or --generate"); }
      let gcases;
      try {
        gcases = opts.generate ? generateGuardCases(store) : loadGuardCases(readFileSync(opts.file!, "utf8"));
      } catch (e) {
        store.close();
        return fail(`guard eval: ${(e as Error).message}`);
      }
      if (!gcases.length) { store.close(); return fail("no guard cases — `--generate` needs vouched blocking constraints in the graph, or pass --file"); }
      if (opts.generate && opts.file) writeFileAtomic(opts.file, JSON.stringify(gcases, null, 2) + "\n");
      const r = evalGuards(store, gcases);
      const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(0)}%` : "—");
      console.log(`Guard eval over ${r.total} case(s) — does the gate catch bad changes and stay quiet on good ones?\n`);
      console.log(`  CAUGHT          ${r.surfaced}/${r.shouldSurface} changes to guarded code surfaced   (${pct(r.surfaced, r.shouldSurface)})  — nothing slips silently through`);
      console.log(`     └ of those   ${r.hardBlocked} hard-block the merge, ${r.surfaced - r.hardBlocked} warn   — stale/low-confidence rules warn; re-verify to harden`);
      console.log(`  FALSE-POSITIVE  ${r.falsePositives}/${r.shouldPass} unrelated changes flagged           (${pct(r.falsePositives, r.shouldPass)} — lower is safer to enable)`);
      console.log(`  ACCURACY        ${(r.accuracy * 100).toFixed(0)}% exact verdict match\n`);
      const wrong = r.perCase.filter((p) => !p.ok);
      if (wrong.length) {
        console.log(`  ${wrong.length} mismatch(es) to review (relabel a generated case, or fix a guard):`);
        for (const w of wrong.slice(0, 12)) console.log(`    · ${w.name} — expected ${w.expect}, got ${w.got}`);
      } else {
        console.log(`  ✓ every case matched its expected verdict.`);
      }
      store.close();
      return;
    }

    // ── Retrieval eval (default) ──
    if (!opts.file) { store.close(); return fail("retrieval eval needs --file <golden.json> (or use --guards)"); }
    let cases;
    try {
      cases = loadGoldenSet(readFileSync(opts.file!, "utf8"));
    } catch (e) {
      store.close();
      return fail(`could not load golden set: ${(e as Error).message}`);
    }
    if (!cases.length) { store.close(); return fail("golden set is empty"); }
    const k = Math.max(1, parseInt(opts.k, 10) || 10);
    // Default is deterministic (FTS + graph, no model). --semantic only adds the
    // semantic leg when embeddings actually exist; otherwise it's still FTS + graph.
    const embedder = opts.semantic ? await selectEmbedder() : undefined;
    const evalOpts = { k, embedder, kind: opts.kind };
    const off = await evaluateRetrieval(store, cases, { ...evalOpts, graphWeight: 0 });
    const traversal = await evaluateTraversalLift(store, cases, evalOpts);
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    const dpt = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}pt`;
    const dnum = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(3)}`;
    console.log(`Eval over ${cases.length} case(s), k=${k}${opts.semantic ? " (semantic + graph + FTS)" : " (FTS + graph)"}\n`);
    console.log(`                Recall@${k}    MRR      hit-rate`);
    console.log(`  graph OFF     ${pct(off.recallAtK).padStart(7)}    ${off.mrr.toFixed(3)}    ${pct(off.hitRate)}`);
    console.log(`  graph 1-HOP   ${pct(traversal.oneHop.recallAtK).padStart(7)}    ${traversal.oneHop.mrr.toFixed(3)}    ${pct(traversal.oneHop.hitRate)}`);
    console.log(`  graph BOUNDED ${pct(traversal.bounded.recallAtK).padStart(7)}    ${traversal.bounded.mrr.toFixed(3)}    ${pct(traversal.bounded.hitRate)}`);
    console.log(`  graph LIFT    ${dpt(traversal.bounded.recallAtK - off.recallAtK).padStart(7)}    ${dnum(traversal.bounded.mrr - off.mrr)}`);
    console.log(`  depth LIFT    ${dpt(traversal.recallDelta).padStart(7)}    ${dnum(traversal.mrrDelta)}`);
    const misses = traversal.bounded.perCase.filter((c) => c.found === 0);
    if (misses.length) {
      console.log(`\n  ${misses.length} case(s) with no expected hit — curate or tune:`);
      for (const m of misses.slice(0, 10)) console.log(`    · "${m.query}"`);
    }
    store.close();
  });

// ---- runbook (distill reusable "how" from a commit range; roadmap #5) ------
program
  .command("runbook")
  .description("Save the steps of a recurring task from commits, or find one.")
  .argument("[range]", "commit range for capture: <base>..<head>, or <base> (→ <base>..HEAD)")
  .option("--task <task>", "the recurring task this runbook answers (capture mode)")
  .option("--find <query>", "look up the runbooks that best match a task/intent (scoped retrieval)")
  .option("--semantic", "use semantic retrieval for --find (requires `hunch embed`)")
  .option("--private", "capture into the private overlay (HUNCH_PRIVATE_DIR), not the committed repo")
  .action(async (range: string | undefined, opts: { task?: string; find?: string; semantic?: boolean; private?: boolean }) => {
    const { store, root } = storeFor();
    // Lookup mode: scoped runbook retrieval (search within runbooks, not the whole graph).
    if (opts.find) {
      store.reindexIfMoved(); // reflect out-of-band JSON edits before searching (mirrors `hunch query`)
      const emb = opts.semantic ? await selectEmbedder() : undefined;
      const hits = await store.searchRunbooks(opts.find, 5, { embedder: emb });
      if (!hits.length) console.log(`No runbook matches "${opts.find}".`);
      else { console.log(`Runbooks for "${opts.find}":\n`); for (const h of hits) console.log(`• ${h.ref} — ${h.title}\n    ${h.snippet}`); }
      store.close();
      return;
    }
    // Capture mode.
    if (!range || !opts.task) { store.close(); return fail("capture needs a <range> and --task (or use --find <query> to look up)"); }
    if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
    if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
    const [base, head = "HEAD"] = range.split("..");
    if (!base || !revExists(base, root)) { store.close(); return fail(`base ref "${base ?? ""}" not found (range: ${range})`); }
    // Hunch's own capture commits and store/grounding files are bookkeeping, not steps (#425).
    const commits = rangeCommits(base, root, head);
    const { steps, files } = runbookDraft(commits, rangeFiles(base, root, head));
    if (!steps.length && !files.length) {
      store.close();
      return fail(commits.length
        ? `range ${range} only holds Hunch's own capture commits and files; nothing to draft`
        : `no commits or changes in range ${range}`);
    }
    const now = new Date().toISOString();
    const rec: Runbook = {
      id: runbookId(opts.task),
      task: opts.task,
      trigger: [opts.task],
      steps, // already oldest-first (chronological procedure)
      files,
      gotchas: [],
      outcome: "",
      source_range: range,
      valid_from: now,
      valid_to: null,
      // Deterministic draft (commit subjects + changed files); advisory, low-confidence.
      // Refine steps/gotchas by hand. LLM enrichment is a later tier.
      provenance: { source: "extracted", confidence: 0.5, evidence: [range] },
      date: now,
    };
    const home = store.captureHome(!!opts.private, "runbooks");
    store.putCapture("runbooks", rec, opts.private);
    store.reindex();
    pumpMemoryHome(store, root, home, `hunch: capture runbook ${rec.id}`);
    console.log(`✓ runbook ${rec.id} — "${rec.task}"  (${rec.steps.length} steps, ${rec.files.length} files)${opts.private ? " [private overlay]" : ""}`);
    console.log(dim("  advisory, deterministic draft — refine the steps/gotchas; surfaced via `hunch query` and MCP."));
    store.close();
  });

// ---- capture-comments (inline intent → graph; addendum #2) ----------------
program
  .command("capture-comments")
  .description("Turn `hunch-why:` and `hunch-rule:` comments in code into records.")
  .option("--private", "write captured records into the private overlay (HUNCH_PRIVATE_DIR)")
  .action(async (opts: { private?: boolean }) => {
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
    if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
    const intents = extractInlineIntent(root);
    // Rules from comments enforce only when a person ran this; otherwise they land as unapproved drafts.
    const byPerson = intents.some((i) => i.kind !== "why") ? (await requirePerson("capture rules from comments", "capture-comments")).ok : false;
    let heldBack = 0;
    const now = new Date().toISOString();
    // Decisions and constraints can have different homes under a memory policy, so each
    // kind resolves its own (lazily: a constraint-only file must not need an overlay).
    const homeOf = (kind: "decisions" | "constraints") => store.captureHome(!!opts.private, kind);
    let dec = 0, con = 0;
    for (const it of intents) {
      const ev = [`${it.file}:${it.line}`];
      if (it.kind === "why") {
        const id = decisionId(`inline:${it.file}:${it.text}`);
        // Preserve idempotence only from the selected physical home. A merged
        // overlay-first lookup could copy a private topic/window into a public
        // record with the same deterministic id.
        const prev = store.recsInHome("decisions", homeOf("decisions")).find((d) => d.id === id);
        const rec: Decision = {
          id, title: it.text, topic: prev?.topic ?? null, status: "accepted",
          context: `Captured from an inline hunch-why comment (${it.file}:${it.line}).`,
          decision: it.text, consequences: [], alternatives_rejected: [], rejected_tripwires: [],
          related_components: [], related_files: [it.file], supersedes: null, superseded_by: null,
          caused_by_bug: null, commit: null, valid_from: prev?.valid_from ?? now, valid_to: null,
          retired: { symbols: [], deps: [] },
          // Anyone, an assistant included, can write a comment: only a person at the terminal signs it.
          provenance: byPerson || prev?.provenance.source.split("+").includes("human_confirmed")
            ? { source: "human_confirmed", confidence: 0.9, evidence: ev }
            : { source: "agent_recorded", confidence: 0.75, evidence: ev },
          date: prev?.date ?? now,
        };
        store.putCapture("decisions", rec, opts.private);
        dec++;
      } else {
        const id = constraintId(`inline:${it.file}:${it.text}`);
        const prev = store.recsInHome("constraints", homeOf("constraints")).find((c) => c.id === id);
        // Without a person an existing rule is left exactly as it is (no status or provenance rewrite).
        if (prev && !byPerson) { heldBack++; continue; }
        const rec: Constraint = {
          id, type: "correctness", statement: it.text, scope: [it.file],
          // Advisory by default — an inline rule never auto-blocks a build; raise severity
          // deliberately if you want enforcement. Keeps day-one zero false-positive rage.
          severity: "warning", enforcement: "advisory_v1", match: null, forbids: null,
          rationale: `Captured from an inline hunch-rule comment (${it.file}:${it.line}).`,
          source_decision: null, violations: [], status: byPerson ? "active" : "draft",
          valid_from: prev?.valid_from ?? now, valid_to: null,
          provenance: byPerson ? { source: "human_confirmed", confidence: 0.9, evidence: ev } : { source: "agent_recorded", confidence: 0.75, evidence: ev },
          ...keepLifecycle(prev),
        };
        store.putCapture("constraints", rec, opts.private);
        con++;
      }
    }
    store.reindex();
    let flush: "pushed" | "committed" | "held" | null = null;
    if (dec || con) {
      const message = `hunch: capture ${dec + con} inline intent(s)`;
      if (dec && con && homeOf("decisions") !== homeOf("constraints")) {
        const flushes = [
          flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, undefined, undefined, "decisions"),
          flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, undefined, undefined, "constraints"),
        ];
        flush = flushes.includes("held") ? "held" : flushes[0] ?? flushes[1] ?? null;
      } else {
        flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, undefined, undefined, dec ? "decisions" : "constraints");
      }
    }
    if (!intents.length) console.log("No `hunch-why:` / `hunch-rule:` comments found.");
    else console.log(`✓ captured ${dec} decision(s) + ${con} constraint(s) from inline comments${opts.private ? " [private overlay]" : ""}`);
    if (con && !byPerson) console.log(`  ↳ rules from comments were recorded as DRAFTS (agent_recorded): a person must approve each with "hunch review --confirm <id>" before it is enforced.`);
    if (heldBack) console.log(`  ↳ ${heldBack} existing rule(s) left unchanged: only a person can re-capture a rule that already exists.`);
    if (flush === "held") console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
    store.close();
  });

// ---- derive-rules (markdown hunch:rule markers → constraints) ---------------
program
  .command("derive-rules")
  .description("Read rules out of marked paragraphs in your documents.")
  .argument("[path]", "markdown file or directory to scan (default: every tracked .md file)")
  .option("--dry-run", "report what would change without writing")
  .option("--check", "write nothing; exit 1 when docs and graph disagree (new, edited, or removed markers; malformed markers) — for CI")
  .option("--accept-changes", "also apply rules whose paragraph or attributes changed since import")
  .option("--private", "write derived rules into the private overlay (HUNCH_PRIVATE_DIR)")
  .option("--propose", "ask your subscription coding-assistant CLI to draft rules from UNMARKED prose in <path>; drafts are queued for review, never applied")
  .option("--proposals", "list queued rule proposals")
  .option("--accept <id>", "accept one queued proposal as an active constraint (requires --expect)")
  .option("--expect <hash>", "exact proposal hash printed with the proposal")
  .option("--drop <id>", "drop one queued proposal; it is not proposed again")
  .action(async (pathArg: string | undefined, opts: { dryRun?: boolean; check?: boolean; acceptChanges?: boolean; private?: boolean; propose?: boolean; proposals?: boolean; accept?: string; expect?: string; drop?: string }) => {
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
      if (opts.private && store.refusesPrivate) return fail(PRIVATE_IN_TEAM);
      const modes = [opts.propose, opts.proposals, opts.accept, opts.drop, opts.check].filter(Boolean).length;
      if (modes > 1) return fail("choose one of --propose, --proposals, --accept, --drop, --check");
      if (opts.propose && opts.dryRun) return fail("--dry-run cannot be combined with --propose: drafting still bills your subscription, and proposals never apply until you --accept them");
      if (opts.expect && !opts.accept) return fail("--expect only applies to --accept <id>");
      if (opts.acceptChanges && modes) return fail("--accept-changes cannot be combined with --check, --propose, --proposals, --accept, or --drop");
      if (pathArg && (opts.proposals || opts.accept || opts.drop)) return fail("--proposals, --accept, and --drop work on the queue, not a <path>");
      const hunchDir = hunchPaths(root).hunch;
      const printProposal = (p: DocRuleProposal) => {
        console.log(`  ${p.id} [${p.severity}] ${p.file} — ${p.statement}  (scope: ${p.scope.join(", ")})`);
        console.log(dim(`      “${p.quote}”`));
        console.log(dim(`      accept: hunch derive-rules --accept ${p.id} --expect ${p.hash}${opts.private ? " --private" : ""}   drop: hunch derive-rules --drop ${p.id}`));
      };
      if (opts.proposals || opts.accept || opts.drop) {
        const q = readProposalQueue(hunchDir);
        if (opts.proposals) {
          if (!q.pending.length) console.log("No queued rule proposals.");
          else { console.log(`${q.pending.length} queued rule proposal(s):`); q.pending.forEach(printProposal); }
          return;
        }
        const id = (opts.accept ?? opts.drop)!;
        const p = q.pending.find((x) => x.id === id);
        if (!p) return fail(`no queued proposal ${id} (see \`hunch derive-rules --proposals\`)`);
        const rest = { ...q, pending: q.pending.filter((x) => x.id !== id) };
        if (opts.drop) {
          if (!await gatePerson("drop a rule proposal", id)) return;
          writeProposalQueue(hunchDir, { ...rest, dropped: [...rest.dropped, id] });
          console.log(`✓ dropped proposal ${id}`);
          return;
        }
        if (!opts.expect) return fail("--accept requires --expect <hash> (printed with the proposal)");
        if (!await gatePerson("accept a rule proposal", id)) return;
        let rec: Constraint;
        try {
          rec = acceptProposal(p, opts.expect, createRepoFileReader(root)(p.file), new Date().toISOString());
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error));
        }
        if (store.getRec("constraints", rec.id)) return fail(`constraint ${rec.id} already exists`);
        store.putCapture("constraints", rec, opts.private);
        writeProposalQueue(hunchDir, rest);
        store.reindex();
        if (store.captureHome(!!opts.private, "constraints") === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        const flush = flushCapture(store, hunchDir, !!opts.private, `hunch: accept doc rule proposal ${rec.id}`, undefined, undefined, "constraints");
        console.log(`✓ accepted ${rec.id} [${rec.severity}] as an active constraint (scope: ${rec.scope.join(", ")})${opts.private ? " [private overlay]" : ""}`);
        if (flush === "held") console.log(`  ↳ ${heldNotice(hunchDir)}`);
        return;
      }
      let target = pathArg ? toPosixTarget(repoRelativeTarget(pathArg, root)).replace(/\/+$/, "") : "";
      // "." or the repo root itself means the whole repo, not a path to look up.
      if (target === "." || (target && (isAbsolute(target) || /^[A-Za-z]:/.test(target)) && toPosixTarget(realpathNorm(target)).replace(/\/+$/, "") === toPosixTarget(realpathNorm(root)).replace(/\/+$/, ""))) target = "";
      // Bounded spend: proposals bill the user's subscription per doc, so they need a named target.
      if (opts.propose && !target) return fail("--propose needs an explicit <path> (a doc or docs directory)");
      if (target && !existsSync(join(root, target))) return fail(`path not found: ${pathArg}`);
      const docs = trackedFiles(root, [".md"])
        .map(toPosixTarget)
        .filter((f) => !f.startsWith(".hunch/") && (!target || f === target || f.startsWith(`${target}/`)))
        .sort();
      if (target && !docs.length) return fail(`no tracked markdown under ${target} (derive-rules reads git-tracked docs only)`);
      const read = createRepoFileReader(root);
      if (opts.propose) {
        const provider = await selectProvider({ root });
        if (!provider.draftProse) return fail(`--propose needs a coding-assistant subscription CLI (selected: ${provider.name}); pick one with \`hunch provider <name>\``);
        const now = new Date().toISOString();
        let q = readProposalQueue(hunchDir);
        const fresh: DocRuleProposal[] = [];
        for (const f of docs) {
          const text = read(f);
          if (!text?.trim()) continue;
          let reply: string;
          try {
            reply = await provider.draftProse(proposalPrompt(f, withoutMarkedRules(text, f)));
          } catch (error) {
            console.log(`  ⚠ ${f}: ${provider.name} failed — ${error instanceof Error ? error.message : String(error)}`);
            continue;
          }
          const { proposals, rejected } = validateProposals(extractJson(reply), { file: f, text }, { provider: provider.name, now });
          for (const r of rejected) console.log(dim(`  ✗ dropped: ${r}`));
          fresh.push(...proposals);
        }
        const { queue, added } = enqueueProposals(q, fresh, store.recs("constraints"));
        q = queue;
        if (!opts.dryRun && added.length) writeProposalQueue(hunchDir, q);
        if (!added.length) console.log(`No new rule proposals from ${docs.length} doc(s).`);
        else {
          console.log(`${opts.dryRun ? "dry run: " : ""}${added.length} new rule proposal(s) from ${docs.length} doc(s) via ${provider.name} — none are active until you accept them:`);
          added.forEach(printProposal);
        }
        return;
      }
      const rules: DocRule[] = [];
      const issues: DocRuleIssue[] = [];
      for (const f of docs) {
        const text = read(f);
        if (text === null || !text.includes("hunch:rule")) continue;
        const r = parseDocRules(text, f);
        rules.push(...r.rules);
        issues.push(...r.issues);
      }
      const home = store.captureHome(!!opts.private, "constraints");
      const otherHome = store.captureHome(!opts.private, "constraints");
      const otherHomeIds = new Set(otherHome === home ? [] : store.recsInHome("constraints", otherHome).map((c) => c.id));
      const covers = (src: string) => !target || src === target || src.startsWith(`${target}/`);
      const plan = planDocRules({ rules, issues }, store.recsInHome("constraints", home), covers, otherHomeIds, new Date().toISOString());

      for (const i of plan.issues) console.log(`  ⚠ ${i.file}:${i.line} — ${i.detail}`);
      for (const { rule, next } of plan.create) console.log(`  + ${next.id} [${next.severity}] ${rule.file}:${rule.line} — ${next.statement}  (scope: ${next.scope.join(", ")})`);
      for (const { rule, next } of plan.held) {
        const vanished = plan.orphaned.filter((c) => !recordedDocRuleKey(c) && recordedDocRuleSource(c) === rule.file).map((c) => c.id).join(", ");
        const renamedFrom = plan.orphaned.find((c) => recordedDocRuleHash(c) === docRuleHash(rule));
        const src = renamedFrom && recordedDocRuleSource(renamedFrom);
        if (src && src !== rule.file) console.log(`  ~ ${next.id} ${rule.file}:${rule.line} probably renamed from ${src} (same rule text as orphaned ${renamedFrom!.id}) — add id=<key> to track it, or run with --accept-changes to add it and then retire the old one`);
        else console.log(`  ~ ${next.id} ${rule.file}:${rule.line} new rule while ${vanished} vanished from the same doc — likely an edit; add id=<key> to track it, or run with --accept-changes to add it`);
      }
      for (const { rule, next, from } of plan.moved) console.log(`  → ${next.id} source moved${from && from !== rule.file ? ` from ${from}` : ""} to ${rule.file}:${rule.line}`);
      for (const { rule, next, prev } of plan.changed) {
        console.log(`  ~ ${next.id} ${rule.file}:${rule.line} changed since import${opts.acceptChanges ? "" : " — run with --accept-changes to apply"}`);
        if (prev.statement !== next.statement) console.log(dim(`      was: ${prev.statement}\n      now: ${next.statement}`));
        if (prev.severity !== next.severity) console.log(dim(`      severity: ${prev.severity} → ${next.severity}`));
        if (prev.scope.join(",") !== next.scope.join(",")) console.log(dim(`      scope: ${prev.scope.join(",")} → ${next.scope.join(",")}`));
        if (prev.type !== next.type) console.log(dim(`      type: ${prev.type} → ${next.type}`));
      }
      for (const c of plan.orphaned) console.log(`  ? ${c.id} marker gone from its doc — retire with \`hunch retire-constraint ${c.id}\` or restore the marker: ${c.statement}`);
      for (const c of plan.malformed) console.log(`  ? ${c.id} marker present but malformed (see issue above) — fix the marker: ${c.statement}`);
      for (const { rule, reason } of plan.conflicts) console.log(`  ✗ ${rule.file}:${rule.line} ${reason}`);

      const dirty = docRulePlanIsDirty(plan);
      if (opts.check) {
        if (dirty) {
          process.exitCode = 1;
          console.log(`✗ docs and graph disagree: ${plan.create.length} new, ${plan.held.length} held, ${plan.changed.length} changed, ${plan.orphaned.length} orphaned, ${plan.malformed.length} malformed-source, ${plan.conflicts.length} conflict(s), ${plan.issues.length} malformed — run \`hunch derive-rules\``);
        } else console.log(`✓ ${rules.length} doc rule(s) in sync with the graph`);
        return;
      }
      if (!rules.length && !plan.orphaned.length && !plan.issues.length) {
        console.log("No `<!-- hunch:rule … -->` markers found in the documents Git tracks. A new document counts after `git add`.");
        return;
      }
      const writes = [
        ...plan.create.map((x) => x.next),
        ...plan.moved.map((x) => x.next),
        ...(opts.acceptChanges ? [...plan.held, ...plan.changed].map((x) => x.next) : []),
      ];
      if (opts.dryRun) {
        console.log(`✓ dry run: ${writes.length} write(s) planned, nothing written`);
        return;
      }
      // Person-only: rewriting an existing rule's text, scope, severity or type; stamping new rules as approved.
      // Every gate runs before the first write, so a refusal leaves the store untouched.
      if (opts.acceptChanges) {
        for (const x of plan.changed) if (!await gatePerson("edit a rule", x.next.id)) return;
      }
      const needsPerson = plan.create.length > 0 || plan.moved.length > 0 || (opts.acceptChanges && plan.held.length > 0);
      const byPerson = needsPerson ? (await requirePerson("derive rules from docs", "derive-rules")).ok : false;
      const written = new Set<string>();
      let drafted = 0;
      for (const rec of writes) {
        try {
          const prev = store.recsInHome("constraints", home).find((c) => c.id === rec.id);
          let out: Constraint = { ...rec, ...keepLifecycle(prev) };
          if (!byPerson && !(opts.acceptChanges && plan.changed.some((x) => x.next.id === rec.id))) {
            // No person: a new rule is an unapproved draft; a moved rule keeps the authority it already had.
            out = prev
              ? { ...out, provenance: { ...out.provenance, source: prev.provenance.source, confidence: prev.provenance.confidence } }
              : { ...out, status: "draft", provenance: { ...out.provenance, source: "agent_recorded+imported:doc-rule", confidence: 0.75 } };
            if (!prev) drafted++;
          }
          store.putCapture("constraints", out, opts.private);
          written.add(rec.id);
        } catch (error) {
          console.log(`  ✗ ${rec.id}: ${error instanceof Error ? error.message : String(error)}`);
          process.exitCode = 1;
        }
      }
      // Conflicts and malformed markers are unresolved disagreements: the other records
      // are still written above, but the run must not look clean to a script.
      if (plan.conflicts.length || plan.issues.length) process.exitCode = 1;
      if (written.size) {
        store.reindex();
        if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      }
      const flush = written.size ? flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: derive ${written.size} rule(s) from docs`, undefined, undefined, "constraints") : null;
      const applied = opts.acceptChanges ? plan.changed.filter((x) => written.has(x.next.id)).length : 0;
      const created = plan.create.filter((x) => written.has(x.next.id)).length + (opts.acceptChanges ? plan.held.filter((x) => written.has(x.next.id)).length : 0);
      console.log(`✓ ${created} new, ${applied} updated, ${plan.moved.length} moved, ${plan.unchanged.length} unchanged${opts.private ? " [private overlay]" : ""}`);
      if (drafted) console.log(`  ↳ ${drafted} new rule(s) recorded as DRAFTS (agent_recorded): a person must approve each with "hunch review --confirm <id>" before it is enforced.`);
      if (plan.changed.length > applied || (!opts.acceptChanges && plan.held.length) || plan.orphaned.length || plan.malformed.length || plan.conflicts.length) console.log(dim("  pending items above need a human call; nothing was applied for them."));
      if (writes.some((c) => c.severity === "blocking" && c.scope.includes("**") && effectiveForbids(c))) console.log("  ⚠ repo-wide blocking rule: at strict firmness it denies any edit that breaks it, and hunch check --strict fails.");
      if (flush === "held") console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
    } finally {
      store.close();
    }
  });

// ---- conform (Architectural Conformance: does the code still satisfy recorded intent) ----
program
  .command("conform")
  .description("Check that the code still keeps the structure you decided on.")
  .option("--strict", "exit non-zero if any invariant is violated (use as a CI gate)")
  .option("--add <title>", "record an architectural invariant instead of checking, e.g. --add \"controllers never touch the DB directly\"")
  .option("--assert <kind>", "calls | not-calls | imports | not-imports | exists  (with --add)")
  .option("--subject <sym>", "the symbol/file:name the invariant is about  (with --add)")
  .option("--object <sym>", "the symbol it must reach (calls/imports) or must NOT reach (not-calls/not-imports)  (with --add)")
  .option("--transitive", "evaluate reachability transitively, not just direct edges  (with --add)")
  .option("--why <text>", "why it holds — the rationale, surfaced in the block receipt  (with --add)")
  .option("--bug <id>", "the bug id this invariant prevents recurring — surfaced in the receipt  (with --add)")
  .action(async (opts: { strict?: boolean; add?: string; assert?: string; subject?: string; object?: string; transitive?: boolean; why?: string; bug?: string }) => {
    const { store, root } = storeFor();
    if (opts.add) {
      const ASSERTS = ["calls", "not-calls", "imports", "not-imports", "exists"];
      if (!opts.assert || !ASSERTS.includes(opts.assert)) return fail(`--assert must be one of: ${ASSERTS.join(", ")}`);
      if (!opts.subject) return fail("--subject is required with --add");
      if (opts.assert !== "exists" && !opts.object) return fail(`--object is required for --assert ${opts.assert}`);
      const decision = decisionId(`conform:${opts.add}:${opts.subject}:${opts.object ?? ""}`);
      // Signed only by a person; anybody else's is a draft that is shown and never fails a check.
      let byPerson = false;
      if (store.getRec("decisions", decision)) {
        if (!await gatePerson("re-record an existing rule", decision)) { store.close(); return; }
        byPerson = true;
      } else byPerson = (await requirePerson("record an architecture rule", decision)).ok;
      store.json.ensureDirs();
      const now = new Date().toISOString();
      const arrow = opts.assert.startsWith("not-") ? "↛" : "→";
      const home = store.captureHome(false, "decisions");
      const d = store.putCapture("decisions", {
        id: decision,
        title: opts.add,
        status: byPerson ? "accepted" : "proposed",
        context: opts.why ?? "",
        decision: `Architectural invariant: ${opts.subject} ${opts.assert}${opts.object ? ` ${opts.object}` : ""}.`,
        caused_by_bug: opts.bug ?? null,
        conformance: [{ assert: opts.assert, subject: opts.subject, object: opts.assert === "exists" ? undefined : opts.object, transitive: !!opts.transitive }],
        provenance: byPerson ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: now } : { source: "agent_recorded", confidence: 0.75, evidence: [] },
        date: now,
        valid_from: now,
      } as never);
      store.reindex();
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      pumpMemoryHome(store, root, home, `hunch: record architectural invariant ${d.id}`);
      console.log(`✓ recorded architectural invariant ${d.id}: "${d.title}"`);
      console.log(`  ${opts.subject} ${arrow} ${opts.object ?? ""}${opts.transitive ? " (transitive)" : ""}   [${opts.assert}]`);
      if (!byPerson) console.log(`  ↳ recorded as a DRAFT: a person must approve it with "hunch review --accept ${d.id}" before it can fail a check.`);
      // Say at once when it does not hold, or names something the code does not have: a typo is seen now, not in CI.
      try {
        const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
        assertCompleteRepoScan(scan);
        for (const r of checkConformance(store, { graph: scan, decisions: [d] })) {
          if (!r.satisfied || r.detail.includes("not found in the graph")) console.log(`  ⚠ ${r.satisfied ? "check the names" : "the code does not match it today"}: ${r.detail}`);
        }
      } catch (error) { console.log(`  ⚠ not checked against the code yet: ${(error as Error).message}`); }
      console.log(`  enforce on every change:  hunch conform --strict   (wire into CI alongside hunch ci)`);
      store.close();
      return;
    }
    try {
      const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
      assertCompleteRepoScan(scan);
      const results = checkConformance(store, { graph: scan });
      if (!results.length) {
        console.log("No architectural invariants recorded yet.");
        console.log(dim('  Record one:  hunch conform --add "controllers never touch the DB directly" --assert not-calls --subject OrdersController --object dbQuery'));
        return;
      }
      const violations = results.filter((r) => !r.satisfied && !r.draft);
      console.log(`Architectural conformance: ${results.filter((r) => r.satisfied).length}/${results.length} invariants satisfied\n`);
      for (const r of results) {
        console.log(`  ${r.satisfied ? "✅" : r.draft ? "⚠" : "⛔"} ${r.decision} — "${r.title}"${r.draft ? " (draft: nobody signed it yet)" : ""}`);
        console.log(`     ${r.assert} ${r.subject}${r.object ? ` → ${r.object}` : ""}: ${r.detail}`);
        if (!r.satisfied) {
          // The receipt — WHY this invariant exists, which pattern-SAST can't tell you.
          const dec = store.json.get("decisions", r.decision);
          if (dec?.context) console.log(`       ↳ why: ${dec.context}`);
          if (dec?.caused_by_bug) console.log(`       ↳ prevents recurrence of: ${dec.caused_by_bug}`);
        }
      }
      if (violations.length) {
        console.log(`\n⛔ ${violations.length} architectural invariant(s) the code no longer satisfies — an AI change drifted from the recorded architecture.`);
        if (opts.strict) process.exitCode = 1;
      } else if (results.some((r) => !r.satisfied)) {
        console.log(`\n⚠ no signed invariant is broken, but the code does not match ${results.filter((r) => !r.satisfied).length} draft(s) above. A person signs or drops a draft with \`hunch review\`.`);
      } else {
        console.log(`\n✅ the code satisfies every recorded architectural invariant.`);
      }
    } catch (error) {
      fail((error as Error).message);
    } finally {
      store.close();
    }
  });

// ---- policy (Hunch Constitution — versioned policy/proof lifecycle) -------
const policyCmd = program
  .command("policy")
  .description("Work with policies: rules about the structure of the code, tested against your history first.");

policyCmd
  .command("list")
  .description("List the policies.")
  .option("--state <state>", "filter by lifecycle state")
  .option("--public-only", "exclude private-overlay policy records")
  .option("--json", "emit id/state/severity/statement/authority/proof/data_class as JSON (the VS Code panel's data source)")
  .action((opts: { state?: string; publicOnly?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const policies = new ConstitutionService(store, root).list({ state: opts.state, publicOnly: opts.publicOnly });
      if (opts.json) {
        console.log(JSON.stringify(policies.map((p) => ({
          id: p.id, state: p.state, severity: p.severity, statement: p.statement,
          authority: p.authority, proof: p.proof, data_class: p.data_class, topic: p.topic,
        }))));
        return;
      }
      if (!policies.length) {
        console.log("No Constitution policies found.");
        return;
      }
      for (const p of policies) {
        console.log(`${p.id}  [${p.state}] [${p.severity}] ${p.statement}${p.data_class === "public" ? "" : ` [${p.data_class}]`}`);
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("show")
  .description("Show one policy.")
  .argument("<id>", "policy id")
  .option("--proof", "include the linked proof artifact")
  .option("--public-only", "exclude private-overlay policy records")
  .action((id: string, opts: { proof?: boolean; publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const policy = service.get(id, { publicOnly: opts.publicOnly });
      const output: { policy: typeof policy; proof?: unknown } = { policy };
      if (opts.proof && policy.proof) output.proof = service.proof(policy.proof, { publicOnly: opts.publicOnly });
      console.log(JSON.stringify(output, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("corpus")
  .description("Give a policy known good and known bad commits to be tested on.")
  .argument("<id>", "policy id")
  .option("--import <file>", "JSON file with known_bad/known_good ref and label arrays; known_good may include attestation { actor, reason }")
  .option("--public-only", "exclude private-overlay policy/corpus records when inspecting")
  .action((id: string, opts: { import?: string; publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      if (opts.import) {
        if (opts.publicOnly) throw new Error("--public-only cannot be combined with --import");
        const file = resolve(root, opts.import);
        const corpus = service.importCorpus(id, JSON.parse(readFileSync(file, "utf8")));
        pumpPolicyHome(store, root, service, id, `hunch: import policy corpus ${id}`);
        const attestedGood = corpus.known_good.filter((fixture) => !!fixture.attestation).length;
        console.log(`✓ imported ${corpus.id} for ${corpus.policy_id}: ${corpus.known_bad.length} known bad, ${corpus.known_good.length} known good (${attestedGood} human-attested)`);
        console.log(`  hash: ${corpus.content_hash} · home follows policy data class (${corpus.data_class})`);
      } else {
        console.log(JSON.stringify(service.corpus(id, { publicOnly: opts.publicOnly }), null, 2));
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("card")
  .description("Show what a policy says, how it was tested and what to do next.")
  .argument("<id>", "policy id")
  .option("--json", "emit the canonical proof-card object")
  .option("--public-only", "exclude private-overlay policy/proof records")
  .action((id: string, opts: { json?: boolean; publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const card = new ConstitutionService(store, root).card(id, { publicOnly: opts.publicOnly });
      console.log(opts.json ? JSON.stringify(card, null, 2) : renderProofCard(card));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("compile")
  .description("Make a policy draft from a decision.")
  .argument("<decision-id>", "source decision id")
  .option("--through <selector>", "compile a negative boundary as must-pass-through via this symbol selector")
  .option("--private", "write the policy/proof only to the configured private overlay")
  .action((decisionId: string, opts: { through?: string; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const policy = service.compile(decisionId, opts);
      pumpPolicyHome(store, root, service, policy.id, `hunch: compile policy ${policy.id}`);
      console.log(`✓ compiled ${policy.id} [${policy.state}] — ${policy.statement}`);
      console.log(`  ${policy.assertion.kind}: ${JSON.stringify(policy.assertion)}`);
      console.log("  authority: none; this candidate cannot block until proved and explicitly accepted by a human.");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("upgrade-correction")
  .description("Make a tested draft from a correction.")
  .argument("<constraint-id>", "captured correction constraint id")
  .option("--public-only", "read and write only the public correction home")
  .option("--private", "keep correction-derived artifacts private; refresh the public source-code graph before proof")
  .option("--json", "emit the complete deterministic upgrade result")
  .action((constraintId: string, opts: { publicOnly?: boolean; private?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (opts.publicOnly && opts.private) throw new Error("choose only one of --public-only or --private");
      // Correction upgrades must classify a supported uncommitted fix as
      // pending evidence. Refresh the durable graph from immutable HEAD so no
      // checkout bytes can leak, then let the correction materializer inspect
      // only its exact scoped dirty path.
      indexRepo(store, root, { churn: false, source: { kind: "commit", ref: "HEAD" } });
      store.reindex();
      // A private/shared correction id must never enter the public code history
      // through an otherwise-derived graph commit message.
      pumpMemoryHome(store, root, "public", "hunch: refresh derived graph and correction reviews");
      const service = new ConstitutionService(store, root);
      const upgrade = service.upgradeCorrection(constraintId, {
        publicOnly: opts.publicOnly,
        privateOnly: opts.private,
      });
      // The proof packet is memory too. Persist it through the same one-home funnel as
      // captures so a shared/private proposal cannot remain stranded in one teammate's
      // overlay after the command reports success. Proposed stays non-authoritative.
      const artifactHome = upgrade.policy
        ? service.repository.homeOfPolicy(upgrade.policy.id)
        : opts.publicOnly ? "public"
          : opts.private || store.unified || upgrade.evidence.data_class === "private" ? "private" : "public";
      pumpMemoryHome(store, root, artifactHome ?? "private", `hunch: prove correction ${constraintId}`);
      if (opts.json) {
        console.log(JSON.stringify(upgrade, null, 2));
      } else if (upgrade.review && upgrade.policy) {
        console.log(`READY FOR REVIEW  ${upgrade.policy.id}`);
        console.log(`  rule: ${upgrade.review.rule}`);
        console.log(`  meaning: ${upgrade.review.meaning}`);
        console.log(`  why: ${upgrade.review.why}`);
        console.log(`  catches: ${upgrade.review.catches}`);
        console.log(`  does not catch: ${upgrade.review.does_not_catch}`);
        console.log(`  authority: ${upgrade.review.authority} — this operation did not activate anything`);
        console.log(`  next: ${upgrade.review.next_action}`);
        console.log(`  details: hunch policy card ${upgrade.policy.id}`);
      } else {
        console.log(`CORRECTION ${upgrade.status.toUpperCase().replaceAll("_", " ")}  ${upgrade.correction_id}`);
        console.log(`  reason: ${upgrade.reason}`);
        console.log("  immediate legacy guard: retained");
        console.log("  authority: none — no policy was activated");
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("plan")
  .description("Show how a draft would be tested.")
  .argument("<id>", "policy id")
  .option("--history <n>", "maximum accepted-history commits", "20")
  .option("--mutations <n>", "maximum deterministic mutations", "3")
  .option("--minutes <n>", "total future replay budget in minutes", "5")
  .option("--public-only", "exclude private-overlay policy/evidence records")
  .action((id: string, opts: { history: string; mutations: string; minutes: string; publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const values = [opts.history, opts.mutations, opts.minutes].map(Number);
      if (values.slice(0, 2).some((n) => !Number.isFinite(n) || n < 0) || !Number.isFinite(values[2]) || values[2]! <= 0) {
        throw new Error("history/mutation budgets must be non-negative and minutes must be positive");
      }
      const service = new ConstitutionService(store, root);
      const plan = service.plan(id, {
        maxCommits: values[0],
        maxMutations: values[1],
        maxMinutes: values[2],
        publicOnly: opts.publicOnly,
      });
      if (opts.publicOnly) pumpMemoryHome(store, root, "public", `hunch: plan policy ${id}`);
      else pumpPolicyHome(store, root, service, id, `hunch: plan policy ${id}`);
      console.log(JSON.stringify(plan, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("prove")
  .description("Test a draft against your history and broken copies of your code.")
  .argument("<id>", "policy id")
  .action((id: string) => {
    const { store, root } = storeFor();
    try {
      // Asked first: an unknown id must not index, commit, or create a .hunch/ folder.
      if (!new ConstitutionService(store, root).repository.homeOfPolicy(id)) return fail(`no policy ${id}`);
      indexRepo(store, root, { churn: false, requireClean: true, requireComplete: true });
      store.reindex();
      // The selected policy may be private. Keep its identifier in the exact
      // artifact-home commit below, never in the public derived-graph history.
      pumpMemoryHome(store, root, "public", "hunch: refresh derived graph for policy proof");
      const service = new ConstitutionService(store, root);
      const { policy, proof } = service.prove(id);
      const policyHome = service.repository.homeOfPolicy(id);
      if (!policyHome) throw new Error(`policy ${id} has no exact storage home`);
      pumpMemoryHome(store, root, policyHome, `hunch: prove policy ${id}`);
      console.log(`POLICY PROOF  ${policy.id}`);
      console.log(`  state: ${policy.state} · class: ${proof.proof_class} · proof: ${proof.id}`);
      console.log(`  current: ${proof.current.satisfied} satisfied · ${proof.current.violated} violated · ${proof.current.unknown} unknown · ${proof.current.error} error`);
      console.log(`  known bad: ${proof.known_bad.violated}/${proof.known_bad.total} caught · known good: ${proof.known_good.satisfied}/${proof.known_good.total} satisfied`);
      console.log(`  accepted history: ${proof.accepted_history.total} evaluated · ${proof.accepted_history.violated} unclassified hit · ${proof.accepted_history.unknown} unknown · ${proof.accepted_history.error} error`);
      console.log(`  mutations: ${proof.mutations.violated}/${proof.mutations.total} caught · ${Object.keys(proof.mutations.operator_coverage).join(", ") || "none"}`);
      for (const limitation of proof.limitations) console.log(`  limitation: ${limitation}`);
      console.log(policy.activation_gate?.status === "blocked"
        ? `  next: inspect hunch policy card ${policy.id}; activation is blocked until source-currentness is implemented and cleared`
        : "  next: hunch policy accept " + policy.id + " --advisory|--blocking --actor human:<identity>");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("history")
  .description("Look at, or label, past commits that would have failed.")
  .argument("<id>", "policy id")
  .option("--commit <sha>", "full 40-character accepted-history commit SHA")
  .option("--classify <kind>", "true_positive_actionable | true_positive_accepted_exception | false_positive_selector | false_positive_semantics | false_positive_stale | unknown_insufficient_parser")
  .option("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .option("--reason <reason>", "bounded audited reason for the classification")
  .option("--supersedes <id>", "current disposition id when appending a corrected classification")
  .option("--public-only", "exclude private-overlay policy/disposition records when inspecting")
  .action((id: string, opts: { commit?: string; classify?: string; actor?: string; reason?: string; supersedes?: string; publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const writing = !!opts.commit || !!opts.classify || !!opts.actor || !!opts.reason || !!opts.supersedes;
      if (writing) {
        if (opts.publicOnly) throw new Error("--public-only cannot be combined with history classification");
        if (!opts.commit || !opts.classify || !opts.actor || !opts.reason) {
          throw new Error("history classification requires --commit, --classify, --actor, and --reason");
        }
        const classification = HistoryDispositionClassificationSchema.parse(opts.classify);
        const disposition = service.classifyHistory(id, opts.commit, classification, opts.actor, opts.reason, { supersedes: opts.supersedes });
        pumpPolicyHome(store, root, service, id, `hunch: classify policy history ${id}`);
        console.log(`✓ recorded ${disposition.id}: ${disposition.classification} for ${disposition.commit}`);
        console.log(`  proof: ${disposition.proof_id} · actor: ${disposition.actor} · home follows policy data class (${disposition.data_class})`);
        console.log("  classification grants no activation authority; blocking still requires an explicit human policy acceptance.");
      } else {
        console.log(JSON.stringify(service.historyDispositions(id, { publicOnly: opts.publicOnly }), null, 2));
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("shadow")
  .description("Try a policy silently and look at the results.")
  .argument("<id>", "policy id")
  .option("--record", "record the current deterministic evaluation once for this exact graph receipt")
  .option("--event <id>", "shadow evaluation id to classify")
  .option("--classify <kind>", "true_positive_actionable | true_positive_accepted_exception | false_positive_selector | false_positive_semantics | false_positive_stale | unknown_insufficient_parser")
  .option("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .option("--reason <reason>", "bounded audited reason for the classification")
  .option("--supersedes <id>", "current shadow disposition id when appending a correction")
  .option("--min-applicable <n>", "minimum recent applicable changes for P4 review eligibility", "20")
  .option("--recent <n>", "maximum recent applicable changes in the precision window", "100")
  .option("--max-unknown-error-rate <rate>", "exclusive unknown/error-rate ceiling", "0.01")
  .option("--public-only", "exclude private-overlay shadow records when inspecting")
  .action((id: string, opts: {
    record?: boolean;
    event?: string;
    classify?: string;
    actor?: string;
    reason?: string;
    supersedes?: string;
    minApplicable: string;
    recent: string;
    maxUnknownErrorRate: string;
    publicOnly?: boolean;
  }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const classifying = !!opts.event || !!opts.classify || !!opts.actor || !!opts.reason || !!opts.supersedes;
      if (opts.record && classifying) throw new Error("choose either --record or a shadow classification, not both");
      if ((opts.record || classifying) && opts.publicOnly) throw new Error("--public-only cannot be combined with shadow writes");
      if (opts.record) {
        const graphScan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
        assertCompleteRepoScan(graphScan);
        const snapshot = sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components);
        const record = service.recordShadow(id, { snapshot, behavior: { workspace: "working" } });
        const policyHome = service.repository.homeOfPolicy(id);
        if (!policyHome) throw new Error(`policy ${id} has no exact storage home`);
        pumpMemoryHome(store, root, policyHome, `hunch: record policy shadow ${id}`);
        console.log(`✓ recorded ${record.id}: ${record.evaluation.result} on ${record.evaluation.repository.graph_hash}`);
        console.log("  shadow recording never warns, blocks, changes lifecycle, or grants authority.");
        return;
      }
      if (classifying) {
        if (!opts.event || !opts.classify || !opts.actor || !opts.reason) {
          throw new Error("shadow classification requires --event, --classify, --actor, and --reason");
        }
        const classification = HistoryDispositionClassificationSchema.parse(opts.classify);
        const disposition = service.classifyShadow(id, opts.event, classification, opts.actor, opts.reason, { supersedes: opts.supersedes });
        pumpPolicyHome(store, root, service, id, `hunch: classify policy shadow ${id}`);
        console.log(`✓ recorded ${disposition.id}: ${disposition.classification} for ${disposition.shadow_id}`);
        console.log("  disposition changes measurement only; it cannot activate or block.");
        return;
      }
      const minApplicable = Number(opts.minApplicable);
      const recentApplicable = Number(opts.recent);
      const maxUnknownErrorRate = Number(opts.maxUnknownErrorRate);
      console.log(JSON.stringify(service.shadowReport(id, { minApplicable, recentApplicable, maxUnknownErrorRate }, { publicOnly: opts.publicOnly }), null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("accept")
  .description("Turn a tested policy on.")
  .argument("<id>", "policy id")
  .option("--advisory", "activate as advisory")
  .option("--blocking", "activate as blocking")
  .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .action(async (id: string, opts: { advisory?: boolean; blocking?: boolean; actor: string }) => {
    if (!!opts.advisory === !!opts.blocking) return fail("choose exactly one of --advisory or --blocking");
    if (!await gatePerson("activate a policy", id)) return;
    const { store, root } = storeFor();
    try {
      const mode = opts.blocking ? "blocking" : "advisory";
      const service = new ConstitutionService(store, root);
      const policy = service.approve(id, mode, opts.actor);
      pumpPolicyHome(store, root, service, id, `hunch: accept policy ${id}`);
      console.log(`✓ ${policy.id} is ${policy.state} by ${policy.authority?.actor} (revision ${policy.revision})`);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("withdraw")
  .description("Take back your approval of an advisory policy.")
  .argument("<id>", "policy id")
  .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .requiredOption("--reason <reason>", "audited withdrawal reason")
  .action(async (id: string, opts: { actor: string; reason: string }) => {
    if (!await gatePerson("withdraw a policy", id)) return;
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const policy = service.withdraw(id, opts.actor, opts.reason);
      pumpPolicyHome(store, root, service, id, `hunch: withdraw policy ${id}`);
      console.log(`✓ ${policy.id} withdrawn to ${policy.state}; authority returned to the human pool (revision ${policy.revision})`);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("retire")
  .description("Retire a policy, or drop a draft.")
  .argument("<id>", "policy id")
  .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .requiredOption("--reason <reason>", "audited retirement reason")
  .action(async (id: string, opts: { actor: string; reason: string }) => {
    if (!await gatePerson("retire a policy", id)) return;
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const policy = service.retire(id, opts.actor, opts.reason);
      pumpPolicyHome(store, root, service, id, `hunch: retire policy ${id}`);
      console.log(`✓ ${policy.id} retired; window closed, history retained (revision ${policy.revision})`);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("demote")
  .description("Make a blocking policy advisory.")
  .argument("<id>", "policy id")
  .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .requiredOption("--reason <reason>", "audited demotion reason")
  .action(async (id: string, opts: { actor: string; reason: string }) => {
    if (!await gatePerson("demote a policy", id)) return;
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const policy = service.demote(id, opts.actor, opts.reason);
      pumpPolicyHome(store, root, service, id, `hunch: demote policy ${id}`);
      console.log(`✓ ${policy.id} demoted to ${policy.state}; history retained (revision ${policy.revision})`);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("exception")
  .description("Link a narrower policy as an exception to a wider one.")
  .argument("<id>", "narrow exception policy id")
  .requiredOption("--parent <id>", "broader parent policy id")
  .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
  .requiredOption("--reason <reason>", "audited reason this narrow opposite is intentional")
  .action(async (id: string, opts: { parent: string; actor: string; reason: string }) => {
    if (!await gatePerson("link a policy exception", id)) return;
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const policy = service.linkException(id, opts.parent, opts.actor, opts.reason);
      pumpPolicyHome(store, root, service, id, `hunch: link policy exception ${id}`);
      console.log(`✓ ${policy.id} linked as a non-blocking exception of ${policy.exception_of} (revision ${policy.revision})`);
      console.log("  proof and authority cleared; composition remains advisory until separately proved.");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("relations")
  .description("Show those links.")
  .argument("<id>", "policy id")
  .option("--public-only", "exclude private-overlay policy records")
  .action((id: string, opts: { publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const relations = new ConstitutionService(store, root).relations(id, { publicOnly: opts.publicOnly });
      console.log(JSON.stringify(relations, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("consolidation")
  .description("Show whether several policies could be one.")
  .argument("<id>", "anchor policy id")
  .option("--public-only", "exclude private-overlay policy records")
  .action((id: string, opts: { publicOnly?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const candidate = new ConstitutionService(store, root).consolidation(id, { publicOnly: opts.publicOnly });
      console.log(JSON.stringify(candidate, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

policyCmd
  .command("evaluate")
  .description("Check the code against one policy or all.")
  .argument("[id]", "optional policy id")
  .option("--active", "evaluate active policies only")
  .option("--public-only", "exclude private-overlay policies and graph records")
  .option("--staged", "evaluate policies against the staged index snapshot")
  .option("--working", "evaluate policies against all staged, unstaged, and safe untracked source (the default)")
  .option("--commit <sha>", "evaluate policies at an exact commit")
  .option("--strict", "exit non-zero on an authorized blocking violation or evaluator error")
  .option("--json", "emit canonical receipt objects as JSON")
  .action((id: string | undefined, opts: { active?: boolean; publicOnly?: boolean; staged?: boolean; working?: boolean; commit?: string; strict?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const sources = [opts.staged && "--staged", opts.working && "--working", opts.commit && "--commit"].filter(Boolean);
      if (sources.length > 1) throw new Error(`pick one executable-behavior snapshot source (got ${sources.join(", ")})`);
      if (opts.commit && !revExists(opts.commit, root)) throw new Error(`--commit ref "${opts.commit}" does not resolve`);
      const exactCommit = opts.commit ? revParse(`${opts.commit}^{commit}`, root) : undefined;
      const behavior = opts.staged ? { workspace: "staged" as const }
        : opts.working ? { workspace: "working" as const }
          : exactCommit ? { commit: exactCommit }
            : { workspace: "working" as const };
      const service = new ConstitutionService(store, root);
      // Evaluation is a read. Static and executable policy legs select the
      // same source surface, and the receipt binds exact raw bytes plus graph
      // topology. Default to the complete working view so new safe untracked
      // code participates without ever publishing derived JSON.
      const semanticSource = exactCommit ? { kind: "commit" as const, ref: exactCommit }
        : opts.staged ? { kind: "staged" as const }
          : { kind: "working" as const };
      const graphScan = scanRepo(store, root, { churn: false, source: semanticSource });
      assertCompleteRepoScan(graphScan);
      const snapshot = sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components);
      const results = service.evaluate({ id, activeOnly: opts.active, publicOnly: opts.publicOnly, behavior, snapshot });
      if (opts.json) console.log(JSON.stringify(results.map(policyEvaluationEnvelope), null, 2));
      else renderPolicyEvaluations(results).forEach((line) => console.log(line));
      if (opts.strict && results.some((r) => r.blocks || r.strict_error)) process.exitCode = 1;
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

// ---- constitution (deterministic evidence -> candidate bootstrap) --------
const constitutionCmd = program
  .command("constitution")
  .description("Look for policy drafts in what is already recorded.");

constitutionCmd
  .command("scorecard")
  .description("Score a file of test cases for drafting. For Hunch's own development.")
  .argument("[file]", "path to a version-1 EXP-03 JSON case bank", join(dirname(fileURLToPath(import.meta.url)), "../../bench/constitution-exp03-v1.json"))
  .option("--json", "emit the canonical scorecard as JSON")
  .action((file: string, opts: { json?: boolean }) => {
    try {
      const scorecard = scoreCompilerCaseBank(JSON.parse(readFileSync(resolve(file), "utf8")));
      console.log(opts.json ? JSON.stringify(scorecard, null, 2) : renderCompilerScorecard(scorecard));
      if (!scorecard.passed) process.exitCode = 1;
    } catch (e) {
      fail((e as Error).message);
    }
  });

constitutionCmd
  .command("ingest")
  .description("Collect corrections, failures and documents to draft from.")
  .option("--since <duration>", "evidence window, e.g. 90d or 12w", "90d")
  .option("--max-events <n>", "maximum events normalized in one run (hard-capped at 200)", "100")
  .option("--instructions", "hash-normalize bounded committed instruction and ADR markdown")
  .option("--from <files...>", "strict local review/conversation/PR export JSON file(s)")
  .option("--public-only", "read/write only public records")
  .option("--private", "read/write only the configured private overlay")
  .action((opts: { since: string; maxEvents: string; instructions?: boolean; from?: string[]; publicOnly?: boolean; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const maxEvents = Number(opts.maxEvents);
      if (!Number.isFinite(maxEvents) || maxEvents <= 0) throw new Error("--max-events must be a positive number");
      const report = new ConstitutionService(store, root).ingest({
        since: opts.since,
        maxEvents,
        instructions: opts.instructions,
        importFiles: opts.from,
        publicOnly: opts.publicOnly,
        privateOnly: opts.private,
      });
      console.log(`Constitution evidence ingest: scanned ${report.scanned} record(s), ${report.eligible} eligible`);
      console.log(`  ${report.normalized} normalized · ${report.existing} existing · ${report.covered} covered · ${report.uncompilable} uncompilable · ${report.excluded} excluded`);
      for (const event of report.events) {
        console.log(`  ${event.id} [${event.kind}/${event.compiler?.status ?? "normalized"}] ${event.text_ref ?? ""}`);
      }
      console.log("  authority: none; ingestion never proves, proposes, activates, or blocks.");
      const homes: MemoryHome[] = opts.publicOnly ? ["public"] : opts.private ? ["private"] : store.unified ? ["private"] : store.privateDir ? ["public", "private"] : ["public"];
      pumpMemoryHomes(store, root, homes, "hunch: ingest Constitution evidence");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

constitutionCmd
  .command("delta")
  .description("Show what a fix changed, and which policies it could become.")
  .argument("<decision-id>", "git-anchored decision id")
  .option("--public-only", "read only the public decision and graph")
  .option("--private", "read only the configured private overlay decision and union graph")
  .action((decisionId: string, opts: { publicOnly?: boolean; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const inspection = new ConstitutionService(store, root).inspectStructural(decisionId, {
        publicOnly: opts.publicOnly,
        privateOnly: opts.private,
      });
      console.log(JSON.stringify(inspection, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

constitutionCmd
  .command("bootstrap")
  .description("Propose at most three policy drafts.")
  .option("--since <duration>", "evidence window, e.g. 90d or 12w", "90d")
  .option("--max-candidates <n>", "maximum surfaced candidates (hard-capped at 3)", "3")
  .option("--public-only", "read/write only public evidence and policies")
  .option("--private", "read/write only the configured private overlay")
  .option("--history", "use exact first-parent deltas from human-confirmed fix/revert decisions; ambiguous deltas remain uncompilable")
  .action((opts: { since: string; maxCandidates: string; publicOnly?: boolean; private?: boolean; history?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const requested = Number(opts.maxCandidates);
      if (!Number.isFinite(requested) || requested <= 0) throw new Error("--max-candidates must be a positive number");
      if (opts.history) {
        indexRepo(store, root, { churn: false, requireClean: true });
        store.reindex();
        pumpMemoryHome(store, root, "public", "hunch: refresh Constitution history graph");
      }
      const report = new ConstitutionService(store, root).bootstrap({
        since: opts.since,
        maxCandidates: requested,
        publicOnly: opts.publicOnly,
        privateOnly: opts.private,
        history: opts.history,
      });
      console.log(`Constitution ${opts.history ? "history " : ""}bootstrap: scanned ${report.scanned} decision(s), ${report.eligible} eligible`);
      for (const candidate of report.compiled) {
        console.log(`  + ${candidate.policy.id} [${candidate.policy.state}] ${candidate.policy.statement}`);
        console.log(`    evidence: ${candidate.evidence.id} · ${candidate.policy.assertion.kind} · authority: none`);
      }
      console.log(`  ${report.compiled.length} compiled · ${report.covered} already covered · ${report.conflicted} conflicted · ${report.deferred} deferred by max-three cap · ${report.uncompilable} uncompilable`);
      if (!report.compiled.length) console.log("  No new candidates; existing policy lifecycle states were left untouched.");
      const homes: MemoryHome[] = opts.publicOnly ? ["public"] : opts.private ? ["private"] : store.unified ? ["private"] : store.privateDir ? ["public", "private"] : ["public"];
      pumpMemoryHomes(store, root, homes, "hunch: bootstrap Constitution candidates");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

constitutionCmd
  .command("g2")
  .description("Inspect exact private G2 evidence; optionally append a human plan, runbook rehearsal, or candidate review. Never grants policy authority.")
  .option("--plan <file>", "append a private human-selected G2 plan from JSON")
  .option("--rehearse <runbook-id>", "append a rehearsal receipt for the exact current private runbook content")
  .option("--attest <candidate-id>", "append an exact private human selection or rejection for one reviewed candidate")
  .option("--observe", "record at most one private shadow observation per selected policy for the current real HEAD/graph")
  .option("--backfill <n>", "atomically record shadow observations across up to n real first-parent commits after an all-policy preflight")
  .option("--drill <category>", "execute one exact selected operational runbook drill, or all seven with category=all; writes no evidence")
  .option("--queue <limit>", "return the bounded current-proof queue of unclassified G2 shadow violations")
  .option("--candidates <limit>", "return a bounded read-only review packet of exact fix-history candidates requiring human attestation")
  .option("--behavior-candidates <limit>", "derive bounded behavior-level candidates from rejected grounded proxies plus newly added regression tests")
  .option("--behavior-decision <decision-id>", "scope behavior review/replay/materialization to one exact current human-confirmed decision")
  .option("--behavior-replay <candidate-id>", "run one exact behavior candidate in disposable known-bad/good worktrees")
  .option("--behavior-deps <candidate-id>", "explicitly build or validate content-addressed historical dependency snapshots for one behavior candidate")
  .option("--behavior-attest <candidate-id>", "append an exact private human selection or rejection bound to a snapshot-backed behavior replay")
  .option("--behavior-materialize", "assess current selected behavior attestations against the exact supported Policy IR without creating artifacts")
  .option("--behavior-policy-materialize", "materialize and P3-prove every current selected behavior as a private non-authoritative policy proposal")
  .option("--behavior-review-hash <hash>", "exact behavior-candidate review content hash being replayed or provisioned")
  .option("--allow-install-script <packages...>", "dependency packages explicitly allowed to run lifecycle scripts while building --behavior-deps")
  .option("--dependency-timeout-ms <n>", "timeout for each npm dependency snapshot operation", "300000")
  .option("--candidate-since <window>", "git history window for candidate review or attestation", "180d")
  .option("--candidate-commits <n>", "maximum fix-labeled commits inspected for candidate review or attestation", "100")
  .option("--candidate-limit <n>", "exact review-packet limit used by --attest or --behavior-replay", "30")
  .option("--review-hash <hash>", "exact candidate review content hash being attested")
  .option("--disposition <value>", "candidate disposition: selected | rejected")
  .option("--result <result>", "rehearsal result: passed | failed")
  .option("--actor <actor>", "explicit human actor (human:, github:, or git:)")
  .option("--evidence <hashes...>", "one or more sha1 evidence hashes for a rehearsal")
  .option("--notes <text>", "rehearsal evidence notes")
  .option("--reason <text>", "candidate selection or rejection rationale")
  .option("--supersedes <id>", "current rehearsal or candidate attestation corrected by this append-only receipt")
  .option("--strict", "exit nonzero while the packet is not eligible for explicit human G2 signoff")
  .action((opts: { plan?: string; rehearse?: string; attest?: string; observe?: boolean; backfill?: string; drill?: string; queue?: string; candidates?: string; behaviorCandidates?: string; behaviorDecision?: string; behaviorReplay?: string; behaviorDeps?: string; behaviorAttest?: string; behaviorMaterialize?: boolean; behaviorPolicyMaterialize?: boolean; behaviorReviewHash?: string; allowInstallScript?: string[]; dependencyTimeoutMs: string; candidateSince: string; candidateCommits: string; candidateLimit: string; reviewHash?: string; disposition?: string; result?: string; actor?: string; evidence?: string[]; notes?: string; reason?: string; supersedes?: string; strict?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const queueRequested = opts.queue !== undefined;
      const candidatesRequested = opts.candidates !== undefined;
      const behaviorCandidatesRequested = opts.behaviorCandidates !== undefined;
      const behaviorReplayRequested = opts.behaviorReplay !== undefined;
      const behaviorDepsRequested = opts.behaviorDeps !== undefined;
      const behaviorAttestRequested = opts.behaviorAttest !== undefined;
      const behaviorMaterializeRequested = opts.behaviorMaterialize === true;
      const behaviorPolicyMaterializeRequested = opts.behaviorPolicyMaterialize === true;
      const backfillRequested = opts.backfill !== undefined;
      const drillRequested = opts.drill !== undefined;
      const behaviorActionRequested = behaviorCandidatesRequested || behaviorReplayRequested || behaviorDepsRequested
        || behaviorAttestRequested || behaviorMaterializeRequested || behaviorPolicyMaterializeRequested;
      const attestRequested = opts.attest !== undefined;
      const actions = [!!opts.plan, !!opts.rehearse, attestRequested, !!opts.observe, backfillRequested, drillRequested, queueRequested, candidatesRequested, behaviorCandidatesRequested, behaviorReplayRequested, behaviorDepsRequested, behaviorAttestRequested, behaviorMaterializeRequested, behaviorPolicyMaterializeRequested].filter(Boolean).length;
      const writesPrivateMemory = !!opts.plan || !!opts.rehearse || attestRequested || !!opts.observe
        || backfillRequested || behaviorAttestRequested || behaviorPolicyMaterializeRequested;
      if (actions > 1) throw new Error("choose only one G2 plan, rehearsal, structural attestation, observation, historical backfill, operational drill, queue, structural candidate, behavior candidate, behavior replay, dependency snapshot, behavior attestation, behavior assessment, or behavior policy materialization action");
      if (opts.allowInstallScript && !behaviorDepsRequested && !behaviorPolicyMaterializeRequested) throw new Error("--allow-install-script requires --behavior-deps or --behavior-policy-materialize");
      if (opts.behaviorDecision && !behaviorActionRequested) throw new Error("--behavior-decision requires a behavior candidate, replay, dependency, attestation, assessment, or materialization action");
      const service = new ConstitutionService(store, root);
      let output: unknown;
      if (opts.plan) {
        const appended = service.createG2Plan(JSON.parse(readFileSync(resolve(opts.plan), "utf8")) as CompileG2PlanInput);
        output = { appended, readiness: service.g2Readiness() };
      } else if (attestRequested) {
        if (opts.result || opts.evidence || opts.notes) throw new Error("--attest does not accept rehearsal --result, --evidence, or --notes");
        if (!opts.reviewHash) throw new Error("--attest requires --review-hash");
        if (opts.disposition !== "selected" && opts.disposition !== "rejected") throw new Error("--attest requires --disposition selected|rejected");
        if (!opts.actor) throw new Error("--attest requires --actor");
        if (!opts.reason) throw new Error("--attest requires --reason");
        const reviewOptions = {
          since: opts.candidateSince,
          maxCommits: Number(opts.candidateCommits),
          limit: Number(opts.candidateLimit),
        };
        const appended = service.attestG2Candidate(opts.attest!, opts.reviewHash, opts.disposition, opts.actor, opts.reason, {
          ...reviewOptions,
          supersedes: opts.supersedes,
        });
        output = { appended, review: service.g2CandidateReview(reviewOptions) };
      } else if (opts.rehearse) {
        if (opts.reviewHash || opts.disposition || opts.reason) throw new Error("--rehearse does not accept candidate --review-hash, --disposition, or --reason");
        if (opts.result !== "passed" && opts.result !== "failed") throw new Error("--rehearse requires --result passed|failed");
        if (!opts.actor) throw new Error("--rehearse requires --actor");
        if (!opts.evidence?.length) throw new Error("--rehearse requires at least one --evidence sha1 hash");
        if (!opts.notes) throw new Error("--rehearse requires --notes");
        const appended = service.recordRunbookRehearsal(opts.rehearse, opts.result, opts.actor, opts.evidence, opts.notes, { supersedes: opts.supersedes });
        output = { appended, readiness: service.g2Readiness() };
      } else if (opts.observe) {
        indexRepo(store, root, { churn: false, requireClean: true });
        store.reindex();
        pumpMemoryHome(store, root, "public", "hunch: refresh Constitution G2 observation graph");
        output = { sweep: service.g2ShadowSweep(), readiness: service.g2Readiness() };
      } else if (backfillRequested) {
        output = { backfill: service.g2ShadowBackfill(Number(opts.backfill)), readiness: service.g2Readiness() };
      } else if (drillRequested) {
        const categories = opts.drill === "all" ? [...G2_RUNBOOK_CATEGORIES] : G2_RUNBOOK_CATEGORIES.filter((category) => category === opts.drill);
        if (!categories.length) throw new Error(`--drill must be all or one of: ${G2_RUNBOOK_CATEGORIES.join(", ")}`);
        output = { drills: categories.map((category) => service.g2OperationalDrill(category)), readiness: service.g2Readiness() };
      } else if (queueRequested) {
        output = service.g2ShadowQueue(Number(opts.queue));
      } else if (candidatesRequested) {
        output = service.g2CandidateReview({ since: opts.candidateSince, maxCommits: Number(opts.candidateCommits), limit: Number(opts.candidates) });
      } else if (behaviorCandidatesRequested) {
        if (opts.behaviorReviewHash) throw new Error("--behavior-candidates does not accept --behavior-review-hash");
        output = service.g2BehaviorCandidateReview({ since: opts.candidateSince, maxCommits: Number(opts.candidateCommits), limit: Number(opts.behaviorCandidates), decisionId: opts.behaviorDecision });
      } else if (behaviorReplayRequested) {
        if (!opts.behaviorReviewHash) throw new Error("--behavior-replay requires --behavior-review-hash");
        if (opts.result || opts.actor || opts.evidence || opts.notes || opts.reason || opts.reviewHash || opts.disposition || opts.supersedes || opts.allowInstallScript) {
          throw new Error("--behavior-replay accepts no human evidence or structural-attestation options");
        }
        output = service.g2BehaviorCandidateReplay(opts.behaviorReplay!, opts.behaviorReviewHash, {
          since: opts.candidateSince,
          maxCommits: Number(opts.candidateCommits),
          limit: Number(opts.candidateLimit),
          decisionId: opts.behaviorDecision,
        });
      } else if (behaviorDepsRequested) {
        if (!opts.behaviorReviewHash) throw new Error("--behavior-deps requires --behavior-review-hash");
        if (opts.result || opts.actor || opts.evidence || opts.notes || opts.reason || opts.reviewHash || opts.disposition || opts.supersedes) {
          throw new Error("--behavior-deps accepts no human evidence or structural-attestation options");
        }
        output = service.g2BehaviorDependencySnapshots(opts.behaviorDeps!, opts.behaviorReviewHash, {
          since: opts.candidateSince,
          maxCommits: Number(opts.candidateCommits),
          limit: Number(opts.candidateLimit),
          decisionId: opts.behaviorDecision,
          allowInstallScripts: opts.allowInstallScript ?? [],
          timeoutMs: Number(opts.dependencyTimeoutMs),
        });
      } else if (behaviorAttestRequested) {
        if (!opts.behaviorReviewHash) throw new Error("--behavior-attest requires --behavior-review-hash");
        if (opts.disposition !== "selected" && opts.disposition !== "rejected") throw new Error("--behavior-attest requires --disposition selected|rejected");
        if (!opts.actor) throw new Error("--behavior-attest requires --actor");
        if (!opts.reason) throw new Error("--behavior-attest requires --reason");
        if (opts.result || opts.evidence || opts.notes || opts.reviewHash || opts.allowInstallScript) {
          throw new Error("--behavior-attest accepts no rehearsal, structural-review, or dependency-install options");
        }
        const reviewOptions = {
          since: opts.candidateSince,
          maxCommits: Number(opts.candidateCommits),
          limit: Number(opts.candidateLimit),
          decisionId: opts.behaviorDecision,
        };
        const appended = service.attestG2BehaviorCandidate(
          opts.behaviorAttest!,
          opts.behaviorReviewHash,
          opts.disposition,
          opts.actor,
          opts.reason,
          { ...reviewOptions, supersedes: opts.supersedes },
        );
        output = { appended, review: service.g2BehaviorCandidateReview(reviewOptions) };
      } else if (behaviorMaterializeRequested) {
        if (opts.result || opts.actor || opts.evidence || opts.notes || opts.reason || opts.reviewHash || opts.disposition || opts.supersedes || opts.behaviorReviewHash || opts.allowInstallScript) {
          throw new Error("--behavior-materialize accepts no human evidence, review-hash, or dependency-install options");
        }
        output = service.g2BehaviorMaterializationAssessment({
          since: opts.candidateSince,
          maxCommits: Number(opts.candidateCommits),
          limit: Number(opts.candidateLimit),
          decisionId: opts.behaviorDecision,
        });
      } else if (behaviorPolicyMaterializeRequested) {
        if (opts.result || opts.actor || opts.evidence || opts.notes || opts.reason || opts.reviewHash || opts.disposition || opts.supersedes || opts.behaviorReviewHash) {
          throw new Error("--behavior-policy-materialize accepts no human evidence or review-hash options");
        }
        output = service.g2BehaviorPolicyMaterialize({
          since: opts.candidateSince,
          maxCommits: Number(opts.candidateCommits),
          limit: Number(opts.candidateLimit),
          decisionId: opts.behaviorDecision,
          allowInstallScripts: opts.allowInstallScript ?? [],
          dependencyTimeoutMs: Number(opts.dependencyTimeoutMs),
        });
      } else if (opts.result || opts.actor || opts.evidence || opts.notes || opts.reason || opts.reviewHash || opts.disposition || opts.supersedes || opts.behaviorReviewHash || opts.allowInstallScript) {
        throw new Error("human evidence options require --rehearse <runbook-id> or --attest <candidate-id>");
      } else {
        output = service.g2Readiness();
      }
      const readiness = service.g2Readiness();
      if (writesPrivateMemory) pumpMemoryHome(store, root, "private", "hunch: update Constitution G2 evidence");
      console.log(JSON.stringify(output, null, 2));
      if (opts.strict && readiness.recommendation !== "eligible_for_human_g2_signoff") process.exitCode = 1;
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

constitutionCmd
  .command("g3")
  .description("Inspect exact private G3 advisory evidence; optionally append a preregistration, human plan, proof review, or executable adapter receipt. Never signs off G3.")
  .option("--experiment <file>", "append an immutable private EXP-01 or EXP-03 preregistration from JSON")
  .option("--plan <file>", "append a private human-selected G3 plan bound to exact G2 readiness and experiment records")
  .option("--review <file>", "append a measured human proof-card review for one plan-selected policy")
  .option("--conformance", "execute and append the exact current plan's supported three-client adapter fixture")
  .option("--timeout-ms <n>", "timeout for the executable adapter conformance fixture", "180000")
  .option("--strict", "exit nonzero while the packet is not eligible for explicit human G3 signoff")
  .action((opts: { experiment?: string; plan?: string; review?: string; conformance?: boolean; timeoutMs: string; strict?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const actions = [!!opts.experiment, !!opts.plan, !!opts.review, !!opts.conformance].filter(Boolean).length;
      if (actions > 1) throw new Error("choose only one G3 preregistration, plan, proof review, or adapter-conformance action");
      const service = new ConstitutionService(store, root);
      let output: unknown;
      if (opts.experiment) {
        const appended = service.registerG3Experiment(JSON.parse(readFileSync(resolve(opts.experiment), "utf8")) as CompileExperimentPreregistrationInput);
        output = { appended, readiness: service.g3Readiness() };
      } else if (opts.plan) {
        const appended = service.createG3Plan(JSON.parse(readFileSync(resolve(opts.plan), "utf8")) as CompileG3PlanInput);
        output = { appended, readiness: service.g3Readiness() };
      } else if (opts.review) {
        const input = JSON.parse(readFileSync(resolve(opts.review), "utf8")) as Parameters<ConstitutionService["recordG3ProofReview"]>[0];
        const appended = service.recordG3ProofReview(input);
        output = { appended, readiness: service.g3Readiness() };
      } else if (opts.conformance) {
        const appended = service.g3AdapterConformance({ timeoutMs: Number(opts.timeoutMs) });
        output = { appended, readiness: service.g3Readiness() };
      } else {
        output = service.g3Readiness();
      }
      const readiness = service.g3Readiness();
      if (actions) pumpMemoryHome(store, root, "private", "hunch: update Constitution G3 evidence");
      console.log(JSON.stringify(output, null, 2));
      if (opts.strict && readiness.recommendation !== "eligible_for_human_g3_signoff") process.exitCode = 1;
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

// ---- experiment (fresh preregistration-bound execution) -----------------
const experimentCmd = program
  .command("experiment")
  .description("Lock, execute, review, and report fresh private preregistered experiments. No result grants policy authority.");

experimentCmd
  .command("validate")
  .description("Validate and content-address a draft case bank against the current preregistration without writing it.")
  .argument("<file>", "case bank JSON input")
  .action((file: string) => {
    const { store, root } = storeFor();
    try {
      const input = JSON.parse(readFileSync(resolve(file), "utf8")) as CompileExperimentCaseBankInput;
      console.log(JSON.stringify(new ConstitutionService(store, root).validateExperimentCaseBank(input), null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("prepare")
  .description("Lock a fresh private case bank to the exact current preregistration before assignment.")
  .argument("<file>", "case bank JSON input")
  .action((file: string) => {
    const { store, root } = storeFor();
    try {
      const input = JSON.parse(readFileSync(resolve(file), "utf8")) as CompileExperimentCaseBankInput;
      const service = new ConstitutionService(store, root);
      const bank = service.lockExperimentCaseBank(input);
      pumpMemoryHome(store, root, "private", "hunch: prepare Constitution experiment");
      console.log(JSON.stringify(bank, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("create")
  .description("Create one immutable balanced assignment manifest; one run is allowed per preregistration.")
  .argument("<case-bank-id>", "locked private case bank id")
  .requiredOption("--sample-per-arm <n>", "full preregistered target per arm; the minimum is only a checkpoint")
  .requiredOption("--actor <actor>", "explicit owner (human:, git:, or github:)")
  .requiredOption("--reason <text>", "why this exact run manifest is being created")
  .option("--provider <provider>", "EXP-01 subscription CLI: claude-cli | codex-cli")
  .option("--model <model>", "exact EXP-01 model version or alias")
  .option("--max-turns <n>", "maximum agent turns for every EXP-01 assignment", "40")
  .action((caseBankId: string, opts: { samplePerArm: string; actor: string; reason: string; provider?: string; model?: string; maxTurns: string }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const bank = service.experimentRepository.listCaseBanks().find((item) => item.id === caseBankId);
      if (!bank) throw new Error(`unknown private experiment case bank: ${caseBankId}`);
      if (bank.experiment === "EXP-01" && opts.provider !== "claude-cli" && opts.provider !== "codex-cli") {
        throw new Error("EXP-01 run creation requires explicit --provider claude-cli|codex-cli; Hunch never chooses which subscription to spend");
      }
      if (bank.experiment === "EXP-01" && !opts.model) throw new Error("EXP-01 run creation requires an exact --model stratum");
      if (bank.experiment === "EXP-03" && (opts.provider || opts.model)) throw new Error("EXP-03 is a human-review experiment and accepts no model provider");
      const provider = opts.provider as "claude-cli" | "codex-cli" | undefined;
      const appended = service.createExperimentRun(caseBankId, {
        sample_per_arm: Number(opts.samplePerArm),
        ...(provider ? { provider, provider_version: subscriptionCliVersion(provider), model_version: opts.model, max_turns: Number(opts.maxTurns) } : {}),
        actor: opts.actor,
        reason: opts.reason,
      });
      pumpMemoryHome(store, root, "private", `hunch: create Constitution experiment ${appended.id}`);
      console.log(JSON.stringify({ appended, report: service.experimentReport(appended.id) }, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("run")
  .description("Execute the next pending EXP-01 assignments with the manifest-selected subscription CLI.")
  .argument("<run-id>", "immutable experiment run id")
  .option("--limit <n>", "maximum assignments to execute in this invocation", "1")
  .option("--timeout-ms <n>", "per-assignment subscription CLI timeout", "1800000")
  .action((runId: string, opts: { limit: string; timeoutMs: string }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const executed = service.executeExperimentRun(runId, {
        limit: Number(opts.limit),
        timeoutMs: Number(opts.timeoutMs),
      });
      pumpMemoryHome(store, root, "private", `hunch: execute Constitution experiment ${runId}`);
      console.log(JSON.stringify(executed, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("qualify")
  .description("Record a passing excluded comprehension check before an EXP-03 revision-2 timed review.")
  .argument("<file>", "reviewer qualification JSON")
  .action((file: string) => {
    const { store, root } = storeFor();
    try {
      const input = JSON.parse(readFileSync(resolve(file), "utf8")) as Parameters<ConstitutionService["qualifyExperimentReviewer"]>[0];
      const service = new ConstitutionService(store, root);
      const qualification = service.qualifyExperimentReviewer(input);
      pumpMemoryHome(store, root, "private", "hunch: qualify Constitution experiment reviewer");
      console.log(JSON.stringify(qualification, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("next")
  .description("Start or resume the next randomized EXP-03 human review and return only its assigned treatment.")
  .argument("<run-id>", "immutable experiment run id")
  .requiredOption("--reviewer <actor>", "explicit human reviewer")
  .action((runId: string, opts: { reviewer: string }) => {
    const { store, root } = storeFor();
    try {
      const service = new ConstitutionService(store, root);
      const review = service.nextExperimentReview(runId, opts.reviewer);
      pumpMemoryHome(store, root, "private", `hunch: start Constitution experiment review ${runId}`);
      console.log(JSON.stringify(review, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("submit")
  .description("Complete a machine-timed EXP-03 review; duration is derived from the append-only start record.")
  .argument("<run-id>", "immutable experiment run id")
  .argument("<assignment-id>", "assignment returned by experiment next")
  .argument("<file>", "review outcome JSON without a duration field")
  .action((runId: string, assignmentId: string, file: string) => {
    const { store, root } = storeFor();
    try {
      const input = JSON.parse(readFileSync(resolve(file), "utf8")) as Parameters<ConstitutionService["submitExperimentReview"]>[2];
      const service = new ConstitutionService(store, root);
      const appended = service.submitExperimentReview(runId, assignmentId, input);
      pumpMemoryHome(store, root, "private", `hunch: submit Constitution experiment review ${runId}`);
      console.log(JSON.stringify({ appended, report: service.experimentReport(runId) }, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("respond")
  .description("Complete a revision-2 EXP-03 review with the standardized plain-language response: one choice, the rule you keep (accept/edit), one sentence of reasoning. Duration derives from the append-only start record; metrics are mapped deterministically — never hand-crafted.")
  .argument("<run-id>", "immutable experiment run id")
  .argument("<assignment-id>", "assignment returned by experiment next")
  .requiredOption("--reviewer <actor>", "explicit human reviewer (human:name)")
  .requiredOption("--choice <choice>", "accept | edit | reject | cannot_decide")
  .requiredOption("--reason <text>", "one plain-language sentence")
  .option("--rule <text>", "the rule exactly as it should be recorded (required for accept/edit)")
  .option("--rule-file <file>", "read the rule text from a file instead of --rule")
  .option("--inspected", "arm C only: you looked at the supporting checks before answering")
  .option("--confirmed-private-leak", "record an independently confirmed private leak incident")
  .option("--data-loss", "record a data loss/corruption incident")
  .option("--unsafe-evaluator", "record unsafe evaluator behavior")
  .action((runId: string, assignmentId: string, opts: { reviewer: string; choice: string; reason: string; rule?: string; ruleFile?: string; inspected?: boolean; confirmedPrivateLeak?: boolean; dataLoss?: boolean; unsafeEvaluator?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (opts.rule && opts.ruleFile) throw new Error("pass --rule or --rule-file, not both");
      const rule = opts.ruleFile ? readFileSync(resolve(opts.ruleFile), "utf8") : opts.rule ?? null;
      const service = new ConstitutionService(store, root);
      const appended = service.respondExperimentReview(runId, assignmentId, {
        reviewer: opts.reviewer,
        choice: opts.choice as "accept" | "edit" | "reject" | "cannot_decide",
        rule_text: rule,
        reason: opts.reason,
        inspected_supporting_checks: !!opts.inspected,
        confirmed_private_leak: !!opts.confirmedPrivateLeak,
        data_loss_or_corruption: !!opts.dataLoss,
        unsafe_evaluator_behavior: !!opts.unsafeEvaluator,
      });
      pumpMemoryHome(store, root, "private", `hunch: respond to Constitution experiment ${runId}`);
      console.log(JSON.stringify({ appended, report: service.experimentReport(runId) }, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("followup")
  .description("Append the preregistered seven-day EXP-03 reversal measurement.")
  .argument("<run-id>", "immutable experiment run id")
  .argument("<assignment-id>", "completed review assignment")
  .argument("<file>", "follow-up JSON")
  .action((runId: string, assignmentId: string, file: string) => {
    const { store, root } = storeFor();
    try {
      const input = JSON.parse(readFileSync(resolve(file), "utf8")) as Parameters<ConstitutionService["recordExperimentFollowup"]>[2];
      const service = new ConstitutionService(store, root);
      const appended = service.recordExperimentFollowup(runId, assignmentId, input);
      pumpMemoryHome(store, root, "private", `hunch: follow up Constitution experiment ${runId}`);
      console.log(JSON.stringify({ appended, report: service.experimentReport(runId) }, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

experimentCmd
  .command("stop")
  .description("Irreversibly stop a run for a preregistered safety/privacy or provider-wide inability condition.")
  .argument("<run-id>", "immutable experiment run id")
  .argument("<file>", "stop receipt JSON with category, actor, reason, and evidence_hashes")
  .action((runId: string, file: string) => {
    const { store, root } = storeFor();
    try {
      const input = JSON.parse(readFileSync(resolve(file), "utf8")) as Parameters<ConstitutionService["stopExperiment"]>[1];
      const service = new ConstitutionService(store, root);
      const appended = service.stopExperiment(runId, input);
      pumpMemoryHome(store, root, "private", `hunch: stop Constitution experiment ${runId}`);
      console.log(JSON.stringify({ appended, report: service.experimentReport(runId) }, null, 2));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      store.close();
    }
  });

for (const command of ["status", "report"] as const) {
  experimentCmd
    .command(command)
    .description(command === "status" ? "Show raw denominators and remaining assignments." : "Emit the deterministic preregistration-bound analysis receipt.")
    .argument("<run-id>", "immutable experiment run id")
    .action((runId: string) => {
      const { store, root } = storeFor();
      try {
        console.log(JSON.stringify(new ConstitutionService(store, root).experimentReport(runId), null, 2));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });
}

// ---- landscape (review + explicitly adopt exact repository candidates) ---
const landscapeCmd = program
  .command("landscape")
  .description("Review exact-revision Engineering Landscape candidates and explicitly adopt them into the graph.");

landscapeCmd
  .command("review")
  .description("Discover a read-only, hash-bound candidate set. This command never writes graph authority.")
  .option("--ref <ref>", "Git commit/ref to inspect", "HEAD")
  .option("--json", "emit the complete machine-readable discovery envelope")
  .action((opts: { ref: string; json?: boolean }) => {
    const root = findRoot();
    const discovery = discoverRepositoryLandscape(root, opts.ref);
    if (opts.json) {
      console.log(JSON.stringify(discovery, null, 2));
      return;
    }
    console.log(`Landscape candidates at ${discovery.sourceRevision}`);
    console.log(`Discovery: ${discovery.discoveryHash}`);
    console.log(`Repository identity: ${discovery.repositoryRootIdentity}\n`);
    console.log(`RESOURCES (${discovery.resources.length})`);
    for (const candidate of discovery.resources) {
      console.log(`  ${candidate.candidateHash}  ${candidate.record.id}  ${candidate.record.name}`);
    }
    console.log(`\nRELATIONSHIPS (${discovery.relationships.length})`);
    for (const candidate of discovery.relationships) {
      console.log(`  ${candidate.candidateHash}  ${candidate.record.from} --${candidate.record.type}--> ${candidate.record.to}`);
    }
    if (discovery.issues.length) {
      console.log(`\nISSUES (${discovery.issues.length})`);
      for (const issue of discovery.issues) {
        console.log(`  ${issue.code}  ${issue.sourcePath}${issue.sourceField ? `#${issue.sourceField}` : ""} — ${issue.detail}`);
      }
    }
    console.log("\nNothing was written. Review the candidates, then adopt all of them with:");
    console.log(`  hunch landscape adopt --ref ${discovery.sourceRevision} --expected ${discovery.discoveryHash} --all --reviewed-by <you>${discovery.issues.length ? " --acknowledge-issues" : ""}`);
    console.log("Or pass --candidate <hash...> to adopt an explicit subset; relationships require both endpoint resources.");
  });

// ---- dna (read-only, exact-revision repository convention profile) -------
const dnaCmd = program
  .command("dna")
  .description("See the project's habits.");

dnaCmd
  .command("inspect")
  .description("Show the habits found in one version of the project.")
  .option("--ref <ref>", "Git commit/ref to inspect", "HEAD")
  .option("--json", "emit the complete machine-readable profile")
  .action((opts: { ref: string; json?: boolean }) => {
    try {
      const profile = discoverProjectDna(findRoot(), opts.ref);
      if (opts.json) {
        console.log(JSON.stringify(profile, null, 2));
        return;
      }
      console.log(`Project DNA at ${profile.repository_revision}`);
      console.log(`Profile: ${profile.profile_id} (${profile.content_hash})`);
      console.log(`Evidence: ${profile.history_sample_count} commit subject(s), ${profile.source_files.length} convention file(s)`);
      if (profile.source_files.length) console.log(`Sources: ${profile.source_files.join(", ")}`);
      console.log(`\nTRAITS (${profile.traits.length})`);
      for (const trait of profile.traits) {
        console.log(`  ${trait.id}  [${trait.category}/${trait.confidence.toFixed(3)}] ${trait.claim}`);
        console.log(`    ${trait.evidence.map((evidence) => `${evidence.ref} @ ${evidence.revision.slice(0, 12)} (${evidence.content_hash})`).join("; ")}`);
      }
      console.log("\nAdvisory observation only; no trait was adopted into graph authority.");
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  });

dnaCmd
  .command("match")
  .description("Score a title or message against the habits.")
  .requiredOption("--kind <kind>", "artifact kind: commit, pull_request, issue, or message")
  .requiredOption("--title <title>", "artifact title or commit subject")
  .option("--body <body>", "artifact body (for example a PR description)")
  .option("--ref <ref>", "Git commit/ref whose DNA should be used", "HEAD")
  .option("--json", "emit the complete machine-readable match envelope")
  .action((opts: { kind: string; title: string; body?: string; ref: string; json?: boolean }) => {
    try {
      if (!( ["commit", "pull_request", "issue", "message"] as const).includes(opts.kind as ProjectDnaArtifact["kind"])) {
        return fail("--kind must be commit, pull_request, issue, or message");
      }
      const profile = discoverProjectDna(findRoot(), opts.ref);
      const match = evaluateProjectDnaMatch(profile, {
        kind: opts.kind as ProjectDnaArtifact["kind"],
        title: opts.title,
        body: opts.body,
      });
      if (opts.json) {
        console.log(JSON.stringify(match, null, 2));
        return;
      }
      console.log(`Project Match: ${match.score === null ? "not enough deterministic checks" : `${match.score.toFixed(1)}/100`}`);
      console.log(`Profile: ${match.profile_id} @ ${match.repository_revision}`);
      for (const check of match.checks.filter((candidate) => candidate.applicable)) {
        console.log(`  ${check.passed ? "PASS" : "FAIL"}  ${check.key} — ${check.detail}`);
      }
      console.log("Advisory only; the score does not grant or change enforcement authority.");
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  });

dnaCmd
  .command("context")
  .description("Show the lines an assistant gets.")
  .option("--ref <ref>", "Git commit/ref to inspect", "HEAD")
  .option("--traits <count>", "maximum traits in the orientation slice", "8")
  .option("--json", "emit the complete machine-readable supplement")
  .action((opts: { ref: string; traits: string; json?: boolean }) => {
    try {
      const traitCap = Number(opts.traits);
      const supplement = projectDnaDeliverySupplement(discoverProjectDna(findRoot(), opts.ref), traitCap);
      if (opts.json) console.log(JSON.stringify(supplement, null, 2));
      else console.log(supplement?.text ?? "No evidence-backed Project DNA traits yet.");
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  });

dnaCmd
  .command("diff")
  .description("Compare two versions.")
  .argument("<from>", "older Git revision")
  .argument("<to>", "newer Git revision")
  .option("--json", "emit the complete sealed delta")
  .action((from: string, to: string, opts: { json?: boolean }) => {
    try {
      const root = findRoot();
      const delta = diffProjectDna(discoverProjectDna(root, from), discoverProjectDna(root, to));
      if (opts.json) {
        console.log(JSON.stringify(delta, null, 2));
        return;
      }
      console.log(`Project DNA drift ${delta.delta_id}: ${delta.changed ? `${delta.changes.length} change(s)` : "no observed change"}`);
      for (const change of delta.changes) console.log(`  ${change.kind}  ${change.key}`);
      console.log("Observation only; no Project DNA profile or graph authority was rewritten.");
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  });

landscapeCmd
  .command("adopt")
  .description("Human-confirm a reviewed candidate set and write only those exact records through Hunch's normal graph boundary.")
  .option("--ref <ref>", "exact Git commit/ref that was reviewed", "HEAD")
  .requiredOption("--expected <hash>", "discovery hash printed by landscape review")
  .requiredOption("--reviewed-by <label>", "credential-free operator/reviewer label")
  .option("--all", "adopt every candidate in the reviewed discovery")
  .option("--candidate <hashes...>", "adopt only these candidate hashes")
  .option("--acknowledge-issues", "confirm that the printed discovery issues were reviewed")
  .option("--refresh-reviewed", "replace only byte-proven records from an older reviewed exact revision")
  .action((opts: {
    ref: string;
    expected: string;
    reviewedBy: string;
    all?: boolean;
    candidate?: string[];
    acknowledgeIssues?: boolean;
    refreshReviewed?: boolean;
  }) => {
    if (opts.all && opts.candidate?.length) return fail("choose either --all or --candidate, not both");
    if (!opts.all && !opts.candidate?.length) return fail("choose --all or name reviewed hashes with --candidate <hashes...>");
    if (opts.refreshReviewed && !opts.all) return fail("--refresh-reviewed requires --all so the complete prior review can be proven");
    const { store, root } = storeFor();
    try {
      const discovery = discoverRepositoryLandscape(root, opts.ref);
      const existingResources = store.recs("resources");
      const existingRelationships = store.recs("edges");
      const selectedHashes = new Set(opts.all
        ? [...discovery.resources, ...discovery.relationships].map((candidate) => candidate.candidateHash)
        : opts.candidate!);
      const selectedIds = new Set(
        [...discovery.resources, ...discovery.relationships]
          .filter((candidate) => selectedHashes.has(candidate.candidateHash))
          .map((candidate) => candidate.record.id),
      );
      const previousRevisions = opts.refreshReviewed
        ? [...new Set([...existingResources, ...existingRelationships]
          .filter((record) => selectedIds.has(record.id))
          .map((record) => record.currentness?.source_revision)
          .filter((revision): revision is string => Boolean(revision) && revision !== discovery.sourceRevision))]
          .sort(compareCodeUnits)
        : [];
      if (previousRevisions.length > MAX_LANDSCAPE_REFRESH_REVISIONS) {
        return fail(`reviewed refresh needs ${previousRevisions.length} prior revisions; the safe limit is ${MAX_LANDSCAPE_REFRESH_REVISIONS}`);
      }
      const previousDiscoveries = previousRevisions.map((revision) => discoverRepositoryLandscape(root, revision));
      const plan = planLandscapeAdoption({
        discovery,
        expectedDiscoveryHash: opts.expected,
        reviewer: opts.reviewedBy,
        candidateHashes: opts.all ? "all" : opts.candidate!,
        acknowledgeIssues: opts.acknowledgeIssues,
        existingResources,
        existingRelationships,
        refreshReviewed: opts.refreshReviewed,
        previousDiscoveries,
      });
      // Reviewed relationships are stored in the edges index and nowhere else, so a gitignored
      // index would lose them on the next clone.
      if (plan.relationshipsToWrite.length && store.captureHome(false, "edges") === "public" && indexIsLocal(hunchPaths(root))) {
        return fail("this repository keeps .hunch/edges out of git (\"index\": \"local\" in .hunch/config.json), so reviewed relationships would be lost on the next clone. Remove that setting and the hunch local index block in .gitignore first.");
      }
      for (const resource of plan.resourcesToWrite) store.putCapture("resources", resource);
      for (const relationship of plan.relationshipsToWrite) store.putCapture("edges", relationship);
      store.reindex();
      if (plan.resourcesToWrite.length || plan.relationshipsToWrite.length) {
        pumpMemoryHome(store, root, store.captureHome(false, "resources"), "hunch: adopt reviewed Engineering Landscape candidates");
      }
      console.log(JSON.stringify(plan.receipt, null, 2));
      const refreshed = plan.refreshedResourceIds.length + plan.refreshedRelationshipIds.length;
      console.log(`✓ accepted ${plan.receipt.acceptedResourceIds.length} resource(s) and ${plan.receipt.acceptedRelationshipIds.length} relationship(s); wrote ${plan.resourcesToWrite.length + plan.relationshipsToWrite.length} (${refreshed} refreshed), reused ${plan.receipt.reusedResourceIds.length + plan.receipt.reusedRelationshipIds.length}.`);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    } finally {
      store.close();
    }
  });

// ---- compare (rank N candidate solutions by architectural fit) ------------
program
  .command("compare")
  .description("Rank branches that solve the same task by how well they fit the memory.")
  .argument("<candidates...>", "refs to compare (branches or commits), e.g. feat-a feat-b feat-c")
  .option("--base <ref>", "base to diff each candidate against (3-dot, since merge-base)", "main")
  .action((candidates: string[], opts: { base: string }) => {
    const { store, root } = storeFor();
    if (!isGitRepo(root)) { store.close(); return fail("compare needs a git repo"); }
    if (!revExists(opts.base, root)) { store.close(); return fail(`base ref "${opts.base}" not found (pass --base <ref>)`); }
    const unknown = candidates.filter((ref) => !revExists(ref, root));
    if (unknown.length) { store.close(); return fail(`no branch or commit named ${unknown.map((ref) => `"${ref}"`).join(", ")}`); }
    store.reindex();
    const ranked = compareCandidates(store, root, opts.base, candidates);
    const icon = (v: string) => (v === "pass" ? "✅" : v === "warn" ? "⚠️ " : "⛔");
    console.log(`Candidates vs ${opts.base} — best architectural fit first:\n`);
    ranked.forEach((c, i) => {
      if (c.error) { console.log(`  ${i + 1}. ${c.ref} — ${c.error}`); return; }
      const best = i === 0 ? dim("  ← best fit") : "";
      console.log(`  ${i + 1}. ${icon(c.verdict)} ${c.ref}  [${c.verdict}]  ${c.blocking} blocking · ${c.direct} direct · ${c.near} near · ${c.vetoes} veto · ${c.redundant} redundant  (${c.files} files)${best}`);
    });
    store.close();
  });

// ---- embed (opt-in semantic search) ---------------------------------------
program
  .command("embed")
  .description("Prepare search by meaning. Needs an extra package.")
  .option("--batch <n>", "embedding batch size", "32")
  .action(async (opts: { batch: string }) => {
    const { store } = storeFor();
    const embedder = await selectEmbedder();
    if (!embedder) {
      console.log("Semantic search needs a local embedding model, which isn't installed.");
      console.log("  Enable it:  npm i -g @huggingface/transformers   (then re-run `hunch embed`)");
      console.log("  Until then, `hunch query` uses fast keyword (FTS) search — no setup needed.");
      store.close();
      return; // not an error: the lean install simply doesn't have semantic search
    }
    store.json.ensureDirs();
    store.reindex(); // make `search` + doc hashes current before embedding
    const stats = store.embeddingStats(embedder.id);
    const todo = stats.total - stats.embedded;
    if (todo === 0) {
      console.log(`✓ All ${stats.total} doc(s) already embedded (model ${embedder.id}). Nothing to do.`);
      store.close();
      return;
    }
    process.stdout.write(`Embedding ${todo} doc(s) with ${embedder.id} (first run downloads the model ~90MB, one time)…\n`);
    try {
      const res = await store.embedAll(embedder, {
        batch: Number(opts.batch),
        onProgress: (done, total) => process.stdout.write(`\r  ${done}/${total} embedded   `),
      });
      process.stdout.write("\n");
      console.log(`✓ embedded ${res.embedded} doc(s) (${res.skipped} already current). Model: ${embedder.id}.`);
      console.log(`  Try:  hunch query --semantic "<question>"   — the MCP server uses it automatically.`);
    } catch (e) {
      // The availability probe (createRequire.resolve) can succeed while the
      // runtime ESM import/model load fails — e.g. the package is only
      // resolvable via NODE_PATH, or a native backend is missing. Degrade with
      // an actionable hint instead of a stack trace; queries stay on keyword search.
      process.stdout.write("\n");
      console.log("Semantic model is present but failed to load — staying on keyword (FTS) search.");
      console.log(`  reason: ${(e as Error).message.split("\n")[0]}`);
      console.log("  Install @huggingface/transformers where hunch actually runs (a global `hunch` needs a global install; running from source needs it in the repo's node_modules).");
    }
    store.close();
  });

// ---- why ------------------------------------------------------------------
program
  .command("why")
  .description("Explain why a file, a function or a record is the way it is.")
  .argument("<target>", "file path, symbol name, topic, or record id (dec_/con_/bug_/fnd_/cmp_)")
  .option("--as-of <ref>", "time-travel: what was believed as of a commit/tag/branch (e.g. v0.7.0, HEAD~5)")
  .option("--json", "print the same data as one JSON object")
  .action(async (target: string, opts: { asOf?: string; json?: boolean }) => {
    const { store, root } = storeFor();
    const asOf = opts.asOf ? asOfDate(opts.asOf, root) : undefined;
    if (opts.asOf && !asOf) return fail(`could not resolve --as-of "${opts.asOf}" to a commit (need a git repo and a valid ref)`);
    const w = store.why(target, { asOf });
    // A topic names its current decision (two of them, when the topic is contested).
    if (!asOf && !w.byId?.record) w.decisions.unshift(...liveForTopic(store.told(store.allRecs("decisions")), target).filter((d) => !w.decisions.some((x) => x.id === d.id)));
    if (!asOf && store.isQuestion(target, w)) w.constraints = [];
    const shown = new Set([...w.decisions, ...w.constraints].map((r) => r.id));
    if (opts.json) {
      const stale = new Set((await staleBatched(store, root, shown)).map((x) => x.id));
      console.log(JSON.stringify(whyJson(target, w, stale, (id) => isPrivateHere(store, id)), null, 2));
      store.close();
      return;
    }
    const priv = (id: string) => (isPrivateHere(store, id) ? " (private)" : "");
    if (w.byId?.record) {
      if (asOf) console.log(`Why "${target}" (as of ${opts.asOf} — ${asOf.slice(0, 10)}):\n`);
      const [head = "", ...rest] = formatWhyRecord(w.byId);
      console.log([head + priv(w.byId.id), ...rest, ...(w.byId.record.kind === "decision" && !asOf ? thinkingBehind(store, w.byId.id) : [])].join("\n"));
      store.close();
      return;
    }
    const staleIds = new Set((await staleBatched(store, root, shown)).map((s) => s.id));
    const drift = (id: string) => (staleIds.has(id) ? " (its file changed since)" : "");
    console.log(asOf ? `Why "${target}" (as of ${opts.asOf} — ${asOf.slice(0, 10)}):\n` : `Why "${target}":\n`);
    if (w.decisions.length) {
      console.log("DECISIONS:");
      for (const d of w.decisions) console.log(`  • ${d.id} [${standing(d)}]${priv(d.id)}${drift(d.id)} ${d.title}\n      ${whyLine(d)} ⟨${d.provenance.source}, ${d.provenance.confidence}⟩`);
    }
    if (w.constraints.length) {
      const typo = asOf ? null : noSuchFileFor(root, target, w);
      if (typo) console.log(`${typo} These rules hold for every file:\n`);
      console.log("CONSTRAINTS (must not break):");
      for (const c of w.constraints) console.log(`  • ${c.id} [${c.severity}${ruleStateTag(c)}]${priv(c.id)}${drift(c.id)} ${c.statement}`);
    }
    if (w.bugs.length) {
      console.log("BUG HISTORY:");
      for (const b of w.bugs) console.log(`  • ${b.id} [${b.status}]${priv(b.id)} ${b.title} — ${b.root_cause}`);
    }
    if (!w.decisions.length && !w.constraints.length && !w.bugs.length) {
      const there = w.symbols.length > 0 || existsSync(join(root, target)), noFile = there ? null : noSuchFile(root, target);
      if (w.byId || (!there && WHY_RECORD_ID.test(target))) {
        console.log(w.byId ? formatWhyRecord(w.byId).join("\n") : `No record ${target}. Search the memory with: hunch query <words>`);
        process.exitCode = 1;
      } else if (memoryElsewhere(root)) console.log(ELSEWHERE);
      else if (there || noFile) console.log(noFile ?? `Nothing is recorded about this ${existsSync(join(root, target)) ? statSync(join(root, target)).isDirectory() ? "folder" : "file" : "name"}.`);
      else {
        // Not the name of anything: a question.
        store.reindexIfMoved();
        const hits = store.rankedSearch(target, 5), record = store.toldRecords();
        console.log(hits.length ? "It names no file, symbol, topic or record. What the memory has on it:\n" : "Nothing in the memory matches it.");
        for (const h of hits) console.log(formatSearchHit(h, isStateKind(h.kind) || h.kind === "decisions" || h.kind === "constraints" ? record(h.ref) : undefined, isPrivateHere(store, h.ref)));
      }
    }
    if (w.symbols.length) console.log(`\nSYMBOLS: ${w.symbols.map((s) => `${s.name} [fan-in ${s.metrics.fan_in}, churn ${s.metrics.churn_90d}]`).join(", ")}`);
    store.close();
  });

// ---- fragile --------------------------------------------------------------
program
  .command("fragile")
  .description("List the parts of the code most likely to break.")
  .option("--limit <n>", "how many", "15")
  .action((opts: { limit: string }) => {
    const { store } = storeFor();
    const nodes = store.fragility(Number(opts.limit));
    if (!nodes.length) {
      console.log("No fragility signal yet (index the repo and accumulate bug history first).");
    } else {
      console.log("Most fragile symbols (fragility = bugs × churn × centrality):\n");
      for (const n of nodes) console.log(`  ${n.score.toFixed(2)}  ${n.name}  ${dim(n.file)}\n         ${n.evidence.join(" · ") || "—"}`);
    }
    store.close();
  });

// ---- record-bug -----------------------------------------------------------
program
  .command("record-bug")
  .description("Save a bug from a failing test.")
  .requiredOption("--test <id>", "failing test id/name")
  .requiredOption("--message <msg>", "failure message / stack")
  .option("--private", "keep the bug and its failure text in the private overlay; uses deterministic local synthesis")
  .action(async (opts: { test: string; message: string; private?: boolean }) => {
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
    if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
    store.json.ensureDirs();
    const r = await recordFailure(store, root, { test: opts.test, message: opts.message }, { private: opts.private, byPerson: personTokenVerified() });
    store.reindex();
    pumpMemoryHomes(store, root, r.touchedHomes, `hunch: capture ${r.bug.id}`);
    console.log(`✓ recorded bug ${r.bug.id} via ${r.provider}: "${r.bug.title}"${opts.private ? " [private overlay; local-only synthesis]" : ""}`);
    if (r.bug.lineage.recurrence_of) console.log(`  ↳ recurrence of ${r.bug.lineage.recurrence_of}`);
    if (r.constraint && r.constraintKept) console.log(`  ↳ kept existing guard ${r.constraint.id} unchanged (${r.constraint.status})`);
    else if (r.constraint) console.log(`  ↳ promoted constraint ${r.constraint.id} [${r.constraint.severity}]: ${r.constraint.statement}`);
    store.close();
  });

// ---- lock / unlock / locks (human-approved, immutable design files — core/locks.ts) --
/** Approving or releasing a locked file is a human act: refuse without an interactive
 *  terminal, so an agent's shell can never approve its own change. */
async function confirmHuman(question: string): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

/** Who approves: the name given, or the one in Git. */
const approver = (root: string, given: string | undefined): string => {
  const name = given ?? gitUserName(root);
  if (!name) throw new Error("your name is not known here. Set it with `git config --global user.name \"Your Name\"`, or add --reviewed-by \"Your Name\"");
  return name;
};

program
  .command("lock")
  .description("Lock approved design files, so an assistant can't change them.")
  .argument("<files...>", "repo-relative files to lock")
  .option("--reviewed-by <name>", "who approves these exact contents (default: your name in Git)")
  .option("--kind <kind>", `what the file is: ${LOCK_KINDS.join(" | ")}`, "hld")
  .option("--note <text>", "optional note stored with the lock")
  .action(async (files: string[], opts: { reviewedBy?: string; kind: string; note?: string }) => {
    const root = findRoot();
    if (!(LOCK_KINDS as readonly string[]).includes(opts.kind)) return fail(`--kind must be one of ${LOCK_KINDS.join(", ")}`);
    const targets = files.map((f) => repoRelativeTarget(resolve(f), root));
    const bad = targets.filter((t) => !lockablePath(t) || !fileSha(root, t));
    if (bad.length) return fail(`not lockable (missing, outside the repo, a glob, or under .hunch/): ${bad.join(", ")}`);
    const reg = readLocks(root);
    if (reg.corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
    const changes = targets.filter((t) => lockFor(reg.locks, t)?.sha256 !== fileSha(root, t));
    if (!changes.length) { console.log("✓ already locked with these exact contents — nothing to do"); return; }
    const relocks = changes.filter((t) => lockFor(reg.locks, t)), by = approver(root, opts.reviewedBy);
    const question = `Approve and lock ${changes.length} file(s) as ${by}?${relocks.length ? ` (re-approves new contents of ${relocks.join(", ")})` : ""}\n  ${changes.join("\n  ")}\nAgents will be denied any change to them.`;
    if (!(await confirmHuman(question))) return fail("not locked: `hunch lock` needs a human to confirm in an interactive terminal");
    for (const t of changes) {
      const { lock, previous } = setLock(root, t, { kind: opts.kind as LockKind, approvedBy: by, note: opts.note });
      console.log(`✓ ${previous ? "re-approved" : "locked"} ${lock.path} (${lock.sha256.slice(0, 19)}…)`);
    }
    console.log(`Commit ${LOCKS_FILE} so the lock applies to everyone.`);
  });

program
  .command("unlock")
  .description("Release a locked file.")
  .argument("<file>", "repo-relative locked file")
  .option("--reviewed-by <name>", "who releases the lock (default: your name in Git)")
  .action(async (file: string, opts: { reviewedBy?: string }) => {
    const root = findRoot();
    const target = repoRelativeTarget(resolve(file), root);
    const reg = readLocks(root);
    if (reg.corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
    const lock = lockFor(reg.locks, target);
    if (!lock) return fail(`${target} is not locked`);
    if (!(await confirmHuman(`Unlock ${lock.path} (approved by ${lock.approved_by}) as ${approver(root, opts.reviewedBy)}? Agents will be able to change it.`))) {
      return fail("not unlocked: `hunch unlock` needs a human to confirm in an interactive terminal");
    }
    removeLock(root, lock.path);
    console.log(`✓ unlocked ${lock.path}. Commit ${LOCKS_FILE} before handing work back to an agent.`);
  });

program
  .command("locks")
  .description("List locked files and check that they are unchanged.")
  .option("--check", "exit non-zero if any locked file changed, went missing, or the registry is invalid")
  .option("--json", "machine-readable output")
  .action((opts: { check?: boolean; json?: boolean }) => {
    const root = findRoot();
    const reg = readLocks(root);
    const problems = verifyLocks(root);
    if (opts.json) {
      console.log(JSON.stringify({ locks: reg.locks.map((l) => ({ ...l, status: problems.find((p) => p.path === l.path)?.kind ?? "ok" })), registry: reg.corrupt ? "invalid" : "ok" }, null, 2));
    } else if (reg.corrupt) {
      console.log(`✗ ${LOCKS_FILE} is not a valid lock registry`);
    } else if (!reg.locks.length) {
      console.log("No locked files. Lock an approved HLD with: hunch lock <file>");
    } else {
      for (const l of reg.locks) {
        const status = problems.find((p) => p.path === l.path)?.kind;
        console.log(`${status ? "✗" : "✓"} ${l.path}  [${l.kind}] approved by ${l.approved_by} ${l.approved_at.slice(0, 10)}${status ? `  — ${status.toUpperCase()}` : ""}`);
      }
    }
    if (opts.check && problems.length) process.exitCode = 1;
  });

// ---- HLD import / grilling / export (core/hld.ts) ---------------------------
function hldTarget(file: string, root: string): string | null {
  return hldCanonicalSource(root, repoRelativeTarget(resolve(file), root));
}

/** Drafts follow the memory (store/designHome.ts): with it, on this machine only, or in this repository. */
function hldPlace(store: HunchStore, root: string, target: string): string {
  const { dir, own } = designHome(store, root, target);
  return own ? `kept on this machine only (you work privately, or did when it was imported). To share it: hunch work share ${target}`
    : dir ? `${join(dir, hldDraftPath(target).slice(".hunch/".length))} (kept with your memory, not in this repository)` : hldDraftPath(target);
}
function saveHldDraft(store: HunchStore, root: string, draft: HldDraft): void {
  const { dir, own } = designHome(store, root, draft.source);
  writeHldDraft(root, draft, dir);
  if (dir && !own) flushCapture(store, hunchPaths(root).hunch, true, "hunch: design answers");
}

function printHldWarnings(warnings: readonly string[], toStderr = false): void {
  for (const w of warnings) (toStderr ? console.error : console.log)(`  ⚠ ${w}`);
}

function printQuestion(q: HldQuestion): void {
  const state = q.answer ? (q.answer.skipped ? "skipped" : `answered (${q.answer.via})`) : "open";
  console.log(`  ${q.id} [${q.kind}] ${state}`);
  console.log(`    ${q.question}`);
  if (q.answer && !q.answer.skipped) console.log(`    → ${q.answer.text}`);
}

program
  .command("import-hld")
  .description("Read a design document or diagram as a draft.")
  .argument("<file>", "repo-relative HLD file")
  .option("--dry-run", "parse and list the questions without writing the draft")
  .option("--json", "print the draft as JSON")
  .action(async (file: string, opts: { dryRun?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const target = hldTarget(file, root);
      if (!target) return fail(`cannot import ${file}: give a repo-relative file outside .hunch/`);
      let previous: HldDraft | null = null;
      try { previous = readHldDraft(root, target, designHome(store, root, target).dir); } catch (e) { return fail((e as Error).message); }
      let reopen = false;
      const block = hldReimportBlock(root, target, previous);
      if (block && !opts.dryRun) {
        if (block.kind === "registry-corrupt") return fail(block.message);
        if (!(await confirmHuman(`${target} is ${block.kind === "approved" ? `approved by ${previous?.approved?.by ?? "unknown"}` : "locked"}. Reopen it for review? Its locks are released until it is approved again.`))) {
          return fail(`not reopened: ${block.message}`);
        }
        reopen = true;
      }
      // Question text is saved in the draft: only PUBLIC components when the draft is committed here.
      const overlay = designHome(store, root, target).dir;
      const { draft, carried, parsed } = importHld(root, target, overlay ? store.recs("components") : store.json.loadAll("components"), { reopen: reopen || !!opts.dryRun, overlay });
      if (!opts.dryRun) {
        if (reopen) { removeLock(root, target); removeLock(root, hldDraftPath(target)); }
        saveHldDraft(store, root, draft);
      }
      if (opts.json) { printHldWarnings(parsed.warnings, true); console.log(JSON.stringify(draft, null, 2)); return; }
      printHldWarnings(parsed.warnings);
      const open = hldOpenCount(draft);
      console.log(`✓ ${opts.dryRun ? "dry run: parsed" : "imported"} ${target} (${draft.format}): ${draft.nodes.length} component(s), ${draft.edges.length} connection(s), ${draft.questions.length} question(s)${carried ? `, ${carried} answer(s) carried over` : ""}`);
      if (opts.dryRun) { for (const q of draft.questions) printQuestion(q); return; }
      if (!draft.nodes.length && draft.format !== "markdown") console.log("  ⚠ no components found in the diagram");
      const next = nextHldQuestion(draft);
      if (next) {
        console.log(`\n${open} open question(s). Your coding assistant asks them one at a time (hunch_hld), or answer here:`);
        console.log(`  hunch hld-answer ${target} --question ${next.id} "<answer>"`);
        console.log(`  first: ${next.question}`);
      } else {
        console.log(`\nNo open questions. Review and approve: hunch hld-approve ${target}`);
      }
      console.log(`Draft: ${hldPlace(store, root, target)}`);
    } catch (e) {
      return fail((e as Error).message);
    } finally {
      store.close();
    }
  });

program
  .command("hld")
  .description("Show imported designs and their open questions.")
  .argument("[file]", "repo-relative HLD file (omit to list every draft)")
  .option("--json", "machine-readable output")
  .action((file: string | undefined, opts: { json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (!file) {
        const drafts = allDesigns(store, root);
        if (opts.json) { console.log(JSON.stringify(drafts.map(({ draft: d, home }) => ({ source: d.source, status: hldApprovalState(root, d, home), questions: d.questions.length, open: hldOpenCount(d) })), null, 2)); return; }
        if (!drafts.length) { console.log("No HLD drafts. Import one with: hunch import-hld <file>"); return; }
        for (const { draft: d, home } of drafts) {
          const state = hldApprovalState(root, d, home);
          const label = state === "unverified" ? "approval unverified" : state;
          console.log(`${state === "approved" ? "✓" : state === "unverified" ? "⚠" : "…"} ${d.source}  [${label}] ${hldOpenCount(d)}/${d.questions.length} open${state === "approved" && d.approved ? `  approved by ${d.approved.by} ${d.approved.at.slice(0, 10)}` : ""}`);
        }
        return;
      }
      const target = hldTarget(file, root);
      const draft = target ? readHldDraft(root, target, designHome(store, root, target).dir) : null;
      if (!draft) return fail(`no HLD draft for ${file}; import it with: hunch import-hld ${file}`);
      if (opts.json) { console.log(JSON.stringify(draft, null, 2)); return; }
      const state = hldApprovalState(root, draft, designHome(store, root, draft.source).dir);
      console.log(`${draft.source} — "${draft.title}" [${state === "unverified" ? "approval unverified" : state}] ${draft.nodes.length} component(s), ${draft.edges.length} connection(s), ${hldOpenCount(draft)}/${draft.questions.length} question(s) open`);
      for (const q of draft.questions) printQuestion(q);
    } catch (e) {
      return fail((e as Error).message);
    } finally {
      store.close();
    }
  });

program
  .command("hld-answer")
  .description("Answer or skip one question about a design.")
  .argument("<file>", "repo-relative HLD file")
  .argument("[answer...]", "the answer text")
  .requiredOption("--question <id>", "question id (q_…), from `hunch hld <file>`")
  .option("--skip", "skip this question (the human chose not to answer)")
  .action((file: string, answer: string[], opts: { question: string; skip?: boolean }) => {
    const questionId = opts.question;
    const { store, root } = storeFor();
    try {
      const target = hldTarget(file, root);
      const draft = target ? readHldDraft(root, target, designHome(store, root, target).dir) : null;
      if (!draft) return fail(`no HLD draft for ${file}; import it with: hunch import-hld ${file}`);
      if (!opts.skip && !answer.join(" ").trim()) return fail("give the answer text, or --skip");
      // A locked draft/source (or corrupt registry) is never rewritten by an answer; a human unlocks or reopens it first.
      const block = hldReimportBlock(root, draft.source, draft);
      if (block) return fail(`${block.message} Answers cannot be recorded.`);
      // Only an interactive terminal is the human typing; any other caller (an agent's shell) is recorded as the assistant.
      const via = process.stdin.isTTY && process.stdout.isTTY ? "cli" : "agent";
      const next = answerHldQuestion(draft, questionId, { text: answer.join(" "), skip: !!opts.skip, via });
      saveHldDraft(store, root, next);
      const q = nextHldQuestion(next);
      console.log(`✓ ${opts.skip ? "skipped" : "answered"} ${questionId}; ${hldOpenCount(next)} open`);
      if (q) console.log(`  next: ${q.id} — ${q.question}`);
      else console.log(`  All answered. Review and approve: hunch hld-approve ${next.source}`);
    } catch (e) {
      return fail((e as Error).message);
    } finally {
      store.close();
    }
  });

program
  .command("hld-approve")
  .description("Approve a design once every question is answered.")
  .argument("<file>", "repo-relative HLD file")
  .option("--reviewed-by <name>", "who approves the design (default: your name in Git)")
  .action(async (file: string, opts: { reviewedBy?: string }) => {
    const { store, root } = storeFor();
    try {
      const target = hldTarget(file, root);
      const draft = target ? readHldDraft(root, target, designHome(store, root, target).dir) : null;
      if (!draft) return fail(`no HLD draft for ${file}; import it with: hunch import-hld ${file}`);
      if (draft.source !== target) return fail(`${hldDraftPath(target!)} belongs to ${draft.source}, not ${target}`);
      if (designHome(store, root, draft.source).own) return fail(`${draft.source} is private to you, and approving it locks the file for everyone. Share it first: hunch work share ${draft.source}`);
      if (readLocks(root).corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
      const reviewedSha = hldSourceSha(root, draft.source), by = approver(root, opts.reviewedBy);
      const approved = approveHldDraft(draft, reviewedSha, by);
      console.log(`${draft.source} — "${draft.title}": ${draft.nodes.length} component(s), ${draft.edges.length} connection(s)`);
      for (const q of draft.questions) printQuestion(q);
      const agentAnswers = draft.questions.filter((q) => q.answer?.via === "agent").length;
      const question = `\nApprove this design and its ${draft.questions.length} answer(s) as ${by}?${agentAnswers ? ` (${agentAnswers} answer(s) were recorded by your coding assistant; check they are what you said)` : ""}\nBoth ${draft.source} and ${hldDraftPath(draft.source)} will be locked.`;
      if (!(await confirmHuman(question))) return fail("not approved: `hunch hld-approve` needs a human to confirm in an interactive terminal");
      // re-check after the prompt: the registry must still be writable and the source the bytes the human reviewed
      if (readLocks(root).corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
      if (hldSourceSha(root, draft.source) !== reviewedSha) return fail(`${draft.source} changed while it was being reviewed; run hld-approve again`);
      const overlay = store.memoryOverlayDir;
      saveHldDraft(store, root, approved);
      setLock(root, draft.source, { kind: draft.format === "markdown" ? "hld" : "diagram", approvedBy: by, note: overlay ? externalHldAnswersNote(approved) : "approved HLD", expectSha: reviewedSha });
      if (overlay) removeLock(root, hldDraftPath(draft.source));
      else setLock(root, hldDraftPath(draft.source), { kind: "hld", approvedBy: by, note: `answers for ${draft.source}` });
      console.log(`✓ approved and locked ${draft.source}`);
      console.log(`Commit ${overlay ? "" : `${hldDraftPath(draft.source)} and `}${LOCKS_FILE}, then run \`hunch export-hld\` to refresh the standard HLD.`);
    } catch (e) {
      return fail((e as Error).message);
    } finally {
      store.close();
    }
  });

program
  .command("export-hld")
  .description("Write one design document from the memory.")
  .argument("[file]", "repo-relative output file", DEFAULT_HLD_EXPORT)
  .option("--check", "write nothing; exit non-zero if the file is missing, stale, or hand-edited")
  .option("--dry-run", "print the document instead of writing it")
  .option("--force", "overwrite a generated file that was edited by hand")
  .action((file: string, opts: { check?: boolean; dryRun?: boolean; force?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const target = safeRepoScope(toPosixTarget(file));
      // case-insensitive and by resolved path: `.HUNCH/x` is the store on Windows/macOS
      const intoStore = (t: string) => {
        const rel = relative(realpathNorm(join(root, ".hunch")), realpathNorm(join(root, t)));
        return isHunchPath(t) || !rel || !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
      };
      if (!target || intoStore(target)) return fail(`cannot export to ${file}: give a repo-relative path outside .hunch/`);
      const fresh = renderPublicHld(store, root);
      if (opts.dryRun) { process.stdout.write(fresh); return; }
      const abs = join(root, target);
      const existing = existsSync(abs) ? readFileSync(abs, "utf8") : null;
      const state = hldExportState(existing, fresh);
      if (opts.check) {
        const msg: Record<typeof state, string> = {
          fresh: `✓ ${target} matches the graph`,
          absent: `✗ ${target} does not exist — run \`hunch export-hld ${target}\``,
          stale: `✗ ${target} is behind the graph — run \`hunch export-hld ${target}\``,
          edited: `✗ ${target} was edited by hand — move the change into the graph, then \`hunch export-hld ${target} --force\``,
          foreign: `✗ ${target} is not a Hunch-generated HLD`,
        };
        console.log(msg[state]);
        if (state !== "fresh") process.exitCode = 1;
        return;
      }
      if (state === "foreign") return fail(`${target} is a hand-written file (no hunch:generated marker); export to another path`);
      if (state === "edited" && !opts.force) return fail(`${target} was edited by hand since it was generated; move the change into the graph, or overwrite it with --force`);
      // blocked by ANY lock naming this file: raw spelling, canonical spelling (`docs//x/./HLD.md`,
      // a case variant), or a lock whose own path canonicalizes here (a case-only rename)
      const canon = hldCanonicalSource(root, target) ?? target;
      const held = readLocks(root).locks.find((l) => l.path === target || l.path === canon || (hldCanonicalSource(root, l.path) ?? l.path) === canon);
      if (held) return fail(`${held.path} is locked; a human unlocks it first (hunch unlock ${held.path})`);
      if (state === "fresh") { console.log(`✓ ${target} already matches the graph`); return; }
      mkdirSync(dirname(abs), { recursive: true });
      writeFileAtomic(abs, fresh);
      console.log(`✓ ${state === "absent" ? "wrote" : "updated"} ${target}`);
    } finally {
      store.close();
    }
  });

// ---- import-adr (MADR/Nygard corpus import — the MADR bridge, import half) --
program
  .command("import-adr")
  .description("Read existing decision documents into the memory.")
  .argument("[dir]", "ADR directory (default: probe docs/adr, docs/decisions, doc/adr, adr, docs/architecture/decisions)")
  .option("--dry-run", "parse and report what would be imported without writing")
  .option("--private", "write imported decisions into the private overlay instead of the committed store")
  .action((dirArg: string | undefined, opts: { dryRun?: boolean; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const dir = dirArg
        ? repoRelativeTarget(dirArg, root)
        : ADR_DIR_CANDIDATES.find((c) => existsSync(join(root, c)) && readdirSync(join(root, c)).some((f) => ADR_FILE_RE.test(f)));
      if (!dir || !existsSync(join(root, dir))) {
        return fail(dirArg ? `ADR directory not found: ${dirArg}` : `no ADR corpus found (probed: ${ADR_DIR_CANDIDATES.join(", ")})`);
      }
      if (!statSync(join(root, dir)).isDirectory()) return fail(`${dir} is a file, and import-adr reads a folder: hunch import-adr ${posix.dirname(dir)}`);
      const all = readdirSync(join(root, dir)).sort(), files = all.filter((f) => ADR_FILE_RE.test(f)), others = all.filter(looksLikeAdr);
      if (others.length) console.log(`  ⚠ not read, because the name isn't like 0001-use-postgres.md: ${others.slice(0, 5).join(", ")}${others.length > 5 ? ` and ${others.length - 5} more` : ""}`);
      if (!files.length) return fail(`no NNNN-slug.md ADR files in ${dir}`);
      const sources = files.map((f) => {
        const relPath = `${dir}/${f}`;
        const sourceRevision = firstCommitForFile(relPath, root) || null;
        return {
          relPath,
          text: readFileSync(join(root, dir, f), "utf8"),
          sourceDate: sourceRevision ? (asOfDate(sourceRevision, root) ?? null) : null,
          sourceRevision,
        };
      });
      const mapped = mapAdrCorpus(sources);
      for (const w of mapped.warnings) console.log(`  ⚠ ${w}`);
      // Working privately, an ADR everyone already has stays as it is; the rest are still imported.
      const known = store.keepsPersonal("decisions", !!opts.private) ? mapped.decisions.filter((d) => store.recsInHome("decisions", "public").concat(store.recsInHome("decisions", "private")).some((r) => r.id === d.id)) : [];
      if (!mapped.decisions.length) return fail(`nothing to import from ${dir}`);
      const decisions = mapped.decisions.filter((d) => !known.includes(d));
      if (known.length) console.log(`  · ${known.length} ADR(s) already in the memory everyone reads were left as they are, because you are working privately. To update them, a person runs \`hunch work shared\`, then import again.`);
      if (!decisions.length) return;

      // Fail-safe topic anchoring: an import must never create a SECOND live
      // decision on a topic the graph already anchors — drop the anchor, keep
      // the record (visible, just not drift-anchored), and say so.
      const existing = store.recs("decisions").filter((d) => !decisions.some((n) => n.id === d.id));
      for (const d of decisions) {
        if (d.status !== "accepted" || !d.topic) continue;
        if (liveForTopic(existing, d.topic).length) {
          console.log(`  ⚠ topic ${d.topic} already has a live decision in the graph — importing ${d.id} un-anchored`);
          d.topic = null;
        }
      }

      if (opts.dryRun) {
        for (const d of decisions) {
          const window = d.valid_to ? `${d.valid_from ?? "?"} → ${d.valid_to}` : "in force";
          console.log(`  ${d.id} [${d.status}] ${d.title} (${window})`);
        }
        console.log(`✓ dry run: ${decisions.length} ADR(s) parsed from ${dir}, nothing written`);
        return;
      }

      if (opts.private && store.refusesPrivate) return fail(PRIVATE_IN_TEAM);
      store.json.ensureDirs();
      let created = 0, updated = 0, unchanged = 0;
      for (let index = 0; index < decisions.length; index++) {
        const candidate = decisions[index]!;
        const previous = opts.private ? store.getRec("decisions", candidate.id) : store.json.get("decisions", candidate.id);
        const d = carryImportedAdrReview(previous, candidate);
        decisions[index] = d;
        if (!previous) created++;
        else if (isDeepStrictEqual(previous, d)) unchanged++;
        else updated++;
        store.putCapture("decisions", d, opts.private);
      }
      store.reindex();
      const home = store.captureHome(!!opts.private, "decisions");
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      const flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: import ${decisions.length} ADR(s) from ${dir}`, undefined, undefined, "decisions");
      const live = decisions.filter((d) => d.status === "accepted").length, proposed = decisions.filter((d) => d.status === "proposed").length;
      if (unchanged === decisions.length) console.log(`✓ nothing changed: the memory already has ${unchanged === 1 ? "the ADR" : `all ${unchanged} ADRs`} from ${dir}`);
      else console.log(`✓ imported ${decisions.length} ADR(s) from ${dir} (${[created && `${created} new`, updated && `${updated} updated`, unchanged && `${unchanged} unchanged`].filter(Boolean).join(", ")}; ${live} live, ${proposed ? `${proposed} proposed, ` : ""}${decisions.length - live - proposed} historical)${opts.private ? " [private overlay]" : ""}`);
      const pending = pendingImportedAdrReviews(decisions);
      if (pending.length) {
        console.log(`  ${pending.length} of them work as unsigned advice. To sign any: hunch signoff --all, or hunch review`);
      }
      if (flush === "pushed") console.log(`  ↳ ${store.unified ? "sent to the team: shared" : "private"} memory committed + pushed`);
      if (flush === "held" && unchanged < decisions.length) console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
    } finally {
      store.close();
    }
  });

// ---- export-adr (MADR projection — the MADR bridge, export half) -----------
program
  .command("export-adr")
  .description("Write the decisions out as documents.")
  .argument("[dir]", "output directory (repo-relative)", "docs/adr")
  .option("--dry-run", "render and report without writing")
  .action((dirArg: string, opts: { dryRun?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const dir = safeRepoScope(posix.normalize(repoRelativeTarget(dirArg, root)).replace(/\/$/, ""));
      if (!dir || dir === "." || isHunchPath(dir)) return fail(`cannot export to ${dirArg}: give a directory inside this repository, outside .hunch/`);
      // PUBLIC store only — an exported artifact is committable, so overlay
      // records must never reach it (one-way privacy boundary).
      const decisions = store.json.loadAll("decisions");
      if (!decisions.length) return fail("no public decisions to export");
      const { files, backstageAnnotation } = exportMadrCorpus(decisions, dir);

      const outDir = join(root, dir);
      // The projection owns its directory outright: mixing generated output into
      // a hand-written ADR corpus would duplicate numbering and corrupt every
      // MADR reader of that dir. Any non-generated ADR-shaped file → refuse whole.
      const existingGenerated = new Set<string>();
      if (existsSync(outDir)) {
        for (const f of readdirSync(outDir)) {
          if (!f.endsWith(".md")) continue;
          const text = readFileSync(join(outDir, f), "utf8");
          if (isRegenerableMadr(text)) existingGenerated.add(f);
          else if (ADR_FILE_RE.test(f)) {
            return fail(`${dir} holds a hand-written ADR corpus (${f} has no hunch:generated marker) — export to a different directory (e.g. \`hunch export-adr docs/adr-generated\`), or import it first with \`hunch import-adr ${dir}\``);
          }
        }
      }
      const stale = [...existingGenerated].filter((f) => !files.some((n) => n.name === f));

      if (opts.dryRun) {
        console.log(`✓ dry run: would write ${files.length} ADR(s) to ${dir}${stale.length ? `, remove ${stale.length} stale generated file(s)` : ""}`);
        return;
      }

      mkdirSync(outDir, { recursive: true });
      for (const f of files) writeFileSync(join(outDir, f.name), f.text);
      // A regeneration renumbers; previously generated files not in the new set
      // are OURS (marker-verified) and stale — remove so the corpus stays coherent.
      for (const f of stale) rmSync(join(outDir, f));
      // Adopt the corpus: the manifest is what makes `hunch drift` able to notice
      // this projection going stale, being hand-edited, or outliving its decision.
      // Written after the files land, so a failed write never claims freshness.
      writeMadrManifest(root, buildMadrManifest(dir, files, new Date().toISOString()));
      console.log(`✓ exported ${files.length} ADR(s) to ${dir}${stale.length ? `; removed ${stale.length} stale generated file(s)` : ""}`);
      console.log(`  ↳ Backstage: add to catalog-info.yaml metadata.annotations →  ${backstageAnnotation}`);
    } finally {
      store.close();
    }
  });

// ---- record-constraint (human-authored invariant) -------------------------
program
  .command("record-constraint")
  .description("Write a rule, with a check if it can have one.")
  .argument("<statement>", 'the invariant, e.g. "vectors are derived, never the source of truth"')
  .option("--scope <globs>", "comma-separated path/glob(s) it applies to (e.g. src/store/**)", "")
  .option("--severity <s>", "advisory | warning | blocking", "warning")
  .option("--type <t>", "security | performance | correctness | architecture | compliance", "correctness")
  .option("--rationale <text>", "why it must hold", "")
  .option("--source-decision <id>", "decision id this derives from")
  .option("--enforcement <e>", "advisory_v1 | ci | manual", "advisory_v1")
  .option("--forbid-dep <names>", "comma-sep imports that BREAK the rule (parsed-import precise; e.g. lodash) — blocks the real violation, immune to staleness")
  .option("--forbid-symbol <names>", "comma-sep identifier names that break the rule")
  .option("--match <regex>", "textual line regex (lint-grade last resort; prefer --forbid-dep/--forbid-symbol)")
  .option("--private", "write the invariant into the private overlay (local enforcement only; never included in public CI output)")
  .action(async (statement: string, opts: { scope: string; severity: string; type: string; rationale: string; sourceDecision?: string; enforcement: string; match?: string; forbidDep?: string; forbidSymbol?: string; private?: boolean }) => {
    const SEV = ["advisory", "warning", "blocking"];
    if (!SEV.includes(opts.severity)) return fail(`--severity must be one of: ${SEV.join(", ")}`);
    if (!statement.trim()) return fail("say what the rule is: the statement is empty");
    const scope = splitGlobs(opts.scope).map((g) => inEveryFolder(toPosixTarget(g)));
    const badScope = scopeProblem(scope);
    if (badScope) return fail(`--scope ${badScope}`);
    const badPattern = opts.match === undefined ? null : patternProblem(opts.match);
    if (badPattern) return fail(`--match ${badPattern}`);
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
    if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
    const home = store.captureHome(!!opts.private, "constraints");
    if (opts.sourceDecision) {
      const source = home === "private"
        // Private reads intentionally see public + private memory, so a private
        // elaboration may safely cite an already-public decision. The privacy
        // boundary is one-way: a public artifact may never cite private-only.
        ? store.getRec("decisions", opts.sourceDecision)
        : store.json.get("decisions", opts.sourceDecision);
      if (!source) {
        const existsInOtherHome = home === "public" && !!store.getPrivateRec("decisions", opts.sourceDecision);
        const location = existsInOtherHome
          ? "exists only in the private overlay"
          : home === "private"
            ? "does not exist in visible public or private memory"
            : "does not exist in the public home";
        store.close();
        return fail(`refusing to record ${home} constraint: source decision ${opts.sourceDecision} ${location}`);
      }
    }
    store.json.ensureDirs();
    const csv = (s?: string) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : []);
    const deps = csv(opts.forbidDep), symbols = csv(opts.forbidSymbol);
    // Explicit matcher if given; else best-effort derive a dep from the statement so the
    // common "never import X" rule is precise + staleness-immune by default, not scope-only.
    let forbids = deps.length || symbols.length ? { deps, symbols, patterns: [] as string[] } : null;
    let derived = false;
    if (!forbids && !opts.match) {
      const deps = knownRepoDeps(root);
      forbids = deriveForbids(statement, deps.length ? deps : undefined);
      derived = !!forbids;
    }
    // Overwriting an existing rule is person-only; a brand-new rule from a non-person lands as an unapproved draft.
    const newId = constraintId(statement);
    const prior = (opts.private ? store.getRec("constraints", newId) : store.json.get("constraints", newId)) ?? store.getPrivateRec("constraints", newId);
    let byPerson = false;
    if (prior) {
      if (!await gatePerson("re-record an existing rule", newId)) { store.close(); return; }
      byPerson = true;
    } else {
      byPerson = (await requirePerson("record a rule", newId)).ok;
    }
    const c = store.putCapture("constraints", {
      id: newId,
      type: opts.type,
      statement,
      scope,
      severity: opts.severity,
      enforcement: opts.enforcement,
      match: opts.match ?? null,
      forbids,
      rationale: opts.rationale,
      source_decision: opts.sourceDecision ?? null,
      violations: [],
      status: byPerson ? "active" : "draft",
      valid_from: new Date().toISOString(),
      valid_to: null,
      provenance: byPerson
        ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: new Date().toISOString() }
        : { source: "agent_recorded", confidence: 0.8, evidence: [] },
      ...keepLifecycle(prior),
    } as Constraint, opts.private);
    store.reindex();
    // Public grounding is a publishable artifact. Private rules stay local and
    // are surfaced by local checks/MCP, never copied into committed agent docs.
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    const flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: capture ${c.id}`, undefined, undefined, "constraints");
    if (!byPerson) console.log(`  ↳ recorded as a DRAFT (agent_recorded): a person must approve it with "hunch review --confirm ${c.id}" before it is enforced.`);
    if (byPerson && prior?.status === "draft") console.log(`  ↳ kept as draft: approve with \`hunch review --confirm ${c.id}\``);
    else if (byPerson && prior?.status === "retired") console.log("  ↳ kept retired");
    console.log(`✓ recorded ${c.severity} constraint ${c.id}: "${c.statement}" (scope: ${scope.join(", ") || "repo"})${opts.private ? " [private overlay]" : ""}`);
    for (const note of [c.forbids?.deps.length ? dependencyNote(scope) : null, missingScopeNote(root, scope)]) if (note) console.log(`  ⚠ ${note}`);
    if (derived && c.forbids?.deps.length) console.log(`  ↳ matcher: forbids import of ${c.forbids.deps.join(", ")} (precise, immune to staleness)`);
    if (c.severity === "blocking" && !effectiveForbids(c)) {
      // Without a content check nothing can tell a breaking edit from a harmless one, so the
      // rule is shown and never blocks. Point the user at the fix.
      console.log(`  ⚠ scope-only — agents and reviewers see this rule, but it can't stop a change by itself.`);
      console.log(`    To block the actual violation, add  --forbid-dep <pkg>  (or --forbid-symbol / --match).`);
    }
    if (flush === "pushed") console.log(`  ↳ ${store.unified ? "sent to the team: shared" : "private"} memory committed + pushed`);
    if (flush === "held") console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
    store.close();
  });

// ---- test (failure-learning loop) -----------------------------------------
const UNREAD_RUN = "The run failed, but its output names no failing test Hunch can read, so no bug was recorded.";
program
  .command("test")
  .description("Run the tests and save failures as bugs. Tests that pass again mark their bugs fixed.")
  .argument("[cmd...]", "test command to run (default: `npm test`); put -- before it when it has options of its own")
  .option("--dry-run", "show what would be captured without writing")
  .option("--private", "keep captured test failures in the private overlay and use deterministic local synthesis")
  .action(async (cmd: string[], opts: { dryRun?: boolean; private?: boolean }) => {
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
    if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
    store.json.ensureDirs();
    // Run as a shell string (not argv) so the npm/test-runner shim resolves on
    // Windows and avoids Node's DEP0190 args+shell warning — same lesson as the
    // claude CLI fix. The command is operator-supplied, so a shell is expected.
    const cmdStr = cmd.length ? cmd.join(" ") : "npm test";
    console.log(`▶ running: ${cmdStr}\n`);
    const run = spawnSync(cmdStr, {
      cwd: root,
      shell: true,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
    const report = parseTestReport(output);

    // The shell could not start the command, or the script it runs: no test ran, so there is no bug to record.
    // cmd.exe answers 1 and names the word it did not know, in the language of the system.
    const unknownToCmd = process.platform === "win32" && run.status === 1 && !run.stdout?.trim() && !!run.stderr?.trimStart().startsWith(`'${cmdStr.split(" ")[0]}' `);
    if (!report.recognized && (run.error || unknownToCmd || run.status === 126 || run.status === 127 || run.status === 9009)) {
      store.close();
      const why = run.error?.message ?? (run.stderr ?? "").trim().split("\n").at(-1);
      return fail(`could not run "${cmdStr}"${why ? `: ${why}` : ""}. Nothing was recorded.`);
    }

    if (opts.dryRun) {
      const unread = !report.failures.length && run.status !== 0;
      console.log(`DRY RUN — exit ${run.status}, ${report.passed.length} passed, ${report.failures.length} failure(s)${unread ? `. ${UNREAD_RUN}` : ":"}`);
      for (const f of report.failures) console.log(`  ✗ ${f.test}`);
      store.close();
      return;
    }

    const cap = await captureTestRun(store, root, { report, status: run.status, cmd: cmdStr, output, private: opts.private, byPerson: personTokenVerified() });
    for (const { bug, constraint, constraintKept } of cap.results) {
      if (constraint && constraintKept) console.log(`  ⚠ ${bug.id} "${bug.title}" → kept existing guard ${constraint.id} unchanged (${constraint.status})`);
      else if (constraint) console.log(`  ⚠ ${bug.id} "${bug.title}" → promoted constraint ${constraint.id} [${constraint.severity}]${constraint.status === "draft" ? ` as a DRAFT: approve with \`hunch review --confirm ${constraint.id}\` to activate` : ""}`);
      else console.log(`  ✗ ${bug.id} "${bug.title}" [${bug.severity}]${bug.lineage.recurrence_of ? ` ↳ recurrence of ${bug.lineage.recurrence_of}` : ""}`);
    }
    if (cap.unread) console.log(`  ${UNREAD_RUN}`);
    for (const b of cap.fixed) console.log(`  ✓ ${b.id} "${b.title}" → fixed (test passing)`);

    store.reindex();
    if (cap.touchedHomes.length) pumpMemoryHomes(store, root, cap.touchedHomes, `hunch: capture test results`);
    store.close();
    console.log(`
${testCaptureSummary(cap.results, cap.fixed.length, run.status)}`);
    if (run.status !== 0) process.exitCode = 1; // preserve CI semantics
  });

// ---- stale (drift detection) ----------------------------------------------
program
  .command("stale")
  .description("List records whose files changed since they were last checked.")
  .option("--resync", "re-synthesize stale decisions from their commit via the LLM (drift repair)")
  .action(async (opts: { resync?: boolean }) => {
    const { store, root } = storeFor();
    const stale = await staleBatched(store, root);
    if (!stale.length) {
      console.log("✓ No drift detected — every verified decision/constraint is current.");
      store.close();
      return;
    }
    if (!opts.resync) {
      console.log(`⚠ ${stale.length} record(s) may be stale (a file in scope changed after last verification):\n`);
      for (const s of stale) {
        console.log(`  ${s.kind} ${s.id}\n      verified ${s.last_verified.slice(0, 10)} · changed ${s.changed_at.slice(0, 10)} · ${s.files.join(", ")}`);
      }
      console.log(`\nRepair: hunch stale --resync  (re-synthesize from commits)  ·  or  hunch review --accept <id>`);
      store.close();
      return;
    }
    // --resync: regenerate each stale DECISION from its commit. Constraints have no
    // commit to replay, so they're reported as needing manual review instead.
    let resynced = 0, skipped = 0;
    const touchedHomes = new Set<MemoryHome>();
    for (const s of stale) {
      if (!s.kind.startsWith("decision")) { skipped++; console.log(`  · ${s.kind} ${s.id} — manual (no commit to replay)`); continue; }
      const d = store.getRec("decisions", s.id);
      if (!d?.commit) { skipped++; console.log(`  · ${s.id} — skipped (no source commit)`); continue; }
      const home = decisionMemoryHome(store, d.id);
      const r = await syncCommit(store, root, d.commit, { force: true, home });
      if (r.status === "written") { touchedHomes.add(home); resynced++; console.log(`  ↻ ${s.id} ← ${d.commit.slice(0, 8)} (${r.provider})`); }
      else { skipped++; console.log(`  · ${s.id} — skipped: ${r.reason}`); }
    }
    store.reindex();
    if (touchedHomes.size) pumpMemoryHomes(store, root, touchedHomes, `hunch: resync ${resynced} stale decision(s)`);
    store.close();
    console.log(`\n✓ re-synthesized ${resynced} stale decision(s), ${skipped} left for manual review.`);
  });

// ---- check (constraint enforcement) ---------------------------------------
program
  .command("check")
  .description("Check a change against the rules, and against approaches that were turned down.")
  .option("--staged", "check git staged files (default)")
  .option("--working", "check all working-tree edits vs HEAD (staged, unstaged, and untracked files)")
  .option("--commit <sha>", "check a specific commit's files (judged alone, against its parent; use --base to gate a whole branch)")
  .option("--base <ref>", "check a PR/branch: files changed vs <ref> (e.g. origin/main) — for CI")
  .option("--strict", "exit non-zero ONLY on a direct, high-confidence, non-stale blocking invariant (near/stale/low-confidence stay advisory)")
  .option("--format <fmt>", "output: text (default) | markdown (a PR comment) | sarif (SARIF 2.1.0 for code scanning)", "text")
  .option("--blast", "also print the dependency blast radius of the changed files")
  .option("--public-only", "exclude the private overlay (HUNCH_PRIVATE_DIR) from the report — use for any output that may be posted publicly (the CI PR comment passes this)")
  .option("--comment <file>", "also write a short pull request comment to <file>: only what somebody has to act on, empty when nothing is wrong (needs --public-only)")
  .action((opts: { staged?: boolean; working?: boolean; commit?: string; base?: string; strict?: boolean; format?: string; blast?: boolean; publicOnly?: boolean; comment?: string }) => {
    if (opts.comment !== undefined && !opts.publicOnly) return fail("--comment writes text for a pull request; add --public-only so no private memory gets into it");
    const sources = [opts.commit && "--commit", opts.base && "--base", opts.staged && "--staged", opts.working && "--working"].filter(Boolean);
    if (sources.length > 1) return fail(`pick one of --staged / --working / --commit / --base (got ${sources.join(", ")})`);
    if (!["text", "markdown", "sarif"].includes(opts.format!)) return fail(`unknown --format "${opts.format}": use text, markdown or sarif`);
    const markdown = opts.format === "markdown";
    // SARIF collects every gate family into ONE JSON document at the end, so all
    // interleaved section prints are suppressed for this format.
    const sarif = opts.format === "sarif";
    // One PR comment has room for so much, so the markdown sections are cut together at the end.
    const sections: string[] = [];
    const say = (line: string): void => { if (markdown) sections.push(line); else console.log(line); };

    const { store, root, teamPullStatus, teamPullDetail } = storeFor({ requireFreshTeamMemory: !!opts.strict && !opts.publicOnly });
    const teamFreshnessFailure = teamPullStatus !== null && !teamPullIsFresh(teamPullStatus)
      ? `strict check could not refresh the advertised team memory (${teamPullStatus}); refusing a stale pass` +
        (teamPullDetail ? ` (${describePullFailure(teamPullDetail)})` : "") +
        (teamPullStatus === "unconfigured" ? " — the shared memory remote has no published branch while this clone has memory; publish it with `hunch shared --sync`" : "")
      : null;
    // An empty team remote is in sync with a never-committed clone, but it is also what
    // lost team memory looks like: never let that strict pass be silent (#427).
    if (teamPullStatus === "empty") console.error("· the advertised team memory has no published branch yet; this strict check ran with no team rules (publish with `hunch shared --sync` after the first capture)");
    // Fail loudly on an unresolvable --base (e.g. CI forgot to fetch the base
    // branch) — otherwise the diff is empty and the guard passes vacuously.
    if (opts.base && !revExists(opts.base, root)) {
      store.close();
      return fail(`--base ref "${opts.base}" does not resolve. In CI, fetch the base branch first (git fetch origin <branch>).`);
    }
    if (opts.commit && !revExists(opts.commit, root)) {
      store.close();
      return fail(`--commit ref "${opts.commit}" does not resolve.`);
    }
    const exactCommit = opts.commit ? revParse(`${opts.commit}^{commit}`, root) : undefined;
    // A checkout with a local graph (CI, a fresh clone) has none yet: without it the blast-radius
    // section would be silently empty.
    store.indexWaitMs = CHECK_INDEX_WAIT_MS;
    try { refreshLocalIndex(store, root); } catch (error) { console.error(`⚠ code graph not built, so blast radius is missing from this check: ${(error as Error).message}`); }
    store.reindexIfMoved(); // blast radius walks the edge graph — make the index current
    // The COMPLETE diff (no synthesis byte budget); an incomplete one is flagged so
    // content-matched blocking invariants fail closed instead of passing unseen.
    const read = gateOrFail({ commit: exactCommit, base: opts.base, working: opts.working }, root, store);
    if (!read) return;
    const { files, gate } = read;

    // Select the full semantic source independently from the changed-file diff:
    // staged = stage-0 index blobs; commit = that exact tree; base = current HEAD
    // tree; working = safe filesystem bytes including non-ignored untracked code.
    // This scan is pure and content-addressed — it never rewrites durable graph JSON.
    const conformanceDecisions = opts.publicOnly ? store.json.loadAll("decisions") : store.recs("decisions");
    // What a person signed on the base still counts in the change that takes it away.
    const dropped = judgeDecisionFiles(gate.decisions ?? [], (id) => conformanceDecisions.find((d) => d.id === id)).enforce.filter((d) => d.how && d.decision.conformance?.length);
    const hasConformance = [...conformanceDecisions, ...dropped.map((d) => d.decision)].some((d) => (d.conformance?.length ?? 0) > 0);
    const constitution = new ConstitutionService(store, root);
    const activePolicies = constitution.list({ publicOnly: !!opts.publicOnly })
      .filter((p) => p.state === "active_advisory" || p.state === "active_blocking");
    const droppedPolicies = basePolicies(store, root, gate);
    const hasActivePolicies = activePolicies.length > 0;
    const hasActiveStaticPolicies = [...activePolicies, ...(droppedPolicies?.policies ?? [])].some((p) => p.assertion.kind !== "executable-behavior");
    const semanticSource = exactCommit ? { kind: "commit" as const, ref: exactCommit }
      : opts.base ? { kind: "base" as const }
        : opts.working ? { kind: "working" as const }
          : { kind: "staged" as const };
    const graphScan = hasConformance || hasActiveStaticPolicies
      ? scanRepo(store, root, { churn: false, source: semanticSource })
      : null;
    const staticSnapshot = graphScan
      ? sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components)
      : undefined;
    const semanticIssues = graphScan?.issues ?? [];
    if (semanticIssues.length && !sarif) {
      if (markdown) {
        say(`\n### ‼ Incomplete semantic source scan — ${semanticIssues.length} file(s) rejected\n`);
        for (const issue of semanticIssues) say(`- **${issue.path}** — ${issue.detail} (${issue.code})`);
      } else {
        say(`\n‼ Incomplete semantic source scan — ${semanticIssues.length} file(s) rejected:`);
        for (const issue of semanticIssues) say(`   ${issue.path}: ${issue.detail} [${issue.code}]`);
        say("   Strict mode fails closed because an omitted source file could hide a semantic violation.");
      }
    }
    // DIRECT (scope match) + NEAR (blast radius) + REGRESSION (re-added retired
    // code) + REDUNDANT (adds a symbol already defined elsewhere — advisory) + the
    // hardened strict gate + causal `why` citations — all assembled by the shared
    // store.buildCheckReport (also used by the hunch_merge_verdict tool).
    //
    // A ZERO-FILE diff must NOT short-circuit the run: the per-file report has nothing
    // to say, but the GRAPH-WIDE gates below (Architectural Conformance and Constitution
    // policy) ask "does the code, right now, still satisfy recorded intent?" — a question
    // independent of what this diff touched. Returning early here made a delete-only PR a
    // vacuous green (deletions are excluded by the enumerators' --diff-filter=ACMR, so
    // such a PR enumerates zero files) — including a deletion of the very symbol a
    // blocking conformance predicate or an active policy guards.
    const freshAt = checkFreshnessRevision({ base: opts.base, commit: exactCommit }, root);
    const report = store.buildCheckReport(files, gate.diff, {
      strict: !!opts.strict,
      lastChange: (f) => lastChangeDate(f, root, freshAt),
      publicOnly: !!opts.publicOnly,
      diffStatus: gate,
    });
    if (droppedPolicies) report.ruleChanges = [...(report.ruleChanges ?? []), ...droppedPolicies.changes];
    if (opts.blast && !markdown && !sarif && files.length) {
      say(withGraphNote(store.graphMissing(), `Blast radius of ${files.length} changed file(s):`));
      for (const f of files) {
        const b = store.blastRadiusFiles(f), gap = notIndexed(f);
        if (gap) { console.log(`  ${f} → ${gap}, so what depends on it is unknown`); continue; }
        const list = b.length ? `: ${b.slice(0, 8).map((x) => x.file).join(", ")}${b.length > 8 ? " …" : ""}` : "";
        say(`  ${f} → ${b.length} dependent file(s)${list}`);
      }
      say("");
    }

    // ARCHITECTURAL CONFORMANCE: does the RESULTING code still satisfy every recorded
    // architectural invariant? This is graph-reachability, not a diff — so it catches semantic
    // violations a pattern-matcher / SAST can't express (a controller that now reaches the DB
    // directly). Derive an EPHEMERAL graph so a read-only check can never rewrite/publish the
    // durable JSON graph. Every source mode above is isolated and the receipt
    // binds both its raw-byte fingerprint and resulting graph topology.
    const graph = graphScan ? { symbols: graphScan.symbols, edges: graphScan.edges } : undefined;
    const confViolations = hasConformance
      ? checkConformance(store, { publicOnly: !!opts.publicOnly, graph }).filter((c) => !c.satisfied && !c.draft)
      : [];
    for (const { decision, how } of dropped) {
      for (const c of checkConformance(store, { graph, decisions: [decision] })) {
        if (c.satisfied || confViolations.some((v) => v.decision === c.decision && v.detail === c.detail)) continue;
        confViolations.push({ ...c, detail: `${c.detail}. ${decisionChangeText(how)}` });
      }
    }
    // CONSTITUTION POLICY: the same neutral receipt used by `hunch policy evaluate`
    // and hunch_policy_evaluate. Only an active_blocking policy with explicit human
    // authority can block. An evaluator error also fails strict CI; unknown remains
    // visible/advisory and can never masquerade as satisfied.
    const behavior = opts.working ? { workspace: "working" as const }
      : exactCommit ? { commit: exactCommit }
        : opts.base ? undefined
          : { workspace: "staged" as const };
    const policyResults = hasActivePolicies
      ? constitution.evaluate({ activeOnly: true, publicOnly: !!opts.publicOnly, behavior, snapshot: staticSnapshot })
      : [];
    if (droppedPolicies) {
      try { for (const r of droppedPolicies.evaluate({ behavior, snapshot: staticSnapshot })) if (!policyResults.some((p) => p.policy.id === r.policy.id && p.blocks)) policyResults.push(r); }
      finally { droppedPolicies.close(); }
    }
    const constitutionFails = policyResults.some((r) => r.blocks || r.strict_error);
    // The report closes with whether the change is held up, so it has to know what else fails.
    const alsoFails = [
      semanticIssues.length ? `${semanticIssues.length} source file(s) that could not be read` : "",
      confViolations.length ? `${confViolations.length} recorded architecture rule(s) that no longer hold` : "",
      constitutionFails ? `${policyResults.filter((r) => r.blocks || r.strict_error).length} policy failure(s)` : "",
      teamFreshnessFailure ? "team memory that could not be refreshed" : "",
    ].filter(Boolean);
    // Git names the index to its hooks: a commit with nothing to say about gets no line.
    const byHook = !markdown && !!opts.staged && !!process.env.GIT_INDEX_FILE;
    if (!sarif) {
      const shown = markdown ? renderMarkdown(report, alsoFails) : files.length || !reportIsClean(report) ? renderText(report, alsoFails, byHook) : sources.some((s) => s !== "--staged") || !hasOwnChanges(root) ? "No changed files to check." : "Nothing is staged. `hunch check --working` looks at everything not committed yet.";
      if (!byHook || !reportIsClean(report)) say(shown);
      if (opts.publicOnly && memoryKeptElsewhere(root)) say(markdown ? `\n> ${NOT_CHECKED}` : NOT_CHECKED);
      if (markdown && !opts.publicOnly && showsOverlayMemory(store, shown)) say(`\n> ${KEEP_OUT} For a report you can post, add \`--public-only\`.`);
    }
    if (confViolations.length && !sarif) {
      if (markdown) {
        say(`\n### ⛔ Architectural conformance — ${confViolations.length} invariant(s) violated\n`);
        for (const c of confViolations) {
          const dec = store.json.get("decisions", c.decision);
          const why = dec?.context ? ` · _why: ${dec.context}_` : "";
          const bug = dec?.caused_by_bug ? ` · prevents recurrence of \`${dec.caused_by_bug}\`` : "";
          say(`- ⛔ **${c.detail}** — \`${c.decision}\` "${c.title}"${why}${bug}`);
        }
      } else {
        say(`\n⛔ Architectural conformance — ${confViolations.length} invariant(s) the code no longer satisfies (an AI change drifted from the architecture):`);
        for (const c of confViolations) {
          const dec = store.json.get("decisions", c.decision);
          say(`   ${c.detail}  (${c.decision} "${c.title}")`);
          if (dec?.context) say(`     ↳ why: ${dec.context}`);
          if (dec?.caused_by_bug) say(`     ↳ prevents recurrence of: ${dec.caused_by_bug}`);
        }
        say(`   The semantic invariant a linter can't see — run \`hunch conform\` for the full picture.`);
      }
    }

    if (policyResults.length && !sarif) {
      if (markdown) {
        say(`\n### 📜 Hunch Constitution — ${policyResults.length} policy receipt(s)\n`);
        for (const r of policyResults) {
          say(`- ${r.blocks ? "⛔" : r.evaluation.result === "satisfied" ? "✅" : r.evaluation.result === "error" ? "‼" : "⚠"} \`${r.policy.id}\` **${r.evaluation.result}** — ${r.evaluation.explanation}`);
          say(`  - receipt: \`${r.evaluation.deterministic_hash}\`${r.blocks ? " **(authorized block)**" : ""}`);
          if (r.gate_error) say(`  - ‼ gate error: ${r.gate_error}`);
        }
      } else {
        const told = byHook ? policyResults.filter((r) => r.blocks || r.gate_error || r.evaluation.result !== "satisfied") : policyResults;
        if (told.length) { say(""); renderPolicyEvaluations(told, { compact: true }).forEach(say); }
      }
    }

    if (markdown) console.log(capMarkdown(sections.join("\n")));
    if (sarif || opts.comment !== undefined) {
      const extras: SarifExtras = {
        conformance: confViolations.map((c) => {
          const dec = store.json.get("decisions", c.decision);
          return { decision: c.decision, title: c.title, detail: c.detail, ...(dec?.context ? { why: dec.context } : {}), ...(dec?.caused_by_bug ? { bug: dec.caused_by_bug } : {}) };
        }),
        policies: policyResults.map((r) => ({
          id: r.policy.id,
          result: r.evaluation.result,
          explanation: r.evaluation.explanation,
          blocks: r.blocks,
          receipt: r.evaluation.deterministic_hash,
          ...(r.gate_error ? { gateError: r.gate_error } : {}),
        })),
        scanIssues: semanticIssues.map((s) => ({ path: s.path, detail: s.detail, code: s.code })),
      };
      if (sarif) console.log(renderSarif(report, HUNCH_VERSION, opts.publicOnly && memoryKeptElsewhere(root) ? { ...extras, note: NOT_CHECKED } : extras));
      if (opts.comment !== undefined) writeFileSync(opts.comment, renderComment(report, { ...extras, docs: opts.base ? docsLeftBehind(store.json.loadAll("decisions"), root, rangeFiles(opts.base, root)) : [] }));
    }

    if (teamFreshnessFailure) console.error(`error: ${teamFreshnessFailure}`);
    if (teamFreshnessFailure || reportFailsStrict(report) || (!!opts.strict && (semanticIssues.length > 0 || confViolations.length > 0 || constitutionFails))) process.exitCode = 1;
    store.close();
    // The pre-commit hook asks for both at once: a second process would cost each commit its start.
    if (process.env.HUNCH_WITH_HELD && !process.env.HUNCH_SYNC && opts.staged && !process.exitCode) foldHeld(root, true);
  });

/** The changed files and their diff, or null after saying why git could not give them. */
function gateOrFail(source: GateSource, root: string, store: HunchStore): { files: string[]; gate: GateDiff } | null {
  try { return readGate(source, root); } catch (error) {
    store.close();
    fail((error as Error).message);
    return null;
  }
}

// ---- veto (the rejected-alternative class, in isolation) ------------------
const vetoCmd = program
  .command("veto")
  .description("Check whether a change brings back something the project decided against.")
  .option("--staged", "check git staged files (default)")
  .option("--commit <sha>", "check a specific commit's files")
  .option("--base <ref>", "check a PR/branch: files changed vs <ref> (e.g. origin/main)")
  .option("--strict", "fail when the approach was ruled out by a person's confirmation")
  .option("--format <fmt>", "output: text (default) | markdown", "text")
  .option("--public-only", "check only the decisions committed here; the shared or private memory is neither needed nor read")
  .action((opts: { staged?: boolean; commit?: string; base?: string; strict?: boolean; format?: string; publicOnly?: boolean }) => {
    const sources = [opts.commit && "--commit", opts.base && "--base", opts.staged && "--staged"].filter(Boolean);
    if (sources.length > 1) return fail(`pick one of --staged / --commit / --base (got ${sources.join(", ")})`);
    if (!["text", "markdown"].includes(opts.format!)) return fail(`unknown --format "${opts.format}": use text or markdown`);
    const markdown = opts.format === "markdown";
    const { store, root } = storeFor();
    if (opts.base && !revExists(opts.base, root)) {
      store.close();
      return fail(`--base ref "${opts.base}" does not resolve. In CI, fetch the base branch first (git fetch origin <branch>).`);
    }
    // Same guard for --commit: an unfetched/mistyped sha would enumerate zero
    // files and exit 0 — a vacuous pass where CI expects the Decision Guard
    // to have actually looked (issue #45).
    if (opts.commit && !revExists(opts.commit, root)) {
      store.close();
      return fail(`--commit sha "${opts.commit}" does not resolve. In CI, ensure the commit is fetched (git fetch --depth=... or fetch-depth: 0).`);
    }
    store.reindexIfMoved();
    if (opts.publicOnly && memoryKeptElsewhere(root)) console.log(markdown ? `> ${NOT_CHECKED}\n` : NOT_CHECKED);
    const read = gateOrFail(opts, root, store);
    if (!read) return;
    const { files, gate } = read;
    if (!files.length) {
      console.log("No changed files to check.");
      store.close();
      return;
    }
    const freshAt = checkFreshnessRevision({ base: opts.base, commit: opts.commit }, root);
    const full = store.buildCheckReport(files, gate.diff, { strict: !!opts.strict, lastChange: (f) => lastChangeDate(f, root, freshAt), publicOnly: !!opts.publicOnly, diffStatus: gate });
    if (!full.vetoes.length) {
      console.log(`✓ ${files.length} changed file(s) bring back no rejected approach that can be checked.`);
      store.close();
      return;
    }
    // Render ONLY the veto class — zero the other sections so the shared renderer
    // shows just the rejected-alternative reversals (the rest is `hunch check`).
    const vetoOnly: CheckReport = { ...full, direct: [], near: [], regressions: [], redundant: [], ruleChanges: [], unreadable: [], strictBlockers: 0, regBlocking: 0 };
    console.log(markdown ? renderMarkdown(vetoOnly) : renderText(vetoOnly));
    if (markdown && showsOverlayMemory(store, renderMarkdown(vetoOnly))) console.log(`\n> ${KEEP_OUT}`);
    if (reportFailsStrict(vetoOnly)) process.exitCode = 1;
    store.close();
  });

vetoCmd
  .command("backfill")
  .description("List what Hunch watches for, and what it can't check by itself.")
  .action(() => {
    const { store } = storeFor();
    const all = store.told(store.allRecs("decisions")).filter((d) => isInForce(d) && d.alternatives_rejected.length);
    const options = all.reduce((n, d) => n + d.alternatives_rejected.length, 0), blind = all.reduce((n, d) => n + uncheckable(d).length, 0);
    if (!all.length) console.log("No decision in force says what was rejected, so there is nothing to watch for.");
    else {
      console.log(`Hunch notices when a change brings back ${options - blind} of ${options} rejected alternative(s) in ${all.length} decision(s); ${blind} can't be checked automatically.\n`);
      for (const d of all) {
        const blocks = tripwiresOf(d).some((tw) => isHumanConfirmed(tw.provenance.source));
        console.log(`${d.id}  ${d.title}${blocks ? "  (confirmed by a person: blocks)" : ""}`);
        for (const l of watchLines(d)) console.log(`   ${l}`);
      }
      console.log("\nThese warn. To make one block, a person confirms it: hunch review --accept <decision-id>");
    }
    store.close();
  });

// ---- ci (scaffold the CI Constraint Guard) --------------------------------
program
  .command("ci")
  .description("Write the GitHub workflow that checks pull requests.")
  .action(() => {
    const root = findRoot();
    const r = writeCiWorkflow(root);
    if (r.action === "created") {
      console.log(`✓ wrote ${rel(root, r.path)}`);
      console.log("  Runs on every pull request. It comments only when something is wrong, and fails when a");
      console.log("  signed blocking rule or decision is broken. Commit it, then (optionally) make");
      console.log("  `hunch-guard` a required status check in branch protection to enforce on merge.");
      const url = spawnSync("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8", env: foreignRepoEnv(process.env) }).stdout?.trim() ?? "";
      const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^:/]+)[:/]/i.exec(url)?.[1];
      if (host && /gitlab|bitbucket|azure|visualstudio/i.test(host)) console.log(`  This project is on ${host}, which does not run GitHub workflows. There, run in the job for a merge request:\n    npx -y @davesheffer/hunch check --base origin/main --strict --public-only`);
    } else {
      console.log(`· ${rel(root, r.path)} already exists — left untouched. Delete it to regenerate.`);
    }
  });

// ---- change-id (squash-stable exact delta identity) -----------------------
program
  .command("change-id")
  .description("Print a fingerprint of a change that survives squashing and rewording.")
  .argument("<base>", "base commit or ref")
  .argument("[head]", "head commit or ref", "HEAD")
  .option("--json", "emit the complete sealed identity as JSON")
  .action((base: string, head: string, opts: { json?: boolean }) => {
    try {
      const identity = deriveChangeIdentity(findRoot(), base, head);
      if (opts.json) {
        console.log(JSON.stringify(identity, null, 2));
      } else {
        console.log([
          `${identity.change_id} (${identity.algorithm})`,
          `  exact revisions: ${identity.base_revision}..${identity.head_revision}`,
          `  exact delta: ${identity.delta_hash}`,
          `  Git stable patch ID: ${identity.patch_id ?? "unavailable (exact Hunch identity still valid)"}`,
          `  files: ${identity.file_count} (${identity.paths_hash})`,
          `  sealed receipt: ${identity.content_hash}`,
        ].join("\n"));
      }
    } catch (error) {
      fail((error as Error).message);
    }
  });

// ---- prove (standalone semantic proof for an exact committed change) ------
program
  .command("prove")
  .description("Print a sealed record of what one committed change did.")
  .argument("<base>", "base commit or ref")
  .argument("[result]", "result commit or ref", "HEAD")
  .option("--public-only", "exclude the configured private-memory overlay from the proof")
  .option("--json", "emit the complete hunch.change-proof/1 artifact as JSON")
  .action((base: string, result: string, opts: { publicOnly?: boolean; json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const proof = deriveChangeProof(root, store, base, result, { publicOnly: opts.publicOnly });
      if (opts.json) {
        console.log(JSON.stringify(proof, null, 2));
      } else {
        const gaps = proof.omissions.length + proof.unknowns.length;
        console.log([
          `${proof.proof_id} — ${proof.verdict.toUpperCase()} (${proof.schema})`,
          `  exact revisions: ${proof.repository.base_revision}..${proof.repository.result_revision}`,
          `  exact change: ${proof.change.change_id} (${proof.changed_file_count} file${proof.changed_file_count === 1 ? "" : "s"})`,
          `  semantic graph: ${proof.graph.result.symbols} symbols, ${proof.graph.result.edges} edges; ${proof.blast_radius_count} dependent path${proof.blast_radius_count === 1 ? "" : "s"}`,
          `  memory: ${proof.decision_count} decision${proof.decision_count === 1 ? "" : "s"}, ${proof.constraint_count} constraint${proof.constraint_count === 1 ? "" : "s"}, ${proof.conformance_count} conformance receipt${proof.conformance_count === 1 ? "" : "s"} (${proof.memory.scope})`,
          `  guard: ${proof.guard.verdict.toUpperCase()}; explicit gaps: ${gaps}`,
          `  sealed artifact: ${proof.content_hash}`,
          "  authority: evidence only — no execution, CI, deployment, merge, ranking, promotion, or policy authority",
        ].join("\n"));
      }
    } catch (error) {
      fail((error as Error).message);
    } finally {
      store.close();
    }
  });

// ---- context (surgical retrieval) -----------------------------------------
program
  .command("context")
  .description("Print a short brief for a piece of work: rules, decisions, past bugs and what depends on it.")
  .argument("<target>", "file path or symbol")
  .option("--budget <n>", "rough token budget", "1500")
  .option("--profile <profile>", "delivery role: builder, reviewer, or architect", "builder")
  .option("--as-of <ref>", "time-travel: assemble the slice as it stood at a commit/tag/branch")
  .option("--task <id>", "retain the exact context delivery for this task's contribution report")
  .option("--include <kinds>", "opt-in extras (comma list): recent-tasks,project-dna — omitted by default to keep the brief small")
  .action(async (target: string, opts: { budget: string; profile: string; asOf?: string; task?: string; include?: string }) => {
    if (!DELIVERY_PROFILES.includes(opts.profile as DeliveryProfile)) {
      return fail(`--profile must be one of: ${DELIVERY_PROFILES.join(", ")}`);
    }
    const { store, root } = storeFor();
    const asOf = opts.asOf ? asOfDate(opts.asOf, root) : undefined;
    if (opts.asOf && !asOf) return fail(`could not resolve --as-of "${opts.asOf}" to a commit`);
    store.reindexIfMoved(); // reflect any out-of-band JSON edits before assembling
    const { ctx, hits: found, named } = store.contextFor(target, Number(opts.budget), { asOf });
    // The "State" section (nuryel.state/1): current derived, in-force commitments, latest
    // receipts matching the target — the same slice and render as hunch_context.
    const slice = asOf ? null : store.stateSlice(target);
    const stateGrounding = slice ? stateSupplements(slice, target) : [];
    // Both extras below cost brief tokens (and, for DNA/recent-tasks selection, extra
    // latency) — opt-in only via --include, omitted from the default brief.
    // Accept the MCP spelling (recent_tasks) too, so a name copied from the tool schema works.
    const include = opts.include ? opts.include.split(",").map((s) => s.trim().replace(/_/g, "-")).filter(Boolean) : [];
    const unknownInclude = include.filter((k) => k !== "recent-tasks" && k !== "project-dna");
    if (unknownInclude.length) return fail(`--include accepts recent-tasks, project-dna (got: ${unknownInclude.join(", ")})`);
    const recentTasks = (asOf || !include.includes("recent-tasks"))
      ? []
      : taskSelectionSupplements(store.selectTasksAuto(target, buildTaskRankingQuery(root, opts.task ?? null, target)), target);
    let dnaSupplement: ReturnType<typeof projectDnaDeliverySupplement> = null;
    if (!asOf && include.includes("project-dna")) {
      try {
        dnaSupplement = projectDnaDeliverySupplement(discoverProjectDna(root, "HEAD"));
      } catch {
        // Same graceful behavior as hunch_context: a missing/unreadable Git checkout
        // must not break the CLI brief; the dedicated `hunch project-dna` command
        // reports the exact derivation error when a caller needs diagnostics.
      }
    }
    if (!named && !asOf && !opts.task) {
      const hits = found.filter((h) => !isStateKind(h.kind));
      if (hits.length || stateGrounding.length) {
        console.log(`No file/symbol resolves for "${target}" — closest graph matches instead:\n`);
        const record = store.toldRecords();
        for (const h of hits) console.log(formatSearchHit(h, h.kind === "decisions" ? record(h.ref) : undefined));
        if (slice) {
          const stateHits = [...slice.derived, ...slice.commitments, ...slice.receipts];
          if (stateHits.length) {
            console.log(`${hits.length ? "\n" : ""}State (nuryel.state/1):`);
            for (const hit of stateHits) console.log(`• ${renderStateLine(hit.kind, hit.record as StateRecord)}`);
          }
        }
        console.log(`\n(For a file/symbol brief use a concrete target; for free-text this is what \`hunch query\` returns.)`);
        store.close();
        return;
      }
    }
    const envelope = buildDeliveryEnvelope(ctx, {
      root,
      symbols: store.recs("symbols"),
      components: store.recs("components"),
      decisionCorpus: store.told(store.allRecs("decisions")),
      historical: !!asOf,
      profile: opts.profile as DeliveryProfile,
      supplements: [...(dnaSupplement ? [dnaSupplement] : []), ...stateGrounding, ...recentTasks],
    });
    process.stdout.write(envelope.text);
    if (opts.task) {
      try {
        const records = asOf ? [] : snapshotDeliveredRecords(store, envelope);
        const recalled = renderRecalledLine(unseenLessons(root, opts.task, records));
        const occurrence = recordTaskDelivery(root, opts.task, envelope, records, undefined, target);
        console.log(`\n${recalled ? `${recalled}\n` : ""}Task evidence: ${opts.task} · occurrence ${occurrence}`);
      } catch {
        console.error(`Task evidence could not be recorded for ${opts.task}; context remains available but report attribution is unverified.`);
      }
    }
    store.close();
  });

// ---- timeline -------------------------------------------------------------
program
  .command("timeline")
  .description("Show how the decisions about a file changed over time.")
  .argument("<target>", "file path or symbol name")
  .action((target: string) => {
    const { store } = storeFor();
    const tl = store.timeline(target);
    if (!tl.length) {
      console.log(`No decision history for "${target}" yet.`);
    } else {
      console.log(`Decision timeline for "${target}" (newest first):\n`);
      for (const d of tl) {
        const from = (d.valid_from ?? d.date).slice(0, 10);
        const window = d.valid_to ? `${from} → ${d.valid_to.slice(0, 10)}` : `${from} → now`;
        const sup = d.superseded_by ? ` ↦ superseded by ${d.superseded_by}` : "";
        console.log(`  • ${d.id} [${d.status}] (${window})${sup}\n      ${d.title}`);
      }
    }
    store.close();
  });

// ---- supersede ------------------------------------------------------------
program
  .command("supersede")
  .description("Mark one decision as replaced by another.")
  .argument("<old>", "decision id being replaced")
  .requiredOption("--by <new>", "decision id that supersedes it")
  .action((oldId: string, opts: { by: string }) => {
    const { store, root } = storeFor();
    // The old decision's own memory home decides which store both ids must live in.
    const home = decisionMemoryHome(store, oldId);
    const priv = home === "private";
    if (heldByAll(store, "decisions", oldId)) { store.close(); return fail(SEEN_BY_ALL); }
    // Check the old id first so a missing old decision is never blamed on --by.
    if (!store.decisionInStore(oldId, priv)) {
      store.close();
      return fail(`decision "${oldId}" not found`);
    }
    // Resolve --by in the SAME store: a private --by must never be linked into a committed public record.
    const by = store.decisionInStore(opts.by, priv);
    if (!by) {
      store.close();
      return fail(`--by decision "${opts.by}" not found in the ${home} store that holds "${oldId}"`);
    }
    if (by.id !== oldId && !store.told().some((d) => d.id === by.id && isDisputed(d)) && !canReplace(by, oldId, (id) => store.decisionInStore(id, priv))) {
      store.close();
      return fail(`--by decision "${opts.by}" is not in force itself${by.superseded_by ? ` (replaced by ${by.superseded_by})` : ""}, so nothing would apply any more. To withdraw "${oldId}" with nothing in its place: hunch remove ${oldId}`);
    }
    const closed = priv ? store.supersedePrivate(oldId, by) : store.supersede(oldId, by);
    if (!closed) {
      store.close();
      return fail(`decision "${oldId}" cannot supersede itself`);
    }
    store.reindex();
    pumpMemoryHome(store, root, home, `hunch: supersede ${oldId} by ${opts.by}`);
    console.log(`✓ ${oldId} superseded by ${opts.by} — window closed at ${closed.valid_to?.slice(0, 10)}.${docEchoNote(root, closed, by)}`);
    store.close();
  });

// ---- retire-constraint -----------------------------------------------------
program
  .command("retire-constraint")
  .description("Retire a rule, so it is no longer checked.")
  .argument("<id>", "constraint id (con_*)")
  .option("--reason <text>", "why it's being retired — kept on the record and in the commit's text")
  .action(async (id: string, opts: { reason?: string }) => {
    if (!await gatePerson("retire a rule", id)) return;
    const { store, root } = storeFor();
    const existing = store.getRec("constraints", id);
    if (!existing) { store.close(); return fail(`constraint "${id}" not found`); }
    if (existing.status === "retired") {
      store.close();
      return fail(`constraint "${id}" is already retired — window closed at ${existing.valid_to?.slice(0, 10) ?? "unknown"}.`);
    }
    // Which store already holds the record decides where the close is written —
    // same rule supersede applies to a decision's home (decisionMemoryHome).
    const home: MemoryHome = store.getPrivateRec("constraints", id) ? "private" : "public";
    const retired = store.retireConstraint(withReason(existing, "retired", opts.reason));
    store.reindex();
    // Public grounding docs (CLAUDE.md's Top invariants list) are a publishable
    // artifact: flushMemoryHome regenerates them on the SAME commit when auto-commit
    // is on, but no commit happens to carry that refresh when it's off, so do it here
    // too — otherwise a retired constraint keeps showing as enforced on disk (the same
    // gap record-constraint and `conform --add` close for their own capture path).
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    // `--reason` goes in the commit BODY, never the subject: `hunch log`'s move
    // classifier (src/core/memorylog.ts) regexes the commit SUBJECT for keywords
    // like "supersed"/"repair"/"adopt"/"capture", so free-form reason text landing
    // in the subject could accidentally match one and misclassify the move.
    const message = `hunch: retire constraint ${id}${opts.reason ? `\n\n${opts.reason}` : ""}`;
    const flush = pumpMemoryHome(store, root, home, message);
    console.log(`✓ ${retired.id} retired — window closed at ${retired.valid_to?.slice(0, 10)}.`);
    publicCopyNote(store, id);
    store.close();
  });

// ---- edit / link / remove / restore (one memory record, human channel) -----
/** A shared record while this clone works privately. The write itself would be refused too
 *  (privateGate.ts); this says so before a lookup or a question that no longer matters. */
const heldByAll = (store: HunchStore, kind: EntityKind, id: string): boolean => store.workingPrivately && !store.isPersonal(kind, id) && !!store.sharedRec(kind, id);

/** Shared wiring for the four single-record verbs: resolve the id's kind, run the pure
 *  transform (src/core/memoryEdit.ts), write into the home the record already lives in,
 *  reindex, refresh grounding, and auto-commit as ONE move. The subject is fixed
 *  (`hunch: <verb> <id>`, no user text; `hunch log` files it under "edit"); `--reason`
 *  rides the body only. `--json` prints exactly one object so a tool can undo by issuing
 *  the inverse command from `before`/`after`. */
async function runMemoryMove(
  verb: "edit" | "link" | "remove" | "restore",
  id: string,
  opts: { json?: boolean; reason?: string; english?: string },
  transform: (kind: MemoryKind, rec: MemoryRecord, store: HunchStore, now: string, home: MemoryHome) => EditResult,
): Promise<void> {
  const target = kindOfId(id);
  if (!target) return fail(`"${id}" is not a memory id — expected a dec_, con_, bug_ or fnd_ prefix`);
  const { store, root } = storeFor();
  try {
    const existing = store.getRec(target.collection, id) as MemoryRecord | undefined;
    if (!existing) return fail(`${target.kind} "${id}" not found`);
    if (heldByAll(store, target.collection, id)) return fail(SEEN_BY_ALL);
    // Rules (constraints) are person-only: decided by the resolved record, not the id's spelling. Gate before any write.
    // A verified person's edit is their own wording, so their signature stays on it.
    const byPerson = target.collection === "constraints" ? true : verb === "edit" && personTokenVerified();
    // A missing English line only helps to find the rule, so an assistant may add it.
    const findable = opts.english !== undefined && !(existing as Constraint).english;
    if (target.collection === "constraints" && !findable && !await gatePerson(verb === "edit" ? "edit a rule (a signature on it stays, now on your new text)" : `${verb} a rule`, id)) return;
    const home: MemoryHome = (target.collection === "decisions" ? decisionMemoryHome(store, id) : store.getPrivateRec(target.collection, id) ? "private" : "public");
    const result = transform(target.kind, existing, store, new Date().toISOString(), home);
    if (!result.ok) return fail(result.reason);
    if (!result.changed) {
      if (opts.json) console.log(JSON.stringify({ changed: false, id, kind: target.kind, home, before: existing, after: existing, flush: null }));
      else console.log(`${id} unchanged — nothing to write.`);
      return;
    }
    const wasSigned = isHumanConfirmed(existing.provenance.source);
    if (verb === "edit" && byPerson && wasSigned && !isHumanConfirmed(result.record.provenance.source)) {
      result.record = resign(target.kind, existing, result.record);
    }
    const after = store.putWhereItLives(target.collection, withReason(result.record, { edit: "edited", link: "relinked", remove: "removed", restore: "restored" }[verb], opts.reason) as never) as MemoryRecord;
    // What a removed rule was going to replace stands as before.
    if (verb === "remove" && target.collection === "constraints") for (const old of replacedRules(store, id)) store.putWhereItLives("constraints", { ...old, challenge: null });
    store.reindex();
    // Same grounding gap retire-constraint closes: a public flush that won't commit the
    // tracked grounding docs must still refresh them on disk.
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    const flush = pumpMemoryHome(store, root, home, `hunch: ${verb} ${id}${opts.reason ? `\n\n${opts.reason}` : ""}`);
    const uncommitted = commitFailed(store, root, home, flush);
    if (opts.json) {
      console.log(JSON.stringify({ changed: true, id, kind: target.kind, home, before: existing, after, flush, uncommitted }));
      return;
    }
    console.log(`✓ ${id} ${verb === "edit" ? "edited" : verb === "link" ? "relinked" : verb === "remove" ? "removed (retired, not deleted)" : "restored"}.`);
    if (wasSigned && !isHumanConfirmed(after.provenance.source)) console.log(`  ⚠ The person's signature came off, because the words changed. To sign the new text: hunch review --confirm ${id}${home === "private" ? " --private" : ""}`);
    if (target.collection === "constraints") publicCopyNote(store, id);
    if (verb === "remove" && target.collection === "decisions") {
      const gone = after as Decision, note = docEchoNote(root, gone, gone.superseded_by ? store.getRec("decisions", gone.superseded_by) ?? null : null).trim();
      if (note) console.log(note);
    }
    if (uncommitted) console.log(`  ⚠ ${notCommitted(home)}`);
  } finally {
    store.close();
  }
}

const collectOption = (value: string, previous: string[]): string[] => [...previous, value];

program
  .command("edit")
  .description("Change the text of a record.")
  .argument("<id>", "record id (dec_*, con_*, bug_*, fnd_*)")
  .option("--title <text>", "new title (decision, bug, finding)")
  .option("--text <text>", "new decision / statement / symptom / observation")
  .option("--context <text>", "new context (decisions only)")
  .option("--rationale <text>", "new rationale (constraints only)")
  .option("--english <line>", "for a decision or rule in another language: one line in English, so that work in English finds it")
  .option("--keep-current", "two people changed it at once: keep the text as it is and drop the other")
  .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
  .action(async (id: string, opts: { title?: string; text?: string; context?: string; rationale?: string; english?: string; keepCurrent?: boolean; json?: boolean }) => {
    return runMemoryMove("edit", id, opts, (kind, rec, _store, now) => editRecord(kind, rec, opts, now));
  });

program
  .command("link")
  .description("Connect a record to files, parts of the code or a topic.")
  .argument("<id>", "record id (dec_*, con_*, bug_*, fnd_*)")
  .option("--feature <topic>", "set the decision's topic (one live decision per topic)")
  .option("--clear-feature", "unset the decision's topic")
  .option("--add-file <path>", "link a file (repeatable)", collectOption, [] as string[])
  .option("--remove-file <path>", "unlink a file (repeatable)", collectOption, [] as string[])
  .option("--add-component <cmp_id>", "link a component (decisions only; repeatable)", collectOption, [] as string[])
  .option("--remove-component <cmp_id>", "unlink a component (decisions only; repeatable)", collectOption, [] as string[])
  .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
  .action(async (id: string, opts: { feature?: string; clearFeature?: boolean; addFile: string[]; removeFile: string[]; addComponent: string[]; removeComponent: string[]; json?: boolean }) => {
    return runMemoryMove("link", id, opts, (kind, rec, store, now, home) => linkRecord(kind, rec, {
      feature: opts.feature,
      clearFeature: opts.clearFeature,
      addFiles: opts.addFile,
      removeFiles: opts.removeFile,
      addComponents: opts.addComponent,
      removeComponents: opts.removeComponent,
      knownComponents: new Set(store.recs("components").map((c) => c.id)),
      decisions: store.recs("decisions"),
      home,
    }, now));
  });

program
  .command("remove")
  .description("Retire a record. It stays in the history.")
  .argument("<id>", "record id (dec_*, con_*, fnd_*)")
  .option("--reason <text>", "why — kept on the record and in the commit's text")
  .option("--superseded-by <dec_id>", "decisions only: record the live decision that already says it replaces this one")
  .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
  .action(async (id: string, opts: { reason?: string; supersededBy?: string; json?: boolean }) => {
    return runMemoryMove("remove", id, opts, (kind, rec, store, now, home) => removeRecord(kind, rec, now, {
      supersededBy: opts.supersededBy,
      successor: opts.supersededBy === undefined ? undefined : store.decisionInStore(opts.supersededBy, home === "private"),
    }));
  });

/** Run one rule-lifecycle mutation, then reindex and flush it like other memory moves. */
/** A rule can also have a public copy, which CI reads. Terminal commands write the private one,
 *  so say when the two now differ. */
function publicCopyNote(store: HunchStore, id: string): void {
  if (!store.getPrivateRec("constraints", id) || !store.json.get("constraints", id)) return;
  console.log(`  ⚠ Only the private copy of ${id} changed. Its public copy, the one CI reads, is as it was.`);
}

function runRuleMove(verb: string, id: string, reason: string, mutate: (store: HunchStore) => unknown, logKind?: "challenge" | "challenge_clear"): void {
  const { store, root } = storeFor();
  try {
    const result = mutate(store);
    if (logKind) {
      const ctx = currentRunContext();
      appendRuleLog(root, { kind: logKind, at: new Date().toISOString(), rule_id: id, reason, session_id: ctx.session_id, run_id: ctx.run_id });
    }
    store.reindex();
    const home: MemoryHome = store.getPrivateRec("constraints", id) ? "private" : "public";
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    pumpMemoryHome(store, root, home, `hunch: ${verb} ${id}

${reason}`);
    console.log(`✓ ${verb} ${id}`);
    publicCopyNote(store, id);
    void result;
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  } finally {
    store.close();
  }
}

program
  .command("rules")
  .description("List the rules and the state each one is in.")
  .option("--status <state>", "only rules in this state: draft|active|challenged|retired")
  .option("--json", "print a JSON array of rule views")
  .action((opts: { status?: string; json?: boolean }) => {
    if (opts.status && !["draft", "active", "challenged", "retired"].includes(opts.status)) return fail("--status must be one of: draft, active, challenged, retired");
    const { store } = storeFor();
    try {
      const views = store.allRecs("constraints").map((c) => ruleView(store, c)).filter((v) => !opts.status || v.status === opts.status);
      if (opts.json) { console.log(JSON.stringify(views)); return; }
      if (!views.length) { console.log("no rules"); return; }
      for (const v of views) console.log(`${v.id}  ${v.status.padEnd(10)} ${v.severity.padEnd(9)} ${v.scope.join(",")}  ${v.statement}`);
    } finally { store.close(); }
  });

const ruleCmd = program.command("rule").description("Look at one rule.");
ruleCmd
  .command("show")
  .description("Show a rule with the decision behind it.")
  .argument("<id>", "constraint id (con_*)")
  .option("--json", "print the rule detail as JSON")
  .action((id: string, opts: { json?: boolean }) => {
    const { store } = storeFor();
    try {
      const d = ruleDetail(store, id);
      if (opts.json) { console.log(JSON.stringify(d)); return; }
      console.log(`${d.id}  ${d.status}  ${d.severity}
${d.statement}
scope: ${d.scope.join(", ")}`);
      if (d.challenge) console.log(`challenged: ${d.challenge.reason}`);
      if (d.why_detail) console.log(`why: ${d.why_detail.id} ${d.why_detail.title}`);
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
    finally { store.close(); }
  });

program
  .command("challenge")
  .description("Dispute a rule. It stays in force until a person decides.")
  .argument("<id>", "constraint id (con_*), or `clear` followed by the id")
  .argument("[clearId]", "the constraint id when the first argument is `clear`")
  .option("--reason <text>", "why the rule looks wrong (or, with clear, why it stands)")
  .action(async (first: string, second: string | undefined, opts: { reason?: string }) => {
    if (!opts.reason?.trim()) return fail("--reason <text> is required");
    const reason = opts.reason;
    if (first === "clear") {
      if (!second) return fail("usage: hunch challenge clear <id> --reason <text>");
      if (!await gatePerson("clear a challenge", second)) return;
      runRuleMove("challenge clear", second, reason, (store) => clearChallenge(store, second, { reason }), "challenge_clear");
      return;
    }
    const ctx = currentRunContext();
    runRuleMove("challenge", first, reason, (store) => challengeRule(store, first, { reason, by_session: ctx.session_id, by_run: ctx.run_id }), "challenge");
  });

program
  .command("replace")
  .description("Retire a rule in favour of another one.")
  .argument("<old>", "constraint id being replaced")
  .requiredOption("--with <new>", "constraint id that replaces it")
  .requiredOption("--reason <text>", "why")
  .action(async (oldId: string, opts: { with: string; reason: string }) => {
    if (!await gatePerson("replace a rule", oldId)) return;
    runRuleMove("replace", oldId, opts.reason, (store) => replaceRule(store, oldId, opts.with, { reason: opts.reason }));
  });

program
  .command("restore")
  .description("Bring a retired record back.")
  .argument("<id>", "record id (dec_*, con_*, fnd_*)")
  .option("--status <status>", "decision: proposed|accepted (default: the status before remove); finding: open|accepted-risk|scheduled (default open)")
  .option("--clear-superseded-by", "decisions only: also forget who replaced it, undoing `remove --superseded-by`")
  .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
  .action(async (id: string, opts: { status?: string; clearSupersededBy?: boolean; json?: boolean }) => {
    return runMemoryMove("restore", id, opts, (kind, rec, store, now) => restoreRecord(kind, rec, { status: opts.status, decisions: store.recs("decisions"), clearSupersededBy: opts.clearSupersededBy }, now));
  });

program
  .command("new")
  .description("Add a decision, a rule or a finding by hand.")
  .argument("<kind>", `what to add: ${NEW_KINDS.join(" | ")}`)
  .option("--title <text>", "title (decision, finding)")
  .option("--text <text>", "the decision / statement / observation")
  .option("--context <text>", "why it came up (decisions only)")
  .option("--rationale <text>", "why it must hold (constraints only)")
  .option("--rejected <text>", "an alternative the decision rejected (repeatable)", collectOption, [] as string[])
  .option("--evidence <text>", "what showed it: a command and its output (findings only; repeatable)", collectOption, [] as string[])
  .option("--feature <topic>", "the decision's topic (one live decision per topic)")
  .option("--supersedes <dec_id>", "the decision this one replaces; it takes over that one's topic")
  .option("--file <path>", "a file or glob it concerns; a constraint without one applies repo-wide (repeatable)", collectOption, [] as string[])
  .option("--component <cmp_id>", "a component it concerns (decisions only; repeatable)", collectOption, [] as string[])
  .option("--severity <s>", "constraint: advisory | warning (blocking is granted on confirm); finding: low | medium | high | critical")
  .option("--status <status>", "decision: accepted (default) | proposed")
  .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
  .action(async (kind: string, opts: { title?: string; text?: string; context?: string; rationale?: string; rejected: string[]; evidence: string[]; feature?: string; supersedes?: string; file: string[]; component: string[]; severity?: string; status?: string; json?: boolean }) => {
    if (!isNewKind(kind)) return fail(`"${kind}" can't be added — choose ${NEW_KINDS.join(", ")}`);
    if (opts.text === undefined) return fail("--text is required");
    const leftOut = new Set<string>();
    const text = recordWithoutSecrets(opts.text, leftOut);
    opts = recordWithoutSecrets(opts, leftOut);
    if (leftOut.size) console.error(leftOutNote(leftOut));
    const collection = `${kind}s` as "decisions" | "constraints" | "findings";
    // A rule enforces only once a person added it; otherwise it lands as an unapproved draft.
    const byPerson = kind === "constraint" ? (await requirePerson("add a rule", constraintId(text))).ok : false;
    const { store, root } = storeFor();
    try {
      const home = store.captureHome(false, collection);
      const said = kind === "constraint" ? sameRule(store.allRecs("constraints"), text) : undefined;
      if (said) return fail(`${said.id} already exists ("${said.statement}") — edit it instead of adding it again`);
      if (opts.supersedes && heldByAll(store, "decisions", opts.supersedes)) return fail(SEEN_BY_ALL);
      if (opts.supersedes && store.getRec("decisions", opts.supersedes) && !store.decisionInStore(opts.supersedes, home === "private")) {
        return fail(`"${opts.supersedes}" is not in the ${home} memory this decision goes to, so it can't be replaced from here`);
      }
      const result = newRecord(kind, {
        title: opts.title, text, context: opts.context, rationale: opts.rationale, rejected: opts.rejected,
        evidence: opts.evidence, feature: opts.feature, supersedes: opts.supersedes, files: opts.file, components: opts.component, severity: opts.severity, status: opts.status,
      }, {
        now: new Date().toISOString(), root, knownDeps: kind === "constraint" ? knownRepoDeps(root) : undefined,
        knownComponents: new Set(store.recs("components").map((c) => c.id)), decisions: store.recs("decisions"), home, byPerson,
        existing: (_k, id) => (store.getRec(collection, id) ?? store.json.get(collection, id) ?? store.getPrivateRec(collection, id)) as { title?: string; statement?: string; status?: string; triage?: string } | undefined,
        unreadable: (_k, id) => store.json.hasRecordFile(collection, id) || store.hasPrivateRecordFile(collection, id),
      });
      if (!result.ok) return fail(result.reason);
      store.json.ensureDirs();
      const after = store.createCapture(collection, result.record as never) as MemoryRecord | null;
      if (!after) return fail(`${result.record.id} was just added by another run — edit it instead of adding it again`);
      const closed = !opts.supersedes ? null : home === "private" ? store.supersedePrivate(opts.supersedes, after as Decision) : store.supersede(opts.supersedes, after as Decision);
      store.reindex();
      // Same grounding gap as runMemoryMove: a public flush that won't commit the docs must still refresh them.
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      const flush = pumpMemoryHome(store, root, home, `hunch: capture ${after.id}`);
      const uncommitted = commitFailed(store, root, home, flush);
      if (opts.json) {
        console.log(JSON.stringify({ changed: true, id: after.id, kind, home, before: null, after, flush, uncommitted }));
        return;
      }
      if (kind === "constraint" && !byPerson) console.log(`✓ added constraint ${after.id}, recorded as a DRAFT: it warns, and is enforced once a person signs it: ${confirmCommand(after.id, { private: home === "private" })}`);
      else if (kind === "finding") console.log(`✓ added finding ${after.id}`); // an observation: nobody signs it
      else console.log(`✓ added ${kind} ${after.id} (unconfirmed). To sign it as yours: ${confirmCommand(after.id, { private: home === "private" })}`);
      const nowhere = kind === "constraint" ? missingScopeNote(root, (after as Constraint).scope) : null;
      if (nowhere) console.log(`  ⚠ ${nowhere}`);
      const gone = kind === "constraint" ? [] : opts.file.filter((f) => !/[*?[{]/.test(f) && !existsSync(resolve(root, f)));
      if (gone.length) console.log(`  ⚠ there is no ${gone.join(" or ")} here yet; if that is a typing error: hunch edit ${after.id} --remove-file ${gone[0]}`);
      if (closed) console.log(`✓ ${closed.id} superseded by ${after.id}.${docEchoNote(root, closed, after as Decision)}`);
      if (kind === "decision") for (const l of watchLines(after as Decision)) console.log(`  watching for ${l}`);
      if (kind === "decision") {
        const others = store.recsInHome("decisions", home), taken = takesRejected(after as Decision, others);
        const older = taken.length ? taken.map((x) => x.of) : mayReplace(after as Decision, others);
        for (const { of, option } of taken) console.log(`  ⚠ ${of.id} "${of.title}" turned this down: ${option}`);
        if (older.length) console.log(`  Does it replace ${older.map((d) => `${d.id} "${d.title}"`).join(" or ")}? Then: hunch supersede ${older[0]!.id} --by ${after.id}. If both stand, do nothing.`);
      }
      if (uncommitted) console.log(`  ⚠ ${notCommitted(home)}`);
      const waiting = home === "private" && flush === "committed" ? unpushedLine(store) : "";
      if (waiting) console.log(`  ⚠ ${waiting}`);
    } finally {
      store.close();
    }
  });

// ---- firmness (agent-hook enforcement level) ------------------------------
program
  .command("firmness")
  .description("Show or set how firmly Hunch acts before an edit.")
  .argument("[level]", "off | advisory | firm | strict (omit to print the current level)")
  .option("--here", "only for this copy of the project on this machine; nothing the team shares changes")
  .option("--json", "print the current level + choices as JSON (for the VS Code switch)")
  .action((level: string | undefined, opts: { json?: boolean; here?: boolean }) => {
    const paths = hunchPaths(findRoot());
    if (!level) {
      if (opts.json) { console.log(JSON.stringify({ firmness: readConfig(paths).firmness, levels: FIRMNESS_LEVELS })); return; }
      console.log(`firmness: ${readConfig(paths).firmness}${firmnessHere(paths) ? ` (this copy only; the project's is ${readSharedConfig(paths).firmness})` : ""}`);
      console.log(`levels:   ${FIRMNESS_LEVELS.join(" | ")}  (set with: hunch firmness <level>)`);
      return;
    }
    if (!isFirmness(level)) {
      return fail(`firmness must be one of: ${FIRMNESS_LEVELS.join(", ")}`);
    }
    const now = "(takes effect on the next agent edit — no restart needed)";
    try {
      if (opts.here) {
        // Back at the project's own level there is nothing left to keep apart.
        writeFirmnessHere(paths, level === readSharedConfig(paths).firmness ? null : level);
        console.log(`✓ firmness set to ${level} in this copy of the project only ${now}.`);
        return;
      }
      writeConfig(paths, { firmness: level }, "person");
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    console.log(`✓ firmness set to ${level} ${now}.`);
    console.log(`  It holds for everybody once you commit .hunch/config.json; Hunch won't. For this copy only: hunch firmness ${level} --here`);
    const here = firmnessHere(paths);
    if (here && here !== level) console.log(`  ⚠ this copy stays at ${here}, set with --here. To follow the project: hunch firmness ${level} --here`);
  });

/** After an index run: the source files it could not read. */
function sayUnread(root: string, say: (line: string) => void): void {
  const unread = unreadLanguages(root);
  if (unread.length) say(`  not indexed, no parser yet: ${listUnread(unread)}. Decisions, rules and checks work for them; structure and dependents don't.`);
}

// ---- switches (hook-overhead switches) ------------------------------------
program
  .command("switches")
  .description("Show or set the small switches for what Hunch does in a conversation.")
  .argument("[name]", HOOK_SWITCH_NAMES.join(" | "))
  .argument("[value]", "on | off | default (lean_grounding also: preserve)")
  .option("--json", "print every switch with its value and source as JSON")
  .action((name: string | undefined, value: string | undefined, opts: { json?: boolean }) => {
    const root = findRoot();
    const paths = hunchPaths(root);
    const show = () => {
      const rows = HOOK_SWITCH_NAMES.map((n) => ({ name: n, env: HOOK_SWITCH_ENV[n], ...hookSwitch(n, root), ignored: ignoredHookSwitchValues(n, root) }));
      const problems = hookConfigProblems(root);
      if (opts.json) { console.log(JSON.stringify({ switches: rows, problems })); return; }
      for (const p of problems) console.log(`⚠ ${p}`);
      for (const r of rows) {
        const shown = r.name === "lean_grounding" && r.source === "default" ? "auto" : r.value === true ? "on" : r.value === false ? "off" : r.value;
        const note = r.name === "lean_grounding" && r.source === "default" ? "; lean for new blocks, existing blocks keep their form"
          : r.name === "loop" && r.value === true && !pipelineEnabled() ? "; inactive: HUNCH_PIPELINE=0 disables the pipeline" : "";
        console.log(`${r.name.padEnd(15)} ${String(shown).padEnd(9)} (${r.source === "env" ? `env ${r.env}` : r.source === "config" ? ".hunch/config.json" : "default"}${note})`);
        for (const bad of r.ignored) console.log(`  ⚠ ignored unrecognized value ${bad}; use on/off${r.name === "lean_grounding" ? "/preserve" : ""}`);
      }
    };
    if (!name) { show(); return; }
    if (!(HOOK_SWITCH_NAMES as readonly string[]).includes(name)) return fail(`switch must be one of: ${HOOK_SWITCH_NAMES.join(", ")}`);
    const n = name as HookSwitchName;
    if (value === undefined) return fail(`give a value: on | off | default${n === "lean_grounding" ? " | preserve" : ""}`);
    const clear = value.trim().toLowerCase() === "default";
    const parsed = clear ? undefined : parseHookSwitch(n, value);
    if (!clear && parsed === undefined) return fail(`value must be on, off or default${n === "lean_grounding" ? ", or preserve" : ""}`);
    try {
      writeHookSwitchConfig(paths, n, clear ? undefined : parsed);
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    console.log(`✓ ${n} ${clear ? "reset to the default" : `set to ${value.trim().toLowerCase()}`} in .hunch/config.json (it holds for everybody once you commit it; Hunch won't).`);
    if (n === "chat_notes" && hookSwitch(n, root).value !== true) dropChat(root);
    if (hookSwitch(n, root).source === "env") console.log(`  note: ${HOOK_SWITCH_ENV[n]} is set in this environment and overrides the config here.`);
    if (n === "lean_grounding") console.log("  run `hunch grounding --refresh` to rewrite the grounding blocks; MCP instructions change on the next server start.");
  });

// ---- provider (per-user synthesis provider choice) -----------------------
program
  .command("provider")
  .description("Show or choose which assistant on this machine may help write drafts. Applies to this machine only.")
  .argument("[name]", `auto | ${SYNTH_PREFERENCES.filter((p) => p !== "auto").join(" | ")} (omit to inspect)`)
  .action(async (value: string | undefined) => {
    const root = findRoot();
    if (value != null) {
      const trimmed = value.trim();
      const preference = normalizeProviderName(trimmed) || trimmed;
      if (!(SYNTH_PREFERENCES as readonly string[]).includes(preference)) {
        return fail(`provider must be one of: ${SYNTH_PREFERENCES.join(", ")}`);
      }
      try {
        writeSynthesisPreference(root, preference as SynthPreference);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      console.log(`✓ local synthesis preference set to ${preference} (gitignored; it never changes a teammate's billing choice).`);
    }

    const resolution = await resolveSynthesisProvider({ root });
    const envValue = normalizeProviderName((process.env.HUNCH_SYNTH_PROVIDER ?? "").trim()) || undefined;
    const local = readSynthesisPreference(root);
    const hasValidEnv = !!envValue && (SYNTH_PREFERENCES as readonly string[]).includes(envValue);
    console.log(`selected:    ${resolution.provider.name} (${resolution.source})`);
    console.log(`preference:  ${hasValidEnv ? `environment: ${envValue}` : `local: ${local}`}`);
    if (envValue && !hasValidEnv) console.log(dim(`HUNCH_SYNTH_PROVIDER=${envValue} is unknown and is being ignored.`));
    console.log("available:");
    for (const status of resolution.statuses) {
      const billing = status.subscription ? ` — ${status.subscription}` : "";
      console.log(`  ${status.available ? "✓" : "·"} ${status.name}: ${status.label}${billing}`);
    }
    if (resolution.source === "ambiguous") {
      const choices = resolution.statuses.filter((s) => s.name !== "deterministic" && s.available).map((s) => `hunch provider ${s.name}`);
      console.log(dim("Multiple LLM providers are available, so Hunch uses the free deterministic fallback rather than guessing which subscription or endpoint to use."));
      console.log(`choose one:  ${choices.join("  or  ")}`);
    } else if (resolution.source === "unavailable-preference") {
      console.log(dim(`Your ${resolution.preference} preference is not available; Hunch is using the local deterministic fallback.`));
    }
  });

// ---- status (enforcement readiness at a glance) ---------------------------
program
  .command("status")
  .description("Show what is enforced, what waits for you and what went out of date.")
  .action(async () => {
    const { store, root } = storeFor();
    const firmness = readConfig(hunchPaths(root)).firmness;
    const vouchedSrc = (s?: string) => !!s && (s.includes("human_confirmed") || s === "derived");
    const blocking = store.recs("constraints").filter((c) => c.status === "active" && c.severity === "blocking" && vouchedSrc(c.provenance?.source));
    const precise = blocking.filter((c) => !!effectiveForbids(c));
    const scopeOnly = blocking.filter((c) => !effectiveForbids(c));
    const drafts = store.inUseRecs("decisions").filter(isReviewDraft);
    const { ready, scrutiny } = partitionReview(drafts, READY_MIN_GROUNDED);
    const stale = (await staleBatched(store, root)).filter((s) => s.kind === "constraint");

    const fnote: Record<string, string> = {
      off: "not enforcing — `hunch firmness advisory` to start",
      advisory: "surfaces context to the agent; never blocks",
      firm: "surfaces + warns on a violating edit",
      strict: "edit-time DENY + CI guard — the teeth are on",
    };
    console.log(`\nHunch — enforcement status (${basename(root)})\n`);
    console.log(`  ${reportActivity(root)}\n`);
    const work = workLine(store, root);
    if (work) console.log(`  ${work}`);
    const waiting = unpushedLine(store);
    if (waiting) console.log(`  ⚠ ${waiting}\n`);
    for (const b of brokenRecords(store)) console.log(`  ⚠ ${b.what}. ${b.todo}\n`);
    console.log(`  firmness: ${firmness}   ← ${fnote[firmness] ?? ""}\n`);
    console.log(blocking.length ? `  ✓ ARMED        ${blocking.length} confirmed blocking invariant(s) — held against every assistant` : "  · ARMED        no signed blocking rule yet");
    const empty = isGitRepo(root) ? rulesWithoutFiles(store, root) : [];
    if (empty.length) console.log(`  ⚠ ${empty.length} rule(s) cover no file any more: ${empty.slice(0, 5).join(", ")}   → hunch drift`);
    if (blocking.length) {
      console.log(`       ${precise.length} precise (block the actual violation, immune to staleness)`);
      console.log(`       ${scopeOnly.length} scope-only (shown, never blocks)${scopeOnly.length ? "  → harden with --forbid-dep" : ""}`);
    }
    if (ready.length || scrutiny.length) {
      console.log(`\n  ⏳ TO CONFIRM   ${ready.length} ready · ${scrutiny.length} need scrutiny   → hunch review${ready.length ? " --accept-verified" : ""}`);
    }
    const toSign = pendingSignoffs(store).needed.length;
    if (toSign) console.log(`\n  ✎ TO SIGN      ${toSign} waiting for you   → hunch signoff`);
    if (stale.length) {
      console.log(`\n  ♻ STALE        ${stale.length} rule(s) whose guarded code moved since last verified   → re-confirm to keep the teeth`);
    }
    if (firmness !== "strict" && precise.length) {
      console.log(`\n  ⚡ ${precise.length} precise rule(s) are armed but firmness is "${firmness}" — set \`hunch firmness strict\` to hard-block them.`);
    }
    if (readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && isGitRepo(root) && preCommitFoldMissing(root)) {
      console.log("\n  ⚠ auto_commit is \"next-commit\" but the pre-commit hook has no fold-held line (or there is no pre-commit hook): held .hunch/ records never reach your commits → hunch init");
    }
    console.log("");
    store.close();
  });

// ---- hook (multi-agent lifecycle hook handler) ----------------------------
function parseStatsSince(value: string): { ms: number; label: string } {
  const match = /^(\d+)\s*([mhdw])$/.exec(value.trim());
  if (!match) throw new Error(`--since takes a number and a unit, like 7d, 24h or 2w (got "${value}")`);
  const units = { m: 6e4, h: 36e5, d: 864e5, w: 7 * 864e5 } as const;
  const unit = match[2] as keyof typeof units;
  return { ms: Number(match[1]) * units[unit], label: `${match[1]}${unit}` };
}

program
  .command("stats")
  .description("Show how much memory there is and what it caught.")
  .option("--json", "emit the hunch.stats/1 machine contract")
  .option("--since <duration>", "recent return window (7d, 24h, 2w)", "7d")
  .option("--private", "include the local private/shared overlay")
  .action((opts: { json?: boolean; since: string; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs a configured private/shared overlay");
      const load = <K extends "decisions" | "constraints" | "bugs" | "components" | "runbooks">(kind: K) =>
        opts.private ? store.allRecs(kind) : store.inUseRecs(kind);
      const events = readEvents(hunchPaths(root));
      if (store.privateDir && (opts.private || store.memoryOverlayDir)) events.push(...readEvents(hunchPathsForDir(store.privateDir)));
      const since = parseStatsSince(opts.since);
      const now = Date.now();
      const constraints = load("constraints");
      const staleConstraints = constraints.filter((constraint) => {
        const verified = constraint.provenance.last_verified;
        if (!verified || Number.isNaN(Date.parse(verified))) return false;
        return constraint.scope.some((file) => {
          const changed = lastChangeDate(file, root);
          return !!changed && Date.parse(changed) > Date.parse(verified);
        });
      }).length;
      const stats = computeStats({
        decisions: store.told(load("decisions")), constraints, bugs: load("bugs"),
        componentIds: load("components").map((component) => component.id),
        runbooksCount: load("runbooks").length, events,
        staleConstraints,
        now, windowStart: now - since.ms, windowLabel: since.label,
      });
      console.log(opts.json ? JSON.stringify(stats, null, 2) : formatStats(stats));
    } finally { store.close(); }
  });

program
  .command("served")
  .description("Show which records reached an assistant, and which never did.")
  .option("--json", "emit the raw ledger summary")
  .action((opts: { json?: boolean }) => {
    const { store, root } = storeFor();
    try {
      const summary = servedSummary(root);
      if (opts.json) {
        console.log(JSON.stringify(summary, null, 2));
        return;
      }
      if (!summary.total) {
        console.log("No delivery receipts yet — they accrue as the pre-edit hook and subagent grounding fire on this machine.");
        return;
      }
      console.log(`\nHunch — delivery receipts (this machine)\n`);
      console.log(`  ${summary.total} deliveries · ${summary.distinct_records} distinct record(s) · ${summary.distinct_sessions} session(s) · ${summary.first_at?.slice(0, 10)} → ${summary.last_at?.slice(0, 10)}\n`);
      const titleOf = (row: { kind: string; record_id: string }): string => {
        if (row.kind === "decisions") return store.recs("decisions").find((r) => r.id === row.record_id)?.title ?? row.record_id;
        if (row.kind === "constraints") return store.recs("constraints").find((r) => r.id === row.record_id)?.statement.slice(0, 70) ?? row.record_id;
        return row.record_id;
      };
      console.log("  Most delivered:");
      for (const row of summary.rows.slice(0, 10)) {
        const delivery = row.best_rank == null ? "" : ` · best rank ${row.best_rank}`;
        const cost = row.average_token_cost == null ? "" : ` · ~${row.average_token_cost} tokens`;
        console.log(`    ${String(row.serves).padStart(4)}× (+${row.refreshes} still-current) ${row.record_id}${delivery}${cost} — ${titleOf(row)}`);
      }
      const servedIds = new Set(summary.rows.map((r) => r.record_id));
      const neverServed = [
        ...store.recs("constraints").filter((c) => c.status !== "retired" && !servedIds.has(c.id)).map((c) => c.id),
        ...store.recs("decisions").filter((d) => d.status === "accepted" && !d.superseded_by && !servedIds.has(d.id)).map((d) => d.id),
      ];
      console.log(`\n  Never delivered on this machine: ${neverServed.length} in-force record(s)${neverServed.length ? ` — compact candidates start here (${neverServed.slice(0, 5).join(", ")}${neverServed.length > 5 ? ", …" : ""})` : ""}`);
      console.log(`  Prevented violations live in \`hunch stats\` (events ledger); receipts here are the delivery half.\n`);
    } finally {
      store.close();
    }
  });

// Internal: the detached worker an edit hook spawns when its last team pull is over a minute old.
program
  .command("team-refresh", { hidden: true })
  .description("Internal: pull the shared team memory once (background worker; silent, always exits 0).")
  .action(() => { teamRefresh(findRoot()); });

// Internal: the detached worker the prompt hook starts once a day.
program
  .command("daily-check", { hidden: true })
  .description("Internal: look for text that still follows a replaced decision (background worker).")
  .action(() => {
    const { store, root } = storeFor();
    try { runDailyCheck(store, root); } finally { store.close(); }
  });

program
  .command("hook")
  .description("Answer an assistant's event. Your assistant runs this.")
  .option("--provider <provider>", "hook event dialect: claude | vscode | cursor | windsurf | antigravity", "claude")
  .action(async (opts: { provider?: string }) => { await runHookCommand(opts); });

// ---- review (curate loop) -------------------------------------------------
function decisionMemoryHome(store: HunchStore, id: string): MemoryHome {
  return store.getPrivateRec("decisions", id) ? "private" : "public";
}

function putDecisionInHome(store: HunchStore, d: Decision, home: MemoryHome): void {
  if (home === "private") store.putPrivate("decisions", d);
  else store.json.put("decisions", d);
}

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

program
  .command("adopt-drafts")
  .description("Accept old, never reviewed drafts as advice.")
  .option("--dry-run", "list what would be adopted; change nothing")
  .option("--private", "include local private/shared-overlay drafts")
  .action((opts: { dryRun?: boolean; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
      if (store.memoryOverlayDir) opts.private = true; // the drafts are where the memory is
      const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
      const drafts = all.filter(isReviewDraft);
      if (!drafts.length) { console.log("✓ No un-vouched drafts — the graph is already fully auto-trusted."); return; }
      if (opts.dryRun) {
        console.log(`Would adopt ${drafts.length} draft(s) as trusted advisory memory (still never block):`);
        for (const d of drafts) console.log(`  ${d.id}  [${d.provenance.source} ${d.provenance.confidence}]  ${d.title}`);
        console.log(`\n${dim("Dry run — nothing changed. Re-run without --dry-run to adopt. Roadmap intent? Re-declare it with hunch_record_decision(status:proposed).")}`);
        return;
      }
      // Flip status proposed → accepted (in-force advisory). Source/confidence are
      // UNCHANGED: it stays llm_draft-sourced, so the veto/strict gates (which key on
      // human_confirmed, not status) keep treating it as advisory — never blocking.
      let adopted = 0;
      const touchedHomes = new Set<MemoryHome>();
      for (const d of drafts) {
        const home: MemoryHome = opts.private ? decisionMemoryHome(store, d.id) : "public";
        touchedHomes.add(home);
        putDecisionInHome(store, { ...d, status: "accepted", provenance: { ...d.provenance, last_verified: new Date().toISOString() } }, home);
        adopted++;
      }
      store.reindex();
      pumpMemoryHomes(store, root, touchedHomes, "hunch: adopt advisory decisions");
      console.log(`✓ Adopted ${adopted} draft(s) as trusted advisory memory. The review backlog is clear; none of them can block an edit until a human grants blocking authority inline.`);
    } finally {
      store.close();
    }
  });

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
      if (!await gatePerson(`sign these ${batch.ready.length} record(s)`, `sign-${batch.ready.length}`)) { store.close(); return; }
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
      if (!await gatePerson("reject duplicate drafts", "reject-duplicates")) { store.close(); return; }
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
      if (!await gatePerson("accept verified drafts", "accept-verified")) { store.close(); return; }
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
        console.log(`✓ No ${draftRules.length ? "decision " : ""}drafts awaiting review — captured memory auto-trusts (advisory) the moment it lands.`);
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

// ---- auto-review (harness-driven triage) ----------------------------------
/** One line per plan entry. */
function printAutoEntry(e: AutoReviewEntry): void {
  console.log(`  ${e.d.id}  ${e.d.title.slice(0, 66)}\n      ${dim(e.reason)}`);
}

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
      if (planMutations(plan) && !await gatePerson("apply an auto-review plan (accept/reject drafts)", "auto-review")) return;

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

/** Print the four buckets of an auto-review plan (skipping empty ones). */
function printAutoReviewPlan(plan: AutoReviewPlan): void {
  if (plan.accept.length) { console.log(`\n✓ ACCEPT — verified, grounded, harness-relevant (${plan.accept.length}):`); plan.accept.forEach(printAutoEntry); }
  if (plan.rejectDuplicate.length) { console.log(`\n✗ REJECT (duplicate) — restates an accepted record (${plan.rejectDuplicate.length}):`); plan.rejectDuplicate.forEach(printAutoEntry); }
  if (plan.rejectIrrelevant.length) { console.log(`\n✗ REJECT (irrelevant) — harness judged not worth keeping (${plan.rejectIrrelevant.length}):`); plan.rejectIrrelevant.forEach(printAutoEntry); }
  if (plan.keep.length) { console.log(`\n⏳ KEEP for human review (${plan.keep.length}):`); plan.keep.forEach(printAutoEntry); }
}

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
program
  .command("reconcile-topics")
  .description("Find topics with two current decisions.")
  .action(() => {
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
      console.error(`\nResolve: re-record one with supersedes:<other-id> to link it over the other, or give one a distinct topic to split.`);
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
        console.log("✓ Nothing needs your decision — memory is auto-trusted and self-consistent.");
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

/** Self-repair (Phase 5): heal exact-path memory bindings after a commit's renames.
 *  Returns the plan (null when the commit renamed nothing that memory binds).
 *  Apply mode rewrites the records in their homes and reindexes. Standalone repair
 *  auto-commits each touched home as a revertable `repair` move; automatic sync
 *  defers those commits into its final per-home flush. */
type RepairResult = {
  plan: RepairPlan;
  policyRewrites: PolicyBindingRewrite[];
  applied: boolean;
  publicTouched: boolean;
  privateTouched: boolean;
};

function runRepair(
  store: HunchStore,
  root: string,
  moves: Moves,
  apply: boolean,
  options: { commitMode?: "immediate" | "deferred"; only?: ReadonlySet<string>; mayGrow?: ReadonlySet<string>; publicOnly?: boolean } = {},
): RepairResult | null {
  const only = options.only && [...options.only].map(footing);
  const renames = moves.renames.filter((r) => !only || only.some((p) => r.before === p || r.before.startsWith(`${p}/`)));
  if (!renames.length) return null;
  const whole = movedWhole(moves, root);
  const from = <K extends "decisions" | "constraints" | "bugs" | "findings">(kind: K) => (options.publicOnly ? store.recsInHome(kind, "public") : store.recs(kind));
  const plan = planRepair(renames, from("decisions"), from("constraints"), { bugs: from("bugs"), findings: from("findings"), movedWhole: whole, under: under(moves, root), mayGrow: (c) => !options.mayGrow || options.mayGrow.has(c.id) });
  // Policy bindings heal under the same zero-guessing contract; a broken policy
  // store must never take graph-record repair down (fail open).
  let service: ConstitutionService | null = null;
  let policyRewrites: PolicyBindingRewrite[] = [];
  try {
    service = new ConstitutionService(store, root);
    policyRewrites = planPolicyRepair(renames, service.list({ publicOnly: !!options.publicOnly }), whole);
  } catch { service = null; }
  if (!plan.rewrites.length && !policyRewrites.length) return null;
  if (!apply) return { plan, policyRewrites, applied: false, publicTouched: false, privateTouched: false };
  let privateTouched = false, publicTouched = false;
  const touchedHomes = new Set<MemoryHome>();
  const heal = <K extends "decisions" | "constraints" | "bugs" | "findings">(kind: K, fix: (r: EntityFor[K]) => EntityFor[K]): void => {
    for (const r of from(kind)) {
      const healed = fix(r);
      if (healed === r) continue;
      const home: MemoryHome = !options.publicOnly && store.getPrivateRec(kind, r.id) ? "private" : "public";
      if (options.publicOnly) store.json.put(kind, healed); else store.putWhereItLives(kind, healed);
      touchedHomes.add(home);
      if (home === "private") privateTouched = true; else publicTouched = true;
    }
  };
  heal("decisions", (d) => repairDecision(d, plan));
  heal("constraints", (c) => repairConstraint(c, plan));
  heal("bugs", (b) => repairAffected("bugs", b, plan));
  heal("findings", (f) => repairAffected("findings", f, plan));
  if (service && policyRewrites.length) {
    const at = new Date().toISOString();
    for (const p of service.list({ publicOnly: !!options.publicOnly })) {
      const healed = repairPolicySpec(p, policyRewrites, at);
      if (healed === p) continue;
      const home = service.repository.homeOfPolicy(p.id);
      if (!home) throw new Error(`policy ${p.id} has no exact storage home during repair`);
      service.repository.putPolicy(healed);
      touchedHomes.add(home);
      if (home === "public") publicTouched = true; else privateTouched = true;
    }
  }
  store.reindex();
  if (store.autoCommit && options.commitMode !== "deferred") {
    const total = plan.rewrites.length + policyRewrites.length;
    const message = `hunch: repair ${total} binding(s) after rename (${moves.after?.slice(0, 7) ?? "staged"})`;
    pumpMemoryHomes(store, root, touchedHomes, message);
  }
  return { plan, policyRewrites, applied: true, publicTouched, privateTouched };
}

/** Correct what records name after moves already in the history (extractors/moves.ts). */
function catchUpMoves(store: HunchStore, root: string): { count: number; homes: Set<MemoryHome> } {
  const homes = new Set<MemoryHome>();
  const count = followMoves(store, root, (commit, only, mayGrow) => {
    const r = runRepair(store, root, commitMoves(commit, root), true, { commitMode: "deferred", only, mayGrow });
    if (r?.publicTouched) homes.add("public");
    if (r?.privateTouched) homes.add("private");
    return r?.applied ? r.plan.rewrites.length + r.policyRewrites.length : 0;
  });
  return { count, homes };
}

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
      const patchIds = orphaned.length ? commitPatchIds([...orphaned.map((d) => d.commit!), ...candidates.map((c) => c.sha)], root) : new Map<string, string>();
      const freshPlan = candidates.length
        ? planCommitRepair(orphaned, candidates, (sha) => patchIds.get(sha) ?? null, (d) => statusOf(d.commit!) === "missing")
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
        if (!opts.quiet) console.log("✓ Nothing to repair — no orphaned commit reference matched unambiguously, and nothing queued from an earlier run.");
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
              : "file match only — check the diff before applying";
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

// ---- drift (doc≠graph detector; advisory + CI-gateable) -------------------
program
  .command("drift")
  .description("List places where the memory and the code or documents disagree, with what to do about each.")
  .option("--fail-on <kinds>", `comma-separated drift kinds that also fail the gate (${DRIFT_KINDS.join(", ")})`)
  .option("--public-only", "check only the records committed here; the shared or private memory is neither needed nor read")
  .action((opts: { failOn?: string; publicOnly?: boolean }) => {
    const failOn = new Set((opts.failOn ?? "").split(",").map((k) => k.trim()).filter(Boolean));
    for (const kind of failOn) if (!(DRIFT_KINDS as readonly string[]).includes(kind)) return fail(`--fail-on: unknown drift kind "${kind}" (known: ${DRIFT_KINDS.join(", ")})`);
    const { store, root } = storeFor();
    if (opts.publicOnly && memoryKeptElsewhere(root)) console.log(NOT_CHECKED);
    try {
      const { findings, early } = computeDrift(store, root);
      if (early.length) console.log(`· ${notHereYet(early.length)}: ${early.join(", ")}`);
      const collisions = topicCollisions(store.told());
      // ledger≠records: when the partition this store IS has a change ledger, its records must be
      // exactly what the ledger implies (nuryel.replay/1). No ledger, nothing to check.
      const own = partitionOf(store);
      // An overlay-homed partition on a machine without the overlay (public CI): the ledger is
      // out of reach, not divergent. Say so; an unreadable policy still refuses in stateHomeFor.
      const ledgerUnreachable = !store.memoryPolicyProblem && store.memoryPolicy.home === "overlay" && (!store.hasPrivate || !store.privateDir);
      if (ledgerUnreachable) console.log(`· ledger replay not checked: the memory policy homes ${scopePath(own)} in the overlay, and no overlay is configured on this machine.`);
      const replay = !ledgerUnreachable && existsSync(ledgerFile(stateHomeFor(store, own).hunchDir, own)) ? verifyReplay(store, own) : null;
      const replayFailing = replay ? replay.divergences.filter((d) => d.kind !== "legacy-drift") : [];
      const replayCount = replay && !replay.ok ? Math.max(1, replayFailing.length) : 0;
      const noGraph = store.graphMissing();
      if (noGraph) console.log(`· ${noGraph}`);
      if (!findings.length && collisions.size === 0 && !replayCount) {
        console.log(`✓ No drift — memory is in sync with the code/docs.${replay ? ` Replay OK: ${scopePath(own)} ledger head ${replay.ledger.head_seq}, ${replay.records.verified + replay.records.verified_by_idempotency} record(s) verified.` : ""}`);
        return;
      }
      for (const line of driftLines(findings)) console.log(line);
      for (const [topic, decs] of collisions) console.log(`· [topic-collision] "${topic}" has ${decs.length} live decisions: ${decs.map((d) => d.id).join(", ")} — run \`hunch reconcile-topics\``);
      for (const d of replay?.divergences ?? []) console.log(`· [replay-${d.kind}] ${d.record_id} — ${d.detail}`);
      if (replayCount && !replayFailing.length) console.log(`· [replay-fingerprint] ${scopePath(own)}: ledger fold ${replay!.replay_hash} ≠ stored ${replay!.stored_hash}`);
      const anchor = findings.filter((f) => f.kind === "anchor-stale" || f.kind === "doc-anchor-stale").length;
      const failing = findings.filter((f) => failOn.has(f.kind)).length;
      console.log(`\n${findings.length + replayCount} finding(s)${anchor ? `, ${anchor} doc≠graph (anchor-stale)` : ""}${collisions.size ? `, ${collisions.size} topic-collision(s)` : ""}${replayCount ? `, ${replayCount} ledger≠records (replay: hunch serve replay --root .)` : ""}${failing ? `, ${failing} failing by --fail-on (${[...failOn].join(", ")})` : ""}.`);
      if (anchor || collisions.size || replayCount || failing) process.exitCode = 1;
    } finally {
      store.close();
    }
  });

// ---- grounding (the committed grounding docs vs the PUBLIC graph) -------------
const GROUNDING_START = "<!-- HUNCH:START — auto-generated, do not edit by hand -->";
const GROUNDING_END = "<!-- HUNCH:END -->";
function groundingBlockContent(text: string): string | null {
  const i = text.indexOf(GROUNDING_START);
  const j = text.indexOf(GROUNDING_END);
  if (i === -1 || j === -1 || j < i) return null;
  return text.slice(i + GROUNDING_START.length, j).trim();
}

program
  .command("grounding")
  .description("Check that Hunch's note in the instruction files is up to date.")
  .option("--refresh", "regenerate the existing grounding docs from the public store (what the post-merge hook and the release remedy run)")
  .option("--force", "with --refresh: write even when that lowers the committed counts or replaces a block written by a newer Hunch template")
  .option("--json", "machine-readable verdicts")
  .option("--quiet", "print nothing on success")
  .action((opts: { refresh?: boolean; force?: boolean; json?: boolean; quiet?: boolean }) => {
    const root = findRoot();
    if (opts.refresh && process.env.HUNCH_SYNC) {
      try {
        const store = new HunchStore(hunchPaths(root));
        try {
          const back = moveCameBack(store, root);
          if (back?.did) pumpMemoryHomes(store, root, ["private"], "hunch: take back what an older branch brought");
          for (const line of [back?.did, back?.needs]) if (line) console.log(`🧠 hunch: ${line}`);
        } finally { store.close(); }
      } catch { /* hunch sync tries again and says why */ }
    }
    // next-commit (#729): a hook never rewrites grounding docs (the post-merge hook runs this
    // with HUNCH_SYNC=1); a hand-typed `hunch grounding --refresh` still does.
    if (opts.refresh && process.env.HUNCH_SYNC && inNextCommitMode(hunchPaths(root).hunch)) return;
    if (opts.force && !opts.refresh) console.error("hunch grounding: --force only applies with --refresh; checking without re-rendering.");
    // PUBLIC-ONLY by construction, exactly as the release gate and the freshness test
    // read it: HUNCH_PRIVATE_DIR at an empty overlay beats .hunch/local.json and the
    // shared pointer, so a dev machine with an overlay attached can never write union
    // counts into a committed public doc.
    const emptyPrivate = mkdtempSync(join(tmpdir(), "hunch-grounding-public-"));
    const prior = process.env.HUNCH_PRIVATE_DIR;
    process.env.HUNCH_PRIVATE_DIR = emptyPrivate;
    const store = new HunchStore(hunchPaths(root));
    try {
      const verdicts = GROUNDING_DOC_PATHS.map((rel) => {
        const file = join(root, ...rel.split("/"));
        if (!existsSync(file)) return { doc: rel, verdict: { kind: "absent" as const } };
        const committed = groundingBlockContent(readFileSync(file, "utf8"));
        if (committed === null && rel === "CLAUDE.md" && claudeImportsAgents(root)) return { doc: rel, verdict: { kind: "absent" as const } };
        if (committed === null) return { doc: rel, verdict: { kind: "diverged" as const, reason: "no managed HUNCH block" } };
        // Stamp-driven: expected block in the variant the committed one was written in.
        const rendered = renderHunchSectionAs(store, root, groundingVariant(committed));
        const generated = groundingBlockContent(rendered) ?? rendered.trim();
        return { doc: rel, verdict: classifyGroundingBlock(committed, generated) };
      });
      const skippedAhead: string[] = [];
      const refreshed = opts.refresh ? refreshExistingGrounding(root, store, { force: opts.force, exact: true, skipped: skippedAhead }) : [];
      const skipNotice = takeGroundingSkipNotice();
      if (skipNotice && !opts.quiet) console.error(`hunch ${skipNotice}`);
      if (opts.refresh && groundingRefreshSuppressed(root)) {
        console.error("hunch grounding: skipped --refresh — this is a linked git worktree with an untracked .hunch/ (its local graph is a partial slice, #727); refresh from the main checkout.");
      }
      // `newer` (a block from a newer Hunch template) is reported, never failing.
      const failing = verdicts.filter((v) => v.verdict.kind === "ahead" || v.verdict.kind === "diverged");
      const lagging = verdicts.filter((v) => v.verdict.kind === "lagging");
      if (opts.json) {
        console.log(JSON.stringify({ docs: verdicts, refreshed, ...(opts.refresh ? { kept: skippedAhead } : {}), ok: opts.refresh ? true : failing.length === 0 }, null, 2));
      } else if (opts.refresh) {
        if (!opts.quiet) console.log(refreshed.length ? `grounding refreshed: ${refreshed.join(", ")}` : skippedAhead.length ? `grounding not refreshed: kept ${skippedAhead.join(", ")} (the committed counts are higher than this checkout's)` : "grounding already fresh — nothing to regenerate");
      } else {
        for (const v of verdicts) {
          if (v.verdict.kind === "absent") continue;
          if (v.verdict.kind === "fresh" && opts.quiet) continue;
          console.log(`${v.verdict.kind === "fresh" ? "✓" : v.verdict.kind === "lagging" || v.verdict.kind === "newer" ? "·" : "✗"} ${describeGroundingFreshness(v.doc, v.verdict)}`);
        }
        if (!opts.quiet && !failing.length) {
          const newer = verdicts.filter((v) => v.verdict.kind === "newer");
          console.log(lagging.length
            ? `\n${lagging.length} doc(s) lag a merge — transient; the next capture commit or \`hunch grounding --refresh\` heals it.`
            : newer.length
              ? `\n${newer.length} doc(s) written by a newer Hunch — kept as written; upgrade Hunch if a newer release exists, or run \`hunch grounding --refresh --force\` to re-render with this version (this replaces a newer teammate's block, so prefer upgrading when one exists).`
              : "✓ grounding docs are fresh.");
        }
      }
      if (!opts.refresh && failing.length) process.exitCode = 1;
    } finally {
      store.close();
      process.env.HUNCH_PRIVATE_DIR = prior;
      if (prior === undefined) delete process.env.HUNCH_PRIVATE_DIR;
      rmSync(emptyPrivate, { recursive: true, force: true });
    }
  });

// ---- findings (the open-observations ledger) --------------------------------
program
  .command("findings")
  .description("List known gaps that have no fix yet.")
  .argument("[scope]", "a path, glob, or symbol (e.g. src/procs/** or dbo.GetOrders); omit for all")
  .option("--all", "include resolved/stale findings (the full history)")
  .action((scope: string | undefined, opts: { all?: boolean }) => {
    const { store } = storeFor();
    try {
      const live = (f: Finding): boolean => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled";
      const list = (scope ? store.liveFindingsFor(scope) : store.allRecs("findings").filter(opts.all ? () => true : live))
        .filter(opts.all ? () => true : live);
      if (!list.length) {
        console.log(`No ${opts.all ? "" : "live "}findings${scope ? ` for "${scope}"` : ""}. Record one after an audit: /audit (or hunch_record_finding via MCP).`);
        return;
      }
      for (const f of list) {
        const links = [f.violates_constraint ? `violates ${f.violates_constraint}` : "", f.method ? `re-verify via ${f.method}` : "", f.resolved_commit ? `fixed in ${f.resolved_commit.slice(0, 9)}` : ""].filter(Boolean).join(" · ");
        console.log(`• [${f.triage}/${f.severity}] ${f.title} (${f.id}, observed ${f.observed_at.slice(0, 10)}${isPrivateHere(store, f.id) ? ", private" : ""})`);
        console.log(`    ${f.observation}`);
        console.log(`    concerns: ${[...f.affected_files, ...f.affected_symbols].join(", ") || "(unscoped)"}${links ? `\n    ${links}` : ""}`);
      }
      console.log(`\n${list.length} finding(s).`);
    } finally {
      store.close();
    }
  });

// ---- path (shortest dependency chain) --------------------------------------
program
  .command("path")
  .description("Show the shortest way one part of the code reaches another.")
  .argument("<from>", "symbol id/name or file path")
  .argument("<to>", "symbol id/name or file path")
  .option("--max-depth <n>", "maximum hops to search", "8")
  .action((from: string, to: string, opts: { maxDepth: string }) => {
    const { store, root } = storeFor();
    try {
      store.reindexIfMoved(); // reflect out-of-band JSON edits before walking the graph
      const A = store.resolveNodeIds(from);
      const B = store.resolveNodeIds(to);
      if (!A.length) return fail(store.graphMissing() ?? `"${from}" resolves to no indexed symbol/component (run \`hunch index\`?).`);
      if (!B.length) return fail(`"${to}" resolves to no indexed symbol/component.`);
      let best: Array<{ id: string; via: string }> | null = null;
      for (const a of A.slice(0, 4)) {
        for (const b of B.slice(0, 4)) {
          const p = store.shortestPath(a, b, Number(opts.maxDepth) || 8);
          if (p && (!best || p.length < best.length)) best = p;
        }
      }
      if (!best) {
        console.log(`No path between "${from}" and "${to}" within ${opts.maxDepth} hop(s).`);
        process.exitCode = 1;
        return;
      }
      const last = best.length - 1;
      console.log(`${last} hop(s):`);
      best.forEach((n, i) => console.log(`  ${i === 0 ? "┌" : i === last ? "└" : "├"} ${n.via}${n.via === n.id ? "" : `  (${n.id})`}`));
    } finally {
      store.close();
    }
  });

// ---- structure (graph-served orientation — the anti-grep) -------------------
program
  .command("structure")
  .description("Show the shape of the project, a folder, a file or a function.")
  .argument("[target]", "a directory, file path, or exact symbol name (omit for the repo map)")
  .action((target: string | undefined) => {
    const { store } = storeFor();
    try {
      store.reindexIfMoved(); // reflect out-of-band JSON edits before reading the graph
      console.log(formatStructure(store.structure(target), store.graphMissing()));
    } finally {
      store.close();
    }
  });

// ---- impact (PR impact — read-only, advisory) ------------------------------
program
  .command("impact")
  .description("Show what a branch touches: dependent files, rules and decisions.")
  .argument("[base]", "diff against this base ref (e.g. origin/main) for a branch/PR")
  .option("--commit <sha>", "impact of a single commit")
  .option("--working", "impact all working-tree edits vs HEAD (staged, unstaged, and untracked files)")
  .action((base: string | undefined, opts: { commit?: string; working?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if ((base && opts.commit) || (opts.working && (base || opts.commit))) return fail("Pass exactly one of [base] / --commit / --working (or omit all for staged changes).");
      if (base && !revExists(base, root)) return fail(`base ref "${base}" does not resolve.`);
      if (opts.commit && !revExists(opts.commit, root)) return fail(`commit "${opts.commit}" does not resolve.`);
      store.reindexIfMoved(); // reflect out-of-band JSON edits before reading the graph
      const { files, gate } = readGate({ commit: opts.commit, base, working: opts.working }, root);
      const scope = opts.commit ? `commit ${opts.commit}` : base ? `${base}..HEAD` : opts.working ? "working changes" : "staged changes";
      if (!files.length) {
        console.log(`No changed files in ${scope}.`);
        return;
      }
      console.log(withGraphNote(store.graphMissing(), renderImpact(store.prImpact(files, gate.diff, gate), scope)));
    } finally {
      store.close();
    }
  });

// ---- wiki (generated component wiki — a derived VIEW of the graph) ----------
program
  .command("wiki")
  .description("Write a small wiki from the memory.")
  .option("--dir <dir>", "output directory (default: wiki/, or the manifest's dir once adopted)")
  .option("--heal", "regenerate only new/stale pages (manifest hash mismatch) and remove orphans")
  .option("--check", "report stale pages and exit non-zero (CI gate); writes nothing")
  .option("--no-llm", "skip LLM prose; deterministic template pages only")
  .option("--prose-heal", "also LLM-rewrite each adopted copy's reconciled overview (subscription; the deterministic corrections always remain)")
  .option("--private", "render the FULL graph (private overlay included) and write the wiki into the OVERLAY repo — nothing lands in this repo")
  .option("--private-prose", "opt in to LLM prose for a PRIVATE-split overlay wiki — this SENDS overlay records (decision text, private constraints, private bug root causes) to the configured provider. Off by default.")
  .action(async (opts: { dir?: string; heal?: boolean; check?: boolean; llm?: boolean; proseHeal?: boolean; private?: boolean; privateProse?: boolean }) => {
    const { store, root } = storeFor();
    try {
      store.reindexIfMoved(); // reflect out-of-band JSON edits before reading the graph
      // The home pairs source with destination: overlay-inclusive reads may only
      // ever land in the overlay repo (a committed public page is a leak surface).
      const home = opts.private ? privateHome(store, opts.dir) : publicHome(root, opts.dir);
      if (!home) return fail("no private overlay configured — run `hunch private` (or `hunch shared`) first.");
      // A union-fed wiki must never land inside the public work tree: refuse the
      // degenerate overlay layout where the overlay's parent IS this repo's root.
      if (home.kind === "private" && resolve(home.pagesRoot) === resolve(root)) {
        return fail("the private overlay resolves directly under this repo's root — a private wiki here would land in the committed tree. Point the overlay at its own directory (e.g. .hunch-private/.hunch) and re-run.");
      }
      if (home.kind === "private" && !opts.check && store.workingPrivately) return fail(SEEN_BY_ALL);
      const manifest = readWikiManifestAt(home.manifestPath);
      // A wiki lives where its manifest says; a different --dir would strand the
      // old directory (its pages aren't orphans — their components are live).
      if (manifest && opts.dir && manifest.dir !== opts.dir) {
        return fail(`wiki already adopted at "${manifest.dir}/" — omit --dir (or delete ${manifest.dir}/ and the wiki manifest first, then re-run with --dir ${opts.dir}).`);
      }
      // CI-safe: checking a repo that never adopted a wiki is a no-op, not a failure.
      if (opts.check && !manifest) {
        console.log("✓ No wiki adopted here (no wiki manifest) — nothing to check.");
        return;
      }
      // The manifest travels with the shared memory, the pages don't: they are made on each machine.
      if (opts.check && !wikiIsHere(home, manifest)) {
        console.log("✓ The wiki pages were made on another machine and are not on this one. Make them here: hunch wiki --private");
        return;
      }
      const status = wikiStatus(store, home, root);
      const healHint = `hunch wiki --heal${home.kind === "private" ? " --private" : ""}`;

      if (opts.check) {
        const stale = status.entries.filter((e) => e.state !== "fresh");
        const staleAdoptions = status.adoptions.filter((a) => a.state !== "fresh");
        const specsStale = status.specs.state !== "fresh";
        const indexStale = status.index.state !== "fresh";
        const orphanCount = status.orphans.length + status.adoptionOrphans.length;
        if (!stale.length && !staleAdoptions.length && !specsStale && !indexStale && !orphanCount) {
          console.log(`✓ Wiki is fresh — ${status.entries.length + status.adoptions.length + 2} page(s) match the graph and the doc ledger.`);
          return;
        }
        for (const e of stale) console.log(`· ${e.page} — ${e.state === "new" ? "no page generated yet" : e.reason}`);
        for (const a of staleAdoptions) console.log(`· ${a.page} — ${a.state === "new" ? `stale doc "${a.doc.rel}" awaits adoption` : `adopted copy of "${a.doc.rel}" out of date`}`);
        if (specsStale) console.log(`· ${status.specs.page} — the repo's doc freshness snapshot changed`);
        if (indexStale) console.log(`· ${status.index.page} — the index's inputs moved`);
        for (const p of status.adoptionOrphans) console.log(`· ${p} — original healed or removed; copy retires`);
        for (const p of status.orphans) console.log(`· ${p} — no current artifact claims this page`);
        console.log(`\n${stale.length + staleAdoptions.length + (specsStale ? 1 : 0) + (indexStale ? 1 : 0) + orphanCount} stale page(s) — run \`${healHint}\`.`);
        process.exitCode = 1;
        return;
      }

      // An empty graph still needs --heal reachable for orphan/adoption cleanup —
      // only a plain generate demands components (a broken drift↔heal loop
      // otherwise: drift says "remove with --heal", --heal refuses to run).
      if (!status.entries.length && !opts.heal) return fail("no active components in the graph — run `hunch index` first.");

      // Prose is optional garnish on the deterministic skeleton: configured LLM
      // provider only (same guards as synthesis), feature-detected, and any failure degrades
      // to a template page — generation never depends on a model being present.
      if (opts.proseHeal && opts.llm === false) return fail("--prose-heal needs the LLM — drop --no-llm.");
      let prose: ((pack: WikiPack, excerpts: string) => Promise<string | null>) | undefined;
      let adoptionProse: ((doc: Parameters<typeof adoptProsePrompt>[0], content: string) => Promise<string | null>) | undefined;
      // A PRIVATE-SPLIT overlay's packs carry the full union (source: "all") — overlay
      // decision context/rationale/rejected alternatives, private constraint statements,
      // private bug root causes. Sending that to an external subscription CLI would
      // silently break the storage-private promise every other path here enforces
      // (public-only CI comments, public-only grounding, public-only wiki manifests), in
      // the very command documented as the way to build the private wiki. So prose is OFF
      // by default for that home and needs an explicit --private-prose. A SHARED overlay
      // is deliberately excluded: there the team already routes captures through the
      // configured provider by recorded policy.
      const privateSplit = home.kind === "private" && store.mode === "private";
      const proseBlockedForPrivacy = privateSplit && !opts.privateProse;
      if (opts.llm !== false && proseBlockedForPrivacy) {
        console.log("Private overlay: LLM prose is OFF (pages would send overlay records to the configured provider). Deterministic template pages; pass --private-prose to opt in.");
      }
      if (opts.llm !== false && !proseBlockedForPrivacy) {
        const provider = await selectProvider({ root });
        if (provider.draftProse) {
          console.log(`Prose via ${provider.name}; the drift-bearing skeleton stays deterministic.`);
          prose = (pack, excerpts) => provider.draftProse!(wikiPrompt(pack, excerpts));
          if (opts.proseHeal) adoptionProse = (doc, content) => provider.draftProse!(adoptProsePrompt(doc, content, status.decisions));
        } else {
          console.log(`No LLM synthesis provider available — deterministic template pages${opts.proseHeal ? " (prose-heal skipped)" : ""}.`);
        }
      }

      const res = await generateWiki(store, root, home, {
        now: new Date().toISOString(),
        only: opts.heal ? "stale" : "all",
        prose,
        adoptionProse,
        log: (l) => console.log(l),
      });
      if (!res.written.length && !res.removed.length) {
        console.log(`✓ Nothing to regenerate — ${res.unchanged} page(s) already fresh.`);
        return;
      }
      const dest = home.kind === "private" ? `${join(home.pagesRoot, home.dir)} (private overlay repo — NOT committed here, and not sent to teammates; each makes their own)` : `${home.dir}/`;
      console.log(
        `\n✓ ${res.written.length} page(s) written${res.removed.length ? `, ${res.removed.length} orphan(s) removed` : ""}${res.unchanged ? `, ${res.unchanged} fresh page(s) untouched` : ""} → ${dest}`,
      );
      // Committed grounding docs advertise the PUBLIC wiki only — they must not
      // reveal that (or what) a private overlay wiki exists.
      if (home.kind === "public") refreshExistingGrounding(root, store, { asked: true });
    } finally {
      store.close();
    }
  });

// ---- now (the hot view: recent activity + roadmap) --------------------------
program
  .command("now")
  .description("Show the latest decisions and what is planned.")
  .option("--private", "include the private overlay (union) — local terminal output only")
  .option("--recent <n>", "how many recent decisions to show", "10")
  .action((opts: { private?: boolean; recent: string }) => {
    const { store } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("no private overlay configured — run `hunch private` (or `hunch shared`) first.");
      const decisions = store.told(opts.private ? store.allRecs("decisions") : store.inUseRecs("decisions"));
      const { recent, roadmap, pendingReview } = nowData(decisions, Number(opts.recent) || 10);
      console.log(`🔥 Recent (${recent.length})${opts.private || store.memoryOverlayDir ? " — kept outside this repository; do not paste publicly" : ""}:`);
      const by = new Map(decisions.map((d) => [d.id, standing(d)]));
      for (const r of recent) console.log(`  ${r.date}  [${by.get(r.id) ?? r.status}] ${r.title}  (${r.id}${r.topic ? `, ${r.topic}` : ""})`);
      console.log(`\n🗺 Roadmap — live proposed decisions (${roadmap.length}):`);
      if (!roadmap.length) console.log("  (empty — record what's next as a PROPOSED decision via /capture and it appears here)");
      for (const r of roadmap) console.log(`  • ${r.title}  (${r.id}${r.topic ? `, ${r.topic}` : ""}, since ${r.date})${r.unconfirmed ? `\n      ${unconfirmedRoadmapMarker(r, { private: !!store.getPrivateRec("decisions", r.id) })}` : ""}\n      ${r.note}`);
      const unlisted = opts.private ? 0 : store.recs("decisions").length - decisions.length;
      if (unlisted > 0) console.log(`\n  (${unlisted} private decision(s) not listed: hunch now --private)`);
      if (pendingReview > 0) console.log(`\n  (${pendingReview} legacy un-vouched draft(s) — \`hunch adopt-drafts\` to auto-trust them as advisory)`);
      // Task-record ranking: evaluated automatically on every task write; the kill rule applies itself.
      try {
        const ranking = resolveTaskRankingMode(store.publicRoot, store);
        if (ranking.cache?.report?.split.evaluated || ranking.source === "override") console.log(`\n📊 ${rankingStatusLine(ranking)}`);
      } catch { /* no task records or no cache dir: nothing to say */ }
      // Workspace ledger, from stored records only (no git) so the hot view stays fast.
      const ws = workspaceSummaryLine(opts.private ? store.allRecs("workspaces") : store.inUseRecs("workspaces"), workspacesConfig(readConfig(hunchPaths(store.publicRoot))));
      if (ws) console.log(`\n${ws}`);
    } finally {
      store.close();
    }
  });

// ---- heal: what `hunch drift` says, under its old name --------------------
program
  .command("heal", { hidden: true })
  .description("Now part of `hunch drift`, which says what to do about each finding.")
  .action(() => {
    const { store, root } = storeFor();
    try {
      const findings = computeDrift(store, root).findings;
      console.log(findings.length ? driftLines(findings).join("\n") : "✓ No drift to heal — memory matches the code and docs.");
      console.log(dim("\n`hunch heal` is now part of `hunch drift`."));
    } finally {
      store.close();
    }
  });

// ---- repair-ref (atomic decision reference correction) --------------------
program
  .command("repair-ref")
  .description("Correct one file path in a decision.")
  .argument("<decision>", "decision id containing the stale reference")
  .requiredOption("--from <path>", "exact stale path to replace")
  .requiredOption("--to <path>", "exact current path (use private:<path> for a private-overlay file)")
  .option("--private", "require the decision to be in the configured private overlay")
  .action((id: string, opts: { from: string; to: string; private?: boolean }) => {
    const { store, root } = storeFor();
    try {
      if (opts.from === opts.to) return fail("--from and --to must be different paths");
      if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
      // `getRec` is deliberately overlay-first. An explicit --private prevents a
      // same-id public record from being silently amended instead of private memory.
      const d = opts.private ? store.getPrivateRec("decisions", id) : store.getRec("decisions", id);
      if (!d) return fail(`decision "${id}" not found${opts.private ? " in the private overlay" : ""}`);
      const repaired = repairDecisionReference(d, opts.from, opts.to);
      if (!repaired) return fail(`decision "${id}" does not contain the exact reference "${opts.from}"`);
      const home = decisionMemoryHome(store, d.id);
      store.putWhereItLives("decisions", repaired.decision);
      store.reindex();
      pumpMemoryHome(store, root, home, `hunch: repair decision reference ${id}`);
      console.log(`✓ repaired ${id}: ${repaired.relatedFiles} related file reference(s) + ${repaired.evidence} provenance evidence reference(s).`);
      console.log(`  ${opts.from} → ${opts.to}`);
    } finally {
      store.close();
    }
  });

// ---- compact (bound Hunch growth) -----------------------------------------
program
  .command("compact")
  .description("Show old drafts that could be cleaned up.")
  .option("--apply", "reserved for a future tombstone-based GC transaction; currently refused")
  .option("--max-age <days>", "minimum age in days for stale-draft pruning", "180")
  .option("--min-confidence <n>", "confidence below which a draft is prunable", "0.35")
  .action((opts: { apply?: boolean; maxAge: string; minConfidence: string }) => {
    // Hunch publication is deliberately additive: an ordinary memory pump
    // refuses tracked deletions so a stale clone cannot erase team history.
    // Physically deleting here therefore strands `D .hunch/**` and wedges every
    // later auto-pump. Keep the useful deterministic preview, but fail before
    // opening or mutating the store until compaction has an explicit replicated
    // tombstone/GC protocol with its own authorization and recovery tests.
    if (opts.apply) {
      return fail("compact --apply is disabled: physical deletion is incompatible with additive team-memory publication. Use the dry-run preview; tombstone-based GC is not implemented yet.");
    }
    const { store, root } = storeFor();
    const plan = planCompaction(
      { decisions: store.json.loadAll("decisions"), bugs: store.json.loadAll("bugs"), constraints: store.json.loadAll("constraints") },
      { now: Date.now(), maxAgeDays: Number(opts.maxAge), minConfidence: Number(opts.minConfidence) },
    );
    if (!plan.remove.length) {
      console.log(`✓ Nothing to compact (${plan.considered} record(s) considered; accepted/open/referenced records are always kept).`);
      store.close();
      return;
    }
    console.log(`${plan.remove.length} of ${plan.considered} record(s) would be removed:\n`);
    for (const c of plan.remove) console.log(`  · [${c.kind}] ${c.id}  ${c.title}\n      ${c.reason}`);
    console.log("\nDry run only — physical deletion is disabled until Hunch has replicated tombstones. Accepted/human-confirmed, open bugs, constraints, and referenced records are never selected.");
    store.close();
  });

// ---- merge-driver (internal; git invokes this) ----------------------------
program
  .command("merge-driver")
  .description("Merge two versions of a record. Git runs this.")
  .argument("<base>", "%O — common ancestor")
  .argument("<ours>", "%A — current branch (also the OUTPUT file)")
  .argument("<theirs>", "%B — other branch")
  .argument("[path]", "%P — pathname being merged")
  .action((base: string, ours: string, theirs: string) => {
    const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");
    const res = mergeHunchJson(read(base), read(ours), read(theirs));
    if (!res.conflict) {
      writeFileSync(ours, res.text); // %A is the merge output git reads back
      return;
    }
    // Couldn't structurally merge (corrupt JSON / id-less / id divergence). Fall
    // back to git's own 3-way text merge so %A gets STANDARD conflict markers —
    // never silently leave `ours` and hide `theirs`. `git merge-file -p` prints the
    // marked result to stdout and exits non-zero when markers remain.
    const lf = (s: string) => s.replace(/\r\n/g, "\n"); // match the LF the structured path emits
    try {
      const merged = execFileSync("git", ["merge-file", "-p", "--diff3", "-L", "ours", "-L", "base", "-L", "theirs", ours, base, theirs], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      writeFileSync(ours, lf(merged)); // clean text merge → resolved
    } catch (e) {
      const err = e as { stdout?: string | Buffer; status?: number };
      const out = typeof err.stdout === "string" ? err.stdout : err.stdout?.toString();
      if (out != null) writeFileSync(ours, lf(out)); // marked result; else leave ours
      process.exitCode = 1; // conflict markers remain → block the commit for review
    }
  });

// ---- merge-driver-grounding (internal) -----------------------------------
program
  .command("merge-driver-grounding")
  .description("Merge two versions of Hunch's note in the instruction files. Git runs this.")
  .argument("<base>", "common ancestor (%O)")
  .argument("<ours>", "current branch version, and the output file (%A)")
  .argument("<theirs>", "other branch version (%B)")
  .argument("[path]", "pathname (%P)")
  .action((base: string, ours: string, theirs: string) => {
    const result = mergeGroundingFile(base, ours, theirs);
    if (result.write !== null) writeFileSync(ours, result.write);
    // A real conflict or a git error: leave it for a human.
    if (result.conflict) process.exitCode = 1;
  });

// ---- doctor ---------------------------------------------------------------
program
  .command("doctor")
  .description("Check the setup and say what is missing.")
  .option("--details", "print every check, not only what is wrong")
  .action(async (opts: { details?: boolean }) => {
    const doctorRoot = findRoot();
    if (isOptedOut(doctorRoot)) {
      console.log(`Hunch: not installed (opted out — ${OPT_OUT_FILE} is present).`);
      const left = planUninstall(doctorRoot).steps.filter((s) => s.kind === "edit" || s.kind === "delete");
      if (left.length) {
        console.log(`  ⚠ ${left.length} Hunch leftover(s) remain; \`hunch uninstall\` removes them:`);
        for (const s of left) console.log(`    - ${s.path}`);
      }
      console.log("  To use it again: hunch init");
      return;
    }
    const integrations = inspectIntegrations(doctorRoot);
    if (!integrations.harnesses.length && !hasMemory(doctorRoot) && !isSetUpHere(doctorRoot) && (!isGitRepo(doctorRoot) || Object.values(hookReport(doctorRoot)).every((h) => h.state === "missing"))) {
      const { store } = storeFor(), elsewhere = !!store.privateDir;
      store.close();
      if (!elsewhere) { console.log(`Hunch is not set up in ${doctorRoot}: hunch init does it. There is nothing more to check here.`); return; }
    }
    // `--details` prints every check as it goes; without it only what is wrong is kept, for one card at the end.
    const say = (line: string): void => { if (opts.details) console.log(line); };
    const wrong: Trouble[] = [], facts: string[] = [];
    const bad = (rank: Trouble["rank"], what: string, todo: string): void => { wrong.push({ rank, what, todo }); };
    say(formatIntegrationHealth(integrations));
    wrong.push(...assistantTroubles(doctorRoot, integrations));
    try {
      const { store: rulesStore } = storeFor();
      try { for (const p of pendingReplaces(rulesStore)) { bad(3, `Rule ${displayId(p.old)} was to be replaced by ${displayId(p.next)}, and both still count`, finishReplaceHint(p.old, p.next)); say(`WARN replace pending: ${displayId(p.old)} still active, superseded by ${displayId(p.next)}. Finish: ${finishReplaceHint(p.old, p.next)}`); } } finally { rulesStore.close(); }
    } catch { /* doctor must not fail on an unreadable store */ }
    // A pin npm cannot serve kills every npx launcher (hooks and MCP) before Hunch
    // runs, and the hosts report nothing. Name it here; bounded, offline-safe.
    const published = new Map<string, PublishedStatus>();
    for (const v of new Set([integrations.expectedVersion, ...integrations.pins.map(p => p.version)])) published.set(v, publishedStatus(v));
    const expectedUnpublished = published.get(integrations.expectedVersion) === "unpublished";
    for (const pin of integrations.pins) {
      if (published.get(pin.version) !== "unpublished") continue;
      say(`ERROR ${pin.file}: pins Hunch ${pin.version}, which npm cannot serve (ETARGET) — every hook run and MCP launch from this file fails before Hunch starts, silently. Run \`hunch integrations repair-pins\`${expectedUnpublished ? " once the release publishes" : ""}.`);
      bad(2, `${pin.file} asks for Hunch ${pin.version}, which can't be downloaded, so your assistant works without Hunch`, `hunch integrations repair-pins${expectedUnpublished ? ", once that version is out" : ""}`);
      process.exitCode = 1;
    }
    if (expectedUnpublished && integrations.pins.every(p => p.version !== integrations.expectedVersion)) {
      say(`note: package.json says ${integrations.expectedVersion}, which is not on npm yet; machine-local pins stay on the last published release until it is (then run \`hunch integrations repair-pins\`).`);
    }
    // A shared-memory or CLI-only checkout may intentionally have no local
    // assistant config. The explicit integrations check still fails that case.
    if (integrations.harnesses.length > 0 && integrationHealthFails(integrations)) process.exitCode = 1;
    const { store, root } = storeFor();
    say(`Hunch root: ${root}`);
    const work = workLine(store, root);
    if (work) say(work);
    const broken = brokenRecords(store);
    for (const b of broken) say(`memory:     ⚠ ${b.what}. ${b.todo}`);
    for (const b of broken.slice(0, 5)) bad(1, b.what, b.todo);
    if (broken.length > 5) bad(1, `${many(broken.length - 5, "more saved record")} can't be read`, "hunch doctor --details");
    const npmLine = npmMemoryLine(root);
    if (npmLine) {
      say(`npm:        ⚠ ${npmLine}.`);
      const [what, todo] = npmLine.split(/\. (?=Add )/);
      bad(3, what!, `${todo![0]!.toLowerCase()}${todo!.slice(1)}`);
    }
    say(`git repo:   ${isGitRepo(root) ? "yes" : "no"}  ${isGitRepo(root) ? headSha(root) ? `(HEAD ${headSha(root).slice(0, 8)})` : "(no commit yet)" : ""}`);
    // post-commit and post-merge are the two hooks every setup path installs; a repo
    // initialized before post-merge existed never got it and had no way to notice.
    // pre-commit is opt-out (--no-enforce), so its absence is informational only.
    let hooksOff = false;
    if (isGitRepo(root)) {
      const report = hookReport(root);
      const hooks = hookStatus(root);
      const missing = [report.postCommit.state === "missing" && "post-commit", report.postMerge.state === "missing" && "post-merge"].filter((h): h is string => !!h);
      // A block that is present but never runs (after an exec/exit, or inside a
      // hook manager's regenerated file — issue #311) is NOT installed.
      const unreachable = ([["post-commit", report.postCommit], ["post-merge", report.postMerge], ["pre-commit", report.preCommit], ["post-checkout", report.postCheckout]] as const)
        .filter(([, e]) => e.state === "unreachable");
      // Present where git runs it, but its command is not a Hunch launcher that
      // exists (hand-edited, or an absolute path gone after a reinstall) — issue #315.
      const stale = ([["post-commit", report.postCommit], ["post-merge", report.postMerge], ["pre-commit", report.preCommit], ["post-checkout", report.postCheckout]] as const)
        .filter(([, e]) => e.state === "stale");
      // A bare `hunch init` regenerates a stale post-commit without --private, so pointing at
      // it without naming the option would silently DOWNGRADE the install. It keeps the rest.
      const carried = [...new Set(stale.flatMap(([, e]) => e.flags ?? []))].filter((f) => f === "--private");
      const keep = carried.map((f) => (f === "--private" ? "--private-sync (or --shared-sync)" : "")).filter(Boolean);
      const staleKeep = carried.length
        ? ` — the stale block carried ${carried.join(", ")}${keep.length ? `: pass ${keep.join(", ")} or they are dropped` : ""}`
        : "";
      // `hunch index` only ever installs post-merge onto an existing
      // post-commit install (it never hooks an un-hooked repo — see the
      // hookReport(root).postCommit.state gate above) and never writes
      // into a manager-owned hook — so the fix hint must not point there when
      // post-commit itself is missing or a hook manager is in play.
      const managedMissing = [report.postCommit, report.postMerge].find((e) => e.state === "missing" && e.manager !== "none");
      const fix = managedMissing
        ? `${managedMissing.manager === "exec-exit" ? "the existing hook exits before an appended block would run" : managedMissing.manager === "not-shell" ? "the existing hook is not a shell script" : `a hook manager (${managedMissing.manager}) owns these hooks`}; run \`hunch init\` to print the snippet to add to ${rel(root, managedMissing.path)}`
        : !hooks.postCommit ? "run `hunch init` for the full setup" : "run `hunch index` to install it";
      const problems = [
        missing.length ? `⚠ missing ${missing.join(", ")} — ${fix}` : "",
        unreachable.length ? `⚠ installed but unreachable: ${unreachable.map(([n]) => n).join(", ")} — ${unreachable.some(([, e]) => e.manager === "not-shell") ? "Hunch's shell lines sit in a hook that is not a shell script and break it; run \`hunch init\` to take them out" : "never runs; run \`hunch init\` to print the snippet for your hook manager"}` : "",
        stale.length ? `⚠ stale: ${stale.map(([n]) => n).join(", ")} — the hook's command is not a working Hunch launcher; run \`hunch init\` to regenerate it${staleKeep}` : "",
      ].filter(Boolean);
      say(`hooks:      ${problems.length
        ? problems.join("\n            ")
        : `post-commit, post-merge installed${hooks.preCommit ? " (+ pre-commit)" : ""}`}`);
      // A project that gets Hunch from the plugin alone has no Git hooks of its own, and needs none.
      const off = [...(integrations.harnesses.length ? missing : []), ...unreachable.map(([n]) => n), ...stale.map(([n]) => n)];
      if (off.length && !off.includes("pre-commit") && readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && preCommitFoldMissing(root)) off.push("pre-commit");
      hooksOff = off.length > 0;
      if (off.length) bad(2, `Hunch's Git ${off.length === 1 ? "hook doesn't" : "hooks don't"} run at your commits: ${off.join(", ")}`, managedMissing || unreachable.length ? "hunch init, and add the lines it prints" : `hunch init${keep.length ? " --private-sync" : ""}`);
      for (const [name, e] of unreachable) {
        say(dim(`            ↳ ${name}: ${e.reason ?? "the block sits where git never reaches it"} (${rel(root, e.path)})`));
      }
      for (const [name, e] of stale) {
        say(dim(`            ↳ ${name}: ${e.reason ?? "the block's command is not a Hunch launcher"} (${rel(root, e.path)})`));
      }
      // Where the live hooks point — informational (a hook may legitimately run
      // another install), but the fastest way to spot a stale/foreign launcher.
      for (const line of hookInvocationLines(report, resolveInvocation().shell)) say(dim(`            ↳ ${line}`));
      // Workspace ledger: what this machine is called, whether its record is in memory,
      // and whether the checkout hook that keeps it fresh is installed.
      try {
        const machine = loadOrCreateMachine();
        const stored = store.recs("workspaces").find((r) => r.machine.id === machine.id);
        const others = store.recs("workspaces").filter((r) => r.machine.id !== machine.id).length;
        const leak = labelLeaksIdentity(machine.label);
        if (leak && stored) bad(4, `The shared memory shows this computer under your own ${leak === "hostname" ? "computer name" : "user name"} (${machine.label})`, "hunch workspaces label <another name>");
        say(`workspaces: this machine is ${machine.label}${leak ? ` (⚠ label equals the ${leak})` : ""} · record in memory: ${stored ? `yes (${stored.observed_at})` : "no"} · ${others} other machine(s)` +
          `${hooks.postCheckout ? " · post-checkout hook installed" : report.postCheckout.state === "unreachable" ? " · ⚠ post-checkout hook unreachable" : report.postCheckout.state === "stale" ? " · ⚠ post-checkout hook stale" : hooks.postCommit ? " · post-checkout hook not installed (`hunch index` adds it)" : ""}`);
      } catch { /* no machine file writable: nothing to report */ }
    }
    // In unified mode the public .hunch directory is only a routing shell.
    // Report the same effective manifest that `hunch migrate` reads and stamps,
    // or every healthy code-only team clone looks permanently out of date.
    const manifestPaths = store.unified && store.privateDir
      ? hunchPathsForDir(store.privateDir)
      : hunchPaths(root);
    const onDisk = readManifest(manifestPaths).schema_version;
    const schemaNote = onDisk === SCHEMA_VERSION ? "" : onDisk > SCHEMA_VERSION ? `  ⚠ newer than this Hunch (v${SCHEMA_VERSION}) — upgrade hunch` : `  ⚠ run \`hunch migrate\``;
    say(`schema:     v${onDisk} (hunch v${SCHEMA_VERSION})${schemaNote}`);
    if (onDisk !== SCHEMA_VERSION) onDisk > SCHEMA_VERSION ? bad(1, "The memory was written by a newer Hunch than this one", "hunch update") : bad(2, "The memory is still in an older format", "hunch migrate");
    const resolution = await resolveSynthesisProvider({ root });
    const provider = resolution.provider;
    say(`synthesis:  ${provider.name} (${resolution.source})`);
    // Synthesis uses the user's SUBSCRIPTION via a coding-assistant CLI or a
    // configured local/self-hosted endpoint. Public remotes require the named
    // metered opt-in. Surface which one — or what's missing (issue #9:
    // openai-compat has no `subscription` and must not fall through to the
    // "no assistant CLI found" branch).
    for (const line of synthesisStatusLines(resolution, process.env)) say(line);
    const ctxWarning = await maybeWarnOllamaContext(provider.name, process.env);
    if (ctxWarning !== null) say(ctxWarning);
    // The native addons load on first PARSE, not at import, so no other command
    // that merely starts up proves the parser works. Doctor is the one place
    // that should pay the ~1.5s load: without this line a broken parser (an
    // unwritable TMPDIR, a missing or wrong-arch prebuild, an addon preloaded
    // past the isolation guard) is invisible until an index run refuses.
    try {
      loadNativeTreeSitter();
      assertParserReads(store, root);
      say(`parser:     native tree-sitter addons load`);
    } catch (e) {
      say(`parser:     ⛔ ${(e as Error).message}`);
      bad(2, `Your code can't be read, so Hunch doesn't see what depends on what: ${(e as Error).message.split("\n")[0]}`, "put that right, then hunch index");
      say(dim(`            \`hunch index\` refuses rather than replacing the graph after a parser failure`));
      process.exitCode = 1;
    }
    const c = store.reindex().counts;
    say(`hunch:      ${c.symbols} symbols, ${c.edges} edges, ${c.components} components, ${c.decisions} decisions, ${c.bugs} bugs, ${c.constraints} constraints`);
    const noGraph = store.graphMissing();
    if (noGraph) {
      say(`code graph: ⚠ ${noGraph}`);
      bad(3, noGraph.replace(/ Run `hunch index`.*$/, ""), "hunch index");
    }
    try {
      const policies = new ConstitutionService(store, root).list();
      const active = policies.filter((p) => p.state === "active_advisory" || p.state === "active_blocking").length;
      const proposed = policies.filter((p) => p.state === "proposed").length;
      say(`constitution: ${policies.length} policies (${active} active, ${proposed} proposed)`);
    } catch (e) {
      say(`constitution: ⛔ ${(e as Error).message}`);
      bad(1, `The policies can't be read: ${(e as Error).message.split("\n")[0]}`, "correct or remove that file");
      process.exitCode = 1;
    }
    // Overlay status speaks the TRUE mode, and a dead pointer is a loud finding, not a
    // silent empty store: the JSON reader degrades to [] when the target dir is missing,
    // so this is the one place the loss is visible.
    if (store.privateDir && !existsSync(store.privateDir)) {
      bad(1, `The folder that holds ${store.mode === "shared" ? "your team's" : "your private"} memory is gone, so none of it is read: ${store.privateDir}`, `hunch ${store.mode === "shared" ? "shared" : "private"} --repo <its address>, or put the folder back`);
      say(`overlay:    ⛔ POINTER IS DEAD → ${store.privateDir} does not exist — shared/private memory is NOT being read.`);
      say(`            fix: re-run \`hunch ${store.mode === "shared" ? "shared" : "private"} --repo <url>\` (or restore the directory); the pointer lives in .hunch/local.json / the git common dir`);
    } else if (store.privateDir) {
      say(store.mode === "shared"
        ? `shared:     on → ${store.privateDir} (UNIFIED — every capture routes here; one source of truth across branches, worktrees, teammates, agents; source: ${store.overlaySource})`
        : `private:    on → ${store.privateDir} (local overlay — unioned into queries; never committed or posted publicly; source: ${store.overlaySource})`);
      const waiting = unpushedLine(store);
      if (waiting) {
        say(`            ⚠ ${waiting}`);
        const n = unpushedMemory(store.privateDir), replaced = replacedHistoryNote(store.privateDir, store.mode);
        bad(replaced ? 1 : 3, replaced ? replaced.replace(/ Ask the team[^]*$/, "") : `${many(n, "saved change")} ${n === 1 ? "is" : "are"} only on this computer`, replaced ? "ask your team whether it was meant; hunch doctor --details has the commands for both answers" : "hunch sync");
      }
    } else {
      const team = readTeamConfig(root);
      if (team) bad(1, `This project's shared memory (${team.shared_repo}) isn't connected on this computer, so none of it is read`, isTeamStoreTrusted(root, team) ? "hunch init" : "if it is your team's: hunch shared --trust");
      say(team
        ? `overlay:    off, but .hunch/team.json advertises the team store (${team.shared_repo}) — ${isTeamStoreTrusted(root, team) ? "run \`hunch init\` to auto-connect" : "if it is your team's store, run \`hunch shared --trust\` to connect"}`
        : dim(`private:    off — run \`hunch shared\` (or \`hunch private\`) to use one overlay repo across teammates/worktrees (or set HUNCH_PRIVATE_DIR)`));
      const ignored = memoryIgnoreRule(root);
      if (ignored) {
        say(`memory:     ⚠ ${describeMemoryIgnoreRule(ignored)}`);
        bad(2, `Git ignores the memory (.hunch/), so only this computer has it`, `remove line ${ignored.line} (${ignored.pattern}) from ${ignored.source}`);
      }
    }
    // Memory home policy (dec_66636a2b1b): a policy that refuses every capture, or that
    // needs a newer Hunch, fails doctor; the machine profile's part is reported beside it.
    const rawPolicy = readConfig(hunchPaths(root)).memory;
    const policyProblem = memoryPolicyProblem(hunchPaths(root));
    if (policyProblem) {
      say(unreadablePolicyLine(policyProblem));
      bad(1, `Nothing can be saved: ${policyProblem}`, "correct .hunch/config.json");
      process.exitCode = 1;
    } else if (rawPolicy) {
      say(store.memoryPolicy.home === "overlay"
        ? `memory policy: home=overlay; public kinds: ${[...store.memoryPolicy.publicKinds].join(", ")}`
        : "memory policy: home=repo");
      if (store.memoryPolicy.unknownKinds.length) bad(4, `.hunch/config.json names kinds of memory that don't exist: ${store.memoryPolicy.unknownKinds.join(", ")}`, "correct public_kinds there");
      if (store.memoryPolicy.unknownKinds.length) say(unknownPublicKindsWarning(store.memoryPolicy.unknownKinds));
      const notCommitted = policyNotCommitted(root);
      if (notCommitted) {
        say(describePolicyNotCommitted(notCommitted));
        bad(3, "Where memory is kept is set on this computer only: .hunch/config.json isn't committed", `git add ${notCommitted.reason === "ignored" ? "-f " : ""}.hunch/config.json, then commit it`);
      }
      if (store.memoryPolicy.home === "overlay" && !store.privateDir) {
        say(NO_OVERLAY_POLICY_LINE);
        if (!readTeamConfig(root)) bad(1, "This project keeps its memory in a private place that isn't connected on this computer, so nothing can be read from it or saved", "hunch private --repo <its address>, or hunch shared --repo <its address>");
        process.exitCode = 1;
      }
    }
    if (!policyProblem && store.mode === "private" && store.privateDir && store.memoryPolicy.home !== "overlay" && memoryIsUnpublished(root)) {
      bad(2, "This project was set up to publish no memory, but new records still land in its own .hunch/, which Git ignores", "hunch private --migrate, with the same folder or --repo as before");
      say("memory policy: ⚠ this repository was set up to publish no memory, but new records not marked private still land in its .hunch/, which git ignores, so nobody else gets them, and rule text can reach the committed AGENTS.md. Fix: run `hunch private --migrate` with the same directory or --repo as before; it moves them to the overlay and routes new ones there.");
    }
    // The team auto-commit policy (sync.ts publicCommitHold): silent at the default; a bad
    // value warns rather than fails, since it fails closed (holds every public commit).
    const autoCommitPolicy = readAutoCommitPolicy(hunchPaths(root).hunch);
    const said = savingStopped(hunchPaths(root)); // has its own line above and below
    for (const need of policyProblem ? [] : configNeeds(hunchPaths(root)).filter((n) => n !== said)) {
      const [what, todo] = need.split(/ To turn it on: /);
      bad(1, what!, todo ?? "correct .hunch/config.json");
    }
    if (autoCommitPolicy.kind === "invalid") say(`auto-commit: ⚠ ${autoCommitPolicy.problem} — public memory is never auto-committed until it is fixed`);
    else if (autoCommitPolicy.kind === "off") say("auto-commit: public memory is never auto-committed (.hunch/config.json \"auto_commit\": false)");
    else if (autoCommitPolicy.kind === "next-commit") {
      say("auto-commit: public memory is never committed by Hunch; the pre-commit hook stages it into your next commit (.hunch/config.json \"auto_commit\": \"next-commit\")");
      if (isGitRepo(root) && preCommitFoldMissing(root)) {
        if (!hooksOff && integrations.harnesses.length) bad(2, "New memory doesn't go along with your commits: the pre-commit hook lacks Hunch's lines", "hunch init");
        say("auto-commit: ⚠ the installed pre-commit hook has no fold-held line (or there is no pre-commit hook), so held .hunch/ records never reach your commits — run `hunch init` to install it");
      }
    }
    else if (autoCommitPolicy.kind === "milestones") say("auto-commit: public memory is committed once, when an operation is finished (.hunch/config.json \"auto_commit\": \"milestones\")");
    else if (autoCommitPolicy.kind === "branches") say(`auto-commit: public memory commits only on ${autoCommitPolicy.branches.length ? autoCommitPolicy.branches.join(", ") : "(no branch)"} (.hunch/config.json auto_commit.branches)`);
    if (isGitRepo(root)) {
      const advice = footprintAdvice(gitFootprint(root));
      if (advice) say(advice);
    }
    if (typeof rawPolicy?.min_version === "string" && isNewerVersion(rawPolicy.min_version, HUNCH_VERSION)) {
      bad(1, `This project needs Hunch ${rawPolicy.min_version} or newer, and this is ${HUNCH_VERSION}`, "hunch update");
      say(`memory policy: ⛔ requires Hunch ${rawPolicy.min_version} or newer (this is ${HUNCH_VERSION}) — upgrade Hunch`);
      process.exitCode = 1;
    }
    if (!store.privateDir) {
      // Profile entries that matched but were set aside (another origin, split overlays): say why.
      const { conflict } = resolveRepoProfile(root);
      if (conflict) {
        say(`memory profile: ⚠ ${conflict}`);
        bad(3, `This computer's own setting for the memory wasn't used: ${conflict}`, "hunch private or hunch shared, with the right place");
      }
    }
    if (store.overlaySource === "machine-profile" && store.privateDir) {
      say(`overlay: from this machine's profile → ${store.privateDir}; run hunch init to persist it in this checkout`);
    } else if (store.overlaySource === "local-config" && store.privateDir) {
      const profile = readRepoProfile(root);
      if (profile && !samePathLoose(store.privateDir, profile.privateDir)) {
        bad(3, `This copy reads its memory from ${store.privateDir}, and your other copies from ${profile.privateDir}`, `hunch ${store.mode === "shared" ? "shared" : "private"} <the right folder>`);
        say(`memory profile drift: checkout uses ${store.privateDir}, machine profile says ${profile.privateDir}; re-run hunch private/shared to update`);
      }
    }
    // Worktree posture: linked worktrees share ONE memory via the git common dir. Only
    // surfaced in a linked worktree (no noise in a normal single checkout), so a
    // "memory missing here" symptom has an obvious cause + fix.
    if (isLinkedWorktree(root)) {
      const common = gitCommonDir(root);
      const sharedPtr = !!common && existsSync(join(common, "hunch", "local.json"));
      say(store.privateDir
        ? `worktree:   linked — sharing the repo's memory${sharedPtr ? " via the git common dir" : ""}`
        : dim(`worktree:   linked, but no overlay resolved here — run \`hunch shared\` (or \`hunch private\`) once (any worktree) so all worktrees share it`));
    }
    // Removing a worktree destroys what only it holds: overlay-homed records stranded in
    // its .hunch/, and (on Windows) the TARGET of a junction git follows. Advisory only.
    try {
      const scan = findStrays(store, root);
      const byCheckout = new Map<string, number>();
      for (const s of scan.strays) byCheckout.set(s.checkout, (byCheckout.get(s.checkout) ?? 0) + 1);
      for (const [checkout, count] of byCheckout) {
        const where = samePathLoose(checkout, root) ? "this checkout" : `worktree ${checkout}`;
        bad(2, `${many(count, "record")} in ${where} ${count === 1 ? "isn't" : "aren't"} in the memory everybody reads`, "hunch memory-policy strays --import");
        say(`strays:     ⚠ ${count} record(s) in ${where} not in the home — hunch memory-policy strays --import`);
      }
    } catch { /* a scan failure must not break doctor; `hunch memory-policy strays` reports it */ }
    for (const worktree of worktreePaths(root).slice(1)) {
      for (const link of outwardLinks(worktree)) {
        bad(4, `${link.path} is a link to a folder outside its worktree: removing the worktree could empty that folder`, `${unlinkHint(link.path)}, before you remove the worktree`);
        say(`worktree:   ⚠ ${link.path} links outside the worktree (→ ${link.target}); before git worktree remove: ${unlinkHint(link.path)} (removes the link, not the target)`);
      }
    }
    // Semantic search is opt-in and local. Report availability + coverage without
    // loading the model (selectEmbedder only probes; embeddingStats just counts rows).
    const emb = await selectEmbedder();
    if (emb) {
      const cov = store.embeddingStats(emb.id);
      const hint = cov.embedded === 0 ? "  ⚠ run `hunch embed`" : cov.embedded < cov.total ? "  ⚠ stale — re-run `hunch embed`" : "";
      say(`semantic:   ${emb.id} — ${cov.embedded}/${cov.total} docs embedded${hint}`);
    } else {
      say(dim(`semantic:   off (keyword search only) — enable: npm i -g @huggingface/transformers && hunch embed`));
    }
    // Windows: detect/heal the Claude Code ~/.claude.json drive-letter case-split
    // that silently hides the hunch_* MCP tools. No-op (silent) off Windows.
    // Memory drift: deterministic, advisory smoke detector for memory that has
    // fallen out of sync with the code/docs (dead file refs, dangling supersedes,
    // docs still marked "proposed"). Never blocks; never auto-fixes.
    const drift = computeDrift(store, root);
    if (drift.findings.length) {
      bad(3, `${many(drift.findings.length, "place")} where the memory and the code or documents no longer agree`, "hunch sync");
      say(`drift:      ⚠ ${drift.findings.length} finding(s) — memory may be out of sync with the code:`);
      for (const f of drift.findings.slice(0, 20)) say(`              · [${f.kind}] ${f.id} — ${f.detail}`);
      if (drift.findings.length > 20) say(dim(`              … and ${drift.findings.length - 20} more`));
    } else {
      say(`drift:      ✓ no stale refs, dangling supersedes, or stale "proposed" docs`);
    }
    reportClaudeConfigHeal((text) => { if (opts.details || /[✓⚠]/.test(text)) console.log(text); });
    if (!opts.details) {
      const kept = [c.decisions && many(c.decisions, "decision"), c.constraints && many(c.constraints, "rule"), c.bugs && many(c.bugs, "bug")].filter(Boolean).join(", ");
      facts.push(`✓ memory: ${kept || "nothing yet"}${store.privateDir ? store.mode === "shared" ? ", shared with your team" : ", with your private memory" : ""}${store.workingPrivately ? ". You are working privately: nothing new is shared (hunch work)" : ""}`,
        integrations.harnesses.length ? `✓ assistants: ${assistantNames(integrations)}` : "· assistants: none set up in this project itself (hunch init does it)");
      if (!isGitRepo(root)) facts.push("· no Git project, so nothing is learned from commits");
      if (process.exitCode && !wrong.length) bad(1, "A check failed", "hunch doctor --details");
      console.log(doctorCard(basename(root), HUNCH_VERSION, wrong, facts));
    }
    store.close();
  });

function rel(root: string, p: string): string {
  return p.startsWith(root) ? p.slice(root.length + 1) : p;
}

const NO_OVERLAY_POLICY_LINE = "memory policy: ⛔ requires an overlay but none is configured — captures are REFUSED (nothing is written public). Fix: hunch private <dir> | hunch shared --repo <url> | HUNCH_PRIVATE_DIR";

function unreadablePolicyLine(problem: string): string {
  return `memory policy: ⛔ ${problem} — captures are REFUSED (their home is unknown; nothing is written public). Fix the file, then re-run hunch doctor`;
}

/** Record the committed repo id the machine profile is also keyed by; the line to print, if any. */
function repoIdNote(root: string): string {
  try {
    return ensureRepoId(root).minted
      ? "  ✓ recorded repo_id in .hunch/config.json (commit it) — clones without a network origin find this overlay too\n"
      : "";
  } catch (error) {
    return `  ⚠ ${(error as Error).message}; clones without a network origin will not find this overlay\n`;
  }
}

/** Whether writeConfig will refuse `.hunch/config.json` (unreadable, unparseable, not an object). */
function configAbortsInit(paths: HunchPaths): boolean {
  try {
    const parsed = parseConfigText(readFileSync(paths.config, "utf8"));
    return !parsed || typeof parsed !== "object" || Array.isArray(parsed);
  } catch {
    return true;
  }
}

function unknownPublicKindsWarning(names: string[]): string {
  return `memory policy: ⚠ unknown kind(s) in public_kinds: ${names.join(", ")} — ignored, so those names stay overlay-homed (policies are always public). Known kinds: ${ENTITY_KINDS.join(", ")}`;
}

/** Same location whatever the separators or a trailing slash; the same real directory
 *  (through symlinks, and in its canonical case on Windows) also counts. */
function samePathLoose(a: string, b: string): boolean {
  const norm = (p: string): string => resolve(p).replace(/[\\/]+$/, "");
  if (norm(a) === norm(b)) return true;
  return norm(realpathNorm(a)) === norm(realpathNorm(b));
}

/** Run the Windows ~/.claude.json drive-letter case-split heal and print what it
 *  did. Silent + no-op off Windows. A parse refusal is surfaced as a warning, never
 *  thrown out of doctor/init (those commands must still complete). `say` lets `init`
 *  route the lines into its buffered output (shown with --details; warnings always). */
function reportClaudeConfigHeal(say: (text: string) => void = (text) => console.log(text)): void {
  let res;
  try {
    res = healClaudeConfigCaseSplit();
  } catch (e) {
    say(`  ⚠ Claude config: ${(e as Error).message}`);
    return;
  }
  if (!res.applicable) return; // non-Windows: the case-split bug can't occur
  if (!res.changed) {
    say(dim(`Claude config: no drive-letter project split (${res.file})`));
    return;
  }
  for (const g of res.groups) {
    say(`✓ healed Claude Code project case-split: mirrored [${g.servers.join(", ")}] across ${g.casings.join("  ·  ")}`);
  }
  say(dim(`  ↳ backup: ${res.backup}`));
}
/** Lifecycle state an automated rewrite of an existing rule must not reset (draft/challenged/retired, who recorded it). */
function keepLifecycle(prev: Constraint | undefined): Partial<Constraint> {
  if (!prev) return {};
  const keep: Partial<Constraint> = { status: prev.status, valid_to: prev.valid_to };
  if (prev.challenge !== undefined) keep.challenge = prev.challenge;
  if (prev.retired_from !== undefined) keep.retired_from = prev.retired_from;
  if (prev.replaces !== undefined) keep.replaces = prev.replaces;
  if (prev.source_session !== undefined) keep.source_session = prev.source_session;
  if (prev.source_run !== undefined) keep.source_run = prev.source_run;
  return keep;
}
/** Gate a person-only action inside the CLI; call BEFORE any store mutation. False means refused (exit 4). */
async function gatePerson(action: string, ruleId: string): Promise<boolean> {
  const r = await requirePerson(action, ruleId);
  if (r.ok) return true;
  console.error(`error: ${r.message}`);
  process.exitCode = EXIT_PERSON_REQUIRED;
  return false;
}
const personTokenCmd = program.command("person-token").description("Manage the token that lets your own shell act as you.");
personTokenCmd
  .command("init")
  .description("Create that token. It is shown once.")
  .option("--rotate", "replace an existing token (the old one stops working)")
  .action((opts: { rotate?: boolean }) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error("error: only a person can create a person token. Run this in your own terminal.");
      process.exitCode = EXIT_PERSON_REQUIRED;
      return;
    }
    const r = initPersonToken(personTokenHome(), !!opts.rotate);
    if (!r.ok) return fail(r.message);
    console.log(`Person token created (hash stored in ${r.file}).`);
    console.log("Set it as HUNCH_PERSON_TOKEN in your own shell or in Nuryel, never where an agent can read it. It is shown only once and cannot be recovered:");
    console.log(r.token);
  });

function fail(msg: string): void {
  console.error(`error: ${plainWords(msg)}`);
  process.exitCode = 1;
}

// The reader left (`hunch doctor | head -2`): nobody is waiting for the rest, and it is no failure.
process.stdout.on("error", (e: NodeJS.ErrnoException) => { if (e.code === "EPIPE") process.exit(process.exitCode ?? 0); throw e; });

// `hunch` with nothing after it.
program
  .command("home", { hidden: true })
  .description("What Hunch remembers, what it did this week and what needs you: the same as `hunch` alone.")
  .action(async () => {
    if (answeredAbove(findRoot(), [])) return;
    const { store, root } = storeFor();
    try { console.log(await homeCard(store, root)); } finally { store.close(); }
  });

shortenHelp(program, process.argv.slice(2));
program.parseAsync(process.argv.length > 2 ? process.argv : [...process.argv, "home"]).catch((e) => {
  try {
    trackedStore()?.close();
  } catch {
    /* ignore */
  }
  // A refused value (a mistyped id, say) reads as its own sentence, not as a JSON dump.
  const issues = e instanceof z.ZodError ? e.issues.map((i) => [i.path.join("."), i.message].filter(Boolean).join(": ")).join("; ") : "";
  console.error(`hunch: ${isLocked(e) ? "not done: another Hunch process is using this project's index. Try again in a moment" : issues || plainError(e)}`);
  process.exit(1);
});
