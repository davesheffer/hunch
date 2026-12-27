import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  assertReportPath,
  canonicalReportRoot,
  withServedDatabase
} from "./shared-VDWQ7ZAE.js";
import {
  assertDeliveryEnvelope
} from "./shared-SABKXKBF.js";
import {
  isCredentialFreeText,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";

// src/core/taskRankingMode.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { join as join2 } from "node:path";

// src/core/taskRanking.ts
var DEFAULT_WEIGHTS = Object.freeze({
  file: 0.3,
  rules: 0.25,
  outcome: 0.15,
  lexical: 0.1,
  recency: 0.1,
  workingSet: 0.1
});
var RECENCY_HALF_LIFE_DAYS = 30;
var RECENCY_FLOOR = 0.1;
var COCHANGE_MIN_COUNT = 2;
var RULE_GATE_MIN_IDF = Math.log(2);
function selectLatestTasks(records, query, ctx, limit = 3) {
  const target = normalizePath(query.target);
  const ranked = records.filter((r) => !ctx.superseded?.has(r.id) && recordFiles(r).includes(target)).map((r) => rankTaskRecord(r, query, ctx)).filter((r) => r !== null).sort(newestFirst);
  const picks = ranked.slice(0, Math.max(1, limit)).map((r) => ({ slot: "latest", ranked: r }));
  return { picks, more: ranked.length - picks.length, candidates: ranked.length, mode: "latest" };
}
var DAY_MS = 864e5;
function normalizePath(path) {
  return path.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}
function recordIdsOf(record) {
  const ids = /* @__PURE__ */ new Set();
  for (const l of record.lessons) ids.add(l.record_id);
  for (const a of record.applied) ids.add(a.record_id);
  for (const s of record.saved) ids.add(s.record_id);
  return ids;
}
function recordFiles(record) {
  return record.files.map(normalizePath);
}
function ageDays(record, now, lastDelivered = null) {
  const finished = Date.parse(record.finished_at);
  const anchor = Math.max(Number.isFinite(finished) ? finished : Number.NEGATIVE_INFINITY, lastDelivered ?? Number.NEGATIVE_INFINITY);
  if (!Number.isFinite(anchor)) return Number.POSITIVE_INFINITY;
  return Math.max(0, (now - anchor) / DAY_MS);
}
function recencyTerm(record, now, lastDelivered = null) {
  const days = ageDays(record, now, lastDelivered);
  if (!Number.isFinite(days)) return RECENCY_FLOOR;
  return Math.max(RECENCY_FLOOR, Math.pow(0.5, days / RECENCY_HALF_LIFE_DAYS));
}
function outcomeTerm(record) {
  if (record.conformance.some((c) => c.outcome === "violated")) return { value: 1, reason: "RULE VIOLATED" };
  if (record.checks.some((c) => c.state === "failed" || c.state === "timed out")) return { value: 0.8, reason: "check failed" };
  if (record.saved.length) return { value: 0.6, reason: `saved ${record.saved[0].record_id}${record.saved.length > 1 ? ` +${record.saved.length - 1}` : ""}` };
  if (record.applied.some((a) => a.supported_by)) return { value: 0.5, reason: "applied a rule (rule-supported)" };
  if (record.checks.some((c) => c.state === "passed")) return { value: 0.3, reason: "check passed" };
  return { value: 0, reason: null };
}
function humanAge(days) {
  if (!Number.isFinite(days)) return "undated";
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  return `${Math.floor(days)} days ago`;
}
function clip(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}\u2026`;
}
function rankTaskRecord(record, query, ctx, weights = DEFAULT_WEIGHTS) {
  const target = normalizePath(query.target);
  if (ctx.superseded?.has(record.id)) return null;
  const files = recordFiles(record);
  const alive = files.length ? ctx.anchorsAlive(record) : 1;
  if (files.length && alive === 0) return null;
  const exactFile = files.includes(target);
  const dependent = !exactFile && files.some((f) => ctx.dependents.has(f));
  let cochangeHit = null;
  if (!exactFile && !dependent) {
    for (const f of files) {
      const c = ctx.cochange.get(f);
      if (c && c.count >= COCHANGE_MIN_COUNT && (!cochangeHit || c.count > cochangeHit.count)) cochangeHit = { file: f, count: c.count };
    }
  }
  const fileValue = exactFile ? 1 : dependent ? 0.5 : cochangeHit ? 0.3 : 0;
  const ids = recordIdsOf(record);
  const shared = [];
  let queryMass = 0;
  for (const id of query.recordIds) {
    const s = ctx.ruleStats(id);
    queryMass += s.idf;
    if (ids.has(id)) shared.push({ id, ...s });
  }
  const rulesValue = queryMass > 0 ? Math.min(1, shared.reduce((sum, s) => sum + s.idf, 0) / queryMass) : 0;
  const informative = shared.some((s) => s.idf >= RULE_GATE_MIN_IDF);
  if (fileValue === 0 && !informative) return null;
  const outcome = outcomeTerm(record);
  const lexicalValue = Math.max(0, Math.min(1, ctx.lexical.get(record.id) ?? 0));
  const lastDelivered = ctx.lastDelivered?.(record.id) ?? null;
  const recencyValue = recencyTerm(record, query.now, lastDelivered);
  const touched = files.filter((f) => query.files.has(f));
  const workingSetValue = query.files.size ? Math.min(1, touched.length / query.files.size) : 0;
  const terms = {
    file: fileValue,
    rules: rulesValue,
    outcome: outcome.value,
    lexical: lexicalValue,
    recency: recencyValue,
    workingSet: workingSetValue
  };
  const score = Object.keys(terms).reduce((sum, k) => sum + weights[k] * terms[k], 0);
  const reasons = [];
  if (exactFile) reasons.push({ weight: weights.file * 1, text: "same file" });
  else if (dependent) reasons.push({ weight: weights.file * 0.5, text: `dependent of ${target}` });
  else if (cochangeHit) reasons.push({ weight: weights.file * 0.3, text: `co-changed with ${target} in ${cochangeHit.count} commits` });
  if (shared.length) {
    const top = [...shared].sort((a, b) => b.idf - a.idf)[0];
    reasons.push({ weight: weights.rules * rulesValue, text: `shares ${top.id}${top.df ? ` (${top.df === 1 ? "only here" : `${top.df} tasks`})` : ""}${shared.length > 1 ? ` +${shared.length - 1}` : ""}` });
  }
  if (outcome.reason) reasons.push({ weight: weights.outcome * outcome.value, text: outcome.reason });
  if (lexicalValue > 0 && query.phrase) reasons.push({ weight: weights.lexical * lexicalValue, text: `matches "${clip(query.phrase, 40)}"` });
  if (touched.length) reasons.push({ weight: weights.workingSet * workingSetValue, text: `also touched ${touched[0]} this task` });
  const finishedAge = ageDays(record, query.now);
  const effectiveAge = ageDays(record, query.now, lastDelivered);
  reasons.push({ weight: weights.recency * recencyValue, text: effectiveAge < finishedAge ? `delivered ${humanAge(effectiveAge)}` : humanAge(finishedAge) });
  if (alive < 1) reasons.push({ weight: 0, text: "files since changed" });
  reasons.sort((a, b) => b.weight - a.weight);
  return {
    record,
    score,
    terms,
    reasons: reasons.map((r) => r.text),
    anchorsAlive: alive,
    exactFile,
    problem: outcome.value >= 0.8
  };
}
function newestFirst(a, b) {
  return b.record.finished_at.localeCompare(a.record.finished_at) || a.record.id.localeCompare(b.record.id);
}
function rankTaskRecords(records, query, ctx, weights = DEFAULT_WEIGHTS) {
  const ranked = [];
  for (const record of records) {
    const r = rankTaskRecord(record, query, ctx, weights);
    if (r) ranked.push(r);
  }
  return ranked.sort((a, b) => b.score - a.score || newestFirst(a, b));
}
function taskSimilarity(a, b) {
  const sa = /* @__PURE__ */ new Set([...recordFiles(a), ...recordIdsOf(a)]);
  const sb = /* @__PURE__ */ new Set([...recordFiles(b), ...recordIdsOf(b)]);
  if (!sa.size && !sb.size) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}
function selectTaskSlots(ranked, options = {}) {
  const limit = Math.max(1, options.limit ?? 5);
  const relevantMax = Math.max(0, options.relevant ?? 3);
  const lambda = options.lambda ?? 0.7;
  const picks = [];
  const taken = /* @__PURE__ */ new Set();
  const take = (slot, r) => {
    picks.push({ slot, ranked: r });
    taken.add(r.record.id);
  };
  const latest = [...ranked].filter((r) => r.exactFile).sort(newestFirst)[0];
  if (latest) take("latest", latest);
  const violation = [...ranked].filter((r) => r.problem && !taken.has(r.record.id)).sort(newestFirst)[0];
  if (violation && picks.length < limit) take("violation", violation);
  let remaining = ranked.filter((r) => !taken.has(r.record.id));
  while (picks.length < limit && picks.length - (latest ? 1 : 0) - (violation ? 1 : 0) < relevantMax && remaining.length) {
    let best = null, bestValue = -Infinity;
    for (const r of remaining) {
      const redundancy = picks.length ? Math.max(...picks.map((p) => taskSimilarity(p.ranked.record, r.record))) : 0;
      const value = lambda * r.score - (1 - lambda) * redundancy;
      if (value > bestValue || value === bestValue && best && newestFirst(r, best) < 0) {
        best = r;
        bestValue = value;
      }
    }
    if (!best) break;
    take("relevant", best);
    remaining = remaining.filter((r) => r !== best);
  }
  return { picks, more: ranked.length - picks.length, candidates: ranked.length, mode: "ranked" };
}

// src/core/taskRankEval.ts
var TASK_RANK_EVAL_SCHEMA = "hunch.task-rank-eval/1";
var GENERIC_TITLES = /* @__PURE__ */ new Set(["Assistant task", "Claude task"]);
function tokens(text) {
  return new Set(text.toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length > 2));
}
function groundTruth(task, older) {
  const applied = new Set(task.applied.map((a) => a.record_id));
  const received = new Set(task.lessons.map((l) => l.record_id));
  const labels = new Set(task.checks.map((c) => c.label));
  const files = new Set(task.files.map(normalizePath));
  const truth = /* @__PURE__ */ new Set();
  for (const o of older) {
    const ids = recordIdsOf(o);
    const overlap = o.files.some((f) => files.has(normalizePath(f)));
    if ([...applied].some((id) => ids.has(id))) {
      truth.add(o.id);
      continue;
    }
    if (overlap && o.checks.some((c) => labels.has(c.label))) {
      truth.add(o.id);
      continue;
    }
    if (o.conformance.some((c) => c.outcome === "violated" && received.has(c.record_id))) {
      truth.add(o.id);
      continue;
    }
  }
  return truth;
}
function evalQuery(task) {
  const files = new Set(task.files.map(normalizePath));
  return {
    target: normalizePath(task.files[0] ?? task.title),
    files,
    recordIds: new Set(task.lessons.map((l) => l.record_id)),
    phrase: GENERIC_TITLES.has(task.title) ? null : task.title,
    now: Date.parse(task.finished_at) || 0
  };
}
function pureContext(older, query) {
  const df = /* @__PURE__ */ new Map();
  for (const r of older) for (const id of recordIdsOf(r)) df.set(id, (df.get(id) ?? 0) + 1);
  const n = Math.max(1, older.length);
  const lexical = /* @__PURE__ */ new Map();
  if (query.phrase) {
    const q = tokens(query.phrase);
    let best = 0;
    const raw = /* @__PURE__ */ new Map();
    for (const r of older) {
      const doc = tokens(`${r.title} ${r.lessons.map((l) => l.title).join(" ")}`);
      let inter = 0;
      for (const t of q) if (doc.has(t)) inter++;
      const score = q.size ? inter / q.size : 0;
      if (score > 0) {
        raw.set(r.id, score);
        best = Math.max(best, score);
      }
    }
    for (const [id, s] of raw) lexical.set(id, s / best);
  }
  return {
    dependents: /* @__PURE__ */ new Set(),
    cochange: /* @__PURE__ */ new Map(),
    lexical,
    anchorsAlive: () => 1,
    ruleStats: (id) => {
      const d = df.get(id) ?? 0;
      return { df: d, idf: Math.log((n + 1) / (d + 1)) + 1e-6 };
    }
  };
}
function buildCases(records) {
  const sorted = [...records].filter((r) => r.state === "completed").sort((a, b) => a.finished_at.localeCompare(b.finished_at) || a.id.localeCompare(b.id));
  const cases = [];
  for (let i = 0; i < sorted.length; i++) {
    const task = sorted[i];
    if (!task.files.length) continue;
    const older = sorted.slice(0, i);
    if (!older.length) continue;
    const truth = groundTruth(task, older);
    if (!truth.size) continue;
    cases.push({ task, file: normalizePath(task.files[0]), older, truth });
  }
  return cases;
}
function rankedRanker(weights = DEFAULT_WEIGHTS) {
  return (c) => {
    const q = evalQuery(c.task);
    const ranked = rankTaskRecords(c.older, q, pureContext(c.older, q), weights);
    return selectTaskSlots(ranked).picks.map((p) => p.ranked.record.id);
  };
}
var latest3Ranker = (c) => c.older.filter((r) => r.files.map(normalizePath).includes(c.file)).sort((a, b) => b.finished_at.localeCompare(a.finished_at) || a.id.localeCompare(b.id)).slice(0, 3).map((r) => r.id);
function scoreRanker(name, ranker, cases) {
  const hits = [];
  let rr = 0;
  for (const c of cases) {
    const picks = ranker(c).slice(0, 5);
    const rank = picks.findIndex((id) => c.truth.has(id));
    hits.push(rank >= 0 ? 1 : 0);
    if (rank >= 0) rr += 1 / (rank + 1);
  }
  const n = cases.length || 1;
  return { name, hit5: hits.reduce((s, h) => s + h, 0) / n, mrr: rr / n, hits };
}
function prng(seed) {
  let x = seed >>> 0 || 2654435769;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}
function pairedBootstrap(a, b, resamples = 1e3, seed = 42) {
  const n = a.length;
  if (!n) return { mean: 0, ci95: [0, 0] };
  const diffs = a.map((x, i) => x - (b[i] ?? 0));
  const mean = diffs.reduce((s, d) => s + d, 0) / n;
  const rnd = prng(seed);
  const means = [];
  for (let r = 0; r < resamples; r++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(rnd() * n)];
    means.push(s / n);
  }
  means.sort((x, y) => x - y);
  const at = (p) => means[Math.min(means.length - 1, Math.max(0, Math.floor(p * (means.length - 1))))];
  return { mean, ci95: [at(0.025), at(0.975)] };
}
function evaluateTaskRanking(records, options = {}) {
  const split = options.split ?? 0.3;
  const minEvaluated = options.minEvaluated ?? 5;
  const all = buildCases(records);
  let cases = all.slice(Math.floor(all.length * (1 - split)));
  let note = null;
  if (cases.length < minEvaluated) {
    cases = all;
    note = `fewer than ${minEvaluated} cases in the newest ${Math.round(split * 100)}%; evaluated every case`;
  }
  const weights = { ...options.weights ?? DEFAULT_WEIGHTS };
  const ranked = scoreRanker("ranked", rankedRanker(weights), cases);
  const baseline = scoreRanker("latest3", latest3Ranker, cases);
  const resamples = options.resamples ?? 1e3;
  const delta = pairedBootstrap(ranked.hits, baseline.hits, resamples);
  let verdict = "inconclusive";
  if (cases.length < minEvaluated) verdict = "insufficient-data";
  else if (delta.ci95[0] > 0) verdict = "ranked-better";
  else if (delta.ci95[1] < 0) verdict = "baseline-better";
  return {
    schema: TASK_RANK_EVAL_SCHEMA,
    tasks: records.length,
    evaluable: all.length,
    split: { fraction: split, evaluated: cases.length, note },
    rankers: [ranked, baseline].map(({ hits: _h, ...rest }) => rest),
    delta_hit5: { ...delta, resamples },
    verdict,
    weights
  };
}
function renderRankEval(report) {
  const pct2 = (x) => `${(x * 100).toFixed(0)}%`;
  const lines = [
    `Task ranking evaluation \u2014 ${report.evaluable} evaluable of ${report.tasks} task record(s); evaluated ${report.split.evaluated}${report.split.note ? ` (${report.split.note})` : ` (newest ${Math.round(report.split.fraction * 100)}%)`}`
  ];
  for (const r of report.rankers) lines.push(`  ${r.name.padEnd(8)} Hit@5 ${pct2(r.hit5).padStart(4)}  MRR ${r.mrr.toFixed(2)}`);
  lines.push(`  \u0394 Hit@5 ranked \u2212 latest3: ${(report.delta_hit5.mean * 100).toFixed(0)} pts, 95% CI [${(report.delta_hit5.ci95[0] * 100).toFixed(0)}, ${(report.delta_hit5.ci95[1] * 100).toFixed(0)}] (${report.delta_hit5.resamples} resamples)`);
  lines.push(`  verdict: ${report.verdict}${report.verdict === "insufficient-data" ? " \u2014 keep collecting; the kill rule needs a CI that excludes zero" : ""}`);
  return lines.join("\n");
}

// src/core/taskReport.ts
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
var TASK_REPORT_SCHEMA = "hunch.task-report/1";
var TaskIdSchema = external_exports.string().regex(/^htask_[a-f0-9]{24}$/, "a task id looks like htask_ and 24 hex digits; `hunch task list` shows them");
var hashSchema = external_exports.string().regex(/^sha256:[a-f0-9]{64}$/);
var safeText = (max) => external_exports.string().min(1).max(max).refine(isCredentialFreeText, "credential material is not report evidence");
var MAX_EVENTS = 1e4;
var MAX_EVENT_BYTES = 256e3;
var MAX_TASK_BYTES = 8e6;
function reportHash(value) {
  const canonical = (v) => {
    if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
    if (v && typeof v === "object") return `{${Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
    return JSON.stringify(v) ?? "null";
  };
  return `sha256:${createHash("sha256").update(canonical(value)).digest("hex")}`;
}
var ReportRecordSchema = external_exports.object({
  record_id: safeText(512),
  kind: safeText(64),
  content_hash: hashSchema,
  title: external_exports.string().max(500),
  lesson: external_exports.string().max(12e3),
  recorded_at: external_exports.string().max(64).nullable()
}).strict();
var ReportClaimSchema = external_exports.object({
  occurrence_id: external_exports.string().regex(/^hocc_[a-f0-9]{24}$/),
  record_id: safeText(512),
  content_hash: hashSchema,
  action: safeText(1e3)
}).strict();
var ReportCheckSchema = external_exports.object({
  check_id: external_exports.string().regex(/^hev_[a-f0-9]{24}$/).optional(),
  label: safeText(200),
  command: external_exports.array(safeText(1024)).min(1).max(64),
  exit_code: external_exports.number().int().nullable(),
  output_hash: hashSchema,
  before_snapshot: hashSchema.nullable(),
  after_snapshot: hashSchema.nullable(),
  snapshot_limitations: external_exports.array(external_exports.string().max(300)).max(16),
  timed_out: external_exports.boolean(),
  cancelled: external_exports.boolean().optional(),
  /** Where the command ran, recorded only when that is not this ledger's root (a
   *  sibling worktree): its currentness is judged against that tree's source. */
  work_root: external_exports.string().min(1).max(4096).optional(),
  /** "host-observed": the agent ran the command itself and the host's hook reported the result. */
  source: external_exports.enum(["local-command-runner", "host-observed"])
}).strict();
var ReportSaveSchema = external_exports.object({
  source: external_exports.literal("store-write"),
  record: ReportRecordSchema,
  home: external_exports.enum(["public", "private"]),
  operation: external_exports.enum(["created", "updated"])
}).strict();
var ReportDurabilitySchema = external_exports.object({
  save_id: external_exports.string().regex(/^hev_[a-f0-9]{24}$/),
  durability: external_exports.enum(["committed", "pushed"]),
  commit: external_exports.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  record_hash: hashSchema,
  source: external_exports.literal("git-record-proof"),
  publication: external_exports.object({ ref: safeText(512), basis: external_exports.enum(["push-status", "remote-ref-confirmed"]) }).strict().optional()
}).strict().superRefine((proof, ctx) => {
  if (proof.durability === "pushed" !== !!proof.publication) ctx.addIssue({ code: external_exports.ZodIssueCode.custom, message: "publication proof is required exactly for pushed revisions" });
});
var ReportRefusalSchema = external_exports.object({
  source: external_exports.literal("native-edit-gate"),
  outcome: external_exports.literal("denial-emitted"),
  kind: external_exports.enum(["constraint", "veto"]),
  record_id: safeText(512),
  target: safeText(1024),
  reason_hash: hashSchema
}).strict();
var ReportConformanceSchema = external_exports.object({
  source: external_exports.literal("local-rule-check"),
  record_id: safeText(512),
  kind: external_exports.enum(["constraints", "decisions"]),
  content_hash: hashSchema,
  rule: external_exports.enum(["constraint-forbids", "decision-conformance"]),
  outcome: external_exports.enum(["satisfied", "violated", "not-exercised", "unavailable"]),
  files: external_exports.array(safeText(1024)).max(64),
  snapshot: hashSchema.nullable(),
  detail: external_exports.string().max(1e3)
}).strict();
var TaskSchema = external_exports.object({
  task_id: TaskIdSchema,
  scope: hashSchema,
  title: safeText(200),
  started_at: external_exports.string().datetime(),
  finished_at: external_exports.string().datetime().nullable(),
  state: external_exports.enum(["open", "completed", "interrupted"]),
  /** Who closed the task. "host": the lifecycle hook at Stop, a provisional
   * close that a continuation reopens and an explicit agent finish overrides.
   * Absent on rows written before this field existed (agent closes). */
  closed_by: external_exports.enum(["agent", "host"]).optional(),
  /** Continuity across the prompts of one host session. `session_key` is a hash
   * of (root, provider, session, agent), never the identifier itself; `continues`
   * names the previous prompt's task when this prompt followed it within the
   * continuation window; `episode` names the first task of that chain, the id
   * the chain's graph record is written under. Absent on older rows and on
   * tasks started without a host session (one task, one episode). */
  session_key: hashSchema.optional(),
  continues: TaskIdSchema.optional(),
  episode: TaskIdSchema.optional()
}).strict();
var LessonReferenceSchema = external_exports.object({
  kind: safeText(64),
  record_id: safeText(512),
  content_hash: hashSchema.optional()
}).strict();
var PATIENT_BUSY_MS = 5e3;
function taskDb(root, run, patient = false) {
  return withServedDatabase(root, (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS report_tasks (
      task_id TEXT PRIMARY KEY, scope TEXT NOT NULL, body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS report_events (
      event_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, kind TEXT NOT NULL,
      at TEXT NOT NULL, body TEXT NOT NULL, content_hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS report_events_task ON report_events(task_id);
    CREATE TABLE IF NOT EXISTS report_record_links (
      event_id TEXT NOT NULL, kind TEXT NOT NULL, record_id TEXT NOT NULL, content_hash TEXT NOT NULL,
      PRIMARY KEY (event_id, kind, record_id, content_hash)
    );
    CREATE INDEX IF NOT EXISTS report_record_lookup ON report_record_links(kind, record_id, content_hash);
    CREATE TABLE IF NOT EXISTS report_history_progress (id INTEGER PRIMARY KEY CHECK(id = 1), through_rowid INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS report_task_aliases (alias_id TEXT PRIMARY KEY, task_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS report_consults (
      task_id TEXT NOT NULL, record_id TEXT NOT NULL, after_rowid INTEGER NOT NULL, at TEXT NOT NULL, claim_event_id TEXT,
      PRIMARY KEY (task_id, record_id, after_rowid)
    );
    CREATE TABLE IF NOT EXISTS report_consult_sources (
      task_id TEXT NOT NULL, record_id TEXT NOT NULL, after_rowid INTEGER NOT NULL, source TEXT NOT NULL,
      PRIMARY KEY (task_id, record_id, after_rowid, source)
    );
    CREATE TABLE IF NOT EXISTS report_inferred_applications (
      task_id TEXT NOT NULL, record_id TEXT NOT NULL, signal TEXT NOT NULL, at TEXT NOT NULL,
      PRIMARY KEY (task_id, record_id, signal)
    );`);
    if (!db.prepare("SELECT 1 FROM report_history_progress WHERE id = 1").get()) db.exec("INSERT OR IGNORE INTO report_history_progress VALUES (1, 0)");
    return run(db);
  }, patient ? { busyTimeoutMs: PATIENT_BUSY_MS } : {});
}
function aliasReportTask(root, aliasId, taskId, reopen = false) {
  TaskIdSchema.parse(aliasId);
  taskDb(root, (db) => transaction(db, () => {
    const task = readTask(db, root, taskId);
    if (reopen && task.state !== "open" && task.closed_by === "host") db.prepare("UPDATE report_tasks SET body = ? WHERE task_id = ?").run(JSON.stringify(TaskSchema.parse({ ...task, state: "open", finished_at: null, closed_by: void 0 })), taskId);
    db.prepare("INSERT OR REPLACE INTO report_task_aliases VALUES (?, ?)").run(aliasId, taskId);
  }));
}
function resolveReportTask(root, id) {
  return taskDb(root, (db) => db.prepare("SELECT task_id FROM report_task_aliases WHERE alias_id = ?").get(id)?.task_id ?? id);
}
function reportTaskExists(root, id) {
  TaskIdSchema.parse(id);
  return taskDb(root, (db) => !!db.prepare("SELECT 1 FROM report_tasks WHERE task_id = ? AND scope IN (?, ?, ?)").get(id, ...scopePair(root)));
}
function deliveryRecords(kind, body) {
  if (kind === "save") return [ReportSaveSchema.parse(body).record];
  if (kind !== "delivery") return [];
  const value = body;
  assertDeliveryEnvelope(value.envelope);
  const records = external_exports.array(ReportRecordSchema).max(512).parse(value.records);
  for (const record of records) {
    if (!value.envelope.delivered.some((r) => r.kind === record.kind && r.record_id === record.record_id)) throw new Error("history record was not delivered");
  }
  return records;
}
function indexDeliveryRecords(db, eventId, kind, body) {
  const insert = db.prepare("INSERT OR IGNORE INTO report_record_links VALUES (?, ?, ?, ?)");
  for (const record of deliveryRecords(kind, body)) insert.run(eventId, record.kind, record.record_id, record.content_hash);
}
function readLessonHistory(root, reference, options = {}) {
  const ref = LessonReferenceSchema.parse(reference);
  const { limit, before } = external_exports.object({ limit: external_exports.number().int().min(1).max(30).default(20), before: external_exports.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() }).strict().parse(options);
  return taskDb(root, (db) => {
    const { progress, pending } = transaction(db, () => {
      const { through_rowid: progress2 } = db.prepare("SELECT through_rowid FROM report_history_progress WHERE id = 1").get();
      const sizes = db.prepare("SELECT rowid AS seq, length(CAST(body AS BLOB)) AS bytes FROM report_events WHERE rowid > ? ORDER BY rowid LIMIT 64").all(progress2);
      let bytes = 0, through = progress2;
      for (const row of sizes) {
        if (row.bytes > MAX_EVENT_BYTES) throw new Error("history event exceeds the bounded evidence limit");
        if (bytes + row.bytes > 512e3) break;
        bytes += row.bytes;
        through = row.seq;
      }
      const pending2 = db.prepare("SELECT rowid AS seq, event_id, kind, body, content_hash FROM report_events WHERE rowid > ? AND rowid <= ? ORDER BY rowid").all(progress2, through);
      return { progress: progress2, pending: pending2 };
    }, true);
    const prepared = pending.map((event) => {
      const body = JSON.parse(event.body);
      if (reportHash(body) !== event.content_hash) throw new Error("report evidence hash mismatch");
      return { ...event, records: deliveryRecords(event.kind, body) };
    });
    if (prepared.length) transaction(db, () => {
      const current = db.prepare("SELECT through_rowid FROM report_history_progress WHERE id = 1").get();
      if (current.through_rowid !== progress) return;
      const exists = db.prepare("SELECT 1 FROM report_events WHERE rowid = ? AND event_id = ? AND content_hash = ?");
      if (prepared.some((event) => !exists.get(event.seq, event.event_id, event.content_hash))) return;
      const insert = db.prepare("INSERT OR IGNORE INTO report_record_links VALUES (?, ?, ?, ?)");
      for (const event of prepared) for (const record of event.records) insert.run(event.event_id, record.kind, record.record_id, record.content_hash);
      db.prepare("UPDATE report_history_progress SET through_rowid = ? WHERE id = 1").run(prepared.at(-1).seq);
    });
    const { more, rows } = transaction(db, () => {
      const { through_rowid: through } = db.prepare("SELECT through_rowid FROM report_history_progress WHERE id = 1").get();
      const more2 = !!db.prepare("SELECT 1 FROM report_events WHERE rowid > ? LIMIT 1").get(through);
      const rows2 = db.prepare(`SELECT e.rowid AS seq, e.event_id, e.kind, e.at, e.body, e.content_hash, t.body AS task
        FROM report_record_links l JOIN report_events e ON e.event_id = l.event_id
        JOIN report_tasks t ON t.task_id = e.task_id
        WHERE t.scope IN (?, ?, ?) AND l.kind = ? AND l.record_id = ? AND e.kind IN ('delivery', 'save') AND NOT (e.kind = 'delivery' AND COALESCE(json_extract(e.body, '$.target'), '') = '${PROMPT_DELIVERY_TARGET}')
          AND (? IS NULL OR l.content_hash = ?) AND e.rowid < ?
        ORDER BY e.rowid DESC LIMIT ?`).all(...scopePair(root), ref.kind, ref.record_id, ref.content_hash ?? null, ref.content_hash ?? null, before ?? Number.MAX_SAFE_INTEGER, limit + 1);
      return { more: more2, rows: rows2 };
    }, true);
    const entries = rows.slice(0, limit).map((row) => {
      if (Buffer.byteLength(row.body) > MAX_EVENT_BYTES) throw new Error("history event exceeds the bounded evidence limit");
      const body = JSON.parse(row.body);
      if (reportHash(body) !== row.content_hash) throw new Error("report evidence hash mismatch");
      const record = deliveryRecords(row.kind, body).find((r) => r.kind === ref.kind && r.record_id === ref.record_id && (!ref.content_hash || r.content_hash === ref.content_hash));
      if (!record || row.kind !== "delivery" && row.kind !== "save") throw new Error("history index does not match retained evidence");
      return { task: TaskSchema.parse(JSON.parse(row.task)), event_id: row.event_id, at: row.at, event: row.kind, record, receipt_id: row.kind === "delivery" ? body.envelope.receipt_id : null };
    });
    return { schema: "hunch.lesson-history/1", reference: ref, entries, index_complete: !more, truncated: rows.length > limit, next_before: !more && rows.length > limit ? rows[limit - 1].seq : null };
  });
}
function scopeOf(root) {
  return reportHash(canonicalReportRoot(root));
}
function scopePair(root) {
  const legacy = realpathSync(root);
  const swapped = /^[A-Za-z]:/.test(legacy) ? (legacy.charAt(0) === legacy.charAt(0).toLowerCase() ? legacy.charAt(0).toUpperCase() : legacy.charAt(0).toLowerCase()) + legacy.slice(1) : legacy;
  return [scopeOf(root), reportHash(legacy), reportHash(swapped)];
}
function readTask(db, root, id) {
  TaskIdSchema.parse(id);
  const row = db.prepare("SELECT body FROM report_tasks WHERE task_id = ? AND scope IN (?, ?, ?)").get(id, ...scopePair(root));
  if (!row) throw new Error("task not found in this repository/worktree; use its exact task ID and working directory");
  return TaskSchema.parse(JSON.parse(row.body));
}
function transaction(db, run, readOnly = false) {
  db.exec(readOnly ? "BEGIN" : "BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function startReportTask(root, title, taskId, links = {}) {
  const task = TaskSchema.parse({
    task_id: taskId ?? `htask_${randomBytes(12).toString("hex")}`,
    scope: scopeOf(root),
    title,
    started_at: (/* @__PURE__ */ new Date()).toISOString(),
    finished_at: null,
    state: "open",
    ...links
  });
  pruneReportHistory(root);
  return taskDb(root, (db) => transaction(db, () => {
    const prior = db.prepare("SELECT body FROM report_tasks WHERE task_id = ?").get(task.task_id);
    if (prior) {
      const existing = readTask(db, root, task.task_id);
      if (existing.title !== title) throw new Error("task identity already exists with a different title");
      return existing;
    }
    db.prepare("INSERT INTO report_tasks VALUES (?, ?, ?)").run(task.task_id, task.scope, JSON.stringify(task));
    return task;
  }));
}
var CONTINUATION_WINDOW_MS = 30 * 6e4;
function continuationLinks(previous, nowMs = Date.now()) {
  if (!previous) return null;
  const links = { continues: previous.task_id, episode: previous.episode ?? previous.task_id };
  if (previous.state === "open") return links;
  const reference = Date.parse(previous.finished_at ?? previous.started_at);
  if (!Number.isFinite(reference) || nowMs - reference > CONTINUATION_WINDOW_MS) return null;
  return links;
}
function newestSessionTask(db, root, sessionKey) {
  const row = db.prepare("SELECT body FROM report_tasks WHERE scope IN (?, ?, ?) AND json_extract(body, '$.session_key') = ? ORDER BY rowid DESC LIMIT 1").get(...scopePair(root), sessionKey);
  return row ? TaskSchema.parse(JSON.parse(row.body)) : null;
}
function latestSessionTask(root, sessionKey) {
  return taskDb(root, (db) => newestSessionTask(db, root, sessionKey));
}
function pendingChecks(db, taskId) {
  const { pending } = db.prepare(`SELECT COUNT(*) AS pending FROM report_events s WHERE s.task_id = ? AND s.kind = 'check-start' AND (julianday('now') - julianday(s.at)) * 86400000 < COALESCE(json_extract(s.body, '$.timeout_ms'), ${MAX_PENDING_CHECK_MS}) + ${CHECK_RESULT_GRACE_MS} AND NOT EXISTS (SELECT 1 FROM report_events c WHERE c.task_id = s.task_id AND c.kind = 'check' AND json_extract(c.body, '$.check_id') = s.event_id)`).get(taskId);
  return pending ?? 0;
}
function settleSessionTasks(root, sessionKey, options = {}) {
  const candidates = taskDb(root, (db) => {
    const newest = options.keepNewest ? newestSessionTask(db, root, sessionKey)?.task_id : void 0;
    return db.prepare("SELECT task_id FROM report_tasks WHERE scope IN (?, ?, ?) AND json_extract(body, '$.session_key') = ? AND json_extract(body, '$.state') = 'open' ORDER BY rowid").all(...scopePair(root), sessionKey).map((r) => r.task_id).filter((id) => id !== options.keepId && id !== newest);
  }, true);
  for (const id of candidates) inferConsultedClaims(root, id);
  return taskDb(root, (db) => transaction(db, () => {
    const rows = db.prepare("SELECT body FROM report_tasks WHERE scope IN (?, ?, ?) AND json_extract(body, '$.session_key') = ? AND json_extract(body, '$.state') = 'open' ORDER BY rowid").all(...scopePair(root), sessionKey);
    const newest = options.keepNewest ? newestSessionTask(db, root, sessionKey)?.task_id : void 0;
    const closed = [];
    for (const row of rows) {
      const task = TaskSchema.parse(JSON.parse(row.body));
      if (task.task_id === options.keepId || task.task_id === newest || pendingChecks(db, task.task_id) > 0) continue;
      db.prepare("UPDATE report_tasks SET body = ? WHERE task_id = ?").run(JSON.stringify(TaskSchema.parse({ ...task, state: "completed", finished_at: (/* @__PURE__ */ new Date()).toISOString(), closed_by: "host" })), task.task_id);
      closed.push(task.task_id);
    }
    return closed;
  }));
}
var ABANDONED_AFTER_MS = 24 * 36e5;
var MAX_ABANDONED = 5;
function settleAbandonedTasks(root, alive, nowMs = Date.now()) {
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return [];
  const before = new Date(nowMs - ABANDONED_AFTER_MS).toISOString();
  const rows = taskDb(root, (db) => db.prepare(`SELECT * FROM (SELECT t.rowid AS seq, t.task_id, t.body, COALESCE((SELECT MAX(e.at) FROM report_events e WHERE e.task_id = t.task_id), json_extract(t.body, '$.started_at')) AS last
    FROM report_tasks t WHERE t.scope IN (?, ?, ?) AND json_extract(t.body, '$.state') = 'open' AND json_extract(t.body, '$.session_key') IS NOT NULL) WHERE last < ? ORDER BY seq DESC LIMIT 50`).all(...scopePair(root), before));
  if (!rows.length) return [];
  const keyOf = (body) => TaskSchema.parse(JSON.parse(body)).session_key;
  const busy = alive(new Set(rows.map((r) => keyOf(r.body))));
  const left = rows.filter((r) => !busy.has(keyOf(r.body))).slice(0, MAX_ABANDONED);
  for (const r of left) inferConsultedClaims(root, r.task_id);
  return taskDb(root, (db) => transaction(db, () => left.filter((r) => {
    const task = readTask(db, root, r.task_id);
    if (task.state !== "open" || pendingChecks(db, r.task_id) > 0) return false;
    const ended = new Date(Math.min(nowMs, Date.parse(r.last) + 6e4)).toISOString();
    db.prepare("UPDATE report_tasks SET body = ? WHERE task_id = ?").run(JSON.stringify(TaskSchema.parse({ ...task, state: "completed", finished_at: ended, closed_by: "host" })), r.task_id);
    return true;
  }).map((r) => r.task_id)));
}
function savedInSession(root, sessionKey) {
  return taskDb(root, (db) => db.prepare("SELECT DISTINCT json_extract(e.body, '$.record.record_id') AS id FROM report_tasks t JOIN report_events e ON e.task_id = t.task_id WHERE t.scope IN (?, ?, ?) AND json_extract(t.body, '$.session_key') = ? AND e.kind = 'save'").all(...scopePair(root), sessionKey).map((r) => r.id));
}
function sessionsOverlap(root, sessionKey, from, to, ownIds = []) {
  return taskDb(root, (db) => {
    const rows = db.prepare("SELECT body FROM report_tasks WHERE scope IN (?, ?, ?) AND json_extract(body, '$.started_at') <= ? AND (json_extract(body, '$.finished_at') IS NULL OR json_extract(body, '$.finished_at') >= ?)").all(...scopePair(root), to ?? (/* @__PURE__ */ new Date()).toISOString(), from);
    return rows.some((r) => {
      const task = TaskSchema.parse(JSON.parse(r.body));
      if (ownIds.includes(task.task_id)) return false;
      return !sessionKey || !task.session_key || task.session_key !== sessionKey;
    });
  });
}
function episodeTasks(root, headId) {
  return taskDb(root, (db) => db.prepare("SELECT body FROM report_tasks WHERE task_id = ? OR json_extract(body, '$.episode') = ? ORDER BY rowid").all(headId, headId).map((r) => TaskSchema.parse(JSON.parse(r.body))));
}
function appendEvent(root, taskId, kind, body, eventId) {
  const patient = kind === "check-start" || kind === "check" || kind === "claim";
  return taskDb(root, (db) => transaction(db, () => insertEvent(db, root, taskId, kind, body, eventId)), patient);
}
function insertEvent(db, root, taskId, kind, body, eventId) {
  const encoded = JSON.stringify(body);
  if (Buffer.byteLength(encoded) > MAX_EVENT_BYTES) throw new Error("report event exceeds the bounded evidence limit");
  const id = eventId ?? `hev_${randomBytes(12).toString("hex")}`;
  if (!/^(hev|hocc)_[a-f0-9]{24}$/.test(id)) throw new Error("invalid report event identity");
  const contentHash = reportHash(body);
  {
    const task = readTask(db, root, taskId);
    const prior = db.prepare("SELECT task_id, kind, content_hash FROM report_events WHERE event_id = ?").get(id);
    if (prior) {
      if (prior.task_id !== taskId || prior.kind !== kind || prior.content_hash !== contentHash) throw new Error("report event identity conflicts with existing evidence");
      return id;
    }
    let target = task;
    if (task.state !== "open" && !(kind === "check" && task.state === "interrupted")) {
      if (task.closed_by !== "host") throw new Error("task is already closed; start a new task for new work");
      const newest = kind === "check" || kind === "check-start" || !task.session_key ? null : newestSessionTask(db, root, task.session_key);
      if (newest && newest.task_id !== task.task_id && (newest.state === "open" || newest.closed_by === "host")) target = newest;
      if (target.state !== "open") {
        target = TaskSchema.parse({ ...target, state: "open", finished_at: null, closed_by: void 0 });
        db.prepare("UPDATE report_tasks SET body = ? WHERE task_id = ?").run(JSON.stringify(target), target.task_id);
      }
    }
    const tid = target.task_id;
    if (kind === "check") {
      const check = ReportCheckSchema.parse(body);
      if (!check.check_id || !db.prepare("SELECT event_id FROM report_events WHERE event_id = ? AND task_id = ? AND kind = 'check-start'").get(check.check_id, tid)) throw new Error("verification result has no matching start in this task");
    }
    const { total, bytes } = db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(length(CAST(body AS BLOB))), 0) AS bytes FROM report_events WHERE task_id = ?").get(tid);
    const reserved = Math.max(0, pendingChecks(db, tid) + (kind === "check-start" ? 1 : kind === "check" ? -1 : 0));
    if (total + 1 + reserved > MAX_EVENTS || bytes + Buffer.byteLength(encoded) + reserved * MAX_EVENT_BYTES > MAX_TASK_BYTES) throw new Error("task observation limit reached; start a new task");
    if (kind === "claim") {
      const claim = ReportClaimSchema.parse(body);
      const row = db.prepare("SELECT body FROM report_events WHERE event_id = ? AND task_id = ? AND kind = 'delivery'").get(claim.occurrence_id, tid);
      if (!row) throw new Error("claim does not refer to a delivery in this task");
      const delivery = JSON.parse(row.body);
      if (!delivery.records.some((r) => r.record_id === claim.record_id && r.content_hash === claim.content_hash)) throw new Error("claim record revision was not delivered in this task");
    }
    const inserted = db.prepare("INSERT INTO report_events VALUES (?, ?, ?, ?, ?, ?)").run(id, tid, kind, (/* @__PURE__ */ new Date()).toISOString(), encoded, contentHash);
    indexDeliveryRecords(db, id, kind, body);
    const seq = Number(inserted.lastInsertRowid);
    db.prepare("UPDATE report_history_progress SET through_rowid = ? WHERE id = 1 AND through_rowid = ?").run(seq, seq - 1);
    return id;
  }
}
var PROMPT_DELIVERY_TARGET = "(prompt)";
var INFERRED_CONSULT_ACTION = "consulted (inferred at host close: hunch_why after delivery)";
var INFERRED_CHECK_CONSULT_ACTION = "consulted (inferred at host close: hunch_check_constraints after delivery)";
function isInferredConsultClaim(claim) {
  return claim.attribution === "host-inferred";
}
function groundingDeliveries(deliveries) {
  return deliveries.filter((d) => d.target !== PROMPT_DELIVERY_TARGET);
}
function unseenLessons(root, taskId, records) {
  if (!records.length) return [];
  return taskDb(root, (db) => {
    readTask(db, root, taskId);
    const seen = db.prepare(`SELECT 1 FROM report_record_links l JOIN report_events e ON e.event_id = l.event_id
      WHERE e.task_id = ? AND e.kind = 'delivery' AND COALESCE(json_extract(e.body, '$.target'), '') <> '${PROMPT_DELIVERY_TARGET}' AND l.kind = ? AND l.record_id = ? AND l.content_hash = ? LIMIT 1`);
    return records.filter((r) => !seen.get(taskId, r.kind, r.record_id, r.content_hash));
  });
}
function recordTaskDelivery(root, taskId, envelope, records, occurrenceId = `hocc_${randomBytes(12).toString("hex")}`, target) {
  assertDeliveryEnvelope(envelope);
  const snapshots = external_exports.array(ReportRecordSchema).max(512).parse(records);
  const seen = /* @__PURE__ */ new Set();
  for (const record of snapshots) {
    const key = `${record.kind}:${record.record_id}`;
    if (seen.has(key) || !envelope.delivered.some((r) => r.record_id === record.record_id && r.kind === record.kind)) throw new Error("snapshot is duplicated or was not delivered");
    seen.add(key);
  }
  const retainedTarget = typeof target === "string" && target.trim() && target.length <= 1024 && isCredentialFreeText(target) ? target : void 0;
  return appendEvent(root, taskId, "delivery", { envelope, records: snapshots, ...retainedTarget ? { target: retainedTarget } : {} }, occurrenceId);
}
function recordReportClaim(root, taskId, claim) {
  const value = ReportClaimSchema.parse(claim);
  return appendEvent(root, taskId, "claim", value, `hev_${reportHash({ taskId, value }).slice(7, 31)}`);
}
function resolveBareClaim(root, taskId, bare) {
  const { record_id, action } = bare;
  const deliveries = readTaskReport(root, taskId).deliveries;
  for (let i = deliveries.length - 1; i >= 0; i--) {
    const hit = deliveries[i].records.find((r) => r.record_id === record_id);
    if (hit) return ReportClaimSchema.parse({ occurrence_id: deliveries[i].occurrence_id, record_id, content_hash: hit.content_hash, action });
  }
  throw new Error(`claim record ${record_id} was not delivered in this task`);
}
function recordReportSave(root, taskId, save) {
  return appendEvent(root, taskId, "save", ReportSaveSchema.parse(save));
}
function recordReportDurability(root, taskId, proof) {
  const value = ReportDurabilitySchema.parse(proof);
  const report = readTaskReport(root, taskId);
  if (!report.saves.some((s) => s.event_id === value.save_id && s.record.content_hash === value.record_hash)) throw new Error("durability proof does not name an exact save in this task");
  return appendEvent(root, taskId, "durability", value);
}
function recordReportRefusal(root, taskId, refusal) {
  return appendEvent(root, taskId, "refusal", ReportRefusalSchema.parse(refusal));
}
function recordInferredApplications(root, taskId, items) {
  let written = 0;
  taskDb(root, (db) => transaction(db, () => {
    readTask(db, root, taskId);
    for (const item of items) {
      try {
        if (db.prepare("SELECT 1 FROM report_inferred_applications WHERE task_id = ? AND record_id = ? LIMIT 1").get(taskId, item.record_id)) continue;
        written += Number(db.prepare("INSERT OR IGNORE INTO report_inferred_applications (task_id, record_id, signal, at) VALUES (?, ?, ?, ?)").run(taskId, item.record_id, item.signal, (/* @__PURE__ */ new Date()).toISOString()).changes);
      } catch {
      }
    }
  }));
  return written;
}
function recordReportConsult(root, taskId, recordId, source = "hunch_why") {
  if (!/^(dec|con|bug|cmp|fnd)_[A-Za-z0-9_-]+$/.test(recordId) || recordId.length > 200) throw new Error("consult must name a record id");
  taskDb(root, (db) => transaction(db, () => {
    readTask(db, root, taskId);
    const { seq } = db.prepare("SELECT COALESCE(MAX(rowid), 0) AS seq FROM report_events").get();
    db.prepare("INSERT OR IGNORE INTO report_consults (task_id, record_id, after_rowid, at, claim_event_id) VALUES (?, ?, ?, ?, NULL)").run(taskId, recordId, seq, (/* @__PURE__ */ new Date()).toISOString());
    db.prepare("INSERT OR IGNORE INTO report_consult_sources (task_id, record_id, after_rowid, source) VALUES (?, ?, ?, ?)").run(taskId, recordId, seq, source);
  }));
}
function recordInferredConsultClaims(root, taskId, action, skip = /* @__PURE__ */ new Set()) {
  const plan = taskDb(root, (db) => {
    readTask(db, root, taskId);
    const consults = db.prepare("SELECT record_id, after_rowid AS after, at FROM report_consults WHERE task_id = ? AND claim_event_id IS NULL ORDER BY rowid").all(taskId);
    const latest = /* @__PURE__ */ new Map();
    for (const c of consults) {
      const cur = latest.get(c.record_id);
      if (!cur || c.after >= cur.after) latest.set(c.record_id, c);
    }
    const sources = db.prepare("SELECT record_id, after_rowid AS after, source FROM report_consult_sources WHERE task_id = ?").all(taskId);
    const viaCheckOnly = (c) => {
      const mine = sources.filter((x) => x.record_id === c.record_id && x.after === c.after);
      return mine.length > 0 && mine.every((x) => x.source === "hunch_check_constraints");
    };
    const deliveries = db.prepare("SELECT rowid AS seq, at, event_id, body FROM report_events WHERE task_id = ? AND kind = 'delivery' ORDER BY rowid").all(taskId);
    const out = [];
    for (const c of latest.values()) {
      if (skip.has(c.record_id)) continue;
      for (let i = deliveries.length - 1; i >= 0; i--) {
        if (deliveries[i].seq > c.after || deliveries[i].at > c.at) continue;
        const hit = JSON.parse(deliveries[i].body).records.find((r) => r.record_id === c.record_id);
        if (hit) {
          out.push(ReportClaimSchema.parse({ occurrence_id: deliveries[i].event_id, record_id: c.record_id, content_hash: hit.content_hash, action: action === INFERRED_CONSULT_ACTION && viaCheckOnly(c) ? INFERRED_CHECK_CONSULT_ACTION : action }));
          break;
        }
      }
    }
    return out;
  }, true);
  const done = [];
  for (const claim of plan) {
    taskDb(root, (db) => transaction(db, () => {
      const id = insertEvent(db, root, taskId, "claim", claim, `hev_${reportHash({ taskId, claim, by: "host-consult" }).slice(7, 31)}`);
      db.prepare("UPDATE report_consults SET claim_event_id = ? WHERE task_id = ? AND record_id = ?").run(id, taskId, claim.record_id);
    }), true);
    done.push(claim.record_id);
  }
  return done;
}
function inferConsultedClaims(root, id) {
  try {
    recordInferredConsultClaims(root, id, INFERRED_CONSULT_ACTION, new Set(readTaskReport(root, id).claims.map((c) => c.record_id)));
  } catch {
  }
}
function recordReportConformance(root, taskId, conformance) {
  const value = ReportConformanceSchema.parse(conformance);
  const report = readTaskReport(root, taskId);
  if (!report.deliveries.some((d) => d.records.some((r) => r.kind === value.kind && r.record_id === value.record_id && r.content_hash === value.content_hash))) throw new Error("rule evaluation does not name a record revision delivered in this task");
  return appendEvent(root, taskId, "conformance", value);
}
function isBusyError(error) {
  const code = error.errcode;
  if (typeof code === "number") return (code & 255) === 5 || (code & 255) === 6;
  return /database is locked/i.test(error?.message ?? "");
}
function recordReportCheck(root, taskId, check) {
  const value = ReportCheckSchema.parse(check);
  if (!value.check_id) throw new Error("verification result requires a reserved check identity");
  const id = `hev_${reportHash({ taskId, check: value.check_id }).slice(7, 31)}`;
  for (let attempt = 1; ; attempt++) {
    try {
      return appendEvent(root, taskId, "check", value, id);
    } catch (error) {
      if (attempt >= 3 || !isBusyError(error)) throw error;
    }
  }
}
function recordObservedCheck(root, taskId, check, callId) {
  const value = ReportCheckSchema.parse({ ...check, source: "host-observed" });
  return appendEvent(root, taskId, "observed-check", value, callId ? `hev_${reportHash({ taskId, call: callId }).slice(7, 31)}` : void 0);
}
var CHECK_RESULT_GRACE_MS = 6e4;
var MAX_PENDING_CHECK_MS = 6 * 60 * 6e4;
function beginReportCheck(root, taskId, label, timeoutMs) {
  const timeout = Number.isInteger(timeoutMs) && timeoutMs > 0 ? { timeout_ms: timeoutMs } : {};
  return appendEvent(root, taskId, "check-start", { label: safeText(200).parse(label), ...timeout });
}
function finishReportTask(root, taskId, state = "completed", options = {}) {
  const by = options.by ?? "agent";
  return taskDb(root, (db) => transaction(db, () => {
    const task = readTask(db, root, taskId);
    if (task.state !== "open") {
      if (task.closed_by === "host" && by === "agent") {
        const confirmed = TaskSchema.parse({ ...task, state, finished_at: task.state === state ? task.finished_at : (/* @__PURE__ */ new Date()).toISOString(), closed_by: "agent" });
        db.prepare("UPDATE report_tasks SET body = ? WHERE task_id = ?").run(JSON.stringify(confirmed), taskId);
        return confirmed;
      }
      if (task.state !== state) throw new Error("task already closed with a different outcome");
      return task;
    }
    if (state === "completed") {
      if (pendingChecks(db, taskId) > 0) throw new Error("verification is still running or was interrupted; wait for its result or close the task as interrupted");
    }
    const finished = TaskSchema.parse({ ...task, state, finished_at: (/* @__PURE__ */ new Date()).toISOString(), closed_by: by });
    db.prepare("UPDATE report_tasks SET body = ? WHERE task_id = ?").run(JSON.stringify(finished), taskId);
    return finished;
  }), by === "agent");
}
function isEmptyTaskReport(report) {
  return !report.deliveries.some((d) => d.target !== PROMPT_DELIVERY_TARGET) && !report.claims.length && !report.checks.length && !report.conformance.length && !report.saves.length && !report.refusals.length;
}
function summarizeTaskReport(root, taskId, currentSnapshot = null) {
  const html = join(root, ".hunch-cache", "reports", `${taskId}.html`);
  try {
    const report = readTaskReport(root, taskId, currentSnapshot);
    const last = report.checks.at(-1);
    const standing = new Map(report.conformance.map((r) => [`${r.kind}:${r.record_id}:${r.content_hash}`, r]));
    return {
      task: report.task,
      deliveries: groundingDeliveries(report.deliveries).length,
      lessons: new Set(groundingDeliveries(report.deliveries).flatMap((d) => d.records).map((r) => `${r.kind}:${r.record_id}`)).size,
      claims: report.claims.filter((c) => !isInferredConsultClaim(c)).length,
      saves: report.saves.length,
      refusals: report.refusals.length,
      check: last ? { label: last.label, state: last.cancelled ? "cancelled" : last.timed_out ? "timed out" : last.exit_code === 0 ? "passed" : "failed", current: last.current } : null,
      violated: [...standing.values()].some((r) => r.outcome === "violated"),
      coverage: report.coverage,
      empty: isEmptyTaskReport(report),
      report_html: existsSync(html) ? html : null,
      error: null
    };
  } catch (e) {
    return taskDb(root, (db) => {
      const row = db.prepare("SELECT body FROM report_tasks WHERE task_id = ?").get(taskId);
      if (!row) throw e;
      return { task: TaskSchema.parse(JSON.parse(row.body)), deliveries: 0, lessons: 0, claims: 0, saves: 0, refusals: 0, check: null, violated: false, coverage: "no-delivery-observed", empty: true, report_html: existsSync(html) ? html : null, error: e.message };
    });
  }
}
function listTaskSummaries(root, limit = 30, currentSnapshot = null) {
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return [];
  return listReportTasks(root).slice(0, Math.max(1, Math.min(limit, 30))).map((task) => summarizeTaskReport(root, task.task_id, currentSnapshot));
}
function renderTaskStatusLine(summary) {
  if (!summary || summary.empty) return "";
  const parts = [`Hunch`];
  parts.push(summary.lessons ? `${summary.lessons} lesson${summary.lessons === 1 ? "" : "s"} recalled` : summary.deliveries ? "memory delivered" : "no delivery");
  if (summary.violated) parts.push("rule violated");
  else if (summary.claims) parts.push(`${summary.claims} applied`);
  if (summary.saves) parts.push(`${summary.saves} saved`);
  if (summary.refusals) parts.push("edit denied");
  if (summary.check) parts.push(`${summary.check.label}: ${summary.check.state}${summary.check.current ? "" : " (source changed)"}`);
  else parts.push("no check recorded");
  return parts.join(" \xB7 ");
}
function taskReportStats(root, days = 7) {
  const since = new Date(Date.now() - Math.max(1, days) * 864e5).toISOString();
  const empty = { since, tasks: 0, completed: 0, with_delivery: 0, with_check: 0, with_claim: 0, with_inferred: 0, with_save: 0, with_refusal: 0, empty: 0, delivery_rate: null };
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return empty;
  return taskDb(root, (db) => {
    const tasks = db.prepare("SELECT body FROM report_tasks WHERE scope IN (?, ?, ?) AND json_extract(body, '$.started_at') >= ?").all(...scopePair(root), since).map((r) => TaskSchema.parse(JSON.parse(r.body)));
    if (!tasks.length) return empty;
    const kinds = (taskId) => new Set(db.prepare(`SELECT DISTINCT kind FROM report_events WHERE task_id = ? AND NOT (kind = 'delivery' AND COALESCE(json_extract(body, '$.target'), '') = '${PROMPT_DELIVERY_TARGET}')`).all(taskId).map((r) => r.kind));
    const hasAgentClaim = (taskId) => db.prepare("SELECT 1 FROM report_events WHERE task_id = ? AND kind = 'claim' AND event_id NOT IN (SELECT claim_event_id FROM report_consults WHERE claim_event_id IS NOT NULL) LIMIT 1").get(taskId) !== void 0;
    const stats = { ...empty, tasks: tasks.length };
    for (const task of tasks) {
      const k = kinds(task.task_id);
      if (task.state === "completed") stats.completed++;
      if (k.has("delivery")) stats.with_delivery++;
      if (k.has("check") || k.has("check-start")) stats.with_check++;
      if (k.has("claim") && hasAgentClaim(task.task_id)) stats.with_claim++;
      if (db.prepare("SELECT 1 FROM report_inferred_applications WHERE task_id = ? LIMIT 1").get(task.task_id)) stats.with_inferred++;
      if (k.has("save")) stats.with_save++;
      if (k.has("refusal")) stats.with_refusal++;
      if (!k.size) stats.empty++;
    }
    stats.delivery_rate = stats.with_delivery / stats.tasks;
    return stats;
  });
}
function listReportTasks(root) {
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return [];
  return taskDb(root, (db) => db.prepare("SELECT body FROM report_tasks WHERE scope IN (?, ?, ?) ORDER BY rowid DESC LIMIT 30").all(...scopePair(root)).map((r) => TaskSchema.parse(JSON.parse(r.body))));
}
function reportActivity(root) {
  if (!existsSync(join(root, ".hunch-cache", "served.db"))) return "Task reporting: no task activity observed yet. Reconnect the agent after updating; inspect with `hunch report`.";
  try {
    return taskDb(root, (db) => {
      const row = db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN json_extract(body, '$.state') = 'completed' THEN 1 ELSE 0 END) AS completed FROM report_tasks WHERE scope IN (?, ?, ?)`).get(...scopePair(root));
      const { deliveries } = db.prepare(`SELECT COUNT(*) AS deliveries FROM report_events WHERE kind = 'delivery' AND COALESCE(json_extract(body, '$.target'), '') <> '${PROMPT_DELIVERY_TARGET}' AND task_id IN (SELECT task_id FROM report_tasks WHERE scope IN (?, ?, ?))`).get(...scopePair(root));
      return `Task reporting: ${row.total} observed task(s), ${row.completed ?? 0} completed report(s), ${deliveries} linked context delivery(s). Activity alone does not prove contribution; inspect with \`hunch report\`.`;
    });
  } catch {
    return "Task reporting: observation ledger unavailable; activity and contribution are unverified.";
  }
}
function forgetReportTask(root, taskId) {
  taskDb(root, (db) => transaction(db, () => {
    const task = readTask(db, root, taskId);
    if (task.state === "open") throw new Error("close the task before deleting its report history");
    const file = assertReportPath(root, ".hunch-cache", "reports", `${task.task_id}.html`);
    rmSync(file, { force: true });
    rmSync(assertReportPath(root, ".hunch-cache", "reports", `${task.task_id}.public.html`), { force: true });
    db.prepare("DELETE FROM report_record_links WHERE event_id IN (SELECT event_id FROM report_events WHERE task_id = ?)").run(taskId);
    db.prepare("DELETE FROM report_events WHERE task_id = ?").run(taskId);
    db.prepare("DELETE FROM report_consults WHERE task_id = ?").run(taskId);
    db.prepare("DELETE FROM report_consult_sources WHERE task_id = ?").run(taskId);
    db.prepare("DELETE FROM report_inferred_applications WHERE task_id = ?").run(taskId);
    db.prepare("DELETE FROM report_tasks WHERE task_id = ?").run(taskId);
    db.exec("UPDATE report_history_progress SET through_rowid = 0 WHERE id = 1");
  }));
}
function pruneReportHistory(root, olderThanDays = 90) {
  if (!Number.isInteger(olderThanDays) || olderThanDays < 1 || olderThanDays > 3650) throw new Error("retention must be 1\u20133650 days");
  const cutoff = new Date(Date.now() - olderThanDays * 864e5).toISOString();
  return taskDb(root, (db) => transaction(db, () => {
    const expired = db.prepare(`SELECT task_id FROM report_tasks
      WHERE scope IN (?, ?, ?) AND ((json_extract(body, '$.state') != 'open' AND json_extract(body, '$.finished_at') < ?)
        OR (json_extract(body, '$.state') = 'open' AND json_extract(body, '$.started_at') < ?)) LIMIT 1000`).all(...scopePair(root), cutoff, cutoff);
    for (const task of expired) {
      TaskIdSchema.parse(task.task_id);
      rmSync(assertReportPath(root, ".hunch-cache", "reports", `${task.task_id}.html`), { force: true });
      rmSync(assertReportPath(root, ".hunch-cache", "reports", `${task.task_id}.public.html`), { force: true });
      db.prepare("DELETE FROM report_record_links WHERE event_id IN (SELECT event_id FROM report_events WHERE task_id = ?)").run(task.task_id);
      db.prepare("DELETE FROM report_events WHERE task_id = ?").run(task.task_id);
      db.prepare("DELETE FROM report_consults WHERE task_id = ?").run(task.task_id);
      db.prepare("DELETE FROM report_consult_sources WHERE task_id = ?").run(task.task_id);
      db.prepare("DELETE FROM report_inferred_applications WHERE task_id = ?").run(task.task_id);
      db.prepare("DELETE FROM report_tasks WHERE task_id = ?").run(task.task_id);
    }
    if (expired.length) db.exec("UPDATE report_history_progress SET through_rowid = 0 WHERE id = 1");
    return expired.length;
  }));
}
function reportPresentation(root) {
  try {
    const mode = JSON.parse(readFileSync(join(root, ".hunch", "local.json"), "utf8")).reportPresentation;
    return mode === false ? "off" : mode === "full" ? "full" : "on";
  } catch {
    return "on";
  }
}
var reportPresentationEnabled = (root) => reportPresentation(root) !== "off";
function readTaskReport(root, taskId, currentSnapshot = null) {
  const snapshotAt = (dir) => typeof currentSnapshot === "function" ? currentSnapshot(dir) : dir === void 0 ? currentSnapshot : null;
  const { task, events, hostClaims, inferred } = taskDb(root, (db) => transaction(db, () => {
    const task2 = readTask(db, root, taskId);
    const { bytes } = db.prepare("SELECT COALESCE(SUM(length(CAST(body AS BLOB))), 0) AS bytes FROM report_events WHERE task_id = ?").get(taskId);
    if (bytes > MAX_TASK_BYTES) throw new Error("report exceeds the bounded evidence byte limit");
    const events2 = db.prepare("SELECT event_id, kind, at, body, content_hash FROM report_events WHERE task_id = ? ORDER BY rowid LIMIT ?").all(taskId, MAX_EVENTS + 1);
    if (events2.length > MAX_EVENTS) throw new Error("report exceeds the bounded observation limit");
    if (events2.reduce((sum, event) => sum + Buffer.byteLength(event.body), 0) > MAX_TASK_BYTES) throw new Error("report exceeds the bounded evidence byte limit");
    const hostClaims2 = new Set(db.prepare("SELECT c.claim_event_id AS id FROM report_consults c JOIN report_events e ON e.event_id = c.claim_event_id WHERE e.task_id = ?").all(taskId).map((r) => r.id));
    const inferred2 = db.prepare("SELECT record_id, signal, at FROM report_inferred_applications WHERE task_id = ? ORDER BY rowid").all(taskId).filter((r) => r.signal === "edit" || r.signal === "cited").map((r) => ({ event_id: `inferred:${r.record_id}`, at: r.at, record_id: r.record_id, signal: r.signal }));
    return { task: task2, events: events2, hostClaims: hostClaims2, inferred: inferred2 };
  }, true));
  const deliveries = [], claims = [], checks = [], refusals = [], saves = [], conformance = [];
  for (const event of events) {
    const value = JSON.parse(event.body);
    if (reportHash(value) !== event.content_hash) throw new Error("report evidence hash mismatch");
    if (event.kind === "delivery") {
      assertDeliveryEnvelope(value.envelope);
      deliveries.push({ occurrence_id: event.event_id, at: event.at, receipt_id: value.envelope.receipt_id, envelope_hash: reportHash(value.envelope), envelope: value.envelope, records: external_exports.array(ReportRecordSchema).parse(value.records), target: typeof value.target === "string" ? value.target : null });
    } else if (event.kind === "claim") claims.push({ ...ReportClaimSchema.parse(value), at: event.at, attribution: hostClaims.has(event.event_id) ? "host-inferred" : "agent-reported", supported_by: null });
    else if (event.kind === "conformance") {
      const rule = ReportConformanceSchema.parse(value);
      conformance.push({ ...rule, event_id: event.event_id, at: event.at, current: snapshotAt() !== null && rule.snapshot === snapshotAt() });
    } else if (event.kind === "save") saves.push({ ...ReportSaveSchema.parse(value), event_id: event.event_id, at: event.at, durability: "local", proofs: [] });
    else if (event.kind === "durability") {
      const proof = ReportDurabilitySchema.parse(value);
      const save = saves.find((s) => s.event_id === proof.save_id && s.record.content_hash === proof.record_hash);
      if (!save) throw new Error("durability proof does not match retained save");
      save.proofs.push({ ...proof, at: event.at });
      if (save.durability !== "pushed") save.durability = proof.durability;
    } else if (event.kind === "refusal") refusals.push({ ...ReportRefusalSchema.parse(value), event_id: event.event_id, at: event.at });
    else if (event.kind === "check" || event.kind === "observed-check") {
      const check = ReportCheckSchema.parse(value);
      const now = snapshotAt(check.work_root);
      checks.push({ ...check, at: event.at, current: now !== null && check.before_snapshot === now && check.after_snapshot === now });
    }
  }
  const standing = /* @__PURE__ */ new Map();
  for (const rule of conformance) standing.set(`${rule.kind}:${rule.record_id}:${rule.content_hash}`, rule);
  const supported = [...standing.values()].filter((rule) => rule.outcome === "satisfied" && rule.current);
  for (const claim of claims) {
    const rule = supported.find((r) => r.record_id === claim.record_id && r.content_hash === claim.content_hash);
    claim.supported_by = rule?.event_id ?? null;
  }
  const grounding = deliveries.filter((d) => d.target !== PROMPT_DELIVERY_TARGET);
  const delivered = grounding.reduce((n, d) => n + d.envelope.delivered.length, 0);
  const agentClaims = claims.filter((c) => c.attribution === "agent-reported");
  const unknowns = [];
  if (!grounding.length) unknowns.push("No task-linked context delivery was observed. This does not establish that the agent did not use Hunch.");
  if (grounding.some((d) => d.records.length !== d.envelope.delivered.length)) unknowns.push("Some delivered records lack an exact retained snapshot.");
  if (grounding.some((d) => d.envelope.abstention.active)) unknowns.push("Some memory was withheld because relevance or confidence was insufficient.");
  if (!agentClaims.length && delivered && !supported.length) unknowns.push("Memory was delivered; its contribution to the result is unverified.");
  if (agentClaims.some((c) => !c.supported_by)) unknowns.push("An agent-reported application has no current, satisfied rule evaluation supporting it.");
  if ([...standing.values()].some((r) => r.outcome === "violated")) unknowns.push("The changed files violate a delivered lesson's declared rule.");
  if ([...standing.values()].some((r) => r.outcome === "satisfied" && !r.current)) unknowns.push("A delivered rule was satisfied when evaluated, but source has changed since; re-run the evaluation.");
  if ([...standing.values()].some((r) => r.outcome === "not-exercised")) unknowns.push("Some delivered rules were not exercised: no changed file falls in their scope.");
  if ([...standing.values()].some((r) => r.outcome === "unavailable")) unknowns.push("Some delivered lessons declare no machine-checkable rule or could not be evaluated; their application is agent-reported at best.");
  if (saves.some((s) => s.durability === "local")) unknowns.push("Some saved revisions have no exact Git commit or push proof; they were observed written locally.");
  if (refusals.length) unknowns.push("A denial response was emitted. Whether the host honored it, or a bug was prevented, is not established.");
  if (!checks.length) unknowns.push("No independent command verification was recorded for this task.");
  if (events.filter((e) => e.kind === "check-start").length > checks.filter((c) => c.check_id).length) unknowns.push("A verification command is still running or its result was not retained.");
  if (task.state === "open") unknowns.push("Task is still open; completion has not been observed.");
  if (task.state === "interrupted") unknowns.push("Task was interrupted; no successful completion is implied.");
  const unsigned = { schema: TASK_REPORT_SCHEMA, task, deliveries, claims, checks, conformance, refusals, saves, coverage: !grounding.length ? "no-delivery-observed" : !delivered ? "no-relevant-memory" : "delivered", unknowns };
  return { ...unsigned, inferred_applications: inferred, content_hash: reportHash(unsigned) };
}

// src/core/taskRankingMode.ts
var RANK_EVAL_CACHE_SCHEMA = "hunch.task-rank-eval-cache/1";
var KILL_MIN_TASKS = 200;
function cachePath(root) {
  return join2(root, ".hunch-cache", "task-rank-eval.json");
}
function readRankEvalCache(root) {
  try {
    const parsed = JSON.parse(readFileSync2(cachePath(root), "utf8"));
    return parsed && parsed.schema === RANK_EVAL_CACHE_SCHEMA && parsed.report ? parsed : null;
  } catch {
    return null;
  }
}
function corpusHash(store) {
  const records = store.recs("tasks");
  const ids = records.map((r) => `${r.id}:${r.report_hash}`).sort();
  return { hash: reportHash(ids), count: records.length };
}
function refreshRankEval(root, store, options = {}) {
  try {
    const { hash, count } = corpusHash(store);
    const cached = readRankEvalCache(root);
    if (!options.force && cached && cached.corpus_hash === hash) return cached;
    const report = evaluateTaskRanking(store.recs("tasks"));
    const next = { schema: RANK_EVAL_CACHE_SCHEMA, computed_at: (options.now ?? (() => (/* @__PURE__ */ new Date()).toISOString()))(), records: count, corpus_hash: hash, report };
    try {
      const dir = join2(root, ".hunch-cache");
      if (!existsSync2(dir)) return next;
      writeFileAtomic(cachePath(root), JSON.stringify(next, null, 2));
    } catch {
    }
    return next;
  } catch {
    return readRankEvalCache(root);
  }
}
function modeFromReport(report) {
  if (!report) return { mode: "ranked", reason: "no evaluation yet" };
  if (report.verdict === "baseline-better" && report.tasks >= KILL_MIN_TASKS) {
    return { mode: "latest", reason: `ranked selection lost to latest3 on ${report.split.evaluated} cases (Hit@5 ${pct(report.rankers[0]?.hit5)} vs ${pct(report.rankers[1]?.hit5)}, CI [${pts(report.delta_hit5.ci95[0])}, ${pts(report.delta_hit5.ci95[1])}])` };
  }
  return { mode: "ranked", reason: report.verdict === "ranked-better" ? "ranked selection beats latest3" : report.verdict === "baseline-better" ? `latest3 ahead but only ${report.tasks} of ${KILL_MIN_TASKS} task records; not yet decisive` : `evaluation ${report.verdict} (${report.split.evaluated} cases)` };
}
function resolveTaskRankingMode(root, store) {
  let override;
  try {
    override = JSON.parse(readFileSync2(join2(root, ".hunch", "local.json"), "utf8")).taskRanking;
  } catch {
  }
  const cache = refreshRankEval(root, store);
  if (override === "ranked" || override === "latest") return { mode: override, reason: `pinned by .hunch/local.json taskRanking`, source: "override", cache };
  const { mode, reason } = modeFromReport(cache?.report);
  return { mode, reason, source: "auto", cache };
}
function pct(x) {
  return x === void 0 ? "\u2013" : `${Math.round(x * 100)}%`;
}
function pts(x) {
  return `${x >= 0 ? "+" : ""}${Math.round(x * 100)}`;
}
function rankingStatusLine(resolved) {
  const r = resolved.cache?.report;
  if (!r) return `task ranking: ${resolved.mode} \xB7 no evaluation yet (no finished task records)`;
  const ranked = r.rankers.find((x) => x.name === "ranked"), base = r.rankers.find((x) => x.name === "latest3");
  return `task ranking: ${resolved.mode}${resolved.source === "override" ? " (pinned)" : ""} \xB7 Hit@5 ranked ${pct(ranked?.hit5)} vs latest3 ${pct(base?.hit5)}, CI [${pts(r.delta_hit5.ci95[0])}, ${pts(r.delta_hit5.ci95[1])}], n=${r.split.evaluated} of ${r.tasks} records \xB7 ${r.verdict}${r.tasks < KILL_MIN_TASKS ? ` \xB7 kill rule armed at ${KILL_MIN_TASKS} records` : ""}`;
}

export {
  selectLatestTasks,
  normalizePath,
  recordIdsOf,
  rankTaskRecords,
  selectTaskSlots,
  evaluateTaskRanking,
  renderRankEval,
  TaskIdSchema,
  reportHash,
  ReportRecordSchema,
  ReportClaimSchema,
  ReportCheckSchema,
  LessonReferenceSchema,
  aliasReportTask,
  resolveReportTask,
  reportTaskExists,
  readLessonHistory,
  startReportTask,
  continuationLinks,
  latestSessionTask,
  settleSessionTasks,
  ABANDONED_AFTER_MS,
  settleAbandonedTasks,
  savedInSession,
  sessionsOverlap,
  episodeTasks,
  PROMPT_DELIVERY_TARGET,
  isInferredConsultClaim,
  groundingDeliveries,
  unseenLessons,
  recordTaskDelivery,
  recordReportClaim,
  resolveBareClaim,
  recordReportSave,
  recordReportDurability,
  recordReportRefusal,
  recordInferredApplications,
  recordReportConsult,
  inferConsultedClaims,
  recordReportConformance,
  recordReportCheck,
  recordObservedCheck,
  beginReportCheck,
  finishReportTask,
  isEmptyTaskReport,
  summarizeTaskReport,
  listTaskSummaries,
  renderTaskStatusLine,
  taskReportStats,
  listReportTasks,
  reportActivity,
  forgetReportTask,
  pruneReportHistory,
  reportPresentation,
  reportPresentationEnabled,
  readTaskReport,
  RANK_EVAL_CACHE_SCHEMA,
  KILL_MIN_TASKS,
  readRankEvalCache,
  refreshRankEval,
  modeFromReport,
  resolveTaskRankingMode,
  rankingStatusLine
};
