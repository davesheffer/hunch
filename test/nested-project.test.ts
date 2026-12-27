/** A submodule or nested repository with its own memory is answered from it, also from the project around it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { nestedProjects } from "../src/core/nestedProject.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { closeFirst, isolatedCliEnv, tempDir, tidyUp } from "./fixtures.js";

const rule = (id: string, statement: string, scope: string[], extra: Record<string, unknown> = {}) => ({
  id, type: "correctness", statement, scope, severity: "warning", enforcement: "advisory_v1", match: null, forbids: null, rationale: "it broke", source_decision: null,
  violations: [], status: "active", valid_from: "2026-01-01T00:00:00Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] }, ...extra,
});
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "protocol.file.allow=always", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "ignore" });
function project(root: string, rules: object[], config: object = {}) {
  mkdirSync(join(root, "src"), { recursive: true });
  git(root, "init", "-q");
  writeFileSync(join(root, "src/l.ts"), "export const l = 1;\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  for (const r of rules) store.json.put("constraints", r as never);
  store.close();
  writeFileSync(join(root, ".hunch/config.json"), JSON.stringify(config));
  git(root, "add", "-A"); git(root, "commit", "-qm", "init");
}

test("an edit, a command and a question about a submodule reach its own memory", { timeout: 240_000 }, async (t) => {
  const dir = realpathSync(tempDir("hunch-nested-"));
  tidyUp(t, dir);
  const lib = join(dir, "lib"), main = join(dir, "main"), sub = join(main, "vendor/lib");
  project(lib, [rule("con_aaaaaaaaa1", "Never import moment here", ["src/**"], { severity: "blocking", forbids: { deps: ["moment"], symbols: [], patterns: [] } }), rule("con_aaaaaaaaa2", "LIBRULE keep dates in UTC", ["src/l.ts"])], { firmness: "strict" });
  project(main, [rule("con_aaaaaaaaa3", "MAINRULE vendored code is changed upstream first", ["vendor/**"]), rule("con_aaaaaaaaa4", "OWNRULE of the main project", ["src/l.ts"])]);
  git(main, "submodule", "add", "-q", lib, "vendor/lib");
  const plain = join(main, "vendor/plain");
  mkdirSync(plain); git(plain, "init", "-q"); writeFileSync(join(plain, "a.ts"), "1\n");
  mkdirSync(join(dir, "tmp"));
  // Windows deletes no folder that a hook's background process still works in.
  const env = isolatedCliEnv({ ...(process.platform === "win32" ? { HUNCH_HOOK_DAEMON: "0" } : {}), TMPDIR: join(dir, "tmp"), TMP: join(dir, "tmp"), TEMP: join(dir, "tmp"), HUNCH_SYNTH_PROVIDER: "deterministic", CLAUDE_PROJECT_DIR: main });
  let calls = 0;
  const hook = (event: Record<string, unknown>, more: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): Record<string, any> | null => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: more.cwd ?? main, env: { ...env, ...more.env }, encoding: "utf8", input: JSON.stringify({ cwd: main, session_id: "s1", prompt_id: "p1", tool_use_id: `u${calls++}`, ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null; // one answer, never two
  };
  const write = (file_path: string, content: string) => ({ hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path, content } });
  const told = (r: Record<string, any> | null): string => r?.hookSpecificOutput?.additionalContext ?? "";

  const denied = hook(write(join(sub, "src/l.ts"), 'import m from "moment";\n'));
  assert.equal(denied?.hookSpecificOutput.permissionDecision, "deny");
  assert.match(denied!.hookSpecificOutput.permissionDecisionReason, /Never import moment here/);

  const own = hook(write("src/l.ts", "export const l = 2;\n"));
  assert.match(told(own), /OWNRULE/);
  assert.doesNotMatch(told(own), /LIBRULE/);
  const both = told(hook(write("vendor/lib/src/l.ts", "export const l = 2;\n")));
  assert.match(both, /vendor\/lib has its own memory/);
  assert.match(both, /LIBRULE/, "the same file name in the project itself is no reason for silence");
  assert.match(both, /MAINRULE/, "what the main project says about the submodule still holds");

  // The plugin answers for the submodule too: one of the two speaks.
  const once = { ...write(join(sub, "src/other.ts"), "export const o = 1;\n"), tool_use_id: "same" };
  assert.match(told(hook(once)), /own memory/);
  assert.equal(hook(once, { cwd: sub, env: { HUNCH_BY_PLUGIN: "1" } }), null);

  hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "cd vendor/lib && node gen.js" } });
  writeFileSync(join(sub, "src/gen.ts"), 'import m from "moment";\nexport const g = m;\n');
  const ran = hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "cd vendor/lib && node gen.js" }, tool_response: { stdout: "", stderr: "" } });
  assert.equal(ran?.decision, "block");
  assert.match(ran!.reason, /Never import moment here/);

  assert.equal(hook(write(join(plain, "a.ts"), "2\n"))?.hookSpecificOutput.additionalContext.includes("own memory"), false);

  const client = new Client({ name: "nested", version: "1" });
  closeFirst(t, () => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: hunchCliArgs("mcp"), cwd: main, env: env as Record<string, string>, stderr: "ignore" }));
  const call = async (name: string, args: Record<string, unknown>) => JSON.stringify((await client.callTool({ name, arguments: args })).content);
  for (const [name, args] of [["hunch_check_constraints", { scope: "vendor/lib/src/l.ts" }], ["hunch_why", { target: join(sub, "src/l.ts") }], ["hunch_context", { target: "vendor/lib/src/l.ts" }]] as const) {
    const said = await call(name, args);
    assert.match(said, /LIBRULE/, name); assert.match(said, /MAINRULE/, name);
  }
  assert.doesNotMatch(await call("hunch_check_constraints", { scope: "src/l.ts" }), /LIBRULE/);
  const why = spawnSync(process.execPath, hunchCliArgs("why", "vendor/lib/src/l.ts"), { cwd: main, env, encoding: "utf8" });
  assert.match(why.stdout, /LIBRULE/); assert.match(why.stdout, /MAINRULE/);
});

test("which events are about a nested project", (t) => {
  const root = realpathSync(tempDir("hunch-nested-"));
  tidyUp(t, root);
  const put = (f: string, text = "") => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text); };
  put("src/a.ts"); mkdirSync(join(root, ".git"));
  put("lib/.git", "gitdir: ../.git/modules/lib\n"); put("lib/.hunch/config.json", "{}"); put("lib/src/a.ts");
  put("tree/.git", `gitdir: ${root}/.git/worktrees/tree\n`); put("tree/.hunch/config.json", "{}");
  put("bare/.git", "gitdir: ../.git/modules/bare\n");
  put("out/.git", "gitdir: x\n"); put("out/.hunch/config.json", "{}"); put("out/.hunch-removed");
  put("pkg/.hunch/config.json", "{}");
  mkdirSync(join(root, "theirs", ".git"), { recursive: true }); put("theirs/.hunch/config.json", "{}");
  mkdirSync(join(root, "own", ".git", "hunch"), { recursive: true }); put("own/.hunch/config.json", "{}");
  const edit = (path: string) => nestedProjects(root, { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(root, path) } } as never);
  const shell = (command: string, cwd = root, event = "PostToolUse") => nestedProjects(root, { hook_event_name: event, tool_name: "Bash", cwd, tool_input: { command } } as never);
  const lib = [join(root, "lib")];
  assert.deepEqual(edit("lib/src/new/b.ts"), lib);
  for (const p of ["src/a.ts", "tree/a.ts", "bare/a.ts", "out/a.ts", "pkg/a.ts", "theirs/a.ts", "../else/a.ts"]) assert.deepEqual(edit(p), [], p);
  assert.deepEqual(edit("own/a.ts"), [join(root, "own")], "Hunch was used in it on this computer");
  for (const c of ["cd lib && npm i lodash", "git -C lib commit -m x", "cat ./lib/src/a.ts", "(cd lib; make)"]) assert.deepEqual(shell(c), lib, c);
  assert.deepEqual(shell("npm test", join(root, "lib")), lib);
  assert.deepEqual(shell("npm test && git status"), []);
  assert.deepEqual(shell("cat lib/src/a.ts", root, "PreToolUse"), [], "looking is answered after it");
});
