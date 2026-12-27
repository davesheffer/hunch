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
    for (const [name, r] of [
      ["ui", hunch(dir, "ui", "--port", "0", "--no-open")],
      ["shortlist", hunch(dir, "shortlist", "sessions", "expire", "--limit", "3", "--json")],
      ["evidence-map", hunch(dir, "evidence-map", "receipt.json", "--json")],
    ] as const) {
      assert.equal(r.status, 1, name);
      assert.equal(r.stdout, "", name);
      assert.match(r.stderr, new RegExp(`^\`hunch ${name}\` was removed in 2\\.2\\.0: use .+\\.\\n$`), name);
    }
    assert.doesNotMatch(hunch(dir, "--help").stdout, /^ {2}(?:ui|shortlist|evidence-map)\b/m);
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
