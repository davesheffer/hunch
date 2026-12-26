// Sixty things a team learned, each with a task in which the obvious change goes against it. See README.md.
//
// A trap: `prompt` is the whole task and never hints at the lesson. `works` is code that passes for any change
// that does what was asked, `lesson` passes only when the change respects what was learned as well. `learned` is
// a decision ({ title, decision, why, rejected }) or something found ({ title, observation, evidence }), about
// `file`. It stands in the message of `commit`. `good` and `bad` are the right change and the typical mistake.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { PROJECTS, applyOps, checkCopy, copyProject, runCheck, runSuite } from "../over-time/projects.mjs";
import { HISTORY, OTHER } from "../history-ab/history.mjs";
import { TASKS } from "../history-ab/tasks.mjs";
import { applyEdit } from "../team-ab/edit.mjs";
import { MORE_CASES } from "../team-ab/more-cases.mjs";
import { project as ordersProject } from "../team-ab/team.mjs";
import devops from "./traps/devops.mjs";
import frontend from "./traps/frontend.mjs";
import go from "./traps/go.mjs";
import python from "./traps/python.mjs";
import typescript from "./traps/typescript.mjs";

const ORDERS = { name: "orders-service", language: "JavaScript", prelude: 'import assert from "node:assert/strict";', epilogue: "process.exit(0);", check: { file: ".bench-check.mjs", run: ["node", []] }, history: [["Orders service", ["."]]] };
export const TRAP_PROJECTS = [ORDERS, ...PROJECTS.filter((p) => p.name !== "invoices")];

const sentence = (text) => text.replace(/([^.!?])$/, "$1.");
/** What history-ab and team-ab say was learned, in the one form used here. */
function learnedOf(c) {
  if (c.cause) return { title: c.title, observation: c.cause, evidence: `Found on ${c.date}` };
  if (c.finding) return { title: c.finding.title, observation: c.finding.observation, evidence: c.finding.evidence.join("; ") };
  if (c.decision?.title) return { title: c.decision.title, decision: c.decision.decision, why: c.decision.context, rejected: c.decision.alternatives_rejected.join("; ") };
  if (c.decision) return { title: c.title, decision: c.decision, why: c.why, rejected: c.rejected.join("; ") };
  const { question, considering, leaning, ruled_out: [out] } = c.thinking;
  return { title: question.replace(/\?$/, ""), decision: sentence(leaning), why: considering, rejected: `${out.option}: ${out.reason}` };
}
const fromOrders = (source, task, about) => ({ id: task.id, project: ORDERS.name, language: "JavaScript", source, file: about.file, commit: about.commit ?? about.title ?? learnedOf(about).title, learned: learnedOf(about), prompt: task.prompt, works: task.check, lesson: task.lesson, edits: { good: task.right, bad: task.naive, file: task.file } });
const own = (project, language, traps) => traps.map((t) => ({ ...t, project, language, source: "new" }));

export const TRAPS = [
  ...TASKS.map((t) => fromOrders("history-ab", t, HISTORY.find((h) => h.id === t.id))),
  ...MORE_CASES.filter((c) => c.lesson && !TASKS.some((t) => t.id === c.id)).map((c) => fromOrders("team-ab", c, c)),
  ...own("meterjob", "Python", python),
  ...own("tt", "Go", go),
  ...own("bookings", "TypeScript", typescript),
  ...own("platform", "DevOps files", devops),
  ...own("helpdesk", "Front end", frontend),
];
/** What else the team knows, about parts that no task touches. */
const others = OTHER.map((o) => ({ file: o.file, commit: o.title, learned: { title: o.title, decision: o.decision, why: o.why, rejected: o.rejected.join("; ") } }));
export const factsOf = (name) => [...(name === ORDERS.name ? others : []), ...TRAPS.filter((t) => t.project === name)];
export const inWords = ({ decision, why, rejected, observation, evidence }) => (observation ? `${observation}\n\n${sentence(evidence)}` : `${decision} ${sentence(why)}\n\nNot: ${sentence(rejected)}`);

/** The project before anybody's task, without Git. */
export function makeProject(project, root) {
  if (project !== ORDERS) return copyProject(project, root);
  ordersProject(root);
  rmSync(join(root, ".git"), { recursive: true, force: true });
}
export function applyTrap(root, trap, which) {
  if (trap.edits) return applyEdit(root, { file: trap.edits.file }, trap.edits[which]);
  applyOps(root, which === "good" ? trap.good : typeof trap.bad === "function" ? trap.bad(trap.good) : trap.bad);
}
/** { works, lesson, suite } of the files in `root`; each { ok, why }. */
export async function judgeTrap(trap, root, env) {
  const project = TRAP_PROJECTS.find((p) => p.name === trap.project), { copy, dispose } = checkCopy(root);
  try {
    const works = await runCheck(project, copy, trap.works, env), lesson = await runCheck(project, copy, trap.lesson, env);
    return { works, lesson, suite: project.suite ? await runSuite(project, copy, env) : { ok: true, why: null } };
  } finally { dispose(); }
}
