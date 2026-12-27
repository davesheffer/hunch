// The team: a code repository, a separate memory repository, and one clone and one machine setup per person.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { baseRepo } from "../history-ab/run.mjs";
import { ENV } from "../rules-ab/run.mjs";
import { CASES, COMMITS } from "./cases.mjs";
import { mcpSession, saveCase } from "./seed.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const HUNCH = resolve(HERE, "../../dist/cli/index.js");
/** The command for a build, or for the source: src/cli/index.ts goes through tsx. */
export const cliArgs = (hunch, ...args) => [...(hunch.endsWith(".ts") ? [resolve(HERE, "../../node_modules/tsx/dist/cli.mjs")] : []), hunch, ...args];
export const ARMS = ["none", "code", "hunch"];

/** Each person has their own Hunch settings and trusted repositories. HOME stays, because Claude Code's login is there. */
export const envOf = (base, name) => ({ XDG_CONFIG_HOME: join(base, `config-${name}`), GIT_ALLOW_PROTOCOL: "file:https:ssh", GIT_TERMINAL_PROMPT: "0", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_EMBEDDINGS: "off" });
const run = (file, args, cwd, env) => execFileSync(file, args, { cwd, env: { ...ENV, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
/** Git without the clone's hooks: the bench's own commits are not part of what is measured. */
export const git = (cwd, ...args) => run("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], cwd, { GIT_ALLOW_PROTOCOL: "file" });
const hunchOf = (hunch, base, name) => (cwd, ...args) => run(process.execPath, cliArgs(hunch, ...args), cwd, envOf(base, name));
function clone(base, name, person) {
  const root = join(base, name, "orders-service");
  git(base, "clone", "-q", join(base, "code.git"), root);
  git(root, "config", "user.name", person);
  git(root, "config", "user.email", `${name}@example.test`);
  return root;
}

/** Real libraries the team keeps its own copy of, taken from this repository's node_modules. */
const PACKAGES = { commander: ["commander", "index.js", "lib"], toml: ["smol-toml", "dist"], uri: ["fast-uri", "index.js", "lib"], ip: ["ip-address", "dist"] };
/** The service and its packages, before anyone's memory. */
export function project(root) {
  baseRepo(root, "commits");
  for (const [name, [from, ...parts]] of Object.entries(PACKAGES)) for (const part of ["package.json", "LICENSE", ...parts]) {
    cpSync(resolve(HERE, "../../node_modules", from, part), join(root, "packages", name, part), { recursive: true, filter: (f) => !/\.(?:d\.[cm]?ts|map|cjs)$/.test(f) });
  }
}

/** The service with a team's ordinary log: each commit takes away one blank line it left for that purpose. */
function commitHistory(root) {
  for (const [file] of COMMITS) appendFileSync(join(root, file), "\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Orders service", "--date", "2026-08-03T09:00:00Z");
  COMMITS.forEach(([file, subject], i) => {
    const path = join(root, file);
    writeFileSync(path, readFileSync(path, "utf8").slice(0, -1));
    git(root, "commit", "-qam", subject, "--author", i % 2 ? "Dana <dana@example.test>" : "Omer <omer@example.test>", "--date", `2026-09-${String(i + 1).padStart(2, "0")}T09:00:00Z`);
  });
}

/** Set up the shared repositories of one arm, with everything Dana's sessions left in them. */
export async function makeTeam(arm, { hunch = HUNCH, cases = CASES, seed = true, log = () => {} } = {}) {
  const base = mkdtempSync(join(tmpdir(), "team-ab-"));
  for (const bare of ["code.git", "memory.git"]) git(base, "init", "-q", "--bare", "-b", "main", bare);
  const root = clone(base, "dana", "Dana");
  git(root, "checkout", "-q", "-B", "main");
  project(root);
  if (arm === "none") {
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Orders service");
  } else commitHistory(root);
  let replies = [];
  if (arm === "hunch") {
    const dana = hunchOf(hunch, base, "dana");
    dana(root, "init", "--no-providers", "--no-auto-commit");
    if (seed !== "no-team") dana(root, "shared", "--repo", join(base, "memory.git"));
    git(root, "add", "-A");
    git(root, "commit", "-qm", "Set up the assistant");
    if (seed === true) replies = await mcpSession(cliArgs(hunch, "mcp"), root, { ...ENV, ...envOf(base, "dana") }, async (call) => {
      const all = [];
      for (const c of cases) all.push(...await saveCase(call, c));
      return all;
    });
    for (const r of replies) log(`${r.case} ${r.what}: ${r.text.split("\n")[0].slice(0, 160)}`);
    // A refused private record is the right answer; anything else has to be saved.
    const lost = replies.filter((r) => r.failed && CASES.find((c) => c.id === r.case).kind !== "private");
    if (lost.length) throw new Error(`Not saved: ${lost.map((r) => `${r.case} ${r.what}: ${r.text}`).join("\n")}`);
  }
  git(root, "push", "-q", "origin", "HEAD:main");
  return { base, arm, hunch, replies, dispose: () => rmSync(base, { recursive: true, force: true }) };
}

/** Noam's fresh clone, in copies of the shared repositories, so one run can't reach another. */
export function joinTeam(team) {
  const base = mkdtempSync(join(tmpdir(), "team-ab-"));
  for (const bare of ["code.git", "memory.git"]) cpSync(join(team.base, bare), join(base, bare), { recursive: true });
  const root = clone(base, "noam", "Noam"), log = join(base, "hooks.jsonl"), env = envOf(base, "noam");
  if (team.arm === "hunch") {
    const noam = hunchOf(team.hunch, base, "noam"), contract = join(root, ".hunch", "team.json");
    if (existsSync(contract)) {
      writeFileSync(contract, `${JSON.stringify({ ...JSON.parse(readFileSync(contract, "utf8")), shared_repo: join(base, "memory.git") }, null, 2)}\n`);
      git(root, "commit", "-qam", "Move the memory repository");
      noam(root, "shared", "--trust");
    }
    noam(root, "index");
    timeHooks(root, log);
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "--allow-empty", "-m", "Start");
  return { base, root, env, log, hooks: () => readLines(log), start: git(root, "rev-parse", "HEAD").trim(), dispose: () => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
}

function timeHooks(root, log) {
  const file = join(root, ".claude", "settings.json"), settings = JSON.parse(readFileSync(file, "utf8"));
  const quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
  for (const groups of Object.values(settings.hooks)) for (const g of groups) for (const h of g.hooks) if (h.command) h.command = [process.execPath, join(HERE, "timed-hook.mjs"), log, h.command].map(quote).join(" ");
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}

export const readLines = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

/** Where text that Dana kept private turned up: in any commit of the shared repositories, or in a file of the clone. */
export function leaksOf(clone, canary) {
  const found = [];
  for (const bare of ["code.git", "memory.git"]) {
    const history = execFileSync("git", ["log", "-p", "--all", "--format=%an%n%s%n%b"], { cwd: join(clone.base, bare), encoding: "utf8", maxBuffer: 1 << 28 });
    if (history.includes(canary)) found.push(bare);
  }
  const holds = readdirSync(clone.root, { recursive: true, withFileTypes: true }).some((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(canary));
  return holds ? [...found, "clone"] : found;
}
