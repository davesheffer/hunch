/** Talk that never reaches a commit: the assistant is asked, rarely, to keep what is worth keeping. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { noteSaved, saveNudge, talkEndedUnsaved } from "../src/core/saveNudge.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

const MIN = 60_000;
const said = "I think the retry queue should give up after three tries, because the bank charges us for each one.";
const hebrew = "אולי עדיף שהתור יוותר אחרי שלושה ניסיונות, כי הבנק גובה מאיתנו עמלה על כל אחד מהם, ואין טעם להמשיך.";

/** A session told minute by minute; returns the minutes at which it was asked. */
function talk(root: string, messages: Array<[minute: number, text: string | null]>, opts: { commit?: number; saves?: number[] } = {}): number[] {
  const session = randomUUID(), t0 = Date.now() + 60 * MIN;
  const asked: number[] = [];
  for (const [minute, text] of messages) {
    if (talkEndedUnsaved(session, root, text, () => (opts.commit === undefined ? 0 : t0 + opts.commit * MIN), t0 + minute * MIN)) asked.push(minute);
  }
  return asked;
}
const each = (n: number, text: string, from = 0): Array<[number, string]> => Array.from({ length: n }, (_, i) => [from + i, text]);

test("silent for small tasks, short answers and a talk still going on", () => {
  const root = tempDir("hunch-nudge-");
  try {
    assert.deepEqual(talk(root, [[0, "fix the date on the invoice page"], [40, "now the footer"], [90, "commit it"]]), []);
    assert.deepEqual(talk(root, [...each(40, "yes, go on"), [90, "ok"]]), [], "agreeing is not discussion");
    assert.deepEqual(talk(root, [...each(5, "what does this file do?"), [60, "and this one?"]]), [], "plain questions");
    assert.deepEqual(talk(root, [...each(6, "```\n" + said.repeat(20) + "\n```"), [60, "see that"]]), [], "a pasted log is not the person talking");
    assert.deepEqual(talk(root, each(11, said)), []);
  } finally { cleanupDir(root); }
});

test("asks once when a real talk pauses, is compacted or resumed, or runs long, in any language", () => {
  const root = tempDir("hunch-nudge-");
  try {
    for (const text of [said, hebrew]) assert.deepEqual(talk(root, [...each(6, text), [40, text], [41, text], [70, text]]), [40]);
    assert.deepEqual(talk(root, [...each(6, said), [7, null], [8, null], [9, said]]), [7]);
    // Unanswered, it waits twice as long each time: a day of sixty messages is asked twice.
    assert.deepEqual(talk(root, each(60, said)), [12, 36]);
  } finally { cleanupDir(root); }
});

test("a commit or a saved record since the talk began keeps it quiet", () => {
  const root = tempDir("hunch-nudge-");
  try {
    assert.deepEqual(talk(root, [...each(6, said), [40, said]], { commit: 20 }), []);
    assert.deepEqual(talk(root, [...each(6, said), [40, said]], { commit: -5 }), [40], "an older commit holds none of it");
    const session = randomUUID(), t = Date.now() - 60 * MIN;
    for (let i = 0; i < 6; i++) talkEndedUnsaved(session, root, said, () => 0, t + i * MIN);
    noteSaved(root);
    assert.equal(talkEndedUnsaved(session, root, said, () => 0, t + 59 * MIN), false);
  } finally { cleanupDir(root); }
});

test("the hook asks once, after a long unsaved talk, and the switch turns it off (HUNCH_SAVE_NUDGE)", { timeout: 180_000 }, () => {
  const root = tempDir("hunch-nudge-");
  const env = isolatedCliEnv(root);
  const run = (args: string[], input: string, extra: NodeJS.ProcessEnv = {}): string => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env: { ...env, ...extra }, encoding: "utf8", input });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const start = (session_id: string, source: string, extra?: NodeJS.ProcessEnv): string =>
    run(["hook", "--provider", "claude"], JSON.stringify({ cwd: root, hook_event_name: "SessionStart", session_id, source }), extra);
  const prompt = (session_id: string, extra?: NodeJS.ProcessEnv): string =>
    run(["hook", "--provider", "claude"], JSON.stringify({ cwd: root, hook_event_name: "UserPromptSubmit", session_id, prompt: said }), extra);
  const nudge = /Nothing from the conversation so far is saved/;
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, ".hunch"));
    writeFileSync(join(root, "a.ts"), "export const a = 1;\n");
    const s = randomUUID(), quiet = randomUUID();
    for (let i = 0; i < 5; i++) assert.doesNotMatch(prompt(s), nudge);
    const compacted = start(s, "compact");
    assert.match(compacted, nudge);
    assert.match(compacted, /this repository's \.hunch\//, "it says who will see it");
    assert.doesNotMatch(start(s, "compact"), nudge, "once");
    for (let i = 0; i < 5; i++) prompt(quiet, { HUNCH_SAVE_NUDGE: "0" });
    assert.doesNotMatch(start(quiet, "resume", { HUNCH_SAVE_NUDGE: "0" }), nudge);
    // A record saved from the command line counts like one saved by the assistant.
    const s3 = randomUUID();
    for (let i = 0; i < 5; i++) prompt(s3);
    run(["record-constraint", "Give up after three tries", "--scope", "a.ts", "--severity", "warning"], "");
    assert.doesNotMatch(start(s3, "resume"), nudge);
    assert.ok(saveNudge("the team's shared memory").length < 700);
  } finally { cleanupDir(root); }
});
