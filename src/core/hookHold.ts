/** Text for an agent whose host takes no context at the moment Hunch has it (agenthook.ts
 *  `contextReach`): kept per session and agent, and handed over with the next hook the model
 *  reads. One file per text, so two hooks at once lose nothing. Never throws. */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_CONTEXT_BYTES } from "./agenthook.js";
import { writeFileAtomic } from "./io.js";
import { hookCacheDir } from "./hookcache.js";

const safe = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
const prefix = (session: string, agent: string | undefined): string => `held-${safe(session)}~${agent ? safe(agent) : "main"}~`;
let count = 0;

export function holdContext(session: string | undefined, agent: string | undefined, text: string): void {
  if (!session || !text) return;
  try {
    mkdirSync(hookCacheDir(), { recursive: true });
    const name = `${prefix(session, agent)}${String(Date.now()).padStart(15, "0")}-${String(count++).padStart(6, "0")}-${process.pid}.txt`;
    writeFileAtomic(join(hookCacheDir(), name), text);
  } catch { /* no place to keep it */ }
}

/** What waits for this agent, oldest first, and forget it. Too much at once keeps the newest. */
export function takeHeld(session: string | undefined, agent: string | undefined): string {
  if (!session) return "";
  try {
    const dir = hookCacheDir(), own = prefix(session, agent);
    const texts: string[] = [];
    for (const name of readdirSync(dir).filter((f) => f.startsWith(own) && f.endsWith(".txt")).sort()) {
      try {
        // Whoever renames it owns it: a hook running beside this one says nothing twice.
        const mine = join(dir, `taken-${process.pid}-${name}`);
        renameSync(join(dir, name), mine);
        texts.push(readFileSync(mine, "utf8"));
        rmSync(mine, { force: true });
      } catch { /* taken by another hook */ }
    }
    const kept: string[] = [];
    let bytes = 0;
    for (const text of [...new Set(texts)].reverse()) {
      bytes += Buffer.byteLength(text) + 2;
      if (kept.length && bytes > MAX_CONTEXT_BYTES * 0.6) break;
      kept.unshift(text);
    }
    return kept.join("\n\n");
  } catch { return ""; }
}

const stopFile = (session: string): string => join(hookCacheDir(), `stop-${safe(session)}.txt`);
/** Some hosts send the reason a turn was held open back as the next prompt. */
export function noteStopReason(session: string | undefined, reason: string): void {
  if (!session) return;
  try { mkdirSync(hookCacheDir(), { recursive: true }); writeFileSync(stopFile(session), reason.slice(0, 200)); } catch { /* the prompt counts as the user's */ }
}
export function isOwnStopReason(session: string | undefined, prompt: string | undefined): boolean {
  if (!session || !prompt) return false;
  try { const said = readFileSync(stopFile(session), "utf8"); return said.length > 20 && prompt.includes(said); } catch { return false; }
}
