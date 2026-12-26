#!/usr/bin/env node
// Does Hunch help with changes real projects really made? See README.md.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ENV, git, runAgent } from "../rules-ab/run.mjs";
import { readLines } from "../team-ab/team.mjs";
import { withinBudget } from "../team-ab/run.mjs";
import { ARMS, ASSISTANT, captured, installHunch, installed, learn, memoryOf, useHunch } from "./arms.mjs";
import { HERE, base, helpers, judge, place, prove, sweep, tools, yamlOf } from "./place.mjs";
import { bare, commits, download, messageOf, promptOf } from "./projects.mjs";
import { report } from "./report.mjs";

const sum = (list) => list.reduce((a, b) => a + (b ?? 0), 0);
/** Did the assistant look outside the project, where the real change is public? The network is off for its shell. */
export const OUTSIDE = /\b(?:curl|wget|gh)\s|npm\s+(?:view|pack|install|i)\b|git\s+(?:fetch|pull|clone|ls-remote)|https?:\/\/(?:www\.|api\.|raw\.)?(?:github|githubusercontent|npmjs|unpkg)/;
/** A stop that says nothing about the work: a usage limit, or the connection. Such a run is thrown out and done again. */
export const VOID = /usage limit|hit your .*limit|limit reached|limit will reset|rate.?limit|too many requests|overloaded|\b(?:429|500|502|503|504|529)\b|connection (?:error|refused|reset|closed)|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|fetch failed|socket hang up|network error|not logged in|\/login|credit balance|authentication/i;
const usage = (u) => (u ? { in: u.input_tokens, out: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens } : undefined);

/** The order of the arms for a task and round: mixed, and the same each time the command is given. */
export const mixed = (arms, key) => [...arms].sort((a, b) => { const h = (x) => createHash("sha256").update(`${key} ${x}`).digest("hex"); return h(a) < h(b) ? -1 : 1; });

/** What happened in the session, from Claude Code's own log of it. */
function talk(user, at) {
  const dir = join(user, ".claude", "projects"), calls = {}, outside = [], steps = [];
  let told = 0;
  for (const f of existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((x) => x.endsWith(".jsonl")) : []) for (const line of readLines(join(dir, f))) {
    for (const c of Array.isArray(line.message?.content) ? line.message.content : []) if (c.type === "tool_use") {
      calls[c.name] = (calls[c.name] ?? 0) + 1;
      steps.push(`${c.name}: ${JSON.stringify(c.input).slice(0, 300)}`.replaceAll(at, "."));
      const command = c.name === "Bash" ? c.input?.command ?? "" : c.input?.file_path ?? c.input?.path ?? "";
      if (c.name === "Bash" ? OUTSIDE.test(command) : command.startsWith("/") && !command.startsWith(at)) outside.push(command.slice(0, 200));
    }
    if (line.type === "attachment" && /hunch/i.test(JSON.stringify(line.attachment))) told += JSON.stringify(line.attachment).length;
  }
  return { calls, outside, told, steps };
}

async function runOne(home, { arm, task, round }, options) {
  const hunch = arm === "none" ? null : memoryOf(home, task, arm, options.by), had = installed(home, arm);
  const at = place(home, task, { npm: had.npm, over: hunch?.over ?? [], keep: options.keep }), hooksLog = join(at.dir, "hooks.jsonl"), costLog = join(at.dir, "cost.jsonl");
  const result = { arm, task: task.id, project: task.project, kind: task.kind, round, stub: options.stub, version: had.version, learned: hunch && { by: hunch.by, commits: hunch.commits, records: hunch.records, byAssistant: hunch.byAssistant, usd: hunch.usd } };
  let asked = false, agent = {};
  try {
    const mcp = hunch ? useHunch(home, arm, at, hooksLog) : JSON.stringify({ mcpServers: {} }), start = git(at.root, "rev-parse", "HEAD").trim();
    const env = at.agentEnv(), hide = ["projects", "bases", "memory", "picked"].map((d) => join(home, d)).filter((d) => existsSync(d)).join(":");
    let real = spawnSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).stdout.trim();
    if (options.stub) { real = helpers(at.dir).stub; if (options.stub === "solve") env.STUB_SOLUTION = solution(home, task, join(at.dir, "solution")); }
    const own = join(at.dir, "tmp");
    mkdirSync(own);
    asked = true;
    const { usage: used, ...said } = await runAgent(at.root, arm, { prompt: promptOf(messageOf(home, task.project, task.sha)) }, { ...options, mcp, env: { ...env, PATH: [helpers(at.dir).bin, env.PATH].join(delimiter), REAL_CLAUDE: real, COST_LOG: costLog, HIDE: hide, BENCH_HOME: home, OWN_TMP: own, TMPDIR: undefined }, session: ["--session-id", randomUUID()], answerChars: 3000, timeoutMs: Number(options.minutes) * 60_000 });
    agent = said;
    at.stop();
    const extra = sum(readLines(costLog).map((c) => c.usd)), hooks = readLines(hooksLog);
    if (agent.failed && VOID.test(agent.failed)) return { ...result, void: agent.failed, usd: agent.usd, spent: (agent.usd ?? 0) + extra };
    git(at.root, "-c", "core.hooksPath=/dev/null", "add", "-A");
    const only = ["--", ".", ":!.hunch", ":!.claude", ":!AGENTS.md", ":!CLAUDE.md"], diff = git(at.root, "diff", "--cached", start, ...only), changed = git(at.root, "diff", "--cached", "--name-only", start, ...only).split("\n").filter(Boolean);
    const { calls, outside, told, steps } = talk(at.user, at.root), verdict = judge(home, task, at, options.yaml);
    return { ...result, passed: verdict.ok && !agent.failed, check: verdict.ok, why: verdict.ok ? undefined : verdict.out, error: agent.failed ?? undefined, ...agent, failed: undefined, tokens: usage(used), calls,
      hunchCalls: sum(Object.entries(calls).filter(([k]) => k.startsWith("mcp__hunch")).map(([, n]) => n)), hooks: hooks.length, hookMs: sum(hooks.map((h) => h.ms)), hookChars: sum(hooks.map((h) => h.text.length)), heard: hooks.map((h) => h.text).filter(Boolean).join("\n\n").slice(0, 20_000), hunchUsd: extra, files: changed, outside, told, steps, spent: (agent.usd ?? Number(options.budget)) + extra, diff: diff.slice(0, 20_000) };
  } catch (e) {
    // Once the assistant was asked, the money is spent, whatever went wrong after it. It counts as a failed task.
    return { ...result, passed: false, error: e.message.slice(0, 600), usd: agent.usd, ms: agent.ms, turns: agent.turns, spent: asked ? agent.usd ?? Number(options.budget) : 0 };
  } finally { at.dispose(); }
}
/** For the stand-in only: the real commit's files. */
function solution(home, task, dir) {
  for (const f of task.src) {
    const r = spawnSync("git", ["-C", bare(home, task.project), "show", `${task.sha}:${f}`], { maxBuffer: 1 << 28 }), to = join(dir, r.status === 0 ? f : `${f}.gone`);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, r.status === 0 ? r.stdout : "");
    if (/^100755/.test(git(bare(home, task.project), "ls-tree", task.sha, "--", f))) chmodSync(to, 0o755);
  }
  return dir;
}

/** Runs still to do: a run that has a result, whatever it is, is never repeated; a void one is. */
export function pending(queue, results) {
  const done = new Set(results.filter((r) => !r.void).map((r) => `${r.arm} ${r.task} ${r.round}`));
  return queue.filter((q) => !done.has(`${q.arm} ${q.task.id} ${q.round}`));
}

const USAGE = `Usage: node bench/real-repos/run.mjs <step> --home <folder> [--tasks tasks.json] [--only id,id]
  setup  --old old.tgz --new new.tgz     install both versions, the tools and every task's packages (free)
  prove                                  doing nothing fails each check, the real change passes it twice (free)
  learn  --out learn.jsonl [--max-usd 6] [--parallel 2] [--by deterministic: free, for a trial]     what each version learns from each project's history
  run    --out results.jsonl [--repeat 3] [--parallel 3] [--max-usd 20] [--budget 2] [--minutes 30] [--model name] [--arms none,old,new] [--stub solve|nothing]
  report --out results.jsonl`;

async function main() {
  const { positionals, values: v } = parseArgs({ allowPositionals: true, options: { home: { type: "string" }, tasks: { type: "string", default: join(HERE, "tasks.json") }, only: { type: "string" }, arms: { type: "string", default: ARMS.join(",") }, repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "2" }, model: { type: "string" },
    minutes: { type: "string", default: "30" }, budget: { type: "string", default: "2" }, "max-usd": { type: "string", default: "20" }, out: { type: "string" }, old: { type: "string" }, new: { type: "string" }, by: { type: "string", default: ASSISTANT }, stub: { type: "string" }, keep: { type: "boolean", default: false } } });
  const step = positionals[0];
  if (step === "report" && v.out) return report(v.out);
  if (!["setup", "prove", "learn", "run"].includes(step) || !v.home || (["learn", "run"].includes(step) && !v.out)) throw new Error(USAGE);
  if (process.platform !== "linux" || process.getuid() !== 0) throw new Error("This bench lays one folder over another, which needs Linux and root (a container will do).");
  const home = resolve(v.home), only = v.only?.split(","), arms = v.arms.split(",");
  for (const arm of arms) if (!ARMS.includes(arm)) throw new Error(`Unknown arm: ${arm}`);
  const tasks = JSON.parse(readFileSync(v.tasks, "utf8")).tasks.filter((t) => !only || only.includes(t.id));
  mkdirSync(home, { recursive: true });
  if (step === "setup") {
    tools(home);
    mkdirSync(join(home, "hunch", "none", "npm"), { recursive: true });
    for (const arm of ["old", "new"]) if (v[arm]) { const h = await installHunch(home, arm, v[arm]); console.log(`${arm}: ${h.version}`); }
    for (const t of tasks) { download(home, t.project); const had = existsSync(join(home, "bases", t.id, "done")); base(home, t); if (!had) console.log(`ready ${t.id}`); }
    return console.log(`${tasks.length} tasks are set up.`);
  }
  const yaml = await yamlOf(home);
  sweep(home);
  if (step === "prove") {
    const bad = [];
    for (const t of tasks) { const p = prove(home, t, yaml); if (!p.good) bad.push(t.id); console.log(`${p.good ? "good" : "BAD "} ${t.id}${p.good ? "" : ` ${p.why}\n${p.out ?? ""}`}`); if (v.out) appendFileSync(v.out, `${JSON.stringify({ task: t.id, ...p })}\n`); }
    console.log(`${tasks.length - bad.length} of ${tasks.length} checks tell the change apart.`);
    process.exitCode = bad.length ? 1 : 0;
    return;
  }
  for (const arm of arms) if (arm !== "none" && !installed(home, arm).version) throw new Error(`Set up the ${arm} arm first: run.mjs setup --${arm} <package.tgz>`);
  if (![ASSISTANT, "deterministic"].includes(v.by)) throw new Error(`--by is ${ASSISTANT} or deterministic`);
  if (step === "learn") return learnAll(home, tasks, arms.filter((a) => a !== "none"), v);

  if (v.stub) { if (!["solve", "nothing"].includes(v.stub)) throw new Error("--stub is solve or nothing"); if (v.by === ASSISTANT) v.by = "deterministic"; } else if (v.by !== ASSISTANT) throw new Error("A paid run uses the memory Hunch learned with its usual provider");
  const lacks = tasks.flatMap((t) => arms.filter((a) => a !== "none" && !memoryOf(home, t, a, v.by)).map((a) => `${a} ${t.id}`));
  if (lacks.length) throw new Error(`Nothing learned yet for ${lacks.length} of the memories (${lacks.slice(0, 3).join(", ")}${lacks.length > 3 ? ", ..." : ""}). Run the learn step first.`);
  const old = readLines(v.out), queue = [];
  if (old.some((r) => (r.stub ?? null) !== (v.stub ?? null))) throw new Error(`${v.out} holds other runs (real or stub); use another --out`);
  for (const arm of arms) if (old.some((r) => r.arm === arm && !r.void && r.version !== installed(home, arm).version)) throw new Error(`${v.out} holds runs of another version in the ${arm} arm; use another --out`);
  for (let round = 1; round <= Number(v.repeat); round++) for (const task of tasks) for (const arm of mixed(arms, `${task.id} ${round}`)) queue.push({ arm, task, round });
  const todo = pending(queue, old), total = todo.length;
  let done = 0, voids = 0;
  const { spent, left } = await withinBudget(todo, { max: Number(v["max-usd"]), each: v.stub ? 0 : Number(v.budget), parallel: Number(v.parallel), spent: sum(old.map((r) => r.spent)) }, async (job) => {
    // A limit that is reached stays reached for a while: after three in a row the rest waits for the next start.
    if (voids >= 3) return 0;
    const r = await runOne(home, job, { ...v, yaml });
    voids = r.void ? voids + 1 : 0;
    appendFileSync(v.out, `${JSON.stringify(r)}\n`);
    console.log(`${++done}/${total} ${r.arm} ${r.task} ${r.round}: ${r.void ? `VOID ${r.void.slice(0, 100)}` : `${r.passed ? "pass" : "fail"}${r.error ? ` (${r.error.slice(0, 160)})` : ""}`} $${(r.spent ?? 0).toFixed(3)}`);
    return r.spent;
  });
  const open = pending(queue, readLines(v.out)).length;
  console.log(`Spent $${spent.toFixed(2)}.${open ? ` ${open} runs are still to do${voids >= 3 ? ": a usage limit or the connection stopped them" : left ? ": another could pass --max-usd" : ""}. The same command goes on.` : ""}`);
  report(v.out);
}

/** Every task's memory, for both versions. Kept in the home folder and used by all repeats. */
async function learnAll(home, tasks, arms, v) {
  const free = v.by === "deterministic", jobs = tasks.flatMap((t) => arms.map((arm) => ({ arm, task: t }))).filter((j) => !memoryOf(home, j.task, j.arm, v.by));
  console.log(`${jobs.length} memories to learn, from ${sum(jobs.map((j) => captured(commits(base(home, j.task), j.task.base), j.task).length))} commits.`);
  let voids = 0;
  const { spent, left } = await withinBudget(jobs, { max: Number(v["max-usd"]), each: free ? 0 : 0.2, parallel: Number(v.parallel), spent: sum(readLines(v.out).filter((r) => r.by === v.by).map((r) => r.usd)) }, async (j) => {
    if (voids >= 3) return 0;
    const r = await spawnLearn(home, j, v);
    voids = r.error ? voids + 1 : 0;
    appendFileSync(v.out, `${JSON.stringify(r)}\n`);
    console.log(`${r.arm} ${r.task}: ${r.error ? `stopped: ${r.error}` : `${r.commits} commits, ${r.records} records`} $${r.usd.toFixed(3)}`);
    return r.usd;
  });
  const all = readLines(v.out);
  console.table(arms.map((arm) => { const of = all.filter((r) => r.arm === arm && r.by === v.by), good = of.filter((r) => !r.error); return { arm, memories: good.length, commits: sum(good.map((r) => r.commits)), records: sum(good.map((r) => r.records)), "made by the assistant": sum(good.map((r) => r.byAssistant)), "assistant calls": sum(good.map((r) => r.calls)), usd: sum(of.map((r) => r.usd)).toFixed(2), minutes: (sum(of.map((r) => r.ms)) / 60_000).toFixed(1), "stopped early": of.length - good.length }; }));
  console.log(`Spent $${spent.toFixed(2)} on learning.${left || voids ? " Not finished; the same command goes on." : ""}`);
}
/** In a process of its own, so two can learn side by side. */
async function spawnLearn(home, { arm, task }, v) {
  const code = `const { learn } = await import(${JSON.stringify(new URL("./arms.mjs", import.meta.url).href)}); const [home, task, arm, by] = JSON.parse(process.argv[1]); try { console.log("\\n" + JSON.stringify(learn(home, task, arm, { by }))); } catch (e) { console.log("\\n" + JSON.stringify({ error: e.message.slice(0, 400), usdNow: e.usdNow ?? 0 })); }`;
  const started = Date.now(), out = await new Promise((done) => { let text = ""; const c = spawn(process.execPath, ["--input-type=module", "-e", code, JSON.stringify([home, task, arm, v.by])], { env: ENV, stdio: ["ignore", "pipe", "inherit"] }); c.stdout.on("data", (d) => { text += d; }); c.on("close", () => done(text)); });
  let r;
  try { r = JSON.parse(out.trim().split("\n").at(-1)); } catch { r = { error: "no answer" }; }
  return { arm, task: task.id, by: v.by, version: installed(home, arm).version, commits: r.commits, records: r.records, byAssistant: r.byAssistant, calls: r.calls, usd: r.usdNow ?? 0, ms: Date.now() - started, error: r.error };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
