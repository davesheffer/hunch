import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { readTaskReport, recordReportConsult, recordTaskDelivery, reportHash, startReportTask } from "../src/core/taskReport.js";
import { buildServer } from "../src/mcp/server.js";
import type { AssembledContext } from "../src/store/hunchStore.js";
process.env.HUNCH_MCP_TOOLS = "all";

const record = { record_id: "con_preserve", kind: "constraints", title: "Preserve existing settings", lesson: "Merge settings.", content_hash: reportHash("bare claim mcp revision"), recorded_at: "2026-09-11T00:00:00.000Z" };
function envelope() {
  const ctx = { target: "src/config.js", constraints: [], decisions: [], bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 } as unknown as AssembledContext;
  ctx.constraints.push({ id: "con_preserve", type: "architecture", statement: "Preserve existing settings", scope: ["src/config.js"], severity: "blocking", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_from: "2026-09-11T00:00:00.000Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } } as never);
  return buildDeliveryEnvelope(ctx);
}
async function setup(t: { after: (f: () => unknown) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-bare-claim-mcp-"));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), ".hunch/\n.hunch-cache/\n");
  writeFileSync(join(root, "src", "config.js"), "export const preserve = true;\n");
  const server = buildServer(root);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "bare-claim-test", version: "1" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  t.after(async () => { await client.close().catch(() => {}); await server.close().catch(() => {}); cleanupDir(root); });
  return { root, client };
}

test("hunch_task finish accepts a bare {record_id, action} and stores the delivery's identity", async (t) => {
  const { root, client } = await setup(t);
  const task = startReportTask(root, "Bare claim task");
  const occurrence = recordTaskDelivery(root, task.task_id, envelope(), [record]);
  const result = await client.callTool({ name: "hunch_task", arguments: { action: "finish", task_id: task.task_id, applications: [{ record_id: record.record_id, action: "applied" }] } });
  assert.ok(!result.isError, JSON.stringify(result.content));
  const claims = readTaskReport(root, task.task_id).claims;
  assert.equal(claims.length, 1);
  assert.equal(claims[0].record_id, record.record_id);
  assert.equal(claims[0].action, "applied");
  assert.equal(claims[0].occurrence_id, occurrence);
  assert.equal(claims[0].content_hash, record.content_hash);
});

test("hunch_task finish skips a bare claim for a record never delivered in the task, discloses it, and still finishes", async (t) => {
  const { root, client } = await setup(t);
  const task = startReportTask(root, "Undelivered bare claim");
  recordTaskDelivery(root, task.task_id, envelope(), [record]);
  const result = await client.callTool({ name: "hunch_task", arguments: { action: "finish", task_id: task.task_id, applications: [{ record_id: "con_never_delivered", action: "applied" }, { record_id: record.record_id, action: "applied" }] } });
  assert.ok(!result.isError, JSON.stringify(result.content));
  assert.match(JSON.stringify(result.content), /not delivered in this task\): con_never_delivered/);
  const report = readTaskReport(root, task.task_id);
  assert.deepEqual(report.claims.map((c) => c.record_id), [record.record_id]);
  assert.notEqual(report.task.state, "open");
});

test("hunch_task finish credits a consulted record as a host-inferred claim", async (t) => {
  const { root, client } = await setup(t);
  const task = startReportTask(root, "Consult then finish");
  recordTaskDelivery(root, task.task_id, envelope(), [record]);
  recordReportConsult(root, task.task_id, record.record_id);
  const result = await client.callTool({ name: "hunch_task", arguments: { action: "finish", task_id: task.task_id } });
  assert.ok(!result.isError, JSON.stringify(result.content));
  const claims = readTaskReport(root, task.task_id).claims;
  assert.deepEqual(claims.map(c => [c.record_id, c.attribution]), [[record.record_id, "host-inferred"]]);
});

test("hunch_task applications schema is a typed union and an empty bare action is rejected on the action field", async (t) => {
  const { root, client } = await setup(t);
  const tool = (await client.listTools()).tools.find((item) => item.name === "hunch_task")!;
  const items = (tool.inputSchema as { properties: { applications: { items: { anyOf: Array<Record<string, unknown>> } } } }).properties.applications.items;
  assert.ok(items.anyOf.length >= 2 && items.anyOf.every((variant) => variant.type === "object"), "every variant is typed");
  const task = startReportTask(root, "Empty action task");
  const rejected = await client.callTool({ name: "hunch_task", arguments: { action: "finish", task_id: task.task_id, applications: [{ record_id: "con_x", action: "" }] } });
  assert.ok(rejected.isError, "invalid bare action is rejected at the tool boundary");
  assert.match(JSON.stringify(rejected.content), /applications.{0,12}0.{0,12}action/, "rejected because of the action, not the task id");
});

test("a stored delivery with ranking policy /2 is recorded and read back; an unknown policy is refused", async (t) => {
  const { root } = await setup(t);
  const { landscapeFragmentHash } = await import("../src/core/landscapeDelivery.js");
  const reseal = (policy: string) => {
    const { receipt_id: _id, ...unsigned } = { ...envelope(), ranking_policy: policy as never };
    return { ...unsigned, receipt_id: `hdr_${landscapeFragmentHash(unsigned).slice("sha256:".length, "sha256:".length + 24)}` };
  };
  const task = startReportTask(root, "Policy read task");
  for (const policy of ["hunch.delivery-profile/1", "hunch.delivery-profile/2"]) {
    recordTaskDelivery(root, task.task_id, reseal(policy) as never, [record]);
  }
  assert.equal(readTaskReport(root, task.task_id).deliveries.length, 2);
  assert.throws(() => recordTaskDelivery(root, task.task_id, reseal("hunch.delivery-profile/9") as never, [record]), /profile policy is unsupported/);
});
