/** Undecided thinking between programmers who share one memory repository. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { anyFileHolds, cli, makeTeam, mcp, sharedHistory } from "./team-fixture.js";
import { cleanupDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

const think = (question: string, rest: Record<string, unknown> = {}): [string, Record<string, unknown>] =>
  ["hunch_record_finding", { thinking: { question, ...rest } }];

test("two people think about one question at once, a third reads both, and a decision settles it", async () => {
  const team = makeTeam(["Ana", "Ben", "Caz"]);
  const [ana, ben, caz] = team.members as [typeof team.members[0], typeof team.members[0], typeof team.members[0]];
  try {
    const said = await Promise.all([
      mcp(ana, [think("How do we retry failed payments?", { considering: "a queue table", leaning: "queue table", files: ["src/pay.ts"], ruled_out: [{ option: "cron job", reason: "misses restarts" }] })]),
      mcp(ben, [think("how do we retry failed payments", { considering: "an outbox", files: ["src/pay.ts"], ruled_out: [{ option: "Kafka", reason: "too much to run" }] })]),
    ]);
    for (const [r] of said) { assert.match(r!, /SHARED store/); assert.match(r!, /being considered, not agreed/); }

    const seen = cli(caz, ["thoughts", "src/pay.ts"]);
    for (const words of ["Ana", "Ben", "a queue table", "an outbox", "cron job", "Kafka", "not agreed"]) assert.ok(seen.includes(words), `${words}\n${seen}`);
    assert.equal(cli(caz, ["thoughts", "src/mail.ts"]).includes("Ana"), false);

    // Thinking is no rule: a change to the file passes the check, and it is not listed as a decision.
    assert.ok(!cli(caz, ["check", "--working"]).includes("queue table"));
    const [findings, why, current] = await mcp(caz, [["hunch_findings", { scope: "src/pay.ts" }], ["hunch_why", { target: "src/pay.ts" }], ["hunch_query", { query: "outbox payments" }]]);
    assert.match(findings!, /not decisions/); assert.match(findings!, /Kafka \(too much to run\)/);
    assert.ok(!why!.includes("outbox")); assert.match(current!, /not agreed/);

    const [recorded] = await mcp(caz, [["hunch_record_decision", { decision: { title: "Payments retry through an outbox", decision: "Use an outbox table", settles: "How do we retry failed payments", related_files: ["src/pay.ts"] } }]]);
    assert.match(recorded!, /Settles thinking/);
    const id = /Recorded decision (dec_[0-9a-f]+)/.exec(recorded!)![1]!;
    const back = cli(ana, ["why", id]);
    assert.match(back, /thinking that led here/); assert.match(back, /cron job \(misses restarts\)/); assert.match(back, /Kafka/);
    assert.ok(!cli(ana, ["thoughts"]).includes("payments"));
    assert.equal((JSON.parse(execFileSync(process.execPath, hunchCliArgs("thoughts", "--all", "--json"), { cwd: ana.root, env: ana.env, encoding: "utf8" })) as unknown[]).length, 1);
    assert.match(cli(ana, ["thoughts", "--all"]), new RegExp(`settled by ${id}`));

    // Nothing of it reaches the code repository, and no email reaches the shared one.
    execFileSync("git", ["-C", ana.root, "add", "-A"], { env: ana.env });
    assert.ok(!execFileSync("git", ["-C", ana.root, "diff", "--cached"], { env: ana.env, encoding: "utf8" }).includes("queue table"));
    const records = execFileSync("git", ["-C", team.memory, "grep", "-h", "", "main", "--", ".hunch/thoughts"], { encoding: "utf8" });
    assert.ok(records.includes("Ana") && !records.includes("@team.test"));
    assert.match(sharedHistory(team), /outbox/);

    const [refused, both] = await mcp(ben, [think("Buy instead?", { private: true }), ["hunch_record_finding", {}]]);
    assert.match(refused!, /shared with the team/); assert.match(both!, /either finding or thinking/);
    assert.ok(!sharedHistory(team).includes("Buy instead"));
  } finally { cleanupDir(team.base); }
});

test("public code with a separate memory repository keeps thinking out of the code repository", async () => {
  const base = mkdtempSync(join(tmpdir(), "hunch-think-"));
  const root = join(base, "code"), home = join(base, "home"), memory = join(base, "memory");
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_EMBEDDINGS: "off", HUNCH_DAEMON: "0" };
  const m = { name: "Ana", root, env };
  const git = (...a: string[]): string => execFileSync("git", ["-C", root, ...a], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    execFileSync("git", ["init", "-q", "-b", "main", root]);
    mkdirSync(home); mkdirSync(join(root, "src"));
    for (const f of ["price", "tax", "cart"]) writeFileSync(join(root, `src/${f}.ts`), `export function ${f}() { return 1; }\n`);
    git("config", "user.name", "Ana"); git("config", "user.email", "ana@team.test");
    git("add", "-A"); git("commit", "-qm", "start");
    // Alone, with no memory repository: saved, and told where that is.
    const [open] = await mcp(m, [think("Open question about colours")]);
    assert.match(open!, /this repository's own \.hunch/);

    cli(m, ["private", memory]);
    const config = join(root, ".hunch/config.json");
    writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")) as object, memory: { home: "overlay" } }));
    const [kept] = await mcp(m, [think("Secret pricing idea", { considering: "zebra-discount", files: ["src/price.ts"] })]);
    assert.match(kept!, /not in this repository/);
    assert.ok(anyFileHolds(memory, "zebra-discount"));
    git("add", "-A"); git("commit", "-qm", "work");
    cli(m, ["index"]); cli(m, ["wiki"]);
    git("add", "-A"); git("commit", "-qm", "more", "--allow-empty");
    assert.ok(!git("log", "-p", "--all").includes("zebra-discount"));
    assert.ok(!cli(m, ["check", "--working", "--format", "markdown"]).includes("zebra-discount"));
  } finally { cleanupDir(base); }
});

test("a teammate's finding about a file that isn't here yet arrives with the prompt and when the file is created", async () => {
  const team = makeTeam(["Ana", "Ben"]);
  const [ana, ben] = team.members as [typeof team.members[0], typeof team.members[0]];
  try {
    await mcp(ana, [["hunch_record_finding", { finding: { title: "Finance counts days in Amsterdam time", observation: "Orders after 23:00 UTC belong to the next day.", affected_files: ["src/totals.ts"], evidence: ["Compared 31 days"] } }]]);
    cli(ben, ["thoughts"]);
    const hook = (session_id: string, hook_event_name: string, more: Record<string, unknown>): string => execFileSync(process.execPath, hunchCliArgs("hook"), { cwd: ben.root, env: { ...ben.env, HUNCH_HOOK_DAEMON: "0" }, encoding: "utf8", input: JSON.stringify({ hook_event_name, session_id, cwd: ben.root, ...more }) });
    const create = { tool_name: "Write", tool_use_id: "t1", tool_input: { file_path: join(ben.root, "src/totals.ts"), content: "export {};\n" } };
    assert.match(hook(randomUUID(), "PreToolUse", create), /Orders after 23:00 UTC/);
    assert.match(hook(randomUUID(), "UserPromptSubmit", { prompt: "Add src/totals.ts with daily totals per day for finance", prompt_id: "1" }), /Hunch memory for this task: fnd_\w+ — «Finance counts days in Amsterdam time\. Orders after 23:00 UTC/);
  } finally { cleanupDir(team.base); }
});
