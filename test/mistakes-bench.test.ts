import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { cleanupDir } from "./fixtures.js";

const dir = join(process.cwd(), "bench", "mistakes");
const load = (file: string) => import(pathToFileURL(join(dir, file)).href);
interface Trap { id: string; project: string; language: string; prompt: string; file: string; commit: string; learned: { title: string } }

test("mistakes: sixty traps in five kinds of work, and no task gives its lesson away", async () => {
  const { TRAPS, TRAP_PROJECTS } = await load("traps.mjs") as { TRAPS: Trap[]; TRAP_PROJECTS: { name: string }[] };
  assert.equal(TRAPS.length, 60);
  assert.equal(new Set(TRAPS.map((t) => t.id)).size, 60);
  const count = Object.fromEntries([...Map.groupBy(TRAPS, (t) => t.language)].map(([k, l]) => [k, l.length]));
  assert.equal(Object.keys(count).length, 6);
  assert.ok(Object.values(count).every((n) => n >= 6), JSON.stringify(count));
  for (const t of TRAPS) {
    assert.ok(t.learned.title && t.file && t.commit, t.id);
    assert.ok(TRAP_PROJECTS.some((p) => p.name === t.project), t.id);
    assert.ok(!t.prompt.includes(t.learned.title), `${t.id} gives the lesson away`);
  }
});

test("mistakes: finished runs are not repeated, void ones are, and the arms take turns", async () => {
  const { pending } = await load("run.mjs");
  const traps = [{ id: "a" }, { id: "b" }], all = pending([], traps, ["none", "old", "new"], 2) as Array<{ trap: { id: string }; arm: string; round: number }>;
  assert.equal(all.length, 12);
  assert.notEqual(all[0]!.arm, all[3]!.arm);
  assert.equal(pending([{ arm: "none", task: "a", round: 1 }, { arm: "old", task: "a", round: 1, void: true }], traps, ["none", "old"], 1).length, 3);
});

test("mistakes: a run without Hunch goes from start to report", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hunch-mistakes-"));
  t.after(() => cleanupDir(home));
  const said = execFileSync(process.execPath, [join(dir, "run.mjs"), "run", "--stub", "--home", join(home, "data"), "--out", join(home, "out.jsonl"), "--arms", "none,notes", "--only", "csv-format"], { encoding: "utf8" });
  assert.match(said, /csv-format none: repeated/);
  assert.match(said, /csv-format notes: right/);
});

test("bench projects are copied right after a commit, so git tidies nothing up behind them", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "hunch-bench-env-"));
  t.after(() => cleanupDir(home));
  const { personEnv } = await import(pathToFileURL(join(process.cwd(), "bench", "over-time", "env.mjs")).href);
  const env = personEnv(join(home, "data"), join(home, "sam"), "Sam"), of = (key: string) => execFileSync("git", ["config", "--global", key], { env, encoding: "utf8" }).trim();
  assert.equal(of("maintenance.auto"), "false");
  assert.equal(of("gc.auto"), "0");
});
