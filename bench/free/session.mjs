// node bench/free/session.mjs <project> <file in it> <hunch cli.js> [<another cli.js>…] [--rounds 5]: what a person waits for in one short
// session, hook by hook, starting cold as on a new day. Works on a copy of a project where `hunch init` ran. No model runs.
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
const got = clis.map(() => STEPS.map(() => ({ ms: [], n: 0 })));
for (let i = 0; i < N; i++) for (const [k, cli] of clis.entries()) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hunch-session-")), env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, TEMP: home, TMP: home, NODE_COMPILE_CACHE: path.join(os.tmpdir(), `hunch-session-code-${k}`), HUNCH_EMBEDDINGS: "off", HUNCH_NO_UPDATE_CHECK: "1", HUNCH_SYNTH_PROVIDER: "deterministic", CI: "", ...(process.env.DAEMON ? { HUNCH_HOOK_DAEMON: process.env.DAEMON } : {}) };
  for (const [j, [, event, pause]] of STEPS.entries()) { const r = await run(cli, env, { session_id: `se-${process.pid}-${k}-${i}`, cwd: root, ...event }); got[k][j].ms.push(r.ms); got[k][j].n = r.n; await wait(pause); }
}
console.table(Object.fromEntries([...STEPS.map(([name], j) => [name, Object.fromEntries(clis.flatMap((_, k) => [[`${k + 1} ms`, Math.round(med(got[k][j].ms))], [`${k + 1} chars`, got[k][j].n]]))]),
  ["whole session", Object.fromEntries(clis.map((_, k) => [`${k + 1} ms`, Math.round(med(Array.from({ length: N }, (_, i) => got[k].reduce((a, s) => a + s.ms[i], 0))))]))]]));
