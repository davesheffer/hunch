/** A record saved while the team's memory can't be reached waits on one machine: the next hook sends
 *  it in the background, and doctor and status say it is waiting. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { cli, hook, makeTeam, mcp, sharedHistory, type Member } from "./team-fixture.js";
import { cleanupDir } from "./fixtures.js";

const edit = (m: Member, env?: NodeJS.ProcessEnv): string =>
  hook(m, { hook_event_name: "PreToolUse", session_id: randomUUID(), tool_name: "Edit", tool_input: { file_path: join(m.root, "src/pay.ts"), old_string: "n;", new_string: "n + 0;" } }, env);

test("a record that could not be pushed is sent by a later hook, and named until then", { timeout: 300_000 }, async () => {
  const team = makeTeam(["Ana"]);
  const ana = team.members[0] as Member;
  const git = join(ana.root, ".hunch-private", ".git"), tried = join(git, "hunch-push-retry"), claim = join(git, "hunch-refresh.claim");
  const on = { HUNCH_TEAM_REFRESH: "1" };
  const settle = async (): Promise<void> => { for (let i = 0; i < 600 && existsSync(claim); i++) await new Promise((r) => setTimeout(r, 100)); };
  try {
    assert.doesNotMatch(cli(ana, ["doctor", "--details"]), /not pushed yet/);
    edit(ana, on);
    assert.ok(!existsSync(tried), "nothing waits, nothing starts");

    renameSync(team.memory, `${team.memory}.off`);
    const [said] = await mcp(ana, [["hunch_record_decision", { decision: { title: "Offline choice", decision: "Keep it", related_files: ["src/pay.ts"] } }]]);
    assert.match(said!, /saved on this machine, not pushed yet/);
    edit(ana, on);
    assert.ok(existsSync(tried));
    await settle();
    const first = statSync(tried).mtimeMs;
    edit(ana, on);
    assert.equal(statSync(tried).mtimeMs, first, "at most one try a minute");
    assert.match(cli(ana, ["doctor", "--details"]), /1 memory commit\(s\) on this machine only, not pushed yet/);
    assert.match(cli(ana, ["status"]), /1 memory commit\(s\) on this machine only/);

    renameSync(`${team.memory}.off`, team.memory);
    assert.ok(!sharedHistory(team).includes("Offline choice"));
    cli(ana, ["team-refresh"]);
    assert.ok(sharedHistory(team).includes("Offline choice"));
    assert.doesNotMatch(cli(ana, ["doctor", "--details"]), /not pushed yet/);
  } finally { cleanupDir(team.base); }
});
