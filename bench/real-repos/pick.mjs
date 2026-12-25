#!/usr/bin/env node
// Choose the tasks: the first `--each` candidates per project whose tests fail before the commit and pass after it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { git } from "../rules-ab/run.mjs";
import { PROJECTS, before, candidates, commits, download, install, judge, promptOf } from "./projects.mjs";

const { values: v } = parseArgs({ options: { home: { type: "string" }, projects: { type: "string", default: Object.keys(PROJECTS).join(",") }, each: { type: "string", default: "3" }, since: { type: "string", default: "2026-11-01" }, tries: { type: "string", default: "12" }, out: { type: "string" } } });
if (!v.home || !v.out) throw new Error("Usage: node bench/real-repos/pick.mjs --home <folder for the projects> --out tasks.json [--projects fastify,undici] [--each 3] [--since 2026-11-01] [--tries 12]");
const home = resolve(v.home), picked = [];
mkdirSync(join(home, "modules"), { recursive: true });
for (const project of v.projects.split(",")) {
  const dir = download(home, project), list = commits(dir), all = candidates(project, list, v.since);
  console.log(`${project}: ${all.length} candidates`);
  let got = 0;
  for (const c of all.slice(0, Number(v.tries))) {
    if (got === Number(v.each)) break;
    const work = mkdtempSync(join(tmpdir(), "real-pick-")), root = join(work, project);
    try {
      const base = git(dir, "rev-parse", `${c.sha}^`).trim();
      const task = { id: `${project}-${c.sha.slice(0, 8)}`, project, sha: c.sha, base, date: c.date, subject: c.subject, src: c.src, tests: c.tests, runs: c.runs, prompt: promptOf(git(dir, "log", "-1", "--format=%B", c.sha)) };
      before(home, project, base, root);
      install(home, root, git(dir, "log", "-1", "--format=%cI", base).trim());
      const old = judge(home, root, task);
      for (const f of c.src) writeFileSync(join(root, f), git(dir, "show", `${c.sha}:${f}`));
      const now = [judge(home, root, task), judge(home, root, task)];
      const good = !old.ok && now.every((r) => r.ok);
      console.log(`  ${good ? "task   " : "skipped"} ${c.sha.slice(0, 8)} ${c.subject.slice(0, 90)}${good ? "" : old.ok ? " (tests pass without the change)" : ` (tests fail with it: ${now.find((r) => !r.ok).out.replace(/\s+/g, " ").slice(-160)})`}`);
      if (good) { picked.push(task); got++; }
    } catch (e) { console.log(`  skipped ${c.sha.slice(0, 8)} (${e.message.slice(0, 200)})`); }
    finally { rmSync(work, { recursive: true, force: true }); }
  }
  writeFileSync(v.out, `${JSON.stringify(picked, null, 2)}\n`);
}
