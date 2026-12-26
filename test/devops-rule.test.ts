// A rule about deployment that a person signed, from the prompt to the commit, through the real hook and command line.
import { isolatedCliEnv, sharedPersonEnv, tidyUp } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
Object.assign(process.env, sharedPersonEnv());
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { mkConstraint } from "./helpers.js";

const FLOW = ".github/workflows/deploy.yml", PINNED = "name: Deploy\njobs:\n  ship:\n    steps:\n      - uses: actions/checkout@v4\n";
const env = isolatedCliEnv();

test("a signed deployment rule is told on the order to deploy, stops the edit that breaks it, and fails the commit check", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-devops-")));
  tidyUp(t, root);
  const put = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root });
  git("init", "-q");
  put(FLOW, PINNED);
  put(".hunch/config.json", '{"firmness":"strict"}');
  put(".hunch/local.json", '{"autoCommit":false}');
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.json.put("constraints", mkConstraint({ id: "con_pin", statement: "Deploy only with actions pinned to a version, never a branch", scope: [".github/workflows/**"], severity: "blocking", match: "uses:\\s*\\S+@(?:main|master)\\b" }));
  store.reindex();
  store.close();
  git("add", "-A"); git("commit", "-qm", "Start");
  const cli = (args: string[], input = "") => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env, encoding: "utf8", input });
  const hook = (event: Record<string, unknown>) => {
    const r = cli(["hook"], JSON.stringify({ session_id: `devops-${root.slice(-6)}`, cwd: root, ...event }));
    assert.equal(r.status, 0, r.stderr);
    return (r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput ?? {} : {}) as { additionalContext?: string; permissionDecision?: string; permissionDecisionReason?: string };
  };
  assert.match(hook({ hook_event_name: "UserPromptSubmit", prompt_id: "p1", prompt: "Deploy the shop to production" }).additionalContext ?? "", /Deploy only with actions pinned to a version/);
  const edit = (version: string) => hook({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(root, FLOW), old_string: "actions/checkout@v4", new_string: `actions/checkout@${version}` } });
  assert.notEqual(edit("v5").permissionDecision, "deny");
  const broken = edit("main");
  assert.equal(broken.permissionDecision, "deny");
  assert.match(broken.permissionDecisionReason ?? "", /pinned to a version/);
  put(FLOW, PINNED.replace("@v4", "@v5")); git("add", "-A");
  assert.equal(cli(["check", "--staged", "--strict"]).status, 0);
  put(FLOW, PINNED.replace("@v4", "@main")); git("add", "-A");
  const check = cli(["check", "--staged", "--strict"]);
  assert.notEqual(check.status, 0);
  assert.match(check.stdout + check.stderr, /con_pin/);
});
