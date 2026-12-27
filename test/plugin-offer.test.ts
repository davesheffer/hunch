import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { cleanupDir } from "./helpers.js";
import { closeFirst, tidyUp } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

// Hunch itself is stood in for, except where memory is really added.
const STUB = `import { mkdirSync, writeFileSync } from "node:fs"; import { createInterface } from "node:readline";
if (process.argv[2] === "init") { mkdirSync(".hunch"); writeFileSync(".hunch/config.json", "{}"); console.log("added " + process.argv.slice(3).join(" ")); }
else if (process.argv[2] === "mcp") createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "tools/list" ? { tools: [{ name: "hunch_why", inputSchema: { type: "object", properties: {} } }] } : {} })); });`;

// npm is stood in for too: it cannot fetch anything, unless the test says it can.
const NPM = `const fs = require("fs"); if (!process.env.NPM_WORKS) { console.error("npm error network"); process.exit(1); }
fs.mkdirSync(".hunch"); fs.writeFileSync(".hunch/config.json", JSON.stringify({ firmness: "advisory", said: process.argv.slice(2).join(" "), plugin: process.env.HUNCH_BY_PLUGIN || "" })); console.log("set up");`;

function place(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "hunch-removeder-"));
  tidyUp(t, dir);
  const plugin = join(dir, "plugin"), work = join(dir, "work"), tmp = join(dir, "tmp"), at = (p: string) => resolve(work, p);
  for (const f of ["gate", "above", "overseer", "offer", "update"]) cpSync(resolve(`plugin-global/${f}.cjs`), join(plugin, `${f}.cjs`));
  mkdirSync(join(plugin, "app", "dist", "cli"), { recursive: true }); mkdirSync(join(plugin, "app", "dist", "core")); mkdirSync(tmp);
  writeFileSync(join(plugin, "app", "package.json"), '{"type":"module"}');
  writeFileSync(join(plugin, "app", "dist", "cli", "index.js"), STUB);
  writeFileSync(join(plugin, "app", "dist", "core", "updatecheck.js"), 'export const defaultCacheFile = () => process.env.TMPDIR + "/" + (process.env.MACHINE ?? "one") + "/update-check.json"; export const scheduleUpdateCheck = () => null; export const isNewerVersion = () => false;');
  const git = (cwd: string, ...a: string[]) => { const r = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
  const repo = (p: string) => { mkdirSync(at(p), { recursive: true }); git(at(p), "init", "-q", "-b", "main"); writeFileSync(join(at(p), "a.js"), "1\n"); git(at(p), "add", "-A"); git(at(p), "commit", "-qm", "a"); };
  const bin = join(dir, "bin"), path = Object.keys(process.env).find((k) => k.toLowerCase() === "path")!; mkdirSync(bin);
  writeFileSync(join(bin, "npm.js"), NPM); writeFileSync(join(bin, "npm"), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "npm.js")}" "$@"\n`); chmodSync(join(bin, "npm"), 0o755); writeFileSync(join(bin, "npm.cmd"), `@"${process.execPath}" "${join(bin, "npm.js")}" %*\r\n`);
  const env = { ...process.env, [path]: `${bin}${delimiter}${process.env[path]}`, NPM_WORKS: "", TMPDIR: tmp, TEMP: tmp, TMP: tmp, HUNCH_GATE_LOG: "", CLAUDE_CODE_REMOTE: "", CLAUDE_CODE_ENTRYPOINT: "cli", CI: "", HUNCH_PRIVATE_DIR: "", HUNCH_ASK: "" };
  const say = (home: string, event: object, extra: object = {}): string => {
    const r = spawnSync(process.execPath, [join(plugin, "gate.cjs"), "hook"], { cwd: home, encoding: "utf8", env: { ...env, CLAUDE_PROJECT_DIR: home, ...extra }, input: JSON.stringify({ session_id: "s", cwd: home, ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : "";
  };
  const settle = (what: string, p: string, extra: object = {}) => spawnSync(process.execPath, [join(plugin, "gate.cjs"), what, at(p)], { encoding: "utf8", env: { ...env, ...extra } });
  return { dir, plugin, work, env, at, git, repo, say, settle };
}
const prompt = (text: string, session_id = "s") => ({ hook_event_name: "UserPromptSubmit", prompt: text, session_id });
const edit = (file_path: string, session_id = "s", tool_name = "Edit") => ({ hook_event_name: "PreToolUse", tool_name, session_id, tool_input: { file_path } });
const ASKS = /has no Hunch yet.*add it\?.*After a yes run `node ".*gate\.cjs" add ".*shop"`, after a no run `node ".*gate\.cjs" no ".*shop"`/;

test("offer: a project without memory is asked about once, whatever the session", (t) => {
  const { at, repo, say } = place(t); repo("shop");
  assert.match(say(at("shop"), prompt("fix the total")), ASKS);
  assert.equal(say(at("shop"), prompt("and the tax")), "");
  assert.equal(say(at("shop"), edit("a.js")), "");
  assert.equal(say(at("shop"), prompt("fix the total", "tomorrow")), "", "no answer is not asked again");
});

test("offer: a no stays in the project, so a new machine doesn't ask either; bringing Hunch up opens it again", (t) => {
  const { at, repo, git, say, settle, work } = place(t); repo("shop");
  say(at("shop"), prompt("hi"));
  assert.match(settle("no", "shop").stdout, /\.hunch-removed/);
  assert.match(readFileSync(join(at("shop"), ".hunch-removed"), "utf8"), /said on \d{4}-\d\d-\d\d.*\n\nHunch is not installed here.*\nYou can delete it, no problem/);
  git(at("shop"), "add", "-A"); git(at("shop"), "commit", "-qm", "no"); git(work, "clone", "-q", at("shop"), "clone");
  const cloud = { CLAUDE_CODE_REMOTE: "true", MACHINE: "two" };
  assert.equal(say(at("clone"), prompt("fix the total", "c"), cloud), "");
  const again = say(at("clone"), prompt("do I have Hunch here?", "c"), cloud);
  assert.match(again, /clone: no Hunch memory; they said no on \d{4}.*To add it: `node/);
  assert.match(again, /An earlier no doesn't stand in the way/);
  mkdirSync(join(at("clone"), ".hunch")); assert.equal(settle("add", "clone", cloud).status, 1, "a failed yes leaves the no"); assert.ok(existsSync(join(at("clone"), ".hunch-removed")));
  cleanupDir(join(at("clone"), ".hunch"));
  assert.match(settle("add", "clone", cloud).stdout, /added --memory-only[^]*could not be fetched: npm error network[^]*next commit/, "without a network, the memory at least");
  assert.equal(existsSync(join(at("clone"), ".hunch-removed")), false);
  assert.equal(say(at("clone"), prompt("fix the total", "d"), cloud), "");
});

test("offer: after an uninstall Hunch stays quiet, and comes back with its memory when somebody asks for it", (t) => {
  const { at, repo, say, settle } = place(t); repo("shop");
  mkdirSync(join(at("shop"), ".hunch")); writeFileSync(join(at("shop"), ".hunch", "config.json"), "{}");
  writeFileSync(join(at("shop"), ".hunch-removed"), "Hunch was removed from this repository on purpose (`hunch uninstall`, 2026-01-02).\n");
  assert.equal(say(at("shop"), prompt("fix the total")), "");
  assert.equal(say(at("shop"), edit("a.js")), "");
  assert.match(say(at("shop"), prompt("add hunch back to this project")), /shop: Hunch was taken out on 2026-01-02; its memory is still there and comes back\. To add it: `node ".*gate\.cjs" add/);
  assert.equal(settle("no", "shop").status, 0);
  assert.match(readFileSync(join(at("shop"), ".hunch-removed"), "utf8"), /on purpose/, "an uninstall's own text stays");
  assert.ok(existsSync(join(at("shop"), ".hunch", "config.json")));
});

test("offer: silent where nobody can answer, where somebody only looks, and where memory is on another branch", (t) => {
  const { at, repo, git, say, work } = place(t); repo("shop");
  for (const quiet of [{ CI: "1" }, { CLAUDE_CODE_ENTRYPOINT: "sdk-cli" }]) assert.equal(say(at("shop"), prompt("fix it"), quiet), "");
  assert.equal(say(at("shop"), { ...prompt("fix it"), agent_id: "a1" }), "");
  git(work, "clone", "-q", at("shop"), "looked-at");
  assert.equal(say(at("looked-at"), prompt("how does this work?", "l")), "", "a clone nobody works in");
  assert.equal(say(at("looked-at"), edit("a.js", "l", "Read")), "");
  assert.match(say(at("looked-at"), edit("a.js", "l")), /looked-at has no Hunch yet/, "an edit is work");
  mkdirSync(join(at("shop"), ".hunch")); writeFileSync(join(at("shop"), ".hunch", "config.json"), "{}");
  git(at("shop"), "add", "-A"); git(at("shop"), "commit", "-qm", "memory"); git(work, "clone", "-q", at("shop"), "behind"); git(at("behind"), "checkout", "-q", "-b", "old", "HEAD~1");
  assert.equal(say(at("behind"), prompt("fix it", "b"), { CLAUDE_CODE_REMOTE: "true" }), "");
});

test("offer: from above the projects it asks where work happens, and answers who has Hunch", (t) => {
  const { at, repo, say, work } = place(t); repo("shop"); repo("site"); repo("notes");
  mkdirSync(join(at("site"), ".hunch")); writeFileSync(join(at("site"), ".hunch", "config.json"), "{}");
  assert.equal(say(work, prompt("hello")), "");
  const who = say(work, prompt("which projects have hunch?"));
  assert.match(who, /has it: site/); assert.match(who, /- notes: no Hunch memory/); assert.match(who, /- shop: no Hunch memory/);
  const run = (command: string, tool_name = "Bash") => ({ hook_event_name: "PreToolUse", tool_name, tool_input: { command } });
  for (const looks of ["cat shop/a.js 2>/dev/null", "cd shop && git log --format='%h -> %s' 2>&1 | head", "node -e 'x => 1' shop/a.js"]) assert.equal(say(work, run(looks)), "", looks);
  assert.match(say(work, run("cd shop && echo hi > README.md")), ASKS);
  assert.match(say(work, run("sed -i s/1/2/ notes/a.js")), /notes has no Hunch yet/);
});

test("offer: once added, the tools come in the running session", { timeout: 120_000 }, async (t) => {
  const { at, repo, plugin, env, settle } = place(t); repo("shop");
  const c = spawn(process.execPath, [join(plugin, "gate.cjs"), "mcp"], { cwd: at("shop"), env: { ...env, CLAUDE_PROJECT_DIR: at("shop") } }); 
  // It runs in the folder that is taken away afterwards, which Windows refuses while it does.
  closeFirst(t, () => new Promise((done) => { c.on("close", done); c.stdin.end(); }));
  let left = ""; const heard: any[] = [], wait: { want: (m: any) => boolean; ok: (m: any) => void }[] = [];
  c.stdout.on("data", (d) => { left += d; const all = left.split("\n"); left = all.pop()!; for (const l of all) { const m = JSON.parse(l); heard.push(m); for (const w of wait) if (w.want(m)) w.ok(m); } });
  const until = (want: (m: any) => boolean) => new Promise<any>((ok) => { const m = heard.find(want); if (m) ok(m); else wait.push({ want, ok }); });
  let n = 0; const ask = (method: string) => { const id = ++n; c.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params: {} })}\n`); return until((m) => m.id === id); };
  assert.equal((await ask("initialize")).result.capabilities.tools.listChanged, true);
  assert.deepEqual((await ask("tools/list")).result.tools, []);
  assert.equal(settle("add", "shop").status, 0);
  await until((m) => m.method === "notifications/tools/list_changed");
  const { tools } = (await ask("tools/list")).result;
  assert.deepEqual(tools.map((x: any) => x.name), ["hunch_why"]);
  assert.equal(tools[0].inputSchema.required, undefined, "there is one project to mean");
});

test("hunch init --memory-only adds the memory folder and nothing else", (t) => {
  const { at, repo, git } = place(t); repo("shop");
  const init = () => spawnSync(process.execPath, hunchCliArgs("init", "--memory-only"), { cwd: at("shop"), encoding: "utf8" });
  const r = init(); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /remembers in shop from now on/);
  git(at("shop"), "add", "-A");
  const added = spawnSync("git", ["diff", "--cached", "--name-only"], { cwd: at("shop"), encoding: "utf8" }).stdout.trim().split("\n").sort();
  assert.deepEqual(added.filter((f) => !f.startsWith(".hunch/")), [".gitignore"]);
  assert.ok(added.includes(".hunch/config.json"));
  assert.equal(existsSync(join(at("shop"), ".git", "hooks", "post-commit")), false);
  assert.match(init().stdout, /has Hunch memory already/);
});

test("offer: a yes sets up everything, for every assistant, and keeps it up to date", (t) => {
  const { at, repo, say, settle } = place(t); repo("shop");
  assert.match(settle("add", "shop", { NPM_WORKS: "1", HUNCH_BY_PLUGIN: "1" }).stdout, /set up[^]*every assistant and every teammate[^]*next commit/);
  assert.deepEqual(JSON.parse(readFileSync(join(at("shop"), ".hunch", "config.json"), "utf8")), { firmness: "advisory", said: "exec --yes --package=hunch-exact@npm:@davesheffer/hunch@latest -- hunch init --all-assistants", plugin: "", update: "always" });
  assert.equal(say(at("shop"), prompt("fix the total", "e")), "");
});

test("offer: a try-out in the temporary folder is no project", (t) => {
  const { at, repo, say } = place(t); repo("shop");
  const edit = { hook_event_name: "UserPromptSubmit", session_id: "x", prompt: "fix the total" };
  assert.equal(say(at("shop"), edit, { CLAUDE_CODE_REMOTE: "true", TMPDIR: at("."), TEMP: at("."), TMP: at(".") }), "");
  assert.match(say(at("shop"), { ...edit, session_id: "y" }, { CLAUDE_CODE_REMOTE: "true" }), /shop has no Hunch/);
});

test("offer: on a Mac /tmp is a temporary folder too, though the system names another", { skip: process.platform !== "darwin" && "only a Mac has two" }, (t) => {
  const { repo, say } = place(t), dir = mkdtempSync("/tmp/hunch-removeder-"); tidyUp(t, dir);
  repo(join(dir, "shop"));
  assert.equal(say(join(dir, "shop"), prompt("fix the total"), { CLAUDE_CODE_REMOTE: "true" }), "");
});

test("offer: memory that a sparse checkout leaves out is there: no offer, and a yes only brings it in", (t) => {
  const { at, git, work, say, settle } = place(t);
  mkdirSync(join(at("up"), ".hunch"), { recursive: true }); mkdirSync(join(at("up"), "src"));
  git(at("up"), "init", "-q", "-b", "main");
  writeFileSync(join(at("up"), ".hunch", "config.json"), '{"team":1}'); writeFileSync(join(at("up"), "a.js"), "1\n"); writeFileSync(join(at("up"), "src", "b.js"), "1\n");
  git(at("up"), "add", "-A"); git(at("up"), "commit", "-qm", "a");
  git(work, "clone", "-q", "--sparse", at("up"), "shop"); git(at("shop"), "remote", "remove", "origin");
  assert.equal(say(at("shop"), prompt("fix the total")), "");
  assert.match(say(at("shop"), prompt("does this project have hunch?")), /it has Hunch memory, which this sparse checkout leaves out/);
  assert.equal(settle("no", "shop").status, 1);
  const yes = settle("add", "shop");
  assert.equal(yes.status, 0, yes.stderr);
  assert.equal(readFileSync(join(at("shop"), ".hunch", "config.json"), "utf8"), '{"team":1}');
});
