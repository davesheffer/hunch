/**
 * What the parser said about a file, kept by the file's content.
 *
 * Parsing is most of a repository scan, and nearly every file is the same as last time: in the
 * next command, in the next worktree, for the next agent. The answer depends only on the path,
 * the bytes and this build of Hunch, so those are the key and nothing needs invalidating.
 *
 * Machine-local and disposable: `.hunch-cache/parse.db` of the main worktree, which its linked
 * worktrees share. Any failure means "parse it", never a wrong or missing answer. A change
 * proof does not read it ({@link ScanRepoOptions.parseCache}). HUNCH_PARSE_CACHE=0 turns it off.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HUNCH_VERSION } from "../core/version.js";
import { openCacheDb, withTx, type DB } from "../store/db.js";
import { mainWorktreeRoot } from "./git.js";
import { MAX_BODY_TEXT_CHARS, type ParsedFile } from "./parse.js";

/** Answers nobody asked for in this many days are dropped. */
const KEEP_DAYS = 14;
const today = (): number => Math.floor(Date.now() / 86_400_000);

/** This build's identity, or null when Hunch runs from source, where a parser can change
 *  without anything here noticing. */
function buildId(): string | null {
  const self = fileURLToPath(import.meta.url);
  if (self.endsWith(".ts") && process.env.HUNCH_PARSE_CACHE !== "1") return null;
  const stat = statSync(self);
  return `${HUNCH_VERSION}:${stat.size}:${stat.mtimeMs}`;
}

/** A symbol's text is a slice of the source, so only the exceptions are stored. */
function pack(parsed: ParsedFile, source: string): string {
  return JSON.stringify({
    ...parsed,
    symbols: parsed.symbols.map(({ bodyText, ...s }) =>
      source.slice(s.startByte, s.endByte).slice(0, MAX_BODY_TEXT_CHARS) === bodyText ? s : { ...s, bodyText }),
  });
}

function unpack(body: string, source: string): ParsedFile {
  const parsed = JSON.parse(body) as ParsedFile;
  for (const s of parsed.symbols) s.bodyText ??= source.slice(s.startByte, s.endByte).slice(0, MAX_BODY_TEXT_CHARS);
  return parsed;
}

export interface ParseCache {
  /** The kept answer for `file`, or `parse()`'s, kept for next time. A throw is not kept. */
  parsed(file: string, source: string, parse: () => ParsedFile | null): ParsedFile | null;
  /** Where the answers are kept, for another process to add to. Null: nowhere. */
  readonly file: ParseCacheFile | null;
  /** Write what was learned and release the file. */
  close(): void;
}

export interface ParseCacheFile { path: string; build: string }

const NO_CACHE: ParseCache = { file: null, parsed: (_file, _source, parse) => parse(), close: () => {} };

/** Answers held back before they are written: a first scan of a large project learns hundreds
 *  of MB. */
const FLUSH_CHARS = 16 * 1024 * 1024;

export function openParseCache(root: string): ParseCache {
  if (process.env.HUNCH_PARSE_CACHE === "0") return NO_CACHE;
  let file: ParseCacheFile;
  try {
    const build = buildId();
    if (!build) return NO_CACHE;
    // Never start a cache directory in a main worktree that has none: its branch may not
    // ignore it, and it would show up there as an untracked file.
    const shared = join(mainWorktreeRoot(root), ".hunch-cache");
    const dir = existsSync(shared) ? shared : join(root, ".hunch-cache");
    if (!existsSync(dir) && !existsSync(join(root, ".hunch"))) return NO_CACHE;
    mkdirSync(dir, { recursive: true });
    file = { path: join(dir, "parse.db"), build };
  } catch {
    return NO_CACHE;
  }
  return openParseCacheFile(file);
}

export function openParseCacheFile(file: ParseCacheFile): ParseCache {
  const build = file.build;
  let db: DB;
  try {
    db = openCacheDb(file.path, "CREATE TABLE IF NOT EXISTS parsed (key TEXT PRIMARY KEY, day INTEGER, body TEXT) WITHOUT ROWID");
  } catch {
    return NO_CACHE;
  }
  const day = today();
  const read = db.prepare("SELECT body, day FROM parsed WHERE key = ?");
  const learned = new Map<string, string>();
  let learnedChars = 0;
  const touched: string[] = [];
  const flush = (): void => {
    try {
      if (learned.size) withTx(db, () => {
        const put = db.prepare("INSERT OR REPLACE INTO parsed (key, day, body) VALUES (?, ?, ?)");
        for (const [key, body] of learned) put.run(key, day, body);
      }, "BEGIN IMMEDIATE");
    } catch { /* another scan is writing, or the disk is full: next time */ }
    learned.clear();
    learnedChars = 0;
  };
  return {
    file,
    parsed(file, source, parse) {
      const key = createHash("sha256").update(`${build}\0${file}\0`).update(source).digest("base64url");
      try {
        const row = read.get(key) as { body: string; day: number } | undefined;
        if (row) {
          const hit = unpack(row.body, source);
          if (row.day !== day) touched.push(key);
          return hit;
        }
      } catch { /* unreadable: parse it */ }
      const parsed = parse();
      // Packed now: the scan adds chart symbols to the object it gets back.
      if (parsed) {
        const body = pack(parsed, source);
        learned.set(key, body);
        if ((learnedChars += body.length) > FLUSH_CHARS) flush();
      }
      return parsed;
    },
    close() {
      const wrote = learned.size > 0;
      flush();
      try {
        if (wrote || touched.length) withTx(db, () => {
          const touch = db.prepare("UPDATE parsed SET day = ? WHERE key = ?");
          for (const key of touched) touch.run(day, key);
          db.prepare("DELETE FROM parsed WHERE day < ?").run(day - KEEP_DAYS);
        }, "BEGIN IMMEDIATE");
      } catch { /* next time */ }
      try { db.close(); } catch { /* nothing to release */ }
    },
  };
}
