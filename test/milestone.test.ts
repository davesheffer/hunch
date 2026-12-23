import { cleanupDir, isolatedCliEnv, sharedPersonEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
Object.assign(process.env, sharedPersonEnv());
delete process.env.CI;
/**
 * `auto_commit: "milestones"`: one memory commit when an operation is finished, and none that
 * could get between the user's own commits, a deploy or a merge. Real temp repos.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkConstraint } from "./helpers.js";
import { autoCommitPolicyOf } from "../src/core/config.js";
import { hunchPaths } from "../src/core/paths.js";
import { finishReportTask, startReportTask } from "../src/core/taskReport.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { flushCapture, flushStateWrite } from "../src/integrations/sync.js";
import { suggestCommitStyle, styleSetting } from "../src/integrations/commitStyle.js";
import { commitMilestone, milestoneAfterTask } from "../src/integrations/milestone.js";

const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HUNCH_PRIVATE_DIR: "" };
delete env.CI; delete env.HUNCH_SYNC;
const git = (root: string, ...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8" }).trim();

function repo(t: TestContext, autoCommit: unknown = "milestones"): { root: string; store: HunchStore; capture: (id: string) => void; log: () => string[] } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-milestone-")));
  git(root, "init", "-q", "-b", "main");
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ auto_commit: autoCommit }));
  writeFileSync(join(root, ".gitignore"), ".hunch/*.sqlite*\n.hunch-cache/\n.hunch/local.json\n");
  writeFileSync(join(root, "a.ts"), "export const a = 1;\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  git(root, "add", "-A"); git(root, "commit", "-qm", "init"); git(root, "switch", "-qc", "feat/x");
  t.after(() => { store.close(); cleanupDir(root); });
  const capture = (id: string): void => { store.json.put("constraints", mkConstraint({ id, statement: id })); flushCapture(store, hunchPaths(root).hunch, false, `hunch: capture ${id}`); };
  return { root, store, capture, log: () => git(root, "log", "--format=%s").split("\n") };
}

test("many captures and feature commits make one memory commit, at the end, holding only memory", (t) => {
  const { root, store, capture, log } = repo(t);
  capture("con_1");
  writeFileSync(join(root, "a.ts"), "export const a = 2;\n");
  git(root, "commit", "-qam", "feature 1");
  capture("con_2");
  assert.equal(flushStateWrite(store, hunchPaths(root).hunch, false, "hunch: state"), null);
  assert.deepEqual(log(), ["feature 1", "init"], "nothing commits while work goes on");
  const m = commitMilestone(store, root, "board done");
  assert.ok(m.committed, m.line);
  assert.match(log()[0]!, /^hunch: milestone - board done \(.*2 constraints/);
  assert.equal(log().length, 3);
  assert.ok(git(root, "show", "--name-only", "--format=", "HEAD").split("\n").every((f) => f.startsWith(".hunch/")));
  assert.equal(git(root, "status", "--porcelain"), "", "the tree is clean, as a deploy script wants it");
  assert.match(commitMilestone(store, root).line, /nothing to commit/);
});

test("it waits, and leaves everything as it was, whenever a commit could get in the way", (t) => {
  const { root, store, capture, log } = repo(t);
  capture("con_1");
  const waits = (why: RegExp): void => {
    const before = git(root, "status", "--porcelain"), head = git(root, "rev-parse", "HEAD");
    const m = commitMilestone(store, root);
    assert.ok(!m.committed); assert.match(m.line, why);
    assert.equal(git(root, "status", "--porcelain"), before); assert.equal(git(root, "rev-parse", "HEAD"), head);
  };
  writeFileSync(join(root, "a.ts"), "export const a = 3;\n"); waits(/your own work isn't committed/);
  git(root, "add", "a.ts"); waits(/staged files/);
  git(root, "reset", "-q", "--hard");
  writeFileSync(join(root, ".git", "MERGE_HEAD"), `${git(root, "rev-parse", "HEAD")}\n`); waits(/merge, rebase/);
  git(root, "merge", "--quit");
  for (const b of ["main", "staging", "production", "release/2.0"]) { git(root, "switch", "-q", ...(b === "main" ? [b] : ["-c", b])); waits(/default or a deployment branch/); }
  git(root, "switch", "-q", "--detach"); waits(/no branch is checked out/);
  process.env.CI = "true"; try { waits(/CI run/); } finally { delete process.env.CI; }
  assert.deepEqual(log(), ["init"]);
});

test("a team that works on main, or deploys from its own branch name, says so in the config", (t) => {
  const { root, store, capture } = repo(t, { milestones: ["main", "!live"] });
  capture("con_1");
  git(root, "switch", "-qc", "live");
  assert.match(commitMilestone(store, root).line, /excludes "live"/);
  git(root, "switch", "-q", "main");
  assert.ok(commitMilestone(store, root).committed);
  assert.equal(autoCommitPolicyOf({ milestones: "main" }).kind, "invalid");
  assert.equal(autoCommitPolicyOf({ milestones: ["a b"] }).kind, "invalid");
  assert.equal(autoCommitPolicyOf({ milestones: [], branches: [] }).kind, "invalid");
});

test("a finished task is a milestone; a turn that merely ended is not", (t) => {
  const { root, store, capture, log } = repo(t);
  capture("con_1");
  const turn = startReportTask(root, "one turn");
  finishReportTask(root, turn.task_id, "completed", { by: "host" });
  assert.equal(milestoneAfterTask(store, root, turn.task_id, "host"), null);
  const stopped = startReportTask(root, "stopped");
  finishReportTask(root, stopped.task_id, "interrupted");
  assert.equal(milestoneAfterTask(store, root, stopped.task_id, "agent"), null);
  assert.deepEqual(log(), ["init"]);
  const done = startReportTask(root, "secret words from a prompt");
  finishReportTask(root, done.task_id, "completed");
  assert.ok(milestoneAfterTask(store, root, done.task_id, "agent")?.committed);
  assert.doesNotMatch(log()[0]!, /secret/);
});

test("other modes are untouched, and cli:milestone says why nothing happened", (t) => {
  const { root, store, capture, log } = repo(t, "next-commit");
  capture("con_1");
  assert.ok(!commitMilestone(store, root).committed);
  const run = (...a: string[]) => spawnSync(process.execPath, hunchCliArgs(...a), { cwd: root, env, encoding: "utf8" });
  assert.match(run("milestone").stdout, /doesn't set "auto_commit": "milestones"/);
  assert.equal(run("quiet", "--apply", "--style", "milestones").status, 0);
  git(root, "add", "-A"); git(root, "commit", "-qm", "chore: quiet");
  capture("con_2");
  assert.match(run("milestone", "done").stdout, /memory committed at this milestone/);
  assert.match(log()[0]!, /^hunch: milestone - done/);
});

test("the suggested style follows how the repository already works, and adds no commits when unsure", (t) => {
  const { root } = repo(t, true);
  assert.equal(suggestCommitStyle(root).style, "next-commit", "one commit says nothing");
  git(root, "switch", "-q", "main");
  const land = (subject: string): void => { git(root, "commit", "-q", "--allow-empty", "-m", subject); };
  for (let i = 0; i < 21; i++) land(`tweak ${i}`);
  for (let i = 0; i < 30; i++) land("hunch: capture x"); // Hunch's own commits are not how people work
  const direct = suggestCommitStyle(root);
  assert.equal(direct.style, "next-commit"); assert.match(direct.why, /straight to main/);
  for (let i = 0; i < 30; i++) land(`Add thing (#${i})`);
  git(root, "branch", "qa");
  const reviewed = suggestCommitStyle(root);
  assert.equal(reviewed.style, "milestones"); assert.match(reviewed.why, /30 of the last \d+ changes on main/);
  assert.deepEqual(reviewed.exclude, ["qa"]);
  assert.deepEqual(autoCommitPolicyOf(styleSetting(reviewed.style, reviewed.exclude)), { kind: "milestones", allow: [], deny: ["qa"] });
});
