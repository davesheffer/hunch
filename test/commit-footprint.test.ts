import { sharedPersonEnv, cleanupDir, isolatedCliEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
Object.assign(process.env, sharedPersonEnv());
/** What an ordinary commit or edit costs: git calls, rewritten files, and text put in front of
 *  the agent. Each test pins one thing that used to grow with the size of the graph. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkConstraint } from "./helpers.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { ConstitutionService } from "../src/constitution/service.js";
import { refreshExistingGrounding } from "../src/integrations/providers.js";
import { updateClaudeMd } from "../src/integrations/claudemd.js";
import { buildDeliveryEnvelope } from "../src/core/delivery.js";
import { signedRuleNote } from "../src/core/hookpolicy.js";
import { commitAndPushHunch, copiedWorktreeOwner } from "../src/extractors/git.js";
import type { Constraint } from "../src/core/types.js";

const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
const git = (root: string, ...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8" }).trim();
const signed = (id: string, over: Partial<Constraint> = {}): Constraint => mkConstraint({
  id, severity: "blocking", scope: ["src/a.ts"], statement: `rule ${id}`, valid_from: "2026-01-01T00:00:00.000Z",
  provenance: { source: "human_confirmed", confidence: 0.95, evidence: [], last_verified: "2026-01-01T00:00:00.000Z" }, ...over,
} as Partial<Constraint>);

function repo(t: TestContext, rules: Constraint[]): { root: string; store: HunchStore } {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "hunch-footprint-")));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  git(root, "init", "-q", "-b", "main");
  const store = new HunchStore(hunchPaths(root));
  t.after(() => { store.close(); cleanupDir(root); });
  store.json.ensureDirs();
  for (const r of rules) store.json.put("constraints", r);
  store.reindex();
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return { root, store };
}

test("two machines with different remotes don't rewrite each other's evidence", (t) => {
  const { root, store } = repo(t, [signed("con_a1")]);
  git(root, "remote", "add", "origin", "https://github.com/acme/app.git");
  new ConstitutionService(store, root).upgradeCorrections();
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "evidence");
  git(root, "remote", "set-url", "origin", "https://mirror.example.com/acme/app");
  new ConstitutionService(store, root).upgradeCorrections();
  assert.equal(git(root, "status", "--porcelain"), "");
  // A real change still lands.
  store.json.put("constraints", signed("con_a1", { statement: "another rule" }));
  new ConstitutionService(store, root).upgradeCorrections();
  assert.match(git(root, "status", "--porcelain", "-uall"), /\.hunch\/evidence\//);
});

test("a commit leaves the working tree alone when no rule could use a fresh index", (t) => {
  const { root } = repo(t, [signed("con_a1")]);
  writeFileSync(join(root, "src", "a.ts"), "export const a = 2;\nexport function b() { return a; }\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "chore: tweak");
  const r = spawnSync(process.execPath, hunchCliArgs("sync", "--from-hook", "--no-commit"), { cwd: root, env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(git(root, "status", "--porcelain", "-uall"), /evidence|symbols|edges|\.md/);
});

test("one more record doesn't rewrite the agent docs; a new rule or an exact refresh does", (t) => {
  const { root, store } = repo(t, Array.from({ length: 30 }, (_, i) => signed(`con_x${i}`)));
  updateClaudeMd(root, store);
  const doc = (): string => readFileSync(join(root, "CLAUDE.md"), "utf8");
  const before = doc();
  store.json.put("constraints", signed("con_z1", { severity: "advisory" } as Partial<Constraint>));
  assert.deepEqual(refreshExistingGrounding(root, store), []);
  assert.equal(doc(), before);
  assert.deepEqual(refreshExistingGrounding(root, store, { exact: true }), ["CLAUDE.md"]);
  assert.match(doc(), /31 constraints/);
  store.json.put("constraints", signed("con_x0", { statement: "reworded" }));
  assert.deepEqual(refreshExistingGrounding(root, store), ["CLAUDE.md"], "a changed rule is written at once");
});

test("a strict check asks git only about records it reports on", (t) => {
  const { store } = repo(t, [signed("con_a1"), signed("con_other", { scope: ["src/other.ts"] })]);
  const asked: string[] = [];
  const report = store.buildCheckReport(["src/a.ts"], "", { strict: true, lastChange: (f) => { asked.push(f); return "2026-06-01T00:00:00.000Z"; } });
  assert.deepEqual([...new Set(asked)], ["src/a.ts", ".hunch/constraints/con_a1.json"]); // the file, and whether the rule came along with it
  assert.equal(report.direct.length, 1);
});

test("the agent reads each signed rule once, in full", (t) => {
  const long = `Never do this. ${"The reason matters and must not be cut off. ".repeat(12)}End.`;
  const { root, store } = repo(t, [signed("con_a1", { statement: long })]);
  const { text } = buildDeliveryEnvelope(store.assembleContext("src/a.ts"), { root });
  assert.ok(text.includes(long), "a blocking rule is never clipped");
  const note = signedRuleNote(store, "src/a.ts", text);
  assert.match(note, /con_a1, in full below/);
  assert.ok(!note.includes("Never do this"), "and not said twice");
  assert.ok(signedRuleNote(store, "src/a.ts").includes(long), "said by the note when nothing else shows it");
});

test("a copied worktree folder never commits onto the original's branch; a real worktree still commits", (t) => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "hunch-copied-wt-")));
  t.after(() => cleanupDir(base));
  const main = join(base, "main");
  mkdirSync(main);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" }).trim();
  git(main, "init", "-q", "-b", "main");
  git(main, "commit", "-q", "--allow-empty", "-m", "init");
  const real = join(base, "real");
  git(main, "worktree", "add", "-q", "-b", "feature", real);
  const copy = join(base, "copy");
  cpSync(real, copy, { recursive: true });
  const write = (root: string) => {
    mkdirSync(join(root, ".hunch", "decisions"), { recursive: true });
    writeFileSync(join(root, ".hunch", "decisions", "dec_x.json"), "{}\n");
    return commitAndPushHunch(join(root, ".hunch"), "hunch: test", { push: false } as never);
  };
  const head = git(real, "rev-parse", "HEAD");
  assert.equal(copiedWorktreeOwner(copy), real);
  assert.equal(write(copy), null);
  assert.equal(git(real, "rev-parse", "HEAD"), head, "the original's branch did not move");
  assert.equal(copiedWorktreeOwner(real), "");
  assert.equal(write(real), "committed");
});
