// Where memory lives and what it answers: memory-policy, worktree, workspaces, branches, query, eval.
import type { Command } from "commander";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { hunchPaths, findRoot } from "../core/paths.js";
import { writeFileAtomic } from "../core/io.js";
import { HunchStore } from "../store/hunchStore.js";
import { selectEmbedder } from "../store/embedder.js";
import { indexRepo } from "../extractors/indexer.js";
import { isParserLoadError } from "../extractors/nativeTreeSitter.js";
import { isGitRepo, fileAtRef, rangeFilesOrNull, revExists } from "../extractors/git.js";
import { ensureSharedOverlayPointer } from "../integrations/worktree.js";
import { removeWorktreeCommand, worktreeRecordsCommand } from "./worktreeRemoveCommand.js";
import { refreshLocalIndex } from "../integrations/gitFootprint.js";
import { stowWaiting } from "../integrations/sync.js";
import { policyNotCommitted, describePolicyNotCommitted } from "../integrations/gitignore.js";
import { groundingRefreshSuppressed } from "../integrations/providers.js";
import { refreshGroundingAfterMove, type GroundingMoveRefresh } from "../integrations/movedRecords.js";
import { formatSearchHit } from "../core/format.js";
import { isStateKind } from "../core/stateDelivery.js";
import { readConfig, parseConfigText, memoryPolicy, memoryPolicyProblem, memoryConfigTextProblem, type HunchConfig } from "../core/config.js";
import { resolveRepoProfile, removeRepoProfile, repoIdForgetConflict, repoProfileKey, repoIdOf } from "../core/repoProfile.js";
import { moveToOverlay } from "../integrations/homePolicy.js";
import { findStrays, importStrays } from "../store/strays.js";
import { loadOrCreateMachine, setMachineLabel, machineFile, labelLeaksIdentity } from "../core/machine.js";
import { worktreeRows, branchRows, publicWorkspaceRemovalRecipe } from "../core/workspace.js";
import { scanWorktreesAsync } from "../extractors/siblingWorktrees.js";
import { workspaceLedgerView, localChangeRows, recordWorkspaceSnapshot, renderWorktreeTable, renderBranchTable, prunePlanFor, renderPrunePlan, applyPrune, confirmPrune, pruneConfirmQuestion } from "../integrations/workspaceLedger.js";
import { liveSelectionRecords } from "../core/taskSelection.js";
import { loadGoldenSet, evaluateRetrieval, evaluateTraversalLift } from "../eval/harness.js";
import { loadGuardCases, evalGuards, generateGuardCases } from "../eval/guards.js";
import { loadGroundingCases, evaluateGroundingSelection } from "../eval/grounding.js";
import { CHANGES_DIR } from "../store/changeLedger.js";
import { ENTITY_KINDS } from "../core/types.js";
import { isPrivateHere } from "./jsonViews.js";
import { openTeamStore, clearTrackedStore } from "./teamStore.js";
import {
  storeFor, pumpMemoryHome, unreadablePolicyLine, unknownPublicKindsWarning, fail,
} from "./commandShared.js";

// ---- memory-policy (dec_66636a2b1b) -----------------------------------------
const CONSTITUTION_DIRS = ["policies", "proofs", "plans", "evidence", "corpora", "dispositions", "shadow"];

/** Print what `migrate` did to, and found in, the committed docs: names and ids only, never the
 *  private text. True when a grounding doc still needs work. */
function reportMigratedGrounding(root: string, docs: GroundingMoveRefresh, moved: boolean): boolean {
  if (docs.changed.length) console.log(`grounding docs updated (commit them with the deletions): ${docs.changed.join(", ")}`);
  else if (moved) console.log("grounding docs: none changed");
  const refresh = groundingRefreshSuppressed(root)
    ? "remove those rule lines by hand (Hunch does not refresh docs in a linked worktree whose .hunch/ is not tracked)"
    : "run `hunch grounding --refresh --force`";
  for (const { doc, error } of docs.failed) console.log(`⛔ ${doc} could not be updated and may still show private records: ${error}. Finish: fix that, then ${refresh}`);
  for (const { doc, ids, outside } of docs.published) {
    console.log(`⛔ ${doc} STILL PUBLISHES private record(s): ${ids.join(", ")}. Finish: ${outside ? "remove those rule lines by hand (they are outside Hunch's block)" : refresh}`);
  }
  if (!docs.generated) console.log("⚠ generated wiki pages and exports were not checked for private records (git grep failed)");
  else if (docs.generated.length) console.log(`⚠ generated files that may still show private records: ${docs.generated.join(", ")}. Regenerate them with \`hunch wiki --heal\`, \`hunch export-adr\` or \`hunch export-hld\``);
  return docs.failed.length > 0 || docs.published.length > 0;
}

export function registerMemoryCommands(program: Command): void {
  const memoryPolicyCmd = program
    .command("memory-policy")
    .description("See which records live in this repository and which live outside it.");

  memoryPolicyCmd
    .command("status")
    .description("Show where records go now.")
    .action(() => {
      const root = findRoot();
      const store = new HunchStore(hunchPaths(root)), policy = store.memoryPolicy;
      const remembered = policy.home === "overlay" && readConfig(hunchPaths(root)).memory === undefined;
      const problem = memoryPolicyProblem(hunchPaths(root));
      if (problem) {
        console.log(unreadablePolicyLine(problem));
        process.exitCode = 1;
      } else console.log(policy.home === "overlay"
        ? `memory policy: home=overlay; public kinds: ${[...policy.publicKinds].join(", ")}${remembered ? " (kept by this clone; this branch's .hunch/config.json doesn't say it)" : ""}`
        : "memory policy: home=repo");
      if (policy.unknownKinds.length) console.log(unknownPublicKindsWarning(policy.unknownKinds));
      const notCommitted = problem ? null : policyNotCommitted(root);
      if (notCommitted) console.log(describePolicyNotCommitted(notCommitted));
      try {
        console.log(store.privateDir
          ? `overlay:       ${store.privateDir} (${store.mode}; source: ${store.overlaySource})`
          : "overlay:       none configured");
      } finally {
        store.close();
      }
      const { entry: profile, conflict } = resolveRepoProfile(root);
      const repoId = repoIdOf(root);
      const identity = [repoProfileKey(root), repoId && `repo id ${repoId}`].filter(Boolean).join(" / ");
      console.log(profile
        ? `profile:       ${profile.privateDir} (${profile.mode}, auto-commit ${profile.autoCommit ? "on" : "off"}${profile.updated_at ? `, updated ${profile.updated_at}` : ""})`
        : `profile:       none for ${identity || "this checkout (no origin remote, no repo_id)"}`);
      if (conflict) console.log(`profile:       ⚠ ${conflict}`);
    });

  memoryPolicyCmd
    .command("check")
    .description("Fail when a branch adds a record that belongs outside this repository.")
    .option("--base <ref>", "the ref the branch is compared against", "origin/main")
    .action((opts: { base: string }) => {
      const root = findRoot();
      // Never open the store: public CI has no overlay, and the gate only judges paths.
      // Fail before judging policy: an unfetched base would otherwise read as "no policy"
      // and skip the base-side rule below.
      if (!revExists(opts.base, root)) return fail(`base ref "${opts.base}" not found — fetch it before running the memory policy check`);
      // The branch is judged by the stricter of its own policy and the base's, so a branch
      // cannot lift the gate by dropping the policy in the same change.
      // An unreadable head config fails: the branch's intent is unknown. An unreadable base
      // config is judged as the strictest policy (home=overlay, default public kinds), so a
      // branch that only repairs it merges while dropping it lifts nothing.
      const headProblem = memoryPolicyProblem(hunchPaths(root));
      if (headProblem) return fail(`${headProblem}, so the memory policy cannot be judged — fix the file`);
      let baseConfig: Pick<HunchConfig, "memory"> = {};
      const baseText = fileAtRef(opts.base, ".hunch/config.json", root);
      if (baseText) {
        const baseProblem = memoryConfigTextProblem(baseText);
        if (baseProblem) {
          console.log(`⚠ base ${opts.base}: ${baseProblem}; judging it as home=overlay`);
          baseConfig = { memory: { home: "overlay" } };
        } else baseConfig = parseConfigText(baseText) as Pick<HunchConfig, "memory">;
      }
      // Deletions are allowed (rangeFilesOrNull excludes them): removing a public record is
      // the migration direction.
      const changed = rangeFilesOrNull(opts.base, root);
      if (changed === null) return fail(`cannot diff ${opts.base}...HEAD (no merge base?) — fetch full history before running the memory policy check`);
      // Constitution artifacts are public or private per record (data_class), not per policy,
      // and the repository refuses to write a non-public one into the public home, so one
      // committed here as non-public was written around it: a leak under any policy. Hunch's
      // writers always store data_class, so one without it (which some schemas would read as
      // public) must declare it before it is committed.
      const artifactProblems = changed.flatMap((path) => {
        const parts = path.split("/");
        if (parts[0] !== ".hunch" || parts.length < 3 || !CONSTITUTION_DIRS.includes(parts[1]!) || !path.endsWith(".json")) return [];
        let record: unknown;
        try { record = parseConfigText(fileAtRef("HEAD", path, root) ?? ""); }
        catch { return [`${path} (not readable JSON)`]; }
        const dataClass = record && typeof record === "object" ? (record as { data_class?: unknown }).data_class : undefined;
        return dataClass === "public" ? [] : [`${path} (data_class ${dataClass === undefined ? "missing" : JSON.stringify(dataClass)})`];
      });
      if (artifactProblems.length) {
        console.log(`⛔ memory policy: ${artifactProblems.length} constitution artifact(s) committed public without data_class "public" since ${opts.base}:`);
        for (const problem of artifactProblems) console.log(`  ${problem}`);
        console.log("Fix: move them to the private overlay (data_class private/secret lives there), or declare data_class \"public\" if they are meant to be public.");
        process.exitCode = 1;
      }
      const policies = [memoryPolicy(readConfig(hunchPaths(root))), memoryPolicy(baseConfig)].filter((p) => p.home === "overlay");
      if (!policies.length) {
        console.log("no overlay memory policy");
        return;
      }
      const policy = { home: "overlay" as const, publicKinds: new Set([...policies[0]!.publicKinds].filter((k) => policies.every((p) => p.publicKinds.has(k)))) };
      // The state ledger (.hunch/changes/) lives with the partition's records, so under an
      // overlay policy it is overlay-homed too.
      const kinds = [...ENTITY_KINDS, CHANGES_DIR] as readonly string[];
      const offending = changed.filter((path) => {
        const parts = path.split("/");
        // A file at `.hunch/<kind>` itself is checked too: it can carry records just as well.
        return parts[0] === ".hunch" && parts.length >= 2 && kinds.includes(parts[1]!) && !policy.publicKinds.has(parts[1]!);
      });
      if (!offending.length) {
        console.log(`✓ memory policy: no overlay-homed record added or modified in the public store since ${opts.base}`);
        return;
      }
      console.log(`⛔ memory policy: ${offending.length} public record(s) of overlay-homed kinds added or modified since ${opts.base}:`);
      for (const path of offending) console.log(`  ${path}`);
      console.log(`The policy in .hunch/config.json homes every kind except ${[...policy.publicKinds].join(", ")} in the overlay, so these must not be committed here.`);
      console.log("Fix: capture them through the overlay, or move them with `hunch memory-policy migrate` and commit the deletions.");
      process.exitCode = 1;
    });

  memoryPolicyCmd
    .command("migrate")
    .description("Move such records to their place.")
    .option("--dry-run", "list what would move and write nothing")
    .action((opts: { dryRun?: boolean }) => {
      const root = findRoot();
      const store = new HunchStore(hunchPaths(root));
      try {
        if (store.memoryPolicy.home !== "overlay") {
          console.log("no overlay memory policy — nothing to migrate");
          return;
        }
        if (!store.privateDir) {
          return fail("Refused: memory-policy migrate needs an overlay to move records into, and none is configured. Configure one with `hunch private <dir>`, `hunch shared --repo <url>`, or HUNCH_PRIVATE_DIR; nothing was moved.");
        }
        const { moved, conflicts, leftovers, skipped } = moveToOverlay(store, { dryRun: opts.dryRun, log: (line) => console.log(line) });
        console.log(opts.dryRun
          ? `${moved.length} record(s) would move to ${store.privateDir}; nothing was written`
          : `${moved.length} record(s) moved to ${store.privateDir}; review, then commit the public deletions (and the overlay)`);
        if (conflicts) console.log(`⛔ ${conflicts} conflicting record(s) were not moved`);
        if (leftovers) console.log(`⛔ ${leftovers} record(s) still have a public copy in a misnamed file`);
        if (skipped) console.log(`⛔ ${skipped} public file(s) the loader skipped stay public`);
        // A private record's text must not stay published in the committed docs, so this refresh goes past the
        // #674 guard. Checked on every run: an earlier run may have moved the records and failed on a doc.
        const docsUnfinished = !opts.dryRun && reportMigratedGrounding(root, refreshGroundingAfterMove(root, store, moved.length > 0), moved.length > 0);
        if (conflicts || leftovers || skipped || docsUnfinished) process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  memoryPolicyCmd
    .command("strays")
    .description("List records left behind in this copy or a worktree.")
    .option("--import", "copy missing records into the overlay; quarantine differing or unreadable files under <overlay>/strays/ for a human")
    .action((opts: { import?: boolean }) => {
      const root = findRoot();
      const store = new HunchStore(hunchPaths(root));
      try {
        if (store.memoryPolicyProblem) return fail(`refused: ${store.memoryPolicyProblem}`);
        if (store.memoryPolicy.home !== "overlay") {
          console.log("no overlay memory policy — nothing is overlay-homed");
          return;
        }
        if (!store.privateDir) {
          return fail("Refused: the memory policy homes records in an overlay, but no overlay is configured. Configure one with `hunch private <dir>`, `hunch shared --repo <url>`, or HUNCH_PRIVATE_DIR.");
        }
        const scan = findStrays(store, root);
        if (scan.refused) return fail(`refused: ${scan.refused}`);
        for (const s of scan.strays) {
          console.log(`• [${s.status}] ${s.kind} ${s.id ?? "(no id)"}  ${s.source}${s.note ? ` — ${s.note}` : ""}`);
        }
        if (!scan.strays.length) console.log(`no strays — every overlay-homed record in this repo's checkouts is in ${scan.home}`);
        if (scan.tracked) console.log(`${scan.tracked} committed record(s) of overlay-homed kinds — hunch memory-policy migrate moves them`);
        if (!opts.import || !scan.strays.length) return;
        const result = importStrays(store, scan);
        for (const q of result.quarantined) console.log(`  quarantined ${q.stray.kind} ${q.stray.id ?? "(no id)"} → ${q.file}`);
        for (const x of result.failed) console.error(`  ⛔ ${x.stray.kind} ${x.stray.id ?? "(no id)"}: ${x.error}`);
        console.log(`imported ${result.imported.length}, quarantined ${result.quarantined.length}, failed ${result.failed.length}`);
        if (result.failed.length) process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  memoryPolicyCmd
    .command("forget")
    .description("Forget where this machine keeps the memory of this project.")
    .action(() => {
      const root = findRoot();
      const key = repoProfileKey(root);
      const refused = repoIdForgetConflict(root);
      if (removeRepoProfile(root)) {
        console.log(`removed the machine profile entry for ${key || "this checkout's repo_id"}`);
        if (refused) console.error(`⚠ kept ${refused}`);
      } else if (refused) {
        console.error(`refused: ${refused}`);
        process.exitCode = 1;
      } else console.log(`no profile entry for ${key || "this checkout (no origin remote)"}`);
    });

  // ---- worktree (one-command worktree wired into Hunch) ----------------------
  const worktreeCmd = program
    .command("worktree <path>")
    .description("Create a git worktree that already has the project's memory.")
    .option("-b, --branch <name>", "create the worktree on a NEW branch")
    .option("--no-share", "don't register the overlay at the git common dir (the worktree won't see private memory)")
    .option("--no-index", "don't build the new worktree's code graph (skip if you'll index later)")
    .action((path: string, opts: { branch?: string; share: boolean; index: boolean }) => {
      const root = findRoot();
      if (!isGitRepo(root)) return fail("`hunch worktree` needs a git repo");
      const dest = resolve(root, path);
      if (existsSync(dest)) return fail(`path already exists: ${dest}`);
      // Validate the advertised team route before `git worktree add` creates any
      // external state. A dead/mismatched overlay must not turn this command into
      // an implicit public-memory initializer in the new checkout.
      const rootStore = openTeamStore(root).store;
      const overlay = rootStore.privateDir;
      const autoCommit = rootStore.privateAutoCommit;
      const overlayMode = rootStore.mode === "shared" ? "shared" : "private";
      rootStore.close();
      clearTrackedStore();
      // 1) create the worktree (on a new branch if asked, else a checkout of HEAD)
      const r = spawnSync("git", ["-C", root, "worktree", "add", ...(opts.branch ? ["-b", opts.branch] : []), dest], { stdio: "inherit" });
      if (r.status !== 0) return fail("git worktree add failed");
      // 2) register the overlay at the SHARED git common dir so the new worktree (and every
      //    other) auto-discovers the same memory — also backfills pre-0.32 single-worktree setups.
      let shareNote: string;
      if (!opts.share) {
        shareNote = `  · --no-share — the worktree will NOT see private memory`;
      } else if (overlay && ensureSharedOverlayPointer(root, overlay, autoCommit, overlayMode, true)) {
        shareNote = `  ✓ memory shared via the git common dir — this worktree sees the same decisions / bugs / constraints`;
      } else if (overlay) {
        shareNote = `  · could not register the shared overlay pointer (no git common dir?)`;
      } else {
        shareNote = "  ✓ the memory is part of this repository, so the worktree has what its branch has committed";
      }
      // 3) build the new worktree's CODE GRAPH (symbols/edges → blast-radius / dependents).
      //    Indexed IN-PROCESS (uses THIS install's tree-sitter, so the worktree needs no
      //    node_modules) and ONLY when the graph isn't already committed in the checkout —
      //    re-parsing a normal repo would just dirty its tracked .hunch/*.json. Writes the
      //    derived (gitignored) index, never the working tree.
      let indexNote = "";
      if (opts.index !== false) {
        const wstore = openTeamStore(dest).store;
        try {
          wstore.json.ensureDirs();
          if (wstore.json.loadAll("symbols").length === 0) {
            const res = indexRepo(wstore, dest, { source: { kind: "commit", ref: "HEAD" } });
            wstore.reindex();
            indexNote = `\n  ✓ indexed ${res.files} file(s) → ${res.symbols} symbols — blast-radius ready (code graph isn't committed here)`;
          } else {
            wstore.reindex(); // committed graph already in the checkout → just build the derived SQLite
            indexNote = `\n  ✓ code graph present in the checkout — blast-radius ready`;
          }
        } catch (error) {
          // The code graph is this command's CONVENIENCE; the worktree + branch
          // are its promise, and git has already created them. A dead native
          // parser (loaded on first parse, so it surfaces here rather than at
          // import) used to abort between the two: no success line, the ledger
          // step skipped, and a re-run then hitting "path already exists" with no
          // way forward. Downgrade it to the same note channel the other optional
          // steps use — the worktree stands, the user is told the index was
          // skipped and why, and `hunch index` there fixes it once TMPDIR/the
          // install is sound. Anything else is still a real failure of this step.
          if (!isParserLoadError(error)) throw error;
          indexNote = `\n  · code graph skipped — ${(error as Error).message}\n    (the worktree is ready; run \`hunch index\` there once the parser loads)`;
        } finally {
          wstore.close();
          clearTrackedStore();
        }
      }
      // 4) the workspace ledger: the new worktree is exactly what other machines want to know about.
      let ledgerNote = "";
      try {
        const lstore = openTeamStore(root).store;
        try {
          const out = recordWorkspaceSnapshot(lstore, root);
          if (out.status === "written") ledgerNote = `\n  ✓ workspace ledger updated (${out.record.worktrees.length} worktree(s) on this machine → ${out.home === "private" ? "overlay" : "public .hunch/"})`;
        } finally { lstore.close(); clearTrackedStore(); }
      } catch { /* the ledger is a side effect; the worktree itself is what this command promised */ }
      console.log(
        `✓ worktree created → ${dest}${opts.branch ? ` (new branch ${opts.branch})` : ""}\n` +
        `${shareNote}${indexNote}${ledgerNote}\n` +
        `  hooks + MCP server are shared (worktree-aware) — open your assistant in the new worktree to start.\n` +
        `  (needs \`hunch\` installed globally; a worktree has no node_modules of its own)`,
      );
    });

  worktreeCmd
    .command("remove <path>")
    .description("Remove a worktree and keep the memory that no commit has. Shows what goes, and asks before anything of yours does.")
    .option("--dry-run", "show what would happen; change nothing")
    .action((path: string, opts: { dryRun?: boolean }) => removeWorktreeCommand(path, opts));

  worktreeCmd
    .command("records")
    .description("List the records saved from removed worktrees.")
    .option("--show <id>", "print one of them")
    .option("--restore <ids...>", "bring them back into this checkout, never over another version")
    .option("--forget <ids...>", "delete these copies for good. Shows them and asks first")
    .action((opts: { show?: string; restore?: string[]; forget?: string[] }) => worktreeRecordsCommand(opts));

  // ---- workspaces / branches (workspace ledger — docs/workspace-ledger.md) ---------------
  // One shared code path (src/integrations/workspaceLedger.ts): this machine is always read
  // LIVE from git, other machines from the store, and stored records are display-only.
  const workspacesCmd = program
    .command("workspaces")
    .description("See which worktrees are open on which machine.");

  workspacesCmd
    .command("list", { isDefault: true })
    .description("List the worktrees on every machine.")
    .option("--machine <label>", "only this machine")
    .option("--branch <name>", "only worktrees on this branch")
    .option("--fetch", "run `git fetch --prune` first (network; off by default)")
    .option("--json", "emit the rows as JSON")
    .action(async (opts: { machine?: string; branch?: string; fetch?: boolean; json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (!isGitRepo(root)) return fail("`hunch workspaces` needs a git repo");
        const view = workspaceLedgerView(store, root, { fetch: opts.fetch, localChanges: true, scans: await scanWorktreesAsync(root) });
        let rows = worktreeRows(view.records, { staleAfterDays: view.config.stale_after_days });
        if (opts.machine) rows = rows.filter((r) => r.machine === opts.machine);
        if (opts.branch) rows = rows.filter((r) => r.branch === opts.branch);
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, worktrees: rows, local_changes: localChangeRows(view.local), same_branch: view.local?.sameBranch ?? [] }, null, 2));
        console.log(renderWorktreeTable(view, rows));
      } finally {
        store.close();
      }
    });

  workspacesCmd
    .command("snapshot")
    .description("Record this machine's worktrees and branches.")
    .option("--fetch", "run `git fetch --prune` first (network; off by default)")
    .option("--dry-run", "print the record that WOULD be written and write nothing")
    .option("--json", "print the record as JSON")
    .option("--quiet", "no output on success (for hooks)")
    .action((opts: { fetch?: boolean; dryRun?: boolean; json?: boolean; quiet?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (!isGitRepo(root)) return fail("`hunch workspaces snapshot` needs a git repo");
        // The post-checkout hook runs this: a new worktree, or a switch from a branch that still
        // tracked the graph, leaves none on disk.
        if (!opts.dryRun) stowWaiting(hunchPaths(root).hunch);
        if (!opts.dryRun) { try { refreshLocalIndex(store, root); } catch { /* the ledger does not depend on it */ } }
        const out = recordWorkspaceSnapshot(store, root, { fetch: opts.fetch, dryRun: opts.dryRun });
        const record = out.status === "off" || out.status === "private" ? null : out.record;
        if (opts.json || (opts.dryRun && record)) console.log(JSON.stringify(record, null, 2));
        const say = opts.json ? console.error : console.log; // with --json, stdout is the record alone
        if (opts.quiet || out.status === "dry-run") return;
        switch (out.status) {
          case "private":
            return say("Working privately (hunch work): this machine's branches stay on it, nothing recorded.");
          case "off":
            return say("workspaces.publish is \"off\" in .hunch/config.json — nothing recorded.");
          case "no-home":
            say("No memory overlay is configured, so this machine's record is not written (queries read this machine live).");
            say("  · run `hunch private` or `hunch shared --repo <url>` to sync workspaces across machines");
            return say("  · or set .hunch/config.json {\"workspaces\":{\"publish_public\":true}} to commit it into this repo's .hunch/");
          case "unchanged":
            return say(`✓ unchanged since ${out.previous.observed_at} (${out.record.id}) — nothing written`);
          case "deferred":
            return say(out.reason === "detached-head"
              ? "deferred: HEAD is detached — the next checkout or ledger read records this machine"
              : "deferred: a git operation is in progress — the next checkout or ledger read records this machine");
          case "collision":
            // The capture is routed to the overlay, so the only home it can collide with is
            // this repo's committed `.hunch/`. `forget` refuses that record (an additive pump
            // never stages a deletion), so the recipe here is the manual git removal.
            return fail(`not written: ${out.reason}\n  the stale copy lives in this repo's .hunch/ — remove it by hand, then snapshot again:\n${publicWorkspaceRemovalRecipe(out.record.id, out.record.machine.label)}`);
          case "written":
            return say(`✓ recorded ${out.record.worktrees.length} worktree(s), ${out.record.branches.length} branch(es) as ${out.record.machine.label} (${out.record.id}, publish=${out.record.publish}) → ${out.home === "private" ? "overlay" : "public .hunch/"}${out.flushed ? `, ${out.flushed}` : ""}`);
        }
      } finally {
        store.close();
      }
    });

  workspacesCmd
    .command("prune")
    .description("List branches and worktrees that are safe to delete.")
    .option("--apply", "execute this machine's commands (asks for confirmation; --yes in a non-interactive shell)")
    .option("--yes", "skip the confirmation prompt (required with --apply when stdin is not a terminal)")
    .option("--fetch", "run `git fetch --prune` first (network; off by default)")
    .option("--json", "emit the plan (and results) as JSON")
    .action(async (opts: { apply?: boolean; yes?: boolean; fetch?: boolean; json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (!isGitRepo(root)) return fail("`hunch workspaces prune` needs a git repo");
        const view = workspaceLedgerView(store, root, { fetch: opts.fetch, scans: await scanWorktreesAsync(root) });
        const plan = prunePlanFor(view, root);
        if (!opts.apply) {
          if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan }, null, 2));
          console.log(renderPrunePlan(view, plan));
          return console.log(plan.local.length ? "\n(dry run — `hunch workspaces prune --apply` runs this machine's commands after confirmation)" : "\n(dry run — nothing to apply on this machine)");
        }
        if (!plan.local.length) {
          if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan, results: [] }, null, 2));
          console.log(renderPrunePlan(view, plan));
          return console.log("\nnothing to apply on this machine");
        }
        if (!opts.json) console.log(renderPrunePlan(view, plan));
        if (!opts.yes) {
          const ok = await confirmPrune(pruneConfirmQuestion(view, plan));
          if (!ok) return fail(process.stdin.isTTY ? "not confirmed — nothing was deleted" : "refusing to apply without confirmation: stdin is not a terminal; pass --yes to confirm explicitly");
        }
        const results = applyPrune(root, plan.local);
        // Memory follows what actually happened: re-snapshot so other machines see the change.
        // Best effort — the deletions above are real whatever the ledger write says.
        let recorded: string;
        try { recorded = recordWorkspaceSnapshot(store, root).status; } catch (error) { recorded = `failed: ${(error as Error).message}`; }
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan, results, recorded }, null, 2));
        console.log("");
        for (const r of results) console.log(`  ${r.outcome === "deleted" ? "✓" : r.outcome === "skipped" ? "–" : "✗"} ${r.step.branch}: ${r.detail}`);
        const failed = results.filter((r) => r.outcome === "failed").length;
        const skipped = results.filter((r) => r.outcome === "skipped").length;
        const ledger = recorded === "written" ? " · ledger updated" : recorded === "unchanged" || recorded === "no-home" || recorded === "off" ? "" : recorded === "deferred" ? " · ledger deferred (git operation in progress or detached HEAD)" : ` · ledger not updated (${recorded})`;
        console.log(`\n${results.length - failed - skipped} deleted, ${skipped ? `${skipped} skipped (nothing changed), ` : ""}${failed} refused by git${ledger}`);
        if (failed || skipped) process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  workspacesCmd
    .command("label [label]")
    .description("Show or set this machine's name.")
    .action((label?: string) => {
      const identity = label ? setMachineLabel(label) : loadOrCreateMachine();
      console.log(`${identity.label}  (${identity.id}, ${machineFile()})`);
      const leak = labelLeaksIdentity(identity.label);
      if (leak) console.log(`  ⚠ the label equals this machine's ${leak}; in a shared store every teammate sees it`);
    });

  workspacesCmd
    .command("forget <machine>")
    .description("Remove a machine you no longer use.")
    .action((machine: string) => {
      const { store, root } = storeFor();
      try {
        const victims = store.recs("workspaces").filter((r) => r.machine.label === machine || r.machine.id === machine || r.id === machine);
        if (!victims.length) return fail(`no workspace record for "${machine}" — \`hunch workspaces\` lists the machines in memory`);
        // Decide each record's home BEFORE deleting anything, then flush exactly those homes.
        // A PUBLIC record (workspaces.publish_public) is refused rather than deleted: the
        // memory pump never stages a tracked deletion, so removing the file here would strand
        // `D .hunch/workspaces/<id>.json` and wedge every later auto-commit — see
        // publicWorkspaceRemovalRecipe.
        const overlay = victims.filter((v) => store.getPrivateRec("workspaces", v.id));
        const refused = victims.filter((v) => !store.getPrivateRec("workspaces", v.id));
        for (const v of overlay) store.deleteWhereItLives("workspaces", v.id);
        if (overlay.length) {
          pumpMemoryHome(store, root, "private", `hunch: forget workspace ${machine}`);
          console.log(`✓ forgot ${overlay.length} record(s) for ${machine}`);
        }
        for (const v of refused) {
          console.log(
            `refused: ${v.id} (${v.machine.label}) lives in this repo's .hunch/ — Hunch publication is additive and never stages a deletion, so it is removed by hand:\n`
            + publicWorkspaceRemovalRecipe(v.id, v.machine.label),
          );
        }
        if (refused.length && !overlay.length) process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("branches")
    .description("List every branch: merged, pushed, or with unsaved changes.")
    .option("--merged", "only branches proven merged")
    .option("--unpushed", "only branches with no upstream")
    .option("--stale <days>", "only branches whose last commit is older than N days")
    .option("--machine <label>", "only branches present on this machine")
    .option("--fetch", "run `git fetch --prune` first (network; off by default)")
    .option("--json", "emit the rows as JSON")
    .action(async (opts: { merged?: boolean; unpushed?: boolean; stale?: string; machine?: string; fetch?: boolean; json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (!isGitRepo(root)) return fail("`hunch branches` needs a git repo");
        const view = workspaceLedgerView(store, root, { fetch: opts.fetch, scans: await scanWorktreesAsync(root) });
        const now = new Date();
        let rows = branchRows(view.records, { staleAfterDays: view.config.stale_after_days, now });
        if (opts.merged) rows = rows.filter((r) => r.merged.status === "merged");
        if (opts.unpushed) rows = rows.filter((r) => r.upstream === null);
        if (opts.machine) rows = rows.filter((r) => r.machines.includes(opts.machine!));
        if (opts.stale) {
          const days = Number(opts.stale);
          if (!Number.isFinite(days) || days < 0) return fail("--stale takes a number of days");
          rows = rows.filter((r) => !r.last_commit_at || now.getTime() - Date.parse(r.last_commit_at) > days * 86_400_000);
        }
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, branches: rows }, null, 2));
        console.log(renderBranchTable(view, rows));
      } finally {
        store.close();
      }
    });

  // ---- query ----------------------------------------------------------------
  program
    .command("query")
    .description("Search the memory and the code by words.")
    .argument("<question...>", "what to search for")
    .option("--semantic", "blend in local semantic search (requires `hunch embed`)")
    .action(async (parts: string[], opts: { semantic?: boolean }) => {
      const { store } = storeFor();
      store.reindexIfMoved(); // reflect any out-of-band JSON edits before searching
      const q = parts.join(" ");
      let hits;
      let how = "";
      if (opts.semantic) {
        // Same gate hybridSearch uses internally (store.semanticReady), so the flag's
        // messaging can't drift from what actually runs. If unusable, say so and use FTS
        // rather than silently returning identical keyword results under the flag.
        const emb = await selectEmbedder();
        if (!store.semanticReady(emb)) {
          console.log("· semantic search isn't enabled yet — run `hunch embed` (using keyword search for now).\n");
          hits = store.rankedSearch(q, 12);
        } else {
          hits = await store.hybridSearch(q, 12, { embedder: emb });
          how = " (semantic + keyword)";
        }
      } else {
        hits = store.rankedSearch(q, 12);
      }
      if (!hits.length) {
        console.log(`No matches for "${q}".`);
      } else {
        console.log(`Top matches for "${q}"${how}:\n`);
        const record = store.toldRecords();
        for (const h of hits) console.log(formatSearchHit(h, isStateKind(h.kind) || h.kind === "decisions" || h.kind === "constraints" ? record(h.ref) : undefined, isPrivateHere(store, h.ref)));
      }
      store.close();
    });

  // ---- eval (retrieval quality; measures the graph-stream lift) --------------
  program
    .command("eval")
    .description("Measure search quality on your own list of questions.")
    .option("--file <path>", "golden set JSON — retrieval: [{ query, expected }]; guards: [{ name, files, expect }]; grounding: [{ name, prompt, eligible, allowed? }]")
    .option("--guards", "score the GUARDS instead of retrieval: did the gate block the bad changes and pass the good ones?")
    .option("--grounding", "score what the prompt hook DELIVERS per task: precision (delivered records that belong) and recall (needed records delivered)")
    .option("--generate", "with --guards: scaffold a starter golden set from the live graph (and run it)")
    .option("--k <n>", "top-k cutoff", "10")
    .option("--semantic", "also blend the semantic stream (requires `hunch embed`; default is deterministic FTS + graph)")
    .option("--kind <kind>", "restrict scoring to one record kind (e.g. runbooks) — scoped retrieval")
    .action(async (opts: { file?: string; guards?: boolean; grounding?: boolean; generate?: boolean; k: string; semantic?: boolean; kind?: string }) => {
      const { store, root } = storeFor();
      store.reindexIfMoved(); // reflect any out-of-band JSON edits before scoring

      // ── Grounding eval: replay each prompt through the SAME selectForTask call the
      //    prompt hook makes, over the live records, and score what it qualifies. ──
      if (opts.grounding) {
        if (opts.guards) { store.close(); return fail("--grounding and --guards are separate evals; pass one"); }
        if (!opts.file) { store.close(); return fail("grounding eval needs --file <golden.json>"); }
        let gcases;
        try {
          gcases = loadGroundingCases(readFileSync(opts.file, "utf8"));
        } catch (e) {
          store.close();
          return fail(`grounding eval: ${(e as Error).message}`);
        }
        if (!gcases.length) { store.close(); return fail("golden set is empty"); }
        const r = evaluateGroundingSelection(liveSelectionRecords({
          decisions: store.recs("decisions"),
          bugs: store.recs("bugs"),
          constraints: store.recs("constraints"),
          findings: store.recs("findings"),
        }), gcases, { root, pathExists: (p) => existsSync(join(root, p)) });
        const a = r.aggregate;
        const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
        console.log(`Grounding eval over ${a.cases} case(s) — what the prompt hook delivers for each task\n`);
        console.log(`  PRECISION  ${pct(a.precision).padStart(6)}  over ${a.precision_cases} judged case(s) — delivered records that belong`);
        console.log(`  RECALL     ${pct(a.recall).padStart(6)}  over ${a.recall_cases} case(s) — needed records delivered\n`);
        const off = r.cases.filter((c) => c.missed.length || c.false_positives.length);
        if (off.length) {
          console.log(`  ${off.length} case(s) to review (curate the case, or tune the selector):`);
          for (const c of off.slice(0, 12)) {
            const parts = [c.missed.length ? `missed ${c.missed.join(", ")}` : "", c.false_positives.length ? `unexpected ${c.false_positives.join(", ")}` : ""].filter(Boolean);
            console.log(`    · ${c.name} — ${parts.join("; ")}`);
          }
          if (off.length > 12) console.log(`    … +${off.length - 12} more`);
        } else {
          console.log(`  ✓ every case delivered exactly its eligible records.`);
        }
        store.close();
        return;
      }

      // ── Guard eval: did the gate BLOCK the bad changes and PASS the good ones? Runs each
      //    case through the SAME buildCheckReport → verdict path the live guards use. ──
      if (opts.guards) {
        if (!opts.generate && !opts.file) { store.close(); return fail("guard eval needs --file <golden.json> or --generate"); }
        let gcases;
        try {
          gcases = opts.generate ? generateGuardCases(store) : loadGuardCases(readFileSync(opts.file!, "utf8"));
        } catch (e) {
          store.close();
          return fail(`guard eval: ${(e as Error).message}`);
        }
        if (!gcases.length) { store.close(); return fail("no guard cases — `--generate` needs vouched blocking constraints in the graph, or pass --file"); }
        if (opts.generate && opts.file) writeFileAtomic(opts.file, JSON.stringify(gcases, null, 2) + "\n");
        const r = evalGuards(store, gcases);
        const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(0)}%` : "—");
        console.log(`Guard eval over ${r.total} case(s) — does the gate catch bad changes and stay quiet on good ones?\n`);
        console.log(`  CAUGHT          ${r.surfaced}/${r.shouldSurface} changes to guarded code surfaced   (${pct(r.surfaced, r.shouldSurface)})  — nothing slips silently through`);
        console.log(`     └ of those   ${r.hardBlocked} hard-block the merge, ${r.surfaced - r.hardBlocked} warn   — stale/low-confidence rules warn; re-verify to harden`);
        console.log(`  FALSE-POSITIVE  ${r.falsePositives}/${r.shouldPass} unrelated changes flagged           (${pct(r.falsePositives, r.shouldPass)} — lower is safer to enable)`);
        console.log(`  ACCURACY        ${(r.accuracy * 100).toFixed(0)}% exact verdict match\n`);
        const wrong = r.perCase.filter((p) => !p.ok);
        if (wrong.length) {
          console.log(`  ${wrong.length} mismatch(es) to review (relabel a generated case, or fix a guard):`);
          for (const w of wrong.slice(0, 12)) console.log(`    · ${w.name} — expected ${w.expect}, got ${w.got}`);
        } else {
          console.log(`  ✓ every case matched its expected verdict.`);
        }
        store.close();
        return;
      }

      // ── Retrieval eval (default) ──
      if (!opts.file) { store.close(); return fail("retrieval eval needs --file <golden.json> (or use --guards)"); }
      let cases;
      try {
        cases = loadGoldenSet(readFileSync(opts.file!, "utf8"));
      } catch (e) {
        store.close();
        return fail(`could not load golden set: ${(e as Error).message}`);
      }
      if (!cases.length) { store.close(); return fail("golden set is empty"); }
      const k = Math.max(1, parseInt(opts.k, 10) || 10);
      // Default is deterministic (FTS + graph, no model). --semantic only adds the
      // semantic leg when embeddings actually exist; otherwise it's still FTS + graph.
      const embedder = opts.semantic ? await selectEmbedder() : undefined;
      const evalOpts = { k, embedder, kind: opts.kind };
      const off = await evaluateRetrieval(store, cases, { ...evalOpts, graphWeight: 0 });
      const traversal = await evaluateTraversalLift(store, cases, evalOpts);
      const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
      const dpt = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}pt`;
      const dnum = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(3)}`;
      console.log(`Eval over ${cases.length} case(s), k=${k}${opts.semantic ? " (semantic + graph + FTS)" : " (FTS + graph)"}\n`);
      console.log(`                Recall@${k}    MRR      hit-rate`);
      console.log(`  graph OFF     ${pct(off.recallAtK).padStart(7)}    ${off.mrr.toFixed(3)}    ${pct(off.hitRate)}`);
      console.log(`  graph 1-HOP   ${pct(traversal.oneHop.recallAtK).padStart(7)}    ${traversal.oneHop.mrr.toFixed(3)}    ${pct(traversal.oneHop.hitRate)}`);
      console.log(`  graph BOUNDED ${pct(traversal.bounded.recallAtK).padStart(7)}    ${traversal.bounded.mrr.toFixed(3)}    ${pct(traversal.bounded.hitRate)}`);
      console.log(`  graph LIFT    ${dpt(traversal.bounded.recallAtK - off.recallAtK).padStart(7)}    ${dnum(traversal.bounded.mrr - off.mrr)}`);
      console.log(`  depth LIFT    ${dpt(traversal.recallDelta).padStart(7)}    ${dnum(traversal.mrrDelta)}`);
      const misses = traversal.bounded.perCase.filter((c) => c.found === 0);
      if (misses.length) {
        console.log(`\n  ${misses.length} case(s) with no expected hit — curate or tune:`);
        for (const m of misses.slice(0, 10)) console.log(`    · "${m.query}"`);
      }
      store.close();
    });
}
