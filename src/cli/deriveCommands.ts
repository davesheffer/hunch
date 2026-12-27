// Rules and notes taken from what the repository already holds: runbook, capture-comments, derive-rules, conform.
import type { Command } from "commander";
import { existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { hunchPaths, toPosixTarget, realpathNorm, repoRelativeTarget } from "../core/paths.js";
import { PRIVATE_IN_TEAM } from "../store/hunchStore.js";
import { selectEmbedder } from "../store/embedder.js";
import { assertCompleteRepoScan, scanRepo } from "../extractors/indexer.js";
import { selectProvider, extractJson } from "../synthesis/provider.js";
import { rangeFiles, rangeCommits, revExists } from "../extractors/git.js";
import { runbookDraft } from "../core/runbookDraft.js";
import { runbookId, decisionId } from "../core/ids.js";
import { effectiveForbids } from "../core/constraintmatch.js";
import type { Runbook } from "../core/types.js";
import { extractInlineIntent } from "../extractors/comments.js";
import { parseDocRules, planDocRules, docRulePlanIsDirty, withoutMarkedRules, recordedDocRuleKey, recordedDocRuleSource, recordedDocRuleHash, docRuleHash, type DocRule, type DocRuleIssue } from "../extractors/docRules.js";
import { trackedFiles } from "../extractors/git.js";
import { createRepoFileReader } from "../core/safeRepoFile.js";
import { proposalPrompt, validateProposals, readProposalQueue, writeProposalQueue, enqueueProposals, acceptProposal, type DocRuleProposal } from "../core/docRuleProposals.js";
import { flushCapture, heldNotice } from "../integrations/sync.js";
import { refreshExistingGrounding } from "../integrations/providers.js";
import { checkConformance } from "../core/conformance.js";
import { constraintId } from "../core/ids.js";
import type { Constraint, Decision } from "../core/types.js";
import { dim } from "./invocation.js";
import {
  storeFor, publicFlushCommitsGrounding, pumpMemoryHome, keepLifecycle, signsNew, gatePerson, fail,
} from "./commandShared.js";

export function registerDeriveCommands(program: Command): void {
  // ---- runbook (distill reusable "how" from a commit range; roadmap #5) ------
  program
    .command("runbook")
    .description("Save the steps of a recurring task from commits, or find one.")
    .argument("[range]", "commit range for capture: <base>..<head>, or <base> (→ <base>..HEAD)")
    .option("--task <task>", "the recurring task this runbook answers (capture mode)")
    .option("--find <query>", "look up the runbooks that best match a task/intent (scoped retrieval)")
    .option("--semantic", "use semantic retrieval for --find (requires `hunch embed`)")
    .option("--private", "capture into the private overlay (HUNCH_PRIVATE_DIR), not the committed repo")
    .action(async (range: string | undefined, opts: { task?: string; find?: string; semantic?: boolean; private?: boolean }) => {
      const { store, root } = storeFor();
      // Lookup mode: scoped runbook retrieval (search within runbooks, not the whole graph).
      if (opts.find) {
        store.reindexIfMoved(); // reflect out-of-band JSON edits before searching (mirrors `hunch query`)
        const emb = opts.semantic ? await selectEmbedder() : undefined;
        const hits = await store.searchRunbooks(opts.find, 5, { embedder: emb });
        if (!hits.length) console.log(`No runbook matches "${opts.find}".`);
        else { console.log(`Runbooks for "${opts.find}":\n`); for (const h of hits) console.log(`• ${h.ref} — ${h.title}\n    ${h.snippet}`); }
        store.close();
        return;
      }
      // Capture mode.
      if (!range || !opts.task) { store.close(); return fail("capture needs a <range> and --task (or use --find <query> to look up)"); }
      if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
      if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
      const [base, head = "HEAD"] = range.split("..");
      if (!base || !revExists(base, root)) { store.close(); return fail(`base ref "${base ?? ""}" not found (range: ${range})`); }
      // Hunch's own capture commits and store/grounding files are bookkeeping, not steps (#425).
      const commits = rangeCommits(base, root, head);
      const { steps, files } = runbookDraft(commits, rangeFiles(base, root, head));
      if (!steps.length && !files.length) {
        store.close();
        return fail(commits.length
          ? `range ${range} only holds Hunch's own capture commits and files; nothing to draft`
          : `no commits or changes in range ${range}`);
      }
      const now = new Date().toISOString();
      const rec: Runbook = {
        id: runbookId(opts.task),
        task: opts.task,
        trigger: [opts.task],
        steps, // already oldest-first (chronological procedure)
        files,
        gotchas: [],
        outcome: "",
        source_range: range,
        valid_from: now,
        valid_to: null,
        // Deterministic draft (commit subjects + changed files); advisory, low-confidence.
        // Refine steps/gotchas by hand. LLM enrichment is a later tier.
        provenance: { source: "extracted", confidence: 0.5, evidence: [range] },
        date: now,
      };
      const home = store.captureHome(!!opts.private, "runbooks");
      store.putCapture("runbooks", rec, opts.private);
      store.reindex();
      pumpMemoryHome(store, root, home, `hunch: capture runbook ${rec.id}`);
      console.log(`✓ runbook ${rec.id} — "${rec.task}"  (${rec.steps.length} steps, ${rec.files.length} files)${opts.private ? " [private overlay]" : ""}`);
      console.log(dim("  advisory, deterministic draft — refine the steps/gotchas; surfaced via `hunch query` and MCP."));
      store.close();
    });

  // ---- capture-comments (inline intent → graph; addendum #2) ----------------
  program
    .command("capture-comments")
    .description("Turn `hunch-why:` and `hunch-rule:` comments in code into records.")
    .option("--private", "write captured records into the private overlay (HUNCH_PRIVATE_DIR)")
    .action(async (opts: { private?: boolean }) => {
      const { store, root } = storeFor();
      if (opts.private && !store.readsPrivate) { store.close(); return fail("--private needs HUNCH_PRIVATE_DIR set to a private store"); }
      if (opts.private && store.refusesPrivate) { store.close(); return fail(PRIVATE_IN_TEAM); }
      const intents = extractInlineIntent(root);
      // Rules from comments enforce only when a person ran this; otherwise they land as unapproved drafts.
      const byPerson = intents.some((i) => i.kind !== "why") ? await signsNew(store, "constraints", opts.private, "capture rules from comments", "capture-comments") : false;
      let heldBack = 0;
      const now = new Date().toISOString();
      // Decisions and constraints can have different homes under a memory policy, so each
      // kind resolves its own (lazily: a constraint-only file must not need an overlay).
      const homeOf = (kind: "decisions" | "constraints") => store.captureHome(!!opts.private, kind);
      let dec = 0, con = 0;
      for (const it of intents) {
        const ev = [`${it.file}:${it.line}`];
        if (it.kind === "why") {
          const id = decisionId(`inline:${it.file}:${it.text}`);
          // Preserve idempotence only from the selected physical home. A merged
          // overlay-first lookup could copy a private topic/window into a public
          // record with the same deterministic id.
          const prev = store.recsInHome("decisions", homeOf("decisions")).find((d) => d.id === id);
          const rec: Decision = {
            id, title: it.text, topic: prev?.topic ?? null, status: "accepted",
            context: `Captured from an inline hunch-why comment (${it.file}:${it.line}).`,
            decision: it.text, consequences: [], alternatives_rejected: [], rejected_tripwires: [],
            related_components: [], related_files: [it.file], supersedes: null, superseded_by: null,
            caused_by_bug: null, commit: null, valid_from: prev?.valid_from ?? now, valid_to: null,
            retired: { symbols: [], deps: [] },
            // Anyone, an assistant included, can write a comment: only a person at the terminal signs it.
            provenance: byPerson || prev?.provenance.source.split("+").includes("human_confirmed")
              ? { source: "human_confirmed", confidence: 0.9, evidence: ev }
              : { source: "agent_recorded", confidence: 0.75, evidence: ev },
            date: prev?.date ?? now,
          };
          store.putCapture("decisions", rec, opts.private);
          dec++;
        } else {
          const id = constraintId(`inline:${it.file}:${it.text}`);
          const prev = store.recsInHome("constraints", homeOf("constraints")).find((c) => c.id === id);
          // Without a person an existing rule is left exactly as it is (no status or provenance rewrite).
          if (prev && !byPerson) { heldBack++; continue; }
          const rec: Constraint = {
            id, type: "correctness", statement: it.text, scope: [it.file],
            // Advisory by default — an inline rule never auto-blocks a build; raise severity
            // deliberately if you want enforcement. Keeps day-one zero false-positive rage.
            severity: "warning", enforcement: "advisory_v1", match: null, forbids: null,
            rationale: `Captured from an inline hunch-rule comment (${it.file}:${it.line}).`,
            source_decision: null, violations: [], status: byPerson ? "active" : "draft",
            valid_from: prev?.valid_from ?? now, valid_to: null,
            provenance: byPerson ? { source: "human_confirmed", confidence: 0.9, evidence: ev } : { source: "agent_recorded", confidence: 0.75, evidence: ev },
            ...keepLifecycle(prev),
          };
          store.putCapture("constraints", rec, opts.private);
          con++;
        }
      }
      store.reindex();
      let flush: "pushed" | "committed" | "held" | null = null;
      if (dec || con) {
        const message = `hunch: capture ${dec + con} inline intent(s)`;
        if (dec && con && homeOf("decisions") !== homeOf("constraints")) {
          const flushes = [
            flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, undefined, undefined, "decisions"),
            flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, undefined, undefined, "constraints"),
          ];
          flush = flushes.includes("held") ? "held" : flushes[0] ?? flushes[1] ?? null;
        } else {
          flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, undefined, undefined, dec ? "decisions" : "constraints");
        }
      }
      if (!intents.length) console.log("No `hunch-why:` / `hunch-rule:` comments found.");
      else console.log(`✓ captured ${dec} decision(s) + ${con} constraint(s) from inline comments${opts.private ? " [private overlay]" : ""}`);
      if (con && !byPerson) console.log(`  ↳ rules from comments were recorded as DRAFTS (agent_recorded): a person must approve each with "hunch review --confirm <id>" before it is enforced.`);
      if (heldBack) console.log(`  ↳ ${heldBack} existing rule(s) left unchanged: only a person can re-capture a rule that already exists.`);
      if (flush === "held") console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
      store.close();
    });

  // ---- derive-rules (markdown hunch:rule markers → constraints) ---------------
  program
    .command("derive-rules")
    .description("Read rules out of marked paragraphs in your documents.")
    .argument("[path]", "markdown file or directory to scan (default: every tracked .md file)")
    .option("--dry-run", "report what would change without writing")
    .option("--check", "write nothing; exit 1 when docs and graph disagree (new, edited, or removed markers; malformed markers) — for CI")
    .option("--accept-changes", "also apply rules whose paragraph or attributes changed since import")
    .option("--private", "write derived rules into the private overlay (HUNCH_PRIVATE_DIR)")
    .option("--propose", "ask your subscription coding-assistant CLI to draft rules from UNMARKED prose in <path>; drafts are queued for review, never applied")
    .option("--proposals", "list queued rule proposals")
    .option("--accept <id>", "accept one queued proposal as an active constraint (requires --expect)")
    .option("--expect <hash>", "exact proposal hash printed with the proposal")
    .option("--drop <id>", "drop one queued proposal; it is not proposed again")
    .action(async (pathArg: string | undefined, opts: { dryRun?: boolean; check?: boolean; acceptChanges?: boolean; private?: boolean; propose?: boolean; proposals?: boolean; accept?: string; expect?: string; drop?: string }) => {
      const { store, root } = storeFor();
      try {
        if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
        if (opts.private && store.refusesPrivate) return fail(PRIVATE_IN_TEAM);
        const modes = [opts.propose, opts.proposals, opts.accept, opts.drop, opts.check].filter(Boolean).length;
        if (modes > 1) return fail("choose one of --propose, --proposals, --accept, --drop, --check");
        if (opts.propose && opts.dryRun) return fail("--dry-run cannot be combined with --propose: drafting still bills your subscription, and proposals never apply until you --accept them");
        if (opts.expect && !opts.accept) return fail("--expect only applies to --accept <id>");
        if (opts.acceptChanges && modes) return fail("--accept-changes cannot be combined with --check, --propose, --proposals, --accept, or --drop");
        if (pathArg && (opts.proposals || opts.accept || opts.drop)) return fail("--proposals, --accept, and --drop work on the queue, not a <path>");
        const hunchDir = hunchPaths(root).hunch;
        const printProposal = (p: DocRuleProposal) => {
          console.log(`  ${p.id} [${p.severity}] ${p.file} — ${p.statement}  (scope: ${p.scope.join(", ")})`);
          console.log(dim(`      “${p.quote}”`));
          console.log(dim(`      accept: hunch derive-rules --accept ${p.id} --expect ${p.hash}${opts.private ? " --private" : ""}   drop: hunch derive-rules --drop ${p.id}`));
        };
        if (opts.proposals || opts.accept || opts.drop) {
          const q = readProposalQueue(hunchDir);
          if (opts.proposals) {
            if (!q.pending.length) console.log("No queued rule proposals.");
            else { console.log(`${q.pending.length} queued rule proposal(s):`); q.pending.forEach(printProposal); }
            return;
          }
          const id = (opts.accept ?? opts.drop)!;
          const p = q.pending.find((x) => x.id === id);
          if (!p) return fail(`no queued proposal ${id} (see \`hunch derive-rules --proposals\`)`);
          const rest = { ...q, pending: q.pending.filter((x) => x.id !== id) };
          if (opts.drop) {
            if (!await gatePerson("drop a rule proposal", id)) return;
            writeProposalQueue(hunchDir, { ...rest, dropped: [...rest.dropped, id] });
            console.log(`✓ dropped proposal ${id}`);
            return;
          }
          if (!opts.expect) return fail("--accept requires --expect <hash> (printed with the proposal)");
          if (!await gatePerson("accept a rule proposal", id)) return;
          let rec: Constraint;
          try {
            rec = acceptProposal(p, opts.expect, createRepoFileReader(root)(p.file), new Date().toISOString());
          } catch (error) {
            return fail(error instanceof Error ? error.message : String(error));
          }
          if (store.getRec("constraints", rec.id)) return fail(`constraint ${rec.id} already exists`);
          store.putCapture("constraints", rec, opts.private);
          writeProposalQueue(hunchDir, rest);
          store.reindex();
          if (store.captureHome(!!opts.private, "constraints") === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
          const flush = flushCapture(store, hunchDir, !!opts.private, `hunch: accept doc rule proposal ${rec.id}`, undefined, undefined, "constraints");
          console.log(`✓ accepted ${rec.id} [${rec.severity}] as an active constraint (scope: ${rec.scope.join(", ")})${opts.private ? " [private overlay]" : ""}`);
          if (flush === "held") console.log(`  ↳ ${heldNotice(hunchDir)}`);
          return;
        }
        let target = pathArg ? toPosixTarget(repoRelativeTarget(pathArg, root)).replace(/\/+$/, "") : "";
        // "." or the repo root itself means the whole repo, not a path to look up.
        if (target === "." || (target && (isAbsolute(target) || /^[A-Za-z]:/.test(target)) && toPosixTarget(realpathNorm(target)).replace(/\/+$/, "") === toPosixTarget(realpathNorm(root)).replace(/\/+$/, ""))) target = "";
        // Bounded spend: proposals bill the user's subscription per doc, so they need a named target.
        if (opts.propose && !target) return fail("--propose needs an explicit <path> (a doc or docs directory)");
        if (target && !existsSync(join(root, target))) return fail(`path not found: ${pathArg}`);
        const docs = trackedFiles(root, [".md"])
          .map(toPosixTarget)
          .filter((f) => !f.startsWith(".hunch/") && (!target || f === target || f.startsWith(`${target}/`)))
          .sort();
        if (target && !docs.length) return fail(`no tracked markdown under ${target} (derive-rules reads git-tracked docs only)`);
        const read = createRepoFileReader(root);
        if (opts.propose) {
          const provider = await selectProvider({ root });
          if (!provider.draftProse) return fail(`--propose needs a coding-assistant subscription CLI (selected: ${provider.name}); pick one with \`hunch provider <name>\``);
          const now = new Date().toISOString();
          let q = readProposalQueue(hunchDir);
          const fresh: DocRuleProposal[] = [];
          for (const f of docs) {
            const text = read(f);
            if (!text?.trim()) continue;
            let reply: string;
            try {
              reply = await provider.draftProse(proposalPrompt(f, withoutMarkedRules(text, f)));
            } catch (error) {
              console.log(`  ⚠ ${f}: ${provider.name} failed — ${error instanceof Error ? error.message : String(error)}`);
              continue;
            }
            const { proposals, rejected } = validateProposals(extractJson(reply), { file: f, text }, { provider: provider.name, now });
            for (const r of rejected) console.log(dim(`  ✗ dropped: ${r}`));
            fresh.push(...proposals);
          }
          const { queue, added } = enqueueProposals(q, fresh, store.recs("constraints"));
          q = queue;
          if (!opts.dryRun && added.length) writeProposalQueue(hunchDir, q);
          if (!added.length) console.log(`No new rule proposals from ${docs.length} doc(s).`);
          else {
            console.log(`${opts.dryRun ? "dry run: " : ""}${added.length} new rule proposal(s) from ${docs.length} doc(s) via ${provider.name} — none are active until you accept them:`);
            added.forEach(printProposal);
          }
          return;
        }
        const rules: DocRule[] = [];
        const issues: DocRuleIssue[] = [];
        for (const f of docs) {
          const text = read(f);
          if (text === null || !text.includes("hunch:rule")) continue;
          const r = parseDocRules(text, f);
          rules.push(...r.rules);
          issues.push(...r.issues);
        }
        const home = store.captureHome(!!opts.private, "constraints");
        const otherHome = store.captureHome(!opts.private, "constraints");
        const otherHomeIds = new Set(otherHome === home ? [] : store.recsInHome("constraints", otherHome).map((c) => c.id));
        const covers = (src: string) => !target || src === target || src.startsWith(`${target}/`);
        const plan = planDocRules({ rules, issues }, store.recsInHome("constraints", home), covers, otherHomeIds, new Date().toISOString());

        for (const i of plan.issues) console.log(`  ⚠ ${i.file}:${i.line} — ${i.detail}`);
        for (const { rule, next } of plan.create) console.log(`  + ${next.id} [${next.severity}] ${rule.file}:${rule.line} — ${next.statement}  (scope: ${next.scope.join(", ")})`);
        for (const { rule, next } of plan.held) {
          const vanished = plan.orphaned.filter((c) => !recordedDocRuleKey(c) && recordedDocRuleSource(c) === rule.file).map((c) => c.id).join(", ");
          const renamedFrom = plan.orphaned.find((c) => recordedDocRuleHash(c) === docRuleHash(rule));
          const src = renamedFrom && recordedDocRuleSource(renamedFrom);
          if (src && src !== rule.file) console.log(`  ~ ${next.id} ${rule.file}:${rule.line} probably renamed from ${src} (same rule text as orphaned ${renamedFrom!.id}) — add id=<key> to track it, or run with --accept-changes to add it and then retire the old one`);
          else console.log(`  ~ ${next.id} ${rule.file}:${rule.line} new rule while ${vanished} vanished from the same doc — likely an edit; add id=<key> to track it, or run with --accept-changes to add it`);
        }
        for (const { rule, next, from } of plan.moved) console.log(`  → ${next.id} source moved${from && from !== rule.file ? ` from ${from}` : ""} to ${rule.file}:${rule.line}`);
        for (const { rule, next, prev } of plan.changed) {
          console.log(`  ~ ${next.id} ${rule.file}:${rule.line} changed since import${opts.acceptChanges ? "" : " — run with --accept-changes to apply"}`);
          if (prev.statement !== next.statement) console.log(dim(`      was: ${prev.statement}\n      now: ${next.statement}`));
          if (prev.severity !== next.severity) console.log(dim(`      severity: ${prev.severity} → ${next.severity}`));
          if (prev.scope.join(",") !== next.scope.join(",")) console.log(dim(`      scope: ${prev.scope.join(",")} → ${next.scope.join(",")}`));
          if (prev.type !== next.type) console.log(dim(`      type: ${prev.type} → ${next.type}`));
        }
        for (const c of plan.orphaned) console.log(`  ? ${c.id} marker gone from its doc — retire with \`hunch remove ${c.id}\` or restore the marker: ${c.statement}`);
        for (const c of plan.malformed) console.log(`  ? ${c.id} marker present but malformed (see issue above) — fix the marker: ${c.statement}`);
        for (const { rule, reason } of plan.conflicts) console.log(`  ✗ ${rule.file}:${rule.line} ${reason}`);

        const dirty = docRulePlanIsDirty(plan);
        if (opts.check) {
          if (dirty) {
            process.exitCode = 1;
            console.log(`✗ docs and graph disagree: ${plan.create.length} new, ${plan.held.length} held, ${plan.changed.length} changed, ${plan.orphaned.length} orphaned, ${plan.malformed.length} malformed-source, ${plan.conflicts.length} conflict(s), ${plan.issues.length} malformed — run \`hunch derive-rules\``);
          } else console.log(`✓ ${rules.length} doc rule(s) in sync with the graph`);
          return;
        }
        if (!rules.length && !plan.orphaned.length && !plan.issues.length) {
          console.log("No `<!-- hunch:rule … -->` markers found in the documents Git tracks. A new document counts after `git add`.");
          return;
        }
        const writes = [
          ...plan.create.map((x) => x.next),
          ...plan.moved.map((x) => x.next),
          ...(opts.acceptChanges ? [...plan.held, ...plan.changed].map((x) => x.next) : []),
        ];
        if (opts.dryRun) {
          console.log(`✓ dry run: ${writes.length} write(s) planned, nothing written`);
          return;
        }
        // Person-only: rewriting an existing rule's text, scope, severity or type; stamping new rules as approved.
        // Every gate runs before the first write, so a refusal leaves the store untouched.
        if (opts.acceptChanges) {
          for (const x of plan.changed) if (!await gatePerson("edit a rule", x.next.id)) return;
        }
        const needsPerson = plan.create.length > 0 || plan.moved.length > 0 || (opts.acceptChanges && plan.held.length > 0);
        const byPerson = needsPerson ? await signsNew(store, "constraints", opts.private, "derive rules from docs", "derive-rules") : false;
        const written = new Set<string>();
        let drafted = 0;
        for (const rec of writes) {
          try {
            const prev = store.recsInHome("constraints", home).find((c) => c.id === rec.id);
            let out: Constraint = { ...rec, ...keepLifecycle(prev) };
            if (!byPerson && !(opts.acceptChanges && plan.changed.some((x) => x.next.id === rec.id))) {
              // No person: a new rule is an unapproved draft; a moved rule keeps the authority it already had.
              out = prev
                ? { ...out, provenance: { ...out.provenance, source: prev.provenance.source, confidence: prev.provenance.confidence } }
                : { ...out, status: "draft", provenance: { ...out.provenance, source: "agent_recorded+imported:doc-rule", confidence: 0.75 } };
              if (!prev) drafted++;
            }
            store.putCapture("constraints", out, opts.private);
            written.add(rec.id);
          } catch (error) {
            console.log(`  ✗ ${rec.id}: ${error instanceof Error ? error.message : String(error)}`);
            process.exitCode = 1;
          }
        }
        // Conflicts and malformed markers are unresolved disagreements: the other records
        // are still written above, but the run must not look clean to a script.
        if (plan.conflicts.length || plan.issues.length) process.exitCode = 1;
        if (written.size) {
          store.reindex();
          if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        }
        const flush = written.size ? flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: derive ${written.size} rule(s) from docs`, undefined, undefined, "constraints") : null;
        const applied = opts.acceptChanges ? plan.changed.filter((x) => written.has(x.next.id)).length : 0;
        const created = plan.create.filter((x) => written.has(x.next.id)).length + (opts.acceptChanges ? plan.held.filter((x) => written.has(x.next.id)).length : 0);
        console.log(`✓ ${created} new, ${applied} updated, ${plan.moved.length} moved, ${plan.unchanged.length} unchanged${opts.private ? " [private overlay]" : ""}`);
        if (drafted) console.log(`  ↳ ${drafted} new rule(s) recorded as DRAFTS (agent_recorded): a person must approve each with "hunch review --confirm <id>" before it is enforced.`);
        if (plan.changed.length > applied || (!opts.acceptChanges && plan.held.length) || plan.orphaned.length || plan.malformed.length || plan.conflicts.length) console.log(dim("  pending items above need a human call; nothing was applied for them."));
        if (writes.some((c) => c.severity === "blocking" && c.scope.includes("**") && effectiveForbids(c))) console.log("  ⚠ repo-wide blocking rule: at strict firmness it denies any edit that breaks it, and hunch check --strict fails.");
        if (flush === "held") console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
      } finally {
        store.close();
      }
    });

  // ---- conform (Architectural Conformance: does the code still satisfy recorded intent) ----
  program
    .command("conform")
    .description("Check that the code still keeps the structure you decided on.")
    .option("--strict", "exit non-zero if any invariant is violated (use as a CI gate)")
    .option("--add <title>", "record an architectural invariant instead of checking, e.g. --add \"controllers never touch the DB directly\"")
    .option("--assert <kind>", "calls | not-calls | imports | not-imports | exists  (with --add)")
    .option("--subject <sym>", "the symbol/file:name the invariant is about  (with --add)")
    .option("--object <sym>", "the symbol it must reach (calls/imports) or must NOT reach (not-calls/not-imports)  (with --add)")
    .option("--transitive", "evaluate reachability transitively, not just direct edges  (with --add)")
    .option("--why <text>", "why it holds — the rationale, surfaced in the block receipt  (with --add)")
    .option("--bug <id>", "the bug id this invariant prevents recurring — surfaced in the receipt  (with --add)")
    .action(async (opts: { strict?: boolean; add?: string; assert?: string; subject?: string; object?: string; transitive?: boolean; why?: string; bug?: string }) => {
      const { store, root } = storeFor();
      if (opts.add) {
        const ASSERTS = ["calls", "not-calls", "imports", "not-imports", "exists"];
        if (!opts.assert || !ASSERTS.includes(opts.assert)) return fail(`--assert must be one of: ${ASSERTS.join(", ")}`);
        if (!opts.subject) return fail("--subject is required with --add");
        if (opts.assert !== "exists" && !opts.object) return fail(`--object is required for --assert ${opts.assert}`);
        const decision = decisionId(`conform:${opts.add}:${opts.subject}:${opts.object ?? ""}`);
        // Signed only by a person; anybody else's is a draft that is shown and never fails a check.
        let byPerson = false;
        if (store.getRec("decisions", decision)) {
          if (!await gatePerson("re-record an existing rule", decision)) { store.close(); return; }
          byPerson = true;
        } else byPerson = await signsNew(store, "decisions", false, "record an architecture rule", decision);
        store.json.ensureDirs();
        const now = new Date().toISOString();
        const arrow = opts.assert.startsWith("not-") ? "↛" : "→";
        const home = store.captureHome(false, "decisions");
        const d = store.putCapture("decisions", {
          id: decision,
          title: opts.add,
          status: byPerson ? "accepted" : "proposed",
          context: opts.why ?? "",
          decision: `Architectural invariant: ${opts.subject} ${opts.assert}${opts.object ? ` ${opts.object}` : ""}.`,
          caused_by_bug: opts.bug ?? null,
          conformance: [{ assert: opts.assert, subject: opts.subject, object: opts.assert === "exists" ? undefined : opts.object, transitive: !!opts.transitive }],
          provenance: byPerson ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: now } : { source: "agent_recorded", confidence: 0.75, evidence: [] },
          date: now,
          valid_from: now,
        } as never);
        store.reindex();
        if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        pumpMemoryHome(store, root, home, `hunch: record architectural invariant ${d.id}`);
        console.log(`✓ recorded architectural invariant ${d.id}: "${d.title}"`);
        console.log(`  ${opts.subject} ${arrow} ${opts.object ?? ""}${opts.transitive ? " (transitive)" : ""}   [${opts.assert}]`);
        if (!byPerson) console.log(`  ↳ recorded as a DRAFT: a person must approve it with "hunch review --accept ${d.id}" before it can fail a check.`);
        // Say at once when it does not hold, or names something the code does not have: a typo is seen now, not in CI.
        try {
          const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
          assertCompleteRepoScan(scan);
          for (const r of checkConformance(store, { graph: scan, decisions: [d] })) {
            if (!r.satisfied || r.detail.includes("not found in the graph")) console.log(`  ⚠ ${r.satisfied ? "check the names" : "the code does not match it today"}: ${r.detail}`);
          }
        } catch (error) { console.log(`  ⚠ not checked against the code yet: ${(error as Error).message}`); }
        console.log(`  enforce on every change:  hunch conform --strict   (wire into CI alongside hunch ci)`);
        store.close();
        return;
      }
      try {
        const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
        assertCompleteRepoScan(scan);
        const results = checkConformance(store, { graph: scan });
        if (!results.length) {
          console.log("No architectural invariants recorded yet.");
          console.log(dim('  Record one:  hunch conform --add "controllers never touch the DB directly" --assert not-calls --subject OrdersController --object dbQuery'));
          return;
        }
        const violations = results.filter((r) => !r.satisfied && !r.draft);
        console.log(`Architectural conformance: ${results.filter((r) => r.satisfied).length}/${results.length} invariants satisfied\n`);
        for (const r of results) {
          console.log(`  ${r.satisfied ? "✅" : r.draft ? "⚠" : "⛔"} ${r.decision} — "${r.title}"${r.draft ? " (draft: nobody signed it yet)" : ""}`);
          console.log(`     ${r.assert} ${r.subject}${r.object ? ` → ${r.object}` : ""}: ${r.detail}`);
          if (!r.satisfied) {
            // The receipt — WHY this invariant exists, which pattern-SAST can't tell you.
            const dec = store.json.get("decisions", r.decision);
            if (dec?.context) console.log(`       ↳ why: ${dec.context}`);
            if (dec?.caused_by_bug) console.log(`       ↳ prevents recurrence of: ${dec.caused_by_bug}`);
          }
        }
        if (violations.length) {
          console.log(`\n⛔ ${violations.length} architectural invariant(s) the code no longer satisfies — an AI change drifted from the recorded architecture.`);
          if (opts.strict) process.exitCode = 1;
        } else if (results.some((r) => !r.satisfied)) {
          console.log(`\n⚠ no signed invariant is broken, but the code does not match ${results.filter((r) => !r.satisfied).length} draft(s) above. A person signs or drops a draft with \`hunch review\`.`);
        } else {
          console.log(`\n✅ the code satisfies every recorded architectural invariant.`);
        }
      } catch (error) {
        fail((error as Error).message);
      } finally {
        store.close();
      }
    });
}
