/** A fix commit names the decision whose code it corrected (src/core/repairs.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { fixedOrigins } from "../src/extractors/git.js";
import { tempStore } from "./helpers.js";
import { DecisionSchema } from "../src/core/types.js";
import { isFixSubject, laterFixes, mainOrigins, repairedIds } from "../src/core/repairs.js";
import { linesForFiles } from "../src/integrations/ruleFiles.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import { formatWhyRecord } from "../src/core/whyRecord.js";

const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd, encoding: "utf8" }).trim();
const commit = (root: string, file: string, text: string, message: string): string => {
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, file), text);
  git(root, "add", "-A");
  git(root, "commit", "-qm", message);
  return git(root, "rev-parse", "HEAD");
};

test("fix subjects are told apart from work that only mentions fixed things", () => {
  for (const s of ["תיקון: עיגול הסכום", "исправлен расчёт", "corrige el total", "修复金额", "fix: total", "fix(pay)!: total", "Fixed the total", "hotfix: total", "bugfix total", "Hot-fix the total", "pay: regression in totals"]) assert.ok(isFixSubject(s), s);
  for (const s of ["feat: fixed-width table", "prefix ids", "docs: suffixes", "chore: fixtures"]) assert.ok(!isFixSubject(s), s);
});

test("a fix is traced to the commit that wrote the replaced lines, not to a neighbour or a reformat", () => {
  const root = tempDir("hunch-repairs-");
  try {
    git(root, "init", "-q");
    const base = commit(root, "src/pay.ts", "export const a = 1;\nexport const b = 2;\n", "feat: base");
    const cause = commit(root, "src/pay.ts", "export const a = 1;\nexport const b = 2;\nexport const total = (x: number) => x * 0.17;\n", "feat: total");
    const fix = commit(root, "src/pay.ts", "export const a = 1;\nexport const b = 2;\nexport const total = (x: number) => x * 1.17;\n", "fix: total");
    assert.deepEqual(fixedOrigins(fix, root), [{ sha: cause, lines: 1 }]);
    assert.deepEqual(fixedOrigins(cause, root), [], "added lines replace nothing");
    assert.deepEqual(fixedOrigins(base, root), [], "a root commit has no parent to ask");
  } finally { cleanupDir(root); }
});

test("noise is dropped: a small share of the replaced lines is not an origin", () => {
  assert.deepEqual(mainOrigins([{ sha: "a", lines: 9 }, { sha: "b", lines: 1 }]).map((o) => o.sha), ["a"]);
  assert.deepEqual(mainOrigins([]), []);
});

test("capturing a fix links it to the decision, and the decision's file says so afterwards", async () => {
  const root = tempDir("hunch-repairs-e2e-");
  try {
    git(root, "init", "-q");
    commit(root, "src/other.ts", "export const o = 1;\n", "feat: other");
    const store = new HunchStore(hunchPaths(root));
    try {
      commit(root, "src/pay.ts", "export const total = (x: number) => x * 0.17;\n", "feat: add tax to totals");
      const cause = await syncCommit(store, root, undefined, { localOnly: true });
      commit(root, "src/pay.ts", "export const total = (x: number) => x * 1.17;\n", "fix: totals lost the net amount");
      const fix = await syncCommit(store, root, undefined, { localOnly: true });
      assert.ok(cause.decision && fix.decision, JSON.stringify([cause, fix]));
      assert.deepEqual(repairedIds(fix.decision), [cause.decision.id]);
      assert.deepEqual(repairedIds(cause.decision), []);
      const all = store.json.loadAll("decisions");
      assert.deepEqual(laterFixes(all).get(cause.decision.id)?.map((d) => d.id), [fix.decision.id]);
      assert.match(linesForFiles(["src/pay.ts"], [], { decisions: all, bugs: [] }).get(cause.decision.id) ?? "", /Its code later needed a fix: .*\(dec_/);
      store.reindex();
      const byId = store.why(cause.decision.id).byId;
      assert.ok(byId);
      assert.match(formatWhyRecord(byId).join("\n"), new RegExp(`later needed a fix:\\n\\s+- ${fix.decision.id}`));
    } finally { store.close(); }
  } finally { cleanupDir(root); }
});

test("a bug lookup also finds fixes that never went through hunch test", () => {
  const { store, cleanup } = tempStore();
  try {
    const put = (id: string, title: string) => store.json.put("decisions", DecisionSchema.parse({ id, title, decision: title, status: "accepted", date: "2026-12-01", related_files: ["src/pay.ts"], provenance: { source: "agent_recorded", confidence: 0.6, evidence: [] } }));
    put("dec_fix", "fix: double charge when the bank times out");
    put("dec_feat", "Charge through the queue");
    store.reindex();
    assert.deepEqual(store.pastFixes("src/pay.ts").map((d) => d.id), ["dec_fix"]);
    assert.deepEqual(store.pastFixes("double charge").map((d) => d.id), ["dec_fix"]);
    assert.deepEqual(store.pastFixes("nothing like it"), []);
  } finally { cleanup(); }
});
