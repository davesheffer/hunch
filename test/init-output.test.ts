import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";

/** `hunch init` prints a short summary with one next step; `--details` prints every
 *  step and the integration matrix. Warnings print in both. */
function fixture(gitignore?: string) {
  const dir = tempDir("hunch-init-output-");
  const repo = join(dir, "repo"), home = join(dir, "home");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(home, { recursive: true });
  const env = isolatedCliEnv({ HUNCH_PRIVATE_DIR: "", HUNCH_EMBEDDINGS: "off", HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), GIT_CONFIG_NOSYSTEM: "1", NO_COLOR: "1", PATH: process.env.PATH });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8", stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "user.name", "Fixture");
  writeFileSync(join(repo, "src/app.ts"), "export function app() { return 1; }\n");
  if (gitignore) writeFileSync(join(repo, ".gitignore"), gitignore);
  git("add", "-A");
  git("commit", "-qm", "fixture");
  const init = (...args: string[]) => spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/cli/index.ts"), "init", "--no-agent-hooks", ...args], { cwd: repo, env, encoding: "utf8", timeout: 120_000 });
  return { dir, repo, env, init, git };
}

test("hunch init prints a short summary with one next step", () => {
  const { dir, init } = fixture();
  try {
    const run = init();
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /Hunch is set up in /);
    assert.match(run.stdout, /code index: indexed committed HEAD \(1 file,/);
    assert.match(run.stdout, /\nNext: reload your assistant, and commit the new files: .*\nNo memory yet\?.*hunch backfill/);
    assert.match(run.stdout, /hunch init --details/);
    assert.doesNotMatch(run.stdout, /untested/, "the integration matrix moved to --details");
    assert.doesNotMatch(run.stdout, /⚠/, "a clean repository has no warnings");
    assert.ok(run.stdout.trim().split("\n").length <= 10, run.stdout);
  } finally {
    cleanupDir(dir);
  }
});

test("hunch init --details prints every step and the integration matrix", () => {
  const { dir, init } = fixture();
  try {
    const run = init("--details");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /Initializing Hunch at /);
    assert.match(run.stdout, /✓ \.hunch\/ scaffolded/);
    assert.match(run.stdout, /Hunch integrations — expected/);
    assert.doesNotMatch(run.stdout, /\nNext: reload your assistant/);
  } finally {
    cleanupDir(dir);
  }
});

test("hunch init warns when the repository's .gitignore keeps memory out of Git", () => {
  const { dir, init } = fixture("node_modules/\n.hunch/\n");
  try {
    const run = init();
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /⚠ `\.gitignore` line 2 \(`\.hunch\/`\) keeps Hunch.s records out of git, so other clones and cloud sessions start with no memory/);
  } finally {
    cleanupDir(dir);
  }
});

test("hunch init offers a draft from history only where there is history and no memory; hunch doctor in a folder without Hunch is one line", () => {
  const { dir, repo, env, init, git } = fixture();
  const hunch = (...args: string[]) => spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/cli/index.ts"), ...args], { cwd: repo, env, encoding: "utf8", timeout: 120_000 });
  try {
    const doctor = hunch("doctor");
    assert.match(doctor.stdout, /^Hunch is not set up in [^\n]*: hunch init does it\.[^\n]*\n$/);
    assert.equal(git("status", "--porcelain"), "", "and it leaves nothing behind");
    git("update-ref", "-d", "HEAD");
    const none = init();
    assert.doesNotMatch(none.stdout, /backfill/);
    assert.match(none.stdout, /no committed HEAD — your first commit builds it/);
    const saved = hunch("record-constraint", "Prices are whole cents", "--scope", "src/app.ts");
    assert.equal(saved.status, 0, saved.stderr);
    git("add", "-A"); git("commit", "-qm", "first");
    assert.doesNotMatch(init().stdout, /backfill|commit the new files/);
  } finally {
    cleanupDir(dir);
  }
});

test("hunch init sets nothing up in the home folder, and a new folder below it is a project of its own", () => {
  const { dir, env } = fixture(), home = env.HOME!, fresh = join(home, "fresh");
  const init = (cwd: string) => spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/cli/index.ts"), "init", "--no-index"], { cwd, env, encoding: "utf8", timeout: 120_000 });
  try {
    const refused = init(home);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /this is your home folder, not a project, so nothing was set up/);
    assert.equal(existsSync(join(home, ".hunch")) || existsSync(join(home, ".claude")), false);
    // What `hunch person-token init` leaves there is no project's memory.
    mkdirSync(join(home, ".hunch")); writeFileSync(join(home, ".hunch", "person-token.json"), "{}");
    mkdirSync(fresh);
    const made = init(fresh);
    assert.equal(made.status, 0, made.stderr);
    assert.ok(existsSync(join(fresh, ".hunch", "config.json")) || existsSync(join(fresh, ".hunch", "manifest.json")));
    assert.deepEqual([".claude", ".mcp.json", "CLAUDE.md"].filter((f) => existsSync(join(home, f))), [], "the account's own settings are left alone");
  } finally {
    cleanupDir(dir);
  }
});
