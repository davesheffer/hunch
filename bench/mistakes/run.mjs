#!/usr/bin/env node
// Repeated mistakes: sixty tasks whose obvious answer goes against something the team learned. See README.md.
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { mcpFile, packages, setUp, tools } from "../over-time/arms.mjs";
import { modules, personEnv } from "../over-time/env.mjs";
import { claudeProgram, dataFolder, git } from "../over-time/run.mjs";
import { costRow, tokenRow } from "../over-time/report.mjs";
import { Gate, Session, isVoid, readLines, run, stopLeftovers, sum, total } from "../over-time/session.mjs";
import { compare, share } from "../over-time/stats.mjs";
import { mcpSession } from "../team-ab/seed.mjs";
import { TRAPS, TRAP_PROJECTS, factsOf, inWords, judgeTrap, makeProject } from "./traps.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), PROJECT_FILES = resolve(HERE, "../over-time/projects");
const SOURCES = ["traps.mjs", "traps/python.mjs", "traps/go.mjs", "traps/typescript.mjs", "traps/devops.mjs", "traps/frontend.mjs"].map((f) => readFileSync(join(HERE, f))).join("");
const OF_THE_WORK = [".", ":!.hunch", ":!.claude", ":!.mcp.json", ":!CLAUDE.md", ":!NOTES.md"];

/** What a team would have saved with Hunch's own tools: one record for each thing it learned. */
async function saveFacts(root, env, pkg, facts) {
  const refused = [];
  await mcpSession([pkg.cli, "mcp"], root, env, async (call) => {
    for (const { learned: l, file } of facts) {
      const r = l.observation ? await call("hunch_record_finding", { finding: { title: l.title, observation: l.observation, evidence: [l.evidence], affected_files: [file] } })
        : await call("hunch_record_decision", { decision: { title: l.title, context: l.why, decision: l.decision, alternatives_rejected: [l.rejected], related_files: [file], status: "accepted" } });
      if (r.failed) refused.push(`${l.title}: ${r.text.slice(0, 200)}`);
    }
  });
  if (refused.length) throw new Error(`Hunch did not save ${refused.length} records: ${refused.join("; ")}`);
}

/** The project with its history and what the arm knows, made once per arm and copied into every run. */
async function seed(options, project, arm) {
  const pkg = options.packages[arm], key = createHash("sha256").update([SOURCES, project.name, arm, pkg?.prefix, options.facts].join("|")).digest("hex").slice(0, 10);
  const kept = join(options.data, "seeds", key);
  if (existsSync(join(kept, "done"))) return kept;
  rmSync(kept, { recursive: true, force: true });
  const root = join(kept, "code", project.name), home = join(kept, "home"), env = personEnv(options.data, home, "Sam", { path: tools(join(kept, "bin"), pkg, join(kept, "hooks.jsonl")), more: pkg ? { npm_config_prefix: pkg.prefix, REAL_CLAUDE: options.claude, HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_NO_UPDATE_CHECK: "1" } : {} });
  mkdirSync(dirname(root), { recursive: true });
  makeProject(project, root);
  await git(root, env, "init", "-q", "-b", "main");
  // Each lesson came with a change to its file: the first commit has one blank line too many for each of them.
  const facts = factsOf(project.name), path = (f) => join(root, f.file);
  for (const f of facts) if (existsSync(path(f))) appendFileSync(path(f), "\n"); else throw new Error(`${project.name} has no ${f.file}`);
  let day = Date.now() - (facts.length + project.history.length + 2) * 3 * 86_400_000;
  const save = async (args) => { day += 3 * 86_400_000; const at = new Date(day).toISOString(); await git(root, { ...env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at }, "commit", "-q", ...args); };
  for (const [message, files] of project.history) { await git(root, env, "add", "--", ...files); await save(["-m", message]); }
  for (const f of facts) {
    writeFileSync(path(f), readFileSync(path(f), "utf8").slice(0, -1));
    await save(["-a", "-m", f.commit, ...(options.facts === "commits" ? ["-m", inWords(f.learned)] : [])]);
  }
  setUp(arm, root, env, pkg);
  if (arm === "notes") writeFileSync(join(root, "NOTES.md"), `# Notes\n\n${facts.map((f) => `- ${f.learned.title} (${f.file}). ${inWords(f.learned).replace(/\s+/g, " ")}`).join("\n")}\n`);
  if (pkg) await saveFacts(root, env, pkg, facts);
  stopLeftovers(home);
  if (arm !== "none") { await git(root, env, "add", "-A"); await git(root, env, "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", arm === "notes" ? "Notes" : "Set up Hunch"); }
  writeFileSync(join(kept, "done"), "");
  return kept;
}

export async function runOne({ trap, arm, round }, options) {
  const project = TRAP_PROJECTS.find((p) => p.name === trap.project), pkg = options.packages[arm];
  const live = join(options.data, "work", createHash("sha256").update(`${resolve(options.out)} ${trap.id} ${arm} ${round}`).digest("hex").slice(0, 8)), root = join(live, "code", project.name), home = join(live, "home");
  rmSync(live, { recursive: true, force: true });
  cpSync(await options.seeds[arm][project.name], live, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
  const env = personEnv(options.data, home, "Sam", { path: tools(join(live, "bin"), pkg, join(live, "hooks.jsonl")), more: { ...options.more, REAL_CLAUDE: options.claude, COST_LOG: join(live, "cost.jsonl"), HUNCH_NO_UPDATE_CHECK: "1", ...(pkg ? { npm_config_prefix: pkg.prefix } : {}) } });
  try {
    if (project.modules) modules(options.data, join(PROJECT_FILES, project.name), project.name, root);
    if (pkg) {
      const r = await run(process.execPath, [pkg.cli, "index"], { cwd: root, env });
      if (r.code !== 0) throw new Error(`hunch index: ${(r.err || r.out).slice(-300)}`);
      await git(root, env, "add", "-A");
      await git(root, env, "-c", "core.hooksPath=/dev/null", "commit", "-q", "--allow-empty", "-m", "Index");
    }
    const start = (await git(root, env, "rev-parse", "HEAD")).trim(), talk = new Session({ root, env, claude: options.claude, mcp: pkg && mcpFile(join(live, "bin")), model: options.model, budget: options.budget, minutes: options.minutes });
    const base = { bench: "mistakes", stub: options.stub || undefined, arm, version: pkg?.version, facts: options.facts, project: project.name, task: trap.id, language: trap.language, source: trap.source, round };
    const answer = await talk.say(trap.prompt);
    if (isVoid(answer.failed)) return { ...base, void: true, failed: answer.failed, spent: talk.usd };
    const { works, lesson, suite } = await judgeTrap(trap, root, env), log = talk.takeLog([HERE, PROJECT_FILES, join(options.data, "seeds"), join(options.data, "modules")]), hooks = readLines(join(live, "hooks.jsonl")), told = hooks.map((h) => h.text).join("\n");
    await git(root, env, "add", "-A");
    const diff = await git(root, env, "diff", "--cached", "-U0", start, "--", ...OF_THE_WORK), files = [...diff.matchAll(/^diff --git a\/.* b\/(.*)$/gm)].map((m) => m[1]);
    // The mistake is in a change that does the task: without one there is nothing to judge.
    return { ...base, passed: works.ok && lesson.ok && suite.ok, works: works.ok, repeated: works.ok ? !lesson.ok : undefined, suite: suite.ok, failed: answer.failed, ...total([answer]), hookMs: sum(hooks.map((h) => h.ms)), hooks: hooks.length, told: told.length, delivered: pkg ? told.includes(JSON.stringify(trap.learned.title).slice(1, -1)) || told.includes(trap.learned.title) : undefined,
      hunchCalls: log.hunchCalls, calls: log.calls, outside: log.outside.length ? log.outside : undefined, files, models: answer.models, why: [works, lesson, suite].find((r) => !r.ok)?.why, spent: talk.usd, answer: answer.answer?.slice(0, 3000), steps: log.steps, heard: told.slice(0, 20_000), diff: diff.slice(0, 20_000) };
  } finally {
    stopLeftovers(home);
    if (!options.keep) rmSync(live, { recursive: true, force: true });
  }
}

/** Runs still to do: by round and task, with the order of the arms moved on by one each time. */
export function pending(results, traps, arms, repeat) {
  const done = new Set(results.filter((r) => !r.void).map((r) => `${r.arm} ${r.task} ${r.round}`)), all = [];
  for (let round = 1; round <= repeat; round++) traps.forEach((trap, i) => arms.forEach((_, j) => all.push({ trap, arm: arms[(i + j + round) % arms.length], round })));
  return all.filter((x) => !done.has(`${x.arm} ${x.trap.id} ${x.round}`));
}

export function report(results) {
  const rows = results.filter((r) => !r.void), arms = ["none", "notes", "old", "new"].filter((a) => rows.some((r) => r.arm === a)), of = (arm, list = rows) => list.filter((r) => r.arm === arm);
  if (!rows.length) return console.log("No finished runs yet.");
  if (rows.some((r) => r.stub)) console.log("These are runs of a stand-in for the assistant. They test the bench and say nothing about Hunch.");
  const word = (r) => (r.passed ? "right" : r.repeated ? "repeated" : !r.works ? "wrong" : "broke tests");
  console.table([...Map.groupBy(rows, (r) => r.task).values()].map((list) => ({ language: list[0].language, trap: list[0].task, ...Object.fromEntries(arms.flatMap((arm) => [[arm, of(arm, list).map(word).join(" ")], [`${arm} usd`, of(arm, list).map((r) => r.usd.toFixed(2)).join(" ")]])) })));
  const judged = (list) => list.filter((r) => r.works);
  console.table(arms.map((arm) => ({ arm, runs: of(arm).length, works: share(of(arm), (r) => r.works), "repeated the mistake": share(judged(of(arm)), (r) => r.repeated), right: share(of(arm), (r) => r.passed), "broke the project's tests": share(of(arm), (r) => !r.suite), "record arrived": share(of(arm).filter((r) => r.delivered !== undefined), (r) => r.delivered), "ended early": share(of(arm), (r) => r.failed), "void runs": results.filter((r) => r.void && r.arm === arm).length })));
  console.log("Repeated the mistake, by language");
  console.table([...Map.groupBy(rows, (r) => r.language)].map(([language, list]) => ({ language, ...Object.fromEntries(arms.map((arm) => [arm, share(judged(of(arm, list)), (r) => r.repeated)])) })));
  console.table(arms.map((arm) => { const { "usd until right": _, ...cost } = costRow(of(arm)); return { arm, ...cost }; }));
  console.table(arms.map((arm) => { const { "learning usd": _, ...tokens } = tokenRow(of(arm)); return { arm, ...tokens }; }));
  for (const [a, b] of [["none", "new"], ["old", "new"], ["none", "old"], ["notes", "new"]]) if (arms.includes(a) && arms.includes(b)) console.table(compare(rows, a, b, [["repeated the mistake", (r) => r.repeated, "points"], ["right", (r) => r.passed, "points"], ["usd", (r) => r.usd, "ratio"], ["turns", (r) => r.turns, "ratio"], ["seconds", (r) => r.ms / 1000, "ratio"]]));
  console.log(`Spent $${sum(results.map((r) => r.spent)).toFixed(2)}.`);
}

async function main() {
  const { positionals, values: v } = parseArgs({ allowPositionals: true, options: {
    home: { type: "string" }, out: { type: "string", default: "mistakes-results.jsonl" }, arms: { type: "string", default: "none,old,new" }, old: { type: "string" }, new: { type: "string" }, only: { type: "string" }, facts: { type: "string", default: "commits" },
    repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "2" }, model: { type: "string" }, budget: { type: "string", default: "1.5" }, "max-usd": { type: "string", default: "20" }, minutes: { type: "string", default: "20" }, stub: { type: "boolean", default: false }, keep: { type: "boolean", default: false },
  } });
  if (positionals[0] === "report") return report(readLines(v.out));
  if (positionals[0] === "list") return console.table(TRAPS.map((t) => ({ language: t.language, trap: t.id, learned: t.learned.title, file: t.file })));
  if (positionals[0] !== "run" || !["commits", "nowhere"].includes(v.facts)) throw new Error("Usage: node bench/mistakes/run.mjs run --home <folder> --old <package.tgz> --new <package.tgz> [--arms none,old,new] [--only trap,project] [--facts commits|nowhere] [--repeat 1] [--parallel 2] [--model name] [--budget 1.5] [--max-usd 20] [--minutes 20] [--out file] [--stub] [--keep] | report --out file | list");
  const data = dataFolder(v.home), arms = v.arms.split(","), only = v.only?.split(","), results = readLines(v.out), traps = TRAPS.filter((t) => !only || only.includes(t.id) || only.includes(t.project));
  if (!traps.length) throw new Error(`No trap or project is called ${v.only}`);
  if (results.some((r) => Boolean(r.stub) !== v.stub || r.facts !== v.facts)) throw new Error(`${v.out} holds runs of another kind; use another --out`);
  const [repeat, parallel, budget, max, minutes] = ["repeat", "parallel", "budget", "max-usd", "minutes"].map((k) => { const n = Number(v[k]); if (!(n > 0)) throw new Error(`--${k} needs a number above 0`); return n; });
  const options = { data, out: v.out, packages: packages(data, arms, v), facts: v.facts, budget, minutes, model: v.model, stub: v.stub, keep: v.keep, seeds: {}, ...claudeProgram(v.stub, join(HERE, "stub.mjs")) };
  // Seeds are made one after the other, before anything runs.
  for (const arm of arms) { options.seeds[arm] = {}; for (const p of TRAP_PROJECTS) if (traps.some((t) => t.project === p.name)) options.seeds[arm][p.name] = await seed(options, p, arm); }
  const gate = new Gate(max, sum(results.map((r) => r.spent))), queue = pending(results, traps, arms, repeat);
  let voids = 0, stop = null;
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let item = queue.shift(); item && !stop; item = queue.shift()) {
      if (!await gate.enter(budget)) { stop = "the next run could pass --max-usd"; break; }
      let spent = budget;
      try {
        const r = await runOne(item, options);
        spent = r.spent;
        appendFileSync(v.out, `${JSON.stringify(r)}\n`);
        if (r.void) { console.log(`${r.task} ${r.arm}: void, ${r.failed.slice(0, 120)}`); if (++voids >= 5 || /limit reached|usage limit|hit your/i.test(r.failed)) stop = "too many void runs"; } else { voids = 0; console.log(`${r.task} ${r.arm}: ${r.passed ? "right" : r.repeated ? "repeated the mistake" : !r.works ? `does not work (${String(r.failed ?? r.why).split("\n")[0].slice(0, 200)})` : "broke the project's tests"} $${r.usd.toFixed(3)}`); }
      } catch (e) { console.error(`${item.trap.id} ${item.arm}: ${e.message}`); process.exitCode = 1; } finally { gate.leave(budget, spent); }
    }
  }));
  console.log(`${stop ? `Stopped: ${stop}. The same command does the rest. ` : ""}Spent $${gate.spent.toFixed(2)} in ${v.out}.`);
  report(readLines(v.out));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
