// Claude Code's hooks through Hunch's running tool server (src/mcp/hookTool.ts, src/integrations/serverHooks.ts).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { setLock } from "../src/core/locks.js";
import { hunchPaths } from "../src/core/paths.js";
import { HUNCH_VERSION } from "../src/core/version.js";
import { inspectIntegrations } from "../src/integrations/health.js";
import { installClaudeHooks, renewClaudeHooks, writeMcpJson } from "../src/integrations/scaffold.js";
import { addStandIn, claudeCodeVersion, hasStandIn, SERVER_HOOKS, serverHook, tooOldForSettings, usesServerHooks, wantsServerHooks } from "../src/integrations/serverHooks.js";
import { planUninstall } from "../src/integrations/uninstall.js";
import { hookPayload } from "../src/mcp/hookTool.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir } from "./fixtures.js";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";

type T = { after: (f: () => void | Promise<void>) => void };
type Json = Record<string, any>;
const cli = resolve("src/cli/index.ts"), HOOK = `"node" "/abs/dist/cli/index.js" hook`;
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const settings = (root: string, name = "settings.json"): Json => JSON.parse(readFileSync(join(root, ".claude", name), "utf8"));
const NEW = "2.1.354";

function project(t: T, opts: { firmness?: string } = {}): { root: string; env: Record<string, string>; git: (...args: string[]) => string } {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "hunch-mcphook-"))), root = join(top, "repo"), tmp = join(top, "tmp");
  t.after(() => cleanupDir(top));
  mkdirSync(join(root, "src"), { recursive: true }); mkdirSync(join(root, "docs")); mkdirSync(tmp);
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env: gitEnv, encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n");
  writeFileSync(join(root, "src", "付款.ts"), "export const pay = 1; // 🧾\n");
  writeFileSync(join(root, "docs", "hld.md"), "# Payments\n\nledger\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.json.put("constraints", mkConstraint({ id: "con_pay0000001", statement: "金额 are whole cents, never floats 🧾", scope: ["src/**"], severity: "blocking" }) as never);
  store.reindex(); store.close();
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: opts.firmness ?? "strict" }));
  setLock(root, "docs/hld.md", { kind: "hld", approvedBy: "t" });
  git("add", "-A"); git("commit", "-qm", "init");
  const env = { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp, CLAUDE_PROJECT_DIR: root, HUNCH_HOOK_DAEMON: "0", HUNCH_NO_UPDATE_CHECK: "1", HUNCH_CLAUDE_CODE_VERSION: "" } as Record<string, string>;
  return { root, env, git };
}
const run = (p: { root: string; env: Record<string, string> }, event: Json, cwd = p.root): Json => {
  const r = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook"], { cwd, env: p.env, input: JSON.stringify(event), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout) as Json : {};
};
/** What Claude Code makes of the hook's `input`: text for everything, "" where the event has nothing. */
const template = (event: Json): Json => Object.fromEntries(Object.keys(serverHook().input as Json).map((k) => [k, event[k] === undefined ? "" : typeof event[k] === "string" ? event[k] : JSON.stringify(event[k])]));
async function serve(t: T, p: { root: string; env: Record<string, string> }, client = { name: "claude-code", version: NEW }) {
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", tsxLoaderUrl(), cli, "mcp"], cwd: p.root, env: p.env, stderr: "ignore" });
  const c = new Client(client);
  await c.connect(transport);
  let open = true;
  const close = async (): Promise<void> => { if (open) { open = false; await c.close(); } };
  t.after(close);
  const ask = async (event: Json): Promise<Json> => {
    const { content } = await c.callTool({ name: "hunch_hook", arguments: template(event) }) as { content: Array<{ type: string; text: string }> };
    assert.equal(content.length, 1);
    return JSON.parse(content[0]!.text) as Json;
  };
  return { c, ask, close };
}
const norm = (v: Json): string => JSON.stringify(v).replace(/htask_[0-9a-f]+|hocc_[0-9a-f]+/g, "ID");

test("the server answers each event as the hook command does", { timeout: 240_000 }, async (t) => {
  const p = project(t), s = await serve(t, p), file = join(p.root, "src", "付款.ts");
  const big = "x🧾".repeat(200_000);
  const events: Array<[string, (e: Json) => void, Json, () => void]> = [
    ["a refused command", (a) => assert.equal(a.hookSpecificOutput.permissionDecision, "deny"), { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "hunch review --confirm con_pay0000001" } }, () => {}],
    ["a command with nothing to say", (a) => assert.deepEqual(a, {}), { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "echo '你好 🧾'\necho \"x\"" } }, () => {}],
    ["a file that was read", (a) => assert.match(a.hookSpecificOutput.additionalContext, /金额 are whole cents, never floats 🧾/), { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "cat src/付款.ts" }, tool_response: { stdout: big, stderr: "" } }, () => {}],
    ["an edit", () => {}, { hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: file, old_string: "1", new_string: "2" }, tool_response: { filePath: file } }, () => {}],
    ["a failed command", () => {}, { hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command: "npm test" }, error: "Exit code 1", is_interrupt: false }, () => {}],
    ["a protected file changed by a command", (a) => { assert.equal(a.decision, "block"); assert.match(a.reason, /docs\/hld\.md/); }, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "sed -i s/ledger/cache/ docs/hld.md" }, tool_response: { stdout: "" } }, () => writeFileSync(join(p.root, "docs", "hld.md"), "# Payments\n\ncache\n")],
  ];
  for (const [name, check, event, before] of events) {
    before();
    const base = { cwd: p.root, permission_mode: "default", tool_use_id: "toolu_1", prompt_id: "p1" };
    const command = run(p, { ...base, session_id: "by-command", ...event }), server = await s.ask({ ...base, session_id: "by-server", ...event });
    check(server);
    assert.equal(norm(server), norm(command), name);
  }
});

test("the tool is never listed, and takes no other event and no answered question", { timeout: 120_000 }, async (t) => {
  const p = project(t), s = await serve(t, { ...p, env: { ...p.env, HUNCH_MCP_TOOLS: "all" } });
  assert.ok(!(await s.c.listTools()).tools.some((tool) => tool.name === "hunch_hook"));
  assert.deepEqual(await s.ask({ hook_event_name: "UserPromptSubmit", session_id: "s", cwd: p.root, prompt: "apply" }), {});
  const answered = { hook_event_name: "PostToolUse", tool_name: "AskUserQuestion", tool_input: "{}", tool_response: "{}" };
  assert.equal(hookPayload(answered), null, "a tool call never carries the user's signature");
  assert.equal(hookPayload({ hook_event_name: "constructor" }), null);
  const { content } = await s.c.callTool({ name: "hunch_hook", arguments: {} }) as { content: Array<{ text: string }> };
  assert.equal(content[0]!.text, "{}");
});

test("the event's text comes back as the values the host had", () => {
  const got = hookPayload({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: '{"command":"ls"}', tool_response: "plain {text", error: "", agent_id: "", is_interrupt: "false", prompt_id: "${prompt_id}" });
  assert.deepEqual(got, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" }, tool_response: "plain {text", is_interrupt: false });
});

test("parallel calls are all answered, from a subfolder too", { timeout: 120_000 }, async (t) => {
  const p = project(t), s = await serve(t, p);
  const all = await Promise.all([1, 2, 3].map((i) => s.ask({ hook_event_name: "PostToolUse", tool_name: "Bash", cwd: join(p.root, "src"), session_id: `par-${i}`, tool_use_id: `t${i}`, tool_input: { command: "cat 付款.ts" }, tool_response: { stdout: "" } })));
  for (const a of all) assert.match(a.hookSpecificOutput.additionalContext, /金额/);
});

// ---- the settings -------------------------------------------------------------

const withVersion = <R>(version: string, run: () => R): R => {
  const before = process.env.HUNCH_CLAUDE_CODE_VERSION;
  process.env.HUNCH_CLAUDE_CODE_VERSION = version;
  try { return run(); } finally { if (before === undefined) delete process.env.HUNCH_CLAUDE_CODE_VERSION; else process.env.HUNCH_CLAUDE_CODE_VERSION = before; }
};
function repo(t: T): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-serverhooks-")));
  t.after(() => cleanupDir(root));
  execFileSync("git", ["-C", root, "init", "-q"]);
  writeMcpJson(root, { command: "node", args: ["/abs/dist/cli/index.js"] });
  return root;
}

test("only a Claude Code that is new enough gets the server's hooks", (t) => {
  const root = repo(t), before = process.env.HUNCH_CLAUDE_CODE_VERSION;
  t.after(() => { if (before === undefined) delete process.env.HUNCH_CLAUDE_CODE_VERSION; else process.env.HUNCH_CLAUDE_CODE_VERSION = before; });
  const wants = (v: string): boolean => { process.env.HUNCH_CLAUDE_CODE_VERSION = v; return wantsServerHooks(root); };
  assert.equal(withVersion("2.1.358 (Claude Code)", claudeCodeVersion), "2.1.358");
  assert.deepEqual(["2.1.358 (Claude Code)", NEW, "2.1.353", "2.1.100", "", "what"].map(wants), [true, true, false, false, false, false]);
  installClaudeHooks(root, HOOK, true);
  assert.equal(wants(""), true, "a build machine without Claude Code leaves the project's settings as they are");
  assert.equal(wants("2.1.353"), true, "it reads them: a colleague's settings stay");
  assert.equal(wants("2.1.117"), false);
});

test("no server's hooks where the server doesn't come with them", (t) => {
  const root = repo(t), wants = (): boolean => withVersion(NEW, () => wantsServerHooks(root));
  assert.equal(wants(), true);
  writeFileSync(join(root, ".gitignore"), ".mcp.json\n");
  assert.equal(wants(), false, "a teammate's clone would have hooks that ask a server it doesn't have");
  writeFileSync(join(root, ".gitignore"), ".mcp.json\n.claude/\n");
  assert.equal(wants(), true);
  writeMcpJson(root, { command: "npx", args: ["-y", "--package=hunch-exact@npm:@davesheffer/hunch@2.2.0", "hunch"] });
  assert.equal(wants(), false, "an older Hunch has no such tool");
  writeFileSync(join(root, ".mcp.json"), "{ not json");
  assert.equal(wants(), false);
});

test("the edit check and the start and end of a session stay commands; both forms are idempotent and convert", (t) => {
  const root = repo(t), foreign = { matcher: "Bash", hooks: [{ type: "mcp_tool", server: "mine", tool: "hunch_hook" }, { type: "command", command: "echo mine" }] };
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ permissions: { deny: ["Read(.env)"] }, hooks: { PreToolUse: [foreign] } }));
  installClaudeHooks(root, HOOK);
  const commands = readFileSync(join(root, ".claude", "settings.json"), "utf8");
  installClaudeHooks(root, HOOK, true);
  assert.equal(installClaudeHooks(root, HOOK, true).action, "unchanged");
  const s = settings(root);
  assert.deepEqual(s.permissions, { deny: ["Read(.env)"] });
  assert.deepEqual(s.hooks.PreToolUse, [foreign, { matcher: "Edit|Write|MultiEdit|NotebookEdit|AskUserQuestion", hooks: [{ type: "command", command: HOOK }] }, { matcher: "Bash|PowerShell", hooks: [serverHook()] }]);
  assert.equal(s.hooks.PostToolUse[0].matcher, "AskUserQuestion");
  assert.equal(s.hooks.PostToolUse[0].hooks[0].command, HOOK);
  assert.deepEqual(s.hooks.PostToolUse[1], { matcher: SERVER_HOOKS.PostToolUse, hooks: [serverHook()] });
  assert.deepEqual(s.hooks.PostToolUseFailure, [{ matcher: "Bash|PowerShell", hooks: [serverHook()] }]);
  for (const event of ["SessionStart", "UserPromptSubmit", "SubagentStart", "PreCompact", "Stop"]) assert.deepEqual(s.hooks[event], [{ hooks: [{ type: "command", command: HOOK }] }], event);
  assert.equal(s.hooks.PostToolUse[1].hooks[0].onFailure, "continue");
  assert.ok(settings(root).hooks.PostToolUse[1].hooks[0].server in JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8")).mcpServers);
  installClaudeHooks(root, HOOK);
  assert.equal(readFileSync(join(root, ".claude", "settings.json"), "utf8"), commands);
});

test("an update converts what Hunch wrote, and nothing else", (t) => {
  const root = repo(t), renew = (v: string): string[] => withVersion(v, () => renewClaudeHooks(root)), file = join(root, ".claude", "settings.json");
  assert.deepEqual(renew(NEW), [], "no settings: none are made");
  installClaudeHooks(root, HOOK);
  assert.deepEqual(renew(""), []);
  assert.deepEqual(renew(NEW), [".claude/settings.json"]);
  assert.ok(usesServerHooks(root));
  assert.deepEqual(renew(NEW), []);
  assert.deepEqual(renew(""), []);
  assert.deepEqual(renew("2.1.300"), [], "a colleague's older one that reads them leaves them alone");
  assert.deepEqual(renew("2.1.100"), [".claude/settings.json"]);
  assert.ok(!usesServerHooks(root));
  const own = settings(root);
  own.hooks.PostToolUse[0].matcher = "Bash";
  writeFileSync(file, JSON.stringify(own));
  assert.deepEqual(renew(NEW), [], "somebody chose these matchers");
  writeFileSync(file, "{ broken");
  assert.deepEqual(renew(NEW), []);
  assert.equal(readFileSync(file, "utf8"), "{ broken");
  assert.throws(() => installClaudeHooks(root, HOOK, true), /refusing to overwrite/);
});

test("the check of the setup knows both forms, and uninstall takes both out", (t) => {
  const root = repo(t);
  mkdirSync(join(root, ".hunch"));
  writeMcpJson(root, { command: "npx", args: ["-y", `--package=hunch-exact@npm:@davesheffer/hunch@${HUNCH_VERSION}`, "hunch"] });
  installClaudeHooks(root, `npx -y --package=hunch-exact@npm:@davesheffer/hunch@${HUNCH_VERSION} hunch hook`, true);
  const report = inspectIntegrations(root, "claude");
  assert.deepEqual(report.issues, []);
  assert.match(report.harnesses[0]!.capabilities["failure-capture"].detail, /PostToolUseFailure configured/);
  writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify({ permissions: { allow: ["Bash(ls)"] } }));
  assert.ok(addStandIn(root));
  for (const step of planUninstall(root).steps) if (step.path.startsWith(".claude/settings")) step.run?.();
  assert.ok(!existsSync(join(root, ".claude", "settings.json")) || !/hunch/.test(readFileSync(join(root, ".claude", "settings.json"), "utf8")));
  assert.deepEqual(settings(root, "settings.local.json"), { permissions: { allow: ["Bash(ls)"] } });
});

// ---- an old Claude Code, and no server ------------------------------------------

test("the server tells a Claude Code that is too old, and only that one", { timeout: 120_000 }, async (t) => {
  const p = project(t);
  const old = { name: "claude-code", version: "2.1.117" };
  assert.equal(tooOldForSettings(p.root, old), "", "command hooks are read by every version");
  writeMcpJson(p.root, { command: "node", args: ["/abs/dist/cli/index.js"] });
  installClaudeHooks(p.root, HOOK, true);
  assert.equal(tooOldForSettings(p.root, { name: "claude-code", version: "2.1.118" }), "");
  assert.equal(tooOldForSettings(p.root, { name: "cursor", version: "1.0.0" }), "");
  const s = await serve(t, p, old);
  assert.match(s.c.getInstructions() ?? "", /This Claude Code \(2\.1\.117\) is too old for this project's \.claude\/settings\.json and reads nothing in it.*claude update/);
  await s.close();
  assert.doesNotMatch((await serve(t, p)).c.getInstructions() ?? "", /too old/);
});

/** A transcript in which a command ran `after` ms from `since`. */
function transcript(root: string, after: number, since = Date.now()): string {
  const file = join(root, "..", `t-${after}.jsonl`);
  writeFileSync(file, `${JSON.stringify({ type: "assistant", timestamp: new Date(since + after).toISOString(), message: { content: [{ type: "tool_use", name: "Bash", input: {} }] } })}\n`);
  return file;
}

test("without the server, a command's writes are judged when the turn ends, and the next session runs commands", { timeout: 240_000 }, async (t) => {
  const p = project(t);
  writeMcpJson(p.root, { command: "node", args: ["/abs/dist/cli/index.js"] });
  installClaudeHooks(p.root, HOOK, true);
  p.git("add", "-A"); p.git("commit", "-qm", "setup");
  const store = new HunchStore(hunchPaths(p.root));
  store.json.put("constraints", mkConstraint({ id: "con_pay0000002", statement: "no floats", scope: ["src/**"], severity: "blocking", forbids: { deps: [], symbols: [], patterns: ["parseFloat"] }, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } } as never) as never);
  store.reindex(); store.close();
  const base = { session_id: "alone", cwd: p.root, prompt_id: "p" };
  run(p, { ...base, hook_event_name: "SessionStart", source: "startup" });
  const started = Date.now();
  run(p, { ...base, hook_event_name: "UserPromptSubmit", prompt: "change the payments" });
  writeFileSync(join(p.root, "src", "new.ts"), "export const n = parseFloat('1');\n");
  const held = run(p, { ...base, hook_event_name: "Stop", transcript_path: transcript(p.root, 0, started) });
  assert.equal(held.decision, "block", JSON.stringify(held));
  assert.match(held.reason, /src\/new\.ts/);
  writeFileSync(join(p.root, "src", "new.ts"), "export const n = 1;\n");
  const early = run(p, { ...base, hook_event_name: "Stop", transcript_path: transcript(p.root, 1_000, started) });
  assert.doesNotMatch(JSON.stringify(early), /tool server/, "it may still be starting");
  assert.ok(!hasStandIn(p.root));

  const late = run(p, { ...base, hook_event_name: "Stop", transcript_path: transcript(p.root, 60_000) });
  assert.match(late.systemMessage, /tool server didn't answer in this session/);
  assert.ok(hasStandIn(p.root));
  const local = settings(p.root, "settings.local.json");
  assert.deepEqual(Object.fromEntries(Object.entries(local.hooks as Record<string, Json[]>).map(([e, [entry]]) => [e, entry!.matcher])), { ...SERVER_HOOKS });
  assert.equal(local.hooks.PreToolUse[0].hooks[0].command, HOOK);
  assert.doesNotMatch(p.git("status", "--porcelain"), /settings/, "neither the committed settings nor a new file shows up in Git");
  assert.deepEqual(run(p, { ...base, hook_event_name: "Stop", transcript_path: transcript(p.root, 60_000) }).systemMessage?.includes("tool server") ?? false, false, "said once");

  // The server is back: the commands answer this one, and it answers from then on.
  const s = await serve(t, p), read = { hook_event_name: "PostToolUse", tool_name: "Bash", session_id: "back", cwd: p.root, tool_input: { command: "cat src/付款.ts" }, tool_response: { stdout: "" } };
  assert.deepEqual(await s.ask(read), {});
  assert.ok(!hasStandIn(p.root));
  assert.match((await s.ask(read)).hookSpecificOutput.additionalContext, /金额/);
  const heard = run(p, { ...base, session_id: "back", hook_event_name: "Stop", transcript_path: transcript(p.root, 60_000) });
  assert.doesNotMatch(JSON.stringify(heard), /tool server/);
  assert.ok(!hasStandIn(p.root));
});

test("a settings.local.json that is the team's or can't be read is left alone, and settings with commands need none", (t) => {
  const root = repo(t), file = join(root, ".claude", "settings.local.json");
  installClaudeHooks(root, HOOK, true);
  writeFileSync(file, "{ // mine\n}");
  assert.equal(addStandIn(root), false);
  assert.equal(readFileSync(file, "utf8"), "{ // mine\n}");
  writeFileSync(file, "{}\n");
  assert.ok(addStandIn(root));
  installClaudeHooks(root, HOOK);
  assert.deepEqual(settings(root, "settings.local.json"), {}, "or every hook would run twice");
  installClaudeHooks(root, HOOK, true);
  writeFileSync(join(root, ".git", "info", "exclude"), "");
  execFileSync("git", ["-C", root, "add", "-f", file]);
  assert.equal(addStandIn(root), false, "a tracked file");
});
