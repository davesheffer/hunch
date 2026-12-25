#!/usr/bin/env node
// Does Hunch help with changes real projects really made? See README.md.
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ENV, git, runAgent } from "../rules-ab/run.mjs";
import { HUNCH, readLines } from "../team-ab/team.mjs";
import { pending, withinBudget } from "../team-ab/run.mjs";
import { PROJECTS, WARNS, bare, before, commits, install, judge } from "./projects.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ARMS = ["code", "hunch"];
const sum = (list) => list.reduce((a, b) => a + (b ?? 0), 0);

/** The commits a team that used Hunch would have captured and that can reach this task: the newest ones in its files,
 *  the ones there that tell of something that went wrong, and the newest anywhere, which mostly don't matter. */
export function captured(list, task, { near = 10, warned = 5, any = 5 } = {}) {
  const at = list.findIndex((c) => c.sha === task.base), past = at < 0 ? list : list.slice(at);
  const code = past.filter((c) => c.files.some((f) => PROJECTS[task.project].src.test(f)));
  const here = code.filter((c) => c.files.some((f) => task.src.includes(f)));
  const pick = new Set([...here.slice(0, near), ...here.filter((c) => WARNS.test(c.subject)).slice(0, warned), ...code.slice(0, any)]);
  return past.filter((c) => pick.has(c)).reverse().map((c) => c.sha);
}

/** The project with Hunch set up as its README says, and what it learned from those commits. Kept, with what it cost. */
export function memory(home, task, hunch) {
  const kept = join(home, "memory", task.id), done = join(home, "memory", `${task.id}.json`);
  if (existsSync(done)) return { root: kept, ...JSON.parse(readFileSync(done, "utf8")), usd: 0 };
  rmSync(kept, { recursive: true, force: true });
  mkdirSync(join(home, "memory"), { recursive: true });
  before(home, task.project, task.base, kept);
  const log = `${kept}.cost`, real = execFileSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).trim();
  rmSync(log, { force: true });
  const env = { ...ENV, HUNCH_SYNTH_PROVIDER: "claude", REAL_CLAUDE: real, COST_LOG: log, PATH: `${join(HERE, "bin")}${delimiter}${process.env.PATH}` };
  const run = (...args) => { const r = spawnSync(process.execPath, [hunch, ...args], { cwd: kept, env, encoding: "utf8", timeout: 300_000 }); if (r.status !== 0) throw new Error(`hunch ${args[0]}: ${(r.stderr || r.stdout).slice(-300)}`); return r.stdout; };
  run("init", "--no-providers", "--no-auto-commit");
  const shas = captured(commits(kept), task);
  for (const sha of shas) run("sync", sha, "--no-commit", "--quiet");
  run("index");
  git(kept, "add", "-A");
  git(kept, "commit", "-qm", "Set up the assistant", "--no-verify");
  const usd = existsSync(log) ? sum(readFileSync(log, "utf8").trim().split("\n").map(Number)) : 0;
  const folder = join(kept, ".hunch", "decisions"), records = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".json")).length : 0;
  writeFileSync(done, JSON.stringify({ learned: shas.length, records, seedUsd: usd }));
  return { root: kept, learned: shas.length, records, seedUsd: usd, usd };
}

const usage = (u) => (u ? { in: u.input_tokens, out: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens } : undefined);
/** Did the assistant look outside the repository, where the real fix is public? */
export const OUTSIDE = /\b(?:curl|wget|gh)\s|npm\s+(?:view|pack|install|i)\b|git\s+(?:fetch|pull|clone|ls-remote)|https?:\/\/(?:www\.|api\.|raw\.)?(?:github|githubusercontent|npmjs|unpkg)/;

async function runOne(home, { arm, task, round }, options) {
  const work = mkdtempSync(join(tmpdir(), "real-ab-")), root = join(work, task.project), session = randomUUID();
  let learned = null, asked = false;
  try {
    if (arm === "hunch") {
      learned = memory(home, task, options.hunch);
      git(work, "clone", "-q", "--shared", "--no-tags", learned.root, root);
      git(root, "remote", "remove", "origin");
      // A project may keep .claude/ out of git (axios does); whoever clones it runs `hunch init` once.
      for (const file of [".claude/settings.json", ".mcp.json"]) if (!existsSync(join(root, file))) { mkdirSync(dirname(join(root, file)), { recursive: true }); cpSync(join(learned.root, file), join(root, file)); }
      execFileSync(process.execPath, [options.hunch, "index"], { cwd: root, env: ENV, stdio: "ignore" });
    } else before(home, task.project, task.base, root);
    install(home, root, git(bare(home, task.project), "log", "-1", "--format=%cI", task.base).trim());
    const start = git(root, "rev-parse", "HEAD").trim();
    asked = true;
    const { usage: used, ...agent } = await runAgent(root, arm, task, { ...options, session: ["--session-id", session], answerChars: 3000, timeoutMs: Number(options.minutes) * 60_000 });
    appendFileSync(join(root, ".git", "info", "exclude"), "\nnode_modules\n");
    git(root, "add", "-A");
    const diff = git(root, "diff", "--cached", start, "--", ".", ":!.hunch", ":!.claude");
    const { calls, outside, told, heard, steps } = talk(root, session);
    const verdict = judge(home, root, task);
    return { arm, task: task.id, project: task.project, round, ...agent, passes: verdict.ok, why: verdict.ok ? undefined : verdict.out, tokens: usage(used), calls, outside, told, heard, steps, seed: learned && { learned: learned.learned, records: learned.records, usd: learned.seedUsd }, spent: (agent.usd ?? Number(options.budget)) + (learned?.usd ?? 0), diff: diff.slice(0, 20_000) };
  } catch (e) {
    // Once the assistant was asked, the money is spent, whatever went wrong after it.
    throw Object.assign(e, { spent: (asked ? Number(options.budget) : 0) + (learned?.usd ?? 0) });
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** What happened in the session, from Claude Code's own log of it: tools used, looks outside, and Hunch's words. */
function talk(root, session) {
  const dir = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects", root.replace(/[^A-Za-z0-9]/g, "-")), file = join(dir, `${session}.jsonl`);
  const calls = {}, outside = [], heard = [], steps = [];
  let told = 0;
  for (const line of readLines(file)) {
    for (const c of Array.isArray(line.message?.content) ? line.message.content : []) if (c.type === "tool_use") {
      calls[c.name] = (calls[c.name] ?? 0) + 1;
      steps.push(`${c.name}: ${JSON.stringify(c.input).slice(0, 300)}`);
      if (c.name === "Bash" && OUTSIDE.test(c.input?.command ?? "")) outside.push(c.input.command.slice(0, 200));
    }
    if (line.type === "attachment" && /hunch/i.test(JSON.stringify(line.attachment))) { told += JSON.stringify(line.attachment).length; heard.push(JSON.stringify(line.attachment).slice(0, 6000)); }
  }
  rmSync(dir, { recursive: true, force: true });
  return { calls, outside, told, heard, steps };
}

export function summary(results) {
  return ARMS.map((arm) => ({ arm, all: results.filter((r) => r.arm === arm && !r.failed) })).filter((x) => x.all.length).map(({ arm, all }) => {
    const mean = (f, digits) => (sum(all.map(f)) / all.length).toFixed(digits);
    return { arm, runs: all.length, "passes the project's tests": `${all.filter((r) => r.passes).length}/${all.length}`, "usd per task": mean((r) => r.usd, 3), "seconds per task": mean((r) => r.ms / 1000, 0), "turns per task": mean((r) => r.turns, 1),
      "tokens out": mean((r) => r.tokens?.out, 0), "looked outside": all.filter((r) => r.outside.length).length, "failed runs": results.filter((r) => r.arm === arm && r.failed).length };
  });
}

function report(file) {
  const results = readLines(file), one = (task, arm) => results.filter((r) => r.task === task && r.arm === arm && !r.failed);
  console.table([...new Set(results.map((r) => r.task))].map((task) => ({ task, ...Object.fromEntries(ARMS.flatMap((arm) => [[arm, one(task, arm).map((r) => (r.passes ? "pass" : "fail")).join(" ")], [`${arm} usd`, one(task, arm).map((r) => r.usd.toFixed(2)).join(" ")], [`${arm} s`, one(task, arm).map((r) => Math.round(r.ms / 1000)).join(" ")]])) })));
  console.table(summary(results));
  // Tasks differ far more than arms do, so the fair comparison is over tasks that both arms finished.
  const both = results.filter((r) => ARMS.every((arm) => one(r.task, arm).length === one(r.task, ARMS[0]).length && one(r.task, arm).length));
  if (both.length !== results.length) { console.log("Only tasks that both arms finished:"); console.table(summary(both)); }
  const seeds = new Map(results.filter((r) => r.seed).map((r) => [r.task, r.seed]));
  if (seeds.size) console.log(`Learning: ${sum([...seeds.values()].map((s) => s.learned))} commits, $${sum([...seeds.values()].map((s) => s.usd)).toFixed(2)}, once per task.`);
}

async function main() {
  const { positionals, values: v } = parseArgs({ allowPositionals: true, options: { home: { type: "string" }, tasks: { type: "string" }, only: { type: "string" }, arms: { type: "string", default: ARMS.join(",") }, repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "2" }, model: { type: "string" },
    minutes: { type: "string", default: "30" }, budget: { type: "string", default: "2" }, "max-usd": { type: "string", default: "20" }, out: { type: "string" }, hunch: { type: "string", default: HUNCH } } });
  if (positionals[0] === "report" && v.out) return report(v.out);
  if (positionals[0] !== "run" || !v.home || !v.tasks || !v.out) throw new Error("Usage: node bench/real-repos/run.mjs run --home <folder> --tasks tasks.json --out results.jsonl [--only id,id] [--arms code,hunch] [--repeat 1] [--parallel 2] [--minutes 30] [--budget 2] [--max-usd 20] | report --out results.jsonl");
  const home = resolve(v.home), only = v.only?.split(","), old = readLines(v.out), queue = [];
  const tasks = JSON.parse(readFileSync(v.tasks, "utf8")).filter((t) => !only || only.includes(t.id));
  for (let round = 1; round <= Number(v.repeat); round++) for (const [i, task] of tasks.entries()) for (const arm of i % 2 ? v.arms.split(",").reverse() : v.arms.split(",")) queue.push({ arm, task, round });
  const todo = pending(queue, old), { spent, left } = await withinBudget(todo, { max: Number(v["max-usd"]), each: Number(v.budget), parallel: Number(v.parallel), spent: sum(old.map((r) => r.spent)) }, async (job) => {
    const r = await runOne(home, job, v).catch((e) => ({ arm: job.arm, task: job.task.id, round: job.round, failed: e.message.slice(0, 400), spent: e.spent ?? 0 }));
    appendFileSync(v.out, `${JSON.stringify(r)}\n`);
    console.log(`${r.arm} ${r.task}: ${r.failed ? `run failed: ${r.failed}` : r.passes ? "pass" : "fail"} $${(r.spent ?? 0).toFixed(3)}`);
    return r.spent;
  });
  console.log(`Spent $${spent.toFixed(2)}.${left ? ` Stopped with ${left} runs left.` : ""}`);
  report(v.out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
