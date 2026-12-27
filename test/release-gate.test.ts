import { cleanupDir } from "./fixtures.js";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  LEGACY_MATRIX_COMMIT,
  LEGACY_MATRIX_TAG,
  LEGACY_MATRIX_TARBALL,
  MATRIX_PERFORMANCE_LIMITS,
  buildMatrixReceipt,
} from "../tooling/matrix-release-verification.mjs";
import {
  TEST_SHARD_TOTAL,
  GROUNDING_DOC_PATHS,
  RELEASE_GATES,
  RELEASE_CLEAN_STATUS_ARGS,
  RELEASE_TEST_COVERAGE,
  isMemoryChurnPath,
  statusWithoutMemoryChurn,
  buildVerifiedRollback,
  buildReleaseReceipt,
  executeGuardedReleasePlan,
  executeReleasePlan,
  gateEnvironment,
  git,
  guardedReceiptWrite,
  npmDistTagForVersion,
  releaseSourceStateError,
  releaseTestManifest,
  selectPreviousVersion,
  statusDiffLines,
  validateReleaseContext,
  verifyReleaseReceipt,
} from "../tooling/release-gate.mjs";
import { selectShard, verifyDelegatedGateReceipt } from "../tooling/test-shard.mjs";

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, entry]) => [key, stable(entry)]));
  }
  return value;
}

function rehashReceipt(receipt: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, content_hash: _hash, ...body } = receipt;
  const contentHash = `sha256:${createHash("sha256").update(JSON.stringify(stable(body))).digest("hex")}`;
  return {
    id: `release_${contentHash.slice("sha256:".length, "sha256:".length + 12)}`,
    content_hash: contentHash,
    ...body,
  };
}

function passingMatrixReceipt(candidateClean = true) {
  return buildMatrixReceipt({
    source: {
      candidate_commit: "a".repeat(40),
      candidate_clean: candidateClean,
      legacy_tag: LEGACY_MATRIX_TAG,
      legacy_commit: LEGACY_MATRIX_COMMIT,
    },
    packages: {
      legacy: {
        version: "1.8.3",
        sha256: LEGACY_MATRIX_TARBALL.sha256,
        shasum: LEGACY_MATRIX_TARBALL.shasum,
        integrity: LEGACY_MATRIX_TARBALL.integrity,
        install_mode: "isolated_tarball",
      },
      candidate: { version: "1.9.0", sha256: `sha256:${"2".repeat(64)}`, install_mode: "isolated_tarball" },
    },
    compatibility: {
      sequence: ["candidate", "legacy", "candidate"],
      candidate_record_read_by_legacy: true,
      candidate_record_bytes_preserved_by_legacy_write: true,
      legacy_record_read_after_upgrade: true,
      upgrade_record_published: true,
      candidate_policy_bytes_preserved_by_legacy_write: true,
      candidate_policy_origin_preserved_by_legacy_write: true,
      candidate_policy_activation_gate_preserved_by_legacy_write: true,
      candidate_policy_state_preserved_by_legacy_attack: true,
      candidate_policy_authority_preserved_by_legacy_attack: true,
      attack_clone_policy_bytes_preserved: true,
      attack_clone_policy_state_preserved: true,
      attack_clone_policy_authority_preserved: true,
      legacy_current_proof_approval_refused: true,
      legacy_reproof_activation_refused: true,
    },
    anonymous: {
      person_token_absent: true,
      read_succeeded: true,
      draft_write_succeeded: true,
      draft_not_active: true,
      rerecord_refused: true,
      retire_refused: true,
      confirm_refused: true,
      refusals_exit_person_required: true,
      active_rule_bytes_preserved: true,
      draft_state_preserved: true,
      no_remote_commit_from_refusals: true,
    },
    crash_recovery: {
      injected: true,
      commit_seam_reached: true,
      process_killed: true,
      dead_owner_lock_reclaimed: true,
      interrupted_record_recovered: true,
      recovery_record_published: true,
      overlay_operationally_clean: true,
      overlay_memory_tree_clean: true,
      only_expected_clone_local_capabilities_untracked: true,
    },
    soak: {
      actors: 3,
      rounds: 1,
      unique_writes_expected: 3,
      unique_writes_observed: 3,
      collision_writers: 3,
      collision_records_observed: 1,
      all_commands_succeeded: true,
      all_clones_converged: true,
      all_overlays_clean: true,
      all_overlay_memory_trees_clean: true,
      only_expected_clone_local_capabilities_untracked: true,
      one_canonical_remote_branch: true,
    },
    privacy: {
      sentinel_in_code_history: false,
      private_runtime_artifacts_in_code_remote: false,
      private_runtime_artifacts_in_code_remote_history: false,
      private_runtime_artifacts_in_memory_remote: false,
      private_runtime_artifacts_in_memory_remote_history: false,
    },
    isolation: {
      guarded_network_surfaces_disabled: true,
      guarded_network_surfaces: ["git", "node", "npm"],
      node_network_guard_verified: true,
      git_protocols_limited_to_file: true,
      npm_offline: true,
      credentials_inherited: false,
      dependency_lock_changed: false,
      dependency_lock_legacy_hash: `sha256:${"3".repeat(64)}`,
      dependency_lock_candidate_hash: `sha256:${"3".repeat(64)}`,
      dependency_tree_source: "candidate-npm-ci-lock-applied-to-both",
      legacy_source: "pinned_local_tag",
      candidate_source: "packed_exact_commit",
    },
    performance: {
      compatibility_ms: 1_000,
      crash_recovery_ms: 1_000,
      soak_ms: 3_000,
      total_ms: 6_000,
      soak_write_ops: 6,
      soak_write_ops_per_second: 2,
      limits: MATRIX_PERFORMANCE_LIMITS,
    },
  });
}

test("Phase 2O release gate is fail-closed, content-addressed, and publish-neutral", () => {
  const releaseWorkflow = readFileSync(".github/workflows/release.yml", "utf8");
  const ciWorkflow = readFileSync(".github/workflows/ci.yml", "utf8");
  assert.match(releaseWorkflow, /tags: \["v\[0-9\]\*"\]/,
    "VS Code extension tags never trigger an npm package release");
  assert.match(releaseWorkflow, /spawnSync\("npm", \["publish", tarballPath[\s\S]*"--provenance"[\s\S]*"--tag", distTag/,
    "every publication names its dist-tag and provenance explicitly");
  assert.match(releaseWorkflow, /npm publication verification failed closed/,
    "the release stays red until npm serves exact registry integrity and provenance evidence");
  assert.match(ciWorkflow, /\n  ci-node22:\n(?:(?!\n  [a-z][\w-]*:\n)[\s\S])*?\n        node: \[22\]\n(?:(?!\n  [a-z][\w-]*:\n)[\s\S])*?node-version: \$\{\{ matrix\.node \}\}\n/,
    "the exact release gate runs on the Node 22 release runtime before tagging");
  assert.match(ciWorkflow, /\n  gate-node24:\n[\s\S]*?node-version: 24\n/,
    "the release gate also runs on the Node 24 release runtime before tagging");
  assert.match(ciWorkflow, /os: \[windows-latest, macos-latest\]/,
    "the real Matrix safety path runs on both non-Linux platforms");

  assert.deepEqual(RELEASE_GATES.map((gate) => gate.id), [
    "typecheck",
    "test",
    "core-build",
    "matrix-release-verification",
    "vscode-install",
    "vscode-build",
    "repository-index",
    "architectural-conformance",
    "memory-drift",
    "clean-install-rehearsal",
    "production-dependency-audit",
  ]);
  assert.deepEqual(
    RELEASE_GATES.find((gate) => gate.id === "memory-drift")?.command,
    ["node", "dist/cli/index.js", "drift", "--fail-on", "finding-stale"],
    "the doc≠graph spoke must be gated on what a contributor's public-only clone sees, and a live finding citing a missing file fails it too",
  );
  assert.deepEqual(Object.keys(RELEASE_TEST_COVERAGE), [
    "legacy_receipt_compatibility",
    "compiler_golden_set",
    "evaluator_fixture_matrix",
    "adapter_certification",
    "private_leak_suite",
    "replay_isolation",
    "proof_version_invalidation",
    "g2_readiness",
    "g3_readiness",
    "md1_correction_bridge",
    "correction_retry_durability",
    "overlay_publication_safety",
    "safe_recursive_scanning",
    "destructive_action_safety",
    "cross_locale_determinism",
    "atomic_json_persistence",
    "release_pipeline_contract",
    "matrix_release_resilience",
  ]);
  assert.deepEqual(RELEASE_CLEAN_STATUS_ARGS, ["status", "--porcelain", "--untracked-files=all"],
    "candidate readiness must include untracked implementation and test files");
  assert.deepEqual(
    RELEASE_GATES.find((gate) => gate.id === "repository-index")?.command,
    ["node", "dist/cli/index.js", "index", "--no-auto-commit"],
    "release validation must never let a deterministic index refresh move the candidate HEAD",
  );
  assert.deepEqual(
    RELEASE_GATES.find((gate) => gate.id === "production-dependency-audit")?.command,
    ["node", "tooling/production-dependency-audit.mjs"],
    "the release audit must fail closed through the hash-bound reviewed-advisory evaluator",
  );
  assert.ok(RELEASE_TEST_COVERAGE.md1_correction_bridge.includes("test/md1-e2e.test.ts"),
    "the release receipt binds the joined public/private MD-1a black-box journey");
  assert.ok(RELEASE_TEST_COVERAGE.private_leak_suite.includes("test/md1-e2e.test.ts"),
    "the release receipt binds cross-adapter exact-zero private isolation");
  assert.ok(RELEASE_TEST_COVERAGE.overlay_publication_safety.includes("test/team-matrix-e2e.test.ts"),
    "the release receipt binds the joined three-clone team Matrix journey");
  assert.ok(RELEASE_TEST_COVERAGE.replay_isolation.includes("test/dependency-snapshot-isolation.test.ts"),
    "the release receipt binds immutable dependency materialization and cache-tamper refusal");
  assert.deepEqual(RELEASE_TEST_COVERAGE.destructive_action_safety,
    ["test/compact.test.ts", "test/revert-move-safety.test.ts"],
    "the release receipt binds both additive compaction and commit-revert safety");
  assert.deepEqual(RELEASE_TEST_COVERAGE.cross_locale_determinism,
    ["test/canonical-locale.test.ts"],
    "the release receipt binds locale-free canonical and raw-source hashes");
  assert.deepEqual(RELEASE_TEST_COVERAGE.atomic_json_persistence,
    ["src/core/io.ts", "test/io.test.ts", "test/migrate.test.ts"],
    "the release receipt binds atomic replacement and migration regressions");
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes(".github/workflows/release.yml"));
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes("test/workflow-release-contract.test.ts"),
    "the receipt binds the workflow contract that guards trusted publication");
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes(".github/workflows/vscode-open-vsx.yml"));
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes("test/vscode-open-vsx-workflow.test.ts"));
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes("test/grounding-capture-commit.test.ts"),
    "the receipt binds the real CLI proof that release indexing cannot auto-commit");
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes("tooling/production-dependency-audit.mjs"),
    "the receipt binds the exact reviewed-advisory evaluator");
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes("test/production-dependency-audit.test.ts"),
    "the receipt binds fail-closed tests for advisory drift and transport reachability");
  assert.ok(RELEASE_TEST_COVERAGE.release_pipeline_contract.includes("tooling/vscode-publish-tools/package-lock.json"),
    "the receipt binds the reviewed transitive publisher-tool closure");
  assert.deepEqual(RELEASE_TEST_COVERAGE.matrix_release_resilience,
    ["test/matrix-release-verification.test.ts", "test/team-matrix-e2e.test.ts", "tooling/matrix-release-verification.mjs",
      "test/support/personHomePreload.mjs"],
    "the release receipt binds pinned-version compatibility, crash recovery, and concurrent convergence");
  assert.deepEqual(RELEASE_TEST_COVERAGE.md1_correction_bridge.slice(-2),
    ["test/md1-benchmark.test.ts", "tooling/md1-benchmark.mjs"],
    "the release receipt binds both the executable MD-1a benchmark and its real-CLI smoke test");

  assert.throws(
    () => validateReleaseContext({ packageVersion: "1.8.0", tag: "v1.7.0", clean: true, allowDirty: false }),
    /tag v1\.7\.0 does not match package version 1\.8\.0/,
  );
  assert.throws(
    () => validateReleaseContext({ packageVersion: "1.8.0", tag: "v1.8.0", clean: false, allowDirty: false }),
    /working tree is dirty.*untracked files/,
  );
  assert.throws(
    () => validateReleaseContext({ packageVersion: "1.8.0", tag: "v1.8.0", tagCommitMatches: false, clean: true, allowDirty: false }),
    /does not point to HEAD/,
  );
  assert.throws(
    () => validateReleaseContext({ packageVersion: "1.8.0", tag: "v1.8.0", tagCommitMatches: true, clean: true, allowDirty: false, delegateTest: true }),
    /a tagged release gate cannot delegate its test stage/,
  );
  assert.deepEqual(
    validateReleaseContext({ packageVersion: "1.8.0", tag: null, clean: true, allowDirty: false, delegateTest: true }),
    { tag_matches_version: null },
    "an untagged CI gate may delegate its test stage to shards",
  );
  assert.equal(selectPreviousVersion("1.9.0", ["1.8.3", "1.9.0-rc.1", "1.9.0"]), "1.8.3",
    "an unpublished Git tag cannot become the rollback target");
  assert.equal(selectPreviousVersion("1.9.0-rc.0", ["1.8.3", "1.9.0-beta.2"]), "1.8.3",
    "rollback always targets a prior stable publication, never another prerelease");
  assert.deepEqual(
    buildVerifiedRollback("@davesheffer/hunch", "1.9.0", ["1.8.3", "1.9.0-rc.0"]),
    {
      previous_version: "1.8.3",
      command: "npm install -g @davesheffer/hunch@1.8.3",
      emergency_demotion: "hunch policy demote <id> --actor <human> --reason <reason>",
      verified: true,
      source: "npm-registry",
      registry: "https://registry.npmjs.org/",
      published_versions_hash: "sha256:064e34c84f7a3f00a2540abf995d049e5e51eaf1d2eee4a49fa96473e6e000b5",
    },
  );
  assert.equal(npmDistTagForVersion("1.9.0-rc.0"), "next");
  assert.equal(npmDistTagForVersion("1.9.0"), "latest");
  assert.equal(npmDistTagForVersion("1.9.0+build.7"), "latest");
  assert.throws(() => npmDistTagForVersion("v1.9.0"), /not valid semver/);
  assert.throws(() => npmDistTagForVersion("01.9.0"), /not valid semver/);
  assert.throws(() => npmDistTagForVersion("1.9.0-01"), /not valid semver/);
  assert.throws(
    () => buildVerifiedRollback("@davesheffer/hunch", "1.9.0", ["1.9.0"]),
    /no published stable rollback exists/,
  );

  const calls: string[] = [];
  const results = executeReleasePlan(RELEASE_GATES, (gate) => {
    calls.push(gate.id);
    return gate.id === "core-build" ? { exitCode: 7 } : { exitCode: 0 };
  });
  assert.deepEqual(calls, ["typecheck", "test", "core-build"], "a failed prerequisite prevents every later gate and publish");
  assert.deepEqual(results.map((result) => result.status), ["passed", "passed", "failed"]);

  const delegatedCalls: string[] = [];
  const delegatedResults = executeReleasePlan(RELEASE_GATES, (gate) => {
    delegatedCalls.push(gate.id);
    return gate.id === "test" ? { delegated: true } : { exitCode: 0 };
  });
  assert.deepEqual(delegatedCalls, RELEASE_GATES.map((gate) => gate.id), "a delegated test stage does not stop later gates");
  assert.deepEqual(delegatedResults[1], { id: "test", command: ["npm", "test"], status: "delegated", exit_code: null });
  assert.ok(delegatedResults.filter((result) => result.id !== "test").every((result) => result.status === "passed" && result.exit_code === 0));
  const forgedDelegation = executeReleasePlan(RELEASE_GATES, (gate) => gate.id === "core-build" ? { delegated: true } : { exitCode: 0 });
  assert.deepEqual(forgedDelegation.map((result) => result.status), ["passed", "passed", "failed"],
    "only the test stage can be delegated; any other delegated stage fails and stops the plan");
  assert.equal(forgedDelegation[2]?.exit_code, 1);

  const expectedSource = {
    commit: "a".repeat(40),
    status: "",
    tag_commit_matches: true,
  };
  let observedSource = { ...expectedSource };
  const guardedCalls: string[] = [];
  const guardedErrors: string[] = [];
  let observedByCallback: unknown;
  const guardedResults = executeGuardedReleasePlan(RELEASE_GATES, (gate) => {
    guardedCalls.push(gate.id);
    if (gate.id === "test") observedSource = { ...observedSource, commit: "b".repeat(40) };
    return { exitCode: 0 };
  }, expectedSource, () => observedSource, (gate, error, observed) => {
    guardedErrors.push(`${gate.id}: ${error}`);
    observedByCallback = observed;
  });
  assert.deepEqual(guardedCalls, ["typecheck", "test"], "HEAD movement stops the plan at the responsible gate");
  assert.deepEqual(guardedResults.map((result) => result.status), ["passed", "failed"]);
  assert.match(guardedErrors[0] ?? "", /^test: HEAD moved/);
  assert.deepEqual(observedByCallback, observedSource, "the error callback receives the observed source, not only the reason string");
  assert.match(releaseSourceStateError(expectedSource, observedSource) ?? "", /HEAD moved/);
  assert.match(releaseSourceStateError(expectedSource, { ...expectedSource, status: " M package.json" }) ?? "", /working tree changed/);
  assert.match(releaseSourceStateError(expectedSource, { ...expectedSource, tag_commit_matches: false }) ?? "", /release tag stopped/);
  const cleanToDirty = statusDiffLines("", " M src/a.ts\n?? notes.txt");
  assert.deepEqual(cleanToDirty.added, [" M src/a.ts", "?? notes.txt"], "every newly dirty line is added, in order, leading space kept");
  assert.deepEqual(cleanToDirty.removed, []);
  assert.deepEqual(cleanToDirty, { added: [" M src/a.ts", "?? notes.txt"], removed: [] });
  assert.deepEqual(
    statusDiffLines([" M shared.ts", " M gone.ts"].join("\n"), ["?? fresh.ts", " M shared.ts"].join("\n")),
    { added: ["?? fresh.ts"], removed: [" M gone.ts"] },
    "only the symmetric difference is reported, regardless of order",
  );
  assert.deepEqual(statusDiffLines("", ""), { added: [], removed: [] });
  assert.deepEqual(statusDiffLines(null, undefined), { added: [], removed: [] }, "null/undefined count as empty");
  assert.deepEqual(
    statusDiffLines(Buffer.from(" M gone.ts\n"), Buffer.from("?? fresh.ts\n")),
    { added: ["?? fresh.ts"], removed: [" M gone.ts"] },
    "Buffer output from git is coerced to a string",
  );
  assert.throws(() => statusDiffLines([" M src/a.ts"] as unknown as string, ""), TypeError);
  assert.throws(() => statusDiffLines("", 42 as unknown as string), TypeError);
});

test("memory churn never reads as source mutation: paths, status filtering, and what stays fatal", () => {
  // The async post-commit auto-capture (fnd_2cf86fc892) and the gate's own
  // repository-index regeneration (fnd_6391b4242f) touch exactly these paths.
  for (const doc of GROUNDING_DOC_PATHS) assert.ok(isMemoryChurnPath(doc), `${doc} is memory churn`);
  assert.ok(isMemoryChurnPath(".hunch/decisions/dec_0123456789.json"));
  assert.ok(isMemoryChurnPath(".hunch\\findings\\fnd_0123456789.json"), "windows separators normalize");
  assert.ok(!isMemoryChurnPath("src/cli/index.ts"), "real source is never churn");
  assert.ok(!isMemoryChurnPath("package.json"));
  assert.ok(!isMemoryChurnPath(".hunchignore"), "prefix must match the directory, not a lookalike");

  const status = [
    " M CLAUDE.md",
    "?? .hunch/decisions/dec_abcdef012345.json",
    " M AGENTS.md",
  ].join("\n");
  assert.equal(statusWithoutMemoryChurn(status), "", "pure memory churn filters to clean");
  const mixed = `${status}\n M src/cli/index.ts`;
  assert.equal(statusWithoutMemoryChurn(mixed), " M src/cli/index.ts", "source dirt survives the filter");
  assert.equal(
    statusWithoutMemoryChurn("R  CLAUDE.md -> src/evil.ts"),
    "R  CLAUDE.md -> src/evil.ts",
    "a rename OUT of churn paths stays fatal",
  );
  assert.equal(statusWithoutMemoryChurn(""), "", "clean stays clean");
});

test("git() preserves the leading space of an unstaged-only porcelain line", () => {
  // `.hunch/evidence` sorts first, so the porcelain blob starts with " M": trimming
  // both ends would shift statusWithoutMemoryChurn's fixed-column path extraction.
  const repo = mkdtempSync(join(tmpdir(), "hunch-release-gate-git-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });
    mkdirSync(join(repo, ".hunch", "evidence"), { recursive: true });
    const evidence = join(repo, ".hunch", "evidence", "ev_0123456789.json");
    writeFileSync(evidence, '{"v":1}\n');
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });
    writeFileSync(evidence, '{"v":2}\n');
    const status = git(RELEASE_CLEAN_STATUS_ARGS, repo);
    assert.equal(status[0], " ", "the first porcelain line keeps its leading space");
    assert.equal(statusWithoutMemoryChurn(status), "", "an unstaged memory-churn edit is still recognised as churn");
  } finally {
    cleanupDir(repo);
  }
});

test("guarded receipt write and gate environment isolation", () => {
  const expectedSource = { commit: "a".repeat(40), status: "", tag_commit_matches: true };
  let receiptWritten = false;
  let staleReceiptRemoved = false;
  const writeSnapshots = [expectedSource, { ...expectedSource, status: " M package.json" }];
  assert.throws(() => guardedReceiptWrite({
    expectedSource,
    observeSource: () => writeSnapshots.shift()!,
    writeReceipt: () => { receiptWritten = true; return "/tmp/stale-release-receipt.json"; },
    removeReceipt: () => { staleReceiptRemoved = true; },
  }), /source changed while the release receipt was being written: the working tree changed/);
  assert.equal(receiptWritten, true);
  assert.equal(staleReceiptRemoved, true, "a receipt invalidated during its atomic write is removed");

  receiptWritten = false;
  assert.throws(() => guardedReceiptWrite({
    expectedSource,
    observeSource: () => ({ ...expectedSource, commit: "c".repeat(40) }),
    writeReceipt: () => { receiptWritten = true; return "/tmp/never-written.json"; },
    removeReceipt: () => {},
  }), /source changed before receipt write: HEAD moved/);
  assert.equal(receiptWritten, false, "pre-write source drift cannot leave even a temporary passed receipt");
  assert.equal(gateEnvironment("test", { HUNCH_PRIVATE_DIR: "fixture-overlay" }, "empty-overlay").HUNCH_PRIVATE_DIR, "fixture-overlay");
  assert.equal(gateEnvironment("repository-index", { HUNCH_PRIVATE_DIR: "fixture-overlay" }, "empty-overlay").HUNCH_PRIVATE_DIR, "empty-overlay");
  assert.equal(gateEnvironment("architectural-conformance", { HUNCH_PRIVATE_DIR: "fixture-overlay" }, "empty-overlay").HUNCH_PRIVATE_DIR, "empty-overlay");

  const input = {
    package: { name: "@davesheffer/hunch", version: "1.9.0" },
    source: {
      commit: "a".repeat(40), commit_after: "a".repeat(40),
      clean: true, clean_before: true, clean_after: true, tag: "v1.9.0",
      tag_matches_version: true, tag_commit_matches: true,
    },
    environment: { node: "v22.0.0", platform: "linux", arch: "x64" },
    gates: RELEASE_GATES.map((gate) => ({ id: gate.id, command: gate.command, status: "passed" as const, exit_code: 0 })),
    context_errors: [],
    test_manifest: releaseTestManifest(),
    rehearsal: {
      package: {
        name: "@davesheffer/hunch", version: "1.9.0",
        shasum: "b".repeat(40), integrity: "sha512-Zml4dHVyZQ==", clean_install: true,
      },
      proofs: { p3: 5, authority_grants: 0 },
      isolation: {
        clean_home: true,
        network_proxies_unreachable_during_proof: true,
        repository_hooks_executed: false,
        active_worktrees_after_run: 1,
        transient_sessions_after_run: 0,
        clean_installed_cli_corpus_roundtrip: true,
      },
      privacy: { private_sentinel_in_public_home: false, private_sentinel_preserved_in_private_home: true },
      public_receipts: [],
    },
    matrix: passingMatrixReceipt(),
    rollback: {
      previous_version: "1.7.0",
      command: "npm install -g @davesheffer/hunch@1.7.0",
      emergency_demotion: "hunch policy demote <id> --actor <human> --reason <reason>",
      verified: true,
      source: "npm-registry",
      registry: "https://registry.npmjs.org/",
      published_versions_hash: `sha256:${"c".repeat(64)}`,
    },
  };
  const receipt = buildReleaseReceipt(input);
  assert.equal(receipt.result, "passed");
  assert.equal(receipt.candidate_ready, true);
  assert.equal(receipt.publish_ready, true);
  assert.equal(verifyReleaseReceipt(receipt), true);
  assert.deepEqual(buildReleaseReceipt(input), receipt, "identical release evidence produces an identical receipt");
  assert.equal(verifyReleaseReceipt({ ...receipt, publish_ready: false }), false, "receipt tampering is visible");
  const forged = rehashReceipt({
    ...receipt,
    package: { name: "evil", version: "9.9.9" },
    result: "passed",
    candidate_ready: true,
    publish_ready: true,
  });
  assert.equal(verifyReleaseReceipt(forged), false,
    "a content-consistent receipt is still rejected when its claimed result contradicts release semantics");

  const unverifiedRollback = buildReleaseReceipt({
    ...input,
    rollback: { ...input.rollback, verified: false },
  });
  assert.equal(unverifiedRollback.result, "failed");
  assert.equal(unverifiedRollback.candidate_ready, false, "a release without a registry-proven rollback cannot ship");
  assert.equal(verifyReleaseReceipt(unverifiedRollback), true,
    "authentic failed evidence remains content-addressed and inspectable");

  const movedTag = buildReleaseReceipt({
    ...input,
    source: { ...input.source, tag_commit_matches: false },
  });
  assert.equal(movedTag.publish_ready, false, "a matching tag name cannot publish when it points away from the receipt commit");

  const untaggedCandidate = buildReleaseReceipt({
    ...input,
    source: {
      ...input.source,
      tag: null,
      tag_matches_version: null,
      tag_commit_matches: null,
    },
  });
  assert.equal(untaggedCandidate.result, "passed");
  assert.equal(untaggedCandidate.candidate_ready, true, "CI and extension tags may reuse the complete root candidate proof");
  assert.equal(untaggedCandidate.publish_ready, false, "only an exact npm package tag can authorize npm publication");

  const movedHead = buildReleaseReceipt({
    ...input,
    source: { ...input.source, commit_after: "d".repeat(40) },
  });
  assert.equal(movedHead.result, "failed", "a gate run cannot certify a different HEAD than the candidate it tested");
  assert.equal(movedHead.candidate_ready, false, "a clean auto-commit after testing is still a source mutation");
  assert.equal(verifyReleaseReceipt(movedHead), true,
    "the failed content-addressed receipt preserves both sides of a detected HEAD move");

  const forgedCleanState = buildReleaseReceipt({
    ...input,
    source: { ...input.source, clean: true, clean_after: false },
  });
  assert.equal(forgedCleanState.result, "failed", "summary cleanliness must equal the bound before/after evidence");

  const missingRehearsal = buildReleaseReceipt({ ...input, rehearsal: null });
  assert.equal(missingRehearsal.result, "failed", "clean-install proof is mandatory release evidence");

  const dirty = buildReleaseReceipt({
    ...input,
    source: {
      ...input.source,
      clean: false,
      clean_before: false,
      clean_after: false,
      tag: null,
      tag_matches_version: null,
      tag_commit_matches: null,
    },
    matrix: passingMatrixReceipt(false),
  });
  assert.equal(dirty.result, "passed");
  assert.equal(dirty.candidate_ready, false);
  assert.equal(dirty.publish_ready, false);

  // --delegate-test (CI only): the test stage ran on shards, everything else here.
  const untagged = { ...input.source, tag: null, tag_matches_version: null, tag_commit_matches: null };
  const delegatedGates = input.gates.map((gate) => gate.id === "test" ? { ...gate, status: "delegated", exit_code: null } : gate);
  const partial = buildReleaseReceipt({ ...input, source: untagged, gates: delegatedGates });
  assert.equal(partial.result, "partial");
  assert.equal(partial.candidate_ready, false, "a gate that did not run the tests itself is never candidate-ready");
  assert.equal(partial.publish_ready, false);
  assert.equal(verifyReleaseReceipt(partial), true, "an authentic partial receipt self-verifies");
  assert.deepEqual(verifyDelegatedGateReceipt(partial, "a".repeat(40)), []);
  assert.ok(verifyDelegatedGateReceipt(partial, "b".repeat(40)).some((error: string) => /ran on commit/.test(error)));
  assert.equal(verifyReleaseReceipt({ ...partial, result: "passed" }), false, "a partial receipt cannot be relabelled passed");
  assert.ok(verifyDelegatedGateReceipt(untaggedCandidate, "a".repeat(40)).some((error: string) => /result is "passed", expected "partial"/.test(error)),
    "the shard verdict requires the delegated gate, not a full one");
  assert.ok(verifyDelegatedGateReceipt(unverifiedRollback, "a".repeat(40)).some((error: string) => /result is "failed"/.test(error)));
  const delegatedBuild = buildReleaseReceipt({
    ...input,
    source: untagged,
    gates: input.gates.map((gate) => gate.id === "core-build" ? { ...gate, status: "delegated", exit_code: null } : gate),
  });
  assert.equal(delegatedBuild.result, "failed", "only the test stage may be delegated");
  const delegatedBuildErrors: string[] = verifyDelegatedGateReceipt(delegatedBuild, "a".repeat(40));
  assert.ok(delegatedBuildErrors.some((error) => /stage core-build is "delegated"/.test(error)), delegatedBuildErrors.join("\n"));
  assert.ok(delegatedBuildErrors.some((error) => /test stage is "passed", expected "delegated"/.test(error)));
  const partialWithContextError = buildReleaseReceipt({ ...input, source: untagged, gates: delegatedGates, context_errors: ["test: HEAD moved"] });
  assert.equal(partialWithContextError.result, "failed", "a partial gate still fails closed on any context error");
  // The ci (24) verdict also pins the gate's Node line.
  const partialNode24 = buildReleaseReceipt({ ...input, environment: { ...input.environment, node: "v24.0.0" }, source: untagged, gates: delegatedGates });
  assert.deepEqual(verifyDelegatedGateReceipt(partialNode24, "a".repeat(40), { node: 24 }), []);
  assert.ok(verifyDelegatedGateReceipt(partial, "a".repeat(40), { node: 24 }).some((error: string) => /release gate ran on Node "v22\.0\.0", expected Node 24/.test(error)));

  // --test-proof (a tagged release): the suite passed earlier on this exact
  // commit, and the receipt carries the four shard manifests that show it.
  const commitA = "a".repeat(40);
  const wholeSuite = readdirSync("test").filter((name) => name.endsWith(".test.ts")).map((name) => `test/${name}`).sort((x, y) => x < y ? -1 : x > y ? 1 : 0);
  const proofShards = Array.from({ length: TEST_SHARD_TOTAL }, (_, offset) => ({
    schema: "hunch.test-shard.v1", shard: `${offset + 1}/${TEST_SHARD_TOTAL}`, index: offset + 1, total: TEST_SHARD_TOTAL, profile: "suite",
    commit: commitA, input: wholeSuite, selected: selectShard(wholeSuite, { index: offset + 1, total: TEST_SHARD_TOTAL }, "suite"),
    exit_code: 0, source_unchanged: true, node: "v24.1.0", platform: "linux",
  }));
  const proof = { schema: "hunch.test-shard.v1", run_id: "123", commit: commitA, manifests: proofShards };
  const provenGates = input.gates.map((gate) => gate.id === "test" ? { ...gate, status: "proven", exit_code: null } : gate);
  const proven = buildReleaseReceipt({ ...input, gates: provenGates, test_proof: proof });
  assert.equal(proven.result, "passed");
  assert.equal(proven.publish_ready, true, "a whole suite proven on the tagged commit may publish");
  assert.equal(verifyReleaseReceipt(proven), true);
  const altered = (change: Record<string, unknown>) => ({ ...proof, manifests: proofShards.map((shard, index) => index === 1 ? { ...shard, ...change } : shard) });
  const badProofs: Array<[string, unknown]> = [
    ["no proof", undefined],
    ["another commit", { ...proof, commit: "b".repeat(40) }],
    ["one shard from another commit", altered({ commit: "b".repeat(40) })],
    ["a failed shard", altered({ exit_code: 1 })],
    ["a missing shard", { ...proof, manifests: proofShards.slice(1) }],
    ["a shard twice", { ...proof, manifests: [proofShards[0], proofShards[0], proofShards[2], proofShards[3]] }],
    ["a shard that changed its sources", altered({ source_unchanged: false })],
    ["a shard that ran fewer files", altered({ selected: proofShards[1].selected.slice(1) })],
    ["another Node line", altered({ node: "v22.0.0" })],
    ["another split", altered({ profile: null })],
    ["another system", altered({ platform: "win32" })],
    ["a suite without one of today's files", { ...proof, manifests: proofShards.map((shard) => ({ ...shard, input: wholeSuite.slice(1), selected: selectShard(wholeSuite.slice(1), { index: shard.index, total: TEST_SHARD_TOTAL }, "suite") })) }],
    ["no run named", { ...proof, run_id: "" }],
  ];
  for (const [label, test_proof] of badProofs) {
    const refused = buildReleaseReceipt({ ...input, gates: provenGates, test_proof });
    assert.equal(refused.result, "failed", label);
    assert.equal(refused.publish_ready, false, label);
  }
  assert.equal(verifyReleaseReceipt(rehashReceipt({ ...proven, test_proof: altered({ exit_code: 1 }) })), false, "a proof changed afterwards is refused even with a fresh hash");
  assert.equal(buildReleaseReceipt({ ...input, test_proof: proof }).result, "failed", "a proof nobody used does not belong in a receipt");
  assert.equal(buildReleaseReceipt({ ...input, test_proof: proof, gates: provenGates.map((gate) => gate.id === "core-build" ? { ...gate, status: "proven", exit_code: null } : gate) }).result, "failed",
    "only the test stage may rest on an earlier run");
  assert.deepEqual(executeReleasePlan(RELEASE_GATES, (gate) => gate.id === "core-build" || gate.id === "test" ? { proven: true } : { exitCode: 0 }).map((result) => result.status),
    ["passed", "proven", "failed"]);
  assert.throws(() => validateReleaseContext({ packageVersion: "1.8.0", tag: "v1.8.0", tagCommitMatches: true, clean: true, allowDirty: false, delegateTest: true, testProof: "dir" }), /cannot be combined/);
  assert.throws(() => validateReleaseContext({ packageVersion: "1.8.0", tag: null, clean: true, allowDirty: true, testProof: "dir" }), /cannot be combined/);

  // The ci (24) verdict over a synthetic evidence tree, end to end.
  const evidence = mkdtempSync(join(tmpdir(), "hunch-release-gate-evidence-"));
  try {
    const commit = "a".repeat(40);
    const suite = readdirSync("test").filter((name) => name.endsWith(".test.ts")).map((name) => `test/${name}`);
    const write = (relativePath: string, value: unknown) => {
      mkdirSync(join(evidence, relativePath, ".."), { recursive: true });
      writeFileSync(join(evidence, relativePath), JSON.stringify(value, null, 2) + "\n");
    };
    const manifests = [1, 2, 3, 4].map((index) => ({
      schema: "hunch.test-shard.v1", shard: `${index}/4`, index, total: 4, commit,
      input: [...suite].sort((a, b) => a < b ? -1 : a > b ? 1 : 0),
      profile: "suite", selected: selectShard(suite, { index, total: 4 }, "suite"),
      exit_code: 0, source_unchanged: true, node: "v24.0.0", platform: "linux",
    }));
    manifests.forEach((manifest, offset) => write(`test-shard-node-24-${offset + 1}-${commit}/test-shard-manifest.json`, manifest));
    write(`constitution-release-gate-node-24-${commit}/release-gate.json`, partialNode24);
    const candidateBody = { schema: "hunch.npm-package-candidate.v1", commit, node: "v24.0.0", outcome: "success", manifest_sha256: `sha256:${"e".repeat(64)}` };
    write(`npm-package-candidate-node-24-${commit}/npm-package-candidate-receipt.json`,
      { ...candidateBody, content_hash: `sha256:${createHash("sha256").update(JSON.stringify(candidateBody)).digest("hex")}` });
    const verify = () => spawnSync(process.execPath, ["tooling/test-shard.mjs", "verify-node24", "--dir", evidence, "--commit", commit, "--total", "4"], { encoding: "utf8" });
    const accepted = verify();
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.match(accepted.stdout, new RegExp(`4 shards covered ${suite.length} test files`));
    write(`test-shard-node-24-2-${commit}/test-shard-manifest.json`, { ...manifests[1], selected: manifests[1].selected.slice(1) });
    const tampered = verify();
    assert.equal(tampered.status, 1, "a shard that skipped a file fails the verdict");
    assert.match(tampered.stderr, /ran a different file set|ran in no shard/);
    const usage = spawnSync(process.execPath, ["tooling/test-shard.mjs", "verify-node24", "--dir", evidence], { encoding: "utf8" });
    assert.equal(usage.status, 2);
  } finally {
    cleanupDir(evidence);
  }
});
