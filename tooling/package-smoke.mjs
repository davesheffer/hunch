// Uses the finished package the way a person does, on the system it runs on: install, set up,
// commit, get memory through the installed assistant hooks and the MCP server, upgrade from an
// earlier release, uninstall. Every step runs even when one fails.
// Usage: node tooling/package-smoke.mjs <package.tgz> [--from <earlier version>]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const [tarball, ...rest] = process.argv.slice(2);
if (!tarball) { console.error("usage: package-smoke.mjs <package.tgz> [--from <version>]"); process.exit(2); }
const from = rest[0] === "--from" ? rest[1] : null;
const win = process.platform === "win32";
const base = mkdtempSync(join(tmpdir(), "hunch smoke שלום "));
const home = join(base, "home"), prefix = join(base, "npm");
for (const dir of [home, prefix]) mkdirSync(dir, { recursive: true });
const env = {
  ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"),
  npm_config_prefix: prefix, npm_config_cache: join(base, "npm-cache"), HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_PR_CONTEXT: "0", CI: "",
};
const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
env[pathKey] = (win ? prefix : join(prefix, "bin")) + delimiter + env[pathKey];

const quote = (a) => /[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a;
function run(cmd, args, { cwd = base, input, ok = true, shell = win && cmd !== "git" && cmd !== process.execPath, timeout = 180_000 } = {}) {
  const started = Date.now();
  const r = shell
    ? spawnSync([cmd, ...args].map(quote).join(" "), { cwd, env, input, encoding: "utf8", shell: true, timeout, windowsHide: true })
    : spawnSync(cmd, args, { cwd, env, input, encoding: "utf8", timeout, windowsHide: true });
  const out = { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", ms: Date.now() - started };
  if (ok && (r.error || r.status !== 0)) throw new Error(`${cmd} ${args.join(" ")} → ${r.error?.message ?? `exit ${r.status}`}\n${out.stdout.slice(-1500)}\n${out.stderr.slice(-1500)}`);
  if (/\n\s+at .+:\d+:\d+\)?/.test(out.stderr)) throw new Error(`${cmd} ${args.join(" ")} printed a stack trace\n${out.stderr.slice(0, 1500)}`);
  return out;
}
const git = (cwd, ...args) => run("git", args, { cwd }).stdout;
const hunch = (cwd, args, opts = {}) => run("hunch", args, { cwd, ...opts });
const must = (value, message) => { if (!value) throw new Error(message); };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (check, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(250)) if (check()) return true; return false; };
const records = (root, kind) => { const d = join(root, ".hunch", kind); return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".json")) : []; };

function repo(name, eol = "\n") {
  const root = join(base, name);
  mkdirSync(join(root, "src"), { recursive: true });
  git(base, "init", "-q", "-b", "main", root);
  git(root, "config", "user.name", "Dana"); git(root, "config", "user.email", "dana@example.com");
  writeFileSync(join(root, "package.json"), `{ "name": "shop", "version": "1.0.0" }${eol}`);
  writeFileSync(join(root, "src", "cart.js"), ["export function total(items) {", "  return items.reduce((sum, item) => sum + item.price, 0);", "}", ""].join(eol));
  git(root, "add", "-A"); git(root, "commit", "-qm", "Start the shop");
  return root;
}
/** Runs the hook commands of the project's own Claude Code settings, through the shell as the host does. */
function claudeHook(root, event, payload, matcher) {
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
  let text = "";
  for (const group of settings.hooks?.[event] ?? []) {
    if (matcher && group.matcher && !new RegExp(`^(${group.matcher})$`).test(matcher)) continue;
    for (const hook of group.hooks) {
      const command = (hook.command ?? settings.hooks.Stop[0].hooks[0].command).replaceAll("$CLAUDE_PROJECT_DIR", root).replaceAll("${CLAUDE_PROJECT_DIR}", root);
      const r = spawnSync(command, hook.args ?? [], { cwd: root, env: { ...env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: "s1", cwd: root, hook_event_name: event, ...payload }), encoding: "utf8", shell: win && !hook.args ? (process.env.HUNCH_SMOKE_BASH || "bash") : !hook.args, timeout: 60_000, windowsHide: true });
      if (r.error || r.status !== 0) throw new Error(`${event} hook: ${r.error?.message ?? `exit ${r.status}`}\n${command}\n${r.stderr}`);
      text += r.stdout;
    }
  }
  return text;
}

const results = [];
async function step(name, body) {
  const started = Date.now();
  try { const note = await body(); results.push({ name, ok: true }); console.log(`ok    ${name} (${Date.now() - started} ms)${note ? ` · ${note}` : ""}`); }
  catch (error) { results.push({ name, ok: false }); console.log(`FAIL  ${name}\n${String(error.message).replace(/^/gm, "      ")}`); }
}

let version = "";
await step("installs from the package", () => {
  run("npm", ["install", "-g", "--no-audit", "--no-fund", resolve(tarball)]);
  version = hunch(base, ["--version"]).stdout.trim();
  must(/^\d+\.\d+\.\d+/.test(version), `unexpected version: ${version}`);
  return version;
});

const root = repo("my shop");
await step("init, twice: the second changes nothing", () => {
  hunch(root, ["init"]);
  git(root, "add", "-A"); git(root, "commit", "-qm", "chore: add hunch");
  must(git(root, "status", "--porcelain") === "", `dirty after committing the setup:\n${git(root, "status", "--porcelain")}`);
  hunch(root, ["init"]);
  must(git(root, "status", "--porcelain") === "", `the second init changed files:\n${git(root, "status", "--porcelain")}`);
});
await step("a commit costs little and is recorded in the background", async () => {
  writeFileSync(join(root, "src", "coupon.js"), "export const coupon = (total, code) => code === 'TEN' ? total * 0.9 : total;\n");
  git(root, "add", "src/coupon.js");
  const { ms } = run("git", ["commit", "-qm", "feat: add a coupon to the cart"], { cwd: root });
  const seen = await until(() => records(root, "decisions").some((f) => /coupon/.test(readFileSync(join(root, ".hunch", "decisions", f), "utf8"))));
  must(seen, "the commit was not recorded within 30 s");
  return `commit took ${ms} ms`;
});
await step("a decision is saved and found, in English and Hebrew", () => {
  hunch(root, ["new", "decision", "--title", "Prices stay in agorot", "--text", "We keep prices as whole agorot, never as floats", "--file", "src/cart.js"]);
  hunch(root, ["new", "decision", "--title", "המע״מ מחושב בקופה", "--text", "מחשבים מע״מ רק בקופה", "--file", "src/cart.js"]);
  const why = hunch(root, ["why", "src/cart.js"]).stdout;
  must(why.includes("agorot") && why.includes("המע״מ"), `why misses a decision:\n${why.slice(0, 800)}`);
  must(hunch(root, ["query", "agorot"]).stdout.includes("agorot"), "query misses it");
});
await step("Claude Code's hooks bring the decision to the file", () => {
  const file = join(root, "src", "cart.js");
  let said = claudeHook(root, "SessionStart", { source: "startup" });
  said += claudeHook(root, "UserPromptSubmit", { prompt: "Change how prices are added up in src/cart.js" });
  said += claudeHook(root, "PreToolUse", { tool_name: "Edit", tool_input: { file_path: file, old_string: "item.price", new_string: "Number(item.price)" } }, "Edit");
  const rules = join(root, ".claude", "rules", "hunch");
  if (existsSync(rules)) for (const f of readdirSync(rules)) said += readFileSync(join(rules, f), "utf8");
  must(said.includes("agorot"), `no hook brought the decision:\n${said.slice(0, 1500)}`);
  const started = Date.now();
  claudeHook(root, "PreToolUse", { tool_name: "Edit", tool_input: { file_path: file, old_string: "a", new_string: "b" } }, "Edit");
  return `a second edit hook took ${Date.now() - started} ms`;
});
await step("the MCP server answers", async () => {
  const child = spawn("hunch", ["mcp"], { cwd: root, env, shell: win, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  const send = (m) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  try {
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } });
    must(await until(() => out.includes('"id":1')), "no answer to initialize");
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/call", params: { name: "hunch_why", arguments: { target: "src/cart.js" } } });
    must(await until(() => out.includes('"id":2')), "no answer to hunch_why");
    must(out.includes("agorot"), `hunch_why misses the decision:\n${out.slice(-800)}`);
  } finally { child.stdin.end(); if (!await until(() => child.exitCode !== null || child.signalCode !== null, 10_000)) { child.kill(); throw new Error("the server kept running after its client left"); } }
});
await step("a second worktree, and Windows line endings", () => {
  git(root, "add", "-A"); git(root, "commit", "-qm", "docs: record how prices work");
  const tree = join(base, "my shop two");
  git(root, "worktree", "add", "-q", "-b", "two", tree);
  must(hunch(tree, ["why", "src/cart.js"]).stdout.includes("agorot"), "the worktree does not see the decision");
  const crlf = repo("crlf shop", "\r\n");
  git(crlf, "config", "core.autocrlf", "true");
  hunch(crlf, ["init"]);
  git(crlf, "add", "-A"); git(crlf, "commit", "-qm", "chore: add hunch");
  hunch(crlf, ["init"]);
  must(git(crlf, "status", "--porcelain") === "", `line endings leave files modified:\n${git(crlf, "status", "--porcelain")}`);
});
await step("a team shares a decision", async () => {
  const code = join(base, "code.git"), memory = join(base, "memory.git");
  git(base, "init", "-q", "--bare", "-b", "main", code); git(base, "init", "-q", "--bare", "-b", "main", memory);
  const ana = repo("team ana");
  git(ana, "remote", "add", "origin", code);
  hunch(ana, ["init"]);
  hunch(ana, ["shared", "--repo", memory]);
  git(ana, "add", "-A"); git(ana, "commit", "-qm", "chore: add hunch"); git(ana, "push", "-q", "-u", "origin", "main");
  hunch(ana, ["new", "decision", "--title", "Carts live on the server", "--text", "No cart in the browser", "--file", "src/cart.js"]);
  hunch(ana, ["shared", "--sync"]);
  const ben = join(base, "team ben");
  git(base, "clone", "-q", code, ben); git(ben, "config", "user.name", "Ben"); git(ben, "config", "user.email", "ben@example.com");
  hunch(ben, ["shared", "--trust"]); hunch(ben, ["init"]);
  must(hunch(ben, ["why", "src/cart.js"]).stdout.includes("Carts live on the server"), "the teammate does not see it");
});
if (from) await step(`upgrades from ${from}`, () => {
  const old = repo("old shop");
  run("npm", ["install", "-g", "--no-audit", "--no-fund", `@davesheffer/hunch@${from}`]);
  hunch(old, ["init"]);
  hunch(old, ["new", "decision", "--title", "Kept from before", "--text", "It must survive", "--file", "src/cart.js"]);
  git(old, "add", "-A"); git(old, "commit", "-qm", "chore: add hunch");
  run("npm", ["install", "-g", "--no-audit", "--no-fund", resolve(tarball)]);
  hunch(old, ["init"]);
  must(hunch(old, ["why", "src/cart.js"]).stdout.includes("Kept from before"), "the old decision is gone");
});
await step("uninstall leaves the project as it was", () => {
  hunch(root, ["uninstall", "--dry-run"]);
  hunch(root, ["uninstall"]);
  const hooks = resolve(root, git(root, "rev-parse", "--git-path", "hooks").trim());
  const left = existsSync(hooks) ? readdirSync(hooks).filter((f) => !f.endsWith(".sample") && /hunch/i.test(readFileSync(join(hooks, f), "utf8"))) : [];
  must(!left.length, `git hooks still call Hunch: ${left.join(", ")}`);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${process.platform} · node ${process.version} · hunch ${version}: ${results.length - failed.length}/${results.length} steps passed`);
process.exit(failed.length ? 1 : 0);
