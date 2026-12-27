/** What the terminal answers when something is mistyped, piped, private or not in force: an unknown
 *  name is an error with a non-zero exit code, `--json` prints JSON alone, and labels are true. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { dim } from "../src/cli/invocation.js";

let sandbox: string, root: string, env: NodeJS.ProcessEnv;
const run = (args: string[], cwd = root, extra: NodeJS.ProcessEnv = {}): { status: number | null; stdout: string; stderr: string } => {
  const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};
const refused = (args: string[], says: RegExp, cwd = root): void => {
  const r = run(args, cwd);
  assert.equal(r.status, 1, `hunch ${args.join(" ")}: ${r.stdout}${r.stderr}`);
  assert.match(r.stderr, says);
  assert.doesNotMatch(r.stderr, /\n\s+at /, "no stack trace");
};
const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, env, encoding: "utf8" }).trim();
const records = (kind: string): string[] => existsSync(join(root, ".hunch", kind)) ? readdirSync(join(root, ".hunch", kind)).filter((f) => f !== "index.json") : [];

before(() => {
  sandbox = tempDir("hunch-cli-answers-");
  root = join(sandbox, "repo");
  mkdirSync(join(root, "src"), { recursive: true });
  env = isolatedCliEnv({ HOME: sandbox, USERPROFILE: sandbox, HUNCH_PRIVATE_DIR: "", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
  delete env.HUNCH_PERSON_TOKEN;
  delete env.NO_COLOR;
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root, env });
  git("add", "-A");
  git("commit", "-qm", "init");
  const made = run(["index", "--no-auto-commit"]);
  assert.equal(made.status, 0, made.stderr);
});
after(() => cleanupDir(sandbox));

test("a commit, branch or policy that doesn't exist is an error", () => {
  refused(["sync", "nope"], /no commit "nope"/);
  refused(["repair", "nope"], /no commit "nope"/);
  refused(["compare", "main", "nope"], /no branch or commit named "nope"/);
  refused(["policy", "prove", "nope"], /no policy nope/);
  const plain = join(sandbox, "plain");
  mkdirSync(plain);
  execFileSync("git", ["init", "-q"], { cwd: plain, env });
  refused(["policy", "prove", "nope"], /no policy nope/, plain);
  assert.equal(existsSync(join(plain, ".hunch")), false, "asking creates nothing");
});

test("a value an option can't take is refused, not replaced by the default", () => {
  refused(["stats", "--since", "bogus"], /--since takes a number and a unit/);
  refused(["task", "stats", "--days", "x"], /--days must be a number, 0 or more \(got "x"\)/);
  refused(["fragile", "--limit", "many"], /--limit must be a number/);
});

test("a test command that can't start records no bug", () => {
  refused(["test", "no-such-runner-xyz"], /could not run "no-such-runner-xyz".*Nothing was recorded/);
  assert.deepEqual(records("bugs"), []);
});

test("--json prints JSON alone, and piped output has no colour codes", () => {
  const snap = run(["workspaces", "snapshot", "--json"]);
  assert.equal(snap.status, 0, snap.stderr);
  assert.ok(JSON.parse(snap.stdout).machine);
  assert.match(snap.stderr, /No memory overlay is configured/);
  const doctor = run(["doctor", "--details"]);
  assert.doesNotMatch(doctor.stdout + doctor.stderr, /\u001b\[/);
});

test("dim text is for a terminal without NO_COLOR", () => {
  const tty = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  const was = process.env.NO_COLOR;
  try {
    Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
    delete process.env.NO_COLOR;
    assert.equal(dim("x"), "\x1b[2mx\x1b[0m");
    process.env.NO_COLOR = "1";
    assert.equal(dim("x"), "x");
  } finally {
    if (was === undefined) delete process.env.NO_COLOR; else process.env.NO_COLOR = was;
    if (tty) Object.defineProperty(process.stdout, "isTTY", tty); else delete (process.stdout as { isTTY?: boolean }).isTTY;
  }
});

test("a finding is not offered for signing, which only decisions and rules take", () => {
  const r = run(["new", "finding", "--title", "Slow query", "--text", "Lists take 4 s", "--file", "src/a.ts", "--evidence", "EXPLAIN"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /✓ added finding fnd_\w+\n/);
  assert.doesNotMatch(r.stdout, /review --confirm/);
});

test("a draft rule and a private record say so in why, query and findings", () => {
  assert.equal(run(["record-constraint", "Never import lodash here", "--scope", "src/**"]).status, 0);
  assert.equal(run(["work", "private"]).status, 0);
  const d = run(["new", "decision", "--title", "Secret pricing plan", "--text", "Raise lodash prices", "--file", "src/a.ts", "--json"]);
  const id = JSON.parse(d.stdout).id as string;
  assert.equal(run(["new", "finding", "--title", "Hidden cost", "--text", "Lodash bill doubled", "--file", "src/a.ts"]).status, 0);
  const why = run(["why", "src/a.ts"]).stdout;
  assert.match(why, /con_\w+ \[warning · draft, not in force\] Never import lodash/);
  assert.match(why, new RegExp(`${id} \\[accepted\\] \\(private\\)`));
  assert.match(run(["why", id]).stdout.split("\n")[0]!, /\(private\)$/);
  assert.equal(JSON.parse(run(["why", "src/a.ts", "--json"]).stdout).decisions.find((x: { id: string }) => x.id === id).private, true);
  const query = run(["query", "lodash"]).stdout;
  assert.match(query, /\[constraints · draft, not in force\] con_/);
  assert.match(query, new RegExp(`${id} \\(private\\)`));
  const findings = run(["findings"]).stdout;
  assert.match(findings, /Hidden cost \(fnd_\w+, observed [\d-]+, private\)/);
  assert.match(findings, /Slow query \(fnd_\w+, observed [\d-]+\)/);
  // Documented in docs/person-actions.md: a person-only action refused for want of a person exits 4.
  assert.equal(run(["work", "shared"]).status, 4);
  assert.equal(run(["work", "share", id]).status, 4);
});

test("a busy port is one line", async () => {
  const busy = createServer();
  await new Promise<void>((done) => busy.listen(0, "127.0.0.1", done));
  const port = String((busy.address() as AddressInfo).port);
  const start = (args: string[]): Promise<{ code: number | null; err: string }> => new Promise((done) => {
    const child = spawn(process.execPath, hunchCliArgs(...args), { cwd: root, env, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => done({ code, err }));
  });
  try {
    refused(["serve"], /no serve config at .*hunch-serve\.json\. Create one with `hunch serve init/);
    assert.equal(run(["serve", "init", "--partition", "user:t", "--root", join(sandbox, "part"), "--principal", "t"]).status, 0);
    const r = await start(["serve", "--port", port]);
    assert.equal(r.code, 1);
    assert.match(r.err, new RegExp(`port ${port} is in use; pass another one with --port`));
    assert.doesNotMatch(r.err, /\n\s+at /);
  } finally { busy.close(); }
});

test("export-adr writes where it says, and only inside the repository", () => {
  refused(["export-adr", "../../out"], /cannot export to \.\.\/\.\.\/out: give a directory inside this repository/);
  refused(["export-adr", join(sandbox, "out")], /inside this repository/);
  refused(["export-adr", ".hunch/adr"], /outside \.hunch\//);
  assert.equal(existsSync(join(sandbox, "out")), false);
  run(["new", "decision", "--title", "Use one cart", "--text", "One cart per user", "--file", "src/a.ts"]);
  const dir = join(root, ".hunch", "decisions");
  mkdirSync(dir, { recursive: true });
  const pub = { id: "dec_pub0000001", title: "Use one cart", topic: null, status: "accepted", context: "", decision: "One cart", consequences: [], alternatives_rejected: [], related_components: [], related_files: ["src/a.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00.000Z", valid_to: null, provenance: { source: "agent_recorded", confidence: 0.7, evidence: [] }, date: "2026-01-01T00:00:00.000Z" };
  writeFileSync(join(dir, `${pub.id}.json`), JSON.stringify(pub));
  const r = run(["export-adr", join(root, "docs", "made")]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /exported 1 ADR\(s\) to docs\/made/);
  assert.equal(readdirSync(join(root, "docs", "made")).length, 1);
  assert.doesNotMatch(run(["drift"]).stdout, /madr|docs\/made/i, "the exported files are found again");
});

test("importing ADRs asks nobody: they work as unsigned advice", () => {
  const repo = join(sandbox, "adrs"); // its own: the shared one works privately by now
  const dir = join(repo, "docs", "adr");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "0001-use-postgres.md"), "# 1. Use Postgres\n\nDate: 2025-01-02\n\n## Status\n\nAccepted\n\n## Context\n\nc\n\n## Decision\n\nWe use Postgres.\n");
  writeFileSync(join(dir, "0002-empty.md"), "");
  writeFileSync(join(dir, "0003-binary.md"), Buffer.from([0x89, 0x50, 0, 1]));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo, env });
  const r = run(["import-adr"], repo);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /0002-empty\.md: empty — skipped/);
  assert.match(r.stdout, /0003-binary\.md: not a text file — skipped/);
  assert.match(r.stdout, /imported 1 ADR\(s\)/);
  assert.match(r.stdout, /hunch signoff --all/);
  const id = JSON.parse(run(["why", "docs/adr/0001-use-postgres.md", "--json"], repo).stdout).decisions[0].id as string;
  assert.equal(JSON.parse(run(["why", id, "--json"], repo).stdout).record.valid_from, "2025-01-02");
  const asked = run(["escalations"], repo);
  assert.equal(asked.status, 0, asked.stdout);
  assert.match(run(["signoff", "--all"], repo).stdout, /Use Postgres/);
});

test("looking at a repository without Hunch leaves no file behind", () => {
  const plain = join(sandbox, "untouched");
  mkdirSync(plain);
  execFileSync("git", ["init", "-q"], { cwd: plain, env });
  writeFileSync(join(plain, "a.ts"), "export const a = 1;\n");
  for (const args of [["report"], ["served"], ["doctor", "--details"], ["conform"]]) run(args, plain);
  assert.deepEqual(readdirSync(plain).sort(), [".git", "a.ts"]);
});

test("signoff about a record that isn't waiting is an error, not the list", () => refused(["signoff", "dec_0000000000"], /dec_0000000000 is not waiting/));

test("now keeps quiet about task ranking until something was measured", () => {
  const r = run(["now"]);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /task ranking/);
});
