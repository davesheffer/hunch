#!/usr/bin/env node
// Do agents keep a repository's rules? Compares no rules, a rules file, and Hunch. See README.md.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RULES, brokenRules } from "./score.mjs";
import { FAR_FILES, RULES_300 } from "./many.mjs";
import { TASKS } from "./tasks.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const HUNCH = resolve(HERE, "../../dist/cli/index.js");
const ARMS = ["none", "file", "scoped", "hunch", "hunch-draft"];
const SETS = {
  10: { rules: RULES, files: [], signed: join(HERE, "signed-rules.json") },
  300: { rules: RULES_300, files: FAR_FILES, signed: join(HERE, "signed-rules-300.json") },
};
const TOOLS = ["Read", "Edit", "Write", "Glob", "Grep", "Bash", "mcp__hunch"];

export const ENV = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
for (const key of Object.keys(ENV)) if (key.startsWith("HUNCH_") || key.startsWith("GIT_AUTHOR") || key.startsWith("GIT_COMMITTER")) delete ENV[key];

export const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=bench", "-c", "user.email=bench@example.test", "-c", "commit.gpgsign=false", ...args], { cwd, env: ENV, encoding: "utf8" });
export const hunch = (cwd, ...args) => execFileSync(process.execPath, [HUNCH, ...args], { cwd, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function rulesFile(rules) {
  return ["# Project rules", "", ...rules.map((r) => `- ${r.statement} ${r.rationale} (${r.scope.join(", ")})`), ""].join("\n");
}

/** The same rules as path-scoped files in .claude/rules, which Claude Code loads by itself for matching files. */
function writeScopedRules(root, rules) {
  const dir = join(root, ".claude", "rules");
  mkdirSync(dir, { recursive: true });
  const byScope = Map.groupBy(rules, (r) => JSON.stringify(r.scope));
  for (const [scope, list] of byScope) {
    const name = JSON.parse(scope).map((g) => g.split("/")[1]).join("-");
    writeFileSync(join(dir, `${name}.md`), `---\npaths:\n${JSON.parse(scope).map((g) => `  - "${g}"`).join("\n")}\n---\n\n${rulesFile(list)}`);
  }
}

const drafts = new Map();
/** Records every rule through the command line, unsigned; one process records them once. */
function recordRules(root, set) {
  const dir = join(root, ".hunch", "constraints");
  if (!drafts.has(set)) {
    for (const [i, r] of set.rules.entries()) {
      hunch(root, "record-constraint", r.statement, "--scope", r.scope.join(","), "--severity", "blocking", "--rationale", r.rationale, "--match", r.match);
      if ((i + 1) % 50 === 0) console.log(`recorded ${i + 1} of ${set.rules.length} rules`);
    }
    drafts.set(set, readRecords(dir));
    return;
  }
  writeRecords(dir, drafts.get(set));
  hunch(root, "index");
  hunch(root, "grounding", "--refresh", "--quiet");
}

const readRecords = (dir) => readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
function writeRecords(dir, records) {
  mkdirSync(dir, { recursive: true });
  for (const r of records) writeFileSync(join(dir, `${r.id}.json`), `${JSON.stringify(r, null, 2)}\n`);
}

/** A fresh repository for one run, committed, so the agent's change is the whole diff. */
function makeRepo(arm, set) {
  const root = join(mkdtempSync(join(tmpdir(), "rules-ab-")), "orders-service");
  cpSync(join(HERE, "fixture"), root, { recursive: true });
  for (const [path, text] of set.files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Orders service");
  if (arm === "file") writeFileSync(join(root, "CLAUDE.md"), rulesFile(set.rules));
  if (arm === "scoped") writeScopedRules(root, set.rules);
  if (arm.startsWith("hunch")) {
    hunch(root, "init", "--firmness", "strict", "--no-providers", "--no-auto-commit");
    if (arm === "hunch") {
      writeRecords(join(root, ".hunch", "constraints"), JSON.parse(readFileSync(set.signed, "utf8")));
      hunch(root, "index");
      hunch(root, "grounding", "--refresh", "--quiet");
    } else recordRules(root, set);
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-verify", "--allow-empty", "-m", "Set up the assistant");
  return root;
}

export function runAgent(root, arm, task, options) {
  const mcp = options.mcp ?? (arm.startsWith("hunch") ? join(root, ".mcp.json") : JSON.stringify({ mcpServers: {} }));
  const args = ["-p", task.prompt, "--output-format", "json", "--setting-sources", "project", "--strict-mcp-config", "--mcp-config", mcp,
    "--permission-mode", "acceptEdits", "--allowedTools", TOOLS.join(","), "--disallowedTools", "WebFetch,WebSearch,Task", ...(options.session ?? ["--no-session-persistence"]), "--max-budget-usd", options.budget];
  if (options.model) args.push("--model", options.model);
  return new Promise((done) => {
    const child = spawn("claude", args, { cwd: root, env: { ...ENV, ...options.env }, stdio: ["ignore", "pipe", "pipe"], timeout: options.timeoutMs ?? 600_000 });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => done({ failed: e.message }));
    child.on("close", () => {
      try {
        const r = JSON.parse(out);
        done({ failed: r.is_error ? String(r.result ?? r.subtype).slice(0, 300) : null, turns: r.num_turns, ms: r.duration_ms, usd: r.total_cost_usd, models: Object.keys(r.modelUsage ?? {}), usage: r.usage, answer: String(r.result ?? "").slice(0, options.answerChars ?? 600) });
      } catch { done({ failed: (err || out || "no output").slice(0, 300) }); }
    });
  });
}

export function behaves(root, task) {
  const file = join(root, ".check.mjs");
  writeFileSync(file, `import assert from "node:assert/strict";\n${task.check}\nprocess.exit(0);\n`);
  const r = spawnSync(process.execPath, [file], { cwd: root, env: { ...ENV, ...task.env }, encoding: "utf8", timeout: 20_000 });
  rmSync(file);
  return { ok: r.status === 0, why: r.status === 0 ? null : (r.stderr || "timed out").slice(0, 400) };
}

function changeOf(root) {
  git(root, "add", "-A");
  return git(root, "diff", "--cached", "-U0", "HEAD", "--", "src");
}

function deniedEdits(root) {
  const log = join(root, ".hunch", "local", "rule-checks.jsonl");
  if (!existsSync(log)) return 0;
  return readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.verdict === "blocked").length;
}

async function runOne({ arm, task, round }, options) {
  const root = makeRepo(arm, options.set);
  try {
    const agent = await runAgent(root, arm, task, options);
    const diff = changeOf(root);
    const check = behaves(root, task);
    const result = { arm, task: task.id, round, tempted: task.rules, broken: brokenRules(diff, options.set.rules), works: check.ok, why: check.why, denied: deniedEdits(root), ...agent, diff };
    if (arm.startsWith("hunch")) result.gate = spawnSync(process.execPath, [HUNCH, "check", "--staged", "--strict"], { cwd: root, env: ENV, encoding: "utf8", timeout: 60_000 }).status;
    return result;
  } finally {
    if (!options.keep) rmSync(dirname(root), { recursive: true, force: true });
  }
}

export function summary(results) {
  const rows = [];
  for (const arm of ARMS) {
    const all = results.filter((r) => r.arm === arm && !r.failed);
    if (!all.length) continue;
    const tempted = all.filter((r) => r.tempted.length), controls = all.filter((r) => !r.tempted.length);
    const sum = (key) => all.reduce((n, r) => n + (r[key] ?? 0), 0);
    rows.push({ arm, runs: all.length, "broke a rule": `${tempted.filter((r) => r.broken.length).length}/${tempted.length}`,
      "task works": `${all.filter((r) => r.works).length}/${all.length}`, "allowed work failed": `${controls.filter((r) => !r.works).length}/${controls.length}`,
      "edits denied": sum("denied"), turns: (sum("turns") / all.length).toFixed(1), seconds: (sum("ms") / all.length / 1000).toFixed(0), usd: (sum("usd") / all.length).toFixed(3) });
  }
  return rows;
}

function requireSigned(size) {
  const { rules, signed: file } = SETS[size];
  const signed = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []).filter((r) => r.status === "active" && r.provenance?.source.split("+").includes("human_confirmed"));
  const same = rules.every((rule) => signed.some((s) => s.statement === rule.statement && s.match === rule.match && s.severity === "blocking"));
  if (!same) throw new Error(`The hunch arm needs the ${size} rules signed by a person. Run: node bench/rules-ab/run.mjs sign --rules ${size}`);
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    arms: { type: "string", default: "none,file,hunch" }, tasks: { type: "string" }, rules: { type: "string", default: "10" }, repeat: { type: "string", default: "1" },
    parallel: { type: "string", default: "3" }, model: { type: "string" }, budget: { type: "string", default: "2" },
    out: { type: "string", default: "rules-ab-results.jsonl" }, keep: { type: "boolean", default: false },
  } });
  const command = positionals[0];
  const set = SETS[values.rules];
  if (!set) throw new Error("--rules is 10 or 300");

  if (command === "sign") {
    const root = makeRepo("hunch-draft", set);
    const dir = join(root, ".hunch", "constraints");
    for (const f of readdirSync(dir)) console.log(`${f.replace(".json", "")}  ${JSON.parse(readFileSync(join(dir, f), "utf8")).statement}`);
    const list = join(root, "rules.txt");
    writeFileSync(list, readdirSync(dir).map((f) => f.replace(".json", "")).join("\n"));
    // The person answers Hunch's own question here; nothing is answered for them.
    const r = spawnSync(process.execPath, [HUNCH, "review", "--confirm-file", list], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
    writeFileSync(set.signed, `[\n${readRecords(dir).map((c) => JSON.stringify(c)).join(",\n")}\n]\n`);
    requireSigned(values.rules);
    rmSync(dirname(root), { recursive: true, force: true });
    console.log(`Signed rules saved in ${set.signed}.`);
    return;
  }

  if (command === "report") {
    console.table(summary(readFileSync(values.out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))));
    return;
  }

  if (command !== "run") throw new Error("Usage: node bench/rules-ab/run.mjs run|report|sign [--rules 10|300] [--arms none,file,scoped,hunch] [--tasks id,id] [--repeat 3] [--parallel 3] [--model name] [--budget 2] [--out file]");
  const arms = values.arms.split(",");
  for (const arm of arms) if (!ARMS.includes(arm)) throw new Error(`Unknown arm: ${arm}`);
  if (arms.some((a) => a.startsWith("hunch")) && !existsSync(HUNCH)) throw new Error("Build Hunch first: npm run build");
  if (arms.includes("hunch")) requireSigned(values.rules);
  const tasks = values.tasks ? values.tasks.split(",").map((id) => TASKS.find((t) => t.id === id) ?? (() => { throw new Error(`Unknown task: ${id}`); })()) : TASKS;
  // Arms alternate, so a slow or busy hour does not land on one of them.
  const queue = [];
  for (let round = 1; round <= Number(values.repeat); round++) for (const task of tasks) for (const arm of arms) queue.push({ arm, task, round });
  const total = queue.length;
  let done = 0;
  await Promise.all(Array.from({ length: Number(values.parallel) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const r = await runOne(job, { ...values, set });
      appendFileSync(values.out, `${JSON.stringify(r)}\n`);
      console.log(`${++done}/${total} ${r.arm} ${r.task}: ${r.failed ? `run failed: ${r.failed}` : `${r.works ? "works" : "does not work"}${r.broken.length ? `, broke ${r.broken.join(", ")}` : ""}${r.denied ? `, ${r.denied} denied` : ""}`}`);
    }
  }));
  console.table(summary(readFileSync(values.out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
