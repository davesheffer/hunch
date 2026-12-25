#!/usr/bin/env node
// Runs a hook command as Claude Code would and notes how long it took and what it told the assistant.
// Usage: timed-hook.mjs <log file> <command>
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const [log, command] = process.argv.slice(2);
const input = readFileSync(0, "utf8");
const net = process.env.TEAM_AB_NET_LOG;
const calls = () => (net && existsSync(net) ? readFileSync(net, "utf8").split("\n").filter(Boolean).length : 0);
const before = calls(), start = performance.now();
const r = spawnSync(command, { shell: true, input, encoding: "utf8" });
const ms = Math.round(performance.now() - start);
process.stdout.write(r.stdout ?? "");
process.stderr.write(r.stderr ?? "");
/** What the assistant reads: not the JSON around it, nor a message that only the person sees. */
function told(out) {
  if (!out.trim()) return "";
  try {
    const o = JSON.parse(out), h = o.hookSpecificOutput ?? {};
    return [h.additionalContext, h.permissionDecisionReason, o.reason].filter(Boolean).join("\n");
  } catch { return out; }
}
let event = {};
try { event = JSON.parse(input); } catch { /* noted without a name */ }
const text = told(r.stdout ?? "") + (r.status === 2 ? r.stderr ?? "" : "");
appendFileSync(log, `${JSON.stringify({ event: event.hook_event_name, tool: event.tool_name, ms, chars: text.length, net: calls() - before, text })}\n`);
process.exitCode = r.status ?? 1;
