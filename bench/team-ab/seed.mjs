// What Dana's assistant saves, through the MCP tools an assistant uses. The only file that knows their names.
import { spawn } from "node:child_process";

/** One MCP session in a clone: `use` gets a function that calls a tool and the list of tools. */
export async function mcpSession(command, cwd, env, use) {
  const child = spawn(process.execPath, command, { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let buffer = "", id = 0;
  child.stdout.on("data", (d) => {
    buffer += d;
    for (let i; (i = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(i + 1)) { const m = JSON.parse(buffer.slice(0, i)); waiting.get(m.id)?.(m); }
  });
  const ask = (method, params) => new Promise((done, fail) => {
    const n = ++id, timer = setTimeout(() => fail(new Error(`${method} timed out`)), 90_000);
    waiting.set(n, (m) => { clearTimeout(timer); done(m); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
  });
  try {
    await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "team-ab", version: "1" } });
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const { tools } = (await ask("tools/list", {})).result;
    const call = async (name, args) => {
      const m = await ask("tools/call", { name, arguments: args });
      return { failed: Boolean(m.error || m.result?.isError), text: m.error?.message ?? m.result.content.map((c) => c.text ?? "").join("\n") };
    };
    return await use(call, tools);
  } finally {
    child.kill();
    await new Promise((done) => { if (child.exitCode !== null || child.signalCode) done(); else child.once("close", done); });
  }
}

/** Save what a case says Dana left behind. */
export async function saveCase(call, c) {
  const files = [c.file], replies = [];
  const save = async (what, name, args) => replies.push({ case: c.id, what, ...await call(name, args) });
  if (c.thinking) await save("thinking", "hunch_record_finding", { thinking: { ...c.thinking, files, ...(c.kind === "private" ? { private: true } : {}) } });
  if (c.finding) await save("finding", "hunch_record_finding", { finding: { ...c.finding, affected_files: files } });
  if (c.decision) await save("decision", "hunch_record_decision", { decision: { ...c.decision, status: "accepted", related_files: files, ...(c.thinking ? { settles: c.thinking.question } : {}) } });
  return replies;
}
