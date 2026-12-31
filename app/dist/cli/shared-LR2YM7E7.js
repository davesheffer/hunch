import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  checkConformance
} from "./shared-EEA5UNME.js";
import {
  SETUP,
  observedCheck,
  program,
  resolveSpawnCommand,
  runnerKind,
  runsCheck,
  shellSegments,
  summaryResult
} from "./shared-ZWDJUACH.js";
import {
  flushCapture,
  publicBranchHold,
  reconcileHeldCaptures
} from "./shared-3JUSFTJH.js";
import {
  assertCompleteRepoScan,
  scanRepo
} from "./shared-GPIGIWGS.js";
import {
  injectionMode,
  sweep
} from "./shared-OWIFZUAA.js";
import {
  hookSwitch
} from "./shared-MP4WVL64.js";
import {
  JsonStore
} from "./shared-EVSZWU4K.js";
import {
  effectiveForbids
} from "./shared-OJKYAPVP.js";
import {
  ReportCheckSchema,
  ReportRecordSchema,
  beginReportCheck,
  episodeTasks,
  groundingDeliveries,
  isEmptyTaskReport,
  isInferredConsultClaim,
  normalizePath,
  readLessonHistory,
  readTaskReport,
  recordObservedCheck,
  recordReportCheck,
  recordReportConformance,
  refreshRankEval,
  reportHash,
  sessionsOverlap,
  summarizeTaskReport
} from "./shared-LDTYJRQR.js";
import {
  assertReportPath,
  canonicalReportRoot
} from "./shared-VDWQ7ZAE.js";
import {
  analyzeDiff,
  checkedOutBranch,
  commitAndPushHunch,
  foreignRepoEnv,
  gitHeadUnsettled,
  gitTouchedFiles,
  gitTrackedPaths,
  hunchDirChangedPaths,
  isGitRepo,
  readAutoCommitPolicy,
  readGate,
  taskRecordsShared
} from "./shared-IY3PERCQ.js";
import {
  ENTITY_KINDS,
  TaskRecordSchema,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  ChangeContent,
  strongestMatch
} from "./shared-6NCHS5IK.js";
import {
  hunchPaths,
  isDir,
  realpathNorm,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/core/taskReportEvidence.ts
import { createHash } from "node:crypto";
import { execFile, execFileSync, spawn } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
function snapshotDeliveredRecords(store, envelope) {
  const records = [];
  for (const item of envelope.delivered) {
    const record = store.allRecs(item.kind === "relationships" ? "edges" : item.kind).find((r) => r.id === item.record_id);
    if (!record) continue;
    const raw = record;
    const text = (...keys) => keys.map((k) => raw[k]).find((v) => typeof v === "string");
    const candidate = ReportRecordSchema.safeParse({
      record_id: item.record_id,
      kind: item.kind,
      content_hash: reportHash(record),
      title: (text("title", "statement", "name", "reason") ?? item.record_id).slice(0, 500),
      lesson: (text("decision", "statement", "description", "root_cause", "reason", "title", "name") ?? item.record_id).slice(0, 12e3),
      recorded_at: text("date", "created_at", "observed_at", "valid_from") ?? null
    });
    if (candidate.success) records.push(candidate.data);
  }
  return records;
}
function reportSourceSnapshot(root) {
  return snapshotWithEntries(root).snapshot;
}
var SNAPSHOT_LIMITATIONS = ["Git-ignored files, Hunch memory/cache, and external dependencies are outside this source snapshot."];
var SNAPSHOT_UNAVAILABLE = "A complete bounded source snapshot was unavailable; no current-change verification is claimed.";
function snapshotEntry(base, path) {
  const file = resolve(base, path);
  const rel = relative(base, file);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\")) throw new Error("source path escapes repository");
  let stat;
  try {
    stat = lstatSync(file);
  } catch (e) {
    if (e.code === "ENOENT") return { entry: [path, null, 0], size: 0 };
    throw e;
  }
  const parent = relative(base, realpathSync(dirname(file)));
  if (isAbsolute(parent) || parent === ".." || parent.startsWith("../") || parent.startsWith("..\\")) throw new Error("source parent escapes repository");
  if (stat.isSymbolicLink()) return { entry: [path, reportHash(readlinkSync(file)), 40960], size: 0 };
  if (!stat.isFile()) throw new Error("submodules or non-file sources require separate verification");
  if (stat.size > 8e6) throw new Error("source bytes exceed snapshot limit");
  const content = readFileSync(file);
  const after = lstatSync(file);
  if (stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs || stat.size !== after.size || content.length !== stat.size) throw new Error("source changed during snapshot");
  return { entry: [path, `sha256:${createHash("sha256").update(content).digest("hex")}`, stat.mode & 73], size: stat.size };
}
function snapshotOf(parts) {
  if (parts.sizes.reduce((a, b) => a + b, 0) > 64e6) throw new Error("source bytes exceed snapshot limit");
  return { hash: reportHash(parts.entries), limitations: SNAPSHOT_LIMITATIONS };
}
function snapshotWithEntries(root) {
  try {
    const base = canonicalReportRoot(root);
    const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
    for (const key of Object.keys(env)) if (key.startsWith("GIT_") && key !== "GIT_OPTIONAL_LOCKS") delete env[key];
    const paths = execFileSync("git", ["-C", base, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { env, timeout: 5e3, maxBuffer: 4e6 }).toString("utf8").split("\0").filter(Boolean);
    const sorted = [...new Set(paths)].sort();
    if (sorted.length > 2e4) throw new Error("source file count exceeds snapshot limit");
    const parts = { base, entries: [], sizes: [] };
    let bytes = 0;
    for (const path of sorted) {
      if (path.split("/").some((p) => p === ".hunch" || p === ".hunch-cache" || p === ".git")) continue;
      const { entry, size } = snapshotEntry(base, path);
      bytes += size;
      if (bytes > 64e6) throw new Error("source bytes exceed snapshot limit");
      parts.entries.push(entry);
      parts.sizes.push(size);
    }
    return { snapshot: snapshotOf(parts), parts };
  } catch {
    return { snapshot: { hash: null, limitations: [...SNAPSHOT_LIMITATIONS, SNAPSHOT_UNAVAILABLE] }, parts: null };
  }
}
var FLUSH_REWRITTEN_NAMES = /* @__PURE__ */ new Set(["claude.md", "agents.md", "copilot-instructions.md", "hunch.mdc", "hunch.md"]);
function rehashFlushRewrites(parts) {
  try {
    const next = { base: parts.base, entries: [...parts.entries], sizes: [...parts.sizes] };
    next.entries.forEach(([path], i) => {
      if (!FLUSH_REWRITTEN_NAMES.has(path.slice(path.lastIndexOf("/") + 1).toLowerCase())) return;
      const { entry, size } = snapshotEntry(parts.base, path);
      next.entries[i] = entry;
      next.sizes[i] = size;
    });
    return { parts: next, hash: snapshotOf(next).hash };
  } catch {
    return null;
  }
}
function currentSource(root) {
  return trackedSource(root);
}
function trackedSource(root) {
  const seen = /* @__PURE__ */ new Map();
  let rootParts = null;
  const resolver = ((dir = root) => {
    if (!seen.has(dir)) {
      const taken = snapshotWithEntries(dir);
      if (dir === root) rootParts = taken.parts;
      seen.set(dir, taken.snapshot.hash);
    }
    return seen.get(dir);
  });
  resolver.refresh = () => {
    const rehashed = seen.has(root) && rootParts ? rehashFlushRewrites(rootParts) : null;
    seen.clear();
    rootParts = null;
    if (!rehashed || rehashed.hash === null) return;
    rootParts = rehashed.parts;
    seen.set(root, rehashed.hash);
  };
  return resolver;
}
function runReportConformance(root, store, taskId) {
  const report = readTaskReport(root, taskId);
  if (report.task.state !== "open" && report.task.closed_by !== "host") throw new Error("cannot evaluate rules for a closed task");
  const delivered = [...new Map(groundingDeliveries(report.deliveries).flatMap((d) => d.records).filter((r) => r.kind === "constraints" || r.kind === "decisions").map((r) => [`${r.kind}:${r.record_id}:${r.content_hash}`, r])).values()];
  if (!delivered.length) return [];
  const before = reportSourceSnapshot(root).hash;
  const { files, gate } = readGate({ working: true }, root);
  const changed = new Set(files);
  const content = new ChangeContent(analyzeDiff(gate.diff).changes, gate.texts);
  const unread = new Set(gate.unreadFiles ?? []);
  let graph;
  const workingGraph = () => {
    if (graph !== void 0) return graph;
    try {
      const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
      assertCompleteRepoScan(scan);
      graph = { symbols: scan.symbols, edges: scan.edges };
    } catch {
      graph = null;
    }
    return graph;
  };
  const results = [];
  for (const record of delivered) {
    const base = { source: "local-rule-check", record_id: record.record_id, kind: record.kind, content_hash: record.content_hash, snapshot: null };
    const note = (rule, outcome, detail, scoped2 = []) => results.push({ ...base, rule, outcome, files: scoped2.slice(0, 64), detail: detail.slice(0, 1e3) });
    if (record.kind === "constraints") {
      const constraint = store.allRecs("constraints").find((c) => c.id === record.record_id);
      if (!constraint || reportHash(constraint) !== record.content_hash) {
        note("constraint-forbids", "unavailable", "The delivered record revision is no longer the stored revision; the rule of a different revision is not evaluated.");
        continue;
      }
      const forbids = effectiveForbids(constraint);
      if (!forbids) {
        note("constraint-forbids", "unavailable", "This constraint declares no forbids matcher; a scope-only rule cannot be verified deterministically.");
        continue;
      }
      const scoped2 = files.filter((f) => store.checkConstraints(f).some((c) => c.id === constraint.id));
      if (!scoped2.length) {
        note("constraint-forbids", "not-exercised", "No changed file falls in this constraint's scope.");
        continue;
      }
      if (gate.incomplete || scoped2.some((f) => unread.has(f))) {
        note("constraint-forbids", "unavailable", "The complete working diff could not be read; added lines were not fully inspected.", scoped2);
        continue;
      }
      const hits = content.judge(forbids, constraint.scope, scoped2).broken;
      const match = hits.length ? strongestMatch(hits) : null;
      if (match) note("constraint-forbids", "violated", `Added code trips the ${match.tier} rule: ${match.evidence.slice(0, 3).join("; ")}`, scoped2);
      else note("constraint-forbids", "satisfied", `Added lines in ${scoped2.length} scoped file(s) trip none of the forbidden ${[forbids.deps.length && "dependencies", forbids.symbols.length && "symbols", forbids.patterns.length && "patterns"].filter(Boolean).join("/")}.`, scoped2);
      continue;
    }
    const decision = store.allRecs("decisions").find((d) => d.id === record.record_id);
    if (!decision || reportHash(decision) !== record.content_hash) {
      note("decision-conformance", "unavailable", "The delivered record revision is no longer the stored revision; the predicates of a different revision are not evaluated.");
      continue;
    }
    if (!decision.conformance?.length) {
      note("decision-conformance", "unavailable", "This decision declares no conformance predicate; its intent cannot be verified deterministically.");
      continue;
    }
    const current = workingGraph();
    if (!current) {
      note("decision-conformance", "unavailable", "The working source graph could not be scanned completely; no predicate result is claimed.");
      continue;
    }
    const subjects = decision.conformance.map((p) => p.subject);
    const exercised = current.symbols.filter((s) => changed.has(s.file) && subjects.some((ref) => ref === s.id || ref === s.name || ref.includes(":") && s.name === ref.slice(ref.lastIndexOf(":") + 1) && (s.file === ref.slice(0, ref.lastIndexOf(":")) || s.file.endsWith("/" + ref.slice(0, ref.lastIndexOf(":"))))));
    if (!exercised.length) {
      note("decision-conformance", "not-exercised", "No predicate subject is defined in a changed file.");
      continue;
    }
    const verdicts = checkConformance(store, { graph: current }).filter((r) => r.decision === decision.id);
    if (!verdicts.length) {
      note("decision-conformance", "unavailable", "The decision is not in force; its predicates are not evaluated.");
      continue;
    }
    const scoped = [...new Set(exercised.map((s) => s.file))].sort();
    const failed = verdicts.filter((v) => !v.satisfied);
    if (failed.length) note("decision-conformance", "violated", failed.map((v) => v.detail).join("; "), scoped);
    else note("decision-conformance", "satisfied", verdicts.map((v) => v.detail).join("; "), scoped);
  }
  const after = reportSourceSnapshot(root).hash;
  const snapshot = before !== null && before === after ? before : null;
  return results.map((result) => {
    const value = { ...result, snapshot, ...snapshot === null ? { detail: `${result.detail} Source changed during evaluation, so this result is not bound to a current snapshot.`.slice(0, 1e3) } : {} };
    recordReportConformance(root, taskId, value);
    return value;
  });
}
function observeHostCheck(root, workRoot, taskId, command, outcome, callId) {
  const seen = observedCheck(command, outcome);
  if (!seen) return false;
  const source = reportSourceSnapshot(workRoot);
  const exit = /\bexit code (\d{1,3})\b/i.exec(outcome.output.slice(0, 200))?.[1];
  recordObservedCheck(root, taskId, {
    label: seen.command,
    command: [seen.command],
    exit_code: seen.passed ? 0 : seen.basis === "exit-status" && exit ? Number(exit) : null,
    output_hash: reportHash(outcome.output),
    before_snapshot: source.hash,
    after_snapshot: source.hash,
    snapshot_limitations: [...source.limitations, seen.basis === "summary" ? "Run by the agent; the result comes from the test summary, because the shell hid the exit status." : "Run by the agent; the host reported the result and the source was read after the command."],
    timed_out: false,
    ...workRoot !== root ? { work_root: workRoot } : {},
    source: "host-observed"
  }, callId);
  return true;
}
var DEFAULT_CHECK_TIMEOUT_MS = 8 * 6e4;
var MAX_CHECK_TIMEOUT_MS = 6 * 60 * 6e4;
var EXIT_DRAIN_MS = 500;
async function runReportCheck(root, taskId, command, label, timeoutMs = DEFAULT_CHECK_TIMEOUT_MS, options = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_CHECK_TIMEOUT_MS) throw new Error(`verification timeout must be between 1 and ${MAX_CHECK_TIMEOUT_MS} ms`);
  options.signal?.throwIfAborted();
  const task = readTaskReport(root, taskId).task;
  if (task.state !== "open" && task.closed_by !== "host") throw new Error("cannot verify a closed task");
  const workRoot = options.workRoot ?? root;
  const before = reportSourceSnapshot(workRoot);
  ReportCheckSchema.parse({ label, command, exit_code: null, output_hash: reportHash(""), before_snapshot: before.hash, after_snapshot: null, snapshot_limitations: before.limitations, timed_out: false, source: "local-command-runner" });
  const checkId = beginReportCheck(root, taskId, label, timeoutMs);
  const result = await new Promise((resolveResult) => {
    const stdout = createHash("sha256"), stderr = createHash("sha256");
    const launchFailure = (error) => {
      const text = error instanceof Error ? error.message : String(error);
      return Buffer.from(`hunch: could not start ${JSON.stringify(command[0])}: ${text}
`);
    };
    const started = (() => {
      try {
        const resolved = resolveSpawnCommand(command);
        return spawn(resolved.file, resolved.args, { cwd: workRoot, shell: false, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32", windowsVerbatimArguments: resolved.windowsVerbatimArguments === true });
      } catch (error) {
        return launchFailure(error);
      }
    })();
    if (Buffer.isBuffer(started)) {
      stderr.update(started);
      options.onStderr?.(started);
      resolveResult({ code: null, timedOut: false, cancelled: false, hash: reportHash({ stdout: stdout.digest("hex"), stderr: stderr.digest("hex") }) });
      return;
    }
    const child = started;
    let timedOut = false, cancelled = false, settled = false;
    let cleanupTimer, drainTimer;
    const settle = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      if (drainTimer) clearTimeout(drainTimer);
      child.stdout.destroy();
      child.stderr.destroy();
      resolveResult({ code: timedOut || cancelled ? null : code, timedOut, cancelled, hash: reportHash({ stdout: stdout.digest("hex"), stderr: stderr.digest("hex") }) });
    };
    const stopTree = () => {
      if (settled || cleanupTimer) return;
      if (child.pid) {
        if (process.platform === "win32") execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { timeout: 1e3, windowsHide: true }, () => {
        });
        else {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            child.kill("SIGKILL");
          }
        }
      }
      cleanupTimer = setTimeout(() => settle(null), 1200);
    };
    const cancel = () => {
      cancelled = true;
      stopTree();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stopTree();
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      if (!settled) {
        stdout.update(chunk);
        options.onStdout?.(chunk);
      }
    });
    child.stderr.on("data", (chunk) => {
      if (!settled) {
        stderr.update(chunk);
        options.onStderr?.(chunk);
      }
    });
    child.once("error", (error) => {
      const message = launchFailure(error);
      if (!settled) {
        stderr.update(message);
        options.onStderr?.(message);
      }
      settle(null);
    });
    child.once("exit", (code) => {
      if (settled) return;
      if (code !== null && !timedOut) clearTimeout(timer);
      drainTimer = setTimeout(() => settle(code), EXIT_DRAIN_MS);
    });
    child.once("close", (code) => settle(code));
    options.signal?.addEventListener("abort", cancel, { once: true });
    if (options.signal?.aborted) cancel();
  });
  const after = reportSourceSnapshot(workRoot);
  const check = {
    check_id: checkId,
    label,
    command,
    exit_code: result.code,
    output_hash: result.hash,
    before_snapshot: before.hash,
    after_snapshot: after.hash,
    snapshot_limitations: [.../* @__PURE__ */ new Set([...before.limitations, ...after.limitations])],
    timed_out: result.timedOut,
    cancelled: result.cancelled,
    ...workRoot !== root ? { work_root: workRoot } : {},
    source: "local-command-runner"
  };
  recordReportCheck(root, taskId, check);
  return check;
}

// src/core/taskReportRender.ts
import { mkdirSync } from "node:fs";

// src/core/taskReportPublic.ts
function publicTaskReport(root, taskId) {
  const report = readTaskReport(root, taskId, currentSource(root));
  const publicStore = new JsonStore(hunchPaths(root));
  const records = /* @__PURE__ */ new Map();
  const deliveries = [];
  for (const delivery of groundingDeliveries(report.deliveries)) {
    for (const snapshot of delivery.records) {
      const item = delivery.envelope.delivered.find((r) => r.record_id === snapshot.record_id && r.kind === snapshot.kind);
      if (!item) continue;
      const record = publicStore.loadAll(item.kind === "relationships" ? "edges" : item.kind).find((r) => r.id === item.record_id);
      if (!record || reportHash(record) !== snapshot.content_hash) continue;
      const raw = record;
      const text = (...keys) => keys.map((k) => raw[k]).find((v) => typeof v === "string");
      const safe = {
        record_id: record.id,
        kind: item.kind,
        content_hash: snapshot.content_hash,
        title: (text("title", "statement", "name", "reason") ?? record.id).slice(0, 500),
        lesson: (text("decision", "statement", "description", "root_cause", "reason", "title", "name") ?? record.id).slice(0, 12e3),
        recorded_at: text("date", "created_at", "observed_at", "valid_from") ?? null
      };
      records.set(`${item.kind}:${record.id}:${snapshot.content_hash}`, safe);
      deliveries.push({ occurrence_id: delivery.occurrence_id, receipt_id: delivery.receipt_id, envelope_hash: delivery.envelope_hash, record_id: record.id, record_hash: snapshot.content_hash });
    }
  }
  const allowed = new Set(deliveries.map((d) => `${d.occurrence_id}:${d.record_id}:${d.record_hash}`));
  const applications = report.claims.filter((c) => allowed.has(`${c.occurrence_id}:${c.record_id}:${c.content_hash}`)).map((c) => ({ occurrence_id: c.occurrence_id, record_id: c.record_id, content_hash: c.content_hash, attribution: isInferredConsultClaim(c) ? "host-inferred" : "agent-reported", detail: "Action details withheld from public export." }));
  const unsigned = {
    schema: "hunch.public-task-report/1",
    title: "Hunch contribution \xB7 public evidence",
    state: report.task.state,
    records: [...records.values()],
    deliveries,
    applications,
    limitations: ["Only exact record revisions currently present in the public store are included.", "Task identity, task prose, private memory, command results and native delivery payloads are omitted. Receipt hashes identify local evidence; their full payloads are not published.", "Agent-reported application does not establish causal impact."]
  };
  return { ...unsigned, content_hash: reportHash(unsigned) };
}
function renderPublicTaskReportHtml(report) {
  const esc2 = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${esc2(report.title)}</title><style>body{margin:40px auto;padding:0 24px;max-width:850px;font:16px/1.6 system-ui,sans-serif;color:#193725;background:#f6f8f5}article{padding:24px;border:1px solid #b9cbbd;border-radius:12px;background:white;margin:18px 0}h1{font-size:36px}code{overflow-wrap:anywhere}pre{white-space:pre-wrap}summary{cursor:pointer;padding:8px 0}:focus-visible{outline:3px solid #276540}</style></head><body><h1>${esc2(report.title)}</h1><p>${report.records.length} public lesson(s) \xB7 ${esc2(report.state)}</p>${report.records.map((r) => `<article><h2>${esc2(r.title)}</h2><p>${esc2(r.lesson)}</p><p>${esc2(r.record_id)}</p><code>${esc2(r.content_hash)}</code><details><summary>Inspect public delivery references</summary><pre>${esc2(JSON.stringify(report.deliveries.filter((d) => d.record_id === r.record_id && d.record_hash === r.content_hash), null, 2))}</pre></details></article>`).join("")}<h2>Limits of this export</h2><ul>${report.limitations.map((l) => `<li>${esc2(l)}</li>`).join("")}</ul><p>${report.applications.filter((x) => x.attribution === "agent-reported").length} agent-reported application(s); action details withheld.</p><footer><code>${esc2(report.content_hash)}</code></footer></body></html>`;
}

// src/core/taskReportRender.ts
function writeTaskReportHtml(root, taskId, publicOnly = false) {
  const report = readTaskReport(root, taskId, currentSource(root));
  const directory = assertReportPath(root, ".hunch-cache", "reports");
  mkdirSync(directory, { recursive: true });
  const file = assertReportPath(root, ".hunch-cache", "reports", `${report.task.task_id}${publicOnly ? ".public" : ""}.html`);
  let histories = [];
  if (!publicOnly) {
    try {
      histories = historyRecords(report).slice(0, 3).map((record) => readLessonHistory(root, { kind: record.kind, record_id: record.record_id, content_hash: record.content_hash }, { limit: 8 }));
    } catch {
      histories = null;
    }
  }
  writeFileAtomic(file, publicOnly ? renderPublicTaskReportHtml(publicTaskReport(root, taskId)) : renderTaskReportHtml(report, void 0, histories));
  return file;
}
function plain(value) {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
}
var CARD_RECALLED_LIMIT = 8;
function uniqueRecords(report) {
  return [...new Map(groundingDeliveries(report.deliveries).flatMap((d) => d.records).map((r) => [`${r.kind}:${r.record_id}:${r.content_hash}`, r])).values()];
}
function historyRecords(report) {
  return [...new Map([...uniqueRecords(report), ...report.saves.map((s) => s.record)].map((r) => [`${r.kind}:${r.record_id}:${r.content_hash}`, r])).values()];
}
function ruleStanding(report) {
  return [...new Map(report.conformance.map((r) => [`${r.kind}:${r.record_id}:${r.content_hash}`, r])).values()];
}
function recordTitle(report, rule) {
  return uniqueRecords(report).find((r) => r.kind === rule.kind && r.record_id === rule.record_id && r.content_hash === rule.content_hash)?.title ?? rule.record_id;
}
function renderRecalledLine(fresh) {
  if (!fresh.length) return null;
  const rest = fresh.length - 1;
  return `Hunch recalled: ${plain(fresh[0].title)}${rest ? ` (+${rest} more lesson${rest === 1 ? "" : "s"})` : ""}`;
}
function unresolvedChecks(report) {
  return [...new Map(report.checks.map((c) => [JSON.stringify(c.command), c])).values()].filter((c) => c.cancelled || c.timed_out || c.exit_code !== 0);
}
function renderTaskReport(report) {
  const records = uniqueRecords(report);
  const lines = [`Hunch \xB7 ${plain(report.task.title)}`, `Task ${report.task.task_id} \xB7 ${report.task.state}`];
  if (!groundingDeliveries(report.deliveries).length) lines.push(report.deliveries.length ? "Shown only in the prompt list; no task-linked delivery observed." : "No task-linked delivery observed; connection/use is unverified.");
  else if (!records.length) lines.push(report.coverage === "no-relevant-memory" ? "No relevant memory returned for this task." : "Memory delivered; exact record snapshots unavailable.");
  else {
    const named = records.slice(0, CARD_RECALLED_LIMIT);
    lines.push(`Recalled  ${plain(named[0].title)}`);
    for (const record of named.slice(1)) lines.push(`          ${plain(record.title)}`);
    if (records.length > named.length) lines.push(`          ${records.length - named.length} more lesson(s) in the evidence view`);
  }
  const standing = ruleStanding(report);
  const violated = standing.find((r) => r.outcome === "violated");
  const held = standing.find((r) => r.outcome === "satisfied" && r.current);
  const agentClaims = report.claims.filter((c) => !isInferredConsultClaim(c));
  if (agentClaims.length) {
    const claim = agentClaims.find((c) => c.supported_by) ?? agentClaims[0];
    lines.push(`Applied   ${plain(claim.action)} \xB7 ${claim.supported_by ? "rule-supported" : "agent-reported"}`);
  } else if (held) lines.push(`Conformed ${plain(recordTitle(report, held))} \xB7 rule held on ${held.files.length} changed file(s)`);
  else if (records.length) lines.push("Impact    Memory delivered; contribution unverified.");
  if (report.inferred_applications?.length) {
    const edit = report.inferred_applications.filter((a) => a.signal === "edit").length, cited = report.inferred_applications.length - edit;
    lines.push(`Inferred  ${report.inferred_applications.length} lesson(s) \xB7 host-inferred, not agent-reported (${edit} by edit, ${cited} cited)`);
  }
  if (violated) lines.push(`Violated  ${plain(recordTitle(report, violated))} \xB7 rule broken on changed files`);
  if (report.saves.length) lines.push(`Saved     ${plain(report.saves[0].record.title)} \xB7 ${report.saves[0].durability}`);
  if (report.refusals.length) lines.push(`Guarded   Denial emitted \xB7 ${plain(report.refusals[0].record_id)}`);
  const check = report.checks.at(-1);
  if (check) {
    const state = check.cancelled ? "cancelled" : check.timed_out ? "timed out" : check.exit_code === 0 ? "passed" : "failed";
    lines.push(`Checked   ${plain(check.label)} \xB7 ${state}${check.current ? " \xB7 current source snapshot" : " \xB7 current source unverified"}`);
  } else lines.push("Checked   No independent command result recorded.");
  const failures = unresolvedChecks(report);
  if (failures.length) {
    const names = failures.slice(0, 3).map((c) => plain(c.label)).join("; ");
    lines.push(`Failures  ${failures.length} unresolved check(s): ${names}${failures.length > 3 ? "; more in the evidence view" : ""}`);
  }
  lines.push(`Evidence  hunch report ${report.task.task_id} --html`);
  return lines.join("\n");
}
function renderTaskNotice(report) {
  const parts = [];
  const named = (title, count) => `"${plain(title)}"${count > 1 ? ` and ${count - 1} more` : ""}`;
  const saved = [...new Map(report.saves.map((s) => [s.record.record_id, s])).values()];
  if (saved.length) parts.push(`saved ${named(saved[0].record.title, saved.length)}`);
  if (report.refusals.length) parts.push(`stopped ${report.refusals.length === 1 ? "an edit" : `${report.refusals.length} edits`} (${[...new Set(report.refusals.map((r) => plain(r.record_id)))].slice(0, 3).join(", ")})`);
  const broken = ruleStanding(report).filter((r) => r.outcome === "violated");
  if (broken.length) parts.push(`the changed files break ${named(recordTitle(report, broken[0]), broken.length)}`);
  const failed = unresolvedChecks(report);
  if (failed.length) parts.push(`still failing: ${failed.slice(0, 3).map((c) => plain(c.label)).join(", ")}`);
  return parts.length ? `Hunch: ${parts.join("; ")}. Details: hunch report ${report.task.task_id}` : null;
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function renderTaskReportHtml(report, generatedAt = (/* @__PURE__ */ new Date()).toISOString(), histories = []) {
  const records = uniqueRecords(report);
  const section = (title, body) => `<section><h2>${title}</h2>${body}</section>`;
  const empty = (message) => `<p class="muted">${esc(message)}</p>`;
  const grounded = groundingDeliveries(report.deliveries);
  const deliveries = grounded.map((d, index) => `<article id="delivery-${index}"><div class="eyebrow">DELIVERED \xB7 ${esc(d.at)}</div><h3>${d.records.length ? esc(d.records.map((r) => r.title).join(" \xB7 ")) : "No retained lesson snapshot"}</h3><p>${d.envelope.delivered.length} record(s) returned. ${d.envelope.abstention.active ? "Some memory withheld for insufficient relevance or confidence." : ""}</p><details><summary>Inspect exact delivery</summary><dl><dt>Receipt</dt><dd>${esc(d.receipt_id)}</dd><dt>Occurrence</dt><dd>${esc(d.occurrence_id)}</dd><dt>Envelope hash</dt><dd>${esc(d.envelope_hash)}</dd></dl><pre>${esc(d.envelope.text)}</pre></details></article>`).join("");
  const lessons = records.map((r) => `<article><div class="eyebrow">${esc(r.kind)} \xB7 ${esc(r.recorded_at ?? "creation date unavailable")}</div><h3>${esc(r.title)}</h3><p class="lesson">${esc(r.lesson)}</p><details><summary>Original record identity</summary><p>${esc(r.record_id)}</p><code>${esc(r.content_hash)}</code></details></article>`).join("");
  const claims = report.claims.filter((c) => !isInferredConsultClaim(c)).map((c) => {
    const index = grounded.findIndex((d) => d.occurrence_id === c.occurrence_id);
    return `<article><span class="badge">${c.supported_by ? "RULE-SUPPORTED \xB7 AGENT-REPORTED" : "AGENT-REPORTED"}</span><h3>${esc(c.action)}</h3><p>${c.supported_by ? `This is the agent's attribution. Hunch separately evaluated the lesson's declared rule against the changed files and it held on the current source (<a href="#rule-${esc(c.supported_by)}">open the rule evaluation</a>).` : "This is the agent's attribution. No current, satisfied rule evaluation supports it; verification below establishes only the recorded command result."}</p>${index >= 0 ? `<a href="#delivery-${index}">Open the lesson's delivery</a>` : ""}</article>`;
  }).join("");
  const consulted = report.claims.filter(isInferredConsultClaim).map((c) => {
    const index = grounded.findIndex((d) => d.occurrence_id === c.occurrence_id);
    return `<article><span class="badge">HOST-INFERRED</span><h3>${esc(uniqueRecords(report).find((r) => r.record_id === c.record_id && r.content_hash === c.content_hash)?.title ?? c.record_id)}</h3><p>The host saw the agent open this lesson (hunch_why) after it was delivered. This is an inference, not a reported or verified application.</p>${index >= 0 ? `<a href="#delivery-${index}">Open the lesson's delivery</a>` : ""}</article>`;
  }).join("");
  const rules = ruleStanding(report).map((r) => {
    const label = r.outcome === "satisfied" ? r.current ? "RULE HELD" : "RULE HELD \xB7 SOURCE CHANGED SINCE" : r.outcome === "violated" ? "RULE VIOLATED" : r.outcome === "not-exercised" ? "NOT EXERCISED" : "NO CHECKABLE RULE";
    return `<article id="rule-${esc(r.event_id)}"><span class="badge">${label}</span><h3>${esc(recordTitle(report, r))}</h3><p>${esc(r.detail)}</p>${r.files.length ? `<p class="muted">Changed files in scope: ${esc(r.files.join(", "))}</p>` : ""}<details><summary>Inspect rule evaluation</summary><dl><dt>Rule</dt><dd>${esc(r.rule)}</dd><dt>Evaluated</dt><dd>${esc(r.at)}</dd><dt>Record revision</dt><dd>${esc(r.content_hash)}</dd><dt>Source snapshot</dt><dd>${esc(r.snapshot ?? "unavailable")}</dd></dl><p>Hunch evaluated the lesson's own declared rule on the files this task changed. A held rule shows the change conforms to that lesson; it is not proof the agent read it.</p></details></article>`;
  }).join("");
  const checks = report.checks.map((c) => `<article><span class="badge">${c.cancelled ? "CANCELLED" : c.timed_out ? "TIMED OUT" : c.exit_code === 0 ? "COMMAND PASSED" : "COMMAND FAILED"}</span><h3>${esc(c.label)}</h3><p>${c.current ? "When this report was generated, source matched the snapshots observed before and after this command." : "At report generation, source verification was unavailable or the source had changed."}</p><pre>${esc(c.command.map((x) => JSON.stringify(x)).join(" "))}</pre><details><summary>Inspect verification evidence</summary><dl><dt>Observed</dt><dd>${esc(c.at)}</dd><dt>Exit code</dt><dd>${esc(c.exit_code ?? "unavailable")}</dd><dt>Output digest (raw output not retained)</dt><dd>${esc(c.output_hash)}</dd><dt>Before snapshot</dt><dd>${esc(c.before_snapshot ?? "unavailable")}</dd><dt>After snapshot</dt><dd>${esc(c.after_snapshot ?? "unavailable")}</dd></dl>${c.snapshot_limitations.map((x) => `<p>${esc(x)}</p>`).join("")}</details></article>`).join("");
  const saves = report.saves.map((s) => `<article><span class="badge">${esc(s.durability.toUpperCase())}</span><h3>${esc(s.record.title)}</h3><p>${esc(s.operation)} in ${esc(s.home)} memory. Exact saved revision: <code>${esc(s.record.content_hash)}</code>.</p><p>${s.durability === "local" ? "No exact commit or push proof is retained for this revision." : "Git proof applies to this revision at the observed time, not the current remote state."}</p><details><summary>Inspect save evidence</summary><p>${esc(s.event_id)} \xB7 ${esc(s.at)}</p>${s.proofs.map((p) => `<p>${esc(p.durability)} \xB7 ${esc(p.at)} \xB7 <code>${esc(p.commit)}</code>${p.publication ? ` \xB7 ${esc(p.publication.ref)} \xB7 ${esc(p.publication.basis)}` : ""}</p>`).join("")}</details></article>`).join("");
  const refusals = report.refusals.map((r) => `<article><span class="badge">DENIAL EMITTED</span><h3>${esc(r.record_id)}</h3><p>Hunch emitted a ${esc(r.kind)} denial for ${esc(r.target)}.</p><p>This does not establish that the host honored the denial or that a bug was prevented.</p><details><summary>Inspect gate evidence</summary><dl><dt>Observed</dt><dd>${esc(r.at)}</dd><dt>Event</dt><dd>${esc(r.event_id)}</dd><dt>Exact response reason digest</dt><dd>${esc(r.reason_hash)}</dd></dl></details></article>`).join("");
  const history = histories === null ? empty("Lesson history is unavailable. The task evidence above is retained.") : histories.map((h) => `<article><h3>${esc(h.entries[0]?.record.title ?? h.reference.record_id)}</h3><p>Save and delivery observations show where a lesson appeared; they do not prove use or additional impact.</p>${h.entries.map((e) => `<details><summary>${esc(e.task.title)} \xB7 ${esc(e.task.state)}</summary><p>${e.event === "save" ? "Saved" : "Delivered"} ${esc(e.at)}</p><p class="lesson">${esc(e.record.lesson)}</p><dl><dt>Exact revision</dt><dd>${esc(e.record.content_hash)}</dd><dt>Evidence reference</dt><dd>${esc(e.receipt_id ?? e.event_id)}</dd></dl><p>Inspect this task: <code>hunch report ${esc(e.task.task_id)} --html</code></p></details>`).join("")}${!h.index_complete ? empty("History indexing is incomplete. Refresh for additional retained evidence.") : ""}${h.truncated ? empty("Additional deliveries are available through the lesson history command.") : ""}</article>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Hunch \xB7 ${esc(report.task.title)}</title><style>
:root{color-scheme:light dark;--bg:#f4f7f4;--paper:#fff;--ink:#162e24;--muted:#53685b;--line:#d5e1d8;--accent:#276540}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 system-ui,sans-serif}main{max-width:920px;margin:auto;padding:48px 24px 80px}header{border-top:5px solid var(--accent);padding-top:24px;margin-bottom:40px}.eyebrow{font-size:12px;letter-spacing:.09em;color:var(--muted);font-weight:650}h1{font-size:clamp(28px,5vw,46px);line-height:1.15;letter-spacing:-.035em;margin:16px 0}h2{font-size:22px;margin:32px 0 12px}h3{font-size:18px;margin:12px 0 6px}p{margin:8px 0}article{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:22px;margin:12px 0}.muted,dt{color:var(--muted)}.badge{font-size:11px;letter-spacing:.06em;border:1px solid var(--line);border-radius:30px;padding:5px 10px}.lesson{white-space:pre-wrap}a{color:var(--accent);text-underline-offset:3px}a:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:5px}summary{cursor:pointer;font-weight:600;padding:8px 0}details{margin-top:16px}pre,code,dd,footer{overflow-wrap:anywhere;word-break:break-word}pre{white-space:pre-wrap;font:13px/1.6 ui-monospace,monospace;padding:14px;background:var(--bg);border-radius:8px}dd{margin:0 0 12px}footer{border-top:1px solid var(--line);margin-top:36px;padding-top:20px;font-size:12px;color:var(--muted)}@media(prefers-color-scheme:dark){:root{--bg:#101b16;--paper:#17271e;--ink:#e3eee6;--muted:#a7b9ac;--line:#365041;--accent:#9cdbb0}}@media print{details>*{display:block}body{background:white;color:black}article{break-inside:avoid}}
</style></head><body><main><header><div class="eyebrow">HUNCH \xB7 TASK EVIDENCE \xB7 LOCAL REPORT</div><h1>${esc(report.task.title)}</h1><p>${records.length ? "Project experience carried into this task." : "What Hunch could observe in this task."}</p><p class="muted">${esc(report.task.state)} \xB7 ${esc(report.task.started_at)} \xB7 ${esc(report.task.task_id)}</p></header>${section("1. What the project remembered", lessons || empty("No lesson snapshot is available for this task."))}${section("2. What reached the agent", deliveries || empty("No task-linked delivery was observed. This does not prove the agent was disconnected."))}${section("3. How the agent says it applied", claims || empty("Contribution is unverified. A context delivery alone does not establish use."))}${consulted ? section("Consulted (inferred by host)", consulted) : ""}${report.inferred_applications?.length ? section("Applied (inferred by host, not agent-reported)", report.inferred_applications.map((a) => `<article><span class="badge">HOST-INFERRED \xB7 ${a.signal === "edit" ? "EDIT" : "CITED"}</span><h3>${esc(uniqueRecords(report).find((r) => r.record_id === a.record_id)?.title ?? a.record_id)}</h3><p>${a.signal === "edit" ? "A file this lesson covers was edited after delivery." : "The final message names this lesson."} An inference from the transcript, not a reported or verified application.</p></article>`).join("")) : ""}${section("4. What was checked", checks || empty("No independent command result was recorded."))}${section("5. How the change conforms to delivered rules", rules || empty("No delivered rule was evaluated. Finishing a task, or hunch task conform, evaluates each delivered lesson's declared rule against the changed files."))}${saves ? section("What was saved for future tasks", saves) : ""}${refusals ? section("When Hunch intervened", refusals) : ""}${section("Where this lesson appeared", (history || empty("No lesson history is included in this view.")) + (histories && historyRecords(report).length > histories.length ? empty(`History shown for ${histories.length} of ${historyRecords(report).length} lesson revisions. Inspect another revision with hunch report --lesson <record-id> --kind <kind> --revision <content-hash>.`) : ""))}${section("What remains unknown", report.unknowns.length ? `<ul>${report.unknowns.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : empty("The report makes no additional causal claim."))}<footer>Generated ${esc(generatedAt)}. This is a saved snapshot, not a live source check.<br>After editing source, refresh with <code>hunch report ${esc(report.task.task_id)} --html</code>.<br>Observed evidence, not a score or an estimate of bugs prevented.<br>Report ${esc(report.content_hash)}<br>Local report may contain private project memory. Keep it within the project's authorized audience.</footer></main></body></html>`;
}

// src/core/taskRecord.ts
import { existsSync, mkdirSync as mkdirSync2, readFileSync as readFileSync2, rmSync } from "node:fs";
import { join } from "node:path";
function localConfig(root) {
  try {
    return JSON.parse(readFileSync2(join(root, ".hunch", "local.json"), "utf8"));
  } catch {
    return {};
  }
}
function taskRecordsEnabled(root) {
  return localConfig(root).taskRecords !== false;
}
function taskRecordFlushMode(root) {
  return localConfig(root).taskRecordsFlush === "batch" ? "batch" : "each";
}
var LOCAL_RECORDS_IGNORE = '# Written by Hunch: finished-task records stay on this machine.\n# To commit them, set "task_records": "shared" in .hunch/config.json.\n*\n';
function keepTaskRecordsLocal(root) {
  const paths = hunchPaths(root);
  const ignore = join(paths.hunch, "tasks", ".gitignore");
  try {
    if (taskRecordsShared(paths)) {
      if (existsSync(ignore) && readFileSync2(ignore, "utf8") === LOCAL_RECORDS_IGNORE) rmSync(ignore, { force: true });
      return false;
    }
    if (existsSync(ignore)) return true;
    if (!isGitRepo(root) || gitTrackedPaths(root, [".hunch/tasks"]).length) return false;
    mkdirSync2(join(paths.hunch, "tasks"), { recursive: true });
    writeFileAtomic(ignore, LOCAL_RECORDS_IGNORE);
    return true;
  } catch {
    return false;
  }
}
function targetLooksLikePath(target) {
  const t = target.trim();
  if (!t || t.length > 512 || /\s/.test(t)) return false;
  if (!/^[A-Za-z0-9_@$./\\:-]+$/.test(t)) return false;
  return /[./\\]/.test(t) && !/^\.+$/.test(t);
}
var GENERIC_TASK_TITLES = /* @__PURE__ */ new Set(["Assistant task", "Claude task"]);
var COVERAGE_RANK = { "no-delivery-observed": 0, "no-relevant-memory": 1, delivered: 2 };
function taskRecordFromReports(reports, touched = []) {
  const closed = reports.filter((r) => r.task.state !== "open" && r.task.finished_at);
  if (!closed.length || closed.every((r) => isEmptyTaskReport(r))) return null;
  const head = reports[0].task;
  const last = closed.reduce((a, b) => b.task.finished_at >= a.task.finished_at ? b : a);
  const title = reports.map((r) => r.task.title).find((t) => !GENERIC_TASK_TITLES.has(t)) ?? head.title;
  const lessons = /* @__PURE__ */ new Map();
  const files = /* @__PURE__ */ new Set();
  const latestRule = /* @__PURE__ */ new Map();
  const applied = [], consulted = [], saved = [], checks = [];
  let refusals = 0, coverage = "no-delivery-observed", sourceSnapshot = null;
  for (const report of closed) {
    for (const delivery of groundingDeliveries(report.deliveries)) {
      if (delivery.target && targetLooksLikePath(delivery.target)) files.add(delivery.target.trim().replace(/\\/g, "/"));
      for (const r of delivery.records) lessons.set(`${r.kind}:${r.record_id}:${r.content_hash}`, { kind: r.kind, record_id: r.record_id, content_hash: r.content_hash, title: r.title.slice(0, 200) });
    }
    for (const c of report.conformance) {
      for (const f of c.files) files.add(f);
      latestRule.set(`${c.kind}:${c.record_id}:${c.content_hash}`, { kind: c.kind, record_id: c.record_id, content_hash: c.content_hash, outcome: c.outcome });
    }
    for (const r of report.refusals) files.add(r.target);
    consulted.push(...report.claims.filter(isInferredConsultClaim).map((c) => ({ record_id: c.record_id, content_hash: c.content_hash, action: c.action.slice(0, 300) })));
    applied.push(...report.claims.filter((c) => !isInferredConsultClaim(c)).map((c) => ({ record_id: c.record_id, content_hash: c.content_hash, action: c.action.slice(0, 300), supported_by: c.supported_by })));
    saved.push(...report.saves.map((s) => ({ kind: s.record.kind, record_id: s.record.record_id, content_hash: s.record.content_hash, home: s.home, operation: s.operation, durability: s.durability })));
    checks.push(...report.checks.map((c) => ({ label: c.label, state: c.cancelled ? "cancelled" : c.timed_out ? "timed out" : c.exit_code === 0 ? "passed" : "failed", exit_code: c.exit_code })));
    refusals += report.refusals.length;
    if (COVERAGE_RANK[report.coverage] > COVERAGE_RANK[coverage]) coverage = report.coverage;
    const lastCheck = report.checks.at(-1);
    if (lastCheck) sourceSnapshot = lastCheck.after_snapshot ?? null;
  }
  const fromReport = [...files].sort();
  const extra = [...new Set(touched.map((f) => f.trim().replace(/\\/g, "/")).filter((f) => f && !files.has(f)))].sort();
  return TaskRecordSchema.parse({
    id: head.task_id,
    title,
    state: last.task.state,
    started_at: head.started_at,
    finished_at: last.task.finished_at,
    coverage,
    lessons: [...lessons.values()],
    applied,
    consulted,
    saved,
    checks: checks.slice(-64),
    conformance: [...latestRule.values()],
    refusals,
    files: [...fromReport, ...extra].slice(0, 64),
    source_snapshot: sourceSnapshot,
    // One member: its own hash, so records written before episodes existed do not all refresh.
    report_hash: closed.length === 1 ? closed[0].content_hash : reportHash(closed.map((r) => r.content_hash)),
    provenance: { source: "task_report", confidence: 1, evidence: closed.slice(0, 20).map((r) => `hunch report ${r.task.task_id}`), last_verified: last.task.finished_at }
  });
}
function taskRecordHome(store, record) {
  if (store.captureHome(false, "tasks") === "private") return "private";
  if (!store.hasPrivate) return "public";
  if (record.saved.some((s) => s.home === "private")) return "private";
  for (const lesson of record.lessons) {
    if (!ENTITY_KINDS.includes(lesson.kind)) continue;
    const kind = lesson.kind;
    if (store.getPrivateRec(kind, lesson.record_id) && !store.json.get(kind, lesson.record_id)) return "private";
  }
  return "public";
}
var namesPersonal = (store, record) => [...record.saved, ...record.lessons].some((r) => ENTITY_KINDS.includes(r.kind) && store.isPersonal(r.kind, r.record_id));
function computeSupersedes(record, others, limit = 20) {
  const last = record.checks.at(-1);
  if (!last || last.state !== "passed") return [];
  if (record.conformance.some((c) => c.outcome === "violated")) return [];
  const files = new Set(record.files.map((f) => f.replace(/\\/g, "/")));
  const ids = /* @__PURE__ */ new Set([...record.lessons.map((l) => l.record_id), ...record.applied.map((a) => a.record_id), ...record.consulted.map((a) => a.record_id), ...record.saved.map((s) => s.record_id)]);
  if (!files.size || !ids.size) return [];
  const out = [];
  for (const o of others) {
    if (o.id === record.id || o.finished_at >= record.finished_at) continue;
    if (!o.files.some((f) => files.has(f.replace(/\\/g, "/")))) continue;
    const oids = [...o.lessons.map((l) => l.record_id), ...o.applied.map((a) => a.record_id), ...o.consulted.map((a) => a.record_id), ...o.saved.map((s) => s.record_id)];
    if (!oids.some((id) => ids.has(id))) continue;
    out.push(o.id);
  }
  return out.sort().slice(0, limit);
}
function persistTaskRecord(root, store, taskId, options = {}) {
  if (!taskRecordsEnabled(root)) return null;
  const snapshot = options.source ?? currentSource(root);
  const facts = {};
  const own = readTaskReport(root, taskId, snapshot);
  if (own.task.state === "open") return null;
  const headId = own.task.episode ?? own.task.task_id;
  const members = headId === own.task.task_id && !own.task.episode ? [own.task] : episodeTasks(root, headId);
  const reports = (members.length ? members : [own.task]).map((t) => t.task_id === taskId ? own : readTaskReport(root, t.task_id, snapshot));
  const window = { from: reports[0].task.started_at, to: reports.reduce((max, r) => r.task.finished_at && (!max || r.task.finished_at > max) ? r.task.finished_at : max, null) };
  const workingTree = !sessionsOverlap(root, reports[0].task.session_key, window.from, window.to, reports.map((r) => r.task.task_id));
  let built = taskRecordFromReports(reports, gitTouchedFiles(root, window.from, window.to, { workingTree, facts }));
  if (!built) return null;
  let inPrivate = store.getPrivateRec("tasks", built.id);
  let inPublic = store.json.get("tasks", built.id);
  const nowPersonal = (r) => store.keepsPersonal("tasks") || namesPersonal(store, r);
  const held = !!(inPublic || inPrivate) && !store.isPersonal("tasks", built.id);
  if (built.id !== taskId && (held && nowPersonal(built) || inPublic && !inPrivate && taskRecordHome(store, built) === "private")) {
    built = taskRecordFromReports([own], gitTouchedFiles(root, own.task.started_at, own.task.finished_at, { workingTree, facts }));
    if (!built) return null;
    inPrivate = store.getPrivateRec("tasks", built.id);
    inPublic = store.json.get("tasks", built.id);
  }
  const personal = store.isPersonal("tasks", built.id) || nowPersonal(built);
  const record = { ...built, supersedes: computeSupersedes(built, personal ? store.allRecs("tasks") : store.recs("tasks")) };
  if (personal) {
    const earlier = inPrivate ?? inPublic;
    if (earlier && (earlier.report_hash === record.report_hash || !store.isPersonal("tasks", built.id))) return { record: earlier, home: inPrivate ? "private" : "public", flushed: null, changed: false };
    const before = store.sourceStamp();
    const kept = store.keepPersonal("tasks", record);
    store.reindexTask(kept.id, before);
    return { record: kept, home: "private", flushed: null, changed: true };
  }
  const home = inPrivate ? "private" : inPublic ? "public" : taskRecordHome(store, record);
  const existing = home === "private" ? inPrivate : inPublic;
  if (existing && existing.report_hash === record.report_hash) return { record: existing, home, flushed: null, changed: false };
  const local = home === "public" && keepTaskRecordsLocal(root);
  const sourceBefore = store.sourceStamp();
  const stored = store.putCapture("tasks", record, home === "private");
  store.reindexTask(stored.id, sourceBefore);
  const flushNow = !local && (options.flush ?? taskRecordFlushMode(root) === "each");
  const flushed = flushNow ? flushCapture(store, hunchPaths(root).hunch, home === "private", `hunch: task ${record.id}`, void 0, void 0, "tasks", facts) : null;
  refreshRankEval(root, store);
  return { record: stored, home, flushed, changed: true };
}
var GRAPH_SCOPE = reportHash("graph-record");
function summaryFromTaskRecord(record, home) {
  const last = record.checks.at(-1);
  return {
    task: { task_id: record.id, scope: GRAPH_SCOPE, title: record.title, started_at: record.started_at, finished_at: record.finished_at, state: record.state },
    deliveries: record.lessons.length ? 1 : 0,
    lessons: new Set(record.lessons.map((l) => `${l.kind}:${l.record_id}`)).size,
    claims: record.applied.length,
    saves: record.saved.length,
    refusals: record.refusals,
    check: last ? { label: last.label, state: last.state, current: false } : null,
    violated: record.conformance.some((c) => c.outcome === "violated"),
    coverage: record.coverage,
    empty: false,
    report_html: null,
    error: null,
    durable: { home }
  };
}
function mergeDurableTaskSummaries(store, summaries, limit = 30) {
  const homes = /* @__PURE__ */ new Map();
  const records = /* @__PURE__ */ new Map();
  for (const r of store.recsInHome("tasks", "public")) {
    homes.set(r.id, "public");
    records.set(r.id, r);
  }
  for (const r of [...store.recsInHome("tasks", "private"), ...store.personalRecs("tasks")]) {
    homes.set(r.id, "private");
    records.set(r.id, r);
  }
  const seen = /* @__PURE__ */ new Set();
  const merged = summaries.map((s) => {
    seen.add(s.task.task_id);
    const home = homes.get(s.task.task_id) ?? homes.get(s.task.episode ?? "");
    if (s.task.episode) seen.add(s.task.episode);
    return { ...s, durable: home ? { home } : null };
  });
  for (const r of records.values()) {
    if (seen.has(r.id)) continue;
    merged.push(summaryFromTaskRecord(r, homes.get(r.id) ?? "public"));
  }
  merged.sort((a, b) => b.task.started_at.localeCompare(a.task.started_at));
  return merged.slice(0, Math.max(1, limit));
}

// src/core/taskDelivery.ts
function clip(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}\u2026`;
}
function summarizeRecord(t) {
  const lessons = t.lessons.length ? `${t.lessons.length} lesson(s)` : "no memory delivered";
  const applied = t.applied.length ? `applied ${t.applied.length}` : null;
  const saved = t.saved.length ? `saved ${t.saved.slice(0, 3).map((s) => s.record_id).join(", ")}` : null;
  const last = t.checks.at(-1);
  const check = last ? `check ${last.state}` : null;
  return [lessons, applied, saved, check].filter(Boolean).join(", ");
}
var SLOT_LABEL = { latest: "latest  ", violation: "problem ", relevant: "relevant" };
function tellsSomething(t) {
  return !GENERIC_TASK_TITLES.has(t.title) || t.saved.length > 0 || t.applied.length > 0 || t.conformance.some((c) => c.outcome === "violated");
}
function taskSelectionSupplements(all, target) {
  const selection = { ...all, picks: all.picks.filter((p) => tellsSomething(p.ranked.record)) };
  if (!selection.picks.length) return [];
  const counts = { latest: 0, violation: 0, relevant: 0 };
  for (const p of selection.picks) counts[p.slot]++;
  const parts = selection.mode === "latest" ? `latest ${counts.latest} (ranking off: it lost its evaluation; hunch task rank-eval)` : [counts.latest ? "latest" : null, counts.violation ? "problem" : null, counts.relevant ? `relevant ${counts.relevant}` : null].filter(Boolean).join(" \xB7 ");
  return [
    {
      id: "recent-tasks",
      kind: "recent-tasks",
      priority: 415,
      text: `RECENT TASKS on ${target} \u2014 ${parts} \u2014 earlier agent work here, from graph memory (advisory history, not rules): build on what was verified instead of redoing it blind.${selection.more > 0 ? ` ${selection.more} more: hunch task list ${target}.` : ""}`,
      hash_text: `recent-tasks ${target} ${[...selection.picks.map((p) => p.ranked.record.id)].sort().join(",")} mode=${selection.mode ?? "ranked"} more=${selection.more}`
    },
    ...selection.picks.map((p, i) => {
      const t = p.ranked.record;
      const reasons = p.ranked.reasons.slice(0, 2).join(" \xB7 ");
      return {
        id: t.id,
        kind: "recent-task",
        priority: 414 - i,
        text: `${SLOT_LABEL[p.slot]} ${t.id} \xB7 ${t.finished_at.slice(0, 10)} \xB7 "${clip(t.title, 80)}" \u2014 ${reasons} \xB7 ${summarizeRecord(t)}`,
        hash_text: `${t.id}@${t.report_hash}${p.ranked.anchorsAlive < 1 ? "!stale" : ""}`
      };
    })
  ];
}

// src/core/taskQuery.ts
var GENERIC_TITLES = /* @__PURE__ */ new Set(["Assistant task", "Claude task"]);
function buildTaskRankingQuery(root, taskId, target, options = {}) {
  const now = options.now ?? Date.now();
  const files = /* @__PURE__ */ new Set();
  const recordIds = /* @__PURE__ */ new Set();
  let phrase = options.phrase && !targetLooksLikePath(options.phrase) ? options.phrase : null;
  if (targetLooksLikePath(target)) files.add(normalizePath(target));
  else if (!phrase) phrase = target;
  if (taskId) {
    try {
      const report = readTaskReport(root, taskId);
      for (const d of groundingDeliveries(report.deliveries)) {
        if (options.excludeTargetDeliveries && d.target && normalizePath(d.target) === normalizePath(target)) continue;
        if (d.target && targetLooksLikePath(d.target)) files.add(normalizePath(d.target));
        for (const r of d.records) recordIds.add(r.record_id);
      }
      for (const c of report.conformance) for (const f of c.files) files.add(normalizePath(f));
      for (const c of report.claims) recordIds.add(c.record_id);
      for (const s of report.saves) recordIds.add(s.record.record_id);
      if (!GENERIC_TITLES.has(report.task.title)) phrase = phrase ?? report.task.title;
    } catch {
    }
  }
  return { target: normalizePath(target), files, recordIds, phrase, now };
}

// src/core/pipeline.ts
import { mkdirSync as mkdirSync3, readdirSync, readFileSync as readFileSync3, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2 } from "node:path";
var EXECUTION_OBLIGATION_CATEGORIES = [
  "evidence",
  "behavior",
  "types",
  "serialization",
  "compatibility",
  "other"
];
var emptyState = () => ({
  turn: 0,
  soulInjected: false,
  blocks: 0,
  probeBlocks: 0,
  domains: {},
  editedFiles: [],
  verifyAfterEdit: true,
  editGeneration: 0,
  obligations: [],
  proofActivity: 0,
  proofReminderActivity: 0,
  proofReminders: 0,
  recalled: []
});
var MAX_OBLIGATIONS = 12;
var MAX_ALTERNATIVES = 6;
var MAX_TOKENS = 8;
var MAX_OUTPUT_MARKERS = 8;
var MAX_PROBES = 3;
function boundedText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
}
function normalizeAlternatives(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_ALTERNATIVES).filter(Array.isArray).map((alternative) => alternative.slice(0, MAX_TOKENS).map((token) => boundedText(token, 120)).filter((token) => !!token)).filter((alternative) => alternative.length > 0);
}
function normalizeExpectation(value) {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : null;
  if (!raw || typeof raw.success !== "boolean") return null;
  const normalizeMarkers = (markers) => {
    if (markers === void 0) return void 0;
    if (!Array.isArray(markers)) return [];
    return markers.slice(0, MAX_OUTPUT_MARKERS).map((marker) => boundedText(marker, 160)).filter((marker) => !!marker);
  };
  const outputIncludes = normalizeMarkers(raw.output_includes);
  const outputExcludes = normalizeMarkers(raw.output_excludes);
  if (outputIncludes?.length === 0 || outputExcludes?.length === 0) return null;
  return {
    success: raw.success,
    ...outputIncludes ? { output_includes: outputIncludes } : {},
    ...outputExcludes ? { output_excludes: outputExcludes } : {}
  };
}
function normalizeExecutionObligations(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of value.slice(0, MAX_OBLIGATIONS)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw;
    const id = boundedText(item.id, 100);
    const description = boundedText(item.description, 320);
    const origin = item.origin;
    const category = item.category;
    const phase = item.phase;
    if (!id || !/^[A-Za-z0-9._:-]+$/.test(id) || seen.has(id) || !description) continue;
    if (origin !== "memory" && origin !== "episode" && origin !== "manual") continue;
    if (!EXECUTION_OBLIGATION_CATEGORIES.includes(category)) continue;
    if (phase !== "before-edit" && phase !== "session" && phase !== "after-edit") continue;
    const alternatives = normalizeAlternatives(item.command_alternatives);
    if (!alternatives.length) continue;
    const expected = normalizeExpectation(item.expected);
    if (!expected) continue;
    const rawProbe = item.probe && typeof item.probe === "object" && !Array.isArray(item.probe) ? item.probe : null;
    const probeId = boundedText(rawProbe?.id, 100);
    const probeStage = rawProbe?.stage;
    const probeClaim = boundedText(rawProbe?.claim, 480);
    const probeFalsifier = boundedText(rawProbe?.falsifier, 480);
    const probeCommand = boundedText(rawProbe?.command, 1600);
    const probe = probeId && /^[A-Za-z0-9._:-]+$/.test(probeId) && (probeStage === "baseline" || probeStage === "validation") && probeClaim && probeFalsifier && probeCommand ? { id: probeId, stage: probeStage, claim: probeClaim, falsifier: probeFalsifier, command: probeCommand } : void 0;
    seen.add(id);
    out.push({
      id,
      origin,
      category,
      phase,
      description,
      command_alternatives: alternatives,
      expected,
      ...probe ? { probe } : {}
    });
  }
  return out;
}
function normalizeExecutableProbes(value) {
  if (!Array.isArray(value)) return [];
  const probes = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of value.slice(0, MAX_PROBES)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw;
    const id = boundedText(item.id, 100);
    const claim = boundedText(item.claim, 480);
    const falsifier = boundedText(item.falsifier, 480);
    const command = boundedText(item.command, 1600);
    const origin = item.origin;
    const category = item.category;
    const alternatives = normalizeAlternatives(item.command_alternatives);
    const expectedBefore = normalizeExpectation(item.expected_before);
    const expectedAfter = normalizeExpectation(item.expected_after);
    const rawArtifact = item.artifact && typeof item.artifact === "object" && !Array.isArray(item.artifact) ? item.artifact : null;
    const artifactPath = boundedText(rawArtifact?.path, 200);
    const artifactContent = typeof rawArtifact?.content === "string" && rawArtifact.content.length > 0 && rawArtifact.content.length <= 4e3 ? rawArtifact.content : null;
    const artifact = artifactPath && /^\.hunch-probes\/[A-Za-z0-9._/-]+$/.test(artifactPath) && !artifactPath.split("/").includes("..") && artifactContent ? { path: artifactPath, content: artifactContent } : void 0;
    if (rawArtifact && !artifact) continue;
    if (!id || !/^[A-Za-z0-9._:-]+$/.test(id) || seen.has(id) || !claim || !falsifier || !command) continue;
    if (origin !== "memory" && origin !== "episode" && origin !== "manual") continue;
    if (!EXECUTION_OBLIGATION_CATEGORIES.includes(category)) continue;
    if (!alternatives.length || !expectedBefore || !expectedAfter) continue;
    seen.add(id);
    probes.push({
      id,
      origin,
      category,
      claim,
      falsifier,
      command,
      ...artifact ? { artifact } : {},
      command_alternatives: alternatives,
      expected_before: expectedBefore,
      expected_after: expectedAfter
    });
  }
  return probes;
}
function compileExecutableProbes(value) {
  return normalizeExecutableProbes(value).flatMap((probe) => {
    const binding = (stage) => ({
      id: probe.id,
      stage,
      claim: probe.claim,
      falsifier: probe.falsifier,
      command: probe.command
    });
    return [
      {
        id: `${probe.id}:baseline`,
        origin: probe.origin,
        category: probe.category,
        phase: "before-edit",
        description: `Establish the pre-change result for: ${probe.claim.slice(0, 260)}`,
        command_alternatives: probe.command_alternatives,
        expected: probe.expected_before,
        probe: binding("baseline")
      },
      {
        id: `${probe.id}:validation`,
        origin: probe.origin,
        category: probe.category,
        phase: "after-edit",
        description: `Re-run the same falsification probe after the latest edit: ${probe.claim.slice(0, 230)}`,
        command_alternatives: probe.command_alternatives,
        expected: probe.expected_after,
        probe: binding("validation")
      }
    ];
  });
}
function sameObligation(left, right) {
  const shape = (item) => ({
    id: item.id,
    origin: item.origin,
    category: item.category,
    phase: item.phase,
    description: item.description,
    command_alternatives: item.command_alternatives,
    expected: item.expected,
    ...item.probe ? { probe: item.probe } : {}
  });
  return JSON.stringify(shape(left)) === JSON.stringify(shape(right));
}
function armExecutionObligations(state, input, options = {}) {
  const specs = normalizeExecutionObligations(input);
  const existing = new Map(state.obligations.map((item) => [item.id, item]));
  const retained = options.replaceOrigin ? state.obligations.filter((item) => item.origin !== options.replaceOrigin) : [...state.obligations];
  const byId = new Map(retained.map((item) => [item.id, item]));
  for (const spec of specs) {
    const previous = existing.get(spec.id);
    const tracked = previous && sameObligation(previous, spec) ? previous : { ...spec, status: "pending" };
    byId.set(spec.id, tracked);
  }
  return { ...state, obligations: [...byId.values()].slice(0, MAX_OBLIGATIONS) };
}
function pendingExecutionObligations(state) {
  return state.obligations.filter((item) => item.status !== "satisfied");
}
function beforeEditProbeVerdict(state, opts = {}) {
  const pending = state.obligations.filter((item) => item.phase === "before-edit" && item.status !== "satisfied");
  if (!pending.length) return { block: false, state };
  if (opts.commandOutcomes === false) {
    return {
      block: false,
      state,
      unverifiable: true,
      reason: `Hunch evidence gate is advisory here: this host's hooks do not report command results, so ${pending.length} pre-edit evidence obligation(s) cannot be verified and do not block edits. Run them anyway and check their output yourself.`
    };
  }
  if (state.probeBlocks >= 1) return { block: false, state };
  const instructions = pending.slice(0, 3).map((item) => {
    const command = item.probe?.command ?? firstCommand(item);
    const markers = item.expected.output_includes?.length ? ` with output including ${item.expected.output_includes.join(" + ")}` : "";
    return `[${item.category}] ${item.description}: run exactly ${command}; expect ${item.expected.success ? "success" : "failure"}${markers}`;
  }).join(". ");
  return {
    block: true,
    state: { ...state, probeBlocks: state.probeBlocks + 1 },
    reason: `Hunch evidence gate \u2014 complete all pre-edit evidence before editing product code. ${instructions}. A failed command for the wrong reason does not count.`
  };
}
function executionObligationBrief(state) {
  const pending = pendingExecutionObligations(state);
  if (!pending.length) return "";
  return [
    `Hunch Execution Controller \u2014 ${pending.length} observable obligation(s) must be evidenced before completion:`,
    ...pending.map((item, index) => {
      const expectation = `expected result: ${item.expected.success ? "success" : "failure"}${item.expected.output_includes?.length ? `; output includes ${item.expected.output_includes.join(" + ")}` : ""}${item.expected.output_excludes?.length ? `; output excludes ${item.expected.output_excludes.join(" + ")}` : ""}`;
      if (item.probe?.stage === "baseline") {
        return `${index + 1}. [probe/before-edit] BASELINE \u2014 ${item.probe.claim} (run exactly before any product edit: ${item.probe.command}; ${expectation}). Disproof condition: ${item.probe.falsifier}`;
      }
      if (item.probe?.stage === "validation") {
        return `${index + 1}. [probe/after-edit] VALIDATION \u2014 re-run probe ${item.probe.id} after the final product edit (${expectation}).`;
      }
      return `${index + 1}. [${item.category}/${item.phase}] ${item.description} (accepted command: ${item.command_alternatives.map((alternative) => alternative.join(" + ")).join(" OR ")}; ${expectation})`;
    }),
    "Before-edit probe baselines cannot be credited after implementation starts. After-edit obligations reset whenever product code changes again. Running a command is not enough: its observed result must satisfy the expectation."
  ].join("\n");
}
function environmentExecutionObligations(value = process.env.HUNCH_EXECUTION_OBLIGATIONS) {
  if (!value) return [];
  try {
    return normalizeExecutionObligations(JSON.parse(value));
  } catch {
    return [];
  }
}
function environmentExecutableProbes(value = process.env.HUNCH_EXECUTABLE_PROBES) {
  if (!value) return [];
  try {
    return normalizeExecutableProbes(JSON.parse(value));
  } catch {
    return [];
  }
}
var DEFAULT_PROFILES = {
  backend: {
    paths: /(^|\/)(src|lib|server|api|core|store|services?)\/|\.(ts|mts|cts|js|mjs|cjs|py|go|rs|java|kt|scala|cs|fs|rb|php|ex|exs|erl|c|cc|cpp|h|hpp|swift|dart|zig|lua|hs)$/i,
    verify: /\btypecheck\b/i
  },
  frontend: {
    paths: /\.(tsx|jsx|css|scss|html|vue|svelte)$|(^|\/)(components|pages|site|app|ui)\//i,
    verify: /\bvite(?=\s|$)|next (build|dev)|npm run (build|dev)|pnpm (run )?(build|dev)|\bplaywright (?!install)|storybook/i
  },
  tests: {
    paths: /(^|\/)(test|tests|__tests__|e2e|spec)\/|\.(test|spec)\.|_test\.(exs|go|py|rb|dart)$|Tests?\.(php|java|kt|cs|swift)$|(^|\/)test_[^/]+\.py$/i,
    verify: /\bplaywright (?!install)/i
  },
  infra: {
    paths: /Dockerfile|docker-compose|\.tf$|\.tfvars$|(^|\/)(\.github|k8s|helm|terraform|infra|deploy)\/|\.ya?ml$/i,
    verify: /terraform (plan|validate)|docker (build|compose)|kubectl .*--dry-run|helm (lint|template)|actionlint|npm run build/i
  }
};
function isProductPath(p) {
  const norm = String(p).replace(/\\/g, "/");
  if (/\.(md|mdx|txt)$/i.test(norm)) return false;
  if (/(^|\/)\.(claude|hunch)(\/|$)/.test(norm)) return false;
  return true;
}
function classifyDomains(path, profiles = DEFAULT_PROFILES) {
  const norm = path.replace(/\\/g, "/");
  return Object.entries(profiles).filter(([, d]) => d.paths.test(norm)).map(([name]) => name);
}
function verifyPattern(state, profiles = DEFAULT_PROFILES) {
  const active = Object.keys(state.domains).filter((d) => profiles[d]);
  const src = (active.length ? active : Object.keys(profiles)).map((d) => profiles[d].verify.source).join("|");
  return new RegExp(src, "i");
}
function onPrompt(state) {
  return { ...state, turn: state.turn + 1, blocks: 0, probeBlocks: 0, vetoBlocks: 0, vetoLogged: [] };
}
function onEdit(state, path, profiles = DEFAULT_PROFILES) {
  if (!path || !isProductPath(path)) return state;
  const domains = { ...state.domains };
  for (const d of classifyDomains(path, profiles)) domains[d] = true;
  const editGeneration = state.editGeneration + 1;
  return {
    ...state,
    domains,
    verifyAfterEdit: false,
    editGeneration,
    obligations: state.obligations.map((item) => item.phase === "after-edit" ? { ...item, status: "pending", satisfied_by: void 0, satisfied_at_edit: void 0, last_attempt: void 0 } : item),
    editedFiles: state.editedFiles.includes(path) ? state.editedFiles : [...state.editedFiles, path]
  };
}
var NODE_CHECK_SOURCE = String.raw`\bnode(?:\s+(?:(?:--import|--require|-r|--loader)\s+[^\s-]\S*|--?\w[\w-]*(?:=\S+)?))*\s+(?:--test\b|-e\b|--eval\b|-p\b|--print\b|--check\b|-c\b)`;
var NODE_CHECK = new RegExp(NODE_CHECK_SOURCE);
var TASK_VERIFY_LAUNCHER = /\btask\s+verify(?:\s+(?!--(?:\s|$))\S+)*?\s+--(?:\s|$)/;
var NO_CHECK = /^(?:cat|bat|head|tail|less|more|ls|tree|stat|wc|file|du|grep|egrep|fgrep|rg|ag|find|fd|sed|awk|sort|cut|diff|cmp|echo|printf|tee|cp|mv|rm|ln|mkdir|touch|chmod|chown|cd|pushd|popd|pwd|which|type|export|code|vim?|nano|open|git|gh|curl|wget|(?:npm|pnpm|yarn|bun|pip3?|cargo|go|gem|composer|apt(?:-get)?|brew)\s+(?:i|install|ci|add|remove|uninstall|update|upgrade|view|info|get)|Get-Content|Select-String|Copy-Item|Move-Item|Set-Content)(?:\s|$)/i;
var ABOUT = /\s(?:--help|-h|--version)(?:\s|$)/;
function checkingParts(command) {
  const parts = (command.length > 2e4 ? null : shellSegments(command)?.map((s) => s.text)) ?? command.split(/&&|\|\||[;|\n]/);
  return parts.map((p) => p.trim()).filter((p) => p && !NO_CHECK.test(p.replace(/^(?:sudo\s+|\w+=\S*\s+)+/, "")) && !ABOUT.test(p));
}
var FAILED_OUTPUT = /\berror TS\d+:|^npm (?:ERR!|error) /m;
function verified(state) {
  return { ...state, verifyAfterEdit: true, editedFiles: [], domains: {}, running: void 0, editedElsewhere: void 0 };
}
function afterCommit(state, unchanged) {
  return state.verifyAfterEdit || state.editedElsewhere || !state.editedFiles.length || !state.editedFiles.every(unchanged) ? state : verified(state);
}
function onBackgroundResult(state, notice) {
  if (!state.running || !notice || !/^\s*<task-notification>/i.test(notice)) return state;
  const code = /\(exit code (-?\d+)\)/.exec(notice)?.[1];
  if (code === void 0) return state;
  return code === "0" && state.running.generation === state.editGeneration ? verified(state) : { ...state, running: void 0 };
}
function onCommand(state, command, outcome = { status: "unknown", output: "" }, profiles = DEFAULT_PROFILES) {
  const normalizedCommand = command.replace(/\s+/g, " ").trim().toLowerCase();
  const obligations = state.obligations.map((item) => {
    const eligible = item.phase === "session" || item.phase === "before-edit" && state.editGeneration === 0 || item.phase === "after-edit" && state.editGeneration > 0;
    const matched = eligible && item.command_alternatives.some(
      (alternative) => alternative.every((token) => normalizedCommand.includes(token.toLowerCase()))
    );
    if (!matched) return item;
    const normalizedOutput = outcome.output.toLowerCase();
    const missingOutput = (item.expected.output_includes ?? []).filter((marker) => !normalizedOutput.includes(marker.toLowerCase()));
    const forbiddenOutput = (item.expected.output_excludes ?? []).filter((marker) => normalizedOutput.includes(marker.toLowerCase()));
    const expectedOutcome = outcome.status !== "unknown" && outcome.status === "success" === item.expected.success;
    const expectationMet = expectedOutcome && missingOutput.length === 0 && forbiddenOutput.length === 0;
    const lastAttempt = {
      command: command.slice(0, 500),
      outcome: outcome.status,
      expectation_met: expectationMet,
      ...missingOutput.length ? { missing_output: missingOutput } : {},
      ...forbiddenOutput.length ? { forbidden_output: forbiddenOutput } : {}
    };
    if (!expectationMet && item.status === "satisfied" && item.probe) return item;
    return expectationMet ? {
      ...item,
      status: "satisfied",
      satisfied_by: command.slice(0, 500),
      satisfied_at_edit: state.editGeneration,
      last_attempt: lastAttempt
    } : {
      ...item,
      status: "pending",
      satisfied_by: void 0,
      satisfied_at_edit: void 0,
      last_attempt: lastAttempt
    };
  });
  if (!state.editedFiles.length) return { ...state, obligations };
  const parts = checkingParts(command);
  const names = state.editedFiles.map((f) => f.replace(/\\/g, "/").split("/").pop()).filter((n) => !!n);
  const editedFileNamed = parts.some((part) => names.some((name) => part.includes(name)));
  const verifyShaped = TASK_VERIFY_LAUNCHER.test(command) || parts.some((part) => runsCheck(part) || verifyPattern(state, profiles).test(part) || NODE_CHECK.test(part));
  if (!verifyShaped && !editedFileNamed) {
    const result = state.running?.generation === state.editGeneration ? summaryResult(outcome.output) : null;
    return result === null ? { ...state, obligations } : result ? verified({ ...state, obligations }) : { ...state, obligations, running: void 0 };
  }
  if (outcome.running || shellSegments(command)?.some((s) => s.after === "&")) return { ...state, obligations, running: { command: command.slice(0, 120), generation: state.editGeneration } };
  const check = observedCheck(command, outcome);
  const passed = check ? check.passed : outcome.status !== "failure" && summaryResult(outcome.output) !== false && !(outcome.status === "unknown" && FAILED_OUTPUT.test(outcome.output));
  return passed ? verified({ ...state, obligations }) : { ...state, obligations };
}
function onSkill(state, skill) {
  if (/code-review|verify|review/i.test(skill)) return verified(state);
  return state;
}
var PROOF_CHECKPOINT_INTERVAL = 6;
var MAX_PROOF_REMINDERS = 8;
function firstCommand(item) {
  return item.probe?.command ?? item.command_alternatives[0]?.join(" ") ?? "the supplied proof command";
}
function proofCheckpoint(before, after, activity) {
  if (!after.obligations.length) return { state: after };
  const proofActivity = Math.max(0, after.proofActivity) + 1;
  let state = { ...after, proofActivity };
  const pending = pendingExecutionObligations(state);
  if (!pending.length || state.proofReminders >= MAX_PROOF_REMINDERS) return { state };
  const attempted = activity.kind === "command" ? pending.find((item) => item.last_attempt?.command === activity.command.slice(0, 500) && !item.last_attempt.expectation_met) : void 0;
  const attemptedProbe = attempted?.probe;
  const attempt = attempted?.last_attempt;
  const baseline = attemptedProbe?.stage === "validation" ? after.obligations.find((item) => item.probe?.id === attemptedProbe.id && item.probe?.stage === "baseline") : void 0;
  const baselineMarkers = new Set((baseline?.expected.output_includes ?? []).map((marker) => marker.toLowerCase()));
  const changedMarkers = (attempted?.expected.output_includes ?? []).filter((marker) => !baselineMarkers.has(marker.toLowerCase()));
  const missingMarkers = new Set((attempted?.last_attempt?.missing_output ?? []).map((marker) => marker.toLowerCase()));
  const observedChanges = changedMarkers.filter((marker) => !missingMarkers.has(marker.toLowerCase()));
  const survivingFailures = changedMarkers.filter((marker) => missingMarkers.has(marker.toLowerCase()));
  const markerKey = (marker) => marker.match(/^([^=\s]+)=/)?.[1]?.toLowerCase();
  const forbiddenMarkers = attempt?.forbidden_output ?? [];
  const regressedControls = (attempt?.missing_output ?? []).flatMap((missing) => {
    if (!baselineMarkers.has(missing.toLowerCase())) return [];
    const key = markerKey(missing);
    const observed = key ? forbiddenMarkers.find((marker) => markerKey(marker) === key) : void 0;
    return observed ? [`${missing} \u2192 ${observed}`] : [];
  });
  const expectedOutcomeObserved = !!attempt && attempt.outcome !== "unknown" && attempt.outcome === "success" === attempted?.expected.success;
  const falsifierPivot = attemptedProbe?.stage === "validation" && baseline?.status === "satisfied" && expectedOutcomeObserved && observedChanges.length > 0 && survivingFailures.length > 0;
  const invalidated = activity.kind === "edit" ? before.obligations.filter((item) => item.phase === "after-edit" && item.status === "satisfied").length : 0;
  const firstEdit = activity.kind === "edit" && before.editGeneration === 0 && after.editGeneration > 0;
  const pendingBeforeEdit = after.editGeneration === 0 && pending.some((item) => item.phase === "before-edit");
  const evidenceHandoff = after.editGeneration === 0 && before.obligations.some((item) => item.phase === "before-edit" && item.status === "pending") && !after.obligations.some((item) => item.phase === "before-edit" && item.status === "pending") && pending.some((item) => item.phase === "after-edit");
  const cadenceDue = (after.editGeneration > 0 || pendingBeforeEdit) && proofActivity - Math.max(0, after.proofReminderActivity) >= PROOF_CHECKPOINT_INTERVAL;
  const reason = falsifierPivot ? "falsifier-pivot" : attempted ? "attempt-mismatch" : invalidated > 0 ? "proof-invalidated" : firstEdit ? "first-edit" : evidenceHandoff ? "evidence-handoff" : cadenceDue ? "cadence" : void 0;
  if (!reason) return { state };
  const completed = state.obligations.length - pending.length;
  const ordered = [...pending].sort((left, right) => Number(right.phase === "after-edit") - Number(left.phase === "after-edit"));
  const next = ordered.slice(0, 3).map((item) => `[${item.category}] ${item.description} \u2014 run: ${firstCommand(item)}`).join("; ");
  let headline;
  if (falsifierPivot && attempted?.probe) {
    const regression = regressedControls.length ? ` A baseline control regressed (${regressedControls.join(" + ")}).` : "";
    headline = `Hunch falsifier pivot: this edit made part of the contrast newly green (${observedChanges.join(" + ")}), while the result is still missing ${survivingFailures.join(" + ")}.${regression} Preserve the newly green behavior and inspect the first mechanism or ownership boundary unique to the surviving control. Do not rerun unchanged, broaden the same fix, or revert to baseline unless you can name a replacement mechanism and test it in the next edit. If another check conflicts, classify it against the current task and provenance as an invariant or a stale expectation; a pre-fix snapshot is not an automatic veto. Make one targeted edit, then rerun the exact probe. Falsifier: ${attempted.probe.falsifier}`;
  } else if (attempted?.last_attempt) {
    const attempt2 = attempted.last_attempt;
    const mismatch = [
      `observed ${attempt2.outcome}`,
      ...attempt2.missing_output?.length ? [`missing output: ${attempt2.missing_output.join(" + ")}`] : [],
      ...attempt2.forbidden_output?.length ? [`forbidden output present: ${attempt2.forbidden_output.join(" + ")}`] : []
    ].join("; ");
    headline = `Hunch proof attempt did not satisfy [${attempted.category}] ${attempted.description} (${mismatch}).`;
  } else if (invalidated > 0) {
    headline = `Hunch proof checkpoint: the latest product edit invalidated ${invalidated} after-edit receipt(s).`;
  } else if (firstEdit) {
    headline = "Hunch proof checkpoint: product implementation has started; reserve a verification block before the turn ends.";
  } else if (evidenceHandoff) {
    headline = "Hunch phase handoff: pre-edit evidence is complete. Stop expanding the diagnosis; make the smallest chosen product edit now, then prove the pending contract.";
  } else if (pendingBeforeEdit) {
    headline = "Hunch evidence checkpoint: investigation is consuming the pre-edit budget; finish the narrowest prerequisite before changing product code.";
  } else {
    headline = "Hunch proof checkpoint: investigation is consuming the work budget; run the narrowest pending proof now.";
  }
  state = {
    ...state,
    proofReminderActivity: proofActivity,
    proofReminders: state.proofReminders + 1
  };
  return {
    state,
    reason,
    reminder: `${headline} ${completed}/${state.obligations.length} expected result(s) proved. Pending: ${next}. A matching command alone does not count, and turn-budget exhaustion is unresolved\u2014not completion.`
  };
}
var PIPELINE_LOOP = [
  "Hunch operating loop (judged on observable facts, not claims):",
  "1. SCOPE \u2014 define done as something observable (a passing test, a number).",
  "2. EVIDENCE \u2014 before editing, run the failing thing or read the real code path.",
  "3. CHANGE \u2014 smallest edit that fixes the root cause.",
  "4. VERIFY \u2014 after the last edit, RUN the relevant check; no exit code, no result.",
  "5. ATTACK \u2014 what would make this conclusion wrong?",
  "6. REPORT \u2014 what ran, what passed, what stays unverified; failures verbatim."
].join("\n");
var UNVERIFIED_NAG = "Hunch pipeline: earlier product edits are still UNVERIFIED \u2014 run the relevant test/build/typecheck before claiming anything about them.";
function unverifiedNag(state) {
  const pending = pendingExecutionObligations(state);
  const generic = !state.verifyAfterEdit ? UNVERIFIED_NAG : "Hunch Execution Controller: completion evidence is still incomplete.";
  if (!pending.length) return generic;
  return `${generic} Controller obligations still pending: ${pending.slice(0, 4).map((item) => `[${item.category}] ${item.description}`).join("; ")}.`;
}
var MAX_RECALLED = 50;
function stopVerdict(state, firmness) {
  const gated = firmness === "firm" || firmness === "strict";
  const pending = pendingExecutionObligations(state);
  const genericPending = !state.verifyAfterEdit && state.editedFiles.length > 0;
  if (!gated || !genericPending && !pending.length || state.blocks >= 1) return { block: false };
  const domains = Object.keys(state.domains).join(", ") || "generic";
  const obligationReason = pending.length ? ` Specific obligations still pending: ${pending.slice(0, 6).map((item) => `[${item.category}/${item.phase}] ${item.description}`).join("; ")}. Run command evidence matching the supplied alternatives after the latest edit where required.` : "";
  return {
    block: true,
    state: { ...state, blocks: state.blocks + 1 },
    reason: `Hunch pipeline gate \u2014 VERIFY unsatisfied.${genericPending ? ` Product files were edited (${state.editedFiles.slice(-5).join(", ")}) but ${state.running?.generation === state.editGeneration ? `\`${state.running.command}\` was still running: wait for its result` : "no check has passed since"} (domain: ${domains}).` : ""}` + obligationReason.replace("Run command evidence matching the supplied alternatives", "Run a supplied command and obtain its expected result") + ` Do now, in order: (1) run the relevant test/build/typecheck for those files; (2) one honest paragraph attacking your own conclusion \u2014 what would make it wrong; (3) report what ran, what passed, what stays unverified. If verification is truly impossible here, say so explicitly and why.`
  };
}
var stateDir = () => join2(tmpdir(), "hunch-pipeline");
function pipelineEnabled() {
  return process.env.HUNCH_PIPELINE !== "0";
}
function quietEmptyEnabled(root) {
  return hookSwitch("quiet_empty", root).value === true;
}
function loopEnabled(root) {
  return pipelineEnabled() && hookSwitch("loop", root).value === true;
}
var MAX_SHELL_WRITTEN = 500;
var MAX_COMMITTED_HITS = 20;
var MAX_HELD = 100;
function noteHeld(state, keys) {
  const held = state.held ?? [], known = new Set(held.map((h) => h.key));
  return { ...state, held: [...held, ...keys.filter((key) => !known.has(key)).map((key) => ({ key, turn: state.turn }))].slice(-MAX_HELD) };
}
var answeredBefore = (state, key) => !!state.held?.some((h) => h.key === key && h.turn < state.turn);
function loadPipelineState(sessionId) {
  try {
    const raw = JSON.parse(readFileSync3(stateFile(sessionId), "utf8"));
    const state = { ...emptyState(), ...raw };
    state.proofActivity = Number.isSafeInteger(raw.proofActivity) && raw.proofActivity >= 0 ? raw.proofActivity : 0;
    state.proofReminderActivity = Number.isSafeInteger(raw.proofReminderActivity) && raw.proofReminderActivity >= 0 ? raw.proofReminderActivity : 0;
    state.proofReminders = Number.isSafeInteger(raw.proofReminders) && raw.proofReminders >= 0 ? raw.proofReminders : 0;
    state.probeBlocks = Number.isSafeInteger(raw.probeBlocks) && raw.probeBlocks >= 0 ? raw.probeBlocks : 0;
    state.vetoBlocks = Number.isSafeInteger(raw.vetoBlocks) && raw.vetoBlocks >= 0 ? raw.vetoBlocks : 0;
    state.running = typeof raw.running?.command === "string" && Number.isSafeInteger(raw.running.generation) ? raw.running : void 0;
    state.held = (Array.isArray(raw.held) ? raw.held : []).filter((h) => typeof h?.key === "string" && Number.isSafeInteger(h.turn)).slice(-MAX_HELD);
    state.committedHits = (Array.isArray(raw.committedHits) ? raw.committedHits : []).filter((h) => typeof h?.file === "string" && /^[0-9a-f]+$/.test(h?.base)).slice(-MAX_COMMITTED_HITS);
    state.shellWritten = (Array.isArray(raw.shellWritten) ? raw.shellWritten : []).filter((f) => typeof f === "string").slice(-MAX_SHELL_WRITTEN);
    state.blockStreak = raw.blockStreak && typeof raw.blockStreak === "object" && typeof raw.blockStreak.key === "string" && Number.isSafeInteger(raw.blockStreak.count) && raw.blockStreak.count > 0 ? { key: raw.blockStreak.key, count: raw.blockStreak.count } : void 0;
    state.vetoLogged = (Array.isArray(raw.vetoLogged) ? raw.vetoLogged : []).filter((k) => typeof k === "string");
    state.recalled = (Array.isArray(raw.recalled) ? raw.recalled : []).filter((id) => typeof id === "string").slice(-MAX_RECALLED);
    const specs = normalizeExecutionObligations(raw.obligations);
    const tracked = new Map((Array.isArray(raw.obligations) ? raw.obligations : []).map((item) => {
      const candidate = item;
      return [candidate.id, candidate];
    }));
    state.obligations = specs.map((spec) => {
      const previous = tracked.get(spec.id);
      const rawAttempt = previous?.last_attempt && typeof previous.last_attempt === "object" ? previous.last_attempt : null;
      const attempt = rawAttempt && typeof rawAttempt.command === "string" && (rawAttempt.outcome === "success" || rawAttempt.outcome === "failure" || rawAttempt.outcome === "unknown") && typeof rawAttempt.expectation_met === "boolean" ? {
        command: rawAttempt.command.slice(0, 500),
        outcome: rawAttempt.outcome,
        expectation_met: rawAttempt.expectation_met,
        ...Array.isArray(rawAttempt.missing_output) ? { missing_output: rawAttempt.missing_output.filter((item) => typeof item === "string").slice(0, MAX_OUTPUT_MARKERS) } : {},
        ...Array.isArray(rawAttempt.forbidden_output) ? { forbidden_output: rawAttempt.forbidden_output.filter((item) => typeof item === "string").slice(0, MAX_OUTPUT_MARKERS) } : {}
      } : null;
      return {
        ...spec,
        status: previous?.status === "satisfied" && attempt?.expectation_met ? "satisfied" : "pending",
        ...previous?.status === "satisfied" && attempt?.expectation_met && typeof previous.satisfied_by === "string" ? { satisfied_by: previous.satisfied_by.slice(0, 500) } : {},
        ...previous?.status === "satisfied" && attempt?.expectation_met && Number.isSafeInteger(previous.satisfied_at_edit) ? { satisfied_at_edit: previous.satisfied_at_edit } : {},
        ...attempt ? { last_attempt: attempt } : {}
      };
    });
    return state;
  } catch {
    return emptyState();
  }
}
function savePipelineState(sessionId, state) {
  try {
    mkdirSync3(stateDir(), { recursive: true });
    sweep(stateDir());
    writeFileSync(stateFile(sessionId), JSON.stringify(state));
  } catch {
  }
}
function sessionsSeenSince(since) {
  try {
    return readdirSync(stateDir()).filter((f) => f.endsWith(".json")).filter((f) => {
      try {
        return statSync(join2(stateDir(), f)).mtimeMs >= since;
      } catch {
        return false;
      }
    }).map((f) => f.slice(0, -5));
  } catch {
    return [];
  }
}
function stateFile(sessionId) {
  return join2(stateDir(), `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
}

// src/integrations/milestone.ts
import { execFileSync as execFileSync2 } from "node:child_process";
var wait = (why) => ({ committed: false, line: `memory not committed: ${why}` });
function trackedChanges(root) {
  try {
    const git = (...args) => execFileSync2(
      "git",
      ["-C", root, ...args],
      { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], timeout: 2e4, maxBuffer: 64 * 1024 * 1024 }
    );
    const out = git("status", "--porcelain=v1", "-z", "--untracked-files=no", "--no-renames");
    return { prefix: git("rev-parse", "--show-prefix").trim(), changes: out.split("\0").filter(Boolean).map((row) => ({ staged: row[0] !== " ", path: row.slice(3) })) };
  } catch {
    return { prefix: "", changes: null };
  }
}
function contents(paths) {
  const n = /* @__PURE__ */ new Map();
  for (const p of paths) {
    const kind = p.includes("/") ? p.split("/")[0] : "settings";
    n.set(kind, (n.get(kind) ?? 0) + 1);
  }
  return [...n].sort(([a], [b]) => a.localeCompare(b)).map(([kind, count]) => `${count} ${kind}`).join(", ");
}
function commitMilestone(store, root, label) {
  const dir = hunchPaths(root).hunch;
  const policy = readAutoCommitPolicy(dir);
  if (policy.kind !== "milestones") return wait(`.hunch/config.json doesn't set "auto_commit": "milestones" (hunch quiet --apply --style milestones sets it)`);
  if (!store.autoCommit) return wait("auto-commit is off on this machine");
  if (process.env.HUNCH_SYNC || process.env.CI && process.env.CI !== "false") return wait("this is a hook or CI run");
  const changed = hunchDirChangedPaths(dir);
  if (!changed) return wait("git can't answer here");
  if (!changed.all.length) return { committed: false, line: "nothing to commit: no memory changed" };
  const unsettled = gitHeadUnsettled(root);
  if (unsettled) return wait(unsettled === "detached-head" ? "no branch is checked out" : "a merge, rebase or similar is in progress");
  const branch = checkedOutBranch(root);
  if (policy.deny.includes(branch)) return wait(`auto_commit.milestones in .hunch/config.json excludes "${branch}"`);
  if (!policy.allow.includes(branch) && publicBranchHold(dir)) return wait(`"${branch}" is the default or a deployment branch (list it in auto_commit.milestones in .hunch/config.json to allow it)`);
  const { prefix, changes: tracked } = trackedChanges(root);
  if (!tracked) return wait("git can't answer here");
  if (tracked.some((c) => c.staged)) return wait("you have staged files");
  if (tracked.some((c) => !c.path.startsWith(`${prefix}.hunch/`))) return wait("your own work isn't committed yet");
  const what = contents([...changed.all]);
  const title = label?.replace(/\s+/g, " ").trim().slice(0, 72);
  if (!commitAndPushHunch(dir, `hunch: milestone${title ? ` - ${title}` : ""} (${what})`, { push: false })) return wait("git didn't take the commit; the files are still in .hunch/");
  reconcileHeldCaptures(dir);
  return { committed: true, line: `memory committed at this milestone (${what}); not pushed` };
}
function milestoneAfterTask(store, root, taskId, by) {
  try {
    if (readAutoCommitPolicy(hunchPaths(root).hunch).kind !== "milestones") return null;
    const { task, check } = summarizeTaskReport(root, taskId);
    if (task.state !== "completed" || (by === "host" ? check?.state !== "passed" : !!check && check.state !== "passed")) return null;
    return commitMilestone(store, root);
  } catch {
    return null;
  }
}

// src/core/verifyLauncher.ts
import { existsSync as existsSync2 } from "node:fs";
import { dirname as dirname2, join as join3 } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
function runningNodeOnPath(path = process.env.PATH ?? "", execPath = process.execPath) {
  const strip = (p) => p.replace(/^"|"$/g, "").replace(/[\\/]+$/, "");
  const key = (p) => strip(p).replace(/\//g, "\\").toLowerCase();
  const dir = key(dirname2(execPath));
  for (const entry of path.split(";")) {
    if (!entry) continue;
    if (!["node.exe", "node.cmd", "node.bat", "node.ps1", "node"].some((n) => existsSync2(join3(strip(entry), n)))) continue;
    return key(entry) === dir;
  }
  return false;
}
function verificationLauncher() {
  return verificationLauncherFor(import.meta.url, (specifier) => import.meta.resolve(specifier));
}
function verificationLauncherFor(metaUrl, resolve3, platform = process.platform, nodeOnPath = platform === "win32" && runningNodeOnPath()) {
  const dev = metaUrl.endsWith(".ts");
  const entry = fileURLToPath(new URL(`../cli/index.${dev ? "ts" : "js"}`, metaUrl));
  const loader = dev ? resolve3("tsx") : null;
  const argv = [process.execPath, ...loader ? ["--import", loader.startsWith("file:") ? loader : pathToFileURL(loader).href] : [], entry];
  const win = platform === "win32";
  const quote = (s) => win ? `'${s.replace(/'/g, "''")}'` : `'${s.replace(/'/g, "'\\''")}'`;
  const rest = argv.slice(1);
  if (win && nodeOnPath && !rest.some((a) => a.includes("'"))) {
    return { argv, shell: ["node", ...rest.map((a) => `'${a}'`)].join(" "), note: "" };
  }
  const note = win ? ` (PowerShell form; in a POSIX shell such as Git Bash drop the leading "& ")` : "";
  return { argv, shell: `${win ? "& " : ""}${argv.map(quote).join(" ")}`, note };
}

// src/core/callerPath.ts
import { existsSync as existsSync3, statSync as statSync2 } from "node:fs";
import { isAbsolute as isAbsolute2, join as join4, posix, relative as relative2 } from "node:path";
var absolute = (p) => isAbsolute2(p) || /^[A-Za-z]:/.test(p);
var fromTop = (prefix, path) => `${prefix.split("/").map(() => "..").join("/")}/${path}`;
var isFile = (p) => {
  try {
    return statSync2(p).isFile();
  } catch {
    return false;
  }
};
function folderInRoot({ root, folder }) {
  if (!folder || !isAbsolute2(folder)) return "";
  const rel = toPosixTarget(relative2(realpathNorm(root), realpathNorm(folder)));
  return !rel || rel === ".." || rel.startsWith("../") || absolute(rel) ? "" : rel;
}
function depth(base, parts) {
  let at = base, n = 0;
  for (const part of parts) {
    at = join4(at, part);
    if (!existsSync3(at)) break;
    n++;
  }
  return n;
}
function callerPath(said, where, as = "file") {
  const keep = { path: said }, raw = said.trim();
  if (!raw || raw.length > 1024 || /[\0\n]/.test(raw) || absolute(raw) || raw.startsWith("private:")) return keep;
  const prefix = folderInRoot(where);
  if (!prefix) return keep;
  const { root } = where;
  if (raw.includes("\\") && process.platform !== "win32" && existsSync3(join4(root, raw))) return keep;
  const flat = raw.replace(/\\/g, "/"), not = flat.startsWith("!") ? "!" : "", body = flat.slice(not.length);
  const fromHere = `${prefix}/${body.replace(/^(?:\.\/+)+/, "")}`;
  if (/^\.\.?(?:\/|$)/.test(body)) {
    const path = posix.normalize(fromHere).replace(/\/\.?$/, "/");
    return path === ".." || path.startsWith("../") ? keep : { path: not + path };
  }
  const parts = body.split("/").filter(Boolean), wild = parts.findIndex((p) => /[*?[{]/.test(p) && !existsSync3(join4(root, p)) && !existsSync3(join4(root, prefix, p)));
  if (!parts.length || wild === 0) return keep;
  const fixed = wild < 0 ? parts : parts.slice(0, wild), name = fixed.join("/");
  if (as === "any" && parts.length === 1 && !body.endsWith("/") && !isFile(join4(root, prefix, name))) return keep;
  const here = existsSync3(join4(root, prefix, name)), top = existsSync3(join4(root, name));
  if (here || top) return here ? { path: not + fromHere, ...top ? { also: fromTop(prefix, body) } : {} } : keep;
  if (parts.length === 1 && (as !== "file" || !body.includes("."))) return keep;
  const folders = wild < 0 ? fixed.slice(0, -1) : fixed, below = depth(join4(root, prefix), folders), above = depth(root, folders);
  if (below < above || folders.length && !below) return keep;
  return { path: not + fromHere, ...folders.length && below === above ? { also: fromTop(prefix, body) } : {} };
}
var takenAs = (found) => {
  const both = found.filter((f) => f.also);
  return both.length ? `Taken from the folder you are in: ${both.map((f) => f.path).join(", ")}. The top of the repository has the same name: say ${both.map((f) => f.also).join(", ")} for that one.` : "";
};
var MAX_LOOKED_AT = 100;
function textFromFolder(text, where) {
  if (!folderInRoot(where)) return text;
  let looked = 0;
  return text.replace(/(?<![\w./\\@:-])(?:\.{1,2}[\\/])*[\w@.-]+(?:[\\/][\w@.()[\]-]+)*(?![\w/\\])/gu, (said) => {
    if (!/[\\/]|\.[a-z]\w{0,7}$/i.test(said) || looked++ > MAX_LOOKED_AT) return said;
    const tail = /[.)\]]+$/.exec(said)?.[0] ?? "", bare = said.slice(0, said.length - tail.length);
    for (const p of tail ? [said, bare] : [said]) {
      const { path } = callerPath(p, where, "any");
      if (path !== p && existsSync3(join4(where.root, path))) return path + (p === said ? "" : tail);
    }
    return said;
  });
}

// src/core/readOnlyCommand.ts
var PLAIN = /* @__PURE__ */ new Set(["ls", "cat", "head", "tail", "wc", "pwd", "echo", "printf", "grep", "egrep", "fgrep", "stat", "du", "df", "diff", "cmp", "cut", "tr", "nl", "basename", "dirname", "realpath", "readlink", "whoami", "uname", "true", "test", "[", "cd", "jq", "which"]);
var GIT = /* @__PURE__ */ new Set(["status", "log", "show", "diff", "rev-parse", "ls-files", "ls-tree", "blame", "cat-file", "merge-base", "describe", "shortlog"]);
function readsOnly(text) {
  const bare = text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "Q").replace(/\d?>&\d|&?\d?>>?\s*\/dev\/null(?=\s|$)/g, "");
  if (/[<>(){}\\]/.test(bare)) return false;
  const words = bare.trim().split(/\s+/);
  const name = words[0];
  if (PLAIN.has(name)) return true;
  if (name === "sed") return /^sed\s+-n\s+(['"]?)[\d,$;p\s]+\1(?:\s+[\w./@-]+)*$/.test(text.replace(/\s*\d?>&\d|\s*\d?>\s*\/dev\/null/g, "")) && !/\s-(?!n\s)/.test(bare);
  if (/\$|(?:^|\s)-[^\s=]*Q/.test(bare) || /['"]-/.test(text)) return false;
  if (name === "rg") return !words.some((w) => w.startsWith("--pre") || w.startsWith("--hostname-bin"));
  if (name === "sort") return !words.some((w) => /^-[^-]*[oT]|^--(?:o|c|t)/.test(w));
  if (name === "find") return !words.some((w) => /^-(?:exec|ok|delete|fprint|fls)/.test(w));
  if (name === "git") {
    let i = 1;
    while (words[i] === "--no-pager" || words[i] === "-C") i += words[i] === "-C" ? 2 : 1;
    return GIT.has(words[i] ?? "") && !words.some((w) => /^--(?:ou|ext|textc)/.test(w));
  }
  return false;
}
function isReadOnlyCommand(command) {
  if (command.length > 4e3 || /`|\$\(|\$\{|\$'/.test(command)) return false;
  const parts = shellSegments(command);
  return !!parts?.length && parts.every((s) => readsOnly(s.text));
}
var WRITES_TOO = /\b(?:build|compile\w*|package|install|format|fmt|codegen|generate)\b|\s--?(?:update|fix|write|apply|accept|bless|snapshot-update|auto-?correct)[\w-]*(?:[=\s]|$)|\s-[uwaA](?:\s|$)|(?:^|\s)\w*UPDATE\w*=|^tsc\b(?!.*\s--noEmit\b)/;
function onlyChecks(command) {
  if (!runsCheck(command)) return false;
  const text = command.replace(/\s*(?:\d?>&\d|&?\d?>>?\s*(?:\/dev\/null|\/tmp\/[\w./-]+)(?=\s|$))/g, "");
  if (/[<>]/.test(text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, ""))) return false;
  return !!shellSegments(text)?.every((s) => s.after !== "&" && (runnerKind(s.text) ? !WRITES_TOO.test(s.text) && !WRITES_TOO.test(program(s.text)) : SETUP.test(s.text) || isReadOnlyCommand(s.text) || /^tee\s+(?:-a\s+)?\/tmp\/[\w./-]+$/.test(s.text)));
}

// src/core/nestedProject.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync as existsSync4, readFileSync as readFileSync4 } from "node:fs";
import { homedir } from "node:os";
import { dirname as dirname3, join as join5, relative as relative3, resolve as resolve2, sep } from "node:path";
var MAX_NESTED = 2;
var MAX_WORDS = 80;
var MAX_COMMAND = 8e3;
var isOurs = (top) => {
  try {
    return /^gitdir:(?!.*[\\/]worktrees[\\/][^\\/]+\s*$).*[\\/]modules[\\/]/.test(readFileSync4(join5(top, ".git"), "utf8"));
  } catch {
    return existsSync4(join5(top, ".git", "hunch"));
  }
};
var hasOwnMemory = (top) => isDir(join5(top, ".hunch")) && !existsSync4(join5(top, ".hunch-removed")) && ["config.json", "manifest.json", "team.json"].some((f) => existsSync4(join5(top, ".hunch", f)));
function nestedAt(root, folder) {
  const top = realpathNorm(root);
  for (let at = realpathNorm(folder); at.startsWith(top.endsWith(sep) ? top : top + sep); at = dirname3(at)) {
    if (existsSync4(join5(at, ".git"))) return isOurs(at) && hasOwnMemory(at) ? at : null;
  }
  return null;
}
function askedNested(root, path) {
  if (!path || path.length > 1024 || /[\n\0]/.test(path) || !/[\\/]/.test(path)) return null;
  const fixed = /[*?{]/.test(path) ? path.slice(0, path.search(/[*?{]/)).replace(/[^\\/]*$/, "") : path;
  const abs = realpathNorm(resolve2(root, toPosixTarget(fixed))), dir = nestedAt(root, abs);
  return dir ? { dir, path: `${toPosixTarget(relative3(dir, abs))}${fixed === path ? "" : `/${path.slice(fixed.length)}`}`.replace(/^\//, "") || "**" } : null;
}
function commandFolders(command, cwd) {
  const out = [];
  let at = cwd, left = MAX_WORDS;
  for (const part of command.slice(0, MAX_COMMAND).split(/&&|\|\||[;|\n]/)) {
    const words = (part.match(/"[^"]*"|'[^']*'|[^\s<>()"']+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ""));
    if (words[0] === "cd" && words[1]) {
      const to = resolve2(at, words[1].replace(/^~(?=\/|$)/, homedir()));
      if (isDir(to)) at = to;
      continue;
    }
    if (words[0]) out.push(at);
    for (const w of words) if (left-- > 0 && !w.startsWith("-") && w.length < 400 && /^[\w@.~-]*[\\/]|^\w[\w.-]*$/.test(w)) {
      const p = resolve2(at, w);
      out.push(isDir(p) ? p : dirname3(p));
    }
  }
  return out;
}
function nestedProjects(root, evt) {
  const before = evt.hook_event_name === "PreToolUse";
  if (!before && evt.hook_event_name !== "PostToolUse" && evt.hook_event_name !== "PostToolUseFailure") return [];
  const shell = evt.tool_name === "Bash" || evt.tool_name === "PowerShell", input = evt.tool_input, cwd = evt.cwd ?? root;
  let folders;
  if (shell) folders = typeof input?.command === "string" && !(before && isReadOnlyCommand(input.command)) ? commandFolders(input.command, cwd) : [];
  else if (before !== (evt.tool_name === "Read")) folders = [...(input?.patch_files ?? []).flatMap((f) => [f.path, f.moved_to]), input?.file_path].filter((p) => !!p).map((p) => dirname3(resolve2(root, p)));
  else return [];
  return [...new Set([...new Set(folders)].map((f) => nestedAt(root, f)).filter((d) => !!d))].slice(0, MAX_NESTED);
}
var nestedSession = (session, dir) => session && `${session.slice(0, 60)}-${createHash2("sha256").update(dir).digest("hex").slice(0, 12)}`;
function answeredAlready(evt, dir, aside) {
  const started = process.env.CLAUDE_PROJECT_DIR;
  if (!evt.session_id || !evt.tool_use_id || !(aside || process.env.HUNCH_BY_PLUGIN && started && nestedAt(started, dir))) return false;
  return injectionMode(evt.session_id, `nested:${evt.hook_event_name}:${evt.tool_use_id}:${realpathNorm(dir)}`, "1") === "delta";
}
async function inNested(root, dir, ask) {
  const cwd = process.cwd(), started = process.env.CLAUDE_PROJECT_DIR;
  try {
    process.chdir(dir);
    process.env.CLAUDE_PROJECT_DIR = started ?? root;
    await ask();
  } finally {
    process.chdir(cwd);
    if (started === void 0) delete process.env.CLAUDE_PROJECT_DIR;
  }
}

export {
  commitMilestone,
  milestoneAfterTask,
  snapshotDeliveredRecords,
  currentSource,
  trackedSource,
  runReportConformance,
  observeHostCheck,
  DEFAULT_CHECK_TIMEOUT_MS,
  MAX_CHECK_TIMEOUT_MS,
  runReportCheck,
  publicTaskReport,
  writeTaskReportHtml,
  renderRecalledLine,
  renderTaskReport,
  renderTaskNotice,
  verificationLauncher,
  verificationLauncherFor,
  persistTaskRecord,
  mergeDurableTaskSummaries,
  folderInRoot,
  callerPath,
  takenAs,
  textFromFolder,
  isReadOnlyCommand,
  onlyChecks,
  askedNested,
  nestedProjects,
  nestedSession,
  answeredAlready,
  inNested,
  taskSelectionSupplements,
  buildTaskRankingQuery,
  compileExecutableProbes,
  armExecutionObligations,
  beforeEditProbeVerdict,
  executionObligationBrief,
  environmentExecutionObligations,
  environmentExecutableProbes,
  isProductPath,
  onPrompt,
  onEdit,
  afterCommit,
  onBackgroundResult,
  onCommand,
  onSkill,
  proofCheckpoint,
  PIPELINE_LOOP,
  unverifiedNag,
  stopVerdict,
  pipelineEnabled,
  quietEmptyEnabled,
  loopEnabled,
  MAX_SHELL_WRITTEN,
  MAX_COMMITTED_HITS,
  noteHeld,
  answeredBefore,
  loadPipelineState,
  savePipelineState,
  sessionsSeenSince
};
