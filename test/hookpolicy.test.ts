import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { indexRepo } from "../src/extractors/indexer.js";
import { blockingInScope, brokenRuleNote, constraintInLines, forbidsCover, signedRuleNote, vetoInScope, proposedEditLines } from "../src/core/hookpolicy.js";
import { prov } from "./helpers.js";

// jwt.ts ← session.ts ← charge.ts : a 2-hop dependency chain (mirrors check.test).
function indexed() {
  const root = mkdtempSync(join(tmpdir(), "hunch-hookpolicy-"));
  mkdirSync(join(root, "src/auth"), { recursive: true });
  mkdirSync(join(root, "src/billing"), { recursive: true });
  writeFileSync(join(root, "src/auth/session.ts"), `import { jwtDecode } from "./jwt.js";\nexport function verifySession(t){ return jwtDecode(t); }\n`);
  writeFileSync(join(root, "src/auth/jwt.ts"), `export function jwtDecode(t){ return t; }\n`);
  writeFileSync(join(root, "src/billing/charge.ts"), `import { verifySession } from "../auth/session.js";\nexport function charge(t){ return verifySession(t); }\n`);
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  indexRepo(store, root, { churn: false });
  store.reindex();
  const syms = store.json.loadAll("symbols");
  const fileOf = (name: string) => syms.find((s) => s.name === name)!.file;
  return { store, root, fileOf, cleanup: () => { store.close(); cleanupDir(root); } };
}

const signedBy = { source: "human_confirmed", confidence: 1, evidence: [] };
/** Lines that break seedBlocking's rule. */
const BREAKING = ["const total = Math.floor(amount);"];

function seedBlocking(store: HunchStore, scopeFile: string, over: Record<string, unknown> = {}) {
  store.json.put("constraints", {
    id: "con_billing", statement: "billing rounds half-up", scope: [scopeFile],
    severity: "blocking", rationale: "money", match: "Math\\.floor", provenance: signedBy, ...over,
  } as never);
  store.reindex();
}

test("blockingInScope flags an edit that breaks an invariant covering the file", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    seedBlocking(store, charge);
    const hit = blockingInScope(store, charge, BREAKING);
    assert.ok(hit, "an edit that breaks the blocking invariant is flagged");
    assert.match(hit!.reason, /billing rounds half-up/);
    assert.match(hit!.reason, /con_billing/);
  } finally { cleanup(); }
});

test("blockingInScope allows a harmless edit of a file the invariant covers", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    seedBlocking(store, charge);
    assert.equal(blockingInScope(store, charge, ["const ok = 1;"]), null);
    assert.equal(blockingInScope(store, charge), null, "no proposed lines, nothing broken");
  } finally { cleanup(); }
});

test("a scope-only signed rule never denies: signedRuleNote says it instead", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    seedBlocking(store, charge, { match: null });
    assert.equal(blockingInScope(store, charge, BREAKING), null);
    const note = signedRuleNote(store, charge);
    assert.match(note, /a rule the user signed/);
    assert.match(note, /"billing rounds half-up" \(con_billing\)/);
    assert.equal(signedRuleNote(store, fileOf("jwtDecode")), "", "silent outside the scope");
    seedBlocking(store, charge);
    assert.equal(signedRuleNote(store, charge), "", "a rule with a content check is gated, not announced");
  } finally { cleanup(); }
});

test("an unsigned blocking rule neither denies nor is announced as signed, at any confidence", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    seedBlocking(store, charge, { provenance: prov(1) });
    assert.equal(blockingInScope(store, charge, BREAKING), null);
    assert.equal(constraintInLines(store, charge, BREAKING), null, "nor for shell writes");
    assert.equal(forbidsCover(store, charge), false);
    seedBlocking(store, charge, { match: null, provenance: prov(1) });
    assert.equal(signedRuleNote(store, charge), "");
  } finally { cleanup(); }
});

test("blockingInScope never denies through blast radius: only the guarded file itself is gated", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge"), jwt = fileOf("jwtDecode");
    // Editing jwt.ts only INDIRECTLY reaches the billing invariant (jwt ← session ← charge).
    for (const over of [{}, { match: null }]) {
      seedBlocking(store, charge, over);
      assert.equal(store.checkConstraints(jwt).length, 0, "no direct hit on jwt");
      assert.ok(store.blastRadiusFiles(jwt).some((b) => b.file === charge), "charge really is in jwt's blast radius");
      assert.equal(blockingInScope(store, jwt, BREAKING), null);
    }
  } finally { cleanup(); }
});

test("blockingInScope returns null when the invariant is neither in scope nor downstream", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    // Constraint on the leaf jwt.ts. Editing charge.ts (the top of the chain) can't
    // affect jwt.ts — blast radius is DEPENDENTS, and nothing imports charge.ts.
    seedBlocking(store, fileOf("jwtDecode"));
    assert.equal(blockingInScope(store, fileOf("charge"), BREAKING), null);
  } finally { cleanup(); }
});

test("deny reason never coaches lowering enforcement (no bypass instructions)", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    seedBlocking(store, charge);
    const deny = blockingInScope(store, charge, BREAKING)!.reason;
    seedBlocking(store, charge, { match: null });
    const note = signedRuleNote(store, charge);
    assert.ok(note);
    for (const reason of [deny, note]) {
      assert.doesNotMatch(reason, /firmness/i, "must not mention the firmness command");
      assert.doesNotMatch(reason, /lower|disable|bypass|--no-/i, "must not tell the agent how to get around the guard");
    }
  } finally { cleanup(); }
});

function seedVeto(store: HunchStore, scopeGlob: string, source = "human_confirmed") {
  store.json.put("decisions", {
    id: "dec_ext", title: "Read-only visualization layer", status: "accepted", context: "",
    decision: "read directly from committed JSON, no backend dependency", consequences: [],
    alternatives_rejected: [],
    rejected_tripwires: [{
      alternative: "extension queries MCP/API server for data",
      scope: [scopeGlob], forbids: { deps: ["axios"], symbols: [], patterns: [] },
      provenance: { source, confidence: 0.9, evidence: [] },
    }],
    related_components: [], related_files: ["src/billing/charge.ts"],
    supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
    valid_from: "2026-01-01T00:00:00Z", valid_to: null, retired: { symbols: [], deps: [] },
    provenance: { source: "human_confirmed", confidence: 1, evidence: [] }, date: "2026-01-01T00:00:00Z",
  } as never);
}

test("vetoInScope denies a live edit that re-introduces a rejected dependency (confirmed tripwire)", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    seedVeto(store, "src/**");
    const hit = vetoInScope(store, fileOf("charge"), ['import axios from "axios";']);
    assert.ok(hit, "confirmed veto denies the edit before staging");
    assert.match(hit!.reason, /This project decided against .*\[dec_ext, confirmed by a person/);
    assert.match(hit!.reason, /extension queries MCP\/API server for data/);
  } finally { cleanup(); }
});

test("vetoInScope returns null for an llm_draft tripwire (advisory only — never blocks live)", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    seedVeto(store, "src/**", "llm_draft");
    assert.equal(vetoInScope(store, fileOf("charge"), ['import axios from "axios";']), null);
  } finally { cleanup(); }
});

test("vetoInScope deny text never coaches lowering enforcement (no supersede/bypass)", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    seedVeto(store, "src/**");
    const reason = vetoInScope(store, fileOf("charge"), ['import axios from "axios";'])!.reason;
    assert.doesNotMatch(reason, /supersede|firmness/i, "must not name the override path to the agent");
    assert.doesNotMatch(reason, /lower|disable|bypass|--no-/i, "must not tell the agent how to get around the guard");
  } finally { cleanup(); }
});

test("vetoInScope returns null when the proposed edit adds nothing forbidden", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    seedVeto(store, "src/**");
    assert.equal(vetoInScope(store, fileOf("charge"), ["const x = 1;"]), null);
    assert.equal(vetoInScope(store, fileOf("charge"), []), null);
  } finally { cleanup(); }
});

test("proposedEditLines extracts text from Edit, Write, and MultiEdit tool inputs", () => {
  assert.deepEqual(proposedEditLines({ new_string: "a\nb" }), ["a", "b"], "Edit");
  assert.deepEqual(proposedEditLines({ content: "x\ny" }), ["x", "y"], "Write");
  assert.deepEqual(
    proposedEditLines({ edits: [{ new_string: "p" }, { new_string: "q\nr" }] }),
    ["p", "q", "r"],
    "MultiEdit flattens every edit's new_string",
  );
  assert.deepEqual(proposedEditLines({}), [], "no edit text → empty");
  assert.deepEqual(proposedEditLines(undefined), [], "missing tool_input → empty");
});

test("vetoInScope denies a MultiEdit whose edits[] re-introduce a rejected dependency", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    seedVeto(store, "src/**");
    const lines = proposedEditLines({ edits: [{ new_string: "const a = 1;" }, { new_string: 'import axios from "axios";' }] });
    const hit = vetoInScope(store, fileOf("charge"), lines);
    assert.ok(hit, "the forbidden import in a later MultiEdit chunk is caught");
    assert.match(hit!.reason, /This project decided against .*\[dec_ext, confirmed by a person/);
  } finally { cleanup(); }
});

const forbidding = (status: "draft" | "active", challenge: unknown, scopeFile: string) => ({
  id: "con_lc", statement: "no moment", scope: [scopeFile], severity: "blocking", status, challenge,
  forbids: { deps: ["moment"], symbols: [], patterns: [] }, rationale: "", provenance: signedBy,
}) as never;

test("lifecycle: a DRAFT blocking rule with a matching forbids never blocks; a challenged ACTIVE one does", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    const lines = [`import moment from "moment";`];
    store.json.put("constraints", forbidding("draft", null, charge));
    store.reindex();
    assert.equal(blockingInScope(store, charge, lines), null, "draft does not block");
    assert.equal(constraintInLines(store, charge, lines), null, "draft does not block shell writes");
    assert.equal(forbidsCover(store, charge), false);
    assert.equal(vetoInScope(store, charge, lines), null);
    store.json.put("constraints", forbidding("active", { reason: "too strict", by_session: null, by_run: null, at: "2026-01-01T00:00:00Z" }, charge));
    store.reindex();
    assert.ok(blockingInScope(store, charge, lines), "challenged active rule still blocks");
    assert.ok(constraintInLines(store, charge, lines), "challenged active rule still blocks shell writes");
  } finally { cleanup(); }
});

test("lifecycle: a draft constraint round-trips through the store", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    store.json.put("constraints", forbidding("draft", null, fileOf("charge")));
    store.reindex();
    const got = store.json.loadAll("constraints").find((c) => c.id === "con_lc")!;
    assert.equal(got.status, "draft");
    assert.equal(got.challenge ?? null, null);
    assert.equal(got.source_session ?? null, null);
  } finally { cleanup(); }
});

test("repeated identical blocks: the streak counts same rule+file and resets on a different one", async () => {
  const { blockKey, nextBlockStreak, repeatedBlockReason, REPEAT_BLOCK_THRESHOLD } = await import("../src/core/hookpolicy.js");
  const hit = (id: string) => ({ reason: `plain ${id}`, event: { kind: "constraint" as const, constraint: id }, detail: { statement: "billing rounds half-up", matched: "the proposed lines (+Math.round)" } });
  const a = blockKey("src/a.ts", hit("con_a"));
  let s = nextBlockStreak(undefined, a);
  assert.equal(s.count, 1);
  s = nextBlockStreak(s, a);
  assert.equal(s.count, 2);
  s = nextBlockStreak(s, a);
  assert.equal(s.count, REPEAT_BLOCK_THRESHOLD);
  assert.equal(nextBlockStreak(s, blockKey("src/b.ts", hit("con_a"))).count, 1, "a different file resets");
  assert.equal(nextBlockStreak(s, blockKey("src/a.ts", hit("con_b"))).count, 1, "a different rule resets");
  const text = repeatedBlockReason("src/a.ts", hit("con_a"), 3);
  assert.match(text, /3rd identical block of an edit to src\/a\.ts by con_a/);
  assert.match(text, /Rule: "billing rounds half-up"/);
  assert.match(text, /What matched: the proposed lines \(\+Math\.round\)/);
  assert.match(text, /change approach/);
  assert.match(text, /ask the user/);
  assert.doesNotMatch(text, /firmness|--no-verify|disable|turn off/i, "never coaches the agent around the gate");
  assert.doesNotMatch(text, /HUNCH_/, "names no environment switch (the hunch_* tools it names only raise the question with a person)");
  assert.match(repeatedBlockReason("src/a.ts", hit("con_a"), 12), /12th identical/);
});

test("blocking hits carry the rule's statement and what matched it", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    seedBlocking(store, charge);
    const direct = blockingInScope(store, charge, BREAKING)!;
    assert.equal(direct.detail?.statement, "billing rounds half-up");
    assert.match(direct.detail!.matched, /the proposed lines \(.*matched: const total = Math\.floor\(amount\);\)/);
  } finally { cleanup(); }
});

test("brokenRuleNote names an unsigned rule the edit breaks, however many rules cover the file", () => {
  const { store, fileOf, cleanup } = indexed();
  try {
    const charge = fileOf("charge");
    for (let i = 0; i < 40; i++) {
      store.json.put("constraints", { id: `con_other${i}`, statement: `other rule ${i}`, scope: [charge], severity: "blocking", rationale: "x", match: `never${i}\\(`, status: "draft", provenance: { source: "agent_recorded", confidence: 0.8, evidence: [] } } as never);
    }
    seedBlocking(store, charge, { status: "draft", provenance: { source: "agent_recorded", confidence: 0.8, evidence: [] } });
    const note = brokenRuleNote(store, charge, BREAKING);
    assert.match(note, /break a recorded rule\. The edit is not refused/);
    assert.match(note, /billing rounds half-up.*con_billing, draft blocking/);
    assert.doesNotMatch(note, /other rule/);
    assert.equal(blockingInScope(store, charge, BREAKING), null, "an unsigned rule still never refuses an edit");
    assert.equal(brokenRuleNote(store, charge, ["const ok = 1;"]), "", "a harmless edit says nothing");
    assert.equal(brokenRuleNote(store, charge, []), "");
    const all = brokenRuleNote(store, charge, Array.from({ length: 8 }, (_, i) => `never${i}();`));
    assert.equal(all.split("\n").length, 7, "five rules, then a count");
    assert.match(all, /and 3 more/);
  } finally { cleanup(); }
});
