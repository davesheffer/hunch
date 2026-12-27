import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  McpServer
} from "./shared-7CL45IGQ.js";
import {
  StdioServerTransport
} from "./shared-RLMEAMX6.js";
import {
  CallToolRequestSchema,
  InitializeRequestSchema,
  ListToolsRequestSchema,
  RootsListChangedNotificationSchema
} from "./shared-B5XIZWQ5.js";
import {
  CHANGE_IDENTITY_ALGORITHM,
  CHANGE_IDENTITY_SCHEMA_VERSION,
  ChangeProofSchema,
  StateRefusal,
  SubscribeResponseSchema,
  capabilities,
  conventionSupplements,
  createStateAccess,
  deriveChangeIdentity,
  deriveChangeProof,
  partitionOf,
  readState,
  recordsState,
  stateHomeFor,
  subscribeState,
  withWriteLock,
  writeState
} from "./shared-KM53MEDZ.js";
import {
  noSuchFile,
  noSuchFileFor,
  whyLine
} from "./shared-JU3UHNCK.js";
import {
  PROJECT_DNA_CATEGORIES,
  PROJECT_DNA_DELTA_SCHEMA_VERSION,
  PROJECT_DNA_MATCH_SCHEMA_VERSION,
  PROJECT_DNA_SCHEMA_VERSION,
  compareCandidates,
  diffProjectDna,
  discoverProjectDna,
  evaluateProjectDnaMatch,
  projectDnaDeliverySupplement
} from "./shared-H6BV7JVJ.js";
import {
  allDesigns,
  designHome,
  knownRepoDeps
} from "./shared-MTRI6C7I.js";
import {
  localChangeRows,
  recordWorkspaceSnapshot,
  renderBranchTable,
  renderWorktreeTable,
  snapshotHasHome,
  workspaceLedgerView,
  workspaceSummaryLine
} from "./shared-NK7UI62S.js";
import {
  ANSWER_CHARS,
  fitLines,
  formatSearchHit,
  formatStructure,
  ruleStateTag
} from "./shared-4REZ3AWK.js";
import {
  renderImpact,
  renderMarkdown,
  reportIsClean,
  verdict
} from "./shared-Y2T23TCN.js";
import {
  DEFAULT_CHECK_TIMEOUT_MS,
  armExecutionObligations,
  askedNested,
  buildTaskRankingQuery,
  callerPath,
  currentSource,
  folderInRoot,
  loadPipelineState,
  milestoneAfterTask,
  persistTaskRecord,
  renderRecalledLine,
  renderTaskReport,
  runReportConformance,
  savePipelineState,
  snapshotDeliveredRecords,
  takenAs,
  taskSelectionSupplements,
  textFromFolder,
  verificationLauncherFor,
  writeTaskReportHtml
} from "./shared-EY4XYOQT.js";
import {
  checkConformance
} from "./shared-WT36MUCE.js";
import {
  KEEP_OUT,
  overlayNote,
  showsOverlayMemory
} from "./shared-VUYF57TF.js";
import {
  localWorktreeChanges,
  scanWorktreesAsync
} from "./shared-XEMRBDNP.js";
import {
  askHookDaemon,
  hookDaemonEnabled
} from "./shared-FDSJ3ZMB.js";
import {
  markerFor
} from "./shared-XEMHMBZQ.js";
import {
  cloneHooksLine
} from "./shared-WFVW6SEB.js";
import {
  SERVER_HOOKS,
  dropStandIn,
  hasStandIn,
  noteServerHeard,
  tooOldForSettings
} from "./shared-W4UX7Z6G.js";
import {
  mayAnswer,
  me,
  recordThought,
  settleThought,
  settledByDecision,
  thinkingBehind,
  thinkingSupplements,
  threads,
  threadsForScope
} from "./shared-2HKJKTNS.js";
import {
  answerQuestion,
  approvalState,
  canonicalSource,
  grillingProtocol,
  importHld,
  openCount,
  readDraft,
  reimportBlock,
  sourceSha,
  writeDraft
} from "./shared-LXRGFP7Q.js";
import {
  CaptureBatchRequestSchema,
  CaptureBatchResultSchema,
  CaptureRequestSchema,
  ReadRequestSchema,
  ReadResponseSchema,
  RecordsRequestSchema,
  RecordsResponseSchema,
  STATE_CAPTURE_BATCH_VERSION,
  STATE_CAPTURE_VERSION,
  STATE_READ_VERSION,
  STATE_RECORDS_VERSION,
  STATE_SUBSCRIBE_VERSION,
  STATE_WRITE_VERSION,
  SubscribeRequestSchema,
  WriteRequestSchema,
  WriteResultSchema,
  assertDerivedState,
  captureTransform,
  derivedId,
  normalizeAssertion
} from "./shared-5DLN7UK3.js";
import {
  ConstitutionService,
  policyEvaluationEnvelope,
  sourceGraphSnapshot
} from "./shared-P6SZQJSB.js";
import {
  actionableEscalations,
  commitRepairEscalations,
  editConflictEscalations,
  escalationHeadline,
  pendingEscalations,
  policyEscalations,
  readActivePendingRepairs,
  withheldRewrites
} from "./shared-ILY4D322.js";
import {
  mayReplace
} from "./shared-D6LIY247.js";
import {
  memoryStranded
} from "./shared-A52HG7PW.js";
import {
  hooksLeftBehind
} from "./shared-NGL7W2XQ.js";
import {
  replacedHistoryNote
} from "./shared-S7ZKK3Z2.js";
import {
  VERDICTS,
  appendRuleLog,
  askCode,
  askLine,
  challengeRule,
  currentRunContext,
  findMemory,
  flushCapture,
  flushMemoryHome,
  flushStateWrite,
  heldNotice,
  inNextCommitMode,
  isPrivateRecord,
  notTheirs,
  onlyExclusions,
  openPlan,
  openSignoff,
  parseAnswer,
  pendingSignoffs,
  pinSharedRemote,
  planLine,
  premiseEscalations,
  settleSignoff,
  signerHere,
  signerName
} from "./shared-HQ6PNNIS.js";
import {
  assertCompleteRepoScan,
  scanRepo
} from "./shared-TNMPZEHE.js";
import {
  ELSEWHERE,
  advertisedTeamRemoteContract,
  applyImportedAdrReview,
  confirmCommand,
  docEchoNote,
  ensureTeamOverlay,
  isAgentTestimony,
  isTeamStoreTrusted,
  leanGroundingEnabled,
  memoryElsewhere,
  migrateCommand,
  nowData,
  otherTeamStoreMessage,
  overlayMatchesTeamRemote,
  pendingImportedAdrReviews,
  publicHome,
  readTeamConfig,
  readWikiManifestAt,
  refreshExistingGrounding,
  takeGroundingSkipNotice,
  teamRemoteContract,
  teamSharedRef,
  teamWiringConsented,
  untrustedTeamStoreMessage,
  wikiStatus
} from "./shared-D43OX3CA.js";
import {
  HOOK_TOOL
} from "./shared-PIKYHWE6.js";
import {
  PolicyRepository,
  canonicalJson
} from "./shared-YYYU2BME.js";
import {
  HunchStore,
  STATE_KINDS,
  WHY_CAP,
  WHY_RECORD_ID,
  formatWhyRecord,
  isStateKind,
  judgeDecisionFiles,
  more,
  notIndexed,
  selectEmbedder,
  stateSupplements,
  threadFor,
  threadLine,
  threadText,
  usesHunch,
  whyPage,
  withGraphNote
} from "./shared-MNOYAKP7.js";
import {
  buildCorrectionConstraint,
  effectiveForbids,
  saidAgain,
  sameRule
} from "./shared-5NCXN4AJ.js";
import {
  LessonReferenceSchema,
  ReportClaimSchema,
  ReportRecordSchema,
  TaskIdSchema,
  finishReportTask,
  inferConsultedClaims,
  listReportTasks,
  readLessonHistory,
  readTaskReport,
  recordReportClaim,
  recordReportDurability,
  recordReportSave,
  recordTaskDelivery,
  reportHash,
  reportPresentationEnabled,
  resolveBareClaim,
  startReportTask,
  unseenLessons
} from "./shared-KABMERLN.js";
import {
  recordServed
} from "./shared-VDWQ7ZAE.js";
import {
  ACCEPTED_DELIVERY_PROFILE_POLICIES,
  DELIVERY_PROFILES,
  buildDeliveryEnvelope,
  listingOrder
} from "./shared-SABKXKBF.js";
import {
  KEPT_HERE,
  privateNote,
  unmergedTag
} from "./shared-OWCY5A7A.js";
import {
  asOfDate,
  checkFreshnessRevision,
  checkedOutBranch,
  currentBranch,
  describePullFailure,
  foreignRepoEnv,
  initiatorFromClient,
  lastChangeDate,
  pathKnownToHistory,
  pullHunchStatusDetailed,
  readConfig,
  readGate,
  revExists,
  revParse,
  sameRemoteUrl,
  teamPullIsFresh,
  withInitiator,
  workspacesConfig,
  worktreePaths
} from "./shared-NIY4H23U.js";
import {
  signingAs
} from "./shared-FW3IB3MV.js";
import {
  bareTitle,
  standing,
  standingNote
} from "./shared-PK2O4M3T.js";
import {
  branchRows,
  canonicalObjectKey,
  externalKey,
  fieldCitationText,
  isCredentialFreeValue,
  scopePath,
  stateHash,
  withoutCaptureLog,
  worktreeRows
} from "./shared-HMA7YFDM.js";
import {
  decisionId,
  findingId
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  givenTripwires,
  keptTripwires,
  watchNote
} from "./shared-6NCHS5IK.js";
import {
  SECRET_MATERIAL,
  leftOutNote,
  proseWithoutSecrets,
  recordWithoutSecrets,
  takeLeftOut
} from "./shared-5TTIZPL7.js";
import {
  LOOKUP_DATA_FRAMING,
  captureConflicts,
  historyForTopic,
  liveForTopic,
  rejectedForTopic,
  reopened,
  replacedInCircle,
  sameTopic
} from "./shared-QBC67WMA.js";
import {
  HUNCH_DIR,
  findRoot,
  hunchPaths,
  isDir,
  matchSymbolsTiered,
  realpathNorm,
  repoFiles,
  repoRelativeTarget,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/mcp/callerArgs.ts
import { relative } from "node:path";
var LOOKUPS = { hunch_why: "target", hunch_context: "target", hunch_blast_radius: "target", hunch_structure: "target", hunch_check_constraints: "scope", hunch_findings: "scope" };
function withNested(name, whereOf, answer) {
  const field = LOOKUPS[name];
  if (!field) return answer;
  return async (...args) => {
    const first = await answer(...args);
    try {
      const where = whereOf(args[0]);
      const asked = where && !first.isError && callerArgs(args[0], where).args, said = asked && asked[field];
      if (typeof said !== "string") return first;
      const found = (field === "scope" ? said.split(/[,\r\n]/) : [said]).map((p) => askedNested(where.root, p.trim())).filter((f) => !!f), dir = found[0]?.dir;
      if (!dir || !first.content || /^\s*[[{]/.test(first.content[0]?.text ?? "")) return first;
      const { title: _title, task_id: _task, ...rest } = asked;
      const own = await answer({ ...rest, [field]: found.filter((f) => f.dir === dir).map((f) => f.path).join(","), cwd: dir }, ...args.slice(1));
      return own.isError || !own.content ? first : { ...first, content: [...first.content, { type: "text", text: `${toPosixTarget(relative(realpathNorm(where.root), dir))} has its own memory. Paths below are from that folder.` }, ...own.content] };
    } catch {
      return first;
    }
  };
}
var PATHS = /* @__PURE__ */ new Set(["scope", "scope_hint_file", "related_files", "affected_files", "files", "file"]);
var MAYBE = /* @__PURE__ */ new Set(["target", "symbol", "from", "to", "symptom_or_symbol"]);
function callerArgs(args, where) {
  if (!args || typeof args !== "object" || !folderInRoot(where)) return { args, note: "" };
  const found = [], view = String(args.view ?? "");
  const one = (said, as) => {
    const f = callerPath(said, where, as);
    found.push(f);
    return f.path;
  };
  const place = (value, key, inner) => {
    if (typeof value === "string") {
      if (PATHS.has(key)) return key === "scope" ? value.split(/([,\r\n]\s*)/).map((p, i) => i % 2 ? p : one(p, "scope")).join("") : one(value, "file");
      if (!MAYBE.has(key) || inner) return value;
      return /\s/.test(value.trim()) ? textFromFolder(value, where) : key === "target" && view === "current" ? value : one(value, "any");
    }
    if (Array.isArray(value)) return PATHS.has(key) && value.every((v) => typeof v === "string") ? value.map((v) => one(v, "file")) : value;
    return value && typeof value === "object" && !inner ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, place(v, k, true)])) : value;
  };
  const placed = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, place(v, k, false)]));
  return { args: placed, note: takenAs(found) };
}

// src/mcp/toolset.ts
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
var MCP_TOOL_GROUPS = {
  /** nuryel.state/1 — the state-partition contract (Sofia-style agents). */
  nuryel: ["nuryel_capabilities", "nuryel_read", "nuryel_write", "nuryel_capture", "nuryel_capture_batch", "nuryel_subscribe", "nuryel_records"],
  /** Constitution policy review; on by default once the repo holds a policy. */
  policy: [
    "hunch_policy",
    "hunch_policy_candidates",
    "hunch_policy_plan",
    "hunch_policy_card",
    "hunch_policy_shadow",
    "hunch_policy_proof",
    "hunch_policy_evaluate"
  ],
  /** Research, audit and sealed-proof tools outside the everyday loop; opt-in only. */
  analysis: [
    "hunch_project_dna",
    "hunch_project_dna_delta",
    "hunch_project_match",
    "hunch_change_proof",
    "hunch_change_identity",
    "hunch_wiki_status"
  ]
};
var MCP_MERGED_TOOLS = {
  hunch_current_decision: 'hunch_why(view: "current")',
  hunch_timeline: 'hunch_why(view: "timeline")',
  hunch_bug_lineage: 'hunch_why(view: "bugs")',
  hunch_get_dependents: 'hunch_blast_radius(view: "dependents")',
  hunch_path: "hunch_blast_radius(to)",
  hunch_pr_impact: 'hunch_merge_verdict(view: "impact")',
  hunch_conformance: 'hunch_merge_verdict(view: "conformance")',
  hunch_policy_candidates: 'hunch_policy(view: "candidates")',
  hunch_policy_card: 'hunch_policy(view: "card")',
  hunch_policy_shadow: 'hunch_policy(view: "shadow")',
  hunch_policy_proof: 'hunch_policy(view: "proof")',
  hunch_policy_evaluate: 'hunch_policy(view: "evaluate")'
};
var MCP_RARE_TOOLS = {
  hunch_report: "hunch report",
  hunch_now: "hunch now",
  hunch_policy_plan: "hunch policy plan",
  /** Listed while an imported design is not approved yet (server.ts). */
  hunch_hld: "hunch import-hld",
  /** Listed while an imported ADR waits for the user's answer (server.ts). */
  hunch_review_imported_adr: "hunch review --approve-import"
};
var MCP_TOOL_GROUP_NAMES = Object.keys(MCP_TOOL_GROUPS);
function parseToolsetSpec(spec) {
  const words = spec.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!words.length) return null;
  if (words.includes("all")) return [...MCP_TOOL_GROUP_NAMES];
  return MCP_TOOL_GROUP_NAMES.filter((g) => words.includes(g));
}
function rootStoresState(root) {
  return STATE_KINDS.some((kind) => {
    const dir = join(root, ".hunch", kind);
    try {
      return existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json"));
    } catch {
      return false;
    }
  });
}
function resolveMcpToolset(root, opts = {}) {
  const env = opts.env ?? process.env;
  let groups = null;
  let source = "default";
  const fromEnv = env.HUNCH_MCP_TOOLS?.trim();
  if (fromEnv) {
    groups = parseToolsetSpec(fromEnv);
    if (groups) source = "env";
  }
  if (!groups && opts.configSpec?.trim()) {
    groups = parseToolsetSpec(opts.configSpec);
    if (groups) source = "config";
  }
  if (!groups) {
    groups = [];
    if (opts.pinned || rootStoresState(root)) groups.push("nuryel");
    if (opts.hasPolicies) groups.push("policy");
    source = "default";
  }
  const set = new Set(groups);
  const hidden = MCP_TOOL_GROUP_NAMES.filter((g) => !set.has(g)).flatMap((g) => [...MCP_TOOL_GROUPS[g]]);
  const all = set.size === MCP_TOOL_GROUP_NAMES.length;
  const unlisted = new Set(all ? [] : [...Object.keys(MCP_MERGED_TOOLS), ...Object.keys(MCP_RARE_TOOLS)]);
  return { enabled: (g) => set.has(g), groups: [...set], hidden, unlisted, all, source };
}

// src/mcp/leanToolList.ts
var isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var DIALECT_SENSITIVE = /* @__PURE__ */ new Set(["definitions", "dependencies", "additionalItems", "$ref", "$id", "$recursiveRef"]);
function dialectNeutral(node) {
  if (Array.isArray(node)) return node.every(dialectNeutral);
  if (!isObject(node)) return true;
  for (const [key, value] of Object.entries(node)) {
    if (DIALECT_SENSITIVE.has(key) || key === "items" && Array.isArray(value)) return false;
    if (!dialectNeutral(value)) return false;
  }
  return true;
}
var VALUE_KEYWORDS = /* @__PURE__ */ new Set(["default", "const", "enum", "examples"]);
function withoutSafeIntegerBounds(node) {
  if (Array.isArray(node)) return node.map(withoutSafeIntegerBounds);
  if (!isObject(node)) return node;
  const integer = node.type === "integer";
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (integer && (key === "maximum" && value === Number.MAX_SAFE_INTEGER || key === "minimum" && value === Number.MIN_SAFE_INTEGER)) continue;
    out[key] = VALUE_KEYWORDS.has(key) ? value : withoutSafeIntegerBounds(value);
  }
  return out;
}
var DROPPABLE_MARKERS = /* @__PURE__ */ new Set([
  "http://json-schema.org/draft-07/schema#",
  "https://json-schema.org/draft/2020-12/schema"
]);
function leanSchema(schema) {
  const lean = withoutSafeIntegerBounds(schema);
  if (DROPPABLE_MARKERS.has(schema.$schema) && dialectNeutral(schema)) delete lean.$schema;
  return lean;
}
var isDefaultExecution = (v) => isObject(v) && Object.entries(v).every(([key, value]) => key === "taskSupport" && (value === void 0 || value === "forbidden"));
function leanTool(tool) {
  const out = {};
  for (const [key, value] of Object.entries(tool)) {
    if (key === "execution" && isDefaultExecution(value)) continue;
    out[key] = (key === "inputSchema" || key === "outputSchema") && isObject(value) ? leanSchema(value) : value;
  }
  return out;
}
var LIMITS = /* @__PURE__ */ new Set(["additionalProperties", "pattern", "minLength", "maxLength", "maxItems", "exclusiveMinimum"]);
function withoutLimits(node, names = false) {
  if (Array.isArray(node)) return node.map((n) => withoutLimits(n));
  if (!isObject(node)) return node;
  return Object.fromEntries(Object.entries(node).filter(([key]) => names || !LIMITS.has(key)).map(([key, value]) => [key, !names && VALUE_KEYWORDS.has(key) ? value : withoutLimits(value, !names && key === "properties")]));
}
function briefTool(tool) {
  const { outputSchema: _output, title: _title, ...out } = leanTool(tool);
  return { ...out, inputSchema: withoutLimits(out.inputSchema) };
}
var ARGUMENT_ERROR = /Input validation error: Invalid arguments for tool (\S+): ([\s\S]+)$/;
function readableArgumentError(result) {
  if (!isObject(result) || result.isError !== true || !Array.isArray(result.content)) return result;
  const first = result.content[0];
  const found = typeof first?.text === "string" ? ARGUMENT_ERROR.exec(first.text) : null;
  if (!found) return result;
  let issues;
  try {
    issues = JSON.parse(found[2]);
  } catch {
    issues = [{ message: found[2].replace(/^Invalid input: /, "") }];
  }
  if (!Array.isArray(issues) || !issues.length) return result;
  const lines = issues.filter(isObject).map((issue) => {
    const path = Array.isArray(issue.path) && issue.path.length ? `${issue.path.join(".")}: ` : "";
    return `${path}${String(issue.message ?? "not accepted")}`;
  });
  return { ...result, content: [{ type: "text", text: `Invalid: ${found[1]} was not called (input validation error). Fix and call again:
- ${lines.join("\n- ")}` }] };
}
function handles(schema, own, method) {
  if (schema === own) return true;
  try {
    return schema.shape?.method?.value === method;
  } catch {
    return false;
  }
}
function installLeanToolList(server, unlisted = () => /* @__PURE__ */ new Set(), everything = true) {
  const protocol = server.server;
  const setRequestHandler = protocol.setRequestHandler.bind(protocol);
  protocol.setRequestHandler = ((schema, handler) => {
    if (handles(schema, CallToolRequestSchema, "tools/call")) {
      return setRequestHandler(schema, async (...args) => readableArgumentError(await handler(...args)));
    }
    if (!handles(schema, ListToolsRequestSchema, "tools/list")) return setRequestHandler(schema, handler);
    setRequestHandler(schema, async (...args) => {
      const result = await handler(...args);
      if (!isObject(result) || !Array.isArray(result.tools)) return result;
      const left = unlisted();
      const tools = result.tools.filter((t) => !(isObject(t) && left.has(String(t.name)))).map((t) => {
        if (!isObject(t)) return t;
        return everything ? leanTool(t) : briefTool(t);
      });
      return { ...result, tools };
    });
  });
}

// src/mcp/hookTool.ts
import { spawn } from "node:child_process";
import { existsSync as existsSync2 } from "node:fs";
import { fileURLToPath } from "node:url";
var NOTHING = "{}";
var LIMIT_MS = 5e4;
var TURN_MS = 1e3;
var JSON_FIELDS = /* @__PURE__ */ new Set(["tool_input", "tool_response"]);
function hookPayload(args) {
  const event = String(args.hook_event_name ?? "");
  if (!Object.hasOwn(SERVER_HOOKS, event) || args.tool_name === "AskUserQuestion") return null;
  const out = {};
  for (const [name, value] of Object.entries(args)) {
    if (value === "" || value === void 0 || value === null || value === `\${${name}}`) continue;
    out[name] = name === "is_interrupt" ? value === true || value === "true" : value;
    if (!JSON_FIELDS.has(name) || typeof value !== "string") continue;
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object") out[name] = parsed;
    } catch {
    }
  }
  return out;
}
function runHook(payload, cwd, env, signal) {
  const js = fileURLToPath(new URL("../cli/index.js", import.meta.url));
  const entry = existsSync2(js) ? js : js.replace(/\.js$/, ".ts");
  return new Promise((done) => {
    const child = spawn(process.execPath, [...process.execArgv, entry, "hook"], { cwd, env, signal, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (d) => out += d);
    child.on("error", () => done(""));
    child.on("close", (code) => done(code === 0 ? out : ""));
    child.stdin.on("error", () => {
    });
    child.stdin.end(payload);
  });
}
var last = Promise.resolve();
async function answerHook(args, started) {
  let timer;
  const stop = new AbortController();
  try {
    const event = hookPayload(args);
    if (!event) return NOTHING;
    const project = process.env.CLAUDE_PROJECT_DIR || started;
    const cwd = realpathNorm(typeof event.cwd === "string" && isDir(event.cwd) ? event.cwd : started);
    if (markerFor(cwd)) return NOTHING;
    if (typeof event.session_id === "string") noteServerHeard(event.session_id);
    if (hasStandIn(project)) {
      dropStandIn(project);
      return NOTHING;
    }
    const env = { ...process.env, CLAUDE_PROJECT_DIR: project }, payload = JSON.stringify(event);
    const before = last;
    const run = (async () => {
      await Promise.race([before, new Promise((ok2) => setTimeout(ok2, TURN_MS).unref())]);
      const reply = hookDaemonEnabled(env, findRoot(cwd)) ? await askHookDaemon("claude", payload, { cwd, env }) : null;
      if (reply) return reply.exitCode === 0 ? reply.stdout : "";
      return stop.signal.aborted ? "" : runHook(payload, cwd, env, stop.signal);
    })();
    last = run.catch(() => "");
    const said = (await Promise.race([run, new Promise((ok2) => {
      timer = setTimeout(() => ok2(""), LIMIT_MS);
    })])).trim();
    const answer = said ? JSON.parse(said) : null;
    return answer && typeof answer === "object" ? said : NOTHING;
  } catch {
    return NOTHING;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

// src/mcp/roots.ts
import { realpathSync, statSync } from "node:fs";
import { dirname, join as join2 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function canonicalRootPath(root) {
  try {
    return realpathSync.native(root);
  } catch {
    return root;
  }
}
function toPath(uri) {
  if (!uri.startsWith("file:")) return "";
  try {
    return fileURLToPath2(uri);
  } catch {
    return "";
  }
}
function rootStart(path) {
  try {
    const stat = statSync(path);
    if (stat.isDirectory()) return path;
    if (stat.isFile()) return dirname(path);
  } catch {
  }
  return "";
}
function resolveActiveRoot(rootUris, fallbackCwd) {
  const candidates = [];
  for (const uri of rootUris) {
    const start = rootStart(toPath(uri));
    if (!start) continue;
    const root = canonicalRootPath(findRoot(start));
    if (!candidates.includes(root)) candidates.push(root);
  }
  if (!candidates.length) return canonicalRootPath(findRoot(fallbackCwd));
  if (candidates.length === 1) return candidates[0];
  const withStore = candidates.filter((candidate) => isDir(join2(candidate, HUNCH_DIR)));
  return withStore.length === 1 ? withStore[0] : null;
}

// src/store/stateCapture.ts
function captureState(store, input, opts = {}) {
  return withoutCaptureLog(() => captureStateUnlogged(store, input, opts));
}
function captureStateUnlogged(store, input, opts) {
  const request = CaptureRequestSchema.parse(input);
  if (!request.principal.grants.some((s) => scopePath(s) === scopePath(request.scope))) throw new StateRefusal("outside-grants", "capture scope is outside the principal's grants");
  const { home } = stateHomeFor(store, request.scope);
  const statement = normalizeAssertion(request.statement);
  if (![statement, request.relevance.reason, ...request.evidence.map((e) => e.excerpt)].every(isCredentialFreeValue)) throw new StateRefusal("malformed", "captured content must not contain credential material");
  const evidence = request.evidence.map((e) => {
    if (!e.source_text.includes(e.excerpt)) throw new StateRefusal("malformed", "every excerpt must occur exactly in its supplied source text");
    const hash = opts.sourceHashes?.get(e.source_text) ?? stateHash(e.source_text);
    opts.sourceHashes?.set(e.source_text, hash);
    if (e.ref.content_hash && e.ref.content_hash !== hash) throw new StateRefusal("malformed", "source text does not match its declared content hash");
    return { ref: { ...e.ref, object_key: canonicalObjectKey(e.ref.object_key), content_hash: hash }, excerpt: e.excerpt };
  });
  const transform = captureTransform(request.scope, request.subject, statement, evidence.map((e) => ({ source: externalKey(e.ref), excerpt: e.excerpt })));
  const id = derivedId({ scope: request.scope, subject: request.subject, transform_version: transform, dependencies: [] });
  const incumbent = store.getStateDirect("derived", id, home);
  if (incumbent) {
    if (!createStateAccess(store, request.principal, opts).canRead(incumbent)) throw new StateRefusal("outside-grants", "record unavailable or operation not permitted");
    if (request.visibility && stateHash(request.visibility) !== stateHash(incumbent.visibility ?? null)) throw new StateRefusal("conflict", "capture already exists with different visibility; use write with expected_version to change its audience");
    assertDerivedState(incumbent);
    if (incumbent.transform_version !== transform || scopePath(incumbent.scope) !== scopePath(request.scope) || incumbent.subject !== request.subject) throw new StateRefusal("conflict", "capture identity collision; incumbent preserved");
    return { schema: STATE_WRITE_VERSION, record_id: incumbent.id, record_hash: stateHash(incumbent), durability: "local", outcome: "replayed", conflict: null, record: incumbent };
  }
  const refs = [...new Map(evidence.map((e) => [stateHash(e.ref), e.ref])).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, ref]) => ref);
  const content = JSON.stringify({
    schema: "nuryel.observation-content/1",
    statement,
    relevance: request.relevance,
    evidence: evidence.map((e) => ({ source: externalKey(e.ref), excerpt: e.excerpt })),
    captured_by: request.principal.id
  });
  const record = {
    ...request.visibility ? { visibility: request.visibility } : {},
    schema: "nuryel.derived/1",
    scope: request.scope,
    subject: request.subject,
    content,
    content_hash: stateHash(content),
    dependencies: refs.map((ref) => ({ kind: "external", ref })),
    transform_version: transform,
    computed_at: (opts.now ?? (() => /* @__PURE__ */ new Date()))().toISOString(),
    valid_to: null,
    state: "unknown",
    provenance: { source: "agent_recorded", confidence: 0.8, evidence: [`captured by ${request.principal.id}`, ...refs.map(externalKey)] }
  };
  return writeState(store, { schema: STATE_WRITE_VERSION, principal: request.principal, scope: request.scope, facet: "derived", record, idempotency_key: transform }, opts);
}
function captureBatchState(store, input, opts = {}) {
  return withoutCaptureLog(() => captureBatchStateUnlogged(store, input, opts));
}
function captureBatchStateUnlogged(store, input, opts) {
  const request = CaptureBatchRequestSchema.parse(input);
  if (!request.principal.grants.some((s) => scopePath(s) === scopePath(request.scope))) throw new StateRefusal("outside-grants", "capture scope is outside the principal's grants");
  if (!request.observations.length && !request.reviews?.length) throw new StateRefusal("malformed", "capture batch must contain observations or reviews");
  const { home, isPrivate } = stateHomeFor(store, request.scope);
  const sourceHashes = /* @__PURE__ */ new Map();
  const ledgerCache = {};
  const results = [];
  const reviews = [];
  let changed = false;
  try {
    for (const [index, review] of (request.reviews ?? []).entries()) {
      try {
        const record = store.getStateDirect("derived", review.record_id, home);
        if (record && !createStateAccess(store, request.principal, opts).canWrite(record)) throw new StateRefusal("outside-grants", "record unavailable or operation not permitted");
        if (!record || scopePath(record.scope) !== scopePath(request.scope) || !record.transform_version.startsWith("agent-capture/1:")) throw new StateRefusal("conflict", "captured observation is absent from this partition");
        if (!isCredentialFreeValue(review.reason)) throw new StateRefusal("malformed", "review reason contains credential material");
        const evidence = review.evidence.map((e) => {
          const source = request.sources[e.source];
          if (!source || !source.source_text.includes(e.excerpt) || !isCredentialFreeValue(e.excerpt)) throw new StateRefusal("malformed", "review excerpt must occur exactly in the supplied source");
          const hash = sourceHashes.get(source.source_text) ?? stateHash(source.source_text);
          sourceHashes.set(source.source_text, hash);
          if (source.ref.content_hash && source.ref.content_hash !== hash) throw new StateRefusal("malformed", "review source hash mismatch");
          const ref = { ...source.ref, object_key: canonicalObjectKey(source.ref.object_key), content_hash: hash };
          const original = record.dependencies.find((d) => d.kind === "external" && externalKey(d.ref) === externalKey(ref));
          if (!original || original.kind !== "external" || original.ref.content_hash === hash) throw new StateRefusal("conflict", "review must cite a changed source the observation actually depends on");
          return { ref, excerpt: e.excerpt };
        });
        const identity = stateHash({ record_id: record.id, expected_hash: review.expected_hash, reason: review.reason, evidence: evidence.map((e) => ({ source: externalKey(e.ref), hash: e.ref.content_hash, excerpt: e.excerpt })) });
        const old = record.review;
        if (record.state === "stale" && old && old.previous_hash === review.expected_hash && old.reason === review.reason && stateHash(old.evidence.map((e) => ({ source: externalKey(e.ref), hash: e.ref.content_hash, excerpt: e.excerpt }))) === stateHash(evidence.map((e) => ({ source: externalKey(e.ref), hash: e.ref.content_hash, excerpt: e.excerpt })))) {
          reviews.push({ index, status: "saved", result: { schema: STATE_WRITE_VERSION, record_id: record.id, record_hash: stateHash(record), record, durability: "local", outcome: "replayed", conflict: null } });
          continue;
        }
        if (record.state !== "unknown" || record.valid_to != null || stateHash(record) !== review.expected_hash) throw new StateRefusal("conflict", "observation changed since review; read it again");
        const at = (opts.now ?? (() => /* @__PURE__ */ new Date()))().toISOString();
        const result = writeState(store, {
          schema: STATE_WRITE_VERSION,
          principal: request.principal,
          scope: request.scope,
          facet: "derived",
          record: { ...record, state: "stale", review: { by: request.principal.id, at, previous_hash: review.expected_hash, reason: review.reason, evidence } },
          expected_version: review.expected_hash,
          idempotency_key: `observation-review:${identity}`,
          cause: { kind: "external", ref: evidence[0].ref }
        }, { now: opts.now, additionalStores: opts.additionalStores, ledgerCache, deferReindex: true });
        changed ||= result.outcome !== "replayed";
        reviews.push({ index, status: "saved", result });
      } catch (error) {
        if (!(error instanceof StateRefusal)) throw error;
        reviews.push({ index, status: "refused", code: error.code, message: error.message });
      }
    }
    for (const [index, observation] of request.observations.entries()) {
      try {
        const evidence = observation.evidence.map((e) => {
          const source = request.sources[e.source];
          if (!source) throw new StateRefusal("malformed", `evidence source index ${e.source} is absent`);
          return { ...source, excerpt: e.excerpt };
        });
        const result = captureState(store, { schema: STATE_CAPTURE_VERSION, principal: request.principal, scope: request.scope, ...observation, evidence }, { now: opts.now, additionalStores: opts.additionalStores, sourceHashes, ledgerCache, deferReindex: true });
        changed ||= result.outcome !== "replayed";
        results.push({ index, status: "saved", result });
      } catch (error) {
        if (!(error instanceof StateRefusal)) throw error;
        results.push({ index, status: "refused", code: error.code, message: error.message });
      }
    }
  } catch (error) {
    changed = true;
    throw error;
  } finally {
    if (changed) store.reindex();
  }
  if (changed) {
    const durability = opts.flush?.(isPrivate, `nuryel: capture ${results.filter((r) => r.status === "saved" && r.result.outcome === "created").length} observations`) ?? "local";
    for (const item of [...results, ...reviews]) if (item.status === "saved") item.result.durability = durability;
  }
  return { schema: STATE_CAPTURE_BATCH_VERSION, results, ...request.reviews ? { reviews } : {} };
}

// src/core/taskReportCapture.ts
import { execFileSync } from "node:child_process";
function observeReportCapture(root, taskId, kind, stored, home, existed, hunchDir) {
  if (!taskId) return { saveId: null, note: "" };
  try {
    const raw = JSON.parse(JSON.stringify(stored));
    const text = (...keys) => keys.map((k) => raw[k]).find((v) => typeof v === "string");
    const record = ReportRecordSchema.parse({
      record_id: stored.id,
      kind,
      content_hash: reportHash(raw),
      title: (text("title", "statement") ?? stored.id).slice(0, 500),
      lesson: (text("decision", "statement", "observation", "title") ?? stored.id).slice(0, 12e3),
      recorded_at: text("date", "observed_at", "valid_from") ?? null
    });
    const saveId = recordReportSave(root, taskId, { source: "store-write", record, home, operation: existed ? "updated" : "created" });
    const observe = hunchDir ? (event) => {
      try {
        const env = { ...foreignRepoEnv(process.env), GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0" };
        const prefix = execFileSync("git", ["-C", hunchDir, "rev-parse", "--show-prefix"], { env, encoding: "utf8", timeout: 2e3, stdio: ["ignore", "pipe", "ignore"] }).trim();
        const rawBlob = execFileSync("git", ["-C", hunchDir, "show", `${event.commitSha}:${prefix}${kind}/${stored.id}.json`], { env, encoding: "utf8", timeout: 2e3, maxBuffer: 2e6, stdio: ["ignore", "pipe", "ignore"] });
        if (reportHash(JSON.parse(rawBlob)) !== record.content_hash) return;
        recordReportDurability(root, taskId, { save_id: saveId, durability: event.kind === "published" ? "pushed" : "committed", commit: event.commitSha, record_hash: record.content_hash, source: "git-record-proof", ...event.kind === "published" ? { publication: { ref: event.ref, basis: event.basis } } : {} });
      } catch {
      }
    } : void 0;
    return { saveId, observe, note: `
Task evidence: saved revision retained in ${taskId}.` };
  } catch {
    return { saveId: null, note: "\nTask report unavailable for this capture. The primary memory write succeeded; its task association is unverified." };
  }
}

// src/mcp/taskReportTools.ts
import { existsSync as existsSync3 } from "node:fs";
import { join as join3 } from "node:path";
function applicationReferences(report) {
  return report.deliveries.flatMap((d) => d.records.map((r) => ({ occurrence_id: d.occurrence_id, record_id: r.record_id, content_hash: r.content_hash, title: r.title }))).slice(-100);
}
var MCP_REPORT_BYTE_BUDGET = 48e3;
function boundedTaskReport(report, deliveries = 30, recordsPerDelivery = 25) {
  const clip2 = (s, n) => s.length > n ? `${s.slice(0, n - 1)}\u2026` : s;
  const tail = (items, n) => items.slice(Math.max(0, items.length - n));
  return {
    schema: "hunch.task-report-summary/1",
    task: report.task,
    coverage: report.coverage,
    content_hash: report.content_hash,
    unknowns: report.unknowns,
    deliveries: tail(report.deliveries, deliveries).map((d) => ({
      occurrence_id: d.occurrence_id,
      receipt_id: d.receipt_id,
      at: d.at,
      envelope_hash: d.envelope_hash,
      delivered: d.envelope.delivered.length,
      abstention: d.envelope.abstention.active,
      records: d.records.slice(0, recordsPerDelivery).map((r) => ({ record_id: r.record_id, kind: r.kind, content_hash: r.content_hash, title: clip2(r.title, 160) })),
      more_records: Math.max(0, d.records.length - recordsPerDelivery)
    })),
    claims: tail(report.claims, 20).map((c) => ({ ...c, action: clip2(c.action, 300) })),
    checks: tail(report.checks, 30).map((c) => ({ check_id: c.check_id, label: c.label, command: c.command.map((x) => clip2(x, 120)), exit_code: c.exit_code, timed_out: c.timed_out, cancelled: c.cancelled ?? false, current: c.current, at: c.at })),
    conformance: tail(report.conformance, 50).map((r) => ({ record_id: r.record_id, kind: r.kind, content_hash: r.content_hash, rule: r.rule, outcome: r.outcome, current: r.current, files: r.files.slice(0, 8), detail: clip2(r.detail, 240) })),
    saves: tail(report.saves, 30).map((s) => ({ event_id: s.event_id, at: s.at, record_id: s.record.record_id, kind: s.record.kind, content_hash: s.record.content_hash, title: clip2(s.record.title, 160), home: s.home, operation: s.operation, durability: s.durability })),
    refusals: tail(report.refusals, 30),
    omitted: {
      deliveries: Math.max(0, report.deliveries.length - deliveries),
      claims: Math.max(0, report.claims.length - 20),
      checks: Math.max(0, report.checks.length - 30),
      conformance: Math.max(0, report.conformance.length - 50),
      saves: Math.max(0, report.saves.length - 30),
      refusals: Math.max(0, report.refusals.length - 30)
    },
    full_report: `hunch report ${report.task.task_id} --json`
  };
}
function boundedTaskReportForHost(report) {
  for (const [deliveries, records] of [[30, 25], [10, 10], [5, 5], [1, 5], [1, 1]]) {
    const summary = boundedTaskReport(report, deliveries, records);
    if (JSON.stringify(summary).length <= MCP_REPORT_BYTE_BUDGET) return summary;
  }
  const minimal = boundedTaskReport(report, 1, 1);
  return { ...minimal, deliveries: [], omitted: { ...minimal.omitted, deliveries: report.deliveries.length } };
}
function verificationLauncher() {
  return verificationLauncherFor(import.meta.url, (specifier) => import.meta.resolve(specifier));
}
var BareClaimSchema = external_exports.object({ record_id: ReportClaimSchema.shape.record_id, action: ReportClaimSchema.shape.action }).strict();
function startTask(root, title, task_id) {
  let task;
  try {
    task = startReportTask(root, title, task_id);
  } catch (error) {
    if (!task_id || !/different title/.test(error.message)) throw error;
    task = readTaskReport(root, task_id, currentSource(root)).task;
  }
  const launcher = verificationLauncher();
  return { content: [{ type: "text", text: `Task ${task.task_id} \xB7 ${task.state}. Pass task_id to hunch_context and every decision/correction/finding capture (a capture is not proof of a commit or push). To claim an application, pass {record_id, action} for a lesson this task delivered, or its occurrence_id, record_id and content_hash exactly as delivered (a refused claim returns them as application_references), with the action you took; omit applications you did not make. Before the final response, finish with hunch_task (outcome "interrupted" if cut short) and include its contribution card verbatim, Evidence line and agent-reported label included, unless presentation_enabled is false. Never rerun an expensive check only for reporting; missing evidence stays unverified. Checks, with this exact installation (a global hunch may be stale): ${launcher.shell} task verify ${task.task_id} -- <command> [arguments]${launcher.note} Verify with the tests that cover your change (the files you edited and their tests); the full suite is CI's job. The default budget is ${DEFAULT_CHECK_TIMEOUT_MS / 6e4} minutes; --timeout <seconds> before -- is only for when the whole suite is really needed.` }], structuredContent: { task: { task_id: task.task_id, state: task.state }, verification_argv: [...launcher.argv, "task", "verify", task.task_id, "--"] } };
}
function registerTaskReportTools(server, getRoot, getStore) {
  server.registerTool("hunch_task", {
    title: "Start or finish a task",
    description: "Start once per user task, unless the host's prompt hook opened one: reuse its task_id. Finish before your final response and show the returned card; skip that only when the prompt hook said the stop hook closes the task.",
    inputSchema: {
      action: external_exports.enum(["start", "finish"]),
      task_id: TaskIdSchema.optional(),
      title: external_exports.string().min(1).max(200).optional(),
      outcome: external_exports.enum(["completed", "interrupted"]).optional(),
      applications: external_exports.array(external_exports.union([ReportClaimSchema, BareClaimSchema])).max(20).optional().describe("only lessons actually applied: {record_id, action}, or exact application_references"),
      cwd: external_exports.string().optional()
    }
  }, async ({ action, task_id, title, outcome, applications }) => {
    try {
      const root = getRoot();
      if (action === "start") {
        if (!title || applications?.length || outcome) throw new Error("start requires a short task title and no completion evidence");
        return startTask(root, title, task_id);
      }
      if (!task_id) throw new Error("finish requires the exact task_id");
      const skippedClaims = [];
      for (const claim of applications ?? []) {
        if ("occurrence_id" in claim) {
          recordReportClaim(root, task_id, claim);
          continue;
        }
        let resolved;
        try {
          resolved = resolveBareClaim(root, task_id, claim);
        } catch (error) {
          if (!/was not delivered in this task/.test(String(error?.message ?? error))) throw error;
          skippedClaims.push(claim.record_id);
          continue;
        }
        recordReportClaim(root, task_id, resolved);
      }
      if ((outcome ?? "completed") === "completed") {
        try {
          runReportConformance(root, getStore(), task_id);
        } catch {
        }
      }
      inferConsultedClaims(root, task_id);
      finishReportTask(root, task_id, outcome ?? "completed");
      let graphNote = "";
      try {
        const saved = persistTaskRecord(root, getStore(), task_id);
        if (saved) {
          graphNote = `
Graph     ${saved.changed ? "saved" : "already saved"} as ${saved.record.id} (${saved.home}${saved.flushed ? `, ${saved.flushed}` : ""})`;
        } else {
          graphNote = "\nGraph     nothing to keep (no observation, or task records disabled)";
        }
      } catch (error) {
        graphNote = `
Graph     not saved: ${error.message}`;
      }
      const milestone = milestoneAfterTask(getStore(), root, task_id, "agent");
      if (milestone) graphNote += `
Git       ${milestone.line}`;
      const report = readTaskReport(root, task_id, currentSource(root));
      const show = reportPresentationEnabled(root);
      const skippedNote = skippedClaims.length ? `
Claims    not recorded (not delivered in this task): ${skippedClaims.join(", ")}` : "";
      const card = renderTaskReport(report) + graphNote + skippedNote;
      return { content: [{ type: "text", text: show ? card : "Task report retained. Automatic presentation is disabled; omit the contribution card from the final response." }], structuredContent: { schema: "hunch.task-finish/1", task_id: report.task.task_id, state: report.task.state, presentation_enabled: show, contribution_card: show ? card : null, full_report: `hunch report ${report.task.task_id} --json` } };
    } catch (error) {
      const message = `Task report unavailable: ${error.message}`;
      let references = [];
      if (task_id) {
        try {
          references = applicationReferences(readTaskReport(getRoot(), task_id));
        } catch {
        }
      }
      return { isError: true, content: [{ type: "text", text: message }], structuredContent: { error: message, application_references: references, recovery: "For a real application, copy an exact reference and add the action you took. Do not replace receipt prefixes or substitute a scope hash. Full evidence: hunch report <task_id> --json." } };
    }
  });
  server.registerTool("hunch_report", {
    title: "Inspect the evidence for Hunch's contribution to a task",
    description: "Read task reports: exact delivered memory, agent-reported applications, observed command results and explicit unknowns, as a bounded summary (identities and verdicts, not envelope text; full report is `hunch report <id> --json`). Supply lesson for exact revision history across tasks. With neither task_id nor lesson, lists recent tasks without guessing which is yours. html writes a local private evidence view. Not a causal impact score, public export, or authority to execute verification commands.",
    inputSchema: { task_id: TaskIdSchema.optional(), lesson: LessonReferenceSchema.optional().describe("Exact kind and record_id, optionally content_hash, for retained appearances across tasks. Partial indexing needs a refresh before pagination."), before: external_exports.number().int().positive().optional(), html: external_exports.boolean().optional(), cwd: external_exports.string().optional() }
  }, async ({ task_id, lesson, before, html }) => {
    try {
      const root = getRoot();
      if (lesson) {
        if (task_id || html) throw new Error("choose lesson history or a task report, not both");
        const history = readLessonHistory(root, lesson, { before });
        return { content: [{ type: "text", text: JSON.stringify(history) }], structuredContent: history };
      }
      if (before !== void 0) throw new Error("before requires a lesson reference");
      if (!task_id) {
        if (html) throw new Error("html requires an exact task_id");
        const tasks = usesHunch(root) || existsSync3(join3(root, ".hunch-cache", "served.db")) ? listReportTasks(root) : [];
        return { content: [{ type: "text", text: tasks.length ? tasks.map((t) => `${t.task_id} \xB7 ${t.state} \xB7 ${t.title}`).join("\n") : "No task reports yet. Start with hunch_task." }], structuredContent: { tasks } };
      }
      const report = readTaskReport(root, task_id, currentSource(root));
      const file = html ? writeTaskReportHtml(root, task_id) : null;
      return { content: [{ type: "text", text: `${renderTaskReport(report)}${file ? `
Local evidence view: ${file}` : ""}` }], structuredContent: { ...boundedTaskReportForHost(report), application_references: applicationReferences(report), contribution_card: renderTaskReport(report), report_path: file } };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: `Invalid: ${error.message}` }] };
    }
  });
}

// src/mcp/answerSize.ts
var NARROW = {
  hunch_query: "use more specific words",
  hunch_runbook: "use more specific words",
  hunch_why: "ask for one record by its id",
  hunch_current_decision: "ask for one record by its id: hunch_why(<id>)",
  hunch_timeline: "ask for the next page, or for one record by its id",
  hunch_bug_lineage: "use more specific words, or hunch_why(<id>) for one bug",
  hunch_check_constraints: "ask for one file, or hunch_why(<id>) for one rule",
  hunch_get_dependents: "ask for one symbol",
  hunch_blast_radius: "ask for one file or symbol",
  hunch_path: "ask for a nearer end",
  hunch_structure: "ask for a folder, file or symbol inside it",
  hunch_findings: "ask for one file or folder, or a smaller limit",
  hunch_workspaces: "`hunch workspaces` prints all of it",
  hunch_escalations: "settle some of these first, or `hunch escalations` prints all of it",
  hunch_compare: "compare fewer candidates",
  hunch_merge_verdict: "`hunch check` prints the whole report",
  hunch_pr_impact: "check a smaller change, or `hunch impact` prints all of it",
  hunch_conformance: "`hunch conform` prints all of it"
};
var FROM_GRAPH = /* @__PURE__ */ new Set(["hunch_blast_radius", "hunch_get_dependents", "hunch_path", "hunch_pr_impact", "hunch_merge_verdict"]);
function fitAnswer(name, result, graphMissing) {
  const { content, structuredContent } = result ?? {};
  const first = content?.[0];
  if (structuredContent !== void 0 || first?.type !== "text" || typeof first.text !== "string") return result;
  let text = first.text;
  if (FROM_GRAPH.has(name)) {
    const missing = graphMissing();
    if (missing) text = name === "hunch_merge_verdict" ? `${text}

\u26A0 ${missing}` : withGraphNote(missing, text);
  }
  const narrow = NARROW[name];
  if (narrow && text.length > ANSWER_CHARS) {
    const end = text.lastIndexOf("\n", ANSWER_CHARS);
    const kept = text.slice(0, end > ANSWER_CHARS / 2 ? end : ANSWER_CHARS).trimEnd();
    const left = text.slice(kept.length).split("\n").filter((line) => line.trim()).length;
    text = `${kept}

\u2026(cut here: ${left} more line(s) of ${text.length} characters in all; ${narrow})`;
  }
  return text === first.text ? result : { ...result, content: [{ ...first, text }, ...content.slice(1)] };
}

// src/core/publication.ts
import { readFileSync } from "node:fs";
import { join as join4 } from "node:path";
var PLACEHOLDER_USER = /^(me|you|user|username|<[^>]+>|\$\{[^}]+\}|example|test|foo|bar)$/i;
var PATTERN_USER = /^[([*^{|+?]/;
function isPatternUser(who) {
  return PATTERN_USER.test(who) && !/[A-Za-z]{3,}/.test(who.replace(/^\(\?<\w+>/, ""));
}
var MACHINE_PATH = [
  /(?<![A-Za-z])[A-Z](?::|%3A)[\\/]Users[\\/]([^\\/"'\s,)\]]+)/gi,
  /(?:^|[^A-Za-z0-9_.~])(?<!(?<![A-Za-z])[A-Za-z]:)\/(?:Users|home)\/([^/"'\s,)\]]+)/g,
  /(?:^|[^A-Za-z0-9_.~])\/(?:mnt\/)?[A-Za-z]\/Users\/([^/"'\s,)\]]+)/g
];
var OVERLAY_PATH = /\.hunch-private[\\/][A-Za-z0-9._-]+[\\/][A-Za-z0-9._-]+/g;
var clip = (s, max = 120) => {
  const flat = proseWithoutSecrets(s).replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "\u2026" : flat;
};
var PROSE_KEYS = /* @__PURE__ */ new Set([
  "title",
  "context",
  "decision",
  "rationale",
  "statement",
  "rule",
  "observation",
  "summary",
  "description",
  "symptom",
  "root_cause",
  "resolution",
  "notes",
  "consequences",
  "alternatives_rejected",
  "steps",
  "why"
]);
function proseOf(record) {
  const out = [];
  if (!record || typeof record !== "object") return out;
  for (const [k, v] of Object.entries(record)) {
    if (!PROSE_KEYS.has(k)) continue;
    if (typeof v === "string") out.push({ field: k, text: v });
    else if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (typeof item === "string") out.push({ field: `${k}[${i}]`, text: item });
      });
    }
  }
  return out;
}
function readPatterns(file) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  const raw = parsed?.vocabulary;
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const pattern of raw) {
    if (typeof pattern !== "string") continue;
    try {
      out.push(new RegExp(pattern, "gi"));
    } catch {
    }
  }
  return out;
}
function loadVocabulary(hunchDir) {
  return [
    ...readPatterns(join4(hunchDir, "publication.json")),
    ...readPatterns(join4(hunchDir, "publication.local.json"))
  ];
}
function stringValues(node, path, seen, out) {
  if (typeof node === "string") {
    out.push({ field: path, text: node });
    return;
  }
  if (!node || typeof node !== "object") return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    node.forEach((v, i) => stringValues(v, `${path}[${i}]`, seen, out));
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    stringValues(v, path === "$" ? k : `${path}.${k}`, seen, out);
  }
}
function scanRecord(record, opts = {}) {
  const hits = [];
  if (!record || typeof record !== "object") return hits;
  const values = [];
  stringValues(record, "$", /* @__PURE__ */ new WeakSet(), values);
  for (const { field, text } of values) {
    for (const re of MACHINE_PATH) {
      for (const m of text.matchAll(re)) {
        const who = m[1] ?? "";
        if (PLACEHOLDER_USER.test(who) || isPatternUser(who)) continue;
        hits.push({ kind: "machine-path", field, excerpt: clip(m[0]) });
      }
    }
    for (const m of text.matchAll(OVERLAY_PATH)) {
      hits.push({ kind: "private-overlay-path", field, excerpt: clip(m[0]) });
    }
    for (const m of text.matchAll(SECRET_MATERIAL)) {
      hits.push({ kind: "secret-material", field, excerpt: `${m[0].slice(0, 6)}\u2026 (redacted)` });
    }
  }
  const vocab = opts.vocabulary ?? [];
  if (vocab.length) {
    for (const { field, text: whole } of proseOf(record)) {
      const text = proseWithoutSecrets(whole);
      for (const re of vocab) {
        const probe = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
        for (const m of text.matchAll(probe)) {
          const at = m.index ?? 0;
          hits.push({
            kind: "market-vocabulary",
            field,
            excerpt: clip(text.slice(Math.max(0, at - 40), at + m[0].length + 40))
          });
        }
      }
    }
  }
  return hits;
}
function publicationWarning(hits) {
  if (!hits.length) return "";
  const shown = hits.slice(0, 3).map((h) => `${h.kind}${h.field === "$" ? "" : ` in ${h.field}`}: "${h.excerpt}"`);
  const more2 = hits.length > shown.length ? ` (+${hits.length - shown.length} more)` : "";
  return `
\u26A0 PUBLICATION RISK \u2014 this record would publish with the repo:
  ${shown.join("\n  ")}${more2}
  Re-record with private:true to route it to the overlay instead.`;
}

// src/core/capturetoken.ts
var CAPTURE_TOKEN_TTL_MS = 30 * 60 * 1e3;
var sessions = /* @__PURE__ */ new Map();
function issueCaptureToken(mint, now) {
  for (const [tok, at] of sessions) if (now - at > CAPTURE_TOKEN_TTL_MS) sessions.delete(tok);
  const token = mint();
  sessions.set(token, now);
  return token;
}
function consumeCaptureToken(token, now) {
  if (!token) return false;
  const at = sessions.get(token);
  if (at === void 0) return false;
  sessions.delete(token);
  return now - at <= CAPTURE_TOKEN_TTL_MS;
}
var HUMAN_CONFIRMATION_SCHEMA = {
  type: "object",
  properties: {
    confirm: {
      type: "boolean",
      title: "I confirm this myself",
      description: "Check only if YOU stated this. Unchecked, it is kept as agent testimony that cannot block."
    }
  },
  required: ["confirm"]
};
function isHumanConfirmationAnswer(result) {
  return result?.action === "accept" && result.content?.confirm === true;
}

// src/core/grillrule.ts
var GRILL_ONE_AT_A_TIME = "Grill ONE focused question at a time. Push back on hand-wavy answers. Resolve every branch of the decision tree before committing \u2014 an unexamined decision poisons the graph.";

// src/mcp/server.ts
import { randomUUID } from "node:crypto";
import { existsSync as existsSync4, statSync as statSync2, lstatSync } from "node:fs";
import { join as join5, isAbsolute, resolve, relative as relative2, sep, parse, dirname as dirname2 } from "node:path";
var ok = (text) => ({ content: [{ type: "text", text }] });
var err = (text) => ({ content: [{ type: "text", text }], isError: true });
var SAVES_TEXT = /^hunch_(?:record_|signoff$|challenge$)/;
function explicitEmpty(tool, input, result) {
  const r = result;
  if (!r || typeof r !== "object" || !Array.isArray(r.content)) return result;
  const blank = r.content.every((c) => c?.type === "text" && !(c.text ?? "").trim());
  if (!blank) return result;
  const args = input && typeof input === "object" ? Object.entries(input).filter(([k, v]) => k !== "cwd" && v !== void 0 && v !== null && v !== "").map(([k, v]) => `${k}=${(JSON.stringify(v) ?? String(v)).slice(0, 80)}`) : [];
  const text = `${tool} found nothing${args.length ? ` for ${args.join(", ")}` : ""} \u2014 no results.`;
  return { ...result, content: [{ type: "text", text }] };
}
function workspaceFilterNote(f) {
  const parts = [f.machine ? `machine "${f.machine}"` : "", f.branch ? `branch "${f.branch}"` : "", f.merged_only ? "merged only" : ""].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : " on record";
}
var DISCARDED = /^Discarded at sign-off \S+?(?::? (.*))?$/m;
var discardReason = (d) => {
  const why = DISCARDED.exec(d.context)?.[1];
  return why ? `: "${clipForPrompt(why, 160)}"` : "";
};
var refused = (text) => err(`Refused: ${text}`);
var invalid = (text) => err(`Invalid: ${text}`);
var cwdHintField = external_exports.string().optional();
var saveTaskIdField = TaskIdSchema.optional();
var saveInput = (shape) => external_exports.strictObject(shape, {
  error: (issue) => issue.code === "unrecognized_keys" ? `nothing was saved, because it does not know ${issue.keys.map((k) => `"${k}"`).join(", ")}. It takes ${Object.keys(shape).join(", ")}; private: true keeps the record out of the repository` : void 0
});
var BARE_CWD_TOOLS = /* @__PURE__ */ new Set([
  "hunch_query",
  "hunch_why",
  "hunch_check_constraints",
  "hunch_blast_radius",
  "hunch_findings",
  "hunch_structure",
  "hunch_merge_verdict",
  "hunch_compare",
  "hunch_runbook",
  "hunch_now",
  "hunch_escalations",
  "hunch_challenge"
]);
function withCwd(name, config) {
  if (!BARE_CWD_TOOLS.has(name)) return config;
  const { inputSchema, ...rest } = config;
  return { ...rest, inputSchema: { ...inputSchema, cwd: external_exports.string().optional() } };
}
function cwdHintOf(input) {
  if (typeof input !== "object" || input === null) return void 0;
  const cwd = input.cwd;
  return typeof cwd === "string" && cwd.trim() !== "" ? cwd : void 0;
}
var groundingSkipsShown = /* @__PURE__ */ new Set();
var groundingSkipNote = (root) => {
  const notice = takeGroundingSkipNotice(root);
  if (!notice || groundingSkipsShown.has(`${root}\0${notice}`)) return "";
  groundingSkipsShown.add(`${root}\0${notice}`);
  return `

\u26A0 ${notice}`;
};
var overlayLabel = (store) => store.unified ? "SHARED store \u2014 one source of truth for the whole team" : "your private memory \u2014 not in this repository, not shared";
var flushNote = (flush, home, store, root) => {
  const { mode, privateDir } = store;
  const added = flush === "held" ? cloneHooksLine(root, () => store) : "";
  return flush === "held" ? ` (${heldNotice(hunchPaths(root).hunch)})${added ? ` ${added}` : ""}` : flush === "pushed" ? ` (committed + pushed to the ${mode === "shared" ? "shared team store" : "private repo"})` : flush === "committed" ? home === "private" ? privateDir && replacedHistoryNote(privateDir, mode) ? ` (saved on this machine, not pushed. Tell the user: ${replacedHistoryNote(privateDir, mode)})` : ` (saved on this machine, not pushed yet: offline, no upstream, or a merge conflict. Hunch keeps trying; \`hunch ${mode === "shared" ? "shared" : "private"} --sync\` tries now)` : " (auto-committed to .hunch/ \u2014 rides your next push)" : "";
};
var vocabularyCache = /* @__PURE__ */ new Map();
var publicationVocabulary = (hunchDir) => {
  let vocab = vocabularyCache.get(hunchDir);
  if (!vocab) {
    vocab = loadVocabulary(hunchDir);
    vocabularyCache.set(hunchDir, vocab);
  }
  return vocab;
};
var publicHomeNote = (home, hasPrivate, record, hunchDir) => {
  if (home !== "public") return "";
  const risk = record === void 0 ? "" : publicationWarning(scanRecord(record, { vocabulary: hunchDir ? publicationVocabulary(hunchDir) : [] }));
  if (!hasPrivate) return risk;
  return "\n\u2139 Landed in the COMMITTED PUBLIC store (publishes with the repo). For sensitive/strategy content, re-record with private:true \u2014 the overlay store." + risk;
};
var KEPT_NOTE = ` [PRIVATE: ${KEPT_HERE}, not shared with the team]`;
var destinationNote = (destRoot, home, codeRoot) => {
  const branch = currentBranch(home === "private" ? codeRoot : destRoot);
  const open = unmergedTag(codeRoot, checkedOutBranch(codeRoot)).length > 0;
  return ` [captured${branch ? ` on ${home === "private" ? "code " : ""}branch ${branch}${open ? ", not merged yet" : ""}` : ""} in ${destRoot}]`;
};
var misroutedWorktreeCandidates = (root, relatedFiles) => {
  if (!relatedFiles.length) return [];
  const worktrees = worktreePaths(root);
  const canonRoot = canonicalRootPath(root);
  const evidence = relatedFiles.filter(Boolean).map((f) => {
    if (isAbsolute(f)) return f;
    const resolved = resolve(canonRoot, f);
    return isWithin(canonRoot, resolved) ? f : resolved;
  });
  if (!evidence.length) return [];
  if (evidence.some((f) => existsUnder(root, f, worktrees))) return [];
  if (relatedFiles.some((f) => f && !isAbsolute(f) && pathKnownToHistory(root, f))) return [];
  const here = canonRoot;
  const candidates = [];
  for (const candidate of worktrees) {
    if (canonicalRootPath(candidate) === here) continue;
    if (evidence.some((f) => existsUnder(candidate, f, worktrees))) candidates.push(candidate);
  }
  return candidates;
};
function isWithin(parent, child) {
  const rel = relative2(parent, child);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
function deepestContainer(f, worktrees) {
  const canonF = canonicalRootPath(f);
  let best = null;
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
function walkPhysicalLocation(f) {
  const root = parse(f).root;
  const splitter = sep === "\\" ? /[\\/]/ : "/";
  const segments = f.slice(root.length).split(splitter).filter(Boolean);
  let phys = root || sep;
  let usedKernel = false;
  for (const seg of segments) {
    if (seg === ".") continue;
    if (seg !== "..") {
      phys = join5(phys, seg);
      continue;
    }
    let base = phys;
    try {
      if (lstatSync(phys).isSymbolicLink()) {
        base = canonicalRootPath(phys);
        usedKernel = true;
      }
    } catch {
    }
    phys = dirname2(base);
  }
  return { path: phys, usedKernel };
}
function lexicalDeepestContainer(f, worktrees) {
  const { path: spelled, usedKernel } = walkPhysicalLocation(f);
  let best = null;
  let bestLen = -1;
  for (const wt of worktrees) {
    const compareWt = usedKernel ? canonicalRootPath(wt) : wt;
    if (!isWithin(compareWt, spelled)) continue;
    if (compareWt.length > bestLen) {
      best = wt;
      bestLen = compareWt.length;
    }
  }
  return best;
}
function isFile(p) {
  try {
    return statSync2(p).isFile();
  } catch {
    return false;
  }
}
function existsUnder(dir, f, worktrees) {
  if (!f) return false;
  if (isAbsolute(f)) {
    if (!isFile(f)) return false;
    const canonicalOwner = deepestContainer(f, worktrees);
    if (canonicalOwner && canonicalRootPath(canonicalOwner) === canonicalRootPath(dir)) return true;
    const lexicalOwner = lexicalDeepestContainer(f, worktrees);
    return !!lexicalOwner && canonicalRootPath(lexicalOwner) === canonicalRootPath(dir);
  }
  return isFile(join5(dir, f));
}
function namesRealEvidence(root, f) {
  return isFile(isAbsolute(f) ? f : join5(root, f)) || !isAbsolute(f) && pathKnownToHistory(root, f);
}
function guardEvidence(root, files) {
  return files.map((f) => {
    const normalized = toPosixTarget(f);
    return f && normalized !== f && namesRealEvidence(root, f) ? f : normalized;
  });
}
function misrouteGuard(root, subject, relatedFiles, extra) {
  const misroutes = misroutedWorktreeCandidates(root, relatedFiles);
  if (!misroutes.length) return null;
  const branch = currentBranch(root);
  const plural = misroutes.length > 1;
  const where = plural ? `they do in these linked worktrees: ${misroutes.join(", ")}` : `they do in the linked worktree ${misroutes[0]}`;
  const retry = plural ? `retry with cwd pointing at whichever of those is actually correct` : `retry with cwd:"${misroutes[0]}"`;
  return err(
    `Refusing to record ${subject} in ${root}${branch ? ` (branch ${branch})` : ""}: none of the files it names exist there, but ${where}. This call is very likely missing the cwd argument \u2014 ${retry}, or wherever this work actually happened.${extra ? ` ${extra}` : ""}`
  );
}
var echo = (asked) => asked.length > 300 ? `${asked.slice(0, 299)}\u2026` : asked;
var unreadable = (store) => {
  const files = store.unreadableDecisionFiles();
  return files.length ? `
\u26A0 ${files.length} decision file(s) could not be read, so this may be wrong: ${files.slice(0, 5).join(", ")}${files.length > 5 ? ", \u2026" : ""}. Look for merge conflict markers.` : "";
};
var leftOut = (files, root) => {
  const outside = (files ?? []).filter((f) => f.trim() && !repoFiles([f], root).length);
  return outside.length ? ` Left out, not in this repository: ${outside.join(", ")}.` : "";
};
var FILE_EVIDENCE_FIELD = {
  decisions: "related_files",
  findings: "affected_files",
  bugs: "affected_files",
  constraints: "scope",
  receipts: null,
  commitments: null,
  derived: null,
  entities: null,
  relationships: null,
  conventions: null
};
function fileEvidenceFor(facet, record) {
  const field = FILE_EVIDENCE_FIELD[facet];
  if (!field) return [];
  const value = record[field];
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}
function nuryelWriteSubject(facet, record) {
  const labelField = facet === "decisions" || facet === "findings" || facet === "bugs" ? "title" : facet === "constraints" ? "statement" : null;
  const label = labelField ? record[labelField] : void 0;
  const kind = facet.endsWith("s") ? facet.slice(0, -1) : facet;
  return `${kind}${typeof label === "string" ? ` "${label.slice(0, 60)}"` : ""} (nuryel_write)`;
}
var destinationRoot = (home, store, root) => home === "private" && store.privateDir ? store.privateDir : root;
var ROOT_WAIT_MS = 2e4;
var NOT_FOLLOWED = "Calls through an object's methods may be missing.";
var PARKED_ROOTS = 4;
var TIMELINE_CAP = 25;
var DEP_CAP = 25;
var NEAR_CAP = 12;
var QUERY_HITS = 8;
var FINDINGS_CAP = 12;
var FINDINGS_MAX = 50;
var FINDING_GIST_CHARS = 200;
var FINDING_GIST_MIN = 60;
var NOT_A_SENTENCE_END = /(?:\b(?:e\.g|i\.e|vs|etc|cf|approx|incl)|^\d+|\s\d+)\.$/i;
var firstSentence = (text) => {
  const flat = text.replace(/\s+/g, " ").trim();
  const ends = /[.!?](?=\s|$)/g;
  let cut = flat.length;
  for (let m = ends.exec(flat); m; m = ends.exec(flat)) {
    const end = m.index + 1;
    if (NOT_A_SENTENCE_END.test(flat.slice(0, end))) continue;
    if (end >= FINDING_GIST_MIN) {
      cut = end;
      break;
    }
  }
  const gist = flat.slice(0, cut);
  return gist.length > FINDING_GIST_CHARS ? `${gist.slice(0, FINDING_GIST_CHARS - 1)}\u2026` : gist;
};
var SEV_BUG = { critical: 4, high: 3, medium: 2, low: 1 };
var EXECUTION_OBLIGATION_SCHEMA = external_exports.object({
  id: external_exports.string(),
  origin: external_exports.enum(["memory", "episode", "manual"]),
  category: external_exports.enum(["evidence", "behavior", "types", "serialization", "compatibility", "other"]),
  phase: external_exports.enum(["session", "after-edit"]),
  description: external_exports.string(),
  command_alternatives: external_exports.array(external_exports.array(external_exports.string())),
  expected: external_exports.object({
    success: external_exports.boolean(),
    output_includes: external_exports.array(external_exports.string()).optional(),
    output_excludes: external_exports.array(external_exports.string()).optional()
  })
});
var DELIVERY_OUTPUT_SCHEMA = external_exports.object({
  schema_version: external_exports.literal("hunch.delivery-envelope/1"),
  profile: external_exports.enum(DELIVERY_PROFILES),
  ranking_policy: external_exports.enum(ACCEPTED_DELIVERY_PROFILE_POLICIES),
  receipt_id: external_exports.string().regex(/^hdr_[a-f0-9]{24}$/),
  text: external_exports.string(),
  delivered: external_exports.array(external_exports.object({
    kind: external_exports.enum(["constraints", "decisions", "bugs", "findings"]),
    record_id: external_exports.string(),
    rank: external_exports.number().int().positive(),
    delivery_reason: external_exports.enum(["ranked", "blocking-reserved"]),
    provenance_status: external_exports.enum(["current", "unverified", "stale"]),
    token_cost: external_exports.number().int().nonnegative()
  })),
  hypotheses: external_exports.array(external_exports.object({
    kind: external_exports.literal("decision"),
    record_id: external_exports.string(),
    rank: external_exports.number().int().positive(),
    why: external_exports.string(),
    where: external_exports.array(external_exports.string()),
    historical_pattern: external_exports.string(),
    verify: external_exports.string(),
    disprove: external_exports.string(),
    obligations: external_exports.array(EXECUTION_OBLIGATION_SCHEMA)
  })),
  obligations: external_exports.array(EXECUTION_OBLIGATION_SCHEMA),
  supplements: external_exports.array(external_exports.object({
    id: external_exports.string(),
    kind: external_exports.string(),
    delivered: external_exports.boolean(),
    reason: external_exports.enum(["supplemental", "budget", "empty", "abstained"]),
    rank: external_exports.number().int().positive(),
    token_cost: external_exports.number().int().nonnegative()
  })),
  omitted: external_exports.array(external_exports.object({
    kind: external_exports.enum(["constraints", "decisions", "bugs", "findings"]),
    record_id: external_exports.string(),
    reason: external_exports.enum(["budget", "stale-provenance", "retired", "actionability-cap", "profile-cap", "low-confidence", "insufficient-context", "low-relevance"]),
    detail: external_exports.string()
  })),
  // The per-record list above is a SAMPLE on MCP (see compactOmissions); these
  // two carry the whole picture in constant size. Optional: the CLI envelope
  // keeps its full list and omits them.
  omitted_total: external_exports.number().int().nonnegative().optional(),
  omitted_truncated: external_exports.boolean().optional(),
  omitted_by_reason: external_exports.record(external_exports.string(), external_exports.number().int().positive()).optional(),
  budget_tokens: external_exports.number().int().nonnegative(),
  used_chars: external_exports.number().int().nonnegative(),
  accounted_chars: external_exports.number().int().nonnegative(),
  blocking_overflow: external_exports.boolean(),
  abstention: external_exports.object({
    active: external_exports.boolean(),
    withheld: external_exports.number().int().nonnegative(),
    reasons: external_exports.object({
      "low-confidence": external_exports.number().int().nonnegative(),
      "insufficient-context": external_exports.number().int().nonnegative(),
      "low-relevance": external_exports.number().int().nonnegative()
    }),
    retry_hint: external_exports.string().nullable()
  })
});
var receiptRow = (shape) => external_exports.array(external_exports.object(shape).passthrough());
var DELIVERY_ADVERTISED_OUTPUT_SCHEMA = DELIVERY_OUTPUT_SCHEMA.extend({
  // Each list is advertised by the fields a caller keys on. The rest of a row (the handler still
  // checks all of it) cost every session about 1,100 tokens and says nothing about making the call.
  delivered: receiptRow({ kind: external_exports.string(), record_id: external_exports.string() }),
  hypotheses: receiptRow({ record_id: external_exports.string() }),
  obligations: receiptRow({ id: external_exports.string() }),
  supplements: receiptRow({ id: external_exports.string(), kind: external_exports.string() }),
  omitted: receiptRow({ record_id: external_exports.string(), reason: external_exports.string() }),
  abstention: external_exports.object({ active: external_exports.boolean() }).passthrough()
});
var CHANGE_IDENTITY_OUTPUT_SCHEMA = external_exports.object({
  schema: external_exports.literal(CHANGE_IDENTITY_SCHEMA_VERSION),
  algorithm: external_exports.literal(CHANGE_IDENTITY_ALGORITHM),
  change_id: external_exports.string().regex(/^hchg_[a-f0-9]{24}$/),
  base_revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  head_revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  base_tree: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  head_tree: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  delta_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/),
  patch_id: external_exports.string().regex(/^[a-f0-9]{40,64}$/).nullable(),
  file_count: external_exports.number().int().positive().max(16384),
  paths_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/),
  content_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/)
});
var PROJECT_DNA_EVIDENCE_SCHEMA = external_exports.object({
  kind: external_exports.enum(["git-history", "committed-file"]),
  ref: external_exports.string(),
  revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  content_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/),
  sample_count: external_exports.number().int().positive(),
  provenance: external_exports.literal("committed-repository"),
  visibility: external_exports.literal("repository")
});
var PROJECT_DNA_PROFILE_OUTPUT_SCHEMA = external_exports.object({
  schema: external_exports.literal(PROJECT_DNA_SCHEMA_VERSION),
  profile_id: external_exports.string().regex(/^pdna_[a-f0-9]{24}$/),
  repository_id: external_exports.string().regex(/^pdnar_[a-f0-9]{24}$/),
  repository_revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  history_sample_count: external_exports.number().int().nonnegative(),
  source_files: external_exports.array(external_exports.string()),
  traits: external_exports.array(external_exports.object({
    id: external_exports.string().regex(/^pdnat_[a-f0-9]{20}$/),
    category: external_exports.enum(PROJECT_DNA_CATEGORIES),
    key: external_exports.string(),
    claim: external_exports.string(),
    confidence: external_exports.number().min(0).max(1),
    observation_state: external_exports.literal("observed"),
    freshness: external_exports.literal("current"),
    contradiction: external_exports.literal("none"),
    evidence: external_exports.array(PROJECT_DNA_EVIDENCE_SCHEMA)
  })),
  content_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/)
});
var PROJECT_DNA_MATCH_OUTPUT_SCHEMA = external_exports.object({
  schema: external_exports.literal(PROJECT_DNA_MATCH_SCHEMA_VERSION),
  match_id: external_exports.string().regex(/^pdnam_[a-f0-9]{24}$/),
  profile_id: external_exports.string().regex(/^pdna_[a-f0-9]{24}$/),
  repository_id: external_exports.string().regex(/^pdnar_[a-f0-9]{24}$/),
  repository_revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  artifact_kind: external_exports.enum(["commit", "pull_request", "issue", "message"]),
  score: external_exports.number().min(0).max(100).nullable(),
  applicable_checks: external_exports.number().int().nonnegative(),
  checks: external_exports.array(external_exports.object({
    trait_id: external_exports.string().regex(/^pdnat_[a-f0-9]{20}$/),
    key: external_exports.string(),
    applicable: external_exports.boolean(),
    passed: external_exports.boolean().nullable(),
    weight: external_exports.number().int().positive(),
    detail: external_exports.string()
  })),
  content_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/)
});
var PROJECT_DNA_DELTA_OUTPUT_SCHEMA = external_exports.object({
  schema: external_exports.literal(PROJECT_DNA_DELTA_SCHEMA_VERSION),
  delta_id: external_exports.string().regex(/^pdnad_[a-f0-9]{24}$/),
  repository_id: external_exports.string().regex(/^pdnar_[a-f0-9]{24}$/),
  from_profile_id: external_exports.string().regex(/^pdna_[a-f0-9]{24}$/),
  to_profile_id: external_exports.string().regex(/^pdna_[a-f0-9]{24}$/),
  from_revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  to_revision: external_exports.string().regex(/^[a-f0-9]{40,64}$/),
  changes: external_exports.array(external_exports.object({
    key: external_exports.string(),
    kind: external_exports.enum(["added", "removed", "evidence_changed", "confidence_changed"]),
    before_trait_id: external_exports.string().regex(/^pdnat_[a-f0-9]{20}$/).nullable(),
    after_trait_id: external_exports.string().regex(/^pdnat_[a-f0-9]{20}$/).nullable(),
    before_confidence: external_exports.number().min(0).max(1).nullable(),
    after_confidence: external_exports.number().min(0).max(1).nullable()
  })),
  changed: external_exports.boolean(),
  content_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/)
});
function deliveredContext(root, target, envelope, sessionId) {
  const structuredContent = DELIVERY_OUTPUT_SCHEMA.parse(envelope);
  if (sessionId) {
    const state = armExecutionObligations(loadPipelineState(sessionId), structuredContent.obligations, { replaceOrigin: "memory" });
    savePipelineState(sessionId, state);
  }
  recordServed(root, [
    ...structuredContent.delivered.map((item) => ({
      event: "served",
      kind: item.kind,
      record_id: item.record_id,
      target,
      session_id: sessionId,
      rank: item.rank,
      delivery_reason: item.delivery_reason,
      provenance_status: item.provenance_status,
      token_cost: item.token_cost,
      delivery_profile: structuredContent.profile,
      ranking_policy: structuredContent.ranking_policy
    })),
    // Delivered task lines are receipts too: they feed access-based recency.
    ...envelope.supplements.filter((s) => s.kind === "recent-task" && s.delivered).map((s) => ({
      event: "served",
      kind: "tasks",
      record_id: s.id,
      target,
      session_id: sessionId,
      rank: s.rank,
      delivery_reason: "supplemental",
      token_cost: s.token_cost,
      delivery_profile: structuredContent.profile,
      ranking_policy: structuredContent.ranking_policy
    }))
  ]);
  return {
    content: [{ type: "text", text: structuredContent.text }],
    structuredContent: compactEnvelope(structuredContent)
  };
}
function compactEnvelope(envelope) {
  return {
    ...compactOmissions(envelope),
    delivered: envelope.delivered.map(({ kind, record_id }) => ({ kind, record_id })),
    supplements: envelope.supplements.filter((s) => s.delivered).map(({ id, kind, delivered }) => ({ id, kind, delivered }))
  };
}
var OMITTED_SAMPLE = 5;
function compactOmissions(envelope) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of envelope.omitted) groups.set(item.reason, [...groups.get(item.reason) ?? [], item]);
  const byReason = {};
  for (const [reason, items] of groups) byReason[reason] = items.length;
  const order = [...groups.keys()].sort((left, right) => Number(right === "budget") - Number(left === "budget") || left.localeCompare(right));
  const sample = [];
  for (let depth = 0; sample.length < OMITTED_SAMPLE && sample.length < envelope.omitted.length; depth++) {
    for (const reason of order) {
      const item = groups.get(reason)[depth];
      if (item && sample.length < OMITTED_SAMPLE) sample.push({ kind: item.kind, record_id: item.record_id, reason: item.reason });
    }
  }
  return {
    ...envelope,
    omitted: sample,
    omitted_total: envelope.omitted.length,
    omitted_truncated: sample.length < envelope.omitted.length,
    omitted_by_reason: byReason
  };
}
var issueCaptureToken2 = () => issueCaptureToken(randomUUID, Date.now());
var consumeCaptureToken2 = (token) => consumeCaptureToken(token, Date.now());
async function askHumanToConfirm(server, message, others) {
  if (others) return { others };
  if (!server.server.getClientCapabilities()?.elicitation?.form) return "unavailable";
  try {
    const answer = await server.server.elicitInput({ mode: "form", message, requestedSchema: HUMAN_CONFIRMATION_SCHEMA });
    return isHumanConfirmationAnswer(answer) ? "confirmed" : "declined";
  } catch {
    return "unavailable";
  }
}
function unconfirmedReason(c) {
  return typeof c === "object" ? c.others : c === "declined" ? "the human did not confirm it in the client prompt" : "this client could not ask the human to confirm it (no MCP form elicitation, or the request failed)";
}
var clipForPrompt = (s, max = 400) => s.length > max ? `${s.slice(0, max - 1)}\u2026` : s;
var DECISION_BOOKKEEPING = /* @__PURE__ */ new Set(["provenance", "date", "valid_from"]);
function decisionSubstanceChanged(before, after) {
  const norm = (v) => v === void 0 || Array.isArray(v) && v.length === 0 ? null : v;
  const keys = [.../* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !DECISION_BOOKKEEPING.has(k)).sort();
  const substance = (d) => canonicalJson(keys.map((k) => [k, norm(d[k])]));
  return substance(before) !== substance(after);
}
function grillingProtocol2(topic, token, deciding = false) {
  const verdict2 = [
    "The decision is NOT yet made \u2014 run the VERDICT LOOP first (one question at a time), then the grilling rules below.",
    "",
    "VERDICT LOOP:",
    "A. SPLIT \u2014 one separable call per verdict, one topic per call. If the ask bundles several decisions, split and run each.",
    "B. CANDIDATES \u2014 elicit at least TWO real options (include do-nothing when sane). One candidate = anchoring; keep asking.",
    "C. ATTACK \u2014 attack each candidate from INDEPENDENT lenses: product, technical, strategy, economics, and self-consistency (does it contradict a recorded decision or constraint? cite dec_/con_ ids). Every attack cites evidence observed this session; no evidence \u2192 mark it plausible and weigh it less.",
    "D. CONVERGE \u2014 two or more independent landing attacks kill a candidate. Keep the FAILED attacks too \u2014 they are the tested-safe surface; fold them into context. No convergence \u2192 prefer the candidate whose failure is REVERSIBLE.",
    "E. TRIPWIRES \u2014 for each rejected candidate, ask what future evidence would make it right after all; embed it in the rejected alternative ('rejected X \u2014 revisit if Y').",
    "",
    ""
  ].join("\n");
  return (deciding ? verdict2 : "") + [
    "You are capturing an engineering decision into Hunch's graph. Run the GRILLING LOOP, then commit.",
    "",
    "RULES:",
    `1. ${GRILL_ONE_AT_A_TIME}`,
    `2. Confirm the TOPIC anchor with the human before committing${topic ? ` (proposed: "${topic}")` : ""}. Exactly one topic per decision; if it spans two, split into two captures.`,
    "3. Capture REJECTED alternatives explicitly \u2014 for each, what it was and why not. This is what makes the decision enforceable (Veto/drift check against it).",
    `4. Commit with hunch_record_decision, passing capture_token:"${token}" and the confirmed topic. The artifact is the graph write, not prose. The token is not a human signature: Hunch asks the human to confirm in the client when the client supports it; otherwise the record stays agent testimony until the human runs the \`hunch review --confirm <id>\` command the response prints.`,
    "5. On CONFLICT with an existing live decision for the topic, do NOT auto-supersede \u2014 Hunch refuses and presents both; let the human choose to supersede (link), split the topic, or discard.",
    "",
    "Required before commit: topic, title, decision, context (the rationale/why), alternatives_rejected. Missing any \u2192 keep grilling."
  ].join("\n");
}
function qualityNudge(rec) {
  if (rec.status !== "accepted") return "";
  if (!rec.alternatives_rejected.length) {
    return `

\u25B3 Unattacked record: no alternatives_rejected. The graph can only veto what was explicitly rejected \u2014 next time run hunch_capture_decision(deciding:true) so rejections come from attacks that actually ran.`;
  }
  if (!rec.alternatives_rejected.some((a) => /revisit if/i.test(a))) {
    return `

\u25B3 Tip: none of the ${rec.alternatives_rejected.length} rejected alternative(s) carries a "revisit if \u2026" flip condition \u2014 embed one per rejection so a future session knows when the call expires.`;
  }
  return "";
}
function resolveSymbols(store, target) {
  target = repoRelativeTarget(target, store.publicRoot);
  const syms = store.json.loadAll("symbols");
  const components = store.json.loadAll("components");
  const indexed = store.isKnownPath(target, { symbols: syms, components });
  return matchSymbolsTiered(target, syms, indexed);
}
function resolveFiles(store, target) {
  const files = new Set(resolveSymbols(store, target).map((s) => s.file));
  return files.size ? [...files] : [repoRelativeTarget(target, store.publicRoot)];
}
function pullBackoff(status, finishedAt, failures) {
  if (status === "updated" || status === "current") {
    return { consecutivePullFailures: 0, nextRemotePullAt: finishedAt + 1e3 };
  }
  if (status === "busy") {
    return { consecutivePullFailures: failures, nextRemotePullAt: finishedAt + 100 };
  }
  if (status === "unconfigured" || status === "empty") {
    return { consecutivePullFailures: 0, nextRemotePullAt: finishedAt + 3e4 };
  }
  const consecutivePullFailures = Math.min(failures + 1, 6);
  return {
    consecutivePullFailures,
    nextRemotePullAt: finishedAt + Math.min(3e4, 1e3 * 2 ** (consecutivePullFailures - 1))
  };
}
function rebuildFreshIndex(store) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = store.sourceStamp();
    store.reindexIfMoved();
    if (store.indexBehind) return void 0;
    const after = store.sourceStamp();
    if (before === after) return after;
  }
  return void 0;
}
function prepareRoot(root, explicitOverlay, requireIndex, deferSync = false) {
  const teamFile = join5(hunchPaths(root).hunch, "team.json");
  const teamAdvertised = !explicitOverlay && existsSync4(teamFile);
  const startupTeamConfig = teamAdvertised ? readTeamConfig(root) : null;
  if (teamAdvertised && !startupTeamConfig) {
    throw new Error(".hunch/team.json is invalid or unsafe; refusing to start MCP on public memory");
  }
  ensureTeamOverlay(root);
  const store = new HunchStore(hunchPaths(root));
  try {
    const overlayWarning = store.overlayResolutionWarning(explicitOverlay && existsSync4(teamFile));
    if (overlayWarning) console.error(`[hunch-mcp] \u26A0 ${overlayWarning}`);
    if (startupTeamConfig && (store.mode !== "shared" || !store.privateDir || !existsSync4(store.privateDir) || !teamWiringConsented(root, startupTeamConfig, store.privateDir) || !overlayMatchesTeamRemote(root, join5(store.privateDir, "..")))) {
      const consented = !!store.privateDir && teamWiringConsented(root, startupTeamConfig, store.privateDir);
      if (!consented && !isTeamStoreTrusted(root, startupTeamConfig)) throw new Error(untrustedTeamStoreMessage(startupTeamConfig));
      throw new Error(otherTeamStoreMessage(startupTeamConfig, store.privateDir));
    }
    const startupTeamRoute = teamAdvertised && store.privateDir ? teamRemoteContract(root, join5(store.privateDir, "..")) : null;
    if (startupTeamRoute) pinSharedRemote(store, startupTeamRoute);
    let nextRemotePullAt = 0;
    let consecutivePullFailures = 0;
    if (store.privateDir && !deferSync) {
      try {
        const { status, detail } = pullHunchStatusDetailed(store.privateDir, {
          remote: startupTeamRoute ?? advertisedTeamRemoteContract(root, join5(store.privateDir, ".."))
        });
        if (detail) console.error(`[hunch-mcp] team memory pull failed (${describePullFailure(detail)})`);
        ({ nextRemotePullAt, consecutivePullFailures } = pullBackoff(status, Date.now(), 0));
      } catch {
      }
    }
    let indexedSourceStamp;
    if (!deferSync) {
      try {
        indexedSourceStamp = rebuildFreshIndex(store);
      } catch (error) {
        if (requireIndex) throw error;
        console.error("[hunch-mcp] reindex on startup failed:", error.message);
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
      indexedSourceStamp
    };
  } catch (error) {
    store.close();
    throw error;
  }
}
var MCP_INSTRUCTIONS = [
  "Hunch is this repository's engineering memory: decisions, bug history, invariants, components, with provenance.",
  `When the host's prompt hook opened the task, each file's rules arrive by themselves when you work on it: a small change needs no hunch_* call, and a larger one, or one whose history matters, needs one hunch_context(target, task_id) with the printed task_id. Otherwise, per user task: (1) hunch_context(target, title) FIRST, before reading or editing, for the file, symbol, or task phrase: it starts the task and returns its task_id; (2) hunch_check_constraints(scope) before editing shared code; (3) hunch_task(action:"finish", task_id) before the final response, showing its contribution card. Finish is not needed only when the prompt hook opened the task AND its instruction said the stop hook closes it. A task you started is always finished by you.`,
  'Then by moment: hunch_why(target) for rationale and rejected alternatives, its view "bugs" before fixing a failure, hunch_record_correction when a human corrects you, hunch_record_decision for a decision the human makes; record only what the human decides or corrects, or is still weighing (hunch_record_finding with thinking).',
  "Hosts without lifecycle hooks (Windsurf, Cursor, or Codex before its hooks are trusted) receive no automatic grounding: call these tools yourself."
].join("\n");
var MCP_INSTRUCTIONS_LEAN = [
  "Hunch: this repository's engineering memory (decisions, bugs, invariants, components).",
  `If a prompt hook spoke for Hunch, each file's rules, decisions and past bugs arrive by themselves: start with no hunch_* call, and finish only if the hook asks for it. Without that hook, call these tools yourself: hunch_context(target, title) before reading or editing, which starts the task; hunch_check_constraints(scope) before editing shared code; hunch_task(action:"finish", task_id) at the end. A task you started is always finished by you.`,
  'hunch_why(target) for rationale, its view "bugs" before fixing a failure. Record only what the human decides (hunch_record_decision), corrects (hunch_record_correction) or still weighs (hunch_record_finding with thinking).'
].join("\n");
function mcpInstructions(root) {
  const text = leanGroundingEnabled(root) ? MCP_INSTRUCTIONS_LEAN : MCP_INSTRUCTIONS;
  const behind = root ? hooksLeftBehind(root) : [];
  const stranded = root && !process.env.HUNCH_BY_PLUGIN && memoryStranded(root) ? "\nNew memory is not reaching this repository's commits: its pre-commit hook lacks Hunch's lines (a hook manager may have rewritten it). Tell the user once: `hunch init` puts them back or prints what to add." : "";
  return behind.length ? `${text}${stranded}
Git ignores ${behind.join(" and ")}, so this checkout may have no lifecycle hooks. If no prompt hook opened a task, tell the user once: running \`hunch init\` here makes memory arrive by itself.` : text + stranded;
}
function buildServerWithRootControl(initialRoot, options = {}) {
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
  let forcedFailureStreak = 0;
  let lastFreshPullAt = 0;
  let indexedSourceStamp = initial.indexedSourceStamp;
  const matchesStartupTeamRoute = () => {
    if (!teamAdvertised || !store.privateDir || !startupTeamConfig || !startupTeamRoute) return !teamAdvertised;
    const currentTeamConfig = readTeamConfig(root);
    const currentTeamRoute = teamRemoteContract(root, join5(store.privateDir, ".."));
    return !!currentTeamConfig && !!currentTeamRoute && sameRemoteUrl(startupTeamConfig.shared_repo, root, currentTeamConfig.shared_repo, root) && teamSharedRef(startupTeamConfig) === teamSharedRef(currentTeamConfig) && startupTeamRoute.ref === currentTeamRoute.ref && sameRemoteUrl(startupTeamRoute.fetchUrl, startupTeamRoute.urlCwd, currentTeamRoute.fetchUrl, currentTeamRoute.urlCwd) && sameRemoteUrl(startupTeamRoute.pushUrl, startupTeamRoute.urlCwd, currentTeamRoute.pushUrl, currentTeamRoute.urlCwd);
  };
  const notePull = (status, finishedAt) => {
    ({ nextRemotePullAt, consecutivePullFailures } = pullBackoff(status, finishedAt, consecutivePullFailures));
    if (teamPullIsFresh(status)) {
      forcedFailureStreak = 0;
      lastFreshPullAt = finishedAt;
    }
  };
  const pullTeamMemory = (force = false) => {
    if (!store.privateDir) return "not_shared";
    const now = Date.now();
    if (!force && now < nextRemotePullAt) return "cooldown";
    let status;
    try {
      const pulled = pullHunchStatusDetailed(store.privateDir, {
        remote: startupTeamRoute ?? advertisedTeamRemoteContract(root, join5(store.privateDir, "..")),
        ...force ? { waitForLockMs: 3e3 } : {}
      });
      status = pulled.status;
      if (pulled.detail) console.error(`[hunch-mcp] team memory pull failed (${describePullFailure(pulled.detail)})`);
    } catch {
      status = "failed";
    }
    notePull(status, Date.now());
    return status;
  };
  const refreshIndex = () => {
    indexedSourceStamp = rebuildFreshIndex(store);
  };
  const FORCED_PULL_RETRY_MS = 2e3;
  const FORCED_FAILURE_LIMIT = 3;
  let lastForcedFailure = null;
  let requestPulledFresh = false;
  const confirmSharedMiss = (absenceClaim, subject) => {
    let status;
    if (requestPulledFresh) {
      status = "current";
    } else if (lastForcedFailure && lastForcedFailure.at > lastFreshPullAt && (lastForcedFailure.subject === subject && Date.now() - lastForcedFailure.at < FORCED_PULL_RETRY_MS || forcedFailureStreak >= FORCED_FAILURE_LIMIT && Date.now() < nextRemotePullAt)) {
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
  const confirmSharedRecord = (subject) => store.mode === "shared" && store.privateDir ? confirmSharedMiss(`${subject} is absent from shared team memory`, subject) : null;
  const confirmSharedPolicy = (policyId, publicOnly) => {
    if (publicOnly || store.mode !== "shared" || !store.privateDir) return null;
    const repository = new PolicyRepository(root, store);
    const policy = repository.getPolicy(policyId);
    if (policy && (!policy.proof || repository.getProof(policy.proof))) return null;
    const subject = policy ? `proof ${policy.proof} of policy ${policyId}` : `policy ${policyId}`;
    return confirmSharedMiss(`${subject} is absent from shared team memory`, subject);
  };
  const embedderReady = selectEmbedder();
  let hasPolicies = false;
  try {
    hasPolicies = new PolicyRepository(root, store).listPolicies().length > 0;
  } catch {
  }
  const toolset = resolveMcpToolset(root, { configSpec: readConfig(hunchPaths(root)).mcp_tools ?? null, pinned, hasPolicies });
  const hiddenTools = new Set(toolset.hidden);
  if (toolset.hidden.length && !options.inProcess) process.stderr.write(`[hunch-mcp] tool groups: ${toolset.groups.length ? toolset.groups.join(", ") : "core only"} (${toolset.source}); ${toolset.hidden.length} specialist tool(s) hidden \u2014 HUNCH_MCP_TOOLS=all or .hunch/config.json mcp_tools to expose
`);
  const server = new McpServer({ name: "hunch", version: HUNCH_VERSION }, { instructions: mcpInstructions(root) });
  installLeanToolList(server, () => {
    const left = /* @__PURE__ */ new Set([...toolset.unlisted, HOOK_TOOL]);
    try {
      if (pendingImportedAdrReviews(store.recs("decisions")).length) left.delete("hunch_review_imported_adr");
    } catch {
    }
    try {
      if (allDesigns(store, root).some(({ draft }) => draft.status !== "approved")) left.delete("hunch_hld");
    } catch {
    }
    return left;
  }, toolset.all);
  const initialize = server.server._oninitialize.bind(server.server);
  server.server.setRequestHandler(InitializeRequestSchema, async (request) => {
    const result = await initialize(request), old = tooOldForSettings(root, request.params.clientInfo);
    return old ? { ...result, instructions: `${result.instructions ?? ""}${old}` } : result;
  });
  let activeRequests = 0;
  let pendingRoot = null;
  let closed = false;
  const rootKey = (path) => canonicalRootPath(findRoot(path));
  let active = canonicalRootPath(root);
  let home = active;
  let homeRoot = root;
  const startFolderIn = (at) => options.startFolder && rootKey(options.startFolder) === rootKey(at) ? options.startFolder : void 0;
  const parked = /* @__PURE__ */ new Map();
  const enterRoot = (target) => {
    if (target === active) return;
    const next = parked.get(target) ?? { ...prepareRoot(target, explicitOverlay, true), startupPullPending: false, forcedFailureStreak: 0, lastFreshPullAt: 0, lastForcedFailure: null };
    parked.delete(target);
    parked.set(active, { root, teamFile, teamAdvertised, startupTeamConfig, startupTeamRoute, store, nextRemotePullAt, consecutivePullFailures, indexedSourceStamp: void 0, startupPullPending, forcedFailureStreak, lastFreshPullAt, lastForcedFailure });
    store.close();
    const extra = [...parked.keys()].filter((key) => key !== home);
    for (const key of extra.slice(0, Math.max(0, extra.length - PARKED_ROOTS))) parked.delete(key);
    ({ root, teamFile, teamAdvertised, startupTeamConfig, startupTeamRoute, store, nextRemotePullAt, consecutivePullFailures, indexedSourceStamp, startupPullPending, forcedFailureStreak, lastFreshPullAt, lastForcedFailure } = next);
    active = target;
  };
  const applyPendingRoot = () => {
    if (closed || activeRequests || !pendingRoot) return;
    const next = pendingRoot;
    pendingRoot = null;
    try {
      moveHome(next);
    } catch (error) {
      console.error(`[hunch-mcp] client root change refused: ${error.message}`);
    }
  };
  const moveHome = (target) => {
    enterRoot(target);
    if (home !== target) parked.delete(home);
    home = target;
    homeRoot = root;
    console.error(`[hunch-mcp] serving Hunch at ${root} (client root)`);
  };
  const setRoot = (next) => {
    if (closed) throw new Error("MCP server is closed");
    const target = rootKey(next);
    pendingRoot = null;
    if (target === home) return;
    if (activeRequests) pendingRoot = target;
    else moveHome(target);
  };
  const waiting = [];
  const admitWaiting = () => {
    applyPendingRoot();
    while (waiting.length) {
      const next = waiting[0];
      const target = next.target ?? home;
      if (target !== active && activeRequests) return;
      let refusal = null;
      try {
        enterRoot(target);
        activeRequests++;
      } catch (error) {
        refusal = `Failed to switch Hunch to your working directory (${target}): ${error.message}`;
      }
      waiting.shift();
      next.admit(refusal);
    }
  };
  const takeRoot = (target) => new Promise((settle) => {
    const entry = { target, admit: (refusal) => {
      clearTimeout(timer);
      settle(refusal);
    } };
    const timer = setTimeout(() => {
      waiting.splice(waiting.indexOf(entry), 1);
      settle(`Hunch is serving ${root} and cannot safely switch to ${target ? `your working directory (${target})` : homeRoot} while another call is in flight. Retry once the other call completes.`);
      admitWaiting();
    }, ROOT_WAIT_MS);
    waiting.push(entry);
    admitWaiting();
  });
  const dispose = () => {
    if (closed) return;
    closed = true;
    pendingRoot = null;
    for (const entry of waiting.splice(0)) entry.admit("The MCP server is closed.");
    store.close();
  };
  const runStartupSync = () => {
    if (closed || activeRequests || active !== home || !startupPullPending) return;
    startupPullPending = false;
    pullTeamMemory();
    try {
      if (store.sourceStamp() !== indexedSourceStamp) refreshIndex();
    } catch (error) {
      console.error("[hunch-mcp] reindex on startup failed:", error.message);
    }
  };
  const underlyingClose = server.close.bind(server);
  server.close = async () => {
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
  const registerTool = server.registerTool.bind(server);
  let keepOutSaid = false;
  const isJson = (text = "") => {
    if (!/^\s*[[{]/.test(text)) return false;
    try {
      JSON.parse(text);
      return true;
    } catch {
      return false;
    }
  };
  const keepOut = (name, result) => {
    const always = name === "hunch_merge_verdict" || name === "hunch_pr_impact";
    if (keepOutSaid && !always || /^hunch_(record|capture)/.test(name)) return result;
    const content = result?.content;
    if (!Array.isArray(content) || isJson(content[0]?.text) || !showsOverlayMemory(store, content.map((c) => c.text ?? "").join("\n"))) return result;
    if (!always) keepOutSaid = true;
    return { ...result, content: [...content, { type: "text", text: KEEP_OUT }] };
  };
  const answers = /* @__PURE__ */ new Map();
  const answerAs = (name, args, extra) => answers.get(name)(args, extra);
  const callerOf = (args) => {
    if (pinned) return null;
    const cwd = cwdHintOf(args), at = cwd ? rootKey(cwd) : homeRoot;
    return { root: at, folder: cwd ?? startFolderIn(at) };
  };
  server.registerTool = ((name, config, callback) => !answers.set(name, callback) || hiddenTools.has(name) ? void 0 : registerTool(name, withCwd(name, config), withNested(name, callerOf, async (...args) => {
    const cwdHint = pinned ? void 0 : cwdHintOf(args[0]);
    const target = cwdHint === void 0 ? null : rootKey(cwdHint);
    if (waiting.length || (target ?? home) !== active) {
      const refusal = await takeRoot(target);
      if (refusal) return err(refusal);
    } else activeRequests++;
    try {
      const teamFileNow = !explicitOverlay && existsSync4(teamFile);
      if (teamFileNow !== teamAdvertised) {
        return refused("The committed team-memory routing changed after this MCP process started. Reconnect Hunch before reading or writing memory.");
      }
      const currentTeamConfig = teamFileNow ? readTeamConfig(root) : null;
      if (teamAdvertised && !matchesStartupTeamRoute()) {
        return refused("The team-memory URL or branch changed after this MCP process started. Refusing the old graph; reconnect Hunch first.");
      }
      if (teamFileNow && (!currentTeamConfig || store.mode !== "shared" || !store.privateDir || !overlayMatchesTeamRemote(root, join5(store.privateDir, "..")))) {
        return refused("The committed team memory destination is invalid or no longer matches this process. Refusing the stale graph; reconnect Hunch first.");
      }
      let pulledFresh = false;
      if (store.privateDir && (store.mode === "shared" || startupPullPending)) {
        startupPullPending = false;
        const pulled = pullTeamMemory();
        pulledFresh = pulled !== "cooldown" && pulled !== "not_shared" && teamPullIsFresh(pulled);
        if (teamAdvertised && !matchesStartupTeamRoute()) {
          return refused("The team-memory route changed during refresh. Refusing to serve a stale or redirected graph; reconnect Hunch first.");
        }
      }
      try {
        if (store.sourceStamp() !== indexedSourceStamp) refreshIndex();
      } catch {
      }
      const leftOut2 = /* @__PURE__ */ new Set();
      if (SAVES_TEXT.test(name)) args[0] = recordWithoutSecrets(args[0], leftOut2);
      const placed = name.startsWith("hunch_") ? callerArgs(args[0], { root, folder: cwdHint ?? startFolderIn(root) }) : { args: args[0], note: "" };
      args[0] = placed.args;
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
      const answer = keepOut(name, fitAnswer(name, explicitEmpty(name, args[0], result), () => store.graphMissing()));
      takeLeftOut().forEach((value) => leftOut2.add(value));
      if (leftOut2.size) answer.content = [...answer.content ?? [], { type: "text", text: `Tell the user: ${leftOutNote(leftOut2)}` }];
      const said = (answer.content ?? []).map((c) => c.type === "text" ? c.text : "").join("\n");
      const label = isJson(answer.content?.[0]?.type === "text" ? answer.content[0].text : "") ? "" : [placed.note, overlayNote(store, said), privateNote(root, said)].filter(Boolean).join("\n");
      return label ? { ...answer, content: [...answer.content, { type: "text", text: label }] } : answer;
    } finally {
      activeRequests--;
      admitWaiting();
    }
  })));
  registerTool(
    HOOK_TOOL,
    { description: "Called by the host's hooks, not by an assistant.", inputSchema: external_exports.looseObject({}) },
    async (args) => ({ content: [{ type: "text", text: await answerHook(args ?? {}, homeRoot) }] })
  );
  server.registerTool(
    "hunch_query",
    {
      title: "Search memory",
      description: "Search decisions, bugs, constraints and symbols by words. Not for a known file or symbol (hunch_why) or where code lives (hunch_structure).",
      inputSchema: { query: external_exports.string() }
    },
    async ({ query }) => {
      const hits = await store.hybridSearch(query, QUERY_HITS, { embedder: await embedderReady });
      if (!hits.length) return ok(`No matches for "${echo(query)}".`);
      const record = store.toldRecords();
      const lines = hits.map((h) => {
        const r = record(h.ref);
        return `${formatSearchHit(h, r)}${provLine(r)}`;
      });
      return ok(`Top matches for "${echo(query)}": ${LOOKUP_DATA_FRAMING}

${lines.join("\n")}`);
    }
  );
  registerTaskReportTools(server, () => root, () => store);
  server.registerTool(
    "hunch_runbook",
    {
      title: "Find a runbook",
      description: "Known steps for a recurring task; call before working them out again. Not for rationale (hunch_why).",
      inputSchema: { task: external_exports.string().describe("e.g. 'cut a release'") }
    },
    async ({ task }) => {
      const hits = await store.searchRunbooks(task, 5, { embedder: await embedderReady });
      if (!hits.length) return ok(`No runbook for "${task}" yet. Capture one with: hunch runbook <base>..<head> --task "${task}"`);
      const lines = hits.map((h) => {
        const r = store.resolve(h.ref)?.record;
        if (!r) return `\u2022 ${h.ref} \u2014 ${h.title}`;
        const steps = r.steps.length ? `
    steps: ${r.steps.map((s, i) => `${i + 1}. ${s}`).join("  ")}` : "";
        const files = r.files.length ? `
    files: ${r.files.slice(0, 8).join(", ")}` : "";
        return `\u2022 ${r.id} \u2014 ${r.task}${steps}${files}${provLine(r)}`;
      });
      return ok(`Runbooks for "${task}" (advisory \u2014 a proven 'how', refine to fit):

${lines.join("\n\n")}`);
    }
  );
  server.registerTool(
    "hunch_why",
    {
      title: "Why code is so",
      description: "The decisions, bugs and constraints behind code, with what was rejected. current = a topic's live decision; timeline = its history; bugs = past bugs like a symptom (before fixing a failure). Not for a task brief (hunch_context) or search (hunch_query).",
      inputSchema: {
        target: external_exports.string().describe("file, symbol or record id; a topic for current, a symptom for bugs"),
        view: external_exports.enum(["why", "current", "timeline", "bugs"]).optional(),
        as_of: external_exports.string().optional().describe("as of this commit, tag or branch"),
        page: external_exports.number().int().min(1).optional()
      }
    },
    async ({ target, view, as_of, page = 1 }, extra) => {
      if (as_of && view && view !== "why") return invalid(`as_of works with the default view only, not view "${view}".`);
      if (view === "current") return answerAs("hunch_current_decision", { topic: target }, extra);
      if (view === "timeline") return answerAs("hunch_timeline", { target, page }, extra);
      if (view === "bugs") return answerAs("hunch_bug_lineage", { symptom_or_symbol: target }, extra);
      const thought = /^tht_[0-9a-f]+$/.test(target.trim()) ? threadFor(threads(store), target) : void 0;
      if (thought) return ok(`${threadText(thought, Date.now())}

${LOOKUP_DATA_FRAMING}`);
      const asOf = as_of ? asOfDate(as_of, root) : void 0;
      if (as_of && !asOf) return invalid(`Could not resolve as_of "${as_of}" to a commit.`);
      let w = store.why(target, { asOf });
      const idMiss = (r) => !r.byId?.record && (r.byId !== void 0 || WHY_RECORD_ID.test(target) && !r.decisions.length && !r.constraints.length && !r.bugs.length && !r.components.length && !r.symbols.length);
      const heldNow = () => !!(asOf && store.why(target).byId?.record);
      if (idMiss(w) && !heldNow()) {
        const abstention = confirmSharedRecord(`record ${w.byId?.id ?? target}`);
        if (abstention) return err(abstention);
        w = store.why(target, { asOf });
      }
      if (asOf && !w.byId && idMiss(w) && heldNow()) w = { ...w, byId: { id: target, record: null, asOf } };
      if (w.byId?.record) return ok([...formatWhyRecord(w.byId), ...w.byId.record.kind === "decision" && !asOf ? thinkingBehind(store, w.byId.id) : [], "", LOOKUP_DATA_FRAMING].join("\n"));
      const question = !asOf && store.isQuestion(target, w), typo = asOf ? null : noSuchFileFor(root, target, w);
      if (question) w = { ...w, constraints: [] };
      const decisions = whyPage(w.decisions, page, target), constraints = whyPage(w.constraints, page, target), bugs = whyPage(w.bugs, page, target);
      if (page > 1 && !decisions.shown.length && !constraints.shown.length && !bugs.shown.length) return ok(`Nothing more recorded for "${target}": page ${page - 1} or an earlier one is the last.`);
      const records = (max) => {
        const text = (value) => value.length > max ? `${value.slice(0, max).trimEnd()}\u2026` : value;
        return [
          ...decisions.shown.length ? [`
DECISIONS:
${decisions.shown.map((d) => `  \u2022 ${d.id} [${standing(d)}] ${d.date.slice(0, 10)} ${d.title}${whyLine(d) === bareTitle(d.title) ? "" : `
      ${text(whyLine(d))}`}${provLine(d)}`).join("\n")}${decisions.note}`] : [],
          ...constraints.shown.length ? [`
CONSTRAINTS (must not break):
${constraints.shown.map((c) => `  \u2022 ${c.id} [${c.severity}${ruleStateTag(c)}] ${text(c.statement)}${provLine(c)}`).join("\n")}${constraints.note}`] : [],
          ...bugs.shown.length ? [`
BUG HISTORY:
${bugs.shown.map((b) => `  \u2022 ${b.id} [${b.status}/${b.severity}] ${b.title}${b.root_cause === b.title ? "" : `
      root cause: ${text(b.root_cause)}`}${provLine(b)}`).join("\n")}${bugs.note}`] : []
        ];
      };
      const parts = [`Why for "${target}"${page > 1 ? ` (page ${page})` : ""}:`];
      if (w.byId) parts.push(`
${formatWhyRecord(w.byId).join("\n")}`);
      if (typo && w.constraints.length) parts.push(`
${typo} These rules hold for every file.`);
      const full = records(Infinity);
      parts.push(...full.join("").length <= ANSWER_CHARS ? full : [...records(240), "\nLong texts are cut; hunch_why(<id>) shows a record in full."]);
      if (page > 1) return ok(parts.join("\n"));
      if (w.components.length) parts.push(`
COMPONENTS: ${w.components.map((c) => `${c.name} (${c.id})`).join(", ")}`);
      if (w.symbols.length) parts.push(`
SYMBOLS: ${w.symbols.slice(0, WHY_CAP * 2).map((s) => `${s.name} [fan-in ${s.metrics.fan_in}, churn ${s.metrics.churn_90d}]`).join(", ")}${more(w.symbols.length, WHY_CAP * 2)}`);
      const open = asOf ? [] : store.liveFindingsFor(target).filter((f) => f.triage === "open");
      if (open.length) parts.push(`
OPEN FINDINGS (known gaps):
${open.slice(0, 5).map((f) => `  \u2022 ${f.id} [${f.severity}] ${f.title}`).join("\n")}${more(open.length, 5)}`);
      const recentTasks = store.tasksFor(target, 5);
      if (recentTasks.length) {
        parts.push(`
RECENT TASKS (agent work that touched this):
${recentTasks.map((t) => `  \u2022 ${t.id} ${t.finished_at.slice(0, 10)} ${t.title} \u2014 ${t.lessons.length} lesson(s), ${t.applied.length} applied, ${t.saved.length} saved${t.conformance.some((c) => c.outcome === "violated") ? ", rule VIOLATED" : ""}`).join("\n")}`);
      }
      const hits = parts.length === 1 && question ? store.rankedSearch(target, 5) : [], record = hits.length ? store.toldRecords() : null;
      if (record) {
        parts[0] += ` ${LOOKUP_DATA_FRAMING}`;
        parts.push("\nIt names no file, symbol or record. What the memory has on it:\n", ...hits.map((h) => formatSearchHit(h, record(h.ref))));
      } else if (parts.length === 1) parts.push(memoryElsewhere(root) ? `
${ELSEWHERE}` : `
(${((none) => none ? `${none} ` : "")(noSuchFile(root, target))}No recorded decisions/bugs/constraints yet for this target.)`);
      else parts[0] += ` ${LOOKUP_DATA_FRAMING}`;
      return ok(parts.join("\n") + (w.decisions.length ? "" : unreadable(store)));
    }
  );
  server.registerTool(
    "hunch_bug_lineage",
    {
      title: "Find related bugs and their lineage",
      description: "Given a symptom description or a symbol, return matching bugs with their lineage (introduced \u2192 fixed \u2192 recurrence) so the agent doesn't re-discover past root causes.",
      inputSchema: { symptom_or_symbol: external_exports.string().describe("A symptom description or a symbol/file.") }
    },
    async ({ symptom_or_symbol }) => {
      const bugs = store.bugLineage(symptom_or_symbol);
      const fixes = store.pastFixes(symptom_or_symbol).map((d) => `\u2022 ${d.id} ${d.title}${d.commit ? ` (${d.commit.slice(0, 8)})` : ""}${d.context ? `
    ${d.context.replace(/\s+/g, " ").slice(0, 300)}` : ""}${provLine(d)}`);
      const found = store.pastFindings(symptom_or_symbol).map((f) => `\u2022 ${f.id} [${f.triage}/${f.severity}] ${f.title}
    ${f.observation.replace(/\s+/g, " ").slice(0, 400)}${provLine(f)}`);
      const fixed = [fixes.length ? `Earlier fixes about this:

${fixes.join("\n")}` : "", found.length ? `Findings about this:

${found.join("\n")}` : ""].filter(Boolean).join("\n\n");
      if (!bugs.length) return ok(fixed || `No matching bugs for "${echo(symptom_or_symbol)}".`);
      const lines = bugs.map((b) => {
        const l = b.lineage;
        return `\u2022 ${b.id} [${b.status}/${b.severity}] ${b.title}
    symptom: ${b.symptom}
    root cause: ${b.root_cause}
    lineage: introduced=${l.introduced_commit ?? "?"} fixed=${l.fixed_commit ?? "?"} recurrence_of=${l.recurrence_of ?? "\u2014"} \u2192 decision=${l.spawned_decision ?? "\u2014"} constraint=${l.spawned_constraint ?? "\u2014"}${provLine(b)}`;
      });
      return ok(`Bugs related to "${echo(symptom_or_symbol)}":

${lines.join("\n")}${fixed ? `

${fixed}` : ""}`);
    }
  );
  server.registerTool(
    "hunch_check_constraints",
    {
      title: "Rules in scope",
      description: "The rules on a path. Call BEFORE editing code. Not for rules reached through dependents (hunch_blast_radius).",
      inputSchema: { scope: external_exports.string().describe("path or glob; several comma-separated") }
    },
    async ({ scope }) => {
      const parts = [...new Set([scope, scope.trim(), ...scope.split(/[,\r\n]/).map((s) => s.trim())].filter(Boolean))];
      const seen = /* @__PURE__ */ new Set();
      const cons = (parts.length ? parts : [scope]).flatMap((p) => store.checkConstraints(p)).filter((c) => !seen.has(c.id) && !!seen.add(c.id)).sort(listingOrder);
      if (!cons.length) return ok(`No constraints in scope "${scope}".`);
      const full = cons.map((c) => `\u2022 ${c.id} [${c.severity}/${c.enforcement}${ruleStateTag(c)}] ${c.statement}${c.rationale ? `
    rationale: ${c.rationale}` : ""}${provLine(c)}`);
      const brief = (c) => `\u2022 ${c.id} [${c.severity}${ruleStateTag(c)}] ${c.statement.length > 200 ? `${c.statement.slice(0, 200).trimEnd()}\u2026` : c.statement}`;
      const blocking = cons.filter((c) => c.severity === "blocking").length;
      return ok(full.join("\n").length <= ANSWER_CHARS ? `Constraints affecting "${scope}":

${full.join("\n")}` : `Constraints affecting "${scope}": ${cons.length}, ${blocking} of them blocking. Blocking first, without the rationale; hunch_why(<id>) shows one in full.

${fitLines(cons.map(brief), "ask for one file or a smaller folder", ANSWER_CHARS - 400)}`);
    }
  );
  server.registerTool(
    "hunch_get_dependents",
    {
      title: "Blast radius (transitive dependents)",
      description: "Return everything that transitively depends on a symbol/component (callers + dependent components) so a change's blast radius is known before editing. Returns dependents nearest first with depth and edge kind. Not for the invariants those dependents carry (hunch_blast_radius) or constraints on the target itself (hunch_check_constraints).",
      inputSchema: { symbol: external_exports.string().describe("A symbol id, symbol name, or file path.") }
    },
    async ({ symbol }) => {
      const matches = resolveSymbols(store, symbol);
      const ids = matches.length ? matches.map((s) => s.id) : [symbol];
      const deps = store.dependentsOfAny(ids);
      if (!deps.length) {
        const gap = notIndexed(matches[0]?.file ?? symbol);
        if (gap) return ok(`What depends on "${symbol}" is unknown: it is ${gap}.`);
        const known = store.isKnownPath(repoRelativeTarget(symbol, store.publicRoot));
        return ok(`Nothing depends on "${symbol}" (${known ? "leaf node, or no indexed symbols for it" : "leaf node, or not indexed"}). ${NOT_FOLLOWED}`);
      }
      const lines = deps.slice(0, DEP_CAP).map((d) => `  \u2022 [depth ${d.depth}] ${d.via} (${d.id})`);
      return ok(`Blast radius of "${symbol}" \u2014 ${deps.length} dependent(s):
${lines.join("\n")}${more(deps.length, DEP_CAP, "closest shown first")}
${NOT_FOLLOWED}`);
    }
  );
  server.registerTool(
    "hunch_blast_radius",
    {
      title: "What a change can break",
      description: "What depends on a file or symbol, and the rules reached THROUGH it. Call before editing widely used code. Not for its own rules (hunch_check_constraints) or a change already made (hunch_merge_verdict).",
      inputSchema: {
        target: external_exports.string(),
        view: external_exports.enum(["impact", "dependents"]).optional().describe("dependents: all of them"),
        to: external_exports.string().optional().describe("dependency path to this")
      }
    },
    async ({ target, view, to }, extra) => {
      if (to) return answerAs("hunch_path", { from: target, to }, extra);
      if (view === "dependents") return answerAs("hunch_get_dependents", { symbol: target }, extra);
      const parts = [];
      const known = resolveFiles(store, target);
      if (!resolveSymbols(store, target).length && !existsSync4(resolve(root, known[0]))) {
        return ok(`"${target}" is no file here and no indexed symbol, so nothing can be said about what depends on it. Check the name, or run hunch index if it is new.`);
      }
      for (const file of known) {
        const gap = notIndexed(file);
        if (gap) {
          parts.push(`${file} \u2192 ${gap}: what depends on it, and the invariants behind that, are unknown. Search for its uses.`);
          continue;
        }
        const blast = store.blastRadiusFiles(file);
        if (!blast.length && !store.recs("symbols").some((s) => s.file === file)) {
          parts.push(`${file} \u2192 no symbols indexed in it, so what depends on it is unknown.`);
          continue;
        }
        const directIds = new Set(store.checkConstraints(file).map((c) => c.id));
        const near = /* @__PURE__ */ new Map();
        for (const b of blast) {
          for (const c of store.checkConstraints(b.file)) {
            if (directIds.has(c.id) || near.has(c.id)) continue;
            near.set(c.id, { c, via: `${b.file} (${b.via}, depth ${b.depth})` });
          }
        }
        const blastBody = blast.length ? `:
${blast.slice(0, DEP_CAP).map((b) => `  \u2022 [depth ${b.depth}] ${b.file} (via ${b.via})`).join("\n")}${more(blast.length, DEP_CAP, "closest first")}` : "";
        const nearArr = [...near.values()].sort((a, b) => listingOrder(a.c, b.c));
        const nearBody = nearArr.length ? `
  NEAR-VIOLATIONS (invariants reachable via this radius \u2014 review before editing):
${nearArr.slice(0, NEAR_CAP).map((n) => `    \u26A0 ${n.c.id} [${n.c.severity}] ${n.c.statement}
        via ${n.via}`).join("\n")}${more(nearArr.length, NEAR_CAP, "hunch_check_constraints on one dependent file lists its rules")}` : "\n  No invariants in the blast radius.";
        parts.push(`${file} \u2192 ${blast.length} dependent file(s)${blastBody}${nearBody}`);
      }
      return ok(`Blast radius for "${target}":

${parts.join("\n\n")}${parts.some((p) => p.includes(" dependent file(s)")) ? `

${NOT_FOLLOWED}` : ""}`);
    }
  );
  server.registerTool(
    "hunch_change_identity",
    {
      title: "Derive an exact squash-stable change identity",
      description: "Content-address the exact Git tree delta between two revisions. Commit messages, authors and squash metadata do not affect the identity; whitespace, paths, modes and blob bytes do. Read-only and deterministic.",
      inputSchema: {
        base_ref: external_exports.string().min(1).max(1024).describe("Base commit or ref for the exact tree transition."),
        head_ref: external_exports.string().min(1).max(1024).optional().describe("Head commit or ref (default HEAD)."),
        cwd: cwdHintField
      },
      outputSchema: CHANGE_IDENTITY_OUTPUT_SCHEMA
    },
    async ({ base_ref, head_ref }) => {
      try {
        const identity = CHANGE_IDENTITY_OUTPUT_SCHEMA.parse(deriveChangeIdentity(root, base_ref, head_ref ?? "HEAD"));
        return {
          content: [{
            type: "text",
            text: `${identity.change_id} \u2014 ${identity.file_count} exact file delta(s), ${identity.delta_hash}; sealed ${identity.content_hash}`
          }],
          structuredContent: identity
        };
      } catch (error) {
        return err(error.message);
      }
    }
  );
  server.registerTool(
    "hunch_change_proof",
    {
      title: "Derive a sealed semantic proof for an exact change",
      description: "Bind an exact committed Git transition to its change identity, Project DNA, base/result semantic graphs, current decisions and constraints, blast radius, conformance, guard verdict, and explicit gaps. Read-only and deterministic; grants no execution, CI, deployment, merge, ranking, promotion, or policy authority. Needs two committed refs. Not for a verdict on staged work (hunch_merge_verdict) or an impact map (hunch_pr_impact).",
      inputSchema: {
        base_ref: external_exports.string().min(1).max(1024).describe("Base commit or ref for the exact tree transition."),
        result_ref: external_exports.string().min(1).max(1024).optional().describe("Result commit or ref (default HEAD)."),
        public_only: external_exports.boolean().optional().describe("Exclude the configured private-memory overlay. Required before publishing a proof."),
        cwd: cwdHintField
      },
      outputSchema: ChangeProofSchema
    },
    async ({ base_ref, result_ref, public_only }) => {
      try {
        const proof = ChangeProofSchema.parse(deriveChangeProof(
          root,
          store,
          base_ref,
          result_ref ?? "HEAD",
          { publicOnly: public_only }
        ));
        return {
          content: [{
            type: "text",
            text: `${proof.proof_id} \u2014 ${proof.verdict.toUpperCase()}; ${proof.changed_file_count} exact file delta(s), ${proof.blast_radius_count} dependent path(s), ${proof.omissions.length + proof.unknowns.length} explicit gap(s); sealed ${proof.content_hash}. Evidence only; no execution or merge authority.

rests_on ref (for a nuryel receipt that shipped this change): ${JSON.stringify({ kind: "external", ref: { system: "hunch", object_type: "change_proof", object_key: proof.proof_id, content_hash: proof.content_hash, observed_at: (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z") } })}`
          }],
          structuredContent: proof
        };
      } catch (error) {
        return err(error.message);
      }
    }
  );
  server.registerTool(
    "hunch_project_dna",
    {
      title: "Inspect this repository's evidence-backed Project DNA",
      description: "Derive a bounded, deterministic profile of how this repository communicates, reviews, and builds from one exact committed revision. Read-only: observations remain advisory and are never adopted into graph authority automatically.",
      inputSchema: {
        ref: external_exports.string().min(1).max(1024).optional().describe("Git commit/ref to inspect (default HEAD)."),
        cwd: cwdHintField
      },
      outputSchema: PROJECT_DNA_PROFILE_OUTPUT_SCHEMA
    },
    async ({ ref }) => {
      try {
        const profile = PROJECT_DNA_PROFILE_OUTPUT_SCHEMA.parse(discoverProjectDna(root, ref ?? "HEAD"));
        const headline = `${profile.profile_id} at ${profile.repository_revision}: ${profile.traits.length} evidence-backed trait(s) from ${profile.history_sample_count} commit subject(s) and ${profile.source_files.length} convention file(s). Advisory observation only.`;
        return { content: [{ type: "text", text: headline }], structuredContent: profile };
      } catch (error) {
        return err(error.message);
      }
    }
  );
  server.registerTool(
    "hunch_project_match",
    {
      title: "Evaluate whether an artifact matches this repository's Project DNA",
      description: "Explainably score a commit subject, PR, issue, or message using only deterministic checks supported by an exact-revision Project DNA profile. Advisory: never changes policy or enforcement authority.",
      inputSchema: {
        kind: external_exports.enum(["commit", "pull_request", "issue", "message"]),
        title: external_exports.string().min(1).max(1e3),
        body: external_exports.string().max(2e4).optional(),
        ref: external_exports.string().min(1).max(1024).optional().describe("Git commit/ref whose DNA should be used (default HEAD)."),
        cwd: cwdHintField
      },
      outputSchema: PROJECT_DNA_MATCH_OUTPUT_SCHEMA
    },
    async ({ kind, title, body, ref }) => {
      try {
        const profile = discoverProjectDna(root, ref ?? "HEAD");
        const match = PROJECT_DNA_MATCH_OUTPUT_SCHEMA.parse(evaluateProjectDnaMatch(profile, { kind, title, body }));
        const failed = match.checks.filter((check) => check.applicable && !check.passed).map((check) => check.key);
        const headline = match.score === null ? `${match.match_id}: no deterministic DNA checks apply to this artifact.` : `${match.match_id}: Project Match ${match.score.toFixed(1)}/100 across ${match.applicable_checks} check(s)${failed.length ? `; mismatches: ${failed.join(", ")}` : ""}. Advisory only.`;
        return { content: [{ type: "text", text: headline }], structuredContent: match };
      } catch (error) {
        return err(error.message);
      }
    }
  );
  server.registerTool(
    "hunch_project_dna_delta",
    {
      title: "Compare Project DNA across two exact repository revisions",
      description: "Return a sealed, explainable delta between two immutable Project DNA profiles. Read-only: reports observation drift and never rewrites history or graph authority.",
      inputSchema: {
        from_ref: external_exports.string().min(1).max(1024).describe("Older Git commit/ref."),
        to_ref: external_exports.string().min(1).max(1024).describe("Newer Git commit/ref."),
        cwd: cwdHintField
      },
      outputSchema: PROJECT_DNA_DELTA_OUTPUT_SCHEMA
    },
    async ({ from_ref, to_ref }) => {
      try {
        const delta = PROJECT_DNA_DELTA_OUTPUT_SCHEMA.parse(diffProjectDna(
          discoverProjectDna(root, from_ref),
          discoverProjectDna(root, to_ref)
        ));
        return {
          content: [{
            type: "text",
            text: `${delta.delta_id}: ${delta.changed ? `${delta.changes.length} observed DNA change(s)` : "no observed DNA change"} from ${delta.from_revision} to ${delta.to_revision}. Advisory only.`
          }],
          structuredContent: delta
        };
      } catch (error) {
        return err(error.message);
      }
    }
  );
  server.registerTool(
    "hunch_context",
    {
      title: "Brief for a task",
      description: "A short brief of the rules, decisions, past bugs and blast radius that matter. Call FIRST when starting work, unless the host's prompt hook opened the task: then it arrives with each file. Not for one file's rationale (hunch_why).",
      inputSchema: {
        target: external_exports.string().describe("file, symbol or task phrase"),
        budget_tokens: external_exports.number().optional().describe("default 1500"),
        profile: external_exports.enum(DELIVERY_PROFILES).optional(),
        as_of: external_exports.string().optional().describe("as at this commit, tag or branch"),
        task_id: TaskIdSchema.optional(),
        title: external_exports.string().min(1).max(200).optional().describe("no open task: starts one, returns its id"),
        include: external_exports.array(external_exports.enum(["recent_tasks", "project_dna"])).optional(),
        cwd: cwdHintField.describe("every tool: your worktree, if not the session's")
      },
      outputSchema: DELIVERY_ADVERTISED_OUTPUT_SCHEMA
    },
    async ({ target, budget_tokens, profile, as_of, task_id: givenTask, title: newTask, include }, extra) => {
      let task_id = givenTask;
      let opened = null;
      if (newTask && !givenTask && !usesHunch(root)) opened = "No task was started: Hunch isn't set up in this repository (`hunch init`).";
      else if (newTask && !givenTask) {
        try {
          const started = startTask(root, newTask);
          task_id = started.structuredContent.task.task_id;
          opened = started.content[0].text;
        } catch (error) {
          opened = `No task was started: ${error.message}. The context above is still complete.`;
        }
      }
      const deliver = (envelope2) => {
        const result = deliveredContext(root, as_of ? `${target} (as_of:${as_of})` : target, envelope2, extra.sessionId);
        if (task_id) {
          try {
            const records = as_of ? [] : snapshotDeliveredRecords(store, envelope2);
            const recalled = renderRecalledLine(unseenLessons(root, task_id, records));
            const occurrence = recordTaskDelivery(root, task_id, envelope2, records, void 0, target);
            result.content.push({ type: "text", text: `${recalled ? `${recalled}
` : ""}Task evidence: ${task_id} \xB7 occurrence ${occurrence}.
${records.slice(0, 20).map((r) => `${r.record_id} @ ${r.content_hash}`).join("\n")}${records.length > 20 ? "\nMore record identities: hunch_report(task_id)." : ""}` });
          } catch {
            result.content.push({ type: "text", text: `Task evidence could not be recorded for ${task_id}. Context remains available; this delivery's report attribution is unverified. Check the task ID, working directory, and local ledger.` });
          }
        }
        if (opened) result.content.push({ type: "text", text: opened });
        return result;
      };
      const asOf = as_of ? asOfDate(as_of, root) : void 0;
      if (as_of && !asOf) return invalid(`Could not resolve as_of "${as_of}" to a commit.`);
      const { ctx, hits, files } = store.contextFor(target, budget_tokens ?? 1500, { asOf });
      let dnaSupplement = null;
      if (include?.includes("project_dna")) {
        try {
          dnaSupplement = projectDnaDeliverySupplement(discoverProjectDna(root, as_of ?? "HEAD"));
        } catch {
        }
      }
      const stateGrounding = asOf ? [] : stateSupplements(store.stateSlice(target), target);
      const recentTasks = asOf || !include?.includes("recent_tasks") ? [] : taskSelectionSupplements(store.selectTasksAuto(target, buildTaskRankingQuery(root, task_id ?? null, target)), target);
      const teamThinking = asOf ? [] : thinkingSupplements(store, root, target);
      const options2 = {
        root,
        symbols: store.recs("symbols"),
        components: store.recs("components"),
        decisionCorpus: store.told(),
        historical: !!asOf,
        profile: profile ?? "builder",
        supplements: [...dnaSupplement ? [dnaSupplement] : [], ...stateGrounding, ...recentTasks, ...teamThinking, ...asOf ? [] : conventionSupplements(store.recs("conventions"))]
      };
      const searched = hits.filter((hit) => !["constraints", "decisions", "bugs", "findings"].includes(hit.kind) && !teamThinking.some((t) => t.id === hit.ref) && !isStateKind(hit.kind)).map((hit, index) => ({ id: hit.ref, kind: `search-${hit.kind}`, text: `${hit.ref} \u2014 ${hit.title}: ${hit.snippet}`, priority: 100 - index }));
      const envelope = buildDeliveryEnvelope(ctx, hits.length ? { ...options2, files, found: hits.map((hit) => hit.ref), supplements: [...dnaSupplement ? [dnaSupplement] : [], ...stateGrounding, ...recentTasks, ...teamThinking, ...searched] } : options2);
      return deliver(envelope);
    }
  );
  server.registerTool(
    "hunch_now",
    {
      title: "Recent activity and roadmap",
      description: "The last decisions, the roadmap and any question for the human. Public store only.",
      inputSchema: {
        recent_limit: external_exports.number().optional().describe("Decisions to show (default 5)."),
        roadmap_limit: external_exports.number().optional().describe("Roadmap entries to show (default 2).")
      }
    },
    async ({ recent_limit, roadmap_limit }) => {
      const decisions = store.told(store.inUseRecs("decisions"));
      const { recent, roadmap, pendingReview } = nowData(decisions, recent_limit ?? 5);
      const shownRoadmap = roadmap.slice(0, Math.max(0, roadmap_limit ?? 2));
      const L = [`\u{1F525} Recent (${recent.length}):`];
      if (!recent.length) L.push("  (no decisions recorded yet)");
      const by = new Map(decisions.map((d) => [d.id, standing(d)]));
      for (const r of recent) L.push(`  ${r.date} [${by.get(r.id) ?? r.status}] ${r.title} (${r.id}${r.topic ? `, ${r.topic}` : ""})`);
      if (decisions.length > recent.length) L.push(`  +${decisions.length - recent.length} more \u2014 hunch_now(recent_limit) or hunch now`);
      L.push("", `\u{1F5FA} Roadmap \u2014 live proposed decisions (${roadmap.length}):`);
      if (!roadmap.length) L.push("  (empty \u2014 record intent as a PROPOSED decision and it appears here)");
      for (const r of shownRoadmap) L.push(`  \u2022 ${r.title} (${r.id}${r.topic ? `, ${r.topic}` : ""}, since ${r.date})
      ${r.note}`);
      if (roadmap.length > shownRoadmap.length) L.push(`  +${roadmap.length - shownRoadmap.length} more \u2014 hunch_now(roadmap_limit) or hunch now`);
      const unlisted = store.memoryOverlayDir ? 0 : store.recs("decisions").length - decisions.length;
      if (unlisted > 0) L.push("", `${unlisted} private decision(s) not listed: \`hunch now --private\` in a terminal shows them.`);
      if (pendingReview > 0) L.push("", `${pendingReview} legacy un-vouched draft(s) \u2014 \`hunch adopt-drafts\` auto-trusts them as advisory (new captures land trusted automatically).`);
      const ws = workspaceSummaryLine(store.inUseRecs("workspaces"), workspacesConfig(readConfig(hunchPaths(root))));
      if (ws) L.push("", ws);
      const escalations = pendingEscalations(decisions);
      escalations.push(...premiseEscalations(decisions, { now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync4(join5(root, p)) }));
      escalations.push(...editConflictEscalations([...store.inUseRecs("decisions"), ...store.inUseRecs("constraints"), ...store.inUseRecs("bugs"), ...store.inUseRecs("findings")]));
      const repairQueue = readActivePendingRepairs(root);
      escalations.push(...commitRepairEscalations(repairQueue, store.inUseRecs("decisions"), store.recs("decisions"), withheldRewrites(root, repairQueue)));
      const actionable = actionableEscalations(escalations);
      if (actionable.length) {
        L.push("", `\u2696 ${actionable.length} decision(s) need the human's call \u2014 ASK inline (never queue): ${actionable.map((e) => e.question).join(" \xB7 ")}`);
      }
      return ok(L.join("\n"));
    }
  );
  server.registerTool(
    "hunch_workspaces",
    {
      title: "Worktrees and branches",
      description: "Worktrees on every machine, and local branches: merged, unpushed, gone or dirty. Use INSTEAD of git branch / git worktree list. Read-only. Not for code (hunch_structure).",
      inputSchema: {
        view: external_exports.enum(["inventory", "branches"]).optional().describe("default inventory: worktrees"),
        machine: external_exports.string().optional(),
        branch: external_exports.string().optional(),
        merged_only: external_exports.boolean().optional().describe("with branches")
      }
    },
    async ({ view, machine, branch, merged_only }) => {
      const scans = await scanWorktreesAsync(root);
      const ledger = workspaceLedgerView(store, root, { scans });
      if (process.env.HUNCH_WORKSPACE_REFRESH !== "0" && snapshotHasHome(store, root)) {
        try {
          recordWorkspaceSnapshot(store, root, { live: ledger.live });
        } catch {
        }
      }
      const opts = { staleAfterDays: ledger.config.stale_after_days };
      if (view === "branches") {
        let rows2 = branchRows(ledger.records, opts);
        if (machine) rows2 = rows2.filter((r) => r.machines.includes(machine));
        if (branch) rows2 = rows2.filter((r) => r.name === branch);
        if (merged_only) rows2 = rows2.filter((r) => r.merged.status === "merged");
        const text2 = rows2.length ? renderBranchTable(ledger, rows2) : `No branches match${workspaceFilterNote({ machine, branch, merged_only })}.

${renderBranchTable(ledger, rows2)}`;
        return { content: [{ type: "text", text: text2 }], structuredContent: { machine: ledger.machine.label, branches: rows2 } };
      }
      const inventory = { ...ledger, local: localWorktreeChanges(root, { scans }) };
      let rows = worktreeRows(ledger.records, opts);
      if (machine) rows = rows.filter((r) => r.machine === machine);
      if (branch) rows = rows.filter((r) => r.branch === branch);
      const text = rows.length ? renderWorktreeTable(inventory, rows) : `No worktrees match${workspaceFilterNote({ machine, branch })}.

${renderWorktreeTable(inventory, rows)}`;
      return { content: [{ type: "text", text }], structuredContent: { machine: ledger.machine.label, worktrees: rows, local_changes: localChangeRows(inventory.local), same_branch: inventory.local?.sameBranch ?? [] } };
    }
  );
  server.registerTool(
    "hunch_escalations",
    {
      title: "Questions for the user",
      description: "What only the human can decide: conflicting decisions, one whose reason no longer holds, a waiting repair or policy. ASK THE USER before acting; silence is never approval.",
      inputSchema: {}
    },
    async () => {
      const told = store.told(store.inUseRecs("decisions"));
      const items = pendingEscalations(told);
      items.push(...premiseEscalations(told, { now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync4(join5(root, p)) }));
      items.push(...editConflictEscalations([...store.inUseRecs("decisions"), ...store.inUseRecs("constraints"), ...store.inUseRecs("bugs"), ...store.inUseRecs("findings")]));
      const repairQueue = readActivePendingRepairs(root);
      items.push(...commitRepairEscalations(repairQueue, store.inUseRecs("decisions"), store.recs("decisions"), withheldRewrites(root, repairQueue)));
      try {
        items.push(...policyEscalations(new ConstitutionService(store, root).list({ publicOnly: true }).map((p) => ({ ...p, last_action: p.audit.at(-1)?.action ?? null }))));
      } catch {
      }
      if (!items.length) return ok("\u2713 Nothing needs a human decision \u2014 memory is auto-trusted and self-consistent.");
      const L = [escalationHeadline(items, "mcp"), ""];
      for (const e of items) {
        L.push(`${e.actionable === false ? "\xB7" : "\u2696"} ${e.question}`);
        L.push(`   ${e.detail}`);
        L.push(`   \u2192 ${e.resolution}`, "");
      }
      return ok(L.join("\n"));
    }
  );
  server.registerTool(
    "hunch_hld",
    {
      title: "Import a high-level design",
      description: "Import a design (Markdown with Mermaid, .mmd, draw.io) and close its gaps with the human, ONE question at a time: import returns the protocol and first question, next the next one, answer records the HUMAN's answer (never your guess), status lists drafts. Only a human approves: `hunch hld-approve <file>`.",
      inputSchema: {
        action: external_exports.enum(["import", "next", "answer", "status"]),
        file: external_exports.string().max(1024).optional().describe("repo-relative; required except for status"),
        question_id: external_exports.string().regex(/^q_[a-f0-9]{8}$/).optional().describe("for answer"),
        answer: external_exports.string().max(4e3).optional().describe("in the human's words"),
        skip: external_exports.boolean().optional().describe("only when the human says to skip"),
        cwd: cwdHintField
      }
    },
    async ({ action, file, question_id, answer, skip }) => {
      try {
        const source = file ? canonicalSource(root, repoRelativeTarget(file, root)) : null;
        const { dir: overlay, own } = source ? designHome(store, root, source) : { dir: store.memoryOverlayDir, own: false };
        const kept = own ? `${KEPT_NOTE}
` : "";
        const save = (d) => {
          writeDraft(root, d, overlay);
          if (overlay && !own) flushCapture(store, hunchPaths(root).hunch, true, "hunch: design answers");
        };
        if (action === "status" && !file) {
          const drafts = allDesigns(store, root);
          if (!drafts.length) return ok('No HLD drafts. Import one with hunch_hld(action:"import", file).');
          return ok(drafts.map(({ draft: d, home: home2 }) => `${d.source} [${approvalState(root, d, home2) === "unverified" ? "approval unverified" : approvalState(root, d, home2)}] ${openCount(d)}/${d.questions.length} open`).join("\n"));
        }
        if (!source) return invalid("give file: a repo-relative HLD file outside .hunch/");
        if (action === "import") {
          const block2 = reimportBlock(root, source, readDraft(root, source, overlay));
          if (block2) return refused(block2.message);
          const { draft: draft2, carried, parsed } = importHld(root, source, overlay ? store.recs("components") : store.json.loadAll("components"), { overlay });
          save(draft2);
          const unread = parsed.warnings.length ? `Diagram lines Hunch could not read (tell the human):
${parsed.warnings.map((w) => `- ${w}`).join("\n")}

` : "";
          return ok(`${kept.trimStart()}${unread}${carried ? `${carried} earlier answer(s) carried over.
` : ""}${grillingProtocol(draft2)}`);
        }
        if (action === "answer") {
          if (!question_id) return invalid("answer needs question_id");
          if (!skip && !answer?.trim()) return invalid("answer needs the human's answer text, or skip:true when the human chose to skip");
        }
        const draft = readDraft(root, source, overlay);
        if (!draft) return invalid(`no draft for ${source}; call hunch_hld(action:"import", file:"${source}") first`);
        if (action === "next" || action === "status") return ok(grillingProtocol(draft, approvalState(root, draft, overlay)));
        if (!question_id) return invalid("answer needs question_id");
        const block = reimportBlock(root, source, draft);
        if (block) return refused(`${block.message} Answers cannot be recorded.`);
        if (sourceSha(root, source) !== draft.source_sha256) return refused(`${source} changed since it was imported; re-import it first (hunch_hld action:"import").`);
        const next = answerQuestion(draft, question_id, { text: answer, skip: !!skip, via: "agent" });
        save(next);
        return ok(`Recorded ${question_id}.${kept}

${grillingProtocol(next)}`);
      } catch (e) {
        const message = e.message;
        return /approved, locked|approved and locked/.test(message) ? refused(message) : invalid(message);
      }
    }
  );
  server.registerTool(
    "hunch_review_imported_adr",
    {
      title: "Apply the human's imported-ADR answer",
      description: "Use ONLY after the human answers, in this conversation, the imported-ADR question `hunch review` prints. Never infer approval from silence, an earlier sign-off or the ADR's own status. approve makes it human-confirmed; decline keeps it advisory.",
      inputSchema: {
        decision_id: external_exports.string().regex(/^dec_[A-Za-z0-9_-]+$/),
        expected_source_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/),
        expected_review_hash: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/).describe("Both hashes: as printed with the question."),
        disposition: external_exports.enum(["approve", "decline"]),
        reviewed_by: external_exports.string().min(1).max(128).optional().describe("Reviewer label; default human:interactive-chat."),
        cwd: cwdHintField
      }
    },
    async ({ decision_id, expected_source_hash, expected_review_hash, disposition, reviewed_by }) => {
      try {
        const find = () => store.advisoryRecs("decisions").find((candidate) => candidate.id === decision_id);
        let decision = find();
        if (!decision) {
          const abstention = confirmSharedRecord(`imported ADR ${decision_id}`);
          if (abstention) return err(abstention);
          decision = find();
        }
        if (!decision) return invalid(`Imported ADR ${decision_id} is not present in the current advisory memory home.`);
        {
          const confirmation = await askHumanToConfirm(server, [
            disposition === "approve" ? "Hunch: an agent reports that you approved this imported ADR as your decision. Confirm only if YOU approve it." : "Hunch: an agent reports that you declined this imported ADR. Confirm only if YOU decline it.",
            "",
            `Title: ${clipForPrompt(decision.title, 200)}`,
            `Decision: ${clipForPrompt(decision.decision || "(none)")}`,
            `Source hash: ${expected_source_hash}`,
            "",
            disposition === "approve" ? "Confirmed, it carries your authority (human_confirmed). Unconfirmed, it stays advisory." : "Confirmed, the decline is recorded and the ADR stays advisory. Unconfirmed, nothing is written."
          ].join("\n"), notTheirs(store, [decision_id]));
          if (confirmation !== "confirmed") {
            return refused(
              `Not ${disposition === "approve" ? "approved" : "declined"}: ${unconfirmedReason(confirmation)}, so ${decision_id} stays advisory and nothing was written. ` + (disposition === "decline" ? `The human declines it by running: hunch review --decline-import ${decision_id} --expected-source-hash ${expected_source_hash} --expected-review-hash ${expected_review_hash} --reviewed-by <you>` : `The human approves it by running: hunch review --approve-import ${decision_id} --expected-source-hash ${expected_source_hash} --expected-review-hash ${expected_review_hash} --reviewed-by <you>`)
            );
          }
        }
        const reviewed = applyImportedAdrReview(decision, {
          disposition,
          expectedSourceHash: expected_source_hash,
          expectedReviewHash: expected_review_hash,
          reviewer: reviewed_by ?? "human:interactive-chat"
        });
        const home2 = store.captureHome(false, "decisions");
        signingAs(signerName(root), () => store.putCapture("decisions", reviewed, home2 === "private"));
        store.reindexIfMoved();
        if (home2 === "public" && !store.autoCommit && !inNextCommitMode(hunchPaths(root).hunch)) refreshExistingGrounding(root, store);
        const flush = flushCapture(store, hunchPaths(root).hunch, home2 === "private", `hunch: ${disposition} imported ADR ${decision_id}`, startupTeamRoute ?? void 0, void 0, "decisions");
        const remaining = pendingImportedAdrReviews(store.advisoryRecs("decisions"));
        const outcome = disposition === "approve" ? `${decision_id} is now human-confirmed authority for ${expected_source_hash}.` : `${decision_id} was reviewed for ${expected_source_hash} and remains advisory.`;
        const next = remaining.length ? ` ${remaining.length} imported live ADR(s) work as unsigned advice (hunch signoff --all).` : " No imported ADR review questions remain.";
        return ok(`\u2713 ${outcome}${flushNote(flush, home2, store, root)}${next}${groundingSkipNote(root)}`);
      } catch (error) {
        return err(`Could not apply the imported-ADR answer: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  );
  server.registerTool(
    "hunch_wiki_status",
    {
      title: "Freshness of the generated wiki (public home)",
      description: "Which generated wiki pages are fresh vs stale (graph moved, source doc changed, hand-edited), plus the specs ledger's doc grades. Call before trusting wiki pages or when deciding whether `hunch wiki --heal` is needed. Public home only \u2014 the private overlay wiki is a local concern.",
      inputSchema: {}
    },
    async () => {
      const home2 = publicHome(root);
      if (!readWikiManifestAt(home2.manifestPath)) return ok("No wiki adopted in this repo (no wiki manifest). Generate one with `hunch wiki`.");
      const s = wikiStatus(store, home2, root);
      const stale = [
        ...s.entries.filter((e) => e.state !== "fresh").map((e) => `${e.page} \u2014 ${e.reason || e.state}`),
        ...s.specs.state !== "fresh" ? [`${s.specs.page} \u2014 doc grade snapshot moved`] : [],
        ...s.now.state !== "fresh" ? [`${s.now.page} \u2014 activity/roadmap moved`] : [],
        ...s.index.state !== "fresh" ? [`${s.index.page} \u2014 index inputs moved`] : [],
        ...s.adoptions.filter((a) => a.state !== "fresh").map((a) => `${a.page} \u2014 adopted copy of ${a.doc.rel} (${a.state})`)
      ];
      const grades = { grounded: s.docs.filter((d) => d.status === "grounded").length, stale: s.docs.filter((d) => d.status === "stale").length, unverified: s.docs.filter((d) => d.status === "unverified").length };
      const head = `Wiki "${home2.dir}/": ${s.entries.length} component page(s), ${s.adoptions.length} adopted doc(s). Docs graded: ${grades.grounded} grounded / ${grades.stale} stale / ${grades.unverified} unverified.`;
      if (!stale.length && !s.orphans.length && !s.adoptionOrphans.length) return ok(`${head}
\u2713 Everything fresh.`);
      const orphans = [...s.orphans, ...s.adoptionOrphans].map((p) => `${p} \u2014 orphaned (heal removes it)`);
      return ok(`${head}
${[...stale, ...orphans].map((l) => `\xB7 ${l}`).join("\n")}
Heal: \`hunch wiki --heal\`.`);
    }
  );
  server.registerTool(
    "hunch_timeline",
    {
      title: "The decision history for a file/symbol",
      description: "Time-travel: the decisions touching a file/symbol over time \u2014 what was believed, its valid-time window, and what superseded it. Use to understand how (and why) the design changed, and to avoid re-introducing a deliberately-retired approach.",
      inputSchema: { target: external_exports.string().describe("A file path or symbol name."), page: external_exports.number().int().min(1).optional().describe("Next page of a long list (default 1).") }
    },
    async ({ target, page = 1 }) => {
      const all = store.timeline(target);
      const tl = all.slice((page - 1) * TIMELINE_CAP, page * TIMELINE_CAP);
      if (all.length && !tl.length) return ok(`Nothing more: the timeline of "${target}" has ${Math.ceil(all.length / TIMELINE_CAP)} page(s).`);
      if (!tl.length) return ok(`No decision history for "${target}" yet.`);
      const lines = tl.map((d) => {
        const from = (d.valid_from ?? d.date).slice(0, 10);
        const window = d.valid_to ? `${from} \u2192 ${d.valid_to.slice(0, 10)}` : `${from} \u2192 now`;
        const sup = d.superseded_by ? ` (superseded by ${d.superseded_by})` : "";
        return `  \u2022 ${d.id} [${d.superseded_by ? d.status : standing(d)}] (${window})${sup}
      ${d.title}`;
      });
      return ok(`Decision timeline for "${target}" (newest first):
${lines.join("\n")}${all.length > page * TIMELINE_CAP ? `
  \u2026(+${all.length - page * TIMELINE_CAP} older: hunch_why(${JSON.stringify(target)}, view: "timeline", page: ${page + 1}))` : ""}`);
    }
  );
  server.registerTool(
    "hunch_capture_decision",
    {
      title: "Interview for a decision",
      description: "Interview the user about a decision ('/capture', 'grill me'); writes nothing. Then hunch_record_decision with the token, NOT a human signature. Not for corrections (hunch_record_correction).",
      inputSchema: {
        topic: external_exports.string().optional().describe("confirm it with the human"),
        seed: external_exports.string().optional(),
        deciding: external_exports.boolean().optional().describe("not chosen yet: attack the candidates first")
      }
    },
    async ({ topic, seed, deciding }) => {
      const token = issueCaptureToken2();
      return ok(`${grillingProtocol2(topic, token, !!deciding)}${seed ? `

Seed: ${seed}` : ""}`);
    }
  );
  server.registerTool(
    "hunch_current_decision",
    {
      title: "Current decision for a topic",
      description: "Decision-grounding: return the single CURRENT (accepted, non-superseded) decision anchored to a topic \u2014 the authoritative answer a doc or diff is checked against, plus what it rejected. A shared-store miss is confirmed against fresh team memory before Hunch says the topic has no current decision. If freshness is unavailable, or a topic has an unresolved collision (>1 live), it injects nothing (fail-safe).",
      inputSchema: { topic: external_exports.string().describe("the decision anchor, e.g. 'auth-transport'") }
    },
    async ({ topic }) => {
      let decs = store.told(store.allRecs("decisions"));
      let live = liveForTopic(decs, topic);
      if (live.length === 0 && store.mode === "shared" && store.privateDir) {
        const abstention = confirmSharedMiss(`topic "${topic}" has no current decision`, `topic "${topic}"`);
        if (abstention) return err(abstention);
        decs = store.told(store.allRecs("decisions"));
        live = liveForTopic(decs, topic);
      }
      if (live.length === 0) {
        const waiting2 = decs.filter((d2) => sameTopic(d2.topic, topic) && standingNote(d2.title));
        return ok(`No current decision for topic "${topic}". ${waiting2.length ? `Not in force here: ${waiting2.map((d2) => `${d2.id} ${d2.title}: ${d2.decision}`).join("; ")}` : "(Un-anchored, or never captured.)"}${unreadable(store)}`);
      }
      if (live.length > 1) {
        const list = live.map((d2) => `${d2.id} ("${bareTitle(d2.title)}")`).join(", ");
        return ok(`Topic "${topic}" has an UNRESOLVED collision (${live.length} live decisions): ${list}.
Grounding injects nothing until this is resolved \u2014 supersede one, or split the topic.`);
      }
      const d = live[0];
      const rejected = rejectedForTopic(decs, topic);
      const rej = rejected.length ? `
    rejected: ${rejected.join("; ")}` : "";
      const hist = historyForTopic(decs, topic);
      const chain = hist.length > 1 ? `
    history: ${hist.length} decisions on this topic (current is newest)` : "";
      return ok(`Current decision for "${topic}": ${d.id} \u2014 "${d.title}" (${d.status}).
    ${d.decision}${rej}${chain}${provLine(d)}`);
    }
  );
  server.registerTool(
    "hunch_record_decision",
    {
      title: "Record a decision",
      description: "Save a decision the human makes or confirms; commits bring routine ones. Not for a rule (hunch_record_correction) or an observation (hunch_record_finding).",
      inputSchema: saveInput({
        decision: external_exports.object({
          title: external_exports.string(),
          context: external_exports.string().optional(),
          decision: external_exports.string().optional().describe("name any other repo it binds"),
          english: external_exports.string().optional().describe("if the rest isn't"),
          consequences: external_exports.array(external_exports.string()).optional(),
          alternatives_rejected: external_exports.array(external_exports.string()).optional(),
          comeback: external_exports.array(external_exports.string()).optional().describe('per rejected alternative, same order: what in code or config would bring it back, "" if nothing. Packages anywhere (npm: pypi: go: composer: gem: crate: maven: nuget: image: action: tf: chart:), e.g. "npm:moment npm:moment-timezone"; code in a folder, as wide as the decision: "symbol:localStorage in src", "pattern:^export default in src/ui"'),
          related_files: external_exports.array(external_exports.string()).optional(),
          related_components: external_exports.array(external_exports.string()).optional(),
          topic: external_exports.string().optional().describe("one live decision each"),
          // FLAT, matching PremiseSchema exactly. A nested { check: {...} } shape is
          // silently STRIPPED by Zod, leaving a claim-only premise — and a claim-only
          // premise is "documented only (no check attached)", which ALWAYS HOLDS. An
          // agent following a wrong schema would record a premise that can never fire:
          // the exact fail-open this feature exists to prevent. Keep in lockstep with
          // PremiseSchema in src/core/types.ts.
          premises: external_exports.array(external_exports.object({
            claim: external_exports.string().min(1),
            path_absent: external_exports.string().optional().describe("must NOT exist; needs under"),
            under: external_exports.string().optional().describe("its existing ancestor"),
            path_exists: external_exports.string().optional().describe("must exist"),
            review_by: external_exports.string().optional().describe("ISO date"),
            attested: external_exports.string().optional().describe("ISO date")
          })).optional().describe("checkable reasons, one check each; omit to keep existing ones"),
          status: external_exports.enum(["proposed", "accepted", "rejected", "superseded"]).optional(),
          commit: external_exports.string().optional(),
          supersedes: external_exports.string().optional().describe("id it replaces"),
          settles: external_exports.string().optional().describe("tht_* it decides"),
          private: external_exports.boolean().optional()
        }),
        capture_token: external_exports.string().optional(),
        private: external_exports.boolean().optional(),
        task_id: saveTaskIdField,
        cwd: cwdHintField
      })
    },
    async ({ decision, capture_token, private: besides, task_id }) => {
      if (besides) decision = { ...decision, private: true };
      try {
        if (!decision.title.trim()) return invalid("title is required.");
        const misroute = misrouteGuard(root, `"${decision.title.slice(0, 60)}"`, guardEvidence(root, decision.related_files ?? []));
        if (misroute) return misroute;
        const resolved = decision.commit ? revParse(decision.commit, root) : null;
        const fullSha = resolved && /^[0-9a-f]{40}$/.test(resolved) ? resolved : null;
        const seed = fullSha ?? `manual:${decision.title}`;
        const privacy = store.privacy(decision.private);
        const home2 = store.captureHome(privacy, "decisions");
        const onRecord = (at) => home2 === "private" ? store.getPrivateRec("decisions", at) : store.json.get("decisions", at);
        let id = decisionId(seed);
        let existing = onRecord(id);
        let earlier;
        const between = decision.supersedes && existing ? [id, decision.supersedes] : [];
        if (existing && between.length && replacedInCircle(store.peerRecs("decisions", privacy)).some((all) => between.every((x) => all.some((d) => d.id === x)))) existing = reopened(existing);
        const reopens = decision.status !== "superseded" && decision.status !== "rejected";
        for (let again = 2; (reopens || decision.status === "rejected") && existing && (existing.superseded_by || existing.valid_to); again++) {
          const next = decisionId(`${seed}:again:${again}`), there = onRecord(next);
          if (!reopens && !there) break;
          earlier = existing;
          id = next;
          existing = there;
        }
        if (!decision.status && !existing && earlier?.status === "rejected" && earlier.title === decision.title) {
          return refused(`"${clipForPrompt(earlier.title, 120)}" (${earlier.id}) was discarded${discardReason(earlier)}. Nothing was written. If the user decides it after all, record it again with status "accepted"; to add to the rejection, with status "rejected".`);
        }
        const prior = existing ?? earlier;
        if (decision.supersedes === id) decision = { ...decision, supersedes: void 0 };
        if (decision.supersedes && !store.getRec("decisions", decision.supersedes)) {
          const abstention = confirmSharedRecord(decision.supersedes);
          if (abstention) return err(abstention);
          if (!store.getRec("decisions", decision.supersedes)) {
            return refused(`supersedes "${decision.supersedes}" is no decision on record, so nothing was written. Pass the id of the decision this replaces, or leave supersedes out.`);
          }
        }
        const sameHumanIdentity = existing?.topic && decision.topic ? sameTopic(decision.topic, existing.topic) : existing?.title === decision.title;
        const curated = ["human_confirmed", "agent_recorded"].some((t) => existing?.provenance.source.split("+").includes(t));
        const gated = consumeCaptureToken2(capture_token);
        const existingTiers = existing?.provenance.source.split("+") ?? [];
        const existingIsHuman = existingTiers.includes("human_confirmed");
        const status = decision.status ?? (existing && sameHumanIdentity && (curated || existing.status === "rejected") ? existing.status : "accepted");
        const slotConflict = curated && !sameHumanIdentity;
        const slotRefusal = () => refused(
          `Decision id ${id} already identifies a different curated decision: "${existing.title}"${existing.topic ? ` (topic "${existing.topic}")` : ""}. Refusing to overwrite it with "${decision.title}"${decision.topic ? ` (topic "${decision.topic}")` : ""}. Record the additional decision without commit, or reuse the incumbent topic/title when refining the same decision.`
        );
        if (slotConflict && (existingIsHuman || !gated)) return slotRefusal();
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const rec = {
          id,
          title: decision.title,
          // One topic keeps the spelling it was first recorded with.
          topic: (sameTopic(decision.topic, prior?.topic) ? prior.topic : decision.topic?.trim() || prior?.topic) ?? null,
          status,
          context: decision.context ?? (earlier ? earlier.context.replace(DISCARDED, "").trim() : prior?.context) ?? "",
          decision: decision.decision ?? prior?.decision ?? "",
          // The English line of a text that has changed since would find the wrong thing.
          .../* @__PURE__ */ ((english) => english ? { english } : {})(decision.english?.trim() || (decision.title === prior?.title && (decision.decision ?? prior?.decision) === prior?.decision ? prior?.english : void 0)),
          consequences: decision.consequences ?? prior?.consequences ?? [],
          alternatives_rejected: decision.alternatives_rejected ?? prior?.alternatives_rejected ?? [],
          rejected_tripwires: existing?.rejected_tripwires ?? [],
          // preserve confirmed tripwires across re-record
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
          // One that was in force and is then turned down has ended.
          valid_to: existing?.valid_to ?? (existing?.status === "accepted" && status === "rejected" ? now : null),
          source_session: existing?.source_session ?? currentRunContext().session_id,
          source_run: existing?.source_run ?? currentRunContext().run_id,
          retired: existing?.retired ?? { symbols: [], deps: [] },
          ...existing?.conformance ? { conformance: existing.conformance } : {},
          ...existing?.visibility ? { visibility: existing.visibility } : {},
          provenance: { source: "agent_recorded", confidence: 0.75, evidence: [.../* @__PURE__ */ new Set([
            ...decision.related_files ? repoFiles(decision.related_files, root) : (existing?.provenance.evidence ?? []).map(toPosixTarget),
            // Where it was made: on a code branch it isn't the team's until that is merged.
            ...existing ? existing.provenance.evidence.filter((e) => /^(?:unmerged|work|dropped|landed):/.test(e)) : unmergedTag(root, checkedOutBranch(root))
          ])] },
          date: now
        };
        const given = givenTripwires(decision.comeback, rec);
        rec.rejected_tripwires = keptTripwires(existing ?? void 0, given.tripwires, rec.alternatives_rejected);
        const topicTaken = () => {
          if (!rec.topic || rec.status !== "accepted") return null;
          const willClose = decision.supersedes && store.recBeside("decisions", decision.supersedes, home2, privacy) ? decision.supersedes : null;
          const others = captureConflicts(store.told(store.peerRecs("decisions", privacy)), rec.topic, id, willClose);
          if (others.length) {
            const list = others.map((d) => `${d.id} ("${d.title}")`).join(", ");
            if (decision.supersedes && !willClose && store.memoryOverlayDir && home2 === "private" && store.decisionInStore(decision.supersedes, false)) {
              return refused(
                `Topic "${rec.topic}" already has a live decision: ${list}. ${decision.supersedes} is still committed in the code repository, while new records go to the memory kept outside it, so this write can't close it. Ask the user to run \`${migrateCommand(root, store.unified ? "shared" : "private")}\` once: it moves the older records over, and then the same call works.`
              );
            }
            const crossStore = decision.supersedes && !willClose ? ` (note: supersedes:"${decision.supersedes}" is not in the ${home2} store this write lands in, so it can't be closed from here)` : "";
            return refused(
              `Topic "${rec.topic}" already has a live decision: ${list}.${crossStore} Hunch will not create a second current decision for one topic. Resolve it: re-record with supersedes:<id> to replace it (linked, same store), pick a distinct topic to split, or discard this capture.`
            );
          }
          return null;
        };
        const taken = topicTaken();
        if (taken) return taken;
        const signsHere = gated ? signerHere(root) : { may: true, email: null };
        const ownCapture = store.keepsPersonal("decisions", privacy) || home2 === "private" && !store.unified;
        const confirmation = gated ? await askHumanToConfirm(server, [
          "Hunch: an agent is recording this engineering decision on your behalf. Confirm only if YOU made this decision.",
          "",
          `Title: ${clipForPrompt(rec.title, 200)}`,
          ...rec.topic ? [`Topic: ${rec.topic}`] : [],
          `Status: ${rec.status}`,
          `Decision: ${clipForPrompt(rec.decision || "(none)")}`,
          ...rec.alternatives_rejected.length ? [`Rejected: ${clipForPrompt(rec.alternatives_rejected.join("; "))}`] : [],
          "",
          "Confirmed, it carries your authority (human_confirmed). Unconfirmed, it is kept as agent testimony."
        ].join("\n"), ownCapture ? null : signsHere.may ? null : signsHere.why) : null;
        const humanSigned = confirmation === "confirmed";
        if (slotConflict && !humanSigned) return slotRefusal();
        if (existingIsHuman && !humanSigned) {
          if (decisionSubstanceChanged(existing, rec)) {
            return refused(
              `Decision ${id} is human-confirmed and this write changes its content; refusing to keep the human's signature on unconfirmed text, so nothing was written. ` + (typeof confirmation === "object" && confirmation ? `${confirmation.others}: ask them.` : confirmation === "unavailable" ? `This client can't show the user a form, so they answer in chat instead: hunch_signoff(action:"show", id:"${id}") to keep it as it is, action "revise" to reword it.` : "Record the change through hunch_capture_decision (or the human's /capture) so the human confirms it in the client prompt.")
            );
          }
          return ok(`Decision ${id} is human-confirmed and already says this; nothing was written.`);
        }
        const supersededIncumbent = decision.supersedes ? store.allRecs("decisions").find((d) => d.id === decision.supersedes) : void 0;
        if (supersededIncumbent && !humanSigned && supersededIncumbent.provenance.source.split("+").includes("human_confirmed")) {
          return refused(
            `Decision ${supersededIncumbent.id} is human-confirmed; an unconfirmed write cannot supersede it, so nothing was written. ` + (typeof confirmation === "object" && confirmation ? `${confirmation.others}: ask them.` : confirmation === "unavailable" ? `This client can't show the user a form, so they answer in chat instead: put the question with hunch_signoff(action:"plan", plan:[{id:"${supersededIncumbent.id}", answer:"archive", note:"<what replaces it>"}]). Once they said apply, save this one without supersedes.` : "Record the change through hunch_capture_decision (or the human's /capture) so the human confirms it in the client prompt.")
          );
        }
        const tier = humanSigned || existingIsHuman ? "human_confirmed" : "agent_recorded";
        const source = existing && existing.provenance.source.includes("llm_draft") ? `llm_draft+${tier}` : tier;
        rec.provenance = { ...rec.provenance, source, confidence: humanSigned ? 0.95 : 0.75 };
        const signer = humanSigned && signsHere.may ? signsHere.email : null;
        const written = signingAs(signer, () => store.captureExclusively("decisions", privacy, () => {
          const late = topicTaken();
          return late ? { late } : { stored: store.putCapture("decisions", rec, privacy) };
        }));
        if (written.late) return written.late;
        const stored = written.stored;
        const kept = store.isPersonal("decisions", id);
        const observed = observeReportCapture(root, task_id, "decisions", stored, home2, !!existing, kept ? void 0 : home2 === "private" ? store.privateDir ?? void 0 : hunchPaths(root).hunch);
        const superseded = decision.supersedes ? signingAs(signer, () => home2 === "private" ? store.supersedePrivate(decision.supersedes, rec) : store.supersede(decision.supersedes, rec)) : null;
        store.reindexIfMoved();
        const flush = flushCapture(store, hunchPaths(root).hunch, privacy, `hunch: capture ${id}`, startupTeamRoute ?? void 0, observed.observe, "decisions");
        const flushed = flushNote(flush, home2, store, root) + publicHomeNote(home2, store.hasPrivate, rec, hunchPaths(root).hunch) + observed.note;
        let settledNote = "";
        try {
          const settled = settledByDecision(store, root, rec, decision.settles);
          if (settled) settledNote = `

Settles thinking "${settled.thread.question}" (${settled.thought.id}).${keptThinking(settled)}`;
          else {
            const maybe = mayAnswer(store, rec);
            if (maybe.length) settledNote = `

Still open: ${maybe.map((t) => `"${clipForPrompt(t.question, 100)}" (${t.entries[0].id})`).join(" and ")}. If this decides it, record this again with settles: <that id>; otherwise do nothing.`;
          }
        } catch (e) {
          settledNote = `

\u25B3 The decision is saved, but the thinking was not settled: ${e.message}`;
        }
        const confirmCmd = confirmCommand(id, { private: home2 === "private" });
        const captureNote = humanSigned ? " [via capture front door \u2014 confirmed by the human in the client]" : existingIsHuman ? " [the existing human signature on this record is retained]" : gated ? `

\u2139 Interview recorded, but a capture token is not a human signature and ${unconfirmedReason(confirmation)}, so this record stands as agent_recorded TESTIMONY (advisory; it never carries human authority). The human confirms it by running: ${confirmCmd}` : capture_token ? `

\u2139 The capture token could not be verified (server restart or expiry), so this record is stamped agent_recorded. The human confirms it by running: ${confirmCmd}` : `

\u26A0 Recorded WITHOUT a capture interview \u2014 the record stands as agent_recorded TESTIMONY (advisory: it never carries human authority). Harden it NOW in one exchange instead of switching flows: answer the first grilling question directly \u2014 "What alternative did you seriously consider and reject for '${rec.title.slice(0, 60)}', and what breaks if a future session re-introduces it?" \u2014 then fold the answer into alternatives_rejected via a /capture interview (hunch_capture_decision \u2192 hunch_record_decision with the same title, which updates ${id} in place; a new title needs supersedes: ${id}). Human authority needs the human's own confirmation: the client prompt during /capture, or \`${confirmCmd}\`. (A future major version will require a capture token here.)`;
        const quality = gated || capture_token ? qualityNudge(rec) : "";
        const older = mayReplace(rec, kept ? store.told(store.personalRecs("decisions")) : home2 === "private" ? store.recsInHome("decisions", "private") : store.json.loadAll("decisions"));
        const signedOlder = older.some((d) => d.provenance.source.split("+").includes("human_confirmed"));
        const replaceNote = older.length ? `

Does this replace ${older.map((d) => `${d.id} "${clipForPrompt(d.title).slice(0, 100)}"`).join(" or ")}? If so, record it again with supersedes: <that id>${signedOlder ? " after the user agrees (a person signed it)" : ""}, or the next session gets both. If both stand, do nothing.` : "";
        const supNote = (superseded ? ` Superseded ${superseded.id} (window closed at ${rec.valid_from}).` : decision.supersedes ? ` ${decision.supersedes} stays open: it is not in the store this record went to.` : "") + leftOut(decision.related_files, root);
        const echoNote = superseded ? docEchoNote(root, superseded, rec) : "";
        const note = decision.commit && !fullSha ? ` (note: commit "${decision.commit}" could not be resolved \u2014 recorded as a standalone decision, not linked to a commit)` : "";
        const where = kept ? KEPT_NOTE + observed.note : decision.private ? ` [PRIVATE overlay \u2014 not committed to this repo]${flushed}` : home2 === "private" ? ` [${overlayLabel(store)}]${flushed}` : flushed;
        const dest = kept ? "" : destinationNote(destinationRoot(home2, store, root), home2, root);
        const onFile = store.getRec("decisions", id) ?? rec;
        const restsOn = JSON.stringify({ kind: "record", id, record_hash: stateHash(onFile), scope: partitionOf(store) });
        const chainNote = kept ? "" : `

rests_on ref (for a nuryel receipt that implements this decision): ${restsOn}`;
        const statusNote = existing && existing.status !== rec.status ? ` It was ${existing.status}, now ${rec.status}.` : !decision.status && rec.status !== "accepted" ? ` It stays ${rec.status}; pass status "accepted" once the user decides it.` : earlier?.status === "rejected" ? ` ${earlier.id} with this title was discarded${discardReason(earlier)}: tell the user it is saved again.` : "";
        return ok(`Recorded decision ${id}: "${rec.title}" (status ${rec.status}, ${source}).${statusNote}${where}${dest}${supNote}${note}${watchNote(rec, given.problems)}${settledNote}${echoNote}${replaceNote}${chainNote}${captureNote}${quality}${groundingSkipNote(root)}`);
      } catch (e) {
        return err(`Failed to record decision: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_record_correction",
    {
      title: "Record a rule",
      description: "A human corrects you ('never call X here'): save it as a rule for every assistant. Not for a design choice (hunch_record_decision) or a gap (hunch_record_finding).",
      inputSchema: saveInput({
        rule: external_exports.string().describe("in the human's words"),
        english: external_exports.string().optional(),
        scope_hint_file: external_exports.string().optional().describe("file it was about"),
        severity: external_exports.enum(["advisory", "warning", "blocking"]).optional().describe("blocking only for never/must"),
        applies_to_all: external_exports.boolean().optional().describe("truly repo-wide only"),
        type: external_exports.enum(["security", "performance", "correctness", "architecture", "compliance"]).optional(),
        rationale: external_exports.string().optional(),
        source_decision: external_exports.string().optional().describe("id of a decision"),
        private: external_exports.boolean().optional(),
        capture_token: external_exports.string().optional(),
        supersedes: external_exports.array(external_exports.string()).max(16).optional().describe("con_* this REVERSES, once a person agrees"),
        task_id: saveTaskIdField,
        cwd: cwdHintField
      })
    },
    async (input) => {
      try {
        if (!input.rule || !input.rule.trim()) return invalid("rule is required \u2014 state the invariant in plain words.");
        const correctionMisroute = misrouteGuard(
          root,
          `correction "${input.rule.slice(0, 60)}"`,
          input.scope_hint_file ? guardEvidence(root, [input.scope_hint_file]) : []
        );
        if (correctionMisroute) return correctionMisroute;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const knownDeps = knownRepoDeps(root);
        const requested = buildCorrectionConstraint({ ...input, knownDeps, root, vouched: true }, now);
        const privacy = store.privacy(input.private);
        const home2 = store.captureHome(privacy, "constraints");
        if (home2 === "public" && requested.source_decision && !store.json.get("decisions", requested.source_decision)) {
          const location = store.getPrivateRec("decisions", requested.source_decision) ? "exists only in the private overlay" : "does not exist in the public home";
          return refused(`source decision ${requested.source_decision} ${location}; refusing to record public correction ${requested.id}.`);
        }
        const built = buildCorrectionConstraint({ ...input, knownDeps, root, vouched: false }, now);
        const beside = (id) => home2 === "private" ? store.getPrivateRec("constraints", id) : store.json.get("constraints", id);
        if (!beside(built.id)) built.id = sameRule(store.recsInHome("constraints", home2), built.statement)?.id ?? built.id;
        const existing = beside(built.id);
        const runCtx = currentRunContext();
        const rec = {
          ...existing?.status === "draft" ? saidAgain(existing, built, input) : built,
          .../* @__PURE__ */ ((english) => english ? { english } : {})(input.english?.trim() || existing?.english),
          // A retired rule re-recorded by an agent comes back as an unapproved draft, never as live authority.
          status: existing && existing.status !== "retired" ? existing.status : "draft",
          challenge: existing && existing.status !== "retired" ? existing.challenge ?? null : null,
          ...existing && existing.status !== "retired" && existing.retired_from ? { retired_from: existing.retired_from } : {},
          replaces: existing && existing.status !== "retired" ? existing.replaces : void 0,
          ...existing?.status === "retired" ? { valid_to: null } : {},
          source_session: existing?.source_session ?? runCtx.session_id,
          source_run: existing?.source_run ?? runCtx.run_id
        };
        const uncovered = onlyExclusions(rec.scope);
        if (uncovered) return invalid(`scope_hint_file ${uncovered}. Nothing was written.`);
        if (existing && existing.provenance.source.split("+").includes("human_confirmed")) {
          return refused(
            `Constraint ${rec.id} is already human-confirmed; an agent write cannot replace or downgrade it, so nothing was written. A change needs the human, outside the agent channel: ${confirmCommand(rec.id, { private: home2 === "private", severity: requested.severity })}`
          );
        }
        if (existing && existing.status === "active") {
          return refused(
            `Constraint ${rec.id} already exists as an ${existing.status} rule; an agent re-record cannot change its scope, severity or rationale, so nothing was written. If it is wrong, call hunch_challenge on ${rec.id}; a person decides what changes.`
          );
        }
        const toRetire = [];
        const alreadyRetired = [];
        const alreadyChallenged = [];
        const supersedes = new Set(input.supersedes ?? []);
        if (supersedes.size && home2 === "private" && !store.hasPrivate && !store.keepsPersonal("constraints", privacy)) {
          return refused("No private store configured \u2014 set HUNCH_PRIVATE_DIR before a private correction can supersede a rule; nothing was written.");
        }
        for (const target of supersedes) {
          if (target === rec.id) return refused(`supersedes names ${target}, the rule being recorded; nothing was written.`);
          const found = store.recBeside("constraints", target, home2, privacy);
          const elsewhere2 = home2 === "private" ? store.json.get("constraints", target) ?? (store.keepsPersonal("constraints", privacy) ? store.overlayRec("constraints", target) : void 0) : store.getPrivateRec("constraints", target);
          if (!found) {
            return refused(
              `supersedes target ${target} ${elsewhere2 ? `lives in the other memory home, where this ${home2} write cannot retire it` : "does not exist"}; nothing was written.`
            );
          }
          if (elsewhere2 && elsewhere2.status !== "retired") {
            return refused(
              `supersedes target ${target} exists in both memory homes; retiring one copy would leave the other enforced, so nothing was written. The human retires it outside the agent channel: hunch remove ${target}`
            );
          }
          if (found.status === "retired") {
            alreadyRetired.push(target);
            continue;
          }
          if (!isAgentTestimony(found.provenance.source)) {
            const tier = found.provenance.source.split("+").includes("human_confirmed") ? "human-confirmed" : `not agent testimony (${found.provenance.source})`;
            return refused(
              `Constraint ${target} is ${tier}; an agent write cannot retire it, so nothing was written. The human retires it outside the agent channel: hunch remove ${target}`
            );
          }
          toRetire.push(found);
        }
        const stored = store.putCapture("constraints", rec, privacy);
        const gated = consumeCaptureToken2(input.capture_token);
        const kept = store.isPersonal("constraints", rec.id);
        const observed = observeReportCapture(root, input.task_id, "constraints", stored, home2, !!existing, kept ? void 0 : home2 === "private" ? store.privateDir ?? void 0 : hunchPaths(root).hunch);
        const ctxSup = currentRunContext();
        for (const old of toRetire) {
          if (old.challenge) {
            alreadyChallenged.push(old.id);
            continue;
          }
          challengeRule(store, old.id, { reason: `superseded by ${rec.id}`, by_session: ctxSup.session_id, by_run: ctxSup.run_id });
          appendRuleLog(root, { kind: "challenge", at: now, rule_id: old.id, reason: `superseded by ${rec.id}`, session_id: ctxSup.session_id, run_id: ctxSup.run_id });
        }
        store.reindexIfMoved();
        if (home2 === "public" && !store.autoCommit && !inNextCommitMode(hunchPaths(root).hunch)) refreshExistingGrounding(root, store);
        const retiredIds = toRetire.filter((c) => !alreadyChallenged.includes(c.id)).map((c) => c.id).join(", ");
        const flush = flushCapture(store, hunchPaths(root).hunch, privacy, `hunch: capture ${rec.id}${retiredIds ? `, challenge ${retiredIds}` : ""}`, startupTeamRoute ?? void 0, observed.observe, "constraints");
        const flushed = flushNote(flush, home2, store, root) + publicHomeNote(home2, store.hasPrivate, rec, hunchPaths(root).hunch) + observed.note;
        const enforce = rec.severity === "blocking" ? effectiveForbids(rec) ? "blocks an edit that breaks it at strict firmness, and fails a PR whose diff breaks it (CI guard); other edits in its scope go through" : "is shown when its scope is edited; it has no content check, so it can't stop a change by itself" : "flags violating edits and PRs (advisory)";
        const where = kept ? KEPT_NOTE + observed.note : input.private ? ` [PRIVATE overlay \u2014 not committed to this repo]${flushed}` : home2 === "private" ? ` [${overlayLabel(store)}]${flushed}` : flushed;
        const capped = requested.severity !== rec.severity;
        const why = gated ? "Recorded after a capture interview, but a capture token is not a human signature" : "Recorded WITHOUT a capture interview or a human confirmation";
        const tierNote = `

\u26A0 ${rec.status === "draft" ? "This rule is a DRAFT: it warns on matching edits but never blocks until a person approves it. " : ""}${why} \u2014 this rule is agent_recorded TESTIMONY${capped ? ` and was capped from "${requested.severity}" to "${rec.severity}"` : ""}. ${rec.status === "draft" ? "Once approved it is a full rule; until then the pre-edit hook surfaces it as a warning. " : "It IS enforced: the pre-edit hook and CI surface it on every matching edit. "}What it cannot do is DENY an edit \u2014 only a rule a human confirmed outside the agent channel may block. The human confirms it by running: ${confirmCommand(rec.id, { private: home2 === "private", severity: requested.severity })}`;
        const dest = kept ? "" : destinationNote(destinationRoot(home2, store, root), home2, root);
        const retiredNote = (retiredIds ? ` Challenged ${retiredIds} (superseded by ${rec.id}); they stay in force until a person applies the new rule: hunch_signoff(action:"show", id:"${rec.id}") names them in its question, and one answer settles both. In a terminal: hunch replace <old> --with ${rec.id}.` : "") + (alreadyChallenged.length ? ` Already challenged, left as is: ${alreadyChallenged.join(", ")}.` : "") + (alreadyRetired.length ? ` Already retired, left as is: ${alreadyRetired.join(", ")}.` : "");
        const scopes = new Set(rec.scope);
        const sameScope = (kept ? store.personalRecs("constraints") : store.recsInHome("constraints", home2)).filter((c) => c.id !== rec.id && (c.status === "active" || c.status === "draft") && c.scope.some((g) => scopes.has(g)));
        const SAME_SCOPE_SHOWN = 8;
        const sameScopeNote = sameScope.length ? `

Same scope: ${sameScope.length} other rule(s) on ${rec.scope.join(", ")}: ` + sameScope.slice(0, SAME_SCOPE_SHOWN).map((c) => `${c.id} ("${c.statement.slice(0, 80)}")`).join("; ") + (sameScope.length > SAME_SCOPE_SHOWN ? `; +${sameScope.length - SAME_SCOPE_SHOWN} more` : "") + `. If this correction REVERSES one, re-record it with supersedes:["<id>"] so a person is asked to replace the reversed rule instead of both being served.` : "";
        if (existing?.status === "retired") {
          return ok(`Recorded ${rec.id} as a draft; a person approves it with \`hunch review --confirm ${rec.id}\`.${where}${dest}${retiredNote}${tierNote}${sameScopeNote}${groundingSkipNote(root)}`);
        }
        const keptReason = existing && input.rationale && rec.rationale !== input.rationale ? ` Its first reason is kept: "${clipForPrompt(rec.rationale).slice(0, 200)}".` : "";
        return ok(`${existing ? "Updated" : "Recorded"} ${rec.severity} constraint ${rec.id}: "${rec.statement}" (scope: ${rec.scope.join(", ")}).${keptReason}${where}${dest}${retiredNote} It now ${enforce}.${tierNote}${sameScopeNote}${groundingSkipNote(root)}`);
      } catch (e) {
        return err(`Failed to record correction: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_challenge",
    {
      title: "Challenge a wrong rule",
      description: "Dispute a rule that is wrong or blocks legitimate work. It holds until a person decides.",
      inputSchema: {
        rule_id: external_exports.string().min(1).describe("con_*"),
        reason: external_exports.string().min(1).describe("no prompts, transcripts or code")
      }
    },
    async ({ rule_id, reason }) => {
      try {
        const ctx = currentRunContext();
        if (store.workingPrivately && !store.isPersonal("constraints", rule_id)) return refused("this clone is working privately, and a challenge on a shared rule is seen by everyone. Nothing was written. Tell the user what is wrong with the rule.");
        const c = challengeRule(store, rule_id, { reason, by_session: ctx.session_id, by_run: ctx.run_id });
        appendRuleLog(root, { kind: "challenge", at: (/* @__PURE__ */ new Date()).toISOString(), rule_id, reason, session_id: ctx.session_id, run_id: ctx.run_id });
        store.reindexIfMoved();
        flushCapture(store, hunchPaths(root).hunch, !!store.getPrivateRec("constraints", c.id), `hunch: challenge ${c.id}`, startupTeamRoute ?? void 0, void 0, "constraints");
        return ok(`Challenge recorded on ${c.id}. The rule stays enforced until a person clears it (a person runs: hunch challenge clear ${c.id} --reason "<why>").${groundingSkipNote(root)}`);
      } catch (e) {
        const m = e.message;
        return /reason/.test(m) ? err(`Invalid: ${m}`) : refused(m);
      }
    }
  );
  const PRIVATE_NOTE = "- This is the user's private memory: keep its text out of commits, PRs and public files.";
  server.registerTool(
    "hunch_signoff",
    {
      title: "Manage memory with the user",
      description: "When the user wants to approve, reword, retire, mark stale or bring back memory. The user answers in their own message or menu; NEVER answer for them. Never stop other work to ask.",
      inputSchema: {
        action: external_exports.enum(["next", "show", "revise", "ask", "list", "plan"]).default("next").describe("list: waiting, or about; revise: propose a redraft; plan: several; ask: form if chat answers aren't read"),
        id: external_exports.string().optional(),
        about: external_exports.string().optional().describe("words to list by"),
        plan: external_exports.array(external_exports.object({ id: external_exports.string(), answer: external_exports.enum(["apply", "discard", "archive"]), note: external_exports.string().optional() })).optional().describe("apply takes the latest redraft, reopens a closed one"),
        skip: external_exports.array(external_exports.string()).optional(),
        optional: external_exports.boolean().optional().describe("advisory too"),
        revision: external_exports.object({
          title: external_exports.string().optional(),
          text: external_exports.string().optional(),
          context: external_exports.string().optional(),
          rationale: external_exports.string().optional(),
          scope: external_exports.array(external_exports.string()).optional(),
          severity: external_exports.enum(["advisory", "warning", "blocking"]).optional(),
          forbids: external_exports.object({ deps: external_exports.array(external_exports.string()).optional(), symbols: external_exports.array(external_exports.string()).optional(), patterns: external_exports.array(external_exports.string()).optional() }).optional().describe("what breaks it; else it only warns")
        }).optional(),
        cwd: cwdHintField
      }
    },
    async ({ action, id, skip, optional, revision, about, plan }) => {
      try {
        if (about !== void 0 && action !== "list") return invalid('about goes with action "list"');
        if (plan && action !== "plan") return invalid('a plan goes with action "plan"');
        const unknown = [...id ? [id] : [], ...(plan ?? []).map((step) => step.id)].find((wanted) => !store.getRec(wanted.startsWith("con_") ? "constraints" : "decisions", wanted));
        if (unknown) {
          const abstention = confirmSharedRecord(`record ${unknown}`);
          if (abstention) return err(abstention);
        }
        if (action === "plan") {
          if (!plan) return invalid("plan needs its steps");
          const laid = openPlan(store, root, plan.map(({ id: step, answer, note }) => ({ id: step, verdict: answer, ...note ? { note } : {} })));
          if (!laid.ok) return refused(laid.reason);
          return ok([
            laid.value.brief,
            "",
            "How to run this:",
            ...plan.some((step) => isPrivateRecord(store, step.id)) ? [PRIVATE_NOTE] : [],
            "- Show the user every step above in plain words, with your honest view on any you doubt. Nothing is written yet.",
            `- End your message with exactly this line, or their answer won't count: ${planLine(laid.value.hash)}`,
            `- To read it aloud, say this in their language: ${laid.value.aloud}`,
            `- They can say apply, "apply except <id>", or change and what they want. Everyday words work for decisions and reminders ("keep the first, drop the second"); a blocking rule is then asked once more. A menu works too if the question contains "plan (${askCode(laid.value.hash)})" and the options are exactly Apply, Change. Hunch tells you what it recorded; if no such line comes back, nothing was recorded: say so and ask again.`
          ].join("\n"));
        }
        if (action === "list" && about !== void 0) {
          const rows = findMemory(store, about);
          return ok(rows.length ? [
            `${rows.length} record(s) about "${clipForPrompt(about, 80)}"${rows.length > 30 ? ", best 30" : ""}:`,
            ...rows.slice(0, 30).map((r) => `- ${r.id} (${r.state}): ${clipForPrompt(r.text, 160)}`)
          ].join("\n") : `No rule or decision mentions "${clipForPrompt(about, 80)}".`);
        }
        if (action === "list") {
          const waiting2 = pendingSignoffs(store);
          const row = (i) => `- ${i.record.id} (${i.reason}${isPrivateRecord(store, i.record.id) ? ", private" : ""}): ${clipForPrompt(waiting2.title(i), 160)}`;
          return ok([
            waiting2.needed.length ? `${waiting2.needed.length} waiting for the user:` : "Nothing needs the user's sign-off.",
            ...waiting2.needed.slice(0, 40).map(row),
            ...waiting2.optional.length ? [`${waiting2.optional.length} other record(s) only inform or remind; signing them is optional (optional: true).`] : [],
            ...optional ? waiting2.optional.slice(0, 40).map(row) : [],
            ...waiting2.elsewhere ? [`${waiting2.elsewhere.items.length} more for ${waiting2.elsewhere.who} to sign, not for this user: don't ask them.`] : []
          ].join("\n"));
        }
        if (action !== "next" && !id) return invalid(`${action} needs an id`);
        if (action === "revise" && !revision) return invalid("revise needs a revision");
        if (action !== "revise" && revision) return invalid('a revision goes with action "revise"');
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
              note: { type: "string", title: "Why, or what to change (optional)" }
            },
            required: ["answer"]
          } }, { timeout: 10 * 60 * 1e3 });
          const answer = reply.action === "accept" && typeof reply.content?.answer === "string" ? parseAnswer(reply.content.answer) : null;
          if (!answer) return ok(`The user didn't answer. ${rid} keeps waiting; go on with other work.`);
          const note = typeof reply.content?.note === "string" ? reply.content.note.trim() : "";
          const done = settleSignoff(store, root, rid, { ...answer, ...note ? { note } : {} }, hash);
          return done.ok ? ok(`${done.value.changed ? "Recorded: " : ""}${done.value.line}.${done.value.detail ?? ""}${done.value.note ? ` Their words: "${done.value.note}". Redraft it with action "revise".` : ""}${groundingSkipNote(root)}`) : refused(done.reason);
        }
        return ok([
          brief,
          "",
          "How to run this:",
          "- Check it against the code first. Then tell the user in plain words what it says, why it exists, what it affects and what applying it does. Give your honest view and the best argument against it.",
          "- Ask one question at a time and discuss it as long as they want. Never answer for them; silence is not an answer.",
          `- End each message about it with exactly this line, or their answer won't count: ${askLine(rid, hash)} They reply with that word in chat${item.kind === "constraint" ? ' ("apply as warning" sets the strength)' : ""}. A menu works too if the question contains "${rid} (${askCode(hash)})" and the options are exactly Apply, Discard, Change, Archive.`,
          '- Hunch reads their reply and tells you what it recorded. If a clear reply brings no such line, use action "ask".',
          ...isPrivateRecord(store, rid) ? [PRIVATE_NOTE] : [],
          '- To change it, use action "revise", show the whole new version and ask again with its new line.'
        ].join("\n"));
      } catch (e) {
        return err(`Sign-off failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  );
  const keptThinking = (r) => {
    store.reindexIfMoved();
    const flush = flushCapture(store, hunchPaths(root).hunch, r.isPrivate, `hunch: capture ${r.thought.id}`, startupTeamRoute ?? void 0, void 0, "thoughts");
    const where = store.isPersonal("thoughts", r.thought.id) ? KEPT_NOTE.trim() : r.isPrivate ? "[PRIVATE overlay: not in this repository]" : store.unified ? "[SHARED store: your team sees it]" : r.home === "private" ? "[memory overlay: not in this repository]" : "[in this repository's own .hunch/: whoever can read the repository can read it once you push]";
    return ` ${where}${flushNote(flush, r.home, store, root)}${publicHomeNote(r.home, store.hasPrivate, r.thought, hunchPaths(root).hunch)}`;
  };
  const saveThinking = (t) => {
    const misroute = misrouteGuard(root, `thinking "${t.question.slice(0, 60)}"`, guardEvidence(root, t.files ?? []));
    if (misroute) return misroute;
    if (t.settled_by && !store.allRecs("decisions").some((d) => d.id === t.settled_by)) {
      return invalid(`no decision ${t.settled_by}; nothing was written.`);
    }
    let r;
    try {
      r = t.settled_by ? settleThought(store, root, t.question, t.settled_by) : recordThought(store, root, t, store.privacy(t.private));
    } catch (e) {
      return refused(e.message);
    }
    return ok(`${r.existed ? "Updated" : "Saved"} thinking ${r.thought.id}${r.thought.who ? ` as ${r.thought.who}` : ""}.${keptThinking(r)}

${threadText(r.thread, Date.now())}`);
  };
  server.registerTool(
    "hunch_record_finding",
    {
      title: "Record a finding",
      description: "Save something observed: a gap, a measurement, an incident. Shown when its files are edited, never blocks. SAME title updates it. Not for a rule (hunch_record_correction) or a choice (hunch_record_decision).",
      inputSchema: saveInput({
        finding: external_exports.object({
          title: external_exports.string(),
          observation: external_exports.string(),
          evidence: external_exports.array(external_exports.string()).optional(),
          method: external_exports.string().optional().describe("rb_* to re-run it"),
          severity: external_exports.enum(["low", "medium", "high", "critical"]).optional(),
          triage: external_exports.enum(["open", "accepted-risk", "scheduled", "resolved", "stale"]).optional(),
          affected_files: external_exports.array(external_exports.string()).optional(),
          affected_symbols: external_exports.array(external_exports.string()).optional(),
          violates_constraint: external_exports.string().optional().describe("con_*"),
          spawned_decision: external_exports.string().optional().describe("dec_*"),
          resolved_commit: external_exports.string().optional(),
          private: external_exports.boolean().optional()
        }).optional(),
        thinking: external_exports.object({
          question: external_exports.string().min(1).describe("or a tht_* id to join"),
          considering: external_exports.string().optional(),
          leaning: external_exports.string().optional(),
          ruled_out: external_exports.array(external_exports.object({ option: external_exports.string(), reason: external_exports.string().optional() })).optional(),
          back_on_table: external_exports.array(external_exports.string()).optional(),
          files: external_exports.array(external_exports.string()).optional(),
          state: external_exports.enum(["open", "dropped"]).optional(),
          settled_by: external_exports.string().optional().describe("dec_*"),
          private: external_exports.boolean().optional()
        }).optional().describe("instead: what the user weighs, undecided; never the chat. Save when a way is ruled out or the talk pauses"),
        private: external_exports.boolean().optional(),
        task_id: saveTaskIdField,
        cwd: cwdHintField
      })
    },
    async ({ finding, thinking, private: besides, task_id }) => {
      if (besides && finding) finding = { ...finding, private: true };
      if (besides && thinking) thinking = { ...thinking, private: true };
      try {
        if (thinking && !finding) return saveThinking(thinking);
        if (!finding || thinking) return invalid("pass either finding or thinking.");
        if (!finding.title.trim()) return invalid("title is required.");
        if (!finding.observation.trim()) return invalid("observation is required \u2014 state what you saw.");
        const findingMisroute = misrouteGuard(root, `finding "${finding.title.slice(0, 60)}"`, guardEvidence(root, finding.affected_files ?? []));
        if (findingMisroute) return findingMisroute;
        const id = findingId(finding.title);
        const privacy = store.privacy(finding.private);
        const home2 = store.captureHome(privacy, "findings");
        const existing = home2 === "private" ? store.getPrivateRec("findings", id) : store.json.get("findings", id);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const back = !finding.triage && !finding.resolved_commit && (existing?.triage === "resolved" || existing?.triage === "stale") && finding.observation.trim() !== existing.observation.trim();
        const triage = back ? "open" : finding.triage ?? existing?.triage ?? "open";
        if (triage === "resolved" && !(finding.resolved_commit ?? existing?.resolved_commit)) {
          return refused(`refusing to mark ${id} resolved without resolved_commit \u2014 a resolution claim needs the fixing commit (or use triage:'stale' if it no longer applies).`);
        }
        const rec = {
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
          observed_at: back ? now : existing?.observed_at ?? now,
          // first observation wins — updates re-verify, not re-date
          resolved_commit: finding.resolved_commit ?? (triage === "open" ? null : existing?.resolved_commit) ?? null,
          // Teammates are told whose it is; a repository's own public records stay unnamed.
          ...home2 === "private" && (existing?.recorded_by || me(root)) ? { recorded_by: existing?.recorded_by || me(root) } : {},
          // Findings have no authenticated capture front door. Calling this MCP tool is
          // agent testimony, even when the observation is updating a record that a human
          // confirmed previously; only an explicit human-authored path may mint the
          // human_confirmed tier.
          provenance: { source: "agent_recorded", confidence: 0.75, evidence: finding.evidence ?? existing?.provenance.evidence ?? [], last_verified: now }
        };
        const stored = store.putCapture("findings", rec, privacy);
        const kept = store.isPersonal("findings", id);
        const observed = observeReportCapture(root, task_id, "findings", stored, home2, !!existing, kept ? void 0 : home2 === "private" ? store.privateDir ?? void 0 : hunchPaths(root).hunch);
        store.reindexIfMoved();
        const flush = flushCapture(store, hunchPaths(root).hunch, privacy, `hunch: capture ${id}`, startupTeamRoute ?? void 0, observed.observe, "findings");
        const flushed = flushNote(flush, home2, store, root) + publicHomeNote(home2, store.hasPrivate, rec, hunchPaths(root).hunch) + observed.note;
        const where = kept ? KEPT_NOTE + observed.note : finding.private ? ` [PRIVATE overlay \u2014 not committed to this repo]${flushed}` : home2 === "private" ? ` [${overlayLabel(store)}]${flushed}` : flushed;
        const danglingCon = rec.violates_constraint && !store.getRec("constraints", rec.violates_constraint) ? `

\u25B3 violates_constraint ${rec.violates_constraint} resolves to no known constraint \u2014 if the rule isn't recorded yet, hunch_record_correction it and re-record this finding with the real id.` : "";
        const noEvidence = rec.evidence.length ? "" : "\n\n\u25B3 No evidence attached \u2014 a finding without the query/output that produced it is an opinion. Re-record with evidence when you have it.";
        const dest = kept ? "" : destinationNote(destinationRoot(home2, store, root), home2, root);
        const grounds = [...rec.affected_files, ...rec.affected_symbols].join(", ") || "(nothing \u2014 add affected_files/symbols so it surfaces at edit time)";
        return ok(`${existing ? "Updated" : "Recorded"} finding ${id}: "${rec.title}" (${rec.triage}/${rec.severity}, observed ${rec.observed_at.slice(0, 10)}).${existing && existing.triage !== rec.triage ? ` It was ${existing.triage}, now ${rec.triage}.` : ""}${leftOut(finding.affected_files, root)}${where}${dest} It now grounds edits to: ${grounds}.${danglingCon}${noEvidence}${groundingSkipNote(root)}`);
      } catch (e) {
        return err(`Failed to record finding: ${e.message}`);
      }
    }
  );
  const stateRefusal = (e) => {
    if (e instanceof StateRefusal) {
      const conflict = e.conflict ? ` incumbent=${e.conflict.incumbent_id} (${e.conflict.reason})` : "";
      return err(`nuryel.state/1 refused [${e.code}]: ${e.message}.${conflict}`);
    }
    if (e instanceof external_exports.ZodError) return err(`nuryel.state/1 malformed request: ${e.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`).join("; ")}`);
    return err(`nuryel.state/1 failed: ${e.message}`);
  };
  const stateResult = (text, structured) => ({ content: [{ type: "text", text }], structuredContent: structured });
  if (toolset.enabled("nuryel")) {
    server.registerTool(
      "nuryel_capabilities",
      {
        title: "nuryel.state/1 \u2014 what this state layer supports",
        description: "Negotiate before depending on anything: returns the contract version, the capability list (verbs + record schemas), the repository partition this store serves, and which partition kinds it can hold. A capability you need that is missing here is a typed refusal on use, never a degraded answer.",
        inputSchema: {}
      },
      async () => {
        const caps = capabilities(store);
        return stateResult(`${caps.protocol} \xB7 repository ${caps.repository.id} \xB7 partitions ${caps.partitions.join(", ")} \xB7 ${caps.capabilities.length} capabilities`, caps);
      }
    );
    server.registerTool(
      "nuryel_read",
      {
        title: "nuryel.state/1 read \u2014 the system-of-record answer for a subject",
        description: "Read organizational state under a delivery receipt. Pass the principal (id, kind, grants) and the scope; optionally a subject (an entity id, a decision topic, an external `object_type:object_key`) to get state_of_record \u2014 what is current, in force, done, what it depends on and what invalidates it \u2014 plus a task phrase for the ranked delivery envelope. Scopes the principal is not granted are named in denied_scopes, never silently dropped. To read observations beyond the default 64, use observed_page:{} with one scope and a subject, then pass state_of_record.observed_page.next_cursor as observed_page.cursor until null. A conflict means the observations changed: restart from the first page. Never claim complete coverage while a next cursor remains. facets filters state_of_record and conventions only; the delivery envelope is ranked independently and keeps the constraints in force.",
        inputSchema: ReadRequestSchema.omit({ schema: true }).shape,
        outputSchema: ReadResponseSchema.shape
      },
      async (input) => {
        try {
          const { response, envelope } = readState(store, { schema: STATE_READ_VERSION, ...input });
          const sor = response.state_of_record;
          const summary = sor ? `subject ${sor.subject}: current ${sor.current.length} \xB7 in force ${sor.in_force.length} \xB7 done ${sor.done.length} \xB7 observed ${sor.observed?.length ?? 0} \xB7 depends on ${sor.depends_on.length} \xB7 invalidated by ${sor.invalidated_by.length}` : "no subject \u2014 delivery envelope only";
          const deniedNote = response.denied_scopes.length ? `
denied scopes: ${response.denied_scopes.map((s) => `${s.kind}/${s.id}`).join(", ")}` : "";
          const line = (label, ref) => {
            const r = (response.records ?? {})[ref.id] ?? {};
            const g = (k) => {
              const v = r[k];
              return typeof v === "string" ? v : v == null ? "" : JSON.stringify(v);
            };
            if (ref.facet === "derived") return `- ${label} derived ${ref.id} \xB7 computed ${g("computed_at")} \xB7 ${r.dependencies?.length ?? 0} dependencies
    ${g("content").slice(0, 1200)}${fieldCitationText(r)}`;
            if (ref.facet === "commitments") return `- ${label} commitment ${ref.id} \xB7 ${g("status")} \xB7 due ${g("due")} \xB7 owner ${g("owner")}: ${g("title")}${r.closed_by ? ` \xB7 closed by ${g("closed_by")}` : ""}`;
            if (ref.facet === "receipts") {
              const t = r.target ?? {};
              const rests = Array.isArray(r.rests_on) ? r.rests_on : [];
              const restLines = rests.map((d) => {
                if (d.kind === "record") {
                  const sc = d.scope;
                  return `
    rests on record ${String(d.id)}${sc ? ` in ${String(sc.kind)}/${String(sc.id)}` : ""}`;
                }
                if (d.kind === "external") {
                  const x = d.ref ?? {};
                  return `
    rests on ${String(x.system ?? "")} ${String(x.object_type ?? "")}:${String(x.object_key ?? "")}`;
                }
                return `
    rests on ${String(d.kind)} ${String(d.name ?? "")}`;
              }).join("");
              return `- ${label} receipt ${ref.id} \xB7 ${g("action_kind")} on ${String(t.system ?? "")} ${String(t.object_type ?? "")}:${String(t.object_key ?? "")} \xB7 ${g("state")} at ${g("occurred_at")} by ${g("actor")}${restLines}`;
            }
            if (ref.facet === "decisions") return `- ${label} decision ${ref.id} \xB7 ${g("status")}: ${g("title")}`;
            if (ref.facet === "constraints") return `- ${label} constraint ${ref.id} \xB7 ${g("severity")}: ${g("statement")}`;
            if (ref.facet === "entities") return `- ${label} entity ${ref.id} \xB7 ${g("kind")} ${g("name")} \xB7 ${g("lifecycle")}`;
            return `- ${label} ${ref.facet} ${ref.id}`;
          };
          const stateText = sor ? [
            ...sor.current.map((r) => line("current", r)),
            ...sor.in_force.map((r) => line("in force", r)),
            ...sor.done.map((r) => line("done", r)),
            ...(sor.observed ?? []).map((r) => line("observed; verify currentness before relying on it", r)),
            ...sor.observed_page ? [`- Observation page: ${sor.observed_page.total} total; next_cursor: ${JSON.stringify(sor.observed_page.next_cursor)}`] : sor.observed_truncated ? ["- More observations exist; read this subject with observed_page:{} in one partition, then follow next_cursor."] : [],
            ...sor.invalidated_by.length ? [`- invalidated by: ${sor.invalidated_by.join(", ")}`] : []
          ].join("\n") || "(nothing on record for this subject)" : "";
          const conventionText = response.conventions ? "\n\nExplicit conventions (advisory; no scope takes precedence):\n" + response.conventions.items.map((item) => {
            const record = response.records?.[item.ref.id];
            return `- ${item.ref.scope.kind}/${item.ref.scope.id} \xB7 ${item.key} \xB7 ${record?.status}/${item.currentness}${item.conflict ? " \xB7 CONFLICT" : ""}: ${String(record?.value ?? "").slice(0, 300)} (${item.ref.id})`;
          }).join("\n") + (response.conventions.truncated ? "\nMore conventions exist; this view is incomplete." : "") : "";
          return stateResult(`${response.receipt_id} \xB7 ${summary}${deniedNote}${stateText ? `

State of record:
${stateText}` : ""}

${envelope.text}${conventionText}`, response);
        } catch (e) {
          return stateRefusal(e);
        }
      }
    );
    server.registerTool(
      "nuryel_write",
      {
        title: "nuryel.state/1 write \u2014 provenance + idempotency in, durability out",
        description: "Write one record into a facet (receipts, commitments, derived, entities, relationships, or the legacy decisions/constraints/bugs/findings). The record must carry provenance; the request must carry an idempotency_key \u2014 a replay returns the original, a reused key with a different payload is refused. Ids are derived from the record's facts, never chosen. A second live decision on a topic is refused with the incumbent named; pass supersedes to replace it explicitly. organization/team/user partitions never ride a repository: they require an overlay. To show an existing captured observation under another subject without copying it, write a relationship type observation_about with from=observation id, to=subject, observation_hash, lifecycle=active, reason and hashed external evidence of the explicit association. Retire the relationship to unlink; reactivation requires expected_version. With capability nuryel.field-provenance/1, a derived record may carry field_provenance: [{selector:{kind:json_pointer,path:/field} or {kind:text,start:0,end:10}, value_hash:stateHash(selected scalar or text), dependency_hashes:[stateHash(existing dependency)]}]. Text offsets count Unicode code points, end exclusive. Citations are writer-supplied traceability, not verified support; negotiate support in every shared reader before writing them. With nuryel.record-visibility/1, records may carry visibility:{owner:principal-id,readers:[ids],writers:[ids]}; the owner is implicit in both lists, and writers must be readers. Owner-only audience changes require expected_version, including supersession. Restricted records require a dedicated partition; local stdio principal assertions assume trusted callers. expected_version is compare-and-swap against the incumbent, or with supersedes against the predecessor (its record hash or ledger seq); for a record not on file pass null, or 0 to assert the id was never written \u2014 any other value is refused as a conflict.",
        inputSchema: { ...WriteRequestSchema.omit({ schema: true }).shape, cwd: cwdHintField },
        outputSchema: WriteResultSchema.shape
      },
      async ({ cwd: _cwd, ...input }) => {
        try {
          const misroute = misrouteGuard(
            root,
            nuryelWriteSubject(input.facet, input.record),
            guardEvidence(root, fileEvidenceFor(input.facet, input.record)),
            "Also move `scope` (and `principal.grants`) to the repository partition for that worktree \u2014 nuryel_write's scope does not follow `cwd` automatically."
          );
          if (misroute) return misroute;
          const { hunchDir } = stateHomeFor(store, input.scope);
          const result = await withWriteLock(hunchDir, () => writeState(store, { schema: STATE_WRITE_VERSION, ...input }, {
            flush: (isPrivate, message) => flushStateWrite(store, hunchPaths(root).hunch, isPrivate, message, startupTeamRoute ?? void 0)
          }));
          return stateResult(`${result.outcome} ${result.record_id} (${result.durability}) ${result.record_hash}`, result);
        } catch (e) {
          return stateRefusal(e);
        }
      }
    );
    server.registerTool(
      "nuryel_capture",
      {
        title: "nuryel.state/1 capture \u2014 one relevant assertion with exact source excerpts",
        description: "Save ONE relevant atomic assertion learned during the task. First split mixed source material into independent assertions; check each one, retaining new relevant details inside otherwise known passages. Exclude chatter, speculation, unsupported conclusions and transient tool output. Supply a concrete future-use reason and exact excerpts from the source text. Whole source text is transient and is never stored. Deduplication is per assertion + subject + source excerpt, independent of agent and read time; never skip a whole document because some of it is known. Records are observations, not verified current summaries or execution receipts. Call after substantive learning without waiting for the user to say remember. Read back the returned record before claiming it was saved.",
        inputSchema: { ...CaptureRequestSchema.omit({ schema: true }).shape, cwd: cwdHintField },
        outputSchema: WriteResultSchema.shape
      },
      async ({ cwd: _cwd, ...input }) => {
        try {
          const { hunchDir } = stateHomeFor(store, input.scope);
          const result = await withWriteLock(hunchDir, () => captureState(store, { schema: STATE_CAPTURE_VERSION, ...input }, {
            flush: (isPrivate, message) => flushStateWrite(store, hunchPaths(root).hunch, isPrivate, message, startupTeamRoute ?? void 0)
          }));
          return stateResult(`${result.outcome} observation ${result.record_id} (${result.durability}); this does not assert currentness. ${result.record_hash}`, result);
        } catch (e) {
          return stateRefusal(e);
        }
      }
    );
    server.registerTool(
      "nuryel_capture_batch",
      {
        title: "nuryel.state/1 capture batch \u2014 save relevant atomic observations",
        description: "Preferred capture for multiple facts learned during the task. Split source material into independent relevant assertions, select exact supporting excerpts and give each a concrete future-use reason. Exclude chatter, unsupported inference and transient output. Check every assertion even in a known paragraph: deduplication never discards a whole passage. Send each source once and reference its zero-based index. At most 32 observations and 8 sources; split larger work into batches. One partition lock and index update, no extra model call. Results preserve input indexes; inspect every refusal and stored record. Saved observations have unknown currentness, not verified receipts or current summaries. Use your own initiating agent identity automatically after substantive learning. Optional reviews withdraw specific prior observations: supply record_id, expected_hash, a reason, and exact excerpts from a changed source that observation depends on. Mere hash changes, missing text or uncertain interpretation never suffice; the initiating agent must identify explicit contradiction or withdrawal. Original facts remain in history with the review author and evidence. Review results are separately indexed; inspect every refusal.",
        inputSchema: { ...CaptureBatchRequestSchema.omit({ schema: true }).shape, cwd: cwdHintField },
        outputSchema: CaptureBatchResultSchema.shape
      },
      async ({ cwd: _cwd, ...input }) => {
        try {
          const { hunchDir } = stateHomeFor(store, input.scope);
          const result = await withWriteLock(hunchDir, () => captureBatchState(store, { schema: STATE_CAPTURE_BATCH_VERSION, ...input }, {
            flush: (isPrivate, message) => flushStateWrite(store, hunchPaths(root).hunch, isPrivate, message, startupTeamRoute ?? void 0)
          }));
          return stateResult(`Capture batch: ${result.results.filter((r) => r.status === "saved").length} saved/replayed, ${result.results.filter((r) => r.status === "refused").length} refused.${result.reviews ? ` Reviews: ${result.reviews.filter((r) => r.status === "saved").length} withdrawn/replayed, ${result.reviews.filter((r) => r.status === "refused").length} refused.` : ""} Inspect each indexed result.`, result);
        } catch (e) {
          return stateRefusal(e);
        }
      }
    );
    server.registerTool(
      "nuryel_subscribe",
      {
        title: "nuryel.state/1 subscribe \u2014 the scope's ordered change stream after a cursor",
        description: "Return the change events for a scope with seq > after_seq, strictly ordered. Unfiltered, the events are contiguous (a gap means resynchronize); with facets/subjects filters the response is a subsequence and head_seq is still your next cursor. Each event names the record, its hash, what changed, what it invalidates, and the cause.",
        inputSchema: SubscribeRequestSchema.omit({ schema: true }).shape,
        outputSchema: SubscribeResponseSchema.shape
      },
      async (input) => {
        try {
          const response = subscribeState(store, { schema: STATE_SUBSCRIBE_VERSION, ...input });
          const lines = response.events.map((e) => `${e.seq} ${e.at} ${e.change} ${e.facet}/${e.record_id}${e.invalidates.length ? ` invalidates ${e.invalidates.join(", ")}` : ""}`);
          return stateResult(`${response.scope.kind}/${response.scope.id} head_seq ${response.head_seq} \xB7 ${response.events.length} event(s)${response.filtered ? " (filtered)" : ""}
${lines.join("\n")}`, response);
        } catch (e) {
          return stateRefusal(e);
        }
      }
    );
    server.registerTool(
      "nuryel_records",
      {
        title: "nuryel.state/1 records \u2014 fetch records by id, grants first",
        description: "Fetch state records by id (from a subscribe event, a read ref, or a write result). Every id is accounted for: found (with its facet), denied (its scope is outside your grants \u2014 named, never described) or missing.",
        inputSchema: RecordsRequestSchema.omit({ schema: true }).shape,
        outputSchema: RecordsResponseSchema.shape
      },
      async (input) => {
        try {
          const response = recordsState(store, { schema: STATE_RECORDS_VERSION, ...input });
          const lines = Object.entries(response.records).map(([id, r]) => `- ${response.facets[id]} ${id}: ${JSON.stringify(r).slice(0, 600)}`);
          const tail = [...response.missing.length ? [`missing: ${response.missing.join(", ")}`] : [], ...response.denied.length ? [`denied: ${response.denied.join(", ")}`] : []];
          return stateResult(`${Object.keys(response.records).length} record(s)
${lines.join("\n")}${tail.length ? `
${tail.join("\n")}` : ""}`, response);
        } catch (e) {
          return stateRefusal(e);
        }
      }
    );
  }
  server.registerTool(
    "hunch_findings",
    {
      title: "Open findings",
      description: "Known gaps and debt with no fix yet. Call before planning work in an area. Not for rules (hunch_check_constraints) or past bugs (hunch_why).",
      inputSchema: {
        scope: external_exports.string().optional().describe("path, glob or symbol"),
        all: external_exports.boolean().optional().describe("resolved and stale too"),
        id: external_exports.string().optional().describe("fnd_*: in full"),
        limit: external_exports.number().int().min(1).max(FINDINGS_MAX).optional()
      }
    },
    async ({ scope, all, id, limit }) => {
      const concerns = (f) => [...f.affected_files, ...f.affected_symbols].join(", ") || "(unscoped)";
      const links = (f) => [f.violates_constraint ? `violates ${f.violates_constraint}` : "", f.method ? `re-verify via ${f.method}` : "", f.resolved_commit ? `fixed in ${f.resolved_commit.slice(0, 9)}` : ""].filter(Boolean).join("; ");
      if (id) {
        const find = () => store.allRecs("findings").find((r) => r.id === id);
        let f = find();
        if (!f) {
          const abstention = confirmSharedRecord(`finding ${id}`);
          if (abstention) return err(abstention);
          f = find();
        }
        if (!f) return ok(`No finding "${id}".`);
        return ok(`[${f.triage}/${f.severity}] ${f.title} (${f.id}, observed ${f.observed_at.slice(0, 10)})
${f.observation}
concerns: ${concerns(f)}${links(f) ? `
${links(f)}` : ""}`);
      }
      const live = (f) => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled";
      const undecided = threadsForScope(store, scope, !!all);
      const thinking = undecided.length ? `

Thinking on ${scope ? `"${scope}"` : "open questions"}, recorded data and not decisions (hunch_why(tht_*) for all of it):
${undecided.slice(0, 5).map((t) => `\u2022 ${threadLine(t, Date.now(), me(root))}`).join("\n")}${more(undecided.length, 5)}` : "";
      const list = (scope ? store.liveFindingsFor(scope) : store.allRecs("findings").filter(all ? () => true : live)).filter(all ? () => true : live).sort((a, b) => (SEV_BUG[b.severity] ?? 0) - (SEV_BUG[a.severity] ?? 0) || a.id.localeCompare(b.id));
      if (!list.length) return ok(`No ${all ? "" : "live "}findings${scope ? ` for "${scope}"` : ""}. (Record one after an audit with hunch_record_finding.)${thinking}`);
      const cap = limit ?? FINDINGS_CAP;
      const L = list.slice(0, cap).map((f) => {
        const where = [...f.affected_files, ...f.affected_symbols];
        const shown = where.length > 3 ? `${where.slice(0, 3).join(", ")} (+${where.length - 3})` : concerns(f);
        return `\u2022 [${f.triage}/${f.severity}] ${f.title} (${f.id}, observed ${f.observed_at.slice(0, 10)})
    ${firstSentence(f.observation)}
    concerns: ${shown}`;
      });
      return ok(`${list.length} finding(s)${scope ? ` for "${scope}"` : ""} \u2014 hunch_findings(id) for one in full:
${L.join("\n")}${more(list.length, cap, "raise limit or narrow scope")}${thinking}`);
    }
  );
  server.registerTool(
    "hunch_merge_verdict",
    {
      title: "Is this change safe to merge?",
      description: "BLOCK / WARN / PASS for a diff (default: staged), citing why each rule exists. Call before opening or merging a PR. impact = what the diff touches; conformance = recorded intent the code no longer meets. Not for a file you have not changed yet (hunch_blast_radius).",
      inputSchema: {
        view: external_exports.enum(["verdict", "impact", "conformance"]).optional(),
        base: external_exports.string().optional().describe("PR range, e.g. origin/main"),
        commit: external_exports.string().optional(),
        working: external_exports.boolean().optional().describe("all local changes")
      }
    },
    async ({ view, base, commit, working }, extra) => {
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
        const decisions = store.recs("decisions");
        const dropped = judgeDecisionFiles(gate.decisions ?? [], (id) => decisions.find((d) => d.id === id)).enforce.filter((d) => d.how).map((d) => d.decision);
        const said = [...decisions, ...dropped.filter((d) => !decisions.some((x) => x.id === d.id))].some((d) => d.conformance?.length);
        const broken = /* @__PURE__ */ new Map();
        let unread = "";
        if (said) try {
          const graph = scanRepo(store, root, { churn: false, source: commit ? { kind: "commit", ref: commit } : base ? { kind: "base" } : { kind: working ? "working" : "staged" } });
          assertCompleteRepoScan(graph);
          for (const c of [...checkConformance(store, { graph }), ...checkConformance(store, { graph, decisions: dropped })]) if (!c.satisfied && !c.draft) broken.set(`${c.decision} ${c.detail}`, `- ${c.decision} "${c.title}": ${c.detail}`);
        } catch (e) {
          unread = `**What decisions say about the structure could not be checked**: ${e.message.split("\n")[0]}

`;
        }
        const structure = broken.size ? `**The code no longer does what was decided**
${[...broken.values()].join("\n")}

` : unread;
        if (!files.length && !structure && reportIsClean(report)) return ok(`VERDICT: \u2705 PASS \u2014 no changed files in ${scope}.`);
        const judged = verdict(report), v = broken.size ? "block" : unread && judged === "pass" ? "warn" : judged;
        const head = v === "block" ? "VERDICT: \u26D4 BLOCK \u2014 a recorded guard requires review; inspect the cited scope and evidence below before merge." : v === "warn" ? "VERDICT: \u26A0 WARN \u2014 this change touches engineering memory; review the cited why below before merge." : "VERDICT: \u2705 PASS \u2014 touches no recorded invariants and re-introduces nothing deliberately retired.";
        return ok(`${head}
(scope: ${scope}, ${files.length} file(s))

${structure}${renderMarkdown(report)}`);
      } catch (e) {
        return err(`Failed to compute merge verdict: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_structure",
    {
      title: "Shape of the code",
      description: "Call FIRST in unfamiliar code instead of grep/glob: repo map, a directory's files, a file's outline, or a symbol's definition and neighbors. Not for rationale (hunch_why) or search (hunch_query).",
      inputSchema: {
        target: external_exports.string().optional().describe("omit for the repo map")
      }
    },
    async ({ target }) => ok(formatStructure(store.structure(target), store.graphMissing()))
  );
  server.registerTool(
    "hunch_pr_impact",
    {
      title: "PR impact: the dependency + memory surface of a change",
      description: "IMPACT SURFACE of a change (default staged; or working:true, base, or commit): files that transitively depend on it, invariants in scope and via blast radius, and decisions on the touched files. Read-only, advisory. Not for a verdict (hunch_merge_verdict).",
      inputSchema: {
        base: external_exports.string().optional().describe("Diff against this base ref (e.g. origin/main) \u2014 for a PR/branch."),
        commit: external_exports.string().optional().describe("Impact of a single commit (sha/ref). Omit base AND commit for staged changes."),
        working: external_exports.boolean().optional().describe("Include all working-tree changes vs HEAD (staged, unstaged, and untracked files).")
      }
    },
    async ({ base, commit, working }) => {
      try {
        if ([base, commit, working].filter(Boolean).length > 1) return invalid("Pass at most one of base/commit/working (omit all for staged changes).");
        if (base && !revExists(base, root)) return invalid(`base ref "${base}" does not resolve (in CI, fetch the base branch first).`);
        if (commit && !revExists(commit, root)) return invalid(`commit "${commit}" does not resolve.`);
        const { files, gate } = readGate({ commit, base, working }, root);
        const scope = commit ? `commit ${commit}` : base ? `${base}..HEAD` : working ? "working changes" : "staged changes";
        if (!files.length) return ok(`No changed files in ${scope}.`);
        return ok(renderImpact(store.prImpact(files, gate.diff, gate), scope));
      } catch (e) {
        return err(`Failed to compute impact: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_path",
    {
      title: "Shortest dependency path between two nodes",
      description: "How does A reach B? Returns the shortest chain of call/import/dependency/contains edges connecting two symbols, files, or components \u2014 walked in either direction. Use to understand coupling before a refactor, to verify the actual route behind a must-reach invariant, or to explain why editing A shows up in B's blast radius. Deterministic, read-only.",
      inputSchema: {
        from: external_exports.string().describe("Start: a symbol id/name or file path."),
        to: external_exports.string().describe("End: a symbol id/name or file path."),
        max_depth: external_exports.number().optional().describe("Maximum hops to search (default 8).")
      }
    },
    async ({ from, to, max_depth }) => {
      const A = store.resolveNodeIds(from);
      const B = store.resolveNodeIds(to);
      if (!A.length) return invalid(`"${from}" resolves to no indexed symbol/component (is the repo indexed?).`);
      if (!B.length) return invalid(`"${to}" resolves to no indexed symbol/component.`);
      let best = null;
      for (const a of A.slice(0, 4)) {
        for (const b of B.slice(0, 4)) {
          const p = store.shortestPath(a, b, max_depth ?? 8);
          if (p && (!best || p.length < best.length)) best = p;
        }
      }
      if (!best) return ok(`No path between "${from}" and "${to}" within ${max_depth ?? 8} hop(s) \u2014 they are not connected in the indexed graph.`);
      const chain = best.map((n, i) => `  ${i === 0 ? "\u250C" : i === best.length - 1 ? "\u2514" : "\u251C"} ${n.via}`).join("\n");
      return ok(`${best.length - 1} hop(s) from "${from}" to "${to}":
${chain}`);
    }
  );
  server.registerTool(
    "hunch_compare",
    {
      title: "Rank candidate solutions",
      description: "Rank branches or commits that solve one task by fit with memory.",
      inputSchema: {
        candidates: external_exports.array(external_exports.string()),
        base: external_exports.string().optional().describe("default main")
      }
    },
    async ({ candidates, base }) => {
      try {
        const b = base ?? "main";
        if (!candidates.length) return invalid("Pass at least one candidate ref.");
        if (!revExists(b, root)) return invalid(`base ref "${b}" does not resolve (in CI, fetch it first).`);
        const ranked = compareCandidates(store, root, b, candidates);
        const icon = (v) => v === "pass" ? "\u2705" : v === "warn" ? "\u26A0" : "\u26D4";
        const lines = ranked.map(
          (c, i) => c.error ? `${i + 1}. ${c.ref} \u2014 ${c.error}` : `${i + 1}. ${icon(c.verdict)} ${c.ref} [${c.verdict}] \u2014 ${c.blocking} blocking \xB7 ${c.direct} direct \xB7 ${c.near} near \xB7 ${c.vetoes} veto \xB7 ${c.redundant} redundant (${c.files} files)`
        );
        const best = ranked.find((c) => !c.error);
        return ok(`Candidates vs ${b}, best architectural fit first:

${lines.join("\n")}${best ? `

Best fit: ${best.ref}` : ""}`);
      } catch (e) {
        return err(`Failed to compare candidates: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_policy",
    {
      title: "Read Constitution policies",
      description: "Read the repo's policies. candidates = all; for one policy_id: card = what it asserts and next steps, proof, shadow = trial results; evaluate = verdicts as in strict CI. Only a human activates a policy.",
      inputSchema: {
        view: external_exports.enum(["candidates", "card", "proof", "shadow", "evaluate"]),
        policy_id: external_exports.string().optional().describe("pol_*"),
        public_only: external_exports.boolean().optional().describe("Leave out the private overlay."),
        active_only: external_exports.boolean().optional().describe("with evaluate"),
        workspace: external_exports.enum(["staged", "working"]).optional().describe("with evaluate; default working"),
        commit: external_exports.string().optional().describe("with evaluate")
      }
    },
    async ({ view, policy_id, public_only, active_only, workspace, commit }, extra) => {
      if (view === "evaluate") return answerAs("hunch_policy_evaluate", { policy_id, active_only, public_only, workspace, commit }, extra);
      if (view === "candidates") return answerAs("hunch_policy_candidates", { public_only }, extra);
      if (!policy_id) return invalid(`view "${view}" needs a policy_id; view "candidates" lists them.`);
      return answerAs(`hunch_policy_${view}`, { policy_id, public_only }, extra);
    }
  );
  server.registerTool(
    "hunch_policy_candidates",
    {
      title: "List Constitution policy candidates",
      description: "List compiled/proposed deterministic Policy IR candidates. Read-only; candidates carry no authority and cannot block. Uses the same Git-native policy store for every MCP client.",
      inputSchema: {
        public_only: external_exports.boolean().optional().describe("Exclude the private overlay from this response.")
      }
    },
    async ({ public_only }) => {
      try {
        const service = new ConstitutionService(store, root);
        const candidates = service.list({ publicOnly: public_only }).filter((p) => p.state === "compiled" || p.state === "validating" || p.state === "proposed");
        if (!candidates.length) return ok("No Constitution policy candidates.");
        return ok(JSON.stringify(candidates.map((p) => ({ id: p.id, state: p.state, statement: p.statement, proof: p.proof, data_class: p.data_class })), null, 2));
      } catch (e) {
        return err(`Failed to list policy candidates: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_policy_plan",
    {
      title: "Proof plan of a policy",
      description: "How a policy candidate would be proven: commits, good and bad examples, mutations, expected results, budgets. Runs nothing and changes nothing.",
      inputSchema: {
        policy_id: external_exports.string().describe("pol_*"),
        public_only: external_exports.boolean().optional().describe("Leave out the private overlay."),
        cwd: cwdHintField
      }
    },
    async ({ policy_id, public_only }) => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        const service = new ConstitutionService(store, root);
        const plan = service.plan(policy_id, { publicOnly: public_only });
        const home2 = public_only ? "public" : service.repository.homeOfPolicy(policy_id);
        if (!home2) throw new Error(`policy ${policy_id} has no exact storage home`);
        flushMemoryHome(store, hunchPaths(root).hunch, home2, `hunch: plan policy ${policy_id}`, startupTeamRoute ?? void 0);
        const destRoot = destinationRoot(home2, store, root);
        return ok(JSON.stringify({ ...plan, destination: { root: destRoot, branch: currentBranch(destRoot) } }, null, 2));
      } catch (e) {
        return err(`Failed to generate policy proof plan: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_policy_card",
    {
      title: "Inspect a Constitution proof card",
      description: "Return the deterministic proof-card view for a policy: exact assertion/scope, raw evidence vector, uncertainty, blocking readiness, authority, limitations, and next actions. Read-only and grants no authority.",
      inputSchema: {
        policy_id: external_exports.string().describe("Policy id (pol_*)."),
        public_only: external_exports.boolean().optional().describe("Exclude private-overlay policy and proof records.")
      }
    },
    async ({ policy_id, public_only }) => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        return ok(JSON.stringify(new ConstitutionService(store, root).card(policy_id, { publicOnly: public_only }), null, 2));
      } catch (e) {
        return err(`Failed to build policy proof card: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_policy_shadow",
    {
      title: "Inspect Constitution shadow precision",
      description: "Return the append-only shadow evaluation ledger, current human dispositions, raw precision counts, unknown/error rate, thresholds, and P4-review recommendation for one policy. Read-only: it never records a sample, changes lifecycle, activates, warns, or blocks.",
      inputSchema: {
        policy_id: external_exports.string().describe("Policy id (pol_*)."),
        public_only: external_exports.boolean().optional().describe("Exclude private-overlay shadow records.")
      }
    },
    async ({ policy_id, public_only }) => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        return ok(JSON.stringify(new ConstitutionService(store, root).shadowReport(policy_id, {}, { publicOnly: public_only }), null, 2));
      } catch (e) {
        return err(`Failed to inspect policy shadow precision: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_policy_proof",
    {
      title: "Inspect a Constitution policy proof",
      description: "Return the full content-addressed proof artifact for a policy. Read-only; exposes baseline, mutations, proof class, artifact hashes, and limitations without changing authority.",
      inputSchema: {
        policy_id: external_exports.string().describe("Policy id (pol_*)."),
        public_only: external_exports.boolean().optional().describe("Exclude the private overlay from this response.")
      }
    },
    async ({ policy_id, public_only }) => {
      try {
        const abstention = confirmSharedPolicy(policy_id, public_only);
        if (abstention) return err(abstention);
        const service = new ConstitutionService(store, root);
        const policy = service.get(policy_id, { publicOnly: public_only });
        if (!policy.proof) return ok(`Policy ${policy_id} has no proof yet.`);
        return ok(JSON.stringify(service.proof(policy.proof, { publicOnly: public_only }), null, 2));
      } catch (e) {
        return err(`Failed to read policy proof: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_policy_evaluate",
    {
      title: "Evaluate Constitution policy",
      description: "Evaluate one or all deterministic Policy IR records and return canonical neutral receipts (satisfied, violated, not_applicable, unknown, error). This is the same evaluator used by CLI and strict CI; models never decide the verdict.",
      inputSchema: {
        policy_id: external_exports.string().optional().describe("Optional policy id; omit for all policies."),
        active_only: external_exports.boolean().optional().describe("Evaluate only active advisory/blocking policies."),
        public_only: external_exports.boolean().optional().describe("Exclude private-overlay policies and graph records."),
        workspace: external_exports.enum(["staged", "working"]).optional().describe("Evaluate static and executable policies against the staged index or complete working source snapshot; omit for working."),
        commit: external_exports.string().optional().describe("Evaluate static and executable policies at an exact commit ref.")
      }
    },
    async ({ policy_id, active_only, public_only, workspace, commit }) => {
      try {
        if (workspace && commit) throw new Error("choose either workspace or commit for executable-behavior evaluation");
        if (commit && !revExists(commit, root)) throw new Error(`commit ref ${JSON.stringify(commit)} does not resolve`);
        if (policy_id) {
          const abstention = confirmSharedPolicy(policy_id, public_only);
          if (abstention) return err(abstention);
        }
        const stale = !policy_id && !public_only && store.mode === "shared" && store.privateDir ? confirmSharedMiss("this evaluated set includes every policy in shared team memory", "policy set") : null;
        const exactCommit = commit ? revParse(`${commit}^{commit}`, root) : void 0;
        const behavior = workspace ? { workspace } : exactCommit ? { commit: exactCommit } : { workspace: "working" };
        const semanticSource = exactCommit ? { kind: "commit", ref: exactCommit } : workspace === "staged" ? { kind: "staged" } : { kind: "working" };
        const graphScan = scanRepo(store, root, { churn: false, source: semanticSource });
        assertCompleteRepoScan(graphScan);
        const snapshot = sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components);
        const receipts = new ConstitutionService(store, root).evaluate({ id: policy_id, activeOnly: active_only, publicOnly: public_only, behavior, snapshot }).map(policyEvaluationEnvelope);
        const result = ok(JSON.stringify(receipts, null, 2));
        if (stale) result.content.push({ type: "text", text: stale });
        return result;
      } catch (e) {
        return err(`Failed to evaluate policy: ${e.message}`);
      }
    }
  );
  server.registerTool(
    "hunch_conformance",
    {
      title: "Does the code still satisfy the recorded intent?",
      description: "Intent-conformance (the inversion of a normal guard): for every in-force decision carrying a conformance predicate, deterministically verify the CODE still satisfies its intent over the dependency graph \u2014 e.g. 'pay still reaches verifySession'. Returns the violations: intent the code has silently drifted away from, with NO diff required. Run before a refactor or merge to catch intent erosion a diff-only check can't see. Returns the violation list. Not for a diff-scoped verdict (hunch_merge_verdict) or an impact map (hunch_pr_impact).",
      inputSchema: {}
    },
    async () => {
      try {
        const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
        assertCompleteRepoScan(scan);
        const results = checkConformance(store, { graph: scan });
        if (!results.length) return ok("No conformance predicates recorded. Add a `conformance` predicate to a decision (e.g. {assert:'calls', subject:'pay', object:'verifySession'}) to prove the code honors its intent.");
        const violations = results.filter((r) => !r.satisfied);
        const lines = results.map((r) => `${r.satisfied ? "\u2705" : "\u26D4"} ${r.decision} "${r.title}" \u2014 ${r.assert} ${r.subject}${r.object ? ` \u2192 ${r.object}` : ""}: ${r.detail}`);
        const head = violations.length ? `\u26D4 ${violations.length} intent(s) the code no longer satisfies` : "\u2705 the code satisfies every recorded intent";
        return ok(`Intent-conformance (${results.length - violations.length}/${results.length} satisfied):

${lines.join("\n")}

${head}`);
      } catch (error) {
        return err(`Conformance refused an incomplete working graph: ${error.message}`);
      }
    }
  );
  return {
    server,
    getRoot: () => homeRoot,
    setRoot: (next) => {
      if (!pinned) setRoot(next);
    },
    pinned,
    cancelPendingRoot: () => {
      pendingRoot = null;
    },
    runStartupSync
  };
}
function buildServer(root) {
  return buildServerWithRootControl(root, { inProcess: true }).server;
}
function provLine(record) {
  const p = record?.provenance;
  if (!p) return "";
  const v = p.last_verified ? `, verified ${p.last_verified.slice(0, 10)}` : "";
  return `
      \u27E8${p.source ?? "?"}, confidence ${p.confidence ?? "?"}${v}\u27E9`;
}
function wireClientRoots(control, fallback) {
  if (control.pinned) return;
  let generation = 0;
  const syncRoots = async () => {
    const mine = ++generation;
    try {
      if (!control.server.server.getClientCapabilities()?.roots) return;
      const response = await control.server.server.listRoots();
      if (mine !== generation) return;
      const next = resolveActiveRoot((response?.roots ?? []).map((root) => root.uri), fallback);
      if (!next) {
        control.cancelPendingRoot();
        console.error("[hunch-mcp] multiple client roots are equally plausible; keeping the current Hunch root");
        return;
      }
      control.setRoot(next);
    } catch (error) {
      if (mine === generation) {
        console.error(`[hunch-mcp] could not apply client roots: ${error.message}`);
      }
    }
  };
  control.server.server.oninitialized = () => {
    void syncRoots();
  };
  control.server.server.setNotificationHandler(
    RootsListChangedNotificationSchema,
    async () => {
      await syncRoots();
    }
  );
}
var STARTUP_SYNC_DELAY_MS = 5e3;
async function startServer(cwd = process.cwd(), options = {}) {
  const fallback = options.pinned ? cwd : findRoot(cwd);
  const control = buildServerWithRootControl(fallback, { ...options, deferStartupSync: true, ...options.pinned ? {} : { startFolder: cwd } });
  wireClientRoots(control, fallback);
  const onInitialized = control.server.server.oninitialized;
  control.server.server.oninitialized = () => {
    onInitialized?.();
    setTimeout(control.runStartupSync, STARTUP_SYNC_DELAY_MS).unref();
  };
  const transport = new StdioServerTransport();
  await control.server.connect(transport);
  process.once("SIGTERM", () => process.exit(143));
  process.once("SIGINT", () => process.exit(130));
  console.error(control.pinned ? `[hunch-mcp] serving Hunch over stdio (pinned root ${control.getRoot()}; client roots ignored)` : `[hunch-mcp] serving Hunch over stdio (spawn root ${control.getRoot()}; resolving client roots\u2026)`);
}

export {
  explicitEmpty,
  publicationVocabulary,
  misroutedWorktreeCandidates,
  guardEvidence,
  FILE_EVIDENCE_FIELD,
  fileEvidenceFor,
  firstSentence,
  compactEnvelope,
  compactOmissions,
  decisionSubstanceChanged,
  resolveSymbols,
  resolveFiles,
  MCP_INSTRUCTIONS,
  MCP_INSTRUCTIONS_LEAN,
  mcpInstructions,
  buildServerWithRootControl,
  buildServer,
  wireClientRoots,
  startServer
};
