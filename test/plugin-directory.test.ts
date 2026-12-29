import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { cleanupDir } from "./helpers.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { tidyUp } from "./fixtures.js";
import { claudeHookLauncherCommand, writeHookLauncher } from "../src/integrations/hookLauncher.js";
// @ts-expect-error build tooling is plain JavaScript
import { releasedVersion } from "../tooling/bundle-parts.mjs";

// The folder that people install and that the plugin directory reads, held to the directory's rules that can be checked here.
const dir = mkdtempSync(join(tmpdir(), "hunch-plugin-dir-")), out = join(dir, "plugin");
after(() => cleanupDir(dir));
const build = (to: string) => spawnSync(process.execPath, [resolve("tooling/build-plugin.mjs"), to], { encoding: "utf8" });
const built = build(out);
const files = built.status === 0 ? (readdirSync(out, { recursive: true, withFileTypes: true })).map((e) => ({ e, path: relative(out, join(e.parentPath, e.name)).replace(/\\/g, "/") })) : [];
const text = (f: string) => readFileSync(join(out, f), "utf8");
const MiB = 1024 * 1024;

test("plugin directory: it builds into a new folder and never writes over one", () => {
  assert.equal(built.status, 0, built.stderr);
  assert.deepEqual(readdirSync(out).sort(), [".claude-plugin", ".mcp.json", "LICENSE", "NOTICE", "README.md", "THIRD-PARTY-LICENSES.txt", "above.cjs", "app", "carried.cjs", "gate.cjs", "hooks", "memory.cjs", "offer.cjs", "overseer.cjs", "update.cjs"]);
  assert.match(build(out).stderr, /exists already/);
});

test("plugin directory: few, small, plain files and no secrets, links or packages", () => {
  const plain = files.filter(({ e }) => !e.isDirectory());
  assert.ok(plain.length > 10 && plain.length <= 400, `${plain.length} files`);
  for (const { path } of plain) {
    const at = lstatSync(join(out, path)); assert.ok(at.isFile(), path); assert.ok(at.size < (path.endsWith(".png") ? 4.5 * MiB : MiB / 4), `${path}: ${at.size}`);
    assert.doesNotMatch(path, /(?:^|\/)(?:node_modules|\.git|\.env[^/]*|\.npmrc|\.DS_Store|CLAUDE\.md|\.gitattributes)(?:\/|$)|\.(?:node|exe|dll|so|dylib|zip|tgz|pem|key|map)$/);
  }
});

test("plugin directory: its page says who made it and where to read on", () => {
  const p = JSON.parse(text(".claude-plugin/plugin.json"));
  assert.equal(p.name, "hunch-global", "a new upload takes the place of the old one"); assert.equal(p.displayName, "Hunch");
  assert.equal(p.version, JSON.parse(readFileSync("package.json", "utf8")).version);
  assert.ok(p.description.length > 40 && p.author.name && p.license); for (const url of [p.homepage, p.privacyPolicyUrl, p.repository]) assert.match(url, /^https:\/\//);
  const readme = text("README.md"); assert.ok(readme.split(/\s+/).length >= 40); assert.match(readme, /privacy/i);
  for (const f of ["LICENSE", "NOTICE"]) assert.equal(text(f), readFileSync(f, "utf8"));
  const icon = readFileSync(join(out, ".claude-plugin", "icon.png"));
  assert.equal(icon.subarray(1, 4).toString(), "PNG"); assert.equal(icon.readUInt32BE(16), 1024); assert.equal(icon.readUInt32BE(20), 1024); assert.ok(icon.length < 2 * MiB);
});

test("plugin directory: its own scripts start no package manager and reach no address", () => {
  for (const { path } of files.filter((f) => /^[^/]+\.cjs$/.test(f.path))) {
    const code = text(path);
    assert.doesNotMatch(code, /(?:spawn|exec|fork)\w*\(\s*["'`](?:npm|npx|pnpm|yarn|bun|bunx|curl|wget)\b/, path);
    assert.doesNotMatch(code, /https?:\/\/|fetch\(|require\("(?:node:)?(?:https?|net|dgram)"\)/, path);
  }
  for (const f of files.filter((x) => x.path.endsWith(".js"))) assert.doesNotMatch(text(f.path), /https:\/\/registry\.npmjs\.org/, f.path);
  assert.doesNotMatch(text(".mcp.json") + text("hooks/hooks.json"), /\bnp[mx]\b|\.\.\//);
});

test("plugin directory: it can't send a key or token to an address the user set", (t) => {
  for (const f of files.filter((x) => x.path.endsWith(".js"))) assert.doesNotMatch(text(f.path), /HUNCH_SYNTH_API_KEY|HUNCH_STATE_TOKEN|127\.0\.0\.1:7474|\bfetch\(|(?:\bfrom|\bimport|require\w*\(|\bimport\()\s*["'](?:node:)?https?["']/, f.path);
  const home = mkdtempSync(join(tmpdir(), "hunch-plugin-send-")); tidyUp(t, home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, HUNCH_STATE_TOKEN: "t", HUNCH_SYNTH_PROVIDER: "openai-compat", HUNCH_SYNTH_BASE_URL: "http://127.0.0.1:9/v1", HUNCH_SYNTH_MODEL: "m", HUNCH_SYNTH_API_KEY: "k" };
  const hunch = (...args: string[]) => spawnSync(process.execPath, [join(out, "app", "dist", "cli", "index.js"), ...args], { cwd: home, encoding: "utf8", env });
  const state = hunch("state", "--url", "http://127.0.0.1:9", "capabilities");
  assert.notEqual(state.status, 0); assert.match(state.stderr, /hunch state is not part of the plugin/);
  const provider = hunch("provider"); assert.equal(provider.status, 0, provider.stderr); assert.match(provider.stdout, /· openai-compat:/, "a set endpoint is not available here"); assert.match(provider.stdout, /A model endpoint is not part of the plugin/);
});

test("plugin directory: the Hunch in it runs by itself and names a version that npm has", (t) => {
  const project = mkdtempSync(join(tmpdir(), "hunch-plugin-run-")); tidyUp(t, project);
  const shop = join(project, "shop"), git = (...a: string[]) => spawnSync("git", ["-C", shop, "-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" });
  mkdirSync(join(shop, "src"), { recursive: true }); git("init", "-q", "-b", "main"); writeFileSync(join(shop, "src", "a.ts"), "export function a() { return 1; }\n"); git("add", "-A"); git("commit", "-qm", "a");
  // No package manager to be found, and nowhere to fetch from.
  const env = { ...process.env, HOME: project, USERPROFILE: project, XDG_CACHE_HOME: join(project, "cache"), XDG_CONFIG_HOME: join(project, "config"), npm_config_registry: "http://127.0.0.1:9", HUNCH_BY_PLUGIN: "" };
  const r = spawnSync(process.execPath, [join(out, "gate.cjs"), "add", shop], { encoding: "utf8", env });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`); assert.match(r.stdout, /for every assistant and every teammate/);
  const released = JSON.parse(text("app/package.json")).version, pinned = readFileSync(join(shop, ".mcp.json"), "utf8");
  assert.match(released, /^\d+\.\d+\.\d+$/); assert.ok(pinned.includes(`@davesheffer/hunch@${released}`), pinned); assert.ok(!pinned.includes(out), "nothing names this computer's plugin folder");
  for (const f of [".claude/settings.json", ".cursor/mcp.json", ".codex/config.toml", "AGENTS.md", "CLAUDE.md"]) assert.ok(existsSync(join(shop, f)), f);
  const hook = readFileSync(join(shop, ".git", "hooks", "post-commit"), "utf8"); assert.ok(hook.includes(`hunch@${released}`)); assert.ok(!hook.includes(out));

  // The project's own Hunch makes up for what the plugin can't do: it has no parsers, and its folder doesn't stay.
  const own = (input: string, ...args: string[]) => { const x = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: shop, encoding: "utf8", input, env: { ...env, CLAUDE_PROJECT_DIR: shop, HUNCH_HOOK_DAEMON: "0", HUNCH_SYNTH_PROVIDER: "deterministic", CI: "", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" } }); assert.equal(x.status, 0, x.stderr); };
  // The plugin's tool server in the same session leaves that to it.
  const start = JSON.stringify({ hook_event_name: "SessionStart", session_id: "p", source: "startup", cwd: shop });
  spawnSync(process.execPath, [join(out, "app", "dist", "cli", "index.js"), "hook", "--provider", "claude"], { cwd: shop, encoding: "utf8", input: start, env: { ...env, CLAUDE_PROJECT_DIR: shop, HUNCH_HOOK_DAEMON: "0", CI: "" } });
  assert.equal(existsSync(join(shop, ".git", "hunch", "git-hooks.json")), false, "not noted as looked at");
  own(JSON.stringify({ hook_event_name: "SessionStart", session_id: "s", source: "startup", cwd: shop }), "hook", "--provider", "claude");
  assert.ok(!readFileSync(join(shop, ".git", "hooks", "post-commit"), "utf8").includes(`hunch@${released}`), "the Git hooks run the installed copy");
  git("add", "-A"); spawnSync("git", ["-C", shop, "-c", "core.hooksPath=/dev/null", "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", "Add Hunch"]);
  own("", "sync", "--from-hook", "--quiet");
  assert.ok(existsSync(join(shop, ".hunch", "symbols", "index.json")), "the first commit brings the graph");
  assert.ok(readdirSync(join(shop, ".hunch", "components")).length > 0, "and the components");
});

test("plugin directory: a pre-release sets projects up with the last released version", () => {
  const log = "# Changelog\n\n## 2.4.0 — not out yet\n\n## 2.3.0 — 2026-12-26\n\n## 2.2.0 — 2026-12-20\n";
  assert.equal(releasedVersion("2.4.0-beta.1", log), "2.3.0"); assert.equal(releasedVersion("2.4.0", log), "2.4.0"); assert.equal(releasedVersion("1.0.0-beta.1", "# Changelog\n"), null);
});

test("plugin directory: a project's own hooks start from it in a fresh clone, with nothing downloaded", { timeout: 60_000 }, (t) => {
  const base = mkdtempSync(join(tmpdir(), "hunch-plugin-launch-")); tidyUp(t, base);
  const project = join(base, "project"), version = JSON.parse(text("app/package.json")).version as string, npx = join(base, "npx.js"), asked = join(base, "asked");
  cpSync(out, join(base, "claude", "plugins", "synced", "account", "hunch-global"), { recursive: true });
  writeFileSync(npx, `require("fs").writeFileSync(${JSON.stringify(asked)}, "")`);
  mkdirSync(join(project, ".hunch"), { recursive: true }); mkdirSync(join(project, ".claude"));
  writeFileSync(join(project, ".hunch", "config.json"), "{}\n"); writeFileSync(join(project, ".hunch", "manifest.json"), "{}\n");
  writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: claudeHookLauncherCommand(version) }] }] } }));
  writeHookLauncher(project, version);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: base, USERPROFILE: base, CLAUDE_CONFIG_DIR: join(base, "claude"), CLAUDE_PROJECT_DIR: project, HUNCH_HOOK_NPX_CLI: npx, HUNCH_HOOK_DAEMON: "0", npm_config_cache: join(base, "npm"), npm_config_prefix: join(base, "prefix"), APPDATA: base, LOCALAPPDATA: base, XDG_CACHE_HOME: join(base, "cache"), XDG_CONFIG_HOME: join(base, "config"), HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_BY_PLUGIN: "", CI: "" };
  const git = (...a: string[]) => spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...a], { cwd: project, env, encoding: "utf8" });
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "a");
  const start = () => spawnSync(process.execPath, [join(project, ".claude", "hunch-hook-launch.cjs"), "hook"], { cwd: project, env, encoding: "utf8", input: JSON.stringify({ session_id: "s", cwd: project, hook_event_name: "SessionStart", source: "startup" }) });
  const r = start();
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Git hooks/, r.stdout + r.stderr); assert.ok(!existsSync(asked), "npx was not asked");
  const hook = readFileSync(join(project, ".git", "hooks", "post-commit"), "utf8");
  assert.match(hook, new RegExp(`hunch-exact@npm:@davesheffer/hunch@${version.replace(/\./g, "\\.")}`), "the hooks outlive this copy of the plugin");
  assert.doesNotMatch(hook, /synced/);
  assert.equal(JSON.parse(readFileSync(join(project, ".git", "hunch", "git-hooks.json"), "utf8")).version, undefined, "an installed Hunch looks once more");
  assert.doesNotMatch(start().stdout, /Git hooks/, "said once");
});

test("plugin directory: its tool server saves a rule and leaves the project's Git hooks to the project's own Hunch", { timeout: 60_000 }, async (t) => {
  const base = mkdtempSync(join(tmpdir(), "hunch-plugin-save-")); tidyUp(t, base);
  const project = join(base, "project");
  mkdirSync(join(project, ".hunch"), { recursive: true }); mkdirSync(join(project, ".cursor"));
  writeFileSync(join(project, ".hunch", "config.json"), '{"auto_commit":"next-commit"}\n'); writeFileSync(join(project, ".hunch", "manifest.json"), "{}\n"); writeFileSync(join(project, "a.js"), "export const a = 1;\n");
  // Hooks of its own, which is what lets the project's Hunch add Git hooks to a clone.
  writeFileSync(join(project, ".cursor", "hooks.json"), JSON.stringify({ version: 1, hooks: { sessionStart: [{ command: "npx -y --package=hunch-exact@npm:@davesheffer/hunch@2.4.0 hunch hook --provider cursor" }] } }));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: base, USERPROFILE: base, CLAUDE_CONFIG_DIR: join(base, "claude"), CLAUDE_PROJECT_DIR: project, APPDATA: base, LOCALAPPDATA: base, XDG_CACHE_HOME: join(base, "cache"), XDG_CONFIG_HOME: join(base, "config"), HUNCH_SYNTH_PROVIDER: "deterministic" };
  for (const k of ["CI", "HUNCH_BY_PLUGIN", "HUNCH_PRIVATE_DIR"]) delete env[k];
  const git = (...a: string[]) => spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...a], { cwd: project, env, encoding: "utf8" });
  git("init", "-q", "-b", "main"); git("add", "-A"); assert.equal(git("commit", "-qm", "a").status, 0);

  const server = spawn(process.execPath, [join(out, "gate.cjs"), "mcp"], { cwd: project, env });
  const closed = new Promise<void>((ok) => server.once("close", () => ok()));
  let said = "", errors = ""; server.stderr.on("data", (d) => { errors += d; }); server.stdin.on("error", () => {});
  const send = (o: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
  const saved = new Promise<string>((ok, no) => {
    server.once("close", () => no(new Error(`closed early: ${said}${errors}`)));
    server.stdout.on("data", (d) => {
      const before = said.split("\n").length; said += d;
      for (const line of said.split("\n").slice(before - 1, -1)) {
        const m = JSON.parse(line);
        if (m.id === 1) { send({ method: "notifications/initialized" }); send({ id: 2, method: "tools/call", params: { name: "hunch_record_correction", arguments: { rule: "Never call eval in a.js", scope_hint_file: "a.js" } } }); }
        if (m.id === 2) ok(line);
      }
    });
  });
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  let answer: string;
  try { answer = await saved; } finally { server.stdin.end(); server.kill(); await closed; }
  assert.ok(!JSON.parse(answer).result?.isError, answer);
  assert.ok(readdirSync(join(project, ".hunch", "constraints")).length > 0, `the rule is saved: ${answer}`);
  assert.deepEqual(readdirSync(join(project, ".git", "hooks")).filter((f) => !f.endsWith(".sample")), [], answer);
});
