/** Reading a repository nobody set up leaves nothing behind; a write still works, from the same server. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/mcp/server.js";
import { cleanupDir, tempDir } from "./fixtures.js";

test("a read creates no folders in a repository that was not set up", async (t) => {
  const root = tempDir("hunch-unset-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/go.ts"), "export function go() { return 1; }\n");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "one");
  const server = buildServer(root);
  const client = new Client({ name: "unset", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  t.after(async () => { await client.close(); await server.close(); cleanupDir(root); });
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const r = await client.callTool({ name, arguments: args }) as { content: Array<{ text?: string }> };
    return r.content.map((c) => c.text ?? "").join("\n");
  };
  const reads: Array<[string, Record<string, unknown>]> = [
    ["hunch_context", { target: "src/go.ts", title: "Look around" }], ["hunch_context", { target: "why is go slow" }],
    ["hunch_query", { query: "go" }], ["hunch_why", { target: "src/go.ts" }], ["hunch_why", { target: "x", view: "current" }],
    ["hunch_why", { target: "go", view: "bugs" }], ["hunch_check_constraints", { scope: "src/go.ts" }],
    ["hunch_blast_radius", { target: "src/go.ts" }], ["hunch_structure", {}], ["hunch_now", {}], ["hunch_findings", {}],
    ["hunch_escalations", {}], ["hunch_workspaces", {}], ["hunch_merge_verdict", {}], ["hunch_report", {}], ["hunch_capture_decision", {}],
  ];
  for (const [name, args] of reads) {
    await call(name, args);
    assert.deepEqual(readdirSync(root).sort(), [".git", "src"], `${name} left something behind`);
  }
  assert.equal(git("status", "--short"), "");

  assert.match(await call("hunch_record_decision", { decision: { title: "Go returns one", decision: "Keep it at one", topic: "go" } }), /Recorded decision/);
  assert.ok(existsSync(join(root, ".hunch", "hunch.sqlite")), "the index moves to disk with the first record");
  assert.match(await call("hunch_query", { query: "keep one" }), /Go returns one/);
});
