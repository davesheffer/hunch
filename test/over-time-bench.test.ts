import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { cleanupDir } from "./fixtures.js";

const dir = join(process.cwd(), "bench", "over-time");
const load = (file: string) => import(pathToFileURL(join(dir, file)).href);
interface Session { id: string; kind: string; say: string[]; commit: string; works: string; lesson?: string; seen?: string; from?: string[]; changes?: string; replaced?: boolean; marker?: RegExp; stale?: RegExp; review?: string; learn?: unknown }
interface Project { name: string; history: [string, string[]][]; sessions: Session[] }

test("over time: six projects of ten sessions, and enough of them need nothing from before", async () => {
  const { PROJECTS } = await load("projects.mjs") as { PROJECTS: Project[] };
  assert.equal(PROJECTS.length, 6);
  for (const p of PROJECTS) {
    assert.equal(p.sessions.length, 10, p.name);
    assert.ok(p.sessions.filter((s) => s.kind !== "needs").length >= 6, p.name);
    assert.equal(p.sessions.filter((s) => s.replaced).length, 1, p.name);
    p.sessions.forEach((s, i) => {
      const at = `${p.name}/${s.id}`, before = p.sessions.slice(0, i);
      assert.equal(s.kind === "needs", Boolean(s.lesson && s.marker && s.review && s.seen && s.from), at);
      for (const id of [...(s.from ?? []), ...(s.changes ? [s.changes] : [])]) assert.ok(before.some((b) => b.id === id && b.learn), `${at} builds on ${id}`);
      if (s.marker) {
        for (const said of s.say) assert.doesNotMatch(said, s.marker, `${at} gives the lesson away`);
        const learned = before.filter((b) => s.from!.includes(b.id)).map((b) => JSON.stringify(b.learn)).join();
        assert.match(learned, s.marker, at);
        if (s.replaced) assert.doesNotMatch(learned, s.stale!, at);
      }
    });
  }
});

test("over time: a project's checks tell the mistake from the right change", async (t) => {
  const { PROJECTS } = await load("projects.mjs");
  const { prove } = await load("prove.mjs");
  const home = mkdtempSync(join(tmpdir(), "hunch-over-time-"));
  t.after(() => cleanupDir(home));
  const has = (command: string, ...args: string[]) => { try { execFileSync(command, args, { stdio: "ignore" }); return true; } catch { return false; } };
  // The other projects need packages or languages that a test machine may not have: prove.mjs does them all.
  if (!has("php", "-r", "new PDO('sqlite::memory:');")) return t.skip("no PHP with SQLite");
  assert.deepEqual(await prove(PROJECTS.find((p: Project) => p.name === "invoices"), home, () => {}), []);
});

test("over time: work starts only while its budget fits, and what is void is done again", async () => {
  const { Gate, isVoid } = await load("session.mjs");
  const { doneIn, plan } = await load("run.mjs");
  const gate = new Gate(2, 0.5);
  assert.equal(await gate.enter(1), true);
  const waits = gate.enter(1) as Promise<boolean>;
  gate.leave(1, 0.2);
  assert.equal(await waits, true);
  gate.leave(1, 0.9);
  assert.equal(await gate.enter(1), false);
  assert.deepEqual(["Claude usage limit reached", "API Error: 529 overloaded", "fetch failed", "error_max_turns", "error_max_budget_usd", null].map((f) => isVoid(f)), [true, true, true, false, false, false]);
  const p = { name: "a" };
  assert.equal(doneIn([{ project: "a", arm: "new", round: 1 }, { project: "a", arm: "new", round: 1, void: true }, { project: "a", arm: "none", round: 1 }], { project: p, arm: "new", round: 1 }), 1);
  const chains = plan([p, { name: "b" }], ["none", "new"], 2) as Array<{ project: { name: string }; arm: string; round: number }>;
  assert.equal(chains.length, 8);
  assert.notEqual(chains[0]!.arm, chains[2]!.arm);
});

test("over time: averages and intervals pair the same task in two arms", async () => {
  const { compare, interval, median } = await load("stats.mjs");
  assert.equal(median([3, 1, 2, 10]), 2.5);
  const rows = ["a", "b", "c"].flatMap((task, i) => [{ task, project: task, arm: "none", usd: 2 + i }, { task, project: task, arm: "new", usd: 1 + i / 2 }]);
  const [line] = compare([...rows, { task: "d", arm: "none", usd: 100 }], "none", "new", [["usd", (r: { usd: number }) => r.usd, "ratio"]]);
  assert.deepEqual([line.tasks, line.difference, line["95% by task"]], [3, "-50%", "-50% to -50%"]);
  const [lo, hi] = interval([0, 0, 1, 1], (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length);
  assert.ok(lo < 0.5 && hi > 0.5);
});

test("over time: the runs see nothing of the bench, and two arms without Hunch go through start to end", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hunch-over-time-")), out = join(home, "out.jsonl");
  t.after(() => cleanupDir(home));
  const run = (...args: string[]) => execFileSync(process.execPath, [join(dir, "run.mjs"), "run", "--stub", "--home", join(home, "data"), "--out", out, "--arms", "none,notes", "--projects", "meterjob", "--sessions", "2", ...args], { encoding: "utf8" });
  const python = (() => { try { execFileSync("python3", ["-c", "import pytest"], { stdio: "ignore" }); return true; } catch { return false; } })();
  if (!python) return t.skip("no Python with pytest");
  run();
  const rows = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { arm: string; session: number; passed: boolean; outside?: string[] });
  assert.deepEqual(rows.map((r) => `${r.arm} ${r.session} ${r.passed}`).sort(), ["none 1 true", "none 2 true", "notes 1 true", "notes 2 true"]);
  assert.ok(rows.every((r) => !r.outside));
  run();
  assert.equal(readFileSync(out, "utf8").trim().split("\n").length, 4, "finished sessions are not repeated");
  assert.ok(existsSync(join(home, "data", "work")));
});
