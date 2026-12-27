/**
 * What the person said in chat since the last captured commit, kept on this machine so the
 * decision drafted from that commit can say why. A commit shows what changed; the reason and
 * the turned-down options were usually only said. Opt-in (hookSwitches.ts chat_notes).
 *
 * The file lives in .hunch/local, which ignores itself, holds no known credential format, and
 * loses its entries at the commit they led to or after MAX_AGE_MS, and is deleted when the switch
 * is off. Nothing is noted while working privately: a later shared draft would read it. Never throws: a note that
 * cannot be kept costs a "why", never a prompt or a commit.
 */
import { appendFileSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripHostBlocks } from "./correction.js";
import { sessionFiles } from "./hookcache.js";
import { writeFileAtomic } from "./io.js";
import { proseWithoutSecrets } from "./redaction.js";
import { storeArtifactPath } from "./storeArtifact.js";

export interface ChatEntry {
  at: number;
  session: string;
  branch: string;
  /** The end of the assistant's message the person answered: "option 2" means nothing without it. */
  asked: string;
  said: string;
}
/** Chat text for one commit's draft, oldest first, and what `forgetChat` removes once it is read. */
export interface ChatContext { text: string; entries: number; sessions: string[]; until: number }

const FILE = "chat.jsonl";
const MAX_SAID = 2_000;
const MAX_ASKED = 1_200;
export const CHAT_MAX_CHARS = 8_000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_AGE_MS = 3 * 24 * 3_600_000;

export const withoutSecrets = (text: string): string => proseWithoutSecrets(text, undefined, true);

/** The person's own words. A paste is someone else's text, and may be a log or a customer's mail. */
export const ownWords = (prompt: string): string => stripHostBlocks(prompt)
  .replace(/<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content>|$)/gi, " [pasted text] ")
  .replace(/```[\s\S]*?(?:```|$)/g, " [code] ").trim();

const chatFile = (root: string): string => storeArtifactPath(join(root, ".hunch"), "local", FILE);

export function noteChat(root: string, entry: { session: string | undefined; branch: string; asked: string; said: string }): void {
  let fd: number | undefined;
  try {
    const said = withoutSecrets(ownWords(entry.said));
    if (!entry.session || !/\p{L}/u.test(said) || said.startsWith("/")) return;
    const hunchDir = join(root, ".hunch");
    if (!lstatSync(hunchDir).isDirectory()) return;
    mkdirSync(storeArtifactPath(hunchDir, "local"), { recursive: true });
    try { writeFileSync(storeArtifactPath(hunchDir, "local", ".gitignore"), "*\n", { flag: "wx" }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
    const line: ChatEntry = { at: Date.now(), session: entry.session, branch: entry.branch, asked: withoutSecrets(entry.asked).trim().slice(-MAX_ASKED), said: said.slice(0, MAX_SAID) };
    fd = openSync(chatFile(root), constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink > 1 || st.size > MAX_FILE_BYTES) return;
    appendFileSync(fd, `${JSON.stringify(line)}\n`);
  } catch { /* no note */ }
  finally { if (fd !== undefined) closeSync(fd); }
}

function readChat(root: string): ChatEntry[] {
  try {
    const file = chatFile(root);
    if (lstatSync(file).size > MAX_FILE_BYTES * 2) return [];
    return readFileSync(file, "utf8").split("\n").flatMap((line) => {
      try {
        const e = JSON.parse(line) as ChatEntry;
        return typeof e?.at === "number" && [e.session, e.branch, e.asked, e.said].every((v) => typeof v === "string") ? [e] : [];
      } catch { return []; }
    });
  } catch { return []; }
}

/** The chat behind a commit of `files` on `branch`: the sessions that edited one of them, or the
 *  only session there was. With several and no edit to tell them apart, none: another task's
 *  words would explain this commit wrongly. */
export function chatFor(root: string, files: readonly string[], branch: string, now = Date.now()): ChatContext | null {
  const entries = readChat(root).filter((e) => e.at <= now && now - e.at < MAX_AGE_MS && e.branch === branch);
  const sessions = [...new Set(entries.map((e) => e.session))];
  const edited = sessions.filter((s) => sessionFiles(s).some((f) => files.includes(f)));
  const used = edited.length ? edited : sessions.length === 1 ? sessions : [];
  const kept: string[] = [];
  let size = 0;
  // The newest words are nearest the commit; an earlier one loses its place first.
  for (const e of entries.filter((x) => used.includes(x.session)).reverse()) {
    const text = `${e.asked ? `ASSISTANT: ${e.asked}\n` : ""}PERSON: ${e.said}`;
    if (size + text.length > CHAT_MAX_CHARS) break;
    kept.unshift(text);
    size += text.length;
  }
  return kept.length ? { text: kept.join("\n\n"), entries: kept.length, sessions: used, until: now } : null;
}

/** The last two things said on `branch` in the session before this one that no commit has used. */
export function lastChat(root: string, branch: string, session: string, now = Date.now()): Array<Pick<ChatEntry, "asked" | "said">> {
  const earlier = readChat(root).filter((e) => e.at <= now && now - e.at < MAX_AGE_MS && e.branch === branch && e.session !== session);
  return earlier.filter((e) => e.session === earlier.at(-1)!.session).slice(-2).map(({ asked, said }) => ({ asked, said }));
}

/** Turned off: nothing said stays behind. */
export function dropChat(root: string): void {
  try { unlinkSync(chatFile(root)); } catch { /* there was none */ }
}

/** Drop what a draft has read, and whatever is too old to explain a commit. */
export function forgetChat(root: string, read: Pick<ChatContext, "sessions" | "until"> | null, now = Date.now()): void {
  try {
    const all = readChat(root);
    const left = all.filter((e) => now - e.at < MAX_AGE_MS && !(read && e.at <= read.until && read.sessions.includes(e.session)));
    if (left.length === all.length) return;
    if (left.length) writeFileAtomic(chatFile(root), left.map((e) => `${JSON.stringify(e)}\n`).join(""));
    else unlinkSync(chatFile(root));
  } catch { /* expires on a later read */ }
}
