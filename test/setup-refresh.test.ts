import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ciWorkflowYaml, refreshCiWorkflows } from "../src/integrations/ciAction.js";
import { inspectIntegrations, repairIntegrationPins } from "../src/integrations/health.js";
import { HOOK_LAUNCHER_FILE, claudeHookLauncherCommand, renderHookLauncher } from "../src/integrations/hookLauncher.js";
import { hookReport, installPostCommitHook, installPreCommitHook, refreshGitHooks } from "../src/integrations/hooks.js";
import { installClaudeHooks, refreshSlashCommands, writeMcpJson, writeSlashCommands } from "../src/integrations/scaffold.js";
import { writeCursorHooks } from "../src/integrations/providers.js";
import { applyUninstall, planUninstall } from "../src/integrations/uninstall.js";
import { HUNCH_VERSION } from "../src/core/version.js";

const OLD = "1.63.0";
const npx = `npx -y --package=hunch-exact@npm:@davesheffer/hunch@${OLD} hunch hook`;
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "hunch-setup-refresh-"));
  const read = (file: string): string => readFileSync(join(root, file), "utf8");
  const write = (file: string, text: string): void => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  return { root, read, write, cleanup: () => cleanupDir(root) };
}
const commands = (settings: string): string[] => Object.values((JSON.parse(settings) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }).hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));

test("update turns npx hook commands into the fast launcher, and writes the launcher", () => {
  const f = fixture();
  try {
    writeMcpJson(f.root, { command: "npx", args: ["-y", `--package=hunch-exact@npm:@davesheffer/hunch@${OLD}`, "hunch"] });
    installClaudeHooks(f.root, npx);
    const settings = JSON.parse(f.read(".claude/settings.json"));
    settings.hooks.PreToolUse.push({ matcher: "Bash", hooks: [{ type: "command", command: "node my-guard.js", timeout: 15 }] });
    f.write(".claude/settings.json", JSON.stringify(settings, null, 2));
    const files = repairIntegrationPins(f.root, { fastHooks: true });
    assert.ok(files.includes(HOOK_LAUNCHER_FILE) && files.includes(".claude/settings.json") && files.includes(".mcp.json"), files.join(", "));
    assert.equal(f.read(HOOK_LAUNCHER_FILE), renderHookLauncher());
    const after = commands(f.read(".claude/settings.json"));
    assert.ok(after.includes("node my-guard.js"), "someone else's hook stays");
    assert.ok(after.filter((c) => c !== "node my-guard.js").every((c) => c === claudeHookLauncherCommand()));
    assert.deepEqual(inspectIntegrations(f.root).issues, []);
    assert.deepEqual(repairIntegrationPins(f.root, { fastHooks: true }), []);
  } finally { f.cleanup(); }
});

test("a launcher file someone else wrote keeps the npx command, and is not overwritten", () => {
  const f = fixture();
  try {
    installClaudeHooks(f.root, npx);
    f.write(HOOK_LAUNCHER_FILE, "// mine\n");
    repairIntegrationPins(f.root, { fastHooks: true });
    assert.equal(f.read(HOOK_LAUNCHER_FILE), "// mine\n");
    assert.ok(commands(f.read(".claude/settings.json")).every((c) => c === npx.replace(OLD, HUNCH_VERSION)));
  } finally { f.cleanup(); }
});

test("a settings file already on the launcher gets the missing launcher file", () => {
  const f = fixture();
  try {
    installClaudeHooks(f.root, claudeHookLauncherCommand());
    assert.deepEqual(repairIntegrationPins(f.root, { fastHooks: true }), [HOOK_LAUNCHER_FILE]);
    assert.ok(existsSync(join(f.root, HOOK_LAUNCHER_FILE)));
  } finally { f.cleanup(); }
});

test("an edited workflow only gets its exact pins moved", () => {
  const f = fixture();
  const guard = ".github/workflows/hunch-guard.yml", other = ".github/workflows/nightly.yaml";
  try {
    const edited = ciWorkflowYaml().replaceAll(HUNCH_VERSION, OLD).replace("name: Hunch Guard", `name: My Guard\n# was @davesheffer/hunch@${OLD}`);
    f.write(guard, edited);
    f.write(other, `a: npx -y @davesheffer/hunch@${OLD} drift\r\nb: npm i @davesheffer/hunch@$V\r\nc: npm i @davesheffer/hunch@^1.2.3\r\nd: npm i @davesheffer/hunch@1.2.3$X\r\n`);
    f.write(".github/workflows/plain.yml", "name: x\n");
    assert.deepEqual(refreshCiWorkflows(f.root, "9.8.7"), [guard, other]);
    assert.equal(f.read(guard), edited.replace(`install -g @davesheffer/hunch@${OLD}`, "install -g @davesheffer/hunch@9.8.7"));
    assert.equal(f.read(other), "a: npx -y @davesheffer/hunch@9.8.7 drift\r\nb: npm i @davesheffer/hunch@$V\r\nc: npm i @davesheffer/hunch@^1.2.3\r\nd: npm i @davesheffer/hunch@1.2.3$X\r\n");
    assert.deepEqual(refreshCiWorkflows(f.root, "9.8.7"), []);
  } finally { f.cleanup(); }
});

test("an untouched guard workflow from an earlier release becomes today's", () => {
  const f = fixture();
  const guard = ".github/workflows/hunch-guard.yml";
  try {
    // What 2.1.0 wrote, and from it what 1.x and 2.0 wrote.
    const v210 = readFileSync(new URL("./hunch-guard-2.1.0.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n").replaceAll("@0.0.0", `@${OLD}`);
    const old = v210
      .replace(/\n# A newer push makes[\s\S]*?cancel-in-progress: true\n/, "")
      .replace("`hunch update` advances it.", "Dependabot/Renovate (or a\n        # deliberate hunch-ci refresh) can advance this in a reviewed change.")
      .replace(" --no-audit --no-fund", "")
      .replace(/          # The full report in[\s\S]*?GITHUB_STEP_SUMMARY"\n/, "");
    const hash = createHash("sha256").update(old.replaceAll(OLD, "0.0.0")).digest("hex");
    assert.equal(hash, "8f20215262b42466e0615e727ae16ab01c2162c13724e5b379e2e637d36d4be2", "the released text");
    for (const text of [v210, old, old.replace(/\n/g, "\r\n")]) {
      f.write(guard, text);
      assert.deepEqual(refreshCiWorkflows(f.root, "9.8.7"), [guard]);
      assert.equal(f.read(guard).replace(/\r\n/g, "\n"), ciWorkflowYaml().replaceAll(HUNCH_VERSION, "9.8.7"));
      assert.equal(f.read(guard).includes("\r\n"), text.includes("\r\n"));
    }
  } finally { f.cleanup(); }
});

test("a workflow folder that is a link is left alone", { skip: process.platform === "win32" }, () => {
  const f = fixture(), other = fixture();
  try {
    other.write("w/a.yml", `npx @davesheffer/hunch@${OLD}\n`);
    mkdirSync(join(f.root, ".github"));
    symlinkSync(join(other.root, "w"), join(f.root, ".github/workflows"));
    assert.deepEqual(refreshCiWorkflows(f.root, "9.8.7"), []);
    assert.match(other.read("w/a.yml"), /1\.63\.0/);
  } finally { f.cleanup(); other.cleanup(); }
});

test("git hooks leave an old copy behind, keep their options, and are never added", () => {
  const f = fixture();
  try {
    execFileSync("git", ["init", "-q"], { cwd: f.root });
    const stale = `npx -y --package=hunch-exact@npm:@davesheffer/hunch@${OLD} hunch`;
    installPostCommitHook(f.root, stale, { private: true, commit: true, localOnly: true });
    installPreCommitHook(f.root, stale, true);
    assert.deepEqual(refreshGitHooks(f.root, "hunch"), ["post-commit", "pre-commit"]);
    const post = f.read(".git/hooks/post-commit"), pre = f.read(".git/hooks/pre-commit");
    assert.match(post, /\( hunch sync --from-hook --quiet --private --commit /);
    assert.match(post, /HUNCH_SYNTH_PROVIDER=deterministic/);
    assert.match(pre, /^hunch check --staged --strict \|\| exit \$\?$/m);
    assert.equal(hookReport(f.root).postMerge.state, "missing");
    assert.deepEqual(refreshGitHooks(f.root, "hunch"), []);
    // An installed Hunch keeps its own command.
    assert.deepEqual(refreshGitHooks(f.root, "npx tsx /elsewhere/src/cli/index.ts"), []);
    // A guard someone softened by hand must not come back blocking.
    const soft = pre.replace("--strict || exit $?", "--strict || true").replaceAll("hunch check", `${stale} check`);
    writeFileSync(join(f.root, ".git/hooks/pre-commit"), soft);
    refreshGitHooks(f.root, "hunch");
    assert.equal(f.read(".git/hooks/pre-commit"), soft);
  } finally { f.cleanup(); }
});

test("slash commands refresh only where Hunch's are already in use, and never a person's own", () => {
  const f = fixture();
  try {
    assert.deepEqual(refreshSlashCommands(f.root), []);
    assert.ok(!existsSync(join(f.root, ".claude")));
    writeSlashCommands(f.root);
    f.write(".claude/commands/heal.md", "my own\n");
    f.write(".claude/commands/capture.md", "old\nhunch:generated\n");
    assert.deepEqual(refreshSlashCommands(f.root), [".claude/commands/capture.md"]);
    assert.equal(f.read(".claude/commands/heal.md"), "my own\n");
    assert.deepEqual(refreshSlashCommands(f.root), []);
  } finally { f.cleanup(); }
});

test("an existing install starts to listen to notebook edits, and nobody else's entry is touched", () => {
  const f = fixture();
  try {
    installClaudeHooks(f.root, npx.replace(OLD, HUNCH_VERSION));
    const old = f.read(".claude/settings.json").replaceAll("|NotebookEdit", "");
    const settings = JSON.parse(old);
    settings.hooks.PreToolUse.unshift({ matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: "node my-guard.js" }] });
    f.write(".claude/settings.json", JSON.stringify(settings, null, 2));
    assert.deepEqual(repairIntegrationPins(f.root), [".claude/settings.json"]);
    const { PreToolUse, PostToolUse } = JSON.parse(f.read(".claude/settings.json")).hooks;
    assert.equal(PreToolUse[0].matcher, "Edit|Write|MultiEdit");
    assert.match(PreToolUse[1].matcher, /^Edit\|Write\|MultiEdit\|NotebookEdit\|Bash/);
    assert.match(PostToolUse[0].matcher, /MultiEdit\|NotebookEdit\|Bash/);
    assert.deepEqual(repairIntegrationPins(f.root), []);
  } finally { f.cleanup(); }
});

test("settings saved with a byte order mark are merged into, and keep it", () => {
  const f = fixture();
  try {
    const mine = '\uFEFF{\r\n  "permissions": { "allow": ["Bash(ls)"] }\r\n}\r\n';
    f.write(".claude/settings.json", mine);
    f.write(".mcp.json", '\uFEFF{ "mcpServers": { "other": { "command": "x" } } }');
    f.write(".cursor/hooks.json", '\uFEFF{ "version": 1 }');
    installClaudeHooks(f.root, claudeHookLauncherCommand());
    writeMcpJson(f.root, { command: "npx", args: ["hunch"] });
    writeCursorHooks(f.root, { command: "npx", args: ["hunch"] });
    for (const [file, kept] of [[".claude/settings.json", "Bash(ls)"], [".mcp.json", '"other"'], [".cursor/hooks.json", '"version": 1']] as const) {
      assert.match(f.read(file), /^\uFEFF\{/, file);
      assert.ok(f.read(file).includes(kept) && f.read(file).includes("hunch"), file);
    }
    assert.equal(installClaudeHooks(f.root, claudeHookLauncherCommand()).action, "unchanged");
    applyUninstall(planUninstall(f.root));
    assert.deepEqual(JSON.parse(f.read(".claude/settings.json").slice(1)), JSON.parse(mine.slice(1)));
  } finally { f.cleanup(); }
});
