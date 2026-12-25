import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { mkConstraint, tempStore } from "./helpers.js";
import { scaffoldProviders, writeAgentsMd, writeKeepingCounts, detectAssistants, writeCursorMcp, writeVscodeMcp, writeCodexConfig, writeCodexHooks, writeCursorHooks, writeWindsurfMcp, writeAntigravityWorkspaceMcp, writeAntigravityHooks, writeWindsurfHooks } from "../src/integrations/providers.js";
import { writeSlashCommands } from "../src/integrations/scaffold.js";
import { publishedMcpInvocation } from "../src/cli/invocation.js";

// These tests assert the full block's tool list; the lean default is covered by
// test/lean-grounding.test.ts.
process.env.HUNCH_LEAN_GROUNDING = "0";

const inv = { command: "C:\\Program Files\\nodejs\\node.exe", args: ["C:\\repo\\dist\\cli\\index.js"] };

test("scaffoldProviders writes MCP config + grounding for every assistant", () => {
  const { store, root, cleanup } = tempStore();
  try {
    scaffoldProviders(root, inv, store, { home: root });

    const cursor = JSON.parse(readFileSync(join(root, ".cursor/mcp.json"), "utf8"));
    assert.equal(cursor.mcpServers.hunch.command, inv.command);
    assert.deepEqual(cursor.mcpServers.hunch.args, [...inv.args, "mcp"]);

    const vscode = JSON.parse(readFileSync(join(root, ".vscode/mcp.json"), "utf8"));
    assert.equal(vscode.servers.hunch.type, "stdio", "VS Code requires explicit stdio type");
    assert.equal(vscode.servers.hunch.command, inv.command);

    const codex = readFileSync(join(root, ".codex/config.toml"), "utf8");
    assert.match(codex, /\[mcp_servers\.hunch\]/);
    assert.match(codex, /command = '.*node\.exe'/); // literal string, backslashes unescaped
    assert.match(codex, /'mcp'/);
    assert.match(codex, /^startup_timeout_sec = 60$/m, "cold npx installs outlive Codex's 10 s default");

    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    assert.match(agents, /Hunch/);
    assert.match(agents, /hunch_check_constraints/);
    assert.match(agents, /hunch_context\(target, title\)` starts the task/);
    assert.match(agents, /hunch_context\(target, task_id\)/);
    assert.match(agents, /hunch_task\(action: "finish", task_id\)` and show its card verbatim/);

    const copilot = readFileSync(join(root, ".github/copilot-instructions.md"), "utf8");
    assert.match(copilot, /hunch_why/);

    const rule = readFileSync(join(root, ".cursor/rules/hunch.mdc"), "utf8");
    assert.match(rule, /alwaysApply: true/);
    const cursorHooks = JSON.parse(readFileSync(join(root, ".cursor/hooks.json"), "utf8"));
    assert.equal(cursorHooks.version, 1);
    assert.match(cursorHooks.hooks.preToolUse[0].command, /hook.*--provider.*cursor/);

    const vscodeHooks = JSON.parse(readFileSync(join(root, ".github/hooks/hunch.json"), "utf8"));
    assert.match(vscodeHooks.hooks.PreToolUse[0].command, /hook.*--provider.*vscode/);
    assert.ok(vscodeHooks.hooks.Stop, "VS Code gets the delivery stop gate");

    const windsurf = JSON.parse(readFileSync(join(root, ".windsurf/mcp_config.json"), "utf8"));
    assert.equal(windsurf.mcpServers.hunch.command, inv.command);
    assert.deepEqual(windsurf.mcpServers.hunch.args, [...inv.args, "mcp"]);
    const wrule = readFileSync(join(root, ".windsurf/rules/hunch.md"), "utf8");
    assert.match(wrule, /trigger: always_on/);
    assert.match(wrule, /hunch_check_constraints/);
    const windsurfHooks = JSON.parse(readFileSync(join(root, ".windsurf/hooks.json"), "utf8"));
    assert.match(windsurfHooks.hooks.pre_write_code[0].command, /hook.*--provider.*windsurf/);

    const codexHooks = JSON.parse(readFileSync(join(root, ".codex/hooks.json"), "utf8"));
    assert.match(codexHooks.hooks.PreToolUse[0].hooks[0].command, /hook.*--provider.*codex/);
    assert.equal(codexHooks.hooks.PreToolUse[0].matcher, "apply_patch|Bash|PowerShell|shell|local_shell", "Codex edits through apply_patch; its shell tools take the shell-write baseline");
    assert.equal(codexHooks.hooks.PostToolUse[0].matcher, "apply_patch|Bash|PowerShell|shell|local_shell|mcp__hunch__hunch_why", "Codex captures native command tools");
    assert.match(codexHooks.hooks.PostToolUse[0].matcher, /mcp__hunch__hunch_why/);
    for (const event of ["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop", "PreCompact", "SubagentStart"]) assert.ok(codexHooks.hooks[event]?.length, event);

    const antigravity = JSON.parse(readFileSync(join(root, ".agents/mcp_config.json"), "utf8"));
    assert.equal(antigravity.mcpServers.hunch.command, inv.command);
    const antigravityHooks = JSON.parse(readFileSync(join(root, ".agents/hooks.json"), "utf8"));
    assert.match(antigravityHooks.hunch.PreInvocation[0].command, /hook.*--provider.*antigravity/);
    assert.match(antigravityHooks.hunch.PreToolUse[0].matcher, /write_to_file/);
    // The tree-path Stop gate (no post-tool event wired) can outrun 15 s on slow git.
    assert.equal(antigravityHooks.hunch.Stop[0].timeout, 30);
    assert.equal(antigravityHooks.hunch.PreToolUse[0].hooks[0].timeout, 15);
  } finally { cleanup(); }
});

test("published provider MCP and hook commands force the exact npm package", () => {
  const { store, root, cleanup } = tempStore();
  const published = publishedMcpInvocation();
  try {
    scaffoldProviders(root, published, store, { home: root });

    const cursor = JSON.parse(readFileSync(join(root, ".cursor/mcp.json"), "utf8"));
    assert.deepEqual(cursor.mcpServers.hunch, {
      command: published.command,
      args: [...published.args, "mcp"],
    });

    const hooks = JSON.parse(readFileSync(join(root, ".cursor/hooks.json"), "utf8"));
    const command = hooks.hooks.preToolUse[0].command as string;
    assert.ok(command.includes(published.args[1]!));
    assert.match(command, /hunch hook --provider cursor/);
  } finally { cleanup(); }
});

test("published hook commands are unquoted so PowerShell can run them (VS Code on Windows)", () => {
  const { store, root, cleanup } = tempStore();
  try {
    scaffoldProviders(root, publishedMcpInvocation(), store, { home: root });
    for (const [file, event] of [
      [".github/hooks/hunch.json", "PreToolUse"], [".cursor/hooks.json", "preToolUse"],
      [".windsurf/hooks.json", "pre_write_code"],
    ] as const) {
      const command = JSON.parse(readFileSync(join(root, file), "utf8")).hooks[event][0].command as string;
      // A LEADING quote is the whole bug: PowerShell parses `"npx" "-y" …` as a
      // string expression and dies with `Unexpected token '"-y"'` before the
      // hook runs. No token of the published npx invocation needs quoting.
      assert.doesNotMatch(command, /"/, `${file} hook command must carry no shell quotes: ${command}`);
      assert.ok(command.startsWith("npx -y --package="), `${file}: ${command}`);
    }
  } finally { cleanup(); }
});

test("a LEGACY fully-quoted hook command is replaced, not duplicated", () => {
  const { store, root, cleanup } = tempStore();
  const legacy = '"npx" "-y" "--package=hunch-exact@npm:@davesheffer/hunch@1.10.0" "hunch" "hook" "--provider" "cursor"';
  try {
    mkdirSync(join(root, ".cursor"), { recursive: true });
    writeFileSync(join(root, ".cursor/hooks.json"), JSON.stringify({ version: 1, hooks: { preToolUse: [{ command: legacy }] } }));
    scaffoldProviders(root, publishedMcpInvocation(), store, { home: root });
    const entries = JSON.parse(readFileSync(join(root, ".cursor/hooks.json"), "utf8")).hooks.preToolUse as Array<{ command: string }>;
    assert.equal(entries.length, 1, "the legacy quoted entry is replaced, not left alongside the fixed one");
    assert.doesNotMatch(entries[0]!.command, /"/);
  } finally { cleanup(); }
});

test("machine-local paths with spaces stay quoted (POSIX sh word-splitting)", () => {
  const { store, root, cleanup } = tempStore();
  try {
    scaffoldProviders(root, inv, store, { home: root });
    const command = JSON.parse(readFileSync(join(root, ".cursor/hooks.json"), "utf8")).hooks.preToolUse[0].command as string;
    assert.match(command, /^"C:\\\\Program Files\\\\nodejs\\\\node\.exe" "C:\\\\repo/);
    assert.match(command, / hook --provider cursor$/);
  } finally { cleanup(); }
});

test("workspace Antigravity MCP config MERGES and lifecycle hooks preserve foreign entries", () => {
  const { root, store, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".agents"), { recursive: true });
    writeFileSync(join(root, ".agents/mcp_config.json"), JSON.stringify({ mcpServers: { other: { command: "x" } } }));
    mkdirSync(join(root, ".cursor"), { recursive: true });
    writeFileSync(join(root, ".cursor/hooks.json"), JSON.stringify({ version: 1, hooks: { stop: [{ command: "./keep-me" }] } }));
    writeAntigravityWorkspaceMcp(root, inv);
    scaffoldProviders(root, inv, store, { home: root });

    const mcp = JSON.parse(readFileSync(join(root, ".agents/mcp_config.json"), "utf8"));
    assert.ok(mcp.mcpServers.other, "foreign Antigravity server preserved");
    assert.ok(mcp.mcpServers.hunch, "Hunch server added");
    const cursor = JSON.parse(readFileSync(join(root, ".cursor/hooks.json"), "utf8"));
    assert.ok(cursor.hooks.stop.some((entry: { command: string }) => entry.command === "./keep-me"), "foreign Cursor hook preserved");
    assert.equal(cursor.hooks.stop.filter((entry: { command: string }) => /--provider.*cursor/.test(entry.command)).length, 1, "one managed Cursor hook");
  } finally { cleanup(); }
});

test("a foreign hook whose command merely CONTAINS index.js + 'hook' is never deleted (issue #41)", () => {
  const { root, store, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".cursor"), { recursive: true });
    writeFileSync(join(root, ".cursor/hooks.json"), JSON.stringify({ version: 1, hooks: { stop: [
      { command: "node ./hook/index.js" },                 // foreign: unquoted path, no trailing "hook"
      { command: "node /opt/tool/index.js --mode hook" },  // foreign: 'hook' as a flag value
    ] } }));
    scaffoldProviders(root, inv, store, { home: root });
    scaffoldProviders(root, inv, store, { home: root }); // idempotency must also hold
    const cursor = JSON.parse(readFileSync(join(root, ".cursor/hooks.json"), "utf8"));
    assert.ok(cursor.hooks.stop.some((e: { command: string }) => e.command === "node ./hook/index.js"), "foreign index.js hook preserved");
    assert.ok(cursor.hooks.stop.some((e: { command: string }) => e.command === "node /opt/tool/index.js --mode hook"), "foreign --mode hook preserved");
    assert.equal(cursor.hooks.stop.filter((e: { command: string }) => /--provider.*cursor/.test(e.command)).length, 1, "exactly one managed Hunch hook");
  } finally { cleanup(); }
});

test("writeSlashCommands keeps a user-owned capture.md and refreshes marker-carrying files (issue #42)", () => {
  const { root, cleanup } = tempStore();
  try {
    const dir = join(root, ".claude", "commands");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "capture.md"), "MY OWN capture command\n"); // user-owned, no marker
    const first = writeSlashCommands(root);
    assert.ok(first.skipped.some((p) => p.endsWith("capture.md")), "user-owned generic name skipped");
    assert.equal(readFileSync(join(dir, "capture.md"), "utf8"), "MY OWN capture command\n", "user content untouched");
    assert.ok(readFileSync(join(dir, "heal.md"), "utf8").includes("hunch:generated"), "generated files carry the ownership marker");
    const second = writeSlashCommands(root); // marker-carrying files refresh without complaint
    assert.ok(second.written.some((p) => p.endsWith("heal.md")), "marked file refreshed");
    assert.ok(second.skipped.some((p) => p.endsWith("capture.md")), "user file skipped again");
  } finally { cleanup(); }
});

test("writeSlashCommands: every generated command is user-only (kept out of the model's per-turn skill listing)", () => {
  const { root, cleanup } = tempStore();
  try {
    const { written } = writeSlashCommands(root);
    assert.equal(written.length, 8);
    for (const p of written) {
      const front = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(p, "utf8"))?.[1] ?? "";
      assert.match(front, /^disable-model-invocation: true$/m, `${p} frontmatter`);
      assert.match(front, /^description: \S/m, `${p} keeps its description for the / menu`);
    }
  } finally { cleanup(); }
});

test("writeWindsurfMcp MERGES and refuses to clobber an unparseable config", () => {
  const { store, root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".windsurf"), { recursive: true });
    writeFileSync(join(root, ".windsurf/mcp_config.json"), JSON.stringify({ mcpServers: { other: { command: "x" } } }));
    writeWindsurfMcp(root, inv);
    const cfg = JSON.parse(readFileSync(join(root, ".windsurf/mcp_config.json"), "utf8"));
    assert.ok(cfg.mcpServers.other, "pre-existing server preserved");
    assert.ok(cfg.mcpServers.hunch, "hunch added");

    writeFileSync(join(root, ".windsurf/mcp_config.json"), "{ not json");
    assert.throws(() => writeWindsurfMcp(root, inv), /refusing to overwrite/);
  } finally { cleanup(); }
});

test("MCP writers MERGE — other servers and user TOML are preserved", () => {
  const { store, root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".cursor"), { recursive: true });
    writeFileSync(join(root, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { other: { command: "x" } } }));
    mkdirSync(join(root, ".codex"), { recursive: true });
    writeFileSync(join(root, ".codex/config.toml"), "model = 'gpt-5'\n");

    writeCursorMcp(root, inv);
    writeCodexConfig(root, inv);

    const cursor = JSON.parse(readFileSync(join(root, ".cursor/mcp.json"), "utf8"));
    assert.ok(cursor.mcpServers.other, "pre-existing server preserved");
    assert.ok(cursor.mcpServers.hunch, "hunch added");

    const codex = readFileSync(join(root, ".codex/config.toml"), "utf8");
    assert.match(codex, /model = 'gpt-5'/, "user TOML preserved");
    assert.match(codex, /\[mcp_servers\.hunch\]/, "hunch block added");
  } finally { cleanup(); }
});

test("writeVscodeMcp refuses to erase comments in an existing JSONC config", () => {
  const { root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".vscode"), { recursive: true });
    const file = join(root, ".vscode/mcp.json");
    const before = `{\n  // team servers\n  "servers": { "other": { "type": "stdio", "command": "x" } },\n}`;
    writeFileSync(file, before);
    assert.throws(() => writeVscodeMcp(root, inv), /refusing.*comments/i);
    assert.equal(readFileSync(file, "utf8"), before);
  } finally { cleanup(); }
});

test("hook writers leave block comments and foreign hooks untouched", () => {
  const { root, cleanup } = tempStore();
  try {
    const file = join(root, ".cursor/hooks.json");
    mkdirSync(dirname(file), { recursive: true });
    const before = `{\n  /* Keep this hook until the migration ends. */\n  "hooks": { "sessionStart": [{ "command": "node other.js" }] }\n}`;
    writeFileSync(file, before);
    assert.throws(() => writeCursorHooks(root, inv), /refusing.*comments/i);
    assert.equal(readFileSync(file, "utf8"), before);
  } finally { cleanup(); }
});

test("comment-looking text inside JSON strings does not block an MCP merge", () => {
  const { root, cleanup } = tempStore();
  try {
    const file = join(root, ".vscode/mcp.json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ servers: { other: { command: "https://example.test/a/*literal*/", args: ['say "//" now'] } } }));
    writeVscodeMcp(root, inv);
    const result = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(result.servers.other.command, "https://example.test/a/*literal*/");
    assert.deepEqual(result.servers.other.args, ["say \"//\" now"]);
    assert.ok(result.servers.hunch);
  } finally { cleanup(); }
});

test("writeVscodeMcp strips JSONC trailing commas WITHOUT corrupting string values", () => {
  const { root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".vscode"), { recursive: true });
    // trailing commas (JSONC) + a value literally containing ",]" — the exact trap
    // a blanket /,(\s*[}\]])/ regex would corrupt.
    writeFileSync(join(root, ".vscode/mcp.json"), `{\n  "servers": {\n    "other": { "type": "stdio", "command": "c", "args": ["a,]"], },\n  },\n}`);
    writeVscodeMcp(root, inv);
    const j = JSON.parse(readFileSync(join(root, ".vscode/mcp.json"), "utf8"));
    assert.deepEqual(j.servers.other.args, ["a,]"], "comma inside string value preserved");
    assert.ok(j.servers.hunch);
  } finally { cleanup(); }
});

test("writeVscodeMcp REFUSES to overwrite an unparseable config (no data loss)", () => {
  const { root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".vscode"), { recursive: true });
    const broken = `{ "servers": { "other": INVALID`;
    writeFileSync(join(root, ".vscode/mcp.json"), broken);
    assert.throws(() => writeVscodeMcp(root, inv), /refusing to overwrite/);
    assert.equal(readFileSync(join(root, ".vscode/mcp.json"), "utf8"), broken, "left untouched");
  } finally { cleanup(); }
});

test("MCP and hook writers refuse malformed nested arrays without changing user bytes", () => {
  const { root, cleanup } = tempStore();
  try {
    const cases: Array<{ file: string; value: unknown; write: () => string }> = [
      { file: ".cursor/mcp.json", value: { mcpServers: [] }, write: () => writeCursorMcp(root, inv) },
      { file: ".vscode/mcp.json", value: { servers: [] }, write: () => writeVscodeMcp(root, inv) },
      { file: ".windsurf/mcp_config.json", value: { mcpServers: [] }, write: () => writeWindsurfMcp(root, inv) },
      { file: ".agents/mcp_config.json", value: { mcpServers: [] }, write: () => writeAntigravityWorkspaceMcp(root, inv) },
      { file: ".agents/hooks.json", value: { hunch: [] }, write: () => writeAntigravityHooks(root, inv) },
      { file: ".agents/hooks.json", value: { hunch: { PreToolUse: {} } }, write: () => writeAntigravityHooks(root, inv) },
      { file: ".cursor/hooks.json", value: { hooks: [] }, write: () => writeCursorHooks(root, inv) },
    ];
    for (const { file, value, write } of cases) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      const before = JSON.stringify(value);
      writeFileSync(join(root, file), before);
      assert.throws(write, /configuration|object|shape|refusing/i, file);
      assert.equal(readFileSync(join(root, file), "utf8"), before, `${file} left untouched`);
    }
  } finally { cleanup(); }
});

test("writeCodexConfig refuses to create a duplicate [mcp_servers.hunch] table", () => {
  const { root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".codex"), { recursive: true });
    writeFileSync(join(root, ".codex/config.toml"), "[mcp_servers.hunch]\ncommand = 'old'\n");
    assert.throws(() => writeCodexConfig(root, inv), /already defines \[mcp_servers\.hunch\]/);
  } finally { cleanup(); }
});

test("writeCodexConfig refuses malformed user TOML before appending its block", () => {
  const { root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".codex"), { recursive: true });
    const file = join(root, ".codex/config.toml");
    for (const broken of [
      "invalid = [unterminated\n",
      "mcp_servers = 42\n",
      "# >>> hunch mcp (managed) >>>\n[mcp_servers.hunch]\nargs = [unquoted]\n# <<< hunch mcp <<<\n",
    ]) {
      writeFileSync(file, broken);
      assert.throws(() => writeCodexConfig(root, inv), /TOML|parse|refusing/i);
      assert.equal(readFileSync(file, "utf8"), broken, "incompatible TOML left untouched");
    }
  } finally { cleanup(); }
});

test("scaffoldProviders isolates a failing assistant as a warning, not a crash", () => {
  const { store, root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".vscode"), { recursive: true });
    writeFileSync(join(root, ".vscode/mcp.json"), "{ broken");
    const ps = scaffoldProviders(root, inv, store, { home: root });
    const vscode = ps.find((p) => p.assistant.startsWith("VS Code"))!;
    assert.ok(vscode.error, "VS Code reported an error");
    const vscodeHooks = JSON.parse(readFileSync(join(root, ".github/hooks/hunch.json"), "utf8"));
    assert.match(vscodeHooks.hooks.PreToolUse[0].command, /--provider.*vscode/, "a broken MCP file does not suppress VS Code lifecycle hooks");
    assert.ok(ps.find((p) => p.assistant === "Codex CLI")?.files.length, "other assistants still scaffolded");
  } finally { cleanup(); }
});

test("scaffolders are idempotent — re-running adds no duplicates", () => {
  const { store, root, cleanup } = tempStore();
  try {
    scaffoldProviders(root, inv, store, { home: root });
    scaffoldProviders(root, inv, store, { home: root });

    const vscode = JSON.parse(readFileSync(join(root, ".vscode/mcp.json"), "utf8"));
    assert.equal(Object.keys(vscode.servers).length, 1);

    const codex = readFileSync(join(root, ".codex/config.toml"), "utf8");
    assert.equal((codex.match(/\[mcp_servers\.hunch\]/g) ?? []).length, 1, "one codex block");

    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    assert.equal((agents.match(/HUNCH:START/g) ?? []).length, 1, "one grounding section");
  } finally { cleanup(); }
});

test("writeCodexHooks merges idempotently and leaves foreign Codex hooks in place", () => {
  const { root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, ".codex"), { recursive: true });
    writeFileSync(join(root, ".codex/hooks.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "shell", hooks: [{ type: "command", command: "node ./hook/index.js audit" }] }] } }));
    const inv = publishedMcpInvocation();
    writeCodexHooks(root, inv);
    writeCodexHooks(root, inv);
    const json = JSON.parse(readFileSync(join(root, ".codex/hooks.json"), "utf8"));
    assert.equal(json.hooks.PreToolUse.length, 2, "foreign entry kept, one Hunch entry after two runs");
    assert.equal(json.hooks.PreToolUse[0].hooks[0].command, "node ./hook/index.js audit");
    assert.match(json.hooks.PreToolUse[1].hooks[0].command, /hunch hook --provider codex$/);
    assert.doesNotMatch(json.hooks.PreToolUse[1].hooks[0].command, /"/, "unquoted published tokens");
  } finally { cleanup(); }
});

test("detectAssistants finds assistants from the repository, the home folder or PATH", () => {
  const { root, cleanup } = tempStore();
  try {
    const home = join(root, "home"), bin = join(root, "bin");
    mkdirSync(home, { recursive: true });
    mkdirSync(bin, { recursive: true });
    const env = { PATH: bin, PATHEXT: ".EXE;.CMD;.BAT" };
    assert.deepEqual([...detectAssistants(root, home, env)], [], "nothing installed");

    mkdirSync(join(home, ".cursor"));
    mkdirSync(join(root, ".vscode"));
    const codex = join(bin, process.platform === "win32" ? "codex.cmd" : "codex");
    writeFileSync(codex, "");
    chmodSync(codex, 0o755);
    assert.deepEqual([...detectAssistants(root, home, env)].sort(), ["Codex CLI", "Cursor", "VS Code (Copilot)"]);
  } finally {
    cleanup();
  }
});

test("scaffoldProviders with `only` writes the chosen assistants plus AGENTS.md", () => {
  const { store, root, cleanup } = tempStore();
  try {
    const written = scaffoldProviders(root, inv, store, { home: root, only: new Set(["Cursor"]) });
    assert.deepEqual(written.map((p) => p.assistant), ["Cursor", "Any (AGENTS.md)"]);
    assert.ok(existsSync(join(root, ".cursor/mcp.json")));
    assert.ok(existsSync(join(root, "AGENTS.md")));
    assert.ok(!existsSync(join(root, ".vscode/mcp.json")), "VS Code was not chosen");
    assert.ok(!existsSync(join(root, ".codex/config.toml")), "Codex was not chosen");
  } finally {
    cleanup();
  }
});

test("a source-checkout run keeps the published Windsurf hook pin (issue #466)", () => {
  const { root, cleanup } = tempStore();
  const local = { command: "npx", args: ["tsx", "C:\\x\\src\\cli\\index.ts"] };
  const file = join(root, ".windsurf/hooks.json");
  const pinned = "npx -y --package=hunch-exact@npm:@davesheffer/hunch@1.0.0 hunch hook --provider windsurf";
  const events = ["pre_user_prompt", "pre_write_code", "post_write_code", "post_run_command"];
  const withCommand = (command: string) => JSON.stringify({
    hooks: Object.fromEntries(events.map((event) => [event, [{ command: "./lint.sh" }, { command, show_output: false }]])),
  }, null, 4);
  try {
    mkdirSync(join(root, ".windsurf"), { recursive: true });

    // a: published pin + machine-local invocation -> byte-for-byte unchanged.
    writeFileSync(file, withCommand(pinned));
    assert.equal(writeWindsurfHooks(root, local)[0], file);
    assert.equal(readFileSync(file, "utf8"), withCommand(pinned));

    // b: an already machine-local Hunch command is refreshed to the new one.
    writeFileSync(file, withCommand("node C:/old/dist/cli/index.js hook --provider windsurf"));
    writeWindsurfHooks(root, local);
    let hooks = JSON.parse(readFileSync(file, "utf8")).hooks;
    for (const event of events) {
      assert.deepEqual(hooks[event].map((e: { command: string }) => e.command), ["./lint.sh", `npx tsx ${JSON.stringify(local.args[1])} hook --provider windsurf`]);
    }

    // c: no file -> written with the local command.
    rmSync(file);
    writeWindsurfHooks(root, local);
    hooks = JSON.parse(readFileSync(file, "utf8")).hooks;
    assert.match(hooks.pre_write_code[0].command, /^npx tsx .*index\.ts.* hook --provider windsurf$/);

    // d: published pin + published invocation -> unchanged (idempotent).
    writeWindsurfHooks(root, publishedMcpInvocation());
    const once = readFileSync(file, "utf8");
    writeWindsurfHooks(root, publishedMcpInvocation());
    assert.equal(readFileSync(file, "utf8"), once);
    assert.match(JSON.parse(once).hooks.pre_write_code[0].command, /^npx -y --package=hunch-exact@npm:/);

    // e: the fully quoted pin written before v1.21.1 + machine-local invocation -> unchanged.
    const legacy = `"npx" "-y" "--package=@davesheffer/hunch@1.20.0" "hunch" "hook" "--provider" "windsurf"`;
    writeFileSync(file, withCommand(legacy));
    writeWindsurfHooks(root, local);
    assert.equal(readFileSync(file, "utf8"), withCommand(legacy));

    // f: a pin in one event only + machine-local invocation -> all four events get
    // the published pin, never the machine-local path; foreign hooks stay.
    writeFileSync(file, JSON.stringify({
      hooks: { pre_user_prompt: [{ command: "./lint.sh" }], pre_write_code: [{ command: pinned, show_output: false }] },
    }, null, 4));
    writeWindsurfHooks(root, local);
    const partial = readFileSync(file, "utf8");
    hooks = JSON.parse(partial).hooks;
    const publishedCommand = [publishedMcpInvocation().command, ...publishedMcpInvocation().args, "hook", "--provider", "windsurf"].join(" ");
    for (const event of events) {
      assert.deepEqual(hooks[event].map((e: { command: string }) => e.command), event === "pre_user_prompt" ? ["./lint.sh", publishedCommand] : [publishedCommand]);
    }
    assert.ok(!partial.includes("tsx") && !partial.includes("index.ts"), partial);
  } finally {
    cleanup();
  }
});

test("Windsurf hooks are merged into .devin/hooks.json too (issue #494)", () => {
  const { root, cleanup } = tempStore();
  const inv = { command: "npx", args: ["-y", "@davesheffer/hunch"] };
  const devin = join(root, ".devin/hooks.json");
  const legacy = join(root, ".windsurf/hooks.json");
  try {
    // Existing user hooks in .devin/hooks.json are preserved; Hunch is appended.
    mkdirSync(join(root, ".devin"), { recursive: true });
    writeFileSync(devin, JSON.stringify({ hooks: { pre_write_code: [{ command: "./lint.sh" }] } }, null, 2));
    writeWindsurfHooks(root, inv);
    const hooks = JSON.parse(readFileSync(devin, "utf8")).hooks;
    assert.equal(hooks.pre_write_code[0].command, "./lint.sh");
    for (const event of ["pre_user_prompt", "pre_write_code", "post_write_code", "post_run_command"]) {
      assert.match(hooks[event].at(-1).command, /hook --provider windsurf$/, event);
    }
    assert.match(JSON.parse(readFileSync(legacy, "utf8")).hooks.pre_write_code[0].command, /hook --provider windsurf$/);

    // Re-running is a byte-for-byte no-op on both files.
    const before = [readFileSync(devin, "utf8"), readFileSync(legacy, "utf8")];
    writeWindsurfHooks(root, inv);
    assert.deepEqual([readFileSync(devin, "utf8"), readFileSync(legacy, "utf8")], before);

    // An unparseable .devin/hooks.json is refused untouched, and the legacy file
    // is not written either.
    writeFileSync(devin, "{ not json");
    writeFileSync(legacy, "{}\n");
    assert.throws(() => writeWindsurfHooks(root, inv), /refusing to overwrite .*\.devin/);
    assert.equal(readFileSync(devin, "utf8"), "{ not json");
    assert.equal(readFileSync(legacy, "utf8"), "{}\n");

    // A non-array event in .devin/hooks.json is refused before .windsurf is written.
    const bad = JSON.stringify({ hooks: { pre_write_code: "x" } });
    writeFileSync(devin, bad);
    rmSync(legacy);
    assert.throws(() => writeWindsurfHooks(root, inv), /hooks\.pre_write_code must be an array/);
    assert.equal(readFileSync(devin, "utf8"), bad);
    assert.equal(existsSync(legacy), false, "the legacy file is not written");
  } finally {
    cleanup();
  }
});

test("setting up a clone leaves a committed doc alone when only its counts would move", () => {
  const { store, root, cleanup } = tempStore();
  try {
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" });
    const write = (exact?: boolean) => writeKeepingCounts(root, "AGENTS.md", store, (o) => writeAgentsMd(root, store, o), exact);
    write();
    git("init", "-q");
    git("add", "AGENTS.md");
    git("commit", "-qm", "docs");
    store.json.put("constraints", { ...mkConstraint({ id: "con_old" }), status: "retired" });
    write();
    assert.equal(git("status", "--porcelain", "--", "AGENTS.md"), "");
    write(true);
    assert.match(git("status", "--porcelain", "--", "AGENTS.md"), /AGENTS/);
  } finally { cleanup(); }
});
