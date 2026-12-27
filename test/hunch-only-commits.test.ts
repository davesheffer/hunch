/** Setting Hunch up, updating it and moving its memory are nobody's decision, for every
 *  assistant's files; the person's own change in the same commit or file still is. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { syncCommit, type SyncResult } from "../src/synthesis/synthesize.js";

test("install, update and migrate commits make no decision; the person's part of the same files does", async (t) => {
  const root = tempDir("hunch-only-");
  t.after(() => cleanupDir(root));
  const home = tempDir("hunch-only-home-");
  t.after(() => cleanupDir(home));
  const env = { ...process.env, HOME: home, USERPROFILE: home, HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_SYNC: "0",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" };
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, "-c", "core.hooksPath=/dev/null", ...args], { env, encoding: "utf8" }).trim();
  const put = (file: string, text: string): void => writeFileSync(join(root, file), text);
  const read = (file: string): string => readFileSync(join(root, file), "utf8");
  const commit = (...message: string[]): string => { git("add", "-A"); git("commit", "-q", ...message.flatMap((m) => ["-m", m])); return git("rev-parse", "HEAD"); };
  const capture = async (sha: string): Promise<SyncResult> => {
    const s = new HunchStore(hunchPaths(root));
    try { s.json.ensureDirs(); return await syncCommit(s, root, sha, { localOnly: true }); } finally { s.close(); }
  };
  const skipped = async (sha: string, what: string): Promise<void> => { const r = await capture(sha); assert.equal(r.status, "skipped", `${what}: ${JSON.stringify(r.decision?.related_files)}`); assert.doesNotMatch(r.reason ?? "", /a small change/, what); };

  git("init", "-q", "-b", "main");
  put("a.ts", "export const a = 1;\n");
  put(".gitignore", "node_modules\n");
  commit("feat: start");
  const init = spawnSync(process.execPath, hunchCliArgs("init", "--all-assistants", "--no-index"), { cwd: root, env, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  await skipped(commit("chore: add the memory tool"), "install");
  const files = git("show", "--name-only", "--format=", "HEAD").split("\n").filter((f) => !f.startsWith(".hunch/"));
  for (const dir of [".claude", ".codex", ".cursor", ".vscode", ".windsurf", ".devin", ".agents", ".github"]) assert.ok(files.some((f) => f.startsWith(`${dir}/`)), dir);

  // What `hunch update` rewrites: the launcher in every config, and the generated docs.
  for (const f of files.filter((x) => x.includes("json") || x.includes("toml"))) put(f, read(f).replaceAll("cli/index.ts", "cli/index.js"));
  for (const f of files.filter((x) => /\.mdc?$/.test(x))) put(f, read(f).replaceAll("engineering memory", "project memory").replaceAll("Engineering Memory", "Project Memory"));
  await skipped(commit("chore: update the memory tool"), "update");

  // Memory moved to its own repository: records and docs only.
  put(".hunch/team.json", "{}\n");
  if (existsSync(join(root, ".hunch/manifest.json"))) rmSync(join(root, ".hunch/manifest.json"));
  put("CLAUDE.md", read("CLAUDE.md").replace("**0 decisions", "**7 decisions"));
  put(".gitignore", read(".gitignore").replace(".hunch-private/", ".hunch-private/\n.hunch-else/"));
  await skipped(commit("chore: move the memory"), "migrate");

  // The person's own words in the same file.
  put("CLAUDE.md", `${read("CLAUDE.md")}\n## House rules\nAlways write the changelog first.\n`);
  assert.notEqual((await capture(commit("docs: house rules for the assistants", "Releases went out without a line about what changed."))).status, "skipped");

  // Code beside refreshed docs: a decision, and the docs are not its files.
  put("CLAUDE.md", read("CLAUDE.md").replace("**7 decisions", "**8 decisions"));
  put("a.ts", "import stripe from 'stripe';\nexport const a = () => stripe;\nexport const pay = () => a();\n");
  const both = await capture(commit("feat: pay with stripe because it is simple"));
  assert.deepEqual(both.decision?.related_files, ["a.ts"]);
});
