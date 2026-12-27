/** Hunch user config (`.hunch/config.json`) — runtime knobs that are NOT schema
 *  state (the on-disk schema version lives in manifest.json). Committed alongside
 *  the graph, so a whole team shares the same settings — e.g. how firmly the
 *  agent lifecycle hooks enforce engineering memory before an edit. */
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { approversIn, type Approvers } from "./approvers.js";
import { writeFileAtomic } from "./io.js";
import type { HunchPaths } from "./paths.js";
import { ENTITY_KINDS } from "./types.js";
import { isNewerVersion } from "./newerVersion.js";
import { HUNCH_VERSION } from "./version.js";
import type { HookSwitchName, HookSwitchValue } from "./hookSwitches.js";

/** How firmly the agent lifecycle hook (`hunch hook`) enforces Hunch on edits:
 *   off      — emit nothing (hook is a no-op).
 *   advisory — inject the relevant Hunch slice (decisions/constraints/bugs) as
 *              context before the edit. The default: always informs, never blocks.
 *   firm     — advisory + explicitly flag invariants in the edited file's scope.
 *   strict   — firm + DENY an edit that hits a BLOCKING invariant (direct or via
 *              blast radius), feeding the invariant back as the refusal reason. */
export type Firmness = "off" | "advisory" | "firm" | "strict";

export const FIRMNESS_LEVELS: readonly Firmness[] = ["off", "advisory", "firm", "strict"];
export const DEFAULT_FIRMNESS: Firmness = "advisory";

/** Workspace-ledger knobs (docs/workspace-ledger.md). `publish` decides what a snapshot
 *  carries: `branches` (default — label, branches, verdicts, dirty/locked flags, no paths),
 *  `full` (worktree paths too), `off` (no record). `publish_public` lets a repo WITHOUT an
 *  overlay commit the record into its tracked .hunch/ — off by default: per-machine facts
 *  churning the code repo is rarely wanted. */
export type WorkspacePublish = "full" | "branches" | "off";
export const WORKSPACE_PUBLISH_MODES: readonly WorkspacePublish[] = ["full", "branches", "off"];
export const DEFAULT_WORKSPACE_PUBLISH: WorkspacePublish = "branches";
export interface WorkspacesConfig {
  publish: WorkspacePublish;
  stale_after_days: number;
  publish_public: boolean;
}

export interface HunchConfig {
  firmness: Firmness;
  /** MCP tool groups beyond the everyday set: `all`, `core`, or `core,nuryel`
   *  (see src/mcp/toolset.ts). Undefined = decide from the root's contents. */
  mcp_tools?: string;
  workspaces?: Partial<WorkspacesConfig>;
  /** `hunch verify` knobs: `tests` discovery glob, `command` runner template
   *  (`{files}` is replaced by the selected test paths). */
  verify?: { tests?: string; command?: string };
  /** Where memory lives (dec_66636a2b1b). `home: "overlay"` makes the overlay the home of
   *  every kind outside `public_kinds`, and a capture with no reachable overlay is refused
   *  rather than written public. Absent = today's routing. */
  memory?: { home?: "repo" | "overlay"; public_kinds?: string[]; min_version?: string };
  /** This repository's identity (a UUID), committed so a checkout with no network origin
   *  (none, a local path, file://) still finds its overlay in the machine profile. Read
   *  as written (unvalidated) so a malformed value is refused, never replaced: see
   *  repoIdOf / ensureRepoId. */
  repo_id?: unknown;
  /** Hook-overhead switches shared by the team (src/core/hookSwitches.ts): `lean_grounding`
   *  (true | false | "preserve"), `quiet_empty`, `daemon`, `loop` (operating loop; absent = off), `rule_files`, `chat_notes` (keep chat on this machine for the next commit's decision; absent = off), `resume` (the brief on picking up a branch), `resume_private` (private records in that brief), `save_nudge` (asks to save a long talk nothing was recorded from). The others: absent = on; env overrides. */
  hooks?: Partial<Record<HookSwitchName, HookSwitchValue>>;
  /** On which branches Hunch auto-commits PUBLIC memory (the tracked .hunch/): absent or
   *  true = the default (every branch but the default one, per-machine opt-in there),
   *  false = never, `{ "branches": [...] }` = only those exact branches, "next-commit" =
   *  never a commit of its own: the pre-commit hook stages the held .hunch/ files into the
   *  user's next commit. Read as written;
   *  autoCommitPolicyOf decides. */
  auto_commit?: unknown;
  /** Where the derived code graph (.hunch/symbols, .hunch/edges) lives: "local" keeps it
   *  gitignored and rebuilt per clone, so branches never conflict on it (#740). Absent = it
   *  stays committed where git already has it; `hunch init` and `hunch index` set "local" elsewhere. */
  index?: "local";
  /** "shared" commits finished-task records (.hunch/tasks/) like any other memory; by default each machine keeps its own. */
  task_records?: "shared";
  /** "always": the plugin for a Claude account updates this project's Hunch without asking.
   *  Read by the plugin (plugin-global/update.cjs), not by the CLI. */
  update?: "always";
  /** Who may sign what counts for everyone: Git e-mail addresses, or `*@company.com`. Absent =
   *  everybody. Read as written; src/core/approvers.ts decides. */
  approvers?: unknown;
}

/** The team's public auto-commit policy, from `auto_commit` in `.hunch/config.json`. */
export type AutoCommitPolicy =
  | { kind: "default" }
  | { kind: "off" }
  | { kind: "next-commit" }
  /** `allow`: branches it may commit on although they are the default or a deployment branch
   *  (a repository worked on directly in main). `deny`: extra branches it never commits on. */
  | { kind: "milestones"; allow: string[]; deny: string[] }
  | { kind: "branches"; branches: string[] }
  | { kind: "invalid"; problem: string };

/** Whether this repository commits finished-task records (`task_records: "shared"`). */
export function taskRecordsShared(paths: HunchPaths): boolean {
  return readConfig(paths).task_records === "shared";
}

/** Whether this repository keeps the derived code graph out of git (`index: "local"`). */
export function indexIsLocal(paths: HunchPaths): boolean {
  return readConfig(paths).index === "local";
}

/** Modes in which no write, hook or state write commits by itself: everything is held, for the
 *  user's next commit ("next-commit") or for one commit of its own ("milestones"). */
export const holdsEveryWrite = (policy: AutoCommitPolicy): boolean => policy.kind === "next-commit" || policy.kind === "milestones";

/** Interpret a raw `auto_commit` value. Anything not exactly one of these forms is
 *  invalid (a misspelled key must not silently widen where memory commits). */
export function autoCommitPolicyOf(raw: unknown): AutoCommitPolicy {
  if (raw === undefined || raw === true) return { kind: "default" };
  if (raw === false) return { kind: "off" };
  if (raw === "next-commit") return { kind: "next-commit" };
  if (raw === "milestones") return { kind: "milestones", allow: [], deny: [] };
  const expected = 'expected true, false, "next-commit", "milestones", { "milestones": ["<branch>", "!<branch>", ...] } or { "branches": ["<branch>", ...] }';
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { kind: "invalid", problem: `.hunch/config.json has an auto_commit value ${JSON.stringify(raw)}; ${expected}` };
  }
  const keys = Object.keys(raw);
  const isBranch = (b: unknown): b is string => typeof b === "string" && b.length > 0 && !/\s/.test(b);
  if (keys.length === 1 && keys[0] === "milestones") {
    const list = (raw as { milestones: unknown }).milestones;
    if (!Array.isArray(list) || !list.every((b) => isBranch(b) && b !== "!")) return { kind: "invalid", problem: ".hunch/config.json auto_commit.milestones must be an array of branch names; \"!name\" excludes one" };
    const names = list as string[];
    return { kind: "milestones", allow: names.filter((b) => !b.startsWith("!")), deny: names.filter((b) => b.startsWith("!")).map((b) => b.slice(1)) };
  }
  if (keys.length !== 1 || keys[0] !== "branches") {
    return { kind: "invalid", problem: `.hunch/config.json auto_commit has key(s) ${keys.length ? keys.join(", ") : "(none)"}; ${expected}` };
  }
  const branches = (raw as { branches: unknown }).branches;
  if (!Array.isArray(branches) || !branches.every(isBranch)) {
    return { kind: "invalid", problem: ".hunch/config.json auto_commit.branches must be an array of branch names (non-empty, no whitespace)" };
  }
  return { kind: "branches", branches: [...branches] as string[] };
}

/** Nobody chose an `auto_commit` yet. `true` acts the same, but it is a choice and is kept. */
export const autoCommitUnset = (paths: HunchPaths): boolean =>
  readAutoCommitPolicy(paths.hunch).kind === "default" && readSharedConfig(paths).auto_commit === undefined;

/** The auto-commit policy of the .hunch/ dir `hunchDir`, read fresh on every call. A
 *  missing config is the default; an unreadable, unparseable or non-object one is
 *  invalid, so callers fail closed (never commit when the team setting cannot be read).
 *  Never throws. */
export function readAutoCommitPolicy(hunchDir: string): AutoCommitPolicy {
  const file = join(hunchDir, "config.json");
  if (!existsSync(file)) return { kind: "default" };
  let parsed: unknown;
  try {
    parsed = parseConfigText(readFileSync(file, "utf8"));
  } catch (error) {
    return { kind: "invalid", problem: `.hunch/config.json cannot be read for auto_commit (${error instanceof Error ? error.message : String(error)})` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { kind: "invalid", problem: ".hunch/config.json is not a JSON object, so auto_commit cannot be read" };
  }
  const raw = (parsed as { auto_commit?: unknown }).auto_commit;
  if (raw === undefined) {
    // A misspelled top-level key (autoCommit, auto-commit, AUTO_COMMIT, auto_commits) would
    // otherwise read as absent and silently apply the default: fail closed and name the key.
    // `autoCommit` is also the per-machine on/off switch of .hunch/local.json, so say where it goes.
    const nearMiss = Object.keys(parsed).find((k) => misspells(k, "auto_commit"));
    if (nearMiss) {
      const localHint = spelling(nearMiss) === "autocommit" ? ' (the per-machine "autoCommit" on/off belongs in .hunch/local.json)' : "";
      return { kind: "invalid", problem: `.hunch/config.json has a key ${JSON.stringify(nearMiss)}; the team setting is spelled "auto_commit"${localHint}` };
    }
  }
  return autoCommitPolicyOf(raw);
}

export interface MemoryPolicy {
  home: "repo" | "overlay";
  publicKinds: ReadonlySet<string>;
  /** `public_kinds` entries that name no kind (a typo, or `policies`, which is always
   *  public and outside kind routing). Ignored for routing; status and doctor warn. */
  unknownKinds: string[];
}

const DEFAULT_PUBLIC_KINDS = ["constraints", "components"];
// Index output is regenerable from the code and CI indexes with no overlay, so it is
// public under every policy (the indexer writes components as well as symbols and edges).
const MEMORY_KEYS = ["home", "public_kinds", "min_version"];
export const STRUCTURAL_KINDS: readonly string[] = ["components", "symbols", "edges", "resources"];

/** The effective memory policy: home "repo" unless the config explicitly says "overlay". */
export function memoryPolicy(config: Pick<HunchConfig, "memory">): MemoryPolicy {
  const raw = config.memory;
  if (!raw || raw.home !== "overlay") return { home: "repo", publicKinds: new Set(), unknownKinds: [] };
  const names = Array.isArray(raw.public_kinds) ? raw.public_kinds.filter((k): k is string => typeof k === "string") : DEFAULT_PUBLIC_KINDS;
  const isKind = (k: string): boolean => (ENTITY_KINDS as readonly string[]).includes(k);
  return { home: "overlay", publicKinds: new Set([...names.filter(isKind), ...STRUCTURAL_KINDS]), unknownKinds: names.filter((k) => !isKind(k)) };
}

/** The effective workspace config: every field present, unknown values ignored. */
export function workspacesConfig(config: HunchConfig): WorkspacesConfig {
  const raw = config.workspaces ?? {};
  const days = Number(raw.stale_after_days);
  return {
    publish: (WORKSPACE_PUBLISH_MODES as readonly unknown[]).includes(raw.publish) ? raw.publish as WorkspacePublish : DEFAULT_WORKSPACE_PUBLISH,
    stale_after_days: Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 7,
    publish_public: raw.publish_public === true,
  };
}

function defaults(): HunchConfig {
  return { firmness: DEFAULT_FIRMNESS };
}

export function isFirmness(v: unknown): v is Firmness {
  return typeof v === "string" && (FIRMNESS_LEVELS as readonly string[]).includes(v);
}

/** Parse config.json text, tolerating a leading BOM (Windows editors write one). Throws
 *  on invalid JSON; callers choose between falling back and refusing. */
export function parseConfigText(text: string): unknown {
  return JSON.parse(text.startsWith("\uFEFF") ? text.slice(1) : text);
}

/** Why `.hunch/config.json` exists yet yields no readable memory policy, or null when it
 *  is absent or fine. readConfig falls back to defaults on these (the edit hook must
 *  never fail over config), which reads as "no policy" and would route captures public,
 *  so the capture path asks this first and refuses instead. */
export function memoryPolicyProblem(paths: HunchPaths): string | null {
  if (!existsSync(paths.config)) return null;
  let text: string;
  try {
    text = readFileSync(paths.config, "utf8");
  } catch (error) {
    return `.hunch/config.json cannot be read (${error instanceof Error ? error.message : String(error)})`;
  }
  return memoryConfigTextProblem(text);
}

/** A key with case, `_` and `-` ignored, so `publicKinds` and `Public-Kinds` match `public_kinds`. */
const spelling = (key: string): string => key.toLowerCase().replace(/[_-]/g, "");
/** Whether `key` is a misspelling of `known`: the same spelling, or one stray or missing trailing s. */
const misspells = (key: string, known: string): boolean =>
  key !== known && (spelling(known) === spelling(key) || spelling(known) === `${spelling(key)}s` || `${spelling(known)}s` === spelling(key));

/** memoryPolicyProblem for config.json text already in hand (a file at a git ref). */
export function memoryConfigTextProblem(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = parseConfigText(text);
  } catch (error) {
    return `.hunch/config.json cannot be parsed (${error instanceof Error ? error.message : String(error)})`;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return ".hunch/config.json is not a JSON object";
  // No other config key starts with `memor`, so any such key (`Memory`, `memories`) meant the policy.
  const misspelledMemory = Object.keys(parsed).find((key) => key !== "memory" && (misspells(key, "memory") || spelling(key).startsWith("memor")));
  if (misspelledMemory) return `.hunch/config.json has \`${misspelledMemory}\`; the memory policy key is \`memory\``;
  if (!("memory" in parsed)) return null;
  const memory = (parsed as { memory: unknown }).memory;
  if (!memory || typeof memory !== "object" || Array.isArray(memory)) return ".hunch/config.json has a `memory` field that is not an object";
  const { home, public_kinds } = memory as { home?: unknown; public_kinds?: unknown };
  const unknown = Object.keys(memory).filter((key) => !MEMORY_KEYS.includes(key));
  // A misspelled known key is a typo, not a newer option: ignoring it could widen what is public.
  for (const key of unknown) {
    const meant = MEMORY_KEYS.find((known) => misspells(key, known));
    if (meant) return `.hunch/config.json memory has \`${key}\`; did you mean \`${meant}\`?`;
  }
  // Without `home`, a key this build does not know may be the policy itself. Beside a
  // valid home it is a newer Hunch's option, so it is tolerated.
  if (home === undefined && unknown.length) return `.hunch/config.json memory has key(s) this Hunch does not know (${unknown.join(", ")}) and no home; expected ${MEMORY_KEYS.join(", ")}`;
  // public_kinds only means something under an overlay home; without one it reads as repo and goes public.
  if (home === undefined && public_kinds !== undefined) return ".hunch/config.json memory.public_kinds is set but home is missing; add \"home\": \"overlay\"";
  if (home !== undefined && home !== "repo" && home !== "overlay") return `.hunch/config.json memory.home must be "repo" or "overlay" (found ${JSON.stringify(home)})`;
  if (home === "overlay" && public_kinds !== undefined && !Array.isArray(public_kinds)) return ".hunch/config.json memory.public_kinds must be an array of kind names";
  return null;
}

/** The version this project asks for (`memory.min_version`) when this Hunch is older, else null. */
export function newerHunchNeeded(paths: HunchPaths): string | null {
  const min = readSharedConfig(paths).memory?.min_version;
  return typeof min === "string" && isNewerVersion(min, HUNCH_VERSION) ? min : null;
}

/** Why nothing is saved in this project now, in plain words; null when saving works. */
export function savingStopped(paths: HunchPaths): string | null {
  const min = newerHunchNeeded(paths), problem = memoryPolicyProblem(paths);
  return problem ? `${problem}. Nothing is saved until this is fixed`
    : min ? `This project asks for Hunch ${min} or newer, and this is ${HUNCH_VERSION}. Nothing is saved until you run hunch update` : null;
}

/** Who may sign in this project; null when it has no list, which means everybody. */
export function readApprovers(paths: HunchPaths): Approvers | null {
  try { return approversIn(readFileSync(paths.config, "utf8")); }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : { list: [], problem: ".hunch/config.json can't be read" }; }
}

/** Set the list, or with null end it, touching nothing else in the file. */
export function writeApprovers(paths: HunchPaths, list: readonly string[] | null): void {
  const { approvers: _, ...rest } = readObject(paths.config);
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileAtomic(paths.config, JSON.stringify(list ? { ...rest, approvers: list } : rest, null, 2) + "\n");
}

/** What in the project's settings needs a person: saving stopped, commits that take no memory
 *  along, or Hunch switched off. */
export function configNeeds(paths: HunchPaths): string[] {
  const stopped = savingStopped(paths), commits = readAutoCommitPolicy(paths.hunch);
  const out = stopped ? [stopped] : commits.kind === "invalid" ? [`${commits.problem}. No commit takes new memory along until this is fixed`] : [];
  // An unreadable file is said above already.
  const signers = memoryPolicyProblem(paths) ? null : readApprovers(paths);
  if (signers?.problem) out.push(`${signers.problem}. ${signers.list.length ? "The others on the list can sign" : "Nobody can sign until this is fixed"}`);
  if (readConfig(paths).firmness === "off") {
    const shared = readSharedConfig(paths).firmness;
    out.push(shared === "off" ? "Hunch is off in this project, for everybody: your assistants are told nothing. To turn it on: hunch firmness advisory"
      : `Hunch is off in this copy of the project: your assistant is told nothing. To turn it on: hunch firmness ${shared} --here`);
  }
  return out;
}

const localFile = (paths: HunchPaths): string => join(paths.hunch, "local.json");

/** The firmness of this copy of the project only (`hunch firmness <level> --here`), if one is set. */
export function firmnessHere(paths: HunchPaths): Firmness | null {
  try {
    const { firmness } = parseConfigText(readFileSync(localFile(paths), "utf8")) as { firmness?: unknown };
    return isFirmness(firmness) ? firmness : null;
  } catch { return null; }
}

/** Set the firmness of this copy only, or with null follow the project's again. */
export function writeFirmnessHere(paths: HunchPaths, level: Firmness | null): void {
  const file = localFile(paths);
  const { firmness: _, ...rest } = readObject(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(level ? { ...rest, firmness: level } : rest, null, 2) + "\n");
}

/** `.hunch/config.json` with this copy's own firmness on top. */
export function readConfig(paths: HunchPaths): HunchConfig {
  const shared = readSharedConfig(paths), here = firmnessHere(paths);
  return here ? { ...shared, firmness: here } : shared;
}

/** Read `.hunch/config.json`. A missing/unparseable file, or an unknown firmness
 *  value, falls back to defaults — the hook must NEVER crash an edit over config. */
export function readSharedConfig(paths: HunchPaths): HunchConfig {
  if (!existsSync(paths.config)) return defaults();
  try {
    const raw = parseConfigText(readFileSync(paths.config, "utf8")) as Partial<HunchConfig>;
    return {
      firmness: isFirmness(raw.firmness) ? raw.firmness : DEFAULT_FIRMNESS,
      ...(typeof raw.mcp_tools === "string" && raw.mcp_tools.trim() ? { mcp_tools: raw.mcp_tools.trim() } : {}),
      ...(raw.workspaces && typeof raw.workspaces === "object" && !Array.isArray(raw.workspaces) ? { workspaces: raw.workspaces } : {}),
      ...(raw.verify && typeof raw.verify === "object" && !Array.isArray(raw.verify) ? { verify: raw.verify } : {}),
      ...(raw.memory && typeof raw.memory === "object" && !Array.isArray(raw.memory) ? { memory: raw.memory } : {}),
      ...(raw.repo_id !== undefined ? { repo_id: raw.repo_id } : {}),
      ...(raw.auto_commit !== undefined ? { auto_commit: raw.auto_commit } : {}),
      ...(raw.index === "local" ? { index: "local" as const } : {}),
      ...(raw.task_records === "shared" ? { task_records: "shared" as const } : {}),
      ...(raw.hooks && typeof raw.hooks === "object" && !Array.isArray(raw.hooks) ? { hooks: raw.hooks } : {}),
    };
  } catch {
    return defaults();
  }
}

/** The JSON object in `file`, {} when there is none. Refuses an unparseable or non-object file. */
function readObject(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  let parsed: unknown;
  try {
    parsed = parseConfigText(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`refusing to overwrite unparseable ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`refusing to overwrite ${file}: it is not a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

/** Set (or, with `value` undefined, remove) one `hooks.<name>` switch, touching nothing
 *  else in the on-disk file: other keys keep their exact values (no normalization) and an
 *  emptied `hooks` object is dropped. Refuses an unparseable or non-object file. */
export function writeHookSwitchConfig(paths: HunchPaths, name: HookSwitchName, value: HookSwitchValue | undefined): void {
  const onDisk = readObject(paths.config);
  const rawHooks = onDisk.hooks;
  if (rawHooks !== undefined && (!rawHooks || typeof rawHooks !== "object" || Array.isArray(rawHooks))) {
    throw new Error(`refusing to overwrite ${paths.config}: "hooks" is not a JSON object`);
  }
  const hooks = { ...(rawHooks as Record<string, unknown> | undefined) };
  if (value === undefined) delete hooks[name]; else hooks[name] = value;
  const next = { ...onDisk };
  if (Object.keys(hooks).length) next.hooks = hooks; else delete next.hooks;
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileAtomic(paths.config, JSON.stringify(next, null, 2) + "\n");
}

/** Write `.hunch/config.json`, merging `patch` over the current on-disk config. Keys
 *  this build does not know survive (a newer build's settings must not vanish on an older
 *  write), and an unparseable file is refused rather than clobbered. `by: "person"`: a setting
 *  somebody chose, which stays out of Hunch's commits (ownConfigChange). */
export function writeConfig(paths: HunchPaths, patch: Partial<HunchConfig>, by: "hunch" | "person" = "hunch"): HunchConfig {
  const next = { ...readObject(paths.config), ...readSharedConfig(paths), ...patch } as HunchConfig;
  const before = textOf(paths.config), text = JSON.stringify(next, null, 2) + "\n";
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileAtomic(paths.config, text);
  if (by === "hunch") noteOwnConfig(paths.hunch, before, text);
  return next;
}

const textOf = (file: string): string | null => { try { return readFileSync(file, "utf8"); } catch { return null; } };
const hashOf = (text: string | null): string => (text === null ? "none" : createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex"));
const ownConfigFile = (hunchDir: string): string => join(dirname(hunchDir), ".hunch-cache", "own-config.json");
const MAX_OWN_CONFIGS = 20;

/** What config.json was before Hunch's own changes, and what they made of it. */
function readOwnConfig(hunchDir: string): { from: string[]; to: string } | null {
  try {
    const { from, to } = JSON.parse(readFileSync(ownConfigFile(hunchDir), "utf8")) as { from?: unknown; to?: unknown };
    return Array.isArray(from) && typeof to === "string" ? { from: from.filter((f): f is string => typeof f === "string"), to } : null;
  } catch { return null; }
}

function noteOwnConfig(hunchDir: string, before: string | null, after: string): void {
  const was = hashOf(before), to = hashOf(after), known = readOwnConfig(hunchDir);
  if (was === to) return;
  const file = ownConfigFile(hunchDir);
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, JSON.stringify({ from: [...(known?.to === was ? known.from : []), was].slice(-MAX_OWN_CONFIGS), to }) + "\n");
  } catch { /* it waits for a commit of the person's own */ }
}

/** Whether all that changed in config.json since `committed` (null: not there yet) is Hunch's own
 *  doing, such as a move of the memory. What a person set is theirs to commit: "off for a moment"
 *  once switched Hunch off for a whole team. */
export function ownConfigChange(hunchDir: string, committed: string | null): boolean {
  const known = readOwnConfig(hunchDir);
  return !!known && known.to === hashOf(textOf(join(hunchDir, "config.json"))) && known.from.includes(hashOf(committed));
}
