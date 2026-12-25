import { createHash } from "node:crypto";
import { execFile, execFileSync, spawn } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { canonicalReportRoot } from "./taskReportPaths.js";
import { resolveSpawnCommand } from "./spawnCommand.js";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import { analyzeDiff } from "../extractors/diff.js";
import { readGate } from "../extractors/git.js";
import { assertCompleteRepoScan, scanRepo } from "../extractors/indexer.js";
import { checkConformance, type ConformanceGraph } from "./conformance.js";
import { ChangeContent, strongestMatch } from "./changeContent.js";
import { effectiveForbids } from "./constraintmatch.js";
import type { DeliveryEnvelope } from "./delivery.js";
import { observedCheck } from "./observedCheck.js";
import { ReportCheckSchema, recordObservedCheck, groundingDeliveries, ReportRecordSchema, beginReportCheck, readTaskReport, recordReportCheck, recordReportConformance, reportHash, type ReportCheck, type ReportConformance, type ReportRecord } from "./taskReport.js";

export function snapshotDeliveredRecords(store: HunchStore, envelope: DeliveryEnvelope): ReportRecord[] {
  const records: ReportRecord[] = [];
  for (const item of envelope.delivered) {
    const record = store.allRecs(item.kind === "relationships" ? "edges" : item.kind).find(r => r.id === item.record_id);
    if (!record) continue;
    const raw = record as unknown as Record<string, unknown>;
    const text = (...keys: string[]) => keys.map(k => raw[k]).find(v => typeof v === "string") as string | undefined;
    const candidate = ReportRecordSchema.safeParse({
      record_id: item.record_id, kind: item.kind, content_hash: reportHash(record),
      title: (text("title", "statement", "name", "reason") ?? item.record_id).slice(0, 500),
      lesson: (text("decision", "statement", "description", "root_cause", "reason", "title", "name") ?? item.record_id).slice(0, 12_000),
      recorded_at: text("date", "created_at", "observed_at", "valid_from") ?? null,
    });
    if (candidate.success) records.push(candidate.data);
  }
  return records;
}

export interface ReportSnapshot { hash: string | null; limitations: string[] }
/** Bounded source snapshot, not a committed change proof. Ignored files and
 * Hunch's own memory/cache are excluded and explicitly disclosed. */
export function reportSourceSnapshot(root: string): ReportSnapshot {
  return snapshotWithEntries(root).snapshot;
}

const SNAPSHOT_LIMITATIONS = ["Git-ignored files, Hunch memory/cache, and external dependencies are outside this source snapshot."];
const SNAPSHOT_UNAVAILABLE = "A complete bounded source snapshot was unavailable; no current-change verification is claimed.";

type SnapshotEntry = [string, string | null, number];
/** A complete snapshot's per-path parts, kept so a few paths can be re-hashed. */
interface SnapshotParts { base: string; entries: SnapshotEntry[]; sizes: number[] }

/** One path's entry and the bytes it counts against the limit; throws where the
 *  snapshot is unavailable. */
function snapshotEntry(base: string, path: string): { entry: SnapshotEntry; size: number } {
  const file = resolve(base, path);
  const rel = relative(base, file);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\")) throw new Error("source path escapes repository");
  let stat;
  try { stat = lstatSync(file); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return { entry: [path, null, 0], size: 0 }; throw e; }
  const parent = relative(base, realpathSync(dirname(file)));
  if (isAbsolute(parent) || parent === ".." || parent.startsWith("../") || parent.startsWith("..\\")) throw new Error("source parent escapes repository");
  if (stat.isSymbolicLink()) return { entry: [path, reportHash(readlinkSync(file)), 0o120000], size: 0 };
  if (!stat.isFile()) throw new Error("submodules or non-file sources require separate verification");
  if (stat.size > 8_000_000) throw new Error("source bytes exceed snapshot limit");
  const content = readFileSync(file);
  const after = lstatSync(file);
  if (stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs || stat.size !== after.size || content.length !== stat.size) throw new Error("source changed during snapshot");
  return { entry: [path, `sha256:${createHash("sha256").update(content).digest("hex")}`, stat.mode & 0o111], size: stat.size };
}

/** The running byte total only grows, so checking it after every file (as the walk
 *  does) and checking the final total reject the same snapshots. */
function snapshotOf(parts: SnapshotParts): ReportSnapshot {
  if (parts.sizes.reduce((a, b) => a + b, 0) > 64_000_000) throw new Error("source bytes exceed snapshot limit");
  return { hash: reportHash(parts.entries), limitations: SNAPSHOT_LIMITATIONS };
}

function snapshotWithEntries(root: string): { snapshot: ReportSnapshot; parts: SnapshotParts | null } {
  try {
    const base = canonicalReportRoot(root);
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
    for (const key of Object.keys(env)) if (key.startsWith("GIT_") && key !== "GIT_OPTIONAL_LOCKS") delete env[key];
    const paths = execFileSync("git", ["-C", base, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { env, timeout: 5_000, maxBuffer: 4_000_000 }).toString("utf8").split("\0").filter(Boolean);
    const sorted = [...new Set(paths)].sort();
    if (sorted.length > 20_000) throw new Error("source file count exceeds snapshot limit");
    const parts: SnapshotParts = { base, entries: [], sizes: [] };
    let bytes = 0;
    for (const path of sorted) {
      if (path.split("/").some(p => p === ".hunch" || p === ".hunch-cache" || p === ".git")) continue;
      const { entry, size } = snapshotEntry(base, path);
      bytes += size;
      if (bytes > 64_000_000) throw new Error("source bytes exceed snapshot limit");
      parts.entries.push(entry);
      parts.sizes.push(size);
    }
    return { snapshot: snapshotOf(parts), parts };
  } catch {
    return { snapshot: { hash: null, limitations: [...SNAPSHOT_LIMITATIONS, SNAPSHOT_UNAVAILABLE] }, parts: null };
  }
}

/** File names a memory flush rewrites in the working tree (the grounding docs,
 *  src/integrations/providers.ts groundingTargets). Everything else it writes is under
 *  .hunch/, .hunch-cache/ or .git/, which the snapshot excludes. */
const FLUSH_REWRITTEN_NAMES = new Set(["claude.md", "agents.md", "copilot-instructions.md", "hunch.mdc", "hunch.md"]);

/** `parts` with every entry a flush may have rewritten hashed again, or null where the
 *  re-hash fails (the caller then hashes fresh). Matching by file name (any directory,
 *  any case) can only re-hash more paths than were written. */
function rehashFlushRewrites(parts: SnapshotParts): { parts: SnapshotParts; hash: string | null } | null {
  try {
    const next: SnapshotParts = { base: parts.base, entries: [...parts.entries], sizes: [...parts.sizes] };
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

/** The current source of `root` for report readers, as a resolver that also hashes the
 *  sibling worktree a check ran in (its `work_root`). Each tree is hashed at most once. */
export function currentSource(root: string): (dir?: string) => string | null {
  return trackedSource(root);
}

/** A currentSource resolver that can follow a memory flush. `refresh()` makes it answer
 *  what a fresh currentSource would, when the only tree writes since were a memory
 *  flush's: the `root` snapshot keeps its path list and has its grounding-doc entries
 *  hashed again. A `root` snapshot that was unavailable, or whose re-hash fails, is
 *  dropped and taken fresh on the next read; other trees are always taken fresh. Call
 *  it after every flush, so each later reader (the next record, the Stop card) sees
 *  the tree as that flush left it. */
export interface TrackedSource {
  (dir?: string): string | null;
  refresh(): void;
}
export function trackedSource(root: string): TrackedSource {
  const seen = new Map<string, string | null>();
  let rootParts: SnapshotParts | null = null;
  const resolver = ((dir = root) => {
    if (!seen.has(dir)) {
      const taken = snapshotWithEntries(dir);
      if (dir === root) rootParts = taken.parts;
      seen.set(dir, taken.snapshot.hash);
    }
    return seen.get(dir)!;
  }) as TrackedSource;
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

/** Evaluate every delivered lesson's DECLARED rule against the files this task
 * changed (working tree vs HEAD). Deterministic and Hunch-owned: the agent
 * neither chooses the rule nor submits the verdict. A constraint is judged by its
 * forbids matcher over the added lines of its scoped changed files; a decision by
 * its conformance predicates over the current working graph, and only when a
 * predicate's subject lives in a changed file. Everything else stays
 * `not-exercised` or `unavailable` — never "satisfied" by file overlap. */
export function runReportConformance(root: string, store: HunchStore, taskId: string): ReportConformance[] {
  const report = readTaskReport(root, taskId);
  if (report.task.state !== "open" && report.task.closed_by !== "host") throw new Error("cannot evaluate rules for a closed task");
  const delivered = [...new Map(groundingDeliveries(report.deliveries).flatMap(d => d.records).filter(r => r.kind === "constraints" || r.kind === "decisions").map(r => [`${r.kind}:${r.record_id}:${r.content_hash}`, r])).values()];
  if (!delivered.length) return [];
  const before = reportSourceSnapshot(root).hash;
  const { files, gate } = readGate({ working: true }, root);
  const changed = new Set(files);
  const content = new ChangeContent(analyzeDiff(gate.diff).changes, gate.texts);
  const unread = new Set(gate.unreadFiles ?? []);
  let graph: ConformanceGraph | null | undefined;
  const workingGraph = (): ConformanceGraph | null => {
    if (graph !== undefined) return graph;
    try { const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } }); assertCompleteRepoScan(scan); graph = { symbols: scan.symbols, edges: scan.edges }; }
    catch { graph = null; }
    return graph;
  };
  const results: ReportConformance[] = [];
  for (const record of delivered) {
    const base = { source: "local-rule-check" as const, record_id: record.record_id, kind: record.kind as "constraints" | "decisions", content_hash: record.content_hash, snapshot: null };
    const note = (rule: ReportConformance["rule"], outcome: ReportConformance["outcome"], detail: string, scoped: string[] = []) =>
      results.push({ ...base, rule, outcome, files: scoped.slice(0, 64), detail: detail.slice(0, 1000) });
    if (record.kind === "constraints") {
      const constraint = store.allRecs("constraints").find(c => c.id === record.record_id);
      if (!constraint || reportHash(constraint) !== record.content_hash) { note("constraint-forbids", "unavailable", "The delivered record revision is no longer the stored revision; the rule of a different revision is not evaluated."); continue; }
      const forbids = effectiveForbids(constraint);
      if (!forbids) { note("constraint-forbids", "unavailable", "This constraint declares no forbids matcher; a scope-only rule cannot be verified deterministically."); continue; }
      const scoped = files.filter(f => store.checkConstraints(f).some(c => c.id === constraint.id));
      if (!scoped.length) { note("constraint-forbids", "not-exercised", "No changed file falls in this constraint's scope."); continue; }
      if (gate.incomplete || scoped.some(f => unread.has(f))) { note("constraint-forbids", "unavailable", "The complete working diff could not be read; added lines were not fully inspected.", scoped); continue; }
      const hits = content.judge(forbids, constraint.scope, scoped).broken;
      const match = hits.length ? strongestMatch(hits) : null;
      if (match) note("constraint-forbids", "violated", `Added code trips the ${match.tier} rule: ${match.evidence.slice(0, 3).join("; ")}`, scoped);
      else note("constraint-forbids", "satisfied", `Added lines in ${scoped.length} scoped file(s) trip none of the forbidden ${[forbids.deps.length && "dependencies", forbids.symbols.length && "symbols", forbids.patterns.length && "patterns"].filter(Boolean).join("/")}.`, scoped);
      continue;
    }
    const decision = store.allRecs("decisions").find(d => d.id === record.record_id);
    if (!decision || reportHash(decision) !== record.content_hash) { note("decision-conformance", "unavailable", "The delivered record revision is no longer the stored revision; the predicates of a different revision are not evaluated."); continue; }
    if (!decision.conformance?.length) { note("decision-conformance", "unavailable", "This decision declares no conformance predicate; its intent cannot be verified deterministically."); continue; }
    const current = workingGraph();
    if (!current) { note("decision-conformance", "unavailable", "The working source graph could not be scanned completely; no predicate result is claimed."); continue; }
    const subjects = decision.conformance.map(p => p.subject);
    const exercised = current.symbols.filter(s => changed.has(s.file) && subjects.some(ref => ref === s.id || ref === s.name || (ref.includes(":") && s.name === ref.slice(ref.lastIndexOf(":") + 1) && (s.file === ref.slice(0, ref.lastIndexOf(":")) || s.file.endsWith("/" + ref.slice(0, ref.lastIndexOf(":")))))));
    if (!exercised.length) { note("decision-conformance", "not-exercised", "No predicate subject is defined in a changed file."); continue; }
    const verdicts = checkConformance(store, { graph: current }).filter(r => r.decision === decision.id);
    if (!verdicts.length) { note("decision-conformance", "unavailable", "The decision is not in force; its predicates are not evaluated."); continue; }
    const scoped = [...new Set(exercised.map(s => s.file))].sort();
    const failed = verdicts.filter(v => !v.satisfied);
    if (failed.length) note("decision-conformance", "violated", failed.map(v => v.detail).join("; "), scoped);
    else note("decision-conformance", "satisfied", verdicts.map(v => v.detail).join("; "), scoped);
  }
  const after = reportSourceSnapshot(root).hash;
  const snapshot = before !== null && before === after ? before : null;
  return results.map(result => {
    const value: ReportConformance = { ...result, snapshot, ...(snapshot === null ? { detail: `${result.detail} Source changed during evaluation, so this result is not bound to a current snapshot.`.slice(0, 1000) } : {}) };
    recordReportConformance(root, taskId, value);
    return value;
  });
}

/** Keep the result of a check the agent ran the normal way. The source is read once, after
 * the command: the host reports no start. Returns whether anything was recorded. */
export function observeHostCheck(root: string, workRoot: string, taskId: string, command: string, outcome: { status: "success" | "failure" | "unknown"; output: string }, callId?: string): boolean {
  const seen = observedCheck(command, outcome);
  if (!seen) return false;
  const source = reportSourceSnapshot(workRoot);
  const exit = /\bexit code (\d{1,3})\b/i.exec(outcome.output.slice(0, 200))?.[1];
  recordObservedCheck(root, taskId, {
    label: seen.command, command: [seen.command],
    exit_code: seen.passed ? 0 : seen.basis === "exit-status" && exit ? Number(exit) : null,
    output_hash: reportHash(outcome.output), before_snapshot: source.hash, after_snapshot: source.hash,
    snapshot_limitations: [...source.limitations, seen.basis === "summary"
      ? "Run by the agent; the result comes from the test summary, because the shell hid the exit status."
      : "Run by the agent; the host reported the result and the source was read after the command."],
    timed_out: false, ...(workRoot !== root ? { work_root: workRoot } : {}), source: "host-observed",
  }, callId);
  return true;
}

/** Two minutes turned passing suites into recorded timeouts (#268), but the
 * default must also stay under the agent host's 10-minute shell cap: a check
 * that outlives the cap is moved to the background and waited on again (#42).
 * Targeted tests fit; a full suite is CI's job and takes --timeout. */
export const DEFAULT_CHECK_TIMEOUT_MS = 8 * 60_000;
export const MAX_CHECK_TIMEOUT_MS = 6 * 60 * 60_000;
/** After the command itself exits, everything it wrote is already in the pipe; the window only lets those buffered chunks be read before settling. */
const EXIT_DRAIN_MS = 500;
/** A deliberately explicit command wrapper. The caller chooses the command;
 * reports never execute commands automatically to validate submitted claims. */
export async function runReportCheck(root: string, taskId: string, command: string[], label: string, timeoutMs = DEFAULT_CHECK_TIMEOUT_MS, options: {
  signal?: AbortSignal;
  onStdout?: (chunk: Buffer) => void;
  onStderr?: (chunk: Buffer) => void;
  /** Where the command runs and whose source is snapshotted, when the task's
   *  ledger lives in a sibling worktree of the same repository (the hook opened
   *  the task at the main checkout, the agent works in a linked one). */
  workRoot?: string;
} = {}): Promise<ReportCheck> {
  // A full suite can legitimately run for half an hour (fnd_70dd5c4034); the
  // bound exists so an abandoned runner cannot hold a task open indefinitely.
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_CHECK_TIMEOUT_MS) throw new Error(`verification timeout must be between 1 and ${MAX_CHECK_TIMEOUT_MS} ms`);
  options.signal?.throwIfAborted();
  const task = readTaskReport(root, taskId).task;
  if (task.state !== "open" && task.closed_by !== "host") throw new Error("cannot verify a closed task");
  const workRoot = options.workRoot ?? root;
  const before = reportSourceSnapshot(workRoot);
  // Validate sensitive arguments before executing or writing anything.
  ReportCheckSchema.parse({ label, command, exit_code: null, output_hash: reportHash(""), before_snapshot: before.hash, after_snapshot: null, snapshot_limitations: before.limitations, timed_out: false, source: "local-command-runner" });
  const checkId = beginReportCheck(root, taskId, label, timeoutMs);
  const result = await new Promise<{ code: number | null; timedOut: boolean; cancelled: boolean; hash: string }>((resolveResult) => {
    // Windows launchers (npx.cmd, npm.cmd, other .cmd/.bat shims) cannot be spawned
    // without a shell; resolve them first so a check actually runs instead of
    // silently recording exit_code null (fnd: every Windows card said "no result").
    const stdout = createHash("sha256"), stderr = createHash("sha256");
    const launchFailure = (error: unknown) => {
      // A launch failure is a result the user must see (ENOENT is the common
      // one); it is hashed like any other stderr and streamed to the caller.
      const text = error instanceof Error ? error.message : String(error);
      return Buffer.from(`hunch: could not start ${JSON.stringify(command[0])}: ${text}\n`);
    };
    const started = (() => {
      try {
        const resolved = resolveSpawnCommand(command);
        return spawn(resolved.file, resolved.args, { cwd: workRoot, shell: false, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32", windowsVerbatimArguments: resolved.windowsVerbatimArguments === true });
      } catch (error) {
        // An argument the launcher cannot carry, or a synchronous spawn refusal
        // (EINVAL for a batch file), is the same visible failure as ENOENT.
        return launchFailure(error);
      }
    })();
    if (Buffer.isBuffer(started)) {
      stderr.update(started); options.onStderr?.(started);
      resolveResult({ code: null, timedOut: false, cancelled: false, hash: reportHash({ stdout: stdout.digest("hex"), stderr: stderr.digest("hex") }) });
      return;
    }
    const child = started;
    let timedOut = false, cancelled = false, settled = false;
    let cleanupTimer: ReturnType<typeof setTimeout> | undefined, drainTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      if (drainTimer) clearTimeout(drainTimer);
      child.stdout.destroy(); child.stderr.destroy();
      // Windows taskkill produces exit code 1. That is the runner terminating
      // the process, not an independently observed command result.
      resolveResult({ code: timedOut || cancelled ? null : code, timedOut, cancelled, hash: reportHash({ stdout: stdout.digest("hex"), stderr: stderr.digest("hex") }) });
    };
    const stopTree = () => {
      if (settled || cleanupTimer) return;
      if (child.pid) {
        if (process.platform === "win32") execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { timeout: 1_000, windowsHide: true }, () => {});
        else { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } }
      }
      // A descendant can detach or inherit pipes. Always bound settlement even
      // if the OS cannot confirm process-tree cleanup; timed-out is never pass.
      cleanupTimer = setTimeout(() => settle(null), 1_200);
    };
    const cancel = () => { cancelled = true; stopTree(); };
    const timer = setTimeout(() => {
      timedOut = true;
      stopTree();
    }, timeoutMs);
    // Separate streaming digests are stable across stdout/stderr chunk ordering.
    child.stdout.on("data", chunk => { if (!settled) { stdout.update(chunk); options.onStdout?.(chunk); } });
    child.stderr.on("data", chunk => { if (!settled) { stderr.update(chunk); options.onStderr?.(chunk); } });
    child.once("error", (error) => {
      const message = launchFailure(error);
      if (!settled) { stderr.update(message); options.onStderr?.(message); }
      settle(null);
    });
    // `close` waits for EVERY holder of the stdio pipes; a command that leaves a
    // helper inheriting stdout (dev server, watcher) and exits 0 would otherwise
    // burn the whole budget and be recorded as a timeout (#304). The command's own
    // `exit` is the result; settle on it after a short drain of the buffered output.
    child.once("exit", code => {
      if (settled) return;
      // The command finished inside its budget; the drain window is not part of it.
      if (code !== null && !timedOut) clearTimeout(timer);
      drainTimer = setTimeout(() => settle(code), EXIT_DRAIN_MS);
    });
    child.once("close", code => settle(code));
    options.signal?.addEventListener("abort", cancel, { once: true });
    if (options.signal?.aborted) cancel();
  });
  const after = reportSourceSnapshot(workRoot);
  const check: ReportCheck = { check_id: checkId, label, command, exit_code: result.code, output_hash: result.hash, before_snapshot: before.hash, after_snapshot: after.hash,
    snapshot_limitations: [...new Set([...before.limitations, ...after.limitations])], timed_out: result.timedOut, cancelled: result.cancelled,
    ...(workRoot !== root ? { work_root: workRoot } : {}), source: "local-command-runner" };
  recordReportCheck(root, taskId, check);
  return check;
}
