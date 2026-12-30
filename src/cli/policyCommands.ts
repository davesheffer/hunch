// Policies, the constitution and project DNA.
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findRoot } from "../core/paths.js";
import { registerRemovedCommands } from "./removed.js";
import { answeredAbove, hasMemory } from "./homeCommand.js";
import { HunchStore } from "../store/hunchStore.js";
import { selectEmbedder } from "../store/embedder.js";
import { assertCompleteRepoScan, indexRepo, scanRepo } from "../extractors/indexer.js";
import { isGitRepo, revExists, revParse } from "../extractors/git.js";
import type { MemoryHome } from "../integrations/sync.js";
import { discoverProjectDna, evaluateProjectDnaMatch, type ProjectDnaArtifact } from "../core/projectDna.js";
import { diffProjectDna } from "../core/projectDnaDelta.js";
import { projectDnaDeliverySupplement } from "../core/projectDnaDelivery.js";
import { compareCandidates } from "../core/compare.js";
import { ConstitutionService, policyEvaluationEnvelope } from "../constitution/service.js";
import { renderPolicyEvaluations } from "../constitution/renderEvaluations.js";
import { sourceGraphSnapshot } from "../constitution/evaluator.js";
import { renderProofCard } from "../constitution/card.js";
import { HistoryDispositionClassificationSchema } from "../constitution/schema.js";
import { GRAPH_KEPT_LOCAL, keepNewGraphLocal } from "../integrations/gitFootprint.js";
import { dim } from "./invocation.js";
import {
  storeFor, pumpMemoryHome, pumpMemoryHomes, gatePerson, fail,
} from "./commandShared.js";

function pumpPolicyHome(store: HunchStore, root: string, service: ConstitutionService, policyId: string, message: string): void {
  const home = service.repository.homeOfPolicy(policyId);
  if (!home) throw new Error(`policy ${policyId} has no exact storage home`);
  pumpMemoryHome(store, root, home, message);
}

export function registerPolicyCommands(program: Command): void {
  // ---- policy (Hunch Constitution — versioned policy/proof lifecycle) -------
  const policyCmd = program
    .command("policy")
    .description("Work with policies: rules about the structure of the code, tested against your history first.");

  policyCmd
    .command("list")
    .description("List the policies.")
    .option("--state <state>", "filter by lifecycle state")
    .option("--public-only", "exclude private-overlay policy records")
    .option("--json", "emit id/state/severity/statement/authority/proof/data_class as JSON (the VS Code panel's data source)")
    .action((opts: { state?: string; publicOnly?: boolean; json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const policies = new ConstitutionService(store, root).list({ state: opts.state, publicOnly: opts.publicOnly });
        if (opts.json) {
          console.log(JSON.stringify(policies.map((p) => ({
            id: p.id, state: p.state, severity: p.severity, statement: p.statement,
            authority: p.authority, proof: p.proof, data_class: p.data_class, topic: p.topic,
          }))));
          return;
        }
        if (!policies.length) {
          console.log("No Constitution policies found.");
          return;
        }
        for (const p of policies) {
          console.log(`${p.id}  [${p.state}] [${p.severity}] ${p.statement}${p.data_class === "public" ? "" : ` [${p.data_class}]`}`);
        }
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("show")
    .description("Show one policy.")
    .argument("<id>", "policy id")
    .option("--proof", "include the linked proof artifact")
    .option("--public-only", "exclude private-overlay policy records")
    .action((id: string, opts: { proof?: boolean; publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const policy = service.get(id, { publicOnly: opts.publicOnly });
        const output: { policy: typeof policy; proof?: unknown } = { policy };
        if (opts.proof && policy.proof) output.proof = service.proof(policy.proof, { publicOnly: opts.publicOnly });
        console.log(JSON.stringify(output, null, 2));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("corpus")
    .description("Give a policy known good and known bad commits to be tested on.")
    .argument("<id>", "policy id")
    .option("--import <file>", "JSON file with known_bad/known_good ref and label arrays; known_good may include attestation { actor, reason }")
    .option("--public-only", "exclude private-overlay policy/corpus records when inspecting")
    .action((id: string, opts: { import?: string; publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        if (opts.import) {
          if (opts.publicOnly) throw new Error("--public-only cannot be combined with --import");
          const file = resolve(root, opts.import);
          const corpus = service.importCorpus(id, JSON.parse(readFileSync(file, "utf8")));
          pumpPolicyHome(store, root, service, id, `hunch: import policy corpus ${id}`);
          const attestedGood = corpus.known_good.filter((fixture) => !!fixture.attestation).length;
          console.log(`✓ imported ${corpus.id} for ${corpus.policy_id}: ${corpus.known_bad.length} known bad, ${corpus.known_good.length} known good (${attestedGood} human-attested)`);
          console.log(`  hash: ${corpus.content_hash} · home follows policy data class (${corpus.data_class})`);
        } else {
          console.log(JSON.stringify(service.corpus(id, { publicOnly: opts.publicOnly }), null, 2));
        }
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("card")
    .description("Show what a policy says, how it was tested and what to do next.")
    .argument("<id>", "policy id")
    .option("--json", "emit the canonical proof-card object")
    .option("--public-only", "exclude private-overlay policy/proof records")
    .action((id: string, opts: { json?: boolean; publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const card = new ConstitutionService(store, root).card(id, { publicOnly: opts.publicOnly });
        console.log(opts.json ? JSON.stringify(card, null, 2) : renderProofCard(card));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("compile")
    .description("Make a policy draft from a decision.")
    .argument("<decision-id>", "source decision id")
    .option("--through <selector>", "compile a negative boundary as must-pass-through via this symbol selector")
    .option("--private", "write the policy/proof only to the configured private overlay")
    .action((decisionId: string, opts: { through?: string; private?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const policy = service.compile(decisionId, opts);
        pumpPolicyHome(store, root, service, policy.id, `hunch: compile policy ${policy.id}`);
        console.log(`✓ compiled ${policy.id} [${policy.state}] — ${policy.statement}`);
        console.log(`  ${policy.assertion.kind}: ${JSON.stringify(policy.assertion)}`);
        console.log("  authority: none; this candidate cannot block until proved and explicitly accepted by a human.");
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("plan")
    .description("Show how a draft would be tested.")
    .argument("<id>", "policy id")
    .option("--history <n>", "maximum accepted-history commits", "20")
    .option("--mutations <n>", "maximum deterministic mutations", "3")
    .option("--minutes <n>", "total future replay budget in minutes", "5")
    .option("--public-only", "exclude private-overlay policy/evidence records")
    .action((id: string, opts: { history: string; mutations: string; minutes: string; publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const values = [opts.history, opts.mutations, opts.minutes].map(Number);
        if (values.slice(0, 2).some((n) => !Number.isFinite(n) || n < 0) || !Number.isFinite(values[2]) || values[2]! <= 0) {
          throw new Error("history/mutation budgets must be non-negative and minutes must be positive");
        }
        const service = new ConstitutionService(store, root);
        const plan = service.plan(id, {
          maxCommits: values[0],
          maxMutations: values[1],
          maxMinutes: values[2],
          publicOnly: opts.publicOnly,
        });
        if (opts.publicOnly) pumpMemoryHome(store, root, "public", `hunch: plan policy ${id}`);
        else pumpPolicyHome(store, root, service, id, `hunch: plan policy ${id}`);
        console.log(JSON.stringify(plan, null, 2));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("prove")
    .description("Test a draft against your history and broken copies of your code.")
    .argument("<id>", "policy id")
    .action((id: string) => {
      const { store, root } = storeFor();
      try {
        // Asked first: an unknown id must not index, commit, or create a .hunch/ folder.
        if (!new ConstitutionService(store, root).repository.homeOfPolicy(id)) return fail(`no policy ${id}`);
        if (keepNewGraphLocal(store, root)) console.error(GRAPH_KEPT_LOCAL);
        indexRepo(store, root, { churn: false, requireClean: true, requireComplete: true });
        store.reindex();
        // The selected policy may be private. Keep its identifier in the exact
        // artifact-home commit below, never in the public derived-graph history.
        pumpMemoryHome(store, root, "public", "hunch: refresh derived graph for policy proof");
        const service = new ConstitutionService(store, root);
        const { policy, proof } = service.prove(id);
        const policyHome = service.repository.homeOfPolicy(id);
        if (!policyHome) throw new Error(`policy ${id} has no exact storage home`);
        pumpMemoryHome(store, root, policyHome, `hunch: prove policy ${id}`);
        console.log(`POLICY PROOF  ${policy.id}`);
        console.log(`  state: ${policy.state} · class: ${proof.proof_class} · proof: ${proof.id}`);
        console.log(`  current: ${proof.current.satisfied} satisfied · ${proof.current.violated} violated · ${proof.current.unknown} unknown · ${proof.current.error} error`);
        console.log(`  known bad: ${proof.known_bad.violated}/${proof.known_bad.total} caught · known good: ${proof.known_good.satisfied}/${proof.known_good.total} satisfied`);
        console.log(`  accepted history: ${proof.accepted_history.total} evaluated · ${proof.accepted_history.violated} unclassified hit · ${proof.accepted_history.unknown} unknown · ${proof.accepted_history.error} error`);
        console.log(`  mutations: ${proof.mutations.violated}/${proof.mutations.total} caught · ${Object.keys(proof.mutations.operator_coverage).join(", ") || "none"}`);
        for (const limitation of proof.limitations) console.log(`  limitation: ${limitation}`);
        console.log(policy.activation_gate?.status === "blocked"
          ? `  next: inspect hunch policy card ${policy.id}; this draft can never be activated; drop it with hunch policy retire ${policy.id} --actor human:<you> --reason "..."`
          : "  next: hunch policy accept " + policy.id + " --advisory|--blocking --actor human:<identity>");
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("history")
    .description("Look at, or label, past commits that would have failed.")
    .argument("<id>", "policy id")
    .option("--commit <sha>", "full 40-character accepted-history commit SHA")
    .option("--classify <kind>", "true_positive_actionable | true_positive_accepted_exception | false_positive_selector | false_positive_semantics | false_positive_stale | unknown_insufficient_parser")
    .option("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .option("--reason <reason>", "bounded audited reason for the classification")
    .option("--supersedes <id>", "current disposition id when appending a corrected classification")
    .option("--public-only", "exclude private-overlay policy/disposition records when inspecting")
    .action((id: string, opts: { commit?: string; classify?: string; actor?: string; reason?: string; supersedes?: string; publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const writing = !!opts.commit || !!opts.classify || !!opts.actor || !!opts.reason || !!opts.supersedes;
        if (writing) {
          if (opts.publicOnly) throw new Error("--public-only cannot be combined with history classification");
          if (!opts.commit || !opts.classify || !opts.actor || !opts.reason) {
            throw new Error("history classification requires --commit, --classify, --actor, and --reason");
          }
          const classification = HistoryDispositionClassificationSchema.parse(opts.classify);
          const disposition = service.classifyHistory(id, opts.commit, classification, opts.actor, opts.reason, { supersedes: opts.supersedes });
          pumpPolicyHome(store, root, service, id, `hunch: classify policy history ${id}`);
          console.log(`✓ recorded ${disposition.id}: ${disposition.classification} for ${disposition.commit}`);
          console.log(`  proof: ${disposition.proof_id} · actor: ${disposition.actor} · home follows policy data class (${disposition.data_class})`);
          console.log("  classification grants no activation authority; blocking still requires an explicit human policy acceptance.");
        } else {
          console.log(JSON.stringify(service.historyDispositions(id, { publicOnly: opts.publicOnly }), null, 2));
        }
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("shadow")
    .description("Try a policy silently and look at the results.")
    .argument("<id>", "policy id")
    .option("--record", "record the current deterministic evaluation once for this exact graph receipt")
    .option("--event <id>", "shadow evaluation id to classify")
    .option("--classify <kind>", "true_positive_actionable | true_positive_accepted_exception | false_positive_selector | false_positive_semantics | false_positive_stale | unknown_insufficient_parser")
    .option("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .option("--reason <reason>", "bounded audited reason for the classification")
    .option("--supersedes <id>", "current shadow disposition id when appending a correction")
    .option("--min-applicable <n>", "minimum recent applicable changes for P4 review eligibility", "20")
    .option("--recent <n>", "maximum recent applicable changes in the precision window", "100")
    .option("--max-unknown-error-rate <rate>", "exclusive unknown/error-rate ceiling", "0.01")
    .option("--public-only", "exclude private-overlay shadow records when inspecting")
    .action((id: string, opts: {
      record?: boolean;
      event?: string;
      classify?: string;
      actor?: string;
      reason?: string;
      supersedes?: string;
      minApplicable: string;
      recent: string;
      maxUnknownErrorRate: string;
      publicOnly?: boolean;
    }) => {
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const classifying = !!opts.event || !!opts.classify || !!opts.actor || !!opts.reason || !!opts.supersedes;
        if (opts.record && classifying) throw new Error("choose either --record or a shadow classification, not both");
        if ((opts.record || classifying) && opts.publicOnly) throw new Error("--public-only cannot be combined with shadow writes");
        if (opts.record) {
          const graphScan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
          assertCompleteRepoScan(graphScan);
          const snapshot = sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components);
          const record = service.recordShadow(id, { snapshot, behavior: { workspace: "working" } });
          const policyHome = service.repository.homeOfPolicy(id);
          if (!policyHome) throw new Error(`policy ${id} has no exact storage home`);
          pumpMemoryHome(store, root, policyHome, `hunch: record policy shadow ${id}`);
          console.log(`✓ recorded ${record.id}: ${record.evaluation.result} on ${record.evaluation.repository.graph_hash}`);
          console.log("  shadow recording never warns, blocks, changes lifecycle, or grants authority.");
          return;
        }
        if (classifying) {
          if (!opts.event || !opts.classify || !opts.actor || !opts.reason) {
            throw new Error("shadow classification requires --event, --classify, --actor, and --reason");
          }
          const classification = HistoryDispositionClassificationSchema.parse(opts.classify);
          const disposition = service.classifyShadow(id, opts.event, classification, opts.actor, opts.reason, { supersedes: opts.supersedes });
          pumpPolicyHome(store, root, service, id, `hunch: classify policy shadow ${id}`);
          console.log(`✓ recorded ${disposition.id}: ${disposition.classification} for ${disposition.shadow_id}`);
          console.log("  disposition changes measurement only; it cannot activate or block.");
          return;
        }
        const minApplicable = Number(opts.minApplicable);
        const recentApplicable = Number(opts.recent);
        const maxUnknownErrorRate = Number(opts.maxUnknownErrorRate);
        console.log(JSON.stringify(service.shadowReport(id, { minApplicable, recentApplicable, maxUnknownErrorRate }, { publicOnly: opts.publicOnly }), null, 2));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("accept")
    .description("Turn a tested policy on.")
    .argument("<id>", "policy id")
    .option("--advisory", "activate as advisory")
    .option("--blocking", "activate as blocking")
    .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .action(async (id: string, opts: { advisory?: boolean; blocking?: boolean; actor: string }) => {
      if (!!opts.advisory === !!opts.blocking) return fail("choose exactly one of --advisory or --blocking");
      if (!await gatePerson("activate a policy", id)) return;
      const { store, root } = storeFor();
      try {
        const mode = opts.blocking ? "blocking" : "advisory";
        const service = new ConstitutionService(store, root);
        const policy = service.approve(id, mode, opts.actor);
        pumpPolicyHome(store, root, service, id, `hunch: accept policy ${id}`);
        console.log(`✓ ${policy.id} is ${policy.state} by ${policy.authority?.actor} (revision ${policy.revision})`);
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("withdraw")
    .description("Take back your approval of an advisory policy.")
    .argument("<id>", "policy id")
    .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .requiredOption("--reason <reason>", "audited withdrawal reason")
    .action(async (id: string, opts: { actor: string; reason: string }) => {
      if (!await gatePerson("withdraw a policy", id)) return;
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const policy = service.withdraw(id, opts.actor, opts.reason);
        pumpPolicyHome(store, root, service, id, `hunch: withdraw policy ${id}`);
        console.log(`✓ ${policy.id} withdrawn to ${policy.state}; authority returned to the human pool (revision ${policy.revision})`);
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("retire")
    .description("Retire a policy, or drop a draft.")
    .argument("<id>", "policy id")
    .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .requiredOption("--reason <reason>", "audited retirement reason")
    .action(async (id: string, opts: { actor: string; reason: string }) => {
      if (!await gatePerson("retire a policy", id)) return;
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const policy = service.retire(id, opts.actor, opts.reason);
        pumpPolicyHome(store, root, service, id, `hunch: retire policy ${id}`);
        console.log(`✓ ${policy.id} retired; window closed, history retained (revision ${policy.revision})`);
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("demote")
    .description("Make a blocking policy advisory.")
    .argument("<id>", "policy id")
    .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .requiredOption("--reason <reason>", "audited demotion reason")
    .action(async (id: string, opts: { actor: string; reason: string }) => {
      if (!await gatePerson("demote a policy", id)) return;
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const policy = service.demote(id, opts.actor, opts.reason);
        pumpPolicyHome(store, root, service, id, `hunch: demote policy ${id}`);
        console.log(`✓ ${policy.id} demoted to ${policy.state}; history retained (revision ${policy.revision})`);
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("exception")
    .description("Link a narrower policy as an exception to a wider one.")
    .argument("<id>", "narrow exception policy id")
    .requiredOption("--parent <id>", "broader parent policy id")
    .requiredOption("--actor <identity>", "explicit human identity: human:, github:, or git:")
    .requiredOption("--reason <reason>", "audited reason this narrow opposite is intentional")
    .action(async (id: string, opts: { parent: string; actor: string; reason: string }) => {
      if (!await gatePerson("link a policy exception", id)) return;
      const { store, root } = storeFor();
      try {
        const service = new ConstitutionService(store, root);
        const policy = service.linkException(id, opts.parent, opts.actor, opts.reason);
        pumpPolicyHome(store, root, service, id, `hunch: link policy exception ${id}`);
        console.log(`✓ ${policy.id} linked as a non-blocking exception of ${policy.exception_of} (revision ${policy.revision})`);
        console.log("  proof and authority cleared; composition remains advisory until separately proved.");
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("relations")
    .description("Show those links.")
    .argument("<id>", "policy id")
    .option("--public-only", "exclude private-overlay policy records")
    .action((id: string, opts: { publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const relations = new ConstitutionService(store, root).relations(id, { publicOnly: opts.publicOnly });
        console.log(JSON.stringify(relations, null, 2));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("consolidation")
    .description("Show whether several policies could be one.")
    .argument("<id>", "anchor policy id")
    .option("--public-only", "exclude private-overlay policy records")
    .action((id: string, opts: { publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const candidate = new ConstitutionService(store, root).consolidation(id, { publicOnly: opts.publicOnly });
        console.log(JSON.stringify(candidate, null, 2));
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  policyCmd
    .command("evaluate")
    .description("Check the code against one policy or all.")
    .argument("[id]", "optional policy id")
    .option("--active", "evaluate active policies only")
    .option("--public-only", "exclude private-overlay policies and graph records")
    .option("--staged", "evaluate policies against the staged index snapshot")
    .option("--working", "evaluate policies against all staged, unstaged, and safe untracked source (the default)")
    .option("--commit <sha>", "evaluate policies at an exact commit")
    .option("--strict", "exit non-zero on an authorized blocking violation or evaluator error")
    .option("--json", "emit canonical receipt objects as JSON")
    .action((id: string | undefined, opts: { active?: boolean; publicOnly?: boolean; staged?: boolean; working?: boolean; commit?: string; strict?: boolean; json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const sources = [opts.staged && "--staged", opts.working && "--working", opts.commit && "--commit"].filter(Boolean);
        if (sources.length > 1) throw new Error(`pick one executable-behavior snapshot source (got ${sources.join(", ")})`);
        if (opts.commit && !revExists(opts.commit, root)) throw new Error(`--commit ref "${opts.commit}" does not resolve`);
        const exactCommit = opts.commit ? revParse(`${opts.commit}^{commit}`, root) : undefined;
        const behavior = opts.staged ? { workspace: "staged" as const }
          : opts.working ? { workspace: "working" as const }
            : exactCommit ? { commit: exactCommit }
              : { workspace: "working" as const };
        const service = new ConstitutionService(store, root);
        // Evaluation is a read. Static and executable policy legs select the
        // same source surface, and the receipt binds exact raw bytes plus graph
        // topology. Default to the complete working view so new safe untracked
        // code participates without ever publishing derived JSON.
        const semanticSource = exactCommit ? { kind: "commit" as const, ref: exactCommit }
          : opts.staged ? { kind: "staged" as const }
            : { kind: "working" as const };
        const graphScan = scanRepo(store, root, { history: false, source: semanticSource });
        assertCompleteRepoScan(graphScan);
        const snapshot = sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components);
        const results = service.evaluate({ id, activeOnly: opts.active, publicOnly: opts.publicOnly, behavior, snapshot });
        if (opts.json) console.log(JSON.stringify(results.map(policyEvaluationEnvelope), null, 2));
        else renderPolicyEvaluations(results).forEach((line) => console.log(line));
        if (opts.strict && results.some((r) => r.blocks || r.strict_error)) process.exitCode = 1;
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  registerRemovedCommands(policyCmd, "policy");

  // ---- constitution (deterministic evidence -> candidate bootstrap) --------
  const constitutionCmd = program
    .command("constitution")
    .description("Look for policy drafts in what is already recorded.");

  constitutionCmd
    .command("bootstrap")
    .description("Propose at most three policy drafts.")
    .option("--since <duration>", "evidence window, e.g. 90d or 12w", "90d")
    .option("--max-candidates <n>", "maximum surfaced candidates (hard-capped at 3)", "3")
    .option("--public-only", "read/write only public evidence and policies")
    .option("--private", "read/write only the configured private overlay")
    .option("--history", "use exact first-parent deltas from human-confirmed fix/revert decisions; ambiguous deltas remain uncompilable")
    .action((opts: { since: string; maxCandidates: string; publicOnly?: boolean; private?: boolean; history?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const requested = Number(opts.maxCandidates);
        if (!Number.isFinite(requested) || requested <= 0) throw new Error("--max-candidates must be a positive number");
        if (opts.history) {
          if (!opts.publicOnly && keepNewGraphLocal(store, root)) console.error(GRAPH_KEPT_LOCAL);
          indexRepo(store, root, { churn: false, requireClean: true });
          store.reindex();
          pumpMemoryHome(store, root, "public", "hunch: refresh Constitution history graph");
        }
        const report = new ConstitutionService(store, root).bootstrap({
          since: opts.since,
          maxCandidates: requested,
          publicOnly: opts.publicOnly,
          privateOnly: opts.private,
          history: opts.history,
        });
        console.log(`Constitution ${opts.history ? "history " : ""}bootstrap: scanned ${report.scanned} decision(s), ${report.eligible} eligible`);
        for (const candidate of report.compiled) {
          console.log(`  + ${candidate.policy.id} [${candidate.policy.state}] ${candidate.policy.statement}`);
          console.log(`    evidence: ${candidate.evidence.id} · ${candidate.policy.assertion.kind} · authority: none`);
        }
        console.log(`  ${report.compiled.length} compiled · ${report.covered} already covered · ${report.conflicted} conflicted · ${report.deferred} deferred by max-three cap · ${report.uncompilable} uncompilable`);
        if (!report.compiled.length) console.log("  No new candidates; existing policy lifecycle states were left untouched.");
        const homes: MemoryHome[] = opts.publicOnly ? ["public"] : opts.private ? ["private"] : store.unified ? ["private"] : store.privateDir ? ["public", "private"] : ["public"];
        pumpMemoryHomes(store, root, homes, "hunch: bootstrap Constitution candidates");
      } catch (e) {
        fail((e as Error).message);
      } finally {
        store.close();
      }
    });

  registerRemovedCommands(constitutionCmd, "constitution");

  // ---- dna (read-only, exact-revision repository convention profile) -------
  const dnaCmd = program
    .command("dna")
    .description("The project on one card: why it is the way it is, how the team writes, and what Hunch takes.")
    .action(async () => {
      const [{ dnaCard }, { measureFootprint }] = await Promise.all([import("./dnaCard.js"), import("../core/footprint.js")]);
      const root = findRoot();
      if (!hasMemory(root)) return void answeredAbove(root, ["dna"]);
      const footprint = await measureFootprint(root), { store } = storeFor();
      try { console.log(dnaCard(store, root, footprint)); } finally { store.close(); }
    });

  dnaCmd
    .command("inspect")
    .description("Show the habits found in one version of the project.")
    .option("--ref <ref>", "Git commit/ref to inspect", "HEAD")
    .option("--json", "emit the complete machine-readable profile")
    .action((opts: { ref: string; json?: boolean }) => {
      try {
        const profile = discoverProjectDna(findRoot(), opts.ref);
        if (opts.json) {
          console.log(JSON.stringify(profile, null, 2));
          return;
        }
        console.log(`Project DNA at ${profile.repository_revision}`);
        console.log(`Profile: ${profile.profile_id} (${profile.content_hash})`);
        console.log(`Evidence: ${profile.history_sample_count} commit subject(s), ${profile.source_files.length} convention file(s)`);
        if (profile.source_files.length) console.log(`Sources: ${profile.source_files.join(", ")}`);
        console.log(`\nTRAITS (${profile.traits.length})`);
        for (const trait of profile.traits) {
          console.log(`  ${trait.id}  [${trait.category}/${trait.confidence.toFixed(3)}] ${trait.claim}`);
          console.log(`    ${trait.evidence.map((evidence) => `${evidence.ref} @ ${evidence.revision.slice(0, 12)} (${evidence.content_hash})`).join("; ")}`);
        }
        console.log("\nAdvisory observation only; no trait was adopted into graph authority.");
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    });

  dnaCmd
    .command("match")
    .description("Score a title or message against the habits.")
    .requiredOption("--kind <kind>", "artifact kind: commit, pull_request, issue, or message")
    .requiredOption("--title <title>", "artifact title or commit subject")
    .option("--body <body>", "artifact body (for example a PR description)")
    .option("--ref <ref>", "Git commit/ref whose DNA should be used", "HEAD")
    .option("--json", "emit the complete machine-readable match envelope")
    .action((opts: { kind: string; title: string; body?: string; ref: string; json?: boolean }) => {
      try {
        if (!( ["commit", "pull_request", "issue", "message"] as const).includes(opts.kind as ProjectDnaArtifact["kind"])) {
          return fail("--kind must be commit, pull_request, issue, or message");
        }
        const profile = discoverProjectDna(findRoot(), opts.ref);
        const match = evaluateProjectDnaMatch(profile, {
          kind: opts.kind as ProjectDnaArtifact["kind"],
          title: opts.title,
          body: opts.body,
        });
        if (opts.json) {
          console.log(JSON.stringify(match, null, 2));
          return;
        }
        console.log(`Project Match: ${match.score === null ? "not enough deterministic checks" : `${match.score.toFixed(1)}/100`}`);
        console.log(`Profile: ${match.profile_id} @ ${match.repository_revision}`);
        for (const check of match.checks.filter((candidate) => candidate.applicable)) {
          console.log(`  ${check.passed ? "PASS" : "FAIL"}  ${check.key} — ${check.detail}`);
        }
        console.log("Advisory only; the score does not grant or change enforcement authority.");
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    });

  dnaCmd
    .command("context")
    .description("Show the lines an assistant gets.")
    .option("--ref <ref>", "Git commit/ref to inspect", "HEAD")
    .option("--traits <count>", "maximum traits in the orientation slice", "8")
    .option("--json", "emit the complete machine-readable supplement")
    .action((opts: { ref: string; traits: string; json?: boolean }) => {
      try {
        const traitCap = Number(opts.traits);
        const supplement = projectDnaDeliverySupplement(discoverProjectDna(findRoot(), opts.ref), traitCap);
        if (opts.json) console.log(JSON.stringify(supplement, null, 2));
        else console.log(supplement?.text ?? "No evidence-backed Project DNA traits yet.");
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    });

  dnaCmd
    .command("diff")
    .description("Compare two versions.")
    .argument("<from>", "older Git revision")
    .argument("<to>", "newer Git revision")
    .option("--json", "emit the complete sealed delta")
    .action((from: string, to: string, opts: { json?: boolean }) => {
      try {
        const root = findRoot();
        const delta = diffProjectDna(discoverProjectDna(root, from), discoverProjectDna(root, to));
        if (opts.json) {
          console.log(JSON.stringify(delta, null, 2));
          return;
        }
        console.log(`Project DNA drift ${delta.delta_id}: ${delta.changed ? `${delta.changes.length} change(s)` : "no observed change"}`);
        for (const change of delta.changes) console.log(`  ${change.kind}  ${change.key}`);
        console.log("Observation only; no Project DNA profile or graph authority was rewritten.");
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    });

  // ---- compare (rank N candidate solutions by architectural fit) ------------
  program
    .command("compare")
    .description("Rank branches that solve the same task by how well they fit the memory.")
    .argument("<candidates...>", "refs to compare (branches or commits), e.g. feat-a feat-b feat-c")
    .option("--base <ref>", "base to diff each candidate against (3-dot, since merge-base)", "main")
    .action((candidates: string[], opts: { base: string }) => {
      const { store, root } = storeFor();
      if (!isGitRepo(root)) { store.close(); return fail("compare needs a git repo"); }
      if (!revExists(opts.base, root)) { store.close(); return fail(`base ref "${opts.base}" not found (pass --base <ref>)`); }
      const unknown = candidates.filter((ref) => !revExists(ref, root));
      if (unknown.length) { store.close(); return fail(`no branch or commit named ${unknown.map((ref) => `"${ref}"`).join(", ")}`); }
      store.reindex();
      const ranked = compareCandidates(store, root, opts.base, candidates);
      const icon = (v: string) => (v === "pass" ? "✅" : v === "warn" ? "⚠️ " : "⛔");
      console.log(`Candidates vs ${opts.base} — best architectural fit first:\n`);
      ranked.forEach((c, i) => {
        if (c.error) { console.log(`  ${i + 1}. ${c.ref} — ${c.error}`); return; }
        const best = i === 0 ? dim("  ← best fit") : "";
        console.log(`  ${i + 1}. ${icon(c.verdict)} ${c.ref}  [${c.verdict}]  ${c.blocking} blocking · ${c.direct} direct · ${c.near} near · ${c.vetoes} veto · ${c.redundant} redundant  (${c.files} files)${best}`);
      });
      store.close();
    });

  // ---- embed (opt-in semantic search) ---------------------------------------
  program
    .command("embed")
    .description("Prepare search by meaning. Needs an extra package.")
    .option("--batch <n>", "embedding batch size", "32")
    .action(async (opts: { batch: string }) => {
      const { store } = storeFor();
      const embedder = await selectEmbedder();
      if (!embedder) {
        console.log("Semantic search needs a local embedding model, which isn't installed.");
        console.log("  Enable it:  npm i -g @huggingface/transformers   (then re-run `hunch embed`)");
        console.log("  Until then, `hunch query` uses fast keyword (FTS) search — no setup needed.");
        store.close();
        return; // not an error: the lean install simply doesn't have semantic search
      }
      store.json.ensureDirs();
      store.reindex(); // make `search` + doc hashes current before embedding
      const stats = store.embeddingStats(embedder.id);
      const todo = stats.total - stats.embedded;
      if (todo === 0) {
        console.log(`✓ All ${stats.total} doc(s) already embedded (model ${embedder.id}). Nothing to do.`);
        store.close();
        return;
      }
      process.stdout.write(`Embedding ${todo} doc(s) with ${embedder.id} (first run downloads the model ~90MB, one time)…\n`);
      try {
        const res = await store.embedAll(embedder, {
          batch: Number(opts.batch),
          onProgress: (done, total) => process.stdout.write(`\r  ${done}/${total} embedded   `),
        });
        process.stdout.write("\n");
        console.log(`✓ embedded ${res.embedded} doc(s) (${res.skipped} already current). Model: ${embedder.id}.`);
        console.log(`  Try:  hunch query --semantic "<question>"   — the MCP server uses it automatically.`);
      } catch (e) {
        // The availability probe (createRequire.resolve) can succeed while the
        // runtime ESM import/model load fails — e.g. the package is only
        // resolvable via NODE_PATH, or a native backend is missing. Degrade with
        // an actionable hint instead of a stack trace; queries stay on keyword search.
        process.stdout.write("\n");
        console.log("Semantic model is present but failed to load — staying on keyword (FTS) search.");
        console.log(`  reason: ${(e as Error).message.split("\n")[0]}`);
        console.log("  Install @huggingface/transformers where hunch actually runs (a global `hunch` needs a global install; running from source needs it in the repo's node_modules).");
      }
      store.close();
    });
}
