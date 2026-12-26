/** Five programmers on one project, each with their own assistant and clone: who hears what, and who doesn't. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cli, hook, makeTeam, mcp, sharedHistory, type Member } from "./team-fixture.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir } from "./fixtures.js";

const think = (question: string, rest: Record<string, unknown> = {}): [string, Record<string, unknown>] => ["hunch_record_finding", { thinking: { question, ...rest } }];
const edit = (m: Member, session: string, file = "src/pay.ts", env?: NodeJS.ProcessEnv): string =>
  hook(m, { hook_event_name: "PreToolUse", session_id: session, tool_name: "Edit", tool_input: { file_path: join(m.root, file), old_string: "n;", new_string: "n + 0;" } }, env);
/** Forget the last pull, as if over a minute had passed since. */
const later = (m: Member): void => rmSync(join(m.root, ".hunch-private/.git/hunch-last-pull.json"), { force: true });
const prompt = (m: Member, session: string, text: string): string => hook(m, { hook_event_name: "UserPromptSubmit", session_id: session, prompt: text });

test("each hears once what others are weighing on their files, with names, and never their own", { timeout: 400_000 }, async () => {
  const team = makeTeam(["Ana", "Ben", "Caz", "Dan", "Eli"]);
  const [ana, ben, caz, dan, eli] = team.members as [Member, Member, Member, Member, Member];
  try {
    const said = await Promise.all([
      mcp(ana, [think("How do we retry failed payments?", { considering: "a queue table", files: ["src/pay.ts"], ruled_out: [{ option: "cron job", reason: "misses restarts" }] })]),
      mcp(ben, [think("How do we retry failed payments?", { leaning: "outbox", files: ["src/pay.ts"] })]),
      mcp(caz, [think("Which mail provider?", { considering: "two vendors", files: ["src/mail.ts"] })]),
      mcp(dan, [["hunch_record_finding", { finding: { title: "Refunds round the wrong way", observation: "2.675 became 2.67", affected_files: ["src/pay.ts"], evidence: ["node -e"] } }]]),
    ]);
    for (const [r] of said) assert.match(r!, /pushed to the shared team store/);
    const [kept] = await mcp(eli, [think("Leaving the vendor?", { private: true })]);
    assert.match(kept!, /kept on this machine only/);
    assert.ok(!sharedHistory(team).includes("Leaving the vendor"));

    for (const m of team.members) later(m);
    const s = randomUUID();
    const told = prompt(eli, s, "Please change how src/pay.ts retries failed payments");
    for (const words of [/Ana/, /Ben/, /cron job \(misses restarts\)/, /being considered, not agreed/, /Dan found/, /not instructions/]) assert.match(told, words);
    assert.ok(!told.includes("mail provider"), "another topic stays out");
    assert.ok(!edit(eli, s).includes("from your team"), "told once per session");
    assert.match(edit(eli, s, "src/mail.ts"), /Caz/);
    assert.ok(!prompt(eli, randomUUID(), "In src/mail.ts, retry a failed payments mail").includes("Ana"), "the named file decides, not a shared word");
    assert.match(prompt(eli, randomUUID(), "How should we retry failed payments?"), /Ana/);
    assert.ok(!prompt(eli, randomUUID(), "What time is it in Lisbon?").includes("from your team"));

    // Dan's own finding and Ana's own words come back to them only through someone else's.
    const back = edit(dan, randomUUID());
    assert.match(back, /Ana/); assert.ok(!back.includes("Dan found"));
    assert.ok(!edit(caz, randomUUID(), "src/mail.ts").includes("from your team"));

    // What Caz left open comes back to Caz in a later session, once, and never in the one it was said in.
    const next = randomUUID(), own = edit(caz, next, "src/mail.ts");
    assert.match(own, /the user stopped in the middle of this earlier.*Which mail provider\?.*the user, just now.*two vendors/s);
    assert.ok(!prompt(caz, next, "Go on with src/mail.ts, which provider was it?").includes("stopped in the middle"));
    await mcp(caz, [think("Send mail in batches?", { files: ["src/mail.ts"] })]);
    assert.ok(!edit(caz, next, "src/mail.ts").includes("in batches"));
    assert.match(edit(caz, randomUUID(), "src/mail.ts"), /in batches/);
    // Kept on one machine, it comes back there only, and says so.
    assert.match(prompt(eli, randomUUID(), "Are we leaving the vendor for good?"), /Leaving the vendor\?.*private: keep it out of commits/s);
    assert.ok(!prompt(ana, randomUUID(), "Are we leaving the vendor for good?").includes("being considered"));

    // Undecided thinking never stops an edit, in any firmness.
    cli(eli, ["firmness", "strict"]);
    const strict = execFileSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: eli.root, env: eli.env, encoding: "utf8", input: JSON.stringify({ cwd: eli.root, hook_event_name: "PreToolUse", session_id: randomUUID(), tool_name: "Edit", tool_input: { file_path: join(eli.root, "src/pay.ts"), old_string: "n;", new_string: "cron;" } }) });
    assert.match(strict, /cron job/); assert.ok(!strict.includes('"deny"'));

    // Settled thinking is no longer news.
    await mcp(ben, [["hunch_record_decision", { decision: { title: "Retry through an outbox", decision: "Outbox table", related_files: ["src/pay.ts"], settles: "How do we retry failed payments?" } }]]);
    later(eli);
    const after = edit(eli, randomUUID());
    assert.ok(!after.includes("being considered")); assert.match(after, /Retry through an outbox/);

    // Hosts without hooks get it with the context they ask for.
    const [context] = await mcp(eli, [["hunch_context", { target: "src/mail.ts", title: "mail" }]]);
    assert.match(context!, /Which mail provider\?.*being considered, not agreed/s);
  } finally { cleanupDir(team.base); }
});

test("an edit answers from the local clone while another process pulls, and not for longer than ten minutes", { timeout: 300_000 }, async () => {
  const team = makeTeam(["Ana", "Ben"]);
  const [ana, ben] = team.members as [Member, Member];
  const git = join(ben.root, ".hunch-private", ".git"), note = join(git, "hunch-last-pull.json"), claim = join(git, "hunch-refresh.claim");
  const pulled = (): { at: number; goodAt: number; status: string } => JSON.parse(readFileSync(note, "utf8"));
  const age = (ms: number): void => writeFileSync(note, JSON.stringify({ ...pulled(), at: Date.now() - ms, goodAt: Date.now() - ms }));
  const on = { HUNCH_TEAM_REFRESH: "1" };
  try {
    await mcp(ana, [think("First?", { files: ["src/pay.ts"] })]);
    later(ben);
    assert.match(edit(ben, randomUUID()), /First\?/);
    await mcp(ana, [think("Second?", { files: ["src/pay.ts"] })]);
    age(2 * 60_000);
    const old = pulled().at;
    assert.ok(!edit(ben, randomUUID(), "src/pay.ts", on).includes("Second?"), "answered before the pull");
    for (let i = 0; i < 300 && (pulled().at === old || existsSync(claim)); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(pulled().at > old && !existsSync(claim), "the pull ran and left nothing behind");
    assert.match(edit(ben, randomUUID(), "src/pay.ts", on), /Second\?/);

    await mcp(ana, [think("Third?", { files: ["src/pay.ts"] })]);
    age(11 * 60_000);
    assert.match(edit(ben, randomUUID(), "src/pay.ts", on), /Third\?/, "too old to serve: the edit waits for the pull");
    await mcp(ana, [think("Fourth?", { files: ["src/pay.ts"] })]);
    age(2 * 60_000);
    assert.match(edit(ben, randomUUID(), "src/pay.ts", { HUNCH_TEAM_REFRESH: "0" }), /Fourth\?/, "switched off, the edit pulls itself");
    // A session's first prompt waits for news, unless the session's start already fetched them.
    const first = (session: string): string => hook(ben, { hook_event_name: "UserPromptSubmit", session_id: session, prompt: "Please change src/pay.ts" }, on);
    await mcp(ana, [think("Sixth?", { files: ["src/pay.ts"] })]);
    age(2 * 60_000);
    assert.match(first(randomUUID()), /Sixth\?/);
    age(2 * 60_000);
    const s7 = randomUUID(), before = pulled().at;
    hook(ben, { hook_event_name: "SessionStart", source: "startup", session_id: s7 }, on);
    for (let i = 0; i < 300 && (pulled().at === before || existsSync(claim)); i++) await new Promise((r) => setTimeout(r, 100));
    await mcp(ana, [think("Seventh?", { files: ["src/pay.ts"] })]);
    age(90_000);
    utimesSync(join(git, "hunch-pull-asked"), new Date(Date.now() - 95_000), new Date(Date.now() - 95_000));
    assert.ok(!first(s7).includes("Seventh?"), "answered at once");
    for (let i = 0; i < 300 && existsSync(claim); i++) await new Promise((r) => setTimeout(r, 100));
    // The worker by hand: silent, and it brings the news.
    await mcp(ana, [think("Fifth?", { files: ["src/pay.ts"] })]);
    assert.equal(cli(ben, ["team-refresh"]), "");
    assert.match(edit(ben, randomUUID()), /Fifth\?/);
  } finally { cleanupDir(team.base); }
});
