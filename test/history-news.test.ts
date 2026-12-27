/** The history files are written before a colleague's news arrives. They are then rewritten, and an
 *  assistant that already read the old line hears what became of it, once. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cli, hook, makeTeam, mcp, type Member } from "./team-fixture.js";
import { execFileSync, spawnSync } from "node:child_process";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";

const add = (title: string, over: Record<string, unknown> = {}): [string, Record<string, unknown>] => ["hunch_record_decision", { decision: { title, topic: "rounding", decision: `${title}.`, rejected: ["no rounding"], related_files: ["src/pay.ts"], ...over } }];
const history = (m: Member): string => { const dir = join(m.root, ".claude/rules/hunch"); return readdirSync(dir).filter((f) => f.startsWith("history-")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n"); };

test("news that arrives after the history files were read", { timeout: 600_000 }, async () => {
  const team = makeTeam(["Ana", "Dina"]);
  const [ana, dina] = team.members as [Member, Member];
  const transcript = join(team.base, "transcript.jsonl");
  writeFileSync(transcript, [
    { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: join(dina.root, "src/pay.ts") } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "…" }] } },
  ].map((l) => JSON.stringify(l)).join("\n"));
  const start = (session: string): string => hook(dina, { hook_event_name: "SessionStart", session_id: session, source: "startup" });
  const prompt = (session: string, readIt: boolean): string => hook(dina, { hook_event_name: "UserPromptSubmit", session_id: session, prompt: "go on with it", ...(readIt ? { transcript_path: transcript } : { transcript_path: join(team.base, "empty.jsonl") }) });
  const edit = (session: string): string => hook(dina, { hook_event_name: "PreToolUse", session_id: session, transcript_path: transcript, tool_name: "Edit", tool_input: { file_path: join(dina.root, "src/pay.ts"), old_string: "n;", new_string: "n + 0;" } });
  writeFileSync(join(team.base, "empty.jsonl"), "\n");
  mkdirSync(join(dina.root, ".claude"), { recursive: true });
  try {
    const old = /dec_[A-Za-z0-9]+/.exec((await mcp(ana, [add("Round prices up")]))[0]!)![0];
    cli(dina, ["shared", "--sync"]);
    const [read, unread] = [randomUUID(), randomUUID()];
    start(read); start(unread);
    assert.match(history(dina), new RegExp(`Decided: Round prices up.*${old}`));
    assert.doesNotMatch(prompt(read, true), /changed since you read it/, "nothing is news yet");

    const next = /dec_[A-Za-z0-9]+/.exec((await mcp(ana, [add("Round prices to the cent", { supersedes: old })]))[0]!)![0];
    assert.notEqual(next, old);
    cli(dina, ["shared", "--sync"]);

    const said = prompt(read, true);
    assert.match(said, new RegExp(`changed since you read it[\\s\\S]*${old} .*was replaced by ${next}: .*Round prices to the cent`));
    assert.ok(history(dina).includes(next) && !history(dina).includes(old), "the file is rewritten");
    assert.doesNotMatch(prompt(read, true), /changed since you read it/, "said once");
    assert.doesNotMatch(prompt(unread, false), /changed since you read it/, "nothing to correct for a session that never read it");
    const edited = edit(read);
    assert.doesNotMatch(edited, /changed since you read it/);
    assert.match(edited, new RegExp(next), "what this session has not read is told at the edit");
  } finally { cleanupDir(team.base); }
});

test("a rule replaced in another session on this machine, saved and not committed", { timeout: 300_000 }, () => {
  const root = tempDir("hunch-beside-"), env = { ...isolatedCliEnv(), CLAUDE_PROJECT_DIR: "" };
  const send = (session: string, event: Record<string, unknown>): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ cwd: root, session_id: session, ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  let n = 0;
  const prompt = (session: string): string => send(session, { hook_event_name: "UserPromptSubmit", prompt_id: `p${++n}`, prompt: "write the next page of the shop" });
  const [reader, writer] = [randomUUID(), randomUUID()];
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, "src")); mkdirSync(join(root, ".hunch")); mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, "src/pay.ts"), "export const pay = 1;\n");
    const say = (text: string): void => { send(writer, { hook_event_name: "Stop", prompt_id: `p${n}`, last_assistant_message: text }); };
    prompt(writer);
    say("Hunch rule: Totals are rounded down (src/pay.ts)");
    const old = readdirSync(join(root, ".hunch/constraints")).find((f) => f.startsWith("con_"))!.slice(0, -5);
    for (const session of [reader, writer]) {
      send(session, { hook_event_name: "SessionStart", source: "startup" });
      prompt(session);
      assert.match(send(session, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "cat src/pay.ts" }, tool_response: { stdout: "x" } }), /rounded down/);
    }
    say(`Hunch rule: Totals are rounded half up (src/pay.ts; replaces ${old})`);
    assert.match(prompt(reader), new RegExp(`changed since you read it.*${old} is being replaced by con_\\w+: .*rounded half up`));
    assert.doesNotMatch(prompt(reader), /changed since you read it/, "said once");
    assert.doesNotMatch(prompt(writer), /changed since you read it/, "no news to the session that saved it");
    assert.match(readdirSync(join(root, ".claude/rules/hunch")).map((f) => readFileSync(join(root, ".claude/rules/hunch", f), "utf8")).join(""), /rounded half up/);
  } finally { cleanupDir(root); }
});
