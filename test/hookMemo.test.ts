import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beginHookInvocation, endHookInvocation, memoized } from "../src/core/hookMemo.js";
import { cochangeFor } from "../src/core/cochange.js";
import { noteEditedFiles, refreshShellBaseline, shellWrittenFiles } from "../src/core/shellwrites.js";
import { gitTouchedFiles, headUnmovedSince } from "../src/core/taskTouched.js";

function repo(t: { after: (f: () => void) => void }): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-hookmemo-")));
  t.after(() => cleanupDir(root));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("init", "-q");
  git("config", "user.email", "t@t");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return root;
}

test("inside a hook invocation HEAD is looked up once for every co-change lookup; a new invocation asks again", (t) => {
  const root = repo(t);
  const cache = join(root, ".hunch-cache", "cochange");
  const strength = () => cochangeFor(root, "src/a.ts").size;
  beginHookInvocation(); t.after(endHookInvocation);
  cochangeFor(root, "src/a.ts");
  const [entry] = readdirSync(cache);
  writeFileSync(join(cache, entry!), JSON.stringify({ "src/b.ts": { count: 1, strength: 1 } }));
  // Take git away: only the HEAD already known still finds the cached answer.
  renameSync(join(root, ".git"), join(root, ".git-off"));
  assert.equal(strength(), 1, "the second lookup used the HEAD the first one took");
  beginHookInvocation();
  assert.equal(strength(), 0, "a new invocation asks git again (and finds none)");
});

test("headUnmovedSince reads the HEAD reflog; gitTouchedFiles still sees a commit made in the window", (t) => {
  const root = repo(t);
  const future = Date.now() + 3_600_000;
  assert.equal(headUnmovedSince(root, future), true, "no HEAD movement after a later start");
  assert.equal(headUnmovedSince(root, Date.now() - 3_600_000), false, "HEAD moved after an earlier start");
  const startedAt = new Date(Date.now() - 60_000).toISOString();
  writeFileSync(join(root, "src", "b.ts"), "export const b = 1;\n");
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("add", "-A");
  git("commit", "-q", "-m", "work");
  assert.ok(gitTouchedFiles(root, startedAt, null, { workingTree: false }).includes("src/b.ts"));
  const later = new Date(Date.now() + 3_600_000).toISOString();
  assert.deepEqual(gitTouchedFiles(root, later, new Date(Date.now() + 7_200_000).toISOString(), { workingTree: false }), []);
  utimesSync(join(root, "src", "b.ts"), new Date(), new Date());
});

test("noteEditedFiles moves only the edited entries; shell writes after it are still detected", (t) => {
  const root = repo(t);
  const s = `hookmemo-${process.pid}-${Math.random().toString(36).slice(2)}`;
  refreshShellBaseline(root, s);
  const at = new Date(Date.now() + 1000);
  writeFileSync(join(root, "src", "a.ts"), "export const a = 2;\n");
  utimesSync(join(root, "src", "a.ts"), at, at);
  noteEditedFiles(root, s, undefined, ["src/a.ts"]);
  assert.deepEqual(shellWrittenFiles(root, s), [], "the edit tool's own write is not the shell's");
  const later = new Date(Date.now() + 2000);
  writeFileSync(join(root, "src", "a.ts"), "export const a = 3;\n");
  utimesSync(join(root, "src", "a.ts"), later, later);
  assert.deepEqual(shellWrittenFiles(root, s), ["src/a.ts"]);
});

test("runHookCommand opens a memo scope itself, so the hook-only bundle and the daemon memoize too", async () => {
  const { runHookCommand } = await import("../src/cli/hookCommand.js");
  endHookInvocation();
  let looked = 0;
  const twice = () => { looked = 0; memoized("test", "/r", "", () => ++looked); memoized("test", "/r", "", () => ++looked); return looked; };
  assert.equal(twice(), 2, "no scope: nothing is kept");
  // Unrecognized input returns before any grounding; the scope is already open.
  await runHookCommand({ provider: "claude" }, async () => "{}");
  assert.equal(twice(), 1);
  endHookInvocation();
});

test("a stray .git dir in a subdirectory is not taken for a toplevel: shell writes keep the subdir prefix", (t) => {
  const root = repo(t);
  const sub = join(root, "src");
  mkdirSync(join(sub, ".git")); // no HEAD: git ignores it, so the shortcut must too
  const s = `hookmemo-${process.pid}-${Math.random().toString(36).slice(2)}`;
  refreshShellBaseline(sub, s);
  const at = new Date(Date.now() + 1000);
  writeFileSync(join(sub, "a.ts"), "export const a = 2;\n");
  utimesSync(join(sub, "a.ts"), at, at);
  assert.deepEqual(shellWrittenFiles(sub, s), ["a.ts"]);
});

test("under GIT_DIR / GIT_WORK_TREE / GIT_PREFIX (git hooks, aliases) shell writes still resolve against the work tree", (t) => {
  const root = repo(t);
  const saved = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE, GIT_PREFIX: process.env.GIT_PREFIX };
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  process.env.GIT_DIR = join(root, ".git");
  process.env.GIT_WORK_TREE = root;
  process.env.GIT_PREFIX = "";
  const s = `hookmemo-${process.pid}-${Math.random().toString(36).slice(2)}`;
  refreshShellBaseline(root, s);
  const at = new Date(Date.now() + 1000);
  writeFileSync(join(root, "src", "a.ts"), "export const a = 2;\n");
  utimesSync(join(root, "src", "a.ts"), at, at);
  assert.deepEqual(shellWrittenFiles(root, s), ["src/a.ts"]);
});
