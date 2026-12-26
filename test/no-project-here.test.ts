/** Commands typed in the wrong place say so: outside Git, and in a project without Hunch. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";

function folder(t: TestContext, git = true) {
  const dir = tempDir("hunch-here-"), env = isolatedCliEnv();
  t.after(() => cleanupDir(dir));
  const inGit = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" });
  if (git) inGit("init", "-q", "-b", "main");
  return { dir, git: inGit, hunch: (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: dir, encoding: "utf8", env }) };
}

test("outside a Git project a check fails and says why, and no memory is set up", (t) => {
  const f = folder(t, false);
  for (const args of [["check"], ["check", "--strict"], ["veto"], ["impact"], ["shared"], ["private"]]) {
    const r = f.hunch(...args);
    assert.equal(r.status, 1, `hunch ${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, new RegExp(`hunch ${args[0]} works in a Git project, and .* is not one`));
  }
  assert.equal(existsSync(join(f.dir, ".hunch")), false);
});

test("a project without Hunch hears that there is no memory, and one with Hunch does not", (t) => {
  const f = folder(t);
  for (const args of [["rules", "--json"], ["check"], ["findings"], ["status"]]) {
    const r = f.hunch(...args);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /There is no Hunch memory in this project yet\. `hunch init` sets it up/, args.join(" "));
  }
  JSON.parse(f.hunch("rules", "--json").stdout);
  const g = folder(t);
  mkdirSync(join(g.dir, ".hunch"));
  writeFileSync(join(g.dir, ".hunch", "config.json"), "{}\n");
  assert.doesNotMatch(g.hunch("rules").stderr, /no Hunch memory/);
  assert.match(g.hunch("status").stdout, /ARMED +no signed blocking rule yet/);
});

test("a check with nothing staged points at the work that is not staged", (t) => {
  const f = folder(t);
  mkdirSync(join(f.dir, ".hunch"));
  writeFileSync(join(f.dir, ".hunch", "config.json"), "{}\n");
  writeFileSync(join(f.dir, "a.js"), "1\n");
  f.git("add", "-A"); f.git("commit", "-qm", "a");
  assert.match(f.hunch("check").stdout, /No changed files to check/);
  writeFileSync(join(f.dir, "a.js"), "2\n");
  assert.match(f.hunch("check").stdout, /Nothing is staged\. `hunch check --working`/);
});

test("a time span that is none is refused, not read as an empty history", (t) => {
  const r = folder(t).hunch("backfill", "--since", "banana");
  assert.equal(r.status, 1);
  assert.match(r.stderr + r.stdout, /--since takes a time span like 90d or a date .*got "banana"/);
});

test("the workflow for GitHub tells a project on another host what to run there", (t) => {
  const f = folder(t);
  f.git("remote", "add", "origin", "git@gitlab.example.com:shop/shop.git");
  const r = f.hunch("ci");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /gitlab\.example\.com, which does not run GitHub workflows[\s\S]*check --base origin\/main --strict/);
  assert.match(r.stdout, /`hunch-guard`/, "the name GitHub shows for the check");
});
