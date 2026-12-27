import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  DEFAULT_CHECK_TIMEOUT_MS,
  currentSource,
  renderTaskNotice,
  renderTaskReport,
  verificationLauncher
} from "./shared-EY4XYOQT.js";
import {
  injectionMode,
  sessionNote
} from "./shared-D43OX3CA.js";
import {
  isBareFollowUp,
  stripHostBlocks
} from "./shared-5NCXN4AJ.js";
import {
  aliasReportTask,
  continuationLinks,
  finishReportTask,
  inferConsultedClaims,
  isEmptyTaskReport,
  latestSessionTask,
  readTaskReport,
  recordReportRefusal,
  reportHash,
  reportPresentation,
  reportTaskExists,
  resolveReportTask,
  savedInSession,
  settleAbandonedTasks,
  settleSessionTasks,
  startReportTask
} from "./shared-KABMERLN.js";
import {
  canonicalReportRoot
} from "./shared-VDWQ7ZAE.js";
import {
  isCredentialFreeText
} from "./shared-HMA7YFDM.js";
import {
  findRoot
} from "./shared-RMPEXU5T.js";

// src/core/taskReportHook.ts
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
function promptTaskId(root, sessionId, promptId, agentId = null, provider = "claude") {
  return `htask_${reportHash([canonicalReportRoot(root), provider, sessionId, promptId, agentId]).slice(7, 31)}`;
}
var NATIVE_PROMPT_HOSTS = /* @__PURE__ */ new Set(["claude", "codex", "cursor", "devin"]);
var hasPromptIdentity = (provider) => NATIVE_PROMPT_HOSTS.has(provider);
var HOST_CLOSES_TASK = /* @__PURE__ */ new Set(["claude", "codex", "cursor", "devin"]);
var HOST_REPORTS_CHECKS = /* @__PURE__ */ new Set(["claude", "cursor", "devin"]);
var NATIVE_TASK_TITLE = "Assistant task";
var GENERIC_TASK_TITLES = /* @__PURE__ */ new Set(["Assistant task", "Claude task"]);
var TASK_TITLE_MAX = 72;
function promptTitlesEnabled(root) {
  try {
    return JSON.parse(readFileSync(join(root, ".hunch", "local.json"), "utf8")).taskTitles === "prompt";
  } catch {
    return false;
  }
}
function promptTaskTitle(prompt) {
  if (typeof prompt !== "string") return null;
  const firstLine = prompt.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  const clean = firstLine.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length < 3 || !isCredentialFreeText(clean) || !isCredentialFreeText(prompt.slice(0, 4096))) return null;
  if (clean.length <= TASK_TITLE_MAX) return clean;
  const cut = clean.slice(0, TASK_TITLE_MAX);
  const atWord = cut.lastIndexOf(" ");
  return `${(atWord > TASK_TITLE_MAX / 2 ? cut.slice(0, atWord) : cut).trimEnd()}\u2026`;
}
function nativeHookCwd(root, provider, event) {
  if (!NATIVE_PROMPT_HOSTS.has(provider) || !event.cwd) return null;
  try {
    const physicalRoot = canonicalReportRoot(root);
    if (canonicalReportRoot(findRoot(event.cwd)) === physicalRoot) return physicalRoot;
    if (!process.env.HUNCH_BY_PLUGIN) return null;
    const below = relative(realpathSync(event.cwd), realpathSync(root));
    return below && !below.startsWith("..") && !isAbsolute(below) ? physicalRoot : null;
  } catch {
    return null;
  }
}
function identity(root, provider, event) {
  if (!nativeHookCwd(root, provider, event)) return null;
  for (const value of [event.session_id, event.prompt_id, event.agent_id]) {
    if (value !== void 0 && (!value.length || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value))) return null;
  }
  if (!event.session_id) return null;
  if (!event.prompt_id) return "legacy";
  const id = promptTaskId(root, event.session_id, event.prompt_id, event.agent_id ?? null, provider);
  try {
    return resolveReportTask(root, id);
  } catch {
    return id;
  }
}
function hookReportTaskId(root, provider, event) {
  try {
    const id = identity(root, provider, event);
    if (!id || id === "legacy") return null;
    if (event.agent_id && event.session_id && event.prompt_id && !reportTaskExists(root, id)) {
      const parent = resolveReportTask(root, promptTaskId(root, event.session_id, event.prompt_id, null, provider));
      if (reportTaskExists(root, parent)) return parent;
    }
    return id;
  } catch {
    return null;
  }
}
function startHookReport(root, provider, event, opts) {
  const id = identity(root, provider, event);
  if (!id || id === "legacy") return null;
  const cwd = nativeHookCwd(root, provider, event);
  if (!cwd) return null;
  const cwdLiteral = JSON.stringify(cwd);
  const title = (promptTitlesEnabled(root) ? promptTaskTitle(event.prompt) : null) ?? NATIVE_TASK_TITLE;
  let links = {};
  const sessionKey = hookSessionKey(cwd, provider, event);
  if (sessionKey) {
    links = { session_key: sessionKey };
    try {
      const previous = latestSessionTask(root, sessionKey);
      if (previous && previous.task_id !== id && isNotificationPrompt(event.prompt) && previous.closed_by !== "agent") {
        aliasReportTask(root, id, previous.task_id);
        return sessionTaskInstruction(previous, cwdLiteral, provider, event.session_id, opts);
      }
      const continued = previous && previous.task_id !== id ? continuationLinks(previous) : null;
      if (previous && continued && isBareFollowUp(stripHostBlocks(event.prompt ?? "")) && (previous.state === "open" || previous.closed_by === "host") && !reportTaskExists(root, id)) {
        aliasReportTask(root, id, previous.task_id, true);
        return sessionNote(event.session_id, TOLD_TASK) === previous.task_id ? null : sessionTaskInstruction(previous, cwdLiteral, provider, event.session_id, opts);
      }
      if (continued) links = { ...links, ...continued };
    } catch {
    }
  }
  let task;
  try {
    task = startReportTask(root, title, id, links);
  } catch (error) {
    const existing = readTaskReport(root, id).task;
    if (existing.title !== title && !GENERIC_TASK_TITLES.has(existing.title) && !GENERIC_TASK_TITLES.has(title)) throw error;
    task = existing;
  }
  return sessionTaskInstruction(task, cwdLiteral, provider, event.session_id, opts);
}
var TOLD_TASK = "told-task";
function openTaskInstruction(root, provider, event) {
  const cwd = nativeHookCwd(root, provider, event);
  const key = cwd ? hookSessionKey(cwd, provider, event) : null;
  if (!cwd || !key) return "";
  try {
    const task = latestSessionTask(root, key);
    return task?.state === "open" ? sessionTaskInstruction(task, JSON.stringify(cwd), provider, event.session_id) : "";
  } catch {
    return "";
  }
}
function sessionSaves(root, provider, event) {
  const cwd = nativeHookCwd(root, provider, event);
  const key = cwd ? hookSessionKey(cwd, provider, event) : null;
  try {
    return key ? savedInSession(root, key) : [];
  } catch {
    return [];
  }
}
function settleAbandonedSessions(root, seen) {
  try {
    return settleAbandonedTasks(root, (keys) => {
      const cwd = canonicalReportRoot(root);
      return new Set(seen().flatMap((session) => [...NATIVE_PROMPT_HOSTS].map((provider) => hookSessionKey(cwd, provider, { hook_event_name: "Stop", session_id: session }))).filter((key) => keys.has(key)));
    });
  } catch {
    return [];
  }
}
function sessionTaskInstruction(task, cwdLiteral, provider, sessionId, opts) {
  sessionNote(sessionId, TOLD_TASK, task.task_id);
  if (opts?.minimal) return taskInstruction(task, cwdLiteral, provider, verificationLauncher, "minimal");
  const rules = taskInstruction({ task_id: "htask_" + "0".repeat(24), title: NATIVE_TASK_TITLE }, '"<cwd>"', provider);
  return taskInstruction(task, cwdLiteral, provider, verificationLauncher, injectionMode(sessionId, "prompt-task-rules", rules) === "delta" ? "compact" : "full");
}
var taskClosesItself = (provider) => HOST_CLOSES_TASK.has(provider) && HOST_REPORTS_CHECKS.has(provider);
function taskInstruction(task, cwdLiteral, provider, launcher = verificationLauncher, form = "full") {
  if (taskClosesItself(provider)) {
    return `Hunch task for this prompt: ${task.task_id} (cwd: ${cwdLiteral}); pass both when you record something. It records your test runs and closes by itself.` + (form === "full" ? " Run the tests that cover your change; the full suite is CI's job." : "");
  }
  const head = `Hunch opened this prompt's report: ${task.task_id}. Reuse this exact ID; never open another. Pass task_id and cwd: ${cwdLiteral} to hunch_context and captures.`;
  let verify;
  try {
    const l = launcher();
    if (form === "compact" || form === "minimal") {
      const finishRule = HOST_CLOSES_TASK.has(provider) ? "the stop hook closes it, no finish call needed" : `finish it yourself with hunch_task(action: "finish", task_id, cwd)`;
      const rules = form === "compact" ? "Same rules as this session's first report; " : "";
      const finish2 = form === "compact" ? finishRule : finishRule.charAt(0).toUpperCase() + finishRule.slice(1);
      return `Hunch report for this prompt: ${task.task_id} (cwd: ${cwdLiteral}); use it, not an earlier ID. Never call hunch_task start. Checks: ${l.shell} task verify ${task.task_id} -- <command> [arguments]${l.note ?? ""}. ${rules}${finish2}.`;
    }
    verify = ` Never call hunch_task start for it. Checks: ${l.shell} task verify ${task.task_id} -- <command> [arguments]${l.note ?? ""}. Run the tests that cover your change; the full suite is CI's job (the default budget is ${DEFAULT_CHECK_TIMEOUT_MS / 6e4} min; --timeout <seconds> before -- raises it).`;
  } catch {
    return `${head} Call hunch_task(action: "start", task_id: "${task.task_id}", title: ${JSON.stringify(task.title)}, cwd: ${cwdLiteral}) to obtain verification_argv, and finish with hunch_task(action: "finish", task_id, cwd) before responding and show its card.`;
  }
  const finish = HOST_CLOSES_TASK.has(provider) ? ` The stop hook closes this task and shows its card, so no hunch_task(action: "finish") call is needed.` : ` No stop hook closes this task, so finish it yourself whether or not it used Hunch: call hunch_task(action: "finish", task_id, cwd) before responding and show its card.`;
  return `${head}${verify}${finish}`;
}
function hookSessionKey(cwd, provider, event) {
  return event.session_id ? reportHash([cwd, provider, event.session_id, event.agent_id ?? null]) : null;
}
function isNotificationPrompt(prompt) {
  if (typeof prompt !== "string") return false;
  const firstLine = prompt.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  return /^<task-notification>/i.test(firstLine);
}
function settleHookSession(root, provider, event, options = {}) {
  const cwd = nativeHookCwd(root, provider, event);
  const key = cwd ? hookSessionKey(cwd, provider, event) : null;
  if (!key) return [];
  try {
    return settleSessionTasks(root, key, options);
  } catch {
    return [];
  }
}
function closeHookTask(root, provider, event) {
  let id;
  try {
    id = identity(root, provider, event);
  } catch {
    return [];
  }
  if (!id || id === "legacy") return [];
  const closed = [];
  try {
    const task = readTaskReport(root, id).task;
    if (task.state === "open") {
      inferConsultedClaims(root, id);
      finishReportTask(root, id, "completed", { by: "host" });
    }
    if (task.state !== "interrupted") closed.push(id);
  } catch {
  }
  for (const other of settleHookSession(root, provider, event, { keepId: id })) if (!closed.includes(other)) closed.push(other);
  return closed;
}
function stopHookReport(root, provider, event, source) {
  const mode = reportPresentation(root);
  if (mode === "off") return null;
  const id = identity(root, provider, event);
  if (!id) return null;
  if (id === "legacy") return mode === "on" ? null : { systemMessage: "Hunch hook active. This host version does not provide an exact prompt identifier, so contribution for this response is unverified. Explicit task reports remain available with hunch report." };
  try {
    if (mode !== "full" && !reportTaskExists(root, id)) return null;
    const report = readTaskReport(root, id, source ?? currentSource(root));
    if (isEmptyTaskReport(report)) return null;
    const text = mode === "full" ? renderTaskReport(report) : renderTaskNotice(report);
    return text && (mode === "full" || injectionMode(event.session_id, `notice:${id}`, text) === "full") ? { systemMessage: text } : null;
  } catch {
    return { systemMessage: `Hunch report unavailable for ${id}. Contribution is unverified; inspect with hunch report ${id}.` };
  }
}
function observeHookDenial(root, provider, event, target, denial) {
  try {
    const taskId = hookReportTaskId(root, provider, event);
    const recordId = denial.event.kind === "constraint" ? denial.event.constraint : denial.event.decision;
    if (!taskId || !recordId) return;
    recordReportRefusal(root, taskId, { source: "native-edit-gate", outcome: "denial-emitted", kind: denial.event.kind, record_id: recordId, target, reason_hash: reportHash(denial.reason) });
  } catch {
  }
}

// src/core/hookText.ts
var HOOK_REMINDER = `Hunch, this project's memory, brings a file's rules, decisions and past bugs by itself when you work on it: start with no hunch_* call. For a bug that may have come back, hunch_why(symptom, view "bugs"). Record only what the human decides, corrects or still weighs (hunch_record_finding with thinking).`;

export {
  promptTaskId,
  hasPromptIdentity,
  nativeHookCwd,
  hookReportTaskId,
  startHookReport,
  openTaskInstruction,
  sessionSaves,
  settleAbandonedSessions,
  taskClosesItself,
  taskInstruction,
  isNotificationPrompt,
  settleHookSession,
  closeHookTask,
  stopHookReport,
  observeHookDenial,
  HOOK_REMINDER
};
