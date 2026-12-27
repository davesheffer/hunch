import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  readStoreArtifact,
  storeArtifactPath
} from "./shared-QFQKZNRN.js";
import {
  revExists,
  revParse
} from "./shared-NIY4H23U.js";
import {
  ProvenanceSchema,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  compareCodeUnits,
  sha1,
  shortHash
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  pathMatchesGlob
} from "./shared-RMPEXU5T.js";

// src/constitution/canonical.ts
function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== void 0).sort(([a], [b]) => compareCodeUnits(a, b)).map(([k, v]) => [k, canonicalValue(v)])
    );
  }
  return value;
}
function canonicalJson(value) {
  return JSON.stringify(canonicalValue(value));
}
function canonicalHash(value) {
  return sha1(canonicalJson(value));
}
function policySemanticHash(policy) {
  return canonicalHash({
    id: policy.id,
    // Preserve existing generic-policy hashes while binding the correction
    // compiler's provenance and permanent activation gate into every
    // correction proof. Removing either makes that proof stale.
    ...policy.origin !== "generic" ? { origin: policy.origin } : {},
    ...policy.activation_gate ? { activation_gate: policy.activation_gate } : {},
    ir_version: policy.ir_version,
    statement: policy.statement,
    scope: policy.scope,
    assertion: policy.assertion,
    exception_of: policy.exception_of,
    data_class: policy.data_class
  });
}
function proofPlanContentHash(plan) {
  const { id: _id, content_hash: _contentHash, created_at: _createdAt, ...body } = plan;
  return canonicalHash(body);
}
function proofEvaluationHash(evaluation) {
  const { policy_revision: _revision, deterministic_hash: _hash, ...semantic } = evaluation;
  return canonicalHash(semantic);
}
function policyId(seed) {
  return `pol_${shortHash(canonicalJson(seed))}`;
}
function proofId(seed) {
  return `proof_${shortHash(canonicalJson(seed))}`;
}

// src/constitution/schema.ts
var POLICY_IR_VERSION = 1;
var POLICY_EVALUATOR = { name: "hunch-graph-policy", version: "1.3.0" };
var MUTATION_ENGINE = { name: "hunch-static-graph-controls", version: "5" };
var EXECUTABLE_BEHAVIOR_IR_VERSION = 2;
var CORRECTION_POLICY_IR_VERSION = 3;
var BEHAVIOR_POLICY_EVALUATOR = { name: "hunch-executable-behavior", version: "1.0.0" };
var BEHAVIOR_MUTATION_ENGINE = { name: "hunch-behavior-controls", version: "1" };
var DataClassSchema = external_exports.enum(["public", "private", "secret"]);
var StructuralSymbolRefSchema = external_exports.object({
  file: external_exports.string().min(1),
  name: external_exports.string().min(1),
  kind: external_exports.enum(["function", "method", "class", "interface", "trait", "enum", "type", "variable", "file"])
});
var StructuralCallRefSchema = external_exports.object({
  file: external_exports.string().min(1),
  caller: external_exports.string().min(1),
  callee: external_exports.string().min(1),
  member: external_exports.boolean().default(false)
});
var StructuralImportRefSchema = external_exports.object({
  file: external_exports.string().min(1),
  specifier: external_exports.string().min(1)
});
var StructuralDeltaSchema = external_exports.object({
  id: external_exports.string().regex(/^delta_[a-f0-9]{10}$/),
  before_commit: external_exports.string(),
  after_commit: external_exports.string().min(1),
  files: external_exports.array(external_exports.string()).default([]),
  symbols: external_exports.object({
    added: external_exports.array(StructuralSymbolRefSchema).default([]),
    removed: external_exports.array(StructuralSymbolRefSchema).default([]),
    moved: external_exports.array(external_exports.object({
      from: external_exports.string().min(1),
      to: external_exports.string().min(1),
      name: external_exports.string().min(1),
      kind: StructuralSymbolRefSchema.shape.kind
    })).default([])
  }),
  calls: external_exports.object({
    added: external_exports.array(StructuralCallRefSchema).default([]),
    removed: external_exports.array(StructuralCallRefSchema).default([])
  }),
  imports: external_exports.object({
    added: external_exports.array(StructuralImportRefSchema).default([]),
    removed: external_exports.array(StructuralImportRefSchema).default([])
  }),
  content_hash: external_exports.string().min(1)
}).strict();
var CandidateAlternativeSchema = external_exports.object({
  id: external_exports.string().regex(/^cand_[a-f0-9]{10}$/),
  basis: external_exports.string().min(1),
  reason: external_exports.string().min(1),
  assertion_hash: external_exports.string().min(1)
}).strict();
var PolicyScopeSchema = external_exports.object({
  repos: external_exports.array(external_exports.string()).default([]),
  paths: external_exports.array(external_exports.string()).default([]),
  components: external_exports.array(external_exports.string()).default([])
}).default({ repos: [], paths: [], components: [] });
var CandidateContextSchema = external_exports.object({
  alternatives: external_exports.array(CandidateAlternativeSchema).default([]),
  uncertainty: external_exports.array(external_exports.string().min(1)).default([]),
  conflicts: external_exports.array(external_exports.string().regex(/^pol_[a-f0-9]{10}$/)).default([]),
  incumbent: external_exports.string().regex(/^pol_[a-f0-9]{10}$/).nullable().default(null),
  scope_suggestion: PolicyScopeSchema.nullable().default(null),
  counterexamples: external_exports.array(external_exports.string().min(1)).default([])
}).default({ alternatives: [], uncertainty: [], conflicts: [], incumbent: null, scope_suggestion: null, counterexamples: [] });
var EvidenceEventSchema = external_exports.object({
  id: external_exports.string().regex(/^ev_[a-f0-9]{10}$/),
  kind: external_exports.enum(["correction", "review", "incident", "decision", "revert", "bug_fix", "test_failure", "instruction", "commit"]),
  occurred_at: external_exports.string().datetime({ offset: true }),
  actor: external_exports.string().optional(),
  repository: external_exports.string().min(1),
  commit: external_exports.string().optional(),
  files: external_exports.array(external_exports.string()).default([]),
  symbols: external_exports.array(external_exports.string()).default([]),
  text_ref: external_exports.string().optional(),
  diff_ref: external_exports.string().optional(),
  related_records: external_exports.array(external_exports.string()).default([]),
  data_class: DataClassSchema,
  content_hash: external_exports.string(),
  structural_delta: StructuralDeltaSchema.optional(),
  compiler: external_exports.object({
    status: external_exports.enum(["eligible", "compiled", "covered", "uncompilable", "conflicted"]),
    policy: external_exports.string().nullable().default(null),
    reason: external_exports.string().default(""),
    alternatives: external_exports.array(CandidateAlternativeSchema).optional(),
    uncertainty: external_exports.array(external_exports.string().min(1)).optional(),
    conflicts: external_exports.array(external_exports.string().regex(/^pol_[a-f0-9]{10}$/)).optional(),
    incumbent: external_exports.string().regex(/^pol_[a-f0-9]{10}$/).nullable().optional(),
    scope_suggestion: PolicyScopeSchema.nullable().optional(),
    counterexamples: external_exports.array(external_exports.string().min(1)).optional()
  }).optional(),
  provenance: ProvenanceSchema
}).passthrough();
var PolicyStateSchema = external_exports.enum([
  "observed",
  "drafted",
  "compiled",
  "uncompilable",
  "validating",
  "proposed",
  "active_advisory",
  "active_blocking",
  "stale",
  "repaired",
  "superseded",
  "retired",
  "rejected"
]);
var PolicySelectorSchema = external_exports.object({
  selector: external_exports.string().min(1)
});
var PolicyRelationSchema = external_exports.object({
  edges: external_exports.array(external_exports.enum(["calls", "imports", "depends_on", "contains"])).min(1).default(["calls", "imports"]),
  transitive: external_exports.boolean().default(true),
  max_depth: external_exports.number().int().min(1).max(64).default(6)
});
var ExistsAssertionSchema = external_exports.object({
  kind: external_exports.literal("exists"),
  subject: PolicySelectorSchema
});
var ReachAssertionSchema = external_exports.object({
  kind: external_exports.enum(["reaches", "not-reaches"]),
  subject: PolicySelectorSchema,
  relation: PolicyRelationSchema,
  object: PolicySelectorSchema
});
var MustPassThroughAssertionSchema = external_exports.object({
  kind: external_exports.literal("must-pass-through"),
  subject: PolicySelectorSchema,
  relation: PolicyRelationSchema,
  via: PolicySelectorSchema,
  object: PolicySelectorSchema
});
var ExecutableBehaviorAssertionSchema = external_exports.object({
  kind: external_exports.literal("executable-behavior"),
  test: external_exports.object({
    file: external_exports.string().min(1).max(1024).refine((file) => !file.includes("\\") && !file.includes("\0") && !file.split("/").some((part) => part === "" || part === "." || part === ".."), "behavior test file must be a safe relative POSIX path"),
    name: external_exports.string().min(1).max(500).refine((name) => !/[\0\r\n]/.test(name), "behavior test name cannot contain control line breaks"),
    source_commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
    source_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/)
  }).strict(),
  runner: external_exports.enum(["node-test", "node-test-tsx"]),
  attestation: external_exports.object({
    id: external_exports.string().regex(/^g2behaviorattest_[a-f0-9]{10}$/),
    content_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
    candidate_id: external_exports.string().regex(/^g2behavior_[a-f0-9]{10}$/),
    candidate_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
    replay_id: external_exports.string().regex(/^g2behaviorreplay_[a-f0-9]{10}$/),
    replay_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/)
  }).strict(),
  dependency_snapshot_ids: external_exports.array(external_exports.string().regex(/^g2deps_[a-f0-9]{10}$/)).min(1).max(3),
  timeout_ms: external_exports.number().int().min(1).max(12e4)
}).strict();
var PolicyAssertionSchema = external_exports.discriminatedUnion("kind", [
  ExistsAssertionSchema,
  ReachAssertionSchema,
  MustPassThroughAssertionSchema,
  ExecutableBehaviorAssertionSchema
]);
var PolicyAuditEventSchema = external_exports.object({
  action: external_exports.enum(["compiled", "enriched", "linked_exception", "proved", "approved_advisory", "approved_blocking", "demoted", "withdrawn", "retired", "rejected", "repaired"]),
  actor_kind: external_exports.enum(["system", "human"]),
  actor: external_exports.string().min(1),
  at: external_exports.string().datetime({ offset: true }),
  reason: external_exports.string().default(""),
  proof: external_exports.string().nullable().default(null)
});
var PolicyAuthoritySchema = external_exports.object({
  kind: external_exports.literal("human"),
  actor: external_exports.string().min(1),
  event: external_exports.string().min(1),
  at: external_exports.string().datetime({ offset: true })
});
var PolicyActivationGateSchema = external_exports.object({
  kind: external_exports.literal("source_currentness"),
  status: external_exports.literal("blocked"),
  reason: external_exports.string().min(1)
}).strict();
var PolicySpecSchema = external_exports.object({
  id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  topic: external_exports.string().min(1),
  origin: external_exports.enum(["generic", "correction_md1a"]).default("generic"),
  ir_version: external_exports.union([
    external_exports.literal(POLICY_IR_VERSION),
    external_exports.literal(EXECUTABLE_BEHAVIOR_IR_VERSION),
    external_exports.literal(CORRECTION_POLICY_IR_VERSION)
  ]),
  revision: external_exports.number().int().min(1),
  state: PolicyStateSchema,
  statement: external_exports.string().min(1),
  rationale: external_exports.string().default(""),
  scope: PolicyScopeSchema,
  assertion: PolicyAssertionSchema,
  severity: external_exports.enum(["advisory", "warning", "blocking"]).default("warning"),
  surfaces: external_exports.array(external_exports.enum(["pre_edit", "pre_commit", "ci", "mcp", "cli"])).default(["cli", "mcp"]),
  authority: PolicyAuthoritySchema.nullable().default(null),
  activation_gate: PolicyActivationGateSchema.nullable().default(null),
  evidence: external_exports.array(external_exports.string()).default([]),
  proof: external_exports.string().nullable().default(null),
  reversal_conditions: external_exports.array(external_exports.string()).default([]),
  supersedes: external_exports.string().nullable().default(null),
  superseded_by: external_exports.string().nullable().default(null),
  exception_of: external_exports.string().regex(/^pol_[a-f0-9]{10}$/).nullable().default(null),
  valid_from: external_exports.string().nullable().default(null),
  valid_to: external_exports.string().nullable().default(null),
  data_class: DataClassSchema.default("public"),
  limitations: external_exports.array(external_exports.string()).default([]),
  candidate: CandidateContextSchema,
  legacy_refs: external_exports.array(external_exports.string()).default([]),
  audit: external_exports.array(PolicyAuditEventSchema).default([]),
  created_at: external_exports.string().datetime({ offset: true }),
  updated_at: external_exports.string().datetime({ offset: true }),
  provenance: ProvenanceSchema
}).passthrough().superRefine((policy, context) => {
  if (policy.origin === "correction_md1a") {
    if (policy.assertion.kind === "executable-behavior") {
      context.addIssue({ code: "custom", path: ["assertion", "kind"], message: "source-gated correction policies require a graph assertion" });
    }
    if (policy.ir_version !== CORRECTION_POLICY_IR_VERSION) {
      context.addIssue({ code: "custom", path: ["ir_version"], message: `source-gated correction policies require Policy IR v${CORRECTION_POLICY_IR_VERSION}` });
    }
  } else {
    if (policy.assertion.kind === "executable-behavior" && policy.ir_version !== EXECUTABLE_BEHAVIOR_IR_VERSION) {
      context.addIssue({ code: "custom", path: ["ir_version"], message: `executable-behavior requires Policy IR v${EXECUTABLE_BEHAVIOR_IR_VERSION}` });
    }
    if (policy.assertion.kind !== "executable-behavior" && policy.ir_version !== POLICY_IR_VERSION) {
      context.addIssue({ code: "custom", path: ["ir_version"], message: `graph assertions require Policy IR v${POLICY_IR_VERSION}` });
    }
  }
});
var PolicyCompositionMemberSchema = external_exports.object({
  policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  policy_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  exception_of: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  scope: PolicyScopeSchema
}).strict();
var PolicyCompositionBindingSchema = external_exports.object({
  kind: external_exports.literal("parent_with_exceptions"),
  root_policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  root_policy_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  members: external_exports.array(PolicyCompositionMemberSchema).min(1),
  composite_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/)
}).strict();
var PolicyEvaluationResultSchema = external_exports.enum([
  "satisfied",
  "violated",
  "not_applicable",
  "unknown",
  "error"
]);
var BehaviorExecutionSchema = external_exports.object({
  commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
  workspace: external_exports.object({
    kind: external_exports.enum(["staged", "working"]),
    base_commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
    snapshot_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
    files: external_exports.array(external_exports.string().min(1)).max(1e4)
  }).strict().optional(),
  test: external_exports.object({
    file: external_exports.string().min(1),
    name: external_exports.string().min(1),
    source_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/)
  }).strict(),
  runner: external_exports.enum(["node-test", "node-test-tsx"]),
  dependency_snapshot_id: external_exports.string().regex(/^g2deps_[a-f0-9]{10}$/).optional(),
  exit_code: external_exports.number().int().nullable(),
  selected_event: external_exports.enum(["passed", "failed"]).nullable(),
  error_code: external_exports.string().min(1).optional(),
  execution_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/)
}).strict();
var HumanFixtureAttestationSchema = external_exports.object({
  actor: external_exports.string().regex(/^(human|github|git):[^\s]+$/i, "fixture attestation requires an explicit human actor (human:, github:, or git:)"),
  reason: external_exports.string().min(1).max(2e3)
}).strict();
var ProofFixtureRefSchema = external_exports.object({
  kind: external_exports.enum(["commit", "fixture", "event", "mutation"]),
  ref: external_exports.string().min(1),
  label: external_exports.string().min(1),
  expected: PolicyEvaluationResultSchema,
  attestation: HumanFixtureAttestationSchema.optional()
});
var CorpusInputFixtureSchema = external_exports.object({
  ref: external_exports.string().min(1).max(1024),
  label: external_exports.string().min(1).max(500)
}).strict();
var KnownGoodCorpusInputFixtureSchema = external_exports.object({
  ref: external_exports.string().min(1).max(1024),
  label: external_exports.string().min(1).max(500),
  attestation: HumanFixtureAttestationSchema.optional()
}).strict();
var ProofCorpusInputSchema = external_exports.object({
  known_bad: external_exports.array(CorpusInputFixtureSchema).max(50).default([]),
  known_good: external_exports.array(KnownGoodCorpusInputFixtureSchema).max(50).default([])
}).strict().refine((value) => value.known_bad.length + value.known_good.length > 0, {
  message: "corpus import must declare at least one known-good or known-bad fixture"
});
var CorpusCommitFixtureSchema = external_exports.object({
  kind: external_exports.literal("commit"),
  ref: external_exports.string().regex(/^[a-f0-9]{40}$/),
  label: external_exports.string().min(1).max(500),
  expected: PolicyEvaluationResultSchema
}).strict();
var KnownGoodCorpusCommitFixtureSchema = external_exports.object({
  kind: external_exports.literal("commit"),
  ref: external_exports.string().regex(/^[a-f0-9]{40}$/),
  label: external_exports.string().min(1).max(500),
  expected: external_exports.literal("satisfied"),
  attestation: HumanFixtureAttestationSchema.optional()
}).strict();
var ProofCorpusSchema = external_exports.object({
  id: external_exports.string().regex(/^corpus_[a-f0-9]{10}$/),
  content_hash: external_exports.string().min(1),
  policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  policy_hash: external_exports.string().min(1),
  repository: external_exports.string().min(1),
  data_class: DataClassSchema,
  known_bad: external_exports.array(CorpusCommitFixtureSchema.extend({ expected: external_exports.literal("violated") })).max(50).default([]),
  known_good: external_exports.array(KnownGoodCorpusCommitFixtureSchema).max(50).default([]),
  created_at: external_exports.string().datetime({ offset: true })
}).strict();
var ProofPlanSchema = external_exports.object({
  id: external_exports.string().regex(/^plan_[a-f0-9]{10}$/),
  content_hash: external_exports.string().min(1),
  policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  policy_candidate_hash: external_exports.string().min(1),
  repository: external_exports.string().min(1),
  data_class: DataClassSchema,
  source_commit: external_exports.string().min(1),
  valid_from_commit: external_exports.string().min(1),
  evaluator: external_exports.object({ name: external_exports.string().min(1), version: external_exports.string().min(1) }),
  mutation_engine: external_exports.object({ name: external_exports.string().min(1), version: external_exports.string().min(1) }).optional(),
  composition: PolicyCompositionBindingSchema.optional(),
  corpus_manifest: external_exports.object({
    id: external_exports.string().regex(/^corpus_[a-f0-9]{10}$/),
    content_hash: external_exports.string().min(1)
  }).strict().optional(),
  corpus: external_exports.object({
    current_baseline: ProofFixtureRefSchema,
    accepted_history: external_exports.object({
      from: external_exports.string().min(1),
      to: external_exports.string().min(1),
      first_parent: external_exports.boolean().default(true),
      max_commits: external_exports.number().int().min(0).max(500),
      exclude: external_exports.array(external_exports.string()).default([])
    }),
    known_bad: external_exports.array(ProofFixtureRefSchema).default([]),
    known_good: external_exports.array(ProofFixtureRefSchema).default([])
  }),
  mutations: external_exports.array(external_exports.object({
    operator: external_exports.string().min(1),
    base: external_exports.string().min(1),
    expected: PolicyEvaluationResultSchema,
    required: external_exports.boolean().default(true)
  })).default([]),
  budgets: external_exports.object({
    max_commits: external_exports.number().int().min(0).max(500),
    max_mutations: external_exports.number().int().min(0).max(100),
    max_minutes: external_exports.number().int().min(1).max(120)
  }),
  expected: external_exports.array(external_exports.object({
    leg: external_exports.enum(["current_baseline", "known_bad", "known_good", "accepted_history", "mutations"]),
    result: PolicyEvaluationResultSchema.optional(),
    classification_required: external_exports.boolean().default(false)
  })).default([]),
  evidence_refs: external_exports.array(external_exports.string()).default([]),
  limitations: external_exports.array(external_exports.string()).default([]),
  created_at: external_exports.string().datetime({ offset: true })
}).strict();
var PolicyEvaluationSchema = external_exports.object({
  policy_id: external_exports.string(),
  policy_revision: external_exports.number().int(),
  result: PolicyEvaluationResultSchema,
  evaluator: external_exports.object({ name: external_exports.string(), version: external_exports.string() }),
  repository: external_exports.object({
    base: external_exports.string().optional(),
    head: external_exports.string(),
    graph_hash: external_exports.string()
  }),
  matches: external_exports.array(external_exports.object({
    file: external_exports.string(),
    line: external_exports.number().int().optional(),
    symbol: external_exports.string().optional(),
    relation_path: external_exports.array(external_exports.string()).optional()
  })),
  explanation: external_exports.string(),
  evidence_refs: external_exports.array(external_exports.string()),
  behavior: BehaviorExecutionSchema.optional(),
  composition: PolicyCompositionBindingSchema.extend({
    selected_policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
    applicable_policy_ids: external_exports.array(external_exports.string().regex(/^pol_[a-f0-9]{10}$/)).min(1),
    member_evaluation_hashes: external_exports.record(external_exports.string().regex(/^pol_[a-f0-9]{10}$/), external_exports.string().regex(/^sha1:[a-f0-9]{40}$/))
  }).strict().optional(),
  deterministic_hash: external_exports.string()
});
var ProofClassSchema = external_exports.enum(["P0", "P1", "P2", "P3", "P4", "P5"]);
var EvaluationSummarySchema = external_exports.object({
  total: external_exports.number().int().min(0),
  satisfied: external_exports.number().int().min(0),
  violated: external_exports.number().int().min(0),
  not_applicable: external_exports.number().int().min(0),
  unknown: external_exports.number().int().min(0),
  error: external_exports.number().int().min(0),
  receipt_hashes: external_exports.array(external_exports.string()).default([])
});
var ReplayReceiptSchema = external_exports.object({
  leg: external_exports.enum(["current_baseline", "known_bad", "known_good", "accepted_history"]),
  commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
  expected: PolicyEvaluationResultSchema.optional(),
  policy_hash: external_exports.string().min(1),
  evaluator: external_exports.object({ name: external_exports.string().min(1), version: external_exports.string().min(1) }),
  result: PolicyEvaluationResultSchema,
  graph_hash: external_exports.string().min(1).optional(),
  evaluation_hash: external_exports.string().min(1).optional(),
  error_code: external_exports.string().min(1).optional(),
  behavior: BehaviorExecutionSchema.optional(),
  deterministic_hash: external_exports.string().min(1)
}).strict();
var HistoryDispositionClassificationSchema = external_exports.enum([
  "true_positive_actionable",
  "true_positive_accepted_exception",
  "false_positive_selector",
  "false_positive_semantics",
  "false_positive_stale",
  "unknown_insufficient_parser"
]);
var HistoryDispositionSchema = external_exports.object({
  id: external_exports.string().regex(/^disp_[a-f0-9]{10}$/),
  content_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  proof_id: external_exports.string().regex(/^proof_[a-f0-9]{10}$/),
  policy_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  plan_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  commit: external_exports.string().regex(/^[a-f0-9]{40}$/),
  receipt_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  classification: HistoryDispositionClassificationSchema,
  actor: external_exports.string().regex(/^(human|github|git):[^\s]+$/i, "history disposition requires an explicit human actor (human:, github:, or git:)"),
  reason: external_exports.string().trim().min(1).max(2e3),
  supersedes: external_exports.string().regex(/^disp_[a-f0-9]{10}$/).nullable().default(null),
  data_class: DataClassSchema,
  created_at: external_exports.string().datetime({ offset: true })
}).strict();
var ShadowEvaluationRecordSchema = external_exports.object({
  record_type: external_exports.literal("evaluation"),
  id: external_exports.string().regex(/^shadow_[a-f0-9]{10}$/),
  content_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  proof_id: external_exports.string().regex(/^proof_[a-f0-9]{10}$/),
  policy_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  plan_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  evaluation: PolicyEvaluationSchema,
  also_detected_by: external_exports.array(external_exports.string().regex(/^pol_[a-f0-9]{10}$/)).default([]),
  latency_ms: external_exports.number().nonnegative(),
  data_class: DataClassSchema,
  observed_at: external_exports.string().datetime({ offset: true })
}).strict();
var ShadowDispositionSchema = external_exports.object({
  record_type: external_exports.literal("disposition"),
  id: external_exports.string().regex(/^sdisp_[a-f0-9]{10}$/),
  content_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  shadow_id: external_exports.string().regex(/^shadow_[a-f0-9]{10}$/),
  policy_id: external_exports.string().regex(/^pol_[a-f0-9]{10}$/),
  proof_id: external_exports.string().regex(/^proof_[a-f0-9]{10}$/),
  policy_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  evaluation_hash: external_exports.string().regex(/^sha1:[a-f0-9]{40}$/),
  classification: HistoryDispositionClassificationSchema,
  actor: external_exports.string().regex(/^(human|github|git):[^\s]+$/i, "shadow disposition requires an explicit human actor (human:, github:, or git:)"),
  reason: external_exports.string().trim().min(1).max(2e3),
  supersedes: external_exports.string().regex(/^sdisp_[a-f0-9]{10}$/).nullable().default(null),
  data_class: DataClassSchema,
  created_at: external_exports.string().datetime({ offset: true })
}).strict();
var ShadowRecordSchema = external_exports.discriminatedUnion("record_type", [ShadowEvaluationRecordSchema, ShadowDispositionSchema]);
var MutationReceiptSchema = external_exports.object({
  id: external_exports.string().regex(/^mut_[a-f0-9]{10}$/),
  kind: external_exports.enum(["primary", "control"]),
  operator: external_exports.string().min(1),
  required: external_exports.boolean(),
  engine: external_exports.object({ name: external_exports.string().min(1), version: external_exports.string().min(1) }),
  policy_hash: external_exports.string().min(1),
  base_commit: external_exports.string().min(1),
  base_graph_hash: external_exports.string().min(1),
  mutated_graph_hash: external_exports.string().min(1).optional(),
  expected: PolicyEvaluationResultSchema,
  result: PolicyEvaluationResultSchema,
  passed: external_exports.boolean(),
  parseability: external_exports.enum(["parseable", "unparseable", "not_applicable"]),
  graph_diff: external_exports.object({
    added_symbols: external_exports.array(external_exports.string()).default([]),
    removed_symbols: external_exports.array(external_exports.string()).default([]),
    added_edges: external_exports.array(external_exports.string()).default([]),
    removed_edges: external_exports.array(external_exports.string()).default([])
  }).strict(),
  parser_control: external_exports.object({
    source_hash: external_exports.string().min(1),
    observed_target_calls: external_exports.array(external_exports.string()).default([]),
    observed_target_imports: external_exports.array(external_exports.string()).default([])
  }).strict().optional(),
  source_patch: external_exports.object({
    files: external_exports.array(external_exports.string()).min(1),
    diff: external_exports.string().min(1).max(65536),
    diff_hash: external_exports.string().min(1)
  }).strict().optional(),
  evaluation_hash: external_exports.string().min(1).optional(),
  error_code: external_exports.string().min(1).optional(),
  behavior: BehaviorExecutionSchema.optional(),
  deterministic_hash: external_exports.string().min(1)
}).strict();
var MutationControlSummarySchema = external_exports.object({
  total: external_exports.number().int().min(0),
  passed: external_exports.number().int().min(0),
  failed: external_exports.number().int().min(0),
  receipt_hashes: external_exports.array(external_exports.string()).default([])
}).strict();
var ProjectChecksSchema = external_exports.object({
  build: external_exports.enum(["not_run", "passed", "failed", "error"]).default("not_run"),
  test: external_exports.enum(["not_run", "passed", "failed", "error"]).default("not_run"),
  required_for_evaluator_sensitivity: external_exports.boolean().default(false)
}).strict();
var PolicyProofSchema = external_exports.object({
  id: external_exports.string().regex(/^proof_[a-f0-9]{10}$/),
  plan_hash: external_exports.string(),
  policy_hash: external_exports.string(),
  evaluator: external_exports.object({ name: external_exports.string(), version: external_exports.string() }),
  mutation_engine: external_exports.object({ name: external_exports.string(), version: external_exports.string() }).optional(),
  composition: PolicyCompositionBindingSchema.optional(),
  generated_at: external_exports.string().datetime({ offset: true }),
  current: EvaluationSummarySchema,
  known_bad: EvaluationSummarySchema,
  known_good: EvaluationSummarySchema,
  accepted_history: EvaluationSummarySchema.extend({ classified_hits: external_exports.array(external_exports.string()).default([]) }),
  mutations: EvaluationSummarySchema.extend({ operator_coverage: external_exports.record(external_exports.string(), external_exports.number().int().min(0)).default({}) }),
  replay_receipts: external_exports.array(ReplayReceiptSchema).default([]),
  mutation_receipts: external_exports.array(MutationReceiptSchema).default([]),
  mutation_controls: MutationControlSummarySchema.default({ total: 0, passed: 0, failed: 0, receipt_hashes: [] }),
  project_checks: ProjectChecksSchema.default({ build: "not_run", test: "not_run", required_for_evaluator_sensitivity: false }),
  limitations: external_exports.array(external_exports.string()).default([]),
  proof_class: ProofClassSchema,
  artifact_hashes: external_exports.record(external_exports.string(), external_exports.string()).default({}),
  data_class: DataClassSchema
}).passthrough();

// src/constitution/corpus.ts
import { basename } from "node:path";
function resolveFixture(root, fixture, expected) {
  if (!revExists(fixture.ref, root)) throw new Error(`corpus fixture ref ${fixture.ref} does not resolve to a commit`);
  const ref = revParse(`${fixture.ref}^{commit}`, root);
  if (!/^[a-f0-9]{40}$/.test(ref)) throw new Error(`corpus fixture ref ${fixture.ref} did not resolve to a full commit SHA`);
  return {
    kind: "commit",
    ref,
    label: fixture.label,
    expected,
    ...fixture.attestation ? { attestation: fixture.attestation } : {}
  };
}
function sorted(fixtures) {
  return fixtures.sort((a, b) => a.ref.localeCompare(b.ref) || a.label.localeCompare(b.label));
}
function compileProofCorpus(root, policy, raw, opts = {}) {
  const input = ProofCorpusInputSchema.parse(raw);
  const knownBad = sorted(input.known_bad.map((fixture) => resolveFixture(root, fixture, "violated")));
  const knownGood = sorted(input.known_good.map((fixture) => resolveFixture(root, fixture, "satisfied")));
  const seen = /* @__PURE__ */ new Map();
  for (const [leg, fixtures] of [["known_bad", knownBad], ["known_good", knownGood]]) {
    for (const fixture of fixtures) {
      const existing = seen.get(fixture.ref);
      if (existing) throw new Error(`corpus fixture commit ${fixture.ref} is duplicated in ${existing} and ${leg}`);
      seen.set(fixture.ref, leg);
    }
  }
  const body = {
    policy_id: policy.id,
    policy_hash: policySemanticHash(policy),
    repository: basename(root),
    data_class: policy.data_class,
    known_bad: knownBad,
    known_good: knownGood
  };
  const contentHash = canonicalHash(body);
  return ProofCorpusSchema.parse({
    id: `corpus_${shortHash(contentHash)}`,
    content_hash: contentHash,
    ...body,
    created_at: opts.now ?? (/* @__PURE__ */ new Date()).toISOString()
  });
}
function proofCorpusContentHash(corpus) {
  const { id: _id, content_hash: _contentHash, created_at: _createdAt, ...body } = corpus;
  return canonicalHash(body);
}

// src/constitution/composition.ts
function sameValues(left, right) {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
function oppositeExceptionAssertions(child, parent) {
  const left = child.assertion;
  const right = parent.assertion;
  if (!(left.kind === "reaches" && right.kind === "not-reaches" || left.kind === "not-reaches" && right.kind === "reaches")) return false;
  return left.subject.selector === right.subject.selector && left.object.selector === right.object.selector && canonicalJson(left.relation) === canonicalJson(right.relation);
}
function exceptionScopeIsNarrower(child, parent) {
  const reposInside = !parent.scope.repos.length || child.scope.repos.every((repo) => parent.scope.repos.includes(repo));
  const componentsInside = !parent.scope.components.length || child.scope.components.every((component) => parent.scope.components.includes(component));
  const pathsInside = !parent.scope.paths.length || child.scope.paths.every((path) => parent.scope.paths.some((glob) => path === glob || pathMatchesGlob(path, glob)));
  const strict = !sameValues(child.scope.repos, parent.scope.repos) || !sameValues(child.scope.paths, parent.scope.paths) || !sameValues(child.scope.components, parent.scope.components);
  return reposInside && componentsInside && pathsInside && strict;
}
function validateExceptionRelationship(child, parent) {
  if (child.id === parent.id) throw new Error("a policy cannot be its own exception parent");
  if (child.exception_of !== parent.id) throw new Error(`exception policy ${child.id} does not link parent ${parent.id}`);
  if (child.data_class !== parent.data_class) throw new Error("exception and parent must have the same data class");
  if (!oppositeExceptionAssertions(child, parent)) throw new Error("exception must be the exact opposite reaches/not-reaches assertion over the same bindings and relation");
  if (!exceptionScopeIsNarrower(child, parent)) throw new Error("exception scope must be strictly narrower than and contained by its parent scope");
}
function compositionDescendants(root, policies) {
  if (root.exception_of) return [];
  const byParent = /* @__PURE__ */ new Map();
  for (const policy of policies) {
    if (!policy.exception_of) continue;
    const children = byParent.get(policy.exception_of) ?? [];
    children.push(policy);
    byParent.set(policy.exception_of, children);
  }
  const out = [];
  const visited = /* @__PURE__ */ new Set([root.id]);
  const queue = [...byParent.get(root.id) ?? []].sort((a, b) => a.id.localeCompare(b.id));
  while (queue.length) {
    const policy = queue.shift();
    if (visited.has(policy.id)) throw new Error(`exception composition contains a cycle at ${policy.id}`);
    visited.add(policy.id);
    out.push(policy);
    queue.push(...[...byParent.get(policy.id) ?? []].sort((a, b) => a.id.localeCompare(b.id)));
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
function policyCompositionBinding(root, members) {
  if (!members.length) return void 0;
  const byId = new Map([root, ...members].map((policy) => [policy.id, policy]));
  if (byId.size !== members.length + 1) throw new Error("exception composition contains duplicate policy ids");
  for (const member of members) {
    const parent = member.exception_of ? byId.get(member.exception_of) : void 0;
    if (!parent) throw new Error(`exception policy ${member.id} has missing composition parent ${member.exception_of ?? "null"}`);
    validateExceptionRelationship(member, parent);
  }
  const body = {
    kind: "parent_with_exceptions",
    root_policy_id: root.id,
    root_policy_hash: policySemanticHash(root),
    members: [...members].sort((a, b) => a.id.localeCompare(b.id)).map((policy) => ({
      policy_id: policy.id,
      policy_hash: policySemanticHash(policy),
      exception_of: policy.exception_of,
      scope: policy.scope
    }))
  };
  return PolicyCompositionBindingSchema.parse({ ...body, composite_hash: canonicalHash(body) });
}
function policyProofHash(root, members = []) {
  return policyCompositionBinding(root, members)?.composite_hash ?? policySemanticHash(root);
}
function assertCompositionBinding(root, members, binding) {
  const expected = policyCompositionBinding(root, members);
  if (canonicalJson(expected) !== canonicalJson(binding)) {
    throw new Error(`proof artifacts do not match the current parent/exception composition for policy ${root.id}`);
  }
}

// src/constitution/disposition.ts
function historyDispositionContentHash(disposition) {
  const { id: _id, content_hash: _contentHash, ...body } = disposition;
  return canonicalHash(body);
}
function historyDispositionJudgmentHash(disposition) {
  const { id: _id, content_hash: _contentHash, created_at: _createdAt, ...judgment } = disposition;
  return canonicalHash(judgment);
}
function compileHistoryDisposition(policy, proof, receipt, classification, actor, reason, opts = {}) {
  const parsedClassification = HistoryDispositionClassificationSchema.parse(classification);
  const policyHash = policyProofHash(policy, opts.composition ?? []);
  if (policy.proof !== proof.id) throw new Error(`policy ${policy.id} does not link proof ${proof.id}`);
  if (proof.policy_hash !== policyHash) throw new Error(`proof ${proof.id} does not match current policy semantics`);
  if (proof.data_class !== policy.data_class) throw new Error(`proof ${proof.id} does not match policy ${policy.id} data class`);
  if (receipt.leg !== "accepted_history" || receipt.result !== "violated") {
    throw new Error("history dispositions apply only to violated accepted-history replay receipts");
  }
  if (receipt.policy_hash !== proof.policy_hash) throw new Error(`receipt ${receipt.deterministic_hash} does not match proof policy semantics`);
  if (!proof.replay_receipts.some((candidate) => candidate.leg === receipt.leg && candidate.commit === receipt.commit && candidate.result === receipt.result && candidate.deterministic_hash === receipt.deterministic_hash)) {
    throw new Error(`receipt ${receipt.deterministic_hash} is not embedded in proof ${proof.id}`);
  }
  const createdAt = opts.now ?? (/* @__PURE__ */ new Date()).toISOString();
  const body = {
    policy_id: policy.id,
    proof_id: proof.id,
    policy_hash: proof.policy_hash,
    plan_hash: proof.plan_hash,
    commit: receipt.commit,
    receipt_hash: receipt.deterministic_hash,
    classification: parsedClassification,
    actor,
    reason: reason.trim(),
    supersedes: opts.supersedes ?? null,
    data_class: policy.data_class,
    created_at: createdAt
  };
  const contentHash = canonicalHash(body);
  return HistoryDispositionSchema.parse({
    id: `disp_${shortHash(contentHash)}`,
    content_hash: contentHash,
    ...body
  });
}
function currentHistoryDispositions(records) {
  const byId = new Map(records.map((record) => [record.id, record]));
  if (byId.size !== records.length) throw new Error("duplicate history disposition id");
  const childCount = /* @__PURE__ */ new Map();
  for (const record of records) {
    if (!record.supersedes) continue;
    const parent = byId.get(record.supersedes);
    if (!parent) throw new Error(`history disposition ${record.id} supersedes missing ${record.supersedes}`);
    if (parent.policy_id !== record.policy_id || parent.proof_id !== record.proof_id || parent.commit !== record.commit) {
      throw new Error(`history disposition ${record.id} supersedes a different policy/proof/commit hit`);
    }
    childCount.set(parent.id, (childCount.get(parent.id) ?? 0) + 1);
    if (childCount.get(parent.id) > 1) throw new Error(`history disposition ${parent.id} has a branched supersession chain`);
  }
  for (const record of records) {
    const visited = /* @__PURE__ */ new Set();
    let cursor = record;
    while (cursor?.supersedes) {
      if (visited.has(cursor.id)) throw new Error(`history disposition chain contains a cycle at ${cursor.id}`);
      visited.add(cursor.id);
      cursor = byId.get(cursor.supersedes);
    }
  }
  const current = records.filter((record) => !childCount.has(record.id)).sort((left, right) => left.policy_id.localeCompare(right.policy_id) || left.proof_id.localeCompare(right.proof_id) || left.commit.localeCompare(right.commit));
  const currentByHit = /* @__PURE__ */ new Set();
  for (const record of current) {
    const key = `${record.policy_id}:${record.proof_id}:${record.commit}`;
    if (currentByHit.has(key)) throw new Error(`history hit ${record.commit} has multiple current dispositions`);
    currentByHit.add(key);
  }
  return current;
}
function assessHistoryDispositions(proof, records) {
  const current = currentHistoryDispositions(records).filter((record) => record.proof_id === proof.id);
  const violations = proof.replay_receipts.filter((receipt) => receipt.leg === "accepted_history" && receipt.result === "violated");
  const counts = {
    true_positive_actionable: 0,
    true_positive_accepted_exception: 0,
    false_positive_selector: 0,
    false_positive_semantics: 0,
    false_positive_stale: 0,
    unknown_insufficient_parser: 0
  };
  if (violations.length !== proof.accepted_history.violated) {
    return {
      current,
      bound: [],
      missing_commits: violations.map((receipt) => receipt.commit),
      unresolved_count: proof.accepted_history.violated,
      counts,
      blocking_error: "blocking proof accepted-history violation summary does not match its replay receipts"
    };
  }
  const bound = [];
  const missing = [];
  for (const receipt of violations) {
    const candidates = current.filter((record) => record.commit === receipt.commit);
    const disposition = candidates.find((record) => record.receipt_hash === receipt.deterministic_hash && record.policy_hash === proof.policy_hash && record.plan_hash === proof.plan_hash);
    if (!disposition) {
      missing.push(receipt.commit);
      continue;
    }
    bound.push(disposition);
    counts[disposition.classification] += 1;
  }
  let blockingError = null;
  if (missing.length) blockingError = "blocking proof has unclassified accepted-history violation hits";
  else if (counts.false_positive_selector + counts.false_positive_semantics + counts.false_positive_stale > 0) {
    blockingError = "blocking proof has a human-classified accepted-history false positive; repair and re-prove the policy first";
  } else if (counts.unknown_insufficient_parser > 0) {
    blockingError = "blocking proof has an accepted-history hit classified unknown for insufficient parser support";
  } else if (counts.true_positive_accepted_exception > 0) {
    blockingError = "blocking proof has an accepted exception that requires separately proved parent/exception composition";
  }
  return { current, bound, missing_commits: missing, unresolved_count: missing.length, counts, blocking_error: blockingError };
}

// src/constitution/shadow.ts
function policyEvaluationContentHash(evaluation) {
  const { deterministic_hash: _hash, ...body } = evaluation;
  return canonicalHash(body);
}
function shadowEvaluationContentHash(record) {
  const { id: _id, content_hash: _contentHash, ...body } = record;
  return canonicalHash(body);
}
function shadowEvaluationIdentityHash(record) {
  return canonicalHash({
    policy_id: record.policy_id,
    proof_id: record.proof_id,
    policy_hash: record.policy_hash,
    plan_hash: record.plan_hash,
    repository_head: record.evaluation.repository.head,
    graph_hash: record.evaluation.repository.graph_hash
  });
}
function shadowDispositionContentHash(record) {
  const { id: _id, content_hash: _contentHash, ...body } = record;
  return canonicalHash(body);
}
function shadowDispositionJudgmentHash(record) {
  const { id: _id, content_hash: _contentHash, created_at: _createdAt, ...body } = record;
  return canonicalHash(body);
}
function compileShadowEvaluation(policy, proof, expectedPolicyHash, evaluation, alsoDetectedBy, latencyMs, now = (/* @__PURE__ */ new Date()).toISOString()) {
  if (policy.proof !== proof.id) throw new Error(`policy ${policy.id} does not link proof ${proof.id}`);
  if (proof.policy_hash !== expectedPolicyHash) throw new Error(`proof ${proof.id} does not match current policy semantics`);
  if (proof.data_class !== policy.data_class) throw new Error(`proof ${proof.id} does not match policy ${policy.id} data class`);
  if (evaluation.policy_id !== policy.id) throw new Error(`shadow evaluation does not belong to policy ${policy.id}`);
  if (evaluation.evaluator.name !== proof.evaluator.name || evaluation.evaluator.version !== proof.evaluator.version) {
    throw new Error(`shadow evaluation does not use proof ${proof.id} evaluator`);
  }
  if (evaluation.deterministic_hash !== policyEvaluationContentHash(evaluation)) throw new Error("shadow evaluation deterministic hash mismatch");
  if (!Number.isFinite(latencyMs) || latencyMs < 0) throw new Error("shadow evaluation latency must be a non-negative finite number");
  const body = {
    record_type: "evaluation",
    policy_id: policy.id,
    proof_id: proof.id,
    policy_hash: proof.policy_hash,
    plan_hash: proof.plan_hash,
    evaluation,
    also_detected_by: [...new Set(alsoDetectedBy.filter((id) => id !== policy.id))].sort(),
    latency_ms: latencyMs,
    data_class: policy.data_class,
    observed_at: now
  };
  const contentHash = canonicalHash(body);
  return ShadowEvaluationRecordSchema.parse({
    id: `shadow_${shortHash(contentHash)}`,
    content_hash: contentHash,
    ...body
  });
}
function compileShadowDisposition(evaluation, classification, actor, reason, opts = {}) {
  if (evaluation.evaluation.result !== "violated") throw new Error("shadow dispositions apply only to violated shadow evaluations");
  const body = {
    record_type: "disposition",
    shadow_id: evaluation.id,
    policy_id: evaluation.policy_id,
    proof_id: evaluation.proof_id,
    policy_hash: evaluation.policy_hash,
    evaluation_hash: evaluation.evaluation.deterministic_hash,
    classification: HistoryDispositionClassificationSchema.parse(classification),
    actor,
    reason: reason.trim(),
    supersedes: opts.supersedes ?? null,
    data_class: evaluation.data_class,
    created_at: opts.now ?? (/* @__PURE__ */ new Date()).toISOString()
  };
  const contentHash = canonicalHash(body);
  return ShadowDispositionSchema.parse({
    id: `sdisp_${shortHash(contentHash)}`,
    content_hash: contentHash,
    ...body
  });
}
function currentShadowDispositions(records) {
  const byId = new Map(records.map((record) => [record.id, record]));
  if (byId.size !== records.length) throw new Error("duplicate shadow disposition id");
  const childCount = /* @__PURE__ */ new Map();
  for (const record of records) {
    if (!record.supersedes) continue;
    const parent = byId.get(record.supersedes);
    if (!parent) throw new Error(`shadow disposition ${record.id} supersedes missing ${record.supersedes}`);
    if (parent.policy_id !== record.policy_id || parent.proof_id !== record.proof_id || parent.shadow_id !== record.shadow_id) {
      throw new Error(`shadow disposition ${record.id} supersedes a different policy/proof/evaluation`);
    }
    childCount.set(parent.id, (childCount.get(parent.id) ?? 0) + 1);
    if (childCount.get(parent.id) > 1) throw new Error(`shadow disposition ${parent.id} has a branched supersession chain`);
  }
  for (const record of records) {
    const visited = /* @__PURE__ */ new Set();
    let cursor = record;
    while (cursor?.supersedes) {
      if (visited.has(cursor.id)) throw new Error(`shadow disposition chain contains a cycle at ${cursor.id}`);
      visited.add(cursor.id);
      cursor = byId.get(cursor.supersedes);
    }
  }
  const current = records.filter((record) => !childCount.has(record.id)).sort((left, right) => left.policy_id.localeCompare(right.policy_id) || left.shadow_id.localeCompare(right.shadow_id));
  const currentByEvaluation = /* @__PURE__ */ new Set();
  for (const record of current) {
    const key = `${record.policy_id}:${record.proof_id}:${record.shadow_id}`;
    if (currentByEvaluation.has(key)) throw new Error(`shadow evaluation ${record.shadow_id} has multiple current dispositions`);
    currentByEvaluation.add(key);
  }
  return current;
}
var DEFAULT_SHADOW_THRESHOLDS = {
  minApplicable: 20,
  recentApplicable: 100,
  maxUnknownErrorRate: 0.01,
  minMutationSensitivity: 0.95
};
var proofRank = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 };
function scoreShadowPrecision(policy, proof, evaluations, dispositions, historyDispositions, thresholdOverrides = {}) {
  const thresholds = { ...DEFAULT_SHADOW_THRESHOLDS, ...thresholdOverrides };
  if (!Number.isInteger(thresholds.minApplicable) || thresholds.minApplicable < 0) throw new Error("shadow minApplicable must be a non-negative integer");
  if (!Number.isInteger(thresholds.recentApplicable) || thresholds.recentApplicable < 1) throw new Error("shadow recentApplicable must be a positive integer");
  if (thresholds.maxUnknownErrorRate < 0 || thresholds.maxUnknownErrorRate > 1) throw new Error("shadow maxUnknownErrorRate must be between 0 and 1");
  if (thresholds.minMutationSensitivity < 0 || thresholds.minMutationSensitivity > 1) throw new Error("shadow minMutationSensitivity must be between 0 and 1");
  const exact = evaluations.filter((record) => record.proof_id === proof.id && record.policy_hash === proof.policy_hash);
  const allApplicable = exact.filter((record) => record.evaluation.result !== "not_applicable");
  const applicable = allApplicable.sort((left, right) => right.observed_at.localeCompare(left.observed_at) || right.id.localeCompare(left.id)).slice(0, thresholds.recentApplicable);
  const currentDispositions = currentShadowDispositions(dispositions);
  const classificationCounts = {
    true_positive_actionable: 0,
    true_positive_accepted_exception: 0,
    false_positive_selector: 0,
    false_positive_semantics: 0,
    false_positive_stale: 0,
    unknown_insufficient_parser: 0,
    unclassified: 0
  };
  for (const record of applicable.filter((candidate) => candidate.evaluation.result === "violated")) {
    const disposition = currentDispositions.find((candidate) => candidate.shadow_id === record.id && candidate.proof_id === proof.id && candidate.policy_hash === proof.policy_hash && candidate.evaluation_hash === record.evaluation.deterministic_hash);
    if (disposition) classificationCounts[disposition.classification] += 1;
    else classificationCounts.unclassified += 1;
  }
  const truePositives = classificationCounts.true_positive_actionable + classificationCounts.true_positive_accepted_exception;
  const falsePositives = classificationCounts.false_positive_selector + classificationCounts.false_positive_semantics + classificationCounts.false_positive_stale;
  const confirmedDenominator = truePositives + falsePositives;
  const violationCount = applicable.filter((record) => record.evaluation.result === "violated").length;
  const unknownErrors = applicable.filter((record) => record.evaluation.result === "unknown" || record.evaluation.result === "error").length;
  const unknownErrorRate = applicable.length ? unknownErrors / applicable.length : 0;
  const requiredMutations = proof.mutation_receipts.filter((receipt) => receipt.required);
  const mutationSensitivity = requiredMutations.length ? requiredMutations.filter((receipt) => receipt.passed).length / requiredMutations.length : 0;
  const historyAssessment = assessHistoryDispositions(proof, historyDispositions);
  const reasons = [];
  if (proofRank[proof.proof_class] < proofRank.P3) reasons.push(`Proof ${proof.id} is ${proof.proof_class}; P3+ is required.`);
  if (proof.current.satisfied !== 1 || proof.current.unknown || proof.current.error) reasons.push("Proof has no clean satisfied baseline.");
  if (historyAssessment.blocking_error) reasons.push(historyAssessment.blocking_error);
  if (mutationSensitivity < thresholds.minMutationSensitivity) reasons.push(`Required mutation sensitivity ${mutationSensitivity.toFixed(3)} is below ${thresholds.minMutationSensitivity.toFixed(3)}.`);
  if (applicable.length < thresholds.minApplicable) reasons.push(`Shadow window has ${applicable.length} applicable change(s); ${thresholds.minApplicable} required.`);
  if (falsePositives) reasons.push(`Shadow window has ${falsePositives} confirmed false positive(s).`);
  if (classificationCounts.unclassified) reasons.push(`Shadow window has ${classificationCounts.unclassified} unclassified violation(s).`);
  if (classificationCounts.unknown_insufficient_parser) reasons.push(`Shadow window has ${classificationCounts.unknown_insufficient_parser} disposition(s) unresolved for parser support.`);
  if (classificationCounts.true_positive_accepted_exception) reasons.push(`Shadow window has ${classificationCounts.true_positive_accepted_exception} accepted exception(s) requiring policy composition repair and re-proof.`);
  if (unknownErrorRate >= thresholds.maxUnknownErrorRate && unknownErrors) reasons.push(`Shadow unknown/error rate ${unknownErrorRate.toFixed(3)} is not below ${thresholds.maxUnknownErrorRate.toFixed(3)}.`);
  return {
    policy_id: policy.id,
    proof_id: proof.id,
    policy_hash: proof.policy_hash,
    thresholds,
    counts: {
      total: exact.length,
      applicable: allApplicable.length,
      satisfied: exact.filter((record) => record.evaluation.result === "satisfied").length,
      violated: exact.filter((record) => record.evaluation.result === "violated").length,
      not_applicable: exact.filter((record) => record.evaluation.result === "not_applicable").length,
      unknown: exact.filter((record) => record.evaluation.result === "unknown").length,
      error: exact.filter((record) => record.evaluation.result === "error").length,
      stale_excluded: evaluations.length - exact.length
    },
    window: { recent_limit: thresholds.recentApplicable, applicable: applicable.length, violated: violationCount },
    dispositions: classificationCounts,
    precision: {
      true_positives: truePositives,
      false_positives: falsePositives,
      confirmed_denominator: confirmedDenominator,
      confirmed: confirmedDenominator ? truePositives / confirmedDenominator : null,
      lower_bound: violationCount ? truePositives / violationCount : null
    },
    unknown_error_rate: unknownErrorRate,
    mutation_sensitivity: mutationSensitivity,
    recommendation: reasons.length ? "not_ready" : "eligible_for_p4_review",
    reasons
  };
}

// src/constitution/repository.ts
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename as basename2, dirname, join } from "node:path";
var encode = (value) => JSON.stringify(value, null, 2) + "\n";
var MAX_POLICY_ARTIFACT_BYTES = 8 * 1024 * 1024;
function assertPolicyArtifactSize(data) {
  if (Buffer.byteLength(data, "utf8") > MAX_POLICY_ARTIFACT_BYTES) {
    throw new Error(`policy artifact exceeds the ${MAX_POLICY_ARTIFACT_BYTES}-byte limit`);
  }
}
function artifactFile(dir, name) {
  return storeArtifactPath(dir, name);
}
function writeArtifact(dir, name, data) {
  assertPolicyArtifactSize(data);
  const file = artifactFile(dir, name);
  writeFileAtomic(file, data);
  artifactFile(dir, name);
}
function loadRecords(dir, parse, label) {
  const safeDir = storeArtifactPath(dirname(dir), basename2(dir));
  if (!existsSync(safeDir)) return [];
  const out = [];
  for (const name of readdirSync(safeDir).filter((n) => n.endsWith(".json")).sort()) {
    try {
      const raw = readStoreArtifact(safeDir, [name], MAX_POLICY_ARTIFACT_BYTES);
      if (raw === null) throw new Error("record disappeared while it was being read");
      out.push(parse(JSON.parse(raw)));
    } catch (e) {
      throw new Error(`invalid ${label}/${name}: ${e.message}`);
    }
  }
  return out;
}
var PolicyRepository = class {
  /** `publicHome`: read the public records from here instead of the checkout's `.hunch/`. */
  constructor(root, store, publicHome = join(root, ".hunch")) {
    this.store = store;
    this.publicHome = publicHome;
    this.privateHome = store.privateDir;
  }
  store;
  publicHome;
  privateHome;
  dir(home, kind) {
    const base = home === "private" ? this.privateHome : this.publicHome;
    if (!base) throw new Error("No private Hunch overlay is configured; refusing to write a private policy.");
    return storeArtifactPath(base, kind);
  }
  ensureDir(home, kind) {
    const dir = this.dir(home, kind);
    mkdirSync(dir, { recursive: true });
    return storeArtifactPath(dirname(dir), basename2(dir));
  }
  policiesIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "policies"), (v) => PolicySpecSchema.parse(v), "policies");
  }
  proofsIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "proofs"), (v) => PolicyProofSchema.parse(v), "proofs");
  }
  evidenceIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "evidence"), (v) => EvidenceEventSchema.parse(v), "evidence");
  }
  plansIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "plans"), validatePlan, "plans");
  }
  corporaIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "corpora"), validateCorpus, "corpora");
  }
  dispositionsIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "dispositions"), validateDisposition, "dispositions");
  }
  shadowIn(home) {
    if (home === "private" && !this.privateHome) return [];
    return loadRecords(this.dir(home, "shadow"), validateShadowRecord, "shadow");
  }
  listPolicies(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) return this.policiesIn("private").sort((a, b) => a.id.localeCompare(b.id));
    const byId = new Map(this.policiesIn("public").map((p) => [p.id, p]));
    if (!opts.publicOnly) for (const p of this.policiesIn("private")) byId.set(p.id, p);
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  getPolicy(id, opts = {}) {
    return this.listPolicies(opts).find((p) => p.id === id);
  }
  getProof(id, opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) return this.proofsIn("private").find((proof) => proof.id === id);
    const byId = new Map(this.proofsIn("public").map((p) => [p.id, p]));
    if (!opts.publicOnly) for (const p of this.proofsIn("private")) byId.set(p.id, p);
    return byId.get(id);
  }
  listProofs(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) return this.proofsIn("private").sort((a, b) => a.id.localeCompare(b.id));
    const byId = new Map(this.proofsIn("public").map((proof) => [proof.id, proof]));
    if (!opts.publicOnly) for (const proof of this.proofsIn("private")) byId.set(proof.id, proof);
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  listPlans(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) return this.plansIn("private").sort((a, b) => a.id.localeCompare(b.id));
    const byId = new Map(this.plansIn("public").map((p) => [p.id, p]));
    if (!opts.publicOnly) for (const p of this.plansIn("private")) byId.set(p.id, p);
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  getPlan(id, opts = {}) {
    return this.listPlans(opts).find((p) => p.id === id);
  }
  getCorpus(policyId2, opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) return this.corporaIn("private").find((corpus) => corpus.policy_id === policyId2);
    const publicCorpus = this.corporaIn("public").find((corpus) => corpus.policy_id === policyId2);
    if (opts.publicOnly) return publicCorpus;
    return this.corporaIn("private").find((corpus) => corpus.policy_id === policyId2) ?? publicCorpus;
  }
  listEvidence(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) return this.evidenceIn("private").sort((a, b) => a.id.localeCompare(b.id));
    const byId = new Map(this.evidenceIn("public").map((e) => [e.id, e]));
    if (!opts.publicOnly) for (const e of this.evidenceIn("private")) byId.set(e.id, e);
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  getEvidence(id, opts = {}) {
    return this.listEvidence(opts).find((e) => e.id === id);
  }
  listDispositions(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    if (opts.privateOnly) {
      const records2 = this.dispositionsIn("private");
      currentHistoryDispositions(records2);
      return records2.sort((left, right) => left.id.localeCompare(right.id));
    }
    const byId = new Map(this.dispositionsIn("public").map((record) => [record.id, record]));
    if (!opts.publicOnly) for (const record of this.dispositionsIn("private")) byId.set(record.id, record);
    const records = [...byId.values()];
    currentHistoryDispositions(records);
    return records.sort((left, right) => left.id.localeCompare(right.id));
  }
  listShadowEvaluations(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    const records = opts.privateOnly ? this.shadowIn("private") : [...this.shadowIn("public"), ...opts.publicOnly ? [] : this.shadowIn("private")];
    const byId = new Map(records.filter((record) => record.record_type === "evaluation").map((record) => [record.id, record]));
    return [...byId.values()].sort((left, right) => left.observed_at.localeCompare(right.observed_at) || left.id.localeCompare(right.id));
  }
  listShadowDispositions(opts = {}) {
    if (opts.publicOnly && opts.privateOnly) throw new Error("choose only one of publicOnly or privateOnly");
    const records = opts.privateOnly ? this.shadowIn("private") : [...this.shadowIn("public"), ...opts.publicOnly ? [] : this.shadowIn("private")];
    const byId = new Map(records.filter((record) => record.record_type === "disposition").map((record) => [record.id, record]));
    const dispositions = [...byId.values()];
    currentShadowDispositions(dispositions);
    return dispositions.sort((left, right) => left.id.localeCompare(right.id));
  }
  homeOfPolicy(id) {
    if (this.privateHome && existsSync(artifactFile(this.dir("private", "policies"), `${id}.json`))) return "private";
    if (existsSync(artifactFile(this.dir("public", "policies"), `${id}.json`))) return "public";
    return void 0;
  }
  putPolicy(policy, opts = {}) {
    const parsed = PolicySpecSchema.parse(policy);
    const existing = this.homeOfPolicy(parsed.id);
    if (existing === "public" && parsed.data_class !== "public" && !opts.private) {
      throw new Error(`refusing to write ${parsed.data_class} policy ${parsed.id} into its existing public home; migrate it to the private overlay first`);
    }
    const home = opts.private ? "private" : existing ?? (parsed.data_class !== "public" || this.store.unified ? "private" : "public");
    const dir = this.ensureDir(home, "policies");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
  putProof(proof, policyId2, opts = {}) {
    const parsed = PolicyProofSchema.parse(proof);
    if (opts.private && opts.public) throw new Error("choose only one proof home");
    const home = opts.private ? "private" : opts.public ? "public" : this.homeOfPolicy(policyId2) ?? (parsed.data_class === "public" && !this.store.unified ? "public" : "private");
    if (home === "public" && parsed.data_class !== "public") {
      throw new Error(`refusing to write ${parsed.data_class} proof ${parsed.id} into the public home`);
    }
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const policy = this.getPolicy(policyId2, homeOpts);
    if (policy) {
      const composition = compositionDescendants(policy, this.listPolicies(homeOpts));
      assertCompositionBinding(policy, composition, parsed.composition);
      if (parsed.policy_hash !== policyProofHash(policy, composition)) throw new Error(`composite proof ${parsed.id} policy hash mismatch`);
      if (composition.length) {
        const plan = this.listPlans(homeOpts).find((candidate) => candidate.content_hash === parsed.plan_hash);
        if (!plan || plan.policy_candidate_hash !== parsed.policy_hash) throw new Error(`composite proof ${parsed.id} has no exact bound proof plan`);
        assertCompositionBinding(policy, composition, plan.composition);
      }
    }
    const dir = this.ensureDir(home, "proofs");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
  putPlan(plan, policyId2, opts = {}) {
    const parsed = validatePlan(plan);
    if (opts.private && opts.public) throw new Error("choose only one proof-plan home");
    const home = opts.private ? "private" : opts.public ? "public" : this.homeOfPolicy(policyId2) ?? (parsed.data_class === "public" && !this.store.unified ? "public" : "private");
    if (home === "public" && parsed.data_class !== "public") {
      throw new Error(`refusing to write ${parsed.data_class} proof plan ${parsed.id} into the public home`);
    }
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const policy = this.getPolicy(policyId2, homeOpts);
    if (policy) {
      const composition = compositionDescendants(policy, this.listPolicies(homeOpts));
      assertCompositionBinding(policy, composition, parsed.composition);
      if (parsed.policy_candidate_hash !== policyProofHash(policy, composition)) throw new Error(`composite plan ${parsed.id} policy hash mismatch`);
    }
    const dir = this.ensureDir(home, "plans");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
  putCorpus(corpus, policyId2) {
    const parsed = validateCorpus(corpus);
    if (parsed.policy_id !== policyId2) throw new Error(`corpus ${parsed.id} does not belong to policy ${policyId2}`);
    const home = this.homeOfPolicy(policyId2);
    if (!home) throw new Error(`cannot write corpus ${parsed.id}: policy ${policyId2} has no exact storage home`);
    const policy = this.getPolicy(policyId2, home === "public" ? { publicOnly: true } : { privateOnly: true });
    if (!policy || parsed.data_class !== policy.data_class || parsed.policy_hash !== policySemanticHash(policy)) {
      throw new Error(`corpus ${parsed.id} does not match policy ${policyId2} semantics/data class`);
    }
    const dir = this.ensureDir(home, "corpora");
    writeArtifact(dir, `${policyId2}.json`, encode(parsed));
    return parsed;
  }
  putEvidence(event, opts = {}) {
    const parsed = EvidenceEventSchema.parse(event);
    if (opts.private && opts.public) throw new Error("choose only one evidence home");
    const home = opts.private ? "private" : opts.public ? "public" : parsed.data_class !== "public" || this.store.unified ? "private" : "public";
    if (home === "public" && parsed.data_class !== "public") {
      throw new Error(`refusing to write ${parsed.data_class} evidence ${parsed.id} into the public home`);
    }
    const dir = this.ensureDir(home, "evidence");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
  putDisposition(disposition, policyId2) {
    const parsed = validateDisposition(disposition);
    if (parsed.policy_id !== policyId2) throw new Error(`history disposition ${parsed.id} does not belong to policy ${policyId2}`);
    const home = this.homeOfPolicy(policyId2);
    if (!home) throw new Error(`cannot write history disposition ${parsed.id}: policy ${policyId2} has no exact storage home`);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const policy = this.getPolicy(policyId2, homeOpts);
    const composition = policy ? compositionDescendants(policy, this.listPolicies(homeOpts)) : [];
    if (!policy || policy.data_class !== parsed.data_class || policy.proof !== parsed.proof_id || policyProofHash(policy, composition) !== parsed.policy_hash) {
      throw new Error(`history disposition ${parsed.id} does not match policy ${policyId2} semantics/proof/data class`);
    }
    const proof = this.getProof(parsed.proof_id, homeOpts);
    const receipt = proof?.replay_receipts.find((candidate) => candidate.leg === "accepted_history" && candidate.result === "violated" && candidate.commit === parsed.commit && candidate.deterministic_hash === parsed.receipt_hash);
    if (!proof || proof.policy_hash !== parsed.policy_hash || proof.plan_hash !== parsed.plan_hash || proof.data_class !== parsed.data_class || !receipt) {
      throw new Error(`history disposition ${parsed.id} does not match an exact violated accepted-history receipt in proof ${parsed.proof_id}`);
    }
    const records = this.listDispositions(homeOpts);
    const existing = records.find((record) => record.id === parsed.id);
    if (existing) return existing;
    const sameJudgment = records.find((record) => historyDispositionJudgmentHash(record) === historyDispositionJudgmentHash(parsed));
    if (sameJudgment) return sameJudgment;
    const hitRecords = records.filter((record) => record.policy_id === policyId2 && record.proof_id === parsed.proof_id && record.commit === parsed.commit);
    const current = currentHistoryDispositions(hitRecords)[0];
    if (current && parsed.supersedes !== current.id) {
      throw new Error(`history hit ${parsed.commit} already has current disposition ${current.id}; pass --supersedes ${current.id} to append a correction`);
    }
    if (!current && parsed.supersedes) throw new Error(`history disposition ${parsed.id} supersedes no current disposition for this proof hit`);
    currentHistoryDispositions([...records, parsed]);
    const dir = this.ensureDir(home, "dispositions");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
  putShadowEvaluation(evaluation, policyId2) {
    const parsed = validateShadowEvaluation(evaluation);
    if (parsed.policy_id !== policyId2) throw new Error(`shadow evaluation ${parsed.id} does not belong to policy ${policyId2}`);
    const home = this.homeOfPolicy(policyId2);
    if (!home) throw new Error(`cannot write shadow evaluation ${parsed.id}: policy ${policyId2} has no exact storage home`);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const policy = this.getPolicy(policyId2, homeOpts);
    const proof = policy?.proof ? this.getProof(policy.proof, homeOpts) : void 0;
    const composition = policy ? compositionDescendants(policy, this.listPolicies(homeOpts)) : [];
    if (!policy || !proof || policy.proof !== parsed.proof_id || proof.id !== parsed.proof_id || proof.plan_hash !== parsed.plan_hash || policyProofHash(policy, composition) !== parsed.policy_hash || proof.policy_hash !== parsed.policy_hash || policy.data_class !== parsed.data_class || parsed.evaluation.policy_id !== policyId2 || parsed.evaluation.evaluator.name !== proof.evaluator.name || parsed.evaluation.evaluator.version !== proof.evaluator.version || parsed.evaluation.deterministic_hash !== policyEvaluationContentHash(parsed.evaluation)) {
      throw new Error(`shadow evaluation ${parsed.id} does not match the current policy/proof/evaluation binding`);
    }
    const existing = this.listShadowEvaluations(homeOpts).find((record) => shadowEvaluationIdentityHash(record) === shadowEvaluationIdentityHash(parsed));
    if (existing) return existing;
    const dir = this.ensureDir(home, "shadow");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
  putShadowDisposition(disposition, policyId2) {
    const parsed = validateShadowDisposition(disposition);
    if (parsed.policy_id !== policyId2) throw new Error(`shadow disposition ${parsed.id} does not belong to policy ${policyId2}`);
    const home = this.homeOfPolicy(policyId2);
    if (!home) throw new Error(`cannot write shadow disposition ${parsed.id}: policy ${policyId2} has no exact storage home`);
    const homeOpts = home === "public" ? { publicOnly: true } : { privateOnly: true };
    const evaluation = this.listShadowEvaluations(homeOpts).find((record) => record.id === parsed.shadow_id);
    if (!evaluation || evaluation.evaluation.result !== "violated" || evaluation.policy_id !== parsed.policy_id || evaluation.proof_id !== parsed.proof_id || evaluation.policy_hash !== parsed.policy_hash || evaluation.evaluation.deterministic_hash !== parsed.evaluation_hash || evaluation.data_class !== parsed.data_class) {
      throw new Error(`shadow disposition ${parsed.id} does not match an exact violated shadow evaluation`);
    }
    const records = this.listShadowDispositions(homeOpts);
    const existing = records.find((record) => record.id === parsed.id);
    if (existing) return existing;
    const sameJudgment = records.find((record) => shadowDispositionJudgmentHash(record) === shadowDispositionJudgmentHash(parsed));
    if (sameJudgment) return sameJudgment;
    const evaluationRecords = records.filter((record) => record.shadow_id === parsed.shadow_id);
    const current = currentShadowDispositions(evaluationRecords)[0];
    if (current && parsed.supersedes !== current.id) {
      throw new Error(`shadow evaluation ${parsed.shadow_id} already has current disposition ${current.id}; pass --supersedes ${current.id} to append a correction`);
    }
    if (!current && parsed.supersedes) throw new Error(`shadow disposition ${parsed.id} supersedes no current disposition for this evaluation`);
    currentShadowDispositions([...records, parsed]);
    const dir = this.ensureDir(home, "shadow");
    writeArtifact(dir, `${parsed.id}.json`, encode(parsed));
    return parsed;
  }
};
function validatePlan(raw) {
  const plan = ProofPlanSchema.parse(raw);
  const hash = proofPlanContentHash(plan);
  if (plan.content_hash !== hash) throw new Error(`proof plan ${plan.id} content hash mismatch`);
  if (plan.id !== `plan_${shortHash(hash)}`) throw new Error(`proof plan ${plan.id} id does not match its canonical content`);
  return plan;
}
function validateCorpus(raw) {
  const corpus = ProofCorpusSchema.parse(raw);
  const hash = proofCorpusContentHash(corpus);
  if (corpus.content_hash !== hash) throw new Error(`proof corpus ${corpus.id} content hash mismatch`);
  if (corpus.id !== `corpus_${shortHash(hash)}`) throw new Error(`proof corpus ${corpus.id} id does not match its canonical content`);
  return corpus;
}
function validateDisposition(raw) {
  const disposition = HistoryDispositionSchema.parse(raw);
  const hash = historyDispositionContentHash(disposition);
  if (disposition.content_hash !== hash) throw new Error(`history disposition ${disposition.id} content hash mismatch`);
  if (disposition.id !== `disp_${shortHash(hash)}`) throw new Error(`history disposition ${disposition.id} id does not match its canonical content`);
  return disposition;
}
function validateShadowRecord(raw) {
  const record = ShadowRecordSchema.parse(raw);
  return record.record_type === "evaluation" ? validateShadowEvaluation(record) : validateShadowDisposition(record);
}
function validateShadowEvaluation(raw) {
  const record = ShadowRecordSchema.parse(raw);
  if (record.record_type !== "evaluation") throw new Error("expected a shadow evaluation record");
  const hash = shadowEvaluationContentHash(record);
  if (record.content_hash !== hash) throw new Error(`shadow evaluation ${record.id} content hash mismatch`);
  if (record.id !== `shadow_${shortHash(hash)}`) throw new Error(`shadow evaluation ${record.id} id does not match its canonical content`);
  if (record.evaluation.deterministic_hash !== policyEvaluationContentHash(record.evaluation)) throw new Error(`shadow evaluation ${record.id} receipt hash mismatch`);
  return record;
}
function validateShadowDisposition(raw) {
  const record = ShadowRecordSchema.parse(raw);
  if (record.record_type !== "disposition") throw new Error("expected a shadow disposition record");
  const hash = shadowDispositionContentHash(record);
  if (record.content_hash !== hash) throw new Error(`shadow disposition ${record.id} content hash mismatch`);
  if (record.id !== `sdisp_${shortHash(hash)}`) throw new Error(`shadow disposition ${record.id} id does not match its canonical content`);
  return record;
}
function movePolicyArtifactsToPrivate(publicHunchDir, privateHunchDir) {
  const counts = { policies: 0, proofs: 0, plans: 0, evidence: 0, corpora: 0, dispositions: 0, shadow: 0 };
  const specs = [
    { kind: "policies", parse: (value) => PolicySpecSchema.parse(value) },
    { kind: "proofs", parse: (value) => PolicyProofSchema.parse(value) },
    { kind: "plans", parse: validatePlan },
    { kind: "evidence", parse: (value) => EvidenceEventSchema.parse(value) },
    { kind: "corpora", parse: validateCorpus },
    { kind: "dispositions", parse: validateDisposition },
    { kind: "shadow", parse: validateShadowRecord }
  ];
  const staged = specs.map(({ kind, parse }) => {
    const from = join(publicHunchDir, kind);
    const to = join(privateHunchDir, kind);
    const pub = existsSync(from) ? loadRecords(from, parse, kind) : [];
    const keyFor = (record) => kind === "corpora" ? record.policy_id : record.id;
    const priv = new Map(loadRecords(to, parse, kind).map((r) => [keyFor(r), r]));
    return { kind, from, to, pub, priv, keyFor };
  });
  const dispositions = staged.find((entry) => entry.kind === "dispositions");
  if (dispositions) {
    const union = new Map([...dispositions.pub, ...dispositions.priv.values()].map((record) => [record.id, record]));
    currentHistoryDispositions([...union.values()]);
  }
  const shadow = staged.find((entry) => entry.kind === "shadow");
  if (shadow) {
    const union = new Map([...shadow.pub, ...shadow.priv.values()].map((record) => [record.id, record]));
    const shadowRecords = [...union.values()];
    const shadowEvaluations = shadowRecords.filter((record) => record.record_type === "evaluation");
    const shadowDispositions = shadowRecords.filter((record) => record.record_type === "disposition");
    currentShadowDispositions(shadowDispositions);
    const policyStage = staged.find((entry) => entry.kind === "policies");
    const proofStage = staged.find((entry) => entry.kind === "proofs");
    const policies = [...new Map([...policyStage.pub, ...policyStage.priv.values()].map((record) => [record.id, record])).values()];
    const proofs = new Map([...proofStage.pub, ...proofStage.priv.values()].map((record) => [record.id, record]));
    for (const evaluation of shadowEvaluations) {
      const policy = policies.find((record) => record.id === evaluation.policy_id);
      const proof = proofs.get(evaluation.proof_id);
      const composition = policy ? compositionDescendants(policy, policies) : [];
      if (!policy || !proof || policy.proof !== proof.id || proof.policy_hash !== evaluation.policy_hash || proof.plan_hash !== evaluation.plan_hash || policyProofHash(policy, composition) !== evaluation.policy_hash || evaluation.evaluation.policy_id !== policy.id || evaluation.evaluation.deterministic_hash !== policyEvaluationContentHash(evaluation.evaluation)) {
        throw new Error(`shadow evaluation ${evaluation.id} does not match migrated policy/proof semantics`);
      }
    }
    for (const disposition of shadowDispositions) {
      const evaluation = shadowEvaluations.find((record) => record.id === disposition.shadow_id);
      if (!evaluation || evaluation.evaluation.result !== "violated" || evaluation.policy_id !== disposition.policy_id || evaluation.proof_id !== disposition.proof_id || evaluation.policy_hash !== disposition.policy_hash || evaluation.evaluation.deterministic_hash !== disposition.evaluation_hash) {
        throw new Error(`shadow disposition ${disposition.id} does not match migrated evaluation`);
      }
    }
  }
  for (const { kind, from, to, pub, priv, keyFor } of staged) {
    storeArtifactPath(dirname(from), basename2(from));
    if (!pub.length && !existsSync(from)) continue;
    storeArtifactPath(dirname(to), basename2(to));
    mkdirSync(to, { recursive: true });
    storeArtifactPath(dirname(to), basename2(to));
    for (const rec of pub) {
      const key = keyFor(rec);
      if (!priv.has(key)) writeArtifact(to, `${key}.json`, encode(rec));
    }
    storeArtifactPath(dirname(from), basename2(from));
    rmSync(from, { recursive: true, force: true });
    counts[kind] = pub.length;
  }
  return counts;
}

export {
  canonicalJson,
  canonicalHash,
  policySemanticHash,
  proofPlanContentHash,
  proofEvaluationHash,
  policyId,
  proofId,
  POLICY_IR_VERSION,
  POLICY_EVALUATOR,
  MUTATION_ENGINE,
  BEHAVIOR_POLICY_EVALUATOR,
  BEHAVIOR_MUTATION_ENGINE,
  DataClassSchema,
  StructuralDeltaSchema,
  EvidenceEventSchema,
  PolicySpecSchema,
  ProofPlanSchema,
  PolicyEvaluationSchema,
  ReplayReceiptSchema,
  HistoryDispositionClassificationSchema,
  MutationReceiptSchema,
  PolicyProofSchema,
  compileProofCorpus,
  oppositeExceptionAssertions,
  exceptionScopeIsNarrower,
  compositionDescendants,
  policyCompositionBinding,
  policyProofHash,
  assertCompositionBinding,
  compileHistoryDisposition,
  currentHistoryDispositions,
  assessHistoryDispositions,
  compileShadowEvaluation,
  compileShadowDisposition,
  currentShadowDispositions,
  scoreShadowPrecision,
  PolicyRepository,
  movePolicyArtifactsToPrivate
};
