/** Memory kept outside the code repository: whoever reads it is told once that it stays out of
 *  commits and PRs, and a PR-shaped answer says so every time (integrations/keepOut.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { mkConstraint } from "./helpers.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths, hunchPathsForDir } from "../src/core/paths.js";

const LINE = /kept outside this repository/;

test("overlay memory carries the keep-out line once per session, and on every PR-shaped answer; public memory never", { timeout: 180_000 }, async () => {
  const base = tempDir("hunch-keepout-");
  const root = join(base, "code"), overlay = join(base, "memory", ".hunch");
  const env = { ...isolatedCliEnv(base), HUNCH_PRIVATE_DIR: overlay, HUNCH_DAEMON: "0" };
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", env });
  const session = randomUUID();
  const edit = (file: string): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), {
      cwd: root, encoding: "utf8", env,
      input: JSON.stringify({ hook_event_name: "PreToolUse", session_id: session, prompt_id: "p", cwd: root, tool_name: "Edit", tool_input: { file_path: join(root, file), old_string: "1", new_string: "2" } }),
    });
    return r.stdout;
  };
  let client: Client | undefined;
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, ".hunch"), { recursive: true });
    execFileSync("git", ["init", "-q", join(base, "memory")]);
    git("init", "-q");
    for (const f of ["open", "a", "b"]) writeFileSync(join(root, "src", `${f}.ts`), "export const x = 1;\n");
    const pub = new HunchStore(hunchPaths(root));
    pub.json.ensureDirs();
    pub.json.put("constraints", mkConstraint({ id: "con_open", statement: "Public rule", scope: ["src/open.ts"], severity: "blocking" }));
    pub.close();
    const priv = new HunchStore(hunchPathsForDir(overlay));
    priv.json.ensureDirs();
    for (const f of ["a", "b"]) priv.json.put("constraints", mkConstraint({ id: `con_priv_${f}`, statement: `Secret rule ${f}`, scope: [`src/${f}.ts`], severity: "blocking" }));
    priv.close();
    git("add", "-A");
    git("commit", "-qm", "init");

    const open = edit("src/open.ts");
    assert.match(open, /Public rule/);
    assert.doesNotMatch(open, LINE);
    const first = edit("src/a.ts");
    assert.match(first, /Secret rule a/);
    assert.equal(first.split("kept outside this repository").length, 2);
    const second = edit("src/b.ts");
    assert.match(second, /Secret rule b/);
    assert.doesNotMatch(second, LINE, "said once per session");

    writeFileSync(join(root, "src/a.ts"), "export const x = 2;\n");
    git("add", "-A");
    const check = (...args: string[]): string => spawnSync(process.execPath, hunchCliArgs("check", "--staged", "--format", "markdown", ...args), { cwd: root, encoding: "utf8", env }).stdout;
    assert.match(check(), /Secret rule a[\s\S]*kept outside this repository/);
    assert.doesNotMatch(check("--public-only"), /Secret|kept outside/);

    client = new Client({ name: "keep-out-test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: hunchCliArgs("mcp"), cwd: root, env: env as Record<string, string> }));
    const call = async (name: string, args: Record<string, unknown>): Promise<string> => ((await client!.callTool({ name, arguments: args })).content as Array<{ text: string }>).map((c) => c.text).join("\n");
    const mine = await call("hunch_why", { target: "con_open" });
    assert.doesNotMatch(mine, LINE);
    assert.doesNotMatch(mine, /Private/);
    assert.match(await call("hunch_why", { target: "con_priv_a" }), LINE);
    const again = await call("hunch_check_constraints", { scope: "src/open.ts, src/b.ts" });
    assert.doesNotMatch(again, LINE);
    assert.match(again, /con_open[\s\S]*\nPrivate, not in this repository's memory: con_priv_b\.$/, "which of them are private is said each time");
    assert.match(await call("hunch_merge_verdict", {}), LINE);
    assert.match(await call("hunch_merge_verdict", {}), LINE);
  } finally {
    await client?.close();
    cleanupDir(base);
  }
});
