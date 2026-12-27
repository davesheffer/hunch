/** In a package of a monorepo a path means the file there, also when it is saved or asked about. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { callerPath, textFromFolder } from "../src/core/callerPath.js";
import { callerArgs } from "../src/mcp/callerArgs.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { closeFirst, isolatedCliEnv, tempDir, tidyUp } from "./fixtures.js";

function monorepo(t: Parameters<typeof tidyUp>[0]) {
  const root = tempDir("hunch-mono-");
  tidyUp(t, root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const f of ["packages/api/src/config.ts", "packages/api/src/both.ts", "packages/api/Dockerfile", "packages/web/src/config.ts", "src/both.ts", "src/top.ts", "tools/run.ts", ".hunch/config.json"]) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), f.endsWith(".json") ? "{}" : "export const a = 1;\n");
  }
  return { root, api: join(root, "packages", "api"), web: join(root, "packages", "web") };
}

test("a path is the one in the caller's folder, unless it is only at the top", (t) => {
  const { root, api, web } = monorepo(t);
  const said = (p: string, folder: string | undefined = api, as?: "file" | "scope" | "any") => callerPath(p, { root, folder }, as).path;
  assert.equal(said("src/config.ts"), "packages/api/src/config.ts");
  assert.equal(said("./src/config.ts"), "packages/api/src/config.ts");
  assert.equal(said("src\\config.ts"), "packages/api/src/config.ts");
  assert.equal(said("../web/src/config.ts"), "packages/web/src/config.ts");
  assert.equal(said("src/**"), "packages/api/src/**");
  assert.equal(said("src"), "packages/api/src");
  assert.equal(said("src/new.ts"), "packages/api/src/new.ts");
  assert.equal(said("src/new.ts", web), "packages/web/src/new.ts");
  assert.equal(said("Dockerfile", api, "any"), "packages/api/Dockerfile");
  assert.deepEqual(callerPath("src/both.ts", { root, folder: api }), { path: "packages/api/src/both.ts", also: "../../src/both.ts" });
  assert.equal(said("../../src/both.ts"), "src/both.ts", "and the way to say the other one works");
  for (const p of ["src/top.ts", "tools/**", "tools/new.ts", "packages/api/src/config.ts", "packages/web/new.ts", "**", "**/*.ts", "*.ts", "nowhere/x.ts", "../../../outside.ts", join(root, "src/top.ts"), "C:/x/y.ts"]) assert.equal(said(p), p);
  for (const p of ["src", "config", "auth-transport", "Foo.bar", "dec_0123456789"]) assert.equal(said(p, api, "any"), p, "may be a symbol or a topic");
  assert.equal(said("chargeCard", api, "scope"), "chargeCard");
  for (const folder of [undefined, root, dirname(root), "relative"]) assert.equal(callerPath("src/config.ts", { root, folder }).path, "src/config.ts");
  assert.equal(textFromFolder("change src/config.ts, then (src/top.ts) and e.g. src/config.ts.", { root, folder: api }), "change packages/api/src/config.ts, then (src/top.ts) and e.g. packages/api/src/config.ts.");
  assert.deepEqual(callerArgs({ decision: { title: "src/config.ts", related_files: ["src/config.ts"] }, target: "slow src/config.ts", scope: "src/config.ts, tools/run.ts" }, { root, folder: api }).args,
    { decision: { title: "src/config.ts", related_files: ["packages/api/src/config.ts"] }, target: "slow packages/api/src/config.ts", scope: "packages/api/src/config.ts, tools/run.ts" });
});

test("rules said, typed and recorded in a package are about its files, and asking there finds them", { timeout: 180_000 }, async (t) => {
  const { root, api, web } = monorepo(t);
  const env = isolatedCliEnv({ HUNCH_SYNTH_PROVIDER: "deterministic" });
  const cli = (cwd: string, args: string[], input?: string) => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env, encoding: "utf8", input });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout + r.stderr;
  };
  const scopeOf = (statement: string): string[] => {
    const dir = join(root, ".hunch/constraints");
    return readdirSync(dir).filter((f) => f.startsWith("con_")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))).find((c) => c.statement === statement)?.scope;
  };
  cli(api, ["new", "constraint", "--text", "APIRULE keep it small", "--file", "src/config.ts"]);
  assert.deepEqual(scopeOf("APIRULE keep it small"), ["packages/api/src/config.ts"]);
  assert.match(cli(api, ["record-constraint", "GLOBRULE no globals", "--scope", "src/**,tools/run.ts"]), /top of the repository has the same name/);
  assert.deepEqual(scopeOf("GLOBRULE no globals"), ["packages/api/src/**", "tools/run.ts"]);
  assert.match(cli(api, ["why", "src/config.ts"]), /APIRULE/);
  assert.doesNotMatch(cli(web, ["why", "src/config.ts"]), /APIRULE/);

  const session_id = randomUUID();
  const hook = (cwd: string, event: Record<string, unknown>) => cli(cwd, ["hook", "--provider", "claude"], JSON.stringify({ cwd, session_id, prompt_id: "p1", ...event }));
  hook(api, { hook_event_name: "Stop", last_assistant_message: "Done.\n\nHunch rule: Always keep prices in cents. (src/config.ts)" });
  assert.deepEqual(scopeOf("Always keep prices in cents."), ["packages/api/src/config.ts"]);
  hook(root, { hook_event_name: "Stop", last_assistant_message: "Hunch rule: Keep the web colours in one place. (packages/web/src/config.ts)" });
  assert.match(hook(web, { hook_event_name: "UserPromptSubmit", prompt: "change src/config.ts" }), /web colours/);

  const client = new Client({ name: "caller-path", version: "1" });
  closeFirst(t, () => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: hunchCliArgs("mcp"), cwd: api, env: env as Record<string, string>, stderr: "ignore" }));
  const call = async (name: string, args: Record<string, unknown>) => JSON.stringify((await client.callTool({ name, arguments: args })).content);
  assert.match(await call("hunch_record_correction", { rule: "Never log tokens in the config", scope_hint_file: "src/config.ts" }), /packages\/api\/src\/config\.ts/);
  assert.match(await call("hunch_check_constraints", { scope: "src/config.ts" }), /APIRULE/);
  assert.match(await call("hunch_why", { target: "src/config.ts", cwd: web }), /web colours/);
  assert.doesNotMatch(await call("hunch_why", { target: "src/config.ts", cwd: root }), /APIRULE.*web colours/s);
  assert.match(await call("hunch_check_constraints", { scope: "src/both.ts" }), /GLOBRULE.*Taken from the folder you are in/s);
});
