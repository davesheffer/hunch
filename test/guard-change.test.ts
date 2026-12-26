/** The guard judges what a change does to the code, on a real repository through the real CLI:
 *  code that is only moved, re-indented or commented is not new, code that a diff hides is, and
 *  a change can't drop a rule and break it in one go. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cleanupDir } from "./fixtures.js";

const CLI = resolve("src/cli/index.ts");
const TSX = pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href;

function repo() {
  const root = mkdtempSync(join(tmpdir(), "hunch-guard-"));
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file: string, text: string): void => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  const rule = (id: string, scope: string[], forbids: { deps?: string[]; symbols?: string[]; patterns?: string[] }, extra: Record<string, unknown> = {}): void =>
    write(`.hunch/constraints/${id}.json`, JSON.stringify({
      id, type: "architecture", statement: `rule ${id}`, scope, severity: "blocking", enforcement: "advisory_v1", match: null,
      forbids: { deps: [], symbols: [], patterns: [], ...forbids }, rationale: "", source_decision: null, violations: [], status: "active",
      provenance: { source: "human_confirmed", confidence: 1, evidence: [] }, ...extra,
    }, null, 2) + "\n");
  const commit = (msg = "c"): void => { git("add", "-A"); git("commit", "-q", "-m", msg); };
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["--import", TSX, CLI, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, HUNCH_PRIVATE_DIR: "", HUNCH_PERSON_TOKEN: "" } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  git("init", "-q", "-b", "main");
  write(".gitignore", ".hunch/hunch.sqlite*\n");
  write(".hunch/manifest.json", '{"schema_version": 1}\n');
  return { root, git, write, rule, commit, cli, cleanup: () => cleanupDir(root) };
}
type Repo = ReturnType<typeof repo>;
function withRepo(fn: (r: Repo) => void): void { const r = repo(); try { fn(r); } finally { r.cleanup(); } }

const noLodash = { deps: ["lodash"] };

test("a change that drops, weakens, corrupts or unsigns a rule and breaks it fails, and says to retire it separately", () => withRepo((r) => {
  r.rule("con_a", ["src/**"], noLodash);
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  const ways: Array<[string, RegExp, () => void]> = [
    ["removed", /removes it/, () => rmSync(join(r.root, ".hunch/constraints/con_a.json"))],
    ["warning", /makes it a warning/, () => r.rule("con_a", ["src/**"], noLodash, { severity: "warning" })],
    ["retired", /retires it/, () => r.rule("con_a", ["src/**"], noLodash, { status: "retired" })],
    ["unsigned", /takes its signature off/, () => r.rule("con_a", ["src/**"], noLodash, { provenance: { source: "agent_recorded", confidence: 0.5, evidence: [] } })],
    ["emptied", /makes it check for less/, () => r.rule("con_a", ["src/**"], { deps: ["left-pad"] })],
    ["narrowed", /makes it cover fewer files/, () => r.rule("con_a", ["lib/**"], noLodash)],
    ["excepted", /makes it cover fewer files/, () => r.rule("con_a", ["src/**", "!src/a.ts"], noLodash)],
    ["corrupt", /con_a\.json/, () => r.write(".hunch/constraints/con_a.json", "{ not json")],
  ];
  for (const [name, says, change] of ways) {
    r.git("checkout", "-q", "-B", `b-${name}`, "main");
    change();
    r.write("src/a.ts", 'import _ from "lodash";\nexport const a = _;\n');
    r.commit(name);
    const res = r.cli("check", "--base", "main", "--strict", "--public-only");
    assert.equal(res.code, 1, `${name}: ${res.out}`);
    assert.match(res.out, says, name);
    assert.match(res.out, /retire it in a change of its own/, name);
  }
  const one = r.cli("check", "--commit", "b-removed", "--strict");
  assert.equal(one.code, 1, one.out);
}));

test("only removing a signed rule passes, and the report and the comment name it", () => withRepo((r) => {
  r.rule("con_a", ["src/**"], noLodash);
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  r.git("checkout", "-q", "-b", "b");
  rmSync(join(r.root, ".hunch/constraints/con_a.json"));
  r.commit();
  const comment = join(r.root, "..", `${Date.now()}-comment.md`);
  try {
    const { cli } = r;
    const res = cli("check", "--base", "main", "--strict", "--public-only", "--format", "markdown", "--comment", comment);
    assert.equal(res.code, 0, res.out);
    assert.match(res.out, /This change removes it.*rule con_a/);
    assert.match(execFileSync("cat", [comment], { encoding: "utf8" }), /worth a look[\s\S]*removes it.*con_a/);
  } finally { rmSync(comment, { force: true }); }
}));

test("a rule file nobody can read fails strict with its name; a rule only the base gained is enforced", () => withRepo((r) => {
  r.rule("con_a", ["src/**"], noLodash);
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  r.git("checkout", "-q", "-b", "b");
  r.write("src/b.ts", 'import "left-pad";\n');
  r.commit();
  r.git("checkout", "-q", "main");
  r.rule("con_new", ["src/**"], { deps: ["left-pad"] });
  r.commit();
  r.git("checkout", "-q", "b");
  const late = r.cli("check", "--base", "main", "--strict");
  assert.equal(late.code, 1, late.out);
  assert.match(late.out, /new on the base branch/);
  r.write(".hunch/constraints/con_a.json", "<<<<<<< HEAD\n");
  r.write("src/a.ts", "export const a = 2;\n");
  r.git("add", "-A");
  const res = r.cli("check", "--strict");
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /\.hunch\/constraints\/con_a\.json/);
}));

test("a comparison git can't make is an error that says to fetch, not an empty change", () => withRepo((r) => {
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  r.git("checkout", "-q", "--orphan", "other");
  r.write("src/a.ts", 'import "lodash";\n');
  r.commit();
  for (const args of [["check", "--base", "main"], ["check", "--base", "main", "--strict"], ["veto", "--base", "main"], ["impact", "main"]]) {
    const res = r.cli(...args);
    assert.notEqual(res.code, 0, `${args.join(" ")}: ${res.out}`);
    assert.match(res.out, /full history/i, args.join(" "));
  }
}));

test("an import removed elsewhere excuses a new one only when the rule covered it there", () => withRepo((r) => {
  r.rule("con_a", ["src/**"], noLodash);
  r.write("src/a.ts", 'import _ from "lodash";\nexport const a = _;\n');
  r.write("tools/t.ts", 'import _ from "lodash";\nexport const t = _;\n');
  r.write("src/b.ts", "export const b = 1;\n");
  r.commit();
  // Removed outside the rule, added inside: new.
  r.write("tools/t.ts", "export const t = 1;\n");
  r.write("src/b.ts", 'import _ from "lodash";\nexport const b = _;\n');
  r.git("add", "-A");
  assert.equal(r.cli("check", "--strict").code, 1);
  // Moved between two covered files: not new.
  r.git("reset", "-q", "--hard");
  r.write("src/a.ts", "export const a = 1;\n");
  r.write("src/b.ts", 'import _ from "lodash";\nexport const b = _;\n');
  r.git("add", "-A");
  const moved = r.cli("check", "--strict");
  assert.equal(moved.code, 0, moved.out);
  // A file moved under the rule brings its import along.
  r.git("reset", "-q", "--hard");
  r.git("mv", "tools/t.ts", "src/t.ts");
  assert.equal(r.cli("check", "--strict").code, 1);
}));

const KEPT = `import { log } from "./log.js";
export function run(x: string) {
  eval(x);
  log(x);
}
`;
test("unchanged code that is re-indented, commented or talked about is not a break", () => withRepo((r) => {
  r.rule("con_eval", ["src/**", "**/*.md"], { symbols: ["eval"] });
  r.rule("con_dep", ["**"], noLodash);
  r.write("src/a.ts", KEPT);
  r.write("README.md", "# x\n");
  r.commit();
  const innocent: Array<[string, () => void]> = [
    ["re-indented", () => r.write("src/a.ts", KEPT.replace("  eval(x);", "  if (x) {\n    eval(x);\n  }"))],
    ["comment added", () => r.write("src/a.ts", KEPT.replace("eval(x);", "eval(x); // kept: see the ticket"))],
    ["block comment", () => r.write("src/a.ts", `/*\n eval(x) is bad, and so is\n import _ from "lodash";\n*/\n${KEPT}`)],
    ["sample in a template", () => r.write("src/a.ts", `${KEPT}export const sample = \`\nimport _ from "lodash";\neval(code);\n\`;\n`)],
    ["markdown", () => r.write("README.md", '# x\n```ts\nimport _ from "lodash";\n```\n')],
  ];
  for (const [name, change] of innocent) {
    r.git("reset", "-q", "--hard");
    change();
    r.git("add", "-A");
    const res = r.cli("check", "--strict");
    assert.equal(res.code, 0, `${name}: ${res.out}`);
    assert.doesNotMatch(res.out, /breaks it/, name);
  }
}));

test("code hidden from a line-by-line diff is still a break", () => withRepo((r) => {
  r.rule("con_eval", ["src/**"], { symbols: ["eval"] });
  r.rule("con_sql", ["src/**"], { patterns: ["DROP TABLE"] });
  r.rule("con_docs", ["docs/**"], { patterns: ["internal\\.example\\.com"] });
  const parked = `export function run(x: string) {\n  /*\n  eval(x);\n  */\n}\n`;
  r.write("src/a.ts", parked);
  r.write("docs/a.md", "# x\n");
  r.write(".gitattributes", "src/hidden.ts -diff\n");
  r.write("src/hidden.ts", "export const h = 1;\n");
  r.commit();
  const breaks: Array<[string, () => void]> = [
    ["comment marks taken away", () => r.write("src/a.ts", parked.replace("  /*\n", "").replace("  */\n", ""))],
    ["after a comment on the line", () => r.write("src/a.ts", "/* ok */ eval(1);\n")],
    ["inside a template expression", () => r.write("src/a.ts", "export const s = `a ${eval(1)}`;\n")],
    ["a pattern in a string", () => r.write("src/a.ts", 'export const q = "DROP TABLE users";\n')],
    ["a text rule on a document", () => r.write("docs/a.md", "See http://internal.example.com/x\n")],
    ["a file marked -diff", () => r.write("src/hidden.ts", "eval(1);\n")],
  ];
  for (const [name, change] of breaks) {
    r.git("reset", "-q", "--hard");
    change();
    r.git("add", "-A");
    const res = r.cli("check", "--strict");
    assert.equal(res.code, 1, `${name}: ${res.out}`);
  }
}));

test("the report stays readable: files are capped, drafts are marked, an unknown format is refused", () => withRepo((r) => {
  r.rule("con_seen", ["**"], {}, { forbids: null, statement: "keep it small" });
  r.rule("con_draft", ["src/**"], noLodash, { status: "draft", provenance: { source: "agent_recorded", confidence: 0.5, evidence: [] } });
  r.commit();
  for (let i = 0; i < 1500; i++) r.write(`src/some/rather/long/folder/name/to/fill/space/file-number-${i}.ts`, 'import "lodash";\n');
  r.git("add", "-A");
  const res = r.cli("check", "--strict", "--format", "markdown", "--public-only");
  assert.equal(res.code, 0, res.out.slice(0, 2000));
  assert.ok(res.out.length < 65_536, `${res.out.length} characters`);
  assert.match(res.out, /and 1490 more/);
  assert.match(res.out, /draft: nobody signed it yet/);
  const bogus = r.cli("check", "--format", "bogus");
  assert.equal(bogus.code, 1);
  assert.match(bogus.out, /unknown --format "bogus"/);
}));

test("a rule that could never work is refused with what to write instead; braces work; a stored one still loads", () => withRepo((r) => {
  r.write("src/api/a.py", "x = 1\n");
  r.write("src/web/a.ts", "export const a = 1;\n");
  r.commit();
  const bad: Array<[RegExp, string[]]> = [
    [/statement is empty/, ["  ", "--scope", "src/**"]],
    [/regular expression/, ["no parens", "--scope", "src/**", "--match", "("]],
    [/only leaves files out/, ["not legacy", "--scope", "!src/legacy/**"]],
    [/after one "!"/, ["not legacy", "--scope", "src/**,!!src/legacy/**"]],
    [/braces don't match up/, ["open brace", "--scope", "src/{api,web/**"]],
    [/which files the rule covers/, ["no scope at all"]],
  ];
  for (const [says, args] of bad) {
    const res = r.cli("record-constraint", ...args);
    assert.equal(res.code, 1, `${args[0]}: ${res.out}`);
    assert.match(res.out, says);
  }
  assert.match(r.cli("record-constraint", "no requests", "--scope", "src/api/*.py", "--forbid-dep", "requests").out, /JavaScript and TypeScript imports only/);
  r.rule("con_brace", ["src/{api,web}/**"], noLodash);
  r.rule("con_dead", ["!src/**"], { patterns: ["("] });
  r.commit();
  r.write("src/web/a.ts", 'import "lodash";\n');
  r.git("add", "-A");
  const res = r.cli("check", "--strict");
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /con_brace/);
  assert.doesNotMatch(res.out, /cannot be read/);
}));

test("a rule leaves out what its scope excludes, and the exclusion follows a renamed file", () => withRepo((r) => {
  r.write("src/a.ts", "export const a = 1;\n");
  r.write("src/legacy.ts", "export const l = 1;\nexport const m = 2;\nexport const n = 3;\n");
  r.commit();
  const made = r.cli("record-constraint", "no lodash", "--scope", "src/**,!src/legacy.ts", "--forbid-dep", "lodash");
  assert.equal(made.code, 0, made.out);
  r.rule("con_except", ["!src/legacy.ts", "src/**"], noLodash);
  r.commit();
  r.write("src/legacy.ts", 'import "lodash";\nexport const l = 1;\nexport const m = 2;\nexport const n = 3;\n');
  r.git("add", "-A");
  assert.equal(r.cli("check", "--strict").code, 0);
  r.git("mv", "src/legacy.ts", "src/older.ts");
  const moved = r.cli("check", "--strict");
  assert.equal(moved.code, 0, moved.out);
  r.write("src/a.ts", 'import "lodash";\nexport const a = 1;\n');
  r.git("add", "-A");
  const broken = r.cli("check", "--strict");
  assert.equal(broken.code, 1, broken.out);
  assert.match(broken.out, /con_except/);
}));

test("the report never says a change is not blocked while an architecture rule fails it", () => withRepo((r) => {
  r.rule("con_seen", ["src/**"], {}, { forbids: null, severity: "warning", statement: "keep it small" });
  r.write("src/a.ts", "export function low() { return 1; }\nexport function top() { return 1; }\n");
  r.write(".hunch/decisions/dec_inv.json", JSON.stringify({
    id: "dec_inv", title: "top never calls low", status: "accepted", context: "", decision: "top not-calls low", date: "2026-01-01T00:00:00Z",
    conformance: [{ assert: "not-calls", subject: "top", object: "low", transitive: false }],
    provenance: { source: "human_confirmed", confidence: 1, evidence: [] },
  }, null, 2));
  r.commit();
  r.write("src/a.ts", "export function low() { return 1; }\nexport function top() { return low(); }\n");
  r.git("add", "-A");
  for (const format of ["text", "markdown"]) {
    const res = r.cli("check", "--strict", "--format", format);
    assert.equal(res.code, 1, res.out);
    assert.doesNotMatch(res.out, /not blocking|NOT blocked/i, format);
    assert.match(res.out, /1 recorded architecture rule\(s\) that no longer hold/, format);
  }
}));

test("without a person nothing gets signed: conform --add leaves a draft that fails nothing, policy accept is refused whatever --actor says", () => withRepo((r) => {
  r.write("src/a.ts", "export function low() { return 1; }\nexport function top() { return low(); }\n");
  r.commit();
  const add = ["conform", "--add", "top never calls low", "--assert", "not-calls", "--subject", "top", "--object", "low"];
  const made = r.cli(...add);
  assert.equal(made.code, 0, made.out);
  assert.match(made.out, /recorded as a DRAFT/);
  assert.match(made.out, /⚠ the code does not match it today: /);
  const id = /invariant (dec_\w+)/.exec(made.out)![1]!;
  const record = JSON.parse(readFileSync(join(r.root, `.hunch/decisions/${id}.json`), "utf8")) as { status: string; provenance: { source: string } };
  assert.equal(record.status, "proposed");
  assert.equal(record.provenance.source, "agent_recorded");
  const strict = r.cli("conform", "--strict");
  assert.equal(strict.code, 0, strict.out);
  assert.match(strict.out, /⚠ dec_\w+.*draft: nobody signed it yet/);
  assert.doesNotMatch(strict.out, /✅ the code satisfies every/);
  assert.match(strict.out, /no signed invariant is broken, but the code does not match 1 draft/);
  const typo = r.cli("conform", "--add", "top never calls lwo", "--assert", "not-calls", "--subject", "top", "--object", "lwo");
  assert.match(typo.out, /⚠ check the names: target "lwo" not found/);
  assert.equal(r.cli(...add).code, 4, "an existing invariant is not re-recorded without a person");
  const accept = r.cli("policy", "accept", "pol_x", "--blocking", "--actor", "human:someone");
  assert.equal(accept.code, 4, accept.out);
  assert.match(accept.out, /Only a person can activate a policy/);
}));
