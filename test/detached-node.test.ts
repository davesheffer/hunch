import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { detachedNodeArgs } from "../src/core/detachedNode.js";

test("a background worker starts directly, and on Windows through a host that hides its console", (t) => {
  const dir = tempDir("hunch-detached-node-");
  t.after(() => cleanupDir(dir));
  const worker = join(dir, "worker.mjs"), out = join(dir, "out.json");
  writeFileSync(worker, `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(out)}, JSON.stringify({ args: process.argv.slice(2), flags: process.execArgv, cwd: process.cwd() }));\n`);
  const args = ["--enable-source-maps", worker, "team-refresh", "a b"];
  assert.deepEqual(detachedNodeArgs(args, "linux"), args);
  const hosted = detachedNodeArgs(args, "win32");
  assert.match(hosted[1]!, /windowsHide: true/);
  // The host is plain Node, so it does its work on every system.
  assert.equal(spawnSync(process.execPath, hosted, { cwd: dir, stdio: "ignore" }).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), { args: ["team-refresh", "a b"], flags: ["--enable-source-maps"], cwd: dir });
});
