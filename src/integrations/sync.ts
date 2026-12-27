/**
 * The single funnel for auto-committing memory after a capture, so memory never has to be
 * committed by hand — in EVERY mode (auto-commit is ON by default; `--no-auto-commit` opts out).
 * A private record commits + two-way-syncs (merge remote, then push) its dedicated overlay repo.
 * A public record commits the repo-tracked .hunch/ WITHOUT pushing — an automatic pull/push on
 * the user's CODE repo would merge the remote into their working branch and publish unpushed
 * commits (bug_overlay_clobber); the memory commit rides their next push instead.
 * Which branches a public commit may land on is the team's `auto_commit` setting in the
 * committed .hunch/config.json (publicCommitHold): absent or true holds on the default
 * branch (per-machine opt-in there), on deployment branches (staging, production, release/*)
 * and on a detached HEAD, false never commits, `{ "branches": [...] }` commits
 * only on those exact branches, and an unreadable setting holds (fail closed). Overlay
 * commits and state-contract writes are outside this policy: a state write commits on any
 * branch. It still must not sweep a capture the policy held, so a hold records what it left
 * behind: every public .hunch file a capture wrote in this process (the capture-write log in
 * core/io.ts; state writers never enter it) that is still dirty goes on the clone-local held
 * list (.hunch-cache/held-captures.json, never committed) with the sha256 of its bytes; a
 * capture batch that also edited a tracked file is never listed. A state write under an
 * active hold stages exactly as before, and the decision is made under the commit lock from
 * what git ACTUALLY staged (commitAndPushHunch's holdBack): it leaves out only a held file
 * still staged as NEW vs HEAD whose bytes still match the recorded hash, and only when no
 * other staged file names any held record id (a supersede, a link, a change-ledger entry):
 * one reference commits everything. A staged manifest.json, an unborn HEAD, or git failing
 * to answer also commits everything. After the commit a `git grep` of HEAD backstops the
 * window between decision and commit: if HEAD names a held-back id (or the grep fails), the
 * held files and the refreshed grounding docs are folded into that same commit (a
 * compare-and-swap rewrite of the unpushed commit; a follow-up commit if HEAD moved, the
 * commit was published, or a git step failed). Any doubt is the 1.55.1 sweep-everything behavior,
 * and a cross-process lost update on the list only means that behavior.
 * Used by every CLI/MCP path that writes a record.
 *
 * `auto_commit: "next-commit"` never commits from here at all (not even a state write): it
 * holds on every branch and records EVERY dirty public .hunch/ file (tracked, untracked,
 * deleted) with its bytes' hash; the pre-commit hook (`hunch fold-held`, foldHeldCaptures)
 * stages exactly those into the user's own next commit, all or nothing, and the post-commit
 * sync reconciles what that commit took. Grounding docs are never refreshed or staged there.
 */
import { claimMemory } from "./memoryOwner.js";
import { noteSaved } from "../core/saveNudge.js";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { HunchStore, Privacy } from "../store/hunchStore.js";
import type { EntityKind } from "../core/types.js";
import { holdsEveryWrite, readAutoCommitPolicy } from "../core/config.js";
import { checkedOutBranch, commitRepairStatus, commitAndPushHunch, foreignRepoEnv, gitHeadUnsettled, hunchDirChangedPaths, isDeployBranch, hunchDirHasChanges, hunchDirUnstagedDeletions, leavesConfigOut, lazyMemoryRepoProbe, onDefaultBranch, unreadableRecordFile, worktreePaths, type FlushGitFacts, type HunchRemoteContract, type GitMemoryObserver } from "../extractors/git.js";
import { createdAfterLock, ownerInstance, selfStartToken } from "../core/procstart.js";
import { lockIsTaken, takeCaptureWrites, writeFileAtomic } from "../core/io.js";
import { refreshCommittableGrounding } from "./providers.js";
import { suggestCommitStyle } from "./commitStyle.js";
import { hunchPaths } from "../core/paths.js";
import { branchTip, gitDirs, headOf } from "../extractors/headfile.js";
import { aboutAny, keptHere, recordFiles } from "../extractors/keptHere.js";
import { DETACHED, unmergedTag } from "../extractors/landing.js";
import { currentSha } from "../extractors/rewrites.js";
import { JsonStore } from "../store/jsonStore.js";
import { KeptRecords, type KeptEntry } from "../store/keptRecords.js";
import { pinSharedRemote, sharedRemoteFor } from "./sharedRoute.js";
import { PARTIAL_FOLD, preCommitFoldMissing, takesPartialFold } from "./hooks.js";

export { pinSharedRemote, sharedRemoteFor };

export type MemoryHome = "public" | "private";

/** Flush one exact artifact home. Constitution repositories can explicitly
 * choose public even in unified mode, so this must not infer routing through
 * captureHome(isPrivate). The caller supplies the repository's actual home. */
export function flushMemoryHome(
  store: HunchStore,
  publicHunchDir: string,
  home: MemoryHome,
  message: string,
  remoteOverride?: HunchRemoteContract,
): "pushed" | "committed" | "held" | null {
  // A change to one's own records has nothing to commit, and its message may carry the reason.
  const named = message.split("\n", 1)[0]!.match(/\b(?:dec|bug|con|fnd|rb|tht)_\w+/g);
  if (named?.length && named.every((id) => store.isPersonalId(id))) return null;
  if (home === "private") {
    if (!store.privateAutoCommit || !store.privateDir) return null;
    claimMemory(store.publicRoot, store.privateDir);
    return commitAndPushHunch(store.privateDir, message, {
      push: true,
      protectedRepoRoot: store.publicRoot,
      remote: remoteOverride ?? sharedRemoteFor(store),
    });
  }
  if (!store.autoCommit) return null;
  // Same hold as flushCapture: the public commit stages all of .hunch/, so it would
  // otherwise sweep a capture that was just reported as held onto a branch the policy holds.
  if (holdsOnDefaultBranch(publicHunchDir)) return heldOrNothing(publicHunchDir);
  // Not held: whatever captures wrote is swept into this commit, so nothing is left to record.
  takeCaptureWrites(publicHunchDir);
  restoreForCommit(publicHunchDir);
  const grounding = refreshCommittableGrounding(dirname(publicHunchDir), store);
  return commitAndPushHunch(publicHunchDir, message, { push: false, alsoStage: grounding });
}

/** One completion flush per touched home. A mixed ingest/bootstrap can write
 * both homes; unchanged homes are cheap no-ops after the memory-only stage
 * check, while each real home becomes durable exactly once. */
export function flushMemoryHomes(
  store: HunchStore,
  publicHunchDir: string,
  homes: Iterable<MemoryHome>,
  message: string,
  remoteOverride?: HunchRemoteContract,
): Partial<Record<MemoryHome, "pushed" | "committed" | "held" | null>> {
  const results: Partial<Record<MemoryHome, "pushed" | "committed" | "held" | null>> = {};
  for (const home of new Set(homes)) {
    results[home] = flushMemoryHome(store, publicHunchDir, home, message, remoteOverride);
  }
  return results;
}

/** Auto-commit + push the overlay after a private write, when auto-commit is on. No-op
 *  otherwise (manual `hunch private --sync` still works). Never throws. */
export function flushPrivate(store: HunchStore, message: string): void {
  if (store.privateAutoCommit && store.privateDir) {
    claimMemory(store.publicRoot, store.privateDir);
    commitAndPushHunch(store.privateDir, message, {
      push: true,
      protectedRepoRoot: store.publicRoot,
      remote: sharedRemoteFor(store),
    });
  }
}

/** Auto-commit the store a capture landed in. Returns what ACTUALLY happened so callers
 *  never report a commit that was skipped: "pushed" (overlay committed + pushed),
 *  "committed" (commit created but not pushed — public .hunch/ rides the next push; an
 *  overlay commit whose merge/push failed retries on the next flush), or null (auto-commit
 *  off, no overlay for a private record, or the commit was skipped — lock held, safety
 *  backstop, nothing staged; the record stays on disk and the next flush sweeps it up),
 *  or "held" (a public capture left uncommitted by the auto-commit policy — see
 *  publicCommitHold; callers say why with heldNotice). */
export function flushCapture(
  store: HunchStore,
  publicHunchDir: string,
  isPrivate: Privacy,
  message: string,
  /** Long-lived callers can pin the route snapshot that admitted the write. */
  remoteOverride?: HunchRemoteContract,
  observe?: GitMemoryObserver,
  /** The kind just written: a memory policy can home kinds differently. */
  kind?: EntityKind,
  /** Answers the caller already has for this flush (FlushGitFacts). */
  facts?: FlushGitFacts,
): "pushed" | "committed" | "held" | null {
  return flushStore(store, publicHunchDir, isPrivate, message, remoteOverride, observe, true, kind, facts);
}

/** Auto-commit a state-contract write (`nuryel_write`, `hunch serve`). A state root is a
 *  dedicated data repository whose writes commit on whatever branch it serves, so the
 *  capture auto-commit policy (default-branch hold, `auto_commit`) never decides WHETHER it
 *  commits; outcomes as flushCapture otherwise. It decides only what stays out: a public
 *  write under an active hold hands the held list to commitAndPushHunch, which under the
 *  commit lock leaves out only still-new, hash-matching held files that no committed file
 *  names (see the header), commits everything else, and rewrites the list to what it left
 *  out. The grounding refresh runs only when nothing ends up held back (held records must
 *  not be counted in committed docs, as on the hold path). No held list, no active hold, or a private home:
 *  exactly flushStore. */
export function flushStateWrite(
  store: HunchStore,
  publicHunchDir: string,
  isPrivate: Privacy,
  message: string,
  remoteOverride?: HunchRemoteContract,
): "pushed" | "committed" | null {
  const base = () => flushStore(store, publicHunchDir, isPrivate, message, remoteOverride, undefined, false) as "pushed" | "committed" | null;
  if (store.captureHome(isPrivate, null) !== "public" || !store.autoCommit) return base();
  // next-commit never commits from a write: hold it (recording every dirty .hunch file) and
  // let the user's next commit carry it.
  if (holdsEveryWrite(readAutoCommitPolicy(publicHunchDir))) { recordHeldCaptures(publicHunchDir); return null; }
  const held = readHeldCaptures(publicHunchDir);
  if (Object.keys(held).length === 0) return base();
  if (publicCommitHold(publicHunchDir) === null) return base();
  // Capture writes nobody held are swept into this commit, as base would sweep them.
  takeCaptureWrites(publicHunchDir);
  return commitAndPushHunch(publicHunchDir, message, {
    push: false,
    holdBack: {
      entries: held,
      groundingIfNoneHeld: () => refreshCommittableGrounding(dirname(publicHunchDir), store),
      onResult: (still) => { withHeldLock(publicHunchDir, () => writeHeldCaptures(publicHunchDir, Object.fromEntries(still.filter((path) => path in held).map((path) => [path, held[path]!])))); },
    },
  });
}

/** Clone-local (gitignored, never committed) list of the public .hunch files a capture hold
 *  left uncommitted: relative path -> sha256 of the held bytes, or "deleted". */
function heldCapturesFile(publicHunchDir: string): string {
  return join(dirname(publicHunchDir), ".hunch-cache", "held-captures.json");
}

const stringMap = (value: unknown): Record<string, string> => value && typeof value === "object" && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
  : {};

/** Tolerant: a missing or unreadable list is empty. `staged` (next-commit only) is the blob oid
 *  the fold last staged per path; a version-1 reader that ignores it still reads `entries`. */
function readHeldFile(publicHunchDir: string): { entries: Record<string, string>; staged: Record<string, string> } {
  try {
    const parsed = JSON.parse(readFileSync(heldCapturesFile(publicHunchDir), "utf8")) as { version?: unknown; entries?: unknown; staged?: unknown } | null;
    const entries = parsed?.entries;
    if (parsed?.version !== 1 || !entries || typeof entries !== "object" || Array.isArray(entries)) return { entries: {}, staged: {} };
    return { entries: stringMap(entries), staged: stringMap(parsed.staged) };
  } catch { return { entries: {}, staged: {} }; }
}

function readHeldCaptures(publicHunchDir: string): Record<string, string> {
  return readHeldFile(publicHunchDir).entries;
}

/** Best effort, never throws: a lost list only means a later state write takes base behavior.
 *  `staged` omitted keeps the recorded staged oids of the paths that remain listed. */
function writeHeldCaptures(publicHunchDir: string, entries: Record<string, string>, staged?: Record<string, string>): void {
  const file = heldCapturesFile(publicHunchDir);
  try {
    if (Object.keys(entries).length === 0) { rmSync(file, { force: true }); return; }
    const keptStaged = Object.fromEntries(Object.entries(staged ?? readHeldFile(publicHunchDir).staged).filter(([path]) => path in entries));
    mkdirSync(dirname(file), { recursive: true });
    const byPath = (record: Record<string, string>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
    writeFileAtomic(file, JSON.stringify({ version: 1, entries: byPath(entries), ...(Object.keys(keptStaged).length ? { staged: byPath(keptStaged) } : {}) }, null, 2) + "\n");
  } catch { /* best effort */ }
}

/** sha256 of the file's current bytes, or "deleted" when it is gone. */
function heldHashOf(publicHunchDir: string, relPath: string): string {
  try { return createHash("sha256").update(readFileSync(join(publicHunchDir, relPath))).digest("hex"); }
  catch { return "deleted"; }
}

/** Put on the held list every public .hunch file a capture wrote in this process (since the
 *  last commit or hold took the log) that is still untracked, with the hash of its current
 *  bytes; prune entries no longer untracked. manifest.json is never held (a dirty manifest
 *  sends a state write to base anyway). Called wherever a
 *  public capture commit is held. Returns the dirty set it read, or null when it read none
 *  (nothing logged, or a failure). Never throws. */
export function recordHeldCaptures(publicHunchDir: string): Set<string> | null {
  let dirty: Set<string> | null = null;
  try {
    const writes = takeCaptureWrites(publicHunchDir).filter((path) => path !== "manifest.json");
    // next-commit holds every committable change, so it needs no capture-write log.
    const nextCommit = holdsEveryWrite(readAutoCommitPolicy(publicHunchDir));
    if (!nextCommit && writes.length === 0) return null;
    withHeldLock(publicHunchDir, () => {
      // Snapshot inside the lock: a concurrent writer's entry is never replaced by a stale list.
      const changed = hunchDirChangedPaths(publicHunchDir);
      if (changed === null) return;
      if (changed.all.includes("config.json") && leavesConfigOut(publicHunchDir)) changed.all = changed.all.filter((path) => path !== "config.json");
      dirty = new Set(changed.all);
      if (nextCommit) {
        // Tracked-modified and untracked, each with the hash of its current bytes: the
        // pre-commit fold stages exactly these and nothing the user changed since. A deletion
        // is never held: the default commit path refuses to commit one (no-deletion backstop).
        const all: Record<string, string> = {};
        for (const path of changed.all) { const hash = heldHashOf(publicHunchDir, path); if (hash !== "deleted" && !unreadableRecordFile(join(publicHunchDir, path))) all[path] = hash; }
        writeHeldCaptures(publicHunchDir, all);
        return;
      }
      // Only new (untracked) files can ever stay out of a state commit, so only they are listed.
      // A batch is atomic: one that also edits or deletes a tracked file (a supersede, a retire)
      // lists none of its files, so its new records are swept with the edit, as base.
      const entries: Record<string, string> = {};
      for (const [path, hash] of Object.entries(readHeldCaptures(publicHunchDir))) if (changed.untracked.has(path)) entries[path] = hash;
      const touchesTracked = writes.some((path) => dirty!.has(path) && !changed.untracked.has(path));
      if (!touchesTracked) for (const path of writes) if (changed.untracked.has(path)) entries[path] = heldHashOf(publicHunchDir, path);
      writeHeldCaptures(publicHunchDir, entries);
    });
  } catch { /* best effort: an unrecorded hold only means a later state write sweeps it */ }
  return dirty;
}

const HELD_LOCK_WAIT_MS = 2000;
const HELD_LOCK_STALE_MS = 30_000;
/** A lock this old is stale even when its pid is alive and cannot be proven reused (no start
 *  token off linux, no creation time): a fold takes milliseconds. */
const HELD_LOCK_MAX_AGE_MS = 10 * 60_000;
const heldLockWaiter = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

interface HeldLockOwner { pid: number; at: string; nonce: string; start?: string }

function readHeldLockOwner(lock: string): HeldLockOwner | null {
  try {
    const parsed = JSON.parse(readFileSync(lock, "utf8")) as Partial<HeldLockOwner> | null;
    return parsed && typeof parsed.pid === "number" && typeof parsed.at === "string" && typeof parsed.nonce === "string" ? parsed as HeldLockOwner : null;
  } catch { return null; }
}

function heldPidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/** Stale only when the owner process is dead, or alive but provably newer than the lock (a
 *  reused pid, same rule as writelock). An unreadable owner record falls back to age. */
function heldLockStale(lock: string): boolean {
  let age: number;
  try { age = Date.now() - statSync(lock).mtimeMs; } catch { return false; }
  const owner = readHeldLockOwner(lock);
  if (!owner) return age > HELD_LOCK_STALE_MS;
  if (owner.pid === process.pid) return age > HELD_LOCK_MAX_AGE_MS;
  // Linux records a process-instance token (/proc start time + boot id): string equality
  // proves the owner (live) or a reused pid (stale) without any clock.
  const instance = ownerInstance(owner.start, owner.pid);
  if (instance === "recycled") return true;
  if (instance === "same") return false;
  if (instance === "unprobeable") return age > HELD_LOCK_STALE_MS;
  if (!heldPidAlive(owner.pid)) return true;
  if (age > HELD_LOCK_MAX_AGE_MS) return true;
  return age > HELD_LOCK_STALE_MS && createdAfterLock(owner);
}

/** Claim a stale lock: one contender at a time holds `<lock>.break` (O_EXCL), re-checks that the
 *  lock is STILL stale (a fresh lock cannot appear while the stale one exists, so it cannot be
 *  taken by mistake), renames it to `<lock>.stale-<nonce>` and deletes that. Losers just retry. */
function breakStaleLock(lock: string): void {
  const gate = `${lock}.break`;
  let fd: number;
  try { fd = openSync(gate, "wx"); } catch {
    // A breaker that died leaves its gate behind: an old one is removed.
    try { if (Date.now() - statSync(gate).mtimeMs > HELD_LOCK_STALE_MS) rmSync(gate, { force: true }); } catch { /* retry */ }
    return;
  }
  try {
    if (!heldLockStale(lock)) return;
    const aside = `${lock}.stale-${randomBytes(6).toString("hex")}`;
    try { renameSync(lock, aside); } catch { return; }
    try { rmSync(aside, { force: true }); } catch { /* best effort */ }
  } finally {
    try { closeSync(fd); } catch { /* best effort */ }
    try { rmSync(gate, { force: true }); } catch { /* best effort */ }
  }
}

/** Run `fn` holding `held-captures.json.lock` (O_EXCL create with an owner record of pid, time
 *  and nonce; broken only when its owner is dead or the pid was reused, and released only if
 *  still ours). Every read-modify-write of the held list goes through it. Returns false
 *  without running `fn` when the lock cannot be taken within ~2 s. Never throws. */
export function withHeldLock(publicHunchDir: string, fn: () => void): boolean {
  const lock = heldCapturesFile(publicHunchDir) + ".lock";
  const nonce = randomBytes(8).toString("hex");
  let fd: number | null = null;
  try {
    mkdirSync(dirname(lock), { recursive: true });
    const deadline = Date.now() + HELD_LOCK_WAIT_MS;
    for (;;) {
      try {
        fd = openSync(lock, "wx");
        try { writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), nonce, start: selfStartToken() ?? undefined })); } catch { /* unreadable owner falls back to age */ }
        break;
      } catch (error) {
        if (!lockIsTaken(error)) return false;
        if (heldLockStale(lock)) {
          if (Date.now() >= deadline) return false;
          breakStaleLock(lock);
          Atomics.wait(heldLockWaiter, 0, 0, 25);
          continue;
        }
        if (Date.now() >= deadline) return false;
        Atomics.wait(heldLockWaiter, 0, 0, 25);
      }
    }
  } catch { return false; }
  try { fn(); return true; }
  catch { return true; }
  finally {
    try { closeSync(fd!); } catch { /* best effort */ }
    try { if (readHeldLockOwner(lock)?.nonce === nonce) rmSync(lock, { force: true }); } catch { /* best effort */ }
  }
}

const EMPTY_BLOB_OID = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
const FOLD_GIT_TIMEOUT_MS = 20_000;
const sha1Blob = (bytes: Buffer): string => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const sha256Of = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const chunksOf = <T,>(items: T[], size = 100): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

function foldGit(dir: string, env: NodeJS.ProcessEnv, args: string[], input?: string): Buffer | null {
  try {
    // --literal-pathspecs: a held key is a file name, never a glob or `:/` magic.
    return execFileSync("git", ["-C", dir, "--literal-pathspecs", "-c", "gc.auto=0", "-c", "core.quotePath=false", ...args], { env, input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: FOLD_GIT_TIMEOUT_MS });
  } catch { return null; }
}

/** path -> blob oid for one stage-0 entry per path; "conflict" for an unmerged path. Null when git fails. */
function indexOids(dir: string, env: NodeJS.ProcessEnv, paths: string[], modes?: Map<string, string>): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const chunk of chunksOf(paths)) {
    const raw = foldGit(dir, env, ["ls-files", "-s", "-z", "--", ...chunk]);
    if (raw === null) return null;
    for (const rec of raw.toString("utf8").split("\0").filter(Boolean)) {
      const tab = rec.indexOf("\t");
      const [mode, oid, stage] = rec.slice(0, tab).split(" ");
      const path = rec.slice(tab + 1).replace(/\\/g, "/");
      if (stage === "0") modes?.set(path, `${mode} ${oid}`);
      out.set(path, stage === "0" ? oid! : "conflict");
    }
  }
  return out;
}

/** path -> blob oid at HEAD (absent = not in HEAD). Null when git fails or HEAD is unborn. */
/**
 * Paths whose index entry is intent-to-add (`git add -N`). Worktree-vs-index diff reports
 * such an entry as added; a really staged file never shows as added there. Null when git fails.
 */
function intentToAddPaths(dir: string, env: NodeJS.ProcessEnv, paths: string[]): Set<string> | null {
  const out = new Set<string>();
  for (const chunk of chunksOf(paths)) {
    const raw = foldGit(dir, env, ["diff", "--no-ext-diff", "--no-renames", "--name-only", "--relative", "-z", "--diff-filter=A", "--", ...chunk]);
    if (raw === null) return null;
    for (const p of raw.toString("utf8").split("\0").filter(Boolean)) out.add(p);
  }
  return out;
}

function headOids(dir: string, env: NodeJS.ProcessEnv, paths: string[]): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const chunk of chunksOf(paths)) {
    const raw = foldGit(dir, env, ["ls-tree", "-r", "-z", "HEAD", "--", ...chunk]);
    if (raw === null) return null;
    for (const rec of raw.toString("utf8").split("\0").filter(Boolean)) {
      const tab = rec.indexOf("\t");
      const [, , oid] = rec.slice(0, tab).split(" ");
      out.set(rec.slice(tab + 1).replace(/\\/g, "/"), oid!);
    }
  }
  return out;
}

function worktreeBytes(publicHunchDir: string, relPath: string): Buffer | null {
  try { return readFileSync(join(publicHunchDir, relPath)); } catch { return null; }
}

/** Held paths that need no folding: already in HEAD with the recorded bytes (the user's commit
 *  took them), vanished (a recorded hash whose path is in the worktree, index, HEAD and a stash nowhere),
 *  or a legacy "deleted" record (a tracked deletion is never folded). */
function settledHeld(publicHunchDir: string, env: NodeJS.ProcessEnv, held: Record<string, string>): Set<string> | null {
  const paths = Object.keys(held);
  const head = headOids(publicHunchDir, env, paths);
  if (head === null) return null;
  const index = indexOids(publicHunchDir, env, paths);
  const done = new Set<string>();
  const stashed = paths.some((p) => worktreeBytes(publicHunchDir, p) === null) ? stashedFiles(publicHunchDir, env) : new Set<string>();
  for (const path of paths) {
    const recorded = held[path]!;
    if (recorded === "deleted") { done.add(path); continue; }
    const oid = head.get(path);
    const wt = worktreeBytes(publicHunchDir, path);
    if (oid === undefined) { if (wt === null && index && !index.has(path) && !stashed.has(path)) done.add(path); continue; }
    if (wt && sha256Of(wt) === recorded && sha1Blob(wt) === oid) { done.add(path); continue; }
    const blob = foldGit(publicHunchDir, env, ["cat-file", "blob", oid]);
    if (blob && sha256Of(blob) === recorded) done.add(path);
  }
  return done;
}

/** Held paths git now ignores (a rule added after the hold). The default commit path never
 *  stages an ignored path; check-ignore reports tracked files as not ignored, as `git add` sees them.
 *  Null when git cannot answer. */
function ignoredHeld(dir: string, env: NodeJS.ProcessEnv, paths: string[]): Set<string> | null {
  try {
    const r = spawnSync("git", ["-C", dir, "check-ignore", "-z", "--stdin"], { env, input: paths.join("\0") + "\0", timeout: FOLD_GIT_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
    if (r.error || (r.status !== 0 && r.status !== 1)) return null;
    return new Set(r.stdout.toString("utf8").split("\0").filter(Boolean).map((p) => p.replace(/\\/g, "/")));
  } catch { return null; }
}

/** next-commit only: drop held entries already settled (recorded bytes in HEAD, or gone
 *  everywhere), so a user commit (with or without the fold) leaves nothing stale on the list.
 *  Never throws. */
export function reconcileHeldCaptures(publicHunchDir: string): void {
  try {
    if (!holdsEveryWrite(readAutoCommitPolicy(publicHunchDir))) return;
    withHeldLock(publicHunchDir, () => {
      const held = readHeldCaptures(publicHunchDir);
      if (Object.keys(held).length === 0) return;
      const done = settledHeld(publicHunchDir, foreignRepoEnv(process.env), held);
      if (!done || done.size === 0) return;
      writeHeldCaptures(publicHunchDir, Object.fromEntries(Object.entries(held).filter(([path]) => !done.has(path))));
    });
  } catch { /* best effort */ }
}

/** Whether `auto_commit` is "next-commit" or "milestones": no hook, MCP call or state write of this process
 *  may then commit, or refresh a grounding doc on its own. */
export function inNextCommitMode(publicHunchDir: string): boolean {
  try { return holdsEveryWrite(readAutoCommitPolicy(publicHunchDir)); } catch { return false; }
}

export interface FoldResult {
  staged: string[];
  /** Why something that should have folded did not; null for a clean no-op or a success. */
  reason: string | null;
  /** One-line heads-up printed even with --quiet (files left out of an otherwise clean fold). */
  notice?: string;
}

/** Which waiting records go into the commit being made. A record belongs to the branch it was made
 *  on: a commit's decision goes where that commit is; one saved in talk goes into a commit of its
 *  branch, of a branch that took it in, or into the one that changes what it is about. Where work
 *  reaches the default branch through pull requests only, no commit is ever made there, so what
 *  was saved on it goes with the next one. The rest waits. */
function ridesAlong(publicHunchDir: string, env: NodeJS.ProcessEnv, paths: readonly string[], kept: KeptRecords | null): Set<string> {
  const root = dirname(publicHunchDir);
  const head = headOf(root);
  const text = new Map(paths.map((path) => [path, worktreeBytes(publicHunchDir, path)?.toString("utf8") ?? kept?.read(path)?.text ?? ""]));
  const once = <T,>(fn: () => T): (() => T) => { let v: { is: T } | undefined; return () => (v ??= { is: fn() }).is; };
  const tracked = once(() => headOids(publicHunchDir, env, [...paths]));
  const staged = once(() => (foldGit(root, env, ["diff", "--cached", "--name-only", "--no-renames", "--relative", "-z"])?.toString("utf8") ?? "").split("\0").filter((f) => f && !f.startsWith(".hunch/")));
  const reviewed = once(() => suggestCommitStyle(root).style === "milestones");
  const has = (ref: string): boolean => commitRepairStatus(ref, "HEAD", root, { probeMissing: false }) === "current";
  // A squash of its branch had brought it, and a revert of something else took it away.
  const wasHere = (path: string, made: KeptEntry): boolean =>
    !!foldGit(publicHunchDir, env, ["--literal-pathspecs", "log", "-1", `--since=${Math.floor(made.made / 1000) - 60}`, "--diff-filter=D", "--no-renames", "--format=%H", "HEAD", "--", path])?.toString("utf8").trim();
  const rides = (path: string): boolean => {
    const said = SAID.has(path.split("/")[0]!);
    let rec: { commit?: unknown; provenance?: { evidence?: unknown } } = {};
    try { rec = JSON.parse(text.get(path)!) as typeof rec; } catch { return true; }
    const made = kept?.read(path);
    if (path.startsWith("decisions/") && typeof rec.commit === "string") {
      const evidence = Array.isArray(rec.provenance?.evidence) ? rec.provenance.evidence.filter((e): e is string => typeof e === "string") : [];
      const branch = evidence.find((e) => e.startsWith("branch:"))?.slice(7) ?? (evidence.includes(`unmerged:${DETACHED}`) ? "" : made?.branch);
      if (branch === undefined || (branch && branch === head.branch)) return true;
      return commitRepairStatus(currentSha(root, rec.commit), "HEAD", root, { probeMissing: false }) !== "orphaned";
    }
    if (!said || !made || made.branch === head.branch || tracked()?.has(path)) return true;
    if (!made.branch) return has(made.at);
    const tip = branchTip(root, made.branch);
    if (!tip || (tip !== made.at && has(tip))) return true;
    return aboutAny(recordFiles(rec as Parameters<typeof recordFiles>[0]), staged()) || (onlyDefault(root, made.branch) && has(made.at) && reviewed()) || wasHere(path, made);
  };
  const go = new Set(paths.filter(rides));
  const idOf = (path: string): string => path.slice(path.indexOf("/") + 1, -".json".length);
  const names = (path: string, other: string): boolean => path !== other && text.get(path)!.includes(`"${idOf(other)}"`);
  // Nothing that goes may point at a record that stays: a new record brings what it names, and an
  // edit of a committed one (what a new decision replaces) waits for the record it names.
  for (let again = go.size < paths.length; again;) {
    again = false;
    for (const wait of paths.filter((p) => !go.has(p))) if ([...go].some((p) => !tracked()?.has(p) && names(p, wait))) { go.add(wait); again = true; }
  }
  for (const wait of paths.filter((p) => !go.has(p))) for (const p of [...go]) if (tracked()?.has(p) && names(p, wait)) go.delete(p);
  return go;
}

const onlyDefault = (root: string, branch: string): boolean => unmergedTag(root, branch).length === 0;

/** The copies of this checkout's records (store/keptRecords.ts), read and written like the store does. */
function keptStore(publicHunchDir: string): { json: JsonStore; kept: KeptRecords } | null {
  const paths = hunchPaths(dirname(publicHunchDir));
  const kept = KeptRecords.open(paths.root, paths.hunch);
  if (!kept) return null;
  const json = new JsonStore(paths);
  json.attachKept(kept);
  return { json, kept };
}

/** Untracked files a stash of the last day holds: written again, they would make its `pop` fail. */
function stashedFiles(publicHunchDir: string, env: NodeJS.ProcessEnv): Set<string> {
  const dirs = gitDirs(dirname(publicHunchDir));
  if (!dirs || !existsSync(join(dirs.common, "logs", "refs", "stash"))) return new Set();
  const lines = (args: string[], by: string): string[] => (foldGit(publicHunchDir, env, args)?.toString("utf8") ?? "").split(by).filter(Boolean);
  const recent = lines(["log", "-g", "-n5", "--format=%ct %P", "refs/stash", "--"], "\n").map((l) => l.split(" ")).filter(([at]) => Date.now() / 1000 - Number(at) < 86_400);
  return new Set(recent.flatMap(([, , , untracked]) => (untracked ? lines(["ls-tree", "-r", "-z", "--name-only", untracked], "\0") : [])));
}

/** Write the files of records Git took away with somebody else's change, for Hunch's own commit.
 *  The ones of another branch, and any git would ignore, stay as they are. */
function restoreHere(publicHunchDir: string, env: NodeJS.ProcessEnv, store: { json: JsonStore; kept: KeptRecords }, only: (path: string) => boolean = () => true): string[] {
  let missing = [...store.json.keptHere().keys()].filter(only);
  if (!missing.length) return [];
  const stashed = stashedFiles(publicHunchDir, env);
  missing = missing.filter((p) => !stashed.has(p));
  if (!missing.length) return [];
  const ignored = ignoredHeld(publicHunchDir, env, missing);
  if (!ignored) return [];
  const go = ridesAlong(publicHunchDir, env, missing.filter((p) => !ignored.has(p)), store.kept);
  return store.json.restoreKept([...go]);
}

/** Before a commit Hunch makes itself: what belongs here and lost its file goes in again. */
function restoreForCommit(publicHunchDir: string): void {
  try { const store = keptStore(publicHunchDir); if (store) restoreHere(publicHunchDir, foreignRepoEnv(process.env), store); } catch { /* still read from the copies */ }
}

/** Give the main checkout the files `stowWaiting` took out of a linked worktree, once their work has
 *  arrived here. Only where no commit of the person's would carry them (next-commit does), and each
 *  one once: a file deleted by hand afterwards stays deleted. */
export function bringBackStowed(publicHunchDir: string): void {
  try {
    const root = dirname(publicHunchDir);
    const dirs = gitDirs(root);
    if (!dirs || dirs.own !== dirs.common || readAutoCommitPolicy(publicHunchDir).kind === "next-commit" || gitHeadUnsettled(root) !== null) return;
    const store = keptStore(publicHunchDir);
    if (!store) return;
    const owed = new Set(store.kept.all().filter((e) => e.stowed).map((e) => e.path));
    if (!owed.size) return;
    for (const p of restoreHere(publicHunchDir, foreignRepoEnv(process.env), store, (path) => owed.has(path))) store.kept.setStowed(p, false);
  } catch { /* still read from the copies */ }
}

/** Take waiting records off the disk where they would be in the way, once their copy is safe: in a
 *  linked worktree, which `git worktree remove` refuses to delete over an untracked file, and on a
 *  branch they don't belong to, where `git add -A` would commit them. The store goes on reading
 *  the copy, and the next commit on their branch carries them. Without that mode a linked worktree
 *  is cleared too, and the main checkout gets the file back (`bringBackStowed`). */
export function stowWaiting(publicHunchDir: string): void {
  try {
    const root = dirname(publicHunchDir);
    const dirs = gitDirs(root);
    const store = keptStore(publicHunchDir);
    if (!dirs || !store) return;
    const without = !["manifest.json", "config.json", "team.json"].some((f) => existsSync(join(publicHunchDir, f)));
    const owes = !without && readAutoCommitPolicy(publicHunchDir).kind !== "next-commit";
    if (owes && dirs.own === dirs.common) return bringBackStowed(publicHunchDir);
    const untracked = [...(hunchDirChangedPaths(publicHunchDir)?.untracked ?? [])].filter((p) => SAID.has(p.split("/")[0]!));
    const safe = untracked.flatMap((p) => { const e = store.kept.read(p); return e && e.text === worktreeBytes(publicHunchDir, p)?.toString("utf8") ? [e] : []; });
    if (!safe.length) return;
    const told = without ? null : keptHere(root, publicHunchDir, headOf(root), safe);
    // In the main checkout the ones of this branch stay in sight; a commit's own decision goes with
    // its commit, and something somebody said must still be told from its copy.
    const stay = without || dirs.own !== dirs.common ? null : ridesAlong(publicHunchDir, foreignRepoEnv(process.env), safe.map((e) => e.path), store.kept);
    const ofACommit = (e: KeptEntry): boolean => { try { return e.path.startsWith("decisions/") && typeof (JSON.parse(e.text) as { commit?: unknown }).commit === "string"; } catch { return false; } };
    for (const e of safe) if (!told || (stay ? !stay.has(e.path) && (told.has(e.path) || ofACommit(e)) : told.has(e.path))) {
      if (owes && !store.kept.setStowed(e.path, true)) continue; // nothing would bring it back
      rmSync(join(publicHunchDir, e.path), { force: true });
    }
  } catch { /* they stay where they are */ }
}

/** The other checkouts of this repository may still have these records waiting as untracked files, and
 *  Git refuses a merge or a switch that would bring the same path. Once a commit here carries them,
 *  an identical one there goes back to its copy, which the store there goes on reading. */
function stowElsewhere(publicHunchDir: string, paths: readonly string[]): void {
  try {
    const root = realpathSync(dirname(publicHunchDir));
    const dirs = gitDirs(root);
    if (!dirs || !existsSync(join(dirs.common, "worktrees"))) return;
    const tops = worktreePaths(root).map((top) => { try { return realpathSync(top); } catch { return ""; } }).filter(Boolean);
    const inside = (top: string): boolean => root === top || root.startsWith(top + sep);
    const mine = tops.filter(inside).sort((a, b) => b.length - a.length)[0];
    if (!mine) return;
    for (const top of tops) {
      if (top === mine) continue;
      const other = join(top, relative(mine, root));
      const dir = join(other, ".hunch");
      const waiting = paths.filter((p) => SAID.has(p.split("/")[0]!) && existsSync(join(dir, p)));
      if (!waiting.length || readAutoCommitPolicy(dir).kind !== "next-commit") continue;
      // In its index the file is that checkout's own, staged or committed.
      const index = foldGit(dir, foreignRepoEnv(process.env), ["--literal-pathspecs", "ls-files", "-z", "--", ...waiting]);
      const kept = keptStore(dir)?.kept;
      if (index === null || !kept) continue;
      const tracked = new Set(index.toString("utf8").split("\0"));
      const safe = waiting.filter((p) => !tracked.has(p)).flatMap((p) => { const e = kept.read(p); return e && e.text === worktreeBytes(dir, p)?.toString("utf8") ? [e] : []; });
      const told = keptHere(other, dir, headOf(other), safe);
      for (const e of safe) if (told.has(e.path)) rmSync(join(dir, e.path), { force: true });
    }
  } catch { /* they stay where they are */ }
}

/** Whether the commit being made takes memory along at all: not in another mode, in a merge or
 *  rebase, or for a commit of chosen paths. */
export function foldsMemory(publicHunchDir: string): boolean {
  if (readAutoCommitPolicy(publicHunchDir).kind !== "next-commit" || process.env.HUNCH_SYNC) return false;
  return gitHeadUnsettled(dirname(publicHunchDir)) === null && !basename(process.env.GIT_INDEX_FILE ?? "").startsWith("next-index");
}

/** Whether anything is staged. When nothing is, git is about to say "nothing to commit", or was
 *  asked for an empty commit: memory must not turn that into a commit of its own. */
export function commitsSomething(publicHunchDir: string): boolean {
  const env = foreignRepoEnv(process.env);
  if (process.env.GIT_INDEX_FILE) env.GIT_INDEX_FILE = resolve(process.cwd(), process.env.GIT_INDEX_FILE);
  // Any answer but "no difference" counts, a repository without a first commit included.
  return foldGit(publicHunchDir, env, ["diff-index", "--cached", "--quiet", "HEAD", "--"]) === null;
}

/** The pre-commit fold (`hunch fold-held`): stage the held public .hunch/ files into the
 *  commit being made. All or nothing, and it never throws: any doubt stages nothing. */
export function foldHeldCaptures(publicHunchDir: string): FoldResult {
  const none = (reason: string | null = null): FoldResult => ({ staged: [], reason });
  try {
    if (readAutoCommitPolicy(publicHunchDir).kind !== "next-commit") return none();
    if (process.env.HUNCH_SYNC) return none();
    const store = keptStore(publicHunchDir);
    if (Object.keys(readHeldCaptures(publicHunchDir)).length === 0 && !store?.json.keptHere().size) return none();
    // A merge/rebase/cherry-pick/revert is not "the user's next commit", and one made with no
    // branch checked out may never be on any.
    if (gitHeadUnsettled(dirname(publicHunchDir)) !== null) return none();
    // `git commit <paths>` / `--only` runs the hook on a temp index; staging there would
    // desync the real index.
    const indexFile = process.env.GIT_INDEX_FILE;
    // It works where Hunch's post-commit hook brings the real one in line again.
    const partial = !!indexFile && basename(indexFile).startsWith("next-index");
    if (partial && !takesPartialFold(dirname(publicHunchDir))) return none("partial commit: held Hunch records not folded; they fold into your next full commit");
    const env = foreignRepoEnv(process.env);
    if (indexFile) env.GIT_INDEX_FILE = isAbsolute(indexFile) ? indexFile : resolve(process.cwd(), indexFile);
    let result = none();
    let restored: string[] = [];
    const locked = withHeldLock(publicHunchDir, () => {
      let { entries: held, staged: ownStaged } = readHeldFile(publicHunchDir);
      if ("config.json" in held && leavesConfigOut(publicHunchDir)) {
        const { "config.json": _, ...records } = held;
        writeHeldCaptures(publicHunchDir, held = records);
      }
      restored = store ? restoreHere(publicHunchDir, env, store) : [];
      if (restored.length) writeHeldCaptures(publicHunchDir, held = { ...held, ...Object.fromEntries(restored.map((path) => [path, heldHashOf(publicHunchDir, path)])) });
      const done = settledHeld(publicHunchDir, env, held);
      if (done && done.size > 0) {
        held = Object.fromEntries(Object.entries(held).filter(([path]) => !done.has(path)));
        writeHeldCaptures(publicHunchDir, held);
      }
      const absent = Object.keys(held).filter((path) => worktreeBytes(publicHunchDir, path) === null);
      const stashed = absent.length ? stashedFiles(publicHunchDir, env) : new Set<string>();
      const all = Object.keys(held).filter((path) => !stashed.has(path) || !absent.includes(path));
      if (all.length === 0) return;
      // The default commit path refuses a tracked .hunch/ deletion; so does the fold (it is
      // never recorded either). Say so once, with the count.
      const notices: string[] = [];
      const deletions = hunchDirUnstagedDeletions(publicHunchDir);
      if (deletions && deletions.length > 0) notices.push(`${deletions.length} tracked .hunch/ deletion(s) not folded: restore them or commit the deletion yourself`);
      let paths = all;
      // A held key must stay inside .hunch/: nothing absolute, no `..`, no backslashes.
      const escaping = paths.find((path) => isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.includes("\\") || path.split("/").includes(".."));
      if (escaping !== undefined) { result = none(`held .hunch/ files not staged: ${escaping} is outside .hunch/`); return; }
      // A path ignored after the hold is not staged (the default path never stages an ignored file).
      const ignored = ignoredHeld(publicHunchDir, env, paths);
      if (!ignored) { result = none("held .hunch/ files not staged: git could not report ignore rules"); return; }
      if (ignored.size > 0) {
        notices.push(`${ignored.size} saved record file(s) stay out of this commit and on this machine: Git ignores them now, because the memory moved out of this repository. \`hunch sync\` takes them along`);
        held = Object.fromEntries(Object.entries(held).filter(([path]) => !ignored.has(path)));
        writeHeldCaptures(publicHunchDir, held);
        paths = paths.filter((path) => !ignored.has(path));
      }
      const riding = ridesAlong(publicHunchDir, env, paths, store?.kept ?? null);
      paths = paths.filter((path) => riding.has(path));
      const notice = notices.length ? { notice: notices.join("; ") } : {};
      if (paths.length === 0) { result = { ...none(), ...notice }; return; }
      const head = headOids(publicHunchDir, env, paths);
      const preFold = new Map<string, string>();
      const index = indexOids(publicHunchDir, env, paths, preFold);
      if (!head || !index) { result = none("held .hunch/ files not staged: git could not report the index"); return; }
      const intentToAdd = intentToAddPaths(publicHunchDir, env, paths);
      if (!intentToAdd) { result = none("held .hunch/ files not staged: git could not report the index"); return; }
      for (const path of paths) {
        const recorded = held[path]!;
        const wt = worktreeBytes(publicHunchDir, path);
        if (wt === null || sha256Of(wt) !== recorded) {
          result = none(`.hunch/${path} was changed after Hunch saved it, so what is waiting stays out of this commit and goes along with the next one`);
          return;
        }
        let idx = index.get(path);
        // `git add -N` leaves an intent-to-add entry: nothing is staged yet. Only git's own
        // intent-to-add flag counts; a really staged empty file stays "different staged content".
        if (idx === EMPTY_BLOB_OID && head.get(path) === undefined && intentToAdd?.has(path)) idx = undefined;
        // The blob this fold staged last time counts as Hunch's own staging (a commit that was
        // rejected after the fold leaves it behind): the fold re-stages the current bytes over it.
        if (idx === "conflict" || (idx !== head.get(path) && idx !== sha1Blob(wt) && !(ownStaged[path] !== undefined && idx === ownStaged[path]))) {
          result = none(`held .hunch/ files not staged: ${path} already has different staged content`);
          return;
        }
      }
      // All or nothing: a failed chunk puts every path this fold touched back to its pre-fold entry.
      const rollback = (reason: string): void => {
        // Pathspec commands only: `update-index --index-info` reads paths root-relative and would
        // ignore the `-C .hunch` prefix. Each path goes back to its pre-fold index state.
        const toHead: string[] = [], toAbsent: string[] = [], toIntent: string[] = [];
        for (const path of paths) {
          if (intentToAdd.has(path)) toIntent.push(path);
          else if (!preFold.has(path)) toAbsent.push(path);
          else if (preFold.get(path)!.split(" ")[1] === head.get(path)) toHead.push(path);
          // else: already staged with the worktree bytes; re-adding the same bytes changed nothing.
        }
        let failed = 0;
        for (const chunk of chunksOf(toHead)) if (foldGit(publicHunchDir, env, ["reset", "-q", "--", ...chunk]) === null) failed += chunk.length;
        for (const chunk of chunksOf([...toAbsent, ...toIntent])) if (foldGit(publicHunchDir, env, ["rm", "--cached", "-q", "--ignore-unmatch", "--", ...chunk]) === null) failed += chunk.length;
        for (const chunk of chunksOf(toIntent)) if (foldGit(publicHunchDir, env, ["add", "-N", "--", ...chunk]) === null) failed += chunk.length;
        result = none(failed ? `${reason}; index restore failed for ${failed} path(s)` : reason);
      };
      if (partial) {
        // Before anything is staged: should the commit fail, this note does no harm.
        const prefix = foldGit(publicHunchDir, env, ["rev-parse", "--show-prefix"])?.toString("utf8").trim();
        if (!prefix) { result = none("held .hunch/ files not staged: git could not name their folder"); return; }
        writeFileAtomic(join(dirname(env.GIT_INDEX_FILE!), PARTIAL_FOLD), `${paths.map((path) => prefix + path).join("\n")}\n`);
      }
      // Same EOL handling as the default public capture commit (`commit --only` under
      // core.autocrlf=false, repository attributes honored): raw .hunch JSON bytes, no filters of
      // our own.
      for (const chunk of chunksOf(paths)) {
        if (foldGit(publicHunchDir, env, ["-c", "core.autocrlf=false", "add", "--", ...chunk]) === null) {
          rollback("held .hunch/ files not staged: git add failed");
          return;
        }
      }
      // Remember the blobs staged here, so a commit that fails after the fold (and a record
      // rewritten since) does not read as the user's own divergent staging next time.
      const after = indexOids(publicHunchDir, env, paths);
      const newStaged: Record<string, string> = {};
      if (after) for (const path of paths) {
        const oid = after.get(path);
        if (!oid || oid === "conflict") continue;
        // Only an entry this fold changed (or one it staged before and found again) is Hunch's own:
        // content the user staged that already matched the worktree stays the user's.
        const before = index.get(path);
        if (oid !== before || (ownStaged[path] !== undefined && before === ownStaged[path])) newStaged[path] = oid;
      }
      writeHeldCaptures(publicHunchDir, held, newStaged);
      result = { staged: paths, reason: null, ...notice };
    });
    if (result.staged.length) stowElsewhere(publicHunchDir, result.staged);
    // Not carried after all: back to the copy, so no file is left behind that nobody asked for.
    for (const path of restored) if (!result.staged.includes(path)) rmSync(join(publicHunchDir, path), { force: true });
    return locked ? result : none("held .hunch/ files not staged: the held list is busy");
  } catch (error) {
    return none(`held .hunch/ files not staged: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Kinds that hold what someone said or found, as against what Hunch notes by itself. */
const SAID: ReadonlySet<string> = new Set(["decisions", "findings", "constraints", "bugs", "runbooks", "thoughts"]);

function flushStore(
  store: HunchStore,
  publicHunchDir: string,
  isPrivate: Privacy,
  message: string,
  remoteOverride: HunchRemoteContract | undefined,
  observe: GitMemoryObserver | undefined,
  holdOnDefaultBranch: boolean,
  kind?: EntityKind,
  facts?: FlushGitFacts,
): "pushed" | "committed" | "held" | null {
  if (kind && SAID.has(kind)) noteSaved(dirname(publicHunchDir));
  if (store.keepsPersonal(kind ?? null, isPrivate)) return null; // working privately: nothing to commit or push
  // Follow the same routing as HunchStore.captureHome: unified ("shared") mode homes
  // EVERY capture in the overlay, so the flush must go there too — one source of truth.
  if (store.captureHome(isPrivate, kind ?? null) === "private") {
    if (store.privateAutoCommit && store.privateDir) {
      claimMemory(store.publicRoot, store.privateDir);
      return commitAndPushHunch(store.privateDir, message, {
        push: true,
        observe,
        protectedRepoRoot: store.publicRoot,
        remote: remoteOverride ?? sharedRemoteFor(store),
      });
    }
    return null;
  }
  if (!store.autoCommit) return null;
  // One rev-parse answers the commit's layout questions (MemoryRepoProbe), taken on first use.
  const probe = facts?.probe ?? lazyMemoryRepoProbe(publicHunchDir);
  // A capture commits only where the auto-commit policy allows (by default never onto the
  // default branch: task and capture commits landed on main between the user's own). The
  // record stays on disk; the user's next commit carries it, or the next capture on an
  // allowed branch sweeps it up. Held before
  // the grounding refresh, so an automatic capture (hook sync, MCP) leaves tracked docs at
  // HEAD instead of counting a record that `git commit -a` would leave behind; by-hand CLI
  // commands refresh them on disk themselves (publicFlushCommitsGrounding in the CLI).
  if (holdOnDefaultBranch && holdsOnDefaultBranch(publicHunchDir)) return heldOrNothing(publicHunchDir);
  // Not held: whatever captures wrote is swept into this commit, so nothing is left to record.
  takeCaptureWrites(publicHunchDir);
  restoreForCommit(publicHunchDir);
  // A public capture changes record counts, so refresh git-clean grounding docs and fold
  // them into the SAME memory commit — otherwise every capture re-stales the committed
  // counts and the release gate's clean-tree check fails on the next CI index.
  const grounding = refreshCommittableGrounding(dirname(publicHunchDir), store);
  return commitAndPushHunch(publicHunchDir, message, { push: false, alsoStage: grounding, observe, facts: { ...facts, probe } });
}

/** What a caller prints for a "held" flush, so a solo user on main is never left
 *  wondering why the capture commit stopped appearing. */
export const HELD_ON_DEFAULT_BRANCH = "not auto-committed: the default branch is checked out — your next commit that adds .hunch/ carries it (to restore auto-commit there, set \"autoCommitDefaultBranch\": true in .hunch/local.json)";

/** A hold reports "held" only when there is something left for the next commit; a clean
 *  .hunch/ is null, as an unheld flush with nothing staged would be. */
function heldOrNothing(publicHunchDir: string): "held" | null {
  const dirty = recordHeldCaptures(publicHunchDir);
  return (dirty ? dirty.size > 0 : hunchDirHasChanges(publicHunchDir)) ? "held" : null;
}

/** Whether an automatic public memory commit must be held under the auto-commit policy
 *  (publicCommitHold). Shared by flushStore and `hunch sync`. */
export function holdsOnDefaultBranch(publicHunchDir: string): boolean {
  return publicCommitHold(publicHunchDir) !== null;
}

/** What becomes of a held record's file: see `stowWaiting` for the linked worktree. */
function whereItStays(publicHunchDir: string): string {
  const dirs = gitDirs(dirname(publicHunchDir));
  return dirs && dirs.own !== dirs.common
    ? "commit the record here with your work, or its file moves to the main checkout once this branch is merged there"
    : "the record stays in .hunch/ for you to commit";
}

/** Why an automatic public memory commit in `publicHunchDir` is held, or null when it may
 *  commit. Follows the team's `auto_commit` in .hunch/config.json, read fresh each call:
 *  false holds everywhere; `{ "branches": [...] }` commits only on a listed branch (exact
 *  name; the per-machine default-branch opt-ins do not override the team list); an
 *  unreadable or malformed value holds (fail closed); absent or true keeps the default —
 *  hold on the default branch unless this machine opted back in, on a deployment branch
 *  (isDeployBranch; only an explicit branch list commits there), and on a detached HEAD,
 *  where a commit belongs to no branch and is what a deploy script checks out. */
export function publicCommitHold(publicHunchDir: string): string | null {
  const policy = readAutoCommitPolicy(publicHunchDir);
  const stays = whereItStays(publicHunchDir);
  switch (policy.kind) {
    case "off":
      return `not auto-committed: .hunch/config.json sets "auto_commit": false — ${stays}`;
    case "invalid":
      return `not auto-committed: ${policy.problem} — ${stays}`;
    case "next-commit":
      return "goes along with your next commit";
    case "milestones":
      return "not committed yet: Hunch commits memory once, when this operation is finished (or run hunch milestone)";
    case "branches": {
      const branch = checkedOutBranch(dirname(publicHunchDir));
      if (branch && policy.branches.includes(branch)) return null;
      const listed = policy.branches.length ? policy.branches.join(", ") : "none";
      const where = branch ? `branch "${branch}" is not listed in` : "HEAD is detached, and commits follow only";
      return `not auto-committed: ${where} auto_commit.branches in .hunch/config.json (${listed}) — ${stays}`;
    }
    case "default":
      return publicBranchHold(publicHunchDir);
  }
}

/** Why the checked-out branch takes no commit of Hunch's own, whatever the mode; null when it may. */
export function publicBranchHold(publicHunchDir: string): string | null {
  const root = dirname(publicHunchDir);
  const stays = whereItStays(publicHunchDir);
  if (onDefaultBranch(root)) return defaultBranchCommitsAllowed(publicHunchDir) ? null : HELD_ON_DEFAULT_BRANCH;
  const branch = checkedOutBranch(root);
  if (!branch) return `not auto-committed: HEAD is detached, so a commit would belong to no branch — ${stays}`;
  if (isDeployBranch(branch)) return `not auto-committed: "${branch}" is a deployment branch — ${stays} (to allow it, list the branch in auto_commit.branches in .hunch/config.json)`;
  return null;
}

/** The notice a caller prints for a "held" public flush: the policy's actual reason. */
export function heldNotice(publicHunchDir: string): string {
  if (inNextCommitMode(publicHunchDir) && preCommitFoldMissing(dirname(publicHunchDir))) return "waiting in .hunch/: no Git hook of Hunch's carries it here, so it goes along with the next commit your assistant makes, not with one made by hand";
  return publicCommitHold(publicHunchDir) ?? HELD_ON_DEFAULT_BRANCH;
}

/** Opt back in to capture commits on the default branch: `autoCommitDefaultBranch: true`
 *  in the per-machine .hunch/local.json, or HUNCH_AUTO_COMMIT_DEFAULT_BRANCH=1. Applies
 *  only when .hunch/config.json sets no `auto_commit` branch list. */
export function defaultBranchCommitsAllowed(publicHunchDir: string): boolean {
  if (process.env.HUNCH_AUTO_COMMIT_DEFAULT_BRANCH === "1") return true;
  try {
    const raw = readFileSync(join(publicHunchDir, "local.json"), "utf8");
    const local: unknown = JSON.parse(raw.startsWith("\uFEFF") ? raw.slice(1) : raw);
    return !!local && typeof local === "object" && (local as { autoCommitDefaultBranch?: unknown }).autoCommitDefaultBranch === true;
  } catch {
    return false;
  }
}
