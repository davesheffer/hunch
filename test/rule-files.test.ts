import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isolatedCliEnv, mkConstraint, tempStore, tsxLoaderUrl } from "./helpers.js";
import { historyInFiles, planHistoryFiles, planRuleFiles, rulePaths, RULE_FILES_DIR, syncRuleFiles } from "../src/integrations/ruleFiles.js";
import { BugSchema, DecisionSchema } from "../src/core/types.js";
import { applyUninstall, planUninstall } from "../src/integrations/uninstall.js";

const dirOf = (root: string) => join(root, RULE_FILES_DIR);
const rules = (root: string) => readdirSync(dirOf(root)).filter((f) => f.endsWith(".md"));

test("rule files: a scope becomes paths Claude Code reads the same way, or no file at all", () => {
  assert.deepEqual(rulePaths(["src/api/**"]), ["src/api/**"]);
  assert.deepEqual(rulePaths([]), ["**/*"]);
  assert.deepEqual(rulePaths(["**"]), ["**/*"]);
  assert.deepEqual(rulePaths(["src/auth"]), ["src/auth", "src/auth/**/*"], "a folder covers what is in it");
  assert.deepEqual(rulePaths(["*.md"]), ["/*.md"], "Hunch means the root folder only");
  assert.deepEqual(rulePaths([".\\src\\a.ts"]), ["src/a.ts", "src/a.ts/**/*"]);
  for (const odd of ["app/[id]/**", "src/{a,b}/**", "!src/**", "/etc/**"]) assert.equal(rulePaths([odd]), null, odd);
});

test("rule files: one file per scope, live rules only, blocking first, and cut before Claude Code's limit", () => {
  const c = (id: string, over: Record<string, unknown> = {}) => mkConstraint({ id, statement: `Rule ${id}`, scope: ["src/api/**"], severity: "blocking", rationale: "It broke.", ...over } as never);
  const files = planRuleFiles([
    c("con_b", { severity: "warning" }), c("con_a", { statement: "Two\nlines" }), c("con_old", { status: "retired" }), c("con_ended", { valid_to: "2026-01-01T00:00:00.000Z" }),
    c("con_draft", { status: "draft" }), c("con_other", { scope: ["src/ui/**"] }),
  ]);
  assert.equal(files.size, 2);
  const api = [...files.entries()].find(([name]) => name.startsWith("src-api-"))![1];
  assert.match(api, /^---\npaths:\n {2}- "src\/api\/\*\*"\n---\n/);
  assert.match(api, /- Two lines Why: It broke\. \(con_a\)\n- \(draft\) Rule con_draft .*\n- \(warning\) Rule con_b /);
  assert.doesNotMatch(api, /con_old|con_ended|con_other/);
  const many = [...planRuleFiles(Array.from({ length: 900 }, (_, i) => c(`con_${i}`))).values()][0]!;
  assert.ok(many.length < 31_000);
  assert.match(many, /- and \d+ more: hunch_check_constraints\("src\/api\/\*\*"\) lists them\.\n$/);
});

test("rule files: written only next to .claude, invisible to git, rewritten only when a rule changes", (t) => {
  const { root, cleanup } = tempStore();
  t.after(cleanup);
  const one = [mkConstraint({ id: "con_1", statement: "Keep it", scope: ["src/**"], severity: "blocking" })];
  assert.equal(syncRuleFiles(root, one), false, "no .claude folder, nothing added");
  assert.equal(existsSync(join(root, ".claude")), false);
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".claude"));
  assert.equal(syncRuleFiles(root, one), true);
  assert.equal(rules(root).length, 1);
  assert.doesNotMatch(execFileSync("git", ["status", "--porcelain", "-uall"], { cwd: root, encoding: "utf8" }), /rules/);
  const file = join(dirOf(root), rules(root)[0]!);
  const before = statSync(file).mtimeMs;
  assert.equal(syncRuleFiles(root, one), false);
  assert.equal(statSync(file).mtimeMs, before);
  assert.equal(syncRuleFiles(root, []), true, "no rule left: the folder goes");
  assert.equal(existsSync(dirOf(root)), false);
});

test("rule files: a file the user wrote is never changed or removed", (t) => {
  const { root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, ".claude"));
  const one = [mkConstraint({ id: "con_1", statement: "Keep it", scope: ["src/**"], severity: "blocking" })];
  syncRuleFiles(root, one);
  const taken = rules(root)[0]!;
  writeFileSync(join(dirOf(root), taken), "my own text");
  writeFileSync(join(dirOf(root), "mine.md"), "mine");
  syncRuleFiles(root, one);
  syncRuleFiles(root, []);
  assert.equal(readFileSync(join(dirOf(root), taken), "utf8"), "my own text");
  assert.equal(readFileSync(join(dirOf(root), "mine.md"), "utf8"), "mine");
});

test("rule files: nothing is written through a link", { skip: process.platform === "win32" }, (t) => {
  const { root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "elsewhere"));
  mkdirSync(join(root, ".claude"));
  symlinkSync(join(root, "elsewhere"), join(root, ".claude", "rules"));
  assert.equal(syncRuleFiles(root, [mkConstraint({ id: "con_1", statement: "Keep it", scope: ["src/**"], severity: "blocking" })]), false);
  assert.deepEqual(readdirSync(join(root, "elsewhere")), []);
});

test("rule files: the switch turns them off and removes them (HUNCH_RULE_FILES)", (t) => {
  const { root, cleanup } = tempStore();
  const prior = process.env.HUNCH_RULE_FILES;
  t.after(() => { if (prior === undefined) delete process.env.HUNCH_RULE_FILES; else process.env.HUNCH_RULE_FILES = prior; cleanup(); });
  delete process.env.HUNCH_RULE_FILES;
  mkdirSync(join(root, ".claude"));
  const one = [mkConstraint({ id: "con_1", statement: "Keep it", scope: ["src/**"], severity: "blocking" })];
  syncRuleFiles(root, one);
  assert.equal(rules(root).length, 1);
  process.env.HUNCH_RULE_FILES = "0";
  assert.equal(syncRuleFiles(root, one), true);
  assert.equal(existsSync(dirOf(root)), false);
});

test("rule files: a Claude Code session start writes them, and uninstall removes them", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".claude"));
  store.json.put("constraints", mkConstraint({ id: "con_start00001", statement: "Keep it", scope: ["src/**"], severity: "blocking" }));
  const run = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), resolve("src/cli/index.ts"), "hook"], {
    cwd: root, encoding: "utf8", env: isolatedCliEnv({ HUNCH_HOOK_DAEMON: "0", CLAUDE_PROJECT_DIR: root }),
    input: JSON.stringify({ hook_event_name: "SessionStart", source: "startup", session_id: "rule-files", cwd: root }),
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(readFileSync(join(dirOf(root), rules(root)[0]!), "utf8"), /con_start00001/);
  applyUninstall(planUninstall(root));
  assert.equal(existsSync(dirOf(root)), false);
});

const provenance = { source: "agent", confidence: 0.7, evidence: [] };
const decision = (id: string, over: Record<string, unknown> = {}) => DecisionSchema.parse({ id, title: `Title ${id}`, status: "accepted", decision: `Do ${id}`, context: "It was slow.",
  alternatives_rejected: ["a cache: stale reads"], related_files: ["src/a.ts"], date: "2026-01-01T00:00:00.000Z", provenance, ...over });
const bug = (id: string, over: Record<string, unknown> = {}) => BugSchema.parse({ id, title: "Totals drift", root_cause: "Rounded twice", affected_files: ["src/a.ts"], provenance, ...over });

test("history files: one per file, only what is in force and can stop a mistake, and capped", () => {
  const files = planHistoryFiles({
    decisions: [decision("dec_old"), decision("dec_new", { date: "2026-05-01T00:00:00.000Z", context: "Two\nlines" }), decision("dec_gone", { status: "superseded" }), decision("dec_closed", { valid_to: "2026-02-01T00:00:00.000Z" }),
      decision("dec_plain", { alternatives_rejected: [] }), decision("dec_topic", { alternatives_rejected: [], topic: "x", related_files: ["src/b.ts"] }), decision("dec_wide", { related_files: Array.from({ length: 13 }, (_, i) => `src/w${i}.ts`) }),
      decision("dec_odd", { related_files: ["app/[id]/page.ts"] })],
    bugs: [bug("bug_1"), bug("bug_unknown", { root_cause: "" })],
  });
  assert.equal(files.size, 2);
  const a = [...files.values()].find((t) => t.includes('"src/a.ts"'))!;
  assert.match(a, /^---\npaths:\n {2}- "src\/a\.ts"\n---\n/);
  assert.match(a, /- Decided: Do dec_new\. Why: Two lines\. Rejected: a cache: stale reads\. \(dec_new\)\n- Decided: Do dec_old\..*\n- Past bug: Totals drift\. Cause: Rounded twice\. \(bug_1\)\n$/);
  const many = [...planHistoryFiles({ decisions: Array.from({ length: 30 }, (_, i) => decision(`dec_${i}`)), bugs: [] }).values()][0]!;
  assert.equal(many.match(/^- Decided/gm)!.length, 6);
});

test("history files: the edit hook leaves out only a record the file holds as it stands now", (t) => {
  const { root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, ".claude"));
  const history = { decisions: [decision("dec_1"), decision("dec_plain", { alternatives_rejected: [] })], bugs: [bug("bug_1")] };
  syncRuleFiles(root, [], history);
  assert.deepEqual([...historyInFiles(root, "src/a.ts", history)], ["dec_1", "bug_1"]);
  assert.deepEqual([...historyInFiles(root, "src/b.ts", history)], []);
  assert.deepEqual([...historyInFiles(root, "src/a.ts", { decisions: [decision("dec_1", { decision: "Do it differently" })], bugs: [] })], []);
  assert.equal(syncRuleFiles(root, [], { decisions: [], bugs: [] }), true);
  assert.equal(existsSync(dirOf(root)), false);
});
