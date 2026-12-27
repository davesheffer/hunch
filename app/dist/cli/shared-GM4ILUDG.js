import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  checkConformance,
  localWorktreeChanges,
  overlapWithCurrent
} from "./shared-76XZAMFC.js";
import {
  UNSTATED,
  draftPath,
  flushCapture,
  listDrafts,
  readDraft,
  writeDraft
} from "./shared-P5LFNQBA.js";
import {
  DELIVERY_PROFILES,
  STRUCTURE_FILE_SYMBOLS,
  buildDeliveryEnvelope,
  createdAfterLock,
  heldLockNonces,
  ignoredPaths,
  isStateKind,
  judgeSameHostOwner,
  listUnread,
  loadOrCreateMachine,
  processStartedAt,
  readStoreArtifact,
  renderStateLine,
  replacedNote,
  scanRepo,
  selfStartToken,
  snapshotWorkspace,
  standing,
  startTokenOf,
  storeArtifactPath,
  unreadLanguage,
  unreadLine,
  withFileImports,
  withGraphNote
} from "./shared-EJMSL5WO.js";
import {
  COMMITMENT_SCHEMA_VERSION,
  CONTROL_CHARS,
  CONVENTION_SCHEMA_VERSION,
  DERIVED_SCHEMA_VERSION,
  DependencyRefSchema,
  ENTITY_KINDS,
  ENTITY_SCHEMA_VERSION,
  ExternalRefSchema,
  RECEIPT_SCHEMA_VERSION,
  RELATIONSHIP_SCHEMA_VERSION,
  RecordVisibilitySchema,
  SCHEMAS,
  ScopeSchema,
  ago,
  assertFieldProvenance,
  branchRows,
  canonicalize,
  captureConflicts,
  compareCodeUnits,
  decisionId,
  externalKey,
  foreignRepoEnv,
  gitHeadUnsettled,
  gitNullDevice,
  isHumanConfirmed,
  isInForce,
  isLive,
  isSafeBranchName,
  isUnverified,
  latestPerMachine,
  lockIsTaken,
  mainWorktreeRoot,
  planPrune,
  readConfig,
  readGate,
  relationshipId,
  revExists,
  sameTopic,
  sameWorkspaceContent,
  scopePath,
  stateHash,
  subjectOfRef,
  visibilityAllows,
  withPublishMode,
  withoutCaptureLog,
  workspacesConfig,
  worktreeRows,
  writeFileAtomic
} from "./shared-RWKPHUUC.js";
import {
  HUNCH_VERSION,
  holdsEverywhere,
  hunchPaths,
  included,
  leavesOut,
  pathMatchesGlob,
  pathsRelated
} from "./shared-HPYIBHL7.js";
import {
  external_exports
} from "./shared-EL72JZ4B.js";

// src/core/stateContract.ts
import { createHash } from "node:crypto";
var STATE_CONTRACT_VERSION = "nuryel.state/1";
var STATE_READ_VERSION = "nuryel.state.read/1";
var STATE_WRITE_VERSION = "nuryel.state.write/1";
var STATE_SUBSCRIBE_VERSION = "nuryel.state.subscribe/1";
var STATE_RECORDS_VERSION = "nuryel.state.records/1";
var STATE_CAPTURE_VERSION = "nuryel.state.capture/1";
var STATE_CAPTURE_BATCH_VERSION = "nuryel.state.capture-batch/1";
var STATE_OBSERVATION_LINKS_VERSION = "nuryel.observation-links/1";
var STATE_OBSERVATION_REVIEW_VERSION = "nuryel.observation-review/1";
var STATE_OBSERVATION_PAGES_VERSION = "nuryel.observation-pages/1";
var STATE_RECORD_VISIBILITY_VERSION = "nuryel.record-visibility/1";
var PartitionDeclarationSchema = ScopeSchema.extend({ required_capabilities: external_exports.array(external_exports.literal(STATE_RECORD_VISIBILITY_VERSION)).min(1).max(1).optional() }).strict();
var STATE_FIELD_PROVENANCE_VERSION = "nuryel.field-provenance/1";
var STATE_CAPABILITIES = [
  STATE_READ_VERSION,
  STATE_WRITE_VERSION,
  STATE_SUBSCRIBE_VERSION,
  STATE_RECORDS_VERSION,
  STATE_CAPTURE_VERSION,
  STATE_CAPTURE_BATCH_VERSION,
  STATE_OBSERVATION_LINKS_VERSION,
  STATE_OBSERVATION_REVIEW_VERSION,
  STATE_OBSERVATION_PAGES_VERSION,
  STATE_FIELD_PROVENANCE_VERSION,
  STATE_RECORD_VISIBILITY_VERSION,
  CONVENTION_SCHEMA_VERSION,
  RECEIPT_SCHEMA_VERSION,
  COMMITMENT_SCHEMA_VERSION,
  DERIVED_SCHEMA_VERSION,
  ENTITY_SCHEMA_VERSION,
  RELATIONSHIP_SCHEMA_VERSION
];
var SHA256 = /^sha256:[a-f0-9]{64}$/;
var TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,199}$/;
var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
var PrincipalSchema = external_exports.object({
  id: external_exports.string().regex(TOKEN),
  kind: external_exports.enum(["human", "agent", "service"]),
  display: external_exports.string().max(256).optional(),
  grants: external_exports.array(ScopeSchema).min(1).max(64)
}).strict();
var CaptureRequestSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(STATE_CAPTURE_VERSION),
  principal: PrincipalSchema,
  scope: ScopeSchema,
  subject: external_exports.string().min(1).max(512),
  statement: external_exports.string().trim().min(1).max(1200),
  relevance: external_exports.object({
    use: external_exports.enum(["decision", "constraint", "preference", "operational_fact", "ongoing_issue"]),
    reason: external_exports.string().trim().min(1).max(600)
  }).strict(),
  evidence: external_exports.array(external_exports.object({
    ref: ExternalRefSchema,
    source_text: external_exports.string().min(1).max(64e3),
    excerpt: external_exports.string().trim().min(1).max(1200)
  }).strict()).min(1).max(8)
}).strict();
var CaptureBatchRequestSchema = external_exports.object({
  schema: external_exports.literal(STATE_CAPTURE_BATCH_VERSION),
  principal: PrincipalSchema,
  scope: ScopeSchema,
  sources: external_exports.array(CaptureRequestSchema.shape.evidence.element.omit({ excerpt: true })).min(1).max(8),
  observations: external_exports.array(CaptureRequestSchema.pick({ subject: true, statement: true, relevance: true, visibility: true }).extend({
    evidence: external_exports.array(external_exports.object({ source: external_exports.number().int().min(0).max(7), excerpt: external_exports.string().trim().min(1).max(1200) }).strict()).min(1).max(8)
  })).min(0).max(32),
  reviews: external_exports.array(external_exports.object({
    record_id: external_exports.string().regex(/^nds_[a-f0-9]{24}$/),
    expected_hash: external_exports.string().regex(SHA256),
    reason: external_exports.string().trim().min(1).max(600),
    evidence: external_exports.array(external_exports.object({ source: external_exports.number().int().min(0).max(7), excerpt: external_exports.string().trim().min(1).max(1200) }).strict()).min(1).max(8)
  }).strict()).min(1).max(32).optional()
}).strict();
var CAPTURE_TRANSFORM = "agent-capture/1:";
var normalizeAssertion = (text) => text.normalize("NFC").replace(/\r\n?/g, "\n").trim();
function captureTransform(scope, subject, statement, evidence) {
  const identities = [...new Set(evidence.map((e) => stateHash({ source: e.source, excerpt: normalizeAssertion(e.excerpt) })))].sort();
  return CAPTURE_TRANSFORM + stateHash({ scope, subject, statement: normalizeAssertion(statement), evidence: identities }).slice(7);
}
var STATE_FACETS = ["decisions", "constraints", "bugs", "findings", "receipts", "commitments", "derived", "entities", "relationships", "conventions"];
var ReadScopesSchema = external_exports.array(ScopeSchema).min(1).max(64);
var ObservationCursorSchema = external_exports.object({
  snapshot_hash: external_exports.string().regex(SHA256),
  offset: external_exports.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
}).strict();
var ReadRequestSchema = external_exports.object({
  schema: external_exports.literal(STATE_READ_VERSION),
  principal: PrincipalSchema,
  scope: ScopeSchema,
  scopes: ReadScopesSchema.optional(),
  subject: external_exports.string().max(512).optional(),
  task: external_exports.string().max(4096).optional(),
  profile: external_exports.enum(DELIVERY_PROFILES).optional(),
  budget_tokens: external_exports.number().int().min(200).max(2e5).optional(),
  facets: external_exports.array(external_exports.enum(STATE_FACETS)).max(STATE_FACETS.length).optional(),
  /** Explicit single-partition pagination; default subject reads keep their existing bound. */
  observed_page: external_exports.object({ cursor: ObservationCursorSchema.optional() }).strict().optional()
}).strict();
var StateRefSchema = external_exports.object({
  facet: external_exports.enum(STATE_FACETS),
  id: external_exports.string().min(1).max(2048),
  record_hash: external_exports.string().regex(SHA256),
  scope: ScopeSchema
}).strict();
var StateOfRecordSchema = external_exports.object({
  subject: external_exports.string().max(512),
  current: external_exports.array(StateRefSchema).max(256),
  in_force: external_exports.array(StateRefSchema).max(256),
  done: external_exports.array(StateRefSchema).max(256),
  /** Source-backed observations, not a claim of currentness. Additive; absent on old hosts. */
  observed: external_exports.array(StateRefSchema).max(64).optional(),
  observed_truncated: external_exports.boolean().optional(),
  observed_page: external_exports.object({ snapshot_hash: external_exports.string().regex(SHA256), total: external_exports.number().int().nonnegative(), next_cursor: ObservationCursorSchema.nullable() }).strict().optional(),
  relationships_truncated: external_exports.boolean().optional(),
  depends_on: external_exports.array(DependencyRefSchema).max(1024),
  invalidated_by: external_exports.array(external_exports.string().max(512)).max(256)
}).strict();
var ConventionDeliverySchema = external_exports.object({
  advisory: external_exports.literal(true),
  items: external_exports.array(external_exports.object({ ref: StateRefSchema, key: external_exports.string(), conflict: external_exports.boolean(), currentness: external_exports.enum(["recorded", "stale"]) }).strict()).max(16),
  truncated: external_exports.boolean()
}).strict();
var ReadResponseSchema = external_exports.object({
  conventions: ConventionDeliverySchema.optional(),
  schema: external_exports.literal(STATE_READ_VERSION),
  receipt_id: external_exports.string().regex(/^hdr_[a-f0-9]{24}$/).describe("the delivery envelope's receipt"),
  scope: ScopeSchema,
  state_of_record: StateOfRecordSchema.nullable(),
  /** Scopes the principal asked about but is not granted — named, never silently dropped. */
  denied_scopes: external_exports.array(ScopeSchema).max(64).default([]),
  /** The records behind every ref in `state_of_record`, by id, so a consumer can answer from
   *  the drawer without a second lookup. Additive; absent when there is no subject. */
  records: external_exports.record(external_exports.string(), external_exports.record(external_exports.string(), external_exports.unknown())).optional(),
  /** Union read (additive): the partitions actually read, primary first. Absent on a
   *  single-partition read. */
  scopes: external_exports.array(ScopeSchema).max(64).optional(),
  /** Union read (additive): one delivery receipt per partition read; `receipt_id` above stays
   *  the primary's. */
  receipts: external_exports.array(external_exports.object({ scope: ScopeSchema, receipt_id: external_exports.string().regex(/^hdr_[a-f0-9]{24}$/) }).strict()).max(64).optional()
}).strict();
var WriteRequestSchema = external_exports.object({
  schema: external_exports.literal(STATE_WRITE_VERSION),
  principal: PrincipalSchema,
  scope: ScopeSchema,
  facet: external_exports.enum(STATE_FACETS),
  record: external_exports.record(external_exports.string(), external_exports.unknown()),
  idempotency_key: external_exports.string().min(8).max(256),
  expected_version: external_exports.union([external_exports.string().max(256), external_exports.number().int().nonnegative()]).nullable().default(null),
  supersedes: external_exports.string().max(2048).optional(),
  /** Why this write happened, when it is not the writer's own doing (additive): an external
   *  source moved. A derived record written back as `stale` with this cause emits an
   *  `invalidated` change naming the pointer — the `changed` facet, finally written by someone. */
  cause: external_exports.object({ kind: external_exports.literal("external"), ref: ExternalRefSchema }).strict().optional()
}).strict();
var DURABILITY = ["pushed", "committed", "local"];
var WriteResultSchema = external_exports.object({
  schema: external_exports.literal(STATE_WRITE_VERSION),
  record_id: external_exports.string().min(1).max(2048),
  record_hash: external_exports.string().regex(SHA256),
  durability: external_exports.enum(DURABILITY),
  outcome: external_exports.enum(["created", "updated", "replayed", "superseded"]),
  conflict: external_exports.object({ incumbent_id: external_exports.string().max(2048), reason: external_exports.string().max(512) }).strict().nullable().default(null),
  /** The record as stored (after normalization and identity derivation), so a writer can verify
   *  what landed without a second lookup. Additive. */
  record: external_exports.record(external_exports.string(), external_exports.unknown()).optional()
}).strict();
var CaptureBatchResultSchema = external_exports.object({
  schema: external_exports.literal(STATE_CAPTURE_BATCH_VERSION),
  results: external_exports.array(external_exports.discriminatedUnion("status", [
    external_exports.object({ index: external_exports.number().int(), status: external_exports.literal("saved"), result: WriteResultSchema }).strict(),
    external_exports.object({ index: external_exports.number().int(), status: external_exports.literal("refused"), code: external_exports.string(), message: external_exports.string() }).strict()
  ])).max(32),
  reviews: external_exports.array(external_exports.discriminatedUnion("status", [
    external_exports.object({ index: external_exports.number().int(), status: external_exports.literal("saved"), result: WriteResultSchema }).strict(),
    external_exports.object({ index: external_exports.number().int(), status: external_exports.literal("refused"), code: external_exports.string(), message: external_exports.string() }).strict()
  ])).max(32).optional()
}).strict();
var SubscribeRequestSchema = external_exports.object({
  schema: external_exports.literal(STATE_SUBSCRIBE_VERSION),
  principal: PrincipalSchema,
  scope: ScopeSchema,
  after_seq: external_exports.number().int().nonnegative(),
  subjects: external_exports.array(external_exports.string().max(512)).max(256).optional(),
  facets: external_exports.array(external_exports.enum(STATE_FACETS)).max(STATE_FACETS.length).optional()
}).strict();
var ChangeEventSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(STATE_SUBSCRIBE_VERSION),
  seq: external_exports.number().int().positive(),
  at: external_exports.string().regex(ISO),
  scope: ScopeSchema,
  facet: external_exports.enum(STATE_FACETS),
  record_id: external_exports.string().min(1).max(2048),
  record_hash: external_exports.string().regex(SHA256),
  change: external_exports.enum(["created", "updated", "superseded", "retired", "invalidated"]),
  /** The record's subject (entity id / topic / external object key), so a subscriber can
   *  filter by what it holds without reading every record. Optional: legacy facets may lack one. */
  subject: external_exports.string().max(512).optional(),
  invalidates: external_exports.array(external_exports.string().max(512)).max(256).default([]),
  cause: external_exports.union([
    external_exports.object({ kind: external_exports.literal("receipt"), receipt_id: external_exports.string().regex(/^nrc_[a-f0-9]{24}$/) }).strict(),
    external_exports.object({ kind: external_exports.literal("external"), ref: ExternalRefSchema }).strict(),
    external_exports.object({ kind: external_exports.literal("write"), principal: external_exports.string().regex(TOKEN) }).strict()
  ]).optional()
}).strict();
var RecordsRequestSchema = external_exports.object({
  schema: external_exports.literal(STATE_RECORDS_VERSION),
  principal: PrincipalSchema,
  scope: ScopeSchema,
  ids: external_exports.array(external_exports.string().min(1).max(2048)).min(1).max(256)
}).strict();
var RecordsResponseSchema = external_exports.object({
  schema: external_exports.literal(STATE_RECORDS_VERSION),
  scope: ScopeSchema,
  records: external_exports.record(external_exports.string(), external_exports.record(external_exports.string(), external_exports.unknown())),
  facets: external_exports.record(external_exports.string(), external_exports.enum(STATE_FACETS)),
  missing: external_exports.array(external_exports.string().max(2048)).default([]),
  denied: external_exports.array(external_exports.string().max(2048)).default([])
}).strict();
var CapabilityNegotiationSchema = external_exports.object({
  protocol: external_exports.literal(STATE_CONTRACT_VERSION),
  capabilities: external_exports.array(external_exports.string().max(128)).max(64)
}).strict();
var idFrom = (prefix, seed) => `${prefix}_${createHash("sha256").update(JSON.stringify(canonicalize(seed))).digest("hex").slice(0, 24)}`;
function actionReceiptId(r) {
  return idFrom("nrc", { scope: r.scope, actor: r.actor, action_kind: r.action_kind, target: { system: r.target.system, object_type: r.target.object_type, object_key: r.target.object_key }, request_fingerprint: r.request_fingerprint, idempotency_key: r.idempotency_key ?? null });
}
function commitmentId(c) {
  return idFrom("ncm", { scope: c.scope, subject: c.subject, title: c.title.trim(), owner: c.owner, due: c.due });
}
function conventionId(c) {
  return idFrom("ncv", { scope: c.scope, key: c.key, value: c.value.trim(), sources: c.sources.map(stateHash).sort(compareCodeUnits) });
}
function derivedId(d) {
  if (/^agent-capture\/1:[a-f0-9]{64}$/.test(d.transform_version)) {
    return idFrom("nds", { scope: d.scope, subject: d.subject, transform_version: d.transform_version });
  }
  return idFrom("nds", { scope: d.scope, subject: d.subject, transform_version: d.transform_version, dependencies: d.dependencies.map((dep) => stateHash(dep)).sort(compareCodeUnits) });
}
var grantKey = (scope) => scopePath(scope);
function isHumanConfirmed2(record) {
  const source = record?.provenance?.source;
  return typeof source === "string" && isHumanConfirmed(source);
}
function assertReadWithinGrants(principal, response) {
  const granted2 = new Set(principal.grants.map(grantKey));
  if (!granted2.has(grantKey(response.scope))) throw new Error(`read response scope ${grantKey(response.scope)} is outside the principal's grants`);
  const refs = response.state_of_record ? [...response.state_of_record.current, ...response.state_of_record.in_force, ...response.state_of_record.done, ...response.state_of_record.observed ?? []] : [];
  refs.push(...response.conventions?.items.map((item) => item.ref) ?? []);
  for (const ref of refs) {
    if (!granted2.has(grantKey(ref.scope))) throw new Error(`state ref ${ref.id} in scope ${grantKey(ref.scope)} leaked outside the principal's grants`);
  }
  for (const denied of response.denied_scopes) {
    if (granted2.has(grantKey(denied))) throw new Error(`denied scope ${grantKey(denied)} is actually granted \u2014 the response is inconsistent`);
  }
  for (const read of response.scopes ?? []) {
    if (!granted2.has(grantKey(read))) throw new Error(`read scope ${grantKey(read)} is outside the principal's grants`);
  }
  for (const receipt of response.receipts ?? []) {
    if (!granted2.has(grantKey(receipt.scope))) throw new Error(`receipt for scope ${grantKey(receipt.scope)} is outside the principal's grants`);
  }
}
function assertWriteWellFormed(request) {
  if (!request.principal.grants.some((g) => grantKey(g) === grantKey(request.scope))) throw new Error("write scope is outside the principal's grants");
  const record = request.record;
  if (!record.provenance || typeof record.provenance !== "object") throw new Error("write record lacks provenance");
  if (ScopeSchema.safeParse(record.scope).success && stateHash(record.scope) !== stateHash(request.scope)) throw new Error("write record scope disagrees with the request scope");
}
function assertDerivedState(d) {
  if (d.dependencies.length === 0) throw new Error("derived state without dependencies is not state");
  if (stateHash(d.content) !== d.content_hash) throw new Error("derived state content hash does not match its content");
  assertFieldProvenance(d);
  if (d.transform_version.startsWith(CAPTURE_TRANSFORM)) {
    const content = external_exports.object({
      schema: external_exports.literal("nuryel.observation-content/1"),
      statement: CaptureRequestSchema.shape.statement,
      relevance: CaptureRequestSchema.shape.relevance,
      evidence: external_exports.array(external_exports.object({ source: external_exports.string(), excerpt: external_exports.string().min(1).max(1200) }).strict()).min(1).max(8),
      captured_by: PrincipalSchema.shape.id
    }).strict().parse(JSON.parse(d.content));
    if (d.state === "current") throw new Error("capture observations cannot assert currentness; publish a separately revalidated summary");
    if (captureTransform(d.scope, d.subject, content.statement, content.evidence) !== d.transform_version) throw new Error("capture identity does not match its assertion and evidence");
    const pointers = new Set(d.dependencies.filter((dep) => dep.kind === "external").map((dep) => externalKey(dep.ref)));
    if (content.evidence.some((e) => !pointers.has(e.source))) throw new Error("capture evidence lacks its external dependency");
  }
}

// src/store/changeLedger.ts
import { mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createHash as createHash2 } from "node:crypto";
var LEDGER_SCHEMA_VERSION = "nuryel.ledger/1";
var CHANGES_DIR = "changes";
var IdempotencyEntrySchema = external_exports.object({
  record_id: external_exports.string().min(1),
  /** Hash of the record ON FILE (what reads, events and refs see). */
  record_hash: external_exports.string(),
  /** Hash of the normalized payload as the writer sent it (additive). The store may enrich a
   *  record on put (a private-mode decision gains `valid_from`), so a replay is recognized by
   *  the payload it re-sends, while `record_hash` stays the truth a reader can verify. */
  payload_hash: external_exports.string().optional(),
  facet: external_exports.string(),
  seq: external_exports.number().int().nonnegative(),
  at: external_exports.string()
}).strict();
var LedgerSchema = external_exports.object({
  schema: external_exports.literal(LEDGER_SCHEMA_VERSION),
  scope: ScopeSchema,
  head_seq: external_exports.number().int().nonnegative(),
  /** Events below this seq were compacted away, or were invalidated by a merge that renumbered
   *  them (see `mergeLedgers`). `events` starts at floor_seq + 1. A subscriber whose cursor is
   *  below the floor must resynchronize (the contract's gap rule, made explicit). */
  floor_seq: external_exports.number().int().nonnegative().default(0),
  events: external_exports.array(ChangeEventSchema),
  idempotency: external_exports.record(external_exports.string(), IdempotencyEntrySchema).default({})
}).strict();
var validatedSnapshots = /* @__PURE__ */ new Map();
var MAX_CACHED_LEDGERS = 4;
var MAX_CACHED_CHARACTERS = 1024 * 1024;
function ledgerFile(hunchDir, scope) {
  const safe = scope.id.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
  const tag = createHash2("sha256").update(scopePath(scope)).digest("hex").slice(0, 8);
  return join(hunchDir, CHANGES_DIR, `${scope.kind}-${safe}-${tag}.json`);
}
function emptyLedger(scope) {
  return { schema: LEDGER_SCHEMA_VERSION, scope, head_seq: 0, floor_seq: 0, events: [], idempotency: {} };
}
function readLedger(hunchDir, scope) {
  const file = resolve(ledgerFile(hunchDir, scope));
  const text = readStoreArtifact(hunchDir, [CHANGES_DIR, basename(file)]);
  if (text === null) {
    validatedSnapshots.delete(file);
    return emptyLedger(scope);
  }
  const cached = validatedSnapshots.get(file);
  if (cached?.text === text && cached.scope === scopePath(scope)) {
    validatedSnapshots.delete(file);
    validatedSnapshots.set(file, cached);
    return JSON.parse(cached.normalized);
  }
  validatedSnapshots.delete(file);
  const raw = JSON.parse(text);
  const ledger = LedgerSchema.parse(raw);
  if (scopePath(ledger.scope) !== scopePath(scope)) throw new Error(`ledger ${file} belongs to scope ${scopePath(ledger.scope)}, not ${scopePath(scope)}`);
  let expected = ledger.floor_seq + 1;
  for (const event of ledger.events) {
    if (event.seq !== expected) throw new Error(`ledger ${file} is not contiguous at seq ${event.seq} (expected ${expected})`);
    expected += 1;
  }
  if (ledger.head_seq !== ledger.floor_seq + ledger.events.length) throw new Error(`ledger ${file} head_seq ${ledger.head_seq} disagrees with floor ${ledger.floor_seq} + ${ledger.events.length} events`);
  if (text.length <= MAX_CACHED_CHARACTERS) {
    while (validatedSnapshots.size >= MAX_CACHED_LEDGERS) validatedSnapshots.delete(validatedSnapshots.keys().next().value);
    validatedSnapshots.set(file, { text, normalized: JSON.stringify(ledger), scope: scopePath(scope) });
  }
  return ledger;
}
function writeLedger(hunchDir, ledger) {
  writeValidatedLedger(hunchDir, LedgerSchema.parse(ledger));
}
function writeValidatedLedger(hunchDir, ledger) {
  const file = storeArtifactPath(hunchDir, CHANGES_DIR, basename(ledgerFile(hunchDir, ledger.scope)));
  mkdirSync(storeArtifactPath(hunchDir, CHANGES_DIR), { recursive: true });
  writeFileAtomic(file, JSON.stringify(ledger, null, 2) + "\n");
}
function appendChanges(hunchDir, scope, changes, idempotency, at = (/* @__PURE__ */ new Date()).toISOString(), current) {
  const ledger = current ?? readLedger(hunchDir, scope);
  if (scopePath(ledger.scope) !== scopePath(scope)) throw new Error("cached ledger belongs to another scope");
  const appended = [];
  for (const change of changes) {
    const event = ChangeEventSchema.parse({ schema: "nuryel.state.subscribe/1", seq: ledger.head_seq + 1, at, scope, ...change });
    ledger.events.push(event);
    ledger.head_seq = event.seq;
    appended.push(event);
  }
  if (idempotency) {
    ledger.idempotency[idempotency.key] = IdempotencyEntrySchema.parse({ ...idempotency.entry, seq: ledger.head_seq, at });
  }
  writeValidatedLedger(hunchDir, ledger);
  return appended;
}
function latestSeqFor(ledger, recordId) {
  for (let i = ledger.events.length - 1; i >= 0; i--) {
    if (ledger.events[i].record_id === recordId) return ledger.events[i].seq;
  }
  return 0;
}
function compactLedger(hunchDir, scope, opts = {}) {
  const keep = Math.max(0, Math.floor(opts.keep ?? 1e3));
  const ledger = readLedger(hunchDir, scope);
  const dropped = Math.max(0, ledger.events.length - keep);
  if (dropped === 0) return { dropped: 0, floor_seq: ledger.floor_seq, head_seq: ledger.head_seq };
  ledger.events = ledger.events.slice(dropped);
  ledger.floor_seq = ledger.head_seq - ledger.events.length;
  writeLedger(hunchDir, ledger);
  return { dropped, floor_seq: ledger.floor_seq, head_seq: ledger.head_seq };
}
var eventIdentity = (e) => [e.change, e.facet, e.record_id, e.record_hash, e.at, e.cause ? JSON.stringify(e.cause) : ""].join("|");
var byTimeThenIdentity = (a, b) => {
  const ta = Date.parse(a.at), tb = Date.parse(b.at);
  if (Number.isNaN(ta) !== Number.isNaN(tb)) return Number.isNaN(ta) ? 1 : -1;
  if (!Number.isNaN(ta) && ta !== tb) return ta < tb ? -1 : 1;
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  const ka = eventIdentity(a), kb = eventIdentity(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
};
function interleave(a, b) {
  const posA = new Map(a.map((e, i2) => [eventIdentity(e), i2]));
  const posB = new Map(b.map((e, i2) => [eventIdentity(e), i2]));
  const emitted = /* @__PURE__ */ new Set();
  const out = [];
  const emit = (e) => {
    emitted.add(eventIdentity(e));
    out.push(e);
  };
  let i = 0, j = 0;
  for (; ; ) {
    while (i < a.length && emitted.has(eventIdentity(a[i]))) i++;
    while (j < b.length && emitted.has(eventIdentity(b[j]))) j++;
    if (i >= a.length) {
      for (; j < b.length; j++) if (!emitted.has(eventIdentity(b[j]))) emit(b[j]);
      break;
    }
    if (j >= b.length) {
      for (; i < a.length; i++) if (!emitted.has(eventIdentity(a[i]))) emit(a[i]);
      break;
    }
    const x = a[i], y = b[j];
    const kx = eventIdentity(x), ky = eventIdentity(y);
    if (kx === ky) {
      emit(x);
      continue;
    }
    const xLaterInB = (posB.get(kx) ?? -1) > j;
    const yLaterInA = (posA.get(ky) ?? -1) > i;
    if (xLaterInB && !yLaterInA) emit(y);
    else if (yLaterInA && !xLaterInB) emit(x);
    else emit(byTimeThenIdentity(x, y) <= 0 ? x : y);
  }
  return out;
}
function uniqueByIdentity(events) {
  const seen = /* @__PURE__ */ new Set();
  return events.filter((e) => {
    const k = eventIdentity(e);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function mergeLedgers(base, ours, theirs) {
  if (scopePath(ours.scope) !== scopePath(theirs.scope)) throw new Error("ledgers for different scopes cannot be merged");
  const oursEvents = uniqueByIdentity(ours.events);
  const theirsEvents = uniqueByIdentity(theirs.events);
  const ourIdentities = new Set(oursEvents.map(eventIdentity));
  const theirIdentities = new Set(theirsEvents.map(eventIdentity));
  const baseOnly = uniqueByIdentity((base?.events ?? []).filter((e) => {
    const key = eventIdentity(e);
    return !ourIdentities.has(key) && !theirIdentities.has(key) && e.seq > ours.floor_seq && e.seq > theirs.floor_seq;
  }));
  const merged = interleave(interleave(oursEvents, theirsEvents), baseOnly);
  const conflicts = [];
  const theirSeqs = new Map(theirsEvents.map((e) => [eventIdentity(e), e.seq]));
  const ourSeqs = new Map(oursEvents.map((e) => [eventIdentity(e), e.seq]));
  let floor = Math.max(base?.floor_seq ?? 0, ours.floor_seq, theirs.floor_seq);
  const renumbers = merged.some((e, i) => {
    const k = eventIdentity(e);
    const seq = floor + i + 1;
    return (ourSeqs.get(k) ?? seq) !== seq || (theirSeqs.get(k) ?? seq) !== seq;
  });
  if (renumbers) floor = Math.max(floor, Math.max(ours.head_seq, theirs.head_seq) + 1);
  const events = merged.map((e, i) => ({ ...e, seq: floor + i + 1 }));
  const idempotency = { ...base?.idempotency ?? {}, ...theirs.idempotency, ...ours.idempotency };
  for (const [key, entry] of Object.entries(theirs.idempotency)) {
    const mine = ours.idempotency[key];
    if (mine && mine.record_id !== entry.record_id) conflicts.push(`idempotency key ${key}: ours ${mine.record_id}, theirs ${entry.record_id} (kept ours)`);
  }
  for (const key of Object.keys(idempotency)) {
    const entry = idempotency[key];
    const at = events.find((e) => e.record_id === entry.record_id && e.record_hash === entry.record_hash);
    idempotency[key] = { ...entry, seq: at ? at.seq : Math.min(entry.seq, floor + events.length) };
  }
  return { ledger: { schema: LEDGER_SCHEMA_VERSION, scope: ours.scope, floor_seq: floor, head_seq: floor + events.length, events, idempotency }, conflicts };
}

// src/core/conventionDelivery.ts
function conventionCurrentness(record, resolve2, now = Date.now()) {
  if (record.status === "stale" || record.status === "withdrawn" || record.valid_to !== null || Date.parse(record.valid_from) > now || Date.parse(record.review_by) <= now) return "stale";
  for (const source of record.sources) if (source.kind === "record") {
    const held = resolve2?.(source.id, source.scope ?? record.scope);
    if (!held || stateHash(held) !== source.record_hash || held.valid_to != null || held.state === "stale" || held.status === "stale" || held.status === "withdrawn") return "stale";
  }
  return "recorded";
}
function conventionDelivery(records, resolve2, verified) {
  const currentness = (record) => verified?.get(record.id) ?? conventionCurrentness(record, resolve2);
  const candidates = [...new Map(records.map((r) => [r.id, r])).values()].filter((r) => r.valid_to === null && r.status !== "withdrawn").sort((a, b) => compareCodeUnits(a.key, b.key) || compareCodeUnits(scopePath(a.scope), scopePath(b.scope)) || compareCodeUnits(a.id, b.id));
  if (!candidates.length) return void 0;
  const values = /* @__PURE__ */ new Map();
  for (const record of candidates) if (currentness(record) !== "stale") {
    const set = values.get(record.key) ?? /* @__PURE__ */ new Set();
    set.add(record.value);
    values.set(record.key, set);
  }
  let bytes = 0;
  const selected = [];
  for (const record of candidates) {
    const size = Buffer.byteLength(JSON.stringify(record));
    if (selected.length >= 16 || bytes + size > 16384) break;
    selected.push(record);
    bytes += size;
  }
  return { advisory: true, items: selected.map((record) => ({
    ref: { facet: "conventions", id: record.id, record_hash: stateHash(record), scope: record.scope },
    key: record.key,
    currentness: currentness(record),
    conflict: (values.get(record.key)?.size ?? 0) > 1
  })), truncated: selected.length < candidates.length };
}
function conventionSupplements(records, resolve2) {
  const delivery = conventionDelivery(records, resolve2);
  if (!delivery) return [];
  const byId = new Map(records.map((r) => [r.id, r]));
  return [
    {
      id: "explicit-conventions",
      kind: "conventions",
      priority: 424,
      text: `EXPLICIT CONVENTIONS \u2014 advisory; scope is context, never precedence or policy authority. Resolve conflicting values before acting.${delivery.truncated || delivery.items.length > 8 ? " Delivery is incomplete; more records exist." : ""}`
    },
    ...delivery.items.slice(0, 8).map((item, i) => {
      const record = byId.get(item.ref.id);
      return {
        id: record.id,
        kind: "convention",
        priority: 423 - i,
        text: `${scopePath(record.scope)} \xB7 ${record.key} \xB7 ${record.status}/${item.currentness}${item.conflict ? " \xB7 CONFLICT" : ""}: ${record.value.slice(0, 300)} (revision ${item.ref.record_hash}; sources ${record.sources.length}; review by ${record.review_by})`
      };
    })
  ];
}

// src/store/stateError.ts
var StateRefusal = class extends Error {
  constructor(code, message, conflict = null) {
    super(message);
    this.code = code;
    this.conflict = conflict;
    this.name = "StateRefusal";
  }
  code;
  conflict;
};

// src/store/statePartition.ts
import { basename as basename2, join as join2 } from "node:path";
import { existsSync, readFileSync } from "node:fs";
var TOKEN2 = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,199}$/;
function partitionDeclarationOf(store) {
  const declared = join2(hunchPaths(store.publicRoot).hunch, "partition.json");
  if (existsSync(declared)) {
    const parsed = PartitionDeclarationSchema.safeParse(JSON.parse(readFileSync(declared, "utf8")));
    if (!parsed.success) throw new StateRefusal("unsupported", `${declared} does not declare a supported partition scope or capabilities`);
    return parsed.data;
  }
  const raw = basename2(store.publicRoot).replace(/[^A-Za-z0-9._:@+-]/g, "-").replace(/^[^A-Za-z0-9]+/, "");
  const id = TOKEN2.test(raw) ? raw : "repository";
  return { kind: "repository", id };
}
function partitionOf(store) {
  const declaration = partitionDeclarationOf(store);
  return { kind: declaration.kind, id: declaration.id };
}
var recordScope = (record, repo) => {
  const parsed = ScopeSchema.safeParse(record.scope);
  return parsed.success ? parsed.data : repo;
};

// src/store/stateAccess.ts
function createStateAccess(store, principal, opts = {}) {
  const repo = partitionOf(store), grants = new Set(principal.grants.map(scopePath));
  const sources = [.../* @__PURE__ */ new Set([store, ...opts.additionalStores ?? []])].map((source) => ({ source, scope: partitionDeclarationOf(source) }));
  const restricted = !!opts.requireVisibility || sources.some((source) => !!source.scope.required_capabilities?.length);
  const recordScopes = /* @__PURE__ */ new WeakMap();
  const scoped = (record) => recordScopes.get(record) ?? recordScope(record, repo);
  const baseAllows = (record, mode = "read") => grants.has(scopePath(scoped(record))) && visibilityAllows(record, principal.id, mode);
  const lookup = /* @__PURE__ */ new Map();
  function find(id) {
    const cached = lookup.get(id);
    if (cached) return cached;
    const found = [];
    for (const { source, scope } of sources) for (const facet of STATE_FACETS) {
      let record;
      if (facet === "derived" || facet === "receipts" || facet === "commitments") {
        const prefix = { derived: "nds", receipts: "nrc", commitments: "ncm" }[facet];
        if (!new RegExp(`^${prefix}_[a-f0-9]{24}$`).test(id)) continue;
        record = source.getStateDirect(facet, id, "private") ?? source.getStateDirect(facet, id, "public");
      } else record = source.getRec(facet, id);
      if (record) {
        const value = record;
        recordScopes.set(value, recordScope(value, scope));
        found.push(value);
      }
    }
    lookup.set(id, found);
    return found;
  }
  function referencesVisible(root) {
    const queue = [root], visited = /* @__PURE__ */ new Set();
    for (let i = 0; i < queue.length; i++) {
      const record = queue[i];
      if (!record || typeof record !== "object" || visited.has(record)) continue;
      visited.add(record);
      if (i > 0 && (!visibilityAllows(record, principal.id) || restricted && !baseAllows(record))) return false;
      const own = scoped(record);
      const values = [{ value: record }];
      while (values.length) {
        const { value, field } = values.pop();
        if (field === "visibility" || field === "id") continue;
        if (typeof value === "string") {
          queue.push(...find(value));
          continue;
        }
        if (Array.isArray(value)) {
          for (const child of value) values.push({ value: child });
          continue;
        }
        if (!value || typeof value !== "object") continue;
        const ref = value;
        if (ref.kind === "record" && typeof ref.id === "string") {
          const scope = recordScope(ref, own), matches = find(ref.id).filter((candidate) => scopePath(scoped(candidate)) === scopePath(scope));
          if (restricted && (!grants.has(scopePath(scope)) || !matches.length)) return false;
          queue.push(...matches);
          continue;
        }
        for (const [name, child] of Object.entries(ref)) values.push({ value: child, field: name });
      }
    }
    return true;
  }
  const canRead = (record) => !!record && baseAllows(record) && referencesVisible(record);
  return { restricted, canRead, referencesVisible, canWrite: (record) => canRead(record) && baseAllows(record, "write") };
}

// src/store/stateBinding.ts
import { join as join3 } from "node:path";
var LEGACY_FACETS = /* @__PURE__ */ new Set(["decisions", "constraints", "bugs", "findings"]);
var SubscribeResponseSchema = external_exports.object({
  schema: external_exports.literal(STATE_SUBSCRIBE_VERSION),
  scope: ScopeSchema,
  /** The scope's newest seq — the caller's cursor for the next call, whatever filters applied. */
  head_seq: external_exports.number().int().nonnegative(),
  events: external_exports.array(ChangeEventSchema),
  /** True when facet / subject filters were applied: `events` is then a subsequence and
   *  assertChangeSequence does not apply; `head_seq` remains the cursor. */
  filtered: external_exports.boolean(),
  /** Events below this seq were compacted away. */
  floor_seq: external_exports.number().int().nonnegative().default(0),
  /** True when `after_seq` was below the floor: the caller's cursor is stale, the events returned
   *  start at the floor, and the caller must rebuild what it holds from a read. */
  resync: external_exports.boolean().default(false)
}).strict();
function capabilities(store) {
  const own = partitionOf(store);
  const partitions = store.hasPrivate ? ["organization", "team", "user", "repository"] : [own.kind];
  return { protocol: STATE_CONTRACT_VERSION, capabilities: [...STATE_CAPABILITIES], repository: own, partitions };
}
var granted = (principal, scope) => principal.grants.some((g) => scopePath(g) === scopePath(scope));
function stateHomeFor(store, scope) {
  const own = partitionOf(store);
  if (scopePath(scope) === scopePath(own)) {
    if (store.memoryPolicyProblem) throw new StateRefusal("no-partition-home", `${store.memoryPolicyProblem}, so the memory policy cannot be read and ${scopePath(scope)} has no known home; fix the file (\`hunch doctor\` names the problem)`);
    if (store.memoryPolicy.home === "overlay" && (!store.hasPrivate || !store.privateDir)) {
      throw new StateRefusal("no-partition-home", `the memory policy in .hunch/config.json homes ${scopePath(scope)} in the overlay, but no overlay is configured on this machine; configure one with \`hunch private <dir>\`, \`hunch shared --repo <url>\`, or HUNCH_PRIVATE_DIR`);
    }
    const home = store.captureHome(false, null);
    return { home, hunchDir: home === "private" ? store.privateDir : hunchPaths(store.publicRoot).hunch, isPrivate: false };
  }
  if (scope.kind === "repository") throw new StateRefusal("unsupported", `this store serves ${scopePath(own)}, not ${scopePath(scope)}`);
  if (!store.hasPrivate || !store.privateDir) {
    throw new StateRefusal("no-partition-home", `${scope.kind} partitions never ride a repository; configure an overlay (hunch private / hunch shared) to hold ${scopePath(scope)}`);
  }
  return { home: "private", hunchDir: store.privateDir, isPrivate: true };
}
function refOf(facet, record, scope) {
  return { facet, id: record.id, record_hash: stateHash(record), scope };
}
function survivorOf(byId, entity) {
  let current = entity;
  const seen = /* @__PURE__ */ new Set([current.id]);
  while (current.lifecycle === "retired" && current.merged_into) {
    const next = byId.get(current.merged_into);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    current = next;
  }
  return current;
}
function entityIndex(store, principal, repo, canRead = () => true) {
  const byId = /* @__PURE__ */ new Map();
  for (const e of store.recs("entities")) if (granted(principal, recordScope(e, repo)) && canRead(e)) byId.set(e.id, e);
  const survivor = (e) => survivorOf(byId, e);
  const byKey = /* @__PURE__ */ new Map();
  const bySubject = /* @__PURE__ */ new Map();
  for (const e of byId.values()) {
    const stands = e.lifecycle === "active" ? e : e.lifecycle === "retired" && e.merged_into ? survivor(e) : null;
    if (!stands || stands.lifecycle !== "active") continue;
    for (const ref of e.refs) {
      if (!byKey.has(externalKey(ref)) || e.lifecycle === "active") byKey.set(externalKey(ref), stands);
      if (!bySubject.has(subjectOfRef(ref)) || e.lifecycle === "active") bySubject.set(subjectOfRef(ref), stands);
    }
  }
  return { byKey, bySubject, byId, survivor };
}
function subjectAliases(store, principal, repo, subject, canRead) {
  const aliases = /* @__PURE__ */ new Set([subject]);
  const { bySubject, byId, survivor } = entityIndex(store, principal, repo, canRead);
  const named = bySubject.get(subject) ?? byId.get(subject);
  if (!named) return aliases;
  const stands = survivor(named);
  if (stands.lifecycle !== "active") return aliases;
  for (const e of byId.values()) {
    if (e.id !== stands.id && survivor(e).id !== stands.id) continue;
    aliases.add(e.id);
    for (const ref of e.refs) aliases.add(subjectOfRef(ref));
  }
  return aliases;
}
function readState(store, input, options = {}) {
  const request = ReadRequestSchema.parse(input);
  if (!granted(request.principal, request.scope)) throw new StateRefusal("outside-grants", `scope ${scopePath(request.scope)} is outside the principal's grants`);
  if (request.observed_page && (request.subject === void 0 || request.scopes !== void 0 || request.facets && !request.facets.includes("derived"))) {
    throw new StateRefusal("malformed", "observation pages require a subject, the derived facet and a single partition without scopes");
  }
  const repo = partitionOf(store);
  const facets = new Set(request.facets ?? STATE_FACETS);
  const target = request.task ?? request.subject ?? scopePath(request.scope);
  const access = createStateAccess(store, request.principal, options);
  const conventions = facets.has("conventions") ? store.recs("conventions").filter((r) => access.canRead(r) && scopePath(r.scope) === scopePath(request.scope)) : [];
  const resolveConventionSource = (id, scope) => {
    for (const source of [store, ...options.additionalStores ?? []]) {
      const record = findRecord(source, id)?.record;
      if (record && scopePath(recordScope(record, partitionOf(source))) === scopePath(scope) && access.canRead(record)) return record;
    }
    return void 0;
  };
  const conventionView = conventionDelivery(conventions, resolveConventionSource);
  const ctx = store.assembleContext(target, request.budget_tokens ?? 1500, { canRead: (r) => access.canRead(r) && !store.isPersonalId(r.id) });
  const envelope = buildDeliveryEnvelope(ctx, {
    root: store.publicRoot,
    symbols: store.recs("symbols").filter(access.canRead),
    components: store.recs("components").filter(access.canRead),
    decisionCorpus: store.told().filter(access.canRead),
    profile: request.profile ?? "builder",
    supplements: conventionSupplements(conventions, resolveConventionSource)
  });
  let stateOfRecord = null;
  const records = {};
  for (const item of conventionView?.items ?? []) records[item.ref.id] = conventions.find((r) => r.id === item.ref.id);
  const denied = /* @__PURE__ */ new Map();
  for (const s of request.scopes ?? []) if (!granted(request.principal, s)) denied.set(scopePath(s), s);
  if (request.subject !== void 0) {
    const subject = request.subject;
    const aliases = subjectAliases(store, request.principal, repo, subject, access.canRead);
    const isSubject = (s) => s !== void 0 && aliases.has(s);
    const linkedObservations = /* @__PURE__ */ new Map();
    for (const r of store.recs("relationships")) {
      if (!access.canRead(r) || !granted(request.principal, r.scope) || scopePath(r.scope) !== scopePath(request.scope)) continue;
      if (r.type !== "observation_about" || r.lifecycle === "retired" || !isSubject(r.to) || !r.observation_hash) continue;
      const hashes = linkedObservations.get(r.from) ?? /* @__PURE__ */ new Set();
      hashes.add(r.observation_hash);
      linkedObservations.set(r.from, hashes);
    }
    const current = [];
    const inForce = [];
    const done = [];
    const observations = [];
    let relationshipsTruncated = false;
    const dependsOn = [];
    const invalidatedBy = /* @__PURE__ */ new Set();
    const admit = (facet, record) => {
      const scope = recordScope(record, repo);
      if (!granted(request.principal, scope)) {
        denied.set(scopePath(scope), scope);
        return null;
      }
      return access.canRead(record) ? scope : null;
    };
    const keep = (facet, record, scope) => {
      records[record.id] = record;
      return refOf(facet, record, scope);
    };
    if (facets.has("decisions")) for (const d of store.told()) {
      if (!sameTopic(d.topic, subject) && d.id !== subject) continue;
      const scope = admit("decisions", d);
      if (!scope) continue;
      if (isLive(d)) current.push(keep("decisions", d, scope));
    }
    if (facets.has("constraints")) for (const c of store.recs("constraints")) {
      if (c.id !== subject && !c.scope.includes(subject)) continue;
      const scope = admit("constraints", c);
      if (!scope) continue;
      if (c.status !== "retired" && c.valid_to == null) inForce.push(keep("constraints", c, scope));
    }
    if (facets.has("receipts")) for (const r of store.recs("receipts")) {
      const targets = r.id === subject || r.invalidates.some(isSubject) || isSubject(subjectOfRef(r.target));
      if (!targets) continue;
      const scope = admit("receipts", r);
      if (!scope) continue;
      if (r.state === "succeeded" || r.state === "verified") {
        done.push(keep("receipts", r, scope));
        dependsOn.push(...r.rests_on ?? []);
      }
      if (r.invalidates.some(isSubject)) invalidatedBy.add(r.id);
    }
    if (facets.has("commitments")) for (const c of store.recs("commitments")) {
      if (!isSubject(c.subject) && c.id !== subject) continue;
      const scope = admit("commitments", c);
      if (!scope) continue;
      if ((c.status === "open" || c.status === "waiting") && c.valid_to == null) inForce.push(keep("commitments", c, scope));
      else if (c.status === "done" && c.closed_by) done.push(keep("commitments", c, scope));
    }
    if (facets.has("derived")) for (const d of store.recs("derived")) {
      const direct = isSubject(d.subject) || d.id === subject;
      const linked = scopePath(recordScope(d, repo)) === scopePath(request.scope) && linkedObservations.get(d.id)?.has(stateHash(d));
      if (!direct && !linked) continue;
      const scope = admit("derived", d);
      if (!scope) continue;
      if (request.observed_page && scopePath(scope) !== scopePath(request.scope)) continue;
      if (!direct) {
        if (d.state === "unknown" && d.valid_to == null) observations.push(d);
        continue;
      }
      if (d.state === "current" && d.valid_to == null) {
        current.push(keep("derived", d, scope));
        dependsOn.push(...d.dependencies);
      } else if (d.state === "unknown" && d.valid_to == null) observations.push(d);
    }
    if (facets.has("entities")) for (const e of store.recs("entities")) {
      if (!isSubject(e.id)) continue;
      const scope = admit("entities", e);
      if (!scope) continue;
      if (e.lifecycle === "active") current.push(keep("entities", e, scope));
    }
    if (facets.has("relationships")) for (const r of store.recs("relationships")) {
      if (r.lifecycle === "retired") continue;
      if (!isSubject(r.from) && !isSubject(r.to)) continue;
      const scope = admit("relationships", r);
      if (!scope) continue;
      if (current.length >= 256) {
        relationshipsTruncated = true;
        continue;
      }
      current.push(keep("relationships", r, scope));
    }
    observations.sort((a, b) => Date.parse(b.computed_at) - Date.parse(a.computed_at) || a.id.localeCompare(b.id));
    let offset = 0;
    let page;
    if (request.observed_page) {
      const snapshot_hash = stateHash({ scope: request.scope, subject, observations });
      const cursor = request.observed_page.cursor;
      if (cursor && cursor.snapshot_hash !== snapshot_hash) throw new StateRefusal("conflict", "observations changed between pages; restart from the first page");
      offset = cursor?.offset ?? 0;
      if (offset > observations.length) throw new StateRefusal("malformed", "observation cursor is outside this snapshot");
      page = { snapshot_hash, total: observations.length, next_cursor: offset + 64 < observations.length ? { snapshot_hash, offset: offset + 64 } : null };
    }
    const observed = observations.slice(offset, offset + 64).map((d) => keep("derived", d, recordScope(d, repo)));
    stateOfRecord = {
      subject,
      current,
      in_force: inForce,
      done,
      depends_on: dependsOn,
      invalidated_by: [...invalidatedBy].sort(),
      ...relationshipsTruncated ? { relationships_truncated: true } : {},
      ...observed.length || page ? { observed, observed_truncated: observations.length > offset + observed.length } : {},
      ...page ? { observed_page: page } : {}
    };
  }
  const response = ReadResponseSchema.parse({
    schema: STATE_READ_VERSION,
    receipt_id: envelope.receipt_id,
    scope: request.scope,
    state_of_record: stateOfRecord,
    denied_scopes: [...denied.values()],
    ...conventionView ? { conventions: conventionView } : {},
    ...stateOfRecord || conventionView ? { records } : {},
    ...request.scopes ? { scopes: [request.scope], receipts: [{ scope: request.scope, receipt_id: envelope.receipt_id }] } : {}
  });
  assertReadWithinGrants(request.principal, response);
  return { response, envelope };
}
function subjectOf(facet, record) {
  const r = record;
  switch (facet) {
    case "conventions":
      return typeof r.key === "string" ? r.key : void 0;
    case "commitments":
    case "derived":
      return typeof r.subject === "string" ? r.subject : void 0;
    case "entities":
      return typeof r.id === "string" ? r.id : void 0;
    case "relationships":
      return r.type === "observation_about" && typeof r.to === "string" ? r.to : typeof r.from === "string" ? r.from : void 0;
    case "receipts": {
      const t = r.target;
      return t?.object_type && t.object_key ? `${t.object_type}:${t.object_key}` : void 0;
    }
    case "decisions":
      return typeof r.topic === "string" ? r.topic : void 0;
    default:
      return void 0;
  }
}
var EVENT_SUBJECT_MAX = 512;
function eventSubjectOf(facet, record) {
  const subject = subjectOf(facet, record);
  return subject !== void 0 && subject.length <= EVENT_SUBJECT_MAX ? subject : void 0;
}
function facetOfId(id) {
  const prefix = /^([a-z]+)_/.exec(id)?.[1];
  switch (prefix) {
    case "dec":
      return "decisions";
    case "con":
      return "constraints";
    case "bug":
      return "bugs";
    case "fnd":
      return "findings";
    case "ncv":
      return "conventions";
    case "nrc":
      return "receipts";
    case "ncm":
      return "commitments";
    case "nds":
      return "derived";
    case "edge":
      return "relationships";
    default:
      return null;
  }
}
function findRecord(store, id) {
  const facets = facetOfId(id) ? [facetOfId(id)] : [...STATE_FACETS];
  for (const facet of facets) {
    const record = store.sharedRec(facet, id);
    if (record) return { facet, record };
  }
  return null;
}
function assertRestsOn(store, principal, scope, restsOn) {
  const repo = partitionOf(store);
  for (const dep of restsOn) {
    if (dep.kind !== "record") continue;
    const refScope = dep.scope ?? scope;
    if (!granted(principal, refScope)) throw new StateRefusal("outside-grants", `rests_on ${dep.id} points into ${scopePath(refScope)}, which is outside the principal's grants`);
    const found = findRecord(store, dep.id);
    if (!found) {
      const held = scopePath(refScope) === scopePath(scope) || scopePath(refScope) === scopePath(repo) || store.hasPrivate && refScope.kind !== "repository";
      if (held) throw new StateRefusal("conflict", `rests_on ${dep.id} is not on record in ${scopePath(refScope)}: a receipt rests on state that exists; write or re-read it first`, { incumbent_id: dep.id, reason: "rests_on target absent" });
      continue;
    }
    const actualScope = recordScope(found.record, repo);
    if (scopePath(actualScope) !== scopePath(refScope)) throw new StateRefusal("conflict", `rests_on ${dep.id} lives in ${scopePath(actualScope)}, not ${scopePath(refScope)}`, { incumbent_id: dep.id, reason: "rests_on scope mismatch" });
    const actualHash = stateHash(found.record);
    if (actualHash !== dep.record_hash) throw new StateRefusal("conflict", `rests_on ${dep.id} has moved: the record on file hashes ${actualHash}, not ${dep.record_hash} \u2014 re-read it and rest on what is current`, { incumbent_id: dep.id, reason: "rests_on hash mismatch" });
  }
}
function assertClosedBy(store, principal, commitment) {
  if (!commitment.closed_by) return null;
  if (commitment.status !== "done") throw new StateRefusal("malformed", `closed_by names a receipt but status is ${commitment.status}: a commitment closed by a receipt is done`);
  const receipt = store.sharedRec("receipts", commitment.closed_by);
  const scope = receipt ? recordScope(receipt, partitionOf(store)) : null;
  if (!receipt || !scope || !granted(principal, scope)) {
    throw new StateRefusal("conflict", `closed_by ${commitment.closed_by} is not a receipt on record within the principal's grants: a commitment is closed by an action that happened \u2014 write the receipt first, then close with its id`, { incumbent_id: commitment.closed_by, reason: "closed_by receipt absent" });
  }
  if (receipt.state !== "succeeded" && receipt.state !== "verified") {
    throw new StateRefusal("conflict", `closed_by ${commitment.closed_by} is ${receipt.state}, not succeeded or verified: only an action that happened closes a commitment`, { incumbent_id: commitment.closed_by, reason: `closed_by receipt ${receipt.state}` });
  }
  return commitment.closed_by;
}
function assertExternalIdentity(store, principal, scope, facet, record) {
  const repo = partitionOf(store);
  const inPartition = (e) => scopePath(recordScope(e, repo)) === scopePath(scope);
  if (facet === "entities") {
    const entity = record;
    if (entity.merged_into !== void 0) {
      const target = store.recs("entities").find((e) => e.id === entity.merged_into);
      if (!target || !inPartition(target)) throw new StateRefusal("conflict", `merged_into ${entity.merged_into} is not an entity on record in ${scopePath(scope)}: a merge names a survivor that exists \u2014 write it first`, { incumbent_id: entity.merged_into, reason: "merge survivor absent" });
      if (!granted(principal, recordScope(target, repo))) throw new StateRefusal("outside-grants", `merged_into ${entity.merged_into} is outside the principal's grants`);
      if (target.lifecycle !== "active") throw new StateRefusal("conflict", `merged_into ${entity.merged_into} is ${target.lifecycle}${target.merged_into ? ` (merged into ${target.merged_into})` : ""}: the survivor of a merge is an active entity \u2014 merge into the one that stands now`, { incumbent_id: target.merged_into ?? target.id, reason: "merge survivor not active" });
    }
    if (entity.lifecycle !== "active") return;
    const keys = new Set(entity.refs.map(externalKey));
    for (const other of store.recs("entities")) {
      if (other.id === entity.id || other.lifecycle !== "active" || !inPartition(other)) continue;
      const shared = other.refs.map(externalKey).find((k) => keys.has(k));
      if (shared) throw new StateRefusal("conflict", `${shared} is already carried by entity ${other.id} in ${scopePath(scope)}: one external record is one entity \u2014 write under ${other.id}, or retire it first (merge and split are explicit)`, { incumbent_id: other.id, reason: "one-entity-per-external-ref" });
    }
    return;
  }
  if (facet !== "commitments" && facet !== "derived") return;
  const subject = record.subject;
  const { bySubject, byId, survivor } = entityIndex(store, principal, repo);
  const byKey = bySubject.get(subject);
  if (byKey && byKey.id !== subject && inPartition(byKey)) {
    throw new StateRefusal("identity", `subject ${subject} is the external key of entity ${byKey.id} in ${scopePath(scope)}: the entity's id is the subject \u2014 re-derive with subject ${byKey.id}`, { incumbent_id: byKey.id, reason: "subject is an entity's external key" });
  }
  const named = byId.get(subject);
  if (named && named.lifecycle === "retired" && named.merged_into && inPartition(named)) {
    const stands = survivor(named);
    if (stands.id !== named.id && stands.lifecycle === "active") {
      throw new StateRefusal("identity", `subject ${subject} was merged into ${stands.id}: new state goes under the survivor \u2014 re-derive with subject ${stands.id}`, { incumbent_id: stands.id, reason: "subject was merged" });
    }
  }
}
function differingFields(a, b) {
  const keys = /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => stateHash(a[k] ?? null) !== stateHash(b[k] ?? null)).sort();
}
function closeWindow(store, facet, incumbentId, byId, at, isPrivate) {
  if (facet === "decisions") {
    const by = store.sharedRec("decisions", byId);
    if (!by) return false;
    return (isPrivate ? store.supersedePrivate(incumbentId, by) : store.supersede(incumbentId, by)) !== null;
  }
  const old = store.sharedRec(facet, incumbentId);
  if (!old || !("valid_to" in old)) return false;
  const closed = { ...old, valid_to: old.valid_to ?? at, ...facet === "derived" ? { state: "stale" } : {} };
  store.putCapture(facet, closed, isPrivate);
  return true;
}
function assertEventsValid(ledger, scope, at, changes) {
  changes.forEach((change, i) => {
    const parsed = ChangeEventSchema.safeParse({ schema: STATE_SUBSCRIBE_VERSION, seq: ledger.head_seq + i + 1, at, scope, ...change });
    if (!parsed.success) throw new StateRefusal("malformed", `change event for ${change.record_id} is malformed: ${parsed.error.issues.map((x) => `${x.path.join(".") || "event"}: ${x.message}`).join("; ")}`);
  });
}
function missingEventFor(ledger, facet, onFile, principal) {
  if (!STATE_ONLY_FACETS.includes(facet)) return [];
  const id = String(onFile.id);
  if (latestSeqFor(ledger, id) > 0 || Object.values(ledger.idempotency).some((e) => e.record_id === id)) return [];
  const invalidates = facet === "receipts" && Array.isArray(onFile.invalidates) ? onFile.invalidates : [];
  return [{ ...onFile.visibility ? { visibility: onFile.visibility } : {}, facet, record_id: id, record_hash: stateHash(onFile), change: "created", subject: eventSubjectOf(facet, onFile), invalidates, cause: { kind: "write", principal } }];
}
function normalizeRecord(facet, scope, raw, principal) {
  const record = { ...raw };
  if (LEGACY_FACETS.has(facet)) {
    if (ScopeSchema.safeParse(record.scope).success) delete record.scope;
  } else {
    record.scope = scope;
  }
  const prov = record.provenance;
  if (prov && typeof prov.source === "string" && principal.kind !== "human" && prov.source.split("+").includes("human_confirmed")) {
    record.provenance = { ...prov, source: prov.source.split("+").map((t) => t === "human_confirmed" ? "agent_recorded" : t).join("+") };
  }
  let expectedId = null;
  try {
    if (facet === "conventions") expectedId = conventionId(record);
    else if (facet === "receipts") expectedId = actionReceiptId(record);
    else if (facet === "commitments") expectedId = commitmentId(record);
    else if (facet === "derived") expectedId = derivedId(record);
    else if (facet === "relationships") expectedId = relationshipId(String(record.from), String(record.to), String(record.type));
    else if (facet === "decisions" && typeof record.id !== "string") expectedId = decisionId(String(record.topic ?? record.title ?? ""));
  } catch (e) {
    throw new StateRefusal("malformed", `cannot derive ${facet} identity: ${e.message}`);
  }
  if (expectedId) {
    if (typeof record.id === "string" && record.id !== expectedId) throw new StateRefusal("identity", `${facet} id ${record.id} is not the identity its facts derive (${expectedId}); ids are derived, never chosen`);
    record.id = expectedId;
  }
  const parsed = SCHEMAS[facet].safeParse(record);
  if (!parsed.success) throw new StateRefusal("malformed", `${facet} record is malformed: ${parsed.error.issues.map((i) => `${i.path.join(".") || "record"}: ${i.message}`).join("; ")}`);
  if (facet === "derived") {
    try {
      assertDerivedState(parsed.data);
    } catch (e) {
      throw new StateRefusal("malformed", e.message);
    }
  }
  return parsed.data;
}
function writeState(store, input, opts = {}) {
  return withoutCaptureLog(() => writeStateUnlogged(store, input, opts));
}
function writeStateUnlogged(store, input, opts) {
  const request = WriteRequestSchema.parse(input);
  if (!granted(request.principal, request.scope)) throw new StateRefusal("outside-grants", "scope is outside the principal grants");
  const access = createStateAccess(store, request.principal, { ...opts, requireVisibility: request.record.visibility !== void 0 });
  try {
    return writeStateAuthorized(store, request, opts, access);
  } catch (error) {
    if (error instanceof StateRefusal && error.conflict) {
      const incumbent = findRecord(store, error.conflict.incumbent_id)?.record;
      if (incumbent && !access.canRead(incumbent)) throw new StateRefusal("outside-grants", "record unavailable or operation not permitted");
    }
    throw error;
  }
}
function writeStateAuthorized(store, input, opts, access) {
  const request = WriteRequestSchema.parse(input);
  try {
    assertWriteWellFormed(request);
  } catch (e) {
    throw new StateRefusal(/grants/.test(e.message) ? "outside-grants" : "malformed", e.message);
  }
  const repo = partitionOf(store);
  if (LEGACY_FACETS.has(request.facet) && scopePath(request.scope) !== scopePath(repo)) {
    throw new StateRefusal("unsupported", `${request.facet} records belong to this store's own partition ${scopePath(repo)}; they cannot be written under ${scopePath(request.scope)} \u2014 use a partition-scoped facet (conventions, receipts, commitments, derived, entities, relationships) there`);
  }
  if (store.workingPrivately) throw new StateRefusal("no-partition-home", "this clone is working privately and state records are shared; nothing was written (`hunch work` shows the switch)");
  const { home, hunchDir, isPrivate } = stateHomeFor(store, request.scope);
  const recordPrivate = isPrivate || store.memoryPolicy.home === "overlay" && home === "private";
  const inScope = (r) => scopePath(recordScope(r, repo)) === scopePath(request.scope);
  const now = (opts.now ?? (() => /* @__PURE__ */ new Date()))().toISOString();
  const facet = request.facet;
  const getHere = (id2) => facet === "derived" || facet === "receipts" || facet === "commitments" ? store.getStateDirect(facet, id2, home) : home === "private" ? store.overlayRec(facet, id2) : store.json.get(facet, id2);
  if (!ENTITY_KINDS.includes(facet)) throw new StateRefusal("unsupported", `facet ${facet} is not a store kind`);
  const record = normalizeRecord(facet, request.scope, request.record, request.principal);
  const deny = () => {
    throw new StateRefusal("outside-grants", "record unavailable or operation not permitted");
  };
  const id = record.id;
  if (facet === "constraints") {
    const prior = getHere(id);
    const rule = record;
    for (const k of ["status", "challenge", "retired_from", "replaces", "source_session", "source_run"]) {
      if (prior && k in prior) rule[k] = prior[k];
      else delete rule[k];
    }
    if (!prior) {
      rule.status = "draft";
      rule.challenge = null;
    }
  }
  const hash = stateHash(record);
  const ledger = opts.ledgerCache?.ledger ?? readLedger(hunchDir, request.scope);
  if (opts.ledgerCache) opts.ledgerCache.ledger = ledger;
  const durability = () => opts.flush?.(isPrivate, `nuryel: write ${id}`) ?? "local";
  const result = (outcome, conflict = null, rid = id) => {
    const onFile = getHere(rid) ?? record;
    return WriteResultSchema.parse({ schema: STATE_WRITE_VERSION, record_id: rid, record_hash: stateHash(onFile), durability: durability(), outcome, conflict, record: onFile });
  };
  const seen = ledger.idempotency[request.idempotency_key];
  if (seen && seen.record_id === id && (seen.record_hash === hash || seen.payload_hash === hash)) {
    const prior = findRecord(store, seen.record_id)?.record;
    if (prior && !access.canRead(prior)) deny();
    return result("replayed");
  }
  const incumbent = getHere(String(record.id));
  if (incumbent && !access.canWrite(incumbent)) deny();
  if (incumbent && !inScope(incumbent)) throw new StateRefusal("conflict", `${id} is on record in ${scopePath(recordScope(incumbent, repo))}, not ${scopePath(request.scope)}: a write never moves or rewrites another partition's record`, { incumbent_id: id, reason: "record id held by another partition" });
  const previousVisibility = incumbent?.visibility;
  const nextVisibility = record.visibility;
  if (nextVisibility && home === "private") throw new StateRefusal("unsupported", "record visibility requires a dedicated partition home; shared/private overlays cannot safely gate every older reader");
  const supersededRecord = request.supersedes ? findRecord(store, request.supersedes)?.record : void 0;
  const supersededVisibility = supersededRecord?.visibility;
  if (supersededRecord) {
    if (!access.canWrite(supersededRecord)) deny();
    if (!inScope(supersededRecord)) throw new StateRefusal("conflict", `supersedes ${request.supersedes} is on record in ${scopePath(recordScope(supersededRecord, repo))}, not ${scopePath(request.scope)}: a write supersedes only a record in its own partition`, { incumbent_id: String(supersededRecord.id), reason: "supersede target in another partition" });
    const matches = typeof request.expected_version === "number" ? latestSeqFor(ledger, String(supersededRecord.id)) === request.expected_version : request.expected_version === stateHash(supersededRecord);
    if (stateHash(supersededVisibility ?? null) !== stateHash(nextVisibility ?? null)) {
      if (supersededVisibility ? supersededVisibility.owner !== request.principal.id : request.principal.kind !== "human") deny();
      if (request.expected_version === null) throw new StateRefusal("malformed", "changing visibility during supersession requires the predecessor expected_version");
    }
    if (request.expected_version !== null && !matches) throw new StateRefusal("conflict", `expected_version does not match the superseded ${supersededRecord.id}`, { incumbent_id: String(supersededRecord.id), reason: "expected_version mismatch" });
  } else if (request.supersedes && request.expected_version !== null) {
    throw new StateRefusal("conflict", `expected_version names ${request.supersedes}, which is not on record`, { incumbent_id: request.supersedes, reason: "expected_version without incumbent" });
  }
  if (!incumbent && !supersededRecord && nextVisibility?.owner !== void 0 && nextVisibility.owner !== request.principal.id) deny();
  if (incumbent && stateHash(previousVisibility ?? null) !== stateHash(nextVisibility ?? null)) {
    if (previousVisibility ? previousVisibility.owner !== request.principal.id : request.principal.kind !== "human" || nextVisibility?.owner !== request.principal.id) deny();
    if (request.expected_version === null) throw new StateRefusal("malformed", "changing visibility requires an explicit expected_version");
  }
  if (!visibilityAllows(record, request.principal.id) || !access.referencesVisible(record) || request.cause && !access.referencesVisible(request.cause)) deny();
  if (request.supersedes) {
    const prior = findRecord(store, request.supersedes)?.record;
    if (prior && !access.canWrite(prior)) deny();
  }
  let replayLink;
  if (facet === "relationships" && record.type === "observation_about") {
    const link = record;
    const observation = store.getStateDirect("derived", link.from, home);
    if (observation && !access.canRead(observation)) deny();
    if (!observation || scopePath(observation.scope) !== scopePath(request.scope) || !granted(request.principal, observation.scope)) throw new StateRefusal("conflict", "observation is absent from the granted partition");
    if (!observation.transform_version.startsWith("agent-capture/1:")) throw new StateRefusal("malformed", "only captured observations can be linked");
    if (link.lifecycle !== "retired" && (observation.state !== "unknown" || observation.valid_to != null || stateHash(observation) !== link.observation_hash)) throw new StateRefusal("conflict", "observation changed or is no longer eligible; re-read before linking");
    const prior = getHere(link.id);
    if (prior?.lifecycle === "retired" && link.lifecycle !== "retired" && request.expected_version === null) throw new StateRefusal("conflict", "retired observation link requires an explicit expected_version to reactivate");
    if (prior && prior.from === link.from && prior.to === link.to && prior.type === link.type && prior.reason === link.reason && prior.observation_hash === link.observation_hash && prior.lifecycle === link.lifecycle && prior.evidence && link.evidence && externalKey(prior.evidence) === externalKey(link.evidence) && prior.evidence.content_hash === link.evidence.content_hash) {
      replayLink = prior;
    }
  }
  assertExternalIdentity(store, request.principal, request.scope, facet, record);
  if (seen) {
    const prior = findRecord(store, seen.record_id)?.record;
    if (prior && !access.canRead(prior)) deny();
    const stored = store.sharedRec(facet, seen.record_id);
    const differing = stored ? differingFields(stored, record) : [];
    const where = differing.length ? ` \u2014 this payload differs in: ${differing.join(", ")}` : seen.record_id !== id ? ` \u2014 this payload derives a different identity (${id})` : "";
    throw new StateRefusal("idempotency", `idempotency key "${request.idempotency_key}" was already used for ${seen.record_id}${where}. A key names ONE request payload: re-send the original payload to replay it, or use a new key to write this payload (the record keeps its derived id and is updated in place).`, { incumbent_id: seen.record_id, reason: "idempotency key reused with a different payload" });
  }
  const existing = getHere(id);
  if (facet === "derived") {
    const review = record.review;
    if (review && stateHash(review) !== stateHash(existing?.review ?? null) && review.by !== request.principal.id) throw new StateRefusal("malformed", "reviewer must be the initiating principal");
  }
  if (existing && stateHash(existing) === hash) {
    appendChanges(hunchDir, request.scope, missingEventFor(ledger, facet, existing, request.principal.id), { key: request.idempotency_key, entry: { record_id: id, record_hash: hash, payload_hash: hash, facet } }, now, opts.ledgerCache?.ledger);
    return result("replayed");
  }
  if (existing && request.expected_version !== null) {
    const ok = typeof request.expected_version === "number" ? latestSeqFor(ledger, id) === request.expected_version : stateHash(existing) === request.expected_version;
    if (!ok) throw new StateRefusal("conflict", `expected_version does not match the incumbent ${id}`, { incumbent_id: id, reason: "expected_version mismatch" });
  }
  if (!existing && request.expected_version !== null && !request.supersedes && !(typeof request.expected_version === "number" && latestSeqFor(ledger, id) === request.expected_version)) {
    throw new StateRefusal("conflict", `expected_version ${JSON.stringify(request.expected_version)} names a version, but ${id} has none on record: pass null to create it (0 asserts the id was never written)`, { incumbent_id: id, reason: "expected_version without incumbent" });
  }
  if (replayLink) {
    const recordHash = stateHash(replayLink);
    appendChanges(hunchDir, request.scope, missingEventFor(ledger, facet, replayLink, request.principal.id), { key: request.idempotency_key, entry: { record_id: replayLink.id, record_hash: recordHash, payload_hash: hash, facet } }, now, opts.ledgerCache?.ledger);
    return WriteResultSchema.parse({ schema: STATE_WRITE_VERSION, record_id: replayLink.id, record_hash: recordHash, record: replayLink, outcome: "replayed", conflict: null, durability: "local" });
  }
  let supersedes = request.supersedes ?? null;
  if (request.principal.kind !== "human") {
    const guard = (incumbent2, how) => {
      if (!incumbent2 || !isHumanConfirmed2(incumbent2)) return null;
      const incumbentId = String(incumbent2.id);
      const changed = how === "overwrite" ? differingFields(incumbent2, record).filter((f) => f !== "provenance") : ["a new record"];
      if (how === "overwrite") {
        if (changed.length === 0) return "replay";
        const staleWithCause = facet === "derived" && incumbent2.state === "current" && record.state === "stale" && request.cause?.kind === "external" && changed.every((f) => f === "state" || f === "valid_to");
        const closedByReceipt = facet === "commitments" && !!record.closed_by && record.status === "done" && changed.every((f) => f === "status" || f === "closed_by" || f === "valid_to");
        if (staleWithCause || closedByReceipt) return "keep-provenance";
      }
      throw new StateRefusal("conflict", `${incumbentId} was confirmed by a human; ${request.principal.kind === "agent" ? "an agent" : "a service"} principal may not ${how} it (differs in: ${changed.join(", ")}). A human writes the change, or the agent leaves the record as the human left it.`, { incumbent_id: incumbentId, reason: "human-confirmed incumbent" });
    };
    const verdict2 = guard(existing, "overwrite");
    if (verdict2 === "replay") {
      appendChanges(hunchDir, request.scope, missingEventFor(ledger, facet, existing, request.principal.id), { key: request.idempotency_key, entry: { record_id: id, record_hash: stateHash(existing), payload_hash: hash, facet } }, now, opts.ledgerCache?.ledger);
      return result("replayed");
    }
    if (verdict2 === "keep-provenance") record.provenance = existing.provenance;
    if (supersedes && supersedes !== id) guard(store.sharedRec(facet, supersedes), "supersede");
  }
  if (facet === "conventions") {
    const convention = record;
    if (existing && request.expected_version === null) throw new StateRefusal("conflict", "changing a convention requires expected_version");
    if (supersedes) {
      const prior = store.sharedRec("conventions", supersedes);
      if (!prior || prior.key !== convention.key || scopePath(prior.scope) !== scopePath(convention.scope)) throw new StateRefusal("conflict", "convention supersession must preserve scope and key");
      if (request.expected_version !== stateHash(prior)) throw new StateRefusal("conflict", "convention supersession requires the predecessor expected_version hash");
    }
    if (convention.status === "accepted" && convention.valid_to === null) {
      const incumbent2 = store.recsInHome("conventions", home).find((r) => r.key === convention.key && scopePath(r.scope) === scopePath(convention.scope) && r.status === "accepted" && r.valid_to === null && r.id !== id && r.id !== supersedes);
      if (incumbent2) throw new StateRefusal("conflict", `${convention.key} already has an accepted convention; pass supersedes`, { incumbent_id: incumbent2.id, reason: "one accepted convention per scope and key" });
    }
    assertRestsOn(store, request.principal, request.scope, convention.sources);
  }
  if (facet === "decisions") {
    const d = record;
    if (d.topic && d.status === "accepted") {
      const willClose = supersedes && store.recsInHome("decisions", home).some((x) => x.id === supersedes) ? supersedes : null;
      const conflicts = captureConflicts(store.recsInHome("decisions", home), d.topic, d.id, willClose);
      if (conflicts.length) {
        throw new StateRefusal("conflict", `topic ${d.topic} already has a live decision ${conflicts[0].id}; pass supersedes to replace it`, { incumbent_id: conflicts[0].id, reason: "one-live-decision-per-topic" });
      }
    }
  }
  if (supersedes && !store.recsInHome(facet, home).some((r) => r.id === supersedes && inScope(r))) {
    throw new StateRefusal("conflict", `supersedes ${supersedes} is not a ${facet} record in this partition`, { incumbent_id: supersedes, reason: "supersede target absent" });
  }
  if (supersedes === id) supersedes = null;
  if (supersedes && facet !== "decisions") {
    const incumbent2 = store.sharedRec(facet, supersedes);
    if (incumbent2 && "valid_to" in incumbent2 && incumbent2.valid_to !== null) {
      const subject2 = subjectOf(facet, incumbent2);
      const open = store.recsInHome(facet, home).filter((r) => inScope(r) && subjectOf(facet, r) === subject2 && r.valid_to === null).map((r) => r.id).sort();
      if (!open.includes(id)) {
        const current = open.length ? `the current ${facet} record for ${subject2 ?? "that subject"} is ${open.join(", ")}` : `no ${facet} record for ${subject2 ?? "that subject"} is open now`;
        throw new StateRefusal("conflict", `supersedes ${supersedes} was already superseded (window closed ${String(incumbent2.valid_to)}); ${current}: re-read and supersede that one`, { incumbent_id: open[0] ?? supersedes, reason: "supersede target already closed" });
      }
      supersedes = null;
    }
  }
  if (facet === "derived" && record.state === "current") {
    const d = record;
    const incumbent2 = store.recsInHome("derived", home).find((r) => {
      const x = r;
      return x.id !== id && x.id !== supersedes && inScope(x) && x.subject === d.subject && x.transform_version === d.transform_version && x.state === "current" && x.valid_to === null;
    });
    if (incumbent2) {
      throw new StateRefusal("conflict", `${d.subject} already has a current ${d.transform_version} statement ${incumbent2.id}; pass supersedes: "${incumbent2.id}" to replace it, or write that identity to update it`, { incumbent_id: incumbent2.id, reason: "one-current-derived-per-subject-transform" });
    }
  }
  if (facet === "receipts") assertRestsOn(store, request.principal, request.scope, record.rests_on ?? []);
  const closedBy = facet === "commitments" ? assertClosedBy(store, request.principal, record) : null;
  const cause = closedBy ? { kind: "receipt", receipt_id: closedBy } : request.cause ?? { kind: "write", principal: request.principal.id };
  const invalidated = facet === "derived" && !!existing && (existing.state === "current" || existing.state === "unknown") && record.state === "stale";
  const invalidates = facet === "receipts" ? record.invalidates : [];
  const retired = (facet === "entities" || facet === "relationships") && record.lifecycle === "retired" && (!existing || existing.lifecycle !== "retired");
  const subject = eventSubjectOf(facet, record);
  const supersededPrior = supersedes ? store.sharedRec(facet, supersedes) : void 0;
  const supersededChange = (old) => ({ ...old.visibility ? { visibility: old.visibility } : {}, facet, record_id: String(old.id), record_hash: stateHash(old), change: "superseded", subject: eventSubjectOf(facet, old), invalidates: [], cause });
  const ownChange = (recordHash) => ({ ...nextVisibility ? { visibility: nextVisibility } : {}, facet, record_id: id, record_hash: recordHash, change: invalidated ? "invalidated" : retired ? "retired" : existing ? "updated" : "created", subject, invalidates: invalidated && subject ? [subject] : invalidates, cause });
  assertEventsValid(ledger, request.scope, now, [...supersededPrior ? [supersededChange(supersededPrior)] : [], ownChange(hash)]);
  if (nextVisibility) {
    const declaration = join3(hunchPaths(store.publicRoot).hunch, "partition.json");
    writeFileAtomic(declaration, JSON.stringify({ ...partitionOf(store), required_capabilities: [STATE_RECORD_VISIBILITY_VERSION] }, null, 2) + "\n");
  }
  store.putCapture(facet, record, recordPrivate);
  const onFileHash = stateHash(getHere(id) ?? record);
  const changes = [];
  if (supersedes) {
    const closed = closeWindow(store, facet, supersedes, id, now, recordPrivate);
    if (closed) changes.push(supersededChange(store.sharedRec(facet, supersedes)));
  }
  changes.push(ownChange(onFileHash));
  appendChanges(hunchDir, request.scope, changes, { key: request.idempotency_key, entry: { record_id: id, record_hash: onFileHash, payload_hash: hash, facet } }, now, opts.ledgerCache?.ledger);
  if (!opts.deferReindex) store.reindex();
  return result(supersedes ? "superseded" : existing ? "updated" : "created");
}
function subscribeState(store, input, options = {}) {
  const request = SubscribeRequestSchema.parse(input);
  if (!granted(request.principal, request.scope)) throw new StateRefusal("outside-grants", `scope ${scopePath(request.scope)} is outside the principal's grants`);
  const { hunchDir } = stateHomeFor(store, request.scope);
  const ledger = readLedger(hunchDir, request.scope);
  const facets = request.facets ? new Set(request.facets) : null;
  const subjects = request.subjects ? new Set(request.subjects) : null;
  const access = createStateAccess(store, request.principal, options);
  const visibilityFiltered = ledger.events.some((e) => e.visibility !== void 0) || access.restricted;
  const filtered = !!(facets || subjects || visibilityFiltered);
  const resync = request.after_seq < ledger.floor_seq || request.after_seq > ledger.head_seq;
  const after = resync ? ledger.floor_seq : request.after_seq;
  const events = ledger.events.filter((e) => e.seq > after && (!visibilityFiltered || visibilityAllows(e, request.principal.id) && access.canRead(findRecord(store, e.record_id)?.record) && access.referencesVisible(e)) && (!facets || facets.has(e.facet)) && (!subjects || subjects.has(e.record_id) || e.subject !== void 0 && subjects.has(e.subject) || e.invalidates.some((s) => subjects.has(s))));
  return SubscribeResponseSchema.parse({ schema: STATE_SUBSCRIBE_VERSION, scope: request.scope, head_seq: ledger.head_seq, events, filtered, floor_seq: ledger.floor_seq, resync });
}
function recordsState(store, input, options = {}) {
  const request = RecordsRequestSchema.parse(input);
  if (!granted(request.principal, request.scope)) throw new StateRefusal("outside-grants", `scope ${scopePath(request.scope)} is outside the principal's grants`);
  const repo = partitionOf(store);
  const access = createStateAccess(store, request.principal, options);
  const records = {};
  const facets = {};
  const denied = [];
  const missing = [];
  for (const id of new Set(request.ids)) {
    let found = null;
    for (const facet of STATE_FACETS) {
      const record = store.sharedRec(facet, id);
      if (record) {
        found = { facet, record };
        break;
      }
    }
    if (!found) {
      missing.push(id);
      continue;
    }
    const scope = recordScope(found.record, repo);
    if (!granted(request.principal, scope)) {
      denied.push(id);
      continue;
    }
    if (!access.canRead(found.record)) {
      missing.push(id);
      continue;
    }
    records[id] = found.record;
    facets[id] = found.facet;
  }
  return RecordsResponseSchema.parse({ schema: STATE_RECORDS_VERSION, scope: request.scope, records, facets, missing, denied });
}

// src/store/replay.ts
var REPLAY_SCHEMA_VERSION = "nuryel.replay/1";
var STATE_ONLY_FACETS = ["receipts", "commitments", "derived", "entities", "relationships"];
var LEGACY_FACETS2 = /* @__PURE__ */ new Set(["decisions", "constraints", "bugs", "findings"]);
function foldLedger(ledger) {
  const out = /* @__PURE__ */ new Map();
  for (const e of ledger.events) {
    out.set(e.record_id, { facet: e.facet, record_id: e.record_id, record_hash: e.record_hash, change: e.change, seq: e.seq });
  }
  return out;
}
var snapshotHash = (entries) => stateHash([...entries].sort((a, b) => a.record_id < b.record_id ? -1 : a.record_id > b.record_id ? 1 : 0).map((e) => [e.facet, e.record_id, e.record_hash]));
var recordScope2 = (record, own) => {
  const parsed = ScopeSchema.safeParse(record.scope);
  return parsed.success ? parsed.data : own;
};
var windowClosed = (facet, record) => facet === "derived" && record.state !== "current" || "valid_to" in record && record.valid_to !== null || record.lifecycle === "retired";
function verifyReplay(store, scope) {
  const own = partitionOf(store);
  const { home, hunchDir } = stateHomeFor(store, scope);
  const ledger = readLedger(hunchDir, scope);
  const fold = foldLedger(ledger);
  const divergences = [];
  const stored = [];
  let verified = 0;
  let verifiedByIdempotency = 0;
  let unverifiable = 0;
  let legacyChecked = 0;
  const onFile = (facet, id) => ENTITY_KINDS.includes(facet) ? store.recsInHome(facet, home).find((r) => r.id === id) : void 0;
  for (const entry of fold.values()) {
    const record = onFile(entry.facet, entry.record_id);
    const legacy = LEGACY_FACETS2.has(entry.facet);
    if (legacy) legacyChecked++;
    if (!record) {
      stored.push({ ...entry, record_hash: "" });
      divergences.push({ kind: legacy ? "legacy-drift" : "missing-record", facet: entry.facet, record_id: entry.record_id, seq: entry.seq, expected_hash: entry.record_hash, actual_hash: null, detail: `ledger seq ${entry.seq} ${entry.change} ${entry.record_id}; no ${entry.facet} record on file in ${scopePath(scope)}` });
      continue;
    }
    const actual = stateHash(record);
    stored.push({ ...entry, record_hash: actual });
    if (actual === entry.record_hash) {
      verified++;
      continue;
    }
    divergences.push({ kind: legacy ? "legacy-drift" : "hash-drift", facet: entry.facet, record_id: entry.record_id, seq: entry.seq, expected_hash: entry.record_hash, actual_hash: actual, detail: `${entry.record_id} on file hashes ${actual}; the ledger's last event (seq ${entry.seq}, ${entry.change}) wrote ${entry.record_hash}` });
  }
  const newestEntryFor = /* @__PURE__ */ new Map();
  for (const entry of Object.values(ledger.idempotency)) {
    const prev = newestEntryFor.get(entry.record_id);
    if (!prev || entry.seq > prev.seq) newestEntryFor.set(entry.record_id, entry);
    const eventsUpTo = ledger.events.filter((e) => e.record_id === entry.record_id && e.seq <= entry.seq);
    const at = eventsUpTo[eventsUpTo.length - 1];
    if (at && at.record_hash !== entry.record_hash && (entry.payload_hash === void 0 || at.record_hash !== entry.payload_hash)) {
      divergences.push({ kind: "idempotency-drift", facet: entry.facet, record_id: entry.record_id, seq: entry.seq, expected_hash: at.record_hash, actual_hash: entry.record_hash, detail: `idempotency entry at seq ${entry.seq} holds ${entry.record_hash}; the ledger event at seq ${at.seq} wrote ${at.record_hash}` });
    }
  }
  for (const facet of STATE_ONLY_FACETS) {
    for (const record of store.recsInHome(facet, home)) {
      if (scopePath(recordScope2(record, own)) !== scopePath(scope)) continue;
      const id = String(record.id);
      if (fold.has(id)) continue;
      const actual = stateHash(record);
      const entry = newestEntryFor.get(id);
      if (entry) {
        stored.push({ facet, record_id: id, record_hash: actual, change: "updated", seq: entry.seq });
        if (entry.record_hash === actual) {
          verifiedByIdempotency++;
          continue;
        }
        if (entry.seq <= ledger.floor_seq && windowClosed(facet, record)) {
          unverifiable++;
          continue;
        }
        divergences.push({ kind: "hash-drift", facet, record_id: id, seq: entry.seq, expected_hash: entry.record_hash, actual_hash: actual, detail: `${id} on file hashes ${actual}; its newest idempotency entry (seq ${entry.seq}) holds ${entry.record_hash} and no event above the floor explains the change` });
        continue;
      }
      divergences.push({ kind: "orphan-record", facet, record_id: id, seq: 0, expected_hash: null, actual_hash: actual, detail: `${facet} record ${id} is on file in ${scopePath(scope)} but the ledger never saw it (no event, no idempotency entry)` });
    }
  }
  const replayHash = snapshotHash([...fold.values()].filter((e) => !LEGACY_FACETS2.has(e.facet)));
  const storedHash = snapshotHash(stored.filter((s) => fold.has(s.record_id) && !LEGACY_FACETS2.has(s.facet)));
  const failing = divergences.some((d) => d.kind !== "legacy-drift");
  return {
    schema: REPLAY_SCHEMA_VERSION,
    scope,
    ledger: { head_seq: ledger.head_seq, floor_seq: ledger.floor_seq, events: ledger.events.length, idempotency_entries: Object.keys(ledger.idempotency).length },
    replay_hash: replayHash,
    stored_hash: storedHash,
    records: { named_by_ledger: fold.size, verified, verified_by_idempotency: verifiedByIdempotency, unverifiable, legacy_checked: legacyChecked },
    divergences,
    ok: !failing && replayHash === storedHash
  };
}
function formatReplayReport(r) {
  const lines = [
    `${scopePath(r.scope)}: ${r.ok ? "replay OK" : "REPLAY DIVERGED"} \u2014 ledger head ${r.ledger.head_seq}, floor ${r.ledger.floor_seq}, ${r.ledger.events} event(s), ${r.ledger.idempotency_entries} idempotency entr${r.ledger.idempotency_entries === 1 ? "y" : "ies"}`,
    `  replay ${r.replay_hash}`,
    `  stored ${r.stored_hash}${r.replay_hash === r.stored_hash ? "  (equal)" : "  (DIFFERENT)"}`,
    `  records: ${r.records.named_by_ledger} named by the ledger, ${r.records.verified} verified hash for hash, ${r.records.verified_by_idempotency} verified through the idempotency table, ${r.records.unverifiable} unverifiable below the floor, ${r.records.legacy_checked} legacy`
  ];
  for (const d of r.divergences) lines.push(`  ${d.kind === "legacy-drift" ? "\xB7" : "\u2717"} ${d.kind} ${d.facet}/${d.record_id}: ${d.detail}`);
  return lines.join("\n");
}

// src/serve/writelock.ts
import { hostname } from "node:os";
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync as mkdirSync2, openSync, readFileSync as readFileSync2, rmSync, rmdirSync, statSync, writeSync } from "node:fs";
import { join as join4 } from "node:path";
var STALE_AFTER_MS = 6e4;
var ACQUIRE_TIMEOUT_MS = 1e4;
var CLAIM_STALE_MS = 1e4;
var POLL_MS = 25;
var WriteLockTimeout = class extends Error {
  constructor(path, heldBy, waitedMs) {
    super(heldBy ? `write lock on ${path} held by pid ${heldBy.pid} on ${heldBy.host} since ${heldBy.at}; waited ${waitedMs}ms` : `write lock on ${path} not acquired within ${waitedMs}ms`);
    this.path = path;
    this.heldBy = heldBy;
    this.waitedMs = waitedMs;
    this.name = "WriteLockTimeout";
  }
  path;
  heldBy;
  waitedMs;
};
function writeLockPath(hunchDir) {
  return join4(hunchDir, "write.lock");
}
function readOwner(path) {
  try {
    const parsed = JSON.parse(readFileSync2(path, "utf8"));
    if (typeof parsed.pid !== "number" || !Number.isInteger(parsed.pid) || parsed.pid < 1) return void 0;
    return {
      pid: parsed.pid,
      host: typeof parsed.host === "string" ? parsed.host : "",
      ...typeof parsed.nonce === "string" ? { nonce: parsed.nonce } : {},
      at: typeof parsed.at === "string" ? parsed.at : "",
      ...typeof parsed.start === "string" ? { start: parsed.start } : {}
    };
  } catch {
    return void 0;
  }
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function stealable(path, owner, now, token) {
  let ageMs;
  try {
    ageMs = now - statSync(path).mtimeMs;
  } catch {
    return false;
  }
  if (owner && owner.host === hostname()) {
    const verdict2 = judgeSameHostOwner(owner, {
      alive: pidAlive,
      self: token.self,
      tokenOf: token.of,
      platform: token.platform ?? process.platform,
      selfPid: process.pid,
      heldNonces: heldLockNonces
    });
    if (verdict2 === "unproven") return ageMs > STALE_AFTER_MS && createdAfterLock(owner, token.startedAt);
    if (verdict2 !== "age") return verdict2 === "stale";
  }
  return ageMs > STALE_AFTER_MS;
}
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function claimPath(lockPath) {
  return `${lockPath}.reclaim`;
}
function takeOver(path, token) {
  const claim = claimPath(path);
  try {
    mkdirSync2(claim);
  } catch (error) {
    if (error.code === "EEXIST") {
      try {
        if (Date.now() - statSync(claim).mtimeMs > CLAIM_STALE_MS) rmdirSync(claim);
      } catch {
      }
    }
    return false;
  }
  try {
    const current = readOwner(path);
    if (!stealable(path, current, Date.now(), token)) return false;
    rmSync(path, { force: true });
    return true;
  } finally {
    try {
      rmdirSync(claim);
    } catch {
    }
  }
}
async function withWriteLock(hunchDir, fn, opts = {}) {
  const path = writeLockPath(hunchDir);
  const timeoutMs = opts.timeoutMs ?? ACQUIRE_TIMEOUT_MS;
  const probe = opts.startToken ?? { self: selfStartToken(), of: startTokenOf };
  const createdAt = /* @__PURE__ */ new Map();
  const startedAt = probe.startedAt ?? processStartedAt;
  const token = { ...probe, startedAt: (pid) => {
    if (!createdAt.has(pid)) createdAt.set(pid, startedAt(pid));
    return createdAt.get(pid);
  } };
  const nonce = randomBytes(8).toString("hex");
  const started = Date.now();
  let fd;
  let lastOwner;
  for (; ; ) {
    try {
      fd = openSync(path, "wx");
      heldLockNonces.add(nonce);
      break;
    } catch (error) {
      if (!lockIsTaken(error)) throw error;
      lastOwner = readOwner(path);
      if (stealable(path, lastOwner, Date.now(), token) && takeOver(path, token)) continue;
      if (Date.now() - started >= timeoutMs) throw new WriteLockTimeout(path, lastOwner, Date.now() - started);
      await sleep(POLL_MS);
    }
  }
  const owner = {
    pid: process.pid,
    host: hostname(),
    nonce,
    at: (/* @__PURE__ */ new Date()).toISOString(),
    ...token.self !== null ? { start: token.self } : {}
  };
  try {
    writeSync(fd, JSON.stringify(owner));
  } catch {
  }
  closeSync(fd);
  try {
    return await fn();
  } finally {
    try {
      const current = readOwner(path);
      if (!current || current.nonce === nonce) rmSync(path, { force: true });
    } finally {
      heldLockNonces.delete(nonce);
    }
  }
}

// src/core/whyNothing.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync2 } from "node:fs";
import { basename as basename3, join as join5 } from "node:path";
function typos(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      now[j] = Math.min(
        last[j] + 1,
        now[j - 1] + 1,
        last[j - 1] + same,
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2] + 1 : Infinity
      );
    }
    [before, last] = [last, now];
  }
  return last[b.length];
}
function nearestFile(root, target) {
  let files;
  try {
    files = execFileSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 1e4 }).split("\0").filter(Boolean);
  } catch {
    return null;
  }
  const asked = target.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase(), name = basename3(asked), max = Math.min(2, Math.floor(name.length / 4));
  let best = null;
  for (const file of files) {
    const at = file.toLowerCase(), off = typos(name, basename3(at), max);
    if (off > max) continue;
    const far = off * 1e3 + (at.slice(0, -basename3(at).length) === asked.slice(0, -name.length) ? 0 : 1);
    if (!best || far < best.far) best = { file, far };
  }
  return best?.file ?? null;
}
var looksLikePath = (target) => !/\s/.test(target) && (/[\\/]/.test(target) || /\.\w{1,8}$/.test(target));
function noSuchFile(root, target) {
  if (!looksLikePath(target) || /[*?]/.test(target) || existsSync2(join5(root, target))) return null;
  const near = nearestFile(root, target);
  return `There is no ${target} here.${near ? ` Did you mean ${near}?` : ""}`;
}
var noSuchFileFor = (root, target, w) => w.decisions.length || w.bugs.length || !w.constraints.every((c) => holdsEverywhere(c.scope)) ? null : noSuchFile(root, target);
function whyLine(d) {
  if (d.provenance.source !== "inferred" || d.provenance.evidence.includes(UNSTATED)) return d.decision;
  const said = d.context.split(/\s*(?:What changed: |Touches invariant\(s\): )/)[0].trim();
  if (!said || /^Touched \d+ file\(s\) across /.test(said)) return d.decision;
  return /^[\s\S]*?[.!?。！？](?=\s|$)/.exec(said)?.[0].replace(/\s+/g, " ") ?? said.replace(/\s+/g, " ");
}

// src/core/checkreport.ts
var WHY_NOT_BLOCKING = {
  stale: "only a reminder: its files have changed since it was last confirmed",
  "low-confidence": "only a reminder: nobody has confirmed this rule yet",
  "no-content-check": "please check: Hunch can't tell from the diff whether this holds"
};
function reportIsClean(r) {
  return r.direct.length === 0 && r.near.length === 0 && r.regressions.length === 0 && r.vetoes.length === 0 && r.redundant.length === 0 && !r.ruleChanges?.length && !r.signoffs?.length && !r.unreadable?.length;
}
function renderImpact(im, scope) {
  const out = [];
  out.push(`Impact of ${scope} \u2014 ${im.files.length} changed file(s) \u2192 ${im.blast.length} dependent file(s):`);
  if (im.blast.length) {
    const cap = 20;
    for (const b of im.blast.slice(0, cap)) out.push(`  \u2022 [depth ${b.depth}] ${b.file} (via ${b.via})`);
    if (im.blast.length > cap) out.push(`  \u2026(+${im.blast.length - cap} more, closest first)`);
  } else if (!im.files.every(unreadLanguage)) {
    out.push("  (nothing in the graph depends on these files)");
  }
  if (unreadLine(im.files)) out.push(`  ${unreadLine(im.files)}`);
  const r = im.report;
  if (r.direct.length) {
    out.push(`
Invariants DIRECTLY in scope (${r.direct.length}):`);
    for (const d of r.direct) out.push(`  ${mark(d.severity)} ${d.id} [${d.severity}] ${d.statement}`);
  }
  if (r.near.length) {
    out.push(`
Invariants reached via blast radius (${r.near.length}, advisory):`);
    for (const n of r.near) out.push(`  ${mark(n.severity)} ${n.id} [${n.severity}] ${n.statement}
      via ${n.via[0] ?? ""}`);
  }
  if (im.decisions.length) {
    const cap = 10;
    out.push(`
Decisions concerning the touched files (${im.decisions.length}):`);
    for (const d of im.decisions.slice(0, cap)) out.push(`  \u2022 ${d.id} [${d.status}] ${clip(d.title, 100)}`);
    if (im.decisions.length > cap) out.push(`  \u2026(+${im.decisions.length - cap} more)`);
  }
  if (!r.direct.length && !r.near.length && !im.decisions.length) {
    out.push("\nNo recorded invariants or decisions touch this change.");
  }
  return out.join("\n");
}
function strictBlockerReasons(r) {
  const unevaluable = r.direct.filter((d) => d.strictBlocks && d.unevaluable).length;
  const proven = r.strictBlockers - unevaluable;
  return [
    proven > 0 ? `${proven} high-confidence blocking invariant(s) broken` : "",
    unevaluable > 0 ? `${unevaluable} blocking invariant(s) that could not be evaluated against the complete diff` : "",
    r.unreadable?.length ? `${r.unreadable.length} unreadable rule file(s)` : "",
    r.signoffs?.some((s) => s.fails) ? `${r.signoffs.filter((s) => s.fails).length} change(s) that only an approver of this project can sign off` : "",
    r.regBlocking ? `${r.regBlocking} blocking-linked regression(s)` : "",
    r.vetoBlocking ? `${r.vetoBlocking} rejected approach(es) brought back` : ""
  ].filter(Boolean);
}
var FILES_SHOWN = 10;
var some = (files, show = (f) => f, max = FILES_SHOWN) => [...files.slice(0, max).map(show), ...files.length > max ? [`and ${files.length - max} more`] : []].join(", ");
var decisionChangeText = (how) => how ? `This change also ${how}. To drop a signed decision, do that in a change of its own first, or have a person sign the one that replaces it.` : "This decision is new on the base branch.";
var vetoChange = (v) => v.ruleChange === void 0 ? [] : [decisionChangeText(v.ruleChange)];
var ruleChangeText = (c) => c.ruleChange === void 0 ? "" : c.ruleChange ? `This change also ${c.ruleChange}. To drop a rule, retire it in a change of its own first.` : "This rule is new on the base branch.";
var unreadableText = (f) => `cannot be read, so what it forbids is unknown: ${f}`;
var MARKDOWN_MAX = 6e4;
function capMarkdown(body, tail = "", max = MARKDOWN_MAX) {
  if (body.length + tail.length <= max) return body + tail;
  const note = "\n\n_\u2026the rest is left out: this report is too long for a comment. Run `hunch check` for all of it._\n";
  const cut = body.slice(0, Math.max(0, max - tail.length - note.length));
  return cut.slice(0, Math.max(0, cut.lastIndexOf("\n"))) + note + tail;
}
function reportFailsStrict(r) {
  return r.strict && verdict(r) === "block";
}
var BACK_ON_PURPOSE = "If this is on purpose, record a new decision that supersedes the old one.";
var mark = (s) => s === "blocking" ? "\u26D4" : s === "warning" ? "\u26A0" : "\xB7";
var clip = (s, n = 160) => s.length > n ? s.slice(0, n - 1).trimEnd() + "\u2026" : s;
function verdict(r) {
  if (r.strictBlockers > 0 || r.regBlocking > 0 || r.vetoBlocking > 0 || r.unreadable?.length || r.signoffs?.some((s) => s.fails)) return "block";
  return reportIsClean(r) ? "pass" : "warn";
}
function whyText(why) {
  if (!why) return "";
  const out = [];
  if (why.decision) out.push(`
      \u21B3 why: \u201C${why.decision.title}\u201D (${why.decision.id})${why.decision.decision ? ` \u2014 ${clip(why.decision.decision)}` : ""}`);
  if (why.bug) out.push(`
      \u21B3 guards against: ${why.bug.title} \u2014 ${clip(why.bug.root_cause)} (${why.bug.id})`);
  return out.join("");
}
function whyMd(why) {
  if (!why) return [];
  const out = [];
  if (why.decision) out.push(`  - \u{1F9E0} _why:_ \u201C${why.decision.title}\u201D (\`${why.decision.id}\`)`);
  if (why.bug) out.push(`  - \u{1F41E} _guards against:_ ${clip(why.bug.title, 100)} \u2014 ${clip(why.bug.root_cause)} (\`${why.bug.id}\`)`);
  return out;
}
var isBroken = (c) => c.strictBlocks || !!c.broken?.length || !!c.unevaluable;
function brokenLines(c) {
  const all = c.broken ?? [];
  return [...all.slice(0, 5).map((b) => `${b.file}: ${b.evidence.slice(0, 3).join(", ")}`), ...all.length > 5 ? [`\u2026+${all.length - 5} more file(s)`] : []];
}
function codeSpan(text) {
  const flat = text.replace(/\s+/g, " ");
  const fence = "`".repeat(Math.max(0, ...(flat.match(/`+/g) ?? []).map((t) => t.length)) + 1);
  return fence.length > 1 ? `${fence} ${flat} ${fence}` : `${fence}${flat}${fence}`;
}
function renderText(r, alsoFails = [], brief = false) {
  const unread = unreadLine(r.unread ?? []);
  const text = checkText(r, alsoFails, brief);
  return unread ? `${text.trimEnd()}
${unread}${reportIsClean(r) ? "" : "\n"}` : text;
}
var BRIEF_ITEMS = 8;
function checkText(r, alsoFails, brief) {
  if (reportIsClean(r)) {
    return `\u2713 ${r.fileCount} changed file(s) touch no recorded invariants (directly or via blast radius) and re-introduce nothing deliberately retired.`;
  }
  const out = [];
  const few = (all) => brief ? all.slice(0, BRIEF_ITEMS) : all;
  const rest = (all) => {
    if (brief && all.length > BRIEF_ITEMS) out.push(`  \u2026and ${all.length - BRIEF_ITEMS} more: hunch check`);
  };
  for (const f of r.unreadable ?? []) out.push(`  \u26D4 A rule file ${unreadableText(f)}
`);
  if (r.signoffs?.length) {
    out.push("Not signed off by an approver of this project:\n");
    for (const s of few(r.signoffs)) out.push(`  ${s.fails ? "\u26D4" : "\u26A0"} ${s.text}${s.statement ? `
      ${clip(s.statement, 240)}` : ""}
      ${s.id}
`);
    rest(r.signoffs);
  }
  if (r.ruleChanges?.length) {
    out.push(`Takes away or loosens ${r.ruleChanges.length} signed record(s) (have a person look):
`);
    for (const c of few(r.ruleChanges)) out.push(`  \u26A0 ${c.how}: ${clip(c.statement, 240)}
      ${c.id}
`);
    rest(r.ruleChanges);
  }
  if (r.direct.length) {
    out.push(`Directly touches ${r.direct.length} invariant(s):
`);
    const weight = (c) => isBroken(c) || c.ruleChange !== void 0 ? c.severity === "blocking" ? 0 : 1 : 2;
    const always = brief ? r.direct.filter((c) => c.draft && c.everywhere && weight(c) === 2) : [], shown = r.direct.filter((c) => !always.includes(c));
    for (const c of few(brief ? [...shown].sort((a, b) => weight(a) - weight(b)) : shown)) {
      const note = c.draft ? "  (draft: nobody signed it yet)" : r.strict && c.severity === "blocking" && !c.strictBlocks ? `  (${WHY_NOT_BLOCKING[c.downgrade ?? "low-confidence"]})` : "";
      if (brief && !isBroken(c) && c.ruleChange === void 0) {
        out.push(`  ${mark(c.severity)} [${c.severity}] ${clip(c.statement.replace(/\s+/g, " "))}${note} (${c.id} \xB7 ${c.files.length === 1 ? c.files[0] : `${c.files.length} files`})`);
        continue;
      }
      const unevaluable = c.unevaluable ? `
      \u203C NOT EVALUATED \u2014 ${c.unevaluable.reason}; added lines unavailable for: ${some(c.unevaluable.files)} (fails closed)` : "";
      out.push(`  ${mark(c.severity)} [${c.severity}] ${c.statement}${note}
      ${c.id} \xB7 in: ${some(c.files)}${c.rationale ? `
      rationale: ${c.rationale}` : ""}${unevaluable}${brokenLines(c).map((l) => `
      \u2717 breaks it \u2014 ${l}`).join("")}${c.ruleChange !== void 0 ? `
      ${ruleChangeText(c)}` : ""}${whyText(c.why)}`);
    }
    rest(shown);
    if (always.length) out.push(`  ${shown.length ? "\u2026and " : ""}${always.length} rule(s) for every file that nobody signed yet: hunch check`);
  }
  if (r.near.length) {
    out.push(`${r.direct.length ? "\n" : ""}Near ${r.near.length} invariant(s) via blast radius (a guarded dependency changed \u2014 review; never blocks):
`);
    for (const c of few(r.near)) {
      out.push(`  ${mark(c.severity)} [${c.severity}] ${c.statement}${c.draft ? "  (draft)" : ""}
      ${c.id}
      ${c.via.slice(0, 4).join("\n      ")}${c.via.length > 4 ? `
      \u2026+${c.via.length - 4} more path(s)` : ""}`);
    }
    rest(r.near);
  }
  if (r.regressions.length) {
    out.push(`${r.direct.length || r.near.length ? "\n" : ""}Re-introduces ${r.regressions.length} deliberately-retired item(s):
`);
    for (const h of few(r.regressions)) {
      out.push(`  ${h.blocking ? "\u26D4" : "\u26A0"} re-adds ${h.kind} \`${h.name}\` \u2014 ${h.decision} removed it${h.blocking ? " (blocking-linked)" : ""}
      \u201C${h.title}\u201D
      ${h.reason}`);
    }
    rest(r.regressions);
  }
  if (r.vetoes.length) {
    out.push(`${r.direct.length || r.near.length || r.regressions.length ? "\n" : ""}Brings back ${r.vetoes.length} approach(es) this project decided against:
`);
    for (const v of few(brief ? [...r.vetoes].sort((a, b) => Number(!!b.blocking) - Number(!!a.blocking)) : r.vetoes)) {
      out.push(`  ${v.blocking ? "\u26D4" : "\u26A0"} \u201C${clip(v.title)}\u201D (${v.decision})${v.blocking ? " blocks this" : " (a warning)"}
      rejected: ${clip(v.alternative)}
      chosen:   ${clip(v.chosen)}
      seen in:  ${v.evidence.slice(0, 4).join(", ")}${v.by ? `
      decided:  ${v.by}` : ""}${vetoChange(v).map((t) => `
      ${t}`).join("")}`);
    }
    rest(r.vetoes);
    out.push(`
  ${BACK_ON_PURPOSE}`);
  }
  if (r.redundant.length) {
    out.push(`${r.direct.length || r.near.length || r.regressions.length || r.vetoes.length ? "\n" : ""}Possibly re-implements ${r.redundant.length} symbol(s) that already exist (advisory \u2014 review, never blocks):
`);
    for (const x of few(r.redundant)) {
      out.push(`  \u27F2 adds ${x.kind} \`${x.name}\` \u2014 already defined in ${x.existingFile}`);
    }
    rest(r.redundant);
  }
  if (reportFailsStrict(r) || r.strict && alsoFails.length) {
    out.push(`
\u2717 ${[...strictBlockerReasons(r), ...alsoFails].join(" + ")} \u2014 review before committing.`);
  } else if (r.strict) {
    out.push(`
Review these. None of them blocks the commit.`);
  } else {
    out.push(`
Review that this still holds. (Nothing is blocked here; --strict fails on what a person confirmed as blocking.)`);
  }
  return out.join("\n");
}
function renderMarkdown(r, alsoFails = []) {
  const unread = unreadLine(r.unread ?? []);
  return unread ? `${checkMarkdown(r, alsoFails).trimEnd()}

${unread}` : checkMarkdown(r, alsoFails);
}
function checkMarkdown(r, alsoFails) {
  const H = "## \u{1F9E0} Hunch \u2014 Engineering Memory Guard";
  if (reportIsClean(r)) {
    return `${H}

\u2705 This PR touches **no recorded invariants** (directly or via blast radius) and re-introduces nothing deliberately retired across ${r.fileCount} changed file(s).${r.strict && alsoFails.length ? `

\u274C **It still needs review: ${alsoFails.join(" + ")}.** See below.` : ""}`;
  }
  const out = [H, ""];
  if (r.unreadable?.length) out.push("### \u26D4 Rule files nobody can read", ...r.unreadable.map((f) => `- A rule file ${unreadableText(`\`${f}\``)}`), "");
  if (r.signoffs?.length) out.push("### Not signed off by an approver of this project", ...r.signoffs.map((s) => `- ${s.fails ? "\u26D4" : "\u26A0"} ${signoffMd(s)}`), "");
  if (r.ruleChanges?.length) out.push("### \u26A0 Signed records this change takes away or loosens", ...r.ruleChanges.map(ruleChangeMd), "");
  const broken = r.direct.filter(isBroken), covering = r.direct.filter((c) => !isBroken(c));
  for (const [title, rules] of [["### \u26D4 This change breaks", broken], ["### \u2139\uFE0F Rules covering files you changed (a reminder, not a failure)", covering]]) {
    if (!rules.length) continue;
    out.push(title);
    for (const c of rules) {
      const note = c.draft ? " _(draft: nobody signed it yet)_" : r.strict && c.severity === "blocking" && !c.strictBlocks ? ` _(${WHY_NOT_BLOCKING[c.downgrade ?? "low-confidence"]})_` : "";
      out.push(`- **[${c.severity}] ${c.statement}** \u2014 \`${c.id}\`${note}`);
      out.push(`  - in: ${some(c.files, (f) => `\`${f}\``)}`);
      for (const l of brokenLines(c)) out.push(`  - \u2717 ${codeSpan(l)}`);
      if (c.unevaluable) out.push(`  - \u203C **Not evaluated** \u2014 ${c.unevaluable.reason}; added lines unavailable for ${some(c.unevaluable.files, (f) => `\`${f}\``)} _(fails closed)_`);
      if (c.ruleChange !== void 0) out.push(`  - ${ruleChangeText(c)}`);
      if (c.rationale) out.push(`  - _${c.rationale}_`);
      for (const line of whyMd(c.why)) out.push(line);
    }
    out.push("");
  }
  if (r.near.length) {
    out.push(`### \u26A0 Near-invariants (reached via blast radius \u2014 review, never blocks)`);
    for (const c of r.near) {
      out.push(`- **[${c.severity}] ${c.statement}** \u2014 \`${c.id}\`${c.draft ? " _(draft)_" : ""}`);
      out.push(`  - ${c.via.slice(0, 3).join("\n  - ")}${c.via.length > 3 ? `
  - \u2026+${c.via.length - 3} more path(s)` : ""}`);
    }
    out.push("");
  }
  if (r.regressions.length) {
    out.push(`### \u267B\uFE0F Re-introduces deliberately-retired code`);
    for (const h of r.regressions) {
      out.push(`- ${h.blocking ? "\u26D4" : "\u26A0"} re-adds ${h.kind} \`${h.name}\` \u2014 \`${h.decision}\` removed it${h.blocking ? " **(blocking-linked)**" : ""}`);
      out.push(`  - _${h.title}_`);
    }
    out.push("");
  }
  if (r.vetoes.length) {
    out.push(`### ${r.vetoBlocking ? "\u26D4" : "\u26A0"} Brings back an approach this project decided against`);
    for (const v of r.vetoes) {
      out.push(`- ${v.blocking ? "\u26D4" : "\u26A0"} ${clip(v.title)} (\`${v.decision}\`)${v.blocking ? " **blocks this**" : " _(a warning)_"}`);
      out.push(`  - rejected: _${clip(v.alternative)}_`);
      out.push(`  - chosen: ${clip(v.chosen)}`);
      out.push(`  - seen in: ${v.evidence.slice(0, 4).map((e) => `\`${e}\``).join(", ")}${v.by ? `
  - decided: ${v.by}` : ""}${vetoChange(v).map((t) => `
  - ${t}`).join("")}`);
    }
    out.push(BACK_ON_PURPOSE, "");
  }
  if (r.redundant.length) {
    out.push(`### \u27F2 Possibly re-implements existing code (advisory)`);
    for (const x of r.redundant) {
      out.push(`- \`${x.name}\` (${x.kind}) \u2014 already defined in \`${x.existingFile}\``);
    }
    out.push("");
  }
  const body = out.splice(0).join("\n") + "\n";
  out.push("---");
  if (reportFailsStrict(r) || r.strict && alsoFails.length) {
    out.push(`\u274C **Merge requires review: ${[...strictBlockerReasons(r), ...alsoFails].join(" + ")}.** Check the cited evidence and verify that the recorded requirements still hold before merging.`);
  } else if (r.strict) {
    out.push(`\u2139\uFE0F These are reminders, **not blocking** this PR.`);
  } else {
    out.push(`\u2139\uFE0F Advisory \u2014 review that these invariants still hold.`);
  }
  out.push(`
<sub>\u{1F9E0} Hunch \xB7 engineering memory \xB7 run \`hunch why <file>\` for the full reasoning.</sub>`);
  return capMarkdown(body, out.join("\n"), MARKDOWN_MAX - 1e4);
}
var COMMENT_ITEMS = 8;
var ruleChangeMd = (c) => `- This change ${c.how}: **${clip(c.statement, 240)}** (\`${c.id}\`)`;
var signoffMd = (s) => `${s.text}${s.statement ? `: **${clip(s.statement, 240)}**` : ""} (\`${s.id}\`)`;
function renderComment(r, extras = {}) {
  const fix = (r.unreadable ?? []).map((f) => `- A rule file ${unreadableText(codeSpan(f))}`);
  const broken = /* @__PURE__ */ new Set([...r.direct.filter((c) => c.ruleChange && c.strictBlocks).map((c) => c.id), ...r.vetoes.filter((v) => v.ruleChange).map((v) => v.decision), ...(extras.conformance ?? []).map((c) => c.decision), ...(extras.policies ?? []).filter((p) => p.blocks).map((p) => p.id)]);
  const look = (r.ruleChanges ?? []).filter((c) => !broken.has(c.id)).map(ruleChangeMd);
  for (const s of r.signoffs ?? []) (s.fails ? fix : look).push(`- ${signoffMd(s)}`);
  for (const c of r.direct.filter(isBroken)) {
    const why = c.why?.decision ? `${clip(c.why.decision.title)} (\`${c.why.decision.id}\`)` : clip(c.rationale);
    (c.strictBlocks ? fix : look).push([
      `- **${clip(c.statement, 240)}** (\`${c.id}\`${c.draft ? ", a draft nobody signed yet" : ""})`,
      ...c.ruleChange !== void 0 ? [`  - ${ruleChangeText(c)}`] : [],
      ...brokenLines(c).map((l) => `  - ${codeSpan(l.replace(/: \/.*?\/[a-z]* matched: /, ": "))}`),
      ...c.unevaluable ? [`  - could not be checked (${c.unevaluable.reason}): ${c.unevaluable.files.slice(0, 5).map(codeSpan).join(", ")}`] : [],
      ...why ? [`  - Why: ${why}`] : []
    ].join("\n"));
  }
  for (const h of r.regressions) {
    (h.blocking ? fix : look).push(`- Brings back ${codeSpan(h.name)}, which was removed on purpose: ${clip(h.title)} (\`${h.decision}\`)`);
  }
  for (const v of r.vetoes) {
    (v.blocking ? fix : look).push(`- Goes back to an approach that was turned down: ${clip(v.alternative)}
  - Chosen instead: ${clip(v.chosen)} (\`${v.decision}\`)
  - Seen in: ${v.evidence.slice(0, 4).map(codeSpan).join(", ")}${vetoChange(v).map((t) => `
  - ${t}`).join("")}`);
  }
  for (const c of extras.conformance ?? []) {
    fix.push(`- **${clip(c.title)}** no longer holds (\`${c.decision}\`)
  - ${clip(c.detail, 240)}${c.why ? `
  - Why: ${clip(c.why)}` : ""}`);
  }
  for (const p of extras.policies ?? []) {
    if (p.blocks || p.gateError || p.result === "error") fix.push(`- Policy \`${p.id}\`: ${clip(p.explanation, 240)}${p.gateError ? `
  - ${clip(p.gateError, 240)}` : ""}`);
    else if (p.result === "violated") look.push(`- Policy \`${p.id}\`: ${clip(p.explanation, 240)}`);
  }
  for (const s of extras.scanIssues ?? []) fix.push(`- ${codeSpan(s.path)} could not be read, so nothing in it was checked: ${clip(s.detail, 240)}`);
  for (const d of extras.docs ?? []) look.push(`- ${codeSpan(d.id)} ${clip(d.detail, 240)}`);
  if (!fix.length && !look.length) return "";
  const things = (n) => `${n} thing${n === 1 ? "" : "s"}`;
  const list = (items) => [...items.slice(0, COMMENT_ITEMS), ...items.length > COMMENT_ITEMS ? [`- \u2026and ${items.length - COMMENT_ITEMS} more in the full report`] : []];
  const out = [fix.length ? `## \u26D4 Hunch: ${things(fix.length)} to fix before merging` : `## Hunch: ${things(look.length)} worth a look`, ""];
  if (fix.length) out.push(...list(fix));
  if (look.length) out.push(...fix.length ? ["", "### Worth a look"] : [], ...list(look));
  out.push("", "<sub>From the decisions and rules this project keeps for its people and AI assistants. `hunch why <file>` has the full story.</sub>");
  return out.join("\n");
}
var sarifLoc = (file) => file ? [{ physicalLocation: { artifactLocation: { uri: file.replace(/\\/g, "/") } } }] : void 0;
function renderSarif(r, version, extras = {}) {
  const rules = /* @__PURE__ */ new Map();
  const results = [];
  const add = (ruleId, level, text, ruleText, file) => {
    if (!rules.has(ruleId)) rules.set(ruleId, { id: ruleId, shortDescription: { text: clip(ruleText, 300) }, defaultConfiguration: { level } });
    results.push({ ruleId, level, message: { text }, ...sarifLoc(file) ? { locations: sarifLoc(file) } : {} });
  };
  for (const c of r.direct) {
    const level = c.strictBlocks ? "error" : c.severity === "advisory" ? "note" : "warning";
    let text = `[${c.severity}] ${c.statement}`;
    if (c.draft) text += " (draft: nobody signed it yet)";
    if (c.rationale) text += ` \u2014 ${c.rationale}`;
    if (c.ruleChange !== void 0) text += `
${ruleChangeText(c)}`;
    if (c.downgrade) text += ` (${WHY_NOT_BLOCKING[c.downgrade]})`;
    if (c.unevaluable) text += `
NOT EVALUATED (fails closed): ${c.unevaluable.reason}; added lines unavailable for ${some(c.unevaluable.files)}`;
    for (const l of brokenLines(c)) text += `
breaks it: ${l}`;
    if (c.why?.decision) text += `
why: \u201C${c.why.decision.title}\u201D (${c.why.decision.id})`;
    if (c.why?.bug) text += `
guards against: ${c.why.bug.title} (${c.why.bug.id})`;
    add(c.id, level, text, c.statement, c.files[0]);
  }
  for (const f of r.unreadable ?? []) add("hunch/unreadable-rule", "error", `A rule file ${unreadableText(f)}`, "A rule file cannot be read", f);
  for (const s of r.signoffs ?? []) add(s.id, s.fails ? "error" : "warning", s.statement ? `${s.text}: ${s.statement}` : s.text, s.statement || s.text);
  for (const c of r.ruleChanges ?? []) add(c.id, "warning", `This change ${c.how}: ${c.statement}`, c.statement);
  for (const n of r.near) {
    add(n.id, "note", `[${n.severity}] near via blast radius: ${n.statement}${n.via[0] ? `
via ${n.via[0]}` : ""}`, n.statement);
  }
  for (const h of r.regressions) {
    add(h.decision, h.blocking ? "error" : "warning", `re-adds ${h.kind} \`${h.name}\` \u2014 ${h.decision} deliberately removed it: \u201C${h.title}\u201D. ${h.reason}`, h.title);
  }
  for (const v of r.vetoes) {
    add(v.decision, v.blocking ? "error" : "warning", `brings back \u201C${clip(v.alternative)}\u201D, which this project decided against; chosen instead: \u201C${clip(v.chosen)}\u201D (${v.decision})${vetoChange(v).map((t) => `
${t}`).join("")}`, v.title);
  }
  for (const x of r.redundant) {
    add("hunch/redundant-symbol", "note", `adds ${x.kind} \`${x.name}\` \u2014 already defined in ${x.existingFile}`, "Possibly re-implements an existing symbol", x.existingFile);
  }
  for (const c of extras.conformance ?? []) {
    let text = `architectural conformance violated: ${c.detail} (\u201C${c.title}\u201D)`;
    if (c.why) text += `
why: ${c.why}`;
    if (c.bug) text += `
prevents recurrence of: ${c.bug}`;
    add(c.decision, "error", text, c.title);
  }
  for (const p of extras.policies ?? []) {
    const level = p.blocks || p.gateError ? "error" : p.result === "satisfied" ? "note" : "warning";
    let text = `policy ${p.result}${p.blocks ? " (authorized block)" : ""}: ${p.explanation}
receipt: ${p.receipt}`;
    if (p.gateError) text += `
gate error: ${p.gateError}`;
    add(p.id, level, text, `Constitution policy ${p.id}`);
  }
  for (const s of extras.scanIssues ?? []) {
    add("hunch/incomplete-scan", "error", `semantic source scan rejected ${s.path}: ${s.detail} [${s.code}] \u2014 an omitted file could hide a violation, so strict fails closed`, "Incomplete semantic source scan", s.path);
  }
  const doc = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "hunch",
          informationUri: "https://github.com/davesheffer/hunch",
          version,
          rules: [...rules.values()]
        }
      },
      ...extras.note ? { invocations: [{ executionSuccessful: true, toolExecutionNotifications: [{ level: "note", message: { text: extras.note } }] }] } : {},
      results
    }]
  };
  return JSON.stringify(doc, null, 2);
}

// src/store/designHome.ts
import { existsSync as existsSync3, rmSync as rmSync2 } from "node:fs";
import { join as join6 } from "node:path";
var ownFile = (store, source) => join6(store.personalHunch, draftPath(source).slice(".hunch/".length));
function designHome(store, root, source) {
  const shared = store.memoryOverlayDir;
  const own = existsSync3(ownFile(store, source)) || store.workingPrivately && !readDraft(root, source, shared);
  return own ? { dir: store.personalHunch, own } : { dir: shared, own };
}
var ownDesigns = (store) => listDrafts(store.personalHunch, store.personalHunch).filter((d) => existsSync3(ownFile(store, d.source)));
function allDesigns(store, root) {
  const own = ownDesigns(store), mine = new Set(own.map((d) => d.source));
  return [
    ...own.map((draft) => ({ draft, home: store.personalHunch })),
    ...listDrafts(root, store.memoryOverlayDir).filter((d) => !mine.has(d.source)).map((draft) => ({ draft, home: store.memoryOverlayDir }))
  ].sort((a, b) => a.draft.source.localeCompare(b.draft.source));
}
function shareDesign(store, root, source) {
  if (store.workingPrivately) throw new Error("you are still working privately; run `hunch work shared` first");
  const shared = store.memoryOverlayDir, draft = readDraft(store.personalHunch, source, store.personalHunch);
  if (!draft) throw new Error(`no private design ${source} on this machine`);
  if (readDraft(root, source, shared)) throw new Error(`${source} is already shared`);
  writeDraft(root, draft, shared);
  rmSync2(ownFile(store, source), { force: true });
}

// src/core/format.ts
function formatSearchHit(hit, record, isPrivate = false) {
  const mark2 = isPrivate ? " (private)" : "";
  if (isStateKind(hit.kind) && record) {
    return `\u2022 ${renderStateLine(hit.kind, record)}
    ${hit.ref}${mark2}`;
  }
  return `\u2022 [${hit.kind}${decisionStatusTag(hit.kind, record)}] ${hit.ref}${mark2} \u2014 ${hit.title}
    ${hit.snippet}`;
}
function ruleStateTag(c) {
  if (c.status !== "retired" && replacedNote(c)) return `${c.status === "draft" ? " \xB7 draft, not in force" : ""} \xB7${replacedNote(c).replace(/[()]/g, "")}`;
  return c.status === "draft" ? " \xB7 draft, not in force" : c.status === "retired" ? " \xB7 retired" : c.challenge ? " \xB7 challenged" : "";
}
function decisionStatusTag(kind, record) {
  if (kind === "constraints" && record) return ruleStateTag(record);
  if (kind !== "decisions" || !record) return "";
  const { title, status, superseded_by, valid_to } = record;
  const now = standing({ status: status ?? "accepted", superseded_by: superseded_by ?? null, title: title ?? "" });
  if (now !== "accepted") return ` \xB7 ${now}`;
  return valid_to ? ` \xB7 closed ${valid_to.slice(0, 10)}` : "";
}
var ANSWER_CHARS = 7500;
function fitting(lines, budget) {
  let used = 0;
  let shown = 0;
  while (shown < lines.length && (used += lines[shown].length + 1) <= budget) shown++;
  return shown;
}
function fitLines(lines, narrow, budget = ANSWER_CHARS) {
  const shown = fitting(lines, budget);
  return shown === lines.length ? lines.join("\n") : [...lines.slice(0, shown), `\u2026(+${lines.length - shown} more; ${narrow})`].join("\n");
}
function formatStructure(v, graphMissing = null) {
  const NL = "\n";
  if (graphMissing && v.kind !== "none") return withGraphNote(graphMissing, formatStructure(v));
  if (v.kind === "none") {
    if (graphMissing) return `\u26A0 ${graphMissing}`;
    if (v.unread?.length) return v.realFile ? `"${v.target}" is not indexed (${v.unread[0].language} isn't supported yet), so its symbols and callers are unknown: read the file. hunch_why still has its recorded decisions and rules.` : `${v.target}/ is not indexed: ${listUnread(v.unread)}, not supported yet. Search it as usual; hunch_why still has its recorded decisions and rules.`;
    if (v.realFile) return `"${v.target}" is a real file, but the index holds no symbols for it \u2014 nothing to outline. Run hunch index if the repo changed, or hunch_why for its recorded decisions and invariants.`;
    if (v.elsewhere) return `"${v.target}" is indexed but not in this working tree: it is on another branch or was deleted. Run hunch index to refresh the index.`;
    return `Nothing indexed matches "${v.target}" \u2014 not a known file, directory, or symbol. Run hunch index if the repo changed, or hunch_query for fuzzy search.`;
  }
  if (v.kind === "repo") {
    const gap = v.unread?.length ? `Not in this map, because Hunch can't read them yet: ${listUnread(v.unread)}. Search those as usual.` : "";
    const out2 = [gap ? `# Repo structure (the indexed part)${NL}${gap}` : `# Repo structure (from the graph \u2014 no grep needed)`];
    if (v.components.length) {
      out2.push(`${NL}## Components`);
      out2.push(fitLines(v.components.map((c) => `- ${c.name}: ${c.responsibility} (${c.paths.join(", ").slice(0, 400)})`), "ask for a folder", ANSWER_CHARS * 0.6));
    }
    if (!v.components.length && !v.dirs.length) {
      if (!gap) out2.push(`${NL}Nothing indexed yet \u2014 no components and no symbols in the graph. Run hunch index to build it.`);
      return out2.join(NL);
    }
    out2.push(`${NL}## Directories (by symbol count)`);
    for (const d of v.dirs.slice(0, 20)) out2.push(`- ${d.dir} \u2014 ${d.files} file(s), ${d.symbols} symbol(s)`);
    if (v.dirs.length > 20) out2.push(`  \u2026(+${v.dirs.length - 20} more)`);
    return out2.join(NL);
  }
  if (v.kind === "dir") {
    const line = (f) => `- ${f.file}: ${f.symbols.map((s) => `${s.name}${s.fan_in ? ` (fan-in ${s.fan_in})` : ""}`).join(", ")}${f.count > STRUCTURE_FILE_SYMBOLS ? ` \u2026(+${f.count - STRUCTURE_FILE_SYMBOLS})` : ""}`;
    const unread = v.unread?.length ? [`Not indexed here: ${listUnread(v.unread)}.`] : [];
    if (v.files.length === v.total.files) {
      const all = [`# ${v.dir}/ \u2014 ${v.files.length} indexed file(s)`, ...v.files.map(line), ...unread].join(NL);
      if (all.length <= ANSWER_CHARS) return all;
    }
    const out2 = [`# ${v.dir}/ \u2014 ${v.total.files} indexed file(s), ${v.total.symbols} symbol(s): too many to list, so this is a summary`];
    if (v.subdirs.length) {
      out2.push(`${NL}## Subfolders (ask for one to see inside it)`);
      out2.push(fitLines(v.subdirs.map((d) => `- ${d.dir} \u2014 ${d.files} file(s), ${d.symbols} symbol(s)`), "smaller ones, by name", ANSWER_CHARS * 0.45));
    }
    const busiest = [...v.files].sort((x, y) => y.fan_in - x.fan_in || y.count - x.count).map(line);
    const shown = busiest.slice(0, fitting(busiest, ANSWER_CHARS - out2.join(NL).length));
    out2.push(`${NL}## Most connected files (${shown.length} of ${v.total.files})`, ...shown);
    out2.push(...unread);
    return out2.join(NL);
  }
  if (v.kind === "file") {
    const rows = v.symbols.map((sy) => `- ${sy.name} [${sy.kind}] loc ${sy.loc}, fan-in ${sy.fan_in}, fan-out ${sy.fan_out}${sy.callers.length ? `${NL}    called by: ${sy.callers.join("; ")}` : ""}`);
    return [`# ${v.file} \u2014 outline (${v.symbols.length} symbol(s))`, fitLines(rows, "most used shown first; ask for one by name")].join(NL);
  }
  const out = [`# "${v.matches[0]?.name}" \u2014 ${v.matches.length} definition site(s)`];
  for (const m of v.matches) {
    out.push(`- ${m.name} [${m.kind}] @ ${m.file} (fan-in ${m.fan_in}, fan-out ${m.fan_out})`);
    if (m.callers.length) out.push(`    called by: ${m.callers.join("; ")}`);
    if (m.callees.length) out.push(`    reaches:   ${m.callees.join("; ")}`);
  }
  return out.join(NL);
}

// src/core/changeIdentity.ts
import { execFileSync as execFileSync2, spawnSync } from "node:child_process";
import { createHash as createHash3 } from "node:crypto";
var CHANGE_IDENTITY_SCHEMA_VERSION = "hunch.change-identity/1";
var CHANGE_IDENTITY_ALGORITHM = "git-raw-tree-delta-sha256/1";
var GIT_OBJECT = /^[a-f0-9]{40,64}$/;
var SHA2562 = /^sha256:[a-f0-9]{64}$/;
var CHANGE_ID = /^hchg_[a-f0-9]{24}$/;
var MAX_GIT_OUTPUT = 64 * 1024 * 1024;
var MAX_CHANGED_FILES = 16384;
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha256(value) {
  return `sha256:${createHash3("sha256").update(value).digest("hex")}`;
}
function gitEnvironment() {
  const environment = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", LC_ALL: "C", LANG: "C" };
  for (const name of [
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE",
    "GIT_REPLACE_REF_BASE",
    "GIT_PREFIX",
    "GIT_INTERNAL_SUPER_PREFIX",
    "GIT_SHALLOW_FILE",
    "GIT_COMMON_DIR"
  ]) delete environment[name];
  for (const name of Object.keys(environment)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(name)) delete environment[name];
  }
  return environment;
}
function gitText(root, args, input) {
  try {
    return execFileSync2("git", ["-C", root, ...args], {
      encoding: "utf8",
      env: gitEnvironment(),
      input,
      maxBuffer: MAX_GIT_OUTPUT,
      stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
      timeout: 15e3
    }).trim();
  } catch (error) {
    const stderr = error.stderr?.toString("utf8").trim().replace(/[\r\n]+/g, " ");
    throw new Error(`could not derive exact Git change identity${stderr ? `: ${stderr.slice(0, 500)}` : ""}`);
  }
}
function gitBytes(root, args) {
  try {
    return execFileSync2("git", ["-C", root, ...args], {
      encoding: "buffer",
      env: gitEnvironment(),
      maxBuffer: MAX_GIT_OUTPUT,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15e3
    });
  } catch (error) {
    const stderr = error.stderr?.toString("utf8").trim().replace(/[\r\n]+/g, " ");
    throw new Error(`could not derive exact Git change identity${stderr ? `: ${stderr.slice(0, 500)}` : ""}`);
  }
}
function exactCommit(root, ref) {
  if (!ref.trim() || /[\0\r\n]/.test(ref) || ref.length > 1024) throw new Error("Git revision is invalid");
  const revision = gitText(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]);
  if (!GIT_OBJECT.test(revision)) throw new Error("Git did not return an exact commit object");
  return revision;
}
function patchId(root, base, head) {
  const diff = gitBytes(root, [
    "diff",
    "--binary",
    "--full-index",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    base,
    head,
    "--"
  ]);
  const result = spawnSync("git", ["patch-id", "--stable"], {
    cwd: root,
    env: gitEnvironment(),
    input: diff,
    encoding: "utf8",
    maxBuffer: MAX_GIT_OUTPUT,
    timeout: 15e3,
    stdio: ["pipe", "pipe", "pipe"]
  });
  if (result.error || result.status !== 0) throw new Error("could not derive interoperable Git patch ID");
  const value = result.stdout.trim().split(/\s+/)[0] ?? "";
  if (!value) return null;
  if (!GIT_OBJECT.test(value)) throw new Error("Git returned an invalid patch ID");
  return value;
}
function deriveChangeIdentity(root, baseRef, headRef = "HEAD") {
  const baseRevision = exactCommit(root, baseRef);
  const headRevision = exactCommit(root, headRef);
  const baseTree = gitText(root, ["rev-parse", "--verify", `${baseRevision}^{tree}`]);
  const headTree = gitText(root, ["rev-parse", "--verify", `${headRevision}^{tree}`]);
  if (!GIT_OBJECT.test(baseTree) || !GIT_OBJECT.test(headTree)) throw new Error("Git tree identity is invalid");
  const rawDelta = gitBytes(root, [
    "diff-tree",
    "--no-commit-id",
    "--raw",
    "--full-index",
    "-r",
    "-z",
    "--no-renames",
    baseRevision,
    headRevision,
    "--"
  ]);
  if (rawDelta.byteLength === 0) throw new Error("exact Git change is empty");
  const rawPaths = gitBytes(root, ["diff", "--name-only", "-z", "--no-renames", baseRevision, headRevision, "--"]);
  const pathLengths = [];
  let start = 0;
  for (let index = 0; index < rawPaths.length; index++) {
    if (rawPaths[index] !== 0) continue;
    pathLengths.push(index - start);
    start = index + 1;
  }
  if (!rawPaths.length || rawPaths[rawPaths.length - 1] !== 0 || start !== rawPaths.length || !pathLengths.length || pathLengths.length > MAX_CHANGED_FILES || pathLengths.some((length) => length < 1 || length > 4096)) {
    throw new Error("exact Git change has an invalid or unbounded file set");
  }
  const deltaHash = sha256(rawDelta);
  const changeSeed = canonical({ algorithm: CHANGE_IDENTITY_ALGORITHM, delta_hash: deltaHash });
  const changeId = `hchg_${sha256(changeSeed).slice("sha256:".length, "sha256:".length + 24)}`;
  const unsigned = {
    schema: CHANGE_IDENTITY_SCHEMA_VERSION,
    algorithm: CHANGE_IDENTITY_ALGORITHM,
    change_id: changeId,
    base_revision: baseRevision,
    head_revision: headRevision,
    base_tree: baseTree,
    head_tree: headTree,
    delta_hash: deltaHash,
    patch_id: patchId(root, baseRevision, headRevision),
    file_count: pathLengths.length,
    paths_hash: sha256(rawPaths)
  };
  const identity = { ...unsigned, content_hash: sha256(canonical(unsigned)) };
  assertChangeIdentity(identity);
  return identity;
}
function assertChangeIdentity(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("change identity is invalid");
  const identity = value;
  const expectedFields = [
    "schema",
    "algorithm",
    "change_id",
    "base_revision",
    "head_revision",
    "base_tree",
    "head_tree",
    "delta_hash",
    "patch_id",
    "file_count",
    "paths_hash",
    "content_hash"
  ];
  if (Object.keys(value).sort(compareCodeUnits).join("\0") !== expectedFields.sort(compareCodeUnits).join("\0") || identity.schema !== CHANGE_IDENTITY_SCHEMA_VERSION || identity.algorithm !== CHANGE_IDENTITY_ALGORITHM || !CHANGE_ID.test(identity.change_id) || !GIT_OBJECT.test(identity.base_revision) || !GIT_OBJECT.test(identity.head_revision) || !GIT_OBJECT.test(identity.base_tree) || !GIT_OBJECT.test(identity.head_tree) || !SHA2562.test(identity.delta_hash) || identity.patch_id !== null && !GIT_OBJECT.test(identity.patch_id) || !Number.isSafeInteger(identity.file_count) || identity.file_count < 1 || identity.file_count > MAX_CHANGED_FILES || !SHA2562.test(identity.paths_hash) || !SHA2562.test(identity.content_hash)) {
    throw new Error("change identity fields are invalid");
  }
  const expectedChange = `hchg_${sha256(canonical({ algorithm: identity.algorithm, delta_hash: identity.delta_hash })).slice("sha256:".length, "sha256:".length + 24)}`;
  const { content_hash: _contentHash, ...unsigned } = identity;
  if (identity.change_id !== expectedChange || identity.content_hash !== sha256(canonical(unsigned))) {
    throw new Error("change identity seal is invalid");
  }
}

// src/core/projectDna.ts
import { execFileSync as execFileSync3 } from "node:child_process";
import { createHash as createHash5 } from "node:crypto";

// src/core/projectDnaHostEvidence.ts
import { createHash as createHash4 } from "node:crypto";
var PROJECT_DNA_HOST_EVIDENCE_SCHEMA_VERSION = "hunch.project-dna-host-evidence/1";
var GIT_OBJECT2 = /^[a-f0-9]{40,64}$/;
var SHA2563 = /^sha256:[a-f0-9]{64}$/;
var ITEM_ID = /^pdnahi_[a-f0-9]{20}$/;
var SET_ID = /^pdnah_[a-f0-9]{24}$/;
var SOURCE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/#-]{0,255}$/;
var MAX_ITEMS = 64;
var MAX_TITLE = 500;
var MAX_BODY = 8e3;
var PROJECT_DNA_HOST_EVIDENCE_KINDS = ["pull_request", "review_comment"];
var PROJECT_DNA_HOST_EVIDENCE_DISPOSITIONS = [
  "merged",
  "approved",
  "changes_requested",
  "commented"
];
var PROJECT_DNA_HOST_EVIDENCE_AUTHOR_ROLES = ["maintainer", "contributor", "unknown"];
function canonical2(value) {
  if (Array.isArray(value)) return `[${value.map(canonical2).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical2(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha2562(value) {
  return `sha256:${createHash4("sha256").update(value).digest("hex")}`;
}
function exactFields(value, fields) {
  return Object.keys(value).sort(compareCodeUnits).join("\0") === [...fields].sort(compareCodeUnits).join("\0");
}
function boundedText(value, maximum, label) {
  if (value === null) return null;
  if (typeof value !== "string") throw new Error(`Project DNA host evidence ${label} is invalid`);
  const normalized = value.replace(/\r\n?/g, "\n").trim();
  if (!normalized || normalized.length > maximum || normalized.includes("\0")) {
    throw new Error(`Project DNA host evidence ${label} is invalid`);
  }
  return normalized;
}
function dispositionMatchesKind(kind, disposition) {
  return kind === "pull_request" ? disposition === "merged" : disposition === "approved" || disposition === "changes_requested" || disposition === "commented";
}
function assertProjectDnaHostEvidence(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Project DNA host evidence set is invalid");
  }
  const evidence = value;
  if (!exactFields(value, [
    "schema",
    "repository_revision",
    "items",
    "evidence_set_id",
    "content_hash"
  ]) || evidence.schema !== PROJECT_DNA_HOST_EVIDENCE_SCHEMA_VERSION || !GIT_OBJECT2.test(evidence.repository_revision) || !Array.isArray(evidence.items) || evidence.items.length < 1 || evidence.items.length > MAX_ITEMS || !SET_ID.test(evidence.evidence_set_id) || !SHA2563.test(evidence.content_hash)) {
    throw new Error("Project DNA host evidence set fields are invalid");
  }
  const refs = /* @__PURE__ */ new Set();
  const ids = /* @__PURE__ */ new Set();
  let previous = "";
  for (const item of evidence.items) {
    if (!item || typeof item !== "object" || Array.isArray(item) || !exactFields(item, [
      "kind",
      "ref",
      "disposition",
      "author_role",
      "title",
      "body",
      "item_id",
      "content_hash"
    ]) || !PROJECT_DNA_HOST_EVIDENCE_KINDS.includes(item.kind) || !SOURCE_REF.test(item.ref) || !PROJECT_DNA_HOST_EVIDENCE_DISPOSITIONS.includes(item.disposition) || !PROJECT_DNA_HOST_EVIDENCE_AUTHOR_ROLES.includes(item.author_role) || !dispositionMatchesKind(item.kind, item.disposition) || !ITEM_ID.test(item.item_id) || !SHA2563.test(item.content_hash) || refs.has(item.ref) || ids.has(item.item_id) || previous && compareCodeUnits(previous, item.item_id) >= 0) {
      throw new Error("Project DNA host evidence item fields are invalid");
    }
    const unsigned = {
      kind: item.kind,
      ref: item.ref,
      disposition: item.disposition,
      author_role: item.author_role,
      title: boundedText(item.title, MAX_TITLE, "title"),
      body: boundedText(item.body, MAX_BODY, "body")
    };
    if (item.title !== unsigned.title || item.body !== unsigned.body || unsigned.title === null && unsigned.body === null || unsigned.kind === "pull_request" && unsigned.title === null || unsigned.kind === "review_comment" && (unsigned.title !== null || unsigned.body === null)) {
      throw new Error("Project DNA host evidence item content is invalid");
    }
    const expectedId = `pdnahi_${sha2562(canonical2(unsigned)).slice("sha256:".length, "sha256:".length + 20)}`;
    const sealed2 = { ...unsigned, item_id: item.item_id };
    if (item.item_id !== expectedId || item.content_hash !== sha2562(canonical2(sealed2))) {
      throw new Error("Project DNA host evidence item seal is invalid");
    }
    refs.add(item.ref);
    ids.add(item.item_id);
    previous = item.item_id;
  }
  const { evidence_set_id: _setId, content_hash: _hash, ...base } = evidence;
  const expectedSetId = `pdnah_${sha2562(canonical2(base)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...base, evidence_set_id: evidence.evidence_set_id };
  if (evidence.evidence_set_id !== expectedSetId || evidence.content_hash !== sha2562(canonical2(sealed))) {
    throw new Error("Project DNA host evidence set seal is invalid");
  }
}

// src/core/projectDna.ts
var PROJECT_DNA_SCHEMA_VERSION = "hunch.project-dna/1";
var PROJECT_DNA_MATCH_SCHEMA_VERSION = "hunch.project-dna-match/1";
var GIT_OBJECT3 = /^[a-f0-9]{40,64}$/;
var SHA2564 = /^sha256:[a-f0-9]{64}$/;
var PROFILE_ID = /^pdna_[a-f0-9]{24}$/;
var REPOSITORY_ID = /^pdnar_[a-f0-9]{24}$/;
var MAX_GIT_OUTPUT2 = 8 * 1024 * 1024;
var MAX_HISTORY = 200;
var MIN_HISTORY = 5;
var MAX_EVIDENCE = 8;
var MAX_TRAITS = 64;
var MAX_FILE_BYTES = 256 * 1024;
var PROJECT_DNA_CATEGORIES = ["communication", "engineering", "review", "culture", "vocabulary"];
var STOP_WORDS = /* @__PURE__ */ new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "with",
  "without",
  "add",
  "adds",
  "added",
  "fix",
  "fixes",
  "fixed",
  "update",
  "updates",
  "updated",
  "change",
  "changes",
  "changed",
  "remove",
  "removes",
  "removed",
  "merge"
]);
var SOURCE_FILES = [
  "CONTRIBUTING.md",
  ".github/CONTRIBUTING.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/pull_request_template.md",
  "PULL_REQUEST_TEMPLATE.md",
  "AGENTS.md",
  "CLAUDE.md"
];
function canonical3(value) {
  if (Array.isArray(value)) return `[${value.map(canonical3).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical3(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha2563(value) {
  return `sha256:${createHash5("sha256").update(value).digest("hex")}`;
}
function gitEnvironment2() {
  const environment = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", LC_ALL: "C", LANG: "C" };
  for (const name of [
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE",
    "GIT_REPLACE_REF_BASE",
    "GIT_PREFIX",
    "GIT_INTERNAL_SUPER_PREFIX",
    "GIT_SHALLOW_FILE",
    "GIT_COMMON_DIR"
  ]) delete environment[name];
  for (const name of Object.keys(environment)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(name)) delete environment[name];
  }
  return environment;
}
function gitBytes2(root, args, maxBuffer = MAX_GIT_OUTPUT2) {
  try {
    return execFileSync3("git", ["-C", root, ...args], {
      encoding: "buffer",
      env: gitEnvironment2(),
      maxBuffer,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15e3
    });
  } catch (error) {
    const stderr = error.stderr?.toString("utf8").trim().replace(/[\r\n]+/g, " ");
    throw new Error(`could not inspect repository DNA${stderr ? `: ${stderr.slice(0, 500)}` : ""}`);
  }
}
function gitText2(root, args) {
  return gitBytes2(root, args).toString("utf8").trim();
}
function exactCommit2(root, ref) {
  if (!ref.trim() || /[\0\r\n]/.test(ref) || ref.length > 1024) throw new Error("Git revision is invalid");
  let revision;
  try {
    revision = gitText2(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]);
  } catch (error) {
    if (!/Needed a single revision|unknown revision|bad revision/i.test(error.message)) throw error;
    throw new Error(`Git revision ${JSON.stringify(ref)} does not name a commit in this repository`);
  }
  if (!GIT_OBJECT3.test(revision)) throw new Error("Git did not return an exact commit object");
  return revision;
}
function committedFile(root, revision, path) {
  const type = execFileSync3("git", ["-C", root, "cat-file", "-t", `${revision}:${path}`], {
    encoding: "utf8",
    env: gitEnvironment2(),
    maxBuffer: 1024,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 5e3
  }).trim();
  if (type !== "blob") return null;
  const sizeText = gitText2(root, ["cat-file", "-s", `${revision}:${path}`]);
  const size = Number(sizeText);
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_BYTES) return null;
  const bytes = gitBytes2(root, ["show", `${revision}:${path}`], MAX_FILE_BYTES + 1);
  if (bytes.byteLength !== size || bytes.includes(0)) return null;
  return bytes;
}
function tryCommittedFile(root, revision, path) {
  try {
    return committedFile(root, revision, path);
  } catch {
    return null;
  }
}
function confidence(ratio, sampleCount, floor = 0.6) {
  const boundedRatio = Math.max(0, Math.min(1, ratio));
  const sampleFactor = Math.min(1, sampleCount / 30);
  return Number(Math.max(floor, boundedRatio * (0.75 + 0.25 * sampleFactor)).toFixed(3));
}
function traitId(category, key, claim) {
  return `pdnat_${sha2563(canonical3({ category, key, claim })).slice("sha256:".length, "sha256:".length + 20)}`;
}
function makeTrait(category, key, claim, confidenceValue, evidence) {
  return {
    id: traitId(category, key, claim),
    category,
    key,
    claim,
    confidence: Number(Math.max(0, Math.min(1, confidenceValue)).toFixed(3)),
    observation_state: "observed",
    freshness: "current",
    contradiction: "none",
    evidence: [...evidence].sort((left, right) => compareCodeUnits(left.ref, right.ref)).slice(0, MAX_EVIDENCE)
  };
}
function historyEvidence(revision, subjects) {
  return {
    kind: "git-history",
    ref: `git:subjects:${subjects.length}`,
    revision,
    content_hash: sha2563(subjects.join("\0")),
    sample_count: subjects.length,
    provenance: "committed-repository",
    visibility: "repository"
  };
}
function fileEvidence(revision, path, bytes) {
  return {
    kind: "committed-file",
    ref: path,
    revision,
    content_hash: sha2563(bytes),
    sample_count: 1,
    provenance: "committed-repository",
    visibility: "repository"
  };
}
function hostEvidenceEvidence(revision, hostEvidence, sampleCount) {
  return {
    kind: "host-evidence",
    ref: `host:${hostEvidence.evidence_set_id}`,
    revision,
    content_hash: hostEvidence.content_hash,
    sample_count: sampleCount,
    provenance: "host-provided",
    visibility: "repository"
  };
}
function repositoryId(root, revision) {
  const roots = gitText2(root, ["rev-list", "--max-parents=0", revision, "--"]).split("\n").map((value) => value.trim()).filter(Boolean).sort(compareCodeUnits);
  if (!roots.length || roots.some((value) => !GIT_OBJECT3.test(value))) {
    throw new Error("Git did not return a stable repository lineage identity");
  }
  return `pdnar_${sha2563(canonical3({ roots })).slice("sha256:".length, "sha256:".length + 24)}`;
}
function firstAlphabetic(value) {
  const match = value.match(/[A-Za-z]/);
  return match?.[0] ?? null;
}
function conventionalSubject(subject) {
  return /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)\r\n]{1,80}\))?!?:\s\S/.test(subject);
}
function collectHistoryTraits(revision, subjects) {
  if (subjects.length < MIN_HISTORY) return [];
  const evidence = [historyEvidence(revision, subjects)];
  const traits = [];
  const count = subjects.length;
  const conventional = subjects.filter(conventionalSubject).length;
  const noTerminalPeriod = subjects.filter((subject) => !/[.!?]$/.test(subject.trim())).length;
  const lowercase = subjects.filter((subject) => {
    const first = firstAlphabetic(subject.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, ""));
    return first !== null && first === first.toLowerCase();
  }).length;
  const issueRefs = subjects.filter((subject) => /(?:^|\s)#\d+\b/.test(subject)).length;
  if (conventional / count >= 0.7) {
    traits.push(makeTrait("communication", "commit.conventional", "Commit subjects usually use Conventional Commit prefixes.", confidence(conventional / count, count), evidence));
  }
  if (noTerminalPeriod / count >= 0.8) {
    traits.push(makeTrait("communication", "subject.no_terminal_punctuation", "Change titles usually omit terminal punctuation.", confidence(noTerminalPeriod / count, count), evidence));
  }
  if (lowercase / count >= 0.7) {
    traits.push(makeTrait("communication", "subject.lowercase_lead", "Change titles usually begin their descriptive phrase with lowercase wording.", confidence(lowercase / count, count), evidence));
  }
  if (issueRefs / count >= 0.45) {
    traits.push(makeTrait("communication", "subject.issue_reference", "Change titles frequently reference a GitHub issue number.", confidence(issueRefs / count, count), evidence));
  }
  const words = /* @__PURE__ */ new Map();
  for (const subject of subjects) {
    const normalized = subject.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, "").toLowerCase();
    for (const token of normalized.match(/[a-z][a-z0-9_-]{2,30}/g) ?? []) {
      if (STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
      words.set(token, (words.get(token) ?? 0) + 1);
    }
  }
  const vocabulary = [...words.entries()].filter(([, occurrences]) => occurrences >= Math.max(3, Math.ceil(count * 0.08))).sort((left, right) => right[1] - left[1] || compareCodeUnits(left[0], right[0])).slice(0, 8);
  for (const [word, occurrences] of vocabulary) {
    traits.push(makeTrait(
      "vocabulary",
      `term.${word}`,
      `The repository repeatedly uses the term \u201C${word}\u201D in change titles.`,
      confidence(occurrences / count, count, 0.55),
      evidence
    ));
  }
  return traits;
}
var FILE_RULES = [
  {
    category: "review",
    key: "review.tests_expected",
    claim: "Contributions are expected to include or update tests when behavior changes.",
    pattern: /(?:must|required|please|should|ensure|include|add|write)[^\n.]{0,80}\btests?\b|\btests?\b[^\n.]{0,80}(?:must|required|should|expected)/i
  },
  {
    category: "review",
    key: "review.focused_changes",
    claim: "Contributions are expected to stay focused and avoid unrelated changes.",
    pattern: /\b(?:small|focused|narrow|scoped)\b[^\n.]{0,60}\b(?:pull request|pr|change|commit)s?\b|\b(?:unrelated|drive-by)\b[^\n.]{0,60}\b(?:change|cleanup|refactor)s?\b/i
  },
  {
    category: "culture",
    key: "culture.backward_compatibility",
    claim: "Backward compatibility is an explicit project concern.",
    pattern: /\bbackward(?:s)?[- ]compatib|\bbreaking change\b|\bpublic api\b[^\n.]{0,60}\bcompatib/i
  },
  {
    category: "engineering",
    key: "engineering.documentation_expected",
    claim: "User-visible or public-facing changes are expected to update documentation.",
    pattern: /(?:must|required|please|should|ensure|include|update)[^\n.]{0,80}\b(?:docs?|documentation|readme|changelog)\b/i
  },
  {
    category: "communication",
    key: "pr.explain_why",
    claim: "Pull requests are expected to explain motivation or rationale, not only the code change.",
    pattern: /\b(?:why|motivation|rationale|reason)\b[^\n]{0,100}\b(?:change|pull request|pr|solution|approach)\b|\bwhat and why\b/i
  }
];
function collectFileTraits(revision, files) {
  const byKey = /* @__PURE__ */ new Map();
  for (const file of files) {
    const text = file.bytes.toString("utf8");
    for (const rule of FILE_RULES) {
      if (!rule.pattern.test(text)) continue;
      const entry = byKey.get(rule.key) ?? { rule, evidence: [] };
      entry.evidence.push(fileEvidence(revision, file.path, file.bytes));
      byKey.set(rule.key, entry);
    }
  }
  return [...byKey.values()].map(({ rule, evidence }) => makeTrait(
    rule.category,
    rule.key,
    rule.claim,
    Math.min(0.98, 0.8 + Math.min(3, evidence.length) * 0.05),
    evidence
  ));
}
function collectHostEvidenceTraits(revision, hostEvidence) {
  if (!hostEvidence) return [];
  assertProjectDnaHostEvidence(hostEvidence);
  if (hostEvidence.repository_revision !== revision) {
    throw new Error("Project DNA host evidence revision does not match the repository revision");
  }
  const traits = [];
  const pullRequests = hostEvidence.items.filter((item) => item.kind === "pull_request" && item.disposition === "merged");
  if (pullRequests.length >= MIN_HISTORY) {
    const titles = pullRequests.map((item) => item.title);
    const evidence = [hostEvidenceEvidence(revision, hostEvidence, pullRequests.length)];
    const count = titles.length;
    const conventional = titles.filter(conventionalSubject).length;
    const noTerminalPeriod = titles.filter((title) => !/[.!?]$/.test(title.trim())).length;
    const lowercase = titles.filter((title) => {
      const first = firstAlphabetic(title.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, ""));
      return first !== null && first === first.toLowerCase();
    }).length;
    const issueRefs = titles.filter((title) => /(?:^|\s)#\d+\b/.test(title)).length;
    if (conventional / count >= 0.7) {
      traits.push(makeTrait("communication", "pull_request.conventional_title", "Pull-request titles usually use Conventional Commit prefixes.", confidence(conventional / count, count), evidence));
    }
    if (noTerminalPeriod / count >= 0.8) {
      traits.push(makeTrait("communication", "pull_request.no_terminal_punctuation", "Pull-request titles usually omit terminal punctuation.", confidence(noTerminalPeriod / count, count), evidence));
    }
    if (lowercase / count >= 0.7) {
      traits.push(makeTrait("communication", "pull_request.lowercase_lead", "Pull-request titles usually begin their descriptive phrase with lowercase wording.", confidence(lowercase / count, count), evidence));
    }
    if (issueRefs / count >= 0.45) {
      traits.push(makeTrait("communication", "pull_request.issue_reference", "Pull-request titles frequently reference an issue number.", confidence(issueRefs / count, count), evidence));
    }
    const words = /* @__PURE__ */ new Map();
    for (const title of titles) {
      const seen = new Set((title.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, "").toLowerCase().match(/[a-z][a-z0-9_-]{2,30}/g) ?? []).filter((token) => !STOP_WORDS.has(token) && !/^\d+$/.test(token)));
      for (const token of seen) words.set(token, (words.get(token) ?? 0) + 1);
    }
    const vocabulary = [...words.entries()].filter(([, occurrences]) => occurrences >= Math.max(3, Math.ceil(count * 0.2))).sort((left, right) => right[1] - left[1] || compareCodeUnits(left[0], right[0])).slice(0, 8);
    for (const [word, occurrences] of vocabulary) {
      traits.push(makeTrait(
        "vocabulary",
        `term.${word}`,
        `The repository repeatedly uses the term \u201C${word}\u201D in merged pull-request titles.`,
        confidence(occurrences / count, count, 0.55),
        evidence
      ));
    }
    const bodies = pullRequests.map((item) => item.body).filter((body) => body !== null);
    const rationaleCount = bodies.filter((body) => FILE_RULES.find((rule) => rule.key === "pr.explain_why").pattern.test(body)).length;
    if (rationaleCount >= 2 && rationaleCount / Math.max(1, bodies.length) >= 0.6) {
      traits.push(makeTrait(
        "communication",
        "pr.explain_why",
        "Pull requests are expected to explain motivation or rationale, not only the code change.",
        confidence(rationaleCount / bodies.length, bodies.length),
        [hostEvidenceEvidence(revision, hostEvidence, rationaleCount)]
      ));
    }
  }
  const maintainerReviews = hostEvidence.items.filter((item) => item.kind === "review_comment" && item.author_role === "maintainer");
  for (const rule of FILE_RULES) {
    const matching = maintainerReviews.filter((item) => rule.pattern.test(item.body));
    if (matching.length < 2) continue;
    traits.push(makeTrait(
      rule.category,
      rule.key,
      rule.claim,
      confidence(matching.length / maintainerReviews.length, matching.length, 0.65),
      [hostEvidenceEvidence(revision, hostEvidence, matching.length)]
    ));
  }
  return traits;
}
function dedupeTraits(traits) {
  const byKey = /* @__PURE__ */ new Map();
  for (const trait of traits) {
    const existing = byKey.get(trait.key);
    if (!existing || trait.confidence > existing.confidence) byKey.set(trait.key, trait);
  }
  return [...byKey.values()].sort((left, right) => compareCodeUnits(`${left.category}\0${left.key}`, `${right.category}\0${right.key}`)).slice(0, MAX_TRAITS);
}
function discoverProjectDna(root, ref = "HEAD", options = {}) {
  const repositoryRevision = exactCommit2(root, ref);
  const repositoryIdentity = repositoryId(root, repositoryRevision);
  const historyRaw = gitText2(root, [
    "log",
    repositoryRevision,
    "--no-merges",
    `--max-count=${MAX_HISTORY}`,
    "--format=%s",
    "--"
  ]);
  const subjects = historyRaw ? historyRaw.split("\n").map((value) => value.trim()).filter(Boolean) : [];
  const files = [];
  for (const path of SOURCE_FILES) {
    const bytes = tryCommittedFile(root, repositoryRevision, path);
    if (bytes) files.push({ path, bytes });
  }
  const traits = dedupeTraits([
    ...collectHistoryTraits(repositoryRevision, subjects),
    ...collectFileTraits(repositoryRevision, files),
    ...collectHostEvidenceTraits(repositoryRevision, options.hostEvidence)
  ]);
  const unsigned = {
    schema: PROJECT_DNA_SCHEMA_VERSION,
    repository_id: repositoryIdentity,
    repository_revision: repositoryRevision,
    history_sample_count: subjects.length,
    source_files: files.map((file) => file.path).sort(compareCodeUnits),
    traits
  };
  const profileId = `pdna_${sha2563(canonical3(unsigned)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, profile_id: profileId };
  const profile = { ...sealed, content_hash: sha2563(canonical3(sealed)) };
  assertProjectDnaProfile(profile);
  return profile;
}
function expectedTraitFields() {
  return ["id", "category", "key", "claim", "confidence", "observation_state", "freshness", "contradiction", "evidence"].sort(compareCodeUnits);
}
function assertExactFields(value, fields, label) {
  if (Object.keys(value).sort(compareCodeUnits).join("\0") !== [...fields].sort(compareCodeUnits).join("\0")) {
    throw new Error(`${label} fields are invalid`);
  }
}
function assertProjectDnaProfile(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("project DNA profile is invalid");
  const profile = value;
  assertExactFields(value, [
    "schema",
    "profile_id",
    "repository_id",
    "repository_revision",
    "history_sample_count",
    "source_files",
    "traits",
    "content_hash"
  ], "project DNA profile");
  if (profile.schema !== PROJECT_DNA_SCHEMA_VERSION || !PROFILE_ID.test(profile.profile_id) || !REPOSITORY_ID.test(profile.repository_id) || !GIT_OBJECT3.test(profile.repository_revision) || !Number.isSafeInteger(profile.history_sample_count) || profile.history_sample_count < 0 || profile.history_sample_count > MAX_HISTORY || !Array.isArray(profile.source_files) || profile.source_files.length > SOURCE_FILES.length || profile.source_files.some((path) => typeof path !== "string" || !SOURCE_FILES.includes(path)) || [...profile.source_files].sort(compareCodeUnits).join("\0") !== profile.source_files.join("\0") || !Array.isArray(profile.traits) || profile.traits.length > MAX_TRAITS || !SHA2564.test(profile.content_hash)) {
    throw new Error("project DNA profile fields are invalid");
  }
  const seen = /* @__PURE__ */ new Set();
  for (const trait of profile.traits) {
    if (!trait || typeof trait !== "object" || Array.isArray(trait)) throw new Error("project DNA trait is invalid");
    assertExactFields(trait, expectedTraitFields(), "project DNA trait");
    if (!/^pdnat_[a-f0-9]{20}$/.test(trait.id) || !PROJECT_DNA_CATEGORIES.includes(trait.category) || !/^[a-z][a-z0-9_.-]{2,100}$/.test(trait.key) || !trait.claim.trim() || trait.claim.length > 500 || !Number.isFinite(trait.confidence) || trait.confidence < 0 || trait.confidence > 1 || trait.observation_state !== "observed" || trait.freshness !== "current" || trait.contradiction !== "none" || !Array.isArray(trait.evidence) || trait.evidence.length < 1 || trait.evidence.length > MAX_EVIDENCE || seen.has(trait.key)) {
      throw new Error("project DNA trait fields are invalid");
    }
    seen.add(trait.key);
    if (trait.id !== traitId(trait.category, trait.key, trait.claim)) throw new Error("project DNA trait identity is invalid");
    for (const evidence of trait.evidence) {
      if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) throw new Error("project DNA evidence is invalid");
      assertExactFields(evidence, [
        "kind",
        "ref",
        "revision",
        "content_hash",
        "sample_count",
        "provenance",
        "visibility"
      ], "project DNA evidence");
      const committedEvidence = evidence.kind === "git-history" || evidence.kind === "committed-file";
      const hostEvidence = evidence.kind === "host-evidence";
      if (!committedEvidence && !hostEvidence || !evidence.ref.trim() || evidence.ref.length > 512 || evidence.revision !== profile.repository_revision || !SHA2564.test(evidence.content_hash) || !Number.isSafeInteger(evidence.sample_count) || evidence.sample_count < 1 || evidence.sample_count > MAX_HISTORY || committedEvidence && evidence.provenance !== "committed-repository" || hostEvidence && (evidence.provenance !== "host-provided" || !/^host:pdnah_[a-f0-9]{24}$/.test(evidence.ref)) || evidence.visibility !== "repository") {
        throw new Error("project DNA evidence fields are invalid");
      }
    }
  }
  const { content_hash: _contentHash, profile_id: _profileId, ...base } = profile;
  const expectedProfileId = `pdna_${sha2563(canonical3(base)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...base, profile_id: profile.profile_id };
  if (profile.profile_id !== expectedProfileId || profile.content_hash !== sha2563(canonical3(sealed))) {
    throw new Error("project DNA profile seal is invalid");
  }
}
function artifactCheck(trait, artifact) {
  const title = artifact.title.trim();
  const first = firstAlphabetic(title.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, ""));
  const weight = Math.max(1, Math.round(trait.confidence * 100));
  switch (trait.key) {
    case "commit.conventional":
      return artifact.kind === "commit" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: conventionalSubject(title), weight, detail: "Commit subject follows the repository's observed Conventional Commit pattern." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to commit subjects." };
    case "subject.no_terminal_punctuation":
      return { trait_id: trait.id, key: trait.key, applicable: true, passed: !/[.!?]$/.test(title), weight, detail: "Title omits terminal punctuation." };
    case "subject.lowercase_lead":
      return { trait_id: trait.id, key: trait.key, applicable: first !== null, passed: first === null ? null : first === first.toLowerCase(), weight, detail: "Descriptive title wording begins lowercase." };
    case "subject.issue_reference":
      return { trait_id: trait.id, key: trait.key, applicable: true, passed: /(?:^|\s)#\d+\b/.test(title), weight, detail: "Title carries an issue reference." };
    case "pull_request.conventional_title":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: conventionalSubject(title), weight, detail: "PR title follows the repository's observed Conventional Commit pattern." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pull_request.no_terminal_punctuation":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: !/[.!?]$/.test(title), weight, detail: "PR title omits terminal punctuation." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pull_request.lowercase_lead":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: first !== null, passed: first === null ? null : first === first.toLowerCase(), weight, detail: "Descriptive PR-title wording begins lowercase." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pull_request.issue_reference":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: /(?:^|\s)#\d+\b/.test(title), weight, detail: "PR title carries an issue reference." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pr.explain_why": {
      const body = artifact.body?.trim() ?? "";
      const applicable = artifact.kind === "pull_request";
      const passed = applicable ? /\b(?:why|because|motivation|rationale|reason)\b/i.test(body) : null;
      return { trait_id: trait.id, key: trait.key, applicable, passed, weight, detail: "PR body contains an explicit rationale signal." };
    }
    default:
      return { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "Trait is orientation-only and has no deterministic artifact check yet." };
  }
}
function evaluateProjectDnaMatch(profileValue, artifact) {
  assertProjectDnaProfile(profileValue);
  const profile = profileValue;
  if (!artifact || !["commit", "pull_request", "issue", "message"].includes(artifact.kind) || typeof artifact.title !== "string" || artifact.title.length < 1 || artifact.title.length > 1e3 || artifact.body !== void 0 && (typeof artifact.body !== "string" || artifact.body.length > 2e4)) {
    throw new Error("project DNA artifact is invalid");
  }
  const checks = profile.traits.map((trait) => artifactCheck(trait, artifact));
  const applicable = checks.filter((check) => check.applicable && check.passed !== null);
  const totalWeight = applicable.reduce((sum, check) => sum + check.weight, 0);
  const passedWeight = applicable.reduce((sum, check) => sum + (check.passed ? check.weight : 0), 0);
  const score = totalWeight > 0 ? Number((passedWeight / totalWeight * 100).toFixed(1)) : null;
  const unsigned = {
    schema: PROJECT_DNA_MATCH_SCHEMA_VERSION,
    profile_id: profile.profile_id,
    repository_id: profile.repository_id,
    repository_revision: profile.repository_revision,
    artifact_kind: artifact.kind,
    score,
    applicable_checks: applicable.length,
    checks
  };
  const matchId = `pdnam_${sha2563(canonical3(unsigned)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, match_id: matchId };
  return { ...sealed, content_hash: sha2563(canonical3(sealed)) };
}

// src/core/changeProofContract.ts
import { createHash as createHash6 } from "node:crypto";
var CHANGE_PROOF_SCHEMA_VERSION = "hunch.change-proof/1";
var CHANGE_PROOF_ALGORITHM = "hunch-change-proof-sha256/1";
var CHANGE_PROOF_VERDICTS = ["fail", "pass", "unknown"];
var CHANGE_PROOF_RELEVANCE = ["blast_radius", "changed_path", "conformance", "guard"];
var GIT_OBJECT4 = /^[a-f0-9]{40,64}$/;
var SHA1 = /^sha1:[a-f0-9]{40}$/;
var SHA2565 = /^sha256:[a-f0-9]{64}$/;
var CHANGE_ID2 = /^hchg_[a-f0-9]{24}$/;
var PROOF_ID = /^hproof_[a-f0-9]{24}$/;
var PROFILE_ID2 = /^pdna_[a-f0-9]{24}$/;
var REPOSITORY_ID2 = /^pdnar_[a-f0-9]{24}$/;
var RepoPathSchema = external_exports.string().min(1).max(4096).refine((path) => {
  if (path.includes("\0") || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return false;
  return !path.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}, "repository path must be canonical and relative");
var HashGapSchema = external_exports.object({
  code: external_exports.string().regex(/^[a-z][a-z0-9_.-]{2,127}$/),
  count: external_exports.number().int().positive().max(1e6),
  evidence_hash: external_exports.string().regex(SHA2565)
}).strict();
var ChangeIdentitySchema = external_exports.object({
  schema: external_exports.literal("hunch.change-identity/1"),
  algorithm: external_exports.literal("git-raw-tree-delta-sha256/1"),
  change_id: external_exports.string().regex(CHANGE_ID2),
  base_revision: external_exports.string().regex(GIT_OBJECT4),
  head_revision: external_exports.string().regex(GIT_OBJECT4),
  base_tree: external_exports.string().regex(GIT_OBJECT4),
  head_tree: external_exports.string().regex(GIT_OBJECT4),
  delta_hash: external_exports.string().regex(SHA2565),
  patch_id: external_exports.string().regex(GIT_OBJECT4).nullable(),
  file_count: external_exports.number().int().positive().max(16384),
  paths_hash: external_exports.string().regex(SHA2565),
  content_hash: external_exports.string().regex(SHA2565)
}).strict();
var GraphSealSchema = external_exports.object({
  source: external_exports.literal("commit"),
  revision: external_exports.string().regex(GIT_OBJECT4),
  source_hash: external_exports.string().regex(SHA1),
  topology_hash: external_exports.string().regex(SHA2565),
  files: external_exports.number().int().nonnegative().max(1e6),
  symbols: external_exports.number().int().nonnegative().max(1e7),
  edges: external_exports.number().int().nonnegative().max(5e7),
  components: external_exports.number().int().nonnegative().max(1e6),
  issue_count: external_exports.number().int().nonnegative().max(1e6)
}).strict();
var BlastEntrySchema = external_exports.object({
  source_path: RepoPathSchema,
  dependent_path: RepoPathSchema,
  depth: external_exports.number().int().min(1).max(4),
  graphs: external_exports.array(external_exports.enum(["base", "result"])).min(1).max(2)
}).strict();
var DecisionRefSchema = external_exports.object({
  id: external_exports.string().regex(/^dec_[A-Za-z0-9_.-]{3,}$/),
  record_hash: external_exports.string().regex(SHA2565),
  relevance: external_exports.array(external_exports.enum(CHANGE_PROOF_RELEVANCE)).min(1).max(4),
  paths: external_exports.array(RepoPathSchema).max(128),
  path_count: external_exports.number().int().nonnegative().max(1e6),
  paths_hash: external_exports.string().regex(SHA2565)
}).strict();
var ConstraintRefSchema = external_exports.object({
  id: external_exports.string().regex(/^con_[A-Za-z0-9_.-]{3,}$/),
  record_hash: external_exports.string().regex(SHA2565),
  severity: external_exports.enum(["advisory", "warning", "blocking"]),
  relevance: external_exports.array(external_exports.enum(["blast_radius", "changed_path"])).min(1).max(2),
  paths: external_exports.array(RepoPathSchema).max(128),
  path_count: external_exports.number().int().nonnegative().max(1e6),
  paths_hash: external_exports.string().regex(SHA2565)
}).strict();
var ConformanceReceiptSchema = external_exports.object({
  decision_id: external_exports.string().regex(/^dec_[A-Za-z0-9_.-]{3,}$/),
  predicate_index: external_exports.number().int().nonnegative().max(1e6),
  predicate_hash: external_exports.string().regex(SHA2565),
  satisfied: external_exports.boolean(),
  detail_hash: external_exports.string().regex(SHA2565)
}).strict();
var ChangeProofSchema = external_exports.object({
  schema: external_exports.literal(CHANGE_PROOF_SCHEMA_VERSION),
  algorithm: external_exports.literal(CHANGE_PROOF_ALGORITHM),
  proof_id: external_exports.string().regex(PROOF_ID),
  engine: external_exports.object({
    package: external_exports.literal("@davesheffer/hunch"),
    version: external_exports.string().min(1).max(64)
  }).strict(),
  repository: external_exports.object({
    repository_id: external_exports.string().regex(REPOSITORY_ID2),
    base_revision: external_exports.string().regex(GIT_OBJECT4),
    result_revision: external_exports.string().regex(GIT_OBJECT4)
  }).strict(),
  change: ChangeIdentitySchema,
  project_dna: external_exports.object({
    schema: external_exports.literal("hunch.project-dna/1"),
    profile_id: external_exports.string().regex(PROFILE_ID2),
    repository_id: external_exports.string().regex(REPOSITORY_ID2),
    repository_revision: external_exports.string().regex(GIT_OBJECT4),
    content_hash: external_exports.string().regex(SHA2565),
    trait_ids: external_exports.array(external_exports.string().regex(/^pdnat_[a-f0-9]{20}$/)).max(64)
  }).strict(),
  graph: external_exports.object({
    base: GraphSealSchema,
    result: GraphSealSchema
  }).strict(),
  changed_files: external_exports.array(RepoPathSchema).max(2048),
  changed_file_count: external_exports.number().int().positive().max(16384),
  blast_radius: external_exports.array(BlastEntrySchema).max(4096),
  blast_radius_count: external_exports.number().int().nonnegative().max(1e7),
  decisions: external_exports.array(DecisionRefSchema).max(1024),
  decision_count: external_exports.number().int().nonnegative().max(1e6),
  constraints: external_exports.array(ConstraintRefSchema).max(1024),
  constraint_count: external_exports.number().int().nonnegative().max(1e6),
  conformance: external_exports.array(ConformanceReceiptSchema).max(1024),
  conformance_count: external_exports.number().int().nonnegative().max(1e6),
  guard: external_exports.object({
    verdict: external_exports.enum(["pass", "fail"]),
    strict_blocker_ids: external_exports.array(external_exports.string().min(1).max(256)).max(2048),
    regression_decision_ids: external_exports.array(external_exports.string().regex(/^dec_[A-Za-z0-9_.-]{3,}$/)).max(1024),
    veto_decision_ids: external_exports.array(external_exports.string().regex(/^dec_[A-Za-z0-9_.-]{3,}$/)).max(1024),
    report_hash: external_exports.string().regex(SHA2565)
  }).strict(),
  memory: external_exports.object({
    scope: external_exports.enum(["public", "union"]),
    records_hash: external_exports.string().regex(SHA2565)
  }).strict(),
  omissions: external_exports.array(HashGapSchema).max(64),
  unknowns: external_exports.array(HashGapSchema).max(64),
  verdict: external_exports.enum(CHANGE_PROOF_VERDICTS),
  authority: external_exports.object({
    execution: external_exports.literal(false),
    ci: external_exports.literal(false),
    deployment: external_exports.literal(false),
    merge: external_exports.literal(false),
    ranking: external_exports.literal(false),
    promotion: external_exports.literal(false),
    policy: external_exports.literal(false)
  }).strict(),
  content_hash: external_exports.string().regex(SHA2565)
}).strict();
function canonicalChangeProofJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalChangeProofJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalChangeProofJson(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function changeProofHash(value) {
  return `sha256:${createHash6("sha256").update(canonicalChangeProofJson(value)).digest("hex")}`;
}
function canonicalArray(values) {
  const rendered = values.map(canonicalChangeProofJson);
  return rendered.every((value, index) => index === 0 || compareCodeUnits(rendered[index - 1], value) < 0);
}
function expectedChangeId(change) {
  return `hchg_${changeProofHash({ algorithm: change.algorithm, delta_hash: change.delta_hash }).slice("sha256:".length, "sha256:".length + 24)}`;
}
function sealChangeProof(unsigned) {
  const proofId = `hproof_${changeProofHash(unsigned).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, proof_id: proofId };
  const proof = { ...sealed, content_hash: changeProofHash(sealed) };
  assertChangeProof(proof);
  return proof;
}
function assertChangeProof(value) {
  const proof = ChangeProofSchema.parse(value);
  const sortedArrays = [
    proof.changed_files,
    proof.blast_radius,
    proof.decisions,
    proof.constraints,
    proof.conformance,
    proof.guard.strict_blocker_ids,
    proof.guard.regression_decision_ids,
    proof.guard.veto_decision_ids,
    proof.omissions,
    proof.unknowns,
    proof.project_dna.trait_ids
  ];
  if (sortedArrays.some((items) => !canonicalArray(items))) throw new Error("change proof collections must be unique and canonically ordered");
  for (const decision of proof.decisions) {
    if (!canonicalArray(decision.relevance) || !canonicalArray(decision.paths) || decision.path_count < decision.paths.length || decision.path_count === decision.paths.length && decision.paths_hash !== changeProofHash(decision.paths)) {
      throw new Error("change proof decision reference is non-canonical");
    }
  }
  for (const constraint of proof.constraints) {
    if (!canonicalArray(constraint.relevance) || !canonicalArray(constraint.paths) || constraint.path_count < constraint.paths.length || constraint.path_count === constraint.paths.length && constraint.paths_hash !== changeProofHash(constraint.paths)) {
      throw new Error("change proof constraint reference is non-canonical");
    }
  }
  for (const blast of proof.blast_radius) {
    if (!canonicalArray(blast.graphs) || blast.source_path === blast.dependent_path) {
      throw new Error("change proof blast radius is non-canonical");
    }
  }
  const conformanceKeys = /* @__PURE__ */ new Set();
  for (const receipt of proof.conformance) {
    const key = `${receipt.decision_id}\0${receipt.predicate_index}`;
    if (conformanceKeys.has(key)) throw new Error("change proof conformance predicate identity is duplicated");
    conformanceKeys.add(key);
  }
  const changeUnsigned = (({ content_hash: _contentHash, ...rest }) => rest)(proof.change);
  if (proof.change.change_id !== expectedChangeId(proof.change) || proof.change.content_hash !== changeProofHash(changeUnsigned)) {
    throw new Error("change proof change identity seal is invalid");
  }
  if (proof.repository.base_revision !== proof.change.base_revision || proof.repository.result_revision !== proof.change.head_revision || proof.project_dna.repository_id !== proof.repository.repository_id || proof.project_dna.repository_revision !== proof.repository.result_revision || proof.graph.base.revision !== proof.repository.base_revision || proof.graph.result.revision !== proof.repository.result_revision || proof.changed_file_count !== proof.change.file_count || proof.changed_file_count < proof.changed_files.length || proof.blast_radius_count < proof.blast_radius.length || proof.decision_count < proof.decisions.length || proof.constraint_count < proof.constraints.length || proof.conformance_count < proof.conformance.length) {
    throw new Error("change proof exact-revision or count binding is invalid");
  }
  const recordsHash = changeProofHash({ decisions: proof.decisions, constraints: proof.constraints });
  if (proof.memory.records_hash !== recordsHash) throw new Error("change proof memory seal is invalid");
  const guardFails = proof.guard.strict_blocker_ids.length > 0;
  if (proof.guard.verdict !== (guardFails ? "fail" : "pass")) throw new Error("change proof guard verdict is invalid");
  const expectedVerdict = guardFails || proof.conformance.some((receipt) => !receipt.satisfied) ? "fail" : proof.omissions.length || proof.unknowns.length ? "unknown" : "pass";
  if (proof.verdict !== expectedVerdict) throw new Error("change proof verdict is invalid");
  const { proof_id: _proofId, content_hash: _proofHash, ...unsigned } = proof;
  const expectedProofId = `hproof_${changeProofHash(unsigned).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, proof_id: proof.proof_id };
  if (proof.proof_id !== expectedProofId || proof.content_hash !== changeProofHash(sealed)) {
    throw new Error("change proof seal is invalid");
  }
}

// src/core/changeProof.ts
import { execFileSync as execFileSync4 } from "node:child_process";
import { TextDecoder } from "node:util";
var MAX_GIT_OUTPUT3 = 64 * 1024 * 1024;
var MAX_DIFF_BYTES = 2 * 1024 * 1024;
var MAX_CHANGED_FILES2 = 2048;
var MAX_BLAST_RADIUS = 4096;
var MAX_INTERNAL_BLAST_RADIUS = 2e4;
var MAX_RECORDS = 1024;
var MAX_RECORD_PATHS = 128;
var MAX_CONFORMANCE = 1024;
var MAX_GAPS = 64;
var TRAVERSABLE = /* @__PURE__ */ new Set(["calls", "depends_on", "imports", "contains", "implements"]);
function gitEnvironment3() {
  return {
    ...foreignRepoEnv(process.env),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: gitNullDevice(),
    GIT_NO_REPLACE_OBJECTS: "1",
    LC_ALL: "C",
    LANG: "C"
  };
}
function gitBytes3(root, args) {
  try {
    return execFileSync4("git", ["-C", root, ...args], {
      encoding: "buffer",
      env: gitEnvironment3(),
      maxBuffer: MAX_GIT_OUTPUT3,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3e4
    });
  } catch (error) {
    const stderr = error.stderr?.toString("utf8").trim().replace(/[\r\n]+/g, " ");
    throw new Error(`could not derive native change proof${stderr ? `: ${stderr.slice(0, 500)}` : ""}`);
  }
}
function gitText3(root, args) {
  return gitBytes3(root, args).toString("utf8").trim();
}
function canonicalPath(path) {
  if (!path || path.length > 4096 || path.includes("\0") || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return false;
  return !path.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}
function exactChangedPaths(root, baseRevision, resultRevision) {
  const raw = gitBytes3(root, [
    "diff",
    "--name-only",
    "-z",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    baseRevision,
    resultRevision,
    "--"
  ]);
  const parts = [];
  let start = 0;
  for (let index = 0; index < raw.length; index++) {
    if (raw[index] !== 0) continue;
    parts.push(raw.subarray(start, index));
    start = index + 1;
  }
  if (!raw.length || raw[raw.length - 1] !== 0 || start !== raw.length || parts.some((part) => part.length < 1)) {
    throw new Error("native change proof received an invalid exact Git path inventory");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const paths = [];
  const invalid = [];
  for (const [index, part] of parts.entries()) {
    try {
      const path = decoder.decode(part);
      if (!canonicalPath(path)) throw new Error("unsafe path");
      paths.push(path);
    } catch {
      invalid.push({ index, path_hash: changeProofHash(part.toString("base64")) });
    }
  }
  const sorted = [...new Set(paths)].sort(compareCodeUnits);
  if (sorted.length !== paths.length) throw new Error("native change proof received duplicate Git paths");
  return {
    paths: sorted,
    gaps: invalid.length ? [{ code: "changed_path_unrepresentable", values: invalid }] : []
  };
}
function exactDiff(root, baseRevision, resultRevision) {
  const raw = gitBytes3(root, [
    "-c",
    "core.quotePath=false",
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--no-renames",
    "--unified=2",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    baseRevision,
    resultRevision,
    "--"
  ]);
  if (raw.byteLength <= MAX_DIFF_BYTES) return { diff: raw.toString("utf8"), gaps: [] };
  return {
    diff: raw.subarray(0, MAX_DIFF_BYTES).toString("utf8"),
    gaps: [{
      code: "guard_diff_truncated",
      values: [{ byte_count: raw.byteLength, content_hash: changeProofHash(raw) }]
    }]
  };
}
function topologyHash(scan) {
  return changeProofHash({
    symbols: scan.symbols.map((symbol) => ({
      id: symbol.id,
      file: symbol.file,
      name: symbol.name,
      kind: symbol.kind,
      signature_hash: symbol.signature_hash
    })).sort((left, right) => compareCodeUnits(left.id, right.id)),
    edges: withFileImports(scan.symbols, scan.edges).map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, type: edge.type })).sort((left, right) => compareCodeUnits(left.id, right.id)),
    components: scan.components.map((component) => ({ id: component.id, paths: [...component.paths].sort(compareCodeUnits) })).sort((left, right) => compareCodeUnits(left.id, right.id))
  });
}
function graphSeal(scan) {
  if (scan.source.kind !== "commit" || !scan.source.revision) {
    throw new Error("native change proof requires an exact committed semantic graph");
  }
  return {
    source: "commit",
    revision: scan.source.revision,
    source_hash: scan.source.content_hash,
    topology_hash: topologyHash(scan),
    files: scan.result.files,
    symbols: scan.result.symbols,
    edges: withFileImports(scan.symbols, scan.edges).length,
    components: scan.result.components,
    issue_count: scan.issues.length
  };
}
function graphBlast(scan, changedPaths, graph) {
  const symbolById = new Map(scan.symbols.map((symbol) => [symbol.id, symbol]));
  const symbolsByFile = /* @__PURE__ */ new Map();
  for (const symbol of scan.symbols) {
    const ids = symbolsByFile.get(symbol.file) ?? [];
    ids.push(symbol.id);
    symbolsByFile.set(symbol.file, ids);
  }
  const incoming = /* @__PURE__ */ new Map();
  for (const edge of scan.edges) {
    if (!TRAVERSABLE.has(edge.type)) continue;
    const ids = incoming.get(edge.to) ?? [];
    ids.push(edge.from);
    incoming.set(edge.to, ids);
  }
  for (const ids of incoming.values()) ids.sort(compareCodeUnits);
  const out = /* @__PURE__ */ new Map();
  for (const sourcePath of changedPaths) {
    const starts = [...symbolsByFile.get(sourcePath) ?? []].sort(compareCodeUnits);
    const seen = new Map(starts.map((id) => [id, 0]));
    const queue = starts.map((id) => ({ id, depth: 0 }));
    while (queue.length) {
      const current = queue.shift();
      if (current.depth >= 4) continue;
      for (const dependentId of incoming.get(current.id) ?? []) {
        const depth = current.depth + 1;
        const previous = seen.get(dependentId);
        if (previous === void 0 || depth < previous) {
          seen.set(dependentId, depth);
          queue.push({ id: dependentId, depth });
        }
        const dependent = symbolById.get(dependentId);
        if (!dependent || dependent.file === sourcePath) continue;
        const key = `${sourcePath}\0${dependent.file}`;
        const existing = out.get(key);
        if (!existing || depth < existing.depth) {
          out.set(key, {
            source_path: sourcePath,
            dependent_path: dependent.file,
            depth,
            graphs: [graph],
            graph
          });
        }
      }
    }
  }
  return [...out.values()];
}
function mergeBlast(base, result) {
  const merged = /* @__PURE__ */ new Map();
  for (const entry of [...base, ...result]) {
    const key = `${entry.source_path}\0${entry.dependent_path}`;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, {
        source_path: entry.source_path,
        dependent_path: entry.dependent_path,
        depth: entry.depth,
        graphs: [entry.graph]
      });
      continue;
    }
    current.depth = Math.min(current.depth, entry.depth);
    current.graphs = [.../* @__PURE__ */ new Set([...current.graphs, entry.graph])].sort(compareCodeUnits);
  }
  return sortCanonical([...merged.values()]);
}
function scopeMatches(path, scope) {
  return pathMatchesGlob(path, scope) || pathMatchesGlob(scope, path) || pathsRelated(path, scope);
}
function decisionMatchesPath(decision, path, scans) {
  if (decision.related_files.some((related) => scopeMatches(path, related))) return true;
  for (const componentId of decision.related_components) {
    for (const scan of scans) {
      const component = scan.components.find((candidate) => candidate.id === componentId);
      if (component?.paths.some((scope) => scopeMatches(path, scope))) return true;
    }
  }
  return false;
}
function constraintMatchesPath(constraint, path) {
  return included(constraint.scope).some((scope) => scopeMatches(path, scope)) && !leavesOut(path, constraint.scope);
}
function lastChangeAt(root, revision, path) {
  return gitText3(root, ["log", "-1", "--format=%aI", revision, "--", path]);
}
function sortedUnique(values) {
  return [...new Set(values)].sort(compareCodeUnits);
}
function sortCanonical(values) {
  return values.sort((left, right) => compareCodeUnits(
    canonicalChangeProofJson(left),
    canonicalChangeProofJson(right)
  ));
}
function addGap(target, code, values) {
  if (!values.length) return;
  target.push({ code, values });
}
function sealedGaps(gaps) {
  const merged = /* @__PURE__ */ new Map();
  for (const gap of gaps) {
    const values = merged.get(gap.code) ?? [];
    values.push(...gap.values);
    merged.set(gap.code, values);
  }
  if (merged.size > MAX_GAPS) throw new Error("native change proof exceeded the bounded gap taxonomy");
  return sortCanonical([...merged].map(([code, values]) => {
    const evidence = sortCanonical(values);
    return { code, count: evidence.length, evidence_hash: changeProofHash(evidence) };
  }));
}
function deriveChangeProof(root, store, baseRef, resultRef = "HEAD", options = {}) {
  const change = deriveChangeIdentity(root, baseRef, resultRef);
  const changed = exactChangedPaths(root, change.base_revision, change.head_revision);
  if (changed.paths.length + changed.gaps.reduce((sum, gap) => sum + gap.values.length, 0) !== change.file_count) {
    throw new Error("native change proof path inventory does not match exact change identity");
  }
  const diff = exactDiff(root, change.base_revision, change.head_revision);
  const baseScan = scanRepo(store, root, { churn: false, parseCache: false, source: { kind: "commit", ref: change.base_revision } });
  const resultScan = scanRepo(store, root, { churn: false, parseCache: false, source: { kind: "commit", ref: change.head_revision } });
  const dna = discoverProjectDna(root, change.head_revision);
  const unknownEvidence = [...changed.gaps, ...diff.gaps];
  for (const [label, scan] of [["base", baseScan], ["result", resultScan]]) {
    const byCode = /* @__PURE__ */ new Map();
    for (const issue of scan.issues) {
      const values = byCode.get(issue.code) ?? [];
      values.push({ path: issue.path, detail_hash: changeProofHash(issue.detail) });
      byCode.set(issue.code, values);
    }
    for (const [code, values] of byCode) addGap(unknownEvidence, `${label}_graph_${code}`, values);
  }
  const blastSources = changed.paths.slice(0, MAX_CHANGED_FILES2);
  const rawBlast = mergeBlast(
    graphBlast(baseScan, blastSources, "base"),
    graphBlast(resultScan, blastSources, "result")
  );
  const omissions = [];
  if (changed.paths.length > MAX_CHANGED_FILES2) {
    addGap(omissions, "changed_files_omitted", changed.paths.slice(MAX_CHANGED_FILES2));
  }
  if (rawBlast.length > MAX_INTERNAL_BLAST_RADIUS) {
    addGap(unknownEvidence, "blast_radius_internal_cap", [{ observed: rawBlast.length, cap: MAX_INTERNAL_BLAST_RADIUS }]);
  }
  const boundedRawBlast = rawBlast.slice(0, MAX_INTERNAL_BLAST_RADIUS);
  if (boundedRawBlast.length > MAX_BLAST_RADIUS) {
    addGap(omissions, "blast_radius_omitted", boundedRawBlast.slice(MAX_BLAST_RADIUS));
  }
  const blast = boundedRawBlast.slice(0, MAX_BLAST_RADIUS);
  const dependentPaths = sortedUnique(boundedRawBlast.map((entry) => entry.dependent_path));
  const publicOnly = !!options.publicOnly;
  const decisions = publicOnly ? store.json.loadAll("decisions") : store.recs("decisions");
  const holding = new Set(store.told(decisions).filter(isInForce).map((decision) => decision.id));
  const constraints = publicOnly ? store.json.loadAll("constraints") : store.recs("constraints");
  const guardReport = store.buildCheckReport(changed.paths, diff.diff, {
    strict: true,
    publicOnly,
    // A diff cut at MAX_DIFF_BYTES is a prefix: content-matched blocking rules over the
    // files it omits fail closed rather than read as compliant (dec_20db57c576).
    diffStatus: diff.gaps.length ? { incomplete: `the guard diff exceeded ${MAX_DIFF_BYTES} bytes and was cut`, truncated: true } : void 0,
    // Freshness as of the base: the change under proof must not make its own guard stale (#426).
    lastChange: (path) => lastChangeAt(root, change.base_revision, path)
  });
  const allStrictBlockerIds = sortedUnique([
    ...guardReport.direct.filter((item) => item.strictBlocks).map((item) => item.id),
    ...guardReport.regressions.filter((item) => item.blocking).map((item) => item.decision),
    ...guardReport.vetoes.filter((item) => item.blocking).map((item) => item.decision)
  ]);
  const allRegressionDecisionIds = sortedUnique(guardReport.regressions.map((item) => item.decision));
  const allVetoDecisionIds = sortedUnique(guardReport.vetoes.map((item) => item.decision));
  if (allStrictBlockerIds.length > 2048) {
    addGap(omissions, "guard_blockers_omitted", allStrictBlockerIds.slice(2048));
  }
  if (allRegressionDecisionIds.length > 1024) {
    addGap(omissions, "guard_regressions_omitted", allRegressionDecisionIds.slice(1024));
  }
  if (allVetoDecisionIds.length > 1024) {
    addGap(omissions, "guard_vetoes_omitted", allVetoDecisionIds.slice(1024));
  }
  const strictBlockerIds = allStrictBlockerIds.slice(0, 2048);
  const regressionDecisionIds = allRegressionDecisionIds.slice(0, 1024);
  const vetoDecisionIds = allVetoDecisionIds.slice(0, 1024);
  const guardDecisionIds = /* @__PURE__ */ new Set([
    ...allRegressionDecisionIds,
    ...allVetoDecisionIds,
    ...guardReport.direct.flatMap((item) => item.why?.decision?.id ? [item.why.decision.id] : [])
  ]);
  const stableGuardReport = {
    direct: guardReport.direct.map((item) => ({
      id: item.id,
      files: [...item.files].sort(compareCodeUnits),
      strict_blocks: item.strictBlocks,
      downgrade: item.downgrade ?? null,
      source_decision: item.why?.decision?.id ?? null
    })),
    regressions: guardReport.regressions.map((item) => ({
      decision: item.decision,
      kind: item.kind,
      name: item.name,
      blocking: item.blocking
    })),
    vetoes: guardReport.vetoes.map((item) => ({
      decision: item.decision,
      tier: item.tier,
      blocking: item.blocking,
      evidence_hash: changeProofHash(item.evidence)
    }))
  };
  sortCanonical(stableGuardReport.direct);
  sortCanonical(stableGuardReport.regressions);
  sortCanonical(stableGuardReport.vetoes);
  const conformanceResults = checkConformance(store, {
    publicOnly,
    graph: { symbols: resultScan.symbols, edges: resultScan.edges }
  });
  const conformancePredicates = decisions.filter((decision) => holding.has(decision.id)).flatMap((decision) => (decision.conformance ?? []).map((predicate, predicateIndex) => ({
    decision,
    predicate,
    predicateIndex
  })));
  if (conformancePredicates.length !== conformanceResults.length) {
    throw new Error("native change proof conformance inventory is inconsistent");
  }
  const allConformance = conformanceResults.map((result, index) => ({
    decision_id: result.decision,
    predicate_index: conformancePredicates[index].predicateIndex,
    predicate_hash: changeProofHash(conformancePredicates[index].predicate),
    satisfied: result.satisfied,
    detail_hash: changeProofHash(result.detail)
  }));
  sortCanonical(allConformance);
  let conformance = allConformance;
  if (allConformance.length > MAX_CONFORMANCE) {
    const failures = allConformance.filter((receipt) => !receipt.satisfied);
    const passes = allConformance.filter((receipt) => receipt.satisfied);
    conformance = sortCanonical([
      ...failures.slice(0, MAX_CONFORMANCE),
      ...passes.slice(0, Math.max(0, MAX_CONFORMANCE - failures.length))
    ]);
    const retained = new Set(conformance.map(canonicalChangeProofJson));
    addGap(
      omissions,
      "conformance_receipts_omitted",
      allConformance.filter((receipt) => !retained.has(canonicalChangeProofJson(receipt)))
    );
  }
  const conformanceDecisionIds = new Set(conformancePredicates.map(({ decision }) => decision.id));
  const allDecisionRefs = decisions.filter((decision) => holding.has(decision.id)).flatMap((decision) => {
    const changedPaths = changed.paths.filter((path) => decisionMatchesPath(decision, path, [baseScan, resultScan]));
    const blastPaths = dependentPaths.filter((path) => decisionMatchesPath(decision, path, [baseScan, resultScan]));
    const relevance = sortedUnique([
      ...blastPaths.length ? ["blast_radius"] : [],
      ...changedPaths.length ? ["changed_path"] : [],
      ...conformanceDecisionIds.has(decision.id) ? ["conformance"] : [],
      ...guardDecisionIds.has(decision.id) ? ["guard"] : []
    ]);
    if (!relevance.length) return [];
    const paths = sortedUnique([...changedPaths, ...blastPaths]);
    if (paths.length > MAX_RECORD_PATHS) addGap(omissions, "decision_paths_omitted", paths.slice(MAX_RECORD_PATHS));
    return [{
      id: decision.id,
      record_hash: changeProofHash(decision),
      relevance,
      paths: paths.slice(0, MAX_RECORD_PATHS),
      path_count: paths.length,
      paths_hash: changeProofHash(paths)
    }];
  });
  sortCanonical(allDecisionRefs);
  if (allDecisionRefs.length > MAX_RECORDS) addGap(omissions, "decision_refs_omitted", allDecisionRefs.slice(MAX_RECORDS));
  const decisionRefs = allDecisionRefs.slice(0, MAX_RECORDS);
  const allConstraintRefs = constraints.filter((constraint) => constraint.status !== "retired").flatMap((constraint) => {
    const changedPaths = changed.paths.filter((path) => constraintMatchesPath(constraint, path));
    const blastPaths = dependentPaths.filter((path) => constraintMatchesPath(constraint, path));
    const relevance = sortedUnique([
      ...blastPaths.length ? ["blast_radius"] : [],
      ...changedPaths.length ? ["changed_path"] : []
    ]);
    if (!relevance.length) return [];
    const paths = sortedUnique([...changedPaths, ...blastPaths]);
    if (paths.length > MAX_RECORD_PATHS) addGap(omissions, "constraint_paths_omitted", paths.slice(MAX_RECORD_PATHS));
    return [{
      id: constraint.id,
      record_hash: changeProofHash(constraint),
      severity: constraint.severity,
      relevance,
      paths: paths.slice(0, MAX_RECORD_PATHS),
      path_count: paths.length,
      paths_hash: changeProofHash(paths)
    }];
  });
  sortCanonical(allConstraintRefs);
  if (allConstraintRefs.length > MAX_RECORDS) addGap(omissions, "constraint_refs_omitted", allConstraintRefs.slice(MAX_RECORDS));
  const constraintRefs = allConstraintRefs.slice(0, MAX_RECORDS);
  const omissionReceipts = sealedGaps(omissions);
  const unknownReceipts = sealedGaps(unknownEvidence);
  const guard = {
    verdict: strictBlockerIds.length ? "fail" : "pass",
    strict_blocker_ids: strictBlockerIds,
    regression_decision_ids: regressionDecisionIds,
    veto_decision_ids: vetoDecisionIds,
    report_hash: changeProofHash(stableGuardReport)
  };
  const verdict2 = guard.verdict === "fail" || allConformance.some((receipt) => !receipt.satisfied) ? "fail" : omissionReceipts.length || unknownReceipts.length ? "unknown" : "pass";
  const unsigned = {
    schema: CHANGE_PROOF_SCHEMA_VERSION,
    algorithm: CHANGE_PROOF_ALGORITHM,
    engine: { package: "@davesheffer/hunch", version: HUNCH_VERSION },
    repository: {
      repository_id: dna.repository_id,
      base_revision: change.base_revision,
      result_revision: change.head_revision
    },
    change,
    project_dna: {
      schema: dna.schema,
      profile_id: dna.profile_id,
      repository_id: dna.repository_id,
      repository_revision: dna.repository_revision,
      content_hash: dna.content_hash,
      trait_ids: dna.traits.map((trait) => trait.id).sort(compareCodeUnits)
    },
    graph: { base: graphSeal(baseScan), result: graphSeal(resultScan) },
    changed_files: changed.paths.slice(0, MAX_CHANGED_FILES2),
    changed_file_count: change.file_count,
    blast_radius: blast,
    blast_radius_count: rawBlast.length,
    decisions: decisionRefs,
    decision_count: allDecisionRefs.length,
    constraints: constraintRefs,
    constraint_count: allConstraintRefs.length,
    conformance,
    conformance_count: allConformance.length,
    guard,
    memory: {
      scope: publicOnly ? "public" : "union",
      records_hash: changeProofHash({ decisions: decisionRefs, constraints: constraintRefs })
    },
    omissions: omissionReceipts,
    unknowns: unknownReceipts,
    verdict: verdict2,
    authority: {
      execution: false,
      ci: false,
      deployment: false,
      merge: false,
      ranking: false,
      promotion: false,
      policy: false
    }
  };
  return sealChangeProof(unsigned);
}

// src/core/projectDnaDelta.ts
import { createHash as createHash7 } from "node:crypto";
var PROJECT_DNA_DELTA_SCHEMA_VERSION = "hunch.project-dna-delta/1";
var SHA2566 = /^sha256:[a-f0-9]{64}$/;
var DELTA_ID = /^pdnad_[a-f0-9]{24}$/;
function canonical4(value) {
  if (Array.isArray(value)) return `[${value.map(canonical4).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical4(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha2564(value) {
  return `sha256:${createHash7("sha256").update(value).digest("hex")}`;
}
function evidenceSeal(trait) {
  return sha2564(canonical4(trait.evidence));
}
function mapTraits(profile) {
  return new Map(profile.traits.map((trait) => [trait.key, trait]));
}
function diffProjectDna(fromValue, toValue) {
  assertProjectDnaProfile(fromValue);
  assertProjectDnaProfile(toValue);
  const from = fromValue;
  const to = toValue;
  if (from.repository_id !== to.repository_id) {
    throw new Error("project DNA profiles belong to different repositories");
  }
  const before = mapTraits(from);
  const after = mapTraits(to);
  const keys = [.../* @__PURE__ */ new Set([...before.keys(), ...after.keys()])].sort(compareCodeUnits);
  const changes = [];
  for (const key of keys) {
    const left = before.get(key);
    const right = after.get(key);
    if (!left && right) {
      changes.push({
        key,
        kind: "added",
        before_trait_id: null,
        after_trait_id: right.id,
        before_confidence: null,
        after_confidence: right.confidence
      });
      continue;
    }
    if (left && !right) {
      changes.push({
        key,
        kind: "removed",
        before_trait_id: left.id,
        after_trait_id: null,
        before_confidence: left.confidence,
        after_confidence: null
      });
      continue;
    }
    if (!left || !right) continue;
    if (left.id !== right.id || evidenceSeal(left) !== evidenceSeal(right)) {
      changes.push({
        key,
        kind: "evidence_changed",
        before_trait_id: left.id,
        after_trait_id: right.id,
        before_confidence: left.confidence,
        after_confidence: right.confidence
      });
      continue;
    }
    if (left.confidence !== right.confidence) {
      changes.push({
        key,
        kind: "confidence_changed",
        before_trait_id: left.id,
        after_trait_id: right.id,
        before_confidence: left.confidence,
        after_confidence: right.confidence
      });
    }
  }
  const unsigned = {
    schema: PROJECT_DNA_DELTA_SCHEMA_VERSION,
    repository_id: from.repository_id,
    from_profile_id: from.profile_id,
    to_profile_id: to.profile_id,
    from_revision: from.repository_revision,
    to_revision: to.repository_revision,
    changes,
    changed: changes.length > 0
  };
  const deltaId = `pdnad_${sha2564(canonical4(unsigned)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, delta_id: deltaId };
  const delta = { ...sealed, content_hash: sha2564(canonical4(sealed)) };
  assertProjectDnaDelta(delta);
  return delta;
}
function assertProjectDnaDelta(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("project DNA delta is invalid");
  const delta = value;
  const expectedFields = [
    "schema",
    "delta_id",
    "repository_id",
    "from_profile_id",
    "to_profile_id",
    "from_revision",
    "to_revision",
    "changes",
    "changed",
    "content_hash"
  ].sort(compareCodeUnits);
  if (Object.keys(value).sort(compareCodeUnits).join("\0") !== expectedFields.join("\0") || delta.schema !== PROJECT_DNA_DELTA_SCHEMA_VERSION || !DELTA_ID.test(delta.delta_id) || !/^pdnar_[a-f0-9]{24}$/.test(delta.repository_id) || !/^pdna_[a-f0-9]{24}$/.test(delta.from_profile_id) || !/^pdna_[a-f0-9]{24}$/.test(delta.to_profile_id) || !/^[a-f0-9]{40,64}$/.test(delta.from_revision) || !/^[a-f0-9]{40,64}$/.test(delta.to_revision) || !Array.isArray(delta.changes) || delta.changes.length > 128 || delta.changed !== delta.changes.length > 0 || !SHA2566.test(delta.content_hash)) {
    throw new Error("project DNA delta fields are invalid");
  }
  const seen = /* @__PURE__ */ new Set();
  for (const change of delta.changes) {
    if (!change || typeof change !== "object" || Array.isArray(change)) throw new Error("project DNA trait change is invalid");
    const fields = ["key", "kind", "before_trait_id", "after_trait_id", "before_confidence", "after_confidence"].sort(compareCodeUnits);
    if (Object.keys(change).sort(compareCodeUnits).join("\0") !== fields.join("\0") || !/^[a-z][a-z0-9_.-]{2,100}$/.test(change.key) || seen.has(change.key) || !["added", "removed", "evidence_changed", "confidence_changed"].includes(change.kind) || change.before_trait_id !== null && !/^pdnat_[a-f0-9]{20}$/.test(change.before_trait_id) || change.after_trait_id !== null && !/^pdnat_[a-f0-9]{20}$/.test(change.after_trait_id) || change.before_confidence !== null && (!Number.isFinite(change.before_confidence) || change.before_confidence < 0 || change.before_confidence > 1) || change.after_confidence !== null && (!Number.isFinite(change.after_confidence) || change.after_confidence < 0 || change.after_confidence > 1)) {
      throw new Error("project DNA trait change fields are invalid");
    }
    if (change.kind === "added" && (change.before_trait_id !== null || change.before_confidence !== null || change.after_trait_id === null || change.after_confidence === null) || change.kind === "removed" && (change.before_trait_id === null || change.before_confidence === null || change.after_trait_id !== null || change.after_confidence !== null) || (change.kind === "evidence_changed" || change.kind === "confidence_changed") && (change.before_trait_id === null || change.before_confidence === null || change.after_trait_id === null || change.after_confidence === null)) {
      throw new Error("project DNA trait change transition is invalid");
    }
    seen.add(change.key);
  }
  const { content_hash: _contentHash, delta_id: _deltaId, ...base } = delta;
  const expectedId = `pdnad_${sha2564(canonical4(base)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...base, delta_id: delta.delta_id };
  if (delta.delta_id !== expectedId || delta.content_hash !== sha2564(canonical4(sealed))) {
    throw new Error("project DNA delta seal is invalid");
  }
}

// src/core/projectDnaDelivery.ts
var PROJECT_DNA_SUPPLEMENT_KIND = "project-dna";
var DEFAULT_TRAIT_CAP = 8;
var MAX_TRAIT_CAP = 16;
var CATEGORY_ORDER = {
  communication: 0,
  review: 1,
  engineering: 2,
  culture: 3,
  vocabulary: 4
};
function orderedTraits(profile) {
  return [...profile.traits].sort((left, right) => CATEGORY_ORDER[left.category] - CATEGORY_ORDER[right.category] || right.confidence - left.confidence || compareCodeUnits(left.key, right.key));
}
function projectDnaDeliverySupplement(profileValue, traitCap = DEFAULT_TRAIT_CAP) {
  assertProjectDnaProfile(profileValue);
  const profile = profileValue;
  if (!Number.isSafeInteger(traitCap) || traitCap < 1 || traitCap > MAX_TRAIT_CAP) {
    throw new Error(`project DNA trait cap must be an integer between 1 and ${MAX_TRAIT_CAP}`);
  }
  const selected = orderedTraits(profile).slice(0, traitCap);
  if (!selected.length) return null;
  const lines = selected.map((trait) => {
    const evidence = trait.evidence.map((item) => item.ref).slice(0, 2).join(", ");
    return `\u2022 [${trait.category}] ${trait.claim} (${trait.confidence.toFixed(2)}; ${trait.id}; evidence: ${evidence})`;
  });
  const omitted = Math.max(0, profile.traits.length - selected.length);
  const text = [
    `PROJECT DNA \u2014 observed repository conventions (advisory, ${profile.profile_id}, revision ${profile.repository_revision})`,
    ...lines,
    omitted ? `\u2022 \u2026 ${omitted} lower-priority DNA trait(s) omitted from this orientation slice.` : "",
    "Use these traits to communicate and contribute naturally. They never override Hunch decisions, constraints, policy, or current task evidence."
  ].filter(Boolean).join("\n");
  return {
    id: profile.profile_id,
    kind: PROJECT_DNA_SUPPLEMENT_KIND,
    text,
    // Ranked memory and blocking invariants remain above this supplement. Hosts
    // may lower this further, but should not raise observational DNA over authority.
    priority: 425
  };
}

// src/integrations/workspaceLedger.ts
import { execFileSync as execFileSync5, spawnSync as spawnSync2 } from "node:child_process";
import { createInterface } from "node:readline";
function localChangeRows(local) {
  if (!local) return [];
  const overlap = overlapWithCurrent(local);
  const mine = new Set(local.worktrees.find((w) => w.current)?.changed ?? []);
  return local.worktrees.map((w) => ({
    path: w.path,
    branch: w.branch,
    current: w.current,
    changed: w.count,
    overlap: w.current ? null : overlap.get(w.path) ?? null,
    overlapping: w.current || !w.changed ? [] : w.changed.filter((p) => mine.has(p)).slice(0, 20)
  }));
}
function workspaceLedgerView(store, root, opts = {}) {
  const machine = loadOrCreateMachine();
  const config = workspacesConfig(readConfig(hunchPaths(root)));
  const live = snapshotWorkspace(root, { machine, publish: "full", fetch: !!opts.fetch, scans: opts.scans });
  const others = store.recs("workspaces").filter((r) => r.machine.id !== machine.id);
  const local = opts.localChanges ? localWorktreeChanges(root, { scans: opts.scans }) : void 0;
  return { machine, live, records: [live, ...others], config, ...local !== void 0 ? { local } : {} };
}
function recordWorkspaceSnapshot(store, root, opts = {}) {
  const config = workspacesConfig(readConfig(hunchPaths(root)));
  if (config.publish === "off") return { status: "off" };
  if (store.workingPrivately) return { status: "private" };
  const machine = loadOrCreateMachine();
  const record = opts.live && !opts.fetch ? withPublishMode(opts.live, config.publish) : snapshotWorkspace(root, { machine, publish: config.publish, fetch: !!opts.fetch });
  if (opts.dryRun) return { status: "dry-run", record };
  const isPrivate = store.hasPrivate;
  if (!isPrivate && !config.publish_public) return { status: "no-home", record };
  if (!isPrivate && (store.memoryPolicyProblem || store.memoryPolicy.home === "overlay" && !store.memoryPolicy.publicKinds.has("workspaces"))) return { status: "no-home", record };
  const previous = store.getRec("workspaces", record.id);
  if (previous && Date.now() - Date.parse(previous.observed_at) < 864e5 && sameWorkspaceContent(previous, record)) {
    return { status: "unchanged", record, previous };
  }
  if (!isPrivate) {
    const unsettled = gitHeadUnsettled(root);
    if (unsettled) return { status: "deferred", record, reason: unsettled };
  }
  try {
    store.putCapture("workspaces", record, isPrivate);
  } catch (error) {
    const reason = error.message;
    if (/already exists in the other memory home/.test(reason)) return { status: "collision", record, reason };
    throw error;
  }
  const flushed = flushCapture(store, hunchPaths(root).hunch, isPrivate, `hunch: workspace snapshot ${machine.label}`, void 0, void 0, "workspaces");
  return { status: "written", record, home: isPrivate ? "private" : "public", flushed };
}
function snapshotHasHome(store, root) {
  const config = workspacesConfig(readConfig(hunchPaths(root)));
  return config.publish !== "off" && !store.workingPrivately && (store.hasPrivate || config.publish_public);
}
function padTable(header, rows) {
  const all = [header, ...rows];
  const widths = header.map((_, i) => Math.max(...all.map((r) => (r[i] ?? "").length)));
  return all.map((r) => r.map((c, i) => i === r.length - 1 ? c ?? "" : (c ?? "").padEnd(widths[i])).join("  ").trimEnd()).join("\n");
}
function renderWorktreeTable(view, rows, now = /* @__PURE__ */ new Date()) {
  const local = view.local && view.local.worktrees.length > 1 ? new Map(localChangeRows(view.local).map((c) => [c.path, c])) : null;
  const changedCell = (r) => {
    const c = r.machine === view.machine.label && r.path ? local?.get(r.path) : void 0;
    if (!c) return "-";
    if (c.changed === null) return "?";
    if (c.current) return `${c.changed} (here)`;
    return c.overlap ? `${c.changed} (${c.overlap} overlap)` : String(c.changed);
  };
  const header = ["MACHINE", "WORKTREE", "BRANCH", "DIRTY", ...local ? ["CHANGED"] : [], "LAST COMMIT", "SEEN"];
  const table = padTable(header, rows.map((r) => [
    r.machine + (r.machine === view.machine.label ? " (this)" : ""),
    r.path ?? "yes",
    r.branch ?? `(detached ${r.head.slice(0, 10)})`,
    r.dirty === null ? "?" : r.dirty ? "yes" : "-",
    ...local ? [changedCell(r)] : [],
    r.last_commit_at ? ago(r.last_commit_at, now) : "-",
    (r.machine === view.machine.label ? "live" : ago(r.seen_at, now)) + (r.unverified ? " (unverified)" : "") + (r.prunable ? " (path missing)" : "") + (r.locked ? " (locked)" : "")
  ]));
  const notes = [];
  for (const c of local?.values() ?? []) {
    if (c.overlap) notes.push(`\u26A0 ${c.path} (${c.branch ?? "detached"}) has uncommitted changes to ${c.overlap} file(s) also changed here: ${c.overlapping.slice(0, 5).join(", ")}${c.overlap > 5 ? ", \u2026" : ""}`);
  }
  for (const s of view.local?.sameBranch ?? []) notes.push(`\u26A0 branch ${s.branch} is checked out in ${s.paths.length} worktrees (${s.paths.join(", ")}): a commit in one moves the other's HEAD`);
  return `${table}

${rows.length} worktree(s) \xB7 this machine is ${view.machine.label} \xB7 ${view.records.length - 1} other machine(s) in memory${notes.length ? `
${notes.join("\n")}` : ""}`;
}
function describeUpstream(r) {
  if (r.upstream === null) return "never pushed";
  if (r.upstream_gone) return "gone";
  return [r.ahead ? `ahead ${r.ahead}` : "", r.behind ? `behind ${r.behind}` : ""].filter(Boolean).join(", ") || "synced";
}
function renderBranchTable(view, rows) {
  const table = padTable(["BRANCH", "MACHINES", "WORKTREE", "UPSTREAM", "MERGED", "ACTION"], rows.map((r) => [
    r.name,
    r.machines.join(","),
    r.worktree_on.length ? r.worktree_on.join(",") + (r.dirty_on.length ? " (dirty)" : "") : "-",
    describeUpstream(r),
    r.merged.status === "merged" ? `yes (${r.merged.method}${r.merged.pr ? `, PR #${r.merged.pr}` : ""})` : r.merged.status === "unmerged" ? "no" : r.merged.status === "no-commits" ? "no commits" : "unknown",
    r.action
  ]));
  const deletable = rows.filter((r) => r.action.startsWith("delete local")).length;
  const warn = view.live.default_branch === null ? "\n  \u26A0 no default branch resolved (origin/HEAD, origin/main|master, main|master) \u2014 merge verdicts are unknown" : "";
  return `${table}

${rows.length} branch(es) \xB7 ${deletable} deletable \xB7 this machine is ${view.machine.label}${warn}`;
}
function workspaceSummaryLine(records, config, now = /* @__PURE__ */ new Date()) {
  const latest = latestPerMachine(records);
  if (!latest.length) return null;
  const opts = { staleAfterDays: config.stale_after_days, now };
  const worktrees = worktreeRows(latest, opts);
  const branches = branchRows(latest, opts);
  const unverified = latest.filter((r) => isUnverified(r, opts)).length;
  const deletable = branches.filter((b) => b.action.startsWith("delete local")).length;
  const dirty = worktrees.filter((w) => w.dirty === true).length;
  return `\u{1F5C2} Workspaces in memory: ${latest.length} machine(s)${unverified ? ` (${unverified} unverified)` : ""} \xB7 ${worktrees.length} worktree(s)${dirty ? ` (${dirty} dirty)` : ""} \xB7 ${branches.length} branch(es), ${deletable} deletable \u2014 \`hunch branches\` for the verdicts`;
}
function prunePlanFor(view, root) {
  const plan = planPrune(view.live, view.records);
  const local = [];
  for (const step of plan.local) {
    const refusal = branchDeleteRefusal(root, step);
    if (refusal) {
      plan.skipped.push({ branch: step.branch, reason: refusal });
      continue;
    }
    if (step.worktree?.path) {
      const ignored = ignoredPaths(step.worktree.path);
      if (ignored === null) {
        plan.skipped.push({ branch: step.branch, reason: "the worktree's ignored files could not be listed" });
        continue;
      }
      if (ignored.total) step.ignored = ignored;
    }
    local.push(step);
  }
  plan.local = local;
  return plan;
}
function gitEnv() {
  return { ...foreignRepoEnv(process.env), GIT_OPTIONAL_LOCKS: "0" };
}
var SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
function branchDeleteRefusal(root, step) {
  const main = mainWorktreeRoot(root);
  const env = gitEnv();
  const read = (args) => {
    try {
      return execFileSync5("git", args, { cwd: main, env, encoding: "utf8", timeout: 3e4, stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return null;
    }
  };
  const unchecked = "git branch -d precondition could not be checked; nothing was changed";
  const refs = read(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(upstream)", "refs/heads/"]);
  if (refs === null) return unchecked;
  const entry = refs.split("\n").map((line) => line.split("\0")).find(([ref]) => ref === `refs/heads/${step.branch}`);
  if (!entry) return "branch no longer exists";
  const [, head = "", upstream = ""] = entry;
  if (head !== step.head) return `branch moved since the snapshot (now ${head.slice(0, 12)})`;
  let reference = null;
  let referenceName = "HEAD";
  if (upstream.startsWith("refs/")) {
    const resolved = read(["rev-parse", "--verify", "-q", "--end-of-options", `${upstream}^{commit}`]);
    if (resolved && SHA.test(resolved)) {
      reference = resolved;
      referenceName = upstream.replace(/^refs\/(?:remotes|heads)\//, "");
    }
  }
  if (!reference) {
    const resolved = read(["rev-parse", "--verify", "-q", "--end-of-options", "HEAD^{commit}"]);
    if (!resolved || !SHA.test(resolved)) return "git branch -d would refuse: the main worktree's HEAD does not resolve; delete manually after checking";
    reference = resolved;
  }
  const r = spawnSync2("git", ["merge-base", "--is-ancestor", step.head, reference], { cwd: main, env, timeout: 3e4, stdio: "ignore" });
  if (r.error || r.status === null || r.status !== 0 && r.status !== 1) return unchecked;
  if (r.status === 0) return null;
  return step.method === "squash" || step.method === "rebase" ? `${step.method}-merged: git branch -d would refuse (not merged into ${referenceName}); delete manually after checking` : `git branch -d would refuse: not merged into ${referenceName}; update it, or delete manually after checking`;
}
function applyPrune(root, steps) {
  const main = mainWorktreeRoot(root);
  const env = gitEnv();
  const git = (args) => execFileSync5("git", args, { cwd: main, env, encoding: "utf8", timeout: 6e4, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const results = [];
  for (const step of steps) {
    if (!isSafeBranchName(step.branch)) {
      results.push({ step, outcome: "failed", detail: "refused: unsafe branch name" });
      continue;
    }
    const refusal = branchDeleteRefusal(root, step);
    if (refusal) {
      results.push({ step, outcome: "skipped", detail: `skipped (worktree and branch kept): ${refusal}` });
      continue;
    }
    try {
      const detail = [];
      if (step.worktree?.path) {
        git(["worktree", "remove", "--", step.worktree.path]);
        detail.push(`removed worktree ${step.worktree.path}`);
      } else if (step.worktree) {
        results.push({ step, outcome: "failed", detail: "refused: the worktree's path is not known on this machine" });
        continue;
      }
      git(["branch", "-d", "--", step.branch]);
      detail.push(`deleted branch ${step.branch} (was ${step.head.slice(0, 12)})`);
      results.push({ step, outcome: "deleted", detail: detail.join("; ") });
    } catch (error) {
      const stderr = error.stderr?.toString().trim().split("\n")[0] ?? error.message;
      results.push({ step, outcome: "failed", detail: `git refused: ${stderr}` });
    }
  }
  return results;
}
function printable(text) {
  return text.replace(new RegExp(CONTROL_CHARS.source, "g"), (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
}
function describeIgnored(ignored) {
  const more = ignored.total - ignored.shown.length;
  return `${ignored.total} ignored path(s) in the worktree: ${ignored.shown.map(printable).join(", ")}${more > 0 ? `, \u2026 and ${more} more` : ""}`;
}
function pruneConfirmQuestion(view, plan) {
  const worktrees = plan.local.filter((s) => s.worktree).length;
  const details = plan.local.filter((s) => s.ignored).map((s) => `  ${s.branch}: removing its worktree also deletes ${describeIgnored(s.ignored)}`);
  return [...details, `Delete ${plan.local.length} branch(es)${worktrees ? ` and remove ${worktrees} worktree(s)` : ""} on ${view.machine.label}?`].join("\n");
}
async function confirmPrune(question) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await new Promise((resolve2) => rl.question(`${question} [y/N] `, resolve2));
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}
function renderPrunePlan(view, plan) {
  const L = [];
  L.push(`This machine (${view.machine.label}) \u2014 ${plan.local.length} branch(es) provably merged and safe to delete:`);
  if (!plan.local.length) L.push("  (nothing)");
  for (const step of plan.local) {
    L.push(`  ${step.branch}  \u2014 ${step.why}`);
    for (const c of step.commands) L.push(`    ${c}`);
    if (step.ignored) L.push(`    \u26A0 also deletes ${describeIgnored(step.ignored)}`);
  }
  if (plan.skipped.length) {
    L.push("", "Merged but left alone on this machine:");
    for (const s of plan.skipped) L.push(`  ${s.branch}  \u2014 ${s.reason}`);
  }
  for (const [label, steps] of Object.entries(plan.others)) {
    const record = view.records.find((r) => r.machine.label === label);
    const stale = record && isUnverified(record, { staleAfterDays: view.config.stale_after_days }) ? " (unverified \u2014 the record is old)" : "";
    L.push("", `On ${label}${stale} \u2014 run there, from that machine's stored record (never executed from here):`);
    for (const step of steps) for (const c of step.commands) L.push(`  ${c}`);
  }
  return L.join("\n");
}

// src/core/compare.ts
function fitKey(c) {
  const tier = c.error ? 9 : c.verdict === "pass" ? 0 : c.verdict === "warn" ? 1 : 2;
  return [tier, c.blocking, c.direct + c.near + c.vetoes + c.redundant];
}
function compareCandidates(store, root, base, candidates) {
  const results = candidates.map((ref) => {
    const zero = { ref, verdict: "block", blocking: 0, direct: 0, near: 0, vetoes: 0, redundant: 0, files: 0 };
    if (!revExists(ref, root)) return { ...zero, error: `ref "${ref}" not found` };
    let read;
    try {
      read = readGate({ base, head: ref }, root);
    } catch (e) {
      return { ...zero, error: e.message };
    }
    const { files, gate } = read;
    if (!files.length && !gate.rules?.length) return { ...zero, verdict: "pass", error: `no changes vs ${base}` };
    const r = store.buildCheckReport(files, gate.diff, { strict: true, diffStatus: gate });
    return {
      ref,
      verdict: verdict(r),
      blocking: r.strictBlockers + r.regBlocking + r.vetoBlocking,
      direct: r.direct.length,
      near: r.near.length,
      vetoes: r.vetoes.length,
      redundant: r.redundant.length,
      files: files.length
    };
  });
  return results.sort((a, b) => {
    const [at, ab, ah] = fitKey(a);
    const [bt, bb, bh] = fitKey(b);
    return at - bt || ab - bb || ah - bh;
  });
}

// src/synthesis/tripwires.ts
import { existsSync as existsSync4, readFileSync as readFileSync3 } from "node:fs";
function knownRepoDeps(root) {
  const p = `${root}/package.json`;
  if (!existsSync4(p)) return [];
  try {
    const pkg = JSON.parse(readFileSync3(p, "utf8"));
    return Object.keys({
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
      ...pkg.optionalDependencies
    });
  } catch {
    return [];
  }
}

export {
  STATE_READ_VERSION,
  STATE_WRITE_VERSION,
  STATE_SUBSCRIBE_VERSION,
  STATE_RECORDS_VERSION,
  STATE_CAPTURE_VERSION,
  STATE_CAPTURE_BATCH_VERSION,
  STATE_RECORD_VISIBILITY_VERSION,
  PartitionDeclarationSchema,
  STATE_FIELD_PROVENANCE_VERSION,
  CaptureRequestSchema,
  CaptureBatchRequestSchema,
  normalizeAssertion,
  captureTransform,
  ReadRequestSchema,
  ReadResponseSchema,
  WriteRequestSchema,
  WriteResultSchema,
  CaptureBatchResultSchema,
  SubscribeRequestSchema,
  RecordsRequestSchema,
  RecordsResponseSchema,
  derivedId,
  assertDerivedState,
  LEDGER_SCHEMA_VERSION,
  CHANGES_DIR,
  LedgerSchema,
  ledgerFile,
  compactLedger,
  mergeLedgers,
  conventionSupplements,
  StateRefusal,
  partitionOf,
  createStateAccess,
  verifyReplay,
  formatReplayReport,
  SubscribeResponseSchema,
  capabilities,
  stateHomeFor,
  readState,
  writeState,
  subscribeState,
  recordsState,
  withWriteLock,
  noSuchFile,
  noSuchFileFor,
  whyLine,
  reportIsClean,
  renderImpact,
  decisionChangeText,
  capMarkdown,
  reportFailsStrict,
  verdict,
  renderText,
  renderMarkdown,
  renderComment,
  renderSarif,
  designHome,
  ownDesigns,
  allDesigns,
  shareDesign,
  formatSearchHit,
  ruleStateTag,
  ANSWER_CHARS,
  fitLines,
  formatStructure,
  CHANGE_IDENTITY_SCHEMA_VERSION,
  CHANGE_IDENTITY_ALGORITHM,
  deriveChangeIdentity,
  PROJECT_DNA_SCHEMA_VERSION,
  PROJECT_DNA_MATCH_SCHEMA_VERSION,
  PROJECT_DNA_CATEGORIES,
  discoverProjectDna,
  evaluateProjectDnaMatch,
  ChangeProofSchema,
  deriveChangeProof,
  PROJECT_DNA_DELTA_SCHEMA_VERSION,
  diffProjectDna,
  projectDnaDeliverySupplement,
  localChangeRows,
  workspaceLedgerView,
  recordWorkspaceSnapshot,
  snapshotHasHome,
  renderWorktreeTable,
  renderBranchTable,
  workspaceSummaryLine,
  prunePlanFor,
  applyPrune,
  pruneConfirmQuestion,
  confirmPrune,
  renderPrunePlan,
  compareCandidates,
  knownRepoDeps
};
