/** The post-commit hook works in the background. A checkout, a merge or the next commit can come
 *  first, and none of them may cost a record or run into one. Real repositories and hooks. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { decisionId } from "../src/core/ids.js";
import { ownCommits } from "../src/extractors/git.js";
import { missedCommits } from "../src/synthesis/catchup.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import { installPostCommitHook, installPreCommitHook } from "../src/integrations/hooks.js";
import type { Decision } from "../src/core/types.js";

const env: NodeJS.ProcessEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
delete env.HUNCH_SYNC;
const slash = (p: string): string => p.replace(/\\/g, "/");
const launcher = `"${slash(process.execPath)}" "${slash(resolve("node_modules/tsx/dist/cli.mjs"))}" "${slash(resolve("src/cli/index.ts"))}"`;

function repo(t: { after: (f: () => void) => void }, hooks: boolean) {
  const root = tempDir("hunch-moved-");
  t.after(() => cleanupDir(root));
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(root, ".hunch"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/local.json\n.hunch/*.sqlite*\n");
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ auto_commit: "next-commit" }));
  const seeded = new HunchStore(hunchPaths(root));
  try { seeded.json.ensureDirs(); } finally { seeded.close(); }
  git("add", "-A");
  git("commit", "-qm", "init");
  if (hooks) { installPostCommitHook(root, launcher, { commit: true }); installPreCommitHook(root, launcher); }
  const commit = (name: string): string => {
    writeFileSync(join(root, "src", `${name}.ts`), `export const ${name} = () => 1;\n`);
    git("add", "src");
    git("commit", "-qm", `feat: add ${name}`);
    return git("rev-parse", "HEAD");
  };
  const file = (sha: string): string => join(root, ".hunch", "decisions", `${decisionId(sha)}.json`);
  const record = (sha: string): Decision | null => (existsSync(file(sha)) ? JSON.parse(readFileSync(file(sha), "utf8")) as Decision : null);
  const until = async (done: () => boolean, what: string): Promise<void> => {
    for (let i = 0; i < 900 && !done(); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(done(), what);
  };
  return { root, git, commit, file, record, until };
}

test("each commit is captured for itself and its branch, however fast HEAD moves on", async (t) => {
  const r = repo(t, true);
  assert.match(readFileSync(join(r.root, ".git", "hooks", "post-commit"), "utf8"), /HUNCH_COMMIT="\$\(git rev-parse/);
  r.git("checkout", "-qb", "feature");
  const one = r.commit("one"), two = r.commit("two");
  r.git("checkout", "-q", "main");
  // The first record may have made it into the second commit, on feature.
  const record = (sha: string): Decision | null => {
    const show = spawnSync("git", ["-C", r.root, "show", `feature:.hunch/decisions/${decisionId(sha)}.json`], { env, encoding: "utf8" });
    if (show.status === 0) return JSON.parse(show.stdout) as Decision;
    const store = new HunchStore(hunchPaths(r.root)); // on main its file is put aside, and read from the copy
    try { return r.record(sha) ?? store.told().find((d) => d.id === decisionId(sha)) ?? null; } finally { store.close(); }
  };
  await r.until(() => !!record(one) && !!record(two), "both commits left their record");
  assert.deepEqual([one, two].map((sha) => record(sha)!.provenance.evidence.find((e) => e.startsWith("branch:"))), ["branch:feature", "branch:feature"]);
  assert.equal(existsSync(r.file(r.git("rev-parse", "main"))), false, "main's own commit was not taken for theirs");
});

test("a branch's record doesn't ride into another branch, and none is written twice", async (t) => {
  const r = repo(t, false);
  const hold = (...args: string[]): void => { const x = spawnSync(process.execPath, hunchCliArgs("sync", "--from-hook", "--quiet", "--commit"), { cwd: r.root, env: { ...env, HUNCH_COMMIT: args[0], HUNCH_COMMIT_BRANCH: args[1] }, encoding: "utf8" }); assert.equal(x.status, 0, x.stderr); };
  installPreCommitHook(r.root, launcher);
  const base = r.commit("base");
  hold(base, "main");
  r.git("checkout", "-qb", "feature");
  const work = r.commit("work"); // carries base's record
  r.git("checkout", "-q", "main");
  assert.equal(existsSync(r.file(base)), false);
  hold(base, "main"); // what an older hook does here: HEAD is `base` again
  assert.equal(existsSync(r.file(base)), false, "feature already has it: an untracked copy would stop the merge");
  hold(work, "feature");
  assert.equal(r.record(work), null, "put aside: `git add -A` would commit it here");
  const store = new HunchStore(hunchPaths(r.root));
  try { assert.match(store.told().find((d) => d.id === decisionId(work))?.title ?? "", /on branch feature, not merged yet/, "written, and read from its copy"); } finally { store.close(); }
  r.commit("other");
  const other = r.git("show", "--name-only", "--format=", "HEAD");
  assert.doesNotMatch(other, new RegExp(decisionId(work)), "feature's record waits for feature");
  assert.match(other, new RegExp(decisionId(base)), "main's own record is on main too, though feature's commit took it first");
  r.git("merge", "-q", "--no-edit", "feature");
  assert.ok(r.record(base), "the same record on both sides is no conflict");
  r.commit("later");
  assert.match(r.git("show", "--name-only", "--format=", "HEAD"), new RegExp(decisionId(work)), "merged work's record goes with the next commit");
});

test("a commit no capture ran for is picked up later, once, without a model", async (t) => {
  const r = repo(t, false);
  const later = Date.now() + 20 * 60_000;
  assert.deepEqual(missedCommits(r.root, later), [], "no list yet: old commits are no backlog");
  const sync = (sha: string): void => { const x = spawnSync(process.execPath, hunchCliArgs("sync", "--from-hook", "--quiet"), { cwd: r.root, env: { ...env, HUNCH_COMMIT: sha, HUNCH_COMMIT_BRANCH: "main" }, encoding: "utf8" }); assert.equal(x.status, 0, x.stderr); };
  sync(r.commit("seen"));
  r.git("checkout", "-qb", "side");
  const missed = r.commit("missed");
  r.git("checkout", "-q", "main");
  r.git("checkout", "-qb", "gone");
  r.commit("dropped");
  r.git("checkout", "-q", "main");
  r.git("branch", "-qD", "gone");
  assert.deepEqual(missedCommits(r.root), [], "its capture may still be running");
  assert.deepEqual(missedCommits(r.root, later).map((c) => [c.sha, c.branch]), [[missed, "side"]]);
  assert.equal(ownCommits(r.root).length, 4);
  const store = new HunchStore(hunchPaths(r.root));
  try {
    const got = await syncCommit(store, r.root, missed, { localOnly: true, from: { branch: "side" } });
    assert.equal(got.status, "written");
  } finally { store.close(); }
});
