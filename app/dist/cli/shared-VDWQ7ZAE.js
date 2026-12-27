import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/core/served.ts
import { createRequire } from "node:module";
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join as join2 } from "node:path";

// src/core/taskReportPaths.ts
import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
function canonicalReportRoot(root) {
  try {
    return realpathSync.native(root);
  } catch {
    return realpathSync(root);
  }
}
function assertReportPath(root, ...parts) {
  let path = realpathSync(root);
  for (const part of parts) {
    if (!/^[A-Za-z0-9._-]+$/.test(part) || part === "." || part === "..") throw new Error("invalid local report path component");
    path = join(path, part);
    try {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || stat.isFile() && stat.nlink > 1) throw new Error("report path must not follow symlinks or hard links");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return path;
}

// src/core/served.ts
function loadSqlite() {
  const require2 = createRequire(import.meta.url);
  const realEmit = process.emitWarning.bind(process);
  process.emitWarning = ((warning, ...rest) => {
    if (String(warning).includes("SQLite is an experimental feature")) return;
    realEmit(warning, ...rest);
  });
  try {
    return require2("node:sqlite");
  } finally {
    process.emitWarning = realEmit;
  }
}
var sqlite = null;
var RECEIPT_COLUMNS = [
  ["rank", "INTEGER"],
  ["delivery_reason", "TEXT"],
  ["provenance_status", "TEXT"],
  ["token_cost", "INTEGER"],
  ["delivery_profile", "TEXT"],
  ["ranking_policy", "TEXT"]
];
function columnNames(db) {
  const rows = db.prepare("PRAGMA table_info(served)").all();
  return new Set(rows.map((row) => row.name));
}
function ensureReceiptColumns(db) {
  const existing = columnNames(db);
  for (const [name, type] of RECEIPT_COLUMNS) {
    if (existing.has(name)) continue;
    try {
      db.exec(`ALTER TABLE served ADD COLUMN ${name} ${type}`);
    } catch (error) {
      if (!columnNames(db).has(name)) throw error;
    }
    existing.add(name);
  }
}
function openServedDb(root, busyTimeoutMs = 100) {
  sqlite ??= loadSqlite();
  const dir = join2(root, ".hunch-cache");
  mkdirSync(dir, { recursive: true });
  const file = join2(dir, "served.db");
  const before = inode(file);
  try {
    return openLedger(file, busyTimeoutMs);
  } catch (error) {
    if (!isDamaged(error)) throw error;
    setAsideDamaged(file, before);
    return openLedger(file, busyTimeoutMs);
  }
}
function isDamaged(error) {
  const code = error?.errcode;
  return typeof code === "number" && ((code & 255) === 11 || (code & 255) === 26);
}
function inode(file) {
  try {
    return statSync(file).ino;
  } catch {
    return null;
  }
}
function setAsideDamaged(file, seen) {
  if (seen === null || inode(file) !== seen) return;
  renameSync(file, `${file}.damaged`);
  rmSync(`${file}-journal`, { force: true });
}
function openLedger(file, busyTimeoutMs) {
  const db = new sqlite.DatabaseSync(file);
  try {
    prepareLedger(db, busyTimeoutMs);
    return db;
  } catch (error) {
    try {
      db.close();
    } catch {
    }
    throw error;
  }
}
function prepareLedger(db, busyTimeoutMs) {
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
function withServedDatabase(root, run, options = {}) {
  assertReportPath(root, ".hunch-cache", "served.db");
  const file = join2(root, ".hunch-cache", "served.db");
  for (let retried = false; ; retried = true) {
    const db = openServedDb(root, options.busyTimeoutMs);
    const opened = inode(file);
    let damage;
    try {
      return run(db);
    } catch (error) {
      if (retried || !isDamaged(error)) throw error;
      damage = error;
    } finally {
      db.close();
    }
    if (damage) setAsideDamaged(file, opened);
  }
}
var measuring = 0;
async function withoutReceipts(run) {
  measuring++;
  try {
    return await run();
  } finally {
    measuring--;
  }
}
function recordServed(root, entries) {
  if (!entries.length || measuring) return;
  try {
    const db = openServedDb(root);
    try {
      const at = (/* @__PURE__ */ new Date()).toISOString();
      const insert = db.prepare(
        "INSERT INTO served (at, session, event, kind, record_id, target, rank, delivery_reason, provenance_status, token_cost, delivery_profile, ranking_policy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      );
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
            entry.ranking_policy ?? null
          );
        }
        db.exec("COMMIT");
        committed = true;
      } finally {
        if (!committed) try {
          db.exec("ROLLBACK");
        } catch {
        }
      }
    } finally {
      db.close();
    }
  } catch {
  }
}
function servedSummary(root) {
  const empty = { total: 0, distinct_records: 0, distinct_sessions: 0, first_at: null, last_at: null, rows: [], recent: [] };
  if (!existsSync(join2(root, ".hunch-cache", "served.db"))) return empty;
  try {
    const db = openServedDb(root);
    try {
      const totals = db.prepare(
        "SELECT COUNT(*) AS total, COUNT(DISTINCT record_id) AS records, COUNT(DISTINCT session) AS sessions, MIN(at) AS first_at, MAX(at) AS last_at FROM served"
      ).get();
      const rawRows = db.prepare(
        `SELECT record_id, kind,
           SUM(CASE WHEN event = 'served' THEN 1 ELSE 0 END) AS serves,
           SUM(CASE WHEN event = 'refreshed' THEN 1 ELSE 0 END) AS refreshes,
           MAX(at) AS last_at,
           MIN(rank) AS best_rank,
           ROUND(AVG(token_cost), 2) AS average_token_cost
         FROM served GROUP BY record_id, kind ORDER BY serves DESC, refreshes DESC`
      ).all();
      const rawRecent = db.prepare(
        `SELECT at, session AS session_id, event, kind, record_id, target,
           rank, delivery_reason, provenance_status, token_cost, delivery_profile, ranking_policy
         FROM served ORDER BY rowid DESC LIMIT 50`
      ).all();
      const rows = rawRows.map((row) => ({ ...row }));
      const recent = rawRecent.map((receipt) => ({ ...receipt }));
      return {
        total: totals?.total ?? 0,
        distinct_records: totals?.records ?? 0,
        distinct_sessions: totals?.sessions ?? 0,
        first_at: totals?.first_at ?? null,
        last_at: totals?.last_at ?? null,
        rows,
        recent
      };
    } finally {
      db.close();
    }
  } catch {
    return empty;
  }
}
function deliveredSince(root, since) {
  if (!existsSync(join2(root, ".hunch-cache", "served.db"))) return { records: 0, sessions: 0 };
  try {
    return withServedDatabase(root, (db) => ({
      ...db.prepare("SELECT COUNT(DISTINCT record_id) AS records, COUNT(DISTINCT COALESCE(session, '')) AS sessions FROM served WHERE at >= ?").get(since)
    }));
  } catch {
    return { records: 0, sessions: 0 };
  }
}

export {
  canonicalReportRoot,
  assertReportPath,
  withServedDatabase,
  withoutReceipts,
  recordServed,
  servedSummary,
  deliveredSince
};
