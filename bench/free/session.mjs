// node bench/free/session.mjs <project> <file in it> <hunch cli.js> [<another cli.js>…] [--rounds 5]: what a person waits for in one short
// session, hook by hook, starting cold as on a new day. Works on a copy of a project where `hunch init` ran. No model runs.
// `server:<cli.js>` sends the hooks that Claude Code gives to Hunch's running server there, as it does (src/integrations/serverHooks.ts).
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process";
const args = process.argv.slice(2), at = args.indexOf("--rounds"), N = at < 0 ? 5 : Number(args.splice(at, 2)[1]), [root, file, ...clis] = args;
const f = path.join(root, file), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const bash = (command) => ({ tool_name: "Bash", tool_input: { command } }), edit = { tool_name: "Edit", tool_input: { file_path: f, old_string: "a", new_string: "b" } };
/** The pauses are the assistant thinking: short ones, so that nothing gets time it would not have. */
const STEPS = [["start", { hook_event_name: "SessionStart", source: "startup" }, 300],
  ["message", { hook_event_name: "UserPromptSubmit", prompt: `Change ${file} so that it also handles an empty value, and add a test.`, prompt_id: "p" }, 2000],
  ["before reading", { hook_event_name: "PreToolUse", ...bash(`cat ${file}`) }, 50], ["after reading", { hook_event_name: "PostToolUse", ...bash(`cat ${file}`), tool_response: { stdout: "x" } }, 2000],
  ["before the edit", { hook_event_name: "PreToolUse", ...edit }, 20], ["after the edit", { hook_event_name: "PostToolUse", ...edit, tool_response: {} }, 1500],
  ["before the test", { hook_event_name: "PreToolUse", ...bash("npm test") }, 200], ["after the test", { hook_event_name: "PostToolUse", ...bash("npm test"), tool_response: { stdout: "ok" } }, 1000],
  ["stop", { hook_event_name: "Stop" }, 0]];
const run = (cli, env, input) => new Promise((ok) => { const s = performance.now(), c = spawn(process.execPath, [cli, "hook"], { cwd: root, env, stdio: ["pipe", "pipe", "ignore"] }); let n = 0; c.stdout.on("data", (d) => (n += d.length)); c.on("close", () => ok({ ms: performance.now() - s, n })); c.stdin.end(JSON.stringify(input)); });
/** The project's server, started before the session as the host does. */
async function serve(cli, env) {
  const c = spawn(process.execPath, [cli, "mcp"], { cwd: root, env, stdio: ["pipe", "pipe", "ignore"] }), waiting = new Map(); let text = "", id = 0;
  c.stdout.on("data", (d) => { text += d; for (let i; (i = text.indexOf("\n")) >= 0; text = text.slice(i + 1)) { const m = JSON.parse(text.slice(0, i)); waiting.get(m.id)?.(m); } });
  const ask = (method, params) => new Promise((ok) => { waiting.set(++id, ok); c.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1.354" } }); c.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  return { stop: () => c.stdin.end(), hook: async (e) => { const s = performance.now(), m = await ask("tools/call", { name: "hunch_hook", arguments: Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])) }); const t = m.result.content[0].text; return { ms: performance.now() - s, n: t === "{}" ? 0 : t.length }; } };
}
const moved = (e) => /^PostToolUse/.test(e.hook_event_name) || (e.hook_event_name === "PreToolUse" && e.tool_name === "Bash");
const got = clis.map(() => STEPS.map(() => ({ ms: [], n: 0 })));
for (let i = 0; i < N; i++) for (const [k, name] of clis.entries()) {
  const cli = name.replace(/^server:/, "");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hunch-session-")), env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, TEMP: home, TMP: home, NODE_COMPILE_CACHE: path.join(os.tmpdir(), `hunch-session-code-${k}`), HUNCH_EMBEDDINGS: "off", HUNCH_NO_UPDATE_CHECK: "1", HUNCH_SYNTH_PROVIDER: "deterministic", CI: "", ...(process.env.DAEMON ? { HUNCH_HOOK_DAEMON: process.env.DAEMON } : {}) };
  const server = cli === name ? null : await serve(cli, env);
  for (const [j, [, event, pause]] of STEPS.entries()) { const e = { session_id: `se-${process.pid}-${k}-${i}`, cwd: root, ...event }, r = await (server && moved(event) ? server.hook(e) : run(cli, env, e)); got[k][j].ms.push(r.ms); got[k][j].n = r.n; await wait(pause); }
  server?.stop();
}
console.table(Object.fromEntries([...STEPS.map(([name], j) => [name, Object.fromEntries(clis.flatMap((_, k) => [[`${k + 1} ms`, Math.round(med(got[k][j].ms))], [`${k + 1} chars`, got[k][j].n]]))]),
  ["whole session", Object.fromEntries(clis.map((_, k) => [`${k + 1} ms`, Math.round(med(Array.from({ length: N }, (_, i) => got[k].reduce((a, s) => a + s.ms[i], 0))))]))]]));
