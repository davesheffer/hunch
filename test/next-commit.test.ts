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
import { flushCapture, flushStateWrite, foldHeldCaptures, publicCommitHold, recordHeldCaptures, reconcileHeldCaptures } from "../src/integrations/sync.js";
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
    assert.equal(publicCommitHold(f.hunch)?.includes("next-commit"), true, `held on ${branch}`);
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
  assert.match(result.stderr, /con_e\.json changed since Hunch held it/);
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

test("a deleted tracked .hunch file is recorded and folded as a deletion", t => {
  const f = fixture(t);
  f.capture("con_d");
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.equal(userCommit(f.root).status, 0);
  rmSync(join(f.root, ".hunch", "constraints", "con_d.json"));
  recordHeldCaptures(f.hunch);
  assert.equal(f.heldList()["constraints/con_d.json"], "deleted");
  writeFileSync(join(f.root, "u2.txt"), "u\n");
  git(f.root, "add", "u2.txt");
  assert.equal(userCommit(f.root).status, 0);
  assert.equal(git(f.root, "show", "--name-status", "--format=", "HEAD").includes("D\t.hunch/constraints/con_d.json"), true);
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

test("cli:fold-held prints a notice, even with --quiet, when it folds a deletion", t => {
  const f = fixture(t);
  f.capture("con_n");
  writeFileSync(join(f.root, "u.txt"), "u\n");
  git(f.root, "add", "u.txt");
  assert.equal(userCommit(f.root).status, 0);
  rmSync(join(f.root, ".hunch", "constraints", "con_n.json"));
  recordHeldCaptures(f.hunch);
  const run = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "fold-held", "--quiet"], { cwd: f.root, env: baseEnv, encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.match(run.stderr, /hunch: folding 1 deletion\(s\) of held \.hunch\/ files into this commit/);
});
