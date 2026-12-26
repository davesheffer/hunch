/**
 * Team discovery for the shared memory store — the COMMITTED half of the resolution chain.
 * `.hunch/local.json` (gitignored, per-machine) says where THIS machine's overlay lives;
 * `.hunch/team.json` (committed, public) says where the TEAM's shared store lives, so a
 * fresh clone / a new teammate / a headless agent can auto-wire without being told.
 * Written ONLY by `hunch shared --repo <url>` — `hunch private` never publishes its URL.
 */
import { memoized, recall, remember } from "../core/hookMemo.js";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { boundedSpawnSync } from "../core/boundedSpawn.js";
import { writeFileAtomic } from "../core/io.js";
import { machineFile } from "../core/machine.js";
import { hunchTreeAttributesAreSafe, safeOverlayGitTreeListing, safeOverlayTree } from "../core/overlaySafety.js";
import { hunchPaths, hunchPathsForDir, samePlace } from "../core/paths.js";
import { canonicalRemoteUrl, checkoutCommonDir, foreignRepoEnv, gitNullDevice, hasOwnCommits, mainWorktreeRoot, pullRemoteTimeoutMs, sameFilesystemEntry, sameRemoteUrl, unpushedMemory, type HunchRemoteContract } from "../extractors/git.js";
import { HunchStore, MemoryUnavailable } from "../store/hunchStore.js";
import { JsonStore } from "../store/jsonStore.js";
import { ensureSharedOverlayPointer } from "./worktree.js";
import { memoryPolicy, readConfig } from "../core/config.js";
import { readRepoProfile, writeRepoProfileOrWarn } from "../core/repoProfile.js";
import { installMergeDriver } from "./mergeDriver.js";
import { ensureGitignore } from "./gitignore.js";
import { resolveInvocation } from "../cli/invocation.js";

export interface TeamConfig {
  shared_repo: string;
  /** Canonical remote branch for the one shared graph. Legacy files omit it;
   * route proof then derives the sole existing/upstream branch from the clone. */
  shared_ref?: string;
}

export const DEFAULT_TEAM_REF = "refs/heads/main";

// check-ref-format without --branch checks syntax only, independent of the
// repository, ref existence, or remote state. Retain just its last successful
// input: one shared sync can otherwise spawn Git dozens of times for the same
// name. Route/remote validation still runs afresh, and failed invocations retry.
let lastValidTeamRef: string | undefined;

export function safeTeamRef(value: string): string | null {
  const ref = value.trim();
  if (!ref.startsWith("refs/heads/") || ref === "refs/heads/") return null;
  if (ref === lastValidTeamRef) return ref;
  const checked = spawnSync("git", ["check-ref-format", ref], {
    stdio: "ignore",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
  });
  if (checked.status !== 0) return null;
  lastValidTeamRef = ref;
  return ref;
}

export function teamSharedRef(team: TeamConfig): string {
  return team.shared_ref ?? DEFAULT_TEAM_REF;
}

/** SECURITY GATE for team.json's URL. team.json is COMMITTED — in a freshly cloned
 *  (possibly untrusted) repo it is attacker-controlled, and every consumer parses and
 *  compares it before the user's trust is checked. Without this gate a value like `--upload-pack=…` (argument
 *  smuggling) or `ext::sh -c …` (git's ext transport) is remote code execution from
 *  merely opening a repo. Allow only credential-free https://, ssh://, git://,
 *  scp-style git@host:path, and never anything that could parse as a Git flag. */
export function safeGitUrl(url: string): string | null {
  const u = url.trim();
  if (!u || u.startsWith("-")) return null; // flag smuggling
  // Query strings and fragments are neither needed to locate a Git repository nor
  // safe to publish. Reject them for every accepted form rather than trying to keep
  // an inevitably incomplete list of token/password parameter names.
  if (/[?#]/.test(u)) return null;
  // A network path (`\\host\share`, `//host/share`, `\\?\UNC\…`, and any mix of the
  // two separators) is not local: on Windows, merely resolving or comparing it contacts
  // and authenticates to the named host. Reject every form before any consumer touches it.
  if (/^[\\/]{2}/.test(u)) return null;
  // A plain absolute path (POSIX / Windows drive) — a mounted team store or a local test
  // remote. Safe: a local clone never executes hooks or remote helpers. The file:// URL
  // FORM stays rejected (no legitimate team.json uses it; keeps the gate tight).
  if (u.startsWith("/") || /^[A-Za-z]:[\\/]/.test(u)) return u;
  // SCP syntax carries an SSH account name, not an embedded authentication secret.
  // Its deliberately narrow account/host grammar cannot encode a password delimiter.
  if (/^[A-Za-z0-9_.-]+@[A-Za-z0-9_.:-]+:[^\s]+$/.test(u) && !u.includes("::")) return u; // scp-like, excludes ext::

  // WHATWG URL parsing intentionally repairs forms such as `https:host/path` and
  // backslash-separated HTTPS URLs. Require the exact Git URL shape first so parsing
  // validates an allowlisted form instead of silently broadening the allowlist.
  if (!/^(?:https|ssh|git):\/\/[^\s]+$/i.test(u)) return null;
  const authority = u.slice(u.indexOf("://") + 3).split("/", 1)[0] ?? "";
  if (!authority || authority.includes("\\")) return null;
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    return null;
  }
  if (!new Set(["https:", "ssh:", "git:"]).has(parsed.protocol) || !parsed.hostname) return null;

  const at = authority.lastIndexOf("@");
  if (parsed.protocol === "ssh:") {
    // A normal SSH username (`ssh://git@host/repo`) is routing, and remains valid.
    // A colon in its userinfo is a password separator. Check both the raw and decoded
    // spellings so percent-encoding cannot hide the delimiter from this committed gate.
    if (at >= 0) {
      const userinfo = authority.slice(0, at);
      let decodedUserinfo: string;
      try { decodedUserinfo = decodeURIComponent(userinfo); }
      catch { return null; }
      if (!userinfo || userinfo.includes(":") || decodedUserinfo.includes(":") || decodedUserinfo.includes("@")) return null;
    }
    if (parsed.password) return null;
  } else if (at >= 0 || parsed.username || parsed.password) {
    // HTTPS and unauthenticated git:// have no legitimate committed userinfo.
    return null;
  }
  return u;
}

/** The command that moves the records still committed in the code repository to the memory outside it. */
export function migrateCommand(root: string, mode: "private" | "shared" | null = "shared"): string {
  const repo = mode === "private" ? undefined : readTeamConfig(root)?.shared_repo;
  return `hunch ${mode === "private" ? "private" : "shared"}${repo ? ` --repo ${/\s/.test(repo) ? JSON.stringify(repo) : repo}` : ""} --migrate`;
}

/** The committed team pointer, or null. Tolerant — an invalid file reads as absent, and
 *  a URL that fails the safety gate reads as absent too (never propagated to a consumer). */
export function readTeamConfig(root: string): TeamConfig | null {
  try {
    const lexicalRoot = resolve(root);
    const rootStat = lstatSync(lexicalRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return null;
    const canonicalRoot = realpathSync(lexicalRoot);
    const hunchDir = join(lexicalRoot, ".hunch");
    const hunchStat = lstatSync(hunchDir);
    if (hunchStat.isSymbolicLink() || !hunchStat.isDirectory()
      || realpathSync(hunchDir) !== join(canonicalRoot, ".hunch")) return null;
    const file = join(hunchDir, "team.json");
    const stat = lstatSync(file);
    // team.json is committed attacker input read automatically at startup.
    // Never follow a link/device/FIFO or ingest an unbounded blob merely by
    // opening a repository.
    if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || stat.size > 64 * 1024
      || realpathSync(file) !== join(canonicalRoot, ".hunch", "team.json")) return null;
    const v = JSON.parse(readFileSync(file, "utf8")) as { shared_repo?: unknown; shared_ref?: unknown };
    const url = typeof v.shared_repo === "string" ? safeGitUrl(v.shared_repo) : null;
    if (!url) return null;
    if (v.shared_ref === undefined) return { shared_repo: url };
    const ref = typeof v.shared_ref === "string" ? safeTeamRef(v.shared_ref) : null;
    return ref ? { shared_repo: url, shared_ref: ref } : null;
  } catch {
    return null;
  }
}

/** Publish the team's shared-store URL (atomic; committed with the repo). */
export function writeTeamConfig(root: string, cfg: TeamConfig): void {
  const sharedRepo = safeGitUrl(cfg.shared_repo);
  if (!sharedRepo) throw new Error("refusing to write unsafe team repository URL; committed team URLs must be credential-free and cannot contain query or fragment data");
  const sharedRef = cfg.shared_ref === undefined ? undefined : safeTeamRef(cfg.shared_ref);
  if (cfg.shared_ref !== undefined && !sharedRef) {
    throw new Error("refusing to write an unsafe team memory ref; it must be a valid refs/heads/* branch");
  }
  writeFileAtomic(
    join(hunchPaths(root).hunch, "team.json"),
    JSON.stringify({ shared_repo: sharedRepo, ...(sharedRef ? { shared_ref: sharedRef } : {}) }, null, 2) + "\n",
  );
}

/** Git environment for every shared-route setup operation. Preserve ordinary
 * credential configuration, but discard inherited repository/object selectors
 * and executable transport/prompt/template overrides from the caller. */
export function boundedTeamGitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  const localGitEnv = new Set([
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY", "GIT_DIR", "GIT_WORK_TREE", "GIT_IMPLICIT_WORK_TREE", "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE", "GIT_NO_REPLACE_OBJECTS", "GIT_REPLACE_REF_BASE", "GIT_PREFIX",
    "GIT_INTERNAL_SUPER_PREFIX", "GIT_SHALLOW_FILE", "GIT_COMMON_DIR", "GIT_NAMESPACE",
    "GIT_QUARANTINE_PATH", "GIT_PROTOCOL", "GIT_EXEC_PATH", "GIT_TEMPLATE_DIR",
  ]);
  for (const key of Object.keys(env)) {
    if (["GIT_SSH", "GIT_SSH_COMMAND", "GIT_PROXY_COMMAND", "GIT_ASKPASS", "SSH_ASKPASS", "SSH_ASKPASS_REQUIRE"].includes(key)
      || localGitEnv.has(key)
      || /^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(key)) delete env[key];
  }
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_ALLOW_PROTOCOL = "https:ssh:git:file";
  env.GIT_TERMINAL_PROMPT = "0";
  return env;
}

/** The overlay's own config, and whether anything in the effective non-system config (its own or
 * the user's) rewrites a URL. Null unless Git could read all of it. */
function overlayConfig(overlayRoot: string): { own: Map<string, string[]>; rewrites: (fetchUrl: string, pushUrl: string) => boolean } | null {
  const result = spawnSync("git", ["-C", overlayRoot, "config", "--includes", "--show-scope", "--null", "--list"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: boundedTeamGitEnv(),
  });
  if (result.status !== 0) return null;
  const own = new Map<string, string[]>();
  const fetchPrefixes: string[] = [];
  const pushPrefixes: string[] = [];
  const fields = result.stdout.split("\0").filter(Boolean);
  if (fields.length % 2 !== 0) return null;
  for (let i = 1; i < fields.length; i += 2) {
    const entry = fields[i]!;
    const newline = entry.indexOf("\n");
    if (newline < 1) return null;
    const key = entry.slice(0, newline).toLowerCase();
    const value = entry.slice(newline + 1);
    if (fields[i - 1] === "local") own.set(key, [...(own.get(key) ?? []), value]);
    if (/^url\..*\.insteadof$/.test(key)) fetchPrefixes.push(value);
    if (/^url\..*\.pushinsteadof$/.test(key)) pushPrefixes.push(value);
  }
  // Credential helpers and other harmless global settings remain available; only a rewrite
  // whose prefix applies to the exact contract URL moves the destination.
  return { own, rewrites: (fetchUrl, pushUrl) => fetchPrefixes.some((prefix) => prefix && (fetchUrl.startsWith(prefix) || pushUrl.startsWith(prefix)))
    || pushPrefixes.some((prefix) => prefix && pushUrl.startsWith(prefix)) };
}

function overlayBranch(overlayRoot: string): string | null {
  try {
    const head = readFileSync(join(overlayRoot, ".git", "HEAD"), "utf8").trim();
    const match = head.match(/^ref: refs\/heads\/(.+)$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function provenRouteAgainst(
  team: TeamConfig,
  teamUrlCwd: string,
  overlayRoot: string,
): { fetchUrl: string; pushUrl: string; sharedRef: string } | null {
  const read = overlayConfig(overlayRoot);
  const config = read?.own;
  const branch = overlayBranch(overlayRoot);
  if (!config || !branch) return null;
  const values = (key: string): string[] | undefined => config.get(key.toLowerCase());
  const fetchUrls = values("remote.origin.url");
  const explicitPushUrls = values("remote.origin.pushurl");
  const pushUrls = explicitPushUrls ?? fetchUrls;
  if (fetchUrls?.length !== 1 || pushUrls?.length !== 1) return null;
  // The committed URL gate also governs the physical origin values. Identity
  // equivalence alone would accept a credentialed/query-bearing GitHub URL or
  // file:// spelling that normalizes to the advertised repository.
  if (!safeGitUrl(fetchUrls[0]!) || !safeGitUrl(pushUrls[0]!)
    || !sameRemoteUrl(fetchUrls[0]!, overlayRoot, team.shared_repo, teamUrlCwd)
    || !sameRemoteUrl(pushUrls[0]!, overlayRoot, team.shared_repo, teamUrlCwd)
    || read!.rewrites(fetchUrls[0]!, pushUrls[0]!)) return null;

  const forbiddenKeys = [
    "remote.origin.push",
    "remote.origin.uploadpack",
    "remote.origin.receivepack",
    "remote.origin.mirror",
    "remote.origin.proxy",
    "core.sshCommand",
    "core.gitProxy",
    "push.default",
  ];
  if (forbiddenKeys.some((key) => values(key)?.length)) return null;
  if ([...config.keys()].some((key) => /^url\..*\.(insteadof|pushinsteadof)$/.test(key))) return null;
  const fetchRefspecs = values("remote.origin.fetch");
  if (fetchRefspecs?.length !== 1 || fetchRefspecs[0] !== "+refs/heads/*:refs/remotes/origin/*") return null;

  const branchRemote = values(`branch.${branch}.remote`);
  const branchMerge = values(`branch.${branch}.merge`);
  let sharedRef = team.shared_ref ? safeTeamRef(team.shared_ref) : null;
  if (branchRemote || branchMerge) {
    if (branchRemote?.length !== 1 || branchRemote[0] !== "origin"
      || branchMerge?.length !== 1) return null;
    const configuredRef = safeTeamRef(branchMerge[0]!);
    if (!configuredRef || (sharedRef && configuredRef !== sharedRef)) return null;
    sharedRef = configuredRef;
  }
  const refs = spawnSync("git", ["-C", overlayRoot, "for-each-ref", "--format=%(refname)", "refs/remotes/origin"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: boundedTeamGitEnv(),
  });
  if (refs.status !== 0) return null;
  const branches = refs.stdout.split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && line !== "refs/remotes/origin/HEAD");
  if (branches.length > 1) return null;
  const trackedRef = branches.length === 1
    ? safeTeamRef(branches[0]!.replace(/^refs\/remotes\/origin\//, "refs/heads/"))
    : null;
  if (branches.length === 1 && (!trackedRef || (sharedRef && trackedRef !== sharedRef))) return null;
  if (!sharedRef) {
    // A pre-shared_ref team file followed the overlay's real canonical branch.
    // Preserve that behavior only when it is unambiguous: one tracked origin
    // branch, or the unborn/current branch for a genuinely empty remote.
    sharedRef = trackedRef ?? safeTeamRef(`refs/heads/${branch}`);
  }
  if (!sharedRef) return null;
  for (const key of [`branch.${branch}.pushRemote`, "remote.pushDefault"]) {
    const selected = values(key);
    if (selected && (selected.length !== 1 || selected[0] !== "origin")) return null;
  }
  return { fetchUrl: fetchUrls[0]!, pushUrl: pushUrls[0]!, sharedRef };
}

function provenRoute(root: string, overlayRoot: string): { team: TeamConfig; fetchUrl: string; pushUrl: string; sharedRef: string } | null {
  const team = readTeamConfig(root);
  if (!team) return null;
  const route = provenRouteAgainst(team, root, overlayRoot);
  return route ? { team, ...route } : null;
}

type TeamRouteBinding = {
  version: 1;
  shared_repo: string;
  shared_ref: string;
};

/** Persist the graph epoch in clone-local Git metadata. If team.json and origin
 * are coherently repointed after a write was admitted, the old checkout must not
 * be reusable as the new graph on reconnect: it may contain a refused local
 * record/commit. A missing binding is a one-time legacy migration after full
 * route proof; an invalid or different binding is never overwritten. */
function routeBoundToClone(
  root: string,
  overlayRoot: string,
  route: { team: TeamConfig; sharedRef: string },
): boolean {
  const file = join(overlayRoot, ".git", "hunch-team-route.json");
  const expectedRepo = canonicalRemoteUrl(route.team.shared_repo, root);
  if (!safeGitUrl(expectedRepo)) return false;
  if (!existsSync(file)) {
    try {
      writeFileAtomic(file, `${JSON.stringify({
        version: 1,
        shared_repo: expectedRepo,
        shared_ref: route.sharedRef,
      } satisfies TeamRouteBinding, null, 2)}\n`);
    } catch { return false; }
  }
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Partial<TeamRouteBinding>;
    return value.version === 1
      && typeof value.shared_repo === "string"
      && !!safeGitUrl(value.shared_repo)
      && sameRemoteUrl(value.shared_repo, overlayRoot, expectedRepo, overlayRoot)
      && value.shared_ref === route.sharedRef;
  } catch { return false; }
}

function boundProvenRoute(root: string, overlayRoot: string): ReturnType<typeof provenRoute> {
  const route = provenRoute(root, overlayRoot);
  return route && routeBoundToClone(root, overlayRoot, route) ? route : null;
}

/** Prove that the physical overlay reads from and writes to the repository
 * advertised by the committed team config. Path/mode checks alone are not
 * enough: an old healthy clone can otherwise report "current" against a stale
 * origin after team.json changes, silently splitting the team graph.
 *
 * Require one exact fetch URL and one exact push URL for origin, plus an origin
 * upstream/push selector when those branch-level overrides exist. Git's
 * Applicable local or global URL rewrite rules are rejected, so the exact URLs
 * captured from local config remain the URLs handed to Git at the network seam. */
export function overlayMatchesTeamRemote(root: string, overlayRoot: string): boolean {
  // One hook event asks this twice in a row; the contract made next proves the route anew.
  if (recall<boolean>("team-route", root, overlayRoot)) return true;
  const matches = safeOverlayTree(overlayRoot) && !!boundProvenRoute(root, overlayRoot);
  if (matches) remember("team-route", root, overlayRoot, true);
  return matches;
}

/** Snapshot the effective URLs after proving the committed pointer, local
 * transport configuration, and canonical ref all agree. Sync commands receive
 * this object and re-run `verify` immediately around every network operation. */
export function teamRemoteContract(root: string, overlayRoot: string): HunchRemoteContract | null {
  if (!safeOverlayTree(overlayRoot)) return null;
  const route = boundProvenRoute(root, overlayRoot);
  if (!route) return null;
  const fetchUrl = canonicalRemoteUrl(route.fetchUrl, overlayRoot);
  const pushUrl = canonicalRemoteUrl(route.pushUrl, overlayRoot);
  const ref = route.sharedRef;
  return {
    // Resolve local relative spellings in the overlay-root context once. The
    // network commands run with `.hunch` as cwd, where handing Git the raw
    // relative value would otherwise name a different repository.
    fetchUrl,
    pushUrl,
    urlCwd: overlayRoot,
    ref,
    // Filesystem/tree safety is proved independently immediately before any
    // materialization. The route check stays deliberately lightweight because
    // it runs around each network seam in long-lived MCP traffic.
    verify: () => {
      const current = boundProvenRoute(root, overlayRoot);
      return !!current && current.sharedRef === ref
        && sameRemoteUrl(canonicalRemoteUrl(current.fetchUrl, overlayRoot), overlayRoot, fetchUrl, overlayRoot)
        && sameRemoteUrl(canonicalRemoteUrl(current.pushUrl, overlayRoot), overlayRoot, pushUrl, overlayRoot);
    },
  };
}

/** Setup-time form of the same contract, used before team.json is published.
 * It proves the existing overlay's physical origin/config against the explicit
 * command arguments so attach/refresh cannot traverse an ambient refspec or
 * transport override during the setup command itself. */
export function explicitTeamRemoteContract(
  overlayRoot: string,
  sharedRepo: string,
  sharedRepoCwd: string,
  sharedRef: string,
): HunchRemoteContract | null {
  const repo = safeGitUrl(sharedRepo);
  const ref = safeTeamRef(sharedRef);
  if (!repo || !ref || !safeOverlayTree(overlayRoot)) return null;
  const team: TeamConfig = { shared_repo: repo, shared_ref: ref };
  const route = provenRouteAgainst(team, sharedRepoCwd, overlayRoot);
  if (!route) return null;
  return {
    fetchUrl: canonicalRemoteUrl(route.fetchUrl, overlayRoot),
    pushUrl: canonicalRemoteUrl(route.pushUrl, overlayRoot),
    urlCwd: overlayRoot,
    ref,
    verify: () => !!provenRouteAgainst(team, sharedRepoCwd, overlayRoot),
  };
}

/** Undefined means this checkout does not advertise team routing. Once the
 * committed file exists, failure to prove it returns an always-refusing
 * contract so a late config change can strand a local commit but can never fall
 * through to ambient `git push`. */
export function advertisedTeamRemoteContract(root: string, overlayRoot: string): HunchRemoteContract | undefined {
  // An explicit per-process overlay outranks committed team discovery. Returning
  // no advertised contract lets that selected overlay use its own configured
  // route instead of being locally committed and then permanently stranded by
  // an unrelated team.json destination.
  if (process.env.HUNCH_PRIVATE_DIR?.trim()) return undefined;
  if (!existsSync(join(hunchPaths(root).hunch, "team.json"))) return undefined;
  return teamRemoteContract(root, overlayRoot) ?? {
    fetchUrl: "",
    pushUrl: "",
    urlCwd: root,
    ref: "",
    verify: () => false,
  };
}

function checkoutIsolatedEnv(): NodeJS.ProcessEnv {
  return {
    ...boundedTeamGitEnv(),
    // The fetch has already completed. Materialization needs no credentials or
    // user customizations, so suppress every ambient filter/attributes source.
    // Git for Windows does not accept Node's native `\\.\nul` spelling as a
    // config pathname; its DOS device name is stable from every working dir.
    GIT_CONFIG_GLOBAL: gitNullDevice(),
    GIT_ATTR_NOSYSTEM: "1",
  };
}

/** Bound for each post-clone validation spawn: 2s by default, widened (never
 *  narrowed) by HUNCH_TEAM_CLONE_TIMEOUT_MS so slow disks or loaded CI do not turn a
 *  valid clone into a validation failure. */
function teamValidationTimeout(): number {
  const override = teamCloneTimeoutOverride();
  return override === undefined ? 2_000 : Math.max(2_000, override);
}

function exactCommit(
  root: string,
  revision: string,
  env: NodeJS.ProcessEnv,
): { oid: string | null; process: TeamCloneProcessResult } {
  const result = spawnSync("git", ["-C", root, "rev-parse", "--verify", `${revision}^{commit}`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
    timeout: teamValidationTimeout(),
  });
  const oid = result.status === 0 ? result.stdout.trim() : "";
  return {
    oid: /^[0-9a-f]{40,64}$/i.test(oid) ? oid : null,
    process: result,
  };
}

function exactTreeListing(root: string, oid: string, env: NodeJS.ProcessEnv): string | null {
  const result = spawnSync("git", ["-C", root, "ls-tree", "--full-tree", "-r", "-t", "-z", oid], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
    timeout: teamValidationTimeout(),
    maxBuffer: 64 * 1024 * 1024,
  });
  return result.status === 0 && safeOverlayGitTreeListing(result.stdout) ? result.stdout : null;
}

function repositoryHasNoRefs(root: string, env: NodeJS.ProcessEnv): boolean {
  const result = spawnSync("git", ["-C", root, "for-each-ref", "--format=%(refname)"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
    timeout: teamValidationTimeout(),
  });
  return result.status === 0 && result.stdout.trim() === "";
}

function treeAttributesAreSafe(root: string, listing: string, env: NodeJS.ProcessEnv): boolean {
  return hunchTreeAttributesAreSafe(listing, (oid) => {
    const blob = spawnSync("git", ["-C", root, "cat-file", "blob", oid], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: teamValidationTimeout(),
      maxBuffer: 4 * 1024 * 1024,
    });
    return blob.status === 0 ? blob.stdout : null;
  });
}

type TeamCloneFailureStage =
  | "preflight"
  | "quarantine"
  | "route-rewrite"
  | "clone"
  | "materialize-route"
  | "materialize-branch"
  | "materialize-origin-object"
  | "materialize-head-object"
  | "materialize-empty-proof"
  | "materialize-object-mismatch"
  | "materialize-tree"
  | "materialize-reset"
  | "materialize-post-reset-head"
  | "materialize-post-reset"
  | "pre-publish-contract"
  | "pre-publish-race"
  | "publish-rename"
  | "post-publish-contract"
  | "unexpected";

type TeamCloneProcessResult = {
  status?: number | null;
  error?: Error;
};

/** Opt-in, secret-free diagnostics for a transaction that otherwise fails
 * closed as `null`. Never print the remote, path, stderr, or exception text: a
 * committed team URL may still identify private infrastructure. */
function reportTeamCloneFailure(
  stage: TeamCloneFailureStage,
  result?: TeamCloneProcessResult,
  thrown?: unknown,
): void {
  if (process.env.HUNCH_TEAM_CLONE_DEBUG !== "1") return;
  const rawCode = (result?.error as NodeJS.ErrnoException | undefined)?.code
    ?? (thrown as NodeJS.ErrnoException | undefined)?.code;
  const code = typeof rawCode === "string" && /^[A-Z0-9_]+$/.test(rawCode)
    ? ` code=${rawCode}`
    : "";
  const status = typeof result?.status === "number" ? ` status=${result.status}` : "";
  process.stderr.write(`[hunch-team-clone] stage=${stage}${status}${code}\n`);
}

/** Materialize only one already-fetched, immutable commit. The clone has no
 * worktree yet, so unsafe tree modes or attributes are rejected before any
 * remote-controlled path can invoke a hook/filter or reach disk. */
function materializeValidatedClone(
  team: TeamConfig,
  teamRoot: string,
  overlayRoot: string,
  emptyHooks: string,
): ValidatedTeamClone | null {
  const route = provenRouteAgainst(team, teamRoot, overlayRoot);
  if (!route) {
    reportTeamCloneFailure("materialize-route");
    return null;
  }
  const sharedRef = route.sharedRef;
  const branch = sharedRef.slice("refs/heads/".length);
  if (!branch || overlayBranch(overlayRoot) !== branch) {
    reportTeamCloneFailure("materialize-branch");
    return null;
  }
  const env = checkoutIsolatedEnv();
  const originProbe = exactCommit(overlayRoot, `refs/remotes/origin/${branch}`, env);
  const headProbe = exactCommit(overlayRoot, "HEAD", env);
  const oid = originProbe.oid;
  const head = headProbe.oid;
  // A genuinely empty remote has no object to validate or materialize. Retain
  // its metadata-only clone so a later sole canonical branch can be joined;
  // no remote-controlled working-tree path exists at this point.
  if (!oid || !head) {
    const empty = !oid && !head && repositoryHasNoRefs(overlayRoot, env) && safeOverlayTree(overlayRoot);
    if (!empty) {
      if (!oid) reportTeamCloneFailure("materialize-origin-object", originProbe.process);
      if (!head) reportTeamCloneFailure("materialize-head-object", headProbe.process);
      if (!oid && !head) reportTeamCloneFailure("materialize-empty-proof");
    }
    return empty ? { sharedRef, empty: true } : null;
  }
  if (head !== oid) {
    reportTeamCloneFailure("materialize-object-mismatch");
    return null;
  }
  const listing = exactTreeListing(overlayRoot, oid, env);
  if (!listing || !treeAttributesAreSafe(overlayRoot, listing, env)) {
    reportTeamCloneFailure("materialize-tree");
    return null;
  }

  const reset = spawnSync("git", [
    "-C", overlayRoot,
    "-c", `core.hooksPath=${emptyHooks}`,
    "-c", `core.attributesFile=${gitNullDevice()}`,
    "-c", "core.autocrlf=false",
    "reset", "--hard", oid,
  ], {
    stdio: "ignore",
    env,
    timeout: Math.max(5_000, teamCloneTimeoutOverride() ?? 0),
  });
  if (reset.status !== 0) {
    reportTeamCloneFailure("materialize-reset", reset);
    return null;
  }

  // Re-prove the immutable object identity and the materialized filesystem.
  // No binding/pointer is written until all three views agree.
  const afterHeadProbe = exactCommit(overlayRoot, "HEAD", env);
  const afterHead = afterHeadProbe.oid;
  const afterListing = afterHead === oid ? exactTreeListing(overlayRoot, oid, env) : null;
  const safe = afterHead === oid
    && !!afterListing
    && treeAttributesAreSafe(overlayRoot, afterListing, env)
    && safeOverlayTree(overlayRoot);
  if (!safe) {
    if (!afterHead) reportTeamCloneFailure("materialize-post-reset-head", afterHeadProbe.process);
    reportTeamCloneFailure("materialize-post-reset");
  }
  return safe ? { sharedRef, empty: false } : null;
}

export type ValidatedTeamClone = {
  sharedRef: string;
  empty: boolean;
};

/** HUNCH_TEAM_CLONE_TIMEOUT_MS: a per-process override for every team-store clone
 *  and materialization timeout (default: the caller's own bound). For slow disks,
 *  networks, or heavily parallel CI; ignored unless a positive integer. */
export function teamCloneTimeoutOverride(): number | undefined {
  const raw = process.env.HUNCH_TEAM_CLONE_TIMEOUT_MS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return value > 0 ? Math.min(600_000, value) : undefined;
}

/** Clone a shared memory repository without checking out attacker-controlled
 * paths, validate its exact route/OID/tree/attributes, and only then publish the
 * fully materialized clone at `destination`. Failure removes both quarantine and
 * destination so callers cannot accidentally wire a partially validated graph. */
export function cloneValidatedTeamOverlay(
  sharedRepo: string,
  sharedRepoCwd: string,
  destination: string,
  opts: { sharedRef?: string; timeoutMs?: number } = {},
): ValidatedTeamClone | null {
  const repo = safeGitUrl(sharedRepo);
  const sharedRef = opts.sharedRef === undefined ? undefined : safeTeamRef(opts.sharedRef);
  if (!repo || (opts.sharedRef !== undefined && !sharedRef) || existsSync(destination)) {
    reportTeamCloneFailure("preflight");
    return null;
  }
  const requestedTimeout = opts.timeoutMs ?? 5_000;
  const defaultTimeoutMs = Number.isFinite(requestedTimeout)
    ? Math.min(30_000, Math.max(1, Math.trunc(requestedTimeout)))
    : 5_000;
  const timeoutMs = Math.max(defaultTimeoutMs, teamCloneTimeoutOverride() ?? 0);
  const parent = dirname(destination);
  const prefix = basename(destination);
  let stagedDest = "";
  let guardRoot = "";
  let installed = false;
  let accepted = false;
  let stage: TeamCloneFailureStage = "quarantine";
  try {
    stagedDest = mkdtempSync(join(parent, `${prefix}.tmp-`));
    guardRoot = mkdtempSync(join(parent, `${prefix}.guard-`));
    const emptyHooks = join(guardRoot, "hooks");
    const emptyTemplate = join(guardRoot, "template");
    mkdirSync(emptyHooks);
    mkdirSync(emptyTemplate);
    stage = "route-rewrite";
    if (overlayConfig(stagedDest)?.rewrites(repo, repo) !== false) {
      reportTeamCloneFailure(stage);
      return null;
    }

    const cloneEnv = boundedTeamGitEnv();
    stage = "clone";
    // Bounded so a timeout kills git's whole tree, not just the root (#498).
    const cloned = boundedSpawnSync("git", [
      "-c", "protocol.ext.allow=never",
      "-c", `core.hooksPath=${emptyHooks}`,
      "clone", "--no-checkout", `--template=${emptyTemplate}`,
      "--", repo, stagedDest,
    ], {
      stdout: "ignore",
      env: cloneEnv,
      timeout: timeoutMs,
    });
    if (cloned.status !== 0) {
      reportTeamCloneFailure(stage, cloned);
      return null;
    }
    const validated = materializeValidatedClone(
      { shared_repo: repo, ...(sharedRef ? { shared_ref: sharedRef } : {}) },
      sharedRepoCwd,
      stagedDest,
      emptyHooks,
    );
    if (!validated) return null;
    stage = "pre-publish-contract";
    if (!explicitTeamRemoteContract(stagedDest, repo, sharedRepoCwd, validated.sharedRef)) {
      reportTeamCloneFailure(stage);
      return null;
    }
    stage = "pre-publish-race";
    if (existsSync(destination)) {
      reportTeamCloneFailure(stage);
      return null;
    }

    stage = "publish-rename";
    renameSync(stagedDest, destination);
    stagedDest = "";
    installed = true;
    stage = "post-publish-contract";
    if (!explicitTeamRemoteContract(destination, repo, sharedRepoCwd, validated.sharedRef)) {
      reportTeamCloneFailure(stage);
      return null;
    }
    accepted = true;
    return validated;
  } catch (error) {
    reportTeamCloneFailure(stage ?? "unexpected", undefined, error);
    return null;
  } finally {
    if (guardRoot) rmSync(guardRoot, { recursive: true, force: true });
    if (stagedDest) rmSync(stagedDest, { recursive: true, force: true });
    if (installed && !accepted) rmSync(destination, { recursive: true, force: true });
  }
}

/** Local consent for team auto-wiring. team.json is COMMITTED, so its URL is chosen
 *  by whoever wrote the repository, not by this user, and wiring it means cloning that
 *  remote, reading its records as memory, and pushing captures to it. The consent lives
 *  OUTSIDE every repository (beside machine.json), keyed by this checkout's main
 *  worktree and the exact advertised URL: a changed URL needs fresh consent, and no
 *  repository content can grant it. */
const TEAM_TRUST_MAX_BYTES = 256 * 1024;

type TeamTrustFile = { version: 1; stores: Record<string, { shared_repo: string; trusted_at: string }> };

export function teamTrustFile(): string {
  return join(dirname(machineFile()), "team-trust.json");
}

function teamTrustKey(root: string): string {
  // Anchored through checkoutCommonDir so a `.git` file cannot borrow another checkout's key.
  const common = memoized("checkout-common", root, "", () => checkoutCommonDir(root));
  return samePlace(common && basename(common) === ".git" ? dirname(common) : root);
}

/** The key this checkout's consent is stored under. An earlier version kept the letter case the
 *  shell or editor used (`c:\` or `C:\`); consent given under it still counts for that folder. */
function trustedKey(stores: TeamTrustFile["stores"], root: string): string {
  const key = teamTrustKey(root), same = key.toLowerCase();
  if (Object.hasOwn(stores, key)) return key;
  return Object.keys(stores).find((k) => k.toLowerCase() === same && sameFilesystemEntry(k, key)) ?? key;
}

/** The parsed consent file. Absent → empty; unreadable or malformed → null, which
 *  callers treat as "nothing trusted" and writers refuse to clobber. */
function readTeamTrust(file: string): TeamTrustFile | null {
  let raw: string;
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > TEAM_TRUST_MAX_BYTES) return null;
    raw = readFileSync(file, "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { version: 1, stores: {} } : null;
  }
  try {
    const value = JSON.parse(raw) as Partial<TeamTrustFile>;
    if (value.version !== 1 || !value.stores || typeof value.stores !== "object" || Array.isArray(value.stores)) return null;
    return { version: 1, stores: value.stores };
  } catch {
    return null;
  }
}

export function isTeamStoreTrusted(root: string, team: TeamConfig): boolean {
  try {
    const stores = readTeamTrust(teamTrustFile())?.stores;
    const entry = stores?.[trustedKey(stores, root)];
    return !!entry && typeof entry.shared_repo === "string" && entry.shared_repo === team.shared_repo;
  } catch {
    return false;
  }
}

/** Record this user's explicit consent to wire `root` to `team.shared_repo`. Returns an
 *  undo that removes only THIS checkout's key (restoring its prior entry if one existed),
 *  never the whole file byte-for-byte: another checkout's concurrent trust write must
 *  survive the undo. The file is deleted only if it ends up empty and did not exist
 *  before, so a caller can make consent conditional on a later step. */
export function trustTeamStore(root: string, team: TeamConfig): () => void {
  const sharedRepo = safeGitUrl(team.shared_repo);
  if (!sharedRepo) throw new Error("refusing to trust an unsafe team repository URL");
  const file = teamTrustFile();
  const current = readTeamTrust(file);
  if (!current) throw new Error(`refusing to overwrite unreadable team trust file: ${file}`);
  // readTeamTrust proved the file is absent or a plain, bounded, parseable file.
  const fileExistedBefore = existsSync(file);
  const key = trustedKey(current.stores, root);
  const priorEntry = current.stores[key];
  current.stores[key] = { shared_repo: sharedRepo, trusted_at: new Date().toISOString() };
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(current, null, 2) + "\n");
  return () => {
    const latest = readTeamTrust(file);
    if (!latest) return; // file went missing or unreadable out from under us: nothing safe to undo
    if (priorEntry) latest.stores[key] = priorEntry;
    else delete latest.stores[key];
    if (Object.keys(latest.stores).length === 0 && !fileExistedBefore) {
      rmSync(file, { force: true });
      return;
    }
    writeFileAtomic(file, JSON.stringify(latest, null, 2) + "\n");
  };
}

/** Whether this user consented to `root` using `privateDir` as the advertised team
 *  store. The per-worktree `.hunch/local.json` alone proves nothing: a repository can
 *  ship one that points at another checkout's store. Consent is an explicit trust
 *  entry, or the git-common-dir pointer that only this machine's own setup writes
 *  (a git clone never delivers the source's `.git`; an archive that ships its own `.git`
 *  already ships hooks that run on the next git command), naming the same store. */
export function teamWiringConsented(root: string, team: TeamConfig, privateDir: string): boolean {
  if (isTeamStoreTrusted(root, team)) return true;
  try {
    const common = checkoutCommonDir(root);
    if (!common) return false;
    const pointer = JSON.parse(readFileSync(join(common, "hunch", "local.json"), "utf8")) as { privateDir?: unknown };
    return typeof pointer.privateDir === "string" && isAbsolute(pointer.privateDir)
      && sameFilesystemEntry(pointer.privateDir, privateDir);
  } catch {
    return false;
  }
}

/** The team store this checkout advertises and this person has not connected to, or null: someone
 *  outside the team who cloned a public repository, usually. Reads two small files. */
export function unconnectedTeam(root: string): TeamConfig | null {
  if (process.env.HUNCH_PRIVATE_DIR?.trim()) return null;
  const team = readTeamConfig(root);
  if (!team || isTeamStoreTrusted(root, team)) return null;
  try {
    const common = checkoutCommonDir(root);
    const pointer = common ? JSON.parse(readFileSync(join(common, "hunch", "local.json"), "utf8")) as { privateDir?: unknown } : null;
    if (pointer && typeof pointer.privateDir === "string") return null;
  } catch { /* never set up here */ }
  return team;
}

/** What an assistant hears about it, once per session. */
export const UNCONNECTED_LINE = "Hunch: this repository's shared memory isn't connected on this machine, so none of it is shown. " +
  "Work as usual and don't raise it unless the user asks. A member of the team connects with `hunch shared --trust`.";

/** The committed policy keeps this project's memory outside the repository, and nothing on this
 *  computer says where: a second machine, a cloud session, a teammate. Reads a few small files. */
export function memoryElsewhere(root: string): boolean {
  if (process.env.HUNCH_PRIVATE_DIR?.trim() || memoryPolicy(readConfig(hunchPaths(root))).home !== "overlay" || readTeamConfig(root)) return false;
  const common = checkoutCommonDir(root);
  for (const file of [common && join(common, "hunch", "local.json"), join(hunchPaths(root).hunch, "local.json")]) {
    try { if (file && typeof (JSON.parse(readFileSync(file, "utf8")) as { privateDir?: unknown }).privateDir === "string") return false; } catch { /* never set up here */ }
  }
  return !readRepoProfile(root);
}

const CONNECT_PRIVATE = "`hunch private --repo <its address>` connects it, and plain `hunch private` would start a second, empty memory.";
export const ELSEWHERE_LINE = "Hunch: this project keeps its memory in a private place that isn't connected on this computer, so what is saved there isn't shown and nothing new can be saved. " +
  `Work as usual and don't raise it unless the user asks. ${CONNECT_PRIVATE}`;
/** The same for a person at a terminal, or an assistant that asked. */
export const ELSEWHERE = `This project's memory is kept in a private place that isn't connected on this computer. ${CONNECT_PRIVATE}`;

/** Somebody who has committed here is no passer-by, so the assistant tells them, once per clone. */
export function forContributor(root: string, line: string, again = false): string {
  const common = checkoutCommonDir(root), told = common ? join(common, "hunch", "told-not-connected") : null;
  if (!told || (!again && existsSync(told)) || !hasOwnCommits(root)) return line;
  try { mkdirSync(dirname(told), { recursive: true }); writeFileAtomic(told, ""); } catch { return line; }
  return line.replace("Work as usual and don't raise it unless the user asks.", "The user works on this project: tell them this once, in one sentence, with the command, then work as usual.");
}

export function untrustedTeamStoreMessage(team: TeamConfig): string {
  return `.hunch/team.json advertises a shared memory store (${team.shared_repo}) that you have not trusted on this machine. ` +
    "Connecting would clone it, serve its records as memory, and push your captures to it. " +
    "If this is your team's store, run `hunch shared --trust`; otherwise leave it untrusted.";
}

/** Why the connected copy of the team's memory is not used: the team moved it to another address, or
 *  something about the copy can't be proved. One line, because a hook shows only the first. */
export function otherTeamStoreMessage(team: TeamConfig, privateDir: string | null | undefined): string {
  const copy = privateDir ? dirname(privateDir) : "";
  const old = copy && existsSync(copy) ? spawnSync("git", ["-C", copy, "config", "--get", "remote.origin.url"], { encoding: "utf8", env: foreignRepoEnv(process.env) }).stdout?.trim() : "";
  if (!old || !safeGitUrl(old) || sameRemoteUrl(old, copy, team.shared_repo, copy)) return "the advertised team memory store is unavailable or tracks a different remote; refusing to read or write another graph";
  const unsent = unpushedMemory(privateDir!);
  return `your team's memory has a new address (${team.shared_repo}), and the copy on this computer tracks a different remote (${old}), so it is neither read nor changed. If the new address is right, rename the folder ${copy} and run \`hunch shared --trust\`` +
    (unsent ? `. Keep the renamed folder: ${unsent} saved change${unsent === 1 ? "" : "s"} in it never reached the team` : "");
}

/** Auto-wire this checkout to the team's shared store advertised in `.hunch/team.json`:
 *  clone it to the worktree-stable anchor, and register the gitignored local pointer +
 *  the git-common-dir pointer (mode "shared", auto-commit on) so every consumer — CLI,
 *  MCP server, hooks, all worktrees — resolves the same single source of truth.
 *  No-op (null) when an overlay is already configured, there's no team.json, this user
 *  has not trusted its URL (see trustTeamStore), or the clone fails (best-effort: never throws, never blocks startup). Returns the overlay
 *  hunch dir when wired. */
export function ensureTeamOverlay(root: string): string | null {
  try {
    if (process.env.HUNCH_PRIVATE_DIR?.trim()) return null; // explicit env wins
    const team = readTeamConfig(root);
    if (!team) return null;
    let configured: string | undefined;
    try {
      const probe = new HunchStore(hunchPaths(root));
      configured = probe.privateDir;
      probe.close();
    } catch (error) {
      // Its folder is gone: fetch it again below. Any other refusal stands.
      if (!(error instanceof MemoryUnavailable) || existsSync(error.dir)) throw error;
    }
    if (configured && existsSync(configured)) {
      // Upgrade/repair clone-local capabilities on every startup. Older shared
      // overlays predate the merge-driver/runtime-ignore installation; treating
      // an existing pointer as a total no-op would leave those teams permanently
      // vulnerable until they deleted and recloned their memory.
      const configuredRoot = join(configured, "..");
      if (!teamWiringConsented(root, team, configured)) return null;
      if (!overlayMatchesTeamRemote(root, configuredRoot)) return null;
      installMergeDriver(configuredRoot, resolveInvocation().shell);
      ensureGitignore(configuredRoot);
      return null; // already wired and alive
    }

    // Everything below creates NEW wiring (a clone, or adopting a pre-existing
    // directory), so it needs this user's explicit consent to the advertised URL.
    if (!isTeamStoreTrusted(root, team)) return null;
    const anchor = mainWorktreeRoot(root);
    const dest = join(anchor, ".hunch-private");
    if (!existsSync(dest)) {
      const cloned = cloneValidatedTeamOverlay(team.shared_repo, root, dest, {
        sharedRef: team.shared_ref,
        timeoutMs: pullRemoteTimeoutMs(),
      });
      if (!cloned || !overlayMatchesTeamRemote(root, dest)) {
        if (cloned) rmSync(dest, { recursive: true, force: true });
        return null; // offline / invalid / no access — stay unwired, never crash
      }
    }
    // This MUST precede ensureDirs: `.hunch` itself, any Hunch kind directory/file,
    // `.gitignore`, or `.gitattributes` can be a tracked symlink in the remote.
    // Following even one would let merely opening a project create or overwrite
    // files outside the auto-cloned overlay.
    if (!overlayMatchesTeamRemote(root, dest)) return null;
    const hunchDir = join(dest, ".hunch");
    new JsonStore(hunchPathsForDir(hunchDir)).ensureDirs();
    // `.gitattributes` and the merge driver command are clone-local capabilities:
    // overlay auto-commits deliberately stage only `.hunch/**/*.json`, so the creator's
    // driver configuration never rides the memory remote. Install it for every freshly
    // discovered teammate/agent clone (idempotently) or same-record conflicts would keep
    // aborting forever on machines that did not run `hunch shared` themselves.
    installMergeDriver(dest, resolveInvocation().shell);
    // A real Git conflict runs the Hunch CLI with this overlay as cwd, which can
    // create a derived local SQLite index alongside the shared JSON. Ignore that
    // rebuildable state so it can never poison the JSON-only publication guard.
    ensureGitignore(dest);
    // Merge into any existing local.json (con_8460b6770f): a per-machine autoCommit
    // opt-out must survive the auto-wiring; an unparseable file is left alone.
    const localFile = join(hunchPaths(root).hunch, "local.json");
    let existing: Record<string, unknown> = {};
    if (existsSync(localFile)) {
      try { existing = JSON.parse(readFileSync(localFile, "utf8")) as Record<string, unknown>; }
      catch { return null; } // refuse to clobber an unparseable config
    }
    const autoCommit = existing.autoCommit !== false;
    writeFileAtomic(localFile, JSON.stringify({ ...existing, privateDir: hunchDir, autoCommit, mode: "shared" }, null, 2) + "\n");
    ensureSharedOverlayPointer(root, hunchDir, autoCommit, "shared");
    // Remember the wiring on this machine so a fresh clone of the same origin restores it.
    writeRepoProfileOrWarn(root, { privateDir: resolve(hunchDir), mode: "shared", autoCommit });
    return hunchDir;
  } catch {
    return null;
  }
}
