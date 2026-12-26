/** What reaches the assistant, driven through the hook as a host drives it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isolatedCliEnv, tempDir, tidyUp } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { mkConstraint } from "./helpers.js";
import { BugSchema, DecisionSchema } from "../src/core/types.js";

const signed = { source: "human_confirmed", confidence: 1, evidence: [] };
function project(t: { after: (f: () => void) => void }, firmness = "advisory") {
  const above = tempDir("hunch-arrives-"); tidyUp(t, above);
  const root = join(above, "shop"), session_id = randomUUID();
  const put = (path: string, text: string): void => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  put(".hunch/config.json", JSON.stringify({ firmness, auto_commit: false }));
  const rule = (id: string, statement: string, scope: string[], over: object = {}): void => put(`.hunch/constraints/${id}.json`, JSON.stringify(mkConstraint({ id, statement, scope, severity: "warning", provenance: signed, ...over } as never)));
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: root, encoding: "utf8" });
  git("init", "-q");
  const env = (more: NodeJS.ProcessEnv = {}) => isolatedCliEnv({ HUNCH_HOOK_DAEMON: "0", HUNCH_SYNTH_PROVIDER: "deterministic", ...more });
  const hook = (event: Record<string, unknown>, provider = "claude", more: NodeJS.ProcessEnv = {}): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", provider), { cwd: root, env: env(more), encoding: "utf8", input: JSON.stringify({ cwd: root, session_id, prompt_id: "p1", turn_id: "p1", ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const commit = () => { git("add", "-A"); git("commit", "-qm", "start"); };
  return { above, root, put, rule, hook, commit };
}

test("a session started above the project gets the prompt's memory from the plugin, and no other checkout's", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.rule("con_deploy00001", "Deploy to production only from the release branch", ["deploy/**"]);
  const prompt = { hook_event_name: "UserPromptSubmit", prompt: "Deploy the shop to production", cwd: p.above };
  const said = p.hook(prompt, "claude", { HUNCH_BY_PLUGIN: "1" });
  assert.match(said, /Hunch memory for this task: con_deploy00001/);
  assert.match(said, /Hunch task for this prompt: htask_/);
  assert.doesNotMatch(p.hook({ ...prompt, session_id: randomUUID() }), /con_deploy00001/, "without the plugin's word the folder above belongs to nobody");
});

test("strict: a notebook edit meets the rules like any other edit", { timeout: 120_000 }, (t) => {
  const p = project(t, "strict");
  p.rule("con_notebook001", "Notebooks never read the production database", ["**/*.ipynb"], { severity: "blocking", match: "prod_db" });
  p.put("nb/a.ipynb", JSON.stringify({ cells: [{ id: "c0", cell_type: "code", source: ["x = 1"] }] })); p.commit();
  const edit = (new_source: string) => p.hook({ hook_event_name: "PreToolUse", tool_name: "NotebookEdit", tool_input: { notebook_path: join(p.root, "nb/a.ipynb"), cell_id: "c0", new_source } });
  assert.match(edit("db = connect(prod_db)"), /"permissionDecision":"deny".*con_notebook001/s);
  assert.doesNotMatch(edit("db = connect(test_db)"), /"deny"/);
});

test("strict: Codex in a subfolder is judged by the file it really changes", { timeout: 120_000 }, (t) => {
  const p = project(t, "strict");
  p.rule("con_float000001", "Money is never parsed as a float", ["src/**"], { severity: "blocking", match: "parseFloat" });
  p.put("src/price.ts", "export const price = 1;\n"); p.commit();
  const patch = (path: string) => ({ tool_name: "apply_patch", cwd: join(p.root, "src"), tool_input: { command: `*** Begin Patch\n*** Update File: ${path}\n@@\n-export const price = 1;\n+export const price = parseFloat("1");\n*** End Patch` } });
  for (const path of ["price.ts", "src/price.ts"]) assert.match(p.hook({ hook_event_name: "PreToolUse", ...patch(path) }, "codex"), /"permissionDecision":"deny".*con_float000001/s, path);
});

test("a command that writes many files: each rule once, the folders with rules of their own first", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.rule("con_every000001", "Files end with a newline", ["**"]);
  p.rule("con_coupon00001", "Coupons are checked on the server", ["src/coupons/**"]);
  p.rule("con_invoice0001", "Invoices are numbered per year", ["src/invoices/**"]);
  p.put("src/main.js", "1\n"); p.commit();
  const shell = { tool_name: "Bash", tool_input: { command: "npm run gen" } };
  p.hook({ hook_event_name: "PreToolUse", ...shell });
  for (const f of ["aa/f1", "aa/f2", "aa/f3", "aa/f4", "coupons/check", "invoices/no"]) p.put(`src/${f}.js`, "x\n");
  const said = p.hook({ hook_event_name: "PostToolUse", ...shell, tool_response: { stdout: "" } });
  for (const id of ["con_every000001", "con_coupon00001", "con_invoice0001"]) assert.equal(said.split(`- ${id} `).length - 1, 1, id);
  assert.match(said, /this shell command wrote src\/coupons\/check\.js, src\/invoices\/no\.js and 4 more file\(s\)\./);
});

test("Codex: a rule in the closing message is saved; elsewhere nobody is asked for that line", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.put("src/price.ts", "export const price = 1;\n"); p.commit();
  const hebrew = { hook_event_name: "UserPromptSubmit", prompt: "מעכשיו מחירים תמיד עם שתי ספרות אחרי הנקודה" };
  assert.match(p.hook(hebrew, "codex"), /doesn't write in English[^]*Hunch rule: <the rule/);
  p.hook({ hook_event_name: "Stop", last_assistant_message: "בוצע.\n\nHunch rule: מחירים תמיד עם שתי ספרות. English: Prices always have two decimals. (src/price.ts)" }, "codex");
  const dir = join(p.root, ".hunch/constraints");
  assert.match(existsSync(dir) ? readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join() : "", /Prices always have two decimals/);
  const other = randomUUID(), devin = p.hook({ ...hebrew, session_id: other }, "devin");
  assert.match(devin, /doesn't write in English/);
  assert.match(p.hook({ ...hebrew, session_id: other, prompt_id: "p2" }, "devin"), /hunch_record_correction/);
  assert.doesNotMatch(devin, /Hunch rule:/);
});

const said = (out: string): string[] => [...new Set(out.match(/\b(?:con|dec|bug|fnd)_[a-z0-9]{10,}/g) ?? [])].sort();
const write = (p: ReturnType<typeof project>, path: string, provider = "codex"): string => p.hook({ hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: join(p.root, path), content: "x\n" } }, provider);

test("a patch that changes several files brings the memory of each, every record once", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.rule("con_cents000001", "Totals are integer cents", ["src/pay.ts"]);
  p.rule("con_queue000001", "Queue jobs are idempotent", ["src/queue/**"]);
  p.rule("con_source00001", "Source files have an owner", ["src/**"]);
  for (const f of ["src/other.ts", "src/pay.ts", "src/queue/worker.ts"]) p.put(f, "export const v = 1;\n");
  p.commit();
  const patch = ["src/other.ts", "src/pay.ts", "src/queue/worker.ts"].map((f) => `*** Update File: ${f}\n@@\n-export const v = 1;\n+export const v = 2;`).join("\n");
  const out = p.hook({ hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: `*** Begin Patch\n${patch}\n*** End Patch` } }, "codex");
  assert.deepEqual(said(out), ["con_cents000001", "con_queue000001", "con_source00001"]);
  assert.equal(out.split("- con_source00001 ").length - 1, 1);
  const files = ["src/pay.ts", "src/queue/worker.ts"].map((f) => ({ filePath: join(p.root, f), oldString: "v = 1", newString: "v = 2" }));
  const copilot = { tool_name: "multi_replace_string_in_file", tool_input: { replacements: files }, session_id: randomUUID() };
  const both = p.hook({ hook_event_name: "PreToolUse", ...copilot }, "vscode") + p.hook({ hook_event_name: "PostToolUse", ...copilot, tool_response: "ok" }, "vscode");
  assert.deepEqual(said(both), ["con_cents000001", "con_queue000001", "con_source00001"]);
});

test("what is recorded for a folder or a pattern arrives for the files in it, however it was written", { timeout: 120_000 }, (t) => {
  const p = project(t);
  const signedDecision = (id: string, related_files: string[]): void => p.put(`.hunch/decisions/${id}.json`, JSON.stringify(DecisionSchema.parse({ id, title: `Choice ${id}`, decision: `Choice ${id}`, status: "accepted", related_files, date: "2026-12-01T00:00:00.000Z", provenance: signed })));
  p.rule("con_slash000001", "Deployments have a memory limit", ["k8s/"]);
  p.rule("con_brace000001", "Manifests are formatted", ["{k8s,helm}/**"]);
  signedDecision("dec_slash000001", ["k8s/"]);
  signedDecision("dec_plain000001", ["k8s"]);
  signedDecision("dec_glob0000001", ["k8s/**"]);
  signedDecision("dec_elsewhere01", ["k8s-old/", "src/k8s"]);
  p.put(".hunch/bugs/bug_folder00001.json", JSON.stringify(BugSchema.parse({ id: "bug_folder00001", title: "Pods were killed", root_cause: "no memory limit", status: "fixed", affected_files: ["k8s/"], provenance: signed })));
  p.put("k8s/api.yaml", "kind: Deployment\n"); p.commit();
  const all = ["bug_folder00001", "con_brace000001", "con_slash000001", "dec_glob0000001", "dec_plain000001", "dec_slash000001"];
  assert.deepEqual(said(write(p, "k8s/api.yaml")), all);
  const shell = { tool_name: "Bash", tool_input: { command: "cat k8s/api.yaml" }, session_id: randomUUID() };
  assert.deepEqual(said(p.hook({ hook_event_name: "PostToolUse", ...shell, tool_response: "kind: Deployment\n" }, "codex")).filter((id) => /slash|brace/.test(id)), ["con_brace000001", "con_slash000001"]);
  assert.deepEqual(said(write(p, "src/a.ts")), []);
});

test("a rule for the whole project is said once a session, one for a folder at each of its files", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.rule("con_everywhere1", "Files end with a newline", ["**"]);
  p.rule("con_folder00001", "Source files have an owner", ["src/**"]);
  for (const f of ["src/a.ts", "src/b.ts"]) p.put(f, "x\n");
  p.commit();
  assert.deepEqual(said(write(p, "src/a.ts")), ["con_everywhere1", "con_folder00001"]);
  assert.deepEqual(said(write(p, "src/b.ts")), ["con_folder00001"]);
  assert.equal(write(p, "README.md"), "");
  // Opened with more rules than fit, the file's own memory is not crowded out.
  for (let i = 0; i < 30; i++) p.rule(`con_general${String(i).padStart(4, "0")}`, `General rule ${i}: ${"and so on ".repeat(25)}`, ["**"]);
  const opened = p.hook({ hook_event_name: "PostToolUse", session_id: randomUUID(), tool_name: "Bash", tool_input: { command: "cat src/a.ts" }, tool_response: "x\n" }, "codex");
  assert.match(opened, /con_folder00001/);
  assert.match(opened, /and \d+ more: hunch_why/);
});

test("a prompt that names a file by its last part brings that file's memory", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.rule("con_total000001", "Sums are made on the server", ["src/cart/**"]);
  p.rule("con_total000002", "Amounts are integer cents", ["src/cart/total.ts"]);
  p.rule("con_config00001", "Settings are read once", ["packages/api/src/index.ts"]);
  for (const f of ["src/cart/total.ts", "packages/api/src/index.ts", "packages/web/src/index.ts"]) p.put(f, "x\n");
  p.commit();
  const ask = (prompt: string) => said(p.hook({ hook_event_name: "UserPromptSubmit", session_id: randomUUID(), prompt }));
  for (const words of ["please fix total.ts", "תתקן את cart/total.ts בבקשה"]) assert.deepEqual(ask(words), ["con_total000001", "con_total000002"], words);
  assert.deepEqual(ask("please fix index.ts"), [], "there are two of them, and one has no memory");
});

test("a pattern without a folder is saved for every folder", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.put("db/001.sql", "select 1;\n"); p.commit();
  p.hook({ hook_event_name: "UserPromptSubmit", prompt: "from now on SQL files use snake_case" }, "codex");
  p.hook({ hook_event_name: "Stop", last_assistant_message: "Done.\n\nHunch rule: SQL files use snake_case names. (*.sql and *.ddl)" }, "codex");
  const dir = join(p.root, ".hunch/constraints");
  assert.deepEqual(readdirSync(dir).flatMap((f) => (JSON.parse(readFileSync(join(dir, f), "utf8")) as { scope: string[] }).scope).sort(), ["**/*.ddl", "**/*.sql"]);
  assert.match(write(p, "db/002.sql"), /snake_case/);
});

const REJECTS_AXIOS = DecisionSchema.parse({ id: "dec_undici00001", title: "HTTP goes through undici", decision: "HTTP goes through undici", alternatives_rejected: ["axios"], related_files: ["src/http.js"], status: "accepted", date: "2026-01-01T00:00:00.000Z", provenance: signed });

test("a script that brings a rejected package back is answered right after it; moving the file that has it isn't", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.put(`.hunch/decisions/${REJECTS_AXIOS.id}.json`, JSON.stringify(REJECTS_AXIOS));
  p.put("src/old.js", 'import axios from "axios";\nexport const get = axios.get;\n'); p.put("package.json", "{}\n"); p.commit();
  const run = (command: string, change: () => void, provider: string, session_id = randomUUID()): string => {
    const shell = { tool_name: "Bash", tool_input: { command }, session_id };
    p.hook({ hook_event_name: "PreToolUse", ...shell }, provider);
    change();
    return p.hook({ hook_event_name: "PostToolUse", ...shell, tool_response: { stdout: "" } }, provider);
  };
  assert.doesNotMatch(run("node move.js", () => { p.put("src/new.js", 'import axios from "axios";\nexport const get = axios.get;\n'); rmSync(join(p.root, "src/old.js")); }, "claude"), /decided against/);
  p.commit();
  const session = randomUUID();
  assert.match(run("node setup.js", () => p.put("package.json", '{"dependencies":{"axios":"^1"}}\n'), "codex", session), /decided against .*axios.* to package\.json .*dec_undici00001/s);
  assert.doesNotMatch(run("node setup.js", () => p.put("src/more.js", 'import axios from "axios";\n'), "codex", session), /decided against/, "once a session");
});

test("a command that works in another worktree gets that worktree's rules", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.rule("con_queue000001", "Queue jobs are idempotent", ["src/queue/**"]);
  p.put("src/queue/worker.js", "1\n"); p.commit();
  const side = join(p.above, "side");
  execFileSync("git", ["worktree", "add", "-q", "-b", "side", side], { cwd: p.root, stdio: "ignore" });
  const write = (command: string, cwd: string): string => {
    const shell = { tool_name: "Bash", tool_input: { command }, session_id: randomUUID(), cwd };
    p.hook({ hook_event_name: "PreToolUse", ...shell });
    appendFileSync(join(side, "src/queue/worker.js"), "more\n");
    return p.hook({ hook_event_name: "PostToolUse", ...shell, tool_response: { stdout: "" } });
  };
  assert.match(write(`cd ${side} && echo more >> src/queue/worker.js`, p.root), /con_queue000001/);
  assert.match(write("echo more >> src/queue/worker.js", side), /con_queue000001/);
});
