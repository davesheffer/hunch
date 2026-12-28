import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  readStoreArtifact,
  storeArtifactPath
} from "./shared-DE3B3LZT.js";
import {
  DELIVERY_PROFILES
} from "./shared-SABKXKBF.js";
import {
  COMMITMENT_SCHEMA_VERSION,
  CONVENTION_SCHEMA_VERSION,
  DERIVED_SCHEMA_VERSION,
  DependencyRefSchema,
  ENTITY_SCHEMA_VERSION,
  ExternalRefSchema,
  RECEIPT_SCHEMA_VERSION,
  RELATIONSHIP_SCHEMA_VERSION,
  RecordVisibilitySchema,
  ScopeSchema,
  assertFieldProvenance,
  canonicalize,
  externalKey,
  scopePath,
  stateHash,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  compareCodeUnits
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  isHumanConfirmed
} from "./shared-5TTIZPL7.js";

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
  const granted = new Set(principal.grants.map(grantKey));
  if (!granted.has(grantKey(response.scope))) throw new Error(`read response scope ${grantKey(response.scope)} is outside the principal's grants`);
  const refs = response.state_of_record ? [...response.state_of_record.current, ...response.state_of_record.in_force, ...response.state_of_record.done, ...response.state_of_record.observed ?? []] : [];
  refs.push(...response.conventions?.items.map((item) => item.ref) ?? []);
  for (const ref of refs) {
    if (!granted.has(grantKey(ref.scope))) throw new Error(`state ref ${ref.id} in scope ${grantKey(ref.scope)} leaked outside the principal's grants`);
  }
  for (const denied of response.denied_scopes) {
    if (granted.has(grantKey(denied))) throw new Error(`denied scope ${grantKey(denied)} is actually granted \u2014 the response is inconsistent`);
  }
  for (const read of response.scopes ?? []) {
    if (!granted.has(grantKey(read))) throw new Error(`read scope ${grantKey(read)} is outside the principal's grants`);
  }
  for (const receipt of response.receipts ?? []) {
    if (!granted.has(grantKey(receipt.scope))) throw new Error(`receipt for scope ${grantKey(receipt.scope)} is outside the principal's grants`);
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

export {
  STATE_CONTRACT_VERSION,
  STATE_READ_VERSION,
  STATE_WRITE_VERSION,
  STATE_SUBSCRIBE_VERSION,
  STATE_RECORDS_VERSION,
  STATE_CAPTURE_VERSION,
  STATE_CAPTURE_BATCH_VERSION,
  STATE_RECORD_VISIBILITY_VERSION,
  PartitionDeclarationSchema,
  STATE_CAPABILITIES,
  CaptureRequestSchema,
  CaptureBatchRequestSchema,
  normalizeAssertion,
  captureTransform,
  STATE_FACETS,
  ReadRequestSchema,
  ReadResponseSchema,
  WriteRequestSchema,
  WriteResultSchema,
  CaptureBatchResultSchema,
  SubscribeRequestSchema,
  ChangeEventSchema,
  RecordsRequestSchema,
  RecordsResponseSchema,
  actionReceiptId,
  commitmentId,
  conventionId,
  derivedId,
  isHumanConfirmed2 as isHumanConfirmed,
  assertReadWithinGrants,
  assertWriteWellFormed,
  assertDerivedState,
  LEDGER_SCHEMA_VERSION,
  CHANGES_DIR,
  LedgerSchema,
  ledgerFile,
  readLedger,
  appendChanges,
  latestSeqFor,
  compactLedger,
  mergeLedgers
};
