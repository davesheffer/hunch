/** Durable file writes for the Hunch. */
import { closeSync, fchmodSync, fsyncSync, linkSync, lstatSync, openSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";

let counter = 0;

/** Process-global log of files the atomic writers published (or noteFileWrite named), as
 *  absolute paths. A capture hold reads it (takeCaptureWrites) to record exactly which public
 *  .hunch files it left uncommitted, so a later state write can leave those out of its commit.
 *  State writers run inside withoutCaptureLog, so their files never enter it. */
const captureLog = new Set<string>();
let captureLogSuppressed = 0;

/** Past this many entries the log is cleared rather than grown, so a long-lived process whose
 *  writes no hold or commit drains stays bounded. Losing attribution only means a later state
 *  write sweeps those files: the base behavior. */
const CAPTURE_LOG_LIMIT = 10000;

/** Log a change to `file` (a write, or a removal made outside the atomic writers). */
export function noteFileWrite(file: string): void {
  if (captureLogSuppressed !== 0) return;
  if (captureLog.size >= CAPTURE_LOG_LIMIT) captureLog.clear();
  captureLog.add(resolve(file));
}

/** Run `fn` with the capture-write log suppressed: nothing it writes is logged, even when it
 *  throws midway. Synchronous only: an async `fn` would resume outside the suppression. */
export function withoutCaptureLog<T>(fn: () => T): T {
  captureLogSuppressed++;
  try { return fn(); } finally { captureLogSuppressed--; }
}

/** Remove and return the logged writes inside `underDir`, relative to it with forward slashes.
 *  Entries outside it stay logged. */
export function takeCaptureWrites(underDir: string): string[] {
  const base = resolve(underDir);
  const taken: string[] = [];
  for (const path of captureLog) {
    const rel = relative(base, path);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) continue;
    captureLog.delete(path);
    taken.push(rel.replace(/\\/g, "/"));
  }
  return taken;
}

/** Every memory folder a store of this process opened, and who may refuse a change in it: one
 *  answer per clone that uses the folder (store/privateGate.ts). Both atomic writers and
 *  JsonStore's removal ask here, so no command, tool or hook can write around it. */
const memoryHomes = new Map<string, Map<string, (rel: string) => string | null>>();

export function guardMemoryHome(dir: string, clone: string, refusal: (rel: string) => string | null): void {
  let real = resolve(dir);
  try { real = realpathSync(dir); } catch { /* not created yet */ }
  for (const path of new Set([resolve(dir), real])) {
    const known = memoryHomes.get(path);
    if (known) known.set(clone, refusal); else memoryHomes.set(path, new Map([[clone, refusal]]));
  }
}

/** Why `file` may not change now, or null. */
export function memoryWriteRefusal(file: string): string | null {
  if (!memoryHomes.size) return null;
  const path = resolve(file);
  for (let dir = path; ; dir = dirname(dir)) {
    const asked = memoryHomes.get(dir);
    if (asked) {
      const rel = relative(dir, path).replace(/\\/g, "/");
      for (const refusal of asked.values()) { const why = refusal(rel); if (why) return why; }
    }
    if (dirname(dir) === dir) return null;
  }
}

export function admitMemoryWrite(file: string): void {
  const why = memoryWriteRefusal(file);
  if (why) throw new Error(why);
}

const renameRetryDelaysMs = [10, 20, 40, 80] as const;
const renameRetryWaiter = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

/**
 * Write `data` to `file` via a temp file + rename, so an interrupted write can't
 * leave the target truncated (the symbols/edges index is the worst to half-write).
 *
 * Durability (issue #34): the temp file is fsync'd BEFORE the rename, and the
 * parent directory best-effort after it. A process kill was always safe (page
 * cache preserves ordering), but on power loss / OS crash the rename's metadata
 * could reach disk before the temp file's data blocks — leaving the target
 * present but truncated or garbage, the exact state the atomic-write invariant
 * (con_902759b3dc) exists to prevent.
 *
 * Windows caveat: renameSync can't REPLACE a file another process holds open (even
 * for read) — it throws EPERM/EBUSY/EACCES, exactly when the MCP server is reading
 * while a CLI writes. Retry that atomic replacement with bounded backoff. If the
 * contention persists, fail with the old target untouched; never trade availability
 * for a direct write that an interruption could truncate. Failed writes clean up the
 * temporary file.
 *
 * `data` may also be a sequence of parts, for a file too large to hold in memory whole.
 */
export function writeFileAtomic(file: string, data: string | Uint8Array | Iterable<string>): void {
  admitMemoryWrite(file);
  const tmp = `${file}.tmp${process.pid}.${counter++}`;
  let mode: number | undefined;
  try {
    const existing = lstatSync(file);
    if (existing.isFile()) mode = existing.mode & 0o777;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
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

/** Persist the rename itself (the directory entry). POSIX semantics; Windows
 *  cannot open directories for fsync, so this is a silent no-op there — NTFS
 *  journals the metadata on its own schedule. */
function fsyncDirBestEffort(dir: string): void {
  try {
    const fd = openSync(dir, "r");
    try { fsyncSync(fd); } finally { closeSync(fd); }
  } catch { /* platform without directory fsync — best effort by contract */ }
}

function renameWithContentionRetry(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const delayMs = renameRetryDelaysMs[attempt];
      if (delayMs === undefined || !isRenameContention(error)) throw error;
      Atomics.wait(renameRetryWaiter, 0, 0, delayMs);
    }
  }
}

/** Well under the two seconds a waiter gives one holder. */
const LOCK_RELEASE_MS = 1_200;
/** Release a lock folder this process owns. Windows refuses to remove a folder while a waiter
 *  (or a virus scanner) has a file in it open for a moment. Giving up there would leave a lock
 *  whose owner is alive, so nobody could take it over until this process ends. */
export function removeLockDir(lock: string): void {
  const giveUpAt = Date.now() + LOCK_RELEASE_MS;
  for (;;) {
    try {
      rmSync(lock, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() >= giveUpAt || !(isRenameContention(error) || (error as NodeJS.ErrnoException).code === "ENOTEMPTY")) throw error;
      // Uneven, so it doesn't keep step with waiters who look at a fixed interval.
      Atomics.wait(renameRetryWaiter, 0, 0, 3 + Math.random() * 12);
    }
  }
}

function isRenameContention(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EPERM" || code === "EBUSY" || code === "EACCES";
}

/** Atomically create a complete file only when no target exists. A same-dir
 * hard link publishes the fully written temp inode with create-if-absent
 * semantics, so concurrent lifecycle writers can never be overwritten. */
export function writeFileAtomicIfAbsent(file: string, data: string | Uint8Array): boolean {
  admitMemoryWrite(file);
  const tmp = `${file}.tmp${process.pid}.${counter++}`;
  // An occupied temp path is an error, not evidence that the target exists.
  // Only enter the publication/cleanup block once we own the temporary file.
  writeFileAtomicTmp(tmp, data);
  try {
    linkSync(tmp, file);
    noteFileWrite(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  } finally {
    // Not silently best-effort (issue #38): after linkSync succeeds the target
    // shares the temp inode, so a swallowed unlink failure (a Windows AV scanner
    // or indexer briefly holding tmp) leaves the published file with nlink=2 —
    // which validateExistingFile rejects as hard-linked — plus a stray .tmp.
    cleanupTmp(tmp);
  }
}

/** Write + fsync a fresh temp file (shared by both atomic writers). */
function writeFileAtomicTmp(tmp: string, data: string | Uint8Array | Iterable<string>, mode?: number): void {
  // Exclusive creation rejects stale files and links without truncating their
  // contents. If open fails, the path belongs to somebody else: never unlink it.
  const fd = openSync(tmp, "wx", mode ?? 0o666);
  const parts = typeof data === "string" || data instanceof Uint8Array ? [data] : data;
  try {
    const write = (data: string | Uint8Array): void => {
      writeFileSync(fd, data);
    };
    try {
      for (const part of parts) write(part);
      // The replacement inode must retain an existing file's permissions,
      // including private config files that contain credentials.
      if (mode !== undefined) fchmodSync(fd, mode);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    cleanupTmp(tmp);
    throw error;
  }
}

/** Remove a temp file, riding out a transient external hold (AV/indexer) with one
 *  short retry; a persistent failure is REPORTED, never swallowed — a leaked tmp
 *  beside a hard-link-published target keeps that target at nlink=2. */
function cleanupTmp(p: string): void {
  try {
    rmSync(p, { force: true });
    return;
  } catch { /* transient hold — retry once below */ }
  Atomics.wait(renameRetryWaiter, 0, 0, 50);
  try {
    rmSync(p, { force: true });
  } catch (e) {
    console.warn(`[hunch] temp file left behind (its published target keeps nlink=2 until it is removed): ${p} (${(e as Error).message})`);
  }
}

const LEFTOVER = /\.tmp(\d+)\.\d+$/;
const HOUR_MS = 60 * 60 * 1000;

function mayBeAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
}

/** Remove the temp files that a killed writeFileAtomic left in these folders; an index leaves one of
 *  many megabytes. A write touches its file all the time and ends within seconds, so a file is left
 *  over once it has not changed for an hour and the process in its name is gone. While some process
 *  has that number it could still be the writer (or, over a network volume, one on another machine
 *  could), so then only after a day. Best effort. Returns how many went. */
export function sweepLeftoverWrites(dirs: Iterable<string>, now = Date.now()): number {
  let removed = 0;
  for (const dir of dirs) {
    let names: string[];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const pid = Number(LEFTOVER.exec(name)?.[1] ?? 0);
      if (!pid) continue;
      try {
        const file = join(dir, name);
        const stat = lstatSync(file);
        if (!stat.isFile() || now - stat.mtimeMs < (mayBeAlive(pid) ? 24 : 1) * HOUR_MS) continue;
        rmSync(file, { force: true });
        removed++;
      } catch { /* somebody else has it, or already removed it */ }
    }
  }
  return removed;
}

/** A rewrite with the same bytes changes nothing anyone reads when the doc is a plain
 *  file with one link the process owns: the atomic write would only swap the inode.
 *  A symlink, a hard link, or a foreign owner is rewritten as before (the write
 *  replaces it with a regular file of this process). */
export function sameBytesRewriteIsNoop(file: string): boolean {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) return false;
    if (typeof process.getuid === "function" && (stat.uid !== process.getuid() || stat.gid !== process.getgid?.())) return false;
    return true;
  } catch {
    return false;
  }
}

/** Creating a lock failed because another process has it. While Windows is still removing the last
 *  holder's file or folder it says "not permitted" instead of "exists": also a reason to wait. */
export function lockIsTaken(error: unknown): boolean {
  const { code } = error as NodeJS.ErrnoException;
  return code === "EEXIST" || code === "EPERM";
}

/** Whether nothing can be written in a folder: a read-only disk, or another user's. Tried, because a
 *  permission check says yes to root on a read-only disk. */
export function cannotWriteIn(dir: string): boolean {
  const probe = join(dir, `probe.tmp-${process.pid}`);
  try { writeFileAtomic(probe, ""); rmSync(probe, { force: true }); return false; }
  catch (e) { return ["EROFS", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? ""); }
}
