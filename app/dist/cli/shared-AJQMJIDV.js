import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  detachedNodeArgs
} from "./shared-YRMQK4WN.js";
import {
  pinSharedRemote,
  sharedRemoteFor
} from "./shared-3JUSFTJH.js";
import {
  advertisedTeamRemoteContract,
  ensureSharedOverlayPointer,
  ensureTeamOverlay,
  isTeamStoreTrusted,
  otherTeamStoreMessage,
  overlayMatchesTeamRemote,
  readTeamConfig,
  teamWiringConsented,
  untrustedTeamStoreMessage
} from "./shared-OWIFZUAA.js";
import {
  HunchStore
} from "./shared-JQ7LE4GJ.js";
import {
  pullHunchStatusDetailed,
  syncExistingHunch,
  unpushedMemory
} from "./shared-IY3PERCQ.js";
import {
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/cli/teamStore.ts
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
var openStore = null;
function trackedStore() {
  return openStore;
}
function clearTrackedStore() {
  openStore = null;
}
var REUSE_PULL_MS = 6e4;
var SERVE_STALE_MS = 10 * 6e4;
var REFRESH_CLAIM_MS = 6e4;
var claimFile = (gitDir) => join(gitDir, "hunch-refresh.claim");
function refreshInBackground(root, gitDir) {
  const entry = process.argv[1];
  if (!entry || process.env.HUNCH_TEAM_REFRESH === "0") return false;
  const claim = claimFile(gitDir);
  try {
    const age = Date.now() - statSync(claim).mtimeMs;
    if (age >= 0 && age < REFRESH_CLAIM_MS) return true;
    rmSync(claim, { force: true });
  } catch {
  }
  try {
    try {
      writeFileSync(claim, String(process.pid), { flag: "wx" });
    } catch (e) {
      return e.code === "EEXIST";
    }
    const child = spawn(process.execPath, detachedNodeArgs([...process.execArgv, entry, "team-refresh"]), { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", () => rmSync(claim, { force: true }));
    child.unref();
    return true;
  } catch {
    return false;
  }
}
function fetchNewsInBackground(root, store) {
  try {
    if (!store.privateDir) return;
    const gitDir = join(dirname(store.privateDir), ".git"), asked = join(gitDir, "hunch-pull-asked");
    if (!/^\s*\[remote /m.test(readFileSync(join(gitDir, "config"), "utf8"))) return;
    const just = (f) => existsSync(f) && Math.abs(Date.now() - statSync(f).mtimeMs) < REUSE_PULL_MS;
    if (just(asked)) return;
    if (just(join(gitDir, "hunch-last-pull.json"))) {
      writeFileSync(asked, "");
      return;
    }
    if (refreshInBackground(root, gitDir)) writeFileSync(asked, "");
  } catch {
  }
}
function newsHasCome(privateDir) {
  const gitDir = join(dirname(privateDir), ".git");
  try {
    const asked = statSync(join(gitDir, "hunch-pull-asked")).mtimeMs, { goodAt } = JSON.parse(readFileSync(join(gitDir, "hunch-last-pull.json"), "utf8"));
    return typeof goodAt === "number" && goodAt > asked - REUSE_PULL_MS;
  } catch {
    return false;
  }
}
function teamRefresh(root) {
  let gitDir = null;
  try {
    const { store } = openTeamStore(root);
    if (store.privateDir) {
      gitDir = join(dirname(store.privateDir), ".git");
      if (store.mode === "private") pullHunchStatusDetailed(store.privateDir);
      if (store.privateAutoCommit && unpushedMemory(store.privateDir)) syncExistingHunch(store.privateDir, root, void 0, sharedRemoteFor(store));
    }
    store.close();
  } catch {
  } finally {
    if (gitDir) rmSync(claimFile(gitDir), { force: true });
  }
}
function retryPush(root, privateDir) {
  try {
    const gitDir = join(dirname(privateDir), ".git");
    if (!unpushedMemory(privateDir, true)) return;
    const tried = join(gitDir, "hunch-push-retry");
    if (existsSync(tried) && Math.abs(Date.now() - statSync(tried).mtimeMs) < REUSE_PULL_MS) return;
    if (refreshInBackground(root, gitDir)) writeFileSync(tried, "");
  } catch {
  }
}
function openTeamStore(root, opts = {}) {
  if (opts.publicOnly) return { store: openStore = new HunchStore(hunchPaths(root), { publicOnly: true }), teamWired: null, teamPullStatus: null };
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
  if (overlayWarning) console.error(`[hunch] \u26A0 ${overlayWarning}`);
  if (advertisedTeam && (store.mode !== "shared" || !store.privateDir || !existsSync(store.privateDir) || !teamWiringConsented(root, advertisedTeam, store.privateDir) || !overlayMatchesTeamRemote(root, dirname(store.privateDir)))) {
    const consented = !!store.privateDir && teamWiringConsented(root, advertisedTeam, store.privateDir);
    const why = otherTeamStoreMessage(advertisedTeam, store.privateDir);
    store.close();
    openStore = null;
    if (!consented && !isTeamStoreTrusted(root, advertisedTeam)) throw new Error(untrustedTeamStoreMessage(advertisedTeam));
    throw new Error(why);
  }
  let pullStatus = null;
  let pullDetail;
  if (teamAdvertised && store.mode === "shared" && store.privateDir) {
    const remote = advertisedTeamRemoteContract(root, dirname(store.privateDir));
    if (!remote || !opts.reuseRecentPull && !remote.verify()) {
      store.close();
      openStore = null;
      throw new Error("the advertised team memory route could not be pinned for this command");
    }
    pinSharedRemote(store, remote);
    ({ status: pullStatus, detail: pullDetail } = pullHunchStatusDetailed(store.privateDir, {
      remote,
      ...opts.reuseRecentPull && !opts.requireFreshTeamMemory ? {
        reuseWithinMs: REUSE_PULL_MS,
        ...opts.waitForNews && !newsHasCome(store.privateDir) ? {} : { serveStale: { withinMs: SERVE_STALE_MS, refresh: (gitDir) => refreshInBackground(root, gitDir) } }
      } : {}
    }));
    if (!remote.verify()) {
      store.close();
      openStore = null;
      throw new Error("the advertised team memory route changed while this command was refreshing; refusing to serve or mutate stale memory");
    }
  }
  if (opts.reuseRecentPull && store.privateDir && store.privateAutoCommit) retryPush(root, store.privateDir);
  return { store, teamWired, teamPullStatus: opts.requireFreshTeamMemory ? pullStatus : null, teamPullDetail: opts.requireFreshTeamMemory ? pullDetail : void 0 };
}

export {
  trackedStore,
  clearTrackedStore,
  fetchNewsInBackground,
  teamRefresh,
  openTeamStore
};
