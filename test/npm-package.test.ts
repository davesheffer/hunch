import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepOutOfNpm, npmMemoryLine, stripNpmignore } from "../src/integrations/npmPackage.js";
import { applyUninstall, planUninstall } from "../src/integrations/uninstall.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

function project(pkg: object, npmignore?: string): { root: string; read: () => string } {
  const root = tempDir("hunch-npm-");
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  if (npmignore !== undefined) writeFileSync(join(root, ".npmignore"), npmignore);
  return { root, read: () => readFileSync(join(root, ".npmignore"), "utf8") };
}
const PUBLIC = { name: "x", version: "1.0.0" };

test("only a package that would carry the memory is told so", () => {
  for (const [pkg, npmignore, warned] of [
    [PUBLIC, undefined, true],
    [PUBLIC, "test/\n", true],
    [{ ...PUBLIC, private: true }, undefined, false],
    [{ ...PUBLIC, files: ["dist"] }, undefined, false],
    [{ name: "x" }, undefined, false],
    [PUBLIC, ".hunch/\n", false],
    [PUBLIC, "*\n!dist/**\n", false],
  ] as const) {
    const p = project(pkg, npmignore);
    try { assert.equal(npmMemoryLine(p.root) !== null, warned, JSON.stringify([pkg, npmignore])); } finally { cleanupDir(p.root); }
  }
});

test("an .npmignore that is there gets the memory once, and uninstall takes it out again", () => {
  const p = project(PUBLIC, "test/\r\nnotes.md");
  try {
    assert.equal(keepOutOfNpm(p.root), true);
    assert.match(p.read(), /^test\/\r\nnotes\.md\r\n# >>> hunch.*\r\n\.hunch\/\r\n/);
    assert.equal(npmMemoryLine(p.root), null);
    const once = p.read();
    assert.equal(keepOutOfNpm(p.root), false);
    assert.equal(p.read(), once);
    assert.equal(stripNpmignore(once), "test/\r\nnotes.md\r\n");
    mkdirSync(join(p.root, ".hunch"));
    applyUninstall(planUninstall(p.root, { purge: true }));
    assert.equal(p.read(), "test/\r\nnotes.md\r\n");
  } finally { cleanupDir(p.root); }
});

test("init says it, and never makes an .npmignore", { timeout: 100_000 }, () => {
  const p = project(PUBLIC);
  try {
    const env = isolatedCliEnv({ HOME: p.root, USERPROFILE: p.root, HUNCH_SYNTH_PROVIDER: "deterministic" });
    spawnSync("git", ["init", "-q"], { cwd: p.root, env });
    const r = spawnSync(process.execPath, hunchCliArgs("init", "--no-index", "--no-providers"), { cwd: p.root, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /`npm publish` would put this project's memory/);
    assert.equal(existsSync(join(p.root, ".npmignore")), false);
  } finally { cleanupDir(p.root); }
});
