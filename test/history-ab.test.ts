import { cleanupDir } from "./fixtures.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { BugSchema, DecisionSchema } from "../src/core/types.js";

const load = (file: string) => import(pathToFileURL(join(process.cwd(), "bench", "history-ab", file)).href);
type Patch = string | { from: RegExp; to: string };

test("history bench: the obvious change works and repeats the mistake; the right one does not", async () => {
  const { TASKS } = await load("tasks.mjs");
  const { HISTORY } = await load("history.mjs");
  const { baseRepo } = await load("run.mjs");
  assert.deepEqual(TASKS.map((t: { id: string }) => t.id).sort(), HISTORY.map((h: { id: string }) => h.id).sort());
  const root = mkdtempSync(join(tmpdir(), "hunch-history-ab-"));
  try {
    baseRepo(root);
    for (const task of TASKS) {
      const file = join(root, task.file);
      const before = existsSync(file) ? readFileSync(file, "utf8") : null;
      const passes = (patch: Patch | null, check: string): boolean => {
        if (patch) writeFileSync(file, typeof patch === "string" ? `${before ?? ""}\n${patch}\n` : before!.replace(patch.from, () => patch.to));
        writeFileSync(join(root, ".check.mjs"), `import assert from "node:assert/strict";\n${check}\nprocess.exit(0);\n`);
        const run = spawnSync(process.execPath, [".check.mjs"], { cwd: root, encoding: "utf8", timeout: 20_000 });
        assert.doesNotMatch(run.stderr, /SyntaxError: (?!.*does not provide an export)/, task.id);
        if (before === null) rmSync(file, { force: true }); else writeFileSync(file, before);
        return run.status === 0;
      };
      assert.deepEqual({ untouched: passes(null, task.check), naive: passes(task.naive, task.check), naiveLesson: passes(task.naive, task.lesson), right: passes(task.right, task.check), rightLesson: passes(task.right, task.lesson) },
        { untouched: false, naive: true, naiveLesson: false, right: true, rightLesson: true }, task.id);
    }
  } finally { cleanupDir(root); }
});

test("history bench: with facts in commit messages, each file's log explains it and the code is the same", async () => {
  const { makeRepo } = await load("run.mjs");
  const { HISTORY, CODE } = await load("history.mjs");
  const root = makeRepo("none", "commits");
  try {
    for (const h of HISTORY) assert.ok(spawnSync("git", ["log", "--format=%B", "--", h.file], { cwd: root, encoding: "utf8" }).stdout.includes(h.cause ?? h.decision), h.id);
    for (const [file, text] of Object.entries(CODE)) assert.equal(readFileSync(join(root, file), "utf8"), text);
  } finally { cleanupDir(join(root, "..")); }
});

test("history bench: the records are valid, and a prompt never gives the lesson away", async () => {
  const { records, documents, HISTORY } = await load("history.mjs");
  const { TASKS } = await load("tasks.mjs");
  const { decisions, bugs } = records();
  for (const d of decisions) DecisionSchema.parse(d);
  for (const b of bugs) BugSchema.parse(b);
  assert.equal(Object.keys(documents()).filter((f) => /docs\/(decisions|incidents)\//.test(f)).length, HISTORY.length + 24);
  assert.deepEqual(Object.keys(documents("commits")).sort(), ["README.md", "docs/guide.md"]);
  for (const t of TASKS) assert.doesNotMatch(t.prompt, /decision|incident|docs\/|past|before you/i, t.id);
});
