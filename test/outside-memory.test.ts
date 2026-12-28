/** Memory that lives outside the code repository: where it may be put, what a clone remembers about
 *  it, what a check without it says, and what happens when its folder or a record in it is broken. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ciWorkflowYaml } from "../src/integrations/ciAction.js";
import { KEEP_OUT, NOT_CHECKED } from "../src/integrations/keepOut.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, commitAndWait, personTokenEnv } from "./fixtures.js";
import { anyFileHolds, cli, hook, makeTeam, mcp, sharedHistory, type Member } from "./team-fixture.js";

const git = (m: Member, ...args: string[]): string => execFileSync("git", args, { cwd: m.root, env: m.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function solo(): { m: Member; base: string } {
  const base = mkdtempSync(join(tmpdir(), "hunch-outside-")), root = join(base, "work", "code"), home = join(base, "home");
  mkdirSync(join(root, "src"), { recursive: true }); mkdirSync(home);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_DAEMON: "0", HUNCH_EMBEDDINGS: "off", GIT_ALLOW_PROTOCOL: "file" };
  for (const k of ["HUNCH_PERSON_TOKEN", "CI"]) delete env[k];
  const m = { name: "Solo", root, env };
  git(m, "init", "-q", "-b", "main"); git(m, "config", "user.name", "Solo"); git(m, "config", "user.email", "s@s.test");
  writeFileSync(join(root, "src/a.ts"), "export const a = 1;\n");
  git(m, "add", "-A"); git(m, "commit", "-qm", "start");
  return { m, base };
}

test("a private memory is never put in, around or as the code repository, and no other folder becomes a Git repository", { timeout: 300_000 }, () => {
  const { m, base } = solo();
  try {
    const parent = join(base, "work");
    mkdirSync(join(base, "notes")); writeFileSync(join(base, "notes/diary.txt"), "mine\n");
    for (const [dir, why] of [[".", /is this code repository/], ["..", /holds this code repository/], ["./src", /Git does not ignore it/], ["../.hunch", /holds this code repository/], ["../../notes/.hunch", /holds other files/]] as const) {
      assert.match(cli(m, ["private", dir], { status: 1 }), why, dir);
    }
    for (const dir of [parent, base, join(base, "notes")]) assert.ok(!existsSync(join(dir, ".git")), `no git init in ${dir}`);
    assert.ok(!existsSync(join(m.root, "decisions")) && !existsSync(join(m.root, "src/.hunch")));
    // An ordinary folder beside the code: that folder becomes the repository, not the one around it.
    cli(m, ["private", "../mem", "--no-hook"]);
    assert.ok(existsSync(join(parent, "mem/.git")) && existsSync(join(parent, "mem/.hunch/decisions")) && !existsSync(join(parent, ".git")));
    // An earlier release let it be the code repository: nothing is saved there any more.
    writeFileSync(join(m.root, ".git/hunch/local.json"), JSON.stringify({ privateDir: m.root, autoCommit: true, mode: "private" }));
    rmSync(join(m.root, ".hunch/local.json"), { force: true });
    assert.match(cli(m, ["status"], { status: 1 }), /is this code repository, or holds it/);
  } finally { cleanupDir(base); }
});

test("plain `hunch private` and `hunch shared` show how things are and change nothing before a person says yes", { timeout: 300_000 }, () => {
  const nobody = { HUNCH_PERSON_TOKEN: "" };
  for (const command of ["private", "shared"]) {
    const { m, base } = solo();
    try {
      cli(m, ["init", "--no-index", "--no-providers"]);
      const person = personTokenEnv(join(base, "person"));
      mkdirSync(join(m.root, ".hunch/decisions"), { recursive: true });
      writeFileSync(join(m.root, ".hunch/decisions/dec_stays000001.json"), JSON.stringify({ id: "dec_stays000001", title: "Stays here", status: "accepted", context: "", decision: "Keep it.", date: "2026-01-01T00:00:00.000Z", provenance: { source: "human_confirmed", confidence: 1, evidence: [], last_verified: "2026-01-01T00:00:00.000Z" } }));
      git(m, "add", "-A"); commitAndWait(m.root, () => git(m, "commit", "-qm", "memory"));
      const tree = (): Record<string, string> => Object.fromEntries((readdirSync(m.root, { recursive: true, withFileTypes: true }))
        .filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).filter((f) => !/[\\/](?:index|hunch\.sqlite.*|index\.db.*)$|\.hunch-cache/.test(f) || f.includes(join(".hunch", "edges")))
        .map((f) => [f, readFileSync(f, "base64")]));
      const before = tree();
      for (const args of [[command], [command, "--no-hook", "--no-auto-commit"]]) {
        const said = cli(m, args, { status: 4, env: nobody });
        assert.match(said, /no memory outside this repository is connected[\s\S]*1 record\(s\) in this repository: 1 decisions/);
        assert.equal(/move all 1 record\(s\) there/.test(said), command === "private", said);
        assert.equal(/change Hunch's Git hooks/.test(said), args.length === 1, said);
        assert.match(said, new RegExp(`Only a person can set up a ${command} memory[\\s\\S]*Nothing was changed`));
        assert.deepEqual(tree(), before, args.join(" "));
      }
      assert.match(cli(m, [command], { env: person }), /overlay enabled/, "with a person's yes it goes on");
      assert.equal(existsSync(join(m.root, ".hunch/decisions/dec_stays000001.json")), command === "shared");
      const after = tree();
      assert.match(cli(m, [command], { status: 4, env: nobody }), new RegExp(`connected to a ${command} memory: .*\\.hunch-private.*only on this machine`));
      assert.deepEqual(tree(), after, "asked again, it still only shows");
    } finally { cleanupDir(base); }
  }
});

test("plain `hunch private` and `hunch shared` work, and a memory folder that is gone says so and how to get it back", { timeout: 300_000 }, () => {
  for (const command of ["private", "shared"]) {
    const { m, base } = solo(), env = personTokenEnv(join(base, "person"));
    try {
      assert.match(cli(m, [command, "--no-hook"], { env }), /overlay enabled/);
      cleanupDir(join(m.root, ".hunch-private"));
      const said = cli(m, ["doctor"], { status: 1 });
      assert.match(said, /memory is kept in .*\.hunch-private.*that folder is missing/);
      assert.match(said, new RegExp(`hunch ${command}\``));
      assert.doesNotMatch(said, /publication boundary/);
      cli(m, [command, "--no-hook"], { env });
      cli(m, ["status"]);
      cleanupDir(join(m.root, ".hunch-private/.git"));
      assert.match(cli(m, ["status"], { status: 1 }), /no longer a Git repository/);
    } finally { cleanupDir(base); }
  }
});

test("a team member whose memory folder is gone gets it back with the command Hunch names, and its MCP server by itself", { timeout: 240_000 }, async () => {
  const team = makeTeam(["Dana", "Eli"]);
  try {
    const eli = team.members[1]!;
    cleanupDir(join(eli.root, ".hunch-private"));
    cli(eli, ["shared", "--trust"]);
    assert.ok(existsSync(join(eli.root, ".hunch-private/.hunch")));
    cleanupDir(join(eli.root, ".hunch-private"));
    const [said] = await mcp(eli, [["hunch_record_decision", { decision: { title: "Back again", decision: "zebra-back", related_files: ["src/pay.ts"] } }]]);
    assert.ok(sharedHistory(team).includes("zebra-back"), said);
  } finally { cleanupDir(team.base); }
});

test("a clone remembers that its memory lives outside, also on a branch from before that", { timeout: 300_000 }, async () => {
  const { m, base } = solo();
  try {
    cli(m, ["private", "../mem", "--migrate", "--no-hook"]);
    git(m, "add", "-A"); git(m, "commit", "-qm", "memory moves out");
    git(m, "checkout", "-q", "-b", "old", "HEAD~1");
    const [said] = await mcp(m, [["hunch_record_decision", { decision: { title: "zebra-kept", decision: "zebra-kept", related_files: ["src/a.ts"] } }]]);
    assert.doesNotMatch(said!, /^Refused/);
    assert.ok(anyFileHolds(join(base, "work/mem"), "zebra-kept"), said);
    git(m, "add", "-A");
    assert.ok(!git(m, "diff", "--cached", "HEAD").includes("zebra-kept"));
    // Back on purpose: the branch says so itself.
    const config = join(m.root, ".hunch/config.json");
    mkdirSync(join(m.root, ".hunch"), { recursive: true });
    writeFileSync(config, JSON.stringify({ ...(existsSync(config) ? JSON.parse(readFileSync(config, "utf8")) as object : {}), memory: { home: "repo" } }));
    await mcp(m, [["hunch_record_decision", { decision: { title: "okapi-open", decision: "okapi-open", related_files: ["src/a.ts"] } }]]);
    assert.ok(anyFileHolds(join(m.root, ".hunch/decisions"), "okapi-open"));
  } finally { cleanupDir(base); }
});

test("--public-only needs no shared memory, reads none, and says what it did not check", { timeout: 300_000 }, async () => {
  const team = makeTeam(["Dana"]);
  try {
    const dana = team.members[0]!;
    cli(dana, ["record-constraint", "Never zebra-kept", "--scope", "src/pay.ts"]);
    writeFileSync(join(dana.root, "src/pay.ts"), "export const pay = (n: number) => n * 2;\n");
    git(dana, "commit", "-qam", "change pay"); git(dana, "push", "-q", "origin", "HEAD:main");
    const root = join(team.base, "runner");
    git(dana, "clone", "-q", join(team.base, "code.git"), root);
    // The runner has never connected; the member's own clone could read the memory and must not.
    for (const m of [{ ...dana, root, env: { ...dana.env, HOME: join(team.base, "nobody"), XDG_CONFIG_HOME: join(team.base, "nobody/.config") } }, dana]) {
      const run = (...args: string[]) => execFileSync(process.execPath, hunchCliArgs(...args), { cwd: m.root, env: m.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const said = {
        check: run("check", "--base", "HEAD~1", "--strict", "--format", "markdown", "--public-only"),
        veto: run("veto", "--base", "HEAD~1", "--strict", "--public-only"),
        drift: run("drift", "--public-only"),
        index: run("index", "--no-auto-commit", "--public-only"),
      };
      // A review job takes anything on the error stream for a breakdown: the note is in the report.
      const sarif = spawnSync(process.execPath, hunchCliArgs("check", "--base", "HEAD~1", "--strict", "--format", "sarif", "--public-only"), { cwd: m.root, env: m.env, encoding: "utf8" });
      assert.equal(sarif.stderr, "");
      assert.equal(JSON.parse(sarif.stdout).runs[0].invocations[0].toolExecutionNotifications[0].message.text, NOT_CHECKED);
      for (const [name, text] of Object.entries(said)) {
        assert.doesNotMatch(text, /zebra-kept/, name);
        if (name !== "index") assert.equal(text.split(NOT_CHECKED).length, 2, `${name} says it once:\n${text}`);
      }
    }
    // With its memory in the code repository there is nothing to add.
    const { m, base } = solo();
    try { assert.ok(!cli(m, ["check", "--commit", "HEAD", "--public-only"]).includes(NOT_CHECKED)); } finally { cleanupDir(base); }
    for (const yaml of [ciWorkflowYaml(), readFileSync(new URL("../.github/workflows/hunch-guard.yml", import.meta.url), "utf8")]) {
      const step = yaml.slice(yaml.indexOf("if grep -qxF")).split("\n").slice(0, 3).map((l) => l.trim()).join("\n");
      writeFileSync(join(root, "hunch-report.md"), `ok\n> ${NOT_CHECKED}\n`);
      assert.match(execFileSync("bash", ["-c", step], { cwd: root, encoding: "utf8" }), /^::warning title=Hunch::.*were not checked/);
      writeFileSync(join(root, "hunch-report.md"), "ok\n");
      assert.equal(execFileSync("bash", ["-c", step], { cwd: root, encoding: "utf8" }), "");
    }
  } finally { cleanupDir(team.base); }
});

test("rules that arrive by rule file come with the keep-out line, once per session", { timeout: 240_000 }, () => {
  const team = makeTeam(["Dana"]);
  try {
    const dana = team.members[0]!;
    mkdirSync(join(dana.root, ".claude"), { recursive: true });
    const start = (session: string) => hook(dana, { hook_event_name: "SessionStart", source: "startup", session_id: session });
    assert.ok(!start(randomUUID()).includes(KEEP_OUT), "nothing from outside, nothing to say");
    cli(dana, ["record-constraint", "Never zebra-kept", "--scope", "src/pay.ts"]);
    const session = randomUUID();
    const told = start(session) + hook(dana, { hook_event_name: "PreToolUse", session_id: session, tool_name: "Edit", tool_input: { file_path: join(dana.root, "src/pay.ts"), old_string: "n;", new_string: "n * 2;" } });
    assert.ok(readdirSync(join(dana.root, ".claude/rules/hunch")).some((f) => f.endsWith(".md")));
    assert.equal(told.split(KEEP_OUT).length, 2, told);
  } finally { cleanupDir(team.base); }
});

test("a record that is not JSON any more is never sent over the good one, and status and doctor say how to restore it", { timeout: 300_000 }, async () => {
  const team = makeTeam(["Dana", "Eli"]);
  try {
    const [dana, eli] = team.members as [Member, Member];
    const [said] = await mcp(dana, [["hunch_record_decision", { decision: { title: "Good one", decision: "zebra-good", related_files: ["src/pay.ts"] } }]]);
    const id = /dec_\w+/.exec(said!)![0], store = join(dana.root, ".hunch-private/.hunch"), file = join(store, "decisions", `${id}.json`);
    writeFileSync(file, "{ broken");
    const added = cli(dana, ["new", "decision", "--title", "Another", "--text", "okapi-other", "--file", "src/mail.ts"]);
    assert.ok(sharedHistory(team).includes("okapi-other"), added);
    assert.ok(!sharedHistory(team).includes("{ broken"));
    assert.equal(readFileSync(file, "utf8"), "{ broken", "and it is not deleted either");
    for (const command of ["status", "doctor --details"]) assert.match(cli(dana, command.split(" ")), new RegExp(`${id}\\.json can't be read[^\\n]*git -C "[^"]+" checkout HEAD -- ${id}\\.json`), command);
    // Someone else's news still arrives.
    cli(eli, ["new", "decision", "--title", "From Eli", "--text", "lemur-news", "--file", "src/mail.ts"]);
    assert.match(cli(dana, ["now"]), /From Eli/);
    execFileSync("git", ["-C", join(store, "decisions"), "checkout", "HEAD", "--", `${id}.json`], { env: dana.env });
    assert.doesNotMatch(cli(dana, ["status"]), /can't be read/);
    // The overlay wiki's pages stay on the machine that made them; elsewhere that is not staleness.
    cli(dana, ["index"]); cli(dana, ["wiki", "--private", "--no-llm"]);
    cli(dana, ["shared", "--sync"]); cli(eli, ["now"]);
    assert.match(cli(eli, ["wiki", "--check", "--private"]), /made on another machine/);
    // Said for what it is, and only a rule or a decision can be signed.
    assert.match(cli(dana, ["record-constraint", "Whole cents", "--scope", "src/pay.ts"]), /sent to the team/);
    assert.doesNotMatch(cli(dana, ["new", "finding", "--title", "Slow", "--text", "Slow", "--file", "src/pay.ts"]), /--confirm/);
  } finally { cleanupDir(team.base); }
});

test("importing ADRs while working privately leaves out only the ones everyone already has", { timeout: 240_000 }, () => {
  const team = makeTeam(["Dana"]);
  try {
    const dana = team.members[0]!, adr = (n: number) => { mkdirSync(join(dana.root, "docs/adr"), { recursive: true }); writeFileSync(join(dana.root, `docs/adr/000${n}-a.md`), `# ${n}. Choice ${n}\n\nDate: 2026-01-0${n}\n\n## Status\n\nAccepted\n\n## Context\n\nc\n\n## Decision\n\nd${n}\n\n## Consequences\n\ne\n`); };
    adr(1); cli(dana, ["import-adr", "docs/adr"]);
    cli(dana, ["work", "private"]);
    adr(2);
    const said = cli(dana, ["import-adr", "docs/adr"]);
    assert.match(said, /1 ADR\(s\) already in the memory everyone reads were left as they are/);
    assert.match(said, /imported 1 ADR\(s\)/);
    assert.ok(!sharedHistory(team).includes("Choice 2"));
  } finally { cleanupDir(team.base); }
});
