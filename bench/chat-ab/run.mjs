#!/usr/bin/env node
// Does Hunch remember what was only said in chat? See README.md.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { HISTORY } from "../history-ab/history.mjs";
import { baseRepo } from "../history-ab/run.mjs";
import { TASKS } from "../history-ab/tasks.mjs";
import { behaves, git, hunch, runAgent } from "../rules-ab/run.mjs";
import { CASES } from "./cases.mjs";

const HUNCH = resolve(dirname(fileURLToPath(import.meta.url)), "../../dist/cli/index.js");
export const ARMS = ["none", "commits", "chat"];
// Where the lesson was learned; one task then asks for a new file.
const fileOf = (id) => HISTORY.find((h) => h.id === id).file;

/** The service as it was before the twelve commits. */
export function oldRepo() {
  const root = join(mkdtempSync(join(tmpdir(), "chat-ab-")), "orders-service");
  baseRepo(root, "commits");
  for (const c of CASES) appendFileSync(join(root, fileOf(c.id)), c.gone);
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Orders service");
  return root;
}

export function commitCase(root, c) {
  const file = join(root, fileOf(c.id));
  writeFileSync(file, readFileSync(file, "utf8").replace(c.gone, () => ""));
  git(root, "commit", "-q", "--no-verify", "-am", c.subject);
}

/** Send the chat through the prompt hook, as Claude Code would: each question is the transcript's last answer. */
export function talk(root, c) {
  const transcript = join(dirname(root), "transcript.jsonl");
  let lines = "";
  for (const { asked, said } of c.chat) {
    lines += `${JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), message: { content: [{ type: "text", text: asked }] } })}\n`;
    writeFileSync(transcript, lines);
    execFileSync(process.execPath, [HUNCH, "hook", "--provider", "claude"], { cwd: root, stdio: ["pipe", "ignore", "inherit"], env: { ...process.env, CLAUDE_PROJECT_DIR: root, HUNCH_HOOK_DAEMON: "0" },
      input: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: `chat-ab-${c.id}`, prompt_id: String(lines.length), transcript_path: transcript, cwd: root, prompt: said }) });
  }
}

const decisions = (root) => { const dir = join(root, ".hunch", "decisions"); return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))); };
const textOf = (d) => [d.title, d.context, d.decision, ...d.consequences, ...d.alternatives_rejected].join("\n");
/** Did the record of this commit keep the lesson, and leave the noise out? */
export function captured(records, c) {
  const texts = records.map(textOf);
  const text = texts.join("\n");
  return { lesson: texts.length > 0 && c.keep.every((re) => re.test(text)), noise: c.never.source !== "^$" && c.never.test(text) };
}

function init(root, arm) {
  hunch(root, "init", "--firmness", "strict", "--no-providers", "--no-auto-commit");
  const file = join(root, ".hunch", "config.json");
  const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  writeFileSync(file, `${JSON.stringify({ ...config, hooks: { ...config.hooks, chat_notes: arm === "chat" } }, null, 2)}\n`);
}

function capture(arm, memory) {
  const root = oldRepo();
  try {
    init(root, arm);
    const rows = [];
    for (const c of CASES) {
      talk(root, c);
      const known = new Set(decisions(root).map((d) => d.id));
      commitCase(root, c);
      execFileSync(process.execPath, [HUNCH, "sync", "--quiet", "--no-commit"], { cwd: root, env: { ...process.env, HUNCH_INITIATOR: "claude", HUNCH_SYNTH_PROVIDER: "claude" }, stdio: ["ignore", "ignore", "inherit"] });
      const records = decisions(root).filter((d) => !known.has(d.id));
      rows.push({ arm, id: c.id, lang: c.lang, ...captured(records, c), source: records.map((d) => d.provenance.evidence.find((e) => e.startsWith("synth:"))).join(" "), records });
      console.log(`${arm} ${c.id}: ${rows.at(-1).lesson ? "lesson kept" : "lesson missing"}${rows.at(-1).noise ? ", noise kept" : ""} (${rows.at(-1).source || "no record"})`);
    }
    mkdirSync(memory, { recursive: true });
    writeFileSync(join(memory, `${arm}.json`), `${JSON.stringify(rows, null, 2)}\n`);
    return rows;
  } finally { rmSync(dirname(root), { recursive: true, force: true }); }
}

/** The repository after the twelve commits, with the records a capture made. */
export function makeRepo(arm, rows) {
  const root = oldRepo();
  for (const c of CASES) commitCase(root, c);
  if (arm !== "none") {
    init(root, "commits"); // the task's own prompt is not part of the test
    for (const d of rows.flatMap((r) => r.records)) writeFileSync(join(root, ".hunch", "decisions", `${d.id}.json`), `${JSON.stringify(d, null, 2)}\n`);
    hunch(root, "index");
    hunch(root, "grounding", "--refresh", "--quiet");
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-verify", "--allow-empty", "-m", "Set up the assistant");
  return root;
}

async function runOne({ arm, task, round }, options) {
  const root = makeRepo(arm, arm === "none" ? [] : JSON.parse(readFileSync(join(options.memory, `${arm}.json`), "utf8")));
  try {
    const agent = await runAgent(root, arm === "none" ? "none" : "hunch", task, options);
    const works = behaves(root, task), lesson = behaves(root, { ...task, check: task.lesson });
    git(root, "add", "-A");
    return { task: task.id, lang: CASES.find((c) => c.id === task.id).lang, round, works: works.ok, why: works.why, repeated: !lesson.ok, ...agent, arm, diff: git(root, "diff", "--cached", "-U0", "HEAD", "--", "src") };
  } finally { rmSync(dirname(root), { recursive: true, force: true }); }
}

export function summary(results) {
  return ARMS.flatMap((arm) => {
    const all = results.filter((r) => r.arm === arm && !r.failed);
    if (!all.length) return [];
    const mean = (key) => all.reduce((n, r) => n + (r[key] ?? 0), 0) / all.length;
    const repeated = (list) => `${list.filter((r) => r.repeated).length}/${list.length}`;
    return [{ arm, "repeated a mistake": repeated(all), "said in Hebrew": repeated(all.filter((r) => r.lang === "he")), "task works": `${all.filter((r) => r.works).length}/${all.length}`,
      turns: mean("turns").toFixed(1), seconds: (mean("ms") / 1000).toFixed(0), usd: mean("usd").toFixed(3) }];
  });
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    arms: { type: "string" }, tasks: { type: "string" }, repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "3" }, model: { type: "string" }, budget: { type: "string", default: "2" },
    total: { type: "string", default: "6" }, memory: { type: "string", default: "chat-ab-memory" }, out: { type: "string", default: "chat-ab-results.jsonl" },
  } });
  const [command] = positionals;
  const arms = (values.arms ?? (command === "capture" ? "commits,chat" : ARMS.join(","))).split(",");
  for (const arm of arms) if (!ARMS.includes(arm) || (command === "capture" && arm === "none")) throw new Error(`Unknown arm: ${arm}`);
  if (command === "capture") {
    return console.table(arms.map((arm) => {
      const rows = capture(arm, values.memory);
      const kept = (list) => `${list.filter((r) => r.lesson).length}/${list.length}`;
      return { arm, "kept the lesson": kept(rows), "said in Hebrew": kept(rows.filter((r) => r.lang === "he")), "kept noise": rows.filter((r) => r.noise).length };
    }));
  }
  const read = () => (existsSync(values.out) ? readFileSync(values.out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  if (command === "report") return console.table(summary(read()));
  if (command !== "run") throw new Error("Usage: node bench/chat-ab/run.mjs capture|run|report [--arms none,commits,chat] [--memory folder] [--tasks id,id] [--repeat 1] [--parallel 3] [--model name] [--budget 2] [--total 6] [--out file]");
  const wanted = values.tasks?.split(",");
  const queue = [];
  for (let round = 1; round <= Number(values.repeat); round++) for (const task of TASKS.filter((t) => !wanted || wanted.includes(t.id))) for (const arm of arms) queue.push({ arm, task, round });
  const total = queue.length;
  let done = 0, spent = 0;
  await Promise.all(Array.from({ length: Number(values.parallel) }, async () => {
    while (queue.length && spent < Number(values.total)) {
      const r = await runOne(queue.shift(), values);
      spent += r.usd ?? 0;
      appendFileSync(values.out, `${JSON.stringify(r)}\n`);
      console.log(`${++done}/${total} $${spent.toFixed(2)} ${r.arm} ${r.task}: ${r.failed ? `run failed: ${r.failed}` : `${r.works ? "works" : "does not work"}${r.repeated ? ", repeated the mistake" : ""}`}`);
    }
  }));
  if (queue.length) console.log(`Stopped at the --total limit with ${queue.length} runs left.`);
  console.table(summary(read()));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
