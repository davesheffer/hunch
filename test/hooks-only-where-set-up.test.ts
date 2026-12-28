import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { ensureCloneExclude } from "../src/integrations/gitignore.js";
import { mcpInstructions } from "../src/mcp/server.js";
import { foreignHookLanguage, hookReport, installPostCommitHook, installPostCheckoutHook, installPostMergeHook, installPreCommitHook, preCommitFoldMissing, refreshGitHooks } from "../src/integrations/hooks.js";

/** Git hooks belong to the clone or the machine, Hunch belongs to a branch: a hook that fires where
 *  nobody set Hunch up does nothing, and Hunch's own files never reach a commit. */
const TSX = join(process.cwd(), "node_modules/tsx/dist/cli.mjs");
const CLI = join(process.cwd(), "src/cli/index.ts");
const MARK_COUNT = (text: string): number => text.split("# >>> hunch").length - 1;

function bed() {
  const dir = tempDir("hunch-set-up-here-");
  const home = join(dir, "home"), bin = join(dir, "bin"), ran = join(dir, "ran.log");
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(bin);
  // A stand-in Hunch for the hook tests: notes that it was started.
  const fake = join(bin, "hunch");
  writeFileSync(fake, `#!/bin/sh\necho "$(pwd) $*" >> "${ran}"\n`);
  chmodSync(fake, 0o755);
  const env = isolatedCliEnv({
    HUNCH_PRIVATE_DIR: "", HUNCH_EMBEDDINGS: "off", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_SYNC: "", HOME: home, USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, ".config"), GIT_CONFIG_NOSYSTEM: "1", NO_COLOR: "1", PATH: "/usr/bin:/bin",
  });
  delete env.HUNCH_SYNC;
  const run = (cwd: string, cmd: string, args: string[]) => {
    const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 120_000 });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const git = (cwd: string, ...args: string[]): string => {
    const r = run(cwd, "git", ["-c", "user.name=F", "-c", "user.email=f@example.invalid", ...args]);
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.out}`);
    return r.out;
  };
  const write = (file: string, text: string): void => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  const repo = (name: string): string => {
    const root = join(dir, name);
    write(join(root, "src/a.ts"), "export const a = 1;\n");
    git(root, "init", "-q", "-b", "main");
    git(root, "add", "-A");
    git(root, "commit", "-qm", "feat: a");
    return root;
  };
  const hunch = (cwd: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [TSX, CLI, ...args], { cwd, env, encoding: "utf8", timeout: 120_000 });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return {
    dir, home, ran, git, write, repo, run, hunch,
    /** What the stand-in was started for, once background jobs had time to start. */
    started: (): string => { spawnSync("sleep", ["0.3"]); return existsSync(ran) ? readFileSync(ran, "utf8") : ""; },
    installAll: (root: string): void => {
      installPostCommitHook(root, fake); installPreCommitHook(root, fake); installPostMergeHook(root, fake); installPostCheckoutHook(root, fake);
    },
    commit: (root: string, file: string): void => { write(join(root, file), "export const b = 1;\n"); git(root, "add", "-A"); git(root, "commit", "-qm", `feat: ${file}`); },
    cleanup: () => cleanupDir(dir),
  };
}

const posix = { skip: process.platform === "win32" };

test("git hooks start nothing on a branch without Hunch, and work again on the one that has it", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.git(root, "checkout", "-qb", "try");
    b.write(join(root, ".hunch/manifest.json"), "{}\n");
    b.installAll(root);
    b.commit(root, "src/b.ts");
    assert.match(b.started(), /check --staged[\s\S]*sync --from-hook/);
    b.write(join(root, ".hunch/hunch.sqlite"), "left behind\n");
    ensureCloneExclude(root);
    writeFileSync(b.ran, "");
    b.git(root, "checkout", "-q", "main");
    b.commit(root, "src/c.ts");
    b.git(root, "merge", "-q", "--no-edit", "-s", "ours", "try");
    assert.equal(b.started(), "");
    assert.doesNotMatch(b.git(root, "log", "--name-only", "--format=", "main", "--not", "try"), /hunch/);
    b.git(root, "checkout", "-q", "try");
    assert.match(b.started(), /workspaces snapshot/);
  } finally { b.cleanup(); }
});

test("hooks keep working where memory lives only in an overlay, in linked worktrees too", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.installAll(root);
    b.write(join(root, ".git/hunch/local.json"), JSON.stringify({ privateDir: join(b.dir, "overlay") }));
    b.commit(root, "src/b.ts");
    assert.match(b.started(), /sync --from-hook/);
    writeFileSync(b.ran, "");
    const linked = join(b.dir, "linked");
    b.git(root, "worktree", "add", "-q", "-b", "side", linked);
    b.commit(linked, "src/c.ts");
    assert.match(b.started(), /linked sync --from-hook/);
  } finally { b.cleanup(); }
});

test("with an overlay, a commit on a branch without Hunch is captured there and leaves nothing here", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    const overlay = join(b.dir, "overlay");
    assert.equal(b.hunch(root, "private", overlay).status, 0);
    const linked = join(b.dir, "linked");
    b.git(root, "worktree", "add", "-q", "-b", "side", linked);
    b.commit(linked, "src/feature.ts");
    const r = b.hunch(linked, "sync", "--from-hook", "--private");
    assert.equal(r.status, 0, r.out);
    assert.ok(readdirSync(join(overlay, ".hunch", "decisions")).length > 0, r.out);
    assert.equal(b.git(linked, "status", "--porcelain", "-uall"), "");
  } finally { b.cleanup(); }
});

test("a machine-wide hooks folder: init says so, and other repositories stay untouched", posix, () => {
  const b = bed();
  try {
    b.write(join(b.home, "ghooks/.keep"), "");
    b.run(b.dir, "git", ["config", "--global", "core.hooksPath", join(b.home, "ghooks")]);
    const root = b.repo("r"), other = b.repo("other");
    const init = b.hunch(root, "init");
    assert.equal(init.status, 0, init.out);
    assert.match(init.out, /ghooks\) is shared with other repositories/);
    b.commit(other, "src/b.ts");
    // A hook an earlier release wrote has no check of its own: the command it starts does.
    const old = spawnSync(process.execPath, [TSX, CLI, "sync", "--from-hook", "--quiet"], { cwd: other, encoding: "utf8", env: { ...process.env, HOME: b.home, HUNCH_PRIVATE_DIR: "" } });
    assert.equal(old.status, 0, old.stderr);
    spawnSync("sleep", ["0.5"]);
    assert.deepEqual(readdirSync(other).sort(), [".git", "src"]);
    assert.match(b.hunch(root, "uninstall", "--dry-run").out, /gone there too/);
  } finally { b.cleanup(); }
});

test("Hunch's local files stay out of commits on every branch; uninstall --purge takes the block back", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    const exclude = join(root, ".git/info/exclude");
    const mine = readFileSync(exclude, "utf8") + "my-notes/";
    writeFileSync(exclude, mine);
    b.git(root, "checkout", "-qb", "try");
    assert.equal(b.hunch(root, "init").status, 0);
    const once = readFileSync(exclude, "utf8");
    assert.ok(once.startsWith(`${mine}\n`));
    assert.match(once, /^\.hunch\/symbols\/$/m);
    b.git(root, "add", "-A");
    b.git(root, "commit", "-qm", "chore: hunch");
    b.git(root, "checkout", "-q", "main");
    assert.ok(existsSync(join(root, ".hunch/hunch.sqlite")), "ignored files stay on disk");
    assert.doesNotMatch(b.git(root, "status", "--porcelain", "-uall"), /sqlite|hunch-cache|symbols|edges/);
    b.git(root, "checkout", "-q", "try");
    assert.equal(b.hunch(root, "init").status, 0);
    assert.equal(readFileSync(exclude, "utf8"), once, "a second run changes nothing");
    assert.equal(b.hunch(root, "uninstall", "--purge").status, 0);
    assert.equal(readFileSync(exclude, "utf8"), `${mine}\n`);
  } finally { b.cleanup(); }
});

test("update takes an index an earlier release committed out of git, and keeps the file", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.write(join(root, ".hunch/hunch.sqlite"), "db\n");
    b.git(root, "add", "-A"); b.git(root, "commit", "-qm", "oops");
    const r = b.hunch(root, "integrations", "repair-pins");
    assert.match(r.out, /removed Hunch's local files from the git index.*\.hunch\/hunch\.sqlite/);
    assert.equal(b.git(root, "ls-files", ".hunch"), "");
    assert.ok(existsSync(join(root, ".hunch/hunch.sqlite")));
  } finally { b.cleanup(); }
});

test("a hook in another language is left untouched in every hook, and one broken earlier is repaired", posix, () => {
  assert.equal(foreignHookLanguage("#!/usr/bin/env -S bash -e\n"), null);
  assert.equal(foreignHookLanguage("echo hi\n"), null);
  assert.equal(foreignHookLanguage("#!/usr/bin/env -S node --no-warnings\n"), "a node script");
  assert.equal(foreignHookLanguage("\x7fELF\0\0"), "a compiled program");
  const b = bed();
  try {
    const root = b.repo("r");
    b.write(join(root, ".hunch/manifest.json"), "{}\n");
    const python = "#!/usr/bin/env python3\nprint('lint ok')\n";
    const files = ["pre-commit", "post-commit", "post-merge", "post-checkout"].map((n) => join(root, ".git/hooks", n));
    const put = (extra = ""): void => { for (const f of files) { writeFileSync(f, python + extra); chmodSync(f, 0o755); } };
    put();
    const installs = [installPreCommitHook(root, "hunch"), installPostCommitHook(root, "hunch"), installPostMergeHook(root, "hunch"), installPostCheckoutHook(root, "hunch")];
    for (const [i, h] of installs.entries()) {
      assert.equal(readFileSync(files[i]!, "utf8"), python);
      assert.equal(h.action, "unreachable");
      assert.match(h.reason!, /is a python3 script/);
      assert.match(h.snippet!, /\.own/);
      assert.equal(h.snippet!.split("#!/bin/sh").length, 2);
    }
    // The pasted wrapper runs both.
    const wrapped = installs[0]!.snippet!.split("\n").slice(1).join("\n");
    writeFileSync(`${files[0]}.own`, python); chmodSync(`${files[0]}.own`, 0o755);
    writeFileSync(files[0]!, `${wrapped}\n`);
    assert.equal(hookReport(root).preCommit.state, "installed");
    assert.match(b.run(root, "sh", [files[0]!]).out, /lint ok/);
    // What earlier releases did to it.
    const block = wrapped.slice(wrapped.indexOf("# >>> hunch"));
    put(`${block}\n`);
    assert.equal(hookReport(root).preCommit.state, "unreachable");
    assert.match(refreshGitHooks(root, "hunch").join("\n"), /pre-commit \(it is a python3 script: took out the lines that broke it/);
    assert.equal(readFileSync(files[0]!, "utf8"), python);
    assert.equal(MARK_COUNT(readFileSync(files[0]!, "utf8")), 0);
  } finally { b.cleanup(); }
});

test("a plain init keeps the strict guard and auto-commit off, and says which is which", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    const hook = (name: string): string => readFileSync(join(root, ".git/hooks", name), "utf8");
    b.hunch(root, "init", "--enforce-strict", "--no-auto-commit");
    const again = b.hunch(root, "init");
    assert.match(again.out, /pre-commit guard \(strict\) \(auto-commit off/);
    assert.match(hook("pre-commit"), /check --staged --strict \|\| exit/);
    assert.doesNotMatch(hook("post-commit"), /--commit /);
    const { hunch } = b;
    const back = hunch(root, "init", "--no-enforce-strict", "--auto-commit");
    assert.match(back.out, /pre-commit guard \(advisory\) \(Hunch makes no commits of its own/);
    assert.doesNotMatch(hook("pre-commit"), /--strict/);
    assert.match(hook("post-commit"), /--commit /);
  } finally { b.cleanup(); }
});

test("with only Claude Code here, init writes only its files and says how to add the others", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    const init = b.hunch(root, "init");
    assert.match(init.out, /not configured: Cursor, .*--all-assistants/);
    for (const d of [".cursor", ".vscode", ".codex", ".windsurf", ".agents"]) assert.ok(!existsSync(join(root, d)), d);
    assert.ok(existsSync(join(root, ".mcp.json")) && existsSync(join(root, "AGENTS.md")));
    mkdirSync(join(root, ".cursor"));
    b.hunch(root, "init");
    assert.ok(existsSync(join(root, ".cursor/mcp.json")), "a project that uses another gets it");
    assert.ok(!existsSync(join(root, ".windsurf")));
  } finally { b.cleanup(); }
});

test("a store another command made, or an interrupted init, still gets the quiet start", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.hunch(root, "firmness", "firm");
    b.hunch(root, "index");
    b.hunch(root, "init");
    const config = JSON.parse(readFileSync(join(root, ".hunch/config.json"), "utf8"));
    assert.deepEqual([config.firmness, config.auto_commit, config.index], ["firm", "next-commit", "local"]);
    // A repository an older release set up, where nobody chose: its memory joins the next commit, and its graph, which git does not hold, stays out of git.
    const old = b.repo("old");
    b.write(join(old, ".hunch/config.json"), '{"firmness":"advisory"}\n');
    b.write(join(old, "CLAUDE.md"), readFileSync(join(root, "CLAUDE.md"), "utf8"));
    b.git(old, "add", "-A"); b.git(old, "commit", "-qm", "hunch");
    assert.match(b.hunch(old, "init").out, /changed: Hunch made a commit of its own.*[\s\S]*memory rides your next commit/);
    const kept = JSON.parse(readFileSync(join(old, ".hunch/config.json"), "utf8"));
    assert.deepEqual([kept.firmness, kept.auto_commit, kept.index], ["advisory", "next-commit", "local"]);
  } finally { b.cleanup(); }
});

test("a file that can't be edited: init finishes the rest and says what is missing", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.write(join(root, ".claude/settings.json"), "{ \"hunch\" broken");
    const init = b.hunch(root, "init");
    assert.equal(init.status, 1);
    assert.match(init.out, /partly set up/);
    assert.match(init.out, /not set up, because a file can't be edited[^\n]*everything else is done[^\n]*\n\s+Claude Code hooks: /);
    assert.ok(existsSync(join(root, "AGENTS.md")));
    assert.equal(readFileSync(join(root, ".claude/settings.json"), "utf8"), "{ \"hunch\" broken");
    const removal = b.hunch(root, "uninstall");
    assert.equal(removal.status, 1);
    assert.doesNotMatch(removal.out, /deleted|✓/);
    const bad = b.repo("bad");
    b.write(join(bad, ".hunch/config.json"), "{ \"hunch\" broken");
    const refused = b.hunch(bad, "init");
    assert.equal(refused.status, 1);
    assert.match(refused.out, /nothing was set up or changed/);
    assert.deepEqual(readdirSync(bad).sort(), [".git", ".hunch", "src"]);
    assert.deepEqual(readdirSync(join(bad, ".hunch")), ["config.json"]);
  } finally { b.cleanup(); }
});

test("an ignored .claude folder: init does not ask to commit what git ignores", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.write(join(root, ".gitignore"), ".claude/\n");
    assert.doesNotMatch(b.hunch(root, "init").out, /hunch-hook-launch\.cjs: commit it/);
  } finally { b.cleanup(); }
});

test("a failing check above Hunch's lines still stops the commit; a mid-file block does not", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r"), hook = join(root, ".git/hooks/pre-commit");
    const status = (text: string): number | null => {
      writeFileSync(hook, text);
      chmodSync(hook, 0o755);
      installPreCommitHook(root, "/bin/true");
      return b.run(root, hook, []).status;
    };
    assert.equal(status("#!/bin/sh\necho lint\nfalse\n"), 1);
    assert.equal(status("#!/bin/sh\necho lint\n"), 0);
    // Someone's own lines after ours decide, also under `set -e`.
    writeFileSync(hook, "#!/bin/sh\nset -e\n[ -f nope ] && echo x\n");
    installPreCommitHook(root, "/bin/true");
    writeFileSync(hook, `${readFileSync(hook, "utf8")}echo done\n`);
    assert.equal(b.run(root, hook, []).status, 0);
  } finally { b.cleanup(); }
});

const LEFTHOOK = '#!/bin/sh\n\ncall_lefthook()\n{\n  lefthook "$@"\n}\n\ncall_lefthook run "pre-commit" "$@"\n';

test("lefthook's generated hook is left alone; its config takes the lines, and an appended block stays current", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r"), hook = join(root, ".git/hooks/pre-commit"), config = join(root, "lefthook.yml");
    b.write(hook, LEFTHOOK);
    b.write(config, "pre-commit:\n  commands:\n    lint:\n      run: true\n");
    const h = installPreCommitHook(root, "hunch");
    assert.deepEqual([h.action, h.manager, h.path], ["managed-elsewhere", "lefthook", config]);
    assert.equal(readFileSync(hook, "utf8"), LEFTHOOK);
    assert.equal(hookReport(root).preCommit.state, "missing");
    assert.equal(preCommitFoldMissing(root), true);
    writeFileSync(config, h.snippet!.split("\n").map((l) => l.startsWith("# under") ? "pre-commit:" : l).join("\n"));
    assert.equal(hookReport(root).preCommit.state, "installed");
    assert.equal(preCommitFoldMissing(root), false);
    assert.equal(installPreCommitHook(root, "hunch").action, "unchanged");
    b.write(join(root, ".git/hooks/post-merge"), LEFTHOOK.replace('"pre-commit"', '"post-merge"'));
    assert.equal(installPostMergeHook(root, "hunch").snippet!.split("commands:").length, 2, "both halves under one key");
    // What an earlier release appended still runs, so it is updated rather than doubled.
    writeFileSync(config, "pre-commit:\n  commands: {}\n");
    writeFileSync(hook, `${LEFTHOOK}# >>> hunch pre-commit (constraint guard) >>>\nhunch check --staged || true\n# <<< hunch pre-commit <<<\n`);
    assert.equal(installPreCommitHook(root, "hunch").action, "updated");
    assert.equal(preCommitFoldMissing(root), false);
  } finally { b.cleanup(); }
});

test("a hook manager owns pre-commit: a first init makes no commits of its own, and a lost hook is told to the assistant", posix, () => {
  const b = bed();
  try {
    const root = b.repo("r");
    b.write(join(root, ".git/hooks/pre-commit"), "#!/usr/bin/env bash\n# File generated by pre-commit: https://pre-commit.com\nexec pre-commit \"$@\"\n");
    const first = b.hunch(root, "init");
    assert.match(first.out, /makes no commits of its own; memory waits in \.hunch\/ until you add the pre-commit lines below/);
    assert.equal(JSON.parse(readFileSync(join(root, ".hunch/config.json"), "utf8")).auto_commit, "next-commit");
    const told = /not reaching this repository's commits/;
    assert.doesNotMatch(mcpInstructions(root), told, "nothing waits yet");
    b.write(join(root, ".hunch-cache/held-captures.json"), '{"version":1,"entries":{}}');
    assert.match(mcpInstructions(root), told);
    writeFileSync(join(root, ".git/hooks/pre-commit"), "#!/bin/sh\n");
    installPreCommitHook(root, "hunch");
    assert.doesNotMatch(mcpInstructions(root), told);
  } finally { b.cleanup(); }
});
