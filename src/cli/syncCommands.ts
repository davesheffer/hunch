// What the post-commit hook runs (sync), and the private and shared memory folders.
import type { Command } from "commander";
import { chmodSync, existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, mkdirSync, mkdtempSync, rmSync, rmdirSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, relative, dirname, basename, resolve, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { hunchPaths, hunchPathsForDir, findRoot, toPosixTarget, realpathNorm } from "../core/paths.js";
import { writeFileAtomic } from "../core/io.js";
import { boundedSpawnSync } from "../core/boundedSpawn.js";
import { answeredAbove } from "./homeCommand.js";
import { putInOrder } from "./putInOrder.js";
import { settledLine, settleFindings, settleWithNextCommit } from "../integrations/findingState.js";
import { KeptRecords } from "../store/keptRecords.js";
import { HunchStore, PRIVATE_IN_TEAM } from "../store/hunchStore.js";
import { JsonStore } from "../store/jsonStore.js";
import { syncCommit, type SyncResult } from "../synthesis/synthesize.js";
import { rangeCommits as syncRangeCommits, syncRange } from "../synthesis/syncrange.js";
import { learnRewrites, madeTogether } from "../extractors/rewrites.js";
import { settleLandings } from "../extractors/landing.js";
import { markCaptured, missedCommits } from "../synthesis/catchup.js";
import { hasRemote, isGitRepo, isGitRepoRoot, sameGitPublication, sameRemoteUrl, canonicalRemoteUrl, repositoryUsesRemote, headSha, isolatedHeadSha, rangeCommits, revExists, revParse, commitAndPushHunch, pullHunchStatus, pullHunchStatusDetailed, describePullFailure, syncExistingHunch, gitUntrackCached, gitTrackedPaths, checkoutCommonDir, separateGitDirCandidate, separateGitDirLink, hooksDir, foreignRepoEnv } from "../extractors/git.js";
import { commitMoves } from "../extractors/moves.js";
import { writeTeamConfig, migrateCommand, readTeamConfig, isTeamStoreTrusted, trustTeamStore, teamTrustFile, safeGitUrl, safeTeamRef, boundedTeamGitEnv, cloneValidatedTeamOverlay, explicitTeamRemoteContract, teamRemoteContract } from "../integrations/team.js";
import { currentBranch } from "../extractors/git.js";
import { installPostCommitHook, installPostMergeHook, installPostCheckoutHook, machineHooksLine, formatHookInstall } from "../integrations/hooks.js";
import { ensureSharedOverlayPointer } from "../integrations/worktree.js";
import { branchHasHunch } from "../integrations/setUpHere.js";
import { refreshLocalIndex } from "../integrations/gitFootprint.js";
import { sharedRemoteFor, holdsOnDefaultBranch, heldNotice, inNextCommitMode, recordHeldCaptures, reconcileHeldCaptures, stowWaiting } from "../integrations/sync.js";
import { installMergeDriver } from "../integrations/mergeDriver.js";
import { GIT_ASK_TIMEOUT_MS, ensureGitignore, ignoreHunchMemory, publishHunchMemory, HUNCH_MEMORY_DIRS, upgradeManagedGitignore, describeGitignoreUpgrade } from "../integrations/gitignore.js";
import { replacedHistoryNote } from "../integrations/replacedHistory.js";
import { regenerateGrounding, refreshExistingGrounding, refreshCommittableGrounding } from "../integrations/providers.js";
import { refreshGroundingAfterMove } from "../integrations/movedRecords.js";
import { readConfig, savingStopped, writeConfig, memoryPolicy } from "../core/config.js";
import { ensureRepoId, writeRepoProfileOrWarn, repoProfileFile } from "../core/repoProfile.js";
import { moveDraftsToOverlay as moveHldDraftsToOverlay } from "../core/hld.js";
import { personalDir, workingPrivately } from "../store/personalHome.js";
import { claimMemory, memoryFits } from "../integrations/memoryOwner.js";
import { refreshExportsAfterMove } from "../integrations/generatedExports.js";
import { refreshMadrCorpus } from "../integrations/madrManifest.js";
import { committedRecords } from "../store/committedRecords.js";
import { movePolicyArtifactsToPrivate } from "../constitution/repository.js";
import { movePublicMemoryToPrivate } from "../store/privateMigrate.js";
import { ENTITY_KINDS } from "../core/types.js";
import { EXIT_PERSON_REQUIRED, requirePerson } from "../core/personGate.js";
import { movesRecordsOut, overlayPreview } from "./overlayPreview.js";
import { resolveInvocation } from "./invocation.js";
import { openTeamStore, clearTrackedStore } from "./teamStore.js";
import {
  overlayAnchor, storeFor, parseSamples, readOverlaySetupLocal, runRepair, catchUpMoves, fail,
} from "./commandShared.js";

// ---- private (one-command setup for the private memory overlay) ------------
type OverlaySetupOpts = { repo?: string; hook: boolean; autoCommit?: boolean; sync?: boolean; migrate?: boolean; keepPublic?: boolean; trust?: boolean };

function canonicalSharedRef(repoRoot: string): string | null {
  const env = boundedTeamGitEnv();
  const refs = spawnSync("git", ["-C", repoRoot, "for-each-ref", "--format=%(refname)", "refs/remotes/origin"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
  });
  const branches = refs.status === 0
    ? refs.stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && line !== "refs/remotes/origin/HEAD")
    : [];
  if (branches.length === 1) {
    return safeTeamRef(branches[0]!.replace(/^refs\/remotes\/origin\//, "refs/heads/"));
  }
  if (branches.length > 1) return null;
  const current = spawnSync("git", ["-C", repoRoot, "symbolic-ref", "--quiet", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
  });
  return current.status === 0 ? safeTeamRef(`refs/heads/${current.stdout.trim()}`) : null;
}

/** Discover the one graph branch without consulting the overlay repository's
 * ambient remote/refspec/transport settings. An empty remote has no selected
 * ref yet; the initialized overlay's current branch supplies it afterward. */
function discoverSharedRemote(remoteUrl: string): { ref: string | null; empty: boolean } | null {
  if (!safeGitUrl(remoteUrl)) return null;
  const probe = mkdtempSync(join(tmpdir(), "hunch-shared-probe-"));
  const hooksDir = join(probe, "hooks");
  mkdirSync(hooksDir);
  try {
    const configured = spawnSync("git", ["-C", probe, "config", "--includes", "--show-scope", "--null", "--list"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: boundedTeamGitEnv(),
    });
    if (configured.status !== 0) return null;
    const fields = configured.stdout.split("\0").filter(Boolean);
    if (fields.length % 2 !== 0) return null;
    for (let i = 1; i < fields.length; i += 2) {
      const entry = fields[i]!;
      const newline = entry.indexOf("\n");
      if (newline < 1) return null;
      const key = entry.slice(0, newline).toLowerCase();
      const prefix = entry.slice(newline + 1);
      if (prefix && (/^url\..*\.insteadof$/.test(key) || /^url\..*\.pushinsteadof$/.test(key))
        && remoteUrl.startsWith(prefix)) return null;
    }
    // Bounded so a timeout kills git's whole tree, not just the root (#498).
    const listed = boundedSpawnSync("git", [
      "-C", probe,
      "-c", `core.hooksPath=${hooksDir}`,
      "ls-remote", "--refs", "--heads", "--upload-pack=git-upload-pack", remoteUrl,
    ], {
      env: boundedTeamGitEnv(),
      timeout: 15_000,
    });
    if (listed.status !== 0) return null;
    const refs: string[] = [];
    for (const line of listed.stdout.split(/\r?\n/).filter(Boolean)) {
      const match = line.match(/^[0-9a-f]{40,64}\t(refs\/heads\/.+)$/i);
      if (!match) return null;
      const ref = safeTeamRef(match[1]!);
      if (!ref) return null;
      refs.push(ref);
    }
    if (refs.length > 1) return null;
    return refs.length === 1 ? { ref: refs[0]!, empty: false } : { ref: null, empty: true };
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

function configureExistingValidatedOverlay(
  destRoot: string,
  codeRoot: string,
  requestedRemote: string,
  hasOrigin: boolean,
): { ref: string; empty: boolean } | null {
  const env = boundedTeamGitEnv();
  let addedOrigin = false;
  const rollback = (): void => {
    if (addedOrigin) spawnSync("git", ["-C", destRoot, "remote", "remove", "origin"], { stdio: "ignore", env });
  };
  if (!hasOrigin) {
    const added = spawnSync("git", ["-C", destRoot, "remote", "add", "origin", requestedRemote], { stdio: "ignore", env });
    if (added.status !== 0) return null;
    addedOrigin = true;
  }
  if (sameGitPublication(destRoot, codeRoot)) {
    rollback();
    return null;
  }

  // Prove the pre-existing local config before even branch discovery performs
  // network I/O. This catches upload/receive-pack, refspec, pushurl, mirror, URL
  // rewrite, and wrong-upstream traps before any of them can run.
  const provisionalRef = canonicalSharedRef(destRoot);
  if (!provisionalRef
    || !explicitTeamRemoteContract(destRoot, requestedRemote, destRoot, provisionalRef)) {
    rollback();
    return null;
  }
  const discovered = discoverSharedRemote(requestedRemote);
  const ref = discovered?.ref ?? (discovered?.empty ? provisionalRef : null);
  if (!discovered || !ref) {
    rollback();
    return null;
  }
  const contract = explicitTeamRemoteContract(destRoot, requestedRemote, destRoot, ref);
  if (!contract) {
    rollback();
    return null;
  }

  const hunchDir = join(destRoot, ".hunch");
  // Git needs a contained cwd, but writing the default manifest before pull
  // would make an existing committed overlay look dirty and block convergence.
  // The normal setup phase creates the actual Hunch layout after sync.
  mkdirSync(hunchDir, { recursive: true });
  if (discovered.empty) {
    if (isolatedHeadSha(destRoot)) {
      const synced = syncExistingHunch(hunchDir, codeRoot, 15_000, contract);
      if (synced !== "pushed" && synced !== "current") {
        rollback();
        return null;
      }
    }
  } else {
    const pulled = pullHunchStatus(hunchDir, {
      remote: contract,
      allowUnrelatedHistories: true,
      waitForLockMs: 5_000, // a save of a moment ago may still be on its way
    });
    if (pulled !== "updated" && pulled !== "current") {
      rollback();
      return null;
    }
    const synced = syncExistingHunch(hunchDir, codeRoot, 15_000, contract);
    if (synced !== "pushed" && synced !== "current") {
      rollback();
      return null;
    }
  }
  if (!contract.verify()) {
    rollback();
    return null;
  }
  return { ref, empty: discovered.empty };
}

type SetupPathSnapshot =
  | { kind: "missing" }
  | { kind: "file"; contents: string; mode: number }
  | { kind: "symlink"; target: string }
  | { kind: "other" };

function setupPathSnapshot(path: string): SetupPathSnapshot {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return { kind: "symlink", target: readlinkSync(path) };
    if (stat.isFile()) return { kind: "file", contents: readFileSync(path, "utf8"), mode: stat.mode & 0o777 };
    return { kind: "other" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    throw error;
  }
}

function sameSetupPathSnapshot(a: SetupPathSnapshot, b: SetupPathSnapshot): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "file" && b.kind === "file") return a.contents === b.contents && a.mode === b.mode;
  if (a.kind === "symlink" && b.kind === "symlink") return a.target === b.target;
  return true;
}

function restoreSetupPath(path: string, before: SetupPathSnapshot): void {
  const current = setupPathSnapshot(path);
  if (sameSetupPathSnapshot(current, before)) return;
  // Setup only creates/replaces ordinary files. Never recursively remove a
  // directory/device that appeared at a route path outside this invocation.
  if (current.kind === "other") return;
  if (current.kind !== "missing") rmSync(path, { force: true });
  if (before.kind === "file") {
    writeFileAtomic(path, before.contents);
    chmodSync(path, before.mode);
  } else if (before.kind === "symlink") {
    symlinkSync(before.target, path);
  }
}

type FreshOverlaySetupTransaction = {
  existingLocal: Record<string, unknown>;
  markOverlayCreated(): void;
  markLocalWrite(): void;
  markGitignoreWrite(): void;
  markTeamWrite(): void;
  markSharedPointerWrite(): void;
  markProfileWrite(): void;
  markConfigWrite(): void;
  markHookWrite(): void;
  preserveOverlayOnRollback(): void;
  rollback(): void;
};

/** Snapshot only state a fresh overlay setup can mutate outside its new clone.
 * Rollback is ownership-scoped: an overlay is removed only after this invocation
 * successfully installed it, and pre-existing route/config bytes are restored. */
function beginFreshOverlaySetup(
  root: string,
  dest: string,
  existingLocal: Record<string, unknown>,
  includeHook: boolean,
): FreshOverlaySetupTransaction {
  const localFile = join(hunchPaths(root).hunch, "local.json");
  const teamFile = join(hunchPaths(root).hunch, "team.json");
  const codeGitignore = join(root, ".gitignore");
  const commonDir = checkoutCommonDir(root) || separateGitDirCandidate(root)?.gitDir || "";
  const sharedPointer = commonDir ? join(commonDir, "hunch", "local.json") : "";
  // Registering the shared pointer can also claim a separate git dir (claimSeparateGitDir),
  // writing its checkout back-link beside the pointer; a failed setup must not leave it.
  const backLink = commonDir ? separateGitDirLink(commonDir) : "";
  const configuredHooks = includeHook ? hooksDir(root) : "";
  const hookDir = configuredHooks ? (isAbsolute(configuredHooks) ? configuredHooks : join(root, configuredHooks)) : "";
  // Setup installs both hooks together, so both must be snapshotted: restoring only one
  // while the other still points at a deleted overlay is not a rollback.
  const hookFiles = hookDir ? [join(hookDir, "post-commit"), join(hookDir, "post-merge")] : [];
  // The machine profile lives outside the repository, but a failed setup must not leave
  // an entry that would restore a removed overlay into every future clone.
  const profileFile = repoProfileFile();
  // Setup mints the committed repo_id here; a failed setup must not leave it behind.
  const configFile = hunchPaths(root).config;
  const paths = [localFile, codeGitignore, teamFile, profileFile, configFile, ...(sharedPointer ? [sharedPointer, backLink] : []), ...hookFiles];
  const snapshots = new Map(paths.map((path) => [path, setupPathSnapshot(path)] as const));
  const parentExisted = new Map([
    [dirname(localFile), existsSync(dirname(localFile))],
    ...(sharedPointer ? [[dirname(sharedPointer), existsSync(dirname(sharedPointer))] as const] : []),
    ...(hookDir ? [[hookDir, existsSync(hookDir)] as const] : []),
  ]);
  const touched: string[] = [];
  let ownsOverlay = false;
  const mark = (path: string): void => {
    if (path && !touched.includes(path)) touched.push(path);
  };
  return {
    existingLocal,
    markOverlayCreated: () => { ownsOverlay = true; },
    markLocalWrite: () => mark(localFile),
    markGitignoreWrite: () => mark(codeGitignore),
    markTeamWrite: () => mark(teamFile),
    markSharedPointerWrite: () => { mark(backLink); mark(sharedPointer); },
    markProfileWrite: () => mark(profileFile),
    markConfigWrite: () => mark(configFile),
    markHookWrite: () => { for (const f of hookFiles) mark(f); },
    // Migration is a one-way ownership handoff. Once public records have been
    // durably copied into this clone, a later setup failure may restore routing
    // files but must not delete the clone that now holds their surviving copy.
    preserveOverlayOnRollback: () => { ownsOverlay = false; },
    rollback: () => {
      for (const path of [...touched].reverse()) {
        const before = snapshots.get(path);
        if (!before) continue;
        try { restoreSetupPath(path, before); } catch { /* preserve the original setup failure */ }
      }
      if (ownsOverlay) rmSync(dest, { recursive: true, force: true });
      for (const [dir, existed] of [...parentExisted].reverse()) {
        if (!existed) {
          try { rmdirSync(dir); } catch { /* keep non-empty or concurrently-created directories */ }
        }
      }
    },
  };
}

/** `hunch shared --trust`: the one explicit step that lets this machine auto-wire
 *  the store a committed team.json advertises. Shows the exact URL being trusted. */
function trustAdvertisedTeamStore(root: string, dir: string | undefined, opts: OverlaySetupOpts): void {
  if (dir || opts.repo || opts.sync || opts.migrate) {
    return fail("--trust takes no directory and cannot be combined with --repo, --sync, or --migrate");
  }
  if (process.env.HUNCH_PRIVATE_DIR?.trim()) {
    return fail("HUNCH_PRIVATE_DIR is set, so .hunch/team.json is bypassed; unset it before trusting the team store");
  }
  const team = readTeamConfig(root);
  if (!team) {
    return fail(existsSync(join(hunchPaths(root).hunch, "team.json"))
      ? ".hunch/team.json is invalid or unsafe; refusing to trust it"
      : "no .hunch/team.json in this repository; nothing to trust");
  }
  // Consent persists only after a successful connect: openTeamStore reads the trust
  // entry, so it is written first and restored to the exact prior state on failure.
  // The connect can also write routing BEFORE it fails (this checkout's pointer, the
  // registered common-dir pointer, a separate git dir's back-link), and a registered
  // pointer is itself consent, so those are snapshotted and restored too — otherwise
  // "trust was NOT recorded" would be false in substance.
  const priorTrust = isTeamStoreTrusted(root, team);
  const commonDir = checkoutCommonDir(root) || separateGitDirCandidate(root)?.gitDir || "";
  const routing = [
    join(hunchPaths(root).hunch, "local.json"),
    ...(commonDir ? [join(commonDir, "hunch", "local.json"), separateGitDirLink(commonDir)] : []),
  ];
  const routingBefore = routing.map((path) => [path, setupPathSnapshot(path)] as const);
  const undoTrust = trustTeamStore(root, team);
  let opened: ReturnType<typeof openTeamStore>;
  try {
    opened = openTeamStore(root);
  } catch (error) {
    let reverted = true;
    for (const [path, before] of routingBefore) {
      try { restoreSetupPath(path, before); } catch { reverted = false; }
    }
    try { undoTrust(); } catch { reverted = false; }
    // The undo only removes THIS invocation's own entry: a trust entry this checkout
    // already had stays, and a concurrent process may have recorded (and kept) its own.
    const stillConsented = reverted && isTeamStoreTrusted(root, team);
    return fail(
      `could not connect to the team store: ${error instanceof Error ? error.message : String(error)}\n` +
      (stillConsented
        ? priorTrust
          ? `  · this checkout's earlier trust entry is kept (${teamTrustFile()})\n`
          : `  · trust for this checkout was recorded by another process meanwhile (${teamTrustFile()})\n`
        : reverted
        ? `  · trust was NOT recorded for this checkout (${teamTrustFile()} and its store pointers are unchanged)\n`
        : `  · trust could not be fully rolled back: remove this checkout's entry from ${teamTrustFile()} and its .hunch/local.json store pointer\n`) +
      "  · retry: `hunch shared --trust` once the store is reachable",
    );
  }
  console.log(`✓ trusted the team memory store on this machine → ${team.shared_repo}`);
  const { store, teamWired } = opened;
  console.log(teamWired
    ? `  ✓ connected to the team's shared memory store → ${teamWired}`
    : `  · already connected → ${store.privateDir}`);
  // Nothing was captured while this machine was not connected.
  const before = teamWired && revParse("@{upstream}", root) ? rangeCommits("@{upstream}", root).length : 0;
  if (before && !savingStopped(hunchPaths(root))) {
    console.log(`  · adding ${before} commit(s) you made before this to the memory:`);
    store.close();
    spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, "sync", "--range", "@{upstream}..HEAD"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  }
  console.log("  · restart your assistant in this repository so it reads the memory");
}

/** Decisions, bugs, rules and findings still in the code repository once memory lives elsewhere. */
function leftInCode(paths: ReturnType<typeof hunchPaths>): number {
  const pub = new JsonStore(paths);
  return (["decisions", "bugs", "constraints", "findings"] as const).reduce((n, kind) => n + pub.loadAll(kind).length, 0);
}

/** The store in a folder a person named: the folder itself when it is one already, else a `.hunch` in it. */
function overlayDirIn(named: string): string {
  return basename(realpathNorm(named)) === ".hunch" || existsSync(join(named, "manifest.json")) || existsSync(join(named, "decisions")) ? named : join(named, ".hunch");
}

/** Why a store can't be made here, or null. Its repository is the folder around it, so that folder
 *  must hold nothing else, and must not hold the code or be published with it. */
function overlayUnfit(root: string, hunchDir: string, named: string | undefined): string | null {
  const code = realpathNorm(root), store = realpathNorm(hunchDir), around = dirname(store);
  const holds = (outer: string, inner: string): boolean => { const r = relative(outer, inner); return !r || (!r.startsWith("..") && !isAbsolute(r)); };
  const elsewhere = `Choose a folder outside this repository, or run \`hunch private\` for the ignored .hunch-private/ folder in it.`;
  if (holds(store, code) || (named && realpathNorm(resolve(root, named)) === code)) return `${named ?? hunchDir} is this code repository, or holds it: memory saved there would be published with the code. ${elsewhere}`;
  if (existsSync(around) && isGitRepoRoot(around) && around !== code) return null;
  if (holds(around, code)) return `${around} holds this code repository, so it can't become the memory's own Git repository. ${elsewhere}`;
  if (holds(code, around) && basename(around) !== ".hunch-private"
    && spawnSync("git", ["-C", root, "check-ignore", "-q", "--", around], { stdio: "ignore", env: foreignRepoEnv(process.env), timeout: GIT_ASK_TIMEOUT_MS }).status !== 0) {
    return `${around} is inside this code repository and Git does not ignore it, so memory saved there would be published with the code. ${elsewhere}`;
  }
  // A folder named by the person becomes the repository; one they did not name must be empty.
  if (!named || overlayDirIn(resolve(root, named)) !== resolve(root, named) || !existsSync(around)) return null;
  const others = readdirSync(around).filter((f) => f !== basename(store));
  return others.length ? `The memory needs a Git repository of its own around ${store}, but ${around} holds other files. Name an empty or new folder instead.` : null;
}

/** Named nothing: this shows how things are and what would change, and a person says yes before it does. */
async function overlayCommand(dir: string | undefined, opts: OverlaySetupOpts, mode: "private" | "shared"): Promise<void> {
  if (!dir && !opts.repo && !opts.sync && !opts.migrate && !opts.keepPublic && !opts.trust) {
    const root = findRoot();
    // Where the project already has a team's memory, setting up refuses and says how to join it.
    if (existsSync(join(overlayAnchor(root), ".hunch-private", ".hunch")) || !readTeamConfig(root)) {
      let lines: string[];
      try { ({ lines } = overlayPreview(root, mode, opts)); }
      catch (error) { return fail(`${(error as Error).message}. Nothing was changed: .hunch/local.json or .hunch/config.json can't be read.`); }
      console.log(lines.join("\n"));
      const person = await requirePerson(`set up a ${mode} memory for this project`, mode);
      if (!person.ok) {
        console.error(`error: ${person.message} Nothing was changed.`);
        process.exitCode = EXIT_PERSON_REQUIRED;
        return;
      }
    }
  }
  configureOverlay(dir, opts, mode);
}

function configureOverlay(dir: string | undefined, opts: OverlaySetupOpts, mode: "private" | "shared"): void {
  let freshSetup: FreshOverlaySetupTransaction | null = null;
  let setupComplete = false;
  try {
    const root = findRoot();
    const paths = hunchPaths(root);
    const commandName = mode === "private" ? "private" : "shared";
  if (opts.trust) return trustAdvertisedTeamStore(root, dir, opts);
  if (opts.keepPublic && opts.migrate) return fail("--keep-public leaves the memory here and --migrate moves it out: choose one");
  // A repository URL reaches Git before the overlay is trusted in BOTH modes.
  // Keep private split stores private by omitting team.json, not by weakening the
  // clone transport gate: credentials stay in normal Git helpers and every setup
  // path receives the same no-checkout validation boundary.
  if (opts.repo && !safeGitUrl(opts.repo)) {
    return fail(`refusing to attach the overlay: the ${mode} remote must be a safe Git URL or absolute local path without embedded credentials`);
  }

  if ((opts.sync || opts.migrate) && workingPrivately(personalDir(root))) {
    return fail(`this clone is working privately, so nothing is sent or moved. A person first runs \`hunch work shared\`, then \`hunch ${commandName} --${opts.sync ? "sync" : "migrate"}\`.`);
  }
  if (opts.sync) {
    const s = openTeamStore(root).store;
    const target = s.privateDir;
    const remote = target ? sharedRemoteFor(s) : undefined;
    s.close();
    clearTrackedStore();
    if (!target) return fail(`no overlay configured — run \`hunch ${commandName}\` first`);
    const commitResult = commitAndPushHunch(target, "hunch: sync overlay memory", {
      push: true,
      protectedRepoRoot: root,
      remote,
    });
    if (commitResult === "pushed") console.log(`✓ committed + pushed overlay store → ${target}`);
    else {
      // A prior capture may already be committed but stranded locally after an
      // offline or raced push. Explicit --sync must retry that history even when
      // there is no fresh JSON to commit in this invocation.
      const syncResult = syncExistingHunch(target, root, undefined, remote);
      if (syncResult === "pushed") console.log(`✓ pushed existing overlay memory → ${target}`);
      else if (syncResult === "current") console.log(`· overlay memory is already current → ${target}`);
      else {
        // Nothing was sent: say why when it is known, and let scripts see it.
        console.log(commitResult === "committed" ? `✓ committed overlay store locally; push did not complete → ${target}` : `· overlay sync did not complete → ${target}`);
        const replaced = replacedHistoryNote(target, mode);
        if (replaced) console.error(`⚠ ${replaced}`);
        if (hasRemote(target)) process.exitCode = 1;
      }
    }
    return;
  }

  // 1) resolve the overlay store's hunch dir (holds decisions/, bugs/, …)
  let hunchDir: string;
  let selectedSharedRef: string | null = null;
  // Anchor the default store at the MAIN worktree root: a linked worktree can be
  // `git worktree remove`d, which would take the store (and every other worktree's
  // absolute pointer to it) down with it. An explicit [dir] still resolves from here.
  const anchor = overlayAnchor(root);
  if (opts.repo) {
    const dest = join(anchor, ".hunch-private");
    // Canonicalize once in the invocation context so clone, attach, fetch, and
    // push cannot reinterpret a relative local URL. Also preflight the old
    // destination-relative interpretation: an existing overlay may already
    // have been vulnerable to that spelling, and no external operation is safe
    // until BOTH interpretations are known to be outside the code publication.
    const requestedRemote = canonicalRemoteUrl(opts.repo, process.cwd());
    if (!requestedRemote
      || repositoryUsesRemote(root, requestedRemote)
      || repositoryUsesRemote(root, opts.repo, dest)) {
      return fail("the private/shared overlay remote must be different from every remote configured for the code repository and from the code repository itself");
    }
    if (!existsSync(dest)) {
      const localFile = join(paths.hunch, "local.json");
      let existingLocal: Record<string, unknown>;
      try {
        existingLocal = readOverlaySetupLocal(localFile);
      } catch {
        return fail(`refusing to overwrite malformed local configuration: ${localFile}`);
      }
      freshSetup = beginFreshOverlaySetup(root, dest, existingLocal, opts.hook);
      const cloned = cloneValidatedTeamOverlay(requestedRemote, process.cwd(), dest, { timeoutMs: 15_000 });
      if (!cloned) {
        return fail(`could not clone and validate exactly one safe ${mode} overlay branch (or an empty repository) at ${opts.repo}`);
      }
      freshSetup.markOverlayCreated();
      selectedSharedRef = cloned.sharedRef;
    } else {
      // Establish an exact repository boundary BEFORE any remote inspection or
      // mutation. `git -C dest` otherwise walks up to the code repo; an empty
      // code-repo origin once caused this branch to attach the memory remote and
      // push source code into it.
      const destRoot = realpathNorm(dest);
      const overlayEnv = boundedTeamGitEnv();
      if (!isGitRepoRoot(destRoot)) spawnSync("git", ["init", "-q", destRoot], { stdio: "ignore", env: overlayEnv });
      if (!isGitRepoRoot(destRoot) || sameGitPublication(destRoot, root)) {
        return fail(`refusing to attach the overlay remote: ${dest} is not a standalone Git repository distinct from the code repository`);
      }
      // NEVER silently ignore --repo when the store dir already exists: same remote →
      // freshen; no remote → attach + converge; different remote → refuse loudly.
      const cur = spawnSync("git", ["-C", dest, "remote", "get-url", "origin"], { encoding: "utf8", env: overlayEnv });
      const existingUrl = cur.status === 0 ? cur.stdout.trim() : "";
      if (existingUrl && sameRemoteUrl(existingUrl, destRoot, requestedRemote, destRoot)) {
        const configured = configureExistingValidatedOverlay(destRoot, root, requestedRemote, true);
        if (!configured) {
          return fail(`could not prove and converge ${dest} with the exact ${mode} URL and canonical branch at ${opts.repo}`);
        }
        selectedSharedRef = configured.ref;
        console.log(`  · ${dest} already tracks ${opts.repo} — safely refreshed the latest memory`);
      } else if (!existingUrl) {
        const configured = configureExistingValidatedOverlay(destRoot, root, requestedRemote, false);
        if (!configured) {
          return fail(`could not attach ${dest}: the exact ${mode} URL, transport, and canonical branch could not be proved`);
        }
        selectedSharedRef = configured.ref;
        console.log(configured.empty
          ? `  · attached the existing local store ${dest} to the empty remote ${opts.repo}`
          : `  · attached the existing local store ${dest} to ${opts.repo} (merged + pushed)`);
      } else {
        return fail(
          `${dest} already tracks a DIFFERENT remote:\n    current: ${existingUrl}\n    requested: ${opts.repo}\n` +
          `Refusing to silently re-point your memory. Move that directory aside, or pass an explicit dir: \`hunch ${commandName} <dir> --repo <url>\`.`,
        );
      }
    }
    const destRoot = realpathNorm(dest);
    if (!isGitRepoRoot(destRoot) || sameGitPublication(destRoot, root)) {
      return fail(`refusing to use the overlay clone: ${dest} is not a standalone Git repository distinct from the code repository`);
    }
    hunchDir = join(dest, ".hunch");
  } else {
    hunchDir = dir ? overlayDirIn(resolve(root, dir)) : join(anchor, ".hunch-private", ".hunch");
    // An empty store beside a team's advertised one is neither: every later command refuses it.
    const team = dir || existsSync(hunchDir) ? null : readTeamConfig(root);
    if (team) return fail(`this repository already has a shared memory (${team.shared_repo}). To join it, run \`hunch shared --trust\`; to keep your work to yourself after that, \`hunch work private\`.`);
  }

  // 2) create the layout (decisions/, manifest, …) so it's queryable immediately.
  // Resolve final-component symlinks before choosing the overlay repository root:
  // setup and later commits must operate on the same physical repository.
  const unfit = opts.repo ? null : overlayUnfit(root, hunchDir, dir);
  if (realpathNorm(hunchDir) === realpathNorm(paths.hunch) && !(unfit && dir && realpathNorm(resolve(root, dir)) === realpathNorm(root))) {
    return fail("the private/shared overlay must not resolve to the public .hunch directory");
  }
  if (unfit) return fail(unfit);
  const fits = memoryFits(root, hunchDir);
  if (fits.refused) return fail(`${opts.repo ?? hunchDir}: ${fits.refused}`);
  mkdirSync(dirname(hunchDir), { recursive: true });
  new JsonStore(hunchPathsForDir(hunchDir)).ensureDirs();
  const inv = resolveInvocation();
  // Install the structured merge driver IN the overlay repo so concurrent captures from
  // multiple machines/worktrees merge by RECORD ID (no manual conflict resolution) when the
  // two-way auto-sync pulls before pushing. The overlay repo root is the parent of its .hunch.
  const overlayRoot = dirname(realpathNorm(hunchDir));
  // CRITICAL (bug_overlay_clobber): the overlay is always its own repository,
  // even with auto-commit disabled. This makes the privacy boundary structural
  // rather than dependent on a later staged-file heuristic.
  if (!isGitRepoRoot(overlayRoot)) spawnSync("git", ["init", "-q", overlayRoot], {
    stdio: "ignore",
    env: boundedTeamGitEnv(),
  });
  if (!isGitRepoRoot(overlayRoot) || sameGitPublication(overlayRoot, root)) {
    return fail("the private/shared overlay must be a standalone Git repository distinct from the code repository");
  }
  installMergeDriver(overlayRoot, inv.own);
  // The overlay can itself host a Hunch CLI process (most notably Git invoking
  // `hunch merge-driver` with the overlay as cwd). Keep its derived SQLite files
  // out of the memory repo, or the next JSON-only auto-flush correctly refuses
  // the non-memory stage and strands an otherwise valid team capture.
  ensureGitignore(overlayRoot);

  // 3) record the path in a GITIGNORED local config — auto-detected, no env var, and
  //    the MCP server picks it up too. Atomic write (con_902759b3dc) since it's under .hunch/.
  mkdirSync(paths.hunch, { recursive: true }); // tolerate a repo where `hunch init` hasn't run yet
  // Store a repo-relative POSIX path when the store lives INSIDE the repo (portable +
  // OS-clean — survives a repo move, resolves the same on any OS); an absolute path for
  // a store elsewhere on disk. Resolution (env || local.json) re-resolves against root.
  const rel = relative(root, hunchDir);
  const stored = rel && !rel.startsWith("..") && !isAbsolute(rel) ? toPosixTarget(rel) : hunchDir;
  const localFile = join(paths.hunch, "local.json");
  let existingLocal: Record<string, unknown>;
  try {
    existingLocal = freshSetup?.existingLocal ?? readOverlaySetupLocal(localFile);
  } catch {
    return fail(`refusing to overwrite malformed local configuration: ${localFile}`);
  }
  freshSetup?.markLocalWrite();
  writeFileAtomic(localFile, JSON.stringify({ ...existingLocal, privateDir: stored, autoCommit: !!opts.autoCommit, mode }, null, 2) + "\n");
  freshSetup?.markGitignoreWrite();
  ensureGitignore(root); // keeps .hunch/local.json + .hunch-private/ out of git

  // SHARED mode with a remote: publish the store's URL in a COMMITTED team.json, so a
  // fresh clone / new teammate / headless agent auto-connects on `hunch init` (or MCP
  // server start) — everyone resolves the same single source of truth. Private mode
  // never publishes its URL.
  let teamNote = "";
  let setupSharedRemote: ReturnType<typeof teamRemoteContract> = null;
  if (mode === "shared" && opts.repo) {
    const sharedRef = selectedSharedRef ?? canonicalSharedRef(overlayRoot);
    if (!sharedRef) return fail("could not select one canonical branch for the shared memory repository");
    freshSetup?.markTeamWrite();
    writeTeamConfig(root, { shared_repo: opts.repo, shared_ref: sharedRef });
    // The author typed this URL, which is the consent teammates give with --trust.
    const published = readTeamConfig(root);
    if (published) trustTeamStore(root, published);
    // Bind the graph epoch immediately, in clone-local Git metadata. Waiting
    // until the next command would let a coherent team.json+origin repoint
    // relabel this clone after setup but before its first normal open.
    setupSharedRemote = teamRemoteContract(root, overlayRoot);
    if (!setupSharedRemote) {
      return fail("the shared overlay route could not be bound to this clone after setup");
    }
    teamNote = "  ✓ published .hunch/team.json (commit it) — teammates, worktrees, and agents auto-connect\n";
  }

  // Also register the overlay at the SHARED git common dir, so EVERY worktree of this repo
  // (current + future, any branch) auto-discovers the same memory with zero per-worktree
  // setup. Stored ABSOLUTE — a linked worktree resolves relative paths from its OWN root, so
  // only an absolute path survives the move. Lives under .git/ (never tracked; nothing to ignore).
  let worktreeNote = "";
  freshSetup?.markSharedPointerWrite();
  if (ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode, true)) {
    worktreeNote = "  ✓ registered in the git common dir — shared by every worktree of this repo, on any branch\n";
    // This machine's profile for the origin lets a fresh clone restore the same overlay; the
    // committed repo id lets a clone with no network origin (a local path) find it too.
    freshSetup?.markConfigWrite();
    worktreeNote += repoIdNote(root);
    if (fits.warn) worktreeNote += `  ⚠ ${fits.warn}\n`;
    freshSetup?.markProfileWrite();
    writeRepoProfileOrWarn(root, { privateDir: resolve(hunchDir), mode, autoCommit: !!opts.autoCommit });
  } else {
    worktreeNote = "  ⚠ could not register the overlay in this checkout's git common dir, so Hunch will not use .hunch/local.json here; set HUNCH_PRIVATE_DIR to this overlay instead\n";
  }

  // 4) route post-commit synthesis to the overlay (local hook, never committed)
  let hookNote = "";
  if (opts.hook && isGitRepo(root)) {
    freshSetup?.markHookWrite();
    const h = installPostCommitHook(root, inv.shell, { private: true, commit: opts.autoCommit, localOnly: mode === "private" });
    const note = (lines: string[]): string => lines.map((l) => `${l}\n`).join("");
    hookNote = note(formatHookInstall(root, "post-commit hook", h, ` — captured decisions route here${opts.autoCommit ? " (auto-commit+push on)" : ""}`));
    const pm = installPostMergeHook(root, inv.shell);
    hookNote += note(formatHookInstall(root, "post-merge hook", pm, " (squash-merge provenance repair + re-syncs grounding docs after a merge that brought memory in)"));
    const pc = installPostCheckoutHook(root, inv.shell);
    hookNote += note(formatHookInstall(root, "post-checkout hook", pc, " (workspace ledger: this machine's branches + worktrees sync through the overlay)"));
    hookNote += note(machineHooksLine(root));
  }

  // Private means private: unless the person keeps the records here, or this repository says which
  // kinds stay public, `hunch private` moves the memory out and lets none back in.
  const moveAll = !!opts.migrate || (!opts.keepPublic && movesRecordsOut(root, mode));

  // 5) one-time migration: MOVE existing public memory INTO the overlay, then make
  //    THIS repo code-only. Records are absorbed (union by id) BEFORE the public
  //    store is emptied, so an interrupted run never loses memory.
  let migrateNote = "";
  const keptOut = (): boolean => { const now = new HunchStore(paths); try { return now.memoryPolicy.home === "overlay"; } finally { now.close(); } };
  if (opts.keepPublic && keptOut()) {
    // "repo" said out loud, because a clone keeps the old answer for branches that say nothing.
    writeConfig(paths, { memory: { home: "repo" } });
    ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode);
    publishHunchMemory(root);
    migrateNote = "  ✓ new records are saved in this repository again. Commit .hunch/config.json and .gitignore\n" +
      `  · what moved out before stays in ${hunchDir}, and your assistant still reads it\n`;
  } else if (moveAll) {
    const real = realpathNorm(hunchDir); // the folder may be a link; what moves goes to the place itself
    const pub = new JsonStore(paths);
    pub.attachKept(KeptRecords.open(root, paths.hunch));
    const priv = new JsonStore(hunchPathsForDir(real));
    const res = movePublicMemoryToPrivate(pub, priv);
    // The Constitution migration below deletes each public artifact category
    // after copying it. Transfer ownership of a fresh clone before that first
    // destructive seam: failures before here leave public memory intact and may
    // remove the clone; failures from here onward retain the migrated clone.
    freshSetup?.preserveOverlayOnRollback();
    const constitutionMoved = movePolicyArtifactsToPrivate(paths.hunch, real);
    const designsMoved = moveHldDraftsToOverlay(root, real);
    for (const kind of ENTITY_KINDS) pub.dropAll(kind); // public store now empty on disk
    if (process.env.HUNCH_TEST_FAIL_OVERLAY_MIGRATION_AFTER_PUBLIC_DROP === "1") {
      throw new Error("injected late overlay migration failure after public memory drop");
    }
    const wasPublished = isGitRepo(root) && gitTrackedPaths(root, HUNCH_MEMORY_DIRS).length > 0;
    if (isGitRepo(root)) gitUntrackCached(root, HUNCH_MEMORY_DIRS); // stop publishing it
    ignoreHunchMemory(root);
    // Without a policy a record not marked private still landed in the public store: gitignored,
    // so it never left this machine, while a rule's text went into the committed AGENTS.md.
    if (memoryPolicy(readConfig(paths)).home !== "overlay") writeConfig(paths, { memory: { home: "overlay", public_kinds: [] } });
    ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode); // this clone keeps the policy too, for older branches
    const gstore = new HunchStore(paths); // public store is empty → grounding shows no memory
    const grounding = opts.migrate ? regenerateGrounding(root, gstore) : refreshExistingGrounding(root, gstore, { asked: true });
    // A document made from those records tells the same story, and is committed with the move.
    const documents = refreshExportsAfterMove(gstore, root);
    const telling = refreshGroundingAfterMove(root, gstore, false);
    const leftDocs = [...new Set([...documents.kept, ...(telling.generated ?? []), ...telling.published.map((p) => p.doc), ...telling.failed.map((f) => f.doc)])];
    gstore.close();
    claimMemory(root, real);
    const migrationCommit = !opts.migrate && !opts.autoCommit ? null : commitAndPushHunch(real, "hunch: absorb public memory into private overlay", {
      push: true,
      protectedRepoRoot: root,
      remote: setupSharedRemote ?? undefined,
    }); // durable
    const breakdownParts = Object.entries(res.moved).map(([k, n]) => `${n} ${k}`);
    if (constitutionMoved.policies) breakdownParts.push(`${constitutionMoved.policies} policies`);
    if (constitutionMoved.proofs) breakdownParts.push(`${constitutionMoved.proofs} proofs`);
    if (constitutionMoved.plans) breakdownParts.push(`${constitutionMoved.plans} proof plans`);
    if (constitutionMoved.evidence) breakdownParts.push(`${constitutionMoved.evidence} evidence events`);
    if (constitutionMoved.corpora) breakdownParts.push(`${constitutionMoved.corpora} proof corpora`);
    if (constitutionMoved.dispositions) breakdownParts.push(`${constitutionMoved.dispositions} history dispositions`);
    if (constitutionMoved.shadow) breakdownParts.push(`${constitutionMoved.shadow} shadow records`);
    if (designsMoved) breakdownParts.push(`${designsMoved} design draft(s)`);
    const breakdown = breakdownParts.join(", ") || "0 records";
    migrateNote =
      `  ✓ migrated public memory → overlay (${breakdown}); public store emptied\n` +
      `  ✓ untracked + gitignored the .hunch memory tree — this repo is now CODE-ONLY\n` +
      "  ✓ every new record goes to the overlay from now on (memory.home in .hunch/config.json, commit it)\n" +
      (grounding.length ? `  ✓ regenerated ${grounding.length} grounding file(s) (CLAUDE.md, AGENTS.md, …) — no public memory shown\n` : "") +
      (migrationCommit === "pushed"
        ? "  ✓ committed + pushed the private overlay\n"
        : migrationCommit === "committed"
          ? `  ✓ committed the private overlay locally${hasRemote(overlayRoot) ? "; push did not complete" : ""}\n`
          : "  ⚠ private overlay files remain local; no memory commit was created\n") +
      (wasPublished ? "  ⚠ what was already committed here stays readable in this repository's git history; Hunch does not rewrite history\n" : "") +
      (documents.changed.length ? `  ✓ ${documents.changed.join(", ")} written again without what moved\n` : "") +
      (leftDocs.length ? `  ⛔ still tell${leftDocs.length === 1 ? "s" : ""} what moved: ${leftDocs.join(", ")}. Remove it there before you commit\n` : "") +
      `  next: review, then commit the PUBLIC repo:\n` +
      `      git add -A && git commit -m "chore: move engineering memory to a private overlay" && git push\n`;
  } else {
    // Re-running setup on a repo migrated by an older release upgrades its private-only
    // block in place and stops publishing memory dirs that block did not yet list.
    const upgraded = describeGitignoreUpgrade(upgradeManagedGitignore(root));
    if (upgraded.length) migrateNote = upgraded.map((line) => `  ✓ ${line}\n`).join("");
    const left = mode === "shared" && memoryPolicy(readConfig(paths)).home !== "overlay" ? leftInCode(paths) : 0;
    if (left) migrateNote += `  ⚠ ${left} older record(s) stay committed in THIS repository. They are still read, but a new decision can't replace one of them there.\n    Move them to the shared memory: ${migrateCommand(root)}\n`;
  }
  // team.json changes what the assistant docs say about where memory is. Write that now, so it is
  // committed with it, and not later as a change on every teammate's machine.
  if (teamNote && !opts.migrate) {
    const gstore = new HunchStore(paths);
    try {
      const docs = refreshExistingGrounding(root, gstore, { asked: true });
      if (docs.length) teamNote += `  ✓ ${docs.join(", ")} now say${docs.length === 1 ? "s" : ""} the memory is kept outside this repository (commit too)\n`;
    } finally { gstore.close(); }
  }

  const lead = mode === "private"
    ? `✓ private overlay enabled → ${hunchDir}\n`
    : `✓ shared overlay enabled → ${hunchDir}\n`;
  const tail = mode === "private" && memoryPolicy(readConfig(paths)).home === "overlay"
    ? "  every record routes to the overlay; none is written to this repository.\n  override per-shell with HUNCH_PRIVATE_DIR; CI / public PR comments stay public-only."
    : mode === "private"
    ? "  ⚠ only commit captures and records marked private go to the overlay. Any other record is still committed in THIS repository.\n    To keep all of it out of this repository: hunch private --migrate\n  record sensitive items with private:true (any hunch_record_* tool)\n  override per-shell with HUNCH_PRIVATE_DIR; CI / public PR comments stay public-only."
    : "  UNIFIED: every capture (decisions, bugs, constraints, runbooks) routes HERE — one source of truth\n  across branches, worktrees, teammates, and agents. Override per-shell with HUNCH_PRIVATE_DIR if needed.";
  console.log(
    lead +
    "  ✓ recorded in .hunch/local.json (gitignored) — auto-detected, no env var or shell-profile edit\n" +
    worktreeNote +
    teamNote +
    hookNote +
    migrateNote +
    tail,
  );
  setupComplete = true;
  } finally {
    if (freshSetup && !setupComplete) freshSetup.rollback();
  }
}

/** Record the committed repo id the machine profile is also keyed by; the line to print, if any. */
function repoIdNote(root: string): string {
  try {
    return ensureRepoId(root).minted
      ? "  ✓ recorded repo_id in .hunch/config.json (commit it) — clones without a network origin find this overlay too\n"
      : "";
  } catch (error) {
    return `  ⚠ ${(error as Error).message}; clones without a network origin will not find this overlay\n`;
  }
}

export function registerSyncCommands(program: Command): void {
  // ---- sync (post-commit hook) ----------------------------------------------
  program
    .command("sync")
    .description("Put memory, documents and team in order, and say what needs you. With a commit or an option it saves a decision from a commit; the git hook does that for you.")
    .argument("[sha]", "save a decision from this commit")
    .option("--from-hook", "invoked by the git hook")
    .option("--quiet", "minimal output")
    .option("--force", "re-synthesize even if a decision already exists for the commit")
    .option("--private", "write the synthesized decision into the configured overlay (HUNCH_PRIVATE_DIR), not the public store")
    .option("--overlay", "alias of --private")
    .option("--commit", "after a capture, also git add+commit the repo the decision landed in (default: follows auto-commit, ON unless opted out) — the overlay is also pushed; the public .hunch/ rides your next push")
    .option("--no-commit", "skip the auto-commit for this capture even when auto-commit is on")
    .option("--deep", "Deep Synthesis: sample the initiating provider repeatedly; never switch accounts")
    .option("--verify", "Critic pass: audit the draft against its commit, prune unsupported alternatives/consequences, down-weight weak grounding (extra provider call; advisory)")
    .option("--samples <n>", "sample the initiating provider n times and reconcile (default 2 under --deep)")
    .option("--range <a..b>", "capture every non-merge commit in a range (e.g. ORIG_HEAD..HEAD after a pull or server-side merge); deterministic drafts unless --synthesize")
    .option("--max <n>", "with --range: capture at most the newest n commits (default 20, max 500)")
    .option("--synthesize", "with --range: use the configured synthesis provider, like plain sync")
    .action(async (sha: string | undefined, opts: { fromHook?: boolean; quiet?: boolean; force?: boolean; private?: boolean; overlay?: boolean; commit?: boolean; deep?: boolean; verify?: boolean; samples?: string; range?: string; max?: string; synthesize?: boolean }) => {
      const quietFail = (msg: string) => { if (opts.quiet) process.exitCode = 1; else fail(msg); };
      if (!sha && !Object.keys(opts).length) {
        if (answeredAbove(findRoot(), ["sync"])) return;
        const { store, root, teamPullStatus, teamPullDetail } = storeFor({ requireFreshTeamMemory: true });
        try {
          const own = store.mode === "private" && store.privateDir && !store.workingPrivately && hasRemote(store.privateDir) ? pullHunchStatusDetailed(store.privateDir, { waitForLockMs: 5_000 }) : null;
          const detail = own?.detail ?? teamPullDetail;
          console.log(await putInOrder(store, root, { pulled: own?.status ?? teamPullStatus, why: detail && describePullFailure(detail) }, () => catchUpMoves(store, root)));
        } finally { store.close(); }
        return;
      }
      if (opts.range !== undefined && sha) return quietFail("pass either a [sha] or --range, not both");
      if (opts.range === undefined && (opts.max !== undefined || opts.synthesize)) return quietFail("--max/--synthesize need --range");
      if (opts.range !== undefined && !opts.synthesize && (opts.deep || opts.verify)) return quietFail("--deep/--verify need --synthesize with --range");
      if (opts.range !== undefined && !opts.synthesize && opts.samples !== undefined) return quietFail("--samples needs --synthesize with --range");
      let max = 20;
      if (opts.max !== undefined) {
        max = /^\d+$/.test(opts.max) ? Number(opts.max) : NaN;
        if (!Number.isInteger(max) || max < 1 || max > 500) return quietFail(`--max must be a positive integer up to 500 (got "${opts.max}")`);
      }
      if (sha && !opts.fromHook && isGitRepo(findRoot()) && !revExists(sha, findRoot())) return quietFail(`no commit "${sha}" in this repository`);
      // Range mode resolves its commits BEFORE opening the store, so a rejected range
      // never scaffolds .hunch/ in an uninitialised repo.
      let rangeShas: { shas: string[]; total: number } | null = null;
      if (opts.range !== undefined) {
        const gitRoot = findRoot();
        if (!isGitRepo(gitRoot)) return quietFail("sync needs a git repo");
        try {
          rangeShas = syncRangeCommits(opts.range, gitRoot, max);
        } catch (e) {
          return quietFail((e as Error).message);
        }
        // An empty range writes nothing, so it must not scaffold .hunch/ either.
        if (!rangeShas.total) {
          if (!opts.quiet) console.log(`Range ${opts.range}: no commits.`);
          return;
        }
      }
      const { store, root } = storeFor();
      if (!isGitRepo(root)) return opts.quiet ? undefined : fail("sync needs a git repo");
      // In unified ("shared") mode every capture routes to the overlay — the sync path
      // must agree with captureHome so all writers home records identically.
      const toOverlay = !!(opts.private || opts.overlay || store.unified);
      // The hook may still carry --private from an earlier split overlay; there it means "the overlay".
      if (opts.private && !opts.fromHook && store.refusesPrivate) { store.close(); return quietFail(PRIVATE_IN_TEAM); }
      if (toOverlay && !store.hasPrivate) { store.close(); return opts.quiet ? undefined : fail("--private/--overlay needs HUNCH_PRIVATE_DIR set to an overlay store"); }
      // From a hook on a branch without `.hunch/` (memory is in an overlay): it stays without one.
      if (!opts.fromHook || branchHasHunch(root)) store.json.ensureDirs();
      // next-commit: the user's commit may have taken held files with it; drop them first.
      if (opts.fromHook) {
        reconcileHeldCaptures(hunchPaths(root).hunch);
        try { learnRewrites(root); store.json.refreshKept(); } catch { /* the next commit tries again */ }
      }
      // The hook names the commit it ran for; HEAD may have moved on since (hooks.ts block()).
      const hooked = opts.fromHook && !sha && !!process.env.HUNCH_COMMIT;
      const made = { branch: hooked ? process.env.HUNCH_COMMIT_BRANCH ?? "" : currentBranch(root) };
      const target = sha || (hooked ? process.env.HUNCH_COMMIT! : headSha(root));
      // Self-repair rides every sync (Phase 5, §59.5): a commit's renames heal the
      // exact-path bindings they break. Sync defers the repair commit so every
      // touched home is flushed at most once after all capture/review writes.
      // Fail open — a repair error must never take the capture path down.
      // Range mode is capture-only: renames inside a range are not healed here (no repair,
      // no binding rewrites). Drift surfaces any stale binding and `hunch repair --apply`
      // heals it.
      let publicRepairTouched = false;
      let privateRepairTouched = false;
      let repairedBindings = 0;
      let landedHere = "";
      if (opts.fromHook) {
        try {
          const settled = settleLandings(store, root, { sha: revParse(target, root), branch: made.branch });
          publicRepairTouched = settled.homes.has("public");
          privateRepairTouched = settled.homes.has("private");
          landedHere = [...settled.landed].find(([, to]) => to === target)?.[0] ?? "";
        } catch { /* the next commit or merge tries again */ }
      }
      // These two change records others have: they wait until the clone is shared again.
      const alone = store.workingPrivately;
      if (!rangeShas && !alone) {
        try {
          const repaired = runRepair(store, root, commitMoves(target, root), true, { commitMode: "deferred" });
          if (repaired?.applied) {
            publicRepairTouched ||= repaired.publicTouched;
            privateRepairTouched ||= repaired.privateTouched;
            repairedBindings = repaired.plan.rewrites.length + repaired.policyRewrites.length;
            if (!opts.quiet) console.log(`  ↳ repaired ${repairedBindings} memory binding(s) after rename`);
          }
          // Moves a `git pull --rebase` brought: no hook ran for those.
          if (opts.fromHook) {
            const caught = catchUpMoves(store, root);
            publicRepairTouched ||= caught.homes.has("public");
            privateRepairTouched ||= caught.homes.has("private");
            repairedBindings += caught.count;
          }
        } catch { /* repair is best-effort; drift still surfaces anything left behind */ }
      }
      let findingsSettled = 0;
      if (!alone) try {
        const later = !!opts.fromHook && inNextCommitMode(hunchPaths(root).hunch);
        const { settled, homes } = settleFindings(store, root, later ? ["private"] : undefined);
        if (later) settleWithNextCommit(store, root);
        publicRepairTouched ||= homes.has("public");
        privateRepairTouched ||= homes.has("private");
        findingsSettled = settled.length;
        if (!opts.quiet) for (const s of settled) console.log(`  ↳ ${settledLine(s)}`);
        if (settled.length) store.reindex();
      } catch { /* the next commit tries again */ }
      let results: SyncResult[];
      if (opts.range !== undefined && rangeShas) {
        const ranged = await syncRange(store, root, rangeShas, {
          force: opts.force,
          private: toOverlay,
          localOnly: !opts.synthesize || (toOverlay && store.mode === "private"),
          deep: opts.deep,
          verify: opts.verify,
          samples: parseSamples(opts.samples),
          onCommit: (commitSha, out) => {
            if (opts.quiet) return;
            if (out.status === "written") console.log(`  ✓ ${commitSha.slice(0, 8)} ${(out.decision?.title ?? "").slice(0, 64)}`);
            if (out.status === "written" && out.fallbackReason) console.log(`    ⚠ heuristic draft instead: ${out.fallbackReason}`);
            else if (out.status !== "written") console.log(`  · ${commitSha.slice(0, 8)} skipped: ${out.reason}`);
          },
        });
        results = ranged.results.map((x) => x.result);
        if (!opts.quiet) {
          if (ranged.total > ranged.shas.length) console.log(`  ↳ ${ranged.total - ranged.shas.length} older commit(s) not captured (raise --max)`);
          const w = results.filter((x) => x.status === "written").length;
          console.log(`Range ${opts.range}: ${w} captured, ${results.length - w} skipped.`);
        }
        if (results.some((x) => x.status === "written")) store.reindex();
      } else {
        const capture = {
          force: opts.force,
          private: toOverlay,
          // A split-private overlay is sensitive/local by definition. A shared store
          // is an explicit team policy and may keep its configured synthesis provider.
          localOnly: toOverlay && store.mode === "private",
          deep: opts.deep,
          verify: opts.verify,
          samples: parseSamples(opts.samples),
        };
        const r: SyncResult = landedHere ? { status: "skipped", reason: `this commit is branch ${landedHere}, squashed: its decisions are already recorded` } : await syncCommit(store, root, target, { ...capture, ...(opts.fromHook ? { from: made } : {}) });
        results = [r];
        if (opts.fromHook) {
          const missed = missedCommits(root).filter((c) => c.sha !== target);
          for (const picked of madeTogether(root, target)) if (!missed.some((c) => c.sha === picked)) missed.push({ sha: picked, branch: made.branch ?? "", at: 0, amended: null });
          for (const c of missed) {
            try { results.push(await syncCommit(store, root, c.sha, { private: toOverlay, localOnly: true, from: { branch: c.branch } })); } catch { /* the next capture tries again */ }
          }
          markCaptured(root, [target, ...missed.map((c) => c.sha)]);
          if (r.status !== "written" && results.some((x) => x.status === "written")) store.reindex();
        }
        if (r.status === "written") {
          store.reindex();
          if (!opts.quiet) console.log(`✓ captured decision ${r.decision?.id} via ${r.provider}: "${r.decision?.title}"`);
          if (!opts.quiet && r.fallbackReason) console.log(`  ⚠ heuristic draft instead: ${r.fallbackReason}`);
        } else if (!opts.quiet) {
          console.log(`· skipped: ${r.reason}`);
        }
      }
      const doCommit = opts.commit ?? store.autoCommit;
      const written = results.filter((x) => x.status === "written");
      const captureMessage = (home: SyncResult[]) => home.length === 1
        ? `hunch: capture ${home[0]!.decision?.id ?? "decision"}`
        : `hunch: capture ${home.length} decisions`;
      // The MADR projection tracks the graph automatically once adopted, the way the
      // SQLite index does — a user who ran `hunch export-adr` once never runs it again.
      // Best-effort and last-write-wins-free: a hand-edited file is skipped, not
      // clobbered, and any failure here must never affect the capture that preceded it.
      try {
        const refreshed = refreshMadrCorpus(committedRecords(store, root)("decisions"), root, new Date().toISOString());
        if (refreshed && !opts.quiet && (refreshed.written || refreshed.removed || refreshed.skippedEdited.length)) {
          const skipped = refreshed.skippedEdited.length ? `, ${refreshed.skippedEdited.length} hand-edited file(s) left alone` : "";
          console.log(`  ↳ ADR corpus refreshed: ${refreshed.written} written, ${refreshed.removed} removed${skipped} (${refreshed.dir}/)`);
        }
      } catch (e) {
        if (!opts.quiet) console.log(`  ↳ ADR corpus refresh skipped safely: ${(e as Error).message}`);
      }
      // A local graph follows HEAD here; it is gitignored, so it never needs a commit.
      if (opts.fromHook) {
        try { refreshLocalIndex(store, root, { force: true, components: true }); } catch { /* the next commit retries */ }
      }
      // Refresh grounding once, after every capture, then fold
      // each home's artifacts into at most one memory commit.
      // The home syncCommit wrote, not the flag: a memory policy can home decisions in the
      // overlay without --private, and a public commit there would land nothing but grounding.
      const writtenPublic = written.filter((x) => x.home !== "private");
      const writtenPrivate = written.filter((x) => x.home === "private" && !store.keepsPersonal("decisions")); // kept on this machine: nothing to push
      const publicCapture = writtenPublic.length > 0;
      const privateCapture = writtenPrivate.length > 0;
      const publicNeedsFlush = publicCapture || publicRepairTouched;
      // The auto-commit policy hold (publicCommitHold) covers the post-commit hook too. Its
      // baked-in --commit is the installed auto-commit default, so only a --commit typed by
      // hand overrides it.
      // Decided before the grounding refresh: a held capture leaves tracked docs at HEAD,
      // so `git commit -a` cannot commit counts whose record it leaves untracked.
      const publicHeld = doCommit && publicNeedsFlush && (opts.fromHook || opts.commit === undefined) && holdsOnDefaultBranch(hunchPaths(root).hunch);
      // next-commit (#729): the hook never touches a grounding doc, whatever this machine's autoCommit says.
      const hookInNextCommit = !!opts.fromHook && inNextCommitMode(hunchPaths(root).hunch);
      const groundingToStage = publicNeedsFlush && !publicHeld && !hookInNextCommit ? refreshCommittableGrounding(root, store) : [];
      if (!opts.fromHook && (written.length > 0 || publicRepairTouched)) {
        const healed = refreshExistingGrounding(root, store);
        const refreshed = [...new Set([...groundingToStage.map((file) => relative(root, file)), ...healed])];
        if (refreshed.length && !opts.quiet) console.log(`  ↳ grounding refreshed: ${refreshed.join(", ")}`);
      }
      if (doCommit) {
        const privateNeedsFlush = privateCapture || privateRepairTouched;
        // Record what the hold leaves behind, so a later state write does not sweep it in.
        if (publicHeld) recordHeldCaptures(hunchPaths(root).hunch);
        if (publicHeld && !opts.quiet) console.log(`  ↳ ${heldNotice(hunchPaths(root).hunch)}`);
        const publicResult = publicNeedsFlush && !publicHeld
          ? commitAndPushHunch(
              hunchPaths(root).hunch,
              publicCapture
                ? captureMessage(writtenPublic)
                : repairedBindings ? `hunch: repair ${repairedBindings} binding(s) after rename` : findingsSettled ? "hunch: settle what a commit fixed" : "hunch: note where branch work went",
              { push: false, alsoStage: groundingToStage, identityOf: opts.fromHook ? target || undefined : undefined },
            )
          : null;
        const privateResult = privateNeedsFlush && store.privateDir
          ? commitAndPushHunch(
              store.privateDir,
              privateCapture
                ? captureMessage(writtenPrivate)
                : repairedBindings ? `hunch: repair ${repairedBindings} binding(s) after rename` : findingsSettled ? "hunch: settle what a commit fixed" : "hunch: note where branch work went",
              {
                push: true,
                protectedRepoRoot: root,
                remote: sharedRemoteFor(store),
              },
            )
          : null;
        if (!opts.quiet) {
          for (const [group, captureResult, commitTarget, isPrivate] of [
            [writtenPrivate, privateResult, store.privateDir, true],
            [writtenPublic, publicResult, hunchPaths(root).hunch, false],
          ] as const) {
            if (!group.length || !captureResult || !commitTarget) continue;
            const what = group.length === 1 ? group[0]!.decision?.id : `${group.length} decisions`;
            console.log(`  ↳ ${captureResult === "pushed" ? "committed + pushed" : "committed"} ${what} (${commitTarget}${isPrivate ? "" : " — rides your next push"})`);
          }
        }
      }
      if (opts.fromHook) stowWaiting(hunchPaths(root).hunch);
      store.close();
    });

  program
    .command("private [dir]")
    .description("Keep the memory outside this repository. Without a folder or an option it shows what would change, and asks you.")
    .option("--repo <url>", "clone a private git repo to use as the store (into ./.hunch-private)")
    .option("--no-hook", "don't switch the post-commit hook to private sync")
    .option("--no-auto-commit", "DON'T auto commit+push the overlay after each capture (default: ON — fully automated two-way sync, never push by hand)")
    .option("--sync", "flush the configured private store now (git add+commit+push) — catches records made via MCP between commits")
    .option("--keep-public", "leave the memory in this repository: only commit captures and records marked private go to the overlay")
    .option("--migrate", "move the memory out even where .hunch/config.json says what stays public (without that setting it is moved anyway)")
    .action((dir: string | undefined, opts: OverlaySetupOpts) => overlayCommand(dir, opts, "private"));

  program
    .command("shared [dir]")
    .description("Keep the project's memory in one repository the whole team uses. Without a folder or an option it shows what would change, and asks you.")
    .option("--repo <url>", "clone a git repo to use as the shared memory store (into ./.hunch-private)")
    .option("--no-hook", "don't switch the post-commit hook to overlay sync")
    .option("--no-auto-commit", "DON'T auto commit+push the overlay after each capture (default: ON — fully automated two-way sync)")
    .option("--sync", "flush the configured overlay store now (git add+commit+push)")
    .option("--migrate", "ONE-TIME: move this repo's EXISTING public .hunch memory into the shared overlay, then make the public repo code-only")
    .option("--trust", "trust the shared store advertised in the committed .hunch/team.json on this machine, then connect to it")
    .action((dir: string | undefined, opts: OverlaySetupOpts) => overlayCommand(dir, opts, "shared"));
}
