/**
 * Part 2 of the memory home policy (dec_66636a2b1b): the CLI wiring. `hunch private`/
 * `hunch shared`/team auto-wiring persist this machine's repo profile; `hunch init` in a
 * fresh clone restores the overlay from it; `hunch doctor` reports the policy; the new
 * `hunch memory-policy status|check|migrate` command; the CI gate step; and
 * tooling/ship-memory.mjs standing down under the policy.
 *
 * The machine profile lives in the user config dir. Every CLI child here runs with
 * XDG_CONFIG_HOME pointed at a throwaway dir created under the runner's own throwaway
 * dir (tooling/run-tests.mjs), so the developer's real profile is never read or written.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir, writeLocalPointer } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { renderHunchSection } from "../src/integrations/claudemd.js";
import { hunchPaths } from "../src/core/paths.js";
import { readRepoProfile, repoProfileFile, repoProfileKey, writeRepoProfile } from "../src/core/repoProfile.js";
import { ensureTeamOverlay, readTeamConfig, trustTeamStore, writeTeamConfig } from "../src/integrations/team.js";

const runnerConfig = process.env.XDG_CONFIG_HOME;
const configHome = mkdtempSync(join(runnerConfig && existsSync(runnerConfig) ? runnerConfig : tmpdir(), "hunch-mpc-cfg-"));
const saved = {
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  HUNCH_PRIVATE_DIR: process.env.HUNCH_PRIVATE_DIR,
  HUNCH_TEAM_CLONE_TIMEOUT_MS: process.env.HUNCH_TEAM_CLONE_TIMEOUT_MS,
};
process.env.XDG_CONFIG_HOME = configHome;
delete process.env.HUNCH_PRIVATE_DIR;
after(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  cleanupDir(configHome);
});

const PKG_VERSION = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).version as string;
const NO_OVERLAY_LINE = "memory policy: ⛔ requires an overlay but none is configured — captures are REFUSED (nothing is written public). Fix: hunch private <dir> | hunch shared --repo <url> | HUNCH_PRIVATE_DIR";

/** Same path, whatever the separators or (on Windows) the case. */
function samePath(actual: unknown, expected: string, message?: string): void {
  assert.equal(typeof actual, "string", message ?? `expected a path, got ${JSON.stringify(actual)}`);
  const norm = (p: string) => {
    const r = resolve(p).replace(/[\\/]+$/, "");
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  assert.equal(norm(actual as string), norm(expected), message);
}

function git(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

interface Fx { base: string; root: string; env: NodeJS.ProcessEnv }
interface Run { status: number | null; stdout: string; stderr: string; out: string }

let originSeq = 0;
/** A unique network-style origin: the profile key needs a remote that names a repository. */
function origin(label: string): string {
  return `https://example.invalid/acme/mpc-${label}-${process.pid}-${++originSeq}.git`;
}

function fixture(label: string, remote: string | null): Fx {
  const base = tempDir(`hunch-mpc-${label}-`);
  const root = join(base, "repo");
  const home = join(base, "home");
  mkdirSync(root, { recursive: true });
  mkdirSync(home, { recursive: true });
  const env = isolatedCliEnv({
    HOME: home, USERPROFILE: home, APPDATA: join(home, "AppData"), LOCALAPPDATA: join(home, "AppData", "Local"),
    // The file-level throwaway config dir: one machine profile shared by setup and clone.
    XDG_CONFIG_HOME: configHome,
    GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", HUNCH_PRIVATE_DIR: "", HUNCH_SYNC: "1",
    HUNCH_EMBEDDINGS: "off", HUNCH_EMBEDDER: "none", HUNCH_NO_UPDATE_CHECK: "1", NO_COLOR: "1", CI: "1",
    HUNCH_TEAM_CLONE_TIMEOUT_MS: "120000",
  });
  delete env.NODE_TEST_CONTEXT;
  git(root, env, "init", "-q", "-b", "main");
  git(root, env, "config", "user.email", "mpc@example.com");
  git(root, env, "config", "user.name", "Mpc");
  git(root, env, "config", "commit.gpgsign", "false");
  writeFileSync(join(root, "README.md"), "# fixture\n");
  git(root, env, "add", "-A");
  git(root, env, "commit", "-qm", "fixture");
  if (remote) git(root, env, "remote", "add", "origin", remote);
  return { base, root, env };
}

function cli(f: Fx, args: string[], extraEnv: NodeJS.ProcessEnv = {}, cwd = f.root): Run {
  const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd, encoding: "utf8", env: { ...f.env, ...extraEnv }, timeout: 120_000 });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function setPolicy(root: string, memory: unknown): void {
  mkdirSync(join(root, ".hunch"), { recursive: true });
  writeFileSync(join(root, ".hunch", "config.json"), JSON.stringify({ firmness: "advisory", memory }, null, 2) + "\n");
}

function commonDir(root: string, env: NodeJS.ProcessEnv): string {
  const raw = git(root, env, "rev-parse", "--git-common-dir");
  return isAbsolute(raw) ? raw : resolve(root, raw);
}

/** A bare memory remote holding one valid overlay branch. */
function memoryRemote(f: Fx, name = "memory"): string {
  const seed = join(f.base, `${name}-seed`);
  mkdirSync(join(seed, ".hunch", "decisions"), { recursive: true });
  git(seed, f.env, "init", "-q", "-b", "main");
  git(seed, f.env, "config", "user.email", "seed@example.com");
  git(seed, f.env, "config", "user.name", "Seed");
  git(seed, f.env, "config", "commit.gpgsign", "false");
  writeFileSync(join(seed, ".hunch", "manifest.json"), "{\n  \"schema_version\": 2\n}\n");
  writeFileSync(join(seed, ".hunch", "decisions", "dec_mpcseed01.json"), `${JSON.stringify({ id: "dec_mpcseed01", title: "seed" }, null, 2)}\n`);
  git(seed, f.env, "add", "-A");
  git(seed, f.env, "commit", "-qm", "seed memory");
  const remote = join(f.base, `${name}.git`);
  git(f.base, f.env, "clone", "-q", "--bare", seed, remote);
  return remote;
}

const FINDING = (id: string) => ({
  id, title: `finding ${id}`, observation: "observed", evidence: ["probe"], method: null,
  severity: "medium", triage: "open", affected_files: [], affected_symbols: [],
  violates_constraint: null, spawned_decision: null, observed_at: "2026-01-01T00:00:00Z",
  resolved_commit: null, provenance: { source: "human_confirmed", confidence: 1, evidence: [] },
});

const CON = (id: string) => ({
  id, type: "correctness", statement: id, scope: ["src/**"], severity: "warning", enforcement: "advisory_v1",
  rationale: "", source_decision: null, violations: [], status: "active",
  valid_from: "2026-01-01T00:00:00Z", valid_to: null,
  provenance: { source: "human_confirmed", confidence: 1, evidence: [] },
});

function writeRecord(root: string, kind: string, record: { id: string }): string {
  const file = join(root, ".hunch", kind, `${record.id}.json`);
  mkdirSync(join(root, ".hunch", kind), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return file;
}

function profileEntryRaw(root: string): unknown {
  if (!existsSync(repoProfileFile())) return undefined;
  const parsed = JSON.parse(readFileSync(repoProfileFile(), "utf8")) as { repos?: Record<string, unknown> };
  return parsed.repos?.[repoProfileKey(root)];
}

/** Open a store with HUNCH_PRIVATE_DIR set only for the constructor. */
function open(root: string, overlay?: string): HunchStore {
  if (overlay) process.env.HUNCH_PRIVATE_DIR = overlay;
  try { return new HunchStore(hunchPaths(root)); } finally { delete process.env.HUNCH_PRIVATE_DIR; }
}

// ---------------------------------------------------------------- §6 persist the profile

test("§6 hunch private <dir> records this machine's repo profile beside machine.json, keyed by origin", () => {
  assert.ok(repoProfileFile().startsWith(configHome), "the profile resolves inside this file's throwaway config dir");
  if (runnerConfig) assert.ok(configHome.startsWith(runnerConfig), "…which itself lives under the runner's throwaway XDG_CONFIG_HOME");
  const f = fixture("prof-private", origin("prof-private"));
  try {
    assert.equal(f.env.XDG_CONFIG_HOME, configHome, "the CLI child inherits the isolated config dir");
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(join(f.base, "overlay"), { recursive: true });
    const r = cli(f, ["private", overlay, "--no-hook", "--no-auto-commit"]);
    assert.equal(r.status, 0, r.out);
    assert.ok(profileEntryRaw(f.root), `hunch private wrote no repo-profiles.json entry for ${repoProfileKey(f.root)}:\n${r.out}`);
    const entry = readRepoProfile(f.root);
    assert.ok(entry);
    samePath(entry.privateDir, overlay, "the profile records the absolute overlay .hunch dir");
    assert.equal(entry.mode, "private");
    assert.equal(entry.autoCommit, false);
  } finally { cleanupDir(f.base); }
});

test("§6 hunch shared <dir> records the profile with mode shared and the auto-commit setting", () => {
  const f = fixture("prof-shared", origin("prof-shared"));
  try {
    const overlay = join(f.base, "shared", ".hunch");
    mkdirSync(join(f.base, "shared"), { recursive: true });
    const r = cli(f, ["shared", overlay, "--no-hook"]);
    assert.equal(r.status, 0, r.out);
    assert.ok(profileEntryRaw(f.root), `hunch shared wrote no repo-profiles.json entry:\n${r.out}`);
    const entry = readRepoProfile(f.root)!;
    samePath(entry.privateDir, overlay);
    assert.equal(entry.mode, "shared");
    assert.equal(entry.autoCommit, true, "auto-commit defaults ON");
  } finally { cleanupDir(f.base); }
});

test("§6 hunch private records a repo_id, so a clone from a local path finds the overlay; a different origin is a reported conflict", () => {
  const f = fixture("prof-id", origin("prof-id"));
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(join(f.base, "overlay"), { recursive: true });
    const configFile = join(f.root, ".hunch", "config.json");
    const r = cli(f, ["private", overlay, "--no-hook", "--no-auto-commit"]);
    assert.equal(r.status, 0, r.out);
    const id = JSON.parse(readFileSync(configFile, "utf8")).repo_id;
    assert.match(String(id), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, r.out);
    assert.match(r.out, /recorded repo_id in \.hunch\/config\.json \(commit it\)/, r.out);
    const again = cli(f, ["private", overlay, "--no-hook", "--no-auto-commit"]);
    assert.equal(again.status, 0, again.out);
    assert.equal(JSON.parse(readFileSync(configFile, "utf8")).repo_id, id, "an existing id is kept");
    assert.doesNotMatch(again.out, /recorded repo_id/, "nothing new to commit");

    git(f.root, f.env, "add", ".hunch/config.json");
    git(f.root, f.env, "commit", "-qm", "repo id");
    const clone: Fx = { ...f, root: join(f.base, "clone") };
    git(f.base, f.env, "clone", "-q", f.root, clone.root);
    const status = cli(clone, ["memory-policy", "status"]);
    assert.match(status.out, /overlay: +\S.*source: machine-profile/, `a clone from a local path did not resolve the overlay by repo id:\n${status.out}`);

    git(clone.root, f.env, "remote", "set-url", "origin", origin("prof-id-fork"));
    for (const args of [["memory-policy", "status"], ["doctor"]]) {
      const fork = cli(clone, args);
      assert.doesNotMatch(fork.out, /source: machine-profile/, `${args.join(" ")}: a different origin inherited the overlay:\n${fork.out}`);
      assert.match(fork.out, new RegExp(`⚠ repo id ${id} was recorded for \\S+, but this checkout's origin is \\S+prof-id-fork`), `${args.join(" ")}:\n${fork.out}`);
    }
    const forget = cli(clone, ["memory-policy", "forget"]);
    assert.equal(forget.status, 1, `forgetting another origin's id entry is a refusal:\n${forget.out}`);
    assert.doesNotMatch(forget.out, /no profile entry/, forget.out);
    assert.match(forget.out, new RegExp(`the entry for repo_id ${id} is bound to (\\S+); forget it from a checkout of \\1`), forget.out);
    // The upstream checkout itself resolves through its local pointer; its id entry is what survives.
    samePath(JSON.parse(readFileSync(repoProfileFile(), "utf8")).repos[`repo-id:${id}`]?.privateDir, overlay, "the upstream's entry survived");
  } finally { cleanupDir(f.base); }
});

test("§6 team auto-wiring (ensureTeamOverlay) records the profile with mode shared", () => {
  const f = fixture("prof-team", origin("prof-team"));
  const prevTimeout = process.env.HUNCH_TEAM_CLONE_TIMEOUT_MS;
  try {
    const remote = memoryRemote(f);
    mkdirSync(join(f.root, ".hunch"), { recursive: true });
    writeTeamConfig(f.root, { shared_repo: remote, shared_ref: "refs/heads/main" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "advertise shared memory");
    trustTeamStore(f.root, readTeamConfig(f.root)!);
    process.env.HUNCH_TEAM_CLONE_TIMEOUT_MS = "120000";
    const wired = ensureTeamOverlay(f.root);
    assert.ok(wired, "the trusted team store wires");
    assert.ok(profileEntryRaw(f.root), "ensureTeamOverlay wired the store but wrote no repo-profiles.json entry");
    const entry = readRepoProfile(f.root)!;
    samePath(entry.privateDir, wired);
    assert.equal(entry.mode, "shared");
  } finally {
    if (prevTimeout === undefined) delete process.env.HUNCH_TEAM_CLONE_TIMEOUT_MS;
    else process.env.HUNCH_TEAM_CLONE_TIMEOUT_MS = prevTimeout;
    cleanupDir(f.base);
  }
});

test("§6 a fresh --repo setup that fails after the pointer write leaves no profile; the same setup succeeding writes one", () => {
  const failing = fixture("prof-rollback", origin("prof-rollback"));
  const control = fixture("prof-control", origin("prof-control"));
  try {
    const remote = memoryRemote(failing);
    // Injected failure AFTER the shared pointer write (configureOverlay step 5), inside
    // the beginFreshOverlaySetup transaction whose rollback must also drop the profile.
    const failed = cli(failing, ["private", "--repo", remote, "--migrate", "--no-hook"], { HUNCH_TEST_FAIL_OVERLAY_MIGRATION_AFTER_PUBLIC_DROP: "1" });
    assert.notEqual(failed.status, 0, failed.out);
    assert.match(failed.out, /injected late overlay migration failure/);
    assert.equal(profileEntryRaw(failing.root), undefined, "a failed setup leaves no repo profile entry behind");
    assert.equal(readRepoProfile(failing.root), null);
    const failedConfig = join(failing.root, ".hunch", "config.json");
    assert.ok(!existsSync(failedConfig) || !("repo_id" in JSON.parse(readFileSync(failedConfig, "utf8"))), "a failed setup leaves no minted repo_id behind");

    // Positive control: without the injected failure the same command persists the profile,
    // so the assertion above is about rollback, not about a profile that is never written.
    const controlRemote = memoryRemote(control);
    const ok = cli(control, ["private", "--repo", controlRemote, "--no-hook"]);
    assert.equal(ok.status, 0, ok.out);
    assert.ok(profileEntryRaw(control.root), `a successful --repo setup wrote no repo-profiles.json entry:\n${ok.out}`);
    samePath(readRepoProfile(control.root)!.privateDir, join(control.root, ".hunch-private", ".hunch"));
    assert.equal(readRepoProfile(control.root)!.mode, "private");
  } finally {
    cleanupDir(failing.base);
    cleanupDir(control.base);
  }
});

// ---------------------------------------------------------------- §7 restore on init

test("§7 a fresh clone + hunch init restores local.json, the common-dir registration and the private hooks; a second init changes nothing", () => {
  const url = origin("restore");
  const first = fixture("restore-a", url);
  const clone = fixture("restore-b", url);
  try {
    const overlay = join(first.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    assert.equal(writeRepoProfile(first.root, { privateDir: overlay, mode: "private", autoCommit: true }), true);
    samePath(readRepoProfile(clone.root)?.privateDir, overlay, "precondition: the clone resolves the profile (part 1)");
    assert.equal(existsSync(join(clone.root, ".hunch", "local.json")), false);

    const initArgs = ["init", "--no-index", "--no-providers", "--no-agent-hooks", "--no-enforce"];
    const r = cli(clone, initArgs);
    assert.equal(r.status, 0, r.out);
    const restored = /memory: restored overlay (.+) \(private\) from this machine's profile/.exec(r.out);
    assert.ok(restored, `init printed no "memory: restored overlay … from this machine's profile" line:\n${r.out}`);
    samePath(restored[1], overlay);

    const localFile = join(clone.root, ".hunch", "local.json");
    assert.ok(existsSync(localFile), "init wrote no .hunch/local.json");
    const local = JSON.parse(readFileSync(localFile, "utf8"));
    samePath(local.privateDir, overlay);
    assert.equal(local.autoCommit, true);
    assert.equal(local.mode, "private");

    const registration = join(commonDir(clone.root, clone.env), "hunch", "local.json");
    assert.ok(existsSync(registration), "init registered nothing in the git common dir");
    samePath(JSON.parse(readFileSync(registration, "utf8")).privateDir, overlay);

    const hooks = join(clone.root, ".git", "hooks");
    const postCommit = readFileSync(join(hooks, "post-commit"), "utf8");
    const block = /# >>> hunch post-commit >>>[\s\S]*?# <<< hunch post-commit <<</.exec(postCommit)?.[0] ?? "";
    assert.match(block, /sync --from-hook --quiet --private/, `the post-commit hook does not route to the overlay:\n${block}`);
    assert.ok(block.includes("export HUNCH_SYNTH_PROVIDER=deterministic"), "a private-mode overlay hook is local-only");
    assert.ok(existsSync(join(hooks, "post-merge")), "post-merge hook installed");
    assert.ok(existsSync(join(hooks, "post-checkout")), "post-checkout hook installed");

    const files = [localFile, registration, join(hooks, "post-commit"), join(hooks, "post-merge"), join(hooks, "post-checkout")];
    const before = files.map((file) => readFileSync(file, "utf8"));
    const again = cli(clone, initArgs);
    assert.equal(again.status, 0, again.out);
    assert.deepEqual(files.map((file) => readFileSync(file, "utf8")), before, "a second init rewrites nothing");
    assert.doesNotMatch(again.out, /restored overlay/, "the second init resolves the persisted local config, not the profile");
  } finally {
    cleanupDir(first.base);
    cleanupDir(clone.base);
  }
});

test("§7 hunch init under an overlay policy with no overlay says captures are refused, as doctor does", () => {
  const f = fixture("init-no-overlay", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    const r = cli(f, ["init", "--no-index", "--no-providers", "--no-agent-hooks", "--no-enforce"]);
    assert.ok(r.out.includes(NO_OVERLAY_LINE), `init did not print the refusal line:\n${r.out}`);
    // The refusal belongs with the summary's warnings, right above the next step —
    // not above "Hunch is set up", where the success summary buries it.
    const refusal = r.out.indexOf(NO_OVERLAY_LINE);
    assert.ok(refusal > r.out.indexOf("Hunch is set up"), `refusal printed above the summary:\n${r.out}`);
    assert.ok(refusal < r.out.indexOf("\nNext:"), `refusal printed below the next step:\n${r.out}`);
  } finally { cleanupDir(f.base); }
});

test("§7 hunch init with an unparseable config.json prints the refusal and stops without a success summary", () => {
  const f = fixture("init-broken-policy", null);
  try {
    mkdirSync(join(f.root, ".hunch"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "config.json"), "{ not json");
    const r = cli(f, ["init", "--no-index", "--no-providers", "--no-agent-hooks", "--no-enforce"]);
    assert.match(r.out, /memory policy: ⛔ \.hunch\/config\.json cannot be parsed[^\n]*captures are REFUSED/, r.out);
    assert.match(r.out, /refusing to overwrite unparseable/, r.out);
    assert.ok(!r.out.includes("Hunch is set up"), `a refused init printed the success summary:\n${r.out}`);
    assert.notEqual(r.status, 0, r.out);
  } finally { cleanupDir(f.base); }
});

test("§7 hunch init with a parseable but typo'd policy finishes and prints the refusal with the summary's warnings", () => {
  const f = fixture("init-typo-policy", null);
  try {
    mkdirSync(join(f.root, ".hunch"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "config.json"), JSON.stringify({ memorys: { home: "overlay" } }));
    const r = cli(f, ["init", "--no-index", "--no-providers", "--no-agent-hooks", "--no-enforce"]);
    const refusal = r.out.search(/memory policy: ⛔ \.hunch\/config\.json has `memorys`[^\n]*captures are REFUSED/);
    assert.ok(refusal >= 0, `init did not print the refusal line:\n${r.out}`);
    assert.ok(refusal > r.out.indexOf("Hunch is set up"), `refusal printed above the summary:\n${r.out}`);
    assert.ok(refusal < r.out.indexOf("\nNext:"), `refusal printed below the next step:\n${r.out}`);
  } finally { cleanupDir(f.base); }
});

// ---------------------------------------------------------------- §8 doctor

test("§8 doctor: policy home=overlay with no overlay prints the policy and the ⛔ refusal line and exits 1", () => {
  const f = fixture("doctor-noov", null);
  try {
    const control = cli(f, ["doctor"]);
    assert.equal(control.status, 0, `control: doctor must pass on this fixture without a policy:\n${control.out}`);
    assert.doesNotMatch(control.out, /memory policy:/, "no policy → no policy line");

    setPolicy(f.root, { home: "overlay" });
    const r = cli(f, ["doctor"]);
    const line = /memory policy: home=overlay; public kinds: ([^\n]+)/.exec(r.out);
    assert.ok(line, `doctor printed no "memory policy: home=overlay; public kinds: …" line:\n${r.out}`);
    for (const kind of ["constraints", "components"]) assert.ok(line[1].includes(kind), `public kinds list names ${kind}: ${line[1]}`);
    assert.ok(r.out.includes(NO_OVERLAY_LINE), `doctor printed no ⛔ no-overlay line:\n${r.out}`);
    assert.equal(r.status, 1, "a policy that refuses every capture fails doctor");
  } finally { cleanupDir(f.base); }
});

test("§8 drift under an overlay policy with no overlay (public CI) still checks drift and says the ledger replay was not checked", () => {
  const f = fixture("drift-noov", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    const r = cli(f, ["drift", "--fail-on", "finding-stale"]);
    assert.doesNotMatch(r.out, /configure one with `hunch private/, `drift refused instead of checking:\n${r.out}`);
    assert.match(r.out, /ledger replay not checked/i, `drift did not say the replay was skipped:\n${r.out}`);
    assert.equal(r.status, 0, `drift must pass on a repo with no drift:\n${r.out}`);
  } finally { cleanupDir(f.base); }
});

test("§8 doctor: policy with an overlay prints the policy line and passes; home=repo prints home=repo", () => {
  const f = fixture("doctor-ov", null);
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    setPolicy(f.root, { home: "overlay", public_kinds: ["constraints", "components", "tasks"] });
    const r = cli(f, ["doctor"], { HUNCH_PRIVATE_DIR: overlay });
    const line = /memory policy: home=overlay; public kinds: ([^\n]+)/.exec(r.out);
    assert.ok(line, `doctor printed no policy line:\n${r.out}`);
    assert.ok(line[1].includes("tasks"), `a listed kind is reported: ${line[1]}`);
    assert.ok(!r.out.includes("requires an overlay but none is configured"), r.out);
    assert.equal(r.status, 0, r.out);

    setPolicy(f.root, { home: "repo" });
    const repoHome = cli(f, ["doctor"]);
    assert.match(repoHome.out, /memory policy: home=repo/, `doctor printed no home=repo policy line:\n${repoHome.out}`);
    assert.equal(repoHome.status, 0, repoHome.out);
  } finally { cleanupDir(f.base); }
});

test("§8 doctor + status warn when the policy file is not committed, so other checkouts and CI never see it", () => {
  const f = fixture("doctor-uncommitted", null);
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    setPolicy(f.root, { home: "overlay" });
    const untracked = /memory policy: ⚠ \.hunch\/config\.json is not committed[^\n]*other checkouts, clones and CI/;
    for (const args of [["doctor"], ["memory-policy", "status"]]) {
      const r = cli(f, args, { HUNCH_PRIVATE_DIR: overlay });
      assert.match(r.out, untracked, `${args.join(" ")}:\n${r.out}`);
      assert.equal(r.status, 0, `a warning, not a failure: ${r.out}`);
    }
    writeFileSync(join(f.root, ".gitignore"), ".hunch/\n");
    for (const args of [["doctor"], ["memory-policy", "status"]]) {
      const ignored = cli(f, args, { HUNCH_PRIVATE_DIR: overlay });
      assert.match(ignored.out, /memory policy: ⚠ \.hunch\/config\.json is gitignored \(\.gitignore line 1: `\.hunch\/`\)[^\n]*git add -f/, `${args.join(" ")}:\n${ignored.out}`);
    }
    writeFileSync(join(f.root, ".gitignore"), "");
    git(f.root, f.env, "add", ".hunch/config.json");
    git(f.root, f.env, "commit", "-qm", "policy");
    for (const args of [["doctor"], ["memory-policy", "status"]]) {
      const r = cli(f, args, { HUNCH_PRIVATE_DIR: overlay });
      assert.ok(!r.out.includes("config.json is not committed") && !r.out.includes("config.json is gitignored") && !r.out.includes("policy change"), `${args.join(" ")}:\n${r.out}`);
    }
    setPolicy(f.root, { home: "overlay", public_kinds: ["constraints"] });
    for (const args of [["doctor"], ["memory-policy", "status"]]) {
      const r = cli(f, args, { HUNCH_PRIVATE_DIR: overlay });
      assert.match(r.out, /memory policy: ⚠ the policy change in \.hunch\/config\.json is not committed/, `${args.join(" ")}:\n${r.out}`);
    }
  } finally { cleanupDir(f.base); }
});

test("§8 doctor: an overlay resolved from the machine profile says so; a checkout pointer that disagrees is drift", () => {
  const url = origin("doctor-profile");
  const f = fixture("doctor-profile", url);
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    const other = join(f.base, "other", ".hunch");
    mkdirSync(overlay, { recursive: true });
    mkdirSync(other, { recursive: true });
    assert.equal(writeRepoProfile(f.root, { privateDir: overlay, mode: "private", autoCommit: true }), true);

    const r = cli(f, ["doctor"]);
    const source = /overlay: from this machine's profile → (.+?); run hunch init to persist it in this checkout/.exec(r.out);
    assert.ok(source, `doctor printed no machine-profile source line:\n${r.out}`);
    samePath(source[1], overlay);

    writeLocalPointer(f.root, { privateDir: other, mode: "private" });
    const drifted = cli(f, ["doctor"]);
    const drift = /memory profile drift: checkout uses (.+?), machine profile says (.+?); re-run hunch private\/shared to update/.exec(drifted.out);
    assert.ok(drift, `doctor printed no profile drift warning:\n${drifted.out}`);
    samePath(drift[1], other);
    samePath(drift[2], overlay);
  } finally { cleanupDir(f.base); }
});

test("§8 doctor: a policy min_version newer than this Hunch is a ⛔ line and exit 1", () => {
  const f = fixture("doctor-minver", null);
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    setPolicy(f.root, { home: "overlay", min_version: "99.0.0" });
    const r = cli(f, ["doctor"], { HUNCH_PRIVATE_DIR: overlay });
    assert.match(r.out, /⛔[^\n]*99\.0\.0/, `doctor printed no ⛔ line naming min_version 99.0.0:\n${r.out}`);
    assert.equal(r.status, 1);

    // Control: the same fixture with min_version equal to the running version passes.
    setPolicy(f.root, { home: "overlay", min_version: PKG_VERSION });
    const current = cli(f, ["doctor"], { HUNCH_PRIVATE_DIR: overlay });
    assert.match(current.out, /memory policy: home=overlay/, `control: the policy line is printed:\n${current.out}`);
    assert.doesNotMatch(current.out, /⛔/, current.out);
    assert.equal(current.status, 0, `control: min_version equal to the running version passes:\n${current.out}`);
  } finally { cleanupDir(f.base); }
});

// ---------------------------------------------------------------- §9 memory-policy

test("§9 memory-policy status prints the policy, the overlay dir and its source, and the profile entry", () => {
  const f = fixture("mp-status", origin("mp-status"));
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    setPolicy(f.root, { home: "overlay" });
    writeRepoProfile(f.root, { privateDir: overlay, mode: "shared", autoCommit: false });
    const r = cli(f, ["memory-policy", "status"]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /home=overlay/, r.out);
    assert.match(r.out, /machine-profile/, "the overlay source is named");
    assert.ok(r.out.includes(resolve(overlay)) || r.out.toLowerCase().includes(resolve(overlay).toLowerCase()), `the overlay dir is printed:\n${r.out}`);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: no policy or home=repo is a pass with 'no overlay memory policy'", () => {
  const f = fixture("mp-check-none", null);
  try {
    git(f.root, f.env, "checkout", "-q", "-b", "feature");
    writeRecord(f.root, "findings", FINDING("fnd_mpcnone01"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "add a finding");
    const none = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.match(none.out, /no overlay memory policy/, none.out);
    assert.equal(none.status, 0, none.out);

    setPolicy(f.root, { home: "repo" });
    const repoHome = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.match(repoHome.out, /no overlay memory policy/, repoHome.out);
    assert.equal(repoHome.status, 0, repoHome.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: an added or modified overlay-homed record fails; added constraints and deletions pass", () => {
  const f = fixture("mp-check", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    writeRecord(f.root, "findings", FINDING("fnd_mpcold01"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "policy + a legacy public finding");
    const check = () => cli(f, ["memory-policy", "check", "--base", "main"]);

    git(f.root, f.env, "checkout", "-q", "-b", "add-finding", "main");
    mkdirSync(join(f.root, ".hunch", "findings"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "findings", "x.json"), `${JSON.stringify(FINDING("x"), null, 2)}\n`);
    writeRecord(f.root, "constraints", CON("con_mpcadd01"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "add a public finding and a constraint");
    const added = check();
    assert.ok(added.out.includes(".hunch/findings/x.json"), `check did not list the added finding:\n${added.out}`);
    assert.ok(!added.out.includes(".hunch/constraints/con_mpcadd01.json"), "a public kind is not listed");
    assert.equal(added.status, 1, added.out);

    git(f.root, f.env, "checkout", "-q", "-b", "modify-finding", "main");
    writeRecord(f.root, "findings", { ...FINDING("fnd_mpcold01"), title: "edited" });
    git(f.root, f.env, "commit", "-qam", "modify the legacy finding");
    const modified = check();
    assert.ok(modified.out.includes(".hunch/findings/fnd_mpcold01.json"), `check did not list the modified finding:\n${modified.out}`);
    assert.equal(modified.status, 1, modified.out);

    git(f.root, f.env, "checkout", "-q", "-b", "add-constraint", "main");
    writeRecord(f.root, "constraints", CON("con_mpcadd02"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "add a constraint");
    const constraint = check();
    assert.equal(constraint.status, 0, `an added constraint is allowed:\n${constraint.out}`);
    assert.doesNotMatch(constraint.out, /Unknown command|unknown command|error:/i, constraint.out);

    git(f.root, f.env, "checkout", "-q", "-b", "delete-finding", "main");
    git(f.root, f.env, "rm", "-q", join(".hunch", "findings", "fnd_mpcold01.json"));
    git(f.root, f.env, "commit", "-qm", "delete the legacy finding");
    const deleted = check();
    assert.equal(deleted.status, 0, `a deletion is allowed:\n${deleted.out}`);
    assert.doesNotMatch(deleted.out, /Unknown command|unknown command|error:/i, deleted.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: a branch that drops the base's overlay policy is still judged by it", () => {
  const f = fixture("mp-check-drop", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "overlay policy");
    git(f.root, f.env, "checkout", "-q", "-b", "drop-policy", "main");
    setPolicy(f.root, { home: "repo" });
    writeRecord(f.root, "findings", FINDING("fnd_mpcdrop01"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "drop the policy and add a public finding");
    const r = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.ok(r.out.includes(".hunch/findings/fnd_mpcdrop01.json"), `check did not list the finding:\n${r.out}`);
    assert.equal(r.status, 1, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: a base with no merge base fails closed instead of passing an empty diff", () => {
  const f = fixture("mp-check-orphan", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "overlay policy");
    git(f.root, f.env, "checkout", "-q", "--orphan", "unrelated");
    git(f.root, f.env, "rm", "-rqf", ".");
    setPolicy(f.root, { home: "overlay" });
    writeRecord(f.root, "findings", FINDING("fnd_mpcorph01"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "unrelated history");
    const r = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.notEqual(r.status, 0, `an undiffable range must not pass:\n${r.out}`);
    assert.doesNotMatch(r.out, /✓ memory policy/, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: a missing base ref fails closed even when the head has no policy", () => {
  const f = fixture("mp-check-nobase", null);
  try {
    git(f.root, f.env, "checkout", "-q", "-b", "feature");
    setPolicy(f.root, { home: "repo" });
    writeRecord(f.root, "findings", FINDING("fnd_mpcnobase1"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "home=repo and a public finding");
    const r = cli(f, ["memory-policy", "check", "--base", "origin/main"]);
    assert.match(r.out, /not found/, `an unfetched base must be named:\n${r.out}`);
    assert.doesNotMatch(r.out, /no overlay memory policy/, r.out);
    assert.equal(r.status, 1, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: a base config with a BOM still carries its policy", () => {
  const f = fixture("mp-check-bom", null);
  try {
    mkdirSync(join(f.root, ".hunch"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "config.json"), `\uFEFF${JSON.stringify({ firmness: "advisory", memory: { home: "overlay" } }, null, 2)}\n`);
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "BOM'd overlay policy");
    git(f.root, f.env, "checkout", "-q", "-b", "drop-policy", "main");
    setPolicy(f.root, { home: "repo" });
    writeRecord(f.root, "findings", FINDING("fnd_mpcbom01"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "drop the policy and add a public finding");
    const r = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.ok(r.out.includes(".hunch/findings/fnd_mpcbom01.json"), `the base's BOM'd policy was ignored:\n${r.out}`);
    assert.equal(r.status, 1, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: the public state ledger under .hunch/changes is overlay-homed", () => {
  const f = fixture("mp-check-ledger", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "overlay policy");
    git(f.root, f.env, "checkout", "-q", "-b", "ledger", "main");
    mkdirSync(join(f.root, ".hunch", "changes"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "changes", "repository.json"), "{\n  \"events\": []\n}\n");
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "a public state ledger");
    const r = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.ok(r.out.includes(".hunch/changes/repository.json"), `the ledger was not listed:\n${r.out}`);
    assert.equal(r.status, 1, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: a file standing where an overlay-homed kind's directory goes is flagged", () => {
  const f = fixture("mp-check-kindblob", null);
  try {
    setPolicy(f.root, { home: "overlay" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "overlay policy");
    git(f.root, f.env, "checkout", "-q", "-b", "kind-blob", "main");
    writeFileSync(join(f.root, ".hunch", "findings"), `${JSON.stringify([FINDING("fnd_mpcblob01")])}\n`);
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "a findings blob");
    const r = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.match(r.out, /^\s+\.hunch\/findings$/m, `the blob was not listed:\n${r.out}`);
    assert.equal(r.status, 1, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy check: a committed constitution artifact must declare data_class public, under any policy", () => {
  const f = fixture("mp-check-constitution", null);
  try {
    writeRecord(f.root, "policies", { id: "pol_mpcold0001", data_class: "private" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "a legacy private policy on main");
    const check = () => cli(f, ["memory-policy", "check", "--base", "main"]);

    git(f.root, f.env, "checkout", "-q", "-b", "public-artifacts", "main");
    writeRecord(f.root, "policies", { id: "pol_mpcpub0001", data_class: "public" });
    writeRecord(f.root, "evidence", { id: "ev_mpcpub0001", data_class: "public" });
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "public artifacts");
    const pub = check();
    assert.equal(pub.status, 0, `public artifacts pass:\n${pub.out}`);

    git(f.root, f.env, "checkout", "-q", "-b", "leaky-artifacts", "main");
    writeRecord(f.root, "proofs", { id: "prf_mpcpriv001", data_class: "private" });
    writeRecord(f.root, "shadow", { id: "shd_mpcsec0001", data_class: "secret" });
    writeRecord(f.root, "evidence", { id: "ev_mpcnone001" });
    mkdirSync(join(f.root, ".hunch", "plans"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "plans", "plan_mpcbad001.json"), "{ not json");
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "non-public artifacts");
    const leaky = check();
    for (const path of [".hunch/proofs/prf_mpcpriv001.json", ".hunch/shadow/shd_mpcsec0001.json", ".hunch/evidence/ev_mpcnone001.json", ".hunch/plans/plan_mpcbad001.json"]) {
      assert.ok(leaky.out.includes(path), `check did not list ${path}:\n${leaky.out}`);
    }
    assert.equal(leaky.status, 1, leaky.out);

    git(f.root, f.env, "checkout", "-q", "-b", "delete-private", "main");
    git(f.root, f.env, "rm", "-q", join(".hunch", "policies", "pol_mpcold0001.json"));
    git(f.root, f.env, "commit", "-qm", "delete the legacy private policy");
    const deleted = check();
    assert.equal(deleted.status, 0, `deleting a non-public artifact is allowed:\n${deleted.out}`);
  } finally { cleanupDir(f.base); }
});

function migrateFixture(label: string): { f: Fx; overlay: string; finding: string; constraint: string } {
  const f = fixture(label, null);
  const overlay = join(f.base, "overlay", ".hunch");
  mkdirSync(overlay, { recursive: true });
  const finding = writeRecord(f.root, "findings", FINDING("fnd_mpcmove01"));
  const constraint = writeRecord(f.root, "constraints", CON("con_mpckeep01"));
  setPolicy(f.root, { home: "overlay" });
  git(f.root, f.env, "add", "-A");
  git(f.root, f.env, "commit", "-qm", "legacy public memory under a new policy");
  return { f, overlay, finding, constraint };
}

function overlayFiles(overlay: string): string[] {
  return existsSync(overlay) ? readdirSync(overlay, { recursive: true }).map(String).filter((p) => p.endsWith(".json")) : [];
}

test("§9 sync under an overlay policy commits the captured decision in the overlay, never a public capture commit", () => {
  const { f, overlay } = migrateFixture("sync-route");
  try {
    const overlayRepo = dirname(overlay);
    git(overlayRepo, f.env, "init", "-q", "-b", "main");
    git(overlayRepo, f.env, "config", "user.email", "mpc@example.com");
    git(overlayRepo, f.env, "config", "user.name", "Mpc");
    git(overlayRepo, f.env, "config", "commit.gpgsign", "false");
    mkdirSync(join(f.root, "src"), { recursive: true });
    writeFileSync(join(f.root, "src", "route.ts"), Array.from({ length: 20 }, (_, i) => `export function route${i}(x: number): number { return x + ${i}; }`).join("\n") + "\n");
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "feat: add routing helpers\n\nRouting helpers keep each memory record in the one home its policy names.");
    const codeHead = git(f.root, f.env, "rev-parse", "HEAD");

    const r = cli(f, ["sync", "HEAD", "--commit", "--force"], { HUNCH_PRIVATE_DIR: overlay, HUNCH_SYNTH_PROVIDER: "deterministic" });
    assert.equal(r.status, 0, r.out);
    const id = /captured decision (dec_[0-9a-f]+)/.exec(r.out)?.[1];
    assert.ok(id, `sync captured no decision:\n${r.out}`);
    assert.ok(existsSync(join(overlay, "decisions", `${id}.json`)), "the decision is homed in the overlay");
    assert.equal(existsSync(join(f.root, ".hunch", "decisions", `${id}.json`)), false, "no public copy of the decision");

    const codeSubjects = git(f.root, f.env, "log", "--format=%s", `${codeHead}..HEAD`);
    assert.doesNotMatch(codeSubjects, /hunch: capture/, `a public capture commit landed on the code branch:\n${codeSubjects}`);
    const overlaySubjects = git(overlayRepo, f.env, "log", "--format=%s");
    assert.match(overlaySubjects, new RegExp(`hunch: capture ${id}`), `the overlay never got the capture commit:\n${overlaySubjects}\n${r.out}`);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate moves a public finding into the overlay, deletes the public file, keeps constraints, commits nothing", () => {
  const { f, overlay, finding, constraint } = migrateFixture("mp-migrate");
  try {
    const head = git(f.root, f.env, "rev-parse", "HEAD");
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /fnd_mpcmove01/, "each moved id is printed");
    assert.equal(existsSync(finding), false, "the public finding file is deleted");
    assert.equal(existsSync(constraint), true, "a public-kind record stays public");
    const store = open(f.root, overlay);
    try {
      assert.equal(store.getPrivateRec("findings", "fnd_mpcmove01")?.id, "fnd_mpcmove01", "the finding now lives in the overlay");
      assert.equal(store.getPrivateRec("constraints", "con_mpckeep01"), undefined, "the constraint was not moved");
    } finally { store.close(); }
    assert.equal(git(f.root, f.env, "rev-parse", "HEAD"), head, "migrate never commits");
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate removes a moved rule from the committed grounding docs even with an untracked .hunch/ (#674)", () => {
  const f = fixture("mp-migrate-docs", null);
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    const rule = writeRecord(f.root, "constraints", CON("con_mpc674moved"));
    setPolicy(f.root, { home: "overlay", public_kinds: [] });
    const store = open(f.root);
    try { writeFileSync(join(f.root, "CLAUDE.md"), `# Mine\n\n${renderHunchSection(store, f.root)}\n`); } finally { store.close(); }
    assert.match(readFileSync(join(f.root, "CLAUDE.md"), "utf8"), /con_mpc674moved/, "the doc publishes the rule before the move");
    writeFileSync(join(f.root, ".gitignore"), ".hunch/\n");
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "docs published, store ignored");
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.equal(existsSync(rule), false, "the public rule file moved");
    assert.doesNotMatch(readFileSync(join(f.root, "CLAUDE.md"), "utf8"), /con_mpc674moved/, "the moved rule is no longer published in the doc");
  } finally { cleanupDir(f.base); }
});

/** A repo whose CLAUDE.md publishes one rule that `migrate` will move; `edit` adjusts the docs first. */
function docsFixture(label: string, edit: (root: string, doc: string) => void, statement = "con_mpc674moved"): { f: Fx; overlay: string; rule: string } {
  const f = fixture(label, null);
  const overlay = join(f.base, "overlay", ".hunch");
  mkdirSync(overlay, { recursive: true });
  const rule = writeRecord(f.root, "constraints", { ...CON("con_mpc674moved"), statement });
  setPolicy(f.root, { home: "overlay", public_kinds: [] });
  const store = open(f.root);
  let doc: string;
  try { doc = `# Mine\n\n${renderHunchSection(store, f.root)}\n`; } finally { store.close(); }
  writeFileSync(join(f.root, "CLAUDE.md"), doc);
  edit(f.root, doc);
  git(f.root, f.env, "add", "-A");
  git(f.root, f.env, "commit", "-qm", "docs published");
  return { f, overlay, rule };
}

test("§9 memory-policy migrate refreshes the other docs when one cannot be written, names it and the command to finish", () => {
  // A directory where the file belongs fails on every platform, for every user.
  const { f, overlay, rule } = docsFixture("mp-migrate-fail", (root, doc) => {
    mkdirSync(join(root, "AGENTS.md"));
    writeFileSync(join(root, "AGENTS.md", "x.txt"), "x\n");
    mkdirSync(join(root, ".github"));
    writeFileSync(join(root, ".github", "copilot-instructions.md"), doc);
  });
  try {
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 1, r.out);
    assert.equal(existsSync(rule), false, "the record moved");
    for (const rel of ["CLAUDE.md", ".github/copilot-instructions.md"]) {
      assert.doesNotMatch(readFileSync(join(f.root, rel), "utf8"), /con_mpc674moved/, `${rel} was refreshed`);
    }
    assert.match(r.stdout, /grounding docs updated .*CLAUDE\.md, \.github.copilot-instructions\.md/);
    assert.match(r.stdout, /AGENTS\.md could not be updated/);
    assert.match(r.stdout, /`hunch grounding --refresh --force`/);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate keeps a newer Hunch's block, and fails loudly when it still publishes a moved rule", () => {
  const newer = (text: string) => text.replace(/<!-- hunch:template \d+ -->/, "<!-- hunch:template 99 -->\nNEWER PROSE");
  const { f, overlay } = docsFixture("mp-migrate-newer", (root, doc) => {
    writeFileSync(join(root, "CLAUDE.md"), newer(doc));
    // A newer renderer may list rules under another heading, where this version cannot place the list.
    writeFileSync(join(root, "AGENTS.md"), newer(doc).replace(/^### .*$/m, "### House rules").replace(/^- \*\*\[warning\]\*\* .*$/m, "* rule con_mpc674moved applies"));
  });
  try {
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 1, r.out);
    const doc = readFileSync(join(f.root, "CLAUDE.md"), "utf8");
    assert.match(doc, /hunch:template 99 -->\nNEWER PROSE/, "the newer block is kept");
    assert.doesNotMatch(doc, /con_mpc674moved/, "the rule line it recognizes is gone");
    assert.match(readFileSync(join(f.root, "AGENTS.md"), "utf8"), /NEWER PROSE/);
    assert.match(r.stdout, /AGENTS\.md STILL PUBLISHES private record\(s\): con_mpc674moved/);
    assert.doesNotMatch(r.stdout, /CLAUDE\.md STILL PUBLISHES/);
    assert.match(r.stdout, /upgrade Hunch/);
  } finally { cleanupDir(f.base); }
});

const LONG_RULE = `SECRETRULE ${"alpha beta gamma delta ".repeat(14)}TAILSECRET`;
const asNewer = (text: string, rules: string): string => text
  .replace(/<!-- hunch:template \d+ -->/, "<!-- hunch:template 99 -->\nNEWER PROSE")
  .replace(/^- \*\*\[warning\]\*\* .*$/m, rules);

test("§9 memory-policy migrate rebuilds a newer block's rule list, so a shortened rule without an id goes too", () => {
  const { f, overlay } = docsFixture("mp-newer-clipped", (root, doc) => {
    writeFileSync(join(root, "CLAUDE.md"), asNewer(doc, `* (warning) ${LONG_RULE.slice(0, 20)}… [src/**]\n* reworded beyond recognition`));
  }, LONG_RULE);
  try {
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    const doc = readFileSync(join(f.root, "CLAUDE.md"), "utf8");
    assert.match(doc, /NEWER PROSE/);
    assert.doesNotMatch(doc, /SECRETRULE|reworded beyond/);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /CLAUDE\.md was written by a newer Hunch.*checked/);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate does not trust a newer block without a rule list it can place", () => {
  const { f, overlay } = docsFixture("mp-newer-para", (root, doc) => {
    const para = asNewer(doc, `Rule: ${LONG_RULE.slice(0, 30)}`);
    writeFileSync(join(root, "CLAUDE.md"), para.replace(/^### .*\n/m, ""));
    writeFileSync(join(root, "AGENTS.md"), para); // the heading is there, but the rule under it is a paragraph
  }, LONG_RULE);
  try {
    for (const run of ["first", "idle"]) {
      const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
      assert.equal(r.status, 1, `${run}: ${r.out}`);
      assert.match(r.stdout, /CLAUDE\.md MAY STILL PUBLISH/, run);
      assert.match(r.stdout, /AGENTS\.md MAY STILL PUBLISH/, run);
      assert.doesNotMatch(r.stdout, /rebuilt/, run);
    }
  } finally { cleanupDir(f.base); }
});

test("§9 a rebuilt newer block keeps the prose after its list, its footer and its markers, and stays trusted", () => {
  const { f, overlay } = docsFixture("mp-newer-tail", (root, doc) => {
    const tail = "\nKEEPME paragraph\n\n- **Start:** KEEPME bullet\n\n_KEEPME footer_ <!-- HUNCH:END --> KEEPME after";
    writeFileSync(join(root, "CLAUDE.md"), asNewer(doc, `- **[warning]** ${LONG_RULE.slice(0, 20)}…\n  SECRETRULE continued`)
      .replace("<!-- hunch:variant lean -->\n", "") // the full variant renders a footer of its own
      .replace("<!-- HUNCH:END -->", tail));
  }, LONG_RULE);
  try {
    for (const run of ["first", "idle"]) {
      const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
      assert.equal(r.status, 0, `${run}: ${r.out}`);
      const doc = readFileSync(join(f.root, "CLAUDE.md"), "utf8");
      assert.doesNotMatch(doc, /SECRETRULE/, run);
      assert.equal(doc.match(/KEEPME/g)?.length, 4, `${run}: ${doc}`);
      assert.equal(doc.match(/<!-- HUNCH:(START|END)/g)?.length, 2, run);
      assert.doesNotMatch(doc, /_Records carry provenance/, "no second footer");
    }
  } finally { cleanupDir(f.base); }
});

test("§9 an idle migrate ignores Hunch's own prose and parts of words, and never lowers a count", () => {
  const { f, overlay } = docsFixture("mp-own-prose", () => {});
  try {
    const env = { HUNCH_PRIVATE_DIR: overlay };
    assert.equal(cli(f, ["memory-policy", "migrate"], env).status, 0);
    for (const [id, statement] of [["con_mpcown01", "Engineering Memory"], ["con_mpcown02", "rate limiter"]] as const) {
      writeFileSync(join(overlay, "constraints", `${id}.json`), JSON.stringify({ ...CON(id), statement }));
    }
    const file = join(f.root, "CLAUDE.md");
    const doc = `${readFileSync(file, "utf8").replace("**0 decisions", "**7 decisions")}\nThe corporate limiters stay.\n`;
    writeFileSync(file, doc);
    const idle = cli(f, ["memory-policy", "migrate"], env);
    assert.equal(idle.status, 0, idle.out);
    assert.equal(readFileSync(file, "utf8"), doc);
    // A doc that really shows a private rule is cleaned with its counts kept.
    writeFileSync(file, doc.replace("<!-- HUNCH:END -->", "- **[warning]** x _(con_mpcown01)_\n<!-- HUNCH:END -->"));
    const cleaned = cli(f, ["memory-policy", "migrate"], env);
    assert.equal(cleaned.status, 0, cleaned.out);
    assert.doesNotMatch(readFileSync(file, "utf8"), /con_mpcown01/);
    assert.match(readFileSync(file, "utf8"), /\*\*7 decisions/);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate checks the generated exports outside a git repository too", () => {
  const { f, overlay } = docsFixture("mp-nogit", (root) => {
    const dir = join(root, "a", "b", "c", "d", "e", "f");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "adr.md"), `<!-- hunch:generated -->\n${LONG_RULE}\n`);
  }, LONG_RULE);
  try {
    rmSync(join(f.root, ".git"), { recursive: true, force: true });
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 1, r.out);
    assert.match(r.stdout, /a\/b\/c\/d\/e\/f\/adr\.md STILL PUBLISHES private record\(s\): con_mpc674moved/);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate says when it could not check the wiki, and writes nothing to it", () => {
  const { f, overlay } = docsFixture("mp-wiki-error", () => {});
  try {
    const env = { HUNCH_PRIVATE_DIR: overlay };
    const made = cli(f, ["wiki", "--heal", "--no-llm"]);
    assert.equal(made.status, 0, made.out);
    const manifest = join(f.root, ".hunch", "wiki-manifest.json");
    const snapshot = () => [manifest, ...readdirSync(join(f.root, "wiki")).map((name) => join(f.root, "wiki", name))]
      .map((path) => [path, statSync(path).mtimeMs, statSync(path).isFile() ? readFileSync(path, "utf8") : "dir"]);
    const index = join(f.root, "wiki", "README.md");
    rmSync(index);
    mkdirSync(index); // reading it fails on every platform
    const before = snapshot();
    const r = cli(f, ["memory-policy", "migrate"], env);
    assert.equal(r.status, 1, r.out);
    assert.match(r.stdout, /^1 record\(s\) moved/m);
    assert.match(r.stdout, /the generated wiki was NOT CHECKED for private records: EISDIR/);
    assert.deepEqual(snapshot(), before, "migrate only reads the wiki");
    writeFileSync(manifest, "{ SECRETRULE");
    const broken = cli(f, ["memory-policy", "migrate"], env);
    assert.equal(broken.status, 1, broken.out);
    assert.match(broken.stdout, /the generated wiki was NOT CHECKED .*wiki-manifest\.json cannot be read/);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate fails closed when it cannot place a newer block's rule list", () => {
  const { f, overlay } = docsFixture("mp-newer-unplaced", (root, doc) => {
    writeFileSync(join(root, "CLAUDE.md"), asNewer(doc, "* reworded beyond recognition").replace(/^### .*$/m, "### What must hold"));
    mkdirSync(join(root, ".github"));
    writeFileSync(join(root, ".github", "copilot-instructions.md"), asNewer(doc, "* reworded").replace("<!-- HUNCH:END -->", "### More\n* a second list, reworded\n<!-- HUNCH:END -->"));
    writeFileSync(join(root, "AGENTS.md"), asNewer(doc, `* ${LONG_RULE.slice(0, 60).replace("beta", "**beta** ")}`).replace(/^### .*$/m, "### What must hold"));
  }, LONG_RULE);
  try {
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 1, r.out);
    assert.match(r.stdout, /CLAUDE\.md MAY STILL PUBLISH moved private records/);
    assert.match(r.stdout, /copilot-instructions\.md MAY STILL PUBLISH/, "a second list elsewhere in the block");
    assert.match(r.stdout, /AGENTS\.md STILL PUBLISHES private record\(s\): con_mpc674moved/, "a shortened copy is recognized");
    assert.doesNotMatch(r.stdout, /checked:/);
    assert.doesNotMatch(r.out, /SECRETRULE/, "the private text is never printed");
    // Follow the advice.
    assert.equal(cli(f, ["grounding", "--refresh", "--force"], { HUNCH_PRIVATE_DIR: overlay }).status, 0);
    const again = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(again.status, 0, again.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate names a doc whose damaged markers leave the old rule as body text, on every run", () => {
  const { f, overlay } = docsFixture("mp-damaged", (root, doc) => {
    writeFileSync(join(root, "CLAUDE.md"), doc.replace("<!-- HUNCH:END -->\n", ""));
  }, LONG_RULE);
  try {
    for (const run of ["first", "second"]) {
      const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
      assert.equal(r.status, 1, `${run}: ${r.out}`);
      assert.match(r.stdout, /CLAUDE\.md STILL PUBLISHES private record\(s\): con_mpc674moved/, run);
      assert.match(r.stdout, /remove any private rule text from CLAUDE\.md by hand/, run);
      assert.doesNotMatch(r.out, /SECRETRULE/);
    }
    assert.match(readFileSync(join(f.root, "CLAUDE.md"), "utf8"), /SECRETRULE/, "text outside the block is not deleted");
  } finally { cleanupDir(f.base); }
});

test("§9 a migrate rerun that moves nothing still cleans a doc that shows a private rule, and leaves the others alone", () => {
  let published = "";
  const { f, overlay } = docsFixture("mp-rerun", (_root, doc) => { published = doc; });
  try {
    const first = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(first.status, 0, first.out);
    const untouched = readFileSync(join(f.root, "CLAUDE.md"), "utf8").replace("**0 decisions", "**7 decisions");
    writeFileSync(join(f.root, "CLAUDE.md"), untouched);
    writeFileSync(join(f.root, "AGENTS.md"), published); // as after a doc the first run could not write
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /^0 record\(s\) moved/m);
    assert.match(r.stdout, /grounding docs updated .*AGENTS\.md/);
    assert.doesNotMatch(readFileSync(join(f.root, "AGENTS.md"), "utf8"), /con_mpc674moved/);
    assert.equal(readFileSync(join(f.root, "CLAUDE.md"), "utf8"), untouched);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate ignores a bare id in the user's own prose and text a public rule shares", () => {
  const { f, overlay } = docsFixture("mp-prose", (root, doc) => {
    writeFileSync(join(root, "CLAUDE.md"), `${doc}\nSee con_mpc674moved for the reason.\nAlways validate every request before it is stored in the database.\n`);
    writeRecord(root, "constraints", { ...CON("con_mpc674public"), statement: "Always validate every request before it is stored in the database." });
    setPolicy(root, { home: "overlay", public_kinds: ["constraints"] });
  }, "Always validate every request before it is stored in the database, except for TENANTX.");
  try {
    // Move one rule by hand: the policy keeps the public one.
    mkdirSync(join(overlay, "constraints"), { recursive: true });
    const file = join(f.root, ".hunch", "constraints", "con_mpc674moved.json");
    writeFileSync(join(overlay, "constraints", "con_mpc674moved.json"), readFileSync(file));
    rmSync(file);
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.stdout, /STILL PUBLISHES/);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate names the generated wiki pages and exports that still show a moved record", () => {
  const { f, overlay } = docsFixture("mp-generated", (root) => {
    writeRecord(root, "decisions", {
      id: "dec_mpc674moved", title: "Keep the SECRETPLAN ledger", topic: null, status: "accepted", context: "why it matters here",
      decision: "SECRETPLAN text goes here", consequences: [], alternatives_rejected: [], related_components: [], related_files: [],
      supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, date: "2026-01-01T00:00:00Z",
      provenance: { source: "human_confirmed", confidence: 1, evidence: [] },
    } as { id: string });
    mkdirSync(join(root, "src"));
    for (const name of ["a", "b", "c", "d"]) writeFileSync(join(root, "src", `${name}.ts`), `export function ${name}(x: number): number { return x + 1; }\n`);
  });
  try {
    const env = { HUNCH_PRIVATE_DIR: overlay };
    // --heal: this fixture has no component, only the decision pages.
    for (const args of [["index", "--no-auto-commit"], ["wiki", "--heal", "--no-llm"], ["export-adr"], ["export-hld"]]) {
      const made = cli(f, args);
      assert.equal(made.status, 0, `${args.join(" ")}: ${made.out}`);
    }
    assert.match(readFileSync(join(f.root, "wiki", "now.md"), "utf8"), /SECRETPLAN/);
    const r = cli(f, ["memory-policy", "migrate"], env);
    assert.equal(r.status, 1, r.out);
    assert.match(r.stdout, /wiki\/now\.md STILL PUBLISHES private record\(s\): .*dec_mpc674moved.*hunch wiki --heal/);
    assert.match(r.stdout, /docs\/adr\/\S+\.md STILL PUBLISHES private record\(s\): dec_mpc674moved/);
    assert.match(r.stdout, /HLD\.md STILL PUBLISHES/i);
    assert.doesNotMatch(r.out, /SECRETPLAN/);
    // Follow the advice.
    rmSync(join(f.root, "docs"), { recursive: true });
    const heal = cli(f, ["wiki", "--heal", "--no-llm"], env);
    assert.equal(heal.status, 0, heal.out);
    const again = cli(f, ["memory-policy", "migrate"], env);
    assert.equal(again.status, 0, again.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate in a linked worktree with an untracked .hunch/ says the doc still publishes the rule", () => {
  const { f, overlay } = docsFixture("mp-migrate-linked", (root) => writeFileSync(join(root, ".gitignore"), ".hunch/\n"));
  try {
    const linked = join(f.base, "linked");
    git(f.root, f.env, "worktree", "add", "-q", "-b", "linked", linked);
    const rule = writeRecord(linked, "constraints", CON("con_mpc674moved"));
    setPolicy(linked, { home: "overlay", public_kinds: [] });
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay }, linked);
    assert.equal(existsSync(rule), false, r.out);
    assert.equal(r.status, 1, r.out);
    assert.match(r.stdout, /CLAUDE\.md STILL PUBLISHES private record\(s\): con_mpc674moved/);
    assert.match(r.stdout, /remove those rule lines from the doc\(s\) here by hand, then run `hunch memory-policy migrate` again/);
    const forced = cli(f, ["grounding", "--refresh", "--force"], { HUNCH_PRIVATE_DIR: overlay }, linked);
    assert.match(readFileSync(join(linked, "CLAUDE.md"), "utf8"), /con_mpc674moved/, `a forced refresh does nothing here, so it is not advised: ${forced.out}`);
    // Follow the advice.
    const file = join(linked, "CLAUDE.md");
    writeFileSync(file, readFileSync(file, "utf8").split("\n").filter((line) => !line.includes("con_mpc674moved")).join("\n"));
    const again = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay }, linked);
    assert.equal(again.status, 0, again.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate --dry-run lists the move and writes nothing", () => {
  const { f, overlay, finding, constraint } = migrateFixture("mp-dry");
  try {
    const before = readFileSync(finding, "utf8");
    const r = cli(f, ["memory-policy", "migrate", "--dry-run"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /fnd_mpcmove01/, "the dry run lists what would move");
    assert.equal(readFileSync(finding, "utf8"), before, "the public finding is untouched");
    assert.equal(existsSync(constraint), true);
    assert.deepEqual(overlayFiles(overlay).filter((p) => p.includes("fnd_mpcmove01")), [], "nothing is written to the overlay");
    assert.equal(git(f.root, f.env, "status", "--porcelain"), "", "the working tree is unchanged");
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate without an overlay is Refused, exit 1, and moves nothing", () => {
  const { f, finding } = migrateFixture("mp-noov");
  try {
    const r = cli(f, ["memory-policy", "migrate"]);
    assert.match(r.out, /Refused/, `migrate without an overlay did not refuse:\n${r.out}`);
    assert.doesNotMatch(r.out, /unknown command/i, r.out);
    assert.equal(r.status, 1, r.out);
    assert.equal(existsSync(finding), true, "the public finding is kept");
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate keeps both copies and fails when the overlay holds a different version of the id", () => {
  const { f, overlay, finding } = migrateFixture("mp-conflict");
  try {
    mkdirSync(join(overlay, "findings"), { recursive: true });
    const overlayCopy = join(overlay, "findings", "fnd_mpcmove01.json");
    writeFileSync(overlayCopy, `${JSON.stringify({ ...FINDING("fnd_mpcmove01"), title: "older overlay copy" }, null, 2)}\n`);
    const overlayBefore = readFileSync(overlayCopy, "utf8");
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.match(r.out, /conflict.*fnd_mpcmove01|fnd_mpcmove01.*conflict/i, `the conflict is named:\n${r.out}`);
    assert.equal(r.status, 1, r.out);
    assert.equal(existsSync(finding), true, "the public copy is kept");
    assert.equal(readFileSync(overlayCopy, "utf8"), overlayBefore, "the overlay copy is untouched");
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate treats an overlay file the loader skipped as a conflict, never overwriting it", () => {
  for (const [label, body] of [
    ["mp-invalid", `${JSON.stringify({ ...FINDING("fnd_mpcmove01"), severity: "not-a-valid-severity" }, null, 2)}\n`],
    ["mp-corrupt", "{ not json"],
    ["mp-tombstone", ""],
  ] as const) {
    const { f, overlay, finding } = migrateFixture(label);
    try {
      mkdirSync(join(overlay, "findings"), { recursive: true });
      const overlayCopy = join(overlay, "findings", "fnd_mpcmove01.json");
      writeFileSync(overlayCopy, body);
      const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
      assert.match(r.out, /conflict.*fnd_mpcmove01|fnd_mpcmove01.*conflict/i, `${label}: the conflict is named:\n${r.out}`);
      assert.equal(r.status, 1, `${label}: ${r.out}`);
      assert.equal(existsSync(finding), true, `${label}: the public copy is kept`);
      assert.equal(readFileSync(overlayCopy, "utf8"), body, `${label}: the overlay file is untouched`);
    } finally { cleanupDir(f.base); }
  }
});

test("§9 memory-policy migrate fails when a misnamed public copy of a moved record remains", () => {
  for (const [label, strayOnly] of [["mp-stray-only", true], ["mp-stray-beside", false]] as const) {
    const { f, overlay, finding } = migrateFixture(label);
    try {
      const stray = join(f.root, ".hunch", "findings", strayOnly ? "fnd_mpcmove01.orig.json" : "fnd_mpcmove01_BASE_1.json");
      writeFileSync(stray, readFileSync(finding, "utf8"));
      if (strayOnly) git(f.root, f.env, "rm", "-q", join(".hunch", "findings", "fnd_mpcmove01.json"));
      for (const pass of [1, 2]) {
        const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
        assert.match(r.out, /leftover.*fnd_mpcmove01|fnd_mpcmove01.*leftover/i, `${label} pass ${pass}: the remaining public copy is named:\n${r.out}`);
        assert.equal(r.status, 1, `${label} pass ${pass}: ${r.out}`);
      }
      assert.equal(existsSync(stray), true, `${label}: a misnamed copy is never deleted unseen`);
    } finally { cleanupDir(f.base); }
  }
});

test("§9 memory-policy migrate --dry-run reports a record held only by a misnamed public file as a leftover", () => {
  const { f, overlay, finding } = migrateFixture("mp-dry-stray");
  try {
    const stray = join(f.root, ".hunch", "findings", "fnd_mpcmove01.orig.json");
    writeFileSync(stray, readFileSync(finding, "utf8"));
    git(f.root, f.env, "rm", "-q", join(".hunch", "findings", "fnd_mpcmove01.json"));
    const r = cli(f, ["memory-policy", "migrate", "--dry-run"], { HUNCH_PRIVATE_DIR: overlay });
    assert.match(r.out, /leftover.*fnd_mpcmove01|fnd_mpcmove01.*leftover/i, `the dry run predicts the leftover:\n${r.out}`);
    assert.doesNotMatch(r.out, /would move findings fnd_mpcmove01/, r.out);
    assert.equal(r.status, 1, r.out);
    assert.deepEqual(overlayFiles(overlay).filter((p) => p.includes("fnd_mpcmove01")), [], "nothing is written to the overlay");
    assert.equal(existsSync(stray), true);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate reads each kind once after moving, not once per moved record", () => {
  const { f, overlay, finding } = migrateFixture("mp-reload");
  try {
    writeFileSync(join(f.root, ".hunch", "findings", "fnd_mpcmove01_BASE_1.json"), readFileSync(finding, "utf8"));
    for (const id of ["fnd_mpcmove02", "fnd_mpcmove03", "fnd_mpcmove04"]) writeRecord(f.root, "findings", FINDING(id));
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 1, r.out);
    const warnings = r.out.split("\n").filter((line) => line.includes("fnd_mpcmove01_BASE_1.json"));
    assert.ok(warnings.length <= 2, `the stray copy is warned about once per read of the kind, not per moved record (${warnings.length}):\n${r.out}`);
    for (const id of ["fnd_mpcmove02", "fnd_mpcmove03", "fnd_mpcmove04"]) assert.match(r.out, new RegExp(`moved findings ${id}`), r.out);
    assert.match(r.out, /leftover.*fnd_mpcmove01/, r.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy migrate reports an id no file name can hold as an unsafe-id conflict and never throws", () => {
  for (const [label, overlayCopy] of [["mp-unsafe", false], ["mp-unsafe-dup", true]] as const) {
    const { f, overlay } = migrateFixture(label);
    try {
      const body = `${JSON.stringify(FINDING("fnd bad id"), null, 2)}\n`;
      const publicFile = join(f.root, ".hunch", "findings", "odd.json");
      writeFileSync(publicFile, body);
      if (overlayCopy) {
        mkdirSync(join(overlay, "findings"), { recursive: true });
        writeFileSync(join(overlay, "findings", "odd.json"), body);
      }
      const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
      assert.match(r.out, /conflict: findings fnd bad id .*unsafe/i, `${label}: the unsafe id is named as such:\n${r.out}`);
      assert.doesNotMatch(r.out, /loader could not read|refusing unsafe JSON record id|\n\s+at /, `${label}: no misleading message or stack trace:\n${r.out}`);
      assert.equal(r.status, 1, `${label}: ${r.out}`);
      assert.equal(existsSync(publicFile), true, `${label}: the public copy is kept`);
      assert.match(r.out, /moved findings fnd_mpcmove01/, `${label}: other records still move:\n${r.out}`);
    } finally { cleanupDir(f.base); }
  }
});

test("§9 memory-policy migrate reports a record it could not delete as a conflict and still reports every move and the summary", (t) => {
  if (process.getuid?.() === 0) return t.skip("root ignores file permissions");
  const { f, overlay } = migrateFixture("mp-undeletable");
  const dir = join(f.root, ".hunch", "findings");
  const locked = writeRecord(f.root, "findings", FINDING("fnd_mpcmove02"));
  writeRecord(f.root, "findings", FINDING("fnd_mpcmove03"));
  const win = process.platform === "win32";
  let holder: ReturnType<typeof spawn> | undefined;
  try {
    if (win) {
      // Node opens files with delete sharing, so hold this one from PowerShell: readable, not deletable.
      const ready = join(f.base, "lock-ready");
      holder = spawn("powershell.exe", ["-NoProfile", "-Command",
        `$s=[IO.File]::Open('${locked}','Open','Read','Read'); New-Item -ItemType File '${ready}' | Out-Null; Start-Sleep 120`], { stdio: "ignore" });
      const deadline = Date.now() + 30_000;
      while (!existsSync(ready)) {
        if (Date.now() > deadline) throw new Error("the lock holder never became ready");
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    } else {
      chmodSync(dir, 0o555);
    }
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    if (win) {
      assert.match(r.out, /conflict: findings fnd_mpcmove02 could not be moved/, `the failed record is named:\n${r.out}`);
      for (const id of ["fnd_mpcmove01", "fnd_mpcmove03"]) assert.match(r.out, new RegExp(`moved findings ${id}`), `moves before and after the failure are reported:\n${r.out}`);
    } else {
      // Every delete in the read-only directory fails: each record is a conflict, none moved.
      for (const id of ["fnd_mpcmove01", "fnd_mpcmove02", "fnd_mpcmove03"]) assert.match(r.out, new RegExp(`conflict: findings ${id} could not be moved`), r.out);
    }
    assert.match(r.out, /record\(s\) moved to/, `the summary still prints:\n${r.out}`);
    assert.equal(r.status, 1, r.out);
    assert.equal(existsSync(locked), true, "the record that could not be deleted is kept");
  } finally {
    holder?.kill();
    if (!win) chmodSync(dir, 0o755);
    cleanupDir(f.base);
  }
});

test("§9 memory-policy migrate fails while a public file the loader skipped remains, in the dry run too", () => {
  for (const [label, dryRun, setup] of [
    ["mp-skip-corrupt", false, (dir: string) => writeFileSync(join(dir, "fnd_mpcbad01.json"), "{ not json")],
    ["mp-skip-corrupt-dry", true, (dir: string) => writeFileSync(join(dir, "fnd_mpcbad01.json"), "{ not json")],
    ["mp-skip-stray-dry", true, (dir: string) => writeFileSync(join(dir, "fnd_mpcmove01_BASE_1.json"), readFileSync(join(dir, "fnd_mpcmove01.json"), "utf8"))],
  ] as const) {
    const { f, overlay } = migrateFixture(label);
    try {
      const dir = join(f.root, ".hunch", "findings");
      setup(dir);
      const before = readdirSync(dir).filter((n) => n !== "fnd_mpcmove01.json");
      const r = cli(f, ["memory-policy", "migrate", ...(dryRun ? ["--dry-run"] : [])], { HUNCH_PRIVATE_DIR: overlay });
      assert.match(r.out, /findings: 1 public file\(s\) the loader skipped/, `${label}: the skipped file is reported:\n${r.out}`);
      assert.equal(r.status, 1, `${label}: ${r.out}`);
      for (const name of before) assert.equal(existsSync(join(dir, name)), true, `${label}: ${name} is never deleted unseen`);
    } finally { cleanupDir(f.base); }
  }
});

test("§9 memory-policy migrate moves single-file kinds whose ids never name a file (entities)", () => {
  const { f, overlay } = migrateFixture("mp-entities");
  try {
    const entity = { schema: "nuryel.entity/1", id: "customer:clinic-7", kind: "customer", name: "Clinic 7", scope: { kind: "organization", id: "acme" },
      refs: [{ system: "crm", object_type: "event", object_key: "10042", version: "2", observed_at: "2026-09-07T12:00:00Z" }],
      attributes: { tier: "key" }, lifecycle: "active", provenance: { source: "imported:crm", confidence: 0.9, evidence: ["crm row a1"] },
      created_at: "2026-09-07T12:00:00Z", updated_at: "2026-09-07T12:00:00Z" };
    mkdirSync(join(f.root, ".hunch", "entities"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "entities", "index.json"), `${JSON.stringify([entity], null, 2)}\n`);
    const dry = cli(f, ["memory-policy", "migrate", "--dry-run"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /would move entities customer:clinic-7/, dry.out);
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /moved entities customer:clinic-7/, r.out);
    const store = open(f.root, overlay);
    try {
      assert.equal(store.getPrivateRec("entities", "customer:clinic-7")?.id, "customer:clinic-7", "the entity now lives in the overlay");
    } finally { store.close(); }
  } finally { cleanupDir(f.base); }
});

function entityRecord(name = "Clinic 7"): Record<string, unknown> {
  return { schema: "nuryel.entity/1", id: "customer:clinic-7", kind: "customer", name, scope: { kind: "organization", id: "acme" },
    refs: [{ system: "crm", object_type: "event", object_key: "10042", version: "2", observed_at: "2026-09-07T12:00:00Z" }],
    attributes: { tier: "key" }, lifecycle: "active", provenance: { source: "imported:crm", confidence: 0.9, evidence: ["crm row a1"] },
    created_at: "2026-09-07T12:00:00Z", updated_at: "2026-09-07T12:00:00Z" };
}

test("§9 memory-policy migrate never overwrites an overlay index entry the loader skipped, nor a non-array overlay index", () => {
  for (const [label, overlayText] of [
    ["mp-ent-newer", `${JSON.stringify([{ ...entityRecord("Clinic 7 v2"), schema: "nuryel.entity/2" }], null, 2)}\n`],
    ["mp-ent-object", "{}\n"],
  ] as const) {
    const { f, overlay } = migrateFixture(label);
    try {
      const publicIndex = join(f.root, ".hunch", "entities", "index.json");
      mkdirSync(dirname(publicIndex), { recursive: true });
      writeFileSync(publicIndex, `${JSON.stringify([entityRecord()], null, 2)}\n`);
      const overlayIndex = join(overlay, "entities", "index.json");
      mkdirSync(dirname(overlayIndex), { recursive: true });
      writeFileSync(overlayIndex, overlayText);
      const publicBefore = readFileSync(publicIndex, "utf8");
      const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
      assert.match(r.out, /conflict: entities customer:clinic-7 has an overlay file the loader could not read/, `${label}:\n${r.out}`);
      assert.equal(r.status, 1, `${label}: ${r.out}`);
      assert.equal(readFileSync(overlayIndex, "utf8"), overlayText, `${label}: the overlay index is untouched`);
      assert.equal(readFileSync(publicIndex, "utf8"), publicBefore, `${label}: the public copy is kept`);
    } finally { cleanupDir(f.base); }
  }
});

test("§9 memory-policy migrate reports an id two public index entries share as a conflict and writes nothing for it", () => {
  for (const [label, second] of [
    ["mp-ent-dup-valid", entityRecord("Clinic 7 renamed")],
    ["mp-ent-dup-invalid", { id: "customer:clinic-7", schema: "nuryel.entity/2" }],
  ] as const) {
    const { f, overlay } = migrateFixture(label);
    try {
      const publicIndex = join(f.root, ".hunch", "entities", "index.json");
      mkdirSync(dirname(publicIndex), { recursive: true });
      writeFileSync(publicIndex, `${JSON.stringify([entityRecord(), second], null, 2)}\n`);
      const publicBefore = readFileSync(publicIndex, "utf8");
      for (const dryRun of [true, false]) {
        const r = cli(f, ["memory-policy", "migrate", ...(dryRun ? ["--dry-run"] : [])], { HUNCH_PRIVATE_DIR: overlay });
        assert.match(r.out, /conflict: entities customer:clinic-7 is held by 2 public index entries/, `${label}:\n${r.out}`);
        assert.doesNotMatch(r.out, /move(d)? entities customer:clinic-7/, `${label}: never reported moved:\n${r.out}`);
        assert.equal(r.status, 1, `${label}: ${r.out}`);
        assert.equal(readFileSync(publicIndex, "utf8"), publicBefore, `${label}: both public entries are kept`);
        assert.equal(existsSync(join(overlay, "entities", "index.json")), false, `${label}: nothing is written to the overlay`);
      }
    } finally { cleanupDir(f.base); }
  }
});

test("§9 memory-policy migrate deletes the public copy when the overlay already holds the same record", () => {
  const { f, overlay, finding } = migrateFixture("mp-same");
  try {
    mkdirSync(join(overlay, "findings"), { recursive: true });
    writeFileSync(join(overlay, "findings", "fnd_mpcmove01.json"), readFileSync(finding, "utf8"));
    const r = cli(f, ["memory-policy", "migrate"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(r.status, 0, r.out);
    assert.equal(existsSync(finding), false, "the duplicate public copy is deleted");
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy forget drops this machine's profile entry for the origin", () => {
  const f = fixture("mp-forget", origin("mp-forget"));
  try {
    const overlay = join(f.base, "overlay", ".hunch");
    mkdirSync(overlay, { recursive: true });
    writeRepoProfile(f.root, { privateDir: overlay, mode: "private", autoCommit: true });
    const r = cli(f, ["memory-policy", "forget"]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /removed/i, r.out);
    assert.equal(readRepoProfile(f.root), null, "the entry is gone");
    const again = cli(f, ["memory-policy", "forget"]);
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /no profile entry/i, again.out);
  } finally { cleanupDir(f.base); }
});

test("§9 memory-policy status and doctor warn about public_kinds names that are not kinds", () => {
  const f = fixture("mp-unknown", null);
  try {
    setPolicy(f.root, { home: "overlay", public_kinds: ["constraint", "policies"] });
    for (const args of [["memory-policy", "status"], ["doctor"]]) {
      const r = cli(f, args);
      assert.match(r.out, /unknown kind\(s\) in public_kinds: constraint, policies/, `${args.join(" ")}:\n${r.out}`);
    }
  } finally { cleanupDir(f.base); }
});

// ---------------------------------------------------------------- §10 CI

function jobBlock(workflow: string, name: string): string {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `  ${name}:`);
  assert.notEqual(start, -1, `workflow is missing the ${name} job`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[index])) { end = index; break; }
  }
  return lines.slice(start, end).join("\n");
}

/** Each `      - ` step of a job, with its whole body. */
function steps(job: string): string[] {
  const out: string[] = [];
  for (const line of job.split("\n")) {
    if (/^      - /.test(line)) out.push(line);
    else if (out.length) out[out.length - 1] += `\n${line}`;
  }
  return out;
}

test("§10 CI runs memory-policy check against the PR base on every PR leg, fast path included", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8").replace(/\r\n/g, "\n");
  for (const leg of ["ci-node22", "gate-node24"]) {
    const gate = steps(jobBlock(ci, leg)).filter((step) => /memory-policy\s+check/.test(step));
    assert.equal(gate.length, 1, `the ${leg} job has exactly one memory-policy check step`);
    const step = gate[0];
    assert.match(step, /--base\s+"?origin\/\$\{\{\s*github\.base_ref\s*\}\}"?|--base\s+"?origin\/\$\{?BASE_REF\}?"?/, `the check runs against the PR base:\n${step}`);
    const condition = /^\s+if:\s*(.+)$/m.exec(step)?.[1] ?? "";
    assert.match(condition, /github\.event_name\s*==\s*'pull_request'/, `the step is PR-only:\n${step}`);
    assert.doesNotMatch(condition, /MEMORY_ONLY|memory_only/, "the gate is not skipped on the memory-only fast path");
    assert.doesNotMatch(step, /src\/cli\/index\.ts\s+index\b|\bhunch\s+index\b/, "the gate stays cheap: no index");
  }
});

test("§10 the memory-policy gate runs the BASE branch's CLI, before any PR code or dependency runs in the leg", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8").replace(/\r\n/g, "\n");
  for (const leg of ["ci-node22", "gate-node24"]) {
    const legSteps = steps(jobBlock(ci, leg));
    const gateAt = legSteps.findIndex((step) => /memory-policy\s+check/.test(step));
    const step = legSteps[gateAt] ?? "";
    // A PR edits its own src/ and package-lock: the gate must execute neither.
    assert.doesNotMatch(step, /\b(tsx|node|hunch)\s+(--\S+\s+)*"?(\.\/)?(src\/cli\/index\.ts|dist\/cli\/index\.js)/, `the gate must not run the checkout's CLI:\n${step}`);
    assert.match(step, /git worktree add\b[^\n]*\$RUNNER_TEMP\/base[^\n]*origin\/\$\{BASE_REF\}/, `the gate checks out the base into its own worktree:\n${step}`);
    assert.match(step, /npm ci\b[^\n]*--ignore-scripts/, `the base install runs no lifecycle scripts:\n${step}`);
    assert.match(step, /node\s+"?\$base\/dist\/cli\/index\.js"?\s+memory-policy\s+check/, `the gate runs the base's built CLI (no tsx: a PR tsconfig must not steer it):\n${step}`);
    const installAt = legSteps.findIndex((s) => /^\s+run:\s*npm ci\s*$/m.test(s));
    assert.ok(gateAt >= 0 && installAt > gateAt, `${leg}: the gate (step ${gateAt}) runs before the PR's own npm ci (step ${installAt})`);
  }
});

// ---------------------------------------------------------------- §11 ship-memory

function shipFixture(): { base: string; work: string; other: string; git: (cwd: string, ...args: string[]) => string } {
  const base = tempDir("hunch-mpc-ship-");
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
  const g = (cwd: string, ...args: string[]) => git(cwd, env, ...args);
  const originDir = join(base, "origin.git");
  const work = join(base, "work");
  const other = join(base, "other");
  g(base, "init", "-q", "--bare", "-b", "main", originDir);
  g(base, "init", "-q", "-b", "main", work);
  for (const dir of [work]) {
    g(dir, "config", "user.email", "test@example.com");
    g(dir, "config", "user.name", "Test");
    g(dir, "config", "commit.gpgsign", "false");
  }
  mkdirSync(join(work, ".hunch", "decisions"), { recursive: true });
  writeFileSync(join(work, ".hunch", "decisions", "dec_1.json"), `${JSON.stringify({ id: "dec_1", title: "seed" })}\n`);
  g(work, "add", ".");
  g(work, "commit", "-q", "-m", "seed");
  g(work, "remote", "add", "origin", originDir);
  g(work, "push", "-q", "origin", "main");
  g(work, "fetch", "-q", "origin");
  g(base, "clone", "-q", originDir, other);
  g(other, "config", "user.email", "other@example.com");
  g(other, "config", "user.name", "Other");
  g(other, "config", "commit.gpgsign", "false");
  return { base, work, other, git: g };
}

function ship(work: string, ...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", join(process.cwd(), "tooling", "ship-memory.mjs"), "--cwd", work, ...args], { encoding: "utf8", timeout: 120_000 });
}

test("§11 ship-memory under a home=overlay policy stands down: exit 0, the message, no fetch, no push", () => {
  const s = shipFixture();
  try {
    // A memory commit this machine would otherwise ship, and a new origin/main it would fetch.
    mkdirSync(join(s.work, ".hunch", "tasks"), { recursive: true });
    writeFileSync(join(s.work, ".hunch", "tasks", "htask_1.json"), `${JSON.stringify({ id: "htask_1", title: "a task" })}\n`);
    s.git(s.work, "add", "--", ".hunch/tasks/htask_1.json");
    s.git(s.work, "commit", "-q", "-m", "a task");
    writeFileSync(join(s.other, "OTHER.md"), "moved on\n");
    s.git(s.other, "add", "OTHER.md");
    s.git(s.other, "commit", "-q", "-m", "origin moves");
    s.git(s.other, "push", "-q", "origin", "main");
    const trackedBefore = s.git(s.work, "rev-parse", "refs/remotes/origin/main");
    setPolicy(s.work, { home: "overlay" }); // uncommitted working-tree config

    const run = ship(s.work);
    assert.match(run.stdout, /memory policy routes memory to the overlay; the shipper is not needed here/, `${run.stdout}${run.stderr}`);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(s.git(s.work, "rev-parse", "refs/remotes/origin/main"), trackedBefore, "the shipper fetched nothing");
    assert.equal(s.git(s.work, "ls-remote", "origin", "refs/heads/memory/*"), "", "the shipper pushed nothing");
  } finally { cleanupDir(s.base); }
});

test("§11 ship-memory without a policy is unchanged but prints the deprecation line to stderr", () => {
  const s = shipFixture();
  try {
    mkdirSync(join(s.work, ".hunch", "tasks"), { recursive: true });
    writeFileSync(join(s.work, ".hunch", "tasks", "htask_1.json"), `${JSON.stringify({ id: "htask_1", title: "a task" })}\n`);
    s.git(s.work, "add", "--", ".hunch/tasks/htask_1.json");
    s.git(s.work, "commit", "-q", "-m", "a task");
    const run = ship(s.work, "--dry-run");
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /would push 1 commit\(s\) \(1 path\(s\)\) to memory\//, "the shipper still plans as before");
    assert.ok(run.stderr.includes("ship-memory is deprecated: set a memory policy (hunch memory-policy) instead"), `stderr lacks the deprecation line:\n${run.stderr}`);
  } finally { cleanupDir(s.base); }
});

// ---------------------------------------------------------------- §12 unreadable policy

const BROKEN_POLICY = "{\"memory\":{\"home\":\"overlay\",}}";

test("§12 doctor and memory-policy status report an unreadable config.json as blocking; doctor exits 1", () => {
  const f = fixture("unreadable-doctor", null);
  try {
    mkdirSync(join(f.root, ".hunch"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "config.json"), BROKEN_POLICY);
    const d = cli(f, ["doctor"]);
    assert.match(d.out, /memory policy: ⛔ \.hunch\/config\.json cannot be parsed[^\n]*captures are REFUSED/, d.out);
    assert.equal(d.status, 1, d.out);
    const s = cli(f, ["memory-policy", "status"]);
    assert.match(s.out, /memory policy: ⛔ \.hunch\/config\.json cannot be parsed/, s.out);
    assert.equal(s.status, 1, s.out);

    // A min_version beside an unreadable policy is still reported.
    writeFileSync(join(f.root, ".hunch", "config.json"), "{\"memory\":{\"Home\":\"overlay\",\"min_version\":\"99.0.0\"}}");
    const both = cli(f, ["doctor"]);
    assert.match(both.out, /memory policy: ⛔ [^\n]*Home/, both.out);
    assert.match(both.out, /requires Hunch 99\.0\.0 or newer/, both.out);
  } finally { cleanupDir(f.base); }
});

test("§12 memory-policy check fails on an unreadable head config; an unreadable base config is warned about and the head policy judges", () => {
  const f = fixture("unreadable-check", null);
  try {
    git(f.root, f.env, "checkout", "-q", "-b", "feature");
    mkdirSync(join(f.root, ".hunch"), { recursive: true });
    writeFileSync(join(f.root, ".hunch", "config.json"), BROKEN_POLICY);
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "broken policy");
    const head = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.match(head.out, /config\.json cannot be parsed/, head.out);
    assert.equal(head.status, 1, head.out);

    // The broken config lands on main; a branch that fixes it is judged by its own policy.
    git(f.root, f.env, "checkout", "-q", "main");
    git(f.root, f.env, "merge", "-q", "--ff-only", "feature");
    git(f.root, f.env, "checkout", "-q", "-b", "fix");
    setPolicy(f.root, { home: "overlay" });
    writeRecord(f.root, "findings", FINDING("fnd_mpcbroken1"));
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "fix policy, add a finding");
    const fixed = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.match(fixed.out, /base .*config\.json.*cannot be parsed/, fixed.out);
    assert.match(fixed.out, /fnd_mpcbroken1/, "the head policy still judges the finding");
    assert.equal(fixed.status, 1, fixed.out);

    // Dropping the policy instead of repairing it does not lift the gate: an unreadable
    // base is judged as the strictest policy.
    writeFileSync(join(f.root, ".hunch", "config.json"), "{\"firmness\":\"advisory\"}\n");
    git(f.root, f.env, "add", "-A");
    git(f.root, f.env, "commit", "-qm", "drop the policy");
    const dropped = cli(f, ["memory-policy", "check", "--base", "main"]);
    assert.match(dropped.out, /fnd_mpcbroken1/, dropped.out);
    assert.equal(dropped.status, 1, dropped.out);
  } finally { cleanupDir(f.base); }
});

test("§12 ship-memory refuses to ship under an unreadable config.json: exit 1, no push", () => {
  const s = shipFixture();
  try {
    mkdirSync(join(s.work, ".hunch", "tasks"), { recursive: true });
    writeFileSync(join(s.work, ".hunch", "tasks", "htask_1.json"), `${JSON.stringify({ id: "htask_1", title: "a task" })}\n`);
    s.git(s.work, "add", "--", ".hunch/tasks/htask_1.json");
    s.git(s.work, "commit", "-q", "-m", "a task");
    writeFileSync(join(s.work, ".hunch", "config.json"), BROKEN_POLICY);
    const run = ship(s.work);
    assert.match(`${run.stdout}${run.stderr}`, /config\.json cannot be parsed/, `${run.stdout}${run.stderr}`);
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.equal(s.git(s.work, "ls-remote", "origin", "refs/heads/memory/*"), "", "the shipper pushed nothing");
  } finally { cleanupDir(s.base); }
});

// ---------------------------------------------------------------- §13 strays + worktree hazards

/** migrateFixture plus a linked worktree holding an untracked overlay-homed finding. */
function strayFixture(label: string): { f: Fx; overlay: string; wt: string; stray: string } {
  const { f, overlay } = migrateFixture(label);
  const wt = join(f.base, "wt");
  git(f.root, f.env, "worktree", "add", "-q", "-b", `wt-${label}`, wt);
  const stray = writeRecord(wt, "findings", FINDING("fnd_mpcstray01"));
  return { f, overlay, wt, stray };
}

test("§13 memory-policy strays lists a worktree's record the overlay lacks; --import rescues it and leaves the source", () => {
  const { f, overlay, stray } = strayFixture("mp-strays");
  try {
    const listed = cli(f, ["memory-policy", "strays"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(listed.status, 0, listed.out);
    assert.match(listed.out, /\[missing\] findings fnd_mpcstray01/, listed.out);
    assert.match(listed.out, /committed record\(s\) of overlay-homed kinds — hunch memory-policy migrate moves them/, "the committed public finding is pointed at migrate, not listed");
    assert.doesNotMatch(listed.out, /fnd_mpcmove01/, "a committed record is not a stray");
    assert.equal(overlayFiles(overlay).length, 0, "listing writes nothing");

    const imported = cli(f, ["memory-policy", "strays", "--import"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(imported.status, 0, imported.out);
    assert.match(imported.out, /imported 1/, imported.out);
    assert.equal(existsSync(stray), true, "the source is never deleted");
    const store = open(f.root, overlay);
    try {
      assert.equal(store.getPrivateRec("findings", "fnd_mpcstray01")?.id, "fnd_mpcstray01");
    } finally { store.close(); }

    const again = cli(f, ["memory-policy", "strays"], { HUNCH_PRIVATE_DIR: overlay });
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /no strays/, again.out);
  } finally { cleanupDir(f.base); }
});

test("§13 memory-policy strays: home=repo has nothing overlay-homed; an overlay policy with no overlay is exit 1", () => {
  const f = fixture("mp-strays-none", null);
  try {
    setPolicy(f.root, { home: "repo" });
    const repo = cli(f, ["memory-policy", "strays"]);
    assert.equal(repo.status, 0, repo.out);
    assert.match(repo.out, /nothing is overlay-homed/, repo.out);

    setPolicy(f.root, { home: "overlay" });
    const none = cli(f, ["memory-policy", "strays"]);
    assert.equal(none.status, 1, none.out);
    assert.match(none.out, /no overlay is configured/, none.out);
  } finally { cleanupDir(f.base); }
});

test("§13 memory-policy strays --import exits 1 when a stray cannot be rescued", () => {
  const { f, overlay } = strayFixture("mp-strays-fail");
  try {
    // A file standing where the overlay's quarantine directory goes makes the copy fail.
    writeRecord(join(f.base, "wt"), "findings", { ...FINDING("fnd_mpcclash01"), title: "worktree copy" } as { id: string });
    const store = open(f.root, overlay);
    try { store.putPrivate("findings", { ...FINDING("fnd_mpcclash01"), title: "overlay copy" } as never); } finally { store.close(); }
    writeFileSync(join(overlay, "strays"), "not a directory\n");
    const r = cli(f, ["memory-policy", "strays", "--import"], { HUNCH_PRIVATE_DIR: overlay });
    assert.match(r.out, /\[differs\] findings fnd_mpcclash01/, r.out);
    assert.match(r.out, /failed 1/, r.out);
    assert.equal(r.status, 1, r.out);
  } finally { cleanupDir(f.base); }
});

test("§13 doctor names a worktree's strays and the outward link to unlink before git worktree remove", () => {
  const { f, overlay, wt } = strayFixture("mp-doctor-wt");
  try {
    const target = join(f.base, "shared-deps");
    mkdirSync(target, { recursive: true });
    symlinkSync(target, join(wt, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    const r = cli(f, ["doctor"], { HUNCH_PRIVATE_DIR: overlay });
    assert.match(r.out, /1 record\(s\) in worktree .*wt not in the home — hunch memory-policy strays --import/, r.out);
    assert.match(r.out, /before git worktree remove: (cmd \/c rmdir|rm) ".*node_modules" \(removes the link, not the target\)/, r.out);
    assert.equal(existsSync(target), true);
  } finally { cleanupDir(f.base); }
});
