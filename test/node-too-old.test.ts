import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

/** Hunch run by a Node that calls itself 20.18.0. */
function fixture() {
  const dir = tempDir("hunch-old-node-"), project = join(dir, "work", "shop"), old = join(dir, "old.cjs");
  mkdirSync(join(project, ".hunch"), { recursive: true }); mkdirSync(join(project, ".git"));
  writeFileSync(join(project, ".hunch", "config.json"), "{}");
  writeFileSync(old, "Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '20.18.0' } });");
  const run = (args: string[], cwd: string, event: object) => {
    const r = spawnSync(process.execPath, args, { cwd, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, HUNCH_GATE_LOG: "", NODE_OPTIONS: `--require "${old.replace(/\\/g, "/")}"` }, input: JSON.stringify({ session_id: "s", cwd, ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  return { dir, project, run };
}
const start = { hook_event_name: "SessionStart", source: "startup" }, edit = { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "a.js" } };
const says = (out: string) => assert.match(JSON.parse(out).systemMessage, /needs Node 22\.13 or newer, and this is Node 20\.18\.0/);

test("a project's own hook says once that Node is too old, and lets every edit through", () => {
  const f = fixture();
  try {
    const hook = (event: object, ...more: string[]) => f.run(hunchCliArgs("hook", ...more), f.project, event);
    says(hook(start));
    says(hook(start, "--provider", "codex"));
    for (const out of [hook(edit), hook({ ...start, source: "compact" }), hook({ hook_event_name: "UserPromptSubmit", prompt: "x" }), hook(start, "--provider", "cursor")]) assert.equal(out, "");
  } finally { cleanupDir(f.dir); }
});

test("the plugin says it only where there is memory, and leaves it to a project with its own hooks", () => {
  const f = fixture();
  try {
    const gate = (cwd: string, event: object) => f.run([resolve("plugin-global/gate.cjs"), "hook"], cwd, event);
    says(gate(f.project, start));
    says(gate(join(f.dir, "work"), start));
    assert.equal(gate(f.dir, start), "");
    assert.equal(gate(f.project, edit), "");
    mkdirSync(join(f.project, ".claude"));
    writeFileSync(join(f.project, ".claude", "settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "npx hunch hook" }] }] } }));
    assert.equal(gate(f.project, start), "");
  } finally { cleanupDir(f.dir); }
});
