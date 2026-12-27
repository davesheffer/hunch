/** `hunch` and `hunch sync`, and the daily look for text that follows a replaced decision. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Decision } from "../src/core/types.js";
import { appendEvent } from "../src/core/events.js";
import { leftoverNote, runDailyCheck } from "../src/core/leftovers.js";
import { updateClaudeMd } from "../src/integrations/claudemd.js";
import { hunchPaths } from "../src/core/paths.js";
import { recordServed } from "../src/core/served.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { mkConstraint, prov } from "./helpers.js";
import { toSign } from "../src/cli/homeCommand.js";
import { adrDecisionId } from "../src/extractors/adrImport.js";
import { hunchCliArgs } from "./cli-invocation.js";

const OLD = "dec_aaaaaaaaaa", NEW = "dec_bbbbbbbbbb";
const decision = (over: Partial<Decision> & { id: string }): Decision => ({
  title: "Sessions in Redis", status: "accepted", context: "", decision: "", consequences: [], alternatives_rejected: [], supersedes: null, superseded_by: null,
  related_files: [], related_components: [], related_bugs: [], commit: null, provenance: prov(), date: new Date().toISOString(), ...over,
} as unknown as Decision);

function project(t: TestContext, dir = tempDir("hunch-simple-")) {
  t.after(() => cleanupDir(dir));
  mkdirSync(dir, { recursive: true });
  const env = isolatedCliEnv();
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" });
  const put = (rel: string, text: string) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  const inStore = <T>(run: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(dir)); try { return run(s); } finally { s.close(); } };
  git("init", "-q", "-b", "main");
  put(".hunch/config.json", JSON.stringify({ auto_commit: false }) + "\n");
  return { dir, git, put, inStore, hunch: (args: string[], cwd = dir) => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, encoding: "utf8", env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  }, refused: (args: string[]) => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: dir, encoding: "utf8", env });
    assert.equal(r.status, 1, r.stdout);
    return r.stderr;
  } };
}
const replaced = (s: HunchStore, date = new Date().toISOString()): void => {
  s.json.put("decisions", decision({ id: OLD, status: "superseded", superseded_by: NEW, date: "2019-01-01T00:00:00.000Z" }));
  s.json.put("decisions", decision({ id: NEW, title: "Sessions in Postgres", supersedes: OLD, date }));
};

test("hunch alone: what it remembers, what it did this week and what needs the person", (t) => {
  const p = project(t);
  assert.match(p.hunch([]), /Remembers {4}nothing yet[\s\S]*This week {4}nothing yet[\s\S]*Needs you {4}nothing/);
  p.inStore((s) => {
    s.json.put("decisions", decision({ id: NEW }));
    s.json.put("constraints", mkConstraint({ id: "con_aaaaaaaaaa", valid_from: new Date().toISOString() }));
  });
  const row = { event: "served" as const, kind: "decisions", record_id: NEW, target: "a.ts" };
  recordServed(p.dir, [{ ...row, session_id: "one" }, { ...row, session_id: "two" }]);
  const at = new Date().toISOString(), paths = hunchPaths(p.dir);
  appendEvent(paths, { at, kind: "constraint", file: "a.ts" });
  appendEvent(paths, { at: "2020-01-01T00:00:00.000Z", kind: "constraint", file: "a.ts" });
  appendEvent(paths, { at, kind: "drift", file: "a.ts" });
  const card = p.hunch([]);
  assert.match(card, /Remembers {4}1 decision, 1 rule\n/);
  p.put(".hunch/constraints/con_bbbbbbbbbb.json", "<<<<<<< HEAD\n{}\n=======\n");
  assert.match(p.hunch([]), /Needs you {4}1 saved record can't be read and is not used: hunch sync repairs it, or says what to do/);
  rmSync(join(p.dir, ".hunch/constraints/con_bbbbbbbbbb.json"));
  assert.match(card, /2 saved, 1 shown to your assistant in 2 conversations, 1 change stopped\n/, "only this week, and only what was stopped");
  assert.doesNotMatch(card, /hour|money|\$/i, "nothing that was not counted");
  assert.equal(p.hunch(["home"]), card);
  p.inStore((s) => { for (const id of [NEW, OLD]) s.json.put("decisions", decision({ id, topic: "sessions", valid_to: null })); });
  assert.match(p.hunch([]), /Needs you {4}1 open question only you can settle: hunch escalations shows it/);
});

test("hunch alone counts a rule that nobody signed yet: the assistant hears it already", (t) => {
  const p = project(t);
  p.inStore((s) => s.json.put("constraints", mkConstraint({ id: "con_aaaaaaaaaa", status: "draft", valid_from: new Date().toISOString() })));
  assert.match(p.hunch([]), /Remembers {4}1 rule not signed yet\n {2}This week {4}1 saved\n/);
  assert.equal(toSign([{ kind: "constraint" }, { kind: "decision" }, { kind: "decision" }]), "1 rule and 2 decisions");
  p.inStore((s) => s.json.put("constraints", mkConstraint({ id: "con_aaaaaaaaaa", status: "draft", severity: "blocking" })));
  assert.match(p.hunch([]), /Needs you {4}1 rule to sign: tell your assistant/);
  assert.match(p.hunch(["sync"]), /• 1 rule to sign\. Tell your assistant/);
  p.inStore((s) => s.json.put("constraints", mkConstraint({ id: "con_aaaaaaaaaa", status: "retired" })));
  assert.match(p.hunch([]), /Remembers {4}nothing yet/);
});

test("hunch sync corrects a moved file, says what a person has to do, and is quiet the second time", (t) => {
  const p = project(t);
  p.put("src/session.js", "export const a = 1;\nexport const b = 2;\n");
  p.put("docs/auth.md", "# Sessions\n");
  p.inStore((s) => s.json.put("decisions", decision({ id: NEW, related_files: ["src/session.js"] })));
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  assert.match(p.hunch(["sync"]), /✓ Everything is in order/);
  p.git("mv", "src/session.js", "src/login.js"); p.git("commit", "-qm", "two");
  p.git("mv", "src/login.js", "src/sign-in.js"); p.git("commit", "-qm", "three");
  assert.match(p.hunch(["sync"]), /✓ Corrected 2 file names after a move\n {2}✓ Everything else is in order/);
  assert.deepEqual(p.inStore((s) => s.json.get("decisions", NEW)!.related_files), ["src/sign-in.js"]);
  assert.match(p.hunch(["sync"]), /✓ Everything is in order/);

  p.inStore((s) => replaced(s));
  p.put("docs/auth.md", `# Sessions\n\nKept in Redis (${OLD}).\n`);
  const out = p.hunch(["sync"]);
  assert.match(out, /Needs you:\n {2}• A document still names a replaced decision: .*docs\/auth\.md/);
  assert.equal(readFileSync(join(p.dir, "docs/auth.md"), "utf8"), `# Sessions\n\nKept in Redis (${OLD}).\n`, "a person's text is left alone");
  assert.match(p.hunch([]), /1 place still follows a replaced decision/);
});

test("both say when the assistants here use an older Hunch, or a settings file with a typing error", (t) => {
  const p = project(t), mcp = (version: string): string => JSON.stringify({ mcpServers: { hunch: { command: "npx", args: ["-y", `@davesheffer/hunch@${version}`, "mcp"] } } });
  p.put(".mcp.json", mcp("2.0.0"));
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  assert.match(p.hunch([]), /Needs you {4}this project still uses Hunch 2\.0\.0, and this is \S+: hunch update\n/);
  const out = p.hunch(["sync"]);
  assert.match(out, /Needs you:\n {2}• This project still uses Hunch 2\.0\.0/);
  assert.doesNotMatch(out, /in order/);
  p.put(".mcp.json", mcp("99.0.0"));
  assert.match(p.hunch([]), /this project uses Hunch 99\.0\.0, newer than the \S+ that runs here: hunch update/);
  // An older Hunch doesn't take the team back to its own version.
  for (const args of [["init"], ["integrations", "repair-pins"]]) {
    const r = p.refused(args);
    assert.match(r, /error: this project uses Hunch 99\.0\.0, newer than the \S+ that runs here, so nothing was changed\. Update yours first: npm i -g @davesheffer\/hunch@99\.0\.0/);
  }
  assert.equal(p.git("status", "--porcelain").trim(), "M .mcp.json");
  p.put(".mcp.json", '{ // mine\n "mcpServers": {} }'); p.put(".vscode/mcp.json", "");
  assert.match(p.hunch([]), /Needs you {4}nothing/, "a project's own file without Hunch is no fault");
  p.put(".claude/settings.json", '{ "permissions": {, }');
  assert.match(p.hunch([]), /\.claude\/settings\.json has a typing error, so nothing in it works: correct it, then run hunch init/);
  assert.match(p.hunch(["sync"]), /typing error/);
});

test("hunch sync names what has no English line, with the command that adds it, until it has one", (t) => {
  const p = project(t);
  p.inStore((s) => s.json.put("decisions", decision({ id: NEW, title: "כל התשלומים עוברים דרך התור", decision: "כל התשלומים עוברים דרך התור" })));
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  assert.match(p.hunch(["sync"]), new RegExp(`1 memory has no line in English.*hunch edit <id> --english.*${NEW}`));
  p.hunch(["edit", NEW, "--english", "All payments go through the queue"]);
  assert.doesNotMatch(p.hunch(["sync"]), /line in English/);
});

test("a file that was deleted, not moved, is told and not guessed at", (t) => {
  const p = project(t);
  p.put("src/session.js", "export const a = 1;\n"); p.put("src/other.js", "const z = 'unrelated';\n");
  p.inStore((s) => s.json.put("decisions", decision({ id: NEW, related_files: ["src/session.js"] })));
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  p.git("rm", "-q", "src/session.js"); p.git("commit", "-qm", "two");
  assert.match(p.hunch(["sync"]), /A decision names a file that is gone: .*src\/session\.js/);
  assert.deepEqual(p.inStore((s) => s.json.get("decisions", NEW)!.related_files), ["src/session.js"]);
});

test("above the projects both answer for each of them; without memory they say how to start and write nothing", (t) => {
  const top = tempDir("hunch-simple-top-");
  t.after(() => cleanupDir(top));
  const a = project(t, join(top, "api")); project(t, join(top, "web"));
  mkdirSync(join(top, "plain"));
  for (const args of [[], ["sync"]]) assert.match(a.hunch(args, top), / in api\n[\s\S]* in web\n/);
  for (const args of [[], ["sync"]]) assert.match(a.hunch(args, join(top, "plain")), /hunch init/);
  assert.equal(existsSync(join(top, "plain", ".hunch")), false);
});

test("the daily check tells the assistant once, and in the cloud only what was replaced lately", (t) => {
  const p = project(t);
  p.put("docs/auth.md", `# Sessions\n\nKept in Redis (${OLD}).\n`);
  const before = { check: process.env.HUNCH_DAILY_CHECK, cloud: process.env.CLAUDE_CODE_REMOTE, ci: process.env.CI };
  const set = (name: string, value?: string): void => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };
  t.after(() => { set("HUNCH_DAILY_CHECK", before.check); set("CLAUDE_CODE_REMOTE", before.cloud); set("CI", before.ci); });
  set("CI", "1"); // no worker: the check runs right here
  set("HUNCH_DAILY_CHECK", "1"); set("CLAUDE_CODE_REMOTE");
  p.inStore((s) => { replaced(s, "2020-01-01T00:00:00.000Z"); assert.equal(leftoverNote(p.dir), ""); runDailyCheck(s, p.dir); });
  const note = leftoverNote(p.dir);
  assert.match(note, /docs\/auth\.md/);
  assert.match(note, /offer to fix it; change nothing for it before they say yes/);
  assert.equal(leftoverNote(p.dir), "", "once");
  p.inStore((s) => runDailyCheck(s, p.dir));
  assert.equal(leftoverNote(p.dir), "", "and not again tomorrow");
  set("CLAUDE_CODE_REMOTE", "true");
  const q = project(t);
  q.put("docs/auth.md", `# Sessions\n\nKept in Redis (${OLD}).\n`);
  q.inStore((s) => { replaced(s, "2020-01-01T00:00:00.000Z"); runDailyCheck(s, q.dir); });
  assert.equal(leftoverNote(q.dir), "");
  q.inStore((s) => { replaced(s); runDailyCheck(s, q.dir); });
  set("HUNCH_DAILY_CHECK", "0");
  assert.equal(leftoverNote(q.dir), "", "switched off");
  set("HUNCH_DAILY_CHECK", "1");
  assert.match(leftoverNote(q.dir), /docs\/auth\.md/);
});

test("the first prompt starts the check in the background and a later one tells it", { timeout: 60_000 }, async (t) => {
  const p = project(t);
  p.inStore((s) => replaced(s));
  p.put("docs/auth.md", `# Sessions\n\nKept in Redis (${OLD}).\n`);
  const env = isolatedCliEnv({ HUNCH_DAILY_CHECK: "1", HUNCH_HOOK_DAEMON: "0", CI: "", CLAUDE_CODE_REMOTE: "" });
  const prompt = (id: string): string => spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), {
    cwd: p.dir, encoding: "utf8", env, input: JSON.stringify({ cwd: p.dir, hook_event_name: "UserPromptSubmit", session_id: "s", prompt_id: id, prompt: "add a price column to the invoice table" }),
  }).stdout;
  assert.doesNotMatch(prompt("one"), /daily check/);
  for (let i = 0; i < 200 && !existsSync(join(p.dir, ".hunch-cache", "daily-check.json")); i++) await new Promise((r) => setTimeout(r, 100));
  assert.match(prompt("two"), /daily check[\s\S]*docs\/auth\.md/);
  p.hunch(["daily-check"]);
  assert.doesNotMatch(prompt("three"), /daily check/);
});

test("the daily check reaches assistants that take a prompt hook's text later, and isn't used up by one that never does", (t) => {
  const p = project(t);
  p.put("docs/auth.md", `# Sessions\n\nKept in Redis (${OLD}).\n`);
  p.inStore((s) => { replaced(s); runDailyCheck(s, p.dir); });
  const env = isolatedCliEnv({ HUNCH_DAILY_CHECK: "1", HUNCH_HOOK_DAEMON: "0", CI: "1", CLAUDE_CODE_REMOTE: "" });
  const hook = (provider: string, input: object): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", provider), { cwd: p.dir, encoding: "utf8", env, input: JSON.stringify({ cwd: p.dir, workspace_roots: [p.dir], ...input }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.doesNotMatch(hook("windsurf", { agent_action_name: "pre_user_prompt", trajectory_id: "w1", tool_info: { user_prompt: "add a price column to the invoice table" } }), /daily check/);
  hook("cursor", { hook_event_name: "beforeSubmitPrompt", conversation_id: "c1", generation_id: "g1", prompt: "add a price column to the invoice table" });
  assert.match(hook("cursor", { hook_event_name: "postToolUse", conversation_id: "c1", generation_id: "g1", tool_name: "Read", tool_input: { file_path: join(p.dir, "docs/auth.md") }, tool_output: "ok" }), /daily check[\s\S]*docs\/auth\.md/);
});

test("hunch, doctor and sync name the same damaged records and the last copy that can be read; a BOM and a leading slash are none", { timeout: 120_000 }, (t) => {
  const p = project(t), file = (id: string) => `.hunch/constraints/${id}.json`;
  const ids = ["con_typo", "con_text", "con_conflict", "con_bom", "con_slash"];
  p.inStore((s) => { for (const id of ids) s.json.put("constraints", mkConstraint({ id, scope: ["src/pay/**"] })); });
  p.git("add", "-A"); p.git("commit", "-qm", "good");
  const good = p.git("rev-parse", "--short", "HEAD").trim();
  const text = (id: string): string => readFileSync(join(p.dir, file(id)), "utf8");
  p.put(file("con_typo"), text("con_typo").replace(/"severity": "\w+"/, '"severity": "block"'));
  p.put(file("con_text"), text("con_text").replace(/"scope": \[[^\]]*\]/, '"scope": "src/pay/**"'));
  p.put(file("con_conflict"), `<<<<<<< HEAD\n${text("con_conflict")}=======\n`);
  p.put(file("con_bom"), `\uFEFF${text("con_bom")}`);
  p.put(file("con_slash"), text("con_slash").replace('"src/pay/**"', '"/src/pay/**", "!./src/pay/old.js"'));
  p.git("commit", "-qam", "damaged");
  const damaged = ids.map((id) => text(id));

  assert.match(p.hunch([]), /3 saved records can't be read and are not used/);
  const doctor = p.hunch(["doctor", "--details"]);
  for (const id of ids.slice(0, 3)) assert.match(doctor, new RegExp(`${id}\\.json can't be read[^\\n]*checkout ${good} -- ${id}\\.json`));
  assert.match(doctor, /con_typo\.json can't be read[^\n]*\(severity: /);
  assert.doesNotMatch(doctor, /con_(?:bom|slash)\.json can't/);
  const sync = p.hunch(["sync"]);
  assert.match(sync, /3 saved records can't be read and are not used[^]*con_text\.json: scope: /);
  assert.doesNotMatch(sync, /in order/);
  assert.deepEqual(ids.map((id) => text(id)), damaged, "nothing is written over them");
  p.inStore((s) => {
    assert.deepEqual(s.recs("constraints").map((c) => c.id).sort(), ["con_bom", "con_slash"]);
    assert.deepEqual(s.json.get("constraints", "con_slash")!.scope, ["src/pay/**", "!src/pay/old.js"]);
    assert.ok(s.checkConstraints("src/pay/a.js").some((c) => c.id === "con_slash"), "and it covers its files");
  });
});

const adr = (title: string, status: string, text = "One store less.") => `# ${title}\n\n## Status\n\n${status}\n\n## Context\n\n${text}\n\n## Decision\n\n${title}.\n`;

test("hunch sync takes over a new status of an imported document, and only says the rest", (t) => {
  const p = project(t), one = "docs/adr/0001-cache.md", two = "docs/adr/0002-queue.md", three = "docs/adr/0003-redis.md";
  p.put(one, adr("Cache in postgres", "Accepted")); p.put(two, adr("Queue in postgres", "Accepted")); p.put("docs/adr/0004-logs.md", adr("Logs as text", "Accepted"));
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  p.hunch(["import-adr"]);
  const read = (rel: string) => p.inStore((s) => s.json.get("decisions", adrDecisionId(rel)))!;
  p.git("add", "-A"); p.git("commit", "-qm", "memory");
  assert.match(p.hunch(["sync"]), /✓ Everything is in order|✓ Everything else is in order|Needs you:\n {2}• 3 decisions to sign/);

  // Signed: the second one belongs to a person.
  p.inStore((s) => { const d = s.json.get("decisions", adrDecisionId(two))!; s.json.put("decisions", { ...d, provenance: { ...d.provenance, source: "imported:madr+human_confirmed" } }); });
  p.put(one, adr("Cache in postgres", "Superseded by [ADR-3](0003-redis.md)"));
  assert.doesNotMatch(p.hunch(["sync"]), /Took over/, "not while it is being written");
  p.put(two, adr("Queue in postgres", "Rejected"));
  p.put("docs/adr/0004-logs.md", adr("Logs as text", "Accepted", "Easy to search."));
  p.put(three, adr("Cache in redis", "Accepted"));
  p.git("add", "-A"); p.git("commit", "-qm", "redis");
  const out = p.hunch(["sync"]);
  assert.match(out, new RegExp(`✓ Took over from ${one}: ${adrDecisionId(one)} is superseded now`));
  assert.equal(read(one).status, "superseded");
  assert.ok(read(one).valid_to);
  assert.equal(read(one).superseded_by, null, "its successor was never imported");
  assert.equal(read(two).status, "accepted");
  assert.equal(p.inStore((s) => s.json.get("decisions", adrDecisionId(three))), undefined);
  const drift = p.hunch(["drift"]);
  assert.match(drift, new RegExp(`\\[adr-changed\\] ${two} — it says "Rejected" now, .* signed by a person`));
  assert.match(drift, /\[adr-changed\] docs\/adr — 0003-redis\.md is not in the memory/);
  assert.match(drift, /\[adr-changed\] docs\/adr\/0004-logs\.md — it changed since it was imported/);
  assert.doesNotMatch(drift, /0001-cache/);
  assert.doesNotMatch(p.hunch(["sync"]), /Took over/);
  const notes = "docs/adr/0005-notes.md";
  p.put(notes, `---\nhunch: no\n---\n${adr("Notes of a meeting", "Accepted")}`);
  p.git("add", "-A"); p.git("commit", "-qm", "notes");
  assert.doesNotMatch(p.hunch(["drift"]), /0005|2 documents/, "one that says it stays out isn't asked about");
  p.hunch(["import-adr"]);
  assert.equal(p.inStore((s) => s.json.get("decisions", adrDecisionId(notes))), undefined);
  assert.doesNotMatch(p.hunch(["drift"]), /adr-changed/);
  assert.equal(read(one).superseded_by, adrDecisionId(three));
});

test("hunch sync writes the exported design document again, unless a person edited it", (t) => {
  const p = project(t), file = join(p.dir, "docs/hld/HLD.md");
  p.put("src/a.js", "export const a = 1;\n");
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  p.hunch(["index"]); p.hunch(["export-hld"]);
  assert.doesNotMatch(p.hunch(["drift"]), /hld-stale/);
  p.inStore((s) => s.json.put("decisions", decision({ id: NEW, title: "Sessions in Postgres" })));
  assert.match(p.hunch(["drift"]), /\[hld-stale\] docs\/hld\/HLD\.md/);
  assert.match(p.hunch(["sync"]), /✓ Updated .*docs\/hld\/HLD\.md/);
  assert.match(readFileSync(file, "utf8"), /Sessions in Postgres/);
  assert.doesNotMatch(p.hunch(["drift"]), /hld-stale/);
  writeFileSync(file, readFileSync(file, "utf8") + "mine\n");
  p.inStore((s) => s.json.put("decisions", decision({ id: OLD, title: "Mail by queue" })));
  p.hunch(["sync"]);
  assert.match(readFileSync(file, "utf8"), /mine\n$/);
});

test("hunch new asks when a decision takes what another turned down, and drift keeps naming it", (t) => {
  const p = project(t);
  p.put("src/cache.js", "export const a = 1;\n"); p.git("add", "-A"); p.git("commit", "-qm", "one");
  p.hunch(["new", "decision", "--title", "Keep the cache in postgres", "--text", "Rows, not a service.", "--rejected", "redis", "--file", "src/cache.js"]);
  const out = p.hunch(["new", "decision", "--title", "Use redis for the cache", "--text", "Postgres is too slow for it.", "--file", "src/cache.js"]);
  assert.match(out, /⚠ dec_[0-9a-f]{10} "Keep the cache in postgres" turned this down: redis/);
  const fix = /Then: hunch (supersede dec_\w+ --by dec_\w+)\./.exec(out)![1]!;
  assert.match(p.hunch(["drift"]), /\[rejected-taken\] dec_[0-9a-f]{10} — "Use redis for the cache" takes what/);
  p.hunch(fix.split(" "));
  assert.doesNotMatch(p.hunch(["drift"]), /rejected-taken/);
});

test("hunch sync writes the documents that still say an older rule, and leaves one alone that is only behind in its counts", (t) => {
  const p = project(t);
  p.put(".hunch/config.json", JSON.stringify({ auto_commit: "next-commit" }));
  p.put("src/a.js", "export const a = 1;\n");
  p.inStore((s) => updateClaudeMd(p.dir, s));
  p.git("add", "-A"); p.git("commit", "-qm", "one");
  const said = readFileSync(join(p.dir, "CLAUDE.md"), "utf8");
  p.inStore((s) => s.json.put("decisions", decision({ id: NEW, related_files: ["src/a.js"] })));
  assert.doesNotMatch(p.hunch(["sync"]), /CLAUDE\.md/);
  assert.equal(readFileSync(join(p.dir, "CLAUDE.md"), "utf8"), said);
  p.inStore((s) => s.json.put("constraints", mkConstraint({ id: "con_cents00001", statement: "Whole cents only", scope: ["src/**"] })));
  assert.match(p.hunch(["sync"]), /✓ Updated CLAUDE\.md for you to commit/);
  assert.match(readFileSync(join(p.dir, "CLAUDE.md"), "utf8"), /Whole cents only/);
});

test("a rule that was only said counts as remembered, and is told from a signed one", (t) => {
  const p = project(t), valid_from = new Date().toISOString();
  p.inStore((s) => s.json.put("constraints", mkConstraint({ id: "con_said000001", status: "draft", valid_from })));
  assert.match(p.hunch([]), /Remembers {4}1 rule not signed yet\n {2}This week {4}1 saved\n/);
  p.inStore((s) => s.json.put("constraints", mkConstraint({ id: "con_signed0001", valid_from })));
  assert.match(p.hunch([]), /Remembers {4}1 rule, 1 rule not signed yet\n {2}This week {4}2 saved\n/);
});
