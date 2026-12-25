/** Corrections in a language no phrase list reads: the assistant is told once what to look for. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";

test("the correction watch comes with the first prompt after an edit, once, and gives way to a recognised correction", { timeout: 120_000 }, () => {
  const root = tempDir("hunch-watch-");
  const env = isolatedCliEnv(root);
  const hook = (event: Record<string, unknown>): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ cwd: root, ...event }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const prompt = (session_id: string, text: string): string => hook({ hook_event_name: "UserPromptSubmit", session_id, prompt: text });
  const edit = (session_id: string): string => hook({ hook_event_name: "PreToolUse", session_id, tool_name: "Edit", tool_input: { file_path: join(root, "src/pay.ts"), old_string: "1", new_string: "2" } });
  const s1 = randomUUID(), s2 = randomUUID();
  const watch = /whatever language the user writes in/;
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, "src")); mkdirSync(join(root, ".hunch"));
    writeFileSync(join(root, "src/pay.ts"), "export const pay = 1;\n");
    assert.doesNotMatch(prompt(s1, "תוסיף עמלה לתשלום"), watch, "nothing to correct yet");
    edit(s1);
    assert.match(prompt(s1, "לא ככה, אף פעם אל תעגל סכומים"), watch);
    assert.doesNotMatch(prompt(s1, "ועכשיו את הקבלה"), watch, "said once");
    const s3 = randomUUID();
    prompt(s3, "איך נחשב עמלה?");
    assert.match(prompt(s3, "לא, תמיד באגורות שלמות"), watch, "a plan can be corrected before any file is touched");
    edit(s2);
    const english = prompt(s2, "no, never use floats for money");
    assert.match(english, /This looks like a correction/);
    assert.doesNotMatch(english, watch);
  } finally { cleanupDir(root); }
});
