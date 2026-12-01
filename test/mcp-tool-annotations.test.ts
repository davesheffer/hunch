import { test } from "node:test";
import assert from "node:assert/strict";
import { MCP_WRITE_TOOLS, mcpToolAnnotations, withToolAnnotations } from "../src/mcp/server.js";

// Security remediation: MCP clients gate tool calls on annotations, and
// read-only mode relies on MCP_WRITE_TOOLS being the complete write set.

test("read tools are annotated read-only, idempotent, closed-world", () => {
  for (const name of ["hunch_query", "hunch_why", "hunch_context", "hunch_report", "nuryel_read"]) {
    const a = mcpToolAnnotations(name);
    assert.equal(a.readOnlyHint, true, name);
    assert.equal(a.idempotentHint, true, name);
    assert.equal(a.openWorldHint, false, name);
  }
});

test("every known write tool is annotated as a write", () => {
  for (const name of ["hunch_capture_decision", "hunch_record_decision", "hunch_record_correction",
    "hunch_record_finding", "hunch_review_imported_adr", "hunch_policy_upgrade_correction",
    "hunch_challenge", "nuryel_write", "nuryel_capture", "nuryel_capture_batch", "nuryel_subscribe"]) {
    assert.ok(MCP_WRITE_TOOLS.has(name), `${name} must be in MCP_WRITE_TOOLS`);
    assert.equal(mcpToolAnnotations(name).readOnlyHint, false, name);
    assert.equal(mcpToolAnnotations(name).destructiveHint, false, name);
  }
});

test("withToolAnnotations fills missing annotations and preserves explicit ones", () => {
  const filled = withToolAnnotations("hunch_query", { title: "t" }) as { annotations?: unknown };
  assert.deepEqual(filled.annotations, mcpToolAnnotations("hunch_query"));
  const explicit = { title: "t", annotations: { readOnlyHint: false } };
  assert.equal(withToolAnnotations("hunch_query", explicit), explicit);
});
