import { cleanupDir } from "./fixtures.js";
/**
 * Sibling-worktree overlap (src/extractors/siblingWorktrees.ts): two agents in two
 * worktrees of one repository each believe they own the file they edit. The pre-edit hook
 * names a sibling worktree that already holds uncommitted changes to the same file
 * (advisory, never a deny, empty on a miss), and `hunch workspaces` shows per-worktree
 * changed-file counts and the overlap with the current worktree. Every fixture is a REAL
 * temp repository with REAL `git worktree add` worktrees under os.tmpdir().
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  cachedSiblingChanges, localWorktreeChanges, overlapWithCurrent, parsePorcelainZ, worktreeLayout, worktreeOverlapWarning,
} from "../src/extractors/siblingWorktrees.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { tsxLoaderUrl } from "./helpers.js";

const CLI = resolve("src/cli/index.ts");
const GIT_ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: "1" };
const g = (cwd: string, ...a: string[]): string =>
  execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV }).trim();
const slash = (p: string): string => p.replace(/\\/g, "/");

interface Fixture { base: string; main: string; wt: string; cleanup: () => void }

/** main (on main) + one linked worktree `wt` on branch `feat`, both clean. */
function fixture(): Fixture {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "hunch-wt-overlap-")));
  const main = join(base, "main");
  mkdirSync(main);
  g(main, "init", "-q", "-b", "main");
  g(main, "config", "user.email", "t@example.com");
  g(main, "config", "user.name", "T");
  mkdirSync(join(main, "src"));
  writeFileSync(join(main, "src", "app.ts"), "export const x = 1;\n");
  writeFileSync(join(main, "src", "other.ts"), "export const y = 1;\n");
  writeFileSync(join(main, ".gitignore"), ".hunch/\n");
  g(main, "add", "-A");
  g(main, "commit", "-q", "-m", "init");
  const wt = join(base, "wt");
  g(main, "worktree", "add", "-q", "-b", "feat", wt);
  return { base, main, wt, cleanup: () => cleanupDir(base) };
}

test("parsePorcelainZ: plain, untracked and renamed entries (a rename yields both paths)", () => {
  const out = [" M src/a.ts", "?? new file.ts", "R  src/to.ts", "src/from.ts", ""].join("\0");
  assert.deepEqual(parsePorcelainZ(out), ["src/a.ts", "new file.ts", "src/to.ts", "src/from.ts"]);
  assert.deepEqual(parsePorcelainZ(""), []);
});

test("a repository with one worktree: the hook path makes no scan and finds no sibling", async () => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "hunch-wt-single-")));
  try {
    g(base, "init", "-q", "-b", "main");
    mkdirSync(join(base, "src"));
    assert.deepEqual(worktreeLayout(join(base, "src")), { top: base, siblings: false });
    assert.deepEqual(await cachedSiblingChanges(base), { top: base, siblings: [] });
    assert.equal(await worktreeOverlapWarning(base, ["src/app.ts"]), null);
  } finally {
    cleanupDir(base);
  }
});

test("localWorktreeChanges: each worktree's uncommitted paths, branch, and the overlap with the current one", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.wt, "src", "app.ts"), "export const x = 2;\n");
    writeFileSync(join(f.wt, "src", "untracked.ts"), "new\n");
    writeFileSync(join(f.main, "src", "app.ts"), "export const x = 3;\n");
    assert.deepEqual(worktreeLayout(f.wt), { top: f.wt, siblings: true }, "a linked worktree always has a sibling");
    assert.equal(worktreeLayout(f.main)?.siblings, true);

    const changes = localWorktreeChanges(f.main)!;
    assert.equal(changes.worktrees.length, 2);
    const here = changes.worktrees.find((w) => w.current)!;
    const sib = changes.worktrees.find((w) => !w.current)!;
    assert.equal(slash(here.path), slash(f.main));
    assert.equal(slash(sib.path), slash(f.wt));
    assert.equal(sib.branch, "feat");
    assert.deepEqual(sib.changed, ["src/app.ts", "src/untracked.ts"], "untracked files count, one path each");
    assert.equal(sib.count, 2);
    assert.deepEqual(here.changed, ["src/app.ts"]);
    assert.equal(overlapWithCurrent(changes).get(sib.path), 1);
    assert.deepEqual(changes.sameBranch, []);

    const capped = localWorktreeChanges(f.main, { maxPaths: 1 })!.worktrees.find((w) => !w.current)!;
    assert.deepEqual(capped.changed, ["src/app.ts"]);
    assert.equal(capped.count, 2, "the cap bounds the list, never the count");
  } finally {
    f.cleanup();
  }
});

test("the same branch checked out in two worktrees (git worktree add --force) is flagged", () => {
  const f = fixture();
  try {
    const twin = join(f.base, "twin");
    g(f.main, "worktree", "add", "-q", "--force", twin, "feat");
    const changes = localWorktreeChanges(f.main)!;
    assert.equal(changes.sameBranch.length, 1);
    assert.equal(changes.sameBranch[0]!.branch, "feat");
    assert.deepEqual(changes.sameBranch[0]!.paths.map(slash).sort(), [slash(f.wt), slash(twin)].sort());
  } finally {
    f.cleanup();
  }
});

test("worktreeOverlapWarning: names the sibling worktree and branch on a hit, null on a miss, and reuses its scan within the TTL", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.wt, "src", "app.ts"), "export const x = 2;\n");
    const now = Date.now();
    const line = await worktreeOverlapWarning(f.main, ["src/app.ts"], { now, ttlMs: 0 });
    assert.ok(line, "a sibling's uncommitted change to the same file warns");
    assert.match(line!, /worktree overlap/);
    assert.ok(slash(line!).includes(slash(f.wt)), "names the sibling worktree path");
    assert.match(line!, /branch feat/);
    assert.match(line!, /advisory/);
    assert.equal(await worktreeOverlapWarning(f.main, ["src/other.ts"], { now, ttlMs: 0 }), null, "a file the sibling did not touch: nothing");

    // From the sibling's side, the main worktree is the sibling.
    writeFileSync(join(f.main, "src", "other.ts"), "export const y = 2;\n");
    assert.match((await worktreeOverlapWarning(f.wt, ["src/other.ts"], { now, ttlMs: 0 })) ?? "", /branch main/);

    // Cached: the sibling commits, but within the TTL the earlier scan answers.
    const warm = await worktreeOverlapWarning(f.main, ["src/app.ts"], { now, ttlMs: 60_000 });
    assert.ok(warm);
    g(f.wt, "commit", "-q", "-am", "feat work");
    assert.ok(await worktreeOverlapWarning(f.main, ["src/app.ts"], { now: now + 1000, ttlMs: 60_000 }), "within the TTL the cache answers");
    assert.equal(await worktreeOverlapWarning(f.main, ["src/app.ts"], { now: now + 120_000, ttlMs: 60_000 }), null, "past the TTL it rescans");

    const prev = process.env.HUNCH_WORKTREE_OVERLAP;
    process.env.HUNCH_WORKTREE_OVERLAP = "0";
    try {
      writeFileSync(join(f.wt, "src", "app.ts"), "export const x = 9;\n");
      assert.equal(await worktreeOverlapWarning(f.main, ["src/app.ts"], { ttlMs: 0 }), null, "the kill switch silences it");
    } finally {
      if (prev === undefined) delete process.env.HUNCH_WORKTREE_OVERLAP; else process.env.HUNCH_WORKTREE_OVERLAP = prev;
    }
  } finally {
    f.cleanup();
  }
});

function runHook(root: string, session: string, file: string, env: Record<string, string> = {}): string {
  return execFileSync(process.execPath, ["--import", tsxLoaderUrl(), CLI, "hook", "--provider", "claude"], {
    cwd: root, encoding: "utf8",
    env: { ...GIT_ENV, HUNCH_PIPELINE: "0", HUNCH_TASK_SELECTION: "", ...env },
    input: JSON.stringify({
      cwd: root, session_id: session, hook_event_name: "PreToolUse", tool_name: "Edit",
      tool_input: { file_path: join(root, file), old_string: "x", new_string: "z" },
    }),
  }).trim();
}

test("pre-edit hook: one advisory line for a file a sibling worktree is changing, empty on a miss, said once per session", { timeout: 120_000 }, () => {
  const f = fixture();
  try {
    const store = new HunchStore(hunchPaths(f.main));
    store.json.ensureDirs();
    store.reindex();
    store.close();
    writeFileSync(join(f.wt, "src", "app.ts"), "export const x = 2;\n");
    const session = `hunch-wt-overlap-${process.pid}-${Date.now()}`;

    assert.equal(runHook(f.main, session, "src/other.ts"), "", "a miss stays silent");
    const hit = runHook(f.main, session, "src/app.ts");
    assert.ok(hit, "a hit produces output");
    const parsed = JSON.parse(hit) as { hookSpecificOutput?: { additionalContext?: string; permissionDecision?: string } };
    const context = parsed.hookSpecificOutput?.additionalContext ?? "";
    assert.match(context, /worktree overlap/);
    assert.ok(slash(context).includes(slash(f.wt)));
    assert.match(context, /branch feat/);
    assert.notEqual(parsed.hookSpecificOutput?.permissionDecision, "deny", "advisory only, never a deny");
    assert.equal(runHook(f.main, session, "src/app.ts"), "", "the same overlap is said once per session");
    assert.equal(runHook(f.main, `${session}-off`, "src/app.ts", { HUNCH_WORKTREE_OVERLAP: "0" }), "", "kill switch");
  } finally {
    f.cleanup();
  }
});

test("hunch workspaces: CHANGED column with overlap counts, and the same in --json", { timeout: 120_000 }, () => {
  const f = fixture();
  try {
    const xdg = join(f.base, "xdg");
    mkdirSync(join(xdg, "hunch"), { recursive: true });
    writeFileSync(join(xdg, "hunch", "machine.json"), JSON.stringify({ id: "mac_0123456789abcdef0123456789abcdef", label: "test-box", created_at: "2026-09-01T00:00:00.000Z" }));
    const store = new HunchStore(hunchPaths(f.main));
    store.json.ensureDirs();
    store.close();
    writeFileSync(join(f.wt, "src", "app.ts"), "export const x = 2;\n");
    writeFileSync(join(f.wt, "src", "more.ts"), "more\n");
    writeFileSync(join(f.main, "src", "app.ts"), "export const x = 3;\n");
    const env = { ...GIT_ENV, HUNCH_PRIVATE_DIR: "", NO_COLOR: "1", XDG_CONFIG_HOME: xdg, HUNCH_WORKSPACE_REFRESH: "0" };

    const text = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), CLI, "workspaces"], { cwd: f.main, encoding: "utf8", env });
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /CHANGED/);
    assert.match(text.stdout, /2 \(1 overlap\)/);
    assert.match(text.stdout, /1 \(here\)/);
    assert.match(text.stdout, /⚠ .*has uncommitted changes to 1 file\(s\) also changed here: src\/app\.ts/);

    const json = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), CLI, "workspaces", "--json"], { cwd: f.main, encoding: "utf8", env });
    assert.equal(json.status, 0, json.stderr);
    const parsed = JSON.parse(json.stdout) as { local_changes: Array<{ path: string; branch: string | null; current: boolean; changed: number | null; overlap: number | null; overlapping: string[] }>; same_branch: unknown[] };
    const sib = parsed.local_changes.find((c) => !c.current)!;
    assert.equal(sib.branch, "feat");
    assert.equal(sib.changed, 2);
    assert.equal(sib.overlap, 1);
    assert.deepEqual(sib.overlapping, ["src/app.ts"]);
    assert.deepEqual(parsed.same_branch, []);
  } finally {
    f.cleanup();
  }
});
