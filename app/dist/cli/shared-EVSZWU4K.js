import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  BASELINE_VERSION,
  SCHEMA_VERSION,
  createRepoFileReader,
  hasPendingMigration,
  migrateRaw,
  withSignoffMark,
  withoutBom
} from "./shared-OCEYVUZF.js";
import {
  ENTITY_KINDS,
  SCHEMAS,
  admitMemoryWrite,
  lockIsTaken,
  noteFileWrite,
  removeLockDir,
  writeFileAtomic,
  writeFileAtomicIfAbsent
} from "./shared-HMA7YFDM.js";
import {
  noteLeftOut,
  recordWithoutSecrets,
  textsOf
} from "./shared-5TTIZPL7.js";

// src/core/ownMeasurement.ts
function isOwnMeasurement(record) {
  const r = record;
  return r?.provenance?.source === "task_rank_eval" && typeof r.title === "string" && /^Task ranking evaluation verdict changed: [\w-]+ → [\w-]+ at \d+ task records$/.test(r.title) && JSON.stringify(r.affected_files) === '["src/core/taskRanking.ts","src/core/taskRankingMode.ts"]';
}

// src/store/jsonStore.ts
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync as lstatSync2,
  mkdirSync,
  openSync,
  opendirSync,
  readdirSync,
  readSync,
  realpathSync as realpathSync2,
  rmSync,
  rmdirSync
} from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { isAbsolute, join as join2, relative, resolve as resolve2, sep } from "node:path";

// src/core/storeArtifact.ts
import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
function storeArtifactPath(hunchDir, ...parts) {
  let path = resolve(hunchDir);
  let parent;
  try {
    parent = realpathSync(dirname(path));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    parent = dirname(path);
  }
  let expected = join(parent, basename(path));
  const check = (directory) => {
    try {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() && !stat.isDirectory()) || stat.isFile() && stat.nlink !== 1 || realpathSync(path) !== expected) {
        throw new Error(`unsafe store artifact path ${path}: symlinks, hard links and special files are refused`);
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  };
  check(true);
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    if (!/^[A-Za-z0-9._-]+$/.test(part) || part === "." || part === "..") throw new Error("unsafe store artifact path component");
    path = join(path, part);
    expected = join(expected, part);
    check(index < parts.length - 1);
  }
  return path;
}
function readStoreArtifact(hunchDir, parts, maxBytes = 256 * 1024 * 1024) {
  const file = storeArtifactPath(hunchDir, ...parts);
  try {
    if (!lstatSync(file).isFile()) throw new Error(`unsafe store artifact path ${file}: expected an ordinary file`);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const text = createRepoFileReader(dirname(resolve(hunchDir)), { maxBytes })(file);
  if (text === null) throw new Error(`unsafe or unreadable store artifact ${file}`);
  storeArtifactPath(hunchDir, ...parts);
  return text;
}

// src/core/procstart.ts
import { readFileSync, readlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
function starttimeTicks(stat) {
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const ticks = stat.slice(close + 1).trim().split(/\s+/)[19];
  return ticks !== void 0 && /^\d+$/.test(ticks) ? ticks : null;
}
var realProc = {
  read: (path) => readFileSync(path, "utf8"),
  readlink: (path) => readlinkSync(path)
};
function linuxStartToken(pid, io = realProc, selfPid = process.pid) {
  if (pid !== "self" && (!Number.isInteger(pid) || pid <= 0)) return null;
  try {
    if (io.readlink("/proc/self").trim() !== String(selfPid)) return null;
    const bootId = io.read("/proc/sys/kernel/random/boot_id").trim();
    if (!bootId || !/^[0-9a-fA-F-]+$/.test(bootId)) return null;
    const pidns = /^pid:\[(\d+)\]$/.exec(io.readlink("/proc/self/ns/pid").trim())?.[1];
    if (pidns === void 0) return null;
    let timens;
    try {
      timens = /^time:\[(\d+)\]$/.exec(io.readlink("/proc/self/ns/time").trim())?.[1] ?? "";
    } catch {
      timens = "0";
    }
    if (timens === "") return null;
    const ticks = starttimeTicks(io.read(`/proc/${pid === "self" ? "self" : String(pid)}/stat`));
    if (ticks === null) return null;
    return `${bootId}:${pidns}:${timens}:${ticks}`;
  } catch {
    return null;
  }
}
var selfToken;
function selfStartToken() {
  if (selfToken === void 0 || selfToken === null) {
    const token = process.platform === "linux" ? linuxStartToken("self") : null;
    if (token !== null) selfToken = token;
    return token;
  }
  return selfToken;
}
function startTokenOf(pid) {
  if (process.platform !== "linux") return null;
  if (pid === process.pid) return selfStartToken();
  return linuxStartToken(pid);
}
function ownerInstance(ownerStart, pid, self = selfStartToken(), tokenOf = startTokenOf, platform = process.platform) {
  if (ownerStart === void 0 || !/^[0-9a-fA-F-]+:\d+:\d+:\d+$/.test(ownerStart)) return "unknown";
  if (self === null) {
    return platform === "linux" ? "unknown" : "unprobeable";
  }
  const prefix = (token) => token.slice(0, token.lastIndexOf(":"));
  if (prefix(ownerStart) !== prefix(self)) return "unprobeable";
  const now = tokenOf(pid);
  if (now === null) return "unknown";
  return now === ownerStart ? "same" : "recycled";
}
var heldLockNonces = /* @__PURE__ */ new Set();
function judgeSameHostOwner(owner, env) {
  if (owner.nonce !== void 0 && env.heldNonces.has(owner.nonce)) return "live";
  const verdict = ownerInstance(owner.start, owner.pid, env.self, env.tokenOf, env.platform);
  if (verdict === "unprobeable") return "age";
  if (!env.alive(owner.pid)) return "stale";
  if (verdict === "recycled") return "stale";
  if (verdict === "same") return "live";
  if (owner.pid === env.selfPid && owner.nonce !== void 0) return "age";
  return "unproven";
}
function processStartedAt(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    if (process.platform === "win32") {
      const r2 = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `([DateTimeOffset](Get-Process -Id ${pid} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`], { encoding: "utf8", timeout: 6e3, windowsHide: true });
      const ms = r2.status === 0 && /^\d+$/.test(r2.stdout.trim()) ? Number(r2.stdout.trim()) : NaN;
      return Number.isFinite(ms) ? ms : null;
    }
    if (process.platform !== "darwin") return null;
    const r = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 3e3, env: { ...process.env, LC_ALL: "C", LANG: "C" } });
    const m = /^\s*\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})\s*$/.exec(r.status === 0 ? r.stdout : "");
    const month = m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m[1]) : -1;
    if (!m || month < 0) return null;
    return new Date(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])).getTime();
  } catch {
    return null;
  }
}
var CREATED_AFTER_SLACK_MS = 5e3;
function createdAfterLock(owner, startedAt = processStartedAt) {
  if (owner.at === void 0) return false;
  const at = Date.parse(owner.at);
  if (!Number.isFinite(at)) return false;
  const started = startedAt(owner.pid);
  return started !== null && started > at + CREATED_AFTER_SLACK_MS;
}

// src/store/jsonStore.ts
var SINGLE_FILE = {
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
  relationships: "index.json"
};
var encode = (v) => JSON.stringify(v, null, 2) + "\n";
var UNKNOWN_FIELDS = /* @__PURE__ */ Symbol("hunch.unknownFields");
var NO_KEPT_FIELDS = /* @__PURE__ */ new Set(["symbols", "edges", "resources"]);
var knownFields = /* @__PURE__ */ new Map();
function fieldsOf(kind) {
  let known = knownFields.get(kind);
  if (known === void 0) {
    const schema = SCHEMAS[kind];
    knownFields.set(kind, known = NO_KEPT_FIELDS.has(kind) || schema.def.catchall ? null : new Set(Object.keys(schema.shape)));
  }
  return known;
}
function unknownFields(kind, raw) {
  const known = fieldsOf(kind);
  if (!known || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  let found = null;
  for (const key of Object.keys(raw)) if (!known.has(key)) (found ??= /* @__PURE__ */ Object.create(null))[key] = raw[key];
  return found;
}
function withUnknown(kind, record, raw) {
  const fields = unknownFields(kind, raw);
  return fields ? { ...record, [UNKNOWN_FIELDS]: { id: record.id, fields } } : record;
}
function forDisk(kind, validated, given, before) {
  const carried = given?.[UNKNOWN_FIELDS];
  const there = before?.id === validated.id ? unknownFields(kind, before) : null;
  if (!there && carried?.id !== validated.id) return validated;
  return { ...validated, ...carried?.id === validated.id ? carried.fields : {}, ...there };
}
var INDEX_PART_RECORDS = 1e3;
var INDEX_READ_BYTES = 4 * 1024 * 1024;
function* encodeParts(records, file, maxBytes, valid) {
  if (!records.length) {
    yield "[]\n";
    return;
  }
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
var IndexTooLargeError = class extends Error {
  constructor(file, maxBytes) {
    super(`[hunch] refusing oversized JSON write ${file}: more than ${maxBytes} bytes`);
    this.name = "IndexTooLargeError";
  }
};
var RMW_LOCK_WAITER = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
var MAX_JSON_RECORD_BYTES = 8 * 1024 * 1024;
var MAX_JSON_INDEX_BYTES = 256 * 1024 * 1024;
var MAX_JSON_MANIFEST_BYTES = 64 * 1024;
var MAX_JSON_DIRECTORY_ENTRIES_PER_KIND = 1e5;
var RMW_OWNER_READ_ATTEMPTS = 3;
var LINK_SETTLE_WAITS = 10;
var LINK_SETTLE_WINDOW_MS = 2e3;
function readRmwOwner(lock) {
  for (let attempt = 1; ; attempt++) {
    try {
      return readRmwOwnerOnce(lock);
    } catch (error) {
      if (attempt >= RMW_OWNER_READ_ATTEMPTS) throw error;
      Atomics.wait(RMW_LOCK_WAITER, 0, 0, 5);
    }
  }
}
function readRmwOwnerOnce(lock) {
  let text;
  try {
    text = readStoreArtifact(lock, ["owner.tmp.json"], 4096);
  } catch (error) {
    let ownerMissing = false;
    try {
      lstatSync2(join2(lock, "owner.tmp.json"));
    } catch (statError) {
      ownerMissing = statError.code === "ENOENT";
    }
    if (ownerMissing) {
      let lockOrdinary;
      try {
        const lockStat = lstatSync2(lock);
        lockOrdinary = lockStat.isDirectory() && !lockStat.isSymbolicLink();
      } catch (statError) {
        if (statError.code !== "ENOENT") throw error;
        lockOrdinary = true;
      }
      if (lockOrdinary) return void 0;
    }
    throw error;
  }
  if (text === null) return void 0;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed.pid !== "number" || !Number.isInteger(parsed.pid) || parsed.pid < 1 || typeof parsed.host !== "string") return void 0;
    return {
      pid: parsed.pid,
      host: parsed.host,
      ...typeof parsed.nonce === "string" ? { nonce: parsed.nonce } : {},
      ...typeof parsed.start === "string" ? { start: parsed.start } : {},
      ...typeof parsed.at === "string" ? { at: parsed.at } : {}
    };
  } catch {
    return void 0;
  }
}
function rmwPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
var RMW_CLAIM_STALE_MS = 1e4;
function lockIdentity(lock) {
  try {
    const { ino, mtimeMs } = lstatSync2(lock);
    return `${ino}:${mtimeMs}`;
  } catch {
    return "";
  }
}
function lockState(lock) {
  try {
    const age = `${((Date.now() - lstatSync2(lock).mtimeMs) / 1e3).toFixed(1)} s old`;
    const owner = readRmwOwner(lock);
    return owner ? `by process ${owner.pid}${rmwPidAlive(owner.pid) ? "" : ", which has ended"}, ${age}` : `no owner named, ${age}`;
  } catch (error) {
    return error.code ?? "unreadable";
  }
}
function rmwLockIsStale(lock, startedAt) {
  let stat;
  try {
    stat = lstatSync2(lock);
  } catch (statError) {
    if (statError.code === "ENOENT") return false;
    throw statError;
  }
  const owner = readRmwOwner(lock);
  if (owner && owner.host === hostname()) {
    const verdict = judgeSameHostOwner(owner, {
      alive: rmwPidAlive,
      self: selfStartToken(),
      tokenOf: startTokenOf,
      platform: process.platform,
      selfPid: process.pid,
      heldNonces: heldLockNonces
    });
    if (verdict === "unproven") return Date.now() - stat.mtimeMs > 1e4 && createdAfterLock(owner, startedAt);
    if (verdict !== "age") return verdict === "stale";
  }
  return Date.now() - stat.mtimeMs > 1e4;
}
function takeOverRmwLock(lock, startedAt) {
  const claim = `${lock}.reclaim`;
  try {
    mkdirSync(claim);
  } catch (error) {
    if (error.code === "EEXIST") {
      try {
        if (Date.now() - lstatSync2(claim).mtimeMs > RMW_CLAIM_STALE_MS) rmdirSync(claim);
      } catch {
      }
    }
    return false;
  }
  try {
    if (!rmwLockIsStale(lock, startedAt)) return false;
    rmSync(lock, { recursive: true, force: true });
    return true;
  } finally {
    try {
      rmdirSync(claim);
    } catch {
    }
  }
}
function missing(error) {
  return error.code === "ENOENT";
}
function pathIsWithin(path, parent) {
  const rel = relative(parent, path);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
function isReally(path, expected) {
  return realpathSync2.native(path) === expected || realpathSync2(path) === expected;
}
function unsafePath(path, reason) {
  return new Error(`[hunch] refusing unsafe JSON store path ${path}: ${reason}`);
}
function safeFileId(id) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) && id !== "." && id !== "..";
}
var recordTexts = /* @__PURE__ */ new Map();
var recordTextChars = 0;
var MAX_RECORD_TEXT_CHARS = 8 * 1024 * 1024;
var MAX_KEPT_RECORD_CHARS = 1024 * 1024;
var SETTLED_MS = 2500;
var fileIdentity = (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
function forgetRecordText(file) {
  recordTextChars -= recordTexts.get(file)?.text.length ?? 0;
  recordTexts.delete(file);
}
function keepRecordText(file, canonical, stat, text) {
  if (text.length > MAX_KEPT_RECORD_CHARS || Date.now() - Math.max(stat.mtimeMs, stat.ctimeMs) < SETTLED_MS) return;
  forgetRecordText(file);
  if (recordTextChars + text.length > MAX_RECORD_TEXT_CHARS) {
    recordTexts.clear();
    recordTextChars = 0;
  }
  recordTexts.set(file, { canonical, identity: fileIdentity(stat), text });
  recordTextChars += text.length;
}
var oneLine = (text) => text.replace(/\s+/g, " ").slice(0, 160);
var problem = (e) => {
  const [first] = e.issues;
  return first ? oneLine(`${first.path.map(String).join(".") || "record"}: ${first.message}`) : "not a record";
};
var WORDS = /* @__PURE__ */ new Set(["components", "decisions", "bugs", "constraints", "runbooks", "findings", "thoughts", "tasks"]);
var JsonStore = class {
  /** `lockOpts.startedAt` is an INTERNAL TEST SEAM, not API: it replaces the OS
   *  creation-time probe of the `.rmw-lock` "unproven" rule so the suite can
   *  drive it on linux, where the real probe reports nothing. Callers outside
   *  this repo must leave it unset — `processStartedAt` is the only sound probe. */
  constructor(paths, lockOpts = {}) {
    this.paths = paths;
    this.lockOpts = lockOpts;
    this.lexicalRoot = resolve2(paths.root);
    this.canonicalRoot = realpathSync2(this.lexicalRoot);
    this.lexicalHunch = resolve2(paths.hunch);
    const hunchRelative = relative(this.lexicalRoot, this.lexicalHunch);
    if (!hunchRelative || !pathIsWithin(this.lexicalHunch, this.lexicalRoot)) {
      throw unsafePath(paths.hunch, "the Hunch directory is not a child of its declared store root");
    }
  }
  paths;
  lockOpts;
  _warnedForward = false;
  /** Memoized validated records per kind. loadAll() is on every read-path method
   *  (why/checkConstraints/fragility/assembleContext…), each of which previously
   *  re-read the directory and re-ran Zod over every record. Cache keyed by the
   *  kind dir's mtime: every write goes through writeFileAtomic (temp + rename) or
   *  rmSync, both of which bump the dir mtime — so an OUT-OF-BAND write by another
   *  process self-invalidates on the next read. In-process writes also invalidate
   *  explicitly (exact, independent of mtime granularity). */
  cache = /* @__PURE__ */ new Map();
  /** File names the last loadAll of a kind skipped as corrupt or invalid, and why. */
  skippedNames = /* @__PURE__ */ new Map();
  lexicalRoot;
  canonicalRoot;
  lexicalHunch;
  /** Throws to refuse a record write of a kind (the memory policy's public-store guard).
   *  Deletes are never guarded: removing a record is the migration direction. */
  writeGuard;
  kept = null;
  /** Copies of the records made in this clone (store/keptRecords.ts): what Git took off the
   *  checkout along with somebody else's change is still read from them. Public store only. */
  attachKept(kept) {
    this.kept = kept;
  }
  /** Validated records from the copies, migrated from the version each was written in. */
  fromKept(kind, entries) {
    return entries.flatMap((e) => {
      try {
        const raw = this.migrate(kind, JSON.parse(e.text), e.version);
        const r = SCHEMAS[kind].safeParse(raw);
        return r.success && `${kind}/${r.data.id}.json` === e.path ? [withUnknown(kind, r.data, raw)] : [];
      } catch {
        return [];
      }
    });
  }
  /** Copies of records whose file isn't here, whether or not they belong to this checkout. */
  keptElsewhere(kind) {
    return this.kept ? this.fromKept(kind, this.kept.all().filter((e) => e.path.startsWith(`${kind}/`) && !existsSync(join2(this.paths.hunch, e.path)))) : [];
  }
  /** Follow what Git brought to the branch each copy belongs to. */
  refreshKept() {
    this.kept?.refresh(this.schemaVersion());
  }
  /** Write back the files of these records (`<kind>/<id>.json`); returns those written. */
  restoreKept(paths) {
    const out = [];
    for (const [path, entry] of this.kept?.here() ?? []) {
      if (!paths.includes(path)) continue;
      const kind = path.split("/")[0];
      const [record] = this.fromKept(kind, [entry]);
      if (!record) continue;
      try {
        if (entry.version === this.schemaVersion()) {
          this.writeGuard?.(kind);
          if (!this.writeContainedFile(this.safeKindDirectory(kind, true), join2(this.paths.hunch, path), entry.text, this.maxBytes(kind), true)) continue;
          this.invalidate(kind);
        } else if (!this.create(kind, record, { asIs: true })) continue;
        out.push(path);
      } catch {
      }
    }
    return out;
  }
  /** Take a record Git still has as if it had been made here. False when this clone already has
   *  another wording of it, or it can't be told. */
  adoptKept(entry) {
    const kind = entry.path.split("/")[0];
    if (!this.kept || !this.fromKept(kind, [entry]).length || !this.kept.adopt(entry)) return false;
    this.invalidate(kind);
    return this.kept.here().has(entry.path);
  }
  /** The copies this checkout reads for want of a file. */
  keptHere() {
    return this.kept?.here() ?? /* @__PURE__ */ new Map();
  }
  setWriteGuard(guard) {
    this.writeGuard = guard;
  }
  lstatOrMissing(path) {
    try {
      return lstatSync2(path);
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }
  expectedCanonical(path) {
    const lexical = resolve2(path);
    if (!pathIsWithin(lexical, this.lexicalRoot)) {
      throw unsafePath(path, "path escapes the declared store root");
    }
    return resolve2(this.canonicalRoot, relative(this.lexicalRoot, lexical));
  }
  /** Require an ordinary, canonically-contained directory. Creation is one
   * component at a time after its parent has been validated; recursive mkdir
   * would otherwise traverse a malicious pre-existing symlink. */
  safeDirectory(path, create) {
    const lexical = resolve2(path);
    const expected = this.expectedCanonical(lexical);
    let stat = this.lstatOrMissing(lexical);
    if (!stat) {
      if (!create) return null;
      mkdirSync(lexical);
      stat = lstatSync2(lexical);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw unsafePath(lexical, "expected an ordinary directory (symlinks are not followed)");
    }
    const canonical = realpathSync2(lexical);
    if (canonical !== expected || !pathIsWithin(canonical, this.canonicalRoot)) {
      throw unsafePath(lexical, "canonical directory escapes its declared store root");
    }
    return { lexical, canonical, stat };
  }
  safeHunchDirectory(create) {
    const current = this.safeDirectory(this.lexicalHunch, false);
    if (current || !create) return current;
    const parent = resolve2(this.lexicalHunch, "..");
    if (parent !== this.lexicalRoot) {
      throw unsafePath(this.lexicalHunch, "the Hunch directory is not directly beneath its store root");
    }
    return this.safeDirectory(this.lexicalHunch, true);
  }
  assertKind(kind) {
    if (!ENTITY_KINDS.includes(kind)) {
      throw new Error(`[hunch] unknown JSON entity kind: ${String(kind)}`);
    }
  }
  safeKindDirectory(kind, create) {
    this.assertKind(kind);
    const hunch = this.safeHunchDirectory(create);
    if (!hunch) return null;
    const lexical = resolve2(this.paths.dir(kind));
    if (resolve2(lexical, "..") !== this.lexicalHunch || lexical !== resolve2(this.lexicalHunch, kind)) {
      throw unsafePath(lexical, `kind directory ${kind} is not directly beneath the Hunch directory`);
    }
    return this.safeDirectory(lexical, create);
  }
  maxBytes(kind) {
    return SINGLE_FILE[kind] ? MAX_JSON_INDEX_BYTES : MAX_JSON_RECORD_BYTES;
  }
  /** Whether `id` can be written or deleted by id for `kind`. A per-record kind needs
   *  an id that can name a file (`<id>.json`); the loader still keeps a record whose id
   *  cannot, from a misnamed file, so a caller checks first instead of catching the
   *  refusal. Single-file kinds hold ids inside one index, so any id is safe there. */
  isSafeRecordId(kind, id) {
    return this.isSingleFileKind(kind) || safeFileId(id);
  }
  /** Whether `kind` keeps every record in one index file instead of a file per record. */
  isSingleFileKind(kind) {
    return !!SINGLE_FILE[kind];
  }
  assertSafeRecordId(id) {
    if (!safeFileId(id)) {
      throw new Error(`[hunch] refusing unsafe JSON record id: ${JSON.stringify(id)}`);
    }
  }
  assertFileBelongsTo(directory, file) {
    if (file.startsWith(directory.lexical + sep) && /^[\w-][\w.-]*$/.test(file.slice(directory.lexical.length + 1))) return file;
    const lexical = resolve2(file);
    const rel = relative(directory.lexical, lexical);
    if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) || rel.includes(sep)) {
      throw unsafePath(file, "record path is not a direct child of its kind directory");
    }
    return lexical;
  }
  validateExistingFile(directory, file, maxBytes) {
    const lexical = this.assertFileBelongsTo(directory, file);
    let stat = this.lstatOrMissing(lexical);
    if (!stat) return null;
    for (let tries = 0; stat.isFile() && stat.nlink !== 1 && tries < LINK_SETTLE_WAITS && Math.abs(Date.now() - stat.ctimeMs) < LINK_SETTLE_WINDOW_MS; tries++) {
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
    if (!isReally(lexical, resolve2(directory.canonical, relative(directory.lexical, lexical)))) {
      throw unsafePath(lexical, "canonical record path escapes its kind directory");
    }
    return stat;
  }
  /** Read through the exact descriptor whose type, identity, containment, and
   * finite size were checked. Returning null means the file is absent. */
  readContainedFile(directory, file, maxBytes) {
    const lexical = this.assertFileBelongsTo(directory, file);
    const known = recordTexts.get(lexical);
    if (known) {
      const now = this.lstatOrMissing(lexical);
      if (now?.isFile() && now.nlink === 1 && now.size <= maxBytes && known.canonical === directory.canonical && known.identity === fileIdentity(now)) return known.text;
      forgetRecordText(lexical);
    }
    return this.withContainedFile(directory, lexical, maxBytes, (descriptor, opened) => {
      const bytes = Buffer.allocUnsafe(opened.size);
      let offset = 0;
      while (offset < bytes.length) {
        const read2 = readSync(descriptor, bytes, offset, bytes.length - offset, offset);
        if (read2 === 0) break;
        offset += read2;
      }
      const text = withoutBom(bytes.subarray(0, offset).toString("utf8"));
      const read = fstatSync(descriptor);
      if (offset === bytes.length && fileIdentity(read) === fileIdentity(opened)) keepRecordText(lexical, directory.canonical, read, text);
      return text;
    });
  }
  /** Open a file whose type, identity, containment and size pass every check, and hand its
   *  descriptor to `fn`. Null when the file is absent. */
  withContainedFile(directory, lexical, maxBytes, fn) {
    const before = this.validateExistingFile(directory, lexical, maxBytes);
    if (!before) return null;
    let descriptor;
    try {
      descriptor = openSync(lexical, constants.O_RDONLY | constants.O_NOFOLLOW);
      const opened = fstatSync(descriptor);
      const after = lstatSync2(lexical);
      if (!opened.isFile() || !after.isFile() || after.isSymbolicLink() || opened.nlink !== 1 || after.nlink !== 1 || opened.size > maxBytes || opened.dev !== before.dev || opened.ino !== before.ino || after.dev !== opened.dev || after.ino !== opened.ino || !isReally(lexical, resolve2(directory.canonical, relative(directory.lexical, lexical)))) {
        throw unsafePath(lexical, "record changed identity or containment while it was opened");
      }
      return fn(descriptor, opened);
    } finally {
      if (descriptor !== void 0) closeSync(descriptor);
    }
  }
  /** Hand every raw record of an index file to `each`, reading piece by piece. Records are
   *  split where the canonical layout ends one (a JSON string holds no raw newline, so the
   *  line cannot occur inside one). Returns "absent", or "other" when the file is laid out
   *  differently or does not parse: the caller then reads it whole, and must discard what
   *  `each` already got. */
  eachRawIndexRecord(directory, file, maxBytes, each) {
    const lexical = this.assertFileBelongsTo(directory, file);
    const boundary = Buffer.from("\n  },\n");
    const result = this.withContainedFile(directory, lexical, maxBytes, (descriptor, opened) => {
      let rest = Buffer.alloc(0);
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
        let part;
        try {
          part = JSON.parse(`${first ? "" : "["}${rest.toString("utf8", 0, end)}${last ? "" : "]"}`);
        } catch {
          return "other";
        }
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
  writeContainedFile(directory, file, data, maxBytes, createOnly = false) {
    const lexical = this.assertFileBelongsTo(directory, file);
    const bytes = Buffer.byteLength(data);
    if (bytes > maxBytes) {
      throw new Error(`[hunch] refusing oversized JSON write ${lexical}: ${bytes} bytes exceeds ${maxBytes}`);
    }
    return this.publishContainedFile(directory, lexical, data, maxBytes, createOnly);
  }
  /** Write one index file (`encode(records)`, piece by piece). */
  writeIndexFile(directory, file, records, maxBytes, valid = (r) => r) {
    const lexical = this.assertFileBelongsTo(directory, file);
    this.publishContainedFile(directory, lexical, encodeParts(records, lexical, maxBytes, valid), maxBytes, false);
  }
  publishContainedFile(directory, lexical, data, maxBytes, createOnly) {
    this.validateExistingFile(directory, lexical, maxBytes);
    if (!createOnly) writeFileAtomic(lexical, data);
    else if (!writeFileAtomicIfAbsent(lexical, data)) return false;
    this.validateExistingFile(directory, lexical, maxBytes);
    this.safeDirectory(directory.lexical, false);
    return true;
  }
  removeContainedFile(directory, file, maxBytes) {
    const lexical = this.assertFileBelongsTo(directory, file);
    if (!this.validateExistingFile(directory, lexical, maxBytes)) return false;
    admitMemoryWrite(lexical);
    rmSync(lexical);
    noteFileWrite(lexical);
    this.safeDirectory(directory.lexical, false);
    return true;
  }
  jsonFileNames(kind) {
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return [];
    const names = [];
    let entries = 0;
    const handle = opendirSync(directory.lexical);
    try {
      for (; ; ) {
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
  clearCache(kind) {
    if (kind) this.cache.delete(kind);
    else this.cache.clear();
  }
  /** Cheap revision marker for the JSON source tree. Hunch writes records with
   *  temp-file + rename, so every supported add/update/delete bumps the containing
   *  kind directory's metadata. Include the manifest separately because a schema
   *  migration can change how otherwise-identical record bytes are interpreted.
   *  This lets long-lived readers notice another process without hashing or
   *  reparsing the complete graph on every request. */
  changeStamp() {
    const hunch = this.safeHunchDirectory(false);
    const manifestStamp = () => {
      if (!hunch) return "missing";
      const stat = this.validateExistingFile(hunch, this.paths.manifest, MAX_JSON_MANIFEST_BYTES);
      if (!stat) return "missing";
      return `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
    };
    const kept = this.kept?.stamp() ?? "";
    return [
      ...kept ? [`kept:${kept}`] : [],
      `manifest:${manifestStamp()}`,
      ...ENTITY_KINDS.map((kind) => {
        const directory = this.safeKindDirectory(kind, false);
        return `${kind}:${directory ? `${directory.stat.mtimeMs}:${directory.stat.ctimeMs}:${directory.stat.size}` : "missing"}`;
      })
    ].join("|");
  }
  /** One marker per kind: its directory's own metadata plus every record file's size and time,
   *  so a record edited in place (by hand, or by another tool) is noticed too. Stats only, no
   *  reads. Task files are left out: the directory covers them and each finished turn adds one. */
  kindStamp(kind) {
    const directory = this.safeKindDirectory(kind, false);
    const kept = this.kept?.stamp(kind) ?? "";
    if (!directory) return kept || "missing";
    const hash = createHash("sha256").update(kept).update(`${directory.stat.mtimeMs}:${directory.stat.ctimeMs}:${directory.stat.size}
`);
    if (kind !== "tasks") {
      for (const name of readdirSync(directory.canonical).filter((n) => n.endsWith(".json")).sort()) {
        const stat = lstatSync2(join2(directory.canonical, name), { throwIfNoEntry: false });
        hash.update(`${name}:${stat?.mtimeMs}:${stat?.ctimeMs}:${stat?.size}
`);
      }
    }
    return hash.digest("hex").slice(0, 16);
  }
  invalidate(kind) {
    this.cache.delete(kind);
  }
  /** Create .hunch/<kind>/ directories. Stamp the manifest at the CURRENT version
   *  only when scaffolding a FRESH .hunch/ (so `hunch index`/`sync` on a brand-new
   *  repo records the version too, not just `init`). A pre-existing .hunch/ without
   *  a manifest is LEGACY — left unstamped so it defaults to the baseline and
   *  `hunch migrate` upgrades it. */
  ensureDirs() {
    const fresh = !this.safeHunchDirectory(false);
    const hunch = this.safeHunchDirectory(true);
    for (const kind of ENTITY_KINDS) this.safeKindDirectory(kind, false);
    for (const kind of ENTITY_KINDS) this.safeKindDirectory(kind, true);
    const manifest = this.validateExistingFile(hunch, this.paths.manifest, MAX_JSON_MANIFEST_BYTES);
    if (fresh && !manifest) {
      this.writeContainedFile(
        hunch,
        this.paths.manifest,
        JSON.stringify({ schema_version: SCHEMA_VERSION }, null, 2) + "\n",
        MAX_JSON_MANIFEST_BYTES
      );
    }
  }
  /** The on-disk schema version (from the manifest), read FRESH each call so a
   *  long-lived process (the MCP server) reflects an out-of-band `hunch migrate`. */
  schemaVersion() {
    const hunch = this.safeHunchDirectory(false);
    let v = BASELINE_VERSION;
    if (hunch) {
      const text = this.readContainedFile(hunch, this.paths.manifest, MAX_JSON_MANIFEST_BYTES);
      if (text !== null) {
        try {
          const manifest = JSON.parse(text);
          if (typeof manifest.schema_version === "number" && Number.isInteger(manifest.schema_version)) {
            v = manifest.schema_version;
          }
        } catch {
        }
      }
    }
    if (v > SCHEMA_VERSION && !this._warnedForward) {
      this._warnedForward = true;
      console.warn(
        `[hunch] .hunch/ was written by a newer schema (v${v} > v${SCHEMA_VERSION}); records may not load correctly \u2014 upgrade hunch.`
      );
    }
    return v;
  }
  /** Migrate one raw record UP to the current schema before validation, so a
   *  schema bump never makes the loader silently skip (drop) old records. The
   *  on-disk `version` is read ONCE per load (not per record) by the caller. */
  migrate(kind, raw, version) {
    return migrateRaw(kind, raw, version);
  }
  fileFor(kind, id) {
    const single = SINGLE_FILE[kind];
    if (single) return join2(this.paths.dir(kind), single);
    this.assertSafeRecordId(id);
    return join2(this.paths.dir(kind), `${id}.json`);
  }
  /** Load every record of a kind, validated against its schema. Memoized — the
   *  returned array is shared and MUST be treated read-only (every caller already
   *  derives via filter/map/sort, which copy). Invalidated on write. */
  loadAll(kind) {
    const directory = this.safeKindDirectory(kind, false);
    const mtimeMs = directory?.stat.mtimeMs ?? 0;
    const hit = this.cache.get(kind);
    const kept = this.kept?.stamp(kind) ?? "";
    if (hit && hit.mtimeMs === mtimeMs && hit.kept === kept) return hit.data;
    const data = this.readAllFromDisk(kind);
    const files = data.length;
    if (kept) data.push(...this.fromKept(kind, this.kept.records(kind)));
    this.cache.set(kind, { mtimeMs, kept, data, files });
    return data;
  }
  /** loadAll without the copies that have no file in this checkout (store/keptRecords.ts). For
   *  what is written into a committed file: another worktree's uncommitted record is told to
   *  assistants here, but it isn't this branch's to publish (#783). `waiting`: with the copies the
   *  next commit here carries in any case. Read-only, like loadAll. */
  loadFiles(kind, waiting = false) {
    const all = this.loadAll(kind);
    const files = all.slice(0, this.cache.get(kind)?.files);
    return waiting && this.kept && files.length < all.length ? [...files, ...this.fromKept(kind, this.kept.goingNext(kind))] : files;
  }
  /** The files loadAll(kind) skipped as corrupt or invalid (stray copies and merge
   *  tombstones lose no record, so they are not listed), as `<kind>/<name>`. */
  unreadableRecordFiles(kind) {
    this.loadAll(kind);
    return this.skippedRecordFiles(kind).map((f) => f.name);
  }
  /** The same with the reason each was skipped for. */
  skippedRecordFiles(kind) {
    this.loadAll(kind);
    return [...this.skippedNames.get(kind) ?? []].map(([name, why]) => ({ name: `${kind}/${name}`, why }));
  }
  /** Whether this text would load as a record of the kind. */
  loads(kind, text) {
    try {
      return SCHEMAS[kind].safeParse(this.migrate(kind, JSON.parse(withoutBom(text)), this.schemaVersion())).success;
    } catch {
      return false;
    }
  }
  /** Whether an index kind's file is large enough that holding all its records at once is worth
   *  avoiding. Below that, `loadAll` is as cheap and keeps them for the next reader. */
  isLargeIndex(kind) {
    const single = SINGLE_FILE[kind];
    const directory = single ? this.safeKindDirectory(kind, false) : null;
    return !!directory && !this.cache.has(kind) && (this.lstatOrMissing(join2(directory.lexical, single))?.size ?? 0) > INDEX_READ_BYTES;
  }
  /** Hand every valid record of an index kind (symbols, edges, ...) to `each` without keeping
   *  them, for work over a graph too large to hold twice. `restart` means: forget what `each`
   *  got so far, the file is being read again. */
  visitIndex(kind, each, restart) {
    const single = SINGLE_FILE[kind];
    if (!single) throw new Error(`[hunch] visitIndex is for index kinds, not ${kind}`);
    const directory = this.safeKindDirectory(kind, false);
    const cached = this.cache.get(kind);
    if (cached && cached.mtimeMs === (directory?.stat.mtimeMs ?? 0)) {
      for (const record of cached.data) each(record);
      return;
    }
    const skippedNames = /* @__PURE__ */ new Map();
    this.skippedNames.set(kind, skippedNames);
    if (directory) this.readIndex(kind, directory, single, skippedNames, each, restart);
  }
  /** The records of a kind that hold `text` somewhere, and maybe others: for one file's symbols in an index
   *  too large to load for them. */
  loadNaming(kind, text) {
    if (!this.isLargeIndex(kind)) return this.loadAll(kind);
    const directory = this.safeKindDirectory(kind, false), file = join2(directory.lexical, SINGLE_FILE[kind]), found = [];
    const key = `${kind}\0${text}`, had = this.naming.get(key);
    if (had && had.mtimeMs === directory.stat.mtimeMs) return had.data;
    let raws = null;
    try {
      raws = this.rawRecordsNaming(directory, file, this.maxBytes(kind), JSON.stringify(text).slice(1, -1));
    } catch {
    }
    if (!raws) return this.loadAll(kind);
    const version = this.schemaVersion();
    for (const stored of raws) {
      const raw = this.migrate(kind, stored, version), r = SCHEMAS[kind].safeParse(raw);
      if (!r.success) return this.loadAll(kind);
      found.push(withUnknown(kind, r.data, raw));
    }
    this.naming.set(key, { mtimeMs: directory.stat.mtimeMs, data: found });
    return found;
  }
  naming = /* @__PURE__ */ new Map();
  /** The records of an index file as Hunch writes it that hold these characters. Null when it is laid out otherwise. */
  rawRecordsNaming(directory, file, maxBytes, text) {
    const needle = Buffer.from(text), start = Buffer.from("\n  {\n"), end = Buffer.from("\n  }");
    return this.withContainedFile(directory, this.assertFileBelongsTo(directory, file), maxBytes, (descriptor, opened) => {
      const bytes = Buffer.allocUnsafe(opened.size), out = [];
      for (let at = 0; at < bytes.length; ) {
        const read = readSync(descriptor, bytes, at, bytes.length - at, at);
        if (read === 0) return null;
        at += read;
      }
      if (!bytes.subarray(0, 6).equals(Buffer.from("[\n  {\n")) || !/\n {2}\}\n\]\s*$/.test(bytes.toString("latin1", bytes.length - 16))) return null;
      for (let at = bytes.indexOf(needle); at >= 0; ) {
        const from = bytes.lastIndexOf(start, at), to = bytes.indexOf(end, at);
        if (from < 0 || to < 0) return null;
        out.push(JSON.parse(bytes.toString("utf8", from, to + end.length)));
        at = bytes.indexOf(needle, to);
      }
      return out;
    });
  }
  readIndex(kind, directory, single, skippedNames, each, restart) {
    const schema = SCHEMAS[kind];
    const version = this.schemaVersion();
    const file = join2(directory.lexical, single);
    const take = (stored) => {
      const raw = this.migrate(kind, stored, version);
      const r = schema.safeParse(raw);
      if (r.success) each(withUnknown(kind, r.data, raw));
      else {
        skippedNames.set(single, problem(r.error));
        console.warn(`[hunch] skipping invalid ${kind} record: ${r.error.issues[0]?.message}`);
      }
    };
    let arr;
    let raised = null;
    try {
      if ((this.lstatOrMissing(file)?.size ?? 0) > INDEX_READ_BYTES) {
        if (this.eachRawIndexRecord(directory, file, this.maxBytes(kind), (raw) => {
          try {
            take(raw);
          } catch (error) {
            raised = { error };
            throw error;
          }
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
      skippedNames.set(single, oneLine(e.message));
      console.warn(`[hunch] skipping corrupt ${kind}/${single}: ${e.message}`);
      return;
    }
    for (const raw of Array.isArray(arr) ? arr : []) take(raw);
  }
  /** Uncached disk read + validate. Invalid records are skipped with a warning
   *  rather than crashing the whole load. */
  readAllFromDisk(kind) {
    const skippedNames = /* @__PURE__ */ new Map();
    this.skippedNames.set(kind, skippedNames);
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return [];
    const schema = SCHEMAS[kind];
    const out = [];
    const version = this.schemaVersion();
    const single = SINGLE_FILE[kind];
    if (single) {
      this.readIndex(kind, directory, single, skippedNames, (record) => out.push(record), () => {
        out.length = 0;
      });
      return out;
    }
    const names = this.jsonFileNames(kind);
    const present = new Set(names);
    const seenMisnamed = /* @__PURE__ */ new Set();
    for (const name of names) {
      let raw;
      try {
        const text = this.readContainedFile(directory, join2(directory.lexical, name), this.maxBytes(kind));
        if (text === null) continue;
        if (text.trim() === "") continue;
        raw = JSON.parse(text);
      } catch (e) {
        skippedNames.set(name, oneLine(e.message));
        console.warn(`[hunch] skipping corrupt ${kind}/${name}: ${e.message}`);
        continue;
      }
      raw = this.migrate(kind, raw, version);
      const r = schema.safeParse(raw);
      if (!r.success) {
        skippedNames.set(name, problem(r.error));
        console.warn(`[hunch] skipping invalid ${kind}/${name}: ${r.error.issues[0]?.message}`);
        continue;
      }
      const id = r.data.id;
      if (typeof id === "string" && `${id}.json` !== name) {
        if (present.has(`${id}.json`) || seenMisnamed.has(id)) {
          console.warn(`[hunch] skipping stray copy ${kind}/${name}: its record id ${id} belongs in ${id}.json`);
          continue;
        }
        console.warn(`[hunch] ${kind}/${name} holds record ${id}; expected file name ${id}.json`);
        seenMisnamed.add(id);
      }
      if (kind === "findings" && isOwnMeasurement(r.data)) continue;
      out.push(withUnknown(kind, r.data, raw));
    }
    return out;
  }
  /** Run `fn` while no other process does the same for `kind`: for a check that must still hold
   *  when the record it allows is written. */
  exclusively(kind, fn) {
    return this.withSingleFileLock(kind, this.safeKindDirectory(kind, true), () => {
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
  withSingleFileLock(kind, directory, fn) {
    const lock = join2(directory.lexical, ".rmw-lock");
    const giveUpAt = Date.now() + 15e3;
    let deadline = Date.now() + 2e3;
    let holder, judgeAt = 0;
    const nonce = randomBytes(8).toString("hex");
    const createdAt = /* @__PURE__ */ new Map();
    const probe = this.lockOpts.startedAt ?? processStartedAt;
    const startedAt = (pid) => {
      if (!createdAt.has(pid)) createdAt.set(pid, probe(pid));
      return createdAt.get(pid);
    };
    for (; ; ) {
      try {
        mkdirSync(lock);
        heldLockNonces.add(nonce);
        try {
          const start = selfStartToken();
          writeFileAtomic(join2(lock, "owner.tmp.json"), JSON.stringify({ pid: process.pid, host: hostname(), nonce, at: (/* @__PURE__ */ new Date()).toISOString(), ...start !== null ? { start } : {} }));
        } catch (error) {
          try {
            rmSync(lock, { recursive: true, force: true });
          } catch {
          }
          heldLockNonces.delete(nonce);
          throw new Error(`[hunch] could not record ownership for the ${kind} index lock: ${error.message}`, { cause: error });
        }
        break;
      } catch (error) {
        if (!lockIsTaken(error)) throw error;
        let held = lockIdentity(lock);
        if (held !== holder || Date.now() >= judgeAt) {
          if (rmwLockIsStale(lock, startedAt) && takeOverRmwLock(lock, startedAt)) continue;
          judgeAt = Date.now() + 200;
          held = lockIdentity(lock);
        }
        if (held !== holder) deadline = Math.min(Date.now() + 2e3, giveUpAt);
        holder = held;
        if (Date.now() >= deadline) throw new Error(`[hunch] timed out acquiring the ${kind} index lock (still held: ${lock}, ${lockState(lock)})`, { cause: error });
        Atomics.wait(RMW_LOCK_WAITER, 0, 0, 25);
      }
    }
    try {
      return fn();
    } finally {
      try {
        let foreign = false;
        try {
          const current = readRmwOwner(lock);
          foreign = current?.nonce !== void 0 && current.nonce !== nonce;
        } catch {
        }
        if (!foreign) removeLockDir(lock);
      } catch {
      } finally {
        heldLockNonces.delete(nonce);
      }
    }
  }
  /** A record carrying v4 data (draft status, run/session link, challenge) raises a v3
   *  manifest to v4, so an older build gets the "newer schema" signal instead of silently
   *  dropping a status it cannot parse. Only v3 -> v4: raising an older manifest would
   *  skip the v2/v3 migrations of its other records. The v4 migration only adds
   *  optional nullable fields, so the remaining unmigrated records still load. */
  raiseManifestForV4(kind, record) {
    if (kind !== "constraints" && kind !== "decisions") return;
    const r = record;
    if (r.status !== "draft" && !r.source_session && !r.source_run && !r.challenge) return;
    if (SCHEMA_VERSION < 4 || this.schemaVersion() !== 3) return;
    const hunch = this.safeHunchDirectory(true);
    this.writeContainedFile(hunch, this.paths.manifest, JSON.stringify({ schema_version: 4 }, null, 2) + "\n", MAX_JSON_MANIFEST_BYTES);
  }
  /** A record on its way to disk, without the passwords and keys in it. A text the file already
   *  has stays as it is: saving a record again changes nothing nobody asked for. */
  withoutSecrets(kind, record) {
    if (!WORDS.has(kind)) return record;
    const found = /* @__PURE__ */ new Set();
    const clean = recordWithoutSecrets(record, found);
    if (!found.size) return record;
    let kept;
    try {
      this.assertSafeRecordId(record.id);
      const directory = this.safeKindDirectory(kind, false);
      const text = directory && this.readContainedFile(directory, this.fileFor(kind, record.id), this.maxBytes(kind));
      if (text) kept = textsOf(JSON.parse(text));
    } catch {
    }
    const left = kept ? /* @__PURE__ */ new Set() : found;
    const out = kept ? recordWithoutSecrets(record, left, kept) : clean;
    noteLeftOut(left);
    return out;
  }
  /** Write a single record (validated) to its JSON file / into the index array.
   *  `asIs`: a record that only changes place keeps every byte. */
  put(kind, record, opts = {}) {
    this.writeGuard?.(kind);
    record = withSignoffMark(kind, record);
    const schema = SCHEMAS[kind];
    const parsed = schema.parse(record);
    const validated = opts.asIs ? parsed : this.withoutSecrets(kind, parsed);
    this.raiseManifestForV4(kind, validated);
    const single = SINGLE_FILE[kind];
    if (!single) this.assertSafeRecordId(validated.id);
    const directory = this.safeKindDirectory(kind, true);
    if (single) {
      this.withSingleFileLock(kind, directory, () => {
        const f = this.fileFor(kind, validated.id);
        const all = this.readRawArray(kind, directory, f);
        const arr = all.filter((r) => r?.id !== validated.id);
        arr.push(forDisk(kind, validated, record, all.find((r) => r?.id === validated.id)));
        arr.sort((a, b) => String(a?.id).localeCompare(String(b?.id)));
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
  storedRaw(kind, directory, file) {
    if (!fieldsOf(kind)) return null;
    try {
      const text = this.readContainedFile(directory, file, this.maxBytes(kind));
      return text?.trim() ? this.migrate(kind, JSON.parse(text), this.schemaVersion()) : null;
    } catch {
      return null;
    }
  }
  /** Write a new per-record file, or return null when a file for that id already exists.
   *  Unlike put, a run that loses a race can't replace what the winner wrote. */
  create(kind, record, opts = {}) {
    if (SINGLE_FILE[kind]) throw new Error(`[hunch] create is for per-record kinds, not ${kind}`);
    this.writeGuard?.(kind);
    const parsed = SCHEMAS[kind].parse(record);
    const validated = opts.asIs ? parsed : this.withoutSecrets(kind, parsed);
    this.assertSafeRecordId(validated.id);
    const directory = this.safeKindDirectory(kind, true);
    const text = encode(forDisk(kind, validated, record));
    if (!this.writeContainedFile(directory, this.fileFor(kind, validated.id), text, this.maxBytes(kind), true)) return null;
    this.kept?.note(kind, validated.id, text, this.schemaVersion(), true);
    this.invalidate(kind);
    return validated;
  }
  /** Bulk replace all records of a kind (used by the extractor for symbols/edges). */
  replaceAll(kind, records) {
    this.writeGuard?.(kind);
    const schema = SCHEMAS[kind];
    const single = SINGLE_FILE[kind];
    if (single) {
      this.invalidate(kind);
      const directory2 = this.safeKindDirectory(kind, true);
      const sorted = [...records].sort((a, b) => String(a.id).localeCompare(String(b.id)));
      this.withSingleFileLock(kind, directory2, () => {
        this.writeIndexFile(directory2, this.fileFor(kind, "index"), sorted, this.maxBytes(kind), (r) => schema.parse(r));
      });
      return;
    }
    const validated = records.map((r) => forDisk(kind, schema.parse(r), r));
    for (const record of validated) this.assertSafeRecordId(String(record.id));
    this.invalidate(kind);
    const directory = this.safeKindDirectory(kind, true);
    const existing = this.jsonFileNames(kind);
    for (const name of existing) {
      this.validateExistingFile(directory, join2(directory.lexical, name), this.maxBytes(kind));
    }
    const keep = new Set(validated.map((r) => `${r.id}.json`));
    for (const r of validated) {
      const id = r.id;
      this.writeContainedFile(directory, this.fileFor(kind, id), encode(r), this.maxBytes(kind));
    }
    for (const name of existing) {
      if (keep.has(name)) continue;
      this.removeContainedFile(directory, join2(directory.lexical, name), this.maxBytes(kind));
      this.kept?.forget(kind, name.slice(0, -".json".length));
    }
  }
  /** Read a single-file index as a raw array (no validation). Missing/empty → [].
   *  A non-empty file that fails to parse, or parses to something other than an
   *  array, THROWS — we must never silently treat a corrupt index as empty and then
   *  rewrite it, which would flatten every existing record. (`hunch index` rebuilds
   *  from scratch via replaceAll to recover.) */
  readRawArray(kind, directory, f) {
    const text = this.readContainedFile(directory, f, this.maxBytes(kind));
    if (text === null) return [];
    if (!text.trim()) return [];
    const recover = kind === "symbols" || kind === "edges" || kind === "resources" ? "Fix or remove it, then re-run `hunch index`." : "Fix it, or restore it from git history (or the overlay's remote); removing it loses these records.";
    let v;
    try {
      v = JSON.parse(text);
    } catch (e) {
      throw new Error(`refusing to rewrite ${f}: the existing index is not valid JSON (${e.message}). ${recover}`);
    }
    if (!Array.isArray(v)) throw new Error(`refusing to rewrite ${f}: the existing index is not a JSON array. ${recover}`);
    return v;
  }
  get(kind, id) {
    return this.loadAll(kind).find((r) => r.id === id);
  }
  /** Direct authoritative state lookup. No directory enumeration or stale cache;
   * migration precedes validation and corrupt files fail closed. */
  getDirect(kind, id) {
    const file = this.fileFor(kind, id);
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return void 0;
    const text = this.readContainedFile(directory, file, this.maxBytes(kind));
    if (text === null || text.trim() === "") return void 0;
    const record = SCHEMAS[kind].parse(this.migrate(kind, JSON.parse(text), this.schemaVersion()));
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
  rawRecordCount(kind) {
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return 0;
    const single = SINGLE_FILE[kind];
    if (single) return this.readRawArray(kind, directory, join2(directory.lexical, single)).length;
    let count = 0;
    for (const name of this.jsonFileNames(kind)) {
      const text = this.readContainedFile(directory, join2(directory.lexical, name), this.maxBytes(kind));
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
  rawRecordFiles(kind) {
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return [];
    const single = SINGLE_FILE[kind];
    const out = [];
    for (const name of single ? [single] : this.jsonFileNames(kind)) {
      const file = join2(directory.lexical, name);
      let text;
      try {
        text = this.readContainedFile(directory, file, this.maxBytes(kind));
      } catch (error) {
        out.push({ file, text: "", error: error.message });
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
  hasRecordFile(kind, id) {
    if (SINGLE_FILE[kind]) return this.rawIdCount(kind, id) > 0;
    const file = this.fileFor(kind, id);
    try {
      lstatSync2(file);
      return true;
    } catch {
      return false;
    }
  }
  /** Whether the canonical file for this id is a 0-byte merge tombstone: an
   *  intentional absence ("deleted by merge"), not an unreadable or corrupt file.
   *  Always false for single-file kinds and when the file is missing. */
  hasTombstone(kind, id) {
    if (SINGLE_FILE[kind]) return false;
    try {
      const st = lstatSync2(this.fileFor(kind, id));
      return st.isFile() && st.size === 0;
    } catch {
      return false;
    }
  }
  /** How many raw entries of a single-file index carry this id, valid or not
   *  (delete() removes them all, put() replaces them all). Per-record kinds hold at
   *  most one canonical file, so they answer 0 or 1. A corrupt index throws. */
  rawIdCount(kind, id) {
    const single = SINGLE_FILE[kind];
    if (!single) return this.hasRecordFile(kind, id) ? 1 : 0;
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return 0;
    return this.readRawArray(kind, directory, join2(directory.lexical, single)).filter((r) => r?.id === id).length;
  }
  /** Remove a record (used by the curate/reject flow). Returns true if removed.
   *  For single-file kinds we operate on the RAW JSON array (not the validating
   *  loader) so deleting one record can't silently drop schema-invalid siblings. */
  delete(kind, id) {
    const single = SINGLE_FILE[kind];
    if (single) {
      const directory2 = this.safeKindDirectory(kind, false);
      if (!directory2) return false;
      return this.withSingleFileLock(kind, directory2, () => {
        const f2 = this.fileFor(kind, "index");
        const arr = this.readRawArray(kind, directory2, f2);
        if (!this.validateExistingFile(directory2, f2, this.maxBytes(kind))) return false;
        const next = arr.filter((r) => r?.id !== id);
        if (next.length === arr.length) return false;
        this.writeIndexFile(directory2, f2, next, this.maxBytes(kind));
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
  dropAll(kind) {
    for (const e of this.kept?.records(kind) ?? []) this.kept.forget(kind, e.path.slice(kind.length + 1, -".json".length));
    const directory = this.safeKindDirectory(kind, false);
    if (!directory) return 0;
    const names = this.jsonFileNames(kind);
    for (const name of names) {
      this.validateExistingFile(directory, join2(directory.lexical, name), this.maxBytes(kind));
    }
    for (const name of names) {
      this.removeContainedFile(directory, join2(directory.lexical, name), this.maxBytes(kind));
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
  persistMigration() {
    let migrated = 0;
    let skipped = 0;
    let invalid = 0;
    this.cache.clear();
    const version = this.schemaVersion();
    for (const kind of ENTITY_KINDS) {
      const directory = this.safeKindDirectory(kind, false);
      if (!directory) continue;
      const pending = hasPendingMigration(kind, version);
      const fail = () => {
        if (pending) skipped++;
        else invalid++;
      };
      const single = SINGLE_FILE[kind];
      if (single) {
        const f = join2(directory.lexical, single);
        let arr;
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
        const kept = [];
        for (const raw of arr) {
          const r = this.tryMigrate(kind, raw, version);
          if (r.success) {
            kept.push(r.data);
            migrated++;
          } else {
            kept.push(raw);
            fail();
          }
        }
        this.writeIndexFile(directory, f, kept, this.maxBytes(kind));
      } else {
        for (const name of this.jsonFileNames(kind)) {
          const p = join2(directory.lexical, name);
          let raw;
          try {
            const text = this.readContainedFile(directory, p, this.maxBytes(kind));
            if (text === null) continue;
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
            fail();
          }
        }
      }
    }
    return { migrated, skipped, invalid, version: skipped ? version : SCHEMA_VERSION };
  }
  /** Migrate + validate one raw record for persistMigration; a throwing migration
   *  step counts as a failure, so the record stays in its original shape. */
  tryMigrate(kind, raw, version) {
    try {
      const now = this.migrate(kind, raw, version);
      const r = SCHEMAS[kind].safeParse(now);
      return r.success ? { success: true, data: { ...r.data, ...unknownFields(kind, now) } } : { success: false };
    } catch {
      return { success: false };
    }
  }
};

export {
  storeArtifactPath,
  readStoreArtifact,
  selfStartToken,
  startTokenOf,
  ownerInstance,
  heldLockNonces,
  judgeSameHostOwner,
  processStartedAt,
  createdAfterLock,
  IndexTooLargeError,
  MAX_JSON_RECORD_BYTES,
  MAX_JSON_INDEX_BYTES,
  MAX_JSON_MANIFEST_BYTES,
  MAX_JSON_DIRECTORY_ENTRIES_PER_KIND,
  JsonStore
};
