/** Deterministic git introspection for the extractor + learning loop.
 *  No LLM here — just parsing what git already knows. */
import { askedOnce, whileGitStands } from "./gitAnswers.js";
import { headOf } from "./headfile.js";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { availableParallelism, devNull, tmpdir } from "node:os";
import { isAbsolute, resolve, join, basename, dirname, relative, sep, posix } from "node:path";
import { mkdtempSync, openSync, closeSync, readSync, mkdirSync, rmSync, statSync, writeFileSync, lstatSync, realpathSync, readFileSync, renameSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withoutBom } from "../core/jsonc.js";
import { BASELINE_VERSION } from "../core/migrate.js";
import { approversIn } from "../core/approvers.js";
import { MEMLOG_FORMAT } from "../core/memorylog.js";
import { HUNCH_COMMIT_SUBJECT, HUNCH_MANAGED_FILES, configListingFromZ } from "../core/taskTouched.js";
import { boundedExecFileSync } from "../core/boundedSpawn.js";
import { memoryWriteRefusal, removeLockDir, writeFileAtomic } from "../core/io.js";
import { hunchAttributesAreSafe, hunchTreeAttributesAreSafe, safeOverlayGitTreeListing, safeOverlayTree } from "../core/overlaySafety.js";
import { createRepoFileReader } from "../core/safeRepoFile.js";
import { ownConfigChange } from "../core/config.js";
import { samePlace } from "../core/paths.js";
import { diffWithoutSecrets } from "../core/redaction.js";
import { notebookSource } from "../core/codeFiles.js";
import { DIFF_TRUNCATED_LINE, type DiffStatus, type RuleFileChange, type SignoffFacts } from "./diff.js";
import type { ChangeTexts } from "../core/changeContent.js";
import { initiatorChildEnv } from "../synthesis/initiator.js";

export interface CommitMeta {
  sha: string;
  shortSha: string;
  subject: string;
  body: string;
  author: string;
  date: string;
  files: string[];
}

// `git` exports these repository-local variables to hooks. They outrank cwd/-C,
// so carrying them from the code repository into a command for the memory
// overlay can target the wrong index/object store. This is the documented set
// from `git rev-parse --local-env-vars`; keep explicit global credentials and
// transport settings, but always clear repository identity before selecting cwd.
const LOCAL_GIT_ENV_VARS = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY", "GIT_DIR", "GIT_WORK_TREE", "GIT_IMPLICIT_WORK_TREE", "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE", "GIT_NO_REPLACE_OBJECTS", "GIT_REPLACE_REF_BASE", "GIT_PREFIX",
  "GIT_INTERNAL_SUPER_PREFIX", "GIT_SHALLOW_FILE", "GIT_COMMON_DIR",
] as const;

export function foreignRepoEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = initiatorChildEnv(source);
  for (const key of LOCAL_GIT_ENV_VARS) delete env[key];
  for (const key of Object.keys(env)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(key)) delete env[key];
  }
  return env;
}

function machineCommitEnv(repoRoot: string, source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return applyMachineIdentity(repoRoot, foreignRepoEnv(source));
}

/** Fill a fallback author/committer into `env` (in place) when the repo has no
 *  identity configured. Only a commit needs it, so callers that may stage
 *  nothing apply it right before committing: one `git config` spawn, not two
 *  on every flush. */
function applyMachineIdentity(repoRoot: string, env: NodeJS.ProcessEnv, sharedListedZ?: string | null): NodeJS.ProcessEnv {
  let listed = "";
  if (typeof sharedListedZ === "string") listed = configListingFromZ(sharedListedZ);
  else {
    try {
      listed = execFileSync("git", ["-C", repoRoot, "config", "--get-regexp", "^user\\.(name|email)$"], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 2_000,
      });
    } catch { /* exit 1: neither key is set */ }
  }
  // `--get` answers with the last value of a multi-valued key; keep the last line per key too.
  const values = new Map<string, string>();
  for (const line of listed.split(/\r?\n/)) {
    const match = /^(user\.(?:name|email))\s+(.*)$/i.exec(line);
    if (match) values.set(match[1]!.toLowerCase(), match[2]!.trim());
  }
  const name = values.get("user.name") ?? "";
  const email = values.get("user.email") ?? "";
  if (!env.GIT_AUTHOR_NAME && !name) env.GIT_AUTHOR_NAME = "Hunch Memory";
  if (!env.GIT_COMMITTER_NAME && !name) env.GIT_COMMITTER_NAME = "Hunch Memory";
  if (!env.GIT_AUTHOR_EMAIL && !email) env.GIT_AUTHOR_EMAIL = "hunch-memory@localhost";
  if (!env.GIT_COMMITTER_EMAIL && !email) env.GIT_COMMITTER_EMAIL = "hunch-memory@localhost";
  return env;
}

/** Fill author and committer into `env` (in place) from the committer of `commit`. A value the
 *  environment already names wins, and an unreadable commit changes nothing. */
function takeIdentityOf(repoRoot: string, commit: string, env: NodeJS.ProcessEnv): void {
  let name = "", email = "";
  try {
    [name = "", email = ""] = execFileSync("git", ["-C", repoRoot, "show", "-s", "--no-show-signature", "--format=%cn%x00%ce", "--end-of-options", commit], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 2_000,
    }).trim().split("\0");
  } catch { return; }
  if (!name || !email) return;
  env.GIT_AUTHOR_NAME ||= name;
  env.GIT_AUTHOR_EMAIL ||= email;
  env.GIT_COMMITTER_NAME ||= name;
  env.GIT_COMMITTER_EMAIL ||= email;
}

function git(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): string {
  // stdio: capture stdout, silence stderr (so "no commits yet" etc. don't leak).
  return execFileSync("git", args, {
    cwd, encoding: "utf8", maxBuffer,
    env: initiatorChildEnv(),
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function gitSafe(args: string[], cwd: string, maxBuffer?: number): string {
  try {
    return git(args, cwd, maxBuffer);
  } catch {
    return "";
  }
}

/** Untrimmed stdout with the same child environment as git(); null on ANY failure
 *  (non-zero exit, spawn error, output over maxBuffer). For callers that must tell
 *  "git produced nothing" apart from "git could not answer". */
function gitOutputOrNull(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): string | null {
  try {
    return execFileSync("git", args, {
      cwd, encoding: "utf8", maxBuffer,
      env: initiatorChildEnv(),
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

/** Split `-z` path output. NUL-delimited paths are never C-quoted, so a path
 *  holding `"`, `\`, a tab or a newline enumerates as its literal spelling. */
function nulPaths(out: string | null): string[] {
  return out ? out.split("\0").filter(Boolean) : [];
}

/** Object-identity reads must not inherit clone-local replacement refs/grafts.
 * Most Git helpers intentionally preserve ordinary repository behavior; use
 * this narrower path only where a cross-clone canonical identity is minted. */
function gitSafeWithoutReplacements(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): string {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: { ...foreignRepoEnv(process.env), GIT_NO_REPLACE_OBJECTS: "1" },
      maxBuffer,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function gitRawSafe(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): string | null {
  try {
    return execFileSync("git", args, {
      cwd, encoding: "utf8", maxBuffer,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

function gitSafeIsolated(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): string {
  return (gitRawSafeIsolated(args, cwd, maxBuffer) ?? "").trim();
}

/** Answers of one proof that asks the same repository the same thing several times. Set only
 *  while that (synchronous) proof runs, so the next proof asks git again. */
let proofAnswers: Map<string, string | null> | null = null;

function gitRawSafeIsolated(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): string | null {
  if (!proofAnswers) return askGitIsolated(args, cwd, maxBuffer);
  const key = [cwd, ...args].join("\0");
  if (!proofAnswers.has(key)) proofAnswers.set(key, askGitIsolated(args, cwd, maxBuffer));
  return proofAnswers.get(key)!;
}

function askGitIsolated(args: string[], cwd: string, maxBuffer: number): string | null {
  try {
    return execFileSync("git", args, {
      cwd, encoding: "utf8", maxBuffer,
      stdio: ["ignore", "pipe", "ignore"],
      env: foreignRepoEnv(process.env),
    });
  } catch { return null; }
}

function headShaWithEnv(cwd: string, env: NodeJS.ProcessEnv): string {
  return gitSafeWithEnv(["rev-parse", "HEAD"], cwd, env);
}

/** Git query for a repository other than the invocation repository. The
 * caller supplies an environment with code-repo GIT_DIR/GIT_INDEX_FILE state
 * removed, so hooks cannot redirect an overlay query back into the code repo. */
function gitSafeWithEnv(args: string[], cwd: string, env: NodeJS.ProcessEnv): string {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: pullLocalGitTimeoutMs(),
    }).trim();
  } catch (error) { notePullGitError(error); return ""; }
}

export function isGitRepo(cwd: string): boolean {
  return gitSafe(["rev-parse", "--is-inside-work-tree"], cwd) === "true";
}

/** Canonical worktree root, or null when Git cannot positively identify one.
 * Callers enforcing a privacy boundary must distinguish "different repo" from
 * "malformed/unknown Git state" instead of treating both as safe. */
export function gitWorktreeRoot(cwd: string): string | null {
  const top = gitSafeIsolated(["rev-parse", "--show-toplevel"], cwd);
  return top ? samePlace(top) : null;
}

/** True only when `cwd` is the repository's actual worktree root. Unlike
 * `isGitRepo`, this does not accept an ancestor repository discovered by Git's
 * upward walk. Private overlays use this stronger boundary so a nested
 * `.hunch-private/.hunch` can never stage or commit into the code repository. */
export function isGitRepoRoot(cwd: string): boolean {
  const raw = gitSafeIsolated(["rev-parse", "--show-toplevel"], cwd);
  return !!raw && sameFilesystemEntry(raw, cwd);
}

export function gitNullDevice(): string {
  return process.platform === "win32" ? "NUL" : devNull;
}

/** How long a live gitindex.lock can plausibly be held: every Hunch git spawn
 *  carries a timeout well under this, so an OLDER lock provably has no living
 *  owner in any Hunch flow. */
const STALE_INDEX_LOCK_MS = 30_000;

/** Heal a stranded `.git/index.lock` (issue #53). Two ways one appears:
 *  (a) THIS call's git was timeout-killed — TerminateProcess on Windows skips
 *      git's cleanup, so a lock created at/after this attempt started is ours;
 *  (b) a PREVIOUS run crashed/was killed — git then fails FAST forever after,
 *      and the best-effort flush paths swallow it, so captures keep "succeeding"
 *      while nothing commits. A pre-existing lock older than any live git's
 *      possible hold time has no living owner and is safe to remove.
 *  Returns true when a lock was removed (a retry is then sensible). */
function clearStrandedIndexLock(repoDir: string, env: NodeJS.ProcessEnv, sinceMs: number, error: unknown): boolean {
  const killed = (error as NodeJS.ErrnoException)?.code === "ETIMEDOUT" || !!(error as { signal?: string | null })?.signal;
  try {
    const rel = execFileSync("git", ["-C", repoDir, "rev-parse", "--git-path", "index.lock"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 5_000,
    }).trim();
    const lockPath = isAbsolute(rel) ? rel : join(repoDir, rel);
    const mtimeMs = statSync(lockPath).mtimeMs;
    const stranded = killed
      ? mtimeMs >= sinceMs                          // created by the git we just killed
      : mtimeMs <= Date.now() - STALE_INDEX_LOCK_MS; // left behind long before this attempt
    if (!stranded) return false;
    rmSync(lockPath, { force: true });
    console.error(`hunch: removed a stranded index.lock at "${repoDir}" (${killed ? "this git operation timed out" : "left by an earlier interrupted git"}); retrying.`);
    return true;
  } catch {
    return false; // no lock present, or git itself unavailable — nothing to heal
  }
}

/** Why the last pull-path git call failed (issue #482). The bounded helpers swallow
 *  their errors into booleans; they also note the error here so mergeRemote can attach
 *  it to the failing step. Synchronous code only, so a module slot is race-free. */
let lastPullGitError: unknown;
function notePullGitError(error: unknown): void { lastPullGitError = error; }

export interface HunchPullFailureDetail {
  /** The mergeRemote/pull step that failed (e.g. "ls-remote", "fetch", "worktree-clean"). */
  step: string;
  /** Node error code (ETIMEDOUT), killing signal, or `exit <status>`. */
  code?: string;
  /** Last 400 characters of git's stderr, when captured. */
  stderr?: string;
}

/** Captured git stderr can echo a remote URL with embedded credentials; strip the
 *  userinfo (`://user:pass@`, `://token@`) before it is stored or printed. */
export function redactUrlUserinfo(text: string): string {
  return text.replace(/:\/\/[^\s/@'"]+@/g, "://***@");
}

function pullFailureDetail(step: string, error: unknown): HunchPullFailureDetail {
  const detail: HunchPullFailureDetail = { step };
  if (!error || typeof error !== "object") return detail;
  const err = error as { code?: unknown; signal?: unknown; status?: unknown; stderr?: unknown };
  if (typeof err.code === "string" && err.code) detail.code = err.code;
  else if (typeof err.signal === "string" && err.signal) detail.code = err.signal;
  else if (typeof err.status === "number") detail.code = `exit ${err.status}`;
  const stderr = (typeof err.stderr === "string" ? err.stderr : Buffer.isBuffer(err.stderr) ? err.stderr.toString("utf8") : "").trim();
  if (stderr) detail.stderr = redactUrlUserinfo(stderr).slice(-400);
  return detail;
}

/** One-line rendering for logs and refusal messages: `step: fetch, ETIMEDOUT, fatal: ...`. */
export function describePullFailure(detail: HunchPullFailureDetail | undefined): string {
  if (!detail) return "";
  const firstLine = detail.stderr?.split(/\r?\n/).find((line) => line.trim())?.trim();
  return [`step: ${detail.step}`, detail.code, firstLine].filter(Boolean).join(", ");
}

/** HUNCH_PULL_GIT_TIMEOUT_MS: per-process override of the read-side pull's DEFAULT
 *  remote budget (ls-remote/fetch/merge) for slow runners — a caller's explicit
 *  timeoutMs still wins; ignored unless a positive integer. */
export function pullGitTimeoutOverride(): number | undefined {
  const raw = process.env.HUNCH_PULL_GIT_TIMEOUT_MS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return value > 0 ? Math.min(600_000, value) : undefined;
}

/** Remote budget for one read-side pull: an explicit caller budget always wins;
 *  HUNCH_PULL_GIT_TIMEOUT_MS only replaces the 5s default. */
export function pullRemoteTimeoutMs(callerMs?: number): number {
  return callerMs ?? pullGitTimeoutOverride() ?? DEFAULT_READ_REMOTE_TIMEOUT_MS;
}

/** Budget for the bounded local git helpers (status, rev-parse, ls-tree): 2s by
 *  default, scaled with HUNCH_PULL_GIT_TIMEOUT_MS to max(2s, override / 2.5). */
export function pullLocalGitTimeoutMs(): number {
  const override = pullGitTimeoutOverride();
  return override === undefined ? 2_000 : Math.max(2_000, Math.round(override / 2.5));
}

/** Compare physical directory identity before path text. Git for Windows can
 * return an 8.3/short or differently-cased spelling for the same top-level
 * directory that Node reached through its long path. A nonzero file ID keeps
 * this exact even on case-sensitive Windows directories; canonical text is a
 * conservative fallback for filesystems that do not expose stable IDs. */
export function sameFilesystemEntry(left: string, right: string): boolean {
  try {
    const leftStat = statSync(left, { bigint: true });
    const rightStat = statSync(right, { bigint: true });
    if (leftStat.ino !== 0n && rightStat.ino !== 0n) {
      return leftStat.dev === rightStat.dev && leftStat.ino === rightStat.ino;
    }
  } catch { /* fall back to canonical path text */ }
  return samePlace(left) === samePlace(right);
}

/** Whether two paths resolve to the same repository identity. Comparing only
 * worktree roots is insufficient: linked worktrees have different roots but
 * share one Git common directory and therefore one publishable history. */
export function sameGitRepository(left: string, right: string): boolean {
  if (sameFilesystemEntry(left, right)) return true;
  const common = (cwd: string): string => {
    const value = gitSafeIsolated(["rev-parse", "--git-common-dir"], cwd);
    return value ? (isAbsolute(value) ? value : resolve(cwd, value)) : "";
  };
  const leftCommon = common(left);
  const rightCommon = common(right);
  return !!leftCommon && !!rightCommon && sameFilesystemEntry(leftCommon, rightCommon);
}

function remoteIdentity(raw: string, cwd: string, purpose: "route" | "publication" = "route"): string {
  const value = raw.trim();
  if (!value) return "";
  const trimRepoSuffix = (path: string): string => path.replace(/[\\/]+$/, "").replace(/\.git$/i, "");
  // Local repositories are filesystem identities, not provider aliases. Both
  // `/srv/memory` and `/srv/memory.git` may exist and publish unrelated graphs;
  // collapsing the conventional suffix is safe only for known network hosts.
  const normalizeLocalPath = (path: string): string => samePlace(path).replace(/[\\/]+$/, "");
  const normalizeNetworkPath = (host: string, path: string): string => {
    const normalized = trimRepoSuffix(path).replace(/^\/+/, "");
    return host === "github.com" || host === "www.github.com" ? normalized.toLowerCase() : normalized;
  };
  const azureDevOpsIdentity = (host: string, path: string): string | null => {
    const segments = trimRepoSuffix(path).replace(/^\/+/, "").split("/");
    let coordinates: [string, string, string] | null = null;
    if (host === "dev.azure.com" && segments.length === 4 && segments[2]!.toLowerCase() === "_git") {
      coordinates = [segments[0]!, segments[1]!, segments[3]!];
    } else if ((host === "ssh.dev.azure.com" || host === "vs-ssh.visualstudio.com")
      && segments.length === 4 && segments[0]!.toLowerCase() === "v3") {
      coordinates = [segments[1]!, segments[2]!, segments[3]!];
    } else {
      const legacyHost = host.match(/^([^.]+)\.visualstudio\.com$/);
      if (legacyHost && segments.length === 3 && segments[1]!.toLowerCase() === "_git") {
        coordinates = [legacyHost[1]!, segments[0]!, segments[2]!];
      }
    }
    if (!coordinates?.every(Boolean)) return null;
    return `provider:azure-devops:${coordinates.map((part) => part.toLowerCase()).join("/")}`;
  };
  const networkIdentity = (
    host: string,
    path: string,
    pathCaseHost = host,
    username = "",
    transport = "ssh",
  ): string => {
    const provider = azureDevOpsIdentity(host, path);
    if (provider) return provider;
    if (host === "github.com" || host === "www.github.com") {
      return `provider:github:${normalizeNetworkPath("github.com", path)}`;
    }
    // Route proof is deliberately exact for an unknown host: transport and SSH
    // account can select different namespaces. Preserve username bytes/case.
    // Publication proof is deliberately conservative in the other direction:
    // https://host/org/repo and ssh://user@host/org/repo may publish the same
    // history, so an overlay must not evade the code-remote boundary by changing
    // transport spelling.
    const account = purpose === "route" && username ? `${username}@` : "";
    const route = ["ssh", "git+ssh", "ssh+git"].includes(transport) ? "ssh" : transport;
    const normalizedPath = normalizeNetworkPath(pathCaseHost, path);
    return `net:${purpose === "route" ? route : "any"}://${account}${host}/${purpose === "publication" ? normalizedPath.toLowerCase() : normalizedPath}`;
  };
  try {
    if (value.startsWith("file://")) return `file:${normalizeLocalPath(fileURLToPath(value))}`;
  } catch { /* fall through to the literal URL form */ }
  if (isAbsolute(value) || value.startsWith("./") || value.startsWith("../")) {
    return `file:${normalizeLocalPath(resolve(cwd, value))}`;
  }
  const scp = value.match(/^(?:([^@/]+)@)?([^:/]+):(.+)$/);
  if (scp && !value.includes("://")) {
    const rawHost = scp[2]!.toLowerCase().replace(/\.$/, "");
    const host = rawHost === "www.github.com" ? "github.com" : rawHost;
    return networkIdentity(host, scp[3]!, host, scp[1] ?? "", "ssh");
  }
  if (!value.includes("://")) return `file:${normalizeLocalPath(resolve(cwd, value))}`;
  try {
    const url = new URL(value);
    const rawHostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const protocol = url.protocol.toLowerCase();
    const githubSsh443 = rawHostname === "ssh.github.com" && ["ssh:", "git+ssh:", "ssh+git:"].includes(protocol) && url.port === "443";
    const hostname = rawHostname === "www.github.com" || githubSsh443 ? "github.com" : rawHostname;
    const defaults: Record<string, string> = { "ssh:": "22", "git+ssh:": "22", "ssh+git:": "22", "https:": "443", "http:": "80", "git:": "9418" };
    const port = !githubSsh443 && url.port && url.port !== defaults[protocol] ? `:${url.port}` : "";
    const host = `${hostname}${port}`;
    return networkIdentity(
      host,
      decodeURIComponent(url.pathname),
      hostname,
      decodeURIComponent(url.username),
      protocol.replace(/:$/, ""),
    );
  } catch {
    return `literal:${trimRepoSuffix(value)}`;
  }
}

/** Canonical repository identity for deterministic, credential-free discovery.
 * The returned value is an internal identity: callers exposing it must hash
 * local `file:` identities so host paths never enter graph records. Network
 * credentials, URL query strings and fragments are deliberately excluded. */
export function canonicalRemoteRepositoryIdentity(raw: string, cwd: string): string {
  return remoteIdentity(raw, cwd, "publication");
}

function localRemotePath(raw: string, cwd: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    if (value.startsWith("file://")) return samePlace(fileURLToPath(value));
  } catch { return null; }
  if (isAbsolute(value) || value.startsWith("./") || value.startsWith("../")) {
    return samePlace(resolve(cwd, value));
  }
  const scp = value.match(/^(?:[^@/]+@)?[^:/]+:.+$/);
  if (!value.includes("://") && !scp) return samePlace(resolve(cwd, value));
  return null;
}

/** The root commits (in a shallow clone, the visible boundary) of a HEAD. They can't change while
 *  HEAD stays the same, so they are read once per process. */
const rootsOfHead = new Map<string, string[]>();
function rootCommits(cwd: string, head: string): string[] {
  const key = `${cwd}\0${head}`;
  let roots = rootsOfHead.get(key);
  if (!roots) {
    roots = gitSafeIsolated(["rev-list", "--max-parents=0", head], cwd).split(/\r?\n/).filter((oid) => /^[0-9a-f]{40,64}$/i.test(oid));
    if (roots.length) rootsOfHead.set(key, roots);
  }
  return roots;
}

function repositoriesShareCommitObjects(left: string, right: string): boolean {
  const leftHead = gitSafeIsolated(["rev-parse", "--verify", "HEAD^{commit}"], left);
  const rightHead = gitSafeIsolated(["rev-parse", "--verify", "HEAD^{commit}"], right);
  if (!leftHead || !rightHead) return false;
  // Comparing only the tips misses a forked contamination: the code repo and
  // an overlay can each add a unique commit after sharing an older code
  // history. Pushing the overlay tip would still publish every reachable code
  // ancestor. Full repositories that share ancestry share at least one root;
  // for shallow repositories, also ask whether either visible boundary/root is
  // present in the other object database.
  const hasOneOf = (cwd: string, oids: string[]): boolean =>
    !!gitRawSafeIsolated(["rev-list", "--no-walk", "--ignore-missing", ...oids.slice(0, 500), "--"], cwd)?.trim();
  return hasOneOf(right, [leftHead, ...rootCommits(left, leftHead)]) || hasOneOf(left, [rightHead, ...rootCommits(right, rightHead)]);
}

function localRemoteTargets(cwd: string): string[] {
  const out = gitRawSafeIsolated(["remote", "-v"], cwd) ?? "";
  const targets = new Set<string>();
  for (const line of out.split("\n")) {
    const match = line.match(/^[^\t]+\t(.+) \((?:fetch|push)\)$/);
    if (!match) continue;
    const target = localRemotePath(match[1]!, cwd);
    if (target) targets.add(target);
  }
  return [...targets];
}

function repositoryTargetMatches(target: string, repoRoot: string): boolean {
  return sameGitRepository(target, repoRoot) || repositoriesShareCommitObjects(target, repoRoot);
}

/** Resolve a user-supplied Git remote once, before handing it to commands that
 * run from different working directories. Git otherwise gives a relative local
 * URL a different meaning under `git clone` and `git -C <overlay> remote add`,
 * which can turn a successful preflight into a later privacy-boundary escape. */
export function canonicalRemoteUrl(raw: string, cwd: string): string {
  const value = raw.trim();
  if (!value) return "";
  try {
    if (value.startsWith("file://")) return samePlace(fileURLToPath(value));
  } catch { /* let Git report an invalid URL without weakening the boundary */ }
  if (isAbsolute(value)) return samePlace(value);
  const scp = value.match(/^(?:[^@/]+@)?[^:/]+:.+$/);
  if (!value.includes("://") && !scp) return samePlace(resolve(cwd, value));
  return value;
}

/** Compare two remote spellings in the contexts where Git would interpret
 * them. This is identity comparison, not brittle string equality. */
export function sameRemoteUrl(left: string, leftCwd: string, right: string, rightCwd: string): boolean {
  const leftIdentity = remoteIdentity(left, leftCwd, "route");
  return !!leftIdentity && leftIdentity === remoteIdentity(right, rightCwd, "route");
}

function gitRemoteIdentities(cwd: string, direction: "fetch" | "push" | "any" = "any"): Set<string> {
  const out = gitRawSafeIsolated(["remote", "-v"], cwd) ?? "";
  const identities = new Set<string>();
  for (const line of out.split("\n")) {
    const match = line.match(/^[^\t]+\t(.+) \((fetch|push)\)$/);
    if (!match) continue;
    if (direction !== "any" && match[2] !== direction) continue;
    const identity = remoteIdentity(match[1]!, cwd, "publication");
    if (identity) identities.add(identity);
  }
  return identities;
}

/** True when two worktrees can publish to the same local Git history OR name
 * the same configured remote repository. Separate clones of one remote are a
 * single publication boundary even though their local common dirs differ. */
export function sameGitPublication(left: string, right: string): boolean {
  if (proofAnswers) return provesSamePublication(left, right);
  proofAnswers = new Map();
  try { return provesSamePublication(left, right); } finally { proofAnswers = null; }
}

function provesSamePublication(left: string, right: string): boolean {
  if (sameGitRepository(left, right)) return true;
  // A clone of the code repository with its origin removed still carries the
  // same commit objects. Treat shared history as one publication boundary; a
  // memory overlay must start from an independent graph history.
  if (repositoriesShareCommitObjects(left, right)) return true;
  for (const target of localRemoteTargets(left)) if (repositoryTargetMatches(target, right)) return true;
  for (const target of localRemoteTargets(right)) if (repositoryTargetMatches(target, left)) return true;
  const leftRemotes = gitRemoteIdentities(left);
  if (!leftRemotes.size) return false;
  for (const remote of gitRemoteIdentities(right)) if (leftRemotes.has(remote)) return true;
  return false;
}

/** Preflight a requested overlay URL before clone/attach can mutate a remote. */
export function repositoryUsesRemote(repoRoot: string, remoteUrl: string, remoteCwd = repoRoot): boolean {
  const localTarget = localRemotePath(remoteUrl, remoteCwd);
  if (localTarget && repositoryTargetMatches(localTarget, repoRoot)) return true;
  const requested = remoteIdentity(remoteUrl, remoteCwd, "publication");
  return !!requested && gitRemoteIdentities(repoRoot).has(requested);
}

/** The MAIN worktree's root — the stable anchor for an overlay store. A linked worktree
 *  can be `git worktree remove`d, so anything anchored inside it (an overlay clone, an
 *  absolute pointer target) silently dies for every OTHER worktree; the main checkout
 *  can't be removed. Falls back to `root` when the layout isn't the standard `.git` dir
 *  (or not a git repo), preserving today's behavior. */
export function mainWorktreeRoot(root: string): string {
  const common = gitCommonDir(root);
  if (!common) return root;
  const abs = resolve(root, common);
  return basename(abs) === ".git" ? dirname(abs) : root;
}

/** Stable, privacy-safe repository label for artifacts that must be reusable
 * across linked worktrees and ordinary clones. Prefer the canonical fetch
 * remote identity: its SHA-256 digest exposes neither a private URL nor a local
 * path, ignores mutable remote aliases, and does not depend on clone depth. If
 * several fetch remotes exist, canonical identity ordering makes the choice
 * deterministic without privileging a name such as `origin`.
 *
 * Remote-less full clones fall back to intrinsic root commits. A remote-less
 * shallow clone cannot prove a clone-independent repository identity without
 * fetching missing history or persisting a shared ID, so it retains the local
 * main-worktree label (which is still stable across linked worktrees). */
export function stableRepositoryName(root: string): string {
  const fetchRemote = [...gitRemoteIdentities(root, "fetch")].sort()[0];
  if (fetchRemote) {
    const digest = createHash("sha256").update(fetchRemote, "utf8").digest("hex");
    return `git-remote:sha256:${digest}`;
  }
  const shallow = gitSafeIsolated(["rev-parse", "--is-shallow-repository"], root) === "true";
  if (shallow) return basename(mainWorktreeRoot(root));
  const roots = gitSafeWithoutReplacements(["rev-list", "--max-parents=0", "HEAD"], root)
    .split(/\s+/)
    .filter(Boolean)
    .sort();
  if (roots.length) return `git:${roots.join("+")}`;
  return basename(mainWorktreeRoot(root));
}

/** Best-effort: stage ONLY the hunch dir, commit, and push the repo it lives in. Shared by
 *  the post-commit auto-commit (CLI sync --commit), MCP private writes, and `hunch private
 *  --sync`. HUNCH_SYNC=1 stops the created commit from re-triggering the post-commit hook
 *  (no recursion). Stages with a pathspec scoped to `hunchDir`, so it never sweeps unrelated
 *  working-tree changes. Never throws — a non-repo dir / offline push just no-ops.
 *  `push: false` commits WITHOUT merging or pushing — required when hunchDir is the PUBLIC
 *  .hunch/ inside the user's code repo: an automatic pull/push there would merge the remote
 *  into their working branch and publish their unpushed code commits. The memory commit
 *  simply rides the user's next push.
 *  Returns what ACTUALLY happened, so callers never report a commit that was skipped:
 *  "pushed" (commit created and pushed), "committed" (commit created; push not requested,
 *  or the merge/push failed — retry rides the next flush), null (nothing committed: lock
 *  held, backstop refusal, nothing staged, or not a repo). */
export type GitMemoryObservation =
  | { kind: "committed"; commitSha: string }
  | { kind: "published"; commitSha: string; ref: string; basis: "push-status" | "remote-ref-confirmed" };
export type GitMemoryObserver = (event: GitMemoryObservation) => void;
export type HunchCommitOptions = (
  /** `identityOf`: the commit this one follows. Whoever made it makes this one too: its
   *  `git -c user.email=…` or a session's own settings do not reach a background hook. */
  | { push: false; alsoStage?: string[]; holdBack?: HunchHoldBack; identityOf?: string }
  | { push?: true; protectedRepoRoot: string; alsoStage?: string[]; remote?: HunchRemoteContract }
) & { observe?: GitMemoryObserver; facts?: FlushGitFacts };

/** What one `git rev-parse` run in a memory directory says about its repository.
 *  A flush used to ask for each of these in its own spawn (the auto-commit policy,
 *  the staged-set check, the hooks dir and the code-link trailers); none of them
 *  changes within a flush. */
export interface MemoryRepoProbe {
  /** The memory directory the probe ran in. */
  dir: string;
  /** `--show-prefix`, as printed. */
  prefix: string;
  /** `--absolute-git-dir`, as printed. */
  gitDir: string;
  /** `--git-common-dir`, absolute. */
  commonDir: string;
  /** `--is-shallow-repository`. */
  shallow: string;
}

/** Answers one flush gathers once and hands down: the repository probe and the
 *  git user identity lines gitTouchedFiles already read. Scoped to one flush;
 *  never kept across calls. */
export interface FlushGitFacts {
  probe?: () => MemoryRepoProbe | null;
  /** `git config -z --get-regexp ^user\.(name|email)$` output, read in `cwd` with
   *  every GIT_* variable stripped. */
  userConfig?: { cwd: string; listedZ: string };
}

/** One rev-parse for the layout facts of the repository holding `hunchDir`. Null
 *  when git cannot answer the layout (the caller then asks each question the
 *  pre-probe way). */
export function probeMemoryRepo(hunchDir: string, options: { env?: NodeJS.ProcessEnv } = {}): MemoryRepoProbe | null {
  const args = ["-C", hunchDir, "rev-parse", "--show-prefix", "--absolute-git-dir", "--is-shallow-repository",
    "--path-format=absolute", "--git-common-dir"];
  let out: string;
  try {
    out = execFileSync("git", args, {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: options.env ?? foreignRepoEnv(process.env), timeout: commitGitTimeoutMs(),
    });
  } catch {
    return null;
  }
  const lines = out.split("\n");
  const [prefix = "", gitDir = "", shallow = "", commonDir = ""] = lines;
  // An older git echoes an unknown --path-format back as a line: the absolute checks catch the shift.
  if (lines.length < 5) return null;
  if (!isAbsolute(gitDir) || !isAbsolute(commonDir) || (shallow !== "true" && shallow !== "false")) return null;
  if ([prefix, gitDir, commonDir].some((value) => value.includes("\r"))) return null;
  return { dir: hunchDir, prefix, gitDir, commonDir, shallow };
}

/** A thunk that probes once, on first use. */
export function lazyMemoryRepoProbe(hunchDir: string, options: { env?: NodeJS.ProcessEnv } = {}): () => MemoryRepoProbe | null {
  let probed: { value: MemoryRepoProbe | null } | undefined;
  return () => (probed ??= { value: probeMemoryRepo(hunchDir, options) }).value;
}

/** Whether `probe` answers for the repository at `cwd` the way a fresh git call there
 *  would: it ran in `cwd`'s child memory directory, inside the same repository. A
 *  memory directory that is a link (symlink or junction), or whose real path is not
 *  inside `cwd`'s real path, may sit in another repository: never covered (as
 *  parentLayout refuses a linked memory directory). */
function probeCovers(probe: MemoryRepoProbe | null | undefined, cwd: string): probe is MemoryRepoProbe {
  if (!probe || probe.prefix === "" || resolve(dirname(probe.dir)) !== resolve(cwd)) return false;
  try {
    if (lstatSync(probe.dir).isSymbolicLink()) return false;
    return realpathSync(probe.dir) === join(realpathSync(cwd), basename(resolve(probe.dir)));
  } catch {
    return false;
  }
}

/** GIT_* variables that change neither which repository git opens nor what its
 *  configuration says. */
const CONFIG_NEUTRAL_GIT_ENV = new Set(["GIT_EDITOR", "GIT_PAGER", "GIT_TERMINAL_PROMPT", "GIT_OPTIONAL_LOCKS", "GIT_ASKPASS", "GIT_SSH", "GIT_SSH_COMMAND", "GIT_MERGE_AUTOEDIT"]);

/** The user identity listing gitTouchedFiles read earlier in this flush, when it
 *  answers what applyMachineIdentity would ask: same repository (the memory
 *  directory's parent, as the probe proves) and an environment whose only GIT_*
 *  variables are configuration-neutral (gitTouchedFiles strips every GIT_* one). */
function sharedUserConfig(hunchDir: string, probe: MemoryRepoProbe | null, facts?: FlushGitFacts): string | null {
  const shared = facts?.userConfig;
  if (!shared || !probeCovers(probe, shared.cwd) || resolve(probe.dir) !== resolve(hunchDir)) return null;
  if (Object.keys(process.env).some((key) => key.toUpperCase().startsWith("GIT_") && !CONFIG_NEUTRAL_GIT_ENV.has(key.toUpperCase()))) return null;
  return shared.listedZ;
}

function observeGit(observer: GitMemoryObserver | undefined, event: GitMemoryObservation): void {
  try { observer?.(event); } catch { /* observation cannot change a Git outcome */ }
}

/** A team sync never delegates destination or ref selection to ambient Git
 * configuration. The committed team pointer supplies one fetch URL, one push
 * URL, and one canonical branch ref; `verify` re-proves that contract at each
 * network seam while the Hunch lock is held. */
export interface HunchRemoteContract {
  fetchUrl: string;
  pushUrl: string;
  urlCwd: string;
  ref: string;
  verify: () => boolean;
}

const CAPTURE_REMOTE_TIMEOUT_MS = 15_000;
/** A user's whole branch can be large, so `hunch push` gets far longer than a memory capture push. */
const BRANCH_PUSH_TIMEOUT_MS = 300_000;
export const DEFAULT_READ_REMOTE_TIMEOUT_MS = 5_000;
// A capture can spend roughly 90s in commit + bounded merge/push/retry seams,
// plus at most OVERLAY_PROBE_BUDGET_MS for the changed-path probe (~100s).
// A contending writer waits beyond that proven ceiling, then takes the lock and
// drains every already-durable JSON write itself. This removes the old "maybe a
// third capture sweeps it later" liveness hole.
const CAPTURE_LOCK_HANDOFF_MS = 120_000;
/** Longest one git call inside a memory flush may take before it is stopped and the flush
 *  reports durability "local" (HUNCH_COMMIT_GIT_TIMEOUT_MS overrides; tests use a short one). */
const COMMIT_GIT_TIMEOUT_MS = 60_000;
const SLOW_FLUSH_MS = 5_000;
/** Shared bound for the changed-path probe (rev-parse + status) inside the commit lock. */
const OVERLAY_PROBE_BUDGET_MS = 10_000;
function commitGitTimeoutMs(): number {
  const raw = Number(process.env.HUNCH_COMMIT_GIT_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : COMMIT_GIT_TIMEOUT_MS;
}

function unsafeOverlayPublication(hunchDir: string, protectedRepoRoot: string): boolean {
  let currentOverlayRoot = dirname(resolve(hunchDir));
  try { currentOverlayRoot = dirname(realpathSync(hunchDir)); } catch { return true; }
  const standalone = isGitRepoRoot(currentOverlayRoot);
  const overlapsCode = standalone ? sameGitPublication(currentOverlayRoot, protectedRepoRoot) : null;
  const unsafe = !standalone || overlapsCode === true;
  if (unsafe && process.env.HUNCH_TEAM_CLONE_DEBUG === "1") {
    process.stderr.write(
      `[hunch-team-boundary] standalone=${standalone} overlaps_code=${overlapsCode ?? "unchecked"}\n`,
    );
  }
  return unsafe;
}

/** How far back a capture looks past its own earlier memory commits for the code head. */
const CODE_HEAD_SEARCH_DEPTH = 200;

/** The `Hunch-Code-Branch` / `Hunch-Code-Head` trailer lines for a PUBLIC memory commit
 *  (memory lane Phase 1): the branch checked out and the code commit the memory was
 *  captured against. Read before the memory commit moves HEAD. Walking first-parent
 *  history, a memory commit (one carrying `Hunch-Code-Head`, or an older one whose
 *  subject is `hunch:`) is skipped when it touched nothing but `.hunch/` and the
 *  generated grounding docs; any other commit is the code head. An earlier trailer's
 *  value is never copied: after a rebase it names a commit the branch no longer has. A
 *  detached HEAD records the head only; anything git cannot answer (including a memory
 *  commit at a shallow clone's boundary, whose listing is its whole tree) is omitted,
 *  never guessed. Empty string when there is nothing to record. */
function codeLinkTrailers(hunchDir: string, env: NodeJS.ProcessEnv, probe?: MemoryRepoProbe | null): string {
  const read = (args: string[], cwd = hunchDir): string => {
    try {
      return execFileSync("git", ["--no-replace-objects", "-C", cwd, ...args], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs(),
        maxBuffer: 64 * 1024 * 1024,
      }).trim();
    } catch { return ""; }
  };
  const isSha = (value: string): boolean => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
  const lines: string[] = [];
  // Full ref, not --short: --short disambiguates against a same-named tag ("heads/x").
  const ref = read(["symbolic-ref", "--quiet", "HEAD"]);
  const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
  if (branch && !/\s/.test(branch)) lines.push(`Hunch-Code-Branch: ${branch}`);
  // `git log` paths are toplevel-relative, and the project may sit in a subdirectory.
  const [shallow = "", prefix = ""] = (probe ? parentLayout(hunchDir, probe) : null)
    ?? read(["rev-parse", "--is-shallow-repository", "--show-prefix"], dirname(hunchDir)).split("\n");
  const memoryDir = `${prefix}${basename(resolve(hunchDir))}/`;
  const isMemoryFile = (file: string): boolean =>
    !file || file.startsWith(memoryDir) || (file.startsWith(prefix) && HUNCH_MANAGED_FILES.has(file.slice(prefix.length)));
  const head = codeHeadOf(
    (skip, count, from) => read(["-c", "log.showSignature=false", "-c", "core.quotePath=false", "log", "--first-parent",
      "--no-color", "--name-only", `--max-count=${count}`, ...(skip ? [`--skip=${skip}`] : []),
      "--format=%x1e%H%x1f%P%x1f%(trailers:key=Hunch-Code-Head,valueonly,separator=%x20)%x1f%s", from, "--"]),
    isMemoryFile, shallow === "true");
  if (head) lines.push(`Hunch-Code-Head: ${head}`);
  return lines.join("\n");
}

/** The first window of the code-head walk. Most walks end at the first or second
 *  commit; the rest of the CODE_HEAD_SEARCH_DEPTH budget is read only when a whole
 *  window was memory commits. */
const CODE_HEAD_FIRST_WINDOW = 16;

/** The code-head walk over first-parent history (see codeLinkTrailers), read in
 *  windows: the first CODE_HEAD_FIRST_WINDOW commits from HEAD, then, only when every
 *  one of them was skipped as a memory commit, the rest of the CODE_HEAD_SEARCH_DEPTH
 *  budget from the last commit read (its first-parent chain is fixed, so the two
 *  windows list exactly the commits one CODE_HEAD_SEARCH_DEPTH listing would). The
 *  sha of the code head, or "" when the walk names none. `log(skip, count, from)`
 *  returns `git log` output, "" when git cannot answer. Exported for tests. */
export function codeHeadOf(log: (skip: number, count: number, from: string) => string, isMemoryFile: (file: string) => boolean, shallow: boolean): string {
  const isSha = (value: string): boolean => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
  let walked = 0;
  let from = "HEAD";
  let skip = 0;
  while (walked < CODE_HEAD_SEARCH_DEPTH) {
    const count = walked === 0 ? Math.min(CODE_HEAD_FIRST_WINDOW, CODE_HEAD_SEARCH_DEPTH) : CODE_HEAD_SEARCH_DEPTH - walked;
    const entries = log(skip, count, from).split("\x1e").slice(1);
    let last = "";
    for (const entry of entries) {
      const [header = "", ...files] = entry.split("\n");
      const [sha = "", parents = "", linked = "", ...subject] = header.split("\x1f");
      if (!isSha(sha)) return "";
      const memoryCommit = linked !== "" || HUNCH_COMMIT_SUBJECT.test(subject.join("\x1f"));
      if (memoryCommit && !parents && shallow) return "";
      if (memoryCommit && files.every(isMemoryFile)) { last = sha; continue; }
      return sha;
    }
    // A short window is the end of history (or git could not answer): nothing more to read.
    if (entries.length < count || !last) return "";
    walked += count;
    from = last;
    skip = 1;
  }
  return "";
}

/** The parent directory's `--is-shallow-repository` and `--show-prefix` lines, derived
 *  from the memory directory's probe: its prefix minus the last segment, when that
 *  segment is the directory's own name and not a link (git's prefix follows the real
 *  path). Null whenever the derivation could differ from asking git there. */
function parentLayout(hunchDir: string, probe: MemoryRepoProbe): [string, string] | null {
  try {
    if (!probe.prefix.endsWith("/") || resolve(probe.dir) !== resolve(hunchDir) || lstatSync(hunchDir).isSymbolicLink()) return null;
    const parts = probe.prefix.slice(0, -1).split("/");
    if (parts.pop() !== basename(resolve(hunchDir))) return null;
    return [probe.shallow, parts.length ? `${parts.join("/")}/` : ""];
  } catch {
    return null;
  }
}

/** `-m` arguments for a memory commit. Git reads trailers from the LAST paragraph only,
 *  so the code-link lines join a trailer paragraph the caller already ended with instead
 *  of hiding it behind a new one. */
function memoryCommitMessageArgs(message: string, trailers: string): string[] {
  if (!trailers) return ["-m", message];
  const body = message.replace(/\s+$/, "");
  const paragraphs = body.split(/\n\s*\n/);
  const last = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1]!.split("\n") : [];
  // Git's grammar: "Key: value" or "Key:value", with indented continuation lines.
  return last.length && /^[A-Za-z0-9-]+:\s*\S/.test(last[0]!)
    && last.every((line) => /^[A-Za-z0-9-]+:\s*\S/.test(line) || /^\s+\S/.test(line))
    ? ["-m", `${body}\n${trailers}`]
    : ["-m", message, "-m", trailers];
}

/** A public commit's held captures: relative path (forward slashes, under hunchDir) -> sha256
 *  of the held bytes. `onResult` is called exactly once per call with the paths still held
 *  (left out of HEAD); empty means none is held any longer. A call that never reaches the
 *  decision (no lock, nothing staged, a refused stage) reports the list unchanged. */
export interface HunchHoldBack {
  entries: Record<string, string>;
  onResult: (stillHeld: string[]) => void;
  /** Grounding docs to stage with the commit, asked for only when the decision holds nothing back. */
  groundingIfNoneHeld?: () => string[];
}

let afterHoldBackDecisionForTests: (() => void) | null = null;
/** Test seam: run `fn` inside the commit lock right after a hold-back decision unstaged its
 *  candidates and before the commit (null restores none). Not for production callers. */
export function __setAfterHoldBackDecisionForTests(fn: (() => void) | null): void {
  afterHoldBackDecisionForTests = fn;
}
/** Test seam: runs right after the state commit, before a held-back fold. */
let afterStateCommitForTests: (() => void) | null = null;
export function __setAfterStateCommitForTests(fn: (() => void) | null): void {
  afterStateCommitForTests = fn;
}

/** When `dir` lies in a worktree folder that was copied (`cp -r`), the worktree it was copied
 *  from; else "". The copy's `.git` file still names the original's git dir, whose back-link
 *  names the original. A moved worktree (the original is gone) is not a copy. */
export function copiedWorktreeOwner(dir: string): string {
  try {
    for (let at = resolve(dir); ; at = dirname(at)) {
      const dotGit = join(at, ".git");
      if (existsSync(dotGit)) {
        if (!lstatSync(dotGit).isFile()) return "";
        const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
        if (!named) return "";
        const gitdir = resolve(at, named);
        if (basename(dirname(gitdir)) !== "worktrees") return "";
        const owner = resolve(gitdir, readFileSync(join(gitdir, "gitdir"), "utf8").trim());
        return existsSync(owner) && !sameFilesystemEntry(owner, dotGit) ? dirname(owner) : "";
      }
      if (dirname(at) === at) return "";
    }
  } catch {
    return "";
  }
}

export function commitAndPushHunch(hunchDir: string, message: string, opts: HunchCommitOptions): "pushed" | "committed" | null {
  const holdBack = opts && opts.push === false && opts.holdBack && Object.keys(opts.holdBack.entries).length ? opts.holdBack : null;
  if (!holdBack) return commitHunchMemory(hunchDir, message, opts, null);
  let reported = false;
  const report = (still: string[]): void => {
    if (reported) return;
    reported = true;
    try { holdBack.onResult(still); } catch { /* best effort: the held list is advisory */ }
  };
  try {
    return commitHunchMemory(hunchDir, message, opts, { entries: holdBack.entries, onResult: report, groundingIfNoneHeld: holdBack.groundingIfNoneHeld });
  } finally {
    report(Object.keys(holdBack.entries));
  }
}

function commitHunchMemory(hunchDir: string, message: string, opts: HunchCommitOptions, holdBack: HunchHoldBack | null): "pushed" | "committed" | null {
  // Runtime callers may be older compiled JS even though TypeScript requires the
  // protected-repository contract. Preserve this helper's never-throw promise and
  // fail closed instead of dereferencing a missing options object.
  if (!opts) {
    console.error(`hunch: refusing to auto-commit memory at "${hunchDir}" — the protected repository identity was not provided. Nothing was staged, committed, or pushed.`);
    return null;
  }
  // A push-capable target is a PRIVATE/SHARED overlay and must live directly
  // inside its OWN repository. `git -C` otherwise walks upward and may resolve
  // a nested overlay to the user's code repo. JSON-only private artifacts would
  // pass the staged-file backstop below, so enforce the repository boundary
  // before staging even one byte. Public `.hunch/` commits intentionally use
  // push:false and are allowed to resolve to the enclosing project repository.
  if (opts.push !== false) {
    // Working privately (store/privateGate.ts): nothing leaves this machine.
    if (memoryWriteRefusal(join(hunchDir, "decisions", "x.json"))) return null;
    if (unsafeOverlayPublication(hunchDir, opts.protectedRepoRoot)) {
      console.error(`hunch: refusing to auto-commit private memory at "${hunchDir}" — it is not a standalone Git repository distinct from the protected code repository. Nothing was staged, committed, or pushed. (Run \`hunch private\` or \`hunch shared --repo <url>\` to create a dedicated overlay repository.)`);
      return null;
    }
  }
  const owner = copiedWorktreeOwner(hunchDir);
  if (owner) {
    console.error(`hunch: this folder is a copy of the worktree at ${owner}, and both share one HEAD, so a commit here would land there. Nothing was committed. Make a real worktree instead: hunch worktree`);
    return null;
  }
  // Serialize across worktrees: several worktrees auto-committing the SAME overlay repo
  // at once would race git's index.lock. A contender whose record is already
  // durable waits for the live owner to finish, then acquires the lock and
  // drains anything the owner's exact path snapshot did not include.
  const lock = join(hunchDir, ".hunch-commit.lock");
  const firstLockAttempt = acquireCommitLock(lock);
  if (firstLockAttempt.state !== "acquired"
    && !waitForCommitLockHandoff(lock, firstLockAttempt, CAPTURE_LOCK_HANDOFF_MS)) return null;
  try {
    // Identity is applied below, once there is a memory commit to make.
    const env = foreignRepoEnv({
      ...process.env,
      HUNCH_SYNC: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_MERGE_AUTOEDIT: "no",
      GIT_ATTR_NOSYSTEM: "1",
    });
    // Layout answers for this flush: the caller's probe (the policy check already ran
    // it), else one taken on first use below, where the staged-set check asked before.
    const probe = opts.facts?.probe ?? lazyMemoryRepoProbe(hunchDir, { env });
    const run = (args: string[]): boolean => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const startedAt = Date.now();
        try {
          // A served write blocks on this call: bound it, and never let a commit trigger git's
          // automatic gc (minutes of repacking inside one write, fnd_4318727d35). A timed-out
          // call returns false, the flush reports durability "local", and the next flush
          // sweeps the same files up — nothing is lost, and the server is not frozen.
          execFileSync("git", ["-C", hunchDir, "-c", "gc.auto=0", ...args], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
          const took = Date.now() - startedAt;
          if (took > SLOW_FLUSH_MS) console.error(`hunch: git ${args.find((a) => !a.startsWith("-") && a !== "core.autocrlf=false") ?? args[0]} in "${hunchDir}" took ${took} ms`);
          return true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException & { signal?: string }).signal === "SIGTERM" || (error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
            console.error(`hunch: git ${args.find((a) => !a.startsWith("-")) ?? args[0]} in "${hunchDir}" exceeded ${commitGitTimeoutMs()} ms and was stopped; the write stays local until the next flush`);
            return false;
          }
          // best-effort: nothing staged / not a repo / offline — EXCEPT a
          // stranded index.lock, which would otherwise fail every future
          // flush silently (issue #53); heal it and retry once.
          if (!clearStrandedIndexLock(hunchDir, env, startedAt, error)) return false;
        }
      }
      return false;
    };
    const configStays = opts.push === false && leavesConfigOut(hunchDir);
    // null: the pre-sweep index could not be read, so nothing is held back (base).
    let preStaged: Set<string> | null = new Set<string>();
    if (opts.push !== false) {
      if (!overlayAttributeSourcesAreSafe(hunchDir, env)) {
        console.error(`hunch: refusing to auto-commit private memory at "${hunchDir}" — an unsafe Git attributes source could transform memory bytes. Nothing was staged, committed, or pushed.`);
        return null;
      }
      const paths = committableOverlayJsonPaths(hunchDir);
      if (!paths) return null;
      // Force-add only the exact contained JSON source-of-truth allowlist. A
      // remote .gitignore, local info/exclude, or ambient excludesFile must not
      // be able to silently stop the shared graph's heartbeat. Only paths git
      // reports as changed need staging; any doubt falls back to the full list.
      const toAdd = changedOverlayPaths(hunchDir, env, paths) ?? paths;
      for (let index = 0; index < toAdd.length; index += 128) {
        if (!run(["-c", `core.attributesFile=${gitNullDevice()}`, "-c", "core.autocrlf=false", "add", "-f", "--", ...toAdd.slice(index, index + 128)])) {
          run(["reset", "-q", "--", "."]);
          return null;
        }
      }
    } else {
      // A held file the user already put in the index by hand (`git add`, or `git add -N`
      // intent-to-add, which `diff --cached` does not list) is theirs to commit: snapshot index
      // membership BEFORE the sweep so it is never a hold-back candidate. A failed read means
      // no hold-back.
      if (holdBack) {
        try {
          const pre = execFileSync("git", ["-C", hunchDir, "-c", "gc.auto=0", "-c", "core.quotePath=false",
            "ls-files", "--", "."],
          { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs() });
          preStaged = new Set(pre.split("\n").map((line) => line.trim().replace(/\\/g, "/")).filter(Boolean));
        } catch {
          preStaged = null;
        }
      }
      run(["add", "--", ".", ...(configStays ? [":(exclude)config.json"] : [])]);
    }
    // Snapshot replacement can remove stale per-record JSON. Only a push-capable
    // private/shared store may stage those deletions: the publication boundary
    // above has already proved that it is a standalone repository distinct from
    // the protected code repository. `-u` is still scoped to this exact Hunch
    // subtree, and the staged-set guard below admits only contained JSON deletes.
    // Public stores retain the older no-deletion rule because they live inside
    // the user's code repository.
    if (opts.push !== false && !run([
      "-c", `core.attributesFile=${gitNullDevice()}`,
      "-c", "core.autocrlf=false",
      "add", "-u", "--", ".",
    ])) {
      run(["reset", "-q", "--", "."]);
      return null;
    }

    // SAFETY BACKSTOP (critical — bug_overlay_clobber): only contained JSON
    // memory bytes may be committed. Renames, copies, type changes, local.json,
    // derived artifacts and every path outside this exact Hunch subtree remain
    // fail-closed. A deletion is admitted only for the already-proven standalone
    // private/shared repository above; it can never delete protected source.
    const staged = stagedMemoryPaths(hunchDir, env, opts.push !== false, probe());
    if (staged === null) {
      try { execFileSync("git", ["-C", hunchDir, "reset", "-q", "--", "."], { stdio: "ignore", env, timeout: commitGitTimeoutMs() }); } catch { /* best-effort unstage */ }
      // Public-store commits (push:false) skip QUIETLY: a non-memory staged set there is
      // usually just the user's own staged work, not a misconfigured overlay — the record
      // stays on disk and the next flush's `git add .` sweeps it up. The overlay path
      // stays loud: there it signals the escaped-to-project-repo misconfiguration.
      if (opts.push !== false) {
        console.error(`hunch: refusing to auto-commit memory at "${hunchDir}" — the staged change includes an unsafe deletion or non-memory file, so this is not a clean overlay repo. Nothing was committed or pushed. (Use \`hunch shared --repo <url>\` so the overlay is its OWN git repo.)`);
      }
      return null;
    }
    // Unstage every derived artifact the scan skipped (catch-log, SQLite index,
    // atomic-write temps). A public store keeps ordinary ignore semantics, so one
    // created before those ignore entries existed still stages them above — and the
    // commit below is `--only` over the memory paths, which would leave them in the
    // index forever. A permanently dirty index is what the release gate reads as an
    // unstable tree, and it is exactly what `git reset -- .` used to clean up as a
    // side effect of the abort path these artifacts no longer take.
    if (staged.derived.length) run(["reset", "-q", "--", ...staged.derived]);
    // A record nobody can read never replaces a good one; `hunch status` names it.
    const broken = staged.memory.filter((path) => unreadableRecordFile(join(hunchDir, path)));
    for (let index = 0; index < broken.length; index += 128) run(["reset", "-q", "--", ...broken.slice(index, index + 128)]);
    let memoryPaths = staged.memory.filter((path) => !broken.includes(path) && !(configStays && path === "config.json"));
    if (memoryPaths.length === 0) return null;
    // Held captures (a state write under an active capture hold) are decided from what git
    // ACTUALLY staged, under this lock; any doubt commits everything, as base.
    let heldBack: string[] = [];
    let heldIds: string[] = [];
    const alsoStage = [...(opts.alsoStage ?? [])];
    if (holdBack) {
      const decision = preStaged ? holdBackCandidates(hunchDir, env, memoryPaths, holdBack.entries, preStaged) : { paths: [] as string[], ids: [] as string[] };
      heldBack = decision.paths;
      heldIds = decision.ids;
      // Unstage the candidates. A failed reset is doubt: put them back and commit everything.
      if (heldBack.length) {
        let unstaged = true;
        for (let index = 0; index < heldBack.length && unstaged; index += 128) unstaged = run(["reset", "-q", "--", ...heldBack.slice(index, index + 128)]);
        if (!unstaged) {
          for (let index = 0; index < heldBack.length; index += 128) run(["add", "--", ...heldBack.slice(index, index + 128)]);
          heldBack = [];
          heldIds = [];
        }
      }
      if (heldBack.length === 0) {
        holdBack.onResult([]);
        // Nothing held back: the grounding docs ride this commit, as on the no-hold path.
        if (holdBack.groundingIfNoneHeld) {
          try { alsoStage.push(...holdBack.groundingIfNoneHeld()); } catch { /* grounding is best effort */ }
        }
      } else {
        const held = new Set(heldBack);
        const rest = memoryPaths.filter((path) => !held.has(path));
        if (rest.length === 0) {
          holdBack.onResult(heldBack);
          return null;
        }
        memoryPaths = rest;
        afterHoldBackDecisionForTests?.();
      }
    }
    // Grounding docs refreshed by this capture ride the same memory commit, so committed record
    // counts can never go stale (the refresh-counts treadmill: every capture commit bumped the
    // count and re-staled the docs for the next release-gate clean-tree check). Staged AFTER the
    // memory-only backstop on purpose: alsoStage is a code-controlled list of generated grounding
    // docs the caller verified git-clean BEFORE rewriting, so it can neither weaken the
    // bug_overlay_clobber detection above nor sweep user edits.
    // core.autocrlf=false on every memory add/checkout: the Git-for-Windows
    // installer default (system gitconfig autocrlf=true) would re-encode the
    // graph's JSON bytes in transit, breaking byte-exact content hashes.
    // Grounding docs (alsoStage) are NOT .hunch JSON: they stage with the repo's own EOL
    // settings, so a CRLF working copy of an LF-stored CLAUDE.md is normalised, not committed
    // verbatim.
    const addArgs = (files: string[]): string[] => opts.push === false
      ? ["add", "--", ...files]
      : ["-c", `core.attributesFile=${gitNullDevice()}`, "add", "--", ...files];
    // One add for every doc. On any failure the per-file adds run exactly as before;
    // each add is idempotent, so whatever the failed combined add staged ends the same.
    if (alsoStage.length > 1 ? !run(addArgs(alsoStage)) : alsoStage.length === 1) {
      for (const file of alsoStage) run(addArgs([file]));
    }
    // Only sync+push when a memory commit was actually created — never run pull/push against the
    // enclosing repo on an empty stage. Two-way sync: MERGE the remote BEFORE pushing so a push
    // can't be rejected non-fast-forward; the .hunch merge driver resolves same-record conflicts
    // by id. On conflict/offline, mergeRemote aborts to a clean tree and we skip the push.
    let committed = false;
    // `git commit` without pathspecs commits the ENTIRE index. Even after the
    // staged-set check, another process (or a pre-staged JSON file) could enter
    // the index before commit. `--only` makes the mutation boundary mechanical:
    // commit this Hunch tree plus the caller-vetted grounding files, and leave
    // every unrelated staged byte untouched.
    // Commit an exact path allowlist. A hook or concurrent index writer cannot
    // smuggle local.json (or any other path) into a broad `--only -- .` commit.
    // Hooks are disabled for this machine-generated commit; user hooks are an
    // untrusted mutation seam and are unnecessary for JSON memory artifacts.
    const hooksDir = disabledHooksDir(hunchDir, probe());
    if (!hooksDir) return null;
    const commitPaths = [...memoryPaths, ...alsoStage];
    // Only the public store links to code; the overlays are out of scope (hunch-private#62).
    const trailers = opts.push === false ? codeLinkTrailers(hunchDir, env, probe()) : "";
    if (opts.push === false && opts.identityOf) takeIdentityOf(hunchDir, opts.identityOf, env);
    applyMachineIdentity(hunchDir, env, sharedUserConfig(hunchDir, probe(), opts.facts));
    // One retry after healing a stranded index.lock (issue #53): a lock left by
    // a timeout-killed or crashed git otherwise fails EVERY later flush fast and
    // silently — captures keep reporting success while nothing commits.
    const parentSha = holdBack && heldBack.length ? headShaWithEnv(hunchDir, env) : "";
    let stateSha = "";
    for (let attempt = 0; attempt < 2 && !committed; attempt++) {
      const commitStartedAt = Date.now();
      try {
        execFileSync("git", [
          "-C", hunchDir,
          "-c", `core.hooksPath=${hooksDir}`,
          ...(opts.push === false ? [] : ["-c", `core.attributesFile=${gitNullDevice()}`]),
          // Byte-exact .hunch JSON needs autocrlf off, but `commit --only` re-adds every path under
          // the commit's config: with grounding docs in the commit the repo's EOL settings win
          // (hunch's own JSON is LF, which autocrlf never rewrites on add).
          ...(alsoStage.length > 0 ? [] : ["-c", "core.autocrlf=false"]),
          "-c", "commit.gpgsign=false",
          "-c", "gc.auto=0",
          "commit", "--no-gpg-sign", "--only", ...memoryCommitMessageArgs(message, trailers), "--", ...commitPaths,
        ], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
        committed = true;
        if (parentSha) stateSha = headShaWithEnv(hunchDir, env);
      } catch (error) {
        // Nothing staged / not a repo stays quiet, as before; only a healed
        // stranded lock earns the single retry.
        if (!clearStrandedIndexLock(hunchDir, env, commitStartedAt, error)) break;
      }
    }
    if (!committed) return null;
    if (holdBack && heldBack.length) {
      afterStateCommitForTests?.();
      // `commit --only` re-reads the listed paths' working-tree bytes, so a capture landing
      // after the decision can make HEAD name a held-back record: then commit it too.
      if (headNamesNone(hunchDir, env, heldIds)) holdBack.onResult(heldBack);
      else {
        // Nothing stays held now, so the grounding docs may count every record (as on the
        // no-hold path) and ride whichever commit lands the held files.
        let grounding: string[] = [];
        if (holdBack.groundingIfNoneHeld) {
          try { grounding = holdBack.groundingIfNoneHeld(); } catch { /* grounding is best effort */ }
        }
        // Only docs git already tracks can ride: an ignored or vanished doc would make the add
        // fail and take the held records down with it. Docs never block the held carry.
        grounding = grounding.filter((file) => run(["ls-files", "--error-unmatch", "--", file]));
        const carry = [...heldBack, ...grounding];
        if (foldIntoCommit(hunchDir, env, hooksDir, parentSha, stateSha, carry, message, trailers, grounding.length > 0)) holdBack.onResult([]);
        else {
          // The fold could not run (HEAD moved past our commit, it was already on a remote, or a
          // git step failed): carry them in a follow-up commit, the pre-fold behavior. If the
          // docs make that fail too, the held records still go alone.
          const followUp = (paths: string[]): boolean => {
            let added = true;
            for (let index = 0; index < paths.length && added; index += 128) added = run(addArgs(paths.slice(index, index + 128)));
            if (!added) return false;
            try {
              execFileSync("git", [
                "-C", hunchDir,
                "-c", `core.hooksPath=${hooksDir}`,
                ...(grounding.length > 0 ? [] : ["-c", "core.autocrlf=false"]),
                "-c", "commit.gpgsign=false",
                "-c", "gc.auto=0",
                "commit", "--no-gpg-sign", "--only",
                ...memoryCommitMessageArgs(`${message}\n\n(carries held records the commit above references)`, trailers),
                "--", ...paths,
              ], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
              return true;
            } catch { return false; }
          };
          // A doc staged outside .hunch that did not land would make every later flush skip
          // (stagedMemoryPaths refuses foreign staged paths): unstage the docs whenever they
          // are not committed. Their generated worktree dirt heals on the next refresh.
          const unstageDocs = (): void => {
            for (let index = 0; index < grounding.length; index += 128) run(["reset", "-q", "--", ...grounding.slice(index, index + 128)]);
          };
          let carried = followUp(carry);
          if (!carried && grounding.length > 0) {
            unstageDocs();
            carried = followUp(heldBack);
            unstageDocs();
          }
          if (!carried) console.error(`hunch: held records the state commit in "${hunchDir}" references could not be committed with it; the next flush sweeps them`);
          holdBack.onResult([]);
        }
      }
    }
    if (opts.observe) {
      const commitSha = headShaWithEnv(hunchDir, env);
      if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commitSha)) observeGit(opts.observe, { kind: "committed", commitSha });
    }
    if (opts.push !== false) {
      // The overlay remote is mutable process state. Re-prove the publication
      // boundary after the local commit and BEFORE pull: hooks or another
      // process may have re-pointed it since the pre-staging check.
      if (unsafeOverlayPublication(hunchDir, opts.protectedRepoRoot)) {
        console.error(`hunch: private memory was committed locally, but the overlay publication boundary changed before sync. Nothing was pulled or pushed.`);
        return "committed";
      }
      if (!contractReady(opts.remote)
        || mergeRemote(hunchDir, env, CAPTURE_REMOTE_TIMEOUT_MS, opts.remote) === "failed") return "committed";
      // Push tracked (not via run): a no-upstream/offline/rejected push must report
      // "committed", not overclaim "pushed" — the next flush's merge+push retries.
      // pushAgainWhenBeaten performs the publication and remote-contract
      // proof immediately before its push seam. Repeating the same expensive proof
      // twice here adds no intervening mutation boundary and materially slows large
      // graph refreshes on process-spawn-sensitive platforms such as Windows.
      if (pushAgainWhenBeaten(hunchDir, env, opts.protectedRepoRoot, CAPTURE_REMOTE_TIMEOUT_MS, opts.remote, opts.observe)) return "pushed";
    }
    return "committed";
  } finally {
    try { removeLockDir(lock); } catch { /* released best-effort */ }
  }
}

/** The held files a public commit may leave out: staged as NEW vs HEAD, bytes still matching
 *  the held hash, ids readable, and no other staged memory file naming any of their ids. Empty
 *  (commit everything, as base) on an unborn HEAD, a failed git read, a staged manifest.json,
 *  or any reference. Never throws. */
/** Past this many held record ids a state write commits everything (base) instead. */
const MAX_HELD_BACK_IDS = 1000;

function holdBackCandidates(hunchDir: string, env: NodeJS.ProcessEnv, memoryPaths: string[], entries: Record<string, string>, preStaged: Set<string>): { paths: string[]; ids: string[] } {
  const none = { paths: [] as string[], ids: [] as string[] };
  try {
    if (memoryPaths.includes("manifest.json")) return none;
    const out = execFileSync("git", ["-C", hunchDir, "-c", "gc.auto=0", "-c", "core.quotePath=false",
      "diff", "--cached", "--name-status", "--no-renames", "--relative", "HEAD", "--", "."],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs() });
    const added = new Set(out.split("\n").map((line) => line.split("\t")).filter((parts) => parts[0]?.trim() === "A")
      .map((parts) => (parts[parts.length - 1] ?? "").trim().replace(/\\/g, "/")));
    const staged = new Set(memoryPaths);
    const candidates: string[] = [];
    const ids: string[] = [];
    for (const [raw, hash] of Object.entries(entries)) {
      const path = raw.replace(/\\/g, "/");
      if (!staged.has(path) || !added.has(path) || preStaged.has(path) || candidates.includes(path)) continue;
      let current: string;
      try { current = createHash("sha256").update(readFileSync(join(hunchDir, path))).digest("hex"); } catch { continue; }
      if (current !== hash) continue;
      const recordIds = heldRecordIds(hunchDir, path);
      if (recordIds === null) continue;
      candidates.push(path);
      ids.push(...recordIds);
    }
    // Thousands of held ids would make the post-commit grep backstop slow under the lock: doubt.
    if (candidates.length === 0 || ids.length > MAX_HELD_BACK_IDS) return none;
    const held = new Set(candidates);
    for (const path of memoryPaths) {
      if (held.has(path)) continue;
      const text = readFileSync(join(hunchDir, path), "utf8");
      if (ids.some((id) => text.includes(id))) return none;
    }
    // HEAD may already name a held record (a hand partial commit): leaving it out would keep
    // HEAD dangling, so commit everything — one commit with grounding, as base.
    if (!headNamesNone(hunchDir, env, ids)) return none;
    return { paths: candidates, ids };
  } catch { return none; }
}

/** A held file's record ids: its file name, or for an index.json the string ids of its array
 *  entries; null when an index file cannot be parsed. */
function heldRecordIds(hunchDir: string, path: string): string[] | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (name !== "index.json") return [name.replace(/\.json$/, "")];
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(hunchDir, path), "utf8"));
    if (!Array.isArray(parsed)) return null;
    return parsed.map((entry) => (entry as { id?: unknown } | null)?.id).filter((id): id is string => typeof id === "string" && id !== "");
  } catch { return null; }
}

/** Fold `paths` (the held-back files and the refreshed grounding docs) into the state
 *  commit this process just made (`ours`), so HEAD never names a record it lacks and never
 *  carries stale counts. The commit is rebuilt from a private index and swapped in with a
 *  compare-and-swap `update-ref`: it applies only while HEAD is still exactly `ours`, a
 *  one-parent commit on `parentSha` that no remote-tracking ref contains. The user's index is
 *  pointed at the folded bytes for exactly `paths` BEFORE the swap, so a kill or a refused
 *  swap leaves staged additions (what the follow-up commits), never a staged deletion.
 *  Hooks are disabled for every call, as for the state commit. Returns false when any step
 *  fails or HEAD moved; the caller then carries the paths in a follow-up commit. Never throws. */
function foldIntoCommit(hunchDir: string, env: NodeJS.ProcessEnv, hooksDir: string, parentSha: string, ours: string, paths: string[], message: string, trailers: string, docs = false): boolean {
  const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
  if (!sha.test(parentSha) || !sha.test(ours)) return false;
  const g = (args: string[], gitEnv: NodeJS.ProcessEnv): string => execFileSync("git", ["-C", hunchDir, "-c", `core.hooksPath=${hooksDir}`, ...(docs ? [] : ["-c", "core.autocrlf=false"]), "-c", "commit.gpgsign=false", "-c", "gc.auto=0", ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: gitEnv, timeout: commitGitTimeoutMs(),
  }).trim();
  let scratch = "";
  try {
    if (g(["rev-parse", "HEAD"], env) !== ours) return false;
    const parents = g(["rev-list", "--parents", "-n", "1", ours], env).split(/\s+/);
    if (parents.length !== 2 || parents[1] !== parentSha) return false;
    // Never rewrite a commit another process already published (a concurrent push).
    if (g(["for-each-ref", "--contains", ours, "--format=%(refname)", "refs/remotes"], env) !== "") return false;
    scratch = mkdtempSync(join(tmpdir(), "hunch-fold-"));
    const indexEnv = { ...env, GIT_INDEX_FILE: join(scratch, "index") };
    g(["read-tree", ours], indexEnv);
    for (let index = 0; index < paths.length; index += 128) g(["add", "--", ...paths.slice(index, index + 128)], indexEnv);
    const tree = g(["write-tree"], indexEnv);
    const folded = g(["commit-tree", "--no-gpg-sign", tree, "-p", parentSha, ...memoryCommitMessageArgs(message, trailers)], env);
    // Index first: exactly `paths`, at the folded commit's bytes; every other entry untouched.
    for (let index = 0; index < paths.length; index += 128) g(["reset", "-q", folded, "--", ...paths.slice(index, index + 128)], env);
    // Compare-and-swap: refuses unless HEAD still resolves to `ours`.
    g(["update-ref", "-m", "hunch: fold held records into the state commit", "HEAD", folded, ours], env);
    return true;
  } catch {
    return false;
  } finally {
    if (scratch) try { rmSync(scratch, { recursive: true, force: true }); } catch { /* temp cleanup is best effort */ }
  }
}

/** True only when git proves no HEAD file under hunchDir, and no markdown file anywhere in the
 *  repository (grounding docs such as CLAUDE.md, doc anchors), contains any of `ids` (grep exit 1).
 *  A match, a grep error, or a failed spawn is false. */
function headNamesNone(hunchDir: string, env: NodeJS.ProcessEnv, ids: string[]): boolean {
  if (ids.length === 0) return true;
  // Chunked so a huge index.json cannot overflow the argv limit; any match or error is false.
  for (let index = 0; index < ids.length; index += 200) {
    try {
      execFileSync("git", ["-C", hunchDir, "-c", "gc.auto=0", "grep", "-l", "-F", "--no-color", ...ids.slice(index, index + 200).flatMap((id) => ["-e", id]), "HEAD", "--", ".", ":(top,glob)**/*.md"],
        { stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs() });
      return false;
    } catch (error) {
      if ((error as { status?: number | null }).status !== 1) return false;
    }
  }
  return true;
}

/** True when `rel` is tracked with no staged or unstaged changes (untracked counts as
 *  dirty, so a doc the user never committed is never swept into a memory commit). */
export function isGitCleanPath(root: string, rel: string): boolean {
  try {
    return execFileSync("git", ["-C", root, "status", "--porcelain", "--", rel], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
    }).trim() === "";
  } catch {
    return false;
  }
}

/** isGitCleanPath for several paths in one `git status`: the subset of `rels` that is
 *  tracked and unchanged. Porcelain paths are toplevel-relative, so an entry marks dirty
 *  every requested path it ends with (two requested paths sharing a suffix may both be
 *  marked: dirty is the safe answer). */
export function gitCleanPaths(root: string, rels: readonly string[]): Set<string> {
  const clean = new Set<string>();
  if (!rels.length) return clean;
  let out: string;
  try {
    out = execFileSync("git", ["-C", root, "status", "--porcelain", "-z", "--", ...rels], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return clean;
  }
  const fold = process.platform === "win32" || process.platform === "darwin" ? (s: string) => s.toLowerCase() : (s: string) => s;
  const dirty: string[] = [];
  const fields = out.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i]!;
    if (entry.length < 4) continue;
    dirty.push(fold(entry.slice(3)));
    // A rename or copy is followed by its source path.
    if (/[RC]/.test(entry.slice(0, 2))) dirty.push(fold(fields[++i] ?? ""));
  }
  for (const rel of rels) {
    const r = fold(rel.replace(/\\/g, "/"));
    if (!dirty.some((p) => p === r || p.endsWith(`/${r}`))) clean.add(rel);
  }
  return clean;
}

/** The committed (HEAD) content of a tracked file, or null when the path is
 *  untracked/absent at HEAD or git is unavailable. Used to decide whether a
 *  dirty grounding doc differs from HEAD ONLY inside its generated section
 *  (the stranded-grounding heal, fnd_b269d5c422). */
export function headFileContent(root: string, rel: string): string | null {
  try {
    return execFileSync("git", ["-C", root, "show", `HEAD:${rel.replace(/\\/g, "/")}`], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

/** Is the staged set a clean, MEMORY-ONLY change — JSON record adds/updates and,
 *  only after a separate standalone-overlay proof, JSON record deletions?
 *  The overlay store is entirely JSON (decisions/, bugs/, …, manifest.json).
 *  Renames, copies, type changes, local.json, non-.json paths and anything outside
 *  hunchDir always fail closed. Public stores never admit deletion here. Empty
 *  stage ⇒ [] (nothing to commit); invalid stage ⇒ null. The transient mkdir lock is ignored.
 *
 *  Returns the derived artifacts it skipped alongside the memory paths. The caller MUST
 *  unstage those: the commit is `--only` over the memory paths, so anything skipped but
 *  left staged sits in the index forever. (The old code never had to care — it returned
 *  null on any non-JSON path, and the caller's blanket `reset -- .` swept the index
 *  clean as a side effect of aborting.) */
interface StagedMemory { memory: string[]; derived: string[] }
function stagedMemoryPaths(
  hunchDir: string,
  env: NodeJS.ProcessEnv,
  allowMemoryDeletions = false,
  probe?: MemoryRepoProbe | null,
): StagedMemory | null {
  let out = "";
  let prefix = "";
  if (probe) prefix = probe.prefix.trim().replace(/\\/g, "/");
  else {
    try { prefix = execFileSync("git", ["-C", hunchDir, "rev-parse", "--show-prefix"], { encoding: "utf8", env, timeout: commitGitTimeoutMs() }).trim().replace(/\\/g, "/"); }
    catch { return null; }
  }
  if (!prefix) return null; // a Hunch layout is a scoped subdirectory, never the whole repository
  // Snapshot ID churn is semantically one delete plus one add. Disable Git's
  // heuristic rename presentation so the exact paths remain independently
  // auditable against the contained-memory rules below.
  try { out = execFileSync("git", ["-C", hunchDir, "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status"], { encoding: "utf8", env, timeout: commitGitTimeoutMs() }); }
  catch { return null; }
  const lines = out.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { memory: [], derived: [] };
  const memoryPaths: string[] = [];
  const derivedPaths: string[] = [];
  for (const line of lines) {
    const parts = line.split("\t");
    const status = (parts[0] ?? "").trim();
    const path = (parts[parts.length - 1] ?? "").trim();
    if (path.includes(".hunch-commit.lock")) continue; // transient lock dir, never a record
    if (!/^[AMD]$/.test(status) || (status === "D" && !allowMemoryDeletions)) return null;
    const normalizedPath = path.replace(/\\/g, "/");
    if (!normalizedPath.startsWith(prefix)) return null; // never bless another staged JSON file
    const memoryRelativePath = normalizedPath.slice(prefix.length);
    if (!memoryRelativePath || memoryRelativePath === "local.json") return null; // machine-local overlay pointer; never publish it
    // Known CLONE-LOCAL/DERIVED artifacts are skipped, never treated as a topology
    // violation — mirroring committableOverlayJsonPaths below, which already carves
    // out exactly these. Without this, the strict hook's own catch-log
    // (.hunch/events.log, append-only with no rotation) made this function return
    // null forever from its first line onward: the public flush then unstaged
    // everything and aborted SILENTLY on every later capture, while the MCP tool
    // still reported success and records piled up untracked.
    if (isDerivedStoreArtifact(memoryRelativePath)) { derivedPaths.push(memoryRelativePath); continue; }
    if (!normalizedPath.endsWith(".json")) return null; // the store is entirely JSON records
    memoryPaths.push(memoryRelativePath);
  }
  return { memory: [...new Set(memoryPaths)], derived: [...new Set(derivedPaths)] };
}

/** Whether this record file holds something that is not JSON (cut short, conflict markers). Empty
 *  is a merge tombstone. The code graph is rebuilt, never restored, so it isn't read here. */
export function unreadableRecordFile(file: string): boolean {
  if (!file.endsWith(".json") || /[\\/](?:symbols|edges)[\\/][^\\/]+$/.test(file)) return false;
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch { return false; }
  if (!text.trim()) return false;
  try { JSON.parse(withoutBom(text)); return false; } catch { return true; }
}

/** Clone-local / DERIVED artifacts that legitimately sit inside a `.hunch` store but
 *  are never memory records: the SQLite index, temp files, and the strict hook's
 *  append-only catch-log. A store carrying one of these is a NORMAL store, not a
 *  topology violation — so both enumerators skip them rather than refusing the whole
 *  commit. Shared so the public and overlay paths can never disagree again. */
function isDerivedStoreArtifact(relativeName: string): boolean {
  return /^[^/]+\.sqlite[^/]*$/i.test(relativeName)
    || relativeName.split("/").some((segment) => segment.includes(".tmp"))
    || relativeName === "events.log"
    // `hunch serve` flushes INSIDE its cross-process write lock, so the lock file is always
    // staged alongside the record; treating it as a violation made every served write skip
    // the commit quietly and report durability "local" forever (1.26.0/1.26.1).
    || relativeName === "write.lock"
    // Clone-local scratch that must never ride a public flush or an overlay force-add into shared memory.
    || relativeName === "pending-commit-repairs.json"
    || relativeName === "dropped-commit-repairs.json"
    || relativeName === "pending-doc-rules.json"
    || relativeName === "publication.local.json";
}

/** Case-folded, NFC-normalized match key. On a case-insensitive checkout the
 *  index spelling of a tracked path can differ from the on-disk spelling the
 *  allowlist holds, and macOS core.precomposeUnicode can emit NFC while readdir
 *  returns NFD. Folding only ever widens the match, which is the safe direction. */
function foldOverlayPath(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

/** Test seam: force the changed-path probe to fail so the full-allowlist fallback runs. */
export const overlayFlushTestHooks = { failStatus: false };

/** The subset of `allowlist` (paths relative to hunchDir) that git reports as
 *  changed: modified, staged, untracked, or ignored (overlay JSON can be hidden
 *  by .gitignore / info/exclude and is force-added). Returns null on ANY doubt
 *  so the caller falls back to adding the full allowlist. Porcelain paths are
 *  relative to the repo top-level, so the hunchDir prefix is stripped first. */
function changedOverlayPaths(hunchDir: string, env: NodeJS.ProcessEnv, allowlist: string[]): string[] | null {
  try {
    if (overlayFlushTestHooks.failStatus) return null;
    // No optional locks and one shared bound across both calls: a killed status
    // must not strand index.lock or eat the flush's time budget (it runs inside
    // the commit lock); on timeout we fall back.
    const deadline = Date.now() + Math.min(commitGitTimeoutMs(), OVERLAY_PROBE_BUDGET_MS);
    const opts = { encoding: "utf8" as const, stdio: ["ignore", "pipe", "ignore"] as ("ignore" | "pipe")[], env: { ...env, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 256 * 1024 * 1024 };
    const prefix = execFileSync("git", ["-C", hunchDir, "rev-parse", "--show-prefix"], { ...opts, timeout: deadline - Date.now() }).replace(/[\r\n]+$/, "");
    if (prefix && !prefix.endsWith("/")) return null;
    const remaining = deadline - Date.now();
    if (remaining < 1_000) return null;
    // stderr is captured, not discarded: git can exit 0 with a partial listing and only
    // a warning (e.g. Windows "could not open directory ...: Filename too long"), and an
    // incomplete listing must not narrow the add.
    const status = spawnSync("git", [
      "-C", hunchDir, "-c", "gc.auto=0",
      "-c", `core.attributesFile=${gitNullDevice()}`, "-c", "core.autocrlf=false",
      "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
      "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching", "--no-renames", "--", ".",
    ], { ...opts, timeout: remaining, stdio: ["ignore", "pipe", "pipe"] });
    // Other fallbacks are correctness-safe and stay silent (a persistent git warning
    // would otherwise log on every flush); a timeout is a slow flush, so say so.
    if ((status.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") {
      console.error(`hunch: overlay change probe in "${hunchDir}" timed out; adding the full allowlist`);
    }
    if (status.error || status.status !== 0 || status.signal || status.stderr.length > 0) return null;
    const out = status.stdout;
    const files = new Set<string>();
    const dirs: string[] = [];
    const fields = out.split("\0");
    if (fields[fields.length - 1] === "") fields.pop();
    for (let i = 0; i < fields.length; i++) {
      const entry = fields[i]!;
      if (entry.length < 4 || entry[2] !== " ") return null;
      const x = entry[0]!, y = entry[1]!;
      // Defensive: a rename/copy carries a second path field; take both.
      const names = [entry.slice(3)];
      if (x === "R" || x === "C" || y === "R" || y === "C") {
        const extra = fields[++i];
        if (extra === undefined) return null;
        names.push(extra);
      }
      if (x === " " && y === " ") continue;
      for (const name of names) {
        // A non-prefix name (incl. an ancestor dir entry such as `!! .hunch/`
        // reported from above hunchDir) cannot be mapped: fall back.
        if (!name.startsWith(prefix)) return null;
        const rel = name.slice(prefix.length);
        // The whole hunchDir collapsed into one entry; "" would match nothing.
        if (rel === "") return null;
        const folded = foldOverlayPath(rel);
        if (folded.endsWith("/")) dirs.push(folded); else files.add(folded);
      }
    }
    return allowlist.filter((p) => {
      const folded = foldOverlayPath(p);
      return files.has(folded) || dirs.some((d) => folded.startsWith(d));
    });
  } catch {
    return null;
  }
}

/** Enumerate ordinary JSON files already contained under an overlay. Push-capable
 * stores force-add this exact allowlist so remote .gitignore, info/exclude, or an
 * ambient excludesFile cannot silently stop the memory pump. Public push:false
 * stores intentionally keep ordinary Git ignore semantics after migration. */
function committableOverlayJsonPaths(hunchDir: string): string[] | null {
  try {
    const root = realpathSync(hunchDir);
    const paths: string[] = [];
    const walk = (dir: string, prefix = ""): boolean => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!prefix && entry.name === ".hunch-commit.lock") continue;
        const absolute = join(dir, entry.name);
        const relativeName = prefix ? `${prefix}/${entry.name}` : entry.name;
        const stat = lstatSync(absolute);
        if (stat.isSymbolicLink()) return false;
        if (stat.isDirectory()) {
          if (!walk(absolute, relativeName)) return false;
        } else if (!stat.isFile()) {
          return false;
        } else if (relativeName.endsWith(".json") && relativeName !== "local.json") {
          const fromRoot = relative(root, realpathSync(absolute));
          if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return false;
          paths.push(relativeName);
        } else if (relativeName === "local.json") {
          return false;
        } else if (isDerivedStoreArtifact(relativeName)) {
          // Known clone-local/derived artifacts are never staged. Everything
          // else is a topology violation: a shared graph repository cannot
          // quietly carry arbitrary source alongside its JSON memory.
          continue;
        } else {
          return false;
        }
      }
      return true;
    };
    return walk(root) ? paths.sort() : null;
  } catch {
    return null;
  }
}

/** True only when the checked-out Hunch tree has no staged, unstaged, untracked,
 *  or conflicted memory bytes. Remote sync must never use autostash: applying a
 *  stash can feed a user's uncommitted record through the structured merge driver
 *  and replace it with a higher-confidence remote record. */
function hunchWorktreeClean(hunchDir: string, env: NodeJS.ProcessEnv): boolean {
  try {
    const changed = execFileSync("git", ["-C", hunchDir, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs(),
    }).split("\0").filter(Boolean);
    // One unreadable record is left out of every commit; it must not stop everyone else's from
    // coming and going. Git itself refuses a merge that would touch that file.
    return changed.every((line) => /^(?: M|\?\?) /.test(line) && unreadableRecordFile(join(dirname(hunchDir), line.slice(3))));
  } catch (error) {
    notePullGitError(error);
    return false;
  }
}

function overlayGitTreeIsSafe(hunchDir: string, revision: string, env: NodeJS.ProcessEnv): boolean {
  if (!/^[0-9a-f]+$/i.test(revision)) return false;
  try {
    const listing = execFileSync("git", ["-C", hunchDir, "ls-tree", "--full-tree", "-r", "-t", "-z", revision], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs(),
      maxBuffer: 64 * 1024 * 1024,
    });
    return hunchTreeAttributesAreSafe(listing, (oid) => {
      try {
        return execFileSync("git", ["-C", hunchDir, "cat-file", "blob", oid], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          env,
          timeout: pullLocalGitTimeoutMs(),
          maxBuffer: 4 * 1024 * 1024,
        });
      } catch (error) {
        notePullGitError(error);
        return null;
      }
    });
  } catch (error) {
    notePullGitError(error);
    return false;
  }
}

const MAX_ATTRIBUTES_BYTES = 4 * 1024 * 1024;

function boundedAttributesFileIsSafe(file: string, expectedCanonicalPath: string): boolean {
  try {
    const stat = lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || stat.size > MAX_ATTRIBUTES_BYTES) return false;
    if (!sameFilesystemEntry(file, expectedCanonicalPath)) return false;
    return hunchAttributesAreSafe(readFileSync(file, "utf8"));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

function absoluteGitMetadataDir(cwd: string, env: NodeJS.ProcessEnv): string | null {
  try {
    const raw = execFileSync("git", ["-C", cwd, "rev-parse", "--absolute-git-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 2_000,
    }).trim();
    return canonicalGitMetadataDir(raw);
  } catch {
    return null;
  }
}

/** The real path of a printed `--absolute-git-dir`, or null unless it is a plain directory. */
function canonicalGitMetadataDir(printed: string): string | null {
  try {
    const raw = printed.trim();
    if (!raw) return null;
    const canonical = realpathSync(raw);
    const stat = lstatSync(canonical);
    return !stat.isSymbolicLink() && stat.isDirectory() ? canonical : null;
  } catch {
    return null;
  }
}

function overlayGitMetadataDir(hunchDir: string, env: NodeJS.ProcessEnv): string | null {
  try {
    const overlayRoot = dirname(realpathSync(hunchDir));
    const expected = realpathSync(join(overlayRoot, ".git"));
    const actual = absoluteGitMetadataDir(hunchDir, env);
    return actual && sameFilesystemEntry(actual, expected) ? expected : null;
  } catch {
    return null;
  }
}

/** Attribute sources not stored in the fetched tree can still influence Git's
 * clean/smudge pipeline. Validate the live root and nested Hunch attributes and
 * the otherwise-unavoidable $GIT_DIR/info/attributes before any add/merge/reset.
 * Global and system sources are separately disabled on the command itself. */
function overlayAttributeSourcesAreSafe(
  hunchDir: string,
  env: NodeJS.ProcessEnv,
  /** Overlay root the caller ran safeOverlayTree on as the step just before.
   * The identical second walk is skipped only when hunchDir still resolves to
   * that same root. */
  treeProvenRoot?: string,
): boolean {
  try {
    const canonicalHunch = realpathSync(hunchDir);
    const overlayRoot = dirname(canonicalHunch);
    if (canonicalHunch !== join(overlayRoot, ".hunch") || (treeProvenRoot !== overlayRoot && !safeOverlayTree(overlayRoot))) return false;
    const gitDir = overlayGitMetadataDir(hunchDir, env);
    if (!gitDir) return false;
    if (!boundedAttributesFileIsSafe(join(overlayRoot, ".gitattributes"), join(overlayRoot, ".gitattributes"))
      || !boundedAttributesFileIsSafe(join(gitDir, "info", "attributes"), join(gitDir, "info", "attributes"))) {
      return false;
    }
    const walk = (dir: string): boolean => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (dir === canonicalHunch && entry.name === ".hunch-commit.lock") continue;
        const path = join(dir, entry.name);
        const stat = lstatSync(path);
        if (stat.isSymbolicLink()) return false;
        if (stat.isDirectory()) {
          if (!walk(path)) return false;
        } else if (!stat.isFile()) {
          return false;
        } else if (entry.name === ".gitattributes"
          && !boundedAttributesFileIsSafe(path, path)) {
          return false;
        }
      }
      return true;
    };
    return walk(canonicalHunch);
  } catch {
    return false;
  }
}

const TEAM_FETCH_REF = "refs/hunch/team-sync";

function contractReady(contract?: HunchRemoteContract): boolean {
  if (!contract) return true;
  if (!contract.fetchUrl || !contract.pushUrl || !/^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(contract.ref)) {
    return false;
  }
  try { return contract.verify(); } catch { return false; }
}

/** Team network operations deliberately ignore process-level Git command/config
 * injection. Repository-local route overrides are rejected by the contract
 * verifier; these variables are the remaining ambient way to replace SSH or add
 * arbitrary `-c` entries between validation and use. */
function boundedTeamEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bounded = foreignRepoEnv(env);
  for (const key of Object.keys(bounded)) {
    if (key === "GIT_SSH" || key === "GIT_SSH_COMMAND" || key === "GIT_CONFIG_PARAMETERS"
      || key === "GIT_CONFIG_COUNT" || /^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(key)) {
      delete bounded[key];
    }
  }
  bounded.GIT_CONFIG_NOSYSTEM = "1";
  bounded.GIT_ATTR_NOSYSTEM = "1";
  bounded.GIT_ALLOW_PROTOCOL = "https:ssh:git:file";
  bounded.GIT_TERMINAL_PROMPT = "0";
  return bounded;
}

function disabledHooksDir(hunchDir: string, probe?: MemoryRepoProbe | null): string | null {
  try {
    const gitDir = probe ? canonicalGitMetadataDir(probe.gitDir) : absoluteGitMetadataDir(hunchDir, foreignRepoEnv(process.env));
    if (!gitDir) return null;
    const hooksDir = join(gitDir, "hunch-disabled-hooks");
    mkdirSync(hooksDir, { recursive: true });
    const stat = lstatSync(hooksDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()
      || relative(gitDir, realpathSync(hooksDir)) !== "hunch-disabled-hooks"
      || readdirSync(hooksDir).length !== 0) return null;
    return hooksDir;
  } catch {
    return null;
  }
}

/** List every branch on the exact contract URL. A team graph has either zero
 * branches while bootstrapping or exactly its one canonical branch. */
function contractRemoteHeads(
  hunchDir: string,
  contract: HunchRemoteContract,
  direction: "fetch" | "push",
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Array<{ oid: string; ref: string }> | null {
  if (!contractReady(contract)) return null;
  const url = direction === "fetch" ? contract.fetchUrl : contract.pushUrl;
  const hooksDir = disabledHooksDir(hunchDir);
  if (!hooksDir) return null;
  try {
    // Network git runs under boundedExecFileSync: execFileSync's timeout kills only
    // the root, orphaning git-remote-https.exe on Windows (issue #498).
    const out = boundedExecFileSync("git", [
      "-C", hunchDir,
      "-c", `core.hooksPath=${hooksDir}`,
      "ls-remote", "--refs", "--heads", "--upload-pack=git-upload-pack", url,
    ], { env: boundedTeamEnv(env), timeout: timeoutMs });
    if (!contractReady(contract)) return null;
    const heads: Array<{ oid: string; ref: string }> = [];
    for (const line of out.split(/\r?\n/).filter(Boolean)) {
      const match = line.match(/^([0-9a-f]{40,64})\t(refs\/heads\/.+)$/i);
      if (!match) return null;
      heads.push({ oid: match[1]!, ref: match[2]! });
    }
    return heads;
  } catch (error) {
    notePullGitError(error);
    return null;
  }
}

function fetchContractRef(
  hunchDir: string,
  contract: HunchRemoteContract,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): string {
  if (!contractReady(contract)) return "";
  const hooksDir = disabledHooksDir(hunchDir);
  if (!hooksDir) return "";
  try {
    boundedExecFileSync("git", [
      "-C", hunchDir,
      "-c", `core.hooksPath=${hooksDir}`,
      "fetch", "--no-tags", "--no-write-fetch-head", "--upload-pack=git-upload-pack",
      contract.fetchUrl, `+${contract.ref}:${TEAM_FETCH_REF}`,
    ], { stdout: "ignore", env: boundedTeamEnv(env), timeout: timeoutMs });
    if (!contractReady(contract)) return "";
    const oid = execFileSync("git", ["-C", hunchDir, "rev-parse", "--verify", TEAM_FETCH_REF], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: pullLocalGitTimeoutMs(),
    }).trim();
    return /^[0-9a-f]{40,64}$/i.test(oid) ? oid : "";
  } catch (error) {
    notePullGitError(error);
    return "";
  }
}

function setContractUpstream(hunchDir: string, contract: HunchRemoteContract, env: NodeJS.ProcessEnv): boolean {
  try {
    const branch = execFileSync("git", ["-C", hunchDir, "symbolic-ref", "--quiet", "--short", "HEAD"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: pullLocalGitTimeoutMs(),
    }).trim();
    if (!branch) return false;
    const remoteBranch = contract.ref.slice("refs/heads/".length);
    let oid = gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env);
    if (!oid) oid = headShaWithEnv(hunchDir, env);
    if (!oid || !remoteBranch) return false;
    execFileSync("git", ["-C", hunchDir, "update-ref", `refs/remotes/origin/${remoteBranch}`, oid], {
      stdio: "ignore", env, timeout: pullLocalGitTimeoutMs(),
    });
    execFileSync("git", ["-C", hunchDir, "config", `branch.${branch}.remote`, "origin"], { stdio: "ignore", env, timeout: pullLocalGitTimeoutMs() });
    execFileSync("git", ["-C", hunchDir, "config", `branch.${branch}.merge`, contract.ref], { stdio: "ignore", env, timeout: pullLocalGitTimeoutMs() });
    return contractReady(contract);
  } catch (error) {
    notePullGitError(error);
    return false;
  }
}

/** A fresh clone of an empty remote has no HEAD, but auto-wiring creates the
 * default manifest before another teammate may publish first. That one generated
 * file is safe to replace with the now-canonical remote tree; any actual record or
 * other dirty path makes bootstrap fail closed. */
function unbornBootstrapFingerprint(hunchDir: string, env: NodeJS.ProcessEnv): string | null {
  try {
    const status = execFileSync("git", ["-C", hunchDir, "status", "--porcelain=v1", "--untracked-files=all", "--", "."], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: pullLocalGitTimeoutMs(),
    }).trim();
    const lines = status ? status.split(/\r?\n/) : [];
    if (lines.some((line) => !/^\?\? (?:\.hunch\/)?manifest\.json$/.test(line.trim()))) return null;
    let manifest = "";
    try {
      manifest = readFileSync(join(hunchDir, "manifest.json"), "utf8");
      const value = JSON.parse(manifest) as unknown;
      if (!value || Array.isArray(value) || typeof value !== "object"
        || Object.keys(value as Record<string, unknown>).some((key) => key !== "schema_version")
        || typeof (value as { schema_version?: unknown }).schema_version !== "number") return null;
    } catch {
      if (lines.length) return null;
    }
    return createHash("sha256").update(status).update("\0").update(manifest).digest("hex");
  } catch (error) {
    notePullGitError(error);
    return null;
  }
}

function adoptContractHead(
  hunchDir: string,
  fetchedHead: string,
  contract: HunchRemoteContract,
  env: NodeJS.ProcessEnv,
  fingerprint: string,
): boolean {
  if (unbornBootstrapFingerprint(hunchDir, env) !== fingerprint || !contractReady(contract)) return false;
  const hooksDir = disabledHooksDir(hunchDir);
  if (!hooksDir) return false;
  const manifest = join(hunchDir, "manifest.json");
  const backup = join(hunchDir, ".hunch-commit.lock", "bootstrap-manifest.json");
  let moved = false;
  try {
    try { renameSync(manifest, backup); moved = true; } catch { /* absent default manifest */ }
    execFileSync("git", [
      "-C", hunchDir,
      "-c", `core.hooksPath=${hooksDir}`,
      "-c", `core.attributesFile=${gitNullDevice()}`,
      "-c", "core.autocrlf=false",
      "reset", "--hard", fetchedHead,
    ], {
      stdio: ["ignore", "ignore", "pipe"], env, timeout: 5_000,
    });
    return overlayGitTreeIsSafe(hunchDir, headShaWithEnv(hunchDir, env), env)
      && overlayAttributeSourcesAreSafe(hunchDir, env);
  } catch (error) {
    notePullGitError(error);
    if (moved) {
      try { renameSync(backup, manifest); } catch { /* leave the durable backup under the lock */ }
    }
    return false;
  } finally {
    if (moved) try { rmSync(backup, { force: true }); } catch { /* lock cleanup is the final backstop */ }
  }
}

/** Fetch and merge the overlay's remote while preserving the live checkout boundary.
 *  Fetch changes only unserved refs/objects. Before an exact fetched OID can reach the
 *  worktree, its complete Git tree is validated as ordinary contained entries with the
 *  canonical Hunch topology. The current checkout is also clean + safe before fetch and
 *  rechecked immediately before mutation. Hooks are disabled for the machine sync. */
type RemoteMergeStatus = "merged" | "unconfigured" | "failed";

/** Out-parameter for mergeRemote's failure detail (issue #482). */
interface RemoteMergeDiagnostics { detail?: HunchPullFailureDetail }

/** Whether this clone's memory was ever on the team's history (merged from it, or pushed to
 *  it). Two people who save the first records of a new memory repository at once each start a
 *  history of their own; the one whose push loses may join the other's once. A clone that did
 *  share history and now meets a different one is a replaced remote: that stays refused. */
const joinedTeamFile = (overlayRoot: string): string => join(overlayRoot, ".git", "hunch-joined-team");
function noteJoinedTeam(hunchDir: string): void {
  try { writeFileSync(joinedTeamFile(dirname(realpathSync(hunchDir))), "", { flag: "wx" }); } catch { /* already noted */ }
}
/** `merge-base` exits 1, and only 1, when the two share no commit. */
function unrelatedHistories(hunchDir: string, a: string, b: string, env: NodeJS.ProcessEnv): boolean {
  try { execFileSync("git", ["-C", hunchDir, "merge-base", a, b], { stdio: "ignore", env, timeout: pullLocalGitTimeoutMs() }); return false; }
  catch (error) { return (error as { status?: number }).status === 1; }
}
function mayJoinFirstWriter(hunchDir: string, overlayRoot: string, localHead: string, seen: string, fetched: string, env: NodeJS.ProcessEnv): boolean {
  try { if (!statSync(join(overlayRoot, ".git")).isDirectory() || existsSync(joinedTeamFile(overlayRoot))) return false; } catch { return false; }
  const unrelated = (sha: string): boolean => unrelatedHistories(hunchDir, localHead, sha, env);
  return unrelated(fetched) && (!seen || seen === fetched || unrelated(seen));
}

/** A remote whose history was replaced is refused, and that must not be silent. `remote`: its new
 *  tip; `base`: the last commit it had in common with this clone, "" when unknown. Everything after
 *  `base` is still waiting to be sent. Kept inside the clone's .git until a merge works again. */
export interface ReplacedHistory { remote: string; base: string; /** The two still have older commits in common. */ related?: boolean }
const replacedFile = (overlayRoot: string): string => join(overlayRoot, ".git", "hunch-history-replaced");
export function replacedHistory(hunchDir: string): ReplacedHistory | null {
  try {
    const note = JSON.parse(readFileSync(replacedFile(dirname(hunchDir)), "utf8")) as ReplacedHistory;
    const sha = (v: unknown): boolean => typeof v === "string" && /^[0-9a-f]{40,64}$/.test(v);
    return sha(note.remote) ? { remote: note.remote, base: sha(note.base) ? note.base : "", related: note.related === true } : null;
  } catch { return null; }
}
/** The last commit here that the team's repository is known to have had: the one furthest along
 *  leaves the fewest commits to send again. "" when unknown. */
function lastSharedCommit(hunchDir: string, localHead: string, seen: string, env: NodeJS.ProcessEnv): string {
  const git = (...args: string[]): string => gitSafeWithEnv(args, hunchDir, env);
  let pushed = "";
  try { pushed = readFileSync(join(dirname(realpathSync(hunchDir)), ".git", PUSHED_NOTE), "utf8").trim(); } catch { /* never pushed */ }
  const branch = git("symbolic-ref", "--short", "HEAD");
  const shared = [...new Set([replacedHistory(hunchDir)?.base, seen, pushed, branch && git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`)])]
    .filter((sha): sha is string => !!sha).map((sha) => git("merge-base", localHead, sha)).filter(Boolean)
    .map((sha) => ({ sha, waiting: Number(git("rev-list", "--count", `${sha}..${localHead}`)) }))
    .sort((a, b) => a.waiting - b.waiting);
  return shared[0]?.sha ?? "";
}
function noteReplacedHistory(hunchDir: string, fetched: string, base: string, related: boolean): void {
  try { writeFileAtomic(replacedFile(dirname(realpathSync(hunchDir))), JSON.stringify({ remote: fetched, base, related })); } catch { /* the merge step still fails */ }
}
/** Commits this clone shared before, which the fetched history has not: a force-push took them out.
 *  Git would merge the two, and the next push would bring back what was removed. A repository that
 *  only went back to an older commit (a restored backup) is filled up again. */
function withoutSharedCommits(hunchDir: string, localHead: string, seen: string, fetched: string, env: NodeJS.ProcessEnv): string {
  if (localHead === fetched) return "";
  const meet = gitSafeWithEnv(["merge-base", localHead, fetched], hunchDir, env);
  if (!meet || meet === fetched || meet === localHead) return "";
  const base = lastSharedCommit(hunchDir, localHead, seen, env);
  return base && gitSafeWithEnv(["merge-base", base, fetched], hunchDir, env) !== base ? base : "";
}

function mergeRemote(
  hunchDir: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  contract?: HunchRemoteContract,
  allowUnrelatedHistories = false,
  diag?: RemoteMergeDiagnostics,
): RemoteMergeStatus {
  env = machineCommitEnv(hunchDir, env);
  env.GIT_ATTR_NOSYSTEM = "1";
  const failed = (step: string, error: unknown = lastPullGitError): "failed" => {
    if (diag) diag.detail = pullFailureDetail(step, error);
    return "failed";
  };
  // First failing step of an ordered conjunction; each check starts from a clean
  // error slot so the noted git error belongs to the step that failed.
  const firstFailure = (checks: Array<[string, () => boolean]>): string | null => {
    for (const [step, ok] of checks) {
      lastPullGitError = undefined;
      if (!ok()) return step;
    }
    return null;
  };
  let overlayRoot = "";
  try { overlayRoot = dirname(realpathSync(hunchDir)); } catch (error) { return failed("resolve-overlay", error); }
  let bad = firstFailure([
    ["overlay-repo-root", () => isGitRepoRoot(overlayRoot)],
    ["overlay-tree-safe", () => safeOverlayTree(overlayRoot)],
    ["overlay-attributes-safe", () => overlayAttributeSourcesAreSafe(hunchDir, env, overlayRoot)],
    ["remote-contract", () => contractReady(contract)],
  ]);
  if (bad) return failed(bad);
  lastPullGitError = undefined;
  const localHead = headShaWithEnv(hunchDir, env);
  const unbornFingerprint = localHead ? null : unbornBootstrapFingerprint(hunchDir, env);
  if (localHead ? !hunchWorktreeClean(hunchDir, env) : !unbornFingerprint) {
    return failed(localHead ? "worktree-clean" : "unborn-bootstrap");
  }
  const hooksDir = disabledHooksDir(hunchDir);
  if (!hooksDir) return failed("hooks-dir");
  const tryGit = (args: string[], timeout = timeoutMs): boolean => {
    const startedAt = Date.now();
    lastPullGitError = undefined;
    const argv = [
      "-C", hunchDir,
      "-c", `core.hooksPath=${hooksDir}`,
      "-c", `core.attributesFile=${gitNullDevice()}`,
      "-c", "core.autocrlf=false",
      "-c", "commit.gpgsign=false",
      ...args,
    ];
    try {
      // Only the network call pays for the tree-killing supervisor (#498); the
      // merge of an already-fetched sha and rev-parse/abort stay local.
      if (args[0] === "fetch") boundedExecFileSync("git", argv, { stdout: "ignore", env, timeout });
      else execFileSync("git", argv, { stdio: ["ignore", "ignore", "pipe"], env, timeout });
      return true;
    }
    catch (error) {
      notePullGitError(error);
      // Same stranding class as the commit path: a timeout-killed merge/fetch
      // leaves index.lock behind and wedges every later sync (issue #53).
      clearStrandedIndexLock(hunchDir, env, startedAt, error);
      return false;
    }
  };
  let fetchedHead = "", seen = "";
  if (contract) {
    lastPullGitError = undefined;
    const heads = contractRemoteHeads(hunchDir, contract, "fetch", env, timeoutMs);
    if (!heads) return failed("ls-remote");
    if (heads.length === 0) return "unconfigured";
    if (heads.length !== 1 || heads[0]!.ref !== contract.ref) return failed("remote-heads", null);
    lastPullGitError = undefined;
    seen = localHead ? gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env) : "";
    fetchedHead = fetchContractRef(hunchDir, contract, env, timeoutMs);
    if (!fetchedHead) return failed("fetch");
    if (localHead) allowUnrelatedHistories ||= mayJoinFirstWriter(hunchDir, overlayRoot, localHead, seen, fetchedHead, env);
  } else {
    if (!tryGit(["rev-parse", "--abbrev-ref", "@{upstream}"], pullLocalGitTimeoutMs())) return "unconfigured";
    seen = upstreamSha(hunchDir, env);
    if (!tryGit(["fetch", "--no-tags"])) return failed("fetch");
    lastPullGitError = undefined;
    fetchedHead = upstreamSha(hunchDir, env);
    if (!fetchedHead) return failed("upstream-sha");
  }
  bad = firstFailure([["fetched-tree-safe", () => overlayGitTreeIsSafe(hunchDir, fetchedHead, env)]]);
  if (bad) return failed(bad);
  // Another process need not honor Hunch's lock. Re-prove both the exact local
  // revision and the filesystem boundary after the network operation, before
  // Git is permitted to materialize the already-validated fetched tree.
  bad = firstFailure([
    ["local-head-unchanged", () => headShaWithEnv(hunchDir, env) === localHead],
    ["overlay-tree-safe-after-fetch", () => safeOverlayTree(overlayRoot)],
    ["overlay-attributes-safe-after-fetch", () => overlayAttributeSourcesAreSafe(hunchDir, env, overlayRoot)],
    [localHead ? "worktree-clean-after-fetch" : "unborn-bootstrap-after-fetch",
      () => (localHead ? hunchWorktreeClean(hunchDir, env) : unbornBootstrapFingerprint(hunchDir, env) === unbornFingerprint)],
    ["local-tree-safe", () => !localHead || overlayGitTreeIsSafe(hunchDir, localHead, env)],
    ["remote-contract-after-fetch", () => contractReady(contract)],
  ]);
  if (bad) return failed(bad);
  // Canonicalize local branch/upstream metadata before the worktree mutation.
  // If this fails, the exact fetched tree has not been materialized yet.
  lastPullGitError = undefined;
  if (contract && !setContractUpstream(hunchDir, contract, env)) return failed("set-upstream");
  if (!localHead && contract && unbornFingerprint) {
    lastPullGitError = undefined;
    return adoptContractHead(hunchDir, fetchedHead, contract, env, unbornFingerprint) ? "merged" : failed("adopt-remote-head");
  }
  const removed = localHead && !allowUnrelatedHistories ? withoutSharedCommits(hunchDir, localHead, seen, fetchedHead, env) : "";
  if (removed) {
    noteReplacedHistory(hunchDir, fetchedHead, removed, true);
    return failed("history-replaced", null);
  }
  if (tryGit(["merge", "--no-edit", ...(allowUnrelatedHistories ? ["--allow-unrelated-histories"] : []), fetchedHead])) {
    bad = firstFailure([
      ["overlay-tree-safe-after-merge", () => safeOverlayTree(overlayRoot)],
      ["overlay-attributes-safe-after-merge", () => overlayAttributeSourcesAreSafe(hunchDir, env, overlayRoot)],
      ["remote-contract-after-merge", () => contractReady(contract)],
      ["merged-tree-safe", () => overlayGitTreeIsSafe(hunchDir, headShaWithEnv(hunchDir, env), env)],
    ]);
    if (!bad && contract) noteJoinedTeam(hunchDir);
    if (!bad) rmSync(replacedFile(overlayRoot), { force: true });
    return bad ? failed(bad) : "merged";
  }
  const mergeError = lastPullGitError;
  if (localHead && unrelatedHistories(hunchDir, localHead, fetchedHead, env)) {
    noteReplacedHistory(hunchDir, fetchedHead, lastSharedCommit(hunchDir, localHead, seen, env), false);
    return failed("history-replaced", mergeError);
  }
  tryGit(["merge", "--abort"], pullLocalGitTimeoutMs()); // conflict/timeout → restore a clean tree
  return failed("merge", mergeError);
}

function upstreamSha(hunchDir: string, env: NodeJS.ProcessEnv): string {
  try {
    return execFileSync("git", ["-C", hunchDir, "rev-parse", "@{upstream}"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs(),
    }).trim();
  } catch (error) {
    notePullGitError(error);
    return "";
  }
}

/** Keep observation output limits out of the primary Git process. A bounded
 * exec pipe can terminate an otherwise successful multi-ref push on overflow.
 * Spool privately for the duration of the command, read at most 1 MB afterward,
 * and discard oversized/unavailable output without changing its exit result. */
function runObservedPush(args: string[], env: NodeJS.ProcessEnv, timeoutMs: number, observe: boolean): string | null {
  if (!observe) { boundedExecFileSync("git", args, { stdout: "ignore", env, timeout: timeoutMs }); return null; }
  let directory: string | undefined, descriptor: number | undefined;
  try {
    directory = mkdtempSync(join(tmpdir(), "hunch-push-observation-"));
    descriptor = openSync(join(directory, "stdout"), "wx+", 0o600);
  } catch {
    if (directory) { try { rmSync(directory, { recursive: true, force: true }); } catch {} }
    boundedExecFileSync("git", args, { stdout: "ignore", env, timeout: timeoutMs });
    return null;
  }
  try {
    boundedExecFileSync("git", args, { stdout: descriptor, env, timeout: timeoutMs });
    try {
      const buffer = Buffer.alloc(1_000_001);
      const bytes = readSync(descriptor, buffer, 0, buffer.length, 0);
      return bytes <= 1_000_000 ? buffer.subarray(0, bytes).toString("utf8") : null;
    } catch { return null; }
  } finally {
    if (descriptor !== undefined) { try { closeSync(descriptor); } catch {} }
    try { rmSync(directory, { recursive: true, force: true }); } catch { /* no effect on the Git outcome */ }
  }
}

/** Porcelain identifies the destination Git actually used, preserving legacy
 * push refspecs. New/up-to-date refs lack an OID, so confirm that exact remote
 * ref with a bounded read. Never infer publication from a post-push local HEAD. */
function observePushResult(hunchDir: string, env: NodeJS.ProcessEnv, output: string, observer: GitMemoryObserver): void {
  let destination = "", count = 0;
  const deadline = Date.now() + 2_000;
  for (const line of output.split("\n")) {
    if (line.startsWith("To ")) { destination = line.slice(3); continue; }
    const status = /^([ *+=])\t[^\t]+:(refs\/[^\t]+)\t(.+)$/.exec(line);
    if (!status || ++count > 32) continue;
    const ref = status[2]!;
    if (/[\x00-\x20\x7f]/.test(ref)) continue;
    const range = /^(?:[a-f0-9]{40}|[a-f0-9]{64})\.{2,3}([a-f0-9]{40}|[a-f0-9]{64})(?: |$)/.exec(status[3]!);
    if (range) { observeGit(observer, { kind: "published", commitSha: range[1]!, ref, basis: "push-status" }); continue; }
    if (!destination || /[\x00-\x1f\x7f]/.test(destination) || Date.now() >= deadline) continue;
    try {
      const result = boundedExecFileSync("git", ["-C", hunchDir, "ls-remote", "--refs", "--exit-code", "--", destination, ref], {
        env, timeout: Math.max(1, deadline - Date.now()), maxBuffer: 16_384,
      }).trim();
      const rows = result.split("\n").filter(row => row.split("\t")[1] === ref);
      const commitSha = rows.length === 1 ? rows[0]!.split("\t")[0]! : "";
      if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commitSha)) observeGit(observer, { kind: "published", commitSha, ref, basis: "remote-ref-confirmed" });
    } catch { /* no exact publication proof; the original push outcome stands */ }
  }
}

function tryPush(hunchDir: string, env: NodeJS.ProcessEnv, timeoutMs: number, contract?: HunchRemoteContract, observe?: GitMemoryObserver): boolean {
  if (!contractReady(contract)) return false;
  const hooksDir = disabledHooksDir(hunchDir);
  if (!hooksDir) return false;
  try {
    if (contract && !setContractUpstream(hunchDir, contract, env)) return false;
    const observeArgs = observe ? ["-c", "core.abbrev=no"] : [];
    const porcelain = observe ? ["--porcelain"] : [];
    const args = contract
      ? ["-C", hunchDir, "-c", `core.hooksPath=${hooksDir}`, ...observeArgs, "push", ...porcelain, "--receive-pack=git-receive-pack", contract.pushUrl, `HEAD:${contract.ref}`]
      : ["-C", hunchDir, "-c", `core.hooksPath=${hooksDir}`, ...observeArgs, "push", ...porcelain];
    const output = runObservedPush(args, contract ? boundedTeamEnv(env) : env, timeoutMs, !!observe);
    if (!contractReady(contract)) return false;
    if (contract) noteJoinedTeam(hunchDir);
    if (observe && output !== null) observePushResult(hunchDir, contract ? boundedTeamEnv(env) : env, output, observe);
    return true;
  } catch {
    return false;
  }
}

/** Publish an unborn/untracked local branch to a genuinely empty shared remote
 *  and establish its upstream. This path is deliberately narrower than a generic
 *  `push -u`: it selects only an explicit configured push remote (or the sole
 *  remote), proves that remote has no refs, snapshots its identity across the
 *  network check, and uses a non-force push so a concurrent first writer wins
 *  safely instead of being overwritten. */
function establishEmptyRemoteUpstream(
  hunchDir: string,
  env: NodeJS.ProcessEnv,
  protectedRepoRoot: string,
  timeoutMs: number,
  contract?: HunchRemoteContract,
  observe?: GitMemoryObserver,
): boolean {
  if (unsafeOverlayPublication(hunchDir, protectedRepoRoot)
    || !hunchWorktreeClean(hunchDir, env)
    || !contractReady(contract)) return false;
  if (contract) {
    const heads = contractRemoteHeads(hunchDir, contract, "push", env, timeoutMs);
    if (!heads || heads.length !== 0 || !contractReady(contract)) return false;
    // Exact URL + exact canonical ref + non-force push. If another teammate wins
    // the first-writer race after the empty proof, Git rejects this safely and the
    // bounded retry path fetches/merges that winner.
    return tryPush(hunchDir, env, timeoutMs, contract, observe);
  }
  let branch = "";
  let remotes: string[] = [];
  let preferred = "";
  try {
    branch = execFileSync("git", ["-C", hunchDir, "symbolic-ref", "--quiet", "--short", "HEAD"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 2_000,
    }).trim();
    remotes = execFileSync("git", ["-C", hunchDir, "remote"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 2_000,
    }).split("\n").map((remote) => remote.trim()).filter(Boolean);
    preferred = execFileSync("git", ["-C", hunchDir, "config", "--get", "remote.pushDefault"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 2_000,
    }).trim();
  } catch {
    // A missing remote.pushDefault is normal; choose the sole remote below.
  }
  const remote = preferred && remotes.includes(preferred)
    ? preferred
    : remotes.length === 1 ? remotes[0]! : "";
  if (!branch || !remote) return false;

  const pushIdentity = (): string => {
    try {
      const url = execFileSync("git", ["-C", hunchDir, "remote", "get-url", "--push", remote], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: 2_000,
      }).trim();
      return remoteIdentity(url, hunchDir);
    } catch {
      return "";
    }
  };
  const before = pushIdentity();
  if (!before) return false;
  try {
    const refs = boundedExecFileSync("git", ["-C", hunchDir, "ls-remote", "--refs", remote], { env, timeout: timeoutMs }).trim();
    if (refs) return false;
  } catch {
    return false;
  }
  if (unsafeOverlayPublication(hunchDir, protectedRepoRoot)
    || !hunchWorktreeClean(hunchDir, env)
    || pushIdentity() !== before) return false;
  try {
    const hooksDir = disabledHooksDir(hunchDir);
    if (!hooksDir) return false;
    const output = runObservedPush(["-C", hunchDir, "-c", `core.hooksPath=${hooksDir}`, ...(observe ? ["-c", "core.abbrev=no"] : []), "push", ...(observe ? ["--porcelain"] : []), "--set-upstream", remote, `HEAD:refs/heads/${branch}`], env, timeoutMs, !!observe);
    if (observe && output !== null) observePushResult(hunchDir, env, output, observe);
    return true;
  } catch {
    return false;
  }
}

/** How often a push that lost to a teammate's is tried again. */
const PUSH_RETRIES = 6;

/** Push, and try again only when a bounded pull proves that a teammate's push came first.
 *  Offline/auth/hook failures with an unchanged upstream never loop, and every remote
 *  mutation re-proves the publication boundary. */
function pushAgainWhenBeaten(
  hunchDir: string,
  env: NodeJS.ProcessEnv,
  protectedRepoRoot: string,
  timeoutMs: number,
  contract?: HunchRemoteContract,
  observe?: GitMemoryObserver,
): boolean {
  const pushed = pushUntilAccepted(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe);
  // Under the commit lock, so HEAD is what was pushed.
  if (pushed) { try { writeFileAtomic(join(dirname(hunchDir), ".git", PUSHED_NOTE), headShaWithEnv(hunchDir, env)); } catch { /* the next check asks git */ } }
  return pushed;
}

/** The last commit this clone pushed: inside its own .git, never committed. */
const PUSHED_NOTE = "hunch-pushed";
/** Whether a memory clone has anywhere to send its commits. */
export function hasRemote(hunchDir: string): boolean {
  try { return /^\s*\[remote /m.test(readFileSync(join(dirname(hunchDir), ".git", "config"), "utf8")); } catch { return false; }
}
/** Commits of a memory clone its remote does not have yet, as far as this machine knows; 0 when
 *  it has no remote. `quick` reads files only and answers 1 for "maybe" (hooks ask on every edit). */
export function unpushedMemory(hunchDir: string, quick = false): number {
  const git = join(dirname(hunchDir), ".git");
  const read = (file: string): string => { try { return readFileSync(join(git, file), "utf8").trim(); } catch { return ""; } };
  if (!hasRemote(hunchDir)) return 0;
  const branch = /^ref: (.+)$/.exec(read("HEAD"))?.[1];
  const known = [replacedHistory(hunchDir)?.base ?? "", read(PUSHED_NOTE), read(TEAM_FETCH_REF), ...(branch ? [read(branch.replace("refs/heads/", "refs/remotes/origin/"))] : [])].filter(Boolean);
  const head = branch ? read(branch) : "";
  if (head && known.includes(head)) return 0;
  if (quick) return head ? 1 : 0; // a packed branch has not moved since it was packed
  const env = foreignRepoEnv(process.env);
  const refs = [...known, upstreamSha(hunchDir, env)].filter((sha) => sha && gitSafeWithEnv(["rev-parse", "--verify", "--quiet", `${sha}^{commit}`], hunchDir, env));
  return Number(gitSafeWithEnv(["rev-list", "--count", "HEAD", ...(refs.length ? ["--not", ...refs] : [])], hunchDir, env)) || 0;
}

function pushUntilAccepted(
  hunchDir: string,
  env: NodeJS.ProcessEnv,
  protectedRepoRoot: string,
  timeoutMs: number,
  contract?: HunchRemoteContract,
  observe?: GitMemoryObserver,
): boolean {
  const safe = (): boolean => !unsafeOverlayPublication(hunchDir, protectedRepoRoot) && contractReady(contract);
  const remoteHead = (): string => contract
    ? gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env)
    : upstreamSha(hunchDir, env);
  if (!safe()) return false;
  let before = remoteHead();
  if (before ? tryPush(hunchDir, env, timeoutMs, contract, observe) : establishEmptyRemoteUpstream(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe)) return true;
  if (!before && !contract) return false;
  for (let attempt = 1; attempt <= PUSH_RETRIES; attempt++) {
    if (!safe()) return false;
    const merged = mergeRemote(hunchDir, env, timeoutMs, contract), after = remoteHead();
    if (merged !== "merged" || !after || before === after) return false;
    before = after;
    if (!safe()) return false;
    if (tryPush(hunchDir, env, timeoutMs, contract, observe)) return true;
    // Several people pushing at once would meet again at the same moment.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.random() * 200 * attempt);
  }
  return false;
}

/** Best-effort READ-side sync: merge the overlay's remote into the local branch (e.g. on MCP
 *  server start or at a long-lived MCP request boundary) so this machine/session sees other
 *  machines' memory. Never throws; leaves a clean tree. Serialized with the commit lock so it
 *  can't race a concurrent flush. Returns true only when the checked-out memory HEAD moved,
 *  allowing callers to avoid rebuilding the derived SQLite index after a no-op pull. */
export type HunchPullStatus = "updated" | "current" | "busy" | "failed" | "unconfigured" | "empty";

/** A strict guard may pass only on a pull that proved this clone's memory matches the
 *  advertised remote: it advanced, was already current, or both are provably empty (a
 *  brand-new shared memory repo before its first capture, #427). */
export function teamPullIsFresh(status: HunchPullStatus): boolean {
  return status === "updated" || status === "current" || status === "empty";
}

export interface PullHunchOptions {
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  remote?: HunchRemoteContract;
  /** Setup-only convergence for an existing standalone memory repository. */
  allowUnrelatedHistories?: boolean;
  /** Take the answer of a pull that finished within this many ms (by any process on this
   *  machine, from the same remote and ref) instead of asking the network again. Only for
   *  reads that may be a moment behind; never for a strict check or a write. */
  reuseWithinMs?: number;
  /** Past that, for a last good pull younger than `withinMs`: when `refresh` says that a
   *  pull is under way in another process, answer from the local clone instead of waiting. */
  serveStale?: { withinMs: number; refresh: (gitDir: string) => boolean };
  /** Wait this long for a save or pull of another process on this machine, instead of answering "busy". */
  waitForLockMs?: number;
}

/** Where a clone notes its last pull: inside its own .git, so it is never committed. */
function lastPullFile(remote: HunchRemoteContract): string | null {
  try {
    const gitDir = join(remote.urlCwd, ".git");
    return lstatSync(gitDir).isDirectory() ? join(gitDir, "hunch-last-pull.json") : null;
  } catch { return null; }
}
const pullKey = (remote: HunchRemoteContract): string =>
  createHash("sha256").update(JSON.stringify([remote.fetchUrl, remote.pushUrl, remote.ref])).digest("hex");
const REUSABLE_PULLS: readonly HunchPullStatus[] = ["updated", "current", "empty", "failed"];

function recentPull(remote: HunchRemoteContract, withinMs: number): HunchPullStatus | null {
  try {
    const file = lastPullFile(remote);
    if (!file) return null;
    const note = JSON.parse(readFileSync(file, "utf8")) as { key?: string; at?: number; status?: HunchPullStatus };
    const age = Date.now() - (note.at ?? 0);
    if (note.key !== pullKey(remote) || !(age >= 0 && age < withinMs) || !REUSABLE_PULLS.includes(note.status!)) return null;
    return note.status === "updated" ? "current" : note.status!;
  } catch { return null; }
}
/** When this clone last matched the remote: a failed try since then doesn't make it younger. */
function lastGoodPullAt(remote: HunchRemoteContract): number {
  try {
    const note = JSON.parse(readFileSync(lastPullFile(remote)!, "utf8")) as { key?: string; goodAt?: number };
    return note.key === pullKey(remote) && typeof note.goodAt === "number" ? note.goodAt : 0;
  } catch { return 0; }
}
function notePull(remote: HunchRemoteContract, status: HunchPullStatus): void {
  if (!REUSABLE_PULLS.includes(status)) return;
  try {
    const file = lastPullFile(remote), at = Date.now();
    if (file) writeFileAtomic(file, JSON.stringify({ key: pullKey(remote), at, status, goodAt: status === "failed" ? lastGoodPullAt(remote) : at }));
  } catch { /* the next read asks the network */ }
}

export function pullHunchStatus(hunchDir: string, opts: PullHunchOptions = {}): HunchPullStatus {
  return pullHunchStatusDetailed(hunchDir, opts).status;
}

export interface HunchPullResult {
  status: HunchPullStatus;
  /** Present on "failed": which step failed and git's own reason (issue #482). */
  detail?: HunchPullFailureDetail;
}

/** pullHunchStatus plus a diagnosable reason for a "failed" pull. The remote budget is
 *  the caller's (default 5s) unless HUNCH_PULL_GIT_TIMEOUT_MS overrides it. */
export function pullHunchStatusDetailed(hunchDir: string, opts: PullHunchOptions = {}): HunchPullResult {
  if (opts.remote && opts.reuseWithinMs) {
    const status = recentPull(opts.remote, opts.reuseWithinMs);
    if (status) return { status };
    const age = Date.now() - lastGoodPullAt(opts.remote);
    if (opts.serveStale && age >= 0 && age < opts.serveStale.withinMs && opts.serveStale.refresh(join(opts.remote.urlCwd, ".git"))) return { status: "current" };
  }
  let result = pullHunchNow(hunchDir, opts);
  // Another process writes its record first and commits it a moment later: that is no failure.
  for (let waited = 0; opts.waitForLockMs && waited < Math.min(opts.waitForLockMs, 2_000) && result.detail?.step.startsWith("worktree-clean"); waited += 250) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    result = pullHunchNow(hunchDir, opts);
  }
  if (opts.remote) notePull(opts.remote, result.status);
  return result;
}

function pullHunchNow(hunchDir: string, opts: PullHunchOptions): HunchPullResult {
  const env = foreignRepoEnv({
    ...process.env,
    ...opts.env,
    HUNCH_SYNC: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_MERGE_AUTOEDIT: "no",
  });
  const before = headShaWithEnv(hunchDir, env);
  const lock = join(hunchDir, ".hunch-commit.lock");
  const first = acquireCommitLock(lock);
  if (first.state !== "acquired" && !(opts.waitForLockMs && waitForCommitLockHandoff(lock, first, opts.waitForLockMs))) return { status: "busy" };
  const diag: RemoteMergeDiagnostics = {};
  try {
    const timeoutMs = pullRemoteTimeoutMs(opts.timeoutMs);
    const merged = mergeRemote(hunchDir, env, timeoutMs, opts.remote, opts.allowUnrelatedHistories ?? false, diag);
    if (merged === "failed" || merged === "unconfigured" || !contractReady(opts.remote)) {
      if (merged !== "unconfigured" || !contractReady(opts.remote)) {
        return { status: "failed", detail: merged === "failed" ? diag.detail ?? { step: "merge-remote" } : { step: "remote-contract-after-pull" } };
      }
      // The advertised remote has no branch yet AND this clone never committed memory:
      // both sides are empty, so there is nothing to be stale against (#427). A clone
      // WITH memory against an empty remote stays "unconfigured" (unpublished, or the
      // remote lost its history) so strict guards keep failing closed on it.
      return { status: opts.remote && !before && !headShaWithEnv(hunchDir, env) ? "empty" : merged };
    }
    return { status: headShaWithEnv(hunchDir, env) !== before ? "updated" : "current" };
  } finally {
    try { removeLockDir(lock); } catch { /* released best-effort */ }
  }
}

export function pullHunch(hunchDir: string): boolean {
  return pullHunchStatus(hunchDir) === "updated";
}

/** Explicit retry path for a clean overlay that already has a local memory commit
 *  stranded by an earlier offline/rejected push. Unlike commitAndPushHunch this
 *  creates no commit: it only converges and publishes existing overlay history. */
export function syncExistingHunch(
  hunchDir: string,
  protectedRepoRoot: string,
  timeoutMs = CAPTURE_REMOTE_TIMEOUT_MS,
  remote?: HunchRemoteContract,
): "pushed" | "current" | "failed" {
  if (memoryWriteRefusal(join(hunchDir, "decisions", "x.json"))) return "failed"; // working privately: nothing is sent
  if (unsafeOverlayPublication(hunchDir, protectedRepoRoot) || !contractReady(remote)) return "failed";
  const lock = join(hunchDir, ".hunch-commit.lock");
  if (acquireCommitLock(lock).state !== "acquired") return "failed";
  try {
    const env = foreignRepoEnv({
      ...process.env,
      HUNCH_SYNC: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_MERGE_AUTOEDIT: "no",
    });
    const merged = mergeRemote(hunchDir, env, timeoutMs, remote);
    if (merged === "failed" || unsafeOverlayPublication(hunchDir, protectedRepoRoot) || !contractReady(remote)) return "failed";
    if (merged === "unconfigured") {
      return pushAgainWhenBeaten(hunchDir, env, protectedRepoRoot, timeoutMs, remote) ? "pushed" : "failed";
    }
    const upstream = remote
      ? gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env)
      : upstreamSha(hunchDir, env);
    if (!upstream) return "failed";
    let ahead = false;
    try {
      ahead = execFileSync("git", ["-C", hunchDir, "rev-list", "--count", `${upstream}..HEAD`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env,
        timeout: 2_000,
      }).trim() !== "0";
    } catch {
      return "failed";
    }
    if (!ahead) return "current";
    return pushAgainWhenBeaten(hunchDir, env, protectedRepoRoot, timeoutMs, remote) ? "pushed" : "failed";
  } finally {
    try { removeLockDir(lock); } catch { /* released best-effort */ }
  }
}

type CommitLockAttempt =
  | { state: "acquired" }
  | { state: "held-live"; ownerPid: number }
  | { state: "held-unknown" };

const UNKNOWN_LOCK_STALE_MS = 10 * 60_000;
// An owner-less lock directory is also a NORMAL transient state: the window
// between the two mkdir calls in createOwnedCommitLock, the release window where
// recursive cleanup removes owner-<pid> before the outer directory, and a lost
// reclaim race. This bounds how long a lock may stay owner-less before it is
// treated as stranded. At ENTRY it is compared with the directory's mtime
// (creating the directory, or adding/removing a child entry, touches it), so an
// old stranded lock no-ops instantly. INSIDE the wait loop it is a local
// continuously-owner-less timer instead, so the wait depends on neither
// filesystem mtime semantics nor clock agreement between writers.
const OWNERLESS_LOCK_FRESH_MS = 2_000;

function createOwnedCommitLock(lock: string): boolean {
  let created = false;
  try {
    // mkdir is the exclusive atomic operation here. Renaming a staged directory
    // is NOT exclusive on POSIX: it may replace an already-existing empty lock
    // directory, which would steal a fresh legacy/ownerless lock. There is a
    // harmless ownerless window between these two mkdir calls: it reads as held,
    // and is reclaimed only after the conservative legacy TTL expires. A capture
    // waits it out (waitForCommitLockHandoff); other callers just report busy.
    mkdirSync(lock);
    created = true;
    // Empty directories are not Git worktree entries, so owner metadata cannot
    // be staged by the memory-only `git add .` seam.
    mkdirSync(join(lock, `owner-${process.pid}`));
    return true;
  } catch {
    // If the exclusive mkdir succeeded but owner creation somehow failed, only
    // this process can have created the still-ownerless directory. Remove it so
    // a transient local failure does not strand every writer for the full TTL.
    if (created && !commitLockOwner(lock)) {
      try { rmSync(lock, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    return false;
  }
}

function commitLockOwner(lock: string): { name: string; pid: number } | null {
  try {
    for (const name of readdirSync(lock)) {
      const match = name.match(/^owner-([1-9][0-9]*)$/);
      if (match) return { name, pid: Number(match[1]) };
    }
  } catch { /* vanished or unreadable */ }
  return null;
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Atomic directory lock with PID ownership. A dead owner is recoverable
 * immediately; a legacy owner-less lock is reclaimed only after a TTL safely
 * above the longest bounded sync. The fixed reclaim directory serializes
 * competing crash recovery attempts and the owner is re-read after claiming. */
function acquireCommitLock(lock: string): CommitLockAttempt {
  if (createOwnedCommitLock(lock)) return { state: "acquired" };
  const observed = commitLockOwner(lock);
  if (observed && processIsAlive(observed.pid)) return { state: "held-live", ownerPid: observed.pid };

  let reclaimable = !!observed;
  if (!observed) {
    try { reclaimable = Date.now() - statSync(lock).mtimeMs > UNKNOWN_LOCK_STALE_MS; }
    catch {
      return createOwnedCommitLock(lock) ? { state: "acquired" } : { state: "held-unknown" };
    }
  }
  if (!reclaimable) return { state: "held-unknown" };

  const claim = join(lock, "reclaim");
  try { mkdirSync(claim); } catch { return { state: "held-unknown" }; }
  const current = commitLockOwner(lock);
  if ((observed && (!current || current.name !== observed.name || processIsAlive(current.pid)))
    || (!observed && current)) {
    try { rmSync(claim, { recursive: true, force: true }); } catch { /* best effort */ }
    return current && processIsAlive(current.pid)
      ? { state: "held-live", ownerPid: current.pid }
      : { state: "held-unknown" };
  }
  try { rmSync(lock, { recursive: true, force: true }); } catch { return { state: "held-unknown" }; }
  return createOwnedCommitLock(lock) ? { state: "acquired" } : { state: "held-unknown" };
}

/** Is an owner-less lock directory recent enough to be a transient window
 * rather than a stranded one? Only meaningful for the FIRST snapshot, where
 * there is no local history to measure against. An unreadable directory is not
 * assumed transient: only ENOENT is, because the owner may have just finished
 * releasing. `Math.abs` so a clock-skewed far-FUTURE mtime is not read as
 * recent forever. */
function ownerlessLockLooksTransient(lock: string): boolean {
  try { return Math.abs(Date.now() - statSync(lock).mtimeMs) <= OWNERLESS_LOCK_FRESH_MS; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT"; }
}

function waitForCommitLockHandoff(
  lock: string,
  first: CommitLockAttempt,
  timeoutMs: number,
): boolean {
  if (first.state === "held-live" && first.ownerPid === process.pid) return false;
  // An owner-less FIRST snapshot is either a transient window (creation,
  // release, lost reclaim race) or a stranded/legacy lock. Only the former is
  // worth waiting for: a stranded lock must not block the capture for the whole
  // handoff. This is the one place the WAIT POLICY consults the directory's
  // mtime; acquireCommitLock still stats it for the legacy reclaim TTL.
  if (first.state === "held-unknown" && !ownerlessLockLooksTransient(lock)) return false;
  const deadline = Date.now() + timeoutMs;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  let attempt: CommitLockAttempt = first;
  // How long the lock has read as held-unknown CONTINUOUSLY, measured locally:
  // a sighting of a live owner resets it, because a genuine release window lasts
  // milliseconds. Reading it from this clock keeps the wait independent of the
  // filesystem's mtime granularity and of other writers' clocks. Besides a truly
  // owner-less directory this also covers a dead owner whose reclaim another
  // process has claimed — equally not a handoff this contender can wait for.
  let ownerlessSince: number | null = first.state === "held-unknown" ? Date.now() : null;
  // "Held" while the directory is not even there means mkdir keeps failing for a
  // reason that is not contention — a missing, read-only or full store — and no
  // amount of waiting will hand anything off. Require a short streak so one
  // sample taken mid-release is not mistaken for it.
  let vanishedStreak = 0;
  while (Date.now() < deadline) {
    if (attempt.state === "acquired") return true;
    if (attempt.state === "held-live") {
      if (attempt.ownerPid === process.pid) return false;
      ownerlessSince = null;
      vanishedStreak = 0;
    } else if (attempt.state === "held-unknown") {
      ownerlessSince ??= Date.now();
      if (Date.now() - ownerlessSince > OWNERLESS_LOCK_FRESH_MS) return false;
      if (!existsSync(lock)) {
        vanishedStreak += 1;
        if (vanishedStreak >= 3) return false;
      } else vanishedStreak = 0;
    }
    Atomics.wait(sleeper, 0, 0, Math.min(25, deadline - Date.now()));
    attempt = acquireCommitLock(lock);
  }
  // The deadline can expire DURING the final wait+acquire; without this check an
  // acquire that succeeded on that last iteration returned false while this
  // process's owner directory held the lock — never released (the caller bails
  // before its try/finally), wedging every flush in every process until this one
  // exited (issue #48).
  if (attempt.state === "acquired") return true;
  return false;
}

export function headSha(cwd: string): string {
  return gitSafe(["rev-parse", "HEAD"], cwd);
}

/** HEAD for a repository that is not the invocation repository. Unlike
 * headSha, this deliberately ignores code-repo GIT_DIR/GIT_INDEX_FILE state
 * inherited from hooks. */
export function isolatedHeadSha(cwd: string): string {
  return gitSafeIsolated(["rev-parse", "HEAD"], cwd);
}

/** Stop tracking `paths` in git (remove from the INDEX only — keep the working-tree
 *  files). Used by `hunch private --migrate` to un-publish the .hunch memory tree
 *  without deleting it locally. `--ignore-unmatch` makes an already-untracked path a
 *  no-op rather than an error; best-effort (a non-repo dir just no-ops). */
export function gitUntrackCached(cwd: string, paths: string[]): void {
  if (paths.length === 0) return;
  try {
    execFileSync("git", ["-C", cwd, "rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "--", ...paths], { stdio: "ignore" });
  } catch { /* best-effort: not a repo / nothing tracked */ }
}

/** Tracked files under the given pathspecs (repo-relative, POSIX). Best-effort:
 *  `[]` when not a repository or nothing is tracked there. */
export function gitTrackedPaths(cwd: string, paths: string[]): string[] {
  if (paths.length === 0) return [];
  const out = gitSafe(["-c", "core.quotePath=false", "ls-files", "--", ...paths], cwd);
  return out ? out.split("\n").filter(Boolean) : [];
}

/** Resolve any commit-ish (short sha / HEAD / branch) to a canonical full sha.
 *  Returns the input unchanged if it can't be resolved (e.g. not a git repo). */
export function revParse(ref: string, cwd: string): string {
  const r = ref.trim();
  return gitSafe(["rev-parse", "--verify", "--quiet", r], cwd) || r;
}

/** Path to the hooks dir (honors core.hooksPath / worktrees). */
export function hooksDir(cwd: string): string {
  const p = gitSafe(["rev-parse", "--git-path", "hooks"], cwd);
  return p || ".git/hooks";
}

export function gitDir(cwd: string): string {
  return gitSafe(["rev-parse", "--git-dir"], cwd) || ".git";
}

/** The SHARED git dir for the repo — identical across ALL linked worktrees (unlike
 *  `gitDir`, which is per-worktree). Absolute, so callers can anchor worktree-shared
 *  state (the private-overlay pointer) at one stable place. "" when not a git repo. */
export function gitCommonDir(cwd: string): string {
  const p = gitSafe(["rev-parse", "--git-common-dir"], cwd);
  if (!p) return "";
  return isAbsolute(p) ? p : resolve(cwd, p);
}

/** The git common dir for `cwd`, but only when Git reached it through the worktree's own
 *  `.git` entry and that entry is one Git itself set up (gitDirServesWorktree). Checkout
 *  content can never supply a `.git` entry through Git (Git refuses to track `.git`), but
 *  an extracted archive can, so the entry alone proves nothing. A directory that merely
 *  looks like a repository (HEAD/objects/refs/config committed as ordinary files) is never
 *  accepted, whichever Git version runs. "" when there is no such repo. */
export function checkoutCommonDir(cwd: string): string {
  // Isolated env: a hook's exported GIT_DIR/GIT_COMMON_DIR must not redirect resolution
  // away from `cwd`'s own layout.
  const [top, own, commonOut] = gitSafeIsolated(
    ["-c", "safe.bareRepository=explicit", "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"],
    cwd,
  ).split("\n");
  if (!top || !own || !commonOut) return "";
  const common = isAbsolute(commonOut) ? commonOut : resolve(cwd, commonOut);
  const dotGit = join(top, ".git");
  try {
    // lstat: Git never creates `.git` as a symlink, so a linked `.git` is treated like a
    // `.git` file — it must be vouched for by the repository it reaches.
    const entry = lstatSync(dotGit);
    const stat = entry.isSymbolicLink() ? statSync(dotGit) : entry;
    const indirect = entry.isSymbolicLink() || stat.isFile();
    if (stat.isDirectory()) {
      if (!sameFilesystemEntry(own, dotGit)) return "";
    } else if (stat.isFile()) {
      const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
      if (!named || !sameFilesystemEntry(own, resolve(top, named))) return "";
    } else {
      return "";
    }
    if (!gitDirServesWorktree(own, common, top, dotGit, indirect, entry.isSymbolicLink())) return "";
  } catch {
    return "";
  }
  if (!insideDirectory(cwd, top)) return "";
  return samePlace(common);
}

/** Every directory Git could resolve as `cwd`'s common dir, read from the filesystem
 *  alone: for each ancestor's `.git` (a directory, or the target a `.git` file names), that
 *  git dir and its `commondir` target, along both the given and the physical path (Git
 *  discovers from the physical one). A superset of what checkoutCommonDir can return and
 *  never a substitute for it: a caller may skip that probe only for a question every
 *  candidate answers "no" to. null when the layout cannot be read (an unreadable `.git`
 *  file or `commondir`) or `cwd` lies inside a git dir, where implicit discovery differs. */
export function commonDirCandidates(cwd: string): string[] | null {
  const absent = (error: unknown): boolean => {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR";
  };
  const starts = [resolve(cwd)];
  try { starts.push(realpathSync.native(cwd)); } catch { return null; }
  const out = new Set<string>();
  for (const start of starts) {
    if (start.split(/[\\/]/).includes(".git")) return null;
    for (let dir = start; ; dir = dirname(dir)) {
      const dotGit = join(dir, ".git");
      let gitdir = "";
      try {
        const stat = statSync(dotGit);
        if (stat.isDirectory()) gitdir = dotGit;
        // Git walks on past a `.git` that is neither (and reading a FIFO would block).
        else if (stat.isFile()) {
          const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
          if (!named) return null;
          gitdir = resolve(dir, named);
        }
      } catch (error) {
        if (!absent(error)) return null;
      }
      if (gitdir) {
        out.add(gitdir);
        try {
          // Git resolves a relative `commondir` against the physical git dir.
          const named = readFileSync(join(gitdir, "commondir"), "utf8").trim();
          out.add(resolve(gitdir, named));
          out.add(resolve(realpathSync.native(gitdir), named));
        } catch (error) {
          if (!absent(error)) return null;
        }
      }
      if (dirname(dir) === dir) break;
    }
  }
  return [...out];
}

/** Whether `path` physically is `dir` or lies below it, by filesystem identity rather than
 *  path text, so a case variant or firmlink spelling of the same directory still counts.
 *  The walk starts from the resolved path: a symlink inside `dir` that leads elsewhere does
 *  not count as inside. */
function insideDirectory(path: string, dir: string): boolean {
  for (let at = samePlace(path); ; at = dirname(at)) {
    if (sameFilesystemEntry(at, dir)) return true;
    if (dirname(at) === at) return false;
  }
}

/** Whether Git itself set up `gitdir` to serve the worktree at `top`, so that `common` is
 *  genuinely this checkout's repository:
 *  - `gitdir` IS the common dir (no `commondir` indirection): a real `.git` directory, or,
 *    reached through a `.git` file or symlink, a repository whose `core.worktree` resolves
 *    to `top` (a submodule). `git init --separate-git-dir` sets no `core.worktree`, so that
 *    layout is accepted only through a `.git` FILE (never a symlink) whose git dir lies
 *    outside the checkout and carries Hunch's back-link naming `top` — written only by
 *    explicit setup run in that checkout (claimSeparateGitDir);
 *  - otherwise `gitdir` must be registered in the common dir's own `worktrees/` directory,
 *    its `gitdir` back-link must name `top/.git`, and that `.git` must not be a symlink.
 *    A git dir anywhere else can name any repository through a `commondir` file, so it is
 *    never accepted. */
function gitDirServesWorktree(
  gitdir: string, common: string, top: string, dotGit: string, indirect: boolean, symlinked: boolean,
): boolean {
  if (sameFilesystemEntry(gitdir, common)) {
    if (!indirect) return true;
    const worktree = gitSafeIsolated(["config", "--file", join(gitdir, "config"), "--get", "core.worktree"], gitdir);
    if (worktree) return sameFilesystemEntry(resolve(gitdir, worktree), top);
    return !symlinked && separateGitDirLinksTo(gitdir, top);
  }
  // A linked worktree's back-link names its own `.git` file, and a symlink resolves to the
  // very file it points at, so the back-link cannot vouch for a symlinked `.git`.
  if (symlinked) return false;
  const registry = dirname(samePlace(gitdir));
  if (basename(registry) !== "worktrees" || !sameFilesystemEntry(dirname(registry), common)) return false;
  try {
    const backLink = readFileSync(join(gitdir, "gitdir"), "utf8").trim();
    if (!backLink) return false;
    // Same file AND same parent directory: a hard link to another worktree's `.git` file
    // shares its inode but not its directory. Identity, not path text, so case variants
    // and firmlink spellings that Git may have written still match.
    const named = resolve(gitdir, backLink);
    return basename(named) === ".git" && sameFilesystemEntry(named, dotGit) && sameFilesystemEntry(dirname(named), top);
  } catch {
    return false;
  }
}

/** Hunch's back-link inside a separate git dir, naming the one checkout it serves. Git
 *  records nothing for `git init --separate-git-dir` (no `core.worktree`, no worktree
 *  registry entry), so without this a `.git` file could name any repository's git dir. */
export function separateGitDirLink(gitdir: string): string {
  return join(gitdir, "hunch", "checkout-root");
}

/** Whether a separate git dir is vouched for `top`: it lies outside the checkout (so no
 *  checkout or archive content can supply it or its back-link) and its Hunch back-link
 *  names `top`. */
function separateGitDirLinksTo(gitdir: string, top: string): boolean {
  if (insideDirectory(gitdir, top)) return false;
  try {
    const linked = readFileSync(separateGitDirLink(gitdir), "utf8").trim();
    return !!linked && isAbsolute(linked) && sameFilesystemEntry(linked, top);
  } catch {
    return false;
  }
}

/** Explicit setup (`hunch private` / `hunch shared` / `hunch worktree`) run in a checkout
 *  created by `git init --separate-git-dir`: record that this checkout owns its git dir,
 *  then resolve it through checkoutCommonDir. Called ONLY from a command the user ran in
 *  this checkout — never while opening a store, so repository content can never claim a
 *  git dir. Refuses another checkout's own `.git` directory, a git dir inside the
 *  checkout, a symlinked `.git`, and a git dir whose back-link names a different checkout
 *  whose `.git` file still names it. "" when this is not such a layout. */
export function claimSeparateGitDir(cwd: string): string {
  const candidate = separateGitDirCandidate(cwd);
  if (!candidate) return "";
  try {
    const link = separateGitDirLink(candidate.gitDir);
    mkdirSync(dirname(link), { recursive: true });
    writeFileAtomic(link, `${samePlace(candidate.top)}\n`);
  } catch {
    return "";
  }
  return checkoutCommonDir(cwd);
}

/** The separate git dir claimSeparateGitDir WOULD claim for `cwd`, without writing
 *  anything (setup snapshots it for rollback). null when the layout is not claimable. */
export function separateGitDirCandidate(cwd: string): { gitDir: string; top: string } | null {
  const [top, own, commonOut] = gitSafeIsolated(
    ["-c", "safe.bareRepository=explicit", "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"],
    cwd,
  ).split("\n");
  if (!top || !own || !commonOut) return null;
  const common = isAbsolute(commonOut) ? commonOut : resolve(cwd, commonOut);
  if (!sameFilesystemEntry(own, common) || !insideDirectory(cwd, top)) return null;
  const dotGit = join(top, ".git");
  const namesOwn = (file: string): boolean => {
    try {
      if (!lstatSync(file).isFile()) return false;
      const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(file, "utf8"))?.[1];
      return !!named && sameFilesystemEntry(own, resolve(dirname(file), named));
    } catch {
      return false;
    }
  };
  if (!namesOwn(dotGit)) return null;
  if (gitSafeIsolated(["config", "--file", join(own, "config"), "--get", "core.worktree"], own)) return null;
  if (insideDirectory(own, top)) return null;
  try {
    const parentDotGit = join(dirname(samePlace(own)), ".git");
    if (lstatSync(parentDotGit).isDirectory() && sameFilesystemEntry(parentDotGit, own)) return null;
  } catch { /* not another checkout's embedded .git directory */ }
  try {
    const prior = readFileSync(separateGitDirLink(own), "utf8").trim();
    if (prior && !sameFilesystemEntry(prior, top) && namesOwn(join(prior, ".git"))) return null;
  } catch { /* no back-link yet */ }
  return { gitDir: samePlace(own), top };
}

/** True when `cwd` is inside a LINKED worktree (not the main checkout): its own git
 *  dir differs from the shared common dir. Used by `hunch doctor` and setup messaging. */
export function isLinkedWorktree(cwd: string): boolean {
  const common = gitCommonDir(cwd);
  const own = gitSafe(["rev-parse", "--absolute-git-dir"], cwd);
  if (!common || !own) return false;
  // Git can spell the same directory differently: /var vs /private/var on
  // macOS, or long vs 8.3/case variants on Windows. Compare physical identity.
  return !sameFilesystemEntry(own, common);
}

/** Every worktree of this repo (the main checkout AND every linked one), as absolute
 *  paths — parsed from `git worktree list --porcelain`. Named for what it returns, not
 *  `linkedWorktreePaths`: unlike `isLinkedWorktree`, this deliberately includes the main
 *  checkout, since callers need it for self-exclusion. Lets a write tool guess where an
 *  auto-commit actually belongs when its own evidence (e.g. a decision's related_files)
 *  doesn't exist at the resolved root but does exist in a sibling worktree — a caller
 *  working in a linked worktree that forgot to pass a cwd hint. Empty on any error /
 *  non-repo. */
export function worktreePaths(root: string): string[] {
  const out = gitSafe(["worktree", "list", "--porcelain"], root);
  if (!out) return [];
  const paths: string[] = [];
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) paths.push(line.slice("worktree ".length).trim());
  }
  return paths;
}

/** True when `root`'s OWN history has ever tracked `file` — EXACTLY `file`, not
 *  merely something under it — at HEAD. Distinguishes an ordinary delete/rename
 *  recorded correctly at the resolved root (the file is gone here because THIS
 *  checkout removed it, and a sibling worktree that branched earlier simply
 *  predates the change) from a genuine misroute: without this check, deleting or
 *  renaming a tracked file at the correct root reads as evidence the write
 *  belonged in whichever sibling still has the old path, refusing a correct write
 *  and pointing the caller at the wrong worktree. `git log --name-only` alone
 *  treats `file` as an ordinary PATHSPEC: a directory name or a glob matches
 *  anything under/matching it, so "src" or "*.ts" would read as "known to
 *  history" whenever ANYTHING under that directory was ever tracked, anywhere in
 *  the repo. `:(literal)` disables glob/magic interpretation, and checking the
 *  commit's OWN changed-file list for an exact string match (not just "the
 *  pathspec matched something") confirms `file` was itself a tracked PATH.
 *
 *  `--diff-merges=first-parent` makes a merge commit report its own changes like
 *  an ordinary commit instead of being skipped by diff simplification (the
 *  `--name-only` default prints nothing at all for a merge). `-z` (NUL-separated,
 *  read via the untrimmed `gitRawSafe`) sidesteps git's path-quoting rules
 *  entirely, so a name containing a quote, backslash, control character, or a
 *  leading/trailing space compares exactly rather than being C-quoted or trimmed
 *  away.
 *
 *  `file` must be non-empty: `-z` NUL-terminates every entry rather than
 *  separating them, so splitting on "\0" always yields a trailing "" element —
 *  and an empty pathspec matches everything, so an empty `file` would otherwise
 *  read as "known to history" for any repo with history at all. */
export function pathKnownToHistory(root: string, file: string): boolean {
  if (!file) return false;
  const out = gitRawSafe(
    ["log", "-n", "1", "--format=", "--name-only", "-z", "--diff-merges=first-parent", "HEAD", "--", `:(literal)${file}`],
    root,
  );
  // Git reports repository-relative paths without dot segments. Normalize only
  // slash segments for comparison, retaining literal backslashes and whitespace.
  const comparable = posix.normalize(file);
  return !!out && out.split("\0").some((entry) => entry === comparable);
}

/** Current branch name (e.g. "main", "feat/x"), or "" in detached HEAD / non-repo.
 *  Stamped onto auto-captured decisions so branch-scoped work stays filterable. */
/** The last commit that took this path away (deleted or renamed it), or "". */
export function lastRemovalOf(path: string, cwd: string): string {
  return gitSafe(["log", "-1", "--diff-filter=D", "--no-renames", "--format=%H", "--", `:(literal)${path}`], cwd);
}

/** `user.name` as Git would sign a commit here, or "". */
export function gitUserName(cwd: string): string {
  return process.env.GIT_AUTHOR_NAME?.trim() || gitSafe(["config", "--get", "user.name"], cwd);
}

export function gitUserEmail(cwd: string): string {
  return gitSafe(["config", "--get", "user.email"], cwd).trim();
}

export function currentBranch(cwd: string): string {
  const b = gitSafe(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  return b === "HEAD" ? "" : b; // detached HEAD reports "HEAD" — treat as no branch
}

/** The local branch checked out in the repository at `cwd` (full name past `refs/heads/`),
 *  or "" on a detached HEAD or outside a repository. Unlike currentBranch it reads the
 *  symbolic ref, so a tag sharing the branch's name cannot turn it into `heads/<name>`,
 *  and it strips an inherited hook GIT_DIR/GIT_WORK_TREE the way a memory commit does,
 *  so the auto-commit policy checks the same repository the commit lands in. */
export function checkedOutBranch(cwd: string): string {
  const ref = whileGitStands(cwd, () => askedOnce(cwd, ["branch"], () => gitSafeIsolated(["symbolic-ref", "-q", "HEAD"], cwd) || undefined)) ?? "";
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
}

/** What the checked-out branch has that `base` doesn't: its commits, newest first (at most
 *  200), and every file they or uncommitted work changed, memory files aside. Null when the
 *  two share no history. */
export function branchWork(cwd: string, base: string): { commits: Array<{ sha: string; at: number }>; files: string[]; since?: number } | null {
  const fork = gitSafe(["merge-base", base, "HEAD"], cwd);
  if (!fork) return null;
  const commits = gitSafe(["log", "-n", "200", "--format=%H %ct", `${base}..HEAD`, "--"], cwd).split("\n").filter(Boolean)
    .map((line) => { const [sha, at] = line.split(" "); return { sha: sha!, at: Number(at) * 1000 }; });
  const files = gitSafe(["diff", "--name-only", "-z", "--no-renames", fork, "--", ".", ":(exclude).hunch"], cwd).split("\0").filter(Boolean);
  const since = Number(gitSafe(["log", "-1", "--format=%ct", fork, "--"], cwd)) * 1000;
  return { commits, files, ...(since ? { since } : {}) };
}

/** Whether `cwd` has its repository's default branch checked out: origin/HEAD's branch
 *  when the remote names one, else `main` or `master`. False on a detached HEAD or
 *  outside a repository, so a caller keeps its pre-existing behavior there. */
export function onDefaultBranch(cwd: string): boolean {
  const branch = currentBranch(cwd);
  if (!branch) return false;
  const remoteHead = gitSafe(["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"], cwd);
  if (remoteHead) return branch === remoteHead.replace(/^origin\//, "");
  return branch === "main" || branch === "master";
}

/** Branch names that conventionally ARE an environment: what is on them gets deployed. The
 *  remote names only one default branch, so with origin/HEAD on `develop` or `master` the
 *  other release branches (`main`, `staging`, `production`) used to take capture commits. */
const DEPLOY_BRANCH = /^(?:main|master|prod|production|live|stage|staging|preprod|pre-production|uat|(?:release|releases|deploy|hotfix)\/.+)$/i;

/** Whether `branch` is a conventional deployment or release branch. */
export function isDeployBranch(branch: string): boolean {
  return DEPLOY_BRANCH.test(branch);
}

/** Whether anything but memory is not committed yet. */
export const hasOwnChanges = (root: string): boolean => gitSafe(["status", "--porcelain", "--", ".", ":(exclude).hunch"], root) !== "";

/** Whether a memory commit of `hunchDir` would have anything to stage: a tracked file git
 *  sees as changed (after its own line-ending normalization) or an untracked, non-ignored
 *  file, skipping the derived artifacts and the per-machine local.json the commit never
 *  stages. A hook's inherited GIT_DIR/GIT_WORK_TREE is stripped, so the repository is
 *  resolved from `hunchDir` itself. False when git cannot answer. */
export function hunchDirHasChanges(hunchDir: string): boolean {
  return memoryPathsOf([
    gitSafeIsolated(["diff", "--name-only", "--relative", "--no-renames", "HEAD", "--", "."], hunchDir),
    gitSafeIsolated(["ls-files", "--others", "--exclude-standard", "--", "."], hunchDir),
  ]).length > 0;
}

/** The dirty memory files under `hunchDir` (modified vs HEAD, or untracked), relative to it
 *  with forward slashes; local.json and derived artifacts excluded. `untracked` is the subset
 *  in neither HEAD nor the index. Null when git cannot answer exactly: HEAD does not resolve
 *  (unborn), or either query fails. A caller that scopes a commit by this set must fall back
 *  to its unscoped behavior on null. */
export function hunchDirChangedPaths(hunchDir: string): { all: string[]; untracked: Set<string> } | null {
  if (gitRawSafeIsolated(["rev-parse", "--verify", "-q", "HEAD^{commit}"], hunchDir) === null) return null;
  // -z: paths come back NUL-separated and unquoted, so a non-ASCII or oddly named file is
  // recorded under its real name. --no-renames keeps every record a plain path.
  const diff = gitRawSafeIsolated(["diff", "--name-only", "-z", "--relative", "--no-renames", "HEAD", "--", "."], hunchDir);
  const others = gitRawSafeIsolated(["ls-files", "--others", "-z", "--exclude-standard", "--", "."], hunchDir);
  if (diff === null || others === null) return null;
  return { all: memoryPathsOfNul([diff, others]), untracked: new Set(memoryPathsOfNul([others])) };
}

/** Whether a commit Hunch makes or adds to leaves config.json out: a person changed it (ownConfigChange).
 *  A project's very first commit takes it: nobody has another one yet. */
export function leavesConfigOut(hunchDir: string): boolean {
  if (!existsSync(join(hunchDir, "config.json"))) return false;
  const committed = gitRawSafeIsolated(["show", "HEAD:./config.json"], hunchDir);
  return !ownConfigChange(hunchDir, committed) && (committed !== null || gitRawSafeIsolated(["rev-parse", "--verify", "--quiet", "HEAD"], hunchDir) !== null);
}

/** Tracked files removed from the worktree and not staged as a deletion (index vs worktree),
 *  relative to `hunchDir`; memory files only. Null when git cannot answer. */
export function hunchDirUnstagedDeletions(hunchDir: string): string[] | null {
  const out = gitRawSafeIsolated(["diff", "--name-only", "-z", "--relative", "--no-renames", "--diff-filter=D", "--", "."], hunchDir);
  return out === null ? null : memoryPathsOfNul([out]);
}

function memoryPathsOfNul(outputs: string[]): string[] {
  const paths = outputs.flatMap((out) => out.split("\0")).map((raw) => raw.replace(/\\/g, "/"))
    .filter((path) => path !== "" && path !== "local.json" && !isDerivedStoreArtifact(path));
  return [...new Set(paths)];
}

function memoryPathsOf(outputs: string[]): string[] {
  const paths = outputs.flatMap((out) => out.split("\n")).map((raw) => raw.trim().replace(/\\/g, "/"))
    .filter((path) => path !== "" && path !== "local.json" && !isDerivedStoreArtifact(path));
  return [...new Set(paths)];
}

/** The state files git writes while it is replaying history. `git rev-parse --git-path`
 *  resolves each against THIS worktree's private git dir (a linked worktree keeps its own
 *  rebase-merge/MERGE_HEAD), so a rebase in one worktree never reads as one in another. */
const UNSETTLED_HEAD_PATHS = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG"] as const;

/** Whether HEAD is somewhere a write must not land: mid rebase/merge/cherry-pick/revert/bisect
 *  ("git-operation-in-progress", which wins when both hold), or detached ("detached-head").
 *  null when HEAD is a settled branch — and also when git cannot answer at all (not a repo,
 *  git missing), so a caller keeps its pre-existing behavior rather than failing closed. */
export function gitHeadUnsettled(cwd: string): "git-operation-in-progress" | "detached-head" | null {
  // One spawn: `git rev-parse --git-path a --git-path b …` prints one line per path.
  const out = gitSafe(["rev-parse", ...UNSETTLED_HEAD_PATHS.flatMap((p) => ["--git-path", p])], cwd);
  if (!out) return null; // git could not answer (not a repo) — fail open
  const paths = out.split("\n").map((p) => p.trim()).filter(Boolean);
  if (paths.length !== UNSETTLED_HEAD_PATHS.length) return null;
  if (paths.some((p) => existsSync(isAbsolute(p) ? p : resolve(cwd, p)))) return "git-operation-in-progress";
  // `git symbolic-ref -q HEAD` exits non-zero exactly when HEAD is detached.
  return gitSafe(["symbolic-ref", "-q", "HEAD"], cwd) ? null : "detached-head";
}

/** Files changed in a single commit. `--root` makes the initial commit (which
 *  has no parent) report its files as additions instead of returning nothing. */
export function commitFiles(sha: string, cwd: string): string[] {
  return nulPaths(gitOutputOrNull(commitFilesArgs(sha), cwd));
}
const commitFilesArgs = (sha: string): string[] => ["-c", "core.quotePath=false", "diff-tree", "--no-commit-id", "--name-only", "-z", "-r", "--root", sha];

/** Raw `git log` over `.hunch/`, paired with parseMemoryLog — the memory-move
 *  timeline (each commit that changed the graph). Newest first; empty on any error
 *  (no repo / no history), so the caller degrades to an empty timeline. `pathspecs`
 *  narrows it (e.g. to the record directories); paths print relative to `root`. */
export function gitMemoryLog(root: string, limit = 200, pathspecs: readonly string[] = [".hunch/"]): string {
  return gitSafe(
    ["log", `--max-count=${limit}`, "--no-color", "--relative", `--format=${MEMLOG_FORMAT}`, "--name-status", "--", ...pathspecs],
    root,
  );
}

/** The diff of a single commit restricted to `.hunch/` — what one memory move
 *  actually changed, for the click-through popup. Empty on error. */
export function memoryMoveDiff(sha: string, root: string): string {
  return gitSafe(["show", "--no-color", "--format=%H%n%an%n%cI%n%s%n", sha, "--", ".hunch/"], root);
}

/** Push the current branch to its remote (the "approve-to-push" step — public
 *  memory rides the repo, so this is a plain branch push). Returns true on success;
 *  false when there is no upstream / offline / not a repo. */
export function pushCurrentBranch(root: string): boolean {
  try {
    // Bounded so an unreachable remote can't hang the caller, and a timeout
    // kills git's whole tree, not just the root (#498).
    boundedExecFileSync("git", ["-C", root, "push"], { stdout: "ignore", timeout: BRANCH_PUSH_TIMEOUT_MS });
    return true;
  } catch {
    return false;
  }
}

const REVERTABLE_RECORD_DIRS = new Set([
  "components",
  "edges",
  "symbols",
  "decisions",
  "bugs",
  "constraints",
  "runbooks",
  "evidence",
  "corpora",
  "policies",
  "proofs",
  "plans",
  "dispositions",
  "shadow",
]);

const REVERTABLE_AUXILIARY_PATHS = new Set([
  ".hunch/manifest.json",
  ".hunch/config.json",
]);

const PARTIALLY_MANAGED_GROUNDING_PATHS = new Set([
  "AGENTS.md",
  "CLAUDE.md",
  ".github/copilot-instructions.md",
]);

const FULLY_MANAGED_GROUNDING_PATHS = new Set([
  ".cursor/rules/hunch.mdc",
  ".windsurf/rules/hunch.md",
]);

const HUNCH_GROUNDING_START = Buffer.from("<!-- HUNCH:START — auto-generated, do not edit by hand -->", "utf8");
const HUNCH_GROUNDING_END = Buffer.from("<!-- HUNCH:END -->", "utf8");
const HUNCH_GROUNDING_SENTINEL = Buffer.from("\0HUNCH-MANAGED-REGION\0", "utf8");
const MAX_REVERT_GROUNDING_BYTES = 8 * 1024 * 1024;
const REVERT_TRANSFORM_ATTRIBUTES = ["filter", "working-tree-encoding", "ident", "eol", "text", "crlf", "merge"];

type RegularBlob = { mode: "100644" | "100755"; oid: string };

function revertGitEnv(): NodeJS.ProcessEnv {
  const env = foreignRepoEnv(process.env);
  // A local refs/replace entry can make a safe-looking SHA behave like an
  // entirely different commit. Every inspection and the revert itself must see
  // the literal object graph the user named.
  env.GIT_NO_REPLACE_OBJECTS = "1";
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_ATTR_NOSYSTEM = "1";
  return env;
}

function revertGitRaw(args: string[], root: string, env: NodeJS.ProcessEnv): string | null {
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 5_000,
    });
  } catch {
    return null;
  }
}

function revertGit(args: string[], root: string, env: NodeJS.ProcessEnv): string {
  return revertGitRaw(args, root, env)?.trim() ?? "";
}

function regularBlobAt(ref: string, path: string, root: string, env: NodeJS.ProcessEnv): RegularBlob | null {
  const raw = revertGitRaw(["ls-tree", "-z", ref, "--", path], root, env);
  if (raw == null) return null;
  const tab = raw.indexOf("\t");
  if (tab < 0 || raw.slice(tab + 1) !== `${path}\0`) return null;
  const header = raw.slice(0, tab).match(/^(100644|100755) blob ([a-f0-9]{40,64})$/i);
  return header ? { mode: header[1] as RegularBlob["mode"], oid: header[2]! } : null;
}

function blobBytes(oid: string, root: string, env: NodeJS.ProcessEnv): Buffer | null {
  try {
    return execFileSync("git", ["-C", root, "cat-file", "blob", oid], {
      maxBuffer: MAX_REVERT_GROUNDING_BYTES,
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 5_000,
    });
  } catch {
    return null;
  }
}

/** Preserve every byte outside Hunch's one well-formed managed region. These
 * documents contain user/team instructions too; reverting a capture must never
 * roll those bytes back merely because the same commit refreshed Hunch counts. */
function groundingEnvelope(blob: Buffer): Buffer | null {
  const start = blob.indexOf(HUNCH_GROUNDING_START);
  if (start < 0 || blob.indexOf(HUNCH_GROUNDING_START, start + HUNCH_GROUNDING_START.length) >= 0) return null;
  const end = blob.indexOf(HUNCH_GROUNDING_END, start + HUNCH_GROUNDING_START.length);
  if (end < 0 || blob.indexOf(HUNCH_GROUNDING_END, end + HUNCH_GROUNDING_END.length) >= 0) return null;
  return Buffer.concat([
    blob.subarray(0, start),
    HUNCH_GROUNDING_SENTINEL,
    blob.subarray(end + HUNCH_GROUNDING_END.length),
  ]);
}

function onlyManagedGroundingChanged(
  before: RegularBlob,
  after: RegularBlob,
  root: string,
  env: NodeJS.ProcessEnv,
): boolean {
  if (before.mode !== after.mode) return false;
  const beforeBytes = blobBytes(before.oid, root, env);
  const afterBytes = blobBytes(after.oid, root, env);
  if (!beforeBytes || !afterBytes) return false;
  const beforeEnvelope = groundingEnvelope(beforeBytes);
  const afterEnvelope = groundingEnvelope(afterBytes);
  return !!beforeEnvelope && !!afterEnvelope && beforeEnvelope.equals(afterEnvelope);
}

/** The bytes outside the managed region, with a UTF-8 BOM dropped and CRLF or a
 * lone CR turned into LF: a commit that only re-wrote a doc's EOLs alongside a
 * count refresh is still Hunch's own output, not a human edit. Compared as bytes,
 * never decoded, so two different non-UTF-8 texts can never compare equal. */
function groundingAuthoredBytes(blob: Buffer): Buffer | null {
  const envelope = groundingEnvelope(blob);
  if (!envelope) return null;
  const start = envelope[0] === 0xef && envelope[1] === 0xbb && envelope[2] === 0xbf ? 3 : 0;
  const out = Buffer.alloc(envelope.length - start);
  let n = 0;
  for (let i = start; i < envelope.length; i++) {
    const byte = envelope[i]!;
    if (byte === 0x0d) {
      out[n++] = 0x0a;
      if (envelope[i + 1] === 0x0a) i++;
    } else out[n++] = byte;
  }
  return out.subarray(0, n);
}

/** Whether two versions of a doc Hunch writes to differ only in Hunch's own block (or in line endings). */
export function onlyHunchBlockDiffers(before: Buffer, after: Buffer): boolean {
  const a = groundingAuthoredBytes(before), b = groundingAuthoredBytes(after);
  return !!a && !!b && a.equals(b);
}

const GROUNDING_PATHS = [...FULLY_MANAGED_GROUNDING_PATHS, ...PARTIALLY_MANAGED_GROUNDING_PATHS];

/** A doc Hunch writes to, by its path from the git top-level. */
export const isGroundingPath = (file: string): boolean => GROUNDING_PATHS.some((g) => file === g || file.endsWith(`/${g}`));

/** Does commit `sha` change only Hunch-generated grounding output (issue #658)?
 * True when every changed path is a fully generated rules file, or a partially
 * managed doc (AGENTS.md, CLAUDE.md, copilot instructions) whose bytes outside the
 * one HUNCH:START…END region are unchanged up to line endings. Any other path, a
 * deletion, a mode change, or an unreadable blob answers false: a human edit to the
 * authored part of AGENTS.md stays a capture candidate. `files` are relative to the
 * git top-level (as diff-tree prints them); the grounding docs live at the Hunch
 * root, which may be a subdirectory. */
export function commitOnlyRefreshesGrounding(sha: string, files: readonly string[], root: string): boolean {
  // Cheap screen first: almost every commit has some other path, and must not pay a git spawn.
  if (!files.length || !files.every(isGroundingPath)) return false;
  const env = revertGitEnv();
  const prefix = revertGit(["rev-parse", "--show-prefix"], root, env);
  const rel = files.map((f) => (f.startsWith(prefix) ? f.slice(prefix.length) : null));
  if (rel.some((f) => f === null || !GROUNDING_PATHS.includes(f))) return false;
  const parent = revertGit(["rev-parse", "--verify", "--quiet", `${sha}^1^{commit}`], root, env);
  for (const path of rel as string[]) {
    const after = regularBlobAt(sha, path, root, env);
    if (!after) return false; // deleted, symlink, submodule, or unreadable
    if (FULLY_MANAGED_GROUNDING_PATHS.has(path)) continue;
    if (!PARTIALLY_MANAGED_GROUNDING_PATHS.has(path) || !parent) return false;
    const before = regularBlobAt(parent, path, root, env);
    if (!before || before.mode !== after.mode) return false;
    const beforeBytes = blobBytes(before.oid, root, env);
    const afterBytes = blobBytes(after.oid, root, env);
    if (!beforeBytes || !afterBytes) return false;
    const beforeAuthored = groundingAuthoredBytes(beforeBytes);
    const afterAuthored = groundingAuthoredBytes(afterBytes);
    if (!beforeAuthored || !afterAuthored || !beforeAuthored.equals(afterAuthored)) return false;
  }
  return true;
}

function hunchJsonKind(path: string): "record" | "auxiliary" | null {
  if (REVERTABLE_AUXILIARY_PATHS.has(path)) return "auxiliary";
  const match = path.match(/^\.hunch\/([^/]+)\/([A-Za-z0-9][A-Za-z0-9._-]*\.json)$/);
  if (!match || !REVERTABLE_RECORD_DIRS.has(match[1]!)) return null;
  if ((match[1] === "symbols" || match[1] === "edges") && match[2] !== "index.json") return null;
  return "record";
}

function pathsHaveTransformAttributes(paths: string[], root: string, env: NodeJS.ProcessEnv): boolean {
  if (!paths.length) return false;
  const raw = revertGitRaw(["check-attr", "-z", ...REVERT_TRANSFORM_ATTRIBUTES, "--", ...paths], root, env);
  if (raw == null) return true;
  const fields = raw.split("\0");
  if (fields.at(-1) === "") fields.pop();
  if (fields.length !== paths.length * REVERT_TRANSFORM_ATTRIBUTES.length * 3) return true;
  for (let index = 0; index < fields.length; index += 3) {
    const attribute = fields[index + 1];
    const value = fields[index + 2];
    if (!attribute || value == null || !REVERT_TRANSFORM_ATTRIBUTES.includes(attribute)) return true;
    if (value !== "unspecified" && value !== "unset") return true;
  }
  return false;
}

/** Is `sha` one exact, append-only public Hunch move that can be safely
 * reverted? The timeline is selected with a `.hunch/` pathspec, so a mixed
 * code+memory commit also appears there; validate the complete commit before
 * allowing `git revert` to touch the checkout. */
function revertableMemoryMove(sha: string, root: string): { commit: string; paths: string[] } | null {
  const env = revertGitEnv();
  // Accept an exact hexadecimal object id/unique abbreviation only. Resolving
  // HEAD, a branch, a rev expression, or an option-like string is outside the
  // CLI's `<sha>` contract and would make the selected target mutable/ambiguous.
  if (!/^[a-f0-9]{7,64}$/i.test(sha)) return null;
  const commit = revertGit(["rev-parse", "--verify", "--quiet", `${sha}^{commit}`], root, env);
  if (!/^[a-f0-9]{40,64}$/i.test(commit)) return null;

  // Revert is allowed only from a pristine checkout/index. Include untracked
  // paths: a successful revert followed by a later broad user commit must not
  // accidentally publish pre-existing local bytes as part of the undo.
  if (revertGitRaw(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root, env) !== "") return null;

  const row = revertGit(["rev-list", "--parents", "-n", "1", commit], root, env)
    .split(/\s+/)
    .filter(Boolean);
  if (row[0] !== commit || row.length > 2) return null; // unknown or merge commit
  const parent = row[1] ?? null;
  try {
    execFileSync("git", ["-C", root, "merge-base", "--is-ancestor", commit, "HEAD"], { stdio: "ignore", env, timeout: 5_000 });
  } catch {
    return null; // never apply an unrelated/unpublished history fragment
  }

  const raw = revertGitRaw(["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-z", commit], root, env);
  if (raw == null) return null;
  const fields = raw.split("\0").filter((field) => field !== "");
  let sawMemoryRecord = false;
  const paths: string[] = [];
  for (let index = 0; index < fields.length;) {
    const status = fields[index++]!;
    // A legitimate automatic memory move has exactly add/modify entries.
    // Deletions, renames, copies, type changes, and unknown status codes need a
    // future tombstone-aware protocol rather than an unrestricted Git revert.
    if (status !== "A" && status !== "M") return null;
    const path = fields[index++];
    if (!path) return null;
    paths.push(path);
    const parts = path.split("/");
    if (parts.some((part) => !part || part === "." || part === "..")) return null;
    const after = regularBlobAt(commit, path, root, env);
    if (!after) return null;
    const before = status === "M" && parent ? regularBlobAt(parent, path, root, env) : null;
    if (status === "M" && !before) return null;

    const memoryKind = hunchJsonKind(path);
    if (memoryKind) {
      sawMemoryRecord ||= memoryKind === "record";
      continue;
    }
    if (FULLY_MANAGED_GROUNDING_PATHS.has(path)) continue;
    if (PARTIALLY_MANAGED_GROUNDING_PATHS.has(path)) {
      // Newly-created partially managed docs can contain arbitrary user prose
      // outside the Hunch block. Only a proven managed-region refresh is safe.
      if (status !== "M" || !before || !onlyManagedGroundingChanged(before, after, root, env)) return null;
      continue;
    }
    return null;
  }
  // Manifest/config and grounding are auxiliary to a real graph mutation; they
  // can never make a routing-only or generated-doc-only commit revertable.
  if (!sawMemoryRecord || pathsHaveTransformAttributes(paths, root, env)) return null;
  return { commit, paths };
}

/** Revert one validated memory-only move locally (no push). Returns true on
 * success. Unsafe targets are refused before mutation; a conflicting revert is
 * aborted so the working tree is never left half-reverted. */
export function revertMemoryMove(sha: string, root: string): boolean {
  const target = revertableMemoryMove(sha, root);
  if (!target) return false;
  const env = revertGitEnv();
  try {
    // Recheck the clean boundary after target inspection to narrow the race
    // between validation and Git taking its own index lock.
    if (revertGitRaw(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root, env) !== "") return false;
    if (pathsHaveTransformAttributes(target.paths, root, env)) return false;
    const hooksDir = disabledHooksDir(root);
    if (!hooksDir) return false;
    execFileSync("git", [
      "-C", root,
      "-c", `core.hooksPath=${hooksDir}`,
      "-c", "commit.gpgsign=false",
      "-c", "core.autocrlf=false",
      "-c", "core.eol=lf",
      "-c", "core.safecrlf=false",
      "revert", "--no-edit", "--no-gpg-sign", target.commit,
    ], { stdio: "ignore", env, timeout: 15_000 });
    return true;
  } catch {
    try {
      execFileSync("git", [
        "-C", root,
        "-c", "commit.gpgsign=false",
        "-c", "core.autocrlf=false",
        "-c", "core.eol=lf",
        "-c", "core.safecrlf=false",
        "revert", "--abort",
      ], { stdio: "ignore", env, timeout: 5_000 });
    } catch { /* nothing to abort */ }
    return false;
  }
}

/** Full metadata + changed files for a commit. */
export function commitMeta(sha: string, cwd: string): CommitMeta | null {
  const raw = gitSafe(["show", "-s", "--format=%H%x1f%h%x1f%s%x1f%b%x1f%an%x1f%aI", sha], cwd);
  if (!raw) return null;
  const [full = "", short = "", subject = "", body = "", author = "", date = ""] = raw.split("\x1f");
  return { sha: full, shortSha: short, subject, body, author, date, files: commitFiles(sha, cwd) };
}

/** Subject and body of each commit this clone has, keyed as asked. */
export function commitMessages(shas: readonly string[], cwd: string): Map<string, { subject: string; body: string }> {
  const out = new Map<string, { subject: string; body: string }>();
  const wanted = [...new Set(shas)].filter((s) => /^[0-9a-f]{7,64}$/i.test(s));
  for (let i = 0; i < wanted.length; i += 200) {
    const batch = wanted.slice(i, i + 200);
    const raw = gitSafe(["log", "--no-walk=unsorted", "--ignore-missing", "--no-show-signature", "--format=%H%x1f%s%x1f%b%x1e", ...batch, "--"], cwd);
    for (const row of raw.split("\x1e")) {
      const [full = "", subject = "", body = ""] = row.replace(/^\n/, "").split("\x1f");
      if (full) for (const sha of batch) if (full.startsWith(sha.toLowerCase())) out.set(sha, { subject, body });
    }
  }
  return out;
}

/** The commits of these refs since `after` (ms) whose message holds one of the patterns, newest first. */
export function commitsSaying(patterns: readonly string[], after: number, refs: readonly string[], cwd: string): { sha: string; at: number; subject: string; body: string }[] {
  const raw = gitSafe(["log", "--topo-order", "--no-show-signature", "-E", ...patterns.map((p) => `--grep=${p}`), ...since(after), "--format=%H%x1f%ct%x1f%s%x1f%b%x1e", ...refs, "--"], cwd);
  return raw.split("\x1e").flatMap((row) => {
    const [sha = "", at = "", subject = "", body = ""] = row.replace(/^\n/, "").split("\x1f");
    return sha ? [{ sha, at: Number(at) * 1000, subject, body }] : [];
  });
}
const since = (after: number): string[] => (after > 0 ? [`--since=${Math.floor(after / 1000) - 1}`] : []);

/** The last commits that touched this file, newest first. */
export const commitsOf = (file: string, max: number, cwd: string): string[] =>
  gitSafe(["log", `-${max}`, "--format=%H", "--", file], cwd).split("\n").filter(Boolean);

/** File -> when a commit last changed it (ms), for these files and folders and only after `after`. */
export function changedSince(files: readonly string[], after: number, cwd: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!files.length) return out;
  const raw = gitRawSafeIsolated(["--literal-pathspecs", "log", ...since(after), "--no-renames", "--name-only", "-z", "--format=%x01%ct", "--", ...files], cwd) ?? "";
  for (const entry of raw.split("\x01").slice(1)) {
    const [at = "", ...names] = entry.split(/[\0\n]+/).filter(Boolean);
    for (const f of names) out.set(f, Math.max(out.get(f) ?? 0, Number(at) * 1000));
  }
  return out;
}

export interface CommitFileChange {
  status: "added" | "modified" | "deleted" | "renamed" | "copied";
  before: string | null;
  after: string | null;
}

/** First-parent and exact blob seams for deterministic before/after analysis.
 * They never check out a ref or mutate the active worktree. */
export function firstParent(sha: string, cwd: string): string | null {
  const row = gitSafe(["rev-list", "--parents", "-n", "1", sha], cwd);
  const parts = row.split(/\s+/).filter(Boolean);
  return parts.length > 1 ? parts[1]! : null;
}

export function fileAtRef(ref: string, file: string, cwd: string): string | null {
  return gitRawSafe(["show", `${ref}:${file}`], cwd);
}

/** How each of these files begins at a commit (at its parent when the commit deleted it). */
export function headsAt(ref: string, files: readonly string[], cwd: string): Map<string, string> {
  return new Map(files.map((file) => [file, (fileAtRef(ref, file, cwd) ?? fileAtRef(`${ref}^`, file, cwd) ?? "").slice(0, 600)] as const));
}

/** What a commit changed in a notebook's own cells, as a diff's body; "" when only outputs, counts or metadata moved. */
export function notebookChange(ref: string, file: string, cwd: string): string {
  const cells = (at: string): string[] => (notebookSource(fileAtRef(at, file, cwd) ?? "") ?? "").split("\n");
  const was = cells(`${ref}^`), is = cells(ref);
  let head = 0, tail = 0;
  while (head < was.length && head < is.length && was[head] === is[head]) head++;
  while (tail < was.length - head && tail < is.length - head && was.at(-1 - tail) === is.at(-1 - tail)) tail++;
  const gone = was.slice(head, was.length - tail), come = is.slice(head, is.length - tail);
  return gone.length || come.length ? `@@ -${head + 1},${gone.length} +${head + 1},${come.length} @@\n${[...gone.map((l) => `-${l}`), ...come.map((l) => `+${l}`)].join("\n")}\n` : "";
}

/** The files that still use each of these names, as a whole word, at a commit. Null when git could not tell. */
export function filesNaming(ref: string, names: readonly string[], cwd: string): Map<string, Set<string>> | null {
  const out = new Map<string, Set<string>>(names.map((name) => [name, new Set<string>()]));
  if (!names.length) return out;
  try {
    const text = execFileSync("git", ["-C", cwd, "-c", "core.quotePath=false", "-c", "grep.lineNumber=false", "-c", "grep.column=false", "grep", "-IowzF", "--no-color", "--full-name", ...names.flatMap((name) => ["-e", name]), ref, "--"],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] });
    for (const line of text.split("\n")) {
      const cut = line.indexOf("\0");
      if (cut > 0) out.get(line.slice(cut + 1))?.add(line.slice(ref.length + 1, cut));
    }
    return out;
  } catch (error) {
    return (error as { status?: number }).status === 1 ? out : null; // 1: no match anywhere
  }
}

/** Name-status records for one commit, rename-aware and NUL-delimited so paths
 * with whitespace cannot corrupt the parser. */
export function commitChanges(sha: string, cwd: string): CommitFileChange[] {
  const raw = gitRawSafe(["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-M", "-z", sha], cwd);
  if (raw == null) return [];
  const fields = raw.split("\0").filter((v) => v !== "");
  const out: CommitFileChange[] = [];
  for (let i = 0; i < fields.length;) {
    const code = fields[i++]!;
    const kind = code[0];
    if (kind === "R" || kind === "C") {
      const before = fields[i++] ?? null;
      const after = fields[i++] ?? null;
      if (before && after) out.push({ status: kind === "R" ? "renamed" : "copied", before, after });
      continue;
    }
    const file = fields[i++] ?? null;
    if (!file) continue;
    if (kind === "A") out.push({ status: "added", before: null, after: file });
    else if (kind === "D") out.push({ status: "deleted", before: file, after: null });
    else out.push({ status: "modified", before: file, after: file });
  }
  return out;
}

export interface CommitCandidate {
  sha: string;
  files: string[];
}

/** Default cap on commits the range walk inspects: insurance against an unbounded
 *  background hook run when a pull brings in hundreds of commits. */
const DEFAULT_RANGE_CAP = 500;

/** Commits in `oldRef..newRef` (most recent `maxCount`, oldest first), each with the
 *  non-deleted paths it touched. Squash-merge provenance repair reads this. A git
 *  failure yields []. */
export function mergeRangeChanges(oldRef: string, newRef: string, cwd: string, maxCount = DEFAULT_RANGE_CAP): CommitCandidate[] {
  const raw = gitSafe(["rev-list", "--abbrev-commit", `--max-count=${maxCount}`, `${oldRef}..${newRef}`], cwd);
  if (!raw) return [];
  const shas = raw.split("\n").map((s) => s.trim()).filter(Boolean).reverse();
  return shas.map((sha) => ({
    sha,
    files: commitChanges(sha, cwd)
      .filter((c) => c.status !== "deleted")
      .map((c) => c.after ?? c.before)
      .filter((f): f is string => !!f),
  }));
}

const HEX_COMMIT_RE = /^[0-9a-f]{7,64}$/i;

/** The changed lines of each commit in `git log -p` output, as `+text` / `-text` per file.
 *  Spacing is evened out, and lines too short to tell one change from another are left out. */
function changedLinesByCommit(log: string): Map<string, Map<string, Set<string>>> {
  const out = new Map<string, Map<string, Set<string>>>();
  let commit: Map<string, Set<string>> | null = null, file = "", header = false;
  for (const line of log.split("\n")) {
    if (line.startsWith("\x1e")) { out.set(line.slice(1).trim(), commit = new Map()); header = true; continue; }
    if (line.startsWith("diff --git ")) { header = true; file = line; continue; }
    if (line.startsWith("@@")) { header = false; continue; }
    if (header || !commit || (line[0] !== "+" && line[0] !== "-")) continue;
    const text = line.slice(1).replace(/\s+/g, " ").trim();
    if (text.length < 4) continue;
    let lines = commit.get(file);
    if (!lines) commit.set(file, lines = new Set());
    lines.add(line[0] + text);
  }
  return out;
}

/** Below this share of a commit's changed lines, another commit is not where it went. A squash of a
 *  branch keeps most of each commit's lines; a commit that only touches the same files keeps almost none. */
const CARRIES_SHARE = 0.5;

/** The commits of `tip`'s own history that carry most of what `sha` changed, since the two parted.
 *  File names alone can't say that: files like README.md are changed by many commits. Null when git
 *  can't tell (no shared history, a commit that is gone, too much to read). */
export function commitsCarrying(sha: string, tip: string, cwd: string): string[] | null {
  const log = ["-c", "core.quotePath=true", "log", "-p", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--format=%x1e%h"];
  try {
    // A shallow clone lacks commits that may fit just as well.
    if (!HEX_COMMIT_RE.test(sha) || !isCompleteRepo(cwd)) return null;
    const opts = { cwd, encoding: "utf8" as const, timeout: 30_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] as ["ignore", "pipe", "ignore"] };
    const base = execFileSync("git", ["merge-base", sha, tip], opts).trim();
    const own = [...changedLinesByCommit(execFileSync("git", [...log, "--no-walk", sha, "--"], opts)).values()][0];
    const total = [...own?.values() ?? []].reduce((sum, lines) => sum + lines.size, 0);
    if (!base || !own || !total) return null;
    const files = execFileSync("git", ["diff-tree", "--root", "--no-commit-id", "--name-only", "--no-renames", "-r", "-z", sha], opts).split("\0").filter(Boolean);
    const since = execFileSync("git", ["--literal-pathspecs", ...log, "--no-merges", `${base}..${tip}`, "--", ...files], opts);
    const carrying: string[] = [];
    for (const [commit, theirs] of changedLinesByCommit(since)) {
      let kept = 0;
      for (const [file, lines] of own) for (const line of lines) if (theirs.get(file)?.has(line)) kept++;
      if (kept / total >= CARRIES_SHARE) carrying.push(commit);
    }
    return carrying;
  } catch {
    return null;
  }
}

/** Which of `shas` resolve to a commit, via one `git cat-file --batch-check`.
 *  Malformed values are dropped before the stdin lines are built (positional mapping).
 *  Returns null when git itself could not run: callers fail open. */
export function commitsExist(shas: readonly string[], cwd: string): Set<string> | null {
  if (!shas.length) return new Set();
  const valid = shas.filter((s) => HEX_COMMIT_RE.test(s));
  if (!valid.length) return new Set();
  let out: string;
  try {
    out = execFileSync("git", ["-C", cwd, "cat-file", "--batch-check"], {
      input: valid.map((s) => `${s}^{commit}`).join("\n") + "\n",
      encoding: "utf8", timeout: 10_000, stdio: ["pipe", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    return null;
  }
  const lines = out.split("\n");
  const found = new Set<string>();
  valid.forEach((sha, i) => {
    if (lines[i] !== undefined && !/\bmissing$/.test(lines[i]!.trim())) found.add(sha);
  });
  return found;
}

/** Which of these files their commit itself does not hold, as `commit:file`. Empty when git can't tell. */
export function absentInCommit(asked: readonly { commit: string; file: string }[], cwd: string): Set<string> {
  const known = asked.length ? commitsExist([...new Set(asked.map((a) => a.commit))], cwd) : null;
  const names = [...new Set(asked.filter((a) => known?.has(a.commit) && !/[\r\n]/.test(a.file)).map((a) => `${a.commit}:${a.file}`))];
  if (!names.length) return new Set();
  try {
    const out = execFileSync("git", ["-C", cwd, "cat-file", "--batch-check"], { input: `${names.join("\n")}\n`, encoding: "utf8", timeout: 10_000, stdio: ["pipe", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 }).split("\n");
    return new Set(names.filter((_, i) => / missing$/.test(out[i] ?? "")));
  } catch { return new Set(); }
}

export type CommitRepairStatus = "orphaned" | "missing" | "current" | "unresolvable" | "unknown";

/** True only when git positively answers that `cwd` is a complete (non-shallow)
 *  repository. Any error or a shallow clone is false. */
export function isCompleteRepo(cwd: string): boolean {
  try {
    return execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5_000 }).trim() === "false";
  } catch {
    return false;
  }
}

/** True only when NO object in the repository has `commit` as a prefix. A failing
 *  `cat-file -e` alone can't say that: a stored abbreviation (`%h`) that has become
 *  ambiguous as the repo grew fails the same way while its commit is still present. */
function objectAbsent(commit: string, cwd: string): boolean {
  try {
    const opts = { cwd, encoding: "utf8" as const, stdio: ["ignore", "pipe", "ignore"] as ["ignore", "pipe", "ignore"], timeout: 5_000 };
    // Longer than this repo's object names can't name an object: not "absent", just invalid.
    const format = execFileSync("git", ["rev-parse", "--show-object-format"], opts).trim();
    if (commit.length > (format === "sha256" ? 64 : 40)) return false;
    return execFileSync("git", ["rev-parse", `--disambiguate=${commit}`], opts).trim() === "";
  } catch {
    return false;
  }
}

/** Whether `commit` is reachable from `ref`. Never collapses "no" and "error": only
 *  "orphaned" (and, with a recorded patch-id, "missing") is repair-eligible. A
 *  missing or non-directory cwd is "unresolvable". "missing" means the commit
 *  object is absent from a COMPLETE (non-shallow) clone: all of HEAD's history is
 *  present there, so an absent commit cannot be its ancestor — it was rewritten
 *  away (rebase/merge queue/squash) and then gc'd or never fetched. A shallow
 *  clone can't tell that apart from "older than the depth", so it stays
 *  "unresolvable". */
export function commitRepairStatus(commit: string, ref: string, cwd: string, opts2: { probeMissing?: boolean } = {}): CommitRepairStatus {
  if (!HEX_COMMIT_RE.test(commit)) return "unresolvable";
  const opts = { cwd, stdio: "ignore" as const, timeout: 5_000 };
  try {
    execFileSync("git", ["cat-file", "-e", `${commit}^{commit}`], opts);
  } catch (e) {
    const err = e as { status?: unknown; code?: unknown };
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return "unresolvable";
    if (typeof err.status === "number") return opts2.probeMissing !== false && isCompleteRepo(cwd) && objectAbsent(commit, cwd) ? "missing" : "unresolvable";
    return "unknown";
  }
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", commit, ref], opts);
    return "current";
  } catch (e) {
    return (e as { status?: unknown }).status === 1 ? "orphaned" : "unknown";
  }
}

/** commitRepairStatus against several tips: "orphaned" only when NO ref
 *  reaches the commit. A historical `--range old..new` must not make a commit
 *  that HEAD still reaches look orphaned just because it is newer than `new`
 *  (#450). The first non-orphaned answer wins, so "unknown" is never upgraded. */
export function commitRepairStatusAgainst(commit: string, refs: readonly string[], cwd: string, opts2: { probeMissing?: boolean } = {}): CommitRepairStatus {
  for (const ref of new Set(refs)) {
    const status = commitRepairStatus(commit, ref, cwd, opts2);
    if (status !== "orphaned") return status;
  }
  return "orphaned";
}

/** `git patch-id --stable` of each commit, keyed by the sha exactly as given
 *  (full or abbreviated). Diff shape is pinned (-U3, no inter-hunk context,
 *  myers, indent heuristic, short submodule form, a/ b/ prefixes, quoted paths,
 *  no color, blank context kept, GIT_DIFF_OPTS ignored) so a
 *  patch-id recorded on one machine compares equal on another under the diff
 *  configs known to change it. A merge or empty commit, an unknown sha, or any git failure leaves
 *  no entry: a missing patch-id is never a match. One `git log` + one
 *  `git patch-id` process for all of them. */
export function commitPatchIds(shas: readonly string[], cwd: string): Map<string, string> {
  const out = new Map<string, string>();
  // Only shas that resolve: one unknown sha (a withheld queue entry) would make `git log`
  // fail outright and drop every patch-id. Fed on stdin, so no argv length limit applies.
  const exists = commitsExist([...new Set(shas)], cwd);
  const valid = exists ? [...exists] : [];
  if (!valid.length) return out;
  let ids: string;
  const env = { ...process.env };
  delete env.GIT_DIFF_OPTS; // its -u<n> would override the pinned -U3 and change the patch-id
  try {
    const log = execFileSync("git", ["-c", "core.quotePath=true", "-c", "diff.suppressBlankEmpty=false", "-C", cwd, "log", "--stdin", "--no-walk=unsorted", "--format=%H", "-p", "--no-merges", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "-U3", "--inter-hunk-context=0", "--diff-algorithm=myers", "--no-color", "--indent-heuristic", "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/", "--"],
      { env, input: valid.join("\n") + "\n", maxBuffer: 256 * 1024 * 1024, timeout: 30_000, stdio: ["pipe", "pipe", "ignore"] });
    if (!log.byteLength) return out;
    ids = execFileSync("git", ["-C", cwd, "patch-id", "--stable"], { input: log, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 30_000, stdio: ["pipe", "pipe", "ignore"] });
  } catch {
    return out;
  }
  for (const line of ids.split("\n")) {
    const [patchId = "", commit = ""] = line.trim().split(/\s+/);
    if (!/^[0-9a-f]{40,64}$/.test(patchId)) continue;
    for (const sha of valid) if (commit.startsWith(sha.toLowerCase())) out.set(sha, patchId);
  }
  return out;
}

/** Machine-generated paths that carry no design "why" — lockfiles, build output,
 *  vendored deps, snapshots, source maps. Excluded from synthesis diffs via git
 *  pathspec BEFORE git assembles/orders the patch: a huge lockfile sorts ahead of
 *  src/ alphabetically and would otherwise eat the byte budget and truncate the
 *  real code change away. Exclude-only pathspecs are valid; `**` (glob magic)
 *  matches across directories AND at the repo root. (`*.lock` covers yarn / cargo
 *  / poetry / composer / Gemfile lockfiles.) */
const DIFF_NOISE = [
  ":(exclude,glob)**/package-lock.json",
  ":(exclude,glob)**/npm-shrinkwrap.json",
  ":(exclude,glob)**/pnpm-lock.yaml",
  ":(exclude,glob)**/go.sum",
  ":(exclude,glob)**/*.lock",
  ":(exclude,glob)**/dist/**",
  ":(exclude,glob)**/build/**",
  ":(exclude,glob)**/out/**",
  ":(exclude,glob)**/coverage/**",
  ":(exclude,glob)**/.next/**",
  ":(exclude,glob)**/node_modules/**",
  ":(exclude,glob)**/vendor/**",
  // the Hunch's OWN machine-generated records — re-synthesizing a commit that
  // wrote them would be circular noise, and they're large (JSON per record).
  ":(exclude,glob)**/.hunch/**",
  ":(exclude,glob)**/*.min.js",
  ":(exclude,glob)**/*.map",
  ":(exclude,glob)**/*.snap",
  ":(exclude,glob)**/__snapshots__/**",
  ":(exclude,glob)**/*.generated.*",
];

/** Byte budget for a diff embedded in a SYNTHESIS prompt. Gates never use it: a
 *  constraint check over a prefix of a change would read every file past the
 *  cutoff as "no added lines" and pass it. */
export const SYNTHESIS_DIFF_BUDGET = 60_000;

function capDiff(out: string, maxBytes: number): string {
  return out.length > maxBytes ? out.slice(0, maxBytes) + `\n${DIFF_TRUNCATED_LINE}` : out;
}

/** Output ceiling for a gating diff. Past it git's output cannot be captured; the
 *  diff is then reported incomplete and the gate fails closed (dec_20db57c576). */
const GATE_DIFF_MAX_BUFFER = 256 * 1024 * 1024;

/** Pinned so user/repo config cannot change what the diff parser sees: literal
 *  UTF-8 paths (issue #50) and a/ b/ prefixes regardless of diff.noprefix or
 *  diff.mnemonicPrefix. */
const GATE_DIFF_FLAGS = ["-M", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=2", "--src-prefix=a/", "--dst-prefix=b/"];

/** The diff a GATE evaluates (`hunch check`, the CI Constraint Guard, merge verdict,
 *  veto, PR impact). Complete — no byte budget and no noise exclusion — or explicitly
 *  marked incomplete, so content-matched constraints fail closed instead of reading a
 *  missing hunk as "nothing added". */
export interface GateDiff extends DiffStatus {
  diff: string;
}

function gateDiff(args: string[], cwd: string, what: string): GateDiff {
  const out = gitOutputOrNull(["-c", "core.quotePath=false", ...args], cwd, GATE_DIFF_MAX_BUFFER);
  return out === null
    ? { diff: "", incomplete: `git could not produce the ${what} diff (git error, or output over ${GATE_DIFF_MAX_BUFFER / (1024 * 1024)} MB)` }
    : { diff: out };
}

/** C-quote a path the way git does when it holds `"`, `\`, or a control character,
 *  so a synthetic diff header round-trips through analyzeDiff's unquoting. */
function quoteDiffPath(path: string): string {
  if (!/["\\\x00-\x1f\x7f]/.test(path)) return path;
  const named: Record<string, string> = { '"': '\\"', "\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r" };
  let out = "";
  for (const ch of path) {
    const code = ch.charCodeAt(0);
    if (named[ch]) out += named[ch];
    else if (code < 0x20 || code === 0x7f) out += "\\" + code.toString(8).padStart(3, "0");
    else out += ch;
  }
  return `"${out}"`;
}

/** What a gate judges: one commit, a branch against a base, the working tree, or (none set) the index. */
export interface GateSource { commit?: string; base?: string; working?: boolean; head?: string }

/** The changed files of a gate, its complete diff, and what judging it needs beside the diff.
 *  Throws when git can't say what changed: a gate must never read that as "nothing changed". */
export function readGate({ commit, base, working, head = "HEAD" }: GateSource, cwd: string): { files: string[]; gate: GateDiff } {
  if (commit) {
    const files = gitOutputOrNull(commitFilesArgs(commit), cwd);
    if (files === null) throw new Error(`git could not list what commit ${commit} changed. ${FETCH_ALL}`);
    return { files: nulPaths(files), gate: { ...commitGateDiff(commit, cwd), texts: changeTexts(cwd, `${commit}^`, commit), folderGone: folderGone(cwd, commit), ...recordFileChanges(`${commit}^`, commit, `${commit}^`, cwd), signoffs: () => signoffFacts(`${commit}^`, commit, `${commit}^`, cwd) } };
  }
  if (base) {
    const start = gitSafe(["merge-base", base, head], cwd);
    const files = start ? rangeFilesOrNull(base, cwd, head) : null;
    if (files === null) throw new Error(`git could not compare ${head} with ${base}: this checkout does not hold their common history. ${FETCH_ALL}`);
    return { files, gate: { ...rangeGateDiff(base, cwd, head), texts: changeTexts(cwd, start, head), folderGone: folderGone(cwd, head), ...recordFileChanges(base, head, start, cwd), signoffs: () => signoffFacts(base, head, start, cwd) } };
  }
  if (working) return { files: workingFiles(cwd), gate: { ...workingGateDiff(cwd), texts: changeTexts(cwd, "HEAD", null), folderGone: (folder) => !existsSync(join(cwd, folder)) } };
  const staged = gitOutputOrNull(stagedFilesArgs, cwd);
  if (staged === null && isGitRepo(cwd)) throw new Error("git could not list the staged files");
  return { files: nulPaths(staged), gate: { ...stagedGateDiff(cwd), texts: changeTexts(cwd, "HEAD", ":0"), folderGone: folderGone(cwd, null) } };
}
/** Whether a commit (null: the index) has no file below a folder. */
function folderGone(cwd: string, rev: string | null): (folder: string) => boolean {
  const known = new Map<string, boolean>();
  return (folder) => {
    let is = known.get(folder);
    if (is === undefined) known.set(folder, (is = !filesUnder(folder, rev, cwd)?.length));
    return is;
  };
}
/** The files a commit (null: the index) has below a folder; null when git can't say. */
export function filesUnder(folder: string, rev: string | null, cwd: string): string[] | null {
  const args = rev === null ? ["ls-files", "--full-name", "-z", "--", `:(top,literal)${folder}`] : ["ls-tree", "-r", "-z", "--name-only", "--full-tree", rev, "--", `${folder}/`];
  const out = gitOutputOrNull(args, cwd);
  return out === null ? null : nulPaths(out);
}
const FETCH_ALL = "Fetch the full history first (git fetch --unshallow, or fetch-depth: 0 in GitHub Actions).";

/** Whole files on both sides of a change, read only when asked, many in one git call.
 *  `after` null: the working tree. */
function changeTexts(cwd: string, before: string, after: string | null): ChangeTexts {
  const side = (read: (files: string[]) => Map<string, string | null>): ((files: readonly string[]) => Map<string, string | null>) => {
    const known = new Map<string, string | null>();
    return (files) => {
      const missing = [...new Set(files)].filter((f) => !known.has(f));
      if (missing.length) for (const [f, text] of read(missing)) known.set(f, text);
      return known;
    };
  };
  let readWorking: ((file: string) => string | null) | undefined;
  // Git names changed files from the repository's top; from a folder below it, a path that isn't
  // there says nothing about the file.
  let gone: "" | null | undefined;
  return {
    before: side((files) => blobTexts(before, files, cwd)),
    after: side((files) => {
      if (after !== null) return blobTexts(after, files, cwd);
      readWorking ??= createRepoFileReader(cwd);
      const missing = (): "" | null => (gone === undefined ? (gone = isGitRepoRoot(cwd) ? "" : null) : gone);
      return new Map(files.map((f) => [f, existsSync(join(cwd, f)) ? readWorking!(f) ?? (startsBinary(join(cwd, f)) ? "\0" : null) : missing()]));
    }),
  };
}

/** Whether a file too big to read whole is binary, by the measure git uses. */
function startsBinary(path: string): boolean {
  try {
    if (!lstatSync(path).isFile()) return false;
    const fd = openSync(path, "r");
    try { const head = Buffer.alloc(8000); return head.subarray(0, readSync(fd, head, 0, 8000, 0)).includes(0); } finally { closeSync(fd); }
  } catch { return false; }
}

/** `rev:file` for many files: "" when the file isn't there, null when git could not answer. */
export function blobTexts(rev: string, files: readonly string[], cwd: string): Map<string, string | null> {
  const out = new Map<string, string | null>(files.map((f) => [f, null]));
  const asked = files.filter((f) => !/[\r\n]/.test(f));
  for (let i = 0; i < asked.length; i += 200) {
    const batch = asked.slice(i, i + 200);
    let raw: Buffer;
    try {
      raw = execFileSync("git", ["cat-file", "--batch"], { cwd, env: initiatorChildEnv(), input: batch.map((f) => `${rev}:${f}\n`).join(""), maxBuffer: GATE_DIFF_MAX_BUFFER, stdio: ["pipe", "pipe", "ignore"] });
    } catch { continue; }
    let pos = 0;
    for (const f of batch) {
      const nl = raw.indexOf(10, pos);
      if (nl < 0) break;
      const size = /^[0-9a-f]+ (\w+) (\d+)$/.exec(raw.toString("utf8", pos, nl));
      pos = nl + 1;
      if (!size) { out.set(f, ""); continue; }
      out.set(f, size[1] === "blob" ? raw.toString("utf8", pos, pos + Number(size[2])) : "");
      pos += Number(size[2]) + 1;
    }
  }
  return out;
}

const RECORD_DIRS = [".hunch/constraints/", ".hunch/decisions/", ".hunch/policies/"];
/** Record file ("constraints/con_1.json") -> its blob, at a revision. */
const recordsAt = (rev: string, cwd: string): Map<string, string> => new Map(nulPaths(gitOutputOrNull(["ls-tree", "-z", rev, "--", ...RECORD_DIRS], cwd))
  .flatMap((row) => { const m = /^\d+ blob ([0-9a-f]+)\t(?:.*\/)?([^/]+\/[^/]+\.json)$/.exec(row); return m ? [[m[2]!, m[1]!] as const] : []; }));

function schemaVersionAt(rev: string, cwd: string): number {
  try { return (JSON.parse(fileAtRef(rev, "./.hunch/manifest.json", cwd) ?? "") as { schema_version?: number }).schema_version ?? BASELINE_VERSION; }
  catch { return BASELINE_VERSION; /* a store from before the manifest */ }
}

/** See SignoffFacts. A project without a list on the base costs one look at its settings. */
function signoffFacts(base: string, head: string, start: string, cwd: string): SignoffFacts | null {
  const CONFIG = "./.hunch/config.json", list = fileAtRef(base, CONFIG, cwd);
  if (!approversIn(list)) return null;
  const by = (...args: string[]): string[] => gitSafe(["log", "--format=%H %ae", ...args], cwd).split("\n").filter(Boolean);
  const was = recordsAt(base, cwd), began = recordsAt(start, cwd), is = recordsAt(head, cwd);
  const names = [...is.keys()].filter((n) => !was.has(n) && began.get(n) !== is.get(n)), path = (n: string): string => `./.hunch/${n}`;
  const texts = blobTexts(head, names.map(path), cwd), version = names.length ? schemaVersionAt(head, cwd) : BASELINE_VERSION;
  return {
    config: { base: list, start: start === base ? list : fileAtRef(start, CONFIG, cwd), head: fileAtRef(head, CONFIG, cwd) },
    configCommits: by(`${start}..${head}`, "--", CONFIG).map((row) => {
      const [sha, email = ""] = row.split(" ");
      return { before: fileAtRef(`${sha}^`, CONFIG, cwd), after: fileAtRef(sha!, CONFIG, cwd), by: email };
    }),
    added: names.map((n) => ({ kind: n.split("/")[0]!, name: n.split("/")[1]!, base: "", head: texts.get(path(n)) ?? "", touched: true, version })),
    lastBy: (name) => by("-1", `${start}..${head}`, "--", path(name))[0]?.split(" ")[1] ?? null,
  };
}

/** The rules, decisions and policies that differ between `base` and `head`. `start`: where the
 *  change began, so a record only the base changed since is told apart from one this change touched. */
function recordFileChanges(base: string, head: string, start: string, cwd: string): Pick<DiffStatus, "rules" | "decisions" | "policies" | "baseRev"> {
  const was = recordsAt(base, cwd), is = recordsAt(head, cwd);
  const names = [...was.keys()].filter((n) => was.get(n) !== is.get(n));
  if (!names.length) return {};
  const began = start === base ? was : recordsAt(start, cwd);
  const path = (name: string): string => `./.hunch/${name}`;
  const before = blobTexts(base, names.map(path), cwd), after = blobTexts(head, names.filter((n) => is.has(n)).map(path), cwd);
  const version = schemaVersionAt(base, cwd);
  const of = (kind: string): RuleFileChange[] => names.filter((n) => n.startsWith(`${kind}/`))
    .map((n) => ({ name: n.slice(kind.length + 1), base: before.get(path(n)) ?? "", head: after.get(path(n)) ?? "", touched: began.get(n) !== is.get(n), version }));
  return { rules: of("constraints"), decisions: of("decisions"), policies: of("policies"), baseRev: base };
}

/** The files of `dirs` as they were at `rev`: path and text. */
export function filesAtRev(rev: string, dirs: readonly string[], cwd: string): Map<string, string | null> {
  const names = nulPaths(gitOutputOrNull(["ls-tree", "-r", "-z", "--name-only", rev, "--", ...dirs], cwd));
  return blobTexts(rev, names.map((n) => `./${n}`), cwd);
}

/** Complete gating diff of one commit (see GateDiff). */
export function commitGateDiff(sha: string, cwd: string): GateDiff {
  return gateDiff(["show", sha, "--format=", ...GATE_DIFF_FLAGS], cwd, `commit ${sha}`);
}

/** The unified diff for a commit, truncated to keep SYNTHESIS prompts bounded.
 *  Machine-generated noise (see DIFF_NOISE) is excluded so the model spends its
 *  budget on code that encodes intent, not on regenerated lockfiles/build output.
 *  Secret values are taken out (and put in `found`), a notebook shows its cells only.
 *  Not for gating: use commitGateDiff. */
export function commitDiff(sha: string, cwd: string, maxBytes = SYNTHESIS_DIFF_BUDGET, found?: Set<string>): string {
  let out = gitSafe(["-c", "core.quotePath=false", "show", sha, "--no-color", "--format=", "--unified=2", "--", ...DIFF_NOISE], cwd);
  if (out.includes(".ipynb")) out = out.split(/^(?=diff --git )/m).map((part) => {
    const file = /^diff --git a\/.*? b\/(.*\.ipynb)$/m.exec(part)?.[1], at = part.search(/^@@ /m);
    return file && at >= 0 ? part.slice(0, at) + notebookChange(sha, file, cwd) : part;
  }).join("");
  const clean = diffWithoutSecrets(out);
  for (const value of clean.found) found?.add(value);
  return capDiff(clean.diff, maxBytes);
}

/** Markdown file -> the lines this commit added to it, long enough to be told apart. */
export function linesAddedToDocs(sha: string, cwd: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  let own: Set<string> | null = null;
  for (const line of gitSafe(["-c", "core.quotePath=false", "show", sha, "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", "--format=", "--unified=0", "--", ":(icase)*.md", ":(icase)*.mdx"], cwd).split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) own = null;
    else if (!own && line.startsWith("+++ b/")) out.set(line.slice(6).replace(/\t$/, ""), own = new Set());
    else if (own && line.startsWith("+") && line.length > 12) own.add(line.slice(1).trim());
  }
  return out;
}

/** The commit that brought this file into the history, or null. */
export function commitThatAdded(rel: string, cwd: string): string | null {
  return gitSafe(["log", "-1", "--diff-filter=A", "--format=%H", "--", rel], cwd).trim() || null;
}

const MAX_LOOKED_UP = 60, MAX_MOVES = 5;
/** What files are called now that a text names by an earlier path, or by the end of one. A name that
 *  fitted several files, or whose file was deleted and not renamed, is left out. */
export function whereMoved(names: readonly string[], known: ReadonlySet<string>, cwd: string): Map<string, string> {
  const found = new Map<string, string>();
  let left = new Map(names.filter((n) => !/[*?[\]\\]/.test(n)).slice(0, MAX_LOOKED_UP).map((n) => [n, n]));
  for (let step = 0; left.size && step < MAX_MOVES; step++) {
    const wanted = [...new Set(left.values())];
    const log = gitRawSafeIsolated(["log", "--diff-filter=D", "--no-renames", "--name-only", "-z", "--format=%x01%H", "--", ...wanted.map((n) => step ? `:(literal)${n}` : `:(glob)**/${n}`)], cwd) ?? "";
    const goneIn = new Map<string, string>();
    for (const entry of log.split("\x01").slice(1)) {
      const [sha, ...files] = entry.split(/[\0\n]+/).filter(Boolean);
      for (const f of files) if (!goneIn.has(f)) goneIn.set(f, sha!);
    }
    const next = new Map<string, string>(), renamed = new Map<string, Map<string, string>>();
    for (const [name, path] of left) {
      const fits = [...goneIn.keys()].filter((f) => f === path || (!step && f.endsWith(`/${path}`)));
      if (fits.length !== 1) continue;
      const sha = goneIn.get(fits[0]!)!;
      if (!renamed.has(sha)) {
        const parts = (gitRawSafeIsolated(["diff-tree", "-r", "-M", "-z", "--diff-filter=R", "--name-status", "--no-commit-id", sha], cwd) ?? "").split("\0");
        const pairs = new Map<string, string>();
        for (let i = 0; i + 2 < parts.length; i += 3) pairs.set(parts[i + 1]!, parts[i + 2]!);
        renamed.set(sha, pairs);
      }
      const to = renamed.get(sha)!.get(fits[0]!);
      if (to && known.has(to)) found.set(name, to); else if (to) next.set(name, to);
    }
    left = next;
  }
  return found;
}

/** When a document was last committed, and how many commits changed `files` after that. */
export function docAge(rel: string, files: readonly string[], cwd: string): { date: string; since: number } | null {
  const [sha, date] = gitSafe(["log", "-1", "--format=%H %cs", "--", rel], cwd).trim().split(" ");
  if (!sha || !date) return null;
  return { date, since: files.length ? Number(gitSafe(["--literal-pathspecs", "rev-list", "--count", `${sha}..HEAD`, "--", ...files], cwd).trim()) || 0 : 0 };
}

/** Has this person committed in this project before, here or in another clone? */
export function hasOwnCommits(cwd: string): boolean {
  const email = (process.env.GIT_AUTHOR_EMAIL ?? gitSafe(["config", "user.email"], cwd)).trim();
  if (!email) return false;
  try {
    return !!execFileSync("git", ["log", "-1", "--fixed-strings", `--author=<${email}>`, "--format=%H"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1_500 }).trim();
  } catch { return false; }
}

/** Is a document this person's own work: not committed yet, or last committed by them? */
export function writtenByMe(rel: string, cwd: string): boolean {
  const author = gitSafe(["log", "-1", "--format=%ae", "--", rel], cwd).trim();
  return !author || author === gitSafe(["config", "user.email"], cwd).trim();
}

const MAX_FIX_FILES = 20;
const MAX_FIX_RANGES = 60;
const MAX_FIX_LINES = 400;

/** The commits that wrote the lines `sha` removed or replaced, by line count. Empty for a merge,
 *  a root commit, a shallow clone, a change too large to say anything, or lines only added. */
export function fixedOrigins(sha: string, cwd: string): Array<{ sha: string; lines: number }> {
  if (!isCompleteRepo(cwd) || gitSafe(["rev-list", "--parents", "-n", "1", sha], cwd).split(" ").length !== 2) return [];
  const diff = gitSafe(["-c", "core.quotePath=false", "diff", "--no-color", "--no-ext-diff", "-M", "-w", "--unified=0", `${sha}^`, sha, "--", ...DIFF_NOISE], cwd);
  const ranges = new Map<string, string[]>();
  let file = "", total = 0, count = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("--- ")) file = line.startsWith("--- a/") ? line.slice(6).replace(/\t$/, "") : "";
    const m = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
    if (!m || !file) continue;
    const n = m[2] === undefined ? 1 : Number(m[2]);
    if (!n) continue;
    total += n;
    count++;
    ranges.set(file, [...(ranges.get(file) ?? []), `${m[1]},+${n}`]);
  }
  if (!total || total > MAX_FIX_LINES || count > MAX_FIX_RANGES || ranges.size > MAX_FIX_FILES) return [];
  const lines = new Map<string, number>();
  for (const [path, at] of ranges) {
    const blame = gitSafe(["blame", "-w", "--line-porcelain", ...at.flatMap((r) => ["-L", r]), `${sha}^`, "--", path], cwd);
    let from = "";
    for (const row of blame.split("\n")) {
      const head = /^([0-9a-f]{40,64}) \d+ \d+/.exec(row);
      if (head) from = head[1]!;
      // A blank line or a lone bracket was written by whoever last reformatted.
      else if (row.startsWith("\t") && /[\p{L}\p{N}]/u.test(row)) lines.set(from, (lines.get(from) ?? 0) + 1);
    }
  }
  return [...lines].map(([origin, n]) => ({ sha: origin, lines: n })).sort((a, b) => b.lines - a.lines);
}

/** Lines with text that a commit added, counted as fixedOrigins counts them. */
export function linesWritten(sha: string, cwd: string): number {
  const diff = gitSafe(["-c", "core.quotePath=false", "show", sha, "--no-color", "--no-ext-diff", "-M", "-w", "--unified=0", "--format=", "--", ...DIFF_NOISE], cwd);
  let n = 0, inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@ ")) inHunk = true;
    else if (inHunk && line.startsWith("+") && /[\p{L}\p{N}]/u.test(line)) n++;
  }
  return n;
}

/** Number of commits touching a file in the last `days` (churn). */
export function fileChurn(file: string, cwd: string, days = 90): number {
  const out = gitSafe(["log", `--since=${days}.days.ago`, "--oneline", "--", file], cwd);
  return out ? out.split("\n").filter(Boolean).length : 0;
}

/** The most recent commit short-sha that touched a file. */
export function lastCommitForFile(file: string, cwd: string): string {
  const sha = gitSafe(["log", "-1", "--format=%h", "--", file], cwd);
  return sha ? `commit:${sha}` : "";
}

/** Full SHA of the commit that introduced a path. Unlike lastCommitForFile this
 * remains stable when lifecycle/proof updates later touch the same policy file. */
export function firstCommitForFile(file: string, cwd: string): string {
  // Deliberately do NOT use --follow: content-similar, immutable-ID JSON policy
  // files can be misclassified as renames of one another, moving valid_from to a
  // different policy's introduction commit.
  const added = gitSafe(["log", "--diff-filter=A", "--format=%H", "--", file], cwd)
    .split("\n").find(Boolean);
  if (added) return added;
  return gitSafe(["log", "--reverse", "--format=%H", "--", file], cwd).split("\n").find(Boolean) ?? "";
}

/** ISO author-date of the most recent commit touching a file ("" if none), as of `rev`
 *  (default HEAD). */
export function lastChangeDate(file: string, cwd: string, rev?: string): string {
  return gitSafe(["log", "-1", "--format=%aI", ...(rev ? [rev] : []), "--", file], cwd);
}

/**
 * Memoised `lastChangeDate(file, cwd)` whose answers are computed up front, concurrently.
 * `prefetch` runs the SAME command as `lastChangeDate` (`git log -1 --format=%aI -- <path>`,
 * same env, same pathspec text) once per unique path through a bounded async pool, so each
 * answer is exact by construction. `lastChange` reads the memo and falls back to the sync
 * `lastChangeDate` for anything missing or whose spawn failed, never to "unchanged".
 */
export function parallelLastChange(cwd: string, concurrency = Math.min(16, availableParallelism())): {
  lastChange: (file: string) => string;
  prefetch: (files: readonly string[]) => Promise<void>;
  fallbacks: () => number;
} {
  const memo = new Map<string, string>();
  let fallbacks = 0;
  const one = (file: string) => new Promise<void>((done) => {
    try {
      execFile("git", ["log", "-1", "--format=%aI", "--", file], {
        cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: initiatorChildEnv(), windowsHide: true,
      }, (err, stdout) => {
        if (!err) memo.set(file, String(stdout).trim());
        done();
      });
    } catch {
      // A synchronous spawn error (e.g. a NUL byte in the path) is not memoised: the sync
      // lastChangeDate fallback answers it exactly as before.
      done();
    }
  });
  const prefetch = async (files: readonly string[]) => {
    const queue = [...new Set(files)].filter((f) => !memo.has(f));
    const worker = async () => { for (let f = queue.pop(); f !== undefined; f = queue.pop()) await one(f); };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
  };
  const lastChange = (file: string) => {
    const hit = memo.get(file);
    if (hit !== undefined) return hit;
    fallbacks++;
    return lastChangeDate(file, cwd);
  };
  return { lastChange, prefetch, fallbacks: () => fallbacks };
}

/** The revision a checked change starts from, so freshness is judged WITHOUT the change
 *  itself: a committed change under review must not make its own guarding record stale
 *  (#426). `--base` diffs are 3-dot, so the merge-base; `--commit` is its parent;
 *  staged/working changes are not committed yet, so HEAD (undefined). `--commit` judges
 *  one commit in isolation, so an earlier commit of the same branch can still age the
 *  record; `--base` (the CI guard) judges the whole branch and is the authoritative gate. */
export function checkFreshnessRevision(source: { base?: string; commit?: string }, cwd: string): string | undefined {
  if (source.commit) return `${source.commit}^`;
  if (source.base) return gitSafe(["merge-base", source.base, "HEAD"], cwd) || source.base;
  return undefined;
}

/** Paths this file had before git renames or moves; none when git can't say. */
export function earlierPaths(file: string, cwd: string): string[] {
  const raw = gitRawSafeIsolated(["log", "-z", "--follow", "--diff-filter=R", "--name-status", "--format=", "--", file], cwd, 1024 * 1024);
  const parts = (raw ?? "").split("\0").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + 2 < parts.length; i += 3) if (/^\s*R\d*$/.test(parts[i]!)) out.push(parts[i + 1]!);
  return out;
}

/**
 * Newest author date for every changed path selected by a bounded set of repository-relative
 * Hunch scopes. One Git history walk replaces the per-file process loop used by `staleness()`.
 *
 * The return keys are the concrete paths Git observed, not the input scopes: callers can apply
 * Hunch's own exact/glob/directory matcher without treating Git pathspec interpretation as graph
 * authority. A failed or oversized read returns null, so freshness stays unknown rather than
 * partially scoring a record.
 */
export function scopedLastChangeDates(
  scopes: readonly string[],
  cwd: string,
  maxChangedPaths = 4_096,
): Map<string, string> | null {
  const pathspecs = [...new Set(scopes)].map((scope) => {
    const normalized = scope.replaceAll("\\", "/");
    return /[*?[]/.test(normalized) ? `:(glob)${normalized}` : `:(literal)${normalized}`;
  });
  if (pathspecs.length === 0) return new Map();
  const raw = gitRawSafeIsolated([
    "-c", "core.quotePath=false",
    "log", "-z", "--name-only", "--format=HUNCH_DATE:%aI%x00", "--", ...pathspecs,
  ], cwd, 64 * 1024 * 1024);
  if (raw === null) return null;
  const out = new Map<string, string>();
  let commitDate = "";
  for (const rawToken of raw.split("\0")) {
    // Git inserts one presentation newline between a custom commit format and its
    // first NUL-delimited path. Remove exactly that byte; a real leading newline in
    // a path remains as the second byte and therefore cannot alias a normal path.
    const token = rawToken.startsWith("\n") ? rawToken.slice(1) : rawToken;
    if (!token) continue;
    if (token.startsWith("HUNCH_DATE:")) {
      const candidate = token.slice("HUNCH_DATE:".length);
      commitDate = Number.isFinite(Date.parse(candidate)) ? candidate : "";
      continue;
    }
    if (!commitDate) continue;
    const previous = out.get(token);
    if (!previous || Date.parse(commitDate) > Date.parse(previous)) {
      out.set(token, commitDate);
      if (out.size > maxChangedPaths) return null;
    }
  }
  return out;
}

/** Batched per-file git metrics for indexing: churn (commits touching the file in
 *  the last `days`; pass 0 to skip) and the most-recent commit (`commit:<sha>`).
 *
 *  Replaces the indexer's O(files) × 2 `git log` spawns — which dominate
 *  `hunch index` wall-time on a large repo, especially on Windows where process
 *  creation is costly — with ONE `git log` pass each. Only paths present in `want`
 *  are returned (every requested path gets an entry, defaulting to 0 / ""). */
export function fileGitMetrics(
  cwd: string,
  want: Iterable<string>,
  days = 90,
): Map<string, { churn: number; lastCommit: string }> {
  const out = new Map<string, { churn: number; lastCommit: string }>();
  for (const f of want) out.set(f, { churn: 0, lastCommit: "" });
  if (out.size === 0) return out;

  // churn — one windowed log; tally each wanted path's appearances (= commits).
  if (days > 0) {
    const raw = gitSafe(["-c", "core.quotePath=false", "log", `--since=${days}.days.ago`, "--name-only", "--format="], cwd);
    if (raw) {
      for (const line of raw.split("\n")) {
        const e = line && out.get(line);
        if (e) e.churn++;
      }
    }
  }

  // last commit — one newest-first log; the FIRST time a path appears is its most
  // recent commit. NUL-prefixed lines mark commit boundaries; the rest are paths.
  // 256MB buffer for the all-history name-only stream on large repos.
  const raw = gitSafe(["-c", "core.quotePath=false", "log", "--name-only", "--format=%x00%h"], cwd, 256 * 1024 * 1024);
  if (raw) {
    let remaining = out.size;
    let sha = "";
    for (const line of raw.split("\n")) {
      if (line.charCodeAt(0) === 0) { sha = line.slice(1); continue; }
      if (!line) continue;
      const e = out.get(line);
      if (e && !e.lastCommit && sha) {
        e.lastCommit = `commit:${sha}`;
        if (--remaining === 0) break; // every wanted path resolved — stop scanning
      }
    }
  }
  return out;
}

/** Files staged for commit (for `hunch check` pre-commit enforcement).
 *
 *  Every path enumerator here pins `core.quotePath=false` (issue #50): with
 *  git's default quotePath, any path holding bytes > 0x7F comes back
 *  octal-quoted (`"src/caf\303\251.ts"`), which matches neither the store's
 *  POSIX paths nor constraint scope globs — a blocking constraint over such a
 *  file graded as a vacuous PASS, and its churn/last-commit metrics read zero. */
export function stagedFiles(cwd: string): string[] {
  return nulPaths(gitOutputOrNull(stagedFilesArgs, cwd));
}
const stagedFilesArgs = ["-c", "core.quotePath=false", "diff", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR"];

/** Files changed anywhere in the working tree compared with HEAD: both staged
 * and unstaged tracked files, plus untracked files. This powers the local,
 * pre-commit Change Gate; it never mutates the index or asks an agent/model. */
export function workingFiles(cwd: string): string[] {
  const changed = nulPaths(gitOutputOrNull(["-c", "core.quotePath=false", "diff", "HEAD", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR"], cwd));
  const untracked = nulPaths(gitOutputOrNull(["-c", "core.quotePath=false", "ls-files", "-z", "--others", "--exclude-standard"], cwd));
  return [...new Set([...changed, ...untracked])].sort();
}

/** Does a ref resolve to a commit in this repo? Lets `--base` fail LOUDLY on an
 *  unfetched/typo'd ref instead of silently diffing against nothing (a vacuous
 *  CI pass), since the diff helpers below swallow git errors to "". */
export function revExists(ref: string, cwd: string): boolean {
  return gitSafe(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], cwd) !== "";
}

/** Files a PR/branch changes vs `base` (3-dot: changes on HEAD since the merge-base,
 *  i.e. exactly the PR's own commits — the CI Constraint Guard's surface). */
export function rangeFiles(base: string, cwd: string, head = "HEAD"): string[] {
  return rangeFilesOrNull(base, cwd, head) ?? [];
}

/** `rangeFiles`, but null when git cannot diff the range (no merge base, bad ref), so a
 *  gate can fail closed instead of judging an empty list. */
export function rangeFilesOrNull(base: string, cwd: string, head = "HEAD"): string[] | null {
  const out = gitOutputOrNull(["-c", "core.quotePath=false", "diff", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR", `${base}...${head}`], cwd);
  return out === null ? null : nulPaths(out);
}

/** Commits on `head` since `base` (2-dot: commits added by the task), oldest-first, each
 *  with its subject and the files it changed, for distilling a runbook's ordered steps
 *  (roadmap #5); `runbookDraft` uses the files to tell Hunch's own captures from the work. */
export function rangeCommits(base: string, cwd: string, head = "HEAD", max = 50): { subject: string; files: string[] }[] {
  const out = gitSafe(["-c", "core.quotePath=false", "log", "--reverse", `-n${max}`, "--format=%x1e%s", "--name-only", `${base}..${head}`], cwd);
  if (!out) return [];
  return out.split("\x1e").filter(Boolean).map((block) => {
    const [subject = "", ...files] = block.split("\n");
    return { subject: subject.trim(), files: files.map((f) => f.trim()).filter(Boolean) };
  });
}

/** Complete gating diff of a PR vs `base` (3-dot: the CI Constraint Guard's surface). */
export function rangeGateDiff(base: string, cwd: string, head = "HEAD"): GateDiff {
  return gateDiff(["diff", ...GATE_DIFF_FLAGS, `${base}...${head}`], cwd, `${base}...${head}`);
}

/** The PR's unified diff vs `base` (3-dot), noise-excluded and capped at the
 *  synthesis budget. Bounded-prompt use only; gates use rangeGateDiff. */
export function rangeDiff(base: string, cwd: string, head = "HEAD", maxBytes = SYNTHESIS_DIFF_BUDGET): string {
  const out = gitSafe(["-c", "core.quotePath=false", "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=2", `${base}...${head}`, "--", ...DIFF_NOISE], cwd);
  return capDiff(out, maxBytes);
}

/** Complete gating diff of the staged changes (pre-commit `hunch check`). */
export function stagedGateDiff(cwd: string): GateDiff {
  return gateDiff(["diff", "--cached", ...GATE_DIFF_FLAGS], cwd, "staged");
}

/** Unified diff of the staged changes, noise-excluded and capped at the synthesis
 *  budget. Bounded-prompt use only; gates use stagedGateDiff. */
export function stagedDiff(cwd: string, maxBytes = SYNTHESIS_DIFF_BUDGET): string {
  const out = gitSafe(["-c", "core.quotePath=false", "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=2", "--", ...DIFF_NOISE], cwd);
  return capDiff(out, maxBytes);
}

/** Complete gating diff of the local working tree vs HEAD. Git's normal diff
 * includes both staged and unstaged tracked edits; untracked text files are
 * appended as synthetic additions so guards can also see their added lines.
 * Binary files and non-regular paths (symlinks) contribute no content, as in a
 * git diff; an untracked regular file that cannot be read is listed in
 * `unreadFiles`, so content checks over it fail closed. */
export function workingGateDiff(cwd: string): GateDiff {
  // An unborn HEAD has no tracked diff (workingFiles enumerates only untracked
  // files there); any other failure to diff makes the gate input incomplete.
  const hasHead = revExists("HEAD", cwd);
  const tracked: GateDiff = hasHead ? gateDiff(["diff", "HEAD", ...GATE_DIFF_FLAGS], cwd, "working-tree") : { diff: "" };
  const trackedNames = hasHead
    ? gitOutputOrNull(["-c", "core.quotePath=false", "diff", "HEAD", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR"], cwd)
    : "";
  const untrackedNames = gitOutputOrNull(["-c", "core.quotePath=false", "ls-files", "-z", "--others", "--exclude-standard"], cwd);
  const incomplete = tracked.incomplete
    ?? (trackedNames === null || untrackedNames === null ? "git could not enumerate the working-tree changes" : undefined);
  const trackedSet = new Set(nulPaths(trackedNames));
  const untracked = nulPaths(untrackedNames).filter((f) => !trackedSet.has(f));
  const readWorkingFile = createRepoFileReader(cwd);
  const unreadFiles: string[] = [];
  let out = tracked.diff;
  for (const file of untracked) {
    let regular = false;
    try { regular = lstatSync(join(cwd, file)).isFile(); } catch { /* vanished: nothing to inspect */ }
    if (!regular) continue; // symlink / directory / gone: no file content to add
    const text = readWorkingFile(file);
    if (text === null) { unreadFiles.push(file); continue; }
    if (text.includes("\0")) continue; // binary: git shows no text hunks for it either
    const lines = text.split("\n");
    const add = lines.map((line) => `+${line}`).join("\n");
    const newPath = quoteDiffPath(`b/${file}`);
    out += `${out && !out.endsWith("\n") ? "\n" : ""}diff --git ${quoteDiffPath(`a/${file}`)} ${newPath}\nnew file mode 100644\n--- /dev/null\n+++ ${newPath}\n@@ -0,0 +1,${lines.length} @@\n${add}\n`;
  }
  return {
    diff: out,
    ...(incomplete ? { incomplete } : {}),
    ...(unreadFiles.length ? { unreadFiles } : {}),
  };
}

/** Working-tree diff vs HEAD capped at the synthesis budget. Bounded-prompt use
 *  only; gates and rule verification use workingGateDiff. */
export function workingDiff(cwd: string, maxBytes = SYNTHESIS_DIFF_BUDGET): string {
  return capDiff(workingGateDiff(cwd).diff, maxBytes);
}

/** Resolve a time-travel ref (commit / tag / branch / HEAD~n) to the ISO author-
 *  date of that commit — the instant valid-time windows are filtered against.
 *  Undefined if it can't be resolved (not a git repo, or an unknown ref). Single
 *  source for the CLI and MCP as-of paths so they can't drift. */
export function asOfDate(ref: string, cwd: string): string | undefined {
  if (!isGitRepo(cwd)) return undefined;
  return commitMeta(revParse(ref, cwd), cwd)?.date || undefined;
}

/** Translate a backfill window spec into git-log window args.
 *   "90d" / bare "90" -> last 90 days   |   "40c" -> last 40 commits
 *   anything else      -> passed to --since as an approxidate/date string. */
function windowArgs(spec: string, max: number): string[] {
  if (/^\d+c$/i.test(spec)) return ["-n", spec.replace(/c$/i, "")];
  if (/^\d+d$/i.test(spec)) return [`--since=${spec.replace(/d$/i, "")} days ago`, "-n", String(max)];
  if (/^\d+$/.test(spec)) return [`--since=${spec} days ago`, "-n", String(max)];
  return [`--since=${spec}`, "-n", String(max)];
}

/** Recent commits (newest-first) for backfill. */
export function logSince(spec: string, cwd: string, max = 200): string[] {
  const out = gitSafe(["log", ...windowArgs(spec, max), "--format=%H"], cwd);
  return out ? out.split("\n").filter(Boolean) : [];
}

/** All tracked files matching the given extensions. */
export function trackedFiles(cwd: string, exts: string[]): string[] {
  const out = gitSafe(["-c", "core.quotePath=false", "ls-files"], cwd);
  const all = out ? out.split("\n").filter(Boolean) : [];
  return all.filter((f) => exts.some((e) => f.endsWith(e)));
}

/** Files Git has or would take (untracked and not ignored) that fit, from this folder down; null
 *  outside a repository. */
export function listedFiles(cwd: string, pathspecs: readonly string[]): string[] | null {
  const out = gitRawSafeIsolated(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...pathspecs], cwd);
  return out === null ? null : [...new Set(out.split("\0").filter((f) => f && !f.endsWith("/")))];
}

/** One commit made in this worktree, as its HEAD log tells it. */
export interface OwnCommit { sha: string; branch: string; at: number; amended: string | null }

/** The commits made in this worktree (HEAD's reflog), newest first, each with the branch that was
 *  checked out ("" when detached or not known) and, for an amend, the commit it replaced. */
export function ownCommits(cwd: string, max = 200): OwnCommit[] {
  let unsure: OwnCommit[] = [];
  return askedOnce(cwd, ["own commits", String(max)], () => { const own = readOwnCommits(cwd, max); if (own.commits.length && own.sure) return own.commits; unsure = own.commits; return undefined; }) ?? unsure;
}
/** `sure`: the branch is what Git's own file says, so not "" because the question failed. */
function readOwnCommits(cwd: string, max: number): { commits: OwnCommit[]; sure: boolean } {
  const rows = gitSafe(["log", "-g", `-n${max}`, "--date=unix", "--format=%H%x1f%gd%x1f%gs", "HEAD"], cwd).split("\n").filter(Boolean)
    .map((row) => { const [sha = "", when = "", what = ""] = row.split("\x1f"); return { sha, at: Number(/@\{(\d+)\}/.exec(when)?.[1] ?? 0) * 1000, what }; });
  const name = (ref: string): string => (/^[0-9a-f]{40,64}$/.test(ref) ? "" : ref);
  let branch = checkedOutBranch(cwd);
  const sure = !!branch || !headOf(cwd).branch;
  const out: OwnCommit[] = [];
  rows.forEach((row, i) => {
    const moved = /^checkout: moving from (\S+) to \S+$/.exec(row.what);
    if (moved) { branch = name(moved[1]!); return; }
    if (/^commit(?: \((?:initial|amend|merge)\))?:/.test(row.what)) out.push({ sha: row.sha, branch, at: row.at, amended: row.what.startsWith("commit (amend)") ? rows[i + 1]?.sha ?? null : null });
  });
  return { commits: out, sure };
}

/** The local and remote branches that contain `sha`, as full ref names (at most 100). */
export function branchesContaining(sha: string, cwd: string): string[] {
  return gitSafe(["for-each-ref", "--contains", sha, "--count=100", "--format=%(refname)", "refs/heads", "refs/remotes"], cwd).split("\n").filter(Boolean);
}

/** The first branch (local or remote) that contains `sha` and already carries `path` (relative
 *  to `cwd`), or null. */
export function branchCarrying(sha: string, path: string, cwd: string): string | null {
  const refs = branchesContaining(sha, cwd);
  if (!refs.length) return null;
  try {
    const rows = execFileSync("git", ["cat-file", "--batch-check=%(objecttype)"], { cwd, env: initiatorChildEnv(), encoding: "utf8", input: refs.map((r) => `${r}:./${path}\n`).join(""), stdio: ["pipe", "pipe", "ignore"], timeout: 10_000 }).split("\n");
    const at = refs.findIndex((_, i) => rows[i] === "blob");
    return at < 0 ? null : refs[at]!.replace(/^refs\/(?:heads|remotes)\//, "");
  } catch { return null; }
}

/** When HEAD was committed, in ms; 0 with no commit. */
export function headCommitTime(cwd: string): number {
  return (Number(gitSafe(["log", "-1", "--format=%ct"], cwd)) || 0) * 1000;
}
