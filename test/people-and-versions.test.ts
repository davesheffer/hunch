/** People on different versions, a switch on one machine only, and what `hunch why` answers when there is nothing. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Decision } from "../src/core/types.js";
import { configNeeds, readConfig, writeConfig } from "../src/core/config.js";
import { hunchPaths } from "../src/core/paths.js";
import { noSuchFile, whyLine } from "../src/core/whyNothing.js";
import { bringBackEnglish } from "../src/integrations/lostEnglish.js";
import { foldHeldCaptures, flushCapture } from "../src/integrations/sync.js";
import { hooksToRenew } from "../src/integrations/health.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { mergeHunchJson } from "../src/store/merge.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { inf, mkConstraint, prov } from "./helpers.js";
import { hunchCliArgs } from "./cli-invocation.js";

const DEC = "dec_aaaaaaaaaa", CON = "con_aaaaaaaaaa";
const decision = (over: Partial<Decision> & { id: string }): Decision => ({
  title: "Sessions in Redis", status: "accepted", context: "", decision: "Keep sessions in Redis.", consequences: [], alternatives_rejected: [], supersedes: null, superseded_by: null,
  related_files: [], related_components: [], related_bugs: [], commit: null, provenance: prov(), date: "2026-01-01T00:00:00.000Z", ...over,
} as unknown as Decision);

function project(t: TestContext, config: unknown = {}) {
  const dir = tempDir("hunch-people-");
  t.after(() => cleanupDir(dir));
  const env = isolatedCliEnv();
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const put = (rel: string, text: string) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  const read = (rel: string) => JSON.parse(readFileSync(join(dir, rel), "utf8")) as Record<string, unknown>;
  const inStore = <T>(run: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(dir)); try { return run(s); } finally { s.close(); } };
  git("init", "-q", "-b", "main"); git("config", "user.name", "Ada"); git("config", "user.email", "ada@example.com");
  put(".gitignore", ".hunch-cache/\n.hunch/local.json\n.hunch/*.sqlite*\n");
  put(".hunch/config.json", JSON.stringify(config, null, 2) + "\n");
  git("add", "-A"); git("commit", "-qm", "start");
  return { dir, git, put, read, inStore, paths: hunchPaths(dir), hunch: (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: dir, encoding: "utf8", env }) };
}

test("a field a newer version wrote survives every rewrite, is not shown and decides nothing", (t) => {
  const p = project(t);
  p.put(`.hunch/decisions/${DEC}.json`, JSON.stringify({ ...decision({ id: DEC }), later: { by: "3.0" } }));
  p.put(`.hunch/constraints/${CON}.json`, JSON.stringify({ ...mkConstraint({ id: CON }), later: [1] }));
  p.inStore((s) => {
    const d = s.json.get("decisions", DEC)!;
    assert.deepEqual(Object.keys(d).filter((k) => k === "later"), [], "not part of the record");
    s.json.put("decisions", { ...d, related_files: ["a.ts"] });
    s.json.put("decisions", { ...s.json.loadAll("decisions")[0]!, status: "superseded", superseded_by: "dec_bbbbbbbbbb" });
    s.json.put("decisions", decision({ id: "dec_bbbbbbbbbb", supersedes: DEC }));
    s.json.put("constraints", { ...s.json.get("constraints", CON)!, severity: "blocking" });
  });
  const after = p.read(`.hunch/decisions/${DEC}.json`);
  assert.deepEqual([after.later, after.status, after.related_files], [{ by: "3.0" }, "superseded", ["a.ts"]]);
  assert.deepEqual(p.read(`.hunch/constraints/${CON}.json`).later, [1]);
  assert.equal("later" in p.read(".hunch/decisions/dec_bbbbbbbbbb.json"), false, "a record made from it is another record");
  const raw = JSON.stringify(after), merged = mergeHunchJson(raw, JSON.stringify({ ...after, title: "Sessions" }), raw);
  assert.match(JSON.stringify(merged), /later/);
  // Damage is still refused.
  p.put(`.hunch/decisions/${DEC}.json`, JSON.stringify({ ...after, title: 5 }));
  assert.equal(p.inStore((s) => s.json.get("decisions", DEC)) ?? null, null);
});

test("sync brings back an English line an older version dropped, while the text is the same", (t) => {
  const p = project(t), rel = `.hunch/constraints/${CON}.json`;
  const rule = mkConstraint({ id: CON, statement: "אין לשמור סיסמאות בקוד" }), save = (r: object, message: string) => { p.put(rel, JSON.stringify(r, null, 2) + "\n"); p.git("add", "-A"); p.git("commit", "-qm", message); };
  save({ ...rule, english: "Never keep passwords in code" }, "signed");
  save({ ...rule, severity: "blocking" }, "an older version linked it");
  const back = () => p.inStore((s) => bringBackEnglish(s, p.paths.hunch).count);
  assert.equal(back(), 1);
  const now = p.read(rel);
  assert.deepEqual([now.english, now.severity], ["Never keep passwords in code", "blocking"]);
  assert.equal(back(), 0);
  save({ ...rule, statement: "אין לשמור מפתחות בקוד" }, "another text");
  assert.equal(back(), 0, "the line stood for other words");
});

test("a project that asks for a newer version: no save, reading goes on, and it is said", (t) => {
  const p = project(t, { memory: { min_version: "99.0.0" } });
  p.put(`.hunch/decisions/${DEC}.json`, JSON.stringify(decision({ id: DEC })));
  p.inStore((s) => {
    assert.equal(s.json.get("decisions", DEC)?.title, "Sessions in Redis");
    assert.throws(() => s.json.put("decisions", decision({ id: "dec_bbbbbbbbbb" })), /asks for Hunch 99\.0\.0 or newer.*Run `hunch update`/);
  });
  assert.match(p.hunch().stdout, /Needs you .*99\.0\.0.*hunch update/);
  const sync = p.hunch("sync");
  assert.equal(sync.status, 0, sync.stderr);
  assert.match(sync.stdout, /• .*99\.0\.0.*hunch update/);
  const hook = spawnSync(process.execPath, hunchCliArgs("hook"), { cwd: p.dir, encoding: "utf8", env: isolatedCliEnv(), input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(p.dir, "a.ts") }, cwd: p.dir }) });
  assert.equal(hook.status, 0);
  assert.doesNotMatch(hook.stdout, /"deny"/);
});

test("records travel by themselves; a config.json somebody changed waits for that person", (t) => {
  const p = project(t, { auto_commit: "next-commit", firmness: "advisory" });
  const save = (id: string) => p.inStore((s) => { s.json.put("decisions", decision({ id })); flushCapture(s, p.paths.hunch, false, "hunch: capture"); });
  const files = () => p.git("show", "--name-only", "--format=", "HEAD");
  writeConfig(p.paths, { firmness: "off" }, "person");
  save(DEC);
  foldHeldCaptures(p.paths.hunch);
  p.git("commit", "-qm", "work");
  assert.equal(files(), `.hunch/decisions/${DEC}.json`);
  // What Hunch changed itself goes along.
  p.git("checkout", "-q", "--", ".hunch/config.json");
  writeConfig(p.paths, { memory: { home: "repo" } });
  save("dec_bbbbbbbbbb");
  foldHeldCaptures(p.paths.hunch);
  p.git("commit", "-qm", "work");
  assert.match(files(), /config\.json/);
  // And the same where Hunch commits by itself.
  p.git("checkout", "-q", "-b", "work");
  writeConfig(p.paths, { firmness: "strict", auto_commit: true }, "person");
  save("dec_cccccccccc");
  assert.equal(files(), ".hunch/decisions/dec_cccccccccc.json");
  assert.equal(p.git("status", "--porcelain"), "M .hunch/config.json");
});

test("off on this machine only, and `hunch` says it is off and how to turn it on", (t) => {
  const p = project(t, { firmness: "firm" });
  assert.match(p.hunch("firmness", "off", "--here").stdout, /this copy/);
  assert.equal(p.git("status", "--porcelain"), "", "nothing anyone else gets");
  assert.equal(readConfig(p.paths).firmness, "off");
  assert.match(p.hunch().stdout, /Needs you .*off in this copy.*hunch firmness firm --here/);
  assert.equal(spawnSync(process.execPath, hunchCliArgs("firmness", "firm", "--here"), { cwd: p.dir, encoding: "utf8", env: isolatedCliEnv() }).status, 0);
  assert.deepEqual([configNeeds(p.paths), "firmness" in p.read(".hunch/local.json")], [[], false]);
  assert.match(p.hunch("firmness", "off").stdout, /everybody/);
  assert.match(configNeeds(p.paths).join(), /for everybody.*hunch firmness advisory/);
});

test("a typing error in config.json is said in `hunch` and `hunch sync`", (t) => {
  const p = project(t);
  p.put(".hunch/config.json", '{ "firmness": "firm" "auto_commit": true }');
  assert.match(p.hunch().stdout, /Needs you .*config\.json/);
  assert.match(p.hunch("sync").stdout, /• .*config\.json/);
  p.put(".hunch/config.json", '{ "auto_commit": "nextcommit" }');
  assert.match(configNeeds(p.paths).join(), /auto_commit.*until this is fixed/);
});

test("without a model, a small change nobody explained leaves no record; one that names a choice does", async (t) => {
  const p = project(t), before = process.env.HUNCH_SYNTH_PROVIDER;
  process.env.HUNCH_SYNTH_PROVIDER = "deterministic";
  t.after(() => { if (before === undefined) delete process.env.HUNCH_SYNTH_PROVIDER; else process.env.HUNCH_SYNTH_PROVIDER = before; });
  let text = "export function price(a) { return a * 2; }\n";
  const learned = async (...message: string[]) => {
    p.put("src/price.js", text += "// one more line\n");
    p.git("add", "src"); p.git("commit", "-q", ...message.flatMap((m) => ["-m", m]));
    const s = new HunchStore(p.paths);
    try { return (await syncCommit(s, p.dir, p.git("rev-parse", "HEAD"))).status; } finally { s.close(); }
  };
  assert.equal(await learned("first price"), "written", "a new file with a function is more than a small change");
  assert.equal(await learned("tweak"), "skipped");
  assert.equal(await learned("feat: price rule"), "written");
  assert.equal(await learned("fix: wrong total"), "written");
  assert.equal(await learned("round it", "Because rounding each item was off by a few cents."), "written");
});

test("why shows the reason a commit message gave, not what the diff says", () => {
  const draft = (over: Partial<Decision>) => whyLine(decision({ id: DEC, decision: "Introduced src/a.js: added a.", provenance: inf(), ...over }));
  assert.equal(draft({ context: "Round per order and not per item, because each was off.\nMore. What changed: Introduced src/a.js" }), "Round per order and not per item, because each was off.");
  assert.equal(draft({ context: "What changed: Introduced src/a.js" }), "Introduced src/a.js: added a.");
  assert.equal(draft({ context: "Reason. What changed: x", provenance: prov() }), "Introduced src/a.js: added a.", "a person's own words stay");
});

test("why: a mistyped path, an unknown record, a question and a file without records each get their own answer", (t) => {
  const p = project(t);
  p.put("src/session.js", "export const a = 1;\n"); p.put("test/session.js", "\n"); p.git("add", "-A");
  p.inStore((s) => s.json.put("decisions", decision({ id: DEC, title: "Session kept on the server", related_files: ["src/other.js"] })));
  assert.equal(noSuchFile(p.dir, "src/sesion.js"), "There is no src/sesion.js here. Did you mean src/session.js?");
  assert.equal(noSuchFile(p.dir, "test/sessoin.js"), "There is no test/sessoin.js here. Did you mean test/session.js?");
  assert.equal(noSuchFile(p.dir, "src/nothing-like-it.py"), "There is no src/nothing-like-it.py here.");
  assert.equal(noSuchFile(p.dir, "src/session.js"), null);
  assert.match(p.hunch("why", "src/session.js").stdout, /^Nothing is recorded about this file\.$/m);
  assert.match(p.hunch("why", "src/sesion.js").stdout, /Did you mean src\/session\.js\?/);
  const none = p.hunch("why", "dec_nope");
  assert.deepEqual([none.status, /No record dec_nope/.test(none.stdout)], [1, true]);
  assert.match(p.hunch("why", "why is the session kept on the server").stdout, new RegExp(DEC));
});

test("the update's project step adds the hooks a new version listens to, only where Hunch is set up", (t) => {
  const p = project(t), pinned = (provider: string) => `npx -y --package=hunch-exact@npm:@davesheffer/hunch@1.0.0 hunch hook --provider ${provider}`;
  const mine = { command: "my-own-check" }, cursor = { command: pinned("cursor") };
  p.put(".cursor/hooks.json", JSON.stringify({ version: 1, hooks: { sessionStart: [cursor], preToolUse: [mine, cursor], postToolUse: [cursor] } }));
  p.put(".github/hooks/hunch.json", JSON.stringify({ hooks: { PreToolUse: [{ type: "command", command: "their-own" }] } }));
  p.put(".agents/hooks.json", JSON.stringify({ hunch: { PreToolUse: [{ matcher: "write_to_file", hooks: [{ type: "command", command: pinned("antigravity") }] }] } }));
  const theirs = readFileSync(join(p.dir, ".github/hooks/hunch.json"), "utf8");
  assert.deepEqual(hooksToRenew(p.dir), ["cursor", "antigravity"]);
  const out = p.hunch("integrations", "repair-pins").stdout;
  assert.match(out, /Updated hooks to what this version listens to: \.cursor\/hooks\.json, \.agents\/hooks\.json/);
  const hooks = p.read(".cursor/hooks.json").hooks as Record<string, Array<{ command: string }>>;
  assert.deepEqual(Object.keys(hooks), ["sessionStart", "preToolUse", "postToolUse", "preCompact"]);
  assert.deepEqual(hooks.preToolUse![0], mine);
  assert.equal(hooks.preCompact![0]!.command, hooks.sessionStart![0]!.command, "the same pinned command");
  assert.match(JSON.stringify(p.read(".agents/hooks.json")), /edit_file/);
  assert.equal(readFileSync(join(p.dir, ".github/hooks/hunch.json"), "utf8"), theirs);
  assert.deepEqual(hooksToRenew(p.dir), []);
  for (const other of [".windsurf", ".codex", ".vscode"]) assert.equal(existsSync(join(p.dir, other)), false, other);
});

test("lock and unlock use the name in Git, and still ask the person", (t) => {
  const p = project(t);
  p.put("design/checkout.md", "# Checkout\n");
  const lock = p.hunch("lock", "design/checkout.md");
  assert.equal(lock.status, 1);
  assert.match(lock.stderr, /needs a human to confirm/);
  assert.match(p.hunch("hld-approve", "design/checkout.md").stderr, /no HLD draft/);
  const nameless = spawnSync(process.execPath, hunchCliArgs("lock", "design/checkout.md"), { cwd: p.dir, encoding: "utf8", env: { ...isolatedCliEnv(), GIT_AUTHOR_NAME: "", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "" } });
  assert.match(nameless.stderr, /your name is not known here/);
  rmSync(join(p.dir, "design"), { recursive: true }); // rmSync-ok: the exported design is what goes missing
});
