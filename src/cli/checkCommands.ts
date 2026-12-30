// Checking a change: test, check, veto, context, timeline, supersede.
import type { Command } from "commander";
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { findRoot } from "../core/paths.js";
import { HUNCH_VERSION } from "../core/version.js";
import { docEchoNote } from "../integrations/docEcho.js";
import { HunchStore, PRIVATE_IN_TEAM } from "../store/hunchStore.js";
import { scanRepo } from "../extractors/indexer.js";
import { captureTestRun, testCaptureSummary } from "../synthesis/synthesize.js";
import { parseTestReport } from "../extractors/testreport.js";
import { lastChangeDate, checkFreshnessRevision, teamPullIsFresh, asOfDate, rangeFiles, revExists, revParse, describePullFailure, foreignRepoEnv, readGate, type GateSource, type GateDiff } from "../extractors/git.js";
import { hasOwnChanges } from "../extractors/git.js";
import { KEEP_OUT, NOT_CHECKED, showsOverlayMemory } from "../integrations/keepOut.js";
import { decisionChangeText, renderComment, renderText, renderMarkdown, renderSarif, reportFailsStrict, type CheckReport, type SarifExtras, capMarkdown, reportIsClean } from "../core/checkreport.js";
import { refreshLocalIndex } from "../integrations/gitFootprint.js";
import { withGraphNote } from "../core/graphStatus.js";
import { writeCiWorkflow } from "../integrations/ciAction.js";
import { memoryKeptElsewhere } from "../integrations/claudemd.js";
import { formatSearchHit } from "../core/format.js";
import { isStateKind, renderStateLine, stateSupplements, type StateRecord } from "../core/stateDelivery.js";
import { taskSelectionSupplements } from "../core/taskDelivery.js";
import { buildTaskRankingQuery } from "../core/taskQuery.js";
import { buildDeliveryEnvelope, DELIVERY_PROFILES, type DeliveryProfile } from "../core/delivery.js";
import { deriveChangeIdentity } from "../core/changeIdentity.js";
import { deriveChangeProof } from "../core/changeProof.js";
import { discoverProjectDna } from "../core/projectDna.js";
import { projectDnaDeliverySupplement } from "../core/projectDnaDelivery.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { recordTaskDelivery, unseenLessons } from "../core/taskReport.js";
import { snapshotDeliveredRecords } from "../core/taskReportEvidence.js";
import { renderRecalledLine } from "../core/taskReportRender.js";
import { docsLeftBehind } from "../core/drift.js";
import { canReplace, isInForce } from "../core/topics.js";
import { SEEN_BY_ALL } from "../store/privateGate.js";
import { notIndexed } from "../extractors/unread.js";
import { judgeDecisionFiles } from "../core/ruleChanges.js";
import { checkConformance } from "../core/conformance.js";
import { basePolicies } from "../constitution/basePolicies.js";
import { ConstitutionService } from "../constitution/service.js";
import { renderPolicyEvaluations } from "../constitution/renderEvaluations.js";
import { sourceGraphSnapshot } from "../constitution/evaluator.js";
import { tripwiresOf, uncheckable, watchLines } from "../core/tripwires.js";
import { isDisputed } from "../core/standing.js";
import {
  storeFor, pumpMemoryHome, pumpMemoryHomes, foldHeld, heldByAll, decisionMemoryHome, rel, tokenSigns, fail,
} from "./commandShared.js";

/** Somebody waits for a commit check, and its rules come from the records, not from the index. */
const CHECK_INDEX_WAIT_MS = 2_000;

// ---- test (failure-learning loop) -----------------------------------------
const UNREAD_RUN = "The run failed, but its output names no failing test Hunch can read, so no bug was recorded.";

/** The changed files and their diff, or null after saying why git could not give them. */
function gateOrFail(source: GateSource, root: string, store: HunchStore): { files: string[]; gate: GateDiff } | null {
  try { return readGate(source, root); } catch (error) {
    store.close();
    fail((error as Error).message);
    return null;
  }
}

export function registerCheckCommands(program: Command): void {
  program
    .command("test")
    .description("Run the tests and save failures as bugs. Tests that pass again mark their bugs fixed.")
    .argument("[cmd...]", "test command to run (default: `npm test`); put -- before it when it has options of its own")
    .option("--dry-run", "show what would be captured without writing")
    .option("--private", "keep captured test failures in the private overlay and use deterministic local synthesis")
    .action(async (cmd: string[], opts: { dryRun?: boolean; private?: boolean }) => {
      const { store, root } = storeFor();
      if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
      if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
      store.json.ensureDirs();
      // Run as a shell string (not argv) so the npm/test-runner shim resolves on
      // Windows and avoids Node's DEP0190 args+shell warning — same lesson as the
      // claude CLI fix. The command is operator-supplied, so a shell is expected.
      const cmdStr = cmd.length ? cmd.join(" ") : "npm test";
      console.log(`▶ running: ${cmdStr}\n`);
      const run = spawnSync(cmdStr, {
        cwd: root,
        shell: true,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
      });
      const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
      const report = parseTestReport(output);

      // The shell could not start the command, or the script it runs: no test ran, so there is no bug to record.
      // cmd.exe answers 1 and names the word it did not know, in the language of the system.
      const unknownToCmd = process.platform === "win32" && run.status === 1 && !run.stdout?.trim() && !!run.stderr?.trimStart().startsWith(`'${cmdStr.split(" ")[0]}' `);
      if (!report.recognized && (run.error || unknownToCmd || run.status === 126 || run.status === 127 || run.status === 9009)) {
        store.close();
        const why = run.error?.message ?? (run.stderr ?? "").trim().split("\n").at(-1);
        return fail(`could not run "${cmdStr}"${why ? `: ${why}` : ""}. Nothing was recorded.`);
      }

      if (opts.dryRun) {
        const unread = !report.failures.length && run.status !== 0;
        console.log(`DRY RUN — exit ${run.status}, ${report.passed.length} passed, ${report.failures.length} failure(s)${unread ? `. ${UNREAD_RUN}` : ":"}`);
        for (const f of report.failures) console.log(`  ✗ ${f.test}`);
        store.close();
        return;
      }

      const cap = await captureTestRun(store, root, { report, status: run.status, cmd: cmdStr, output, private: opts.private, byPerson: tokenSigns(store, opts.private) });
      for (const { bug, constraint, constraintKept } of cap.results) {
        if (constraint && constraintKept) console.log(`  ⚠ ${bug.id} "${bug.title}" → kept existing guard ${constraint.id} unchanged (${constraint.status})`);
        else if (constraint) console.log(`  ⚠ ${bug.id} "${bug.title}" → promoted constraint ${constraint.id} [${constraint.severity}]${constraint.status === "draft" ? ` as a DRAFT: approve with \`hunch review --confirm ${constraint.id}\` to activate` : ""}`);
        else console.log(`  ✗ ${bug.id} "${bug.title}" [${bug.severity}]${bug.lineage.recurrence_of ? ` ↳ recurrence of ${bug.lineage.recurrence_of}` : ""}`);
      }
      if (cap.unread) console.log(`  ${UNREAD_RUN}`);
      for (const b of cap.fixed) console.log(`  ✓ ${b.id} "${b.title}" → fixed (test passing)`);

      store.reindex();
      if (cap.touchedHomes.length) pumpMemoryHomes(store, root, cap.touchedHomes, `hunch: capture test results`);
      store.close();
      console.log(`
${testCaptureSummary(cap.results, cap.fixed.length, run.status)}`);
      if (run.status !== 0) process.exitCode = 1; // preserve CI semantics
    });

  // ---- check (constraint enforcement) ---------------------------------------
  program
    .command("check")
    .description("Check a change against the rules, and against approaches that were turned down.")
    .option("--staged", "check git staged files (default)")
    .option("--working", "check all working-tree edits vs HEAD (staged, unstaged, and untracked files)")
    .option("--commit <sha>", "check a specific commit's files (judged alone, against its parent; use --base to gate a whole branch)")
    .option("--base <ref>", "check a PR/branch: files changed vs <ref> (e.g. origin/main) — for CI")
    .option("--strict", "exit non-zero ONLY on a direct, high-confidence, non-stale blocking invariant (near/stale/low-confidence stay advisory)")
    .option("--format <fmt>", "output: text (default) | markdown (a PR comment) | sarif (SARIF 2.1.0 for code scanning)", "text")
    .option("--blast", "also print the dependency blast radius of the changed files")
    .option("--public-only", "exclude the private overlay (HUNCH_PRIVATE_DIR) from the report — use for any output that may be posted publicly (the CI PR comment passes this)")
    .option("--comment <file>", "also write a short pull request comment to <file>: only what somebody has to act on, empty when nothing is wrong (needs --public-only)")
    .action((opts: { staged?: boolean; working?: boolean; commit?: string; base?: string; strict?: boolean; format?: string; blast?: boolean; publicOnly?: boolean; comment?: string }) => {
      if (opts.comment !== undefined && !opts.publicOnly) return fail("--comment writes text for a pull request; add --public-only so no private memory gets into it");
      const sources = [opts.commit && "--commit", opts.base && "--base", opts.staged && "--staged", opts.working && "--working"].filter(Boolean);
      if (sources.length > 1) return fail(`pick one of --staged / --working / --commit / --base (got ${sources.join(", ")})`);
      if (!["text", "markdown", "sarif"].includes(opts.format!)) return fail(`unknown --format "${opts.format}": use text, markdown or sarif`);
      const markdown = opts.format === "markdown";
      // SARIF collects every gate family into ONE JSON document at the end, so all
      // interleaved section prints are suppressed for this format.
      const sarif = opts.format === "sarif";
      // One PR comment has room for so much, so the markdown sections are cut together at the end.
      const sections: string[] = [];
      const say = (line: string): void => { if (markdown) sections.push(line); else console.log(line); };

      const { store, root, teamPullStatus, teamPullDetail } = storeFor({ requireFreshTeamMemory: !!opts.strict && !opts.publicOnly });
      const teamFreshnessFailure = teamPullStatus !== null && !teamPullIsFresh(teamPullStatus)
        ? `strict check could not refresh the advertised team memory (${teamPullStatus}); refusing a stale pass` +
          (teamPullDetail ? ` (${describePullFailure(teamPullDetail)})` : "") +
          (teamPullStatus === "unconfigured" ? " — the shared memory remote has no published branch while this clone has memory; publish it with `hunch shared --sync`" : "")
        : null;
      // An empty team remote is in sync with a never-committed clone, but it is also what
      // lost team memory looks like: never let that strict pass be silent (#427).
      if (teamPullStatus === "empty") console.error("· the advertised team memory has no published branch yet; this strict check ran with no team rules (publish with `hunch shared --sync` after the first capture)");
      // Fail loudly on an unresolvable --base (e.g. CI forgot to fetch the base
      // branch) — otherwise the diff is empty and the guard passes vacuously.
      if (opts.base && !revExists(opts.base, root)) {
        store.close();
        return fail(`--base ref "${opts.base}" does not resolve. In CI, fetch the base branch first (git fetch origin <branch>).`);
      }
      if (opts.commit && !revExists(opts.commit, root)) {
        store.close();
        return fail(`--commit ref "${opts.commit}" does not resolve.`);
      }
      const exactCommit = opts.commit ? revParse(`${opts.commit}^{commit}`, root) : undefined;
      // A checkout with a local graph (CI, a fresh clone) has none yet: without it the blast-radius
      // section would be silently empty.
      store.indexWaitMs = CHECK_INDEX_WAIT_MS;
      try { refreshLocalIndex(store, root); } catch (error) { console.error(`⚠ code graph not built, so blast radius is missing from this check: ${(error as Error).message}`); }
      store.reindexIfMoved(); // blast radius walks the edge graph — make the index current
      // The COMPLETE diff (no synthesis byte budget); an incomplete one is flagged so
      // content-matched blocking invariants fail closed instead of passing unseen.
      const read = gateOrFail({ commit: exactCommit, base: opts.base, working: opts.working }, root, store);
      if (!read) return;
      const { files, gate } = read;

      // Select the full semantic source independently from the changed-file diff:
      // staged = stage-0 index blobs; commit = that exact tree; base = current HEAD
      // tree; working = safe filesystem bytes including non-ignored untracked code.
      // This scan is pure and content-addressed — it never rewrites durable graph JSON.
      const conformanceDecisions = opts.publicOnly ? store.json.loadAll("decisions") : store.recs("decisions");
      // What a person signed on the base still counts in the change that takes it away.
      const dropped = judgeDecisionFiles(gate.decisions ?? [], (id) => conformanceDecisions.find((d) => d.id === id)).enforce.filter((d) => d.how && d.decision.conformance?.length);
      const hasConformance = [...conformanceDecisions, ...dropped.map((d) => d.decision)].some((d) => (d.conformance?.length ?? 0) > 0);
      const constitution = new ConstitutionService(store, root);
      const activePolicies = constitution.list({ publicOnly: !!opts.publicOnly })
        .filter((p) => p.state === "active_advisory" || p.state === "active_blocking");
      const droppedPolicies = basePolicies(store, root, gate);
      const hasActivePolicies = activePolicies.length > 0;
      const hasActiveStaticPolicies = [...activePolicies, ...(droppedPolicies?.policies ?? [])].some((p) => p.assertion.kind !== "executable-behavior");
      const semanticSource = exactCommit ? { kind: "commit" as const, ref: exactCommit }
        : opts.base ? { kind: "base" as const }
          : opts.working ? { kind: "working" as const }
            : { kind: "staged" as const };
      const graphScan = hasConformance || hasActiveStaticPolicies
        ? scanRepo(store, root, { history: false, source: semanticSource })
        : null;
      const staticSnapshot = graphScan
        ? sourceGraphSnapshot(root, graphScan.source, graphScan.symbols, graphScan.edges, graphScan.components)
        : undefined;
      const semanticIssues = graphScan?.issues ?? [];
      if (semanticIssues.length && !sarif) {
        if (markdown) {
          say(`\n### ‼ Incomplete semantic source scan — ${semanticIssues.length} file(s) rejected\n`);
          for (const issue of semanticIssues) say(`- **${issue.path}** — ${issue.detail} (${issue.code})`);
        } else {
          say(`\n‼ Incomplete semantic source scan — ${semanticIssues.length} file(s) rejected:`);
          for (const issue of semanticIssues) say(`   ${issue.path}: ${issue.detail} [${issue.code}]`);
          say("   Strict mode fails closed because an omitted source file could hide a semantic violation.");
        }
      }
      // DIRECT (scope match) + NEAR (blast radius) + REGRESSION (re-added retired
      // code) + REDUNDANT (adds a symbol already defined elsewhere — advisory) + the
      // hardened strict gate + causal `why` citations — all assembled by the shared
      // store.buildCheckReport (also used by the hunch_merge_verdict tool).
      //
      // A ZERO-FILE diff must NOT short-circuit the run: the per-file report has nothing
      // to say, but the GRAPH-WIDE gates below (Architectural Conformance and Constitution
      // policy) ask "does the code, right now, still satisfy recorded intent?" — a question
      // independent of what this diff touched. Returning early here made a delete-only PR a
      // vacuous green (deletions are excluded by the enumerators' --diff-filter=ACMR, so
      // such a PR enumerates zero files) — including a deletion of the very symbol a
      // blocking conformance predicate or an active policy guards.
      const freshAt = checkFreshnessRevision({ base: opts.base, commit: exactCommit }, root);
      const report = store.buildCheckReport(files, gate.diff, {
        strict: !!opts.strict,
        lastChange: (f) => lastChangeDate(f, root, freshAt),
        publicOnly: !!opts.publicOnly,
        diffStatus: gate,
      });
      if (droppedPolicies) report.ruleChanges = [...(report.ruleChanges ?? []), ...droppedPolicies.changes];
      if (opts.blast && !markdown && !sarif && files.length) {
        say(withGraphNote(store.graphMissing(), `Blast radius of ${files.length} changed file(s):`));
        for (const f of files) {
          const b = store.blastRadiusFiles(f), gap = notIndexed(f);
          if (gap) { console.log(`  ${f} → ${gap}, so what depends on it is unknown`); continue; }
          const list = b.length ? `: ${b.slice(0, 8).map((x) => x.file).join(", ")}${b.length > 8 ? " …" : ""}` : "";
          say(`  ${f} → ${b.length} dependent file(s)${list}`);
        }
        say("");
      }

      // ARCHITECTURAL CONFORMANCE: does the RESULTING code still satisfy every recorded
      // architectural invariant? This is graph-reachability, not a diff — so it catches semantic
      // violations a pattern-matcher / SAST can't express (a controller that now reaches the DB
      // directly). Derive an EPHEMERAL graph so a read-only check can never rewrite/publish the
      // durable JSON graph. Every source mode above is isolated and the receipt
      // binds both its raw-byte fingerprint and resulting graph topology.
      const graph = graphScan ? { symbols: graphScan.symbols, edges: graphScan.edges } : undefined;
      const confViolations = hasConformance
        ? checkConformance(store, { publicOnly: !!opts.publicOnly, graph }).filter((c) => !c.satisfied && !c.draft)
        : [];
      for (const { decision, how } of dropped) {
        for (const c of checkConformance(store, { graph, decisions: [decision] })) {
          if (c.satisfied || confViolations.some((v) => v.decision === c.decision && v.detail === c.detail)) continue;
          confViolations.push({ ...c, detail: `${c.detail}. ${decisionChangeText(how)}` });
        }
      }
      // CONSTITUTION POLICY: the same neutral receipt used by `hunch policy evaluate`
      // and hunch_policy_evaluate. Only an active_blocking policy with explicit human
      // authority can block. An evaluator error also fails strict CI; unknown remains
      // visible/advisory and can never masquerade as satisfied.
      const behavior = opts.working ? { workspace: "working" as const }
        : exactCommit ? { commit: exactCommit }
          : opts.base ? undefined
            : { workspace: "staged" as const };
      const policyResults = hasActivePolicies
        ? constitution.evaluate({ activeOnly: true, publicOnly: !!opts.publicOnly, behavior, snapshot: staticSnapshot })
        : [];
      if (droppedPolicies) {
        try { for (const r of droppedPolicies.evaluate({ behavior, snapshot: staticSnapshot })) if (!policyResults.some((p) => p.policy.id === r.policy.id && p.blocks)) policyResults.push(r); }
        finally { droppedPolicies.close(); }
      }
      const constitutionFails = policyResults.some((r) => r.blocks || r.strict_error);
      // The report closes with whether the change is held up, so it has to know what else fails.
      const alsoFails = [
        semanticIssues.length ? `${semanticIssues.length} source file(s) that could not be read` : "",
        confViolations.length ? `${confViolations.length} recorded architecture rule(s) that no longer hold` : "",
        constitutionFails ? `${policyResults.filter((r) => r.blocks || r.strict_error).length} policy failure(s)` : "",
        teamFreshnessFailure ? "team memory that could not be refreshed" : "",
      ].filter(Boolean);
      // Git names the index to its hooks: a commit with nothing to say about gets no line.
      const byHook = !markdown && !!opts.staged && !!process.env.GIT_INDEX_FILE;
      if (!sarif) {
        const shown = markdown ? renderMarkdown(report, alsoFails) : files.length || !reportIsClean(report) ? renderText(report, alsoFails, byHook) : sources.some((s) => s !== "--staged") || !hasOwnChanges(root) ? "No changed files to check." : "Nothing is staged. `hunch check --working` looks at everything not committed yet.";
        if (!byHook || !reportIsClean(report)) say(shown);
        if (opts.publicOnly && memoryKeptElsewhere(root)) say(markdown ? `\n> ${NOT_CHECKED}` : NOT_CHECKED);
        if (markdown && !opts.publicOnly && showsOverlayMemory(store, shown)) say(`\n> ${KEEP_OUT} For a report you can post, add \`--public-only\`.`);
      }
      if (confViolations.length && !sarif) {
        if (markdown) {
          say(`\n### ⛔ Architectural conformance — ${confViolations.length} invariant(s) violated\n`);
          for (const c of confViolations) {
            const dec = store.json.get("decisions", c.decision);
            const why = dec?.context ? ` · _why: ${dec.context}_` : "";
            const bug = dec?.caused_by_bug ? ` · prevents recurrence of \`${dec.caused_by_bug}\`` : "";
            say(`- ⛔ **${c.detail}** — \`${c.decision}\` "${c.title}"${why}${bug}`);
          }
        } else {
          say(`\n⛔ Architectural conformance — ${confViolations.length} invariant(s) the code no longer satisfies (an AI change drifted from the architecture):`);
          for (const c of confViolations) {
            const dec = store.json.get("decisions", c.decision);
            say(`   ${c.detail}  (${c.decision} "${c.title}")`);
            if (dec?.context) say(`     ↳ why: ${dec.context}`);
            if (dec?.caused_by_bug) say(`     ↳ prevents recurrence of: ${dec.caused_by_bug}`);
          }
          say(`   The semantic invariant a linter can't see — run \`hunch conform\` for the full picture.`);
        }
      }

      if (policyResults.length && !sarif) {
        if (markdown) {
          say(`\n### 📜 Hunch Constitution — ${policyResults.length} policy receipt(s)\n`);
          for (const r of policyResults) {
            say(`- ${r.blocks ? "⛔" : r.evaluation.result === "satisfied" ? "✅" : r.evaluation.result === "error" ? "‼" : "⚠"} \`${r.policy.id}\` **${r.evaluation.result}** — ${r.evaluation.explanation}`);
            say(`  - receipt: \`${r.evaluation.deterministic_hash}\`${r.blocks ? " **(authorized block)**" : ""}`);
            if (r.gate_error) say(`  - ‼ gate error: ${r.gate_error}`);
          }
        } else {
          const told = byHook ? policyResults.filter((r) => r.blocks || r.gate_error || r.evaluation.result !== "satisfied") : policyResults;
          if (told.length) { say(""); renderPolicyEvaluations(told, { compact: true }).forEach(say); }
        }
      }

      if (markdown) console.log(capMarkdown(sections.join("\n")));
      if (sarif || opts.comment !== undefined) {
        const extras: SarifExtras = {
          conformance: confViolations.map((c) => {
            const dec = store.json.get("decisions", c.decision);
            return { decision: c.decision, title: c.title, detail: c.detail, ...(dec?.context ? { why: dec.context } : {}), ...(dec?.caused_by_bug ? { bug: dec.caused_by_bug } : {}) };
          }),
          policies: policyResults.map((r) => ({
            id: r.policy.id,
            result: r.evaluation.result,
            explanation: r.evaluation.explanation,
            blocks: r.blocks,
            receipt: r.evaluation.deterministic_hash,
            ...(r.gate_error ? { gateError: r.gate_error } : {}),
          })),
          scanIssues: semanticIssues.map((s) => ({ path: s.path, detail: s.detail, code: s.code })),
        };
        if (sarif) console.log(renderSarif(report, HUNCH_VERSION, opts.publicOnly && memoryKeptElsewhere(root) ? { ...extras, note: NOT_CHECKED } : extras));
        if (opts.comment !== undefined) writeFileSync(opts.comment, renderComment(report, { ...extras, docs: opts.base ? docsLeftBehind(store.json.loadAll("decisions"), root, rangeFiles(opts.base, root)) : [] }));
      }

      if (teamFreshnessFailure) console.error(`error: ${teamFreshnessFailure}`);
      if (teamFreshnessFailure || reportFailsStrict(report) || (!!opts.strict && (semanticIssues.length > 0 || confViolations.length > 0 || constitutionFails))) process.exitCode = 1;
      store.close();
      // The pre-commit hook asks for both at once: a second process would cost each commit its start.
      if (process.env.HUNCH_WITH_HELD && !process.env.HUNCH_SYNC && opts.staged && !process.exitCode) foldHeld(root, true);
    });

  // ---- veto (the rejected-alternative class, in isolation) ------------------
  const vetoCmd = program
    .command("veto")
    .description("Check whether a change brings back something the project decided against.")
    .option("--staged", "check git staged files (default)")
    .option("--commit <sha>", "check a specific commit's files")
    .option("--base <ref>", "check a PR/branch: files changed vs <ref> (e.g. origin/main)")
    .option("--strict", "fail when the approach was ruled out by a person's confirmation")
    .option("--format <fmt>", "output: text (default) | markdown", "text")
    .option("--public-only", "check only the decisions committed here; the shared or private memory is neither needed nor read")
    .action((opts: { staged?: boolean; commit?: string; base?: string; strict?: boolean; format?: string; publicOnly?: boolean }) => {
      const sources = [opts.commit && "--commit", opts.base && "--base", opts.staged && "--staged"].filter(Boolean);
      if (sources.length > 1) return fail(`pick one of --staged / --commit / --base (got ${sources.join(", ")})`);
      if (!["text", "markdown"].includes(opts.format!)) return fail(`unknown --format "${opts.format}": use text or markdown`);
      const markdown = opts.format === "markdown";
      const { store, root } = storeFor();
      if (opts.base && !revExists(opts.base, root)) {
        store.close();
        return fail(`--base ref "${opts.base}" does not resolve. In CI, fetch the base branch first (git fetch origin <branch>).`);
      }
      // Same guard for --commit: an unfetched/mistyped sha would enumerate zero
      // files and exit 0 — a vacuous pass where CI expects the Decision Guard
      // to have actually looked (issue #45).
      if (opts.commit && !revExists(opts.commit, root)) {
        store.close();
        return fail(`--commit sha "${opts.commit}" does not resolve. In CI, ensure the commit is fetched (git fetch --depth=... or fetch-depth: 0).`);
      }
      store.reindexIfMoved();
      if (opts.publicOnly && memoryKeptElsewhere(root)) console.log(markdown ? `> ${NOT_CHECKED}\n` : NOT_CHECKED);
      const read = gateOrFail(opts, root, store);
      if (!read) return;
      const { files, gate } = read;
      if (!files.length) {
        console.log("No changed files to check.");
        store.close();
        return;
      }
      const freshAt = checkFreshnessRevision({ base: opts.base, commit: opts.commit }, root);
      const full = store.buildCheckReport(files, gate.diff, { strict: !!opts.strict, lastChange: (f) => lastChangeDate(f, root, freshAt), publicOnly: !!opts.publicOnly, diffStatus: gate });
      if (!full.vetoes.length) {
        console.log(`✓ ${files.length} changed file(s) bring back no rejected approach that can be checked.`);
        store.close();
        return;
      }
      // Render ONLY the veto class — zero the other sections so the shared renderer
      // shows just the rejected-alternative reversals (the rest is `hunch check`).
      const vetoOnly: CheckReport = { ...full, direct: [], near: [], regressions: [], redundant: [], ruleChanges: [], signoffs: [], unreadable: [], strictBlockers: 0, regBlocking: 0 };
      console.log(markdown ? renderMarkdown(vetoOnly) : renderText(vetoOnly));
      if (markdown && showsOverlayMemory(store, renderMarkdown(vetoOnly))) console.log(`\n> ${KEEP_OUT}`);
      if (reportFailsStrict(vetoOnly)) process.exitCode = 1;
      store.close();
    });

  vetoCmd
    .command("backfill")
    .description("List what Hunch watches for, and what it can't check by itself.")
    .action(() => {
      const { store } = storeFor();
      const all = store.told(store.allRecs("decisions")).filter((d) => isInForce(d) && d.alternatives_rejected.length);
      const options = all.reduce((n, d) => n + d.alternatives_rejected.length, 0), blind = all.reduce((n, d) => n + uncheckable(d).length, 0);
      if (!all.length) console.log("No decision in force says what was rejected, so there is nothing to watch for.");
      else {
        console.log(`Hunch notices when a change brings back ${options - blind} of ${options} rejected alternative(s) in ${all.length} decision(s); ${blind} can't be checked automatically.\n`);
        for (const d of all) {
          const blocks = tripwiresOf(d).some((tw) => isHumanConfirmed(tw.provenance.source));
          console.log(`${d.id}  ${d.title}${blocks ? "  (confirmed by a person: blocks)" : ""}`);
          for (const l of watchLines(d)) console.log(`   ${l}`);
        }
        console.log("\nThese warn. To make one block, a person confirms it: hunch review --accept <decision-id>");
      }
      store.close();
    });

  // ---- ci (scaffold the CI Constraint Guard) --------------------------------
  program
    .command("ci")
    .description("Write the GitHub workflow that checks pull requests.")
    .action(() => {
      const root = findRoot();
      const r = writeCiWorkflow(root);
      if (r.action === "created") {
        console.log(`✓ wrote ${rel(root, r.path)}`);
        console.log("  Runs on every pull request. It comments only when something is wrong, and fails when a");
        console.log("  signed blocking rule or decision is broken. Commit it, then (optionally) make");
        console.log("  `hunch-guard` a required status check in branch protection to enforce on merge.");
        const url = spawnSync("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8", env: foreignRepoEnv(process.env) }).stdout?.trim() ?? "";
        const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^:/]+)[:/]/i.exec(url)?.[1];
        if (host && /gitlab|bitbucket|azure|visualstudio/i.test(host)) console.log(`  This project is on ${host}, which does not run GitHub workflows. There, run in the job for a merge request:\n    npx -y @davesheffer/hunch check --base origin/main --strict --public-only`);
      } else {
        console.log(`· ${rel(root, r.path)} already exists — left untouched. Delete it to regenerate.`);
      }
    });

  // ---- change-id (squash-stable exact delta identity) -----------------------
  program
    .command("change-id")
    .description("Print a fingerprint of a change that survives squashing and rewording.")
    .argument("<base>", "base commit or ref")
    .argument("[head]", "head commit or ref", "HEAD")
    .option("--json", "emit the complete sealed identity as JSON")
    .action((base: string, head: string, opts: { json?: boolean }) => {
      try {
        const identity = deriveChangeIdentity(findRoot(), base, head);
        if (opts.json) {
          console.log(JSON.stringify(identity, null, 2));
        } else {
          console.log([
            `${identity.change_id} (${identity.algorithm})`,
            `  exact revisions: ${identity.base_revision}..${identity.head_revision}`,
            `  exact delta: ${identity.delta_hash}`,
            `  Git stable patch ID: ${identity.patch_id ?? "unavailable (exact Hunch identity still valid)"}`,
            `  files: ${identity.file_count} (${identity.paths_hash})`,
            `  sealed receipt: ${identity.content_hash}`,
          ].join("\n"));
        }
      } catch (error) {
        fail((error as Error).message);
      }
    });

  // ---- prove (standalone semantic proof for an exact committed change) ------
  program
    .command("prove")
    .description("Print a sealed record of what one committed change did.")
    .argument("<base>", "base commit or ref")
    .argument("[result]", "result commit or ref", "HEAD")
    .option("--public-only", "exclude the configured private-memory overlay from the proof")
    .option("--json", "emit the complete hunch.change-proof/1 artifact as JSON")
    .action((base: string, result: string, opts: { publicOnly?: boolean; json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const proof = deriveChangeProof(root, store, base, result, { publicOnly: opts.publicOnly });
        if (opts.json) {
          console.log(JSON.stringify(proof, null, 2));
        } else {
          const gaps = proof.omissions.length + proof.unknowns.length;
          console.log([
            `${proof.proof_id} — ${proof.verdict.toUpperCase()} (${proof.schema})`,
            `  exact revisions: ${proof.repository.base_revision}..${proof.repository.result_revision}`,
            `  exact change: ${proof.change.change_id} (${proof.changed_file_count} file${proof.changed_file_count === 1 ? "" : "s"})`,
            `  semantic graph: ${proof.graph.result.symbols} symbols, ${proof.graph.result.edges} edges; ${proof.blast_radius_count} dependent path${proof.blast_radius_count === 1 ? "" : "s"}`,
            `  memory: ${proof.decision_count} decision${proof.decision_count === 1 ? "" : "s"}, ${proof.constraint_count} constraint${proof.constraint_count === 1 ? "" : "s"}, ${proof.conformance_count} conformance receipt${proof.conformance_count === 1 ? "" : "s"} (${proof.memory.scope})`,
            `  guard: ${proof.guard.verdict.toUpperCase()}; explicit gaps: ${gaps}`,
            `  sealed artifact: ${proof.content_hash}`,
            "  authority: evidence only — no execution, CI, deployment, merge, ranking, promotion, or policy authority",
          ].join("\n"));
        }
      } catch (error) {
        fail((error as Error).message);
      } finally {
        store.close();
      }
    });

  // ---- context (surgical retrieval) -----------------------------------------
  program
    .command("context")
    .description("Print a short brief for a piece of work: rules, decisions, past bugs and what depends on it.")
    .argument("<target>", "file path or symbol")
    .option("--budget <n>", "rough token budget", "1500")
    .option("--profile <profile>", "delivery role: builder, reviewer, or architect", "builder")
    .option("--as-of <ref>", "time-travel: assemble the slice as it stood at a commit/tag/branch")
    .option("--task <id>", "retain the exact context delivery for this task's contribution report")
    .option("--include <kinds>", "opt-in extras (comma list): recent-tasks,project-dna — omitted by default to keep the brief small")
    .action(async (target: string, opts: { budget: string; profile: string; asOf?: string; task?: string; include?: string }) => {
      if (!DELIVERY_PROFILES.includes(opts.profile as DeliveryProfile)) {
        return fail(`--profile must be one of: ${DELIVERY_PROFILES.join(", ")}`);
      }
      const { store, root } = storeFor();
      const asOf = opts.asOf ? asOfDate(opts.asOf, root) : undefined;
      if (opts.asOf && !asOf) return fail(`could not resolve --as-of "${opts.asOf}" to a commit`);
      store.reindexIfMoved(); // reflect any out-of-band JSON edits before assembling
      const { ctx, hits: found, named } = store.contextFor(target, Number(opts.budget), { asOf });
      // The "State" section (nuryel.state/1): current derived, in-force commitments, latest
      // receipts matching the target — the same slice and render as hunch_context.
      const slice = asOf ? null : store.stateSlice(target);
      const stateGrounding = slice ? stateSupplements(slice, target) : [];
      // Both extras below cost brief tokens (and, for DNA/recent-tasks selection, extra
      // latency) — opt-in only via --include, omitted from the default brief.
      // Accept the MCP spelling (recent_tasks) too, so a name copied from the tool schema works.
      const include = opts.include ? opts.include.split(",").map((s) => s.trim().replace(/_/g, "-")).filter(Boolean) : [];
      const unknownInclude = include.filter((k) => k !== "recent-tasks" && k !== "project-dna");
      if (unknownInclude.length) return fail(`--include accepts recent-tasks, project-dna (got: ${unknownInclude.join(", ")})`);
      const recentTasks = (asOf || !include.includes("recent-tasks"))
        ? []
        : taskSelectionSupplements(store.selectTasksAuto(target, buildTaskRankingQuery(root, opts.task ?? null, target)), target);
      let dnaSupplement: ReturnType<typeof projectDnaDeliverySupplement> = null;
      if (!asOf && include.includes("project-dna")) {
        try {
          dnaSupplement = projectDnaDeliverySupplement(discoverProjectDna(root, "HEAD"));
        } catch {
          // Same graceful behavior as hunch_context: a missing/unreadable Git checkout
          // must not break the CLI brief; the dedicated `hunch project-dna` command
          // reports the exact derivation error when a caller needs diagnostics.
        }
      }
      if (!named && !asOf && !opts.task) {
        const hits = found.filter((h) => !isStateKind(h.kind));
        if (hits.length || stateGrounding.length) {
          console.log(`No file/symbol resolves for "${target}" — closest graph matches instead:\n`);
          const record = store.toldRecords();
          for (const h of hits) console.log(formatSearchHit(h, h.kind === "decisions" ? record(h.ref) : undefined));
          if (slice) {
            const stateHits = [...slice.derived, ...slice.commitments, ...slice.receipts];
            if (stateHits.length) {
              console.log(`${hits.length ? "\n" : ""}State (nuryel.state/1):`);
              for (const hit of stateHits) console.log(`• ${renderStateLine(hit.kind, hit.record as StateRecord)}`);
            }
          }
          console.log(`\n(For a file/symbol brief use a concrete target; for free-text this is what \`hunch query\` returns.)`);
          store.close();
          return;
        }
      }
      const envelope = buildDeliveryEnvelope(ctx, {
        root,
        symbols: store.recs("symbols"),
        components: store.recs("components"),
        decisionCorpus: store.told(store.allRecs("decisions")),
        historical: !!asOf,
        profile: opts.profile as DeliveryProfile,
        supplements: [...(dnaSupplement ? [dnaSupplement] : []), ...stateGrounding, ...recentTasks],
      });
      process.stdout.write(envelope.text);
      if (opts.task) {
        try {
          const records = asOf ? [] : snapshotDeliveredRecords(store, envelope);
          const recalled = renderRecalledLine(unseenLessons(root, opts.task, records));
          const occurrence = recordTaskDelivery(root, opts.task, envelope, records, undefined, target);
          console.log(`\n${recalled ? `${recalled}\n` : ""}Task evidence: ${opts.task} · occurrence ${occurrence}`);
        } catch {
          console.error(`Task evidence could not be recorded for ${opts.task}; context remains available but report attribution is unverified.`);
        }
      }
      store.close();
    });

  // ---- timeline -------------------------------------------------------------
  program
    .command("timeline")
    .description("Show how the decisions about a file changed over time.")
    .argument("<target>", "file path or symbol name")
    .action((target: string) => {
      const { store } = storeFor();
      const tl = store.timeline(target);
      if (!tl.length) {
        console.log(`No decision history for "${target}" yet.`);
      } else {
        console.log(`Decision timeline for "${target}" (newest first):\n`);
        for (const d of tl) {
          const from = (d.valid_from ?? d.date).slice(0, 10);
          const window = d.valid_to ? `${from} → ${d.valid_to.slice(0, 10)}` : `${from} → now`;
          const sup = d.superseded_by ? ` ↦ superseded by ${d.superseded_by}` : "";
          console.log(`  • ${d.id} [${d.status}] (${window})${sup}\n      ${d.title}`);
        }
      }
      store.close();
    });

  // ---- supersede ------------------------------------------------------------
  program
    .command("supersede")
    .description("Mark one decision as replaced by another.")
    .argument("<old>", "decision id being replaced")
    .requiredOption("--by <new>", "decision id that supersedes it")
    .action((oldId: string, opts: { by: string }) => {
      const { store, root } = storeFor();
      // The old decision's own memory home decides which store both ids must live in.
      const home = decisionMemoryHome(store, oldId);
      const priv = home === "private";
      if (heldByAll(store, "decisions", oldId)) { store.close(); return fail(SEEN_BY_ALL); }
      // Check the old id first so a missing old decision is never blamed on --by.
      if (!store.decisionInStore(oldId, priv)) {
        store.close();
        return fail(`decision "${oldId}" not found`);
      }
      // Resolve --by in the SAME store: a private --by must never be linked into a committed public record.
      const by = store.decisionInStore(opts.by, priv);
      if (!by) {
        store.close();
        return fail(`--by decision "${opts.by}" not found in the ${home} store that holds "${oldId}"`);
      }
      if (by.id !== oldId && !store.told().some((d) => d.id === by.id && isDisputed(d)) && !canReplace(by, oldId, (id) => store.decisionInStore(id, priv))) {
        store.close();
        return fail(`--by decision "${opts.by}" is not in force itself${by.superseded_by ? ` (replaced by ${by.superseded_by})` : ""}, so nothing would apply any more. To withdraw "${oldId}" with nothing in its place: hunch remove ${oldId}`);
      }
      const closed = priv ? store.supersedePrivate(oldId, by) : store.supersede(oldId, by);
      if (!closed) {
        store.close();
        return fail(`decision "${oldId}" cannot supersede itself`);
      }
      store.reindex();
      pumpMemoryHome(store, root, home, `hunch: supersede ${oldId} by ${opts.by}`);
      console.log(`✓ ${oldId} superseded by ${opts.by} — window closed at ${closed.valid_to?.slice(0, 10)}.${docEchoNote(root, closed, by)}`);
      store.close();
    });
}
