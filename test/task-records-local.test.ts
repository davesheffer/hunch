import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempStore } from "./helpers.js";
import { finishReportTask, recordObservedCheck, startReportTask } from "../src/core/taskReport.js";
import { persistTaskRecord } from "../src/core/taskRecord.js";

function repo(t: { after(fn: () => void): void }, config: unknown) {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/*.sqlite*\n");
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify(config));
  git("add", "-A"); git("commit", "-qm", "base");
  const finish = () => {
    const { task_id } = startReportTask(root, "a task");
    recordObservedCheck(root, task_id, { label: "npm test", command: ["npm test"], exit_code: 0, output_hash: `sha256:${"0".repeat(64)}`, before_snapshot: null, after_snapshot: null, snapshot_limitations: [], timed_out: false, source: "host-observed" });
    finishReportTask(root, task_id);
    const saved = persistTaskRecord(root, store, task_id);
    assert.ok(saved, "the record is written either way");
    return saved;
  };
  const status = () => git("status", "--porcelain", "--untracked-files=all", "--", ".hunch");
  return { root, store, git, finish, status };
}

for (const auto_commit of [undefined, "next-commit", { branches: ["main", "master"] }]) {
  test(`task records: git sees nothing by default (auto_commit ${JSON.stringify(auto_commit)})`, (t) => {
    const r = repo(t, auto_commit === undefined ? {} : { auto_commit });
    const saved = r.finish();
    assert.equal(saved.flushed, null);
    assert.equal(r.status(), "");
    assert.equal(r.git("rev-list", "--count", "HEAD"), "1", "no commit of its own");
    assert.ok(r.store.getRec("tasks", saved.record.id), "Hunch still reads it");
    r.git("add", "-A");
    assert.equal(r.git("diff", "--cached", "--name-only"), "", "nor does a later git add -A");
  });
}

test("task records: a repository that asks to share them, or already tracks some, keeps them in git", (t) => {
  const shared = repo(t, { task_records: "shared", auto_commit: false });
  shared.finish();
  assert.match(shared.status(), /\?\? \.hunch\/tasks\/htask_/);

  const tracked = repo(t, { auto_commit: false });
  mkdirSync(join(tracked.root, ".hunch", "tasks"), { recursive: true });
  writeFileSync(join(tracked.root, ".hunch", "tasks", "htask_old.txt"), "x");
  tracked.git("add", "-A"); tracked.git("commit", "-qm", "old records");
  tracked.finish();
  assert.match(tracked.status(), /\?\? \.hunch\/tasks\/htask_/);
});

test("task records: switching to shared removes Hunch's own ignore file, never one a person wrote", (t) => {
  const r = repo(t, { auto_commit: false });
  const ignore = join(r.root, ".hunch", "tasks", ".gitignore");
  r.finish();
  assert.ok(existsSync(ignore));
  writeFileSync(join(r.root, ".hunch", "config.json"), JSON.stringify({ auto_commit: false, task_records: "shared" }));
  r.finish();
  assert.equal(existsSync(ignore), false);
  writeFileSync(ignore, "*\n");
  r.finish();
  assert.ok(existsSync(ignore));
  assert.ok(readdirSync(join(r.root, ".hunch", "tasks")).filter((f) => f.endsWith(".json")).length >= 1);
});
