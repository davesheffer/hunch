import { test } from "node:test";
import assert from "node:assert/strict";
import { assertDeliveryEnvelope, buildDeliveryEnvelope, contentHash, CLOSING_REMINDER_PREFIX, deliveryDedupeInput } from "../src/core/delivery.js";
import type { AssembledContext } from "../src/store/hunchStore.js";

const provenance = { source: "human_confirmed", confidence: 1, evidence: [] };

function fixtureDecision(
  id: string,
  file: string,
  claim = "keep the current architecture",
  decisionProvenance = provenance,
) {
  return {
    id,
    title: `Decision ${id}`,
    topic: null,
    status: "accepted",
    context: "",
    decision: claim,
    consequences: [],
    alternatives_rejected: [],
    rejected_tripwires: [],
    related_components: [],
    related_files: [file],
    supersedes: null,
    superseded_by: null,
    caused_by_bug: null,
    commit: null,
    valid_to: null,
    retired: { symbols: [], deps: [] },
    provenance: decisionProvenance,
    date: "2026-01-01T00:00:00Z",
  } as const;
}

const modelProvenance = (confidence: number) => ({ source: "llm_draft", confidence, evidence: [] });

function context(overrides: Partial<AssembledContext> = {}): AssembledContext {
  return {
    target: "src/x.ts",
    constraints: [],
    decisions: [],
    bugs: [],
    blast_radius: [],
    components: [],
    findings: [],
    budget_tokens: 1500,
    ...overrides,
  } as AssembledContext;
}

test("delivery envelope: budget receipts only records whose headline was rendered", () => {
  const ctx = context({
    // Includes the one memory-is-data framing line every envelope carries.
    budget_tokens: 135,
    decisions: [
      fixtureDecision("dec_a", "src/x.ts", "A".repeat(180)),
      fixtureDecision("dec_b", "src/x.ts", "B".repeat(180)),
    ] as never,
  });
  const envelope = buildDeliveryEnvelope(ctx, {
    symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }],
    commitReachability: () => "reachable",
  });

  assert.deepEqual(envelope.delivered.map((item) => item.record_id), ["dec_a"]);
  assert.deepEqual(envelope.delivered[0], {
    kind: "decisions",
    record_id: "dec_a",
    rank: 1,
    delivery_reason: "ranked",
    provenance_status: "unverified",
    token_cost: envelope.delivered[0]?.token_cost,
  });
  assert.ok((envelope.delivered[0]?.token_cost ?? 0) > 0);
  assert.ok(envelope.text.includes("dec_a"));
  assert.ok(!envelope.text.includes("dec_b"));
  assert.equal(envelope.omitted.find((item) => item.record_id === "dec_b")?.reason, "budget");
  assert.ok(envelope.used_chars <= ctx.budget_tokens * 4);
});

test("delivery envelope: supplemental grounding shares the hard budget instead of overflowing afterward", () => {
  const ctx = context({ budget_tokens: 105 }); // header incl. the memory-is-data framing line
  const envelope = buildDeliveryEnvelope(ctx, {
    supplements: [
      { id: "retired", kind: "retired-code", text: "Do not reintroduce retiredFunction (dec_retired).", priority: 2 },
      { id: "doc", kind: "doc-grounding", text: "D".repeat(800), priority: 1 },
    ],
  });

  assert.ok(envelope.used_chars <= ctx.budget_tokens * 4);
  assert.ok(envelope.text.includes("retiredFunction"));
  assert.deepEqual(envelope.supplements.map((item) => [item.id, item.delivered, item.reason]), [
    ["retired", true, "supplemental"],
    ["doc", false, "budget"],
  ]);
});

test("delivery envelope: stale anchors and unreachable commits are withheld", () => {
  const missing = fixtureDecision("dec_missing", "src/deleted.ts");
  const unreachable = { ...fixtureDecision("dec_branch", "src/x.ts"), commit: "abcdef1" };
  const envelope = buildDeliveryEnvelope(context({ decisions: [missing, unreachable] as never }), {
    symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }],
    commitReachability: () => "unreachable",
  });

  assert.deepEqual(envelope.delivered, []);
  assert.deepEqual(envelope.omitted.map((item) => [item.record_id, item.reason]), [
    ["dec_branch", "stale-provenance"],
    ["dec_missing", "stale-provenance"],
  ]);
});

test("delivery envelope: abstains from low-authority decisions of another file when given only a file path", () => {
  const weak = fixtureDecision(
    "dec_file_only",
    "src/y.ts",
    "Centralize an adjacent helper used by this file.",
    modelProvenance(0.65),
  );
  const envelope = buildDeliveryEnvelope(context({ decisions: [weak] as never }), {
    symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }, { id: "sym_y", name: "y", file: "src/y.ts" }],
    commitReachability: () => "reachable",
  });

  assert.deepEqual(envelope.delivered, []);
  assert.equal(envelope.omitted[0]?.reason, "insufficient-context");
  assert.deepEqual(envelope.abstention.reasons, {
    "low-confidence": 0,
    "insufficient-context": 1,
    "low-relevance": 0,
  });
  assert.equal(envelope.abstention.active, true);
  assert.match(envelope.abstention.retry_hint ?? "", /concrete symptom/i);
  assert.doesNotMatch(envelope.text, /dec_file_only/);
});

test("delivery envelope: a task-selected low-authority decision is delivered on a file-only target", () => {
  const weak = fixtureDecision(
    "dec_selected",
    "src/x.ts",
    "Centralize an adjacent helper used by this file.",
    modelProvenance(0.65),
  );
  const floor = fixtureDecision("dec_floor", "src/x.ts", "Below the advisory floor.", modelProvenance(0.4));
  const envelope = buildDeliveryEnvelope(context({ decisions: [weak, floor] as never }), {
    symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }],
    commitReachability: () => "reachable",
    taskSelected: new Set(["dec_selected", "dec_floor"]),
  });

  assert.deepEqual(envelope.delivered.map((item) => item.record_id), ["dec_selected"]);
  assert.match(envelope.text, /dec_selected/);
  // Selection answers relevance, never authority: the confidence floor still holds.
  assert.deepEqual(envelope.omitted.map((item) => [item.record_id, item.reason]), [["dec_floor", "low-confidence"]]);
});

test("delivery envelope: a low-authority decision is delivered when task evidence matches", () => {
  const relevant = {
    ...fixtureDecision(
      "dec_empty_union",
      "src/union.ts",
      "Handle empty options during parse so construction does not throw.",
      { ...modelProvenance(0.65), evidence: ["test/union.test.ts: empty-union parse case"] },
    ),
    title: "Empty union options must parse without throwing",
    commit: "abcdef1",
  };
  const ctx = context({
    target: "union parse throws for empty options",
    decisions: [relevant] as never,
  });
  const envelope = buildDeliveryEnvelope(ctx, {
    symbols: [
      { id: "sym_union", name: "union", file: "src/union.ts" },
      { id: "sym_parse", name: "parse", file: "src/union.ts" },
    ],
    commitReachability: () => "reachable",
  });

  assert.deepEqual(envelope.delivered.map((item) => item.record_id), ["dec_empty_union"]);
  assert.equal(envelope.abstention.active, false);
  assert.deepEqual(envelope.hypotheses, [{
    kind: "decision",
    record_id: "dec_empty_union",
    rank: 1,
    why: "Matches task evidence (union, parse, throw, empty, option) and is anchored to src/union.ts.",
    where: ["src/union.ts"],
    historical_pattern: "Commit abcdef1: «Handle empty options during parse so construction does not throw.»",
    verify: "Inspect the recorded change before editing: git show --stat --oneline abcdef1 -- src/union.ts; then git show abcdef1 -- src/union.ts. Compare that diff with the current code, then reproduce: union parse throws for empty options.",
    disprove: "Reject this hypothesis if the reproduction does not execute src/union.ts, or if checking the recorded pattern leaves the observed failure unchanged.",
    obligations: [
      {
        id: "dec_empty_union:inspect:abcdef1",
        origin: "memory",
        category: "evidence",
        phase: "session",
        description: "Inspect recorded commit abcdef1 and compare it with the current code.",
        command_alternatives: [["git", "show", "abcdef1"]],
        expected: { success: true, output_includes: ["abcdef1"] },
      },
      {
        id: "dec_empty_union:proof:test_union.test.ts",
        origin: "memory",
        category: "behavior",
        phase: "after-edit",
        description: "Re-run the recorded proof test/union.test.ts after the latest product edit.",
        command_alternatives: [
          ["vitest", "test/union.test.ts"],
          ["jest", "test/union.test.ts"],
          ["pytest", "test/union.test.ts"],
          ["tsx", "--test", "test/union.test.ts"],
          ["node", "--test", "test/union.test.ts"],
          ["npm", "test", "test/union.test.ts"],
        ],
        expected: { success: true },
      },
    ],
  }]);
  assert.deepEqual(envelope.obligations, envelope.hypotheses[0]?.obligations);
  assert.match(envelope.text, /historical pattern: Commit abcdef1/);
  assert.match(envelope.text, /controller: dec_empty_union:inspect:abcdef1/);
  assert.match(envelope.text, /disprove: Reject this hypothesis/);
  assert.match(envelope.text, /Diagnostic loop: before editing, call hunch_context again/);
});

test("delivery envelope: task retrieval exposes at most two testable decision hypotheses", () => {
  const decisions = ["a", "b", "c"].map((suffix) => ({
    ...fixtureDecision(
      `dec_${suffix}`,
      `src/union-${suffix}.ts`,
      `Handle empty union parse failures with recorded pattern ${suffix}.`,
      provenance,
    ),
    title: `Empty union parse failure ${suffix}`,
  }));
  const envelope = buildDeliveryEnvelope(context({
    target: "empty union parse throws",
    decisions: decisions as never,
  }), { commitReachability: () => "reachable" });

  assert.deepEqual(envelope.delivered.map((item) => item.record_id), ["dec_a", "dec_b"]);
  assert.deepEqual(envelope.hypotheses.map((item) => [item.record_id, item.rank]), [["dec_a", 1], ["dec_b", 2]]);
  assert.deepEqual(
    envelope.omitted.filter((item) => item.reason === "actionability-cap").map((item) => item.record_id),
    ["dec_c"],
  );
  assert.equal(envelope.abstention.active, false, "bounded actionability is not misreported as unsafe retrieval");
  assert.doesNotMatch(envelope.text, /dec_c/);
  assert.match(envelope.text, /additional decision hypothesis/);
});

test("delivery envelope: rare task evidence outranks generic lexical overlap", () => {
  const generic = (id: string) => ({
    ...fixtureDecision(id, `src/${id}.ts`, "Parse property values through the normal path.", provenance),
    title: "Parse property values safely",
    consequences: ["An unrelated tuple default test was replaced."],
  });
  const specific = {
    ...fixtureDecision(
      "dec_z_specific",
      "src/tuple.ts",
      "Preserve optional tuple defaults when input elements are absent.",
      provenance,
    ),
    title: "Tuple defaults remain optional",
  };
  const envelope = buildDeliveryEnvelope(context({
    target: "tuple default values optional properties parse",
    decisions: [generic("dec_a_generic"), generic("dec_b_generic"), specific] as never,
  }), { commitReachability: () => "reachable" });

  assert.equal(envelope.hypotheses[0]?.record_id, "dec_z_specific");
  assert.deepEqual(envelope.hypotheses[0]?.why, "Matches task evidence (tuple, default, optional) and is anchored to src/tuple.ts.");
  assert.doesNotMatch(envelope.hypotheses[1]?.why ?? "", /tuple|default/, "consequence prose is not ranking evidence");
});

test("delivery envelope: entity overlap alone does not pass relevance abstention", () => {
  const adjacent = {
    ...fixtureDecision(
      "dec_xor_shape",
      "src/union.ts",
      "Implement xor as a union subclass for mutual exclusivity.",
      modelProvenance(0.65),
    ),
    title: "Use a union subclass for xor",
  };
  const ctx = context({
    target: "z.union throws internal error on parse, empty union xor never type",
    decisions: [adjacent] as never,
  });
  const envelope = buildDeliveryEnvelope(ctx, {
    symbols: [
      { id: "sym_union", name: "union", file: "src/union.ts" },
      { id: "sym_xor", name: "xor", file: "src/union.ts" },
      { id: "sym_parse", name: "parse", file: "src/union.ts" },
      { id: "sym_type", name: "type", file: "src/types.ts" },
      { id: "sym_error", name: "error", file: "src/errors.ts" },
    ],
    supplements: [{ id: "sym_bench_union", kind: "search-symbols", text: "union method in a benchmark" }],
    commitReachability: () => "reachable",
  });

  assert.deepEqual(envelope.delivered, []);
  assert.equal(envelope.omitted[0]?.reason, "low-relevance");
  assert.deepEqual(envelope.supplements.map((item) => [item.delivered, item.reason]), [[false, "abstained"]]);
  assert.doesNotMatch(envelope.text, /dec_xor_shape|sym_bench_union/);
});

test("delivery envelope: confidence floor wins even when lexical relevance is strong", () => {
  const draft = {
    ...fixtureDecision(
      "dec_guess",
      "src/union.ts",
      "Empty union parse should reject input without throwing.",
      modelProvenance(0.4),
    ),
    title: "Fix empty union parse throwing",
  };
  const envelope = buildDeliveryEnvelope(context({
    target: "empty union parse throws",
    decisions: [draft] as never,
  }), { commitReachability: () => "reachable" });

  assert.deepEqual(envelope.delivered, []);
  assert.equal(envelope.omitted[0]?.reason, "low-confidence");
  assert.equal(envelope.abstention.reasons["low-confidence"], 1);
});

test("delivery envelope: active blocking invariants are never silently dropped", () => {
  const constraint = {
    id: "con_block",
    type: "correctness",
    statement: "Never drop this invariant even when the caller requests an impossible budget.",
    scope: ["src/x.ts"],
    severity: "blocking",
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: "",
    source_decision: null,
    violations: [],
    status: "active",
    valid_to: null,
    provenance,
  } as const;
  const envelope = buildDeliveryEnvelope(context({ constraints: [constraint] as never, budget_tokens: 5 }), {
    symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }],
  });

  assert.deepEqual(envelope.delivered.map((item) => item.record_id), ["con_block"]);
  assert.equal(envelope.delivered[0]?.delivery_reason, "blocking-reserved");
  assert.ok(envelope.text.includes("con_block"));
  assert.equal(envelope.blocking_overflow, true, "impossible budgets are explicit instead of losing a blocker");
  assert.equal(envelope.abstention.active, false);
});

test("delivery profiles reorder only non-blocking evidence and are receipt-bound", () => {
  const blocker = {
    id: "con_universal",
    type: "architecture",
    statement: "The universal invariant must remain first for every delivery role.",
    scope: ["src/x.ts"],
    severity: "blocking",
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: "Role-specific presentation cannot change authority.",
    source_decision: null,
    violations: [],
    status: "active",
    valid_to: null,
    provenance,
  } as const;
  const bug = {
    id: "bug_regression",
    title: "A prior regression",
    symptom: "review failure",
    root_cause: "missing boundary check",
    severity: "high",
    status: "open",
    affected_files: ["src/x.ts"],
    affected_symbols: [],
    lineage: {},
    provenance,
  } as const;
  const finding = {
    id: "fnd_gap",
    title: "Known verification gap",
    observation: "The boundary has not been exercised under failure.",
    evidence: ["test:x"],
    method: "run the failure fixture",
    severity: "high",
    triage: "open",
    affected_files: ["src/x.ts"],
    affected_symbols: [],
    violates_constraint: null,
    spawned_decision: null,
    observed_at: "2026-01-01T00:00:00Z",
    resolved_commit: null,
    provenance,
  } as const;
  const ctx = context({
    constraints: [blocker] as never,
    decisions: [fixtureDecision("dec_design", "src/x.ts")] as never,
    bugs: [bug] as never,
    findings: [finding] as never,
  });

  const builder = buildDeliveryEnvelope(ctx, { profile: "builder" });
  const reviewer = buildDeliveryEnvelope(ctx, { profile: "reviewer" });
  const architect = buildDeliveryEnvelope(ctx, { profile: "architect" });

  assert.deepEqual(builder.delivered.map((item) => item.record_id), ["con_universal", "dec_design", "bug_regression", "fnd_gap"]);
  assert.deepEqual(reviewer.delivered.map((item) => item.record_id), ["con_universal", "bug_regression", "fnd_gap", "dec_design"]);
  assert.deepEqual(architect.delivered.map((item) => item.record_id), ["con_universal", "dec_design", "bug_regression", "fnd_gap"]);
  assert.ok([builder, reviewer, architect].every((envelope) => envelope.delivered[0]?.delivery_reason === "blocking-reserved"));
  assert.equal(reviewer.ranking_policy, "hunch.delivery-profile/1");
  assert.notEqual(builder.receipt_id, reviewer.receipt_id, "the selected role is sealed into the receipt");
  assert.match(reviewer.text, /Reviewer-ranked memory/);
});

test("delivery profiles expose an honest eight-headline non-blocking cap", () => {
  const bugs = Array.from({ length: 10 }, (_, index) => ({
    id: `bug_${String(index).padStart(2, "0")}`,
    title: `Review risk ${index}`,
    symptom: "risk",
    root_cause: "fixture",
    severity: "medium",
    status: "open",
    affected_files: ["src/x.ts"],
    affected_symbols: [],
    lineage: {},
    provenance,
  }));
  const envelope = buildDeliveryEnvelope(context({ bugs: bugs as never, budget_tokens: 10_000 }), {
    profile: "reviewer",
  });

  assert.equal(envelope.delivered.length, 8);
  assert.equal(envelope.omitted.filter((item) => item.reason === "profile-cap").length, 2);
  assert.match(envelope.text, /2 non-blocking record\(s\) withheld by the reviewer profile cap/);
});

function scopedConstraint(id: string, scope: string[]) {
  return {
    id,
    type: "architecture",
    statement: `Constraint ${id} applies here.`,
    scope,
    severity: "warning",
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: "",
    source_decision: null,
    violations: [],
    status: "active",
    valid_to: null,
    provenance,
  } as const;
}

function deliveredOrder(target: string, scopes: Record<string, string[]>): string[] {
  const constraints = Object.entries(scopes).map(([id, scope]) => scopedConstraint(id, scope));
  const envelope = buildDeliveryEnvelope(context({ target, constraints: constraints as never, budget_tokens: 10_000 }), {
    symbols: [{ id: "sym_b", name: "b", file: "src/a/b.ts" }],
  });
  return envelope.delivered.map((item) => item.record_id);
}

test("delivery ranks a constraint naming the target file above broad-glob constraints", () => {
  // Broad listed first so insertion order cannot explain the result.
  assert.deepEqual(
    deliveredOrder("src/a/b.ts", { con_broad: ["src/**"], con_direct: ["src/a/b.ts"] }).slice(0, 2),
    ["con_direct", "con_broad"],
  );
});

test("delivery gives no direct-hit bonus to a same-basename scope naming a different file", () => {
  // Ties break by id, so con_z could only lead con_a by earning the bonus.
  assert.deepEqual(
    deliveredOrder("src/x/README.md", { con_z: ["README.md", "src/**"], con_a: ["src/**"] }).slice(0, 2),
    ["con_a", "con_z"],
    "root README.md scope must not boost src/x/README.md",
  );
  assert.deepEqual(
    deliveredOrder("src/x/index.ts", { con_z_true: ["src/x/index.ts", "src/**"], con_a_collide: ["index.ts", "src/**"] }).slice(0, 2),
    ["con_z_true", "con_a_collide"],
    "the exact file scope outranks a basename collision",
  );
  assert.deepEqual(
    deliveredOrder("src/a/b.ts", { con_z: ["a/b.ts", "src/**"], con_a: ["src/**"] }).slice(0, 2),
    ["con_a", "con_z"],
    "a suffix of the target path is not an exact hit",
  );
});

test("delivery gives no direct-hit bonus to wildcard, directory, or phrase targets", () => {
  for (const target of ["src/a/*.ts", "src/a/"]) {
    assert.deepEqual(
      deliveredOrder(target, { con_z: [target, "src/**"], con_a: ["src/**"] }).slice(0, 2),
      ["con_a", "con_z"],
      `target ${target} must not earn the bonus`,
    );
  }
  assert.deepEqual(
    deliveredOrder("fix the crash in src/a/b.ts", { con_z: ["b.ts", "src/**"], con_a: ["src/**"] }).slice(0, 2),
    ["con_a", "con_z"],
    "a task phrase is not a path",
  );
});

test("delivery orders blocking constraints by direct hit before id", () => {
  const constraints = [
    { ...scopedConstraint("con_a_block_broad", ["src/**"]), severity: "blocking" },
    { ...scopedConstraint("con_z_block_direct", ["src/a/b.ts"]), severity: "blocking" },
  ];
  const envelope = buildDeliveryEnvelope(context({ target: "src/a/b.ts", constraints: constraints as never, budget_tokens: 10_000 }), {
    symbols: [{ id: "sym_b", name: "b", file: "src/a/b.ts" }],
  });
  assert.deepEqual(envelope.delivered.map((item) => item.record_id).slice(0, 2), ["con_z_block_direct", "con_a_block_broad"]);
});

// "Lost in the middle": the top record leads the payload and is re-stated in one
// closing line once the payload holds three or more items.
function reminderBug(id: string, severity = "medium") {
  return {
    id,
    title: `Bug title ${id}`,
    symptom: "risk",
    root_cause: `root cause body for ${id} that the reminder must not duplicate`,
    severity,
    status: "open",
    affected_files: ["src/x.ts"],
    affected_symbols: [],
    lineage: {},
    provenance,
  };
}

test("closing reminder: blocking constraint leads and is re-stated once as the last line when ≥3 items", () => {
  const blocker = {
    ...scopedConstraint("con_top", ["src/x.ts"]),
    severity: "blocking",
    statement: "The top invariant must sit at both ends of the payload.",
  };
  const envelope = buildDeliveryEnvelope(context({
    constraints: [blocker] as never,
    bugs: [reminderBug("bug_a", "critical"), reminderBug("bug_b")] as never,
    budget_tokens: 10_000,
  }), { symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }] });

  assert.deepEqual(envelope.delivered.map((item) => item.record_id), ["con_top", "bug_a", "bug_b"]);
  const lines = envelope.text.trimEnd().split("\n");
  const firstItem = lines.find((line) => line.startsWith("- "));
  assert.ok(firstItem?.startsWith("- con_top |"), "the blocking constraint is the first item");
  assert.equal(lines.at(-1), `${CLOSING_REMINDER_PREFIX}con_top — «The top invariant must sit at both ends of the payload.»`);
  assert.equal(lines.filter((line) => line.startsWith(CLOSING_REMINDER_PREFIX)).length, 1);
});

test("closing reminder: names the highest-ranked record's one-line statement, not its body", () => {
  const envelope = buildDeliveryEnvelope(context({
    bugs: [reminderBug("bug_low", "low"), reminderBug("bug_crit", "critical"), reminderBug("bug_mid")] as never,
    budget_tokens: 10_000,
  }));
  assert.equal(envelope.delivered[0]?.record_id, "bug_crit");
  const last = envelope.text.trimEnd().split("\n").at(-1) ?? "";
  assert.equal(last, `${CLOSING_REMINDER_PREFIX}bug_crit — «Bug title bug_crit»`);
  assert.ok(!last.includes("root cause body"), "the reminder is not a duplicate of the record body");
});

test("closing reminder: absent when the payload has fewer than three items", () => {
  for (const bugs of [[reminderBug("bug_a")], [reminderBug("bug_a"), reminderBug("bug_b")]]) {
    const envelope = buildDeliveryEnvelope(context({ bugs: bugs as never, budget_tokens: 10_000 }));
    assert.equal(envelope.delivered.length, bugs.length);
    assert.ok(!envelope.text.includes(CLOSING_REMINDER_PREFIX), `${bugs.length} item(s): no reminder`);
  }
});

test("closing reminder: is order-derived, so it never enters the dedupe identity", () => {
  const envelope = buildDeliveryEnvelope(context({
    bugs: [reminderBug("bug_a"), reminderBug("bug_b"), reminderBug("bug_c")] as never,
    budget_tokens: 10_000,
  }));
  assert.ok(envelope.text.includes(CLOSING_REMINDER_PREFIX));
  assert.ok(!deliveryDedupeInput(envelope).includes(CLOSING_REMINDER_PREFIX));
});

test("closing reminder: the item cap still holds and the reminder stays inside the hard budget", () => {
  const bugs = Array.from({ length: 20 }, (_, index) => reminderBug(`bug_${String(index).padStart(2, "0")}`));
  const envelope = buildDeliveryEnvelope(context({ bugs: bugs as never, budget_tokens: 10_000 }));
  assert.equal(envelope.delivered.length, 8, "non-blocking records stay capped at eight");
  assert.equal(envelope.omitted.filter((item) => item.reason === "profile-cap").length, 12);
  assert.ok(envelope.text.trimEnd().split("\n").at(-1)?.startsWith(`${CLOSING_REMINDER_PREFIX}bug_00 — `));

  const tight = buildDeliveryEnvelope(context({ bugs: bugs.slice(0, 3) as never, budget_tokens: 140 }));
  assert.ok(tight.accounted_chars <= 140 * 4, "the reminder only spends leftover budget");
  assert.equal(tight.blocking_overflow, false);
});

test("two live decisions on one topic: neither is listed as accepted, and the reminder asks instead of stating one", () => {
  const pair = ["dec_a", "dec_b"].map((id) => ({ ...fixtureDecision(id, "src/x.ts"), topic: "auth.ttl", title: `Token TTL is ${id}` }));
  const other = fixtureDecision("dec_c", "src/x.ts", "settled", { ...provenance, confidence: 0.6 });
  const { text } = buildDeliveryEnvelope(context({ decisions: [...pair, other] as never }), { decisionCorpus: [...pair, other] as never, commitReachability: () => "reachable" });
  assert.match(text, /dec_a \| decision\/UNRESOLVED/);
  assert.match(text, /dec_b \| decision\/UNRESOLVED/);
  assert.match(text, /dec_c \| decision\/accepted/);
  const last = text.trimEnd().split("\n").find((l) => l.startsWith(CLOSING_REMINDER_PREFIX))!;
  assert.match(last, /auth\.ttl.*ask the human/);
  assert.doesNotMatch(last, /Token TTL is/);
});

const rule = (id: string, scope: string[], severity = "warning") => ({ id, type: "correctness", statement: `Rule ${id}`, scope, severity, enforcement: "advisory_v1", rationale: "", status: "active", valid_to: null, provenance }) as never;

test("the first file of a new folder gets the rules made for that folder", () => {
  for (const [target, scope] of [["migrations/004.sql", "migrations/**"], ["db/new/a.sql", "**/*.sql"], ["src/new/a.ts", "src/new"]] as const) {
    const ask = (creating: boolean) => buildDeliveryEnvelope(context({ target, constraints: [rule("con_folder", [scope])] }), { root: "/nowhere", symbols: [], creating }).delivered.map((d) => d.record_id);
    assert.deepEqual(ask(true), ["con_folder"], target);
    assert.deepEqual(ask(false), [], "a folder that is gone is still out of date");
  }
});

test("what is recorded for exactly this file keeps its place before rules for every file, and a cut list says so", () => {
  const bug = { id: "bug_own", title: "Total was off by a cent", symptom: "", root_cause: "rounded per item", severity: "medium", status: "fixed", affected_files: ["src/x.ts"], affected_symbols: [], provenance } as never;
  const general = (n: number, severity?: string) => Array.from({ length: n }, (_, i) => rule(`con_all${String(i).padStart(3, "0")}`, ["**"], severity));
  const opts = { symbols: [{ id: "sym_x", name: "x", file: "src/x.ts" }], brief: true };
  const eight = buildDeliveryEnvelope(context({ constraints: general(9) as never, bugs: [bug] }), opts);
  assert.equal(eight.delivered.length, 8);
  assert.ok(eight.delivered.some((d) => d.record_id === "bug_own"));
  assert.match(eight.text, /2 more record\(s\) on this file not shown here/);
  const folder = buildDeliveryEnvelope(context({ constraints: Array.from({ length: 8 }, (_, i) => rule(`con_src${i}`, ["src/**"])), bugs: [bug] }), opts);
  assert.ok(!folder.delivered.some((d) => d.record_id === "bug_own"), "a rule for this folder isn't pushed out");
  const full = buildDeliveryEnvelope(context({ budget_tokens: 400, constraints: [...general(60, "blocking"), rule("con_warn", ["**"])] as never }), opts);
  assert.equal(full.blocking_overflow, true);
  assert.match(full.text, /… 1 more record\(s\) not shown: hunch_why\("src\/x\.ts"\) lists them/);
});

const warning = (id: string, scope: string[], confidence = 1) => ({
  id, type: "architecture", statement: `Constraint ${id} applies here.`, scope, severity: "warning", enforcement: "advisory_v1",
  match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_to: null,
  provenance: { source: "human_confirmed", confidence, evidence: [] },
});

test("architect: a rule for exactly this file goes first among the rules of its severity, and every other kind keeps its place", () => {
  const order = (scope: string[], confidence: number, others: unknown[]) => buildDeliveryEnvelope(context({
    target: "src/a/b.ts",
    constraints: [warning("con_z", scope, confidence), ...others] as never,
    decisions: [fixtureDecision("dec_kept", "src/a/b.ts", "Keep the seam.", provenance)] as never,
    findings: [{ id: "fnd_kept", title: "A finding", observation: "Seen.", severity: "low", triage: "open", affected_files: ["src/a/b.ts"], affected_symbols: [], evidence: [], provenance } as never],
  }), { profile: "architect", commitReachability: () => "reachable" }).delivered.map((item) => `${item.kind}:${item.record_id}`);
  const kinds = (ids: string[]) => ids.map((id) => id.split(":")[0]);
  const rules = (ids: string[]) => ids.filter((id) => id.startsWith("constraints:"));
  for (const confidence of [1, 0.9]) {
    const direct = order(["src/a/b.ts"], confidence, [warning("con_a", ["src/**"], confidence === 1 ? 1 : 0.95)]);
    const miss = order(["src/other.ts"], confidence, [warning("con_a", ["src/**"], confidence === 1 ? 1 : 0.95)]);
    assert.deepEqual(new Set(kinds(direct)), new Set(["constraints", "decisions", "findings"]));
    assert.deepEqual(kinds(direct), kinds(miss));
    assert.deepEqual(rules(direct), ["constraints:con_z", "constraints:con_a"]);
    assert.deepEqual(rules(miss), ["constraints:con_a", "constraints:con_z"]);
  }
  assert.deepEqual(order(["src/a/b.ts"], 1, []), order(["src/other.ts"], 1, []), "a single rule moves nothing");
});

test("a stored delivery is accepted with ranking policy /1 and /2, and refused with an unknown one or changed content", () => {
  const envelope = buildDeliveryEnvelope(context({ target: "src/a/b.ts", constraints: [warning("con_a", ["src/**"])] as never }));
  assert.equal(envelope.ranking_policy, "hunch.delivery-profile/1", "Hunch still stamps /1");
  const reseal = (policy: string) => {
    const { receipt_id: _id, ...unsigned } = { ...envelope, ranking_policy: policy as never };
    return { ...unsigned, receipt_id: `hdr_${contentHash(unsigned).slice("sha256:".length, "sha256:".length + 24)}` };
  };
  for (const policy of ["hunch.delivery-profile/1", "hunch.delivery-profile/2"]) assert.doesNotThrow(() => assertDeliveryEnvelope(reseal(policy)), policy);
  assert.throws(() => assertDeliveryEnvelope(reseal("hunch.delivery-profile/9")), /profile policy is unsupported/);
  assert.throws(() => assertDeliveryEnvelope({ ...envelope, delivered: [] }), /receipt does not match its content/);
});
