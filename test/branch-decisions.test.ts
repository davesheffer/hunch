/** What was decided on a branch is told as that until it is merged; amended, reverted and
 *  squash-merged work leaves one current record and no question. Real repositories. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { currentForTopic } from "../src/core/topics.js";
import { repairDecisionCommit } from "../src/core/commitrepair.js";
import { settleLandings, unmergedTag } from "../src/extractors/landing.js";
import { syncCommit, type SyncResult } from "../src/synthesis/synthesize.js";
import { learnRewrites } from "../src/extractors/rewrites.js";
import { readPendingRepairs } from "../src/core/repairqueue.js";
import type { Decision } from "../src/core/types.js";

const env: NodeJS.ProcessEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
delete env.HUNCH_SYNC;

function repo(t: { after: (f: () => void) => void }) {
  const root = tempDir("hunch-branch-dec-");
  t.after(() => cleanupDir(root));
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(root, ".hunch"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/local.json\n.hunch/*.sqlite*\n.hunch/pending*\n");
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ auto_commit: "next-commit" }));
  git("add", "-A");
  git("commit", "-qm", "init");
  const open = <T>(use: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(root)); try { s.json.ensureDirs(); return use(s); } finally { s.close(); } };
  const commit = (name: string, message = `feat: add ${name}`): string => {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", `${name}.ts`), `export const ${name} = () => "${message}";\n`);
    git("add", "src");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const capture = async (sha: string, branch: string): Promise<SyncResult> => {
    const s = new HunchStore(hunchPaths(root));
    try { s.json.ensureDirs(); settleLandings(s, root, { sha, branch }); return await syncCommit(s, root, sha, { localOnly: true, from: { branch } }); } finally { s.close(); }
  };
  /** A decision saved in talk on the checked-out branch. */
  const said = (id: string, topic: string, over: Partial<Decision> = {}): Decision => open((s) => s.json.put("decisions", {
    id, title: `${id} title`, topic, status: "accepted", context: "c", decision: "d", consequences: [], alternatives_rejected: [], rejected_tripwires: [], premises: [],
    related_components: [], related_files: ["src/pay.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null,
    retired: { symbols: [], deps: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: ["src/pay.ts", ...unmergedTag(root, git("branch", "--show-current"))] }, date: "2026-01-01T00:00:00.000Z", ...over,
  } as Decision));
  const told = (id?: string): Decision[] => open((s) => s.told().filter((d) => !id || d.id === id));
  return { root, git, open, commit, capture, said, told };
}

test("a decision made on a branch is current there, and only named as that branch's elsewhere", async (t) => {
  const r = repo(t);
  r.said("dec_main", "queue");
  r.git("checkout", "-qb", "exp");
  r.said("dec_exp", "money");
  r.open((s) => s.supersede("dec_main", { ...s.json.get("decisions", "dec_exp")! }));
  assert.equal(currentForTopic(r.told(), "money")?.id, "dec_exp", "told in full on its own branch");
  assert.equal(r.told("dec_main")[0]!.status, "superseded");
  const sha = r.commit("pay");
  await r.capture(sha, "exp");
  r.git("checkout", "-q", "main");
  assert.equal(currentForTopic(r.told(), "money"), null);
  assert.match(r.told("dec_exp")[0]!.title, /^\(on branch exp, not merged yet\) /);
  assert.equal(currentForTopic(r.told(), "queue")?.id, "dec_main", "what it replaces still holds here");
  assert.equal(r.open((s) => s.recs("decisions").find((d) => d.id === "dec_exp")!.status), "accepted", "the record itself says what was decided");
  const why = spawnSync(process.execPath, hunchCliArgs("why", "src/pay.ts"), { cwd: r.root, env, encoding: "utf8" });
  assert.match(why.stdout, /\[proposed\] \(on branch exp, not merged yet\) dec_exp title/);
  r.git("merge", "-q", "--no-ff", "--no-edit", "exp");
  assert.equal(currentForTopic(r.told(), "money")?.id, "dec_exp", "merged: it is the team's");
  assert.equal(r.told("dec_main")[0]!.status, "superseded");
});

test("a decision made on the default branch, and an older record without a branch, are told as always", (t) => {
  const r = repo(t);
  r.said("dec_a", "a");
  r.git("checkout", "-qb", "other");
  r.said("dec_old", "b", { provenance: { source: "agent_recorded", confidence: 0.75, evidence: ["branch:gone"] } });
  r.git("checkout", "-q", "main");
  assert.deepEqual(r.told().map((d) => [d.id, d.status, d.title]), [["dec_a", "accepted", "dec_a title"], ["dec_old", "accepted", "dec_old title"]]);
});

test("a branch deleted without a merge goes quiet, and its decision can still be found", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "exp");
  r.said("dec_exp", "money");
  await r.capture(r.commit("pay"), "exp");
  r.git("checkout", "-q", "main");
  r.git("branch", "-qD", "exp");
  await r.capture(r.commit("other"), "main");
  const [d] = r.told("dec_exp");
  assert.equal(d!.status, "rejected");
  assert.match(d!.title, /^\(from branch exp, never merged\) /);
});

test("a reverted commit's decision isn't current, until the revert is reverted", async (t) => {
  const r = repo(t);
  const added = await r.capture(r.commit("kafka"), "main");
  r.git("revert", "--no-edit", "HEAD");
  const undone = await r.capture(r.git("rev-parse", "HEAD"), "main");
  assert.equal(undone.status, "written");
  assert.equal(r.told(added.decision!.id)[0]!.status, "superseded");
  r.git("revert", "--no-edit", "HEAD");
  await r.capture(r.git("rev-parse", "HEAD"), "main");
  assert.equal(r.told(added.decision!.id)[0]!.status, "proposed");
  assert.equal(r.told(undone.decision!.id)[0]!.status, "superseded");
});

for (const how of ["rebased", "amended"] as const) test(`a decision saved in talk follows its ${how} branch into main`, async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  r.said("dec_talk", "money");
  await r.capture(r.commit("pay"), "feature");
  if (how === "rebased") {
    r.git("checkout", "-q", "main");
    r.commit("other");
    r.git("checkout", "-q", "feature");
    r.git("rebase", "-q", "main");
  } else r.git("commit", "-q", "--amend", "-m", "feat: pay, reworded");
  learnRewrites(r.root);
  await r.capture(r.git("rev-parse", "HEAD"), "feature");
  r.git("checkout", "-q", "main");
  assert.match(r.told("dec_talk")[0]!.title, /not merged yet/);
  r.git("merge", "-q", "--no-ff", "--no-edit", "feature");
  r.git("branch", "-qd", "feature");
  assert.equal(currentForTopic(r.told(), "money")?.id, "dec_talk");
});

test("a decision saved after the last commit of a branch that main was moved up to is the team's", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  r.said("dec_early", "early");
  r.open((s) => settleLandings(s, r.root));
  assert.match(r.open((s) => s.json.get("decisions", "dec_early")!.provenance.evidence.join()), /unmerged:feature/, "a branch without a commit has nothing merged");
  await r.capture(r.commit("pay"), "feature");
  r.said("dec_late", "money");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--ff-only", "feature");
  r.git("branch", "-qd", "feature");
  r.open((s) => settleLandings(s, r.root));
  assert.equal(currentForTopic(r.told(), "money")?.id, "dec_late");
  assert.equal(currentForTopic(r.told(), "early")?.id, "dec_early");
});

test("work done in a worktree that is gone is still found in its squash merge", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  await r.capture(r.commit("pay"), "feature");
  await r.capture(r.commit("mail"), "feature");
  r.said("dec_talk", "money");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: pay and mail (#1)");
  r.git("branch", "-qD", "feature");
  // The commits were made in another worktree, whose log went with it.
  rmSync(join(r.root, ".git", "logs", "HEAD"));
  r.open((s) => settleLandings(s, r.root));
  assert.deepEqual(r.told().map((d) => d.status), ["proposed", "proposed", "accepted"]);
  assert.equal(currentForTopic(r.told(), "money")?.id, "dec_talk");
});

test("a teammate who moves the record of the commit leaves the way to the rest of the branch", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  const work = r.commit("pay");
  const drafted = (await r.capture(work, "feature")).decision!;
  r.said("dec_talk", "money");
  r.git("checkout", "-q", "main");
  r.commit("other");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: pay (#1)");
  r.git("branch", "-qD", "feature");
  rmSync(join(r.root, ".git", "logs", "HEAD"));
  const to = r.git("rev-parse", "--short", "HEAD");
  r.open((s) => {
    const d = s.recs("decisions").find((x) => x.id === drafted.id)!;
    s.putWhereItLives("decisions", repairDecisionCommit(d, { rewrites: [{ id: d.id, from: d.commit!, to, how: "patch-id" } as never], records: [d.id] }));
    settleLandings(s, r.root);
  });
  assert.deepEqual(r.told().map((d) => d.status), ["proposed", "accepted"]);
});

test("a revert made elsewhere and pulled counts, also of a merge or a pull request", async (t) => {
  const r = repo(t);
  const status = (id: string): string => r.told(id)[0]!.status;
  const direct = (await r.capture(r.commit("kafka"), "main")).decision!.id;
  const squashed = (await r.capture(r.commit("redis", "feat: add redis (#12)"), "main")).decision!.id;
  r.git("checkout", "-qb", "feature");
  const merged = (await r.capture(r.commit("queue"), "feature")).decision!.id;
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--no-ff", "--no-edit", "feature");
  assert.deepEqual([direct, squashed, merged].map(status), ["proposed", "proposed", "proposed"]);
  r.git("revert", "--no-edit", "-m", "1", "HEAD");
  r.git("commit", "-q", "--allow-empty", "-m", "Revert \"feat: add redis\" (#13)\n\nReverts acme/app#12");
  assert.deepEqual([direct, squashed, merged].map(status), ["proposed", "superseded", "superseded"]);
  assert.match(r.told(merged)[0]!.title, /^\(its commit was reverted\) /);
  r.git("revert", "--no-edit", "HEAD~1");
  assert.equal(status(merged), "proposed", "the revert was undone");
  r.git("checkout", "-q", "HEAD~2");
  assert.equal(status(squashed), "proposed", "not reverted at this commit");
});

test("an amended commit leaves one current decision", async (t) => {
  const r = repo(t);
  const first = await r.capture(r.commit("pay", "feat: first version"), "main");
  r.said("dec_linked", "money", { commit: first.decision!.commit });
  r.git("commit", "-q", "--amend", "-m", "feat: middle version");
  r.git("commit", "-q", "--amend", "-m", "feat: final version");
  const sha = r.git("rev-parse", "HEAD");
  const last = await r.capture(sha, "main");
  assert.deepEqual(r.told().filter((d) => d.status !== "superseded").map((d) => d.id).sort(), [last.decision!.id, "dec_linked"].sort());
  assert.ok(sha.startsWith(r.told("dec_linked")[0]!.commit!), "a decision linked to the old commit follows it");
});

test("an amend after a push replaces the pushed decision too, unless another branch kept that commit", async (t) => {
  const r = repo(t);
  r.git("update-ref", "refs/remotes/origin/main", r.git("rev-parse", "HEAD"));
  r.git("checkout", "-qb", "feature");
  const first = await r.capture(r.commit("pay"), "feature");
  r.git("update-ref", "refs/remotes/origin/feature", "HEAD"); // pushed
  r.git("commit", "-q", "--amend", "-m", "feat: pay, reworded");
  const second = await r.capture(r.git("rev-parse", "HEAD"), "feature");
  assert.deepEqual([first, second].map((c) => r.told(c.decision!.id)[0]!.status), ["superseded", "proposed"]);
  r.git("branch", "kept"); // somebody goes on from here
  r.git("commit", "-q", "--amend", "-m", "feat: pay, once more");
  await r.capture(r.git("rev-parse", "HEAD"), "feature");
  assert.equal(r.told(second.decision!.id)[0]!.provenance.evidence.some((e) => e.startsWith("amends:")), true);
  assert.notEqual(r.told(second.decision!.id)[0]!.status, "superseded");
});

test("a squash-merged branch keeps its decisions, adds none, and asks nobody", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  const one = await r.capture(r.commit("one"), "feature"), two = await r.capture(r.commit("two"), "feature");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: one and two (#1)");
  r.git("branch", "-qD", "feature");
  const sha = r.git("rev-parse", "HEAD");
  const hook = spawnSync(process.execPath, hunchCliArgs("sync", "--from-hook", "--commit"), { cwd: r.root, env: { ...env, HUNCH_COMMIT: sha, HUNCH_COMMIT_BRANCH: "main" }, encoding: "utf8" });
  assert.match(hook.stdout, /this commit is branch feature, squashed/);
  const all = r.told();
  assert.deepEqual(all.map((d) => d.id).sort(), [one.decision!.id, two.decision!.id].sort());
  for (const d of all) { assert.equal(d.status, "proposed"); assert.ok(sha.startsWith(d.commit!)); }
  const merge = spawnSync(process.execPath, hunchCliArgs("repair-provenance", "--from-hook", "--quiet", "--range", "HEAD~1..HEAD"), { cwd: r.root, env, encoding: "utf8" });
  assert.equal(merge.status, 0, merge.stderr);
  assert.deepEqual(readPendingRepairs(r.root), []);
});

for (const carried of [false, true]) test(`a squash another hook settled first is still recorded once (records ${carried ? "in the branch" : "not committed"})`, async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  const one = await r.capture(r.commit("one"), "feature");
  if (carried) { r.git("add", ".hunch/decisions"); r.commit("two"); }
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: one and two (#1)");
  const sha = r.git("rev-parse", "HEAD");
  // git runs the post-merge hook for `merge --squash`; in the background it can finish after the commit.
  r.open((s) => settleLandings(s, r.root));
  const hook = spawnSync(process.execPath, hunchCliArgs("sync", "--from-hook", "--commit"), { cwd: r.root, env: { ...env, HUNCH_COMMIT: sha, HUNCH_COMMIT_BRANCH: "main" }, encoding: "utf8" });
  assert.match(hook.stdout, /this commit is branch feature, squashed/);
  assert.ok(r.told().every((d) => d.title !== "feat: one and two (#1)"), one.decision!.id);
});

test("a commit that a pull --rebase gave a new id keeps its one record", async (t) => {
  const r = repo(t);
  const first = await r.capture(r.commit("pay"), "main");
  // What a teammate pushed meanwhile, and the local commit on top of it.
  r.git("checkout", "-q", "--detach", "HEAD~1");
  r.commit("other");
  const theirs = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "main");
  r.git("rebase", "-q", theirs);
  const sha = r.git("rev-parse", "HEAD");
  const again = await r.capture(sha, "main");
  assert.equal(again.decision!.id, first.decision!.id);
  assert.deepEqual(r.told().map((d) => d.status), ["proposed"]);
  assert.ok(sha.startsWith(r.told()[0]!.commit!), "and it names the commit that exists");
  // The same change made again on top of its own revert is new history, not a rebase.
  r.git("revert", "--no-edit", "HEAD");
  r.git("revert", "--no-edit", "HEAD");
  assert.notEqual((await r.capture(r.git("rev-parse", "HEAD"), "main")).decision!.id, first.decision!.id);
});

for (const late of ["the author's record", "the merger's draft"]) test(`a squash merged without the author's records ends with one record (${late} arrives last)`, async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  const own = (await r.capture(r.commit("one"), "feature")).decision!;
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: one, squashed (#1)");
  const file = (id: string): string => join(r.root, ".hunch", "decisions", `${id}.json`);
  const authors = readFileSync(file(own.id), "utf8");
  r.open((s) => s.deleteWhereItLives("decisions", own.id));
  const draft = (await r.capture(r.git("rev-parse", "HEAD"), "main")).decision!;
  assert.notEqual(draft.id, own.id);
  const drafts = readFileSync(file(draft.id), "utf8");
  if (late === "the merger's draft") { r.open((s) => s.deleteWhereItLives("decisions", draft.id)); writeFileSync(file(own.id), authors); r.open((s) => settleLandings(s, r.root)); writeFileSync(file(draft.id), drafts); }
  else writeFileSync(file(own.id), authors);
  r.open((s) => settleLandings(s, r.root));
  const byId = new Map(r.told().map((d) => [d.id, d]));
  assert.equal(byId.get(own.id)!.status, "proposed");
  assert.equal(byId.get(draft.id)!.status, "superseded");
  assert.equal(byId.get(draft.id)!.superseded_by, own.id);
});

test("a decision whose record came in with the squash is settled, not asked about", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  const one = await r.capture(r.commit("one"), "feature");
  r.git("add", ".hunch/decisions"); // what the pre-commit hook does
  r.commit("two");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: one and two (#1)");
  r.git("branch", "-qD", "feature");
  const run = spawnSync(process.execPath, hunchCliArgs("repair-provenance", "--from-hook", "--quiet", "--range", "HEAD~1..HEAD"), { cwd: r.root, env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(readPendingRepairs(r.root), []);
  assert.equal(r.told(one.decision!.id)[0]!.status, "proposed");
  assert.equal(r.git("status", "--porcelain", "--untracked-files=no"), "", "a committed record is not touched");
});

test("a match by file names alone is not proposed, and is said to be unsure", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  const d = await r.capture(r.commit("one"), "feature");
  r.git("checkout", "-q", "main");
  r.commit("one", "feat: something else in the same file");
  r.git("branch", "-qD", "feature");
  spawnSync(process.execPath, hunchCliArgs("repair-provenance", "--from-hook", "--quiet", "--range", "HEAD~1..HEAD"), { cwd: r.root, env, encoding: "utf8" });
  assert.deepEqual(readPendingRepairs(r.root), []);
  const look = spawnSync(process.execPath, hunchCliArgs("repair-provenance", "--range", "HEAD~1..HEAD"), { cwd: r.root, env, encoding: "utf8" });
  assert.match(look.stdout, new RegExp(`Not sure about ${d.decision!.id} .*no commit here carries most of its change`));
  assert.equal(r.open((s) => s.recs("decisions")[0]!.commit), d.decision!.commit, "nothing written");
});

test("the commit that adds Hunch is no decision", async (t) => {
  const r = repo(t);
  r.git("rm", "-q", "--cached", ".hunch/config.json");
  r.git("commit", "-qm", "before");
  writeFileSync(join(r.root, "CLAUDE.md"), "# Notes from Hunch\n");
  writeFileSync(join(r.root, ".mcp.json"), "{}\n");
  r.git("add", "CLAUDE.md", ".mcp.json", ".hunch/config.json");
  r.git("commit", "-qm", "chore: add hunch");
  assert.match((await r.capture(r.git("rev-parse", "HEAD"), "main")).reason ?? "", /only sets Hunch up/);
  assert.equal(existsSync(join(r.root, ".hunch", "decisions")) && r.told().length > 0, false);
  assert.ok(readFileSync(join(r.root, "CLAUDE.md"), "utf8"));
});

for (const how of ["merge", "squash"] as const) test(`a decision saved in talk goes when its ${how} is reverted, and comes back with it`, async (t) => {
  const r = repo(t);
  r.said("dec_before", "money");
  r.git("checkout", "-qb", "feature");
  r.said("dec_pay", "money");
  r.open((s) => s.supersede("dec_before", { ...s.json.get("decisions", "dec_pay")! }));
  r.said("dec_other", "mail", { related_files: ["src/mail.ts"] });
  await r.capture(r.commit("pay"), "feature");
  await r.capture(r.commit("mail"), "feature");
  r.said("dec_last", "late");
  r.git("checkout", "-q", "main");
  if (how === "merge") r.git("merge", "-q", "--no-ff", "--no-edit", "feature");
  else { r.git("merge", "-q", "--squash", "feature"); r.git("commit", "-qm", "feat: pay (#1)"); }
  r.git("branch", "-qD", "feature");
  r.open((s) => settleLandings(s, r.root));
  const status = (id: string): string => r.told(id)[0]!.status;
  assert.deepEqual(["dec_before", "dec_pay", "dec_other", "dec_last"].map(status), ["superseded", "accepted", "accepted", "accepted"]);
  r.git("revert", "--no-edit", ...(how === "merge" ? ["-m", "1"] : []), "HEAD");
  assert.deepEqual(["dec_before", "dec_pay", "dec_other", "dec_last"].map(status), ["accepted", "superseded", "superseded", "superseded"], "what it had replaced holds again");
  assert.match(r.told("dec_pay")[0]!.title, /^\(the work it was decided for was reverted\) /);
  r.git("revert", "--no-edit", "HEAD");
  assert.deepEqual(["dec_before", "dec_pay", "dec_other", "dec_last"].map(status), ["superseded", "accepted", "accepted", "accepted"], "the revert was undone");
});

test("undoing another part of the work leaves the decision, and an unclear case says so", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  r.said("dec_pay", "money");
  r.said("dec_docs", "docs", { related_files: ["docs/plan.md"] });
  r.said("dec_none", "none", { related_files: [] });
  await r.capture(r.commit("pay"), "feature");
  await r.capture(r.commit("mail"), "feature");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--squash", "feature");
  r.git("commit", "-qm", "feat: pay and mail (#1)");
  r.open((s) => settleLandings(s, r.root));
  const sha = r.git("rev-parse", "HEAD");
  // Only the mail half goes.
  r.git("rm", "-q", "src/mail.ts");
  r.git("commit", "-qm", `Revert "mail"\n\nThis reverts commit ${sha}.`);
  assert.deepEqual([r.told("dec_pay")[0]!.status, r.told("dec_pay")[0]!.title], ["accepted", "dec_pay title"]);
  for (const id of ["dec_docs", "dec_none"]) {
    assert.equal(r.told(id)[0]!.status, "accepted");
    assert.match(r.told(id)[0]!.title, /^\(work done along with it was reverted: check that it still holds\) /);
  }
});

test("one commit of a merged branch undone leaves the branch's other decisions", async (t) => {
  const r = repo(t);
  r.git("checkout", "-qb", "feature");
  r.said("dec_pay", "money");
  await r.capture(r.commit("pay"), "feature");
  const mail = r.commit("mail");
  await r.capture(mail, "feature");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--no-ff", "--no-edit", "feature");
  r.git("revert", "--no-edit", mail);
  assert.equal(r.told("dec_pay")[0]!.title, "dec_pay title");
  r.git("revert", "--no-edit", "HEAD~1^2~1");
  assert.equal(r.told("dec_pay")[0]!.status, "superseded");
});
