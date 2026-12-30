/**
 * The JSON source of truth under .hunch/. One file per entity (human-reviewable
 * in PRs, diffable, mergeable). This layer never touches SQLite — it is the
 * authoritative read/write surface; SQLite is rebuilt from it.
 */
import { withoutBom } from "../core/jsonc.js";
import { withSignoffMark } from "../core/approvers.js";
import { isOwnMeasurement } from "../core/ownMeasurement.js";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  opendirSync,
  readdirSync,
  readSync,
  realpathSync,
  rmSync,
  rmdirSync,
  type Stats,
} from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { HunchPaths } from "../core/paths.js";
import { ENTITY_KINDS, SCHEMAS, type EntityKind, type EntityFor } from "../core/types.js";
import { BASELINE_VERSION, hasPendingMigration, migrateRaw, SCHEMA_VERSION } from "../core/migrate.js";
import { admitMemoryWrite, lockIsTaken, removeLockDir, noteFileWrite, writeFileAtomic, writeFileAtomicIfAbsent } from "../core/io.js";
import type { KeptEntry, KeptRecords } from "./keptRecords.js";
import { noteLeftOut, recordWithoutSecrets, textsOf } from "../core/redaction.js";
import { readStoreArtifact } from "../core/storeArtifact.js";
import { createdAfterLock, heldLockNonces, judgeSameHostOwner, processStartedAt, selfStartToken, startTokenOf } from "../core/procstart.js";

/** High-cardinality collections (symbols, edges) are stored as a single
 *  index.json array — there can be thousands, and one file per edge would create
 *  enormous git noise. Curated, low-volume entities (components, decisions, bugs,
 *  constraints) are one file per record so they're cleanly reviewable in PRs. */
const SINGLE_FILE: Partial<Record<EntityKind, string>> = {
  symbols: "index.json",
  edges: "index.json",
  // Resource ids remain readable kind-qualified identities (and may contain '/'),
  // so the canonical array avoids lossy filename encoding while keeping Git diffs
  // deterministic through id sorting.
  resources: "index.json",
  // nuryel.state/1 entities carry the same kind-qualified ids (customer:<name>), and
  // relationships share edge identity; both are index-file stored for the same reason.
  // Layout only: migration-before-validation (con_947c578b2c) is untouched.
  entities: "index.json",
  relationships: "index.json",
};

const encode = (v: unknown): string => JSON.stringify(v, null, 2) + "\n";

/** Top-level fields a newer Hunch wrote and this one doesn't know. They hang on a loaded record
 *  under a symbol: a spread copy of it keeps them, while no reader, answer or check sees them.
 *  Named with the id, so a record made from another one doesn't take them along. */
const UNKNOWN_FIELDS = Symbol("hunch.unknownFields");
type Unknown = { id: unknown; fields: Record<string, unknown> };

const NO_KEPT_FIELDS: ReadonlySet<EntityKind> = new Set(["symbols", "edges", "resources"]);
/** The field names of a kind, or null for one that accepts no others (or is rebuilt from the code). */
const knownFields = new Map<EntityKind, ReadonlySet<string> | null>();
function fieldsOf(kind: EntityKind): ReadonlySet<string> | null {
  let known = knownFields.get(kind);
  if (known === undefined) {
    const schema = SCHEMAS[kind] as unknown as { shape: Record<string, unknown>; def: { catchall?: unknown } };
    knownFields.set(kind, known = NO_KEPT_FIELDS.has(kind) || schema.def.catchall ? null : new Set(Object.keys(schema.shape)));
  }
  return known;
}

function unknownFields(kind: EntityKind, raw: unknown): Record<string, unknown> | null {
  const known = fieldsOf(kind);
  if (!known || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  let found: Record<string, unknown> | null = null;
  for (const key of Object.keys(raw)) if (!known.has(key)) (found ??= Object.create(null) as Record<string, unknown>)[key] = (raw as Record<string, unknown>)[key];
  return found;
}

/** The validated record, still carrying what this Hunch doesn't know about it. */
function withUnknown<T>(kind: EntityKind, record: T, raw: unknown): T {
  const fields = unknownFields(kind, raw);
  return fields ? { ...record, [UNKNOWN_FIELDS]: { id: (record as { id?: unknown }).id, fields } satisfies Unknown } : record;
}

/** What goes to disk for `validated`: with the unknown fields of the record it was made from (`given`)
 *  and of the one it replaces there (`before`). */
function forDisk<T extends { id: string }>(kind: EntityKind, validated: T, given: unknown, before?: unknown): T {
  const carried = (given as { [UNKNOWN_FIELDS]?: Unknown } | null)?.[UNKNOWN_FIELDS];
  const there = (before as { id?: unknown } | null | undefined)?.id === validated.id ? unknownFields(kind, before) : null;
  if (!there && carried?.id !== validated.id) return validated;
  return { ...validated, ...(carried?.id === validated.id ? carried.fields : {}), ...there };
}

/** Records per part of an index file written or read piece by piece. */
const INDEX_PART_RECORDS = 1000;
const INDEX_READ_BYTES = 4 * 1024 * 1024;

/** The bytes of `encode(records)` in parts: a large project's index is hundreds of MB, and one
 *  string of it (plus its copy for the write) was a large share of indexing's memory. Throws
 *  once the parts pass `maxBytes`, before the last one is written. `valid` checks each record
 *  as its part is made, so no second copy of all of them is held. */
function* encodeParts(records: readonly unknown[], file: string, maxBytes: number, valid: (record: unknown) => unknown): Generator<string> {
  if (!records.length) { yield "[]\n"; return; }
  let bytes = 0;
  for (let i = 0; i < records.length; i += INDEX_PART_RECORDS) {
    const body = JSON.stringify(records.slice(i, i + INDEX_PART_RECORDS).map(valid), null, 2).slice(2, -2);
    const last = i + INDEX_PART_RECORDS >= records.length;
    const part = `${i === 0 ? "[\n" : ",\n"}${body}${last ? "\n]\n" : ""}`;
    bytes += Buffer.byteLength(part);
    if (bytes > maxBytes) throw new IndexTooLargeError(file, maxBytes);
    yield part;
  }
}

/** The project's graph does not fit the index file: its own error, so callers can finish
 *  without the graph instead of failing altogether. */
export class IndexTooLargeError extends Error {
  constructor(file: string, maxBytes: number) {
    super(`[hunch] refusing oversized JSON write ${file}: more than ${maxBytes} bytes`);
    this.name = "IndexTooLargeError";
  }
}

// Sleep primitive for the single-file RMW lock's bounded spin (issue #35);
// same idiom as core/io.ts's rename backoff.
const RMW_LOCK_WAITER = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

/** Curated entities are intentionally small, human-reviewable records. Symbols
 * and edges are dense indexes, so they get a much larger but still finite cap. */
export const MAX_JSON_RECORD_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_INDEX_BYTES = 256 * 1024 * 1024;
export const MAX_JSON_MANIFEST_BYTES = 64 * 1024;
export const MAX_JSON_DIRECTORY_ENTRIES_PER_KIND = 100_000;

type FileStat = Stats;
type SafeDirectory = { lexical: string; canonical: string; stat: FileStat };
type RmwOwner = { pid: number; host: string; nonce?: string; start?: string; at?: string };

/** Reads of ownership metadata that a concurrent release + re-acquire can make
 *  fail once. A real refusal (hardlink, symlink, oversize) is persistent and
 *  still throws after the last attempt. */
const RMW_OWNER_READ_ATTEMPTS = 3;

/** 25ms waits a read may spend on one record caught mid-publish (nlink=2). */
const LINK_SETTLE_WAITS = 10;
/** Linking refreshes ctime, so a link older than this has outlived any publish. */
const LINK_SETTLE_WINDOW_MS = 2000;

function readRmwOwner(lock: string): RmwOwner | undefined {
  for (let attempt = 1; ; attempt++) {
    try {
      return readRmwOwnerOnce(lock);
    } catch (error) {
      // Residual of the excuse in readRmwOwnerOnce (issue #293, CI run
      // 35843843780): a release AND re-acquire between the reader's failure and
      // its re-lstat leaves the next holder's owner file in place, so a refusal
      // caused only by the race looked real. Re-reading from scratch settles it:
      // the race does not repeat on demand, an unsafe file does. Retrying never
      // licenses a steal: the caller still judges the owner it finally reads.
      if (attempt >= RMW_OWNER_READ_ATTEMPTS) throw error;
      Atomics.wait(RMW_LOCK_WAITER, 0, 0, 5);
    }
  }
}

function readRmwOwnerOnce(lock: string): RmwOwner | undefined {
  let text: string | null;
  try {
    text = readStoreArtifact(lock, ["owner.tmp.json"], 4096);
  } catch (error) {
    // A NORMAL release (`rmSync` of the lock dir) can land between
    // readStoreArtifact's lstat and its read, and the reader then reports
    // "unsafe or unreadable" for a file that simply went away — which used to
    // make a healthy waiter throw instead of retrying. Only an ENOENT re-check
    // excuses it: while the file still exists, a hardlink/oversize/symlink
    // refusal is real and must still throw, unchanged.
    //
    // The ENOENT of the OWNER FILE is not enough on its own: a `.rmw-lock` that
    // is itself a SYMLINK to a directory without an owner file also has no owner
    // file, and excusing that would turn main's permanent "unsafe store artifact
    // path" refusal into an age-based removal of the link. So the excuse also
    // requires the lock itself to be either gone (the release we are modelling)
    // or a REAL directory that is not a link.
    //
    // A release + re-acquire between the reader's failure and this re-lstat
    // finds the next holder's owner file and throws here; readRmwOwner re-reads
    // from scratch before letting that surface.
    let ownerMissing = false;
    try { lstatSync(join(lock, "owner.tmp.json")); } catch (statError) {
      ownerMissing = (statError as NodeJS.ErrnoException).code === "ENOENT";
    }
    if (ownerMissing) {
      let lockOrdinary: boolean;
      try {
        const lockStat = lstatSync(lock);
        lockOrdinary = lockStat.isDirectory() && !lockStat.isSymbolicLink();
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        lockOrdinary = true; // the whole lock went away: exactly the release above
      }
      if (lockOrdinary) return undefined;
    }
    throw error;
  }
  if (text === null) return undefined;
  try {
    const parsed = JSON.parse(text) as Partial<RmwOwner>;
    if (typeof parsed.pid !== "number" || !Number.isInteger(parsed.pid) || parsed.pid < 1 || typeof parsed.host !== "string") return undefined;
    return {
      pid: parsed.pid,
      host: parsed.host,
      ...(typeof parsed.nonce === "string" ? { nonce: parsed.nonce } : {}),
      ...(typeof parsed.start === "string" ? { start: parsed.start } : {}),
      ...(typeof parsed.at === "string" ? { at: parsed.at } : {}),
    };
  } catch { return undefined; }
}

function rmwPidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** When the process now holding `pid` was created (wall-clock ms), or null. */
type StartedAtProbe = (pid: number) => number | null;

/** Longest a `.rmw-lock.reclaim` claim may sit before another contender clears
 *  it: the claimed section is a handful of syscalls. */
const RMW_CLAIM_STALE_MS = 10_000;

/** Is this `.rmw-lock` takeable? Same rule as before — a live same-host PID is
 *  authoritative, everything else falls back to age — with the PID-RECYCLING
 *  hole closed (issue #293): a restart can hand the contender the dead owner's
 *  exact pid and host, and the orphaned lock then blocks every write forever.
 *  The owner's recorded process-instance token settles that by string equality
 *  (core/procstart.ts); no clock is compared, because a lock's mtime and a start
 *  time come from different clocks and any skew would "prove" a live owner
 *  recycled. Where no token exists (macOS, Windows) a live pid is "unproven",
 *  and an AGED lock is still taken over once the OS proves the process now
 *  holding that pid was created after the lock's recorded `at` (issue #457) —
 *  the same `createdAfterLock` rule as the write lock. `startedAt` is
 *  memoized per acquisition by the caller, because the OS probe spawns.
 *  `readRmwOwner` stays FIRST: it throws on unsafe/hardlinked or oversized
 *  ownership metadata, and unsafe ownership never licenses removal. */
/** Tells one holder's lock directory from the next one's. */
function lockIdentity(lock: string): string {
  try { const { ino, mtimeMs } = lstatSync(lock); return `${ino}:${mtimeMs}`; } catch { return ""; }
}

/** Who has a lock and for how long, for the message of a save that gave up. */
function lockState(lock: string): string {
  try {
    const age = `${((Date.now() - lstatSync(lock).mtimeMs) / 1000).toFixed(1)} s old`;
    const owner = readRmwOwner(lock);
    return owner ? `by process ${owner.pid}${rmwPidAlive(owner.pid) ? "" : ", which has ended"}, ${age}` : `no owner named, ${age}`;
  } catch (error) { return (error as NodeJS.ErrnoException).code ?? "unreadable"; }
}

function rmwLockIsStale(lock: string, startedAt: StartedAtProbe): boolean {
  let stat: FileStat;
  try {
    stat = lstatSync(lock);
  } catch (statError) {
    if ((statError as NodeJS.ErrnoException).code === "ENOENT") return false; // already gone; nothing to take over
    throw statError;
  }
  const owner = readRmwOwner(lock);
  if (owner && owner.host === hostname()) {
    // One shared table with src/serve/writelock.ts (core/procstart.ts), and one
    // shared creation-time check for an "unproven" pid, so the two locks apply
    // the same rule; "age" means nothing was proven and the fallback below
    // governs, exactly as for a foreign host.
    const verdict = judgeSameHostOwner(owner, {
      alive: rmwPidAlive,
      self: selfStartToken(),
      tokenOf: startTokenOf,
      platform: process.platform,
      selfPid: process.pid,
      heldNonces: heldLockNonces,
    });
    if (verdict === "unproven") return Date.now() - stat.mtimeMs > 10_000 && createdAfterLock(owner, startedAt);
    if (verdict !== "age") return verdict === "stale";
  }
  return Date.now() - stat.mtimeMs > 10_000;
}

/**
 * Remove a stale `.rmw-lock` under an exclusive sibling claim, mirroring
 * `src/serve/writelock.ts` (issue #287). "judge stale → rm → mkdir" is not
 * atomic: two contenders can both judge the same corpse stale, the first
 * removes it and creates its own, and the second then removes that FRESH lock —
 * two holders, which is exactly the record-loss race this mutex exists to
 * prevent. The claim is a directory (invisible to git, like the commit lock in
 * src/extractors/git.ts) created with exclusive `mkdirSync`.
 *
 * INVARIANT: a stale lock's path can only be vacated by a claim holder (its
 * owner is dead and will never release), and only one contender holds the claim
 * at a time — so nothing can replace the lock between the re-judge and the `rm`.
 * A contender that judged stale a moment earlier re-judges under the claim, sees
 * the winner's fresh live lock, and removes nothing. Accepted residuals: (i) an
 * AGE-judged lock (foreign host, unprobeable owner, or unreadable owner
 * metadata) whose owner is actually alive and releases inside the re-judge→rm
 * window — the same class as the existing 10 s age steal;
 * (ii) two contenders racing to clear a STRANDED claim.
 * A claim's staleness is judged by ITS MTIME against OUR clock — the one clock
 * comparison left in the takeover path — and there is no claim-nonce file to
 * fall back on, so with filesystem/host clock skew beyond RMW_CLAIM_STALE_MS
 * every LIVE claim looks stranded and exclusion among three or more simultaneous
 * contenders degrades to the pre-fix race; without such skew it needs a stranded
 * claim section plus simultaneous removers — and "stranded" is NOT only a crash:
 * a STALL longer than RMW_CLAIM_STALE_MS between the re-judge and the `rm`
 * (SIGSTOP, a VM pause or live migration, a laptop sleep) does it too, and one
 * other contender is then enough — it clears the "stranded" claim, takes over and
 * publishes a LIVE lock, and the resumed claimer's `rm` removes that live lock;
 * the unconditional `rmdirSync(claim)` in the `finally` can likewise remove a
 * SUCCESSOR's claim. Same probability class as the age steal already accepted;
 * (iii) a stranded claim blocks any takeover for up to
 * RMW_CLAIM_STALE_MS, needing the same crash OR over-RMW_CLAIM_STALE_MS stall,
 * and a filesystem clock AHEAD of this host extends that block by the skew;
 * (iv) MIXED VERSIONS: a pre-fix `hunch` ignores `.reclaim`,
 * so the race persists until every writer on the store is upgraded. Returns true
 * when the path may now be free.
 */
function takeOverRmwLock(lock: string, startedAt: StartedAtProbe): boolean {
  const claim = `${lock}.reclaim`;
  try {
    mkdirSync(claim);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      // Mid-takeover elsewhere, or a claimer that crashed inside the section.
      // Clear only a provably stranded claim; either way do not take over this
      // round — the caller falls through to its deadline check and wait.
      try {
        if (Date.now() - lstatSync(claim).mtimeMs > RMW_CLAIM_STALE_MS) rmdirSync(claim);
      } catch { /* vanished, or another contender cleared it first */ }
    }
    return false;
  }
  try {
    if (!rmwLockIsStale(lock, startedAt)) return false; // re-judged from scratch under the claim
    rmSync(lock, { recursive: true, force: true });
    return true;
  } finally {
    try { rmdirSync(claim); } catch { /* best effort; a stranded claim is cleared by age */ }
  }
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

function pathIsWithin(path: string, parent: string): boolean {
  const rel = relative(parent, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Whether a path leads to `expected`, through no link. The system's own answer is one call; on Windows it may spell the
 *  path another way, so a no is looked at piece by piece. */
function isReally(path: string, expected: string): boolean {
  return realpathSync.native(path) === expected || realpathSync(path) === expected;
}

function unsafePath(path: string, reason: string): Error {
  return new Error(`[hunch] refusing unsafe JSON store path ${path}: ${reason}`);
}

function safeFileId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) && id !== "." && id !== "..";
}

/** Text of record files already read by this process. A hook daemon or MCP server opens a new
 *  store per event, and re-reading some hundred unchanged files took a third of an event's
 *  time. A file is trusted only while its identity is unchanged; the text is parsed and
 *  validated again on every load, so no caller can alter what another one sees. */
const recordTexts = new Map<string, { canonical: string; identity: string; text: string }>();
let recordTextChars = 0;
const MAX_RECORD_TEXT_CHARS = 8 * 1024 * 1024;
const MAX_KEPT_RECORD_CHARS = 1024 * 1024;
/** Two writes this close can share a timestamp, so a file this fresh is read again. */
const SETTLED_MS = 2_500;
const fileIdentity = (s: FileStat): string => `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
function forgetRecordText(file: string): void {
  recordTextChars -= recordTexts.get(file)?.text.length ?? 0;
  recordTexts.delete(file);
}
function keepRecordText(file: string, canonical: string, stat: FileStat, text: string): void {
  if (text.length > MAX_KEPT_RECORD_CHARS || Date.now() - Math.max(stat.mtimeMs, stat.ctimeMs) < SETTLED_MS) return;
  forgetRecordText(file);
  if (recordTextChars + text.length > MAX_RECORD_TEXT_CHARS) { recordTexts.clear(); recordTextChars = 0; }
  recordTexts.set(file, { canonical, identity: fileIdentity(stat), text });
  recordTextChars += text.length;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").slice(0, 160);
const problem = (e: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> }): string => {
  const [first] = e.issues;
  return first ? oneLine(`${first.path.map(String).join(".") || "record"}: ${first.message}`) : "not a record";
};
/** Kinds that hold someone's words. The others are read out of code, or are named by a hash of what they say. */
const WORDS: ReadonlySet<EntityKind> = new Set<EntityKind>(["components", "decisions", "bugs", "constraints", "runbooks", "findings", "thoughts", "tasks"]);

export class JsonStore {
  private _warnedForward = false;
  /** Memoized validated records per kind. loadAll() is on every read-path method
   *  (why/checkConstraints/fragility/assembleContext…), each of which previously
   *  re-read the directory and re-ran Zod over every record. Cache keyed by the
   *  kind dir's mtime: every write goes through writeFileAtomic (temp + rename) or
   *  rmSync, both of which bump the dir mtime — so an OUT-OF-BAND write by another
   *  process self-invalidates on the next read. In-process writes also invalidate
   *  explicitly (exact, independent of mtime granularity). */
  private cache = new Map<EntityKind, { mtimeMs: number; kept: string; data: readonly unknown[]; files: number }>();
  /** File names the last loadAll of a kind skipped as corrupt or invalid, and why. */
  private skippedNames = new Map<EntityKind, Map<string, string>>();

  private readonly lexicalRoot: string;
  private readonly canonicalRoot: string;
  private readonly lexicalHunch: string;
  /** Throws to refuse a record write of a kind (the memory policy's public-store guard).
   *  Deletes are never guarded: removing a record is the migration direction. */
  private writeGuard?: (kind: EntityKind) => void;

  /** `lockOpts.startedAt` is an INTERNAL TEST SEAM, not API: it replaces the OS
   *  creation-time probe of the `.rmw-lock` "unproven" rule so the suite can
   *  drive it on linux, where the real probe reports nothing. Callers outside
   *  this repo must leave it unset — `processStartedAt` is the only sound probe. */
  constructor(private readonly paths: HunchPaths, private readonly lockOpts: { startedAt?: StartedAtProbe } = {}) {
    this.lexicalRoot = resolve(paths.root);
    this.canonicalRoot = realpathSync(this.lexicalRoot);
    this.lexicalHunch = resolve(paths.hunch);
    const hunchRelative = relative(this.lexicalRoot, this.lexicalHunch);
    if (!hunchRelative || !pathIsWithin(this.lexicalHunch, this.lexicalRoot)) {
      throw unsafePath(paths.hunch, "the Hunch directory is not a child of its declared store root");
    }
  }

  private kept: KeptRecords | null = null;
  /** Copies of the records made in this clone (store/keptRecords.ts): what Git took off the
   *  checkout along with somebody else's change is still read from them. Public store only. */
  attachKept(kept: KeptRecords | null): void {
    this.kept = kept;
  }

  /** Validated records from the copies, migrated from the version each was written in. */
  private fromKept<K extends EntityKind>(kind: K, entries: readonly KeptEntry[]): EntityFor[K][] {
    return entries.flatMap((e) => {
      try {
        const raw = this.migrate(kind, JSON.parse(e.text), e.version);
        const r = SCHEMAS[kind].safeParse(raw);
        return r.success && `${kind}/${(r.data as { id: string }).id}.json` === e.path ? [withUnknown(kind, r.data as EntityFor[K], raw)] : [];
      } catch { return []; }
    });
  }

  /** Copies of records whose file isn't here, whether or not they belong to this checkout. */
  keptElsewhere<K extends EntityKind>(kind: K): EntityFor[K][] {
    return this.kept ? this.fromKept(kind, this.kept.all().filter((e) => e.path.startsWith(`${kind}/`) && !existsSync(join(this.paths.hunch, e.path)))) : [];
  }

  /** Follow what Git brought to the branch each copy belongs to. */
  refreshKept(): void {
    this.kept?.refresh(this.schemaVersion());
  }

  /** Write back the files of these records (`<kind>/<id>.json`); returns those written. */
  restoreKept(paths: readonly string[]): string[] {
    const out: string[] = [];
    for (const [path, entry] of this.kept?.here() ?? []) {
      if (!paths.includes(path)) continue;
      const kind = path.split("/")[0] as EntityKind;
      const [record] = this.fromKept(kind, [entry]);
      if (!record) continue;
      try {
        // Byte for byte: another branch may carry the same file, and a difference would conflict.
        if (entry.version === this.schemaVersion()) {
          this.writeGuard?.(kind);
          if (!this.writeContainedFile(this.safeKindDirectory(kind, true)!, join(this.paths.hunch, path), entry.text, this.maxBytes(kind), true)) continue;
          this.invalidate(kind);
        } else if (!this.create(kind, record, { asIs: true })) continue;
        out.push(path);
      } catch { /* it is still told from the copy */ }
    }
    return out;
  }

  /** Take a record Git still has as if it had been made here. False when this clone already has
   *  another wording of it, or it can't be told. */
  adoptKept(entry: KeptEntry): boolean {
    const kind = entry.path.split("/")[0] as EntityKind;
    if (!this.kept || !this.fromKept(kind, [entry]).length || !this.kept.adopt(entry)) return false;
    this.invalidate(kind);
    return this.kept.here().has(entry.path);
  }

  /** The copies this checkout reads for want of a file. */
  keptHere(): ReadonlyMap<string, KeptEntry> {
    return this.kept?.here() ?? new Map();
  }

  setWriteGuard(guard: ((kind: EntityKind) => void) | undefined): void {
    this.writeGuard = guard;
  }

  private lstatOrMissing(path: string): FileStat | null {
    try {
      return lstatSync(path);
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  private expectedCanonical(path: string): string {
    const lexical = resolve(path);
    if (!pathIsWithin(lexical, this.lexicalRoot)) {
      throw unsafePath(path, "path escapes the declared store root");
    }
    return resolve(this.canonicalRoot, relative(this.lexicalRoot, lexical));
  }

  /** Require an ordinary, canonically-contained directory. Creation is one
   * component at a time after its parent has been validated; recursive mkdir
   * would otherwise traverse a malicious pre-existing symlink. */
  private safeDirectory(path: string, create: boolean): SafeDirectory | null {
    const lexical = resolve(path);
    const expected = this.expectedCanonical(lexical);
    let stat = this.lstatOrMissing(lexical);
    if (!stat) {
      if (!create) return null;
      mkdirSync(lexical);
      stat = lstatSync(lexical);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw unsafePath(lexical, "expected an ordinary directory (symlinks are not followed)");
    }
    const canonical = realpathSync(lexical);
    if (canonical !== expected || !pathIsWithin(canonical, this.canonicalRoot)) {
      throw unsafePath(lexical, "canonical directory escapes its declared store root");
    }
    return { lexical, canonical, stat };
  }

  private safeHunchDirectory(create: boolean): SafeDirectory | null {
    const current = this.safeDirectory(this.lexicalHunch, false);
    if (current || !create) return current;
    // The declared root was canonicalized in the constructor and the Hunch dir
    // is its direct child for both public and private-overlay path builders.
    const parent = resolve(this.lexicalHunch, "..");
    if (parent !== this.lexicalRoot) {
      throw unsafePath(this.lexicalHunch, "the Hunch directory is not directly beneath its store root");
    }
    return this.safeDirectory(this.lexicalHunch, true);
  }

  private assertKind(kind: EntityKind): void {
    if (!(ENTITY_KINDS as readonly string[]).includes(kind)) {
      throw new Error(`[hunch] unknown JSON entity kind: ${String(kind)}`);
    }
  }

  private safeKindDirectory(kind: EntityKind, create: boolean): SafeDirectory | null {
    this.assertKind(kind);
    const hunch = this.safeHunchDirectory(create);
    if (!hunch) return null;
    const lexical = resolve(this.paths.dir(kind));
    if (resolve(lexical, "..") !== this.lexicalHunch || lexical !== resolve(this.lexicalHunch, kind)) {
      throw unsafePath(lexical, `kind directory ${kind} is not directly beneath the Hunch directory`);
    }
    return this.safeDirectory(lexical, create);
  }

  private maxBytes(kind: EntityKind): number {
    return SINGLE_FILE[kind] ? MAX_JSON_INDEX_BYTES : MAX_JSON_RECORD_BYTES;
  }

  /** Whether `id` can be written or deleted by id for `kind`. A per-record kind needs
   *  an id that can name a file (`<id>.json`); the loader still keeps a record whose id
   *  cannot, from a misnamed file, so a caller checks first instead of catching the
   *  refusal. Single-file kinds hold ids inside one index, so any id is safe there. */
  isSafeRecordId(kind: EntityKind, id: string): boolean {
    return this.isSingleFileKind(kind) || safeFileId(id);
  }

  /** Whether `kind` keeps every record in one index file instead of a file per record. */
  isSingleFileKind(kind: EntityKind): boolean {
    return !!SINGLE_FILE[kind];
  }

  private assertSafeRecordId(id: string): void {
    // Entity schemas intentionally accept free-form IDs for backwards
    // compatibility. The storage boundary must still reject path syntax.
    if (!safeFileId(id)) {
      throw new Error(`[hunch] refusing unsafe JSON record id: ${JSON.stringify(id)}`);
    }
  }

  private assertFileBelongsTo(directory: SafeDirectory, file: string): string {
    // The usual case, a plain name right in the folder, for every record of every load.
    if (file.startsWith(directory.lexical + sep) && /^[\w-][\w.-]*$/.test(file.slice(directory.lexical.length + 1))) return file;
    const lexical = resolve(file);
    const rel = relative(directory.lexical, lexical);
    if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) || rel.includes(sep)) {
      throw unsafePath(file, "record path is not a direct child of its kind directory");
    }
    return lexical;
  }

  private validateExistingFile(
    directory: SafeDirectory,
    file: string,
    maxBytes: number,
  ): FileStat | null {
    const lexical = this.assertFileBelongsTo(directory, file);
    let stat = this.lstatOrMissing(lexical);
    if (!stat) return null;
    // create() publishes by hard link, so a fresh record sits at nlink=2 until its
    // writer unlinks the temp. Wait that out instead of skipping a healthy record
    // as corrupt. Only a recent link can be mid-publish; an older one has lasted and
    // is refused at once. Links age while a load waits, so its total wait stays bounded.
    for (
      let tries = 0;
      stat.isFile() && stat.nlink !== 1 && tries < LINK_SETTLE_WAITS
        && Math.abs(Date.now() - stat.ctimeMs) < LINK_SETTLE_WINDOW_MS;
      tries++
    ) {
      Atomics.wait(RMW_LOCK_WAITER, 0, 0, 25);
      stat = this.lstatOrMissing(lexical);
      if (!stat) return null;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw unsafePath(lexical, "expected an ordinary file (symlinks and special files are not followed)");
    }
    if (stat.nlink !== 1) {
      throw unsafePath(lexical, "hard-linked records are not accepted");
    }
    if (stat.size > maxBytes) {
      throw new Error(`[hunch] refusing oversized JSON file ${lexical}: ${stat.size} bytes exceeds ${maxBytes}`);
    }
    if (!isReally(lexical, resolve(directory.canonical, relative(directory.lexical, lexical)))) {
      throw unsafePath(lexical, "canonical record path escapes its kind directory");
    }
    return stat;
  }

  /** Read through the exact descriptor whose type, identity, containment, and
   * finite size were checked. Returning null means the file is absent. */
  private readContainedFile(directory: SafeDirectory, file: string, maxBytes: number): string | null {
    const lexical = this.assertFileBelongsTo(directory, file);
    const known = recordTexts.get(lexical);
    if (known) {
      // The same regular, singly-linked file as when it was read through every check below:
      // `directory` was validated for this load, so a direct child of it cannot have moved.
      const now = this.lstatOrMissing(lexical);
      if (now?.isFile() && now.nlink === 1 && now.size <= maxBytes && known.canonical === directory.canonical && known.identity === fileIdentity(now)) return known.text;
      forgetRecordText(lexical);
    }
    return this.withContainedFile(directory, lexical, maxBytes, (descriptor, opened) => {
      // Read only the byte count that passed fstat. Reading the descriptor to
      // EOF would let an in-place grow race turn a bounded check into an
      // unbounded allocation.
      const bytes = Buffer.allocUnsafe(opened.size);
      let offset = 0;
      while (offset < bytes.length) {
        const read = readSync(descriptor, bytes, offset, bytes.length - offset, offset);
        if (read === 0) break;
        offset += read;
      }
      const text = withoutBom(bytes.subarray(0, offset).toString("utf8"));
      const read = fstatSync(descriptor);
      if (offset === bytes.length && fileIdentity(read) === fileIdentity(opened)) keepRecordText(lexical, directory.canonical, read, text);
      return text;
    });
  }

  /** Open a file whose type, identity, containment and size pass every check, and hand its
   *  descriptor to `fn`. Null when the file is absent. */
  private withContainedFile<T>(directory: SafeDirectory, lexical: string, maxBytes: number, fn: (descriptor: number, opened: FileStat) => T): T | null {
    const before = this.validateExistingFile(directory, lexical, maxBytes);
    if (!before) return null;
    let descriptor: number | undefined;
    try {
      descriptor = openSync(lexical, constants.O_RDONLY | constants.O_NOFOLLOW);
      const opened = fstatSync(descriptor);
      const after = lstatSync(lexical);
      if (!opened.isFile() || !after.isFile() || after.isSymbolicLink()
        || opened.nlink !== 1 || after.nlink !== 1
        || opened.size > maxBytes
        || opened.dev !== before.dev || opened.ino !== before.ino
        || after.dev !== opened.dev || after.ino !== opened.ino
        || !isReally(lexical, resolve(directory.canonical, relative(directory.lexical, lexical)))) {
        throw unsafePath(lexical, "record changed identity or containment while it was opened");
      }
      return fn(descriptor, opened);
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }

  /** Hand every raw record of an index file to `each`, reading piece by piece. Records are
   *  split where the canonical layout ends one (a JSON string holds no raw newline, so the
   *  line cannot occur inside one). Returns "absent", or "other" when the file is laid out
   *  differently or does not parse: the caller then reads it whole, and must discard what
   *  `each` already got. */
  private eachRawIndexRecord(directory: SafeDirectory, file: string, maxBytes: number, each: (raw: unknown) => void): "read" | "absent" | "other" {
    const lexical = this.assertFileBelongsTo(directory, file);
    const boundary = Buffer.from("\n  },\n");
    const result = this.withContainedFile(directory, lexical, maxBytes, (descriptor, opened): "read" | "other" => {
      let rest: Buffer = Buffer.alloc(0);
      let offset = 0;
      let first = true;
      while (offset < opened.size) {
        const chunk = Buffer.allocUnsafe(Math.min(INDEX_READ_BYTES, opened.size - offset));
        const read = readSync(descriptor, chunk, 0, chunk.length, offset);
        if (read === 0) return "other";
        offset += read;
        rest = Buffer.concat([rest, chunk.subarray(0, read)]);
        if (first && !rest.subarray(0, 4).equals(Buffer.from("[\n  "))) return "other";
        const last = offset >= opened.size;
        const end = last ? rest.length : rest.lastIndexOf(boundary) + boundary.length - 2;
        if (!last && end < boundary.length) continue;
        let part: unknown;
        try { part = JSON.parse(`${first ? "" : "["}${rest.toString("utf8", 0, end)}${last ? "" : "]"}`); } catch { return "other"; }
        if (!Array.isArray(part)) return "other";
        for (const raw of part) each(raw);
        first = false;
        rest = Buffer.from(rest.subarray(end + (last ? 0 : 1)));
      }
      return first ? "other" : "read";
    });
    return result ?? "absent";
  }

  /** Returns false only for createOnly, when the file already exists and was left alone. */
  private writeContainedFile(directory: SafeDirectory, file: string, data: string, maxBytes: number, createOnly = false): boolean {
    const lexical = this.assertFileBelongsTo(directory, file);
    const bytes = Buffer.byteLength(data);
    if (bytes > maxBytes) {
      throw new Error(`[hunch] refusing oversized JSON write ${lexical}: ${bytes} bytes exceeds ${maxBytes}`);
    }
    return this.publishContainedFile(directory, lexical, data, maxBytes, createOnly);
  }

  /** Write one index file (`encode(records)`, piece by piece). */
  private writeIndexFile(directory: SafeDirectory, file: string, records: readonly unknown[], maxBytes: number, valid: (record: unknown) => unknown = (r) => r): void {
    const lexical = this.assertFileBelongsTo(directory, file);
    this.publishContainedFile(directory, lexical, encodeParts(records, lexical, maxBytes, valid), maxBytes, false);
  }

  private publishContainedFile(directory: SafeDirectory, lexical: string, data: string | Iterable<string>, maxBytes: number, createOnly: boolean): boolean {
    // Refuse an existing symlink/hardlink/special file rather than relying on
    // rename semantics that differ across platforms.
    this.validateExistingFile(directory, lexical, maxBytes);
    if (!createOnly) writeFileAtomic(lexical, data);
    else if (!writeFileAtomicIfAbsent(lexical, data as string)) return false;
    this.validateExistingFile(directory, lexical, maxBytes);
    // Detect a kind-dir replacement around the atomic rename before reporting
    // success. (Node has no portable openat/renameat API; this closes the static
    // committed-symlink attack and detects the common concurrent replacement.)
    this.safeDirectory(directory.lexical, false);
    return true;
  }

  private removeContainedFile(directory: SafeDirectory, file: string, maxBytes: number): boolean {
    const lexical = this.assertFileBelongsTo(directory, file);
    if (!this.validateExistingFile(directory, lexical, maxBytes)) return false;
    admitMemoryWrite(lexical);
    rmSync(lexical);
    noteFileWrite(lexical);
    this.safeDirectory(directory.lexical, false);
    return true;
  }

  private jsonFileNames(kind: EntityKind): string[] {
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return [];
    const names: string[] = [];
    let entries = 0;
    const handle = opendirSync(directory.lexical);
    try {
      for (;;) {
        const entry = handle.readSync();
        if (!entry) break;
        entries++;
        if (entries > MAX_JSON_DIRECTORY_ENTRIES_PER_KIND) {
          throw new Error(`[hunch] refusing JSON kind ${kind}: more than ${MAX_JSON_DIRECTORY_ENTRIES_PER_KIND} directory entries`);
        }
        if (!entry.name.endsWith(".json")) continue;
        names.push(entry.name);
      }
    } finally {
      handle.closeSync();
    }
    this.safeDirectory(directory.lexical, false);
    return names.sort();
  }

  /** Drop memoized loadAll results. Writes through this store invalidate the
   *  affected kind automatically; call this for OUT-OF-BAND changes to .hunch/
   *  JSON (e.g. the long-lived MCP server reacting to a file-watch, or after an
   *  external `hunch migrate`). */
  clearCache(kind?: EntityKind): void {
    if (kind) this.cache.delete(kind);
    else this.cache.clear();
  }

  /** Cheap revision marker for the JSON source tree. Hunch writes records with
   *  temp-file + rename, so every supported add/update/delete bumps the containing
   *  kind directory's metadata. Include the manifest separately because a schema
   *  migration can change how otherwise-identical record bytes are interpreted.
   *  This lets long-lived readers notice another process without hashing or
   *  reparsing the complete graph on every request. */
  changeStamp(): string {
    const hunch = this.safeHunchDirectory(false);
    const manifestStamp = (): string => {
      if (!hunch) return "missing";
      const stat = this.validateExistingFile(hunch, this.paths.manifest, MAX_JSON_MANIFEST_BYTES);
      if (!stat) return "missing";
      return `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
    };
    const kept = this.kept?.stamp() ?? "";
    return [
      ...(kept ? [`kept:${kept}`] : []),
      `manifest:${manifestStamp()}`,
      ...ENTITY_KINDS.map((kind) => {
        const directory = this.safeKindDirectory(kind, false);
        return `${kind}:${directory ? `${directory.stat.mtimeMs}:${directory.stat.ctimeMs}:${directory.stat.size}` : "missing"}`;
      }),
    ].join("|");
  }

  /** One marker per kind: its directory's own metadata plus every record file's size and time,
   *  so a record edited in place (by hand, or by another tool) is noticed too. Stats only, no
   *  reads. Task files are left out: the directory covers them and each finished turn adds one. */
  kindStamp(kind: EntityKind): string {
    const directory = this.safeKindDirectory(kind, false);
    const kept = this.kept?.stamp(kind) ?? "";
    if (!directory) return kept || "missing";
    const hash = createHash("sha256").update(kept).update(`${directory.stat.mtimeMs}:${directory.stat.ctimeMs}:${directory.stat.size}\n`);
    if (kind !== "tasks") {
      for (const name of readdirSync(directory.canonical).filter((n) => n.endsWith(".json")).sort()) {
        const stat = lstatSync(join(directory.canonical, name), { throwIfNoEntry: false });
        hash.update(`${name}:${stat?.mtimeMs}:${stat?.ctimeMs}:${stat?.size}\n`);
      }
    }
    return hash.digest("hex").slice(0, 16);
  }

  private invalidate(kind: EntityKind): void {
    this.cache.delete(kind);
  }

  /** Create .hunch/<kind>/ directories. Stamp the manifest at the CURRENT version
   *  only when scaffolding a FRESH .hunch/ (so `hunch index`/`sync` on a brand-new
   *  repo records the version too, not just `init`). A pre-existing .hunch/ without
   *  a manifest is LEGACY — left unstamped so it defaults to the baseline and
   *  `hunch migrate` upgrades it. */
  ensureDirs(): void {
    const fresh = !this.safeHunchDirectory(false);
    const hunch = this.safeHunchDirectory(true)!;

    // Preflight every existing kind before creating anything else. An unsafe
    // committed kind symlink therefore fails init without partially scaffolding.
    for (const kind of ENTITY_KINDS) this.safeKindDirectory(kind, false);
    for (const kind of ENTITY_KINDS) this.safeKindDirectory(kind, true);

    const manifest = this.validateExistingFile(hunch, this.paths.manifest, MAX_JSON_MANIFEST_BYTES);
    if (fresh && !manifest) {
      this.writeContainedFile(
        hunch,
        this.paths.manifest,
        JSON.stringify({ schema_version: SCHEMA_VERSION }, null, 2) + "\n",
        MAX_JSON_MANIFEST_BYTES,
      );
    }
  }

  /** The on-disk schema version (from the manifest), read FRESH each call so a
   *  long-lived process (the MCP server) reflects an out-of-band `hunch migrate`. */
  schemaVersion(): number {
    const hunch = this.safeHunchDirectory(false);
    let v = BASELINE_VERSION;
    if (hunch) {
      const text = this.readContainedFile(hunch, this.paths.manifest, MAX_JSON_MANIFEST_BYTES);
      if (text !== null) {
        try {
          const manifest = JSON.parse(text) as { schema_version?: unknown };
          if (typeof manifest.schema_version === "number" && Number.isInteger(manifest.schema_version)) {
            v = manifest.schema_version;
          }
        } catch { /* corrupt manifests intentionally retain baseline semantics */ }
      }
    }
    if (v > SCHEMA_VERSION && !this._warnedForward) {
      this._warnedForward = true;
      console.warn(
        `[hunch] .hunch/ was written by a newer schema (v${v} > v${SCHEMA_VERSION}); ` +
          `records may not load correctly — upgrade hunch.`,
      );
    }
    return v;
  }

  /** Migrate one raw record UP to the current schema before validation, so a
   *  schema bump never makes the loader silently skip (drop) old records. The
   *  on-disk `version` is read ONCE per load (not per record) by the caller. */
  private migrate(kind: EntityKind, raw: unknown, version: number): unknown {
    return migrateRaw(kind, raw, version);
  }

  private fileFor(kind: EntityKind, id: string): string {
    const single = SINGLE_FILE[kind];
    if (single) return join(this.paths.dir(kind), single);
    this.assertSafeRecordId(id);
    return join(this.paths.dir(kind), `${id}.json`);
  }

  /** Load every record of a kind, validated against its schema. Memoized — the
   *  returned array is shared and MUST be treated read-only (every caller already
   *  derives via filter/map/sort, which copy). Invalidated on write. */
  loadAll<K extends EntityKind>(kind: K): EntityFor[K][] {
    const directory = this.safeKindDirectory(kind, false);
    const mtimeMs = directory?.stat.mtimeMs ?? 0;
    const hit = this.cache.get(kind);
    const kept = this.kept?.stamp(kind) ?? "";
    if (hit && hit.mtimeMs === mtimeMs && hit.kept === kept) return hit.data as EntityFor[K][];
    const data = this.readAllFromDisk(kind);
    const files = data.length;
    if (kept) data.push(...this.fromKept(kind, this.kept!.records(kind)));
    this.cache.set(kind, { mtimeMs, kept, data, files });
    return data;
  }

  /** loadAll without the copies that have no file in this checkout (store/keptRecords.ts). For
   *  what is written into a committed file: another worktree's uncommitted record is told to
   *  assistants here, but it isn't this branch's to publish (#783). `waiting`: with the copies the
   *  next commit of this branch carries. Read-only, like loadAll. */
  loadFiles<K extends EntityKind>(kind: K, waiting = false): EntityFor[K][] {
    const all = this.loadAll(kind);
    const files = all.slice(0, this.cache.get(kind)?.files);
    return waiting && this.kept && files.length < all.length ? [...files, ...this.fromKept(kind, this.kept.ofThisBranch(kind))] : files;
  }

  /** The files loadAll(kind) skipped as corrupt or invalid (stray copies and merge
   *  tombstones lose no record, so they are not listed), as `<kind>/<name>`. */
  unreadableRecordFiles(kind: EntityKind): string[] {
    this.loadAll(kind);
    return this.skippedRecordFiles(kind).map((f) => f.name);
  }

  /** The same with the reason each was skipped for. */
  skippedRecordFiles(kind: EntityKind): Array<{ name: string; why: string }> {
    this.loadAll(kind);
    return [...(this.skippedNames.get(kind) ?? [])].map(([name, why]) => ({ name: `${kind}/${name}`, why }));
  }

  /** Whether this text would load as a record of the kind. */
  loads(kind: EntityKind, text: string): boolean {
    try { return SCHEMAS[kind].safeParse(this.migrate(kind, JSON.parse(withoutBom(text)), this.schemaVersion())).success; } catch { return false; }
  }

  /** Whether an index kind's file is large enough that holding all its records at once is worth
   *  avoiding. Below that, `loadAll` is as cheap and keeps them for the next reader. */
  isLargeIndex(kind: EntityKind): boolean {
    const single = SINGLE_FILE[kind];
    const directory = single ? this.safeKindDirectory(kind, false) : null;
    return !!directory && !this.cache.has(kind) && (this.lstatOrMissing(join(directory.lexical, single!))?.size ?? 0) > INDEX_READ_BYTES;
  }

  /** Hand every valid record of an index kind (symbols, edges, ...) to `each` without keeping
   *  them, for work over a graph too large to hold twice. `restart` means: forget what `each`
   *  got so far, the file is being read again. */
  visitIndex<K extends EntityKind>(kind: K, each: (record: EntityFor[K]) => void, restart: () => void): void {
    const single = SINGLE_FILE[kind];
    if (!single) throw new Error(`[hunch] visitIndex is for index kinds, not ${kind}`);
    const directory = this.safeKindDirectory(kind, false);
    const cached = this.cache.get(kind);
    if (cached && cached.mtimeMs === (directory?.stat.mtimeMs ?? 0)) {
      for (const record of cached.data) each(record as EntityFor[K]);
      return;
    }
    const skippedNames = new Map<string, string>();
    this.skippedNames.set(kind, skippedNames);
    if (directory) this.readIndex(kind, directory, single, skippedNames, each, restart);
  }

  /** The records of a kind that hold `text` somewhere, and maybe others: for one file's symbols in an index
   *  too large to load for them. */
  loadNaming<K extends EntityKind>(kind: K, text: string): EntityFor[K][] {
    if (!this.isLargeIndex(kind)) return this.loadAll(kind);
    const directory = this.safeKindDirectory(kind, false)!, file = join(directory.lexical, SINGLE_FILE[kind]!), found: EntityFor[K][] = [];
    const key = `${kind}\0${text}`, had = this.naming.get(key);
    if (had && had.mtimeMs === directory.stat.mtimeMs) return had.data as EntityFor[K][];
    let raws: unknown[] | null = null;
    try { raws = this.rawRecordsNaming(directory, file, this.maxBytes(kind), JSON.stringify(text).slice(1, -1)); } catch { /* read as a whole, which says what is wrong */ }
    if (!raws) return this.loadAll(kind);
    const version = this.schemaVersion();
    for (const stored of raws) {
      const raw = this.migrate(kind, stored, version), r = SCHEMAS[kind].safeParse(raw);
      if (!r.success) return this.loadAll(kind);
      found.push(withUnknown(kind, r.data as EntityFor[K], raw));
    }
    this.naming.set(key, { mtimeMs: directory.stat.mtimeMs, data: found });
    return found;
  }
  private readonly naming = new Map<string, { mtimeMs: number; data: unknown[] }>();

  /** The records of an index file as Hunch writes it that hold these characters. Null when it is laid out otherwise. */
  private rawRecordsNaming(directory: SafeDirectory, file: string, maxBytes: number, text: string): unknown[] | null {
    const needle = Buffer.from(text), start = Buffer.from("\n  {\n"), end = Buffer.from("\n  }");
    return this.withContainedFile(directory, this.assertFileBelongsTo(directory, file), maxBytes, (descriptor, opened) => {
      const bytes = Buffer.allocUnsafe(opened.size), out: unknown[] = [];
      for (let at = 0; at < bytes.length;) { const read = readSync(descriptor, bytes, at, bytes.length - at, at); if (read === 0) return null; at += read; }
      if (!bytes.subarray(0, 6).equals(Buffer.from("[\n  {\n")) || !/\n {2}\}\n\]\s*$/.test(bytes.toString("latin1", bytes.length - 16))) return null;
      for (let at = bytes.indexOf(needle); at >= 0;) {
        const from = bytes.lastIndexOf(start, at), to = bytes.indexOf(end, at);
        if (from < 0 || to < 0) return null;
        out.push(JSON.parse(bytes.toString("utf8", from, to + end.length)));
        at = bytes.indexOf(needle, to);
      }
      return out;
    });
  }

  private readIndex<K extends EntityKind>(kind: K, directory: SafeDirectory, single: string, skippedNames: Map<string, string>, each: (record: EntityFor[K]) => void, restart: () => void): void {
    const schema = SCHEMAS[kind];
    const version = this.schemaVersion(); // read the manifest ONCE per load, not per record
    const file = join(directory.lexical, single);
    const take = (stored: unknown): void => {
      const raw = this.migrate(kind, stored, version);
      const r = schema.safeParse(raw);
      if (r.success) each(withUnknown(kind, r.data as EntityFor[K], raw));
      else {
        skippedNames.set(single, problem(r.error));
        console.warn(`[hunch] skipping invalid ${kind} record: ${r.error.issues[0]?.message}`);
      }
    };
    let arr: unknown;
    let raised: { error: unknown } | null = null; // by `each` or a migration: not a damaged file
    try {
      if ((this.lstatOrMissing(file)?.size ?? 0) > INDEX_READ_BYTES) {
        if (this.eachRawIndexRecord(directory, file, this.maxBytes(kind), (raw) => {
          try { take(raw); } catch (error) { raised = { error }; throw error; }
        }) !== "other") return;
        restart();
        skippedNames.clear();
      }
      const text = this.readContainedFile(directory, file, this.maxBytes(kind));
      if (text === null) return;
      arr = JSON.parse(text);
    } catch (e) {
      if (raised) throw e;
      restart();
      skippedNames.set(single, oneLine((e as Error).message));
      console.warn(`[hunch] skipping corrupt ${kind}/${single}: ${(e as Error).message}`);
      return;
    }
    for (const raw of Array.isArray(arr) ? arr : []) take(raw);
  }

  /** Uncached disk read + validate. Invalid records are skipped with a warning
   *  rather than crashing the whole load. */
  private readAllFromDisk<K extends EntityKind>(kind: K): EntityFor[K][] {
    const skippedNames = new Map<string, string>();
    this.skippedNames.set(kind, skippedNames);
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return [];
    const schema = SCHEMAS[kind];
    const out: EntityFor[K][] = [];
    const version = this.schemaVersion(); // read the manifest ONCE per load, not per record
    const single = SINGLE_FILE[kind];
    if (single) {
      this.readIndex(kind, directory, single, skippedNames, (record) => out.push(record), () => { out.length = 0; });
      return out;
    }
    // The canonical home of a record is `<id>.json` (see fileFor). A leftover
    // COPY — `dec_x_BASE_1234.json` from an aborted mergetool, `dec_x.orig.json`,
    // a cloud-sync `dec_x (1).json` — would otherwise yield a second record with
    // the same id and blow up the SQLite rebuild on a duplicate primary key
    // (issue #291). A misnamed file whose canonical name is ABSENT is the
    // record's only home, so it is kept (con_947c578b2c: never silently drop).
    // Names are sorted, so which stray wins in that case is deterministic.
    const names = this.jsonFileNames(kind);
    const present = new Set(names);
    const seenMisnamed = new Set<string>();
    for (const name of names) {
      let raw: unknown;
      try {
        const text = this.readContainedFile(directory, join(directory.lexical, name), this.maxBytes(kind));
        if (text === null) continue;
        // A 0-byte per-record file is a merge-driver TOMBSTONE, not a record:
        // git cannot delete through a merge driver, so "both sides deleted" is
        // materialized as an empty %A (issue #37). Human-approved refinement of
        // con_947c578b2c's boundary (2026-08-04): an empty file holds no record
        // to migrate or drop, and Hunch's own atomic writes (con_902759b3dc)
        // never produce one — emptiness is unambiguous, so no warning.
        if (text.trim() === "") continue;
        raw = JSON.parse(text);
      } catch (e) {
        skippedNames.set(name, oneLine((e as Error).message));
        console.warn(`[hunch] skipping corrupt ${kind}/${name}: ${(e as Error).message}`);
        continue;
      }
      raw = this.migrate(kind, raw, version);
      const r = schema.safeParse(raw);
      if (!r.success) {
        skippedNames.set(name, problem(r.error));
        console.warn(`[hunch] skipping invalid ${kind}/${name}: ${r.error.issues[0]?.message}`);
        continue;
      }
      const id = (r.data as { id?: unknown }).id;
      if (typeof id === "string" && `${id}.json` !== name) {
        if (present.has(`${id}.json`) || seenMisnamed.has(id)) {
          console.warn(`[hunch] skipping stray copy ${kind}/${name}: its record id ${id} belongs in ${id}.json`);
          continue;
        }
        console.warn(`[hunch] ${kind}/${name} holds record ${id}; expected file name ${id}.json`);
        seenMisnamed.add(id);
      }
      if (kind === "findings" && isOwnMeasurement(r.data)) continue;
      out.push(withUnknown(kind, r.data as EntityFor[K], raw));
    }
    return out;
  }

  /** Run `fn` while no other process does the same for `kind`: for a check that must still hold
   *  when the record it allows is written. */
  exclusively<T>(kind: EntityKind, fn: () => T): T {
    return this.withSingleFileLock(kind, this.safeKindDirectory(kind, true)!, () => {
      this.invalidate(kind);
      return fn();
    });
  }

  /** Cross-process mutex for single-file index read-modify-write (issue #35).
   *  The long-lived MCP server and CLI hooks write the same `.hunch/` concurrently;
   *  two unsynchronized RMWs over index.json each read the same base array and the
   *  second rename silently erases the first's record. `mkdirSync` is the atomic
   *  acquire (EEXIST = held). A stale lock (killed process, or one whose pid was
   *  RECYCLED) is taken over behind an exclusive `.reclaim` claim — see
   *  `takeOverRmwLock`, because judging and removing are two steps and two
   *  contenders could otherwise both "win". Against a live contender we wait
   *  briefly and then refuse the write. Proceeding without the lock would
   *  reintroduce the record-loss race this mutex exists to prevent. */
  private withSingleFileLock<T>(kind: EntityKind, directory: SafeDirectory, fn: () => T): T {
    const lock = join(directory.lexical, ".rmw-lock");
    // Two seconds for one holder. Several short writers in a row each get their turn, up to a total.
    const giveUpAt = Date.now() + 15_000;
    let deadline = Date.now() + 2_000;
    let holder: string | undefined, judgeAt = 0;
    const nonce = randomBytes(8).toString("hex");
    // The creation-time probe spawns; ask it once per pid for this acquisition,
    // not on every poll nor again under the takeover claim (as writelock.ts).
    const createdAt = new Map<number, number | null>();
    const probe = this.lockOpts.startedAt ?? processStartedAt;
    const startedAt: StartedAtProbe = (pid) => {
      if (!createdAt.has(pid)) createdAt.set(pid, probe(pid));
      return createdAt.get(pid)!;
    };
    for (;;) {
      try {
        mkdirSync(lock);
        // Synchronously adjacent to the successful mkdir: from here on this nonce
        // is one WE hold, so our own later calls never read it as a predecessor's.
        heldLockNonces.add(nonce);
        // Record ownership inside the already-exclusive directory. A live local
        // writer may exceed the stale-age heuristic while serializing a large
        // index; its PID must prevent a second writer from taking over. The
        // process-instance token (when this platform has one) is what lets a
        // successor tell that PID apart from a recycled one; without one, `at`
        // lets it prove the pid's current process was created after this lock.
        try {
          const start = selfStartToken();
          writeFileAtomic(join(lock, "owner.tmp.json"), JSON.stringify({ pid: process.pid, host: hostname(), nonce, at: new Date().toISOString(), ...(start !== null ? { start } : {}) }));
        } catch (error) {
          try { rmSync(lock, { recursive: true, force: true }); } catch { /* report the ownership failure below */ }
          heldLockNonces.delete(nonce);
          throw new Error(`[hunch] could not record ownership for the ${kind} index lock: ${(error as Error).message}`, { cause: error });
        }
        break;
      } catch (error) {
        if (!lockIsTaken(error)) throw error;
        // Judging opens the owner's file, and on Windows an open file keeps the owner from releasing
        // its lock. So a holder is judged when it is first seen and then now and then.
        let held = lockIdentity(lock);
        if (held !== holder || Date.now() >= judgeAt) {
          if (rmwLockIsStale(lock, startedAt) && takeOverRmwLock(lock, startedAt)) continue;
          judgeAt = Date.now() + 200;
          held = lockIdentity(lock);
        }
        if (held !== holder) deadline = Math.min(Date.now() + 2_000, giveUpAt);
        holder = held;
        // The deadline is checked only AFTER an acquire has been attempted: with
        // the check at the top of the loop, a successful takeover could still be
        // followed immediately by a spurious timeout.
        if (Date.now() >= deadline) throw new Error(`[hunch] timed out acquiring the ${kind} index lock (still held: ${lock}, ${lockState(lock)})`, { cause: error });
        Atomics.wait(RMW_LOCK_WAITER, 0, 0, 25);
      }
    }
    try {
      return fn();
    } finally {
      // Only remove a lock that is still ours. If we were stolen from (age, or a
      // recycled-pid verdict) the directory now protects another writer, and
      // removing it would put two writers inside the mutex. A record we cannot
      // read, or one without a nonce, tells us nothing — remove it exactly as
      // main always did, so a failed ownership read can never strand the lock.
      try {
        let foreign = false;
        try {
          const current = readRmwOwner(lock);
          foreign = current?.nonce !== undefined && current.nonce !== nonce;
        } catch { /* unreadable ownership proves nothing: fall back to main's unconditional remove */ }
        if (!foreign) removeLockDir(lock);
      } catch { /* stale-takeover reclaims it */ } finally {
        heldLockNonces.delete(nonce);
      }
    }
  }

  /** A record carrying v4 data (draft status, run/session link, challenge) raises a v3
   *  manifest to v4, so an older build gets the "newer schema" signal instead of silently
   *  dropping a status it cannot parse. Only v3 -> v4: raising an older manifest would
   *  skip the v2/v3 migrations of its other records. The v4 migration only adds
   *  optional nullable fields, so the remaining unmigrated records still load. */
  private raiseManifestForV4(kind: EntityKind, record: unknown): void {
    if (kind !== "constraints" && kind !== "decisions") return;
    const r = record as { status?: unknown; source_session?: unknown; source_run?: unknown; challenge?: unknown };
    if (r.status !== "draft" && !r.source_session && !r.source_run && !r.challenge) return;
    if (SCHEMA_VERSION < 4 || this.schemaVersion() !== 3) return;
    const hunch = this.safeHunchDirectory(true)!;
    this.writeContainedFile(hunch, this.paths.manifest, JSON.stringify({ schema_version: 4 }, null, 2) + "\n", MAX_JSON_MANIFEST_BYTES);
  }

  /** A record on its way to disk, without the passwords and keys in it. A text the file already
   *  has stays as it is: saving a record again changes nothing nobody asked for. */
  private withoutSecrets<T extends { id: string }>(kind: EntityKind, record: T): T {
    if (!WORDS.has(kind)) return record;
    const found = new Set<string>();
    const clean = recordWithoutSecrets(record, found);
    if (!found.size) return record;
    let kept: Set<string> | undefined;
    try {
      this.assertSafeRecordId(record.id);
      const directory = this.safeKindDirectory(kind, false);
      const text = directory && this.readContainedFile(directory, this.fileFor(kind, record.id), this.maxBytes(kind));
      if (text) kept = textsOf(JSON.parse(text));
    } catch { /* nothing readable to keep */ }
    const left = kept ? new Set<string>() : found;
    const out = kept ? recordWithoutSecrets(record, left, kept) : clean;
    noteLeftOut(left);
    return out;
  }

  /** Write a single record (validated) to its JSON file / into the index array.
   *  `asIs`: a record that only changes place keeps every byte. */
  put<K extends EntityKind>(kind: K, record: EntityFor[K], opts: { asIs?: boolean } = {}): EntityFor[K] {
    this.writeGuard?.(kind);
    record = withSignoffMark(kind, record);
    const schema = SCHEMAS[kind];
    const parsed = schema.parse(record) as EntityFor[K] & { id: string };
    const validated = opts.asIs ? parsed : this.withoutSecrets(kind, parsed);
    this.raiseManifestForV4(kind, validated);
    const single = SINGLE_FILE[kind];
    if (!single) this.assertSafeRecordId(validated.id);
    const directory = this.safeKindDirectory(kind, true)!;
    if (single) {
      // Operate on the RAW array (NOT the validating loadAll) so updating one
      // record can't silently drop schema-invalid / future-schema siblings — the
      // same reason delete() reads raw. Keep the index sorted by id (stable diff,
      // and agrees with the merge driver so a re-index after a merge is a no-op).
      // Locked: the read-modify-write below is what issue #35 races.
      this.withSingleFileLock(kind, directory, () => {
        const f = this.fileFor(kind, validated.id);
        const all = this.readRawArray(kind, directory, f);
        const arr = all.filter((r) => (r as { id?: string })?.id !== validated.id);
        arr.push(forDisk(kind, validated, record, all.find((r) => (r as { id?: string })?.id === validated.id)));
        arr.sort((a, b) => String((a as { id?: string })?.id).localeCompare(String((b as { id?: string })?.id)));
        this.writeIndexFile(directory, f, arr, this.maxBytes(kind));
      });
    } else {
      const file = this.fileFor(kind, validated.id);
      const isNew = !!this.kept && !this.lstatOrMissing(file);
      const text = encode(forDisk(kind, validated, record, this.storedRaw(kind, directory, file)));
      this.writeContainedFile(directory, file, text, this.maxBytes(kind));
      this.kept?.note(kind, validated.id, text, this.schemaVersion(), isNew);
    }
    this.invalidate(kind);
    return validated;
  }

  /** The record file about to be replaced, in the current shape; null when there is none to read. */
  private storedRaw(kind: EntityKind, directory: SafeDirectory, file: string): unknown {
    if (!fieldsOf(kind)) return null;
    try {
      const text = this.readContainedFile(directory, file, this.maxBytes(kind));
      return text?.trim() ? this.migrate(kind, JSON.parse(text), this.schemaVersion()) : null;
    } catch { return null; }
  }

  /** Write a new per-record file, or return null when a file for that id already exists.
   *  Unlike put, a run that loses a race can't replace what the winner wrote. */
  create<K extends EntityKind>(kind: K, record: EntityFor[K], opts: { asIs?: boolean } = {}): EntityFor[K] | null {
    if (SINGLE_FILE[kind]) throw new Error(`[hunch] create is for per-record kinds, not ${kind}`);
    this.writeGuard?.(kind);
    const parsed = SCHEMAS[kind].parse(record) as EntityFor[K] & { id: string };
    const validated = opts.asIs ? parsed : this.withoutSecrets(kind, parsed);
    this.assertSafeRecordId(validated.id);
    const directory = this.safeKindDirectory(kind, true)!;
    const text = encode(forDisk(kind, validated, record));
    if (!this.writeContainedFile(directory, this.fileFor(kind, validated.id), text, this.maxBytes(kind), true)) return null;
    this.kept?.note(kind, validated.id, text, this.schemaVersion(), true);
    this.invalidate(kind);
    return validated;
  }

  /** Bulk replace all records of a kind (used by the extractor for symbols/edges). */
  replaceAll<K extends EntityKind>(kind: K, records: EntityFor[K][]): void {
    this.writeGuard?.(kind);
    const schema = SCHEMAS[kind];
    const single = SINGLE_FILE[kind];
    if (single) {
      this.invalidate(kind);
      const directory = this.safeKindDirectory(kind, true)!;
      // Sorted by id so the index has ONE canonical order — re-indexing after a
      // git merge (which the driver also id-sorts) doesn't churn the whole file.
      const sorted = [...records].sort((a, b) => String((a as { id: string }).id).localeCompare(String((b as { id: string }).id)));
      // A rebuild is also a read-modify-write boundary from the perspective of
      // concurrent put/delete callers: without the same mutex it can publish
      // over an update that acquired the lock moments earlier (or vice versa).
      this.withSingleFileLock(kind, directory, () => {
        this.writeIndexFile(directory, this.fileFor(kind, "index"), sorted, this.maxBytes(kind), (r) => schema.parse(r));
      });
      return;
    }
    const validated = records.map((r) => forDisk(kind, schema.parse(r) as { id: string }, r));
    for (const record of validated) this.assertSafeRecordId(String((record as { id: string }).id));
    this.invalidate(kind);
    const directory = this.safeKindDirectory(kind, true)!;
    // One file per record: preflight EVERY existing JSON file before touching
    // any, so one malicious symlink cannot cause a partially-cleared store.
    const existing = this.jsonFileNames(kind);
    for (const name of existing) {
      this.validateExistingFile(directory, join(directory.lexical, name), this.maxBytes(kind));
    }
    // WRITE-FIRST, delete-stale-LAST (issue #30). The old delete-all-then-rewrite
    // sequence had a crash window in which the kind directory held nothing — and
    // `hunch private --migrate` runs replaceAll on the OVERLAY, so that window
    // covered private-only records existing nowhere else. Now a crash mid-write
    // leaves old ∪ new (same id → same file, so no duplicates), and a crash
    // mid-delete leaves only stale extras — no state loses records.
    const keep = new Set(validated.map((r) => `${(r as { id: string }).id}.json`));
    for (const r of validated) {
      const id = (r as { id: string }).id;
      this.writeContainedFile(directory, this.fileFor(kind, id), encode(r), this.maxBytes(kind));
    }
    for (const name of existing) {
      if (keep.has(name)) continue;
      this.removeContainedFile(directory, join(directory.lexical, name), this.maxBytes(kind));
      this.kept?.forget(kind, name.slice(0, -".json".length));
    }
  }

  /** Read a single-file index as a raw array (no validation). Missing/empty → [].
   *  A non-empty file that fails to parse, or parses to something other than an
   *  array, THROWS — we must never silently treat a corrupt index as empty and then
   *  rewrite it, which would flatten every existing record. (`hunch index` rebuilds
   *  from scratch via replaceAll to recover.) */
  private readRawArray(kind: EntityKind, directory: SafeDirectory, f: string): unknown[] {
    const text = this.readContainedFile(directory, f, this.maxBytes(kind));
    if (text === null) return [];
    if (!text.trim()) return [];
    // Only the indexer's kinds can be rebuilt; state records (entities, relationships)
    // exist nowhere else, so they are restored from history instead.
    const recover = kind === "symbols" || kind === "edges" || kind === "resources"
      ? "Fix or remove it, then re-run `hunch index`."
      : "Fix it, or restore it from git history (or the overlay's remote); removing it loses these records.";
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch (e) {
      throw new Error(`refusing to rewrite ${f}: the existing index is not valid JSON (${(e as Error).message}). ${recover}`);
    }
    if (!Array.isArray(v)) throw new Error(`refusing to rewrite ${f}: the existing index is not a JSON array. ${recover}`);
    return v;
  }

  get<K extends EntityKind>(kind: K, id: string): EntityFor[K] | undefined {
    return this.loadAll(kind).find((r) => (r as { id: string }).id === id);
  }

  /** Direct authoritative state lookup. No directory enumeration or stale cache;
   * migration precedes validation and corrupt files fail closed. */
  getDirect<K extends "derived" | "receipts" | "commitments">(kind: K, id: string): EntityFor[K] | undefined {
    const file = this.fileFor(kind, id);
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return undefined;
    const text = this.readContainedFile(directory, file, this.maxBytes(kind));
    if (text === null || text.trim() === "") return undefined;
    const record = SCHEMAS[kind].parse(this.migrate(kind, JSON.parse(text), this.schemaVersion())) as EntityFor[K];
    if (record.id !== id) throw new Error(`record identity does not match ${kind} file name`);
    return record;
  }

  /** On-disk record count, independent of validation: per-record kinds count
   *  every non-tombstone .json file (a 0-byte merge tombstone is an intentional
   *  absence), single-file kinds count raw array entries (a corrupt index file
   *  throws readRawArray's own actionable refusal). Lets a caller about to
   *  DELETE the kind — `hunch private --migrate` — prove the validating loader
   *  dropped nothing first, instead of silently destroying the records loadAll
   *  skipped (issue #29, the same never-silently-drop contract as
   *  con_947c578b2c). */
  rawRecordCount(kind: EntityKind): number {
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return 0;
    const single = SINGLE_FILE[kind];
    if (single) return this.readRawArray(kind, directory, join(directory.lexical, single)).length;
    let count = 0;
    for (const name of this.jsonFileNames(kind)) {
      const text = this.readContainedFile(directory, join(directory.lexical, name), this.maxBytes(kind));
      if (text !== null && text.trim() !== "") count++;
    }
    return count + (this.kept ? this.fromKept(kind, this.kept.records(kind)).length : 0);
  }

  /** Every non-tombstone file rawRecordCount counts, unparsed: the absolute path and
   *  text of each non-empty `.json` file of a per-record kind (sorted by name), or the
   *  index file of a single-file kind. Read-only and never creates a directory. Lets a
   *  caller rescuing records (src/store/strays.ts) find the files the validating loader
   *  skipped instead of silently leaving them behind (con_947c578b2c). A file the
   *  containment check refuses (hard link, special file, oversized) comes back with
   *  `error` and empty text, so it never hides its siblings. */
  rawRecordFiles(kind: EntityKind): Array<{ file: string; text: string; error?: string }> {
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return [];
    const single = SINGLE_FILE[kind];
    const out: Array<{ file: string; text: string; error?: string }> = [];
    for (const name of single ? [single] : this.jsonFileNames(kind)) {
      const file = join(directory.lexical, name);
      let text: string | null;
      try {
        text = this.readContainedFile(directory, file, this.maxBytes(kind));
      } catch (error) {
        out.push({ file, text: "", error: (error as Error).message });
        continue;
      }
      if (text !== null && text.trim() !== "") out.push({ file, text });
    }
    return out;
  }

  /** Whether the store holds ANY copy of this id, valid or not: for a per-record
   *  kind a file at the canonical name (an invalid, corrupt, oversized or 0-byte
   *  tombstone file counts), for a single-file kind a raw index entry (a
   *  schema-invalid or future-schema entry counts). Lets a caller about to WRITE
   *  that id tell "absent" from "present but skipped by the validating loader", so
   *  it never overwrites what loadAll could not read. A corrupt index throws. */
  hasRecordFile(kind: EntityKind, id: string): boolean {
    if (SINGLE_FILE[kind]) return this.rawIdCount(kind, id) > 0;
    const file = this.fileFor(kind, id);
    try {
      lstatSync(file);
      return true;
    } catch {
      return false;
    }
  }

  /** Whether the canonical file for this id is a 0-byte merge tombstone: an
   *  intentional absence ("deleted by merge"), not an unreadable or corrupt file.
   *  Always false for single-file kinds and when the file is missing. */
  hasTombstone(kind: EntityKind, id: string): boolean {
    if (SINGLE_FILE[kind]) return false;
    try {
      const st = lstatSync(this.fileFor(kind, id));
      return st.isFile() && st.size === 0;
    } catch {
      return false;
    }
  }

  /** How many raw entries of a single-file index carry this id, valid or not
   *  (delete() removes them all, put() replaces them all). Per-record kinds hold at
   *  most one canonical file, so they answer 0 or 1. A corrupt index throws. */
  rawIdCount(kind: EntityKind, id: string): number {
    const single = SINGLE_FILE[kind];
    if (!single) return this.hasRecordFile(kind, id) ? 1 : 0;
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return 0;
    return this.readRawArray(kind, directory, join(directory.lexical, single)).filter((r) => (r as { id?: string })?.id === id).length;
  }

  /** Remove a record (used by the curate/reject flow). Returns true if removed.
   *  For single-file kinds we operate on the RAW JSON array (not the validating
   *  loader) so deleting one record can't silently drop schema-invalid siblings. */
  delete<K extends EntityKind>(kind: K, id: string): boolean {
    const single = SINGLE_FILE[kind];
    if (single) {
      const directory = this.safeKindDirectory(kind, false);
      if (!directory) return false;
      // Locked like put(): an unsynchronized delete racing a concurrent put
      // over the same index would resurrect or drop records (issue #35).
      return this.withSingleFileLock(kind, directory, () => {
        const f = this.fileFor(kind, "index");
        const arr = this.readRawArray(kind, directory, f);
        if (!this.validateExistingFile(directory, f, this.maxBytes(kind))) return false;
        const next = arr.filter((r) => (r as { id?: string })?.id !== id);
        if (next.length === arr.length) return false;
        this.writeIndexFile(directory, f, next, this.maxBytes(kind));
        this.invalidate(kind);
        return true;
      });
    }
    this.assertSafeRecordId(id);
    const kept = this.kept?.forget(kind, id) ?? false;
    const directory = this.safeKindDirectory(kind, false);
    const f = this.fileFor(kind, id);
    if (!directory || !this.removeContainedFile(directory, f, this.maxBytes(kind))) {
      if (kept) this.invalidate(kind);
      return kept;
    }
    this.invalidate(kind);
    return true;
  }

  /** Remove EVERY record of a kind from disk (the kind dir's JSON files), keeping
   *  the dir itself so the layout/manifest survive. Used by `hunch private --migrate`
   *  to empty the PUBLIC store after its records have been moved into the private
   *  overlay. Returns the number of files removed. Invalidates the memoized load. */
  dropAll(kind: EntityKind): number {
    for (const e of this.kept?.records(kind) ?? []) this.kept!.forget(kind, e.path.slice(kind.length + 1, -".json".length));
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return 0;
    const names = this.jsonFileNames(kind);
    // Preflight first: never partially delete a kind because a later entry is a
    // symlink, device, oversized file, or hard link.
    for (const name of names) {
      this.validateExistingFile(directory, join(directory.lexical, name), this.maxBytes(kind));
    }
    for (const name of names) {
      this.removeContainedFile(directory, join(directory.lexical, name), this.maxBytes(kind));
      this.kept?.forget(kind, name.slice(0, -".json".length));
    }
    this.invalidate(kind);
    return names.length;
  }

  /** Persist a schema migration: rewrite every LOADABLE record in its current shape.
   *  A record that still fails validation after migration (or whose migration
   *  throws) is kept in its ORIGINAL shape (never deleted, never half-migrated) and
   *  counted as `skipped`, so migration can't lose data. The caller stamps the
   *  manifest at the returned `version`: SCHEMA_VERSION only when nothing was
   *  skipped, else the FROM version, so a manual fix plus a rerun re-applies the
   *  (idempotent) migrations to the skipped records instead of skipping them.
   *  A bad record of a kind NO pending migration touches can't be fixed by a
   *  rerun, so it is counted as `invalid` instead and doesn't hold the version. */
  persistMigration(): { migrated: number; skipped: number; invalid: number; version: number } {
    let migrated = 0;
    let skipped = 0;
    let invalid = 0;
    this.cache.clear(); // every record is rewritten; drop all memoized loads
    const version = this.schemaVersion(); // read once; we're migrating FROM this
    for (const kind of ENTITY_KINDS) {
      const directory = this.safeKindDirectory(kind, false);
      if (!directory) continue;
      const pending = hasPendingMigration(kind, version);
      const fail = (): void => { if (pending) skipped++; else invalid++; };
      const single = SINGLE_FILE[kind];
      if (single) {
        const f = join(directory.lexical, single);
        let arr: unknown;
        try {
          const text = this.readContainedFile(directory, f, this.maxBytes(kind));
          if (text === null) continue;
          arr = JSON.parse(text);
        } catch {
          fail();
          continue;
        }
        if (!Array.isArray(arr)) {
          fail();
          continue;
        }
        const kept: unknown[] = [];
        for (const raw of arr) {
          const r = this.tryMigrate(kind, raw, version);
          if (r.success) {
            kept.push(r.data);
            migrated++;
          } else {
            kept.push(raw); // preserve unmigratable records rather than drop them
            fail();
          }
        }
        this.writeIndexFile(directory, f, kept, this.maxBytes(kind));
      } else {
        for (const name of this.jsonFileNames(kind)) {
          const p = join(directory.lexical, name);
          let raw: unknown;
          try {
            const text = this.readContainedFile(directory, p, this.maxBytes(kind));
            if (text === null) continue;
            // A 0-byte merge-driver tombstone holds no record (issue #37) — the
            // loader's rule; counting it would pin the manifest version forever.
            if (text.trim() === "") continue;
            raw = JSON.parse(text);
          } catch {
            fail();
            continue;
          }
          const r = this.tryMigrate(kind, raw, version);
          if (r.success) {
            this.writeContainedFile(directory, p, encode(r.data), this.maxBytes(kind));
            migrated++;
          } else {
            fail(); // leave the file as-is
          }
        }
      }
    }
    return { migrated, skipped, invalid, version: skipped ? version : SCHEMA_VERSION };
  }

  /** Migrate + validate one raw record for persistMigration; a throwing migration
   *  step counts as a failure, so the record stays in its original shape. */
  private tryMigrate(kind: EntityKind, raw: unknown, version: number): { success: true; data: unknown } | { success: false } {
    try {
      const now = this.migrate(kind, raw, version);
      const r = SCHEMAS[kind].safeParse(now);
      return r.success ? { success: true, data: { ...r.data, ...unknownFields(kind, now) } } : { success: false };
    } catch {
      return { success: false };
    }
  }
}
