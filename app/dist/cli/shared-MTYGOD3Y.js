import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  InMemoryTransport
} from "./shared-EW5DJKKS.js";
import {
  buildServer
} from "./shared-ZDKFSXDN.js";
import "./shared-P362IDR3.js";
import "./shared-BTTUSK7J.js";
import {
  HOOK_REMINDER,
  taskInstruction
} from "./shared-4BJHXNAL.js";
import {
  PIPELINE_LOOP,
  loopEnabled
} from "./shared-6XVOCPIY.js";
import {
  renderHunchSectionAs,
  resolveGroundingVariant
} from "./shared-ZVNXO426.js";
import "./shared-QJGMFMZI.js";
import "./shared-IKR3W7DK.js";
import "./shared-M3QR2L42.js";
import {
  Client
} from "./shared-F6NUTQ3F.js";
import "./shared-A2ZL7MKI.js";
import "./shared-XNM56ZO4.js";
import "./shared-FBRS2TFL.js";
import {
  HunchStore
} from "./shared-VK7N3OJX.js";
import {
  withoutReceipts
} from "./shared-RWKPHUUC.js";
import {
  hunchPaths
} from "./shared-HPYIBHL7.js";
import "./shared-7S3CYONF.js";
import "./shared-F3OPMODP.js";
import "./shared-ZY6BTVKY.js";
import "./shared-KU7R27CX.js";
import "./shared-EL72JZ4B.js";
import "./shared-WKMBDISR.js";

// src/core/footprint.ts
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
var CONTEXT_BUDGET = 1500;
var estTokens = (chars) => Math.ceil(chars / 4);
var surface = (id, chars, detail) => ({ id, chars, est_tokens: estTokens(chars), ...detail ? { detail } : {} });
var jsonChars = (v) => v === void 0 ? 0 : JSON.stringify(v).length;
function hostVisible(id, result) {
  const content = jsonChars(result.content), structured = jsonChars(result.structuredContent);
  return surface(id, Math.max(content, structured), { content_chars: content, structured_chars: structured });
}
async function measureTaskLifecycle() {
  const dir = mkdtempSync(join(tmpdir(), "hunch-footprint-"));
  try {
    try {
      execFileSync("git", ["init", "-q", dir], { stdio: "ignore" });
    } catch {
    }
    const store = new HunchStore(hunchPaths(dir));
    try {
      store.json.ensureDirs();
      writeFileSync(join(dir, ".hunch", "local.json"), JSON.stringify({ taskRecords: false, autoCommit: false }));
      store.json.put("constraints", {
        id: "con_footprint_sample",
        type: "architecture",
        statement: "Tool results stay machine-readable.",
        scope: ["src/sample.ts"],
        severity: "blocking",
        enforcement: "advisory_v1",
        match: null,
        forbids: null,
        rationale: "Orchestrators must not parse prose.",
        source_decision: null,
        violations: [],
        status: "active",
        valid_from: "2026-01-01T00:00:00.000Z",
        valid_to: null,
        provenance: { source: "human_confirmed", confidence: 1, evidence: [] }
      });
      store.reindexIfMoved();
    } finally {
      store.close();
    }
    const server = buildServer(dir);
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "hunch-footprint", version: "1" });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const start = await client.callTool({ name: "hunch_task", arguments: { action: "start", title: "Assistant task" } });
      const taskId = start.structuredContent?.task?.task_id;
      if (start.isError || !taskId) throw new Error("hunch_task start failed");
      await client.callTool({ name: "hunch_context", arguments: { target: "src/sample.ts", task_id: taskId } });
      const finish = await client.callTool({ name: "hunch_task", arguments: { action: "finish", task_id: taskId } });
      if (finish.isError) throw new Error("hunch_task finish failed");
      return [hostVisible("mcp.hunch_task.start", start), hostVisible("mcp.hunch_task.finish", finish)];
    } finally {
      await client.close();
      await server.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
var UNMEASURED = [
  "hook.session.orientation \u2014 SessionStart text is built inline in the `hook` command action (src/cli/index.ts) from live session state",
  "hook.pre_edit.grounding \u2014 PreToolUse grounding is built per edited file and event"
];
function busiestFile(store) {
  const counts = /* @__PURE__ */ new Map();
  for (const d of store.advisoryRecs("decisions")) {
    for (const f of new Set(d.related_files)) if (!f.includes("*")) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "src";
}
async function measureFootprint(root, opts = {}) {
  const surfaces = [];
  let target = opts.target;
  if (!target) {
    const store2 = new HunchStore(hunchPaths(root));
    try {
      target = busiestFile(store2);
    } finally {
      store2.close();
    }
  }
  const server = buildServer(root);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "hunch-footprint", version: "1" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const tools = (await client.listTools()).tools;
    let outputChars = 0, inputChars = 0, descriptionChars = 0, largest = 0;
    for (const t of tools) {
      outputChars += jsonChars(t.outputSchema);
      inputChars += jsonChars(t.inputSchema);
      descriptionChars += (t.description ?? "").length;
      largest = Math.max(largest, jsonChars(t));
    }
    surfaces.push(surface("mcp.tools_list", jsonChars(tools), {
      output_schema_chars: outputChars,
      input_schema_chars: inputChars,
      description_chars: descriptionChars,
      tools: tools.length,
      largest_tool_chars: largest
    }));
    const core = tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
    surfaces.push(surface("mcp.tools_list.core", jsonChars(core)));
    const result = await withoutReceipts(() => client.callTool({ name: "hunch_context", arguments: { target, budget_tokens: CONTEXT_BUDGET } }));
    const contentChars = jsonChars(result.content);
    const structuredChars = jsonChars(result.structuredContent);
    const chars = Math.max(contentChars, structuredChars);
    surfaces.push(surface("mcp.hunch_context", chars, {
      content_chars: contentChars,
      structured_chars: structuredChars,
      budget_tokens: CONTEXT_BUDGET,
      // est_tokens / budget, ×100 as an integer percentage.
      budget_ratio_pct: Math.round(estTokens(chars) / CONTEXT_BUDGET * 100)
    }));
  } finally {
    await client.close();
    await server.close();
  }
  surfaces.push(...await measureTaskLifecycle());
  const store = new HunchStore(hunchPaths(root));
  try {
    const claudeMd = join(root, "CLAUDE.md");
    const existing = existsSync(claudeMd) ? readFileSync(claudeMd, "utf8") : void 0;
    const variant = resolveGroundingVariant(existing, root);
    surfaces.push(surface("grounding.block", renderHunchSectionAs(store, root, variant).length, { lean: variant === "lean" ? 1 : 0 }));
  } finally {
    store.close();
  }
  if (loopEnabled(root)) surfaces.push(surface("hook.session.pipeline_loop", PIPELINE_LOOP.length));
  surfaces.push(surface("hook.prompt.reminder", HOOK_REMINDER.length));
  const sampleTask = { task_id: "htask_" + "0".repeat(24), title: "Assistant task" };
  const sampleCwd = JSON.stringify("/home/user/repo");
  const sampleLauncher = () => ({ shell: "node /home/user/repo/node_modules/@davesheffer/hunch/dist/cli/index.js" });
  surfaces.push(surface("hook.prompt.task_instruction", taskInstruction(sampleTask, sampleCwd, "claude", sampleLauncher).length));
  surfaces.push(surface("hook.prompt.task_instruction.compact", taskInstruction(sampleTask, sampleCwd, "claude", sampleLauncher, "compact").length));
  return { schema: "hunch.footprint/1", estimate: "chars/4", surfaces, unmeasured: [...UNMEASURED] };
}
export {
  measureFootprint
};
