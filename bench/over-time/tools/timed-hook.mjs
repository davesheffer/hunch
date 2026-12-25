// Runs one hook of Hunch as Claude Code would, and notes how long it took and what it told the assistant.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
const [log, ...command] = process.argv.slice(2), started = performance.now();
const r = spawnSync(process.execPath, command, { input: readFileSync(0), maxBuffer: 1 << 28 });
const ms = Math.round(performance.now() - started), out = String(r.stdout ?? "");
let text = out;
try { const j = JSON.parse(out), h = j.hookSpecificOutput ?? {}; text = [h.additionalContext, h.permissionDecisionReason, j.reason].filter(Boolean).join("\n"); } catch { /* plain text goes to the assistant as it is */ }
if (r.status === 2) text += r.stderr ?? "";
appendFileSync(log, `${JSON.stringify({ ms, text })}\n`);
process.stdout.write(out);
process.stderr.write(r.stderr ?? "");
process.exitCode = r.status ?? 1;
