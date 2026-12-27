import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hunchCliArgs } from "./cli-invocation.js";
import { ATTR_LINES } from "../src/integrations/mergeDriver.js";
import { memoryStranded } from "../src/integrations/gitFootprint.js";
import { preCommitFoldMissing } from "../src/integrations/hooks.js";
import { foldHeldCaptures } from "../src/integrations/sync.js";
import { installClaudeHooks } from "../src/integrations/scaffold.js";
import { claudeHookLauncherCommand } from "../src/integrations/hookLauncher.js";
import { hunchPaths } from "../src/core/paths.js";
import type { Decision } from "../src/core/types.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { prov } from "./helpers.js";
import { isolatedCliEnv, tempDir, tidyUp } from "./fixtures.js";

/** Git never copies .git/hooks on a clone. The project's own assistant hooks do travel, so the
 *  first session in a fresh clone puts the Git hooks there; without them saved memory never leaves. */
function bed(t: { after: (f: () => void) => void }, own = true) {
  const dir = tempDir("hunch-clone-hooks-"); tidyUp(t, dir);
  const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(dir), XDG_CONFIG_HOME: join(dir, "cfg"), HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_BY_PLUGIN: "", CI: "" };
  delete env.HUNCH_SYNC;
  const git = (cwd: string, ...a: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...a], { cwd, env, encoding: "utf8" });
  const put = (file: string, text: string): void => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  const first = join(dir, "first"), clone = join(dir, "clone");
  put(join(first, "a.js"), "export const a = 1;\n");
  put(join(first, ".hunch/config.json"), '{"auto_commit": "next-commit"}\n');
  put(join(first, ".hunch/manifest.json"), "{}\n");
  put(join(first, ".gitignore"), ".hunch-cache/\n"); put(join(first, ".gitattributes"), ATTR_LINES.join("\n") + "\n");
  if (own) put(join(first, ".claude/settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "npx -y @davesheffer/hunch@2.3.0 hook --provider claude" }] }] } }));
  git(first, "init", "-q", "-b", "main"); git(first, "add", "-A"); git(first, "commit", "-qm", "a");
  git(dir, "clone", "-q", first, clone);
  const start = (extra: NodeJS.ProcessEnv = {}, root = clone): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: root, encoding: "utf8", env: { ...env, ...extra }, input: JSON.stringify({ session_id: randomUUID(), cwd: root, hook_event_name: "SessionStart", source: "startup" }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const hook = (name: string, root = clone): string => { const f = join(root, ".git/hooks", name); return existsSync(f) ? readFileSync(f, "utf8") : ""; };
  /** A rule in the last answer, as Hunch asks for it: saved when the turn ends. */
  const saveRule = (extra: NodeJS.ProcessEnv = {}): void => {
    const r = spawnSync(process.execPath, hunchCliArgs("record-constraint", "ZZ prices are whole cents", "--scope", "a.js"), { cwd: clone, encoding: "utf8", env: { ...env, ...extra } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  const before = (command: string, extra: NodeJS.ProcessEnv = {}): void => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: clone, encoding: "utf8", env: { ...env, ...extra }, input: JSON.stringify({ session_id: randomUUID(), cwd: clone, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }) });
    assert.equal(r.status, 0, r.stderr);
  };
  return { dir, clone, git, put, start, hook, saveRule, before };
}

test("the first session in a fresh clone adds Hunch's Git hooks, says so once, and saved memory goes with the next commit", { timeout: 120_000 }, (t) => {
  const { clone, git, put, start, hook, saveRule } = bed(t);
  put(join(clone, ".git/hooks/pre-commit"), "#!/bin/sh\necho mine\n");
  assert.match(start(), /Git hooks/);
  assert.match(hook("pre-commit"), /echo mine[^]*hunch pre-commit/, "the person's own hook stays");
  for (const name of ["post-commit", "post-merge", "post-checkout"]) assert.match(hook(name), /hunch/, name);
  assert.match(git(clone, "config", "merge.hunch.driver"), /merge-driver/);
  assert.equal(git(clone, "status", "--porcelain"), "", "nothing in the project itself changes");
  assert.doesNotMatch(start(), /Git hooks/, "said once");
  put(join(clone, "a.js"), "export const a = 2;\n");
  saveRule();
  git(clone, "commit", "-qam", "b");
  assert.match(git(clone, "show", "--name-only", "--format="), /\.hunch\/constraints\/con_/, "the rule went along");
  // Taken out by hand: they stay out.
  rmSync(join(clone, ".git/hooks/post-commit"));
  start();
  assert.equal(hook("post-commit"), "");
  // The project moved on to another version: the hooks that are there follow, a removed one stays out.
  const old = hook("post-merge").replace(/^(\s*\(?\s*(?:HUNCH_SYNC=1 )?)(?:npx tsx |"[^"]*" )+(grounding|repair-provenance)/gm, '$1"/usr/bin/node" "/home/x/.npm/_npx/0a1b/node_modules/@davesheffer/hunch/dist/cli/index.js" $2');
  assert.match(old, /_npx/);
  put(join(clone, ".git/hooks/post-merge"), old);
  put(join(clone, ".git/hunch/git-hooks.json"), '{"version":"0.0.1"}');
  assert.doesNotMatch(start(), /Git hooks/);
  assert.doesNotMatch(hook("post-merge"), /_npx/);
  assert.equal(hook("post-commit"), "");
});

test("no Git hooks are added by the plugin, on a CI machine, or in a project without hooks of its own", { timeout: 120_000 }, (t) => {
  const { clone, start, hook } = bed(t);
  start({ HUNCH_BY_PLUGIN: "1" }); assert.equal(hook("post-commit"), "");
  start({ CI: "true" }); assert.equal(hook("post-commit"), "");
  const bare = bed(t, false);
  bare.start(); assert.equal(bare.hook("post-commit"), "");
});

test("without Git hooks, saved memory joins the commit the assistant is about to make, and no other command", { timeout: 120_000 }, (t) => {
  const { clone, git, put, before, saveRule } = bed(t, false), plugin = { HUNCH_BY_PLUGIN: "1" };
  saveRule(plugin);
  put(join(clone, "a.js"), "export const a = 2;\n");
  before("git status; echo commit", plugin);
  assert.equal(git(clone, "diff", "--cached", "--name-only"), "");
  before("git -C . add a.js && git commit -m b", plugin);
  assert.match(git(clone, "diff", "--cached", "--name-only"), /^\.hunch\/constraints\/con_\w+\.json$/m);
  assert.doesNotMatch(git(clone, "diff", "--cached", "--name-only"), /a\.js/, "the person's own files are left alone");
});

test("the settings `hunch init` writes for Claude Code count as the project's own hooks", { timeout: 120_000 }, (t) => {
  const { clone, start, hook, before, git, put, saveRule } = bed(t, false);
  installClaudeHooks(clone, claudeHookLauncherCommand("2.2.0"));
  assert.doesNotMatch(readFileSync(join(clone, ".claude/settings.json"), "utf8"), /--provider/);
  assert.match(start(), /Git hooks/);
  assert.match(hook("pre-commit"), /hunch/);
  // Node was upgraded: the hooks name a file that is gone. Nothing is blocked, and it is said.
  const gone = (text: string): string => text.replaceAll(JSON.stringify(process.execPath), '"/opt/old/bin/node"').replace(/npx tsx (?=")/g, '"/opt/old/bin/node" ').replace(/if (\[ -e [^\n]*\]; then)/, 'if [ -e "/opt/old/bin/node" ] && $1').replace(/&& HUNCH_FOLDED=1 \|\| true/, "|| exit $?");
  for (const name of ["pre-commit", "post-commit", "post-merge", "post-checkout"]) put(join(clone, ".git/hooks", name), gone(hook(name)));
  put(join(clone, ".git/hunch/git-hooks.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(clone, ".git/hunch/git-hooks.json"), "utf8")) as object, runs: ["/opt/old/bin/node"] }));
  saveRule();
  put(join(clone, "a.js"), "export const a = 3;\n");
  const r = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "-qam", "c"], { cwd: clone, encoding: "utf8", env: { ...process.env, HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_BY_PLUGIN: "", CI: "" } });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /Hunch did not check this commit/);
  // The assistant's own commit carries the rule along meanwhile, and the next session repairs the hooks.
  before("git commit -m d");
  assert.match(git(clone, "diff", "--cached", "--name-only"), /con_\w+\.json/, JSON.stringify({ status: git(clone, "status", "--porcelain"), stranded: memoryStranded(clone), missing: preCommitFoldMissing(clone), fold: foldHeldCaptures(join(clone, ".hunch")), hook: hook("pre-commit") }));
  start();
  assert.doesNotMatch(hook("pre-commit") + hook("post-commit") + hook("post-merge") + hook("post-checkout"), /\/opt\/old/);
});

test("a commit of chosen files takes saved memory along, and leaves nothing half staged", { timeout: 120_000 }, (t) => {
  const { clone, git, put, start, saveRule } = bed(t);
  start(); saveRule();
  put(join(clone, "a.js"), "export const a = 2;\n"); put(join(clone, "b.js"), "export const b = 2;\n");
  git(clone, "add", "b.js");
  git(clone, "commit", "-qm", "only a", "--", "a.js");
  const files = git(clone, "show", "--name-only", "--format=").trim().split("\n");
  assert.equal(files.length, 2); assert.match(files.join(" "), /\.hunch\/constraints\/con_\w+\.json a\.js/);
  assert.equal(git(clone, "status", "--porcelain").trim(), "A  b.js");
});

test("whoever reads what git says about a commit doesn't wait for Hunch", { timeout: 120_000 }, (t) => {
  const { clone, put, start, dir, hook } = bed(t);
  start();
  const slow = (text: string): string => text.replace(/^(\s*\( )(.*) sync --from-hook/m, "$1sleep 20; $2 sync --from-hook");
  put(join(clone, ".git/hooks/post-commit"), slow(hook("post-commit")));
  assert.match(hook("post-commit"), /sleep 20/);
  put(join(clone, "a.js"), "export const a = 2;\n");
  const from = Date.now();
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "-am", "b"], { cwd: clone, encoding: "utf8", env: { ...isolatedCliEnv(dir), HUNCH_SYNC: undefined } });
  assert.ok(Date.now() - from < 15_000, `${Date.now() - from} ms`);
});

test("hunch sync typed in a fresh clone adds the Git hooks and brings the instruction files up to date, instead of naming a command", { timeout: 120_000 }, (t) => {
  const { clone, dir, git, put, hook } = bed(t);
  put(join(clone, "AGENTS.md"), "# Ours\n\n<!-- hunch:start -->\nold text\n<!-- hunch:end -->\n");
  git(clone, "add", "-A"); git(clone, "commit", "-qm", "docs");
  const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(dir), XDG_CONFIG_HOME: join(dir, "cfg"), HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_BY_PLUGIN: "", CI: "" };
  const sync = (): string => { const r = spawnSync(process.execPath, hunchCliArgs("sync"), { cwd: clone, encoding: "utf8", env }); assert.equal(r.status, 0, r.stderr); return r.stdout + r.stderr; };
  const first = sync();
  assert.match(first, /✓ Added Hunch's Git hooks to this copy/);
  assert.match(hook("pre-commit"), /hunch pre-commit/);
  assert.match(first, /✓ Updated AGENTS\.md/);
  assert.doesNotMatch(first, /hunch grounding/);
  assert.match(readFileSync(join(clone, "AGENTS.md"), "utf8"), /^# Ours\n[^]*hunch_/);
  git(clone, "add", "-A"); git(clone, "commit", "-qm", "docs again");
  const store = new HunchStore(hunchPaths(clone));
  store.json.put("decisions", {
    id: "dec_aaaaaaaaaa", title: "Cache in memory", status: "accepted", context: "", decision: "", consequences: [], alternatives_rejected: [], supersedes: null, superseded_by: null,
    related_files: [], related_components: [], related_bugs: [], commit: null, provenance: prov(), date: new Date().toISOString(),
  } as unknown as Decision);
  store.close();
  assert.match(sync(), /✓ Everything is in order\n$/, "one more record in the count is no reason to change the file");
});
