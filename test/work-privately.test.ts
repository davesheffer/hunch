import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hunchPaths } from "../src/core/paths.js";
import { planUninstall } from "../src/integrations/uninstall.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, personTokenEnv } from "./fixtures.js";
import { anyFileHolds, cli, hook, makeTeam, mcp, sharedHistory, type Member } from "./team-fixture.js";

const git = (m: Member, ...args: string[]): string => execFileSync("git", args, { cwd: m.root, env: m.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const secret = "zebra-quartz-kept";
const plain = "retry queue in the open";

test("working privately in a team: everything new stays on this machine until the person switches back", { timeout: 240_000 }, async () => {
  const team = makeTeam(["Dana", "Eli"]);
  try {
    const [dana, eli] = team.members as [Member, Member];
    assert.doesNotMatch(cli(dana, ["doctor", "--details"], { status: 0 }), /WORKING PRIVATELY/, "never on by default");
    await mcp(dana, [["hunch_record_decision", { decision: { title: "Payments go through one queue", topic: "pay-queue", decision: plain, related_files: ["src/pay.ts"] } }],
      ["hunch_record_finding", { finding: { title: "Known to all", observation: plain } }]]);
    assert.doesNotMatch(hook(dana, { hook_event_name: "SessionStart", source: "startup", session_id: randomUUID() }), /working privately/);

    cli(dana, ["work", "private"]);
    const person = personTokenEnv(join(team.base, "person"));
    const start = hook(dana, { hook_event_name: "SessionStart", source: "startup", session_id: randomUUID() });
    assert.match(start, /this clone is working privately/);

    const replies = await mcp(dana, [
      ["hunch_record_finding", { finding: { title: `Finding ${secret}`, observation: secret, affected_files: ["src/pay.ts"] } }],
      // A different view on a topic the team has settled is fine while it is only yours.
      ["hunch_record_decision", { decision: { title: `Decision ${secret}`, topic: "pay-queue", decision: secret, related_files: ["src/pay.ts"] } }],
      ["hunch_record_correction", { rule: `Never ${secret}`, scope_hint_file: "src/pay.ts" }],
      ["hunch_record_finding", { finding: { title: "Known to all", observation: secret } }],
      ["hunch_findings", { scope: "src/pay.ts" }],
      ["hunch_record_finding", { thinking: { question: `Whether ${secret}`, considering: secret } }],
    ]);
    assert.match(replies[5]!, /kept on this machine only/);
    for (const r of replies.slice(0, 3)) { assert.match(r, /kept on this machine only/); assert.doesNotMatch(r, /SHARED store|pushed/); }
    assert.match(replies[3]!, /so a private version of it would change what the team sees/);
    assert.match(replies[4]!, new RegExp(secret), "the person still reads their own");
    assert.match(replies[4]!, /Private to this user, kept on this machine only: fnd_/);

    // Commit capture, the task record and the workspace ledger follow the switch too.
    writeFileSync(join(dana.root, "src/pay.ts"), "export const pay = (n: number) => n * 2;\n");
    git(dana, "commit", "-qam", `feat: ${secret} in the subject`);
    cli(dana, ["sync", "--from-hook"]);
    assert.match(cli(dana, ["workspaces", "snapshot"]), /Working privately/);
    assert.match(cli(dana, ["status"]), /WORKING PRIVATELY since .*5 private records/);

    // An agent has no terminal and no person token: it can't switch back or share.
    assert.match(cli(dana, ["work", "shared"], { status: 4 }), /Only a person can/);
    const id = /(fnd_\w+)/.exec(replies[0]!)![1]!;
    assert.match(cli(dana, ["work", "share", id], { status: 4 }), /Only a person can/);

    const back = cli(dana, ["work", "shared"], { env: person });
    assert.match(back, /Nothing you recorded privately was published: 5 records stay on this machine/);

    // Back in the open: what follows is shared, what was private still is not.
    await mcp(dana, [
      ["hunch_record_finding", { finding: { title: "Seen by all", observation: plain, affected_files: ["src/pay.ts"] } }],
      ["hunch_record_decision", { decision: { title: `Decision ${secret}`, decision: "again" } }],
    ]).then((r) => { assert.match(r[0]!, /SHARED store/); assert.match(r[1]!, /^Refused/); });
    cli(dana, ["sync", "--force"]);
    cli(dana, ["index"]);
    cli(dana, ["wiki", "--private"]);
    assert.ok(!sharedHistory(team).includes(secret), "the memory repository never held it");
    assert.ok(!anyFileHolds(join(dana.root, ".hunch-private"), secret), "nor did its clone here");
    const addable = git(dana, "ls-files", "-co", "--exclude-standard").split("\n").filter((f) => f && existsSync(join(dana.root, f)));
    assert.deepEqual(addable.filter((f) => readFileSync(join(dana.root, f)).includes(secret)), [], "nor a file Git would add");
    const [seen] = await mcp(eli, [["hunch_findings", { scope: "src/pay.ts" }]]);
    assert.match(seen!, /Seen by all/);
    assert.ok(!seen!.includes(secret));

    // One record, on purpose.
    assert.match(cli(dana, ["work", "share", id], { env: person }), /sent to the team's memory/);
    assert.ok(sharedHistory(team).includes(`Finding ${secret}`));
    assert.ok(!sharedHistory(team).includes(`Decision ${secret}`));
  } finally { cleanupDir(team.base); }
});

test("working privately in a public repo with no overlay: nothing lands in .hunch/, and every worktree agrees", async () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-solo-")), other = `${root}-wt`;
  const env = { ...process.env, HOME: root, HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
  const m: Member = { name: "Solo", root, env };
  try {
    git(m, "init", "-q", "-b", "main");
    mkdirSync(join(root, "src")); writeFileSync(join(root, "src/a.ts"), "export const a = 1;\n");
    git(m, "add", "-A"); git(m, "-c", "user.name=S", "-c", "user.email=s@s.test", "commit", "-qm", "start");
    git(m, "worktree", "add", "-q", other);
    mkdirSync(join(root, ".hunch"), { recursive: true });
    execFileSync(process.execPath, hunchCliArgs("work", "private"), { cwd: root, env });
    const [said] = await mcp(m, [["hunch_record_decision", { decision: { title: `Solo ${secret}`, decision: secret } }]]);
    assert.match(said!, /kept on this machine only/);
    assert.ok(!git(m, "status", "--porcelain", "-uall").includes("decisions/"));
    assert.ok(!existsSync(join(root, ".hunch/decisions")) || !anyFileHolds(join(root, ".hunch/decisions"), secret));
    const beside = new HunchStore(hunchPaths(other));
    try {
      assert.equal(beside.workingPrivately, true);
      assert.equal(beside.allRecs("decisions").length, 1);
      assert.equal(beside.recs("decisions").length, 0, "whatever writes for others never meets it");
      assert.equal(beside.advisoryRecs("decisions").length, 0, "not offered on surfaces that skip a private overlay");
    } finally { beside.close(); }
    const kept = planUninstall(root, { purge: true }).steps.find((x) => x.path.endsWith("hunch/personal"));
    assert.equal(kept?.kind, "keep", "uninstall never deletes the only copy");
  } finally { cleanupDir(other); cleanupDir(root); }
});
