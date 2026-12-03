import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, utimesSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DecisionSchema } from "../src/core/types.js";
import { findRelaySelection, hookCacheDir, saveTaskSelection, taskSelectionPath } from "../src/core/hookcache.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";

function withCache(t: { after: (f: () => void) => void }) {
  const tmp = mkdtempSync(join(tmpdir(), "hunch-relay-sel-"));
  const saved = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
  process.env.TMPDIR = process.env.TMP = process.env.TEMP = tmp;
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    cleanupDir(tmp);
  });
}
const sel = (id: string, root?: string) => ({ task_id: id, qualifying: ["dec_a"], top: ["dec_a"], ...(root ? { root } : {}) });

test("relay inherit: exactly one same-root candidate is inherited", t => {
  withCache(t);
  saveTaskSelection(sel("t_one", "/repo/a"));
  assert.equal(findRelaySelection("/repo/a", "t_new", Date.now())?.task_id, "t_one");
});
test("relay inherit: two candidates are ambiguous", t => {
  withCache(t);
  saveTaskSelection(sel("t_one", "/repo/a"));
  saveTaskSelection(sel("t_two", "/repo/a"));
  assert.equal(findRelaySelection("/repo/a", "t_new"), null);
});
test("relay inherit: another root, own task id, and rootless files never match", t => {
  withCache(t);
  saveTaskSelection(sel("t_other", "/repo/b"));
  saveTaskSelection(sel("t_rootless"));
  saveTaskSelection(sel("t_self", "/repo/a"));
  assert.equal(findRelaySelection("/repo/a", "t_self"), null);
});
test("relay inherit: older than 2h is not inherited", t => {
  withCache(t);
  saveTaskSelection(sel("t_old", "/repo/a"));
  const old = new Date(Date.now() - 3 * 3600 * 1000);
  utimesSync(taskSelectionPath("t_old"), old, old);
  assert.equal(findRelaySelection("/repo/a", "t_new"), null);
});

// ---- SubagentStart ranking, end to end ----
const cli = resolve("src/cli/index.ts");
function fixture(t: { after: (f: () => void) => void }, withSelectable: boolean) {
  const root = mkdtempSync(join(tmpdir(), "hunch-subagent-rank-"));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  for (let i = 0; i < 9; i++) store.json.put("constraints", mkConstraint({ id: `con_blk_${i}`, statement: `Blocking invariant number ${i}`, scope: [`src/f${i}.ts`], severity: "blocking" }));
  store.json.put("constraints", mkConstraint({ id: "con_adv_webhook", statement: "Webhook retry backoff must use jitter", scope: ["src/w.ts"], severity: "advisory" }));
  if (withSelectable) store.json.put("decisions", DecisionSchema.parse({ id: "dec_webhook", title: "Webhook retry uses exponential backoff", status: "accepted", decision: "Retry with backoff and jitter.", provenance: { source: "human_confirmed", confidence: 0.9, evidence: [] }, date: "2026-09-01", related_files: ["src/w.ts"] }));
  store.reindex(); store.close();
  return root;
}
function hook(root: string, event: string, extra: Record<string, unknown>) {
  const tmp = join(root, ".tmp");
  mkdirSync(tmp, { recursive: true });
  const out = execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", "claude"], {
    cwd: root, env: { ...process.env, HUNCH_PIPELINE: "0", HUNCH_TASK_SELECTION: "", TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    input: JSON.stringify({ hook_event_name: event, cwd: root, session_id: "session-rank", prompt_id: "prompt-rank", ...extra }), encoding: "utf8",
  }).trim();
  return out ? JSON.parse(out).hookSpecificOutput.additionalContext as string : "";
}
const PROMPT = "Make the webhook retry backoff exponential with jitter";

test("SubagentStart: a selected low-severity constraint ranks inside the cap; no selection keeps severity order", t => {
  const root = fixture(t, true);
  const before = hook(root, "SubagentStart", { agent_id: "a1", agent_type: "worker" });
  assert.doesNotMatch(before, /Webhook retry backoff must use jitter/);
  hook(root, "UserPromptSubmit", { prompt: PROMPT });
  const after = hook(root, "SubagentStart", { agent_id: "a2", agent_type: "worker" });
  assert.match(after, /Webhook retry backoff must use jitter/);
  assert.equal(after.split("\n").filter((l) => l.startsWith("- [")).length, 8);
});
