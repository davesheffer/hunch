#!/usr/bin/env node
// Proves every trap: nothing passes before the work, the typical mistake does the task and misses the lesson,
// and the right change passes both and breaks none of the project's own tests. Costs nothing.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { modules, personEnv } from "../over-time/env.mjs";
import { TRAPS, TRAP_PROJECTS, applyTrap, inWords, judgeTrap, makeProject } from "./traps.mjs";

const PROJECT_FILES = fileURLToPath(new URL("../over-time/projects/", import.meta.url));

export async function prove(traps, data, log = () => {}) {
  const base = mkdtempSync(join(tmpdir(), "mistakes-")), problems = [], env = personEnv(data, join(base, "home"), "Sam");
  const queue = [...traps];
  try {
    for (const project of TRAP_PROJECTS) makeProject(project, join(base, project.name));
    await Promise.all([1, 2].map(async (worker) => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        const results = {}, project = TRAP_PROJECTS.find((p) => p.name === t.project), wrong = [];
        for (const which of ["before", "bad", "good"]) {
          const root = join(base, `try-${worker}`, t.project);
          rmSync(root, { recursive: true, force: true });
          cpSync(join(base, t.project), root, { recursive: true });
          if (project.modules) modules(data, join(PROJECT_FILES, project.name), project.name, root);
          try { if (which !== "before") applyTrap(root, t, which); results[which] = await judgeTrap(t, root, env); } catch (e) { wrong.push(`${which}: ${e.message}`); results[which] = { works: {}, lesson: {}, suite: {} }; }
        }
        const { before, bad, good } = results, why = (r) => `${r.works.why ?? ""} ${r.lesson.why ?? ""} ${r.suite.why ?? ""}`.trim().slice(0, 600);
        if (before.works.ok) wrong.push("the task is done before any work");
        if (!bad.works.ok) wrong.push(`the mistake does not do the task: ${bad.works.why}`);
        if (bad.lesson.ok) wrong.push("the mistake respects the lesson");
        if (/SyntaxError|ReferenceError|NameError|TypeError|IndentationError/.test(bad.lesson.why ?? "")) wrong.push(`the lesson fails for another reason: ${bad.lesson.why}`);
        if (!good.works.ok || !good.lesson.ok || !good.suite.ok) wrong.push(`the right change does not pass: ${why(good)}`);
        if (t.prompt.includes(t.learned.title) || inWords(t.learned).length < 60) wrong.push("the prompt gives it away, or nothing is explained");
        log(`${t.project} ${t.id}: ${wrong.length ? wrong.join("\n   ") : "proven"}`);
        problems.push(...wrong.map((w) => `${t.id}: ${w}`));
      }
    }));
  } finally { rmSync(base, { recursive: true, force: true }); }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: v } = parseArgs({ options: { home: { type: "string" }, only: { type: "string" } } });
  if (!v.home) throw new Error("Usage: node bench/mistakes/prove.mjs --home <folder> [--only id,project]");
  const only = v.only?.split(","), traps = TRAPS.filter((t) => !only || only.includes(t.id) || only.includes(t.project));
  const problems = await prove(traps, resolve(v.home), console.log);
  console.log(problems.length ? `${problems.length} problems` : `All ${traps.length} traps are proven.`);
  process.exitCode = problems.length ? 1 : 0;
}
