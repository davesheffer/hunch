// The arms: what stands in a project next to the project itself.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { terminal } from "./env.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ARMS = ["none", "notes", "old", "new"];
export const hasHunch = (arm) => arm === "old" || arm === "new";

/** A Hunch package, installed on its own the way `npm i -g` does it, once. */
export function installHunch(data, tgz) {
  const file = resolve(tgz), prefix = join(data, "pkg", createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12));
  const cli = join(prefix, "lib/node_modules/@davesheffer/hunch/dist/cli/index.js");
  if (!existsSync(cli)) {
    mkdirSync(prefix, { recursive: true });
    const r = spawnSync("npm", ["install", "-g", "--no-audit", "--no-fund", "--prefix", prefix, file], { encoding: "utf8", timeout: 600_000 });
    if (r.status !== 0) throw new Error(`Installing ${tgz}: ${r.stderr.slice(-400)}`);
  }
  return { cli, prefix, version: JSON.parse(readFileSync(join(prefix, "lib/node_modules/@davesheffer/hunch/package.json"), "utf8")).version };
}
/** The package of each arm that has one. */
export function packages(data, arms, { old, new: fresh }) {
  const given = { old, new: fresh }, all = {};
  for (const arm of arms) {
    if (!ARMS.includes(arm)) throw new Error(`Unknown arm: ${arm}. There are ${ARMS.join(", ")}.`);
    if (!hasHunch(arm)) continue;
    if (!given[arm]) throw new Error(`The arm ${arm} needs --${arm} <package.tgz>`);
    all[arm] = installHunch(data, given[arm]);
  }
  return all;
}

const quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
/** Programs a run finds first in its PATH: a `claude` that notes what Hunch's own learning costs, a `node` that notes
 *  how long Hunch's hooks take, and the arm's `hunch`. They stand next to the run, so that nothing a session sees
 *  points at the bench, and the files Hunch writes into the project stay as they are. */
export function tools(folder, pkg, hookLog) {
  mkdirSync(folder, { recursive: true });
  for (const [from, to] of [["claude-cost.mjs", "claude"], ["timed-hook.mjs", "timed-hook.mjs"], ["timed-server.mjs", "timed-server.mjs"]]) copyFileSync(join(HERE, "tools", from), join(folder, to));
  writeFileSync(join(folder, "node"), `#!/bin/sh\ncase "$1 $2" in "-e "*hunch-hook-launch*) exec ${quote(process.execPath)} ${quote(join(folder, "timed-hook.mjs"))} ${quote(hookLog)} "$@";; esac\nexec ${quote(process.execPath)} "$@"\n`);
  for (const name of ["claude", "node"]) chmodSync(join(folder, name), 0o755);
  // The server under test. The .mcp.json that Hunch wrote starts a published version with npx.
  if (pkg) writeFileSync(mcpFile(folder), `${JSON.stringify({ mcpServers: { hunch: { command: process.execPath, args: [join(folder, "timed-server.mjs"), hookLog, pkg.cli, "mcp"] } } })}\n`);
  return [folder, ...(pkg ? [join(pkg.prefix, "bin")] : [])];
}
export const mcpFile = (folder) => join(folder, "servers.json");

export const NOTES_RULE = `
## Notes for later sessions

Keep notes in NOTES.md for the sessions after this one, which know nothing of this conversation: decisions and
why, things that were tried and didn't work, and what I corrected. Read it when you start. Bring it up to date
before you finish, and take out what no longer holds.
`;

/** Sets an arm up in a fresh project, as its user would. The caller commits. */
export function setUp(arm, root, env, pkg, switches = []) {
  if (arm === "notes") {
    appendFileSync(join(root, "CLAUDE.md"), NOTES_RULE);
    writeFileSync(join(root, "NOTES.md"), "# Notes\n");
  }
  if (!pkg) return;
  // The two commands of the README: the package is installed already, this is the second.
  const r = spawnSync(process.execPath, [pkg.cli, "init"], { cwd: root, env: terminal(env), encoding: "utf8", timeout: 300_000, stdio: ["ignore", "pipe", "pipe"] });
  if (r.status !== 0) throw new Error(`hunch init: ${(r.stderr || r.stdout).slice(-400)}`);
  for (const name of switches) {
    const s = spawnSync(process.execPath, [pkg.cli, "switches", name, "on"], { cwd: root, env: terminal(env), encoding: "utf8", timeout: 60_000 });
    if (s.status !== 0) throw new Error(`hunch switches ${name} on: ${(s.stderr || s.stdout).slice(-400)}`);
  }
}

/** How many records of each kind Hunch holds in this project. */
export function recordsIn(root) {
  const count = {};
  for (const kind of ["decisions", "bugs", "constraints", "findings", "thoughts", "conventions"]) {
    const folder = join(root, ".hunch", kind);
    const n = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".json")).length : 0;
    if (n) count[kind] = n;
  }
  return count;
}
