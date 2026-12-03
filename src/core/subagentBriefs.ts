/**
 * Subagent brief cache. Claude's SubagentStart payload carries no prompt, but the
 * parent session's PreToolUse for the Agent/Task tool does (description, prompt,
 * subagent_type). PreToolUse stashes the brief here; SubagentStart takes it back so
 * the delegated agent's grounding can be ranked by what it was asked to do.
 *
 * Best effort end to end: every function swallows its errors (a hook must never
 * break the agent or slow the tool call).
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./io.js";

export interface SubagentBrief {
  session_id: string;
  agent_type: string;
  text: string;
  at: number;
}

export const SUBAGENT_BRIEF_KEEP = 20;
export const SUBAGENT_BRIEF_TTL_MS = 30_000;
const STALE_SIBLING_MS = 5_000;
const MAX_BRIEF_CHARS = 20_000;

/** Sessions are stored as a truncated hash, never the raw id. */
function sessionKey(sessionId: string): string {
  return createHash("sha256").update(sessionId).digest("hex").slice(0, 16);
}

export function isSubagentTool(toolName: string | undefined): boolean {
  return toolName === "Agent" || toolName === "Task";
}

function cachePath(root: string): string {
  return join(root, ".hunch-cache", "subagent-briefs.json");
}

function readBriefs(root: string): SubagentBrief[] {
  try {
    const raw = JSON.parse(readFileSync(cachePath(root), "utf8")) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((e): e is SubagentBrief => !!e && typeof e.session_id === "string" && typeof e.agent_type === "string" && typeof e.text === "string" && typeof e.at === "number");
  } catch {
    return [];
  }
}

function writeBriefs(root: string, entries: SubagentBrief[]): void {
  mkdirSync(join(root, ".hunch-cache"), { recursive: true });
  writeFileAtomic(cachePath(root), JSON.stringify(entries));
}

const LOCK_WAIT_MS = 500;
const LOCK_STALE_MS = 5_000;

/** Run `fn` under an exclusive lockfile; on any lock failure skip silently (never throws). */
function withLock(root: string, fn: () => void): void {
  const lock = join(root, ".hunch-cache", "subagent-briefs.lock");
  let held = false;
  try {
    mkdirSync(join(root, ".hunch-cache"), { recursive: true });
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (!held) {
      try { writeFileSync(lock, String(process.pid), { flag: "wx" }); held = true; }
      catch {
        try {
          if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) {
            // Only the process whose rename succeeds clears the stale lock and retries.
            const moved = `${lock}.stale-${process.pid}-${randomBytes(4).toString("hex")}`;
            renameSync(lock, moved); rmSync(moved, { force: true }); continue;
          }
        } catch { /* vanished: retry */ }
        if (Date.now() >= deadline) return;
        const until = Date.now() + 15;
        while (Date.now() < until) { /* brief spin; hooks are short-lived */ }
      }
    }
    fn();
  } catch { /* observation only */ } finally {
    if (held) { try { rmSync(lock, { force: true }); } catch { /* ignore */ } }
  }
}

/** Append one brief (newest 20 kept, expired dropped). Never throws. */
export function recordSubagentBrief(root: string, input: { session_id?: string; subagent_type?: string; description?: string; prompt?: string }, now = Date.now()): void {
  try {
    if (!input.session_id) return;
    const text = `${input.description ?? ""}
${input.prompt ?? ""}`.slice(0, MAX_BRIEF_CHARS);
    if (!text.trim()) return;
    withLock(root, () => {
      const key = sessionKey(input.session_id!), type = (input.subagent_type || "general-purpose").toLowerCase();
      // A brief left behind by a denied call is >5s older than a fresh spawn; parallel spawns land within ms.
      const live = readBriefs(root).filter((e) => now - e.at < SUBAGENT_BRIEF_TTL_MS && !(e.session_id === key && e.agent_type.toLowerCase() === type && now - e.at > STALE_SIBLING_MS));
      live.push({ session_id: key, agent_type: input.subagent_type || "general-purpose", text, at: now });
      writeBriefs(root, live.slice(-SUBAGENT_BRIEF_KEEP));
    });
  } catch { /* observation only */ }
}

/** Take (and remove) the OLDEST unexpired brief for this session and agent type (FIFO:
 *  subagents start in the order they were spawned). Never throws. */
export function takeSubagentBrief(root: string, sessionId: string | undefined, agentType: string | undefined, now = Date.now()): string | null {
  let out: string | null = null;
  try {
    if (!sessionId) return null;
    withLock(root, () => {
      const all = readBriefs(root), total = all.length;
      const live = all.filter((e) => now - e.at < SUBAGENT_BRIEF_TTL_MS);
      const type = (agentType || "general-purpose").toLowerCase();
      const key = sessionKey(sessionId);
      const matches = live.filter((e) => e.session_id === key && e.agent_type.toLowerCase() === type);
      const hit = matches.length ? matches.reduce((a, b) => (b.at < a.at ? b : a)) : null;
      if (hit) out = hit.text;
      const kept = live.filter((e) => e !== hit);
      if (hit || kept.length !== total) writeBriefs(root, kept); // purge expired entries on every take
    });
  } catch { /* none */ }
  return out;
}
