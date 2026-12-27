import { sharedPersonEnv, cleanupDir, writeLocalPointer } from "./fixtures.js";
// The CLI refuses person-only rule actions without a person; these tests act as one.
Object.assign(process.env, sharedPersonEnv());
/**
 * Records earlier releases wrote and this one no longer does: trial plans, case banks and runs,
 * drafts made from corrections, and rules that run one regression test. They must keep loading,
 * stay untouched on disk, and an active one must keep being evaluated or fail visibly.
 * constitution-legacy-records.json was written by the last release that still had that code.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { behaviorAttestation, writeBehaviorAttestation, writeDependencySnapshot } from "./behavior-fixtures.js";
import { buildCorrectionConstraint } from "../src/core/correction.js";
import { policyEscalations } from "../src/core/escalations.js";
import { hunchPaths } from "../src/core/paths.js";
import { shortHash } from "../src/core/ids.js";
import type { Decision } from "../src/core/types.js";
import { indexRepo } from "../src/extractors/indexer.js";
import { ensureGitignore } from "../src/integrations/gitignore.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { canonicalHash, canonicalJson, policySemanticHash } from "../src/constitution/canonical.js";
import { policyBlocks, policyIsActive } from "../src/constitution/evaluator.js";
import { approvePolicy } from "../src/constitution/lifecycle.js";
import { nodeTestInfrastructureError } from "../src/constitution/nodeTestEvidence.js";
import { PolicySpecSchema, type PolicySpec } from "../src/constitution/schema.js";
import { ConstitutionService } from "../src/constitution/service.js";
import { directConflict } from "../src/constitution/structural.js";

const NOW = "2026-07-10T10:00:00.000Z";
const LEGACY = JSON.parse(readFileSync(new URL("./constitution-legacy-records.json", import.meta.url), "utf8")) as
  Record<"public" | "private", Record<string, Record<string, unknown>>>;
const legacy = (home: "public" | "private", kind: string): Record<string, unknown>[] =>
  Object.entries(LEGACY[home]).filter(([file]) => file.startsWith(`${kind}/`)).map(([, record]) => record);
const correctionDraft = (): PolicySpec => PolicySpecSchema.parse(legacy("public", "policies")[0]);

const FORBIDDEN = 'import axios from "axios";\nexport function listOrders(u){ return axios.get(u); }\n';
const CLEAN = 'import { fetchOrders } from "../services/orders.js";\nexport function listOrders(u){ return fetchOrders(u); }\n';

function repo(apiBody = CLEAN, opts: { private?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "hunch-records-"));
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file: string, body: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body);
  };
  const commit = (message: string): string => { git("add", "-A"); git("commit", "-qm", message); return git("rev-parse", "HEAD"); };
  git("init", "-q");
  git("config", "maintenance.auto", "false");
  git("config", "gc.auto", "0");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test Human");
  writeFileSync(join(root, ".git/info/exclude"), "overlay/\n");
  write("src/services/orders.ts", "export function fetchOrders(u){ return u; }\n");
  write("src/api/orders.ts", apiBody);
  commit("fixture: orders");
  git("checkout", "-q", "-b", "feat/test"); // public memory auto-commits skip the default branch
  const privateRoot = join(root, "overlay/.hunch");
  if (opts.private) {
    mkdirSync(privateRoot, { recursive: true });
    execFileSync("git", ["init", "-q", dirname(privateRoot)]);
    writeLocalPointer(root, { privateDir: privateRoot, autoCommit: false, mode: "private" });
  }
  const env = { ...process.env, HUNCH_PRIVATE_DIR: opts.private ? privateRoot : "", HUNCH_SYNTH_PROVIDER: "deterministic", NO_COLOR: "1" };
  return {
    root, privateRoot, git, write, commit, env,
    open: (): HunchStore => { const store = new HunchStore(hunchPaths(root)); store.json.ensureDirs(); return store; },
    cli: (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env, encoding: "utf8" }),
    cleanup: () => cleanupDir(root),
  };
}

function writeLegacy(home: "public" | "private", dir: string): Map<string, string> {
  const written = new Map<string, string>();
  for (const [file, record] of Object.entries(LEGACY[home])) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    const body = `${JSON.stringify(record, null, 2)}\n`;
    writeFileSync(path, body);
    written.set(path, body);
  }
  return written;
}

const correction = (rule = "never import axios", dep = "axios") => buildCorrectionConstraint({
  vouched: true, rule, scope_hint_file: "src/api/orders.ts", severity: "blocking", knownDeps: [dep],
}, NOW);

test("records of the removed trial and of drafted corrections load without loss and stay byte-identical", { timeout: 240_000 }, () => {
  const f = repo(CLEAN, { private: true });
  try {
    f.open().close();
    const files = new Map([...writeLegacy("public", join(f.root, ".hunch")), ...writeLegacy("private", f.privateRoot)]);
    const store = f.open();
    try {
      const service = new ConstitutionService(store, f.root);
      const homes = [["public", { publicOnly: true }], ["private", { privateOnly: true }]] as const;
      for (const [home, opts] of homes) {
        const loaded: Record<string, unknown[]> = {
          policies: service.repository.listPolicies(opts),
          proofs: service.repository.listProofs(opts),
          plans: service.repository.listPlans(opts),
          evidence: service.repository.listEvidence(opts),
          shadow: service.repository.listShadowEvaluations(opts),
        };
        for (const [kind, records] of Object.entries(loaded)) {
          const byId = (list: Array<Record<string, unknown>>) => canonicalJson([...list].sort((a, b) => String(a.id) < String(b.id) ? -1 : 1));
          assert.equal(byId(records as never), byId(legacy(home, kind)), `${home} ${kind} load whole`);
        }
      }
      for (const corpus of legacy("private", "corpora") as Array<{ policy_id: string }>) {
        assert.equal(canonicalJson(service.repository.getCorpus(corpus.policy_id, { privateOnly: true })), canonicalJson(corpus));
      }
      assert.equal(service.behaviorAttestations.list().length, legacy("private", "behavior-attestations").length);
    } finally {
      store.close();
    }
    for (const args of [
      ["index"], ["policy", "list"], ["policy", "evaluate", "--json"], ["check", "--working"],
      ["constitution", "bootstrap", "--history"], ["drift"], ["doctor"],
    ]) {
      const run = f.cli(...args);
      assert.notEqual(run.status, null, `hunch ${args.join(" ")} finishes`);
      assert.doesNotMatch(`${run.stdout}${run.stderr}`, /ZodError|Cannot read prop|is not a function/, `hunch ${args.join(" ")}`);
    }
    const list = f.cli("policy", "list");
    assert.equal(list.status, 0, list.stderr);
    for (const policy of [...legacy("public", "policies"), ...legacy("private", "policies")]) assert.match(list.stdout, new RegExp(String(policy.id)));
    for (const [file, body] of files) assert.equal(readFileSync(file, "utf8"), body, `${file} is untouched`);
  } finally {
    f.cleanup();
  }
});

test("a draft made from a correction can never be activated, and a forced one fails visibly", () => {
  const f = repo();
  const store = f.open();
  try {
    writeLegacy("public", join(f.root, ".hunch"));
    const service = new ConstitutionService(store, f.root);
    const draft = correctionDraft();
    assert.equal(draft.state, "proposed");
    assert.throws(
      () => PolicySpecSchema.parse({ ...draft, ir_version: 1 }),
      /source-gated correction policies require Policy IR v3/i,
      "an older reader refuses it instead of bypassing the gate",
    );
    assert.throws(() => service.approve(draft.id, "advisory", "human:test-owner", { now: "2026-07-10T12:01:00.000Z" }), /cannot activate/i);
    const card = service.card(draft.id, { publicOnly: true });
    assert.equal(card.authority.eligible_for_human_blocking_approval, false);
    assert.ok(card.actions.some((action) => /activation is mechanically blocked/i.test(action)));
    const escalation = policyEscalations([{ ...draft, last_action: draft.audit.at(-1)?.action ?? null }])[0]!;
    assert.match(escalation.resolution, /policy retire/i);
    assert.doesNotMatch(escalation.resolution, /policy accept/i);
    assert.equal(directConflict(draft, PolicySpecSchema.parse({
      ...draft,
      id: "pol_aaaaaaaaaa",
      assertion: { ...draft.assertion, kind: "reaches" },
      scope: { ...draft.scope, paths: ["src/**"] },
    })), true, "an exact file overlaps a conflicting incumbent glob");

    const authority = { kind: "human" as const, actor: "human:test-owner", event: "tampered-lifecycle-fixture", at: "2026-07-10T12:01:00.000Z" };
    const advisory = PolicySpecSchema.parse({ ...draft, state: "active_advisory", authority, activation_gate: null });
    service.repository.putPolicy(advisory);
    const advisoryResult = service.evaluate({ id: advisory.id })[0]!;
    assert.equal(advisoryResult.blocks, false);
    assert.match(advisoryResult.gate_error ?? "", /missing its required activation gate/i);
    assert.equal(policyIsActive(advisory), false, "a serialized gate bypass is excluded from active advisory evaluation");
    const activeAdvisory = service.evaluate({ activeOnly: true, publicOnly: true });
    assert.equal(activeAdvisory.length, 1, "persisted active-state errors stay visible to active-only adapters");
    assert.equal(activeAdvisory[0]?.strict_error, false, "an advisory configuration error is visible but cannot block");
    assert.match(activeAdvisory[0]?.gate_error ?? "", /missing its required activation gate/i);

    const blocking = PolicySpecSchema.parse({ ...draft, state: "active_blocking", severity: "blocking", authority });
    service.repository.putPolicy(blocking);
    const blockingResult = service.evaluate({ id: blocking.id })[0]!;
    assert.equal(blockingResult.blocks, false);
    assert.equal(blockingResult.strict_error, true);
    assert.match(blockingResult.gate_error ?? "", /cannot activate/i);
    assert.equal(policyBlocks(blocking, blockingResult.evaluation), false, "direct block calculation also rechecks the activation gate");
    assert.equal(policyIsActive(blocking), false);
    const activeBlocking = service.evaluate({ activeOnly: true, publicOnly: true });
    assert.equal(activeBlocking.length, 1);
    assert.equal(activeBlocking[0]?.strict_error, true, "strict adapters fail closed on persisted invalid blocking state");

    service.retire(draft.id, "human:test-owner", "Drop the draft.");
    assert.equal(service.get(draft.id).state, "retired", "a person can drop it");
  } finally {
    store.close();
    f.cleanup();
  }
});

/** A rule that runs one regression test, as an earlier release stored it, over a real bad→good history. */
function behaviorPolicyRepo() {
  const f = repo(CLEAN, { private: true });
  const name = "guarded path validates behavior (exact)";
  f.write("package.json", JSON.stringify({ name: "behavior-fixture", version: "1.0.0", type: "module" }));
  f.write("package-lock.json", JSON.stringify({
    name: "behavior-fixture", version: "1.0.0", lockfileVersion: 3, requires: true,
    packages: { "": { name: "behavior-fixture", version: "1.0.0" } },
  }));
  f.write("src/guard.mjs", "export function guarded(){ return false; }\n");
  const bad = f.commit("fixture: behavior baseline");
  f.write("src/guard.mjs", "export function verify(){ return true; }\nexport function guarded(){ return verify(); }\n");
  const testSource = [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    'import { guarded } from "../src/guard.mjs";',
    `test("${name}", () => assert.equal(guarded(), true));`,
    "",
  ].join("\n");
  f.write("test/guard.test.mjs", testSource);
  const good = f.commit("fix: guarded path validates behavior");
  const snapshot = writeDependencySnapshot(f.root, good);
  const attestation = behaviorAttestation(good, [snapshot.id]);
  writeBehaviorAttestation(f.privateRoot, attestation);

  const base = legacy("private", "policies").find((record) => record.state === "proposed")!;
  const policy = PolicySpecSchema.parse({
    ...base,
    id: "pol_bbbbbbbbbb",
    revision: 1,
    state: "compiled",
    proof: null,
    audit: [],
    scope: { repos: [], paths: [], components: [] },
    assertion: {
      kind: "executable-behavior",
      test: { file: "test/guard.test.mjs", name, source_commit: good, source_hash: canonicalHash(testSource) },
      runner: "node-test",
      attestation: {
        id: attestation.id, content_hash: attestation.content_hash,
        candidate_id: attestation.candidate_id, candidate_hash: attestation.candidate_hash,
        replay_id: attestation.replay_id, replay_hash: attestation.replay_hash,
      },
      dependency_snapshot_ids: [snapshot.id],
      timeout_ms: 30_000,
    },
  });
  const corpusBody = {
    policy_id: policy.id,
    policy_hash: policySemanticHash(policy),
    repository: (legacy("private", "corpora")[0] as { repository: string }).repository,
    data_class: "private" as const,
    known_bad: [{ kind: "commit" as const, ref: bad, label: "before the fix", expected: "violated" as const }],
    known_good: [{
      kind: "commit" as const, ref: good, label: "the fix", expected: "satisfied" as const,
      attestation: { actor: "human:test", reason: "The regression test proves the behavior." },
    }],
  };
  return { ...f, bad, good, policy, attestation, corpusBody };
}

test("a rule that runs one regression test is still proved, activated, evaluated, and bound to the person's choice", { timeout: 240_000 }, () => {
  const f = behaviorPolicyRepo();
  const store = f.open();
  try {
    indexRepo(store, f.root, { churn: false });
    const service = new ConstitutionService(store, f.root);
    service.repository.putPolicy(f.policy, { private: true });
    const legacyCorpus = legacy("private", "corpora")[0]!;
    assert.deepEqual(Object.keys(legacyCorpus).sort(), ["id", "content_hash", "created_at", ...Object.keys(f.corpusBody)].sort());
    const hash = canonicalHash(f.corpusBody);
    service.repository.putCorpus({ id: `corpus_${shortHash(hash)}`, content_hash: hash, ...f.corpusBody, created_at: NOW } as never, f.policy.id);

    assert.throws(() => PolicySpecSchema.parse({ ...f.policy, ir_version: 1 }), /Policy IR v2/i);
    assert.throws(() => PolicySpecSchema.parse({
      ...f.policy,
      assertion: { ...f.policy.assertion, runner: "shell-command", argv: ["sh", "-c", "true"] },
    }), /Invalid option/i, "Policy IR rejects arbitrary behavior command arrays");

    const { policy, proof } = service.prove(f.policy.id, { now: "2026-07-11T20:30:00.000Z" });
    assert.equal(policy.state, "proposed");
    assert.equal(proof.proof_class, "P3");
    assert.equal(proof.current.satisfied, 1);
    assert.equal(proof.known_bad.violated, 1);
    assert.equal(proof.known_good.satisfied, 1);
    assert.equal(proof.mutation_receipts.find((receipt) => receipt.kind === "primary")?.passed, true);
    assert.equal(proof.mutation_receipts.find((receipt) => receipt.kind === "control")?.error_code, "selected-test-not-executed");
    assert.equal(proof.mutation_controls.failed, 0);
    assert.equal(proof.project_checks.required_for_evaluator_sensitivity, true);
    assert.throws(
      () => approvePolicy(policy, proof, "advisory", "human:reviewer", "2026-07-11T20:30:30.000Z"),
      /current exact selected human attestation/i,
      "the low-level lifecycle cannot activate executable behavior without repository attestation validation",
    );
    assert.equal(service.evaluate({ id: policy.id })[0]?.evaluation.result, "satisfied");

    const satisfied = service.recordShadow(policy.id, { now: "2026-07-11T20:30:40.000Z", latencyMs: 1 });
    assert.equal(satisfied.evaluation.result, "satisfied");
    assert.equal(service.shadowReport(policy.id, { minApplicable: 0 }, { privateOnly: true }).counts.total, 1);
    f.git("checkout", "-q", f.bad);
    const early = service.recordShadow(policy.id, { now: "2026-07-11T20:30:41.000Z", latencyMs: 1 });
    f.git("checkout", "-q", "feat/test");
    assert.equal(early.evaluation.result, "violated", "raw pre-policy evidence remains append-only and inspectable");
    const report = service.shadowReport(policy.id, { minApplicable: 0 }, { privateOnly: true });
    assert.equal(report.counts.total, 1, "commits before the policy's fixing commit never enter its precision denominator");
    assert.equal(report.evaluations.length, 2, "the excluded raw observation remains in the audit view");

    f.write("src/guard.mjs", "export function guarded(){ return false; }\n");
    const workingShadow = f.cli("policy", "shadow", policy.id, "--record");
    assert.equal(workingShadow.status, 0, workingShadow.stderr);
    assert.match(workingShadow.stdout, /recorded .*: violated on sha1:/, "CLI shadow recording executes the dirty working snapshot");
    assert.equal(service.shadowReport(policy.id, { minApplicable: 0 }, { privateOnly: true }).counts.total, 2,
      "working receipts score against their real base commit instead of a pseudo-head Git error");
    f.git("checkout", "-q", "--", "src/guard.mjs");

    const approved = service.approve(policy.id, "blocking", "human:reviewer", { now: "2026-07-11T20:40:00.000Z" });
    assert.equal(approved.state, "active_blocking");
    const healthy = service.evaluate({ activeOnly: true })[0]!;
    assert.equal(healthy.evaluation.result, "satisfied");
    assert.equal(healthy.strict_error, false);
    f.write("src/guard.mjs", "export function guarded(){ return false; }\n");
    const broken = f.cli("check", "--working", "--strict");
    assert.equal(broken.status, 1, "an active blocking rule still blocks its regression");
    assert.match(broken.stdout, /pol_bbbbbbbbbb \[active_blocking\] violated/);
    f.git("checkout", "-q", "--", "src/guard.mjs");

    // The packages it ran against are gone: Hunch can't rebuild them, and must say so instead of passing.
    cleanupDir(join(f.root, ".hunch-cache", "behavior-deps"));
    const stranded = service.evaluate({ activeOnly: true })[0]!;
    assert.equal(stranded.evaluation.result, "error");
    assert.equal(stranded.strict_error, true);
    assert.equal(stranded.evaluation.behavior?.error_code, "dependency-snapshot-cache-absent");
    assert.match(stranded.evaluation.explanation, /hunch policy retire/);
    const strandedCheck = f.cli("check", "--working", "--strict");
    assert.equal(strandedCheck.status, 1, "a blocking rule that can't be evaluated never passes silently");
    assert.match(`${strandedCheck.stdout}${strandedCheck.stderr}`, /pol_bbbbbbbbbb/);

    writeBehaviorAttestation(f.privateRoot, behaviorAttestation(f.good, f.attestation.dependency_snapshot_ids, {
      disposition: "rejected", supersedes: f.attestation.id, reason: "The selected meaning was corrected.",
    }));
    assert.match(service.evaluate({ id: policy.id })[0]?.gate_error ?? "", /not bound to a current exact selected human attestation/i,
      "a withdrawn choice stops the rule visibly");

    const file = join(f.privateRoot, "behavior-attestations", `${f.attestation.id}.json`);
    writeFileSync(file, readFileSync(file, "utf8").replace(f.attestation.reason, "tampered in place"));
    assert.throws(() => service.behaviorAttestations.list(), /content hash mismatch/i);
  } finally {
    store.close();
    f.cleanup();
  }
});

test("a missing package in a test run is an infrastructure error, a failed assertion is not", () => {
  assert.equal(nodeTestInfrastructureError("Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'legacy-db'"), "dependency-snapshot-unavailable");
  assert.equal(nodeTestInfrastructureError("Error: Could not locate the bindings file"), "dependency-snapshot-unavailable");
  assert.equal(nodeTestInfrastructureError("AssertionError: expected true"), null);
});

test("public writers refuse private policy, plan, proof and evidence", () => {
  const f = repo(CLEAN, { private: true });
  const store = f.open();
  try {
    writeLegacy("private", f.privateRoot);
    const service = new ConstitutionService(store, f.root);
    const policy = service.list({ privateOnly: true })[0]!;
    const plan = service.repository.listPlans({ privateOnly: true }).find((item) => item.policy_id === policy.id)!;
    const proof = service.proof(policy.proof!, { privateOnly: true });
    const evidence = { ...legacy("public", "evidence")[0]!, data_class: "private" };
    assert.throws(() => service.repository.putPlan(plan, policy.id, { public: true }), /refusing to write private proof plan/i);
    assert.throws(() => service.repository.putProof(proof, policy.id, { public: true }), /refusing to write private proof/i);
    assert.throws(() => service.repository.putEvidence(evidence as never, { public: true }), /refusing to write private evidence/i);
    assert.equal(canonicalJson({
      policies: service.list({ publicOnly: true }),
      evidence: service.repository.listEvidence({ publicOnly: true }),
      plans: service.repository.listPlans({ publicOnly: true }),
      proofs: service.repository.listProofs({ publicOnly: true }),
    }), '{"evidence":[],"plans":[],"policies":[],"proofs":[]}');
  } finally {
    store.close();
    f.cleanup();
  }
});

test("a public correction may not name a decision that exists only in the private overlay", async () => {
  const f = repo(CLEAN, { private: true });
  let client: Client | null = null;
  try {
    const store = f.open();
    store.putPrivate("decisions", {
      id: "dec_private_transport", title: "PRIVATE_SOURCE_SENTINEL", topic: "private.transport", status: "accepted",
      context: "c", decision: "d", consequences: [], alternatives_rejected: [], rejected_tripwires: [],
      related_components: [], related_files: [], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
      valid_from: NOW, valid_to: null, retired: { symbols: [], deps: [] }, conformance: [],
      provenance: { source: "human_confirmed", confidence: 1, evidence: ["fixture"] }, date: NOW,
    } as Decision);
    store.close();
    client = new Client({ name: "correction-private-source-test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: hunchCliArgs("mcp"), cwd: f.root, env: { ...f.env, HUNCH_PRIVATE_DIR: "" } as Record<string, string> }));
    const input = { rule: "never import got", scope_hint_file: "src/api/orders.ts", severity: "blocking" as const, source_decision: "dec_private_transport" };
    const rejected = await client.callTool({ name: "hunch_record_correction", arguments: input });
    const text = (rejected.content as Array<{ text: string }>)[0]!.text;
    assert.match(text, /Refusing to record public correction/i);
    assert.match(text, /exists only in the private overlay/i);
    const verify = f.open();
    assert.equal(verify.json.get("constraints", buildCorrectionConstraint(input, NOW).id), undefined);
    verify.close();
  } finally {
    if (client) await client.close();
    f.cleanup();
  }
});

test("a correction is an enforced rule at once, and neither index nor sync drafts a policy from it", async () => {
  const f = repo(FORBIDDEN);
  let client: Client | null = null;
  try {
    f.write("package.json", JSON.stringify({ dependencies: { axios: "1.0.0" } }));
    f.commit("fixture: declare axios");
    client = new Client({ name: "correction-test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: hunchCliArgs("mcp"), cwd: f.root, env: f.env as Record<string, string> }));
    const capture = await client.callTool({
      name: "hunch_record_correction",
      arguments: { rule: "never import axios", scope_hint_file: "src/api/orders.ts", severity: "blocking", rationale: "Direct HTTP clients bypass the shared transport controls." },
    });
    await client.close();
    client = null;
    const text = (capture.content as Array<{ text: string }>)[0]!.text;
    assert.doesNotMatch(text, /REVIEW PENDING|retries this/);
    const id = text.match(/constraint (con_[a-f0-9]+)/)?.[1];
    assert.ok(id, text);
    const confirm = f.cli("review", "--confirm", id, "--severity", "blocking");
    assert.equal(confirm.status, 0, `${confirm.stdout}${confirm.stderr}`);

    f.write("src/api/orders.ts", CLEAN);
    f.commit("fix: remove direct axios import");
    assert.equal(f.cli("index").status, 0);
    assert.equal(f.cli("sync", "HEAD", "--quiet", "--no-commit").status, 0);
    for (const kind of ["policies", "plans", "proofs", "evidence", "corpora"]) {
      assert.deepEqual(existsSync(join(f.root, ".hunch", kind)) ? readdirSync(join(f.root, ".hunch", kind)) : [], [], `no ${kind} appear`);
    }

    f.write("src/api/orders.ts", FORBIDDEN);
    const check = f.cli("check", "--working", "--strict");
    assert.equal(check.status, 1, `the rule blocks a change that breaks it:\n${check.stdout}`);
    assert.match(check.stdout, new RegExp(id));
  } finally {
    if (client) await client.close();
    f.cleanup();
  }
});

test("sync folds capture, graph, and grounding into one clean memory commit", () => {
  const f = repo(FORBIDDEN);
  try {
    f.write("AGENTS.md", "# Team agent notes\n");
    ensureGitignore(f.root);
    f.commit("fixture: track generated grounding target");
    const rule = correction();
    const seed = f.open();
    seed.json.put("constraints", rule);
    seed.reindex();
    seed.close();
    f.write("src/api/orders.ts", CLEAN);
    f.git("add", "src/api/orders.ts");
    f.git("commit", "-qm", "fix: remove queued forbidden import");
    const sourceHead = f.git("rev-parse", "HEAD");
    const before = Number(f.git("rev-list", "--count", "HEAD"));
    const run = f.cli("sync", "HEAD", "--quiet");
    assert.equal(run.status, 0, run.stderr);
    assert.equal(Number(f.git("rev-list", "--count", "HEAD")) - before, 1, "all public sync writes ride one memory commit");
    assert.match(f.git("log", "-1", "--format=%s"), /^hunch: capture dec_/);
    const committed = f.git("diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD");
    assert.match(committed, /\.hunch\/decisions\/dec_[a-f0-9]+\.json/);
    assert.match(committed, new RegExp(`\\.hunch/constraints/${rule.id}\\.json`));
    assert.doesNotMatch(committed, /\.hunch\/(policies|proofs|plans|evidence)\//);
    assert.match(committed, /^AGENTS\.md$/m, "refreshed grounding rides the same commit");
    assert.equal(f.git("status", "--porcelain"), "", "the tree is clean after the consolidated commit");
    const store = f.open();
    assert.ok(store.recsInHome("decisions", "public").some((record) => !!record.commit && sourceHead.startsWith(record.commit)));
    store.close();
  } finally {
    f.cleanup();
  }
});

test("a private sync writes its memory only to a standalone overlay and leaves both repositories clean", () => {
  const f = repo('import billing from "@secret/billing";\nexport function listOrders(u){ return billing.fetch(u); }\n');
  const overlay = mkdtempSync(join(tmpdir(), "hunch-private-sync-"));
  const privateRoot = join(overlay, ".hunch");
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: overlay, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test Human");
    git("commit", "--allow-empty", "-qm", "fixture: initialize private memory repo");
    mkdirSync(privateRoot, { recursive: true });
    f.write("AGENTS.md", "# Team agent notes\n");
    ensureGitignore(f.root);
    f.commit("fixture: track public grounding target");
    f.open().close();
    writeLocalPointer(f.root, { privateDir: privateRoot, autoCommit: true, mode: "private" });
    const store = f.open();
    const rule = correction("PRIVATE_CORRECTION_SENTINEL: never import @secret/billing", "@secret/billing");
    store.putPrivate("constraints", rule);
    store.reindex();
    store.close();
    assert.equal(f.cli("index").status, 0);
    f.git("add", "-A");
    if (f.git("status", "--porcelain")) f.git("commit", "-qm", "fixture: track the public graph and grounding");
    f.write("src/api/orders.ts", CLEAN);
    f.git("add", "src/api/orders.ts");
    f.git("commit", "-qm", "fix: remove private queued forbidden import");
    const publicBefore = Number(f.git("rev-list", "--count", "HEAD"));
    const privateBefore = Number(git("rev-list", "--count", "HEAD"));
    const run = spawnSync(process.execPath, hunchCliArgs("sync", "HEAD", "--quiet", "--private"), {
      cwd: f.root, env: { ...f.env, HUNCH_PRIVATE_DIR: privateRoot }, encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(Number(f.git("rev-list", "--count", "HEAD")) - publicBefore, 0, "a private capture adds nothing to the public history");
    assert.equal(Number(git("rev-list", "--count", "HEAD")) - privateBefore, 1, "private capture is one overlay commit");
    assert.equal(f.git("status", "--porcelain"), "", "the public repository is clean");
    assert.equal(git("status", "--porcelain"), "", "the overlay repository is clean");
    const grounding = readFileSync(join(f.root, "AGENTS.md"), "utf8");
    assert.doesNotMatch(grounding, new RegExp(`PRIVATE_CORRECTION_SENTINEL|@secret/billing|${rule.id}`));
    assert.doesNotMatch(f.git("log", "-p", "--format=%B", "-1", "--", ".hunch", "AGENTS.md"), new RegExp(`PRIVATE_CORRECTION_SENTINEL|${rule.id}`));
  } finally {
    f.cleanup();
    cleanupDir(overlay);
  }
});
