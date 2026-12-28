/** A project whose memory lives outside its repository: what leaves with it, and what the next
 *  person, computer or project is told. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cleanupDir, personTokenEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { anyFileHolds, cli, hook, mcp, type Member } from "./team-fixture.js";

const git = (m: Member, ...args: string[]): string =>
  execFileSync("git", args, { cwd: m.root, env: m.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const signed = { provenance: { source: "human_confirmed", confidence: 1, evidence: [] } };
const DECISION = (id: string, title: string, more: object = {}) => ({
  id, title, topic: null, status: "accepted", context: "", decision: `${title} it is`, consequences: [], alternatives_rejected: [],
  related_components: [], related_files: ["src/tax.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
  date: "2026-01-01T00:00:00Z", valid_from: "2026-01-01T00:00:00Z", ...signed, ...more,
});
const RULE = (id: string, statement: string) => ({
  id, type: "correctness", statement, scope: ["src/**"], severity: "blocking", enforcement: "advisory_v1", rationale: "", source_decision: null,
  violations: [], status: "active", valid_from: "2026-01-01T00:00:00Z", valid_to: null, ...signed,
});
const record = (m: Member, kind: string, r: { id: string }): void => {
  mkdirSync(join(m.root, ".hunch", kind), { recursive: true });
  writeFileSync(join(m.root, ".hunch", kind, `${r.id}.json`), `${JSON.stringify(r, null, 2)}\n`);
};
const commit = (m: Member, message: string): void => { git(m, "add", "-A"); git(m, "commit", "-qm", message); };

/** One person's computer; `on(name, url)` puts a clone of a project on it. */
function computer(base: string, name: string): { env: NodeJS.ProcessEnv; on: (dir: string, from?: string) => Member } {
  const home = join(base, `home-${name}`);
  mkdirSync(home, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "file", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_EMBEDDINGS: "off", HUNCH_DAEMON: "0",
    HUNCH_NO_UPDATE_CHECK: "1", NO_COLOR: "1",
  };
  for (const k of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "CI"]) delete env[k];
  return { env, on: (dir, from) => {
    const root = join(base, dir), m: Member = { name, root, env };
    if (from) execFileSync("git", ["clone", "-q", from, root], { env, stdio: "ignore" });
    else { mkdirSync(join(root, "src"), { recursive: true }); git(m, "init", "-q", "-b", "main"); }
    git(m, "config", "user.name", name); git(m, "config", "user.email", `${name.toLowerCase()}@team.test`); git(m, "config", "commit.gpgsign", "false");
    if (!from) { writeFileSync(join(root, "src/tax.ts"), "export const tax = 1;\n"); commit(m, "start"); }
    return m;
  } };
}
const bare = (base: string, name: string): string => {
  const dir = join(base, name);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", dir]);
  return dir;
};

test("documents Hunch made from the memory go when the memory goes, and one it can't clean is named", { timeout: 240_000 }, () => {
  const base = tempDir("hunch-away-docs-");
  try {
    const ann = computer(base, "Ann").on("shop");
    cli(ann, ["init", "--no-index", "--no-providers"]);
    git(ann, "config", "core.hooksPath", join(base, "none")); // a capture still running after the commit would tidy up first
    record(ann, "decisions", DECISION("dec_away000001", "KESTREL cents"));
    record(ann, "constraints", RULE("con_away000001", "Never KESTREL round tax"));
    cli(ann, ["export-adr"]); cli(ann, ["export-hld"]); cli(ann, ["export-hld", "docs/other.md"]);
    writeFileSync(join(ann.root, "docs/other.md"), readFileSync(join(ann.root, "docs/other.md"), "utf8") + "\nmy own line\n");
    commit(ann, "with documents");
    assert.match(git(ann, "grep", "-l", "KESTREL"), /docs\/adr\/[\s\S]*docs\/hld\/HLD\.md/);

    const said = cli(ann, ["private", "--no-hook"], { env: personTokenEnv(join(base, "person")) });
    commit(ann, "move");
    assert.deepEqual(git(ann, "grep", "-l", "KESTREL").split("\n"), ["docs/other.md"], "only the file somebody edited by hand is left");
    assert.match(said, /docs\/adr.*docs\/hld\/HLD\.md|docs\/hld\/HLD\.md.*docs\/adr/, "says which documents changed");
    assert.match(said, /⛔[^\n]*docs\/other\.md[\s\S]*next: review, then commit/, "the one that still tells is named before the commit is suggested");
    assert.doesNotMatch(cli(ann, ["sync"]), /docs\/adr/, "and nothing points at the documents that went");
  } finally { cleanupDir(base); }
});

test("saved records about code that is not here yet are said to be on their way, for two weeks", { timeout: 240_000 }, () => {
  const base = tempDir("hunch-away-early-");
  try {
    const ann = computer(base, "Ann").on("shop"), memory = join(base, "memory", ".hunch");
    mkdirSync(memory, { recursive: true });
    cli(ann, ["init", "--no-index", "--no-providers"]);
    cli(ann, ["private", memory, "--no-hook"]);
    commit(ann, "private");
    const put = (age: number): void => {
      const date = new Date(Date.now() - age * 86_400_000).toISOString();
      mkdirSync(join(memory, "decisions"), { recursive: true });
      writeFileSync(join(memory, "decisions", "dec_early00001.json"), JSON.stringify(DECISION("dec_early00001", "Retry twice", { related_files: ["src/retry.ts"], commit: "a".repeat(40), date, valid_from: date })));
    };
    put(1);
    const fresh = cli(ann, ["sync"]);
    assert.match(fresh, /1 saved record is about code that hasn't reached this copy yet/);
    assert.doesNotMatch(fresh, /Needs you|dec_early00001/);
    put(20);
    assert.match(cli(ann, ["sync"]), /Needs you[\s\S]*dec_early00001/);
  } finally { cleanupDir(base); }
});

/** Ann's project with its memory in a private repository, pushed, and that repository's address. */
function privateProject(base: string): { ann: Member; code: string; memory: string } {
  const code = bare(base, "code.git"), memory = bare(base, "memory.git"), ann = computer(base, "Ann").on("ann");
  git(ann, "remote", "add", "origin", code);
  cli(ann, ["init", "--no-index", "--no-providers"]);
  record(ann, "decisions", DECISION("dec_priv000001", "KESTREL cents"));
  commit(ann, "with memory");
  git(ann, "push", "-q", "-u", "origin", "main");
  cli(ann, ["private", "--repo", memory]);
  commit(ann, "move"); git(ann, "push", "-q");
  return { ann, code, memory };
}

test("on another computer a private project says that its memory is elsewhere and how to connect it", { timeout: 300_000 }, async () => {
  const base = tempDir("hunch-away-second-");
  try {
    const { code, memory } = privateProject(base);
    const line = /isn't connected on this computer[\s\S]*hunch private --repo <its address>/;
    const home = computer(base, "Ann2").on("ann2", code), start = { hook_event_name: "SessionStart", session_id: `s1-${base}`, source: "startup" };
    git(home, "config", "user.email", "ann@team.test"); // the same person
    const said = hook(home, start);
    assert.match(said, line);
    assert.match(said, /tell them this once/, "somebody who works here is told");
    assert.doesNotMatch(hook(home, { hook_event_name: "UserPromptSubmit", session_id: `s1-${base}`, prompt: "make src/tax.ts faster" }), /isn't connected|Hunch rule:/, "once, and no save is promised");
    assert.match(hook(home, { ...start, session_id: `s2-${base}` }), /don't raise it unless the user asks/, "the next session doesn't ask for it again");
    assert.match(hook(home, { hook_event_name: "UserPromptSubmit", session_id: `s2-${base}`, prompt: "No, never use floats for money, always use cents" }), /tell them this once/, "but what they want kept would be lost");
    const passerBy = computer(base, "Cy").on("cy", code);
    assert.match(hook(passerBy, { ...start, session_id: `c1-${base}` }), /don't raise it unless the user asks/);
    const edit = { hook_event_name: "PreToolUse", session_id: `c2-${base}`, tool_name: "Edit", tool_input: { file_path: join(passerBy.root, "src/tax.ts"), old_string: "1", new_string: "2" } };
    assert.match(hook(passerBy, edit), /isn't connected on this computer/, "cloned while the session ran: the first edit says it");
    assert.doesNotMatch(hook(passerBy, edit), /isn't connected/, "once");

    assert.match(cli(home, []), /nothing on this computer[\s\S]*hunch private --repo <its address>/);
    const sync = cli(home, ["sync"]);
    assert.match(sync, line); assert.doesNotMatch(sync, /in order/);
    assert.match(cli(home, ["why", "src/tax.ts"]), line);
    const [why, save] = await mcp(home, [["hunch_why", { target: "src/tax.ts" }], ["hunch_record_decision", { decision: { title: "Use cents", decision: "cents" } }]]);
    assert.match(why!, line);
    assert.match(save!, /hunch private --repo <its address>/, "a refused save asks for the address, not for an empty second memory");

    cli(home, ["private", "--repo", memory]);
    assert.doesNotMatch(cli(home, ["sync"]), /isn't connected/);
    assert.match(cli(home, ["why", "src/tax.ts"]), /KESTREL/);
  } finally { cleanupDir(base); }
});

test("a new session fetches what another computer saved, without waiting for it", { timeout: 300_000 }, async () => {
  const base = tempDir("hunch-away-news-");
  try {
    const { ann, code, memory } = privateProject(base);
    const home = computer(base, "Ann2").on("ann2", code);
    cli(home, ["private", "--repo", memory]);
    await mcp(ann, [["hunch_record_decision", { decision: { title: "OSPREY tax by country", decision: "each country", related_files: ["src/tax.ts"] } }]]);
    for (const f of ["hunch-last-pull.json", "hunch-pull-asked"]) rmSync(join(home.root, ".hunch-private/.git", f), { force: true });
    const asked = join(home.root, ".hunch-private/.git/hunch-pull-asked");
    const on = { HUNCH_TEAM_REFRESH: "1" }; // the runner turns it off
    hook(home, { hook_event_name: "SessionStart", session_id: `n1-${base}`, source: "startup" }, on);
    assert.ok(existsSync(asked), "asked in the background");
    const decisions = join(home.root, ".hunch-private/.hunch/decisions");
    const arrived = (): boolean => anyFileHolds(decisions, "OSPREY");
    for (let i = 0; i < 120 && !arrived(); i++) await new Promise((r) => setTimeout(r, 500));
    assert.ok(arrived(), "it is there for the next prompt");
    const first = statSync(asked).mtimeMs;
    hook(home, { hook_event_name: "UserPromptSubmit", session_id: `n1-${base}`, prompt: "make src/tax.ts faster" }, on);
    assert.equal(statSync(asked).mtimeMs, first, "at most once a minute");
  } finally { cleanupDir(base); }
});

test("hunch init in a copy whose shared memory isn't trusted sets up that copy, and commits still work", { timeout: 300_000 }, () => {
  const base = tempDir("hunch-away-init-");
  try {
    const code = bare(base, "code.git"), memory = bare(base, "memory.git"), ann = computer(base, "Ann").on("ann");
    git(ann, "remote", "add", "origin", code);
    cli(ann, ["shared", "--repo", memory]); cli(ann, ["init"]);
    commit(ann, "set up"); git(ann, "push", "-q", "-u", "origin", "main");
    const ben = computer(base, "Ben").on("ben", code);
    const said = cli(ben, ["init"]);
    assert.match(said, /isn't connected on this machine[\s\S]*hunch shared --trust/);
    assert.ok(existsSync(join(ben.root, ".git/hooks/pre-commit")));
    assert.ok(!existsSync(join(ben.root, ".hunch-private")), "trust stays the person's step");
    assert.equal(git(ben, "status", "--porcelain"), "", "and nothing of the project changed");
    writeFileSync(join(ben.root, "src/tax.ts"), "export const tax = 2;\n");
    commit(ben, "two");
    assert.equal(git(ben, "log", "-1", "--format=%s"), "two");
    // Ben works here now, so the assistant tells it once.
    assert.match(hook(ben, { hook_event_name: "SessionStart", session_id: `b1-${base}`, source: "startup" }), /tell them this once[\s\S]*hunch shared --trust/);
    assert.match(hook(ben, { hook_event_name: "SessionStart", session_id: `b2-${base}`, source: "startup" }), /don't raise it unless the user asks/);
    cli(ben, ["shared", "--trust"]); cli(ben, ["init"]);
    assert.equal(hook(ben, { hook_event_name: "SessionStart", session_id: `b3-${base}`, source: "startup" }).includes("isn't connected"), false);
  } finally { cleanupDir(base); }
});

test("one memory repository belongs to one project", { timeout: 300_000 }, () => {
  const base = tempDir("hunch-away-owner-");
  try {
    const { code, memory } = privateProject(base);
    const other = computer(base, "Dan").on("blog");
    writeFileSync(join(other.root, "post.md"), "hello\n"); commit(other, "another project");
    for (const how of ["private", "shared"]) {
      const r = spawnSync(process.execPath, hunchCliArgs(how, "--repo", memory), { cwd: other.root, env: other.env, encoding: "utf8" });
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /memory of another project[\s\S]*of its own for each project/);
      assert.ok(!existsSync(join(other.root, ".hunch-private")), "and no copy of it is left behind");
    }
    // A second clone, and the memory of an older version that names no project, stay usable.
    const second = computer(base, "Eve").on("eve", code);
    cli(second, ["private", "--repo", memory]);
    const old = bare(base, "old.git"), seed = computer(base, "Fay").on("seed");
    record(seed, "decisions", DECISION("dec_old0000001", "Old one")); commit(seed, "memory"); git(seed, "push", "-q", old, "main");
    cli(other, ["private", "--repo", old]);
  } finally { cleanupDir(base); }
});

test("records an older branch brings back are taken out again by the merge and by hunch sync", { timeout: 300_000 }, () => {
  const base = tempDir("hunch-away-back-");
  try {
    const { ann } = privateProject(base);
    const back = (branch: string, id: string): void => {
      git(ann, "checkout", "-q", "-b", branch, "HEAD~1");
      record(ann, "decisions", DECISION(id, "PLOVER rounding")); git(ann, "add", "-Af", ".hunch/decisions"); git(ann, "commit", "-qm", branch, "--no-verify");
      git(ann, "checkout", "-q", "main");
    };
    const here = (id: string): boolean => existsSync(join(ann.root, ".hunch/decisions", `${id}.json`));
    const there = (id: string): boolean => existsSync(join(ann.root, ".hunch-private/.hunch/decisions", `${id}.json`));
    back("old-1", "dec_back000001");
    const merged = spawnSync("git", ["merge", "-q", "--no-edit", "old-1"], { cwd: ann.root, env: ann.env, encoding: "utf8" });
    assert.match(merged.stdout + merged.stderr, /Moved 1 record that an older branch brought back[^\n]*dec_back000001[^\n]*Commit the deleted files/);
    assert.deepEqual([here("dec_back000001"), there("dec_back000001")], [false, true]);
    commit(ann, "out again");

    git(ann, "checkout", "-q", "old-1");
    cli(ann, ["sync"]);
    assert.ok(here("dec_back000001"), "the old branch itself keeps its files");
    git(ann, "checkout", "-q", "main");

    git(ann, "checkout", "-q", "-b", "old-2", "old-1");
    record(ann, "decisions", DECISION("dec_back000002", "PLOVER again")); git(ann, "add", "-Af", ".hunch/decisions"); git(ann, "commit", "-qm", "old-2", "--no-verify");
    git(ann, "checkout", "-q", "main");
    git(ann, "-c", "core.hooksPath=/dev/null", "merge", "-q", "--no-edit", "old-2");
    assert.match(cli(ann, ["sync"]), /✓ Moved 1 record[^\n]*dec_back000002/);
    assert.deepEqual([here("dec_back000002"), there("dec_back000002")], [false, true]);
  } finally { cleanupDir(base); }
});

test("hunch private --keep-public really brings new records back into the repository", { timeout: 240_000 }, async () => {
  const base = tempDir("hunch-away-keep-");
  try {
    const { ann } = privateProject(base);
    git(ann, "checkout", "-q", "-b", "older", "HEAD~1");
    assert.match(cli(ann, ["memory-policy", "status"]), /home=overlay[^\n]*kept by this clone/, "says the policy in use, not only the committed one");
    git(ann, "checkout", "-q", "main");
    const said = cli(ann, ["private", "--repo", git(ann, "-C", ".hunch-private", "remote", "get-url", "origin"), "--keep-public"]);
    assert.match(said, /new records are saved in this repository again[\s\S]*what moved out before stays/);
    assert.match(cli(ann, ["memory-policy", "status"]), /home=repo/);
    await mcp(ann, [["hunch_record_decision", { decision: { title: "HERON totals", decision: "yes" } }]]);
    assert.ok(anyFileHolds(join(ann.root, ".hunch/decisions"), "HERON"));
    assert.ok(git(ann, "ls-files", "-co", "--exclude-standard", ".hunch/decisions"), "and Git sees them");
    assert.match(cli(ann, ["why", "src/tax.ts"]), /KESTREL/);
  } finally { cleanupDir(base); }
});
