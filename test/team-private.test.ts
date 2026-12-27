import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cleanupDir } from "./fixtures.js";
import { anyFileHolds, cli, makeTeam, mcp, sharedHistory } from "./team-fixture.js";

test("with shared team memory a record marked private is kept on this machine and never reaches the team", { timeout: 240_000 }, async () => {
  const team = makeTeam(["Dana", "Eli"]);
  try {
    const [dana, eli] = team.members as [typeof team.members[0], typeof team.members[0]];
    const secret = "zebra-quartz-private";
    const replies = await mcp(dana, [
      ["hunch_record_finding", { finding: { title: `Finding ${secret}`, observation: secret, affected_files: ["src/pay.ts"], private: true } }],
      ["hunch_record_decision", { decision: { title: `Decision ${secret}`, decision: secret, context: secret, related_files: ["src/pay.ts"], private: true } }],
      ["hunch_record_correction", { rule: `Never ${secret}`, scope_hint_file: "src/pay.ts", private: true }],
      ["hunch_record_finding", { finding: { title: "Retry queue doubles payments", observation: "seen twice", affected_files: ["src/pay.ts"] } }],
    ]);
    replies.push(...await mcp(dana, [
      ["hunch_record_finding", { thinking: { question: `Should ${secret}`, considering: secret, private: true } }],
      ["hunch_findings", { scope: "src/pay.ts" }],
    ]));
    assert.match(replies[5]!, /Private to this user, kept on this machine only: fnd_/, "read back, and labelled");
    for (const reply of [...replies.slice(0, 3), replies[4]!]) {
      assert.match(reply, /PRIVATE: kept on this machine only/);
      assert.doesNotMatch(reply, /PRIVATE overlay|SHARED store|pushed/);
    }
    assert.match(replies[3]!, /SHARED store/);

    for (const args of [
      ["record-constraint", `Never ${secret}`, "--scope", "src/pay.ts", "--private"],
      ["record-bug", "--test", secret, "--message", secret, "--private"],
      ["runbook", "HEAD~1", "--task", secret, "--private"],
      ["test", "--private", "true"],
      ["capture-comments", "--private"],
      ["derive-rules", "--private"],
      ["sync", "--private"],
    ]) {
      assert.match(cli(dana, args, { status: 1 }), /shared with the team/, args.join(" "));
    }

    assert.ok(!sharedHistory(team).includes(secret), "the memory repository never held it");
    assert.ok(!anyFileHolds(join(dana.root, ".hunch-private"), secret), "nor did the local clone of it");
    const [seen] = await mcp(eli, [["hunch_findings", { scope: "src/pay.ts" }]]);
    assert.match(seen!, /Retry queue doubles payments/);
    assert.ok(!seen!.includes(secret));
  } finally { cleanupDir(team.base); }
});

test("every CLI command that captures with --private checks for shared memory first", () => {
  const cli = join(import.meta.dirname, "../src/cli"); let checked = 0;
  for (const file of readdirSync(cli).filter((f) => f === "index.ts" || f.endsWith("Commands.ts"))) {
    const src = readFileSync(join(cli, file), "utf8").replace(/\r\n/g, "\n");
    for (const m of src.matchAll(/\.option\("--private", "(write|capture|keep)[^"]*"/g)) {
      // The policy commands work on records that already live in the overlay.
      if (/policy\/proof|correction-derived/.test(m[0])) continue;
      const end = src.slice(m.index).search(/\n *program\n/), body = end < 0 ? src.slice(m.index) : src.slice(m.index, m.index + end);
      assert.match(body, /PRIVATE_IN_TEAM/, `${file}: ${m[0]}`); checked++;
    }
  }
  assert.ok(checked >= 8, `only ${checked} commands found`);
});
