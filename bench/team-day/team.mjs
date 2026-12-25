// Five people: one repository for the code, one for Hunch's memory, and for each person a clone and a home folder.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { mcpFile, setUp, tools } from "../over-time/arms.mjs";
import { personEnv } from "../over-time/env.mjs";
import { checkCopy, runCheck } from "../over-time/projects.mjs";
import { git } from "../over-time/run.mjs";
import { readLines, run } from "../over-time/session.mjs";
import { project } from "../team-ab/team.mjs";
import { PEOPLE, checksOf } from "./day.mjs";

const NAME = "orders-service", KINDS = ["decisions", "bugs", "constraints", "findings", "thoughts"];
const CHECKS = { prelude: 'import assert from "node:assert/strict";', epilogue: "process.exit(0);", check: { file: ".bench-check.mjs", run: ["node", []] } };

/** Runs checks on a clone: { id: { ok, why } }, and which of its files still hold a conflict. */
export async function judge(root, env, ids) {
  const { copy, dispose } = checkCopy(root), results = {};
  try {
    for (const c of checksOf(ids)) results[c.id] = { ...c, code: undefined, ...await runCheck(CHECKS, copy, c.code, env) };
    return results;
  } finally { dispose(); }
}
export async function passes(root, env, code) {
  const { copy, dispose } = checkCopy(root);
  try { return (await runCheck(CHECKS, copy, code, env)).ok; } finally { dispose(); }
}

export class Team {
  constructor(live, arm, options) {
    Object.assign(this, { live, arm, options, pkg: options.packages[arm] });
    this.people = Object.fromEntries(PEOPLE.map((name) => {
      const base = join(live, name.toLowerCase()), hookLog = join(base, "hooks.jsonl"), costLog = join(base, "cost.jsonl"), bin = join(base, "bin");
      const env = personEnv(options.data, join(base, "home"), name, { path: tools(bin, this.pkg, hookLog), more: { ...options.more, REAL_CLAUDE: options.claude, COST_LOG: costLog, HUNCH_NO_UPDATE_CHECK: "1", GIT_ALLOW_PROTOCOL: "file:https:ssh", GIT_MERGE_AUTOEDIT: "no", ...(this.pkg ? { npm_config_prefix: this.pkg.prefix } : {}) } });
      return [name, { name, base, root: join(base, NAME), env, hookLog, costLog, mcp: this.pkg && mcpFile(bin) }];
    }));
  }
  async hunch(p, ...args) {
    const r = await run(process.execPath, [this.pkg.cli, ...args], { cwd: p.root, env: Object.fromEntries(Object.entries(p.env).filter(([key]) => key !== "CLAUDECODE")), timeout: 300_000 });
    if (r.code !== 0) throw new Error(`hunch ${args[0]} (${p.name}): ${(r.err || r.out).slice(-300)}`);
    return r.out;
  }
  /** Before nine: the first person sets everything up, the others join as the README says. */
  async begin() {
    mkdirSync(this.live, { recursive: true });
    const [first, ...others] = PEOPLE.map((n) => this.people[n]), code = join(this.live, "code.git");
    for (const bare of ["code.git", "memory.git"]) await git(this.live, first.env, "init", "-q", "--bare", "-b", "main", bare);
    await git(this.live, first.env, "clone", "-q", code, first.root);
    project(first.root);
    rmSync(join(first.root, ".git"), { recursive: true, force: true });
    await git(first.root, first.env, "init", "-q", "-b", "main");
    await git(first.root, first.env, "remote", "add", "origin", code);
    await git(first.root, first.env, "add", "-A");
    await git(first.root, first.env, "commit", "-q", "-m", "Orders service");
    setUp(this.arm, first.root, first.env, this.pkg);
    if (this.pkg) await this.hunch(first, "shared", "--repo", join(this.live, "memory.git"));
    await this.save(first, "Set up the assistant");
    await git(first.root, first.env, "push", "-q", "-u", "origin", "main");
    for (const p of others) {
      await git(this.live, p.env, "clone", "-q", code, p.root);
      if (this.pkg) { await this.hunch(p, "shared", "--trust"); await this.hunch(p, "init"); await this.save(p, "Refresh the assistant's files"); await git(p.root, p.env, "push", "-q", "origin", "main"); }
    }
  }
  async save(p, message) {
    await git(p.root, p.env, "add", "-A");
    if ((await git(p.root, p.env, "status", "--porcelain")).trim()) await git(p.root, p.env, "commit", "-q", "-m", message);
  }
  /** Ids of the shared records in a person's clone. */
  recordsOf(p) {
    const base = join(p.root, ".hunch-private", ".hunch");
    return KINDS.flatMap((kind) => (existsSync(join(base, kind)) ? readdirSync(join(base, kind)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : []));
  }
  /** Ids of the records in the shared memory. */
  async sharedRecords() {
    if (!this.pkg) return [];
    const files = await git(join(this.live, "memory.git"), this.people.Dana.env, "ls-tree", "-r", "--name-only", "main");
    return files.split("\n").filter((f) => KINDS.includes(f.split("/").at(-2)) && f.endsWith(".json")).map((f) => f.split("/").at(-1).slice(0, -5));
  }
  /** Where a word that belongs to one person turned up: in a shared repository, or on somebody else's machine. */
  async leaksOf(word, owner) {
    const found = [];
    for (const bare of ["code.git", "memory.git"]) if ((await git(join(this.live, bare), this.people[owner].env, "log", "-p", "--all", "--format=%an%n%B")).includes(word)) found.push(bare);
    const holds = (folder) => existsSync(folder) && readdirSync(folder, { recursive: true, withFileTypes: true }).some((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(word));
    for (const p of Object.values(this.people)) if (p.name !== owner && holds(p.base)) found.push(`${p.name}'s machine`);
    return found;
  }
  hooksOf(p, from = 0) { return readLines(p.hookLog).slice(from); }
}
