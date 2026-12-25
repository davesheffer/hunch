import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { verificationLauncherFor } from "../core/verifyLauncher.js";
import { milestoneAfterTask } from "../integrations/milestone.js";
import { TaskIdSchema, ReportClaimSchema, LessonReferenceSchema, finishReportTask, inferConsultedClaims, listReportTasks, readTaskReport, readLessonHistory, recordReportClaim, resolveBareClaim, reportPresentationEnabled, startReportTask } from "../core/taskReport.js";
import { persistTaskRecord } from "../core/taskRecord.js";
import { DEFAULT_CHECK_TIMEOUT_MS, currentSource, runReportConformance } from "../core/taskReportEvidence.js";
import { renderTaskReport, writeTaskReportHtml } from "../core/taskReportRender.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { usesHunch } from "../core/repoProfile.js";
import type { HunchStore } from "../store/hunchStore.js";

function applicationReferences(report: ReturnType<typeof readTaskReport>) {
  return report.deliveries.flatMap(d => d.records.map(r => ({ occurrence_id: d.occurrence_id, record_id: r.record_id, content_hash: r.content_hash, title: r.title }))).slice(-100);
}

/** A tool result must fit the host's round-trip. The full report (every
 * envelope's context text, every lesson) belongs to `hunch report --json` and
 * the HTML view; MCP returns exact identities, verdicts and the card. Bounded
 * by caps first, then by byte size (fnd_53991b877b: an 18-delivery task
 * produced a 101 KB result the host refused). */
export const MCP_REPORT_BYTE_BUDGET = 48_000;
export function boundedTaskReport(report: ReturnType<typeof readTaskReport>, deliveries = 30, recordsPerDelivery = 25) {
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const tail = <T>(items: T[], n: number) => items.slice(Math.max(0, items.length - n));
  return {
    schema: "hunch.task-report-summary/1" as const,
    task: report.task, coverage: report.coverage, content_hash: report.content_hash, unknowns: report.unknowns,
    deliveries: tail(report.deliveries, deliveries).map(d => ({
      occurrence_id: d.occurrence_id, receipt_id: d.receipt_id, at: d.at, envelope_hash: d.envelope_hash,
      delivered: d.envelope.delivered.length, abstention: d.envelope.abstention.active,
      records: d.records.slice(0, recordsPerDelivery).map(r => ({ record_id: r.record_id, kind: r.kind, content_hash: r.content_hash, title: clip(r.title, 160) })),
      more_records: Math.max(0, d.records.length - recordsPerDelivery),
    })),
    claims: tail(report.claims, 20).map(c => ({ ...c, action: clip(c.action, 300) })),
    checks: tail(report.checks, 30).map(c => ({ check_id: c.check_id, label: c.label, command: c.command.map(x => clip(x, 120)), exit_code: c.exit_code, timed_out: c.timed_out, cancelled: c.cancelled ?? false, current: c.current, at: c.at })),
    conformance: tail(report.conformance, 50).map(r => ({ record_id: r.record_id, kind: r.kind, content_hash: r.content_hash, rule: r.rule, outcome: r.outcome, current: r.current, files: r.files.slice(0, 8), detail: clip(r.detail, 240) })),
    saves: tail(report.saves, 30).map(s => ({ event_id: s.event_id, at: s.at, record_id: s.record.record_id, kind: s.record.kind, content_hash: s.record.content_hash, title: clip(s.record.title, 160), home: s.home, operation: s.operation, durability: s.durability })),
    refusals: tail(report.refusals, 30),
    omitted: {
      deliveries: Math.max(0, report.deliveries.length - deliveries), claims: Math.max(0, report.claims.length - 20), checks: Math.max(0, report.checks.length - 30),
      conformance: Math.max(0, report.conformance.length - 50), saves: Math.max(0, report.saves.length - 30), refusals: Math.max(0, report.refusals.length - 30),
    },
    full_report: `hunch report ${report.task.task_id} --json`,
  };
}
export function boundedTaskReportForHost(report: ReturnType<typeof readTaskReport>) {
  // Shrink deterministically until the summary fits; identities are never dropped
  // from what remains, and `omitted` says exactly how much fell off.
  for (const [deliveries, records] of [[30, 25], [10, 10], [5, 5], [1, 5], [1, 1]] as const) {
    const summary = boundedTaskReport(report, deliveries, records);
    if (JSON.stringify(summary).length <= MCP_REPORT_BYTE_BUDGET) return summary;
  }
  const minimal = boundedTaskReport(report, 1, 1);
  return { ...minimal, deliveries: [], omitted: { ...minimal.omitted, deliveries: report.deliveries.length } };
}

/** Reuse the MCP server's installation, not a potentially stale global binary.
 * `src/core/` and `src/mcp/` are siblings, so the relative entry URL is the
 * same from either — but each caller passes ITS OWN import.meta. */
function verificationLauncher(): { argv: string[]; shell: string; note: string } {
  return verificationLauncherFor(import.meta.url, (specifier) => import.meta.resolve(specifier));
}
/** Re-exported so existing imports keep working; the implementation lives in
 * src/core/verifyLauncher.ts because the prompt hook needs it too and a hook
 * must not pull in the MCP SDK. */
export { verificationLauncherFor };

const BareClaimSchema = z.object({ record_id: ReportClaimSchema.shape.record_id, action: ReportClaimSchema.shape.action }).strict();

/** Open (or reopen) a report task and say how to use it. */
export function startTask(root: string, title: string, task_id?: string) {
  let task: ReturnType<typeof startReportTask>;
  try { task = startReportTask(root, title, task_id); }
  catch (error) {
    // A native prompt task already exists under this exact ID (opened by the
    // host hook). Its persisted title is authoritative; a paraphrased title
    // from the model must not fork a second report or fail the start.
    if (!task_id || !/different title/.test((error as Error).message)) throw error;
    task = readTaskReport(root, task_id, currentSource(root)).task;
  }
  const launcher = verificationLauncher();
  // Compact by design (#370): the rules an agent needs to act, and exact
  // identities; scope, title and timestamps stay in `hunch report <id> --json`.
  return { content: [{ type: "text" as const, text: `Task ${task.task_id} · ${task.state}. Pass task_id to hunch_context and every decision/correction/finding capture (a capture is not proof of a commit or push). To claim an application, copy occurrence_id, record_id and content_hash exactly from hunch_report(task_id) application_references, with the action you took; omit applications you did not make. Before the final response, finish with hunch_task (outcome "interrupted" if cut short) and include its contribution card verbatim, Evidence line and agent-reported label included, unless presentation_enabled is false. Never rerun an expensive check only for reporting; missing evidence stays unverified. Checks, with this exact installation (a global hunch may be stale): ${launcher.shell} task verify ${task.task_id} -- <command> [arguments]${launcher.note} Verify with the tests that cover your change (the files you edited and their tests); the full suite is CI's job. The default budget is ${DEFAULT_CHECK_TIMEOUT_MS / 60_000} minutes; --timeout <seconds> before -- is only for when the whole suite is really needed.` }], structuredContent: { task: { task_id: task.task_id, state: task.state }, verification_argv: [...launcher.argv, "task", "verify", task.task_id, "--"] } };
}

export function registerTaskReportTools(server: McpServer, getRoot: () => string, getStore: () => HunchStore): void {
  server.registerTool("hunch_task", {
    title: "Start or finish a task's contribution report",
    description: "Start once per user task, unless the host's prompt hook already opened one — then reuse its task_id. Pass task_id to hunch_context. Finish before your final response and show the returned contribution card without asking; skip finish only when the prompt hook said the stop hook closes the task. A task you started must always be finished. Finishing never implies verification. Not for storing decisions or claiming tests passed; use the CLI task verify wrapper for command results.",
    inputSchema: {
      action: z.enum(["start", "finish"]), task_id: TaskIdSchema.optional(),
      title: z.string().min(1).max(200).optional(),
      outcome: z.enum(["completed", "interrupted"]).optional().describe("\"interrupted\" when cut short."),
      applications: z.array(z.union([ReportClaimSchema, BareClaimSchema])).max(20).optional().describe("Only lessons actually applied: {record_id, action}, or occurrence_id, record_id, content_hash copied exactly from hunch_report(task_id) application_references."),
      cwd: z.string().optional().describe("Actual repository/worktree directory for this task."),
    },
  }, async ({ action, task_id, title, outcome, applications }) => {
    try {
      const root = getRoot();
      if (action === "start") {
        if (!title || applications?.length || outcome) throw new Error("start requires a short task title and no completion evidence");
        return startTask(root, title, task_id);
      }
      if (!task_id) throw new Error("finish requires the exact task_id");
      // A bare claim names a record the task never delivered (printed in the prompt list
      // but left out of its delivery, or simply unknown): skip it and say so on the card,
      // so one unresolvable id cannot abort finish after earlier claims were written.
      const skippedClaims: string[] = [];
      for (const claim of applications ?? []) {
        if ("occurrence_id" in claim) { recordReportClaim(root, task_id, claim); continue; }
        let resolved: ReturnType<typeof resolveBareClaim>;
        try { resolved = resolveBareClaim(root, task_id, claim); } catch (error) {
          if (!/was not delivered in this task/.test(String((error as Error)?.message ?? error))) throw error;
          skippedClaims.push(claim.record_id); continue;
        }
        recordReportClaim(root, task_id, resolved);
      }
      // Hunch's own rule evaluation of the delivered lessons; the agent submits
      // no verdict. Failure is disclosed by the report and never blocks finish.
      if ((outcome ?? "completed") === "completed") { try { runReportConformance(root, getStore(), task_id); } catch { /* unknowns disclose it */ } }
      inferConsultedClaims(root, task_id);
      finishReportTask(root, task_id, outcome ?? "completed");
      // The finished task becomes graph memory through the normal capture path;
      // a failed write is disclosed on the card, never a reason to lose it.
      let graphNote = "";
      try {
        const saved = persistTaskRecord(root, getStore(), task_id);
        if (saved) {
          graphNote = `\nGraph     ${saved.changed ? "saved" : "already saved"} as ${saved.record.id} (${saved.home}${saved.flushed ? `, ${saved.flushed}` : ""})`;
        } else {
          graphNote = "\nGraph     nothing to keep (no observation, or task records disabled)";
        }
      } catch (error) { graphNote = `\nGraph     not saved: ${(error as Error).message}`; }
      const milestone = milestoneAfterTask(getStore(), root, task_id, "agent");
      if (milestone) graphNote += `\nGit       ${milestone.line}`;
      const report = readTaskReport(root, task_id, currentSource(root));
      const show = reportPresentationEnabled(root);
      // The HTML evidence view is rendered on demand (hunch_report(html: true),
      // `hunch report <id> --html`, or the VS Code view); finish writes no file.
      const skippedNote = skippedClaims.length ? `
Claims    not recorded (not delivered in this task): ${skippedClaims.join(", ")}` : "";
      const card = renderTaskReport(report) + graphNote + skippedNote;
      // Compact by design (#370): the card (in structuredContent too — some hosts
      // show only that) and what an agent acts on. Deliveries, checks, conformance
      // and the graph record stay in hunch_report(task_id) / `hunch report <id> --json`.
      return { content: [{ type: "text" as const, text: show ? card : "Task report retained. Automatic presentation is disabled; omit the contribution card from the final response." }], structuredContent: { schema: "hunch.task-finish/1", task_id: report.task.task_id, state: report.task.state, presentation_enabled: show, contribution_card: show ? card : null, full_report: `hunch report ${report.task.task_id} --json` } };
    } catch (error) {
      const message = `Task report unavailable: ${(error as Error).message}`;
      // Some hosts show structuredContent instead of text blocks. Return exact
      // recovery references there as well; never ask an agent to invent a hash.
      let references: ReturnType<typeof applicationReferences> = [];
      if (task_id) { try { references = applicationReferences(readTaskReport(getRoot(), task_id)); } catch {} }
      return { isError: true, content: [{ type: "text" as const, text: message }], structuredContent: { error: message, application_references: references, recovery: "For a real application, copy an exact reference and add the action you took. Do not replace receipt prefixes or substitute a scope hash. For full evidence call hunch_report with the exact task ID." } };
    }
  });
  server.registerTool("hunch_report", {
    title: "Inspect the evidence for Hunch's contribution to a task",
    description: "Read task reports: exact delivered memory, agent-reported applications, observed command results and explicit unknowns, as a bounded summary (identities and verdicts, not envelope text; full report is `hunch report <id> --json`). Supply lesson for exact revision history across tasks. With neither task_id nor lesson, lists recent tasks without guessing which is yours. html writes a local private evidence view. Not a causal impact score, public export, or authority to execute verification commands.",
    inputSchema: { task_id: TaskIdSchema.optional(), lesson: LessonReferenceSchema.optional().describe("Exact kind and record_id, optionally content_hash, for retained appearances across tasks. Partial indexing needs a refresh before pagination."), before: z.number().int().positive().optional(), html: z.boolean().optional(), cwd: z.string().optional() },
  }, async ({ task_id, lesson, before, html }) => {
    try {
      const root = getRoot();
      if (lesson) {
        if (task_id || html) throw new Error("choose lesson history or a task report, not both");
        const history = readLessonHistory(root, lesson, { before });
        return { content: [{ type: "text" as const, text: JSON.stringify(history) }], structuredContent: history as unknown as Record<string, unknown> };
      }
      if (before !== undefined) throw new Error("before requires a lesson reference");
      if (!task_id) {
        if (html) throw new Error("html requires an exact task_id");
        // Opening the ledger creates it, and a read leaves nothing in a repository nobody set up.
        const tasks = usesHunch(root) || existsSync(join(root, ".hunch-cache", "served.db")) ? listReportTasks(root) : [];
        return { content: [{ type: "text" as const, text: tasks.length ? tasks.map(t => `${t.task_id} · ${t.state} · ${t.title}`).join("\n") : "No task reports yet. Start with hunch_task." }], structuredContent: { tasks } };
      }
      const report = readTaskReport(root, task_id, currentSource(root));
      const file = html ? writeTaskReportHtml(root, task_id) : null;
      return { content: [{ type: "text" as const, text: `${renderTaskReport(report)}${file ? `\nLocal evidence view: ${file}` : ""}` }], structuredContent: { ...boundedTaskReportForHost(report), application_references: applicationReferences(report), contribution_card: renderTaskReport(report), report_path: file } as unknown as Record<string, unknown> };
    } catch (error) { return { isError: true, content: [{ type: "text" as const, text: `Invalid: ${(error as Error).message}` }] }; }
  });
}
