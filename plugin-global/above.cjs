"use strict";
// Hunch's tools for a session started above its projects: each call names the project, and that project's own server answers it.
const { spawn } = require("child_process"), P = require("path");
/** Enough to ask and to save. The others are there when a session starts inside a project. */
const TOOLS = new Set(["hunch_why", "hunch_query", "hunch_record_decision", "hunch_record_correction", "hunch_record_finding", "hunch_signoff"]);

function lines(stream, each) {
  let left = "";
  stream.setEncoding("utf8").on("data", (c) => { left += c; const all = left.split("\n"); left = all.pop(); for (const l of all) { let m; try { m = JSON.parse(l); } catch { continue; } each(m); } });
}

/** In milliseconds: when the next project is asked too, and how long a project's Hunch may take to start, or all of them to list the tools. */
const WAIT = { next: 5000, start: 60_000 };

/** One Hunch server per project, started at the first call that needs it. */
function serverFor(app, dir, limit) {
  const child = spawn(process.execPath, [app, "mcp"], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const waiting = new Map(); let n = 0, over = false, why = "Hunch could not start in this project.";
  const end = () => { over = true; clearTimeout(late); for (const w of waiting.values()) w({ error: { code: -32603, message: "Hunch stopped answering in this project. Try once more." } }); waiting.clear(); };
  // One that hangs would hold up every call to it.
  const late = setTimeout(() => { why = "Hunch did not start in this project in time. Try once more."; end(); child.kill(); }, limit);
  child.on("error", end).on("close", end); child.stdin.on("error", () => {});
  lines(child.stdout, (m) => { if (m.method && m.id !== undefined) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } }) + "\n"); else { waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  const ask = (method, params) => new Promise((ok) => { if (over) return ok({ error: { code: -32603, message: why } }); const id = ++n; waiting.set(id, ok); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  const ready = ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "hunch-plugin", version: "1" } }).then(() => { clearTimeout(late); if (!over) child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); });
  return { ask: (method, params) => ready.then(() => ask(method, params)), stop: () => child.kill(), get over() { return over; } };
}

/** `read` finds the projects with memory. `inside`: the session is in one project, which may get its memory later. */
function above(app, read, inside, wait = WAIT) {
  let dirs = read(), byName, names; const running = new Map(), name = () => { byName = new Map(dirs.map((d) => [P.basename(d), d])); names = [...byName.keys()]; }; name();
  const at = (dir) => { if (!running.has(dir) || running.get(dir).over) running.set(dir, serverFor(app, dir, wait.start)); return running.get(dir); };
  /** Memory may be added, or taken out, while the session runs. */
  const look = () => { const now = read(); if (now.join() === dirs.join()) return false; dirs = now; name(); return true; };
  setInterval(() => { if (look()) process.stdout.write('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n'); }, 3000).unref();
  const send = (id, r) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...("error" in r ? { error: r.error } : { result: r.result }) }) + "\n");
  const project = (said) => { const s = String(said ?? "").trim(); if (byName.has(s)) return byName.get(s); const path = s && P.resolve(s); return path && dirs.find((d) => path === d || path.startsWith(d + P.sep)); };
  /** The tools are the same in every project, so the first list wins. One whose Hunch can't start, or takes long, doesn't
   * keep them from the others: the next is asked as well, and a slow one may still answer. */
  const list = () => new Promise((ok) => {
    let next = 0, open = 0, timer;
    const done = (r) => { clearTimeout(timer); clearTimeout(late); next = Infinity; ok(r); };
    const more = () => {
      clearTimeout(timer); if (next >= dirs.length) return;
      const d = dirs[next++]; open++; timer = setTimeout(more, wait.next);
      void at(d).ask("tools/list", {}).then((r) => { open--; if (!r.error) done(r); else if (next < dirs.length) more(); else if (!open) done(r); });
    };
    more();
    const late = setTimeout(() => done({ error: { code: -32603, message: "Hunch did not answer in time. Try once more." } }), wait.start);
  });
  async function answer(m) {
    if (m.method === "initialize") return { result: { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: { listChanged: true } }, serverInfo: { name: "hunch", version: "0" }, ...(names.length && !inside ? { instructions: `Memory of the projects in this folder: ${names.join(", ")}. Name the project in cwd. A file's rules and decisions arrive by themselves when you work on it; use these to ask why, and to save what the user decides.` } : {}) } };
    if (m.method === "ping") return { result: {} };
    if (m.method === "tools/list") {
      look(); if (!dirs.length) return { result: { tools: [] } };
      const r = await list(); if (r.error) return r;
      return { result: { tools: r.result.tools.filter((t) => TOOLS.has(t.name)).map((t) => (inside ? t : { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, cwd: { type: "string", enum: names, description: "the project" } }, required: [...new Set([...(t.inputSchema.required ?? []), "cwd"])] } })) } };
    }
    if (m.method === "tools/call") {
      const { cwd, ...rest } = m.params?.arguments ?? {}, dir = (look(), inside ? dirs[0] : project(cwd));
      if (!dirs.length) return { result: { isError: true, content: [{ type: "text", text: "No Hunch memory here yet." }] } };
      if (!TOOLS.has(m.params?.name) || !dir) return { result: { isError: true, content: [{ type: "text", text: `Invalid: name the project in cwd, one of: ${names.join(", ")}.` }] } };
      return at(dir).ask("tools/call", { name: m.params.name, arguments: rest });
    }
    return { error: { code: -32601, message: "Method not found" } };
  }
  lines(process.stdin, (m) => { if (m.id !== undefined && m.method) void answer(m).then((r) => send(m.id, r)); });
  const stop = () => { for (const s of running.values()) s.stop(); process.exit(0); };
  process.stdin.on("end", stop); process.on("SIGTERM", stop); process.on("SIGINT", stop);
}
module.exports = { above };
