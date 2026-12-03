import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DecisionSchema } from "../src/core/types.js";
import { loadTaskSelection } from "../src/core/hookcache.js";
import { readTranscriptFacts } from "../src/core/inferredApplications.js";
import { listReportTasks } from "../src/core/taskReport.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { tsxLoaderUrl } from "./helpers.js";

const cli = resolve("src/cli/index.ts");
const PROMPT = "Make the webhook retry backoff exponential with jitter";

function fixture(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "hunch-known-gaps-"));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.json.put("decisions", DecisionSchema.parse({ id: "dec_webhook", title: "Webhook retry uses exponential backoff", status: "accepted", decision: "Retry with backoff and jitter.", provenance: { source: "human_confirmed", confidence: 0.9, evidence: [] }, date: "2026-09-01", related_files: ["src/w.ts"] }));
  store.reindex(); store.close();
  return root;
}
function hook(root: string, session: string, prompt: string) {
  const tmp = join(root, ".tmp");
  mkdirSync(tmp, { recursive: true });
  execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", "claude"], {
    cwd: root, env: { ...process.env, HUNCH_PIPELINE: "0", HUNCH_TASK_SELECTION: "", TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    input: JSON.stringify({ hook_event_name: "UserPromptSubmit", cwd: root, session_id: session, prompt_id: `p-${session}`, prompt }), encoding: "utf8",
  });
  // The cache lives under the redirected temp dir; point this process at it for loadTaskSelection.
  process.env.TMPDIR = process.env.TMP = process.env.TEMP = tmp;
}
function withTmp(t: { after: (f: () => void) => void }) {
  const saved = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
}
function newTask(root: string, before: Set<string>) {
  const ids = listReportTasks(root).map(x => x.task_id).filter(i => !before.has(i));
  assert.equal(ids.length, 1);
  return ids[0]!;
}

test("relay prompt in a new task inherits the single recent same-root selection", t => {
  withTmp(t);
  const root = fixture(t);
  hook(root, "s-one", PROMPT);
  const first = listReportTasks(root).map(x => x.task_id);
  assert.equal(first.length, 1);
  const earlier = loadTaskSelection(first[0]);
  assert.ok(earlier && earlier.qualifying.includes("dec_webhook"));
  hook(root, "s-two", "relay:abcdef123456");
  const fresh = newTask(root, new Set(first));
  assert.deepEqual(loadTaskSelection(fresh)?.qualifying, earlier.qualifying);
});

test("a relay prompt with two recent same-root candidates inherits nothing", t => {
  withTmp(t);
  const root = fixture(t);
  hook(root, "s-one", PROMPT);
  hook(root, "s-three", PROMPT);
  const first = listReportTasks(root).map(x => x.task_id);
  assert.equal(first.length, 2);
  hook(root, "s-two", "relay:abcdef123456");
  const fresh = newTask(root, new Set(first));
  assert.equal(loadTaskSelection(fresh), null);
});

const useLine = (id: string, file: string) => JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), message: { content: [{ type: "tool_use", id, name: "Edit", input: { file_path: file } }] } });
const resLine = (id: string) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: false }] } });

test("subagent transcript over 2MB contributes only its last 2MB", t => {
  const root = mkdtempSync(join(tmpdir(), "hunch-known-gaps-tr-"));
  t.after(() => cleanupDir(root));
  const parent = join(root, "t.jsonl");
  writeFileSync(parent, "");
  mkdirSync(join(root, "t", "subagents"), { recursive: true });
  const pad = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "x".repeat(1000) }] } });
  const padding = Array.from({ length: 2500 }, () => pad).join("\n");
  const body = [useLine("a", join(root, "src", "start.ts")), resLine("a"), padding, useLine("b", join(root, "src", "end.ts")), resLine("b")].join("\n");
  assert.ok(body.length > 2 * 1024 * 1024);
  writeFileSync(join(root, "t", "subagents", "agent-1.jsonl"), body);
  const paths = readTranscriptFacts(root, parent).edits.map(e => e.path);
  assert.ok(!paths.includes("src/start.ts"));
  assert.ok(paths.includes("src/end.ts"));
});

test("a garbage line without tool markers is skipped and later lines still count", t => {
  const root = mkdtempSync(join(tmpdir(), "hunch-known-gaps-gb-"));
  t.after(() => cleanupDir(root));
  const parent = join(root, "t.jsonl");
  writeFileSync(parent, ["{{ not json at all", useLine("c", join(root, "src", "a.ts")), "more garbage ]]", resLine("c")].join("\n"));
  const paths = readTranscriptFacts(root, parent).edits.map(e => e.path);
  assert.deepEqual(paths, ["src/a.ts"]);
});
