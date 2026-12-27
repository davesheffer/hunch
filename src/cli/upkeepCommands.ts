// Keeping memory in step with the code: drift, grounding, wiki, compact, person-token.
import type { Command } from "commander";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { hunchPaths, findRoot } from "../core/paths.js";
import { bringRuleFiles } from "../integrations/historyNews.js";
import { notHereYet } from "./putInOrder.js";
import { TOPIC_ADVICE, driftLines } from "../core/driftAdvice.js";
import { HunchStore } from "../store/hunchStore.js";
import { syncCommit } from "../synthesis/synthesize.js";
import { selectProvider } from "../synthesis/provider.js";
import { revExists, isCompleteRepo, readGate } from "../extractors/git.js";
import { EXIT_PERSON_REQUIRED, personTokenHome, initPersonToken } from "../core/personGate.js";
import { NOT_CHECKED } from "../integrations/keepOut.js";
import { renderImpact } from "../core/checkreport.js";
import { withGraphNote } from "../core/graphStatus.js";
import { type MemoryHome, bringBackStowed } from "../integrations/sync.js";
import { claudeImportsAgents, memoryKeptElsewhere, renderHunchSectionAs } from "../integrations/claudemd.js";
import { classifyGroundingBlock, groundingVariant, describeGroundingFreshness } from "../core/groundingLag.js";
import { mergeGroundingFile } from "../core/groundingMerge.js";
import { refreshExistingGrounding, groundingRefreshSuppressed, takeGroundingSkipNotice, GROUNDING_DOC_PATHS } from "../integrations/providers.js";
import { formatStructure } from "../core/format.js";
import { rankingStatusLine, resolveTaskRankingMode } from "../core/taskRankingMode.js";
import { readConfig, workspacesConfig } from "../core/config.js";
import { moveCameBack } from "../integrations/homePolicy.js";
import { workspaceSummaryLine } from "../integrations/workspaceLedger.js";
import { DRIFT_KINDS, computeDrift } from "../core/drift.js";
import { generateWiki, wikiIsHere, wikiStatus, wikiPrompt, publicHome, privateHome, readWikiManifestAt, nowData, unconfirmedRoadmapMarker, type WikiPack } from "../wiki/wiki.js";
import { adoptProsePrompt } from "../wiki/adopt.js";
import { topicCollisions } from "../core/topics.js";
import { SEEN_BY_ALL } from "../store/privateGate.js";
import type { Finding } from "../core/types.js";
import { mergeHunchJson } from "../store/merge.js";
import { ledgerFile } from "../store/changeLedger.js";
import { verifyReplay } from "../store/replay.js";
import { partitionOf, stateHomeFor } from "../store/stateBinding.js";
import { scopePath } from "../core/stateContract.js";
import { standing } from "../core/standing.js";
import { isPrivateHere } from "./jsonViews.js";
import { planCompaction } from "../store/compact.js";
import { repairDecisionReference } from "../core/refrepair.js";
import { dim } from "./invocation.js";
import { staleBatched, storeFor, pumpMemoryHome, pumpMemoryHomes, decisionMemoryHome, fail } from "./commandShared.js";

// ---- drift (doc≠graph detector; advisory + CI-gateable) -------------------
/** Records whose files changed after they were last checked. Often nothing is wrong with them, so
 *  `hunch drift` only counts them and never fails for them. */
async function staleRecords(store: HunchStore, root: string, resync: boolean): Promise<void> {
  if (!isCompleteRepo(root)) console.log("· This clone lacks part of the history, so the dates of changes can be wrong here.");
  const stale = await staleBatched(store, root);
  if (!stale.length) return console.log("✓ No record is older than the files it names.");
  if (!resync) {
    console.log(`${stale.length} record(s) name files that changed after they were last checked:\n`);
    for (const s of stale) console.log(`  ${s.kind} ${s.id}\n      verified ${s.last_verified.slice(0, 10)} · changed ${s.changed_at.slice(0, 10)} · ${s.files.join(", ")}`);
    console.log("\nHeal: `hunch review --accept <id>` if it still holds, or `hunch drift --resync` to write the decisions again from their commits.");
    return;
  }
  // Only a decision has a commit to read again; the rest is listed for a person.
  let resynced = 0, skipped = 0;
  const touchedHomes = new Set<MemoryHome>();
  for (const s of stale) {
    if (!s.kind.startsWith("decision")) { skipped++; console.log(`  · ${s.kind} ${s.id} — manual (no commit to replay)`); continue; }
    const d = store.getRec("decisions", s.id);
    if (!d?.commit) { skipped++; console.log(`  · ${s.id} — skipped (no source commit)`); continue; }
    const home = decisionMemoryHome(store, d.id);
    const r = await syncCommit(store, root, d.commit, { force: true, home });
    if (r.status === "written") { touchedHomes.add(home); resynced++; console.log(`  ↻ ${s.id} ← ${d.commit.slice(0, 8)} (${r.provider})`); }
    else { skipped++; console.log(`  · ${s.id} — skipped: ${r.reason}`); }
  }
  store.reindex();
  if (touchedHomes.size) pumpMemoryHomes(store, root, touchedHomes, `hunch: resync ${resynced} stale decision(s)`);
  console.log(`\n✓ re-synthesized ${resynced} stale decision(s), ${skipped} left for manual review.`);
}

// ---- grounding (the committed grounding docs vs the PUBLIC graph) -------------
const GROUNDING_START = "<!-- HUNCH:START — auto-generated, do not edit by hand -->";
const GROUNDING_END = "<!-- HUNCH:END -->";
function groundingBlockContent(text: string): string | null {
  const i = text.indexOf(GROUNDING_START);
  const j = text.indexOf(GROUNDING_END);
  if (i === -1 || j === -1 || j < i) return null;
  return text.slice(i + GROUNDING_START.length, j).trim();
}

export function registerUpkeepCommands(program: Command): void {
  program
    .command("drift")
    .description("List places where the memory and the code or documents disagree, with what to do about each.")
    .option("--fail-on <kinds>", `comma-separated drift kinds that also fail the gate (${DRIFT_KINDS.join(", ")})`)
    .option("--public-only", "check only the records committed here; the shared or private memory is neither needed nor read")
    .option("--stale", "list every record whose files changed after it was last checked")
    .option("--resync", "write the decisions among those again from their commits")
    .action(async (opts: { failOn?: string; publicOnly?: boolean; stale?: boolean; resync?: boolean }) => {
      const failOn = new Set((opts.failOn ?? "").split(",").map((k) => k.trim()).filter(Boolean));
      for (const kind of failOn) if (!(DRIFT_KINDS as readonly string[]).includes(kind)) return fail(`--fail-on: unknown drift kind "${kind}" (known: ${DRIFT_KINDS.join(", ")})`);
      const { store, root } = storeFor();
      if (opts.publicOnly && memoryKeptElsewhere(root)) console.log(NOT_CHECKED);
      if (opts.stale || opts.resync) {
        try { return await staleRecords(store, root, !!opts.resync); } finally { store.close(); }
      }
      try {
        const { findings, early } = computeDrift(store, root);
        if (early.length) console.log(`· ${notHereYet(early.length)}: ${early.join(", ")}`);
        const collisions = topicCollisions(store.told());
        // ledger≠records: when the partition this store IS has a change ledger, its records must be
        // exactly what the ledger implies (nuryel.replay/1). No ledger, nothing to check.
        const own = partitionOf(store);
        // An overlay-homed partition on a machine without the overlay (public CI): the ledger is
        // out of reach, not divergent. Say so; an unreadable policy still refuses in stateHomeFor.
        const ledgerUnreachable = !store.memoryPolicyProblem && store.memoryPolicy.home === "overlay" && (!store.hasPrivate || !store.privateDir);
        if (ledgerUnreachable) console.log(`· ledger replay not checked: the memory policy homes ${scopePath(own)} in the overlay, and no overlay is configured on this machine.`);
        const replay = !ledgerUnreachable && existsSync(ledgerFile(stateHomeFor(store, own).hunchDir, own)) ? verifyReplay(store, own) : null;
        const replayFailing = replay ? replay.divergences.filter((d) => d.kind !== "legacy-drift") : [];
        const replayCount = replay && !replay.ok ? Math.max(1, replayFailing.length) : 0;
        const noGraph = store.graphMissing();
        if (noGraph) console.log(`· ${noGraph}`);
        // Every date comes from Git; a clone without the whole history would call everything outdated.
        const older = isCompleteRepo(root) ? (await staleBatched(store, root)).length : 0;
        if (older) console.log(`· ${older} record(s) name files that changed after they were last checked: \`hunch drift --stale\` lists them.`);
        if (!findings.length && collisions.size === 0 && !replayCount) {
          console.log(`✓ No drift — memory is in sync with the code/docs.${replay ? ` Replay OK: ${scopePath(own)} ledger head ${replay.ledger.head_seq}, ${replay.records.verified + replay.records.verified_by_idempotency} record(s) verified.` : ""}`);
          return;
        }
        for (const line of driftLines(findings)) console.log(line);
        for (const [topic, decs] of collisions) console.log(`· [topic-collision] "${topic}" has ${decs.length} live decisions: ${decs.map((d) => d.id).join(", ")}`);
        if (collisions.size) console.log(`  ${TOPIC_ADVICE}`);
        for (const d of replay?.divergences ?? []) console.log(`· [replay-${d.kind}] ${d.record_id} — ${d.detail}`);
        if (replayCount && !replayFailing.length) console.log(`· [replay-fingerprint] ${scopePath(own)}: ledger fold ${replay!.replay_hash} ≠ stored ${replay!.stored_hash}`);
        const anchor = findings.filter((f) => f.kind === "anchor-stale" || f.kind === "doc-anchor-stale").length;
        const failing = findings.filter((f) => failOn.has(f.kind)).length;
        console.log(`\n${findings.length + replayCount} finding(s)${anchor ? `, ${anchor} doc≠graph (anchor-stale)` : ""}${collisions.size ? `, ${collisions.size} topic-collision(s)` : ""}${replayCount ? `, ${replayCount} ledger≠records (replay: hunch serve replay --root .)` : ""}${failing ? `, ${failing} failing by --fail-on (${[...failOn].join(", ")})` : ""}.`);
        if (anchor || collisions.size || replayCount || failing) process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("grounding")
    .description("Check that Hunch's note in the instruction files is up to date.")
    .option("--refresh", "regenerate the existing grounding docs from the public store (run it by hand or in a release; from a git hook it leaves the docs alone)")
    .option("--force", "with --refresh: write even when that lowers the committed counts or replaces a block written by a newer Hunch template")
    .option("--json", "machine-readable verdicts")
    .option("--quiet", "print nothing on success")
    .action((opts: { refresh?: boolean; force?: boolean; json?: boolean; quiet?: boolean }) => {
      const root = findRoot();
      if (opts.refresh && process.env.HUNCH_SYNC) {
        try {
          const store = new HunchStore(hunchPaths(root));
          try {
            const back = moveCameBack(store, root);
            if (back?.did) pumpMemoryHomes(store, root, ["private"], "hunch: take back what an older branch brought");
            for (const line of [back?.did, back?.needs]) if (line) console.log(`🧠 hunch: ${line}`);
            bringRuleFiles(root, store); // git ignores these copies, so a merge may bring them up to date
          } finally { store.close(); }
        } catch { /* hunch sync tries again and says why */ }
        bringBackStowed(hunchPaths(root).hunch); // records of a worktree whose branch was just merged
      }
      // A hook never rewrites grounding docs: they are tracked, and a merge that leaves tracked files
      // changed stops a merge queue. The post-merge hook, installed ones included, runs this with
      // HUNCH_SYNC=1. A hand-typed `hunch grounding --refresh` catches up, and so does a commit Hunch makes itself.
      if (opts.refresh && process.env.HUNCH_SYNC) return;
      if (opts.force && !opts.refresh) console.error("hunch grounding: --force only applies with --refresh; checking without re-rendering.");
      // PUBLIC-ONLY by construction, exactly as the release gate and the freshness test
      // read it: HUNCH_PRIVATE_DIR at an empty overlay beats .hunch/local.json and the
      // shared pointer, so a dev machine with an overlay attached can never write union
      // counts into a committed public doc.
      const emptyPrivate = mkdtempSync(join(tmpdir(), "hunch-grounding-public-"));
      const prior = process.env.HUNCH_PRIVATE_DIR;
      process.env.HUNCH_PRIVATE_DIR = emptyPrivate;
      const store = new HunchStore(hunchPaths(root));
      try {
        const verdicts = GROUNDING_DOC_PATHS.map((rel) => {
          const file = join(root, ...rel.split("/"));
          if (!existsSync(file)) return { doc: rel, verdict: { kind: "absent" as const } };
          const committed = groundingBlockContent(readFileSync(file, "utf8"));
          if (committed === null && rel === "CLAUDE.md" && claudeImportsAgents(root)) return { doc: rel, verdict: { kind: "absent" as const } };
          if (committed === null) return { doc: rel, verdict: { kind: "diverged" as const, reason: "no managed HUNCH block" } };
          // Stamp-driven: expected block in the variant the committed one was written in.
          const rendered = renderHunchSectionAs(store, root, groundingVariant(committed));
          const generated = groundingBlockContent(rendered) ?? rendered.trim();
          return { doc: rel, verdict: classifyGroundingBlock(committed, generated) };
        });
        const skippedAhead: string[] = [];
        const refreshed = opts.refresh ? refreshExistingGrounding(root, store, { force: opts.force, exact: true, skipped: skippedAhead }) : [];
        const skipNotice = takeGroundingSkipNotice();
        if (skipNotice && !opts.quiet) console.error(`hunch ${skipNotice}`);
        if (opts.refresh && groundingRefreshSuppressed(root)) {
          console.error("hunch grounding: skipped --refresh — this is a linked git worktree with an untracked .hunch/ (its local graph is a partial slice, #727); refresh from the main checkout.");
        }
        // `newer` (a block from a newer Hunch template) is reported, never failing.
        const failing = verdicts.filter((v) => v.verdict.kind === "ahead" || v.verdict.kind === "diverged");
        const lagging = verdicts.filter((v) => v.verdict.kind === "lagging");
        if (opts.json) {
          console.log(JSON.stringify({ docs: verdicts, refreshed, ...(opts.refresh ? { kept: skippedAhead } : {}), ok: opts.refresh ? true : failing.length === 0 }, null, 2));
        } else if (opts.refresh) {
          if (!opts.quiet) console.log(refreshed.length ? `grounding refreshed: ${refreshed.join(", ")}` : skippedAhead.length ? `grounding not refreshed: kept ${skippedAhead.join(", ")} (the committed counts are higher than this checkout's)` : "grounding already fresh — nothing to regenerate");
        } else {
          for (const v of verdicts) {
            if (v.verdict.kind === "absent") continue;
            if (v.verdict.kind === "fresh" && opts.quiet) continue;
            console.log(`${v.verdict.kind === "fresh" ? "✓" : v.verdict.kind === "lagging" || v.verdict.kind === "newer" ? "·" : "✗"} ${describeGroundingFreshness(v.doc, v.verdict)}`);
          }
          if (!opts.quiet && !failing.length) {
            const newer = verdicts.filter((v) => v.verdict.kind === "newer");
            console.log(lagging.length
              ? `\n${lagging.length} doc(s) lag a merge — not an error; \`hunch grounding --refresh\` brings them up to date.`
              : newer.length
                ? `\n${newer.length} doc(s) written by a newer Hunch — kept as written; upgrade Hunch if a newer release exists, or run \`hunch grounding --refresh --force\` to re-render with this version (this replaces a newer teammate's block, so prefer upgrading when one exists).`
                : "✓ grounding docs are fresh.");
          }
        }
        if (!opts.refresh && failing.length) process.exitCode = 1;
      } finally {
        store.close();
        process.env.HUNCH_PRIVATE_DIR = prior;
        if (prior === undefined) delete process.env.HUNCH_PRIVATE_DIR;
        rmSync(emptyPrivate, { recursive: true, force: true });
      }
    });

  // ---- findings (the open-observations ledger) --------------------------------
  program
    .command("findings")
    .description("List known gaps that have no fix yet.")
    .argument("[scope]", "a path, glob, or symbol (e.g. src/procs/** or dbo.GetOrders); omit for all")
    .option("--all", "include resolved/stale findings (the full history)")
    .action((scope: string | undefined, opts: { all?: boolean }) => {
      const { store } = storeFor();
      try {
        const live = (f: Finding): boolean => f.triage === "open" || f.triage === "accepted-risk" || f.triage === "scheduled";
        const list = (scope ? store.liveFindingsFor(scope) : store.allRecs("findings").filter(opts.all ? () => true : live))
          .filter(opts.all ? () => true : live);
        if (!list.length) {
          console.log(`No ${opts.all ? "" : "live "}findings${scope ? ` for "${scope}"` : ""}. Record one after an audit: /audit (or hunch_record_finding via MCP).`);
          return;
        }
        for (const f of list) {
          const links = [f.violates_constraint ? `violates ${f.violates_constraint}` : "", f.method ? `re-verify via ${f.method}` : "", f.resolved_commit ? `fixed in ${f.resolved_commit.slice(0, 9)}` : ""].filter(Boolean).join(" · ");
          console.log(`• [${f.triage}/${f.severity}] ${f.title} (${f.id}, observed ${f.observed_at.slice(0, 10)}${isPrivateHere(store, f.id) ? ", private" : ""})`);
          console.log(`    ${f.observation}`);
          console.log(`    concerns: ${[...f.affected_files, ...f.affected_symbols].join(", ") || "(unscoped)"}${links ? `\n    ${links}` : ""}`);
        }
        console.log(`\n${list.length} finding(s).`);
      } finally {
        store.close();
      }
    });

  // ---- path (shortest dependency chain) --------------------------------------
  program
    .command("path")
    .description("Show the shortest way one part of the code reaches another.")
    .argument("<from>", "symbol id/name or file path")
    .argument("<to>", "symbol id/name or file path")
    .option("--max-depth <n>", "maximum hops to search", "8")
    .action((from: string, to: string, opts: { maxDepth: string }) => {
      const { store, root } = storeFor();
      try {
        store.reindexIfMoved(); // reflect out-of-band JSON edits before walking the graph
        const A = store.resolveNodeIds(from);
        const B = store.resolveNodeIds(to);
        if (!A.length) return fail(store.graphMissing() ?? `"${from}" resolves to no indexed symbol/component (run \`hunch index\`?).`);
        if (!B.length) return fail(`"${to}" resolves to no indexed symbol/component.`);
        let best: Array<{ id: string; via: string }> | null = null;
        for (const a of A.slice(0, 4)) {
          for (const b of B.slice(0, 4)) {
            const p = store.shortestPath(a, b, Number(opts.maxDepth) || 8);
            if (p && (!best || p.length < best.length)) best = p;
          }
        }
        if (!best) {
          console.log(`No path between "${from}" and "${to}" within ${opts.maxDepth} hop(s).`);
          process.exitCode = 1;
          return;
        }
        const last = best.length - 1;
        console.log(`${last} hop(s):`);
        best.forEach((n, i) => console.log(`  ${i === 0 ? "┌" : i === last ? "└" : "├"} ${n.via}${n.via === n.id ? "" : `  (${n.id})`}`));
      } finally {
        store.close();
      }
    });

  // ---- structure (graph-served orientation — the anti-grep) -------------------
  program
    .command("structure")
    .description("Show the shape of the project, a folder, a file or a function.")
    .argument("[target]", "a directory, file path, or exact symbol name (omit for the repo map)")
    .action((target: string | undefined) => {
      const { store } = storeFor();
      try {
        store.reindexIfMoved(); // reflect out-of-band JSON edits before reading the graph
        console.log(formatStructure(store.structure(target), store.graphMissing()));
      } finally {
        store.close();
      }
    });

  // ---- impact (PR impact — read-only, advisory) ------------------------------
  program
    .command("impact")
    .description("Show what a branch touches: dependent files, rules and decisions.")
    .argument("[base]", "diff against this base ref (e.g. origin/main) for a branch/PR")
    .option("--commit <sha>", "impact of a single commit")
    .option("--working", "impact all working-tree edits vs HEAD (staged, unstaged, and untracked files)")
    .action((base: string | undefined, opts: { commit?: string; working?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if ((base && opts.commit) || (opts.working && (base || opts.commit))) return fail("Pass exactly one of [base] / --commit / --working (or omit all for staged changes).");
        if (base && !revExists(base, root)) return fail(`base ref "${base}" does not resolve.`);
        if (opts.commit && !revExists(opts.commit, root)) return fail(`commit "${opts.commit}" does not resolve.`);
        store.reindexIfMoved(); // reflect out-of-band JSON edits before reading the graph
        const { files, gate } = readGate({ commit: opts.commit, base, working: opts.working }, root);
        const scope = opts.commit ? `commit ${opts.commit}` : base ? `${base}..HEAD` : opts.working ? "working changes" : "staged changes";
        if (!files.length) {
          console.log(`No changed files in ${scope}.`);
          return;
        }
        console.log(withGraphNote(store.graphMissing(), renderImpact(store.prImpact(files, gate.diff, gate), scope)));
      } finally {
        store.close();
      }
    });

  // ---- wiki (generated component wiki — a derived VIEW of the graph) ----------
  program
    .command("wiki")
    .description("Write a small wiki from the memory.")
    .option("--dir <dir>", "output directory (default: wiki/, or the manifest's dir once adopted)")
    .option("--heal", "regenerate only new/stale pages (manifest hash mismatch) and remove orphans")
    .option("--check", "report stale pages and exit non-zero (CI gate); writes nothing")
    .option("--no-llm", "skip LLM prose; deterministic template pages only")
    .option("--prose-heal", "also LLM-rewrite each adopted copy's reconciled overview (subscription; the deterministic corrections always remain)")
    .option("--private", "render the FULL graph (private overlay included) and write the wiki into the OVERLAY repo — nothing lands in this repo")
    .option("--private-prose", "opt in to LLM prose for a PRIVATE-split overlay wiki — this SENDS overlay records (decision text, private constraints, private bug root causes) to the configured provider. Off by default.")
    .action(async (opts: { dir?: string; heal?: boolean; check?: boolean; llm?: boolean; proseHeal?: boolean; private?: boolean; privateProse?: boolean }) => {
      const { store, root } = storeFor();
      try {
        store.reindexIfMoved(); // reflect out-of-band JSON edits before reading the graph
        // The home pairs source with destination: overlay-inclusive reads may only
        // ever land in the overlay repo (a committed public page is a leak surface).
        const home = opts.private ? privateHome(store, opts.dir) : publicHome(root, opts.dir);
        if (!home) return fail("no private overlay configured — run `hunch private` (or `hunch shared`) first.");
        // A union-fed wiki must never land inside the public work tree: refuse the
        // degenerate overlay layout where the overlay's parent IS this repo's root.
        if (home.kind === "private" && resolve(home.pagesRoot) === resolve(root)) {
          return fail("the private overlay resolves directly under this repo's root — a private wiki here would land in the committed tree. Point the overlay at its own directory (e.g. .hunch-private/.hunch) and re-run.");
        }
        if (home.kind === "private" && !opts.check && store.workingPrivately) return fail(SEEN_BY_ALL);
        const manifest = readWikiManifestAt(home.manifestPath);
        // A wiki lives where its manifest says; a different --dir would strand the
        // old directory (its pages aren't orphans — their components are live).
        if (manifest && opts.dir && manifest.dir !== opts.dir) {
          return fail(`wiki already adopted at "${manifest.dir}/" — omit --dir (or delete ${manifest.dir}/ and the wiki manifest first, then re-run with --dir ${opts.dir}).`);
        }
        // CI-safe: checking a repo that never adopted a wiki is a no-op, not a failure.
        if (opts.check && !manifest) {
          console.log("✓ No wiki adopted here (no wiki manifest) — nothing to check.");
          return;
        }
        // The manifest travels with the shared memory, the pages don't: they are made on each machine.
        if (opts.check && !wikiIsHere(home, manifest)) {
          console.log("✓ The wiki pages were made on another machine and are not on this one. Make them here: hunch wiki --private");
          return;
        }
        const status = wikiStatus(store, home, root);
        const healHint = `hunch wiki --heal${home.kind === "private" ? " --private" : ""}`;

        if (opts.check) {
          const stale = status.entries.filter((e) => e.state !== "fresh");
          const staleAdoptions = status.adoptions.filter((a) => a.state !== "fresh");
          const specsStale = status.specs.state !== "fresh";
          const indexStale = status.index.state !== "fresh";
          const orphanCount = status.orphans.length + status.adoptionOrphans.length;
          if (!stale.length && !staleAdoptions.length && !specsStale && !indexStale && !orphanCount) {
            console.log(`✓ Wiki is fresh — ${status.entries.length + status.adoptions.length + 2} page(s) match the graph and the doc ledger.`);
            return;
          }
          for (const e of stale) console.log(`· ${e.page} — ${e.state === "new" ? "no page generated yet" : e.reason}`);
          for (const a of staleAdoptions) console.log(`· ${a.page} — ${a.state === "new" ? `stale doc "${a.doc.rel}" awaits adoption` : `adopted copy of "${a.doc.rel}" out of date`}`);
          if (specsStale) console.log(`· ${status.specs.page} — the repo's doc freshness snapshot changed`);
          if (indexStale) console.log(`· ${status.index.page} — the index's inputs moved`);
          for (const p of status.adoptionOrphans) console.log(`· ${p} — original healed or removed; copy retires`);
          for (const p of status.orphans) console.log(`· ${p} — no current artifact claims this page`);
          console.log(`\n${stale.length + staleAdoptions.length + (specsStale ? 1 : 0) + (indexStale ? 1 : 0) + orphanCount} stale page(s) — run \`${healHint}\`.`);
          process.exitCode = 1;
          return;
        }

        // An empty graph still needs --heal reachable for orphan/adoption cleanup —
        // only a plain generate demands components (a broken drift↔heal loop
        // otherwise: drift says "remove with --heal", --heal refuses to run).
        if (!status.entries.length && !opts.heal) return fail("no active components in the graph — run `hunch index` first.");

        // Prose is optional garnish on the deterministic skeleton: configured LLM
        // provider only (same guards as synthesis), feature-detected, and any failure degrades
        // to a template page — generation never depends on a model being present.
        if (opts.proseHeal && opts.llm === false) return fail("--prose-heal needs the LLM — drop --no-llm.");
        let prose: ((pack: WikiPack, excerpts: string) => Promise<string | null>) | undefined;
        let adoptionProse: ((doc: Parameters<typeof adoptProsePrompt>[0], content: string) => Promise<string | null>) | undefined;
        // A PRIVATE-SPLIT overlay's packs carry the full union (source: "all") — overlay
        // decision context/rationale/rejected alternatives, private constraint statements,
        // private bug root causes. Sending that to an external subscription CLI would
        // silently break the storage-private promise every other path here enforces
        // (public-only CI comments, public-only grounding, public-only wiki manifests), in
        // the very command documented as the way to build the private wiki. So prose is OFF
        // by default for that home and needs an explicit --private-prose. A SHARED overlay
        // is deliberately excluded: there the team already routes captures through the
        // configured provider by recorded policy.
        const privateSplit = home.kind === "private" && store.mode === "private";
        const proseBlockedForPrivacy = privateSplit && !opts.privateProse;
        if (opts.llm !== false && proseBlockedForPrivacy) {
          console.log("Private overlay: LLM prose is OFF (pages would send overlay records to the configured provider). Deterministic template pages; pass --private-prose to opt in.");
        }
        if (opts.llm !== false && !proseBlockedForPrivacy) {
          const provider = await selectProvider({ root });
          if (provider.draftProse) {
            console.log(`Prose via ${provider.name}; the drift-bearing skeleton stays deterministic.`);
            prose = (pack, excerpts) => provider.draftProse!(wikiPrompt(pack, excerpts));
            if (opts.proseHeal) adoptionProse = (doc, content) => provider.draftProse!(adoptProsePrompt(doc, content, status.decisions));
          } else {
            console.log(`No LLM synthesis provider available — deterministic template pages${opts.proseHeal ? " (prose-heal skipped)" : ""}.`);
          }
        }

        const res = await generateWiki(store, root, home, {
          now: new Date().toISOString(),
          only: opts.heal ? "stale" : "all",
          prose,
          adoptionProse,
          log: (l) => console.log(l),
        });
        if (!res.written.length && !res.removed.length) {
          console.log(`✓ Nothing to regenerate — ${res.unchanged} page(s) already fresh.`);
          return;
        }
        const dest = home.kind === "private" ? `${join(home.pagesRoot, home.dir)} (private overlay repo — NOT committed here, and not sent to teammates; each makes their own)` : `${home.dir}/`;
        console.log(
          `\n✓ ${res.written.length} page(s) written${res.removed.length ? `, ${res.removed.length} orphan(s) removed` : ""}${res.unchanged ? `, ${res.unchanged} fresh page(s) untouched` : ""} → ${dest}`,
        );
        // Committed grounding docs advertise the PUBLIC wiki only — they must not
        // reveal that (or what) a private overlay wiki exists.
        if (home.kind === "public") refreshExistingGrounding(root, store, { asked: true });
      } finally {
        store.close();
      }
    });

  // ---- now (the hot view: recent activity + roadmap) --------------------------
  program
    .command("now")
    .description("Show the latest decisions and what is planned.")
    .option("--private", "include the private overlay (union) — local terminal output only")
    .option("--recent <n>", "how many recent decisions to show", "10")
    .action((opts: { private?: boolean; recent: string }) => {
      const { store } = storeFor();
      try {
        if (opts.private && !store.readsPrivate) return fail("no private overlay configured — run `hunch private` (or `hunch shared`) first.");
        const decisions = store.told(opts.private ? store.allRecs("decisions") : store.inUseRecs("decisions"));
        const { recent, roadmap, pendingReview } = nowData(decisions, Number(opts.recent) || 10);
        console.log(`🔥 Recent (${recent.length})${opts.private || store.memoryOverlayDir ? " — kept outside this repository; do not paste publicly" : ""}:`);
        const by = new Map(decisions.map((d) => [d.id, standing(d)]));
        for (const r of recent) console.log(`  ${r.date}  [${by.get(r.id) ?? r.status}] ${r.title}  (${r.id}${r.topic ? `, ${r.topic}` : ""})`);
        console.log(`\n🗺 Roadmap — live proposed decisions (${roadmap.length}):`);
        if (!roadmap.length) console.log("  (empty — record what's next as a PROPOSED decision via /capture and it appears here)");
        for (const r of roadmap) console.log(`  • ${r.title}  (${r.id}${r.topic ? `, ${r.topic}` : ""}, since ${r.date})${r.unconfirmed ? `\n      ${unconfirmedRoadmapMarker(r, { private: !!store.getPrivateRec("decisions", r.id) })}` : ""}\n      ${r.note}`);
        const unlisted = opts.private ? 0 : store.recs("decisions").length - decisions.length;
        if (unlisted > 0) console.log(`\n  (${unlisted} private decision(s) not listed: hunch now --private)`);
        if (pendingReview > 0) console.log(`\n  (${pendingReview} captured draft(s) wait for you: \`hunch review\`)`);
        // Task-record ranking: evaluated automatically on every task write; the kill rule applies itself.
        try {
          const ranking = resolveTaskRankingMode(store.publicRoot, store);
          if (ranking.cache?.report?.split.evaluated || ranking.source === "override") console.log(`\n📊 ${rankingStatusLine(ranking)}`);
        } catch { /* no task records or no cache dir: nothing to say */ }
        // Workspace ledger, from stored records only (no git) so the hot view stays fast.
        const ws = workspaceSummaryLine(opts.private ? store.allRecs("workspaces") : store.inUseRecs("workspaces"), workspacesConfig(readConfig(hunchPaths(store.publicRoot))));
        if (ws) console.log(`\n${ws}`);
      } finally {
        store.close();
      }
    });

  // ---- heal: what `hunch drift` says, under its old name --------------------
  program
    .command("heal", { hidden: true })
    .description("Now part of `hunch drift`, which says what to do about each finding.")
    .action(() => {
      const { store, root } = storeFor();
      try {
        const findings = computeDrift(store, root).findings;
        console.log(findings.length ? driftLines(findings).join("\n") : "✓ No drift to heal — memory matches the code and docs.");
        console.log(dim("\n`hunch heal` is now part of `hunch drift`."));
      } finally {
        store.close();
      }
    });

  // ---- repair-ref (atomic decision reference correction) --------------------
  program
    .command("repair-ref")
    .description("Correct one file path in a decision.")
    .argument("<decision>", "decision id containing the stale reference")
    .requiredOption("--from <path>", "exact stale path to replace")
    .requiredOption("--to <path>", "exact current path (use private:<path> for a private-overlay file)")
    .option("--private", "require the decision to be in the configured private overlay")
    .action((id: string, opts: { from: string; to: string; private?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (opts.from === opts.to) return fail("--from and --to must be different paths");
        if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
        // `getRec` is deliberately overlay-first. An explicit --private prevents a
        // same-id public record from being silently amended instead of private memory.
        const d = opts.private ? store.getPrivateRec("decisions", id) : store.getRec("decisions", id);
        if (!d) return fail(`decision "${id}" not found${opts.private ? " in the private overlay" : ""}`);
        const repaired = repairDecisionReference(d, opts.from, opts.to);
        if (!repaired) return fail(`decision "${id}" does not contain the exact reference "${opts.from}"`);
        const home = decisionMemoryHome(store, d.id);
        store.putWhereItLives("decisions", repaired.decision);
        store.reindex();
        pumpMemoryHome(store, root, home, `hunch: repair decision reference ${id}`);
        console.log(`✓ repaired ${id}: ${repaired.relatedFiles} related file reference(s) + ${repaired.evidence} provenance evidence reference(s).`);
        console.log(`  ${opts.from} → ${opts.to}`);
      } finally {
        store.close();
      }
    });

  // ---- compact (bound Hunch growth) -----------------------------------------
  program
    .command("compact")
    .description("Show old drafts that could be cleaned up.")
    .option("--apply", "reserved for a future tombstone-based GC transaction; currently refused")
    .option("--max-age <days>", "minimum age in days for stale-draft pruning", "180")
    .option("--min-confidence <n>", "confidence below which a draft is prunable", "0.35")
    .action((opts: { apply?: boolean; maxAge: string; minConfidence: string }) => {
      // Hunch publication is deliberately additive: an ordinary memory pump
      // refuses tracked deletions so a stale clone cannot erase team history.
      // Physically deleting here therefore strands `D .hunch/**` and wedges every
      // later auto-pump. Keep the useful deterministic preview, but fail before
      // opening or mutating the store until compaction has an explicit replicated
      // tombstone/GC protocol with its own authorization and recovery tests.
      if (opts.apply) {
        return fail("compact --apply is disabled: physical deletion is incompatible with additive team-memory publication. Use the dry-run preview; tombstone-based GC is not implemented yet.");
      }
      const { store, root } = storeFor();
      const plan = planCompaction(
        { decisions: store.json.loadAll("decisions"), bugs: store.json.loadAll("bugs"), constraints: store.json.loadAll("constraints") },
        { now: Date.now(), maxAgeDays: Number(opts.maxAge), minConfidence: Number(opts.minConfidence) },
      );
      if (!plan.remove.length) {
        console.log(`✓ Nothing to compact (${plan.considered} record(s) considered; accepted/open/referenced records are always kept).`);
        store.close();
        return;
      }
      console.log(`${plan.remove.length} of ${plan.considered} record(s) would be removed:\n`);
      for (const c of plan.remove) console.log(`  · [${c.kind}] ${c.id}  ${c.title}\n      ${c.reason}`);
      console.log("\nDry run only — physical deletion is disabled until Hunch has replicated tombstones. Accepted/human-confirmed, open bugs, constraints, and referenced records are never selected.");
      store.close();
    });

  // ---- merge-driver (internal; git invokes this) ----------------------------
  program
    .command("merge-driver")
    .description("Merge two versions of a record. Git runs this.")
    .argument("<base>", "%O — common ancestor")
    .argument("<ours>", "%A — current branch (also the OUTPUT file)")
    .argument("<theirs>", "%B — other branch")
    .argument("[path]", "%P — pathname being merged")
    .action((base: string, ours: string, theirs: string) => {
      const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");
      const res = mergeHunchJson(read(base), read(ours), read(theirs));
      if (!res.conflict) {
        writeFileSync(ours, res.text); // %A is the merge output git reads back
        return;
      }
      // Couldn't structurally merge (corrupt JSON / id-less / id divergence). Fall
      // back to git's own 3-way text merge so %A gets STANDARD conflict markers —
      // never silently leave `ours` and hide `theirs`. `git merge-file -p` prints the
      // marked result to stdout and exits non-zero when markers remain.
      const lf = (s: string) => s.replace(/\r\n/g, "\n"); // match the LF the structured path emits
      try {
        const merged = execFileSync("git", ["merge-file", "-p", "--diff3", "-L", "ours", "-L", "base", "-L", "theirs", ours, base, theirs], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
        writeFileSync(ours, lf(merged)); // clean text merge → resolved
      } catch (e) {
        const err = e as { stdout?: string | Buffer; status?: number };
        const out = typeof err.stdout === "string" ? err.stdout : err.stdout?.toString();
        if (out != null) writeFileSync(ours, lf(out)); // marked result; else leave ours
        process.exitCode = 1; // conflict markers remain → block the commit for review
      }
    });

  // ---- merge-driver-grounding (internal) -----------------------------------
  program
    .command("merge-driver-grounding")
    .description("Merge two versions of Hunch's note in the instruction files. Git runs this.")
    .argument("<base>", "common ancestor (%O)")
    .argument("<ours>", "current branch version, and the output file (%A)")
    .argument("<theirs>", "other branch version (%B)")
    .argument("[path]", "pathname (%P)")
    .action((base: string, ours: string, theirs: string) => {
      const result = mergeGroundingFile(base, ours, theirs);
      if (result.write !== null) writeFileSync(ours, result.write);
      // A real conflict or a git error: leave it for a human.
      if (result.conflict) process.exitCode = 1;
    });
}

export function registerPersonTokenCommand(program: Command): void {
  const personTokenCmd = program.command("person-token").description("Manage the token that lets your own shell act as you.");
  personTokenCmd
    .command("init")
    .description("Create that token. It is shown once.")
    .option("--rotate", "replace an existing token (the old one stops working)")
    .action((opts: { rotate?: boolean }) => {
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error("error: only a person can create a person token. Run this in your own terminal.");
        process.exitCode = EXIT_PERSON_REQUIRED;
        return;
      }
      const r = initPersonToken(personTokenHome(), !!opts.rotate);
      if (!r.ok) return fail(r.message);
      console.log(`Person token created (hash stored in ${r.file}).`);
      console.log("Set it as HUNCH_PERSON_TOKEN in your own shell or in Nuryel, never where an agent can read it. It is shown only once and cannot be recovered:");
      console.log(r.token);
    });
}
