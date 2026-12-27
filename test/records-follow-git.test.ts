/** A record belongs to the branch and moment it was made on, whatever happens to the commit that
 *  happened to carry it. Real repositories, with Hunch's real hooks. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { elsewhere } from "../src/core/topics.js";
import { installPostCommitHook, installPreCommitHook, installPostCheckoutHook } from "../src/integrations/hooks.js";
import { flushCapture } from "../src/integrations/sync.js";
import { settleLandings, unmergedTag } from "../src/extractors/landing.js";
import { learnRewrites } from "../src/extractors/rewrites.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import type { Decision, Finding } from "../src/core/types.js";

const slash = (p: string): string => p.replace(/\\/g, "/");
const hook = [process.execPath, ...hunchCliArgs()].map((a) => (a.startsWith("--") ? a : `"${slash(a)}"`)).join(" ");

function repo(t: { after: (f: () => void) => void }) {
  const base = tempDir("hunch-follow-");
  t.after(() => cleanupDir(base));
  const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(base), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true" };
  delete env.HUNCH_SYNC;
  const root = join(base, "r");
  mkdirSync(join(root, "src"), { recursive: true });
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/local.json\n.hunch/*.sqlite*\n.hunch/pending*\n");
  writeFileSync(join(root, "src", "base.ts"), "export const base = 1;\n");
  git("add", "-A");
  git("commit", "-qm", "before Hunch");
  git("branch", "old");
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ auto_commit: "next-commit" }));
  git("add", "-A");
  git("commit", "-qm", "chore: add hunch");
  installPreCommitHook(root, hook);
  const open = <T>(use: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(root)); try { return use(s); } finally { s.close(); } };
  const branch = (): string => git("branch", "--show-current");
  const change = (name: string, text = name): void => { writeFileSync(join(root, "src", `${name}.ts`), `export const ${name} = () => "${text}";\n`); git("add", "src"); };
  const commit = (name: string, message = `feat: add ${name}`): string => { change(name); git("commit", "-qm", message); return git("rev-parse", "HEAD"); };
  /** What the post-commit hook does, awaited. */
  const capture = async (sha = git("rev-parse", "HEAD"), on = branch()): Promise<void> => {
    const s = new HunchStore(hunchPaths(root));
    try {
      s.json.ensureDirs();
      learnRewrites(root);
      s.json.refreshKept();
      settleLandings(s, root, { sha, branch: on });
      await syncCommit(s, root, sha, { localOnly: true, from: { branch: on } });
      flushCapture(s, hunchPaths(root).hunch, false, "hunch: capture");
    } finally { s.close(); }
  };
  const work = async (name: string, message?: string): Promise<string> => { const sha = commit(name, message); await capture(sha); return sha; };
  const said = (id: string, files = ["src/base.ts"], over: Partial<Decision> = {}): void => open((s) => {
    s.json.ensureDirs();
    s.json.put("decisions", {
      id, title: `${id} title`, topic: null, status: "accepted", context: "c", decision: `${id} decided`, consequences: [], alternatives_rejected: [], rejected_tripwires: [], premises: [],
      related_components: [], related_files: files, supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null,
      retired: { symbols: [], deps: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [...files, ...unmergedTag(root, branch())] }, date: "2026-01-01T00:00:00.000Z", ...over,
    } as Decision);
    flushCapture(s, hunchPaths(root).hunch, false, "hunch: capture");
  });
  const found = (id: string): void => open((s) => {
    s.json.ensureDirs();
    s.json.put("findings", { id, title: `${id} title`, observation: "o", evidence: ["src/base.ts:1"], affected_files: ["src/base.ts"], severity: "medium", triage: "open", observed_at: "2026-01-01T00:00:00.000Z", provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] } } as unknown as Finding);
    flushCapture(s, hunchPaths(root).hunch, false, "hunch: capture");
  });
  /** Decisions about a file that are told as in force. */
  const live = (name: string): Decision[] => open((s) => s.told().filter((d) => d.related_files.includes(`src/${name}.ts`) && d.status !== "superseded" && d.status !== "rejected" && !elsewhere(d)));
  const carried = (ref = "HEAD"): string[] => git("show", "--name-only", "--format=", ref).split("\n").filter((f) => f.startsWith(".hunch/"));
  return { base, root, env, git, open, change, commit, capture, work, said, found, live, carried };
}

test("a record made on main stays with main when a side branch makes the next commit", async (t) => {
  const r = repo(t);
  r.said("dec_talk");
  r.found("fnd_talk");
  r.git("checkout", "-qb", "spike");
  await r.work("spike");
  assert.deepEqual(r.carried(), [], "the spike's commit is about something else");
  r.git("checkout", "-q", "main");
  r.git("branch", "-qD", "spike");
  assert.equal(r.live("base")[0]?.id, "dec_talk");
  assert.equal(r.open((s) => s.recs("findings").length), 1);
  await r.work("next");
  assert.deepEqual(r.carried(), [".hunch/decisions/dec_talk.json", ".hunch/findings/fnd_talk.json"]);
});

test("a record two branches both carry is the same file on both, so merging them is no conflict", async (t) => {
  const r = repo(t);
  const base = await r.work("base2");
  r.git("checkout", "-qb", "feature");
  await r.work("one"); // carries base2's record, whose commit it has
  assert.equal(r.carried().length, 1);
  r.git("checkout", "-q", "main");
  await r.work("two");
  assert.equal(r.carried().length, 1);
  assert.equal(r.live("base2")[0]!.commit, base.slice(0, 7));
  r.git("merge", "-q", "--no-edit", "feature");
  assert.equal(r.live("base2").length, 1);
});

for (const undo of ["revert", "reset"] as const) test(`${undo} of a commit that carried another commit's record leaves that record alone`, async (t) => {
  const r = repo(t);
  await r.work("fee");
  await r.work("log");
  assert.equal(r.carried().length, 1, "the second commit carries the first one's record");
  if (undo === "revert") { r.git("revert", "--no-edit", "HEAD"); await r.capture(); } else r.git("reset", "-q", "--hard", "HEAD~1");
  assert.equal(r.live("fee").length, 1);
  if (undo === "revert") assert.deepEqual(r.live("log").map((d) => d.title), ['Revert "feat: add log"'], "the undone work's own record is not in force");
  assert.doesNotMatch(r.git("status", "--porcelain"), new RegExp(r.live("fee")[0]!.id), "told from the copy, no file nobody asked for");
  await r.work("next");
  assert.ok(r.carried().includes(`.hunch/decisions/${r.live("fee")[0]!.id}.json`), "and the next commit carries it again");
});

test("removing a record on purpose is not undone by its copy", async (t) => {
  const r = repo(t);
  r.said("dec_a");
  r.said("dec_b");
  r.commit("one");
  r.git("rm", "-q", ".hunch/decisions/dec_a.json");
  r.git("commit", "-qm", "chore: drop a record");
  r.open((s) => s.json.delete("decisions", "dec_b"));
  assert.deepEqual(r.live("base"), []);
  r.git("add", "-A");
  r.git("commit", "-qm", "chore: and another");
  r.commit("two");
  assert.deepEqual(r.live("base"), []);
  assert.deepEqual(r.carried(), []);
});

test("a retirement that a merge brought is not undone when a later commit goes", async (t) => {
  const r = repo(t);
  r.said("dec_a");
  r.commit("one");
  const file = join(r.root, ".hunch", "decisions", "dec_a.json");
  r.git("checkout", "-qb", "teammate");
  writeFileSync(file, readFileSync(file, "utf8").replace('"status": "accepted"', '"status": "rejected"'));
  r.git("commit", "-qam", "retire a");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "teammate");
  await r.capture();
  r.git("rm", "-q", "--cached", ".hunch/decisions/dec_a.json");
  rmSync(file);
  assert.equal(r.live("base").length, 0);
  assert.match(readFileSync(join(r.root, ".git", "hunch", "kept", "root", "decisions", "dec_a.json"), "utf8"), /rejected/);
});

for (const how of ["merge", "squash"] as const) test(`the author of a branch whose ${how} was undone elsewhere hears that it was reverted`, async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  r.said("dec_talk");
  await r.work("one");
  await r.work("two");
  r.git("checkout", "-q", "main");
  if (how === "merge") r.git("merge", "-q", "--no-ff", "--no-edit", "feature");
  else { r.git("merge", "-q", "--squash", "feature"); r.git("commit", "-qm", "feat: one and two (#1)"); }
  r.git("revert", "--no-edit", ...(how === "merge" ? ["-m", "1"] : []), "HEAD");
  r.open((s) => { s.json.refreshKept(); settleLandings(s, r.root); });
  const told = r.open((s) => s.told().map((d) => `${d.id} ${d.status} ${d.title}`));
  assert.match(told.join("\n"), /\(its commit was reverted\) feat: add two/);
  assert.doesNotMatch(told.join("\n"), /not merged yet/);
});

test("cherry-picking one commit of a branch brings its decision and not its neighbour's", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feat");
  await r.work("p1");
  const p2 = await r.work("p2");
  r.git("checkout", "-q", "main");
  r.git("cherry-pick", p2);
  await r.capture();
  assert.equal(r.live("p1").length, 0, "its code isn't here");
  assert.equal(r.live("p2").length, 1);
  assert.equal(r.open((s) => s.told()).filter((d) => d.related_files.includes("src/p2.ts") && d.status !== "superseded").length, 1, "told once");
  r.git("merge", "-q", "--no-edit", "feat");
  assert.equal(r.live("p1").length, 1);
  assert.equal(r.live("p2").length, 1);
});

test("a commit made with no branch checked out decides nothing for main", async (t) => {
  const r = repo(t);
  r.git("checkout", "-q", "--detach");
  const sha = await r.work("trial");
  r.git("checkout", "-q", "main");
  assert.equal(r.live("trial").length, 0);
  await r.work("next");
  assert.deepEqual(r.carried(), []);
  r.git("merge", "-q", "--no-edit", sha);
  assert.equal(r.live("trial").length, 1, "merged after all");
});

test("a rebase, a conflict in it, an amend after it and reset --soft leave one live record per change", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "f");
  for (const n of ["a", "b", "c"]) await r.work(n);
  r.git("checkout", "-q", "main");
  r.change("b", "main says so");
  r.git("commit", "-qm", "feat: main has b too");
  await r.capture();
  r.git("checkout", "-q", "f");
  assert.throws(() => r.git("rebase", "main"));
  r.change("b", "both");
  r.git("rebase", "--continue");
  await r.capture();
  const own = (n: string): string[] => r.live(n).map((d) => d.title).filter((x) => x === `feat: add ${n}`);
  for (const n of ["a", "b", "c"]) assert.deepEqual(own(n), [`feat: add ${n}`]);
  const shas = r.git("log", "--format=%H", "main..HEAD").split("\n");
  for (const n of ["a", "b", "c"]) assert.ok(shas.some((s) => s.startsWith(r.live(n).find((d) => d.title === `feat: add ${n}`)!.commit!)), `${n} names its new commit`);
  r.change("c", "amended");
  r.git("commit", "-q", "--amend", "--no-edit");
  await r.capture();
  assert.equal(r.live("c").length, 1, "an amended, rebased commit");
  r.git("reset", "-q", "--soft", "HEAD~1");
  r.git("commit", "-qm", "feat: c in other words");
  await r.capture();
  assert.deepEqual(r.live("c").map((d) => d.title), ["feat: c in other words"]);
});

test("a fixup folded by autosquash is no decision of its own", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "f");
  const a = await r.work("a");
  await r.work("b");
  r.change("a", "better");
  r.git("commit", "-q", "--fixup", a);
  await r.capture();
  r.git("rebase", "-q", "-i", "--autosquash", "main");
  await r.capture();
  assert.deepEqual([r.live("a").length, r.live("b").length], [1, 1]);
  assert.equal(r.open((s) => s.recs("decisions").filter((d) => d.title.startsWith("fixup!")).length), 0);
});

test("two things decided about one change both stay after a rebase; a second draft of it doesn't", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "f");
  const sha = r.commit("a");
  r.said("dec_x", ["src/a.ts"], { commit: sha.slice(0, 7) });
  r.said("dec_y", ["src/a.ts"], { commit: sha.slice(0, 7) });
  await r.capture(sha);
  r.git("checkout", "-q", "main");
  r.commit("m");
  r.git("checkout", "-q", "f");
  r.git("rebase", "-q", "main");
  // The capture of the old commit was still running when the rebase ended.
  await r.capture(sha, "f");
  await r.capture();
  const told = r.live("a");
  assert.deepEqual(told.map((d) => d.id).filter((id) => /^dec_[xy]$/.test(id)).sort(), ["dec_x", "dec_y"]);
  assert.ok(told.length <= 3 && told.filter((d) => d.title === "feat: add a").length <= 1);
});

test("on a branch without Hunch nothing is committed or left behind", async (t) => {
  const r = repo(t);
  installPostCheckoutHook(r.root, hook);
  await r.work("a");
  assert.match(r.git("status", "--porcelain"), /\.hunch\/decisions/);
  r.git("checkout", "-q", "old");
  assert.doesNotMatch(r.git("status", "--porcelain", "-uall"), /\.hunch\/(?:decisions|findings)/);
  const before = Number(r.git("rev-list", "--count", "HEAD"));
  r.commit("legacy");
  assert.equal(Number(r.git("rev-list", "--count", "HEAD")), before + 1);
  assert.deepEqual(r.carried(), []);
  r.git("checkout", "-q", "main");
  assert.equal(r.live("a").length, 1, "still told on main");
  await r.work("b");
  assert.equal(r.carried().length, 1, "and carried by its next commit");
  // What the hook runs, by hand: on a branch that has Hunch nothing is put away.
  await r.work("c");
  const stow = spawnSync(process.execPath, [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/cli/index.ts"), "fold-held", "--stow"], { cwd: r.root, env: r.env, encoding: "utf8" });
  assert.equal(stow.status, 0, stow.stderr);
  assert.equal(r.live("c").length, 1);
});

test("the hook waits for a rebase to end and then runs once", async (t) => {
  const r = repo(t);
  const log = join(r.base, "runs");
  const fake = join(r.base, "hunch.cjs");
  // Not ignored junk of a real capture: only counts how often, when and for which commit it ran.
  writeFileSync(fake, `require("fs").appendFileSync(${JSON.stringify(log)}, process.argv[2] + " " + (process.env.HUNCH_COMMIT || "") + " " + require("fs").existsSync(".git/rebase-merge") + "\\n");`);
  r.git("checkout", "-qb", "f");
  for (const n of ["a", "b", "c", "d"]) r.commit(n);
  r.git("checkout", "-q", "main");
  r.commit("m");
  r.git("checkout", "-q", "f");
  installPostCommitHook(r.root, `"${slash(process.execPath)}" "${slash(fake)}"`);
  r.git("rebase", "-q", "main");
  const runs = (): string[] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("sync")) : []);
  for (let i = 0; i < 100 && !runs().length; i++) await new Promise((done) => setTimeout(done, 100));
  await new Promise((done) => setTimeout(done, 1500));
  assert.deepEqual(runs(), [`sync ${r.git("rev-parse", "HEAD")} false`]);
});

test("a linked worktree can be removed after a commit, and its record is not lost", async (t) => {
  const r = repo(t);
  const wt = join(r.base, "wt");
  r.git("worktree", "add", "-q", wt, "-b", "side");
  writeFileSync(join(wt, "src", "w.ts"), "export const w = 1;\n");
  execFileSync("git", ["-C", wt, "add", "src"], { env: r.env });
  execFileSync("git", ["-C", wt, "commit", "-qm", "feat: add w"], { env: r.env, stdio: "ignore" });
  const sync = spawnSync(process.execPath, hunchCliArgs("sync", "--from-hook", "--quiet"), { cwd: wt, env: r.env, encoding: "utf8" });
  assert.equal(sync.status, 0, sync.stderr);
  r.git("worktree", "remove", wt);
  r.git("merge", "-q", "side");
  assert.equal(r.live("w").length, 1);
  assert.equal(readdirSync(join(r.root, ".hunch")).includes("decisions") && r.git("status", "--porcelain") !== "", false, "no file was put into the checkout");
  await r.work("next");
  assert.equal(r.carried().length, 1);
});

for (const [name, value] of [["off", false], ["for listed branches only", { branches: ["release"] }]] as const) {
  test(`with auto_commit ${name}, a linked worktree can be removed and its record returns once after the merge`, async (t) => {
    const r = repo(t);
    const config = join(r.root, ".hunch", "config.json");
    writeFileSync(config, `${JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), auto_commit: value }, null, 2)}\n`);
    r.git("add", "-f", ".hunch/config.json");
    r.git("commit", "-qm", "chore: settings");
    const wt = join(r.base, "wt");
    r.git("worktree", "add", "-q", wt, "-b", "side");
    writeFileSync(join(wt, "src", "w.ts"), "export const w = 1;\n");
    execFileSync("git", ["-C", wt, "add", "src"], { env: r.env });
    execFileSync("git", ["-C", wt, "commit", "-qm", "feat: add w"], { env: r.env, stdio: "ignore" });
    const hunch = (cwd: string, ...args: string[]): void => {
      const run = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env: { ...r.env, HUNCH_SYNC: "1" }, encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
    };
    const files = (): string[] => { try { return readdirSync(join(r.root, ".hunch", "decisions")).filter((f) => f.endsWith(".json")); } catch { return []; } };
    hunch(wt, "sync", "--from-hook", "--quiet");
    assert.equal(execFileSync("git", ["-C", wt, "status", "--porcelain"], { env: r.env, encoding: "utf8" }), "", "nothing untracked is left in the worktree");
    r.git("worktree", "remove", wt);

    hunch(r.root, "grounding", "--refresh", "--quiet");
    assert.deepEqual(files(), [], "not before its work is here");
    r.git("merge", "-q", "side");
    hunch(r.root, "grounding", "--refresh", "--quiet");
    assert.equal(files().length, 1, "the file is back for the person to commit");
    assert.equal(r.live("w").length, 1);

    rmSync(join(r.root, ".hunch", "decisions", files()[0]!));
    hunch(r.root, "grounding", "--refresh", "--quiet");
    assert.deepEqual(files(), [], "a file deleted by hand stays deleted");
  });
}

test("a record waiting in the main checkout doesn't stop the merge of worktrees that carry it", async (t) => {
  const r = repo(t);
  await r.work("one");
  const decisions = join(r.root, ".hunch", "decisions");
  const [waiting] = readdirSync(decisions);
  assert.match(r.git("status", "--porcelain", "-uall"), /^\?\? \.hunch\/decisions\//);
  const add = (name: string): string => {
    const wt = join(r.base, name);
    r.git("worktree", "add", "-q", wt, "-b", name);
    writeFileSync(join(wt, "src", `${name}.ts`), `export const ${name} = 1;\n`);
    execFileSync("git", ["-C", wt, "add", "src"], { env: r.env });
    execFileSync("git", ["-C", wt, "commit", "-qm", `feat: add ${name}`], { env: r.env, stdio: "ignore" });
    assert.deepEqual(r.carried(name), [`.hunch/decisions/${waiting}`]);
    return wt;
  };
  add("wa");
  assert.equal(existsSync(join(decisions, waiting!)), false, "the same file is not left in the way");
  assert.equal(r.live("one").length, 1, "and is still told here");
  add("wb");
  r.git("merge", "-q", "--no-edit", "wa");
  r.git("merge", "-q", "--no-edit", "wb");
  assert.equal(r.live("one").length, 1);
  assert.equal(r.git("status", "--porcelain", "-uall"), "");
});

test("a record a worktree took along still goes with the next commit here, and an edited one stays put", async (t) => {
  const r = repo(t);
  await r.work("one");
  const file = join(r.root, ".hunch", "decisions", readdirSync(join(r.root, ".hunch", "decisions"))[0]!);
  const side = (name: string): void => {
    const wt = join(r.base, name);
    r.git("worktree", "add", "-q", wt, "-b", name);
    writeFileSync(join(wt, "src", `${name}.ts`), `export const ${name} = 1;\n`);
    execFileSync("git", ["-C", wt, "add", "src"], { env: r.env });
    execFileSync("git", ["-C", wt, "commit", "-qm", `feat: add ${name}`], { env: r.env, stdio: "ignore" });
  };
  const text = readFileSync(file, "utf8");
  writeFileSync(file, text.replace(/\n$/, " \n"));
  side("wa");
  assert.equal(readFileSync(file, "utf8"), text.replace(/\n$/, " \n"), "somebody's own edit is never taken away");
  writeFileSync(file, text);
  side("wb");
  assert.equal(existsSync(file), false);
  r.commit("two");
  assert.equal(r.carried().length, 1, "the commit here carries it as before");
  r.git("merge", "-q", "--no-edit", "wb");
  assert.equal(r.live("one").length, 1);
});

test("copies stay in this clone and hold nothing private", async (t) => {
  const r = repo(t);
  const overlay = join(r.base, "overlay", ".hunch");
  mkdirSync(overlay, { recursive: true });
  process.env.HUNCH_PRIVATE_DIR = overlay;
  try { r.open((s) => s.putPrivate("decisions", secret())); } finally { delete process.env.HUNCH_PRIVATE_DIR; }
  const kept = join(r.root, ".git", "hunch", "kept");
  assert.equal(existsSync(kept) && JSON.stringify(readdirSync(kept, { recursive: true })).includes("dec_secret"), false);
  r.said("dec_open");
  assert.ok(existsSync(join(kept, "root", "decisions", "dec_open.json")));
  const clone = join(r.base, "clone");
  execFileSync("git", ["clone", "-q", r.root, clone], { env: r.env });
  assert.equal(existsSync(join(clone, ".git", "hunch")), false);
});
function secret(): Decision {
  return { id: "dec_secret", title: "secret", topic: null, status: "accepted", context: "c", decision: "d", consequences: [], alternatives_rejected: [], rejected_tripwires: [], premises: [], related_components: [], related_files: ["src/base.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null, retired: { symbols: [], deps: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, date: "2026-01-01T00:00:00.000Z" } as Decision;
}

test("a commit's record leaves the disk on another branch, is not taken along there, and goes with its own", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  r.git("checkout", "-q", "main");
  r.said("dec_said"); // in talk, on main
  r.change("hotfix"); r.git("commit", "-qm", "feat: add hotfix", "--no-verify"); await r.capture();
  const waiting = (): string[] => r.git("status", "--porcelain", "-uall").split("\n").filter((l) => l.includes(".hunch/")).sort();
  assert.equal(waiting().length, 2);
  r.git("checkout", "-q", "feature");
  const run = spawnSync(process.execPath, hunchCliArgs("workspaces", "snapshot", "--quiet"), { cwd: r.root, env: { ...r.env, HUNCH_SYNC: "1" }, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(waiting(), []);
  assert.equal(r.open((s) => s.told().some((d) => d.id === "dec_said")), true, "still in force from its copy");
  r.change("step"); r.git("add", "-A"); r.git("commit", "-qm", "Feature step 2");
  assert.deepEqual(r.carried(), []);
  r.git("checkout", "-q", "main");
  r.change("next"); r.git("commit", "-qm", "next on main");
  assert.equal(r.carried().length, 2, "nothing was lost");
});

test("a stash that holds waiting records can be popped after a commit", async (t) => {
  const r = repo(t);
  r.said("dec_said");
  r.git("stash", "push", "-qu");
  r.change("hotfix"); r.git("commit", "-qm", "hotfix");
  assert.deepEqual(r.carried(), []);
  assert.equal(r.open((s) => s.told().some((d) => d.id === "dec_said")), true, "told all the same");
  r.git("stash", "pop", "-q");
  r.change("next"); r.git("commit", "-qm", "next");
  assert.deepEqual(r.carried(), [".hunch/decisions/dec_said.json"]);
});

/** A pull request of `feat` that also carried two talks, merged as the host does it and then reverted. */
function revertedPullRequest(r: ReturnType<typeof repo>, how: "squash" | "merge"): void {
  r.git("checkout", "-qb", "feat");
  r.said("dec_mail");
  r.said("dec_cache", ["src/cache.ts"]);
  r.commit("cache");
  assert.equal(r.carried().length, 2);
  r.git("checkout", "-q", "main");
  if (how === "squash") { r.git("merge", "-q", "--squash", "feat"); r.git("commit", "-q", "--no-verify", "-m", "feat: add cache (#1)"); } else r.git("merge", "-q", "--no-ff", "--no-edit", "feat");
  r.git("revert", "--no-edit", ...(how === "merge" ? ["-m", "1"] : []), "HEAD");
}

for (const how of ["squash", "merge"] as const) test(`a reverted ${how} of a branch that still exists leaves the unrelated records it carried`, async (t) => {
  const r = repo(t);
  revertedPullRequest(r, how);
  assert.deepEqual(r.open((s) => s.told().map((d) => d.id)), ["dec_mail"], "the decision about the undone work goes, the other one stays");
  r.commit("next");
  assert.deepEqual(r.carried(), [".hunch/decisions/dec_mail.json"]);
  r.git("rm", "-q", ".hunch/decisions/dec_mail.json");
  r.git("commit", "-qm", "chore: drop it");
  assert.deepEqual(r.open((s) => s.told().map((d) => d.id)), [], "removed on purpose");
});

test("hunch sync brings back in a colleague's clone what a revert deleted along the way", async (t) => {
  const r = repo(t);
  revertedPullRequest(r, "squash");
  rmSync(join(r.root, ".git", "hunch", "kept"), { recursive: true, force: true }); // rmSync-ok: the copies of another clone are what is tested
  const sync = (): string => { const s = spawnSync(process.execPath, hunchCliArgs("sync"), { cwd: r.root, env: r.env, encoding: "utf8" }); assert.equal(s.status, 0, s.stderr); return s.stdout; };
  const ids = (): string[] => r.open((s) => s.told().map((d) => d.id)).filter((id) => /_(?:mail|cache)$/.test(id));
  assert.deepEqual(ids(), []);
  const said = sync();
  assert.match(said, /Brought back 1 record a revert deleted along the way: dec_mail/);
  assert.doesNotMatch(said, /dec_cache/);
  assert.deepEqual(ids(), ["dec_mail"]);
  assert.doesNotMatch(sync(), /Brought back/);
  r.commit("next");
  assert.ok(r.carried().includes(".hunch/decisions/dec_mail.json"));
  r.git("rm", "-q", ".hunch/decisions/dec_mail.json");
  r.git("commit", "-qm", "chore: drop it");
  rmSync(join(r.root, ".git", "hunch", "kept"), { recursive: true, force: true }); // rmSync-ok: the copies of another clone are what is tested
  assert.doesNotMatch(sync(), /Brought back/, "removed on purpose stays removed");
  assert.deepEqual(ids(), []);
});

test("hunch sync names a rule that went with a revert of its own files, and leaves it out", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feat");
  mkdirSync(join(r.root, ".hunch", "constraints"), { recursive: true });
  const rule = { id: "con_wide", statement: "Never log a token", scope: ["src/**"], severity: "blocking", status: "active", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } };
  writeFileSync(join(r.root, ".hunch", "constraints", "con_wide.json"), JSON.stringify(rule));
  r.git("add", "-A"); r.commit("cache");
  r.git("checkout", "-q", "main"); r.git("merge", "-q", "--squash", "feat"); r.git("commit", "-q", "--no-verify", "-m", "feat: add cache (#1)"); r.git("revert", "--no-edit", "HEAD");
  const s = spawnSync(process.execPath, hunchCliArgs("sync"), { cwd: r.root, env: r.env, encoding: "utf8" });
  assert.match(s.stdout, /A revert also deleted con_wide "Never log a token": git checkout [0-9a-f]{7}\^ -- \.hunch\/constraints\/con_wide\.json/);
  assert.equal(r.open((x) => x.recs("constraints").length), 0);
});
