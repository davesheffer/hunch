/** Rule lifecycle: draft -> active -> (challenged) -> retired. Helpers over the store. */
import { appendFileSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync, type Stats } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { storeArtifactPath } from "./storeArtifact.js";
import { replacedBy } from "./standing.js";
import type { Constraint } from "./types.js";
import type { HunchStore } from "../store/hunchStore.js";

/** The one way a rule is retired: closes the window and remembers the pre-retire status so a restore returns to it. */
export function retireRecord<T extends Constraint>(con: T, now: string, extra: Partial<Constraint> = {}): T {
  return { ...con, ...extra, status: "retired", valid_to: now, ...(con.status === "draft" || con.status === "active" ? { retired_from: con.status } : {}) };
}

export type RuleState = "draft" | "active" | "challenged" | "retired";

function find(store: HunchStore, id: string): Constraint {
  const c = store.recs("constraints").find((r) => r.id === id);
  if (!c) throw new Error(`no such rule: ${id}`);
  return c;
}

export function displayState(c: Constraint): RuleState {
  if (c.status === "retired") return "retired";
  if (c.status === "draft") return "draft";
  return c.challenge ? "challenged" : "active";
}

/** Open a challenge; the rule stays enforced (status unchanged). */
export function challengeRule(store: HunchStore, id: string, o: { reason: string; by_session?: string | null; by_run?: string | null }): Constraint {
  const c = find(store, id);
  if (c.status === "retired") throw new Error(`${id} is retired; nothing to challenge`);
  // An existing challenge is a record of who disputed the rule and why; only a person's `challenge clear` removes it.
  if (c.challenge) throw new Error(`${id} is already challenged (${c.challenge.reason}); the existing challenge is kept. A person can clear it with: hunch challenge clear ${id} --reason "<why>"`);
  const reason = (o.reason ?? "").trim();
  if (!reason) throw new Error("a challenge needs a non-empty reason");
  return store.putWhereItLives("constraints", {
    ...c, challenge: { reason, by_session: o.by_session ?? null, by_run: o.by_run ?? null, at: new Date().toISOString() },
  });
}

/** Rules in use that nobody signed and that `id` was recorded to replace. Left out: one that a
 *  private overlay and the public files both hold (only one copy could be closed), and the
 *  team's while this clone works privately. */
export function replacedRules(store: HunchStore, id: string): Constraint[] {
  return store.allRecs("constraints").filter((c) => c.id !== id && c.status !== "retired" && !c.valid_to && replacedBy(c) === id
    && !(store.workingPrivately && !store.isPersonal("constraints", c.id))
    && !(store.getPrivateRec("constraints", c.id) && store.json.get("constraints", c.id)));
}
export const supersededNote = (c: Constraint, by: string, now: string, reason = ""): string => `${c.rationale ? `${c.rationale}\n` : ""}Superseded by ${by} ${now}${reason ? `: ${reason}` : ""}`;

/** Clear a challenge. The reason is kept in the rule's rationale trail (the store has no separate audit log; git history holds the rest). */
export function clearChallenge(store: HunchStore, id: string, o: { reason: string }): Constraint {
  const c = find(store, id);
  if (!c.challenge) throw new Error(`${id} has no open challenge`);
  const reason = (o.reason ?? "").trim();
  const note = `Challenge cleared ${new Date().toISOString()}${reason ? `: ${reason}` : ""}`;
  return store.putWhereItLives("constraints", { ...c, challenge: null, rationale: c.rationale ? `${c.rationale}\n${note}` : note });
}

export function activateRule(store: HunchStore, id: string): Constraint {
  const c = find(store, id);
  if (c.status !== "draft") throw new Error(`${id} is ${c.status}, not draft`);
  return store.putWhereItLives("constraints", { ...c, status: "active" });
}

const SUPERSEDED_RE = /Superseded by (con_[A-Za-z0-9_]+)/;

/** Retire `oldId` in favour of `newId` (a draft successor becomes active). ConstraintSchema has no
 *  superseded_by field, so the link is recorded in the old rule's rationale ("Superseded by con_x"). */
export function replaceRule(store: HunchStore, oldId: string, newId: string, o: { reason?: string } = {}): { old: Constraint; next: Constraint } {
  if (oldId === newId) throw new Error("a rule cannot replace itself");
  const old = find(store, oldId), next = find(store, newId);
  if (old.status === "retired") throw new Error(`${oldId} is already retired`);
  if (next.status === "retired") throw new Error(`${newId} is retired and cannot replace ${oldId}`);
  const now = new Date().toISOString();
  const reason = o.reason?.trim();
  // Activate the successor FIRST (enforcement never lapses); the `replaces` marker lets a re-run finish a half-done replace.
  let nextSaved = next.status === "draft" ? store.putWhereItLives("constraints", { ...next, status: "active", replaces: oldId }) : next;
  try {
    const oldSaved = store.putWhereItLives("constraints", {
      ...retireRecord(old, now, { rationale: supersededNote(old, newId, now, reason) }),
    });
    // Clearing the marker is cosmetic (pendingReplaces ignores it once old is retired), so a failure here is not an error.
    for (const o2 of store.recs("constraints")) if (o2.id !== newId && o2.replaces === oldId) { try { store.putWhereItLives("constraints", { ...o2, replaces: undefined }); } catch { /* cosmetic */ } }
    if (nextSaved.replaces === oldId) { try { nextSaved = store.putWhereItLives("constraints", { ...nextSaved, replaces: undefined }); } catch { /* stale marker is harmless */ } }
    return { old: oldSaved, next: nextSaved };
  } catch (e) {
    throw new Error(`replace ${displayId(oldId)} -> ${displayId(newId)} is incomplete: ${displayId(newId)} is active and ${displayId(oldId)} is still active (both enforced). Finish with: ${finishReplaceHint(oldId, newId)} (cause: ${(e as Error).message})`);
  }
}

/** Replaces left half-done by a crash: an active rule whose active successor still carries the marker. */
/** True when a record id is safe to paste into a shell command line (no quotes, `$`, backticks,
 *  whitespace or control/escape characters). Ids are free-form for compatibility, so any printed
 *  "Finish with: hunch replace ..." hint must check this first. */
export function isShellSafeId(id: string): boolean {
  // Same first-character rule as the store's safeFileId: a leading "-" would be parsed as a CLI option.
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id);
}

/** An id quoted for terminal display: JSON escapes C0 controls; also escape DEL, C1 controls
 *  (e.g. U+009B CSI), line/paragraph separators and bidi overrides, which JSON.stringify leaves raw. */
export function displayId(id: string): string {
  return JSON.stringify(id).replace(/[\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

/** The finishing command for a half-done replace, or a quoted description when an id is unsafe. */
export function finishReplaceHint(oldId: string, newId: string): string {
  return isShellSafeId(oldId) && isShellSafeId(newId)
    ? `hunch replace ${oldId} --with ${newId} --reason "<why>"`
    : `hunch replace <old> --with <new> (ids ${displayId(oldId)} and ${displayId(newId)} contain characters that are unsafe to paste)`;
}

export function pendingReplaces(store: HunchStore): Array<{ old: string; next: string }> {
  const recs = store.recs("constraints");
  return recs.filter((n) => n.status === "active" && n.replaces)
    .filter((n) => n.replaces !== n.id && recs.some((o) => o.id === n.replaces && o.status !== "retired"))
    .map((n) => ({ old: n.replaces as string, next: n.id }));
}

function sourceDecision(store: HunchStore, c: Constraint) {
  return c.source_decision ? store.recs("decisions").find((d) => d.id === c.source_decision) : undefined;
}

export function ruleView(store: HunchStore, c: Constraint) {
  const dec = sourceDecision(store, c);
  return {
    id: c.id, statement: c.statement, severity: c.severity, scope: c.scope, status: displayState(c),
    challenge: c.challenge ?? null, source_decision: c.source_decision ?? null,
    source_session: c.source_session ?? null, source_run: c.source_run ?? null,
    why: dec ? { id: dec.id, title: dec.title } : null,
    superseded_by: c.status === "retired" ? (SUPERSEDED_RE.exec(c.rationale ?? "")?.[1] ?? null) : null,
    valid_from: c.valid_from ?? null, valid_to: c.valid_to ?? null,
  };
}

export function ruleDetail(store: HunchStore, id: string) {
  const c = find(store, id);
  const dec = sourceDecision(store, c);
  return {
    ...ruleView(store, c),
    why_detail: dec
      ? {
          id: dec.id, title: dec.title, rationale: dec.decision && dec.context ? `${dec.decision}\n${dec.context}` : (dec.decision || dec.context || ""),
          rejected: (dec.alternatives_rejected ?? []).map((option) => ({ option, reason: "" })),
        }
      : null,
  };
}

/** Size at which the rule-check log is rotated to rule-checks.jsonl.1 (mutable so tests can lower it). */
export const ruleLogLimits = { maxBytes: 4 * 1024 * 1024 };

function lstatOrNull(path: string): Stats | null {
  try { return lstatSync(path); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
}

const LOCK_STALE_MS = 10_000;

function removeAny(path: string): void {
  try { unlinkSync(path); } catch { try { rmdirSync(path); } catch { /* best effort */ } }
}

/** Create the lock exclusively and stamp it with our token; false if it already exists (or cannot be made). */
function createLock(lock: string, token: string): boolean {
  let fd: number | undefined;
  try { fd = openSync(lock, "wx"); writeFileSync(fd, token); return true; }
  catch { return fd !== undefined; }
  finally { if (fd !== undefined) { try { closeSync(fd); } catch { /* */ } } }
}

/** Under the lock: fold orphan .rot files (a crashed rotator) back into the log and drop leftover .stale locks. */
function sweepOrphans(lock: string, file: string): void {
  try {
    const dir = dirname(file), base = basename(file);
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      const isRot = n.startsWith(base + ".") && n.endsWith(".rot"), isStale = n.startsWith(basename(lock) + ".") && n.endsWith(".stale");
      if (!isRot && !isStale) continue;
      const st = lstatOrNull(p);
      if (!st || Date.now() - st.mtimeMs < LOCK_STALE_MS) continue;
      if (isRot && st.isFile()) { appendFileSync(file, readFileSync(p)); unlinkSync(p); } else removeAny(p);
    }
  } catch { /* best effort */ }
}

/** Remove our lock, also while a process that took it for a stale one is holding it aside to put it back. */
export function releaseLock(lock: string, token: string): void {
  const drop = (path: string): boolean => {
    try { if (readFileSync(path, "utf8") !== token) return false; unlinkSync(path); return true; } catch { return false; }
  };
  if (drop(lock)) return;
  try {
    const dir = dirname(lock);
    for (const name of readdirSync(dir)) if (name.startsWith(`${basename(lock)}.`) && name.endsWith(".stale") && drop(join(dir, name))) return;
  } catch { /* the lock ages out */ }
  drop(lock); // put back while we looked
}

/** Rotate under an exclusive lock file so two processes cannot both rotate (the second would
 *  delete the first's .1 and rename a fresh log over it). Size is re-checked under the lock.
 *  A stale lock (older than LOCK_STALE_MS, future-dated, or not a regular file) is taken over by
 *  atomically renaming it to a unique name: only one process wins that rename.
 *  Best effort: a held lock or a rename failure skips rotation; logging continues. */
function rotateLocked(hunchDir: string, file: string): void {
  const token = `${process.pid}-${randomBytes(8).toString("hex")}`;
  let lock: string | undefined, held = false;
  try {
    lock = join(storeArtifactPath(hunchDir, "local"), "rule-checks.jsonl.lock"); // the dir is vetted; the lock itself is lstat-ed, never followed
    held = createLock(lock, token);
    if (!held) {
      const ls = lstatOrNull(lock);
      if (!ls) return;
      const age = Date.now() - ls.mtimeMs;
      const unsafe = !ls.isFile() || ls.nlink > 1; // directory, symlink, hard link: never a valid lock, treat as stale
      if (!unsafe && age > -5_000 && age < LOCK_STALE_MS) return; // a live rotation (small clock skew tolerated): skip, append anyway
      const away = `${lock}.${token}.stale`;
      try { renameSync(lock, away); } catch { return; } // someone else took it over
      const moved = lstatOrNull(away);
      const movedStale = !!moved && (!moved.isFile() || moved.nlink > 1 || Date.now() - moved.mtimeMs >= LOCK_STALE_MS || Date.now() - moved.mtimeMs < -5_000);
      if (!moved || !movedStale) { // we grabbed a live lock created meanwhile: put it back (inode alone can be reused)
        try { if (!lstatOrNull(lock)) renameSync(away, lock); else removeAny(away); } catch { /* */ }
        return;
      }
      removeAny(away);
      held = createLock(lock, token);
      if (!held) return;
    }
    sweepOrphans(lock, file);
    const st = lstatOrNull(file);
    if (!st || !st.isFile() || st.size < ruleLogLimits.maxBytes) return;
    // Best effort: a non-regular .1 (directory, symlink) must not stop logging for good.
    const old = storeArtifactPath(hunchDir, "local", "rule-checks.jsonl.1");
    const oldSt = lstatOrNull(old);
    if (oldSt && !oldSt.isFile()) return;
    // Move the log to a unique name first (never over .1): if a second holder raced us and this is now a fresh
    // small file, it is merged back instead of clobbering .1. Only a verified full log replaces .1.
    const rot = `${file}.${token}.rot`;
    try { renameSync(file, rot); } catch { return; }
    const mv = lstatOrNull(rot);
    const restore = () => { try { appendFileSync(file, readFileSync(rot)); unlinkSync(rot); } catch { /* keep rot rather than lose lines */ } };
    if (!mv || !mv.isFile() || mv.size < ruleLogLimits.maxBytes) { restore(); return; }
    try { renameSync(rot, old); }
    catch (e) {
      // Windows can refuse to replace .1 (EPERM/EBUSY); delete it only if it is still the file we stat'ed.
      const code = (e as NodeJS.ErrnoException).code, old2 = lstatOrNull(old);
      if (!oldSt || (code !== "EPERM" && code !== "EBUSY") || !old2 || old2.ino !== oldSt.ino) { restore(); return; }
      try { unlinkSync(old); renameSync(rot, old); } catch { restore(); }
    }
  } catch { /* rotation is best effort */ }
  finally {
    if (held && lock) releaseLock(lock, token);
  }
}

/** Append JSON lines to <root>/.hunch/local/rule-checks.jsonl. Same safe open as
 *  events.log: symlinked/junctioned .hunch or .hunch/local, a symlinked or hard-linked
 *  log, and a swapped file are all refused. Rotates to .1 at the size cap. Never throws. */
export function appendRuleLog(root: string, entry: Record<string, unknown> | Array<Record<string, unknown>>): void {
  let fd: number | undefined;
  try {
    const hunchDir = join(root, ".hunch");
    storeArtifactPath(hunchDir); // refuses a symlinked .hunch
    const dir = storeArtifactPath(hunchDir, "local");
    if (!lstatOrNull(dir)) mkdirSync(dir, { recursive: true });
    const ign = storeArtifactPath(hunchDir, "local", ".gitignore");
    if (!lstatOrNull(ign)) { try { writeFileSync(ign, "*\n", { flag: "wx" }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; } }
    const file = storeArtifactPath(hunchDir, "local", "rule-checks.jsonl");
    try { // a rotation race (Windows EPERM/EBUSY on stat) must never cost the line
      const st = lstatOrNull(file);
      if (st && st.isFile() && st.size >= ruleLogLimits.maxBytes) rotateLocked(hunchDir, file);
    } catch { /* append anyway */ }
    // An append can race a concurrent rotation's rename: re-open (up to 3 tries) if the file we hold is no longer the log.
    for (let attempt = 0; attempt < 3; attempt++) {
      fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW);
      const opened = fstatSync(fd);
      let current: Stats | null = null;
      try { current = lstatOrNull(file); } catch { /* mid-rename: treat as changed and retry */ }
      if (!opened.isFile() || opened.nlink > 1) return;
      if (current && opened.dev === current.dev && opened.ino === current.ino) {
        try { appendFileSync(fd, (Array.isArray(entry) ? entry : [entry]).map((e) => JSON.stringify(e) + "\n").join("")); return; }
        catch { /* a rename can fail the write on Windows: retry on a fresh handle */ }
      }
      closeSync(fd); fd = undefined;
    }
  } catch { /* logging must never break the caller */ }
  finally { if (fd !== undefined) { try { closeSync(fd); } catch { /* best effort */ } } }
}

export function currentRunContext(evtSessionId?: string | null): { session_id: string | null; run_id: string | null } {
  return {
    session_id: evtSessionId || process.env.CLAUDE_SESSION_ID || null,
    run_id: process.env.HUNCH_RUN_ID || null,
  };
}
