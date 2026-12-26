import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import {
  armExecutionObligations,
  beforeEditProbeVerdict,
  classifyDomains,
  compileExecutableProbes,
  emptyState,
  environmentExecutableProbes,
  environmentExecutionObligations,
  executionObligationBrief,
  isProductPath,
  loadPipelineState,
  onBackgroundResult, onCommand,
  NODE_CHECK,
  TASK_VERIFY_LAUNCHER,
  onEdit,
  onPrompt,
  onSkill,
  normalizeExecutableProbes,
  pendingExecutionObligations,
  proofCheckpoint,
  savePipelineState,
  stopVerdict,
  type ExecutionObligation,
  unverifiedNag,
  afterCommit,
} from "../src/core/pipeline.js";

const controllerPlan = [
  {
    id: "episode:inspect:abcdef1",
    origin: "episode" as const,
    category: "evidence" as const,
    phase: "session" as const,
    description: "Inspect the proven historical change.",
    command_alternatives: [["git", "show", "abcdef1"]],
    expected: { success: true, output_includes: ["abcdef1"] },
  },
  {
    id: "episode:runtime:preprocess",
    origin: "episode" as const,
    category: "behavior" as const,
    phase: "after-edit" as const,
    description: "Exercise preprocess behavior after the latest edit.",
    command_alternatives: [["vitest", "preprocess.test.ts"]],
    expected: { success: true, output_includes: ["passed"], output_excludes: ["failed"] },
  },
];

const executableProbePlan = [{
  id: "episode:probe:optional-preprocess",
  origin: "episode" as const,
  category: "behavior" as const,
  claim: "An inner optional schema must make an absent object property acceptable through preprocess.",
  falsifier: "Reject the fix if the outer form passes but the inner optional form still fails.",
  command: "npx tsx --conditions @zod/source -e 'run HUNCH_PROBE optional-preprocess'",
  command_alternatives: [["tsx", "HUNCH_PROBE", "optional-preprocess"]],
  expected_before: { success: false, output_includes: ["inner=false"] },
  expected_after: { success: true, output_includes: ["inner=true"], output_excludes: ["inner=false"] },
}];

test("isProductPath: docs, .claude and .hunch are not gated", () => {
  assert.equal(isProductPath("README.md"), false);
  assert.equal(isProductPath("docs/notes.mdx"), false);
  assert.equal(isProductPath(".claude/skills/x/SKILL.md"), false);
  assert.equal(isProductPath(".hunch/decisions/d.json"), false);
  assert.equal(isProductPath("src/core/pipeline.ts"), true);
  assert.equal(isProductPath("packages\\zod\\src\\v4\\core\\util.ts"), true);
});

test("classifyDomains: paths activate the right profiles", () => {
  assert.ok(classifyDomains("src/store/db.ts").includes("backend"));
  assert.ok(classifyDomains("site/components/Nav.tsx").includes("frontend"));
  assert.ok(classifyDomains("test/check.test.ts").includes("tests"));
  assert.ok(classifyDomains(".github/workflows/ci.yml").includes("infra"));
});

test("edit marks unverified; matching command after edit re-verifies", () => {
  let st = onEdit(emptyState(), "src/core/topics.ts");
  assert.equal(st.verifyAfterEdit, false);
  assert.deepEqual(st.editedFiles, ["src/core/topics.ts"]);
  st = onCommand(st, "npx tsx --test test/topics.test.ts");
  assert.equal(st.verifyAfterEdit, true);
});

test("verify-shaped command BEFORE any edit does not pre-satisfy the gate", () => {
  let st = onCommand(emptyState(), "npm test");
  st = onEdit(st, "src/core/topics.ts");
  assert.equal(st.verifyAfterEdit, false);
});

test("non-verify command does not satisfy the gate", () => {
  let st = onEdit(emptyState(), "src/core/topics.ts");
  st = onCommand(st, "git status");
  assert.equal(st.verifyAfterEdit, false);
});

test("bespoke node -e / node --test checks count as verification", () => {
  let st = onEdit(emptyState(), "src/core/topics.ts");
  st = onCommand(st, 'node -e "assert(require(\'./x\'))"');
  assert.equal(st.verifyAfterEdit, true);
  let st2 = onEdit(emptyState(), "src/core/topics.ts");
  st2 = onCommand(st2, "node --test test/");
  assert.equal(st2.verifyAfterEdit, true);
});

test("node check with flags before -e/--test counts (#679)", () => {
  const ok = { status: "success" as const, output: "" };
  const edited = () => onEdit(onEdit(emptyState(), "src/core/a.ts"), "src/core/c.ts");
  for (const cmd of [
    `node --experimental-strip-types -e "import('./x.mjs')"`,
    "node --import tsx --test x.test.mjs",
    "node --import=tsx --no-warnings --test x.test.mjs",
  ]) {
    assert.equal(onCommand(edited(), cmd, ok).verifyAfterEdit, true, cmd);
  }
  assert.equal(onCommand(edited(), "node --no-warnings script.js", ok).verifyAfterEdit, false);
  assert.equal(onCommand(edited(), "node script.js", ok).verifyAfterEdit, false);
});

test("task verify launcher runs count unless they failed (#679)", () => {
  const ok = { status: "success" as const, output: "" };
  const edited = () => onEdit(onEdit(emptyState(), "src/core/a.ts"), "src/core/c.ts");
  for (const cmd of [
    "node '/r/dist/cli/index.js' task verify htask_abc123 -- ls",
    "hunch task verify htask_abc123 --timeout 60 -- ls",
    "hunch task verify htask_abc123 --timeout=60 -- ls",
    "hunch task verify htask_abc123 --label x --json -- ls",
    "hunch task verify --timeout 60 htask_abc123 -- ls",
    "npx --no-install hunch task verify htask_abc123 -- ls",
  ]) {
    assert.equal(onCommand(edited(), cmd, ok).verifyAfterEdit, true, cmd);
  }
  assert.equal(onCommand(edited(), "hunch task verify htask_abc123 -- ls", { status: "failure", output: "" }).verifyAfterEdit, false);
  assert.equal(onCommand(edited(), "hunch task verify htask_abc123 ls", ok).verifyAfterEdit, false);
});

test("check-shape patterns stay linear on long flag runs (#679)", () => {
  const timed = (re: RegExp, text: string) => { const t = performance.now(); const hit = re.test(text); return { hit, ms: performance.now() - t }; };
  const miss = "node " + "--x ".repeat(40) + "y";
  for (const re of [NODE_CHECK]) {
    const r = timed(re, miss);
    assert.equal(r.hit, false);
    assert.ok(r.ms < 50, `${r.ms}ms`);
    assert.equal(re.test("node " + "--x ".repeat(40) + "-e 1"), true);
  }
  const launcher = "hunch task verify " + "--x ".repeat(40) + "id";
  const r = timed(TASK_VERIFY_LAUNCHER, launcher);
  assert.equal(r.hit, false);
  assert.ok(r.ms < 50, `${r.ms}ms`);
});

test("failing check blocks; a passing flagged node check naming no edited file clears the next Stop (#679)", () => {
  let st = onEdit(emptyState(), "src/core/a.ts");
  st = onCommand(st, "hunch task verify htask_abc123 -- npx --no-install tsc", { status: "failure", output: "" });
  // Not adopting the blocked state: its spent budget would let the next Stop pass by itself.
  assert.ok(stopVerdict(st, "firm").block);
  st = onCommand(st, `node --experimental-strip-types -e "import('./x.mjs')"`, { status: "success", output: "" });
  assert.equal(stopVerdict(st, "firm").block, false);
});

test("a command naming an edited file counts as verification", () => {
  let st = onEdit(emptyState(), "site/changelog.html");
  st = onCommand(st, "htmlhint site/changelog.html");
  assert.equal(st.verifyAfterEdit, true);
  // ...but a command naming an unrelated file does not
  let st2 = onEdit(emptyState(), "site/changelog.html");
  st2 = onCommand(st2, "cat README.md");
  assert.equal(st2.verifyAfterEdit, false);
});

test("doc-only edits never arm the gate", () => {
  const st = onEdit(emptyState(), "README.md");
  assert.equal(st.verifyAfterEdit, true);
  assert.equal(st.editedFiles.length, 0);
});

test("review-class skill satisfies the gate", () => {
  let st = onEdit(emptyState(), "src/core/topics.ts");
  st = onSkill(st, "code-review");
  assert.equal(st.verifyAfterEdit, true);
});

test("specific controller obligations require their own evidence and after-edit proofs reset", () => {
  let st = armExecutionObligations(emptyState(), controllerPlan);
  assert.equal(pendingExecutionObligations(st).length, 2);
  assert.match(executionObligationBrief(st), /git \+ show \+ abcdef1/);
  assert.match(unverifiedNag(st), /completion evidence is still incomplete/i);
  assert.doesNotMatch(unverifiedNag(st), /earlier product edits/i);

  st = onCommand(st, "git show --stat abcdef1");
  assert.equal(pendingExecutionObligations(st).length, 2, "a matching command without an observed result is not proof");
  st = onCommand(st, "git show --stat abcdef1", { status: "success", output: "commit abcdef1" });
  assert.deepEqual(pendingExecutionObligations(st).map((item) => item.id), ["episode:runtime:preprocess"]);
  st = onEdit(st, "src/core/schemas.ts");
  st = onCommand(st, "npm test");
  assert.equal(st.verifyAfterEdit, true, "generic verification remains independently credited");
  assert.ok(stopVerdict(st, "firm").block, "generic verification cannot discharge a specific behavior obligation");

  st = onCommand(st, "npx vitest run src/preprocess.test.ts", { status: "failure", output: "1 failed" });
  assert.equal(pendingExecutionObligations(st).length, 1, "a failed matching test remains pending");
  assert.equal(st.obligations[1]?.last_attempt?.outcome, "failure");
  st = onCommand(st, "npx vitest run src/preprocess.test.ts", { status: "success", output: "no matching tests" });
  assert.equal(pendingExecutionObligations(st).length, 1, "success without the required output marker is not proof");
  assert.deepEqual(st.obligations[1]?.last_attempt?.missing_output, ["passed"]);
  st = onCommand(st, "npx vitest run src/preprocess.test.ts", { status: "success", output: "Test Files 1 passed" });
  assert.equal(pendingExecutionObligations(st).length, 0);
  assert.equal(stopVerdict(st, "firm").block, false);

  st = onEdit(st, "src/core/schemas.ts");
  assert.deepEqual(pendingExecutionObligations(st).map((item) => item.id), ["episode:runtime:preprocess"],
    "a later product edit invalidates only after-edit proof");
});

test("executable probes compile into strict before-edit and after-edit result receipts", () => {
  assert.deepEqual(normalizeExecutableProbes(executableProbePlan), executableProbePlan);
  const compiled = compileExecutableProbes(executableProbePlan);
  assert.deepEqual(compiled.map((item) => item.phase), ["before-edit", "after-edit"]);
  assert.deepEqual(compiled.map((item) => item.probe?.stage), ["baseline", "validation"]);

  let st = armExecutionObligations(emptyState(), compiled);
  const brief = executionObligationBrief(st);
  assert.match(brief, /BASELINE/);
  assert.match(brief, /run exactly before any product edit/i);
  assert.match(brief, /Reject the fix if the outer form passes/i);

  const command = executableProbePlan[0]!.command;
  st = onCommand(st, command, { status: "failure", output: "HUNCH_PROBE optional-preprocess inner=false" });
  assert.deepEqual(pendingExecutionObligations(st).map((item) => item.id), ["episode:probe:optional-preprocess:validation"]);
  st = onCommand(st, command, { status: "success", output: "runner infrastructure error" });
  assert.deepEqual(pendingExecutionObligations(st).map((item) => item.id), ["episode:probe:optional-preprocess:validation"],
    "a later runner mismatch must not erase an already observed baseline");
  st = onEdit(st, "src/core/schemas.ts");
  st = onCommand(st, command, { status: "success", output: "HUNCH_PROBE optional-preprocess inner=true" });
  assert.equal(pendingExecutionObligations(st).length, 0);
});

test("a skipped probe baseline cannot be retroactively satisfied after implementation starts", () => {
  const compiled = compileExecutableProbes(executableProbePlan);
  let st = armExecutionObligations(emptyState(), compiled);
  st = onEdit(st, "src/core/schemas.ts");
  st = onCommand(st, executableProbePlan[0]!.command, {
    status: "success",
    output: "HUNCH_PROBE optional-preprocess inner=true",
  });
  assert.deepEqual(pendingExecutionObligations(st).map((item) => item.id), ["episode:probe:optional-preprocess:baseline"]);
  assert.equal(st.obligations[0]?.last_attempt, undefined, "the post-edit result must not be relabeled as a baseline receipt");
});

test("the pre-edit probe gate is bounded and releases immediately after a real baseline receipt", () => {
  const compiled = compileExecutableProbes(executableProbePlan);
  let st = armExecutionObligations(emptyState(), compiled);
  let verdict = beforeEditProbeVerdict(st);
  assert.equal(verdict.block, true);
  assert.match(verdict.reason ?? "", /run exactly/i);
  st = verdict.state;
  assert.equal(beforeEditProbeVerdict(st).block, false, "the second denial in one prompt must fail open");

  st = onPrompt(st);
  assert.equal(beforeEditProbeVerdict(st).block, true, "a new prompt gets a fresh bounded correction budget");
  st = onCommand(st, executableProbePlan[0]!.command, {
    status: "failure",
    output: "HUNCH_PROBE optional-preprocess inner=false",
  });
  assert.equal(beforeEditProbeVerdict(st).block, false, "a valid red receipt releases the edit gate");
});

test("a host without command outcomes keeps the pre-edit gate advisory; hosts with outcomes are unchanged (#484)", () => {
  let st = armExecutionObligations(emptyState(), compileExecutableProbes(executableProbePlan));
  // Windsurf's post_run_command carries no exit status: the probe ran, but its result is unknown.
  st = onCommand(st, executableProbePlan[0]!.command, { status: "unknown", output: "" });
  assert.ok(st.obligations.some((item) => item.phase === "before-edit" && item.status === "pending"), "an unknown result is still not a receipt");
  const advisory = beforeEditProbeVerdict(st, { commandOutcomes: false });
  assert.equal(advisory.block, false, "an unverifiable obligation must never deny");
  assert.equal(advisory.unverifiable, true);
  assert.match(advisory.reason ?? "", /advisory.*do not report command results/);
  assert.equal(advisory.state.probeBlocks, 0, "an advisory pass spends no correction budget");

  const withOutcomes = beforeEditProbeVerdict(st, { commandOutcomes: true });
  assert.equal(withOutcomes.block, true, "a host that reports outcomes still gets the deny");
  assert.equal(withOutcomes.unverifiable, undefined);
  assert.deepEqual(beforeEditProbeVerdict(st), withOutcomes, "the default is the unchanged behavior");
  const wrongReason = onCommand(st, executableProbePlan[0]!.command, { status: "failure", output: "HUNCH_PROBE optional-preprocess crashed" });
  assert.equal(beforeEditProbeVerdict(wrongReason, { commandOutcomes: true }).block, true, "a failure for the wrong reason still blocks");
  const receipt = onCommand(st, executableProbePlan[0]!.command, { status: "failure", output: "HUNCH_PROBE optional-preprocess inner=false" });
  assert.equal(beforeEditProbeVerdict(receipt, { commandOutcomes: true }).block, false, "a valid red receipt still releases the gate");
});

test("the pre-edit evidence gate requires both a probe baseline and a hypothesis discriminator", () => {
  const tournament: ExecutionObligation = {
    id: "episode:tournament",
    origin: "episode",
    category: "evidence",
    phase: "before-edit",
    description: "Validate two distinct hypotheses and choose with a discriminator.",
    command_alternatives: [["node", ".hunch-probes/tournament.mjs"]],
    expected: { success: true, output_includes: ["HUNCH_TOURNAMENT state=ready"] },
  };
  let st = armExecutionObligations(emptyState(), [
    ...compileExecutableProbes(executableProbePlan),
    tournament,
  ]);
  let verdict = beforeEditProbeVerdict(st);
  assert.equal(verdict.block, true);
  assert.match(verdict.reason ?? "", /pre-change result/i);
  assert.match(verdict.reason ?? "", /two distinct hypotheses/i);
  // Continue from the state BEFORE each denial, so its one-per-prompt budget is unspent and
  // only the receipts decide the verdict.
  st = onCommand(st, executableProbePlan[0]!.command, {
    status: "failure",
    output: "HUNCH_PROBE optional-preprocess state=red outer=true inner=false",
  });
  verdict = beforeEditProbeVerdict(st);
  assert.equal(verdict.block, true, "the tournament remains a separate prerequisite");
  assert.doesNotMatch(verdict.reason ?? "", /pre-change result/i);
  st = onCommand(st, "node .hunch-probes/tournament.mjs", {
    status: "success",
    output: "HUNCH_TOURNAMENT state=ready",
  });
  assert.equal(beforeEditProbeVerdict(st).block, false);
});

test("proof scheduler drives a pending pre-edit tournament to convergence before implementation", () => {
  const tournament: ExecutionObligation = {
    id: "episode:tournament",
    origin: "episode",
    category: "evidence",
    phase: "before-edit",
    description: "Choose between two ownership hypotheses with an observed discriminator.",
    command_alternatives: [["node", ".hunch-probes/tournament.mjs"]],
    expected: { success: true, output_includes: ["HUNCH_TOURNAMENT state=ready"] },
  };
  let st = armExecutionObligations(emptyState(), [tournament]);
  let checkpoint: ReturnType<typeof proofCheckpoint> | undefined;
  for (let index = 0; index < 6; index++) {
    const command = `git show HEAD:src/core/schemas.ts # ${index}`;
    const before = st;
    st = onCommand(st, command, { status: "success", output: "source evidence" });
    checkpoint = proofCheckpoint(before, st, { kind: "command", command });
    st = checkpoint.state;
    if (index < 5) assert.equal(checkpoint.reminder, undefined);
  }
  assert.equal(checkpoint?.reason, "cadence");
  assert.match(checkpoint?.reminder ?? "", /pre-edit budget/i);
  assert.match(checkpoint?.reminder ?? "", /narrowest prerequisite/i);
  assert.match(checkpoint?.reminder ?? "", /node \.hunch-probes\/tournament\.mjs/i);

  const before = st;
  const command = "node .hunch-probes/tournament.mjs";
  st = onCommand(st, command, { status: "success", output: "HUNCH_TOURNAMENT state=ready" });
  checkpoint = proofCheckpoint(before, st, { kind: "command", command });
  assert.equal(checkpoint.reminder, undefined);
  assert.equal(pendingExecutionObligations(checkpoint.state).length, 0);
});

test("proof scheduler hands off immediately when the last pre-edit receipt closes", () => {
  const tournament: ExecutionObligation = {
    id: "episode:tournament",
    origin: "episode",
    category: "evidence",
    phase: "before-edit",
    description: "Choose between two ownership hypotheses with an observed discriminator.",
    command_alternatives: [["node", ".hunch-probes/tournament.mjs"]],
    expected: { success: true, output_includes: ["HUNCH_TOURNAMENT state=ready"] },
  };
  let st = armExecutionObligations(emptyState(), [
    ...compileExecutableProbes(executableProbePlan),
    tournament,
  ]);
  st = onCommand(st, executableProbePlan[0]!.command, {
    status: "failure",
    output: "HUNCH_PROBE optional-preprocess inner=false",
  });
  const before = st;
  const command = "node .hunch-probes/tournament.mjs";
  st = onCommand(st, command, { status: "success", output: "HUNCH_TOURNAMENT state=ready" });
  const checkpoint = proofCheckpoint(before, st, { kind: "command", command });

  assert.equal(checkpoint.reason, "evidence-handoff");
  assert.match(checkpoint.reminder ?? "", /pre-edit evidence is complete/i);
  assert.match(checkpoint.reminder ?? "", /stop expanding the diagnosis/i);
  assert.match(checkpoint.reminder ?? "", /smallest chosen product edit now/i);
  assert.match(checkpoint.reminder ?? "", /HUNCH_PROBE optional-preprocess/i, "the handoff reserves the exact after-edit proof command");
  assert.deepEqual(pendingExecutionObligations(checkpoint.state).map((item) => item.phase), ["after-edit"]);
});

test("proof scheduler pivots the hypothesis when a validation probe is partly green", () => {
  const probe = [{
    ...executableProbePlan[0]!,
    expected_before: {
      success: true,
      output_includes: ["HUNCH_PROBE optional-preprocess", "state=red", "target=false", "control=true"],
    },
    expected_after: {
      success: true,
      output_includes: ["HUNCH_PROBE optional-preprocess", "state=green", "target=true", "control=true"],
      output_excludes: ["state=red", "target=false", "control=false"],
    },
  }];
  let st = armExecutionObligations(emptyState(), compileExecutableProbes(probe));
  const command = probe[0]!.command;
  st = onCommand(st, command, {
    status: "success",
    output: "HUNCH_PROBE optional-preprocess state=red target=false control=true",
  });
  st = onEdit(st, "src/core/schemas.ts");
  const before = st;
  st = onCommand(st, command, {
    status: "success",
    output: "HUNCH_PROBE optional-preprocess state=red target=true control=false",
  });
  const checkpoint = proofCheckpoint(before, st, { kind: "command", command });

  assert.equal(checkpoint.reason, "falsifier-pivot");
  assert.match(checkpoint.reminder ?? "", /newly green \(target=true\)/i);
  assert.match(checkpoint.reminder ?? "", /still missing state=green/i);
  assert.match(checkpoint.reminder ?? "", /baseline control regressed \(control=true → control=false\)/i);
  assert.match(checkpoint.reminder ?? "", /preserve the newly green behavior/i);
  assert.match(checkpoint.reminder ?? "", /do not rerun unchanged, broaden the same fix, or revert to baseline/i);
  assert.match(checkpoint.reminder ?? "", /invariant or a stale expectation/i);
  assert.match(checkpoint.reminder ?? "", /pre-fix snapshot is not an automatic veto/i);
  assert.match(checkpoint.reminder ?? "", /Reject the fix if the outer form passes/i);
  assert.match(checkpoint.reminder ?? "", /HUNCH_PROBE optional-preprocess/i);
});

test("proof scheduler does not claim partial progress when all changed markers stay red", () => {
  const probe = [{
    ...executableProbePlan[0]!,
    expected_before: {
      success: true,
      output_includes: ["HUNCH_PROBE optional-preprocess", "state=red", "target=false", "control=true"],
    },
    expected_after: {
      success: true,
      output_includes: ["HUNCH_PROBE optional-preprocess", "state=green", "target=true", "control=true"],
      output_excludes: ["state=red", "target=false", "control=false"],
    },
  }];
  let st = armExecutionObligations(emptyState(), compileExecutableProbes(probe));
  const command = probe[0]!.command;
  st = onCommand(st, command, {
    status: "success",
    output: "HUNCH_PROBE optional-preprocess state=red target=false control=true",
  });
  st = onEdit(st, "src/core/schemas.ts");
  const before = st;
  st = onCommand(st, command, {
    status: "success",
    output: "HUNCH_PROBE optional-preprocess state=red target=false control=true",
  });
  const checkpoint = proofCheckpoint(before, st, { kind: "command", command });

  assert.equal(checkpoint.reason, "attempt-mismatch");
  assert.doesNotMatch(checkpoint.reminder ?? "", /newly green/i);
});

test("mid-flight proof scheduler reminds after implementation starts, on cadence, and after a mismatched attempt", () => {
  let st = armExecutionObligations(emptyState(), controllerPlan);
  let before = st;
  st = onEdit(st, "src/core/schemas.ts");
  let checkpoint = proofCheckpoint(before, st, { kind: "edit" });
  st = checkpoint.state;
  assert.equal(checkpoint.reason, "first-edit");
  assert.match(checkpoint.reminder ?? "", /reserve a verification block/i);
  assert.equal(st.proofReminders, 1);

  for (let index = 0; index < 5; index++) {
    before = st;
    st = onCommand(st, `git status --short # ${index}`, { status: "success", output: "" });
    checkpoint = proofCheckpoint(before, st, { kind: "command", command: `git status --short # ${index}` });
    st = checkpoint.state;
    assert.equal(checkpoint.reminder, undefined);
  }
  before = st;
  st = onCommand(st, "git status --short # cadence", { status: "success", output: "" });
  checkpoint = proofCheckpoint(before, st, { kind: "command", command: "git status --short # cadence" });
  st = checkpoint.state;
  assert.equal(checkpoint.reason, "cadence");
  assert.match(checkpoint.reminder ?? "", /run the narrowest pending proof now/i);

  const failedCommand = "npx vitest run src/preprocess.test.ts";
  before = st;
  st = onCommand(st, failedCommand, { status: "failure", output: "1 failed" });
  checkpoint = proofCheckpoint(before, st, { kind: "command", command: failedCommand });
  assert.equal(checkpoint.reason, "attempt-mismatch");
  assert.match(checkpoint.reminder ?? "", /observed failure/i);
  assert.match(checkpoint.reminder ?? "", /forbidden output present: failed/i);
});

test("mid-flight proof scheduler reports invalidated receipts and stays inert without a proof plan", () => {
  const inert = proofCheckpoint(emptyState(), onEdit(emptyState(), "src/a.ts"), { kind: "edit" });
  assert.equal(inert.reminder, undefined);
  assert.equal(inert.state.proofActivity, 0);

  let st = armExecutionObligations(emptyState(), controllerPlan);
  st = onEdit(st, "src/core/schemas.ts");
  st = onCommand(st, "npx vitest run src/preprocess.test.ts", { status: "success", output: "1 passed" });
  assert.equal(st.obligations[1]?.status, "satisfied");
  const before = st;
  st = onEdit(st, "src/core/schemas.ts");
  const checkpoint = proofCheckpoint(before, st, { kind: "edit" });
  assert.equal(checkpoint.reason, "proof-invalidated");
  assert.match(checkpoint.reminder ?? "", /invalidated 1 after-edit receipt/i);
});

test("arming a new memory context replaces stale memory obligations but preserves episode obligations", () => {
  const memory = [{ ...controllerPlan[0]!, id: "memory:old", origin: "memory" as const }];
  let st = armExecutionObligations(emptyState(), [...controllerPlan, ...memory]);
  st = armExecutionObligations(st, [{ ...memory[0]!, id: "memory:new" }], { replaceOrigin: "memory" });
  assert.deepEqual(st.obligations.map((item) => item.id), [
    "episode:inspect:abcdef1",
    "episode:runtime:preprocess",
    "memory:new",
  ]);
});

test("environment obligation parsing is bounded and fails open", () => {
  assert.deepEqual(environmentExecutionObligations("not json"), []);
  assert.deepEqual(environmentExecutionObligations(JSON.stringify(controllerPlan)), controllerPlan);
  assert.deepEqual(environmentExecutionObligations(JSON.stringify([{ ...controllerPlan[0], command_alternatives: [] }])), []);
  assert.deepEqual(environmentExecutionObligations(JSON.stringify([{ ...controllerPlan[0], expected: undefined }])), []);
  assert.deepEqual(environmentExecutableProbes("not json"), []);
  assert.deepEqual(environmentExecutableProbes(JSON.stringify(executableProbePlan)), executableProbePlan);
  assert.deepEqual(environmentExecutableProbes(JSON.stringify([{ ...executableProbePlan[0], command: "" }])), []);
  const sevenContractMarkers = ["probe", "state=green", "runtime=true", "jitless=true", "types=true", "json=true", "control=true"];
  const richProbe = normalizeExecutableProbes([{
    ...executableProbePlan[0],
    expected_after: { success: true, output_includes: sevenContractMarkers },
  }]);
  assert.deepEqual(richProbe[0]?.expected_after.output_includes, sevenContractMarkers,
    "a bounded contrast can close more than six contract dimensions without truncation");
});

test("stopVerdict: blocks only at firm/strict, once per turn, resets on prompt", () => {
  let st = onEdit(emptyState(), "src/core/topics.ts");
  assert.equal(stopVerdict(st, "advisory").block, false);
  assert.equal(stopVerdict(st, "off").block, false);

  const v1 = stopVerdict(st, "firm");
  assert.ok(v1.block);
  assert.match(v1.block ? v1.reason : "", /VERIFY unsatisfied/);
  st = v1.block ? v1.state : st;

  // second block refused — a reminder, never a lockout
  assert.equal(stopVerdict(st, "firm").block, false);
  assert.equal(stopVerdict(st, "strict").block, false);

  // new user prompt refills the budget
  st = onPrompt(st);
  assert.equal(st.blocks, 0);
  assert.ok(stopVerdict(st, "firm").block);
  assert.ok(stopVerdict(st, "strict").block);
});

test("stopVerdict: verified state never blocks", () => {
  let st = onEdit(emptyState(), "src/core/topics.ts");
  st = onCommand(st, "npm run typecheck && tsc");
  assert.equal(stopVerdict(st, "strict").block, false);
});

test("state round-trip survives save/load; garbage session id yields fresh state", () => {
  const id = `pipeline-test-${process.pid}`;
  let st = onEdit(emptyState(), "src/core/topics.ts");
  st = onPrompt(st);
  savePipelineState(id, st);
  const back = loadPipelineState(id);
  assert.equal(back.turn, 1);
  assert.equal(back.verifyAfterEdit, false);
  assert.deepEqual(back.editedFiles, ["src/core/topics.ts"]);
  const fresh = loadPipelineState("no-such-session-ever");
  assert.equal(fresh.turn, 0);
  assert.equal(fresh.verifyAfterEdit, true);
});

test("pipeline state follows a TEMP/TMP/TMPDIR change made after import (a hook daemon's per-request env)", (t) => {
  const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  const dir = mkdtempSync(join(tmpdir(), "hunch-pipeline-env-"));
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    cleanupDir(dir);
  });
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = dir;
  const id = `pipeline-env-${process.pid}`;
  savePipelineState(id, onPrompt(emptyState()));
  assert.ok(existsSync(join(dir, "hunch-pipeline", `${id}.json`)));
  assert.equal(loadPipelineState(id).turn, 1);
});

const seen = (status: "success" | "failure" | "unknown", output = "", running?: true) => ({ status, output, ...(running ? { running } : {}) });

test("looking at, staging, moving or installing something is no check", () => {
  const edited = () => onEdit(emptyState(), "src/core/search.test.ts");
  for (const cmd of [
    "cat src/core/search.test.ts", "git add src/core/search.test.ts", "git diff src/core/search.test.ts", "sed -n 1,20p src/core/search.test.ts",
    "git commit -m 'npm test passes in src/core/search.test.ts'", "grep -n jest package.json", "npm install vitest", "npm i -D jest", "cd src && cat core/search.test.ts | head", "npm test --help",
  ]) assert.equal(onCommand(edited(), cmd, seen("success", "x")).verifyAfterEdit, false, cmd);
  for (const cmd of ["cd app && npm test", "git add -A && npm test", "npm install && npm test", "node src/core/search.test.ts", "npx jest | tail -5", "python tools/check.py src/core/search.test.ts"])
    assert.equal(onCommand(edited(), cmd, seen("success", "x")).verifyAfterEdit, true, cmd);
});

test("a check whose own summary reports a failure did not pass, whatever the shell says", () => {
  const edited = () => onEdit(emptyState(), "src/a.ts");
  assert.equal(onCommand(edited(), "npm test | tail", seen("success", "# pass 2\n# fail 1")).verifyAfterEdit, false);
  // Codex gives a command's text and no status.
  assert.equal(onCommand(edited(), "npm test", seen("unknown", "# pass 2\n# fail 1")).verifyAfterEdit, false);
  assert.equal(onCommand(edited(), "npx tsc --noEmit", seen("unknown", "src/a.ts(1,1): error TS2304: Cannot find name 'x'.")).verifyAfterEdit, false);
  assert.equal(onCommand(edited(), "npm test", seen("unknown", "# pass 3\n# fail 0")).verifyAfterEdit, true);
  assert.equal(onCommand(edited(), "npm test", seen("unknown", "")).verifyAfterEdit, true, "no sign of failure: no nagging");
});

test("a check in the background counts when its result is seen, for the edits before it", () => {
  const started = () => onCommand(onEdit(emptyState(), "src/a.ts"), "npm test", seen("unknown", "", true));
  const verdict = stopVerdict(started(), "firm");
  assert.equal(verdict.block, true);
  assert.match(verdict.block ? verdict.reason : "", /`npm test` was still running/);
  const done = (code: number) => `<task-notification>\n<task-id>b1</task-id>\n<status>${code ? "failed" : "completed"}</status>\n<summary>Background command "Run tests" ${code ? "failed with" : "completed"} (exit code ${code})</summary>\n</task-notification>`;
  assert.equal(onBackgroundResult(started(), done(0)).verifyAfterEdit, true);
  assert.equal(onCommand(onEdit(emptyState(), "src/a.ts"), "npm test > out.log &", seen("success")).verifyAfterEdit, false);
  assert.equal(onBackgroundResult(started(), done(1)).verifyAfterEdit, false);
  assert.equal(onBackgroundResult(started(), "npm test (exit code 0)").verifyAfterEdit, false, "only the host's own notice");
  assert.equal(onBackgroundResult(onEdit(started(), "src/b.ts"), done(0)).verifyAfterEdit, false, "edited since");
  assert.equal(onCommand(started(), "tail -20 /tmp/tasks/b1.output", seen("success", "# pass 3\n# fail 0")).verifyAfterEdit, true);
  assert.equal(onCommand(started(), "tail -20 /tmp/tasks/b1.output", seen("success", "running…")).verifyAfterEdit, false);
});

test("the gate names only files that no check has covered yet", () => {
  let st = onEdit(emptyState(), "src/old.ts");
  st = onCommand(st, "npm test", seen("success"));
  st = onEdit(onPrompt(st), "src/new.ts");
  const verdict = stopVerdict(st, "firm");
  assert.ok(verdict.block && /src\/new\.ts/.test(verdict.reason) && !/src\/old\.ts/.test(verdict.reason));
});

test("a new prompt finds the edits committed or taken back: nothing is open any more", () => {
  const st = onEdit(onEdit(emptyState(), "src/a.ts"), "src/b.ts");
  assert.equal(afterCommit(st, (f) => f === "src/a.ts").verifyAfterEdit, false, "one of them is still open");
  assert.equal(afterCommit(st, () => true).verifyAfterEdit, true);
  assert.equal(afterCommit({ ...st, editedElsewhere: true }, () => true).verifyAfterEdit, false, "git here can't tell");
});

test("the reminder about unverified edits comes once for each set of edits, and stops at the commit", { timeout: 120_000 }, (t) => {
  const root = tempDir("hunch-nag-"), env = isolatedCliEnv({ TMPDIR: join(root, ".tmp"), TMP: join(root, ".tmp"), TEMP: join(root, ".tmp") });
  delete env.HUNCH_PIPELINE;
  t.after(() => cleanupDir(root));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", ...args], { cwd: root });
  mkdirSync(join(root, ".tmp")); mkdirSync(join(root, ".hunch")); mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), ".tmp/\n.hunch-cache/\n");
  git("init", "-q");
  const file = join(root, "src/a.ts");
  const send = (event: Record<string, unknown>): string => execFileSync(process.execPath, hunchCliArgs("hook", "--provider", "claude"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ cwd: root, session_id: "nag", prompt_id: "p", ...event }) });
  let n = 0;
  const nags = (prompt: string): boolean => /UNVERIFIED/.test(send({ hook_event_name: "UserPromptSubmit", prompt_id: `p${++n}`, prompt }));
  const edit = (text: string) => { writeFileSync(file, text); send({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: file, content: text }, tool_response: { filePath: file } }); };
  edit("export const a = 1;\n");
  assert.equal(nags("write the orders page"), true);
  assert.equal(nags("and the invoices"), false, "said once");
  edit("export const a = 2;\n");
  assert.equal(nags("and the invoices"), true, "a later edit is another set");
  send({ hook_event_name: "PreCompact" });
  assert.equal(nags("and the bills"), true, "a compacted context no longer has it");
  edit("export const a = 3;\n");
  git("add", "-A"); git("commit", "-qm", "a", "--no-verify");
  assert.equal(nags("what does this repository do"), false, "committed");
});
