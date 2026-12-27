import { test } from "node:test";
import assert from "node:assert/strict";
import { renderComment, renderText, renderMarkdown, reportFailsStrict, reportIsClean, type CheckReport } from "../src/core/checkreport.js";

const base = (over: Partial<CheckReport> = {}): CheckReport => ({
  fileCount: 3, strict: false, direct: [], near: [], regressions: [], vetoes: [], redundant: [], strictBlockers: 0, regBlocking: 0, vetoBlocking: 0, ...over,
});

test("clean report — both renderers say nothing is affected; not failing", () => {
  const r = base();
  assert.equal(reportIsClean(r), true);
  assert.equal(reportFailsStrict(r), false);
  assert.match(renderText(r), /touch no recorded invariants/);
  assert.match(renderMarkdown(r), /✅ This PR touches \*\*no recorded invariants\*\*/);
});

test("strict + a direct high-confidence blocking invariant → FAILS, both renderers flag it", () => {
  const r = base({
    strict: true,
    direct: [{ id: "con_004", severity: "blocking", statement: "Revocation must be server-side", rationale: "no JWT-only logout", files: ["src/auth/session.ts"], strictBlocks: true }],
    strictBlockers: 1,
  });
  assert.equal(reportFailsStrict(r), true);
  assert.match(renderText(r), /✗ 1 high-confidence blocking invariant\(s\) broken/);
  const md = renderMarkdown(r);
  assert.match(md, /❌ \*\*Merge requires review: 1 high-confidence blocking invariant\(s\) broken/);
  assert.doesNotMatch(md, /This PR breaks|Resolve or supersede/);
  assert.match(md, /con_004/);
});

test("strict + blocking without a content check → both renderers ask the reader to check it, NOT failing", () => {
  const r = base({
    strict: true,
    direct: [{ id: "con_y", severity: "blocking", statement: "Y", rationale: "", files: ["a.ts"], strictBlocks: false, downgrade: "no-content-check" }],
  });
  assert.equal(reportFailsStrict(r), false);
  assert.match(renderText(r), /Y.*\(please check: Hunch can't tell from the diff whether this holds\)/s);
  assert.match(renderMarkdown(r), /please check: Hunch can't tell from the diff whether this holds/);
});

test("strict + blocking but STALE → downgraded to advisory, NOT failing", () => {
  const r = base({
    strict: true,
    direct: [{ id: "con_x", severity: "blocking", statement: "X", rationale: "", files: ["a.ts"], strictBlocks: false, downgrade: "stale" }],
    strictBlockers: 0,
  });
  assert.equal(reportFailsStrict(r), false);
  assert.match(renderText(r), /\(only a reminder: its files have changed since it was last confirmed\)/);
  assert.match(renderMarkdown(r), /_\(only a reminder: its files have changed since it was last confirmed\)_/);
  assert.match(renderMarkdown(r), /not blocking/i);
});

test("near-only (blast radius) never blocks, even under strict", () => {
  const r = base({
    strict: true,
    near: [{ id: "con_n", severity: "blocking", statement: "N", via: ["a.ts → b.ts (foo, depth 1)"] }],
  });
  assert.equal(reportFailsStrict(r), false);
  assert.match(renderMarkdown(r), /Near-invariants/);
  assert.match(renderMarkdown(r), /never blocks/);
});

test("blocking-linked regression fails strict", () => {
  const r = base({
    strict: true,
    regressions: [{ kind: "symbol", name: "jwtDecode", decision: "dec_017", title: "Move to Redis sessions", reason: "removed JWT-only path", blocking: true }],
    regBlocking: 1,
  });
  assert.equal(reportFailsStrict(r), true);
  assert.match(renderMarkdown(r), /Re-introduces deliberately-retired code/);
  assert.match(renderMarkdown(r), /blocking-linked/);
});

test("redundant-only (sprawl) → advisory: shown in both renderers, never blocks even under strict", () => {
  const r = base({
    strict: true,
    redundant: [{ name: "formatDate", kind: "function", existingFile: "src/util/date.ts" }],
  });
  assert.equal(reportIsClean(r), false);     // surfaces (not a clean PR)
  assert.equal(reportFailsStrict(r), false); // but never blocks
  assert.match(renderText(r), /Possibly re-implements/);
  assert.match(renderText(r), /formatDate/);
  assert.match(renderText(r), /src\/util\/date\.ts/);
  const md = renderMarkdown(r);
  assert.match(md, /Possibly re-implements existing code/);
  assert.match(md, /formatDate/);
  assert.doesNotMatch(md, /❌/); // advisory, no block banner
});

test("non-strict never fails regardless of severity", () => {
  const r = base({
    strict: false,
    direct: [{ id: "con_b", severity: "blocking", statement: "B", rationale: "", files: ["a.ts"], strictBlocks: true }],
    strictBlockers: 1,
  });
  assert.equal(reportFailsStrict(r), false);
  assert.match(renderText(r), /Nothing is blocked here/);
});

test("a broken rule names the file and the line that breaks it, apart from rules that only cover a file", () => {
  const r = base({
    strict: true,
    direct: [
      { id: "con_b", severity: "blocking", statement: "Broken", rationale: "", files: ["a.sql"], strictBlocks: true, broken: [{ file: "a.sql", evidence: ["/x/ matched: a `x` b"] }] },
      { id: "con_c", severity: "blocking", statement: "Covers", rationale: "", files: ["b.sql"], strictBlocks: false, downgrade: "no-content-check" },
    ],
    strictBlockers: 1,
  });
  assert.match(renderText(r), /✗ breaks it — a\.sql: \/x\/ matched: a `x` b/);
  const md = renderMarkdown(r);
  const [breaks, covers] = [md.indexOf("This change breaks"), md.indexOf("a reminder, not a failure")];
  assert.ok(breaks < md.indexOf("con_b") && md.indexOf("con_b") < covers && covers < md.indexOf("con_c"));
  assert.ok(md.includes("✗ `` a.sql: /x/ matched: a `x` b ``"), "a line with backticks stays inside its code span");
  assert.doesNotMatch(renderMarkdown({ ...r, direct: r.direct.slice(1), strictBlockers: 0 }), /⛔/);
});

// The pull request comment: only what somebody has to act on.
const rule = (over: object = {}) => ({ id: "con_1", severity: "blocking", statement: "Keep writes atomic", rationale: "a crash truncated the index", files: ["a.ts"], strictBlocks: false, ...over });

test("the comment is empty when rules only cover the changed files", () => {
  const r = base({
    strict: true,
    direct: [rule({ downgrade: "stale" }), rule({ id: "con_2", severity: "warning" }), rule({ id: "con_3", downgrade: "no-content-check" })],
    near: [{ id: "con_n", severity: "blocking", statement: "N", via: ["a.ts → b.ts"] }],
    redundant: [{ name: "f", kind: "function", existingFile: "c.ts" }],
  });
  assert.equal(renderComment(r, { policies: [{ id: "pol_1", result: "satisfied", explanation: "ok", blocks: false, receipt: "sha1:x" }] }), "");
  assert.equal(renderComment(base()), "");
});

test("the comment names what broke, where and why, and keeps the reminders out", () => {
  const r = base({
    strict: true,
    strictBlockers: 1,
    direct: [
      rule({ strictBlocks: true, broken: [{ file: "a.ts", evidence: ["/writeFileSync\\s*\\(/ matched: +writeFileSync(`x`)"] }], why: { decision: { id: "dec_1", title: "Atomic writes" } } }),
      rule({ id: "con_2", severity: "warning", statement: "only a reminder" }),
    ],
  });
  const md = renderComment(r);
  assert.match(md, /^## ⛔ Hunch: 1 thing to fix before merging\n/);
  assert.match(md, /Keep writes atomic\*\* \(`con_1`\)/);
  assert.match(md, /`` a\.ts: \+writeFileSync\(`x`\) ``/);
  assert.match(md, /Why: Atomic writes \(`dec_1`\)/);
  assert.doesNotMatch(md, /only a reminder|receipt/);
});

test("the comment says a rule could not be checked, and advisory hits are only worth a look", () => {
  const r = base({
    strict: true,
    strictBlockers: 1,
    direct: [rule({ strictBlocks: true, unevaluable: { reason: "the diff was cut off", files: ["big.ts"] } })],
    regressions: [{ kind: "symbol", name: "legacy", decision: "dec_2", title: "Drop legacy", reason: "", blocking: false }],
  });
  const md = renderComment(r);
  assert.match(md, /could not be checked \(the diff was cut off\): `big\.ts`/);
  assert.match(md, /### Worth a look\n- Brings back `legacy`, which was removed on purpose: Drop legacy \(`dec_2`\)/);
  assert.match(renderComment({ ...r, direct: [], strictBlockers: 0 }), /^## Hunch: 1 thing worth a look\n/);
});

test("every reason the check fails reaches the comment, and a long list is cut", () => {
  const md = renderComment(base({ strict: true }), {
    conformance: [{ decision: "dec_3", title: "API never reaches the DB", detail: "api → db" }],
    policies: [{ id: "pol_1", result: "violated", explanation: "a reaches b", blocks: true, receipt: "r" }, { id: "pol_2", result: "error", explanation: "crashed", blocks: false, receipt: "r", gateError: "no parser" }],
    scanIssues: [{ path: "x.ts", detail: "unreadable", code: "read" }],
  });
  assert.match(md, /4 things to fix/);
  for (const part of ["dec_3", "pol_1", "pol_2", "no parser", "x.ts"]) assert.ok(md.includes(part), part);
  const many = renderComment(base({ strict: true, vetoBlocking: 12, vetoes: Array.from({ length: 12 }, (_, i) => ({ decision: `dec_${i}`, title: "t", alternative: "a", chosen: "c", tier: "", evidence: ["e"], blocking: true })) }));
  assert.match(many, /…and 4 more in the full report/);
});

test("at the commit, a rule that only covers a changed file gets one line; a broken one keeps its details", () => {
  const covers = { id: "con_f", severity: "warning", statement: "Format everything\nbefore the commit", rationale: "", files: ["a.ts", "b.ts"], strictBlocks: false };
  const r = base({ direct: [covers, { ...covers, id: "con_m", statement: "No moment", rationale: "Bundle size", files: ["a.ts"], broken: [{ file: "a.ts", evidence: ["moment"] }] }] });
  const text = renderText(r, [], true);
  assert.match(text, /\n  ⚠ \[warning\] Format everything before the commit \(con_f · 2 files\)\n/);
  assert.match(text, /No moment\n +con_m · in: a\.ts\n +rationale: Bundle size\n +✗ breaks it — a\.ts: moment/);
  assert.doesNotMatch(renderText(r), /rationale: (—|\n)/, "no empty reason, anywhere");
});

test("at a commit a long list is counted after the first ones, and what is broken comes first", () => {
  const rule = (n: number, over: object = {}) => ({ id: `con_${n}`, severity: "warning" as const, statement: `rule ${n}`, rationale: "", files: ["a.ts"], strictBlocks: false, ...over });
  const direct = [...Array.from({ length: 30 }, (_, n) => rule(n)), rule(99, { severity: "blocking", strictBlocks: true, broken: [{ file: "a.ts", evidence: ["import x"] }] })];
  const r = base({ direct });
  const brief = renderText(r, [], true);
  assert.ok(brief.split("\n").length < 25, brief);
  assert.match(brief, /Directly touches 31/);
  assert.ok(brief.indexOf("con_99") > 0 && brief.indexOf("con_99") < brief.indexOf("con_0"));
  assert.match(brief, /…and 23 more: hunch check/);
  assert.equal(renderText(r).includes("more: hunch check"), false, "by hand everything is listed");
});

test("at a commit, unsigned rules for every file are one line; a broken one is still shown", () => {
  const draft = { id: "con_d", severity: "warning" as const, statement: "Small functions", rationale: "", files: ["a.ts"], strictBlocks: false, draft: true as const, everywhere: true as const };
  const r = base({ direct: [draft, { ...draft, id: "con_e" }, { ...draft, id: "con_s", draft: undefined }, { ...draft, id: "con_b", broken: [{ file: "a.ts", evidence: ["import x"] }] }] });
  const brief = renderText(r, [], true);
  assert.match(brief, /…and 2 rule\(s\) for every file that nobody signed yet: hunch check/);
  assert.ok(!/con_[de]/.test(brief) && brief.includes("con_s") && brief.includes("con_b"), brief);
  assert.match(renderText(r), /con_d[\s\S]*con_e/, "by hand everything is listed");
});
