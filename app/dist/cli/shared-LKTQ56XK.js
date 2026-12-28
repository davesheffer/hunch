import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  discoverProjectDna
} from "./shared-ZT55WD6K.js";
import {
  checkConformance
} from "./shared-RRYXMRNN.js";
import {
  ChangeEventSchema,
  PartitionDeclarationSchema,
  ReadRequestSchema,
  ReadResponseSchema,
  RecordsRequestSchema,
  RecordsResponseSchema,
  STATE_CAPABILITIES,
  STATE_CONTRACT_VERSION,
  STATE_FACETS,
  STATE_READ_VERSION,
  STATE_RECORDS_VERSION,
  STATE_RECORD_VISIBILITY_VERSION,
  STATE_SUBSCRIBE_VERSION,
  STATE_WRITE_VERSION,
  SubscribeRequestSchema,
  WriteRequestSchema,
  WriteResultSchema,
  actionReceiptId,
  appendChanges,
  assertDerivedState,
  assertReadWithinGrants,
  assertWriteWellFormed,
  commitmentId,
  conventionId,
  derivedId,
  isHumanConfirmed,
  latestSeqFor,
  readLedger
} from "./shared-3T4LU3K4.js";
import {
  scanRepo,
  withFileImports
} from "./shared-FDEP3WEQ.js";
import {
  createdAfterLock,
  heldLockNonces,
  judgeSameHostOwner,
  processStartedAt,
  selfStartToken,
  startTokenOf
} from "./shared-DE3B3LZT.js";
import {
  buildDeliveryEnvelope
} from "./shared-SABKXKBF.js";
import {
  foreignRepoEnv,
  gitNullDevice
} from "./shared-HWYFA3VJ.js";
import {
  ENTITY_KINDS,
  SCHEMAS,
  ScopeSchema,
  externalKey,
  lockIsTaken,
  relationshipId,
  scopePath,
  stateHash,
  subjectOfRef,
  visibilityAllows,
  withoutCaptureLog,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  compareCodeUnits,
  decisionId
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  captureConflicts,
  isInForce,
  isLive,
  sameTopic
} from "./shared-QBC67WMA.js";
import {
  hunchPaths,
  included,
  leavesOut,
  pathMatchesGlob,
  pathsRelated
} from "./shared-RMPEXU5T.js";

// src/core/conventionDelivery.ts
function conventionCurrentness(record, resolve, now = Date.now()) {
  if (record.status === "stale" || record.status === "withdrawn" || record.valid_to !== null || Date.parse(record.valid_from) > now || Date.parse(record.review_by) <= now) return "stale";
  for (const source of record.sources) if (source.kind === "record") {
    const held = resolve?.(source.id, source.scope ?? record.scope);
    if (!held || stateHash(held) !== source.record_hash || held.valid_to != null || held.state === "stale" || held.status === "stale" || held.status === "withdrawn") return "stale";
  }
  return "recorded";
}
function conventionDelivery(records, resolve, verified) {
  const currentness = (record) => verified?.get(record.id) ?? conventionCurrentness(record, resolve);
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
function conventionSupplements(records, resolve) {
  const delivery = conventionDelivery(records, resolve);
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
import { basename, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
var TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,199}$/;
function partitionDeclarationOf(store) {
  const declared = join(hunchPaths(store.publicRoot).hunch, "partition.json");
  if (existsSync(declared)) {
    const parsed = PartitionDeclarationSchema.safeParse(JSON.parse(readFileSync(declared, "utf8")));
    if (!parsed.success) throw new StateRefusal("unsupported", `${declared} does not declare a supported partition scope or capabilities`);
    return parsed.data;
  }
  const raw = basename(store.publicRoot).replace(/[^A-Za-z0-9._:@+-]/g, "-").replace(/^[^A-Za-z0-9]+/, "");
  const id = TOKEN.test(raw) ? raw : "repository";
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
import { join as join2 } from "node:path";

// src/store/replay.ts
var REPLAY_SCHEMA_VERSION = "nuryel.replay/1";
var STATE_ONLY_FACETS = ["receipts", "commitments", "derived", "entities", "relationships"];
var LEGACY_FACETS = /* @__PURE__ */ new Set(["decisions", "constraints", "bugs", "findings"]);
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
    const legacy = LEGACY_FACETS.has(entry.facet);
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
  const replayHash = snapshotHash([...fold.values()].filter((e) => !LEGACY_FACETS.has(e.facet)));
  const storedHash = snapshotHash(stored.filter((s) => fold.has(s.record_id) && !LEGACY_FACETS.has(s.facet)));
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

// src/store/stateBinding.ts
var LEGACY_FACETS2 = /* @__PURE__ */ new Set(["decisions", "constraints", "bugs", "findings"]);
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
  if (LEGACY_FACETS2.has(facet)) {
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
  if (LEGACY_FACETS2.has(request.facet) && scopePath(request.scope) !== scopePath(repo)) {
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
      if (!incumbent2 || !isHumanConfirmed(incumbent2)) return null;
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
    const verdict = guard(existing, "overwrite");
    if (verdict === "replay") {
      appendChanges(hunchDir, request.scope, missingEventFor(ledger, facet, existing, request.principal.id), { key: request.idempotency_key, entry: { record_id: id, record_hash: stateHash(existing), payload_hash: hash, facet } }, now, opts.ledgerCache?.ledger);
      return result("replayed");
    }
    if (verdict === "keep-provenance") record.provenance = existing.provenance;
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
    const declaration = join2(hunchPaths(store.publicRoot).hunch, "partition.json");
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

// src/serve/writelock.ts
import { hostname } from "node:os";
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync as readFileSync2, rmSync, rmdirSync, statSync, writeSync } from "node:fs";
import { join as join3 } from "node:path";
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
  return join3(hunchDir, "write.lock");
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
    const verdict = judgeSameHostOwner(owner, {
      alive: pidAlive,
      self: token.self,
      tokenOf: token.of,
      platform: token.platform ?? process.platform,
      selfPid: process.pid,
      heldNonces: heldLockNonces
    });
    if (verdict === "unproven") return ageMs > STALE_AFTER_MS && createdAfterLock(owner, token.startedAt);
    if (verdict !== "age") return verdict === "stale";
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
    mkdirSync(claim);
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

// src/core/changeIdentity.ts
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
var CHANGE_IDENTITY_SCHEMA_VERSION = "hunch.change-identity/1";
var CHANGE_IDENTITY_ALGORITHM = "git-raw-tree-delta-sha256/1";
var GIT_OBJECT = /^[a-f0-9]{40,64}$/;
var SHA256 = /^sha256:[a-f0-9]{64}$/;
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
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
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
    return execFileSync("git", ["-C", root, ...args], {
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
    return execFileSync("git", ["-C", root, ...args], {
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
  if (Object.keys(value).sort(compareCodeUnits).join("\0") !== expectedFields.sort(compareCodeUnits).join("\0") || identity.schema !== CHANGE_IDENTITY_SCHEMA_VERSION || identity.algorithm !== CHANGE_IDENTITY_ALGORITHM || !CHANGE_ID.test(identity.change_id) || !GIT_OBJECT.test(identity.base_revision) || !GIT_OBJECT.test(identity.head_revision) || !GIT_OBJECT.test(identity.base_tree) || !GIT_OBJECT.test(identity.head_tree) || !SHA256.test(identity.delta_hash) || identity.patch_id !== null && !GIT_OBJECT.test(identity.patch_id) || !Number.isSafeInteger(identity.file_count) || identity.file_count < 1 || identity.file_count > MAX_CHANGED_FILES || !SHA256.test(identity.paths_hash) || !SHA256.test(identity.content_hash)) {
    throw new Error("change identity fields are invalid");
  }
  const expectedChange = `hchg_${sha256(canonical({ algorithm: identity.algorithm, delta_hash: identity.delta_hash })).slice("sha256:".length, "sha256:".length + 24)}`;
  const { content_hash: _contentHash, ...unsigned } = identity;
  if (identity.change_id !== expectedChange || identity.content_hash !== sha256(canonical(unsigned))) {
    throw new Error("change identity seal is invalid");
  }
}

// src/core/changeProofContract.ts
import { createHash as createHash2 } from "node:crypto";
var CHANGE_PROOF_SCHEMA_VERSION = "hunch.change-proof/1";
var CHANGE_PROOF_ALGORITHM = "hunch-change-proof-sha256/1";
var CHANGE_PROOF_VERDICTS = ["fail", "pass", "unknown"];
var CHANGE_PROOF_RELEVANCE = ["blast_radius", "changed_path", "conformance", "guard"];
var GIT_OBJECT2 = /^[a-f0-9]{40,64}$/;
var SHA1 = /^sha1:[a-f0-9]{40}$/;
var SHA2562 = /^sha256:[a-f0-9]{64}$/;
var CHANGE_ID2 = /^hchg_[a-f0-9]{24}$/;
var PROOF_ID = /^hproof_[a-f0-9]{24}$/;
var PROFILE_ID = /^pdna_[a-f0-9]{24}$/;
var REPOSITORY_ID = /^pdnar_[a-f0-9]{24}$/;
var RepoPathSchema = external_exports.string().min(1).max(4096).refine((path) => {
  if (path.includes("\0") || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return false;
  return !path.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}, "repository path must be canonical and relative");
var HashGapSchema = external_exports.object({
  code: external_exports.string().regex(/^[a-z][a-z0-9_.-]{2,127}$/),
  count: external_exports.number().int().positive().max(1e6),
  evidence_hash: external_exports.string().regex(SHA2562)
}).strict();
var ChangeIdentitySchema = external_exports.object({
  schema: external_exports.literal("hunch.change-identity/1"),
  algorithm: external_exports.literal("git-raw-tree-delta-sha256/1"),
  change_id: external_exports.string().regex(CHANGE_ID2),
  base_revision: external_exports.string().regex(GIT_OBJECT2),
  head_revision: external_exports.string().regex(GIT_OBJECT2),
  base_tree: external_exports.string().regex(GIT_OBJECT2),
  head_tree: external_exports.string().regex(GIT_OBJECT2),
  delta_hash: external_exports.string().regex(SHA2562),
  patch_id: external_exports.string().regex(GIT_OBJECT2).nullable(),
  file_count: external_exports.number().int().positive().max(16384),
  paths_hash: external_exports.string().regex(SHA2562),
  content_hash: external_exports.string().regex(SHA2562)
}).strict();
var GraphSealSchema = external_exports.object({
  source: external_exports.literal("commit"),
  revision: external_exports.string().regex(GIT_OBJECT2),
  source_hash: external_exports.string().regex(SHA1),
  topology_hash: external_exports.string().regex(SHA2562),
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
  record_hash: external_exports.string().regex(SHA2562),
  relevance: external_exports.array(external_exports.enum(CHANGE_PROOF_RELEVANCE)).min(1).max(4),
  paths: external_exports.array(RepoPathSchema).max(128),
  path_count: external_exports.number().int().nonnegative().max(1e6),
  paths_hash: external_exports.string().regex(SHA2562)
}).strict();
var ConstraintRefSchema = external_exports.object({
  id: external_exports.string().regex(/^con_[A-Za-z0-9_.-]{3,}$/),
  record_hash: external_exports.string().regex(SHA2562),
  severity: external_exports.enum(["advisory", "warning", "blocking"]),
  relevance: external_exports.array(external_exports.enum(["blast_radius", "changed_path"])).min(1).max(2),
  paths: external_exports.array(RepoPathSchema).max(128),
  path_count: external_exports.number().int().nonnegative().max(1e6),
  paths_hash: external_exports.string().regex(SHA2562)
}).strict();
var ConformanceReceiptSchema = external_exports.object({
  decision_id: external_exports.string().regex(/^dec_[A-Za-z0-9_.-]{3,}$/),
  predicate_index: external_exports.number().int().nonnegative().max(1e6),
  predicate_hash: external_exports.string().regex(SHA2562),
  satisfied: external_exports.boolean(),
  detail_hash: external_exports.string().regex(SHA2562)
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
    repository_id: external_exports.string().regex(REPOSITORY_ID),
    base_revision: external_exports.string().regex(GIT_OBJECT2),
    result_revision: external_exports.string().regex(GIT_OBJECT2)
  }).strict(),
  change: ChangeIdentitySchema,
  project_dna: external_exports.object({
    schema: external_exports.literal("hunch.project-dna/1"),
    profile_id: external_exports.string().regex(PROFILE_ID),
    repository_id: external_exports.string().regex(REPOSITORY_ID),
    repository_revision: external_exports.string().regex(GIT_OBJECT2),
    content_hash: external_exports.string().regex(SHA2562),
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
    report_hash: external_exports.string().regex(SHA2562)
  }).strict(),
  memory: external_exports.object({
    scope: external_exports.enum(["public", "union"]),
    records_hash: external_exports.string().regex(SHA2562)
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
  content_hash: external_exports.string().regex(SHA2562)
}).strict();
function canonicalChangeProofJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalChangeProofJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalChangeProofJson(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function changeProofHash(value) {
  return `sha256:${createHash2("sha256").update(canonicalChangeProofJson(value)).digest("hex")}`;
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
import { execFileSync as execFileSync2 } from "node:child_process";
import { TextDecoder } from "node:util";
var MAX_GIT_OUTPUT2 = 64 * 1024 * 1024;
var MAX_DIFF_BYTES = 2 * 1024 * 1024;
var MAX_CHANGED_FILES2 = 2048;
var MAX_BLAST_RADIUS = 4096;
var MAX_INTERNAL_BLAST_RADIUS = 2e4;
var MAX_RECORDS = 1024;
var MAX_RECORD_PATHS = 128;
var MAX_CONFORMANCE = 1024;
var MAX_GAPS = 64;
var TRAVERSABLE = /* @__PURE__ */ new Set(["calls", "depends_on", "imports", "contains", "implements"]);
function gitEnvironment2() {
  return {
    ...foreignRepoEnv(process.env),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: gitNullDevice(),
    GIT_NO_REPLACE_OBJECTS: "1",
    LC_ALL: "C",
    LANG: "C"
  };
}
function gitBytes2(root, args) {
  try {
    return execFileSync2("git", ["-C", root, ...args], {
      encoding: "buffer",
      env: gitEnvironment2(),
      maxBuffer: MAX_GIT_OUTPUT2,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3e4
    });
  } catch (error) {
    const stderr = error.stderr?.toString("utf8").trim().replace(/[\r\n]+/g, " ");
    throw new Error(`could not derive native change proof${stderr ? `: ${stderr.slice(0, 500)}` : ""}`);
  }
}
function gitText2(root, args) {
  return gitBytes2(root, args).toString("utf8").trim();
}
function canonicalPath(path) {
  if (!path || path.length > 4096 || path.includes("\0") || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return false;
  return !path.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}
function exactChangedPaths(root, baseRevision, resultRevision) {
  const raw = gitBytes2(root, [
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
  const raw = gitBytes2(root, [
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
  return gitText2(root, ["log", "-1", "--format=%aI", revision, "--", path]);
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
  const verdict = guard.verdict === "fail" || allConformance.some((receipt) => !receipt.satisfied) ? "fail" : omissionReceipts.length || unknownReceipts.length ? "unknown" : "pass";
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
    verdict,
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

export {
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
  CHANGE_IDENTITY_SCHEMA_VERSION,
  CHANGE_IDENTITY_ALGORITHM,
  deriveChangeIdentity,
  ChangeProofSchema,
  deriveChangeProof
};
