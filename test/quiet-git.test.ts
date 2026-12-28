import { sharedPersonEnv, cleanupDir, isolatedCliEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
Object.assign(process.env, sharedPersonEnv());
/**
 * Hunch staying out of a repository's git history: deployment-branch holds, the local
 * (gitignored) code graph (#740), and `hunch quiet`. Real temp repos, never this checkout.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { mkConstraint } from "./helpers.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { flushCapture, publicCommitHold } from "../src/integrations/sync.js";
import { isDeployBranch } from "../src/extractors/git.js";
import { ensureGitignore, graphIgnore } from "../src/integrations/gitignore.js";
import { mergeHunchJson } from "../src/store/merge.js";

const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
delete env.HUNCH_SYNC;
const git = (root: string, ...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8" }).trim();
const hunch = (root: string, ...args: string[]): { status: number | null; out: string } => {
  const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

function repo(t: TestContext): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-quiet-")));
  t.after(() => cleanupDir(root));
  git(root, "init", "-q", "-b", "main");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.ts"), "export function a() { return 1; }\n");
  writeFileSync(join(root, "src", "b.ts"), 'import { a } from "./a.js";\nexport function b() { return a(); }\n');
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

/** A repository as an older release left it: graph committed, no auto_commit setting. */
function legacyRepo(t: TestContext): string {
  const root = repo(t);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), '{ "firmness": "advisory", "future_key": 1 }\n');
  writeFileSync(join(root, ".gitignore"), ".hunch/*.sqlite*\n.hunch-cache/\n.hunch/local.json\n");
  const r = hunch(root, "index", "--no-auto-commit");
  assert.equal(r.status, 0, r.out);
  // Today's index keeps a new graph out of git; undo that, as an older release never did it.
  writeFileSync(join(root, ".hunch", "config.json"), '{ "firmness": "advisory", "future_key": 1 }\n');
  const withoutGraph = (path: string): void => writeFileSync(path, readFileSync(path, "utf8").split("\n").filter((line) => !/^\.hunch\/(symbols|edges)\/$/.test(line) && !/hunch local index/.test(line)).join("\n"));
  withoutGraph(join(root, ".gitignore"));
  withoutGraph(join(root, ".git", "info", "exclude"));
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "hunch: refresh index and correction reviews");
  assert.ok(git(root, "ls-files", ".hunch/symbols", ".hunch/edges").includes("index.json"));
  return root;
}
const config = (root: string): Record<string, unknown> => JSON.parse(readFileSync(join(root, ".hunch", "config.json"), "utf8"));

test("isDeployBranch: environment and release branches, not ordinary work", () => {
  for (const b of ["main", "master", "staging", "Stage", "production", "prod", "release/2026.12.4", "releases/1", "hotfix/x"]) assert.ok(isDeployBranch(b), b);
  for (const b of ["develop", "feat/staging", "fix/production-bug", "release-notes", "staging-tests", "docs/release/x"]) assert.ok(!isDeployBranch(b), b);
});

test("the default policy never commits a capture on a deployment branch or a detached HEAD", t => {
  const root = repo(t);
  const paths = hunchPaths(root);
  // origin/HEAD names develop, so `main` is not the default branch: it used to be committed to.
  git(root, "update-ref", "refs/remotes/origin/develop", "HEAD");
  git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
  let n = 0;
  const capture = (): string | null => {
    const store = new HunchStore(paths);
    try {
      store.json.ensureDirs();
      const id = `con_${n++}`;
      store.json.put("constraints", mkConstraint({ id, statement: id, scope: ["src/**"] }));
      return flushCapture(store, paths.hunch, false, `hunch: capture ${id}`);
    } finally { store.close(); }
  };
  const head = git(root, "rev-parse", "HEAD");
  assert.equal(capture(), "held", "main");
  for (const branch of ["staging", "production", "release/1.2"]) {
    git(root, "checkout", "-q", "-b", branch);
    assert.equal(capture(), "held", branch);
    assert.match(publicCommitHold(paths.hunch)!, /deployment branch/);
  }
  git(root, "checkout", "-q", "--detach");
  assert.equal(capture(), "held", "detached");
  assert.match(publicCommitHold(paths.hunch)!, /detached/);
  assert.equal(git(root, "rev-parse", "HEAD"), head);

  git(root, "checkout", "-q", "staging");
  writeFileSync(paths.config, JSON.stringify({ auto_commit: { branches: ["staging"] } }));
  assert.equal(publicCommitHold(paths.hunch), null, "an explicit branch list still allows it");
});

test("cli:quiet: reports the footprint, then --apply stops separate commits and untracks the graph", t => {
  const root = legacyRepo(t);
  const before = hunch(root, "quiet");
  assert.equal(before.status, 0, before.out);
  assert.match(before.out, /1 of 2 non-merge commits were made by Hunch/);
  assert.match(before.out, /hunch quiet --apply/);
  assert.match(hunch(root, "doctor", "--details").out, /git footprint: .*→ hunch quiet/);
  assert.equal(git(root, "status", "--porcelain"), "", "the report changes nothing");

  const head = git(root, "rev-parse", "HEAD");
  const applied = hunch(root, "quiet", "--apply");
  assert.equal(applied.status, 0, applied.out);
  assert.equal(git(root, "rev-parse", "HEAD"), head, "it stages, it never commits");
  assert.deepEqual(config(root), { firmness: "advisory", future_key: 1, index: "local", auto_commit: "next-commit" });
  assert.equal(git(root, "ls-files", ".hunch/symbols", ".hunch/edges"), "");
  assert.ok(existsSync(join(root, ".hunch", "symbols", "index.json")), "the graph stays on disk");

  git(root, "add", ".gitignore", ".hunch/config.json");
  git(root, "commit", "-q", "-m", "chore: quiet");
  assert.equal(git(root, "ls-files", ".hunch/symbols", ".hunch/edges"), "");
  const ignore = readFileSync(join(root, ".gitignore"), "utf8");
  assert.equal(hunch(root, "quiet", "--apply").status, 0);
  assert.equal(readFileSync(join(root, ".gitignore"), "utf8"), ignore, "idempotent");
  assert.doesNotMatch(hunch(root, "doctor", "--details").out, /git footprint/);
});

test("quiet --apply keeps an explicit team auto_commit choice and refuses an unparseable config", t => {
  const root = legacyRepo(t);
  writeFileSync(join(root, ".hunch", "config.json"), '{ "auto_commit": false }');
  assert.equal(hunch(root, "quiet", "--apply").status, 0);
  assert.equal(config(root).auto_commit, false);

  const other = legacyRepo(t);
  writeFileSync(join(other, ".hunch", "config.json"), "{ nope");
  const r = hunch(other, "quiet", "--apply");
  assert.equal(r.status, 1, r.out);
  assert.equal(readFileSync(join(other, ".hunch", "config.json"), "utf8"), "{ nope");
  assert.notEqual(git(other, "ls-files", ".hunch/symbols"), "", "nothing was untracked");
});

test("quiet --apply keeps the graph committed while it holds reviewed relationships", t => {
  const root = legacyRepo(t);
  const file = join(root, ".hunch", "edges", "index.json");
  const edges = JSON.parse(readFileSync(file, "utf8"));
  edges.push({ ...edges[0], id: "edge_reviewed", type: "related_to", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } });
  writeFileSync(file, JSON.stringify(edges));
  const r = hunch(root, "quiet", "--apply");
  assert.match(r.out, /1 reviewed relationship/);
  assert.notEqual(git(root, "ls-files", ".hunch/edges"), "");
  assert.equal(config(root).index, undefined);
});

test("a first init starts quiet; a re-init of an existing repository leaves its graph alone", t => {
  const fresh = repo(t);
  const r = hunch(fresh, "init", "--no-providers");
  assert.equal(r.status, 0, r.out);
  assert.equal(config(fresh).auto_commit, "next-commit");
  assert.equal(config(fresh).index, "local");
  git(fresh, "add", "-A");
  assert.equal(git(fresh, "ls-files", ".hunch/symbols", ".hunch/edges"), "");

  const old = legacyRepo(t);
  assert.equal(hunch(old, "init", "--no-providers").status, 0);
  assert.equal(config(old).index, undefined);
  assert.notEqual(git(old, "ls-files", ".hunch/symbols"), "");
});

test("a re-init stops the separate commits a review gate refuses, unless somebody chose them", t => {
  const old = legacyRepo(t);
  const moved = hunch(old, "init", "--no-providers");
  assert.equal(moved.status, 0, moved.out);
  assert.equal(config(old).auto_commit, "next-commit");
  assert.equal(config(old).future_key, 1, "the rest of the file is kept");
  assert.match(moved.out, /changed: Hunch made a commit of its own.*Commit \.hunch\/config\.json/);
  assert.doesNotMatch(hunch(old, "init", "--no-providers").out, /changed: Hunch made a commit/, "said once");

  const chosen = legacyRepo(t);
  writeFileSync(join(chosen, ".hunch", "config.json"), '{ "auto_commit": true }\n');
  assert.equal(hunch(chosen, "init", "--no-providers").status, 0);
  assert.equal(config(chosen).auto_commit, true);

  for (const flag of ["--no-auto-commit", "--auto-commit", "--no-enforce"]) {
    const kept = legacyRepo(t);
    assert.equal(hunch(kept, "init", "--no-providers", flag).status, 0);
    assert.equal(config(kept).auto_commit, undefined, flag);
  }

  // This machine's opt-in to commits on the default branch.
  const optedIn = legacyRepo(t);
  writeFileSync(join(optedIn, ".hunch", "local.json"), '{ "autoCommitDefaultBranch": true }\n');
  assert.equal(hunch(optedIn, "init", "--no-providers").status, 0);
  assert.equal(config(optedIn).auto_commit, undefined);
});

test("a re-init keeps the separate commits while a hook manager lacks the pre-commit lines", t => {
  const root = legacyRepo(t);
  mkdirSync(join(root, ".husky"));
  const hook = join(root, ".husky", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\nnpm test\n", { mode: 0o755 });
  git(root, "config", "core.hooksPath", ".husky");
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-verify", "-m", "chore: husky");
  const r = hunch(root, "init", "--no-providers");
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(hook, "utf8"), "#!/bin/sh\nnpm test\n", "a tracked hook is the team's");
  assert.equal(config(root).auto_commit, undefined);
  assert.doesNotMatch(r.out, /changed: Hunch made a commit|no commits of its own/);
});

test("memory that was waiting when a re-init moves the repository is on the held list", t => {
  const root = legacyRepo(t);
  mkdirSync(join(root, ".hunch", "decisions"), { recursive: true });
  writeFileSync(join(root, ".hunch", "decisions", "dec_waiting.json"), JSON.stringify({ id: "dec_waiting", title: "Wait", status: "accepted" }) + "\n");
  assert.equal(hunch(root, "init", "--no-providers").status, 0);
  assert.equal(config(root).auto_commit, "next-commit");
  assert.match(readFileSync(join(root, ".hunch-cache", "held-captures.json"), "utf8"), /dec_waiting/);
});

test("a commit the hook makes has the identity of the commit it follows", t => {
  const root = legacyRepo(t);
  writeFileSync(join(root, ".hunch", "config.json"), '{ "auto_commit": true }\n');
  git(root, "commit", "-q", "-am", "choose separate commits");
  git(root, "config", "user.name", "Machine");
  git(root, "config", "user.email", "machine@example.com");
  git(root, "checkout", "-q", "-b", "feat/x");
  const bare: NodeJS.ProcessEnv = { ...env };
  for (const key of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"]) delete bare[key];
  const change = (n: number): void => {
    writeFileSync(join(root, "src", "a.ts"), `export function a() { return ${n}; }\nexport function limit${n}(keys: string[]) { return keys.slice(${n}); }\n`);
    execFileSync("git", ["-C", root, "-c", "user.name=Session", "-c", "user.email=session@example.com", "commit", "-q", "-am", `feat(a): bound the keys at ${n}`, "-m", `Drop keys past ${n} so memory stays flat under load.`], { env: bare });
  };
  const sync = (extra: NodeJS.ProcessEnv = {}): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("sync", "HEAD", "--from-hook", "--quiet", "--commit"), { cwd: root, env: { ...bare, ...extra }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return git(root, "log", "-1", "--format=%s|%an <%ae>|%cn <%ce>");
  };
  const session = "Session <session@example.com>";
  change(20);
  assert.match(sync(), new RegExp(`^hunch: .*\\|${session}\\|${session}$`));
  // An identity the environment names is still the one used.
  change(30);
  assert.match(sync({ GIT_COMMITTER_NAME: "Named", GIT_COMMITTER_EMAIL: "named@example.com" }), new RegExp(`^hunch: .*\\|${session}\\|Named <named@example.com>$`));
});

const GRAPH_LINES = /^\.hunch\/symbols\/\n\.hunch\/edges\/$/m;

test("index keeps a graph git never had out of git, and the next clone has the same rule", t => {
  const root = repo(t);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), '{ "firmness": "advisory" }\n');
  const r = hunch(root, "index");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Commit \.gitignore and \.hunch\/config\.json/);
  assert.deepEqual(config(root), { firmness: "advisory", index: "local" });
  assert.match(readFileSync(join(root, ".gitignore"), "utf8"), GRAPH_LINES);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "set up");
  assert.equal(git(root, "ls-files", ".hunch/symbols", ".hunch/edges"), "");

  const clone = join(root, "..", `${basename(root)}-clone`);
  t.after(() => cleanupDir(clone));
  git(root, "clone", "-q", root, clone);
  assert.match(git(clone, "check-ignore", "-v", ".hunch/symbols/index.json"), /^\.gitignore:/);
  assert.equal(hunch(clone, "index").status, 0);
  assert.equal(git(clone, "status", "--porcelain"), "");
});

test("index leaves the graph setting alone where the project already decided", t => {
  const tracked = legacyRepo(t);
  assert.equal(hunch(tracked, "index", "--no-auto-commit").status, 0);
  assert.equal(config(tracked).index, undefined);
  assert.doesNotMatch(readFileSync(join(tracked, ".gitignore"), "utf8"), GRAPH_LINES);

  for (const rules of [
    ".hunch/*\n!.hunch/config.json\n",
    ".hunch/*\n!.hunch/symbols/\n!.hunch/edges/\n",
    "!.hunch/symbols/\n!.hunch/edges/\n",
    "symbols/\n!.hunch/symbols/\n!.hunch/edges/\n",
    ".hunch/symbols/\n!.hunch/symbols/\n",
  ]) {
    const root = repo(t);
    mkdirSync(join(root, ".hunch"));
    writeFileSync(join(root, ".hunch", "config.json"), "{}\n");
    writeFileSync(join(root, ".gitignore"), rules);
    const r = hunch(root, "index", "--no-auto-commit");
    assert.equal(r.status, 0, r.out);
    assert.equal(config(root).index, undefined, rules);
    assert.doesNotMatch(readFileSync(join(root, ".gitignore"), "utf8"), GRAPH_LINES, rules);
  }
});

test("graphIgnore: a line that brings the graph back counts, one about another folder or overruled later does not", t => {
  const root = repo(t);
  mkdirSync(join(root, ".hunch"));
  const says = (rules: string): string => { writeFileSync(join(root, ".gitignore"), rules); return graphIgnore(root); };
  for (const rules of ["!/.hunch/symbols/\n", "!**/.hunch/edges\n", "!symbols/\n", "!.hunch/symbols/**\r\n"]) assert.equal(says(rules), "kept", rules);
  for (const rules of ["!src/symbols/\n", "!/symbols/\n", "!other/.hunch/symbols/\n", "# !.hunch/symbols/\n"]) assert.equal(says(rules), "none", rules);
  assert.equal(says("!.hunch/symbols/\n.hunch/symbols/\n.hunch/edges/\n"), "ignored");
  says("");
  writeFileSync(join(root, ".hunch", ".gitignore"), "!symbols/\n");
  assert.equal(graphIgnore(root), "kept");
});

test("a local graph setting does not override the project's line that brings the graph back", t => {
  for (const rules of [".hunch/*\n!.hunch/symbols/\n!.hunch/edges/\n", "!.hunch/symbols/\n!.hunch/edges/\n"]) {
    const root = repo(t);
    mkdirSync(join(root, ".hunch"));
    writeFileSync(join(root, ".hunch", "config.json"), '{ "index": "local" }\n');
    writeFileSync(join(root, ".gitignore"), rules);
    ensureGitignore(root);
    assert.doesNotMatch(readFileSync(join(root, ".gitignore"), "utf8"), GRAPH_LINES, rules);
  }
});

test("index keeps an explicit graph setting, and a graph that only the default branch has", t => {
  const chosen = repo(t);
  mkdirSync(join(chosen, ".hunch"));
  writeFileSync(join(chosen, ".hunch", "config.json"), '{ "index": "committed" }\n');
  assert.equal(hunch(chosen, "index", "--no-auto-commit").status, 0);
  assert.equal(config(chosen).index, "committed");

  const root = repo(t);
  git(root, "branch", "older");
  mkdirSync(join(root, ".hunch", "symbols"), { recursive: true });
  writeFileSync(join(root, ".hunch", "symbols", "index.json"), "[]\n");
  git(root, "add", "-A", "-f");
  git(root, "commit", "-q", "-m", "graph");
  git(root, "checkout", "-q", "older");
  mkdirSync(join(root, ".hunch"), { recursive: true });
  writeFileSync(join(root, ".hunch", "config.json"), "{}\n");
  assert.equal(hunch(root, "index", "--no-auto-commit").status, 0);
  assert.equal(config(root).index, undefined);
});

test("a project that had the graph's lines only in this clone gets them in .gitignore on the next init", t => {
  const root = repo(t);
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), '{ "index": "local" }\n');
  writeFileSync(join(root, ".git", "info", "exclude"), ".hunch/symbols/\n.hunch/edges/\n");
  assert.equal(graphIgnore(root), "clone");
  ensureGitignore(root);
  assert.equal(graphIgnore(root), "ignored");
  const once = readFileSync(join(root, ".gitignore"), "utf8");
  assert.match(once, GRAPH_LINES);
  ensureGitignore(root);
  assert.equal(readFileSync(join(root, ".gitignore"), "utf8"), once);
});

test("a first init without the pre-commit hook does not choose next-commit, which would strand records", t => {
  const root = repo(t);
  assert.equal(hunch(root, "init", "--no-providers", "--no-enforce").status, 0);
  assert.equal(config(root).auto_commit, undefined);
});

test("check rebuilds a missing local graph, with the supersedes edges its decisions imply", t => {
  const root = legacyRepo(t);
  assert.equal(hunch(root, "quiet", "--apply").status, 0);
  const store = new HunchStore(hunchPaths(root));
  try {
    const decision = { id: "dec_old", title: "old", status: "superseded", superseded_by: "dec_new", date: "2026-01-01", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } };
    store.json.put("decisions", decision as never);
  } finally { store.close(); }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "quiet");
  rmSync(join(root, ".hunch", "symbols"), { recursive: true }); // rmSync-ok: a clone without the local graph is what is tested
  rmSync(join(root, ".hunch", "edges"), { recursive: true }); // rmSync-ok: a clone without the local graph is what is tested

  const r = hunch(root, "check", "--base", "HEAD~1");
  assert.equal(r.status, 0, r.out);
  assert.ok(JSON.parse(readFileSync(join(root, ".hunch", "symbols", "index.json"), "utf8")).length >= 2);
  const edges = JSON.parse(readFileSync(join(root, ".hunch", "edges", "index.json"), "utf8")) as Array<{ type: string; from: string; to: string }>;
  assert.ok(edges.some((e) => e.type === "supersedes" && e.from === "dec_new" && e.to === "dec_old"));
  assert.equal(git(root, "status", "--porcelain"), "", "rebuilding leaves the checkout clean");
});

test("two branches of a quiet repository merge with no driver, as GitHub merges them", t => {
  const root = repo(t);
  assert.equal(hunch(root, "init", "--no-providers").status, 0);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "setup");
  for (const [branch, file] of [["feat/one", "one"], ["feat/two", "two"]] as const) {
    git(root, "checkout", "-q", "-b", branch, "main");
    writeFileSync(join(root, "src", `${file}.ts`), `import { a } from "./a.js";\nexport function ${file}() { return a(); }\n`);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", branch);
    assert.equal(hunch(root, "index").status, 0);
    assert.equal(git(root, "log", "-1", "--format=%s"), branch, "indexing adds no commit");
    git(root, "add", "-A");
    git(root, "commit", "-q", "--allow-empty", "-m", `${branch} memory`);
  }
  const merge = spawnSync("git", ["-C", root, "-c", "merge.hunch.driver=false", "-c", "merge.hunch-grounding.driver=false", "merge-tree", "--write-tree", "feat/one", "feat/two"], { env, encoding: "utf8" });
  assert.equal(merge.status, 0, merge.stdout + merge.stderr);
});

test("#740 merge driver: a code change on one side survives file churn on the other", () => {
  const base = { id: "sym_1", file: "src/a.ts", name: "a", kind: "function", signature_hash: "h1", calls: ["sym_x", "sym_y"], called_by: [], metrics: { loc: 1, churn_90d: 1, bug_count: 0, fan_in: 0, fan_out: 2 }, last_changed: "commit:1" };
  const code = { ...base, signature_hash: "h2", calls: ["sym_x", "sym_new"], metrics: { ...base.metrics, loc: 9, churn_90d: 2 }, last_changed: "commit:2" };
  const churn = { ...base, called_by: ["sym_z"], metrics: { ...base.metrics, churn_90d: 7, fan_in: 1 }, last_changed: "commit:9" };
  const text = (r: unknown): string => JSON.stringify([r]);
  for (const [ours, theirs] of [[code, churn], [churn, code]]) {
    const { text: merged, conflict } = mergeHunchJson(text(base), text(ours), text(theirs));
    assert.equal(conflict, false);
    const [r] = JSON.parse(merged);
    assert.equal(r.signature_hash, "h2");
    assert.deepEqual(r.calls, ["sym_x", "sym_new"]);
    assert.deepEqual(r.called_by, ["sym_z"]);
    assert.equal(r.metrics.loc, 9);
    assert.equal(r.metrics.fan_in, 1);
    assert.equal(r.metrics.fan_out, 2);
  }
});
