// Setting a project up and filling its memory: init, uninstall, index, backfill, fold-held.
import type { Command } from "commander";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import { HOOK_LAUNCHER_FILE, hunchPaths, type HunchPaths, findRoot } from "../core/paths.js";
import { writeFileAtomic } from "../core/io.js";
import { carriedByPlugin } from "../core/version.js";
import { lookAgain } from "../integrations/cloneHooks.js";
import { hasMemory, many } from "./homeCommand.js";
import { gitIgnored, inspectIntegrations, formatIntegrationHealth, newerHere, newerLine } from "../integrations/health.js";
import { HunchStore } from "../store/hunchStore.js";
import { describeUnreadLanguages, indexRepo, LanguageUnreadableError, mergeScannedEdges } from "../extractors/indexer.js";
import { syncCommit } from "../synthesis/synthesize.js";
import { selectProvider } from "../synthesis/provider.js";
import { isGitRepo, logSince, revExists, isLinkedWorktree } from "../extractors/git.js";
import { unconnectedTeam } from "../integrations/team.js";
import { installPostCommitHook, installPreCommitHook, installPostMergeHook, installPostCheckoutHook, hookReport, preCommitFoldMissing, machineHooksLine, strictGuardSoftened, formatHookInstall, sharedHooksNote, type HookInstall } from "../integrations/hooks.js";
import { ensureSharedOverlayPointer } from "../integrations/worktree.js";
import { GRAPH_KEPT_LOCAL, keepNewGraphLocal, localIndexBlocker, makeIndexLocal, useNextCommit } from "../integrations/gitFootprint.js";
import { graphRetryHeld, noteGraphFailure } from "../core/graphStatus.js";
import { defaultBranchCommitsAllowed, recordHeldCaptures, stowWaiting } from "../integrations/sync.js";
import { installMergeDriver } from "../integrations/mergeDriver.js";
import { ensureGitignore, upgradeManagedGitignore, describeGitignoreUpgrade, memoryIgnoreRule, describeMemoryIgnoreRule } from "../integrations/gitignore.js";
import { keepOutOfNpm, npmMemoryLine } from "../integrations/npmPackage.js";
import { learnStatedReasons } from "../integrations/statedReasons.js";
import { bringRuleFiles } from "../integrations/historyNews.js";
import { applyUninstall, formatUninstallPlan, isOptedOut, OPT_OUT_FILE, planUninstall, uninstallObstacle, uninstallSummary } from "../integrations/uninstall.js";
import { updateClaudeMd, HUNCH_START } from "../integrations/claudemd.js";
import { writeMcpJson, writeSlashCommands, installClaudeHooks } from "../integrations/scaffold.js";
import { wantsServerHooks } from "../integrations/serverHooks.js";
import { claudeAgentHookCommand } from "../integrations/hookLauncher.js";
import { scaffoldProviders, detectAssistants, hasClaudeCode, PROVIDER_ASSISTANTS, refreshExistingGrounding, writeKeepingCounts } from "../integrations/providers.js";
import { autoCommitUnset, readAutoCommitPolicy, writeConfig, parseConfigText, FIRMNESS_LEVELS, isFirmness, type Firmness, memoryPolicyProblem } from "../core/config.js";
import { reportActivity } from "../core/taskReport.js";
import { listUnread, unreadLanguages } from "../extractors/unread.js";
import { readManifest } from "../core/migrate.js";
import { resolveInvocation, maybeWarnOllamaContext } from "./invocation.js";
import { openTeamStore } from "./teamStore.js";
import {
  storeFor, publicFlushCommitsGrounding, pumpMemoryHome, pumpMemoryHomes, parseSamples, foldHeld,
  readOverlaySetupLocal, rel, NO_OVERLAY_POLICY_LINE, unreadablePolicyLine, samePathLoose,
  reportClaudeConfigHeal, fail,
} from "./commandShared.js";

// ---- init -----------------------------------------------------------------
/** Whether a person ran init in this repository before, with any release: one of these is
 *  left even where a team keeps the others out of git. */
function initRanHere(root: string): boolean {
  const says = (file: string, text: string): boolean => { try { return readFileSync(join(root, file), "utf8").includes(text); } catch { return false; } };
  return says("CLAUDE.md", HUNCH_START) || says("AGENTS.md", HUNCH_START) || says(".mcp.json", '"hunch"') || says(".gitattributes", "merge=hunch");
}

/** Whether this repository commits a memory already, made by another command or a teammate. */
function memoryInGit(root: string): boolean {
  try { return execFileSync("git", ["ls-files", "--", ".hunch"], { cwd: root, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim() !== ""; } catch { return false; }
}

/** What happens to captured memory in Git, as this repository is set right now. */
function commitHabit(hunchDir: string, autoCommit: boolean, overlay: boolean, awaited = false): string {
  if (!autoCommit) return "auto-commit off, you commit memory yourself";
  if (overlay) return "memory is committed and pushed in its own repository";
  switch (readAutoCommitPolicy(hunchDir).kind) {
    case "next-commit": return awaited ? "Hunch makes no commits of its own; memory waits in .hunch/ until you add the pre-commit lines below" : "Hunch makes no commits of its own, memory rides your next commit";
    case "milestones": return "one memory commit per finished operation";
    case "off": case "invalid": return "auto-commit off, you commit memory yourself";
    case "branches": return "auto-commit on for the branches in .hunch/config.json";
    default: return "auto-commit on, except on the default branch";
  }
}

/** The memory folder and nothing else: hooks and tools come from the plugin. */
function memoryOnly(root: string): void {
  if (!isGitRepo(root)) return fail("Hunch keeps its memory in a git project, and this folder is not one.");
  if (memoryPolicyProblem(hunchPaths(root))) return fail(unreadablePolicyLine(memoryPolicyProblem(hunchPaths(root))!));
  takeBackNo(root);
  if (hasMemory(root)) { console.log(`${basename(root)} has Hunch memory already.`); return; }
  const { store } = storeFor();
  try {
    store.json.ensureDirs();
    ensureGitignore(root);
    makeIndexLocal(root);
    // The assistant's own commits carry the records here, and the pre-commit hook once it is added.
    writeConfig(hunchPaths(root), { auto_commit: "next-commit" });
  } finally { store.close(); }
  console.log(`✓ Hunch remembers in ${basename(root)} from now on. New: .hunch/ and its lines in .gitignore.`);
  const ignored = store.privateDir ? null : memoryIgnoreRule(root);
  if (ignored) console.log(`⚠ ${describeMemoryIgnoreRule(ignored)}`);
}

/** Removes the answer that kept Hunch out of this project; true if there was one. */
function takeBackNo(root: string): boolean {
  if (!isOptedOut(root)) return false;
  rmSync(join(root, OPT_OUT_FILE));
  return true;
}

// ---- backfill -------------------------------------------------------------
/** Run an async fn over items with at most `limit` in flight. A fixed pool of
 *  workers pulls from a shared cursor — no per-batch barrier, so a slow item
 *  never stalls the others. Used by backfill to overlap per-commit LLM spawns. */
async function mapPool<T>(items: T[], limit: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

/** After an index run: the source files it could not read. */
function sayUnread(root: string, say: (line: string) => void): void {
  const unread = unreadLanguages(root);
  if (unread.length) say(`  not indexed, no parser yet: ${listUnread(unread)}. Decisions, rules and checks work for them; structure and dependents don't.`);
}

/** Whether writeConfig will refuse `.hunch/config.json` (unreadable, unparseable, not an object). */
function configAbortsInit(paths: HunchPaths): boolean {
  try {
    const parsed = parseConfigText(readFileSync(paths.config, "utf8"));
    return !parsed || typeof parsed !== "object" || Array.isArray(parsed);
  } catch {
    return true;
  }
}

export function registerSetupCommands(program: Command): void {
  program
    .command("init")
    .description("Set Hunch up in this project. Safe to run again.")
    .option("--no-index", "skip the initial repo index")
    .option("--no-enforce", "do not install the advisory pre-commit constraint guard")
    .option("--enforce-strict", "make the pre-commit guard FAIL the commit on a direct, high-confidence, non-stale blocking invariant (kept on later runs)")
    .option("--no-enforce-strict", "make a strict pre-commit guard advisory again")
    .option("--no-providers", "skip scaffolding non-Claude assistant configs (Cursor / VS Code / Windsurf / Antigravity / Codex / AGENTS.md)")
    .option("--no-agent-hooks", "skip installing all assistant lifecycle hooks (MCP + grounding are still configured)")
    .option("--firmness <level>", "agent-hook firmness: off | advisory | firm | strict")
    .option("--private-sync", "post-commit synthesis writes captured decisions into the overlay repo (HUNCH_PRIVATE_DIR), never the public store")
    .option("--shared-sync", "alias of --private-sync (for teams using one shared overlay repo for any code repo)")
    .option("--auto-commit", "let captures be committed again after --no-auto-commit")
    .option("--no-auto-commit", "never commit captures, here or in the overlay repo (kept on later runs). By default an overlay repo is committed and pushed, and in a new repository memory rides your own next commit (see hunch quiet)")
    .option("--memory-only", "only the memory folder: for a project that gets Hunch from the plugin for a Claude account")
    .option("--all-assistants", "configure every supported assistant, not only those found on this machine or in this repository")
    .option("--details", "print every setup step and the per-assistant integration status")
    .action((opts: { index: boolean; enforce: boolean; enforceStrict?: boolean; providers: boolean; agentHooks: boolean; firmness?: string; privateSync?: boolean; sharedSync?: boolean; memoryOnly?: boolean; autoCommit?: boolean; allAssistants?: boolean; details?: boolean }) => {
      // The settings an assistant keeps for every project live here: they would get this project's hooks.
      if (samePathLoose(findRoot(), homedir()) && !isGitRepo(findRoot())) return fail(samePathLoose(process.cwd(), homedir())
        ? "this is your home folder, not a project, so nothing was set up. Go into your project and run hunch init there."
        : "Hunch is set up in your home folder, and this folder counts as part of it, so nothing was changed. Run git init here first, then hunch init.");
      if (opts.memoryOnly) return memoryOnly(findRoot());
      // Validate --firmness up front, before any side effects (indexing, git hooks,
      // .mcp.json) or opening the store — a bad value must not leave a half-init.
      if (opts.firmness !== undefined && !isFirmness(opts.firmness)) {
        return fail(`--firmness must be one of: ${FIRMNESS_LEVELS.join(", ")}`);
      }
      const root = findRoot();
      const newer = newerHere(root);
      if (newer) return fail(newerLine(newer));
      const paths = hunchPaths(root);
      // Every later step needs this file, so an unreadable one stops init before the first.
      const unreadable = existsSync(paths.config) && configAbortsInit(paths);
      if (unreadable) {
        console.log(unreadablePolicyLine(memoryPolicyProblem(paths) ?? ".hunch/config.json is not a JSON object"));
        return fail(`nothing was set up or changed: ${paths.config} can't be read. Fix or remove it, then re-run \`hunch init\`.`);
      }
      const cameBack = takeBackNo(root);
      // A repository Hunch has never touched starts out of the way: no commits of its own, no
      // derived graph in git. An existing one keeps its graph (`hunch quiet --apply`), and its way of
      // committing once somebody chose one (below). A store some
      // other command made, or an init that was interrupted, is not one.
      const firstInit = isGitRepo(root) && !initRanHere(root) && !memoryInGit(root);
      const usesClaude = hasClaudeCode(root); // before init writes .claude/ itself
      // Team auto-discovery FIRST: a committed .hunch/team.json advertises the shared
      // store — a fresh clone wires itself to it before anything reads memory, so every
      // teammate/agent resolves the same single source of truth with zero manual setup.
      // Trusting that store is the person's step, so without it only this clone's own part is set up.
      // Where this machine already resolves a store for it, openTeamStore decides, and refuses.
      let untrusted = unconnectedTeam(root);
      const own = untrusted ? new HunchStore(paths) : null;
      if (own?.privateDir) { own.close(); untrusted = null; }
      const { store, teamWired } = own && untrusted ? { store: own, teamWired: null } : openTeamStore(root);
      const inv = resolveInvocation();
      // Step lines are collected: the default output is a short summary with one next
      // step; `--details` prints every step as written. Warnings always print.
      const lines: Array<{ text: string; warn: boolean }> = [];
      const say = (text: string) => { lines.push({ text, warn: text.includes("⚠") }); };
      // A hook warning is followed by the snippet to add by hand: keep the group together.
      const sayHook = (group: string[], installed: string) => {
        const warn = group.some((l) => l.includes("⚠"));
        for (const text of group) lines.push({ text, warn });
        if (!warn) summary.hooks.push(installed);
      };
      const summary = { index: "", commits: "", hooks: [] as string[], assistants: ["Claude Code"] as string[], skipped: [] as string[] };
      say(`🧠 Initializing Hunch at ${root}`);
      if (cameBack) say(`  ✓ removed ${OPT_OUT_FILE}: Hunch is back in this project`);

      store.json.ensureDirs(); // stamps the manifest at the current version when fresh
      say(`  ✓ .hunch/ scaffolded (schema v${readManifest(paths).schema_version})`);
      if (teamWired) say(`  ✓ connected to the team's shared memory store (from .hunch/team.json) → ${teamWired}`);

      // Exclude the derived SQLite index BEFORE it's written, so the working tree
      // never goes dirty on the MCP server's index writes (which blocks branch
      // switches). The .hunch/*.json graph stays tracked.
      const gi = ensureGitignore(root);
      if (gi.action !== "unchanged") say(`  ✓ .gitignore ${gi.action} (Hunch runtime index excluded)`);
      if (firstInit && !localIndexBlocker(store)) {
        makeIndexLocal(root);
        say("  ✓ derived code graph kept out of git (every clone rebuilds it)");
      } else if (!firstInit && keepNewGraphLocal(store, root)) say(`  ✓ ${GRAPH_KEPT_LOCAL}`);
      // A repo migrated to a private overlay by an older release: bring its private-only
      // block up to date (and stop publishing newly ignored memory dirs).
      for (const line of describeGitignoreUpgrade(upgradeManagedGitignore(root))) lines.push({ text: `  ✓ ${line}`, warn: line.includes("git index") });
      if (keepOutOfNpm(root)) say("  ✓ .npmignore: Hunch's memory stays out of the npm package");
      const npmLine = npmMemoryLine(root);
      if (npmLine) lines.push({ text: `  ⚠ ${npmLine}.`, warn: true });
      if (!store.privateDir) {
        const ignored = memoryIgnoreRule(root);
        if (ignored) say(`  ⚠ ${describeMemoryIgnoreRule(ignored)}`);
        // The same refusal doctor reports, so a fresh clone does not read init's success as "ready".
        // It joins the summary's warnings, above "Next:".
        const policyProblem = memoryPolicyProblem(paths);
        if (policyProblem) lines.push({ text: unreadablePolicyLine(policyProblem), warn: true });
        else if (untrusted) lines.push({ text: `  ⚠ this project's shared memory (${untrusted.shared_repo}) isn't connected on this machine, so none of it is shown and nothing can be saved. If this is your team's: hunch shared --trust`, warn: true });
        else if (store.memoryPolicy.home === "overlay") lines.push({ text: NO_OVERLAY_POLICY_LINE, warn: true });
      }

      // A fresh clone resolved its overlay from this machine's profile: persist it in the
      // checkout (local.json + the common-dir registration + overlay-routed hooks) so every
      // later open, hook, and worktree resolves it the ordinary way. Idempotent: the next
      // init sees the local config, not the profile.
      let restoredOverlay = false;
      if (store.overlaySource === "machine-profile" && store.privateDir) {
        const localFile = join(paths.hunch, "local.json");
        let existingLocal: Record<string, unknown> | null;
        try { existingLocal = readOverlaySetupLocal(localFile); } catch { existingLocal = null; }
        if (existingLocal === null) {
          say(`  ⚠ refusing to rewrite ${localFile} to restore the overlay from this machine's profile: it is not a JSON object. Fix or remove it, then re-run \`hunch init\`.`);
        } else {
          const overlayMode = store.mode === "shared" ? "shared" : "private";
          writeFileAtomic(localFile, JSON.stringify({ ...existingLocal, privateDir: store.privateDir, autoCommit: store.autoCommit, mode: overlayMode }, null, 2) + "\n");
          ensureSharedOverlayPointer(root, store.privateDir, store.autoCommit, overlayMode, true);
          restoredOverlay = true;
          console.log(`memory: restored overlay ${store.privateDir} (${overlayMode}) from this machine's profile`);
        }
      }

      if (opts.index !== false) {
        if (carriedByPlugin()) {
          // It has no parsers: the project's own Hunch builds the graph, with the next commit at the latest.
          store.reindex();
          say("  ✓ code graph: built with your next commit");
        } else if (isGitRepo(root) && revExists("HEAD", root)) {
          // Without a graph the rest of Hunch still works, so a project that cannot be indexed
          // gets its hooks and assistants all the same.
          let res: ReturnType<typeof indexRepo> | null = null;
          try {
            res = indexRepo(store, root, { source: { kind: "commit", ref: "HEAD" } });
          } catch (error) {
            if (!(error instanceof LanguageUnreadableError) && !graphRetryHeld(root)) noteGraphFailure(root, (error as Error).message);
            lines.push({ text: `  ⚠ no code graph: ${(error as Error).message.replace(/^the project was not indexed: /, "").replace(/\.$/, "")}. Try again later with \`hunch index\`.`, warn: true });
          }
          store.reindex();
          if (res) {
            say(`  ✓ indexed committed HEAD (${res.files} files) → ${res.symbols} symbols, ${res.edges} edges, ${res.components} components`);
            summary.index = `indexed committed HEAD (${many(res.files, "file")}, ${many(res.symbols, "symbol")})`;
            for (const item of res.coverage) {
              const reasons = Object.entries(item.reasons).map(([reason, count]) => `${reason}:${count}`).join(", ");
              say(`    coverage ${item.language}: ${item.eligible} eligible · ${item.parsed} parsed · ${item.skipped} skipped${reasons ? ` (${reasons})` : ""}`);
            }
            if (res.skipped) say(`  ⚠ ${res.skipped} file(s) could not be parsed (skipped)`);
            for (const line of describeUnreadLanguages(res)) lines.push({ text: `  ⚠ ${line}`, warn: true });
          }
          sayUnread(root, say);
        } else {
          // A checkout-derived graph can be swept into a later memory commit by
          // any mutator. With no commit identity there is no safe public source,
          // so leave no source-derived records behind for a future pump.
          store.json.replaceAll("symbols", []);
          store.json.replaceAll("edges", mergeScannedEdges(store.json.loadAll("edges"), []));
          store.json.replaceAll("components", []);
          store.reindex();
          say("  ⚠ skipped code graph: no committed HEAD — your first commit builds it");
        }
      }

      // --no-auto-commit persists the opt-out in the gitignored local.json (merge — never clobber
      // an existing overlay pointer); --auto-commit takes it back. Neither: the choice made before.
      const autoCommit = opts.autoCommit ?? store.autoCommit;
      if (opts.autoCommit === false || (opts.autoCommit && !store.autoCommit)) {
        const localFile = join(paths.hunch, "local.json");
        let existing: Record<string, unknown> | null = {};
        if (existsSync(localFile)) {
          // Same contract as every other writer of this file (issue #40): an
          // unparseable or non-object local.json may hold the private-overlay
          // pointer — rewriting it from a swallowed parse failure silently
          // re-routes private captures into the committed public store.
          try {
            const parsed: unknown = JSON.parse(readFileSync(localFile, "utf8"));
            existing = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
          } catch {
            existing = null;
          }
        }
        if (existing === null) {
          say(`  ⚠ refusing to rewrite ${localFile}: it is not a JSON object and may hold your private-overlay pointer. Fix or remove it, then re-run \`hunch init ${opts.autoCommit ? "--auto-commit" : "--no-auto-commit"}\`.`);
        } else {
          writeFileAtomic(localFile, JSON.stringify({ ...existing, autoCommit }, null, 2) + "\n");
          say(`  ✓ local auto-commit preference ${autoCommit ? "ON" : "OFF (an explicit hook --commit flag still takes precedence)"}`);
        }
      }

      // Collected so the linked-worktree note below can say what actually happened
      // to the SHARED hooks dir (issue #316) rather than assuming.
      const installs: HookInstall[] = [];
      let hookCommit = autoCommit;
      if (isGitRepo(root)) {
        // An overlay this checkout resolves keeps the overlay-routed hook its setup (or the
        // profile restore above) installed: a bare re-run must not downgrade it to public.
        const existingPostCommit = hookReport(root).postCommit;
        const overlayHook = restoredOverlay
          || (!!store.privateDir && existingPostCommit.state === "installed" && !!existingPostCommit.flags?.includes("--private"));
        const syncToOverlay = !!(opts.privateSync || opts.sharedSync) || overlayHook;
        // A default is not an explicit request to change the repo-wide hook.
        // Linked init keeps an installed shared block's existing commit choice.
        if (hookCommit && opts.autoCommit === undefined && isLinkedWorktree(root)) {
          const existingHook = hookReport(root).postCommit;
          if (existingHook.state === "installed") hookCommit = existingHook.flags?.includes("--commit") ?? false;
        }
        // An overlay hook is the one its setup command installs: only a private-mode
        // overlay is local-only (shared overlays follow the team's synthesis policy).
        const localOnly = overlayHook ? store.mode !== "shared" : syncToOverlay;
        const h = installPostCommitHook(root, inv.shell, { private: syncToOverlay, commit: hookCommit, localOnly });
        installs.push(h);
        sayHook(formatHookInstall(root, "post-commit hook", h, ` (learning loop)${syncToOverlay ? " — syncs to the shared overlay" : ""}`), "post-commit");
        if (opts.autoCommit === false && hookReport(root).postCommit.flags?.includes("--commit")) {
          say("  ⚠ the shared post-commit hook still auto-commits. To change it, re-run `hunch init --no-auto-commit` using a global install or the main checkout's Hunch.");
        }
        const pm = installPostMergeHook(root, inv.shell);
        installs.push(pm);
        sayHook(formatHookInstall(root, "post-merge hook", pm, " (squash-merge provenance repair + re-syncs grounding docs after a merge that brought memory in)"), "post-merge");
        const pc = installPostCheckoutHook(root, inv.shell);
        installs.push(pc);
        sayHook(formatHookInstall(root, "post-checkout hook", pc, " (workspace ledger: records this machine's branches + worktrees on checkout)"), "post-checkout");
        const m = installMergeDriver(root, inv.shell);
        say(`  ✓ team merge driver ${m.action}`);
        if (carriedByPlugin()) lookAgain(root);
        // Auto-install the pre-commit guard by default (advisory: flags invariants
        // touched directly OR via blast radius, never blocks). Opt out with
        // --no-enforce; --enforce-strict makes a broken blocking invariant fail the commit.
        let awaited = false; // the person has to add the pre-commit lines by hand
        if (opts.enforce !== false || opts.enforceStrict) {
          // A guard someone softened by hand (`--strict || true`) reminds, so it stays advisory.
          const guard = hookReport(root).preCommit;
          const strict = opts.enforceStrict ?? (!!guard.flags?.includes("--strict") && !strictGuardSoftened(guard.path));
          const p = installPreCommitHook(root, inv.shell, strict);
          installs.push(p);
          awaited = !!p.snippet && preCommitFoldMissing(root);
          sayHook(formatHookInstall(root, "pre-commit constraint guard", p, ` (${strict ? "strict — fails only on a change that breaks a high-confidence blocking invariant" : "advisory — flags invariants in scope or blast radius"})`), `pre-commit guard (${strict ? "strict" : "advisory"})`);
        }
        const overlay = syncToOverlay || store.unified;
        // Memory that is already in git, with nobody having chosen how it is committed: a commit of
        // Hunch's own after each code commit is one no review covered, and a push gate refuses it.
        // This machine's opt-in to commits on the default branch is a choice too.
        const ownCommits = !firstInit && hookCommit && opts.autoCommit !== true && !overlay && memoryInGit(root) && !defaultBranchCommitsAllowed(paths.hunch);
        const moved = (firstInit || ownCommits) && autoCommitUnset(paths) && useNextCommit(root, firstInit && awaited) && ownCommits; // its commits go on until the pre-commit lines are there
        if (moved) recordHeldCaptures(paths.hunch); // what is waiting already goes along too
        summary.commits = commitHabit(paths.hunch, hookCommit, overlay, awaited);
        say(`  ✓ ${summary.commits}`);
        if (moved) console.log("  ↳ changed: Hunch made a commit of its own after yours until now. Commit .hunch/config.json so the whole team has this; `\"auto_commit\": true` there brings the separate commits back.");
        for (const line of machineHooksLine(root)) say(line);
      } else {
        say("  ⚠ not a git repo — skipped hooks, so nothing is learned from commits: run `git init`, then `hunch sync`");
      }

      // .mcp.json is the CANONICAL registration: Claude Code resolves it by file path,
      // so it's immune to the Windows ~/.claude.json drive-letter case-split that a
      // global `claude mcp add` is prone to (see `hunch doctor`). An unparseable
      // existing file is refused (con_8460b6770f) — warn and continue, never clobber.
      // What a file that can't be edited kept from being set up; everything else still is.
      const unfinished: string[] = [];
      try {
        const mcp = writeMcpJson(root, inv.mcp);
        say(`  ✓ wrote ${rel(root, mcp)} (registers the Hunch MCP server — canonical, path-keyed; prefer over a global \`claude mcp add\`)`);
      } catch (e) {
        unfinished.push(`.mcp.json: ${(e as Error).message}`);
      }
      const cmds = writeSlashCommands(root);
      say(`  ✓ wrote ${cmds.written.length} slash commands (/hunch-why, /hunch-fix, /hunch-fragile, /capture, /heal, /audit)`);
      for (const s of cmds.skipped) {
        say(`  ⚠ kept your existing ${rel(root, s)} (no hunch:generated marker — delete the file and re-run init to adopt Hunch's version)`);
      }
      const cmd = writeKeepingCounts(root, "CLAUDE.md", store, (o) => updateClaudeMd(root, store, o));
      say(`  ✓ updated ${rel(root, cmd)} with ambient Hunch context`);
      bringRuleFiles(root, store);

      // Firmness: stamp .hunch/config.json (default advisory) so `hunch hook` reads a
      // level even before the user runs `hunch firmness` (--firmness validated above).
      const firmness = writeConfig(paths, opts.firmness ? { firmness: opts.firmness as Firmness } : {}).firmness;

      // Claude's native hooks run alongside provider-specific hooks below. Every
      // adapter reads firmness at run time, so changing it needs no config rewrite.
      if (opts.agentHooks !== false) {
        // A published install writes the self-contained bootstrap hook (hookLauncher.ts): the
        // committed .claude/hunch-hook-launch.cjs when present and ours, else the same pinned npx.
        // Its lines (commit the launcher, or why it was kept) show in the default summary too; the first
        // setup says to commit all of it.
        const hookCmd = claudeAgentHookCommand(root, inv, (text) => lines.push({ text, warn: !firstInit || text.includes("⚠") }), gitIgnored(root, [HOOK_LAUNCHER_FILE]).length > 0);
        try {
          const a = installClaudeHooks(root, hookCmd, wantsServerHooks(root));
          say(`  ✓ Claude Code agent hooks ${a.action} (firmness: ${firmness} — change with \`hunch firmness <level>\`)`);
        } catch (e) {
          unfinished.push(`Claude Code hooks: ${(e as Error).message}`);
        }
        if (!unfinished.length && gitIgnored(root, [".claude/settings.json"]).length) lines.push({ text: "  ⚠ git ignores .claude/settings.json, so these hooks stay on this checkout: run `hunch init` once in every clone and worktree, or let git track that file", warn: true });
      }

      // Multi-assistant compatibility: MCP + grounding + lifecycle adapters share
      // the same .hunch/ graph across Cursor / VS Code / Windsurf / Antigravity.
      if (opts.providers !== false) {
        const detected = detectAssistants(root);
        // With no assistant found at all, every one is configured: nothing says which to leave out.
        const only = opts.allAssistants || (detected.size === 0 && !usesClaude) ? undefined : detected;
        const ps = scaffoldProviders(root, inv.mcp, store, { agentHooks: opts.agentHooks !== false, only });
        const ok = ps.filter((p) => !p.error);
        summary.assistants.push(...ok.map((p) => p.assistant === "Any (AGENTS.md)" ? "any tool that reads AGENTS.md" : p.assistant));
        if (only) summary.skipped = PROVIDER_ASSISTANTS.filter((a) => !only.has(a));
        if (summary.skipped.length) say(`  ✓ not configured (not found on this machine or in this repository): ${summary.skipped.join(", ")} — add them with \`hunch init --all-assistants\``);
        const total = ok.reduce((a, p) => a + p.files.length, 0);
        say(`  ✓ wrote ${total} multi-assistant config file(s) → ${ok.map((p) => p.assistant).join(", ")}`);
        for (const p of ps) if (p.error) unfinished.push(`${p.assistant}: ${p.error}`);
      }

      // Windows self-heal: if an earlier global `claude mcp add` left a drive-letter
      // case-split in ~/.claude.json, merge it so hunch resolves under either casing.
      // No-op (silent) off Windows; the no-op line belongs to --details (#493).
      reportClaudeConfigHeal(say);

      // Worktree-seamless: register any configured overlay at the git common dir so EVERY
      // worktree of this repo auto-discovers it (also backfills pre-0.32 single-worktree setups),
      // and note when we're initializing inside a linked worktree (memory is shared, not separate).
      if (ensureSharedOverlayPointer(root, store.privateDir, store.privateAutoCommit, store.mode === "shared" ? "shared" : "private", true)) {
        say(`  ✓ private overlay registered at the git common dir — shared by every worktree of this repo`);
      }
      for (const line of sharedHooksNote(root, installs)) say(line);

      const draftable = isGitRepo(root) && revExists("HEAD", root) && !store.allRecs("decisions").length && !store.allRecs("constraints").length;
      store.close();
      if (unfinished.length) {
        summary.assistants = summary.assistants.filter((a) => !unfinished.some((u) => u.startsWith(a)));
        lines.push(...["  ⚠ not set up, because a file can't be edited as it is (everything else is done):", ...unfinished.map((u) => `    ${u}`)].map((text) => ({ text, warn: true })));
        if (unfinished.some((u) => u.startsWith("Claude Code"))) process.exitCode = 1;
      }
      if (opts.details) {
        for (const l of lines) console.log(l.text);
        console.log("\n" + formatIntegrationHealth(inspectIntegrations(root)));
        console.log("\nTask reporting is configured through Hunch's agent instructions; actual agent activity has not been verified by setup. Reconnect the agent, then work normally. Completed task reports are available with `hunch report`.");
        console.log(reportActivity(root));
        console.log("Cold start? Seed from history:  hunch backfill --since 90d");
        console.log("\n⭐ If Hunch earns its keep, a star helps others find it → https://github.com/davesheffer/hunch");
        return;
      }
      console.log(`🧠 Hunch is ${unfinished.length ? "partly " : ""}set up in ${root}`);
      if (!untrusted) console.log(`  ✓ memory: .hunch/${teamWired ? ` (connected to your team's shared store)` : ""}`);
      if (summary.index) console.log(`  ✓ code index: ${summary.index}`);
      if (summary.hooks.length) console.log(`  ✓ git hooks: ${summary.hooks.join(", ")} (${summary.commits})`);
      else if (summary.commits) console.log(`  ✓ commits: ${summary.commits}`);
      if (cameBack) console.log(`  ✓ back in this project: ${OPT_OUT_FILE} is gone; commit that too`);
      console.log(`  ✓ assistants: ${summary.assistants.join(", ")}`);
      if (summary.skipped.length) console.log(`    not found here, so not configured: ${summary.skipped.join(", ")} (add with --all-assistants)`);
      for (const l of lines) if (l.warn) console.log(l.text);
      if (!untrusted) console.log(`\nNext: reload your assistant${firstInit ? ", and commit the new files: teammates and other copies of this project get Hunch from them." : ", then ask it why a file you're about to change is built that way."}`);
      if (!untrusted && draftable) console.log("No memory yet? Draft it from this repository's history: hunch backfill --since 90d");
      console.log("More: hunch init --details (everything that was written) · hunch doctor (check the setup)");
    });

  // ---- uninstall ------------------------------------------------------------
  program
    .command("uninstall")
    .description("Remove what Hunch installed in this project. Your memory in `.hunch/` stays unless you ask otherwise.")
    .option("--dry-run", "print what would change and write nothing")
    .option("--purge", "also delete .hunch/ (the engineering memory), the derived cache, Hunch's .gitignore blocks and this clone's pointer in the git dir")
    .option("--details", "list every file that was changed or left alone")
    .action((opts: { dryRun?: boolean; purge?: boolean; details?: boolean }) => {
      const root = findRoot();
      const plan = planUninstall(root, { purge: !!opts.purge });
      if (plan.refused.length) {
        console.error(`Hunch uninstall at ${root}: nothing was changed — fix the file(s) below, then re-run.`);
        for (const line of formatUninstallPlan(plan, !!opts.dryRun)) console.error(line);
        process.exitCode = 1;
        return;
      }
      const { applied, failed } = opts.dryRun ? { applied: plan.steps, failed: [] } : applyUninstall(plan);
      // The header follows what actually ran: a failed opt-out marker stops
      // everything, and saying "uninstalled" then would be a lie.
      const header = opts.dryRun ? "Hunch uninstall (dry run — nothing written)"
        : !failed.length ? "Hunch uninstalled"
        : applied.some((s) => s.kind !== "keep") ? "Hunch partly uninstalled"
        : "Hunch uninstall: nothing was changed";
      console.log(`${header} at ${root}${opts.purge ? " (--purge)" : ""}`);
      if (!plan.steps.some((s) => s.kind !== "keep")) console.log("  nothing to remove — Hunch is not installed here");
      // What a dry run is asked for is the list, and so it is where not everything worked.
      const all = opts.details || opts.dryRun || failed.length > 0;
      for (const line of all ? formatUninstallPlan({ ...plan, steps: applied }, !!opts.dryRun) : uninstallSummary(plan, applied)) console.log(line);
      if (failed.length) {
        console.error(`
✗ ${uninstallObstacle(root, failed)}`);
        // Where one sentence says it all, the system's own words are only for --details.
        const plain = !opts.details && failed.every((f) => ["EROFS", "EACCES", "EPERM", "EBUSY"].includes(f.code ?? ""));
        if (!plain || !failed.every((f) => f.code === "EROFS")) for (const f of failed) console.error(`  ✗ ${f.path}${plain ? "" : `: ${f.error}`}`);
        process.exitCode = 1;
        return;
      }
      if (!opts.dryRun && plan.steps.some((s) => s.path === OPT_OUT_FILE)) {
        console.log(`\n${isGitRepo(root) ? `Commit this, ${OPT_OUT_FILE} included, so that Hunch stays out of every copy of the project. ` : ""}To use it again: hunch init`);
      }
    });

  // ---- index ----------------------------------------------------------------
  program
    .command("index")
    .description("Read the code again.")
    .option("--no-auto-commit", "refresh the graph without committing it (for validation and release gates)")
    .option("--public-only", "use only the records committed here, as CI without the shared memory does; commits nothing")
    .action((opts: { autoCommit: boolean; publicOnly?: boolean }) => {
      const { store, root } = storeFor();
      store.json.ensureDirs();
      // Keep the derived SQLite index out of git (idempotent). Adds a missing block but
      // never rewrites an existing one: `index` runs in CI/release gates on a clean
      // checkout. Older blocks are upgraded by `hunch update` / init / private setup.
      ensureGitignore(root, { upgradeExisting: false });
      // The post-merge hook used to be installed only by init / private / shared, so a
      // repo initialized before it existed never got it. `index` already self-heals the
      // gitignore and does the same for the hooks, so upgrading needs no re-init. The
      // heal is gated on post-commit already being present: `index` is not a setup
      // command (it runs in CI on arbitrary repos) and so it must
      // never be what FIRST hooks a repo that never ran init at all. A STALE
      // post-commit block counts too (issue #315): it proves init ran, so the
      // missing post-merge/post-checkout hooks are still this repo's to heal.
      if (isGitRepo(root) && ["installed", "stale"].includes(hookReport(root).postCommit.state)) {
        const inv = resolveInvocation().shell;
        installPostMergeHook(root, inv);
        installPostCheckoutHook(root, inv); // same upgrade path for the workspace-ledger hook
      }
      if (!opts.publicOnly && keepNewGraphLocal(store, root)) console.log(GRAPH_KEPT_LOCAL);
      const res = indexRepo(store, root, { requireClean: true });
      const { counts } = store.reindex();
      try { learnStatedReasons(root, store.recs("decisions")); } catch { /* those drafts stay visible */ }
      const shouldAutoCommit = opts.autoCommit !== false && !opts.publicOnly && store.autoCommit;
      // With auto-commit on, the central public flush must perform the refresh
      // while the docs are still Git-clean so it can stage them atomically with
      // the graph. Pre-refreshing would make the safety filter treat generated
      // docs as user-dirty and leave them stranded outside the memory commit.
      const healed = shouldAutoCommit && publicFlushCommitsGrounding(store, root) ? [] : refreshExistingGrounding(root, store, { asked: true });
      console.log(`Indexed ${res.files} files:`);
      console.log(`  ${counts.symbols} symbols, ${counts.edges} edges, ${counts.components} components`);
      for (const item of res.coverage) {
        const reasons = Object.entries(item.reasons).map(([reason, count]) => `${reason}:${count}`).join(", ");
        console.log(`  coverage ${item.language}: ${item.eligible} eligible · ${item.parsed} parsed · ${item.skipped} skipped${reasons ? ` (${reasons})` : ""}`);
      }
      if (healed.length) console.log(`  grounding refreshed: ${healed.join(", ")}`);
      if (res.skipped) console.log(`  ⚠ ${res.skipped} file(s) could not be parsed (skipped)`);
      sayUnread(root, console.log);
      for (const line of describeUnreadLanguages(res)) console.log(`  ⚠ ${line}`);
      if (shouldAutoCommit) {
        pumpMemoryHomes(store, root, store.privateDir ? ["public", "private"] : ["public"],
          "hunch: refresh index");
      }
      store.close();
    });

  program
    .command("backfill")
    .description("Draft decisions from the project's history.")
    .option("--since <spec>", "how far back, e.g. 90d", "90d")
    .option("--max <n>", "max commits to process", "40")
    .option("--concurrency <n>", "commits to synthesize in parallel (the LLM call is the bottleneck)", "4")
    .option("--deep", "Deep Synthesis: sample the initiating provider repeatedly and reconcile advisory drafts")
    .option("--verify", "Critic pass: audit each draft against its commit, prune unsupported alternatives/consequences, down-weight weak grounding (extra provider call; advisory)")
    .option("--samples <n>", "sample the initiating provider n times per commit and reconcile (default 2 under --deep)")
    .action(async (opts: { since: string; max: string; concurrency: string; deep?: boolean; verify?: boolean; samples?: string }) => {
      const { store, root } = storeFor();
      if (!isGitRepo(root)) return fail("backfill needs a git repo");
      // Git reads any other word as "now", which would look like a history without commits.
      if (!/\d|\b(?:last|ago|yesterday|today|midnight|noon)\b/i.test(opts.since)) return fail(`--since takes a time span like 90d or a date like 2026-01-31 (got "${opts.since}")`);
      store.json.ensureDirs();
      const commits = logSince(opts.since, root, Number(opts.max));
      const conc = Math.max(1, Math.min(16, Number(opts.concurrency) || 4));
      console.log(`Backfilling from ${commits.length} commit(s) since ${opts.since} (concurrency ${conc})…`);
      // One-time, best-effort context-window advisory: printed once before any commit is
      // drafted (never per commit), and skipped under --deep since an ensemble may fan out
      // to several workers with differing configurations.
      if (!opts.deep && commits.length > 0) {
        // { root }: the advisory must resolve the SAME provider the synthesis
        // inside syncCommit resolves (persisted local.json preference included) —
        // rootless resolution could grade a different provider and swallow the
        // num_ctx warning for an actual Ollama run (issue #46).
        const ctxProvider = await selectProvider({ root });
        const ctxWarning = await maybeWarnOllamaContext(ctxProvider.name, process.env);
        if (ctxWarning !== null) console.log(ctxWarning);
      }
      let written = 0, skipped = 0, llm = 0, heuristic = 0, fellBack = 0;
      const home = store.captureHome(false, "decisions");
      // The per-commit cost is the Claude synthesis spawn; run several at once. Safe:
      // each commit drafts independently and writes its OWN decision file atomically,
      // and the store's JS-side reads/writes run synchronously between awaits (single
      // thread) — only the LLM spawns overlap. reindex() runs once, after the pool.
      const samples = parseSamples(opts.samples);
      await mapPool(commits, conc, async (sha) => {
        const r = await syncCommit(store, root, sha, { deep: opts.deep, verify: opts.verify, samples });
        if (r.status === "written") {
          written++;
          // Any non-deterministic provider (claude/codex/cursor/ensemble) is an LLM draft.
          // A provider failure that fell back is counted apart from the commits the
          // significance gate sent to the heuristic on purpose (issue #561).
          if (r.fallbackReason) fellBack++;
          else if (r.provider && r.provider !== "deterministic") llm++; else heuristic++;
          process.stdout.write(`  ${r.fallbackReason ? "⚠" : "✓"} ${sha.slice(0, 8)} ${r.decision?.title.slice(0, 64) ?? ""}\n`);
          if (r.fallbackReason) process.stdout.write(`      heuristic draft instead: ${r.fallbackReason}\n`);
        } else skipped++;
      });
      store.reindex();
      if (written && home === "public" && !store.autoCommit) writeKeepingCounts(root, "CLAUDE.md", store, (o) => updateClaudeMd(root, store, o), true);
      if (written) pumpMemoryHome(store, root, home, `hunch: backfill ${written} decision(s)`);
      // Honest tally of where the tokens went: trivial commits are seeded by the
      // free deterministic heuristic, only substantive ones spend the LLM.
      const fellBackNote = fellBack ? `, ${fellBack} heuristic after the LLM failed` : "";
      console.log(`Done: ${written} decision(s) seeded (${llm} via LLM, ${heuristic} heuristic${fellBackNote}), ${skipped} skipped (trivial/not substantive/already-captured).`);
      store.close();
    });

  // ---- fold-held (pre-commit hook, auto_commit "next-commit") ---------------
  program
    .command("fold-held")
    .description("Add waiting memory to the commit being made. The git hook runs this.")
    .option("--quiet", "no output on success (a reason for staging nothing still prints)")
    .option("--stow", "instead: put records aside that wait for a commit on another branch (run by the post-checkout hook)")
    .action((opts: { quiet?: boolean; stow?: boolean }) => {
      if (opts.stow) stowWaiting(hunchPaths(findRoot()).hunch);
      else foldHeld(findRoot(), !!opts.quiet);
      process.exitCode = 0;
    });
}
