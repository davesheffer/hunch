/**
 * What was settled or found in a conversation that never reaches a commit is lost with the
 * session. The assistant already holds that conversation, in any language, so it is asked to
 * keep the part worth keeping: once per stretch of talk, as one summary, in a reply it is
 * writing anyway. No model call, no extra turn, nothing at Stop.
 *
 * Counts only: the state holds no word of the conversation. Never throws.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ownWords } from "./chatNotes.js";
import { hookCacheDir } from "./hookcache.js";

/** How the assistant saves what is not decided yet (core/thoughts.ts). */
export const THINKING_TOOL = "hunch_record_finding(thinking)";

/** A stretch is worth asking about from this many messages and this many letters of the person's own. */
const MIN_MESSAGES = 5;
const MIN_LETTERS = 300;
/** It ends with a pause this long, a compaction, a resume, or this many messages. */
const PAUSE_MS = 15 * 60_000;
const LONG_MESSAGES = 12;
/** "yes", "go on" and "run it" are not discussion. */
const MIN_MESSAGE_LETTERS = 12;

interface Stretch { messages: number; letters: number; started: number; last: number; /** Asked in a row with nothing saved. */ unheeded: number }
const EMPTY: Stretch = { messages: 0, letters: 0, started: 0, last: 0, unheeded: 0 };

const stretchFile = (session: string): string => join(hookCacheDir(), `talk-${session.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
/** One name per checkout however it is spelled; two that differ only by case share one, harmlessly. */
function savedFile(root: string): string {
  let real = root;
  try { real = realpathSync(root); } catch { /* the given spelling */ }
  return join(hookCacheDir(), `saved-${createHash("sha256").update(real.toLowerCase()).digest("hex").slice(0, 16)}`);
}

function read(session: string): Stretch {
  try {
    const raw = JSON.parse(readFileSync(stretchFile(session), "utf8")) as Partial<Stretch>;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return { messages: n(raw.messages), letters: n(raw.letters), started: n(raw.started), last: n(raw.last), unheeded: n(raw.unheeded) };
  } catch { return EMPTY; }
}
function write(session: string, s: Stretch): boolean {
  try {
    mkdirSync(hookCacheDir(), { recursive: true });
    writeFileSync(stretchFile(session), JSON.stringify(s));
    return true;
  } catch { return false; } // unremembered, it would ask on every message
}

/** Something was recorded in this checkout: the talk up to here had its chance. */
export function noteSaved(root: string): void {
  try { mkdirSync(hookCacheDir(), { recursive: true }); writeFileSync(savedFile(root), ""); } catch { /* at worst one question too many */ }
}

/** `text` is the person's message, or null when the session was compacted or resumed. True when
 *  the stretch of talk before now has ended and none of it was saved or committed. */
export function talkEndedUnsaved(session: string | undefined, root: string, text: string | null, lastCommitAt: () => number, now = Date.now()): boolean {
  if (!session) return false;
  let s = read(session);
  let savedAt = 0;
  try { savedAt = statSync(savedFile(root)).mtimeMs; } catch { /* nothing saved here yet */ }
  if (s.messages && savedAt >= s.started) s = EMPTY;
  const patience = 2 ** Math.min(s.unheeded, 6);
  const ended = text === null || now - s.last >= PAUSE_MS || s.messages >= LONG_MESSAGES * patience;
  let ask = ended && s.messages >= MIN_MESSAGES * patience && s.letters >= MIN_LETTERS * patience;
  // Git is asked only when everything else says yes. Its clock counts whole seconds.
  if (ask && lastCommitAt() >= Math.floor(s.started / 1000) * 1000) { ask = false; s = EMPTY; }
  if (ask) s = { ...EMPTY, unheeded: s.unheeded + 1 };
  const letters = text === null ? 0 : (ownWords(text).match(/[\p{L}\p{N}]/gu) ?? []).length;
  if (letters >= MIN_MESSAGE_LETTERS) s = { ...s, messages: s.messages + 1, letters: s.letters + letters, started: s.started || now };
  if (text !== null) s = { ...s, last: now };
  return write(session, s) && ask;
}

/** `where` says who will see it. */
export const saveNudge = (where: string): string =>
  "Nothing from the conversation so far is saved in Hunch. If part of it is worth having next time, save one short summary along with your next reply: " +
  `settled by the user → hunch_record_decision; found out → hunch_record_finding; still being weighed → ${THINKING_TOOL}. ` +
  "Fold related points into one record, and update the record if there already is one. If nothing is worth keeping, go on without a word about this. " +
  `It goes to ${where}; tell the user in a few words what you saved and where.`;
