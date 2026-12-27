import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { isolatedCliEnv, mkConstraint, tempStore, tsxLoaderUrl } from "./helpers.js";
import { planHistoryFiles, recordLines, syncRuleFiles } from "../src/integrations/ruleFiles.js";
import { fileHistory } from "../src/integrations/statedReasons.js";
import { shownFiles } from "../src/core/shownFiles.js";
import { BugSchema, FindingSchema } from "../src/core/types.js";

function repo(t: { after: (f: () => void) => void }) {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  for (const f of ["src/api/a.js", "src/api/b.js", "src/api/note.md", "src/ui/c d.js", "readme.md"]) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    writeFileSync(join(root, f), "export const a = 1;\n");
  }
  return { store, root };
}

test("shown files: what a command prints, and nothing it writes or only searches", (t) => {
  const { root } = repo(t);
  const seen = (command: string) => shownFiles(command, root).map((f) => relative(root, f).replace(/\\/g, "/"));
  assert.deepEqual(seen("cat src/api/a.js; ls src; git log | head -5"), ["src/api/a.js"]);
  assert.deepEqual(seen("cd src && tail -n +1 api/*.js 2>/dev/null | head -80"), ["src/api/a.js", "src/api/b.js"]);
  assert.deepEqual(seen("sed -n '1,40p' \"src/ui/c d.js\" && head -n 5 'readme.md'"), ["src/ui/c d.js", "readme.md"]);
  assert.deepEqual(seen("cat src/api/{a,b,missing}.js {readme,x}.md"), ["src/api/a.js", "src/api/b.js", "readme.md"]);
  assert.deepEqual(seen("cat src/{api,ui}/*.js src/{a,{b"), ["src/api/a.js", "src/api/b.js", "src/ui/c d.js"]);
  assert.deepEqual(seen("cat src/api/a.js src/api/a.js missing.js src"), ["src/api/a.js"]);
  // A pattern for the folder, a loop, and what Git lists: how agents open a small project at once.
  assert.deepEqual(seen("ls -R . | head -30 && cat readme.md *.js */*/*.js 2>/dev/null").sort(), ["readme.md", "src/api/a.js", "src/api/b.js", "src/ui/c d.js"]);
  assert.deepEqual(seen("cat s*/api/n*.md"), ["src/api/note.md"]);
  assert.deepEqual(seen('for f in src/api/*.js readme.md; do echo "== $f"; cat "$f"; done; cat src/api/note.md'), ["src/api/a.js", "src/api/b.js", "readme.md", "src/api/note.md"]);
  assert.deepEqual(seen("cd src; for f in a b; do sed -n '1,9p' api/${f}.js; done"), ["src/api/a.js", "src/api/b.js"]);
  assert.deepEqual(seen("for f in readme; do cat $f.md; done"), ["readme.md"]);
  assert.deepEqual(seen("cat readme.md $(git ls-files '*.js' | head -30)").sort(), ["readme.md", "src/api/a.js", "src/api/b.js", "src/ui/c d.js"]);
  assert.deepEqual(seen("cat $(git ls-files src/api)"), ["src/api/a.js", "src/api/b.js", "src/api/note.md"]);
  assert.deepEqual(seen("sed -n '/const a/,$p' src/api/a.js"), ["src/api/a.js"]);
  assert.deepEqual(seen("for f in $(ls); do cat $f; done; for f in src/api/a.js; do wc -l $f; done"), []);
  for (const other of ["grep -rn a src/api/a.js", "sed -i s/a/b/ src/api/a.js", "cat src/api/a.js > src/api/b.js", "cat <<'E' > src/api/a.js\nx\nE", "cd $DIR && cat src/api/a.js", "cat $(ls src/api/*)", "node src/api/a.js", ""]) assert.deepEqual(seen(other), [], other);
});

const run = (root: string, event: Record<string, unknown>, provider = "claude", startedIn = root) => {
  const r = spawnSync(process.execPath, ["--import", tsxLoaderUrl(), resolve("src/cli/index.ts"), "hook", "--provider", provider], {
    cwd: root, encoding: "utf8", env: isolatedCliEnv({ HUNCH_HOOK_DAEMON: "0", CLAUDE_PROJECT_DIR: startedIn, TMPDIR: join(root, ".."), TEMP: join(root, ".."), TMP: join(root, "..") }),
    input: JSON.stringify({ session_id: `shown-${root}`, prompt_id: "p1", cwd: root, ...event }),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? String(JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? "") : "";
};
const shell = (command: string, more: Record<string, unknown> = {}) => ({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: { stdout: "x", stderr: "" }, ...more });

test("opening a file with a shell command brings its rules and history, each once, and not again after the write", (t) => {
  const { store, root } = repo(t);
  mkdirSync(join(root, ".claude"));
  store.json.put("constraints", mkConstraint({ id: "con_api0000001", statement: "Handlers never call the database", scope: ["src/api/**"], severity: "blocking", rationale: "It locked." }));
  store.json.put("constraints", mkConstraint({ id: "con_ui00000001", statement: "Views never fetch", scope: ["src/ui/**"], severity: "blocking" }));
  store.json.put("bugs", BugSchema.parse({ id: "bug_shown00001", title: "Totals drift", root_cause: "Rounded twice", affected_files: ["src/api/a.js"], provenance: { source: "agent", confidence: 0.7, evidence: [] } }));
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...a], { cwd: root });
  git("init", "-q"); git("add", "-A"); git("commit", "-qm", "x", "--no-verify");

  const first = run(root, shell("cat src/api/a.js"));
  assert.match(first, /files you just opened/);
  assert.match(first, /- Handlers never call the database Why: It locked\. \(con_api0000001\)\n- Past bug: Totals drift\. Cause: Rounded twice\. \(bug_shown00001\)/);
  assert.doesNotMatch(first, /con_ui/);
  assert.equal(run(root, shell("cat src/api/a.js src/api/b.js")), "", "the same rules are not said twice");
  assert.match(run(root, shell("cat src/api/b.js", { agent_id: "sub" })), /con_api0000001/, "a subagent has not seen them");
  assert.match(run(root, shell("cat 'src/ui/c d.js'")), /con_ui00000001/);
  assert.equal(run(root, shell("cat readme.md")), "");

  const script = shell("python3 change.py");
  run(root, { ...script, hook_event_name: "PreToolUse", tool_response: undefined });
  writeFileSync(join(root, "src/api/a.js"), "export const a = 2;\n");
  assert.doesNotMatch(run(root, script), /con_api0000001|bug_shown00001/, "already told on opening the file");
  store.json.put("constraints", mkConstraint({ id: "con_api0000002", statement: "Handlers log every refusal", scope: ["src/api/**"], severity: "blocking" }));
  run(root, { ...script, hook_event_name: "PreToolUse", tool_response: undefined });
  writeFileSync(join(root, "src/api/b.js"), "export const b = 3;\n");
  const late = run(root, script);
  assert.match(late, /con_api0000002/, "a rule recorded since then still arrives");
  assert.doesNotMatch(late, /con_api0000001/);
});

test("opening a file brings what was found in it and not settled, and the history file holds it too", (t) => {
  const { store, root } = repo(t);
  const found = (id: string, observation: string, more: Record<string, unknown> = {}) => store.json.put("findings", FindingSchema.parse({ id, title: id, observation, affected_files: ["src/api/a.js"], observed_at: "2026-12-01T00:00:00.000Z", provenance: { source: "agent_recorded", confidence: 0.7, evidence: [] }, ...more }));
  found("fnd_open000001", "The locks read only 8 characters of an id");
  found("fnd_done000001", "Was slow", { triage: "resolved" });
  for (let i = 0; i < 5; i++) found(`fnd_minor0000${i}`, `Minor thing ${i}`, { severity: "low" });
  const text = run(root, shell("cat src/api/{a,b}.js"));
  assert.match(text, /- Found: The locks read only 8 characters of an id\. \(fnd_open000001\)/);
  assert.doesNotMatch(text, /fnd_done/);
  assert.equal((text.match(/Minor thing/g) ?? []).length, 2, "the heaviest three");
  assert.match(text, /- 3 more on this file: hunch_why\("src\/api\/a\.js"\)/);

  const history = fileHistory(root, store);
  const [name, file] = [...planHistoryFiles(history)][0]!;
  assert.match(file, /fnd_open000001/);
  const lines = recordLines([], history);
  assert.ok(lines["fnd_open000001"] && !lines["fnd_done000001"], name);
});

test("opening a file with a shell command: long lists are cut and say so, a host that can't show it and rule_files off stay silent", (t) => {
  const { store, root } = repo(t);
  mkdirSync(join(root, ".claude"));
  for (let i = 0; i < 60; i++) store.json.put("constraints", mkConstraint({ id: `con_many${String(i).padStart(6, "0")}`, statement: `Rule ${i} ${"word ".repeat(40).trim()}`, scope: ["src/api/**"], severity: "blocking" }));
  assert.equal(run(root, shell("cat src/api/a.js"), "windsurf"), "");
  const text = run(root, shell("cat src/api/a.js"));
  assert.ok(text.length < 6_400, String(text.length));
  assert.match(text, /- and \d+ more: hunch_why\("src\/api\/a\.js"\) lists them\.$/);
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ hooks: { rule_files: false } }));
  assert.equal(run(root, shell("cat src/api/b.js")), "");
});

test("opening a file with a shell command: rules Claude Code loaded with an earlier Read are not repeated, until compaction", (t) => {
  const { store, root } = repo(t);
  mkdirSync(join(root, ".claude"));
  store.json.put("constraints", mkConstraint({ id: "con_api0000001", statement: "Handlers never call the database", scope: ["src/api/**"], severity: "blocking" }));
  store.json.put("constraints", mkConstraint({ id: "con_ui00000001", statement: "Views never fetch", scope: ["src/ui/**"], severity: "blocking" }));
  run(root, { hook_event_name: "SessionStart", source: "startup" });
  const transcript = join(root, "..", "opened.jsonl");
  const read = (id: string, file: string, failed = false) => [
    { type: "assistant", message: { content: [{ type: "tool_use", id, name: "Read", input: { file_path: join(root, file) } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, ...(failed ? { is_error: true } : {}) }] } },
  ];
  const save = (...entries: unknown[]) => writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const both = shell("cat src/api/a.js 'src/ui/c d.js'", { transcript_path: transcript });
  save(...read("t1", "src/api/b.js"), ...read("t2", "src/ui/c d.js", true));
  const text = run(root, both);
  assert.match(text, /con_ui00000001/, "a failed read loaded nothing");
  assert.doesNotMatch(text, /con_api0000001/);
  save(...read("t1", "src/api/b.js"), { type: "system", subtype: "compact_boundary" });
  assert.match(run(root, { ...both, session_id: `later-${root}` }), /con_api0000001/);
});

test("a session started in another folder is told what that folder's rule files hold: Claude Code did not load them", (t) => {
  const { store, root } = repo(t);
  mkdirSync(join(root, ".claude"));
  store.json.put("constraints", mkConstraint({ id: "con_api0000001", statement: "Handlers never call the database", scope: ["src/api/**"], severity: "blocking", rationale: "It locked." }));
  syncRuleFiles(root, store.recs("constraints"), fileHistory(root, store));
  const edit = (name: string) => ({ session_id: `${name}-${root}`, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(root, "src/api/a.js"), old_string: "1", new_string: "2" } });
  const read = (name: string) => ({ session_id: `${name}-${root}`, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: join(root, "src/api/a.js") }, tool_response: {} });
  assert.doesNotMatch(run(root, edit("in")), /never call the database/);
  assert.match(run(root, edit("below"), "claude", join(root, "src")), /never call the database/);
  assert.match(run(root, edit("above"), "claude", join(root, "..")), /never call the database/);
  assert.match(run(root, edit("beside"), "claude", `${root}-other`), /never call the database/);
  assert.equal(run(root, read("in")), "");
  assert.match(run(root, read("above"), "claude", join(root, "..")), /never call the database/);
});

test("a plain cat of one file: a Claude Code that loads its rules by itself isn't told them twice", (t) => {
  const { store, root } = repo(t);
  mkdirSync(join(root, ".claude"));
  store.json.put("constraints", mkConstraint({ id: "con_api0000001", statement: "Handlers never call the database", scope: ["src/api/**"], severity: "blocking" }));
  run(root, { hook_event_name: "SessionStart", source: "startup" });
  const transcript = join(root, "..", "version.jsonl");
  const say = (session: string, version: string, command: string, more: object = {}): string => {
    writeFileSync(transcript, JSON.stringify({ type: "user", version, message: {} }) + "\n");
    return run(root, shell(command, { session_id: `${session}-${root}`, transcript_path: transcript, ...more }));
  };
  assert.equal(say("a", "2.1.293", "cat src/api/a.js"), "");
  assert.equal(say("b", "2.2.0", "sed -n '1,20p' src/api/a.js"), "");
  assert.match(say("c", "2.1.292", "cat src/api/a.js"), /con_api0000001/, "an older one doesn't");
  assert.match(say("d", "2.1.358", "cat src/api/a.js | head -3"), /con_api0000001/, "nor for a pipe");
  assert.match(say("e", "2.1.358", "cat src/api/a.js src/api/b.js"), /con_api0000001/, "nor for two files");
  assert.match(say("f", "2.1.358", "cat src/api/a.js", { agent_id: "sub" }), /con_api0000001/);
  rmSync(join(root, ".claude", "rules"), { recursive: true, force: true }); // rmSync-ok: a project without rule files is what is tested
  assert.match(say("g", "2.1.358", "cat src/api/a.js"), /con_api0000001/, "and not without a rule file");
});
