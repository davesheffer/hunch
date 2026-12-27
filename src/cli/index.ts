#!/usr/bin/env node
/**
 * `hunch` CLI (DESIGN.md §6). Subcommands:
 *   init      scaffold .hunch/, install hook, write .mcp.json + CLAUDE.md + slash cmds
 *   index     parse repo -> symbol/dependency graph + components (no LLM)
 *   backfill  replay git history -> seed decisions (cold-start fix)
 *   sync      commit diff -> Claude/heuristic -> decision write-back (post-commit hook)
 *   query     FTS + graph query over Hunch
 *   why       decisions/bugs/constraints explaining a file/symbol
 *   fragile   ranked fragility report with evidence
 *   record-bug  capture a Bug from a (failing) test
 *   test      run the suite, auto-capture failures as Bugs, resolve fixed ones
 *   mcp       start the MCP server (Claude Code connects here)
 *   doctor    environment diagnostics
 */
import { z } from "zod";
import "./preflight.js"; // MUST stay the first import — Node-version gate before node:sqlite loads
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { leftOutNote, takeLeftOut } from "../core/redaction.js";
import { join, dirname, resolve, basename } from "node:path";
import { Command } from "commander";
import { hunchPaths, findRoot, toPosixTarget, realpathNorm, hunchPathsForDir } from "../core/paths.js";
import { HUNCH_VERSION } from "../core/version.js";
import { registerIntegrationCommands } from "./integrations.js";
import { recordCliTrace } from "./testTrace.js";
import { registerTaskReportCommands } from "./taskReport.js";
import { registerStateCommands } from "./state.js";
import { DEFAULT_CONFIG as SERVE_DEFAULT_CONFIG_FILE, registerServeCommands } from "./serve.js";
import { readServeConfig } from "../serve/config.js";
import { registerRemovedCommands } from "./removed.js";
import { plainError } from "./plainError.js";
import { answeredAbove, homeCard, hasMemory, many } from "./homeCommand.js";
import { shortenHelp } from "./seldomUsed.js";
import { registerUpdateCommand } from "./update.js";
import { registerVerifyCommand } from "./verify.js";
import { registerSpecsCommand } from "./specsCommand.js";
import { registerReviewMemoryCommands } from "./reviewMemory.js";
import { detectInitiator, normalizeInitiator } from "../synthesis/initiator.js";
import { isGitRepo, repositoryUsesRemote, gitCommonDir, mainWorktreeRoot, headSha, unpushedMemory, isLinkedWorktree, worktreePaths } from "../extractors/git.js";
import { takePersonToken } from "../core/personGate.js";
import { isSetUpHere } from "../integrations/setUpHere.js";
import { registerMilestoneCommand } from "./milestoneCommand.js";
import { registerQuietCommand, footprintAdvice } from "./quietCommand.js";
import { registerWorkCommand, workLine } from "./workCommand.js";
import { registerThoughtsCommand } from "./thoughtsCommand.js";
import { registerSignoffCommand } from "./signoffCommand.js";
import { OPT_OUT_FILE, optOutMarkerAt, optOutMessage, isOptedOut, planUninstall } from "../integrations/uninstall.js";
import { refreshExistingGrounding, takeGroundingSkipNotice } from "../integrations/providers.js";
import { isLocked } from "../store/db.js";
import { guardHome } from "../store/privateGate.js";
import { personalDir } from "../store/personalHome.js";
import { resolveInvocation, dim, synthesisStatusLines, maybeWarnOllamaContext } from "./invocation.js";
import { formatUpdateNotice, scheduleUpdateCheck, shouldCheckForUpdate, isNewerVersion } from "../core/updatecheck.js";
import { bringLeftOut, foldersLeftOut, leftOutLine } from "../integrations/sparse.js";
import { askNestedToo, readPathsFromHere } from "./callerPaths.js";
import { trackedStore } from "./teamStore.js";
import { markerFor } from "./optOutGate.js";
import { assistantNames, assistantTroubles, doctorCard, type Trouble } from "./doctorCard.js";
import { inspectIntegrations, formatIntegrationHealth, integrationHealthFails } from "../integrations/health.js";
import { publishedStatus, type PublishedStatus } from "../integrations/registry.js";
import { selectEmbedder } from "../store/embedder.js";
import { assertParserReads } from "../extractors/indexer.js";
// Importing this module is free (the addon load is a function call, not a
// top-level side effect); only `doctor` below actually calls the loader.
import { loadNativeTreeSitter } from "../extractors/nativeTreeSitter.js";
import { resolveSynthesisProvider } from "../synthesis/provider.js";
import { readTeamConfig, isTeamStoreTrusted } from "../integrations/team.js";
import { displayId, finishReplaceHint, pendingReplaces } from "../core/lifecycle.js";
import { hookStatus, hookReport, preCommitFoldMissing, hookInvocationLines } from "../integrations/hooks.js";
import { gitFootprint } from "../integrations/gitFootprint.js";
import { memoryIgnoreRule, memoryIsUnpublished, describeMemoryIgnoreRule, ruleReference, policyNotCommitted, describePolicyNotCommitted } from "../integrations/gitignore.js";
import { npmMemoryLine } from "../integrations/npmPackage.js";
import { replacedHistoryNote } from "../integrations/replacedHistory.js";
import { configNeeds, readConfig, savingStopped, readAutoCommitPolicy, memoryPolicyProblem } from "../core/config.js";
import { readRepoProfile, resolveRepoProfile } from "../core/repoProfile.js";
import { outwardLinks, unlinkHint } from "../core/worktreeHazards.js";
import { findStrays } from "../store/strays.js";
import { loadOrCreateMachine, labelLeaksIdentity } from "../core/machine.js";
import { computeDrift } from "../core/drift.js";
import { ConstitutionService } from "../constitution/service.js";
import { readManifest, SCHEMA_VERSION } from "../core/migrate.js";
import { registerSetupCommands } from "./setupCommands.js";
import { registerSyncCommands } from "./syncCommands.js";
import { registerMemoryCommands } from "./memoryCommands.js";
import { registerDeriveCommands } from "./deriveCommands.js";
import { registerPolicyCommands } from "./policyCommands.js";
import { registerRecordCommands } from "./recordCommands.js";
import { registerCheckCommands } from "./checkCommands.js";
import { registerRuleCommands } from "./ruleCommands.js";
import { registerReviewCommands } from "./reviewCommands.js";
import { registerPersonTokenCommand, registerUpkeepCommands } from "./upkeepCommands.js";
import { overlayAnchor, storeFor, publicFlushCommitsGrounding, pumpMemoryHome, tokenSigns, setPublicOnly, brokenRecords, unpushedLine, rel, NO_OVERLAY_POLICY_LINE, unreadablePolicyLine, unknownPublicKindsWarning, samePathLoose, reportClaudeConfigHeal } from "./commandShared.js";

takePersonToken(); // hold the token in memory and keep it out of every child process environment
const program = new Command();
program.name("hunch").description("Hunch — engineering memory and a deterministic Change Gate for AI-assisted codebases.").version(HUNCH_VERSION);
program.option("--initiator <name>", "bind agent launches to the originating CLI (Claude, Codex, Kimi, or a configured adapter)")
  .option("--cli-config <file>", "explicit local CLI adapter configuration")
  .hook("preAction", (_rootCommand, actionCommand) => {
    // First, before any later preAction hook can exit (the opt-out gate).
    recordCliTrace(actionCommand);
    const options = actionCommand.optsWithGlobals();
    // A mistyped number is refused by name; falling back to a default would answer another question.
    for (const o of actionCommand.options) {
      const value: unknown = options[o.attributeName()];
      if (typeof value === "string" && /<(?:n|count|days|seconds|limit|rate|fraction)>$/.test(o.flags) && !(value.trim() && Number(value) >= 0 && Number.isFinite(Number(value)))) {
        throw new Error(`${o.long} must be a number, 0 or more (got "${value}")`);
      }
    }
    // One CLI invocation has one origin. MCP uses request-local AsyncLocalStorage instead.
    if (options.initiator) process.env.HUNCH_INITIATOR = normalizeInitiator(options.initiator);
    else if (actionCommand.name() === "hook") {
      process.env.HUNCH_INITIATOR = ["claude", "cursor"].includes(options.provider)
        ? normalizeInitiator(options.provider) : "unknown";
    }
    else {
      const origin = detectInitiator();
      if (origin.provider) process.env.HUNCH_INITIATOR = origin.provider;
      else if (origin.source === "ambiguous") process.env.HUNCH_INITIATOR = "unknown";
    }
    if (options.cliConfig) process.env.HUNCH_CLI_CONFIG = options.cliConfig;
  });
registerIntegrationCommands(program, () => {
  const { store, root } = storeFor();
  try { return refreshExistingGrounding(root, store, { asked: true }); } finally { store.close(); }
});
registerTaskReportCommands(program, () => { const { store, root } = storeFor(); return { store, root }; });
registerServeCommands(program);
registerRemovedCommands(program);
registerStateCommands(program);
registerUpdateCommand(program);
registerQuietCommand(program);
registerWorkCommand(program);
registerMilestoneCommand(program);
registerSignoffCommand(program);
registerThoughtsCommand(program, storeFor);
registerVerifyCommand(program);
registerSpecsCommand(program);
registerReviewMemoryCommands(program, (records, repository, privateOnly) => {
  const { store, root } = storeFor();
  if (!repositoryUsesRemote(root, `https://github.com/${repository}.git`)) {
    throw new Error("review packet repository does not match this checkout's remotes");
  }
  store.refusePrivateInTeam(privateOnly);
  const home = store.captureHome(!!privateOnly, "constraints");
  // Preflight the whole batch. A repeated import must never revive a retired rule,
  // replace a countersigned constraint, or change its scope/evidence silently.
  for (const record of records) {
    if (!existsSync(join(root, record.scope[0]!))) throw new Error(`review scope ${record.scope[0]} no longer exists; review the current code before capturing this rule`);
    const existing = store.recs("constraints").find(r => r.id === record.id);
    if (existing) throw new Error(`constraint ${record.id} already exists; use the existing correction review flow to change it`);
  }
  // Without a verified person the captured rules are drafts: they warn but never block until approved.
  const byPerson = tokenSigns(store, privateOnly);
  const written = records.map((record) => byPerson ? record : { ...record, status: "draft" as const });
  for (const record of written) store.putCapture("constraints", record, privateOnly);
  store.reindex();
  if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
  pumpMemoryHome(store, root, home, `hunch: capture ${records.length} sourced review rule(s)`);
  return written;
}, (repository, privateOnly) => {
  const { store, root } = storeFor();
  if (!repositoryUsesRemote(root, `https://github.com/${repository}.git`)) {
    throw new Error("review repository does not match this checkout's remotes");
  }
  store.refusePrivateInTeam(privateOnly);
  if (privateOnly !== undefined && store.captureHome(!!privateOnly, "constraints") === "private" && !store.privateDir && !store.keepsPersonal("constraints")) {
    throw new Error("--private requires a configured private overlay");
  }
  // A public artifact must never be model-derived from private overlay statements.
  return { root, existing: store.captureHome(!!privateOnly, "constraints") === "private"
    ? store.recs("constraints") : store.json.loadAll("constraints") };
});

// Opt-out gate (#449): a repository `hunch uninstall` opted out stays out. Setup
// and every other command refuse; the commands a leftover git or agent hook may
// still call exit 0 so they never break the user's commit, merge or agent turn
// (`hook` silently: its stdout is the agent's context). The merge drivers still
// run: a leftover driver that exits without writing %A would let git drop `theirs`.
const OPT_OUT_ALLOWED = new Set(["uninstall", "doctor", "help", "merge-driver", "merge-driver-grounding"]);
const OPT_OUT_QUIET = new Set(["hook", "sync", "check", "grounding", "repair-provenance", "workspaces", "team-refresh"]);
/** Locations a command writes to (#488), keyed by command path: an opted-out repository
 *  must never receive them, so their repository is gated IN ADDITION to the cwd's.
 *  `base` is what the command itself resolves a relative value against: the cwd's
 *  repository root (`findRoot`), Git's top level (`verify`), or the cwd; `join` marks a
 *  command that joins the value onto that base even when absolute (`export-adr`).
 *  `checkout` marks a command that also writes into the MAIN checkout (the overlay
 *  anchor) and the git common dir (the shared-overlay pointer, the shared git hooks),
 *  so both are gated; with no target (`init`) only those are. */
const OPT_OUT_OUTPUTS: Record<string, { arg?: number; option?: string; base: "root" | "toplevel" | "cwd"; join?: boolean; checkout?: boolean }> = {
  "init": { base: "root", checkout: true },
  "private": { arg: 0, base: "root", checkout: true },
  "shared": { arg: 0, base: "root", checkout: true },
  "worktree": { arg: 0, base: "root", checkout: true },
  "export-adr": { arg: 0, base: "root", join: true },
  "review-memory auto": { option: "output", base: "cwd" },
  "verify": { option: "map", base: "toplevel" },
  "check": { option: "comment", base: "cwd" },
};

/** Git's top level for the cwd, as `hunch verify` resolves it; findRoot() outside Git. */
function gitToplevel(): string {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim() || findRoot();
  } catch { return findRoot(); }
}

/** Every location whose repository the opt-out gate judges for this invocation (#458,
 *  #488). A `--root` or a `serve` config names the repository the command acts on, so
 *  it REPLACES the cwd; `serve` also gates every partition root its config names (an
 *  unreadable config gates its directory only; the command itself then fails). An
 *  output location only ADDS to the cwd. */
function optOutTargets(top: Command, action: Command): { targets: string[]; outputs: string[]; cwd: boolean } {
  const path: string[] = [];
  for (let c: Command | null = action; c && c !== program; c = c.parent) path.unshift(c.name());
  const given = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
  const actionOpts = action.opts() as Record<string, unknown>;
  const targets: string[] = [];
  let cwd = true;
  if (given(actionOpts.root)) { targets.push(resolve(actionOpts.root)); cwd = false; }
  if (top.name() === "serve" && (path[1] === "init" || cwd)) {
    // `serve` and `serve init` both take --config; the command reads the parent's first.
    const configOpt = (top.opts() as { config?: unknown }).config ?? actionOpts.config;
    const configFile = resolve(given(configOpt) ? configOpt : SERVE_DEFAULT_CONFIG_FILE);
    targets.push(dirname(configFile));
    if (cwd) {
      try { for (const p of readServeConfig(configFile).partitions) targets.push(p.root); } catch { /* the command reports it */ }
    }
    cwd = false;
  }
  // Output locations follow the cwd rule: a marker gates them only inside a repository,
  // never from a non-repository ancestor (bare / --separate-git-dir common dirs included).
  const outputs: string[] = [];
  const out = OPT_OUT_OUTPUTS[path.join(" ")];
  if (out) {
    const value: unknown = out.option !== undefined ? actionOpts[out.option] : action.processedArgs[out.arg ?? 0];
    if (given(value)) {
      const base = out.base === "root" ? findRoot() : out.base === "toplevel" ? gitToplevel() : process.cwd();
      // `join`: the path the command writes, plus the absolute path the user named.
      if (out.join) outputs.push(join(base, toPosixTarget(value)));
      outputs.push(resolve(base, value));
    }
    if (out.checkout) {
      const root = findRoot();
      const common = gitCommonDir(root);
      // Only a real linked worktree shares a common dir with a main checkout; a submodule's
      // common dir (super/.git/modules/x) must not pull the superproject's marker in.
      if (common && mainWorktreeRoot(root) !== root) outputs.push(overlayAnchor(root), resolve(root, common));
    }
  }
  return { targets, outputs, cwd };
}

program.hook("preAction", (_thisCommand, actionCommand) => {
  let top = actionCommand;
  while (top.parent && top.parent !== program) top = top.parent;
  const name = top.name();
  if (OPT_OUT_ALLOWED.has(name)) return;
  // Gate the repository each location acts on (#458, #488): its real path is walked up
  // through its ancestors to its repository, past any nested `.hunch` store (fail
  // closed, so a cwd inside a nested store is gated too), and the refusal names the
  // marker that actually gates it.
  const { targets, outputs, cwd } = optOutTargets(top, actionCommand);
  // Typing `hunch init` in the project that said no is a yes: init itself takes the no back.
  const own = join(realpathNorm(findRoot()), OPT_OUT_FILE);
  let marker = cwd ? markerFor(process.cwd()) : null;
  if (name === "init" && marker && realpathNorm(marker) === realpathNorm(own)) marker = null;
  for (const target of targets) {
    if (marker) break;
    marker = optOutMarkerAt(realpathNorm(target));
  }
  for (const target of outputs) {
    if (marker) break;
    marker = markerFor(target);
  }
  if (!marker) return;
  // A colleague removed Hunch and this clone still has its git hooks (git sets GIT_INDEX_FILE for a
  // commit's hook): the person committing did nothing to be told about. `hunch doctor` lists them.
  const fromCommit = !!process.env.GIT_INDEX_FILE && OPT_OUT_QUIET.has(name);
  if (name !== "hook" && !fromCommit) console.error(optOutMessage(marker));
  process.exit(OPT_OUT_QUIET.has(name) ? 0 : 1);
});

// Git runs a hook on every branch of the clone, and with a machine-wide core.hooksPath in every
// repository. The hook files check this themselves (hooks.ts); this covers files written by an
// earlier release and snippets pasted into a hook manager.
program.hook("preAction", (_thisCommand, action) => {
  const opts = action.opts() as { fromHook?: boolean; staged?: boolean; stow?: boolean };
  const name = action.parent && action.parent !== program ? `${action.parent.name()} ${action.name()}` : action.name();
  const byGit = !!opts.fromHook || (name === "fold-held" && !opts.stow)
    || (process.env.HUNCH_SYNC === "1" && (name === "grounding" || name === "workspaces snapshot"))
    || (!!process.env.GIT_INDEX_FILE && name === "check" && !!opts.staged);
  if (byGit && !isSetUpHere(findRoot())) process.exit(0);
});
program.hook("preAction", (_thisCommand, actionCommand) => { setPublicOnly(!!(actionCommand.opts() as { publicOnly?: boolean }).publicOnly); });

// While this clone works privately nothing others can read may change (store/privateGate.ts). A
// command that opens no store writes too (locks, setup), so the folder is guarded here already.
program.hook("preAction", () => {
  const root = findRoot();
  try { guardHome(hunchPaths(root).hunch, personalDir(root), "code"); } catch { /* the command reports what is wrong with the folder */ }
});

// A path is read from the folder it was typed in.
program.hook("preAction", (_thisCommand, actionCommand) => readPathsFromHere(actionCommand));
program.hook("postAction", (_thisCommand, actionCommand) => askNestedToo(actionCommand));

// What a sparse checkout leaves out is not "no memory": setting up brings it in, and nothing else is written over it.
program.hook("preAction", (_thisCommand, actionCommand) => {
  const name = actionCommand.name();
  if (["hook", "mcp"].includes(name)) return;
  const root = findRoot(), folders = foldersLeftOut(root);
  if (!folders.length) return;
  if (name === "init" && bringLeftOut(root, folders)) return console.log(`✓ Your sparse checkout left out this project's memory. Added to it: ${folders.join(", ")}`);
  if (OPT_OUT_QUIET.has(name) && process.env.GIT_INDEX_FILE) process.exit(0);
  console.error(leftOutLine(root));
  if (!["doctor", "uninstall", "update", "verify"].includes(name)) process.exit(1);
});

/** Commands about a change in Git or the memory of a Git project. Elsewhere an empty answer would look like a pass. */
const NEEDS_GIT = new Set(["check", "veto", "impact", "conform", "shared", "private"]);
/** Commands that answer from the memory. */
const READS_MEMORY = new Set(["check", "veto", "impact", "why", "query", "context", "now", "log", "timeline", "fragile", "stats", "rules", "rule", "findings", "thoughts", "status", "drift", "escalations", "signoff", "review", "conform", "locks", "hld", "served", "ci"]);
program.hook("preAction", (_thisCommand, actionCommand) => {
  let top = actionCommand;
  while (top.parent && top.parent !== program) top = top.parent;
  const name = top.name(), root = findRoot();
  if (NEEDS_GIT.has(name) && !existsSync(join(root, ".git")) && !isGitRepo(root)) {
    console.error(`✗ hunch ${name} works in a Git project, and ${root} is not one.`);
    process.exit(1);
  }
  if (READS_MEMORY.has(name) && !existsSync(hunchPaths(root).hunch) && !isSetUpHere(root)) {
    const ignored = memoryIgnoreRule(root);
    console.error(`· There is no Hunch memory in this project yet. ${ignored ? describeMemoryIgnoreRule(ignored) : "`hunch init` sets it up."}`);
  }
});

// Read an already-known update and schedule any registry refresh in a detached
// worker. No network handle is opened in this command's process, so the
// advisory cannot delay command completion or process exit.
program.hook("preAction", (_thisCommand, actionCommand) => {
  try {
    const path = [actionCommand.name()];
    for (let parent = actionCommand.parent; parent && parent !== program; parent = parent.parent) path.unshift(parent.name());
    const gate = {
      commandName: path.join(" "),
      isTTY: process.stderr.isTTY === true,
      installed: resolveInvocation().installed,
    };
    if (!shouldCheckForUpdate(gate)) return;
    const result = scheduleUpdateCheck();
    if (result) console.error(dim(formatUpdateNotice(result)));
  } catch {
    // Never let the update-check advisory abort the command it's piggybacking on.
  }
});

// Docs a capture or refresh left alone (#674) are reported once per command, on stderr:
// stdout may be a --json payload. The agent hook and quiet runs stay silent.
program.hook("postAction", (_thisCommand, actionCommand) => {
  const notice = takeGroundingSkipNotice();
  const { quiet, fromHook } = actionCommand.opts() as { quiet?: boolean; fromHook?: boolean };
  if (notice && actionCommand.name() !== "hook" && !quiet && !fromHook) console.error(`  ⚠ ${notice}`);
  const leftOut = leftOutNote(takeLeftOut());
  if (leftOut && actionCommand.name() !== "hook" && !quiet) console.error(`  ⚠ ${leftOut}`);
});

registerSetupCommands(program);
registerSyncCommands(program);
registerMemoryCommands(program);
registerDeriveCommands(program);
registerPolicyCommands(program);
registerRecordCommands(program);
registerCheckCommands(program);
registerRuleCommands(program);
registerReviewCommands(program);
registerUpkeepCommands(program);

// ---- doctor ---------------------------------------------------------------
program
  .command("doctor")
  .description("Check the setup and say what is missing.")
  .option("--details", "print every check, not only what is wrong")
  .action(async (opts: { details?: boolean }) => {
    const doctorRoot = findRoot();
    if (isOptedOut(doctorRoot)) {
      console.log(`Hunch: not installed (opted out — ${OPT_OUT_FILE} is present).`);
      const left = planUninstall(doctorRoot).steps.filter((s) => s.kind === "edit" || s.kind === "delete");
      if (left.length) {
        console.log(`  ⚠ ${left.length} Hunch leftover(s) remain; \`hunch uninstall\` removes them:`);
        for (const s of left) console.log(`    - ${s.path}`);
      }
      console.log("  To use it again: hunch init");
      return;
    }
    const integrations = inspectIntegrations(doctorRoot);
    if (!integrations.harnesses.length && !hasMemory(doctorRoot) && !isSetUpHere(doctorRoot) && (!isGitRepo(doctorRoot) || Object.values(hookReport(doctorRoot)).every((h) => h.state === "missing"))) {
      const { store } = storeFor(), elsewhere = !!store.privateDir;
      store.close();
      if (!elsewhere) { console.log(`Hunch is not set up in ${doctorRoot}: hunch init does it. There is nothing more to check here.`); return; }
    }
    // `--details` prints every check as it goes; without it only what is wrong is kept, for one card at the end.
    const say = (line: string): void => { if (opts.details) console.log(line); };
    const wrong: Trouble[] = [], facts: string[] = [];
    const bad = (rank: Trouble["rank"], what: string, todo: string): void => { wrong.push({ rank, what, todo }); };
    say(formatIntegrationHealth(integrations));
    wrong.push(...assistantTroubles(doctorRoot, integrations));
    try {
      const { store: rulesStore } = storeFor();
      try { for (const p of pendingReplaces(rulesStore)) { bad(3, `Rule ${displayId(p.old)} was to be replaced by ${displayId(p.next)}, and both still count`, finishReplaceHint(p.old, p.next)); say(`WARN replace pending: ${displayId(p.old)} still active, superseded by ${displayId(p.next)}. Finish: ${finishReplaceHint(p.old, p.next)}`); } } finally { rulesStore.close(); }
    } catch { /* doctor must not fail on an unreadable store */ }
    // A pin npm cannot serve kills every npx launcher (hooks and MCP) before Hunch
    // runs, and the hosts report nothing. Name it here; bounded, offline-safe.
    const published = new Map<string, PublishedStatus>();
    for (const v of new Set([integrations.expectedVersion, ...integrations.pins.map(p => p.version)])) published.set(v, publishedStatus(v));
    const expectedUnpublished = published.get(integrations.expectedVersion) === "unpublished";
    for (const pin of integrations.pins) {
      if (published.get(pin.version) !== "unpublished") continue;
      say(`ERROR ${pin.file}: pins Hunch ${pin.version}, which npm cannot serve (ETARGET) — every hook run and MCP launch from this file fails before Hunch starts, silently. Run \`hunch integrations repair-pins\`${expectedUnpublished ? " once the release publishes" : ""}.`);
      bad(2, `${pin.file} asks for Hunch ${pin.version}, which can't be downloaded, so your assistant works without Hunch`, `hunch integrations repair-pins${expectedUnpublished ? ", once that version is out" : ""}`);
      process.exitCode = 1;
    }
    if (expectedUnpublished && integrations.pins.every(p => p.version !== integrations.expectedVersion)) {
      say(`note: package.json says ${integrations.expectedVersion}, which is not on npm yet; machine-local pins stay on the last published release until it is (then run \`hunch integrations repair-pins\`).`);
    }
    // A shared-memory or CLI-only checkout may intentionally have no local
    // assistant config. The explicit integrations check still fails that case.
    if (integrations.harnesses.length > 0 && integrationHealthFails(integrations)) process.exitCode = 1;
    const { store, root } = storeFor();
    say(`Hunch root: ${root}`);
    const work = workLine(store, root);
    if (work) say(work);
    const broken = brokenRecords(store);
    for (const b of broken) say(`memory:     ⚠ ${b.what}. ${b.todo}`);
    for (const b of broken.slice(0, 5)) bad(1, b.what, b.todo);
    if (broken.length > 5) bad(1, `${many(broken.length - 5, "more saved record")} can't be read`, "hunch doctor --details");
    const npmLine = npmMemoryLine(root);
    if (npmLine) {
      say(`npm:        ⚠ ${npmLine}.`);
      const [what, todo] = npmLine.split(/\. (?=Add )/);
      bad(3, what!, `${todo![0]!.toLowerCase()}${todo!.slice(1)}`);
    }
    say(`git repo:   ${isGitRepo(root) ? "yes" : "no"}  ${isGitRepo(root) ? headSha(root) ? `(HEAD ${headSha(root).slice(0, 8)})` : "(no commit yet)" : ""}`);
    // post-commit and post-merge are the two hooks every setup path installs; a repo
    // initialized before post-merge existed never got it and had no way to notice.
    // pre-commit is opt-out (--no-enforce), so its absence is informational only.
    let hooksOff = false;
    if (isGitRepo(root)) {
      const report = hookReport(root);
      const hooks = hookStatus(root);
      const missing = [report.postCommit.state === "missing" && "post-commit", report.postMerge.state === "missing" && "post-merge"].filter((h): h is string => !!h);
      // A block that is present but never runs (after an exec/exit, or inside a
      // hook manager's regenerated file — issue #311) is NOT installed.
      const unreachable = ([["post-commit", report.postCommit], ["post-merge", report.postMerge], ["pre-commit", report.preCommit], ["post-checkout", report.postCheckout]] as const)
        .filter(([, e]) => e.state === "unreachable");
      // Present where git runs it, but its command is not a Hunch launcher that
      // exists (hand-edited, or an absolute path gone after a reinstall) — issue #315.
      const stale = ([["post-commit", report.postCommit], ["post-merge", report.postMerge], ["pre-commit", report.preCommit], ["post-checkout", report.postCheckout]] as const)
        .filter(([, e]) => e.state === "stale");
      // A bare `hunch init` regenerates a stale post-commit without --private, so pointing at
      // it without naming the option would silently DOWNGRADE the install. It keeps the rest.
      const carried = [...new Set(stale.flatMap(([, e]) => e.flags ?? []))].filter((f) => f === "--private");
      const keep = carried.map((f) => (f === "--private" ? "--private-sync (or --shared-sync)" : "")).filter(Boolean);
      const staleKeep = carried.length
        ? ` — the stale block carried ${carried.join(", ")}${keep.length ? `: pass ${keep.join(", ")} or they are dropped` : ""}`
        : "";
      // `hunch index` only ever installs post-merge onto an existing
      // post-commit install (it never hooks an un-hooked repo — see the
      // hookReport(root).postCommit.state gate above) and never writes
      // into a manager-owned hook — so the fix hint must not point there when
      // post-commit itself is missing or a hook manager is in play.
      const managedMissing = [report.postCommit, report.postMerge].find((e) => e.state === "missing" && e.manager !== "none");
      const fix = managedMissing
        ? `${managedMissing.manager === "exec-exit" ? "the existing hook exits before an appended block would run" : managedMissing.manager === "not-shell" ? "the existing hook is not a shell script" : `a hook manager (${managedMissing.manager}) owns these hooks`}; run \`hunch init\` to print the snippet to add to ${rel(root, managedMissing.path)}`
        : !hooks.postCommit ? "run `hunch init` for the full setup" : "run `hunch index` to install it";
      const problems = [
        missing.length ? `⚠ missing ${missing.join(", ")} — ${fix}` : "",
        unreachable.length ? `⚠ installed but unreachable: ${unreachable.map(([n]) => n).join(", ")} — ${unreachable.some(([, e]) => e.manager === "not-shell") ? "Hunch's shell lines sit in a hook that is not a shell script and break it; run \`hunch init\` to take them out" : "never runs; run \`hunch init\` to print the snippet for your hook manager"}` : "",
        stale.length ? `⚠ stale: ${stale.map(([n]) => n).join(", ")} — the hook's command is not a working Hunch launcher; run \`hunch init\` to regenerate it${staleKeep}` : "",
      ].filter(Boolean);
      say(`hooks:      ${problems.length
        ? problems.join("\n            ")
        : `post-commit, post-merge installed${hooks.preCommit ? " (+ pre-commit)" : ""}`}`);
      // A project that gets Hunch from the plugin alone has no Git hooks of its own, and needs none.
      const off = [...(integrations.harnesses.length ? missing : []), ...unreachable.map(([n]) => n), ...stale.map(([n]) => n)];
      if (off.length && !off.includes("pre-commit") && readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && preCommitFoldMissing(root)) off.push("pre-commit");
      hooksOff = off.length > 0;
      if (off.length) bad(2, `Hunch's Git ${off.length === 1 ? "hook doesn't" : "hooks don't"} run at your commits: ${off.join(", ")}`, managedMissing || unreachable.length ? "hunch init, and add the lines it prints" : `hunch init${keep.length ? " --private-sync" : ""}`);
      for (const [name, e] of unreachable) {
        say(dim(`            ↳ ${name}: ${e.reason ?? "the block sits where git never reaches it"} (${rel(root, e.path)})`));
      }
      for (const [name, e] of stale) {
        say(dim(`            ↳ ${name}: ${e.reason ?? "the block's command is not a Hunch launcher"} (${rel(root, e.path)})`));
      }
      // Where the live hooks point — informational (a hook may legitimately run
      // another install), but the fastest way to spot a stale/foreign launcher.
      for (const line of hookInvocationLines(report, resolveInvocation().shell)) say(dim(`            ↳ ${line}`));
      // Workspace ledger: what this machine is called, whether its record is in memory,
      // and whether the checkout hook that keeps it fresh is installed.
      try {
        const machine = loadOrCreateMachine();
        const stored = store.recs("workspaces").find((r) => r.machine.id === machine.id);
        const others = store.recs("workspaces").filter((r) => r.machine.id !== machine.id).length;
        const leak = labelLeaksIdentity(machine.label);
        if (leak && stored) bad(4, `The shared memory shows this computer under your own ${leak === "hostname" ? "computer name" : "user name"} (${machine.label})`, "hunch workspaces label <another name>");
        say(`workspaces: this machine is ${machine.label}${leak ? ` (⚠ label equals the ${leak})` : ""} · record in memory: ${stored ? `yes (${stored.observed_at})` : "no"} · ${others} other machine(s)` +
          `${hooks.postCheckout ? " · post-checkout hook installed" : report.postCheckout.state === "unreachable" ? " · ⚠ post-checkout hook unreachable" : report.postCheckout.state === "stale" ? " · ⚠ post-checkout hook stale" : hooks.postCommit ? " · post-checkout hook not installed (`hunch index` adds it)" : ""}`);
      } catch { /* no machine file writable: nothing to report */ }
    }
    // In unified mode the public .hunch directory is only a routing shell.
    // Report the same effective manifest that `hunch migrate` reads and stamps,
    // or every healthy code-only team clone looks permanently out of date.
    const manifestPaths = store.unified && store.privateDir
      ? hunchPathsForDir(store.privateDir)
      : hunchPaths(root);
    const onDisk = readManifest(manifestPaths).schema_version;
    const schemaNote = onDisk === SCHEMA_VERSION ? "" : onDisk > SCHEMA_VERSION ? `  ⚠ newer than this Hunch (v${SCHEMA_VERSION}) — upgrade hunch` : `  ⚠ run \`hunch migrate\``;
    say(`schema:     v${onDisk} (hunch v${SCHEMA_VERSION})${schemaNote}`);
    if (onDisk !== SCHEMA_VERSION) onDisk > SCHEMA_VERSION ? bad(1, "The memory was written by a newer Hunch than this one", "hunch update") : bad(2, "The memory is still in an older format", "hunch migrate");
    const resolution = await resolveSynthesisProvider({ root });
    const provider = resolution.provider;
    say(`synthesis:  ${provider.name} (${resolution.source})`);
    // Synthesis uses the user's SUBSCRIPTION via a coding-assistant CLI or a
    // configured local/self-hosted endpoint. Public remotes require the named
    // metered opt-in. Surface which one — or what's missing (issue #9:
    // openai-compat has no `subscription` and must not fall through to the
    // "no assistant CLI found" branch).
    for (const line of synthesisStatusLines(resolution, process.env)) say(line);
    const ctxWarning = await maybeWarnOllamaContext(provider.name, process.env);
    if (ctxWarning !== null) say(ctxWarning);
    // The native addons load on first PARSE, not at import, so no other command
    // that merely starts up proves the parser works. Doctor is the one place
    // that should pay the ~1.5s load: without this line a broken parser (an
    // unwritable TMPDIR, a missing or wrong-arch prebuild, an addon preloaded
    // past the isolation guard) is invisible until an index run refuses.
    try {
      loadNativeTreeSitter();
      assertParserReads(store, root);
      say(`parser:     native tree-sitter addons load`);
    } catch (e) {
      say(`parser:     ⛔ ${(e as Error).message}`);
      bad(2, `Your code can't be read, so Hunch doesn't see what depends on what: ${(e as Error).message.split("\n")[0]}`, "put that right, then hunch index");
      say(dim(`            \`hunch index\` refuses rather than replacing the graph after a parser failure`));
      process.exitCode = 1;
    }
    const c = store.reindex().counts;
    say(`hunch:      ${c.symbols} symbols, ${c.edges} edges, ${c.components} components, ${c.decisions} decisions, ${c.bugs} bugs, ${c.constraints} constraints`);
    const noGraph = store.graphMissing();
    if (noGraph) {
      say(`code graph: ⚠ ${noGraph}`);
      bad(3, noGraph.replace(/ Run `hunch index`.*$/, ""), "hunch index");
    }
    try {
      const policies = new ConstitutionService(store, root).list();
      const active = policies.filter((p) => p.state === "active_advisory" || p.state === "active_blocking").length;
      const proposed = policies.filter((p) => p.state === "proposed").length;
      say(`constitution: ${policies.length} policies (${active} active, ${proposed} proposed)`);
    } catch (e) {
      say(`constitution: ⛔ ${(e as Error).message}`);
      bad(1, `The policies can't be read: ${(e as Error).message.split("\n")[0]}`, "correct or remove that file");
      process.exitCode = 1;
    }
    // Overlay status speaks the TRUE mode, and a dead pointer is a loud finding, not a
    // silent empty store: the JSON reader degrades to [] when the target dir is missing,
    // so this is the one place the loss is visible.
    if (store.privateDir && !existsSync(store.privateDir)) {
      bad(1, `The folder that holds ${store.mode === "shared" ? "your team's" : "your private"} memory is gone, so none of it is read: ${store.privateDir}`, `hunch ${store.mode === "shared" ? "shared" : "private"} --repo <its address>, or put the folder back`);
      say(`overlay:    ⛔ POINTER IS DEAD → ${store.privateDir} does not exist — shared/private memory is NOT being read.`);
      say(`            fix: re-run \`hunch ${store.mode === "shared" ? "shared" : "private"} --repo <url>\` (or restore the directory); the pointer lives in .hunch/local.json / the git common dir`);
    } else if (store.privateDir) {
      say(store.mode === "shared"
        ? `shared:     on → ${store.privateDir} (UNIFIED — every capture routes here; one source of truth across branches, worktrees, teammates, agents; source: ${store.overlaySource})`
        : `private:    on → ${store.privateDir} (local overlay — unioned into queries; never committed or posted publicly; source: ${store.overlaySource})`);
      const waiting = unpushedLine(store);
      if (waiting) {
        say(`            ⚠ ${waiting}`);
        const n = unpushedMemory(store.privateDir), replaced = replacedHistoryNote(store.privateDir, store.mode);
        bad(replaced ? 1 : 3, replaced ? replaced.replace(/ Ask the team[^]*$/, "") : `${many(n, "saved change")} ${n === 1 ? "is" : "are"} only on this computer`, replaced ? "ask your team whether it was meant; hunch doctor --details has the commands for both answers" : "hunch sync");
      }
    } else {
      const team = readTeamConfig(root);
      if (team) bad(1, `This project's shared memory (${team.shared_repo}) isn't connected on this computer, so none of it is read`, isTeamStoreTrusted(root, team) ? "hunch init" : "if it is your team's: hunch shared --trust");
      say(team
        ? `overlay:    off, but .hunch/team.json advertises the team store (${team.shared_repo}) — ${isTeamStoreTrusted(root, team) ? "run \`hunch init\` to auto-connect" : "if it is your team's store, run \`hunch shared --trust\` to connect"}`
        : dim(`private:    off — run \`hunch shared\` (or \`hunch private\`) to use one overlay repo across teammates/worktrees (or set HUNCH_PRIVATE_DIR)`));
      const ignored = memoryIgnoreRule(root);
      if (ignored) {
        say(`memory:     ⚠ ${describeMemoryIgnoreRule(ignored)}`);
        bad(2, `Git ignores the memory (.hunch/), so only this computer has it`, `remove ${ruleReference(ignored)}`);
      }
    }
    // Memory home policy (dec_66636a2b1b): a policy that refuses every capture, or that
    // needs a newer Hunch, fails doctor; the machine profile's part is reported beside it.
    const rawPolicy = readConfig(hunchPaths(root)).memory;
    const policyProblem = memoryPolicyProblem(hunchPaths(root));
    if (policyProblem) {
      say(unreadablePolicyLine(policyProblem));
      bad(1, `Nothing can be saved: ${policyProblem}`, "correct .hunch/config.json");
      process.exitCode = 1;
    } else if (rawPolicy) {
      say(store.memoryPolicy.home === "overlay"
        ? `memory policy: home=overlay; public kinds: ${[...store.memoryPolicy.publicKinds].join(", ")}`
        : "memory policy: home=repo");
      if (store.memoryPolicy.unknownKinds.length) bad(4, `.hunch/config.json names kinds of memory that don't exist: ${store.memoryPolicy.unknownKinds.join(", ")}`, "correct public_kinds there");
      if (store.memoryPolicy.unknownKinds.length) say(unknownPublicKindsWarning(store.memoryPolicy.unknownKinds));
      const notCommitted = policyNotCommitted(root);
      if (notCommitted) {
        say(describePolicyNotCommitted(notCommitted));
        bad(3, "Where memory is kept is set on this computer only: .hunch/config.json isn't committed", `git add ${notCommitted.reason === "ignored" ? "-f " : ""}.hunch/config.json, then commit it`);
      }
      if (store.memoryPolicy.home === "overlay" && !store.privateDir) {
        say(NO_OVERLAY_POLICY_LINE);
        if (!readTeamConfig(root)) bad(1, "This project keeps its memory in a private place that isn't connected on this computer, so nothing can be read from it or saved", "hunch private --repo <its address>, or hunch shared --repo <its address>");
        process.exitCode = 1;
      }
    }
    if (!policyProblem && store.mode === "private" && store.privateDir && store.memoryPolicy.home !== "overlay" && memoryIsUnpublished(root)) {
      bad(2, "This project was set up to publish no memory, but new records still land in its own .hunch/, which Git ignores", "hunch private --migrate, with the same folder or --repo as before");
      say("memory policy: ⚠ this repository was set up to publish no memory, but new records not marked private still land in its .hunch/, which git ignores, so nobody else gets them, and rule text can reach the committed AGENTS.md. Fix: run `hunch private --migrate` with the same directory or --repo as before; it moves them to the overlay and routes new ones there.");
    }
    // The team auto-commit policy (sync.ts publicCommitHold): silent at the default; a bad
    // value warns rather than fails, since it fails closed (holds every public commit).
    const autoCommitPolicy = readAutoCommitPolicy(hunchPaths(root).hunch);
    const said = savingStopped(hunchPaths(root)); // has its own line above and below
    for (const need of policyProblem ? [] : configNeeds(hunchPaths(root)).filter((n) => n !== said)) {
      const [what, todo] = need.split(/ To turn it on: /);
      bad(1, what!, todo ?? "correct .hunch/config.json");
    }
    if (autoCommitPolicy.kind === "invalid") say(`auto-commit: ⚠ ${autoCommitPolicy.problem} — public memory is never auto-committed until it is fixed`);
    else if (autoCommitPolicy.kind === "off") say("auto-commit: public memory is never auto-committed (.hunch/config.json \"auto_commit\": false)");
    else if (autoCommitPolicy.kind === "next-commit") {
      say("auto-commit: public memory is never committed by Hunch; the pre-commit hook stages it into your next commit (.hunch/config.json \"auto_commit\": \"next-commit\")");
      if (isGitRepo(root) && preCommitFoldMissing(root)) {
        if (!hooksOff && integrations.harnesses.length) bad(2, "New memory doesn't go along with your commits: the pre-commit hook lacks Hunch's lines", "hunch init");
        say("auto-commit: ⚠ the installed pre-commit hook has no fold-held line (or there is no pre-commit hook), so held .hunch/ records never reach your commits — run `hunch init` to install it");
      }
    }
    else if (autoCommitPolicy.kind === "milestones") say("auto-commit: public memory is committed once, when an operation is finished (.hunch/config.json \"auto_commit\": \"milestones\")");
    else if (autoCommitPolicy.kind === "branches") say(`auto-commit: public memory commits only on ${autoCommitPolicy.branches.length ? autoCommitPolicy.branches.join(", ") : "(no branch)"} (.hunch/config.json auto_commit.branches)`);
    if (isGitRepo(root)) {
      const advice = footprintAdvice(gitFootprint(root));
      if (advice) say(advice);
    }
    if (typeof rawPolicy?.min_version === "string" && isNewerVersion(rawPolicy.min_version, HUNCH_VERSION)) {
      bad(1, `This project needs Hunch ${rawPolicy.min_version} or newer, and this is ${HUNCH_VERSION}`, "hunch update");
      say(`memory policy: ⛔ requires Hunch ${rawPolicy.min_version} or newer (this is ${HUNCH_VERSION}) — upgrade Hunch`);
      process.exitCode = 1;
    }
    if (!store.privateDir) {
      // Profile entries that matched but were set aside (another origin, split overlays): say why.
      const { conflict } = resolveRepoProfile(root);
      if (conflict) {
        say(`memory profile: ⚠ ${conflict}`);
        bad(3, `This computer's own setting for the memory wasn't used: ${conflict}`, "hunch private or hunch shared, with the right place");
      }
    }
    if (store.overlaySource === "machine-profile" && store.privateDir) {
      say(`overlay: from this machine's profile → ${store.privateDir}; run hunch init to persist it in this checkout`);
    } else if (store.overlaySource === "local-config" && store.privateDir) {
      const profile = readRepoProfile(root);
      if (profile && !samePathLoose(store.privateDir, profile.privateDir)) {
        bad(3, `This copy reads its memory from ${store.privateDir}, and your other copies from ${profile.privateDir}`, `hunch ${store.mode === "shared" ? "shared" : "private"} <the right folder>`);
        say(`memory profile drift: checkout uses ${store.privateDir}, machine profile says ${profile.privateDir}; re-run hunch private/shared to update`);
      }
    }
    // Worktree posture: linked worktrees share ONE memory via the git common dir. Only
    // surfaced in a linked worktree (no noise in a normal single checkout), so a
    // "memory missing here" symptom has an obvious cause + fix.
    if (isLinkedWorktree(root)) {
      const common = gitCommonDir(root);
      const sharedPtr = !!common && existsSync(join(common, "hunch", "local.json"));
      say(store.privateDir
        ? `worktree:   linked — sharing the repo's memory${sharedPtr ? " via the git common dir" : ""}`
        : dim(`worktree:   linked, but no overlay resolved here — run \`hunch shared\` (or \`hunch private\`) once (any worktree) so all worktrees share it`));
    }
    // Removing a worktree destroys what only it holds: overlay-homed records stranded in
    // its .hunch/, and (on Windows) the TARGET of a junction git follows. Advisory only.
    try {
      const scan = findStrays(store, root);
      const byCheckout = new Map<string, number>();
      for (const s of scan.strays) byCheckout.set(s.checkout, (byCheckout.get(s.checkout) ?? 0) + 1);
      for (const [checkout, count] of byCheckout) {
        const where = samePathLoose(checkout, root) ? "this checkout" : `worktree ${checkout}`;
        bad(2, `${many(count, "record")} in ${where} ${count === 1 ? "isn't" : "aren't"} in the memory everybody reads`, "hunch memory-policy strays --import");
        say(`strays:     ⚠ ${count} record(s) in ${where} not in the home — hunch memory-policy strays --import`);
      }
    } catch { /* a scan failure must not break doctor; `hunch memory-policy strays` reports it */ }
    for (const worktree of worktreePaths(root).slice(1)) {
      for (const link of outwardLinks(worktree)) {
        bad(4, `${link.path} is a link to a folder outside its worktree: removing the worktree could empty that folder`, `${unlinkHint(link.path)}, before you remove the worktree`);
        say(`worktree:   ⚠ ${link.path} links outside the worktree (→ ${link.target}); before git worktree remove: ${unlinkHint(link.path)} (removes the link, not the target)`);
      }
    }
    // Semantic search is opt-in and local. Report availability + coverage without
    // loading the model (selectEmbedder only probes; embeddingStats just counts rows).
    const emb = await selectEmbedder();
    if (emb) {
      const cov = store.embeddingStats(emb.id);
      const hint = cov.embedded === 0 ? "  ⚠ run `hunch embed`" : cov.embedded < cov.total ? "  ⚠ stale — re-run `hunch embed`" : "";
      say(`semantic:   ${emb.id} — ${cov.embedded}/${cov.total} docs embedded${hint}`);
    } else {
      say(dim(`semantic:   off (keyword search only) — enable: npm i -g @huggingface/transformers && hunch embed`));
    }
    // Windows: detect/heal the Claude Code ~/.claude.json drive-letter case-split
    // that silently hides the hunch_* MCP tools. No-op (silent) off Windows.
    // Memory drift: deterministic, advisory smoke detector for memory that has
    // fallen out of sync with the code/docs (dead file refs, dangling supersedes,
    // docs still marked "proposed"). Never blocks; never auto-fixes.
    const drift = computeDrift(store, root);
    if (drift.findings.length) {
      bad(3, `${many(drift.findings.length, "place")} where the memory and the code or documents no longer agree`, "hunch sync");
      say(`drift:      ⚠ ${drift.findings.length} finding(s) — memory may be out of sync with the code:`);
      for (const f of drift.findings.slice(0, 20)) say(`              · [${f.kind}] ${f.id} — ${f.detail}`);
      if (drift.findings.length > 20) say(dim(`              … and ${drift.findings.length - 20} more`));
    } else {
      say(`drift:      ✓ no stale refs, dangling supersedes, or stale "proposed" docs`);
    }
    reportClaudeConfigHeal((text) => { if (opts.details || /[✓⚠]/.test(text)) console.log(text); });
    if (!opts.details) {
      const kept = [c.decisions && many(c.decisions, "decision"), c.constraints && many(c.constraints, "rule"), c.bugs && many(c.bugs, "bug")].filter(Boolean).join(", ");
      facts.push(`✓ memory: ${kept || "nothing yet"}${store.privateDir ? store.mode === "shared" ? ", shared with your team" : ", with your private memory" : ""}${store.workingPrivately ? ". You are working privately: nothing new is shared (hunch work)" : ""}`,
        integrations.harnesses.length ? `✓ assistants: ${assistantNames(integrations)}` : "· assistants: none set up in this project itself (hunch init does it)");
      if (!isGitRepo(root)) facts.push("· no Git project, so nothing is learned from commits");
      if (process.exitCode && !wrong.length) bad(1, "A check failed", "hunch doctor --details");
      console.log(doctorCard(basename(root), HUNCH_VERSION, wrong, facts));
    }
    store.close();
  });

registerPersonTokenCommand(program);

// The reader left (`hunch doctor | head -2`): nobody is waiting for the rest, and it is no failure.
process.stdout.on("error", (e: NodeJS.ErrnoException) => { if (e.code === "EPIPE") process.exit(process.exitCode ?? 0); throw e; });

// `hunch` with nothing after it.
program
  .command("home", { hidden: true })
  .description("What Hunch remembers, what it did this week and what needs you: the same as `hunch` alone.")
  .action(async () => {
    if (answeredAbove(findRoot(), [])) return;
    const { store, root } = storeFor();
    try { console.log(await homeCard(store, root)); } finally { store.close(); }
  });

shortenHelp(program, process.argv.slice(2));
program.parseAsync(process.argv.length > 2 ? process.argv : [...process.argv, "home"]).catch((e) => {
  try {
    trackedStore()?.close();
  } catch {
    /* ignore */
  }
  // A refused value (a mistyped id, say) reads as its own sentence, not as a JSON dump.
  const issues = e instanceof z.ZodError ? e.issues.map((i) => [i.path.join("."), i.message].filter(Boolean).join(": ")).join("; ") : "";
  console.error(`hunch: ${isLocked(e) ? "not done: another Hunch process is using this project's index. Try again in a moment" : issues || plainError(e)}`);
  process.exit(1);
});
