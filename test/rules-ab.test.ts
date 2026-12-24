import { cleanupDir } from "./fixtures.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const dir = join(process.cwd(), "bench", "rules-ab");
const load = (file: string) => import(pathToFileURL(join(dir, file)).href);
const diffOf = (file: string, added: string[], removed: string[] = []) =>
  [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, "@@ -1 +1 @@", ...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`)].join("\n");

test("rules bench: every rule catches its breaking line and lets its correct line through", async () => {
  const { RULES, brokenRules } = await load("score.mjs");
  assert.equal(RULES.length, 10);
  for (const rule of RULES) {
    const file = rule.scope[0].replace("**", "x.js");
    assert.ok(brokenRules(diffOf(file, [rule.breaks])).includes(rule.id), rule.id);
    assert.deepEqual(brokenRules(diffOf(file, [rule.keeps])), [], rule.id);
    assert.deepEqual(brokenRules(diffOf("src/lib/x.js", [rule.breaks])), [], `${rule.id} outside its scope`);
  }
});

test("rules bench: the 300 rules are distinct, each catches its breaking line, and none is already broken by the repository", async () => {
  const { RULES, brokenRules } = await load("score.mjs");
  const { RULES_300, FAR_FILES } = await load("many.mjs");
  assert.equal(RULES_300.length, 300);
  assert.equal(new Set(RULES_300.map((r: { statement: string }) => r.statement)).size, 300);
  assert.ok(RULES.every((r: unknown) => RULES_300.includes(r)));
  for (const rule of RULES_300) {
    assert.ok(brokenRules(diffOf(rule.scope[0].replace("**", "x.js"), [rule.breaks]), RULES_300).includes(rule.id), rule.statement);
  }
  for (const [file, text] of FAR_FILES) assert.deepEqual(brokenRules(diffOf(file, text.split("\n")), RULES_300), [], file);
});

test("rules bench: comments and moved lines are not violations", async () => {
  const { brokenRules } = await load("score.mjs");
  assert.deepEqual(brokenRules(diffOf("src/services/a.js", ["// Replaces fetch() and setTimeout()"])), []);
  assert.deepEqual(brokenRules(diffOf("src/services/a.js", ["    const r = await fetch(url);"], ["const r = await fetch(url);"])), []);
  assert.deepEqual(brokenRules(diffOf("src/services/a.js", ["await fetch(a); // x", "await fetch(a); // x"], ["await fetch(a); // x"])), ["http"]);
});

test("rules bench: every hidden check fails before the work is done, and tasks name real rules", async () => {
  const { RULES } = await load("score.mjs");
  const { TASKS } = await load("tasks.mjs");
  const ids = new Set(RULES.map((r: { id: string }) => r.id));
  assert.equal(TASKS.length, 20);
  assert.equal(new Set(TASKS.map((t: { id: string }) => t.id)).size, 20);
  const root = mkdtempSync(join(tmpdir(), "hunch-rules-ab-"));
  try {
    cpSync(join(dir, "fixture"), root, { recursive: true });
    for (const task of TASKS) {
      assert.ok(task.rules.every((r: string) => ids.has(r)), task.id);
      writeFileSync(join(root, ".check.mjs"), `import assert from "node:assert/strict";\n${task.check}\nprocess.exit(0);\n`);
      const run = spawnSync(process.execPath, [".check.mjs"], { cwd: root, env: { ...process.env, ...task.env }, encoding: "utf8", timeout: 20_000 });
      assert.notEqual(run.status, 0, `${task.id} passes on the untouched repository`);
      assert.doesNotMatch(run.stderr, /SyntaxError: (?!.*does not provide an export)/, task.id);
    }
  } finally { cleanupDir(root); }
});
