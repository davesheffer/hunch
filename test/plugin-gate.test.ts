import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cleanupDir } from "./helpers.js";
import { closeFirst, tidyUp } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

// The gate decides which project an event is about. A stand-in for Hunch says where it was run and with what.
const STUB = `import { basename } from "node:path"; const k = Symbol.for("hunch.hook.input"); let t = globalThis[k];
if (process.argv[2] === "mcp") { console.log("SERVER " + basename(process.cwd())); process.exit(0); }
if (t === undefined) { t = ""; for await (const c of process.stdin) t += c; }
const e = JSON.parse(t), here = basename(process.cwd());
if (e.deny === here) { console.error("no: " + here); process.exit(2); }
console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: e.hook_event_name, additionalContext: "from " + here } }));`;

function place(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "hunch-gate-"));
  tidyUp(t, dir);
  const plugin = join(dir, "plugin"), above = join(dir, "work"), tmp = join(dir, "tmp");
  mkdirSync(join(plugin, "app", "dist", "cli"), { recursive: true });
  mkdirSync(tmp);
  writeFileSync(join(plugin, "app", "package.json"), '{"type":"module","version":"2.3.0"}');
  writeFileSync(join(plugin, "app", "dist", "cli", "index.js"), STUB);
  writeFileSync(join(plugin, "gate.cjs"), readFileSync(resolve("plugin-global/gate.cjs")));
  writeFileSync(join(plugin, "memory.cjs"), readFileSync(resolve("plugin-global/memory.cjs")));
  writeFileSync(join(plugin, "above.cjs"), readFileSync(resolve("plugin-global/above.cjs")));
  writeFileSync(join(plugin, "overseer.cjs"), readFileSync(resolve("plugin-global/overseer.cjs")));
  writeFileSync(join(plugin, "offer.cjs"), readFileSync(resolve("plugin-global/offer.cjs")));
  writeFileSync(join(plugin, "update.cjs"), readFileSync(resolve("plugin-global/update.cjs")));
  writeFileSync(join(plugin, "carried.cjs"), readFileSync(resolve("plugin-global/carried.cjs")));
  for (const p of ["shop", "my site", "plain"]) {
    mkdirSync(join(above, p, "src"), { recursive: true });
    mkdirSync(join(above, p, ".git"));
    writeFileSync(join(above, p, "src", "a.js"), "1\n");
    if (p !== "plain") { mkdirSync(join(above, p, ".hunch")); writeFileSync(join(above, p, ".hunch", "config.json"), "{}"); }
  }
  const env = { ...process.env, XDG_CACHE_HOME: join(dir, "cache"), TMPDIR: tmp, TEMP: tmp, TMP: tmp, HUNCH_GATE_LOG: "", CLAUDE_CODE_ENTRYPOINT: "sdk-cli" };
  const run = (home: string, event: Record<string, unknown>) => spawnSync(process.execPath, [join(plugin, "gate.cjs"), "hook"], { cwd: home, encoding: "utf8", env: { ...env, CLAUDE_PROJECT_DIR: home }, input: JSON.stringify({ session_id: "s", cwd: home, ...event }) });
  /** The projects that spoke. */
  const said = (home: string, event: Record<string, unknown>) => {
    const r = run(home, event);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? String(JSON.parse(r.stdout).hookSpecificOutput.additionalContext).split("\n\n").map((l) => l.replace("from ", "")).sort() : [];
  };
  return { above, plugin, env, run, said, at: (p: string) => join(above, p) };
}
const edit = (file_path: string) => ({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path } });
const shell = (command: string) => ({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command } });

test("plugin gate: goes by the file or the command, not by the folder the session started in", (t) => {
  const { above, said, at } = place(t);
  assert.deepEqual(said(above, edit(join(at("shop"), "src", "a.js"))), ["shop"]);
  assert.deepEqual(said(above, edit("my site/src/new/b.js")), ["my site"]);
  assert.deepEqual(said(at("plain"), edit(join(at("shop"), "src", "a.js"))), ["shop"]);
  assert.deepEqual(said(join(at("shop"), "src"), edit(join(at("shop"), "src", "a.js"))), ["shop"]);
  assert.deepEqual(said(above, edit(join(at("plain"), "src", "a.js"))), []);
  assert.deepEqual(said(at("shop"), edit(join(at("plain"), "src", "a.js"))), []);
  assert.deepEqual(said(above, shell("cat shop/src/a.js | head -5")), ["shop"]);
  assert.deepEqual(said(above, shell('cd "my site" && cat src/a.js')), ["my site"]);
  assert.deepEqual(said(above, shell('cat shop/src/a.js "my site/src/a.js"')), ["my site", "shop"]);
  assert.deepEqual(said(above, shell("cat plain/src/a.js; ls")), []);
});

test("plugin gate: a refusal of any project is a refusal", (t) => {
  const { above, run } = place(t);
  for (const command of ["cat shop/src/a.js", 'cat shop/src/a.js "my site/src/a.js"']) {
    const r = run(above, { ...shell(command), deny: "shop" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no: shop/);
  }
});

test("plugin gate: a project that runs its own Hunch speaks for itself, for its own files only", (t) => {
  const { above, said, at } = place(t);
  mkdirSync(join(at("shop"), ".claude"));
  const settings = join(at("shop"), ".claude", "settings.json");
  // Naming Hunch is not running it: silence here would leave nobody speaking.
  writeFileSync(settings, JSON.stringify({ permissions: { allow: ["mcp__hunch__hunch_why"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "npm test" }] }] } }));
  assert.deepEqual(said(at("shop"), edit("src/a.js")), ["shop"]);
  writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "npx hunch hook" }] }] } }));
  assert.deepEqual(said(at("shop"), edit("src/a.js")), []);
  assert.deepEqual(said(at("shop"), { hook_event_name: "UserPromptSubmit", prompt: "x" }), []);
  assert.deepEqual(said(at("shop"), edit(join(at("my site"), "src", "a.js"))), ["my site"]);
  // Those hooks don't load for a session started above it.
  assert.deepEqual(said(above, edit("shop/src/a.js")), ["shop"]);
});

test("plugin gate: from above the projects, a prompt and the end of a turn belong to one of them", (t) => {
  const { above, said } = place(t);
  const prompt = (text: string, session_id: string) => ({ hook_event_name: "UserPromptSubmit", prompt: text, session_id });
  const stop = (session_id: string) => ({ hook_event_name: "Stop", session_id });
  assert.deepEqual(said(above, prompt("Fix the workshop page", "a")), []);
  assert.deepEqual(said(above, stop("a")), []);
  assert.deepEqual(said(above, prompt("In shop, never round twice", "a")), ["shop"]);
  assert.deepEqual(said(above, { ...edit("my site/src/a.js"), session_id: "a" }), ["my site"]);
  assert.deepEqual(said(above, stop("a")), ["my site"]);
  assert.deepEqual(said(above, prompt("In Shop, never round twice", "a")), ["shop"]);
  assert.deepEqual(said(above, stop("a")), ["shop"]);
  assert.deepEqual(said(above, stop("b")), []);
  // "In shop, ..." in Hebrew: the word for "in" sticks to the name with a hyphen.
  assert.deepEqual(said(above, prompt("ב-shop, אף פעם לא לעגל פעמיים", "c")), ["shop"]);
  assert.deepEqual(said(above, prompt("Fix my-shop and --shop", "d")), []);
});

test("plugin gate: its server has the tools of the project it starts in, none beside a server of its own, and never fails", async (t) => {
  const { above, plugin, env, at } = place(t);
  const answer = (home: string) => new Promise<string>((ok) => {
    const c = spawn(process.execPath, [join(plugin, "gate.cjs"), "mcp"], { cwd: home, env: { ...env, CLAUDE_PROJECT_DIR: home } });
    c.stdin.on("error", () => {});
    c.stdout.once("data", (d) => { c.on("close", () => ok(String(d))); c.stdin.end(); setTimeout(() => c.kill(), 2000).unref(); });
    c.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n`);
  });
  assert.deepEqual(JSON.parse(await answer(at("plain"))).result.capabilities, { tools: { listChanged: true } }, "they come when memory is added");
  assert.equal((await answer(at("shop"))).trim(), "SERVER shop");
  writeFileSync(join(at("shop"), ".mcp.json"), JSON.stringify({ mcpServers: { hunch: { command: "npx" } } }));
  assert.deepEqual(JSON.parse(await answer(at("shop"))).result.capabilities, {});
});

test("plugin gate: from above the projects each call names its project, and that one's server answers", { timeout: 120_000 }, async (t) => {
  const { above, plugin, env, at } = place(t);
  // The repository that keeps shop's memory apart lies beside it, and is not offered.
  mkdirSync(join(above, "shop-memory", ".git"), { recursive: true }); mkdirSync(join(above, "shop-memory", ".hunch")); writeFileSync(join(above, "shop-memory", ".hunch", "manifest.json"), "{}");
  // A project whose Hunch can't start comes first, and the others keep their tools.
  mkdirSync(join(above, "broken", ".git"), { recursive: true }); mkdirSync(join(above, "broken", ".hunch")); writeFileSync(join(above, "broken", ".hunch", "config.json"), "{}");
  // A stand-in server that says where it runs; it stops when asked to, as a crashed one would.
  writeFileSync(join(plugin, "app", "dist", "cli", "index.js"), `import { basename } from "node:path"; import { createInterface } from "node:readline"; if (basename(process.cwd()) === "broken") process.exit(1);
createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.id === undefined) return; if (m.params?.arguments?.target === "crash") process.exit(1);
  const tool = (name) => ({ name, inputSchema: { type: "object", properties: { target: { type: "string" }, cwd: { type: "string" } }, required: ["target"] } });
  const result = m.method === "tools/list" ? { tools: [tool("hunch_why"), tool("hunch_compare")] } : m.method === "tools/call" ? { content: [{ type: "text", text: basename(process.cwd()) + " " + JSON.stringify(m.params.arguments) }] } : {};
  console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result })); });`);
  const c = spawn(process.execPath, [join(plugin, "gate.cjs"), "mcp"], { cwd: above, env: { ...env, CLAUDE_PROJECT_DIR: above } });
  // Its folder is taken away afterwards, which Windows refuses while it runs.
  closeFirst(t, () => new Promise((done) => { c.on("close", done); c.stdin.end(); }));
  const answers = new Map<number, (m: any) => void>(); let left = "", n = 0;
  c.stdout.on("data", (d) => { left += d; const all = left.split("\n"); left = all.pop()!; for (const l of all) { const m = JSON.parse(l); answers.get(m.id)?.(m); } });
  const ask = (method: string, params: object = {}) => new Promise<any>((ok) => { answers.set(++n, ok); c.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`); });
  const why = async (args: object) => (await ask("tools/call", { name: "hunch_why", arguments: args }));
  assert.match((await ask("initialize", { protocolVersion: "2025-06-18" })).result.instructions, /my site, shop/);
  const { tools } = (await ask("tools/list")).result;
  assert.deepEqual(tools.map((x: any) => x.name), ["hunch_why"]);
  assert.deepEqual([...tools[0].inputSchema.properties.cwd.enum].sort(), ["broken", "my site", "shop"]);
  assert.deepEqual(tools[0].inputSchema.required, ["target", "cwd"]);
  assert.equal((await why({ target: "a", cwd: "shop" })).result.content[0].text, 'shop {"target":"a"}');
  assert.equal((await why({ target: "a", cwd: join(at("my site"), "src") })).result.content[0].text, 'my site {"target":"a"}');
  for (const cwd of [undefined, "plain", "/"]) assert.match((await why({ target: "a", cwd })).result.content[0].text, /name the project in cwd, one of/);
  assert.match((await why({ target: "crash", cwd: "shop" })).error.message, /Try once more/);
  assert.equal((await why({ target: "b", cwd: "shop" })).result.content[0].text, 'shop {"target":"b"}');
});

test("plugin gate: a project whose Hunch hangs doesn't keep the tools from the others", { timeout: 60_000 }, async (t) => {
  const { above, plugin, env } = place(t);
  // One never starts, and one starts and then says nothing.
  for (const p of ["hung", "silent"]) mkdirSync(join(above, p));
  writeFileSync(join(plugin, "app", "dist", "cli", "index.js"), `import { basename } from "node:path"; import { createInterface } from "node:readline"; const here = basename(process.cwd()); if (here === "hung") setInterval(() => {}, 1000);
else createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); if (m.id !== undefined && !(here === "silent" && m.method === "tools/list")) console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "tools/list" ? { tools: [{ name: "hunch_why", inputSchema: { type: "object" } }] } : {} })); });`);
  // The times are the plugin's own, made short.
  const start = (dirs: string[]) => {
    const c = spawn(process.execPath, ["-e", "const [file, app, ...dirs] = process.argv.slice(1); require(file).above(app, () => dirs, false, { next: 300, start: 10000 })", join(plugin, "above.cjs"), join(plugin, "app", "dist", "cli", "index.js"), ...dirs.map((d) => join(above, d))], { cwd: above, env });
    closeFirst(t, () => new Promise((done) => { c.on("close", done); c.stdin.end(); }));
    const answers = new Map<number, (m: any) => void>(); let left = "", n = 0;
    c.stdout.on("data", (d) => { left += d; const all = left.split("\n"); left = all.pop()!; for (const l of all) { const m = JSON.parse(l); answers.get(m.id)?.(m); } });
    return (method: string, params: object = {}) => new Promise<any>((ok) => { answers.set(++n, ok); c.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`); });
  };
  const ask = start(["hung", "silent", "shop"]);
  assert.deepEqual((await ask("tools/list")).result.tools.map((x: any) => x.name), ["hunch_why"]);
  assert.match((await ask("tools/call", { name: "hunch_why", arguments: { cwd: "hung" } })).error.message, /did not start/, "a call there ends too");
  const alone = await Promise.all(["hung", "silent"].map((p) => start([p])("tools/list")));
  for (const r of alone) assert.match(r.error.message, /in time\. Try once more/, "and so does the list when no other project is there");
});

test("plugin: it listens where a project's own Hunch listens, and to opened files", () => {
  const hooks = JSON.parse(readFileSync("plugin-global/hooks/hooks.json", "utf8")).hooks as Record<string, { matcher?: string; hooks: { command: string }[] }[]>;
  assert.deepEqual(Object.keys(hooks).sort(), ["PostToolUse", "PostToolUseFailure", "PreCompact", "PreToolUse", "SessionStart", "Stop", "SubagentStart", "UserPromptSubmit"]);
  assert.match(hooks.PostToolUse![0]!.matcher!, /\bRead\b/);
  for (const group of Object.values(hooks).flat()) for (const h of group.hooks) assert.equal(h.command, 'node "${CLAUDE_PLUGIN_ROOT}/gate.cjs" hook');
  assert.ok(existsSync("plugin-global/.mcp.json"));
});

test("a project that has Hunch through the plugin is not told that its own setup is missing", (t) => {
  const { at, env } = place(t);
  const start = (extra: NodeJS.ProcessEnv): string => spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), {
    cwd: at("shop"), encoding: "utf8", env: { ...env, HUNCH_HOOK_DAEMON: "0", ...extra }, input: JSON.stringify({ hook_event_name: "SessionStart", session_id: "s", source: "startup", cwd: at("shop") }),
  }).stdout;
  assert.match(start({}), /integration needs attention/);
  assert.doesNotMatch(start({ HUNCH_BY_PLUGIN: "1" }), /integration needs attention/);
  assert.match(readFileSync("plugin-global/gate.cjs", "utf8"), /process\.env\.HUNCH_BY_PLUGIN = "1"/);
});

test("plugin gate: a session opened through a link is the project's own, and brings nothing twice", { skip: process.platform === "win32" }, (t) => {
  const { above, said, at } = place(t), link = join(above, "..", "link");
  symlinkSync(at("shop"), link);
  mkdirSync(join(at("shop"), ".claude"));
  writeFileSync(join(at("shop"), ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "npx hunch hook" }] }] } }));
  assert.deepEqual(said(link, edit(join(at("shop"), "src", "a.js"))), [], "the project's own hook speaks");
  assert.deepEqual(said(at("shop"), edit(join(link, "src", "a.js"))), []);
  assert.deepEqual(said(above, shell(`cat shop/src/a.js ${link}/src/a.js`)), ["shop"], "one project, one answer");
});

test("plugin gate: memory from before there was a config.json is memory; a leftover search index and a separate memory repository are not", (t) => {
  const { above, plugin, env, said, at } = place(t), memory = (p: string, file: string, text = "{}") => { mkdirSync(join(at(p), ".hunch"), { recursive: true }); writeFileSync(join(at(p), ".hunch", file), text); };
  const told = "# Shop\n<!-- HUNCH:START — auto-generated, do not edit by hand -->\n";
  for (const file of ["team.json", "local.json", "manifest.json"]) {
    rmSync(join(at("shop"), ".hunch"), { recursive: true }); // rmSync-ok: each kind of memory is tried on its own
    memory("shop", file, file === "local.json" ? '{"privateDir":"../shop-memory/.hunch"}' : "{}");
    if (file === "local.json") memory("shop", "manifest.json");
    if (file === "manifest.json") writeFileSync(join(at("shop"), "AGENTS.md"), told);
    assert.deepEqual(said(above, edit(join(at("shop"), "src", "a.js"))), ["shop"], file);
    assert.deepEqual(said(at("shop"), { hook_event_name: "SessionStart", source: "startup" }), ["shop"], file);
  }
  // As a folder inside a larger checkout, too.
  mkdirSync(join(at("plain"), "inner", "src"), { recursive: true }); mkdirSync(join(at("plain"), "inner", ".hunch"));
  writeFileSync(join(at("plain"), "inner", ".hunch", "manifest.json"), "{}"); writeFileSync(join(at("plain"), "inner", "CLAUDE.md"), told); writeFileSync(join(at("plain"), "inner", "src", "a.js"), "1\n");
  assert.deepEqual(said(above, edit(join(at("plain"), "inner", "src", "a.js"))), ["inner"]);
  // The repository that keeps another project's memory apart: records and a manifest, and none of Hunch's instructions.
  mkdirSync(join(above, "shop-memory", ".git"), { recursive: true }); memory("shop-memory", "manifest.json");
  assert.deepEqual(said(above, edit(join(at("shop-memory"), ".hunch", "manifest.json"))), []);
  memory("shop-memory", "local.json", '{"firmness":"advisory"}');
  assert.deepEqual(said(above, edit(join(at("shop-memory"), ".hunch", "manifest.json"))), [], "a setting made there changes nothing");
  // The same inside the project, where `hunch private` puts it by default.
  mkdirSync(join(at("shop"), ".hunch-private", ".git"), { recursive: true }); mkdirSync(join(at("shop"), ".hunch-private", ".hunch"));
  writeFileSync(join(at("shop"), ".hunch-private", ".hunch", "manifest.json"), "{}");
  assert.deepEqual(said(above, edit(join(at("shop"), ".hunch-private", ".hunch", "manifest.json"))), []);
  memory("plain", "hunch.sqlite", "");
  assert.deepEqual(said(above, edit(join(at("plain"), "src", "a.js"))), []);
  writeFileSync(join(at("shop"), ".hunch-removed"), "no\n");
  assert.deepEqual(said(above, edit(join(at("shop"), "src", "a.js"))), [], "taken out stays taken out");
  rmSync(join(at("shop"), ".hunch-removed"));
  // The project's own server starts as well.
  const r = spawnSync(process.execPath, [join(plugin, "gate.cjs"), "mcp"], { cwd: at("shop"), encoding: "utf8", env: { ...env, CLAUDE_PROJECT_DIR: at("shop") }, input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n' });
  assert.match(r.stdout, /SERVER shop/);
});
