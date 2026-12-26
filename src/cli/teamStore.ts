import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { detachedNodeArgs } from "../core/detachedNode.js";
import { hunchPaths } from "../core/paths.js";
import { HunchStore } from "../store/hunchStore.js";
import { pullHunchStatusDetailed, syncExistingHunch, unpushedMemory, type HunchPullStatus, type HunchPullFailureDetail } from "../extractors/git.js";
import { ensureTeamOverlay, readTeamConfig, isTeamStoreTrusted, teamWiringConsented, untrustedTeamStoreMessage, overlayMatchesTeamRemote, advertisedTeamRemoteContract } from "../integrations/team.js";
import { ensureSharedOverlayPointer } from "../integrations/worktree.js";
import { pinSharedRemote, sharedRemoteFor } from "../integrations/sharedRoute.js";

let openStore: HunchStore | null = null;

/** The store the last `openTeamStore` left open (closed by the entry's catch). */
export function trackedStore(): HunchStore | null { return openStore; }
/** Forget the tracked store once its caller has closed it. */
export function clearTrackedStore(): void { openStore = null; }

export type TeamStoreOptions = {
  requireFreshTeamMemory?: boolean;
  /** Only what is committed here: no team store, overlay or personal record is needed or read. */
  publicOnly?: boolean;
  /** An ordinary read may use what a pull of the last minute brought (hooks run on every
   *  edit). For ten minutes after that it still answers at once, while another process pulls. */
  reuseRecentPull?: boolean;
  /** With reuseRecentPull: wait for a pull older than a minute (a session's first prompt), unless
   *  the session's start already fetched. */
  waitForNews?: boolean;
};
const REUSE_PULL_MS = 60_000;
const SERVE_STALE_MS = 10 * 60_000;
const REFRESH_CLAIM_MS = 60_000;
const claimFile = (gitDir: string): string => join(gitDir, "hunch-refresh.claim");

/** Pull in a detached process that ends with the pull, one at a time per clone. False when none
 *  could be started, so the caller pulls itself. HUNCH_TEAM_REFRESH=0 turns it off. */
function refreshInBackground(root: string, gitDir: string): boolean {
  const entry = process.argv[1];
  if (!entry || process.env.HUNCH_TEAM_REFRESH === "0") return false;
  const claim = claimFile(gitDir);
  try {
    const age = Date.now() - statSync(claim).mtimeMs;
    if (age >= 0 && age < REFRESH_CLAIM_MS) return true;
    rmSync(claim, { force: true });
  } catch { /* nobody is pulling */ }
  try {
    try { writeFileSync(claim, String(process.pid), { flag: "wx" }); }
    catch (e) { return (e as NodeJS.ErrnoException).code === "EEXIST"; }
    const child = spawn(process.execPath, detachedNodeArgs([...process.execArgv, entry, "team-refresh"]), { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", () => rmSync(claim, { force: true }));
    child.unref();
    return true;
  } catch { return false; }
}

/** Memory kept in a repository of its own may have news from another computer or a teammate: fetch it
 *  in the background, at most once a minute, for whatever reads the memory next. */
export function fetchNewsInBackground(root: string, store: HunchStore): void {
  try {
    if (!store.privateDir) return;
    const gitDir = join(dirname(store.privateDir), ".git"), asked = join(gitDir, "hunch-pull-asked");
    if (!/^\s*\[remote /m.test(readFileSync(join(gitDir, "config"), "utf8"))) return;
    const just = (f: string): boolean => existsSync(f) && Math.abs(Date.now() - statSync(f).mtimeMs) < REUSE_PULL_MS;
    if (just(asked)) return;
    if (just(join(gitDir, "hunch-last-pull.json"))) { writeFileSync(asked, ""); return; }
    if (refreshInBackground(root, gitDir)) writeFileSync(asked, "");
  } catch { /* the next session or prompt asks again */ }
}

/** The start of a session asked for news and it has come, so its first prompt need not wait again. */
function newsHasCome(privateDir: string): boolean {
  const gitDir = join(dirname(privateDir), ".git");
  try {
    const asked = statSync(join(gitDir, "hunch-pull-asked")).mtimeMs, { goodAt } = JSON.parse(readFileSync(join(gitDir, "hunch-last-pull.json"), "utf8")) as { goodAt?: number };
    return typeof goodAt === "number" && goodAt > asked - REUSE_PULL_MS;
  } catch { return false; }
}

/** The worker: one ordinary pull with every check of a command that waits for it, then the
 *  records an earlier push could not deliver. */
export function teamRefresh(root: string): void {
  let gitDir: string | null = null;
  try {
    const { store } = openTeamStore(root);
    if (store.privateDir) {
      gitDir = join(dirname(store.privateDir), ".git");
      if (store.mode === "private") pullHunchStatusDetailed(store.privateDir);
      if (store.privateAutoCommit && unpushedMemory(store.privateDir)) syncExistingHunch(store.privateDir, root, undefined, sharedRemoteFor(store));
    }
    store.close();
  } catch { /* the next read pulls and says why */ }
  finally { if (gitDir) rmSync(claimFile(gitDir), { force: true }); }
}

/** A record saved offline is on this machine only. Any hook that reads the memory starts another
 *  try in the background, at most once a minute. */
function retryPush(root: string, privateDir: string): void {
  try {
    const gitDir = join(dirname(privateDir), ".git");
    if (!unpushedMemory(privateDir, true)) return;
    const tried = join(gitDir, "hunch-push-retry");
    if (existsSync(tried) && Math.abs(Date.now() - statSync(tried).mtimeMs) < REUSE_PULL_MS) return;
    if (refreshInBackground(root, gitDir)) writeFileSync(tried, "");
  } catch { /* the next capture or `hunch shared --sync` sends it */ }
}

export function openTeamStore(root: string, opts: TeamStoreOptions = {}): {
  store: HunchStore;
  teamWired: string | null;
  teamPullStatus: HunchPullStatus | null;
  teamPullDetail?: HunchPullFailureDetail;
} {
  // A committed team.json is an explicit declaration that this checkout belongs
  // to a shared memory graph. Once that declaration exists, silently falling back
  // to public `.hunch/` on an invalid config, offline first clone, or dead pointer
  // would turn a missing team rule into a false pass (and could publish a first
  // write in the code repository). An explicit HUNCH_PRIVATE_DIR remains the
  // documented per-process override and therefore owns its own availability.
  if (opts.publicOnly) return { store: (openStore = new HunchStore(hunchPaths(root), { publicOnly: true })), teamWired: null, teamPullStatus: null };
  const explicitOverlay = !!process.env.HUNCH_PRIVATE_DIR?.trim();
  const teamFile = join(hunchPaths(root).hunch, "team.json");
  const teamAdvertised = !explicitOverlay && existsSync(teamFile);
  const advertisedTeam = teamAdvertised ? readTeamConfig(root) : null;
  if (teamAdvertised && !advertisedTeam) {
    throw new Error(".hunch/team.json is invalid or unsafe; refusing to fall back to public memory");
  }

  const teamWired = ensureTeamOverlay(root);
  const store = new HunchStore(hunchPaths(root));
  openStore = store;
  if (store.policyIsNews && store.privateDir) ensureSharedOverlayPointer(root, store.privateDir, store.privateAutoCommit, store.mode === "shared" ? "shared" : "private");
  const overlayWarning = store.overlayResolutionWarning(explicitOverlay && existsSync(teamFile));
  if (overlayWarning) console.error(`[hunch] ⚠ ${overlayWarning}`);
  if (advertisedTeam && (store.mode !== "shared"
    || !store.privateDir
    || !existsSync(store.privateDir)
    || !teamWiringConsented(root, advertisedTeam, store.privateDir)
    || !overlayMatchesTeamRemote(root, dirname(store.privateDir)))) {
    const consented = !!store.privateDir && teamWiringConsented(root, advertisedTeam, store.privateDir);
    store.close();
    openStore = null;
    if (!consented && !isTeamStoreTrusted(root, advertisedTeam)) throw new Error(untrustedTeamStoreMessage(advertisedTeam));
    throw new Error("the advertised team memory store is unavailable or tracks a different remote; refusing to read or write another graph");
  }

  // Short-lived CLI processes need the same live edge as the long-lived MCP
  // server. Refresh once at command start. Ordinary reads/writes can continue
  // from their durable local overlay when the network is temporarily down, but a
  // strict guard must prove it saw the advertised remote before it may pass.
  let pullStatus: HunchPullStatus | null = null;
  let pullDetail: HunchPullFailureDetail | undefined;
  if (teamAdvertised && store.mode === "shared" && store.privateDir) {
    const remote = advertisedTeamRemoteContract(root, dirname(store.privateDir));
    // Making the contract just proved the route, a pull proves it again before it asks the
    // network, and so does the check below before anything is served.
    if (!remote || (!opts.reuseRecentPull && !remote.verify())) {
      store.close();
      openStore = null;
      throw new Error("the advertised team memory route could not be pinned for this command");
    }
    pinSharedRemote(store, remote);
    ({ status: pullStatus, detail: pullDetail } = pullHunchStatusDetailed(store.privateDir, {
      remote,
      ...(opts.reuseRecentPull && !opts.requireFreshTeamMemory ? {
        reuseWithinMs: REUSE_PULL_MS,
        ...(opts.waitForNews && !newsHasCome(store.privateDir) ? {} : { serveStale: { withinMs: SERVE_STALE_MS, refresh: (gitDir: string) => refreshInBackground(root, gitDir) } }),
      } : {}),
    }));
    // The route may be coherently rewritten while the bounded pull is blocked.
    // No handler — including an ordinary non-strict read — may run after the
    // graph epoch that admitted this command stops verifying.
    if (!remote.verify()) {
      store.close();
      openStore = null;
      throw new Error("the advertised team memory route changed while this command was refreshing; refusing to serve or mutate stale memory");
    }
  }
  if (opts.reuseRecentPull && store.privateDir && store.privateAutoCommit) retryPush(root, store.privateDir);
  return { store, teamWired, teamPullStatus: opts.requireFreshTeamMemory ? pullStatus : null, teamPullDetail: opts.requireFreshTeamMemory ? pullDetail : undefined };
}
