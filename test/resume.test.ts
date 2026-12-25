import { isolatedCliEnv, cleanupDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
/** Picking up a branch (core/resumeBrief.ts, integrations/resume.ts). */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { noteChat } from "../src/core/chatNotes.js";
import { BugSchema, DecisionSchema, FindingSchema, type Decision } from "../src/core/types.js";
import { hunchPaths } from "../src/core/paths.js";
import { resumeBrief, RESUME_MAX_CHARS, type ResumeFacts } from "../src/core/resumeBrief.js";
import { HunchStore } from "../src/store/hunchStore.js";

const prov = { source: "agent_recorded", confidence: 0.8, evidence: [] };
const DAY = 86_400_000;
const now = Date.parse("2026-12-20T12:00:00Z");
const dec = (over: Partial<Decision> & { id: string }): Decision => DecisionSchema.parse({ title: over.id, decision: "x", status: "accepted", date: "2026-12-18T00:00:00Z", provenance: prov, ...over });
const facts = (over: Partial<ResumeFacts> = {}): ResumeFacts => ({
  branch: "feat/refunds", commits: [{ sha: "b".repeat(40), at: now - 2 * DAY }, { sha: "a".repeat(40), at: now - 4 * DAY }], files: ["src/refund.ts"], decisions: [], findings: [], bugs: [], chat: [], now, ...over,
});

test("resume brief: only this branch's live decisions, what was turned down and what was open", () => {
  const text = resumeBrief(facts({
    decisions: [
      dec({ id: "dec_mine", title: "Refund window is 60 days", commit: "a".repeat(12), alternatives_rejected: ["30 days: gift buyers miss it"], consequences: ["Open: refunds for partial orders", "Pages load the same"] }),
      dec({ id: "dec_talked", title: "Refunds go through the queue", related_files: ["src/refund.ts"] }),
      dec({ id: "dec_before", related_files: ["src/refund.ts"], date: "2026-11-01T00:00:00Z" }),
      dec({ id: "dec_other", related_files: ["src/cart.ts"] }), dec({ id: "dec_repo", related_files: ["**"] }), dec({ id: "dec_main", commit: "c".repeat(40), related_files: ["src/refund.ts"] }),
      dec({ id: "dec_dead", commit: "a".repeat(40), status: "superseded" }),
    ],
    findings: [FindingSchema.parse({ id: "fnd_1", title: "Refund emails go out twice", affected_files: ["src/*.ts"], observed_at: "2026-12-18", provenance: prov }), FindingSchema.parse({ id: "fnd_2", title: "x", triage: "resolved", affected_files: ["src/refund.ts"], observed_at: "2026-12-18", provenance: prov })],
    bugs: [BugSchema.parse({ id: "bug_1", title: "Double refund", affected_files: ["src/refund.ts"], provenance: prov }), BugSchema.parse({ id: "bug_2", title: "y", status: "fixed", affected_files: ["src/refund.ts"], provenance: prov })],
    chat: [{ asked: "Shall I add a fee?", said: "no fee, ask me about\nVAT tomorrow" }],
  }))!;
  assert.match(text, /picking up feat\/refunds \(2 commits, last 2 days ago\)/);
  assert.match(text, /Refund window is 60 days \(dec_mine\)\. Turned down: 30 days: gift buyers miss it/);
  assert.match(text, /- refunds for partial orders \(dec_mine\)\n- bug: Double refund \(bug_1\)\n- finding: Refund emails go out twice \(fnd_1\)/);
  assert.match(text, /assistant: "Shall I add a fee\?" user: "no fee, ask me about VAT tomorrow"/);
  assert.match(text, /dec_talked/);
  assert.doesNotMatch(text, /dec_before|dec_other|dec_repo|dec_main|dec_dead|fnd_2|bug_2|Pages load/);
});

test("resume brief: a decision made before the branch's first commit counts", () => {
  const early = [dec({ id: "dec_early", title: "Refunds are partial-only", related_files: ["src/refund.ts"], date: new Date(now - 5 * DAY).toISOString() })];
  assert.equal(resumeBrief(facts({ decisions: early })), null, "without knowing where the branch began");
  assert.match(resumeBrief(facts({ decisions: early, since: now - 6 * DAY }))!, /Refunds are partial-only/);
});

test("resume brief: silent with nothing recorded, and bounded with a lot", () => {
  assert.equal(resumeBrief(facts()), null);
  assert.equal(resumeBrief(facts({ commits: [], decisions: [dec({ id: "dec_a", related_files: ["src/refund.ts"] })] })), null);
  const many = Array.from({ length: 40 }, (_, i) => dec({ id: `dec_${i}`, title: "t".repeat(400), commit: "a".repeat(40), alternatives_rejected: ["r".repeat(400), "r".repeat(400)], consequences: [`Open: ${"o".repeat(400)}`] }));
  const text = resumeBrief(facts({ decisions: many }))!;
  assert.ok(text.length <= RESUME_MAX_CHARS, String(text.length));
  assert.match(text, /leave it out\.$/);
});

function repo(t: TestContext): { root: string; prompt: (session: string, text: string, extra?: Record<string, unknown>, env?: Record<string, string>) => string; git: (...a: string[]) => string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hunch-resume-")));
  t.after(() => cleanupDir(root));
  const git = (...a: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(root, ".hunch")); mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/refund.ts"), "export const days = 30;\n");
  git("add", "-A"); git("commit", "-qm", "base"); git("switch", "-qc", "feat/refunds");
  writeFileSync(join(root, "src/refund.ts"), "export const days = 60;\n");
  git("commit", "-qam", "refund window");
  const s = new HunchStore(hunchPaths(root));
  s.json.put("decisions", dec({ id: "dec_mine", title: "Refund window is 60 days", commit: git("rev-parse", "HEAD"), date: new Date().toISOString() })); s.close();
  const base = isolatedCliEnv();
  const prompt = (session: string, text: string, extra: Record<string, unknown> = {}, env: Record<string, string> = {}): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook"), { cwd: root, env: { ...base, ...env }, encoding: "utf8", input: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: session, cwd: root, prompt: text, ...extra }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  return { root, prompt, git };
}

test("resume: the hook briefs a new session once per branch, and not about its own work (HUNCH_RESUME)", (t) => {
  const { root, prompt, git } = repo(t);
  const id = (n: string): string => `resume-${process.pid}-${n}`;
  noteChat(root, { session: "old", branch: "feat/refunds", asked: "Add a fee?", said: "no fee please" });
  assert.doesNotMatch(prompt(id("off"), "add the refund page", {}, { HUNCH_RESUME: "0" }), /picking up/);
  assert.doesNotMatch(prompt(id("sub"), "add the refund page", { agent_id: "a1" }), /picking up/);
  const first = prompt(id("a"), "add the refund page");
  assert.match(first, /picking up feat\/refunds[\s\S]*Refund window is 60 days/);
  assert.doesNotMatch(first, /no fee please/, "chat stays out unless chat_notes is on");
  assert.doesNotMatch(prompt(id("a"), "and the refund mail"), /picking up/);
  assert.match(prompt(id("chat"), "add the refund page", {}, { HUNCH_CHAT_NOTES: "1" }), /no fee please/);
  git("switch", "-q", "main");
  assert.doesNotMatch(prompt(id("b"), "add the refund page"), /picking up/);
});

test("resume: private decisions are in the brief, marked, unless switched off (HUNCH_RESUME_PRIVATE)", (t) => {
  const { root, prompt, git } = repo(t);
  const overlay = realpathSync(mkdtempSync(join(tmpdir(), "hunch-resume-private-")));
  t.after(() => cleanupDir(overlay));
  mkdirSync(join(overlay, "decisions"));
  writeFileSync(join(overlay, "decisions", "dec_quiet.json"), JSON.stringify(dec({ id: "dec_quiet", title: "Partner refunds are manual", commit: git("rev-parse", "HEAD") })));
  const id = (n: string): string => `resume-private-${process.pid}-${n}`;
  const on = prompt(id("on"), "add the refund page", {}, { HUNCH_PRIVATE_DIR: overlay });
  assert.match(on, /Partner refunds are manual \(dec_quiet, private\)[\s\S]*keep their text out of commits/);
  assert.match(on, /Refund window is 60 days \(dec_mine\)/);
  const off = prompt(id("off"), "add the refund page", {}, { HUNCH_PRIVATE_DIR: overlay, HUNCH_RESUME_PRIVATE: "0" });
  assert.match(off, /dec_mine/);
  assert.doesNotMatch(off, /dec_quiet|Partner refunds|, private/);
});
