import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/mcp/server.js";
import { MCP_RARE_TOOLS, MCP_TOOL_GROUPS, parseToolsetSpec, resolveMcpToolset, rootStoresState } from "../src/mcp/toolset.js";
import { importHld, writeDraft } from "../src/core/hld.js";
import { tempStore } from "./helpers.js";

const SPECIALIST = [...MCP_TOOL_GROUPS.nuryel, ...MCP_TOOL_GROUPS.policy, ...MCP_TOOL_GROUPS.analysis];

async function toolNames(root: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const saved = process.env.HUNCH_MCP_TOOLS;
  if (env.HUNCH_MCP_TOOLS === undefined) delete process.env.HUNCH_MCP_TOOLS; else process.env.HUNCH_MCP_TOOLS = env.HUNCH_MCP_TOOLS;
  try {
    const server = buildServer(root);
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "toolset-test", version: "1" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try { return (await client.listTools()).tools.map(t => t.name).sort(); } finally { await client.close(); await server.close(); }
  } finally {
    if (saved === undefined) delete process.env.HUNCH_MCP_TOOLS; else process.env.HUNCH_MCP_TOOLS = saved;
  }
}

test("spec grammar: all, core, and extra groups on top of core; unknown words are ignored", () => {
  assert.deepEqual(parseToolsetSpec("all")?.sort(), ["analysis", "nuryel", "policy"]);
  assert.deepEqual(parseToolsetSpec("core"), []);
  assert.deepEqual(parseToolsetSpec("core, nuryel"), ["nuryel"]);
  assert.deepEqual(parseToolsetSpec("Nuryel,bogus"), ["nuryel"]);
  assert.equal(parseToolsetSpec("  "), null);
});

test("an ordinary repository gets the everyday tools only; the specialist groups are not registered", async () => {
  const { root, cleanup } = tempStore();
  try {
    const set = resolveMcpToolset(root, { env: {} });
    assert.deepEqual(set.groups, []);
    assert.equal(set.source, "default");
    assert.deepEqual(set.hidden.sort(), [...SPECIALIST].sort());
    const names = await toolNames(root, {});
    for (const tool of SPECIALIST) assert.ok(!names.includes(tool), `${tool} must not be listed by default`);
    for (const tool of ["hunch_context", "hunch_task", "hunch_why", "hunch_check_constraints", "hunch_record_decision", "hunch_merge_verdict"]) assert.ok(names.includes(tool), tool);
    assert.deepEqual(names, [
      "hunch_blast_radius", "hunch_capture_decision", "hunch_challenge", "hunch_check_constraints", "hunch_compare", "hunch_context",
      "hunch_escalations", "hunch_findings", "hunch_merge_verdict", "hunch_query", "hunch_record_correction", "hunch_record_decision",
      "hunch_record_finding", "hunch_runbook", "hunch_signoff", "hunch_structure", "hunch_task", "hunch_why", "hunch_workspaces",
    ]);
    for (const tool of Object.keys(MCP_RARE_TOOLS)) assert.ok(!names.includes(tool), `${tool} is seldom needed: callable, not listed`);
  } finally { cleanup(); }
});

test("a root that stores nuryel state records is a state partition and exposes the nuryel tools by default", async () => {
  const { root, cleanup } = tempStore();
  try {
    assert.equal(rootStoresState(root), false);
    mkdirSync(join(root, ".hunch", "receipts"), { recursive: true });
    writeFileSync(join(root, ".hunch", "receipts", "rcp_x.json"), "{}");
    assert.equal(rootStoresState(root), true);
    const set = resolveMcpToolset(root, { env: {} });
    assert.deepEqual(set.groups, ["nuryel"]);
    const names = await toolNames(root, {});
    for (const tool of MCP_TOOL_GROUPS.nuryel) assert.ok(names.includes(tool), tool);
    for (const tool of MCP_TOOL_GROUPS.analysis) assert.ok(!names.includes(tool), `${tool} stays hidden`);
  } finally { cleanup(); }
});

test("a pinned root (hunch mcp --root) serves the nuryel tools even before its first state record", () => {
  const { root, cleanup } = tempStore();
  try {
    assert.deepEqual(resolveMcpToolset(root, { env: {}, pinned: true }).groups, ["nuryel"]);
    assert.deepEqual(resolveMcpToolset(root, { env: { HUNCH_MCP_TOOLS: "core" }, pinned: true }).groups, [], "an explicit spec still wins");
  } finally { cleanup(); }
});

test("a repo with policy evidence exposes the policy group by default but not analysis; an explicit env spec still wins", async () => {
  const { root, cleanup } = tempStore();
  try {
    const set = resolveMcpToolset(root, { env: {}, hasPolicies: true });
    assert.ok(set.groups.includes("policy"), "policy group enabled by policy evidence");
    assert.ok(!set.groups.includes("analysis"), "analysis stays opt-in only");
    const env = resolveMcpToolset(root, { env: { HUNCH_MCP_TOOLS: "core" }, hasPolicies: true });
    assert.deepEqual(env.groups, [], "an explicit env spec still wins over policy evidence");
    const names = await toolNames(root, {});
    for (const tool of MCP_TOOL_GROUPS.analysis) assert.ok(!names.includes(tool), `${tool} stays hidden without opt-in`);
  } finally { cleanup(); }
});

test("HUNCH_MCP_TOOLS=all and .hunch/config.json mcp_tools expose specialist groups; env wins over config", async () => {
  const { root, cleanup } = tempStore();
  try {
    assert.deepEqual(resolveMcpToolset(root, { env: {}, configSpec: "core,policy" }).groups, ["policy"]);
    assert.equal(resolveMcpToolset(root, { env: {}, configSpec: "all" }).source, "config");
    const env = resolveMcpToolset(root, { env: { HUNCH_MCP_TOOLS: "core" }, configSpec: "all" });
    assert.deepEqual(env.groups, []);
    assert.equal(env.source, "env");
    const names = await toolNames(root, { HUNCH_MCP_TOOLS: "all" });
    for (const tool of SPECIALIST) assert.ok(names.includes(tool), tool);
    writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: "advisory", mcp_tools: "core,nuryel" }));
    const fromConfig = await toolNames(root, {});
    for (const tool of MCP_TOOL_GROUPS.nuryel) assert.ok(fromConfig.includes(tool), tool);
    for (const tool of MCP_TOOL_GROUPS.analysis) assert.ok(!fromConfig.includes(tool), tool);
  } finally { cleanup(); }
});

test("a setting that still names the removed constitution-experiments group starts the server without it", async () => {
  const { root, cleanup } = tempStore();
  try {
    const everyday = await toolNames(root, {});
    assert.deepEqual(await toolNames(root, { HUNCH_MCP_TOOLS: "core,constitution-experiments" }), everyday);
    writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: "advisory", mcp_tools: "core,constitution-experiments,nuryel" }));
    const names = await toolNames(root, {});
    for (const tool of MCP_TOOL_GROUPS.nuryel) assert.ok(names.includes(tool), `the other groups still count: ${tool}`);
    assert.equal(names.length, everyday.length + MCP_TOOL_GROUPS.nuryel.length);
  } finally { cleanup(); }
});

test("the everyday list stays small: under 3,500 tokens at 4 characters each", async () => {
  const { root, cleanup } = tempStore();
  try {
    const server = buildServer(root);
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "toolset-size-test", version: "1" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const size = JSON.stringify((await client.listTools()).tools).length / 4;
      assert.ok(size < 3_500, `the list is ${size} tokens; every session pays for it`);
      const now = await client.callTool({ name: "hunch_now", arguments: {} });
      assert.ok(!now.isError, "a tool left out of the list still answers");
    } finally { await client.close(); await server.close(); }
  } finally { cleanup(); }
});

test("the design tool is listed while an imported design waits for the user", async () => {
  const { root, cleanup } = tempStore();
  try {
    assert.ok(!(await toolNames(root, {})).includes("hunch_hld"));
    writeFileSync(join(root, "design.md"), "# Shop\n\n```mermaid\nflowchart LR\n  api[API] --> db[(Orders)]\n```\n");
    writeDraft(root, importHld(root, "design.md", []).draft);
    assert.ok((await toolNames(root, {})).includes("hunch_hld"));
  } finally { cleanup(); }
});
