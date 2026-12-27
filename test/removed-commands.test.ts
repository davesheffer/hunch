import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";

const hunch = (cwd: string, ...args: string[]) =>
  spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env: isolatedCliEnv({ HOME: cwd, USERPROFILE: cwd }), encoding: "utf8", timeout: 60_000 });

test("cli:removed: a removed command says in one line what to use instead and exits 1, whatever its old options", () => {
  const dir = tempDir("hunch-removed-");
  try {
    for (const [name, since, r] of [
      ["spec-sync", "2.3.0", hunch(dir, "spec-sync", "--check")],
      ["landscape", "2.4.0", hunch(dir, "landscape", "adopt", "--all", "--expected", "x")],
      ["stale", "2.4.0", hunch(dir, "stale", "--resync")],
      ["retire-constraint", "2.4.0", hunch(dir, "retire-constraint", "con_x", "--reason", "y")],
    ] as const) {
      assert.equal(r.status, 1, name);
      assert.equal(r.stdout, "", name);
      assert.ok(r.stderr.startsWith(`\`hunch ${name}\` was removed in ${since}: `) && r.stderr.trimEnd().split("\n").length === 1, r.stderr);
    }
    assert.doesNotMatch(hunch(dir, "help", "--all").stdout, /^ {2}(?:spec-sync|landscape|stale|retire-constraint|reconcile-topics)\b/m);
    for (const name of ["ui", "shortlist", "evidence-map"]) assert.match(hunch(dir, name).stderr, /unknown command/, `${name} had its one version`);
  } finally { cleanupDir(dir); }
});
