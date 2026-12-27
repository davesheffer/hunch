import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { pullHunchStatusDetailed } from "../src/extractors/git.js";
import { teamRemoteContract } from "../src/integrations/team.js";
import { cleanupDir } from "./fixtures.js";
import { cli, hook, makeTeam, mcp } from "./team-fixture.js";

test("ordinary hook reads reuse a pull of the last minute; strict reads always ask", { timeout: 300_000 }, async () => {
  const team = makeTeam(["Dana", "Eli"]);
  try {
    const [dana, eli] = team.members as [typeof team.members[0], typeof team.members[0]];
    const overlay = join(eli.root, ".hunch-private"), dir = join(overlay, ".hunch");
    const note = join(overlay, ".git", "hunch-last-pull.json");
    const remote = teamRemoteContract(eli.root, overlay)!;
    assert.ok(remote);
    const record = (title: string) => mcp(dana, [["hunch_record_finding", { finding: { title, observation: title, affected_files: ["src/pay.ts"], severity: "high" } }]]);
    const edit = (session: string) => hook(eli, { hook_event_name: "PreToolUse", session_id: `${session}-${team.base}`, tool_name: "Edit", tool_input: { file_path: join(eli.root, "src/pay.ts"), old_string: "n;", new_string: "n + 0;" } });

    await record("Alpha finding");
    pullHunchStatusDetailed(dir, { remote });
    await record("Beta finding");
    const first = edit("s1");
    assert.match(first, /Alpha finding/);
    assert.doesNotMatch(first, /Beta finding/, "within the minute no network call is made");
    cli(eli, ["firmness", "strict"]);
    assert.match(edit("s2"), /Beta finding/, "strict asks the remote every time");
    cli(eli, ["firmness", "advisory"]);

    const away = `${team.memory}.away`;
    renameSync(team.memory, away);
    assert.equal(pullHunchStatusDetailed(dir, { remote, reuseWithinMs: 60_000 }).status, "current");
    assert.notEqual(pullHunchStatusDetailed(dir, { remote: { ...remote, ref: "refs/heads/other" }, reuseWithinMs: 60_000 }).status, "current", "another route's pull proves nothing here");
    assert.equal(pullHunchStatusDetailed(dir, { remote }).status, "failed", "without the option it asks");
    assert.equal(pullHunchStatusDetailed(dir, { remote, reuseWithinMs: 60_000 }).status, "failed", "a dead remote is not retried on every edit");
    renameSync(away, team.memory);
    writeFileSync(note, JSON.stringify({ ...JSON.parse(readFileSync(note, "utf8")), at: Date.now() - 61_000 }));
    assert.equal(pullHunchStatusDetailed(dir, { remote, reuseWithinMs: 60_000 }).status, "current", "an old note is not used");
    assert.doesNotMatch(cli(eli, ["doctor", "--details"], { status: 0 }), /hunch-last-pull/);
  } finally { cleanupDir(team.base); }
});

test("a repeat edit asks Git few questions, and a changed memory remote is still refused at once", { timeout: 300_000, skip: process.platform === "win32" }, async () => {
  const team = makeTeam(["Dana", "Eli"]);
  try {
    const [dana, eli] = team.members as [typeof team.members[0], typeof team.members[0]];
    const overlay = join(eli.root, ".hunch-private"), bin = join(team.base, "bin"), log = join(team.base, "git.log");
    const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const edit = (session: string): string => hook(eli, { hook_event_name: "PreToolUse", session_id: `${session}-${team.base}`, tool_name: "Edit", tool_input: { file_path: join(eli.root, "src/pay.ts"), old_string: "n;", new_string: "n + 0;" } }, { PATH: `${bin}${delimiter}${process.env.PATH}`, HUNCH_HOOK_DAEMON: "0" }); // one edit alone, without what a starting helper reads
    await mcp(dana, [["hunch_record_finding", { finding: { title: "Alpha finding", observation: "alpha", affected_files: ["src/pay.ts"], severity: "high" } }]]);
    pullHunchStatusDetailed(join(overlay, ".hunch"), { remote: teamRemoteContract(eli.root, overlay)! });
    assert.match(edit("s1"), /Alpha finding/);
    writeFileSync(log, "");
    edit("s1");
    const calls = readFileSync(log, "utf8").trim().split("\n");
    assert.ok(calls.length <= 40, `${calls.length} Git calls for one repeat edit`);
    assert.ok(!calls.some((c) => /(^| )config merge\.hunch/.test(c)), "a configured merge driver is not written again");

    execFileSync("git", ["-C", overlay, "remote", "set-url", "origin", join(team.base, "elsewhere.git")]);
    assert.doesNotMatch(edit("s3"), /Alpha finding/, "a recent pull doesn't excuse another remote");
  } finally { cleanupDir(team.base); }
});
