import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import childProcess, { execFileSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupDir } from "./fixtures.js";
import { askedOnce, whileGitStands, refIsAbsent } from "../src/extractors/gitAnswers.js";
import { toldDecisions } from "../src/extractors/landing.js";
import { resolveDefaultBranch } from "../src/extractors/workspaces.js";
import { localCommitReachability } from "../src/core/delivery.js";
import { checkedOutBranch, ownCommits } from "../src/extractors/git.js";
import { DecisionSchema, type Decision } from "../src/core/types.js";

const git = (root: string, ...args: string[]): string => execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" }).trim();
/** Answers are not kept right after a change; wait until they are. */
const settle = (): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 160); };

function repo(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "hunch-answers-"));
  t.after(() => cleanupDir(root));
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test Human");
  git(root, "commit", "-q", "--allow-empty", "-m", "first");
  settle();
  return root;
}

test("git answers: a question is asked again after anything it may depend on has changed, and only then", (t) => {
  const root = repo(t), other = join(root, "..", `${root.split(/[\\/]/).pop()}-other`);
  t.after(() => cleanupDir(other));
  let asked = 0;
  const ask = (): number => whileGitStands(root, () => askedOnce(root, ["q"], () => ++asked))!;
  assert.equal(ask(), 1);
  assert.equal(ask(), 1, "nothing changed");
  const steps: Array<[string, () => void]> = [
    ["a commit", () => git(root, "commit", "-q", "--allow-empty", "-m", "second")],
    ["a staged file", () => { writeFileSync(join(root, "a.txt"), "a\n"); git(root, "add", "a.txt"); }],
    ["a new branch", () => git(root, "branch", "topic/deep/one")],
    ["a branch that moved", () => git(root, "update-ref", "refs/heads/topic/deep/one", "HEAD~1")],
    ["another branch checked out", () => git(root, "switch", "-q", "topic/deep/one")],
    ["a remote's default branch", () => { git(root, "update-ref", "refs/remotes/origin/main", "HEAD"); git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"); }],
    ["the same, pointed elsewhere", () => { git(root, "update-ref", "refs/remotes/origin/dev", "HEAD"); settle(); ask(); git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/dev"); }],
    ["packed refs", () => git(root, "pack-refs", "--all")],
    ["a list of other object folders", () => writeFileSync(join(root, ".git", "objects", "info", "alternates"), "# none\n")],
    ["another worktree", () => git(root, "worktree", "add", "-q", "--detach", other)],
    ["a commit on no branch in that worktree", () => git(other, "commit", "-q", "--allow-empty", "-m", "elsewhere")],
  ];
  for (const [what, change] of steps) {
    change(); settle();
    const before = asked;
    ask(); ask();
    assert.equal(asked, before + 1, what);
  }
});

test("git answers: right after a change nothing is kept, a failure never is, and a redirected Git is asked each time", (t) => {
  const root = repo(t);
  let asked = 0;
  const ask = (): number | undefined => whileGitStands(root, () => askedOnce(root, ["q"], () => ++asked));
  utimesSync(join(root, ".git", "logs", "HEAD"), new Date(), new Date());
  ask(); ask();
  assert.equal(asked, 2, "changed just now");
  settle();
  const fail = (): undefined => { asked++; return undefined; };
  whileGitStands(root, () => askedOnce(root, ["f"], fail)); whileGitStands(root, () => askedOnce(root, ["f"], fail));
  assert.equal(asked, 4, "no answer is no answer to keep");
  for (const [name, value] of [["GIT_INDEX_FILE", join(root, ".git", "index-of-a-hook")], ["GIT_NO_REPLACE_OBJECTS", "1"]] as const) {
    const before = asked;
    process.env[name] = value;
    try { ask(); ask(); } finally { delete process.env[name]; }
    assert.equal(asked, before + 2, name);
  }
});

test("git answers: the branch and the default branch are followed at once when they change", (t) => {
  const root = repo(t);
  assert.equal(checkedOutBranch(root), "main");
  assert.equal(resolveDefaultBranch(root)?.name, "main");
  git(root, "update-ref", "refs/remotes/origin/dev", "HEAD");
  git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/dev");
  git(root, "switch", "-q", "-c", "work");
  assert.equal(checkedOutBranch(root), "work");
  assert.equal(resolveDefaultBranch(root)?.name, "dev");
});

test("git answers: one question that fails doesn't leave a wrong answer behind", (t) => {
  const root = repo(t), real = childProcess.execFileSync;
  git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(root, "update-ref", "refs/remotes/origin/dev", "HEAD");
  git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/dev");
  settle();
  const failing = <T>(fn: () => T): T => {
    childProcess.execFileSync = ((file: string, args: string[], ...rest: unknown[]) => {
      if (args.includes("symbolic-ref")) throw Object.assign(new Error("timed out"), { code: "ETIMEDOUT", status: null });
      return (real as (...a: unknown[]) => unknown)(file, args, ...rest);
    }) as typeof real;
    syncBuiltinESMExports();
    try { return fn(); } finally { childProcess.execFileSync = real; syncBuiltinESMExports(); }
  };
  assert.equal(failing(() => resolveDefaultBranch(root)?.name), "main", "the next candidate, as before");
  assert.equal(resolveDefaultBranch(root)?.name, "dev");
  const own = (): string | undefined => whileGitStands(root, () => ownCommits(root))[0]?.branch;
  assert.equal(failing(own), "");
  assert.equal(own(), "main");
});

test("git answers: a repository Git refused is asked again once it is allowed", (t) => {
  const root = repo(t), sha = git(root, "rev-parse", "HEAD");
  process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER = "1";
  try { assert.equal(localCommitReachability(root)(sha), "unknown"); } finally { delete process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER; }
  assert.equal(localCommitReachability(root)(sha), "reachable");
});

test("git answers: a link into another repository is asked about that repository", (t) => {
  const outer = repo(t), inner = repo(t), link = join(outer, "link");
  mkdirSync(join(inner, "sub"));
  symlinkSync(join(inner, "sub"), link, "junction");
  settle();
  const branch = (): string => whileGitStands(link, () => askedOnce(link, ["branch"], () => git(link, "branch", "--show-current")))!;
  assert.equal(branch(), "main");
  git(inner, "switch", "-q", "-c", "work");
  assert.equal(branch(), "work");
});

test("told decisions: a merge that lands while they are told leaves no answer about the commit before it", (t) => {
  const root = repo(t);
  writeFileSync(join(root, ".git", "info", "exclude"), ".hunch-cache/\n");
  git(root, "switch", "-q", "-c", "feature");
  writeFileSync(join(root, "b.txt"), "work\n");
  git(root, "add", "."); git(root, "commit", "-q", "-m", "work");
  const work = git(root, "rev-parse", "HEAD");
  // The record is on this branch already, its code isn't.
  git(root, "switch", "-q", "main"); git(root, "switch", "-q", "-c", "other");
  mkdirSync(join(root, ".hunch", "decisions"), { recursive: true });
  writeFileSync(join(root, ".hunch", "decisions", "dec_0000000001.json"), "{}");
  git(root, "add", ".hunch"); git(root, "commit", "-q", "-m", "record");
  const record = DecisionSchema.parse({
    id: "dec_0000000001", title: "Work", status: "accepted", decision: "x", date: "2026-12-01T00:00:00.000Z", commit: work, related_files: ["b.txt"],
    provenance: { source: "human_confirmed", confidence: 1, evidence: [`commit:${work}`, "unmerged:feature"] },
  });
  const told = (d: Decision): Decision => toldDecisions([d], root, () => true)[0]!;
  settle();
  const before = told(record);
  assert.notDeepEqual(before, record, "told as another branch's work");
  let merged = false;
  const merging = { ...record };
  Object.defineProperty(merging, "commit", { enumerable: true, get: () => {
    if (!merged) { merged = true; git(root, "merge", "-q", "--squash", "feature"); git(root, "commit", "-q", "-m", "squash"); }
    return work;
  } });
  told(merging);
  assert.ok(merged);
  settle();
  assert.deepEqual(told(record), record, "its work is here now");
  const kept = JSON.parse(readFileSync(join(root, ".hunch-cache", "arrived.json"), "utf8")) as { head: string; here: Record<string, boolean> };
  assert.equal(kept.head, git(root, "rev-parse", "HEAD"));
  assert.deepEqual(Object.values(kept.here), [true]);
});

test("told decisions: on a branch that is an alias of another one, work not merged yet is told so", (t) => {
  const root = repo(t);
  git(root, "switch", "-q", "-c", "feature");
  writeFileSync(join(root, "b.txt"), "work\n");
  git(root, "add", "."); git(root, "commit", "-q", "-m", "work");
  const work = git(root, "rev-parse", "HEAD");
  git(root, "switch", "-q", "main");
  git(root, "symbolic-ref", "refs/heads/alias", "refs/heads/main");
  git(root, "symbolic-ref", "HEAD", "refs/heads/alias");
  const record = DecisionSchema.parse({
    id: "dec_0000000001", title: "Work", status: "accepted", decision: "x", date: "2026-12-01T00:00:00.000Z", commit: work, related_files: ["b.txt"],
    provenance: { source: "human_confirmed", confidence: 1, evidence: [`commit:${work}`, "unmerged:feature"] },
  });
  settle();
  for (const isPublic of [true, false]) assert.notEqual(toldDecisions([record], root, () => isPublic)[0]!.status, "accepted", isPublic ? "public" : "private");
  // Committed here without its code: that is asked another way.
  mkdirSync(join(root, ".hunch", "decisions"), { recursive: true });
  writeFileSync(join(root, ".hunch", "decisions", "dec_0000000001.json"), "{}");
  git(root, "add", ".hunch"); git(root, "commit", "-q", "-m", "record");
  settle();
  assert.notEqual(toldDecisions([record], root, () => true)[0]!.status, "accepted", "committed");
});

test("a ref is absent only when neither its file nor the packed list has it", (t) => {
  const root = repo(t);
  const absent = (ref: string): boolean => refIsAbsent(root, ref);
  assert.equal(absent("refs/remotes/origin/HEAD"), true);
  assert.equal(absent("refs/heads/main"), false, "a file of its own");
  git(root, "pack-refs", "--all");
  assert.equal(absent("refs/heads/main"), false, "packed");
  assert.equal(absent("refs/heads/mai"), true);
  assert.equal(absent("HEAD"), false, "not a full name: can't tell");
  // What a file locked for a moment looks like: it is there, and Git can't use it.
  mkdirSync(join(root, ".git", "refs", "remotes", "origin"), { recursive: true });
  writeFileSync(join(root, ".git", "refs", "remotes", "origin", "HEAD"), "");
  assert.equal(absent("refs/remotes/origin/HEAD"), false);
});

/** Pairs of records about one change whose commits are gone, as a squash merge leaves them. */
function pairs(n: number): Decision[] {
  const commit = (i: number): string => (i + 1).toString(16).padStart(40, "a");
  return Array.from({ length: 2 * n }, (_, i) => DecisionSchema.parse({
    id: `dec_${String(i).padStart(10, "0")}`, title: `Change ${i >> 1}`, status: "accepted", decision: `What was decided ${i}.`, date: "2026-12-01T10:00:00.000Z",
    commit: commit(i), related_files: [], provenance: { source: "llm_draft", confidence: 0.6, evidence: [`commit:${commit(i)}`, `patch-id:${((i >> 1) + 1).toString(16).padStart(40, "b")}`] },
  }));
}

test("told decisions: Git is not asked more for more records, nor again when nothing changed (#794)", (t) => {
  const root = repo(t), trace = mkdtempSync(join(tmpdir(), "hunch-trace-"));
  t.after(() => cleanupDir(trace));
  mkdirSync(join(root, ".hunch"), { recursive: true });
  const spawns = (records: Decision[]): number => {
    const before = readdirSync(trace).length;
    process.env.GIT_TRACE2_EVENT = trace;
    try { toldDecisions(records, root, () => true); } finally { delete process.env.GIT_TRACE2_EVENT; }
    return readdirSync(trace).length - before;
  };
  const again = (): void => { git(root, "commit", "-q", "--allow-empty", "-m", "next"); settle(); };
  assert.equal(toldDecisions(pairs(3), root, () => true).filter((d) => d.status === "superseded").length, 3, "the records do meet the question");
  again();
  const few = spawns(pairs(3));
  again();
  const many = spawns(pairs(30));
  assert.ok(few > 0, "the trace is read");
  assert.equal(many, few);
  assert.equal(spawns(pairs(30)), 0);
});
