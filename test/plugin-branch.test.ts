import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { tidyUp } from "./fixtures.js";

test("plugin branch: one commit per version, nothing twice, never back to an older one", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hunch-plugin-branch-")); tidyUp(t, dir);
  const there = join(dir, "there.git"), built = join(dir, "built");
  const git = (...a: string[]) => { const r = spawnSync("git", ["-C", there, ...a], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  mkdirSync(there); git("init", "-q", "--bare", "-b", "main");
  const make = (version: string, file: string) => { rmSync(built, { recursive: true, force: true }); // rmSync-ok: each version is built in an empty folder
    mkdirSync(join(built, ".claude-plugin"), { recursive: true }); writeFileSync(join(built, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "hunch-global", version, description: "d", author: { name: "a" } })); writeFileSync(join(built, file), version); };
  const publish = (to = there) => spawnSync(process.execPath, [resolve("tooling/plugin-branch.mjs"), built, to], { encoding: "utf8" });
  const log = () => git("log", "--format=%s", "plugin").split("\n"), files = () => git("ls-tree", "-r", "--name-only", "plugin").split("\n");

  make("2.9.0", "old.cjs"); assert.match(publish().stdout, /plugin has 2\.9\.0 now/);
  assert.deepEqual(files(), [".claude-plugin/marketplace.json", ".claude-plugin/plugin.json", "old.cjs"]);
  const market = JSON.parse(git("show", "plugin:.claude-plugin/marketplace.json"));
  assert.equal(market.plugins[0].name, "hunch-global"); assert.equal(market.plugins[0].source, "./");
  assert.notEqual(market.name, JSON.parse(readFileSync(".claude-plugin/marketplace.json", "utf8")).name, "a person can have both");
  assert.match(publish().stdout, /already has 2\.9\.0/); assert.deepEqual(log(), ["Hunch 2.9.0"]);

  make("2.10.0", "new.cjs"); assert.equal(publish().status, 0);
  assert.deepEqual(log(), ["Hunch 2.10.0", "Hunch 2.9.0"]); assert.ok(!files().includes("old.cjs"), "what is gone from the plugin is gone from the branch");
  make("2.9.0", "old.cjs"); assert.match(publish().stdout, /already has 2\.10\.0, which is newer/);
  make("2.11.0-beta.1", "beta.cjs"); assert.match(publish().stdout, /not a finished release/);
  assert.deepEqual(log(), ["Hunch 2.10.0", "Hunch 2.9.0"]);
  assert.equal(publish(join(dir, "nowhere")).status, 0, "a beta doesn't even look"); make("2.11.0", "x.cjs"); assert.equal(publish(join(dir, "nowhere")).status, 1);
});
