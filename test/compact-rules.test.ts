import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkConstraint, tsxLoaderUrl } from "./helpers.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { postCompactRules, POST_COMPACT_RULE_CAP } from "../src/core/compactRules.js";

const cli = resolve("src/cli/index.ts");
const HEADER = /blocking rules still in force after context compaction/;

test("postCompactRules: only in-force, gate-passing blocking rules; nothing at all when none", () => {
  const rules = [
    mkConstraint({ id: "con_b1", statement: "never drop the inbox", severity: "blocking", scope: ["src/a.ts"] }),
    mkConstraint({ id: "con_w1", statement: "warn only", severity: "warning" }),
    mkConstraint({ id: "con_d1", statement: "draft rule", severity: "blocking", status: "draft" }),
    mkConstraint({ id: "con_r1", statement: "retired rule", severity: "blocking", status: "retired" }),
    mkConstraint({ id: "con_v1", statement: "closed window", severity: "blocking", valid_to: "2026-01-01T00:00:00Z" }),
    mkConstraint({ id: "con_l1", statement: "low confidence guess", severity: "blocking", provenance: { source: "auto", confidence: 0.3, evidence: [] } }),
  ];
  const out = postCompactRules(rules);
  assert.match(out, HEADER);
  assert.match(out, /^- \*\*\[blocking\]\*\* never drop the inbox _\(scope: src\/a\.ts; con_b1\)_$/m);
  for (const id of ["con_w1", "con_d1", "con_r1", "con_v1", "con_l1"]) assert.ok(!out.includes(id), `${id} excluded`);
  assert.equal(postCompactRules(rules.slice(1)), "", "no blocking rule → empty string, no header");
  assert.equal(postCompactRules([]), "");
});

test("postCompactRules: session-scoped rules rank first and the cap holds", () => {
  const rules = Array.from({ length: 12 }, (_, i) => mkConstraint({ id: `con_${String(i).padStart(2, "0")}`, statement: `rule ${i}`, severity: "blocking" }));
  const out = postCompactRules(rules, new Set(["con_11"]));
  const ids = [...out.matchAll(/; (con_\d+)\)_$/gm)].map((m) => m[1]);
  assert.equal(ids.length, POST_COMPACT_RULE_CAP);
  assert.equal(ids[0], "con_11", "the session's own rule comes first");
  assert.match(out, /…and 4 more blocking rule\(s\)/);
  assert.equal([...postCompactRules(rules, new Set(), 3).matchAll(/^- /gm)].length, 3);
});

function repo(t: { after: (f: () => void) => void }): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-compact-")));
  t.after(() => cleanupDir(root));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("init", "-q");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.tmp/\n");
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "src", "b.ts"), "export const b = 1;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  mkdirSync(join(root, ".hunch"));
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: "advisory" }));
  return root;
}

function seed(root: string, fill: (store: HunchStore) => void): void {
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  fill(store);
  store.reindex();
  store.close();
}

function ctx(root: string, payload: Record<string, unknown>, session = "compact-s"): string {
  const tmp = join(root, ".tmp");
  mkdirSync(tmp, { recursive: true });
  const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp };
  delete env.HUNCH_PIPELINE;
  delete env.HUNCH_LOOP;
  delete env.HUNCH_QUIET_EMPTY;
  const out = execFileSync(process.execPath, ["--import", tsxLoaderUrl(), cli, "hook", "--provider", "claude"], {
    cwd: root, env, input: JSON.stringify({ cwd: root, session_id: session, prompt_id: "compact-p", ...payload }), encoding: "utf8",
  }).trim();
  if (!out) return "";
  return (JSON.parse(out) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "";
}

test("SessionStart compact|clear re-states blocking rules; startup is unchanged; a touched file's rule ranks first", (t) => {
  const root = repo(t);
  seed(root, (s) => {
    for (let i = 0; i < 10; i++) {
      s.json.put("constraints", mkConstraint({ id: `con_cmp${String(i).padStart(4, "0")}`, statement: `blocking rule ${i}`, scope: ["src/a.ts"], severity: "blocking" }));
    }
    s.json.put("constraints", mkConstraint({ id: "con_zzzb", statement: "confirm before deleting anything in b", scope: ["src/b.ts"], severity: "blocking" }));
    s.json.put("constraints", mkConstraint({ id: "con_warn", statement: "a warning", scope: ["src/a.ts"], severity: "warning" }));
  });
  const startup = ctx(root, { hook_event_name: "SessionStart", source: "startup" });
  assert.doesNotMatch(startup, HEADER, "normal startup carries no post-compaction list");

  // The session edits src/b.ts, then compacts.
  ctx(root, { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(root, "src", "b.ts") } });
  assert.equal(ctx(root, { hook_event_name: "PreCompact", trigger: "auto" }), "", "PreCompact stays silent");
  for (const source of ["compact", "clear"]) {
    const out = ctx(root, { hook_event_name: "SessionStart", source });
    assert.match(out, HEADER, `${source} re-states the rules`);
    const ids = [...out.matchAll(/; (con_[a-z0-9]+)\)_$/gm)].map((m) => m[1]);
    assert.equal(ids.length, POST_COMPACT_RULE_CAP, "capped");
    assert.equal(ids[0], "con_zzzb", "the edited file's rule comes first");
    assert.ok(!ids.includes("con_warn"), "warnings are not re-stated");
    assert.match(out, /…and 3 more blocking rule\(s\)/);
  }
  // Another session that touched nothing: repo order, b's rule falls past the cap.
  const fresh = ctx(root, { hook_event_name: "SessionStart", source: "compact" }, "other-s");
  assert.ok(!fresh.includes("con_zzzb"));
});

test("SessionStart compact with no blocking rule says nothing about rules", (t) => {
  const root = repo(t);
  seed(root, (s) => s.json.put("constraints", mkConstraint({ id: "con_onlywarn", statement: "only a warning", scope: ["src/a.ts"], severity: "warning" })));
  const out = ctx(root, { hook_event_name: "SessionStart", source: "compact" });
  assert.doesNotMatch(out, HEADER);
  assert.ok(!out.includes("blocking"), "no empty header");
});

test("SessionStart compact with decisions in the graph carries the rules inside the orientation", (t) => {
  const root = repo(t);
  const prov = { source: "human_confirmed", confidence: 1, evidence: [] };
  seed(root, (s) => {
    s.json.put("decisions", {
      id: "dec_cmp0001", title: "Use zebracache", topic: null, status: "accepted", context: "", decision: "Use zebracache", consequences: [],
      alternatives_rejected: [], rejected_tripwires: [], related_components: [], related_files: [],
      supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_to: null,
      retired: { symbols: [], deps: [] }, provenance: prov, date: "2026-01-01T00:00:00Z",
    } as never);
    s.json.put("constraints", mkConstraint({ id: "con_cmporient", statement: "ask before acting", scope: ["src/a.ts"], severity: "blocking" }));
  });
  const out = ctx(root, { hook_event_name: "SessionStart", source: "compact" });
  assert.match(out, /Hunch orientation/);
  assert.match(out, HEADER);
  assert.ok(out.includes("con_cmporient"));
  assert.doesNotMatch(ctx(root, { hook_event_name: "SessionStart", source: "resume" }), HEADER, "resume keeps its context: no re-statement");
});
