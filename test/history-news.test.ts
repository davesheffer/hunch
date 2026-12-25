/** The history files are written before a colleague's news arrives. They are then rewritten, and an
 *  assistant that already read the old line hears what became of it, once. */
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cli, hook, makeTeam, mcp, type Member } from "./team-fixture.js";
import { cleanupDir } from "./fixtures.js";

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
