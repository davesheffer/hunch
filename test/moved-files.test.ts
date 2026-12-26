/** Records follow their files: a rename, a moved folder, in the commit itself and in other clones. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { BugSchema, type Constraint, type Decision } from "../src/core/types.js";
import { computeDrift } from "../src/core/drift.js";
import { hunchPaths } from "../src/core/paths.js";
import { follower, withEarlierNames } from "../src/core/repair.js";
import { renamesFor } from "../src/extractors/moves.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { mkConstraint, prov } from "./helpers.js";
import { hunchCliArgs } from "./cli-invocation.js";

const BODY = Array.from({ length: 12 }, (_, i) => `export const line${i} = ${i};\n`).join("");
const signed = (id: string, scope: string[], over: Partial<Constraint> = {}): Constraint =>
  mkConstraint({ id, statement: `Never jwt ${id}`, scope, severity: "blocking", match: "jwt", ...over });
const decision = (over: Partial<Decision> & { id: string }): Decision => ({
  title: "Sessions stay on the server", topic: null, status: "accepted", context: "", decision: "Sessions stay on the server", consequences: [], alternatives_rejected: [], rejected_tripwires: [],
  related_files: [], related_components: [], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2020-01-01T00:00:00.000Z", valid_to: null,
  retired: { symbols: [], deps: [] }, provenance: { ...prov(1), source: "human_confirmed" }, date: "2020-01-01T00:00:00.000Z", ...over,
} as unknown as Decision);

function project(t: TestContext, autoCommit: unknown = false) {
  const top = tempDir("hunch-moved-"), dir = join(top, "a");
  t.after(() => cleanupDir(top));
  mkdirSync(dir);
  const env = { ...isolatedCliEnv(), HUNCH_SYNTH_PROVIDER: "deterministic", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" };
  const at = (cwd: string) => ({
    dir: cwd,
    git: (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env, stdio: ["ignore", "pipe", "ignore"] }),
    put: (rel: string, text: string) => { mkdirSync(dirname(join(cwd, rel)), { recursive: true }); writeFileSync(join(cwd, rel), text); },
    inStore: <T,>(run: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(cwd)); try { return run(s); } finally { s.close(); } },
    hunch: (args: string[], more: Record<string, string> = {}, input = "") => spawnSync(process.execPath, hunchCliArgs(...args), { cwd, encoding: "utf8", env: { ...env, ...more }, input }),
  });
  const p = at(dir);
  p.git("init", "-q", "-b", "main");
  p.put(".gitignore", ".hunch-cache/\n.hunch/*.sqlite*\n.hunch/local.json\n");
  p.put(".hunch/config.json", JSON.stringify({ auto_commit: autoCommit, firmness: "strict" }) + "\n");
  p.put("src/session.js", BODY); p.put("src/checkout/total.js", BODY.replaceAll("line", "sum")); p.put("src/checkout/deep/tax.js", BODY.replaceAll("line", "tax"));
  p.inStore((s) => {
    s.json.put("constraints", signed("con_file000001", ["src/session.js"]));
    s.json.put("constraints", signed("con_folder0001", ["src/checkout", "src/checkout/**/*.js"]));
    s.json.put("decisions", decision({ id: "dec_file000001", related_files: ["src/session.js"] }));
    s.json.put("bugs", BugSchema.parse({ id: "bug_file000001", title: "Total lost its cents", root_cause: "It was rounded twice", affected_files: ["src/checkout/total.js"], provenance: { source: "human_confirmed", confidence: 1, evidence: [] } }));
  });
  p.git("add", "-A"); p.git("commit", "-qm", "one", "--no-verify");
  return { ...p, clone: () => { p.git("clone", "-q", dir, join(top, "b")); return at(join(top, "b")); } };
}

test("a folder follows only when all of it moved to one new place", () => {
  const moved = [{ before: "src/a/x.js", after: "lib/b/x.js" }, { before: "src/a/n/y.js", after: "lib/b/n/y.js" }];
  const follow = follower(moved, (from, to) => from === "src/a" && to === "lib/b");
  assert.deepEqual(["src/a", "src/a/", "src/a/**", "src/a/*.{js,ts}", "src/a/x.js", "src/**", "**/*.js", "src/ab/**"].map(follow), ["lib/b", "lib/b/", "lib/b/**", "lib/b/*.{js,ts}", "lib/b/x.js", null, null, null]);
  assert.equal(follower([...moved, { before: "src/a/z.js", after: "lib/c/z.js" }], () => true)("src/a/**"), null, "split over two folders");
  assert.equal(follower(moved)("src/a/**"), null, "something stayed behind, or the new place was there already");
  assert.equal(follower([{ before: "src/a/x.js", after: "x.js" }], () => true)("src/a/**"), null, "never widened to the whole project");
  assert.deepEqual(withEarlierNames(["src/a/**"], moved, () => true), ["src/a/**", "lib/b/x.js", "lib/b/n/y.js"]);
  assert.deepEqual(withEarlierNames(["src/a/**"], moved, () => false), ["src/a/**"], "one file that left a folder is out of its rule");
});

test("renaming a file or its folder and breaking its signed rule in one change fails the check, here and in CI", { timeout: 180_000 }, (t) => {
  const p = project(t);
  p.git("checkout", "-qb", "work");
  p.git("mv", "src/session.js", "src/auth.js"); p.git("mv", "src/checkout", "src/cart");
  appendFileSync(join(p.dir, "src/auth.js"), "import jwt from 'jwt';\n");
  appendFileSync(join(p.dir, "src/cart/total.js"), "import jwt from 'jwt';\n");
  p.git("add", "-A");
  const staged = p.hunch(["check", "--staged", "--strict"]);
  assert.equal(staged.status, 1, staged.stdout + staged.stderr);
  assert.match(staged.stdout, /con_file000001/); assert.match(staged.stdout, /con_folder0001/);
  p.git("commit", "-qm", "two", "--no-verify");
  assert.equal(p.clone().hunch(["check", "--base", "origin/main", "--strict"]).status, 1);
});

test("a rename that breaks nothing passes, also when the rule was broken before and is corrected in the same change", { timeout: 180_000 }, (t) => {
  const p = project(t);
  appendFileSync(join(p.dir, "src/session.js"), "import jwt from 'jwt';\n");
  p.git("commit", "-qam", "it was there before", "--no-verify");
  p.git("checkout", "-qb", "work");
  p.git("mv", "src/session.js", "src/auth.js"); p.git("mv", "src/checkout", "src/cart");
  p.inStore((s) => {
    s.json.put("constraints", signed("con_file000001", ["src/auth.js"]));
    s.json.put("constraints", signed("con_folder0001", ["src/cart", "src/cart/**/*.js"]));
  });
  p.git("add", "-A"); p.git("commit", "-qm", "two", "--no-verify");
  const r = p.hunch(["check", "--base", "main", "--strict"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /cover fewer files/);
});

test("the check of a rejected approach follows the rename too", { timeout: 120_000 }, (t) => {
  const p = project(t);
  p.inStore((s) => s.json.put("decisions", decision({ id: "dec_veto000001", related_files: ["src/session.js"], alternatives_rejected: ["jsonwebtoken"], rejected_tripwires: [{ alternative: "jsonwebtoken", scope: ["src/session.js"], forbids: { deps: ["jsonwebtoken"], symbols: [], patterns: [] }, provenance: { ...prov(1), source: "human_confirmed" } }] as never })));
  p.git("add", "-A"); p.git("commit", "-qm", "veto", "--no-verify");
  p.git("mv", "src/session.js", "src/auth.js");
  appendFileSync(join(p.dir, "src/auth.js"), "import jwt from 'jsonwebtoken';\n");
  p.git("add", "-A");
  const r = p.hunch(["veto", "--staged", "--strict"]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
});

test("the commit that renames carries the corrected records, so every clone has them", { timeout: 180_000 }, (t) => {
  const p = project(t, "next-commit");
  p.git("mv", "src/session.js", "src/auth.js"); p.git("mv", "src/checkout", "src/cart");
  const r = p.hunch(["check", "--staged"], { HUNCH_WITH_HELD: "1" });
  assert.equal(r.status, 0, r.stderr);
  p.git("commit", "-qm", "two", "--no-verify");
  assert.equal(p.git("status", "--short"), "");
  p.clone().inStore((s) => {
    assert.deepEqual(s.json.get("constraints", "con_file000001")!.scope, ["src/auth.js"]);
    assert.deepEqual(s.json.get("constraints", "con_folder0001")!.scope, ["src/cart", "src/cart/**/*.js"]);
    assert.deepEqual(s.json.get("decisions", "dec_file000001")!.related_files, ["src/auth.js"]);
    assert.deepEqual(s.json.get("bugs", "bug_file000001")!.affected_files, ["src/cart/total.js"]);
    assert.match(s.json.get("constraints", "con_file000001")!.provenance.source, /human_confirmed/);
  });
});

test("a teammate's rename without Hunch is followed after the pull", { timeout: 180_000 }, (t) => {
  const p = project(t, "next-commit"), b = p.clone();
  p.git("mv", "src/session.js", "src/auth.js"); p.git("mv", "src/checkout", "src/cart"); p.git("commit", "-qm", "two", "--no-verify");
  b.git("pull", "-q");
  const r = b.hunch(["repair-provenance", "--from-hook", "--quiet"]);
  assert.equal(r.status, 0, r.stderr);
  b.inStore((s) => {
    assert.deepEqual(s.json.get("constraints", "con_file000001")!.scope, ["src/auth.js"]);
    assert.deepEqual(s.json.get("constraints", "con_folder0001")!.scope, ["src/cart", "src/cart/**/*.js"]);
    assert.deepEqual(s.json.get("bugs", "bug_file000001")!.affected_files, ["src/cart/total.js"]);
  });
});

test("drift names a rule that lost all its files, not one made for files to come", (t) => {
  const p = project(t);
  p.inStore((s) => s.json.put("constraints", signed("con_future0001", ["migrations/**"])));
  const lost = () => p.inStore((s) => computeDrift(s, p.dir).findings.filter((f) => f.kind === "rule-covers-nothing").map((f) => f.id));
  assert.deepEqual(lost(), []);
  p.git("mv", "src/checkout/total.js", "src/total.js"); p.git("rm", "-q", "src/checkout/deep/tax.js"); p.git("commit", "-qm", "split", "--no-verify");
  assert.deepEqual(lost(), ["con_folder0001"]);
});

test("while a rename is not committed, an edit of the new file gets every kind of record of the old one", { timeout: 180_000 }, (t) => {
  const p = project(t);
  const edit = (file: string, text = "export const more = 1;", session = file) => p.hunch(["hook", "--provider", "claude"], {}, JSON.stringify({ hook_event_name: "PreToolUse", session_id: `${basename(dirname(p.dir))}-${session}`, cwd: p.dir, tool_name: "Edit", tool_input: { file_path: join(p.dir, file), old_string: "export const line0 = 0;", new_string: text } })).stdout;
  assert.deepEqual(p.inStore((s) => renamesFor(s, p.dir, ["src/session.js"])), [], "nothing is gone, so Git isn't asked");
  p.git("mv", "src/session.js", "src/auth.js");
  renameSync(join(p.dir, "src/checkout"), join(p.dir, "src/cart")); // without telling Git
  const auth = edit("src/auth.js");
  assert.match(auth, /con_file000001|Never jwt con_file000001/); assert.match(auth, /Sessions stay on the server/);
  const cart = edit("src/cart/total.js");
  assert.match(cart, /Never jwt con_folder0001/); assert.match(cart, /Total lost its cents|rounded twice/);
  assert.match(edit("src/auth.js", "import jwt from 'jwt';", "deny"), /"permissionDecision":"deny"/);
  p.inStore((s) => assert.deepEqual(s.json.get("constraints", "con_file000001")!.scope, ["src/session.js"], "reading changes no record"));
  assert.equal(JSON.parse(readFileSync(join(p.dir, ".hunch-cache/renames.json"), "utf8")).work.length, 1);
});
