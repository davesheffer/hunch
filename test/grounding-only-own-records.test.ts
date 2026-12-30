/** The instruction files and the exported documents are committed, so they hold only records that have a file in this
 *  checkout. Copies Hunch keeps in Git's folder for the clone's other worktrees are still told to
 *  assistants, but never written there (#783). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { mkConstraint } from "./helpers.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { renderHunchSection } from "../src/integrations/claudemd.js";
import { GROUNDING_DOC_PATHS } from "../src/integrations/providers.js";
import { refreshAdrs } from "../src/integrations/generatedExports.js";
import { installPreCommitHook } from "../src/integrations/hooks.js";
import { flushCapture } from "../src/integrations/sync.js";
import type { Component, Decision, Finding } from "../src/core/types.js";

const finding = (id: string): Finding => ({
  id, title: `${id} title`, observation: "o", evidence: ["a.ts:1"], affected_files: ["a.ts"], severity: "medium", triage: "open",
  observed_at: "2026-01-01T00:00:00.000Z", provenance: { source: "agent_recorded", confidence: 0.75, evidence: ["a.ts:1"] },
} as unknown as Finding);

const decision = (id: string): Decision => ({
  id, title: `${id} title`, topic: null, status: "accepted", context: "c", decision: "d", consequences: [], alternatives_rejected: [], rejected_tripwires: [], premises: [],
  related_components: [], related_files: ["a.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null,
  retired: { symbols: [], deps: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: ["a.ts"] }, date: "2026-01-01T00:00:00.000Z",
} as unknown as Decision);

/** `main` with one committed rule and up-to-date instruction files, then a rule, a decision and a
 *  finding recorded there without a commit, and a linked worktree on a new branch from main. */
function fixture(t: { after: (fn: () => void) => void }, autoCommit: false | "next-commit" = false) {
  const base = tempDir("hunch-own-records-");
  t.after(() => cleanupDir(base));
  const env: NodeJS.ProcessEnv = { ...isolatedCliEnv(base), HUNCH_PRIVATE_DIR: "" };
  delete env.HUNCH_SYNC; // it marks a git hook, where a refresh leaves the docs alone
  const main = join(base, "main"), linked = join(base, "linked");
  mkdirSync(join(main, ".hunch"), { recursive: true });
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const open = <T>(root: string, use: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(root)); try { return use(s); } finally { s.close(); } };

  const refresh = (root: string): string =>
    execFileSync(process.execPath, [...hunchCliArgs(), "grounding", "--refresh"], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, ".gitignore"), ".hunch-cache/\n.hunch/*.sqlite*\n");
  writeFileSync(join(main, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(main, ".hunch", "config.json"), JSON.stringify({ auto_commit: autoCommit }));
  const block = open(main, (s) => {
    s.json.ensureDirs();
    s.json.put("constraints", mkConstraint({ id: "con_committed1", statement: "OWN_COMMITTED_RULE", severity: "warning" }));
    return renderHunchSection(s, main);
  });
  for (const doc of GROUNDING_DOC_PATHS) {
    mkdirSync(dirname(join(main, doc)), { recursive: true });
    writeFileSync(join(main, doc), `# Mine\n\n${block}\n`);
  }
  refresh(main); // the Cursor and Windsurf files have a header of their own
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "init");
  open(main, (s) => {
    s.json.put("constraints", mkConstraint({ id: "con_waiting11", statement: "WAITING_RULE", severity: "blocking", status: "draft" }));
    s.json.put("decisions", decision("dec_waiting11"));
    s.json.put("findings", finding("fnd_waiting11"));
  });
  git(main, "worktree", "add", "-q", linked, "-b", "side", "main");
  const docs = (root: string): string[] => GROUNDING_DOC_PATHS.map((doc) => readFileSync(join(root, doc), "utf8"));
  return { base, env, main, linked, git, open, refresh, docs };
}

test("a refresh in a worktree leaves out what another worktree recorded and never committed", (t) => {
  const { linked, git, open, refresh, docs } = fixture(t);
  assert.ok(!existsSync(join(linked, ".hunch", "constraints", "con_waiting11.json")), "the rule has no file here");
  // What makes this the reported case: the store does tell this checkout about the rule.
  assert.ok(open(linked, (s) => s.json.loadAll("constraints").some((c) => c.id === "con_waiting11")), "assistants here are still told about it");

  refresh(linked);
  for (const [i, text] of docs(linked).entries()) {
    assert.doesNotMatch(text, /WAITING_RULE|con_waiting11/, GROUNDING_DOC_PATHS[i]);
    assert.match(text, /\*\*0 decisions, 0 bugs, 1 constraints, 0 components, 0 policies\*\*/, GROUNDING_DOC_PATHS[i]);
    assert.match(text, /OWN_COMMITTED_RULE/, GROUNDING_DOC_PATHS[i]);
  }
  assert.equal(git(linked, "status", "--porcelain", "--", ...GROUNDING_DOC_PATHS).trim(), "", "nothing to commit");
  assert.ok(open(linked, (s) => s.json.loadAll("constraints").some((c) => c.id === "con_waiting11")), "and still are after the refresh");
});

test("the checkout that holds the files still counts and lists them", (t) => {
  const { main, refresh, docs } = fixture(t);
  refresh(main);
  for (const [i, text] of docs(main).entries()) {
    assert.match(text, /WAITING_RULE/, GROUNDING_DOC_PATHS[i]);
    assert.match(text, /\*\*1 decisions, 0 bugs, 2 constraints, 0 components, 0 policies, 1 open findings\*\*/, GROUNDING_DOC_PATHS[i]);
  }
});

/** With next-commit a waiting record leaves the disk of a linked worktree, and the next commit
 *  brings the file. The block has to match what that commit carries, also when the branch the
 *  record was made on was merged and deleted since. */
for (const gone of [false, true]) test(`next-commit: the block tells the waiting records the next commit carries${gone ? ", its branch deleted" : ""}`, (t) => {
  const { base, env, main, linked, git, open, refresh, docs } = fixture(t, "next-commit");
  const cli = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [...hunchCliArgs(), ...args], { cwd, env, encoding: "utf8" });
  const branch = gone ? "next" : "side";
  if (gone) git(linked, "commit", "-q", "--allow-empty", "-m", "work on side");
  open(linked, (s) => {
    s.json.put("constraints", mkConstraint({ id: "con_ofside111", statement: "SIDE_RULE", severity: "warning", status: "draft", scope: ["a.ts"] }));
    flushCapture(s, hunchPaths(linked).hunch, false, "hunch: capture");
  });
  cli(linked, "workspaces", "snapshot", "--quiet"); // what the post-checkout hook runs
  assert.ok(!existsSync(join(linked, ".hunch", "constraints", "con_ofside111.json")), "the record waits outside the checkout");
  if (gone) {
    git(linked, "checkout", "-q", "-b", "next");
    git(linked, "branch", "-q", "-D", "side");
  }

  refresh(linked);
  for (const [i, text] of docs(linked).entries()) {
    assert.match(text, /SIDE_RULE/, GROUNDING_DOC_PATHS[i]);
    assert.match(text, /\*\*0 decisions, 0 bugs, 2 constraints, 0 components, 0 policies\*\*/, GROUNDING_DOC_PATHS[i]);
    assert.doesNotMatch(text, /WAITING_RULE/, GROUNDING_DOC_PATHS[i]);
  }

  installPreCommitHook(main, [process.execPath, ...hunchCliArgs()].map((a) => (a.startsWith("--") ? a : `"${a.replace(/\\/g, "/")}"`)).join(" "));
  writeFileSync(join(linked, "b.ts"), "export const b = 2;\n");
  git(linked, "add", "-u");
  git(linked, "add", "b.ts");
  git(linked, "commit", "-q", "-m", "work");
  const carried = git(linked, "show", "--name-only", "--format=", "HEAD").split("\n");
  assert.ok(carried.includes(".hunch/constraints/con_ofside111.json") && carried.includes("CLAUDE.md"), carried.join(" "));
  const clone = join(base, "clone");
  git(base, "clone", "-q", "-b", branch, main, clone);
  const check = cli(clone, "grounding");
  assert.equal(check.status, 0, `${check.stdout}${check.stderr}`);
});

test("the design document, the ADRs and the wiki leave out another worktree's uncommitted records too", (t) => {
  const { env, main, linked, open } = fixture(t);
  const cli = (...args: string[]): string => {
    const r = spawnSync(process.execPath, [...hunchCliArgs(), ...args], { cwd: linked, env, encoding: "utf8" });
    assert.equal(r.status, 0, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    return r.stdout;
  };
  open(main, (s) => s.json.put("constraints", mkConstraint({ id: "con_waiting22", statement: "WAITING_EVERYWHERE", severity: "blocking", scope: ["**"] })));
  open(linked, (s) => {
    s.json.ensureDirs();
    s.json.put("components", { id: "cmp_own1111111", name: "Own part", kind: "module", paths: ["a.ts"], status: "active", responsibility: "r", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z", provenance: { source: "human_confirmed", confidence: 1, evidence: [] } } as unknown as Component);
    s.json.put("decisions", { ...decision("dec_ownown1111"), title: "OWN_DECISION", related_components: ["cmp_own1111111"] });
    assert.ok(s.json.loadAll("decisions").some((d) => d.id === "dec_waiting11"), "the store does tell this checkout about it");
  });
  const files = (dir: string): string => readdirSync(join(linked, dir), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "utf8")).join("\n");

  cli("export-hld", "docs/design.md");
  cli("export-adr", "docs/adr");
  cli("wiki", "--no-llm");
  const made = { "design document": readFileSync(join(linked, "docs/design.md"), "utf8"), ADRs: files("docs/adr"), wiki: files("wiki") };
  for (const [what, text] of Object.entries(made)) assert.match(text, /OWN_DECISION/, what);
  const told = Object.entries(made).filter(([, text]) => /waiting11|waiting22|WAITING_/.test(text)).map(([what]) => what);
  assert.deepEqual(told, [], "these tell a record that has no file here");
  assert.equal(open(linked, (s) => refreshAdrs(s, linked))?.written, 0, "a refresh finds nothing to add");
  assert.doesNotMatch(files("docs/adr"), /WAITING_|waiting11/);
  cli("export-hld", "docs/design.md", "--check");
  cli("wiki", "--check");
  assert.doesNotMatch(spawnSync(process.execPath, [...hunchCliArgs(), "drift"], { cwd: linked, env, encoding: "utf8" }).stdout, /madr-|hld-stale|wiki-stale/);
});
