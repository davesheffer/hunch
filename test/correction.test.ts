import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { looksLikeCorrection, sameRule, buildCorrectionConstraint, CORRECTION_NUDGE } from "../src/core/correction.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { blockingInScope, signedRuleNote } from "../src/core/hookpolicy.js";

const NOW = "2026-06-20T00:00:00.000Z";

test("a rule said again with other quotes, capitals or no full stop is the same rule; other words are not", () => {
  const rule = buildCorrectionConstraint({ rule: "Never write `any` in the API." }, NOW);
  for (const again of ["never write any in the API", "Never write “any” in the  API!"]) assert.equal(sameRule([rule], again)?.id, rule.id, again);
  for (const other of ["Never write any in the CLI", "Always write any in the API", "", "."]) assert.equal(sameRule([rule], other), undefined, other);
  const limit = buildCorrectionConstraint({ rule: "Timeouts are < 30s" }, NOW);
  assert.equal(sameRule([limit], "Timeouts are > 30s"), undefined);
  assert.equal(sameRule([{ ...rule, status: "retired" }], rule.statement), undefined);
});

test("looksLikeCorrection fires on real corrections", () => {
  for (const p of [
    "No, never call the pay-per-token API here.",
    "that's wrong — use the subscription path",
    "Never add an API key to the spawned env",
    "I told you to keep writes atomic",
    "undo that change",
    "stop doing that, not like that",
    "you must always strip the token",
  ]) assert.ok(looksLikeCorrection(p), `should detect: ${p}`);
});

test("looksLikeCorrection ignores ordinary negation / non-corrections", () => {
  for (const p of [
    "no problem, go ahead",
    "I have no idea why this fails",
    "add a feature to the parser",
    "can you explain how the indexer works?",
    "there's no test for this yet, please add one",
    // stateful conversational negation — must NOT fire (review finding: cue-precision)
    "no tests pass right now",
    "no test exists for this path",
    "no way to fix this cleanly",
    "no chance of a regression here",
    "no context available for that symbol",
    "no other changes needed",
    "",
  ]) assert.ok(!looksLikeCorrection(p), `should NOT detect: ${p}`);
});

test("looksLikeCorrection catches bare 'don't do that' rebukes (no 'again' needed)", () => {
  for (const p of ["don't do that", "do not call that", "dont add it"]) {
    assert.ok(looksLikeCorrection(p), `should detect: ${p}`);
  }
});

test("looksLikeCorrection ignores quoted, pasted and code text (#677)", () => {
  for (const p of [
    `run \`echo "No, that's wrong. Never do X again."\` in the background`,
    `run echo "No, that's wrong. Never do X again." in the background`,
    "check this log:\n```\nthat's wrong, never use lodash\n```\nwhat does it mean?",
    "the doc says:\n> never import lodash in src/\nis that still true?",
    `<pasted_content id="p1">No, that's wrong. Never call the API.</pasted_content>`,
    "the test string is “I told you to keep writes atomic”, add it as a fixture",
  ]) assert.ok(!looksLikeCorrection(p), `should NOT detect: ${p}`);
  // A word right after a leading quote is not the prompt's opening word (review finding).
  for (const p of [
    "`hunch drift` no longer exits non-zero, nice",
    "`npm test` no errors now, ship it",
    `"fix the build" no longer needed, I did it`,
    "```\nlog\n```\nno longer reproduces",
    "> quoted line from doc\nno longer applies, update it",
    "`foo` stop",
  ]) assert.ok(!looksLikeCorrection(p), `should NOT detect: ${p}`);
  // Inch marks, a fence named in prose and curly apostrophes keep the human's words.
  for (const p of [
    `make the card 3" wide — that's wrong, never use 5" cards`,
    "you're using ``` wrong in the readme. I told you to use ~~~",
    "“never use lodash” is wrong, don’t do that",
  ]) assert.ok(looksLikeCorrection(p), `should detect: ${p}`);
  // A mid-line, one-line or unclosed fence never swallows the human's words after it,
  // and a stray quote or backtick does not pair with a later one (review findings).
  for (const p of [
    "here is the error: ```\nTypeError: x\n```\nthat's wrong, don't do that",
    "I get this: ```\nerr\n```\nno, revert that",
    "Error:\n```\nboom\n```\nand again: ```\nboom2\n```\nyou must always run lint",
    "```npm test``` fails, you must always run lint first",
    "```\ncode```\nthat's wrong, revert that",
    "here:\n```\nfoo\nno, don't do that. never use lodash",
    "```bash is what I meant. no, don't do that",
    "> \n>no, don't do that",
    `use 12 " margins — that's wrong, never use 5" cards`,
    `rename "Foo to Bar — that's wrong, never use "Baz"`,
    "don't use the ` key; you must always use `x`",
    "log:\r\n```\r\nboom\r\n```\r\nthat's wrong, revert that",
    "> quoted line\rthat's wrong, revert that",
    "> quoted line\u2028that's wrong, revert that",
  ]) assert.ok(looksLikeCorrection(p), `should detect: ${p}`);
  // A very long prompt is not scanned for quotes, so it cannot stall the hook.
  const started = Date.now();
  assert.ok(looksLikeCorrection("```a\n".repeat(20_000) + "that's wrong, revert that"));
  assert.ok(Date.now() - started < 2_000, "long prompt stays fast");
  // A closed fence with an info word, and a CRLF fence, are still quoted text.
  for (const p of [
    "see:\n```bash\nno, that's wrong\n```\nwhat now?",
    "see:\r\n```\r\nthat's wrong, never use lodash\r\n```\r\nwhat now?",
  ]) assert.ok(!looksLikeCorrection(p), `should NOT detect: ${p}`);
  // The human's own words around a quote still count.
  assert.ok(looksLikeCorrection(`that's wrong — never use "lodash" here`));
  assert.ok(looksLikeCorrection("No, revert that.\n```\nnpm test\n```"));
});

test("looksLikeCorrection is null-safe", () => {
  assert.equal(looksLikeCorrection(undefined), false);
  assert.equal(looksLikeCorrection(null), false);
});

test("CORRECTION_NUDGE points at the write tool and is client-agnostic", () => {
  assert.match(CORRECTION_NUDGE, /hunch_record_correction/);
  assert.doesNotMatch(CORRECTION_NUDGE, /\bClaude\b/i); // must not be Claude-only
});

test("buildCorrectionConstraint scopes to the hinted file by default (conservative)", () => {
  const c = buildCorrectionConstraint({ rule: "never call the API here", scope_hint_file: "src/synthesis/provider.ts", severity: "blocking", vouched: true }, NOW);
  assert.deepEqual(c.scope, ["src/synthesis/provider.ts"]);
  assert.equal(c.severity, "blocking");
  assert.equal(c.status, "active");
  assert.equal(c.provenance.source, "human_confirmed");
  assert.equal(c.provenance.confidence, 1);
  assert.equal(c.valid_from, NOW);
  assert.equal(c.valid_to, null);
});

test("buildCorrectionConstraint normalizes a Windows-style scope hint to POSIX", () => {
  const c = buildCorrectionConstraint({ rule: "keep writes atomic", scope_hint_file: "src\\store\\jsonStore.ts" }, NOW);
  assert.deepEqual(c.scope, ["src/store/jsonStore.ts"]);
});

test("buildCorrectionConstraint allows blocking + ** ONLY when applies_to_all is explicit", () => {
  const all = buildCorrectionConstraint({ rule: "no console.log in shipped code", severity: "blocking", applies_to_all: true, vouched: true }, NOW);
  assert.deepEqual(all.scope, ["**"]);
  assert.equal(all.severity, "blocking");
});

test("buildCorrectionConstraint DOWNGRADES a repo-wide blocking rule that wasn't opted in (scope footgun guard)", () => {
  // no scope_hint_file and no applies_to_all => scope is ** ; blocking would mute every edit under strict, so down-rank.
  const c = buildCorrectionConstraint({ rule: "always prefer composition", severity: "blocking", vouched: true }, NOW);
  assert.deepEqual(c.scope, ["**"]);
  assert.equal(c.severity, "warning");
});

test("buildCorrectionConstraint id is deterministic from the rule text (idempotent re-capture)", () => {
  const a = buildCorrectionConstraint({ rule: "  never touch the lockfile by hand  " }, NOW);
  const b = buildCorrectionConstraint({ rule: "never touch the lockfile by hand" }, "2026-07-01T00:00:00.000Z");
  assert.equal(a.id, b.id);
  assert.equal(a.statement, "never touch the lockfile by hand");
});

test("buildCorrectionConstraint carries optional fields through (type/rationale/source_decision)", () => {
  const c = buildCorrectionConstraint(
    { rule: "validate all inputs", scope_hint_file: "src/api.ts", type: "security", rationale: "prevent injection", source_decision: "dec_123" },
    NOW,
  );
  assert.equal(c.type, "security");
  assert.equal(c.rationale, "prevent injection");
  assert.equal(c.source_decision, "dec_123");
});

test("buildCorrectionConstraint defaults severity to warning", () => {
  const c = buildCorrectionConstraint({ rule: "prefer async iterators", scope_hint_file: "src/x.ts" }, NOW);
  assert.equal(c.severity, "warning");
});

test("buildCorrectionConstraint rejects an empty rule", () => {
  assert.throws(() => buildCorrectionConstraint({ rule: "   " }, NOW), /rule must not be empty/);
});

test("buildCorrectionConstraint ignores a blank/'.' scope hint (falls back to ** )", () => {
  assert.deepEqual(buildCorrectionConstraint({ rule: "r1", scope_hint_file: "" }, NOW).scope, ["**"]);
  assert.deepEqual(buildCorrectionConstraint({ rule: "r2", scope_hint_file: "." }, NOW).scope, ["**"]);
});

// End-to-end: a correction constraint actually BLOCKS an edit via the hook gate.
test("a recorded correction enforces: blockingInScope flags an edit that breaks it, and a scope-only one is said, not denied", () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-correction-"));
  const store = new HunchStore(hunchPaths(root));
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src/danger.ts"), "export const x = 1;\n");
    store.json.ensureDirs();
    // Mint a human-confirmed correction (what `hunch review --confirm` yields), then persist + index.
    const rec = buildCorrectionConstraint(
      { rule: "never import openai in this file", scope_hint_file: "src/danger.ts", severity: "blocking", vouched: true },
      NOW,
    );
    // No content check can be derived from this wording, so it stays scope-only.
    const scopeOnly = buildCorrectionConstraint(
      { rule: "never call the pay-per-token API in this file", scope_hint_file: "src/danger.ts", severity: "blocking", vouched: true },
      NOW,
    );
    store.json.put("constraints", rec);
    store.json.put("constraints", scopeOnly);
    store.reindex();
    const hit = blockingInScope(store, "src/danger.ts", ['import OpenAI from "openai";']);
    assert.ok(hit, "a blocking correction must flag an edit that breaks it");
    assert.match(hit!.reason, /never import openai/);
    assert.match(hit!.reason, new RegExp(rec.id));
    assert.equal(blockingInScope(store, "src/danger.ts", ["export const x = 2;"]), null, "a harmless edit in scope goes through");
    const note = signedRuleNote(store, "src/danger.ts");
    assert.match(note, /never call the pay-per-token API/);
    assert.match(note, new RegExp(scopeOnly.id));
  } finally {
    store.close();
    cleanupDir(root);
  }
});
