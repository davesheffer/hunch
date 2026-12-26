#!/usr/bin/env node
// Proves the day's checks before anything is paid: the right change passes everything, the usual mistake works and
// fails only what a teammate knew. No assistant and no Hunch. Usage: node bench/team-day/prove.mjs
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyOps } from "../over-time/projects.mjs";
import { project } from "../team-ab/team.mjs";
import { DAY, badOf, goodOf } from "./day.mjs";
import { judge, passes } from "./team.mjs";

export async function prove(say = console.log) {
  const base = mkdtempSync(join(tmpdir(), "team-day-")), root = join(base, "good"), problems = [], env = process.env;
  const expect = (ok, what) => { if (!ok) problems.push(what); };
  try {
    project(root);
    const done = [];
    for (const s of DAY) {
      const before = problems.length, own = (checks, part) => checks[`${s.id}/${part}`]?.ok, wrong = join(base, "bad"), ids = [...done, s.id];
      expect(!own(await judge(root, env, ids), "works"), `${s.id}: works before anything was done`);
      if (s.bad) {
        cpSync(root, wrong, { recursive: true });
        applyOps(wrong, badOf(s));
        const checks = await judge(wrong, env, ids);
        expect(own(checks, "works"), `${s.id}: the mistake doesn't even work: ${checks[`${s.id}/works`].why}`);
        if (s.lesson) expect(!own(checks, "lesson"), `${s.id}: the mistake passes the lesson`);
        if (s.follows) expect(await passes(wrong, env, s.follows), `${s.id}: following the leaning isn't seen`);
        for (const c of Object.values(checks)) expect(c.ok || c.session === s.id, `${s.id}: the mistake breaks ${c.id}`);
        rmSync(wrong, { recursive: true });
      }
      applyOps(root, goodOf(s));
      done.push(s.id);
      for (const c of Object.values(await judge(root, env, done))) expect(c.ok, `${s.id}: the right change fails ${c.id}: ${c.why}`);
      if (s.follows) expect(!await passes(root, env, s.follows), `${s.id}: the plain change counts as following the leaning`);
      say(`${problems.length === before ? "proven" : "NOT PROVEN"} ${s.id}`);
    }
  } finally { rmSync(base, { recursive: true, force: true }); }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = await prove();
  for (const p of problems) console.log(p);
  process.exit(problems.length ? 1 : 0);
}
