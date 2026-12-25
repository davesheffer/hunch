/** Everyone's first record in a new memory repository, saved at the same moment. */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { cli, makeTeam, mcp } from "./team-fixture.js";
import { cleanupDir } from "./fixtures.js";

const found = (title: string): [string, Record<string, unknown>] => ["hunch_record_finding", { finding: { title, observation: title, affected_files: ["src/pay.ts"] } }];

test("no first record stays behind, and a replaced memory repository is still refused", async () => {
  const team = makeTeam(["Ana", "Ben", "Caz"]);
  try {
    const said = await Promise.all(team.members.map((m) => mcp(m, [found(`first from ${m.name}`)])));
    for (const [reply] of said) assert.match(reply!, /pushed to the shared team store/);
    const all = cli(team.members[0]!, ["findings"]);
    for (const m of team.members) assert.ok(all.includes(`first from ${m.name}`), all);

    // Someone swaps the repository behind the same address: nobody's memory is poured into it.
    rmSync(team.memory, { recursive: true, force: true });
    const env = team.members[0]!.env, other = join(team.base, "other");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", team.memory], { env });
    execFileSync("git", ["init", "-q", "-b", "main", other], { env });
    execFileSync("git", ["-C", other, "-c", "user.name=x", "-c", "user.email=x@x.test", "commit", "-q", "--allow-empty", "-m", "other"], { env });
    execFileSync("git", ["-C", other, "push", "-q", team.memory, "main"], { env });
    for (let i = 0; i < 2; i++) await mcp(team.members[1]!, [found(`after the swap ${i}`)]);
    const log = execFileSync("git", ["-C", team.memory, "log", "--all", "--format=%s"], { env, encoding: "utf8" });
    assert.equal(log.trim(), "other");
  } finally { cleanupDir(team.base); }
});
