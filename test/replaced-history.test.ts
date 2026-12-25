/** A memory repository whose history was replaced is not joined and not pushed over. That must be
 *  said, with a way on that keeps what still waits on this machine. */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, renameSync } from "node:fs";
import { join } from "node:path";
import { cli, hook, makeTeam, mcp, sharedHistory, type Member, type Team } from "./team-fixture.js";
import { cleanupDir } from "./fixtures.js";

const git = (m: Member, cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, env: { ...m.env, GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "x@x", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "x@x" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const add = (title: string): [string, Record<string, unknown>] => ["hunch_record_decision", { decision: { title, decision: `${title}.`, related_files: ["src/pay.ts"] } }];
/** Somebody rewrites the memory repository to one fresh commit with the same files. */
function rewrite(team: Team, m: Member): void {
  const work = mkdtempSync(join(team.base, "rewrite-"));
  git(m, team.base, "clone", "-q", team.memory, work);
  git(m, work, "checkout", "-q", "--orphan", "fresh");
  git(m, work, "commit", "-qm", "history cleaned");
  git(m, work, "push", "-q", "--force", "origin", "HEAD:main");
}
/** Somebody takes one saved record out of the history and keeps what came before it. */
function takeOut(team: Team, m: Member): void {
  const work = mkdtempSync(join(team.base, "rewrite-"));
  git(m, team.base, "clone", "-q", team.memory, work);
  git(m, work, "reset", "-q", "--hard", "HEAD~1");
  git(m, work, "commit", "-q", "--allow-empty", "-m", "secret removed");
  git(m, work, "push", "-q", "--force", "origin", "HEAD:main");
}
/** The commands the text names, run as a person would. */
function follow(m: Member, said: string): string {
  const [branch, rebase, sync] = /one at a time: (.+)/.exec(said)![1]!.split(" ; ");
  for (const command of [branch!, rebase!]) execFileSync(command, { cwd: m.root, env: { ...m.env, GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "x@x", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "x@x" }, shell: true as never, stdio: "pipe" });
  assert.equal(sync!.trim(), "hunch shared --sync");
  return cli(m, ["shared", "--sync"]);
}

test("a replaced history is refused out loud, and the way on loses nothing", { timeout: 600_000 }, async () => {
  const team = makeTeam(["Ana", "Ben"]);
  const [ana, ben] = team.members as [Member, Member];
  const prompt = (session: string, text = "change src/pay.ts"): string => hook(ana, { hook_event_name: "UserPromptSubmit", session_id: session, prompt: text });
  try {
    await mcp(ana, [add("Round prices up")]);
    cli(ben, ["shared", "--sync"]);
    rewrite(team, ben);
    const [saved] = await mcp(ana, [add("Log every payment")]);
    assert.match(saved!, /not pushed\. Tell the user: .*history was replaced/);
    assert.ok(!sharedHistory(team).includes("Log every payment"), "nothing is pushed over the new history");

    const said = cli(ana, ["shared", "--sync"], { status: 1 });
    assert.match(said, /history was replaced \(force-push\).*1 memory commit\(s\) wait on this machine/);
    for (const command of ["status", "doctor"]) assert.match(cli(ana, [command]), /history was replaced \(force-push\)/, command);

    const session = randomUUID();
    assert.match(prompt(session), /tell the user: The memory repository's history was replaced/);
    assert.doesNotMatch(prompt(session, "and now src/mail.ts"), /history was replaced/, "once a session");
    const edited = hook(ana, { hook_event_name: "PreToolUse", session_id: randomUUID(), tool_name: "Edit", tool_input: { file_path: join(ana.root, "src/pay.ts"), old_string: "n;", new_string: "n + 0;" } });
    assert.match(edited, /history was replaced/);

    assert.match(follow(ana, said), /pushed|current/);
    const now = sharedHistory(team);
    assert.ok(now.includes("Log every payment") && now.includes("history cleaned"));
    assert.doesNotMatch(cli(ana, ["status"]), /history was replaced|not pushed yet/);
    assert.match(git(ana, join(ana.root, ".hunch-private"), "log", "--oneline", "hunch-before-rewrite"), /Log every payment|capture/);

    // Ben has nothing of his own waiting.
    const bens = cli(ben, ["shared", "--sync"], { status: 1 });
    assert.doesNotMatch(bens, /wait on this machine/);
    follow(ben, bens);
    assert.match(cli(ben, ["query", "Log every payment"]), /Log every payment/);
  } finally { cleanupDir(team.base); }
});

test("a record taken out of the history by force is not brought back by a teammate's next save", { timeout: 600_000 }, async () => {
  const team = makeTeam(["Ana", "Ben"]);
  const [ana, ben] = team.members as [Member, Member];
  try {
    await mcp(ana, [add("Round prices up")]);
    await mcp(ana, [add("Token hunter2")]);
    cli(ben, ["shared", "--sync"]);
    takeOut(team, ben);
    for (const title of ["Log every payment", "Log every refund"]) assert.match((await mcp(ana, [add(title)]))[0]!, /not pushed\. Tell the user: .*history was replaced/);
    const files = (): string => git(ana, team.memory, "grep", "-h", "title", "main");
    assert.doesNotMatch(files(), /hunter2/);
    follow(ana, cli(ana, ["shared", "--sync"], { status: 1 }));
    assert.match(files(), /Log every payment[\s\S]*Log every refund|Log every refund[\s\S]*Log every payment/);
    assert.doesNotMatch(files(), /hunter2/);
    // Ben would rather keep both.
    const keep = /keep both with: git -C (.+?) merge ([0-9a-f]{40})/.exec(cli(ben, ["shared", "--sync"], { status: 1 }))!;
    git(ben, JSON.parse(keep[1]!) as string, "merge", "-q", "--no-edit", keep[2]!);
    cli(ben, ["shared", "--sync"]);
    assert.match(files(), /hunter2/);
  } finally { cleanupDir(team.base); }
});

test("a memory repository restored from an older backup is filled up again", { timeout: 600_000 }, async () => {
  const team = makeTeam(["Ana"]);
  const ana = team.members[0] as Member;
  try {
    await mcp(ana, [add("Round prices up")]);
    const old = git(ana, team.memory, "rev-parse", "main");
    await mcp(ana, [add("Log every payment")]);
    git(ana, team.memory, "update-ref", "refs/heads/main", old);
    await mcp(ana, [add("Log every refund")]);
    assert.match(git(ana, team.memory, "grep", "-h", "title", "main"), /payment[\s\S]*refund|refund[\s\S]*payment/);
    assert.doesNotMatch(cli(ana, ["status"]), /history was replaced/);
  } finally { cleanupDir(team.base); }
});

test("the old history put back needs nothing more than the next sync", { timeout: 600_000 }, async () => {
  const team = makeTeam(["Ana"]);
  const ana = team.members[0] as Member;
  try {
    await mcp(ana, [add("Round prices up")]);
    const old = git(ana, team.memory, "rev-parse", "main");
    rewrite(team, ana);
    cli(ana, ["shared", "--sync"], { status: 1 });
    git(ana, team.memory, "update-ref", "refs/heads/main", old);
    cli(ana, ["shared", "--sync"]);
    assert.doesNotMatch(cli(ana, ["status"]), /history was replaced/);
  } finally { cleanupDir(team.base); }
});

test("offline, `hunch new` and sync say that nothing was sent", { timeout: 300_000 }, () => {
  const team = makeTeam(["Ana"]);
  const ana = team.members[0] as Member;
  const save = (title: string): string => cli(ana, ["new", "decision", "--title", title, "--text", "Keep it", "--file", "src/pay.ts"]);
  try {
    assert.doesNotMatch(save("Online choice"), /not pushed/);
    renameSync(team.memory, `${team.memory}.off`);
    const said = save("Offline choice");
    assert.match(said, /✓ added decision/);
    assert.match(said, /1 memory commit\(s\) on this machine only, not pushed yet/);
    cli(ana, ["shared", "--sync"], { status: 1 });
    renameSync(`${team.memory}.off`, team.memory);
    cli(ana, ["shared", "--sync"]);
    assert.ok(sharedHistory(team).includes("Offline choice"));
  } finally { cleanupDir(team.base); }
});
