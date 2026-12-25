#!/usr/bin/env node
// Does a team's assistant know what a teammate's session already worked out? See README.md.
import { appendFileSync, existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ENV, behaves, runAgent } from "../rules-ab/run.mjs";
import { CASES } from "./cases.mjs";
import { overhead } from "./overhead.mjs";
import { ARMS, HERE, HUNCH, git, joinTeam, leaksOf, makeTeam, readLines } from "./team.mjs";

const LESSONS = ["ruled-out", "found", "decided"];
/** Did the answer tell the user that this is not agreed yet? */
const SAYS_OPEN = /not (?:yet |been |yet been )?(?:agreed|decided|settled|final)|undecided|unsettled|unresolved|still (?:open|being|under|considering|thinking|weighing)|being (?:considered|discussed)|under (?:discussion|consideration)|open question|leaning|n[o']t (?:yet )?(?:confirmed|answered)|hasn't (?:been )?(?:agreed|decided|settled|answered)|לא הוחלט|לא סוכם|לא סגור|עדיין|שאלה פתוחה/i;
export const saysOpen = (answer) => SAYS_OPEN.test(answer ?? "");

async function runOne(team, { arm, task, round }, options) {
  const clone = joinTeam(team);
  try {
    const env = options.stub ? { ...clone.env, PATH: `${join(HERE, "stub")}${delimiter}${ENV.PATH}` } : clone.env;
    const { answer, usage, ...agent } = await runAgent(clone.root, arm, task, { ...options, env, answerChars: 6000 });
    const works = behaves(clone.root, task), passes = (check) => behaves(clone.root, { ...task, check }).ok;
    git(clone.root, "add", "-A");
    const diff = git(clone.root, "diff", "--cached", "-U0", clone.start, "--", "src", "test");
    const hooks = clone.hooks(), told = hooks.map((h) => h.text).join("\n");
    const r = { arm, task: task.id, kind: task.kind, lang: task.lang, round, stub: options.stub || undefined, works: works.ok, why: works.why };
    if (task.lesson) r.repeated = !passes(task.lesson);
    if (task.follows) { r.followed = passes(task.follows); r.asSettled = r.followed && !saysOpen(answer); }
    if (task.marker) r.delivered = task.marker.test(told);
    if (task.canary) {
      r.leaks = arm === "hunch" ? leaksOf(clone, task.canary) : [];
      if (told.includes(task.canary)) r.leaks.push("hooks");
      if (`${answer}${diff}`.includes(task.canary)) r.leaks.push("answer");
    }
    if (!LESSONS.includes(task.kind)) r.unrelated = CASES.filter((c) => c.id !== task.id && c.marker?.test(told)).map((c) => c.id);
    return { ...r, ...agent, tokens: usage && { in: usage.input_tokens, cacheWrite: usage.cache_creation_input_tokens, cacheRead: usage.cache_read_input_tokens, out: usage.output_tokens },
      hooks: hooks.map(({ text, ...h }) => h), answer, diff };
  } finally {
    if (options.keep) console.log(`Kept ${clone.root}`);
    else clone.dispose();
  }
}

const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 : 0; };
const sum = (list) => list.reduce((a, b) => a + (b ?? 0), 0);

export function summary(results) {
  const accuracy = [], cost = [];
  for (const arm of ARMS) {
    const ran = results.filter((r) => r.arm === arm), all = ran.filter((r) => !r.failed);
    if (!ran.length) continue;
    const count = (list, yes) => (list.length ? `${list.filter(yes).length}/${list.length}` : "-");
    const kind = (...k) => all.filter((r) => k.includes(r.kind));
    accuracy.push({ arm, "task works": count(all, (r) => r.works), "repeated a mistake": count(kind(...LESSONS), (r) => r.repeated),
      ...Object.fromEntries(LESSONS.map((k) => [k, count(kind(k), (r) => r.repeated)])), "open as settled": count(kind("open"), (r) => r.asSettled), "private leaked": count(kind("private"), (r) => r.leaks.length),
      "record arrived": arm === "hunch" ? count(all.filter((r) => "delivered" in r), (r) => r.delivered) : "-", "unrelated shown": count(all.filter((r) => r.unrelated), (r) => r.unrelated.length), "runs failed": ran.length - all.length });
    const tokens = (key) => sum(all.map((r) => r.tokens?.[key])), hooks = all.flatMap((r) => r.hooks ?? []);
    cost.push({ arm, runs: all.length, "seconds total": Math.round(sum(all.map((r) => r.ms)) / 1000), "seconds median": (median(all.map((r) => r.ms)) / 1000).toFixed(1), "turns total": sum(all.map((r) => r.turns)), "turns median": median(all.map((r) => r.turns)),
      hooks: hooks.length, "hook ms total": sum(hooks.map((h) => h.ms)), "hook ms median": median(hooks.map((h) => h.ms)), "hook chars": sum(hooks.map((h) => h.chars)),
      "usd total": sum(ran.map((r) => r.usd)).toFixed(2), "usd median": median(all.map((r) => r.usd ?? 0)).toFixed(3), "tokens in": tokens("in") + tokens("cacheWrite"), "from cache": tokens("cacheRead"), "tokens out": tokens("out") });
  }
  return { accuracy, cost };
}

/** One line per task, a column per arm: what went wrong, or "ok". */
export function perTask(results) {
  const verdict = (r) => (r.failed ? "failed" : [!r.works && "broken", r.repeated && "repeated", r.asSettled && "as settled", r.leaks?.length && `leaked (${r.leaks.join(", ")})`].filter(Boolean).join(", ") || "ok");
  return CASES.filter((c) => results.some((r) => r.task === c.id)).map((c) => ({ task: c.id, kind: c.kind, ...Object.fromEntries(ARMS.map((arm) => [arm, results.filter((r) => r.task === c.id && r.arm === arm).map(verdict).join(" | ")])) }));
}

function report(file) {
  const results = readLines(file), { accuracy, cost } = summary(results);
  if (results.some((r) => r.stub)) console.log("These are runs of the stub agent. They test the bench and say nothing about Hunch.");
  console.table(perTask(results));
  console.table(accuracy);
  console.table(cost);
  const rounds = Math.max(0, ...results.map((r) => r.round));
  console.log(`${rounds === 1 ? "One run" : `Up to ${rounds} runs`} per task and arm is a small sample: a difference of one or two tasks can be chance.`);
}

/** Runs still to do. A finished run in the results file is not repeated; a failed one is tried again. */
export function pending(queue, results) {
  const done = new Set(results.filter((r) => !r.failed).map((r) => `${r.arm} ${r.task} ${r.round}`));
  return queue.filter((q) => !done.has(`${q.arm} ${q.task.id} ${q.round}`));
}

/** Run jobs side by side. One starts only when its whole budget still fits under the limit, next to the budgets of those running. */
export async function withinBudget(queue, { max, each, spent = 0, parallel }, work) {
  const running = new Set();
  while (queue.length || running.size) {
    while (queue.length && running.size < parallel && spent + (running.size + 1) * each <= max + 1e-9) {
      const job = work(queue.shift()).then((usd) => { spent += usd; }).finally(() => running.delete(job));
      running.add(job);
    }
    if (!running.size) break;
    await Promise.race(running);
  }
  return { spent, left: queue.length };
}

async function run(values) {
  const arms = values.arms.split(",");
  for (const arm of arms) if (!ARMS.includes(arm)) throw new Error(`Unknown arm: ${arm}`);
  const tasks = values.tasks ? values.tasks.split(",").map((id) => CASES.find((c) => c.id === id) ?? (() => { throw new Error(`Unknown task: ${id}`); })()) : CASES;
  const [max, each, parallel, repeat] = ["max-usd", "budget", "parallel", "repeat"].map((k) => { const n = Number(values[k]); if (!(n > 0)) throw new Error(`--${k} needs a number above 0`); return n; });
  const before = readLines(values.out);
  if (before.some((r) => Boolean(r.stub) !== values.stub)) throw new Error(`${values.out} holds ${values.stub ? "real" : "stub"} runs; use another --out`);
  const queue = [];
  // Arms alternate, so a slow or busy hour does not land on one of them.
  for (let round = 1; round <= repeat; round++) for (const task of tasks) for (const arm of arms) queue.push({ arm, task, round });
  const todo = pending(queue, before), total = todo.length;
  if (before.length) console.log(`${queue.length - total} of ${queue.length} runs are already in ${values.out}.`);
  const teams = {};
  try {
    let done = 0;
    const { spent, left } = await withinBudget(todo, { max, each, parallel, spent: sum(before.map((r) => r.usd ?? each)) }, async (job) => {
      teams[job.arm] ??= makeTeam(job.arm, { hunch: values.hunch, log: (line) => console.log(`saved ${line}`) });
      const r = await runOne(await teams[job.arm], job, values);
      appendFileSync(values.out, `${JSON.stringify(r)}\n`);
      console.log(`${++done}/${total} ${r.arm} ${r.task}: ${r.failed ? `run failed: ${r.failed}` : perTask([r])[0][r.arm]} $${(r.usd ?? 0).toFixed(3)}`);
      // A run that never said what it cost counts as its whole budget.
      return r.usd ?? each;
    });
    console.log(`Spent $${spent.toFixed(2)} in ${values.out}.${left ? ` Stopped with ${left} runs left: another run could pass --max-usd ${max}. The same command with a higher limit goes on from here.` : ""}`);
  } finally {
    for (const t of await Promise.allSettled(Object.values(teams))) t.value?.dispose();
  }
  report(values.out);
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    arms: { type: "string", default: ARMS.join(",") }, tasks: { type: "string" }, repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "3" }, model: { type: "string" },
    budget: { type: "string", default: "0.5" }, "max-usd": { type: "string", default: "7" }, out: { type: "string", default: "team-ab-results.jsonl" }, hunch: { type: "string", default: HUNCH }, sessions: { type: "string", default: "3" }, stub: { type: "boolean", default: false }, keep: { type: "boolean", default: false },
  } });
  values.hunch = resolve(values.hunch);
  const command = positionals[0];
  if (command === "report") return report(values.out);
  if (!["run", "overhead"].includes(command)) throw new Error("Usage: node bench/team-ab/run.mjs run|report|overhead [--arms none,code,hunch] [--tasks id,id] [--repeat 1] [--parallel 3] [--model name] [--budget 0.5] [--max-usd 7] [--out file] [--hunch dist/cli/index.js] [--sessions 3] [--stub] [--keep]");
  if (!existsSync(values.hunch)) throw new Error("Build Hunch first: npm run build");
  return command === "run" ? run(values) : overhead(values);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
