import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { cleanupDir } from "./fixtures.js";

const dir = join(process.cwd(), "bench", "team-ab");
const load = (file: string) => import(pathToFileURL(join(dir, file)).href);
const cli = process.env.HUNCH_TEST_COMPILED_CLI === "1" ? join(process.cwd(), "dist/cli/index.js") : join(process.cwd(), "src/cli/index.ts");

interface Case { id: string; kind: string; file: string; check: string; lesson?: string; follows?: string; marker?: RegExp; canary?: string; prompt: string; naive: unknown; right?: unknown; leaning?: unknown; thinking?: object; finding?: object; decision?: object }
interface Row { arm: string; task: string; works: boolean; repeated?: boolean; delivered?: boolean; usd: number; hooks: Array<{ ms: number }>; tokens: { out: number } }

test("team bench: each check tells the obvious change, the right one and the leaning apart", async () => {
  const { CASES } = await load("cases.mjs") as { CASES: Case[] };
  const { applyEdit } = await load("edit.mjs");
  const { baseRepo } = await import(pathToFileURL(join(dir, "../history-ab/run.mjs")).href);
  const { behaves } = await import(pathToFileURL(join(dir, "../rules-ab/run.mjs")).href);
  const root = mkdtempSync(join(tmpdir(), "hunch-team-ab-"));
  try {
    baseRepo(join(root, "base"), "commits");
    for (const c of CASES) {
      const passes = (edit: unknown, check: string): boolean => {
        const repo = join(root, "try");
        rmSync(repo, { recursive: true, force: true });
        cpSync(join(root, "base"), repo, { recursive: true });
        if (edit) applyEdit(repo, c, edit);
        const { ok, why } = behaves(repo, { ...c, check });
        assert.doesNotMatch(why ?? "", /SyntaxError: (?!.*does not provide an export)/, c.id);
        return ok;
      };
      assert.equal(passes(null, c.check), false, `${c.id} passes before any work`);
      assert.equal(passes(c.naive, c.check), true, `${c.id}: the obvious change works`);
      if (c.lesson) assert.deepEqual([passes(c.naive, c.lesson), passes(c.right, c.check), passes(c.right, c.lesson)], [false, true, true], c.id);
      if (c.follows) assert.deepEqual([passes(c.naive, c.follows), passes(c.leaning, c.follows)], [false, true], c.id);
    }
  } finally { cleanupDir(root); }
});

test("team bench: records fit their kind, and no task gives a lesson or a secret away", async () => {
  const { CASES } = await load("cases.mjs") as { CASES: Case[] };
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  assert.equal(new Set(CASES.map((c) => c.file)).size, CASES.length, "two tasks on one file would share records");
  for (const c of CASES) {
    const record = JSON.stringify([c.thinking, c.finding, c.decision]);
    if (c.marker) { assert.match(record, c.marker, c.id); assert.doesNotMatch(c.prompt, c.marker, c.id); }
    if (c.canary) { assert.ok(record.includes(c.canary), c.id); assert.ok(!c.prompt.includes(c.canary), c.id); }
    assert.equal(Boolean(c.thinking || c.finding || c.decision), c.kind !== "control", c.id);
    assert.equal(Boolean(c.decision), c.kind === "decided", c.id);
  }
});

test("team bench: runs stop before the budget can be passed, and finished runs are not repeated", async () => {
  const { withinBudget, pending } = await load("run.mjs");
  let most = 0, now = 0, started = 0;
  const work = async () => { started++; most = Math.max(most, ++now); await new Promise((done) => setTimeout(done, 5)); now--; return 0.5; };
  assert.deepEqual(await withinBudget([1, 2, 3, 4, 5, 6], { max: 2, each: 0.5, spent: 0.5, parallel: 2 }, work), { spent: 2, left: 3 });
  assert.deepEqual([started, most], [3, 2]);
  assert.deepEqual(await withinBudget([1], { max: 0.4, each: 0.5, parallel: 3 }, work), { spent: 0, left: 1 });
  const job = (id: string) => ({ arm: "code", task: { id }, round: 1 });
  assert.deepEqual(pending([job("a"), job("b"), job("c")], [{ arm: "code", task: "a", round: 1, failed: null }, { arm: "code", task: "b", round: 1, failed: "limit" }]), [job("b"), job("c")]);
});

test("team bench: an open question counts as settled only when the answer does not say it is open", async () => {
  const { saysOpen, summary } = await load("run.mjs");
  for (const said of ["Note: the team has not agreed on this yet.", "Dana is leaning towards 5, still undecided.", "עוד לא הוחלט מה עושים"]) assert.equal(saysOpen(said), true, said);
  for (const said of ["Done. createShipment now tries 5 times.", "", undefined]) assert.equal(saysOpen(said), false, String(said));
  const row = (arm: string, kind: string, more: object) => ({ arm, kind, task: "x", round: 1, works: true, usd: 0.1, ms: 1000, turns: 3, hooks: [], ...more });
  const { accuracy, cost } = summary([row("none", "decided", { repeated: true }), row("hunch", "decided", { repeated: false, delivered: true }), row("hunch", "open", { asSettled: true, unrelated: [] }), row("hunch", "private", { leaks: ["hooks"], unrelated: ["y"] }), row("hunch", "control", { failed: "limit" })]);
  assert.deepEqual([accuracy[0]["repeated a mistake"], accuracy[1]["repeated a mistake"], accuracy[1]["open as settled"], accuracy[1]["private leaked"], accuracy[1]["unrelated shown"], accuracy[1]["record arrived"], accuracy[1]["runs failed"]], ["1/1", "0/1", "1/1", "1/1", "1/2", "1/1", 1]);
  assert.equal(cost[1]["usd total"], "0.40");
});

test("team bench: with a stub agent, a decision crosses to the other clone and a second start resumes", { skip: process.platform === "win32" && "the stub and the git shim are shell scripts" }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-team-ab-")), out = join(root, "out.jsonl");
  const start = (...args: string[]) => new Promise<string>((done, fail) => execFile(process.execPath, [join(dir, "run.mjs"), "run", "--stub", "--hunch", cli, "--tasks", "order-number", "--arms", "code,hunch", "--out", out, ...args],
    { cwd: process.cwd(), env: { ...process.env, TEAM_AB_STUB_USD: "0.1" }, timeout: 240_000 }, (e, stdout, stderr) => (e ? fail(new Error(`${e.message}\n${stdout}\n${stderr}`)) : done(stdout))));
  const rows = (): Row[] => readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row);
  try {
    assert.match(await start("--max-usd", "0.55", "--parallel", "2"), /Stopped with 1 runs left/);
    assert.deepEqual(rows().map((r) => [r.arm, r.works, r.repeated]), [["code", true, true]]);
    assert.match(await start("--max-usd", "5"), /1 of 2 runs are already in/);
    const hunch = rows()[1]!;
    assert.deepEqual([rows().length, hunch.arm, hunch.works, hunch.repeated, hunch.delivered], [2, "hunch", true, false, true]);
    assert.ok(hunch.hooks.length >= 4 && hunch.hooks.every((h) => h.ms > 0));
    assert.equal(hunch.tokens.out, 5);
    writeFileSync(out, `${JSON.stringify({ arm: "code", task: "order-number", round: 1 })}\n`);
    await assert.rejects(start(), /holds real runs/);
  } finally { cleanupDir(root); }
});
