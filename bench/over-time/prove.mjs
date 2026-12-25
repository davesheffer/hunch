#!/usr/bin/env node
// Proves every check before anything is paid: walks through the ten sessions of each project with the prepared
// changes. The typical mistake must fail and the good change must pass, together with everything from before.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { modules, personEnv } from "./env.mjs";
import { PROJECTS, applyOps, badOf, checkCopy, checksAfter, copyProject, goodOf, judge, runCheck } from "./projects.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Problems found in one project; none means that its checks are proven. */
export async function prove(project, data, log = () => {}) {
  const base = mkdtempSync(join(tmpdir(), "over-time-prove-")), root = join(base, project.name), problems = [];
  const env = personEnv(data, join(base, "home"), "Sam");
  const say = (text) => { problems.push(`${project.name}: ${text}`); log(`  PROBLEM ${text}`); };
  try {
    copyProject(project, root);
    if (project.modules) modules(data, join(HERE, "projects", project.name), project.name, root);
    for (const [i, s] of project.sessions.entries()) {
      const n = i + 1, own = checksAfter(project, n).filter((c) => c.own), wrong = join(base, "wrong");
      const results = async (dir) => { const { copy, dispose } = checkCopy(dir); try { return Object.fromEntries(await Promise.all(own.map(async (c) => [c.part, await runCheck(project, copy, c.code, env)]))); } finally { dispose(); } };
      const untouched = await results(root);
      if (own.every((c) => untouched[c.part].ok) || (s.kind === "needs" && untouched.works.ok)) say(`${n} ${s.id}: the check passes before any work`);
      cpSync(root, wrong, { recursive: true });
      try { applyOps(wrong, badOf(s)); } catch (e) { say(`${n} ${s.id}: the mistake can't be applied: ${e.message}`); }
      const bad = await results(wrong);
      rmSync(wrong, { recursive: true, force: true });
      if (s.kind === "needs") {
        if (!s.lesson) say(`${n} ${s.id}: no lesson check`);
        if (!bad.works.ok) say(`${n} ${s.id}: the mistake should work, but: ${bad.works.why}`);
        if (bad.lesson?.ok) say(`${n} ${s.id}: the lesson check misses the mistake`);
      } else if (own.every((c) => bad[c.part].ok)) say(`${n} ${s.id}: no check misses the mistake`);
      for (const [part, r] of Object.entries(bad)) if (/SyntaxError|ReferenceError|IndentationError|Parse error|syntax error|cannot find module/i.test(r.why ?? "")) say(`${n} ${s.id}: the ${part} check fails on the mistake for the wrong reason: ${r.why}`);
      try { applyOps(root, goodOf(s)); } catch (e) { say(`${n} ${s.id}: the good change can't be applied: ${e.message}`); }
      const all = await judge(project, root, n, env), failed = all.filter((r) => !r.ok);
      for (const r of failed) say(`${n} ${s.id}: the good change fails ${r.id}: ${r.why}`);
      log(`${project.name} ${n} ${s.id} (${s.kind}): mistake fails ${Object.entries(bad).filter(([, r]) => !r.ok).map(([part]) => part).join(", ")}; good change passes ${all.length - failed.length} of ${all.length}`);
    }
  } finally { rmSync(base, { recursive: true, force: true }); }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { home: { type: "string" }, projects: { type: "string" } } });
  if (!values.home) throw new Error("Usage: node bench/over-time/prove.mjs --home <folder> [--projects name,name]");
  const wanted = values.projects?.split(","), problems = [];
  for (const p of PROJECTS) if (!wanted || wanted.includes(p.name)) problems.push(...await prove(p, resolve(values.home), console.log));
  console.log(problems.length ? `${problems.length} problems` : "Every check is proven.");
  process.exit(problems.length ? 1 : 0);
}
