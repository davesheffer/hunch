/**
 * Session-scoped injection dedup (roadmap dec_244397d920): the pre-edit hook
 * re-fires on EVERY edit, and re-injecting an identical 10-16KB grounding block
 * 20+ times per session buries the agent's working context under repeats — the
 * cost of being grounded starts competing with the work.
 *
 * Mechanism: per agent session (the hook event carries a provider-normalized session_id), keep
 * a tiny {key → content-hash} map in the OS tmpdir. First injection for a key
 * (or any time the underlying records CHANGE) → "full". Identical repeat →
 * "delta" (the caller emits a one-liner, or nothing).
 *
 * Failure posture inherits con_03a0b94b2e but inverted for safety: the hook
 * must never crash an edit AND dedup must never cost grounding — so on ANY
 * cache error (unwritable tmpdir, corrupt file, missing session id) the answer
 * is "full". Deny decisions are never routed through here: the gate re-checks
 * every edit regardless. Kill switch: HUNCH_HOOK_DEDUP=0.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, rmSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { isFilterableSelectionId } from "./taskSelection.js";
import { tmpdir } from "node:os";
import { writeFileAtomic } from "./io.js";

const MAX_KEYS = 300;
const SWEEP_AGE_MS = 48 * 3600 * 1000;

const sleeper = new Int32Array(new SharedArrayBuffer(4));
/** Tools that run side by side fire their hooks side by side, and each reads and rewrites the
 *  session's file: one after the other, or one hook forgets what another just told. A hook that
 *  waited too long goes ahead; a lock left by a killed one is removed. */
function oneAtATime<T>(file: string, change: () => T): T {
  const lock = `${file}.lock`;
  let held = false;
  for (let tries = 0; !held && tries < 100; tries++) {
    try { mkdirSync(lock); held = true; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 2_000) rmSync(lock, { recursive: true, force: true }); } catch { /* just released */ }
      Atomics.wait(sleeper, 0, 0, 5);
    }
  }
  try { return change(); } finally { if (held) try { rmdirSync(lock); } catch { /* taken for a dead one */ } }
}

/** Decide whether this injection should be the FULL grounding block or a delta
 *  one-liner. Records the content hash as a side effect (so the next identical
 *  call dedups). Never throws.
 *
 *  `hashInput` lets a caller dedup on a STABLE PROJECTION of the block instead
 *  of its presentation: some grounding is self-invalidating —
 *  serving it writes delivery receipts, and the next call's wording moves
 *  ("today" → "delivered today") with no record change, so hashing the rendered
 *  text re-sends the full block forever. Callers pass the identity of the
 *  underlying records; omitting it hashes `content`, the original contract. */
export function injectionMode(sessionId: string | undefined, key: string, content: string, hashInput: string = content): "full" | "delta" {
  try {
    if (!sessionId || process.env.HUNCH_HOOK_DEDUP === "0") return "full";
    const dir = hookCacheDir();
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
    const hash = createHash("sha256").update(hashInput).digest("hex").slice(0, 16);
    return oneAtATime(file, () => {
      let map: Record<string, string>;
      try {
        const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
        map = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, string>) : {};
      } catch {
        map = {};
        // Once per session: with many old sessions, a look at every file costs more than the answer.
        sweep(dir);
      }
      if (map[key] === hash) return "delta";
      map[key] = hash;
      const keys = Object.keys(map);
      if (keys.length > MAX_KEYS) for (const k of keys.slice(0, keys.length - MAX_KEYS)) if (k !== SINCE) delete map[k];
      writeFileSync(file, JSON.stringify(map));
      return "full";
    });
  } catch {
    return "full"; // grounded beats deduped, always
  }
}

const MAX_OPENED = 1_000;
const openedMark = (line: string): string => createHash("sha256").update(line).digest("hex").slice(0, 12);

/** What this agent was already told on opening files: one mark per line (a record as worded),
 *  kept under one key so a long rule list cannot push other keys out. Null without a session
 *  or a readable map, where nothing can be known to have arrived. */
function openedMarks(sessionId: string | undefined, key: string): { file: string; map: Record<string, string>; marks: Set<string> } | null {
  if (!sessionId || process.env.HUNCH_HOOK_DEDUP === "0") return null;
  const file = join(hookCacheDir(), `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
  let map: Record<string, string> = {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) map = raw as Record<string, string>;
  } catch { /* first injection of the session */ }
  return { file, map, marks: new Set((typeof map[key] === "string" ? map[key]! : "").split(" ").filter(Boolean)) };
}

/** The given lines this agent has not been told yet. */
export function unopened(sessionId: string | undefined, key: string, lines: readonly string[]): string[] {
  const seen = openedMarks(sessionId, key);
  return seen ? lines.filter((l) => !seen.marks.has(openedMark(l))) : [...lines];
}

/** Remember lines as told, and return those nobody had told before. Null when that failed, so the
 *  caller keeps silent rather than repeat. */
export function noteOpened(sessionId: string | undefined, key: string, lines: readonly string[]): string[] | null {
  try {
    const file = openedMarks(sessionId, key)?.file;
    if (!file) return null;
    mkdirSync(hookCacheDir(), { recursive: true });
    return oneAtATime(file, () => {
      const { map, marks } = openedMarks(sessionId, key)!;
      const fresh = lines.filter((l) => !marks.has(openedMark(l)));
      for (const l of lines) marks.add(openedMark(l));
      map[key] = [...marks].slice(-MAX_OPENED).join(" ");
      writeFileSync(file, JSON.stringify(map));
      return fresh;
    });
  } catch { return null; }
}

/** A value kept for a session; with `value`, set it. Undefined when there is none to be had. */
export function sessionNote(sessionId: string | undefined, key: string, value?: string): string | undefined {
  const seen = openedMarks(sessionId, key);
  if (!seen) return undefined;
  if (value === undefined) return seen.map[key];
  try {
    mkdirSync(hookCacheDir(), { recursive: true });
    return oneAtATime(seen.file, () => {
      writeFileSync(seen.file, JSON.stringify({ ...openedMarks(sessionId, key)!.map, [key]: value }));
      return value;
    });
  } catch { return undefined; }
}

const SINCE = "since";
/** When Hunch first heard of this session, or when it was `cleared`; 0 when that can't be remembered. */
export const sessionSince = (sessionId: string | undefined, cleared = false): number =>
  Number((cleared ? undefined : sessionNote(sessionId, SINCE)) ?? sessionNote(sessionId, SINCE, String(Date.now())) ?? 0);

/** What a session did, unlike what it was told, still holds after a compaction. */
const DONE = /^(?:said:|saved-here$|since$|via-server$)/;
/** Set by a reset: the session knew how to save a rule, and has to hear it again. */
export const KNEW_HOW_TO_SAVE = "knew-how-to-save";
/** Forget everything injected into a session. Compaction summarizes injected
 *  grounding out of the agent's context while the dedup map still says
 *  "delivered" — so on PreCompact / SessionStart[source=compact] the map must
 *  reset, or post-compact edits get delta one-liners against grounding the
 *  agent no longer has. Never throws (same posture as injectionMode). */
export function resetSessionInjections(sessionId: string | undefined): void {
  try {
    if (!sessionId) return;
    const file = join(hookCacheDir(), `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
    const had = openedMarks(sessionId, "")?.map ?? {};
    const kept = Object.fromEntries(Object.entries(had).filter(([key]) => DONE.test(key)));
    if (had["correction-watch"] || had[KNEW_HOW_TO_SAVE]) kept[KNEW_HOW_TO_SAVE] = "1";
    if (Object.keys(kept).length) writeFileSync(file, JSON.stringify(kept));
    else rmSync(file, { force: true });
  } catch {
    /* unwritable tmpdir — next injectionMode call falls back to "full" anyway */
  }
}

const MAX_SESSION_FILES = 200;
const sessionFilesPath = (sessionId: string): string =>
  join(hookCacheDir(), `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.files.json`);

/** Remember the repo-relative files this session's edit hook saw. Survives
 *  resetSessionInjections on purpose: compaction forgets what was DELIVERED, not
 *  what the session worked on — the post-compaction rule list ranks by it. Never throws. */
export function noteSessionFiles(sessionId: string | undefined, files: string[]): void {
  try {
    if (!sessionId || !files.length) return;
    const dir = hookCacheDir();
    mkdirSync(dir, { recursive: true });
    const have = sessionFiles(sessionId);
    const next = [...have.filter((f) => !files.includes(f)), ...files].slice(-MAX_SESSION_FILES);
    if (next.length === have.length && next.every((f, i) => f === have[i])) return;
    writeFileAtomic(sessionFilesPath(sessionId), JSON.stringify(next));
  } catch {
    /* unwritable tmpdir — the rule list falls back to the repo's top rules */
  }
}

/** Files noted for this session, oldest first; [] on any error. */
export function sessionFiles(sessionId: string | undefined): string[] {
  try {
    if (!sessionId) return [];
    const raw = JSON.parse(readFileSync(sessionFilesPath(sessionId), "utf8")) as unknown;
    return Array.isArray(raw) ? raw.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}

/** The machine-local directory every hook cache lives in (OS tmpdir). */
export function hookCacheDir(): string {
  return join(tmpdir(), "hunch-hookcache");
}

/** A task's prompt-time memory selection (taskSelection.ts): record ids only —
 *  never the prompt text it was scored from. Kill switch: HUNCH_TASK_SELECTION=0
 *  (no selection is written or read, so file grounding stays unfiltered). */
export interface TaskSelectionFile {
  task_id: string;
  qualifying: string[];
  top: string[];
  /** Resolved repo root the selection was written for (relay inheritance matches on it). */
  root?: string;
}

export function taskSelectionPath(taskId: string): string {
  return join(hookCacheDir(), `task-${taskId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
}

/** Persist a task's selection (atomic temp+rename). Throws; callers fail open. */
export function saveTaskSelection(selection: TaskSelectionFile): void {
  const dir = hookCacheDir();
  mkdirSync(dir, { recursive: true });
  sweep(dir);
  writeFileAtomic(taskSelectionPath(selection.task_id), JSON.stringify({
    task_id: selection.task_id, qualifying: [...selection.qualifying], top: [...selection.top],
    ...(selection.root ? { root: selection.root } : {}),
  }));
}

export function taskSelectionEnabled(): boolean {
  return process.env.HUNCH_TASK_SELECTION !== "0";
}

/** Remove a task's selection file (an empty selection is no selection). Never throws. */
export function clearTaskSelection(taskId: string): void {
  try {
    rmSync(taskSelectionPath(taskId), { force: true });
  } catch {
    /* fail open: a stale file is read back as whatever it holds */
  }
}

/** The task's selection, or null when none was written (a host without a prompt
 *  hook, a legacy session), it holds no decision/bug/finding id (constraints
 *  are never filtered, so a constraint-only selection would only hide memory),
 *  it is unreadable, or selection is switched off — callers then keep today's
 *  unfiltered grounding. Never throws. */
export function loadTaskSelection(taskId: string | null | undefined): TaskSelectionFile | null {
  try {
    if (!taskId || !taskSelectionEnabled()) return null;
    const raw = JSON.parse(readFileSync(taskSelectionPath(taskId), "utf8")) as Partial<TaskSelectionFile>;
    if (!raw || raw.task_id !== taskId || !Array.isArray(raw.qualifying) || !Array.isArray(raw.top)) return null;
    const qualifying = raw.qualifying.filter((id): id is string => typeof id === "string");
    if (!qualifying.some(isFilterableSelectionId)) return null;
    return {
      task_id: taskId, qualifying, top: raw.top.filter((id) => typeof id === "string"),
      ...(typeof raw.root === "string" ? { root: raw.root } : {}),
    };
  } catch {
    return null;
  }
}

/** A relay continuation opens a new session with no `continues` link. Inherit the
 *  selection of the one other recent task written for the SAME repo root; with
 *  zero or several candidates (ambiguous) inherit nothing. Never throws. */
export function findRelaySelection(root: string, excludeTaskId: string, nowMs: number = Date.now(), maxAgeMs: number = 2 * 3600 * 1000): TaskSelectionFile | null {
  try {
    if (!root || !taskSelectionEnabled()) return null;
    const dir = hookCacheDir();
    const found: TaskSelectionFile[] = [];
    for (const f of readdirSync(dir)) {
      if (!/^task-.*\.json$/.test(f)) continue;
      try {
        const file = join(dir, f);
        if (nowMs - statSync(file).mtimeMs > maxAgeMs) continue;
        const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<TaskSelectionFile>;
        if (!raw || raw.root !== root || typeof raw.task_id !== "string" || raw.task_id === excludeTaskId) continue;
        if (!Array.isArray(raw.qualifying) || !Array.isArray(raw.top)) continue;
        const qualifying = raw.qualifying.filter((id): id is string => typeof id === "string");
        if (!qualifying.some(isFilterableSelectionId)) continue;
        found.push({ task_id: raw.task_id, qualifying, top: raw.top.filter((id) => typeof id === "string"), root });
      } catch {
        /* unreadable / raced — skip */
      }
    }
    return found.length === 1 ? found[0]! : null;
  } catch {
    return null;
  }
}

/** Drop session caches from long-gone sessions (best effort, bounded dir). */
export function sweep(dir: string): void {
  try {
    // Once in six hours: a look at every file on every prompt costs more than the rest of the prompt's work.
    const last = join(dir, ".swept");
    try { if (Date.now() - statSync(last).mtimeMs < 6 * 3600 * 1000) return; } catch { /* never swept */ }
    writeFileSync(last, "");
    for (const f of readdirSync(dir)) {
      try {
        if (Date.now() - statSync(join(dir, f)).mtimeMs > SWEEP_AGE_MS) rmSync(join(dir, f), { force: true });
      } catch {
        /* someone else's file / raced — skip */
      }
    }
  } catch {
    /* dir unreadable — skip */
  }
}
