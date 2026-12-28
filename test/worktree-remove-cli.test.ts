/** `hunch worktree remove` and `hunch worktree records` as a person and as an agent run them. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import type { Decision } from "../src/core/types.js";

const NEW = ".hunch/decisions/dec_side00001.json";
const decision = (id: string): Decision => ({
  id, title: `${id} title`, topic: null, status: "accepted", context: "c", decision: "d", consequences: [], alternatives_rejected: [], rejected_tripwires: [], premises: [],
  related_components: [], related_files: ["src/a.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null,
  retired: { symbols: [], deps: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, date: "2026-01-01T00:00:00.000Z",
} as Decision);

function repo(t: { after: (f: () => void) => void }, autoCommit: unknown) {
  const base = tempDir("hunch-wtcli-"), root = join(base, "r"), wt = join(base, "wt");
  t.after(() => cleanupDir(base));
  const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", HUNCH_PRIVATE_DIR: "" };
  const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const put = (rel: string, text: string, at = wt): void => { mkdirSync(dirname(join(at, rel)), { recursive: true }); writeFileSync(join(at, rel), text); };
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  put(".gitignore", ".env\ndist/\ndata/\nnode_modules/\n.hunch-cache/\n.hunch/*.sqlite*\n", root);
  put("src/a.ts", "export const a = 1;\n", root);
  put(".hunch/config.json", `${JSON.stringify({ auto_commit: autoCommit })}\n`, root);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  git(root, "worktree", "add", "-q", wt, "-b", "side");
  const record = (): void => { const s = new HunchStore(hunchPaths(wt)); try { s.json.ensureDirs(); s.json.put("decisions", decision("dec_side00001")); } finally { s.close(); } };
  return { root, wt, env, git, put, record };
}

function run(r: { root: string; env: NodeJS.ProcessEnv }, args: string[], over: NodeJS.ProcessEnv = {}, cwd = r.root) {
  const done = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env: { ...r.env, ...over }, encoding: "utf8" });
  return { status: done.status, out: `${done.stdout}${done.stderr}` };
}

for (const mode of [false, true, "next-commit"] as const) {
  test(`a record nobody committed outlives its worktree and can be brought back, with auto_commit ${mode}`, (t) => {
    const r = repo(t, mode);
    r.record();
    assert.throws(() => r.git(r.root, "worktree", "remove", r.wt), "git by itself doesn't delete an untracked record");
    const dry = run(r, ["worktree", "remove", r.wt, "--dry-run"]);
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /dec_side00001\.json[\s\S]*Dry run: nothing was changed/);
    assert.ok(existsSync(join(r.wt, NEW)));
    const done = run(r, ["worktree", "remove", r.wt]);
    assert.equal(done.status, 0, done.out);
    assert.match(done.out, /worktree removed; the branch side is still there/);
    assert.equal(existsSync(r.wt), false);
    const list = run(r, ["worktree", "records"]).out;
    const id = /^([0-9a-f]{16}) {2}\.hunch\/decisions\/dec_side00001\.json/m.exec(list)?.[1];
    assert.ok(id, list);
    assert.match(run(r, ["worktree", "records", "--show", id]).out, /dec_side00001 title/);
    assert.match(run(r, ["worktree", "records", "--restore", id]).out, /is back/);
    assert.match(readFileSync(join(r.root, NEW), "utf8"), /dec_side00001 title/);
    const agent = run(r, ["worktree", "records", "--forget", id], { HUNCH_PERSON_TOKEN: "" });
    assert.equal(agent.status, 4, agent.out);
    assert.match(run(r, ["worktree", "records"]).out, new RegExp(id));
    assert.match(run(r, ["worktree", "records", "--forget", id]).out, /1 saved record\(s\) deleted/);
    assert.match(run(r, ["worktree", "records"]).out, /No records were saved/);
  });
}

test("a record committed with its branch is not copied", (t) => {
  const r = repo(t, false);
  r.record();
  r.git(r.wt, "add", "-A");
  r.git(r.wt, "commit", "-qm", "with its record");
  assert.equal(run(r, ["worktree", "remove", r.wt]).status, 0);
  assert.match(run(r, ["worktree", "records"]).out, /No records were saved/);
  assert.match(r.git(r.root, "show", `side:${NEW}`), /dec_side00001/);
});

test("ignored files that are not Hunch's, and changes to committed ones, go only with a person's yes", (t) => {
  const r = repo(t, false);
  r.put(".env", "KEY=1\n");
  const agent = run(r, ["worktree", "remove", r.wt], { HUNCH_PERSON_TOKEN: "" });
  assert.equal(agent.status, 4, agent.out);
  assert.match(agent.out, /Git deletes them for good[\s\S]*\.env[\s\S]*Only a person can/);
  assert.equal(readFileSync(join(r.wt, ".env"), "utf8"), "KEY=1\n");
  r.git(r.wt, "clean", "-qfX");
  r.put(".hunch/config.json", "{\"auto_commit\":true}\n");
  const second = run(r, ["worktree", "remove", r.wt], { HUNCH_PERSON_TOKEN: "" });
  assert.equal(second.status, 4, second.out);
  assert.match(second.out, /Committed files Hunch changed[\s\S]*config\.json/);
  assert.ok(existsSync(r.wt));
  r.put(".env", "KEY=1\n");
  const yes = run(r, ["worktree", "remove", r.wt]);
  assert.equal(yes.status, 0, yes.out);
  assert.equal(existsSync(r.wt), false);
});

test("node_modules goes without a person's yes and is shown with its number of files; dist and data don't", (t) => {
  const r = repo(t, false);
  for (const f of ["node_modules/a/index.js", "node_modules/a/node_modules/b/index.js", "node_modules/.package-lock.json", "app/node_modules/c/.env"]) r.put(f, "x");
  for (const own of ["dist/out.js", "data/db.txt", ".env"]) {
    r.put(own, "mine\n");
    const agent = run(r, ["worktree", "remove", r.wt], { HUNCH_PERSON_TOKEN: "" });
    assert.equal(agent.status, 4, `${own}: ${agent.out}`);
    assert.match(agent.out, new RegExp(`Git deletes them for good[^\\n]*\\n {2}${own.replace(".", "\\.")}\\n`));
    assert.equal(readFileSync(join(r.wt, own), "utf8"), "mine\n");
    unlinkSync(join(r.wt, own));
  }
  const done = run(r, ["worktree", "remove", r.wt], { HUNCH_PERSON_TOKEN: "" });
  assert.equal(done.status, 0, done.out);
  assert.match(done.out, /can be installed again:\n(?: {2}app\/node_modules\/ \(1 files\)\n {2}node_modules\/ \(3 files\)\n)/);
  assert.doesNotMatch(done.out, /Git deletes them for good/);
  assert.equal(existsSync(r.wt), false);
});

test("with milestones, `hunch milestone` still commits a linked worktree's records", (t) => {
  const r = repo(t, "milestones");
  r.record();
  const out = run(r, ["milestone"], { CI: "", HUNCH_SYNC: "" }, r.wt);
  assert.match(out.out, /memory committed at this milestone/);
  assert.match(r.git(r.root, "show", `side:${NEW}`), /dec_side00001/);
  assert.equal(run(r, ["worktree", "remove", r.wt]).status, 0);
});

test("while this clone works privately, a saved record does not come back to where everyone sees it", (t) => {
  const r = repo(t, false);
  r.record();
  assert.equal(run(r, ["worktree", "remove", r.wt]).status, 0);
  assert.equal(run(r, ["work", "private"]).status, 0);
  const id = /^\s*(\S+)/m.exec(run(r, ["worktree", "records"]).out)![1]!;
  const out = run(r, ["worktree", "records", "--restore", id]);
  assert.equal(out.status, 1, out.out);
  assert.match(out.out, /working privately/);
  assert.doesNotMatch(out.out, /^\s+at /m, "a plain message");
  assert.equal(existsSync(join(r.root, NEW)), false);
  assert.match(run(r, ["worktree", "records"]).out, /dec_side00001/, "the copy stays");
});
