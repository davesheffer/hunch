import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { tidyUp } from "./fixtures.js";

// The Hunch inside the plugin is stood in for: it brings the pins to its own version, 2.3.0.
const STUB = `import * as fs from "node:fs"; const a = process.argv.slice(2); if (!["integrations", "init"].includes(a[0])) process.stdin.resume(); else {
fs.appendFileSync(process.env.RUN_LOG, a.join(" ") + "\\n"); const f = ".claude/settings.json"; if (fs.existsSync(f)) fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/(davesheffer\\/hunch@)\\d+\\.\\d+\\.\\d+/g, (_, at) => at + "2.3.0"));
fs.mkdirSync("node_modules/x", { recursive: true }); fs.writeFileSync("node_modules/x/y.js", ""); fs.mkdirSync(".claude/commands", { recursive: true }); fs.writeFileSync(".claude/commands/sync.md", "2.3.0");
if (a[0] === "init" && !fs.existsSync(".hunch/config.json")) fs.writeFileSync(".hunch/config.json", '{"firmness":"advisory"}');
if (process.env.OLD_FORMAT && a[0] === "integrations") console.log("The memory is in an older format (v1). To bring it up: hunch migrate");
if (process.env.UPDATE_FAILS) { console.log("CI workflow not updated: it was changed by hand"); process.exit(1); } }`;
// The project's package manager is for the assistant to run, in the open. One that the plugin calls says so in a file.
const NPM = `require("fs").appendFileSync(process.env.RUN_LOG, "npm " + process.argv.slice(2).join(" ") + "\\n"); process.exit(1);`;

function place(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "hunch-plugin-update-")); tidyUp(t, dir);
  const plugin = join(dir, "plugin"), tmp = join(dir, "tmp"), bin = join(dir, "bin"), log = join(dir, "run.log"), at = (p: string) => join(dir, "work", p);
  const put = (file: string, text: string | object) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`); };
  for (const f of ["gate", "memory", "above", "overseer", "offer", "update", "carried"]) cpSync(resolve(`plugin-global/${f}.cjs`), join(plugin, `${f}.cjs`));
  put(join(plugin, "app", "package.json"), '{"type":"module","version":"2.3.0"}'); put(join(plugin, "app", "dist", "cli", "index.js"), STUB);
  put(join(bin, "npm.js"), NPM); put(join(bin, "npm"), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "npm.js")}" "$@"\n`); chmodSync(join(bin, "npm"), 0o755); put(join(bin, "npm.cmd"), `@"${process.execPath}" "${join(bin, "npm.js")}" %*\r\n`); put(log, ""); mkdirSync(tmp);
  const path = Object.keys(process.env).find((k) => k.toLowerCase() === "path")!;
  const env = { ...process.env, [path]: `${bin}${delimiter}${process.env[path]}`, RUN_LOG: log, UPDATE_FAILS: "", XDG_CACHE_HOME: join(dir, "one"), TMPDIR: tmp, TEMP: tmp, TMP: tmp, HUNCH_GATE_LOG: "", CLAUDE_CODE_REMOTE: "", CLAUDE_CODE_ENTRYPOINT: "cli", CI: "", HUNCH_ASK: "", HUNCH_NO_UPDATE_CHECK: "", NO_UPDATE_NOTIFIER: "", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (p: string, ...a: string[]) => { const r = spawnSync("git", ["-C", at(p), ...a], { encoding: "utf8", env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const repo = (p: string, branch = "work", config: object = {}) => {
    put(join(at(p), "a.js"), "1\n"); put(join(at(p), ".hunch", "config.json"), config); put(join(at(p), ".claude", "settings.json"), { hooks: { Stop: [{ hooks: [{ type: "command", command: "npx -y @davesheffer/hunch@2.1.0 hook" }] }] } });
    git(p, "init", "-q", "-b", branch); git(p, "add", "-A"); git(p, "commit", "-qm", "a");
  };
  const say = (p: string, session_id: string, extra: object = {}): string => {
    const r = spawnSync(process.execPath, [join(plugin, "gate.cjs"), "hook"], { cwd: at(p), encoding: "utf8", env: { ...env, CLAUDE_PROJECT_DIR: at(p), ...extra }, input: JSON.stringify({ session_id, cwd: at(p), hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "a.js" } }) });
    assert.equal(r.status, 0, r.stderr); return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : "";
  };
  const run = (what: string, p: string, extra: object = {}) => spawnSync(process.execPath, [join(plugin, "gate.cjs"), what, at(p)], { encoding: "utf8", env: { ...env, ...extra } });
  return { at, plugin, env, put, git, repo, say, run, ran: () => readFileSync(log, "utf8") };
}

test("update: always is said once and holds in every project; each update is a commit of its own", (t) => {
  const { at, put, git, repo, say, run, ran } = place(t); repo("shop"); repo("site");
  assert.match(say("shop", "s1"), /yes, no, or always/);
  put(join(at("shop"), ".git", "hooks", "post-commit"), `#!/bin/sh\n[ -z "$HUNCH_SYNC" ] && echo learned > "$(git rev-parse --show-toplevel)/learned"\nexit 0\n`); chmodSync(join(at("shop"), ".git", "hooks", "post-commit"), 0o755);
  const first = run("always", "shop"); assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /updated to 2\.3\.0 in shop, in a commit of its own; nothing was pushed[^]*every project they work in/);
  assert.equal(git("shop", "log", "-1", "--format=%s"), "Update Hunch to 2.3.0");
  assert.deepEqual(git("shop", "show", "--name-only", "--format=").split("\n").sort(), [".claude/commands/sync.md", ".claude/settings.json", ".hunch/config.json"]);
  assert.equal(git("shop", "status", "--porcelain"), "?? node_modules/", "and Hunch's own commit hook learned nothing from it");
  assert.equal(say("shop", "s2"), "", "it is up to date");
  // The next project is not asked about.
  const next = say("site", "s2"); assert.match(next, /said to always update\. Don't ask\..*gate\.cjs" update ".*site"`/); assert.doesNotMatch(next, /yes, no/);
  assert.match(run("update", "site").stdout, /in a commit of its own/);
  assert.equal(git("site", "log", "-1", "--format=%s"), "Update Hunch to 2.3.0");
  assert.equal(JSON.parse(readFileSync(join(at("site"), ".hunch", "config.json"), "utf8")).update, undefined, "only the project it was said in keeps it");
  assert.match(ran(), /^integrations repair-pins$/m);
  assert.doesNotMatch(ran(), /^npm/m, "nothing is fetched for it");
  assert.match(ran(), /^init --all-assistants$/m, "always adds what an older setup never had");
});

test("update: a new cloud machine knows it from the project, and it can be taken back", (t) => {
  const { at, plugin, env, git, repo, say, run } = place(t); repo("shop", "work", { update: "always", other: 1 }); repo("site");
  const cloud = { CLAUDE_CODE_REMOTE: "true", XDG_CACHE_HOME: join(at("."), "..", "two") };
  assert.match(say("shop", "c", cloud), /said to always update/); assert.match(say("site", "c", cloud), /yes, no, or always/);
  const asks = spawnSync(process.execPath, [join(plugin, "gate.cjs"), "hook"], { cwd: at("shop"), encoding: "utf8", env: { ...env, ...cloud, CLAUDE_PROJECT_DIR: at("shop") }, input: JSON.stringify({ session_id: "c", cwd: at("shop"), hook_event_name: "UserPromptSubmit", prompt: "ask me before updating hunch" }) });
  assert.match(asks.stdout, /asked again, run `node .*gate\.cjs.* ask /);
  assert.equal(run("ask", "shop", cloud).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(at("shop"), ".hunch", "config.json"), "utf8")), { other: 1 });
  assert.match(say("shop", "d", cloud), /yes, no, or always/);
  assert.equal(git("shop", "log", "--format=%s"), "a");
});

test("update: always is kept in a project that had no config.json, and nothing says so where it is not", (t) => {
  const { at, put, git, repo, run } = place(t);
  const older = (p: string) => { repo(p); unlinkSync(join(at(p), ".hunch", "config.json")); put(join(at(p), ".hunch", "manifest.json"), {}); git(p, "add", "-A"); git(p, "commit", "-qm", "b"); };
  older("shop"); older("site"); const config = (p: string) => join(at(p), ".hunch", "config.json");
  const r = run("always", "shop"); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /in a commit of its own[^]*This project remembers it too/);
  assert.deepEqual(JSON.parse(readFileSync(config("shop"), "utf8")), { firmness: "advisory", update: "always" }, "beside what the setup wrote");
  assert.match(git("shop", "show", "--name-only", "--format="), /^\.hunch\/config\.json$/m); assert.equal(git("shop", "status", "--porcelain"), "?? node_modules/");
  // Its package manager goes first, so nothing is written here yet.
  put(join(at("site"), "package.json"), { devDependencies: { "@davesheffer/hunch": "2.1.0" } });
  const later = run("always", "site").stdout; assert.match(later, /package manager updates it[^]*every project they work in/); assert.doesNotMatch(later, /remembers it too/); assert.equal(existsSync(config("site")), false);
  put(join(at("site"), "package.json"), { devDependencies: { "@davesheffer/hunch": "2.3.0" } });
  const then = /after that `node ".*gate\.cjs" (\w+) "/.exec(later)![1]!; assert.match(run(then, "site").stdout, /This project remembers it too/, "the command it names finishes the job");
  assert.equal(JSON.parse(readFileSync(config("site"), "utf8")).update, "always");
});

test("update: the person's unfinished work is never committed", (t) => {
  const { at, put, git, repo, run } = place(t); repo("shop"); repo("site");
  put(join(at("shop"), "a.js"), "2\n"); git("shop", "add", "a.js"); put(join(at("shop"), "new.js"), "");
  assert.match(run("always", "shop").stdout, /in a commit of its own/);
  assert.equal(git("shop", "status", "--porcelain", "--", "a.js", "new.js"), "M  a.js\n?? new.js", "staged stays staged");
  // Their change is in a file that the update writes too.
  put(join(at("site"), ".claude", "commands", "sync.md"), "mine");
  assert.match(run("update", "site").stdout, /No commit of its own, because \.claude\/commands\/sync\.md already had unsaved changes/);
  assert.equal(git("site", "log", "--format=%s"), "a"); assert.equal(git("site", "diff", "--cached", "--name-only"), "");
});

test("update: no commit of its own on a branch others build on, or where the project wants none", (t) => {
  const { git, repo, run } = place(t);
  for (const [name, branch, config] of [["one", "main", {}], ["two", "staging", {}], ["three", "work", { auto_commit: false }], ["four", "main", { auto_commit: "next-commit" }], ["five", "work", { auto_commit: { branches: ["dev"] } }]] as const) {
    repo(name, branch, config); const r = run("always", name); assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /go along with the next commit/, name); assert.equal(git(name, "log", "--format=%s"), "a", name); assert.match(git(name, "status", "--porcelain"), /settings\.json/, name);
  }
  for (const [name, branch, config] of [["six", "dev", { auto_commit: { branches: ["dev"] } }], ["seven", "work", { auto_commit: "next-commit" }]] as const) { repo(name, branch, config); assert.match(run("always", name).stdout, /in a commit of its own/, name); }
});

test("update: a project without Hunch is not touched, and a plain yes adds nothing new", (t) => {
  const { at, put, git, repo, run, ran } = place(t); repo("shop"); put(join(at("bare"), "a.js"), "1\n"); git("bare", "init", "-q", "-b", "work"); git("bare", "add", "-A"); git("bare", "commit", "-qm", "a");
  const r = run("always", "bare"); assert.equal(r.status, 1); assert.match(r.stderr, /bare has no Hunch yet/); assert.equal(git("bare", "status", "--porcelain"), "");
  assert.equal(run("update", "shop").status, 0); assert.doesNotMatch(ran(), /^init/m);
});

test("update: a plain yes leaves the commit to the person, and a refused commit leaves nothing staged", (t) => {
  const { at, put, git, repo, run } = place(t); repo("shop"); repo("site");
  assert.match(run("update", "shop").stdout, /It changed: .*settings\.json.*leave committing to the user/); assert.equal(git("shop", "log", "--format=%s"), "a");
  put(join(at("site"), ".git", "hooks", "pre-commit"), "#!/bin/sh\necho no such commits >&2\nexit 1\n"); chmodSync(join(at("site"), ".git", "hooks", "pre-commit"), 0o755);
  assert.match(run("always", "site").stdout, /git refused the commit: no such commits/); assert.equal(git("site", "diff", "--cached", "--name-only"), "");
});

test("update: what needs a hand is told once, not tried again by itself", (t) => {
  const { git, repo, say, run } = place(t); repo("shop", "work", { update: "always" });
  const r = run("update", "shop", { UPDATE_FAILS: "1" }); assert.equal(r.status, 1);
  assert.match(r.stdout, /could not finish updating shop[^]*Nothing was committed[^]*needs their hand[^]*it was changed by hand/); assert.equal(git("shop", "log", "--format=%s"), "a");
  git("shop", "checkout", "-q", "--", "."); assert.equal(say("shop", "s"), "");
});

test("update: an older memory format reaches the person, and nothing migrates by itself", (t) => {
  const { git, repo, run, ran } = place(t); repo("shop"); repo("site");
  const said = /It also said: "The memory is in an older format \(v1\)\. To bring it up: hunch migrate" Tell the user, and don't run it without their yes/;
  assert.match(run("update", "shop", { OLD_FORMAT: "1" }).stdout, said);
  assert.match(run("always", "site", { OLD_FORMAT: "1" }).stdout, said);
  assert.equal(git("site", "log", "-1", "--format=%s"), "Update Hunch to 2.3.0");
  assert.match(run("update", "shop", { OLD_FORMAT: "1" }).stdout, said, "and again while it is still so");
  assert.doesNotMatch(ran(), /migrate/);
});

test("update: a project that has Hunch as a dependency is updated by its own package manager, which the plugin never runs", (t) => {
  const { at, put, repo, git, run, ran } = place(t), dependency = (p: string, list: string, version: string, more: object = {}) => put(join(at(p), "package.json"), { [list]: { "@davesheffer/hunch": version }, ...more });
  for (const [name, list, lock, command] of [
    ["shop", "devDependencies", "package-lock.json", "npm install --save-dev --save-exact @davesheffer/hunch@2.3.0"],
    ["site", "dependencies", "pnpm-lock.yaml", "pnpm add --save-prod --save-exact @davesheffer/hunch@2.3.0"],
    ["api", "devDependencies", "yarn.lock", "yarn add --dev --exact @davesheffer/hunch@2.3.0"],
  ] as const) {
    repo(name); dependency(name, list, "2.1.0"); put(join(at(name), lock), "{}"); git(name, "add", "-A"); git(name, "commit", "-qm", "b");
    const r = run("always", name); assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(`run \`${command}\``), r.stdout); assert.match(r.stdout, /and after that `node ".*gate\.cjs" always/); assert.equal(ran(), "");
    assert.match(readFileSync(join(at(name), ".claude", "settings.json"), "utf8"), /2\.1\.0/, "all of it moves together");
  }
  // The package manager has been there.
  dependency("shop", "devDependencies", "2.3.0");
  assert.match(run("update", "shop").stdout, /updated to 2\.3\.0 in shop\. No commit of its own, because package\.json and the lock file changed with it/);
  assert.match(readFileSync(join(at("shop"), ".claude", "settings.json"), "utf8"), /2\.3\.0/); assert.doesNotMatch(ran(), /^npm/m);
});

test("update: a project that is newer than the plugin is left alone", (t) => {
  const { at, put, git, repo, run, say, ran } = place(t); repo("shop", "work", { update: "always" });
  put(join(at("shop"), ".claude", "settings.json"), { hooks: { Stop: [{ hooks: [{ type: "command", command: "npx -y @davesheffer/hunch@2.10.0 hook" }] }] } }); git("shop", "commit", "-qam", "b");
  assert.equal(say("shop", "s"), "");
  assert.match(run("update", "shop").stdout, /already has Hunch 2\.10\.0, which is newer than the 2\.3\.0 in this plugin\. Nothing was changed/);
  assert.equal(ran(), ""); assert.equal(git("shop", "status", "--porcelain"), "");
});
