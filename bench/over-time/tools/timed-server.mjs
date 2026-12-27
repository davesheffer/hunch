// Stands in front of Hunch's server, passes everything on unchanged, and notes the hooks that Claude Code sends there
// instead of starting a command: how long each took and what it told the assistant, in the same log as timed-hook.mjs.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
const [log, ...command] = process.argv.slice(2), asked = new Map();
// After "--" stands a program of its own, such as npx; otherwise a script for this Node.
const [program, ...rest] = command[0] === "--" ? command.slice(1) : [process.execPath, ...command];
const server = spawn(program, rest, { stdio: ["pipe", "pipe", "inherit"] });
const lines = (stream, each) => { let text = ""; stream.setEncoding("utf8"); stream.on("data", (d) => { text += d; for (let i; (i = text.indexOf("\n")) >= 0; text = text.slice(i + 1)) try { each(JSON.parse(text.slice(0, i))); } catch { /* not a message */ } }); };
lines(process.stdin, (m) => { if (m.method === "tools/call" && m.params?.name === "hunch_hook") asked.set(m.id, performance.now()); });
lines(server.stdout, (m) => {
  if (m.method || !asked.has(m.id)) return;
  const ms = Math.round(performance.now() - asked.get(m.id)), out = m.result?.content?.[0]?.text ?? "";
  asked.delete(m.id);
  let text = out;
  try { const j = JSON.parse(out), h = j.hookSpecificOutput ?? {}; text = [h.additionalContext, h.permissionDecisionReason, j.reason].filter(Boolean).join("\n"); } catch { /* as it is */ }
  appendFileSync(log, `${JSON.stringify({ ms, text, server: true })}\n`);
});
process.stdin.pipe(server.stdin);
server.stdout.pipe(process.stdout);
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => { process.exitCode = code ?? 1; process.stdin.destroy(); });
