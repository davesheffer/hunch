#!/usr/bin/env node
// Choose the tasks: in the order of the commit ids, the first ones of each kind whose check fails before and passes after.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { git } from "../rules-ab/run.mjs";
import { changeOf, tellable } from "./meaning.mjs";
import { base, prove, tools, yamlOf } from "./place.mjs";
import { CAP, QUOTAS, bare, candidates, messageOf, wordsOf } from "./projects.mjs";

const { values: v } = parseArgs({ options: { home: { type: "string" }, kinds: { type: "string", default: Object.keys(QUOTAS).join(",") }, since: { type: "string", default: "2026-11-01" }, until: { type: "string", default: "2026-12-25" }, out: { type: "string" } } });
if (!v.home) throw new Error("Usage: node bench/real-repos/pick.mjs --home <folder for the projects> [--kinds js,go] [--since 2026-11-01] [--out tasks.json]");
const home = resolve(v.home), dir = join(home, "picked");
mkdirSync(dir, { recursive: true });
tools(home);
const yaml = await yamlOf(home);
/** Shown to the check as text: what the files said before. */
const textOf = (project, rev, file) => { try { return git(bare(home, project), "show", `${rev}:${file}`); } catch { return ""; } };

for (const kind of v.kinds.split(",")) {
  const file = join(dir, `${kind}.json`), kept = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { tried: {} };
  const { all, refused } = candidates(home, kind, v.since), tasks = [], tried = {}, count = {};
  let over = 0, unreached = 0;
  console.log(`${kind}: ${all.length} candidates`);
  for (const c of all) {
    if (tasks.length === QUOTAS[kind]) { unreached++; continue; }
    if ((count[c.project] ?? 0) === CAP[kind]) { over++; continue; }
    const task = { id: `${c.project}-${kind === "ci" ? "ci-" : ""}${c.sha.slice(0, 8)}`, project: c.project, kind, sha: c.sha, base: git(bare(home, c.project), "rev-parse", `${c.sha}^`).trim(), src: c.src, tests: c.tests, runs: c.runs };
    let why = kept.tried[task.id];
    if (why === undefined) {
      try {
        if (kind === "ci" && !tellable(changeOf(Object.fromEntries(c.src.map((f) => [f, [textOf(c.project, task.base, f), textOf(c.project, c.sha, f)]])), yaml), wordsOf(messageOf(home, c.project, c.sha)), c.src.map((f) => textOf(c.project, task.base, f)).join("\n"))) why = "the request doesn't tell the values";
        else { base(home, task); const p = prove(home, task, yaml); why = p.good ? null : p.why; if (p.out) console.log(p.out.slice(-700)); }
      } catch (e) { why = "can't be set up"; console.log(e.message.slice(0, 500)); }
      console.log(`  ${why ? "skipped" : "task   "} ${task.id} ${c.subject.slice(0, 90)}${why ? ` (${why})` : ""}`);
    }
    tried[task.id] = why;
    if (why) rmSync(join(home, "bases", task.id), { recursive: true, force: true });
    else { tasks.push(task); count[c.project] = (count[c.project] ?? 0) + 1; }
    writeFileSync(file, `${JSON.stringify({ tasks, refused, tried, over, unreached }, null, 2)}\n`);
  }
  writeFileSync(file, `${JSON.stringify({ candidates: all.length, tasks, refused, tried, over, unreached }, null, 2)}\n`);
  console.log(`${kind}: ${tasks.length} of ${QUOTAS[kind]} tasks`);
}
if (v.out) {
  const all = Object.keys(QUOTAS).map((k) => [k, JSON.parse(readFileSync(join(dir, `${k}.json`), "utf8"))]);
  const add = (into, from) => { for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n; return into; };
  const chosen = Object.fromEntries(all.map(([k, p]) => {
    const why = Object.values(p.refused).reduce(add, {});
    for (const w of Object.values(p.tried).filter(Boolean)) add(why, { [w]: 1 });
    return [k, { candidates: p.candidates, tried: Object.keys(p.tried).length, tasks: p.tasks.length, "left out": { ...why, "project has its share": p.over, "enough already": p.unreached }, refused: Object.fromEntries(Object.entries(p.tried).filter(([, w]) => w)) }];
  }));
  writeFileSync(v.out, `${JSON.stringify({ since: v.since, chosen, tasks: all.flatMap(([, p]) => p.tasks) }, null, 1)}\n`);
}
