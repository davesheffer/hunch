import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { tsxLoaderUrl } from "./helpers.js";

const cli = resolve("src/cli/index.ts");

/** Run one PostToolUse for `toolName` in a fresh repo with a private TMPDIR; report whether a shell baseline was written. */
function baselineWritten(t: { after: (f: () => void) => void }, toolName: string): boolean {
  const root = mkdtempSync(join(tmpdir(), "hunch-mcp-baseline-"));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  writeFileSync(join(root, "dirty.txt"), "x\n");
  const tmp = join(root, ".tmp");
  mkdirSync(tmp, { recursive: true });
  execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", "claude"], {
    cwd: root, env: { ...process.env, HUNCH_PIPELINE: "0", TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    input: JSON.stringify({ hook_event_name: "PostToolUse", cwd: root, session_id: "session-mcp", tool_name: toolName, tool_input: {} }), encoding: "utf8",
  });
  const dir = join(tmp, "hunch-hookcache");
  return existsSync(dir) && readdirSync(dir).some((f) => /^shell-.*\.json$/.test(f));
}

test("a non-Hunch mcp__ tool still refreshes the shell baseline", (t) => {
  assert.equal(baselineWritten(t, "mcp__filesystem__read_text_file"), true);
});

test("Hunch's own MCP tool does not refresh the shell baseline", (t) => {
  assert.equal(baselineWritten(t, "mcp__hunch__hunch_why"), false);
});
