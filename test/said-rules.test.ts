/** A rule in the assistant's closing message is saved by the stop hook: no tool call, no extra turn. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { saidRules, SAY_THE_RULE } from "../src/core/saidRules.js";

test("a rule line: rule, reason, place, strictness and what it replaces", () => {
  assert.deepEqual(saidRules("Done.\n\nHunch rule: Prices in JSON are strings with two decimals. Why: the books were off (src/api/price.ts)"), [
    { rule: "Prices in JSON are strings with two decimals.", rationale: "the books were off", scope_hint_file: "src/api/price.ts" }]);
  assert.deepEqual(saidRules("- **Hunch strict rule:** Never use window.confirm (it blocks) (`src/panel/`; replaces con_ab12)."), [
    { rule: "Never use window.confirm (it blocks)", scope_hint_file: "src/panel/", supersedes: ["con_ab12"], severity: "blocking" }]);
  assert.deepEqual(saidRules("Hunch rule: תמיד באגורות שלמות (everywhere)"), [{ rule: "תמיד באגורות שלמות", applies_to_all: true }]);
  assert.deepEqual(saidRules("Hunch rule: Round money half up (0.125 becomes 0.13)"), [{ rule: "Round money half up (0.125 becomes 0.13)" }], "brackets of the sentence stay in it");
  assert.equal(saidRules("Hunch rule: Read the file row by row (jobs)", (p) => p === "jobs")[0]!.scope_hint_file, "jobs");
  assert.equal(saidRules("Hunch rule: Read the file row by row (always)", () => false)[0]!.scope_hint_file, undefined);
  assert.equal(saidRules("Hunch rule: keep the first (src/a.ts)\nHunch rule: keep the second (src/b.ts)").length, 2);
});

test("a rule for two places holds in both, and a place that can't be read is handed back", () => {
  const two = { scope_hint_file: "src/pay.ts", also_in: ["src/queue.ts"] };
  for (const places of ["src/pay.ts, src/queue.ts", "src/pay.ts and src/queue.ts", "`src/pay.ts` & `src/queue.ts`", "src/pay.ts und src/queue.ts", "src/pay.ts, and src/queue.ts"]) {
    assert.deepEqual(saidRules(`Hunch rule: Whole cents only (${places})`), [{ rule: "Whole cents only", ...two }], places);
  }
  assert.deepEqual(saidRules("Hunch rule: Whole cents only (src/pay.ts and src/queue.ts; replaces con_ab1)")[0]!.supersedes, ["con_ab1"]);
  assert.equal(saidRules("Hunch rule: Whole cents only (when saving in src/pay.ts)")[0]!.unread, "when saving in src/pay.ts");
  const here = (p: string): boolean => p === "docs" || p === "my notes";
  assert.deepEqual(saidRules("Hunch rule: Write it down (see the docs first)", here), [{ rule: "Write it down (see the docs first)" }]);
  assert.equal(saidRules("Hunch rule: Write it down (my notes)", here)[0]!.scope_hint_file, "my notes");
});

test("no rule: talk about the line, quoted code, or the form itself", () => {
  for (const said of ["I could add a Hunch rule: line here", "```\nHunch rule: never do this (src/a.ts)\n```", "> Hunch rule: somebody else said this", SAY_THE_RULE, "Hunch rule: <the rule>", "", undefined]) assert.deepEqual(saidRules(said), [], String(said));
});

test("the stop hook saves it as an unapproved draft, once, and sends back what it could not save", { timeout: 120_000 }, () => {
  const root = tempDir("hunch-said-");
  const env = isolatedCliEnv(root);
  const session_id = randomUUID();
  const hook = (event: Record<string, unknown>): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ cwd: root, session_id, prompt_id: "p1", ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const rules = (): Record<string, any>[] => { const dir = join(root, ".hunch/constraints"); return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("con_")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))) : []; };
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, "src")); mkdirSync(join(root, ".hunch"));
    writeFileSync(join(root, "src/pay.ts"), "export const pay = 1;\n");
    assert.match(hook({ hook_event_name: "UserPromptSubmit", prompt: "add a fee, and money is always whole cents here" }), /Hunch rule: <the rule/);
    const stop = { hook_event_name: "Stop", last_assistant_message: "Added.\n\nHunch strict rule: Never keep money as a float. Why: the books were off (src/pay.ts)" };
    assert.doesNotMatch(hook(stop), /"decision":"block"/);
    hook(stop);
    const [rule, ...more] = rules();
    assert.equal(more.length, 0);
    assert.equal(rule!.statement, "Never keep money as a float.");
    assert.deepEqual(rule!.scope, ["src/pay.ts"]);
    assert.equal(rule!.status, "draft");
    assert.equal(rule!.severity, "warning", "only a person makes it block");
    assert.equal(rule!.provenance.source, "agent_recorded");
    const refused = { ...stop, last_assistant_message: "Hunch rule: Always pay in shekels (src/pay.ts; replaces con_missing1)" };
    assert.match(hook(refused), /did not save this rule.*con_missing1/s);
    assert.doesNotMatch(hook(refused), /did not save/, "said once, never a loop");
    assert.equal(rules().length, 1);
    const key = ["sk_", "live_", "4fJq8ZtR2mNv7KpX3wLc9YbH"].join("");
    const said = hook({ ...stop, last_assistant_message: `Hunch rule: Always test payments with the Stripe key ${key}; the admin password is ${["Winter", "2026x"].join("")}. (src/pay.ts)` });
    assert.match((JSON.parse(said) as { systemMessage: string }).systemMessage, /^Hunch: 2 values that look like a password or key were not saved; the record says \[secret\] there\./);
    assert.ok(rules().some((r) => r.statement === "Always test payments with the Stripe key [secret]; the admin password is [secret]."), JSON.stringify(rules().map((r) => r.statement)));
    assert.doesNotMatch(execFileSync("grep", ["-rh", "", ".hunch", ...(existsSync(join(root, ".claude")) ? [".claude"] : [])], { cwd: root, encoding: "utf8" }), /4fJq8Zt|Winter2026/);
    writeFileSync(join(root, "src/queue.ts"), "export const queue = 1;\n");
    assert.doesNotMatch(hook({ ...stop, last_assistant_message: "Hunch rule: Log with the logger only (src/pay.ts and src/queue.ts)" }), /did not save/);
    const both = rules().find((r) => r.statement === "Log with the logger only")!;
    assert.deepEqual([both.scope, both.rationale], [["src/pay.ts", "src/queue.ts"], ""], "no reason is invented");
    assert.match(hook({ ...stop, last_assistant_message: "Hunch rule: Retry three times (only while saving in src/pay.ts)" }), /did not save this rule.*can't be read/s);
    assert.equal(rules().length, 3);
  } finally { cleanupDir(root); }
});
