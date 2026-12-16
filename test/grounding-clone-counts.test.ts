import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tempStore, mkConstraint } from "./helpers.js";
import { cleanupDir, isolatedCliEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import type { HunchStore } from "../src/store/hunchStore.js";
import { renderHunchSection } from "../src/integrations/claudemd.js";
import { refreshExistingGrounding, refreshCommittableGrounding, groundingDocAheadOfLocalStore } from "../src/integrations/providers.js";

const git = (cwd: string | null, ...args: string[]): void => {
  execFileSync("git", [...(cwd ? ["-C", cwd] : []), "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
};

/** A repo whose committed docs hold a block rendered from `docStore`, cloned to a separate checkout. */
function fixture(t: { after: (fn: () => void) => void }, trackHunch: boolean, docConstraints: number, extra?: (s: HunchStore) => void) {
  const docStore = tempStore();
  t.after(docStore.cleanup);
  for (let i = 0; i < docConstraints; i++) docStore.store.json.put("constraints", mkConstraint({ id: `con_clone674_${i}`, statement: `C674_${i}`, severity: "blocking" }));
  extra?.(docStore.store);
  const base = realpathSync(mkdtempSync(join(tmpdir(), "hunch-clone674-")));
  t.after(() => cleanupDir(base));
  const origin = join(base, "origin");
  const clone = join(base, "clone");
  mkdirSync(origin);
  git(origin, "init", "-q");
  const block = renderHunchSection(docStore.store, origin);
  writeFileSync(join(origin, "CLAUDE.md"), `# Mine\n\n${block}\n`);
  writeFileSync(join(origin, "AGENTS.md"), `# Agents\n\n${block}\n`);
  if (trackHunch) {
    mkdirSync(join(origin, ".hunch"));
    writeFileSync(join(origin, ".hunch", "keep.json"), "{}\n");
  } else {
    writeFileSync(join(origin, ".gitignore"), ".hunch/\n");
  }
  git(origin, "add", "-A");
  git(origin, "commit", "-q", "-m", "init");
  git(null, "clone", "-q", origin, clone);
  return clone;
}

const claude = (root: string): string => readFileSync(join(root, "CLAUDE.md"), "utf8");
const countsOf = (text: string): string => /\*\*\d+ decisions.*?\*\*/.exec(text)![0];

test("clone with an ignored store does not lower committed counts (#674)", (t) => {
  const clone = fixture(t, false, 2);
  const small = tempStore();
  t.after(small.cleanup);
  const before = claude(clone);
  assert.match(countsOf(before), /2 constraints/);
  assert.equal(groundingDocAheadOfLocalStore(clone, "CLAUDE.md", small.store), true);
  const skipped: string[] = [];
  assert.deepEqual(refreshExistingGrounding(clone, small.store, { skipped }), []);
  assert.deepEqual(skipped.sort(), ["AGENTS.md", "CLAUDE.md"]);
  assert.deepEqual(refreshCommittableGrounding(clone, small.store), []);
  assert.equal(claude(clone), before);
});

test("clone with an ignored store still refreshes upward", (t) => {
  const clone = fixture(t, false, 0);
  const rich = tempStore();
  t.after(rich.cleanup);
  rich.store.json.put("constraints", mkConstraint({ id: "con_clone674_up", statement: "C674_UP", severity: "blocking" }));
  assert.ok(refreshExistingGrounding(clone, rich.store).includes("CLAUDE.md"));
  assert.match(countsOf(claude(clone)), /1 constraint/);
});

test("--force lowers counts even with an ignored store", (t) => {
  const clone = fixture(t, false, 2);
  const small = tempStore();
  t.after(small.cleanup);
  assert.ok(refreshExistingGrounding(clone, small.store, { force: true }).includes("CLAUDE.md"));
  assert.match(countsOf(claude(clone)), /0 constraints/);
});

test("tracked .hunch/ still lowers counts as before", (t) => {
  const clone = fixture(t, true, 2);
  const small = tempStore();
  t.after(small.cleanup);
  assert.equal(groundingDocAheadOfLocalStore(clone, "CLAUDE.md", small.store), false);
  assert.ok(refreshExistingGrounding(clone, small.store).includes("CLAUDE.md"));
  assert.match(countsOf(claude(clone)), /0 constraints/);
});

const component = (id: string, name: string) => ({
  id, kind: "module", name, responsibility: "", paths: [`${name}/**`], status: "active", owners: [], fragility: 0,
  provenance: { source: "human", confidence: 0.6, evidence: [], last_verified: "2026-01-01T00:00:00Z" },
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
}) as never;
const withComponents = (s: HunchStore): void => { s.json.put("components", component("cmp_a674", "A")); s.json.put("components", component("cmp_b674", "B")); };

test("a lower components count alone still refreshes, and an invariant change shows up", (t) => {
  const clone = fixture(t, false, 1, withComponents);
  assert.match(countsOf(claude(clone)), /2 components/);
  const local = tempStore();
  t.after(local.cleanup);
  local.store.json.put("constraints", mkConstraint({ id: "con_clone674_0", statement: "C674_CHANGED", severity: "blocking" }));
  assert.ok(refreshExistingGrounding(clone, local.store).includes("CLAUDE.md"));
  assert.match(countsOf(claude(clone)), /0 components/);
  assert.match(claude(clone), /C674_CHANGED/);
});

test("fewer constraints than the committed doc are skipped", (t) => {
  const clone = fixture(t, false, 2);
  const local = tempStore();
  t.after(local.cleanup);
  local.store.json.put("constraints", mkConstraint({ id: "con_clone674_0", statement: "C674_0", severity: "blocking" }));
  const skipped: string[] = [];
  assert.deepEqual(refreshExistingGrounding(clone, local.store, { skipped }), []);
  assert.ok(skipped.includes("CLAUDE.md"));
});

test("an empty store under a doc that only counts components is skipped", (t) => {
  const clone = fixture(t, false, 0, withComponents);
  const local = tempStore();
  t.after(local.cleanup);
  const skipped: string[] = [];
  assert.deepEqual(refreshExistingGrounding(clone, local.store, { skipped }), []);
  assert.ok(skipped.includes("CLAUDE.md"));
  assert.match(countsOf(claude(clone)), /2 components/);
});

test("CLI: hunch grounding --refresh in an unindexed clone skips and says why; --force writes", (t) => {
  const clone = fixture(t, false, 2);
  const home = realpathSync(mkdtempSync(join(tmpdir(), "hunch-clone674-home-")));
  t.after(() => cleanupDir(home));
  const env = isolatedCliEnv({ HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, "cfg"), HUNCH_NO_UPDATE_CHECK: "1", HUNCH_PRIVATE_DIR: "", NO_COLOR: "1", CI: "1" });
  const run = (...args: string[]) => spawnSync(process.execPath, hunchCliArgs("grounding", ...args), { cwd: clone, encoding: "utf8", env, timeout: 120_000 });
  const before = claude(clone);
  const skip = run("--refresh");
  assert.equal(skip.status, 0, `${skip.stdout}${skip.stderr}`);
  assert.match(skip.stderr, /skipped CLAUDE\.md.*--force/);
  assert.doesNotMatch(skip.stdout, /already fresh/);
  assert.match(skip.stdout, /NOT refreshed/);
  assert.equal(claude(clone), before);
  const forced = run("--refresh", "--force");
  assert.equal(forced.status, 0, `${forced.stdout}${forced.stderr}`);
  assert.match(countsOf(claude(clone)), /0 constraints/);
});
