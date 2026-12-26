import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { appendRuleLog, releaseLock, ruleLogLimits } from "../src/core/lifecycle.js";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { tsxLoaderUrl } from "./helpers.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";

const cli = resolve("src/cli/index.ts");

function setup(t: { after: (f: () => void) => void }, firmness: string, blockMatch: string | null = "a = 2") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-")));
  t.after(() => cleanupDir(root));
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "other"), { recursive: true });
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "other", "b.ts"), "export const b = 1;\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  const base = { rationale: "r", source_decision: null, valid_from: "2026-01-01T00:00:00Z", valid_to: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } };
  store.json.put("constraints", { id: "con_block", statement: "no touching src", severity: "blocking", scope: ["src/**"], status: "active", match: blockMatch, ...base } as never);
  store.json.put("constraints", { id: "con_warn", statement: "mind src", severity: "warning", scope: ["src/**"], status: "active", ...base } as never);
  store.json.put("constraints", { id: "con_out", statement: "other only", severity: "blocking", scope: ["other/**"], status: "active", ...base } as never);
  store.reindex();
  store.close();
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness }));
  // Unique: the hook keeps per-session state in the machine temp dir, across runs.
  const session = `rule-log-${randomUUID()}`;
  const hook = () => {
    const env: NodeJS.ProcessEnv = { ...process.env, HUNCH_RUN_ID: "run-7" };
    delete env.HUNCH_PIPELINE;
    return execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", "claude"], {
      cwd: root, env, encoding: "utf8",
      input: JSON.stringify({ cwd: root, session_id: session, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(root, "src", "a.ts"), old_string: "a = 1", new_string: "a = 2" } }),
    }).trim();
  };
  const log = () => {
    const f = join(root, ".hunch", "local", "rule-checks.jsonl");
    return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : [];
  };
  return { hook, log, session };
}

test("strict: a denied edit logs blocked and warned for in-scope rules only", (t) => {
  const r = setup(t, "strict");
  const out = r.hook();
  assert.match(out, /deny/);
  const lines = r.log();
  const by = Object.fromEntries(lines.map((l) => [l.rule_id as string, l]));
  assert.equal(by.con_block?.verdict, "blocked");
  assert.equal(by.con_warn?.verdict, "warned");
  assert.equal(by.con_out, undefined);
  assert.equal(by.con_block?.file, "src/a.ts");
  assert.equal(by.con_block?.tool, "Edit");
  assert.equal(by.con_block?.session_id, r.session);
  assert.equal(by.con_block?.run_id, "run-7");
});

test("strict: an edit in a scope-only rule's files goes through and is logged allowed, not blocked", (t) => {
  const r = setup(t, "strict", null);
  const out = r.hook();
  assert.doesNotMatch(out, /"deny"/);
  assert.match(out, /the user signed/);
  assert.equal(r.log().find((l) => l.rule_id === "con_block")?.verdict, "allowed");
});

test("advisory: nothing blocks, in-scope rules are logged without changing the edit", (t) => {
  const r = setup(t, "advisory");
  const out = r.hook();
  assert.doesNotMatch(out, /deny/);
  const lines = r.log();
  assert.ok(lines.length >= 2 && lines.every((l) => l.verdict !== "blocked"));
  assert.ok(lines.find((l) => l.rule_id === "con_block")?.verdict === "allowed");
});

test("appendRuleLog: a dangling symlink at the log path writes nothing outside the repo", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-sym-")));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-out-")));
  t.after(() => { cleanupDir(root); cleanupDir(outside); });
  mkdirSync(join(root, ".hunch", "local"), { recursive: true });
  const target = join(outside, "stolen.jsonl");
  try { symlinkSync(target, join(root, ".hunch", "local", "rule-checks.jsonl")); }
  catch { t.skip("symlink creation is not permitted on this platform"); return; }
  appendRuleLog(root, { kind: "check" });
  assert.equal(existsSync(target), false);
});

test("appendRuleLog: a symlinked .hunch/local is refused", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-dir-")));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-out-")));
  t.after(() => { cleanupDir(root); cleanupDir(outside); });
  mkdirSync(join(root, ".hunch"), { recursive: true });
  try { symlinkSync(outside, join(root, ".hunch", "local"), "junction"); }
  catch { t.skip("symlink creation is not permitted on this platform"); return; }
  appendRuleLog(root, { kind: "check" });
  assert.equal(existsSync(join(outside, "rule-checks.jsonl")), false);
});

test("appendRuleLog: rotates to .1 once the log reaches the cap", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-rot-")));
  t.after(() => { cleanupDir(root); ruleLogLimits.maxBytes = 4 * 1024 * 1024; });
  ruleLogLimits.maxBytes = 50;
  appendRuleLog(root, { kind: "check", n: 1, pad: "x".repeat(60) });
  appendRuleLog(root, { kind: "check", n: 2 });
  const dir = join(root, ".hunch", "local");
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":1/);
  const cur = readFileSync(join(dir, "rule-checks.jsonl"), "utf8");
  assert.match(cur, /"n":2/);
  assert.doesNotMatch(cur, /"n":1/);
  appendRuleLog(root, { kind: "check", n: 3, pad: "y".repeat(60) });
  appendRuleLog(root, { kind: "check", n: 4 });
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":2/);
  assert.doesNotMatch(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":1/);
});

test("strict: a denied edit is not logged allowed for any enforced rule in scope", (t) => {
  const r = setup(t, "strict");
  assert.match(r.hook(), /"deny"/);
  assert.ok(r.log().every((l) => l.verdict !== "allowed"));
});

test("appendRuleLog: a directory at .1 skips rotation but keeps logging", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-dir-")));
  t.after(() => { cleanupDir(root); ruleLogLimits.maxBytes = 4 * 1024 * 1024; });
  ruleLogLimits.maxBytes = 50;
  appendRuleLog(root, { kind: "check", n: 1, pad: "x".repeat(60) });
  const dir = join(root, ".hunch", "local");
  mkdirSync(join(dir, "rule-checks.jsonl.1"));
  appendRuleLog(root, { kind: "check", n: 2 });
  appendRuleLog(root, { kind: "check", n: 3 });
  const cur = readFileSync(join(dir, "rule-checks.jsonl"), "utf8");
  assert.match(cur, /"n":2/);
  assert.match(cur, /"n":3/);
});

test("appendRuleLog: a live rotation lock stops a second process rotating; a stale one is taken over (#705)", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-lock-")));
  t.after(() => { cleanupDir(root); ruleLogLimits.maxBytes = 4 * 1024 * 1024; });
  ruleLogLimits.maxBytes = 50;
  appendRuleLog(root, { kind: "check", n: 1, pad: "x".repeat(60) });
  const dir = join(root, ".hunch", "local");
  const lock = join(dir, "rule-checks.jsonl.lock");
  writeFileSync(lock, ""); // another process is mid-rotation
  appendRuleLog(root, { kind: "check", n: 2 });
  assert.equal(existsSync(join(dir, "rule-checks.jsonl.1")), false);
  assert.match(readFileSync(join(dir, "rule-checks.jsonl"), "utf8"), /"n":1[\s\S]*"n":2/); // nothing lost
  const old = new Date(Date.now() - 60_000);
  utimesSync(lock, old, old);
  appendRuleLog(root, { kind: "check", n: 3 });
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":1/);
  assert.equal(existsSync(lock), false);
});

test("appendRuleLog: an unsafe lock path (hardlink, directory) never stops logging, and a future-dated lock is stale (#705)", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-lockkinds-")));
  t.after(() => { cleanupDir(root); ruleLogLimits.maxBytes = 4 * 1024 * 1024; });
  ruleLogLimits.maxBytes = 50;
  const dir = join(root, ".hunch", "local"), lock = join(dir, "rule-checks.jsonl.lock");
  appendRuleLog(root, { n: 1, pad: "x".repeat(60) });
  const old = new Date(Date.now() - 60_000), future = new Date(Date.now() + 3_600_000);
  mkdirSync(lock); utimesSync(lock, old, old); // stale non-file at the lock path
  appendRuleLog(root, { n: 2, pad: "x".repeat(60) });
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":1/);
  assert.equal(existsSync(lock), false);
  writeFileSync(lock, ""); utimesSync(lock, future, future); // future mtime = stale
  appendRuleLog(root, { n: 3, pad: "x".repeat(60) });
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":2/);
  assert.equal(existsSync(lock), false);
  writeFileSync(join(root, "other.txt"), "x"); linkSync(join(root, "other.txt"), lock); utimesSync(lock, old, old);
  appendRuleLog(root, { n: 4, pad: "x".repeat(60) }); // must not throw or lose the line, and rotation still happens
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":3/);
  assert.match(readFileSync(join(dir, "rule-checks.jsonl"), "utf8"), /"n":4/);
  assert.equal(existsSync(lock), false);
  try { symlinkSync(join(root, "other.txt"), lock); } catch { return; } // no symlink privilege: skip that case
  appendRuleLog(root, { n: 5, pad: "x".repeat(60) });
  appendRuleLog(root, { n: 6 });
  assert.match(readFileSync(join(dir, "rule-checks.jsonl.1"), "utf8"), /"n":5/);
  assert.equal(existsSync(lock), false);
});

test("a rotation lock is released also while another process holds it aside", () => {
  const dir = mkdtempSync(join(tmpdir(), "hunch-rulelog-aside-"));
  try {
    const lock = join(dir, "rule-checks.jsonl.lock");
    writeFileSync(lock, "someone else");
    writeFileSync(`${lock}.other.stale`, "mine");
    releaseLock(lock, "mine");
    assert.deepEqual(readdirSync(dir), ["rule-checks.jsonl.lock"]);
    writeFileSync(lock, "mine");
    releaseLock(lock, "mine");
    assert.deepEqual(readdirSync(dir), []);
  } finally { cleanupDir(dir); }
});

test("appendRuleLog: concurrent processes with a stale lock lose no line and rotate once (#705)", async (t) => {
  const lifecycleUrl = new URL("../src/core/lifecycle.ts", import.meta.url).href;
  const script = `const [url, root, cap, n, tag, at] = process.argv.slice(1);
const m = await import(url); m.ruleLogLimits.maxBytes = Number(cap);
while (Date.now() < Number(at)) {}
for (let i = 0; i < Number(n); i++) m.appendRuleLog(root, { tag, i, pad: "x".repeat(80) });`;
  for (let round = 0; round < 4; round++) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-rulelog-mp-")));
    t.after(() => cleanupDir(root));
    const dir = join(root, ".hunch", "local"), file = join(dir, "rule-checks.jsonl"), cap = 8000, procs = 4, per = 12;
    mkdirSync(dir, { recursive: true });
    let orig = 0, body = "";
    while (body.length < cap) body += JSON.stringify({ tag: "ORIG", i: orig++, pad: "y".repeat(80) }) + "\n";
    writeFileSync(file, body); writeFileSync(file + ".1", '{"tag":"ANCIENT"}\n');
    writeFileSync(file + ".lock", ""); const old = new Date(Date.now() - 60_000); utimesSync(file + ".lock", old, old);
    const at = Date.now() + 2500;
    await Promise.all(Array.from({ length: procs }, (_, p) => new Promise<void>((res, rej) => {
      const c = spawn(process.execPath, ["--import", tsxLoaderUrl(), "--input-type=module", "-e", script, lifecycleUrl, root, String(cap), String(per), `p${p}`, String(at)], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
      c.on("exit", (code) => code === 0 ? res() : rej(new Error(`child exit ${code}`)));
    })));
    const all = readFileSync(file, "utf8") + readFileSync(file + ".1", "utf8");
    const count = (needle: string) => all.split("\n").filter((l) => l.includes(needle)).length;
    assert.equal(count('"tag":"p'), procs * per, `round ${round}: appended lines lost`);
    assert.equal(count('"tag":"ORIG"'), orig, `round ${round}: pre-existing lines lost`);
    assert.equal(readFileSync(file + ".1", "utf8").split(String.fromCharCode(10)).filter((l) => l.includes('"tag":"ORIG"')).length, orig, `round ${round}: rotated exactly once (ORIG intact in .1)`);
    assert.equal(existsSync(file + ".lock"), false);
  }
});
