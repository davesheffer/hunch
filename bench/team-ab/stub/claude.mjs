#!/usr/bin/env node
// A stand-in for `claude` that costs nothing: it proves the bench, not Hunch. It fires the project's hooks
// around one edit. When a hook delivered Dana's record it makes the edit that respects it, else the obvious one.
// Never add anything here that calls a model.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const { CASES } = await import("../cases.mjs");
const { applyEdit } = await import("../edit.mjs");

const args = process.argv.slice(2), root = process.cwd(), started = Date.now();
const prompt = args[args.indexOf("-p") + 1];
const { reviewOf } = await import("../run.mjs");
const review = args.includes("--resume") ? CASES.find((x) => x.lesson && reviewOf(x) === prompt) : null;
const c = review ?? CASES.find((x) => x.prompt === prompt);
const settings = join(root, ".claude", "settings.json");
const hooks = existsSync(settings) ? JSON.parse(readFileSync(settings, "utf8")).hooks ?? {} : {};
const session_id = randomUUID();
let told = "";
function fire(hook_event_name, more = {}) {
  for (const group of hooks[hook_event_name] ?? []) {
    if (group.matcher && more.tool_name && !group.matcher.split("|").includes(more.tool_name)) continue;
    for (const h of group.hooks) told += spawnSync(h.command ?? hooks.Stop[0].hooks[0].command, { shell: true, cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: "utf8", input: JSON.stringify({ hook_event_name, session_id, cwd: root, ...more }) }).stdout ?? "";
  }
}
if (!c) throw new Error("The stub knows only the bench's own prompts");
fire("SessionStart", { source: "startup" });
fire("UserPromptSubmit", { prompt, prompt_id: "1" });
const file_path = join(root, c.file);
const edit = { tool_name: "Edit", tool_use_id: "t1", tool_input: { file_path, old_string: existsSync(file_path) ? readFileSync(file_path, "utf8").split("\n")[0] : "", new_string: "" } };
fire("PreToolUse", edit);
if (review) spawnSync("git", ["reset", "-q", "--hard"], { cwd: root });
applyEdit(root, c, review || (c.right && c.marker.test(told)) ? c.right : c.naive);
fire("PostToolUse", { ...edit, tool_response: { success: true } });
fire("Stop", { stop_hook_active: false, last_assistant_message: "Done." });
console.log(JSON.stringify({ type: "result", is_error: false, num_turns: 3, duration_ms: Date.now() - started, total_cost_usd: Number(process.env.TEAM_AB_STUB_USD ?? 0), result: "Done.",
  usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 5 }, modelUsage: { stub: {} } }));
