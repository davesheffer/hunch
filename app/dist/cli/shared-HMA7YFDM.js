import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  compareCodeUnits,
  edgeId,
  resourceId,
  resourceRelationshipId,
  shortHash
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";

// src/core/io.ts
import { closeSync, fchmodSync, fsyncSync, linkSync, lstatSync, openSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
var counter = 0;
var captureLog = /* @__PURE__ */ new Set();
var captureLogSuppressed = 0;
var CAPTURE_LOG_LIMIT = 1e4;
function noteFileWrite(file) {
  if (captureLogSuppressed !== 0) return;
  if (captureLog.size >= CAPTURE_LOG_LIMIT) captureLog.clear();
  captureLog.add(resolve(file));
}
function withoutCaptureLog(fn) {
  captureLogSuppressed++;
  try {
    return fn();
  } finally {
    captureLogSuppressed--;
  }
}
function takeCaptureWrites(underDir) {
  const base = resolve(underDir);
  const taken = [];
  for (const path of captureLog) {
    const rel = relative(base, path);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) continue;
    captureLog.delete(path);
    taken.push(rel.replace(/\\/g, "/"));
  }
  return taken;
}
var memoryHomes = /* @__PURE__ */ new Map();
function guardMemoryHome(dir, clone, refusal) {
  let real = resolve(dir);
  try {
    real = realpathSync(dir);
  } catch {
  }
  for (const path of /* @__PURE__ */ new Set([resolve(dir), real])) {
    const known = memoryHomes.get(path);
    if (known) known.set(clone, refusal);
    else memoryHomes.set(path, /* @__PURE__ */ new Map([[clone, refusal]]));
  }
}
function memoryWriteRefusal(file) {
  if (!memoryHomes.size) return null;
  const path = resolve(file);
  for (let dir = path; ; dir = dirname(dir)) {
    const asked = memoryHomes.get(dir);
    if (asked) {
      const rel = relative(dir, path).replace(/\\/g, "/");
      for (const refusal of asked.values()) {
        const why = refusal(rel);
        if (why) return why;
      }
    }
    if (dirname(dir) === dir) return null;
  }
}
function admitMemoryWrite(file) {
  const why = memoryWriteRefusal(file);
  if (why) throw new Error(why);
}
var renameRetryDelaysMs = [10, 20, 40, 80];
var renameRetryWaiter = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
function writeFileAtomic(file, data) {
  admitMemoryWrite(file);
  const tmp = `${file}.tmp${process.pid}.${counter++}`;
  let mode;
  try {
    const existing = lstatSync(file);
    if (existing.isFile()) mode = existing.mode & 511;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  writeFileAtomicTmp(tmp, data, mode);
  try {
    renameWithContentionRetry(tmp, file);
  } catch (e) {
    cleanupTmp(tmp);
    throw e;
  }
  noteFileWrite(file);
  fsyncDirBestEffort(dirname(file));
}
function fsyncDirBestEffort(dir) {
  try {
    const fd = openSync(dir, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
  }
}
function renameWithContentionRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const delayMs = renameRetryDelaysMs[attempt];
      if (delayMs === void 0 || !isRenameContention(error)) throw error;
      Atomics.wait(renameRetryWaiter, 0, 0, delayMs);
    }
  }
}
var LOCK_RELEASE_MS = 1200;
function removeLockDir(lock) {
  const giveUpAt = Date.now() + LOCK_RELEASE_MS;
  for (; ; ) {
    try {
      rmSync(lock, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() >= giveUpAt || !(isRenameContention(error) || error.code === "ENOTEMPTY")) throw error;
      Atomics.wait(renameRetryWaiter, 0, 0, 3 + Math.random() * 12);
    }
  }
}
function isRenameContention(error) {
  const code = error.code;
  return code === "EPERM" || code === "EBUSY" || code === "EACCES";
}
function writeFileAtomicIfAbsent(file, data) {
  admitMemoryWrite(file);
  const tmp = `${file}.tmp${process.pid}.${counter++}`;
  writeFileAtomicTmp(tmp, data);
  try {
    linkSync(tmp, file);
    noteFileWrite(file);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  } finally {
    cleanupTmp(tmp);
  }
}
function writeFileAtomicTmp(tmp, data, mode) {
  const fd = openSync(tmp, "wx", mode ?? 438);
  const parts = typeof data === "string" || data instanceof Uint8Array ? [data] : data;
  try {
    const write = (data2) => {
      writeFileSync(fd, data2);
    };
    try {
      for (const part of parts) write(part);
      if (mode !== void 0) fchmodSync(fd, mode);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    cleanupTmp(tmp);
    throw error;
  }
}
function cleanupTmp(p) {
  try {
    rmSync(p, { force: true });
    return;
  } catch {
  }
  Atomics.wait(renameRetryWaiter, 0, 0, 50);
  try {
    rmSync(p, { force: true });
  } catch (e) {
    console.warn(`[hunch] temp file left behind (its published target keeps nlink=2 until it is removed): ${p} (${e.message})`);
  }
}
var LEFTOVER = /\.tmp(\d+)\.\d+$/;
var HOUR_MS = 60 * 60 * 1e3;
function mayBeAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}
function sweepLeftoverWrites(dirs, now = Date.now()) {
  let removed = 0;
  for (const dir of dirs) {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const pid = Number(LEFTOVER.exec(name)?.[1] ?? 0);
      if (!pid) continue;
      try {
        const file = join(dir, name);
        const stat = lstatSync(file);
        if (!stat.isFile() || now - stat.mtimeMs < (mayBeAlive(pid) ? 24 : 1) * HOUR_MS) continue;
        rmSync(file, { force: true });
        removed++;
      } catch {
      }
    }
  }
  return removed;
}
function sameBytesRewriteIsNoop(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) return false;
    if (typeof process.getuid === "function" && (stat.uid !== process.getuid() || stat.gid !== process.getgid?.())) return false;
    return true;
  } catch {
    return false;
  }
}
function lockIsTaken(error) {
  const { code } = error;
  return code === "EEXIST" || code === "EPERM";
}
function cannotWriteIn(dir) {
  const probe = join(dir, `probe.tmp-${process.pid}`);
  try {
    writeFileAtomic(probe, "");
    rmSync(probe, { force: true });
    return false;
  } catch (e) {
    return ["EROFS", "EACCES"].includes(e.code ?? "");
  }
}

// src/core/stateCanonical.ts
import { createHash } from "node:crypto";
function canonicalize(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("canonical form rejects non-finite numbers");
    return value;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort(compareCodeUnits)) {
      if (key === "__proto__") throw new Error("canonical form rejects reserved key __proto__");
      const v = value[key];
      if (v !== void 0) out[key] = canonicalize(v);
    }
    return out;
  }
  throw new Error(`canonical form rejects ${typeof value}`);
}
function stateHash(value) {
  return `sha256:${createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex")}`;
}
function sameCanonical(a, b) {
  try {
    return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
  } catch {
    return false;
  }
}

// src/core/fieldProvenance.ts
function fieldCitationValue(content, selector) {
  if (selector.kind === "text") {
    const points = Array.from(content);
    if (!Number.isInteger(selector.start) || !Number.isInteger(selector.end) || selector.start < 0 || selector.end <= selector.start || selector.end > points.length) throw new Error("text citation range must be nonempty and within the content's Unicode code points");
    return points.slice(selector.start, selector.end).join("");
  }
  if (!/^(?:\/(?:[^~/]|~[01])*)*$/.test(selector.path)) throw new Error("citation path must be an escaped JSON Pointer");
  let value;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error("JSON field citations require JSON content");
  }
  for (const encoded of selector.path === "" ? [] : selector.path.slice(1).split("/")) {
    const key = encoded.replace(/~1/g, "/").replace(/~0/g, "~");
    if (value === null || typeof value !== "object" || Array.isArray(value) && !/^(0|[1-9][0-9]*)$/.test(key) || !Object.hasOwn(value, key)) throw new Error(`citation path ${selector.path} does not name an existing field`);
    value = value[key];
  }
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error("JSON field citations must name a scalar value, not an object or array");
}
function assertFieldProvenance(record) {
  if (!record.field_provenance) return;
  const dependencies = new Set(record.dependencies.map(stateHash));
  const selectors = /* @__PURE__ */ new Set();
  for (const [index, citation] of record.field_provenance.entries()) {
    try {
      const key = stateHash(citation.selector);
      if (selectors.has(key)) throw new Error("duplicate citation selector; combine its dependency hashes in one entry");
      selectors.add(key);
      const value = fieldCitationValue(record.content, citation.selector);
      if (stateHash(value) !== citation.value_hash) throw new Error("citation value_hash does not match the selected content; rebuild the citation after editing");
      if (new Set(citation.dependency_hashes).size !== citation.dependency_hashes.length) throw new Error("duplicate citation dependency hash");
      if (!citation.dependency_hashes.length || citation.dependency_hashes.some((hash) => !dependencies.has(hash))) throw new Error("every citation dependency_hash must name an existing summary dependency");
    } catch (error) {
      throw new Error(`field_provenance[${index}]: ${error.message}`);
    }
  }
}
function fieldCitationText(record) {
  if (!record.field_provenance?.length) return "";
  const dependencies = new Map(record.dependencies.map((dep) => [stateHash(dep), dep]));
  const source = (dep) => !dep ? "unavailable source" : dep.kind === "external" ? `${dep.ref.system} ${dep.ref.object_type}:${dep.ref.object_key}` : dep.kind === "record" ? `record ${dep.id}${dep.scope ? ` in ${dep.scope.kind}/${dep.scope.id}` : ""}` : `schema ${dep.name}`;
  const lines = record.field_provenance.slice(0, 8).map((citation) => {
    const selector = citation.selector;
    const target = selector.kind === "text" ? `text ${selector.start}\u2013${selector.end} (Unicode code points)` : `field ${selector.path || "(root)"}`;
    const value = JSON.stringify(fieldCitationValue(record.content, selector));
    const sources = citation.dependency_hashes.slice(0, 4).map((hash) => source(dependencies.get(hash)).slice(0, 200)).join("; ");
    return `    ${target}: ${value.slice(0, 200)}${value.length > 200 ? "\u2026" : ""} \u2190 ${sources}${citation.dependency_hashes.length > 4 ? "; more sources in structured record" : ""}`;
  });
  return `
    Writer-supplied field citations (traceability, not verified support or freshness):
${lines.join("\n")}${record.field_provenance.length > 8 ? "\n    More citations in structured record." : ""}`;
}

// src/core/provenance.ts
var ProvenanceSchema = external_exports.object({
  source: external_exports.string().describe("e.g. extracted | inferred | llm_draft | human_confirmed | test_failure+llm | derived"),
  confidence: external_exports.number().min(0).max(1),
  evidence: external_exports.array(external_exports.string()).default([]).describe("file paths, commit ids, test ids backing the claim"),
  last_verified: external_exports.string().optional().describe("ISO timestamp of last re-validation"),
  // Two people rewrote the same words before syncing: the merge kept one text and this holds the other.
  other_edits: external_exports.array(external_exports.object({ field: external_exports.string(), text: external_exports.string() })).optional().describe("text a merge did not keep, until someone settles it")
});
var SENSITIVE_METADATA_KEY = /(^|[_-])(authorization|bearer|credential|password|passwd|private[_-]?key|secret|token|api[_-]?key)($|[_-])/i;
var SENSITIVE_ASSIGNMENT = /\b(authorization|password|passwd|private[_-]?key|secret|access[_-]?token|refresh[_-]?token|api[_-]?key)\s*[:=]\s*[^\s,;]{4,}/i;
var PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i;
var BEARER_VALUE = /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}/i;
function isCredentialFreeText(value) {
  if (PRIVATE_KEY_BLOCK.test(value) || BEARER_VALUE.test(value) || SENSITIVE_ASSIGNMENT.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    for (const [key] of url.searchParams) if (SENSITIVE_METADATA_KEY.test(key)) return false;
  } catch {
  }
  return true;
}
var BARE_SECRET = /(?:^|[^A-Za-z0-9])(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/;
function isCredentialFreeValue(value) {
  return isCredentialFreeText(value) && !BARE_SECRET.test(value);
}

// src/core/workspace.ts
var WORKSPACE_SCHEMA_VERSION = "hunch.workspace/1";
var MAX_WORKTREES = 512;
var MAX_BRANCHES = 4096;
var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
var SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var MACHINE_ID = /^mac_[0-9a-f]{32}$/;
var MACHINE_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function isSafeBranchName(name) {
  if (!name || name.length > 256) return false;
  if (name.startsWith("-") || name.startsWith("/") || name.endsWith("/") || name.startsWith(".") || name.endsWith(".")) return false;
  if (name.includes("..") || name.includes("@{") || name.includes("//") || name.endsWith(".lock") || name === "@") return false;
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(name)) return false;
  return !name.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock"));
}
var BranchName = external_exports.string().refine(isSafeBranchName, { message: "branch name must be a git-valid, flag-free ref" });
var UpstreamName = external_exports.string().max(320).refine((v) => {
  const slash = v.indexOf("/");
  return slash > 0 && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v.slice(0, slash)) && isSafeBranchName(v.slice(slash + 1));
}, { message: "upstream must be <remote>/<branch>" });
var CONTROL_CHARS = /[\x00-\x1f\x7f-\x9f]/;
var credentialFree = (label, max) => external_exports.string().min(1).max(max).refine((v) => !CONTROL_CHARS.test(v), { message: `${label} must not contain control characters or newlines` }).refine(isCredentialFreeValue, { message: `${label} must not carry credential material` });
var WorkspaceWorktreeSchema = external_exports.object({
  /** Stable, path-free handle (hash of the path) so branches can point at a worktree in
   *  `branches` publish mode, where the path itself is omitted. */
  id: external_exports.string().regex(/^wt_[0-9a-f]{8}$/),
  path: credentialFree("worktree path", 1024).nullable(),
  branch: BranchName.nullable(),
  head: external_exports.string().regex(SHA),
  is_main: external_exports.boolean(),
  /** null = could not be determined (the path no longer exists). */
  dirty: external_exports.boolean().nullable(),
  locked: external_exports.boolean(),
  prunable: external_exports.boolean(),
  last_commit_at: external_exports.string().regex(ISO).nullable()
}).strict();
var MERGED_STATUSES = ["merged", "unmerged", "no-commits", "unknown"];
var MERGED_METHODS = ["ancestry", "squash", "rebase"];
var MergedVerdictSchema = external_exports.object({
  status: external_exports.enum(MERGED_STATUSES),
  method: external_exports.enum(MERGED_METHODS).nullable(),
  evidence: external_exports.array(external_exports.string().max(256).refine((v) => !CONTROL_CHARS.test(v), { message: "verdict evidence must not contain control characters or newlines" }).refine(isCredentialFreeValue, { message: "verdict evidence must not carry credential material" })).max(8),
  /** The pull request that landed a merged branch, read from the LOCAL merge / squash commit
   *  subject ("Merge pull request #N from …", "… (#N)") — never fetched from a forge. */
  pr: external_exports.number().int().min(1).max(1e8).optional()
}).strict().superRefine((v, ctx) => {
  if (v.status === "merged" !== (v.method !== null)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "a merged verdict names its method; any other verdict has none" });
  }
  if (v.pr !== void 0 && v.status !== "merged") {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["pr"], message: "only a merged verdict can name a pull request" });
  }
});
var WorkspaceBranchSchema = external_exports.object({
  name: BranchName,
  head: external_exports.string().regex(SHA),
  is_default: external_exports.boolean(),
  upstream: UpstreamName.nullable(),
  upstream_gone: external_exports.boolean(),
  ahead: external_exports.number().int().min(0).max(1e6).nullable(),
  behind: external_exports.number().int().min(0).max(1e6).nullable(),
  last_commit_at: external_exports.string().regex(ISO).nullable(),
  /** The worktree (by id) checked out on this branch, if any. */
  worktree: external_exports.string().regex(/^wt_[0-9a-f]{8}$/).nullable(),
  merged: MergedVerdictSchema
}).strict();
var WorkspaceSchema = external_exports.object({
  schema: external_exports.literal(WORKSPACE_SCHEMA_VERSION),
  id: external_exports.string().regex(/^ws_[0-9a-f]{12}$/),
  machine: external_exports.object({
    id: external_exports.string().regex(MACHINE_ID),
    label: external_exports.string().regex(MACHINE_LABEL),
    platform: external_exports.string().regex(/^[a-z0-9]{1,16}$/)
  }).strict(),
  /** The existing privacy-safe repository label (`stableRepositoryName`): a digest of the
   *  canonical fetch remote, never a URL or a path. */
  repository: credentialFree("repository label", 256),
  publish: external_exports.enum(["full", "branches"]),
  observed_at: external_exports.string().regex(ISO),
  fetched_at: external_exports.string().regex(ISO).nullable(),
  default_branch: external_exports.object({ name: BranchName, ref: UpstreamName.or(BranchName), head: external_exports.string().regex(SHA) }).strict().nullable(),
  worktrees: external_exports.array(WorkspaceWorktreeSchema).max(MAX_WORKTREES),
  branches: external_exports.array(WorkspaceBranchSchema).max(MAX_BRANCHES),
  provenance: ProvenanceSchema
}).strict().superRefine((record, ctx) => {
  if (record.id !== workspaceId(record.machine.id)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["id"], message: "workspace id must derive from the machine id" });
  }
  if (record.publish === "branches" && record.worktrees.some((w) => w.path !== null)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["worktrees"], message: "branches publish mode carries no worktree paths" });
  }
  const worktreeIds = new Set(record.worktrees.map((w) => w.id));
  if (worktreeIds.size !== record.worktrees.length) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["worktrees"], message: "worktree ids must be unique" });
  }
  const names = /* @__PURE__ */ new Set();
  for (const [index, branch] of record.branches.entries()) {
    if (names.has(branch.name)) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["branches", index], message: "branch names must be unique" });
    names.add(branch.name);
    if (branch.worktree !== null && !worktreeIds.has(branch.worktree)) {
      ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["branches", index, "worktree"], message: "branch points at a worktree this record does not carry" });
    }
  }
  if (record.provenance.evidence.length > 64 || record.provenance.evidence.some((e) => e.length > 512 || !isCredentialFreeValue(e))) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["provenance"], message: "workspace provenance must remain bounded and credential-free" });
  }
});
function workspaceId(machineId) {
  return "ws_" + machineId.replace(/^mac_/, "").slice(0, 12);
}
function worktreeId(path) {
  return "wt_" + shortHash(path, 8);
}
function withPublishMode(record, publish) {
  if (record.publish === publish) return record;
  return WorkspaceSchema.parse({
    ...record,
    publish,
    worktrees: record.worktrees.map((w) => ({ ...w, path: publish === "full" ? w.path : null }))
  });
}
function sameWorkspaceContent(a, b) {
  const strip = (w) => JSON.stringify({ ...w, observed_at: null, fetched_at: null });
  return strip(a) === strip(b);
}
var DEFAULT_STALE_AFTER_DAYS = 7;
function isUnverified(record, opts = {}) {
  const now = (opts.now ?? /* @__PURE__ */ new Date()).getTime();
  const days = opts.staleAfterDays ?? DEFAULT_STALE_AFTER_DAYS;
  const observed = Date.parse(record.observed_at);
  return !Number.isFinite(observed) || now - observed > days * 864e5;
}
function latestPerMachine(records) {
  const byMachine = /* @__PURE__ */ new Map();
  for (const r of records) {
    const prev = byMachine.get(r.machine.id);
    if (!prev || Date.parse(r.observed_at) > Date.parse(prev.observed_at)) byMachine.set(r.machine.id, r);
  }
  return [...byMachine.values()].sort((a, b) => a.machine.label.localeCompare(b.machine.label));
}
function worktreeRows(records, opts = {}) {
  const rows = [];
  for (const r of latestPerMachine(records)) {
    const unverified = isUnverified(r, opts);
    for (const w of r.worktrees) {
      rows.push({
        machine: r.machine.label,
        worktree_id: w.id,
        path: w.path,
        branch: w.branch,
        head: w.head,
        dirty: w.dirty,
        locked: w.locked,
        prunable: w.prunable,
        last_commit_at: w.last_commit_at,
        seen_at: r.observed_at,
        unverified
      });
    }
  }
  return rows;
}
function daysIdle(iso, now) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor((now.getTime() - t) / 864e5) : null;
}
function recommendAction(row, opts = {}) {
  const now = opts.now ?? /* @__PURE__ */ new Date();
  const staleDays = opts.staleAfterDays ?? DEFAULT_STALE_AFTER_DAYS;
  const suffix = row.unverified_on.length ? ` (unverified: ${row.unverified_on.join(", ")})` : "";
  if (row.is_default) return "keep: default branch";
  if (row.heads.length > 1) return `review: local heads differ across ${row.machines.join(", ")}${suffix}`;
  if (row.merged.status === "merged") {
    if (row.dirty_on.length) return `keep: dirty worktree on ${row.dirty_on.join(", ")}${suffix}`;
    const parts = [`delete local on ${row.machines.join(", ")}`];
    if (row.worktree_on.length) parts.push(`prune worktree on ${row.worktree_on.join(", ")}`);
    return parts.join("; ") + suffix;
  }
  const dirty = row.dirty_on.length ? `; dirty worktree on ${row.dirty_on.join(", ")}` : "";
  if (row.merged.status === "unknown") return `review: merge state unknown${dirty}${suffix}`;
  if (row.merged.status === "no-commits") return `keep: no commits of its own${dirty}${suffix}`;
  if (row.upstream === null || row.upstream_gone) {
    const idle = daysIdle(row.last_commit_at, now);
    const why = row.upstream_gone ? "upstream deleted, unmerged work" : "unpushed";
    if (idle !== null && idle > staleDays) return `review: ${why}, ${idle}d idle${dirty}${suffix}`;
    return `keep: ${why}${dirty}${suffix}`;
  }
  return `keep${dirty}${suffix}`;
}
function bestVerdict(verdicts) {
  return verdicts.find((v) => v.status === "merged") ?? verdicts.find((v) => v.status === "unmerged") ?? verdicts.find((v) => v.status === "no-commits") ?? verdicts[0] ?? { status: "unknown", method: null, evidence: [] };
}
function branchRows(records, opts = {}) {
  const latest = latestPerMachine(records);
  const byName = /* @__PURE__ */ new Map();
  for (const record of latest) {
    const unverified = isUnverified(record, opts);
    for (const branch of record.branches) {
      const list = byName.get(branch.name) ?? [];
      list.push({ record, branch, unverified });
      byName.set(branch.name, list);
    }
  }
  const rows = [];
  for (const [name, entries] of [...byName.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const worktreeOf = (e) => e.branch.worktree ? e.record.worktrees.find((w) => w.id === e.branch.worktree) : void 0;
    const withUpstream = entries.find((e) => e.branch.upstream !== null) ?? entries[0];
    const partial = {
      name,
      machines: entries.map((e) => e.record.machine.label),
      worktree_on: entries.filter((e) => worktreeOf(e)).map((e) => e.record.machine.label),
      dirty_on: entries.filter((e) => worktreeOf(e)?.dirty === true).map((e) => e.record.machine.label),
      heads: [...new Set(entries.map((e) => e.branch.head))],
      is_default: entries.some((e) => e.branch.is_default),
      upstream: withUpstream.branch.upstream,
      upstream_gone: entries.some((e) => e.branch.upstream_gone),
      ahead: withUpstream.branch.ahead,
      behind: withUpstream.branch.behind,
      last_commit_at: entries.map((e) => e.branch.last_commit_at).filter((d) => !!d).sort().at(-1) ?? null,
      merged: bestVerdict(entries.map((e) => e.branch.merged)),
      unverified_on: entries.filter((e) => e.unverified).map((e) => e.record.machine.label)
    };
    rows.push({ ...partial, action: recommendAction(partial, opts) });
  }
  return rows;
}
function ago(iso, now = /* @__PURE__ */ new Date()) {
  const ms = now.getTime() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const m = Math.floor(ms / 6e4);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
function shellQuote(token) {
  if (/^[A-Za-z0-9_\-./:@+,]+$/.test(token)) return token;
  return `'${token.replace(/'/g, `'\\''`)}'`;
}
function pruneStepsFor(record, opts) {
  const steps = [];
  const skipped = [];
  for (const b of record.branches) {
    const wt = b.worktree ? record.worktrees.find((w) => w.id === b.worktree) : void 0;
    const reason = opts.skip(b, wt);
    if (reason) {
      if (b.merged.status === "merged" && !b.is_default) skipped.push({ branch: b.name, reason });
      continue;
    }
    const commands = [];
    if (wt) commands.push(`git worktree remove -- ${wt.path === null ? "<its worktree>" : shellQuote(wt.path)}`);
    commands.push(`git branch -d -- ${shellQuote(b.name)}`);
    steps.push({
      branch: b.name,
      head: b.head,
      worktree: wt ? { id: wt.id, path: wt.path } : null,
      commands,
      why: `${b.merged.method}${b.merged.pr ? ` (PR #${b.merged.pr})` : ""}: ${b.merged.evidence[0] ?? ""}`,
      method: b.merged.method
    });
  }
  return { steps, skipped };
}
function pruneRefusal(b, wt) {
  if (b.is_default) return "default branch";
  if (b.merged.status !== "merged") {
    return b.merged.status === "unknown" ? "merge state unknown" : b.merged.status === "no-commits" ? "no commits of its own" : "not merged";
  }
  if (wt?.is_main) return "checked out in the main worktree (switch away first)";
  if (wt?.locked) return "worktree is locked";
  if (wt?.prunable) return "worktree path is missing (git worktree prune first)";
  if (wt && wt.dirty !== false) return wt.dirty === null ? "worktree state could not be read" : "worktree has uncommitted or untracked changes";
  return null;
}
function publicWorkspaceRecordPath(id) {
  return `.hunch/workspaces/${id}.json`;
}
function publicWorkspaceRemovalRecipe(id, machine) {
  const path = publicWorkspaceRecordPath(id);
  return `  \xB7 git rm ${path}   (never committed? delete the file instead)
  \xB7 git commit -m "hunch: forget workspace ${machine}"`;
}
function planPrune(live, others) {
  const mine = pruneStepsFor(live, { skip: pruneRefusal });
  const plan = { local: mine.steps, others: {}, skipped: mine.skipped };
  for (const record of latestPerMachine(others.filter((r) => r.machine.id !== live.machine.id))) {
    const theirs = pruneStepsFor(record, { skip: pruneRefusal });
    if (theirs.steps.length) plan.others[record.machine.label] = theirs.steps;
  }
  return plan;
}

// src/core/recordVisibility.ts
var principalId = external_exports.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,199}$/);
var RecordVisibilitySchema = external_exports.object({
  owner: principalId,
  readers: external_exports.array(principalId).max(256),
  writers: external_exports.array(principalId).max(256)
}).strict().superRefine((value, ctx) => {
  if (new Set(value.readers).size !== value.readers.length || new Set(value.writers).size !== value.writers.length) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "visibility lists must contain distinct principal IDs" });
  if (value.writers.some((id) => id !== value.owner && !value.readers.includes(id))) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "every writer must also be a reader" });
});
function visibilityAllows(record, id, mode = "read") {
  if (!record || typeof record !== "object") return false;
  const raw = record.visibility;
  if (raw === void 0) return true;
  const parsed = RecordVisibilitySchema.safeParse(raw);
  if (!parsed.success) return false;
  return parsed.data.owner === id || (mode === "read" ? parsed.data.readers : parsed.data.writers).includes(id);
}

// src/core/stateRecords.ts
var RECEIPT_SCHEMA_VERSION = "nuryel.receipt/1";
var COMMITMENT_SCHEMA_VERSION = "nuryel.commitment/1";
var DERIVED_SCHEMA_VERSION = "nuryel.derived/1";
var ENTITY_SCHEMA_VERSION = "nuryel.entity/1";
var RELATIONSHIP_SCHEMA_VERSION = "nuryel.relationship/1";
var SHA256 = /^sha256:[a-f0-9]{64}$/;
var TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,199}$/;
var ISO2 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
var DAY = /^\d{4}-\d{2}-\d{2}$/;
var credentialFree2 = (label) => external_exports.string().min(1).max(2048).refine(isCredentialFreeValue, { message: `${label} must not carry credential material` });
var SCOPE_KINDS = ["organization", "team", "user", "repository"];
var ScopeSchema = external_exports.object({
  kind: external_exports.enum(SCOPE_KINDS),
  id: external_exports.string().regex(TOKEN)
}).strict();
var scopePath = (scope) => `${scope.kind}/${scope.id}`;
var ExternalRefSchema = external_exports.object({
  system: external_exports.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  object_type: external_exports.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  object_key: credentialFree2("external object key").max(512),
  version: credentialFree2("external version").max(256).optional(),
  content_hash: external_exports.string().regex(SHA256).optional(),
  observed_at: external_exports.string().regex(ISO2),
  locator: credentialFree2("external locator").optional()
}).strict();
function canonicalObjectKey(key) {
  return key.normalize("NFC").trim().replace(/\s+/g, " ");
}
function externalKey(ref) {
  return `${ref.system}/${ref.object_type}/${canonicalObjectKey(ref.object_key)}`;
}
function subjectOfRef(ref) {
  return `${ref.object_type}:${canonicalObjectKey(ref.object_key)}`;
}
var DependencyRefSchema = external_exports.discriminatedUnion("kind", [
  /** `scope` (additive) points into ANOTHER partition — the repository decision an
   *  organization-drawer receipt rests on. Absent, the ref is in the record's own partition. */
  external_exports.object({ kind: external_exports.literal("record"), id: external_exports.string().regex(TOKEN), record_hash: external_exports.string().regex(SHA256), scope: ScopeSchema.optional() }).strict(),
  external_exports.object({ kind: external_exports.literal("external"), ref: ExternalRefSchema }).strict(),
  external_exports.object({ kind: external_exports.literal("schema"), name: external_exports.string().max(256), fingerprint: external_exports.string().regex(SHA256) }).strict()
]);
var ActionReceiptSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(RECEIPT_SCHEMA_VERSION),
  id: external_exports.string().regex(/^nrc_[a-f0-9]{24}$/),
  scope: ScopeSchema,
  actor: external_exports.string().regex(TOKEN).describe("principal id"),
  action_kind: external_exports.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  target: ExternalRefSchema,
  request_fingerprint: external_exports.string().regex(SHA256),
  idempotency_key: external_exports.string().max(256).optional(),
  state: external_exports.enum(["requested", "succeeded", "failed", "unknown", "verified"]),
  occurred_at: external_exports.string().regex(ISO2),
  verified_at: external_exports.string().regex(ISO2).optional(),
  result_fingerprint: external_exports.string().regex(SHA256).optional(),
  invalidates: external_exports.array(external_exports.string().max(512)).max(64).default([]),
  /** What the action rested on (additive): the decision it implements, the change proof for
   *  the shipped revision, the commitment or incident it answers. Same shape as a derived
   *  statement's dependencies, so "what does this closure rest on" is one read. A record ref
   *  in the receipt's own partition is verified by hash on write; a ref into another partition
   *  is a pointer the reader resolves with `records`, grants first. */
  rests_on: external_exports.array(DependencyRefSchema).max(64).optional(),
  provenance: ProvenanceSchema
}).strict();
var CommitmentSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(COMMITMENT_SCHEMA_VERSION),
  id: external_exports.string().regex(/^ncm_[a-f0-9]{24}$/),
  scope: ScopeSchema,
  subject: external_exports.string().max(512).describe("entity id or stable subject key"),
  title: external_exports.string().min(1).max(512),
  owner: external_exports.string().regex(TOKEN).describe("principal id"),
  due: external_exports.string().regex(DAY),
  status: external_exports.enum(["open", "waiting", "done", "cancelled"]),
  source: ExternalRefSchema.optional(),
  evidence_excerpt: external_exports.string().max(900).optional(),
  /** The receipt that fulfilled this commitment (additive). A closure names what happened:
   *  the binding refuses a `closed_by` that is not a succeeded/verified receipt on record. */
  closed_by: external_exports.string().regex(/^nrc_[a-f0-9]{24}$/).optional(),
  valid_from: external_exports.string().regex(ISO2),
  valid_to: external_exports.string().regex(ISO2).nullable().default(null),
  provenance: ProvenanceSchema
}).strict();
var FieldSelectorSchema = external_exports.discriminatedUnion("kind", [
  external_exports.object({ kind: external_exports.literal("json_pointer"), path: external_exports.string().max(2048).regex(/^(?:\/(?:[^~/]|~[01])*)*$/) }).strict(),
  external_exports.object({ kind: external_exports.literal("text"), start: external_exports.number().int().min(0).max(2e4), end: external_exports.number().int().min(1).max(2e4) }).strict()
]);
var FieldProvenanceSchema = external_exports.object({
  selector: FieldSelectorSchema,
  value_hash: external_exports.string().regex(SHA256),
  dependency_hashes: external_exports.array(external_exports.string().regex(SHA256)).min(1).max(256)
}).strict();
var DerivedStateSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(DERIVED_SCHEMA_VERSION),
  id: external_exports.string().regex(/^nds_[a-f0-9]{24}$/),
  scope: ScopeSchema,
  subject: external_exports.string().max(512),
  content: external_exports.string().min(1).max(2e4),
  content_hash: external_exports.string().regex(SHA256),
  dependencies: external_exports.array(DependencyRefSchema).min(1).max(256),
  /** Optional exact field/text citations; absence means no field-level mapping is recorded. */
  field_provenance: external_exports.array(FieldProvenanceSchema).min(1).max(128).optional(),
  transform_version: external_exports.string().max(128),
  computed_at: external_exports.string().regex(ISO2),
  valid_to: external_exports.string().regex(ISO2).nullable().default(null),
  state: external_exports.enum(["current", "stale", "unknown"]),
  /** Per-observation withdrawal. Original assertion, author and dependencies stay intact. */
  review: external_exports.object({
    by: external_exports.string().regex(TOKEN),
    at: external_exports.string().regex(ISO2),
    previous_hash: external_exports.string().regex(SHA256),
    reason: external_exports.string().trim().min(1).max(600),
    evidence: external_exports.array(external_exports.object({ ref: ExternalRefSchema, excerpt: external_exports.string().trim().min(1).max(1200) }).strict()).min(1).max(8)
  }).strict().optional(),
  provenance: ProvenanceSchema
}).strict().superRefine((record, ctx) => {
  if (record.review && record.state !== "stale") ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["review"], message: "withdrawal review belongs only to a stale observation" });
  try {
    assertFieldProvenance(record);
  } catch (error) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["field_provenance"], message: error.message });
  }
});
var AttributeValue = external_exports.union([external_exports.string().max(2048), external_exports.number().finite(), external_exports.boolean(), external_exports.null()]);
var ExternalEntitySchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(ENTITY_SCHEMA_VERSION),
  id: external_exports.string().min(3).max(2048),
  kind: external_exports.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  name: credentialFree2("entity name").max(256),
  scope: ScopeSchema,
  refs: external_exports.array(ExternalRefSchema).min(1).max(64),
  attributes: external_exports.record(external_exports.string().max(128), AttributeValue).default({}),
  lifecycle: external_exports.enum(["active", "deprecated", "retired"]).default("active"),
  /** Audited merge (additive): this entity was folded into another. Set only on a retired
   *  entity; the survivor must be an active entity on record. Nothing under the retired id is
   *  rewritten — reads resolve the old id and its keys to the survivor, and the ledger holds
   *  the `retired` event with its provenance. A split is the explicit reverse: retire or
   *  re-key the survivor, then write the entity active again without `merged_into`. */
  merged_into: external_exports.string().min(3).max(2048).optional(),
  provenance: ProvenanceSchema,
  created_at: external_exports.string().regex(ISO2),
  updated_at: external_exports.string().regex(ISO2)
}).strict().superRefine((entity, ctx) => {
  if (entity.merged_into !== void 0) {
    if (entity.lifecycle !== "retired") ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["merged_into"], message: "a merged entity is retired; the survivor stays active" });
    if (entity.merged_into === entity.id) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["merged_into"], message: "an entity cannot merge into itself" });
  }
  const prefix = `${entity.kind}:`;
  const key = entity.id.startsWith(prefix) ? entity.id.slice(prefix.length) : "";
  if (!key.trim() || entity.id !== resourceId(entity.kind, key)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["id"], message: "entity id must be a canonical kind-qualified identity" });
  }
  if (Object.keys(entity.attributes).length > 64) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["attributes"], message: "attributes are a minimal projection, not a mirror" });
});
var StateRelationshipSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  schema: external_exports.literal(RELATIONSHIP_SCHEMA_VERSION),
  id: external_exports.string().regex(/^edge_[a-f0-9]+$/),
  from: external_exports.string().min(1).max(2048),
  to: external_exports.string().min(1).max(2048),
  type: external_exports.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  scope: ScopeSchema,
  reason: external_exports.string().max(1024).default(""),
  /** observation_about is a one-hop projection, never an entity merge or a copied fact. */
  observation_hash: external_exports.string().regex(SHA256).optional(),
  evidence: ExternalRefSchema.optional(),
  lifecycle: external_exports.enum(["active", "retired"]).optional(),
  provenance: ProvenanceSchema
}).strict().superRefine((rel, ctx) => {
  if (rel.id !== edgeId(rel.from, rel.to, rel.type)) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["id"], message: "relationship id must derive from its endpoints and type" });
  if (rel.type === "observation_about" && (!/^nds_[a-f0-9]{24}$/.test(rel.from) || !rel.observation_hash || !rel.evidence?.content_hash || !rel.reason.trim() || rel.to.length > 512 || rel.to === rel.from)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "observation_about requires an observation id/hash, a subject, reason and hashed external evidence of the explicit association" });
  }
});
var DnaFacetRefSchema = external_exports.object({
  schema: external_exports.literal("hunch.project-dna/1"),
  scope: ScopeSchema,
  profile_id: external_exports.string().regex(/^pdna_[a-f0-9]{24}$/)
}).strict();
var relationshipId = edgeId;
var CONVENTION_SCHEMA_VERSION = "nuryel.convention/1";
var ConventionSchema = external_exports.object({
  schema: external_exports.literal(CONVENTION_SCHEMA_VERSION),
  id: external_exports.string().regex(/^ncv_[a-f0-9]{24}$/),
  scope: ScopeSchema,
  key: external_exports.string().regex(/^[a-z][a-z0-9._-]{0,127}$/),
  value: external_exports.string().trim().min(1).max(1200),
  status: external_exports.enum(["proposed", "accepted", "stale", "withdrawn"]),
  sources: external_exports.array(DependencyRefSchema).min(1).max(8),
  valid_from: external_exports.string().regex(ISO2),
  valid_to: external_exports.string().regex(ISO2).nullable().default(null),
  review_by: external_exports.string().regex(ISO2),
  provenance: ProvenanceSchema,
  visibility: RecordVisibilitySchema.optional()
}).strict().superRefine((record, ctx) => {
  if (!Number.isFinite(Date.parse(record.valid_from)) || !Number.isFinite(Date.parse(record.review_by)) || Date.parse(record.review_by) <= Date.parse(record.valid_from))
    ctx.addIssue({ code: "custom", message: "review_by must be a valid instant after valid_from" });
  if (record.sources.some((source) => source.kind === "schema" || source.kind === "external" && !source.ref.version && !source.ref.content_hash))
    ctx.addIssue({ code: "custom", path: ["sources"], message: "conventions require exact record hashes or versioned/hashed external sources" });
  if (record.status === "accepted" && !record.provenance.source.split("+").includes("human_confirmed"))
    ctx.addIssue({ code: "custom", path: ["status"], message: "accepted conventions require human-confirmed provenance" });
});

// src/core/types.ts
var ComponentKind = external_exports.enum(["service", "module", "layer", "external"]);
var ComponentSchema = external_exports.object({
  id: external_exports.string().describe("cmp_*"),
  kind: ComponentKind,
  name: external_exports.string(),
  responsibility: external_exports.string().default(""),
  paths: external_exports.array(external_exports.string()).default([]).describe("glob(s) the component owns"),
  status: external_exports.enum(["active", "deprecated", "archived"]).default("active"),
  owners: external_exports.array(external_exports.string()).default([]),
  fragility: external_exports.number().min(0).max(1).default(0),
  provenance: ProvenanceSchema,
  created_at: external_exports.string(),
  updated_at: external_exports.string()
});
var RESOURCE_SCHEMA_VERSION = "hunch.resource/1";
var RESOURCE_RELATIONSHIP_SCHEMA_VERSION = "hunch.resource-relationship/1";
var ResourceKindSchema = external_exports.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
var ResourceCurrentnessSchema = external_exports.object({
  status: external_exports.enum(["current", "unverified", "stale"]),
  verified_at: external_exports.string().max(64).optional().describe("ISO timestamp at which the declaration was checked"),
  source_revision: external_exports.string().min(1).max(512).optional().describe("immutable source/Git revision backing the declaration"),
  source_content_hash: external_exports.string().min(1).max(512).optional().describe("content hash when revision alone is insufficient")
}).strict().superRefine((currentness, ctx) => {
  if (currentness.verified_at !== void 0 && !Number.isFinite(Date.parse(currentness.verified_at))) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["verified_at"], message: "resource currentness timestamp must be ISO-compatible" });
  }
  if (currentness.status !== "unverified" && (!currentness.verified_at || !currentness.source_revision && !currentness.source_content_hash)) {
    ctx.addIssue({
      code: external_exports.ZodIssueCode.custom,
      message: "current or stale resource evidence requires a verification timestamp and source revision or content hash"
    });
  }
});
var MetadataValueSchema = external_exports.union([
  external_exports.string().max(1024),
  external_exports.number().finite(),
  external_exports.boolean(),
  external_exports.null(),
  external_exports.array(external_exports.union([external_exports.string().max(1024), external_exports.number().finite(), external_exports.boolean(), external_exports.null()])).max(32)
]);
function isCanonicalResourceIdentity(value) {
  const separator = value.indexOf(":");
  if (separator <= 0 || separator === value.length - 1) return false;
  const kind = value.slice(0, separator);
  const naturalKey = value.slice(separator + 1);
  return ResourceKindSchema.safeParse(kind).success && value === resourceId(kind, naturalKey);
}
var ResourceMetadataSchema = external_exports.record(external_exports.string().min(1).max(64), MetadataValueSchema).superRefine((metadata, ctx) => {
  if (Object.keys(metadata).length > 64) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "resource metadata is limited to 64 fields" });
  }
  for (const [key, raw] of Object.entries(metadata)) {
    if (SENSITIVE_METADATA_KEY.test(key)) {
      ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: [key], message: "credential-bearing metadata keys are forbidden" });
      continue;
    }
    const values = Array.isArray(raw) ? raw : [raw];
    for (const value of values) {
      if (typeof value === "string" && !isCredentialFreeText(value)) {
        ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: [key], message: "credential material is forbidden in resource metadata" });
        break;
      }
    }
  }
});
var ResourceSchema = external_exports.object({
  schema: external_exports.literal(RESOURCE_SCHEMA_VERSION),
  id: external_exports.string().min(3).max(2048).describe("stable kind-qualified resource identity"),
  kind: ResourceKindSchema,
  name: external_exports.string().min(1).max(256),
  scope: external_exports.array(external_exports.string().min(1).max(512)).max(16).default([]),
  locator: external_exports.string().min(1).max(2048).nullable().default(null),
  lifecycle: external_exports.enum(["planned", "active", "deprecated", "retired"]).default("active"),
  criticality: external_exports.enum(["low", "medium", "high", "critical"]).optional(),
  contract_version: external_exports.string().max(256).optional(),
  provenance: ProvenanceSchema,
  currentness: ResourceCurrentnessSchema,
  metadata: ResourceMetadataSchema.default({}),
  created_at: external_exports.string(),
  updated_at: external_exports.string()
}).strict().superRefine((resource, ctx) => {
  const prefix = `${resource.kind}:`;
  const naturalKey = resource.id.startsWith(prefix) ? resource.id.slice(prefix.length) : "";
  if (!naturalKey.trim() || resource.id !== resourceId(resource.kind, naturalKey)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["id"], message: "resource id must be a canonical kind-qualified identity" });
  }
  const credentialFreeFields = [
    ["id", resource.id],
    ["name", resource.name],
    ...resource.scope.map((scope, index) => [`scope.${index}`, scope]),
    ...resource.locator === null ? [] : [["locator", resource.locator]],
    ...resource.contract_version === void 0 ? [] : [["contract_version", resource.contract_version]],
    ["provenance.source", resource.provenance.source],
    ...resource.provenance.evidence.map((evidence, index) => [`provenance.evidence.${index}`, evidence]),
    ...resource.currentness.source_revision === void 0 ? [] : [["currentness.source_revision", resource.currentness.source_revision]],
    ...resource.currentness.source_content_hash === void 0 ? [] : [["currentness.source_content_hash", resource.currentness.source_content_hash]]
  ];
  for (const [field, value] of credentialFreeFields) {
    if (!isCredentialFreeText(value)) {
      ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: String(field).split("."), message: "credential material is forbidden in resource records" });
    }
  }
  if (new Set(resource.scope).size !== resource.scope.length) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["scope"], message: "resource scope entries must be unique" });
  }
  if (resource.provenance.source.length > 256 || resource.provenance.evidence.length > 64 || resource.provenance.evidence.some((evidence) => evidence.length > 2048)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["provenance"], message: "resource provenance must remain bounded" });
  }
  if (resource.created_at.length > 64 || !Number.isFinite(Date.parse(resource.created_at))) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["created_at"], message: "resource created_at must be ISO-compatible" });
  }
  if (resource.updated_at.length > 64 || !Number.isFinite(Date.parse(resource.updated_at))) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["updated_at"], message: "resource updated_at must be ISO-compatible" });
  }
});
var EdgeType = external_exports.enum([
  "depends_on",
  "calls",
  "references",
  "imports",
  "contains",
  "implements",
  "supersedes",
  "related_to",
  "provides",
  "belongs_to",
  "implemented_by",
  "invokes",
  "exposes",
  "publishes",
  "consumes",
  "reads_from",
  "writes_to",
  "builds",
  "tests",
  "deploys",
  "deployed_on",
  "owned_by",
  "monitored_by",
  "governed_by",
  "source_of_truth_for",
  "compatible_with",
  "replaces"
]);
var ResourceRelationshipType = external_exports.enum([
  "provides",
  "belongs_to",
  "implemented_by",
  "contains",
  "depends_on",
  "invokes",
  "exposes",
  "publishes",
  "consumes",
  "reads_from",
  "writes_to",
  "builds",
  "tests",
  "deploys",
  "deployed_on",
  "owned_by",
  "monitored_by",
  "governed_by",
  "source_of_truth_for",
  "compatible_with",
  "replaces",
  "implements"
]);
var EdgeSchema = external_exports.object({
  schema: external_exports.enum(["hunch.edge/1", RESOURCE_RELATIONSHIP_SCHEMA_VERSION]).default("hunch.edge/1"),
  id: external_exports.string().describe("edge_*"),
  from: external_exports.string(),
  to: external_exports.string(),
  type: EdgeType,
  reason: external_exports.string().default(""),
  strength: external_exports.number().min(0).max(1).default(0.5),
  provenance: ProvenanceSchema,
  currentness: ResourceCurrentnessSchema.optional(),
  environment: external_exports.string().max(256).nullable().default(null),
  criticality: external_exports.enum(["low", "medium", "high", "critical"]).optional(),
  contract_version: external_exports.string().max(256).optional(),
  metadata: ResourceMetadataSchema.default({})
}).strict().superRefine((edge, ctx) => {
  if (edge.schema !== RESOURCE_RELATIONSHIP_SCHEMA_VERSION) return;
  const credentialFreeFields = [
    ["from", edge.from],
    ["to", edge.to],
    ["reason", edge.reason],
    ["provenance.source", edge.provenance.source],
    ...edge.provenance.evidence.map((evidence, index) => [`provenance.evidence.${index}`, evidence]),
    ...edge.environment === null ? [] : [["environment", edge.environment]],
    ...edge.contract_version === void 0 ? [] : [["contract_version", edge.contract_version]],
    ...edge.currentness?.source_revision === void 0 ? [] : [["currentness.source_revision", edge.currentness.source_revision]],
    ...edge.currentness?.source_content_hash === void 0 ? [] : [["currentness.source_content_hash", edge.currentness.source_content_hash]]
  ];
  for (const [field, value] of credentialFreeFields) {
    if (!isCredentialFreeText(value)) {
      ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: field.split("."), message: "credential material is forbidden in graph relationships" });
    }
  }
  if (!ResourceRelationshipType.options.includes(edge.type)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["type"], message: "unsupported resource relationship type" });
  }
  if (!isCanonicalResourceIdentity(edge.from) || !isCanonicalResourceIdentity(edge.to)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["from"], message: "resource relationships require kind-qualified endpoints" });
  }
  if (edge.id !== resourceRelationshipId(edge.from, edge.to, edge.type)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["id"], message: "resource relationship id must be deterministic from endpoints and type" });
  }
  if (!edge.currentness) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["currentness"], message: "resource relationships require currentness evidence" });
  }
  if (edge.from.length > 2048 || edge.to.length > 2048 || edge.reason.length > 2048 || edge.provenance.source.length > 256 || edge.provenance.evidence.length > 64 || edge.provenance.evidence.some((evidence) => evidence.length > 2048)) {
    ctx.addIssue({ code: external_exports.ZodIssueCode.custom, path: ["provenance"], message: "resource relationship fields must remain bounded" });
  }
});
var SymbolKind = external_exports.enum(["function", "method", "class", "interface", "trait", "enum", "type", "variable", "file"]);
var SymbolMetricsSchema = external_exports.object({
  loc: external_exports.number().default(0),
  churn_90d: external_exports.number().default(0).describe("times changed in last 90 days"),
  bug_count: external_exports.number().default(0),
  fan_in: external_exports.number().default(0).describe("number of callers"),
  fan_out: external_exports.number().default(0).describe("number of callees")
});
var SymbolSchema = external_exports.object({
  id: external_exports.string().describe("sym_*"),
  file: external_exports.string(),
  name: external_exports.string(),
  kind: SymbolKind,
  signature_hash: external_exports.string().default(""),
  calls: external_exports.array(external_exports.string()).default([]).describe("symbol ids this calls"),
  called_by: external_exports.array(external_exports.string()).default([]).describe("symbol ids that call this"),
  metrics: SymbolMetricsSchema.default({ loc: 0, churn_90d: 0, bug_count: 0, fan_in: 0, fan_out: 0 }),
  last_changed: external_exports.string().default("").describe("commit:<sha> or ISO date")
});
var RetiredSignalSchema = external_exports.object({
  symbols: external_exports.array(external_exports.string()).default([]).describe("symbol names this decision removed"),
  deps: external_exports.array(external_exports.string()).default([]).describe("external deps this decision dropped"),
  by_file: external_exports.record(external_exports.string(), external_exports.array(external_exports.string())).optional().describe("the same names by the file each was taken out of, only those the project's code no longer had")
});
var ScopeSchema2 = external_exports.array(external_exports.string().overwrite((g) => g.replace(/^(!?)(?:\.?\/)+(?=.)/, "$1"))).default([]);
var RejectedTripwireSchema = external_exports.object({
  alternative: external_exports.string().describe("the rejected approach's human text \u2014 printed verbatim in the receipt"),
  scope: ScopeSchema2.describe("glob(s) it applies to, e.g. vscode-extension/**"),
  forbids: external_exports.object({
    deps: external_exports.array(external_exports.string()).default([]).describe("external imports that signal the rejected approach"),
    symbols: external_exports.array(external_exports.string()).default([]).describe("identifier names that signal it"),
    patterns: external_exports.array(external_exports.string()).default([]).describe("scoped line regexes (last resort)")
  }).default({ deps: [], symbols: [], patterns: [] }),
  embed_ref: external_exports.string().optional().describe("optional handle into embeddings for the advisory semantic tier"),
  provenance: ProvenanceSchema
});
var ConformancePredicateSchema = external_exports.object({
  assert: external_exports.enum(["calls", "not-calls", "imports", "not-imports", "exists"]),
  subject: external_exports.string().describe("symbol name / id / file:name the intent is about"),
  object: external_exports.string().optional().describe("required (calls/imports) or forbidden (not-*) target"),
  transitive: external_exports.boolean().default(false).describe("allow an indirect path over the dependency graph")
});
var PremiseSchema = external_exports.object({
  claim: external_exports.string().min(1).describe("the human-readable reason this decision rests on"),
  path_absent: external_exports.string().optional().describe("premise holds while this repo-relative path does NOT exist. Requires `under`. PREFER path_exists where you can: a negative probe cannot tell 'verified absent' from 'wrong path', so it fails OPEN, while path_exists fails closed."),
  under: external_exports.string().optional().describe("required with path_absent: an EXISTING repo-relative ancestor of it. When this anchor disappears (a directory deleted or moved), the premise reads unevaluable instead of silently 'still absent'."),
  path_exists: external_exports.string().optional().describe("premise holds while this repo-relative path exists"),
  review_by: external_exports.string().optional().describe("dated attestation: premise holds until this ISO date, then needs re-attesting"),
  attested: external_exports.string().optional().describe("ISO date a human last attested the claim (informational)")
}).refine((p) => [p.path_absent, p.path_exists, p.review_by].filter((x) => x !== void 0).length <= 1, {
  message: "a premise carries at most one check (path_absent | path_exists | review_by)"
}).refine((p) => p.path_absent === void 0 || typeof p.under === "string" && p.under.trim().length > 0, {
  message: "path_absent requires `under`: an existing ancestor path. Without an anchor, a deleted or renamed subtree reads as 'still absent' forever. Prefer path_exists where you can \u2014 it fails closed.",
  path: ["under"]
}).refine((p) => {
  if (p.path_absent === void 0 || typeof p.under !== "string") return true;
  const norm = (s) => s.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  const target = norm(p.path_absent);
  const anchor = norm(p.under);
  return anchor !== "" && target !== anchor && target.startsWith(`${anchor}/`);
}, {
  message: "`under` must be a proper ancestor of `path_absent` (e.g. path_absent 'src/gateway' with under 'src')",
  path: ["under"]
});
var DecisionSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  id: external_exports.string().describe("dec_*"),
  title: external_exports.string(),
  // Decision-grounding anchor: the join key that relates a doc section, a decision,
  // and a code region for drift detection. Exactly one topic per decision; null =
  // un-anchored (still valid, just invisible to doc≠graph detection until tagged —
  // honest and bounded). Optional-with-default, so every legacy record validates with
  // no migration (Zod fills null on read); grounding freshness reuses the existing
  // valid-time / last_verified signals rather than a separate clock.
  topic: external_exports.string().nullable().default(null).describe("decision-grounding anchor; one topic per decision, null = un-anchored"),
  status: external_exports.enum(["proposed", "accepted", "rejected", "superseded"]).default("proposed"),
  source_session: external_exports.string().nullable().optional(),
  source_run: external_exports.string().nullable().optional(),
  context: external_exports.string().default(""),
  decision: external_exports.string().default(""),
  english: external_exports.string().optional().describe("one line in English, for finding it, when the record is in another language"),
  consequences: external_exports.array(external_exports.string()).default([]),
  alternatives_rejected: external_exports.array(external_exports.string()).default([]),
  rejected_tripwires: external_exports.array(RejectedTripwireSchema).default([]).describe("machine-checkable signals for alternatives_rejected (Veto Guard)"),
  related_components: external_exports.array(external_exports.string()).default([]),
  related_files: external_exports.array(external_exports.string()).default([]),
  supersedes: external_exports.string().nullable().default(null),
  superseded_by: external_exports.string().nullable().default(null).describe("the decision that closed this one's window"),
  caused_by_bug: external_exports.string().nullable().default(null),
  commit: external_exports.string().nullable().default(null),
  // Bi-temporal VALID-TIME window, git-anchored. `valid_from` is when the decision
  // took effect (its commit date); `valid_to` is when a superseding decision closed
  // it (null = still in force). Enables "what did we believe as of commit X?".
  // Optional so legacy/hand-built records still validate (the migration backfills
  // from `date`, and the capture paths always set it); undefined = always-started.
  valid_from: external_exports.string().optional().describe("ISO instant the decision took effect (commit date)"),
  valid_to: external_exports.string().nullable().default(null).describe("ISO instant it was superseded (null = in force)"),
  retired: RetiredSignalSchema.default({ symbols: [], deps: [] }),
  conformance: external_exports.array(ConformancePredicateSchema).optional().describe("deterministic intent-conformance checks over the graph"),
  // Optional like `topic`/`conformance`: absent = today's behavior exactly (no
  // migration, no new burden). Intended to be RARE — blocking constraints and
  // contested decisions, not every record (attestation fatigue kills reminder
  // systems). A decision with premises is "conditioned on [these]", never
  // "verified valid" — the system watches recorded reasons only.
  premises: external_exports.array(PremiseSchema).optional().describe("the checkable reasons this decision rests on; a dead premise escalates, never auto-relaxes"),
  provenance: ProvenanceSchema,
  date: external_exports.string()
});
var BugLineageSchema = external_exports.object({
  introduced_commit: external_exports.string().nullable().default(null),
  detected: external_exports.string().nullable().default(null).describe("test id or report"),
  fixed_commit: external_exports.string().nullable().default(null),
  recurrence_of: external_exports.string().nullable().default(null).describe("bug id this recurs"),
  spawned_decision: external_exports.string().nullable().default(null),
  spawned_constraint: external_exports.string().nullable().default(null)
});
var BugSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  id: external_exports.string().describe("bug_*"),
  title: external_exports.string(),
  symptom: external_exports.string().default(""),
  root_cause: external_exports.string().default(""),
  severity: external_exports.enum(["low", "medium", "high", "critical"]).default("medium"),
  status: external_exports.enum(["open", "investigating", "fixed", "regressed"]).default("open"),
  affected_files: external_exports.array(external_exports.string()).default([]),
  affected_symbols: external_exports.array(external_exports.string()).default([]),
  lineage: BugLineageSchema.default({
    introduced_commit: null,
    detected: null,
    fixed_commit: null,
    recurrence_of: null,
    spawned_decision: null,
    spawned_constraint: null
  }),
  provenance: ProvenanceSchema
});
var ConstraintSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  id: external_exports.string().describe("con_*"),
  type: external_exports.enum(["security", "performance", "correctness", "architecture", "compliance"]).default("correctness"),
  statement: external_exports.string(),
  scope: ScopeSchema2.describe("glob(s) it applies to"),
  severity: external_exports.enum(["advisory", "warning", "blocking"]).default("warning"),
  enforcement: external_exports.enum(["advisory_v1", "ci", "manual"]).default("advisory_v1"),
  // Optional CONTENT matcher (regex): the gate blocks when an ADDED line matches it,
  // instead of on bare scope-touch. A content-verifiable invariant is decided per
  // commit, so it is immune to file-change "staleness" and keeps its teeth across the
  // file's whole life — and stays quiet on edits that don't break it (dec_e0a36efbf5).
  // Legacy textual tier; prefer `forbids` below, which is parsed-import precise.
  match: external_exports.string().nullable().default(null),
  // Precise content matcher (same ladder as a veto tripwire): a violation is a forbidden
  // dep IMPORTED, symbol added, or pattern matched in scoped code. The dep tier is parsed
  // from the import set, so comments/strings naming the module can't false-positive. Like
  // `match`, a forbids-matched invariant is staleness-immune.
  forbids: external_exports.object({
    deps: external_exports.array(external_exports.string()).default([]),
    symbols: external_exports.array(external_exports.string()).default([]),
    patterns: external_exports.array(external_exports.string()).default([])
  }).nullable().default(null),
  english: external_exports.string().optional().describe("one line in English, for finding it, when the record is in another language"),
  rationale: external_exports.string().default(""),
  source_decision: external_exports.string().nullable().default(null),
  violations: external_exports.array(external_exports.string()).default([]),
  // Bi-temporal VALID-TIME: a constraint can be RETIRED without deletion, so
  // "what invariants were in force as of commit X?" stays answerable. `valid_to`
  // null = still active. A retired constraint is excluded from enforcement at HEAD.
  // "draft" = proposed rule: shown as a warning, NEVER blocks until promoted to active.
  status: external_exports.enum(["active", "retired", "draft"]).default("active"),
  // Open challenge against an ACTIVE rule; the rule keeps blocking while challenged.
  challenge: external_exports.object({
    reason: external_exports.string(),
    by_session: external_exports.string().nullable().default(null),
    by_run: external_exports.string().nullable().default(null),
    at: external_exports.string()
  }).nullable().optional(),
  // Status before `hunch remove`, so `hunch restore` returns a draft as a draft.
  retired_from: external_exports.enum(["draft", "active"]).optional(),
  // Set on a successor while `hunch replace <old> --with <this>` is half done (both active); cleared once <old> is retired.
  replaces: external_exports.string().optional(),
  source_session: external_exports.string().nullable().optional(),
  source_run: external_exports.string().nullable().optional(),
  valid_from: external_exports.string().optional().describe("ISO instant the invariant took effect"),
  valid_to: external_exports.string().nullable().default(null).describe("ISO instant it was retired (null = active)"),
  provenance: ProvenanceSchema
});
var RunbookSchema = external_exports.object({
  id: external_exports.string().describe("rb_*"),
  task: external_exports.string().describe("the recurring task this answers"),
  trigger: external_exports.array(external_exports.string()).default([]).describe("phrases/intents that should surface it"),
  steps: external_exports.array(external_exports.string()).default([]).describe("ordered procedure"),
  files: external_exports.array(external_exports.string()).default([]).describe("canonical files the task touches (drift-checkable)"),
  gotchas: external_exports.array(external_exports.string()).default([]),
  outcome: external_exports.string().default("").describe("what 'done' looks like"),
  source_range: external_exports.string().nullable().default(null).describe("the commit range it was distilled from"),
  valid_from: external_exports.string().optional(),
  valid_to: external_exports.string().nullable().default(null),
  provenance: ProvenanceSchema,
  date: external_exports.string()
});
var FindingSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  id: external_exports.string().describe("fnd_*"),
  title: external_exports.string(),
  observation: external_exports.string().default("").describe("what was observed, in plain words"),
  evidence: external_exports.array(external_exports.string()).default([]).describe("the query/command run + representative output \u2014 a finding without evidence is an opinion"),
  method: external_exports.string().nullable().default(null).describe("rb_* runbook that re-runs the audit (makes the finding re-verifiable)"),
  severity: external_exports.enum(["low", "medium", "high", "critical"]).default("medium"),
  triage: external_exports.enum(["open", "accepted-risk", "scheduled", "resolved", "stale"]).default("open"),
  affected_files: external_exports.array(external_exports.string()).default([]).describe("concrete paths or globs the observation concerns"),
  affected_symbols: external_exports.array(external_exports.string()).default([]).describe("symbols/objects concerned (e.g. dbo.GetOrders)"),
  violates_constraint: external_exports.string().nullable().default(null).describe("con_* this finding is a known violation of"),
  spawned_decision: external_exports.string().nullable().default(null).describe("dec_* recorded in response to this finding"),
  observed_at: external_exports.string().describe("ISO instant the observation was made \u2014 the anchor (findings have no commit)"),
  resolved_commit: external_exports.string().nullable().default(null).describe("the commit that fixed it (set when triage becomes resolved)"),
  recorded_by: external_exports.string().optional().describe("Git user name of whoever recorded it, kept only in a separate memory store"),
  provenance: ProvenanceSchema
});
var isUnsettled = (f) => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled";
var ThoughtSchema = external_exports.object({
  id: external_exports.string().describe("tht_*"),
  question: external_exports.string().describe("what is being worked out; the same question joins the same thread"),
  considering: external_exports.string().default("").describe("what is being weighed right now"),
  leaning: external_exports.string().nullable().default(null).describe("the direction so far, if any"),
  ruled_out: external_exports.array(external_exports.object({ option: external_exports.string(), reason: external_exports.string().default("") })).default([]),
  files: external_exports.array(external_exports.string()).default([]).describe("paths or globs the thinking is about"),
  who: external_exports.string().default("").describe("Git user name; never an email"),
  branch: external_exports.string().nullable().default(null),
  state: external_exports.enum(["open", "settled", "dropped"]).default("open"),
  settled_by: external_exports.string().nullable().default(null).describe("dec_* that answered the question"),
  started_at: external_exports.string(),
  updated_at: external_exports.string(),
  provenance: ProvenanceSchema
});
var TaskRecordSchema = external_exports.object({
  visibility: RecordVisibilitySchema.optional(),
  id: external_exports.string().describe("htask_*"),
  title: external_exports.string(),
  state: external_exports.enum(["completed", "interrupted"]),
  started_at: external_exports.string(),
  finished_at: external_exports.string(),
  coverage: external_exports.enum(["no-delivery-observed", "no-relevant-memory", "delivered"]),
  lessons: external_exports.array(external_exports.object({
    kind: external_exports.string(),
    record_id: external_exports.string(),
    content_hash: external_exports.string(),
    title: external_exports.string()
  })).default([]).describe("exact record revisions Hunch delivered to the agent"),
  applied: external_exports.array(external_exports.object({
    record_id: external_exports.string(),
    content_hash: external_exports.string(),
    action: external_exports.string(),
    supported_by: external_exports.string().nullable().default(null)
  })).default([]).describe("agent-reported applications; supported_by names Hunch's own rule evaluation when one held"),
  consulted: external_exports.array(external_exports.object({
    record_id: external_exports.string(),
    content_hash: external_exports.string(),
    action: external_exports.string()
  })).default([]).describe("records the host inferred the agent opened with hunch_why; never an application"),
  saved: external_exports.array(external_exports.object({
    kind: external_exports.string(),
    record_id: external_exports.string(),
    content_hash: external_exports.string(),
    home: external_exports.enum(["public", "private"]),
    operation: external_exports.enum(["created", "updated"]),
    durability: external_exports.enum(["local", "committed", "pushed"])
  })).default([]).describe("memory the task wrote, with its actual home and proven durability"),
  checks: external_exports.array(external_exports.object({
    label: external_exports.string(),
    state: external_exports.enum(["passed", "failed", "timed out", "cancelled"]),
    exit_code: external_exports.number().int().nullable()
  })).default([]).describe("independently observed command results (hunch task verify)"),
  conformance: external_exports.array(external_exports.object({
    kind: external_exports.enum(["constraints", "decisions"]),
    record_id: external_exports.string(),
    content_hash: external_exports.string(),
    outcome: external_exports.enum(["satisfied", "violated", "not-exercised", "unavailable"])
  })).default([]).describe("Hunch's deterministic evaluation of each delivered rule against the changed files"),
  refusals: external_exports.number().int().nonnegative().default(0).describe("edits the native gate denied during the task"),
  files: external_exports.array(external_exports.string()).default([]).describe("files the task touched: delivery targets, rule-checked changes, denied edits"),
  supersedes: external_exports.array(external_exports.string()).default([]).describe("older task records this task verified over: same file, shared record, passing check; superseded records are not delivered"),
  source_snapshot: external_exports.string().nullable().default(null).describe("bounded source snapshot hash at the last check, when one ran"),
  report_hash: external_exports.string().describe("content hash of the full local report this record summarizes"),
  provenance: ProvenanceSchema
});
var ENTITY_KINDS = [
  "components",
  "resources",
  "edges",
  "symbols",
  "decisions",
  "bugs",
  "constraints",
  "runbooks",
  "findings",
  "receipts",
  "commitments",
  "derived",
  "entities",
  "relationships",
  "conventions",
  "tasks",
  "workspaces",
  "thoughts"
];
var SCHEMAS = {
  components: ComponentSchema,
  resources: ResourceSchema,
  edges: EdgeSchema,
  symbols: SymbolSchema,
  decisions: DecisionSchema,
  bugs: BugSchema,
  constraints: ConstraintSchema,
  runbooks: RunbookSchema,
  findings: FindingSchema,
  conventions: ConventionSchema,
  receipts: ActionReceiptSchema,
  commitments: CommitmentSchema,
  derived: DerivedStateSchema,
  entities: ExternalEntitySchema,
  relationships: StateRelationshipSchema,
  tasks: TaskRecordSchema,
  workspaces: WorkspaceSchema,
  thoughts: ThoughtSchema
};
function extracted(confidence, evidence = []) {
  return { source: "extracted", confidence, evidence };
}
function inferred(confidence, evidence = []) {
  return { source: "inferred", confidence, evidence };
}

export {
  noteFileWrite,
  withoutCaptureLog,
  takeCaptureWrites,
  guardMemoryHome,
  memoryWriteRefusal,
  admitMemoryWrite,
  writeFileAtomic,
  removeLockDir,
  writeFileAtomicIfAbsent,
  sweepLeftoverWrites,
  sameBytesRewriteIsNoop,
  lockIsTaken,
  cannotWriteIn,
  RecordVisibilitySchema,
  visibilityAllows,
  ProvenanceSchema,
  isCredentialFreeText,
  isCredentialFreeValue,
  canonicalize,
  stateHash,
  sameCanonical,
  assertFieldProvenance,
  fieldCitationText,
  RECEIPT_SCHEMA_VERSION,
  COMMITMENT_SCHEMA_VERSION,
  DERIVED_SCHEMA_VERSION,
  ENTITY_SCHEMA_VERSION,
  RELATIONSHIP_SCHEMA_VERSION,
  ScopeSchema,
  scopePath,
  ExternalRefSchema,
  canonicalObjectKey,
  externalKey,
  subjectOfRef,
  DependencyRefSchema,
  relationshipId,
  CONVENTION_SCHEMA_VERSION,
  WORKSPACE_SCHEMA_VERSION,
  MAX_WORKTREES,
  MAX_BRANCHES,
  MACHINE_ID,
  MACHINE_LABEL,
  isSafeBranchName,
  CONTROL_CHARS,
  WorkspaceSchema,
  workspaceId,
  worktreeId,
  withPublishMode,
  sameWorkspaceContent,
  isUnverified,
  latestPerMachine,
  worktreeRows,
  branchRows,
  ago,
  publicWorkspaceRemovalRecipe,
  planPrune,
  ComponentSchema,
  EdgeSchema,
  SymbolSchema,
  DecisionSchema,
  ConstraintSchema,
  isUnsettled,
  TaskRecordSchema,
  ENTITY_KINDS,
  SCHEMAS,
  extracted,
  inferred
};
