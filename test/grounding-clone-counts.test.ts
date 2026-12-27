import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/mcp/server.js";
import { tempStore, mkConstraint } from "./helpers.js";
import { cleanupDir, isolatedCliEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import type { HunchStore } from "../src/store/hunchStore.js";
import { renderHunchSection } from "../src/integrations/claudemd.js";
import { refreshExistingGrounding, refreshCommittableGrounding, takeGroundingSkipNotice } from "../src/integrations/providers.js";

const git = (cwd: string | null, ...args: string[]): void => {
  execFileSync("git", [...(cwd ? ["-C", cwd] : []), "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
};

/** A repo whose committed docs hold a block rendered from `docStore`, cloned to a separate checkout. */
function fixture(t: { after: (fn: () => void) => void }, trackHunch: boolean | "constraints-only", docConstraints: number, extra?: (s: HunchStore) => void) {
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
    if (trackHunch === "constraints-only") writeFileSync(join(origin, ".gitignore"), ".hunch/decisions/\n");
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
  const skipped: string[] = [];
  assert.deepEqual(refreshExistingGrounding(clone, small.store, { skipped }), []);
  assert.deepEqual(skipped.sort(), ["AGENTS.md", "CLAUDE.md"]);
  takeGroundingSkipNotice();
  assert.deepEqual(refreshCommittableGrounding(clone, small.store), []);
  assert.match(takeGroundingSkipNotice(clone) ?? "", /kept CLAUDE\.md, AGENTS\.md/, "the auto-commit path reports its skip too");
  assert.equal(claude(clone), before);
});

test("the counts are dated, not claimed for this checkout", (t) => {
  const text = claude(fixture(t, false, 2));
  assert.match(text, /When this file was last written, its memory held \*\*\d+ decisions/);
  assert.doesNotMatch(text, /It holds \*\*/);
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

const decision = (id: string) => ({
  id, title: id, topic: null, status: "accepted", context: "", decision: id, consequences: [], alternatives_rejected: [],
  related_components: [], related_files: [], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
  provenance: { source: "human", confidence: 1, evidence: [] }, date: "2026-01-01T00:00:00Z",
}) as never;
const withDecisions = (s: HunchStore): void => { for (const n of [1, 2]) s.json.put("decisions", decision(`dec_clone674_${n}`)); };

test("ignored decisions under a partly tracked .hunch/ keep their committed count", (t) => {
  const clone = fixture(t, "constraints-only", 1, withDecisions);
  const local = tempStore();
  t.after(local.cleanup);
  local.store.json.put("constraints", mkConstraint({ id: "con_clone674_0", statement: "C674_0", severity: "blocking" }));
  const before = claude(clone);
  assert.match(countsOf(before), /2 decisions/);
  const skipped: string[] = [];
  assert.deepEqual(refreshExistingGrounding(clone, local.store, { skipped }), []);
  assert.deepEqual(skipped.sort(), ["AGENTS.md", "CLAUDE.md"]);
  assert.deepEqual(refreshCommittableGrounding(clone, local.store), []);
  assert.equal(claude(clone), before);
});

test("a tracked kind still lowers its count when only another kind is ignored", (t) => {
  const clone = fixture(t, "constraints-only", 2, withDecisions);
  const local = tempStore();
  t.after(local.cleanup);
  withDecisions(local.store);
  assert.ok(refreshExistingGrounding(clone, local.store).includes("CLAUDE.md"));
  assert.match(countsOf(claude(clone)), /2 decisions.* 0 constraints/);
});

test("the skip notice names an unreadable record file, and is given once", (t) => {
  const clone = fixture(t, false, 1);
  const local = tempStore();
  t.after(local.cleanup);
  local.store.json.ensureDirs();
  const dir = join(local.store.publicRoot, ".hunch", "constraints");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "con_broken674.json"), "{ not json");
  writeFileSync(join(dir, "con_huge674.json"), " ".repeat(8 * 1024 * 1024 + 1));
  writeFileSync(join(dir, "con_invalid674.json"), JSON.stringify({ id: "con_invalid674" }));
  takeGroundingSkipNotice();
  refreshExistingGrounding(clone, local.store);
  const notice = takeGroundingSkipNotice(clone) ?? "";
  assert.match(notice, /kept CLAUDE\.md, AGENTS\.md unchanged/);
  assert.match(notice, /could not be read: \.hunch\/constraints\/con_broken674\.json, \.hunch\/constraints\/con_huge674\.json, \.hunch\/constraints\/con_invalid674\.json;/);
  assert.equal(takeGroundingSkipNotice(clone), null);
});

function cliIn(t: { after: (fn: () => void) => void }, clone: string) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "hunch-clone674-home-")));
  t.after(() => cleanupDir(home));
  const env = isolatedCliEnv({ HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, "cfg"), HUNCH_NO_UPDATE_CHECK: "1", HUNCH_PRIVATE_DIR: "", NO_COLOR: "1", CI: "1" });
  return (args: string[], input = "") => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: clone, encoding: "utf8", env, input, timeout: 120_000 });
}

test("CLI: hunch init in a fresh clone keeps the committed counts and says so", (t) => {
  const clone = fixture(t, false, 2);
  const before = claude(clone);
  const agents = readFileSync(join(clone, "AGENTS.md"), "utf8");
  const r = cliIn(t, clone)(["init", "--all-assistants"]);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(claude(clone), before);
  assert.equal(readFileSync(join(clone, "AGENTS.md"), "utf8"), agents);
  assert.ok(existsSync(join(clone, ".cursor", "rules", "hunch.mdc")), "an absent doc is still created");
  assert.match(r.stderr, /kept the committed record counts in CLAUDE\.md, .*AGENTS\.md.*--force/);
  assert.equal(countsOf(readFileSync(join(clone, ".cursor", "rules", "hunch.mdc"), "utf8")), countsOf(before), "a created doc shows the counts the others keep");
});

test("CLI: hunch init in a linked worktree does not advise a refresh that refuses to run there", (t) => {
  const clone = fixture(t, false, 2);
  const linked = join(clone, "..", "linked");
  git(clone, "worktree", "add", "-q", "-b", "linked", linked);
  const r = cliIn(t, linked)(["init"]);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stderr, /kept the committed record counts in CLAUDE\.md.*run `hunch grounding --refresh` in the main checkout\./);
  assert.doesNotMatch(r.stderr, /--force/);
});

test("CLI: hunch init in a fresh clone replaces old prose but keeps counts and rules", (t) => {
  const clone = fixture(t, false, 2);
  const committed = claude(clone);
  const old = committed.replace(/<!-- hunch:template \d+ -->/, "<!-- hunch:template 2 -->\nOUTDATED PROSE")
    .replace(/When this file was last written, its memory held (\*\*.*?\*\*);[^\n]*? has fewer\./, "It holds $1.");
  assert.match(old, /OUTDATED PROSE[^]*It holds \*\*/);
  writeFileSync(join(clone, "CLAUDE.md"), old);
  const r = cliIn(t, clone)(["init"]);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.doesNotMatch(claude(clone), /OUTDATED PROSE|hunch:template 2 /, "the new prose is written");
  assert.match(claude(clone), /When this file was last written, its memory held \*\*/);
  assert.equal(countsOf(claude(clone)), countsOf(committed));
  assert.match(claude(clone), /C674_0/, "the rules this clone lacks are not dropped");
  assert.match(claude(clone), /C674_1/);
});

test("CLI: hunch init lets the local record decide a rule the clone holds, and keeps the others", (t) => {
  const clone = fixture(t, false, 4);
  const dir = join(clone, ".hunch", "constraints");
  mkdirSync(dir, { recursive: true });
  const put = (c: ReturnType<typeof mkConstraint>) => writeFileSync(join(dir, `${c.id}.json`), JSON.stringify(c));
  put(mkConstraint({ id: "con_clone674_0", statement: "C674_0", severity: "blocking", status: "retired" }));
  put(mkConstraint({ id: "con_clone674_1", statement: "C674_CHANGED", severity: "blocking" }));
  const r = cliIn(t, clone)(["init"]);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const text = claude(clone);
  assert.doesNotMatch(text, /C674_0/, "retired here");
  assert.doesNotMatch(text, /C674_1/, "reworded here");
  assert.match(text, /C674_CHANGED/);
  assert.match(text, /C674_2/, "a rule this clone lacks is kept");
  assert.match(text, /C674_3/);
  assert.match(countsOf(text), /4 constraints/);
});

test("an ignore rule that names record files makes the kind untracked", (t) => {
  const clone = fixture(t, "constraints-only", 1, withDecisions);
  writeFileSync(join(clone, ".gitignore"), ".hunch/decisions/dec_*.json\n");
  const local = tempStore();
  t.after(local.cleanup);
  local.store.json.put("constraints", mkConstraint({ id: "con_clone674_0", statement: "C674_0", severity: "blocking" }));
  assert.deepEqual(refreshExistingGrounding(clone, local.store), []);
  // A rule that names none but this file is only visible through an existing record.
  writeFileSync(join(clone, ".gitignore"), ".hunch/decisions/team-*.json\n");
  mkdirSync(join(clone, ".hunch", "decisions"));
  writeFileSync(join(clone, ".hunch", "decisions", "team-a.json"), "{}\n");
  assert.deepEqual(refreshExistingGrounding(clone, local.store), []);
  takeGroundingSkipNotice();
});

test("CLI: a capture command reports a kept doc once on stderr; the agent hook stays silent", (t) => {
  const clone = fixture(t, false, 3);
  const run = cliIn(t, clone);
  const r = run(["record-constraint", "Keep the parser pure", "--scope", "src/**"]);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(r.stderr.split("grounding: kept ").length - 1, 1, r.stderr);
  assert.doesNotMatch(r.stdout, /grounding: kept/);
  assert.match(countsOf(claude(clone)), /3 constraints/);
  const hook = run(["hook"], JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "s674", cwd: clone, prompt: "add a parser" }));
  assert.equal(hook.status, 0, `${hook.stdout}${hook.stderr}`);
  assert.doesNotMatch(`${hook.stdout}${hook.stderr}`, /grounding: kept/);
});

test("MCP: a capture result reports a kept doc once per server", async (t) => {
  const clone = fixture(t, false, 5);
  mkdirSync(join(clone, ".hunch"), { recursive: true });
  writeFileSync(join(clone, ".hunch", "local.json"), JSON.stringify({ autoCommit: false }));
  const server = buildServer(clone);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(serverT), client.connect(clientT)]);
  const capture = async (rule: string): Promise<string> => {
    const res = await client.callTool({ name: "hunch_record_correction", arguments: { rule, severity: "warning" } });
    return (res.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
  };
  let first: string, second: string;
  try {
    first = await capture("never parse twice");
    second = await capture("never print from the parser");
  } finally { await client.close(); } // releases the server's store before the clone is removed
  assert.match(first, /\n\n⚠ grounding: kept CLAUDE\.md, AGENTS\.md unchanged[^\n]*--refresh --force`\.$/, `the notice ends the result: ${first}`);
  assert.match(second, /constraint con_/, second);
  assert.doesNotMatch(second, /grounding: kept/);
  assert.match(countsOf(claude(clone)), /5 constraints/);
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
  assert.match(skip.stderr, /kept CLAUDE\.md, AGENTS\.md unchanged, because.*--force/);
  assert.doesNotMatch(skip.stdout, /already fresh/);
  assert.match(skip.stdout, /not refreshed: kept CLAUDE\.md, AGENTS\.md/);
  const quiet = run("--refresh", "--quiet");
  assert.equal(quiet.status, 0);
  assert.equal(`${quiet.stdout}${quiet.stderr}`, "");
  const json = run("--refresh", "--json");
  assert.deepEqual(JSON.parse(json.stdout).kept, ["CLAUDE.md", "AGENTS.md"]);
  assert.equal(claude(clone), before);
  const forced = run("--refresh", "--force");
  assert.equal(forced.status, 0, `${forced.stdout}${forced.stderr}`);
  assert.match(countsOf(claude(clone)), /0 constraints/);
});
