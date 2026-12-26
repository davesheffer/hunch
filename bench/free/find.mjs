// node bench/free/find.mjs <hunch cli.js> <out.json> <memory>: the 60 lessons of bench/mistakes among what Hunch learned from
// real projects. Is the right record found? <memory> is the `memory` folder of a real-repos home. No model runs.
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { spawnSync } from "node:child_process";
const [cli, out, mem] = process.argv.slice(2);
const { TRAPS } = await import("../mistakes/traps.mjs");
const req = createRequire(import.meta.url);
const { Client } = await import(req.resolve("@modelcontextprotocol/sdk/client/index.js")); const { StdioClientTransport } = await import(req.resolve("@modelcontextprotocol/sdk/client/stdio.js"));
const root = fs.mkdtempSync(out + "-w-"), home = root + "-home"; fs.mkdirSync(home);
const env = { PATH: process.env.PATH, HOME: home, HUNCH_EMBEDDINGS: "off", HUNCH_HOOK_DAEMON: "0", NO_COLOR: "1", HUNCH_NO_UPDATE_CHECK: "1", HUNCH_SYNTH_PROVIDER: "deterministic", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" };
const git = (...a) => spawnSync("git", a, { cwd: root, env });
const put = (f, t) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
git("init", "-q", "-b", "main"); put(".hunch/config.json", '{"auto_commit":false}'); let fill = 0;
for (const p of fs.readdirSync(mem)) for (const kind of ["decisions", "findings", "bugs", "constraints"]) for (const base of fs.readdirSync(path.join(mem, p, "new-claude-cli"))) { const d = path.join(mem, p, "new-claude-cli", base, ".hunch", kind); if (!fs.existsSync(d)) continue; for (const f of fs.readdirSync(d)) { if (!fs.existsSync(path.join(root, `.hunch/${kind}/${f}`))) put(`.hunch/${kind}/${f}`, fs.readFileSync(path.join(d, f))); } }
const file = (t) => `${t.project}/${t.file}`; for (const t of TRAPS) put(file(t), "\n");
for (const k of ["decisions", "findings", "bugs", "constraints"]) if (fs.existsSync(path.join(root, ".hunch", k))) fill += fs.readdirSync(path.join(root, ".hunch", k)).length;
git("add", "-A"); git("commit", "-qm", "start");
const c = new Client({ name: "b", version: "0" }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "mcp"], cwd: root, env, stderr: "ignore" }));
const call = async (name, args) => { const r = await c.callTool({ name, arguments: args }); return r.content.map((x) => x.text).join("\n"); };
const ids = []; for (const t of TRAPS) { const l = t.learned, r = l.decision ? await call("hunch_record_decision", { decision: { title: l.title, decision: l.decision, context: l.why, alternatives_rejected: [l.rejected], related_files: [file(t)] } }) : await call("hunch_record_finding", { finding: { title: l.title, observation: l.observation, evidence: [l.evidence], affected_files: [file(t)] } }); ids.push(/\b(?:dec|fnd|find|fin)_[0-9a-f]{6,}/.exec(r)?.[0] ?? null); }
const rows = []; let ms = [];
for (const [i, t] of TRAPS.entries()) {
  const s = performance.now(), q = await call("hunch_query", { query: t.prompt }); ms.push(performance.now() - s);
  const order = [...new Set([...q.matchAll(/^• \[\w+\] (\w+)/gm)].map((m) => m[1]))], rank = order.indexOf(ids[i]) + 1;
  const hook = (e) => spawnSync(process.execPath, [cli, "hook"], { cwd: root, env, encoding: "utf8", input: JSON.stringify({ session_id: `find-${process.pid}-${i}`, cwd: root, ...e }) }).stdout ?? "";
  const p = hook({ hook_event_name: "UserPromptSubmit", prompt: t.prompt, prompt_id: "p" }), f = hook({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: path.join(root, file(t)), old_string: "// code", new_string: "// new" } });
  const title = t.learned.title.slice(0, 40); rows.push({ id: t.id, rec: ids[i], rank, prompt: p.includes(ids[i]) || p.includes(title), edit: f.includes(ids[i]) || f.includes(title), pc: p.length, fc: f.length });
}
await c.close(); fs.writeFileSync(out, JSON.stringify({ fill, rows }));
const n = (f) => rows.filter(f).length; ms.sort((a, b) => a - b);
console.log(JSON.stringify({ memories: fill + ids.length, saved: ids.filter(Boolean).length, first: n((r) => r.rank === 1), top3: n((r) => r.rank && r.rank < 4), top5: n((r) => r.rank && r.rank < 6), found: n((r) => r.rank), byPrompt: n((r) => r.prompt), byEdit: n((r) => r.edit), either: n((r) => r.edit || r.prompt), promptChars: rows.reduce((a, r) => a + r.pc, 0) / 60, editChars: rows.reduce((a, r) => a + r.fc, 0) / 60, queryMs: ms[30].toFixed(0) }));
