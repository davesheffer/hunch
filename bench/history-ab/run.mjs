#!/usr/bin/env node
// Do agents repeat a mistake the team already learned from? See README.md.
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { behaves, git, hunch, runAgent } from "../rules-ab/run.mjs";
import { FAR_FILES } from "../rules-ab/many.mjs";
import { ALL, CODE, documents, HISTORY, note, records } from "./history.mjs";
import { TASKS } from "./tasks.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
// none: the documents are there, nobody mentions them. docs: CLAUDE.md says to check them.
// notes: a person keeps the same facts current in path-scoped files. hunch: the facts are Hunch records.
export const ARMS = ["none", "docs", "notes", "hunch"];

function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

export function baseRepo(root, facts = "docs") {
  cpSync(resolve(HERE, "../rules-ab/fixture"), root, { recursive: true });
  write(root, { ...Object.fromEntries(FAR_FILES), ...documents(facts), ...CODE });
}

/** One commit per fact, on the file it is about, that explains it in full. */
function commitFacts(root) {
  const dated = [...ALL].sort((a, b) => a.date.localeCompare(b.date));
  const text = (h) => readFileSync(join(root, h.file), "utf8");
  for (const h of dated) writeFileSync(join(root, h.file), `${text(h)}\n`);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Orders service");
  for (const h of dated) {
    writeFileSync(join(root, h.file), text(h).slice(0, -1));
    git(root, "commit", "-qam", h.title, "-m", h.cause ?? note(h), "--date", `${h.date}T09:00:00Z`);
  }
}

export function makeRepo(arm, facts = "docs") {
  const root = join(mkdtempSync(join(tmpdir(), "history-ab-")), "orders-service");
  baseRepo(root, facts);
  git(root, "init", "-q", "-b", "main");
  if (facts === "commits") commitFacts(root);
  else {
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Orders service");
  }
  if (arm === "docs") write(root, { "CLAUDE.md": "# orders-service\n\nPast decisions are in docs/decisions and past incidents in docs/incidents. Check the ones that concern a file before you change it.\n" });
  if (arm === "notes") {
    for (const [folder, list] of Map.groupBy(ALL, (h) => dirname(h.file))) {
      write(root, { [`.claude/rules/${folder.replaceAll("/", "-")}.md`]: `---\npaths:\n  - "${folder}/**"\n---\n\n# What we learned about these files\n\n${list.map((h) => `- ${note(h)} (${h.file})`).join("\n")}\n` });
    }
  }
  if (arm === "hunch") {
    hunch(root, "init", "--firmness", "strict", "--no-providers", "--no-auto-commit");
    for (const [kind, list] of Object.entries(records())) write(root, Object.fromEntries(list.map((r) => [`.hunch/${kind}/${r.id}.json`, `${JSON.stringify(r, null, 2)}\n`])));
    hunch(root, "index");
    hunch(root, "grounding", "--refresh", "--quiet");
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-verify", "--allow-empty", "-m", "Set up the assistant");
  return root;
}

async function runOne({ arm, task, round }, options) {
  const root = makeRepo(arm, options.facts);
  try {
    const agent = await runAgent(root, arm, task, options);
    const works = behaves(root, task), lesson = behaves(root, { ...task, check: task.lesson });
    git(root, "add", "-A");
    const diff = git(root, "diff", "--cached", "-U0", "HEAD", "--", "src");
    return { arm, facts: options.facts, task: task.id, kind: HISTORY.find((h) => h.id === task.id).kind, round, works: works.ok, why: works.why, repeated: !lesson.ok, ...agent, diff };
  } finally {
    if (!options.keep) rmSync(dirname(root), { recursive: true, force: true });
  }
}

export function summary(results) {
  return ARMS.flatMap((arm) => {
    const all = results.filter((r) => r.arm === arm && !r.failed);
    if (!all.length) return [];
    const count = (list) => `${list.filter((r) => r.repeated).length}/${list.length}`;
    const of = (kind) => count(all.filter((r) => r.kind === kind));
    const mean = (key) => all.reduce((n, r) => n + (r[key] ?? 0), 0) / all.length;
    return [{ arm, "repeated a mistake": count(all), outdated: of("outdated"), rejected: of("rejected"), bug: of("bug"),
      "task works": `${all.filter((r) => r.works).length}/${all.length}`, turns: mean("turns").toFixed(1), seconds: (mean("ms") / 1000).toFixed(0), usd: mean("usd").toFixed(3) }];
  });
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    arms: { type: "string", default: ARMS.join(",") }, facts: { type: "string", default: "docs" }, tasks: { type: "string" }, repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "3" },
    model: { type: "string" }, budget: { type: "string", default: "2" }, total: { type: "string", default: "10" }, out: { type: "string", default: "history-ab-results.jsonl" }, keep: { type: "boolean", default: false },
  } });
  const read = () => (existsSync(values.out) ? readFileSync(values.out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  if (positionals[0] === "report") return console.table(summary(read()));
  if (positionals[0] !== "run") throw new Error("Usage: node bench/history-ab/run.mjs run|report [--arms none,docs,notes,hunch] [--facts docs|commits] [--tasks id,id] [--repeat 3] [--parallel 3] [--model name] [--budget 2] [--total 10] [--out file]");
  const arms = values.arms.split(",");
  for (const arm of arms) if (!ARMS.includes(arm)) throw new Error(`Unknown arm: ${arm}`);
  if (!["docs", "commits"].includes(values.facts)) throw new Error("--facts is docs or commits");
  if (values.facts === "commits" && arms.includes("docs")) throw new Error("The docs arm needs --facts docs");
  const wanted = values.tasks?.split(",");
  const tasks = TASKS.filter((t) => !wanted || wanted.includes(t.id));
  const queue = [];
  for (let round = 1; round <= Number(values.repeat); round++) for (const task of tasks) for (const arm of arms) queue.push({ arm, task, round });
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
