import { sharedPersonEnv, cleanupDir } from "./fixtures.js";
// The CLI refuses person-only rule actions without a person; these tests act as one.
Object.assign(process.env, sharedPersonEnv());
/**
 * `auto_commit: "next-commit"` (#729): Hunch never makes a commit of its own; the pre-commit
 * hook (`hunch fold-held`) stages the held .hunch/ files into the user's next commit. Real
 * temp git repos and real installed hooks, never a checkout of this repo.
 */
import { test } from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";
import { hunchPaths } from "../src/core/paths.js";
import { autoCommitPolicyOf } from "../src/core/config.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { flushCapture, flushStateWrite, foldHeldCaptures, publicCommitHold, recordHeldCaptures, reconcileHeldCaptures, withHeldLock } from "../src/integrations/sync.js";
import { commitAndPushHunch } from "../src/extractors/git.js";
import { installPreCommitHook } from "../src/integrations/hooks.js";
import { updateClaudeMd } from "../src/integrations/claudemd.js";
import { recordWorkspaceSnapshot } from "../src/integrations/workspaceLedger.js";

const cli = resolve("src/cli/index.ts");
const tsx = resolve("node_modules/tsx/dist/cli.mjs");
const slash = (p: string): string => p.replace(/\\/g, "/");
const hookInvocation = `"${slash(process.execPath)}" "${slash(tsx)}" "${slash(cli)}"`;
const baseEnv: NodeJS.ProcessEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
delete baseEnv.HUNCH_SYNC;
delete baseEnv.HUNCH_AUTO_COMMIT_DEFAULT_BRANCH;
const git = (root: string, ...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env: baseEnv, encoding: "utf8" }).trim();
/** `git commit` as the user: never throws, returns the exit status and what the hooks printed. */
let commitSubject = "user commit";
const userCommit = (root: string, ...args: string[]): { status: number | null; stderr: string } => {
  const run = spawnSync("git", ["-C", root, "commit", "-q", "-m", commitSubject, ...args], { env: baseEnv, encoding: "utf8" });
  return { status: run.status, stderr: run.stderr };
};

interface Fixture { root: string; hunch: string; commits: () => number; capture: (id: string) => ReturnType<typeof flushCapture>; heldList: () => Record<string, string>; lastFiles: () => string[] }

function fixture(t: { after: (f: () => void) => void }, config: unknown = { auto_commit: "next-commit" }, opts: { hook?: boolean } = {}): Fixture {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-nextcommit-")));
  t.after(() => cleanupDir(root));
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "core.autocrlf", "false");
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/local.json\n.hunch/*.sqlite*\n");
  writeFileSync(join(root, "README.md"), "x\n");
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify(config));
  const seeded = new HunchStore(hunchPaths(root));
  try { seeded.json.ensureDirs(); } finally { seeded.close(); }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  const hunch = hunchPaths(root).hunch;
  if (opts.hook !== false) installPreCommitHook(root, hookInvocation);
  const capture = (id: string): ReturnType<typeof flushCapture> => {
    const store = new HunchStore(hunchPaths(root));
    try {
      store.json.ensureDirs();
      store.json.put("constraints", mkConstraint({ id, statement: `rule ${id}`, scope: ["src/**"] }));
      return flushCapture(store, hunch, false, `hunch: capture ${id}`);
    } finally { store.close(); }
  };
  const heldList = (): Record<string, string> => {
    try { return (JSON.parse(readFileSync(join(root, ".hunch-cache", "held-captures.json"), "utf8")) as { entries: Record<string, string> }).entries; } catch { return {}; }
  };
  return {
    root, hunch, capture, heldList,
    commits: () => Number(git(root, "rev-list", "--count", "HEAD")),
    lastFiles: () => git(root, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean),
  };
}

test("autoCommitPolicyOf: next-commit is a valid string form, other strings stay invalid", () => {
  assert.deepEqual(autoCommitPolicyOf("next-commit"), { kind: "next-commit" });
  for (const bad of ["Next-Commit", "next_commit", "true", "", "nextcommit"]) assert.equal(autoCommitPolicyOf(bad).kind, "invalid", JSON.stringify(bad));
});

test("default mode is unchanged: a feature branch still commits, and the fold is a no-op", t => {
  const f = fixture(t, { auto_commit: true });
  git(f.root, "checkout", "-q", "-b", "feat/x");
  assert.equal(f.capture("con_feat"), "committed");
  assert.equal(f.commits(), 2);
  assert.deepEqual(f.heldList(), {});
  assert.deepEqual(foldHeldCaptures(f.hunch), { staged: [], reason: null });
});

test("cli:fold-held: stages held .hunch files into the next commit and never fails it", t => {
  const f = fixture(t);
  for (const branch of ["main", "feat/x"]) {
    if (branch !== "main") git(f.root, "checkout", "-q", "-b", branch);
    assert.equal(publicCommitHold(f.hunch)?.includes("next commit"), true, `held on ${branch}`);
  }
  assert.equal(f.capture("con_a"), "held");
  assert.equal(f.commits(), 1, "no commit of its own");
  assert.deepEqual(Object.keys(f.heldList()).filter((p) => p.includes("con_a")), ["constraints/con_a.json"]);

  writeFileSync(join(f.root, "user.txt"), "u\n");
  git(f.root, "add", "user.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.equal(f.commits(), 2);
  assert.ok(f.lastFiles().includes("user.txt"));
  assert.ok(f.lastFiles().includes(".hunch/constraints/con_a.json"), "the user's own commit carries the held record");
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {}, "reconciled empty after the commit");

  // The CLI never fails a commit, even outside any repository state it understands.
  const run = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "fold-held", "--quiet"], { cwd: f.root, env: baseEnv, encoding: "utf8" });
  assert.equal(run.status, 0);
});

test("two full commit/sync cycles: sync makes no commit, and a tracked .hunch file edit folds too", t => {
  const f = fixture(t);
  mkdirSync(join(f.root, "src"));
  const change = (n: number) => {
    writeFileSync(join(f.root, "src", "cache.ts"), `export const size = ${n};\nexport function evict(keys: string[]): string[] { return keys.slice(${n}); }\n`);
    git(f.root, "add", "src");
    commitSubject = `feat(cache): bound the cache at ${n} entries`;
    assert.equal(userCommit(f.root).status, 0);
    commitSubject = "user commit";
  };
  const sync = () => {
    const run = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "sync", "HEAD", "--from-hook", "--quiet", "--commit"], { cwd: f.root, env: baseEnv, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  change(20);
  const afterFirst = f.commits();
  sync();
  assert.equal(f.commits(), afterFirst, "post-commit sync made no commit");
  const held1 = Object.keys(f.heldList());
  assert.ok(held1.some((p) => p.startsWith("decisions/")), `the capture is held: ${held1.join(",")}`);

  change(30);
  assert.ok(f.lastFiles().some((p) => p.startsWith(".hunch/decisions/")), "cycle 1's capture rode the user's commit");
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {}, "reconciled empty (a commit touching .hunch/ is itself never synthesized)");
  change(40);
  sync();
  assert.equal(f.commits(), afterFirst + 2, "still no commit of Hunch's own");
  assert.ok(Object.keys(f.heldList()).some((p) => p.startsWith("decisions/")), `cycle 2 capture held: ${JSON.stringify(f.heldList())}`);

  // A TRACKED .hunch file edit (blocker 3): modify an already committed file, then record.
  const tracked = git(f.root, "ls-files", ".hunch").split("\n").find((p) => p.startsWith(".hunch/decisions/") && p.endsWith(".json"));
  assert.ok(tracked, "a tracked decision file exists");
  writeFileSync(join(f.root, tracked!), readFileSync(join(f.root, tracked!), "utf8").replace(/\s*$/, "\n") + "\n");
  recordHeldCaptures(f.hunch);
  const rel = tracked!.replace(/^\.hunch\//, "");
  assert.ok(rel in f.heldList(), "a tracked-modified file is recorded");
  writeFileSync(join(f.root, "u2.txt"), "2\n");
  git(f.root, "add", "u2.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.ok(f.lastFiles().includes(tracked!), "the tracked file folded into the user's commit");
  assert.ok(f.lastFiles().some((p) => p.startsWith(".hunch/decisions/")));
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {});
});

test("grounding docs are never touched or staged, including a CRLF working copy over LF HEAD", t => {
  const f = fixture(t, { auto_commit: "next-commit" }, { hook: false });
  const store = new HunchStore(hunchPaths(f.root));
  try { updateClaudeMd(f.root, store); } finally { store.close(); }
  git(f.root, "add", "-A");
  git(f.root, "commit", "-q", "-m", "docs");
  installPreCommitHook(f.root, hookInvocation);
  const crlf = Buffer.from(readFileSync(join(f.root, "CLAUDE.md"), "utf8").replace(/\r?\n/g, "\r\n"));
  writeFileSync(join(f.root, "CLAUDE.md"), crlf);
  assert.equal(f.capture("con_g"), "held");
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.ok(f.lastFiles().includes(".hunch/constraints/con_g.json"));
  assert.ok(!f.lastFiles().includes("CLAUDE.md"), "grounding not folded");
  assert.ok(readFileSync(join(f.root, "CLAUDE.md")).equals(crlf), "CLAUDE.md bytes identical");
});

test("a held file the user edited after capture folds nothing, prints one reason, and the commit succeeds", t => {
  const f = fixture(t);
  f.capture("con_e");
  const file = join(f.root, ".hunch", "constraints", "con_e.json");
  writeFileSync(file, readFileSync(file, "utf8").replace("rule con_e", "rule edited"));
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  const result = userCommit(f.root);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /con_e\.json was changed after Hunch saved it/);
  assert.deepEqual(f.lastFiles(), ["u.txt"]);
  assert.ok("constraints/con_e.json" in f.heldList(), "the list is kept");
});

test("user-staged divergent content (status MM) is never overwritten, and nothing folds", t => {
  const f = fixture(t);
  f.capture("con_m");
  f.capture("con_o");
  const file = join(f.root, ".hunch", "constraints", "con_m.json");
  const held = readFileSync(file);
  writeFileSync(file, '{"user":"staged"}\n');
  git(f.root, "add", ".hunch/constraints/con_m.json");
  writeFileSync(file, held);
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  const result = userCommit(f.root);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /already has different staged content/);
  assert.equal(git(f.root, "show", "HEAD:.hunch/constraints/con_m.json"), '{"user":"staged"}', "the user's staged bytes are what committed");
  assert.ok(!f.lastFiles().includes(".hunch/constraints/con_o.json"), "no other held file folded either");
  assert.ok("constraints/con_o.json" in f.heldList(), "the other held file stays listed");
});

test("all or nothing: one divergent entry keeps every other held file out", t => {
  const f = fixture(t);
  f.capture("con_1");
  f.capture("con_2");
  const file = join(f.root, ".hunch", "constraints", "con_2.json");
  writeFileSync(file, "tampered\n");
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.deepEqual(f.lastFiles(), ["u.txt"]);
  assert.equal(Object.keys(f.heldList()).filter((p) => p.startsWith("constraints/con_")).length, 2);
});

test("a partial commit (git commit -- <path>) does not fold and leaves the real index consistent", t => {
  const f = fixture(t);
  writeFileSync(join(f.root, "a.txt"), "a\n");
  writeFileSync(join(f.root, "b.txt"), "b\n");
  git(f.root, "add", "a.txt", "b.txt");
  git(f.root, "commit", "-q", "-m", "ab");
  f.capture("con_p");
  writeFileSync(join(f.root, "a.txt"), "a2\n");
  writeFileSync(join(f.root, "b.txt"), "b2\n");
  assert.equal(userCommit(f.root, "--", "a.txt").status, 0);
  assert.deepEqual(f.lastFiles(), ["a.txt"]);
  assert.equal(git(f.root, "diff", "--cached", "--name-only"), "", "the real index holds nothing extra");
  const status = git(f.root, "status", "--porcelain", "-uall");
  assert.match(status, /^M b\.txt$/m);
  assert.match(status, /^\?\? \.hunch\/constraints\/con_p\.json$/m);
  assert.ok("constraints/con_p.json" in f.heldList());
  // The next plain commit still folds it.
  git(f.root, "add", "b.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.ok(f.lastFiles().includes(".hunch/constraints/con_p.json"));
});

test("a commit with nothing staged stays what git makes of it: no commit, or an empty one", t => {
  const f = fixture(t);
  f.capture("con_n");
  writeFileSync(join(f.root, "README.md"), "forgot to add this\n");
  for (let i = 0; i < 2; i++) assert.equal(userCommit(f.root).status, 1, "nothing was added, so git makes no commit");
  assert.equal(f.commits(), 1);
  assert.equal(git(f.root, "diff", "--cached", "--name-only"), "", "and Hunch leaves nothing staged");
  assert.equal(userCommit(f.root, "--allow-empty").status, 0);
  assert.deepEqual(f.lastFiles(), [], "an empty commit, made to start a deploy, stays empty");

  writeFileSync(join(f.root, "README.md"), "y\n");
  assert.equal(userCommit(f.root, "-a").status, 0);
  assert.ok(f.lastFiles().includes(".hunch/constraints/con_n.json"));
});

test("a commit rejected by a later hook leaves the list intact, and the next commit folds", t => {
  const f = fixture(t);
  f.capture("con_r");
  const msgHook = join(f.root, ".git", "hooks", "commit-msg");
  writeFileSync(msgHook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.notEqual(userCommit(f.root).status, 0);
  assert.equal(f.commits(), 1);
  assert.ok("constraints/con_r.json" in f.heldList(), "list intact");
  rmSync(msgHook);
  assert.equal(userCommit(f.root).status, 0);
  assert.ok(f.lastFiles().includes(".hunch/constraints/con_r.json"));
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {});
});

test("flushStateWrite and the workspace snapshot create no commit in next-commit mode", t => {
  const f = fixture(t, { auto_commit: "next-commit", workspaces: { publish_public: true } });
  const store = new HunchStore(hunchPaths(f.root));
  try {
    store.json.put("constraints", mkConstraint({ id: "con_s", statement: "rule s", scope: ["src/**"] }));
    assert.equal(flushStateWrite(store, f.hunch, false, "nuryel: write con_s"), null);
    assert.equal(f.commits(), 1);
    assert.ok("constraints/con_s.json" in f.heldList(), "recorded, not committed");
    const outcome = recordWorkspaceSnapshot(store, f.root);
    assert.equal(outcome.status, "written");
    if (outcome.status === "written") assert.equal(outcome.flushed, "held");
  } finally { store.close(); }
  assert.equal(f.commits(), 1, "no commit from either path");
});

test("lock: a stale lock is broken, and a held lock makes the fold a no-op without failing the commit", t => {
  const f = fixture(t);
  f.capture("con_l");
  const lock = join(f.root, ".hunch-cache", "held-captures.json.lock");
  writeFileSync(lock, "");
  const old = new Date(Date.now() - 120_000);
  utimesSync(lock, old, old);
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.ok(f.lastFiles().includes(".hunch/constraints/con_l.json"), "stale lock broken, fold ran");
  assert.equal(existsSync(lock), false, "the lock is released");

  f.capture("con_l2");
  writeFileSync(lock, "");
  writeFileSync(join(f.root, "u2.txt"), "u\n");
  git(f.root, "add", "u2.txt");
  const result = userCommit(f.root);
  assert.equal(result.status, 0, "the commit still succeeds");
  assert.deepEqual(f.lastFiles(), ["u2.txt"], "nothing folded while the lock is held");
  assert.ok("constraints/con_l2.json" in f.heldList());
  assert.equal(readdirSync(join(f.root, ".hunch-cache")).includes("held-captures.json.lock"), true);
});

test("recordHeldCaptures: a concurrent writer's entry survives a queued record (snapshot is taken under the lock)", t => {
  const f = fixture(t);
  f.capture("con_a");
  const listFile = join(f.root, ".hunch-cache", "held-captures.json");
  const lock = listFile + ".lock";
  const fileB = join(f.root, ".hunch", "constraints", "con_b.json");
  // Writer B holds the lock; while A's record is queued it writes b and its list entry, then releases.
  writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), nonce: "b" }));
  const script = [
    'const fs=require("fs");',
    `setTimeout(()=>{ fs.writeFileSync(${JSON.stringify(fileB)}, "{}\\n");`,
    `const f=${JSON.stringify(listFile)}; const j=JSON.parse(fs.readFileSync(f,"utf8")); j.entries["constraints/con_b.json"]="x";`,
    `fs.writeFileSync(f, JSON.stringify(j)); fs.rmSync(${JSON.stringify(lock)}); }, 300);`,
  ].join("\n");
  const child = spawn(process.execPath, ["--eval", script], { stdio: "ignore" });
  t.after(() => child.kill());
  recordHeldCaptures(f.hunch);
  const list = f.heldList();
  assert.ok("constraints/con_a.json" in list && "constraints/con_b.json" in list, JSON.stringify(list));
});

test("a lock owned by a dead pid is broken at once; a live owner's fresh lock is kept", t => {
  const f = fixture(t);
  f.capture("con_x");
  const lock = join(f.root, ".hunch-cache", "held-captures.json.lock");
  writeFileSync(lock, JSON.stringify({ pid: 2147483646, at: new Date().toISOString(), nonce: "dead" }));
  recordHeldCaptures(f.hunch);
  assert.equal(existsSync(lock), false, "dead owner's lock broken and released");
  writeFileSync(lock, JSON.stringify({ pid: process.ppid, at: new Date().toISOString(), nonce: "live" }));
  assert.deepEqual(foldHeldCaptures(f.hunch), { staged: [], reason: "held .hunch/ files not staged: the held list is busy" });
  assert.equal(existsSync(lock), true, "a live owner's lock is untouched");
});

test("grounding --refresh from a hook (HUNCH_SYNC=1) is a no-op in next-commit mode; by hand it still refreshes", t => {
  const f = fixture(t, { auto_commit: "next-commit" }, { hook: false });
  const store = new HunchStore(hunchPaths(f.root));
  try { updateClaudeMd(f.root, store); } finally { store.close(); }
  git(f.root, "add", "-A");
  git(f.root, "commit", "-q", "-m", "docs", "--no-verify");
  const doc = join(f.root, "CLAUDE.md");
  const stale = readFileSync(doc, "utf8").replace(/\d+ decisions/, "999 decisions");
  assert.notEqual(stale, readFileSync(doc, "utf8"), "fixture doc has a count to make stale");
  writeFileSync(doc, stale);
  const run = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "grounding", "--refresh", "--quiet"], { cwd: f.root, env, encoding: "utf8" });
  run({ ...baseEnv, HUNCH_SYNC: "1" });
  assert.equal(readFileSync(doc, "utf8"), stale, "hook-run refresh left the doc alone");
  run(baseEnv);
  assert.notEqual(readFileSync(doc, "utf8"), stale, "hand-typed refresh still works");
});

test("partial commit prints one reason line and folds nothing", t => {
  const f = fixture(t);
  f.capture("con_p");
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  const result = userCommit(f.root, "--", "u.txt");
  assert.equal(result.status, 0);
  assert.match(result.stderr, /partial commit: held Hunch records not folded/);
  assert.ok("constraints/con_p.json" in f.heldList());
});

test("intent-to-add (git add -N) on a held untracked record is unstaged, so the fold proceeds", t => {
  const f = fixture(t);
  f.capture("con_n");
  git(f.root, "add", "-N", ".hunch/constraints/con_n.json");
  const folded = foldHeldCaptures(f.hunch);
  assert.equal(folded.reason, null);
  assert.ok(folded.staged.includes("constraints/con_n.json"));
  assert.match(git(f.root, "diff", "--cached", "--name-only"), /con_n\.json/);
});

test("a really staged empty file for a held path is user content: the fold refuses and keeps it", t => {
  const f = fixture(t);
  f.capture("con_e");
  const p = join(f.root, ".hunch", "constraints", "con_e.json");
  const bytes = readFileSync(p);
  writeFileSync(p, "");
  git(f.root, "add", ".hunch/constraints/con_e.json");
  writeFileSync(p, bytes);
  const before = git(f.root, "ls-files", "-s");
  const folded = foldHeldCaptures(f.hunch);
  assert.deepEqual(folded.staged, []);
  assert.match(folded.reason ?? "", /different staged content/);
  assert.equal(git(f.root, "ls-files", "-s"), before);
});

test("a failing staging step stages nothing and leaves the index as it was", t => {
  const f = fixture(t);
  f.capture("con_r1");
  f.capture("con_r2");
  const before = git(f.root, "ls-files", "-s");
  writeFileSync(join(f.root, ".git", "index.lock"), "");
  const folded = foldHeldCaptures(f.hunch);
  rmSync(join(f.root, ".git", "index.lock"), { force: true });
  assert.deepEqual(folded.staged, []);
  assert.match(folded.reason ?? "", /not staged/);
  assert.equal(git(f.root, "ls-files", "-s"), before);
});

/** Repo where a held new file's add fails (required clean filter) while the index stays writable. */
function failingAddFixture(t: { after: (f: () => void) => void }): Fixture {
  const f = fixture(t, { auto_commit: "next-commit" }, { hook: false });
  mkdirSync(join(f.hunch, "constraints"), { recursive: true });
  writeFileSync(join(f.root, "config.json"), "ROOT CONFIG\n");
  writeFileSync(join(f.hunch, "constraints", "t.json"), '{"t":0}\n');
  writeFileSync(join(f.root, ".gitattributes"), ".hunch/constraints/x.json filter=boom\n");
  git(f.root, "config", "filter.boom.clean", "false");
  git(f.root, "config", "filter.boom.required", "true");
  git(f.root, "add", "-A");
  git(f.root, "commit", "-q", "-m", "setup");
  writeFileSync(join(f.hunch, "config.json"), '{"auto_commit":"next-commit","x":1}\n');
  writeFileSync(join(f.hunch, "constraints", "t.json"), '{"t":1}\n');
  writeFileSync(join(f.hunch, "constraints", "x.json"), '{"x":1}\n');
  return f;
}

test("a failed add restores the index exactly (root-level same-named file untouched)", t => {
  const f = failingAddFixture(t);
  recordHeldCaptures(f.hunch);
  const before = git(f.root, "ls-files", "-s");
  const folded = foldHeldCaptures(f.hunch);
  assert.deepEqual(folded.staged, []);
  assert.match(folded.reason ?? "", /not staged: git add failed/);
  assert.equal(git(f.root, "ls-files", "-s"), before);
});

test("a failed add keeps an intent-to-add held path intent-to-add", t => {
  const f = failingAddFixture(t);
  recordHeldCaptures(f.hunch);
  git(f.root, "add", "-N", ".hunch/constraints/x.json");
  const before = git(f.root, "ls-files", "-s");
  const folded = foldHeldCaptures(f.hunch);
  assert.deepEqual(folded.staged, []);
  assert.match(folded.reason ?? "", /not staged/);
  assert.equal(git(f.root, "ls-files", "-s"), before);
  assert.equal(git(f.root, "diff", "--diff-filter=A", "--name-only"), ".hunch/constraints/x.json");
});

test("a held-list key escaping .hunch/ stages nothing and says why", t => {
  const f = fixture(t, { auto_commit: "next-commit" }, { hook: false });
  writeFileSync(join(f.root, "evil.txt"), "e\n");
  mkdirSync(join(f.root, ".hunch-cache"), { recursive: true });
  const sha = createHash("sha256").update("e\n").digest("hex");
  writeFileSync(join(f.root, ".hunch-cache", "held-captures.json"), JSON.stringify({ version: 1, entries: { "../evil.txt": sha } }));
  const before = git(f.root, "ls-files", "-s");
  const folded = foldHeldCaptures(f.hunch);
  assert.deepEqual(folded.staged, []);
  assert.match(folded.reason ?? "", /outside \.hunch\//);
  assert.equal(git(f.root, "ls-files", "-s"), before);
});

const heldFile = (root: string, entries: Record<string, string>): void => {
  mkdirSync(join(root, ".hunch-cache"), { recursive: true });
  writeFileSync(join(root, ".hunch-cache", "held-captures.json"), JSON.stringify({ version: 1, entries }));
};
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const foldCli = (root: string) => spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "fold-held", "--quiet"], { cwd: root, env: baseEnv, encoding: "utf8" });
const commitFile = (root: string, name: string): void => { writeFileSync(join(root, name), `${name}\n`); git(root, "add", name); assert.equal(userCommit(root).status, 0); };

test("a held name is a literal path: a glob-named file never drags its siblings into the fold", t => {
  const f = fixture(t);
  for (const name of ["a.json", "b.json", "[ab].json"]) writeFileSync(join(f.hunch, name), `{"n":"${name}","v":0}\n`);
  git(f.root, "add", "-A");
  assert.equal(userCommit(f.root).status, 0);
  for (const name of ["a.json", "b.json", "[ab].json"]) writeFileSync(join(f.hunch, name), `{"n":"${name}","v":1}\n`);
  heldFile(f.root, { "[ab].json": sha256('{"n":"[ab].json","v":1}\n') });
  const folded = foldHeldCaptures(f.hunch);
  assert.deepEqual(folded, { staged: ["[ab].json"], reason: null });
  assert.equal(git(f.root, "diff", "--cached", "--name-only"), ".hunch/[ab].json");
});

test("a non-ASCII held name is recorded exactly and folds", t => {
  const f = fixture(t);
  const name = "constraints/שלום.json";
  writeFileSync(join(f.hunch, name), '{"id":"shalom"}\n');
  recordHeldCaptures(f.hunch);
  assert.deepEqual(Object.keys(f.heldList()), [name]);
  commitFile(f.root, "u.txt");
  assert.ok(git(f.root, "-c", "core.quotePath=false", "show", "--name-only", "--format=", "HEAD").split("\n").includes(`.hunch/${name}`));
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {});
});

test("a tracked .hunch deletion is never held or folded: one count line, the rest folds", t => {
  const f = fixture(t);
  f.capture("con_d");
  commitFile(f.root, "u.txt");
  rmSync(join(f.hunch, "constraints", "con_d.json"));
  f.capture("con_e");
  assert.deepEqual(Object.keys(f.heldList()).filter((p) => p.includes("con_")), ["constraints/con_e.json"], "the deletion is not recorded");
  heldFile(f.root, { ...f.heldList(), "constraints/con_d.json": "deleted" });
  writeFileSync(join(f.root, "own.txt"), "own\n");
  git(f.root, "add", "own.txt");
  const run = foldCli(f.root);
  assert.equal(run.status, 0);
  assert.match(run.stderr, /hunch: 1 tracked \.hunch\/ deletion\(s\) not folded: restore them or commit the deletion yourself/);
  assert.equal(git(f.root, "diff", "--cached", "--name-only"), ".hunch/constraints/con_e.json\nown.txt");
  commitFile(f.root, "u2.txt");
  assert.ok(!git(f.root, "show", "--name-status", "--format=", "HEAD").includes("con_d"), "the deletion is not in the commit");
  assert.equal(existsSync(join(f.hunch, "constraints", "con_d.json")), false, "the file is still deleted in the worktree");
});

test("a user-staged removal of a held tracked record is user content: the fold refuses and keeps it", t => {
  const f = fixture(t);
  f.capture("con_s");
  commitFile(f.root, "u.txt");
  assert.ok(git(f.root, "ls-files", ".hunch/constraints/con_s.json").includes("con_s"), "con_s is tracked");
  writeFileSync(join(f.hunch, "constraints", "con_s.json"), "{\"edited\":true}\n");
  git(f.root, "rm", "--cached", "-q", ".hunch/constraints/con_s.json");
  f.capture("con_t");
  assert.ok(Object.keys(f.heldList()).includes("constraints/con_s.json"), "the edited record is held");
  heldFile(f.root, f.heldList()); // no staged-oid record: the path was never staged by a fold
  const folded = foldHeldCaptures(f.hunch);
  assert.deepEqual(folded.staged, []);
  assert.match(folded.reason ?? "", /different staged content/);
  assert.equal(git(f.root, "ls-files", ".hunch/constraints/con_s.json"), "", "the user's staged removal is kept");
});

test("content the user staged before the fold is never recorded as Hunch's own staging", t => {
  const f = fixture(t);
  f.capture("con_u");
  commitFile(f.root, "u.txt");
  writeFileSync(join(f.hunch, "constraints", "con_u.json"), "{\"user\":1}\n");
  git(f.root, "add", ".hunch/constraints/con_u.json");
  f.capture("con_v");
  const folded = foldHeldCaptures(f.hunch);
  assert.equal(folded.reason, null);
  const list = JSON.parse(readFileSync(join(f.root, ".hunch-cache", "held-captures.json"), "utf8")) as { staged?: Record<string, string> };
  assert.ok(!(list.staged && "constraints/con_u.json" in list.staged), "the user's own staging is not recorded");
  assert.ok(list.staged && "constraints/con_v.json" in list.staged, "what the fold staged is recorded");
});

test("a path ignored after the hold is dropped with one line; the rest folds", t => {
  const f = fixture(t);
  f.capture("con_i");
  f.capture("con_j");
  writeFileSync(join(f.root, ".gitignore"), `${readFileSync(join(f.root, ".gitignore"), "utf8")}.hunch/constraints/con_i.json\n`);
  git(f.root, "add", ".gitignore");
  const run = foldCli(f.root);
  assert.equal(run.status, 0);
  assert.match(run.stderr, /1 saved record file\(s\) stay out of this commit and on this machine: Git ignores them now[^\n]*`hunch sync` takes them along/);
  const staged = git(f.root, "diff", "--cached", "--name-only").split("\n");
  assert.ok(staged.includes(".hunch/constraints/con_j.json") && !staged.includes(".hunch/constraints/con_i.json"), staged.join(","));
  assert.ok(!("constraints/con_i.json" in f.heldList()), "dropped from the list");
});

test("withHeldLock: a stale lock is claimed atomically by exactly one of several racing processes", async t => {
  const f = fixture(t);
  const cache = join(f.root, ".hunch-cache");
  mkdirSync(cache, { recursive: true });
  const lock = join(cache, "held-captures.json.lock");
  writeFileSync(lock, JSON.stringify({ pid: 2147483646, at: new Date(Date.now() - 60_000).toISOString(), nonce: "dead" }));
  const counter = join(cache, "counter.txt");
  writeFileSync(counter, "0");
  const script = join(cache, "child.mjs");
  writeFileSync(script, [
    `import { withHeldLock } from ${JSON.stringify(new URL("../src/integrations/sync.ts", import.meta.url).href)};`,
    'import { readFileSync, writeFileSync } from "node:fs";',
    "const [hunch, counter] = process.argv.slice(2);",
    "let ok = 0;",
    "for (let i = 0; i < 10; i++) {",
    "  if (withHeldLock(hunch, () => { const n = Number(readFileSync(counter, 'utf8')); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2); writeFileSync(counter, String(n + 1)); })) ok++;",
    "}",
    "console.log(ok);",
  ].join("\n"));
  const runs = await Promise.all(Array.from({ length: 5 }, () => new Promise<number>((done) => {
    const child = spawn(process.execPath, ["--import", tsxLoaderUrl(), script, f.hunch, counter], { env: baseEnv, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    child.on("close", () => done(Number(out.trim()) || 0));
  })));
  const total = runs.reduce((a, b) => a + b, 0);
  assert.ok(total > 0, "some process ran under the lock");
  assert.equal(Number(readFileSync(counter, "utf8")), total, "no lost update: the lock stayed exclusive while the stale one was broken");
  assert.deepEqual(readdirSync(cache).filter((n) => n.includes(".stale-") || n.endsWith(".lock")), [], "no leftover lock or claimed-aside file");
});

test("withHeldLock: a lock past the hard age cap is stale even when its pid is alive and unprovable", t => {
  const f = fixture(t);
  mkdirSync(join(f.root, ".hunch-cache"), { recursive: true });
  const lock = join(f.root, ".hunch-cache", "held-captures.json.lock");
  writeFileSync(lock, JSON.stringify({ pid: process.ppid, at: new Date(Date.now() - 11 * 60_000).toISOString(), nonce: "old" }));
  const old = new Date(Date.now() - 11 * 60_000);
  utimesSync(lock, old, old);
  let ran = false;
  assert.equal(withHeldLock(f.hunch, () => { ran = true; }), true);
  assert.equal(ran, true);
});

test("a held entry whose file is gone from worktree, index and HEAD is dropped, not reported as changed", t => {
  const f = fixture(t);
  heldFile(f.root, { "constraints/ghost.json": sha256("x") });
  assert.deepEqual(foldHeldCaptures(f.hunch), { staged: [], reason: null });
  assert.deepEqual(f.heldList(), {});
  heldFile(f.root, { "constraints/ghost.json": sha256("x") });
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {});
});

test("per-machine autoCommit:false: a hook sync in next-commit mode still never refreshes a grounding doc", t => {
  const docRefreshed = (config: unknown): boolean => {
    const f = fixture(t, config, { hook: false });
    const store = new HunchStore(hunchPaths(f.root));
    try { updateClaudeMd(f.root, store); } finally { store.close(); }
    git(f.root, "add", "-A");
    git(f.root, "commit", "-q", "-m", "docs", "--no-verify");
    writeFileSync(join(f.hunch, "local.json"), JSON.stringify({ autoCommit: false }));
    const doc = join(f.root, "CLAUDE.md");
    const stale = readFileSync(doc, "utf8").replace(/\d+ decisions/, "999 decisions");
    assert.notEqual(stale, readFileSync(doc, "utf8"));
    writeFileSync(doc, stale);
    mkdirSync(join(f.root, "src"));
    writeFileSync(join(f.root, "src", "cache.ts"), "export const size = 20;\nexport function evict(keys: string[]): string[] { return keys.slice(20); }\n");
    git(f.root, "add", "src");
    commitSubject = "feat(cache): bound the cache at 20 entries";
    assert.equal(userCommit(f.root, "--no-verify").status, 0);
    commitSubject = "user commit";
    const run = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "sync", "HEAD", "--from-hook", "--quiet"], { cwd: f.root, env: { ...baseEnv, HUNCH_SYNC: "1" }, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return readFileSync(doc, "utf8") !== stale;
  };
  assert.equal(docRefreshed({ auto_commit: true }), true, "control: the default mode refreshes it");
  assert.equal(docRefreshed({ auto_commit: "next-commit" }), false, "next-commit leaves the doc alone");
});

test("EOL: the fold commits the same blob the default capture path commits (autocrlf=true, attributes file)", t => {
  const blobOf = (config: unknown, commitIt: (f: Fixture) => void): string => {
    const f = fixture(t, config);
    git(f.root, "config", "core.autocrlf", "true");
    writeFileSync(join(f.root, ".git", "eol-attrs"), "*.json text eol=lf\n");
    git(f.root, "config", "core.attributesFile", join(f.root, ".git", "eol-attrs"));
    writeFileSync(join(f.hunch, "constraints", "con_eol.json"), '{"id":"con_eol",\r\n"v":1}\r\n');
    commitIt(f);
    return git(f.root, "rev-parse", "HEAD:.hunch/constraints/con_eol.json");
  };
  const byDefault = blobOf({ auto_commit: true }, (f) => { assert.equal(commitAndPushHunch(f.hunch, "hunch: capture", { push: false }), "committed"); });
  const byFold = blobOf({ auto_commit: "next-commit" }, (f) => { recordHeldCaptures(f.hunch); commitFile(f.root, "u.txt"); });
  assert.equal(byFold, byDefault);
});

test("a commit that fails after the fold and a record rewritten since: the next commit carries the NEW bytes", t => {
  const f = fixture(t);
  f.capture("con_s");
  const msgHook = join(f.root, ".git", "hooks", "commit-msg");
  writeFileSync(msgHook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.notEqual(userCommit(f.root).status, 0);
  const file = join(f.hunch, "constraints", "con_s.json");
  const rewritten = `${readFileSync(file, "utf8").trimEnd()}\n\n`;
  writeFileSync(file, rewritten);
  recordHeldCaptures(f.hunch);
  rmSync(msgHook);
  assert.equal(userCommit(f.root).status, 0);
  assert.equal(readFileSync(file, "utf8"), rewritten);
  assert.equal(git(f.root, "show", "HEAD:.hunch/constraints/con_s.json") + "\n\n", rewritten.trimEnd() + "\n\n", "HEAD has the rewritten bytes");
  reconcileHeldCaptures(f.hunch);
  assert.deepEqual(f.heldList(), {});
});

test("the staged-oid record keeps the held list readable as version 1 by older readers", t => {
  const f = fixture(t);
  f.capture("con_v");
  assert.deepEqual(foldHeldCaptures(f.hunch).reason, null);
  const raw = JSON.parse(readFileSync(join(f.root, ".hunch-cache", "held-captures.json"), "utf8")) as { version: number; entries: Record<string, string>; staged: Record<string, string> };
  assert.equal(raw.version, 1);
  assert.ok(raw.entries["constraints/con_v.json"] && /^[0-9a-f]{40}$/.test(raw.staged["constraints/con_v.json"] ?? ""));
});

test("the pre-commit fold line spawns nothing outside next-commit mode or with nothing held (shell guard)", t => {
  const traceFor = (config: unknown, held = true): string => {
    const f = fixture(t, config);
    if (held) { mkdirSync(join(f.root, ".hunch-cache"), { recursive: true }); writeFileSync(join(f.root, ".hunch-cache", "held-captures.json"), "{}\n"); }
    const hook = readFileSync(join(f.root, ".git", "hooks", "pre-commit"), "utf8");
    const line = hook.split("\n").find((l) => l.includes("fold-held"));
    assert.ok(line, "hook carries the fold line");
    assert.match(line!, /grep -q '"next-commit"' \.hunch\/config\.json/);
    const trace = join(f.root, ".git", "trace.txt");
    const probe = line!.replace(`${hookInvocation} fold-held`, `echo ran >> "${slash(trace)}"`).replace(" --quiet", "");
    writeFileSync(join(f.root, ".git", "hooks", "pre-commit"), `#!/bin/sh\n${probe}\n`, { mode: 0o755 });
    commitFile(f.root, "u.txt");
    return existsSync(trace) ? readFileSync(trace, "utf8").trim() : "";
  };
  assert.equal(traceFor({ auto_commit: true }), "");
  assert.equal(traceFor({ auto_commit: "next-commit" }), "ran");
  assert.equal(traceFor({ auto_commit: "next-commit" }, false), "");
});

test("doctor and status warn when next-commit is on and the pre-commit hook lacks the fold line", t => {
  const warn = (hook: boolean, cmd: "doctor" | "status"): string => {
    const f = fixture(t, { auto_commit: "next-commit" }, { hook });
    return spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, cmd, ...(cmd === "doctor" ? ["--details"] : [])], { cwd: f.root, env: baseEnv, encoding: "utf8" }).stdout;
  };
  assert.match(warn(false, "doctor"), /no fold-held line/);
  assert.match(warn(false, "status"), /no fold-held line/);
  assert.doesNotMatch(warn(true, "doctor"), /no fold-held line/);
  assert.doesNotMatch(warn(true, "status"), /no fold-held line/);
});

test("the strict pre-commit guard re-installs idempotently", t => {
  const f = fixture(t, { auto_commit: "next-commit" }, { hook: false });
  installPreCommitHook(f.root, hookInvocation, true);
  assert.equal(installPreCommitHook(f.root, hookInvocation, true).action, "unchanged");
  assert.match(readFileSync(join(f.root, ".git", "hooks", "pre-commit"), "utf8"), /check --staged --strict \|\| exit/);
});

test("a record made by hand leaves the generated docs as they are; an outdated rule list is named", t => {
  const f = fixture(t);
  const cliRun = (...args: string[]): string => { const r = spawnSync(process.execPath, [tsx, cli, ...args], { cwd: f.root, env: baseEnv, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stderr; };
  const store = new HunchStore(hunchPaths(f.root));
  try { updateClaudeMd(f.root, store); } finally { store.close(); }
  mkdirSync(join(f.root, "src"));
  writeFileSync(join(f.root, "src", "a.ts"), "export const a = 1;\n");
  git(f.root, "add", "-A");
  assert.equal(userCommit(f.root).status, 0);
  const said = cliRun("new", "decision", "--title", "T", "--text", "t", "--file", "src/a.ts");
  assert.doesNotMatch(said, /grounding/, "a count is no reason to speak");
  const ruleSaid = cliRun("record-constraint", "Never import lodash", "--scope", "src/**", "--severity", "blocking");
  writeFileSync(join(f.root, "src", "a.ts"), "export const a = 2;\n");
  git(f.root, "add", "src");
  assert.equal(userCommit(f.root).status, 0);
  assert.ok(f.lastFiles().some((p) => p.startsWith(".hunch/decisions/")) && !f.lastFiles().includes("CLAUDE.md"));
  assert.equal(git(f.root, "status", "--porcelain", "--untracked-files=no"), "", "nothing generated is left behind");
  assert.match(ruleSaid, /CLAUDE\.md no longer matches the memory; `hunch sync`/);
  assert.doesNotMatch(cliRun("sync"), /no longer match/, "sync writes it and has nothing left to say");
  assert.match(readFileSync(join(f.root, "CLAUDE.md"), "utf8"), /Never import lodash/);
});

test("cli:check --staged stages the held records in the same run only when the pre-commit hook asks it to", t => {
  const f = fixture(t, undefined, { hook: false });
  f.capture("con_w");
  writeFileSync(join(f.root, "own.txt"), "own\n");
  git(f.root, "add", "own.txt");
  const check = (extra: NodeJS.ProcessEnv): string => {
    const r = spawnSync(process.execPath, [tsx, cli, "check", "--staged"], { cwd: f.root, env: { ...baseEnv, ...extra }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return git(f.root, "diff", "--cached", "--name-only");
  };
  assert.equal(check({}), "own.txt");
  assert.match(check({ HUNCH_WITH_HELD: "1" }), /con_w\.json/);
});

test("a commit that settles a finding leaves nothing changed behind, and the next one brings it along", t => {
  const f = fixture(t);
  const store = new HunchStore(hunchPaths(f.root));
  store.json.put("findings", { id: "fnd_0123456789", title: "Slow start", observation: "4 s", severity: "medium", triage: "open", observed_at: "2026-01-01T00:00:00.000Z", affected_files: ["a.js"], provenance: { source: "agent_recorded", confidence: 0.7, evidence: [] } } as never);
  store.close();
  git(f.root, "add", "-A"); git(f.root, "commit", "-qm", "finding");
  const file = join(f.hunch, "findings", "fnd_0123456789.json");
  const triage = (): string => (JSON.parse(readFileSync(file, "utf8")) as { triage: string }).triage;
  writeFileSync(join(f.root, "a.js"), "1\n"); git(f.root, "add", "a.js");
  git(f.root, "commit", "-q", "-m", "fix: start faster (fnd_0123456789)");
  const synced = spawnSync(process.execPath, [tsx, cli, "sync", "--from-hook", "--quiet"], { cwd: f.root, env: baseEnv, encoding: "utf8" });
  assert.equal(synced.status, 0, synced.stderr);
  assert.equal(git(f.root, "status", "--porcelain", "--untracked-files=no"), "", "npm version and other release tools refuse a changed tree");
  writeFileSync(join(f.root, "b.js"), "1\n"); git(f.root, "add", "b.js");
  assert.equal(userCommit(f.root).status, 0);
  assert.equal(triage(), "resolved");
  assert.ok(f.lastFiles().includes(".hunch/findings/fnd_0123456789.json"));
  assert.equal(git(f.root, "status", "--porcelain", "--untracked-files=no"), "");
});
