import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { cleanupDir } from "./fixtures.js";

const dir = join(process.cwd(), "bench", "team-day");
const load = (file: string) => import(pathToFileURL(join(dir, file)).href);
interface Step { id: string; round: number; person: string; kind: string; from?: string; say: string[]; marker?: RegExp; learn?: unknown }

test("team day: fifteen sessions by five people, three at a time, who need what somebody else learned", async () => {
  const { DAY, PEOPLE, CANARY } = await load("day.mjs") as { DAY: Step[]; PEOPLE: string[]; CANARY: string };
  assert.equal(DAY.length, 15);
  for (const n of [1, 2, 3, 4, 5]) assert.equal(new Set(DAY.filter((s) => s.round === n).map((s) => s.person)).size, 3, `round ${n}`);
  for (const p of PEOPLE) assert.equal(DAY.filter((s) => s.person === p).length, 3, p);
  assert.ok(DAY.filter((s) => !["needs", "open"].includes(s.kind)).length / DAY.length >= 0.4);
  for (const s of DAY.filter((x) => x.from)) {
    const source = DAY.find((x) => x.id === s.from)!;
    assert.ok(source.round < s.round && source.person !== s.person, `${s.id} can know it only from a teammate`);
    assert.match(JSON.stringify(source.learn), s.marker!, s.id);
    for (const said of s.say) assert.doesNotMatch(said, s.marker!, s.id);
  }
  assert.deepEqual(DAY.filter((s) => s.say.join().includes(CANARY)).map((s) => s.kind), ["private"]);
});

test("team day: the checks tell the mistake from the right change", async () => {
  const { prove } = await load("prove.mjs");
  assert.deepEqual(await prove(() => {}), []);
});

test("team day: a day without Hunch goes from morning to evening with nothing lost", (t) => {
  const home = mkdtempSync(join(tmpdir(), "hunch-team-day-")), out = join(home, "out.jsonl");
  t.after(() => cleanupDir(home));
  execFileSync(process.execPath, [join(dir, "run.mjs"), "run", "--stub", "--home", join(home, "data"), "--out", out, "--arms", "none"], { encoding: "utf8" });
  const rows = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { evening?: boolean; task: string; works: boolean; failed?: string | null; wrong?: unknown[]; lost: string[]; missing: unknown[]; merge: { conflicts: string[] }; leaks: string[] });
  assert.equal(rows.length, 16);
  const sessions = rows.filter((r) => !r.evening);
  assert.deepEqual(sessions.filter((r) => !r.works || r.lost.length || r.leaks.length).map(({ task, failed, wrong, lost, leaks }) => ({ task, failed, wrong, lost, leaks })), []);
  assert.ok(sessions.some((r) => r.merge.conflicts.length), "people get in each other's way");
  assert.deepEqual(rows.at(-1)!.missing, []);
});
