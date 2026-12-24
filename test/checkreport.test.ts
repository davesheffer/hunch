import { test } from "node:test";
import assert from "node:assert/strict";
import { renderText, renderMarkdown, reportFailsStrict, reportIsClean, type CheckReport } from "../src/core/checkreport.js";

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
  assert.match(renderText(r), /Y.*\(check it yourself: no content check\)/s);
  assert.match(renderMarkdown(r), /please check: Hunch can't tell from the diff whether this holds/);
});

test("strict + blocking but STALE → downgraded to advisory, NOT failing", () => {
  const r = base({
    strict: true,
    direct: [{ id: "con_x", severity: "blocking", statement: "X", rationale: "", files: ["a.ts"], strictBlocks: false, downgrade: "stale" }],
    strictBlockers: 0,
  });
  assert.equal(reportFailsStrict(r), false);
  assert.match(renderText(r), /\(advisory: stale\)/);
  assert.match(renderMarkdown(r), /advisory: record is stale/);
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
  assert.match(renderText(r), /Advisory/);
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
