/** A rule in the assistant's closing message is saved by the stop hook: no tool call, no extra turn. */
import { closeRules } from "../src/core/closeRules.js";
import { mkConstraint } from "./helpers.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { saidRules, SAY_THE_RULE } from "../src/core/saidRules.js";
import { textsOfTurn } from "../src/core/inferredApplications.js";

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

test("a rule is read as it was written: other alphabets, code, wrapped lines, brackets in a path", () => {
  const src = { scope_hint_file: "src/a.ts" };
  const cases: Array<[string, object]> = [
    ["Hunch rule: Return Array<T>, never a tuple. Why: easy to read (src/a.ts)", { rule: "Return Array<T>, never a tuple.", rationale: "easy to read", ...src }],
    ["Hunch rule: Never write `any`", { rule: "Never write `any`" }],
    ["**Hunch rule: Never write `any`** (src/a.ts)", { rule: "Never write `any`", ...src }],
    ["`Hunch rule: Whole cents only (src/a.ts)`", { rule: "Whole cents only", ...src }],
    ["Hunch rule: 金額は整数セントで保存する。Why: 丸め誤差（src/a.ts）", { rule: "金額は整数セントで保存する。", rationale: "丸め誤差", ...src }],
    ["Hunch rule：税込表示。 Why: 法律 (src/a.ts、src/b.ts)", { rule: "税込表示。", rationale: "法律", ...src, also_in: ["src/b.ts"] }],
    ["Hunch rule : Toujours arrondir au centime. Why : la caisse (src/a.ts)", { rule: "Toujours arrondir au centime.", rationale: "la caisse", ...src }],
    ["\u200fHunch rule: תמיד באגורות שלמות (\u200esrc/a.ts\u200e)", { rule: "תמיד באגורות שלמות", ...src }],
    ["Hunch rule: Log every closed account.\nWhy: the auditor asks\n(src/a.ts)\nDone.", { rule: "Log every closed account.", rationale: "the auditor asks", ...src }],
    ["1. Hunch rule: Whole cents only. **Why:** the books (src/a.ts)", { rule: "Whole cents only.", rationale: "the books", ...src }],
    ["Hunch rule: No fetch on the client (src/app/(shop)/[id]/page.tsx)", { rule: "No fetch on the client", scope_hint_file: "src/app/(shop)/[id]/page.tsx" }],
    ["Hunch rule: Whole cents only (src/{pay,tax}/*.ts)", { rule: "Whole cents only", scope_hint_file: "src/{pay,tax}/*.ts" }],
  ];
  for (const [line, rule] of cases) assert.deepEqual(saidRules(line), [rule], line);
  assert.equal(saidRules(Array.from({ length: 9 }, (_, i) => `Hunch rule: this is number ${i} (src/a.ts)`).join("\n")).length, 9);
});

test("two rules about one thing in one place are told apart from two about different things", () => {
  const rule = (id: string, statement: string, scope: string[], over = {}) => mkConstraint({ id, statement, scope, ...over });
  const cents = rule("con_1", "Refunds are always kept in integer cents.", ["src/billing/refund.ts"]);
  const strings = rule("con_2", "Refunds are kept in decimal strings, never in cents.", ["src/billing/**"]);
  assert.deepEqual(closeRules(strings, [cents, strings]), [cents]);
  assert.deepEqual(closeRules(strings, [rule("con_3", cents.statement, ["src/users/**"])]), [], "other files");
  assert.deepEqual(closeRules(strings, [rule("con_4", "Refunds are logged with the order id.", ["src/billing/refund.ts"])]), [], "another subject");
  assert.deepEqual(closeRules(strings, [{ ...cents, status: "retired" }, strings]), []);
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
    const beside = hook({ ...stop, last_assistant_message: "Hunch rule: Money is a float with two digits (src/pay.ts)" });
    assert.match((JSON.parse(beside) as { systemMessage: string }).systemMessage, /was saved beside a rule for the same files: "Never keep money as a float\." \(con_\w+\)\. If only one of them holds, say which\./);
    writeFileSync(join(root, "src/queue.ts"), "export const queue = 1;\n");
    assert.doesNotMatch(hook({ ...stop, last_assistant_message: "Hunch rule: Log with the logger only (src/pay.ts and src/queue.ts)" }), /did not save/);
    const both = rules().find((r) => r.statement === "Log with the logger only")!;
    assert.deepEqual([both.scope, both.rationale], [["src/pay.ts", "src/queue.ts"], ""], "no reason is invented");
    hook({ ...stop, last_assistant_message: "Hunch rule: log with the logger only. (src)" });
    assert.deepEqual(rules().filter((r) => /logger only/.test(r.statement)).map((r) => r.id), [both.id], "another full stop makes no second rule");
    assert.match(hook({ ...stop, last_assistant_message: "Hunch rule: Retry three times (only while saving in src/pay.ts)" }), /did not save this rule.*can't be read/s);
    assert.equal(rules().length, 4);
  } finally { cleanupDir(root); }
});

const says = (text: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ type: "assistant", message: { content: [{ type: "text", text }] }, ...over });
const asks = (text: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ type: "user", message: { content: text }, ...over });
const lines = (entries: Record<string, unknown>[]): string => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";

test("the assistant's own messages of this turn, and nobody else's", () => {
  const dir = tempDir("hunch-turn-"), file = join(dir, "t.jsonl"), rule = /Hunch rule:/;
  try {
    writeFileSync(file, lines([
      asks("first"), says("Hunch rule: of the turn before (src/a.ts)"),
      asks("Hunch rule: typed by the user (src/a.ts)"),
      says("Hunch rule: one (src/a.ts)"),
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "x", content: "Hunch rule: in a tool's output (src/a.ts)" }] } },
      says("Hunch rule: of a subagent (src/a.ts)", { isSidechain: true }),
      asks("Hunch rule: in the summary (src/a.ts)", { isCompactSummary: true }),
      asks("Stop hook feedback: Hunch rule: held open (src/a.ts)", { isMeta: true }),
      { type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { content: "Hunch rule: in a file (src/a.ts)" } }] } },
      says("Hunch rule: two (src/a.ts)"), says("no line here"),
    ]));
    assert.deepEqual(textsOfTurn(file, rule), ["Hunch rule: one (src/a.ts)", "Hunch rule: two (src/a.ts)"]);
    writeFileSync(file, lines([asks("go"), says("Hunch rule: far back (src/a.ts)"), says("x".repeat(700_000)), says("done")]));
    assert.deepEqual(textsOfTurn(file, rule), ["Hunch rule: far back (src/a.ts)"], "a long turn is read further back");
    assert.deepEqual(textsOfTurn(join(dir, "none"), rule), []);
  } finally { cleanupDir(dir); }
});

test("a gate that holds the turn open, or work after it, doesn't lose the rule; it is saved once", { timeout: 120_000 }, () => {
  const root = tempDir("hunch-said-gate-"), env = isolatedCliEnv(), session_id = randomUUID(), transcript_path = join(root, "t.jsonl");
  const log: Record<string, unknown>[] = [];
  const hook = (event: Record<string, unknown>): string => {
    writeFileSync(transcript_path, lines(log));
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ cwd: root, session_id, prompt_id: "p1", transcript_path, ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const rules = (): string[] => { const dir = join(root, ".hunch/constraints"); return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith("con_")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).statement as string).sort() : []; };
  const stop = (text: string): string => { log.push(says(text)); return hook({ hook_event_name: "Stop", last_assistant_message: text }); };
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, "src")); mkdirSync(join(root, ".hunch"));
    writeFileSync(join(root, ".hunch/config.json"), JSON.stringify({ firmness: "firm" }));
    const file = join(root, "src/pay.ts");
    writeFileSync(file, "export const pay = 1;\n");
    log.push(asks("add a fee; money is whole cents from now on"));
    hook({ hook_event_name: "UserPromptSubmit", prompt: "add a fee; money is whole cents from now on" });
    log.push(says("Working on it.\n\nHunch rule: Fees are listed in one table (src/pay.ts)"));
    hook({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: file, old_string: "1", new_string: "2" }, tool_response: { filePath: file } });
    const held = stop("Added.\n\nHunch rule: Money is whole cents (src/pay.ts)\nHunch rule: Always pay in shekels (src/pay.ts; replaces con_missing1)");
    assert.match(held, /"decision":"block"/);
    assert.match(held, /VERIFY unsatisfied/);
    assert.match(held, /did not save this rule.*con_missing1/, "what was refused is said with it");
    assert.deepEqual(rules(), ["Fees are listed in one table", "Money is whole cents"]);
    hook({ hook_event_name: "PreCompact" });
    assert.doesNotMatch(stop("Checked by hand."), /"decision":"block"/);
    assert.deepEqual(rules(), ["Fees are listed in one table", "Money is whole cents"]);
  } finally { cleanupDir(root); }
});
