/** A sparse checkout leaves `.hunch/` out. That is not "no memory", and nothing is set up over it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hunchCliArgs } from "./cli-invocation.js";
import { isolatedCliEnv, tempDir, tidyUp } from "./fixtures.js";

function clones(t: Parameters<typeof tidyUp>[0]) {
  const dir = tempDir("hunch-sparse-");
  tidyUp(t, dir);
  const env = isolatedCliEnv({ HUNCH_SYNTH_PROVIDER: "deterministic", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env, stdio: ["ignore", "pipe", "ignore"] }).trim();
  const hunch = (cwd: string, ...args: string[]) => { const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env, encoding: "utf8", input: "" }); return { status: r.status, out: r.stdout + r.stderr }; };
  const up = join(dir, "up");
  mkdirSync(join(up, "src"), { recursive: true });
  git(dir, "init", "-q", "up");
  writeFileSync(join(up, "src/a.ts"), "export const a = 1;\n");
  writeFileSync(join(up, "README.md"), "# Up\n");
  assert.equal(hunch(up, "init", "--no-index", "--no-providers").status, 0);
  writeFileSync(join(up, ".hunch/config.json"), JSON.stringify({ firmness: "strict", index: "local", auto_commit: true }, null, 2) + "\n");
  assert.equal(hunch(up, "new", "constraint", "--text", "TEAMRULE keep it small", "--file", "src/a.ts").status, 0);
  git(up, "add", "-A"); git(up, "commit", "-qm", "all", "--no-verify");
  return { dir, git, hunch, up };
}

test("hunch says the memory is left out and writes nothing; init brings it in as it is", { timeout: 240_000 }, (t) => {
  const { dir, git, hunch, up } = clones(t);
  for (const [name, cone] of [["cone", true], ["patterns", false]] as const) {
    git(dir, "clone", "-q", ...(cone ? ["--sparse"] : []), up, name);
    const at = join(dir, name);
    if (!cone) git(at, "sparse-checkout", "set", "--no-cone", "/src/");
    assert.ok(!existsSync(join(at, ".hunch")), "the premise");
    for (const args of cone ? [[], ["why", "src/a.ts"], ["new", "constraint", "--text", "written nowhere"]] : [["why", "src/a.ts"]]) {
      const r = hunch(at, ...args);
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /sparse checkout leaves it out.*git sparse-checkout add .*\.hunch/);
      assert.ok(!existsSync(join(at, ".hunch/config.json")), args.join(" "));
    }
    const mcp = spawnSync(process.execPath, hunchCliArgs("mcp"), { cwd: at, encoding: "utf8", input: `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } } })}\n`, timeout: 60_000 });
    assert.match(mcp.stdout, /sparse checkout leaves it out/);
    const init = hunch(at, "init", "--no-index", "--no-providers");
    assert.equal(init.status, 0, init.out);
    assert.match(init.out, /Added to it: \.hunch/);
    assert.equal(git(at, "diff", "--", ".hunch"), "", "the team's settings stay as they are");
    assert.match(hunch(at, "why", "src/a.ts").out, /TEAMRULE/);
  }
});

test("where Git can't bring it in, init says how and changes nothing", { timeout: 120_000 }, (t) => {
  const { dir, git, hunch, up } = clones(t);
  git(dir, "clone", "-q", "--sparse", up, "stuck");
  const at = join(dir, "stuck");
  writeFileSync(join(at, ".git/info/sparse-checkout.lock"), "");
  const r = hunch(at, "init");
  assert.equal(r.status, 1);
  assert.match(r.out, /To bring it in: git sparse-checkout add/);
  assert.equal(git(at, "status", "--porcelain"), "");
});
