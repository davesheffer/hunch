/** The commit that sets Hunch up is nobody's decision, whatever else of the setup it carries. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import { tidyUp } from "./fixtures.js";

const LAUNCHER = ".claude/hunch-hook-launch.cjs";

async function captured(t: { after: (f: () => void) => void }, files: Record<string, string>): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "hunch-setup-"));
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" });
  const put = (file: string, text: string): void => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  git("init", "-q", "-b", "main");
  put("package.json", '{"name":"shop"}\n');
  git("add", "-A"); git("commit", "-qm", "Start");
  for (const [file, text] of Object.entries(files)) put(file, text);
  git("add", "-A"); git("commit", "-qm", "feat: set up Hunch");
  const store = new HunchStore(hunchPaths(root));
  tidyUp(t, root, store);
  store.json.ensureDirs();
  return (await syncCommit(store, root, "HEAD", { localOnly: true })).status;
}

test("a setup commit that adds Hunch as a package makes no decision", async (t) => {
  assert.equal(await captured(t, { [LAUNCHER]: "// launcher\n", "package.json": '{"name":"shop","devDependencies":{"@davesheffer/hunch":"^2.2.0"}}\n' }), "skipped");
});

test("a setup commit that brings the project's assistant docs and settings along makes no decision", async (t) => {
  assert.equal(await captured(t, { [LAUNCHER]: "// launcher\n", "CLAUDE.md": "# Shop\n\nRun the tests.\n", ".claude/settings.json": '{"env":{"CI":"1"}}\n' }), "skipped");
});

test("real work in the setup commit, and assistant docs without a setup, still count", async (t) => {
  assert.equal(await captured(t, { [LAUNCHER]: "// launcher\n", "src/a.js": "export const a = 1;\n" }), "written");
  assert.equal(await captured(t, { [LAUNCHER]: "// launcher\n", "package.json": '{"name":"shop","dependencies":{"left":"1"}}\n' }), "written");
  assert.equal(await captured(t, { "CLAUDE.md": "# Shop\n\nNever edit dist.\n" }), "written");
});
