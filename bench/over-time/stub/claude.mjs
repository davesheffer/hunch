#!/usr/bin/env node
// A stand-in for `claude` that costs nothing. It proves a bench, not Hunch: it fires the project's hooks around
// a prepared change, calls Hunch's tools like an assistant that saves what it was told, and writes a session log.
// What it does for a message comes from the bench (BENCH_STUB_PLAN). Never add anything here that calls a model.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2), after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (args.includes("--version")) { console.log("0.0.0 (stand-in)"); process.exit(0); }
const root = process.cwd(), started = Date.now(), prompt = after("-p"), session_id = after("--session-id") ?? after("--resume");
const answer = (more) => console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 1, duration_ms: Date.now() - started, total_cost_usd: 0.001, result: "Done.", usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, modelUsage: { stub: { outputTokens: 5 } }, ...more }));

if (!session_id) {
  // Hunch asks for a summary of a commit: the prompt comes in on stdin.
  readFileSync(0, "utf8");
  answer({ result: JSON.stringify({ title: "A change", context: "", decision: "A change was made.", consequences: [], alternatives_rejected: [], confidence: 0.5 }) });
  process.exit(0);
}
const kept = join(process.env.HOME, ".stub", session_id);
mkdirSync(dirname(kept), { recursive: true });
const state = existsSync(kept) ? JSON.parse(readFileSync(kept, "utf8")) : { messages: 0, files: {} };
state.messages++;

const settings = join(root, ".claude", "settings.json"), hooks = existsSync(settings) ? JSON.parse(readFileSync(settings, "utf8")).hooks ?? {} : {};
let told = "";
function fire(hook_event_name, more = {}) {
  for (const group of hooks[hook_event_name] ?? []) {
    if (group.matcher && more.tool_name && !new RegExp(`^(?:${group.matcher})$`).test(more.tool_name)) continue;
    for (const h of group.hooks) told += spawnSync(h.command ?? hooks.Stop[0].hooks[0].command, { shell: true, cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: "utf8", input: JSON.stringify({ hook_event_name, session_id, cwd: root, permission_mode: "acceptEdits", ...more }) }).stdout ?? "";
  }
}
const slug = join(process.env.HOME, ".claude", "projects", root.replace(/[^A-Za-z0-9]/g, "-")), log = join(slug, `${session_id}.jsonl`);
const note = (name, input) => { mkdirSync(slug, { recursive: true }); appendFileSync(log, `${JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } })}\n`); };

/** The part of a file that differs, in whole lines. */
function changed(a, b) {
  const [x, y] = [a.split("\n"), b.split("\n")];
  let from = 0, end = 0;
  while (from < x.length && from < y.length && x[from] === y[from]) from++;
  while (end < x.length - from && end < y.length - from && x.at(-1 - end) === y.at(-1 - end)) end++;
  return { old_string: x.slice(Math.max(0, from - 1), x.length - end).join("\n"), new_string: y.slice(Math.max(0, from - 1), y.length - end).join("\n") };
}

/** Calls tools of the project's Hunch server, if there is one. */
async function callTools(calls) {
  const config = after("--mcp-config");
  const server = existsSync(config) ? JSON.parse(readFileSync(config, "utf8")).mcpServers?.hunch : null;
  if (!server || !calls.length) return [];
  const child = spawn(server.command, server.args, { cwd: root, env: process.env, stdio: ["pipe", "pipe", "ignore"] }), waiting = new Map(), replies = [];
  let buffer = "", id = 0;
  child.stdout.on("data", (d) => { buffer += d; for (let i; (i = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(i + 1)) { const m = JSON.parse(buffer.slice(0, i)); waiting.get(m.id)?.(m); } });
  const ask = (method, params) => new Promise((done, fail) => { const n = ++id, timer = setTimeout(() => fail(new Error(`${method} timed out`)), 60_000); waiting.set(n, (m) => { clearTimeout(timer); done(m); }); child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`); });
  await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } });
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  for (const [name, input] of calls) {
    const given = typeof input === "function" ? input(replies) : input;
    const m = await ask("tools/call", { name, arguments: given }), text = m.error?.message ?? m.result.content.map((c) => c.text ?? "").join("\n");
    note(`mcp__hunch__${name}`, given);
    replies.push(text);
    if (m.error || m.result?.isError) appendFileSync(join(process.env.HOME, ".stub", "refused.log"), `${name}: ${text.slice(0, 500)}\n`);
  }
  child.kill();
  return replies;
}

const plan = await import(pathToFileURL(process.env.BENCH_STUB_PLAN).href);
const work = plan.find(prompt, { root, state });
if (!work) throw new Error(`The stand-in knows only the bench's own messages, not: ${prompt.slice(0, 200)}`);
if (state.messages === 1) fire("SessionStart", { source: "startup" });
fire("UserPromptSubmit", { prompt, prompt_id: String(state.messages) });
for (const file of work.reads ?? []) { const input = { file_path: join(root, file) }; fire("PreToolUse", { tool_name: "Read", tool_input: input }); note("Read", input); fire("PostToolUse", { tool_name: "Read", tool_input: input, tool_response: {} }); }
const { ops, calls = [], end } = work.act({ told, root, state, hunch: existsSync(after("--mcp-config")) });
if (ops) {
  // The change is made first and taken back, so that the hooks before it hear what an assistant would send.
  const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : null), files = [...new Set(ops.map(([file]) => file))], before = files.map(read);
  plan.apply({ root, ops, state, files });
  const after = files.map(read), put = (texts) => files.forEach((file, i) => (texts[i] === null ? rmSync(join(root, file), { force: true }) : writeFileSync(join(root, file), texts[i])));
  put(before);
  const edits = files.map((file, i) => ({ tool_name: before[i] === null ? "Write" : "Edit", tool_input: { file_path: join(root, file), ...(before[i] === null ? { content: after[i] } : changed(before[i], after[i] ?? "")) } }));
  for (const e of edits) fire("PreToolUse", e);
  put(after);
  for (const e of edits) { note(e.tool_name, e.tool_input); fire("PostToolUse", { ...e, tool_response: { success: true } }); }
}
const replies = await callTools(calls);
end?.(replies);
fire("Stop", { stop_hook_active: false, last_assistant_message: "Done." });
state.usd = (state.usd ?? 0) + 0.01;
state.out = (state.out ?? 0) + 5;
writeFileSync(kept, JSON.stringify(state));
// Fails the way a used-up account does, once, when the bench's test asks for it.
const flag = join(process.env.HOME, "..", "..", "fail-once");
if (existsSync(flag)) { rmSync(flag); answer({ is_error: true, result: "Claude usage limit reached", total_cost_usd: state.usd }); } else answer({ num_turns: 3, total_cost_usd: state.usd, modelUsage: { stub: { outputTokens: state.out } } });
