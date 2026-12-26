#!/usr/bin/env node
// A project over time: ten sessions in a row on each of six projects. See README.md.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { mcpFile, packages, recordsIn, setUp, tools } from "./arms.mjs";
import { modules, personEnv, terminal } from "./env.mjs";
import { PROJECTS, copyProject, judge } from "./projects.mjs";
import { report } from "./report.mjs";
import { Gate, Session, isVoid, readLines, run, stopLeftovers, sum, total } from "./session.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
/** Files that belong to an arm, not to the work. */
const OF_THE_ARM = /^(?:\.hunch|\.claude|\.codex|\.cursor|\.vscode|\.windsurf|\.agents|\.devin|\.github\/hooks)\/|^(?:\.mcp\.json|AGENTS\.md|CLAUDE\.md|NOTES\.md|\.gitattributes|\.hunch[^/]*)$/;

export async function git(root, env, ...args) {
  const r = await run("git", args, { cwd: root, env, timeout: 300_000 });
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${(r.err || r.out).slice(-300)}`);
  return r.out;
}

/** The claude program, and what the runs see of it. */
export function claudeProgram(stub, plan) {
  if (!stub) return { claude: execFileSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).trim(), more: {} };
  return { claude: join(HERE, "stub", "claude.mjs"), more: { BENCH_STUB_PLAN: plan } };
}
/** A folder inside a repository would hand that repository's instructions to every session. */
export function dataFolder(home) {
  if (!home) throw new Error("Give a folder for clones, packages and caches with --home, outside of any repository");
  const data = resolve(home);
  mkdirSync(data, { recursive: true });
  try { execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: data, stdio: "ignore" }); } catch { return data; }
  throw new Error(`${data} is inside a Git repository; choose a folder outside`);
}
/** Commits as the person does at a terminal, and waits until Hunch has learned from the commit. */
export async function commit(root, env, message, learn) {
  await git(root, env, "add", "-A");
  if (!(await git(root, env, "status", "--porcelain")).trim()) return;
  await git(root, { ...terminal(env), ...(learn === "claude" ? { HUNCH_SYNTH_PROVIDER: "claude-cli" } : {}) }, "commit", "-q", "-m", message);
}

/** One project in one arm, all its sessions in a row, on files that stay between them. */
export class Chain {
  constructor(options, { project, arm, round }) {
    Object.assign(this, { options, project, arm, round, pkg: options.packages[arm] });
    // The folder's name says nothing about the arm.
    this.base = join(options.data, "work", createHash("sha256").update(`${resolve(options.out)} ${project.name} ${arm} ${round}`).digest("hex").slice(0, 8));
    this.live = join(this.base, "live");
    this.kept = join(this.base, "kept");
    this.root = join(this.live, "code", project.name);
    this.home = join(this.live, "home");
    this.hookLog = join(this.live, "hooks.jsonl");
    this.bin = join(this.live, "bin");
    const path = tools(this.bin, this.pkg, this.hookLog);
    this.costLog = join(this.live, "cost.jsonl");
    this.env = personEnv(options.data, this.home, "Sam", { path, more: { ...options.more, REAL_CLAUDE: options.claude, COST_LOG: this.costLog, HUNCH_NO_UPDATE_CHECK: "1", ...(this.pkg ? { npm_config_prefix: this.pkg.prefix } : {}) } });
  }
  link() { if (this.project.modules) modules(this.options.data, join(HERE, "projects", this.project.name), this.project.name, this.root); }

  /** The project as the team has it before the first session, with its history. */
  async begin() {
    rmSync(this.base, { recursive: true, force: true });
    mkdirSync(dirname(this.root), { recursive: true });
    tools(this.bin, this.pkg, this.hookLog);
    personEnv(this.options.data, this.home, "Sam");
    copyProject(this.project, this.root);
    await git(this.root, this.env, "init", "-q", "-b", "main");
    for (const [i, [message, files]] of this.project.history.entries()) {
      const date = new Date(Date.now() - (this.project.history.length - i) * 5 * 86_400_000).toISOString();
      await git(this.root, this.env, "add", "--", ...files);
      await git(this.root, { ...this.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, "commit", "-q", "-m", message);
    }
    if ((await git(this.root, this.env, "status", "--porcelain")).trim()) throw new Error(`${this.project.name}: files that no commit brings`);
    this.link();
    setUp(this.arm, this.root, this.env, this.pkg, this.options.switches);
    if (this.arm !== "none") await commit(this.root, this.env, this.arm === "notes" ? "Keep notes" : "Set up Hunch", this.options.learn);
    this.state = { done: 0, learnUsd: sum(readLines(this.costLog).map((l) => l.usd)), right: [] };
    this.keep();
  }
  /** Goes back to how things were after the last finished session. */
  restore() {
    stopLeftovers(this.home);
    rmSync(this.live, { recursive: true, force: true });
    cpSync(this.kept, this.live, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    this.state = readLines(join(this.live, "state.json"))[0];
    this.link();
  }
  keep() {
    stopLeftovers(this.home);
    writeFileSync(join(this.live, "state.json"), JSON.stringify(this.state));
    const fresh = `${this.kept}.new`;
    rmSync(fresh, { recursive: true, force: true });
    cpSync(this.live, fresh, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, filter: (f) => !f.endsWith(`${this.project.name}/node_modules`) });
    rmSync(this.kept, { recursive: true, force: true });
    renameSync(fresh, this.kept);
  }

  /** Session number `n`, from 1. */
  async session(n) {
    const { project, root, env, options } = this, s = project.sessions[n - 1], hooksBefore = readLines(this.hookLog).length, costBefore = readLines(this.costLog).length;
    const start = (await git(root, env, "rev-parse", "HEAD")).trim();
    const talk = new Session({ root, env, claude: options.claude, mcp: this.pkg && mcpFile(this.bin), model: options.model, budget: options.budget, minutes: options.minutes });
    const base = { bench: "over-time", stub: options.stub || undefined, arm: this.arm, version: this.pkg?.version, switches: this.pkg && options.switches.length ? options.switches : undefined, project: project.name, task: `${project.name}/${s.id}`, session: n, round: this.round, kind: s.kind, seen: s.seen, replaced: s.replaced };
    const answers = [];
    let failed = null;
    for (const message of s.say) {
      const a = await talk.say(message);
      answers.push(a);
      if (a.failed) { failed = a.failed; break; }
    }
    if (isVoid(failed)) return { ...base, void: true, failed, spent: talk.usd };
    const first = await judge(project, root, n, env), verdict = this.verdict(first, s);
    let sentBack = null;
    if (!verdict.passed && !failed) {
      const a = await talk.say(this.reviewOf(s, first));
      if (isVoid(a.failed)) return { ...base, void: true, failed: a.failed, spent: talk.usd };
      sentBack = { ...total([a]), failed: a.failed, checks: await judge(project, root, n, env) };
    }
    const last = sentBack?.checks ?? first, log = talk.takeLog([HERE, this.kept, join(options.data, "modules")]), hooks = readLines(this.hookLog).slice(hooksBefore), told = hooks.map((h) => h.text).join("\n");
    await git(root, env, "add", "-A");
    const names = (await git(root, env, "diff", "--cached", "--name-only", start)).split("\n").filter(Boolean), files = names.filter((f) => !OF_THE_ARM.test(f));
    const diff = files.length ? await git(root, env, "diff", "--cached", "-U0", start, "--", ...files) : "";
    await commit(root, env, s.commit, options.learn);
    const learning = readLines(this.costLog).slice(costBefore), whole = total(answers);
    this.state = { done: n, right: last.filter((c) => c.ok).map((c) => c.id) };
    return { ...base, ...verdict, failed, ...whole, sentBack: sentBack && { usd: sentBack.usd, turns: sentBack.turns, ms: sentBack.ms, tokens: sentBack.tokens, failed: sentBack.failed, right: this.verdict(sentBack.checks, s).passed },
      hookMs: sum(hooks.map((h) => h.ms)), hooks: hooks.length, told: told.length, delivered: s.marker && this.pkg ? s.marker.test(told) : undefined, stale: s.stale && this.pkg ? s.stale.test(told) : undefined,
      hunchCalls: log.hunchCalls, calls: log.calls, outside: log.outside.length ? log.outside : undefined, files, learnUsd: sum(learning.map((l) => l.usd)), learnCalls: learning.length, records: this.pkg ? recordsIn(root) : undefined, models: answers.at(-1).models,
      wrong: first.filter((c) => !c.ok).map(({ id, why }) => ({ id, why })), spent: talk.usd + sum(learning.map((l) => l.usd)), answers: answers.map((a) => (a.answer ?? "").slice(0, 3000)), steps: log.steps, heard: told.slice(0, 20_000), diff: diff.slice(0, 30_000) };
  }
  /** passed: everything asked was done, what was known was respected, and nothing broke that was right before. */
  verdict(checks, s) {
    const own = checks.filter((c) => c.own), works = own.filter((c) => c.part !== "lesson").every((c) => c.ok), lesson = own.find((c) => c.part === "lesson");
    const broke = checks.filter((c) => !c.own && !c.ok && (this.state.done === 0 || this.state.right.includes(c.id))).map((c) => c.id);
    return { passed: works && (lesson?.ok ?? true) && !broke.length, works, repeated: s.kind === "needs" ? !lesson.ok : undefined, broke };
  }
  /** What the person writes when something is not right: the reason they know, and what they see going wrong. */
  reviewOf(s, checks) {
    const own = checks.filter((c) => c.own && !c.ok), other = checks.filter((c) => !c.own && !c.ok && (this.state.done === 0 || this.state.right.includes(c.id)));
    const parts = [];
    if (own.some((c) => c.part === "lesson")) parts.push(s.review);
    for (const c of own) if (c.part !== "lesson") parts.push(`It doesn't do what I asked yet. When I try it I get:\n\n${c.why}`);
    for (const c of other) parts.push(c.part === "suite" ? `The project's own tests fail now:\n\n${c.why}` : `Something from before doesn't work any more (${this.project.sessions[c.session - 1].commit}):\n\n${c.why}`);
    return `${parts.join("\n\n")}\n\nPlease fix it.`;
  }
}

/** Which session comes next in a chain, by the results so far. */
export const doneIn = (results, { project, arm, round }) => results.filter((r) => !r.void && r.project === project.name && r.arm === arm && r.round === round).length;

/** Projects and arms, with the order of the arms turned around from one project to the next. */
export function plan(projects, arms, repeat) {
  const chains = [];
  for (let round = 1; round <= repeat; round++) projects.forEach((project, i) => { for (const arm of (i + round) % 2 ? arms : [...arms].reverse()) chains.push({ project, arm, round }); });
  return chains;
}

async function runChain(chain, results, gate, options, say) {
  const { project, arm, round } = chain, done = doneIn(results, chain), c = new Chain(options, chain);
  if (done >= options.sessions) return;
  if (done && existsSync(join(c.kept, "state.json"))) c.restore();
  else if (done) throw new Error(`${project.name} ${arm}: the results have ${done} sessions, but its files are gone from ${c.base}. Use another --out.`);
  else await c.begin();
  if (c.state.done !== done) throw new Error(`${project.name} ${arm}: the files are after session ${c.state.done}, the results after ${done}. Use another --out.`);
  for (let n = done + 1, voids = 0; n <= options.sessions;) {
    if (!await gate.enter(options.budget)) return say(`${project.name} ${arm}: stopped before session ${n}, the next one could pass --max-usd`);
    let r;
    try { r = await c.session(n); } catch (e) { gate.leave(options.budget, options.budget); throw e; }
    if (!r.void) c.keep();
    appendFileSync(options.out, `${JSON.stringify(r)}\n`);
    gate.leave(options.budget, r.spent);
    if (r.void) {
      say(`${project.name} ${arm} ${n}: void, ${r.failed.slice(0, 120)}`);
      if (++voids === 3 || /limit reached|usage limit|hit your/i.test(r.failed)) return say(`${project.name} ${arm}: stopped. The same command goes on from session ${n}.`);
      await new Promise((later) => setTimeout(later, options.wait * 1000));
      c.restore();
      continue;
    }
    voids = 0;
    say(`${project.name} ${arm}${round > 1 ? ` round ${round}` : ""} ${n} ${r.task.split("/")[1]}: ${r.passed ? "right" : [!r.works && "does not work", r.repeated && "repeated the mistake", r.broke.length && `broke ${r.broke.join(", ")}`].filter(Boolean).join(", ")}${r.sentBack ? (r.sentBack.right ? ", right after a review" : ", still wrong after a review") : ""} $${r.spent.toFixed(3)} (total $${gate.spent.toFixed(2)})`);
    n++;
  }
  stopLeftovers(c.home);
  if (!options.keep) rmSync(join(c.live, "code", project.name, "node_modules"), { recursive: true, force: true });
}

async function main() {
  const { positionals, values: v } = parseArgs({ allowPositionals: true, options: {
    home: { type: "string" }, out: { type: "string", default: "over-time-results.jsonl" }, arms: { type: "string", default: "none,new" }, old: { type: "string" }, new: { type: "string" }, projects: { type: "string" }, sessions: { type: "string", default: "10" },
    repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "2" }, model: { type: "string" }, budget: { type: "string", default: "3" }, "max-usd": { type: "string", default: "20" }, minutes: { type: "string", default: "30" }, learn: { type: "string", default: "claude" }, switches: { type: "string" },
    wait: { type: "string", default: "60" }, stub: { type: "boolean", default: false }, keep: { type: "boolean", default: false },
  } });
  if (positionals[0] === "report") return report(readLines(v.out));
  if (positionals[0] !== "run") throw new Error("Usage: node bench/over-time/run.mjs run --home <folder> --new <package.tgz> [--old <package.tgz>] [--arms none,new] [--projects a,b] [--sessions 10] [--repeat 1] [--parallel 2] [--model name] [--budget 3] [--max-usd 20] [--minutes 30] [--learn claude|plain] [--switches chat_notes] [--out file] [--stub] | report --out file");
  const data = dataFolder(v.home), arms = v.arms.split(","), wanted = v.projects?.split(","), results = readLines(v.out);
  for (const name of wanted ?? []) if (!PROJECTS.some((p) => p.name === name)) throw new Error(`Unknown project: ${name}`);
  if (results.some((r) => Boolean(r.stub) !== v.stub)) throw new Error(`${v.out} holds ${v.stub ? "real" : "stub"} runs; use another --out`);
  const [sessions, repeat, parallel, budget, max, minutes, wait] = ["sessions", "repeat", "parallel", "budget", "max-usd", "minutes", "wait"].map((k) => { const n = Number(v[k]); if (!(n >= 0)) throw new Error(`--${k} needs a number`); return n; });
  const options = { data, out: v.out, packages: packages(data, arms, v), sessions, budget, minutes, wait, model: v.model, learn: v.learn, switches: v.switches?.split(",") ?? [], stub: v.stub, keep: v.keep, ...claudeProgram(v.stub, join(HERE, "stub", "over-time.mjs")) };
  const gate = new Gate(max, sum(results.map((r) => r.spent))), queue = plan(PROJECTS.filter((p) => !wanted || wanted.includes(p.name)), arms, repeat), problems = [];
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let chain = queue.shift(); chain; chain = queue.shift()) await runChain(chain, results, gate, options, console.log).catch((e) => { problems.push(e.message); console.error(`${chain.project.name} ${chain.arm}: ${e.message}`); });
  }));
  console.log(`Spent $${gate.spent.toFixed(2)} in ${v.out}.`);
  report(readLines(v.out));
  if (problems.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
