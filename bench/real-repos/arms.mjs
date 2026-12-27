// The two Hunch versions: each installed once from its package file, and what each learned from a project's history.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, delimiter, join, resolve } from "node:path";
import { git } from "../rules-ab/run.mjs";
import { readLines } from "../team-ab/team.mjs";
import { helpers, place } from "./place.mjs";
import { commits, setup, warns } from "./projects.mjs";

export const ARMS = ["none", "old", "new"];
const NAME = "@davesheffer/hunch", PORT = 47231;
/** Where npx finds the package. In a run only its cache is read, which goes by this address. */
const RC = `${NAME.split("/")[0]}:registry=http://127.0.0.1:${PORT}/\n`;
export const knowHunch = (user) => writeFileSync(join(user, ".npmrc"), RC);
/** Hunch's name for Claude Code as the one that learns. Hunch ignores a name it doesn't know, so what was really used is
 *  checked before learning and after every commit. */
export const ASSISTANT = "claude-cli";
const sum = (list) => list.reduce((a, b) => a + (b ?? 0), 0);

/** Where an arm's Hunch is, and which package file it came from. */
export function installed(home, arm) {
  const dir = join(home, "hunch", arm), note = join(dir, "from.json");
  return arm === "none" ? { npm: join(dir, "npm") } : { dir, npm: join(dir, "npm"), cli: join(dir, "node_modules", NAME, "dist", "cli", "index.js"), ...(existsSync(note) ? JSON.parse(readFileSync(note, "utf8")) : {}) };
}

/** Installs a package file as a person installs Hunch: the command itself, and the exact version in npx's cache, which
 *  the project's settings start. A version that is not published yet comes from a tiny registry on this machine. */
export async function installHunch(home, arm, tgz) {
  const file = resolve(tgz), sha = createHash("sha256").update(readFileSync(file)).digest("hex"), had = installed(home, arm);
  if (had.sha === sha) return had;
  const { dir, npm } = had;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(npm, { recursive: true });
  writeFileSync(join(dir, "npmrc"), RC);
  const env = { ...process.env, NPM_CONFIG_USERCONFIG: join(dir, "npmrc"), npm_config_cache: npm, npm_config_update_notifier: "false" };
  const run = (cmd, args) => new Promise((done, fail) => { let out = ""; const c = spawn(cmd, args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] }); for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { out += d; }); c.on("close", (code) => (code === 0 ? done(out) : fail(new Error(`${cmd} ${args.join(" ")}: ${out.slice(-500)}`)))); });
  writeFileSync(join(dir, "package.json"), "{}\n");
  await run("npm", ["install", "--no-audit", "--no-fund", file]);
  const pkg = JSON.parse(readFileSync(join(dir, "node_modules", NAME, "package.json"), "utf8")), body = readFileSync(file), url = `http://127.0.0.1:${PORT}`;
  const page = JSON.stringify({ name: NAME, "dist-tags": { latest: pkg.version }, versions: { [pkg.version]: { ...pkg, dist: { tarball: `${url}/hunch.tgz`, integrity: `sha512-${createHash("sha512").update(body).digest("base64")}` } } } });
  const server = createServer((q, r) => { const isFile = q.url.endsWith(".tgz"); r.writeHead(200, { "content-type": isFile ? "application/octet-stream" : "application/json" }); r.end(isFile ? body : page); });
  await new Promise((ok, no) => server.once("error", no).listen(PORT, "127.0.0.1", ok));
  try { await run("npx", ["-y", `--package=hunch-exact@npm:${NAME}@${pkg.version}`, "hunch", "--version"]); } finally { server.closeAllConnections(); server.close(); }
  writeFileSync(join(dir, "from.json"), JSON.stringify({ version: pkg.version, sha, file: basename(file) }));
  return installed(home, arm);
}

/** The commits a team that used Hunch would have captured and that can reach this task: the newest ones in its files,
 *  the ones there that tell of something that went wrong, and the newest anywhere, which mostly don't matter. */
export function captured(list, task, { near = 10, warned = 5, any = 5 } = {}) {
  const { src } = setup(task.project, task.kind), at = list.findIndex((c) => c.sha === task.base), past = at < 0 ? list : list.slice(at);
  const code = past.filter((c) => c.files.some((f) => src.test(f))), here = code.filter((c) => c.files.some((f) => task.src.includes(f)));
  const pick = new Set([...here.slice(0, near), ...here.filter((c) => warns(task.kind).test(c.subject)).slice(0, warned), ...code.slice(0, any)]);
  return past.filter((c) => pick.has(c)).reverse().map((c) => c.sha);
}

/** A memory belongs to a task, an arm's exact package and who did the learning. Each stretch of learning is a layer over the project; the newest comes first. */
const layers = (dir) => readdirSync(dir).filter((f) => /^layer-\d+$/.test(f)).sort().reverse().map((f) => join(dir, f));
const kept = (home, task, arm, by) => join(home, "memory", task.id, `${arm}-${by}`);
export function memoryOf(home, task, arm, by) {
  const dir = kept(home, task, arm, by), file = join(dir, "done.json");
  if (!existsSync(file)) return null;
  const note = JSON.parse(readFileSync(file, "utf8"));
  return note.sha === installed(home, arm).sha ? { ...note, over: layers(dir) } : null;
}

export const selected = (text) => /^selected:\s+(\S+)/m.exec(text)?.[1] ?? "nothing";
export const providerOf = (record) => (record.provenance?.evidence ?? []).map((e) => /^synth:provider=(\S+)/.exec(e)?.[1]).find(Boolean) ?? null;
/** What went wrong with one commit's learning, or null. Hunch drafts a trivial commit without asking anyone, which is its
 *  usual way; a call that failed leaves such a draft too, and that is not. */
export function mislearned(by, calls, providers) {
  if (by === "deterministic") return calls.length || providers.some((p) => p && p !== by) ? "the assistant was asked in a free run" : null;
  if (calls.length && !calls.at(-1).ok) return `the call to ${by} failed, and Hunch went on without it`;
  const other = providers.find((p) => p && p !== by && p !== "deterministic");
  if (other) return `learned with ${other}, not with ${by}`;
  return calls.length && providers.length && !providers.includes(by) ? `${by} was asked, but the record was made without it` : null;
}

/** Sets Hunch up in the project as its README says and lets it learn. Each commit costs one short call to the assistant,
 *  so what is learned is kept as it goes: a run that was cut off goes on with the commits it lacks. */
export function learn(home, task, arm, { by = ASSISTANT, timeout = 300_000 } = {}) {
  const had = memoryOf(home, task, arm, by);
  if (had) return { ...had, usdNow: 0 };
  const hunch = installed(home, arm), dir = kept(home, task, arm, by), log = join(dir, "cost.jsonl"), begun = join(dir, "part.json");
  let state = existsSync(begun) ? JSON.parse(readFileSync(begun, "utf8")) : null;
  if (state?.sha !== hunch.sha) { rmSync(dir, { recursive: true, force: true }); state = null; }
  mkdirSync(dir, { recursive: true });
  const before = readLines(log).length, at = place(home, task, { npm: hunch.npm, over: layers(dir) });
  try {
    knowHunch(at.user);
    const agent = at.agentEnv(), real = spawnSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).stdout.trim();
    const env = { ...process.env, ...agent, HUNCH_SYNTH_PROVIDER: by, HUNCH_INITIATOR: by === "deterministic" ? undefined : by, REAL_CLAUDE: real, COST_LOG: log, PATH: [helpers(at.dir).bin, agent.PATH].join(delimiter) };
    const run = (...args) => { const r = spawnSync(process.execPath, [hunch.cli, ...args], { cwd: at.root, env, encoding: "utf8", timeout }); if (r.status !== 0) throw new Error(`hunch ${args[0]}: ${(r.stderr || r.stdout || r.error?.message || "").slice(-300)}`); return r.stdout; };
    const save = () => {
      at.stop();
      const next = join(dir, `layer-${String(layers(dir).length).padStart(3, "0")}`);
      // A Python environment names the folder it is in, and this one is about to go: a run takes the base's.
      const parts = readdirSync(at.upper).filter((f) => f !== ".venv").map((f) => join(at.upper, f));
      mkdirSync(`${next}.part`, { recursive: true });
      const r = spawnSync("cp", ["-a", "-t", `${next}.part`, ...parts], { encoding: "utf8" });
      if (r.status !== 0) throw new Error(r.stderr);
      renameSync(`${next}.part`, next);
      writeFileSync(begun, JSON.stringify({ sha: hunch.sha, learned }));
    };
    const shas = captured(commits(at.root, task.base), task), learned = state?.learned ?? [];
    if (!state) run("init");
    const uses = selected(run("provider"));
    if (uses !== by) throw new Error(`Hunch would learn with ${uses}, not with ${by}`);
    const folder = join(at.root, ".hunch", "decisions"), drafts = () => (existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".json")) : []), madeBy = (f) => providerOf(JSON.parse(readFileSync(join(folder, f), "utf8")));
    try {
      for (const sha of shas) if (!learned.includes(sha)) {
        const had = drafts(), asked = readLines(log).length;
        run("sync", sha, "--no-commit", "--quiet");
        const fresh = drafts().filter((f) => !had.includes(f)), wrong = mislearned(by, readLines(log).slice(asked), fresh.map(madeBy));
        // Not kept, so the next start learns this commit again.
        if (wrong) { for (const f of fresh) rmSync(join(folder, f)); throw new Error(`${sha.slice(0, 8)}: ${wrong}`); }
        learned.push(sha);
      }
    } finally { if (learned.length < shas.length) save(); }
    run("index");
    git(at.root, "-c", "core.hooksPath=/dev/null", "add", "-A");
    git(at.root, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Set up the assistant");
    save();
    const made = drafts().map(madeBy).filter((x) => x === ASSISTANT).length;
    if (by !== "deterministic" && shas.length && !made) throw new Error(`Nothing was learned with ${by}`);
    const count = (kind) => { const f = join(at.root, ".hunch", kind); return existsSync(f) ? readdirSync(f).filter((x) => x.endsWith(".json")).length : 0; };
    const calls = readLines(log), note = { sha: hunch.sha, version: hunch.version, by, commits: shas.length, records: count("decisions") + count("bugs") + count("constraints"), byAssistant: made, calls: calls.length, usd: sum(calls.map((c) => c.usd)) };
    writeFileSync(join(dir, "done.json"), JSON.stringify(note));
    rmSync(begun, { force: true });
    return { ...note, over: layers(dir), usdNow: sum(calls.slice(before).map((c) => c.usd)) };
  } catch (e) {
    throw Object.assign(e, { usdNow: sum(readLines(log).slice(before).map((c) => c.usd)) });
  } finally { at.dispose(); }
}

/** Hunch in a fresh copy: the index is rebuilt for this path, as after a clone, and its hooks are timed. */
export function useHunch(home, arm, at, log) {
  knowHunch(at.user);
  const hunch = installed(home, arm), agent = at.agentEnv(), env = { ...process.env, ...agent, HUNCH_SYNTH_PROVIDER: "deterministic" };
  const r = spawnSync(process.execPath, [hunch.cli, "index"], { cwd: at.root, env, encoding: "utf8", timeout: 300_000 });
  if (r.status !== 0) throw new Error(`hunch index: ${(r.stderr || r.stdout).slice(-300)}`);
  // The hooks are timed by the `node` that starts them. A changed settings file would make Hunch warn that its hooks are missing.
  const { bin, timer, server: timed } = helpers(at.dir), quote = (x) => `'${x.replaceAll("'", `'\\''`)}'`, node = spawnSync("sh", ["-c", "command -v node"], { env: agent, encoding: "utf8" }).stdout.trim();
  writeFileSync(join(bin, "node"), `#!/bin/sh\ncase "$1 $2" in "-e "*hunch-hook-launch*) exec ${quote(node)} ${quote(timer)} ${quote(log)} "$@";; esac\nexec ${quote(node)} "$@"\n`, { mode: 0o755 });
  git(at.root, "-c", "core.hooksPath=/dev/null", "add", "-A");
  git(at.root, "-c", "core.hooksPath=/dev/null", "commit", "-q", "--amend", "--no-edit");
  const { hunch: server } = JSON.parse(readFileSync(join(at.root, ".mcp.json"), "utf8")).mcpServers;
  return JSON.stringify({ mcpServers: { hunch: { ...server, command: node, args: [timed, log, "--", server.command, ...(server.args ?? [])] } } });
}
