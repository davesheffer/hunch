/** `hunch worktree remove` may take a worktree away, and never the only copy of a record. Real
 *  repositories; the points where something can change or die are reached through `step`. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cleanupDir, tempDir } from "./fixtures.js";
import { WORKTREE_RECORDS, WorktreeStays, planRemoval, removeWorktree, restoreSaved, savedRecords, type Step } from "../src/integrations/worktreeRemoval.js";

const block = (n: number): string => `<!-- HUNCH:START — auto-generated, do not edit by hand -->\nIt holds ${n} decisions.\n<!-- HUNCH:END -->`;
const doc = (n: number, own = "Use tabs."): string => `# Rules\n\n${own}\n\n${block(n)}\n`;

function repo(t: { after: (f: () => void) => void }) {
  const base = tempDir("hunch-wtrm-"), root = join(base, "r"), wt = join(base, "wt"), aside = `${wt}.hunch-removing`;
  t.after(() => cleanupDir(base));
  const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const put = (rel: string, text: string, at = wt): void => { mkdirSync(dirname(join(at, rel)), { recursive: true }); writeFileSync(join(at, rel), text); };
  const text = (rel: string, at = wt): string | null => { try { return readFileSync(join(at, rel), "utf8"); } catch { return null; } };
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "core.autocrlf", "false");
  put(".gitignore", ".env\nnode_modules/\n.hunch-cache/\n.hunch/*.sqlite*\n.hunch/tasks/\n.hunch/evidence/\n.hunch/local.json\n", root);
  put("src/a.ts", "export const a = 1;\n", root);
  put(".hunch/decisions/dec_old.json", "v1\n", root);
  put(".hunch/components/cmp_a.json", "one\n", root);
  put("CLAUDE.md", doc(1), root);
  put("AGENTS.md", doc(1), root);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  git(root, "worktree", "add", "-q", wt, "-b", "side");
  /** Remove it, with `at` run at one point; the reason it stayed, or null when it went. */
  const remove = (when?: Parameters<Step>[0], what?: (folder: string) => void): string | null => {
    let ran = !when;
    try { removeWorktree(planRemoval(root, wt), (at, folder) => { if (at === when && !ran) { ran = true; what?.(folder); } }); }
    catch (e) { assert.ok(e instanceof WorktreeStays, String((e as Error).stack)); assert.ok(ran || !when); return e.message; }
    assert.ok(ran, `never came to ${when}`);
    return null;
  };
  const saved = (path?: string): string[] => savedRecords(root).records.filter((r) => !path || r.path === path).map((r) => r.data.toString("utf8")).sort();
  const listed = (): string => git(root, "worktree", "list").replace(/\\/g, "/");
  return { base, root, wt, aside, git, put, text, remove, saved, listed };
}

const OLD = ".hunch/decisions/dec_old.json", NEW = ".hunch/decisions/dec_n.json", TASK = ".hunch/tasks/t.json";

// ---- what is saved ----
test("every kind of record is saved, known or not and ignored or not, and what Hunch builds again is not", (t) => {
  const r = repo(t);
  const kinds = ["decisions/dec_n", "bugs/bug_n", "constraints/con_n", "findings/fnd_n", "runbooks/run_n", "thoughts/tho_n", "policies/pol_n", "components/cmp_n", "evidence/ev_n", "tasks/tsk_n", "conventions/cnv_n", "whatever/new_n"].map((k) => `.hunch/${k}.json`);
  const files = [...kinds, ".hunch/notes.txt", ".hunch/local.json", ".hunch/own.db", ".hunch/decisions/x.json.tmp12.3"].sort();
  for (const f of files) r.put(f, `${f}\n`);
  for (const f of [".hunch/hunch.sqlite", ".hunch/hunch.sqlite-wal", ".hunch/symbols/index.json", ".hunch-cache/served.db"]) r.put(f, "built");
  r.put(".hunch/edges/index.json", JSON.stringify([]));
  assert.deepEqual(planRemoval(r.root, r.wt).records.map((x) => x.path), files);
  assert.equal(r.remove(), null);
  assert.equal(existsSync(r.wt) || existsSync(r.aside), false);
  assert.deepEqual(r.saved(), files.map((f) => `${f}\n`));
  assert.equal(existsSync(join(r.root, ".git", "hunch", "kept")), false, "the copies are not where the running copy of the records is");
  assert.ok(existsSync(join(r.root, ".git", WORKTREE_RECORDS)));
  for (const rec of savedRecords(r.root).records) { assert.equal(rec.branch, "side"); assert.equal(rec.at, r.git(r.root, "rev-parse", "side").trim()); }
});

test("an edge a person reviewed is a record", (t) => {
  const r = repo(t);
  r.put(".hunch/edges/index.json", JSON.stringify([{ id: "e1", from: "a", to: "b", type: "imports", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } }]));
  assert.deepEqual(planRemoval(r.root, r.wt).records.map((x) => x.path), [".hunch/edges/index.json"]);
});

test("two worktrees with the same record in two versions: both are kept, and neither is written over the other", (t) => {
  const r = repo(t), rec = ".hunch/decisions/dec_n.json";
  r.put(rec, "first\n");
  assert.equal(r.remove(), null);
  r.git(r.root, "worktree", "add", "-q", r.wt, "side");
  r.put(rec, "second\n");
  assert.equal(r.remove(), null);
  assert.deepEqual(r.saved(rec), ["first\n", "second\n"]);
  const [second, first] = savedRecords(r.root).records;
  assert.equal(restoreSaved(r.root, second!), "written");
  assert.equal(restoreSaved(r.root, second!), "already-here");
  assert.throws(() => restoreSaved(r.root, first!), /another version, so it was left alone/);
  assert.equal(r.text(rec, r.root), "second\n");
  assert.equal(r.saved().length, 2, "bringing one back deletes no copy");
});

test("what Hunch changed in committed files is shown and saved: records, deletions and its block", (t) => {
  const r = repo(t);
  r.put(".hunch/components/cmp_a.json", "two\n");
  rmSync(join(r.wt, ".hunch/decisions/dec_old.json"));
  r.put("CLAUDE.md", doc(2));
  r.put("AGENTS.md", doc(2).replaceAll("\n", "\r\n"));
  const plan = planRemoval(r.root, r.wt);
  assert.deepEqual(plan.refusals, []);
  assert.deepEqual(plan.records.map((x) => [x.path, x.state]), [[".hunch/components/cmp_a.json", "changed"], [".hunch/decisions/dec_old.json", "deleted"], ["AGENTS.md", "changed"], ["CLAUDE.md", "changed"]]);
  assert.equal(r.remove(), null);
  assert.deepEqual(r.saved("CLAUDE.md"), [doc(2)]);
  assert.deepEqual(r.saved(".hunch/components/cmp_a.json"), ["two\n"]);
});

for (const file of ["CLAUDE.md", "AGENTS.md"]) for (const [name, now] of [["with Hunch's block unchanged", doc(1, "Use spaces.")], ["with Hunch's block changed too", doc(2, "Use tabs.\nAnd no semicolons.")], ["and Hunch's block gone", "# Rules\n\nUse tabs.\n"]] as const) {
  test(`a line written by hand in ${file}, ${name}, keeps the worktree`, (t) => {
    const r = repo(t);
    r.put(file, now);
    assert.match(r.remove()!, new RegExp(`not committed: ${file}`));
    assert.equal(r.text(file), now);
    assert.deepEqual(r.saved(), []);
  });
}

// ---- what stays ----
test("a person's own files, a lock, and the main checkout stay", (t) => {
  const r = repo(t);
  r.put("src/a.ts", "export const a = 2;\n");
  assert.match(r.remove()!, /not committed: src\/a\.ts/);
  r.git(r.wt, "checkout", "-q", "--", "src/a.ts");
  r.put("src/new.ts", "x");
  assert.match(r.remove()!, /never committed: src\/new\.ts/);
  rmSync(join(r.wt, "src/new.ts"));
  r.git(r.wt, "update-index", "--skip-worktree", "src/a.ts");
  r.put("src/a.ts", "hidden\n");
  assert.match(r.remove()!, /told to overlook/);
  r.git(r.wt, "update-index", "--no-skip-worktree", "src/a.ts");
  r.git(r.wt, "checkout", "-q", "--", "src/a.ts");
  r.git(r.root, "worktree", "lock", "--reason", "on a stick", r.wt);
  assert.match(r.remove()!, /locked \(on a stick\)/);
  r.git(r.root, "worktree", "unlock", r.wt);
  r.git(r.wt, "checkout", "-q", "--detach");
  r.git(r.wt, "commit", "-q", "--allow-empty", "-m", "on no branch");
  assert.match(r.remove()!, /no branch has its commit/);
  assert.throws(() => planRemoval(r.root, r.root), /main checkout/);
  assert.throws(() => planRemoval(r.root, r.base), /not a worktree/);
  assert.match(r.listed(), /\/wt /);
});

test("a private memory inside the worktree, and a link out of it, stay", (t) => {
  const r = repo(t), elsewhere = join(r.base, "deps");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "keep.txt"), "keep");
  symlinkSync(elsewhere, join(r.wt, "node_modules"), "junction");
  assert.match(r.remove()!, /link to a folder outside/);
  unlinkSync(join(r.wt, "node_modules"));
  r.put("node_modules/a/x.js", "x");
  symlinkSync(elsewhere, join(r.wt, "node_modules", "deep"), "junction");
  assert.match(r.remove()!, /link to a folder outside/);
  assert.equal(readFileSync(join(elsewhere, "keep.txt"), "utf8"), "keep");
  unlinkSync(join(r.wt, "node_modules", "deep"));
  writeFileSync(join(r.root, ".git", "info", "exclude"), ".hunch-private/\n");
  r.put(".hunch-private/.hunch/decisions/dec_p.json", "p");
  assert.match(r.remove()!, /a memory of its own/);
});

for (const at of ["dist/other", "node_modules/mine", "node_modules/a/deep/mine"]) for (const kind of ["repository", "worktree"] as const) {
  test(`another Git ${kind} in the ignored ${at} keeps the worktree, with what is in it`, (t) => {
    const r = repo(t), dir = join(r.wt, at);
    writeFileSync(join(r.root, ".git", "info", "exclude"), "dist/\n");
    mkdirSync(dirname(dir), { recursive: true });
    if (kind === "repository") { mkdirSync(dir); r.git(dir, "init", "-q"); } else r.git(r.root, "worktree", "add", "-q", dir, "-b", "inner");
    r.put(NEW, "inner\n", dir);
    assert.match(r.remove()!, /a Git repository of its own/);
    assert.equal(r.text(NEW, dir), "inner\n");
  });
}

for (const at of ["dist/other", ".hunch/other", "node_modules/other"]) {
  test(`a repository whose .git is spelled .GIT, in the ignored ${at}, keeps the worktree`, (t) => {
    const r = repo(t), dir = join(r.wt, at);
    if (!existsSync(join(r.wt, "CLAUDE.MD"))) return t.skip("this disk tells the two names apart, and git sees no repository");
    writeFileSync(join(r.root, ".git", "info", "exclude"), "dist/\n.hunch/other/\n");
    r.put("work.txt", "mine\n", dir);
    r.git(dir, "init", "-q");
    renameSync(join(dir, ".git"), join(dir, ".was"));
    renameSync(join(dir, ".was"), join(dir, ".GIT"));
    assert.match(r.remove() ?? "removed", /a Git repository of its own/);
    assert.equal(r.text("work.txt", dir), "mine\n");
  });
}

test("a record taken out of git's index and ignored is one record, and the worktree can go", (t) => {
  const r = repo(t);
  r.git(r.wt, "rm", "-q", "--cached", OLD);
  writeFileSync(join(r.root, ".git", "info", "exclude"), ".hunch/decisions/\n");
  r.put(OLD, "v2\n");
  assert.equal(r.remove(), null);
  assert.deepEqual(r.saved(OLD), ["v2\n"]);
});

test("git refuses over a new file even where the person's git doesn't show untracked ones", (t) => {
  const r = repo(t);
  r.git(r.root, "config", "status.showUntrackedFiles", "no");
  // A program that already works in the folder writes after the last look.
  const why = r.remove("before-git", (dir) => r.put("late.txt", "late\n", dir));
  assert.match(why!, /git did not remove it/);
  assert.equal(r.text("late.txt"), "late\n");
});

/** Make a file one nobody can read, and give back how to undo it; null where that can't be done. */
function unreadable(file: string): (() => void) | null {
  if (process.platform === "win32") {
    const me = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
    execFileSync("icacls", [file, "/deny", `${me}:(RD)`], { stdio: "ignore" });
    return () => execFileSync("icacls", [file, "/remove:d", me], { stdio: "ignore" });
  }
  if (process.getuid?.() === 0) return null;
  chmodSync(file, 0);
  return () => chmodSync(file, 0o644);
}
for (const [name, rel] of [["changed committed", ".hunch/decisions/dec_old.json"], ["new", ".hunch/decisions/dec_n.json"], ["new and ignored", ".hunch/tasks/t.json"]] as const) {
  test(`a ${name} record that can't be read is not a deleted one: the worktree stays`, (t) => {
    const r = repo(t);
    r.put(rel, "only here\n");
    const undo = unreadable(join(r.wt, rel));
    if (!undo) return t.skip("root reads everything");
    let why: string | null;
    try { why = r.remove(); } finally { undo(); }
    assert.match(why ?? "removed", /can't be (?:read|looked through)/);
    assert.equal(r.text(rel), "only here\n");
    assert.deepEqual(r.saved(), []);
  });
}
test("a folder in the place of a record keeps the worktree", (t) => {
  const r = repo(t), rel = ".hunch/decisions/dec_old.json";
  rmSync(join(r.wt, rel));
  r.put(`${rel}/inner.json`, "in");
  assert.match(r.remove()!, /not a plain file/);
  assert.equal(r.text(`${rel}/inner.json`), "in");
});

// ---- what changes while it runs ----
for (const at of ["copied", "moved", "cleared"] as const) {
  test(`a changed record that is written again at "${at}" keeps its newest version`, (t) => {
    const r = repo(t);
    r.put(OLD, "v2\n");
    const why = r.remove(at, (dir) => r.put(OLD, "v3\n", dir));
    assert.ok(why);
    assert.equal(r.text(OLD), "v3\n");
    assert.deepEqual(r.saved(OLD), ["v2\n"]);
    if (at === "cleared") { assert.match(why, /written again in the meantime/); assert.doesNotMatch(why, /back in place/); }
  });
  test(`a deleted record that is written again at "${at}" is not deleted`, (t) => {
    const r = repo(t);
    rmSync(join(r.wt, OLD));
    const why = r.remove(at, (dir) => r.put(OLD, "again\n", dir));
    assert.ok(why);
    assert.equal(r.text(OLD), "again\n");
    assert.doesNotMatch(why, /back in place/);
  });
  test(`a new record that is written again at "${at}" keeps its newest version`, (t) => {
    const r = repo(t);
    r.put(NEW, "v2\n");
    r.put(TASK, "t\n");
    assert.ok(r.remove(at, (dir) => r.put(NEW, "v3\n", dir)));
    assert.equal(r.text(NEW), "v3\n");
    assert.equal(r.text(TASK), "t\n", "and the others are back");
  });
  test(`another record or ignored file that comes at "${at}" keeps the worktree`, (t) => {
    const r = repo(t);
    r.put(NEW, "n\n");
    assert.ok(r.remove(at, (dir) => r.put(".hunch/tasks/late.json", "late\n", dir)));
    assert.equal(r.text(".hunch/tasks/late.json"), "late\n");
    assert.equal(r.text(NEW), "n\n");
    assert.ok(r.remove(at, (dir) => r.put(".env", "KEY=1\n", dir)));
    assert.equal(r.text(".env"), "KEY=1\n");
    assert.equal(existsSync(r.aside), false);
  });
}

test("after the last look, a record written to the worktree's path is beside what git deletes", (t) => {
  const r = repo(t);
  r.put(NEW, "n\n");
  // The step comes before the check for this; a program can still write after it.
  const why = r.remove("before-git", () => r.put(TASK, "late\n"));
  assert.match(why!, /something was written to/);
  assert.equal(r.text(TASK), "late\n");
  assert.equal(r.text(NEW, r.aside), "n\n");
  assert.match(why!, /It is now at .*hunch-removing/);
  // Once that is out of the way, the same command finishes the job.
  rmSync(r.wt, { recursive: true });
  assert.equal(r.remove(), null);
  assert.doesNotMatch(r.listed(), /\/wt/);
});

for (const at of ["copied", "moved", "one-out", "cleared", "before-git"] as const) {
  test(`killed at "${at}", nothing is lost and the same command finishes it`, (t) => {
    const r = repo(t);
    r.put(NEW, "n\n");
    r.put(OLD, "v2\n");
    r.put(TASK, "t\n");
    const module = pathToFileURL(resolve("src/integrations/worktreeRemoval.ts")).href;
    const script = join(r.base, "kill.mjs");
    writeFileSync(script, `const m = await import(${JSON.stringify(module)}); const [root, wt, at] = process.argv.slice(2); m.removeWorktree(m.planRemoval(root, wt), (s) => { if (s === at) process.exit(9); });`);
    const run = spawnSync(process.execPath, ["--import", pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href, script, r.root, r.wt, at], { encoding: "utf8" });
    assert.equal(run.status, 9, run.stderr);
    for (const [f, v] of [[NEW, "n\n"], [OLD, "v2\n"], [TASK, "t\n"]] as const) assert.deepEqual(r.saved(f), [v]);
    assert.equal(r.remove(), null);
    assert.equal(existsSync(r.wt) || existsSync(r.aside), false);
    assert.equal(savedRecords(r.root).records.length, 3);
  });
}

test("a file a program has open on Windows: the worktree stays whole", { skip: process.platform !== "win32" }, (t) => {
  const r = repo(t);
  r.put(NEW, "n\n");
  const fd = openSync(join(r.wt, "src", "a.ts"), "r");
  try { assert.match(r.remove()!, /has something in it open/); } finally { closeSync(fd); }
  assert.equal(r.text(NEW), "n\n");
  assert.equal(r.text("src/a.ts"), "export const a = 1;\n");
  assert.equal(r.remove(), null);
});

test("a copy that can't be written stops it before anything is deleted", (t) => {
  const r = repo(t);
  r.put(NEW, "n\n");
  writeFileSync(join(r.root, ".git", WORKTREE_RECORDS), "in the way");
  assert.match(r.remove()!, /could not be copied .*Nothing was deleted/);
  assert.equal(r.text(NEW), "n\n");
});

test("a damaged copy is named and not brought back", (t) => {
  const r = repo(t);
  r.put(NEW, "n\n");
  assert.equal(r.remove(), null);
  const dir = join(r.root, ".git", WORKTREE_RECORDS), file = join(dir, readdirSync(dir)[0]!);
  writeFileSync(file, readFileSync(file, "utf8").replace(/"data": "[^"]+"/, '"data": "eA=="'));
  assert.deepEqual(savedRecords(r.root), { records: [], unreadable: [file] });
});

test("in a bare repository with worktrees, a record comes back in another worktree", (t) => {
  const r = repo(t), bare = join(r.base, "bare.git"), one = join(r.base, "one"), two = join(r.base, "two");
  r.git(r.base, "clone", "-q", "--bare", r.root, bare);
  r.git(bare, "worktree", "add", "-q", one, "main");
  r.git(bare, "worktree", "add", "-q", two, "side");
  r.put(NEW, "n\n", one);
  removeWorktree(planRemoval(two, one));
  assert.equal(existsSync(one), false);
  assert.equal(restoreSaved(two, savedRecords(two).records[0]!), "written");
  assert.equal(r.text(NEW, two), "n\n");
  r.put(TASK, "t\n", two);
  removeWorktree(planRemoval(bare, two)); // and from the bare repository itself
  assert.equal(existsSync(two), false);
  assert.deepEqual(savedRecords(bare).records.map((x) => x.path).sort(), [NEW, NEW, TASK]);
});
