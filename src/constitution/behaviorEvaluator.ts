import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { headSha } from "../extractors/git.js";
import { canonicalHash } from "./canonical.js";
import { dependencySnapshotForCommit, materializeDependencySnapshot } from "./behaviorDependencies.js";
import { cleanupReplayWorktree, hasUnsafeReplayFilter, replayGitArgs } from "./replay.js";
import { hasUnsafeCheckoutAttributes } from "./safeCheckout.js";
import { replacementFreeExactCommit, replacementFreeGitEnvironment } from "./replacementFreeGit.js";
import {
  BEHAVIOR_POLICY_EVALUATOR,
  PolicyEvaluationSchema,
  type BehaviorExecution,
  type PolicyEvaluation,
  type PolicySpec,
} from "./schema.js";
import {
  NODE_TEST_REPORTER_SOURCE,
  exactNodeTestPattern,
  nodeTestInfrastructureError,
  nodeTestIsolationFlag,
  nodeTestReporterEvents,
} from "./nodeTestEvidence.js";
import {
  applyBehaviorWorkspace,
  BehaviorWorkspaceError,
  captureBehaviorWorkspace,
  type BehaviorWorkspaceKind,
  type BehaviorWorkspaceSnapshot,
} from "./behaviorWorkspace.js";

export interface BehaviorEvaluationOptions {
  commit?: string;
  selectedName?: string;
  workspace?: BehaviorWorkspaceKind;
}

function behaviorEnvironment(home: string, gitConfig: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "SystemRoot", "WINDIR", "TMPDIR", "TMP", "TEMP"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return {
    ...env,
    HOME: home,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    HUNCH_PRIVATE_DIR: "",
    HUNCH_SYNTH_PROVIDER: "deterministic",
    CI: "1",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
  };
}

function behaviorWorkspaceCaptureEnvironment(home: string, gitConfig: string): NodeJS.ProcessEnv {
  const env = behaviorEnvironment(home, gitConfig);
  if (process.env.GIT_INDEX_FILE) env.GIT_INDEX_FILE = process.env.GIT_INDEX_FILE;
  return env;
}

function sourceAt(root: string, commit: string, file: string): string | null {
  try {
    return execFileSync("git", ["-C", root, "show", `${commit}:${file}`], {
      encoding: "utf8",
      env: replacementFreeGitEnvironment(),
      maxBuffer: 10 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

function evaluation(
  policy: PolicySpec,
  commit: string,
  execution: Omit<BehaviorExecution, "execution_hash">,
  result: PolicyEvaluation["result"],
  explanation: string,
): PolicyEvaluation {
  const executionHash = canonicalHash(execution);
  const behavior: BehaviorExecution = { ...execution, execution_hash: executionHash };
  const repository = behavior.workspace
    ? { base: commit, head: `${behavior.workspace.kind}:${behavior.workspace.snapshot_hash}`, graph_hash: executionHash }
    : { head: commit, graph_hash: executionHash };
  const body = {
    policy_id: policy.id,
    policy_revision: policy.revision,
    result,
    evaluator: { ...BEHAVIOR_POLICY_EVALUATOR },
    repository,
    matches: [{ file: behavior.test.file, symbol: behavior.test.name }],
    explanation,
    evidence_refs: [...policy.evidence],
    behavior,
  };
  return PolicyEvaluationSchema.parse({ ...body, deterministic_hash: canonicalHash(body) });
}

export function evaluateExecutableBehaviorPolicy(
  root: string,
  policy: PolicySpec,
  opts: BehaviorEvaluationOptions = {},
): PolicyEvaluation {
  if (policy.assertion.kind !== "executable-behavior") {
    throw new Error(`policy ${policy.id} is not an executable-behavior policy`);
  }
  const assertion = policy.assertion;
  if (opts.commit && opts.workspace) throw new Error("executable behavior evaluation accepts either a commit or a workspace snapshot, not both");
  const commit = opts.commit ?? headSha(root);
  const selectedName = opts.selectedName ?? assertion.test.name;
  let workspace: BehaviorWorkspaceSnapshot | undefined;
  if (opts.workspace && /^[a-f0-9]{40}$/.test(commit)) {
    const probe = mkdtempSync(join(tmpdir(), "hunch-behavior-workspace-probe-"));
    const env = behaviorWorkspaceCaptureEnvironment(probe, join(probe, "global.gitconfig"));
    try {
      writeFileSync(join(probe, "global.gitconfig"), "");
      workspace = captureBehaviorWorkspace(root, commit, opts.workspace, env);
    } catch (error) {
      const code = error instanceof BehaviorWorkspaceError ? error.code : "workspace-snapshot-failed";
      const failed = {
        commit,
        test: { file: assertion.test.file, name: selectedName, source_hash: assertion.test.source_hash },
        runner: assertion.runner,
        exit_code: null,
        selected_event: null,
        error_code: code,
      } as const;
      return evaluation(policy, commit, failed, "error", `executable behavior ${opts.workspace} workspace snapshot failed (${code})`);
    } finally {
      rmSync(probe, { recursive: true, force: true });
    }
  }
  const baseExecution = {
    commit: /^[a-f0-9]{40}$/.test(commit) ? commit : "0".repeat(40),
    ...(workspace ? { workspace: workspace.metadata } : {}),
    test: { file: assertion.test.file, name: selectedName, source_hash: assertion.test.source_hash },
    runner: assertion.runner,
    exit_code: null,
    selected_event: null,
  } as const;
  if (!/^[a-f0-9]{40}$/.test(commit) || replacementFreeExactCommit(root, commit) !== commit) {
    return evaluation(policy, baseExecution.commit, { ...baseExecution, error_code: "commit-ref-unresolved" }, "error", "executable behavior commit does not resolve");
  }
  const source = sourceAt(root, assertion.test.source_commit, assertion.test.file);
  if (source == null || canonicalHash(source) !== assertion.test.source_hash) {
    return evaluation(policy, commit, { ...baseExecution, commit, error_code: "test-source-hash-mismatch" }, "error", "pinned behavior test source does not match its exact commit/hash binding");
  }
  if (workspace?.metadata.files.some((file) => file === "package.json" || file === "package-lock.json")) {
    return evaluation(policy, commit, { ...baseExecution, commit, error_code: "workspace-dependency-input-changed" }, "error", "workspace dependency inputs changed; provision an exact dependency snapshot after commit");
  }
  const dependency = dependencySnapshotForCommit(root, commit, assertion.dependency_snapshot_ids);
  if (!dependency) {
    // Two different situations hid behind one message (fnd_b421b3f7ab): a machine
    // that never built the snapshot cache, and a policy whose pinned snapshots no
    // longer match the commit's dependency inputs. Name each with its recovery;
    // both stay `error`, never a coerced pass.
    if (!existsSync(join(root, ".hunch-cache", "behavior-deps"))) {
      return evaluation(policy, commit, { ...baseExecution, commit, error_code: "dependency-snapshot-cache-absent" }, "error",
        "no dependency snapshot cache exists on this machine (.hunch-cache/behavior-deps); executable behavior is unevaluated here, not failed — Hunch no longer builds these snapshots: copy .hunch-cache/behavior-deps from a machine that has them, or retire the policy (hunch policy retire <id>)");
    }
    return evaluation(policy, commit, { ...baseExecution, commit, error_code: "dependency-snapshot-unavailable" }, "error",
      `no unique exact dependency snapshot matches this commit's package.json/package-lock.json among the policy's pinned ids (${assertion.dependency_snapshot_ids.join(", ")}); restore the exact pinned cache first. If the dependencies changed, this policy can no longer be evaluated, because Hunch no longer builds new snapshots: retire it (hunch policy retire <id>) and record the rule another way`);
  }

  const session = mkdtempSync(join(tmpdir(), "hunch-behavior-policy-"));
  const hooks = join(session, "hooks-disabled");
  const gitConfig = join(session, "global.gitconfig");
  const checkout = join(session, "checkout");
  const reporter = join(session, "reporter.mjs");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(gitConfig, "");
  writeFileSync(reporter, NODE_TEST_REPORTER_SOURCE);
  const env = behaviorEnvironment(session, gitConfig);
  let added = false;
  let result: PolicyEvaluation;
  try {
    if (hasUnsafeReplayFilter(root, env)) {
      result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: "unsafe-local-filter-config" }, "error", "repository has an unsafe local Git content filter");
    } else if (hasUnsafeCheckoutAttributes(root, commit, env, { allowDisabledLfs: true })) {
      result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: "unsafe-checkout-attributes" }, "error", "repository has checkout attributes that could transform or merge exact source bytes");
    } else {
      execFileSync("git", replayGitArgs(root, hooks, ["worktree", "add", "--detach", "--force", checkout, commit]), {
        env,
        timeout: assertion.timeout_ms,
        stdio: "ignore",
      });
      added = true;
      if (workspace) applyBehaviorWorkspace(root, checkout, workspace, env);
      materializeDependencySnapshot(dependency, join(checkout, "node_modules"));
      const testFile = join(checkout, assertion.test.file);
      mkdirSync(dirname(testFile), { recursive: true });
      writeFileSync(testFile, source);
      const common = [
        "--test",
        nodeTestIsolationFlag(),
        `--test-name-pattern=${exactNodeTestPattern(selectedName)}`,
        `--test-reporter=${pathToFileURL(reporter).href}`,
        "--test-reporter-destination=stdout",
        assertion.test.file,
      ];
      const args = assertion.runner === "node-test"
        ? common
        : [join(checkout, "node_modules", "tsx", "dist", "cli.mjs"), ...common];
      const run = spawnSync(process.execPath, args, {
        cwd: checkout,
        env,
        encoding: "utf8",
        timeout: assertion.timeout_ms,
        maxBuffer: 2 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
      });
      const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
      const matches = nodeTestReporterEvents(run.stdout ?? "")
        .filter((event) => event.name === selectedName && !event.skip && !event.todo);
      const exitCode = run.status ?? null;
      const execution = {
        ...baseExecution,
        commit,
        dependency_snapshot_id: dependency.snapshot.id,
        exit_code: exitCode,
        selected_event: matches.length === 1 ? (matches[0]!.type === "test:pass" ? "passed" as const : "failed" as const) : null,
      };
      if (run.error) {
        const code = (run.error as NodeJS.ErrnoException).code === "ETIMEDOUT" ? "timeout" : "runner-failed";
        result = evaluation(policy, commit, { ...execution, error_code: code }, "error", `executable behavior runner ${code}`);
      } else if (run.signal) {
        result = evaluation(policy, commit, { ...execution, error_code: "runner-signaled" }, "error", `executable behavior runner exited by ${run.signal}`);
      } else if (matches.length === 0) {
        const infrastructure = nodeTestInfrastructureError(output) ?? "selected-test-not-executed";
        result = evaluation(policy, commit, { ...execution, error_code: infrastructure }, "error", `exact selected test produced no executed pass/fail event (${infrastructure})`);
      } else if (matches.length > 1) {
        result = evaluation(policy, commit, { ...execution, error_code: "selected-test-ambiguous" }, "error", "exact selected test name produced multiple executed events");
      } else if (matches[0]!.type === "test:pass" && exitCode === 0) {
        result = evaluation(policy, commit, execution, "satisfied", `exact selected executable behavior test passed${opts.workspace ? ` in ${opts.workspace} workspace snapshot` : ""}`);
      } else if (matches[0]!.type === "test:fail" && exitCode !== 0) {
        result = evaluation(policy, commit, execution, "violated", `exact selected executable behavior test failed${opts.workspace ? ` in ${opts.workspace} workspace snapshot` : ""}`);
      } else {
        result = evaluation(policy, commit, { ...execution, error_code: "runner-outcome-inconsistent" }, "error", "selected test event and runner exit code disagree");
      }
    }
  } catch (error) {
    const code = error instanceof BehaviorWorkspaceError
      ? error.code
      : (error as NodeJS.ErrnoException).code === "ETIMEDOUT" ? "timeout" : added ? "runner-setup-failed" : "worktree-create-failed";
    result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: code }, "error", `executable behavior evaluation failed during isolated setup (${code})`);
  } finally {
    if (added && cleanupReplayWorktree(root, hooks, env, session, checkout)) {
      result = evaluation(policy, commit, { ...baseExecution, commit, dependency_snapshot_id: dependency.snapshot.id, error_code: "worktree-cleanup-failed" }, "error", "executable behavior worktree cleanup failed");
    } else if (!added) {
      rmSync(session, { recursive: true, force: true });
    }
  }
  return result!;
}
