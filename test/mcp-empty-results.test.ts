import { cleanupDir } from "./fixtures.js";
/**
 * Never return a blank observation (Lecture-15 lesson from SWE-agent: an empty tool
 * result is itself read as a signal, and the agent guesses at its meaning). Every
 * hunch_* tool answers "nothing matched" with a sentence that names what it searched.
 * Exercised through the REAL MCP handlers via an in-memory transport on an EMPTY repo.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer, explicitEmpty } from "../src/mcp/server.js";
import { formatStructure } from "../src/core/format.js";

async function emptyRepo(t: { after: (f: () => void | Promise<void>) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-empty-results-"));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"), { recursive: true });
  const prev = process.env.HUNCH_WORKSPACE_REFRESH;
  process.env.HUNCH_WORKSPACE_REFRESH = "0";
  const server = buildServer(root);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(serverT), client.connect(clientT)]);
  t.after(async () => {
    await client.close().catch(() => {});
    if (prev === undefined) delete process.env.HUNCH_WORKSPACE_REFRESH; else process.env.HUNCH_WORKSPACE_REFRESH = prev;
    try { cleanupDir(root); } catch { /* temp dir */ }
  });
  return async (name: string, args: Record<string, unknown>) => {
    const res = await client.callTool({ name, arguments: args });
    return (res.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
  };
}

test("read tools on an empty graph answer with an explicit sentence naming what was searched", async (t) => {
  const call = await emptyRepo(t);
  const cases: Array<[string, Record<string, unknown>, RegExp]> = [
    ["hunch_query", { query: "retry" }, /No matches for "retry"/],
    ["hunch_check_constraints", { scope: "src/foo.ts" }, /No constraints in scope "src\/foo\.ts"/],
    ["hunch_bug_lineage", { symptom_or_symbol: "timeout" }, /No matching bugs for "timeout"/],
    ["hunch_get_dependents", { symbol: "nope" }, /Nothing depends on "nope"/],
    ["hunch_timeline", { target: "src/foo.ts" }, /No decision history for "src\/foo\.ts"/],
    ["hunch_current_decision", { topic: "retry.policy" }, /No current decision for topic "retry\.policy"/],
    ["hunch_findings", { scope: "src/foo.ts" }, /No live findings for "src\/foo\.ts"/],
    ["hunch_why", { target: "src/foo.ts" }, /No recorded decisions\/bugs\/constraints yet/],
    ["hunch_structure", {}, /Nothing indexed yet/],
    ["hunch_now", {}, /no decisions recorded yet/],
    ["hunch_workspaces", { branch: "no-such-branch" }, /No worktrees match \(branch "no-such-branch"\)/],
    ["hunch_workspaces", { view: "branches", machine: "nobody" }, /No branches match \(machine "nobody"\)/],
  ];
  for (const [name, args, expected] of cases) {
    const text = await call(name, args);
    assert.ok(text.trim().length > 0, `${name} returned a blank result`);
    assert.match(text, expected, `${name}: ${text.slice(0, 200)}`);
  }
});

test("explicitEmpty replaces a blank text result with a sentence naming the tool and its input", () => {
  const blank = explicitEmpty("hunch_x", { target: "src/a.ts", cwd: "/tmp/x" }, { content: [{ type: "text", text: "  \n" }], structuredContent: { rows: [] } });
  assert.equal(blank.content[0]!.text, `hunch_x found nothing for target="src/a.ts" — no results.`);
  assert.deepEqual(blank.structuredContent, { rows: [] }, "structured output is untouched");
  const none = explicitEmpty("hunch_y", {}, { content: [] as Array<{ type: string; text: string }> });
  assert.equal(none.content[0]!.text, "hunch_y found nothing — no results.");
  const real = { content: [{ type: "text", text: "something" }] };
  assert.equal(explicitEmpty("hunch_z", {}, real), real, "a non-blank result is returned as-is");
});

test("formatStructure: an empty repo map says so instead of printing a bare header", () => {
  const text = formatStructure({ kind: "repo", components: [], dirs: [] });
  assert.match(text, /Nothing indexed yet/);
  assert.doesNotMatch(text, /## Directories/);
});
