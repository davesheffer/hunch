import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { doctorCard } from "../src/cli/doctorCard.js";
import { plainWords } from "../src/cli/plainError.js";
import { uninstallObstacle } from "../src/integrations/uninstall.js";
import { renderMarkdown, renderSarif, renderText, type CheckReport } from "../src/core/checkreport.js";

/** What a person reads: short when all is well, and only what is wrong when it isn't. */

function project(t: { after(fn: () => void): void }, files: Record<string, string> = {}) {
  const base = tempDir("hunch-plain-"), root = join(base, "shop"), home = join(base, "home");
  t.after(() => cleanupDir(base));
  mkdirSync(root); mkdirSync(home);
  const env = isolatedCliEnv({ HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), HUNCH_PRIVATE_DIR: "", HUNCH_EMBEDDINGS: "off", HUNCH_NO_UPDATE_CHECK: "1", HUNCH_SYNC: "1", NO_COLOR: "1" });
  const put = (file: string, text: string): void => { mkdirSync(join(root, file, ".."), { recursive: true }); writeFileSync(join(root, file), text); };
  const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@test.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: root, env, encoding: "utf8" });
  const hunch = (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env, encoding: "utf8", timeout: 120_000 });
  git("init", "-q", "-b", "main");
  for (const [file, text] of Object.entries({ "package.json": '{"name":"shop","private":true}\n', "src/a.ts": "export const a = 1;\n", ...files })) put(file, text);
  git("add", "-A"); git("commit", "-qm", "start");
  return { root, put, git, hunch };
}
const said = (r: { stdout: string; stderr: string }): string => `${r.stdout}${r.stderr}`;
const lines = (text: string): number => text.trim().split("\n").length;

test("doctor: a few lines when all is well, everything behind --details; else only what is wrong, worst first", { timeout: 300_000 }, (t) => {
  const p = project(t);
  const { hunch } = p;
  assert.equal(hunch("init").status, 0);
  p.git("add", "-A"); p.git("commit", "-qm", "hunch");
  const well = hunch("doctor");
  assert.equal(well.status, 0, said(well));
  assert.match(well.stdout, /^🧠 Hunch \S+ in shop: everything is in order\n {2}✓ memory: .+\n {2}✓ assistants: .*Claude Code.*\n/);
  assert.ok(lines(well.stdout) <= 5, well.stdout);
  const all = hunch("doctor", "--details");
  assert.match(all.stdout, /schema: +v\d/); assert.match(all.stdout, /hooks: +post-commit, post-merge installed/); assert.match(all.stdout, /drift: +✓/);

  p.put(".hunch/decisions/dec_bad.json", '{"id":');
  p.put(".mcp.json", '{ "mcpServers": ');
  rmSync(join(p.root, ".git", "hooks", "post-commit"));
  const ill = hunch("doctor");
  assert.equal(ill.status, hunch("doctor", "--details").status, "the same exit code either way"); assert.equal(ill.status, 1);
  assert.match(ill.stdout, /^🧠 Hunch \S+ in shop: 3 things to put right\n/);
  const at = [/⛔ .*dec_bad\.json can't be read/, /⚠ \.mcp\.json has a typing error, so nothing in it works\n {6}→ correct it, then run hunch init/, /⚠ Hunch's Git hook doesn't run at your commits: post-commit\n {6}→ hunch init/].map((re) => ill.stdout.search(re));
  assert.ok(at.every((i) => i > 0) && at[0]! < at[1]!, ill.stdout);
  assert.doesNotMatch(ill.stdout, /schema:|synthesis|✓/);
});

test("doctor's card puts the worst first, whatever was found first", () => {
  const card = doctorCard("shop", "1.0.0", [{ rank: 4, what: "small", todo: "later" }, { rank: 1, what: "lost.", todo: "now" }], ["✓ memory: 1 rule"]);
  assert.equal(card, "🧠 Hunch 1.0.0 in shop: 2 things to put right\n  ⛔ lost\n      → now\n  · small\n      → later\nEvery check: hunch doctor --details");
});

test("uninstall says in short what went and what stayed; hunch init alone brings Hunch back", { timeout: 300_000 }, (t) => {
  const p = project(t);
  const { hunch } = p;
  assert.equal(hunch("init").status, 0);
  const gone = hunch("uninstall");
  assert.equal(gone.status, 0, said(gone));
  assert.match(gone.stdout, /✓ Taken out: the instructions for your assistants, the assistant settings, the Git hooks\./);
  assert.match(gone.stdout, /memory is kept in \.hunch\//); assert.match(gone.stdout, /To use it again: hunch init$/m);
  assert.ok(lines(gone.stdout) <= 6, gone.stdout);

  assert.match(said(hunch("why", "src/a.ts")), /To use it again, run `hunch init`\./);
  assert.ok(existsSync(join(p.root, ".hunch-removed")), "only init takes the no back");
  const refused = hunch("init", "--firmness", "loud");
  assert.equal(refused.status, 1); assert.ok(existsSync(join(p.root, ".hunch-removed")), "a refused init changes nothing");
  const back = hunch("init");
  assert.equal(back.status, 0, said(back)); assert.match(back.stdout, /back in this project: \.hunch-removed is gone/);
  assert.equal(existsSync(join(p.root, ".hunch-removed")), false);
  assert.match(readFileSync(join(p.root, "CLAUDE.md"), "utf8"), /HUNCH:START/);

  assert.match(hunch("uninstall", "--details").stdout, /✓ deleted \.claude\/commands\/hunch-why\.md/);
  // The plugin's "no" is the same file.
  writeFileSync(join(p.root, ".hunch-removed"), "No Hunch in this project, said on 2026-01-02.\n");
  assert.equal(hunch("init", "--no-index").status, 0); assert.equal(existsSync(join(p.root, ".hunch-removed")), false);
});

test("uninstall names what really stands in the way", { timeout: 120_000 }, (t) => {
  const f = (code?: string) => [{ path: "x", error: "e", ...(code ? { code } : {}) }];
  const here = tempDir("hunch-obstacle-");
  t.after(() => cleanupDir(here));
  assert.match(uninstallObstacle("/p", f("EROFS")), /\/p is read-only/);
  assert.match(uninstallObstacle(join(here, "gone"), f("EACCES")), /no permission/, "a folder that can't be written to");
  assert.match(uninstallObstacle(here, f("EPERM")), /open, or they belong to another user/, "the folder can be written to");
  assert.match(uninstallObstacle(here, f("EBUSY")), /Close your editor/);
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  const p = project(t);
  const { hunch } = p;
  assert.equal(hunch("init", "--no-index").status, 0);
  chmodSync(p.root, 0o555);
  try {
    const r = hunch("uninstall");
    assert.equal(r.status, 1); assert.match(said(r), /nothing was changed/); assert.match(said(r), /no permission/); assert.doesNotMatch(said(r), /EACCES|hunch mcp|editor/);
  } finally { chmodSync(p.root, 0o755); }
});

test("a project whose hooks belong to husky: sync names the file that lacks Hunch's lines, before anything waits", { timeout: 300_000 }, (t) => {
  const p = project(t, { "package.json": '{"name":"shop","private":true,"devDependencies":{"husky":"^9.0.0"}}\n', ".husky/pre-commit": "true\n" });
  const { hunch } = p;
  const init = hunch("init");
  assert.equal(init.status, 0, said(init));
  assert.match(hunch("sync").stdout, /Needs you:\n {2}• Hunch doesn't run at your commits yet, .*hunch init prints the lines to add to \.husky[\\/]pre-commit/);
  assert.match(hunch("doctor").stdout, /Git hooks don't run at your commits: .*pre-commit\n {6}→ hunch init, and add the lines it prints/);
  const snippet = /add this to \.husky.pre-commit yourself:\n([^]*?# <<< hunch pre-commit <<<)/.exec(init.stdout)?.[1]?.replace(/^ {6}/gm, "");
  assert.ok(snippet, init.stdout);
  p.put(".husky/pre-commit", `true\n${snippet}\n`);
  assert.doesNotMatch(hunch("sync").stdout, /at your commits/);
});

test("import-adr says which documents changed and which didn't", { timeout: 300_000 }, (t) => {
  const adr = (n: number, what: string): string => `# ${n}. Use ${what}\n\nDate: 2025-01-0${n}\n\n## Status\n\nAccepted\n\n## Context\n\nBecause.\n\n## Decision\n\nWe use ${what}.\n`;
  const p = project(t, { "docs/adr/0001-one.md": adr(1, "one"), "docs/adr/0002-two.md": adr(2, "two") });
  const { hunch } = p;
  assert.match(hunch("import-adr").stdout, /imported 2 ADR\(s\) from docs\/adr \(2 new; /);
  const again = hunch("import-adr").stdout;
  assert.match(again, /✓ nothing changed: the memory already has all 2 ADRs from docs\/adr/); assert.doesNotMatch(again, /updated|next commit/);
  p.put("docs/adr/0001-one.md", adr(1, "one").replace("We use one", "We use only one"));
  assert.match(hunch("import-adr").stdout, /\(1 updated, 1 unchanged; /);
  const file = hunch("import-adr", "docs/adr/0001-one.md");
  assert.equal(file.status, 1); assert.equal(file.stderr, "error: docs/adr/0001-one.md is a file, and import-adr reads a folder: hunch import-adr docs/adr\n");
});

test("why a blocking rule only reminds is said in words, the same in every report", () => {
  const report = (downgrade: "stale" | "low-confidence"): CheckReport => ({
    fileCount: 1, strict: true, near: [], regressions: [], vetoes: [], redundant: [], strictBlockers: 0, regBlocking: 0, vetoBlocking: 0,
    direct: [{ id: "con_x", severity: "blocking", statement: "X", rationale: "", files: ["a.ts"], strictBlocks: false, downgrade }],
  });
  for (const render of [renderText, renderMarkdown, (r: CheckReport) => renderSarif(r, "1.0.0")]) {
    assert.match(render(report("stale")), /only a reminder: its files have changed since it was last confirmed/);
    assert.match(render(report("low-confidence")), /only a reminder: nobody has confirmed this rule yet/);
    assert.doesNotMatch(render(report("stale")), /\(advisory|stale/);
  }
});

test("a mistyped file gets one plain sentence, never the system's own words", { timeout: 300_000 }, (t) => {
  assert.equal(plainWords("could not read it: EISDIR: illegal operation on a directory, read"), "could not read it: that is a folder, and a file is needed");
  assert.equal(plainWords("spawnSync npm ENOENT"), "npm can't be found on this computer");
  assert.equal(plainWords("the rule says ENOENT"), "the rule says ENOENT");
  const p = project(t);
  const { hunch } = p;
  assert.equal(hunch("init", "--no-index").status, 0);
  for (const args of [["eval", "--file", "nofile.json"], ["review", "--confirm-file", "nofile.txt"], ["policy", "corpus", "pol_x", "--import", "nofile.json"], ["import-hld", "nofile.md"], ["import-adr", "nofile"], ["specs", "--mark", "nofile.md"], ["why", "nofile.ts"], ["derive-rules", "nofile.md"]]) {
    const r = hunch(...args);
    assert.match(said(r), /nofile/, args.join(" ")); assert.doesNotMatch(said(r), /ENOENT|EISDIR|ENOTDIR|\n\s+at /, args.join(" "));
  }
  const made = hunch("new", "decision", "--title", "One basket", "--text", "One basket for each customer.", "--file", "src/nofile.ts", "--file", "src/a.ts");
  assert.equal(made.status, 0, said(made)); assert.match(made.stdout, /there is no src\/nofile\.ts here yet/);
});
