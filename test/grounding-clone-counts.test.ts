import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tempStore, mkConstraint } from "./helpers.js";
import { cleanupDir } from "./fixtures.js";
import { renderHunchSection } from "../src/integrations/claudemd.js";
import { refreshExistingGrounding, refreshCommittableGrounding, groundingDocAheadOfLocalStore } from "../src/integrations/providers.js";

const git = (cwd: string | null, ...args: string[]): void => {
  execFileSync("git", [...(cwd ? ["-C", cwd] : []), "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
};

/** A repo whose committed docs hold a block rendered from `docStore`, cloned to a separate checkout. */
function fixture(t: { after: (fn: () => void) => void }, trackHunch: boolean, docConstraints: number) {
  const docStore = tempStore();
  t.after(docStore.cleanup);
  for (let i = 0; i < docConstraints; i++) docStore.store.json.put("constraints", mkConstraint({ id: `con_clone674_${i}`, statement: `C674_${i}`, severity: "blocking" }));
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
