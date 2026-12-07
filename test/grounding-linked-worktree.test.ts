import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tempStore, mkConstraint } from "./helpers.js";
import { cleanupDir } from "./fixtures.js";
import { renderHunchSection } from "../src/integrations/claudemd.js";
import { refreshExistingGrounding, refreshCommittableGrounding, groundingRefreshSuppressed } from "../src/integrations/providers.js";

const git = (cwd: string, ...args: string[]): void => {
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
};

/** Main checkout with committed docs holding a block rendered from an EMPTY store,
 *  plus a linked worktree. `trackHunch` commits a .hunch file instead of ignoring it. */
function fixture(t: { after: (fn: () => void) => void }, trackHunch: boolean) {
  const empty = tempStore();
  t.after(empty.cleanup);
  const base = realpathSync(mkdtempSync(join(tmpdir(), "hunch-wt727-")));
  t.after(() => cleanupDir(base));
  const main = join(base, "main");
  const linked = join(base, "linked");
  mkdirSync(main);
  git(main, "init", "-q");
  const block = renderHunchSection(empty.store, main);
  writeFileSync(join(main, "CLAUDE.md"), `# Mine\n\n${block}\n`);
  writeFileSync(join(main, "AGENTS.md"), `# Agents\n\n${block}\n`);
  if (trackHunch) {
    mkdirSync(join(main, ".hunch"));
    writeFileSync(join(main, ".hunch", "keep.json"), "{}\n");
  } else {
    writeFileSync(join(main, ".gitignore"), ".hunch/\n");
  }
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "init");
  git(main, "worktree", "add", "-q", linked, "-b", "side");
  // A store whose counts differ from the committed block.
  const rich = tempStore();
  t.after(rich.cleanup);
  rich.store.json.put("constraints", mkConstraint({ id: "con_wt727aaaa", statement: "WT727_NEW_CONSTRAINT", severity: "blocking" }));
  return { main, linked, store: rich.store };
}

const docs = (root: string): string[] => ["CLAUDE.md", "AGENTS.md"].map((f) => readFileSync(join(root, f), "utf8"));

test("linked worktree with untracked .hunch/ never rewrites tracked grounding docs (#727)", (t) => {
  const { linked, store } = fixture(t, false);
  const before = docs(linked);
  assert.equal(groundingRefreshSuppressed(linked), true);
  assert.deepEqual(refreshExistingGrounding(linked, store), []);
  assert.deepEqual(refreshCommittableGrounding(linked, store), []);
  assert.deepEqual(docs(linked), before);
});

test("main checkout still refreshes grounding docs", (t) => {
  const { main, store } = fixture(t, false);
  assert.equal(groundingRefreshSuppressed(main), false);
  const changed = refreshExistingGrounding(main, store);
  assert.ok(changed.includes("CLAUDE.md"), "main checkout refresh rewrites the stale block");
  assert.match(docs(main)[0]!, /WT727_NEW_CONSTRAINT/);
});

test("linked worktree where .hunch/ is tracked still refreshes", (t) => {
  const { linked, store } = fixture(t, true);
  assert.equal(groundingRefreshSuppressed(linked), false);
  assert.ok(refreshExistingGrounding(linked, store).includes("CLAUDE.md"));
  assert.match(docs(linked)[0]!, /WT727_NEW_CONSTRAINT/);
});

test("refreshCommittableGrounding still refreshes in a linked worktree with tracked .hunch/", (t) => {
  const { linked, store } = fixture(t, true);
  assert.ok(refreshCommittableGrounding(linked, store).length > 0);
});

test("main checkout with the Hunch root in a subdirectory still refreshes", (t) => {
  const empty = tempStore();
  t.after(empty.cleanup);
  const base = realpathSync(mkdtempSync(join(tmpdir(), "hunch-wt727sub-")));
  t.after(() => cleanupDir(base));
  const pkg = join(base, "packages", "app");
  mkdirSync(pkg, { recursive: true });
  git(base, "init", "-q");
  const block = renderHunchSection(empty.store, pkg);
  writeFileSync(join(pkg, "CLAUDE.md"), `# Mine\n\n${block}\n`);
  writeFileSync(join(base, ".gitignore"), ".hunch/\n");
  git(base, "add", "-A");
  git(base, "commit", "-q", "-m", "init");
  const rich = tempStore();
  t.after(rich.cleanup);
  rich.store.json.put("constraints", mkConstraint({ id: "con_wt727bbbb", statement: "WT727_SUBDIR_CONSTRAINT", severity: "blocking" }));
  assert.equal(groundingRefreshSuppressed(pkg), false);
  assert.ok(refreshExistingGrounding(pkg, rich.store).includes("CLAUDE.md"));
  assert.match(readFileSync(join(pkg, "CLAUDE.md"), "utf8"), /WT727_SUBDIR_CONSTRAINT/);
});

test("linked worktree with the Hunch root in a subdirectory is still suppressed", (t) => {
  const { linked } = fixture(t, false);
  const sub = join(linked, "sub");
  mkdirSync(sub);
  assert.equal(groundingRefreshSuppressed(sub), true);
});
