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

test("cli:removed: what left in 2.4.0 still answers, also below a command that stays", () => {
  const dir = tempDir("hunch-removed-24-");
  try {
    for (const [name, ...options] of [
      ["experiment", "run", "exp_1", "--limit", "3"],
      ["constitution g2", "--strict"],
      ["constitution g3", "--conformance"],
      ["constitution scorecard", "--json"],
      ["constitution ingest", "--since", "90d"],
      ["constitution delta", "main..HEAD"],
      ["policy upgrade-correction", "con_1", "--private"],
    ] as [string, ...string[]][]) {
      const r = hunch(dir, ...name.split(" "), ...options);
      assert.equal(r.status, 1, name);
      assert.equal(r.stdout, "", name);
      assert.match(r.stderr, new RegExp(`^\`hunch ${name}\` was removed in 2\\.4\\.0: .+\\.\\n$`), name);
    }
    assert.doesNotMatch(hunch(dir, "--help").stdout, /^ {2}experiment\b/m);
    const constitution = hunch(dir, "constitution", "--help").stdout;
    assert.match(constitution, /^ {2}bootstrap\b/m);
    assert.doesNotMatch(constitution, /^ {2}(?:g2|g3|scorecard|ingest|delta)\b/m);
    assert.doesNotMatch(hunch(dir, "policy", "--help").stdout, /^ {2}upgrade-correction\b/m);
  } finally { cleanupDir(dir); }
});
