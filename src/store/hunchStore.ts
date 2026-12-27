/**
 * HunchStore — the read/write query layer over the JSON source of truth and the
 * SQLite derived index. Everything the CLI and MCP server need flows through here.
 *
 *   - reindex():        JSON  -> SQLite (rebuild the derived index + FTS)
 *   - search():         FTS5 ranked query (hunch_query)
 *   - why():            decisions/bugs/constraints explaining a path/symbol, or one record by id
 *   - getDependents():  recursive-CTE blast radius over the call/dep graph
 *   - checkConstraints(): constraints whose scope matches a glob/path
 *   - bugLineage():     bugs matching a symptom/symbol + their lineage
 *   - fragility():      ranked fragility report with evidence
 */
import { hebrewForms } from "../core/hebrew.js";
import { isKorean, isUnspaced, koreanStem, unspacedWords } from "../core/unspaced.js";
import { promptPaths } from "../core/taskSelection.js";
import { isTestFile } from "../core/testFiles.js";
import { isReadBug } from "../core/unreadBug.js";
import { memoized } from "../core/hookMemo.js";
import { listingOrder } from "../core/recordOrder.js";
import { sweepLeftoverWrites } from "../core/io.js";
import { graphMissing } from "../core/graphStatus.js";
import { resolve, join, dirname, isAbsolute, relative } from "node:path";
import { existsSync, lstatSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { cannotWriteIn } from "../core/io.js";
import { toPosixTarget, repoRelativeTarget, isRepoFile, hunchPathsForDir, safeRepoScope, samePlace, type HunchPaths } from "../core/paths.js";
import { unreadLanguage, unreadLanguages, type UnreadLanguage } from "../extractors/unread.js";
import { replacedRules, retireRecord } from "../core/lifecycle.js";
import { ENTITY_KINDS, isUnsettled, type Component, type Constraint, type Bug, type Decision, type Symbol, type Edge, type Finding, type RejectedTripwire, type EntityKind, type EntityFor, type TaskRecord } from "../core/types.js";
import { SCHEMA_VERSION } from "../core/migrate.js";
import { ensureCloneExclude } from "../integrations/gitignore.js";
import { isLocked, openDb, openMemoryDb, withIndexLock, withTx, type DB } from "./db.js";
import { RESET_SQL, embedHash } from "./schema.js";
import { selectEmbedder, type Embedder } from "./embedder.js";
import { JsonStore } from "./jsonStore.js";
import { guardHome } from "./privateGate.js";
import { KeptRecords } from "./keptRecords.js";
import { isPersonalKind, personalDir, workingPrivately } from "./personalHome.js";
import { memoryPolicy, memoryPolicyProblem, newerHunchNeeded, readConfig, STRUCTURAL_KINDS, type HunchConfig, type MemoryPolicy } from "../core/config.js";
import { readRepoProfile } from "../core/repoProfile.js";
import {
  checkoutCommonDir,
  commonDirCandidates,
  sameFilesystemEntry,
  gitWorktreeRoot,
  isolatedHeadSha,
  sameGitPublication,
  scopedLastChangeDates, unreadableRecordFile,
} from "../extractors/git.js";
import { MAX_PATH_CHARS, holdsEverywhere, included, isExclusion, leavesOut, pathMatchesGlob, scopeCovers, pathsRelated, isIndexedPath, matchSymbolsTiered } from "../core/glob.js";
import { cochangeFor } from "../core/cochange.js";
import { withServedDatabase } from "../core/served.js";
import { normalizePath, rankTaskRecords, recordIdsOf, selectLatestTasks, selectTaskSlots, type RankingContext, type RankingQuery, type RankingWeights, type SlotOptions, type TaskSelection } from "../core/taskRanking.js";
import { resolveTaskRankingMode } from "../core/taskRankingMode.js";
import { currentForTopic, isInForce, isLive, liveForTopic, reopened, replacedInCircle } from "../core/topics.js";
import { supersedesEdge } from "../core/edges.js";
import { isFixSubject, laterFixes, laterRewrites, repairedIds } from "../core/repairs.js";
import { WHY_GENERATED_ID, WHY_RECORD_ID, type WhyById, type WhyChainLink, type WhyRecord } from "../core/whyRecord.js";
import { HUNCH_VERSION } from "../core/version.js";
import { isStrictBlocker, isVetoBlocker, type VetoTier } from "../core/strictgate.js";
import { UNDECIDED_TITLE, threadsOf, withoutUndone } from "../core/thoughts.js";
import { effectiveForbids, type Forbids } from "../core/constraintmatch.js";
import { ChangeContent, editContent, editsContent, strongestMatch, type EditedFile } from "../core/changeContent.js";
import { draftGate } from "../core/tripwires.js";
import { judgeSignoffs } from "../core/signoffCheck.js";
import { comebacks, decidedBy, gainedFacts, type Gained } from "../core/comeback.js";
import { isProse } from "../core/codeView.js";
import { onlyMoved, readWithEarlierNames, type RenamePair } from "../core/repair.js";
import { judgeDecisionFiles, judgeRuleFiles } from "../core/ruleChanges.js";
import { toldDecisions } from "../extractors/landing.js";
import { standing, withDisputes } from "../core/standing.js";
import { analyzeDiff, diffContentGaps, type DiffAnalysis, type DiffContentGaps, type DiffStatus } from "../extractors/diff.js";
import type { CheckReport, CheckDirect, CausalWhy, ImpactReport } from "../core/checkreport.js";
import {
  selectReviewedLandscape,
  type ReviewedLandscapeSelection,
} from "../core/landscapeDelivery.js";
import {
  STATE_KINDS,
  STATE_SLICE_CAPS,
  compareStateHits,
  isStateKind,
  stateLiveness,
  stateObservedAt,
  stateSearchDoc,
  stateSubject,
  type StateHit,
  type StateKind,
  type StateRecord,
  type StateSlice,
} from "../core/stateDelivery.js";

export interface SearchHit {
  ref: string;
  kind: string;
  title: string;
  snippet: string;
  score: number;
}

export interface HybridSearchOpts {
  embedder?: Embedder | null;
  graphWeight?: number;
  graphDepth?: number;
  graphNodeCap?: number;
  graphTokenCap?: number;
  /** Repository whose HEAD/file history proves decision-anchor freshness. Defaults to this store's root. */
  freshnessRoot?: string;
}

export interface RankedSearchOpts {
  /** Repository whose HEAD/file history proves decision-anchor freshness. Defaults to this store's root. */
  freshnessRoot?: string;
}

export type OverlayResolutionSource = "environment" | "local-config" | "machine-profile" | null;

export interface OverlayOverride {
  /** Repo/worktree-local target that would have won without the environment override. */
  configuredDir: string;
  /** Process-global target selected by HUNCH_PRIVATE_DIR. */
  environmentDir: string;
}

/** Git cannot resolve repository identity from a cwd that does not exist yet.
 * Probe the nearest real directory so a planned nested overlay cannot evade the
 * public-repository boundary merely by deferring mkdir until its first write. */
function nearestExistingDirectory(path: string): string {
  let current = resolve(path);
  while (true) {
    try {
      if (statSync(current).isDirectory()) return samePlace(current);
    } catch { /* keep walking to an existing ancestor */ }
    const parent = dirname(current);
    if (parent === current) return current;
    current = parent;
  }
}

function pathIsWithin(path: string, parent: string): boolean {
  const rel = relative(parent, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) && !isAbsolute(rel));
}

export interface WhyResult {
  target: string;
  decisions: Decision[];
  bugs: Bug[];
  constraints: Constraint[];
  symbols: Symbol[];
  components: Component[];
  /** Set when the target is a record id (`dec_…`, `con_…`, …; issue #474). */
  byId?: WhyById;
}

export interface FragileNode {
  id: string;
  file: string;
  name: string;
  score: number;
  churn_90d: number;
  bug_count: number;
  fan_in: number;
  evidence: string[];
}

/** "personal" asks for this machine only (personalHome.ts); true is the overlay. */
export type Privacy = boolean | "personal";

/** Why a capture marked private is refused when memory is shared. */
export const PRIVATE_IN_TEAM = "this repository's memory is shared with the team, so a record marked private would be sent to everyone who has it. Nothing was written. Leave out private to share it. To keep everything you record on this machine instead: `hunch work private`.";

const sharesPublication = (overlay: string, code: string): boolean =>
  memoized("publication", code, overlay, () => sameGitPublication(overlay, code));

type OverlayPointer = { privateDir?: string; autoCommit?: boolean; mode?: "private" | "shared"; memory?: HunchConfig["memory"] };

/** The folder this clone keeps its memory in is gone, or its Git data is. */
export class MemoryUnavailable extends Error {
  constructor(readonly dir: string, recover: string) {
    const there = existsSync(dir);
    super(`This clone's memory is kept in ${dir}, and that folder ${there ? "is no longer a Git repository" : "is missing"}. Nothing was read or written. ` +
      `${there ? "Move the folder aside first, then get" : "Get"} it back: ${recover}.`);
  }
}
/** The index holds titles as recorded; a reader gets them with how the decision stands. */
const toldTitles = (hits: SearchHit[], told: ReadonlyMap<string, Decision>): SearchHit[] =>
  hits.map((h) => ({ ...h, title: (h.kind === "decisions" && told.get(h.ref)?.title) || h.title }));

/** Where a record of this kind lies when it is committed with the code. */
export const committedAt = (s: Pick<StaleRecord, "kind" | "id">): string => `.hunch/${s.kind}s/${s.id}.json`;
export const cameAlong = (s: StaleRecord, lastChange: (file: string) => string): boolean => s.kind !== "finding" && Date.parse(lastChange(committedAt(s))) >= Date.parse(s.changed_at);

const isMemoryFile = (path: string): boolean => path.startsWith(".hunch/");
/** Said of a record file that Git's conflict markers were committed in, or null. */
function heldTwice(file: string): string | null {
  // Without the merge code, which every hook would then load: the last marker is one that closes.
  const complete = (text: string): boolean => /^>/.test(text.match(/^(?:<{7}|>{7})(?= |\r?$)/gm)?.at(-1) ?? "");
  try { return complete(readFileSync(file, "utf8")) ? "a Git merge left two versions in it; `hunch sync` puts them together" : null; } catch { return null; }
}

/** Kinds that say which files they are about. */
const NAMES_FILES: ReadonlySet<EntityKind> = new Set(["decisions", "constraints", "bugs", "findings"]);

export class HunchStore {
  readonly json: JsonStore;
  /** Optional PRIVATE overlay (HUNCH_PRIVATE_DIR) — a second store in a repo the
   *  user controls. Unioned into reads via recs(); never written by public paths. */
  private readonly privateJson?: JsonStore;
  /** This person's own records on this machine (personalHome.ts). Read next to the other homes,
   *  never committed, pushed or rendered into anything shared. */
  private readonly personalRoot: string;
  private personalStore?: JsonStore;
  /** The resolved private-overlay hunch dir (from env or .hunch/local.json), or undefined
   *  when no overlay is configured. Surfaced so `hunch doctor` reflects the true state. */
  readonly privateDir?: string;
  /** How privateDir was selected. Multi-store consumers can use this instead of
   *  inferring process-global routing from process.env. */
  readonly overlaySource: OverlayResolutionSource;
  /** A per-worktree overlay pointer this machine's setup never registered (ignored). */
  private ignoredLocalPointer: string | null = null;
  /** The checkout's common dir as localConfig() resolved it, reused by the profile
   *  lookup so a store open pays for one git probe, not two. Undefined when the probe
   *  was skipped (no pointer possible): the lookup then probes for itself. */
  private resolvedCommonDir: string | undefined = undefined;
  /** The committed memory policy (.hunch/config.json `memory`). Changes capture routing
   *  only; `mode`/`unified` keep describing how the overlay was set up. */
  readonly memoryPolicy: MemoryPolicy;
  /** The policy this clone keeps beside its overlay pointer, for branches that lack it. */
  private rememberedMemory: HunchConfig["memory"];
  /** This branch has a policy the clone does not keep yet (openTeamStore writes it down). */
  readonly policyIsNews: boolean;
  /** Why config.json exists but yields no readable policy (memoryPolicyProblem), or null.
   *  While set, every capture outside the index kinds is refused: the intended home is
   *  unknown, and "no policy" would mean public. */
  readonly memoryPolicyProblem: string | null;
  /** The routing that ignored pointer asked for, so the refusal can name the exact
   *  setup command that re-registers it. */
  private ignoredLocalPointerSetup: { mode?: "private" | "shared"; autoCommit?: boolean } = {};
  /** Present only when HUNCH_PRIVATE_DIR redirects this store away from the
   *  repo/worktree-local pointer. Precedence is compatibility-sensitive and stays
   *  env-first; making the redirection queryable removes the silent footgun. */
  readonly overlayOverride?: OverlayOverride;
  /** Whether captures auto-commit the store they land in — ON by default in EVERY mode;
   *  `--no-auto-commit` (hunch init/private/shared) persists `autoCommit: false` in
   *  local.json to opt out. Read by the MCP write tools and `hunch sync`. */
  readonly autoCommit: boolean;
  /** How memory is homed: "public" (no overlay — the repo-tracked .hunch/ is the one store),
   *  "private" (overlay holds ONLY private:true records; public records stay committed here),
   *  or "shared" (the overlay IS the store — every capture routes there, one source of truth
   *  across branches, worktrees, teammates, and agents). Absent `mode` in an existing
   *  config reads as "private" — no behavior change on upgrade. */
  readonly mode: "public" | "private" | "shared";
  /** mode === "shared" with a configured overlay: ALL captures route to the overlay. */
  readonly unified: boolean;
  /** autoCommit AND a private overlay is configured: private writes auto commit+push the
   *  overlay repo. (Public writes auto-commit the repo-tracked .hunch/ WITHOUT pushing —
   *  see commitAndPushHunch push:false / bug_overlay_clobber.) */
  readonly privateAutoCommit: boolean;
  /** When true, recs() ignores the private overlay (public-only). Set transiently by
   *  buildCheckReport({publicOnly}) so any PUBLICLY-POSTED report (the CI PR comment)
   *  can never render a private record — a publicly-posted output is a leak surface
   *  equal to a committed file (dec_d7bad4ccb7). */
  private suppressPrivate = false;
  readonly publicOnly: boolean;
  private _db: DB | null = null;
  private indexInMemory = false;
  private seenMarks: IndexMarks | null = null;
  /** HEAD-keyed, process-local ranking evidence. It never changes record authority or storage. */
  private decisionFreshnessRoot = "";
  private decisionFreshnessHead = "";
  private readonly decisionFreshnessScopes = new Set<string>();
  private readonly decisionFreshnessChanges = new Map<string, string>();

  /** `publicOnly`: this repository's committed records alone. The overlay and the person's own
   *  records are neither needed nor read, so text meant for the public can hold none of them. */
  constructor(readonly paths: HunchPaths, opts: { publicOnly?: boolean } = {}) {
    this.publicOnly = !!opts.publicOnly;
    this.suppressPrivate = this.publicOnly;
    this.json = new JsonStore(paths);
    this.json.attachKept(KeptRecords.open(paths.root, paths.hunch));
    this.personalRoot = personalDir(paths.root);
    guardHome(paths.hunch, this.personalRoot, "code");
    // Private overlay location: env (override, for CI / portability) → else a gitignored
    // local config (.hunch/local.json) so `hunch private` enables it with NO env var, and
    // the MCP server / hook pick it up automatically. Relative paths resolve from root.
    const local = this.publicOnly ? this.autoCommitOnly() : this.localConfig();
    const environmentDir = this.publicOnly ? undefined : process.env.HUNCH_PRIVATE_DIR?.trim();
    const configuredDir = local.privateDir
      ? resolve(this.paths.root, local.privateDir)
      : undefined;
    const resolvedEnvironmentDir = environmentDir
      ? resolve(this.paths.root, environmentDir)
      : undefined;
    // Fail closed: a per-worktree pointer naming an overlay this machine never registered
    // (a pre-v0.33 setup, or one shipped with the checkout) must not silently demote this
    // store to public mode — the next hook capture or sync would publish memory meant for
    // the overlay. Only explicit setup (or HUNCH_PRIVATE_DIR) re-establishes ownership.
    if (this.ignoredLocalPointer && !configuredDir && !resolvedEnvironmentDir) {
      throw new Error(this.unregisteredPointerMessage(this.ignoredLocalPointer));
    }
    // A fresh clone has neither pointer; this machine's profile for the same origin restores
    // the overlay it set up before, so the clone does not silently open public.
    const profile = !this.publicOnly && !configuredDir && !resolvedEnvironmentDir && !this.ignoredLocalPointer
      ? readRepoProfile(this.paths.root, { commonDir: this.resolvedCommonDir })
      : null;
    const priv = resolvedEnvironmentDir || configuredDir || profile?.privateDir;
    this.overlaySource = resolvedEnvironmentDir
      ? "environment"
      : configuredDir
        ? "local-config"
        : profile
          ? "machine-profile"
          : null;
    if (resolvedEnvironmentDir && configuredDir) {
      const comparable = (path: string): string =>
        process.platform === "win32" ? samePlace(path).toLowerCase() : samePlace(path);
      if (comparable(resolvedEnvironmentDir) !== comparable(configuredDir)) {
        this.overlayOverride = {
          configuredDir: samePlace(configuredDir),
          environmentDir: samePlace(resolvedEnvironmentDir),
        };
      }
    }
    if (priv) {
      const candidate = resolve(this.paths.root, priv);
      const privateRoot = dirname(samePlace(candidate));
      const publicationProbe = nearestExistingDirectory(privateRoot);
      const publicRoot = samePlace(this.paths.root);
      if (pathIsWithin(publicRoot, samePlace(candidate))) {
        throw new Error(`${candidate} is this code repository, or holds it, so it can't also be its private memory: what is saved there would be published with the code. ` +
          "Run `hunch private` to use a folder of its own, then move any record files that were saved in the code repository by hand.");
      }
      const nestedBoundary = pathIsWithin(resolve(candidate), resolve(this.paths.root))
        || pathIsWithin(publicationProbe, publicRoot);
      const distinctNestedRoot = nestedBoundary ? memoized("worktree-root", publicationProbe, "", () => gitWorktreeRoot(publicationProbe)) : null;
      if (
        samePlace(candidate) === samePlace(this.paths.hunch) ||
        (nestedBoundary && (!distinctNestedRoot || sharesPublication(distinctNestedRoot, this.paths.root))) ||
        // If these paths are identical, the nested-boundary clause just ran
        // this exact proof. Different probe paths still need their own check;
        // the answer is kept only between the store opens of one hook event, which
        // follow each other at once; a publication operation always asks again.
        (distinctNestedRoot !== publicationProbe && sharesPublication(publicationProbe, this.paths.root))
      ) {
        if (samePlace(candidate) !== samePlace(this.paths.hunch) && distinctNestedRoot && pathIsWithin(publicRoot, distinctNestedRoot)) {
          throw new MemoryUnavailable(candidate, this.recoverMemory((profile ?? local).mode));
        }
        throw new Error(
          `Unsafe private overlay "${candidate}" shares the public code repository's local or remote publication boundary. ` +
          "Run `hunch private` or `hunch shared --repo <url>` to create a standalone overlay repository.",
        );
      }
      this.privateDir = candidate;
      this.privateJson = new JsonStore(hunchPathsForDir(this.privateDir));
      guardHome(this.privateDir, this.personalRoot, "overlay");
    }
    // Auto-commit is ON unless explicitly opted out (`autoCommit: false` in local.json).
    // An absent local.json (plain `hunch init`, or an env-configured overlay) defaults ON.
    // The profile fills in what this checkout leaves unset; like the common-dir
    // registration, a checkout can only force auto-commit OFF, never back on.
    this.autoCommit = profile ? local.autoCommit !== false && profile.autoCommit : local.autoCommit !== false;
    this.privateAutoCommit = !!(priv && this.autoCommit);
    // Mode: no overlay → "public". With an overlay, an absent `mode` reads as "private"
    // (the pre-mode behavior — split routing), so existing setups are unchanged on upgrade;
    // only an explicit `hunch shared` opts a repo into unified routing.
    this.mode = priv ? ((local.mode ?? profile?.mode) ?? "private") : "public";
    this.unified = this.mode === "shared" && !!this.privateJson;
    const committed = readConfig(paths).memory;
    this.memoryPolicy = memoryPolicy({ memory: committed ?? this.rememberedMemory });
    this.policyIsNews = committed?.home === "overlay" && this.overlaySource === "local-config" && !this.rememberedMemory;
    const policySource = committed ? "the memory policy in .hunch/config.json" : "this clone's memory policy (this branch is older than it)";
    this.memoryPolicyProblem = memoryPolicyProblem(paths);
    if (this.memoryPolicyProblem) {
      const refusal = this.unreadablePolicyRefusal.bind(this);
      this.json.setWriteGuard((kind) => {
        if (!STRUCTURAL_KINDS.includes(kind)) throw new Error(refusal(kind));
      });
    } else if (this.memoryPolicy.home === "overlay") {
      // Defense in depth: a direct this.json write of an overlay-homed kind (one that
      // bypasses putCapture) is refused too. The overlay's own store has no guard.
      this.json.setWriteGuard((kind) => {
        if (!this.memoryPolicy.publicKinds.has(kind)) {
          throw new Error(
            `Refused: ${policySource} homes ${kind} in the overlay, so writing ${kind} to the public store was blocked; nothing was written. ` +
            (committed ? "Capture through the overlay, or move existing public records first (hunch memory-policy migrate)."
              : "Bring this branch up to date first, or, to keep memory in this repository again, put \"memory\": { \"home\": \"repo\" } in .hunch/config.json."),
          );
        }
      });
    }
    const min = newerHunchNeeded(paths);
    if (min) for (const json of [this.json, this.privateJson]) json?.setWriteGuard((kind) => {
      if (!STRUCTURAL_KINDS.includes(kind)) throw new Error(`Refused: this project asks for Hunch ${min} or newer (memory.min_version in .hunch/config.json) and this is ${HUNCH_VERSION}; nothing was written. Run \`hunch update\`. Reading still works.`);
    });
  }

  /** Human-facing warning for the compatibility-preserving env-first resolution.
   *  Callers decide where it is safe to emit (CLI/MCP stderr, doctor output); the
   *  store constructor stays side-effect-free for hooks and embedded consumers. */
  overlayResolutionWarning(teamConfigBypassed = false): string | null {
    if (this.overlayOverride) {
      const effect = this.mode === "shared"
        ? "all memory reads and captures in this process use the environment path"
        : "private-overlay reads and private captures in this process use the environment path; public captures remain in the repo";
      return `HUNCH_PRIVATE_DIR redirects this repo from its configured ${this.mode} memory at ${this.overlayOverride.configuredDir} to ${this.overlayOverride.environmentDir}; ${effect} (routing mode remains ${this.mode}). Unset HUNCH_PRIVATE_DIR to use the configured store.`;
    }
    if (this.overlaySource === "environment" && teamConfigBypassed && this.privateDir) {
      return `HUNCH_PRIVATE_DIR bypasses .hunch/team.json and selects ${this.privateDir} in ${this.mode} mode; team-store auto-discovery is disabled for this process. Unset HUNCH_PRIVATE_DIR to use the advertised team store.`;
    }
    if (this.ignoredLocalPointer && this.overlaySource === "local-config" && this.privateDir) {
      return `.hunch/local.json points at ${this.ignoredLocalPointer}, which this machine's setup did not register, so that per-worktree pointer is ignored and the registered store ${this.privateDir} is used. Delete .hunch/local.json, or run \`hunch private\` (or \`hunch shared\`) here to change the registered store.`;
    }
    return null;
  }

  /** The command that brings back a memory folder that is gone or no longer a Git repository. */
  private recoverMemory(mode: string | undefined): string {
    const command = mode === "shared" ? "shared" : "private";
    let url = "";
    try { url = String((JSON.parse(readFileSync(join(this.paths.hunch, "team.json"), "utf8")) as { shared_repo?: unknown }).shared_repo ?? ""); } catch { /* no team store */ }
    return url && command === "shared" ? "`hunch shared --trust`" : `\`hunch ${command} --repo <url>\` if it has a remote, or \`hunch ${command}\` to start an empty standalone overlay repository`;
  }

  /** Why an unregistered per-worktree pointer blocks this store, with the exact command
   *  that re-registers it. Never auto-re-registered: the pointer may be repository content. */
  private unregisteredPointerMessage(dir: string): string {
    const { mode, autoCommit } = this.ignoredLocalPointerSetup;
    // A Windows drive path is shown with forward slashes: it means the same path to Hunch and
    // pastes unquoted into bash, PowerShell and cmd. JSON quoting would double every backslash.
    const shown = /^[a-z]:\\/i.test(dir) ? dir.replace(/\\/g, "/") : dir;
    const quoted = /^[\w@%+=:,./-]+$/.test(shown) ? shown : JSON.stringify(shown);
    const command = `hunch ${mode === "shared" ? "shared" : "private"} ${quoted}${autoCommit === false ? " --no-auto-commit" : ""}`;
    return `.hunch/local.json names a memory store at ${dir} that this machine's setup has not registered in the git common dir, ` +
      "so Hunch refuses to open this repository's memory rather than silently writing captures to the public .hunch/. " +
      `If you set up that store for THIS repository, register it by running \`${command}\` in this checkout. ` +
      "Otherwise delete .hunch/local.json. (HUNCH_PRIVATE_DIR also selects an overlay explicitly for one process.)";
  }

  private unreadablePolicyRefusal(kind: string | null): string {
    return `Refused: ${this.memoryPolicyProblem}, so the memory policy cannot be read and ${kind ?? "this capture"} has no known home; nothing was written. ` +
      "Fix .hunch/config.json (`hunch doctor` names the problem), or capture with private: true to write to the overlay.";
  }

  /** With shared team memory the overlay IS the team's store and is pushed, so "private" has no
   *  home there. Every capture entry point that takes a person's or agent's `private` asks this
   *  first. `captureHome(true)` stays usable by the code that only means "the overlay". */
  refusePrivateInTeam(asked: boolean | undefined): void {
    if (asked && this.refusesPrivate) throw new Error(`Refused: ${PRIVATE_IN_TEAM}`);
  }

  /** Where a capture belongs: an explicit private:true always goes to the overlay
   *  (putPrivate throws rather than silently landing public when none is configured);
   *  otherwise the overlay in unified ("shared") mode, else the public store. ONE home
   *  per record — the single-source-of-truth contract. `kind` is what the caller writes
   *  (a memory policy homes kinds differently); null names a whole-partition home, such
   *  as a state ledger, which follows the policy's home. */
  captureHome(isPrivate: Privacy, kind: EntityKind | null): "private" | "public" {
    if (this.keepsPersonal(kind, isPrivate)) return "private";
    if (isPrivate) return "private";
    if (this.memoryPolicyProblem) {
      // Index output keeps the mode's home: shared mode homes it in the overlay.
      if (kind && STRUCTURAL_KINDS.includes(kind)) return this.unified ? "private" : "public";
      throw new Error(this.unreadablePolicyRefusal(kind));
    }
    if (this.memoryPolicy.home === "overlay") {
      // An unnamed kind homes in the overlay: fail toward privacy, never toward the
      // public repository.
      if (kind && this.memoryPolicy.publicKinds.has(kind)) return "public";
      if (!this.privateJson) {
        throw new Error(
          `Refused: the memory policy in .hunch/config.json routes ${kind ?? "this capture"} to the overlay, but no overlay is configured on this machine, so nothing was written. ` +
          "Tell the user. If the memory has an address, `hunch private --repo <its address>` (`hunch shared --repo <url>` for a team) connects it; `hunch private <dir>` and HUNCH_PRIVATE_DIR name a folder, and an empty one would be a second memory.",
        );
      }
      return "private";
    }
    return this.unified ? "private" : "public";
  }

  /** The overlay's `.hunch` folder when decisions are kept there, else null: where files that hold
   *  a person's words but are not records (design answers) belong. */
  get memoryOverlayDir(): string | null {
    return this.privateDir && this.captureHome(false, "decisions") === "private" ? this.privateDir : null;
  }

  /** Write a capture to its ONE home (see captureHome). Every capture path — MCP tools,
   *  post-commit synthesis, inline intents, record-constraint/conform, runbooks — funnels
   *  through here so all modes, branches, worktrees, teams, and agents agree on where
   *  memory lives. */
  putCapture<K extends EntityKind>(kind: K, record: EntityFor[K], isPrivate: Privacy = false): EntityFor[K] {
    this.admitCapture(kind, record, isPrivate);
    const target = this.captureStore(kind, isPrivate);
    target.ensureDirs();
    return target.put(kind, record);
  }

  /** Check and write as one step across processes, in the home this capture goes to. */
  captureExclusively<T>(kind: EntityKind, isPrivate: Privacy, fn: () => T): T {
    const target = this.captureStore(kind, isPrivate);
    target.ensureDirs();
    return target.exclusively(kind, fn);
  }

  /** putCapture for a record that must not exist yet: null when its file appeared first. */
  createCapture<K extends EntityKind>(kind: K, record: EntityFor[K]): EntityFor[K] | null {
    this.admitCapture(kind, record, false);
    const target = this.captureStore(kind, false);
    target.ensureDirs();
    return target.create(kind, record);
  }

  private admitCapture<K extends EntityKind>(kind: K, record: EntityFor[K], isPrivate: Privacy): "public" | "private" {
    const home = this.captureHome(isPrivate, kind);
    const id = (record as { id: string }).id;
    const lookup = (json: JsonStore | undefined) => kind === "derived" || kind === "receipts" || kind === "commitments"
      ? json?.getDirect(kind, id) : json?.get(kind, id);
    const target = this.captureStore(kind, isPrivate);
    const targetHasRecord = !!lookup(target);
    const personal = this.personalJson();
    const otherHasRecord = [this.json, this.privateJson, personal].some((json) => json !== target && !!lookup(json));
    // Legacy repositories can already contain twins, so an idempotent update in
    // the selected home remains possible. A new capture must never CREATE that
    // ambiguous state: merged/private-first reads would make later writers and
    // public renderers disagree about which record is real.
    if (!targetHasRecord && otherHasRecord) {
      if (target === personal) {
        throw new Error(`Refused: ${kind} ${id} is already recorded for everyone, so a private version of it would change what the team sees. Nothing was written. Record what is new under another title.`);
      }
      if (lookup(personal)) {
        throw new Error(`Refused: ${kind} ${id} is private and stays on this machine. Nothing was written. Its owner can share it: hunch work share ${id}`);
      }
      if (home === "private" && this.memoryPolicy.home === "overlay" && !isPrivate) {
        throw new Error(`Refused: ${kind} ${id} lives in the public store but the memory policy homes ${kind} in the overlay; move it first (hunch memory-policy migrate)`);
      }
      throw new Error(`${kind} record ${id} already exists in the other memory home; refusing to create a public/private id collision`);
    }
    return home;
  }

  /** Replace one capture kind in its routed home as a single bulk operation.
   *
   * Snapshot producers use this instead of calling putCapture once per record.
   * That distinction is material for array-backed graph kinds: repeated puts
   * parse, sort, and atomically rewrite the complete index for every symbol or
   * edge, while JsonStore.replaceAll validates the full input before performing
   * one write. Routing and cross-home collision rules remain identical to an
   * ordinary capture, so the optimization cannot create a second source of truth.
   */
  replaceCaptures<K extends EntityKind>(kind: K, records: EntityFor[K][], isPrivate = false): void {
    const home = this.captureHome(isPrivate, kind);
    const target = this.captureStore(kind, isPrivate);

    const targetIds = new Set(target.loadAll(kind).map((record) => (record as { id: string }).id));
    const other = home === "private" ? this.json : this.privateJson;
    const otherIds = new Set((other?.loadAll(kind) ?? []).map((record) => (record as { id: string }).id));
    const incomingIds = new Set<string>();
    for (const record of records) {
      const id = (record as { id: string }).id;
      if (incomingIds.has(id)) throw new Error(`${kind} replacement contains duplicate record id ${id}`);
      incomingIds.add(id);
      if (!targetIds.has(id) && otherIds.has(id)) {
        throw new Error(`${kind} record ${id} already exists in the other memory home; refusing to create a public/private id collision`);
      }
    }

    target.ensureDirs();
    target.replaceAll(kind, records);
  }

  /** Read a record by id from wherever it lives (private overlay wins on collision). */
  getRec<K extends EntityKind>(kind: K, id: string): EntityFor[K] | undefined {
    return this.getPrivateRec(kind, id) ?? this.json.get(kind, id);
  }

  /** Whether a decision was made and then thrown away, unlike one recorded as a "no" from the start. */
  wasDiscarded(id: string): boolean {
    const d = this.getRec("decisions", id);
    return d?.status === "rejected" && !!d.valid_to;
  }

  /** Read a record only from the configured private overlay. Callers that must
   *  preserve privacy boundaries (for example, an explicit `--private` repair)
   *  should use this instead of overlay-first `getRec`. */
  getPrivateRec<K extends EntityKind>(kind: K, id: string): EntityFor[K] | undefined {
    return this.personalJson()?.get(kind, id) ?? this.privateJson?.get(kind, id);
  }

  /** The personal home's store, once something was kept there or the switch is on. */
  private personalJson(): JsonStore | undefined {
    if (!this.publicOnly && !this.personalStore && existsSync(this.personalRoot)) this.personalStore = new JsonStore(hunchPathsForDir(join(this.personalRoot, ".hunch")));
    return this.personalStore;
  }

  /** Whether this clone is working privately now. Read each time: a long-lived server must
   *  follow a switch thrown in another process at once. */
  get workingPrivately(): boolean {
    return workingPrivately(this.personalRoot);
  }

  /** Whether a new record of this kind stays on this machine. */
  keepsPersonal(kind: EntityKind | null, isPrivate: Privacy = false): boolean {
    return isPersonalKind(kind) && (isPrivate === "personal" || this.workingPrivately);
  }

  /** What a person's or an agent's "private" means here. Where the team shares the memory, only
   *  this machine is private; elsewhere it is the overlay. */
  privacy(asked: boolean | undefined): Privacy {
    return asked && this.unified ? "personal" : !!asked;
  }

  /** This person's own `.hunch` folder; it may not exist yet. */
  get personalHunch(): string {
    return join(this.personalRoot, ".hunch");
  }

  private openPersonal(): JsonStore {
    mkdirSync(join(this.personalRoot, ".hunch"), { recursive: true, mode: 0o700 });
    return this.personalJson()!;
  }

  isPersonal(kind: EntityKind, id: string): boolean {
    return !!this.personalJson()?.get(kind, id);
  }

  /** Whether an id of any kind is one of this person's own records. */
  isPersonalId(id: string): boolean {
    const personal = this.personalJson();
    return !!personal && ENTITY_KINDS.some((kind) => isPersonalKind(kind) && !!personal.get(kind, id));
  }

  personalRecs<K extends EntityKind>(kind: K): EntityFor[K][] {
    return this.personalJson()?.loadAll(kind) ?? [];
  }

  /** `recs` and this person's own records: for answers to them, never for anything others read. */
  allRecs<K extends EntityKind>(kind: K): EntityFor[K][] {
    return this.union(kind, true);
  }

  /** The overlay's copy only, never this person's own. */
  overlayRec<K extends EntityKind>(kind: K, id: string): EntityFor[K] | undefined {
    return this.privateJson?.get(kind, id);
  }

  /** `getRec` without this person's own records. */
  sharedRec<K extends EntityKind>(kind: K, id: string): EntityFor[K] | undefined {
    return this.privateJson?.get(kind, id) ?? this.json.get(kind, id);
  }

  /** The record a write to `home` would meet or may close: working privately, only one's own. */
  recBeside<K extends EntityKind>(kind: K, id: string, home: "public" | "private", isPrivate: Privacy = false): EntityFor[K] | undefined {
    if (home === "public") return this.json.get(kind, id);
    return this.keepsPersonal(kind, isPrivate) ? this.personalJson()?.get(kind, id) : this.privateJson?.get(kind, id);
  }

  /** Keep a record on this machine whatever the switch says: it names something private. */
  keepPersonal<K extends EntityKind>(kind: K, record: EntityFor[K]): EntityFor[K] {
    const personal = this.openPersonal();
    personal.ensureDirs();
    return personal.put(kind, record);
  }

  /** Memory everyone has takes no "private" record, except while this clone works privately. */
  get refusesPrivate(): boolean {
    return this.unified && !this.workingPrivately;
  }

  /** The records a new one must agree with: someone working privately can differ from the team,
   *  and what they kept to themselves neither blocks nor shows in a shared record. */
  peerRecs<K extends EntityKind>(kind: K, isPrivate: Privacy = false): EntityFor[K][] {
    return this.keepsPersonal(kind, isPrivate) ? this.personalRecs(kind) : this.recs(kind);
  }

  /** Move one record from the personal home to where a shared capture goes now. The caller has
   *  asked the person. Returns the home it reached. */
  sharePersonal<K extends EntityKind>(kind: K, id: string): { record: EntityFor[K]; home: "public" | "private" } {
    if (this.workingPrivately) throw new Error("you are still working privately; run `hunch work shared` first");
    const personal = this.personalJson();
    const record = personal?.get(kind, id);
    if (!personal || !record) throw new Error(`no private record ${id} on this machine`);
    const home = this.captureHome(false, kind);
    const target = this.captureStore(kind, false);
    if (target.get(kind, id) || this.json.get(kind, id) || this.privateJson?.get(kind, id)) throw new Error(`${id} is already shared`);
    target.ensureDirs();
    const shared = target.put(kind, record);
    personal.delete(kind, id);
    return { record: shared, home };
  }

  private captureStore(kind: EntityKind, isPrivate: Privacy): JsonStore {
    const target = this.captureHome(isPrivate, kind) === "public" ? this.json
      : this.keepsPersonal(kind, isPrivate) ? this.openPersonal() : this.privateJson;
    if (!target) {
      throw new Error("No private store configured — set HUNCH_PRIVATE_DIR to a directory Hunch can write sensitive records into.");
    }
    return target;
  }

  /** Decision files that loaded as nothing (merge conflict markers, broken JSON). */
  unreadableDecisionFiles(): string[] {
    return [this.json, this.privateJson].flatMap((store) => store?.unreadableRecordFiles("decisions") ?? []);
  }

  /** Whether the overlay holds a file for this id, even one its loader skipped. */
  hasPrivateRecordFile(kind: EntityKind, id: string): boolean {
    return !!this.privateJson?.hasRecordFile(kind, id);
  }

  /** Whether the overlay's file for this id is a 0-byte merge tombstone (deleted by merge). */
  hasPrivateTombstone(kind: EntityKind, id: string): boolean {
    return !!this.privateJson?.hasTombstone(kind, id);
  }

  getStateDirect<K extends "derived" | "receipts" | "commitments">(kind: K, id: string, home: "public" | "private"): EntityFor[K] | undefined {
    return (home === "private" ? this.privateJson : this.json)?.getDirect(kind, id);
  }

  /** Update an EXISTING record in the store that holds it — an overlay record must never
   *  fork a public copy on update (and vice versa). Falls back to captureHome routing for
   *  a record that exists nowhere yet. */
  putWhereItLives<K extends EntityKind>(kind: K, record: EntityFor[K]): EntityFor[K] {
    const id = (record as { id: string }).id;
    if (this.getPrivateRec(kind, id)) return this.putPrivate(kind, record);
    if (this.json.get(kind, id)) return this.json.put(kind, record);
    return this.putCapture(kind, record);
  }

  /** Delete an existing record from its actual home. The review/curation path
   * uses this so rejecting a private draft cannot silently leave it behind or
   * accidentally target a public record with the same id. */
  deleteWhereItLives<K extends EntityKind>(kind: K, id: string): boolean {
    if (this.isPersonal(kind, id)) return this.personalJson()!.delete(kind, id);
    if (this.privateJson?.get(kind, id)) return this.privateJson.delete(kind, id);
    return this.json.delete(kind, id);
  }

  /** The private-overlay config from the gitignored `.hunch/local.json` (per-machine,
   *  never committed). An absent file reads as {}; a present one that is unreadable,
   *  not valid JSON (a leading UTF-8 BOM is tolerated), not a JSON object, or a symlink
   *  throws: reading it as "no overlay" would silently open this repository PUBLIC.
   *  `autoCommit` is tri-state: true/false when the file says so, undefined when unset.
   *  `mode` records HOW the overlay was set up ("private" split vs "shared" unified). */
  /** The one setting a public-only store takes from this machine: whether Hunch may commit. */
  private autoCommitOnly(): OverlayPointer {
    try { return { autoCommit: this.localConfig().autoCommit }; } catch { return { autoCommit: false }; } finally { this.ignoredLocalPointer = null; this.rememberedMemory = undefined; }
  }

  private localConfig(): OverlayPointer {
    const read = (file: string): OverlayPointer => {
      let raw: string;
      try {
        raw = readFileSync(file, "utf8");
      } catch (error) {
        if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return {};
        throw new Error(this.invalidPointerMessage(file, `cannot be read (${(error as NodeJS.ErrnoException).code ?? String(error)})`));
      }
      let v: unknown;
      try {
        v = JSON.parse(raw.startsWith("\uFEFF") ? raw.slice(1) : raw);
      } catch (error) {
        throw new Error(this.invalidPointerMessage(file, `is not valid JSON (${error instanceof Error ? error.message : String(error)})`));
      }
      if (!v || typeof v !== "object" || Array.isArray(v)) {
        throw new Error(this.invalidPointerMessage(file, "is not a JSON object"));
      }
      const o = v as { privateDir?: unknown; autoCommit?: unknown; mode?: unknown };
      let privateDir: string | undefined;
      if ("privateDir" in o) {
        if (typeof o.privateDir !== "string" || !o.privateDir.trim()) {
          throw new Error(this.invalidPointerMessage(file, "has an invalid privateDir"));
        }
        privateDir = o.privateDir.trim();
      }
      let mode: "private" | "shared" | undefined;
      if ("mode" in o) {
        if (o.mode !== "private" && o.mode !== "shared") {
          throw new Error(this.invalidPointerMessage(file, "has an invalid mode"));
        }
        mode = o.mode;
      }
      const memory = (v as Pick<HunchConfig, "memory">).memory;
      return { privateDir, autoCommit: typeof o.autoCommit === "boolean" ? o.autoCommit : undefined, mode, ...(memory?.home === "overlay" ? { memory } : {}) };
    };
    // Per-worktree pointer first (explicit / back-compat). If it names no overlay, fall back to
    // the SHARED pointer in the git common dir — identical across ALL worktrees, so a freshly
    // added worktree (whose gitignored .hunch/local.json doesn't exist yet) still auto-discovers
    // the same memory. A per-worktree pointer that names an overlay must be one this machine's
    // setup registered (ownsLocalPointer) before it wins.
    const perWorktreeFile = join(this.paths.hunch, "local.json");
    const perWorktreeState = this.localPointerFileState(perWorktreeFile);
    if (perWorktreeState === "unsafe") {
      throw new Error(
        `${perWorktreeFile} (or its .hunch directory) is a symlink or not a plain file; a symlinked .hunch/local.json is never followed, ` +
        "so Hunch refuses to open this repository's memory rather than silently writing captures to the public .hunch/. " +
        "Re-create it as a plain file, or run `hunch private <dir>` here, or delete it.",
      );
    }
    let perWorktree = perWorktreeState === "plain" ? read(perWorktreeFile) : {};
    // The shared pointer is trusted only in a repository Git reached through this
    // checkout's own `.git` entry, and only with the absolute path setup always writes.
    // Validating costs a git spawn on every store open (every hook); when no directory
    // Git could resolve as the common dir holds a pointer, the answer is {} either way.
    const candidates = commonDirCandidates(this.paths.root);
    const pointerPossible = !candidates || candidates.some((dir) => {
      try { lstatSync(join(dir, "hunch", "local.json")); return true; } catch { return false; }
    });
    const common = pointerPossible ? memoized("checkout-common", this.paths.root, "", () => checkoutCommonDir(this.paths.root)) : "";
    // A skipped probe is not "no common dir": the machine-profile lookup must probe itself.
    this.resolvedCommonDir = pointerPossible ? common : undefined;
    let registered: OverlayPointer = {};
    if (common) {
      const commonFile = join(common, "hunch", "local.json");
      const commonState = this.localPointerFileState(commonFile);
      if (commonState === "unsafe") {
        throw new Error(
          `${commonFile} (or its .hunch directory) is a symlink or not a plain file; a symlinked local.json is never followed, ` +
          "so Hunch refuses to open this repository's memory rather than silently writing captures to the public .hunch/. " +
          "Re-create it as a plain file, or run `hunch private <dir>` (or `hunch shared`) here.",
        );
      }
      registered = commonState === "plain" ? read(commonFile) : {};
      if (registered.privateDir && !isAbsolute(registered.privateDir)) {
        throw new Error(this.invalidPointerMessage(commonFile, "has a non-absolute privateDir"));
      }
    }
    const shared = registered.privateDir ? registered : {};
    if (perWorktree.privateDir && !this.ownsLocalPointer(perWorktree.privateDir, shared.privateDir)) {
      this.ignoredLocalPointer = resolve(this.paths.root, perWorktree.privateDir);
      this.ignoredLocalPointerSetup = { mode: perWorktree.mode, autoCommit: perWorktree.autoCommit };
      perWorktree = {}; // not registered by this machine's setup: ignore every field it carries
    }
    // The registered pointer decides the store and its routing mode. A per-worktree
    // `autoCommit: false` (hunch init --no-auto-commit) is an explicit local opt-out that
    // survives; a checkout can never turn auto-commit on.
    this.rememberedMemory = registered.memory;
    if (shared.privateDir) return { ...shared, autoCommit: perWorktree.autoCommit === false ? false : shared.autoCommit };
    return perWorktree;
  }

  /** Why a present overlay pointer file blocks this store. */
  private invalidPointerMessage(file: string, problem: string): string {
    return `${file} ${problem}, so Hunch refuses to open this repository's memory rather than silently ` +
      "writing captures to the public .hunch/. Fix the file, or delete it and re-run `hunch private <dir>` (or `hunch shared`) here.";
  }

  /** The per-worktree pointer's shape, WITHOUT following any link: "absent" when neither
   *  it nor a symlink sits there, "plain" for a regular file inside a real `.hunch`
   *  directory of this checkout, and "unsafe" for anything else that exists (a symlinked
   *  `local.json`, a directory, or a pointer reachable only through a symlinked `.hunch`). */
  private localPointerFileState(file: string): "absent" | "plain" | "unsafe" {
    const present = (path: string): boolean => {
      try { lstatSync(path); return true; } catch { return false; }
    };
    let hunchStat;
    try { hunchStat = lstatSync(dirname(file)); } catch { return "absent"; }
    if (hunchStat.isSymbolicLink()) return present(file) ? "unsafe" : "absent";
    if (!hunchStat.isDirectory()) return "absent";
    let stat;
    try { stat = lstatSync(file); } catch { return "absent"; }
    return !stat.isSymbolicLink() && stat.isFile() ? "plain" : "unsafe";
  }

  /** Whether a per-worktree `.hunch/local.json` naming `privateDir` was registered by this
   *  machine's own setup rather than shipped with the checkout. The file is gitignored by
   *  convention only, so a repository or archive can still carry one. Every setup path
   *  (`hunch init`, `hunch private`, `hunch shared`, `hunch worktree`) also writes the
   *  pointer in the git common dir, which no clone or checkout content can supply; the
   *  per-worktree pointer is honored only when that pointer names the same store. */
  private ownsLocalPointer(privateDir: string, sharedDir: string | undefined): boolean {
    return !!sharedDir && sameFilesystemEntry(resolve(this.paths.root, privateDir), sharedDir);
  }

  /** Merged read: public ∪ private overlay (private wins on id collision). Every
   *  QUERY / REINDEX path uses this so MCP + the guards see private memory. Public-
   *  artifact writers keep using this.json.loadAll (public-only) so a private record
   *  can never reach a committed file — see dec_d7bad4ccb7. What a person keeps to themselves
   *  (personalHome.ts) is left out: `allRecs` adds it. */
  recs<K extends EntityKind>(kind: K): EntityFor[K][] {
    return this.union(kind, false);
  }

  private renamed: { pairs: readonly RenamePair[]; gone: (folder: string) => boolean; read: Map<object, object> } | null = null;
  /** Read `fn`'s records as if they knew these renames: what covered a file under its earlier name
   *  covers it under the new one too. Only for reading. */
  whileRenamed<T>(pairs: readonly RenamePair[], gone: (folder: string) => boolean, fn: () => T): T {
    if (!pairs.length) return fn();
    const before = this.renamed;
    this.renamed = { pairs, gone, read: new Map() };
    try { return fn(); } finally { this.renamed = before; }
  }
  private readRenamed<R extends object>(record: R): R {
    const r = this.renamed;
    if (!r) return record;
    let out = r.read.get(record) as R | undefined;
    if (!out) r.read.set(record, (out = readWithEarlierNames(record, r.pairs, r.gone)));
    return out;
  }

  private union<K extends EntityKind>(kind: K, withPersonal: boolean): EntityFor[K][] {
    const all = this.unionAsSaved(kind, withPersonal);
    return this.renamed && NAMES_FILES.has(kind) ? all.map((r) => this.readRenamed(r as object) as EntityFor[K]) : all;
  }

  private unionAsSaved<K extends EntityKind>(kind: K, withPersonal: boolean): EntityFor[K][] {
    const pub = this.json.loadAll(kind);
    const priv = this.suppressPrivate ? [] : [...(this.privateJson?.loadAll(kind) ?? []), ...(withPersonal ? this.personalRecs(kind) : [])];
    if (!priv.length) return pub;
    const byId = new Map<string, EntityFor[K]>();
    for (const r of pub) byId.set((r as { id: string }).id, r);
    for (const r of priv) byId.set((r as { id: string }).id, r);
    return [...byId.values()];
  }

  /** The symbols that name this file, and maybe others. */
  symbolsNaming(file: string): EntityFor["symbols"][] {
    const elsewhere = !this.suppressPrivate && (!!this.privateJson?.loadAll("symbols").length || this.personalRecs("symbols").length > 0);
    return elsewhere ? this.allRecs("symbols") : this.json.loadNaming("symbols", file);
  }

  /** `allRecs`, one record at a time for a graph too large to hold beside its own index. */
  private eachRec<K extends EntityKind>(kind: K, each: (record: EntityFor[K]) => void, restart: () => void): void {
    const publicOnly = this.suppressPrivate || (!this.privateJson?.loadAll(kind).length && !this.personalRecs(kind).length);
    if (publicOnly && this.json.isLargeIndex(kind)) this.json.visitIndex(kind, each, restart);
    else for (const record of this.allRecs(kind)) each(record);
  }

  /** Records for an AGENT-FACING advisory surface (escalations, orientation).
   *
   *  In unified ("shared") mode the overlay IS the one store — the public `.hunch/` is
   *  only a routing shell — so reading the public home alone returns NOTHING and the
   *  surface reports "all clear" for a store whose every record is elsewhere. That is
   *  the worst possible answer for escalations, whose entire job is to raise the
   *  questions only a human can settle: a real topic collision came back as an empty
   *  list and the agent was affirmatively told there was nothing to escalate.
   *
   *  In "private" mode the split is a real privacy boundary, so this stays public-only:
   *  private records must not surface on a public advisory surface. Mode-aware, not a
   *  blanket union — the distinction is the point. */
  advisoryRecs<K extends EntityKind>(kind: K): EntityFor[K][] {
    return this.unified ? this.recs(kind) : this.json.loadAll(kind);
  }

  /** Decisions as they should be told in this checkout (core/standing.ts): the one way out for
   *  whatever a person or an assistant reads. Anything that writes one back starts from `recs`. */
  told(decisions: Decision[] = this.recs("decisions")): Decision[] {
    return !decisions.length ? decisions : withDisputes(toldDecisions(decisions, this.paths.root, (id) => !this.privateJson?.get("decisions", id)));
  }

  /** One record as a search or lookup should show it. */
  toldRecord(ref: string): unknown {
    return this.toldRecords()(ref);
  }

  /** The same for a list of results: the decisions are worked out once, not once per result. */
  toldRecords(): (ref: string) => unknown {
    let told: Map<string, Decision> | undefined;
    return (ref) => {
      const found = this.resolve(ref);
      if (found?.kind !== "decisions") return found?.record;
      return (told ??= new Map(this.told(this.allRecs("decisions")).map((d) => [d.id, d]))).get(ref) ?? found.record;
    };
  }

  /** The records of the memory this repository works from: the overlay too when that is where its
   *  decisions live (shared, or `hunch private --migrate`). An overlay beside a public store is
   *  opted into, so it stays out here. For what a person or their assistant reads, never for files. */
  inUseRecs<K extends EntityKind>(kind: K): EntityFor[K][] {
    return this.memoryOverlayDir ? this.recs(kind) : this.advisoryRecs(kind);
  }

  /** Records from exactly one storage home (no public/private union). Capture
   * paths use this for identity/lineage checks so a private record can never
   * inherit or disclose relationships from an identically-shaped public record. */
  recsInHome<K extends EntityKind>(kind: K, home: "public" | "private"): EntityFor[K][] {
    return home === "private" ? (this.privateJson?.loadAll(kind) ?? []) : this.json.loadAll(kind);
  }

  /** Whether a private overlay store is configured (HUNCH_PRIVATE_DIR is set). */
  get hasPrivate(): boolean {
    return !!this.privateJson;
  }

  /** Whether any private home, the overlay or this person's own, can hold a record. */
  get readsPrivate(): boolean {
    return this.hasPrivate || !!this.personalJson();
  }

  /** Public project root protected from private-overlay commit/push operations. */
  get publicRoot(): string {
    return this.paths.root;
  }

  /** Record files here that nothing reads: not JSON any more, or with a value no record can have. The
   *  code graph is rebuilt, never restored, so it isn't one of them. */
  damagedFiles(): Array<{ file: string; why: string; loads: (text: string) => boolean }> {
    const homes: Array<[JsonStore | undefined, string]> = [[this.json, this.paths.hunch], [this.privateJson, this.privateDir ?? ""], [this.personalJson(), this.personalHunch]];
    return homes.flatMap(([json, dir]) => json ? ENTITY_KINDS.filter((k) => k !== "symbols" && k !== "edges").flatMap((kind) => json.skippedRecordFiles(kind)
      .map(({ name, why }) => ({ file: join(dir, name), why: heldTwice(join(dir, name)) ?? why, loads: (text: string) => json.loads(kind, text) }))
      // Records of a newer Hunch are fine; it is this one that is too old for them.
      .filter(({ file }) => json.schemaVersion() <= SCHEMA_VERSION || unreadableRecordFile(file))) : []);
  }

  /** Write a record into the PRIVATE overlay (never the public repo). Throws if no
   *  HUNCH_PRIVATE_DIR is configured, so a "private" write can never silently land
   *  in the public `.hunch/`. */
  putPrivate<K extends EntityKind>(kind: K, record: EntityFor[K], opts: { asIs?: boolean } = {}): EntityFor[K] {
    const id = (record as { id: string }).id;
    // An update stays where the record lives; a new one follows the switch.
    if (this.isPersonal(kind, id) || (this.keepsPersonal(kind) && !this.privateJson?.get(kind, id))) {
      const personal = this.openPersonal();
      personal.ensureDirs();
      return personal.put(kind, record, opts);
    }
    if (!this.privateJson) {
      throw new Error("No private store configured — set HUNCH_PRIVATE_DIR to a directory Hunch can write sensitive records into.");
    }
    this.privateJson.ensureDirs();
    return this.privateJson.put(kind, record, opts);
  }

  get db(): DB {
    if (!this._db) {
      this.indexInMemory = !existsSync(this.paths.hunch) && !this.privateJson && !this.personalJson();
      // The first index in a checkout, whoever makes it (init, a hook, a fresh clone's MCP server).
      if (!this.indexInMemory && !existsSync(this.paths.sqlite)) ensureCloneExclude(this.paths.root);
      try {
        this._db = openDb(this.paths.sqlite, { create: !this.indexInMemory });
      } catch (error) {
        if (!isLocked(error) && !cannotWriteIn(this.paths.hunch)) throw error;
        // Not even its tables can be made now, or nothing can be written here at all: answer from an index of this process's own.
        const own = this._db = openMemoryDb();
        this.standIn = true;
        withTx(own, () => this.rebuildKinds([...ENTITY_KINDS], this.indexMarks()));
      }
    }
    return this._db;
  }

  /** The repository got its `.hunch/` after this store opened: move the index there. */
  private leaveMemoryIndex(): void {
    if (this._db && this.indexInMemory && existsSync(this.paths.hunch)) this.close();
  }

  close(): void {
    this._db?.close();
    this._db = null;
    this.standIn = false;
  }

  /** The open index is a copy in memory, because another process held the file. */
  private standIn = false;
  /** How long this store waits for another process's work on the index (default 30 s). A caller
   *  somebody is waiting for sets it lower. */
  indexWaitMs: number | undefined;
  /** The last attempt to bring the index up to date gave way to another process. */
  indexBehind = false;
  /** Whoever held it a moment ago is at it for long: that is not waited out again and again. */
  private get lockWaitMs(): number | undefined {
    return this.indexBehind ? Math.min(this.indexWaitMs ?? 1_000, 1_000) : this.indexWaitMs;
  }
  /** Told when the index could not be brought up to date because another process held it. */
  onIndexBusy: (() => void) | undefined;

  /** Work on the index, or `otherwise` when another process holds it for too long. The index is
   *  only derived: what is on disk as JSON is safe, and the next refresh sees that it is behind. */
  private whenFree<T>(work: () => T, otherwise: () => T): T {
    try {
      const done = work();
      this.indexBehind = false;
      return done;
    } catch (error) {
      if (!isLocked(error)) throw error;
      this.onIndexBusy?.();
      this.indexBehind = true;
      return otherwise();
    }
  }

  /** Revision marker for every JSON source currently visible to this store.
   *  SQLite/FTS is derived state; long-lived consumers compare this marker with
   *  the marker captured only after a successful rebuild. */
  sourceStamp(): string {
    return `${this.json.changeStamp()}::${this.privateJson?.changeStamp() ?? "no-overlay"}::${this.personalJson()?.changeStamp() ?? "none"}`;
  }

  /** Clean up after writes that were killed half-way, in every folder this store writes to. */
  sweepLeftovers(): number {
    const homes = [this.paths, ...(this.privateDir ? [hunchPathsForDir(this.privateDir)] : [])];
    return sweepLeftoverWrites([join(this.paths.root, ".hunch-cache"), ...homes.flatMap((paths) => [paths.hunch, ...ENTITY_KINDS.map((kind) => paths.dir(kind))])]);
  }

  /** Rebuild from fresh disk reads after an out-of-process Git pull or capture.
   *  Normal in-process writes invalidate their own kind cache; cross-process
   *  refreshes clear both homes explicitly so schema-only changes are included. */
  reindexFresh(): { counts: Record<string, number> } {
    this.json.clearCache();
    this.privateJson?.clearCache();
    this.personalJson()?.clearCache();
    return this.reindex();
  }

  /** Bring the index up to date with the records on disk, doing only the work that is missing:
   *  nothing when it is current, otherwise just the kinds that moved. Hooks run on every edit
   *  and several agents can share one checkout, so the check is repeated once the write lock
   *  is held: whoever waited finds the work done and does not repeat it. Returns whether it
   *  rebuilt anything. */
  reindexIfMoved(): boolean {
    this.leaveMemoryIndex();
    if (this.standIn) this.close();
    return this.whenFree(() => this.refreshMoved(), () => false);
  }

  private refreshMoved(): boolean {
    const now = this.indexMarks();
    this.dropMovedCaches(now);
    if (this.staleKinds(now).length === 0) return false;
    const rebuilt = withIndexLock(this.db, () => {
      // Taken before the reads: a write landing mid-rebuild leaves the stored marks behind
      // the sources, so the next refresh rebuilds instead of trusting them.
      const marks = this.indexMarks();
      this.dropMovedCaches(marks);
      const stale = this.staleKinds(marks);
      if (stale.length) this.rebuildKinds(stale, marks);
      return stale.length > 0;
    }, this.lockWaitMs);
    if (rebuilt) this.pruneStaleEmbeddings();
    return rebuilt;
  }

  /** What the index must have been built from to be current. `base` covers everything that
   *  changes how ANY record is indexed; the rest is one marker per kind. */
  private indexMarks(): IndexMarks {
    const manifest = (stamp: string | undefined) => stamp?.split("|")[0] ?? "no-overlay";
    const source = this.sourceStamp();
    const [pub, priv, own] = source.split("::");
    const kinds: Record<string, string> = {};
    for (const kind of ENTITY_KINDS) kinds[kind] = `${this.json.kindStamp(kind)}/${this.privateJson?.kindStamp(kind) ?? ""}/${this.personalJson()?.kindStamp(kind) ?? ""}`;
    // Another Hunch version may index the same records differently, so its rows are never reused.
    return { base: `${HUNCH_VERSION}:${manifest(pub)}:${manifest(priv)}:${manifest(own)}:${this.suppressPrivate ? "public-only" : "all"}`, source, kinds };
  }

  /** Records this process read before another one changed them must be read again, even when
   *  that other process already rebuilt the shared index. */
  private dropMovedCaches(marks: IndexMarks): void {
    const seen = this.seenMarks;
    for (const kind of ENTITY_KINDS) {
      if (seen && seen.base === marks.base && seen.kinds[kind] === marks.kinds[kind]) continue;
      this.json.clearCache(kind);
      this.privateJson?.clearCache(kind);
      this.personalJson()?.clearCache(kind);
    }
    this.seenMarks = marks;
  }

  private staleKinds(marks: IndexMarks): EntityKind[] {
    const all = [...ENTITY_KINDS];
    if (this.readState("base_mark") !== marks.base) return all;
    if (this.db.prepare("SELECT 1 AS x FROM search LIMIT 1").get() === undefined) return all;
    const stored = this.readKindMarks();
    const stale = new Set(all.filter((kind) => stored[kind] !== marks.kinds[kind]));
    // A decision's search text carries its components' names.
    if (stale.has("components")) stale.add("decisions");
    // A thought is open again when the decision that settled it was thrown away.
    if (stale.has("decisions")) stale.add("thoughts");
    // Symbols are most of the rows: replacing them one by one costs more than starting over.
    return stale.has("symbols") ? all : all.filter((kind) => stale.has(kind));
  }

  /** Why an answer from the code graph would be empty or out of date (core/graphStatus.ts). */
  graphMissing(): string | null {
    return graphMissing(this.paths.root);
  }

  // ---- write path ---------------------------------------------------------

  /** Rebuild the entire SQLite index + FTS from the JSON source of truth. */
  reindex(): { counts: Record<string, number> } {
    this.leaveMemoryIndex();
    if (this.standIn) this.close();
    return this.whenFree(() => {
      const counts = withIndexLock(this.db, () => this.rebuildKinds([...ENTITY_KINDS], this.indexMarks()), this.lockWaitMs);
      // Reconcile embeddings AFTER the FTS rebuild (model-free): drop vectors whose
      // source doc vanished or whose text changed. Embeddings are NOT in RESET_SQL,
      // so this is what keeps them coherent across the many reindex() call sites.
      this.pruneStaleEmbeddings();
      return { counts };
    }, () => ({ counts: Object.fromEntries(ENTITY_KINDS.map((kind) => [kind, this.allRecs(kind).length])) }));
  }

  /** Replace the rows of `kinds` inside the caller's transaction and store `marks`. */
  private rebuildKinds(kinds: readonly EntityKind[], marks: IndexMarks): Record<string, number> {
    // The index holds records as they are saved, whatever is being read around it.
    const renamed = this.renamed;
    this.renamed = null;
    try { return this.fillKinds(kinds, marks); } finally { this.renamed = renamed; }
  }

  private fillKinds(kinds: readonly EntityKind[], marks: IndexMarks): Record<string, number> {
    const db = this.db;
    const counts: Record<string, number> = {};
    const doing = new Set<EntityKind>(kinds);
    if (kinds.length === ENTITY_KINDS.length) db.exec(RESET_SQL);
    else {
      const drop = db.prepare(`DELETE FROM search WHERE kind = ?`);
      for (const kind of kinds) {
        for (const table of KIND_TABLES[kind] ?? []) db.exec(`DELETE FROM ${table}`);
        drop.run(kind);
      }
    }
    this.writeIndexedStamp(marks.source);
    this.writeState("base_mark", marks.base);
    this.writeState("kind_marks", JSON.stringify(marks.kinds));
    // Prepare the FTS insert ONCE (after RESET created the table), not per row.
    const insFts = db.prepare(`INSERT INTO search (ref, kind, title, body) VALUES (?,?,?,?)`);
    const fts = (ref: string, kind: string, title: string, body: string): void => {
      insFts.run(ref, kind, title, body ?? "");
    };

    if (doing.has("components")) {
      const comps = this.allRecs("components");
      const insComp = db.prepare(
        `INSERT INTO components VALUES (@id,@kind,@name,@responsibility,@paths,@status,@owners,@fragility,@ps,@pc,@pe,@created_at,@updated_at)`,
      );
      for (const c of comps) {
        insComp.run({
          id: c.id, kind: c.kind, name: c.name, responsibility: c.responsibility,
          paths: JSON.stringify(c.paths), status: c.status, owners: JSON.stringify(c.owners),
          fragility: c.fragility, ps: c.provenance.source, pc: c.provenance.confidence,
          pe: JSON.stringify(c.provenance.evidence), created_at: c.created_at, updated_at: c.updated_at,
        });
        fts(c.id, "components", c.name, `${c.responsibility} ${c.paths.join(" ")}`);
      }
      counts.components = comps.length;
    }

    if (doing.has("resources")) {
      const resources = this.allRecs("resources");
      const insResource = db.prepare(
        `INSERT INTO resources VALUES (@id,@schema,@kind,@name,@scope,@locator,@lifecycle,@criticality,@contract_version,@currentness,@metadata,@ps,@pc,@pe,@created_at,@updated_at)`,
      );
      for (const resource of resources) {
        insResource.run({
          id: resource.id, schema: resource.schema, kind: resource.kind, name: resource.name,
          scope: JSON.stringify(resource.scope), locator: resource.locator, lifecycle: resource.lifecycle,
          criticality: resource.criticality ?? null, contract_version: resource.contract_version ?? null,
          currentness: JSON.stringify(resource.currentness), metadata: JSON.stringify(resource.metadata),
          ps: resource.provenance.source, pc: resource.provenance.confidence,
          pe: JSON.stringify(resource.provenance.evidence), created_at: resource.created_at, updated_at: resource.updated_at,
        });
        fts(resource.id, "resources", resource.name,
          `${resource.kind} ${resource.scope.join(" ")} ${resource.locator ?? ""} ${resource.lifecycle} ${resource.contract_version ?? ""}`);
      }
      counts.resources = resources.length;
    }

    if (doing.has("edges")) {
      let count = 0;
      const insEdge = db.prepare(`INSERT INTO edges VALUES (@id,@from,@to,@type,@reason,@strength,@ps,@pc,@pe)`);
      const insResourceRelationship = db.prepare(
        `INSERT INTO resource_relationships VALUES (@id,@schema,@from,@to,@type,@reason,@strength,@currentness,@environment,@criticality,@contract_version,@metadata,@ps,@pc,@pe)`,
      );
      this.eachRec("edges", (e) => {
        count++;
        insEdge.run({ id: e.id, from: e.from, to: e.to, type: e.type, reason: e.reason, strength: e.strength,
          ps: e.provenance.source, pc: e.provenance.confidence, pe: JSON.stringify(e.provenance.evidence) });
        if (e.schema === "hunch.resource-relationship/1") {
          insResourceRelationship.run({
            id: e.id, schema: e.schema, from: e.from, to: e.to, type: e.type, reason: e.reason,
            strength: e.strength, currentness: JSON.stringify(e.currentness), environment: e.environment,
            criticality: e.criticality ?? null, contract_version: e.contract_version ?? null,
            metadata: JSON.stringify(e.metadata), ps: e.provenance.source, pc: e.provenance.confidence,
            pe: JSON.stringify(e.provenance.evidence),
          });
        }
      }, () => { count = 0; db.exec("DELETE FROM edges; DELETE FROM resource_relationships"); });
      counts.edges = count;
    }

    if (doing.has("symbols")) {
      let count = 0;
      const insSym = db.prepare(
        `INSERT INTO symbols VALUES (@id,@file,@name,@kind,@sh,@calls,@called_by,@loc,@churn,@bug,@fanin,@fanout,@last)`,
      );
      this.eachRec("symbols", (s) => {
        count++;
        insSym.run({ id: s.id, file: s.file, name: s.name, kind: s.kind, sh: s.signature_hash,
          calls: JSON.stringify(s.calls), called_by: JSON.stringify(s.called_by),
          loc: s.metrics.loc, churn: s.metrics.churn_90d, bug: s.metrics.bug_count,
          fanin: s.metrics.fan_in, fanout: s.metrics.fan_out, last: s.last_changed });
        fts(s.id, "symbols", `${s.name} (${s.kind})`, s.file);
      }, () => { count = 0; db.exec("DELETE FROM symbols; DELETE FROM search WHERE kind = 'symbols'"); });
      counts.symbols = count;
    }

    if (doing.has("decisions")) {
      const compNames = new Map(this.allRecs("components").map((c) => [c.id, c.name]));
      const decs = this.allRecs("decisions");
      const insDec = db.prepare(
        `INSERT INTO decisions VALUES (@id,@title,@status,@context,@decision,@cons,@alts,@rc,@rf,@sup,@cbb,@commit,@ps,@pc,@pe,@date)`,
      );
      for (const d of decs) {
        insDec.run({ id: d.id, title: d.title, status: d.status, context: d.context, decision: d.decision,
          cons: JSON.stringify(d.consequences), alts: JSON.stringify(d.alternatives_rejected),
          rc: JSON.stringify(d.related_components), rf: JSON.stringify(d.related_files),
          sup: d.supersedes, cbb: d.caused_by_bug, commit: d.commit,
          ps: d.provenance.source, pc: d.provenance.confidence, pe: JSON.stringify(d.provenance.evidence), date: d.date });
        fts(d.id, "decisions", d.title, decisionSearchBody(d, compNames));
      }
      counts.decisions = decs.length;
    }

    if (doing.has("bugs")) {
      const bugs = this.allRecs("bugs");
      const insBug = db.prepare(
        `INSERT INTO bugs VALUES (@id,@title,@symptom,@rc,@sev,@status,@af,@as,@lin,@ps,@pc,@pe)`,
      );
      for (const b of bugs) {
        insBug.run({ id: b.id, title: b.title, symptom: b.symptom, rc: b.root_cause, sev: b.severity, status: b.status,
          af: JSON.stringify(b.affected_files), as: JSON.stringify(b.affected_symbols), lin: JSON.stringify(b.lineage),
          ps: b.provenance.source, pc: b.provenance.confidence, pe: JSON.stringify(b.provenance.evidence) });
        if (isReadBug(b)) fts(b.id, "bugs", b.title, bugSearchBody(b));
      }
      counts.bugs = bugs.length;
    }

    if (doing.has("constraints")) {
      const cons = this.allRecs("constraints");
      const insCon = db.prepare(
        `INSERT INTO constraints VALUES (@id,@type,@statement,@scope,@sev,@enf,@rat,@sd,@viol,@ps,@pc,@pe)`,
      );
      for (const c of cons) {
        insCon.run({ id: c.id, type: c.type, statement: c.statement, scope: JSON.stringify(c.scope),
          sev: c.severity, enf: c.enforcement, rat: c.rationale, sd: c.source_decision, viol: JSON.stringify(c.violations),
          ps: c.provenance.source, pc: c.provenance.confidence, pe: JSON.stringify(c.provenance.evidence) });
        fts(c.id, "constraints", c.statement, `${c.rationale} ${c.english ? `${c.english} ` : ""}${c.scope.join(" ")}`);
      }
      counts.constraints = cons.length;
    }

    if (doing.has("runbooks")) {
      // Runbooks (roadmap #5): advisory "how" records — no dedicated SQL table, they
      // ride the unified `search` FTS so they retrieve through the same FTS+graph path.
      const runbooks = this.allRecs("runbooks");
      for (const r of runbooks) {
        fts(r.id, "runbooks", r.task, `${r.trigger.join(" ")} ${r.steps.join(" ")} ${r.gotchas.join(" ")} ${r.outcome} ${r.files.join(" ")}`);
      }
      counts.runbooks = runbooks.length;
    }

    if (doing.has("findings")) {
      // Findings (observations — audited, no diff): advisory records, same
      // FTS-only ride as runbooks (dec_d32af7b821) — no dedicated SQL table.
      const fnds = this.allRecs("findings");
      for (const f of fnds) {
        fts(f.id, "findings", f.title,
          `${f.observation} ${f.evidence.join(" ")} ${f.affected_files.join(" ")} ${f.affected_symbols.join(" ")} ${f.triage}`);
      }
      counts.findings = fnds.length;
    }

    if (doing.has("thoughts")) {
      // Searchable for as long as it exists; the title says what it is wherever a hit is shown.
      const thoughts = this.allRecs("thoughts");
      // The state of the question, not of one person's entry: a teammate may have settled it.
      const stateOf = new Map(threadsOf(withoutUndone(thoughts, (id) => this.wasDiscarded(id))).flatMap((thread) => thread.entries.map((e) => [e.id, thread.state] as const)));
      for (const t of thoughts) {
        fts(t.id, "thoughts", `${UNDECIDED_TITLE[stateOf.get(t.id) ?? t.state]}: ${t.question}`,
          `${t.considering} ${t.leaning ?? ""} ${t.ruled_out.map((r) => `${r.option} ${r.reason}`).join(" ")} ${t.files.join(" ")} ${t.who} ${t.settled_by ?? ""}`);
      }
      counts.thoughts = thoughts.length;
    }

    if (doing.has("tasks")) {
      // Tasks (finished agent work as graph memory): same FTS-only ride. Title +
      // the lesson/save/application record ids and touched files, so "what did
      // an agent do around X" and a record id both hit.
      const tasks = this.allRecs("tasks");
      for (const t of tasks) fts(t.id, "tasks", t.title, taskSearchBody(t));
      counts.tasks = tasks.length;
    }

    // nuryel.state/1 kinds (receipts, commitments, derived, entities, relationships):
    // advisory records on the same FTS-only ride as runbooks/findings — no dedicated
    // SQL table. kind = the store kind; title = the subject key; body = the human words
    // + actor/owner + status label (stateSearchDoc), so a subject id and a phrase both
    // hit. History (superseded/done/failed/retired) is indexed too and demoted at
    // query time (demoteHistoricalState / priorMeta), never dropped.
    for (const kind of STATE_KINDS) {
      if (!doing.has(kind)) continue;
      const records = this.allRecs(kind) as StateRecord[];
      for (const record of records) {
        const doc = stateSearchDoc(kind, record);
        fts((record as { id: string }).id, kind, doc.title, doc.body);
      }
      counts[kind] = records.length;
    }
    return counts;
  }

  /** Refresh the derived index for ONE task record after it was written.
   *
   *  Tasks are FTS-only (no SQL table), so the record's `search` row is its whole
   *  derived state: replacing that row leaves the index exactly as reindex() would,
   *  without re-reading and re-validating every other kind. The Stop hook writes one
   *  task record per finished prompt; a full rebuild there was most of its latency.
   *  An index that was never built (empty `search`) still gets the full rebuild.
   *
   *  The full rebuild used to be also where JSON changed by ANOTHER process (a team
   *  pull, a branch switch, a teammate's capture) reached the index between turns.
   *  `sourceBefore` is sourceStamp() taken just before the caller wrote this task:
   *  when it differs from the stamp the index was built from, something besides this
   *  write moved the sources, and every kind that moved is refreshed. */
  reindexTask(id: string, sourceBefore?: string): void {
    this.whenFree(() => this.writeTaskRow(id, sourceBefore), () => undefined);
  }

  private writeTaskRow(id: string, sourceBefore?: string): void {
    const db = this.db;
    // Taken after the caller's write and before the reads below. The caller's write
    // may move only a tasks directory; any other segment moving since `sourceBefore`
    // (a pull landing mid-write) means something this row does not carry changed.
    const marks = this.indexMarks();
    const sourceAfter = marks.source;
    if (db.prepare(`SELECT 1 AS x FROM search LIMIT 1`).get() === undefined
      || sourceBefore === undefined
      || this.readIndexedStamp() !== sourceBefore
      || !onlyTasksMoved(sourceBefore, sourceAfter)) {
      this.reindexIfMoved();
      return;
    }
    const priv = this.suppressPrivate ? undefined : this.getPrivateRec("tasks", id);
    const rec = (priv ?? this.json.get("tasks", id)) as TaskRecord | undefined;
    withTx(db, () => {
      db.prepare(`DELETE FROM search WHERE ref = ? AND kind = 'tasks'`).run(id);
      if (!rec) {
        db.prepare(`DELETE FROM embeddings WHERE ref = ?`).run(id);
        return;
      }
      const body = taskSearchBody(rec);
      db.prepare(`INSERT INTO search (ref, kind, title, body) VALUES (?,?,?,?)`).run(rec.id, "tasks", rec.title, body);
      // Same rule as pruneStaleEmbeddings, for this one doc: a vector survives only
      // while its text is unchanged.
      db.prepare(`DELETE FROM embeddings WHERE ref = ? AND doc_hash <> ?`).run(rec.id, embedHash(rec.title, body));
      // The index now reflects the sources as of `sourceAfter`. A write landing after
      // it leaves the stored stamp behind the sources, so the next refresh rebuilds.
      this.writeIndexedStamp(sourceAfter);
      this.writeState("kind_marks", JSON.stringify({ ...this.readKindMarks(), tasks: marks.kinds.tasks }));
    });
  }

  private readState(key: string): string | undefined {
    const row = this.db.prepare(`SELECT value FROM index_state WHERE key = ?`).get(key) as { value?: unknown } | undefined;
    return typeof row?.value === "string" ? row.value : undefined;
  }

  private writeState(key: string, value: string): void {
    this.db.prepare(`INSERT OR REPLACE INTO index_state (key, value) VALUES (?, ?)`).run(key, value);
  }

  private readKindMarks(): Record<string, string> {
    try { return JSON.parse(this.readState("kind_marks") ?? "{}") as Record<string, string>; } catch { return {}; }
  }

  private readIndexedStamp(): string | undefined {
    return this.readState("source_stamp");
  }

  private writeIndexedStamp(stamp: string): void {
    this.writeState("source_stamp", stamp);
  }

  // ---- read path ----------------------------------------------------------

  /** FTS5 ranked search — the RAW bm25 primitive, no priors. Callers wanting
   *  relevance ordering (liveness/provenance/recency + topic-chain promotion)
   *  go through hybridSearch/searchScoped, where rerankByPriors applies.
   *  Falls back to LIKE if the query has no FTS-tokenizable terms. */
  search(query: string, limit = 12, allowedIds?: readonly string[]): SearchHit[] {
    const match = this.ftsMatch(query);
    // No FTS-tokenizable terms (e.g. a CJK-only query) — degrade to LIKE rather
    // than silently returning nothing (the documented fallback).
    if (!match) return this.likeSearch(query, limit, undefined, allowedIds);
    try {
      const rows = this.db.prepare(
        `SELECT ref, kind, title, snippet(search, 3, '[', ']', '…', 12) AS snip, bm25(search) AS score
         FROM search WHERE search MATCH ? ${allowedIds ? 'AND ref IN (SELECT value FROM json_each(?))' : ''} ORDER BY score LIMIT ?`,
      ).all(...(allowedIds ? [match, JSON.stringify(allowedIds), limit] : [match, limit])) as Array<{ ref: string; kind: string; title: string; snip: string; score: number }>;
      return this.demoteHistoricalState(rows.map((r) => ({ ref: r.ref, kind: r.kind, title: r.title, snippet: r.snip, score: r.score })));
    } catch {
      // Malformed FTS expression — degrade to a LIKE scan over titles/bodies.
      return this.likeSearch(query, limit, undefined, allowedIds);
    }
  }

  /** The hits for a query without the chance ones. In a small index every word is common, so the
   *  scores can't tell a weak match from a good one: there all of them stay. */
  private related(query: string, limit: number): SearchHit[] {
    const hits = this.search(query, limit);
    const { c } = this.db.prepare(`SELECT count(*) c FROM (SELECT 1 FROM search LIMIT ?)`).get(MIN_SCORED_INDEX) as { c: number };
    if (c < MIN_SCORED_INDEX) return hits;
    const memory = this.relatedMemory(query, limit);
    if (!memory) return relevantHits(hits);
    // Code and state keep their places by score, and the records fill theirs in their own order.
    const rest = relevantHits(hits.filter((h) => !isScoredKind(h.kind)));
    const places = [...rest, ...memory].sort((a, b) => a.score - b.score).map((h) => isScoredKind(h.kind));
    return places.map((isMemory) => (isMemory ? memory : rest).shift()!).slice(0, limit);
  }

  /** Records ranked by how much of the query they answer, not only by how rare a shared word is:
   *  one word out of a whole question is chance. Asked apart from code, whose short titles would
   *  fill the list. Null when there is nothing to weigh (no FTS5, no words). */
  private relatedMemory(query: string, limit: number): SearchHit[] | null {
    const terms = this.queryTerms(query);
    if (!terms.length) return null;
    const kinds = SCORED_KINDS.map((k) => `'${k}'`).join(",");
    try {
      const { n: total } = this.db.prepare(`SELECT count(*) n FROM search WHERE kind IN (${kinds})`).get() as { n: number };
      const uses = this.db.prepare(`SELECT ref FROM search WHERE search MATCH ? AND kind IN (${kinds})`);
      const matched = new Map<string, { weight: number; terms: number }>();
      let asked = 0;
      for (const term of terms) {
        const match = this.matchFor([term]);
        const refs = match ? uses.all(match) as Array<{ ref: string }> : [];
        // Two words, one of them in no record: the other one is what there is to find.
        if (!refs.length && terms.length <= 2) continue;
        const weight = Math.log(1 + (total - refs.length + 0.5) / (refs.length + 0.5));
        asked += weight;
        for (const { ref } of refs) {
          const seen = matched.get(ref) ?? { weight: 0, terms: 0 };
          matched.set(ref, { weight: seen.weight + weight, terms: seen.terms + 1 });
        }
      }
      if (!asked) return [];
      const rows = this.db.prepare(
        `SELECT ref, kind, title, snippet(search, 3, '[', ']', '…', 12) AS snippet, bm25(search) AS score
         FROM search WHERE search MATCH ? AND kind IN (${kinds}) ORDER BY score LIMIT ?`,
      ).all(this.matchFor(terms) ?? '""', Math.max(limit, 50)) as unknown as SearchHit[];
      const scored = rows.map((hit) => ({ hit: { ...hit }, share: (matched.get(hit.ref)?.weight ?? 0) / asked, terms: matched.get(hit.ref)?.terms ?? 0 }))
        .filter((r) => r.terms > 1 || r.share >= 0.5)
        .map((r) => ({ hit: r.hit, answers: r.hit.score * r.share }))
        .sort((a, b) => a.answers - b.answers);
      return scored.filter((r) => r.answers <= scored[0]!.answers * RELEVANCE_FLOOR).map((r) => r.hit);
    } catch {
      return null;
    }
  }

  /** The MATCH expression for a free-text query. */
  private ftsMatch(query: string): string | null {
    return this.matchFor(this.queryTerms(query));
  }

  /** Search words as a tolerant FTS5 MATCH expression, or null for none. */
  private matchFor(terms: readonly string[]): string | null {
    // Quoted, and OR-ed so recall is high. A prefix match is for partial words: on a word of up
    // to three letters it finds a different one ("to" -> token, total).
    const forms = terms.flatMap((term) => isUnspaced(term) ? this.runsWith(term).map((run) => `"${run}"`)
      : isKorean(term) ? [`"${koreanStem(term)}"*`]
      : hebrewForms(term).map((t) => [...t].length > 3 ? `"${t}"*` : `"${t}"`));
    return forms.length ? forms.join(" OR ") : null;
  }

  /** The indexed runs of text a Chinese or Japanese word stands in: without spaces, the index
   *  holds whole phrases as one word. Throws without FTS5, where the caller scans the text itself. */
  private runsWith(word: string): string[] {
    this.db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS temp.search_words USING fts5vocab('main', 'search', 'row')`);
    return (this.db.prepare(`SELECT term FROM temp.search_words WHERE instr(term, ?) ORDER BY doc DESC LIMIT 100`).all(word) as Array<{ term: string }>).map((r) => r.term);
  }

  /** The words of a query to look up. A pasted log has thousands, more than FTS5 takes: the
   *  rarest ones any record uses say what it is about. */
  private queryTerms(query: string): string[] {
    const terms = searchTerms(query);
    if (terms.length <= MAX_SEARCH_TERMS) return terms;
    try {
      const uses = this.db.prepare(`SELECT count(*) c FROM (SELECT 1 FROM search WHERE search MATCH ? LIMIT 1000)`);
      const used = terms.slice(0, MAX_COUNTED_TERMS).map((term) => ({ term, n: (uses.get(this.matchFor([term]) ?? '""') as { c: number }).c })).filter((t) => t.n);
      return used.sort((a, b) => a.n - b.n).slice(0, MAX_SEARCH_TERMS).map((t) => t.term);
    } catch {
      return terms.slice(0, MAX_SEARCH_TERMS);
    }
  }

  /** State-of-record ordering for nuryel.state/1 hits (superseded derived, done/cancelled
   *  commitments, failed receipts, retired entities): indexed and findable, but ranked BELOW
   *  the live record of the same subject. bm25 is negative (lower = better), so a history
   *  hit's score is scaled toward 0 by STATE_HISTORY_SCORE_FACTOR and the pool is re-sorted
   *  STABLY by score — a store with no state history returns the exact SQL order, and a
   *  LIKE-fallback pool (all scores 0) is partitioned live-first in its existing order.
   *  Bounded (a dimmer, not an exclusion) so the previous summary stays reachable one query
   *  away; hybridSearch/rankedSearch additionally apply the liveness prior via priorMeta. */
  private demoteHistoricalState(hits: SearchHit[]): SearchHit[] {
    if (!hits.some((h) => isStateKind(h.kind))) return hits;
    const scored = hits.map((h) => {
      const meta = this.stateMeta(h.ref, h.kind);
      if (!meta || meta.live) return h;
      return { ...h, score: h.score * STATE_HISTORY_SCORE_FACTOR };
    });
    const allZero = scored.every((h) => h.score === 0);
    if (allZero) {
      const live = scored.filter((h) => { const m = this.stateMeta(h.ref, h.kind); return !m || m.live; });
      const history = scored.filter((h) => !live.includes(h));
      return [...live, ...history];
    }
    return scored.sort((a, b) => a.score - b.score);
  }

  /** Liveness + clock for a state hit (null for every non-state kind). */
  private stateMeta(ref: string, kind: string): { live: boolean; label: string; at: string; provenance: string } | null {
    if (!isStateKind(kind)) return null;
    const record = (this.allRecs(kind) as StateRecord[]).find((r) => (r as { id: string }).id === ref);
    if (!record) return null;
    const { live, label } = stateLiveness(kind, record);
    return { live, label, at: stateObservedAt(kind, record), provenance: (record as { provenance: { source: string } }).provenance.source };
  }

  /** The bounded "State" slice for a context brief (hunch_context / `hunch context`): the
   *  current derived summaries, in-force commitments and latest verified receipts whose
   *  subject or text matches `target`. Matching is AND over the target's tokens (every token
   *  must appear, prefix-tolerant) so a file path such as src/store/x.ts never drags in a
   *  summary that merely mentions "store"; an exact subject match always qualifies. Order is
   *  deterministic: score (best first), then observed_at DESC, then id. Caps per kind are
   *  STATE_SLICE_CAPS. A store with no state records returns three empty lists. */
  stateSlice(target: string): StateSlice {
    const empty: StateSlice = { derived: [], commitments: [], receipts: [] };
    const needle = toPosixTarget(target).trim();
    if (!needle) return empty;
    const tokens = needle.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
    const pick = <K extends "derived" | "commitments" | "receipts">(kind: K): StateHit<K>[] => {
      const records = this.allRecs(kind) as StateRecord[];
      if (!records.length) return [];
      const scoreByRef = new Map<string, number>();
      for (const hit of this.stateFts(tokens, kind, Math.max(STATE_SLICE_CAPS[kind] * 8, 24))) scoreByRef.set(hit.ref, hit.score);
      const hits: StateHit<K>[] = [];
      for (const record of records) {
        if (!stateLiveness(kind, record).live) continue;
        const id = (record as { id: string }).id;
        const exact = stateSubject(kind, record) === needle || id === needle;
        let score = scoreByRef.get(id);
        if (score === undefined) {
          if (!exact) continue;
          score = 0;
        } else if (!exact && !allTokensPresent(tokens, stateSearchDoc(kind, record))) {
          continue; // the LIKE fallback is OR-shaped; keep the AND contract on every runtime
        }
        hits.push({ kind, record, score: exact ? Math.min(score, STATE_EXACT_SUBJECT_SCORE) : score });
      }
      return hits.sort(compareStateHits).slice(0, STATE_SLICE_CAPS[kind]);
    };
    return { derived: pick("derived"), commitments: pick("commitments"), receipts: pick("receipts") };
  }

  /** AND-shaped FTS over one state kind (every token required, prefix-tolerant); degrades to
   *  the kind-scoped LIKE scan (OR-shaped — the caller re-checks AND) without FTS5. */
  private stateFts(tokens: string[], kind: StateKind, limit: number): SearchHit[] {
    if (!tokens.length) return [];
    const match = tokens.map((t) => `"${t}"*`).join(" ");
    try {
      const rows = this.db.prepare(
        `SELECT ref, kind, title, '' AS snip, bm25(search) AS score
         FROM search WHERE search MATCH ? AND kind = ? ORDER BY score, ref LIMIT ?`,
      ).all(match, kind, limit) as Array<{ ref: string; kind: string; title: string; snip: string; score: number }>;
      return rows.map((r) => ({ ref: r.ref, kind: r.kind, title: r.title, snippet: r.snip, score: r.score }));
    } catch {
      return this.likeSearch(tokens.join(" "), limit, kind);
    }
  }

  /** Portable bounded fallback over titles/bodies. Each natural-language token
   * is an OR candidate, mirroring the high-recall FTS query closely enough for
   * runtimes whose SQLite build omits the optional FTS5 module.
   *
   * `_` is BOTH a LIKE single-character wildcard and the dominant character in this
   * codebase's identifiers (dec_/con_/bug_ ids, snake_case symbols). The old code
   * STRIPPED it, so a search for `hunch_record_decision` looked for the literal
   * `hunchrecorddecision` and matched nothing — on precisely the runtimes with no FTS5,
   * where this fallback is the only search there is. Escaping keeps the term literal;
   * leaving `_` unescaped would silently over-match instead. */
  private likeSearch(query: string, limit: number, kind?: string, allowedIds?: readonly string[]): SearchHit[] {
    const terms = (query.toLowerCase().match(/[\p{L}\p{N}_]+/gu)?.flatMap((term) => (isUnspaced(term) ? unspacedWords(term) : [term]))
      ?? [query.toLowerCase().trim()].filter(Boolean)).slice(0, 32);
    if (!terms.length) return [];
    const predicates = terms.map(() => `(lower(title) LIKE ? ESCAPE '\\' OR lower(body) LIKE ? ESCAPE '\\')`).join(" OR ");
    const likes = terms.flatMap((term) => {
      const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
      return [like, like];
    });
    const where = (kind ? `kind = ? AND (${predicates})` : `(${predicates})`) + (allowedIds ? " AND ref IN (SELECT value FROM json_each(?))" : "");
    // Ordered so a TRUNCATING limit drops the least relevant row rather than an
    // arbitrary one: a title hit outranks a body-only hit, then shortest title
    // (a constraint's one-line statement beats a long decision body that merely
    // mentions the term), then id for determinism. Without this, `LIMIT` returned
    // rowid order and could drop the constraint a caller was checking for.
    const titleLikes = terms.map(() => `lower(title) LIKE ? ESCAPE '\\'`).join(" OR ");
    const titleParams = terms.map((term) => `%${term.replace(/[\\%_]/g, "\\$&")}%`);
    const rows = this.db.prepare(
      `SELECT ref, kind, title, substr(body,1,120) AS snip FROM search
       WHERE ${where}
       ORDER BY CASE WHEN ${titleLikes} THEN 0 ELSE 1 END, length(title), ref
       LIMIT ?`,
    ).all(...[...(kind ? [kind] : []), ...likes, ...(allowedIds ? [JSON.stringify(allowedIds)] : []), ...titleParams, limit]) as Array<{ ref: string; kind: string; title: string; snip: string }>;
    return this.demoteHistoricalState(rows.map((r) => ({ ref: r.ref, kind: r.kind, title: r.title, snippet: r.snip, score: 0 })));
  }

  // ---- semantic search (opt-in embeddings) --------------------------------

  /** The exact (ref, kind, title, body) docs that feed FTS — and thus embeddings.
   *  A single source so FTS, the doc_hash, and the stored vectors never disagree. */
  private searchDocs(): Array<{ ref: string; kind: string; title: string; body: string }> {
    return this.db.prepare(`SELECT ref, kind, title, body FROM search`).all() as Array<{
      ref: string; kind: string; title: string; body: string;
    }>;
  }

  /** Delete embedding rows whose source doc was removed or whose text changed
   *  (doc_hash mismatch). Model-free and cheap; run at the end of every reindex()
   *  so vectors track the JSON truth without ever being reset. Returns the count. */
  pruneStaleEmbeddings(): number {
    // Lean-install fast path: no vectors → nothing to reconcile. This runs at the
    // end of EVERY reindex() (a hot path), so skip the full doc scan + per-doc hash
    // unless embeddings actually exist.
    if ((this.db.prepare(`SELECT count(*) c FROM embeddings`).get() as { c: number }).c === 0) return 0;
    const live = new Map<string, string>(); // ref -> current doc_hash
    for (const d of this.searchDocs()) live.set(d.ref, embedHash(d.title, d.body));
    const rows = this.db.prepare(`SELECT ref, doc_hash FROM embeddings`).all() as Array<{ ref: string; doc_hash: string }>;
    const del = this.db.prepare(`DELETE FROM embeddings WHERE ref = ?`);
    let pruned = 0;
    withTx(this.db, () => {
      for (const r of rows) if (live.get(r.ref) !== r.doc_hash) { del.run(r.ref); pruned++; }
    });
    return pruned;
  }

  /** Embedding coverage for a model: up-to-date vectors vs total docs (doctor). */
  embeddingStats(model: string): { embedded: number; total: number } {
    const total = (this.db.prepare(`SELECT count(*) c FROM search`).get() as { c: number }).c;
    const embedded = (this.db.prepare(`SELECT count(*) c FROM embeddings WHERE model = ?`).get(model) as { c: number }).c;
    return { embedded, total };
  }

  /** The SINGLE gate for "can semantic search run right now": an embedder exists and
   *  it has at least one stored vector. Used by both hybridSearch and the CLI so the
   *  definition can't drift between them. */
  semanticReady(embedder: Embedder | null): embedder is Embedder {
    return !!embedder && (this.db.prepare(`SELECT count(*) c FROM embeddings WHERE model = ?`).get(embedder.id) as { c: number }).c > 0;
  }

  /** Generate/refresh embeddings for every doc missing an up-to-date vector for
   *  this embedder's model. Batched + flushed per batch so a Ctrl-C leaves a
   *  coherent partial index that a re-run resumes. Assumes reindex() ran first. */
  async embedAll(
    embedder: Embedder,
    opts: { batch?: number; onProgress?: (done: number, total: number) => void } = {},
  ): Promise<{ embedded: number; skipped: number; total: number }> {
    const model = embedder.id;
    const current = new Map<string, string>(); // ref -> stored doc_hash for this model
    for (const r of this.db.prepare(`SELECT ref, doc_hash FROM embeddings WHERE model = ?`).all(model) as Array<{ ref: string; doc_hash: string }>) {
      current.set(r.ref, r.doc_hash);
    }
    const docs = this.searchDocs().map((d) => ({ ...d, hash: embedHash(d.title, d.body) }));
    const todo = docs.filter((d) => current.get(d.ref) !== d.hash);
    const ins = this.db.prepare(`INSERT OR REPLACE INTO embeddings (ref, kind, model, dim, doc_hash, vec) VALUES (?,?,?,?,?,?)`);
    const batchSize = opts.batch ?? 32;
    let embedded = 0; // ACTUAL rows written (a batch may yield fewer vectors than docs)
    let attempted = 0;
    for (let i = 0; i < todo.length; i += batchSize) {
      const slice = todo.slice(i, i + batchSize);
      const vecs = await embedder.embed(slice.map((d) => `${d.title}\n${d.body}`));
      withTx(this.db, () => {
        slice.forEach((d, j) => {
          const v = vecs[j];
          if (v) { ins.run(d.ref, d.kind, model, embedder.dim, d.hash, vecToBlob(v)); embedded++; }
        });
      });
      attempted += slice.length;
      opts.onProgress?.(attempted, todo.length);
    }
    return { embedded, skipped: docs.length - todo.length, total: docs.length };
  }

  /** Post-fusion rerank by graph PRIORS (dec_25e277f479): relevance ordering, not
   *  just reachability. Trust weight w = provenance × recency: provenance 1.0 / 0.9 /
   *  0.85 / 0.75 for human_confirmed / agent_recorded / llm_draft / extracted-inferred,
   *  recency 0.7 + 0.3·½^(age/90d), and proven anchored-file staleness 0.8. Liveness
   *  (superseded/retired/rejected) is a separate DEAD_PRIOR_SHIFT, and a superseded
   *  decision always lands just below its live successor. Every factor is ranking-only.
   *  Runbook trigger phrases matching the query boost ×1.5 (exact intent beats
   *  keyword luck). Structural refs (symbols/components/edges) stay neutral.
   *
   *  The prior is applied as a BOUNDED POSITIONAL SHIFT, not as a multiplier on a
   *  rank-derived score. That is deliberate and load-bearing. The old form —
   *  `1/(60+i) × w`, sorted descending, sliced to `limit` — could not keep the
   *  "dims, never disappears" promise it made: across a fused pool of 24 the
   *  positional term spans only 1/60…1/83 (a 0.72 ratio) while w spans 0.48…1.0 on
   *  this repo's own records, so the prior was WIDER than the entire pool's
   *  positional spread and simply overrode fusion. Worse, `priorMeta` returns null
   *  for structural refs, which left them at w = 1 — a ceiling above what any record
   *  that is not both human_confirmed and brand-new can reach. Measured over this
   *  repo's 152 committed decisions with the rest of the pool structural (symbols are
   *  ~91% of the corpus): 38% of decisions were dropped from the top-12 even when
   *  they were the #1 fused hit, and 88% from fused rank 8. Both retrieval layers
   *  ranked the record first and the rerank alone threw it away.
   *
   *  A shift of at most ±MAX_PRIOR_SHIFT positions (+DEAD_PRIOR_SHIFT for history)
   *  restores the intended semantics:
   *  a stale or low-provenance record visibly dims, an exact runbook-trigger match
   *  visibly promotes, and neither can leapfrog the whole pool. Same measurement
   *  after: 0% of live records evicted from fused ranks 0–8 (a dead record is meant to
   *  sink; only from fused #0/#1 is it guaranteed to stay on an 8-hit page).
   *  Deterministic; ties keep fused order. */
  private rerankByPriors(hits: SearchHit[], limit: number, query?: string, freshnessRoot = this.paths.root): SearchHit[] {
    if (!hits.length) return hits; // a SINGLE hit still runs — topic-chain promotion must fire for the lone stale match
    const now = Date.now();
    const q = query?.toLowerCase();
    const decisionsById = new Map(this.told(this.allRecs("decisions")).map((decision) => [decision.id, decision]));
    // Successor promotion: for every superseded decision in the pool whose live
    // successor (its topic's current decision, or the open end of its superseded_by
    // chain) is NOT already in the pool, inject the successor — the reader asked about
    // the subject, and the graph's one live answer must be reachable even when only
    // history matches lexically. Where it lands is settled after scoring, below.
    const present = new Set(hits.map((h) => h.ref));
    const pool = hits.map((h, i) => ({ h, pos: i }));
    const successorOf = new Map<string, string>(); // superseded ref -> live successor ref
    for (const h of hits) {
      if (h.kind !== "decisions") continue;
      const d = decisionsById.get(h.ref);
      if (!d || !(d.status === "superseded" || d.superseded_by)) continue;
      const succ = liveSuccessor(d, decisionsById, [...decisionsById.values()]);
      const cur = succ?.decision;
      if (!succ || !cur || cur.id === h.ref) continue;
      successorOf.set(h.ref, cur.id);
      if (present.has(cur.id)) continue;
      present.add(cur.id);
      pool.push({
        h: { ref: cur.id, kind: "decisions", title: cur.title, snippet: succ.via === "topic" ? `current for topic "${d.topic}" (supersedes ${h.ref})` : `live end of the supersede chain from ${h.ref}`, score: h.score },
        pos: Infinity, // it matched nothing itself: placed only by its predecessor, below
      });
    }
    const staleDecisionIds = this.staleDecisionIds(
      pool.filter(({ h }) => h.kind === "decisions")
        .map(({ h }) => decisionsById.get(h.ref))
        .filter((decision): decision is Decision => !!decision),
      freshnessRoot,
    );
    const scored = pool.map(({ h, pos }) => {
      const m = this.priorMeta(h.ref, h.kind, decisionsById);
      let w = 1;
      if (m) {
        // agent_recorded sits BETWEEN human_confirmed and llm_draft. It is testimony —
        // a human directed the capture but did not countersign it through /capture — so
        // it must not carry human authority (strict/veto gates key on human_confirmed).
        // But it is a deliberate, human-prompted write, and the unlabelled tier (0.75)
        // is for extracted/inferred machine output. Without this it fell to 0.75 and
        // ranked BELOW an llm_draft the model produced unprompted, which inverts what
        // the authorship stamp is trying to express.
        w *= m.provenance.includes("human_confirmed") ? 1
          : m.provenance.includes("agent_recorded") ? 0.9
            : m.provenance.includes("llm_draft") ? 0.85
              : 0.75;
        if (m.at) {
          const ageDays = Math.max(0, now - Date.parse(m.at)) / 86400000;
          if (Number.isFinite(ageDays)) w *= 0.7 + 0.3 * Math.pow(0.5, ageDays / 90);
        }
        // File-change staleness is a bounded relevance signal only. It cannot retire,
        // withhold, supersede, or weaken a decision's enforcement authority.
        if (h.kind === "decisions" && staleDecisionIds.has(h.ref)) w *= STALE_DECISION_PRIOR_WEIGHT;
        if (q && m.triggers?.some((tr) => q.includes(tr) || tr.includes(q))) w *= 1.5;
      }
      // w > 1 (a trigger match) shifts UP, w < 1 shifts DOWN, both clamped. A dead record
      // (superseded/retired/rejected) takes the full bound PLUS DEAD_PRIOR_SHIFT: folded
      // into w, liveness was a no-op exactly where it mattered — an old or non-human
      // live record already reaches the clamp on provenance × recency, so its superseded
      // twin landed at the same position and fused order alone decided which one
      // answered "what is the rule now". Never below the bound, so a dead memory record
      // cannot leapfrog any live memory record that fused ahead of it.
      const shift = m?.dead ? MAX_PRIOR_SHIFT + DEAD_PRIOR_SHIFT
        : Math.max(-MAX_PRIOR_SHIFT, Math.min(MAX_PRIOR_SHIFT, (1 - w) * PRIOR_SHIFT_SCALE));
      // Recorded intent outranks code that merely shares the query's vocabulary. Applied
      // OUTSIDE the clamp above: that bound keeps the trust dimmer from becoming the sort
      // key, whereas this is a kind-level tie-break between two different answer types.
      const memory = MEMORY_KINDS.has(h.kind) ? -MEMORY_PRIOR_SHIFT : 0;
      return { h, fused: pos, shift, memory, dead: !!m?.dead, pos: pos + shift + memory };
    });
    // A superseded decision never outranks its own live successor, whatever the
    // provenance tiers or fused order (dec_e622668785: promotion ADDS the current truth
    // above the stale hit, never erases the trail). The successor takes the
    // predecessor's FUSED rank weighed by its OWN trust — the query matched the subject
    // there — bounded on both sides: never above a live record that fused ahead of the
    // predecessor (it does not borrow a match it never made), always above the
    // predecessor itself. The floor is taken in memory-neutral space: the kind-level
    // memory shift is not part of the match, and mixing it in let one code symbol fused
    // ahead (shift 0 vs memory's −16) pin the successor to just above its dead
    // predecessor, behind code and behind live records the predecessor outranked. Dead
    // records never raise the floor — a closed record does not shield the live answer.
    // The bounds cannot cross: a live record fused ahead sits at most at (f − 1) + MAX,
    // below the predecessor's f + MAX + DEAD − 0.5.
    const at = new Map(scored.map((x) => [x.h.ref, x]));
    for (const [oldRef, curRef] of successorOf) {
      const prev = at.get(oldRef), cur = at.get(curRef);
      if (!prev || !cur) continue;
      let floor = -Infinity;
      for (const x of scored) if (x !== cur && !x.dead && x.fused < prev.fused) floor = Math.max(floor, x.pos - x.memory);
      cur.pos = Math.min(cur.pos, Math.max(prev.fused + cur.shift - 0.5, floor + 0.25) + cur.memory, prev.pos - 0.5);
    }
    scored.sort((a, b) => a.pos - b.pos);
    return toldTitles(scored.slice(0, limit).map(({ h }) => h), decisionsById);
  }

  /**
   * Score only freshness that the existing graph clocks can prove: an anchored path changed after
   * `provenance.last_verified`. One bounded Git pass fills a HEAD-keyed cache for newly encountered
   * scopes; repeated MCP/CLI queries perform no history walk until HEAD changes.
   */
  private staleDecisionIds(decisions: readonly Decision[], freshnessRoot: string): Set<string> {
    const root = resolve(freshnessRoot);
    const head = isolatedHeadSha(root);
    if (!head) return new Set();
    if (root !== this.decisionFreshnessRoot || head !== this.decisionFreshnessHead) {
      this.decisionFreshnessRoot = root;
      this.decisionFreshnessHead = head;
      this.decisionFreshnessScopes.clear();
      this.decisionFreshnessChanges.clear();
    }
    const eligible = new Map<string, { verifiedAt: number; scopes: string[] }>();
    let scopeCount = 0;
    for (const decision of decisions) {
      const verifiedAt = Date.parse(decision.provenance.last_verified ?? "");
      if (!Number.isFinite(verifiedAt)) continue;
      const scopes = [...new Set(decision.related_files.map(safeRepoScope).filter(Boolean) as string[])];
      if (scopes.length === 0 || scopeCount + scopes.length > DECISION_FRESHNESS_SCOPE_QUERY_CAP) continue;
      scopeCount += scopes.length;
      eligible.set(decision.id, { verifiedAt, scopes });
    }
    let missing = [...new Set([...eligible.values()].flatMap((candidate) => candidate.scopes))]
      .filter((scope) => !this.decisionFreshnessScopes.has(scope));
    if (missing.length) {
      if (this.decisionFreshnessScopes.size + missing.length > DECISION_FRESHNESS_SCOPE_CACHE_CAP) {
        this.decisionFreshnessScopes.clear();
        this.decisionFreshnessChanges.clear();
        missing = [...new Set([...eligible.values()].flatMap((candidate) => candidate.scopes))];
      }
      const observed = scopedLastChangeDates(missing, root, DECISION_FRESHNESS_PATH_CACHE_CAP);
      if (observed) {
        if (this.decisionFreshnessChanges.size + observed.size > DECISION_FRESHNESS_PATH_CACHE_CAP) {
          this.decisionFreshnessScopes.clear();
          this.decisionFreshnessChanges.clear();
        } else {
          missing.forEach((scope) => this.decisionFreshnessScopes.add(scope));
          observed.forEach((date, path) => {
            const previous = this.decisionFreshnessChanges.get(path);
            if (!previous || Date.parse(date) > Date.parse(previous)) this.decisionFreshnessChanges.set(path, date);
          });
        }
      }
    }
    const stale = new Set<string>();
    for (const [decisionId, candidate] of eligible) {
      if (candidate.scopes.some((scope) => !this.decisionFreshnessScopes.has(scope))) continue;
      for (const [changedPath, changedAt] of this.decisionFreshnessChanges) {
        if (Date.parse(changedAt) <= candidate.verifiedAt) continue;
        if (candidate.scopes.some((scope) => freshnessScopeMatches(changedPath, scope))) {
          stale.add(decisionId);
          break;
        }
      }
    }
    return stale;
  }

  /** Fast relevance ranking for task-phrase context fallback: FTS + bounded graph priors, no model. */
  rankedSearch(query: string, limit = 12, opts: RankedSearchOpts = {}): SearchHit[] {
    return this.rerankByPriors(
      this.related(query, Math.max(limit, 24)),
      limit,
      query,
      opts.freshnessRoot ?? this.paths.root,
    );
  }

  /** The prior-bearing metadata for a hit: liveness, provenance, effective date,
   *  and (runbooks) trigger phrases. null = structural ref, neutral prior. */
  private priorMeta(ref: string, kind: string, told: ReadonlyMap<string, Decision>): { dead: boolean; provenance: string; at?: string; triggers?: string[] } | null {
    if (kind === "decisions") {
      const d = told.get(ref);
      if (!d) return null;
      return {
        dead: d.status === "superseded" || d.status === "rejected" || !!d.superseded_by || !!d.valid_to,
        provenance: d.provenance.source,
        at: d.valid_from ?? d.date,
      };
    }
    if (kind === "runbooks") {
      const r = this.allRecs("runbooks").find((x) => x.id === ref);
      if (!r) return null;
      return { dead: !!r.valid_to, provenance: r.provenance.source, at: r.valid_from ?? r.date, triggers: r.trigger.map((x) => x.toLowerCase()) };
    }
    if (kind === "constraints") {
      const c = this.allRecs("constraints").find((x) => x.id === ref);
      if (!c) return null;
      return { dead: c.status === "retired" || !!c.valid_to, provenance: c.provenance.source, at: c.valid_from };
    }
    if (kind === "bugs") {
      const b = this.allRecs("bugs").find((x) => x.id === ref);
      if (!b) return null;
      // A fixed bug is not "dead" — lineage is the point of keeping it findable.
      return { dead: false, provenance: b.provenance.source };
    }
    // nuryel.state/1 kinds: history (superseded / done / failed / retired) dims exactly like a
    // superseded decision; the record's own clock (computed_at, valid_from, verified_at …)
    // drives recency so the latest summary of a subject outranks last month's.
    const state = this.stateMeta(ref, kind);
    if (state) return { dead: !state.live, provenance: state.provenance, at: state.at || undefined };
    return null;
  }

  /** Hybrid search (hunch_query / `hunch query --semantic`): FTS bm25 fused with
   *  cosine over stored embeddings via Reciprocal Rank Fusion. Degrades to pure
   *  sync FTS (zero added latency) when there's no embedder or no vectors yet, so
   *  the lean install and fallback regressions are unaffected. Pass
   *  `embedder: null` to FORCE FTS-only without auto-selecting. */
  async hybridSearch(query: string, limit = 12, opts: HybridSearchOpts = {}): Promise<SearchHit[]> {
    // Explicit `embedder: null` forces pure FTS-only (no semantic, no graph) — the
    // documented escape hatch and the lean-fallback regression guard.
    if (opts.embedder === null) return toldTitles(this.related(query, limit), new Map(this.told(this.allRecs("decisions")).map((d) => [d.id, d])));
    const embedder = opts.embedder !== undefined ? opts.embedder : await selectEmbedder();
    // graphWeight override lets the eval harness A/B the graph stream (0 = off) on one
    // store without re-loading the module const; defaults to the configured weight.
    const gw = opts.graphWeight ?? RRF_W_GRAPH;

    const fts = this.related(query, Math.max(limit, 50));
    let sem: SearchHit[] = [];
    if (embedder && this.semanticReady(embedder)) {
      try {
        // The semantic leg (query embedding + decode + cosine) is guarded: any failure —
        // model load, a corrupt/dim-mismatched vector — degrades to lexical + graph.
        const [qvec] = await embedder.embed([query]);
        if (qvec) sem = this.cosineRank(qvec, embedder.id, 50);
      } catch { sem = []; }
    }
    // The graph stream is model-free, so it contributes even on a lean (no-embeddings)
    // install. With neither semantic nor graph signal, return pure FTS so the
    // zero-fusion-overhead fast path is preserved.
    const graph = this.graphExpand([...fts, ...sem], {
      maxDepth: boundedWhole(opts.graphDepth, GRAPH_MAX_DEPTH, GRAPH_DEPTH_HARD_MAX),
      nodeCap: boundedWhole(opts.graphNodeCap, GRAPH_NODE_CAP, GRAPH_NODE_HARD_MAX),
      tokenCap: boundedWhole(opts.graphTokenCap, GRAPH_TOKEN_CAP, GRAPH_TOKEN_HARD_MAX),
    }, gw);
    if (!sem.length && !graph.length) return this.rerankByPriors(fts, limit, query, opts.freshnessRoot ?? this.paths.root);
    // Fuse with headroom so the prior rerank can promote from below the cut line.
    return this.rerankByPriors(
      this.rrfFuse(fts, sem, graph, Math.max(limit, 24), gw),
      limit,
      query,
      opts.freshnessRoot ?? this.paths.root,
    );
  }

  /** Runbook-scoped retrieval (roadmap #5): the same FTS+graph(+semantic) fusion,
   *  restricted to the `runbooks` kind — so a "what's the procedure for X" query
   *  competes only with other runbooks, not the whole graph. Measurement showed
   *  whole-corpus retrieval buries terse runbooks (33% recall); scoping + semantic
   *  lifted recall@5 to 83% (dec_1239efae54 follow-up). Pass an embedder for the
   *  semantic leg; omit for keyword+graph. */
  async searchRunbooks(query: string, limit = 5, opts: { embedder?: Embedder | null } = {}): Promise<SearchHit[]> {
    return this.searchScoped(query, "runbooks", limit, opts);
  }

  /** Kind-SCOPED retrieval: FTS + (optional) semantic fused, but the candidate pool is
   *  restricted to one record kind from the START — not over-fetched from a whole-corpus
   *  ranking (whose top-50 cap can bury a terse record before any filter). This is what
   *  lifted runbook recall@5 from 33% → 83% in the measurement (dec_1239efae54 follow-up). */
  async searchScoped(query: string, kind: string, limit = 5, opts: { embedder?: Embedder | null } = {}): Promise<SearchHit[]> {
    const fts = this.scopedFts(query, kind, Math.max(limit, 20));
    const embedder = opts.embedder !== undefined ? opts.embedder : await selectEmbedder();
    let sem: SearchHit[] = [];
    if (embedder && this.semanticReady(embedder)) {
      try {
        const [qvec] = await embedder.embed([query]);
        if (qvec) sem = this.cosineRank(qvec, embedder.id, Math.max(limit, 20), kind);
      } catch { sem = []; }
    }
    if (!sem.length) return this.rerankByPriors(fts, limit, query);
    return this.rerankByPriors(this.rrfFuse(fts, sem, [], Math.max(limit, 20)), limit, query);
  }

  /** FTS bm25 over a single kind (the `kind` column is UNINDEXED, so a plain `=`
   *  constraint composes with MATCH). Empty when the query has no FTS-able terms. */
  private scopedFts(query: string, kind: string, limit: number): SearchHit[] {
    const match = this.ftsMatch(query);
    if (!match) return this.likeSearch(query, limit, kind);
    try {
      const rows = this.db.prepare(
        `SELECT ref, kind, title, snippet(search, 3, '[', ']', '…', 12) AS snip, bm25(search) AS score
         FROM search WHERE search MATCH ? AND kind = ? ORDER BY score LIMIT ?`,
      ).all(match, kind, limit) as Array<{ ref: string; kind: string; title: string; snip: string; score: number }>;
      return this.demoteHistoricalState(rows.map((r) => ({ ref: r.ref, kind: r.kind, title: r.title, snippet: r.snip, score: r.score })));
    } catch {
      return this.likeSearch(query, limit, kind);
    }
  }

  /** Brute-force exact cosine top-n over stored vectors for one model. Vectors are
   *  pre-normalized, so cosine == dot product. Scoped to `dim = qvec.length` so a
   *  row stored at a different dimension (model id reused at a new dim) can never
   *  drive an out-of-bounds BLOB read; any with an unexpected byte length are
   *  skipped defensively rather than crashing the query. */
  private cosineRank(qvec: Float32Array, model: string, n: number, kind?: string): SearchHit[] {
    const dim = qvec.length;
    const rows = this.db.prepare(
      `SELECT ref, kind, vec FROM embeddings WHERE model = ? AND dim = ?${kind ? " AND kind = ?" : ""}`,
    ).all(...(kind ? [model, dim, kind] : [model, dim])) as Array<{ ref: string; kind: string; vec: Uint8Array }>;
    const scored: Array<{ ref: string; kind: string; score: number }> = [];
    for (const r of rows) {
      if (r.vec.byteLength !== dim * 4) continue; // corrupt/legacy row — skip, don't read past it
      const v = blobToVec(r.vec, dim);
      let dot = 0;
      for (let i = 0; i < dim; i++) dot += qvec[i]! * v[i]!;
      scored.push({ ref: r.ref, kind: r.kind, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, n);
    // Hydrate title/snippet for the top-n in ONE query (not a per-row SELECT).
    const meta = new Map<string, { title: string; body: string }>();
    if (top.length) {
      const placeholders = top.map(() => "?").join(",");
      for (const row of this.db.prepare(`SELECT ref, title, body FROM search WHERE ref IN (${placeholders})`).all(...top.map((s) => s.ref)) as Array<{ ref: string; title: string; body: string }>) {
        meta.set(row.ref, { title: row.title, body: row.body });
      }
    }
    return top.map((s) => {
      const m = meta.get(s.ref);
      return { ref: s.ref, kind: s.kind, title: m?.title ?? s.ref, snippet: (m?.body ?? "").slice(0, 120), score: s.score };
    });
  }

  /** Rank-based Reciprocal Rank Fusion of the FTS, semantic, and graph lists. Ranks
   *  (not raw scores) erase the bm25-vs-cosine-vs-graph scale mismatch; a small lexical
   *  weight keeps exact symbol/path matches from being displaced by paraphrase or
   *  neighbor hits. An empty list contributes nothing, so 2-stream behavior is exactly
   *  preserved when graph (or sem) is absent. */
  private rrfFuse(fts: SearchHit[], sem: SearchHit[], graph: SearchHit[], limit: number, graphWeight = RRF_W_GRAPH): SearchHit[] {
    const acc = new Map<string, { hit: SearchHit; score: number }>();
    const add = (list: SearchHit[], weight: number) =>
      list.forEach((hit, i) => {
        const e = acc.get(hit.ref) ?? { hit, score: 0 };
        e.score += weight / (RRF_K + i + 1);
        acc.set(hit.ref, e);
      });
    add(fts, RRF_W_FTS);
    add(sem, RRF_W_SEM);
    add(graph, graphWeight);
    return [...acc.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((e) => ({ ...e.hit, score: e.score }));
  }

  /** Bounded relevance traversal over the dependency graph. Lexical/semantic symbol
   *  and component hits seed a small number of depth layers; support decays per hop
   *  and adds across multiple useful paths. Each frontier and the returned context
   *  obey a hard node cap, while hydration obeys a separate token cap. Only records
   *  present in the indexed symbol/component tables can enter the frontier, so
   *  shared external-package hubs never become context or bridge unrelated symbols. */
  private graphExpand(
    seeds: SearchHit[],
    opts: { maxDepth: number; nodeCap: number; tokenCap: number },
    weight = RRF_W_GRAPH,
  ): SearchHit[] {
    if (weight <= 0 || GRAPH_GAMMA <= 0 || opts.maxDepth <= 0 || opts.nodeCap <= 0 || opts.tokenCap <= 0) return [];
    const seedRefs = new Set(seeds.map((h) => h.ref)); // never re-surface a seed
    let frontier = new Map<string, number>();
    seeds.forEach((hit, rank) => {
      if (!isGraphContextRef(hit.ref)) return;
      frontier.set(hit.ref, (frontier.get(hit.ref) ?? 0) + 1 / (RRF_K + rank + 1));
    });
    if (!frontier.size) return [];

    const nbStmt = this.db.prepare(
      /* sql */ `
      SELECT e."to" AS nb
        FROM edges e
       WHERE e."from" = ? AND e.type IN ('calls','depends_on','imports','contains','implements')
         AND (EXISTS (SELECT 1 FROM symbols s WHERE s.id = e."to")
           OR EXISTS (SELECT 1 FROM components c WHERE c.id = e."to"))
      UNION
      SELECT e."from" AS nb
        FROM edges e
       WHERE e."to" = ? AND e.type IN ('calls','depends_on','imports','contains','implements')
         AND (EXISTS (SELECT 1 FROM symbols s WHERE s.id = e."from")
           OR EXISTS (SELECT 1 FROM components c WHERE c.id = e."from"))
       ORDER BY nb`,
    );
    const expanded = new Set<string>();
    const score = new Map<string, number>();

    for (let depth = 1; depth <= opts.maxDepth && frontier.size; depth++) {
      const layer = new Map<string, number>();
      const rankedFrontier = [...frontier.entries()]
        .sort((a, b) => b[1] - a[1] || compareRefs(a[0], b[0]))
        .slice(0, opts.nodeCap)
        .filter(([ref]) => !expanded.has(ref));
      // Mark the whole frontier visited before walking it. Otherwise an edge
      // between peers in this layer credits whichever peer sorts second as if
      // it were deeper context, making scores depend on ref ordering.
      for (const [ref] of rankedFrontier) expanded.add(ref);
      for (const [ref, support] of rankedFrontier) {
        const contribution = support * GRAPH_GAMMA;
        for (const row of nbStmt.all(ref, ref) as Array<{ nb: string }>) {
          if (seedRefs.has(row.nb) || expanded.has(row.nb)) continue;
          layer.set(row.nb, (layer.get(row.nb) ?? 0) + contribution);
        }
      }
      const rankedLayer = [...layer.entries()]
        .sort((a, b) => b[1] - a[1] || compareRefs(a[0], b[0]))
        .slice(0, opts.nodeCap);
      for (const [ref, support] of rankedLayer) score.set(ref, (score.get(ref) ?? 0) + support);
      frontier = new Map(rankedLayer);
    }

    if (!score.size) return [];
    const top = [...score.entries()]
      .sort((a, b) => b[1] - a[1] || compareRefs(a[0], b[0]))
      .slice(0, opts.nodeCap);
    // Hydrate title/snippet from the FTS table in ONE query (mirrors cosineRank).
    const placeholders = top.map(() => "?").join(",");
    const meta = new Map<string, { kind: string; title: string; body: string }>();
    for (const row of this.db.prepare(`SELECT ref, kind, title, body FROM search WHERE ref IN (${placeholders})`).all(...top.map(([ref]) => ref)) as Array<{ ref: string; kind: string; title: string; body: string }>) {
      meta.set(row.ref, { kind: row.kind, title: row.title, body: row.body });
    }
    const hits: SearchHit[] = [];
    let usedTokens = 0;
    for (const [ref, s] of top) {
      const m = meta.get(ref);
      if (!m) continue;
      const hit = { ref, kind: m.kind, title: m.title, snippet: m.body.slice(0, 120), score: s };
      const tokenCost = estimatedSearchHitTokens(hit);
      if (usedTokens + tokenCost > opts.tokenCap) continue;
      hits.push(hit);
      usedTokens += tokenCost;
    }
    return hits;
  }

  /** The WIDE definition of "is `t` a real path?" — the gate used by the matchers
   *  that ATTRIBUTE records to a target silently (why(), liveFindingsFor, tasksFor,
   *  `resolveSymbols` in the MCP server). They also run for a file an agent is
   *  about to create, where the covering component glob is the only signal there
   *  is, so the answer must not depend on the file already being on disk. The
   *  resolvers that NAME the file they resolved to (resolveNodeIds, structure())
   *  deliberately use the narrower `isRepoFile` instead.
   *
   *  Graph data FIRST (a symbol's exact file, or an indexed component's path glob),
   *  so a deleted-but-still-indexed path and a time-travel (`asOf`) query answer the
   *  same as before (issue #299). The working tree is consulted only as a LAST
   *  resort, for the case the index cannot see: a real file with zero tree-sitter
   *  symbols and no covering component glob, which otherwise suffix-leaked an
   *  unrelated same-basename file's records (issue #334). When the working tree is
   *  unavailable or the file is gone, behaviour is exactly the pre-#334 behaviour.
   *
   *  `t` must already be repo-relative (`repoRelativeTarget`). `graph` lets a caller
   *  that has already narrowed the graph (why()'s `canRead` visibility filter) ask
   *  the question over exactly the records it may see, rather than all of them. */
  isKnownPath(t: string, graph?: { symbols: readonly Symbol[]; components: readonly Component[] }): boolean {
    if (isRepoFile(this.paths.root, t)) return true; // one look, where the index can be millions of lines
    const components = graph?.components ?? this.allRecs("components");
    return isIndexedPath(t, (graph?.symbols ?? this.allRecs("symbols")).map((s) => s.file), components.map((c) => c.paths));
  }

  private isFolder(t: string): boolean {
    if (!t || t.length > MAX_PATH_CHARS || t.startsWith(".") || isAbsolute(t) || t.split("/").includes("..")) return false;
    try { return statSync(join(this.paths.root, t)).isDirectory(); } catch { return false; }
  }

  /** All decisions/bugs/constraints/symbols/components touching a file path or
   *  symbol name (hunch_why). Pass `{ asOf }` (an ISO instant) to TIME-TRAVEL:
   *  return only decisions/constraints whose valid-time window contained that
   *  instant — "what did we believe as of commit X?". Omit `asOf` for the full,
   *  history-inclusive view (backward-compatible default). */
  why(target: string, opts: { asOf?: string; canRead?: (record: unknown) => boolean } = {}): WhyResult {
    // An agent's verbatim edit-payload path is absolute; stored paths are
    // repo-relative, so rewrite before any matching (issue #299).
    target = repoRelativeTarget(target, this.paths.root);
    // A record id (every delivered brief line ends in `hunch_why("dec_…")`) resolves
    // to that record directly (issue #474). With `asOf`, a record not in force then
    // is "no record"; its standing is told like in the path view (see whyRecord).
    const lookup = WHY_RECORD_ID.test(target) ? this.whyRecord(target, opts.canRead, opts.asOf) : undefined;
    if (lookup?.record) return { target, decisions: [], bugs: [], constraints: [], symbols: [], components: [], byId: lookup };
    // A miss is reported for a generated-shape id, or for any id on file that was not
    // in force at `asOf` (issue #493); anything else resolves as before.
    const byId = lookup && (WHY_GENERATED_ID.test(target) || (opts.asOf && this.whyRecord(target, opts.canRead).record))
      ? lookup : undefined;
    const decisions = this.told(this.allRecs("decisions")).filter(opts.canRead ?? (() => true));
    const bugs = this.allRecs("bugs").filter(isReadBug).filter(opts.canRead ?? (() => true));
    const constraints = this.allRecs("constraints").filter(opts.canRead ?? (() => true));
    // A file that is there is matched by its exact name only, so the others need not be read.
    const symbols = (isRepoFile(this.paths.root, target) ? this.symbolsNaming(target) : this.allRecs("symbols")).filter(opts.canRead ?? (() => true));
    const components = this.allRecs("components").filter(opts.canRead ?? (() => true));
    const asOf = opts.asOf;

    // pathsRelated, not bare endsWith: "scenario.ts".endsWith("io.ts") is true,
    // so an unanchored suffix pulled unrelated files' records into why()/the
    // pre-edit grounding block (issue #32). Segment-anchored matching only.
    //
    // A target that is a path the index already knows (README.md,
    // `vscode-extension/index.ts`) names exactly ONE file. Suffix-matching it too
    // would pull in every other file sharing its basename (issue #299: root
    // `index.ts` received `vscode-extension/index.ts`'s rules and vice versa). "Known
    // to the index" is answered from already-loaded graph data, looked up
    // first (a symbol's exact file, or an indexed component's path glob — so a
    // symbol-less indexed file still counts as real), and only then from the
    // working tree, for a real file the index cannot see at all (issue #334).
    // See isKnownPath. Suffix matching stays reserved for a target that is not
    // itself a real path, e.g. a short/partial reference like "x/scenario.ts".
    const indexed = this.isKnownPath(target, { symbols, components });
    const suffixMatch = (file: string): boolean => !indexed && pathsRelated(file, target);
    const matchedSymbols = matchSymbolsTiered(target, symbols, indexed);
    const symIds = new Set(matchedSymbols.map((s) => s.id));
    const fileSet = new Set(matchedSymbols.map((s) => s.file));
    const isPath = target.includes("/") || target.includes(".");

    // A folder is explained by what is recorded about the files in it.
    const inFolder = this.isFolder(target) ? `${target.replace(/\/+$/, "")}/` : null;
    const fileMatch = (files: string[]) =>
      files.some((f) => f === target || (isPath && suffixMatch(f)) || fileSet.has(f) || (inFolder !== null && f.startsWith(inFolder)));

    // A record about a folder or a pattern is about the files in it.
    const about = (files: string[]): boolean => fileMatch(files) || (isPath && files.some((f) => pathMatchesGlob(target, f)));

    return {
      target,
      decisions: decisions.filter(
        (d) => (about(d.related_files) || d.related_components.some((c) => components.find((x) => x.id === c && fileMatch(x.paths))))
          && inWindow(d.valid_from, d.valid_to, asOf)).sort(listingOrder),
      bugs: bugs.filter((b) => about(b.affected_files) || b.affected_symbols.some((s) => symIds.has(s))).sort(listingOrder),
      constraints: constraints.filter((c) => (scopeCovers(target, c.scope) || [...fileSet].some((f) => scopeCovers(f, c.scope)))
        && inWindow(c.valid_from, c.valid_to, asOf)).sort(listingOrder),
      symbols: matchedSymbols,
      components: components.filter((c) => c.paths.some((g) => pathMatchesGlob(target, g) || [...fileSet].some((f) => pathMatchesGlob(f, g)))),
      ...(byId ? { byId } : {}),
    };
  }

  /** Look a record up by id across the record kinds why() explains (public ∪ private
   *  via recs(), narrowed by `canRead`). A decision carries its supersession chain.
   *  With `asOf`, a record outside its valid window then is "no record", and only
   *  chain links/neighbours already in effect then are shown. A decision is told the way
   *  the path/symbol view tells it (core/standing.ts).
   *  Neighbour ids the caller may not read are never printed. */
  private whyRecord(id: string, canRead: (record: unknown) => boolean = () => true, asOf?: string): WhyById {
    const find = <K extends "decisions" | "constraints" | "bugs" | "findings" | "components">(kind: K) =>
      this.allRecs(kind).find((r) => (r as { id: string }).id === id && canRead(r));
    // Decisions the caller may read that had taken effect by `asOf` (all when no asOf).
    const decs = new Map(this.told(this.allRecs("decisions")).filter((x) => canRead(x) && inWindow(x.valid_from, null, asOf)).map((x) => [x.id, x]));
    const visible = (ref: string | null) => (ref && decs.has(ref) ? ref : null);
    const existed = (instant: string) => !asOf || instant <= asOf;
    let record: WhyRecord | null = null;
    switch (id.slice(0, id.indexOf("_"))) {
      case "dec": {
        const d = decs.get(id);
        if (!d || !inWindow(d.valid_from, d.valid_to, asOf)) break;
        // Told as the path view tells it; asOf only hides neighbours not yet in effect.
        const shown: Decision = { ...d, supersedes: visible(d.supersedes), superseded_by: visible(d.superseded_by) };
        record = { kind: "decision", record: shown, chain: supersessionChain(shown, decs), fixes: links(laterFixes([...decs.values()]).get(d.id)), rewrites: links(laterRewrites([...decs.values()]).get(d.id)) };
        break;
      }
      case "con": {
        const c = find("constraints") as Constraint | undefined;
        if (!c || !inWindow(c.valid_from, c.valid_to, asOf)) break;
        record = { kind: "constraint", record: { ...c, source_decision: visible(c.source_decision) } };
        break;
      }
      case "bug": { const b = find("bugs") as Bug | undefined; if (b) record = { kind: "bug", record: b }; break; }
      case "fnd": { const f = find("findings") as Finding | undefined; if (f && existed(f.observed_at)) record = { kind: "finding", record: f }; break; }
      // Not gated by asOf: the path view lists components regardless of asOf too.
      // Findings stay gated by observed_at (the path view does not list findings).
      case "cmp": { const c = find("components") as Component | undefined; if (c) record = { kind: "component", record: c }; break; }
    }
    return { id, record, ...(asOf ? { asOf } : {}) };
  }

  /** Transitive blast radius: every symbol/component that (in)directly depends on
   *  `id`, via a recursive CTE over the edges graph (hunch_get_dependents). We
   *  walk edges BACKWARD (edges.to = current) following call/dep/import/contains,
   *  plus `references` — the only edge YAML/Helm/Kustomize emit (issue #486). */
  getDependents(id: string, maxDepth = 6): Array<{ id: string; depth: number; via: string }> {
    return this.db.prepare(
      /* sql */ `
      WITH RECURSIVE up(node, depth) AS (
        SELECT ?, 0
        UNION
        SELECT e."from", up.depth + 1
        FROM edges e JOIN up ON e."to" = up.node
        WHERE e.type IN ('calls','depends_on','imports','contains','implements','references') AND up.depth < ?
      )
      SELECT up.node AS id, MIN(up.depth) AS depth,
             COALESCE(s.name || ' @ ' || s.file, c.name, up.node) AS via
      FROM up
      LEFT JOIN symbols s ON s.id = up.node
      LEFT JOIN components c ON c.id = up.node
      WHERE up.node <> ? GROUP BY up.node ORDER BY depth, id`,
    ).all(id, maxDepth, id) as Array<{ id: string; depth: number; via: string }>;
  }

  /** What depends on any of these symbols, at the smallest depth, nearest first. One walk for all of
   *  them once there are many: a generated file holds tens of thousands, and a walk each took minutes. */
  dependentsOfAny(ids: readonly string[], limit = Infinity): Array<{ id: string; depth: number; via: string }> {
    const nearest = new Map<string, { id: string; depth: number; via: string }>();
    if (ids.length <= WALK_EACH_SYMBOLS) {
      for (const id of ids) {
        for (const d of this.getDependents(id)) {
          const prev = nearest.get(d.id);
          if (!prev || d.depth < prev.depth) nearest.set(d.id, d);
        }
      }
      return [...nearest.values()].sort((a, b) => a.depth - b.depth).slice(0, limit);
    }
    const walked = new Set(ids);
    // CROSS JOIN keeps this order: the planner would go through every edge for each symbol.
    const callers = this.db.prepare(`SELECT DISTINCT e."from" AS id FROM json_each(?) s CROSS JOIN edges e ON e."to" = s.value
      WHERE e.type IN ('calls','depends_on','imports','contains','implements','references')`);
    for (let level: readonly string[] = ids, depth = 1; depth <= 6 && level.length; depth++) {
      const next: string[] = [];
      for (const { id } of (callers.all(JSON.stringify(level)) as Array<{ id: string }>).sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (!nearest.has(id)) nearest.set(id, { id, depth, via: "" });
        if (!walked.has(id)) { walked.add(id); next.push(id); }
      }
      level = next;
    }
    return [...nearest.values()].slice(0, limit).map((d) => ({ ...d, via: this.nodeLabel(d.id) }));
  }

  /** Symbols/components this id depends ON (forward walk) — used for refactor blast radius. */
  getDependencies(id: string, maxDepth = 6): Array<{ id: string; depth: number; via: string }> {
    return this.db.prepare(
      /* sql */ `
      WITH RECURSIVE down(node, depth) AS (
        SELECT ?, 0
        UNION
        SELECT e."to", down.depth + 1
        FROM edges e JOIN down ON e."from" = down.node
        WHERE e.type IN ('calls','depends_on','imports','contains','implements') AND down.depth < ?
      )
      SELECT down.node AS id, MIN(down.depth) AS depth,
             COALESCE(s.name || ' @ ' || s.file, c.name, down.node) AS via
      FROM down
      LEFT JOIN symbols s ON s.id = down.node
      LEFT JOIN components c ON c.id = down.node
      WHERE down.node <> ? GROUP BY down.node ORDER BY depth, id`,
    ).all(id, maxDepth, id) as Array<{ id: string; depth: number; via: string }>;
  }

  /** Files whose symbols (in)directly DEPEND ON a symbol defined in `file` — the
   *  blast radius of editing `file`, collapsed to file granularity (nearest depth
   *  wins per file). Powers `hunch check` near-violation detection and `--blast`. */
  blastRadiusFiles(file: string, maxDepth = 4): Array<{ file: string; via: string; depth: number }> {
    // ONE backward CTE seeded by every symbol in `file`, joined to symbols for the
    // dependent file/name. GROUP BY file + MIN(depth): SQLite's single-min rule makes
    // the bare `via` take the name from the nearest-depth row. The inner JOIN drops
    // non-symbol nodes; `s.file <> ?` drops self-file dependents.
    return this.db.prepare(
      /* sql */ `
      WITH RECURSIVE up(node, depth) AS (
        SELECT id, 0 FROM symbols WHERE file = ?
        UNION
        SELECT e."from", up.depth + 1
        FROM edges e JOIN up ON e."to" = up.node
        WHERE e.type IN ('calls','depends_on','imports','contains','implements','references') AND up.depth < ?
      )
      SELECT s.file AS file, s.name AS via, MIN(up.depth) AS depth
      FROM up JOIN symbols s ON s.id = up.node
      WHERE up.depth > 0 AND s.file <> ?
      GROUP BY s.file ORDER BY depth, file`,
    ).all(file, maxDepth, file) as Array<{ file: string; via: string; depth: number }>;
  }

  /** Shortest undirected path between two graph nodes (symbols/components) over
   *  call/dep/import/contains/type-relation edges — "how does A reach B?" (hunch
   *  path / hunch_path). An iterative BFS visits each node once; the old recursive
   *  SQL enumerated simple paths and grew exponentially on dense real repositories.
   *  Returns the node chain in order, or null when no path exists within maxDepth. */
  shortestPath(fromId: string, toId: string, maxDepth = 8): Array<{ id: string; via: string }> | null {
    if (fromId === toId) return [{ id: fromId, via: this.nodeLabel(fromId) }];
    const depthLimit = Number.isFinite(maxDepth) ? Math.max(0, Math.trunc(maxDepth)) : 8;
    const neighbors = this.db.prepare(
      /* sql */ `
      SELECT e."to" AS nb FROM edges e
      WHERE e."from" = ? AND e.type IN ('calls','depends_on','imports','contains','implements')
      UNION
      SELECT e."from" AS nb FROM edges e
      WHERE e."to" = ? AND e.type IN ('calls','depends_on','imports','contains','implements')
      ORDER BY nb`,
    );
    const parent = new Map<string, string | null>([[fromId, null]]);
    let frontier = [fromId];
    for (let depth = 0; depth < depthLimit && frontier.length; depth++) {
      const next: string[] = [];
      for (const current of frontier) {
        for (const { nb } of neighbors.all(current, current) as Array<{ nb: string }>) {
          if (parent.has(nb)) continue;
          parent.set(nb, current);
          if (nb === toId) {
            const ids: string[] = [];
            for (let cursor: string | null = toId; cursor !== null; cursor = parent.get(cursor) ?? null) ids.push(cursor);
            ids.reverse();
            return ids.map((id) => ({ id, via: this.nodeLabel(id) }));
          }
          next.push(nb);
        }
      }
      frontier = next;
    }
    return null;
  }

  /** Human label for a graph node id: "name @ file" for a symbol, the component name,
   *  or the id itself when unindexed. */
  nodeLabel(id: string): string {
    const s = this.db.prepare(`SELECT name || ' @ ' || file AS v FROM symbols WHERE id = ?`).get(id) as { v: string } | undefined;
    if (s) return s.v;
    const c = this.db.prepare(`SELECT name AS v FROM components WHERE id = ?`).get(id) as { v: string } | undefined;
    return c?.v ?? id;
  }

  /** Resolve a free-form target (symbol id / name / file path, component id / name)
   *  to graph node ids — symbols win over components, exact file before suffix.
   *  Shares why()/resolveSymbols' tiered matcher rather than one un-tiered SQL OR:
   *  the flat query matched every tier at once, so a root `index.ts` also returned
   *  `a/index.ts`'s symbols, and an absolute target matched nothing at all (#335).
   *
   *  The suffix gate here is `isRepoFile`, NOT the wider `isKnownPath`: the
   *  exact-file tier has already run, so the only case left is a real on-disk file
   *  with zero symbols (#334). Glob coverage alone would wrongly block a target
   *  that no file actually carries — with a `src/**` component, `src/x.ts` living
   *  at `packages/a/src/x.ts` stopped resolving. This resolver names the file it
   *  resolved to in its result, so a suffix resolution is visible and only a file
   *  that really exists may block it; why()/the pre-edit hook attribute records
   *  silently and also run for a file about to be created, so they keep the wider
   *  `isKnownPath`. */
  resolveNodeIds(target: string): string[] {
    const t = repoRelativeTarget(target, this.paths.root);
    const real = isRepoFile(this.paths.root, t), sym = matchSymbolsTiered(t, real ? this.symbolsNaming(t) : this.allRecs("symbols"), real).slice(0, 20);
    if (sym.length) return sym.map((r) => r.id);
    const cmp = this.db.prepare(`SELECT id FROM components WHERE id = ? OR name = ? LIMIT 5`).all(t, t) as Array<{ id: string }>;
    return cmp.map((r) => r.id);
  }

  /** PR impact (read-only, ADVISORY — never gates): the dependency + memory surface
   *  of a change. Composes the SAME primitives as buildCheckReport (blast radius,
   *  scope-matched constraints, why) so impact and gating can never disagree. */
  prImpact(files: string[], diff: string, diffStatus?: DiffStatus): ImpactReport {
    const changed = new Set(files.map(toPosixTarget));
    const blast = new Map<string, { file: string; via: string; depth: number }>();
    for (const f of changed) {
      for (const b of this.blastRadiusFiles(f)) {
        if (changed.has(b.file)) continue;
        const prev = blast.get(b.file);
        if (!prev || b.depth < prev.depth) blast.set(b.file, b);
      }
    }
    const report = this.buildCheckReport([...changed], diff, { strict: false, diffStatus });
    const decisions = new Map<string, { id: string; title: string; status: string }>();
    for (const f of changed) {
      for (const d of this.why(f).decisions) decisions.set(d.id, { id: d.id, title: d.title, status: standing(d) });
    }
    return {
      files: [...changed],
      blast: [...blast.values()].sort((a, b) => a.depth - b.depth || a.file.localeCompare(b.file)),
      report,
      decisions: [...decisions.values()],
    };
  }

  /** Structure view (hunch_structure / hunch structure): serve the indexed shape of
   *  the repo so an agent ORIENTS from the graph instead of running grep/glob rounds.
   *  Resolution: no target -> repo map; a directory -> its files+symbols; a file ->
   *  its outline; a symbol name -> exact definition site(s) with one-hop neighbors.
   *  Deterministic, read-only, straight from the derived index. */
  structure(target?: string): StructureView {
    // The index may come from another branch: only files that are here now have a shape here.
    const seen = new Map<string, boolean>();
    const here = (file: string): boolean => {
      let is = seen.get(file);
      if (is === undefined) seen.set(file, is = existsSync(join(this.paths.root, file)));
      return is;
    };
    if (!target || !target.trim()) {
      const components = this.allRecs("components").map((c) => ({ id: c.id, name: c.name, responsibility: c.responsibility, paths: c.paths }));
      const rows = this.db.prepare(`SELECT file, count(*) AS n FROM symbols GROUP BY file`).all() as Array<{ file: string; n: number }>;
      const dirs = new Map<string, { files: number; symbols: number }>();
      for (const r of rows) {
        if (!here(r.file)) continue;
        const dir = r.file.includes("/") ? r.file.slice(0, r.file.lastIndexOf("/")) : ".";
        const e = dirs.get(dir) ?? { files: 0, symbols: 0 };
        e.files++; e.symbols += r.n;
        dirs.set(dir, e);
      }
      return {
        kind: "repo",
        ...withUnread(unreadLanguages(this.paths.root)),
        components,
        dirs: [...dirs.entries()].map(([dir, v]) => ({ dir, ...v })).sort((a, b) => b.symbols - a.symbols),
      };
    }
    // An absolute target (an agent's edit-payload path, verbatim) never matched the
    // repo-relative stored file paths below and fell all the way to "none" (#335).
    const t = repoRelativeTarget(target.trim(), this.paths.root).replace(/\/+$/, "");
    // FILE: exact path or unique suffix
    const fileRows = this.db.prepare(
      `SELECT id, name, kind, loc, fan_in, fan_out FROM symbols WHERE file = ? ORDER BY fan_in DESC, name`,
    ).all(t) as Array<{ id: string; name: string; kind: string; loc: number; fan_in: number; fan_out: number }>;
    if (fileRows.length && !here(t)) return { kind: "none", target: t, elsewhere: true };
    // Only the SUFFIX fallback is gated, and by `isRepoFile` rather than the wider
    // `isKnownPath`: the exact-path tier above has already run, so the only case
    // left is a real on-disk file with zero symbols, whose outline must not come
    // from an unrelated same-basename file (#334). Glob coverage alone is not
    // existence — with a `src/**` component, `src/x.ts` living at
    // `packages/a/src/x.ts` would stop resolving. structure() names the file it
    // resolved to, so a suffix resolution is visible and only a file that really
    // exists may block it; why()/the pre-edit hook attribute records silently and
    // also run for a file about to be created, so they keep `isKnownPath`.
    // Directory targets are unaffected — a directory is never an `isRepoFile`
    // (regular files only), so they keep flowing to the dir tier below.
    const fileHit = fileRows.length
      ? t
      : isRepoFile(this.paths.root, t)
        ? []
        : (this.db.prepare(`SELECT DISTINCT file FROM symbols WHERE file LIKE ?`).all(`%/${t}`) as Array<{ file: string }>).map((r) => r.file).filter(here);
    const file = typeof fileHit === "string" ? fileHit : fileHit.length === 1 ? fileHit[0]! : null;
    if (file) {
      const syms = fileRows.length ? fileRows : this.db.prepare(
        `SELECT id, name, kind, loc, fan_in, fan_out FROM symbols WHERE file = ? ORDER BY fan_in DESC, name`,
      ).all(file) as typeof fileRows;
      return {
        kind: "file",
        file,
        symbols: syms.map((r, i) => ({ ...r, callers: i < OUTLINE_CALLERS ? this.edgeNeighbors(r.id, "in", 5) : [] })),
      };
    }
    // DIRECTORY: any indexed file under the prefix. Every file is listed only for a folder small
    // enough to show whole; otherwise the most connected ones, and formatStructure sums up the rest.
    const prefix = `${t.replace(/[\\%_]/g, "\\$&")}/%`;
    const counts = (this.db.prepare(
      `SELECT file, count(*) AS symbols, sum(fan_in) AS fan_in FROM symbols WHERE file LIKE ? ESCAPE '\\' GROUP BY file ORDER BY file`,
    ).all(prefix) as Array<{ file: string; symbols: number; fan_in: number }>).filter((r) => here(r.file));
    if (counts.length) {
      const total = counts.reduce((sum, r) => sum + r.symbols, 0);
      const subdirs = new Map<string, { files: number; symbols: number }>();
      for (const r of counts) {
        const slash = r.file.indexOf("/", t.length + 1);
        if (slash < 0) continue;
        const dir = r.file.slice(0, slash);
        const e = subdirs.get(dir) ?? { files: 0, symbols: 0 };
        e.files++; e.symbols += r.symbols;
        subdirs.set(dir, e);
      }
      const listed = total <= DIR_LISTED_SYMBOLS ? counts
        : [...counts].sort((x, y) => y.fan_in - x.fan_in || y.symbols - x.symbols || (x.file < y.file ? -1 : 1)).slice(0, DIR_BUSIEST_FILES);
      const symbolsOf = this.db.prepare(`SELECT name, kind, fan_in FROM symbols WHERE file = ? ORDER BY fan_in DESC LIMIT ?`);
      return {
        kind: "dir", dir: t, ...withUnread(unreadLanguages(this.paths.root, t)),
        files: listed.map((f) => ({ file: f.file, fan_in: f.fan_in, count: f.symbols, symbols: symbolsOf.all(f.file, STRUCTURE_FILE_SYMBOLS) as Array<{ name: string; kind: string; fan_in: number }> })),
        total: { files: counts.length, symbols: total },
        subdirs: [...subdirs.entries()].map(([dir, v]) => ({ dir, ...v })).sort((x, y) => y.symbols - x.symbols || (x.dir < y.dir ? -1 : 1)),
      };
    }
    // SYMBOL: exact name
    const named = (this.db.prepare(
      `SELECT id, name, kind, file, fan_in, fan_out FROM symbols WHERE name = ?`,
    ).all(t) as Array<{ id: string; name: string; kind: string; file: string; fan_in: number; fan_out: number }>).filter((r) => here(r.file)).slice(0, 10);
    if (named.length) {
      return {
        kind: "symbol",
        matches: named.map((m) => ({ ...m, callers: this.edgeNeighbors(m.id, "in", 6), callees: this.edgeNeighbors(m.id, "out", 6) })),
      };
    }
    // A real on-disk file with zero indexed symbols reaches "none" too (#334). Flag
    // it so the renderer doesn't tell the user it isn't a known file when we just
    // stat'd it.
    return { kind: "none", target: t, ...(isRepoFile(this.paths.root, t) ? { realFile: true } : {}), ...withUnread(unreadLanguages(this.paths.root, t)) };
  }

  /** Labelled one-hop edge neighbors of a node ("in" = who reaches it, "out" = what it reaches). */
  private edgeNeighbors(id: string, dir: "in" | "out", limit: number): string[] {
    const sql = dir === "in"
      ? `SELECT e."from" AS nb FROM edges e WHERE e."to" = ? AND e.type IN ('calls','depends_on','imports','contains','implements') LIMIT ?`
      : `SELECT e."to" AS nb FROM edges e WHERE e."from" = ? AND e.type IN ('calls','depends_on','imports','contains','implements') LIMIT ?`;
    return (this.db.prepare(sql).all(id, limit) as Array<{ nb: string }>).map((r) => this.nodeLabel(r.nb));
  }

  /** Constraints whose scope glob matches a path/glob (hunch_check_constraints).
   *  By default only ACTIVE invariants are returned — a retired constraint is no
   *  longer enforced. Pass `{ asOf }` to instead return the invariants in force at
   *  that instant (time-travel: "what must I not have broken as of commit X?"). */
  checkConstraints(scope: string, opts: { asOf?: string } = {}): Constraint[] {
    // Scopes are repo-relative; an absolute target matched nothing even when a
    // blocking rule applied (issue #296).
    scope = repoRelativeTarget(scope, this.paths.root);
    const all = this.allRecs("constraints");
    const asOf = opts.asOf;
    return all
      .filter((c) => c.scope.some((g) => !isExclusion(g) && (pathMatchesGlob(scope, g) || pathMatchesGlob(g, scope) || g === scope)) && !leavesOut(scope, c.scope))
      .filter((c) => (asOf ? inWindow(c.valid_from, c.valid_to, asOf) : c.status !== "retired"))
      .sort((a, b) => sev(b.severity) - sev(a.severity));
  }

  /** LIVE findings (observations — audited, no diff yet) concerning a file/scope:
   *  triage open / accepted-risk / scheduled; resolved and stale stay silent. The
   *  matcher mirrors checkConstraints: an affected entry may be a concrete path or a
   *  glob, and the queried scope may be either too. Advisory only — findings never
   *  enter any block path. Sorted worst-first, then id for stable output. */
  liveFindingsFor(scope: string): Finding[] {
    // Same absolute-target and same-basename-leak gaps as why() (issue #299):
    // normalize once and reuse the known-path guard.
    const t = repoRelativeTarget(scope, this.paths.root);
    const indexed = this.isKnownPath(t);
    return this.allRecs("findings")
      .filter(isUnsettled)
      .filter((f) =>
        f.affected_files.some((af) => pathMatchesGlob(t, af) || pathMatchesGlob(af, t) || (!indexed && pathsRelated(toPosixTarget(af), t)))
        || f.affected_symbols.some((s) => s === t))
      .sort((a, b) => (SEV_FINDING[b.severity] ?? 0) - (SEV_FINDING[a.severity] ?? 0) || a.id.localeCompare(b.id));
  }

  /** Finished agent tasks that touched a file or glob (rule-checked changes and
   *  denied edits), newest first. Graph memory, so it spans machines and survives
   *  the local ledger's retention window. */
  tasksFor(scope: string, limit = 8): TaskRecord[] {
    // Same normalization + known-path suffix guard as liveFindingsFor/why() (issue #299).
    const t = repoRelativeTarget(scope, this.paths.root);
    const indexed = this.isKnownPath(t);
    return this.allRecs("tasks")
      .filter((r) => r.files.some((f) => pathMatchesGlob(t, f) || pathMatchesGlob(f, t) || (!indexed && pathsRelated(toPosixTarget(f), t))))
      .sort((a, b) => b.finished_at.localeCompare(a.finished_at) || a.id.localeCompare(b.id))
      .slice(0, Math.max(1, limit));
  }

  /** Every task record that could matter for `target` under the ranking gate:
   *  same file (exact or glob), a dependent's file, a co-changed file, or a
   *  record sharing one of the current task's own record ids. Bounded; the
   *  ranker does the gating and scoring. */
  taskCandidates(target: string, query: RankingQuery, ctx: RankingContext): TaskRecord[] {
    const t = normalizePath(toPosixTarget(target));
    const out = new Map<string, TaskRecord>();
    for (const r of this.tasksFor(t, 200)) out.set(r.id, r);
    if (ctx.dependents.size || ctx.cochange.size || query.recordIds.size) {
      for (const r of this.allRecs("tasks")) {
        if (out.has(r.id)) continue;
        const files = r.files.map(normalizePath);
        if (files.some((f) => ctx.dependents.has(f) || ctx.cochange.has(f))) { out.set(r.id, r); continue; }
        if (query.recordIds.size) {
          const ids = recordIdsOf(r);
          for (const id of query.recordIds) if (ids.has(id)) { out.set(r.id, r); break; }
        }
      }
    }
    return [...out.values()];
  }

  /** Every task id some later record verified over. */
  supersededTaskIds(): Set<string> {
    const out = new Set<string>();
    for (const r of this.allRecs("tasks")) for (const id of r.supersedes) out.add(id);
    return out;
  }

  /** Last delivery time per task record from the local receipt ledger, if any. */
  taskLastDelivered(): Map<string, number> {
    const out = new Map<string, number>();
    try {
      withServedDatabase(this.paths.root, (db) => {
        const rows = db.prepare("SELECT record_id, MAX(at) AS at FROM served WHERE kind = 'tasks' GROUP BY record_id").all() as Array<{ record_id: string; at: string }>;
        for (const row of rows) { const t = Date.parse(row.at); if (Number.isFinite(t)) out.set(row.record_id, t); }
      });
    } catch { /* no ledger on this machine: recency falls back to finished_at */ }
    return out;
  }

  /** bm25 of a phrase over task titles and lesson titles, normalized to the top hit. */
  taskLexicalScores(phrase: string | null, limit = 50): Map<string, number> {
    const scores = new Map<string, number>();
    if (!phrase || !phrase.trim()) return scores;
    const hits = this.scopedFts(phrase, "tasks", limit).filter((h) => Number.isFinite(h.score));
    if (!hits.length) return scores;
    // bm25 from FTS5 is negative, lower is better; normalize magnitude to the best hit.
    const best = Math.max(...hits.map((h) => Math.abs(h.score)));
    if (!(best > 0)) return scores;
    for (const h of hits) scores.set(h.ref, Math.max(0, Math.min(1, Math.abs(h.score) / best)));
    return scores;
  }

  /** Corpus inputs for ranking: dependents' files via the symbol graph, co-change
   *  from git history (bounded, cached), record-id document frequencies across
   *  task records, lexical scores, and which anchors still exist. */
  taskRankingContext(target: string, query: RankingQuery): RankingContext {
    const t = normalizePath(toPosixTarget(target));
    const dependents = new Set<string>();
    const tasks = this.allRecs("tasks");
    // Only records of finished tasks are ranked by this.
    if (tasks.length) try {
      const symbolFile = new Map(this.allRecs("symbols").map((s) => [s.id, normalizePath(s.file)]));
      for (const d of this.dependentsOfAny(this.why(t).symbols.map((sym) => sym.id))) { const f = symbolFile.get(d.id); if (f && f !== t) dependents.add(f); }
    } catch { /* no symbol graph: the dependents term is simply absent */ }
    const cochange = /[./]/.test(t) && !/\s/.test(t) ? cochangeFor(this.paths.root, t) : new Map();
    const df = new Map<string, number>();
    for (const r of tasks) for (const id of recordIdsOf(r)) df.set(id, (df.get(id) ?? 0) + 1);
    const n = Math.max(1, tasks.length);
    const ruleStats = (id: string) => { const d = df.get(id) ?? 0; return { df: d, idf: Math.log((n + 1) / (d + 1)) + 1e-6 }; };
    const lexical = this.taskLexicalScores(query.phrase);
    const anchorsAlive = (r: TaskRecord) => r.files.length ? r.files.filter((f) => existsSync(join(this.paths.root, normalizePath(f)))).length / r.files.length : 1;
    const superseded = this.supersededTaskIds();
    const delivered = this.taskLastDelivered();
    return { dependents, cochange, ruleStats, lexical, anchorsAlive, superseded, lastDelivered: (id) => delivered.get(id) ?? null };
  }

  /** Gate → score → slots for one target and the current task's query (dec_66925aa0ee). */
  selectTasksFor(target: string, query: RankingQuery, options: SlotOptions & { weights?: Readonly<RankingWeights>; mode?: "ranked" | "latest" } = {}): TaskSelection {
    const ctx = this.taskRankingContext(target, query);
    const candidates = this.taskCandidates(target, query, ctx);
    if (options.mode === "latest") return selectLatestTasks(candidates, query, ctx);
    const ranked = rankTaskRecords(candidates, query, ctx, options.weights);
    return selectTaskSlots(ranked, options);
  }

  /** What delivery uses: the mode comes from the automatic evaluation (or a
   *  local pin), never from a flag the caller has to remember. */
  selectTasksAuto(target: string, query: RankingQuery): TaskSelection {
    const resolved = resolveTaskRankingMode(this.paths.root, this);
    return this.selectTasksFor(target, query, { mode: resolved.mode });
  }

  /** The causal chain behind a constraint — the WHY a diff-only reviewer can't see.
   *  Deterministic graph join: constraint → source_decision (the decision that
   *  motivated the guard) → the bug whose root cause spawned it (via
   *  lineage.spawned_constraint, else the source decision's caused_by_bug). Read-only. */
  causalChain(constraintId: string): CausalWhy {
    const out: CausalWhy = { constraint_id: constraintId };
    const get = <K extends EntityKind>(kind: K, id: string): EntityFor[K] | undefined =>
      this.suppressPrivate ? this.json.get(kind, id) : this.getRec(kind, id);
    const c = get("constraints", constraintId);
    if (!c) return out;
    const dec = c.source_decision ? get("decisions", c.source_decision) : null;
    if (dec) out.decision = { id: dec.id, title: dec.title, decision: dec.decision };
    const bugs = (this.suppressPrivate ? this.json.loadAll("bugs") : this.allRecs("bugs")).filter(isReadBug);
    // Deterministic when several bugs link one constraint (the verdict claims to be
    // deterministic): highest severity first, then lowest id — never filesystem order.
    const SEV: Record<string, number> = { critical: 3, high: 2, medium: 1, low: 0 };
    const linked = bugs
      .filter((b) => b.lineage?.spawned_constraint === constraintId)
      .sort((a, b) => (SEV[b.severity] ?? 0) - (SEV[a.severity] ?? 0) || a.id.localeCompare(b.id));
    const bug = linked[0] ?? (dec?.caused_by_bug ? bugs.find((b) => b.id === dec.caused_by_bug) : undefined);
    if (bug) out.bug = { id: bug.id, title: bug.title, root_cause: bug.root_cause };
    return out;
  }

  /** Assemble a CheckReport from a diff: direct invariant hits, near hits (blast
   *  radius), and regressions (re-added retired code), with the hardened strict
   *  gate and a causal `why` citation per direct hit. Read-only — shared by
   *  `hunch check`, the CI guard, and hunch_merge_verdict so they never drift. */
  buildCheckReport(files: string[], diff: string, opts: {
    strict: boolean;
    lastChange?: (f: string) => string;
    publicOnly?: boolean;
    /** Completeness of `diff` as produced for a gate (a GateDiff fits). */
    diffStatus?: DiffStatus;
  }): CheckReport {
    const an = analyzeDiff(diff);
    const renames = [...an.changes.values()].flatMap((c) => (c.from && !c.copied ? [{ before: c.from, after: c.file }] : []));
    return this.whileRenamed(renames, opts.diffStatus?.folderGone ?? (() => false), () => this.checkReport(files, diff, an, renames, opts));
  }

  private checkReport(files: string[], diff: string, an: DiffAnalysis, renames: readonly RenamePair[], opts: Parameters<HunchStore["buildCheckReport"]>[2]): CheckReport {
    // publicOnly excludes the private overlay from THIS report — required for any output
    // that may be posted publicly (the CI PR comment), since a posted comment is a leak
    // surface equal to a committed file. Local `hunch check` / the pre-edit hook omit it
    // and so still enforce private constraints. See dec_d7bad4ccb7.
    const prevSuppress = this.suppressPrivate;
    this.suppressPrivate = opts.publicOnly ?? false;
    try {
    const direct = new Map<string, { c: Constraint; files: string[] }>();
    // A record tells about code and is none: only a rule that names the memory is about it.
    const judged = (c: Constraint, f: string): boolean => !isMemoryFile(f) || c.scope.some((g) => isMemoryFile(g.replace(/^\.\//, "")));
    for (const f of files) for (const c of this.checkConstraints(f)) {
      if (!judged(c, f)) continue;
      const e = direct.get(c.id) ?? { c, files: [] };
      e.files.push(f);
      direct.set(c.id, e);
    }
    const near = new Map<string, { c: Constraint; via: string[] }>();
    for (const f of files) for (const b of this.blastRadiusFiles(f)) for (const c of this.checkConstraints(b.file)) {
      if (direct.has(c.id)) continue;
      const e = near.get(c.id) ?? { c, via: [] };
      e.via.push(`${f} → ${b.file} (${b.via}, depth ${b.depth})`);
      near.set(c.id, e);
    }
    const regHits = this.regressionHits({ symbols: an.addedSymbols.map((s) => s.name), deps: an.addedDeps }, files);
    // Staleness costs a git walk per file, so it is asked only about the records whose answer
    // shows up in this report: rejected approaches this diff brings back, and touched blocking
    // rules without a content check.
    const content = new ChangeContent(an.changes, opts.diffStatus?.texts);
    let vetoes = this.vetoHits(content, files);
    let staleIds = new Set<string>();
    if (opts.strict && opts.lastChange) {
      const ask = new Set([...vetoes.map((v) => v.decision), ...[...direct.values()].filter(({ c }) => c.severity === "blocking" && !effectiveForbids(c)).map(({ c }) => c.id)]);
      if (ask.size) staleIds = new Set(this.staleness(opts.lastChange, ask, undefined, true).map((s) => s.id));
      if (vetoes.some((v) => staleIds.has(v.decision))) vetoes = this.vetoHits(content, files, staleIds);
    }
    const redundant = this.redundantSymbols(an.addedSymbols, files, {
      movedFrom: [...an.filesRenamed.map((r) => r.from), ...an.filesDeleted],
      removedNames: new Set(an.removedSymbols.map((s) => s.name)),
      addedLines: an.addedLinesByFile,
    });
    const directReport: CheckDirect[] = [];
    const missingContent = diffContentGaps(diff, opts.diffStatus);
    // A rule corrected in the same change still covers the file's old text: what broke it before
    // the move is not new.
    const former = new Map<string, string[]>();
    if (renames.length) for (const f of opts.diffStatus?.rules ?? []) {
      try { former.set(f.name.replace(/\.json$/, ""), (JSON.parse(f.base) as Constraint).scope.filter((g) => renames.some((r) => r.before === g || pathMatchesGlob(r.before, g)))); } catch { /* a new rule */ }
    }
    for (const { c, files: fs } of direct.values()) {
      const forbids = effectiveForbids(c);
      if (forbids) {
        // CONTENT-MATCHED: decide by whether the change actually breaks the rule, not by bare
        // scope-touch. A change that touches the scope but keeps the rule is dropped (no noise).
        // A real hit blocks WITHOUT the staleness gate: content is verified per commit, so file
        // churn can't retract the teeth (dec_e0a36efbf5).
        const hit = this.judgeRule(content, former.get(c.id)?.length && c.scope.length ? { ...c, scope: [...c.scope, ...former.get(c.id)!] } : c, forbids, fs, missingContent);
        if (hit) directReport.push(hit);
        continue;
      }
      const stale = staleIds.has(c.id);
      // Touching a file isn't breaking its rule, and without a content check nothing here can
      // tell the two apart: the rule is listed for the reader and never fails the check.
      directReport.push({
        id: c.id, severity: c.severity ?? "advisory", statement: c.statement, rationale: c.rationale ?? "",
        files: fs, strictBlocks: false, ...draftMark(c), ...(holdsEverywhere(c.scope) ? { everywhere: true as const } : {}),
        downgrade: c.severity !== "blocking" || c.status === "draft" ? undefined : stale ? "stale" : isStrictBlocker(c, false) ? "no-content-check" : "low-confidence",
        why: this.causalChain(c.id),
      });
    }
    const moved = (entry: string, now: readonly string[]): boolean => onlyMoved(entry, now, renames, opts.diffStatus?.folderGone ?? (() => false));
    // The rules of the base count too: a change can't drop a rule and break it in one go.
    const { enforce, changes: ruleChanges } = judgeRuleFiles(opts.diffStatus?.rules ?? [], (id) => this.allRecs("constraints").find((c) => c.id === id), moved);
    for (const { rule: asWritten, how } of enforce) {
      const rule = this.readRenamed(asWritten);
      const forbids = effectiveForbids(rule);
      if (!forbids || directReport.some((d) => d.id === rule.id && d.strictBlocks)) continue;
      const covered = files.filter((f) => judged(rule, f) && scopeCovers(f, rule.scope));
      const hit = this.judgeRule(content, rule, forbids, covered, missingContent);
      if (!hit) continue;
      const at = directReport.findIndex((d) => d.id === rule.id);
      if (at >= 0) directReport.splice(at, 1);
      directReport.push({ ...hit, ruleChange: how });
    }
    // So do its signed decisions: what they rejected stays rejected in the change that drops them.
    const signed = judgeDecisionFiles(opts.diffStatus?.decisions ?? [], (id) => this.allRecs("decisions").find((d) => d.id === id), moved);
    ruleChanges.push(...signed.changes);
    for (const { decision: asWritten, how } of signed.enforce) {
      const decision = this.readRenamed(asWritten);
      const stale = opts.lastChange ? new Set(this.staleness(opts.lastChange, new Set([decision.id]), [decision]).map((s) => s.id)) : undefined;
      for (const hit of this.vetoHits(content, files, stale, undefined, [decision])) {
        const at = vetoes.findIndex((v) => v.decision === hit.decision && v.alternative === hit.alternative);
        if (!hit.blocks || vetoes[at]?.blocks) continue;
        if (at >= 0) vetoes.splice(at, 1);
        vetoes.push({ ...hit, ruleChange: how });
      }
    }
    const signoffs = judgeSignoffs(opts.diffStatus, moved);
    const unreadable = [this.json, ...(this.suppressPrivate ? [] : [this.privateJson, this.personalJson()])].flatMap((home) => home?.unreadableRecordFiles("constraints") ?? []);
    return {
      fileCount: files.filter((f) => !isMemoryFile(f)).length,
      ...(files.some(unreadLanguage) ? { unread: files.filter(unreadLanguage) } : {}),
      strict: opts.strict,
      ...(ruleChanges.length ? { ruleChanges } : {}),
      ...(signoffs.length ? { signoffs } : {}),
      ...(unreadable.length ? { unreadable: [...new Set(unreadable)].map((name) => `.hunch/${name}`) } : {}),
      direct: directReport,
      near: [...near.values()].map(({ c, via }) => ({ id: c.id, severity: c.severity ?? "advisory", statement: c.statement, via, ...draftMark(c) })),
      regressions: regHits.map((h) => ({ kind: h.kind, name: h.name, decision: h.decision, title: h.title, reason: h.reason, blocking: h.blocking })),
      vetoes: vetoes.map((v) => ({ decision: v.decision, title: v.title, alternative: v.alternative, chosen: v.chosen, tier: v.tier, evidence: v.evidence, blocking: v.blocks, by: v.by, ...(v.ruleChange !== undefined ? { ruleChange: v.ruleChange } : {}) })),
      redundant,
      strictBlockers: directReport.filter((d) => d.strictBlocks).length,
      regBlocking: regHits.filter((h) => h.blocking).length,
      vetoBlocking: vetoes.filter((v) => v.blocks).length,
    };
    } finally {
      this.suppressPrivate = prevSuppress;
    }
  }

  /** A content rule against a change: the report entry when it is broken, or blocking and not
   *  provably kept, else null. */
  private judgeRule(content: ChangeContent, c: Constraint, forbids: Forbids, files: string[], missing: DiffContentGaps | null): CheckDirect | null {
    const { broken, unseen } = content.judge(forbids, c.scope, files);
    const strictBlocks = isStrictBlocker(c, false);
    const entry = { id: c.id, severity: c.severity ?? "advisory", statement: c.statement, rationale: c.rationale ?? "", strictBlocks, ...draftMark(c), ...(holdsEverywhere(c.scope) ? { everywhere: true as const } : {}), why: this.causalChain(c.id) };
    const downgrade = c.severity === "blocking" && !strictBlocks && c.status !== "draft" ? "low-confidence" as const : undefined;
    if (broken.length) return { ...entry, files: broken.map((b) => b.file), broken: broken.map((b) => ({ file: b.file, evidence: b.match.evidence })), downgrade };
    // When the diff is truncated, git could not produce it, or a file could not be read, "no
    // added lines" is not evidence of compliance. A blocking rule over such a file fails closed
    // under the gate a proven hit would face (dec_20db57c576). Advisory/warning rules stay quiet.
    const cut = missing ? files.filter((f) => missing.missing(f)) : [];
    const dark = [...new Set([...cut, ...unseen])];
    if (c.severity !== "blocking" || !dark.length) return null;
    return { ...entry, files, downgrade, unevaluable: { reason: cut.length ? missing!.reason(cut) : "git shows no text for it and it could not be read", files: dark } };
  }

  /** Sprawl/"this already exists" guard (ADVISORY, never blocks). A symbol the diff
   *  ADDS whose name already exists in the indexed graph in a file NOT touched by the
   *  diff is a likely re-implementation the agent's local context window couldn't see.
   *  Read-only. Heuristic, so noise is controlled: top-level function/class/const only,
   *  name length ≥ 4, a stopword list of generic names, deduped, and capped. */
  redundantSymbols(
    added: Array<{ name: string; kind: string }>,
    files: string[],
    opts: { movedFrom?: string[]; removedNames?: Set<string>; addedLines?: ReadonlyMap<string, readonly string[]> } = {},
  ): Array<{ name: string; kind: string; existingFile: string }> {
    if (!added.length) return [];
    const KINDS = new Set(["function", "class", "const"]);
    const STOP = new Set([
      "index", "handler", "handlers", "default", "main", "run", "start", "stop", "setup", "init",
      "constructor", "render", "create", "update", "build", "parse", "load", "save", "next", "data",
      "value", "item", "items", "props", "state", "config", "options", "result", "route", "routes",
      "app", "server", "client", "test", "tests", "mock", "stub", "helper", "helpers", "util", "utils",
      "types", "schema", "constants", "common", "shared", "base", "model", "models", "view", "store",
    ]);
    // Match only against top-level VALUE declarations already in the graph. A method
    // (`obj.close()`) or the file node itself sharing a name is not a re-implementation.
    // ("variable" is kept for forward-compat; the current indexer emits arrow-fn consts
    // as "function", so const re-implementations are still matched.)
    const EXISTING_KINDS = new Set(["function", "class", "variable"]);
    // A symbol carried into a moved/deleted file is being relocated, not duplicated. The
    // changed-file list uses --diff-filter=ACMR, so a sub-threshold move (Add new + Delete
    // old) drops the old path — add the move-from / deleted paths back so their lingering
    // graph entries are not mistaken for a separate "existing" implementation.
    const changed = new Set(files);
    for (const p of opts.movedFrom ?? []) changed.add(p);
    const removedNames = opts.removedNames ?? new Set<string>();
    // Only compare within the diff's own top-level root(s). A name that also exists in a
    // test fixture or a separate sub-project (test/, vscode-extension/, site/) is not
    // sprawl in the source under change — different roots, different ownership.
    const roots = new Set(files.map((f) => f.split("/")[0]));
    // A test helper sharing a name with source is not sprawl, in either direction. Neither is a
    // name declared inside a function: only a declaration at the start of a line can be one.
    const topLevel = (name: string): boolean => {
      if (!opts.addedLines) return true;
      const word = new RegExp(`^(?=\\S)(?:[^\\s=(]+\\s+)+[*&]?${name.replace(/\$/g, "\\$")}(?![\\w$])`);
      return [...opts.addedLines].some(([file, lines]) => !isTestFile(file) && lines.some((l) => word.test(l)));
    };
    const symbols = this.allRecs("symbols");
    const out: Array<{ name: string; kind: string; existingFile: string }> = [];
    const seen = new Set<string>();
    for (const sc of added) {
      const name = sc.name;
      if (seen.has(name) || name.length < 4 || !KINDS.has(sc.kind) || STOP.has(name.toLowerCase())) continue;
      if (removedNames.has(name)) continue; // the same name was removed in this diff → moved, not duplicated
      if (!topLevel(name)) continue;
      const hit = symbols.find((s) => s.name === name && !isTestFile(s.file) && !changed.has(s.file) && EXISTING_KINDS.has(s.kind) && roots.has(s.file.split("/")[0]));
      if (hit) {
        seen.add(name);
        out.push({ name, kind: sc.kind, existingFile: hit.file });
        if (out.length >= 10) break;
      }
    }
    return out;
  }

  /** Time-travel: the decision history for a target — every decision touching it,
   *  newest-first, with its valid-time window and supersession links. Answers
   *  "what did we believe, and when/why did it change?" (hunch_timeline). */
  timeline(target: string): Decision[] {
    return this.why(target).decisions.sort((a, b) => (b.valid_from ?? b.date).localeCompare(a.valid_from ?? a.date));
  }

  /** Invalidate, don't delete: close an active constraint's valid-time window
   *  (status → "retired", valid_to → now) so `hunch check` and the strict hook
   *  stop enforcing it while its full history stays on record. The caller has
   *  already resolved `existing` (id lookup + already-retired refusal are the
   *  CLI's job, not this method's), so there is no internal re-lookup and no
   *  nullable return. Writes to whichever store already holds the record
   *  (`putWhereItLives`), so a public/private twin can never be forked. */
  retireConstraint(existing: Constraint): Constraint {
    // What it was going to replace stands as before.
    for (const old of replacedRules(this, existing.id)) this.putWhereItLives("constraints", { ...old, challenge: null });
    return this.putWhereItLives("constraints", retireRecord(existing, new Date().toISOString()));
  }

  /** Invalidate, don't delete (Zep edge-invalidation): close `oldId`'s valid-time
   *  window at the superseding decision's `valid_from`, mark it superseded + linked,
   *  and write a `supersedes` edge. Returns the updated old decision, or null if it
   *  doesn't exist. All writes are atomic via json.put (con_902759b3dc). */
  supersede(oldId: string, by: Decision): Decision | null {
    return this.supersedeIn(this.json, oldId, by);
  }

  /** Look up a decision by id in a SPECIFIC store — the public store, or the private
   *  overlay when `priv` is true — NOT the union. The capture guard uses this to know
   *  whether a supersede will actually close its target: `supersede`/`supersedePrivate`
   *  each look in only one store, so a cross-store supersede silently no-ops and would
   *  leave two live decisions on one topic. Returns undefined if absent (or no overlay). */
  decisionInStore(id: string, priv: boolean): Decision | undefined {
    const store = !priv ? this.json : this.keepsPersonal("decisions") ? this.personalJson() : this.privateJson;
    return store?.get("decisions", id);
  }

  /** Private-overlay counterpart of `supersede`: close + link the old decision inside
   *  the HUNCH_PRIVATE_DIR store, so a PRIVATE decision can supersede another private
   *  one (the MCP record path is private→private). A private write never mutates the
   *  committed public store. Returns null if no private store is configured or the old
   *  record isn't in it. */
  supersedePrivate(oldId: string, by: Decision): Decision | null {
    const target = this.isPersonal("decisions", by.id) ? this.personalJson() : this.privateJson;
    if (!target) return null;
    target.ensureDirs();
    return this.supersedeIn(target, oldId, by);
  }

  /** Shared body for supersede / supersedePrivate against a specific store. */
  private supersedeIn(json: JsonStore, oldId: string, by: Decision): Decision | null {
    const old = json.get("decisions", oldId);
    if (!old || old.id === by.id) return null;
    const closed: Decision = {
      ...old,
      status: "superseded",
      superseded_by: by.id,
      valid_to: old.valid_to ?? by.valid_from ?? null,
    };
    // Two people had replaced each one by the other: the one picked now is in force again.
    if (replacedInCircle([...json.loadAll("decisions").filter((d) => d.id !== by.id), by]).some((all) => all.some((d) => d.id === by.id) && all.some((d) => d.id === oldId))) json.put("decisions", reopened(by));
    json.put("decisions", closed);
    json.put("edges", supersedesEdge(by.id, oldId));
    return closed;
  }

  /** Regression Guard: detect a change RE-INTRODUCING something an in-force
   *  decision deliberately removed. Matches the added symbols/deps of a diff
   *  against the `retired` signal of decisions concerning the touched files. A hit
   *  is `blocking` when the retiring decision is tied to an ACTIVE blocking
   *  constraint (via source_decision) — that's the only case the strict guard
   *  fails the commit on; everything else is an advisory warning. */
  regressionHits(added: { symbols: string[]; deps: string[] }, files: string[]): RegressionHit[] {
    const addedSyms = new Set(added.symbols);
    const addedDeps = new Set(added.deps);
    if (!addedSyms.size && !addedDeps.size) return [];
    // Code is removed from code: sharing a document (a refreshed CLAUDE.md) relates nothing.
    const code = files.filter((f) => !isProse(f));
    const fileRelevant = (related: string[]) =>
      related.some((f) => !isProse(f) && code.some((x) => pathsRelated(x, f)));
    const decisions = this.told(this.allRecs("decisions"));
    // decisions tied to an active blocking constraint via source_decision
    const blockingDec = new Set(
      this.allRecs("constraints")
        .filter((c) => c.severity === "blocking" && c.status === "active" && c.source_decision)
        .map((c) => c.source_decision as string),
    );
    const out: RegressionHit[] = [];
    const seen = new Set<string>(); // dedup by kind+name: report each resurrected item once
    const add = (d: Decision, kind: RegressionHit["kind"], name: string) => {
      const key = `${kind}:${name}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ decision: d.id, title: d.title, kind, name, blocking: blockingDec.has(d.id), reason: d.decision || d.title });
    };
    // Blocking-linked decisions first, so a deduped hit keeps the higher-severity
    // attribution (the strict guard fails on `blocking`).
    const ordered = [...decisions].sort((a, b) => Number(blockingDec.has(b.id)) - Number(blockingDec.has(a.id)));
    for (const d of ordered) {
      // Only IN-FORCE decisions: re-adding what an OUTDATED (superseded), REJECTED, or
      // window-closed decision removed is not a regression against the current design.
      if (!isInForce(d)) continue;
      if (!d.retired.symbols.length && !d.retired.deps.length) continue;
      if (!fileRelevant(d.related_files)) continue;
      for (const s of d.retired.symbols) if (addedSyms.has(s)) add(d, "symbol", s);
      for (const dep of d.retired.deps) if (addedDeps.has(dep)) add(d, "dep", dep);
    }
    return out;
  }

  /** Veto Guard: detect a change RE-INTRODUCING an approach an in-force decision
   *  deliberately REJECTED (`decision.rejected_tripwires`). The counterpart to
   *  regressionHits, which only sees code that once existed — a rejected alternative
   *  never did. Precision-first ladder (dep > symbol > pattern); the semantic tier is
   *  advisory and lives elsewhere. A hit `blocks` only when isVetoBlocker passes (a
   *  human-confirmed tripwire on an in-force, non-stale decision — dec_a466655539).
   *  Read-only; shared by buildCheckReport. */
  vetoHits(change: ChangeContent | Pick<DiffAnalysis, "changes">, files: string[], staleDecisions: Set<string> = new Set(), gained?: readonly Gained[], decisions: Decision[] = this.allRecs("decisions")): VetoHit[] {
    const content = change instanceof ChangeContent ? change : new ChangeContent(change.changes);
    const out: VetoHit[] = [];
    const seen = new Set<string>(); // dedup: one hit per decision+alternative
    const facts = gained ?? gainedFacts(content, files), gate = draftGate(facts.flatMap((g) => g.facts), files);
    for (const d of this.told(decisions)) {
      if (!isInForce(d)) continue; // in-force only (excludes rejected + window-closed)
      if (!d.alternatives_rejected.length && !d.rejected_tripwires?.length) continue;
      for (const { tripwire, tier, evidence, files: where } of comebacks(d, content, files, facts, gate)) {
        const key = `${d.id}::${tripwire.alternative}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          decision: d.id,
          title: d.title,
          alternative: tripwire.alternative,
          chosen: d.decision || d.title,
          tier,
          evidence: [...evidence, ...where.slice(0, 3)],
          files: where,
          by: decidedBy(d),
          blocks: isVetoBlocker(d, tripwire, tier, staleDecisions.has(d.id)),
          why: d.caused_by_bug ? this.vetoWhy(d.caused_by_bug) : undefined,
        });
      }
    }
    return out;
  }

  /** Resolve a veto's causal citation: the bug whose root cause spawned the decision
   *  (decision → caused_by_bug). Distinct from causalChain, which is constraint-keyed. */
  private vetoWhy(bugId: string): VetoHit["why"] {
    const bug = this.suppressPrivate ? this.json.get("bugs", bugId) : this.getRec("bugs", bugId);
    return bug ? { bug: { id: bug.id, title: bug.title, root_cause: bug.root_cause } } : undefined;
  }

  /** Veto check for a LIVE edit (the agent pre-edit hook): the same ladder over one file's
   *  change. Freshness needs git lastChange (unavailable at edit time), so the staleness
   *  gate is skipped here — the commit/CI path applies it. */
  vetoForFileEdit(file: string, change: string[] | EditedFile): VetoHit[] {
    const f = toPosixTarget(file);
    return this.vetoHits(editContent(f, change), [f]);
  }

  /** The same for an edit of several files at once, so code that moves between them is no news. */
  vetoForEdits(edits: ReadonlyArray<{ target: string; change: EditedFile }>): VetoHit[] {
    const all = edits.map((e) => ({ file: toPosixTarget(e.target), change: e.change }));
    return this.vetoHits(editsContent(all), all.map((e) => e.file));
  }

  /** The symbols/deps an in-force decision deliberately RETIRED from a file — the
   *  agent-hook grounding ("don't re-add X here; dec_Y removed it"). No diff is
   *  available at edit time, so this surfaces the risk as context, not a block. */
  retiredForFile(file: string): RetiredNote[] {
    const out: RetiredNote[] = [];
    const defined = this.db.prepare(`SELECT 1 FROM symbols WHERE name = ? LIMIT 1`);
    for (const d of this.told(this.allRecs("decisions"))) {
      if (!isInForce(d)) continue;
      // Only what this very file lost, and only while no code has it back. A record without that detail says it only when
      // it is about one file.
      const lost = d.retired.by_file ? d.retired.by_file[file] : d.related_files.length === 1 && d.related_files[0] === file ? [...d.retired.symbols, ...d.retired.deps] : undefined;
      const names = (lost ?? []).filter((name) => !defined.get(name));
      if (!names.length) continue;
      out.push({ decision: d.id, title: d.title, symbols: names.filter((n) => !d.retired.deps.includes(n)), deps: names.filter((n) => d.retired.deps.includes(n)), files: d.related_files.length });
    }
    return out;
  }

  /** Bugs matching a symptom (FTS over bugs) or a symbol, with lineage (hunch_bug_lineage). */
  bugLineage(symptomOrSymbol: string, canRead?: (record: unknown) => boolean): Bug[] {
    const bugs = this.allRecs("bugs").filter(isReadBug).filter(canRead ?? (() => true));
    const direct = bugs.filter(
      (b) => b.affected_symbols.includes(symptomOrSymbol) || b.affected_files.includes(symptomOrSymbol),
    );
    if (direct.length) return direct;
    // fall back to fts over bug titles/symptoms
    const hits = this.search(symptomOrSymbol, 12, canRead ? bugs.map(b => b.id) : undefined).filter((h) => h.kind === "bugs").map((h) => h.ref);
    const byHit = bugs.filter((b) => hits.includes(b.id));
    if (byHit.length) return byHit;
    // last resort: naive substring over symptom/root_cause
    const q = symptomOrSymbol.toLowerCase();
    return bugs.filter((b) => `${b.title} ${b.symptom} ${b.root_cause}`.toLowerCase().includes(q));
  }

  /** Decisions captured from fix commits about a symptom or file. Most fixes never pass through
   *  `hunch test`, so no bug record holds them and a bug lookup alone would say "nothing". */
  pastFixes(symptomOrFile: string, limit = 5): Decision[] {
    const fixes = this.told().filter((d) => d.status !== "rejected" && (isFixSubject(d.title) || repairedIds(d).length > 0));
    const direct = fixes.filter((d) => d.related_files.includes(symptomOrFile));
    const hits = direct.length ? [] : this.search(symptomOrFile, 12, fixes.map((d) => d.id)).filter((h) => h.kind === "decisions").map((h) => h.ref);
    return (direct.length ? direct : fixes.filter((d) => hits.includes(d.id))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  }

  /** Findings about a symptom: an incident is usually saved as one, and a bug lookup alone would say "nothing". */
  pastFindings(symptom: string, limit = 3): Finding[] {
    const known = new Map(this.allRecs("findings").filter((f) => f.triage !== "stale").map((f) => [f.id, f]));
    if (!known.size) return [];
    return this.search(symptom, 12, [...known.keys()]).filter((h) => h.kind === "findings").flatMap((h) => known.get(h.ref) ?? []).slice(0, limit);
  }

  /** Ranked fragility report (hunch fragile). fragility = weighted churn + bugs + fan-in. */
  fragility(limit = 15): FragileNode[] {
    const syms = this.allRecs("symbols");
    const bugs = this.allRecs("bugs").filter(isReadBug);
    // bug counts per symbol from actual bug records (authoritative over stale metric)
    const bugBySym = new Map<string, number>();
    for (const b of bugs) for (const s of b.affected_symbols) bugBySym.set(s, (bugBySym.get(s) ?? 0) + 1);

    const maxChurn = Math.max(1, ...syms.map((s) => s.metrics.churn_90d));
    const maxFanIn = Math.max(1, ...syms.map((s) => s.metrics.fan_in));

    const scored = syms.map((s) => {
      const bugCount = Math.max(s.metrics.bug_count, bugBySym.get(s.id) ?? 0);
      const churnN = s.metrics.churn_90d / maxChurn;
      const fanInN = s.metrics.fan_in / maxFanIn;
      // weighted: bugs dominate, then churn, then centrality
      const score = 0.5 * Math.min(1, bugCount / 3) + 0.3 * churnN + 0.2 * fanInN;
      const evidence: string[] = [];
      if (bugCount) evidence.push(`${bugCount} bug(s)`);
      if (s.metrics.churn_90d) evidence.push(`churn ${s.metrics.churn_90d}/90d`);
      if (s.metrics.fan_in) evidence.push(`fan-in ${s.metrics.fan_in}`);
      return { id: s.id, file: s.file, name: s.name, score: round(score), churn_90d: s.metrics.churn_90d,
        bug_count: bugCount, fan_in: s.metrics.fan_in, evidence };
    });
    return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Convenience: load a single entity from JSON by id (any kind). */
  resolve(id: string): { kind: string; record: unknown } | undefined {
    for (const kind of ENTITY_KINDS) {
      const rec = this.suppressPrivate ? this.json.get(kind, id) : this.getRec(kind, id);
      if (rec) return { kind, record: rec };
    }
    return undefined;
  }

  /** Reviewed landscape slice for `target`. A relationship only counts when both
   *  ends are readable resources, so with none there is nothing to connect and the
   *  edges file (the code graph: tens of MB on a large repo) is not loaded at
   *  all. The pre-edit hook calls this on every edit. */
  private landscapeFor(target: string, canRead: (record: unknown) => boolean = () => true) {
    const resources = this.allRecs("resources").filter(canRead);
    return selectReviewedLandscape(resources, resources.length ? this.allRecs("edges").filter(canRead) : [], target);
  }

  /** All edges (for graph export). */
  allEdges(): Edge[] {
    return this.allRecs("edges");
  }

  /** Every file `staleness()` would ask `lastChange` about (for concurrent prefetch). */
  stalenessFiles(only?: ReadonlySet<string>): string[] {
    const asked = (id: string): boolean => !only || only.has(id);
    const all = new Set<string>();
    for (const d of this.allRecs("decisions")) if (asked(d.id) && d.provenance.last_verified) d.related_files.forEach((f) => all.add(f));
    for (const c of this.allRecs("constraints")) if (asked(c.id) && c.provenance.last_verified) this.filesNamedBy(c).forEach((f) => all.add(f));
    for (const f of this.allRecs("findings")) if (asked(f.id) && f.triage !== "resolved" && f.triage !== "stale") f.affected_files.forEach((x) => all.add(x));
    return [...all];
  }

  /** The files a rule names one by one. A rule for a folder or for everything is about whatever
   *  comes there: any commit at all would make it look out of date. */
  private filesNamedBy(c: Constraint): string[] {
    return included(c.scope).filter((g) => !/[*?{]/.test(g) && !this.isFolder(g.replace(/\/+$/, "")));
  }

  /** Drift detection (DESIGN §9 "staleness kills trust"): a decision/constraint
   *  is STALE when a file in its scope changed AFTER it was last verified. The
   *  caller supplies `lastChange(file) -> ISO date | ""` (git-backed). `only` limits the
   *  question to those ids; `folders` also asks about the rules for a whole folder, as the strict check
   *  does. A squash merge gives a branch's files a new date on the way in, and
   *  the record came in the same commit: that is no change after it. */
  staleness(lastChange: (file: string) => string, only?: ReadonlySet<string>, decisions: readonly Decision[] = this.allRecs("decisions"), folders = false): StaleRecord[] {
    return this.changedSince(lastChange, only, decisions, folders).filter((s) => !cameAlong(s, lastChange));
  }

  /** The first half of `staleness`, by the records' own dates alone. */
  changedSince(lastChange: (file: string) => string, only?: ReadonlySet<string>, decisions: readonly Decision[] = this.allRecs("decisions"), folders = false): StaleRecord[] {
    const out: StaleRecord[] = [];
    const check = (kind: string, id: string, files: readonly string[], verified: string | undefined) => {
      if (only && !only.has(id)) return;
      if (!verified) return; // never verified → not flagged as drift (it's just new)
      const vt = Date.parse(verified);
      if (Number.isNaN(vt)) return;
      let newest = "";
      for (const f of files) {
        const d = lastChange(f);
        if (d && Date.parse(d) > vt && d > newest) newest = d;
      }
      if (newest) out.push({ kind, id, last_verified: verified, changed_at: newest, files: files.slice(0, 8) });
    };
    for (const d of decisions) check("decision", d.id, d.related_files, d.provenance.last_verified);
    for (const c of this.allRecs("constraints")) check("constraint", c.id, folders ? included(c.scope) : this.filesNamedBy(c), c.provenance.last_verified);
    // A LIVE finding whose affected files changed after it was observed/verified may
    // be silently fixed (or worse) — flag for re-verification (re-run its method).
    for (const f of this.allRecs("findings")) {
      if (f.triage === "resolved" || f.triage === "stale") continue;
      check("finding", f.id, f.affected_files, f.provenance.last_verified ?? f.observed_at);
    }
    return out.sort((a, b) => b.changed_at.localeCompare(a.changed_at));
  }

  /** The Context Assembler (DESIGN §2.1/§6): the MINIMAL relevant Hunch slice for
   *  a task on `target`, ordered by what matters most — invariants first, then the
   *  why, then blast radius and bug history — trimmed to a rough token budget. */
  assembleContext(target: string, budget = 1500, opts: { asOf?: string; canRead?: (record: unknown) => boolean } = {}): AssembledContext {
    // Normalize before it reaches why()/liveFindingsFor() below (issue #299).
    target = repoRelativeTarget(target, this.paths.root);
    const w = this.why(target, opts);
    const symIds = w.symbols.map((s) => s.id);
    // A path is not a description: its parts ("src", "ts") as search words borrow other files' bugs.
    const bugs = w.bugs.length || this.isPathTarget(target) ? w.bugs : this.bugLineage(target, opts.canRead);

    const ctx: AssembledContext = {
      target,
      constraints: w.constraints,
      decisions: w.decisions,
      bugs,
      ...(bugs !== w.bugs && bugs.length ? { bugs_by_text: true } : {}),
      blast_radius: this.dependentsOfAny(symIds, 12),
      components: w.components,
      findings: this.liveFindingsFor(target).filter(opts.canRead ?? (() => true)).slice(0, 8),
      // Landscape records do not yet carry a valid-time window. A historical
      // query therefore withholds them instead of mixing current graph state
      // into an as-of memory envelope.
      landscape: opts.asOf ? undefined : this.landscapeFor(target, opts.canRead),
      budget_tokens: budget,
    };
    return ctx;
  }

  /** assembleContext, or for a phrase that names no file or symbol here the closest graph
   *  matches (`hits`). Whether to search is decided by what the target NAMES: a past bug that
   *  shares a word with the phrase must not stand in for every decision and rule about it. */
  contextFor(target: string, budget = 1500, opts: { asOf?: string } = {}): { ctx: AssembledContext; hits: SearchHit[]; named: boolean; files?: string[] } {
    const ctx = this.assembleContext(target, budget, opts);
    const named = !!(ctx.constraints.some((c) => !holdsEverywhere(c.scope)) || ctx.decisions.length || (ctx.bugs.length && !ctx.bugs_by_text) || ctx.blast_radius.length
      || ctx.findings.length || ctx.landscape?.resources.length || ctx.landscape?.relationships.length);
    if (named || opts.asOf || this.isPathTarget(ctx.target)) return { ctx, hits: [], named };
    const files = promptPaths(target, this.paths.root).filter((f) => this.isKnownPath(f)).slice(0, 3);
    const hits = this.withRecordsFor(files, this.rankedSearch(target, 8));
    if (!hits.length) return { ctx, hits, named };
    const record = this.toldRecords();
    const found = (kind: string): unknown[] => hits.filter((h) => h.kind === kind).map((h) => record(h.ref)).filter(Boolean);
    return {
      hits,
      named,
      files,
      ctx: {
        ...ctx,
        constraints: [...new Map([...found("constraints") as Constraint[], ...ctx.constraints].map((c) => [c.id, c])).values()],
        decisions: found("decisions") as Decision[],
        bugs: found("bugs") as Bug[],
        findings: found("findings") as Finding[],
      },
    };
  }

  /** The hits for a phrase that names files: what was recorded for those files goes first, and
   *  a few of their records come although no word of the phrase is in them. */
  private withRecordsFor(files: readonly string[], hits: SearchHit[]): SearchHit[] {
    if (!files.length) return hits;
    const own = new Map<string, SearchHit>(), few: SearchHit[] = [];
    for (const file of files) {
      const w = this.why(file);
      const take = (kind: string, records: ReadonlyArray<{ id: string; title: string }>, always: (id: string) => boolean = () => false): void => {
        let added = 0;
        for (const r of records) {
          const hit = { ref: r.id, kind, title: r.title, snippet: "", score: 0 };
          if (!own.has(r.id) && !hits.some((h) => h.ref === r.id) && (always(r.id) || added++ < RECORDS_PER_FILE)) few.push(hit);
          own.set(r.id, hit);
        }
      };
      const blocking = new Set(w.constraints.filter((c) => c.severity === "blocking").map((c) => c.id));
      take("constraints", w.constraints.map((c) => ({ id: c.id, title: c.statement })), (id) => blocking.has(id));
      take("decisions", w.decisions.filter((d) => isInForce(d) && d.related_files.includes(file) && (d.alternatives_rejected.length || d.topic || /agent_recorded|human_confirmed/.test(d.provenance.source))));
      take("bugs", w.bugs.filter((b) => b.affected_files.includes(file)));
      take("findings", this.liveFindingsFor(file));
    }
    return [...hits.filter((h) => own.has(h.ref)), ...few, ...hits.filter((h) => !own.has(h.ref))];
  }

  /** Whether `target` names a place in the repository, on record or not, rather than text to search for. */
  /** Whether a target is a word or a question: no file, symbol or component, so the rules for the
   *  whole project are no answer to it. */
  isQuestion(target: string, w: WhyResult): boolean {
    return !w.byId && !w.decisions.length && !w.bugs.length && !w.symbols.length && !w.components.length
      && w.constraints.every((c) => holdsEverywhere(c.scope)) && !this.isPathTarget(target) && !this.isFolder(target);
  }

  private isPathTarget(target: string): boolean {
    if (target.length > MAX_PATH_CHARS || /\s/.test(target)) return false;
    return this.isKnownPath(target) || (target.includes("/") && (/\.[a-z0-9]{1,8}$/i.test(target) || existsSync(join(this.paths.root, target))));
  }
}

/** The graph-served repo shape (hunch_structure) — orient without grep rounds. */
/** Source files the view leaves out because no parser reads them. */
interface Unread { unread?: UnreadLanguage[] }
const withUnread = (unread: UnreadLanguage[]): Unread => (unread.length ? { unread } : {});

/** Up to here each symbol's dependents are walked by themselves (dependentsOfAny). */
const WALK_EACH_SYMBOLS = 100;
/** Folders with more symbols than this are never listed file by file. */
const DIR_LISTED_SYMBOLS = 1500;
const DIR_BUSIEST_FILES = 40;
export const STRUCTURE_FILE_SYMBOLS = 8;
/** An outline is cut long before this many symbols; looking up callers for all of a generated
 *  file's 70,000 took minutes. */
const OUTLINE_CALLERS = 200;

export type StructureView =
  | Unread & { kind: "repo"; components: Array<{ id: string; name: string; responsibility: string; paths: string[] }>; dirs: Array<{ dir: string; files: number; symbols: number }> }
  /** `files`: all of them for a small folder, else the most connected; `total` counts all.
   *  `symbols` holds the busiest few of `count`. */
  | Unread & { kind: "dir"; dir: string; files: Array<{ file: string; fan_in: number; count: number; symbols: Array<{ name: string; kind: string; fan_in: number }> }>; total: { files: number; symbols: number }; subdirs: Array<{ dir: string; files: number; symbols: number }> }
  | { kind: "file"; file: string; symbols: Array<{ id: string; name: string; kind: string; loc: number; fan_in: number; fan_out: number; callers: string[] }> }
  | { kind: "symbol"; matches: Array<{ id: string; name: string; kind: string; file: string; fan_in: number; fan_out: number; callers: string[]; callees: string[] }> }
  /** `realFile`: the target IS a regular file in the working tree, it just has no
   *  indexed symbols — a different answer from "no such path" (#334). */
  /** `elsewhere`: indexed, but not in this working tree (another branch, or deleted). */
  | Unread & { kind: "none"; target: string; realFile?: boolean; elsewhere?: boolean };

export interface StaleRecord {
  kind: string;
  id: string;
  last_verified: string;
  changed_at: string;
  files: string[];
}

/** A diff re-introducing something a decision deliberately removed. */
export interface RegressionHit {
  decision: string;
  title: string;
  kind: "symbol" | "dep";
  name: string;
  /** True only when the retiring decision is tied to an active blocking invariant. */
  blocking: boolean;
  reason: string;
}

const draftMark = (c: Constraint): { draft?: true } => (c.status === "draft" ? { draft: true } : {});

/** A diff re-introducing an approach an in-force decision deliberately REJECTED. */
export interface VetoHit {
  decision: string;
  title: string;
  /** The rejected approach's text — the receipt headline. */
  alternative: string;
  /** What was chosen instead (decision.decision). */
  chosen: string;
  tier: VetoTier;
  evidence: string[];
  /** The files it was found in. */
  files: string[];
  /** Who decided and when, in words. */
  by: string;
  /** True only when the matched tripwire is human-confirmed, in-force, non-stale. */
  blocks: boolean;
  why?: { bug?: { id: string; title: string; root_cause: string } };
  /** A decision of the base, held against the change that did this to it. */
  ruleChange?: string;
}

/** What an in-force decision retired from a file (agent-hook grounding). */
export interface RetiredNote {
  decision: string;
  title: string;
  symbols: string[];
  deps: string[];
  /** How many files that change touched. */
  files: number;
}

export interface AssembledContext {
  target: string;
  constraints: Constraint[];
  decisions: Decision[];
  bugs: Bug[];
  /** The bugs share words with the target; none is anchored to it. */
  bugs_by_text?: boolean;
  blast_radius: Array<{ id: string; depth: number; via: string }>;
  components: Component[];
  findings: Finding[];
  /** Current, explicitly reviewed Engineering Landscape orientation. */
  landscape?: ReviewedLandscapeSelection;
  budget_tokens: number;
}

interface IndexMarks { base: string; source: string; kinds: Record<string, string> }

/** The SQL tables a kind owns beside its `search` rows; a kind without any rides on search. */
const KIND_TABLES: Partial<Record<EntityKind, readonly string[]>> = {
  components: ["components"], resources: ["resources"], edges: ["edges", "resource_relationships"], symbols: ["symbols"],
  decisions: ["decisions"], bugs: ["bugs"], constraints: ["constraints"],
};

/** FTS body of a task record: lesson/application/save record ids, touched files,
 *  state and coverage, so "what did an agent do around X" and a record id both hit.
 *  Shared by reindex() and reindexTask() so the two can never index differently. */
function taskSearchBody(t: TaskRecord): string {
  return `${t.lessons.map((l) => `${l.record_id} ${l.title}`).join(" ")} ${t.applied.map((a) => a.record_id).join(" ")} ${t.saved.map((s) => s.record_id).join(" ")} ${t.files.join(" ")} ${t.state} ${t.coverage}`;
}

/** Most file paths a record contributes to its search text: enough to situate it,
 *  bounded so a decision touching hundreds of files can't drown its own prose in bm25
 *  length normalization or the embedding window. */
const SEARCH_CONTEXT_FILE_CAP = 12;

/** Deterministic "contextual retrieval" text for a decision (no LLM): its prose, then
 *  a short context block naming what situates it — the topic anchor, the related
 *  components by NAME (ids resolved through `compNames`; an unknown id is kept as-is),
 *  related file paths (capped; the porter/unicode61 tokenizer splits a path into its
 *  dir and basename terms), and the alternatives it rejected — so a decision is found
 *  by "why not Redis?", its topic key, or a file it governs, even when none of those
 *  words appear in its prose. Appended rather than prepended so the cosine-path
 *  snippet (body head) stays the decision's own prose.
 *
 *  This is the ONE text the decision's `search` row carries; searchDocs() reads that
 *  row back for embeddings and embedHash(), so FTS, vectors and the reconcile hash
 *  can never disagree — changing this text re-embeds on the next reindex. */
export function decisionSearchBody(d: Decision, compNames: ReadonlyMap<string, string> = new Map()): string {
  const prose = `${d.context} ${d.decision} ${d.consequences.join(" ")}${d.english ? ` ${d.english}` : ""}`;
  const ctx: string[] = [];
  if (d.topic) ctx.push(`Topic: ${d.topic}.`);
  const comps = [...new Set(d.related_components.map((id) => compNames.get(id) ?? id))];
  if (comps.length) ctx.push(`Components: ${comps.join(", ")}.`);
  if (d.related_files.length) ctx.push(`Files: ${d.related_files.slice(0, SEARCH_CONTEXT_FILE_CAP).join(" ")}.`);
  if (d.alternatives_rejected.length) ctx.push(`Rejected: ${d.alternatives_rejected.join("; ")}.`);
  return ctx.length ? `${prose}\n${ctx.join(" ")}` : prose;
}

/** Bug search text: symptom + root cause, plus the affected file paths (capped) so a
 *  bug is findable by the file it lives in — same contextual rule as decisions. */
export function bugSearchBody(b: Bug): string {
  const prose = `${b.symptom} ${b.root_cause}`;
  return b.affected_files.length ? `${prose}\nFiles: ${b.affected_files.slice(0, SEARCH_CONTEXT_FILE_CAP).join(" ")}.` : prose;
}

/** True when two sourceStamp() values differ at most in their `tasks:` segments
 *  (either home). The stamp is `<public>::<overlay>`, each a `|`-joined list of
 *  `<name>:<marker>` segments in a fixed order. */
function onlyTasksMoved(before: string, after: string): boolean {
  const segs = (s: string) => s.split("::").flatMap((home, h) => home.split("|").map((seg) => `${h}/${seg}`));
  const a = segs(before), b = segs(after);
  if (a.length !== b.length) return false;
  return a.every((seg, i) => seg === b[i] || (seg.startsWith(`${seg[0]}/tasks:`) && b[i]!.startsWith(`${seg[0]}/tasks:`)));
}

function sev(s: string): number {
  return ({ blocking: 3, warning: 2, advisory: 1 } as Record<string, number>)[s] ?? 0;
}

const SEV_FINDING: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

/** Is a valid-time window open at `asOf`? `valid_from` undefined = always-started
 *  (legacy records). `valid_to` null = still in force. `asOf` undefined disables
 *  filtering (the history-inclusive default). Half-open [from, to) so a record and
 *  the one that supersedes it never both match at the supersession instant. */
/** Do two repo paths refer to the same file? Exact match, or one is a trailing
 *  path-SEGMENT suffix of the other (e.g. "x.ts" vs "src/x.ts") — anchored at a
 *  "/" boundary so "re.ts" never matches "store.ts" (the bare-endsWith hazard). */
function inWindow(valid_from: string | undefined, valid_to: string | null | undefined, asOf: string | undefined): boolean {
  if (!asOf) return true;
  if (valid_from && valid_from > asOf) return false;
  if (valid_to != null && asOf >= valid_to) return false;
  return true;
}
const links = (list: readonly Decision[] = []): WhyChainLink[] => list.map((d) => ({ id: d.id, status: d.status, title: d.title }));
/** A decision's supersedes/superseded_by chain over `decs` (the readable, already
 *  in-effect decisions), oldest first, cycle-guarded. `d` is the record as shown. */
function supersessionChain(d: Decision, decs: ReadonlyMap<string, Decision>): WhyChainLink[] {
  const seen = new Set([d.id]);
  const back: Decision[] = [];
  for (let cur = d.supersedes ? decs.get(d.supersedes) : undefined; cur && !seen.has(cur.id); cur = cur.supersedes ? decs.get(cur.supersedes) : undefined) {
    seen.add(cur.id); back.unshift(cur);
  }
  const fwd: Decision[] = [];
  for (let cur = d.superseded_by ? decs.get(d.superseded_by) : undefined; cur && !seen.has(cur.id); cur = cur.superseded_by ? decs.get(cur.superseded_by) : undefined) {
    seen.add(cur.id); fwd.push(cur);
  }
  return [...back, d, ...fwd].map((x) => ({ id: x.id, status: x.status, title: x.title }));
}
/** The decision that answers "what is the rule now" for a superseded `d`: its topic's
 *  single live decision when it has a topic, otherwise the end of its superseded_by
 *  chain when that end is still in force. Null when the graph has no unambiguous one. */
export function liveSuccessor(d: Decision, byId: ReadonlyMap<string, Decision>, all: readonly Decision[]): { decision: Decision; via: "topic" | "chain" } | null {
  if (d.topic) {
    const cur = currentForTopic(all, d.topic);
    if (cur) return { decision: cur, via: "topic" };
    // A collision has no single answer; an empty topic just means the successor was
    // recorded without one, so its superseded_by link is still the authority.
    if (liveForTopic(all, d.topic).length > 1) return null;
  }
  const seen = new Set([d.id]);
  let end: Decision | undefined;
  for (let cur = d.superseded_by ? byId.get(d.superseded_by) : undefined; cur && !seen.has(cur.id); cur = cur.superseded_by ? byId.get(cur.superseded_by) : undefined) {
    seen.add(cur.id); end = cur;
  }
  if (!end || !isLive(end)) return null;
  // The chain end is one side of its own topic's collision: still no single answer.
  if (end.topic && liveForTopic(all, end.topic).length > 1) return null;
  return { decision: end, via: "chain" };
}
function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// --- semantic-search helpers ---------------------------------------------

/** RRF tuning (env-overridable). Lexical weight ≥ semantic ≥ graph: exact matches
 *  win ties, semantic adds paraphrase recall, and the graph stream adds the
 *  dependency-neighbor evidence a "why" question needs across files. The graph
 *  weight is conservative + measurement-gated (set HUNCH_RRF_W_GRAPH=0 to disable);
 *  GAMMA only decays a neighbor's cross-seed support, so its absolute value is
 *  normalized away by the rank-based fusion. */
const RRF_K = numEnv("HUNCH_RRF_K", 60);
const RRF_W_FTS = numEnv("HUNCH_RRF_W_FTS", 1);
const RRF_W_SEM = numEnv("HUNCH_RRF_W_SEM", 0.7);
const RRF_W_GRAPH = numEnv("HUNCH_RRF_W_GRAPH", 0.5);
const GRAPH_GAMMA = Math.min(1, numEnv("HUNCH_GRAPH_GAMMA", 0.25));
const GRAPH_DEPTH_HARD_MAX = 8;
const GRAPH_NODE_HARD_MAX = 500;
const GRAPH_TOKEN_HARD_MAX = 100_000;
const GRAPH_MAX_DEPTH = boundedWhole(numEnv("HUNCH_GRAPH_MAX_DEPTH", 2), 2, GRAPH_DEPTH_HARD_MAX);
const GRAPH_NODE_CAP = boundedWhole(numEnv("HUNCH_GRAPH_NODE_CAP", 50), 50, GRAPH_NODE_HARD_MAX);
const GRAPH_TOKEN_CAP = boundedWhole(numEnv("HUNCH_GRAPH_TOKEN_CAP", 2_000), 2_000, GRAPH_TOKEN_HARD_MAX);

/** Prior tuning: how far a trust weight may move a hit from its FUSED position.
 *  SCALE maps the weight's realistic span onto positions (this repo's own decisions
 *  span w 0.48…1.0, so ×12 reaches the clamp at the low end); MAX_PRIOR_SHIFT is the
 *  hard bound that keeps the prior a dimmer rather than the primary sort key — see
 *  rerankByPriors for the measurement that fixed it at 4. */
const PRIOR_SHIFT_SCALE = numEnv("HUNCH_PRIOR_SHIFT_SCALE", 12);
const MAX_PRIOR_SHIFT = numEnv("HUNCH_MAX_PRIOR_SHIFT", 4);
/** Positions a superseded/retired/rejected record drops BEYOND the trust clamp. Inside the
 *  clamp, liveness (×0.6 → 4.8) always saturated it, so a dead record got the same +4 as
 *  any old or non-human live record and fused order alone decided between them. A dead
 *  record now shifts MAX_PRIOR_SHIFT + this (6): 2 breaks that tie by one fused rank, and
 *  the own-successor case is handled separately by successor placement. Still well inside
 *  an 8-hit page. Set HUNCH_DEAD_PRIOR_SHIFT=0 to restore the old flat +4. */
const DEAD_PRIOR_SHIFT = numEnv("HUNCH_DEAD_PRIOR_SHIFT", 2);
/** A stale anchored decision stays visible and authoritative; it moves down by at most the shared prior clamp. */
const STALE_DECISION_PRIOR_WEIGHT = Math.min(1, numEnv("HUNCH_STALE_DECISION_PRIOR_WEIGHT", 0.8));
const DECISION_FRESHNESS_SCOPE_QUERY_CAP = 256;
const DECISION_FRESHNESS_SCOPE_CACHE_CAP = 512;
const DECISION_FRESHNESS_PATH_CACHE_CAP = 4_096;
/** Memory-record prior: a "why" question is answered by RECORDED INTENT (decisions,
 *  constraints, bugs, runbooks, policies), not by the code symbols that merely share
 *  its vocabulary. Symbols carry a neutral prior (priorMeta -> null), so on a graph
 *  with thousands of indexed symbols a lexical tie let them occupy the whole top-k
 *  and bury the one live decision — including a topic-chain successor that promotion
 *  had correctly injected just below the cut line. This lifts memory records by a
 *  bounded number of positions; it never EXCLUDES a kind (a symbol-name query still
 *  returns symbols, and a constraint stays reachable), it only breaks the tie toward
 *  intent. The task-report additions diluted one previously reachable decision:
 *  on the same memory corpus, 12 positions gave Recall@10 8/11 (MRR .470);
 *  16 restores 9/11 (.483), preserving the existing floor and exact-symbol controls.
 *  This is bounded calibration, not immunity to arbitrary corpus growth.
 *  Set HUNCH_MEMORY_PRIOR_SHIFT=0 to disable. */
const MEMORY_PRIOR_SHIFT = numEnv("HUNCH_MEMORY_PRIOR_SHIFT", 16);
/** Of each kind, how many records of a file a phrase naming it brings without a shared word. */
const RECORDS_PER_FILE = 2;
/** What people wrote down, ranked by how much of a query it answers. */
const SCORED_KINDS = ["decisions", "constraints", "bugs", "findings", "runbooks", "policies"] as const;
const isScoredKind = (kind: string): boolean => (SCORED_KINDS as readonly string[]).includes(kind);
const MEMORY_KINDS = new Set<string>([...SCORED_KINDS, ...STATE_KINDS]);
/** State-of-record ordering in the RAW search path: a nuryel.state/1 history hit (superseded
 *  derived, done/cancelled commitment, failed receipt, retired entity) keeps this fraction of
 *  its bm25 score (bm25 is negative, so scaling toward 0 demotes). 0.5 keeps the previous
 *  summary of a subject one query away while the current one leads; hybridSearch adds the
 *  bounded liveness prior on top. Set HUNCH_STATE_HISTORY_SCORE_FACTOR=1 to disable. */
const STATE_HISTORY_SCORE_FACTOR = Math.max(0, Math.min(1, numEnv("HUNCH_STATE_HISTORY_SCORE_FACTOR", 0.5)));
/** An exact subject match in stateSlice() leads regardless of bm25 (which is never below this). */
const STATE_EXACT_SUBJECT_SCORE = -1_000_000;
/** AND contract for stateSlice(): every query token appears (as a prefix) in the record's doc. */
function allTokensPresent(tokens: readonly string[], doc: { title: string; body: string }): boolean {
  if (!tokens.length) return false;
  const words = `${doc.title} ${doc.body}`.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  return tokens.every((t) => words.some((w) => w.startsWith(t)));
}
function freshnessScopeMatches(path: string, scope: string): boolean {
  try {
    return pathsRelated(path, scope) || pathMatchesGlob(path, scope);
  } catch {
    return false;
  }
}
function numEnv(name: string, dflt: number): number {
  const v = Number(process.env[name]);
  // >= 0, not > 0: zero is the documented kill-switch (HUNCH_RRF_W_*=0 disables
  // a stream); rejecting it silently re-enabled the default weight (issue #33).
  return Number.isFinite(v) && v >= 0 ? v : dflt;
}

function boundedWhole(value: number | undefined, dflt: number, hardMax: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) return dflt;
  return Math.min(Math.floor(value), hardMax);
}

function isGraphContextRef(ref: string): boolean {
  return ref.startsWith("sym_") || ref.startsWith("cmp_");
}

function compareRefs(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function estimatedSearchHitTokens(hit: Pick<SearchHit, "ref" | "kind" | "title" | "snippet">): number {
  return Math.max(1, Math.ceil([...`${hit.kind} ${hit.ref}\n${hit.title}\n${hit.snippet}`].length / 4));
}

/** Pack a vector's exact bytes for SQLite. Explicit offset+length so a SUBARRAY
 *  view (byteOffset != 0) writes only its slice, not the whole backing buffer.
 *  node:sqlite copies on bind, so the returned view never aliases the row. */
function vecToBlob(v: Float32Array): Buffer {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
}

/** Decode a stored BLOB into an ALIGNED Float32Array — copy bytes into a fresh
 *  ArrayBuffer rather than viewing the (possibly mis-aligned, pooled) Buffer,
 *  which would throw RangeError on a non-4-multiple byteOffset. */
function blobToVec(buf: Uint8Array, dim: number): Float32Array {
  const ab = new ArrayBuffer(dim * 4);
  new Uint8Array(ab).set(new Uint8Array(buf.buffer, buf.byteOffset, dim * 4));
  return new Float32Array(ab);
}

/** A record matching less than a third as well as the best one shares a chance word with the
 *  query. Memory and code are measured apart (a symbol is one short title, which bm25 favours);
 *  state records are not cut, their score already carries a penalty for age. */
const RELEVANCE_FLOOR = 1 / 3;
const MIN_SCORED_INDEX = 20;
function relevantHits(hits: SearchHit[]): SearchHit[] {
  const best = { memory: 0, code: 0 };
  const group = (h: SearchHit): "memory" | "code" => MEMORY_KINDS.has(h.kind) ? "memory" : "code";
  for (const h of hits) best[group(h)] = Math.min(best[group(h)], h.score);
  return hits.filter((h) => isStateKind(h.kind) || h.score <= best[group(h)] * RELEVANCE_FLOOR);
}

const MAX_SEARCH_TERMS = 64;
const MAX_COUNTED_TERMS = 5_000;

/** The words of a query worth looking up, once each: sentence words ("the", "should") and those
 *  that hand out a job ("add", "fix") say nothing about the subject. A query of only such words
 *  keeps them. */
function searchTerms(q: string): string[] {
  // Unicode word chars so accented/non-Latin terms still tokenize for FTS.
  const terms = [...new Set((q.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).flatMap((term) => (isUnspaced(term) ? unspacedWords(term) : [term])))];
  const telling = terms.filter((t) => !SENTENCE_WORDS.has(t));
  return telling.length ? telling : terms;
}
const SENTENCE_WORDS: ReadonlySet<string> = new Set((
  "a an and are as at be been but by can could did do does for from had has have how i if in into is it its me my not of on or our "
  + "s should so t that the their them then there these they this those to us was we were what when where which who why will with would you your "
  + "add fix let make need please tell want"
).split(" "));
