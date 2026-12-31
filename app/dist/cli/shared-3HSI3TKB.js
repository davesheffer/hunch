import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  externalImportNodeId,
  externalPackage,
  indexRepo,
  resolveRelativeImport,
  withFileImports
} from "./shared-GPIGIWGS.js";
import {
  BEHAVIOR_MUTATION_ENGINE,
  BEHAVIOR_POLICY_EVALUATOR,
  DataClassSchema,
  EvidenceEventSchema,
  MUTATION_ENGINE,
  MutationReceiptSchema,
  POLICY_EVALUATOR,
  POLICY_IR_VERSION,
  PolicyEvaluationSchema,
  PolicyProofSchema,
  PolicyRepository,
  PolicySpecSchema,
  ProofPlanSchema,
  ReplayReceiptSchema,
  StructuralDeltaSchema,
  assertCompositionBinding,
  assessHistoryDispositions,
  canonicalHash,
  canonicalJson,
  compileHistoryDisposition,
  compileProofCorpus,
  compileShadowDisposition,
  compileShadowEvaluation,
  compositionDescendants,
  currentHistoryDispositions,
  currentShadowDispositions,
  exceptionScopeIsNarrower,
  oppositeExceptionAssertions,
  policyCompositionBinding,
  policyId,
  policyProofHash,
  policySemanticHash,
  proofEvaluationHash,
  proofId,
  proofPlanContentHash,
  scoreShadowPrecision
} from "./shared-SVFQPB2O.js";
import {
  HunchStore
} from "./shared-JQ7LE4GJ.js";
import {
  commitChanges,
  commitMeta,
  fileAtRef,
  firstParent,
  foreignRepoEnv,
  headSha,
  revExists,
  revParse,
  stableRepositoryName
} from "./shared-IY3PERCQ.js";
import {
  ComponentSchema,
  EdgeSchema,
  SymbolSchema,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  compareCodeUnits,
  shortHash,
  symbolId
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  attributeCalls,
  parseSource
} from "./shared-6NCHS5IK.js";
import {
  CODE_EXTENSIONS,
  isParserLoadError
} from "./shared-TOJPP3YW.js";
import {
  hunchPathsForDir,
  pathMatchesGlob
} from "./shared-RMPEXU5T.js";

// src/constitution/service.ts
import { spawnSync as spawnSync5 } from "node:child_process";

// src/constitution/replacementFreeGit.ts
import { execFileSync, spawnSync } from "node:child_process";
function replacementFreeGitEnvironment(source = process.env) {
  return {
    ...foreignRepoEnv(source),
    GIT_NO_REPLACE_OBJECTS: "1"
  };
}
function gitText(root, args, maxBuffer = 64 * 1024 * 1024) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env: replacementFreeGitEnvironment(),
    maxBuffer,
    stdio: ["ignore", "pipe", "ignore"]
  }).trim();
}
function gitTextSafe(root, args, maxBuffer) {
  try {
    return gitText(root, args, maxBuffer);
  } catch {
    return "";
  }
}
function replacementFreeExactCommit(root, ref) {
  const oid = gitTextSafe(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).toLowerCase();
  return /^[0-9a-f]{40,64}$/.test(oid) ? oid : null;
}
function replacementFreeCommitFiles(root, commit) {
  const out = gitTextSafe(root, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", commit]);
  return out ? out.split("\n").filter(Boolean) : [];
}
function replacementFreeFirstCommitForFile(root, file) {
  const added = gitTextSafe(root, ["log", "--diff-filter=A", "--format=%H", "--", file]).split("\n").find(Boolean);
  if (added) return added;
  return gitTextSafe(root, ["log", "--reverse", "--format=%H", "--", file]).split("\n").find(Boolean) ?? "";
}
function replacementFreeIsAncestorOrSame(root, ancestor, descendant) {
  if (ancestor === descendant) return true;
  return spawnSync("git", ["-C", root, "merge-base", "--is-ancestor", ancestor, descendant], {
    env: replacementFreeGitEnvironment(),
    stdio: "ignore"
  }).status === 0;
}

// src/constitution/compiler.ts
function selector(ref) {
  if (ref.startsWith("symbol-id:") || ref.startsWith("symbol:")) return { selector: ref };
  return { selector: ref.startsWith("sym_") ? `symbol-id:${ref}` : `symbol:${ref}` };
}
function compileAssertion(predicate, through) {
  if (predicate.assert === "exists") return { kind: "exists", subject: selector(predicate.subject) };
  if (!predicate.object) throw new Error(`legacy ${predicate.assert} predicate has no object`);
  const relation = {
    // Legacy conformance deliberately treated calls/imports as one unified graph.
    // Preserve that verdict exactly in the bridge instead of pretending edge-type
    // precision already exists.
    edges: ["calls", "imports", "depends_on", "contains"],
    transitive: predicate.transitive,
    max_depth: predicate.transitive ? 6 : 1
  };
  const negative = predicate.assert === "not-calls" || predicate.assert === "not-imports";
  if (through) {
    if (!negative) throw new Error("--through can only upgrade a not-calls/not-imports boundary into must-pass-through");
    return {
      kind: "must-pass-through",
      subject: selector(predicate.subject),
      relation: { ...relation, transitive: true, max_depth: 6 },
      via: selector(through),
      object: selector(predicate.object)
    };
  }
  return {
    kind: negative ? "not-reaches" : "reaches",
    subject: selector(predicate.subject),
    relation,
    object: selector(predicate.object)
  };
}
function compileDecisionRecord(store, source, isPrivate, opts = {}) {
  if (source.status === "rejected" || source.status === "superseded" || source.superseded_by) {
    throw new Error(`decision ${source.id} is not in force`);
  }
  if (source.conformance?.length !== 1) {
    throw new Error(`Gate G1 compiles exactly one structured conformance predicate; ${source.id} has ${source.conformance?.length ?? 0}`);
  }
  const assertion = compileAssertion(source.conformance[0], opts.through);
  if (isPrivate && !store.hasPrivate) throw new Error("private compilation needs a configured Hunch private overlay");
  const now = opts.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const id = policyId({ source: source.id, assertion });
  const policy = PolicySpecSchema.parse({
    id,
    topic: source.topic ?? `decision.${source.id}`,
    ir_version: POLICY_IR_VERSION,
    revision: 1,
    state: "compiled",
    statement: source.title,
    rationale: source.context || source.decision,
    scope: {
      repos: [],
      paths: source.related_files.filter((f) => !f.startsWith("private:")),
      components: [...source.related_components]
    },
    assertion,
    severity: "warning",
    surfaces: ["cli", "mcp", "ci"],
    authority: null,
    evidence: [source.id, ...source.caused_by_bug ? [source.caused_by_bug] : []],
    proof: null,
    reversal_conditions: [`Source decision ${source.id} is superseded or explicitly retired.`],
    supersedes: null,
    superseded_by: null,
    valid_from: null,
    valid_to: null,
    data_class: isPrivate ? "private" : "public",
    limitations: [
      "TypeScript/JavaScript static graph only in Gate G1.",
      "Dynamic calls and runtime dependency injection are not covered.",
      ...opts.through ? [] : ["Legacy bridge preserves unified calls/imports/depends_on/contains reachability semantics."]
    ],
    legacy_refs: [source.id],
    audit: [{ action: "compiled", actor_kind: "system", actor: "hunch:deterministic-compiler", at: now, reason: "Compiled from one structured Decision.conformance predicate.", proof: null }],
    created_at: now,
    updated_at: now,
    provenance: { source: "derived", confidence: 1, evidence: [source.id], last_verified: now }
  });
  return { policy, private: isPrivate, source };
}
function compileDecisionPolicy(store, decisionId, opts = {}) {
  const source = store.sharedRec("decisions", decisionId);
  if (!source) throw new Error(`decision ${decisionId} not found`);
  const isPrivate = !!opts.private || !!store.overlayRec("decisions", decisionId);
  return compileDecisionRecord(store, source, isPrivate, { through: opts.through, now: opts.now });
}
function compileStructuralPolicy(store, input) {
  const isPrivate = input.dataClass !== "public";
  if (isPrivate && !store.hasPrivate) throw new Error("private structural compilation needs a configured Hunch private overlay");
  const now = input.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const externalImport = input.assertion.kind === "not-reaches" && input.assertion.relation.edges.length === 1 && input.assertion.relation.edges[0] === "imports" && input.assertion.object.selector.startsWith("external:");
  const componentRelation = input.assertion.kind !== "exists" && input.assertion.kind !== "executable-behavior" && input.assertion.relation.edges.length === 1 && input.assertion.relation.edges[0] === "depends_on" && input.assertion.subject.selector.startsWith("component");
  const id = policyId({ assertion: input.assertion, scope: input.scope, data_class: input.dataClass });
  const policy = PolicySpecSchema.parse({
    id,
    topic: input.source.topic ?? `decision.${input.source.id}`,
    ir_version: POLICY_IR_VERSION,
    revision: 1,
    state: "compiled",
    statement: input.source.title,
    rationale: input.source.context || input.source.decision,
    scope: input.scope,
    assertion: input.assertion,
    severity: "warning",
    surfaces: ["cli", "mcp", "ci"],
    authority: null,
    evidence: [input.source.id, input.evidenceId, `commit:${input.commit}`],
    proof: null,
    reversal_conditions: [`Source decision ${input.source.id} is superseded or the structural interpretation is rejected.`],
    supersedes: null,
    superseded_by: null,
    valid_from: null,
    valid_to: null,
    data_class: input.dataClass,
    limitations: [
      "Inferred from one exact first-parent Git structural delta; replay coverage is established only by a later plan-bound proof.",
      externalImport ? "Scope is intentionally limited to the changed file and anchored to one stable symbol in that file." : componentRelation ? "Scope is intentionally limited to the exact source and target components resolved from one relative static import." : "Scope is intentionally limited to the changed caller or introduced-symbol file.",
      externalImport ? "TypeScript/JavaScript static ESM import/export specifiers only; require(), dynamic import(), package aliases, and runtime loading are not covered." : componentRelation ? "TypeScript/JavaScript static relative ESM import/export specifiers only; aliases, absolute paths, import maps, require(), dynamic import(), and runtime loading are not covered." : "TypeScript/JavaScript static calls only; dynamic calls and runtime dependency injection are not covered."
    ],
    candidate: input.candidate,
    legacy_refs: [input.source.id],
    audit: [{
      action: "compiled",
      actor_kind: "system",
      actor: "hunch:structural-delta-compiler",
      at: now,
      reason: `Compiled from one unambiguous assertion enumerated by evidence ${input.evidenceId}.`,
      proof: null
    }],
    created_at: now,
    updated_at: now,
    provenance: {
      source: "derived",
      confidence: 0.8,
      evidence: [input.source.id, input.evidenceId, `commit:${input.commit}`],
      last_verified: now
    }
  });
  return { policy, private: isPrivate };
}

// src/constitution/evaluator.ts
import { basename as basename3 } from "node:path";

// src/constitution/behaviorEvaluator.ts
import { execFileSync as execFileSync5, spawnSync as spawnSync4 } from "node:child_process";
import { dirname as dirname3, join as join5 } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync as existsSync4, mkdirSync as mkdirSync5, mkdtempSync as mkdtempSync3, rmSync as rmSync5, writeFileSync as writeFileSync3 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";

// src/constitution/behaviorDependencies.ts
import { execFileSync as execFileSync4, spawnSync as spawnSync2 } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync as closeSync2,
  constants as fsConstants,
  copyFileSync,
  existsSync as existsSync3,
  lstatSync,
  mkdirSync as mkdirSync3,
  openSync as openSync2,
  readFileSync as readFileSync3,
  readlinkSync,
  readSync,
  readdirSync,
  realpathSync,
  rmSync as rmSync4,
  statSync as statSync2,
  symlinkSync
} from "node:fs";
import { basename as basename2, dirname, isAbsolute, join as join4, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";

// src/constitution/replay.ts
import { execFileSync as execFileSync3, spawn } from "node:child_process";
import { closeSync, existsSync as existsSync2, mkdirSync as mkdirSync2, mkdtempSync as mkdtempSync2, openSync, readFileSync as readFileSync2, rmSync as rmSync3, statSync, writeFileSync } from "node:fs";
import { join as join3 } from "node:path";
import { fileURLToPath } from "node:url";

// src/constitution/replayCache.ts
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
var REPLAY_CACHE_ENGINE = { name: "hunch-tsjs-static-index", version: "4" };
var ReplayGraphCacheSchema = external_exports.object({
  version: external_exports.literal(1),
  engine: external_exports.object({ name: external_exports.string().min(1), version: external_exports.string().min(1) }),
  evaluator: external_exports.object({ name: external_exports.string().min(1), version: external_exports.string().min(1) }),
  repository: external_exports.string().min(1),
  commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
  data_class: DataClassSchema,
  graph_hash: external_exports.string().min(1),
  symbols: external_exports.array(SymbolSchema),
  edges: external_exports.array(EdgeSchema),
  components: external_exports.array(ComponentSchema),
  content_hash: external_exports.string().min(1)
}).strict();
function cacheBody(snapshot, dataClass, engineVersion) {
  return {
    version: 1,
    engine: { name: REPLAY_CACHE_ENGINE.name, version: engineVersion },
    evaluator: { ...POLICY_EVALUATOR },
    repository: basename(snapshot.root),
    commit: snapshot.head,
    data_class: dataClass,
    graph_hash: snapshot.graph_hash,
    symbols: snapshot.symbols,
    edges: snapshot.edges,
    components: snapshot.components
  };
}
function replayCacheKey(commit, dataClass, engineVersion = REPLAY_CACHE_ENGINE.version) {
  return canonicalHash({
    version: 1,
    engine: { ...REPLAY_CACHE_ENGINE, version: engineVersion },
    evaluator: POLICY_EVALUATOR,
    commit,
    data_class: dataClass
  }).replace(/^sha1:/, "");
}
function replayCacheFile(root, commit, dataClass, engineVersion = REPLAY_CACHE_ENGINE.version) {
  return join(root, ".hunch-cache", "replay", dataClass, `${replayCacheKey(commit, dataClass, engineVersion)}.json`);
}
function loadReplaySnapshot(root, commit, dataClass, engineVersion = REPLAY_CACHE_ENGINE.version) {
  const file = replayCacheFile(root, commit, dataClass, engineVersion);
  if (!existsSync(file)) return { status: "miss" };
  try {
    const cached = ReplayGraphCacheSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const { content_hash: _hash, ...body } = cached;
    if (cached.content_hash !== canonicalHash(body)) throw new Error("content hash mismatch");
    if (cached.commit !== commit || cached.data_class !== dataClass) throw new Error("cache identity mismatch");
    if (cached.repository !== basename(root)) throw new Error("cache repository mismatch");
    if (cached.engine.name !== REPLAY_CACHE_ENGINE.name || cached.engine.version !== engineVersion) throw new Error("cache engine mismatch");
    if (cached.evaluator.name !== POLICY_EVALUATOR.name || cached.evaluator.version !== POLICY_EVALUATOR.version) throw new Error("cache evaluator mismatch");
    const snapshot = graphSnapshotFromRecords(root, commit, cached.symbols, cached.edges, cached.components);
    if (snapshot.graph_hash !== cached.graph_hash) throw new Error("graph hash mismatch");
    return { status: "hit", snapshot };
  } catch {
    try {
      rmSync(file, { force: true });
    } catch {
    }
    return { status: "invalid" };
  }
}
function putReplaySnapshot(root, snapshot, dataClass, engineVersion = REPLAY_CACHE_ENGINE.version) {
  if (!/^[a-f0-9]{40}$/.test(snapshot.head)) throw new Error("replay cache requires an immutable full commit SHA");
  const body = cacheBody(snapshot, dataClass, engineVersion);
  const record = ReplayGraphCacheSchema.parse({ ...body, content_hash: canonicalHash(body) });
  const file = replayCacheFile(root, snapshot.head, dataClass, engineVersion);
  mkdirSync(join(root, ".hunch-cache", "replay", dataClass), { recursive: true });
  writeFileAtomic(file, JSON.stringify(record, null, 2) + "\n");
  return file;
}

// src/constitution/safeCheckout.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import { mkdtempSync, rmSync as rmSync2 } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2 } from "node:path";
var CHECKOUT_TRANSFORM_ATTRIBUTES = ["filter", "working-tree-encoding", "ident", "eol", "text", "crlf"];
var MAX_ATTRIBUTE_BYTES = 64 * 1024 * 1024;
function nulFields(bytes) {
  const fields = [];
  let start = 0;
  for (let end = bytes.indexOf(0, start); end !== -1; end = bytes.indexOf(0, start)) {
    fields.push(bytes.subarray(start, end));
    start = end + 1;
  }
  if (start < bytes.length) fields.push(bytes.subarray(start));
  return fields;
}
function hasUnsafeCheckoutAttributes(root, commit, env, opts = {}) {
  const session = mkdtempSync(join2(tmpdir(), "hunch-attr-index-"));
  const index = join2(session, "index");
  const exactEnv = { ...env, GIT_INDEX_FILE: index, GIT_NO_REPLACE_OBJECTS: "1", GIT_ATTR_NOSYSTEM: "1" };
  try {
    execFileSync2("git", ["-C", root, "read-tree", commit], {
      env: exactEnv,
      timeout: 1e4,
      maxBuffer: MAX_ATTRIBUTE_BYTES,
      stdio: ["ignore", "ignore", "ignore"]
    });
    const paths = execFileSync2("git", ["-C", root, "ls-files", "-z"], {
      env: exactEnv,
      timeout: 1e4,
      maxBuffer: MAX_ATTRIBUTE_BYTES,
      encoding: "buffer",
      stdio: ["ignore", "pipe", "ignore"]
    });
    if (!paths.length) return false;
    const raw = execFileSync2("git", ["-C", root, "check-attr", "--cached", "-z", "--stdin", ...CHECKOUT_TRANSFORM_ATTRIBUTES], {
      env: exactEnv,
      input: paths,
      timeout: 1e4,
      maxBuffer: MAX_ATTRIBUTE_BYTES,
      encoding: "buffer",
      stdio: ["pipe", "pipe", "ignore"]
    });
    const fields = nulFields(raw);
    if (fields.length % 3 !== 0) return true;
    for (let index2 = 0; index2 < fields.length; index2 += 3) {
      const attribute = fields[index2 + 1].toString("utf8");
      const value = fields[index2 + 2].toString("utf8");
      if (!CHECKOUT_TRANSFORM_ATTRIBUTES.includes(attribute)) return true;
      if (value === "unspecified" || value === "unset") continue;
      if (opts.allowDisabledLfs && attribute === "filter" && value === "lfs") continue;
      return true;
    }
    return false;
  } catch {
    return true;
  } finally {
    rmSync2(session, { recursive: true, force: true });
  }
}

// src/constitution/replay.ts
var ZERO_SHA = "0".repeat(40);
var DEFAULT_REPLAY_WORKERS = 4;
var MAX_REPLAY_WORKERS = 8;
var POLL_STATE = new Int32Array(new SharedArrayBuffer(4));
function stableCommit(ref) {
  return /^[a-f0-9]{40}$/.test(ref) ? ref : ZERO_SHA;
}
function replaySafeEnvironment(home, gitConfig) {
  const env = {};
  for (const key of ["PATH", "SystemRoot", "WINDIR", "TMPDIR", "TMP", "TEMP"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return {
    ...env,
    HOME: home,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    HUNCH_PRIVATE_DIR: "",
    HUNCH_SYNTH_PROVIDER: "deterministic"
  };
}
function hasUnsafeReplayFilter(root, env) {
  try {
    const raw = execFileSync3("git", ["-C", root, "config", "--local", "--name-only", "--get-regexp", "^filter\\."], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return raw.trim().split("\n").some((key) => key && !key.startsWith("filter.lfs."));
  } catch {
    return false;
  }
}
function replayGitArgs(root, hooks, args) {
  return [
    "-C",
    root,
    "-c",
    `core.hooksPath=${hooks}`,
    "-c",
    "core.fsmonitor=false",
    "-c",
    "credential.helper=",
    "-c",
    "filter.lfs.required=false",
    "-c",
    "filter.lfs.smudge=",
    "-c",
    "filter.lfs.process=",
    ...args
  ];
}
function errorCode(error, fallback) {
  const e = error;
  return e.code === "ETIMEDOUT" || e.killed || e.signal === "SIGTERM" ? "timeout" : fallback;
}
function workerLimit(value) {
  if (value == null || !Number.isFinite(value)) return DEFAULT_REPLAY_WORKERS;
  return Math.max(1, Math.min(MAX_REPLAY_WORKERS, Math.trunc(value)));
}
function replayWorkerUrl() {
  const source = new URL("../constitution/replayWorker.ts", import.meta.url);
  return existsSync2(fileURLToPath(source)) ? source : new URL("../constitution/replayWorker.js", import.meta.url);
}
function replayWorkerArgs(taskFile, resultFile) {
  const worker = replayWorkerUrl();
  return worker.pathname.endsWith(".ts") ? ["--import", import.meta.resolve("tsx"), fileURLToPath(worker), taskFile, resultFile] : [fileURLToPath(worker), taskFile, resultFile];
}
function cleanupReplayWorktree(root, hooks, env, run, checkout) {
  let failed = false;
  try {
    execFileSync3("git", replayGitArgs(root, hooks, ["worktree", "remove", "--force", checkout]), {
      env,
      timeout: 1e4,
      stdio: "ignore"
    });
  } catch {
    rmSync3(checkout, { recursive: true, force: true });
    try {
      execFileSync3("git", replayGitArgs(root, hooks, ["worktree", "remove", "--force", checkout]), {
        env,
        timeout: 1e4,
        stdio: "ignore"
      });
    } catch {
      failed = true;
    }
  }
  rmSync3(run, { recursive: true, force: true });
  return failed;
}
function makeReceipt(leg, commit, policyHash, expected, outcome) {
  const body = {
    leg,
    commit: stableCommit(commit),
    ...expected ? { expected } : {},
    policy_hash: policyHash,
    evaluator: { ...POLICY_EVALUATOR },
    result: outcome.evaluation?.result ?? "error",
    ...outcome.snapshot ? { graph_hash: outcome.snapshot.graph_hash } : {},
    ...outcome.evaluation ? { evaluation_hash: proofEvaluationHash(outcome.evaluation) } : {},
    ...outcome.error_code ? { error_code: outcome.error_code } : {}
  };
  return ReplayReceiptSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}
function acceptedHistory(root, plan, env, hooks, timeout) {
  const selector2 = plan.corpus.accepted_history;
  if (selector2.max_commits === 0) return { commits: [] };
  if (![selector2.from, selector2.to].every((ref) => /^[a-f0-9]{40}$/.test(ref) && revExists(ref, root))) {
    return { commits: [], error: "history-ref-unresolved" };
  }
  try {
    const raw = execFileSync3("git", replayGitArgs(root, hooks, [
      "rev-list",
      ...selector2.first_parent ? ["--first-parent"] : [],
      "--reverse",
      `${selector2.from}..${selector2.to}`
    ]), { env, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "ignore"] });
    const excluded = /* @__PURE__ */ new Set([...selector2.exclude, selector2.to]);
    const all = raw.trim().split("\n").filter((sha) => /^[a-f0-9]{40}$/.test(sha) && !excluded.has(sha));
    return { commits: all.slice(-selector2.max_commits) };
  } catch (e) {
    return { commits: [], error: errorCode(e, "history-enumeration-failed") };
  }
}
function replayProofPlan(root, policy, inputPlan, opts = {}) {
  const plan = ProofPlanSchema.parse(inputPlan);
  const composition = opts.composition ?? [];
  const policyHash = policyProofHash(policy, composition);
  assertCompositionBinding(policy, composition, plan.composition);
  const evaluate = (snapshot) => composition.length ? evaluateCompositePolicyOnSnapshot(policy, composition, snapshot) : evaluatePolicyOnSnapshot(policy, snapshot);
  if (plan.content_hash !== proofPlanContentHash(plan)) throw new Error(`proof plan ${plan.id} content hash mismatch`);
  if (plan.policy_id !== policy.id || plan.policy_candidate_hash !== policyHash) {
    throw new Error(`proof plan ${plan.id} does not match policy ${policy.id} semantics`);
  }
  if (plan.evaluator.name !== POLICY_EVALUATOR.name || plan.evaluator.version !== POLICY_EVALUATOR.version) {
    throw new Error(`proof plan ${plan.id} requires evaluator ${plan.evaluator.name}@${plan.evaluator.version}`);
  }
  const cacheBase = join3(root, ".hunch-cache", "worktrees");
  mkdirSync2(cacheBase, { recursive: true });
  const session = mkdtempSync2(join3(cacheBase, "replay-"));
  const hooks = join3(session, "hooks-disabled");
  const gitConfig = join3(session, "global.gitconfig");
  mkdirSync2(hooks, { recursive: true });
  writeFileSync(gitConfig, "");
  const env = replaySafeEnvironment(session, gitConfig);
  const unsafeFilter = hasUnsafeReplayFilter(root, env);
  const deadline = Date.now() + plan.budgets.max_minutes * 6e4;
  const outcomes = /* @__PURE__ */ new Map();
  const cacheStats = { hits: 0, misses: 0, rebuilds: 0, memory_hits: 0 };
  const workerStats = { limit: workerLimit(opts.maxWorkers), peak: 0, scheduled: 0 };
  const active = [];
  try {
    const history = acceptedHistory(root, plan, env, hooks, Math.max(1, deadline - Date.now()));
    const requestedRefs = [
      plan.corpus.current_baseline.ref,
      ...plan.corpus.known_bad.map((fixture) => fixture.ref),
      ...plan.corpus.known_good.map((fixture) => fixture.ref),
      ...history.commits
    ];
    const uniqueCommits = [];
    const seen = /* @__PURE__ */ new Set();
    for (const ref of requestedRefs) {
      const commit = stableCommit(ref);
      if (seen.has(commit)) cacheStats.memory_hits++;
      else {
        seen.add(commit);
        uniqueCommits.push(commit);
      }
    }
    const pending = [];
    for (const commit of uniqueCommits) {
      if (unsafeFilter) {
        outcomes.set(commit, { commit, error_code: "unsafe-local-filter-config" });
        continue;
      }
      if (commit === ZERO_SHA || !revExists(commit, root)) {
        outcomes.set(commit, { commit, error_code: "commit-ref-unresolved" });
        continue;
      }
      if (Date.now() >= deadline) {
        outcomes.set(commit, { commit, error_code: "timeout" });
        continue;
      }
      if (hasUnsafeCheckoutAttributes(root, commit, env, { allowDisabledLfs: true })) {
        outcomes.set(commit, { commit, error_code: "unsafe-checkout-attributes" });
        continue;
      }
      const cached = loadReplaySnapshot(root, commit, plan.data_class);
      if (cached.status === "hit" && cached.snapshot) {
        cacheStats.hits++;
        outcomes.set(commit, {
          commit,
          snapshot: cached.snapshot,
          evaluation: evaluate(cached.snapshot)
        });
        continue;
      }
      if (cached.status === "invalid") cacheStats.rebuilds++;
      else cacheStats.misses++;
      pending.push(commit);
    }
    while (pending.length || active.length) {
      while (pending.length && active.length < workerStats.limit && Date.now() < deadline) {
        const commit = pending.shift();
        const run = mkdtempSync2(join3(session, "commit-"));
        const checkout = join3(run, "checkout");
        const graph = join3(run, "graph");
        let added = false;
        try {
          execFileSync3("git", replayGitArgs(root, hooks, ["worktree", "add", "--detach", "--force", checkout, commit]), {
            env,
            timeout: Math.max(1, deadline - Date.now()),
            stdio: "ignore"
          });
          added = true;
          const taskFile = join3(run, "task.json");
          const resultFile = join3(run, "result.json");
          const errorFile = join3(run, "worker.stderr");
          writeFileSync(taskFile, JSON.stringify({ checkout, graph, root, commit }));
          const errorLog = openSync(errorFile, "w");
          let child;
          try {
            child = spawn(process.execPath, replayWorkerArgs(taskFile, resultFile), {
              cwd: root,
              env,
              stdio: ["ignore", "ignore", errorLog]
            });
          } finally {
            closeSync(errorLog);
          }
          child.unref();
          active.push({ commit, run, checkout, resultFile, errorFile, child });
          workerStats.scheduled++;
          workerStats.peak = Math.max(workerStats.peak, active.length);
        } catch (e) {
          const cleanupFailed = added ? cleanupReplayWorktree(root, hooks, env, run, checkout) : false;
          if (!added) rmSync3(run, { recursive: true, force: true });
          outcomes.set(commit, {
            commit,
            error_code: cleanupFailed ? "worktree-cleanup-failed" : errorCode(e, added ? "snapshot-index-failed" : "worktree-create-failed")
          });
        }
      }
      let progressed = false;
      for (let index = active.length - 1; index >= 0; index--) {
        const task = active[index];
        const hasResult = existsSync2(task.resultFile);
        const failedToStart = !hasResult && existsSync2(task.errorFile) && statSync(task.errorFile).size > 0;
        if (!hasResult && !failedToStart) continue;
        active.splice(index, 1);
        let message;
        try {
          if (failedToStart) {
            task.child.kill("SIGTERM");
            throw new Error("worker process failed before producing a result");
          }
          message = JSON.parse(readFileSync2(task.resultFile, "utf8"));
        } catch {
          message = { commit: task.commit, error_code: "snapshot-index-failed" };
        }
        const cleanupFailed = cleanupReplayWorktree(root, hooks, env, task.run, task.checkout);
        let outcome;
        if (cleanupFailed) outcome = { commit: task.commit, error_code: "worktree-cleanup-failed" };
        else if (Date.now() >= deadline) outcome = { commit: task.commit, error_code: "timeout" };
        else if (message.commit !== task.commit || !message.snapshot) {
          outcome = { commit: task.commit, error_code: message.error_code ?? "snapshot-index-failed" };
        } else {
          try {
            putReplaySnapshot(root, message.snapshot, plan.data_class);
          } catch {
          }
          outcome = {
            commit: task.commit,
            snapshot: message.snapshot,
            evaluation: evaluate(message.snapshot)
          };
        }
        outcomes.set(task.commit, outcome);
        progressed = true;
      }
      if (Date.now() >= deadline) {
        for (const task of active.splice(0)) {
          task.child.kill("SIGTERM");
          const cleanupFailed = cleanupReplayWorktree(root, hooks, env, task.run, task.checkout);
          outcomes.set(task.commit, { commit: task.commit, error_code: cleanupFailed ? "worktree-cleanup-failed" : "timeout" });
        }
        for (const commit of pending.splice(0)) outcomes.set(commit, { commit, error_code: "timeout" });
        break;
      }
      if (!progressed && active.length) Atomics.wait(POLL_STATE, 0, 0, 10);
    }
    const outcomeFor = (ref) => outcomes.get(stableCommit(ref)) ?? { commit: stableCommit(ref), error_code: "snapshot-index-failed" };
    const currentOutcome = outcomeFor(plan.corpus.current_baseline.ref);
    const current = makeReceipt("current_baseline", plan.corpus.current_baseline.ref, policyHash, plan.corpus.current_baseline.expected, currentOutcome);
    const knownBad = plan.corpus.known_bad.map((fixture) => makeReceipt("known_bad", fixture.ref, policyHash, fixture.expected, outcomeFor(fixture.ref)));
    const knownGood = plan.corpus.known_good.map((fixture) => makeReceipt("known_good", fixture.ref, policyHash, fixture.expected, outcomeFor(fixture.ref)));
    const accepted = history.error ? [makeReceipt("accepted_history", plan.corpus.accepted_history.to, policyHash, void 0, {
      commit: stableCommit(plan.corpus.accepted_history.to),
      error_code: history.error
    })] : history.commits.map((commit) => makeReceipt("accepted_history", commit, policyHash, void 0, outcomeFor(commit)));
    const receipts = [current, ...knownBad, ...knownGood, ...accepted];
    return {
      current,
      known_bad: knownBad,
      known_good: knownGood,
      accepted_history: accepted,
      replay_receipts: receipts,
      selected_history_commits: history.commits,
      history_complete: !history.error && accepted.every((receipt2) => receipt2.error_code !== "timeout"),
      cache_stats: cacheStats,
      worker_stats: workerStats,
      ...currentOutcome.snapshot ? { current_snapshot: currentOutcome.snapshot } : {}
    };
  } finally {
    for (const task of active.splice(0)) {
      task.child.kill("SIGTERM");
      try {
        cleanupReplayWorktree(root, hooks, env, task.run, task.checkout);
      } catch {
      }
    }
    rmSync3(session, { recursive: true, force: true });
  }
}

// src/constitution/behaviorDependencies.ts
var FULL_SHA = /^[a-f0-9]{40}$/;
var SNAPSHOT_VERSION = 2;
var TREE_HASH_VERSION = "hunch-node-modules-tree-v1";
var HASH_BUFFER_BYTES = 64 * 1024;
var UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
function fileSha256(file) {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(HASH_BUFFER_BYTES);
  const fd = openSync2(file, "r");
  try {
    for (let bytes = readSync(fd, buffer, 0, buffer.length, null); bytes > 0; bytes = readSync(fd, buffer, 0, buffer.length, null)) {
      hash.update(buffer.subarray(0, bytes));
    }
  } finally {
    closeSync2(fd);
  }
  return `sha256:${hash.digest("hex")}`;
}
function hashField(hash, value) {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  const length = Buffer.allocUnsafe(8);
  length.writeBigUInt64BE(BigInt(bytes.length));
  hash.update(length);
  hash.update(bytes);
}
function safeEntryName(name) {
  if (!name || name === "." || name === ".." || name.includes("\0") || name.includes("/") || sep === "\\" && name.includes("\\")) {
    throw new Error("dependency snapshot contains an unsafe filesystem entry name");
  }
  return name;
}
function symlinkTarget(link) {
  const raw = readlinkSync(link, { encoding: "buffer" });
  try {
    return UTF8_DECODER.decode(raw);
  } catch {
    throw new Error("dependency snapshot contains a non-UTF-8 symlink target");
  }
}
function inside(root, target) {
  return target === root || target.startsWith(`${root}${sep}`);
}
function safeInternalSymlink(root, link, target) {
  if (!target || target.includes("\0") || isAbsolute(target)) {
    throw new Error("dependency snapshot contains an absolute or empty symlink target");
  }
  const lexicalRoot = resolve(root);
  const lexicalTarget = resolve(dirname(link), target);
  if (!inside(lexicalRoot, lexicalTarget)) {
    throw new Error("dependency snapshot contains an escaping symlink target");
  }
  const realRoot = realpathSync(root);
  const realTarget = realpathSync(lexicalTarget);
  if (!inside(realRoot, realTarget)) {
    throw new Error("dependency snapshot contains a symlink target outside node_modules");
  }
  const targetStat = statSync2(link);
  if (targetStat.isFile()) return "file";
  if (targetStat.isDirectory()) return "dir";
  throw new Error("dependency snapshot symlink resolves to a special filesystem entry");
}
function treeEntries(dir) {
  return readdirSync(dir, { encoding: "buffer" }).sort((left, right) => Buffer.compare(left, right)).map((raw) => {
    let name;
    try {
      name = UTF8_DECODER.decode(raw);
    } catch {
      throw new Error("dependency snapshot contains a non-UTF-8 filesystem entry name");
    }
    return safeEntryName(name);
  });
}
function treeRecord(hash, relative3, kind, mode, payload = "") {
  hashField(hash, relative3);
  hashField(hash, kind);
  hashField(hash, (mode & 4095).toString(8).padStart(4, "0"));
  hashField(hash, payload);
}
function dependencySnapshotTreeHash(nodeModules) {
  const rootStat = lstatSync(nodeModules);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error("dependency snapshot node_modules root is not a real directory");
  }
  const hash = createHash("sha256");
  hashField(hash, TREE_HASH_VERSION);
  treeRecord(hash, "", "directory", rootStat.mode);
  const walk = (dir, relative3) => {
    for (const name of treeEntries(dir)) {
      const absolute = join4(dir, name);
      const next = relative3 ? `${relative3}/${name}` : name;
      const stat = lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        const target = symlinkTarget(absolute);
        safeInternalSymlink(nodeModules, absolute, target);
        treeRecord(hash, next, "symlink", stat.mode, target);
      } else if (stat.isDirectory()) {
        treeRecord(hash, next, "directory", stat.mode);
        walk(absolute, next);
      } else if (stat.isFile()) {
        treeRecord(hash, next, "file", stat.mode, fileSha256(absolute));
      } else {
        throw new Error(`dependency snapshot contains special filesystem entry ${next}`);
      }
    }
  };
  walk(nodeModules, "");
  return `sha256:${hash.digest("hex")}`;
}
function copyDependencyTree(source, destination) {
  const copyDirectory = (sourceDir, destinationDir) => {
    const sourceStat = lstatSync(sourceDir);
    if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink()) {
      throw new Error("dependency snapshot copy source is not a real directory");
    }
    mkdirSync3(destinationDir, { mode: sourceStat.mode & 4095 });
    for (const name of treeEntries(sourceDir)) {
      const sourceEntry = join4(sourceDir, name);
      const destinationEntry = join4(destinationDir, name);
      const stat = lstatSync(sourceEntry);
      if (stat.isSymbolicLink()) {
        const target = symlinkTarget(sourceEntry);
        const targetType = safeInternalSymlink(source, sourceEntry, target);
        symlinkSync(target, destinationEntry, process.platform === "win32" ? targetType : void 0);
      } else if (stat.isDirectory()) {
        copyDirectory(sourceEntry, destinationEntry);
      } else if (stat.isFile()) {
        copyFileSync(sourceEntry, destinationEntry, fsConstants.COPYFILE_FICLONE);
        chmodSync(destinationEntry, stat.mode & 4095);
      } else {
        throw new Error("dependency snapshot contains a special filesystem entry");
      }
    }
    chmodSync(destinationDir, sourceStat.mode & 4095);
  };
  copyDirectory(source, destination);
}
function materializeDependencyTree(source, destination, opts = {}) {
  if (existsSync3(destination)) throw new Error("dependency snapshot destination already exists");
  const sourceHash = dependencySnapshotTreeHash(source);
  if (opts.expectedHash && sourceHash !== opts.expectedHash) {
    throw new Error("dependency tree hash mismatch before materialization");
  }
  try {
    copyDependencyTree(source, destination);
    if (dependencySnapshotTreeHash(destination) !== sourceHash) {
      throw new Error("dependency tree hash mismatch after materialization");
    }
    return sourceHash;
  } catch (error) {
    rmSync4(destination, { recursive: true, force: true });
    throw error;
  }
}
function materializeDependencySnapshot(dependency, destination) {
  materializeDependencyTree(dependency.nodeModules, destination, {
    expectedHash: dependency.snapshot.node_modules_hash
  });
}
function gitFile(root, commit, file, env) {
  if (!FULL_SHA.test(commit) || replacementFreeExactCommit(root, commit) !== commit) {
    throw new Error(`dependency snapshot commit ${commit} is not one exact commit`);
  }
  try {
    return execFileSync4("git", ["-C", root, "show", `${commit}:${file}`], {
      encoding: "utf8",
      env: replacementFreeGitEnvironment(env),
      maxBuffer: 20 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    throw new Error(`dependency snapshot requires ${file} at ${commit}`);
  }
}
function runtimeIdentity(env) {
  const opts = { env, timeout: 1e4, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" };
  const result = process.platform === "win32" ? spawnSync2("npm.cmd --version", { ...opts, shell: true, windowsHide: true }) : spawnSync2("npm", ["--version"], opts);
  if (result.status !== 0 || !result.stdout.trim()) throw new Error("dependency snapshot could not identify npm");
  return { node: process.version, npm: result.stdout.trim(), platform: process.platform, arch: process.arch };
}
function nativeInventory(nodeModules) {
  const files = [];
  const walk = (dir, relative3) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareCodeUnits(a.name, b.name))) {
      const absolute = join4(dir, entry.name);
      const next = relative3 ? `${relative3}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(absolute, next);
      else if (entry.isFile() && entry.name.endsWith(".node")) files.push({ file: next, sha256: sha256(readFileSync3(absolute)) });
    }
  };
  walk(nodeModules, "");
  return files;
}
function manifestHash(snapshot) {
  const { id: _id, content_hash: _contentHash, ...body } = snapshot;
  return canonicalHash(body);
}
function readSnapshot(dir) {
  const file = join4(dir, "manifest.json");
  if (!existsSync3(file)) return null;
  try {
    const value = JSON.parse(readFileSync3(file, "utf8"));
    if (value.format_version !== SNAPSHOT_VERSION || value.content_hash !== manifestHash(value)) return null;
    if (value.id !== `g2deps_${shortHash(value.content_hash)}` || basename2(dir) !== value.id) return null;
    const nodeModules = join4(dir, "node_modules");
    const installedLock = join4(nodeModules, ".package-lock.json");
    if (!existsSync3(nodeModules) || !lstatSync(nodeModules).isDirectory()) return null;
    if (dependencySnapshotTreeHash(nodeModules) !== value.node_modules_hash) return null;
    const installedLockHash = existsSync3(installedLock) ? sha256(readFileSync3(installedLock)) : sha256("");
    if (installedLockHash !== value.installed_lock_hash) return null;
    if (canonicalJson(nativeInventory(nodeModules)) !== canonicalJson(value.native_binaries)) return null;
    return value;
  } catch {
    return null;
  }
}
function snapshotDirs(base) {
  if (!existsSync3(base)) return [];
  return readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name.startsWith("g2deps_")).map((entry) => join4(base, entry.name)).sort();
}
function dependencySnapshotForCommit(root, commit, allowedIds) {
  const base = join4(root, ".hunch-cache", "behavior-deps");
  if (!existsSync3(base)) return null;
  const env = replaySafeEnvironment(base, join4(base, "global.gitconfig"));
  let packageJson;
  let packageLock;
  try {
    packageJson = gitFile(root, commit, "package.json", env);
    packageLock = gitFile(root, commit, "package-lock.json", env);
  } catch {
    return null;
  }
  const runtime = runtimeIdentity(env);
  const packageJsonHash = sha256(packageJson);
  const packageLockHash = sha256(packageLock);
  const matches = [];
  for (const dir of snapshotDirs(base)) {
    const snapshot = readSnapshot(dir);
    if (snapshot && (!allowedIds || allowedIds.includes(snapshot.id)) && snapshot.package_json_hash === packageJsonHash && snapshot.package_lock_hash === packageLockHash && canonicalJson(snapshot.runtime) === canonicalJson(runtime)) {
      matches.push({ snapshot, nodeModules: join4(dir, "node_modules") });
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

// src/constitution/nodeTestEvidence.ts
var NODE_TEST_REPORTER_PROTOCOL = "hunch-node-test-reporter-v1";
var NODE_TEST_REPORTER_SOURCE = `export default async function* hunchReporter(source) {
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    yield JSON.stringify({
      protocol: "${NODE_TEST_REPORTER_PROTOCOL}",
      type: event.type,
      name: event.data.name,
      nesting: event.data.nesting,
      skip: event.data.skip ?? null,
      todo: event.data.todo ?? null
    }) + "\\n";
  }
}
`;
function exactNodeTestPattern(name) {
  return `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
}
function nodeTestIsolationFlag() {
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  return major > 23 || major === 23 && minor >= 6 ? "--test-isolation=none" : "--experimental-test-isolation=none";
}
function nodeTestReporterEvents(output) {
  const events = [];
  for (const line2 of output.split("\n").filter(Boolean)) {
    try {
      const event = JSON.parse(line2);
      if (event.protocol !== NODE_TEST_REPORTER_PROTOCOL || event.type !== "test:pass" && event.type !== "test:fail" || typeof event.name !== "string") continue;
      events.push({
        protocol: NODE_TEST_REPORTER_PROTOCOL,
        type: event.type,
        name: event.name,
        ...typeof event.nesting === "number" ? { nesting: event.nesting } : {},
        skip: event.skip ?? null,
        todo: event.todo ?? null
      });
    } catch {
    }
  }
  return events;
}
function nodeTestInfrastructureError(output) {
  if (/ERR_MODULE_NOT_FOUND|Cannot find package|Cannot find module/.test(output)) return "dependency-snapshot-unavailable";
  if (/Could not locate the bindings file|NODE_MODULE_VERSION|Module did not self-register|dlopen\(/.test(output)) return "dependency-snapshot-unavailable";
  if (/does not provide an export named|Unknown file extension|ERR_UNKNOWN_FILE_EXTENSION/.test(output)) return "test-load-failed";
  return null;
}

// src/constitution/behaviorWorkspace.ts
import { createHash as createHash2 } from "node:crypto";
import { spawnSync as spawnSync3 } from "node:child_process";
import { chmodSync as chmodSync2, lstatSync as lstatSync2, mkdirSync as mkdirSync4, readFileSync as readFileSync4, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname2, isAbsolute as isAbsolute2, relative, resolve as resolve2, sep as sep2 } from "node:path";
var BehaviorWorkspaceError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
  code;
};
var MAX_PATCH_BYTES = 8 * 1024 * 1024;
var MAX_UNTRACKED_FILES = 1e3;
var MAX_UNTRACKED_BYTES = 8 * 1024 * 1024;
var WORKSPACE_PATHS = [".", ":(exclude).hunch/**", ":(exclude).hunch-cache/**"];
function bufferSha1(value) {
  return `sha1:${createHash2("sha1").update(value).digest("hex")}`;
}
function git(root, args, env, maxBuffer = MAX_PATCH_BYTES) {
  const run = spawnSync3("git", ["-C", root, ...args], {
    env,
    encoding: "buffer",
    maxBuffer,
    stdio: ["ignore", "pipe", "pipe"],
    shell: false
  });
  if (run.error) {
    const code = run.error.code === "ENOBUFS" ? "workspace-snapshot-too-large" : "workspace-git-failed";
    throw new BehaviorWorkspaceError(code, `workspace Git command failed: ${args[0]}`);
  }
  if (run.status !== 0) throw new BehaviorWorkspaceError("workspace-git-failed", `workspace Git command exited ${run.status}: ${args[0]}`);
  return run.stdout ?? Buffer.alloc(0);
}
function safeRelative(root, file) {
  if (!file || file.includes("\0") || file.includes("\\") || isAbsolute2(file)) {
    throw new BehaviorWorkspaceError("workspace-path-unsafe", "workspace contains an unsafe path");
  }
  const parts = file.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new BehaviorWorkspaceError("workspace-path-unsafe", "workspace contains an unsafe path");
  }
  const absolute = resolve2(root, file);
  const fromRoot = relative(root, absolute);
  if (!fromRoot || fromRoot === ".." || fromRoot.startsWith(`..${sep2}`) || isAbsolute2(fromRoot)) {
    throw new BehaviorWorkspaceError("workspace-path-unsafe", "workspace path escapes the repository");
  }
  return file;
}
function nulList(buffer) {
  return buffer.toString("utf8").split("\0").filter(Boolean);
}
function captureBehaviorWorkspace(root, baseCommit, kind, env) {
  const diffArgs = ["diff", "--binary", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv"];
  if (kind === "staged") diffArgs.push("--cached");
  diffArgs.push(baseCommit, "--", ...WORKSPACE_PATHS);
  const patch = git(root, diffArgs, env);
  const changedArgs = ["diff", "--name-only", "-z", "--diff-filter=ACMRD"];
  if (kind === "staged") changedArgs.push("--cached");
  changedArgs.push(baseCommit, "--", ...WORKSPACE_PATHS);
  const changed = nulList(git(root, changedArgs, env)).map((file) => safeRelative(root, file));
  const untrackedNames = kind === "working" ? nulList(git(root, ["ls-files", "-z", "--others", "--exclude-standard", "--", ...WORKSPACE_PATHS], env)) : [];
  if (untrackedNames.length > MAX_UNTRACKED_FILES) {
    throw new BehaviorWorkspaceError("workspace-snapshot-too-large", `workspace has more than ${MAX_UNTRACKED_FILES} untracked files`);
  }
  let untrackedBytes = 0;
  const untracked = untrackedNames.map((raw) => {
    const file = safeRelative(root, raw);
    const absolute = resolve2(root, file);
    const stat = lstatSync2(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new BehaviorWorkspaceError("workspace-file-unsupported", `workspace untracked path is not a regular file: ${file}`);
    }
    untrackedBytes += stat.size;
    if (untrackedBytes > MAX_UNTRACKED_BYTES) {
      throw new BehaviorWorkspaceError("workspace-snapshot-too-large", "workspace untracked content exceeds the 8 MiB limit");
    }
    const content = readFileSync4(absolute);
    return { file, content_hash: bufferSha1(content), mode: stat.mode & 511, content };
  });
  const files = [.../* @__PURE__ */ new Set([...changed, ...untracked.map((entry) => entry.file)])].sort();
  if (files.length > 1e4) {
    throw new BehaviorWorkspaceError("workspace-snapshot-too-large", "workspace has more than 10000 changed files");
  }
  const snapshotHash2 = canonicalHash({
    kind,
    base_commit: baseCommit,
    patch_hash: bufferSha1(patch),
    untracked: untracked.map(({ content: _content, ...entry }) => entry)
  });
  return {
    metadata: { kind, base_commit: baseCommit, snapshot_hash: snapshotHash2, files },
    patch,
    untracked
  };
}
function applyBehaviorWorkspace(root, checkout, snapshot, env) {
  if (snapshot.patch.length) {
    const apply = spawnSync3("git", ["-C", checkout, "apply", "--binary", "--whitespace=nowarn"], {
      env,
      input: snapshot.patch,
      encoding: "buffer",
      maxBuffer: MAX_PATCH_BYTES,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false
    });
    if (apply.error || apply.status !== 0) {
      throw new BehaviorWorkspaceError("workspace-patch-apply-failed", "workspace patch could not be applied to the disposable checkout");
    }
  }
  for (const entry of snapshot.untracked) {
    const file = safeRelative(root, entry.file);
    const destination = resolve2(checkout, file);
    mkdirSync4(dirname2(destination), { recursive: true });
    writeFileSync2(destination, entry.content);
    chmodSync2(destination, entry.mode);
  }
}

// src/constitution/behaviorEvaluator.ts
function behaviorEnvironment(home, gitConfig) {
  const env = {};
  for (const key of ["PATH", "SystemRoot", "WINDIR", "TMPDIR", "TMP", "TEMP"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return {
    ...env,
    HOME: home,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    HUNCH_PRIVATE_DIR: "",
    HUNCH_SYNTH_PROVIDER: "deterministic",
    CI: "1",
    NO_COLOR: "1",
    FORCE_COLOR: "0"
  };
}
function behaviorWorkspaceCaptureEnvironment(home, gitConfig) {
  const env = behaviorEnvironment(home, gitConfig);
  if (process.env.GIT_INDEX_FILE) env.GIT_INDEX_FILE = process.env.GIT_INDEX_FILE;
  return env;
}
function sourceAt(root, commit, file) {
  try {
    return execFileSync5("git", ["-C", root, "show", `${commit}:${file}`], {
      encoding: "utf8",
      env: replacementFreeGitEnvironment(),
      maxBuffer: 10 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}
function evaluation(policy, commit, execution, result, explanation) {
  const executionHash = canonicalHash(execution);
  const behavior = { ...execution, execution_hash: executionHash };
  const repository = behavior.workspace ? { base: commit, head: `${behavior.workspace.kind}:${behavior.workspace.snapshot_hash}`, graph_hash: executionHash } : { head: commit, graph_hash: executionHash };
  const body = {
    policy_id: policy.id,
    policy_revision: policy.revision,
    result,
    evaluator: { ...BEHAVIOR_POLICY_EVALUATOR },
    repository,
    matches: [{ file: behavior.test.file, symbol: behavior.test.name }],
    explanation,
    evidence_refs: [...policy.evidence],
    behavior
  };
  return PolicyEvaluationSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}
function evaluateExecutableBehaviorPolicy(root, policy, opts = {}) {
  if (policy.assertion.kind !== "executable-behavior") {
    throw new Error(`policy ${policy.id} is not an executable-behavior policy`);
  }
  const assertion = policy.assertion;
  if (opts.commit && opts.workspace) throw new Error("executable behavior evaluation accepts either a commit or a workspace snapshot, not both");
  const commit = opts.commit ?? headSha(root);
  const selectedName = opts.selectedName ?? assertion.test.name;
  let workspace;
  if (opts.workspace && /^[a-f0-9]{40}$/.test(commit)) {
    const probe = mkdtempSync3(join5(tmpdir2(), "hunch-behavior-workspace-probe-"));
    const env2 = behaviorWorkspaceCaptureEnvironment(probe, join5(probe, "global.gitconfig"));
    try {
      writeFileSync3(join5(probe, "global.gitconfig"), "");
      workspace = captureBehaviorWorkspace(root, commit, opts.workspace, env2);
    } catch (error) {
      const code = error instanceof BehaviorWorkspaceError ? error.code : "workspace-snapshot-failed";
      const failed = {
        commit,
        test: { file: assertion.test.file, name: selectedName, source_hash: assertion.test.source_hash },
        runner: assertion.runner,
        exit_code: null,
        selected_event: null,
        error_code: code
      };
      return evaluation(policy, commit, failed, "error", `executable behavior ${opts.workspace} workspace snapshot failed (${code})`);
    } finally {
      rmSync5(probe, { recursive: true, force: true });
    }
  }
  const baseExecution = {
    commit: /^[a-f0-9]{40}$/.test(commit) ? commit : "0".repeat(40),
    ...workspace ? { workspace: workspace.metadata } : {},
    test: { file: assertion.test.file, name: selectedName, source_hash: assertion.test.source_hash },
    runner: assertion.runner,
    exit_code: null,
    selected_event: null
  };
  if (!/^[a-f0-9]{40}$/.test(commit) || replacementFreeExactCommit(root, commit) !== commit) {
    return evaluation(policy, baseExecution.commit, { ...baseExecution, error_code: "commit-ref-unresolved" }, "error", "executable behavior commit does not resolve");
  }
  const source = sourceAt(root, assertion.test.source_commit, assertion.test.file);
  if (source == null || canonicalHash(source) !== assertion.test.source_hash) {
    return evaluation(policy, commit, { ...baseExecution, commit, error_code: "test-source-hash-mismatch" }, "error", "pinned behavior test source does not match its exact commit/hash binding");
  }
  if (workspace?.metadata.files.some((file) => file === "package.json" || file === "package-lock.json")) {
    return evaluation(policy, commit, { ...baseExecution, commit, error_code: "workspace-dependency-input-changed" }, "error", "workspace dependency inputs changed; provision an exact dependency snapshot after commit");
  }
  const dependency = dependencySnapshotForCommit(root, commit, assertion.dependency_snapshot_ids);
  if (!dependency) {
    if (!existsSync4(join5(root, ".hunch-cache", "behavior-deps"))) {
      return evaluation(
        policy,
        commit,
        { ...baseExecution, commit, error_code: "dependency-snapshot-cache-absent" },
        "error",
        "no dependency snapshot cache exists on this machine (.hunch-cache/behavior-deps); executable behavior is unevaluated here, not failed \u2014 Hunch no longer builds these snapshots: copy .hunch-cache/behavior-deps from a machine that has them, or retire the policy (hunch policy retire <id>)"
      );
    }
    return evaluation(
      policy,
      commit,
      { ...baseExecution, commit, error_code: "dependency-snapshot-unavailable" },
      "error",
      `no unique exact dependency snapshot matches this commit's package.json/package-lock.json among the policy's pinned ids (${assertion.dependency_snapshot_ids.join(", ")}); restore the exact pinned cache first. If the dependencies changed, this policy can no longer be evaluated, because Hunch no longer builds new snapshots: retire it (hunch policy retire <id>) and record the rule another way`
    );
  }
  const session = mkdtempSync3(join5(tmpdir2(), "hunch-behavior-policy-"));
  const hooks = join5(session, "hooks-disabled");
  const gitConfig = join5(session, "global.gitconfig");
  const checkout = join5(session, "checkout");
  const reporter = join5(session, "reporter.mjs");
  mkdirSync5(hooks, { recursive: true });
  writeFileSync3(gitConfig, "");
  writeFileSync3(reporter, NODE_TEST_REPORTER_SOURCE);
  const env = behaviorEnvironment(session, gitConfig);
  let added = false;
  let result;
  try {
    if (hasUnsafeReplayFilter(root, env)) {
      result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: "unsafe-local-filter-config" }, "error", "repository has an unsafe local Git content filter");
    } else if (hasUnsafeCheckoutAttributes(root, commit, env, { allowDisabledLfs: true })) {
      result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: "unsafe-checkout-attributes" }, "error", "repository has checkout attributes that could transform or merge exact source bytes");
    } else {
      execFileSync5("git", replayGitArgs(root, hooks, ["worktree", "add", "--detach", "--force", checkout, commit]), {
        env,
        timeout: assertion.timeout_ms,
        stdio: "ignore"
      });
      added = true;
      if (workspace) applyBehaviorWorkspace(root, checkout, workspace, env);
      materializeDependencySnapshot(dependency, join5(checkout, "node_modules"));
      const testFile = join5(checkout, assertion.test.file);
      mkdirSync5(dirname3(testFile), { recursive: true });
      writeFileSync3(testFile, source);
      const common = [
        "--test",
        nodeTestIsolationFlag(),
        `--test-name-pattern=${exactNodeTestPattern(selectedName)}`,
        `--test-reporter=${pathToFileURL(reporter).href}`,
        "--test-reporter-destination=stdout",
        assertion.test.file
      ];
      const args = assertion.runner === "node-test" ? common : [join5(checkout, "node_modules", "tsx", "dist", "cli.mjs"), ...common];
      const run = spawnSync4(process.execPath, args, {
        cwd: checkout,
        env,
        encoding: "utf8",
        timeout: assertion.timeout_ms,
        maxBuffer: 2 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
        shell: false
      });
      const output = `${run.stdout ?? ""}
${run.stderr ?? ""}`;
      const matches = nodeTestReporterEvents(run.stdout ?? "").filter((event) => event.name === selectedName && !event.skip && !event.todo);
      const exitCode = run.status ?? null;
      const execution = {
        ...baseExecution,
        commit,
        dependency_snapshot_id: dependency.snapshot.id,
        exit_code: exitCode,
        selected_event: matches.length === 1 ? matches[0].type === "test:pass" ? "passed" : "failed" : null
      };
      if (run.error) {
        const code = run.error.code === "ETIMEDOUT" ? "timeout" : "runner-failed";
        result = evaluation(policy, commit, { ...execution, error_code: code }, "error", `executable behavior runner ${code}`);
      } else if (run.signal) {
        result = evaluation(policy, commit, { ...execution, error_code: "runner-signaled" }, "error", `executable behavior runner exited by ${run.signal}`);
      } else if (matches.length === 0) {
        const infrastructure = nodeTestInfrastructureError(output) ?? "selected-test-not-executed";
        result = evaluation(policy, commit, { ...execution, error_code: infrastructure }, "error", `exact selected test produced no executed pass/fail event (${infrastructure})`);
      } else if (matches.length > 1) {
        result = evaluation(policy, commit, { ...execution, error_code: "selected-test-ambiguous" }, "error", "exact selected test name produced multiple executed events");
      } else if (matches[0].type === "test:pass" && exitCode === 0) {
        result = evaluation(policy, commit, execution, "satisfied", `exact selected executable behavior test passed${opts.workspace ? ` in ${opts.workspace} workspace snapshot` : ""}`);
      } else if (matches[0].type === "test:fail" && exitCode !== 0) {
        result = evaluation(policy, commit, execution, "violated", `exact selected executable behavior test failed${opts.workspace ? ` in ${opts.workspace} workspace snapshot` : ""}`);
      } else {
        result = evaluation(policy, commit, { ...execution, error_code: "runner-outcome-inconsistent" }, "error", "selected test event and runner exit code disagree");
      }
    }
  } catch (error) {
    const code = error instanceof BehaviorWorkspaceError ? error.code : error.code === "ETIMEDOUT" ? "timeout" : added ? "runner-setup-failed" : "worktree-create-failed";
    result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: code }, "error", `executable behavior evaluation failed during isolated setup (${code})`);
  } finally {
    if (added && cleanupReplayWorktree(root, hooks, env, session, checkout)) {
      result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: "worktree-cleanup-failed" }, "error", "executable behavior worktree cleanup failed");
    } else if (!added) {
      rmSync5(session, { recursive: true, force: true });
    }
  }
  return result;
}

// src/constitution/policyRuntime.ts
function evaluatorForPolicy(policy) {
  return policy.assertion.kind === "executable-behavior" ? BEHAVIOR_POLICY_EVALUATOR : POLICY_EVALUATOR;
}
function mutationEngineForPolicy(policy) {
  return policy.assertion.kind === "executable-behavior" ? BEHAVIOR_MUTATION_ENGINE : MUTATION_ENGINE;
}

// src/constitution/behaviorAttestationBinding.ts
function executableBehaviorAttestationError(policy, currentAttestations) {
  if (policy.assertion.kind !== "executable-behavior") return null;
  const binding = policy.assertion.attestation;
  const current = currentAttestations.find((attestation) => attestation.id === binding.id);
  if (!current || current.disposition !== "selected" || current.content_hash !== binding.content_hash || current.candidate_id !== binding.candidate_id || current.candidate_hash !== binding.candidate_hash || current.replay_id !== binding.replay_id || current.replay_hash !== binding.replay_hash) {
    return "executable behavior policy is not bound to a current exact selected human attestation";
  }
  return null;
}

// src/constitution/lifecycle.ts
function isHumanActor(actor) {
  return /^(human|github|git):[^\s]+$/i.test(actor);
}
function blockingEvidenceError(proof, dispositions = []) {
  if (proof.mutation_receipts.some((receipt2) => receipt2.required && !receipt2.passed)) {
    return "blocking proof has a failed required mutation receipt";
  }
  if (proof.mutation_controls.failed > 0) {
    return "blocking proof has failed required mutation controls";
  }
  if (proof.known_bad.total > 0 && proof.known_bad.violated !== proof.known_bad.total) {
    return "blocking proof did not catch every declared known-bad fixture";
  }
  if (proof.known_good.total > 0 && proof.known_good.satisfied !== proof.known_good.total) {
    return "blocking proof did not satisfy every declared known-good fixture";
  }
  if (proof.accepted_history.error || proof.accepted_history.unknown) {
    return "blocking proof has unresolved accepted-history unknown/error results";
  }
  return assessHistoryDispositions(proof, dispositions).blocking_error;
}
var proofRank = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 };
function activationGateError(policy) {
  const isMd1Correction = policy.origin === "correction_md1a" || policy.audit.some((event) => event.action === "compiled" && event.actor === "hunch:correction-policy-materializer");
  if (isMd1Correction && policy.activation_gate?.status !== "blocked") {
    return "correction draft is missing its required activation gate; it can never be activated";
  }
  return policy.activation_gate?.status === "blocked" ? policy.activation_gate.reason : null;
}
function blockingProofError(policy, proof, dispositions = [], composition = [], currentBehaviorAttestations2 = []) {
  if (policy.state !== "active_blocking") return null;
  const activationError = activationGateError(policy);
  if (activationError) return activationError;
  if (policy.authority?.kind !== "human") return "active blocking policy has no human authority event";
  const behaviorAttestationError = executableBehaviorAttestationError(policy, currentBehaviorAttestations2);
  if (behaviorAttestationError) return behaviorAttestationError;
  if (!policy.proof || !proof) return "active blocking policy has no readable proof artifact";
  if (proofRank[proof.proof_class] < proofRank.P3) return `blocking proof is ${proof.proof_class}; P3+ is required`;
  const evaluator = evaluatorForPolicy(policy);
  const mutationEngine = mutationEngineForPolicy(policy);
  if (proof.evaluator.name !== evaluator.name || proof.evaluator.version !== evaluator.version) return "blocking proof evaluator version is stale";
  if (proof.mutation_engine?.name !== mutationEngine.name || proof.mutation_engine.version !== mutationEngine.version) return "blocking proof mutation engine version is stale";
  try {
    assertCompositionBinding(policy, composition, proof.composition);
  } catch {
    return "blocking proof does not match the current parent/exception composition";
  }
  if (proof.policy_hash !== policyProofHash(policy, composition)) return "blocking proof does not match current policy semantics";
  if (proof.current.satisfied !== 1 || proof.current.error || proof.current.unknown) return "blocking proof has no clean satisfied baseline";
  const replayError = blockingEvidenceError(proof, dispositions);
  if (replayError) return replayError;
  return null;
}
function requireHuman(actor) {
  if (!isHumanActor(actor)) throw new Error("policy authority requires an explicit human actor (human:, github:, or git:); machine/model identities cannot activate policy");
}
function requireCurrentProof(policy, proof, composition = []) {
  const evaluator = evaluatorForPolicy(policy);
  const mutationEngine = mutationEngineForPolicy(policy);
  if (proof.evaluator.name !== evaluator.name || proof.evaluator.version !== evaluator.version) throw new Error(`proof ${proof.id} evaluator version is stale`);
  if (proof.mutation_engine?.name !== mutationEngine.name || proof.mutation_engine.version !== mutationEngine.version) throw new Error(`proof ${proof.id} mutation engine version is stale`);
  assertCompositionBinding(policy, composition, proof.composition);
  if (proof.policy_hash !== policyProofHash(policy, composition)) throw new Error(`proof ${proof.id} does not match the current policy semantics`);
  if (proof.current.satisfied !== 1 || proof.current.error || proof.current.unknown) throw new Error(`proof ${proof.id} has no clean satisfied baseline`);
}
function proposeProvedPolicy(policy, proof, at, composition = [], currentBehaviorAttestations2 = []) {
  const behaviorAttestationError = executableBehaviorAttestationError(policy, currentBehaviorAttestations2);
  if (behaviorAttestationError) throw new Error(behaviorAttestationError);
  if (policy.state !== "compiled" && policy.state !== "validating" && policy.state !== "proposed") throw new Error(`cannot attach proof while policy is ${policy.state}`);
  if (proofRank[proof.proof_class] < proofRank.P1) throw new Error(`proof ${proof.id} is ${proof.proof_class}; a clean current baseline is required`);
  requireCurrentProof(policy, proof, composition);
  return {
    ...policy,
    revision: policy.revision + 1,
    state: "proposed",
    proof: proof.id,
    updated_at: at,
    audit: [...policy.audit, { action: "proved", actor_kind: "system", actor: "hunch:evidence-harness", at, reason: `Proof ${proof.id} reached ${proof.proof_class}.`, proof: proof.id }]
  };
}
function approvePolicy(policy, proof, mode, actor, at, dispositions = [], composition = [], currentBehaviorAttestations2 = []) {
  const activationError = activationGateError(policy);
  if (activationError) throw new Error(`policy ${policy.id} cannot activate: ${activationError}`);
  requireHuman(actor);
  const behaviorAttestationError = executableBehaviorAttestationError(policy, currentBehaviorAttestations2);
  if (behaviorAttestationError) throw new Error(behaviorAttestationError);
  if (policy.exception_of && mode === "blocking") throw new Error(`exception policy ${policy.id} cannot block independently; activate its broad parent only after parent/exception composition is proved`);
  if (policy.state !== "proposed") throw new Error(`policy ${policy.id} is ${policy.state}; only a proposed policy can be activated`);
  requireCurrentProof(policy, proof, composition);
  if (mode === "blocking" && proofRank[proof.proof_class] < proofRank.P3) {
    throw new Error(`blocking activation requires P3+ proof; ${proof.id} is ${proof.proof_class}`);
  }
  if (mode === "blocking") {
    const replayError = blockingEvidenceError(proof, dispositions);
    if (replayError) throw new Error(replayError);
  }
  const event = `${mode === "blocking" ? "approval-blocking" : "approval-advisory"}:${at}`;
  return {
    ...policy,
    revision: policy.revision + 1,
    state: mode === "blocking" ? "active_blocking" : "active_advisory",
    severity: mode === "blocking" ? "blocking" : "warning",
    surfaces: policy.assertion.kind === "executable-behavior" ? ["pre_commit", "ci", "mcp", "cli"] : mode === "blocking" ? ["pre_commit", "ci", "mcp", "cli"] : ["pre_edit", "pre_commit", "ci", "mcp", "cli"],
    authority: { kind: "human", actor, event, at },
    valid_from: at,
    valid_to: null,
    updated_at: at,
    audit: [...policy.audit, {
      action: mode === "blocking" ? "approved_blocking" : "approved_advisory",
      actor_kind: "human",
      actor,
      at,
      reason: `Human activated policy as ${mode}.`,
      proof: proof.id
    }]
  };
}
function linkPolicyException(child, parent, actor, reason, at) {
  requireHuman(actor);
  if (child.id === parent.id) throw new Error("a policy cannot be its own exception parent");
  if (child.data_class !== parent.data_class) throw new Error("exception and parent must have the same data class");
  if (child.exception_of && child.exception_of !== parent.id) throw new Error(`policy ${child.id} is already linked to exception parent ${child.exception_of}`);
  if (!oppositeExceptionAssertions(child, parent)) throw new Error("exception must be the exact opposite reaches/not-reaches assertion over the same bindings and relation");
  if (!exceptionScopeIsNarrower(child, parent)) throw new Error("exception scope must be strictly narrower than and contained by its parent scope");
  if (!reason.trim()) throw new Error("exception link requires an audited human reason");
  if (child.exception_of === parent.id) return child;
  return {
    ...child,
    revision: child.revision + 1,
    state: "compiled",
    severity: "warning",
    authority: null,
    proof: null,
    exception_of: parent.id,
    updated_at: at,
    audit: [...child.audit, {
      action: "linked_exception",
      actor_kind: "human",
      actor,
      at,
      reason,
      proof: null
    }]
  };
}
function demotePolicy(policy, actor, reason, at) {
  requireHuman(actor);
  if (policy.state !== "active_blocking") throw new Error(`policy ${policy.id} is ${policy.state}; only active blocking policy can be demoted`);
  return {
    ...policy,
    revision: policy.revision + 1,
    state: "active_advisory",
    severity: "warning",
    authority: { kind: "human", actor, event: `demotion:${at}`, at },
    updated_at: at,
    audit: [...policy.audit, { action: "demoted", actor_kind: "human", actor, at, reason, proof: policy.proof }]
  };
}
function withdrawPolicy(policy, actor, reason, at) {
  requireHuman(actor);
  if (policy.state !== "active_advisory") throw new Error(`policy ${policy.id} is ${policy.state}; only active advisory policy can be withdrawn to proposed`);
  return {
    ...policy,
    revision: policy.revision + 1,
    state: "proposed",
    authority: null,
    updated_at: at,
    audit: [...policy.audit, { action: "withdrawn", actor_kind: "human", actor, at, reason, proof: policy.proof }]
  };
}
var RETIRABLE = /* @__PURE__ */ new Set(["compiled", "validating", "proposed", "active_advisory", "active_blocking"]);
function retirePolicy(policy, actor, reason, at) {
  requireHuman(actor);
  if (!RETIRABLE.has(policy.state)) {
    throw new Error(`policy ${policy.id} is ${policy.state}; only a candidate, proposed or active policy can be retired`);
  }
  return {
    ...policy,
    revision: policy.revision + 1,
    state: "retired",
    authority: null,
    valid_to: at,
    updated_at: at,
    audit: [...policy.audit, { action: "retired", actor_kind: "human", actor, at, reason, proof: policy.proof }]
  };
}

// src/constitution/staticGraphBaseline.ts
var touchesGraphOrCheckoutInputs = (files) => files.some((file) => CODE_EXTENSIONS.some((extension) => file.endsWith(extension)) || file === ".gitattributes" || file.endsWith("/.gitattributes"));
function canonicalStaticGraphBaseline(root, ref = "HEAD") {
  const repositoryRef = replacementFreeExactCommit(root, ref);
  if (!repositoryRef) throw new Error(`static graph baseline needs a resolvable Git commit, got ${ref}`);
  let current = repositoryRef;
  const seen = /* @__PURE__ */ new Set();
  while (!seen.has(current)) {
    seen.add(current);
    if (replacementFreeExactCommit(root, `${current}^2`)) return current;
    if (touchesGraphOrCheckoutInputs(replacementFreeCommitFiles(root, current))) return current;
    const parent = replacementFreeExactCommit(root, `${current}^1`);
    if (!parent) return current;
    if (parent === current) return repositoryRef;
    current = parent;
  }
  return current;
}
function isAncestorOrSame(root, ancestor, descendant) {
  return replacementFreeIsAncestorOrSame(root, ancestor, descendant);
}

// src/constitution/evaluator.ts
function snapshotHash(symbols, edges, components) {
  return canonicalHash({
    symbols: symbols.map((s) => ({ id: s.id, file: s.file, name: s.name, kind: s.kind })).sort((a, b) => a.id.localeCompare(b.id)),
    edges: edges.map((e) => ({ id: e.id, from: e.from, to: e.to, type: e.type })).sort((a, b) => a.id.localeCompare(b.id)),
    components: components.map((c) => ({ id: c.id, name: c.name, kind: c.kind, paths: [...c.paths].sort(), status: c.status })).sort((a, b) => a.id.localeCompare(b.id))
  });
}
function graphSnapshotFromRecords(root, head, symbols, stored, components = []) {
  const edges = withFileImports(symbols, stored);
  return { root, head, symbols, edges, components, graph_hash: snapshotHash(symbols, edges, components) };
}
function sourceGraphSnapshot(root, source, symbols, edges, components = []) {
  const snapshot = graphSnapshotFromRecords(root, source.kind, symbols, edges, components);
  const revision = source.revision ? `:${source.revision}` : "";
  return {
    ...snapshot,
    head: `${source.kind}${revision}:${source.content_hash}:${snapshot.graph_hash}`
  };
}
function graphSnapshot(store, root, opts = {}) {
  const symbols = opts.publicOnly ? store.json.loadAll("symbols") : store.recs("symbols");
  const edges = opts.publicOnly ? store.json.loadAll("edges") : store.recs("edges");
  const components = opts.publicOnly ? store.json.loadAll("components") : store.recs("components");
  const repositoryHead = headSha(root);
  const head = opts.head ?? (repositoryHead ? canonicalStaticGraphBaseline(root, repositoryHead) : "working-tree");
  return graphSnapshotFromRecords(root, head, symbols, edges, components);
}
function resolveSelector(snapshot, selector2) {
  const raw = selector2.selector;
  if (raw.startsWith("external:")) {
    const dependency = externalPackage(raw.slice("external:".length));
    const id = externalImportNodeId(raw.slice("external:".length));
    return dependency && id ? { resolution: "exact", ids: [id], explanation: `${raw} resolved to canonical external package ${dependency}` } : { resolution: "unsupported", ids: [], explanation: `${raw} is not a supported external package selector` };
  }
  if (raw.startsWith("symbol-id:")) {
    const id = raw.slice("symbol-id:".length);
    const found = snapshot.symbols.some((s) => s.id === id);
    return found ? { resolution: "exact", ids: [id], explanation: `${raw} resolved exactly` } : { resolution: "missing", ids: [], explanation: `${raw} does not exist in the graph` };
  }
  if (raw.startsWith("symbol:")) {
    const target = raw.slice("symbol:".length);
    const split = target.lastIndexOf(":");
    const matches = split > 0 ? snapshot.symbols.filter((s) => s.name === target.slice(split + 1) && (s.file === target.slice(0, split) || s.file.endsWith(`/${target.slice(0, split)}`))) : snapshot.symbols.filter((s) => s.name === target);
    if (matches.length === 1) return { resolution: "exact", ids: [matches[0].id], explanation: `${raw} resolved exactly` };
    if (matches.length > 1) return { resolution: "ambiguous", ids: matches.map((s) => s.id).sort(), explanation: `${raw} resolves to ${matches.length} symbols` };
    return { resolution: "missing", ids: [], explanation: `${raw} does not exist in the graph` };
  }
  if (raw.startsWith("component-id:")) {
    const id = raw.slice("component-id:".length);
    const found = snapshot.components.some((component) => component.id === id);
    return found ? { resolution: "exact", ids: [id], explanation: `${raw} resolved exactly` } : { resolution: "missing", ids: [], explanation: `${raw} does not exist in the component graph` };
  }
  if (raw.startsWith("component:")) {
    const name = raw.slice("component:".length);
    const matches = snapshot.components.filter((component) => component.name === name);
    if (matches.length === 1) return { resolution: "exact", ids: [matches[0].id], explanation: `${raw} resolved exactly` };
    if (matches.length > 1) return { resolution: "ambiguous", ids: matches.map((component) => component.id).sort(), explanation: `${raw} resolves to ${matches.length} components` };
    return { resolution: "missing", ids: [], explanation: `${raw} does not exist in the component graph` };
  }
  return { resolution: "unsupported", ids: [], explanation: `selector form "${raw}" is not supported by evaluator ${POLICY_EVALUATOR.version}` };
}
function adjacency(snapshot, relation) {
  const allowed = new Set(relation.edges);
  const out = /* @__PURE__ */ new Map();
  for (const edge of snapshot.edges) {
    if (!allowed.has(edge.type)) continue;
    const neighbors = out.get(edge.from) ?? /* @__PURE__ */ new Set();
    neighbors.add(edge.to);
    out.set(edge.from, neighbors);
  }
  return new Map([...out].map(([id, ids]) => [id, [...ids].sort()]));
}
function findPath(snapshot, start, target, relation, blocked) {
  if (blocked === start || blocked === target) return null;
  if (start === target) return [start];
  const graph = adjacency(snapshot, relation);
  const maxDepth = relation.transitive ? relation.max_depth : 1;
  const queue = [{ id: start, path: [start] }];
  const seen = /* @__PURE__ */ new Set([start]);
  while (queue.length) {
    const current = queue.shift();
    const depth = current.path.length - 1;
    if (depth >= maxDepth) continue;
    for (const next of graph.get(current.id) ?? []) {
      if (next === blocked || seen.has(next)) continue;
      const path = [...current.path, next];
      if (next === target) return path;
      seen.add(next);
      queue.push({ id: next, path });
    }
  }
  return null;
}
function matchFor(snapshot, id, relationPath) {
  const sym = snapshot.symbols.find((s) => s.id === id);
  if (sym) return { file: sym.file, symbol: sym.name, ...relationPath ? { relation_path: relationPath } : {} };
  const component = snapshot.components.find((candidate) => candidate.id === id);
  if (component) return { file: component.paths[0] ?? "", symbol: component.name, ...relationPath ? { relation_path: relationPath } : {} };
  const edge = snapshot.edges.find((candidate) => candidate.from === id || candidate.to === id);
  const evidence = edge?.provenance.evidence.find((item) => item.includes(":imports:"));
  const file = evidence?.slice(0, evidence.indexOf(":imports:")) ?? "";
  return { file, symbol: id, ...relationPath ? { relation_path: relationPath } : {} };
}
function unfinished(policy, snapshot, result, explanation) {
  return finish(policy, snapshot, result, [], explanation);
}
function finish(policy, snapshot, result, matches, explanation) {
  const body = {
    policy_id: policy.id,
    policy_revision: policy.revision,
    result,
    evaluator: { ...POLICY_EVALUATOR },
    repository: { head: snapshot.head, graph_hash: snapshot.graph_hash },
    matches,
    explanation,
    evidence_refs: [...policy.evidence]
  };
  return PolicyEvaluationSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}
function requiredBinding(policy, snapshot, selector2, role) {
  const binding = resolveSelector(snapshot, selector2);
  if (binding.resolution === "exact") return binding;
  return unfinished(policy, snapshot, "unknown", `${role} binding is ${binding.resolution}: ${binding.explanation}`);
}
function evaluatePolicyOnSnapshot(policy, snapshot) {
  try {
    if (policy.scope.repos.length) {
      const repo = basename3(snapshot.root);
      const applicable = policy.scope.repos.some((r) => r === snapshot.root || r === repo || r.endsWith(`/${repo}`));
      if (!applicable) return finish(policy, snapshot, "not_applicable", [], `repository ${repo} is outside the policy scope`);
    }
    const assertion = policy.assertion;
    if (assertion.kind === "executable-behavior") {
      return unfinished(policy, snapshot, "error", "executable-behavior requires an isolated repository checkout, not a graph snapshot");
    }
    const subject = resolveSelector(snapshot, assertion.subject);
    if (assertion.kind === "exists") {
      if (subject.resolution === "exact") {
        return finish(policy, snapshot, "satisfied", [matchFor(snapshot, subject.ids[0])], `${assertion.subject.selector} exists exactly once`);
      }
      if (subject.resolution === "missing") {
        return finish(policy, snapshot, "violated", [], `${assertion.subject.selector} does not exist in the graph`);
      }
      return unfinished(policy, snapshot, "unknown", `subject binding is ${subject.resolution}: ${subject.explanation}`);
    }
    const subjectExact = requiredBinding(policy, snapshot, assertion.subject, "subject");
    if ("result" in subjectExact) return subjectExact;
    const objectExact = requiredBinding(policy, snapshot, assertion.object, "object");
    if ("result" in objectExact) return objectExact;
    const subjectId = subjectExact.ids[0];
    const objectId = objectExact.ids[0];
    if (assertion.kind === "must-pass-through") {
      const viaExact = requiredBinding(policy, snapshot, assertion.via, "via");
      if ("result" in viaExact) return viaExact;
      const viaId = viaExact.ids[0];
      if (viaId === subjectId || viaId === objectId) {
        return unfinished(policy, snapshot, "error", "must-pass-through requires three distinct bindings");
      }
      const anyPath = findPath(snapshot, subjectId, objectId, assertion.relation);
      if (!anyPath) {
        return finish(policy, snapshot, "satisfied", [matchFor(snapshot, subjectId)], `${assertion.subject.selector} does not reach ${assertion.object.selector}; no bypass exists`);
      }
      const bypass = findPath(snapshot, subjectId, objectId, assertion.relation, viaId);
      if (bypass) {
        return finish(
          policy,
          snapshot,
          "violated",
          [matchFor(snapshot, subjectId, bypass)],
          `${assertion.subject.selector} reaches ${assertion.object.selector} without passing through ${assertion.via.selector}`
        );
      }
      return finish(
        policy,
        snapshot,
        "satisfied",
        [matchFor(snapshot, subjectId, anyPath)],
        `every discovered path from ${assertion.subject.selector} to ${assertion.object.selector} passes through ${assertion.via.selector}`
      );
    }
    const path = findPath(snapshot, subjectId, objectId, assertion.relation);
    const reaches = !!path;
    const satisfied = assertion.kind === "reaches" ? reaches : !reaches;
    const result = satisfied ? "satisfied" : "violated";
    const explanation = assertion.kind === "reaches" ? reaches ? `${assertion.subject.selector} reaches ${assertion.object.selector}` : `${assertion.subject.selector} does not reach ${assertion.object.selector}` : reaches ? `${assertion.subject.selector} reaches forbidden target ${assertion.object.selector}` : `${assertion.subject.selector} does not reach ${assertion.object.selector}`;
    return finish(policy, snapshot, result, [matchFor(snapshot, subjectId, path ?? void 0)], explanation);
  } catch (e) {
    return unfinished(policy, snapshot, "error", `deterministic evaluator failed: ${e.message}`);
  }
}
function scopeApplicability(policy, snapshot) {
  if (policy.scope.repos.length) {
    const repo = basename3(snapshot.root);
    const applies = policy.scope.repos.some((candidate) => candidate === snapshot.root || candidate === repo || candidate.endsWith(`/${repo}`));
    if (!applies) return { kind: "not_applicable", explanation: `repository ${repo} is outside ${policy.id} scope` };
  }
  if (policy.assertion.kind === "executable-behavior") return { kind: "applicable", explanation: "executable behavior repository scope applies" };
  const subject = resolveSelector(snapshot, policy.assertion.subject);
  if (subject.resolution !== "exact") {
    return { kind: "unknown", explanation: `cannot choose scoped policy ${policy.id}: subject binding is ${subject.resolution}` };
  }
  const id = subject.ids[0];
  const symbol = snapshot.symbols.find((candidate) => candidate.id === id);
  const component = snapshot.components.find((candidate) => candidate.id === id);
  if (policy.scope.paths.length) {
    if (symbol) {
      if (!policy.scope.paths.some((glob) => pathMatchesGlob(symbol.file, glob))) {
        return { kind: "not_applicable", explanation: `${symbol.file} is outside ${policy.id} path scope` };
      }
    } else if (component) {
      const concrete = component.paths.filter((path) => !/[*?]/.test(path));
      if (!concrete.length) {
        return { kind: "unknown", explanation: `component ${component.id} has no concrete path binding for ${policy.id} scope precedence` };
      }
      if (!concrete.some((path) => policy.scope.paths.some((glob) => pathMatchesGlob(path, glob)))) {
        return { kind: "not_applicable", explanation: `component ${component.id} is outside ${policy.id} path scope` };
      }
    } else {
      return { kind: "unknown", explanation: `subject ${id} has no concrete file binding for ${policy.id} path scope` };
    }
  }
  if (policy.scope.components.length) {
    const subjectComponents = component ? [component.id] : symbol ? snapshot.components.filter((candidate) => candidate.paths.some((glob) => pathMatchesGlob(symbol.file, glob))).map((candidate) => candidate.id) : [];
    if (!subjectComponents.length) {
      return { kind: "unknown", explanation: `subject ${id} has no exact component binding for ${policy.id} scope precedence` };
    }
    if (!subjectComponents.some((candidate) => policy.scope.components.includes(candidate))) {
      return { kind: "not_applicable", explanation: `subject ${id} is outside ${policy.id} component scope` };
    }
  }
  return { kind: "applicable", explanation: `${policy.id} scope applies to the exact subject binding` };
}
var CompositionOutcome = class extends Error {
  constructor(result, message) {
    super(message);
    this.result = result;
  }
  result;
};
function compositionSelection(root, members, snapshot) {
  const binding = policyCompositionBinding(root, members);
  if (!binding) throw new Error(`policy ${root.id} has no exception members to compose`);
  const policies = [root, ...members];
  const byId = new Map(policies.map((policy) => [policy.id, policy]));
  const evaluations = new Map(policies.map((policy) => [policy.id, evaluatePolicyOnSnapshot(policy, snapshot)]));
  const rootScope = scopeApplicability(root, snapshot);
  if (rootScope.kind !== "applicable") throw new CompositionOutcome(rootScope.kind, rootScope.explanation);
  const depth = (policy) => {
    let current = policy;
    let value = 0;
    const visited = /* @__PURE__ */ new Set();
    while (current.exception_of) {
      if (visited.has(current.id)) throw new Error(`exception composition contains a cycle at ${current.id}`);
      visited.add(current.id);
      const parent = byId.get(current.exception_of);
      if (!parent) throw new Error(`exception policy ${current.id} has missing composition parent ${current.exception_of}`);
      current = parent;
      value++;
    }
    if (current.id !== root.id) throw new Error(`exception policy ${policy.id} is not rooted at ${root.id}`);
    return value;
  };
  const applicable = [root];
  const applicableIds = /* @__PURE__ */ new Set([root.id]);
  for (const member of [...members].sort((left, right) => depth(left) - depth(right) || left.id.localeCompare(right.id))) {
    if (!member.exception_of || !applicableIds.has(member.exception_of)) continue;
    const scope = scopeApplicability(member, snapshot);
    if (scope.kind === "unknown") throw new CompositionOutcome("unknown", scope.explanation);
    if (scope.kind === "applicable") {
      applicable.push(member);
      applicableIds.add(member.id);
    }
  }
  const maxDepth = Math.max(...applicable.map(depth));
  const deepest = applicable.filter((policy) => depth(policy) === maxDepth).sort((a, b) => a.id.localeCompare(b.id));
  const results = new Set(deepest.map((policy) => evaluations.get(policy.id).result));
  if (results.size !== 1) throw new Error(`equally specific exception policies disagree: ${deepest.map((policy) => policy.id).join(", ")}`);
  return { binding, evaluations, applicable, selected: deepest[0] };
}
function selectedPolicyForComposition(root, members, snapshot) {
  return compositionSelection(root, members, snapshot).selected;
}
function evaluateCompositePolicyOnSnapshot(root, members, snapshot) {
  try {
    const selection = compositionSelection(root, members, snapshot);
    const selectedEvaluation = selection.evaluations.get(selection.selected.id);
    const memberHashes = Object.fromEntries(
      [root, ...members].sort((a, b) => a.id.localeCompare(b.id)).map((policy) => [policy.id, proofEvaluationHash(selection.evaluations.get(policy.id))])
    );
    const composition = {
      ...selection.binding,
      selected_policy_id: selection.selected.id,
      applicable_policy_ids: selection.applicable.map((policy) => policy.id),
      member_evaluation_hashes: memberHashes
    };
    const body = {
      policy_id: root.id,
      policy_revision: root.revision,
      result: selectedEvaluation.result,
      evaluator: { ...POLICY_EVALUATOR },
      repository: { head: snapshot.head, graph_hash: snapshot.graph_hash },
      matches: selectedEvaluation.matches,
      explanation: `composite scope selected ${selection.selected.id}: ${selectedEvaluation.explanation}`,
      evidence_refs: [...new Set([root, ...members].flatMap((policy) => policy.evidence))].sort(),
      composition
    };
    return PolicyEvaluationSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
  } catch (error) {
    const result = error instanceof CompositionOutcome ? error.result : "error";
    return finish(root, snapshot, result, [], `parent/exception composition failed: ${error.message}`);
  }
}
function evaluatePolicy(store, root, policy, opts = {}) {
  if (policy.assertion.kind === "executable-behavior") {
    if (opts.composition?.length) throw new Error("executable-behavior policies cannot participate in parent/exception composition");
    return evaluateExecutableBehaviorPolicy(root, policy, opts.behavior);
  }
  const snapshot = opts.snapshot ?? graphSnapshot(store, root, opts);
  return opts.composition?.length ? evaluateCompositePolicyOnSnapshot(policy, opts.composition, snapshot) : evaluatePolicyOnSnapshot(policy, snapshot);
}
function policyBlocks(policy, evaluation2) {
  return policy.state === "active_blocking" && !policy.exception_of && policy.severity === "blocking" && policy.authority?.kind === "human" && !activationGateError(policy) && evaluation2.result === "violated";
}
function mutationOperatorForPolicy(policy) {
  if (policy.assertion.kind === "executable-behavior") return "known-bad-regression";
  if (policy.assertion.kind === "exists") return "delete-required-symbol";
  if (policy.assertion.kind === "reaches") return "remove-required-path";
  if (policy.assertion.kind === "must-pass-through") return "add-bypass-edge";
  if (policy.assertion.relation.edges.length === 1 && policy.assertion.relation.edges[0] === "imports" && policy.assertion.object.selector.startsWith("external:")) return "add-forbidden-import";
  return "add-forbidden-edge";
}
function mutateSnapshotForPolicy(policy, snapshot) {
  const assertion = policy.assertion;
  if (assertion.kind === "executable-behavior") return null;
  const subject = resolveSelector(snapshot, assertion.subject);
  if (subject.resolution !== "exact") return null;
  const subjectId = subject.ids[0];
  let symbols = [...snapshot.symbols];
  let edges = [...snapshot.edges];
  let operator = "";
  if (assertion.kind === "exists") {
    symbols = symbols.filter((s) => s.id !== subjectId);
    edges = edges.filter((e) => e.from !== subjectId && e.to !== subjectId);
    operator = mutationOperatorForPolicy(policy);
  } else {
    const object = resolveSelector(snapshot, assertion.object);
    if (object.resolution !== "exact") return null;
    const objectId = object.ids[0];
    if (assertion.kind === "reaches") {
      const allowed = new Set(assertion.relation.edges);
      edges = edges.filter((e) => e.from !== subjectId || !allowed.has(e.type));
      operator = mutationOperatorForPolicy(policy);
    } else {
      edges.push({
        schema: "hunch.edge/1",
        id: `edge_policy_mutation_${policy.id}`,
        from: subjectId,
        to: objectId,
        type: assertion.relation.edges[0],
        reason: "deterministic proof mutation",
        strength: 1,
        provenance: { source: "derived", confidence: 1, evidence: [policy.id] },
        environment: null,
        metadata: {}
      });
      operator = mutationOperatorForPolicy(policy);
    }
  }
  return {
    operator,
    snapshot: {
      ...snapshot,
      symbols,
      edges,
      graph_hash: snapshotHash(symbols, edges, snapshot.components),
      components: snapshot.components
    }
  };
}

// src/constitution/sourceMutation.ts
import { execFileSync as execFileSync6 } from "node:child_process";
import {
  closeSync as closeSync3,
  constants,
  fstatSync,
  ftruncateSync,
  lstatSync as lstatSync3,
  mkdirSync as mkdirSync6,
  mkdtempSync as mkdtempSync4,
  openSync as openSync3,
  readFileSync as readFileSync5,
  realpathSync as realpathSync2,
  rmSync as rmSync6,
  writeFileSync as writeFileSync4,
  writeSync
} from "node:fs";
import { dirname as dirname4, isAbsolute as isAbsolute3, join as join6, posix, relative as relative2, resolve as resolve3, sep as sep3 } from "node:path";
function safeEnvironment(home, gitConfig) {
  const env = {};
  for (const key of ["PATH", "SystemRoot", "WINDIR", "TMPDIR", "TMP", "TEMP"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return {
    ...env,
    HOME: home,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    HUNCH_PRIVATE_DIR: "",
    HUNCH_SYNTH_PROVIDER: "deterministic"
  };
}
function gitArgs(root, hooks, args) {
  return [
    "-C",
    root,
    "-c",
    `core.hooksPath=${hooks}`,
    "-c",
    "core.fsmonitor=false",
    "-c",
    "credential.helper=",
    "-c",
    "filter.lfs.required=false",
    "-c",
    "filter.lfs.smudge=",
    "-c",
    "filter.lfs.process=",
    ...args
  ];
}
function unsafeLocalFilter(root, env) {
  try {
    const raw = execFileSync6("git", ["-C", root, "config", "--local", "--name-only", "--get-regexp", "^filter\\."], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return raw.trim().split("\n").some((key) => key && !key.startsWith("filter.lfs."));
  } catch {
    return false;
  }
}
function symbolForSelector(snapshot, selector2) {
  const raw = selector2.selector;
  if (raw.startsWith("symbol-id:")) return snapshot.symbols.find((symbol) => symbol.id === raw.slice("symbol-id:".length)) ?? null;
  if (!raw.startsWith("symbol:")) return null;
  const target = raw.slice("symbol:".length);
  const split = target.lastIndexOf(":");
  const matches = split > 0 ? snapshot.symbols.filter((symbol) => symbol.name === target.slice(split + 1) && (symbol.file === target.slice(0, split) || symbol.file.endsWith(`/${target.slice(0, split)}`))) : snapshot.symbols.filter((symbol) => symbol.name === target);
  return matches.length === 1 ? matches[0] : null;
}
function componentForSelector(snapshot, selector2) {
  const raw = selector2.selector;
  if (raw.startsWith("component-id:")) return snapshot.components.find((component) => component.id === raw.slice("component-id:".length)) ?? null;
  if (!raw.startsWith("component:")) return null;
  const name = raw.slice("component:".length);
  const matches = snapshot.components.filter((component) => component.name === name);
  return matches.length === 1 ? matches[0] : null;
}
function componentFiles(snapshot, component) {
  return [...new Set(snapshot.symbols.map((symbol) => symbol.file).filter((file) => component.paths.some((glob) => pathMatchesGlob(file, glob))))].sort();
}
function relativeSpecifier(fromFile, toFile) {
  let specifier = relative2(dirname4(fromFile), toFile).split(/[\\/]/).join(posix.sep);
  specifier = specifier.replace(/\.(?:tsx?|jsx?)$/, ".js");
  return specifier.startsWith(".") ? specifier : `./${specifier}`;
}
function parsedSymbolFor(graphSymbol, parsed) {
  const matches = parsed.symbols.filter((symbol) => symbol.name === graphSymbol.name && symbol.kind === graphSymbol.kind);
  const base = symbolId(graphSymbol.file, graphSymbol.name, graphSymbol.kind);
  return matches.find((_symbol, index) => (index === 0 ? base : `${base}_${index}`) === graphSymbol.id) ?? null;
}
function applyReplacements(source, replacements) {
  let result = source;
  for (const replacement of [...replacements].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, replacement.start) + replacement.text + result.slice(replacement.end);
  }
  return result;
}
function importInsertionOffset(source) {
  if (!source.startsWith("#!")) return 0;
  return Math.max(0, source.indexOf("\n") + 1);
}
function mutateSource(policy, base, sourceFile, source) {
  const assertion = policy.assertion;
  if (assertion.kind === "executable-behavior") return { error: "mutation-executable-behavior-unsupported" };
  if (assertion.kind !== "exists" && assertion.relation.edges.length === 1 && assertion.relation.edges[0] === "depends_on") {
    const subjectComponent = componentForSelector(base, assertion.subject);
    const objectComponent = componentForSelector(base, assertion.object);
    if (!subjectComponent) return { error: "mutation-subject-component-unresolved" };
    if (!objectComponent) return { error: "mutation-object-component-unresolved" };
    const targetFile = componentFiles(base, objectComponent)[0];
    if (!targetFile) return { error: "mutation-object-component-empty" };
    const parsed2 = parseSource(sourceFile, source);
    if (!parsed2?.parseable) return { error: "mutation-source-unparseable" };
    if (assertion.kind === "reaches") {
      const available = base.symbols.map((symbol) => symbol.file);
      const targets = new Set(componentFiles(base, objectComponent));
      const matching = new Set(parsed2.imports.filter((specifier2) => {
        const resolved = resolveRelativeImport(sourceFile, specifier2, available).path;
        return !!resolved && targets.has(resolved);
      }));
      if (!matching.size) return { error: "mutation-required-component-import-unresolved" };
      const lines = source.split(/(?<=\n)/);
      const next = lines.filter((line2) => {
        if (!/^\s*(?:import|export)\b/.test(line2)) return true;
        return ![...matching].some((specifier2) => line2.includes(JSON.stringify(specifier2)) || line2.includes(`'${specifier2}'`));
      }).join("");
      if (next === source) return { error: "mutation-required-component-import-unresolved" };
      return { file: sourceFile, source: next };
    }
    const specifier = relativeSpecifier(sourceFile, targetFile);
    if (parsed2.imports.some((candidate) => candidate === specifier)) return { error: "mutation-component-import-already-present" };
    const insertion = importInsertionOffset(source);
    return {
      file: sourceFile,
      source: applyReplacements(source, [{
        start: insertion,
        end: insertion,
        text: `import ${JSON.stringify(specifier)}; // hunch deterministic component mutation
`
      }])
    };
  }
  const subject = symbolForSelector(base, assertion.subject);
  if (!subject) return { error: "mutation-subject-unresolved" };
  const parsed = parseSource(subject.file, source);
  if (!parsed?.parseable) return { error: "mutation-source-unparseable" };
  const definition = parsedSymbolFor(subject, parsed);
  if (!definition) return { error: "mutation-subject-definition-unresolved" };
  if (assertion.kind === "exists") {
    return { file: subject.file, source: applyReplacements(source, [{ start: definition.startByte, end: definition.endByte, text: "" }]) };
  }
  if (assertion.kind === "not-reaches" && assertion.relation.edges.length === 1 && assertion.relation.edges[0] === "imports" && assertion.object.selector.startsWith("external:")) {
    const dependency = externalPackage(assertion.object.selector.slice("external:".length));
    if (!dependency) return { error: "mutation-external-import-unsupported" };
    if (parsed.imports.some((specifier) => externalPackage(specifier) === dependency)) {
      return { error: "mutation-forbidden-import-already-present" };
    }
    const insertion = importInsertionOffset(source);
    return {
      file: subject.file,
      source: applyReplacements(source, [{
        start: insertion,
        end: insertion,
        text: `import ${JSON.stringify(dependency)}; // hunch deterministic source mutation
`
      }])
    };
  }
  const object = symbolForSelector(base, assertion.object);
  if (!object) return { error: "mutation-object-unresolved" };
  if (assertion.kind === "reaches") {
    const allowed = new Set(assertion.relation.edges);
    const targetNames = new Set(base.edges.filter((edge) => edge.from === subject.id && allowed.has(edge.type)).map((edge) => base.symbols.find((symbol) => symbol.id === edge.to)?.name).filter((name) => !!name));
    const replacements2 = parsed.calls.filter((call) => call.atByte >= definition.startByte && call.atByte < definition.endByte && targetNames.has(call.callee)).map((call) => ({ start: call.atByte, end: call.endByte, text: "hunchMutationRemovedCall" }));
    if (!replacements2.length) return { error: "mutation-required-call-unresolved" };
    return { file: subject.file, source: applyReplacements(source, replacements2) };
  }
  if (!assertion.relation.edges.includes("calls")) return { error: "mutation-call-edge-not-supported" };
  const open = source.indexOf("{", definition.startByte);
  if (open < 0 || open >= definition.endByte) return { error: "mutation-subject-body-unsupported" };
  const replacements = [{ start: open + 1, end: open + 1, text: `
  ${object.name}(); // hunch deterministic source mutation
` }];
  if (object.file !== subject.file) {
    const specifier = relativeSpecifier(subject.file, object.file);
    if (!parsed.imports.includes(specifier)) {
      const insertion = importInsertionOffset(source);
      replacements.push({
        start: insertion,
        end: insertion,
        text: `import { ${object.name} } from ${JSON.stringify(specifier)}; // hunch deterministic source mutation
`
      });
    }
  }
  return {
    file: subject.file,
    source: applyReplacements(source, replacements)
  };
}
function removeWorktree(root, hooks, env, checkout) {
  try {
    execFileSync6("git", gitArgs(root, hooks, ["worktree", "remove", "--force", checkout]), { env, timeout: 1e4, stdio: "ignore" });
    return true;
  } catch {
    rmSync6(checkout, { recursive: true, force: true });
    try {
      execFileSync6("git", gitArgs(root, hooks, ["worktree", "remove", "--force", checkout]), { env, timeout: 1e4, stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  }
}
function openRegularSourceNoFollow(checkout, sourceFile) {
  const file = join6(checkout, sourceFile);
  const before = lstatSync3(file);
  if (before.isSymbolicLink()) throw new Error("mutation-source-symlink-unsupported");
  if (!before.isFile()) throw new Error("mutation-source-not-regular");
  const canonicalCheckout = realpathSync2(checkout);
  const canonicalFile = realpathSync2(file);
  const fromCheckout = relative2(canonicalCheckout, canonicalFile);
  if (!fromCheckout || fromCheckout === ".." || fromCheckout.startsWith(`..${sep3}`) || isAbsolute3(fromCheckout) || canonicalFile !== resolve3(canonicalCheckout, sourceFile)) {
    throw new Error("mutation-source-outside-checkout");
  }
  let descriptor;
  try {
    descriptor = openSync3(file, constants.O_RDWR | constants.O_NOFOLLOW);
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino) {
      throw new Error("mutation-source-changed-before-open");
    }
    return descriptor;
  } catch (error) {
    if (descriptor !== void 0) closeSync3(descriptor);
    if (error.code === "ELOOP") throw new Error("mutation-source-symlink-unsupported");
    throw error;
  }
}
function runSourceMutation(root, policy, base) {
  if (policy.assertion.kind === "executable-behavior") return { error_code: "mutation-executable-behavior-unsupported" };
  if (!/^[a-f0-9]{40}$/.test(base.head)) return { error_code: "mutation-base-not-immutable" };
  const cacheBase = join6(root, ".hunch-cache", "mutations");
  mkdirSync6(cacheBase, { recursive: true });
  const session = mkdtempSync4(join6(cacheBase, "mutation-"));
  const hooks = join6(session, "hooks-disabled");
  const gitConfig = join6(session, "global.gitconfig");
  const checkout = join6(session, "checkout");
  const graph = join6(session, "graph");
  mkdirSync6(hooks, { recursive: true });
  writeFileSync4(gitConfig, "");
  const env = safeEnvironment(session, gitConfig);
  let added = false;
  let store;
  let outcome = { error_code: "source-mutation-failed" };
  try {
    if (unsafeLocalFilter(root, env)) throw new Error("unsafe-local-filter-config");
    if (hasUnsafeCheckoutAttributes(root, base.head, env, { allowDisabledLfs: true })) {
      throw new Error("unsafe-checkout-attributes");
    }
    execFileSync6("git", gitArgs(root, hooks, ["worktree", "add", "--detach", "--force", checkout, base.head]), {
      env,
      timeout: 3e4,
      stdio: "ignore"
    });
    added = true;
    const subject = symbolForSelector(base, policy.assertion.subject);
    const subjectComponent = componentForSelector(base, policy.assertion.subject);
    const sourceFile = subject?.file ?? (subjectComponent ? componentFiles(base, subjectComponent)[0] : void 0);
    if (!sourceFile) throw new Error("mutation-subject-unresolved");
    const descriptor = openRegularSourceNoFollow(checkout, sourceFile);
    let mutation;
    try {
      const attempted = mutateSource(policy, base, sourceFile, readFileSync5(descriptor, "utf8"));
      if ("error" in attempted) throw new Error(attempted.error);
      mutation = attempted;
      if (mutation.file !== sourceFile) throw new Error("mutation-source-target-changed");
      const parsed = parseSource(mutation.file, mutation.source);
      if (!parsed?.parseable) throw new Error("mutation-source-unparseable");
      ftruncateSync(descriptor, 0);
      const bytes = Buffer.from(mutation.source, "utf8");
      let written = 0;
      while (written < bytes.length) {
        const count = writeSync(descriptor, bytes, written, bytes.length - written, written);
        if (!count) throw new Error("mutation-source-write-incomplete");
        written += count;
      }
    } finally {
      closeSync3(descriptor);
    }
    const diff = execFileSync6("git", gitArgs(checkout, hooks, ["diff", "--no-ext-diff", "--no-textconv", "--", mutation.file]), {
      env,
      encoding: "utf8",
      timeout: 1e4,
      stdio: ["ignore", "pipe", "ignore"]
    });
    if (!diff.trim()) throw new Error("mutation-source-diff-empty");
    if (Buffer.byteLength(diff, "utf8") > 65536) throw new Error("mutation-source-diff-too-large");
    store = new HunchStore(hunchPathsForDir(graph));
    store.json.ensureDirs();
    indexRepo(store, checkout, { churn: false, requireComplete: true });
    const snapshot = graphSnapshot(store, root, { publicOnly: true, head: base.head });
    outcome = {
      snapshot,
      evaluation: evaluatePolicyOnSnapshot(policy, snapshot),
      source_patch: { files: [mutation.file], diff, diff_hash: canonicalHash(diff) }
    };
  } catch (error) {
    const message = error.message;
    outcome = {
      error_code: /^[a-z0-9-]+$/.test(message) ? message : added ? "source-mutation-index-failed" : "source-mutation-worktree-failed"
    };
  } finally {
    try {
      store?.close();
    } catch {
    }
    if (added && !removeWorktree(root, hooks, env, checkout)) outcome = { error_code: "worktree-cleanup-failed" };
    rmSync6(session, { recursive: true, force: true });
  }
  return outcome;
}

// src/constitution/mutation.ts
function policySelectors(policy) {
  const assertion = policy.assertion;
  if (assertion.kind === "executable-behavior") return [];
  return [
    assertion.subject,
    ...assertion.kind === "exists" ? [] : [assertion.object],
    ...assertion.kind === "must-pass-through" ? [assertion.via] : []
  ];
}
function symbolForSelector2(snapshot, selector2) {
  const raw = selector2.selector;
  if (raw.startsWith("symbol-id:")) {
    return snapshot.symbols.find((symbol) => symbol.id === raw.slice("symbol-id:".length)) ?? null;
  }
  if (!raw.startsWith("symbol:")) return null;
  const target = raw.slice("symbol:".length);
  const split = target.lastIndexOf(":");
  const matches = split > 0 ? snapshot.symbols.filter((symbol) => symbol.name === target.slice(split + 1) && (symbol.file === target.slice(0, split) || symbol.file.endsWith(`/${target.slice(0, split)}`))) : snapshot.symbols.filter((symbol) => symbol.name === target);
  return matches.length === 1 ? matches[0] : null;
}
function nameForSelector(snapshot, selector2) {
  const symbol = symbolForSelector2(snapshot, selector2);
  if (symbol) return symbol.name;
  const component = componentForSelector2(snapshot, selector2);
  if (component) return component.name;
  return selector2.selector.startsWith("external:") ? externalPackage(selector2.selector.slice("external:".length)) : null;
}
function componentForSelector2(snapshot, selector2) {
  const raw = selector2.selector;
  if (raw.startsWith("component-id:")) return snapshot.components.find((component) => component.id === raw.slice("component-id:".length)) ?? null;
  if (!raw.startsWith("component:")) return null;
  const name = raw.slice("component:".length);
  const matches = snapshot.components.filter((component) => component.name === name);
  return matches.length === 1 ? matches[0] : null;
}
function graphDiff(base, mutated) {
  const baseSymbols = new Set(base.symbols.map((symbol) => symbol.id));
  const mutatedSymbols = new Set(mutated.symbols.map((symbol) => symbol.id));
  const baseEdges = new Set(base.edges.map((edge) => edge.id));
  const mutatedEdges = new Set(mutated.edges.map((edge) => edge.id));
  return {
    added_symbols: [...mutatedSymbols].filter((id) => !baseSymbols.has(id)).sort(),
    removed_symbols: [...baseSymbols].filter((id) => !mutatedSymbols.has(id)).sort(),
    added_edges: [...mutatedEdges].filter((id) => !baseEdges.has(id)).sort(),
    removed_edges: [...baseEdges].filter((id) => !mutatedEdges.has(id)).sort()
  };
}
function receipt(policy, base, input, policyHash = policySemanticHash(policy)) {
  const seed = {
    engine: MUTATION_ENGINE,
    policy_hash: policyHash,
    base_commit: base.head,
    base_graph_hash: base.graph_hash,
    kind: input.kind,
    operator: input.operator
  };
  const body = {
    id: `mut_${shortHash(canonicalJson(seed))}`,
    engine: { ...MUTATION_ENGINE },
    policy_hash: seed.policy_hash,
    base_commit: seed.base_commit,
    base_graph_hash: seed.base_graph_hash,
    ...input
  };
  return MutationReceiptSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}
function errorReceipt(policy, base, planned, kind, code, parseability = "not_applicable", policyHash = policySemanticHash(policy)) {
  return receipt(policy, base, {
    kind,
    operator: planned.operator,
    required: planned.required,
    expected: planned.expected,
    result: "error",
    passed: false,
    parseability,
    graph_diff: { added_symbols: [], removed_symbols: [], added_edges: [], removed_edges: [] },
    error_code: code
  }, policyHash);
}
function primaryMutation(root, policy, base, planned, context) {
  const expectedOperator = mutationOperatorForPolicy(context.mutation_policy);
  if (planned.operator !== expectedOperator) {
    throw new Error(`proof plan mutation ${planned.operator} does not match evaluator operator ${expectedOperator}`);
  }
  if (/^[a-f0-9]{40}$/.test(base.head)) {
    const source = runSourceMutation(root, context.mutation_policy, base);
    if (!source.snapshot || !source.evaluation || !source.source_patch) {
      const code = source.error_code ?? "source-mutation-failed";
      return {
        receipt: errorReceipt(
          policy,
          base,
          planned,
          "primary",
          code,
          code === "mutation-source-unparseable" ? "unparseable" : "not_applicable",
          context.policy_hash
        )
      };
    }
    const evaluation3 = context.evaluate(source.snapshot);
    return {
      evaluation: evaluation3,
      receipt: receipt(policy, base, {
        kind: "primary",
        operator: planned.operator,
        required: planned.required,
        mutated_graph_hash: source.snapshot.graph_hash,
        expected: planned.expected,
        result: evaluation3.result,
        passed: evaluation3.result === planned.expected,
        parseability: "parseable",
        graph_diff: graphDiff(base, source.snapshot),
        source_patch: source.source_patch,
        evaluation_hash: proofEvaluationHash(evaluation3)
      }, context.policy_hash)
    };
  }
  const mutation = mutateSnapshotForPolicy(context.mutation_policy, base);
  if (!mutation) return { receipt: errorReceipt(policy, base, planned, "primary", "mutation-unavailable", "not_applicable", context.policy_hash) };
  const evaluation2 = context.evaluate(mutation.snapshot);
  return {
    evaluation: evaluation2,
    receipt: receipt(policy, base, {
      kind: "primary",
      operator: planned.operator,
      required: planned.required,
      mutated_graph_hash: mutation.snapshot.graph_hash,
      expected: planned.expected,
      result: evaluation2.result,
      passed: evaluation2.result === planned.expected,
      parseability: "not_applicable",
      graph_diff: graphDiff(base, mutation.snapshot),
      evaluation_hash: proofEvaluationHash(evaluation2)
    }, context.policy_hash)
  };
}
function commentStringControl(policy, base, planned, context) {
  const baseline = context.evaluate(base);
  const targets = [...new Set(policySelectors(policy).map((selector2) => nameForSelector(base, selector2)).filter((name) => !!name))].sort();
  if (!targets.length) return errorReceipt(policy, base, planned, "control", "control-selector-unresolved", "not_applicable", context.policy_hash);
  const marker = targets.map((name) => `${name}()`).join(" ");
  const source = [
    "export function hunchMutationCommentStringControl(){",
    `  const marker = ${JSON.stringify(marker)};`,
    `  // ${marker}`,
    "  return marker;",
    "}",
    ""
  ].join("\n");
  const parsed = parseSource("hunch-mutation-comment-string-control.ts", source);
  const observedCalls = parsed?.calls.map((call) => call.callee).filter((name) => targets.includes(name)).sort() ?? [];
  const observedImports = parsed?.imports.filter((specifier) => targets.includes(specifier)).sort() ?? [];
  const parserPassed = !!parsed?.parseable && observedCalls.length === 0 && observedImports.length === 0;
  const result = parserPassed ? baseline.result : "error";
  return receipt(policy, base, {
    kind: "control",
    operator: planned.operator,
    required: planned.required,
    mutated_graph_hash: base.graph_hash,
    expected: planned.expected,
    result,
    passed: parserPassed && result === planned.expected,
    parseability: parsed?.parseable ? "parseable" : "unparseable",
    graph_diff: { added_symbols: [], removed_symbols: [], added_edges: [], removed_edges: [] },
    parser_control: {
      source_hash: canonicalHash(source),
      observed_target_calls: observedCalls,
      observed_target_imports: observedImports
    },
    ...parserPassed ? { evaluation_hash: proofEvaluationHash(baseline) } : { error_code: "comment-string-parser-control-failed" }
  }, context.policy_hash);
}
function sameNameControl(policy, base, planned, context) {
  const selected = policySelectors(policy).map((selector2) => symbolForSelector2(base, selector2)).filter((symbol) => !!symbol);
  if (!selected.length) {
    const selectedComponents = policySelectors(policy).map((selector2) => componentForSelector2(base, selector2)).filter((component) => !!component);
    if (!selectedComponents.length) return errorReceipt(policy, base, planned, "control", "control-selector-unresolved", "not_applicable", context.policy_hash);
    const clones2 = [...new Map(selectedComponents.map((component) => [component.id, component])).values()].map((component, index) => ({
      ...component,
      id: `${component.id}_mutation_control_${index + 1}`,
      paths: [`__hunch_controls__/same-name-component-${index + 1}/**`]
    }));
    const controlled2 = graphSnapshotFromRecords(base.root, base.head, base.symbols, base.edges, [...base.components, ...clones2]);
    const evaluation3 = context.evaluate(controlled2);
    return receipt(policy, base, {
      kind: "control",
      operator: planned.operator,
      required: planned.required,
      mutated_graph_hash: controlled2.graph_hash,
      expected: planned.expected,
      result: evaluation3.result,
      passed: evaluation3.result === planned.expected,
      parseability: "not_applicable",
      graph_diff: graphDiff(base, controlled2),
      evaluation_hash: proofEvaluationHash(evaluation3)
    }, context.policy_hash);
  }
  const unique = [...new Map(selected.map((symbol) => [symbol.id, symbol])).values()];
  const clones = unique.map((symbol, index) => ({
    ...symbol,
    id: `${symbol.id}_mutation_control_${index + 1}`,
    file: `__hunch_controls__/same-name-${index + 1}.ts`,
    calls: [],
    called_by: [],
    metrics: { ...symbol.metrics, fan_in: 0, fan_out: 0, churn_90d: 0, bug_count: 0 },
    last_changed: ""
  }));
  const controlled = graphSnapshotFromRecords(base.root, base.head, [...base.symbols, ...clones], base.edges, base.components);
  const evaluation2 = context.evaluate(controlled);
  return receipt(policy, base, {
    kind: "control",
    operator: planned.operator,
    required: planned.required,
    mutated_graph_hash: controlled.graph_hash,
    expected: planned.expected,
    result: evaluation2.result,
    passed: evaluation2.result === planned.expected,
    parseability: "not_applicable",
    graph_diff: graphDiff(base, controlled),
    evaluation_hash: proofEvaluationHash(evaluation2)
  }, context.policy_hash);
}
function runMutationHarness(root, policy, base, planned, opts = {}) {
  const context = {
    policy_hash: opts.policyHash ?? policySemanticHash(policy),
    mutation_policy: opts.mutationPolicy ?? policy,
    evaluate: opts.evaluate ?? ((snapshot) => evaluatePolicyOnSnapshot(policy, snapshot))
  };
  const receipts = [];
  const primaryEvaluations = [];
  for (const mutation of planned) {
    if (mutation.operator === "comment-string-control") receipts.push(commentStringControl(policy, base, mutation, context));
    else if (mutation.operator === "same-name-ambiguity-control") receipts.push(sameNameControl(policy, base, mutation, context));
    else {
      const primary = primaryMutation(root, policy, base, mutation, context);
      receipts.push(primary.receipt);
      if (primary.evaluation) primaryEvaluations.push(primary.evaluation);
    }
  }
  return { receipts, primary_evaluations: primaryEvaluations };
}

// src/constitution/behaviorProof.ts
function summary(evaluations) {
  const count = (result) => evaluations.filter((evaluation2) => evaluation2.result === result).length;
  return {
    total: evaluations.length,
    satisfied: count("satisfied"),
    violated: count("violated"),
    not_applicable: count("not_applicable"),
    unknown: count("unknown"),
    error: count("error"),
    receipt_hashes: evaluations.map(proofEvaluationHash)
  };
}
function replayReceipt(leg, policyHash, expected, evaluation2) {
  const body = {
    leg,
    commit: evaluation2.behavior.commit,
    expected,
    policy_hash: policyHash,
    evaluator: { ...BEHAVIOR_POLICY_EVALUATOR },
    result: evaluation2.result,
    graph_hash: evaluation2.behavior.execution_hash,
    evaluation_hash: proofEvaluationHash(evaluation2),
    ...evaluation2.behavior.error_code ? { error_code: evaluation2.behavior.error_code } : {},
    behavior: evaluation2.behavior
  };
  return ReplayReceiptSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}
function mutationReceipt(policyHash, planned, kind, evaluation2, passed) {
  const seed = {
    engine: BEHAVIOR_MUTATION_ENGINE,
    policy_hash: policyHash,
    base_commit: evaluation2.behavior.commit,
    base_graph_hash: evaluation2.behavior.execution_hash,
    kind,
    operator: planned.operator
  };
  const body = {
    id: `mut_${shortHash(canonicalHash(seed))}`,
    kind,
    operator: planned.operator,
    required: planned.required,
    engine: { ...BEHAVIOR_MUTATION_ENGINE },
    policy_hash: policyHash,
    base_commit: evaluation2.behavior.commit,
    base_graph_hash: evaluation2.behavior.execution_hash,
    mutated_graph_hash: evaluation2.behavior.execution_hash,
    expected: planned.expected,
    result: evaluation2.result,
    passed,
    parseability: "not_applicable",
    graph_diff: { added_symbols: [], removed_symbols: [], added_edges: [], removed_edges: [] },
    evaluation_hash: proofEvaluationHash(evaluation2),
    ...evaluation2.behavior.error_code ? { error_code: evaluation2.behavior.error_code } : {},
    behavior: evaluation2.behavior
  };
  return MutationReceiptSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}
function createExecutableBehaviorProofPlan(root, repository, policy, opts = {}) {
  if (policy.assertion.kind !== "executable-behavior") throw new Error(`policy ${policy.id} is not executable behavior`);
  if (policy.data_class === "public") throw new Error("executable-behavior policy materialization requires private storage");
  const head = headSha(root);
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error("executable behavior proof planning requires a current full-SHA HEAD");
  const corpus = repository.getCorpus(policy.id, { privateOnly: opts.privateOnly ?? true });
  if (!corpus || corpus.known_bad.length !== 1 || corpus.known_good.length !== 1) {
    throw new Error("executable behavior proof requires exactly one imported known-bad and one known-good commit");
  }
  const policyHash = policySemanticHash(policy);
  if (corpus.policy_hash !== policyHash) throw new Error(`behavior corpus ${corpus.id} is stale for policy ${policy.id}`);
  const bad = corpus.known_bad[0];
  const good = corpus.known_good[0];
  const body = {
    policy_id: policy.id,
    policy_candidate_hash: policyHash,
    // Bind to the immutable corpus label so a teammate in a differently named
    // clone reuses the same executable-behavior plan instead of minting a fork.
    repository: corpus.repository,
    data_class: policy.data_class,
    source_commit: policy.assertion.test.source_commit,
    valid_from_commit: policy.assertion.test.source_commit,
    evaluator: { ...BEHAVIOR_POLICY_EVALUATOR },
    mutation_engine: { ...BEHAVIOR_MUTATION_ENGINE },
    corpus_manifest: { id: corpus.id, content_hash: corpus.content_hash },
    corpus: {
      current_baseline: { kind: "commit", ref: head, label: "current committed executable behavior baseline", expected: "satisfied" },
      accepted_history: { from: head, to: head, first_parent: true, max_commits: 0, exclude: [bad.ref, good.ref].sort() },
      known_bad: [bad],
      known_good: [good]
    },
    mutations: [
      { operator: "known-bad-regression", base: bad.ref, expected: "violated", required: true },
      { operator: "selected-test-execution-control", base: good.ref, expected: "error", required: true }
    ],
    budgets: { max_commits: 0, max_mutations: 2, max_minutes: 5 },
    expected: [
      { leg: "current_baseline", result: "satisfied", classification_required: false },
      { leg: "known_bad", result: "violated", classification_required: false },
      { leg: "known_good", result: "satisfied", classification_required: false },
      { leg: "mutations", result: "violated", classification_required: false }
    ],
    evidence_refs: [...policy.evidence].sort(),
    limitations: [
      "Executable behavior proof runs only a hash-pinned node:test case through an allowlisted runner in disposable committed worktrees.",
      "The proof baseline is committed HEAD; advisory delivery may separately evaluate a content-addressed staged or working snapshot.",
      "Known-bad replay is the primary historical regression mutation; a missing-name control proves that zero executed tests cannot satisfy the evaluator.",
      "Repository test code executes as evidence but grants no authority; policy activation remains a separate explicit human action."
    ]
  };
  const contentHash = canonicalHash(body);
  return ProofPlanSchema.parse({
    id: `plan_${shortHash(contentHash)}`,
    content_hash: contentHash,
    ...body,
    created_at: opts.now ?? (/* @__PURE__ */ new Date()).toISOString()
  });
}
function proveExecutableBehaviorPolicy(root, policy, plan, opts = {}) {
  if (policy.assertion.kind !== "executable-behavior") throw new Error(`policy ${policy.id} is not executable behavior`);
  if (plan.content_hash !== proofPlanContentHash(plan)) throw new Error(`proof plan ${plan.id} content hash mismatch`);
  const policyHash = policySemanticHash(policy);
  if (plan.policy_id !== policy.id || plan.policy_candidate_hash !== policyHash) throw new Error(`proof plan ${plan.id} does not match behavior policy semantics`);
  if (plan.evaluator.name !== BEHAVIOR_POLICY_EVALUATOR.name || plan.evaluator.version !== BEHAVIOR_POLICY_EVALUATOR.version) throw new Error(`proof plan ${plan.id} behavior evaluator is stale`);
  if (plan.mutation_engine?.name !== BEHAVIOR_MUTATION_ENGINE.name || plan.mutation_engine.version !== BEHAVIOR_MUTATION_ENGINE.version) throw new Error(`proof plan ${plan.id} behavior mutation engine is stale`);
  const primaryPlan = plan.mutations.find((mutation) => mutation.operator === "known-bad-regression");
  const controlPlan = plan.mutations.find((mutation) => mutation.operator === "selected-test-execution-control");
  if (!primaryPlan || !controlPlan) throw new Error("executable behavior proof plan lacks required mutation/control operators");
  const current = evaluateExecutableBehaviorPolicy(root, policy, { commit: plan.corpus.current_baseline.ref });
  const knownBad = plan.corpus.known_bad.map((fixture) => evaluateExecutableBehaviorPolicy(root, policy, { commit: fixture.ref }));
  const knownGood = plan.corpus.known_good.map((fixture) => evaluateExecutableBehaviorPolicy(root, policy, { commit: fixture.ref }));
  const controlName = `__hunch_missing_${shortHash(policyHash)}`;
  const control = evaluateExecutableBehaviorPolicy(root, policy, { commit: controlPlan.base, selectedName: controlName });
  const replayReceipts = [
    replayReceipt("current_baseline", policyHash, "satisfied", current),
    ...knownBad.map((evaluation2) => replayReceipt("known_bad", policyHash, "violated", evaluation2)),
    ...knownGood.map((evaluation2) => replayReceipt("known_good", policyHash, "satisfied", evaluation2))
  ];
  const primaryEvaluation = knownBad.find((evaluation2) => evaluation2.behavior?.commit === primaryPlan.base) ?? knownBad[0];
  const primaryReceipt = mutationReceipt(policyHash, primaryPlan, "primary", primaryEvaluation, primaryEvaluation.result === primaryPlan.expected);
  const controlPassed = control.result === "error" && control.behavior?.error_code === "selected-test-not-executed";
  const controlReceipt = mutationReceipt(policyHash, controlPlan, "control", control, controlPassed);
  const mutationReceipts = [primaryReceipt, controlReceipt];
  const currentSummary = summary([current]);
  const badSummary = summary(knownBad);
  const goodSummary = summary(knownGood);
  const baselineSatisfied = currentSummary.satisfied === 1 && currentSummary.error === 0 && currentSummary.unknown === 0;
  const exactBad = badSummary.total > 0 && badSummary.violated === badSummary.total;
  const exactGood = goodSummary.total > 0 && goodSummary.satisfied === goodSummary.total;
  const controlsPassed = mutationReceipts.every((receipt2) => receipt2.passed);
  const proofClass = baselineSatisfied && exactBad && exactGood && controlsPassed ? "P3" : baselineSatisfied ? "P1" : "P0";
  const generatedAt = opts.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const id = proofId({ policy_hash: policyHash, plan_hash: plan.content_hash, evaluator: BEHAVIOR_POLICY_EVALUATOR });
  return PolicyProofSchema.parse({
    id,
    plan_hash: plan.content_hash,
    policy_hash: policyHash,
    evaluator: { ...BEHAVIOR_POLICY_EVALUATOR },
    mutation_engine: { ...BEHAVIOR_MUTATION_ENGINE },
    generated_at: generatedAt,
    current: currentSummary,
    known_bad: badSummary,
    known_good: goodSummary,
    accepted_history: { ...summary([]), classified_hits: [] },
    mutations: { ...summary([primaryEvaluation]), operator_coverage: { [primaryReceipt.operator]: primaryReceipt.passed ? 1 : 0 } },
    replay_receipts: replayReceipts,
    mutation_receipts: mutationReceipts,
    mutation_controls: {
      total: 1,
      passed: controlReceipt.passed ? 1 : 0,
      failed: controlReceipt.passed ? 0 : 1,
      receipt_hashes: [controlReceipt.deterministic_hash]
    },
    project_checks: {
      build: "not_run",
      test: baselineSatisfied && exactBad && exactGood ? "passed" : "failed",
      required_for_evaluator_sensitivity: true
    },
    limitations: [...plan.limitations],
    proof_class: proofClass,
    artifact_hashes: {
      policy: policyHash,
      plan: plan.content_hash,
      attestation: policy.assertion.attestation.content_hash,
      replay: policy.assertion.attestation.replay_hash,
      test_source: policy.assertion.test.source_hash,
      replay_manifest: canonicalHash(replayReceipts),
      mutation_manifest: canonicalHash(mutationReceipts),
      current_receipt: replayReceipts[0].deterministic_hash
    },
    data_class: policy.data_class
  });
}

// src/constitution/proof.ts
function summary2(results) {
  const count = (kind) => results.filter((r) => r.result === kind).length;
  return {
    total: results.length,
    satisfied: count("satisfied"),
    violated: count("violated"),
    not_applicable: count("not_applicable"),
    unknown: count("unknown"),
    error: count("error"),
    receipt_hashes: results.map((r) => r.deterministic_hash)
  };
}
var emptySummary = () => ({
  total: 0,
  satisfied: 0,
  violated: 0,
  not_applicable: 0,
  unknown: 0,
  error: 0,
  receipt_hashes: []
});
function replaySummary(receipts) {
  const count = (kind) => receipts.filter((receipt2) => receipt2.result === kind).length;
  return {
    total: receipts.length,
    satisfied: count("satisfied"),
    violated: count("violated"),
    not_applicable: count("not_applicable"),
    unknown: count("unknown"),
    error: count("error"),
    receipt_hashes: receipts.map((receipt2) => receipt2.deterministic_hash)
  };
}
function provePolicy(store, root, policy, opts = {}) {
  if (policy.assertion.kind === "executable-behavior") {
    if (!opts.plan) throw new Error("executable-behavior proof requires an exact ProofPlan");
    if (opts.composition?.length) throw new Error("executable-behavior policies cannot have exception composition");
    return proveExecutableBehaviorPolicy(root, policy, opts.plan, { now: opts.now });
  }
  if (opts.plan && (opts.plan.mutation_engine?.name !== MUTATION_ENGINE.name || opts.plan.mutation_engine.version !== MUTATION_ENGINE.version)) {
    throw new Error(`proof plan ${opts.plan.id} requires regeneration for mutation engine ${MUTATION_ENGINE.name}@${MUTATION_ENGINE.version}`);
  }
  const composition = opts.composition ?? [];
  const compositionBinding = policyCompositionBinding(policy, composition);
  if (opts.plan) assertCompositionBinding(policy, composition, opts.plan.composition);
  const evaluate = (snapshot2) => composition.length ? evaluateCompositePolicyOnSnapshot(policy, composition, snapshot2) : evaluatePolicyOnSnapshot(policy, snapshot2);
  const replay = opts.plan ? replayProofPlan(root, policy, opts.plan, { composition }) : void 0;
  const snapshot = replay?.current_snapshot ?? graphSnapshot(store, root, opts);
  const fallbackCurrent = replay ? void 0 : evaluate(snapshot);
  const mutationBase = replay?.current_snapshot ?? snapshot;
  const mutationPolicy = composition.length ? selectedPolicyForComposition(policy, composition, mutationBase) : policy;
  const plannedMutations = opts.plan?.mutations ?? [{
    operator: mutationOperatorForPolicy(mutationPolicy),
    base: mutationBase.head,
    expected: "violated",
    required: true
  }];
  const policyHash = policyProofHash(policy, composition);
  const mutationHarness = runMutationHarness(root, policy, mutationBase, plannedMutations, {
    policyHash,
    mutationPolicy,
    evaluate
  });
  const mutationSummary = summary2(mutationHarness.primary_evaluations);
  if (replay) mutationSummary.receipt_hashes = mutationHarness.primary_evaluations.map(proofEvaluationHash);
  const primaryMutationReceipts = mutationHarness.receipts.filter((receipt2) => receipt2.kind === "primary");
  const controlReceipts = mutationHarness.receipts.filter((receipt2) => receipt2.kind === "control");
  const currentSummary = replay ? replaySummary([replay.current]) : summary2(fallbackCurrent ? [fallbackCurrent] : []);
  const knownBadSummary = replay ? replaySummary(replay.known_bad) : emptySummary();
  const knownGoodSummary = replay ? replaySummary(replay.known_good) : summary2(fallbackCurrent?.result === "satisfied" ? [fallbackCurrent] : []);
  const historySummary = replay ? replaySummary(replay.accepted_history) : emptySummary();
  let proofClass = "P0";
  const baselineSatisfied = currentSummary.satisfied === 1 && currentSummary.error === 0 && currentSummary.unknown === 0;
  if (baselineSatisfied) proofClass = "P1";
  if (baselineSatisfied && replay?.history_complete) proofClass = "P2";
  const caughtKnownBad = replay?.known_bad.some((receipt2) => receipt2.expected === "violated" && receipt2.result === "violated") ?? false;
  const caughtMutation = primaryMutationReceipts.some((receipt2) => receipt2.passed && receipt2.result === "violated");
  if (baselineSatisfied && (caughtKnownBad || caughtMutation)) proofClass = "P3";
  const fallbackPlan = {
    policy_hash: policyHash,
    evaluator: POLICY_EVALUATOR,
    mutation_engine: MUTATION_ENGINE,
    ...compositionBinding ? { composition: compositionBinding } : {},
    current_graph: snapshot.graph_hash,
    mutations: plannedMutations.map((mutation) => mutation.operator),
    budgets: { max_commits: 1, max_mutations: 1, max_minutes: 1 }
  };
  const planHash = opts.plan?.content_hash ?? canonicalHash(fallbackPlan);
  const id = proofId({ policy_hash: policyHash, plan_hash: planHash, evaluator: POLICY_EVALUATOR });
  const now = opts.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const historyHits = historySummary.violated;
  const replayProblems = historySummary.error + historySummary.unknown;
  return PolicyProofSchema.parse({
    id,
    plan_hash: planHash,
    policy_hash: policyHash,
    evaluator: { ...POLICY_EVALUATOR },
    mutation_engine: { ...MUTATION_ENGINE },
    ...compositionBinding ? { composition: compositionBinding } : {},
    generated_at: now,
    current: currentSummary,
    known_bad: knownBadSummary,
    known_good: knownGoodSummary,
    accepted_history: { ...historySummary, classified_hits: [] },
    mutations: {
      ...mutationSummary,
      operator_coverage: Object.fromEntries(primaryMutationReceipts.map((receipt2) => [receipt2.operator, receipt2.passed ? 1 : 0]))
    },
    replay_receipts: replay?.replay_receipts ?? [],
    mutation_receipts: mutationHarness.receipts,
    mutation_controls: {
      total: controlReceipts.length,
      passed: controlReceipts.filter((receipt2) => receipt2.passed).length,
      failed: controlReceipts.filter((receipt2) => !receipt2.passed).length,
      receipt_hashes: controlReceipts.map((receipt2) => receipt2.deterministic_hash)
    },
    project_checks: { build: "not_run", test: "not_run", required_for_evaluator_sensitivity: false },
    limitations: [
      ...policy.limitations,
      ...replay ? [
        "Replay uses the pinned static evaluator in disposable Git worktrees; project build/tests and repository code are never executed.",
        replay.selected_history_commits.length ? `Accepted-history replay evaluated ${replay.selected_history_commits.length} bounded first-parent commit(s).` : "Accepted-history selector resolved to zero non-baseline commits.",
        ...historyHits ? [`Accepted-history contains ${historyHits} unclassified violation hit(s); no false-positive claim or blocking approval is allowed until classification.`] : [],
        ...replayProblems ? [`Accepted-history contains ${replayProblems} unknown/error result(s); they remain visible and prevent blocking approval.`] : [],
        "Primary mutation applies to an immutable disposable source checkout and must remain parseable; comment/string and same-name controls are separate, while project build/test outcomes remain non-authoritative follow-on evidence.",
        "Shadow outcomes are tracked as separate append-only measurements and never mutate this immutable proof.",
        ...compositionBinding ? [`Composite receipts bind ${compositionBinding.members.length} explicit scoped exception policy record(s) to their broad parent.`] : []
      ] : ["Gate G1 proof covers the current graph and one deterministic mutation; historical replay and shadow outcomes are not available without a ProofPlan."]
    ],
    proof_class: proofClass,
    artifact_hashes: {
      policy: policyHash,
      ...opts.plan ? { plan: opts.plan.content_hash } : {},
      ...compositionBinding ? { composition: compositionBinding.composite_hash } : {},
      ...replay?.current.graph_hash ? { graph: replay.current.graph_hash } : { graph: snapshot.graph_hash },
      ...currentSummary.receipt_hashes[0] ? { current_receipt: currentSummary.receipt_hashes[0] } : {},
      ...replay ? { replay_manifest: canonicalHash(replay.replay_receipts) } : {},
      ...primaryMutationReceipts[0] ? { mutation_receipt: primaryMutationReceipts[0].deterministic_hash } : {},
      ...mutationHarness.receipts.length ? { mutation_manifest: canonicalHash(mutationHarness.receipts) } : {}
    },
    data_class: policy.data_class
  });
}

// src/constitution/bootstrap.ts
import { basename as basename4 } from "node:path";
function clampCandidateLimit(value) {
  if (value == null || !Number.isFinite(value)) return 3;
  return Math.max(1, Math.min(3, Math.trunc(value)));
}
function durationCutoff(since, now) {
  const match = /^(\d+)([dw])$/.exec(since.trim());
  if (!match) throw new Error(`--since must be a positive duration such as 30d or 12w (got "${since}")`);
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("--since duration must be positive");
  const days = match[2] === "w" ? amount * 7 : amount;
  return Date.parse(now) - days * 864e5;
}
function eligible(decision, minDate) {
  const at = Date.parse(decision.valid_from ?? decision.date);
  return decision.status === "accepted" && !decision.superseded_by && !decision.valid_to && decision.provenance.source.includes("human_confirmed") && decision.conformance?.length === 1 && Number.isFinite(at) && at >= minDate;
}
function eventFor(root, decision, isPrivate) {
  const predicate = decision.conformance[0];
  const contentHash = canonicalHash({
    decision: decision.id,
    predicate,
    related_files: decision.related_files,
    related_components: decision.related_components,
    caused_by_bug: decision.caused_by_bug
  });
  const symbols = [predicate.subject, predicate.object].filter((v) => !!v);
  return EvidenceEventSchema.parse({
    id: `ev_${shortHash(`${decision.id}:${contentHash}`)}`,
    kind: "decision",
    occurred_at: decision.valid_from ?? decision.date,
    repository: basename4(root),
    ...decision.commit ? { commit: decision.commit } : {},
    files: decision.related_files.filter((f) => !f.startsWith("private:")),
    symbols,
    text_ref: decision.id,
    ...decision.commit ? { diff_ref: `git:${decision.commit}` } : {},
    related_records: [decision.id],
    data_class: isPrivate ? "private" : "public",
    content_hash: contentHash,
    compiler: { status: "eligible", policy: null, reason: "Structured human-confirmed Decision.conformance predicate." },
    provenance: {
      source: "derived",
      confidence: 1,
      evidence: [decision.id, ...decision.provenance.evidence],
      last_verified: decision.provenance.last_verified
    }
  });
}
function canReclassify(event) {
  const status = event?.compiler?.status;
  return !event || status === "eligible" || status === "uncompilable";
}
function bootstrapPolicies(store, root, repository, opts = {}) {
  if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
  if (opts.privateOnly && !store.hasPrivate) throw new Error("private bootstrap needs a configured Hunch private overlay");
  const now = opts.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const minDate = durationCutoff(opts.since ?? "90d", now);
  const decisions = opts.privateOnly ? store.recsInHome("decisions", "private") : opts.publicOnly ? store.json.loadAll("decisions") : store.recs("decisions");
  const candidates = decisions.filter((d) => eligible(d, minDate)).sort((a, b) => (b.valid_from ?? b.date).localeCompare(a.valid_from ?? a.date) || a.id.localeCompare(b.id));
  const maxCandidates = clampCandidateLimit(opts.maxCandidates);
  const homeView = { publicOnly: opts.publicOnly, privateOnly: opts.privateOnly };
  const openCandidates = repository.listPolicies(homeView).filter((p) => p.state === "compiled" || p.state === "validating" || p.state === "proposed").length;
  const available = Math.max(0, maxCandidates - Math.min(maxCandidates, openCandidates));
  const report = { scanned: decisions.length, eligible: candidates.length, compiled: [], covered: 0, deferred: 0, uncompilable: 0, conflicted: 0 };
  for (const decision of candidates) {
    const isPrivate = opts.privateOnly ? true : opts.publicOnly ? false : !!store.overlayRec("decisions", decision.id);
    const baseEvent = eventFor(root, decision, isPrivate);
    const priorEvent = repository.getEvidence(baseEvent.id, homeView);
    try {
      const compiled = compileDecisionRecord(store, decision, isPrivate, { now });
      const incumbent = repository.getPolicy(compiled.policy.id, homeView);
      if (incumbent) {
        report.covered++;
        if (canReclassify(priorEvent)) repository.putEvidence({
          ...baseEvent,
          related_records: [...baseEvent.related_records, incumbent.id],
          compiler: { status: "covered", policy: incumbent.id, reason: "Equivalent Policy IR already exists; lifecycle state preserved." }
        }, { private: isPrivate });
        continue;
      }
      if (report.compiled.length >= available) {
        report.deferred++;
        if (canReclassify(priorEvent) && priorEvent?.compiler?.status !== "eligible") {
          repository.putEvidence(baseEvent, { private: isPrivate });
        }
        continue;
      }
      const policy = repository.putPolicy(compiled.policy, { private: compiled.private });
      const event = repository.putEvidence({
        ...baseEvent,
        related_records: [...baseEvent.related_records, policy.id],
        compiler: { status: "compiled", policy: policy.id, reason: "Deterministic structured compatibility compilation." }
      }, { private: isPrivate });
      report.compiled.push({ evidence: event, policy });
    } catch (e) {
      report.uncompilable++;
      if (canReclassify(priorEvent) && priorEvent?.compiler?.status !== "uncompilable") repository.putEvidence({
        ...baseEvent,
        compiler: { status: "uncompilable", policy: null, reason: e.message }
      }, { private: isPrivate });
    }
  }
  return report;
}

// src/constitution/structural.ts
import { basename as basename5 } from "node:path";

// src/constitution/delta.ts
var CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|php)$/;
var SKIP_SEGMENTS = /* @__PURE__ */ new Set(["node_modules", ".git", ".hunch", "dist", "build", "coverage", ".next", "out", "vendor"]);
var MAX_CODE_FILES = 64;
var MAX_SOURCE_BYTES = 8 * 1024 * 1024;
var MAX_FACTS = 128;
function eligibleCode(file) {
  return !!file && CODE_EXT.test(file) && !file.includes(".generated.") && !file.split(/[\\/]/).some((segment) => SKIP_SEGMENTS.has(segment));
}
var symbolKey = (s) => `${s.kind}\0${s.name}`;
var callKey = (c) => `${c.caller}\0${c.callee}\0${c.member ? "1" : "0"}`;
function view(file, source) {
  if (source == null || !eligibleCode(file)) return null;
  const parsed = parseSource(file, source);
  if (!parsed) return null;
  return viewOfParsed(parsed);
}
function viewOfParsed(parsed) {
  const symbols = new Map(parsed.symbols.map((s) => [symbolKey(s), s]));
  const symbolAt = new Map(parsed.symbols.map((s, i) => [i, s]));
  const calls = /* @__PURE__ */ new Map();
  for (const [index, callees] of attributeCalls(parsed)) {
    const caller = symbolAt.get(index);
    if (!caller) continue;
    for (const [callee, member] of callees) {
      const call = { caller: caller.name, callee, member };
      calls.set(callKey(call), call);
    }
  }
  return { symbols, calls, imports: new Set(parsed.imports) };
}
function symbolRef(file, symbol) {
  return { file, name: symbol.name, kind: symbol.kind };
}
function callRef(file, call) {
  return { file, ...call };
}
function importRef(file, specifier) {
  return { file, specifier };
}
function sortByKey(items, key) {
  return items.sort((a, b) => compareCodeUnits(key(a), key(b)));
}
function extractStructuralDelta(root, commit) {
  const after = revParse(commit, root);
  const before = firstParent(after, root);
  if (!before) throw new Error(`commit ${commit} has no first parent; an initial snapshot cannot prove a fixing structural delta`);
  const addedSymbols = [];
  const removedSymbols = [];
  const movedSymbols = [];
  const addedCalls = [];
  const removedCalls = [];
  const addedImports = [];
  const removedImports = [];
  const files = /* @__PURE__ */ new Set();
  let codeFiles = 0;
  let sourceBytes = 0;
  for (const change of commitChanges(after, root)) {
    const beforeFile = change.before;
    const afterFile = change.after;
    if (beforeFile) files.add(beforeFile);
    if (afterFile) files.add(afterFile);
    if (!eligibleCode(beforeFile) && !eligibleCode(afterFile)) continue;
    if (++codeFiles > MAX_CODE_FILES) throw new Error(`structural delta exceeds ${MAX_CODE_FILES} changed code files; narrow or split the evidence commit`);
    const beforeSource = change.status === "copied" || !eligibleCode(beforeFile) ? null : fileAtRef(before, beforeFile, root);
    const afterSource = !eligibleCode(afterFile) ? null : fileAtRef(after, afterFile, root);
    sourceBytes += Buffer.byteLength(beforeSource ?? "") + Buffer.byteLength(afterSource ?? "");
    if (sourceBytes > MAX_SOURCE_BYTES) throw new Error(`structural delta exceeds ${MAX_SOURCE_BYTES} source bytes; narrow or split the evidence commit`);
    const beforeView = beforeFile ? view(beforeFile, beforeSource) : null;
    const afterView = afterFile ? view(afterFile, afterSource) : null;
    if (!beforeView && !afterView) continue;
    const beforeSymbols = beforeView?.symbols ?? /* @__PURE__ */ new Map();
    const afterSymbols = afterView?.symbols ?? /* @__PURE__ */ new Map();
    for (const [key, symbol] of afterSymbols) {
      if (!beforeSymbols.has(key)) addedSymbols.push(symbolRef(afterFile, symbol));
      else if (change.status === "renamed" && beforeFile !== afterFile) {
        movedSymbols.push({ from: beforeFile, to: afterFile, name: symbol.name, kind: symbol.kind });
      }
    }
    for (const [key, symbol] of beforeSymbols) {
      if (!afterSymbols.has(key)) removedSymbols.push(symbolRef(beforeFile, symbol));
    }
    const beforeCalls = beforeView?.calls ?? /* @__PURE__ */ new Map();
    const afterCalls = afterView?.calls ?? /* @__PURE__ */ new Map();
    for (const [key, call] of afterCalls) {
      if (!beforeCalls.has(key)) addedCalls.push(callRef(afterFile, call));
    }
    for (const [key, call] of beforeCalls) {
      if (!afterCalls.has(key)) removedCalls.push(callRef(afterFile ?? beforeFile, call));
    }
    const beforeImports = beforeView?.imports ?? /* @__PURE__ */ new Set();
    const afterImports = afterView?.imports ?? /* @__PURE__ */ new Set();
    for (const specifier of afterImports) {
      if (!beforeImports.has(specifier)) addedImports.push(importRef(afterFile, specifier));
    }
    for (const specifier of beforeImports) {
      if (!afterImports.has(specifier)) removedImports.push(importRef(afterFile ?? beforeFile, specifier));
    }
  }
  const factCount = addedSymbols.length + removedSymbols.length + movedSymbols.length + addedCalls.length + removedCalls.length + addedImports.length + removedImports.length;
  if (factCount > MAX_FACTS) throw new Error(`structural delta exceeds ${MAX_FACTS} extracted facts; narrow or split the evidence commit`);
  const body = {
    before_commit: before,
    after_commit: after,
    files: [...files].sort(compareCodeUnits),
    symbols: {
      added: sortByKey(addedSymbols, (s) => `${s.file}\0${s.kind}\0${s.name}`),
      removed: sortByKey(removedSymbols, (s) => `${s.file}\0${s.kind}\0${s.name}`),
      moved: sortByKey(movedSymbols, (s) => `${s.from}\0${s.to}\0${s.kind}\0${s.name}`)
    },
    calls: {
      added: sortByKey(addedCalls, (c) => `${c.file}\0${callKey(c)}`),
      removed: sortByKey(removedCalls, (c) => `${c.file}\0${callKey(c)}`)
    },
    imports: {
      added: sortByKey(addedImports, (i) => `${i.file}\0${i.specifier}`),
      removed: sortByKey(removedImports, (i) => `${i.file}\0${i.specifier}`)
    }
  };
  const contentHash = canonicalHash(body);
  return StructuralDeltaSchema.parse({
    id: `delta_${shortHash(contentHash)}`,
    ...body,
    content_hash: contentHash
  });
}

// src/constitution/structural.ts
var exactSelector = (symbol) => ({ selector: `symbol:${symbol.file}:${symbol.name}` });
function scopeFor(store, file, publicOnly) {
  const components = (publicOnly ? store.json.loadAll("components") : store.recs("components")).filter((c) => c.paths.some((glob) => pathMatchesGlob(file, glob))).map((c) => c.id).sort();
  return { repos: [], paths: [file], components };
}
function candidateId(assertion, scope) {
  return `cand_${shortHash(canonicalHash({ assertion, scope }))}`;
}
function alternativeFor(candidate) {
  return {
    id: candidate.id,
    basis: candidate.basis,
    reason: candidate.reason,
    assertion_hash: canonicalHash(candidate.assertion)
  };
}
function candidateContext(enumerated, selected, conflicts = [], incumbent = null, scopeSuggestion = null, counterexamples = []) {
  const alternatives = enumerated.candidates.map(alternativeFor).sort((left, right) => {
    if (selected && left.id === selected.id) return -1;
    if (selected && right.id === selected.id) return 1;
    return left.id.localeCompare(right.id);
  });
  return {
    alternatives,
    uncertainty: [...new Set(enumerated.unsupported)].sort(),
    conflicts: [...new Set(conflicts)].sort(),
    incumbent,
    scope_suggestion: scopeSuggestion,
    counterexamples: [...new Set(counterexamples)].sort()
  };
}
function structuralKey(policy) {
  return canonicalHash({ assertion: policy.assertion, scope: policy.scope, data_class: policy.data_class });
}
function scopesOverlap(left, right) {
  const repoOverlap = !left.repos.length || !right.repos.length || left.repos.some((repo) => right.repos.includes(repo));
  const pathOverlap = !left.paths.length || !right.paths.length || left.paths.some((leftPath) => right.paths.some((rightPath) => leftPath === rightPath || pathMatchesGlob(leftPath, rightPath) || pathMatchesGlob(rightPath, leftPath)));
  const componentOverlap = !left.components.length || !right.components.length || left.components.some((component) => right.components.includes(component));
  return repoOverlap && pathOverlap && componentOverlap;
}
function directConflict(candidate, incumbent) {
  const left = candidate.assertion;
  const right = incumbent.assertion;
  if (!(left.kind === "reaches" && right.kind === "not-reaches" || left.kind === "not-reaches" && right.kind === "reaches")) return false;
  return left.subject.selector === right.subject.selector && left.object.selector === right.object.selector && canonicalHash(left.relation) === canonicalHash(right.relation) && scopesOverlap(candidate.scope, incumbent.scope);
}
function counterexampleSignals(store, candidate, publicOnly) {
  const assertion = candidate.assertion;
  if (assertion.kind === "exists" || assertion.kind === "executable-behavior" || assertion.relation.transitive) return [];
  const parseSymbol = (raw) => {
    if (!raw.startsWith("symbol:")) return null;
    const target = raw.slice("symbol:".length);
    const split = target.lastIndexOf(":");
    return split > 0 ? { file: target.slice(0, split), name: target.slice(split + 1) } : null;
  };
  const subject = parseSymbol(assertion.subject.selector);
  const object = parseSymbol(assertion.object.selector);
  if (!subject || !object) return [];
  const symbols = publicOnly ? store.json.loadAll("symbols") : store.recs("symbols");
  const edges = withFileImports(symbols, publicOnly ? store.json.loadAll("edges") : store.recs("edges"));
  const objectMatches = symbols.filter((symbol) => symbol.file === object.file && symbol.name === object.name);
  if (objectMatches.length !== 1) return [];
  const objectId = objectMatches[0].id;
  const allowed = new Set(assertion.relation.edges);
  return symbols.filter((symbol) => symbol.name === subject.name && symbol.file !== subject.file && !candidate.scope.paths.includes(symbol.file)).flatMap((symbol) => {
    const reaches = edges.some((edge) => edge.from === symbol.id && edge.to === objectId && allowed.has(edge.type));
    const contradictsBroadening = assertion.kind === "reaches" ? !reaches : reaches;
    if (!contradictsBroadening) return [];
    return [`${symbol.file}:${symbol.name} is a counterexample outside the narrow scope: it ${reaches ? "does" : "does not"} satisfy ${assertion.kind} ${assertion.object.selector}`];
  }).sort().slice(0, 10);
}
function commonPathGlob(paths) {
  const unique = [...new Set(paths)].sort();
  if (unique.length < 3) return null;
  const directories = unique.map((path) => path.split("/").slice(0, -1));
  const common = [];
  for (let index = 0; ; index++) {
    const segment = directories[0]?.[index];
    if (!segment || directories.some((parts) => parts[index] !== segment)) break;
    common.push(segment);
  }
  return common.length ? `${common.join("/")}/**` : null;
}
function repeatedScopeSuggestion(candidate, policies) {
  if (candidate.assertion.kind === "exists" || candidate.assertion.kind === "executable-behavior" || !candidate.assertion.subject.selector.startsWith("component")) return null;
  const assertionHash = canonicalHash(candidate.assertion);
  const related = [...policies, candidate].filter((policy) => policy.data_class === candidate.data_class && canonicalHash(policy.assertion) === assertionHash);
  const sources = new Set(related.flatMap((policy) => policy.legacy_refs.filter((ref) => ref.startsWith("dec_"))));
  const paths = related.flatMap((policy) => policy.scope.paths);
  const path = commonPathGlob(paths);
  if (sources.size < 3 || !path) return null;
  const repoShapes = new Set(related.map((policy) => canonicalHash([...policy.scope.repos].sort())));
  if (repoShapes.size !== 1) return null;
  return {
    repos: [...candidate.scope.repos].sort(),
    paths: [path],
    components: [...new Set(related.flatMap((policy) => policy.scope.components))].sort()
  };
}
function enrichIncumbent(repository, incumbent, incoming, context, now, isPrivate) {
  const evidence = [.../* @__PURE__ */ new Set([...incumbent.evidence, ...incoming.evidence])].sort();
  const legacyRefs = [.../* @__PURE__ */ new Set([...incumbent.legacy_refs, ...incoming.legacy_refs])].sort();
  const alternatives = [...new Map([...incumbent.candidate.alternatives, ...context.alternatives].map((alternative) => [alternative.id, alternative])).values()].sort((a, b) => a.id.localeCompare(b.id));
  const candidate = {
    alternatives,
    uncertainty: [.../* @__PURE__ */ new Set([...incumbent.candidate.uncertainty, ...context.uncertainty])].sort(),
    conflicts: [.../* @__PURE__ */ new Set([...incumbent.candidate.conflicts, ...context.conflicts])].sort(),
    incumbent: incumbent.id,
    scope_suggestion: context.scope_suggestion ?? incumbent.candidate.scope_suggestion,
    counterexamples: [.../* @__PURE__ */ new Set([...incumbent.candidate.counterexamples, ...context.counterexamples])].sort()
  };
  if (canonicalHash({ evidence, legacyRefs, candidate }) === canonicalHash({ evidence: incumbent.evidence, legacyRefs: incumbent.legacy_refs, candidate: incumbent.candidate })) return incumbent;
  const enriched = PolicySpecSchema.parse({
    ...incumbent,
    revision: incumbent.revision + 1,
    evidence,
    legacy_refs: legacyRefs,
    candidate,
    updated_at: now,
    audit: [...incumbent.audit, {
      action: "enriched",
      actor_kind: "system",
      actor: "hunch:structural-delta-compiler",
      at: now,
      reason: `Linked equivalent evidence without changing assertion, scope, proof, lifecycle, or authority.`,
      proof: incumbent.proof
    }]
  });
  return repository.putPolicy(enriched, { private: isPrivate });
}
function judgmentNames(source, identifier) {
  if (!source) return true;
  const text = [
    source.title,
    source.context,
    source.decision,
    ...source.consequences,
    ...source.alternatives_rejected
  ].join("\n");
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_$])${escaped}([^A-Za-z0-9_$]|$)`, "i").test(text);
}
function enumerateStructuralCandidates(store, delta, opts = {}) {
  const symbols = opts.publicOnly ? store.json.loadAll("symbols") : store.recs("symbols");
  const edges = withFileImports(symbols, opts.publicOnly ? store.json.loadAll("edges") : store.recs("edges"));
  const components = opts.publicOnly ? store.json.loadAll("components") : store.recs("components");
  const callsFrom = /* @__PURE__ */ new Map();
  for (const edge of edges.filter((e) => e.type === "calls")) {
    const targets = callsFrom.get(edge.from) ?? /* @__PURE__ */ new Set();
    targets.add(edge.to);
    callsFrom.set(edge.from, targets);
  }
  const candidates = [];
  const unsupported = [];
  const files = new Set(symbols.map((symbol) => symbol.file));
  const componentForFile = (file, role) => {
    const matches = components.filter((component) => component.paths.some((glob) => pathMatchesGlob(file, glob)));
    if (matches.length !== 1) {
      unsupported.push(`${role} file ${file} maps to ${matches.length ? `${matches.length} components` : "no component"}`);
      return null;
    }
    return matches[0];
  };
  const subjectFor = (file, name) => {
    const matches = symbols.filter((s) => s.file === file && s.name === name);
    if (matches.length !== 1) {
      unsupported.push(`${file}:${name} subject is ${matches.length ? "ambiguous" : "missing"} in the current graph`);
      return null;
    }
    return matches[0];
  };
  const anchorForFile = (file) => {
    const added = new Set(delta.symbols.added.map((symbol) => `${symbol.file}\0${symbol.kind}\0${symbol.name}`));
    const matches = symbols.filter((symbol) => symbol.file === file && !added.has(`${symbol.file}\0${symbol.kind}\0${symbol.name}`)).sort((a, b) => a.id.localeCompare(b.id));
    if (!matches.length) unsupported.push(`${file} has no symbol present before and after the delta to anchor a file-scoped import policy`);
    return matches[0] ?? null;
  };
  const addCallCandidate = (call, basis) => {
    if (!judgmentNames(opts.judgment, call.caller) && !judgmentNames(opts.judgment, call.callee)) {
      unsupported.push(`${call.file}:${call.caller} -> ${call.callee} is structural coincidence not explicitly named by the human judgment`);
      return;
    }
    const subject = subjectFor(call.file, call.caller);
    if (!subject) return;
    const namedTargets = symbols.filter((s) => s.name === call.callee && s.id !== subject.id);
    const currentTargets = callsFrom.get(subject.id) ?? /* @__PURE__ */ new Set();
    if (basis === "removed-call" && namedTargets.length !== 1) {
      unsupported.push(`${call.file}:${call.caller} -> ${call.callee} removed-call target is ${namedTargets.length ? "ambiguous" : "missing"}`);
      return;
    }
    const matches = basis === "added-call" ? namedTargets.filter((s) => currentTargets.has(s.id)) : !currentTargets.has(namedTargets[0].id) ? namedTargets : [];
    if (matches.length !== 1) {
      unsupported.push(`${call.file}:${call.caller} -> ${call.callee} ${basis} target is ${matches.length ? "ambiguous" : "not exactly bindable"}`);
      return;
    }
    const assertion = {
      kind: basis === "added-call" ? "reaches" : "not-reaches",
      subject: exactSelector(subject),
      relation: { edges: ["calls"], transitive: false, max_depth: 1 },
      object: exactSelector(matches[0])
    };
    const scope = scopeFor(store, call.file, !!opts.publicOnly);
    candidates.push({
      id: candidateId(assertion, scope),
      assertion,
      scope,
      basis,
      reason: basis === "added-call" ? `fix/revert added exact current call ${call.caller} -> ${call.callee}` : `fix/revert removed exact call ${call.caller} -> ${call.callee}`
    });
  };
  for (const call of delta.calls.added) addCallCandidate(call, "added-call");
  for (const call of delta.calls.removed) addCallCandidate(call, "removed-call");
  for (const added of delta.symbols.added) {
    if (!judgmentNames(opts.judgment, added.name)) {
      unsupported.push(`added symbol ${added.file}:${added.name} is not explicitly named by the human judgment`);
      continue;
    }
    const subject = subjectFor(added.file, added.name);
    if (!subject) continue;
    const assertion = { kind: "exists", subject: exactSelector(subject) };
    const scope = scopeFor(store, added.file, !!opts.publicOnly);
    candidates.push({
      id: candidateId(assertion, scope),
      assertion,
      scope,
      basis: "added-symbol",
      reason: `fix/revert introduced exact current symbol ${added.file}:${added.name}`
    });
  }
  for (const removed of delta.symbols.removed) unsupported.push(`removed symbol ${removed.file}:${removed.name} has no enforceable current binding`);
  for (const moved of delta.symbols.moved) unsupported.push(`moved symbol ${moved.from}:${moved.name} -> ${moved.to} needs repair semantics, not a new policy`);
  const addRelativeImportCandidate = (ref, basis) => {
    const resolved = resolveRelativeImport(ref.file, ref.specifier, files);
    if (resolved.matches.length !== 1 || !resolved.path) {
      unsupported.push(`relative import ${ref.file}:${ref.specifier} target is ${resolved.matches.length ? "ambiguous" : "missing"} in the current graph`);
      return;
    }
    const from = componentForFile(ref.file, "source");
    const to = componentForFile(resolved.path, "target");
    if (!from || !to) return;
    if (from.id === to.id) {
      unsupported.push(`relative import ${ref.file}:${ref.specifier} stays inside component ${from.name}; the component evaluator cannot represent an internal file edge`);
      return;
    }
    const relationNamed = judgmentNames(opts.judgment, ref.specifier) || judgmentNames(opts.judgment, from.name) && judgmentNames(opts.judgment, to.name);
    if (!relationNamed) {
      unsupported.push(`relative import ${from.name} -> ${to.name} is structural coincidence not explicitly named by the human judgment`);
      return;
    }
    const currentEdge = edges.some((edge) => edge.type === "depends_on" && edge.from === from.id && edge.to === to.id);
    if (basis === "added-relative-import" && !currentEdge) {
      unsupported.push(`added relative import ${from.name} -> ${to.name} has no exact current component edge`);
      return;
    }
    if (basis === "removed-relative-import" && currentEdge) {
      unsupported.push(`removed relative import ${from.name} -> ${to.name} leaves the component dependency present through another import`);
      return;
    }
    const assertion = {
      kind: basis === "added-relative-import" ? "reaches" : "not-reaches",
      subject: { selector: `component-id:${from.id}` },
      relation: { edges: ["depends_on"], transitive: false, max_depth: 1 },
      object: { selector: `component-id:${to.id}` }
    };
    const scope = { repos: [], paths: [ref.file], components: [from.id, to.id].sort() };
    candidates.push({
      id: candidateId(assertion, scope),
      assertion,
      scope,
      basis,
      reason: basis === "added-relative-import" ? `fix/revert added exact relative component dependency ${from.name} -> ${to.name}` : `fix/revert removed exact relative component dependency ${from.name} -> ${to.name}`
    });
  };
  for (const added of delta.imports.added) {
    if (externalPackage(added.specifier)) unsupported.push(`added external import ${added.file}:${added.specifier} awaits an import assertion evaluator for positive package requirements`);
    else addRelativeImportCandidate(added, "added-relative-import");
  }
  for (const removed of delta.imports.removed) {
    const dependency = externalPackage(removed.specifier);
    const external = externalImportNodeId(removed.specifier);
    if (!dependency || !external) {
      addRelativeImportCandidate(removed, "removed-relative-import");
      continue;
    }
    if (!judgmentNames(opts.judgment, dependency) && !judgmentNames(opts.judgment, removed.specifier)) {
      unsupported.push(`removed external import ${removed.file}:${dependency} is not explicitly named by the human judgment`);
      continue;
    }
    if (opts.judgment?.retired.deps.length && !opts.judgment.retired.deps.some((specifier) => externalPackage(specifier) === dependency)) {
      unsupported.push(`removed external import ${removed.file}:${dependency} is not listed in the human judgment's retired dependencies`);
      continue;
    }
    const subject = anchorForFile(removed.file);
    if (!subject) continue;
    if (edges.some((edge) => edge.type === "imports" && edge.from === subject.id && edge.to === external)) {
      unsupported.push(`removed external import ${removed.file}:${dependency} remains present through another package subpath`);
      continue;
    }
    const assertion = {
      kind: "not-reaches",
      subject: exactSelector(subject),
      relation: { edges: ["imports"], transitive: false, max_depth: 1 },
      object: { selector: `external:${dependency}` }
    };
    const scope = scopeFor(store, removed.file, !!opts.publicOnly);
    candidates.push({
      id: candidateId(assertion, scope),
      assertion,
      scope,
      basis: "removed-import",
      reason: `fix/revert removed human-named external package ${dependency} from ${removed.file}`
    });
  }
  const eligibleCandidates = opts.retiredDependenciesOnly ? candidates.filter((candidate) => candidate.basis === "removed-import") : candidates;
  if (opts.retiredDependenciesOnly && eligibleCandidates.length !== candidates.length) {
    unsupported.push(`${candidates.length - eligibleCandidates.length} call/symbol candidate(s) excluded because the human judgment's structured signal is dependency retirement`);
  }
  const unique = new Map(eligibleCandidates.map((c) => [canonicalHash({ assertion: c.assertion, scope: c.scope }), c]));
  return {
    candidates: [...unique.values()].sort((a, b) => a.id.localeCompare(b.id)),
    unsupported: [...new Set(unsupported)].sort()
  };
}
function historyKind(source, meta) {
  const text = `${meta.subject}
${meta.body}`;
  if (/^revert\b/i.test(meta.subject.trim())) return "revert";
  if (source.caused_by_bug || /\b(fix(?:e[ds]|ing)?|bug(?:fix)?|hotfix|regression|restore[ds]?)\b/i.test(text)) return "bug_fix";
  if (source.retired.deps.length > 0) return "decision";
  return null;
}
function eventFor2(root, source, meta, kind, isPrivate, delta) {
  const contentHash = canonicalHash({ decision: source.id, commit: meta.sha, kind });
  const symbols = delta ? [.../* @__PURE__ */ new Set([
    ...delta.calls.added.flatMap((c) => [c.caller, c.callee]),
    ...delta.calls.removed.flatMap((c) => [c.caller, c.callee]),
    ...delta.symbols.added.map((s) => s.name)
  ])].sort() : [];
  return EvidenceEventSchema.parse({
    id: `ev_${shortHash(`history:${contentHash}`)}`,
    kind,
    occurred_at: meta.date,
    actor: meta.author,
    repository: basename5(root),
    commit: meta.sha,
    files: meta.files,
    symbols,
    text_ref: source.id,
    diff_ref: delta ? `git:${delta.before_commit}..${delta.after_commit}` : `git:${meta.sha}`,
    related_records: [source.id],
    data_class: isPrivate ? "private" : "public",
    content_hash: contentHash,
    ...delta ? { structural_delta: delta } : {},
    compiler: { status: "eligible", policy: null, reason: "Human-confirmed fix/revert or explicit dependency-retirement decision with an exact first-parent structural delta." },
    provenance: {
      source: "derived",
      confidence: 1,
      evidence: [source.id, `commit:${meta.sha}`],
      last_verified: source.provenance.last_verified
    }
  });
}
function canReclassify2(event) {
  const status = event?.compiler?.status;
  return !event || status === "eligible" || status === "uncompilable" || status === "conflicted";
}
function bootstrapStructuralPolicies(store, root, repository, opts = {}) {
  if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
  if (opts.privateOnly && !store.hasPrivate) throw new Error("private history bootstrap needs a configured Hunch private overlay");
  const now = opts.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const minDate = durationCutoff(opts.since ?? "90d", now);
  const decisions = opts.privateOnly ? store.recsInHome("decisions", "private") : opts.publicOnly ? store.json.loadAll("decisions") : store.recs("decisions");
  const eligible2 = decisions.flatMap((source) => {
    const at = Date.parse(source.valid_from ?? source.date);
    if (source.status !== "accepted" || source.superseded_by || source.valid_to || source.conformance?.length || !source.commit || !source.provenance.source.includes("human_confirmed") || !Number.isFinite(at) || at < minDate) return [];
    const meta = commitMeta(source.commit, root);
    if (!meta) return [];
    const kind = historyKind(source, meta);
    return kind ? [{ source, meta, kind }] : [];
  }).sort((a, b) => (b.source.valid_from ?? b.source.date).localeCompare(a.source.valid_from ?? a.source.date) || a.source.id.localeCompare(b.source.id));
  const homeView = { publicOnly: opts.publicOnly, privateOnly: opts.privateOnly };
  const maxCandidates = clampCandidateLimit(opts.maxCandidates);
  const open = repository.listPolicies(homeView).filter((p) => p.state === "compiled" || p.state === "validating" || p.state === "proposed").length;
  const available = Math.max(0, maxCandidates - Math.min(maxCandidates, open));
  const report = { scanned: decisions.length, eligible: eligible2.length, compiled: [], covered: 0, deferred: 0, uncompilable: 0, conflicted: 0 };
  for (const { source, meta, kind } of eligible2) {
    const isPrivate = opts.privateOnly ? true : opts.publicOnly ? false : !!store.overlayRec("decisions", source.id);
    let baseEvent = eventFor2(root, source, meta, kind, isPrivate);
    const prior = repository.getEvidence(baseEvent.id, homeView);
    try {
      const delta = extractStructuralDelta(root, meta.sha);
      const enumerated = enumerateStructuralCandidates(store, delta, {
        publicOnly: opts.publicOnly,
        judgment: source,
        retiredDependenciesOnly: kind === "decision"
      });
      baseEvent = eventFor2(root, source, meta, kind, isPrivate, delta);
      if (enumerated.candidates.length !== 1) {
        report.uncompilable++;
        const reason = enumerated.candidates.length > 1 ? `Ambiguous structural delta enumerated ${enumerated.candidates.length} exact supported candidates; Hunch refused to choose semantics.` : `No exact supported structural assertion. ${enumerated.unsupported.slice(0, 4).join("; ") || "The delta contains no supported call/symbol/import fact."}`;
        if (canReclassify2(prior) && (prior?.compiler?.status !== "uncompilable" || prior.compiler.reason !== reason)) {
          const context2 = candidateContext(enumerated);
          repository.putEvidence({ ...baseEvent, compiler: { status: "uncompilable", policy: null, reason, ...context2 } }, { private: isPrivate });
        }
        continue;
      }
      const candidate = enumerated.candidates[0];
      const policies = repository.listPolicies(homeView);
      const counterexamples = counterexampleSignals(store, candidate, !!opts.publicOnly);
      let context = candidateContext(enumerated, candidate, [], null, null, counterexamples);
      let compiled = compileStructuralPolicy(store, {
        source,
        evidenceId: baseEvent.id,
        commit: meta.sha,
        assertion: candidate.assertion,
        scope: candidate.scope,
        dataClass: isPrivate ? "private" : "public",
        candidate: context,
        now
      });
      const scopeSuggestion = repeatedScopeSuggestion(compiled.policy, policies);
      if (scopeSuggestion) {
        context = candidateContext(enumerated, candidate, [], null, scopeSuggestion, counterexamples);
        compiled = { ...compiled, policy: PolicySpecSchema.parse({ ...compiled.policy, candidate: context }) };
      }
      const key = structuralKey(compiled.policy);
      const incumbent = policies.find((p) => structuralKey(p) === key);
      if (incumbent) {
        report.covered++;
        const incumbentSuggestion = repeatedScopeSuggestion(compiled.policy, policies);
        context = candidateContext(enumerated, candidate, [], incumbent.id, incumbentSuggestion, counterexamples);
        const enriched = enrichIncumbent(repository, incumbent, compiled.policy, context, now, isPrivate);
        if (canReclassify2(prior)) repository.putEvidence({
          ...baseEvent,
          related_records: [...baseEvent.related_records, enriched.id],
          compiler: { status: "covered", policy: enriched.id, reason: "Equivalent assertion and scope already exist; incumbent lifecycle and authority were preserved while evidence was enriched idempotently.", ...context }
        }, { private: isPrivate });
        continue;
      }
      const conflicts = policies.filter((policy2) => directConflict(compiled.policy, policy2)).map((policy2) => policy2.id).sort();
      if (conflicts.length) {
        report.conflicted++;
        context = candidateContext(enumerated, candidate, conflicts, null, scopeSuggestion, counterexamples);
        repository.putEvidence({
          ...baseEvent,
          related_records: [...baseEvent.related_records, ...conflicts],
          compiler: {
            status: "conflicted",
            policy: null,
            reason: `Candidate directly contradicts ${conflicts.join(", ")}; no policy was minted and no authority changed.`,
            ...context
          }
        }, { private: isPrivate });
        continue;
      }
      if (report.compiled.length >= available) {
        report.deferred++;
        if (canReclassify2(prior) && prior?.compiler?.status !== "eligible") repository.putEvidence(baseEvent, { private: isPrivate });
        continue;
      }
      const policy = repository.putPolicy(compiled.policy, { private: compiled.private });
      const event = repository.putEvidence({
        ...baseEvent,
        related_records: [...baseEvent.related_records, policy.id],
        compiler: { status: "compiled", policy: policy.id, reason: `Exactly one supported candidate: ${candidate.reason}.`, ...context }
      }, { private: isPrivate });
      report.compiled.push({ evidence: event, policy });
    } catch (e) {
      if (isParserLoadError(e)) throw e;
      report.uncompilable++;
      const reason = e.message;
      if (canReclassify2(prior) && (prior?.compiler?.status !== "uncompilable" || prior.compiler.reason !== reason)) {
        repository.putEvidence({ ...baseEvent, compiler: { status: "uncompilable", policy: null, reason, alternatives: [], uncertainty: [reason], conflicts: [], incumbent: null } }, { private: isPrivate });
      }
    }
  }
  return report;
}

// src/constitution/plan.ts
function clamp(value, fallback, min, max) {
  if (value == null || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}
function hasBareNameSelector(policy) {
  const assertion = policy.assertion;
  if (assertion.kind === "executable-behavior") return false;
  const selectors = [assertion.subject, ...assertion.kind === "exists" ? [] : [assertion.object], ...assertion.kind === "must-pass-through" ? [assertion.via] : []];
  return selectors.some(({ selector: selector2 }) => selector2.startsWith("symbol:") && !selector2.slice("symbol:".length).includes(":"));
}
function relevantEvents(repository, policy, opts) {
  const refs = new Set(policy.evidence.filter((ref) => ref.startsWith("ev_")));
  return repository.listEvidence(opts).filter((event) => refs.has(event.id) || event.related_records.includes(policy.id)).sort((a, b) => a.id.localeCompare(b.id));
}
function mergeFixtures(groups) {
  const byCommit = /* @__PURE__ */ new Map();
  for (const fixture of groups.flat()) {
    const existing = byCommit.get(fixture.ref);
    if (existing && existing.expected !== fixture.expected) {
      throw new Error(`fixture commit ${fixture.ref} has conflicting ${existing.expected}/${fixture.expected} expectations`);
    }
    if (!existing) byCommit.set(fixture.ref, fixture);
  }
  return [...byCommit.values()].sort((a, b) => a.ref.localeCompare(b.ref) || a.label.localeCompare(b.label));
}
function createProofPlan(store, root, repository, policy, opts = {}) {
  if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
  if (policy.assertion.kind === "executable-behavior") {
    if (opts.composition?.length) throw new Error("executable-behavior policies cannot have exception composition");
    return createExecutableBehaviorProofPlan(root, repository, policy, { now: opts.now, privateOnly: true });
  }
  const repositoryHead = replacementFreeExactCommit(root, "HEAD");
  if (!repositoryHead) throw new Error("proof planning needs a Git repository with a current HEAD");
  const head = canonicalStaticGraphBaseline(root, repositoryHead);
  const composition = opts.composition ?? [];
  const parentHash = policySemanticHash(policy);
  const policyHash = policyProofHash(policy, composition);
  const compositionBinding = policyCompositionBinding(policy, composition);
  const corpus = repository.getCorpus(policy.id, opts);
  const repositoryName = opts.repositoryName ?? corpus?.repository ?? stableRepositoryName(root);
  if (corpus) {
    if (corpus.policy_hash !== parentHash) {
      throw new Error(`proof corpus ${corpus.id} is stale for policy ${policy.id}; re-import it after the policy semantic change`);
    }
    if (corpus.repository !== repositoryName || corpus.data_class !== policy.data_class) {
      throw new Error(`proof corpus ${corpus.id} does not match repository/data class for policy ${policy.id}`);
    }
  }
  const events = relevantEvents(repository, policy, opts);
  const sourceEvent = events.find((event) => !!event.commit);
  const readDecision = (id) => opts.publicOnly ? store.json.get("decisions", id) : opts.privateOnly ? store.overlayRec("decisions", id) : store.sharedRec("decisions", id);
  const decision = [...policy.legacy_refs, ...policy.evidence].filter((ref) => ref.startsWith("dec_")).map(readDecision).find((record) => !!record);
  const policyCommit = replacementFreeFirstCommitForFile(root, `.hunch/policies/${policy.id}.json`);
  const sourceRef = sourceEvent?.commit ?? decision?.commit ?? (policyCommit || head);
  const rawSource = replacementFreeExactCommit(root, sourceRef);
  if (!rawSource) throw new Error(`proof-plan source commit ${sourceRef} does not resolve in this repository`);
  const sourceCommit = canonicalStaticGraphBaseline(root, rawSource);
  if (!isAncestorOrSame(root, sourceCommit, head)) {
    throw new Error(`proof-plan source commit ${sourceCommit} is not an ancestor of canonical graph baseline ${head}`);
  }
  const structural = events.find((event) => event.structural_delta && (event.kind === "bug_fix" || event.kind === "revert" || event.kind === "decision"));
  const structuralKnownBad = structural?.structural_delta ? [{
    kind: "commit",
    ref: structural.structural_delta.before_commit,
    label: `first parent before linked ${structural.kind.replace("_", " ")}`,
    expected: "violated"
  }] : [];
  const knownBad = mergeFixtures([corpus?.known_bad ?? [], structuralKnownBad]);
  const knownGood = mergeFixtures([
    corpus?.known_good ?? [],
    [{ kind: "commit", ref: head, label: "current accepted baseline", expected: "satisfied" }]
  ]);
  const attestedKnownGood = knownGood.filter((fixture) => !!fixture.attestation);
  const maxCommits = clamp(opts.maxCommits, 20, 0, 500);
  const maxMutations = clamp(opts.maxMutations, 3, 0, 100);
  const mutationPolicy = composition.length ? selectedPolicyForComposition(policy, composition, graphSnapshot(store, root, { publicOnly: opts.publicOnly })) : policy;
  const operator = mutationOperatorForPolicy(mutationPolicy);
  const plannedMutations = [
    { operator, base: head, expected: "violated", required: true },
    { operator: "comment-string-control", base: head, expected: "satisfied", required: true },
    {
      operator: "same-name-ambiguity-control",
      base: head,
      expected: hasBareNameSelector(policy) ? "unknown" : "satisfied",
      required: true
    }
  ].slice(0, maxMutations);
  const body = {
    policy_id: policy.id,
    policy_candidate_hash: policyHash,
    repository: repositoryName,
    data_class: policy.data_class,
    source_commit: sourceCommit,
    valid_from_commit: sourceCommit,
    evaluator: { ...POLICY_EVALUATOR },
    mutation_engine: { ...MUTATION_ENGINE },
    ...compositionBinding ? { composition: compositionBinding } : {},
    ...corpus ? { corpus_manifest: { id: corpus.id, content_hash: corpus.content_hash } } : {},
    corpus: {
      current_baseline: { kind: "commit", ref: head, label: "current repository baseline", expected: "satisfied" },
      accepted_history: {
        from: sourceCommit,
        to: head,
        first_parent: true,
        max_commits: maxCommits,
        exclude: [.../* @__PURE__ */ new Set([
          ...knownBad.map((fixture) => fixture.ref),
          ...attestedKnownGood.map((fixture) => fixture.ref)
        ])].sort()
      },
      known_bad: knownBad,
      known_good: knownGood
    },
    mutations: plannedMutations,
    budgets: {
      max_commits: maxCommits,
      max_mutations: maxMutations,
      max_minutes: clamp(opts.maxMinutes, 5, 1, 120)
    },
    expected: [
      { leg: "current_baseline", result: "satisfied", classification_required: false },
      ...knownBad.length ? [{ leg: "known_bad", result: "violated", classification_required: false }] : [],
      { leg: "known_good", result: "satisfied", classification_required: false },
      { leg: "accepted_history", classification_required: true },
      ...maxMutations > 0 ? [{ leg: "mutations", result: "violated", classification_required: false }] : []
    ],
    evidence_refs: [.../* @__PURE__ */ new Set([...policy.evidence, ...events.map((event) => event.id)])].sort(),
    limitations: [
      "ProofPlan generation does not execute accepted-history replay or project tests.",
      "Known-bad commits are included only when an attributable fix/revert delta identifies the first parent.",
      ...attestedKnownGood.length ? ["Human-attested known-good fixtures are replayed as explicit corpus evidence and excluded from accepted-history sampling; attestation cannot waive a policy or grant authority."] : [],
      ...compositionBinding ? [`Plan binds the broad parent and ${compositionBinding.members.length} explicit scoped exception policy record(s) into one evaluator receipt.`] : [],
      ...policy.limitations
    ]
  };
  const contentHash = canonicalHash(body);
  return ProofPlanSchema.parse({
    id: `plan_${shortHash(contentHash)}`,
    content_hash: contentHash,
    ...body,
    created_at: opts.now ?? (/* @__PURE__ */ new Date()).toISOString()
  });
}

// src/constitution/card.ts
var proofRank2 = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 };
function buildProofCard(policy, proof, dispositions = [], composition = [], shadowPrecision = null) {
  let semanticMatch = proof.policy_hash === policyProofHash(policy, composition);
  try {
    assertCompositionBinding(policy, composition, proof.composition);
  } catch {
    semanticMatch = false;
  }
  const baselineClean = proof.current.total === 1 && proof.current.satisfied === 1 && proof.current.unknown === 0 && proof.current.error === 0;
  const dispositionAssessment = assessHistoryDispositions(proof, dispositions);
  const evidenceError = blockingEvidenceError(proof, dispositions);
  const activationError = policy.activation_gate?.status === "blocked" ? policy.activation_gate.reason : null;
  const proofStrongEnough = proofRank2[proof.proof_class] >= proofRank2.P3;
  const eligible2 = semanticMatch && baselineClean && proofStrongEnough && !evidenceError && !activationError;
  const canBlock = eligible2 && policy.state === "active_blocking" && policy.severity === "blocking" && policy.authority?.kind === "human";
  const unknownResults = proof.current.unknown + proof.known_bad.unknown + proof.known_good.unknown + proof.accepted_history.unknown + proof.mutations.unknown;
  const errorResults = proof.current.error + proof.known_bad.error + proof.known_good.error + proof.accepted_history.error + proof.mutations.error;
  const actions = [];
  if (!semanticMatch) actions.push("Regenerate the plan and proof for the current policy semantics.");
  if (dispositionAssessment.unresolved_count) actions.push("Classify every accepted-history violation with an exact human disposition before considering blocking approval.");
  if (dispositionAssessment.counts.false_positive_selector + dispositionAssessment.counts.false_positive_semantics + dispositionAssessment.counts.false_positive_stale > 0) actions.push("Repair and re-prove the policy before blocking because a human classified a historical hit as a false positive.");
  if (dispositionAssessment.counts.true_positive_accepted_exception > 0) actions.push("Prove combined parent/exception semantics before treating an accepted exception as resolved.");
  if (dispositionAssessment.counts.unknown_insufficient_parser > 0) actions.push("Improve parser support and re-prove before resolving an unknown historical hit.");
  if (unknownResults || errorResults) actions.push("Repair or explicitly resolve every unknown/error proof result.");
  if (proof.mutation_controls.failed) actions.push("Repair every failed required mutation control before considering blocking approval.");
  if (policy.candidate.conflicts.length) actions.push("Resolve every direct candidate conflict with a human disposition before lifecycle promotion.");
  if (activationError) actions.push(`Activation is mechanically blocked: ${activationError}`);
  if (shadowPrecision?.recommendation === "eligible_for_p4_review") actions.push("Shadow thresholds are met; a human may review P4 evidence, but measurement grants no authority.");
  else if (shadowPrecision) actions.push("Continue bounded shadow review until every reported precision threshold is met.");
  if (eligible2 && !canBlock) actions.push("A human may review and explicitly activate blocking mode; the proof and any earlier advisory approval grant no blocking authority by themselves.");
  if (!eligible2 && actions.length === 0) actions.push("Strengthen the evidence vector before requesting blocking approval.");
  actions.push("Review the exact assertion, scope, evidence, and limitations before any lifecycle action.");
  const body = {
    policy: {
      id: policy.id,
      statement: policy.statement,
      state: policy.state,
      severity: policy.severity,
      data_class: policy.data_class,
      assertion: policy.assertion,
      scope: policy.scope,
      evidence: [...policy.evidence],
      candidate: policy.candidate,
      exception_of: policy.exception_of,
      activation_gate: policy.activation_gate
    },
    proof: { id: proof.id, proof_class: proof.proof_class, plan_hash: proof.plan_hash, generated_at: proof.generated_at },
    evidence_vector: {
      current: proof.current,
      known_bad: proof.known_bad,
      known_good: proof.known_good,
      accepted_history: proof.accepted_history,
      mutations: proof.mutations,
      mutation_controls: proof.mutation_controls
    },
    project_checks: proof.project_checks,
    composition: proof.composition ?? null,
    shadow_precision: shadowPrecision,
    history_dispositions: {
      current: dispositionAssessment.current,
      counts: dispositionAssessment.counts,
      missing_commits: dispositionAssessment.missing_commits,
      unresolved_count: dispositionAssessment.unresolved_count
    },
    uncertainty: {
      unclassified_history_hits: dispositionAssessment.unresolved_count,
      unknown_results: unknownResults,
      error_results: errorResults,
      limitations: [...proof.limitations],
      compiler_uncertainty: [...policy.candidate.uncertainty],
      candidate_conflicts: [...policy.candidate.conflicts]
    },
    authority: {
      current: policy.authority,
      eligible_for_human_blocking_approval: eligible2,
      can_block_now: canBlock,
      blocking_evidence_error: activationError ?? evidenceError
    },
    actions
  };
  return { card_hash: canonicalHash(body), ...body };
}
function line(label, summary3) {
  return `${label}: ${summary3.total} total \xB7 ${summary3.satisfied} satisfied \xB7 ${summary3.violated} violated \xB7 ${summary3.not_applicable} n/a \xB7 ${summary3.unknown} unknown \xB7 ${summary3.error} error`;
}
function renderProofCard(card) {
  return [
    `CONSTITUTION PROOF CARD  ${card.policy.id}`,
    `  ${card.policy.statement}`,
    `  state: ${card.policy.state} \xB7 severity: ${card.policy.severity} \xB7 proof: ${card.proof.proof_class} (${card.proof.id})`,
    `  assertion: ${JSON.stringify(card.policy.assertion)}`,
    `  scope: ${JSON.stringify(card.policy.scope)}`,
    `  evidence: ${card.policy.evidence.join(", ") || "none"}`,
    `  candidate alternatives: ${card.policy.candidate.alternatives.length} \xB7 conflicts: ${card.policy.candidate.conflicts.length} \xB7 incumbent: ${card.policy.candidate.incumbent ?? "none"}`,
    `  scope suggestion: ${card.policy.candidate.scope_suggestion ? JSON.stringify(card.policy.candidate.scope_suggestion) : "none \u2014 narrow compiled scope retained"}`,
    `  exception parent: ${card.policy.exception_of ?? "none"}`,
    ...card.policy.activation_gate ? [`  activation gate: ${card.policy.activation_gate.status} \u2014 ${card.policy.activation_gate.reason}`] : [],
    `  ${line("current", card.evidence_vector.current)}`,
    `  ${line("known bad", card.evidence_vector.known_bad)}`,
    `  ${line("known good", card.evidence_vector.known_good)}`,
    `  ${line("accepted history", card.evidence_vector.accepted_history)}`,
    `  history dispositions: ${card.history_dispositions.current.length} current \xB7 ${card.history_dispositions.counts.true_positive_actionable} actionable true positive \xB7 ${card.history_dispositions.unresolved_count} unresolved`,
    `  ${line("mutations", card.evidence_vector.mutations)}`,
    `  mutation controls: ${card.evidence_vector.mutation_controls.passed}/${card.evidence_vector.mutation_controls.total} passed \xB7 ${card.evidence_vector.mutation_controls.failed} failed`,
    `  project checks: build ${card.project_checks.build} \xB7 test ${card.project_checks.test} \xB7 never required for evaluator sensitivity`,
    ...card.composition ? [`  composition: ${card.composition.root_policy_id} + ${card.composition.members.length} exception(s) \xB7 ${card.composition.composite_hash}`] : [],
    ...card.shadow_precision ? [`  shadow: ${card.shadow_precision.window.applicable} recent applicable \xB7 ${card.shadow_precision.window.violated} violated \xB7 precision ${card.shadow_precision.precision.confirmed == null ? "n/a" : (card.shadow_precision.precision.confirmed * 100).toFixed(1) + "%"} \xB7 ${card.shadow_precision.recommendation}`] : [],
    `  uncertainty: ${card.uncertainty.unclassified_history_hits} unclassified history hit \xB7 ${card.uncertainty.unknown_results} unknown \xB7 ${card.uncertainty.error_results} error`,
    `  blocking readiness: ${card.authority.eligible_for_human_blocking_approval ? "eligible for explicit human review" : `not eligible${card.authority.blocking_evidence_error ? ` \u2014 ${card.authority.blocking_evidence_error}` : ""}`}`,
    `  authority: ${card.authority.current?.kind === "human" ? card.authority.current.actor : "none \u2014 proof cannot activate policy"}`,
    ...card.uncertainty.limitations.map((limitation) => `  limitation: ${limitation}`),
    ...card.uncertainty.compiler_uncertainty.map((uncertainty) => `  compiler uncertainty: ${uncertainty}`),
    ...card.uncertainty.candidate_conflicts.map((conflict) => `  candidate conflict: ${conflict}`),
    ...card.history_dispositions.current.map((disposition) => `  history disposition: ${disposition.commit} \xB7 ${disposition.classification} \xB7 ${disposition.actor} \xB7 ${disposition.id}`),
    ...card.policy.candidate.counterexamples.map((counterexample) => `  counterexample: ${counterexample}`),
    ...card.actions.map((action) => `  action: ${action}`),
    `  card: ${card.card_hash}`
  ].join("\n");
}

// src/constitution/behaviorAttestation.ts
import { existsSync as existsSync5, readFileSync as readFileSync6, readdirSync as readdirSync2 } from "node:fs";
import { join as join7 } from "node:path";
var HASH = /^sha1:[a-f0-9]{40}$/;
var HUMAN_ACTOR = /^(human|github|git):[^\s]+$/i;
var BehaviorAttestationSchema = external_exports.object({
  id: external_exports.string().regex(/^g2behaviorattest_[a-f0-9]{10}$/),
  content_hash: external_exports.string().regex(HASH),
  candidate_id: external_exports.string().regex(/^g2behavior_[a-f0-9]{10}$/),
  candidate_hash: external_exports.string().regex(HASH),
  commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
  review_hash: external_exports.string().regex(HASH),
  replay_id: external_exports.string().regex(/^g2behaviorreplay_[a-f0-9]{10}$/),
  replay_hash: external_exports.string().regex(HASH),
  dependency_snapshot_ids: external_exports.array(external_exports.string().regex(/^g2deps_[a-f0-9]{10}$/)).min(1).max(2),
  disposition: external_exports.enum(["selected", "rejected"]),
  actor: external_exports.string().regex(HUMAN_ACTOR, "behavior attestation requires an explicit human actor (human:, github:, or git:)"),
  reason: external_exports.string().trim().min(1).max(4e3),
  supersedes: external_exports.string().regex(/^g2behaviorattest_[a-f0-9]{10}$/).nullable(),
  data_class: external_exports.literal("private"),
  authority: external_exports.literal("none"),
  effects: external_exports.literal("review_only"),
  created_at: external_exports.string().datetime({ offset: true })
}).strict();
function behaviorAttestationContentHash(attestation) {
  const { id: _id, content_hash: _contentHash, ...body } = attestation;
  return canonicalHash(body);
}
function currentBehaviorAttestations(records) {
  const parsed = records.map((record) => BehaviorAttestationSchema.parse(record));
  const byId = new Map(parsed.map((record) => [record.id, record]));
  if (byId.size !== parsed.length) throw new Error("duplicate behavior attestation id");
  const identity = (record) => `${record.candidate_id}:${record.candidate_hash}`;
  const childCount = /* @__PURE__ */ new Map();
  for (const record of parsed) {
    if (!record.supersedes) continue;
    const parent = byId.get(record.supersedes);
    if (!parent) throw new Error(`behavior attestation ${record.id} supersedes missing ${record.supersedes}`);
    if (identity(parent) !== identity(record) || parent.commit !== record.commit) {
      throw new Error(`behavior attestation ${record.id} supersedes a different exact candidate`);
    }
    childCount.set(parent.id, (childCount.get(parent.id) ?? 0) + 1);
    if (childCount.get(parent.id) > 1) throw new Error(`behavior attestation ${parent.id} has a branched supersession chain`);
  }
  for (const record of parsed) {
    const visited = /* @__PURE__ */ new Set();
    let cursor = record;
    while (cursor?.supersedes) {
      if (visited.has(cursor.id)) throw new Error(`behavior attestation chain contains a cycle at ${cursor.id}`);
      visited.add(cursor.id);
      cursor = byId.get(cursor.supersedes);
    }
  }
  const current = parsed.filter((record) => !childCount.has(record.id));
  const targets = /* @__PURE__ */ new Set();
  for (const record of current) {
    const key = identity(record);
    if (targets.has(key)) throw new Error(`behavior candidate ${key} has multiple current attestations`);
    targets.add(key);
  }
  return current.sort((left, right) => left.candidate_id.localeCompare(right.candidate_id) || left.id.localeCompare(right.id));
}
var BehaviorAttestationRepository = class {
  constructor(store) {
    this.store = store;
  }
  store;
  list() {
    const dir = this.store.privateDir ? join7(this.store.privateDir, "behavior-attestations") : void 0;
    if (!dir || !existsSync5(dir)) return [];
    const records = readdirSync2(dir).filter((name) => name.endsWith(".json")).sort().map((name) => {
      try {
        if (!/^g2behaviorattest_[a-f0-9]{10}\.json$/.test(name)) throw new Error("unexpected attestation filename");
        const parsed = BehaviorAttestationSchema.parse(JSON.parse(readFileSync6(join7(dir, name), "utf8")));
        if (parsed.content_hash !== behaviorAttestationContentHash(parsed) || parsed.id !== `g2behaviorattest_${shortHash(parsed.content_hash)}`) {
          throw new Error(`behavior attestation ${parsed.id} content hash mismatch`);
        }
        if (name !== `${parsed.id}.json`) throw new Error(`filename does not match attestation ${parsed.id}`);
        return parsed;
      } catch (error) {
        throw new Error(`invalid behavior-attestations/${name}: ${error.message}`);
      }
    });
    currentBehaviorAttestations(records);
    return records;
  }
  current() {
    return currentBehaviorAttestations(this.list());
  }
};

// src/constitution/service.ts
function policyEvaluationEnvelope(result) {
  return {
    ...result.evaluation,
    enforcement: {
      blocks: result.blocks,
      strict_error: result.strict_error,
      gate_error: result.gate_error ?? null
    }
  };
}
function relationSummary(policy) {
  return {
    id: policy.id,
    statement: policy.statement,
    state: policy.state,
    severity: policy.severity,
    data_class: policy.data_class,
    scope: policy.scope,
    exception_of: policy.exception_of
  };
}
function sameStringSet(left, right) {
  const leftSorted = [...left].sort();
  const rightSorted = [...right].sort();
  return leftSorted.length === rightSorted.length && leftSorted.every((value, index) => value === rightSorted[index]);
}
function pathFallsWithin(path, broader) {
  if (path === broader) return true;
  if (!broader.endsWith("/**")) return false;
  const prefix = broader.slice(0, -3);
  return path.startsWith(`${prefix}/`);
}
function scopeFallsWithin(scope, suggestion) {
  if (!sameStringSet(scope.repos, suggestion.repos)) return false;
  if (!scope.components.every((component) => suggestion.components.includes(component))) return false;
  return scope.paths.length > 0 && suggestion.paths.length > 0 && scope.paths.every((path) => suggestion.paths.some((broader) => pathFallsWithin(path, broader)));
}
function shadowCommitEligible(root, policy, commit) {
  if (policy.assertion.kind !== "executable-behavior") return true;
  const sourceCommit = policy.assertion.test.source_commit;
  const check = spawnSync5("git", ["-C", root, "merge-base", "--is-ancestor", sourceCommit, commit], {
    encoding: "utf8",
    env: replacementFreeGitEnvironment(),
    stdio: ["ignore", "ignore", "pipe"]
  });
  if (check.status === 0) return true;
  if (check.status === 1) return false;
  throw new Error(`cannot compare shadow commit ${commit} with policy introduction ${sourceCommit}: ${(check.stderr ?? "").trim() || `git exited ${check.status}`}`);
}
function shadowAncestryCommit(record) {
  return record.evaluation.repository.base ?? record.evaluation.repository.head;
}
var ConstitutionService = class {
  constructor(store, root, publicHome) {
    this.store = store;
    this.root = root;
    this.repository = new PolicyRepository(root, store, publicHome);
    this.behaviorAttestations = new BehaviorAttestationRepository(store);
  }
  store;
  root;
  repository;
  behaviorAttestations;
  list(opts = {}) {
    const all = this.repository.listPolicies(opts);
    return opts.state ? all.filter((p) => p.state === opts.state) : all;
  }
  get(id, opts = {}) {
    const policy = this.repository.getPolicy(id, opts);
    if (!policy) throw new Error(`policy ${id} not found`);
    return policy;
  }
  composition(policy, opts = {}) {
    return compositionDescendants(policy, this.list(opts));
  }
  proof(id, opts = {}) {
    const proof = this.repository.getProof(id, opts);
    if (!proof) throw new Error(`proof ${id} not found`);
    return proof;
  }
  card(id, opts = {}) {
    const policy = this.get(id, opts);
    if (!policy.proof) throw new Error(`policy ${id} has no proof`);
    const proof = this.proof(policy.proof, opts);
    const dispositions = this.repository.listDispositions(opts).filter((record) => record.policy_id === policy.id && record.proof_id === proof.id);
    const shadow = this.shadowReport(id, {}, opts);
    return buildProofCard(policy, proof, dispositions, this.composition(policy, opts), shadow.counts.total || shadow.counts.stale_excluded ? shadow : null);
  }
  corpus(id, opts = {}) {
    this.get(id, opts);
    const corpus = this.repository.getCorpus(id, opts);
    if (!corpus) throw new Error(`policy ${id} has no imported proof corpus`);
    return corpus;
  }
  importCorpus(id, raw, opts = {}) {
    const policy = this.get(id);
    const compiled = compileProofCorpus(this.root, policy, raw, opts);
    const home = this.repository.homeOfPolicy(policy.id);
    const existing = this.repository.getCorpus(policy.id, home === "public" ? { publicOnly: true } : { privateOnly: true });
    return existing?.id === compiled.id ? existing : this.repository.putCorpus(compiled, policy.id);
  }
  compile(decisionId, opts = {}) {
    const compiled = compileDecisionPolicy(this.store, decisionId, opts);
    const home = compiled.private || this.store.unified ? { privateOnly: true } : { publicOnly: true };
    const existing = this.repository.getPolicy(compiled.policy.id, home);
    if (existing) return existing;
    return this.repository.putPolicy(compiled.policy, { private: compiled.private });
  }
  bootstrap(opts = {}) {
    return opts.history ? bootstrapStructuralPolicies(this.store, this.root, this.repository, opts) : bootstrapPolicies(this.store, this.root, this.repository, opts);
  }
  plan(id, opts = {}) {
    const policy = this.get(id, opts);
    const home = opts.publicOnly ? "public" : opts.privateOnly ? "private" : this.repository.homeOfPolicy(id);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const composition = this.composition(policy, homeOpts);
    const generated = createProofPlan(this.store, this.root, this.repository, policy, { ...opts, ...homeOpts, composition });
    return this.repository.getPlan(generated.id, homeOpts) ?? this.repository.putPlan(generated, policy.id, { private: home === "private", public: home === "public" });
  }
  prove(id, opts = {}) {
    const policy = this.get(id);
    const behaviorBindingError = executableBehaviorAttestationError(policy, this.behaviorAttestations.current());
    if (behaviorBindingError) throw new Error(behaviorBindingError);
    const publicOnly = policy.data_class === "public" && this.repository.homeOfPolicy(id) === "public";
    const homeOpts = publicOnly ? { publicOnly: true } : { privateOnly: true };
    const composition = this.composition(policy, homeOpts);
    const plan = this.plan(id, { publicOnly, now: opts.now, repositoryName: opts.repositoryName });
    const proof = provePolicy(this.store, this.root, policy, { publicOnly, now: opts.now, plan, composition });
    this.repository.putProof(proof, policy.id);
    const proposed = proposeProvedPolicy(policy, proof, opts.now ?? proof.generated_at, composition, this.behaviorAttestations.current());
    return { policy: this.repository.putPolicy(proposed), proof };
  }
  approve(id, mode, actor, opts = {}) {
    const policy = this.get(id);
    const behaviorBindingError = executableBehaviorAttestationError(policy, this.behaviorAttestations.current());
    if (behaviorBindingError) throw new Error(behaviorBindingError);
    if (!policy.proof) throw new Error(`policy ${id} has no proof`);
    const home = this.repository.homeOfPolicy(id);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const proof = this.proof(policy.proof, homeOpts);
    const dispositions = this.repository.listDispositions(homeOpts).filter((record) => record.policy_id === id && record.proof_id === proof.id);
    const composition = this.composition(policy, homeOpts);
    const approved = approvePolicy(policy, proof, mode, actor, opts.now ?? (/* @__PURE__ */ new Date()).toISOString(), dispositions, composition, this.behaviorAttestations.current());
    return this.repository.putPolicy(approved);
  }
  historyDispositions(id, opts = {}) {
    const policy = this.get(id, opts);
    if (!policy.proof) throw new Error(`policy ${id} has no proof`);
    const proof = this.proof(policy.proof, opts);
    const audit = this.repository.listDispositions(opts).filter((record) => record.policy_id === id && record.proof_id === proof.id);
    const current = currentHistoryDispositions(audit);
    const violations = proof.replay_receipts.filter((receipt2) => receipt2.leg === "accepted_history" && receipt2.result === "violated").map((receipt2) => ({
      commit: receipt2.commit,
      receipt_hash: receipt2.deterministic_hash,
      disposition: current.find((record) => record.commit === receipt2.commit && record.receipt_hash === receipt2.deterministic_hash) ?? null
    }));
    return { policy_id: id, proof_id: proof.id, violations, current, audit };
  }
  classifyHistory(id, commit, classification, actor, reason, opts = {}) {
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("history disposition commit must be a full lowercase 40-character SHA");
    const policy = this.get(id);
    if (!policy.proof) throw new Error(`policy ${id} has no proof`);
    const home = this.repository.homeOfPolicy(id);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const proof = this.proof(policy.proof, homeOpts);
    const receipt2 = proof.replay_receipts.find((candidate) => candidate.leg === "accepted_history" && candidate.result === "violated" && candidate.commit === commit);
    if (!receipt2) throw new Error(`proof ${proof.id} has no violated accepted-history receipt for commit ${commit}`);
    const disposition = compileHistoryDisposition(policy, proof, receipt2, classification, actor, reason, {
      ...opts,
      composition: this.composition(policy, homeOpts)
    });
    return this.repository.putDisposition(disposition, policy.id);
  }
  compileShadowRecord(id, opts = {}) {
    const policy = this.get(id);
    if (!policy.proof) throw new Error(`policy ${id} has no proof`);
    const home = this.repository.homeOfPolicy(id);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const proof = this.proof(policy.proof, homeOpts);
    const composition = this.composition(policy, homeOpts);
    const expectedHash = policyProofHash(policy, composition);
    if (proof.policy_hash !== expectedHash) throw new Error(`proof ${proof.id} does not match current policy semantics`);
    const started = performance.now();
    const evaluation2 = evaluatePolicy(this.store, this.root, policy, {
      publicOnly: home === "public",
      composition,
      snapshot: opts.snapshot,
      behavior: opts.behavior
    });
    const latencyMs = opts.latencyMs ?? performance.now() - started;
    const sameMatches = canonicalJson(evaluation2.matches);
    const alsoDetectedBy = evaluation2.result === "violated" ? this.evaluate({ activeOnly: true, publicOnly: home === "public", snapshot: opts.snapshot, behavior: opts.behavior }).filter((candidate) => candidate.policy.id !== id && candidate.evaluation.result === "violated" && canonicalJson(candidate.evaluation.matches) === sameMatches).map((candidate) => candidate.policy.id) : [];
    const record = compileShadowEvaluation(policy, proof, expectedHash, evaluation2, alsoDetectedBy, latencyMs, opts.now);
    return record;
  }
  recordShadow(id, opts = {}) {
    const record = this.compileShadowRecord(id, opts);
    return this.repository.putShadowEvaluation(record, record.policy_id);
  }
  classifyShadow(id, shadowId, classification, actor, reason, opts = {}) {
    const policy = this.get(id);
    const home = this.repository.homeOfPolicy(id);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const evaluation2 = this.repository.listShadowEvaluations(homeOpts).find((record) => record.id === shadowId && record.policy_id === id);
    if (!evaluation2) throw new Error(`shadow evaluation ${shadowId} not found for policy ${id}`);
    return this.repository.putShadowDisposition(compileShadowDisposition(evaluation2, classification, actor, reason, opts), policy.id);
  }
  shadowReport(id, thresholds = {}, opts = {}) {
    const policy = this.get(id, opts);
    if (!policy.proof) throw new Error(`policy ${id} has no proof`);
    const proof = this.proof(policy.proof, opts);
    const records = this.repository.listShadowEvaluations(opts).filter((record) => record.policy_id === id);
    const audit = this.repository.listShadowDispositions(opts).filter((record) => record.policy_id === id);
    const current = currentShadowDispositions(audit);
    const history = this.repository.listDispositions(opts).filter((record) => record.policy_id === id && record.proof_id === proof.id);
    const scoringRecords = records.filter((record) => shadowCommitEligible(this.root, policy, shadowAncestryCommit(record)));
    const report = scoreShadowPrecision(policy, proof, scoringRecords, audit, history, thresholds);
    return {
      ...report,
      evaluations: records.map((record) => ({
        record,
        disposition: current.find((candidate) => candidate.shadow_id === record.id) ?? null
      })),
      disposition_audit: audit
    };
  }
  demote(id, actor, reason, opts = {}) {
    const policy = this.get(id);
    const demoted = demotePolicy(policy, actor, reason, opts.now ?? (/* @__PURE__ */ new Date()).toISOString());
    return this.repository.putPolicy(demoted);
  }
  /** Targeted advisory withdrawal (§57): active_advisory → proposed; authority
   *  returns to the human pool and the policy re-enters the escalation loop. */
  withdraw(id, actor, reason, opts = {}) {
    const policy = this.get(id);
    const withdrawn = withdrawPolicy(policy, actor, reason, opts.now ?? (/* @__PURE__ */ new Date()).toISOString());
    return this.repository.putPolicy(withdrawn);
  }
  /** Permanent retirement: active/proposed → retired; window closed, history kept. */
  retire(id, actor, reason, opts = {}) {
    const policy = this.get(id);
    const retired = retirePolicy(policy, actor, reason, opts.now ?? (/* @__PURE__ */ new Date()).toISOString());
    return this.repository.putPolicy(retired);
  }
  linkException(id, parentId, actor, reason, opts = {}) {
    const child = this.get(id);
    const parent = this.get(parentId);
    const childHome = this.repository.homeOfPolicy(child.id);
    const parentHome = this.repository.homeOfPolicy(parent.id);
    if (childHome !== parentHome) throw new Error("exception and parent must live in the same public/private policy home");
    const linked = linkPolicyException(child, parent, actor, reason, opts.now ?? (/* @__PURE__ */ new Date()).toISOString());
    return this.repository.putPolicy(linked, { private: childHome === "private" });
  }
  relations(id, opts = {}) {
    const policy = this.get(id, opts);
    const policies = this.list(opts);
    const parent = policy.exception_of ? policies.find((candidate) => candidate.id === policy.exception_of) : void 0;
    return {
      policy: relationSummary(policy),
      exception_parent: parent ? relationSummary(parent) : null,
      missing_exception_parent: policy.exception_of && !parent ? policy.exception_of : null,
      exceptions: policies.filter((candidate) => candidate.exception_of === policy.id).map(relationSummary)
    };
  }
  consolidation(id, opts = {}) {
    const anchor = this.get(id, opts);
    const suggestion = anchor.candidate.scope_suggestion;
    if (!suggestion) {
      return {
        anchor: relationSummary(anchor),
        suggested_scope: null,
        status: "unavailable",
        members: [],
        independent_decisions: [],
        counterexamples: [],
        conflicts: [],
        exception_linked_members: [],
        reasons: ["Policy has no compiler-produced advisory scope suggestion; consolidation is unavailable."]
      };
    }
    if (anchor.exception_of) {
      return {
        anchor: relationSummary(anchor),
        suggested_scope: suggestion,
        status: "unavailable",
        members: [],
        independent_decisions: [],
        counterexamples: [],
        conflicts: [],
        exception_linked_members: [anchor.id],
        reasons: ["An explicit exception policy cannot anchor consolidation until combined exception semantics are implemented and proved."]
      };
    }
    const assertion = canonicalJson(anchor.assertion);
    const policies = this.list(opts);
    const members = policies.filter((candidate) => candidate.data_class === anchor.data_class).filter((candidate) => canonicalJson(candidate.assertion) === assertion).filter((candidate) => candidate.exception_of === null).filter((candidate) => scopeFallsWithin(candidate.scope, suggestion));
    const independentDecisions = [...new Set(members.flatMap((candidate) => candidate.legacy_refs.filter((ref) => ref.startsWith("dec_"))))].sort();
    const counterexamples = [...new Set(members.flatMap((candidate) => candidate.candidate.counterexamples))].sort();
    const conflicts = [...new Set(members.flatMap((candidate) => candidate.candidate.conflicts))].sort();
    const exceptionLinkedMembers = members.filter((candidate) => policies.some((other) => other.exception_of === candidate.id)).map((candidate) => candidate.id);
    const active = members.filter((candidate) => candidate.state === "active_advisory" || candidate.state === "active_blocking").map((candidate) => candidate.id);
    const reasons = [
      "Candidate is an advisory review packet only; no policy is merged, widened, evaluated, activated, or enforced.",
      ...members.length < 3 ? [`Only ${members.length} matching narrow policy record(s) fall within the suggested scope; at least three are required.`] : [],
      ...independentDecisions.length < 3 ? [`Only ${independentDecisions.length} independent decision reference(s) support the group; at least three are required.`] : [],
      ...counterexamples.length ? [`${counterexamples.length} counterexample signal(s) challenge broader consolidation.`] : [],
      ...conflicts.length ? [`${conflicts.length} direct conflict signal(s) require human disposition first.`] : [],
      ...exceptionLinkedMembers.length ? [`Exception-linked policy member(s) require combined exception semantics first: ${exceptionLinkedMembers.join(", ")}.`] : [],
      ...active.length ? [`Active policy member(s) require explicit human migration rather than consolidation: ${active.join(", ")}.`] : []
    ];
    const reviewable = members.length >= 3 && independentDecisions.length >= 3 && counterexamples.length === 0 && conflicts.length === 0 && exceptionLinkedMembers.length === 0 && active.length === 0;
    return {
      anchor: relationSummary(anchor),
      suggested_scope: suggestion,
      status: reviewable ? "reviewable" : "challenged",
      members: members.map(relationSummary),
      independent_decisions: independentDecisions,
      counterexamples,
      conflicts,
      exception_linked_members: exceptionLinkedMembers,
      reasons
    };
  }
  evaluate(opts = {}) {
    let policies = opts.id ? [this.get(opts.id, opts)] : this.list(opts);
    if (opts.activeOnly) {
      policies = policies.filter((policy) => policy.state === "active_advisory" || policy.state === "active_blocking");
    }
    return policies.map((policy) => {
      const composition = this.composition(policy, opts);
      const evaluation2 = evaluatePolicy(this.store, this.root, policy, {
        publicOnly: opts.publicOnly,
        composition,
        behavior: opts.behavior,
        snapshot: opts.snapshot
      });
      let proof;
      let dispositions = [];
      if (policy.state === "active_blocking" && policy.proof) {
        const home = opts.publicOnly ? "public" : this.repository.homeOfPolicy(policy.id);
        const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
        proof = this.repository.getProof(policy.proof, homeOpts);
        dispositions = this.repository.listDispositions(homeOpts).filter((record) => record.policy_id === policy.id && record.proof_id === policy.proof);
      }
      const behaviorBindingError = executableBehaviorAttestationError(policy, this.behaviorAttestations.current());
      const activeActivationError = policy.state === "active_advisory" || policy.state === "active_blocking" ? activationGateError(policy) : null;
      const gateError = behaviorBindingError ?? activeActivationError ?? blockingProofError(policy, proof, dispositions, composition, this.behaviorAttestations.current());
      return {
        policy,
        evaluation: evaluation2,
        blocks: !gateError && policyBlocks(policy, evaluation2),
        strict_error: policy.state === "active_blocking" && (evaluation2.result === "error" || !!gateError),
        ...gateError ? { gate_error: gateError } : {}
      };
    });
  }
};

export {
  sourceGraphSnapshot,
  renderProofCard,
  policyEvaluationEnvelope,
  shadowCommitEligible,
  shadowAncestryCommit,
  ConstitutionService
};
