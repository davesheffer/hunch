/**
 * Delivery receipts (roadmap dec_925f4bcaad): a machine-local ledger of which
 * memory records were actually DELIVERED to an agent, when, and into what.
 *
 * This is observed telemetry, not derived state: it cannot be reconstructed
 * from the JSON store, so it must NOT live in the reindex-rebuilt SQLite index
 * (con_a87360128b's derived layer is dropped and rebuilt at will). It gets its
 * own database under .hunch-cache/ — gitignored, per-machine, append-only —
 * the same family as hookcache's session state, not the store's.
 *
 * Failure posture inherits the hook's: recording a receipt must never cost a
 * delivery. Every entry point swallows every error; a lost receipt is noise,
 * a blocked edit is a broken product.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { assertReportPath } from "./taskReportPaths.js";

/** Load node:sqlite while swallowing ONLY its ExperimentalWarning — the same
 *  discipline as src/store/db.ts: this module rides the hook into every CLI
 *  invocation, and Hunch's stderr reaches humans, hooks, and MCP clients. A
 *  bare top-level import printed the warning on every command and failed the
 *  release gate's clean-stderr contract. */
function loadSqlite(): typeof import("node:sqlite") {
  const require = createRequire(import.meta.url);
  const realEmit = process.emitWarning.bind(process);
  process.emitWarning = ((warning: unknown, ...rest: unknown[]) => {
    if (String(warning).includes("SQLite is an experimental feature")) return;
    (realEmit as (...args: unknown[]) => void)(warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return require("node:sqlite") as typeof import("node:sqlite");
  } finally {
    process.emitWarning = realEmit;
  }
}

type DatabaseSync = import("node:sqlite").DatabaseSync;

export type ServedEvent = "served" | "refreshed";

export interface ServedEntry {
  event: ServedEvent;
  /** decisions | constraints | bugs | findings */
  kind: string;
  record_id: string;
  /** what the delivery grounded: a repo-relative file, or a moment like "(subagent:Explore)" */
  target: string;
  session_id?: string;
  rank?: number;
  delivery_reason?: string;
  provenance_status?: string;
  token_cost?: number;
  delivery_profile?: string;
  ranking_policy?: string;
}

export interface ServedRow {
  record_id: string;
  kind: string;
  serves: number;
  refreshes: number;
  last_at: string;
  best_rank: number | null;
  average_token_cost: number | null;
}

export interface ServedReceipt {
  at: string;
  session_id: string | null;
  event: ServedEvent;
  kind: string;
  record_id: string;
  target: string;
  rank: number | null;
  delivery_reason: string | null;
  provenance_status: string | null;
  token_cost: number | null;
  delivery_profile: string | null;
  ranking_policy: string | null;
}

export interface ServedSummary {
  total: number;
  distinct_records: number;
  distinct_sessions: number;
  first_at: string | null;
  last_at: string | null;
  rows: ServedRow[];
  recent: ServedReceipt[];
}

let sqlite: typeof import("node:sqlite") | null = null;

const RECEIPT_COLUMNS = [
  ["rank", "INTEGER"],
  ["delivery_reason", "TEXT"],
  ["provenance_status", "TEXT"],
  ["token_cost", "INTEGER"],
  ["delivery_profile", "TEXT"],
  ["ranking_policy", "TEXT"],
] as const;

function columnNames(db: DatabaseSync): Set<string> {
  const rows = db.prepare("PRAGMA table_info(served)").all() as unknown as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

/** Additive, idempotent migration for machine-local ledgers created by older releases. */
function ensureReceiptColumns(db: DatabaseSync): void {
  const existing = columnNames(db);
  for (const [name, type] of RECEIPT_COLUMNS) {
    if (existing.has(name)) continue;
    try {
      db.exec(`ALTER TABLE served ADD COLUMN ${name} ${type}`);
    } catch (error) {
      // Two hook processes may race the same migration. Only swallow when the
      // other process demonstrably completed this exact additive change.
      if (!columnNames(db).has(name)) throw error;
    }
    existing.add(name);
  }
}

function openServedDb(root: string, busyTimeoutMs = 100): DatabaseSync {
  sqlite ??= loadSqlite();
  const dir = join(root, ".hunch-cache");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "served.db");
  const before = inode(file);
  try { return openLedger(file, busyTimeoutMs); }
  catch (error) {
    if (!isDamaged(error)) throw error;
    setAsideDamaged(file, before);
    return openLedger(file, busyTimeoutMs);
  }
}

/** SQLITE_CORRUPT (11) or SQLITE_NOTADB (26). A file another process holds is neither. */
function isDamaged(error: unknown): boolean {
  const code = (error as { errcode?: unknown } | null)?.errcode;
  return typeof code === "number" && ((code & 0xff) === 11 || (code & 0xff) === 26);
}

function inode(file: string): number | null {
  try { return statSync(file).ino; } catch { return null; }
}

/** Every later hook, task and card would fail on a damaged ledger, so a new one is started. The
 *  old file is kept beside it (the last one only): it can't be rebuilt from the records. When
 *  another process replaced it since `seen`, there is nothing to do. */
function setAsideDamaged(file: string, seen: number | null): void {
  if (seen === null || inode(file) !== seen) return;
  renameSync(file, `${file}.damaged`);
  // A leftover journal belongs to the old file; replayed into a new one it would damage that too.
  rmSync(`${file}-journal`, { force: true });
}

function openLedger(file: string, busyTimeoutMs: number): DatabaseSync {
  const db = new sqlite!.DatabaseSync(file);
  try { prepareLedger(db, busyTimeoutMs); return db; } catch (error) { try { db.close(); } catch { /* the open error matters */ } throw error; }
}

function prepareLedger(db: DatabaseSync, busyTimeoutMs: number): void {
  // Rollback-journal mode is deliberate: WAL would create and delete -wal/-shm
  // siblings on every open, which file watchers on `.hunch-cache/served.db*` see
  // as ledger changes.
  db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.trunc(busyTimeoutMs))}`);
  db.exec(`CREATE TABLE IF NOT EXISTS served (
    at TEXT NOT NULL,
    session TEXT,
    event TEXT NOT NULL,
    kind TEXT NOT NULL,
    record_id TEXT NOT NULL,
    target TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS served_record ON served (record_id);`);
  ensureReceiptColumns(db);
}

/** Shared observation ledger. Explicit report operations surface failures and may
 * pass a longer wait for a competing writer; passive delivery/hook callers keep the
 * 100 ms default and may degrade to best-effort recording. */
export function withServedDatabase<T>(root: string, run: (db: DatabaseSync) => T, options: { busyTimeoutMs?: number } = {}): T {
  assertReportPath(root, ".hunch-cache", "served.db");
  const file = join(root, ".hunch-cache", "served.db");
  for (let retried = false; ; retried = true) {
    const db = openServedDb(root, options.busyTimeoutMs);
    const opened = inode(file);
    let damage: unknown;
    try { return run(db); }
    catch (error) { if (retried || !isDamaged(error)) throw error; damage = error; }
    finally { db.close(); }
    // The first pages were fine and a later one was not: the work starts over on a new ledger.
    if (damage) setAsideDamaged(file, opened);
  }
}

let measuring = 0;
/** What Hunch asks itself while `run` measures its own answers reached no assistant. */
export async function withoutReceipts<T>(run: () => Promise<T>): Promise<T> {
  measuring++;
  try { return await run(); } finally { measuring--; }
}

/** Append delivery receipts. Never throws — a receipt must never cost a delivery. */
export function recordServed(root: string, entries: readonly ServedEntry[]): void {
  if (!entries.length || measuring) return;
  try {
    const db = openServedDb(root);
    try {
      const at = new Date().toISOString();
      const insert = db.prepare(
        "INSERT INTO served (at, session, event, kind, record_id, target, rank, delivery_reason, provenance_status, token_cost, delivery_profile, ranking_policy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      // One commit for the whole delivery: in rollback-journal mode every
      // autocommitted INSERT creates, syncs and deletes the journal on its own,
      // so a grounded edit paid one fsync per delivered record. A failure rolls
      // the whole batch back (all-or-nothing; per-row autocommit used to keep the
      // rows before the failure). Either way the delivery itself already happened.
      db.exec("BEGIN IMMEDIATE");
      let committed = false;
      try {
        for (const entry of entries) {
          insert.run(
            at,
            entry.session_id ?? null,
            entry.event,
            entry.kind,
            entry.record_id,
            entry.target,
            entry.rank ?? null,
            entry.delivery_reason ?? null,
            entry.provenance_status ?? null,
            entry.token_cost ?? null,
            entry.delivery_profile ?? null,
            entry.ranking_policy ?? null,
          );
        }
        db.exec("COMMIT");
        committed = true;
      } finally {
        if (!committed) try { db.exec("ROLLBACK"); } catch { /* no open transaction */ }
      }
    } finally {
      db.close();
    }
  } catch {
    /* unwritable cache dir / locked db — the delivery already happened; drop the receipt */
  }
}

/** The ledger, aggregated per record. Never throws; an unreadable ledger reads as empty. */
export function servedSummary(root: string): ServedSummary {
  const empty: ServedSummary = { total: 0, distinct_records: 0, distinct_sessions: 0, first_at: null, last_at: null, rows: [], recent: [] };
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return empty; // looking leaves no file behind
  try {
    const db = openServedDb(root);
    try {
      const totals = db.prepare(
        "SELECT COUNT(*) AS total, COUNT(DISTINCT record_id) AS records, COUNT(DISTINCT session) AS sessions, MIN(at) AS first_at, MAX(at) AS last_at FROM served",
      ).get() as { total: number; records: number; sessions: number; first_at: string | null; last_at: string | null } | undefined;
      const rawRows = db.prepare(
        `SELECT record_id, kind,
           SUM(CASE WHEN event = 'served' THEN 1 ELSE 0 END) AS serves,
           SUM(CASE WHEN event = 'refreshed' THEN 1 ELSE 0 END) AS refreshes,
           MAX(at) AS last_at,
           MIN(rank) AS best_rank,
           ROUND(AVG(token_cost), 2) AS average_token_cost
         FROM served GROUP BY record_id, kind ORDER BY serves DESC, refreshes DESC`,
      ).all() as unknown as ServedRow[];
      const rawRecent = db.prepare(
        `SELECT at, session AS session_id, event, kind, record_id, target,
           rank, delivery_reason, provenance_status, token_cost, delivery_profile, ranking_policy
         FROM served ORDER BY rowid DESC LIMIT 50`,
      ).all() as unknown as ServedReceipt[];
      const rows = rawRows.map((row) => ({ ...row }));
      const recent = rawRecent.map((receipt) => ({ ...receipt }));
      return {
        total: totals?.total ?? 0,
        distinct_records: totals?.records ?? 0,
        distinct_sessions: totals?.sessions ?? 0,
        first_at: totals?.first_at ?? null,
        last_at: totals?.last_at ?? null,
        rows,
        recent,
      };
    } finally {
      db.close();
    }
  } catch {
    return empty;
  }
}

/** How many different records reached an assistant on this machine since then, in how many sessions. */
export function deliveredSince(root: string, since: string): { records: number; sessions: number } {
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return { records: 0, sessions: 0 };
  try {
    return withServedDatabase(root, (db) => ({
      ...(db.prepare("SELECT COUNT(DISTINCT record_id) AS records, COUNT(DISTINCT COALESCE(session, '')) AS sessions FROM served WHERE at >= ?").get(since) as { records: number; sessions: number }),
    }));
  } catch { return { records: 0, sessions: 0 }; }
}
