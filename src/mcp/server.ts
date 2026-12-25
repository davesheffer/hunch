import { memoryStranded } from "../integrations/gitFootprint.js";
import { hooksLeftBehind } from "../integrations/health.js";
import { conventionSupplements } from '../core/conventionDelivery.js';
import { type HldDraft, answerQuestion as answerHldQuestion, approvalState as hldApprovalState, canonicalSource as hldCanonicalSource, grillingProtocol as hldGrillingProtocol, importHld, reimportBlock as hldReimportBlock, openCount as hldOpenCount, readDraft as readHldDraft, sourceSha as hldSourceSha, writeDraft as writeHldDraft } from "../core/hld.js";
import { fieldCitationText } from "../core/fieldProvenance.js";
import { canonicalJson } from "../constitution/canonical.js";
import { siblingGrounding } from "../core/siblingfix.js";
import type { DerivedState } from "../core/stateRecords.js";
/**
 * MCP server — the structured two-way API into the Hunch (DESIGN.md §7 / App. A).
 * Exposes read tools (query/why/bug_lineage/check_constraints/get_dependents) and
 * a write tool (record_decision). Registered with Claude Code via .mcp.json.
 *
 * STDIO PROTOCOL RULE: stdout carries JSON-RPC — never console.log here. All
 * diagnostics go to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { hunchPaths, findRoot, repoFiles, toPosixTarget, repoRelativeTarget } from "../core/paths.js";
import { matchSymbolsTiered } from "../core/glob.js";
import { resolveMcpToolset } from "./toolset.js";
import { installLeanToolList } from "./leanToolList.js";
import { PolicyRepository } from "../constitution/repository.js";
import { effectiveForbids } from "../core/constraintmatch.js";
import { readConfig } from "../core/config.js";
import { canonicalRootPath, resolveActiveRoot } from "./roots.js";
import { HunchStore } from "../store/hunchStore.js";
import { allDesigns, designHome } from "../store/designHome.js";
import { KEPT_HERE, privateNote } from "../store/personalHome.js";
import { StateRefusal, SubscribeResponseSchema, capabilities, partitionOf, readState, recordsState, stateHomeFor, subscribeState, writeState } from "../store/stateBinding.js";
import { captureState, captureBatchState } from "../store/stateCapture.js";
import { CaptureRequestSchema, CaptureBatchRequestSchema, CaptureBatchResultSchema, STATE_CAPTURE_VERSION, STATE_CAPTURE_BATCH_VERSION } from "../core/stateContract.js";
import { ReadRequestSchema, ReadResponseSchema, WriteRequestSchema, WriteResultSchema, SubscribeRequestSchema, RecordsRequestSchema, RecordsResponseSchema, STATE_READ_VERSION, STATE_WRITE_VERSION, STATE_SUBSCRIBE_VERSION, STATE_RECORDS_VERSION, stateHash, type StateFacet } from "../core/stateContract.js";
import { selectEmbedder } from "../store/embedder.js";
import { decisionId, findingId } from "../core/ids.js";
import { buildCorrectionConstraint } from "../core/correction.js";
import { confirmCommand, isAgentTestimony } from "../core/countersign.js";
import { knownRepoDeps } from "../synthesis/tripwires.js";
import { givenTripwires, keptTripwires, watchNote } from "../core/tripwires.js";
import { refreshExistingGrounding, takeGroundingSkipNotice } from "../integrations/providers.js";
import { leanGroundingEnabled } from "../integrations/claudemd.js";
import { notIndexed } from "../extractors/unread.js";
import { localWorktreeChanges, scanWorktreesAsync } from "../extractors/siblingWorktrees.js";
import { workspaceLedgerView, localChangeRows, renderWorktreeTable, renderBranchTable, workspaceSummaryLine, snapshotHasHome, recordWorkspaceSnapshot, branchRows, worktreeRows } from "../integrations/workspaceLedger.js";
import { workspacesConfig } from "../core/config.js";
import { checkedOutBranch, revParse, asOfDate, revExists, lastChangeDate, checkFreshnessRevision, teamPullIsFresh, readGate, pullHunchStatusDetailed, describePullFailure, sameRemoteUrl, currentBranch, worktreePaths, pathKnownToHistory, type HunchPullStatus } from "../extractors/git.js";
import { flushCapture, flushStateWrite, flushMemoryHome, pinSharedRemote, heldNotice, inNextCommitMode } from "../integrations/sync.js";
import { withWriteLock } from "../serve/writelock.js";
import { advertisedTeamRemoteContract, ensureTeamOverlay, isTeamStoreTrusted, overlayMatchesTeamRemote, teamWiringConsented, untrustedTeamStoreMessage, readTeamConfig, migrateCommand, teamRemoteContract, teamSharedRef } from "../integrations/team.js";
import { ANSWER_CHARS, fitLines, formatSearchHit, formatStructure } from "../core/format.js";
import { isStateKind, stateSupplements } from "../core/stateDelivery.js";
import { taskSelectionSupplements } from "../core/taskDelivery.js";
import { buildTaskRankingQuery } from "../core/taskQuery.js";
import { diagnoseIssueCorrectionStage, formatCorrectionStageDiagnostic } from "../core/correctionStage.js";
import {
  compileVerifiedEvidenceMap,
  EvidenceExecutionSchema,
  EvidenceInterventionSchema,
  EvidenceProbeSchema,
  formatVerifiedEvidenceMap,
  VerifiedEvidenceReceiptSchema,
} from "../core/evidenceMap.js";
import { collectCorrectionStageSources } from "../extractors/correctionSources.js";
import {
  buildDeliveryEnvelope,
  ACCEPTED_DELIVERY_PROFILE_POLICIES,
  DELIVERY_PROFILES,
  type DeliveryEnvelope,
} from "../core/delivery.js";
import {
  CHANGE_IDENTITY_ALGORITHM,
  CHANGE_IDENTITY_SCHEMA_VERSION,
  deriveChangeIdentity,
} from "../core/changeIdentity.js";
import { deriveChangeProof } from "../core/changeProof.js";
import { ChangeProofSchema } from "../core/changeProofContract.js";
import {
  PROJECT_DNA_CATEGORIES,
  PROJECT_DNA_MATCH_SCHEMA_VERSION,
  PROJECT_DNA_SCHEMA_VERSION,
  discoverProjectDna,
  evaluateProjectDnaMatch,
} from "../core/projectDna.js";
import { PROJECT_DNA_DELTA_SCHEMA_VERSION, diffProjectDna } from "../core/projectDnaDelta.js";
import { projectDnaDeliverySupplement } from "../core/projectDnaDelivery.js";
import { armExecutionObligations, loadPipelineState, savePipelineState } from "../core/pipeline.js";
import { recordServed } from "../core/served.js";
import { TaskIdSchema, recordTaskDelivery, unseenLessons } from "../core/taskReport.js";
import { renderRecalledLine } from "../core/taskReportRender.js";
import { observeReportCapture } from "../core/taskReportCapture.js";
import { snapshotDeliveredRecords } from "../core/taskReportEvidence.js";
import { registerTaskReportTools, startTask } from "./taskReportTools.js";
import { EdgeSchema, ResourceSchema, type Runbook } from "../core/types.js";
import { compareCandidates } from "../core/compare.js";
import { checkConformance } from "../core/conformance.js";
import { ConstitutionService, policyEvaluationEnvelope } from "../constitution/service.js";
import { NOT_UPGRADABLE_REASON, isUpgradableCorrection } from "../constitution/correctionPolicyMaterializer.js";
import { sourceGraphSnapshot } from "../constitution/evaluator.js";
import { G2_RUNBOOK_CATEGORIES } from "../constitution/g2.js";
import { KEEP_OUT, showsOverlayMemory } from "../integrations/keepOut.js";
import { renderMarkdown, reportIsClean, renderImpact, verdict } from "../core/checkreport.js";
import { nowData, wikiStatus, publicHome, readWikiManifestAt } from "../wiki/wiki.js";
import { HUNCH_VERSION } from "../core/version.js";
import { assertCompleteRepoScan, indexRepo, scanRepo } from "../extractors/indexer.js";
import type { Constraint, Decision, Finding, Symbol } from "../core/types.js";
import { unmergedTag } from "../extractors/landing.js";
import { usesHunch } from "../core/repoProfile.js";
import { liveForTopic, historyForTopic, rejectedForTopic, captureConflicts, elsewhere, sameTopic } from "../core/topics.js";
import { mayReplace } from "../core/dupdetect.js";
import { threadFor, threadLine, threadText, type ThoughtInput } from "../core/thoughts.js";
import { me as whoami, recordThought, settledByDecision, settleThought, thinkingBehind, thinkingSupplements, threads, threadsForScope, type Recorded as RecordedThought } from "../integrations/thinking.js";
import { fitAnswer } from "./answerSize.js";
import { listingOrder } from "../core/recordOrder.js";
import { formatWhyRecord, more, WHY_CAP, WHY_RECORD_ID, whyPage } from "../core/whyRecord.js"; // WHY_CAP: per record-type cap in hunch_why
import { replacedHistoryNote } from "../integrations/replacedHistory.js";
import { bareTitle, standing, standingNote } from "../core/standing.js";
import { pendingEscalations, editConflictEscalations, policyEscalations, commitRepairEscalations, actionableEscalations, escalationHeadline, type Escalation } from "../core/escalations.js";
import { readActivePendingRepairs, withheldRewrites } from "../core/repairqueue.js";
import { scanRecord, publicationWarning, loadVocabulary } from "../core/publication.js";
import { premiseEscalations } from "../core/premises.js";
import { applyImportedAdrReview, pendingImportedAdrReviews } from "../core/importReview.js";
import { issueCaptureToken as issueToken, consumeCaptureToken as consumeToken, HUMAN_CONFIRMATION_SCHEMA, isHumanConfirmationAnswer } from "../core/capturetoken.js";
import { GRILL_ONE_AT_A_TIME } from "../core/grillrule.js";
import { challengeRule, currentRunContext, appendRuleLog } from "../core/lifecycle.js";
import { LOOKUP_DATA_FRAMING } from "../core/injectionScan.js";
import { askCode, askLine, parseAnswer, planLine, VERDICTS } from "../core/signoff.js";
import { findMemory, isPrivateRecord, openPlan, openSignoff, pendingSignoffs, settleSignoff } from "../integrations/signoffSession.js";
import { randomUUID } from "node:crypto";
import { existsSync, statSync, lstatSync } from "node:fs";
import { join, isAbsolute, resolve, relative, sep, parse, dirname } from "node:path";
import { initiatorFromClient, withInitiator } from "../synthesis/initiator.js";

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};
const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const err = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

/** Never hand the agent a blank answer. An empty observation reads as a signal in
 *  itself (an agent that sees nothing after a call guesses at what it means), so a
 *  tool result whose text is empty or whitespace-only is replaced by one sentence
 *  naming the tool and what it was asked. Each tool already says its own "nothing
 *  matched" where it can; this is the backstop for any path that forgets.
 *  structuredContent and isError are left untouched. Exported for tests. */
export function explicitEmpty<T>(tool: string, input: unknown, result: T): T {
  const r = result as { content?: Array<{ type?: string; text?: string }> } | undefined;
  if (!r || typeof r !== "object" || !Array.isArray(r.content)) return result;
  const blank = r.content.every((c) => c?.type === "text" && !(c.text ?? "").trim());
  if (!blank) return result;
  const args = input && typeof input === "object"
    ? Object.entries(input as Record<string, unknown>)
      .filter(([k, v]) => k !== "cwd" && v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${k}=${(JSON.stringify(v) ?? String(v)).slice(0, 80)}`)
    : [];
  const text = `${tool} found nothing${args.length ? ` for ${args.join(", ")}` : ""} — no results.`;
  return { ...(result as object), content: [{ type: "text", text }] } as T;
}

/** The active filters of a hunch_workspaces call, for its "no rows" sentence. */
function workspaceFilterNote(f: { machine?: string; branch?: string; merged_only?: boolean }): string {
  const parts = [f.machine ? `machine "${f.machine}"` : "", f.branch ? `branch "${f.branch}"` : "", f.merged_only ? "merged only" : ""].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : " on record";
}
/** Error classes as text prefixes — client-agnostic, no schema change, so any MCP client
 *  can pick its next move from the first word:
 *    Refused: …    a gate held. Do not retry the same call; resolve the named conflict or ask a human.
 *    Invalid: …    the arguments are wrong. Fix them and call again.
 *    Failed to …   internal or environmental. One retry is reasonable.
 *  Transient states that say "retry" in their own words stay unprefixed. */
const refused = (text: string): ToolResult => err(`Refused: ${text}`);
const invalid = (text: string): ToolResult => err(`Invalid: ${text}`);

/** Shared by every auto-committing write tool. The MCP roots protocol cannot observe an
 *  agent-driven directory change or worktree entry, so a stdio server's cached root never
 *  moves by itself; this field is the client-agnostic fallback, resolved fresh on every
 *  call by the generic tool wrapper. */
const cwdHintField = z.string().optional().describe(
  "Your directory, if not where the session started (e.g. a worktree); writes commit there.",
);

/** Shared by hunch_record_decision/correction/finding — identical text repeated 3x
 *  otherwise. hunch_context's task_id field differs (delivery vs. save) and keeps its
 *  own description. */
const saveTaskIdField = TaskIdSchema.optional().describe(
  "Task ID, to attribute this save to it; never affects capture authority.",
);

/** The everyday tools that answer for one checkout without describing `cwd` themselves. They get
 *  it bare: the name says enough, and each schema is read every session. Without it an agent in
 *  another worktree would hear the home checkout's memory. */
const BARE_CWD_TOOLS: ReadonlySet<string> = new Set([
  "hunch_query", "hunch_why", "hunch_check_constraints", "hunch_blast_radius", "hunch_findings", "hunch_structure",
  "hunch_merge_verdict", "hunch_compare", "hunch_runbook", "hunch_now", "hunch_escalations", "hunch_challenge",
]);
function withCwd(name: string, config: unknown): unknown {
  if (!BARE_CWD_TOOLS.has(name)) return config;
  const { inputSchema, ...rest } = config as { inputSchema?: object };
  return { ...rest, inputSchema: { ...inputSchema, cwd: z.string().optional() } };
}

/** Pulls the cwd hint out of a tool call's already-parsed first argument. The wrapper
 *  runs for EVERY tool (read and write), so this assumes nothing about any one tool's
 *  input shape: anything that is not an object with a non-blank string `cwd` yields
 *  undefined. The original (untrimmed) string is returned. */
function cwdHintOf(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const cwd = (input as { cwd?: unknown }).cwd;
  return typeof cwd === "string" && cwd.trim() !== "" ? cwd : undefined;
}

/** Once per server process for the same notice: the grounding docs a capture left unchanged
 *  (#674). It goes last in a result. Only plain-text results carry it; a JSON result leaves it for the next capture. */
const groundingSkipsShown = new Set<string>();
const groundingSkipNote = (root: string): string => {
  const notice = takeGroundingSkipNotice(root);
  if (!notice || groundingSkipsShown.has(`${root}\0${notice}`)) return "";
  groundingSkipsShown.add(`${root}\0${notice}`);
  return `\n\n⚠ ${notice}`;
};

/** Where an ordinary record went when memory lives outside the repository: a team's store, or one
 *  person's (`hunch private --migrate`). */
const overlayLabel = (store: HunchStore): string => store.unified
  ? "SHARED store — one source of truth for the whole team"
  : "your private memory — not in this repository, not shared";

/** Honest auto-commit suffix: reports only what flushCapture ACTUALLY did. A skipped
 *  commit (backstop/lock/nothing staged) says nothing — the record is on disk and the
 *  next flush sweeps it up; claiming "auto-committed" there would be a lie. */
const flushNote = (flush: "pushed" | "committed" | "held" | null, home: "public" | "private", mode: string, publicHunchDir: string, privateDir: string | null | undefined): string =>
  flush === "held" ? ` (${heldNotice(publicHunchDir)})`
  : flush === "pushed" ? ` (committed + pushed to the ${mode === "shared" ? "shared team store" : "private repo"})`
    : flush === "committed"
      ? home === "private"
        ? privateDir && replacedHistoryNote(privateDir, mode) ? ` (saved on this machine, not pushed. Tell the user: ${replacedHistoryNote(privateDir, mode)})` : ` (saved on this machine, not pushed yet: offline, no upstream, or a merge conflict. Hunch keeps trying; \`hunch ${mode === "shared" ? "shared" : "private"} --sync\` tries now)`
        : " (auto-committed to .hunch/ — rides your next push)"
      : "";

/** When an overlay exists, a PUBLIC write deserves one visible line: a record that
 *  lands in the committed store publishes on the next push, and an agent writing
 *  strategy/competitive content there is a leak nobody notices until it ships
 *  (2026-08-09: 15 roadmap records caught pre-push only by a release sweep). */
/** Repo-local term list, read once per STORE. The package ships none;
 *  `.hunch/publication.json` is how a repo opts in (see src/core/publication.ts).
 *  Keyed by hunchDir: the previous scalar memoized the FIRST store's vocabulary
 *  and served it to every store in the process, so a multi-store consumer would
 *  leak-scan project B's records against project A's terms — a wrong answer in
 *  the exact subsystem whose job is catching leaks (GATE-P1-UPSTREAM.md). */
const vocabularyCache = new Map<string, RegExp[]>();
export const publicationVocabulary = (hunchDir: string): RegExp[] => {
  let vocab = vocabularyCache.get(hunchDir);
  if (!vocab) {
    vocab = loadVocabulary(hunchDir);
    vocabularyCache.set(hunchDir, vocab);
  }
  return vocab;
};

const publicHomeNote = (
  home: "public" | "private",
  hasPrivate: boolean,
  record?: unknown,
  hunchDir?: string,
): string => {
  if (home !== "public") return "";
  // The generic nudge below was already present during BOTH leaks and was ignored,
  // because a warning that cannot quote the offending text reads as boilerplate.
  // scanRecord adds the specific line: what matched, in which field.
  const risk = record === undefined
    ? ""
    : publicationWarning(scanRecord(record, { vocabulary: hunchDir ? publicationVocabulary(hunchDir) : [] }));
  if (!hasPrivate) return risk;
  return "\nℹ Landed in the COMMITTED PUBLIC store (publishes with the repo). For sensitive/strategy content, re-record with private:true — the overlay store." + risk;
};

/** Self-diagnosing destination suffix for every auto-committing write tool. A capture
 *  silently landing in the wrong repo or branch is only discoverable by auditing git log
 *  by hand, so the destination is ALWAYS shown, whether or not a cwd hint chose it. */
/** The suffix of a record written while working privately (store/personalHome.ts). */
const KEPT_NOTE = ` [PRIVATE: ${KEPT_HERE}, not shared with the team]`;

const destinationNote = (destRoot: string, home: "public" | "private", codeRoot: string): string => {
  // A memory repository's own branch says nothing about the work; the code's branch does.
  const branch = currentBranch(home === "private" ? codeRoot : destRoot);
  const open = unmergedTag(codeRoot, checkedOutBranch(codeRoot)).length > 0;
  return ` [captured${branch ? ` on ${home === "private" ? "code " : ""}branch ${branch}${open ? ", not merged yet" : ""}` : ""} in ${destRoot}]`;
};

/** The cwd-hint fallback (see `cwdHintField` above) only helps when the CALLER
 *  remembers to pass it — a subagent spawned straight into its own linked
 *  worktree has no reason to think of the session's "starting directory" as
 *  different from its own, so the hint is silently omitted and an auto-committing
 *  write lands wherever `root` last was (often the primary checkout, on its
 *  default branch). This is a backstop, NOT a complete fix: it only catches a
 *  related file that's new/untracked at the resolved root but already exists in
 *  a sibling worktree — the common "edited an existing tracked file" case is
 *  invisible to a pure existence check (the file exists at every worktree, just
 *  with different content).
 *
 *  Used by `misrouteGuard` below to cover every auto-committing write tool that
 *  names files: hunch_record_decision's related_files, hunch_record_correction's
 *  scope_hint_file, hunch_record_finding's affected_files, and nuryel_write's
 *  decisions/findings/bugs/constraints facets via `fileEvidenceFor`. Every
 *  matching sibling is named as a candidate `cwd` and the write is refused
 *  rather than risked; it returns every match rather than the first, since
 *  confidently naming just one would let a caller that blindly retries as
 *  instructed land in the WRONG worktree — the same failure mode one level
 *  removed.
 *
 *  Two false-positive guards, both required, not optional hardening:
 *  - Empty related_files, or no sibling worktree doing any better, is silent — a
 *    decision that legitimately precedes its code (no files yet) is unaffected.
 *  - A related_files entry ABSENT at the root is not automatically suspicious: an
 *    ordinary delete/rename recorded correctly at the resolved root produces the
 *    exact same shape (file gone here, still present in whichever sibling
 *    worktree branched before the change) as a genuine misroute.
 *    `pathKnownToHistory` distinguishes them — a path this checkout's own HEAD
 *    has ever tracked explains its absence without invoking a worktree guess.
 *
 *  Coverage boundary: only checks the file evidence passed in THIS call (related_files
 *  / scope_hint_file / affected_files), not values inherited from an existing record
 *  on re-record/supersede — a call that omits its file field to rely on inheritance
 *  won't trip this guard even if it's happening in the wrong worktree. That's a
 *  deliberate tradeoff against false positives on stale evidence, not full coverage
 *  of every misrouted write.
 *
 *  Absolute paths: agents naturally send them (edit-tool payloads and MCP roots
 *  are absolute), and a NAIVE `join(dir, "/abs/path")` produces a nonsense
 *  concatenated path that exists nowhere — the guard would find nothing to
 *  compare against ANY directory and stay silent, reproducing the exact bug the
 *  guard exists to catch. `existsUnder` checks an absolute entry AS ITSELF,
 *  scoped to whichever directory is under test (root, or each candidate worktree
 *  in turn) via `deepestContainer`, not `join()` — so an absolute path naming a
 *  file that exists only under a worktree's own tree is direct positive evidence
 *  for that worktree specifically, no existence heuristic required. Relativizing
 *  it against `root` alone can't represent a SIBLING worktree's absolute path at
 *  all: it's never under root's tree, so it relativizes to "../…" and gets
 *  dropped — silently reintroducing the bypass one level removed. A NESTED
 *  worktree (`root/.worktrees/x`) is the opposite trap: it IS lexically under
 *  root's own tree, so a plain "is this path under root" check wrongly
 *  attributes it to root — `deepestContainer` picks the MOST SPECIFIC
 *  (longest-path) containing worktree, not just any containing ancestor, so root
 *  never swallows a worktree nested inside it. An absolute path outside every
 *  known worktree matches none and correctly contributes nothing: not "absent
 *  here, check the siblings", just nothing to compare. Canonicalized
 *  (`canonicalRootPath`, the same symlink/case resolution `resolveActiveRoot`
 *  uses above) on both sides before comparing, so a worktree reached through a
 *  symlink or a case-different spelling isn't silently missed, and compared by
 *  exact path SEGMENT, not string prefix, so a real sibling `foo-other` doesn't
 *  false-match `foo` and a file genuinely named `..odd.ts` isn't mistaken for a
 *  `..` traversal. A DIRECTORY entry (or the empty-string/"." an agent might
 *  send meaning "the repo itself") contributes nothing either: `existsUnder`
 *  checks `isFile`, never mere existence, since a directory match would silently
 *  disable the guard for every OTHER entry in the same call — and
 *  `pathKnownToHistory` (below) confirms a git pathspec matched the EXACT entry,
 *  not merely something under/matching it, for the identical reason.
 *
 *  A RELATIVE entry containing a ".." segment that escapes root's own tree when
 *  resolved against root is the same misroute as a worktree-rooted absolute
 *  path, merely spelled relatively — resolved against ROOT specifically (the
 *  only base the server actually has; never re-resolved per candidate in the
 *  loop below, which would answer a different, meaningless question) and then
 *  run through the identical absolute-path containment logic. A relative entry
 *  that does NOT escape root's tree keeps the original, intentional
 *  multi-location check instead: the SAME relative suffix tried against every
 *  candidate directory in turn — that's how a plain "this file's name" evidence
 *  has always found a sibling worktree holding a file by that name, and it must
 *  keep doing so for a NESTED worktree reached by a non-escaping relative path,
 *  whose containing worktree this does not (yet) distinguish from root itself —
 *  that residual gap fails OPEN (silently uncaught), never toward a false
 *  positive.
 *
 *  Exported for direct unit testing — the candidate logic is otherwise reachable
 *  only through a full MCP client/server integration test. */
export const misroutedWorktreeCandidates = (root: string, relatedFiles: readonly string[]): string[] => {
  if (!relatedFiles.length) return [];
  const worktrees = worktreePaths(root);
  const canonRoot = canonicalRootPath(root);
  // Resolve against the CANONICAL root, not the raw `root` string. `f` almost
  // always does NOT exist yet (that's the whole point of checking it) --
  // canonicalRootPath's realpath then throws and falls back to the raw,
  // un-resolved path. Resolving against raw `root` first and canonicalizing
  // second means that fallback returns a path still spelled however `root` was
  // spelled -- if `root` itself reaches the repo through a symlink (reachable
  // via `hunch mcp --root <path through a symlink>`, which pins the root and
  // skips the client-root canonicalization path entirely), an ORDINARY relative
  // filename that never escapes root's own tree gets compared against the
  // CANONICAL root and reads as escaping, silently disabling the guard for the
  // exact shape it exists to catch. Resolving against the already-canonical
  // root first means the common non-existent-file case is correctly rooted even
  // when realpath's later canonicalization attempt on the (still nonexistent)
  // resolved path has nothing to resolve and simply returns it unchanged.
  //
  // The escape check below is deliberately LEXICAL (plain resolve(), never
  // canonicalRootPath) on the resolved path: whether a relative entry escapes
  // root is a question about ".." SEGMENTS, answered by pure string math, not
  // about where a SYMLINK at that location happens to point. Canonicalizing
  // (following symlinks) here is the wrong move: a symlink that physically
  // lives inside root but targets a sibling worktree (e.g. a shared cache file)
  // would resolve to a target outside canonRoot, misclassifying an entry that
  // legitimately exists at root as "escaping", and promoting it to an absolute
  // path that deepestContainer then wrongly attributes to the sibling -- a
  // false positive, refusing a write that was already correctly homed.
  // Symlink-following still happens, and is still needed, one step later in
  // deepestContainer/existsUnder, whose job (does this path's CONTENT belong to
  // this specific worktree) is a genuinely different question from whether a
  // relative STRING escapes root.
  const evidence = relatedFiles.filter(Boolean).map((f) => {
    if (isAbsolute(f)) return f;
    const resolved = resolve(canonRoot, f);
    return isWithin(canonRoot, resolved) ? f : resolved;
  });
  if (!evidence.length) return [];
  if (evidence.some((f) => existsUnder(root, f, worktrees))) return [];
  if (relatedFiles.some((f) => f && !isAbsolute(f) && pathKnownToHistory(root, f))) return [];
  const here = canonRoot;
  const candidates: string[] = [];
  for (const candidate of worktrees) {
    if (canonicalRootPath(candidate) === here) continue;
    if (evidence.some((f) => existsUnder(candidate, f, worktrees))) candidates.push(candidate);
  }
  return candidates;
};

/** True when path segment `child` (canonical) lies inside directory `parent`
 *  (canonical) — an exact segment boundary, not a string prefix, so a sibling
 *  `foo-other` never false-matches `foo` and `parent` itself counts as inside. */
function isWithin(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The worktree (from `worktrees`, which always includes root itself — see
 *  `worktreePaths`) whose OWN directory tree most SPECIFICALLY contains ABSOLUTE
 *  path `f` — the deepest/longest match, not merely any containing ancestor. Null
 *  when `f` is under none of the known worktrees. `canonicalRootPath` resolves the
 *  WHOLE path including `f`'s own final component, so a symlink reached from
 *  OUTSIDE a worktree that happens to point INSIDE one is still found (a symlink
 *  ALIAS to a whole worktree). This is the CANONICAL (symlink-resolved) ownership
 *  lens; `existsUnder` also checks a LEXICAL lens via `lexicalDeepestContainer`
 *  below, for the opposite symlink shape this lens alone cannot see. */
function deepestContainer(f: string, worktrees: readonly string[]): string | null {
  const canonF = canonicalRootPath(f);
  let best: string | null = null;
  let bestLen = -1;
  for (const wt of worktrees) {
    const canonWt = canonicalRootPath(wt);
    if (!isWithin(canonWt, canonF)) continue;
    if (canonWt.length > bestLen) {
      best = wt;
      bestLen = canonWt.length;
    }
  }
  return best;
}

/** Walks ABSOLUTE path `f` component by component to find its PHYSICAL
 *  location: a plain component is appended lexically and never resolved; a
 *  ".." only consults the kernel (fully resolving whatever symlink chain led
 *  there, via `canonicalRootPath`) when the component it's popping is ITSELF
 *  a symlink -- the one case where the kernel's ".."-cancellation point (the
 *  symlink's TARGET's parent) differs from the lexical parent. A ".." popping
 *  a plain directory stays a lexical `dirname()`, since lexical and kernel
 *  resolution already agree there. `usedKernel` tells the caller whether any
 *  kernel call actually happened, so it knows whether `path` is canonical (and
 *  therefore whether a worktree path must be canonicalized too before
 *  comparing) or still purely lexical. Splits on `\` as well as `/` ONLY when
 *  the platform separator is itself `\` (win32) -- on POSIX, `\` is an
 *  ordinary, legal filename byte, not a separator; unconditionally treating it
 *  as one chops a single real directory entry into two synthetic components,
 *  which can misattribute a file whose name happens to contain a literal
 *  backslash to whichever worktree the FIRST synthetic component's name
 *  matches. A win32 path may legitimately use either separator, so both are
 *  split there. */
function walkPhysicalLocation(f: string): { path: string; usedKernel: boolean } {
  const root = parse(f).root;
  const splitter = sep === "\\" ? /[\\/]/ : "/";
  const segments = f.slice(root.length).split(splitter).filter(Boolean);
  let phys = root || sep;
  let usedKernel = false;
  for (const seg of segments) {
    if (seg === ".") continue;
    if (seg !== "..") {
      phys = join(phys, seg);
      continue;
    }
    let base = phys;
    try {
      if (lstatSync(phys).isSymbolicLink()) {
        base = canonicalRootPath(phys);
        usedKernel = true;
      }
    } catch {
      // unreadable or nonexistent -- fall through to a plain lexical pop
    }
    phys = dirname(base);
  }
  return { path: phys, usedKernel };
}

/** The worktree whose own directory tree most specifically contains ABSOLUTE path
 *  `f` AS PHYSICALLY PLACED — its own final path component is never resolved
 *  through a symlink, unlike `deepestContainer`. A symlink physically sitting
 *  INSIDE a worktree, whose target lives elsewhere (e.g. a shared cache file), is
 *  still legitimately "at" that worktree: `deepestContainer` alone resolves such
 *  an `f` to whichever worktree the symlink's TARGET lives in, misattributing a
 *  file that genuinely exists where it's spelled and refusing an
 *  already-correctly-homed write. Ranked by the SAME "deepest/longest match" rule
 *  as the canonical lens, so a NESTED worktree still correctly out-ranks its own
 *  physically-containing parent root here too — this lens does not, on its own,
 *  relax that boundary.
 *
 *  Delegates to `walkPhysicalLocation` (above), which decides PER PATH COMPONENT
 *  whether the kernel needs consulting at all: a ".." only triggers a kernel call
 *  when the specific component it pops is itself a symlink, never merely because
 *  `f` happens to contain a ".." somewhere. A purely lexical comparison (plain
 *  `resolve()`/`relative()`, no realpath anywhere) disagrees with the kernel on
 *  any `f` containing symlink-then-"..": direct kernel-level testing (a real
 *  `open()`/`readFile()` on a constructed symlink+".." path, comparing file
 *  identity, not just `resolve()`/`realpath()` string output) shows the kernel
 *  cancels ".." against the parent of the CURRENT LOOKUP DIRECTORY, which after
 *  traversing a symlink component is the symlink's TARGET's parent — exactly
 *  what `path_resolution(7)` documents. A purely lexical comparison disagrees
 *  with the kernel both as a false positive (a symlinked dir physically inside a
 *  sibling worktree, entry `<worktree>/cache/../stray.ts` really resolving
 *  OUTSIDE every worktree, wrongly attributed to `<worktree>`) and a false
 *  negative (an alias symlink at root pointing into a sibling worktree, entry
 *  `<root>/alias/../only-in-wt.ts` really resolving INSIDE the sibling, wrongly
 *  attributed to nothing). Resolving `dirname(f)` through the kernel
 *  UNCONDITIONALLY (regardless of whether "..") is stronger than the problem
 *  requires: it follows every symlink in the directory chain even with no ".."
 *  present at all, resolving straight through the plain symlinked-DIRECTORY
 *  shape this function exists to serve. Gating the kernel resolution on whether
 *  `f` contains ANY ".." segment, then resolving the WHOLE directory chain once
 *  triggered, is also too coarse: a harmless ".." with no symlink anywhere near
 *  it (e.g. `<worktree>/subdir/../shared-src/helper.ts`, where `subdir` is a
 *  plain directory and `shared-src` is a symlink) would still route the WHOLE
 *  path through the kernel, following `shared-src` and misattributing it. This
 *  function decides PER COMPONENT instead: walking `f` left to right, a plain
 *  component is appended lexically (never resolved); a ".." only consults the
 *  kernel when the component it's popping is ITSELF a symlink — the one case
 *  where the kernel's cancellation point differs from the lexical parent. Any
 *  symlink NOT immediately followed by a ".." is never resolved (preserving the
 *  physical-location contract), and every ".." that actually needs the kernel
 *  gets it, regardless of how many harmless ".."s or plain directories surround
 *  it. */
function lexicalDeepestContainer(f: string, worktrees: readonly string[]): string | null {
  const { path: spelled, usedKernel } = walkPhysicalLocation(f);
  let best: string | null = null;
  let bestLen = -1;
  for (const wt of worktrees) {
    // `wt` must be canonicalized too, but ONLY to match a canonical `spelled`
    // -- comparing a canonical spelled path against a raw wt string would
    // spuriously fail to match even a worktree with no symlinks in its own
    // path, on any platform where the canonical form differs cosmetically
    // (e.g. a case-preserving vs case-folding mount). `git worktree list`
    // already returns realpaths in every fixture this suite has produced, so
    // this branch is defence-in-depth against a `worktrees` source that one
    // day doesn't.
    const compareWt = usedKernel ? canonicalRootPath(wt) : wt;
    if (!isWithin(compareWt, spelled)) continue;
    if (compareWt.length > bestLen) {
      best = wt;
      bestLen = compareWt.length;
    }
  }
  return best;
}

/** True when `p` names an existing FILE — never a directory. `existsSync` alone
 *  would be true for a directory too; since a match here short-circuits the whole
 *  misroute check (`misroutedWorktreeCandidates`'s early `.some()`), a single
 *  DIRECTORY entry among a call's file evidence would silently disable the guard
 *  for every other entry in the same call — including the natural "." / "" an
 *  agent might send meaning "the repo" (`existsSync(join(dir, ""))` is
 *  `existsSync(dir)`, always true). */
function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function existsUnder(dir: string, f: string, worktrees: readonly string[]): boolean {
  if (!f) return false; // "" / "./" normalize to "" — nothing to compare, never `dir` itself
  if (isAbsolute(f)) {
    if (!isFile(f)) return false;
    // `dir` owns `f` if EITHER lens says so, checked independently -- not a single
    // merged ranking across both, which would let a longer-named sibling
    // out-rank root's own genuine lexical claim by string length alone. Each
    // lens resolves nested-vs-parent ambiguity within itself (see each
    // function's own doc comment), so this OR never lets root reclaim a file
    // that legitimately belongs to a worktree nested inside it.
    const canonicalOwner = deepestContainer(f, worktrees);
    if (canonicalOwner && canonicalRootPath(canonicalOwner) === canonicalRootPath(dir)) return true;
    const lexicalOwner = lexicalDeepestContainer(f, worktrees);
    return !!lexicalOwner && canonicalRootPath(lexicalOwner) === canonicalRootPath(dir);
  }
  return isFile(join(dir, f));
}

/** True when `f` names evidence the disambiguation in `guardEvidence` can trust
 *  as real: an existing file on disk (absolute, or relative under `root`), or —
 *  for a relative entry only — one git already knows was tracked at `root`
 *  (covers a since-deleted/renamed file, which has nothing left on disk to
 *  check). */
function namesRealEvidence(root: string, f: string): boolean {
  return isFile(isAbsolute(f) ? f : join(root, f)) || (!isAbsolute(f) && pathKnownToHistory(root, f));
}

/** Normalizes file evidence for the misroute guard specifically. A literal
 *  backslash byte is a legal POSIX filename character, not a path separator,
 *  so blindly running every entry through `toPosixTarget` before
 *  `misroutedWorktreeCandidates` sees it can rewrite a real file's name into a
 *  fake extra path segment. The string alone can't disambiguate "Windows
 *  separator" from "literal POSIX byte", so this asks the filesystem AND git
 *  history instead (`namesRealEvidence`): when the RAW, un-normalized entry
 *  already names a real file, or is a relative path git knows was tracked at
 *  `root` (possibly since deleted/renamed), that settles it — the byte was
 *  literal — and the raw string is kept as-is, bypassing `toPosixTarget`
 *  entirely. Otherwise it normalizes through `toPosixTarget` exactly as
 *  before, preserving the legitimate Windows-separator case (a Windows-style
 *  path can never collide with a real or once-tracked POSIX file, since `\`
 *  cannot appear in a Windows filename to begin with). Scoped to the
 *  misroute-guard call sites only — the stored related_files/affected_files
 *  fields are still normalized separately, unaffected by this.
 *
 *  Known accepted gap: a contrived collision — a file legitimately deleted
 *  from `root`'s history AND a genuine Windows-style path meaning something
 *  else present in a sibling worktree — resolves in favor of history and
 *  fails OPEN (no misroute reported), the same fail-open tradeoff
 *  `misroutedWorktreeCandidates` itself already documents elsewhere. */
export function guardEvidence(root: string, files: readonly string[]): string[] {
  return files.map((f) => {
    const normalized = toPosixTarget(f);
    return f && normalized !== f && namesRealEvidence(root, f) ? f : normalized;
  });
}

/** Shared misroute-guard refusal for the auto-committing write tools that name
 *  files (hunch_record_decision, hunch_record_correction, hunch_record_finding,
 *  and nuryel_write's decisions/findings/bugs/constraints facets via
 *  `fileEvidenceFor`) — one message so every call site stays in lockstep instead
 *  of drifting. Returns the refusal ToolResult when `misroutedWorktreeCandidates`
 *  finds a better home, else null (proceed as normal). `subject` names what's
 *  being recorded, e.g. `"Foo"` or `finding "Foo"`, for the refusal text. `extra`,
 *  when given, is appended as a further sentence — for a caller (nuryel_write)
 *  whose retry needs more than just `cwd` moved. Callers pass file evidence
 *  through `guardEvidence` — `misroutedWorktreeCandidates` itself understands
 *  both relative and absolute entries, so no pre-relativization step is needed or
 *  correct here (see its doc comment on why relativizing against `root` alone
 *  would drop the exact sibling-worktree case this guard exists to catch). */
function misrouteGuard(root: string, subject: string, relatedFiles: readonly string[], extra?: string): ToolResult | null {
  const misroutes = misroutedWorktreeCandidates(root, relatedFiles);
  if (!misroutes.length) return null;
  const branch = currentBranch(root);
  const plural = misroutes.length > 1;
  const where = plural
    ? `they do in these linked worktrees: ${misroutes.join(", ")}`
    : `they do in the linked worktree ${misroutes[0]}`;
  const retry = plural
    ? `retry with cwd pointing at whichever of those is actually correct`
    : `retry with cwd:"${misroutes[0]}"`;
  return err(
    `Refusing to record ${subject} in ${root}${branch ? ` (branch ${branch})` : ""}: ` +
    `none of the files it names exist there, but ${where}. This call is very likely missing the cwd ` +
    `argument — ${retry}, or wherever this work actually happened.${extra ? ` ${extra}` : ""}`,
  );
}

/** What was asked, for the first line of an answer; a pasted log is not sent back. */
const echo = (asked: string): string => asked.length > 300 ? `${asked.slice(0, 299)}…` : asked;

/** Decision files no answer can include, for the answers that say nothing is recorded: a file with
 *  merge conflict markers may hold the very decision asked about. */
const unreadable = (store: HunchStore): string => {
  const files = store.unreadableDecisionFiles();
  return files.length ? `\n⚠ ${files.length} decision file(s) could not be read, so this may be wrong: ${files.slice(0, 5).join(", ")}${files.length > 5 ? ", …" : ""}. Look for merge conflict markers.` : "";
};

/** Names the files repoFiles() did not keep, so a mistyped path is not dropped in silence. */
const leftOut = (files: readonly string[] | undefined, root: string): string => {
  const outside = (files ?? []).filter((f) => f.trim() && !repoFiles([f], root).length);
  return outside.length ? ` Left out, not in this repository: ${outside.join(", ")}.` : "";
};

/** The file-evidence field, if any, each nuryel_write facet carries: related_files
 *  for decisions, affected_files for findings/bugs, and scope (the glob list a
 *  constraint applies to — the same role hunch_record_correction's
 *  scope_hint_file plays) for constraints. A TOTAL map over StateFacet, not an
 *  open-ended ternary chain: adding a facet to STATE_FACETS without adding it
 *  here is a compile error, not a silent gap. null means the facet carries no
 *  comparable field and is left unguarded rather than inventing one. Exported so
 *  tests can assert the mapping directly instead of only probing it through live
 *  misroute behavior. */
export const FILE_EVIDENCE_FIELD: Record<StateFacet, string | null> = {
  decisions: "related_files",
  findings: "affected_files",
  bugs: "affected_files",
  constraints: "scope",
  receipts: null,
  commitments: null,
  derived: null,
  entities: null,
  relationships: null,
  conventions: null,
};

/** `record` is caller-supplied z.record(string, unknown) — defensive by
 *  construction, so anything other than an array of strings reads as no
 *  evidence instead of throwing. */
export function fileEvidenceFor(facet: StateFacet, record: Record<string, unknown>): string[] {
  const field = FILE_EVIDENCE_FIELD[facet];
  if (!field) return [];
  const value = record[field];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** The misrouteGuard `subject` for a nuryel_write call, matching the
 *  "<kind> \"<label>\"" style hunch_record_decision/_correction/_finding use for
 *  the same refusal text. Constraints have no title, only a statement. */
function nuryelWriteSubject(facet: StateFacet, record: Record<string, unknown>): string {
  const labelField = facet === "decisions" || facet === "findings" || facet === "bugs" ? "title" : facet === "constraints" ? "statement" : null;
  const label = labelField ? record[labelField] : undefined;
  const kind = facet.endsWith("s") ? facet.slice(0, -1) : facet;
  return `${kind}${typeof label === "string" ? ` "${label.slice(0, 60)}"` : ""} (nuryel_write)`;
}

/** Where a capture keyed to a storage home actually lands. Centralized so every
 *  destination-reporting call site agrees: hunch_policy_upgrade_correction once computed
 *  its own home but reported the public root regardless, misreporting a private-homed proof. */
const destinationRoot = (home: "public" | "private", store: HunchStore, root: string): string =>
  home === "private" && store.privateDir ? store.privateDir : root;

// Read-side token budgets: every tool result is injected into a Claude Code
// session, so an uncapped list pollutes the context window. Cap each list to its
// highest-signal head (records are pre-sorted by severity/confidence) and tell the
// caller what was withheld rather than truncating silently.
/** How long a call for another worktree waits for the calls already running. */
const ROOT_WAIT_MS = 20_000;
/** What the graph leaves out, wherever dependents are counted. */
const NOT_FOLLOWED = "Calls through an object's methods may be missing.";
/** Other worktrees kept ready beside the home root. */
const PARKED_ROOTS = 4;
const TIMELINE_CAP = 25;
const DEP_CAP = 25; // dependents in hunch_get_dependents
const NEAR_CAP = 12; // invariants of dependents in hunch_blast_radius, the most severe first
const QUERY_HITS = 8; // hunch_query matches (was 12)
const FINDINGS_CAP = 12; // hunch_findings listing
const FINDINGS_MAX = 50; // hunch_findings limit ceiling
const FINDING_GIST_CHARS = 200; // list view: first sentence, clipped
const FINDING_GIST_MIN = 60; // keep reading past a dateline like "Observed 2026-09-14."
const NOT_A_SENTENCE_END = /(?:\b(?:e\.g|i\.e|vs|etc|cf|approx|incl)|^\d+|\s\d+)\.$/i;
/** The list view's gist of an observation: whole sentences until the gist says
 *  something (≥ FINDING_GIST_MIN chars), clipped to FINDING_GIST_CHARS. A
 *  period after an abbreviation or a list number is not a sentence end. */
export const firstSentence = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  const ends = /[.!?](?=\s|$)/g;
  let cut = flat.length;
  for (let m = ends.exec(flat); m; m = ends.exec(flat)) {
    const end = m.index + 1;
    if (NOT_A_SENTENCE_END.test(flat.slice(0, end))) continue;
    if (end >= FINDING_GIST_MIN) { cut = end; break; }
  }
  const gist = flat.slice(0, cut);
  return gist.length > FINDING_GIST_CHARS ? `${gist.slice(0, FINDING_GIST_CHARS - 1)}…` : gist;
};
const SEV_BUG: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

const EXECUTION_OBLIGATION_SCHEMA = z.object({
  id: z.string(),
  origin: z.enum(["memory", "episode", "manual"]),
  category: z.enum(["evidence", "behavior", "types", "serialization", "compatibility", "other"]),
  phase: z.enum(["session", "after-edit"]),
  description: z.string(),
  command_alternatives: z.array(z.array(z.string())),
  expected: z.object({
    success: z.boolean(),
    output_includes: z.array(z.string()).optional(),
    output_excludes: z.array(z.string()).optional(),
  }),
});

const LANDSCAPE_SELECTION_RECEIPT_SCHEMA = z.object({
  selectionReason: z.enum(["exact-target", "task-match", "orientation-root", "graph-neighbor", "graph-connection"]),
  selectionRank: z.number().int().positive(),
  rank: z.number().int().positive(),
  deliveryReason: z.literal("ranked"),
  required: z.literal(false),
  blocking: z.literal(false),
  provenanceStatus: z.literal("current"),
  tokenCost: z.number().int().positive(),
});

const LANDSCAPE_FRAGMENT_SCHEMA = z.object({
  schema: z.literal("hunch.landscape-fragment/1"),
  authority: z.literal("human_confirmed"),
  target: z.string(),
  resources: z.array(LANDSCAPE_SELECTION_RECEIPT_SCHEMA.extend({ record: ResourceSchema })),
  relationships: z.array(LANDSCAPE_SELECTION_RECEIPT_SCHEMA.extend({
    selectionReason: z.literal("graph-connection"),
    record: EdgeSchema,
  })),
  omitted: z.array(z.object({
    kind: z.enum(["resources", "relationships"]),
    recordId: z.string(),
    reason: z.enum(["budget", "stale-provenance", "endpoint-not-delivered", "landscape-cap"]),
    detail: z.string(),
  })),
  reviewIds: z.array(z.string()),
  discoveryHashes: z.array(z.string()),
  sourceRevisions: z.array(z.string()),
  fragmentHash: z.string(),
});

/** Public MCP shape for the canonical delivery envelope. Keeping the schema on
 *  the tool means orchestrators can consume receipt facts without scraping the
 *  backward-compatible text block. */
const DELIVERY_OUTPUT_SCHEMA = z.object({
  schema_version: z.literal("hunch.delivery-envelope/1"),
  profile: z.enum(DELIVERY_PROFILES),
  ranking_policy: z.enum(ACCEPTED_DELIVERY_PROFILE_POLICIES),
  receipt_id: z.string().regex(/^hdr_[a-f0-9]{24}$/),
  text: z.string(),
  delivered: z.array(z.object({
    kind: z.enum(["constraints", "decisions", "bugs", "findings", "resources", "relationships"]),
    record_id: z.string(),
    rank: z.number().int().positive(),
    delivery_reason: z.enum(["ranked", "blocking-reserved"]),
    provenance_status: z.enum(["current", "unverified", "stale"]),
    token_cost: z.number().int().nonnegative(),
  })),
  hypotheses: z.array(z.object({
    kind: z.literal("decision"),
    record_id: z.string(),
    rank: z.number().int().positive(),
    why: z.string(),
    where: z.array(z.string()),
    historical_pattern: z.string(),
    verify: z.string(),
    disprove: z.string(),
    obligations: z.array(EXECUTION_OBLIGATION_SCHEMA),
  })),
  obligations: z.array(EXECUTION_OBLIGATION_SCHEMA),
  supplements: z.array(z.object({
    id: z.string(),
    kind: z.string(),
    delivered: z.boolean(),
    reason: z.enum(["supplemental", "budget", "empty", "abstained"]),
    rank: z.number().int().positive(),
    token_cost: z.number().int().nonnegative(),
  })),
  omitted: z.array(z.object({
    kind: z.enum(["constraints", "decisions", "bugs", "findings", "resources", "relationships"]),
    record_id: z.string(),
    reason: z.enum(["budget", "stale-provenance", "retired", "actionability-cap", "endpoint-not-delivered", "landscape-cap", "profile-cap", "low-confidence", "insufficient-context", "low-relevance"]),
    detail: z.string(),
  })),
  // The per-record list above is a SAMPLE on MCP (see compactOmissions); these
  // two carry the whole picture in constant size. Optional: the CLI envelope
  // keeps its full list and omits them.
  omitted_total: z.number().int().nonnegative().optional(),
  omitted_truncated: z.boolean().optional(),
  omitted_by_reason: z.record(z.string(), z.number().int().positive()).optional(),
  landscape: LANDSCAPE_FRAGMENT_SCHEMA.nullable(),
  budget_tokens: z.number().int().nonnegative(),
  used_chars: z.number().int().nonnegative(),
  accounted_chars: z.number().int().nonnegative(),
  blocking_overflow: z.boolean(),
  abstention: z.object({
    active: z.boolean(),
    withheld: z.number().int().nonnegative(),
    reasons: z.object({
      "low-confidence": z.number().int().nonnegative(),
      "insufficient-context": z.number().int().nonnegative(),
      "low-relevance": z.number().int().nonnegative(),
    }),
    retry_hint: z.string().nullable(),
  }),
});

/** What tools/list advertises for hunch_context (#368). The landscape fragment embeds
 *  the full Resource and Edge record schemas (~7k of the ~13k chars), which every
 *  schema-loading host would pay on every session; it is advertised by its identity
 *  fields only. The handler still parses the result with the full
 *  DELIVERY_OUTPUT_SCHEMA, so the delivered shape is exactly as strict as before. */
const receiptRow = <T extends z.ZodRawShape>(shape: T) => z.array(z.object(shape).passthrough());
const DELIVERY_ADVERTISED_OUTPUT_SCHEMA = DELIVERY_OUTPUT_SCHEMA.extend({
  // Each list is advertised by the fields a caller keys on. The rest of a row (the handler still
  // checks all of it) cost every session about 1,100 tokens and says nothing about making the call.
  delivered: receiptRow({ kind: z.string(), record_id: z.string() }),
  hypotheses: receiptRow({ record_id: z.string() }),
  obligations: receiptRow({ id: z.string() }),
  supplements: receiptRow({ id: z.string(), kind: z.string() }),
  omitted: receiptRow({ record_id: z.string(), reason: z.string() }),
  abstention: z.object({ active: z.boolean() }).passthrough(),
  landscape: z.object({
    schema: z.literal("hunch.landscape-fragment/1"),
    target: z.string(),
    fragmentHash: z.string(),
  }).passthrough().nullable(),
});

const CHANGE_IDENTITY_OUTPUT_SCHEMA = z.object({
  schema: z.literal(CHANGE_IDENTITY_SCHEMA_VERSION),
  algorithm: z.literal(CHANGE_IDENTITY_ALGORITHM),
  change_id: z.string().regex(/^hchg_[a-f0-9]{24}$/),
  base_revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  head_revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  base_tree: z.string().regex(/^[a-f0-9]{40,64}$/),
  head_tree: z.string().regex(/^[a-f0-9]{40,64}$/),
  delta_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  patch_id: z.string().regex(/^[a-f0-9]{40,64}$/).nullable(),
  file_count: z.number().int().positive().max(16_384),
  paths_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  content_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

const PROJECT_DNA_EVIDENCE_SCHEMA = z.object({
  kind: z.enum(["git-history", "committed-file"]),
  ref: z.string(),
  revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  content_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  sample_count: z.number().int().positive(),
  provenance: z.literal("committed-repository"),
  visibility: z.literal("repository"),
});

const PROJECT_DNA_PROFILE_OUTPUT_SCHEMA = z.object({
  schema: z.literal(PROJECT_DNA_SCHEMA_VERSION),
  profile_id: z.string().regex(/^pdna_[a-f0-9]{24}$/),
  repository_id: z.string().regex(/^pdnar_[a-f0-9]{24}$/),
  repository_revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  history_sample_count: z.number().int().nonnegative(),
  source_files: z.array(z.string()),
  traits: z.array(z.object({
    id: z.string().regex(/^pdnat_[a-f0-9]{20}$/),
    category: z.enum(PROJECT_DNA_CATEGORIES),
    key: z.string(),
    claim: z.string(),
    confidence: z.number().min(0).max(1),
    observation_state: z.literal("observed"),
    freshness: z.literal("current"),
    contradiction: z.literal("none"),
    evidence: z.array(PROJECT_DNA_EVIDENCE_SCHEMA),
  })),
  content_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

const PROJECT_DNA_MATCH_OUTPUT_SCHEMA = z.object({
  schema: z.literal(PROJECT_DNA_MATCH_SCHEMA_VERSION),
  match_id: z.string().regex(/^pdnam_[a-f0-9]{24}$/),
  profile_id: z.string().regex(/^pdna_[a-f0-9]{24}$/),
  repository_id: z.string().regex(/^pdnar_[a-f0-9]{24}$/),
  repository_revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  artifact_kind: z.enum(["commit", "pull_request", "issue", "message"]),
  score: z.number().min(0).max(100).nullable(),
  applicable_checks: z.number().int().nonnegative(),
  checks: z.array(z.object({
    trait_id: z.string().regex(/^pdnat_[a-f0-9]{20}$/),
    key: z.string(),
    applicable: z.boolean(),
    passed: z.boolean().nullable(),
    weight: z.number().int().positive(),
    detail: z.string(),
  })),
  content_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

const PROJECT_DNA_DELTA_OUTPUT_SCHEMA = z.object({
  schema: z.literal(PROJECT_DNA_DELTA_SCHEMA_VERSION),
  delta_id: z.string().regex(/^pdnad_[a-f0-9]{24}$/),
  repository_id: z.string().regex(/^pdnar_[a-f0-9]{24}$/),
  from_profile_id: z.string().regex(/^pdna_[a-f0-9]{24}$/),
  to_profile_id: z.string().regex(/^pdna_[a-f0-9]{24}$/),
  from_revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  to_revision: z.string().regex(/^[a-f0-9]{40,64}$/),
  changes: z.array(z.object({
    key: z.string(),
    kind: z.enum(["added", "removed", "evidence_changed", "confidence_changed"]),
    before_trait_id: z.string().regex(/^pdnat_[a-f0-9]{20}$/).nullable(),
    after_trait_id: z.string().regex(/^pdnat_[a-f0-9]{20}$/).nullable(),
    before_confidence: z.number().min(0).max(1).nullable(),
    after_confidence: z.number().min(0).max(1).nullable(),
  })),
  changed: z.boolean(),
  content_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

/** Return the same human-readable brief older clients consume plus the exact
 *  machine-readable envelope. Receipt recording is deliberately best-effort:
 *  recordServed never throws, so telemetry can never cost a delivery. */
function deliveredContext(
  root: string,
  target: string,
  envelope: DeliveryEnvelope,
  sessionId?: string,
): ToolResult {
  // Validate before recording: if a future envelope change drifts from the
  // advertised MCP contract, the SDK will reject the call and the local ledger
  // must not claim that response was served.
  const structuredContent = DELIVERY_OUTPUT_SCHEMA.parse(envelope);
  if (sessionId) {
    const state = armExecutionObligations(loadPipelineState(sessionId), structuredContent.obligations, { replaceOrigin: "memory" });
    savePipelineState(sessionId, state);
  }
  recordServed(root, [
    ...structuredContent.delivered.map((item) => ({
      event: "served" as const,
      kind: item.kind,
      record_id: item.record_id,
      target,
      session_id: sessionId,
      rank: item.rank,
      delivery_reason: item.delivery_reason,
      provenance_status: item.provenance_status,
      token_cost: item.token_cost,
      delivery_profile: structuredContent.profile,
      ranking_policy: structuredContent.ranking_policy,
    })),
    // Delivered task lines are receipts too: they feed access-based recency.
    ...envelope.supplements.filter((s) => s.kind === "recent-task" && s.delivered).map((s) => ({
      event: "served" as const, kind: "tasks", record_id: s.id, target, session_id: sessionId,
      rank: s.rank, delivery_reason: "supplemental", token_cost: s.token_cost,
      delivery_profile: structuredContent.profile, ranking_policy: structuredContent.ranking_policy,
    })),
  ]);
  return {
    content: [{ type: "text", text: structuredContent.text }],
    structuredContent: compactEnvelope(structuredContent),
  };
}

/** What the MCP result names per record: enough to drill down (hunch_why), no
 *  more. A host shows the model either `content` or `structuredContent`, and
 *  `text` is the only brief a structured-only host sees, so every other field
 *  repeats what the brief already says; rank, costs and provenance stay in the
 *  receipt. Undelivered supplements are dropped (the brief never showed them). */
export function compactEnvelope(envelope: z.infer<typeof DELIVERY_OUTPUT_SCHEMA>): z.infer<typeof DELIVERY_ADVERTISED_OUTPUT_SCHEMA> {
  return {
    ...compactOmissions(envelope),
    delivered: envelope.delivered.map(({ kind, record_id }) => ({ kind, record_id })),
    supplements: envelope.supplements.filter((s) => s.delivered).map(({ id, kind, delivered }) => ({ id, kind, delivered })),
  };
}

/** Omitted records the MCP result names individually; the rest are counted. */
const OMITTED_SAMPLE = 5;

/** The budget must govern the whole tool result, not only the brief: a host
 *  that shows the model structuredContent otherwise pays for one repeated
 *  sentence per withheld record (104 of them measured on this repo, issue #371).
 *  Keep a few ids — round-robin across reasons so every reason the brief cites
 *  keeps an id to pass to hunch_why, budget first — and count all of them by
 *  reason. Runs after recordServed and after the full envelope validated, so
 *  receipts and receipt_id are unchanged. */
export function compactOmissions(envelope: z.infer<typeof DELIVERY_OUTPUT_SCHEMA>): z.infer<typeof DELIVERY_ADVERTISED_OUTPUT_SCHEMA> {
  const groups = new Map<string, typeof envelope.omitted>();
  for (const item of envelope.omitted) groups.set(item.reason, [...(groups.get(item.reason) ?? []), item]);
  const byReason: Record<string, number> = {};
  for (const [reason, items] of groups) byReason[reason] = items.length;
  const order = [...groups.keys()].sort((left, right) => Number(right === "budget") - Number(left === "budget") || left.localeCompare(right));
  const sample: Array<Omit<(typeof envelope.omitted)[number], "detail">> = [];
  for (let depth = 0; sample.length < OMITTED_SAMPLE && sample.length < envelope.omitted.length; depth++) {
    for (const reason of order) {
      const item = groups.get(reason)![depth];
      // The per-record detail sentence is left out: hunch_why(record_id) explains it.
      if (item && sample.length < OMITTED_SAMPLE) sample.push({ kind: item.kind, record_id: item.record_id, reason: item.reason });
    }
  }
  return {
    ...envelope,
    omitted: sample,
    omitted_total: envelope.omitted.length,
    omitted_truncated: sample.length < envelope.omitted.length,
    omitted_by_reason: byReason,
  };
}

// Capture-session tokens live in src/core/capturetoken.ts (pure + testable). These
// thin wrappers bind the process clock and id source at the call site (§5 Stage 1).
const issueCaptureToken = (): string => issueToken(randomUUID, Date.now());
const consumeCaptureToken = (token: string | undefined): boolean => consumeToken(token, Date.now());

/** A consumed capture token proves the interview protocol was issued — inside the agent's
 *  own channel — not that a human answered. Human authority needs a human act the agent
 *  cannot perform: here, an MCP elicitation the CLIENT shows the user (standard protocol,
 *  capability-detected, so no client-specific behavior). A client without form
 *  elicitation, a failed/timed-out request, decline, cancel, or an unchecked box all
 *  leave the write as agent testimony. */
type HumanConfirmation = "confirmed" | "declined" | "unavailable";
async function askHumanToConfirm(server: McpServer, message: string): Promise<HumanConfirmation> {
  if (!server.server.getClientCapabilities()?.elicitation?.form) return "unavailable";
  try {
    const answer = await server.server.elicitInput({ mode: "form", message, requestedSchema: HUMAN_CONFIRMATION_SCHEMA });
    return isHumanConfirmationAnswer(answer) ? "confirmed" : "declined";
  } catch {
    return "unavailable";
  }
}

function unconfirmedReason(c: HumanConfirmation): string {
  return c === "declined"
    ? "the human did not confirm it in the client prompt"
    : "this client could not ask the human to confirm it (no MCP form elicitation, or the request failed)";
}

const clipForPrompt = (s: string, max = 400): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Whether a re-record changes what a human signed: every field except bookkeeping
 *  (provenance, date, valid_from). Fails closed: a field added to Decision later counts
 *  as substance until it is named here. Absent, null and empty-array values are equal;
 *  compared as canonical JSON, so nested key order never counts (#460). */
const DECISION_BOOKKEEPING = new Set(["provenance", "date", "valid_from"]);
export function decisionSubstanceChanged(before: Decision, after: Decision): boolean {
  const norm = (v: unknown): unknown => (v === undefined || (Array.isArray(v) && v.length === 0) ? null : v);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !DECISION_BOOKKEEPING.has(k)).sort();
  const substance = (d: Decision) => canonicalJson(keys.map((k) => [k, norm((d as Record<string, unknown>)[k])]));
  return substance(before) !== substance(after);
}

/** The interrogation protocol returned by hunch_capture_decision. With `deciding`,
 *  the choice is NOT yet made: the verdict loop runs first so the record's
 *  alternatives_rejected are attacks that actually ran — not post-hoc fiction. */
function grillingProtocol(topic: string | undefined, token: string, deciding = false): string {
  const verdict = [
    "The decision is NOT yet made — run the VERDICT LOOP first (one question at a time), then the grilling rules below.",
    "",
    "VERDICT LOOP:",
    "A. SPLIT — one separable call per verdict, one topic per call. If the ask bundles several decisions, split and run each.",
    "B. CANDIDATES — elicit at least TWO real options (include do-nothing when sane). One candidate = anchoring; keep asking.",
    "C. ATTACK — attack each candidate from INDEPENDENT lenses: product, technical, strategy, economics, and self-consistency (does it contradict a recorded decision or constraint? cite dec_/con_ ids). Every attack cites evidence observed this session; no evidence → mark it plausible and weigh it less.",
    "D. CONVERGE — two or more independent landing attacks kill a candidate. Keep the FAILED attacks too — they are the tested-safe surface; fold them into context. No convergence → prefer the candidate whose failure is REVERSIBLE.",
    "E. TRIPWIRES — for each rejected candidate, ask what future evidence would make it right after all; embed it in the rejected alternative ('rejected X — revisit if Y').",
    "",
    "",
  ].join("\n");
  return (deciding ? verdict : "") + [
    "You are capturing an engineering decision into Hunch's graph. Run the GRILLING LOOP, then commit.",
    "",
    "RULES:",
    `1. ${GRILL_ONE_AT_A_TIME}`,
    `2. Confirm the TOPIC anchor with the human before committing${topic ? ` (proposed: "${topic}")` : ""}. Exactly one topic per decision; if it spans two, split into two captures.`,
    "3. Capture REJECTED alternatives explicitly — for each, what it was and why not. This is what makes the decision enforceable (Veto/drift check against it).",
    `4. Commit with hunch_record_decision, passing capture_token:"${token}" and the confirmed topic. The artifact is the graph write, not prose. The token is not a human signature: Hunch asks the human to confirm in the client when the client supports it; otherwise the record stays agent testimony until the human runs the \`hunch review --confirm <id>\` command the response prints.`,
    "5. On CONFLICT with an existing live decision for the topic, do NOT auto-supersede — Hunch refuses and presents both; let the human choose to supersede (link), split the topic, or discard.",
    "",
    "Required before commit: topic, title, decision, context (the rationale/why), alternatives_rejected. Missing any → keep grilling.",
  ].join("\n");
}

/** Deterministic quality nudge for a freshly recorded ACCEPTED decision: an
 *  unattacked record (no rejected alternatives) or rejections without a
 *  "revisit if" flip condition get ONE advisory line — never a gate. */
function qualityNudge(rec: Decision): string {
  if (rec.status !== "accepted") return "";
  if (!rec.alternatives_rejected.length) {
    return `\n\n△ Unattacked record: no alternatives_rejected. The graph can only veto what was explicitly rejected — next time run hunch_capture_decision(deciding:true) so rejections come from attacks that actually ran.`;
  }
  if (!rec.alternatives_rejected.some((a) => /revisit if/i.test(a))) {
    return `\n\n△ Tip: none of the ${rec.alternatives_rejected.length} rejected alternative(s) carries a "revisit if …" flip condition — embed one per rejection so a future session knows when the call expires.`;
  }
  return "";
}

/** Resolve a free-form target (symbol id, name, or file path) to symbol records using
 *  tiered matching — exact id, then exact name, then exact file, then a path-segment-anchored
 *  suffix. Shared with HunchStore.why() through matchSymbolsTiered so the two never disagree. */
export function resolveSymbols(store: HunchStore, target: string): Symbol[] {
  // An absolute path (an agent's verbatim edit-payload path) must match the repo-relative
  // stored file paths (issue #296).
  target = repoRelativeTarget(target, store.publicRoot);
  const syms = store.json.loadAll("symbols");
  const components = store.json.loadAll("components");
  // A target that IS a real path (has a symbol, is covered by an indexed
  // component even with zero symbols — README.md, package.json, ... — or, last
  // resort, is a real working-tree file the index cannot see at all, issue
  // #334) never falls through to the suffix tier: bare `endsWith` matched
  // unrelated files that merely end in the same characters — "db.ts" matched
  // "mongodb.ts" (issue #300), and a same-basename file in another directory
  // leaked its rules onto a real target with no symbols of its own (issue
  // #299). `store.isKnownPath` is the one definition of that question; it is
  // asked here over the PUBLIC graph only, matching the records resolved below.
  const indexed = store.isKnownPath(target, { symbols: syms, components });
  return matchSymbolsTiered(target, syms, indexed);
}

/** Resolve a target to canonical indexed file path(s) (for file-granular blast
 *  radius). Falls back to the literal target so direct-scope checks still run. */
export function resolveFiles(store: HunchStore, target: string): string[] {
  const files = new Set(resolveSymbols(store, target).map((s) => s.file));
  return files.size ? [...files] : [repoRelativeTarget(target, store.publicRoot)];
}

type PreparedRoot = {
  root: string;
  teamFile: string;
  teamAdvertised: boolean;
  startupTeamConfig: ReturnType<typeof readTeamConfig>;
  startupTeamRoute: ReturnType<typeof teamRemoteContract>;
  store: HunchStore;
  nextRemotePullAt: number;
  consecutivePullFailures: number;
  indexedSourceStamp: string | undefined;
};

function pullBackoff(status: HunchPullStatus, finishedAt: number, failures: number): {
  nextRemotePullAt: number;
  consecutivePullFailures: number;
} {
  if (status === "updated" || status === "current") {
    return { consecutivePullFailures: 0, nextRemotePullAt: finishedAt + 1_000 };
  }
  if (status === "busy") {
    return { consecutivePullFailures: failures, nextRemotePullAt: finishedAt + 100 };
  }
  if (status === "unconfigured" || status === "empty") {
    return { consecutivePullFailures: 0, nextRemotePullAt: finishedAt + 30_000 };
  }
  const consecutivePullFailures = Math.min(failures + 1, 6);
  return {
    consecutivePullFailures,
    nextRemotePullAt: finishedAt + Math.min(30_000, 1_000 * (2 ** (consecutivePullFailures - 1))),
  };
}

function rebuildFreshIndex(store: HunchStore): string | undefined {
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = store.sourceStamp();
    store.reindexIfMoved();
    if (store.indexBehind) return undefined; // the next call tries again
    const after = store.sourceStamp();
    if (before === after) return after;
  }
  return undefined;
}

/** Prepare and validate a complete root context before publishing it to handlers.
 *  A failed re-home therefore leaves the previous graph fully active. `deferSync`
 *  keeps the validation but leaves the overlay pull and reindex to the caller, so
 *  a slow remote or a large overlay cannot hold up the MCP handshake. */
function prepareRoot(root: string, explicitOverlay: boolean, requireIndex: boolean, deferSync = false): PreparedRoot {
  // Team auto-discovery: a committed .hunch/team.json advertises the shared store — a
  // fresh clone (a new teammate, a headless agent, a CI workflow) wires itself BEFORE the
  // store is constructed, so every consumer resolves the same single source of truth.
  // Once that declaration is present it is fail-closed: starting against the public
  // graph after an invalid config, failed first clone, or dead pointer would let both
  // reads and writes silently escape the team's memory spine.
  const teamFile = join(hunchPaths(root).hunch, "team.json");
  const teamAdvertised = !explicitOverlay && existsSync(teamFile);
  const startupTeamConfig = teamAdvertised ? readTeamConfig(root) : null;
  if (teamAdvertised && !startupTeamConfig) {
    throw new Error(".hunch/team.json is invalid or unsafe; refusing to start MCP on public memory");
  }
  ensureTeamOverlay(root);
  const store = new HunchStore(hunchPaths(root));
  try {
    const overlayWarning = store.overlayResolutionWarning(explicitOverlay && existsSync(teamFile));
    if (overlayWarning) console.error(`[hunch-mcp] ⚠ ${overlayWarning}`);
    if (startupTeamConfig && (store.mode !== "shared"
      || !store.privateDir
      || !existsSync(store.privateDir)
      || !teamWiringConsented(root, startupTeamConfig, store.privateDir)
      || !overlayMatchesTeamRemote(root, join(store.privateDir, "..")))) {
      const consented = !!store.privateDir && teamWiringConsented(root, startupTeamConfig, store.privateDir);
      if (!consented && !isTeamStoreTrusted(root, startupTeamConfig)) throw new Error(untrustedTeamStoreMessage(startupTeamConfig));
      throw new Error("the advertised team memory store is unavailable or tracks a different remote; refusing to start MCP on another graph");
    }
    const startupTeamRoute = teamAdvertised && store.privateDir
      ? teamRemoteContract(root, join(store.privateDir, ".."))
      : null;
    if (startupTeamRoute) pinSharedRemote(store, startupTeamRoute);

    let nextRemotePullAt = 0;
    let consecutivePullFailures = 0;
    if (store.privateDir && !deferSync) {
      try {
        const { status, detail } = pullHunchStatusDetailed(store.privateDir, {
          remote: startupTeamRoute ?? advertisedTeamRemoteContract(root, join(store.privateDir, "..")),
        });
        if (detail) console.error(`[hunch-mcp] team memory pull failed (${describePullFailure(detail)})`);
        ({ nextRemotePullAt, consecutivePullFailures } = pullBackoff(status, Date.now(), 0));
      } catch {
        // Offline / no remote — proceed with the validated local store.
      }
    }

    let indexedSourceStamp: string | undefined;
    if (!deferSync) {
      try {
        indexedSourceStamp = rebuildFreshIndex(store);
      } catch (error) {
        if (requireIndex) throw error;
        console.error("[hunch-mcp] reindex on startup failed:", (error as Error).message);
      }
    }

    return {
      root,
      teamFile,
      teamAdvertised,
      startupTeamConfig,
      startupTeamRoute,
      store,
      nextRemotePullAt,
      consecutivePullFailures,
      indexedSourceStamp,
    };
  } catch (error) {
    store.close();
    throw error;
  }
}

export type RootControlledServer = {
  server: McpServer;
  getRoot: () => string;
  setRoot: (next: string) => void;
  /** True when the root was pinned at launch (`hunch mcp --root`): client roots and per-call
   *  `cwd` hints are ignored, so a served partition stays the partition whatever workspace
   *  the client opened. */
  pinned: boolean;
  /** Drop a swap parked by `setRoot` while a request was in flight. The roots
   *  wiring calls this when a LATER resolution is ambiguous, so a stale parked
   *  swap can never apply after the client stopped unambiguously advertising it. */
  cancelPendingRoot: () => void;
  /** Run the startup pull and reindex held back by `deferStartupSync`, unless a tool
   *  call already took them over or the server closed. */
  runStartupSync: () => void;
};

export interface RootControlOptions {
  /** Serve exactly `initialRoot`; never re-home to client roots or `cwd` hints. */
  pinned?: boolean;
  /** Validate the root now but pull and reindex after construction: on the first tool
   *  call or `runStartupSync`, whichever comes first. */
  deferStartupSync?: boolean;
}

/** Delivered to every MCP client at initialize — the one grounding channel that
 * needs no host hook or instruction file. Host-neutral by design (con_e04226bd05);
 * per-host prose (CLAUDE.md, AGENTS.md) and hooks add to it, never replace it. */
export const MCP_INSTRUCTIONS = [
  "Hunch is this repository's engineering memory: decisions, bug history, invariants, components, with provenance.",
  "When the host's prompt hook opened the task, each file's rules arrive by themselves when you work on it: a small change needs no hunch_* call, and a larger one, or one whose history matters, needs one hunch_context(target, task_id) with the printed task_id. Otherwise, per user task: (1) hunch_context(target, title) FIRST, before reading or editing, for the file, symbol, or task phrase: it starts the task and returns its task_id; (2) hunch_check_constraints(scope) before editing shared code; (3) hunch_task(action:\"finish\", task_id) before the final response, showing its contribution card. Finish is not needed only when the prompt hook opened the task AND its instruction said the stop hook closes it. A task you started is always finished by you.",
  "Then by moment: hunch_why(target) for rationale and rejected alternatives, its view \"bugs\" before fixing a failure, hunch_record_correction when a human corrects you, hunch_record_decision for a decision the human makes; record only what the human decides or corrects, or is still weighing (hunch_record_finding with thinking).",
  "Hosts without lifecycle hooks (Windsurf, Cursor, or Codex before its hooks are trusted) receive no automatic grounding: call these tools yourself.",
].join("\n");

/** The same contract as MCP_INSTRUCTIONS, compressed. Chosen when the server is built;
 *  the default (lean_grounding switch, src/core/hookSwitches.ts). */
export const MCP_INSTRUCTIONS_LEAN = [
  "Hunch: this repository's engineering memory (decisions, bugs, invariants, components).",
  "If the host's prompt hook opened the task, each file's rules, decisions and past bugs arrive by themselves when you work on it: start with no hunch_* call. Only without that hook, before reading or editing: hunch_context(target, title), which starts the task; hunch_check_constraints(scope) before editing shared code.",
  "hunch_why(target) for rationale, its view \"bugs\" before fixing a failure; hunch_record_correction when a human corrects you, hunch_record_decision for a human's decision. Record only what the human decides or corrects, or is still weighing (hunch_record_finding with thinking).",
  "Finish with hunch_task(action:\"finish\", task_id) unless the prompt hook opened the task AND its instruction said the stop hook closes it. A task you started is always finished by you.",
  "Hosts without lifecycle hooks get no automatic grounding: call these tools yourself.",
].join("\n");

export function mcpInstructions(root?: string): string {
  const text = leanGroundingEnabled(root) ? MCP_INSTRUCTIONS_LEAN : MCP_INSTRUCTIONS;
  const behind = root ? hooksLeftBehind(root) : [];
  const stranded = root && memoryStranded(root) ? "\nNew memory is not reaching this repository's commits: its pre-commit hook lacks Hunch's lines (a hook manager may have rewritten it). Tell the user once: `hunch init` puts them back or prints what to add." : "";
  return behind.length ? `${text}${stranded}\nGit ignores ${behind.join(" and ")}, so this checkout may have no lifecycle hooks. If no prompt hook opened a task, tell the user once: running \`hunch init\` here makes memory arrive by itself.` : text + stranded;
}

export function buildServerWithRootControl(initialRoot: string, options: RootControlOptions = {}): RootControlledServer {
  const pinned = options.pinned === true;
  const explicitOverlay = !!process.env.HUNCH_PRIVATE_DIR?.trim();
  let startupPullPending = options.deferStartupSync === true;
  const initial = prepareRoot(initialRoot, explicitOverlay, false, startupPullPending);
  let root = initial.root;
  let teamFile = initial.teamFile;
  let teamAdvertised = initial.teamAdvertised;
  let startupTeamConfig = initial.startupTeamConfig;
  let startupTeamRoute = initial.startupTeamRoute;
  let store = initial.store;
  let nextRemotePullAt = initial.nextRemotePullAt;
  let consecutivePullFailures = initial.consecutivePullFailures;
  // Consecutive FAILED forced pulls (any subject); reset by any fresh pull.
  let forcedFailureStreak = 0;
  // When the last fresh pull (ordinary or forced) finished; a forced failure
  // older than this is never reused, since team memory was refreshed since.
  let lastFreshPullAt = 0;
  let indexedSourceStamp = initial.indexedSourceStamp;

  const matchesStartupTeamRoute = (): boolean => {
    if (!teamAdvertised || !store.privateDir || !startupTeamConfig || !startupTeamRoute) return !teamAdvertised;
    const currentTeamConfig = readTeamConfig(root);
    const currentTeamRoute = teamRemoteContract(root, join(store.privateDir, ".."));
    return !!currentTeamConfig && !!currentTeamRoute
      && sameRemoteUrl(startupTeamConfig.shared_repo, root, currentTeamConfig.shared_repo, root)
      && teamSharedRef(startupTeamConfig) === teamSharedRef(currentTeamConfig)
      && startupTeamRoute.ref === currentTeamRoute.ref
      && sameRemoteUrl(startupTeamRoute.fetchUrl, startupTeamRoute.urlCwd, currentTeamRoute.fetchUrl, currentTeamRoute.urlCwd)
      && sameRemoteUrl(startupTeamRoute.pushUrl, startupTeamRoute.urlCwd, currentTeamRoute.pushUrl, currentTeamRoute.urlCwd);
  };
  // Two-way sync (read side): pull the private overlay's remote on startup, so THIS machine's
  // session sees memory captured on other machines/worktrees before we index — making the
  // overlay genuinely one source of truth. Remote calls are bounded; request-time failures
  // back off exponentially instead of freezing every tool on the same unavailable remote.
  const notePull = (status: HunchPullStatus, finishedAt: number): void => {
    ({ nextRemotePullAt, consecutivePullFailures } =
      pullBackoff(status, finishedAt, consecutivePullFailures));
    if (teamPullIsFresh(status)) {
      forcedFailureStreak = 0;
      lastFreshPullAt = finishedAt;
    }
  };
  type TeamMemoryPullStatus = HunchPullStatus | "cooldown" | "not_shared";
  const pullTeamMemory = (force = false): TeamMemoryPullStatus => {
    if (!store.privateDir) return "not_shared";
    const now = Date.now();
    if (!force && now < nextRemotePullAt) return "cooldown";
    let status: HunchPullStatus;
    try {
      const pulled = pullHunchStatusDetailed(store.privateDir, {
        remote: startupTeamRoute ?? advertisedTeamRemoteContract(root, join(store.privateDir, "..")),
      });
      status = pulled.status;
      if (pulled.detail) console.error(`[hunch-mcp] team memory pull failed (${describePullFailure(pulled.detail)})`);
    } catch {
      status = "failed";
    }
    notePull(status, Date.now());
    return status;
  };
  // A source stamp is acknowledged ONLY after a stable, successful rebuild. If
  // another process changes the atomic JSON tree during the rebuild, retry once;
  // continued churn leaves the marker unset so the next request tries again.
  const refreshIndex = (): void => {
    indexedSourceStamp = rebuildFreshIndex(store);
  };
  const FORCED_PULL_RETRY_MS = 2_000;
  const FORCED_FAILURE_LIMIT = 3;
  type ForcedFailure = { at: number; status: TeamMemoryPullStatus; subject: string } | null;
  let lastForcedFailure: ForcedFailure = null;
  // True only during the synchronous prefix of a tool callback whose request
  // wrapper just pulled shared memory fresh (set/cleared around the callback).
  let requestPulledFresh = false;
  // An exact local miss in shared mode is an authority claim: local absence must
  // never be presented as team absence. Ordinary request pulls honour cooldown and
  // failure backoff, so bypass it once. Returns null after a fresh convergence
  // (the caller re-reads), else the explicit abstention to return instead.
  // Two throttles keep the synchronous fetch off the hot path: a miss in a
  // request whose ordinary pull already converged needs no second fetch, and a
  // forced pull that failed within FORCED_PULL_RETRY_MS for the SAME subject is
  // reused, not retried, so a client looping on one miss against a dead remote
  // cannot block stdio on each call. A different subject still fetches: a remote
  // restored moments later must converge for the next distinct read — until
  // FORCED_FAILURE_LIMIT forced pulls have failed in a row (any subject); then
  // misses reuse the last failure until the ordinary backoff window has passed.
  // Any fresh pull resets the streak (notePull).
  const confirmSharedMiss = (absenceClaim: string, subject: string): string | null => {
    let status: TeamMemoryPullStatus;
    if (requestPulledFresh) {
      status = "current";
    } else if (lastForcedFailure && lastForcedFailure.at > lastFreshPullAt && ((lastForcedFailure.subject === subject
      && Date.now() - lastForcedFailure.at < FORCED_PULL_RETRY_MS)
      || (forcedFailureStreak >= FORCED_FAILURE_LIMIT && Date.now() < nextRemotePullAt))) {
      status = lastForcedFailure.status;
    } else {
      status = pullTeamMemory(true);
      if (status === "cooldown" || status === "not_shared" || !teamPullIsFresh(status)) {
        lastForcedFailure = { at: Date.now(), status, subject };
        forcedFailureStreak++;
      } else {
        lastForcedFailure = null;
      }
    }
    if (status === "cooldown" || status === "not_shared" || !teamPullIsFresh(status)) {
      return `Shared team memory refresh is ${status}; Hunch cannot confirm that ${absenceClaim}. Retry when the shared store is available.`;
    }
    try {
      if (store.sourceStamp() !== indexedSourceStamp) refreshIndex();
    } catch {
      return `Shared team memory refreshed, but its derived index could not be rebuilt; Hunch cannot confirm that ${subject} is absent. Retry this read.`;
    }
    return null;
  };
  // Exact-id record reads (findings, corrections, imported ADRs, why-by-id): the
  // same confirmation, gated to shared mode. Null means "re-read; absence is
  // confirmed or the store is not shared", else the abstention to return instead.
  const confirmSharedRecord = (subject: string): string | null =>
    store.mode === "shared" && store.privateDir ? confirmSharedMiss(`${subject} is absent from shared team memory`, subject) : null;
  // Policy reads: confirm a local policy (or its referenced proof) miss against
  // fresh shared memory before the service reports "not found". Public-only reads
  // and non-shared stores never consult the team remote.
  const confirmSharedPolicy = (policyId: string, publicOnly: boolean | undefined): string | null => {
    if (publicOnly || store.mode !== "shared" || !store.privateDir) return null;
    const repository = new PolicyRepository(root, store);
    const policy = repository.getPolicy(policyId);
    if (policy && (!policy.proof || repository.getProof(policy.proof))) return null;
    const subject = policy ? `proof ${policy.proof} of policy ${policyId}` : `policy ${policyId}`;
    return confirmSharedMiss(`${subject} is absent from shared team memory`, subject);
  };
  // Resolve the embedder ONCE for this long-lived process (never throws; null when
  // the optional model isn't installed). The model then loads lazily on the first
  // hunch_query and stays warm — and hybridSearch degrades to FTS until then.
  const embedderReady = selectEmbedder();

  // Everyday tools by default; specialist groups by evidence, config, or env
  // (src/mcp/toolset.ts). Hidden tools are never registered, so tools/list is
  // exactly what the host can call.
  let hasPolicies = false;
  try { hasPolicies = new PolicyRepository(root, store).listPolicies().length > 0; } catch { /* unreadable policies: keep the group hidden */ }
  const toolset = resolveMcpToolset(root, { configSpec: readConfig(hunchPaths(root)).mcp_tools ?? null, pinned, hasPolicies });
  const hiddenTools = new Set(toolset.hidden);
  if (toolset.hidden.length) process.stderr.write(`[hunch-mcp] tool groups: ${toolset.groups.length ? toolset.groups.join(", ") : "core only"} (${toolset.source}); ${toolset.hidden.length} specialist tool(s) hidden — HUNCH_MCP_TOOLS=all or .hunch/config.json mcp_tools to expose\n`);
  const server = new McpServer({ name: "hunch", version: HUNCH_VERSION }, { instructions: mcpInstructions(root) });
  installLeanToolList(server, () => toolset.unlisted);
  let activeRequests = 0;
  let pendingRoot: string | null = null;
  let closed = false;
  // `root`, `store` and the rest are the context of the calls running now. `home` is where a
  // call without `cwd` belongs: the spawn root, or the root the client moved to. A `cwd` borrows
  // the server for its own call; the context it displaced is parked (database handle closed) so
  // coming back costs no pull and no rebuild.
  // canonicalRootPath: a case/8.3 spelling difference must not read as a DIFFERENT repo — that
  // closed the live store and re-prepared everything on every same-repo client connect (#54).
  const rootKey = (path: string): string => canonicalRootPath(findRoot(path));
  let active = canonicalRootPath(root);
  let home = active;
  let homeRoot = root;
  type RootContext = PreparedRoot & {
    startupPullPending: boolean; forcedFailureStreak: number; lastFreshPullAt: number; lastForcedFailure: ForcedFailure;
  };
  const parked = new Map<string, RootContext>();
  const enterRoot = (target: string): void => {
    if (target === active) return;
    const next: RootContext = parked.get(target)
      ?? { ...prepareRoot(target, explicitOverlay, true), startupPullPending: false, forcedFailureStreak: 0, lastFreshPullAt: 0, lastForcedFailure: null };
    parked.delete(target);
    // No stamp: whether the index is still current is asked again when the root comes back.
    parked.set(active, { root, teamFile, teamAdvertised, startupTeamConfig, startupTeamRoute, store, nextRemotePullAt, consecutivePullFailures, indexedSourceStamp: undefined, startupPullPending, forcedFailureStreak, lastFreshPullAt, lastForcedFailure });
    store.close();
    const extra = [...parked.keys()].filter((key) => key !== home);
    for (const key of extra.slice(0, Math.max(0, extra.length - PARKED_ROOTS))) parked.delete(key);
    ({ root, teamFile, teamAdvertised, startupTeamConfig, startupTeamRoute, store, nextRemotePullAt, consecutivePullFailures, indexedSourceStamp, startupPullPending, forcedFailureStreak, lastFreshPullAt, lastForcedFailure } = next);
    active = target;
  };

  const applyPendingRoot = (): void => {
    if (closed || activeRequests || !pendingRoot) return;
    const next = pendingRoot;
    pendingRoot = null;
    try {
      moveHome(next);
    } catch (error) {
      console.error(`[hunch-mcp] client root change refused: ${(error as Error).message}`);
    }
  };

  const moveHome = (target: string): void => {
    enterRoot(target);
    if (home !== target) parked.delete(home);
    home = target;
    homeRoot = root;
    console.error(`[hunch-mcp] serving Hunch at ${root} (client root)`);
  };

  const setRoot = (next: string): void => {
    if (closed) throw new Error("MCP server is closed");
    const target = rootKey(next);
    pendingRoot = null;
    if (target === home) return;
    if (activeRequests) pendingRoot = target;
    else moveHome(target);
  };

  /** Calls waiting for a root other than the active one, oldest first. Only one root is served at
   *  a time, so every handler sees one stable root and store for its whole run. */
  const waiting: Array<{ target: string | null; admit: (refusal: string | null) => void }> = [];
  const admitWaiting = (): void => {
    applyPendingRoot();
    while (waiting.length) {
      const next = waiting[0]!;
      const target = next.target ?? home;
      if (target !== active && activeRequests) return;
      let refusal: string | null = null;
      try {
        enterRoot(target);
        activeRequests++;
      } catch (error) {
        refusal = `Failed to switch Hunch to your working directory (${target}): ${(error as Error).message}`;
      }
      waiting.shift();
      next.admit(refusal);
    }
  };
  /** Take the server for one call at `target` (null: home). Resolves to the reason it could not. */
  const takeRoot = (target: string | null): Promise<string | null> => new Promise((settle) => {
    const entry = { target, admit: (refusal: string | null) => { clearTimeout(timer); settle(refusal); } };
    const timer = setTimeout(() => {
      waiting.splice(waiting.indexOf(entry), 1);
      settle(`Hunch is serving ${root} and cannot safely switch to ${target ? `your working directory (${target})` : homeRoot} while another call is in flight. Retry once the other call completes.`);
      admitWaiting();
    }, ROOT_WAIT_MS);
    waiting.push(entry);
    admitWaiting();
  });

  const dispose = (): void => {
    if (closed) return;
    closed = true;
    pendingRoot = null;
    for (const entry of waiting.splice(0)) entry.admit("The MCP server is closed.");
    store.close();
  };

  const runStartupSync = (): void => {
    if (closed || activeRequests || active !== home || !startupPullPending) return;
    startupPullPending = false;
    pullTeamMemory();
    try {
      if (store.sourceStamp() !== indexedSourceStamp) refreshIndex();
    } catch (error) {
      console.error("[hunch-mcp] reindex on startup failed:", (error as Error).message);
    }
  };
  const underlyingClose = server.close.bind(server);
  server.close = async (): Promise<void> => {
    try {
      await underlyingClose();
    } finally {
      dispose();
    }
  };
  const priorOnClose = server.server.onclose;
  server.server.onclose = () => {
    dispose();
    priorOnClose?.();
  };

  // A long-lived MCP process is the team's ambient memory connection. Another clone may
  // capture and push a decision minutes after this process starts, so startup-only sync
  // leaves the assistant with a silently frozen graph until restart. Refresh at the tool
  // request boundary instead: Git serializes with capture flushes, and SQLite is rebuilt
  // only when the shared JSON source stamp changed. Unlike tracking only the HEAD returned
  // by this request's pull, the stamp also catches a sibling worktree that advanced the
  // overlay first and uncommitted atomic writes from another local Hunch process. This is
  // deterministic (unlike a timer/polling loop), client-agnostic, and remains best-effort
  // when the remote is offline. A one-second success cooldown coalesces bursty tool traffic;
  // failures back off to 30 seconds, while the local source stamp is still checked EVERY time.
  // Patch registration once so every present and future MCP tool gets the same boundary;
  // individual handlers cannot accidentally opt out and create split-brain behavior.
  type UntypedToolHandler = (...args: unknown[]) => unknown;
  const registerTool = server.registerTool.bind(server) as unknown as (
    name: string,
    config: unknown,
    callback: UntypedToolHandler,
  ) => unknown;
  /** Overlay text says once per process that it stays out of commits; the merge views, whose text
   *  is shaped like a PR comment, say it every time. A capture's own reply shows nothing new. */
  let keepOutSaid = false;
  /** A tool that answers in JSON is read by programs too, so no sentence is added after it. */
  const isJson = (text = ""): boolean => { if (!/^\s*[[{]/.test(text)) return false; try { JSON.parse(text); return true; } catch { return false; } };
  const keepOut = <T>(name: string, result: T): T => {
    const always = name === "hunch_merge_verdict" || name === "hunch_pr_impact";
    if ((keepOutSaid && !always) || /^hunch_(record|capture)/.test(name)) return result;
    const content = (result as { content?: Array<{ type: string; text?: string }>; isError?: boolean } | undefined)?.content;
    if (!Array.isArray(content) || isJson(content[0]?.text) || !showsOverlayMemory(store, content.map((c) => c.text ?? "").join("\n"))) return result;
    if (!always) keepOutSaid = true;
    return { ...result, content: [...content, { type: "text", text: KEEP_OUT }] };
  };
  /** Handlers by name, for the views that answer in another tool's words (MCP_MERGED_TOOLS). */
  const answers = new Map<string, UntypedToolHandler>();
  const answerAs = (name: string, args: Record<string, unknown>, extra: unknown): Promise<ToolResult> =>
    answers.get(name)!(args, extra) as Promise<ToolResult>;
  server.registerTool = ((name: string, config: unknown, callback: UntypedToolHandler) =>
    !answers.set(name, callback) || hiddenTools.has(name) ? undefined : registerTool(name, withCwd(name, config), async (...args: unknown[]) => {
      // The Claude Code CLI never advertises roots/list_changed for an agent `cd` or worktree
      // entry, so the home root never moves by itself. Tools therefore accept `cwd`, a
      // client-agnostic fallback that holds for that one call: several agents of one session
      // share this process, each in its own worktree, and none may move the others.
      // A pinned root is the whole point of `hunch mcp --root`: a served partition must not
      // follow the caller's working directory into some other checkout.
      const cwdHint = pinned ? undefined : cwdHintOf(args[0]);
      const target = cwdHint === undefined ? null : rootKey(cwdHint);
      if (waiting.length || (target ?? home) !== active) {
        const refusal = await takeRoot(target);
        if (refusal) return err(refusal);
      } else activeRequests++;
      try {
        // Routing is live state, not a startup constant. A branch switch or
        // `hunch shared` can add/remove team.json while this stdio process remains
        // alive; serving the old store after that boundary would write the wrong
        // graph. Protocol-driven root swaps are prepared atomically and deferred
        // until this request count reaches zero, so every handler sees one stable
        // root/store/route epoch for its complete execution.
        const teamFileNow = !explicitOverlay && existsSync(teamFile);
        if (teamFileNow !== teamAdvertised) {
          return refused("The committed team-memory routing changed after this MCP process started. Reconnect Hunch before reading or writing memory.");
        }
        const currentTeamConfig = teamFileNow ? readTeamConfig(root) : null;
        if (teamAdvertised && !matchesStartupTeamRoute()) {
          return refused("The team-memory URL or branch changed after this MCP process started. Refusing the old graph; reconnect Hunch first.");
        }
        if (teamFileNow && (!currentTeamConfig
          || store.mode !== "shared"
          || !store.privateDir
          || !overlayMatchesTeamRemote(root, join(store.privateDir, "..")))) {
          return refused("The committed team memory destination is invalid or no longer matches this process. Refusing the stale graph; reconnect Hunch first.");
        }
        let pulledFresh = false;
        // A deferred startup pull is the only read-side sync a private overlay gets, so
        // the first tool call must not serve memory that startup would have refreshed.
        if (store.privateDir && (store.mode === "shared" || startupPullPending)) {
          startupPullPending = false;
          const pulled = pullTeamMemory();
          pulledFresh = pulled !== "cooldown" && pulled !== "not_shared" && teamPullIsFresh(pulled);
          // Recompute the full semantic + physical snapshot after the synchronous
          // network seam. A paired team.json/origin change can occur while fetch is
          // blocked; serving after that race would attach the old checkout to a new
          // destination even though the pull itself correctly refused.
          if (teamAdvertised && !matchesStartupTeamRoute()) {
            return refused("The team-memory route changed during refresh. Refusing to serve a stale or redirected graph; reconnect Hunch first.");
          }
        }
        // Stamp check in EVERY mode, not only shared: a CLI capture or post-commit
        // hook in another terminal writes JSON that mtime-invalidated loadAll sees
        // immediately, while the SQLite FTS/graph index this long-lived process
        // serves would stay frozen at startup — split-brain answers within one
        // session (JSON-backed tools fresh, query/structure/dependents stale)
        // until restart (issue #49).
        try {
          if (store.sourceStamp() !== indexedSourceStamp) refreshIndex();
        } catch { /* corrupt/churning local source — serve the last durable indexed view */ }
        // A shared-miss check in the callback's synchronous prefix may reuse this
        // request's fresh pull; any later (post-await) check falls back to a forced pull.
        const result = await withInitiator(initiatorFromClient(server.server.getClientVersion()?.name), () => {
          requestPulledFresh = pulledFresh;
          try {
            return callback(...args);
          } finally {
            requestPulledFresh = false;
          }
        });
        if (teamAdvertised && !matchesStartupTeamRoute()) {
          return refused("The team-memory route changed while the tool was running. Its startup destination was not published; reconnect Hunch before retrying.");
        }
        const answer = keepOut(name, fitAnswer(name, explicitEmpty(name, args[0], result), () => store.graphMissing())) as ToolResult;
        const label = isJson(answer.content?.[0]?.type === "text" ? answer.content[0].text : "") ? "" : privateNote(root, (answer.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("\n"));
        return label ? { ...answer, content: [...answer.content, { type: "text" as const, text: label }] } : answer;
      } finally {
        activeRequests--;
        admitWaiting();
      }
    })) as typeof server.registerTool;

  // -- hunch_query ----------------------------------------------------------
  server.registerTool(
    "hunch_query",
    {
      title: "Query Hunch",
      description:
        "Full-text + graph search across the engineering memory (decisions, bugs, constraints, components, symbols). Returns ranked records with provenance. Use this to ask 'why' questions about the codebase. Not for orienting on a known file or symbol (hunch_context / hunch_why give the curated slice with its blast radius) or for finding where code lives (hunch_structure).",
      inputSchema: { query: z.string().describe("A natural-language question or keywords.") },
    },
    async ({ query }): Promise<ToolResult> => {
      const hits = await store.hybridSearch(query, QUERY_HITS, { embedder: await embedderReady });
      if (!hits.length) return ok(`No matches for "${echo(query)}".`);
      const lines = hits.map((h) => {
        const r = store.toldRecord(h.ref);
        return `${formatSearchHit(h, r)}${provLine(r as Parameters<typeof provLine>[0])}`;
      });
      return ok(`Top matches for "${echo(query)}": ${LOOKUP_DATA_FRAMING}\n\n${lines.join("\n")}`);
    },
  );

  registerTaskReportTools(server, () => root, () => store);

  // -- hunch_runbook --------------------------------------------------------
  server.registerTool(
    "hunch_runbook",
    {
      title: "Find a runbook for a task",
      description:
        "Look up the proven 'how-to' (ordered steps + files) for a recurring task — runbook-SCOPED retrieval (searches within runbooks, not the whole graph). Use at the START of a task to reuse a known procedure instead of re-deriving it. Advisory. Not for design rationale (hunch_why) or free-text memory search (hunch_query).",
      inputSchema: { task: z.string().describe("The task/intent, e.g. 'add an MCP tool' or 'cut a release'.") },
    },
    async ({ task }): Promise<ToolResult> => {
      const hits = await store.searchRunbooks(task, 5, { embedder: await embedderReady });
      if (!hits.length) return ok(`No runbook for "${task}" yet. Capture one with: hunch runbook <base>..<head> --task "${task}"`);
      const lines = hits.map((h) => {
        const r = store.resolve(h.ref)?.record as Runbook | undefined;
        if (!r) return `• ${h.ref} — ${h.title}`;
        const steps = r.steps.length ? `\n    steps: ${r.steps.map((s, i) => `${i + 1}. ${s}`).join("  ")}` : "";
        const files = r.files.length ? `\n    files: ${r.files.slice(0, 8).join(", ")}` : "";
        return `• ${r.id} — ${r.task}${steps}${files}${provLine(r)}`;
      });
      return ok(`Runbooks for "${task}" (advisory — a proven 'how', refine to fit):\n\n${lines.join("\n\n")}`);
    },
  );

  // -- hunch_why ------------------------------------------------------------
  server.registerTool(
    "hunch_why",
    {
      title: "Explain why a file/symbol is the way it is",
      description:
        "The decisions, bugs, and constraints that explain a file, symbol, or one record by id (dec_/con_/bug_/fnd_/cmp_), with evidence and what was rejected. Views: `current` = the single live decision for a topic; `timeline` = how the decisions on a target changed and what superseded them; `bugs` = past bugs like a symptom, with cause, fix and recurrence (call it before fixing a failure). `as_of` (commit/tag/branch) shows what was believed then. Not for a budgeted task brief (hunch_context), keyword search (hunch_query), or where-is-it questions (hunch_structure).",
      inputSchema: {
        target: z.string().describe("A file path, symbol name, or record id; a topic for `current`; a symptom, symbol or file for `bugs`."),
        view: z.enum(["why", "current", "timeline", "bugs"]).optional().describe("Default why."),
        as_of: z.string().optional().describe("Time-travel ref: a commit sha, tag, or branch (e.g. v0.7.0). Omit for the current view."),
        page: z.number().int().min(1).optional().describe("Next page of a long list (default 1)."),
      },
    },
    async ({ target, view, as_of, page = 1 }, extra): Promise<ToolResult> => {
      if (as_of && view && view !== "why") return invalid(`as_of works with the default view only, not view "${view}".`);
      if (view === "current") return answerAs("hunch_current_decision", { topic: target }, extra);
      if (view === "timeline") return answerAs("hunch_timeline", { target, page }, extra);
      if (view === "bugs") return answerAs("hunch_bug_lineage", { symptom_or_symbol: target }, extra);
      const thought = /^tht_[0-9a-f]+$/.test(target.trim()) ? threadFor(threads(store), target) : undefined;
      if (thought) return ok(`${threadText(thought, Date.now())}\n\n${LOOKUP_DATA_FRAMING}`);
      const asOf = as_of ? asOfDate(as_of, root) : undefined;
      if (as_of && !asOf) return invalid(`Could not resolve as_of "${as_of}" to a commit.`);
      let w = store.why(target, { asOf });
      // An id-shaped target is an id miss when the store reported one (generated
      // shape) or, for a hand-written id, when nothing else matched it either.
      const idMiss = (r: typeof w): boolean => !r.byId?.record && (r.byId !== undefined || (WHY_RECORD_ID.test(target)
        && !r.decisions.length && !r.constraints.length && !r.bugs.length && !r.components.length && !r.symbols.length));
      // "No record <id>" is a team-absence claim in shared mode: confirm the local
      // miss against a fresh pull first, like hunch_current_decision. A record held
      // locally but outside its as_of window is not a team-absence claim: no pull.
      const heldNow = (): boolean => !!(asOf && store.why(target).byId?.record);
      if (idMiss(w) && !heldNow()) {
        const abstention = confirmSharedRecord(`record ${w.byId?.id ?? target}`);
        if (abstention) return err(abstention);
        w = store.why(target, { asOf });
      }
      // A hand-written id held now but not in force at as_of: say so, like a generated id.
      if (asOf && !w.byId && idMiss(w) && heldNow()) w = { ...w, byId: { id: target, record: null, asOf } };
      if (w.byId?.record) return ok([...formatWhyRecord(w.byId), ...(w.byId.record.kind === "decision" && !asOf ? thinkingBehind(store, w.byId.id) : []), "", LOOKUP_DATA_FRAMING].join("\n"));
      // store.why orders the lists: the most severe rules first, then signed, then the newest.
      const decisions = whyPage(w.decisions, page, target), constraints = whyPage(w.constraints, page, target), bugs = whyPage(w.bugs, page, target);
      if (page > 1 && !decisions.shown.length && !constraints.shown.length && !bugs.shown.length) return ok(`Nothing more recorded for "${target}": page ${page - 1} or an earlier one is the last.`);
      const records = (max: number): string[] => {
        const text = (value: string): string => value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
        return [
          ...(decisions.shown.length ? [`\nDECISIONS:\n${decisions.shown.map((d) => `  • ${d.id} [${standing(d)}] ${d.date.slice(0, 10)} ${d.title}\n      ${text(d.decision)}${provLine(d)}`).join("\n")}${decisions.note}`] : []),
          ...(constraints.shown.length ? [`\nCONSTRAINTS (must not break):\n${constraints.shown.map((c) => `  • ${c.id} [${c.severity}] ${text(c.statement)}${provLine(c)}`).join("\n")}${constraints.note}`] : []),
          ...(bugs.shown.length ? [`\nBUG HISTORY:\n${bugs.shown.map((b) => `  • ${b.id} [${b.status}/${b.severity}] ${b.title}\n      root cause: ${text(b.root_cause)}${provLine(b)}`).join("\n")}${bugs.note}`] : []),
        ];
      };
      const parts: string[] = [`Why for "${target}"${page > 1 ? ` (page ${page})` : ""}:`];
      if (w.byId) parts.push(`\n${formatWhyRecord(w.byId).join("\n")}`);
      const full = records(Infinity);
      parts.push(...(full.join("").length <= ANSWER_CHARS ? full : [...records(240), "\nLong texts are cut; hunch_why(<id>) shows a record in full."]));
      if (page > 1) return ok(parts.join("\n"));
      if (w.components.length) parts.push(`\nCOMPONENTS: ${w.components.map((c) => `${c.name} (${c.id})`).join(", ")}`);
      if (w.symbols.length) parts.push(`\nSYMBOLS: ${w.symbols.slice(0, WHY_CAP * 2).map((s) => `${s.name} [fan-in ${s.metrics.fan_in}, churn ${s.metrics.churn_90d}]`).join(", ")}${more(w.symbols.length, WHY_CAP * 2)}`);
      const recentTasks = store.tasksFor(target, 5);
      if (recentTasks.length) {
        parts.push(`\nRECENT TASKS (agent work that touched this):\n${recentTasks.map((t) => `  • ${t.id} ${t.finished_at.slice(0, 10)} ${t.title} — ${t.lessons.length} lesson(s), ${t.applied.length} applied, ${t.saved.length} saved${t.conformance.some((c) => c.outcome === "violated") ? ", rule VIOLATED" : ""}`).join("\n")}`);
      }
      if (parts.length === 1) parts.push("\n(No recorded decisions/bugs/constraints yet for this target.)");
      else parts[0] += ` ${LOOKUP_DATA_FRAMING}`;
      return ok(parts.join("\n") + (w.decisions.length ? "" : unreadable(store)));
    },
  );

  // -- hunch_bug_lineage ----------------------------------------------------
  server.registerTool(
    "hunch_bug_lineage",
    {
      title: "Find related bugs and their lineage",
      description:
        "Given a symptom description or a symbol, return matching bugs with their lineage (introduced → fixed → recurrence) so the agent doesn't re-discover past root causes.",
      inputSchema: { symptom_or_symbol: z.string().describe("A symptom description or a symbol/file.") },
    },
    async ({ symptom_or_symbol }): Promise<ToolResult> => {
      const bugs = store.bugLineage(symptom_or_symbol);
      const fixes = store.pastFixes(symptom_or_symbol)
        .map((d) => `• ${d.id} ${d.title}${d.commit ? ` (${d.commit.slice(0, 8)})` : ""}${d.context ? `\n    ${d.context.replace(/\s+/g, " ").slice(0, 300)}` : ""}${provLine(d)}`);
      const fixed = fixes.length ? `Earlier fixes about this:\n\n${fixes.join("\n")}` : "";
      if (!bugs.length) return ok(fixed || `No matching bugs for "${echo(symptom_or_symbol)}".`);
      const lines = bugs.map((b) => {
        const l = b.lineage;
        return `• ${b.id} [${b.status}/${b.severity}] ${b.title}\n    symptom: ${b.symptom}\n    root cause: ${b.root_cause}\n    lineage: introduced=${l.introduced_commit ?? "?"} fixed=${l.fixed_commit ?? "?"} recurrence_of=${l.recurrence_of ?? "—"} → decision=${l.spawned_decision ?? "—"} constraint=${l.spawned_constraint ?? "—"}${provLine(b)}`;
      });
      return ok(`Bugs related to "${echo(symptom_or_symbol)}":\n\n${lines.join("\n")}${fixed ? `\n\n${fixed}` : ""}`);
    },
  );

  // -- hunch_check_constraints ---------------------------------------------
  server.registerTool(
    "hunch_check_constraints",
    {
      title: "Check invariants in scope",
      description:
        "Return constraints whose scope matches a glob/path, sorted by severity. Call this BEFORE editing code to avoid breaking intentional invariants. Returns each constraint's id, severity, enforcement, statement, and rationale. Not for what depends on the target, or invariants reached only through dependents (hunch_blast_radius).",
      inputSchema: { scope: z.string().describe("A path or glob, e.g. src/auth/** or src/auth/session.ts; several may be comma-separated") },
    },
    async ({ scope }): Promise<ToolResult> => {
      // A changed-file list ("a.ts, b.ts") used to match as ONE literal path and
      // report "No constraints" even when a blocking rule covered a.ts.
      // The whole string is always tried too, so a path that itself holds a comma
      // keeps matching as before.
      const parts = [...new Set([scope, scope.trim(), ...scope.split(/[,\r\n]/).map((s) => s.trim())].filter(Boolean))];
      const seen = new Set<string>();
      const cons = (parts.length ? parts : [scope])
        .flatMap((p) => store.checkConstraints(p))
        .filter((c) => !seen.has(c.id) && !!seen.add(c.id))
        .sort(listingOrder);
      if (!cons.length) return ok(`No constraints in scope "${scope}".`);
      const full = cons.map((c) => `• ${c.id} [${c.severity}/${c.enforcement}] ${c.statement}\n    rationale: ${c.rationale}${provLine(c)}`);
      const brief = (c: Constraint): string => `• ${c.id} [${c.severity}] ${c.statement.length > 200 ? `${c.statement.slice(0, 200).trimEnd()}…` : c.statement}`;
      const blocking = cons.filter((c) => c.severity === "blocking").length;
      return ok(full.join("\n").length <= ANSWER_CHARS
        ? `Constraints affecting "${scope}":\n\n${full.join("\n")}`
        : `Constraints affecting "${scope}": ${cons.length}, ${blocking} of them blocking. Blocking first, without the rationale; hunch_why(<id>) shows one in full.\n\n${fitLines(cons.map(brief), "ask for one file or a smaller folder", ANSWER_CHARS - 400)}`);
    },
  );

  // -- hunch_get_dependents -------------------------------------------------
  server.registerTool(
    "hunch_get_dependents",
    {
      title: "Blast radius (transitive dependents)",
      description:
        "Return everything that transitively depends on a symbol/component (callers + dependent components) so a change's blast radius is known before editing. Returns dependents nearest first with depth and edge kind. Not for the invariants those dependents carry (hunch_blast_radius) or constraints on the target itself (hunch_check_constraints).",
      inputSchema: { symbol: z.string().describe("A symbol id, symbol name, or file path.") },
    },
    async ({ symbol }): Promise<ToolResult> => {
      const matches = resolveSymbols(store, symbol);
      const ids = matches.length ? matches.map((s) => s.id) : [symbol];
      const deps = store.dependentsOfAny(ids);
      // A real path the index has no symbols for reaches here too (resolveSymbols
      // correctly refuses to suffix-resolve it, #334) — don't tell the caller a
      // path we can confirm is real "isn't indexed".
      if (!deps.length) {
        const gap = notIndexed(matches[0]?.file ?? symbol);
        if (gap) return ok(`What depends on "${symbol}" is unknown: it is ${gap}.`);
        const known = store.isKnownPath(repoRelativeTarget(symbol, store.publicRoot));
        return ok(`Nothing depends on "${symbol}" (${known ? "leaf node, or no indexed symbols for it" : "leaf node, or not indexed"}). ${NOT_FOLLOWED}`);
      }
      // Nearest dependents first (sorted by depth); cap the tail so a high-fan-in
      // symbol can't flood the session context.
      const lines = deps.slice(0, DEP_CAP).map((d) => `  • [depth ${d.depth}] ${d.via} (${d.id})`);
      return ok(`Blast radius of "${symbol}" — ${deps.length} dependent(s):\n${lines.join("\n")}${more(deps.length, DEP_CAP, "closest shown first")}\n${NOT_FOLLOWED}`);
    },
  );

  // -- hunch_blast_radius (dependents + near-violations) --------------------
  server.registerTool(
    "hunch_blast_radius",
    {
      title: "Blast radius + near-violations for a file",
      description:
        "What a change here can break: the files whose code depends on the target AND the invariants reached THROUGH them, which you could break without touching their own scope. Call before editing a widely-used file. view `dependents` = every transitive dependent, nearest first, with depth and edge kind; `to` = the shortest dependency path from the target to another symbol, file or component. Not for constraints scoped to the target itself (hunch_check_constraints) or a change already made (hunch_merge_verdict).",
      inputSchema: {
        target: z.string().describe("A file path (e.g. src/auth/jwt.ts) or symbol."),
        view: z.enum(["impact", "dependents"]).optional().describe("Default impact."),
        to: z.string().optional().describe("The other end of a path."),
      },
    },
    async ({ target, view, to }, extra): Promise<ToolResult> => {
      if (to) return answerAs("hunch_path", { from: target, to }, extra);
      if (view === "dependents") return answerAs("hunch_get_dependents", { symbol: target }, extra);
      type Inv = ReturnType<HunchStore["checkConstraints"]>[number];
      const parts: string[] = [];
      const known = resolveFiles(store, target);
      if (!resolveSymbols(store, target).length && !existsSync(resolve(root, known[0]!))) {
        return ok(`"${target}" is no file here and no indexed symbol, so nothing can be said about what depends on it. Check the name, or run hunch index if it is new.`);
      }
      for (const file of known) {
        const gap = notIndexed(file);
        if (gap) { parts.push(`${file} → ${gap}: what depends on it, and the invariants behind that, are unknown. Search for its uses.`); continue; }
        const blast = store.blastRadiusFiles(file);
        if (!blast.length && !store.recs("symbols").some((s) => s.file === file)) { parts.push(`${file} → no symbols indexed in it, so what depends on it is unknown.`); continue; }
        const directIds = new Set(store.checkConstraints(file).map((c) => c.id));
        const near = new Map<string, { c: Inv; via: string }>();
        for (const b of blast) {
          for (const c of store.checkConstraints(b.file)) {
            if (directIds.has(c.id) || near.has(c.id)) continue;
            near.set(c.id, { c, via: `${b.file} (${b.via}, depth ${b.depth})` });
          }
        }
        const blastBody = blast.length
          ? `:\n${blast.slice(0, DEP_CAP).map((b) => `  • [depth ${b.depth}] ${b.file} (via ${b.via})`).join("\n")}${more(blast.length, DEP_CAP, "closest first")}`
          : "";
        const nearArr = [...near.values()].sort((a, b) => listingOrder(a.c, b.c));
        const nearBody = nearArr.length
          ? `\n  NEAR-VIOLATIONS (invariants reachable via this radius — review before editing):\n${nearArr.slice(0, NEAR_CAP).map((n) => `    ⚠ ${n.c.id} [${n.c.severity}] ${n.c.statement}\n        via ${n.via}`).join("\n")}${more(nearArr.length, NEAR_CAP, "hunch_check_constraints on one dependent file lists its rules")}`
          : "\n  No invariants in the blast radius.";
        parts.push(`${file} → ${blast.length} dependent file(s)${blastBody}${nearBody}`);
      }
      return ok(`Blast radius for "${target}":\n\n${parts.join("\n\n")}${parts.some((p) => p.includes(" dependent file(s)")) ? `\n\n${NOT_FOLLOWED}` : ""}`);
    },
  );

  // -- hunch_change_identity (squash-stable exact delta identity) ------------
  server.registerTool(
    "hunch_change_identity",
    {
      title: "Derive an exact squash-stable change identity",
      description:
        "Content-address the exact Git tree delta between two revisions. Commit messages, authors and squash metadata do not affect the identity; whitespace, paths, modes and blob bytes do. Read-only and deterministic.",
      inputSchema: {
        base_ref: z.string().min(1).max(1_024).describe("Base commit or ref for the exact tree transition."),
        head_ref: z.string().min(1).max(1_024).optional().describe("Head commit or ref (default HEAD)."),
        cwd: cwdHintField,
      },
      outputSchema: CHANGE_IDENTITY_OUTPUT_SCHEMA,
    },
    async ({ base_ref, head_ref }): Promise<ToolResult> => {
      try {
        const identity = CHANGE_IDENTITY_OUTPUT_SCHEMA.parse(deriveChangeIdentity(root, base_ref, head_ref ?? "HEAD"));
        return {
          content: [{
            type: "text",
            text: `${identity.change_id} — ${identity.file_count} exact file delta(s), ${identity.delta_hash}; sealed ${identity.content_hash}`,
          }],
          structuredContent: identity,
        };
      } catch (error) {
        return err((error as Error).message);
      }
    },
  );

  // -- hunch_change_proof (exact-revision semantic evidence) ----------------
  server.registerTool(
    "hunch_change_proof",
    {
      title: "Derive a sealed semantic proof for an exact change",
      description:
        "Bind an exact committed Git transition to its change identity, Project DNA, base/result semantic graphs, current decisions and constraints, blast radius, conformance, guard verdict, and explicit gaps. Read-only and deterministic; grants no execution, CI, deployment, merge, ranking, promotion, or policy authority. Needs two committed refs. Not for a verdict on staged work (hunch_merge_verdict) or an impact map (hunch_pr_impact).",
      inputSchema: {
        base_ref: z.string().min(1).max(1_024).describe("Base commit or ref for the exact tree transition."),
        result_ref: z.string().min(1).max(1_024).optional().describe("Result commit or ref (default HEAD)."),
        public_only: z.boolean().optional().describe("Exclude the configured private-memory overlay. Required before publishing a proof."),
        cwd: cwdHintField,
      },
      outputSchema: ChangeProofSchema,
    },
    async ({ base_ref, result_ref, public_only }): Promise<ToolResult> => {
      try {
        const proof = ChangeProofSchema.parse(deriveChangeProof(
          root,
          store,
          base_ref,
          result_ref ?? "HEAD",
          { publicOnly: public_only },
        ));
        return {
          content: [{
            type: "text",
            text: `${proof.proof_id} — ${proof.verdict.toUpperCase()}; ${proof.changed_file_count} exact file delta(s), ${proof.blast_radius_count} dependent path(s), ${proof.omissions.length + proof.unknowns.length} explicit gap(s); sealed ${proof.content_hash}. Evidence only; no execution or merge authority.`
              // The chain: a `shipped` receipt rests on this proof as a credential-free pointer.
              + `\n\nrests_on ref (for a nuryel receipt that shipped this change): ${JSON.stringify({ kind: "external", ref: { system: "hunch", object_type: "change_proof", object_key: proof.proof_id, content_hash: proof.content_hash, observed_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z") } })}`,
          }],
          structuredContent: proof,
        };
      } catch (error) {
        return err((error as Error).message);
      }
    },
  );

  // -- hunch_project_dna ----------------------------------------------------
  server.registerTool(
    "hunch_project_dna",
    {
      title: "Inspect this repository's evidence-backed Project DNA",
      description:
        "Derive a bounded, deterministic profile of how this repository communicates, reviews, and builds from one exact committed revision. Read-only: observations remain advisory and are never adopted into graph authority automatically.",
      inputSchema: {
        ref: z.string().min(1).max(1_024).optional().describe("Git commit/ref to inspect (default HEAD)."),
        cwd: cwdHintField,
      },
      outputSchema: PROJECT_DNA_PROFILE_OUTPUT_SCHEMA,
    },
    async ({ ref }): Promise<ToolResult> => {
      try {
        const profile = PROJECT_DNA_PROFILE_OUTPUT_SCHEMA.parse(discoverProjectDna(root, ref ?? "HEAD"));
        const headline = `${profile.profile_id} at ${profile.repository_revision}: ${profile.traits.length} evidence-backed trait(s) from ${profile.history_sample_count} commit subject(s) and ${profile.source_files.length} convention file(s). Advisory observation only.`;
        return { content: [{ type: "text", text: headline }], structuredContent: profile };
      } catch (error) {
        return err((error as Error).message);
      }
    },
  );

  // -- hunch_project_match --------------------------------------------------
  server.registerTool(
    "hunch_project_match",
    {
      title: "Evaluate whether an artifact matches this repository's Project DNA",
      description:
        "Explainably score a commit subject, PR, issue, or message using only deterministic checks supported by an exact-revision Project DNA profile. Advisory: never changes policy or enforcement authority.",
      inputSchema: {
        kind: z.enum(["commit", "pull_request", "issue", "message"]),
        title: z.string().min(1).max(1_000),
        body: z.string().max(20_000).optional(),
        ref: z.string().min(1).max(1_024).optional().describe("Git commit/ref whose DNA should be used (default HEAD)."),
        cwd: cwdHintField,
      },
      outputSchema: PROJECT_DNA_MATCH_OUTPUT_SCHEMA,
    },
    async ({ kind, title, body, ref }): Promise<ToolResult> => {
      try {
        const profile = discoverProjectDna(root, ref ?? "HEAD");
        const match = PROJECT_DNA_MATCH_OUTPUT_SCHEMA.parse(evaluateProjectDnaMatch(profile, { kind, title, body }));
        const failed = match.checks.filter((check) => check.applicable && !check.passed).map((check) => check.key);
        const headline = match.score === null
          ? `${match.match_id}: no deterministic DNA checks apply to this artifact.`
          : `${match.match_id}: Project Match ${match.score.toFixed(1)}/100 across ${match.applicable_checks} check(s)${failed.length ? `; mismatches: ${failed.join(", ")}` : ""}. Advisory only.`;
        return { content: [{ type: "text", text: headline }], structuredContent: match };
      } catch (error) {
        return err((error as Error).message);
      }
    },
  );

  // -- hunch_project_dna_delta ---------------------------------------------
  server.registerTool(
    "hunch_project_dna_delta",
    {
      title: "Compare Project DNA across two exact repository revisions",
      description:
        "Return a sealed, explainable delta between two immutable Project DNA profiles. Read-only: reports observation drift and never rewrites history or graph authority.",
      inputSchema: {
        from_ref: z.string().min(1).max(1_024).describe("Older Git commit/ref."),
        to_ref: z.string().min(1).max(1_024).describe("Newer Git commit/ref."),
        cwd: cwdHintField,
      },
      outputSchema: PROJECT_DNA_DELTA_OUTPUT_SCHEMA,
    },
    async ({ from_ref, to_ref }): Promise<ToolResult> => {
      try {
        const delta = PROJECT_DNA_DELTA_OUTPUT_SCHEMA.parse(diffProjectDna(
          discoverProjectDna(root, from_ref),
          discoverProjectDna(root, to_ref),
        ));
        return {
          content: [{
            type: "text",
            text: `${delta.delta_id}: ${delta.changed ? `${delta.changes.length} observed DNA change(s)` : "no observed DNA change"} from ${delta.from_revision} to ${delta.to_revision}. Advisory only.`,
          }],
          structuredContent: delta,
        };
      } catch (error) {
        return err((error as Error).message);
      }
    },
  );

  // -- hunch_context (surgical retrieval) -----------------------------------
  server.registerTool(
    "hunch_context",
    {
      title: "Assemble the minimal relevant Hunch slice for a task",
      description:
        "Given a file, symbol, or task phrase you're about to work on, return the MINIMAL relevant memory — invariants, decisions, bug history, blast radius — as a compact brief. Call FIRST when starting work, unless the host's prompt hook opened the task: then the same memory arrives by itself with each file. A task phrase with no file/symbol match falls back to the closest graph matches. Returns a budgeted brief plus a delivery receipt. Not for exhaustive rationale on one file (hunch_why) or keyword search (hunch_query).",
      inputSchema: {
        target: z.string().describe("A file path, symbol, or task phrase you're about to work on."),
        budget_tokens: z.number().optional().describe("Rough token budget for the brief (default 1500)."),
        profile: z.enum(DELIVERY_PROFILES).optional().describe("Delivery role: builder (default), reviewer, or architect. Changes non-blocking order only."),
        as_of: z.string().optional().describe("Time-travel ref (commit/tag/branch): assemble the slice as it stood then."),
        task_id: TaskIdSchema.optional().describe("The open task's exact ID; records this delivery for its contribution report."),
        title: z.string().min(1).max(200).optional().describe("With no open task: a short title for the work. Starts the task in this same call and returns its task_id."),
        include: z.array(z.enum(["recent_tasks", "project_dna"])).optional().describe("Opt-in extras; omitted by default to keep the brief small."),
        cwd: cwdHintField,
      },
      outputSchema: DELIVERY_ADVERTISED_OUTPUT_SCHEMA,
    },
    async ({ target, budget_tokens, profile, as_of, task_id: givenTask, title: newTask, include }, extra): Promise<ToolResult> => {
      let task_id = givenTask;
      let opened: string | null = null;
      if (newTask && !givenTask && !usesHunch(root)) opened = "No task was started: Hunch isn't set up in this repository (`hunch init`).";
      else if (newTask && !givenTask) {
        try {
          const started = startTask(root, newTask);
          task_id = started.structuredContent.task.task_id;
          opened = started.content[0]!.text;
        } catch (error) {
          opened = `No task was started: ${(error as Error).message}. The context above is still complete.`;
        }
      }
      const deliver = (envelope: DeliveryEnvelope): ToolResult => {
        const result = deliveredContext(root, as_of ? `${target} (as_of:${as_of})` : target, envelope, extra.sessionId);
        // Same sibling-fix lesson the pre-edit hook injects, for a file target.
        // Sibling lessons need a repo-relative file; a target outside the repo gets none.
        const rel = relative(root, resolve(root, target)).replace(/\\/g, "/");
        const siblings = as_of || !rel || rel.startsWith("..") || isAbsolute(rel) ? null : siblingGrounding(root, rel, store.recs("symbols"), [], { cache: usesHunch(root) });
        // Leads the result: the most specific lesson must not trail the memory slice.
        if (siblings?.text) result.content.unshift({ type: "text", text: siblings.text });
        if (task_id) {
          try {
            // Historical contexts must not borrow today's record text/revision.
            const records = as_of ? [] : snapshotDeliveredRecords(store, envelope);
            // First delivery of a revision in this task earns one line; repeats stay quiet.
            const recalled = renderRecalledLine(unseenLessons(root, task_id, records));
            const occurrence = recordTaskDelivery(root, task_id, envelope, records, undefined, target);
            result.content.push({ type: "text", text: `${recalled ? `${recalled}\n` : ""}Task evidence: ${task_id} · occurrence ${occurrence}.\n${records.slice(0, 20).map(r => `${r.record_id} @ ${r.content_hash}`).join("\n")}${records.length > 20 ? "\nMore record identities: hunch_report(task_id)." : ""}` });
          } catch {
            result.content.push({ type: "text", text: `Task evidence could not be recorded for ${task_id}. Context remains available; this delivery's report attribution is unverified. Check the task ID, working directory, and local ledger.` });
          }
        }
        if (opened) result.content.push({ type: "text", text: opened });
        return result;
      };
      const asOf = as_of ? asOfDate(as_of, root) : undefined;
      if (as_of && !asOf) return invalid(`Could not resolve as_of "${as_of}" to a commit.`);
      const { ctx, hits } = store.contextFor(target, budget_tokens ?? 1500, { asOf });
      // Both extras below cost brief tokens (and, for DNA/recent-tasks selection, extra
      // latency) — opt-in only via `include`, omitted from the default brief.
      let dnaSupplement: ReturnType<typeof projectDnaDeliverySupplement> = null;
      if (include?.includes("project_dna")) {
        try {
          dnaSupplement = projectDnaDeliverySupplement(discoverProjectDna(root, as_of ?? "HEAD"));
        } catch {
          // Context retrieval must keep its existing graceful behavior when the
          // Git checkout cannot provide DNA; the dedicated DNA tool reports the
          // exact derivation error when a caller needs diagnostics.
        }
      }
      // The "State" section (nuryel.state/1): current derived, in-force commitments and the
      // latest receipts whose subject/text matches the target — bounded, ordered, sharing the
      // brief's budget as supplements. Withheld on time-travel: state records carry no as-of view.
      const stateGrounding = asOf ? [] : stateSupplements(store.stateSlice(target), target);
      // Recent finished tasks that touched the target: what earlier agent work did
      // here, from graph memory. Advisory history sharing the brief's budget.
      const recentTasks = (asOf || !include?.includes("recent_tasks"))
        ? []
        : taskSelectionSupplements(store.selectTasksAuto(target, buildTaskRankingQuery(root, task_id ?? null, target)), target);
      const teamThinking = asOf ? [] : thinkingSupplements(store, root, target);
      const options = {
        root,
        symbols: store.recs("symbols"),
        components: store.recs("components"),
        decisionCorpus: store.told(),
        historical: !!asOf,
        profile: profile ?? "builder",
        supplements: [...(dnaSupplement ? [dnaSupplement] : []), ...stateGrounding, ...recentTasks, ...teamThinking, ...(asOf ? [] : conventionSupplements(store.recs("conventions")))],
      };
      // State hits are delivered through the State section above, not as raw search lines.
      const searched = hits
        .filter((hit) => !["constraints", "decisions", "bugs", "findings"].includes(hit.kind) && !teamThinking.some((t) => t.id === hit.ref) && !isStateKind(hit.kind))
        .map((hit, index) => ({ id: hit.ref, kind: `search-${hit.kind}`, text: `${hit.ref} — ${hit.title}: ${hit.snippet}`, priority: 100 - index }));
      const envelope = buildDeliveryEnvelope(ctx, hits.length
        ? { ...options, supplements: [...(dnaSupplement ? [dnaSupplement] : []), ...stateGrounding, ...recentTasks, ...teamThinking, ...searched] }
        : options);
      return deliver(envelope);
    },
  );

  // -- hunch_shortlist (bounded correction-stage diagnostic) ----------------
  server.registerTool(
    "hunch_shortlist",
    {
      title: "Shortlist the likely correction stage and declarations",
      description:
        "Experimental, deterministic, read-only diagnostic for a schema/validation issue or reproduction: a flat top five, a hierarchical inspection view, and an advisory progressive inspection queue (max eleven declarations) with receipts. Same-claim evidence is annotated, never reorders. It never claims an exact implementation owner or per-case confidence and does not edit, gate, or capture memory.",
      inputSchema: {
        issue: z.string().min(1).max(100_000).describe("Issue report or reproduction prose, including observed and expected behavior when available."),
        limit: z.number().int().min(1).max(5).optional().describe("Candidate count, capped at five (default 5)."),
        evidence: VerifiedEvidenceReceiptSchema.optional().describe("Optional verified evidence for this exact issue claim. It is reported and attached to candidates but cannot change ranking."),
        cwd: cwdHintField,
      },
    },
    async ({ issue, limit, evidence }): Promise<ToolResult> => {
      try {
        const collection = collectCorrectionStageSources(root, issue);
        const diagnostic = diagnoseIssueCorrectionStage(issue, collection.sources, limit ?? 5, evidence);
        return ok(`${formatCorrectionStageDiagnostic(diagnostic)}\nScan: ${collection.files_read} source file(s), ${collection.files_skipped} skipped by safety/budget limits.`);
      } catch (error) {
        return err(`Could not build the correction-stage shortlist: ${(error as Error).message}`);
      }
    },
  );

  // -- hunch_evidence_map (verified behavioral receipt compiler) ------------
  server.registerTool(
    "hunch_evidence_map",
    {
      title: "Compile a verified behavioral evidence map",
      description:
        "Compile supplied red-target/green-control, execution, and intervention observations into a bounded read-only evidence map. Useful for bugs, regressions, design invariants, and any other testable behavior. This tool executes no code, mutates nothing, and never converts behavioral influence into an exact correction-owner claim.",
      inputSchema: {
        version: z.literal(1).describe("Receipt schema version; currently 1."),
        claim: z.string().trim().min(1).max(100_000).describe("The behavior or invariant being tested."),
        probe: EvidenceProbeSchema,
        execution: z.array(EvidenceExecutionSchema).max(500).optional(),
        interventions: z.array(EvidenceInterventionSchema).max(500).optional(),
      },
    },
    async (receipt): Promise<ToolResult> => {
      try {
        return ok(formatVerifiedEvidenceMap(compileVerifiedEvidenceMap(receipt)));
      } catch (error) {
        return err(`Could not compile the verified evidence map: ${(error as Error).message}`);
      }
    },
  );

  // -- hunch_now (the hot view: recent activity + roadmap) --------------------
  // The store in use. A private overlay beside a public store is only counted: an assistant may
  // paste this anywhere (dec_29eff08c69); `hunch now --private` lists it in a terminal. When the
  // memory itself lives outside the repository, the reply says to keep it there (keepOut.ts).
  // Exception: a queued commit-repair's liveness is checked against the full store, so a
  // private-overlay decision's id and commit shas (never its title) may appear in the
  // escalation line.
  server.registerTool(
    "hunch_now",
    {
      title: "Recent activity + the roadmap (the hot view)",
      description:
        "What just happened and what is next, straight from the graph: the last N decisions, the ROADMAP, and any inline human question. Call at session start to orient, or before planning. Same data as the wiki's now.md. Public store only.",
      inputSchema: {
        recent_limit: z.number().optional().describe("How many recent decisions to include (default 5)."),
        roadmap_limit: z.number().optional().describe("How many roadmap entries to include (default 2); the rest are counted."),
      },
    },
    async ({ recent_limit, roadmap_limit }): Promise<ToolResult> => {
      // Bounded by default (#371): the hot view is read at session start, so its
      // size is paid on every session; the rest stays one call away.
      const decisions = store.told(store.inUseRecs("decisions"));
      const { recent, roadmap, pendingReview } = nowData(decisions, recent_limit ?? 5);
      const shownRoadmap = roadmap.slice(0, Math.max(0, roadmap_limit ?? 2));
      const L: string[] = [`🔥 Recent (${recent.length}):`];
      if (!recent.length) L.push("  (no decisions recorded yet)");
      const by = new Map(decisions.map((d) => [d.id, standing(d)]));
      for (const r of recent) L.push(`  ${r.date} [${by.get(r.id) ?? r.status}] ${r.title} (${r.id}${r.topic ? `, ${r.topic}` : ""})`);
      if (decisions.length > recent.length) L.push(`  +${decisions.length - recent.length} more — hunch_now(recent_limit) or hunch now`);
      L.push("", `🗺 Roadmap — live proposed decisions (${roadmap.length}):`);
      if (!roadmap.length) L.push("  (empty — record intent as a PROPOSED decision and it appears here)");
      for (const r of shownRoadmap) L.push(`  • ${r.title} (${r.id}${r.topic ? `, ${r.topic}` : ""}, since ${r.date})\n      ${r.note}`);
      if (roadmap.length > shownRoadmap.length) L.push(`  +${roadmap.length - shownRoadmap.length} more — hunch_now(roadmap_limit) or hunch now`);
      const unlisted = store.memoryOverlayDir ? 0 : store.recs("decisions").length - decisions.length;
      if (unlisted > 0) L.push("", `${unlisted} private decision(s) not listed: \`hunch now --private\` in a terminal shows them.`);
      if (pendingReview > 0) L.push("", `${pendingReview} legacy un-vouched draft(s) — \`hunch adopt-drafts\` auto-trusts them as advisory (new captures land trusted automatically).`);
      // Workspace ledger, from stored records only (same store as the rest
      // of this view; no git, so the hot view stays fast). Machine labels are user-chosen
      // and the default is anonymous, so the line is publishable by construction.
      const ws = workspaceSummaryLine(store.inUseRecs("workspaces"), workspacesConfig(readConfig(hunchPaths(root))));
      if (ws) L.push("", ws);
      const escalations = pendingEscalations(decisions);
      escalations.push(...premiseEscalations(decisions, { now: new Date().toISOString(), exists: (p) => existsSync(join(root, p)) }));
      // Liveness is checked against the FULL store (the title stays scoped to advisory
      // records), so an overlay decision's repair does not go silent.
      escalations.push(...editConflictEscalations([...store.inUseRecs("decisions"), ...store.inUseRecs("constraints"), ...store.inUseRecs("bugs"), ...store.inUseRecs("findings")]));
      const repairQueue = readActivePendingRepairs(root);
      escalations.push(...commitRepairEscalations(repairQueue, store.inUseRecs("decisions"), store.recs("decisions"), withheldRewrites(root, repairQueue)));
      // A duplicate-id commit-repair follower whose own answer is "act on a different
      // entry first" is not a question to raise (#61).
      const actionable = actionableEscalations(escalations);
      if (actionable.length) {
        L.push("", `⚖ ${actionable.length} decision(s) need the human's call — ASK inline (never queue): ${actionable.map((e) => e.question).join(" · ")}`);
      }
      return ok(L.join("\n"));
    },
  );

  // -- hunch_workspaces (the workspace ledger: worktrees + branches across machines) --
  // READ-ONLY by design (docs/workspace-ledger.md): an agent can see what is prunable but
  // can only act through the CLI, where a human confirms. This machine is read live from
  // git; other machines come from stored records, which are display-only.
  server.registerTool(
    "hunch_workspaces",
    {
      title: "Worktrees and branches across machines",
      description:
        "Worktrees per machine and every local branch with a deterministic verdict — merged (ancestry / squash / rebase), never pushed, upstream gone, dirty — plus a recommended action; inventory flags files dirty in two worktrees. Use INSTEAD of git branch / git worktree list to see what is open, stale, or deletable. This machine is read live; others from memory. Read-only. Not for design rationale (hunch_why) or code structure (hunch_structure).",
      inputSchema: {
        view: z.enum(["inventory", "branches"]).optional().describe("inventory = one row per worktree (default); branches = one row per branch with its verdict and action."),
        machine: z.string().optional().describe("Only this machine label."),
        branch: z.string().optional().describe("Only this branch name."),
        merged_only: z.boolean().optional().describe("branches view: only branches proven merged."),
      },
    },
    async ({ view, machine, branch, merged_only }): Promise<ToolResult> => {
      const scans = await scanWorktreesAsync(root);
      const ledger = workspaceLedgerView(store, root, { scans });
      // Publish the observation this read just took, so the machines that ask about the
      // ledger are also the machines visible IN it — the one moment the data provably
      // matters, with no timer and no child process (a detached snapshot child held a
      // Windows clone directory open and broke an unrelated test's teardown). The git
      // hooks remain the normal path; this covers a host that has none yet. Best effort:
      // the read never fails because memory could not be written.
      // HUNCH_WORKSPACE_REFRESH=0 opts out entirely.
      if (process.env.HUNCH_WORKSPACE_REFRESH !== "0" && snapshotHasHome(store, root)) {
        try { recordWorkspaceSnapshot(store, root, { live: ledger.live }); } catch { /* the ledger is a side effect of the read, never its blocker */ }
      }
      const opts = { staleAfterDays: ledger.config.stale_after_days };
      if (view === "branches") {
        let rows = branchRows(ledger.records, opts);
        if (machine) rows = rows.filter((r) => r.machines.includes(machine));
        if (branch) rows = rows.filter((r) => r.name === branch);
        if (merged_only) rows = rows.filter((r) => r.merged.status === "merged");
        const text = rows.length ? renderBranchTable(ledger, rows) : `No branches match${workspaceFilterNote({ machine, branch, merged_only })}.\n\n${renderBranchTable(ledger, rows)}`;
        return { content: [{ type: "text", text }], structuredContent: { machine: ledger.machine.label, branches: rows } };
      }
      // Inventory only: this machine's per-worktree uncommitted paths, read live, so two
      // agents in sibling worktrees can see they are editing the same files.
      const inventory = { ...ledger, local: localWorktreeChanges(root, { scans }) };
      let rows = worktreeRows(ledger.records, opts);
      if (machine) rows = rows.filter((r) => r.machine === machine);
      if (branch) rows = rows.filter((r) => r.branch === branch);
      const text = rows.length ? renderWorktreeTable(inventory, rows) : `No worktrees match${workspaceFilterNote({ machine, branch })}.\n\n${renderWorktreeTable(inventory, rows)}`;
      return { content: [{ type: "text", text }], structuredContent: { machine: ledger.machine.label, worktrees: rows, local_changes: localChangeRows(inventory.local), same_branch: inventory.local?.sameBranch ?? [] } };
    },
  );

  // -- hunch_escalations (the inline "ask the human" surface) -----------------
  // Captured memory auto-trusts; this returns ONLY what the graph can't resolve
  // itself, framed as questions to raise in conversation: topic conflicts, plus the
  // Constitution's human moments (a candidate awaiting review, a proposed policy
  // whose activation is a human call — §59.5.3). Public store only — same
  // jurisdiction rule as hunch_now (an assistant may paste it). Client-agnostic
  // (con_e04226bd05): no Claude-specific behavior.
  server.registerTool(
    "hunch_escalations",
    {
      title: "Decisions the human must make now (ask inline, not a queue)",
      description:
        "Decisions only the human can make, so you ASK THE USER before acting: topic conflicts (>1 live decision per topic), premise-stale decisions (the recorded reason no longer holds; authority is unchanged until the human re-attests, supersedes, or retires), a queued commit-provenance repair (`hunch repair-provenance --apply`, never applied unattended), and Constitution policies awaiting review or activation. Normally empty. Never decide an entry for the user — silence is never approval.",
      inputSchema: {},
    },
    async (): Promise<ToolResult> => {
      const told = store.told(store.inUseRecs("decisions"));
      const items: Escalation[] = pendingEscalations(told);
      // Premise decay: a live decision whose recorded reason died. Question-framed
      // like every entry here — authority never changes until the human answers.
      items.push(...premiseEscalations(told, { now: new Date().toISOString(), exists: (p) => existsSync(join(root, p)) }));
      // Live set is the full store, for the reason given in the sibling hunch_now handler.
      items.push(...editConflictEscalations([...store.inUseRecs("decisions"), ...store.inUseRecs("constraints"), ...store.inUseRecs("bugs"), ...store.inUseRecs("findings")]));
      const repairQueue = readActivePendingRepairs(root);
      items.push(...commitRepairEscalations(repairQueue, store.inUseRecs("decisions"), store.recs("decisions"), withheldRewrites(root, repairQueue)));
      try {
        items.push(...policyEscalations(new ConstitutionService(store, root).list({ publicOnly: true }).map((p) => ({ ...p, last_action: p.audit.at(-1)?.action ?? null }))));
      } catch { /* constitution unavailable — memory escalations still surface */ }
      if (!items.length) return ok("✓ Nothing needs a human decision — memory is auto-trusted and self-consistent.");
      // Only actionable entries are questions to raise; non-actionable followers still
      // appear below for transparency (#61).
      const L: string[] = [escalationHeadline(items, "mcp"), ""];
      for (const e of items) {
        // Non-actionable entries are marked distinctly so they read as informational, not as a question.
        L.push(`${e.actionable === false ? "·" : "⚖"} ${e.question}`);
        L.push(`   ${e.detail}`);
        L.push(`   → ${e.resolution}`, "");
      }
      return ok(L.join("\n"));
    },
  );

  // -- hunch_hld (HLD import + one-question-at-a-time grilling) --------------
  server.registerTool(
    "hunch_hld",
    {
      title: "Import and grill a high-level design",
      description:
        "Bring a high-level design (Markdown with Mermaid, a .mmd file, or a draw.io diagram) into Hunch and close its gaps with the human. action:\"import\" parses it deterministically and returns the questions protocol plus the first question; \"next\" returns the next open question; \"answer\" records the HUMAN's answer to one question (never your own guess; skip:true only when the human says to skip); \"status\" lists drafts or shows one. Ask ONE question at a time. Approval is human-only, in a terminal: hunch hld-approve <file> --reviewed-by <name>, which locks the design.",
      inputSchema: {
        action: z.enum(["import", "next", "answer", "status"]),
        file: z.string().max(1024).optional().describe("repo-relative HLD file (required except for status)"),
        question_id: z.string().regex(/^q_[a-f0-9]{8}$/).optional().describe("for answer: the question being answered"),
        answer: z.string().max(4000).optional().describe("for answer: the human's answer, in their words"),
        skip: z.boolean().optional().describe("for answer: the human chose to skip this question"),
        cwd: cwdHintField,
      },
    },
    async ({ action, file, question_id, answer, skip }): Promise<ToolResult> => {
      try {
        const source = file ? hldCanonicalSource(root, repoRelativeTarget(file, root)) : null;
        const { dir: overlay, own } = source ? designHome(store, root, source) : { dir: store.memoryOverlayDir, own: false };
        const kept = own ? `${KEPT_NOTE}\n` : "";
        const save = (d: HldDraft): void => { writeHldDraft(root, d, overlay); if (overlay && !own) flushCapture(store, hunchPaths(root).hunch, true, "hunch: design answers"); };
        if (action === "status" && !file) {
          const drafts = allDesigns(store, root);
          if (!drafts.length) return ok("No HLD drafts. Import one with hunch_hld(action:\"import\", file).");
          return ok(drafts.map(({ draft: d, home }) => `${d.source} [${hldApprovalState(root, d, home) === "unverified" ? "approval unverified" : hldApprovalState(root, d, home)}] ${hldOpenCount(d)}/${d.questions.length} open`).join("\n"));
        }
        if (!source) return invalid("give file: a repo-relative HLD file outside .hunch/");
        if (action === "import") {
          // agents never reopen: any approval or lock refuses (matched on kind, not message text)
          const block = hldReimportBlock(root, source, readHldDraft(root, source, overlay));
          if (block) return refused(block.message);
          // Question text is saved in the draft: only PUBLIC components when the draft is committed here.
          const { draft, carried, parsed } = importHld(root, source, overlay ? store.recs("components") : store.json.loadAll("components"), { overlay });
          save(draft);
          const unread = parsed.warnings.length ? `Diagram lines Hunch could not read (tell the human):\n${parsed.warnings.map((w) => `- ${w}`).join("\n")}\n\n` : "";
          return ok(`${kept.trimStart()}${unread}${carried ? `${carried} earlier answer(s) carried over.\n` : ""}${hldGrillingProtocol(draft)}`);
        }
        if (action === "answer") {
          if (!question_id) return invalid("answer needs question_id");
          if (!skip && !answer?.trim()) return invalid("answer needs the human's answer text, or skip:true when the human chose to skip");
        }
        const draft = readHldDraft(root, source, overlay);
        if (!draft) return invalid(`no draft for ${source}; call hunch_hld(action:"import", file:"${source}") first`);
        if (action === "next" || action === "status") return ok(hldGrillingProtocol(draft, hldApprovalState(root, draft, overlay)));
        if (!question_id) return invalid("answer needs question_id");
        // Any lock on the source or the draft (or a corrupt registry) blocks, whatever the draft's status says.
        const block = hldReimportBlock(root, source, draft);
        if (block) return refused(`${block.message} Answers cannot be recorded.`);
        if (hldSourceSha(root, source) !== draft.source_sha256) return refused(`${source} changed since it was imported; re-import it first (hunch_hld action:"import").`);
        const next = answerHldQuestion(draft, question_id, { text: answer, skip: !!skip, via: "agent" });
        save(next);
        return ok(`Recorded ${question_id}.${kept}\n\n${hldGrillingProtocol(next)}`);
      } catch (e) {
        const message = (e as Error).message;
        return /approved, locked|approved and locked/.test(message) ? refused(message) : invalid(message);
      }
    },
  );

  // -- hunch_review_imported_adr (the chat-native countersign) --------------
  server.registerTool(
    "hunch_review_imported_adr",
    {
      title: "Apply the human's exact imported-ADR answer",
      description:
        "Use ONLY after the human explicitly answers the imported-ADR question that `hunch review` prints (with both hashes) with approve or decline, in this conversation. Never infer approval from silence, continued work, an earlier generic sign-off, or the ADR file's own status. The source and review hashes bind the answer to the exact bytes and mapped meaning shown. Approve grants human-confirmed authority; decline records review but keeps the ADR advisory.",
      inputSchema: {
        decision_id: z.string().regex(/^dec_[A-Za-z0-9_-]+$/),
        expected_source_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        expected_review_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/).describe("Mapped-decision hash printed with the question; catches importer-semantic changes even when source bytes are unchanged."),
        disposition: z.enum(["approve", "decline"]),
        reviewed_by: z.string().min(1).max(128).optional().describe("Credential-free reviewer label; defaults to human:interactive-chat for a direct answer in this chat."),
        cwd: cwdHintField,
      },
    },
    async ({ decision_id, expected_source_hash, expected_review_hash, disposition, reviewed_by }): Promise<ToolResult> => {
      try {
        const find = () => store.advisoryRecs("decisions").find((candidate) => candidate.id === decision_id);
        let decision = find();
        if (!decision) {
          const abstention = confirmSharedRecord(`imported ADR ${decision_id}`);
          if (abstention) return err(abstention);
          decision = find();
        }
        if (!decision) return invalid(`Imported ADR ${decision_id} is not present in the current advisory memory home.`);
        // Approval grants human authority, so the agent's report that the human approved
        // is not enough: the human confirms in the client prompt, a channel the agent does
        // not control, or approves with the CLI. An unconfirmed decline is refused and writes nothing.
        {
          const confirmation = await askHumanToConfirm(server, [
            disposition === "approve" ? "Hunch: an agent reports that you approved this imported ADR as your decision. Confirm only if YOU approve it." : "Hunch: an agent reports that you declined this imported ADR. Confirm only if YOU decline it.",
            "",
            `Title: ${clipForPrompt(decision.title, 200)}`,
            `Decision: ${clipForPrompt(decision.decision || "(none)")}`,
            `Source hash: ${expected_source_hash}`,
            "",
            disposition === "approve" ? "Confirmed, it carries your authority (human_confirmed). Unconfirmed, it stays advisory." : "Confirmed, the decline is recorded and the ADR stays advisory. Unconfirmed, nothing is written.",
          ].join("\n"));
          if (confirmation !== "confirmed") {
            return refused(
              `Not ${disposition === "approve" ? "approved" : "declined"}: ${unconfirmedReason(confirmation)}, so ${decision_id} stays advisory and nothing was written. ` +
                (disposition === "decline" ? `The human declines it by running: hunch review --decline-import ${decision_id} --expected-source-hash ${expected_source_hash} --expected-review-hash ${expected_review_hash} --reviewed-by <you>` : `The human approves it by running: hunch review --approve-import ${decision_id} --expected-source-hash ${expected_source_hash} --expected-review-hash ${expected_review_hash} --reviewed-by <you>`),
            );
          }
        }
        const reviewed = applyImportedAdrReview(decision, {
          disposition,
          expectedSourceHash: expected_source_hash,
          expectedReviewHash: expected_review_hash,
          reviewer: reviewed_by ?? "human:interactive-chat",
        });
        const home = store.captureHome(false, "decisions");
        store.putCapture("decisions", reviewed, home === "private");
        store.reindexIfMoved();
        // next-commit (#729): an MCP call never rewrites a grounding doc, whatever this machine's autoCommit says.
        if (home === "public" && !store.autoCommit && !inNextCommitMode(hunchPaths(root).hunch)) refreshExistingGrounding(root, store);
        const flush = flushCapture(store, hunchPaths(root).hunch, home === "private", `hunch: ${disposition} imported ADR ${decision_id}`, startupTeamRoute ?? undefined, undefined, "decisions");
        const remaining = pendingImportedAdrReviews(store.advisoryRecs("decisions"));
        const outcome = disposition === "approve"
          ? `${decision_id} is now human-confirmed authority for ${expected_source_hash}.`
          : `${decision_id} was reviewed for ${expected_source_hash} and remains advisory.`;
        const next = remaining.length
          ? ` ${remaining.length} imported live ADR(s) work as unsigned advice (hunch signoff --all).`
          : " No imported ADR review questions remain.";
        return ok(`✓ ${outcome}${flushNote(flush, home, store.mode, hunchPaths(root).hunch, store.privateDir)}${next}${groundingSkipNote(root)}`);
      } catch (error) {
        return err(`Could not apply the imported-ADR answer: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  );

  // -- hunch_wiki_status (generated-wiki freshness) ---------------------------
  server.registerTool(
    "hunch_wiki_status",
    {
      title: "Freshness of the generated wiki (public home)",
      description:
        "Which generated wiki pages are fresh vs stale (graph moved, source doc changed, hand-edited), plus the specs ledger's doc grades. Call before trusting wiki pages or when deciding whether `hunch wiki --heal` is needed. Public home only — the private overlay wiki is a local concern.",
      inputSchema: {},
    },
    async (): Promise<ToolResult> => {
      const home = publicHome(root);
      if (!readWikiManifestAt(home.manifestPath)) return ok("No wiki adopted in this repo (no wiki manifest). Generate one with `hunch wiki`.");
      const s = wikiStatus(store, home, root);
      const stale = [...s.entries.filter((e) => e.state !== "fresh").map((e) => `${e.page} — ${e.reason || e.state}`),
        ...(s.specs.state !== "fresh" ? [`${s.specs.page} — doc grade snapshot moved`] : []),
        ...(s.now.state !== "fresh" ? [`${s.now.page} — activity/roadmap moved`] : []),
        ...(s.index.state !== "fresh" ? [`${s.index.page} — index inputs moved`] : []),
        ...s.adoptions.filter((a) => a.state !== "fresh").map((a) => `${a.page} — adopted copy of ${a.doc.rel} (${a.state})`)];
      const grades = { grounded: s.docs.filter((d) => d.status === "grounded").length, stale: s.docs.filter((d) => d.status === "stale").length, unverified: s.docs.filter((d) => d.status === "unverified").length };
      const head = `Wiki "${home.dir}/": ${s.entries.length} component page(s), ${s.adoptions.length} adopted doc(s). Docs graded: ${grades.grounded} grounded / ${grades.stale} stale / ${grades.unverified} unverified.`;
      if (!stale.length && !s.orphans.length && !s.adoptionOrphans.length) return ok(`${head}\n✓ Everything fresh.`);
      const orphans = [...s.orphans, ...s.adoptionOrphans].map((p) => `${p} — orphaned (heal removes it)`);
      return ok(`${head}\n${[...stale, ...orphans].map((l) => `· ${l}`).join("\n")}\nHeal: \`hunch wiki --heal\`.`);
    },
  );

  // -- hunch_timeline (decision history) ------------------------------------
  server.registerTool(
    "hunch_timeline",
    {
      title: "The decision history for a file/symbol",
      description:
        "Time-travel: the decisions touching a file/symbol over time — what was believed, its valid-time window, and what superseded it. Use to understand how (and why) the design changed, and to avoid re-introducing a deliberately-retired approach.",
      inputSchema: { target: z.string().describe("A file path or symbol name."), page: z.number().int().min(1).optional().describe("Next page of a long list (default 1).") },
    },
    async ({ target, page = 1 }): Promise<ToolResult> => {
      const all = store.timeline(target);
      const tl = all.slice((page - 1) * TIMELINE_CAP, page * TIMELINE_CAP);
      if (all.length && !tl.length) return ok(`Nothing more: the timeline of "${target}" has ${Math.ceil(all.length / TIMELINE_CAP)} page(s).`);
      if (!tl.length) return ok(`No decision history for "${target}" yet.`);
      const lines = tl.map((d) => {
        const from = (d.valid_from ?? d.date).slice(0, 10);
        const window = d.valid_to ? `${from} → ${d.valid_to.slice(0, 10)}` : `${from} → now`;
        const sup = d.superseded_by ? ` (superseded by ${d.superseded_by})` : "";
        return `  • ${d.id} [${d.superseded_by ? d.status : standing(d)}] (${window})${sup}\n      ${d.title}`;
      });
      return ok(`Decision timeline for "${target}" (newest first):\n${lines.join("\n")}${all.length > page * TIMELINE_CAP ? `\n  …(+${all.length - page * TIMELINE_CAP} older: hunch_why(${JSON.stringify(target)}, view: "timeline", page: ${page + 1}))` : ""}`);
    },
  );

  // -- hunch_capture_decision (decision-grounding: the grilling front door) --
  server.registerTool(
    "hunch_capture_decision",
    {
      title: "Capture a decision (grilling interview)",
      description:
        "Start a decision-capture interview ('/capture', 'grill me'): returns the protocol — ONE question at a time until resolved — and a capture-session token; writes nothing. Then commit via hunch_record_decision with the token + confirmed topic. The token is NOT a human signature: human-confirmed authority needs the human's own confirmation (client prompt, or `hunch review --confirm <id>`). Not for corrections (hunch_record_correction) or observations (hunch_record_finding).",
      inputSchema: {
        topic: z.string().optional().describe("proposed topic anchor (confirm with the human before committing)"),
        seed: z.string().optional().describe("what the decision is about, to focus the first question"),
        deciding: z.boolean().optional().describe("the choice is NOT yet made — prepend the verdict loop (candidates → evidenced attacks → convergence → tripwires) so alternatives_rejected come from attacks that actually ran, then grill and record as usual"),
      },
    },
    async ({ topic, seed, deciding }): Promise<ToolResult> => {
      const token = issueCaptureToken();
      return ok(`${grillingProtocol(topic, token, !!deciding)}${seed ? `\n\nSeed: ${seed}` : ""}`);
    },
  );

  // -- hunch_current_decision (decision-grounding: current(topic)) ----------
  server.registerTool(
    "hunch_current_decision",
    {
      title: "Current decision for a topic",
      description:
        "Decision-grounding: return the single CURRENT (accepted, non-superseded) decision anchored to a topic — the authoritative answer a doc or diff is checked against, plus what it rejected. A shared-store miss is confirmed against fresh team memory before Hunch says the topic has no current decision. If freshness is unavailable, or a topic has an unresolved collision (>1 live), it injects nothing (fail-safe).",
      inputSchema: { topic: z.string().describe("the decision anchor, e.g. 'auth-transport'") },
    },
    async ({ topic }): Promise<ToolResult> => {
      let decs = store.told(store.allRecs("decisions"));
      let live = liveForTopic(decs, topic);
      // A prior transient fetch failure may have placed ordinary tool traffic in
      // backoff. That is acceptable for cached positive reads, but an exact topic
      // miss must be confirmed against fresh team memory (confirmSharedMiss).
      if (live.length === 0 && store.mode === "shared" && store.privateDir) {
        const abstention = confirmSharedMiss(`topic "${topic}" has no current decision`, `topic "${topic}"`);
        if (abstention) return err(abstention);
        decs = store.told(store.allRecs("decisions"));
        live = liveForTopic(decs, topic);
      }
      if (live.length === 0) {
        const waiting = decs.filter((d) => sameTopic(d.topic, topic) && standingNote(d.title));
        return ok(`No current decision for topic "${topic}". ${waiting.length ? `Not in force here: ${waiting.map((d) => `${d.id} ${d.title}: ${d.decision}`).join("; ")}` : "(Un-anchored, or never captured.)"}${unreadable(store)}`);
      }
      if (live.length > 1) {
        const list = live.map((d) => `${d.id} ("${bareTitle(d.title)}")`).join(", ");
        return ok(`Topic "${topic}" has an UNRESOLVED collision (${live.length} live decisions): ${list}.\nGrounding injects nothing until this is resolved — supersede one, or split the topic.`);
      }
      const d = live[0]!;
      const rejected = rejectedForTopic(decs, topic);
      const rej = rejected.length ? `\n    rejected: ${rejected.join("; ")}` : "";
      const hist = historyForTopic(decs, topic);
      const chain = hist.length > 1 ? `\n    history: ${hist.length} decisions on this topic (current is newest)` : "";
      return ok(`Current decision for "${topic}": ${d.id} — "${d.title}" (${d.status}).\n    ${d.decision}${rej}${chain}${provLine(d)}`);
    },
  );

  // -- hunch_record_decision (write-back) -----------------------------------
  server.registerTool(
    "hunch_record_decision",
    {
      title: "Record a decision (write-back)",
      description:
        "Persist a Decision (ADR) with provenance when the human makes or confirms one in conversation; routine choices are captured from commits. private:true keeps it in the HUNCH_PRIVATE_DIR overlay, never committed here. Returns id, home, status. Not for an agent-obeyed rule (hunch_record_correction) or an observation (hunch_record_finding). Errors: 'Refused:' a gate held (don't retry); 'Invalid:' fix arguments; 'Failed to' internal.",
      inputSchema: {
        decision: z.object({
          title: z.string(),
          context: z.string().optional(),
          decision: z.string().optional(),
          consequences: z.array(z.string()).optional(),
          alternatives_rejected: z.array(z.string()).optional(),
          comeback: z.array(z.string()).optional().describe('per rejected alternative, in the same order: what in code or config would bring it back, "" if nothing would. Packages count anywhere (npm: pypi: go: composer: gem: crate: maven: nuget: image: action: tf: chart:), e.g. "npm:moment npm:moment-timezone", "go:github.com/spf13/viper"; code in a folder, as wide as the decision: "symbol:localStorage in src", "pattern:^export default in src/ui"'),
          related_files: z.array(z.string()).optional(),
          related_components: z.array(z.string()).optional(),
          topic: z.string().optional().describe("one topic per decision; lets Hunch catch docs that drift from it"),
          // FLAT, matching PremiseSchema exactly. A nested { check: {...} } shape is
          // silently STRIPPED by Zod, leaving a claim-only premise — and a claim-only
          // premise is "documented only (no check attached)", which ALWAYS HOLDS. An
          // agent following a wrong schema would record a premise that can never fire:
          // the exact fail-open this feature exists to prevent. Keep in lockstep with
          // PremiseSchema in src/core/types.ts.
          premises: z.array(z.object({
            claim: z.string().min(1).describe("human-readable reason"),
            path_absent: z.string().optional().describe("holds while this repo-relative path does NOT exist; requires `under`. Prefer path_exists."),
            under: z.string().optional().describe("required with path_absent: an EXISTING repo-relative ancestor ('src/gateway' -> under 'src')."),
            path_exists: z.string().optional().describe("holds while this repo-relative path exists"),
            review_by: z.string().optional().describe("holds until this ISO date, then needs re-attesting"),
            attested: z.string().optional().describe("ISO date a human last attested (informational)"),
          })).optional().describe("checkable reasons this decision rests on, one check each. A dead premise only raises a question for the human. Omit on re-record to keep the existing ones."),
          status: z.enum(["proposed", "accepted", "rejected", "superseded"]).optional(),
          commit: z.string().optional(),
          supersedes: z.string().optional().describe("id of a decision this replaces — closes its valid-time window (invalidate, don't delete)"),
          settles: z.string().optional().describe("tht_* id or question of the thinking this decides"),
          private: z.boolean().optional().describe("keep it private: in the private overlay, or only on this machine when memory is shared with a team. If the user wants to work privately from now on, run `hunch work private`"),
        }),
        capture_token: z.string().optional().describe("token from hunch_capture_decision: this write follows an interview. Not a signature; the client may still ask the human to confirm."),
        task_id: saveTaskIdField,
        cwd: cwdHintField,
      },
    },
    async ({ decision, capture_token, task_id }): Promise<ToolResult> => {
      try {
        if (!decision.title.trim()) return invalid("title is required.");
        const misroute = misrouteGuard(root, `"${decision.title.slice(0, 60)}"`, guardEvidence(root, decision.related_files ?? []));
        if (misroute) return misroute;
        // Commit-keyed on the CANONICAL full sha (resolved via git rev-parse), so a
        // human passing the short sha they see in `commit` produces the SAME id as
        // the auto-sync path (which keys on the full sha) — UPGRADING the auto-draft
        // instead of duplicating it. If the ref can't be resolved to a real full
        // sha, fall back to the title/manual namespace so we never key on a raw,
        // unverified string that could collide with (or orphan) a real commit id.
        const resolved = decision.commit ? revParse(decision.commit, root) : null;
        const fullSha = resolved && /^[0-9a-f]{40}$/.test(resolved) ? resolved : null;
        const seed = fullSha ?? `manual:${decision.title}`;
        const privacy = store.privacy(decision.private);
        const home = store.captureHome(privacy, "decisions");
        const onRecord = (at: string): Decision | undefined => home === "private" ? store.getPrivateRec("decisions", at) : store.json.get("decisions", at);
        let id = decisionId(seed);
        let existing = onRecord(id);
        // Going back to a decision that was replaced is a new decision: the old record stays
        // closed, so the topic's history still reads there, away, and back. It starts from what
        // the old one said. A write that only corrects the closed record names a closed status.
        let earlier: Decision | undefined;
        const reopens = decision.status !== "superseded" && decision.status !== "rejected";
        for (let again = 2; reopens && existing && (existing.superseded_by || existing.valid_to); again++) {
          earlier = existing;
          id = decisionId(`${seed}:again:${again}`);
          existing = onRecord(id);
        }
        const prior = existing ?? earlier;
        // A record can't supersede itself. Re-recording under the same title lands on the same
        // id, and the capture nudge below used to say "supersedes: <this id>". Taken literally,
        // that overwrote the link to the decision this one really replaced. Read it as "no new
        // predecessor", so the stored link is kept.
        if (decision.supersedes === id) decision = { ...decision, supersedes: undefined };

        if (decision.supersedes && !store.getRec("decisions", decision.supersedes)) {
          const abstention = confirmSharedRecord(decision.supersedes);
          if (abstention) return err(abstention);
          if (!store.getRec("decisions", decision.supersedes)) {
            return refused(`supersedes "${decision.supersedes}" is no decision on record, so nothing was written. Pass the id of the decision this replaces, or leave supersedes out.`);
          }
        }

        // The ADR lineage comes from the SAME home this write will use (onRecord). A private
        // re-record must retain its own optional fields, but must never inherit a
        // same-id public record (and vice versa).
        // A commit-keyed id intentionally lets a human capture upgrade the machine draft
        // for that commit. Once the slot is human-confirmed, however, a differently
        // identified decision must never reuse it: that would silently replace the first
        // ADR while reporting success (issue #23). Topic is the canonical identity when
        // both sides have one; otherwise a matching title permits anchoring/refining the
        // same record without blocking the existing draft-upgrade contract.
        const sameHumanIdentity = existing?.topic && decision.topic
          ? sameTopic(decision.topic, existing.topic)
          : existing?.title === decision.title;
        // CURATED slots are overwrite-protected, not just human-confirmed ones:
        // agent_recorded testimony carries session content a silent replace would
        // destroy (issue #23's harm, one tier down). Only regenerable machine
        // drafts (llm_draft/inferred synthesis, deterministically re-derivable
        // from the commit) stay upgradeable by a different identity. Same-identity
        // re-record remains the countersign/refine path for every tier.
        const curated = ["human_confirmed", "agent_recorded"].some((t) => existing?.provenance.source.split("+").includes(t));
        // AUTHORSHIP STAMP (memory supply chain): human_confirmed needs a HUMAN act. Any
        // agent can CALL this tool mid-session, possibly steered by untrusted content it
        // read; "the human probably asked me to" is testimony, not a signature. A consumed
        // capture token proves only that hunch_capture_decision was called — also inside
        // the agent's channel — so it licenses ASKING the human (client elicitation, below)
        // and nothing more.
        //
        // Consumed HERE, before the overwrite guard, because the guard's answer depends on
        // it. (Consuming before a possible refusal burns the token, which is the safe
        // direction — a re-run of /capture mints another.)
        const gated = consumeCaptureToken(capture_token);
        const existingTiers = existing?.provenance.source.split("+") ?? [];
        const existingIsHuman = existingTiers.includes("human_confirmed");
        // A slot held only by AGENT TESTIMONY must not block a later human capture — the
        // stamp's own contract says so ("never lock the id slot against a later human
        // capture"). A human_confirmed slot stays protected as before (issue #23): a
        // signature is never displaced by a differently-identified record, vouched or not.
        // Testimony yields only to a HUMAN-CONFIRMED write, so an un-tokened write is
        // refused now and a tokened one is refused below unless the human confirms.
        const slotConflict = curated && !sameHumanIdentity;
        const slotRefusal = () => refused(
          `Decision id ${id} already identifies a different curated decision: ` +
          `"${existing!.title}"${existing!.topic ? ` (topic "${existing!.topic}")` : ""}. ` +
          `Refusing to overwrite it with "${decision.title}"${decision.topic ? ` (topic "${decision.topic}")` : ""}. ` +
          "Record the additional decision without commit, or reuse the incumbent topic/title when refining the same decision.",
        );
        if (slotConflict && (existingIsHuman || !gated)) return slotRefusal();
        // Un-token'd writes land as agent_recorded: fully functional advisory memory that
        // never carries human authority (strict/veto gates key on human_confirmed) and
        // surfaces with a testimony marker. A human countersigns it (client prompt during
        // /capture, or `hunch review --confirm <id>`).
        //
        // A signature already on this slot is INHERITED, never erased. The un-token'd path
        // is exactly what the nudge below tells an agent to do ("re-record… supersedes"),
        // and the tier expression preserved `llm_draft` while dropping `human_confirmed` —
        // so an un-vouched agent write silently stripped human authority from a decision a
        // human had vouched for. That inverts the whole point of the stamp: it exists to
        // stop an agent CLAIMING human authority, not to let one DESTROY it. Downgrading a
        // signature is a human act (`hunch review --reject`, or supersede via /capture).
        // The tier is resolved after the refusal guards below (it may need the human's
        // answer), so `rec` carries a placeholder provenance until then.
        const now = new Date().toISOString();

        const rec: Decision = {
          id,
          title: decision.title,
          // One topic keeps the spelling it was first recorded with.
          topic: (sameTopic(decision.topic, prior?.topic) ? prior!.topic : decision.topic?.trim() || prior?.topic) ?? null,
          status: decision.status ?? "accepted",
          context: decision.context ?? prior?.context ?? "",
          decision: decision.decision ?? prior?.decision ?? "",
          consequences: decision.consequences ?? prior?.consequences ?? [],
          alternatives_rejected: decision.alternatives_rejected ?? prior?.alternatives_rejected ?? [],
          rejected_tripwires: existing?.rejected_tripwires ?? [], // preserve confirmed tripwires across re-record
          // Premises survive a re-record for the same reason tripwires do. Rebuilding the
          // record field-by-field WITHOUT them silently deleted the decision's recorded
          // reasons — so the escalation for a dead premise stopped firing while the
          // decision kept full authority, and nothing reported the loss. That is the exact
          // fail-open premise decay exists to prevent, relocated from the evaluator to the
          // writer — and the escalation's own advice ("re-attest… or re-record") walked
          // straight into it. Caller-supplied premises win; otherwise the incumbent's carry.
          premises: decision.premises ?? prior?.premises ?? [],
          related_components: decision.related_components ?? prior?.related_components ?? [],
          related_files: repoFiles(decision.related_files ?? prior?.related_files ?? [], root),
          supersedes: decision.supersedes ?? existing?.supersedes ?? null,
          superseded_by: existing?.superseded_by ?? null,
          caused_by_bug: existing?.caused_by_bug ?? null,
          commit: decision.commit ?? existing?.commit ?? null,
          valid_from: existing?.valid_from ?? now,
          valid_to: existing?.valid_to ?? null,
          source_session: existing?.source_session ?? currentRunContext().session_id,
          source_run: existing?.source_run ?? currentRunContext().run_id,
          retired: existing?.retired ?? { symbols: [], deps: [] },
          ...(existing?.conformance ? { conformance: existing.conformance } : {}),
          ...(existing?.visibility ? { visibility: existing.visibility } : {}),
          provenance: { source: "agent_recorded", confidence: 0.75, evidence: [...new Set([
            ...(decision.related_files ? repoFiles(decision.related_files, root) : (existing?.provenance.evidence ?? []).map(toPosixTarget)),
            // Where it was made: on a code branch it isn't the team's until that is merged.
            ...(existing ? existing.provenance.evidence.filter((e) => /^(?:unmerged|work|dropped|landed):/.test(e)) : unmergedTag(root, checkedOutBranch(root))),
          ])] },
          date: now,
        };
        // What would bring a rejected option back: given in this call, signed, or given before for
        // an option that is still rejected. The rest is read from the words when it is needed.
        const given = givenTripwires(decision.comeback, rec);
        rec.rejected_tripwires = keptTripwires(existing ?? undefined, given.tripwires, rec.alternatives_rejected);
        // Where this write will actually land (see captureHome). Resolved BEFORE the
        // uniqueness guard: in unified ("shared") mode home is the overlay even when
        // private:false, so the guard must key its incumbent lookup on HOME, not on
        // the flag — keying on the flag let a shared-mode supersede of a public
        // incumbent pass the guard and then no-op the close (two live decisions).
        // Decision-grounding uniqueness guard (§4 Enforcement): never create a SECOND
        // live decision for one topic. Exclude ONLY the incumbent this write will
        // actually close — one resolvable in the SAME store the write lands in. A
        // cross-store supersede (the incumbent lives where this write can't close it)
        // would no-op and leave two live decisions, so it is treated as unresolved
        // (willClose=null) → the guard fires and refuses. Same-id re-record is allowed.
        const topicTaken = (): ToolResult | null => {
          if (!rec.topic || rec.status !== "accepted") return null;
          const willClose = decision.supersedes && store.recBeside("decisions", decision.supersedes, home, privacy)
            ? decision.supersedes
            : null;
          const others = captureConflicts(store.told(store.peerRecs("decisions", privacy)), rec.topic, id, willClose);
          if (others.length) {
            const list = others.map((d) => `${d.id} ("${d.title}")`).join(", ");
            // Setup without --migrate: the old answer is still a file of the code repository.
            if (decision.supersedes && !willClose && store.memoryOverlayDir && home === "private" && store.decisionInStore(decision.supersedes, false)) {
              return refused(
                `Topic "${rec.topic}" already has a live decision: ${list}. ${decision.supersedes} is still committed in the code repository, while new records go to the memory kept outside it, so this write can't close it. ` +
                  `Ask the user to run \`${migrateCommand(root, store.unified ? "shared" : "private")}\` once: it moves the older records over, and then the same call works.`,
              );
            }
            const crossStore = decision.supersedes && !willClose
              ? ` (note: supersedes:"${decision.supersedes}" is not in the ${home} store this write lands in, so it can't be closed from here)`
              : "";
            return refused(
              `Topic "${rec.topic}" already has a live decision: ${list}.${crossStore} ` +
                `Hunch will not create a second current decision for one topic. Resolve it: ` +
                `re-record with supersedes:<id> to replace it (linked, same store), pick a distinct topic to split, or discard this capture.`,
            );
          }
          return null;
        };
        const taken = topicTaken();
        if (taken) return taken;
        // Human confirmation: asked only for a tokened write (the /capture tail — never
        // prompt-spam every agent write), only after every refusal guard has passed (never
        // ask a human to confirm a write that is then refused), and only through the client
        // UI, a channel the agent does not control.
        const confirmation: HumanConfirmation | null = gated
          ? await askHumanToConfirm(server, [
            "Hunch: an agent is recording this engineering decision on your behalf. Confirm only if YOU made this decision.",
            "",
            `Title: ${clipForPrompt(rec.title, 200)}`,
            ...(rec.topic ? [`Topic: ${rec.topic}`] : []),
            `Status: ${rec.status}`,
            `Decision: ${clipForPrompt(rec.decision || "(none)")}`,
            ...(rec.alternatives_rejected.length ? [`Rejected: ${clipForPrompt(rec.alternatives_rejected.join("; "))}`] : []),
            "",
            "Confirmed, it carries your authority (human_confirmed). Unconfirmed, it is kept as agent testimony.",
          ].join("\n"))
          : null;
        const humanSigned = confirmation === "confirmed";
        if (slotConflict && !humanSigned) return slotRefusal();
        // An inherited signature covers only the text the human signed. Changed substance
        // without a fresh confirmation would keep human_confirmed on words nobody vouched for.
        if (existingIsHuman && !humanSigned) {
          if (decisionSubstanceChanged(existing!, rec)) {
            return refused(
              `Decision ${id} is human-confirmed and this write changes its content; refusing to keep the human's signature on unconfirmed text, so nothing was written. ` +
                "Record the change through hunch_capture_decision (or the human's /capture) so the human confirms it in the client prompt.",
            );
          }
          // Same substance: the human's record already says this. Rewriting it would only
          // replace the human's provenance with the agent's, so it is a no-op.
          return ok(`Decision ${id} is human-confirmed and already says this; nothing was written.`);
        }
        // Closing a human-confirmed decision is as much a change to it as rewriting it.
        const supersededIncumbent = decision.supersedes ? store.allRecs("decisions").find((d) => d.id === decision.supersedes) : undefined;
        if (supersededIncumbent && !humanSigned && supersededIncumbent.provenance.source.split("+").includes("human_confirmed")) {
          return refused(
            `Decision ${supersededIncumbent.id} is human-confirmed; an unconfirmed write cannot supersede it, so nothing was written. ` +
              "Record the change through hunch_capture_decision (or the human's /capture) so the human confirms it in the client prompt.",
          );
        }
        const tier = humanSigned || existingIsHuman ? "human_confirmed" : "agent_recorded";
        const source = existing && existing.provenance.source.includes("llm_draft")
          ? `llm_draft+${tier}`
          : tier;
        rec.provenance = { ...rec.provenance, source, confidence: humanSigned ? 0.95 : 0.75 };
        // Route the write to its ONE home: an explicit private:true goes to the overlay
        // (putPrivate throws rather than silently falling public); in unified ("shared")
        // mode EVERY capture goes to the overlay; else the public store.
        // Through putCapture, NOT the raw per-home writers: it carries the cross-home
        // twin guard. Branching on `home` here bypassed that guard, so one id could
        // exist in BOTH stores — after which the merged/private-first read makes the
        // topic-uniqueness check see one record while a later public `supersedes:`
        // closes the other, leaving two live decisions on one topic and grounding
        // silently injecting nothing for it. The guard throws; the surrounding catch
        // turns that into a clean tool error instead of a silent twin.
        // Asked again with other processes held off: a second server may have answered the topic
        // since the first check.
        const written = store.captureExclusively("decisions", privacy, () => {
          const late = topicTaken();
          return late ? { late } : { stored: store.putCapture("decisions", rec, privacy) };
        });
        if (written.late) return written.late;
        const stored = written.stored!;
        const kept = store.isPersonal("decisions", id);
        const observed = observeReportCapture(root, task_id, "decisions", stored, home, !!existing, kept ? undefined : home === "private" ? store.privateDir ?? undefined : hunchPaths(root).hunch);
        // Invalidate, don't delete: closing the superseded decision's valid-time window
        // (+ a supersedes edge) preserves the why-it-changed trail. Route the close to the
        // same store the new record landed in — a private decision supersedes within the
        // private overlay; a public one in the committed store. A private write never
        // mutates the public store.
        const superseded = decision.supersedes
          ? (home === "private" ? store.supersedePrivate(decision.supersedes, rec) : store.supersede(decision.supersedes, rec))
          : null;
        store.reindexIfMoved();
        // Auto-flush the store the record landed in (on by default in every mode): a private
        // record commits+pushes its overlay repo; a public one commits .hunch/ in THIS repo
        // (commit only — it rides the user's next push, never auto-pushing their code branch).
        const flush = flushCapture(store, hunchPaths(root).hunch, privacy, `hunch: capture ${id}`, startupTeamRoute ?? undefined, observed.observe, "decisions");
        const flushed = flushNote(flush, home, store.mode, hunchPaths(root).hunch, store.privateDir) + publicHomeNote(home, store.hasPrivate, rec, hunchPaths(root).hunch) + observed.note;
        // The thinking this answers: linked both ways, and nobody's words change.
        let settledNote = "";
        try {
          const settled = settledByDecision(store, root, rec, decision.settles);
          if (settled) settledNote = `\n\nSettles thinking "${settled.thread.question}" (${settled.thought.id}).${keptThinking(settled)}`;
        } catch (e) { settledNote = `\n\n△ The decision is saved, but the thinking was not settled: ${(e as Error).message}`; }
        // Capture-session gate (staged deprecation, §9.3): the token was consumed
        // above. No token still writes (non-breaking) but lands as agent_recorded with a
        // nudge toward /capture. A token — verified or not — is never a signature: only
        // the human's confirmation (client prompt or `hunch review --confirm`) is.
        const confirmCmd = confirmCommand(id, { private: home === "private" });
        const captureNote = humanSigned
          ? " [via capture front door — confirmed by the human in the client]"
          : existingIsHuman
            ? " [the existing human signature on this record is retained]"
            : gated
              ? `\n\nℹ Interview recorded, but a capture token is not a human signature and ${unconfirmedReason(confirmation!)}, so this record stands as agent_recorded TESTIMONY (advisory; it never carries human authority). The human confirms it by running: ${confirmCmd}`
              : capture_token
                ? `\n\nℹ The capture token could not be verified (server restart or expiry), so this record is stamped agent_recorded. The human confirms it by running: ${confirmCmd}`
                : `\n\n⚠ Recorded WITHOUT a capture interview — the record stands as agent_recorded TESTIMONY (advisory: it never carries human authority). Harden it NOW in one exchange instead of switching flows: answer the first grilling question directly — "What alternative did you seriously consider and reject for '${rec.title.slice(0, 60)}', and what breaks if a future session re-introduces it?" — then fold the answer into alternatives_rejected via a /capture interview (hunch_capture_decision → hunch_record_decision with the same title, which updates ${id} in place; a new title needs supersedes: ${id}). Human authority needs the human's own confirmation: the client prompt during /capture, or \`${confirmCmd}\`. (A future major version will require a capture token here.)`;
        // Quality nudge only when the untokened deprecation nudge isn't already
        // grilling — one advisory voice per response, never two.
        const quality = gated || capture_token ? qualityNudge(rec) : "";
        // The free moment to retire an old decision: the assistant knows both. Hunch only asks.
        const older = mayReplace(rec, kept ? store.told(store.personalRecs("decisions")) : home === "private" ? store.recsInHome("decisions", "private") : store.json.loadAll("decisions"));
        const signedOlder = older.some((d) => d.provenance.source.split("+").includes("human_confirmed"));
        const replaceNote = older.length
          ? `\n\nDoes this replace ${older.map((d) => `${d.id} "${clipForPrompt(d.title).slice(0, 100)}"`).join(" or ")}? If so, record it again with supersedes: <that id>${signedOlder ? " after the user agrees (a person signed it)" : ""}, or the next session gets both. If both stand, do nothing.`
          : "";
        const supNote = (superseded ? ` Superseded ${superseded.id} (window closed at ${rec.valid_from}).`
          : decision.supersedes ? ` ${decision.supersedes} stays open: it is not in the store this record went to.` : "") + leftOut(decision.related_files, root);
        const note = decision.commit && !fullSha ? ` (note: commit "${decision.commit}" could not be resolved — recorded as a standalone decision, not linked to a commit)` : "";
        const where = kept ? KEPT_NOTE + observed.note : decision.private
          ? ` [PRIVATE overlay — not committed to this repo]${flushed}`
          : home === "private" ? ` [${overlayLabel(store)}]${flushed}` : flushed;
        const dest = kept ? "" : destinationNote(destinationRoot(home, store, root), home, root);
        // The chain (nuryel.state/1): a `shipped` receipt in an organization drawer rests on
        // this decision by id + the hash ON FILE + this repository's partition. Hand the ref
        // over now so the agent never rests on a pre-store hash or re-derives the scope.
        const onFile = store.getRec("decisions", id) ?? rec;
        const restsOn = JSON.stringify({ kind: "record", id, record_hash: stateHash(onFile), scope: partitionOf(store) });
        const chainNote = kept ? "" : `\n\nrests_on ref (for a nuryel receipt that implements this decision): ${restsOn}`;
        return ok(`Recorded decision ${id}: "${rec.title}" (status ${rec.status}, ${source}).${where}${dest}${supNote}${note}${watchNote(rec, given.problems)}${settledNote}${replaceNote}${chainNote}${captureNote}${quality}${groundingSkipNote(root)}`);
      } catch (e) {
        return err(`Failed to record decision: ${(e as Error).message}`);
      }
    },
  );

  // -- hunch_record_correction (write-back: "Never Twice") ------------------
  server.registerTool(
    "hunch_record_correction",
    {
      title: "Capture a correction as an enforced constraint (Never Twice)",
      description:
        "When a human corrects the agent ('never call X here'), persist it as a SCOPED Constraint with provenance, so the pre-edit hook and CI Constraint Guard hold every assistant to it. severity:'blocking' only when the human said never/must; applies_to_all:true only for a genuinely repo-wide rule (else scoped to scope_hint_file). supersedes:[con_*] challenges a rule this one reverses (a person replaces it with `hunch replace`). Returns the constraint id, scope, and other active rules on that scope. Not for a design choice (hunch_record_decision) or an observed gap with no rule yet (hunch_record_finding).",
      inputSchema: {
        rule: z.string().describe("The invariant in the human's words, e.g. \"never call the pay-per-token API here\"."),
        scope_hint_file: z.string().optional().describe("Repo-relative file the correction was about; the rule is scoped to it. A path outside the repo is ignored."),
        severity: z.enum(["advisory", "warning", "blocking"]).optional().describe("Default 'warning'. Use 'blocking' only for a hard never/must rule."),
        applies_to_all: z.boolean().optional().describe("True ONLY if the rule is genuinely repo-wide (scopes to **); required to make a repo-wide rule blocking."),
        type: z.enum(["security", "performance", "correctness", "architecture", "compliance"]).optional(),
        rationale: z.string().optional().describe("Why it must hold."),
        source_decision: z.string().optional().describe("id of a decision this correction derives from."),
        private: z.boolean().optional().describe("keep it private: in the private overlay, or only on this machine when memory is shared with a team; enforced locally, never in a public PR comment"),
        capture_token: z.string().optional().describe("token from hunch_capture_decision. Either way the rule is agent testimony, capped at 'warning' until a person confirms it."),
        supersedes: z.array(z.string()).max(16).optional().describe("con_* ids of earlier rules this correction REVERSES. Each is challenged but stays enforced until a person runs `hunch replace <old> <new>`. Only agent-recorded rules; a person retires a confirmed one (`hunch retire-constraint <id>`). A bad id refuses the whole write."),
        task_id: saveTaskIdField,
        cwd: cwdHintField,
      },
    },
    async (input): Promise<ToolResult> => {
      try {
        if (!input.rule || !input.rule.trim()) return invalid("rule is required — state the invariant in plain words.");
        // Same misroute guard as hunch_record_decision: a scope_hint_file that exists in a
        // sibling linked worktree but not here is very likely a subagent that forgot cwd,
        // about to silently scope-and-commit a constraint against the wrong checkout.
        // Passed through guardEvidence — misroutedWorktreeCandidates understands absolute
        // paths itself (see its doc comment). The constraint's own scope glob below is a
        // DIFFERENT job, still relativized against root by buildCorrectionConstraint
        // internally — a sibling worktree's file evidence never reaches that path.
        const correctionMisroute = misrouteGuard(
          root,
          `correction "${input.rule.slice(0, 60)}"`,
          input.scope_hint_file ? guardEvidence(root, [input.scope_hint_file]) : [],
        );
        if (correctionMisroute) return correctionMisroute;
        // root: relativizes an ABSOLUTE scope_hint_file. Agents naturally send absolute
        // paths (edit-tool payloads and MCP roots are absolute) and every consumer matches
        // repo-relative — without this the rule would be blocking-but-inert and would leak
        // the local filesystem path into the committed graph.
        // AUTHORSHIP TIER. A correction recorded through MCP is ALWAYS agent testimony: a
        // capture token (callable and consumable by any agent) proves only that the
        // interview tool was called, and an in-client confirmation is not used here either.
        // The stakes are higher than for a decision — a blocking constraint DENIES edits
        // that match its content check and fails strict checks — so blocking
        // authority comes only from a human running `hunch review --confirm <id> --severity <s>`
        // outside the agent channel. The write is capped below blocking rather than refused:
        // Never Twice still lands immediately and is surfaced at edit time and in CI.
        const now = new Date().toISOString();
        const knownDeps = knownRepoDeps(root);
        // What a human confirmation would grant: the severity the caller requested, after
        // the repo-wide scope guard.
        const requested = buildCorrectionConstraint({ ...input, knownDeps, root, vouched: true }, now);
        // Private corrections go to the overlay (enforced locally via the merged read,
        // never rendered into the public CI comment, which is public-only by construction).
        const privacy = store.privacy(input.private);
        const home = store.captureHome(privacy, "constraints");
        if (home === "public" && requested.source_decision && !store.json.get("decisions", requested.source_decision)) {
          const location = store.getPrivateRec("decisions", requested.source_decision) ? "exists only in the private overlay" : "does not exist in the public home";
          return refused(`source decision ${requested.source_decision} ${location}; refusing to record public correction ${requested.id}.`);
        }
        const built = buildCorrectionConstraint({ ...input, knownDeps, root, vouched: false }, now);
        const existing = home === "private" ? store.getPrivateRec("constraints", built.id) : store.json.get("constraints", built.id);
        // LIFECYCLE: an agent-recorded rule is a Draft (enforced, but unapproved) until a person
        // runs `hunch review --confirm <id>`. It warns but never blocks. A re-record keeps the existing status and challenge.
        const runCtx = currentRunContext();
        const rec: Constraint = {
          ...built,
          // A retired rule re-recorded by an agent comes back as an unapproved draft, never as live authority.
          status: existing && existing.status !== "retired" ? existing.status : "draft",
          challenge: existing && existing.status !== "retired" ? existing.challenge ?? null : null,
          ...(existing && existing.status !== "retired" && existing.retired_from ? { retired_from: existing.retired_from } : {}),
          replaces: existing && existing.status !== "retired" ? existing.replaces : undefined,
          ...(existing?.status === "retired" ? { valid_to: null } : {}),
          source_session: existing?.source_session ?? runCtx.session_id,
          source_run: existing?.source_run ?? runCtx.run_id,
        };
        // A human-confirmed rule is changed only by the same human act that confirmed it.
        // Writing `rec` here would replace the signature with testimony and cap its severity.
        if (existing && existing.provenance.source.split("+").includes("human_confirmed")) {
          return refused(
            `Constraint ${rec.id} is already human-confirmed; an agent write cannot replace or downgrade it, so nothing was written. ` +
              `A change needs the human, outside the agent channel: ${confirmCommand(rec.id, { private: home === "private", severity: requested.severity })}`,
          );
        }
        // An agent cannot rewrite a live rule's scope, severity or rationale by re-recording it: that is
        // a change to approved memory. Only a draft may be re-recorded (and a retired rule returns as a draft).
        if (existing && existing.status === "active") {
          return refused(
            `Constraint ${rec.id} already exists as an ${existing.status} rule; an agent re-record cannot change its scope, severity or rationale, so nothing was written. ` +
              `If it is wrong, call hunch_challenge on ${rec.id}; a person decides what changes.`,
          );
        }
        // A correction that REVERSES an earlier one retires it, so the edit hook never
        // serves both. Every target is checked before any write: a refusal leaves both
        // homes as they were. Same-home only, like a decision supersede.
        const toRetire: Constraint[] = [];
        const alreadyRetired: string[] = [];
        const alreadyChallenged: string[] = [];
        const supersedes = new Set(input.supersedes ?? []);
        if (supersedes.size && home === "private" && !store.hasPrivate && !store.keepsPersonal("constraints", privacy)) {
          return refused("No private store configured — set HUNCH_PRIVATE_DIR before a private correction can supersede a rule; nothing was written.");
        }
        for (const target of supersedes) {
          if (target === rec.id) return refused(`supersedes names ${target}, the rule being recorded; nothing was written.`);
          const found = store.recBeside("constraints", target, home, privacy);
          const elsewhere = home === "private" ? store.json.get("constraints", target) ?? (store.keepsPersonal("constraints", privacy) ? store.overlayRec("constraints", target) : undefined) : store.getPrivateRec("constraints", target);
          if (!found) {
            return refused(
              `supersedes target ${target} ${elsewhere ? `lives in the other memory home, where this ${home} write cannot retire it` : "does not exist"}; nothing was written.`,
            );
          }
          // A legacy twin: retiring only this home's copy would report "Retired" while the
          // other copy stays enforced (the merged read serves the overlay first; public CI
          // reads the public copy).
          if (elsewhere && elsewhere.status !== "retired") {
            return refused(
              `supersedes target ${target} exists in both memory homes; retiring one copy would leave the other enforced, so nothing was written. ` +
                `The human retires it outside the agent channel: hunch retire-constraint ${target}`,
            );
          }
          if (found.status === "retired") { alreadyRetired.push(target); continue; }
          // Retiring a rule is as much a change to it as rewriting it: an agent write may
          // retire only agent testimony, never a rule a human signed or Hunch derived.
          if (!isAgentTestimony(found.provenance.source)) {
            const tier = found.provenance.source.split("+").includes("human_confirmed") ? "human-confirmed" : `not agent testimony (${found.provenance.source})`;
            return refused(
              `Constraint ${target} is ${tier}; an agent write cannot retire it, so nothing was written. ` +
                `The human retires it outside the agent channel: hunch retire-constraint ${target}`,
            );
          }
          toRetire.push(found);
        }
        // Same cross-home twin guard as the decision path above.
        const stored = store.putCapture("constraints", rec, privacy);
        // Consumed only once the rule has landed: a refusal or a refused write must not
        // burn the token.
        const gated = consumeCaptureToken(input.capture_token);
        const kept = store.isPersonal("constraints", rec.id);
        const observed = observeReportCapture(root, input.task_id, "constraints", stored, home, !!existing, kept ? undefined : home === "private" ? store.privateDir ?? undefined : hunchPaths(root).hunch);
        // Invalidate, don't delete: the retired rule keeps its why-it-changed trail.
        // An agent never retires a rule: the superseded rule gets a challenge, and a person replaces it.
        const ctxSup = currentRunContext();
        for (const old of toRetire) {
          if (old.challenge) { alreadyChallenged.push(old.id); continue; }
          challengeRule(store, old.id, { reason: `superseded by ${rec.id}`, by_session: ctxSup.session_id, by_run: ctxSup.run_id });
          appendRuleLog(root, { kind: "challenge", at: now, rule_id: old.id, reason: `superseded by ${rec.id}`, session_id: ctxSup.session_id, run_id: ctxSup.run_id });
        }
        store.reindexIfMoved();
        // Propagate the new rule to EVERY assistant's ambient grounding (Cursor/Copilot/
        // Windsurf/AGENTS.md/CLAUDE.md), so a correction captured in one assistant is held
        // by all of them. Public only — a private rule must never render into committed
        // grounding. Refresh-only: it never scaffolds a doc the project opted out of.
        // Auto-commit refreshes and stages git-clean grounding inside flushCapture.
        // Pre-refreshing would make those paths dirty first, causing the clean-path
        // selector to skip them and leave successful captures with stale HEAD plus
        // dirty AGENTS/assistant docs. Manual mode still refreshes in place.
        if (home === "public" && !store.autoCommit && !inNextCommitMode(hunchPaths(root).hunch)) refreshExistingGrounding(root, store); // overlay rules never render into committed grounding; next-commit never rewrites docs (#729)
        const retiredIds = toRetire.filter((c) => !alreadyChallenged.includes(c.id)).map((c) => c.id).join(", ");
        const flush = flushCapture(store, hunchPaths(root).hunch, privacy, `hunch: capture ${rec.id}${retiredIds ? `, challenge ${retiredIds}` : ""}`, startupTeamRoute ?? undefined, observed.observe, "constraints");
        const flushed = flushNote(flush, home, store.mode, hunchPaths(root).hunch, store.privateDir) + publicHomeNote(home, store.hasPrivate, rec, hunchPaths(root).hunch) + observed.note;
        const enforce = rec.severity === "blocking"
          ? effectiveForbids(rec)
            ? "blocks an edit that breaks it at strict firmness, and fails a PR whose diff breaks it (CI guard); other edits in its scope go through"
            : "is shown when its scope is edited; it has no content check, so it can't stop a change by itself"
          : "flags violating edits and PRs (advisory)";
        const where = kept ? KEPT_NOTE + observed.note : input.private
          ? ` [PRIVATE overlay — not committed to this repo]${flushed}`
          : home === "private" ? ` [${overlayLabel(store)}]${flushed}` : flushed;
        // The Constraint itself is the durable retry queue. Normal `hunch index`
        // and post-commit sync rescan it; no in-process timer can be lost on exit.
        const reviewNote = kept ? "" : "\n\nREVIEW PENDING: After the fix is committed, run hunch index; an installed post-commit hook retries this automatically on the fixing commit. Only the supported static ESM import-declaration package projection is eligible, and it remains activation-blocked; the immediate guard is already durable.";
        // Say plainly which tier this landed in. A silent downgrade would be its own
        // dishonesty: the caller asked for "blocking" and must be told it is not.
        const capped = requested.severity !== rec.severity;
        const why = gated
          ? "Recorded after a capture interview, but a capture token is not a human signature"
          : "Recorded WITHOUT a capture interview or a human confirmation";
        const tierNote = `

⚠ ${rec.status === "draft" ? "This rule is a DRAFT: it warns on matching edits but never blocks until a person approves it. " : ""}${why} — this rule is agent_recorded TESTIMONY${capped ? ` and was capped from "${requested.severity}" to "${rec.severity}"` : ""}. ${rec.status === "draft" ? "Once approved it is a full rule; until then the pre-edit hook surfaces it as a warning. " : "It IS enforced: the pre-edit hook and CI surface it on every matching edit. "}What it cannot do is DENY an edit — only a rule a human confirmed outside the agent channel may block. The human confirms it by running: ${confirmCommand(rec.id, { private: home === "private", severity: requested.severity })}`;
        const dest = kept ? "" : destinationNote(destinationRoot(home, store, root), home, root);
        const retiredNote = (retiredIds ? ` Challenged ${retiredIds} (superseded by ${rec.id}); they stay enforced until a person replaces them: hunch replace <old> ${rec.id}.` : "") +
          (alreadyChallenged.length ? ` Already challenged, left as is: ${alreadyChallenged.join(", ")}.` : "") +
          (alreadyRetired.length ? ` Already retired, left as is: ${alreadyRetired.join(", ")}.` : "");
        // Exact scope match only — deterministic, no similarity guessing. The caller
        // decides whether this correction reverses one of them. This write's home only:
        // those are the rules supersedes can retire, and a public write never echoes
        // overlay rules.
        const scopes = new Set(rec.scope);
        const sameScope = (kept ? store.personalRecs("constraints") : store.recsInHome("constraints", home)).filter((c) => c.id !== rec.id && (c.status === "active" || c.status === "draft") && c.scope.some((g) => scopes.has(g)));
        const SAME_SCOPE_SHOWN = 8;
        const sameScopeNote = sameScope.length
          ? `\n\nSame scope: ${sameScope.length} other active rule(s) on ${rec.scope.join(", ")}: ` +
            sameScope.slice(0, SAME_SCOPE_SHOWN).map((c) => `${c.id} ("${c.statement.slice(0, 80)}")`).join("; ") +
            (sameScope.length > SAME_SCOPE_SHOWN ? `; +${sameScope.length - SAME_SCOPE_SHOWN} more` : "") +
            `. If this correction REVERSES one, re-record it with supersedes:["<id>"] so a person is asked to replace the reversed rule instead of both being served.`
          : "";
        if (existing?.status === "retired") {
          return ok(`Recorded ${rec.id} as a draft; a person approves it with \`hunch review --confirm ${rec.id}\`.${where}${dest}${retiredNote}${reviewNote}${tierNote}${sameScopeNote}${groundingSkipNote(root)}`);
        }
        return ok(`${existing ? "Updated" : "Recorded"} ${rec.severity} constraint ${rec.id}: "${rec.statement}" (scope: ${rec.scope.join(", ")}).${where}${dest}${retiredNote} It now ${enforce}.${reviewNote}${tierNote}${sameScopeNote}${groundingSkipNote(root)}`);
      } catch (e) {
        return err(`Failed to record correction: ${(e as Error).message}`);
      }
    },
  );

  // -- hunch_challenge (lifecycle: an agent disputes a rule) -----------------
  // Deliberately the ONLY lifecycle tool: there is no MCP tool to clear a challenge or
  // activate a draft. Those are human acts (CLI).
  server.registerTool(
    "hunch_challenge",
    {
      title: "Challenge a rule you believe is wrong",
      description:
        "Any agent may challenge a rule it believes is wrong or blocking legitimate work. The rule stays enforced until a person clears the challenge; the challenge and your reason are recorded for review. Returns the rule id and state. Errors: 'Refused:' unknown or retired rule; 'Invalid:' empty reason.",
      inputSchema: {
        rule_id: z.string().min(1).describe("constraint id (con_...)"),
        reason: z.string().min(1).describe("why the rule is wrong; no prompts, transcripts or code"),
      },
    },
    async ({ rule_id, reason }) => {
      try {
        const ctx = currentRunContext();
        if (store.workingPrivately && !store.isPersonal("constraints", rule_id)) return refused("this clone is working privately, and a challenge on a shared rule is seen by everyone. Nothing was written. Tell the user what is wrong with the rule.");
        const c = challengeRule(store, rule_id, { reason, by_session: ctx.session_id, by_run: ctx.run_id });
        appendRuleLog(root, { kind: "challenge", at: new Date().toISOString(), rule_id, reason, session_id: ctx.session_id, run_id: ctx.run_id });
        store.reindexIfMoved();
        flushCapture(store, hunchPaths(root).hunch, !!store.getPrivateRec("constraints", c.id), `hunch: challenge ${c.id}`, startupTeamRoute ?? undefined, undefined, "constraints");
        return ok(`Challenge recorded on ${c.id}. The rule stays enforced until a person clears it (a person runs: hunch challenge clear ${c.id} --reason "<why>").${groundingSkipNote(root)}`);
      } catch (e) {
        const m = (e as Error).message;
        return /reason/.test(m) ? err(`Invalid: ${m}`) : refused(m);
      }
    },
  );

  // -- hunch_signoff (the person thinks one record through and answers) ------
  const PRIVATE_NOTE = "- This is the user's private memory: keep its text out of commits, PRs and public files.";
  server.registerTool(
    "hunch_signoff",
    {
      title: "Manage memory with the user",
      description:
        "Use when the user wants to approve, reword, retire, mark stale or bring back memory. The user answers in their own message or menu; NEVER answer for them. Never stop other work to ask.",
      inputSchema: {
        action: z.enum(["next", "show", "revise", "ask", "list", "plan"]).default("next").describe("next waiting; show any id; list waiting or about; revise: propose a redraft; plan several; ask: client form if chat answers aren't read"),
        id: z.string().optional().describe("con_* or dec_*"),
        about: z.string().optional().describe("words to list by"),
        plan: z.array(z.object({ id: z.string(), answer: z.enum(["apply", "discard", "archive"]), note: z.string().optional() })).optional().describe("apply takes the latest redraft, reopens a closed one"),
        skip: z.array(z.string()).optional(),
        optional: z.boolean().optional().describe("advisory ones too"),
        revision: z.object({
          title: z.string().optional(), text: z.string().optional(), context: z.string().optional(),
          rationale: z.string().optional(), scope: z.array(z.string()).optional(),
          severity: z.enum(["advisory", "warning", "blocking"]).optional(),
          forbids: z.object({ deps: z.array(z.string()).optional(), symbols: z.array(z.string()).optional(), patterns: z.array(z.string()).optional() }).optional().describe("what breaks the rule; else it only warns"),
        }).optional(),
        cwd: cwdHintField,
      },
    },
    async ({ action, id, skip, optional, revision, about, plan }): Promise<ToolResult> => {
      try {
        if (about !== undefined && action !== "list") return invalid("about goes with action \"list\"");
        if (plan && action !== "plan") return invalid("a plan goes with action \"plan\"");
        // "Not found" would speak for the whole team: check a fresh pull before saying it.
        const unknown = [...(id ? [id] : []), ...(plan ?? []).map((step) => step.id)]
          .find((wanted) => !store.getRec(wanted.startsWith("con_") ? "constraints" : "decisions", wanted));
        if (unknown) {
          const abstention = confirmSharedRecord(`record ${unknown}`);
          if (abstention) return err(abstention);
        }
        if (action === "plan") {
          if (!plan) return invalid("plan needs its steps");
          const laid = openPlan(store, root, plan.map(({ id: step, answer, note }) => ({ id: step, verdict: answer, ...(note ? { note } : {}) })));
          if (!laid.ok) return refused(laid.reason);
          return ok([
            laid.value.brief, "",
            "How to run this:",
            ...(plan.some((step) => isPrivateRecord(store, step.id)) ? [PRIVATE_NOTE] : []),
            "- Show the user every step above in plain words, with your honest view on any you doubt. Nothing is written yet.",
            `- End your message with exactly this line, or their answer won't count: ${planLine(laid.value.hash)}`,
            `- To read it aloud, say this in their language: ${laid.value.aloud}`,
            `- They can say apply, "apply except <id>", or change and what they want. Everyday words work for decisions and reminders ("keep the first, drop the second"); a blocking rule is then asked once more. A menu works too if the question contains "plan (${askCode(laid.value.hash)})" and the options are exactly Apply, Change. Hunch tells you what it recorded.`,
          ].join("\n"));
        }
        if (action === "list" && about !== undefined) {
          const rows = findMemory(store, about);
          return ok(rows.length ? [
            `${rows.length} record(s) about "${clipForPrompt(about, 80)}"${rows.length > 30 ? ", best 30" : ""}:`,
            ...rows.slice(0, 30).map((r) => `- ${r.id} (${r.state}): ${clipForPrompt(r.text, 160)}`),
          ].join("\n") : `No rule or decision mentions "${clipForPrompt(about, 80)}".`);
        }
        if (action === "list") {
          const waiting = pendingSignoffs(store);
          const row = (i: (typeof waiting.needed)[number]) => `- ${i.record.id} (${i.reason}${isPrivateRecord(store, i.record.id) ? ", private" : ""}): ${clipForPrompt(i.kind === "constraint" ? i.record.statement : i.record.title, 160)}`;
          return ok([
            waiting.needed.length ? `${waiting.needed.length} waiting for the user:` : "Nothing needs the user's sign-off.",
            ...waiting.needed.slice(0, 40).map(row),
            ...(waiting.optional.length ? [`${waiting.optional.length} other record(s) only inform or remind; signing them is optional (optional: true).`] : []),
            ...(optional ? waiting.optional.slice(0, 40).map(row) : []),
          ].join("\n"));
        }
        if (action !== "next" && !id) return invalid(`${action} needs an id`);
        if (action === "revise" && !revision) return invalid("revise needs a revision");
        if (action !== "revise" && revision) return invalid("a revision goes with action \"revise\"");
        const asked = openSignoff(store, root, { id, skip, optional, revision });
        if (!asked.ok) return refused(asked.reason);
        if (!asked.value) return ok("Nothing needs the user's sign-off.");
        const { item, brief, hash } = asked.value;
        const rid = item.record.id;
        if (action === "ask") {
          if (!server.server.getClientCapabilities()?.elicitation?.form) return refused(`This client can't show the user a form. They can answer in their own terminal: hunch signoff ${rid}`);
          const reply = await server.server.elicitInput({ mode: "form", message: brief, requestedSchema: {
            type: "object",
            properties: {
              answer: { type: "string", title: "Your call", enum: [...VERDICTS] },
              note: { type: "string", title: "Why, or what to change (optional)" },
            },
            required: ["answer"],
          } }, { timeout: 10 * 60 * 1000 }); // the user is thinking, not clicking
          const answer = reply.action === "accept" && typeof reply.content?.answer === "string" ? parseAnswer(reply.content.answer) : null;
          if (!answer) return ok(`The user didn't answer. ${rid} keeps waiting; go on with other work.`);
          const note = typeof reply.content?.note === "string" ? reply.content.note.trim() : "";
          const done = settleSignoff(store, root, rid, { ...answer, ...(note ? { note } : {}) }, hash);
          return done.ok ? ok(`${done.value.changed ? "Recorded: " : ""}${done.value.line}.${done.value.detail ?? ""}${done.value.note ? ` Their words: "${done.value.note}". Redraft it with action "revise".` : ""}${groundingSkipNote(root)}`) : refused(done.reason);
        }
        return ok([
          brief, "",
          "How to run this:",
          "- Check it against the code first. Then tell the user in plain words what it says, why it exists, what it affects and what applying it does. Give your honest view and the best argument against it.",
          "- Ask one question at a time and discuss it as long as they want. Never answer for them; silence is not an answer.",
          `- End each message about it with exactly this line, or their answer won't count: ${askLine(rid, hash)} They reply with that word in chat${item.kind === "constraint" ? " (\"apply as warning\" sets the strength)" : ""}. A menu works too if the question contains "${rid} (${askCode(hash)})" and the options are exactly Apply, Discard, Change, Archive.`,
          "- Hunch reads their reply and tells you what it recorded. If a clear reply brings no such line, use action \"ask\".",
          ...(isPrivateRecord(store, rid) ? [PRIVATE_NOTE] : []),
          "- To change it, use action \"revise\", show the whole new version and ask again with its new line.",
        ].join("\n"));
      } catch (e) {
        return err(`Sign-off failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  );

  /** Commit (and in a team, push) thinking just written, and say where it went. */
  const keptThinking = (r: RecordedThought): string => {
    store.reindexIfMoved();
    const flush = flushCapture(store, hunchPaths(root).hunch, r.isPrivate, `hunch: capture ${r.thought.id}`, startupTeamRoute ?? undefined, undefined, "thoughts");
    const where = store.isPersonal("thoughts", r.thought.id) ? KEPT_NOTE.trim() : r.isPrivate ? "[PRIVATE overlay: not in this repository]"
      : store.unified ? "[SHARED store: your team sees it]"
        : r.home === "private" ? "[memory overlay: not in this repository]"
          : "[in this repository's own .hunch/: whoever can read the repository can read it once you push]";
    return ` ${where}${flushNote(flush, r.home, store.mode, hunchPaths(root).hunch, store.privateDir)}${publicHomeNote(r.home, store.hasPrivate, r.thought, hunchPaths(root).hunch)}`;
  };
  const saveThinking = (t: ThoughtInput & { settled_by?: string; private?: boolean }): ToolResult => {
    const misroute = misrouteGuard(root, `thinking "${t.question.slice(0, 60)}"`, guardEvidence(root, t.files ?? []));
    if (misroute) return misroute;
    if (t.settled_by && !store.allRecs("decisions").some((d) => d.id === t.settled_by)) {
      return invalid(`no decision ${t.settled_by}; nothing was written.`);
    }
    const r = t.settled_by ? settleThought(store, root, t.question, t.settled_by) : recordThought(store, root, t, store.privacy(t.private));
    return ok(`${r.existed ? "Updated" : "Saved"} thinking ${r.thought.id}${r.thought.who ? ` as ${r.thought.who}` : ""}.${keptThinking(r)}\n\n${threadText(r.thread, Date.now())}`);
  };

  // -- hunch_record_finding (write-back: observations, no diff) ---------------
  server.registerTool(
    "hunch_record_finding",
    {
      title: "Record a finding (an observation with no code change)",
      description:
        "Persist an OBSERVATION with no code change — an audit gap, a measured number, a platform fact, an incident — anchored to a date + evidence, not a commit. Advisory: grounds future edits to the affected files (pre-edit hook, hunch_context) and is listed by hunch_findings; never blocks. Re-record the SAME title to update triage (e.g. triage:'resolved' + resolved_commit). If it violates an unrecorded rule, record the rule first (hunch_record_correction) and link it via violates_constraint. Not for a rule to enforce (hunch_record_correction) or a choice between alternatives (hunch_record_decision).",
      inputSchema: {
        finding: z.object({
          title: z.string().describe("stable one-line name — re-recording the same title updates the finding"),
          observation: z.string().describe("what was observed, in plain words"),
          evidence: z.array(z.string()).optional().describe("query/command run + representative output — a finding without evidence is an opinion"),
          method: z.string().optional().describe("rb_* runbook that re-runs the audit (makes it re-verifiable)"),
          severity: z.enum(["low", "medium", "high", "critical"]).optional(),
          triage: z.enum(["open", "accepted-risk", "scheduled", "resolved", "stale"]).optional().describe("default 'open'. 'resolved' should carry resolved_commit."),
          affected_files: z.array(z.string()).optional().describe("paths or globs the observation concerns"),
          affected_symbols: z.array(z.string()).optional().describe("symbols/objects concerned (e.g. dbo.GetOrders)"),
          violates_constraint: z.string().optional().describe("con_* this finding is a known violation of"),
          spawned_decision: z.string().optional().describe("dec_* recorded in response"),
          resolved_commit: z.string().optional().describe("the commit that fixed it (with triage:'resolved')"),
          private: z.boolean().optional().describe("keep it private: in the private overlay, or only on this machine when memory is shared with a team"),
        }).optional(),
        thinking: z.object({
          question: z.string().min(1).describe("what is being worked out, or the tht_* id of thinking to join"),
          considering: z.string().optional().describe("what is being weighed, in a sentence or two"),
          leaning: z.string().optional(),
          ruled_out: z.array(z.object({ option: z.string(), reason: z.string().optional() })).optional().describe("added to what was ruled out before"),
          files: z.array(z.string()).optional().describe("paths or globs it is about"),
          state: z.enum(["open", "dropped"]).optional(),
          settled_by: z.string().optional().describe("dec_* that answered it"),
          private: z.boolean().optional().describe("as for a finding"),
        }).optional().describe("instead of finding: what the user is weighing and has not decided. Teammates see it as being considered, not agreed. A summary, never the chat. Save when a way is ruled out or the talk pauses, not after each message."),
        task_id: saveTaskIdField,
        cwd: cwdHintField,
      },
    },
    async ({ finding, thinking, task_id }): Promise<ToolResult> => {
      try {
        if (thinking && !finding) return saveThinking(thinking);
        if (!finding || thinking) return invalid("pass either finding or thinking.");
        if (!finding.title.trim()) return invalid("title is required.");
        if (!finding.observation.trim()) return invalid("observation is required — state what you saw.");
        // Same misroute guard as hunch_record_decision.
        const findingMisroute = misrouteGuard(root, `finding "${finding.title.slice(0, 60)}"`, guardEvidence(root, finding.affected_files ?? []));
        if (findingMisroute) return findingMisroute;
        const id = findingId(finding.title);
        const privacy = store.privacy(finding.private);
        const home = store.captureHome(privacy, "findings");
        const existing = home === "private" ? store.getPrivateRec("findings", id) : store.json.get("findings", id);
        const now = new Date().toISOString();
        const triage = finding.triage ?? existing?.triage ?? "open";
        if (triage === "resolved" && !(finding.resolved_commit ?? existing?.resolved_commit)) {
          return refused(`refusing to mark ${id} resolved without resolved_commit — a resolution claim needs the fixing commit (or use triage:'stale' if it no longer applies).`);
        }
        const rec: Finding = {
          id,
          title: finding.title,
          observation: finding.observation,
          evidence: finding.evidence ?? existing?.evidence ?? [],
          method: finding.method ?? existing?.method ?? null,
          severity: finding.severity ?? existing?.severity ?? "medium",
          triage,
          affected_files: repoFiles(finding.affected_files ?? existing?.affected_files ?? [], root),
          affected_symbols: finding.affected_symbols ?? existing?.affected_symbols ?? [],
          violates_constraint: finding.violates_constraint ?? existing?.violates_constraint ?? null,
          spawned_decision: finding.spawned_decision ?? existing?.spawned_decision ?? null,
          observed_at: existing?.observed_at ?? now, // first observation wins — updates re-verify, not re-date
          resolved_commit: finding.resolved_commit ?? existing?.resolved_commit ?? null,
          // Teammates are told whose it is; a repository's own public records stay unnamed.
          ...(home === "private" && (existing?.recorded_by || whoami(root)) ? { recorded_by: existing?.recorded_by || whoami(root) } : {}),
          // Findings have no authenticated capture front door. Calling this MCP tool is
          // agent testimony, even when the observation is updating a record that a human
          // confirmed previously; only an explicit human-authored path may mint the
          // human_confirmed tier.
          provenance: { source: "agent_recorded", confidence: 0.75, evidence: finding.evidence ?? existing?.provenance.evidence ?? [], last_verified: now },
        };
        const stored = store.putCapture("findings", rec, privacy);
        const kept = store.isPersonal("findings", id);
        const observed = observeReportCapture(root, task_id, "findings", stored, home, !!existing, kept ? undefined : home === "private" ? store.privateDir ?? undefined : hunchPaths(root).hunch);
        store.reindexIfMoved();
        const flush = flushCapture(store, hunchPaths(root).hunch, privacy, `hunch: capture ${id}`, startupTeamRoute ?? undefined, observed.observe, "findings");
        const flushed = flushNote(flush, home, store.mode, hunchPaths(root).hunch, store.privateDir) + publicHomeNote(home, store.hasPrivate, rec, hunchPaths(root).hunch) + observed.note;
        const where = kept ? KEPT_NOTE + observed.note : finding.private
          ? ` [PRIVATE overlay — not committed to this repo]${flushed}`
          : home === "private" ? ` [${overlayLabel(store)}]${flushed}` : flushed;
        // Advisory nudges, never gates: an unresolvable constraint link and missing
        // evidence both record fine, but say so.
        const danglingCon = rec.violates_constraint && !store.getRec("constraints", rec.violates_constraint)
          ? `\n\n△ violates_constraint ${rec.violates_constraint} resolves to no known constraint — if the rule isn't recorded yet, hunch_record_correction it and re-record this finding with the real id.`
          : "";
        const noEvidence = rec.evidence.length ? "" : "\n\n△ No evidence attached — a finding without the query/output that produced it is an opinion. Re-record with evidence when you have it.";
        const dest = kept ? "" : destinationNote(destinationRoot(home, store, root), home, root);
        const grounds = [...rec.affected_files, ...rec.affected_symbols].join(", ") || "(nothing — add affected_files/symbols so it surfaces at edit time)";
        return ok(`${existing ? "Updated" : "Recorded"} finding ${id}: "${rec.title}" (${rec.triage}/${rec.severity}, observed ${rec.observed_at.slice(0, 10)}).${leftOut(finding.affected_files, root)}${where}${dest} It now grounds edits to: ${grounds}.${danglingCon}${noEvidence}${groundingSkipNote(root)}`);
      } catch (e) {
        return err(`Failed to record finding: ${(e as Error).message}`);
      }
    },
  );

  // -- nuryel.state/1 — the ONE contract, bound over MCP -------------------------
  // These four tools are a BINDING of src/store/stateBinding.ts, never a second
  // implementation: every rule (grants first, provenance + idempotency, one live
  // decision per topic, derived state carries dependencies, partition homing) lives
  // there and is shared with every other transport. Client-agnostic (con_e04226bd05).
  const stateRefusal = (e: unknown): ToolResult => {
    if (e instanceof StateRefusal) {
      const conflict = e.conflict ? ` incumbent=${e.conflict.incumbent_id} (${e.conflict.reason})` : "";
      return err(`nuryel.state/1 refused [${e.code}]: ${e.message}.${conflict}`);
    }
    if (e instanceof z.ZodError) return err(`nuryel.state/1 malformed request: ${e.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`).join("; ")}`);
    return err(`nuryel.state/1 failed: ${(e as Error).message}`);
  };
  const stateResult = (text: string, structured: Record<string, unknown>): ToolResult => ({ content: [{ type: "text", text }], structuredContent: structured });

  if (toolset.enabled("nuryel")) {
  server.registerTool(
    "nuryel_capabilities",
    {
      title: "nuryel.state/1 — what this state layer supports",
      description:
        "Negotiate before depending on anything: returns the contract version, the capability list (verbs + record schemas), the repository partition this store serves, and which partition kinds it can hold. A capability you need that is missing here is a typed refusal on use, never a degraded answer.",
      inputSchema: {},
    },
    async (): Promise<ToolResult> => {
      const caps = capabilities(store);
      return stateResult(`${caps.protocol} · repository ${caps.repository.id} · partitions ${caps.partitions.join(", ")} · ${caps.capabilities.length} capabilities`, caps);
    },
  );

  server.registerTool(
    "nuryel_read",
    {
      title: "nuryel.state/1 read — the system-of-record answer for a subject",
      description:
        "Read organizational state under a delivery receipt. Pass the principal (id, kind, grants) and the scope; optionally a subject (an entity id, a decision topic, an external `object_type:object_key`) to get state_of_record — what is current, in force, done, what it depends on and what invalidates it — plus a task phrase for the ranked delivery envelope. Scopes the principal is not granted are named in denied_scopes, never silently dropped. To read observations beyond the default 64, use observed_page:{} with one scope and a subject, then pass state_of_record.observed_page.next_cursor as observed_page.cursor until null. A conflict means the observations changed: restart from the first page. Never claim complete coverage while a next cursor remains. facets filters state_of_record and conventions only; the delivery envelope is ranked independently and keeps the constraints in force.",
      inputSchema: ReadRequestSchema.omit({ schema: true }).shape,
      outputSchema: ReadResponseSchema.shape,
    },
    async (input): Promise<ToolResult> => {
      try {
        const { response, envelope } = readState(store, { schema: STATE_READ_VERSION, ...input });
        const sor = response.state_of_record;
        const summary = sor
          ? `subject ${sor.subject}: current ${sor.current.length} · in force ${sor.in_force.length} · done ${sor.done.length} · observed ${sor.observed?.length ?? 0} · depends on ${sor.depends_on.length} · invalidated by ${sor.invalidated_by.length}`
          : "no subject — delivery envelope only";
        const deniedNote = response.denied_scopes.length ? `\ndenied scopes: ${response.denied_scopes.map((s) => `${s.kind}/${s.id}`).join(", ")}` : "";
        // Render the state of record itself, not only its refs: a consumer answers from this text.
        const line = (label: string, ref: { facet: string; id: string }): string => {
          const r = (response.records ?? {})[ref.id] ?? {};
          const g = (k: string): string => { const v = r[k]; return typeof v === "string" ? v : v == null ? "" : JSON.stringify(v); };
          if (ref.facet === "derived") return `- ${label} derived ${ref.id} · computed ${g("computed_at")} · ${(r.dependencies as unknown[] | undefined)?.length ?? 0} dependencies\n    ${g("content").slice(0, 1200)}${fieldCitationText(r as DerivedState)}`;
          if (ref.facet === "commitments") return `- ${label} commitment ${ref.id} · ${g("status")} · due ${g("due")} · owner ${g("owner")}: ${g("title")}${r.closed_by ? ` · closed by ${g("closed_by")}` : ""}`;
          if (ref.facet === "receipts") {
            const t = (r.target ?? {}) as Record<string, unknown>;
            // The chain: what the action rested on, one pointer per line, so a reader follows
            // incident → decision → change proof → closure without a second call.
            const rests = (Array.isArray(r.rests_on) ? r.rests_on : []) as Array<Record<string, unknown>>;
            const restLines = rests.map((d) => {
              if (d.kind === "record") { const sc = d.scope as { kind?: string; id?: string } | undefined; return `\n    rests on record ${String(d.id)}${sc ? ` in ${String(sc.kind)}/${String(sc.id)}` : ""}`; }
              if (d.kind === "external") { const x = (d.ref ?? {}) as Record<string, unknown>; return `\n    rests on ${String(x.system ?? "")} ${String(x.object_type ?? "")}:${String(x.object_key ?? "")}`; }
              return `\n    rests on ${String(d.kind)} ${String((d as { name?: unknown }).name ?? "")}`;
            }).join("");
            return `- ${label} receipt ${ref.id} · ${g("action_kind")} on ${String(t.system ?? "")} ${String(t.object_type ?? "")}:${String(t.object_key ?? "")} · ${g("state")} at ${g("occurred_at")} by ${g("actor")}${restLines}`;
          }
          if (ref.facet === "decisions") return `- ${label} decision ${ref.id} · ${g("status")}: ${g("title")}`;
          if (ref.facet === "constraints") return `- ${label} constraint ${ref.id} · ${g("severity")}: ${g("statement")}`;
          if (ref.facet === "entities") return `- ${label} entity ${ref.id} · ${g("kind")} ${g("name")} · ${g("lifecycle")}`;
          return `- ${label} ${ref.facet} ${ref.id}`;
        };
        const stateText = sor
          ? [...sor.current.map((r) => line("current", r)), ...sor.in_force.map((r) => line("in force", r)), ...sor.done.map((r) => line("done", r)),
             ...(sor.observed ?? []).map(r => line("observed; verify currentness before relying on it", r)),
             ...(sor.observed_page ? [`- Observation page: ${sor.observed_page.total} total; next_cursor: ${JSON.stringify(sor.observed_page.next_cursor)}`]
               : sor.observed_truncated ? ['- More observations exist; read this subject with observed_page:{} in one partition, then follow next_cursor.'] : []),
             ...(sor.invalidated_by.length ? [`- invalidated by: ${sor.invalidated_by.join(", ")}`] : [])].join("\n") || "(nothing on record for this subject)"
          : "";
        const conventionText = response.conventions ? '\n\nExplicit conventions (advisory; no scope takes precedence):\n' + response.conventions.items.map(item => {
          const record = response.records?.[item.ref.id];
          return `- ${item.ref.scope.kind}/${item.ref.scope.id} · ${item.key} · ${record?.status}/${item.currentness}${item.conflict ? ' · CONFLICT' : ''}: ${String(record?.value ?? '').slice(0, 300)} (${item.ref.id})`;
        }).join('\n') + (response.conventions.truncated ? '\nMore conventions exist; this view is incomplete.' : '') : '';
        return stateResult(`${response.receipt_id} · ${summary}${deniedNote}${stateText ? `\n\nState of record:\n${stateText}` : ""}\n\n${envelope.text}${conventionText}`, response);
      } catch (e) {
        return stateRefusal(e);
      }
    },
  );

  server.registerTool(
    "nuryel_write",
    {
      title: "nuryel.state/1 write — provenance + idempotency in, durability out",
      description:
        "Write one record into a facet (receipts, commitments, derived, entities, relationships, or the legacy decisions/constraints/bugs/findings). The record must carry provenance; the request must carry an idempotency_key — a replay returns the original, a reused key with a different payload is refused. Ids are derived from the record's facts, never chosen. A second live decision on a topic is refused with the incumbent named; pass supersedes to replace it explicitly. organization/team/user partitions never ride a repository: they require an overlay. To show an existing captured observation under another subject without copying it, write a relationship type observation_about with from=observation id, to=subject, observation_hash, lifecycle=active, reason and hashed external evidence of the explicit association. Retire the relationship to unlink; reactivation requires expected_version. With capability nuryel.field-provenance/1, a derived record may carry field_provenance: [{selector:{kind:json_pointer,path:/field} or {kind:text,start:0,end:10}, value_hash:stateHash(selected scalar or text), dependency_hashes:[stateHash(existing dependency)]}]. Text offsets count Unicode code points, end exclusive. Citations are writer-supplied traceability, not verified support; negotiate support in every shared reader before writing them. With nuryel.record-visibility/1, records may carry visibility:{owner:principal-id,readers:[ids],writers:[ids]}; the owner is implicit in both lists, and writers must be readers. Owner-only audience changes require expected_version, including supersession. Restricted records require a dedicated partition; local stdio principal assertions assume trusted callers. expected_version is compare-and-swap against the incumbent, or with supersedes against the predecessor (its record hash or ledger seq); for a record not on file pass null, or 0 to assert the id was never written — any other value is refused as a conflict.",
      inputSchema: { ...WriteRequestSchema.omit({ schema: true }).shape, cwd: cwdHintField },
      outputSchema: WriteResultSchema.shape,
    },
    async ({ cwd: _cwd, ...input }): Promise<ToolResult> => {
      try {
        // Same misroute guard as hunch_record_decision/_correction/_finding. Unlike those
        // three, nuryel_write's `scope`/`principal.grants` are a repository partition tied
        // to the CURRENT root: retrying with only `cwd` moved re-homes the store but leaves
        // the request scoped to the old root's partition, which fails loudly (not silently)
        // on the retry — misrouteGuard's `extra` spells out the additional step.
        const misroute = misrouteGuard(
          root,
          nuryelWriteSubject(input.facet, input.record),
          guardEvidence(root, fileEvidenceFor(input.facet, input.record)),
          "Also move `scope` (and `principal.grants`) to the repository partition for that worktree — nuryel_write's scope does not follow `cwd` automatically.",
        );
        if (misroute) return misroute;
        // Same cross-process lock `hunch serve` takes: a second agent writing over stdio must
        // not race the HTTP server between the ledger read and the record write.
        const { hunchDir } = stateHomeFor(store, input.scope);
        const result = await withWriteLock(hunchDir, () => writeState(store, { schema: STATE_WRITE_VERSION, ...input }, {
          flush: (isPrivate, message) => flushStateWrite(store, hunchPaths(root).hunch, isPrivate, message, startupTeamRoute ?? undefined),
        }));
        return stateResult(`${result.outcome} ${result.record_id} (${result.durability}) ${result.record_hash}`, result);
      } catch (e) {
        return stateRefusal(e);
      }
    },
  );

  server.registerTool(
    "nuryel_capture",
    {
      title: "nuryel.state/1 capture — one relevant assertion with exact source excerpts",
      description: "Save ONE relevant atomic assertion learned during the task. First split mixed source material into independent assertions; check each one, retaining new relevant details inside otherwise known passages. Exclude chatter, speculation, unsupported conclusions and transient tool output. Supply a concrete future-use reason and exact excerpts from the source text. Whole source text is transient and is never stored. Deduplication is per assertion + subject + source excerpt, independent of agent and read time; never skip a whole document because some of it is known. Records are observations, not verified current summaries or execution receipts. Call after substantive learning without waiting for the user to say remember. Read back the returned record before claiming it was saved.",
      inputSchema: { ...CaptureRequestSchema.omit({ schema: true }).shape, cwd: cwdHintField },
      outputSchema: WriteResultSchema.shape,
    },
    async ({ cwd: _cwd, ...input }): Promise<ToolResult> => {
      try {
        const { hunchDir } = stateHomeFor(store, input.scope);
        const result = await withWriteLock(hunchDir, () => captureState(store, { schema: STATE_CAPTURE_VERSION, ...input }, {
          flush: (isPrivate, message) => flushStateWrite(store, hunchPaths(root).hunch, isPrivate, message, startupTeamRoute ?? undefined),
        }));
        return stateResult(`${result.outcome} observation ${result.record_id} (${result.durability}); this does not assert currentness. ${result.record_hash}`, result);
      } catch (e) { return stateRefusal(e); }
    },
  );

  server.registerTool(
    "nuryel_capture_batch",
    {
      title: "nuryel.state/1 capture batch — save relevant atomic observations",
      description: "Preferred capture for multiple facts learned during the task. Split source material into independent relevant assertions, select exact supporting excerpts and give each a concrete future-use reason. Exclude chatter, unsupported inference and transient output. Check every assertion even in a known paragraph: deduplication never discards a whole passage. Send each source once and reference its zero-based index. At most 32 observations and 8 sources; split larger work into batches. One partition lock and index update, no extra model call. Results preserve input indexes; inspect every refusal and stored record. Saved observations have unknown currentness, not verified receipts or current summaries. Use your own initiating agent identity automatically after substantive learning. Optional reviews withdraw specific prior observations: supply record_id, expected_hash, a reason, and exact excerpts from a changed source that observation depends on. Mere hash changes, missing text or uncertain interpretation never suffice; the initiating agent must identify explicit contradiction or withdrawal. Original facts remain in history with the review author and evidence. Review results are separately indexed; inspect every refusal.",
      inputSchema: { ...CaptureBatchRequestSchema.omit({ schema: true }).shape, cwd: cwdHintField },
      outputSchema: CaptureBatchResultSchema.shape,
    },
    async ({ cwd: _cwd, ...input }): Promise<ToolResult> => {
      try {
        const { hunchDir } = stateHomeFor(store, input.scope);
        const result = await withWriteLock(hunchDir, () => captureBatchState(store, { schema: STATE_CAPTURE_BATCH_VERSION, ...input }, {
          flush: (isPrivate, message) => flushStateWrite(store, hunchPaths(root).hunch, isPrivate, message, startupTeamRoute ?? undefined),
        }));
        return stateResult(`Capture batch: ${result.results.filter(r => r.status === "saved").length} saved/replayed, ${result.results.filter(r => r.status === "refused").length} refused.${result.reviews ? ` Reviews: ${result.reviews.filter(r => r.status === "saved").length} withdrawn/replayed, ${result.reviews.filter(r => r.status === "refused").length} refused.` : ''} Inspect each indexed result.`, result);
      } catch (e) { return stateRefusal(e); }
    },
  );

  server.registerTool(
    "nuryel_subscribe",
    {
      title: "nuryel.state/1 subscribe — the scope's ordered change stream after a cursor",
      description:
        "Return the change events for a scope with seq > after_seq, strictly ordered. Unfiltered, the events are contiguous (a gap means resynchronize); with facets/subjects filters the response is a subsequence and head_seq is still your next cursor. Each event names the record, its hash, what changed, what it invalidates, and the cause.",
      inputSchema: SubscribeRequestSchema.omit({ schema: true }).shape,
      outputSchema: SubscribeResponseSchema.shape,
    },
    async (input): Promise<ToolResult> => {
      try {
        const response = subscribeState(store, { schema: STATE_SUBSCRIBE_VERSION, ...input });
        const lines = response.events.map((e) => `${e.seq} ${e.at} ${e.change} ${e.facet}/${e.record_id}${e.invalidates.length ? ` invalidates ${e.invalidates.join(", ")}` : ""}`);
        return stateResult(`${response.scope.kind}/${response.scope.id} head_seq ${response.head_seq} · ${response.events.length} event(s)${response.filtered ? " (filtered)" : ""}\n${lines.join("\n")}`, response);
      } catch (e) {
        return stateRefusal(e);
      }
    },
  );

  server.registerTool(
    "nuryel_records",
    {
      title: "nuryel.state/1 records — fetch records by id, grants first",
      description:
        "Fetch state records by id (from a subscribe event, a read ref, or a write result). Every id is accounted for: found (with its facet), denied (its scope is outside your grants — named, never described) or missing.",
      inputSchema: RecordsRequestSchema.omit({ schema: true }).shape,
      outputSchema: RecordsResponseSchema.shape,
    },
    async (input): Promise<ToolResult> => {
      try {
        const response = recordsState(store, { schema: STATE_RECORDS_VERSION, ...input });
        const lines = Object.entries(response.records).map(([id, r]) => `- ${response.facets[id]} ${id}: ${JSON.stringify(r).slice(0, 600)}`);
        const tail = [...(response.missing.length ? [`missing: ${response.missing.join(", ")}`] : []), ...(response.denied.length ? [`denied: ${response.denied.join(", ")}`] : [])];
        return stateResult(`${Object.keys(response.records).length} record(s)\n${lines.join("\n")}${tail.length ? `\n${tail.join("\n")}` : ""}`, response);
      } catch (e) {
        return stateRefusal(e);
      }
    },
  );
  } // toolset: nuryel

  // -- hunch_findings (read: the open-observations ledger) --------------------
  server.registerTool(
    "hunch_findings",
    {
      title: "Open findings for a scope",
      description:
        "List LIVE findings (observed gaps/debt with no fix yet — triage open/accepted-risk/scheduled) for a file, glob, or symbol; omit scope for the whole ledger. Call before planning work in an area to inherit past audits instead of re-discovering them. Lists each finding's first sentence; pass id for one finding's full observation. Advisory; resolved/stale findings are excluded unless all:true. Not for invariants (hunch_check_constraints) or bug history (hunch_why view `bugs`): findings are observations, never rules.",
      inputSchema: {
        scope: z.string().optional().describe("a path, glob, or symbol (e.g. src/procs/** or dbo.GetOrders); omit for all"),
        all: z.boolean().optional().describe("include resolved/stale findings (the full history)"),
        id: z.string().optional().describe("one finding id (fnd_*) — returns its full observation, whatever its triage; scope/all/limit are ignored"),
        limit: z.number().int().min(1).max(FINDINGS_MAX).optional().describe(`how many to list (default ${FINDINGS_CAP}, max ${FINDINGS_MAX})`),
      },
    },
    async ({ scope, all, id, limit }): Promise<ToolResult> => {
      const concerns = (f: Finding): string => [...f.affected_files, ...f.affected_symbols].join(", ") || "(unscoped)";
      const links = (f: Finding): string => [f.violates_constraint ? `violates ${f.violates_constraint}` : "", f.method ? `re-verify via ${f.method}` : "", f.resolved_commit ? `fixed in ${f.resolved_commit.slice(0, 9)}` : ""].filter(Boolean).join("; ");
      if (id) {
        const find = (): Finding | undefined => store.allRecs("findings").find((r) => r.id === id);
        let f = find();
        if (!f) {
          const abstention = confirmSharedRecord(`finding ${id}`);
          if (abstention) return err(abstention);
          f = find();
        }
        if (!f) return ok(`No finding "${id}".`);
        return ok(`[${f.triage}/${f.severity}] ${f.title} (${f.id}, observed ${f.observed_at.slice(0, 10)})\n${f.observation}\nconcerns: ${concerns(f)}${links(f) ? `\n${links(f)}` : ""}`);
      }
      const live = (f: Finding): boolean => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled";
      const undecided = threadsForScope(store, scope, !!all);
      const thinking = undecided.length
        ? `\n\nThinking on ${scope ? `"${scope}"` : "open questions"}, recorded data and not decisions (hunch_why(tht_*) for all of it):\n${undecided.slice(0, 5).map((t) => `• ${threadLine(t, Date.now(), whoami(root))}`).join("\n")}${more(undecided.length, 5)}`
        : "";
      const list = (scope ? store.liveFindingsFor(scope) : store.allRecs("findings").filter(all ? () => true : live))
        .filter(all ? () => true : live)
        .sort((a, b) => (SEV_BUG[b.severity] ?? 0) - (SEV_BUG[a.severity] ?? 0) || a.id.localeCompare(b.id));
      if (!list.length) return ok(`No ${all ? "" : "live "}findings${scope ? ` for "${scope}"` : ""}. (Record one after an audit with hunch_record_finding.)${thinking}`);
      const cap = limit ?? FINDINGS_CAP;
      const L = list.slice(0, cap).map((f) => {
        const where = [...f.affected_files, ...f.affected_symbols];
        const shown = where.length > 3 ? `${where.slice(0, 3).join(", ")} (+${where.length - 3})` : concerns(f);
        return `• [${f.triage}/${f.severity}] ${f.title} (${f.id}, observed ${f.observed_at.slice(0, 10)})\n    ${firstSentence(f.observation)}\n    concerns: ${shown}`;
      });
      return ok(`${list.length} finding(s)${scope ? ` for "${scope}"` : ""} — hunch_findings(id) for one in full:\n${L.join("\n")}${more(list.length, cap, "raise limit or narrow scope")}${thinking}`);
    },
  );

  server.registerTool(
    "hunch_policy_upgrade_correction",
    {
      title: "Build a proved review proposal from one exact correction",
      description:
        "Upgrade the exact supported static ESM import-declaration package projection of one captured correction into a deterministic review packet, when the baseline is clean. Writes proposal, plan, proof, and evidence artifacts only; never activates, warns, blocks, or grants authority. Unsupported corrections keep their immediate legacy guard and create no policy.",
      inputSchema: {
        constraint_id: z.string().describe("Captured correction constraint id (con_*)."),
        public_only: z.boolean().optional().describe("Read and write only the public correction home."),
        private_only: z.boolean().optional().describe("Keep correction-derived artifacts in the private overlay; the public source-code graph is refreshed before proof."),
        include_artifacts: z.boolean().optional().describe("Include the full Policy IR, proof plan, receipts, and evidence. Default is a concise review envelope."),
        cwd: cwdHintField,
      },
    },
    async ({ constraint_id, public_only, private_only, include_artifacts }): Promise<ToolResult> => {
      try {
        if (public_only && private_only) return invalid("Choose only one of public_only or private_only.");
        // A correction missing from every home this call may read is confirmed against
        // fresh shared memory before the upgrade reports it "not found". Public-only
        // reads never consult the team remote.
        const heldCorrection = (): boolean => !!(store.getPrivateRec("constraints", constraint_id)
          || (!private_only && store.json.get("constraints", constraint_id)));
        if (!public_only && !heldCorrection()) {
          const abstention = confirmSharedRecord(`correction ${constraint_id}`);
          if (abstention) return err(abstention);
        }
        // Resolve the correction's exact home before any writes. Overlay-first is
        // the same selection contract as ConstitutionService.upgradeCorrection;
        // deriving this later from a policy id is unsafe when legacy public and
        // private homes contain the same id, and `store.unified` routes captures,
        // not pre-existing public records.
        if (store.isPersonal("constraints", constraint_id)) return refused(`${constraint_id} is kept on this machine only (working privately); its rule already applies here and is not compiled into shared policy.`);
        const artifactHome = public_only ? "public"
          : private_only ? "private"
            : store.getPrivateRec("constraints", constraint_id) ? "private" : "public";
        // Asking to upgrade a record that can never be upgraded is a caller error,
        // not a classification (#493): refuse it before any index or evidence write.
        const held = artifactHome === "private" ? store.getPrivateRec("constraints", constraint_id) : store.json.get("constraints", constraint_id);
        if (held && !isUpgradableCorrection(held)) {
          return err(`${NOT_UPGRADABLE_REASON} ${constraint_id} is ${held.status}${held.valid_to ? ", retired" : ""}, from ${held.provenance.source}; its legacy guard is unchanged.`);
        }
        // Keep parity with the CLI: publish only immutable HEAD-derived graph
        // data, while allowing upgradeCorrection to classify its exact dirty
        // correction scope as pending evidence.
        indexRepo(store, root, { churn: false, source: { kind: "commit", ref: "HEAD" } });
        store.reindexIfMoved();
        const service = new ConstitutionService(store, root);
        const upgrade = service.upgradeCorrection(constraint_id, {
          publicOnly: public_only,
          privateOnly: private_only,
        });
        // Build commit-bound artifacts against the common source HEAD, then pump
        // both actual homes before replying. Publishing the public index first
        // would make a shared plan reference an architect-only memory commit that
        // teammates cannot resolve. A public artifact naturally deduplicates to
        // one completion commit containing both index and policy JSON.
        // Public Git history is itself a public output surface. A private/team
        // correction id must not leak through the message of the public derived-
        // graph commit, even though its policy packet is correctly stored only in
        // the overlay. Pump public first with a content-neutral message, then pump
        // the exact private artifact home with its internal identifier.
        flushMemoryHome(
          store,
          hunchPaths(root).hunch,
          "public",
          "hunch: refresh derived graph and correction reviews",
          startupTeamRoute ?? undefined,
        );
        if (artifactHome === "private") {
          flushMemoryHome(
            store,
            hunchPaths(root).hunch,
            "private",
            `hunch: prove correction ${constraint_id}`,
            startupTeamRoute ?? undefined,
          );
        }
        const destRoot = destinationRoot(artifactHome, store, root);
        const destination = { root: destRoot, branch: currentBranch(destRoot) };
        if (include_artifacts) return ok(JSON.stringify({ ...upgrade, destination }, null, 2));
        return ok(JSON.stringify({
          status: upgrade.status,
          correction_id: upgrade.correction_id,
          reason: upgrade.reason,
          evidence_id: upgrade.evidence.id,
          policy_id: upgrade.policy?.id ?? null,
          plan_id: upgrade.plan?.id ?? null,
          proof_id: upgrade.proof?.id ?? null,
          review: upgrade.review,
          authority: upgrade.authority,
          effects: upgrade.effects,
          activation: upgrade.activation,
          destination,
        }, null, 2));
      } catch (e) {
        return err(`Failed to upgrade correction: ${(e as Error).message}`);
      }
    },
  );

  // -- hunch_merge_verdict (Causal Merge Verdict — read-only, client-agnostic) --
  server.registerTool(
    "hunch_merge_verdict",
    {
      title: "Causal merge verdict: is this change safe against the recorded WHY?",
      description:
        "Before opening or merging a PR, replay a diff against memory and return ONE verdict — BLOCK / WARN / PASS — citing the decision and bug behind each invariant in scope, plus advisory blast-radius invariants, re-introduced retired code, and symbols already defined elsewhere. Deterministic, no LLM. Default: staged changes; working:true for all local changes, base (e.g. origin/main) for a PR range, commit for one commit. view `impact` = the same diff's advisory surface (dependents, invariants, decisions on touched files), no verdict; `conformance` = needs no diff: which recorded intent the code no longer satisfies. Not for a file you have not changed yet (hunch_blast_radius).",
      inputSchema: {
        view: z.enum(["verdict", "impact", "conformance"]).optional().describe("Default verdict."),
        base: z.string().optional().describe("Diff against this base ref (e.g. origin/main) — for a PR/branch."),
        commit: z.string().optional().describe("Diff a single commit (sha/ref). Omit base AND commit to check staged changes."),
        working: z.boolean().optional().describe("Include all working-tree changes vs HEAD (staged, unstaged, and untracked files)."),
      },
    },
    async ({ view, base, commit, working }, extra): Promise<ToolResult> => {
      if (view === "impact") return answerAs("hunch_pr_impact", { base, commit, working }, extra);
      if (view === "conformance") {
        return base || commit || working ? invalid("conformance checks the code as it is; it takes no base, commit or working.") : answerAs("hunch_conformance", {}, extra);
      }
      try {
        if ([base, commit, working].filter(Boolean).length > 1) return invalid("Pass at most one of base/commit/working (omit all to check staged changes).");
        if (base && !revExists(base, root)) return invalid(`base ref "${base}" does not resolve (in CI, fetch the base branch first).`);
        if (commit && !revExists(commit, root)) return invalid(`commit "${commit}" does not resolve.`);
        const { files, gate } = readGate({ commit, base, working }, root);
        const scope = commit ? `commit ${commit}` : base ? `${base}..HEAD` : working ? "working changes" : "staged changes";
        const freshAt = checkFreshnessRevision({ base, commit }, root);
        const report = store.buildCheckReport(files, gate.diff, { strict: true, lastChange: (f) => lastChangeDate(f, root, freshAt), diffStatus: gate });
        if (!files.length && reportIsClean(report)) return ok(`VERDICT: ✅ PASS — no changed files in ${scope}.`);
        const v = verdict(report);
        const head = v === "block"
          ? "VERDICT: ⛔ BLOCK — a recorded guard requires review; inspect the cited scope and evidence below before merge."
          : v === "warn"
            ? "VERDICT: ⚠ WARN — this change touches engineering memory; review the cited why below before merge."
            : "VERDICT: ✅ PASS — touches no recorded invariants and re-introduces nothing deliberately retired.";
        return ok(`${head}\n(scope: ${scope}, ${files.length} file(s))\n\n${renderMarkdown(report)}`);
      } catch (e) {
        return err(`Failed to compute merge verdict: ${(e as Error).message}`);
      }
    },
  );

  // -- hunch_structure (graph-served orientation — the anti-grep) ------------
  server.registerTool(
    "hunch_structure",
    {
      title: "The indexed shape of the repo / a dir / a file / a symbol",
      description:
        "Orient WITHOUT grep/glob rounds: the graph already holds the repo's structure. No target → repo map (components + directories by symbol weight). A directory → its files with their symbols. A file → its outline (symbols, fan-in/out, callers). An exact symbol name → its definition site(s) with one-hop neighbors. Call this FIRST when exploring unfamiliar code — it tells you exactly which file to read, instead of searching for it. Returns shape only (files, symbols, one-hop neighbors), never why. Not for rationale (hunch_why) or memory search (hunch_query).",
      inputSchema: {
        target: z.string().optional().describe("A directory, file path, or exact symbol name. Omit for the repo map."),
      },
    },
    async ({ target }): Promise<ToolResult> => ok(formatStructure(store.structure(target), store.graphMissing())),
  );

  // -- hunch_pr_impact (read-only impact surface — advisory, never gates) ----
  server.registerTool(
    "hunch_pr_impact",
    {
      title: "PR impact: the dependency + memory surface of a change",
      description:
        "IMPACT SURFACE of a change (default staged; or working:true, base, or commit): files that transitively depend on it, invariants in scope and via blast radius, and decisions on the touched files. Read-only, advisory. Not for a verdict (hunch_merge_verdict).",
      inputSchema: {
        base: z.string().optional().describe("Diff against this base ref (e.g. origin/main) — for a PR/branch."),
        commit: z.string().optional().describe("Impact of a single commit (sha/ref). Omit base AND commit for staged changes."),
        working: z.boolean().optional().describe("Include all working-tree changes vs HEAD (staged, unstaged, and untracked files)."),
      },
    },
    async ({ base, commit, working }): Promise<ToolResult> => {
      try {
        if ([base, commit, working].filter(Boolean).length > 1) return invalid("Pass at most one of base/commit/working (omit all for staged changes).");
        if (base && !revExists(base, root)) return invalid(`base ref "${base}" does not resolve (in CI, fetch the base branch first).`);
        if (commit && !revExists(commit, root)) return invalid(`commit "${commit}" does not resolve.`);
        const { files, gate } = readGate({ commit, base, working }, root);
        const scope = commit ? `commit ${commit}` : base ? `${base}..HEAD` : working ? "working changes" : "staged changes";
        if (!files.length) return ok(`No changed files in ${scope}.`);
        return ok(renderImpact(store.prImpact(files, gate.diff, gate), scope));
      } catch (e) {
        return err(`Failed to compute impact: ${(e as Error).message}`);
      }
    },
  );

  // -- hunch_path (shortest dependency chain) --------------------------------
  server.registerTool(
    "hunch_path",
    {
      title: "Shortest dependency path between two nodes",
      description:
        "How does A reach B? Returns the shortest chain of call/import/dependency/contains edges connecting two symbols, files, or components — walked in either direction. Use to understand coupling before a refactor, to verify the actual route behind a must-reach invariant, or to explain why editing A shows up in B's blast radius. Deterministic, read-only.",
      inputSchema: {
        from: z.string().describe("Start: a symbol id/name or file path."),
        to: z.string().describe("End: a symbol id/name or file path."),
        max_depth: z.number().optional().describe("Maximum hops to search (default 8)."),
      },
    },
    async ({ from, to, max_depth }): Promise<ToolResult> => {
      const A = store.resolveNodeIds(from);
      const B = store.resolveNodeIds(to);
      if (!A.length) return invalid(`"${from}" resolves to no indexed symbol/component (is the repo indexed?).`);
      if (!B.length) return invalid(`"${to}" resolves to no indexed symbol/component.`);
      let best: Array<{ id: string; via: string }> | null = null;
      for (const a of A.slice(0, 4)) {
        for (const b of B.slice(0, 4)) {
          const p = store.shortestPath(a, b, max_depth ?? 8);
          if (p && (!best || p.length < best.length)) best = p;
        }
      }
      if (!best) return ok(`No path between "${from}" and "${to}" within ${max_depth ?? 8} hop(s) — they are not connected in the indexed graph.`);
      const chain = best.map((n, i) => `  ${i === 0 ? "┌" : i === best!.length - 1 ? "└" : "├"} ${n.via}`).join("\n");
      return ok(`${best.length - 1} hop(s) from "${from}" to "${to}":\n${chain}`);
    },
  );

  // -- hunch_compare --------------------------------------------------------
  server.registerTool(
    "hunch_compare",
    {
      title: "Rank candidate solutions by architectural fit",
      description:
        "Given several candidate branches/commits (e.g. N solutions to one task), replay each against engineering memory and RANK them best-fit first — the candidate that trips the fewest in-force invariants, reverses no decisions, and adds the least sprawl wins. Deterministic (the same merge-verdict per candidate, no LLM). Use to choose among multiple solutions before committing to one.",
      inputSchema: {
        candidates: z.array(z.string()).describe("Refs to compare — branches or commits, e.g. ['feat-a','feat-b','feat-c']."),
        base: z.string().optional().describe("Base to diff each candidate against (3-dot; default: main)."),
      },
    },
    async ({ candidates, base }): Promise<ToolResult> => {
      try {
        const b = base ?? "main";
        if (!candidates.length) return invalid("Pass at least one candidate ref.");
        if (!revExists(b, root)) return invalid(`base ref "${b}" does not resolve (in CI, fetch it first).`);
        const ranked = compareCandidates(store, root, b, candidates);
        const icon = (v: string) => (v === "pass" ? "✅" : v === "warn" ? "⚠" : "⛔");
        const lines = ranked.map((c, i) =>
          c.error
            ? `${i + 1}. ${c.ref} — ${c.error}`
            : `${i + 1}. ${icon(c.verdict)} ${c.ref} [${c.verdict}] — ${c.blocking} blocking · ${c.direct} direct · ${c.near} near · ${c.vetoes} veto · ${c.redundant} redundant (${c.files} files)`,
        );
        const best = ranked.find((c) => !c.error);
        return ok(`Candidates vs ${b}, best architectural fit first:\n\n${lines.join("\n")}${best ? `\n\nBest fit: ${best.ref}` : ""}`);
      } catch (e) {
        return err(`Failed to compare candidates: ${(e as Error).message}`);
      }
    },
  );

  // -- Hunch Constitution (read-first, agent-neutral Policy IR) ------------
  server.registerTool(
    "hunch_policy",
    {
      title: "Read Constitution policies",
      description:
        "Read-only views of the deterministic policies. candidates = every compiled/proposed policy. For one policy_id: card = assertion, scope, evidence, readiness and next actions; proof = the full proof artifact; shadow = shadow evaluations and their precision. evaluate = verdicts (satisfied, violated, not_applicable, unknown, error) for one or all policies, from the evaluator strict CI uses. Grants no authority; only a human activates a policy. Not for a proof plan (hunch_policy_plan).",
      inputSchema: {
        view: z.enum(["candidates", "card", "proof", "shadow", "evaluate"]),
        policy_id: z.string().optional().describe("pol_*; required for card, proof and shadow."),
        public_only: z.boolean().optional().describe("Leave out the private overlay."),
        active_only: z.boolean().optional().describe("evaluate: active policies only."),
        workspace: z.enum(["staged", "working"]).optional().describe("evaluate: which source; default working."),
        commit: z.string().optional().describe("evaluate: at this commit instead."),
      },
    },
    async ({ view, policy_id, public_only, active_only, workspace, commit }, extra): Promise<ToolResult> => {
      if (view === "evaluate") return answerAs("hunch_policy_evaluate", { policy_id, active_only, public_only, workspace, commit }, extra);
      if (view === "candidates") return answerAs("hunch_policy_candidates", { public_only }, extra);
      if (!policy_id) return invalid(`view "${view}" needs a policy_id; view "candidates" lists them.`);
      return answerAs(`hunch_policy_${view}`, { policy_id, public_only }, extra);
    },
  );

  server.registerTool(
    "hunch_policy_candidates",
    {
      title: "List Constitution policy candidates",
      description:
        "List compiled/proposed deterministic Policy IR candidates. Read-only; candidates carry no authority and cannot block. Uses the same Git-native policy store for every MCP client.",
      inputSchema: {
        public_only: z.boolean().optional().describe("Exclude the private overlay from this response."),
      },
    },
    async ({ public_only }): Promise<ToolResult> => {
      try {
        const service = new ConstitutionService(store, root);
        const candidates = service.list({ publicOnly: public_only }).filter((p) => p.state === "compiled" || p.state === "validating" || p.state === "proposed");
        if (!candidates.length) return ok("No Constitution policy candidates.");
        return ok(JSON.stringify(candidates.map((p) => ({ id: p.id, state: p.state, statement: p.statement, proof: p.proof, data_class: p.data_class })), null, 2));
      } catch (e) {
        return err(`Failed to list policy candidates: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_policy_plan",
    {
      title: "Generate or inspect a Constitution proof plan",
      description:
        "Return the canonical Git-native ProofPlan for a policy candidate: immutable source/current commits, known-good/bad corpus, mutation operators, expectations, and budgets. Planning executes no replay, model, test, or authority transition.",
      inputSchema: {
        policy_id: z.string().describe("Policy id (pol_*)."),
        public_only: z.boolean().optional().describe("Exclude private-overlay policy and evidence records."),
        cwd: cwdHintField,
      },
    },
    async ({ policy_id, public_only }): Promise<ToolResult> => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        const service = new ConstitutionService(store, root);
        const plan = service.plan(policy_id, { publicOnly: public_only });
        const home = public_only ? "public" : service.repository.homeOfPolicy(policy_id);
        if (!home) throw new Error(`policy ${policy_id} has no exact storage home`);
        flushMemoryHome(store, hunchPaths(root).hunch, home, `hunch: plan policy ${policy_id}`, startupTeamRoute ?? undefined);
        const destRoot = destinationRoot(home, store, root);
        return ok(JSON.stringify({ ...plan, destination: { root: destRoot, branch: currentBranch(destRoot) } }, null, 2));
      } catch (e) {
        return err(`Failed to generate policy proof plan: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_policy_card",
    {
      title: "Inspect a Constitution proof card",
      description:
        "Return the deterministic proof-card view for a policy: exact assertion/scope, raw evidence vector, uncertainty, blocking readiness, authority, limitations, and next actions. Read-only and grants no authority.",
      inputSchema: {
        policy_id: z.string().describe("Policy id (pol_*)."),
        public_only: z.boolean().optional().describe("Exclude private-overlay policy and proof records."),
      },
    },
    async ({ policy_id, public_only }): Promise<ToolResult> => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        return ok(JSON.stringify(new ConstitutionService(store, root).card(policy_id, { publicOnly: public_only }), null, 2));
      } catch (e) {
        return err(`Failed to build policy proof card: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_policy_shadow",
    {
      title: "Inspect Constitution shadow precision",
      description:
        "Return the append-only shadow evaluation ledger, current human dispositions, raw precision counts, unknown/error rate, thresholds, and P4-review recommendation for one policy. Read-only: it never records a sample, changes lifecycle, activates, warns, or blocks.",
      inputSchema: {
        policy_id: z.string().describe("Policy id (pol_*)."),
        public_only: z.boolean().optional().describe("Exclude private-overlay shadow records."),
      },
    },
    async ({ policy_id, public_only }): Promise<ToolResult> => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        return ok(JSON.stringify(new ConstitutionService(store, root).shadowReport(policy_id, {}, { publicOnly: public_only }), null, 2));
      } catch (e) {
        return err(`Failed to inspect policy shadow precision: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_policy_proof",
    {
      title: "Inspect a Constitution policy proof",
      description:
        "Return the full content-addressed proof artifact for a policy. Read-only; exposes baseline, mutations, proof class, artifact hashes, and limitations without changing authority.",
      inputSchema: {
        policy_id: z.string().describe("Policy id (pol_*)."),
        public_only: z.boolean().optional().describe("Exclude the private overlay from this response."),
      },
    },
    async ({ policy_id, public_only }): Promise<ToolResult> => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        const service = new ConstitutionService(store, root);
        const policy = service.get(policy_id, { publicOnly: public_only });
        if (!policy.proof) return ok(`Policy ${policy_id} has no proof yet.`);
        return ok(JSON.stringify(service.proof(policy.proof, { publicOnly: public_only }), null, 2));
      } catch (e) {
        return err(`Failed to read policy proof: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_policy_evaluate",
    {
      title: "Evaluate Constitution policy",
      description:
        "Evaluate one or all deterministic Policy IR records and return canonical neutral receipts (satisfied, violated, not_applicable, unknown, error). This is the same evaluator used by CLI and strict CI; models never decide the verdict.",
      inputSchema: {
        policy_id: z.string().optional().describe("Optional policy id; omit for all policies."),
        active_only: z.boolean().optional().describe("Evaluate only active advisory/blocking policies."),
        public_only: z.boolean().optional().describe("Exclude private-overlay policies and graph records."),
        workspace: z.enum(["staged", "working"]).optional().describe("Evaluate static and executable policies against the staged index or complete working source snapshot; omit for working."),
        commit: z.string().optional().describe("Evaluate static and executable policies at an exact commit ref."),
      },
    },
    async ({ policy_id, active_only, public_only, workspace, commit }): Promise<ToolResult> => {
      try {
        if (workspace && commit) throw new Error("choose either workspace or commit for executable-behavior evaluation");
        if (commit && !revExists(commit, root)) throw new Error(`commit ref ${JSON.stringify(commit)} does not resolve`);
        if (policy_id) {
          const abstention = confirmSharedPolicy(policy_id, public_only);
          if (abstention) return err(abstention);
        }
        // Evaluating every policy claims no absence, but a set silently missing a
        // teammate's just-pushed policy reads as complete (#493): confirm shared
        // memory as for a miss, and disclose it when the refresh could not be.
        const stale = !policy_id && !public_only && store.mode === "shared" && store.privateDir
          ? confirmSharedMiss("this evaluated set includes every policy in shared team memory", "policy set")
          : null;
        const exactCommit = commit ? revParse(`${commit}^{commit}`, root) : undefined;
        const behavior = workspace ? { workspace }
          : exactCommit ? { commit: exactCommit }
            : { workspace: "working" as const };
        // A neutral evaluation is read-only. Static and executable policy legs
        // select the same source surface, and the receipt binds raw bytes as
        // well as topology. Default to the complete working view so a long-lived
        // MCP sees new safe untracked code without persisting derived JSON.
        const semanticSource = exactCommit ? { kind: "commit" as const, ref: exactCommit }
          : workspace === "staged" ? { kind: "staged" as const }
            : { kind: "working" as const };
        const graphScan = scanRepo(store, root, { churn: false, source: semanticSource });
        assertCompleteRepoScan(graphScan);
        const snapshot = sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components);
        const receipts = new ConstitutionService(store, root)
          .evaluate({ id: policy_id, activeOnly: active_only, publicOnly: public_only, behavior, snapshot })
          .map(policyEvaluationEnvelope);
        const result = ok(JSON.stringify(receipts, null, 2));
        if (stale) result.content.push({ type: "text", text: stale });
        return result;
      } catch (e) {
        return err(`Failed to evaluate policy: ${(e as Error).message}`);
      }
    },
  );

  if (toolset.enabled("constitution-experiments")) {
  server.registerTool(
    "hunch_constitution_g2_readiness",
    {
      title: "Inspect Constitution G2 readiness",
      description:
        "Return the exact private G2 dogfood evidence packet: human-selected policies, bound proof/corpus/shadow evidence, operational runbook rehearsals, and blockers. Read-only; it never creates evidence, signs off G2, activates policy, warns, or blocks.",
      inputSchema: {},
    },
    async (): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2Readiness(), null, 2));
      } catch (e) {
        return err(`Failed to inspect G2 readiness: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g3_readiness",
    {
      title: "Inspect Constitution G3 readiness",
      description:
        "Return the exact private G3 advisory packet: human-selected policies and clients, immutable experiment preregistrations, proof-card comprehension/review measurements, executable adapter conformance, scorecard, and blockers. Read-only; it never records evidence, activates policy, or signs off G3.",
      inputSchema: {},
    },
    async (): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g3Readiness(), null, 2));
      } catch (e) {
        return err(`Failed to inspect G3 readiness: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g2_shadow_queue",
    {
      title: "Review unclassified G2 shadow violations",
      description:
        "Return a bounded private queue of exact-current-proof G2 shadow violations that still require human classification. Read-only; it never records an observation or disposition, changes lifecycle, grants authority, warns, or blocks.",
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().describe("Maximum queue items to return (default 20)."),
      },
    },
    async ({ limit }): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2ShadowQueue(limit ?? 20), null, 2));
      } catch (e) {
        return err(`Failed to inspect the G2 shadow queue: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g2_operational_drill",
    {
      title: "Execute one exact G2 operational drill",
      description:
        "Execute the selected private G2 runbook's exact safety regression and return a content-addressed hash-only receipt. Diagnostic only: it writes no rehearsal or shadow evidence, grants no authority, and never signs off G2.",
      inputSchema: {
        category: z.enum(G2_RUNBOOK_CATEGORIES).describe("Exact operational category selected by the current private G2 plan."),
      },
    },
    async ({ category }): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2OperationalDrill(category), null, 2));
      } catch (e) {
        return err(`Failed to execute the G2 operational drill: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g2_candidates",
    {
      title: "Review potential G2 dogfood candidates",
      description:
        "Return a bounded private review packet of exact structural candidates from fix-labeled git history, including the current append-only human selection/rejection when present. Read-only: proposed before/after corpus refs are not replayed evidence, and the tool creates no attestation, policy, proof, corpus, authority, warning, or block.",
      inputSchema: {
        since: z.string().min(1).max(100).optional().describe("Git history window (default 180d)."),
        max_commits: z.number().int().min(1).max(200).optional().describe("Maximum fix-labeled commits to inspect (default 100)."),
        limit: z.number().int().min(1).max(100).optional().describe("Maximum ranked candidates to return (default 30)."),
      },
    },
    async ({ since, max_commits, limit }): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2CandidateReview({
          since: since ?? "180d",
          maxCommits: max_commits ?? 100,
          limit: limit ?? 30,
        }), null, 2));
      } catch (e) {
        return err(`Failed to inspect G2 candidates: ${(e as Error).message}`);
      }
    },
  );
  } // toolset: constitution-experiments

  // -- hunch_conformance ----------------------------------------------------
  server.registerTool(
    "hunch_conformance",
    {
      title: "Does the code still satisfy the recorded intent?",
      description:
        "Intent-conformance (the inversion of a normal guard): for every in-force decision carrying a conformance predicate, deterministically verify the CODE still satisfies its intent over the dependency graph — e.g. 'pay still reaches verifySession'. Returns the violations: intent the code has silently drifted away from, with NO diff required. Run before a refactor or merge to catch intent erosion a diff-only check can't see. Returns the violation list. Not for a diff-scoped verdict (hunch_merge_verdict) or an impact map (hunch_pr_impact).",
      inputSchema: {},
    },
    async (): Promise<ToolResult> => {
      try {
        const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
        assertCompleteRepoScan(scan);
        const results = checkConformance(store, { graph: scan });
        if (!results.length) return ok("No conformance predicates recorded. Add a `conformance` predicate to a decision (e.g. {assert:'calls', subject:'pay', object:'verifySession'}) to prove the code honors its intent.");
        const violations = results.filter((r) => !r.satisfied);
        const lines = results.map((r) => `${r.satisfied ? "✅" : "⛔"} ${r.decision} "${r.title}" — ${r.assert} ${r.subject}${r.object ? ` → ${r.object}` : ""}: ${r.detail}`);
        const head = violations.length ? `⛔ ${violations.length} intent(s) the code no longer satisfies` : "✅ the code satisfies every recorded intent";
        return ok(`Intent-conformance (${results.length - violations.length}/${results.length} satisfied):\n\n${lines.join("\n")}\n\n${head}`);
      } catch (error) {
        return err(`Conformance refused an incomplete working graph: ${(error as Error).message}`);
      }
    },
  );

  if (toolset.enabled("constitution-experiments")) {
  server.registerTool(
    "hunch_constitution_g2_behavior_candidates",
    {
      title: "Review executable G2 behavior candidates",
      description:
        "Derive a bounded private review packet from human-grounded rejected structural proxies and newly added literal node:test cases in their exact fixing commits. Read-only: candidates remain unselected and create no policy, corpus, proof, authority, warning, or block.",
      inputSchema: {
        decision_id: z.string().regex(/^dec_[A-Za-z0-9_-]+$/).optional().describe("Exact current human-confirmed decision to use as the direct behavior grounding batch."),
        since: z.string().min(1).max(100).optional().describe("Git history window (default 180d)."),
        max_commits: z.number().int().min(1).max(200).optional().describe("Maximum fix-labeled commits to inspect (default 100)."),
        limit: z.number().int().min(1).max(100).optional().describe("Maximum behavior candidates to return (default 30)."),
      },
    },
    async ({ decision_id, since, max_commits, limit }): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2BehaviorCandidateReview({
          since: since ?? "180d",
          maxCommits: max_commits ?? 100,
          limit: limit ?? 30,
          decisionId: decision_id,
        }), null, 2));
      } catch (e) {
        return err(`Failed to inspect G2 behavior candidates: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g2_behavior_replay",
    {
      title: "Replay one G2 behavior candidate",
      description:
        "Execute one exact behavior candidate without a shell in disposable known-bad and known-good worktrees, transplanting the hash-bound known-good test file into both. Diagnostic only: writes no Constitution artifact and grants no policy or G2 authority.",
      inputSchema: {
        candidate_id: z.string().regex(/^g2behavior_[a-f0-9]{10}$/),
        review_hash: z.string().regex(/^sha1:[a-f0-9]{40}$/),
        decision_id: z.string().regex(/^dec_[A-Za-z0-9_-]+$/).optional().describe("Exact decision batch used by the reviewed candidate."),
        since: z.string().min(1).max(100).optional().describe("Git history window used by the exact review packet (default 180d)."),
        max_commits: z.number().int().min(1).max(200).optional().describe("Fix-commit bound used by the exact review packet (default 100)."),
        limit: z.number().int().min(1).max(100).optional().describe("Item limit used by the exact review packet (default 30)."),
        timeout_ms: z.number().int().min(1).max(120000).optional().describe("Per-leg execution timeout (default 30000ms)."),
      },
    },
    async ({ candidate_id, review_hash, decision_id, since, max_commits, limit, timeout_ms }): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2BehaviorCandidateReplay(candidate_id, review_hash, {
          since: since ?? "180d",
          maxCommits: max_commits ?? 100,
          limit: limit ?? 30,
          decisionId: decision_id,
          timeoutMs: timeout_ms ?? 30_000,
        }), null, 2));
      } catch (e) {
        return err(`Failed to replay G2 behavior candidate: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g2_behavior_materialization",
    {
      title: "Assess selected G2 behavior materialization",
      description:
        "Bind the complete current private behavior review and exact selected attestations, then report whether their durable meanings are expressible by the supported Policy IR. Read-only and fail-closed: unsupported behavior creates no policy, corpus, plan, proof, authority, warning, or block.",
      inputSchema: {
        decision_id: z.string().regex(/^dec_[A-Za-z0-9_-]+$/).optional().describe("Exact decision batch to assess."),
        since: z.string().min(1).max(100).optional().describe("Git history window used by the exact review packet (default 180d)."),
        max_commits: z.number().int().min(1).max(200).optional().describe("Fix-commit bound used by the exact review packet (default 100)."),
        limit: z.number().int().min(1).max(100).optional().describe("Item limit used by the exact review packet (default 30)."),
      },
    },
    async ({ decision_id, since, max_commits, limit }): Promise<ToolResult> => {
      try {
        return ok(JSON.stringify(new ConstitutionService(store, root).g2BehaviorMaterializationAssessment({
          since: since ?? "180d",
          maxCommits: max_commits ?? 100,
          limit: limit ?? 30,
          decisionId: decision_id,
        }), null, 2));
      } catch (e) {
        return err(`Failed to assess G2 behavior materialization: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "hunch_constitution_g2_behavior_policy_materialize",
    {
      title: "Materialize selected G2 behavior policies",
      description:
        "Materialize every current exact selected behavior attestation into a separate private Policy IR v2 proposal, exact corpus and plan, and P3 executable proof. Writes private non-authoritative artifacts only; activation remains a separate explicit human action.",
      inputSchema: {
        decision_id: z.string().regex(/^dec_[A-Za-z0-9_-]+$/).optional().describe("Exact decision batch to materialize."),
        since: z.string().min(1).max(100).optional().describe("Git history window used by the complete exact review packet (default 180d)."),
        max_commits: z.number().int().min(1).max(200).optional().describe("Fix-commit bound used by the exact review packet (default 100)."),
        limit: z.number().int().min(1).max(100).optional().describe("Item limit used by the exact review packet (default 30)."),
        allow_install_scripts: z.array(z.string().min(1).max(214)).max(20).optional().describe("Exact dependency package names allowed to run lifecycle scripts while provisioning snapshots."),
        dependency_timeout_ms: z.number().int().min(1).max(900000).optional().describe("Timeout for each exact dependency snapshot operation (default 300000ms)."),
        cwd: cwdHintField,
      },
    },
    async ({ decision_id, since, max_commits, limit, allow_install_scripts, dependency_timeout_ms }): Promise<ToolResult> => {
      try {
        const materialized = new ConstitutionService(store, root).g2BehaviorPolicyMaterialize({
          since: since ?? "180d",
          maxCommits: max_commits ?? 100,
          limit: limit ?? 30,
          decisionId: decision_id,
          allowInstallScripts: allow_install_scripts ?? [],
          dependencyTimeoutMs: dependency_timeout_ms ?? 300_000,
        });
        flushMemoryHome(store, hunchPaths(root).hunch, "private", "hunch: materialize G2 behavior policies", startupTeamRoute ?? undefined);
        const destRoot = destinationRoot("private", store, root);
        return ok(JSON.stringify({ ...materialized, destination: { root: destRoot, branch: currentBranch(destRoot) } }, null, 2));
      } catch (e) {
        return err(`Failed to materialize G2 behavior policies: ${(e as Error).message}`);
      }
    },
  );
  } // toolset: constitution-experiments

  return {
    server,
    getRoot: () => homeRoot,
    setRoot: (next: string) => { if (!pinned) setRoot(next); },
    pinned,
    cancelPendingRoot: () => { pendingRoot = null; },
    runStartupSync,
  };
}

/** Back-compatible server construction for tests and callers that do not need
 *  to drive roots directly. The server still owns and closes its active store. */
export function buildServer(root: string): McpServer {
  return buildServerWithRootControl(root).server;
}

function provLine(record: unknown): string {
  const p = (record as { provenance?: { source?: string; confidence?: number; last_verified?: string } } | undefined)?.provenance;
  if (!p) return "";
  const v = p.last_verified ? `, verified ${p.last_verified.slice(0, 10)}` : "";
  return `\n      ⟨${p.source ?? "?"}, confidence ${p.confidence ?? "?"}${v}⟩`;
}

/** Query client roots after initialization and follow later list changes.
 *  Generation ordering prevents a slow stale roots/list response from winning. */
export function wireClientRoots(control: RootControlledServer, fallback: string): void {
  if (control.pinned) return; // `hunch mcp --root`: the client's workspace is not this server's store
  let generation = 0;
  const syncRoots = async (): Promise<void> => {
    const mine = ++generation;
    try {
      if (!control.server.server.getClientCapabilities()?.roots) return;
      const response = await control.server.server.listRoots();
      if (mine !== generation) return;
      const next = resolveActiveRoot((response?.roots ?? []).map((root) => root.uri), fallback);
      if (!next) {
        // Cancel a swap parked by an EARLIER generation. setRoot defers when a tool
        // request is in flight; if the client's advertised set has since become
        // ambiguous, applying that stale swap once the request drains would re-home
        // to a repo the client no longer unambiguously advertises — writing (and
        // auto-committing) a capture into the wrong repository, which is precisely
        // what this refusal exists to prevent. Without this the message below was
        // also a lie: the root did NOT stay put.
        control.cancelPendingRoot();
        console.error("[hunch-mcp] multiple client roots are equally plausible; keeping the current Hunch root");
        return;
      }
      control.setRoot(next);
    } catch (error) {
      // A client without roots support keeps the spawn root. A client-provided
      // root that fails fail-closed validation is also refused without taking
      // down the existing, already-validated graph.
      if (mine === generation) {
        console.error(`[hunch-mcp] could not apply client roots: ${(error as Error).message}`);
      }
    }
  };
  control.server.server.oninitialized = () => { void syncRoots(); };
  control.server.server.setNotificationHandler(
    RootsListChangedNotificationSchema,
    async () => { await syncRoots(); },
  );
}

/** Long enough for the client's initialize and tools/list to be answered before the
 *  synchronous startup sync blocks this process's event loop. */
const STARTUP_SYNC_DELAY_MS = 5_000;

/** Start the stdio server (called by `hunch mcp`). Answers the handshake first: hosts
 *  give a server a fixed connect budget (30s in Claude Code), and pulling and reindexing
 *  a large overlay can take longer than that. */
export async function startServer(cwd: string = process.cwd(), options: RootControlOptions = {}): Promise<void> {
  const fallback = options.pinned ? cwd : findRoot(cwd);
  const control = buildServerWithRootControl(fallback, { ...options, deferStartupSync: true });
  wireClientRoots(control, fallback);
  const onInitialized = control.server.server.oninitialized;
  control.server.server.oninitialized = () => {
    onInitialized?.();
    setTimeout(control.runStartupSync, STARTUP_SYNC_DELAY_MS).unref();
  };
  const transport = new StdioServerTransport();
  await control.server.connect(transport);
  // Exit through process.exit on a termination signal (same conventional codes as
  // a signal death) so NODE_V8_COVERAGE is flushed for `hunch verify --refresh-map`.
  process.once("SIGTERM", () => process.exit(143));
  process.once("SIGINT", () => process.exit(130));
  console.error(control.pinned
    ? `[hunch-mcp] serving Hunch over stdio (pinned root ${control.getRoot()}; client roots ignored)`
    : `[hunch-mcp] serving Hunch over stdio (spawn root ${control.getRoot()}; resolving client roots…)`);
}
