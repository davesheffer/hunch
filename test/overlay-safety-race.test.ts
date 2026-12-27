/** Several sessions write one shared memory at once: a file that another one just renamed away is no danger. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { safeOverlayTree } from "../src/core/overlaySafety.js";
import { tempDir, tidyUp } from "./fixtures.js";

test("a memory folder stays trusted while another process writes to it", async (t) => {
  const root = tempDir("hunch-overlay-race-"), dir = join(root, ".hunch", "decisions");
  tidyUp(t, root);
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 40; i++) writeFileSync(join(dir, `dec_${i}.json`), "{}");
  const writer = spawn(process.execPath, ["-e", `const fs = require("fs"), dir = ${JSON.stringify(dir)};
    process.stdout.write("on"); for (let i = 0; ; i++) { const tmp = dir + "/a" + i + ".tmp"; fs.writeFileSync(tmp, "{}"); try { fs.renameSync(tmp, dir + "/dec_1.json"); } catch {} }`], { stdio: ["ignore", "pipe", "ignore"] });
  const over = new Promise((done) => writer.once("exit", done));
  try {
    await new Promise((on) => writer.stdout.once("data", on));
    let refused = 0;
    for (const end = Date.now() + 1500; Date.now() < end;) if (!safeOverlayTree(root)) refused++;
    assert.equal(refused, 0);
  } finally { writer.kill("SIGKILL"); await over; }
  assert.equal(safeOverlayTree(root), true);
});

test("a link in the memory folder is still refused", { skip: process.platform === "win32" }, (t) => {
  const root = tempDir("hunch-overlay-link-");
  tidyUp(t, root);
  mkdirSync(join(root, ".hunch"));
  symlinkSync("/nowhere", join(root, ".hunch", "gone.json"));
  assert.equal(safeOverlayTree(root), false);
});
