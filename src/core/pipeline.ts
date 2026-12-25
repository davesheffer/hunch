/**
 * Verification pipeline (the "enforcement spine"): hooks that guarantee the
 * operating loop — evidence → change → verify → attack → report — instead of
 * hoping the agent reads a skill. Measured motivation (2026-07-08 zod bench):
 * skills-as-files were read in 0/20 sessions; when the same content was
 * guaranteed-delivered, FAIL→PASS flipped on every discriminating cell.
 * Delivery, not content, was the bottleneck — so delivery is enforced here.
 *
 * Gates evaluate OBSERVABLE FACTS recorded from PostToolUse events (which
 * files were edited, which verify-shaped commands ran afterwards) — never the
 * agent's claims. The Stop gate refuses to end a turn with unverified product
 * edits, at most once per turn: a broken gate degrades to advisory, never a
 * lockout.
 *
 * Firmness mapping (no new knob):
 *   off      → pipeline inert
 *   advisory → nag on unverified edits (+ the SessionStart loop when hooks.loop / HUNCH_LOOP is on); no blocks
 *   firm     → + Stop gate (max 1 block per turn)
 *   strict   → same as firm (strict's extra bite lives in the pre-edit deny gate)
 *
 * State is per-session scratch in the OS tmpdir (NOT .hunch/ — it is derived,
 * disposable, and single-writer), mirroring hookcache.ts. Failure posture is
 * con_03a0b94b2e: any error → do nothing, exit clean. Kill switch: HUNCH_PIPELINE=0.
 */
import { hookSwitch } from "./hookSwitches.js";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { observedCheck, runsCheck, shellSegments, summaryResult } from "./observedCheck.js";

export type Firmness = "off" | "advisory" | "firm" | "strict";

export const EXECUTION_OBLIGATION_CATEGORIES = [
  "evidence",
  "behavior",
  "types",
  "serialization",
  "compatibility",
  "other",
] as const;
export type ExecutionObligationCategory = (typeof EXECUTION_OBLIGATION_CATEGORIES)[number];
export type ExecutionObligationPhase = "before-edit" | "session" | "after-edit";
export type ExecutionObligationOrigin = "memory" | "episode" | "manual";

export interface ExecutionExpectation {
  /** Whether the tool call itself must succeed or fail. */
  success: boolean;
  /** Case-insensitive output markers that must all be present/absent. */
  output_includes?: string[];
  output_excludes?: string[];
}

export interface ExecutableProbe {
  id: string;
  origin: ExecutionObligationOrigin;
  category: ExecutionObligationCategory;
  claim: string;
  falsifier: string;
  /** Exact bounded command shown to the agent; Hunch never executes it itself. */
  command: string;
  /** Optional orchestrator materialization; never written or executed by hooks. */
  artifact?: { path: string; content: string };
  /** OR-of-AND tokens used to recognize the observed command safely. */
  command_alternatives: string[][];
  expected_before: ExecutionExpectation;
  expected_after: ExecutionExpectation;
}

export interface ExecutionProbeBinding {
  id: string;
  stage: "baseline" | "validation";
  claim: string;
  falsifier: string;
  command: string;
}

/** A bounded, observable proof obligation. `command_alternatives` is OR-of-AND:
 * one alternative selects a check when every token occurs in its command. The
 * separate `expected` predicate decides whether the observed result proves it.
 * Tokens are data, never executable regexes. */
export interface ExecutionObligation {
  id: string;
  origin: ExecutionObligationOrigin;
  category: ExecutionObligationCategory;
  phase: ExecutionObligationPhase;
  description: string;
  command_alternatives: string[][];
  expected: ExecutionExpectation;
  /** Present when this obligation was compiled from one red→green probe. */
  probe?: ExecutionProbeBinding;
}

export interface ExecutionAttempt {
  command: string;
  outcome: "success" | "failure" | "unknown";
  expectation_met: boolean;
  missing_output?: string[];
  forbidden_output?: string[];
}

export interface TrackedExecutionObligation extends ExecutionObligation {
  status: "pending" | "satisfied";
  satisfied_by?: string;
  satisfied_at_edit?: number;
  last_attempt?: ExecutionAttempt;
}

export interface PipelineState {
  turn: number;
  soulInjected: boolean;
  /** Stop blocks issued THIS turn (reset on every user prompt). */
  blocks: number;
  /** Shell-write Veto Stop blocks THIS turn (strict; see core/shellveto.ts). Own
   *  bound, so a Veto never spends the VERIFY gate's blocks. Optional: older state. */
  vetoBlocks?: number;
  /** Absolute POSIX paths this session's shell commands wrote: the only files the
   *  Stop-time shell Veto judges (a human's own uncommitted work never is). */
  shellWritten?: string[];
  /** A check still running when last seen, and the edits it can speak for. */
  running?: { command: string; generation: number };
  /** Files a shell command committed with a broken rule, and where HEAD stood before. */
  committedHits?: Array<{ file: string; base: string }>;
  /** `<decision>:<file>` Veto hits already logged to events.log THIS turn. */
  vetoLogged?: string[];
  /** Pre-edit evidence denials THIS turn; bounded separately from Stop. */
  probeBlocks: number;
  /** Domains activated by edited paths, e.g. { backend: true }. */
  domains: Record<string, boolean>;
  editedFiles: string[];
  /** True until a product edit happens, then true only after a verify command. */
  verifyAfterEdit: boolean;
  /** Monotonic product-edit generation; after-edit proofs bind to this value. */
  editGeneration: number;
  /** Specific proofs supplied by memory, an episode, or an orchestrator. */
  obligations: TrackedExecutionObligation[];
  /** Relevant PostToolUse activity observed while a proof plan is armed. */
  proofActivity: number;
  /** Activity index and count for bounded mid-flight reminders. */
  proofReminderActivity: number;
  proofReminders: number;
  /** Sibling-fix lessons delivered this session (see core/siblingfix.ts). */
  lessons: PendingLesson[];
  /** `<agent_id|main>:<bug id>` entries a failed check already recalled this session (see core/failureRecall.ts). */
  recalled: string[];
  /** The current run of IDENTICAL pre-edit blocks (same rule, same file) this
   *  session; escalates the deny text at REPEAT_BLOCK_THRESHOLD (core/hookpolicy.ts).
   *  Session-scoped, not reset per prompt. Optional: older state. */
  blockStreak?: { key: string; count: number };
}

/** A delivered lesson the agent has not visibly acted on yet. `hash` is the
 *  target function's body at delivery; a different body later means the agent
 *  touched it, so the lesson is no longer pending. */
export interface PendingLesson {
  id: string;
  file: string;
  symbol: string;
  sibling: string;
  siblingFile: string;
  /** "<sha8> <subject>" of the change the sibling received. */
  change: string;
  callers: string[];
  hash: string | null;
  reminded: boolean;
}

export const emptyState = (): PipelineState => ({
  turn: 0,
  soulInjected: false,
  blocks: 0,
  probeBlocks: 0,
  domains: {},
  editedFiles: [],
  verifyAfterEdit: true,
  editGeneration: 0,
  obligations: [],
  proofActivity: 0,
  proofReminderActivity: 0,
  proofReminders: 0,
  lessons: [],
  recalled: [],
});

const MAX_OBLIGATIONS = 12;
const MAX_ALTERNATIVES = 6;
const MAX_TOKENS = 8;
const MAX_OUTPUT_MARKERS = 8;
const MAX_PROBES = 3;

function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
}

function normalizeAlternatives(value: unknown): string[][] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_ALTERNATIVES)
    .filter(Array.isArray)
    .map((alternative) => alternative.slice(0, MAX_TOKENS).map((token) => boundedText(token, 120)).filter((token): token is string => !!token))
    .filter((alternative) => alternative.length > 0);
}

function normalizeExpectation(value: unknown): ExecutionExpectation | null {
  const raw = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
  if (!raw || typeof raw.success !== "boolean") return null;
  const normalizeMarkers = (markers: unknown): string[] | undefined => {
    if (markers === undefined) return undefined;
    if (!Array.isArray(markers)) return [];
    return markers.slice(0, MAX_OUTPUT_MARKERS)
      .map((marker) => boundedText(marker, 160))
      .filter((marker): marker is string => !!marker);
  };
  const outputIncludes = normalizeMarkers(raw.output_includes);
  const outputExcludes = normalizeMarkers(raw.output_excludes);
  if (outputIncludes?.length === 0 || outputExcludes?.length === 0) return null;
  return {
    success: raw.success,
    ...(outputIncludes ? { output_includes: outputIncludes } : {}),
    ...(outputExcludes ? { output_excludes: outputExcludes } : {}),
  };
}

/** Validate untrusted MCP/env episode data. Invalid entries are ignored so the
 * hook's fail-open safety posture remains intact. */
export function normalizeExecutionObligations(value: unknown): ExecutionObligation[] {
  if (!Array.isArray(value)) return [];
  const out: ExecutionObligation[] = [];
  const seen = new Set<string>();
  for (const raw of value.slice(0, MAX_OBLIGATIONS)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    const id = boundedText(item.id, 100);
    const description = boundedText(item.description, 320);
    const origin = item.origin;
    const category = item.category;
    const phase = item.phase;
    if (!id || !/^[A-Za-z0-9._:-]+$/.test(id) || seen.has(id) || !description) continue;
    if (origin !== "memory" && origin !== "episode" && origin !== "manual") continue;
    if (!(EXECUTION_OBLIGATION_CATEGORIES as readonly unknown[]).includes(category)) continue;
    if (phase !== "before-edit" && phase !== "session" && phase !== "after-edit") continue;
    const alternatives = normalizeAlternatives(item.command_alternatives);
    if (!alternatives.length) continue;
    const expected = normalizeExpectation(item.expected);
    if (!expected) continue;
    const rawProbe = item.probe && typeof item.probe === "object" && !Array.isArray(item.probe)
      ? item.probe as Record<string, unknown>
      : null;
    const probeId = boundedText(rawProbe?.id, 100);
    const probeStage = rawProbe?.stage;
    const probeClaim = boundedText(rawProbe?.claim, 480);
    const probeFalsifier = boundedText(rawProbe?.falsifier, 480);
    const probeCommand = boundedText(rawProbe?.command, 1_600);
    const probe = probeId && /^[A-Za-z0-9._:-]+$/.test(probeId)
      && (probeStage === "baseline" || probeStage === "validation")
      && probeClaim && probeFalsifier && probeCommand
      ? { id: probeId, stage: probeStage, claim: probeClaim, falsifier: probeFalsifier, command: probeCommand } satisfies ExecutionProbeBinding
      : undefined;
    seen.add(id);
    out.push({
      id,
      origin,
      category: category as ExecutionObligationCategory,
      phase,
      description,
      command_alternatives: alternatives,
      expected,
      ...(probe ? { probe } : {}),
    });
  }
  return out;
}

/** Validate untrusted probe specs. Probes are declarative data; only the agent
 * sees the bounded command, and ordinary tool hooks observe its result. */
export function normalizeExecutableProbes(value: unknown): ExecutableProbe[] {
  if (!Array.isArray(value)) return [];
  const probes: ExecutableProbe[] = [];
  const seen = new Set<string>();
  for (const raw of value.slice(0, MAX_PROBES)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    const id = boundedText(item.id, 100);
    const claim = boundedText(item.claim, 480);
    const falsifier = boundedText(item.falsifier, 480);
    const command = boundedText(item.command, 1_600);
    const origin = item.origin;
    const category = item.category;
    const alternatives = normalizeAlternatives(item.command_alternatives);
    const expectedBefore = normalizeExpectation(item.expected_before);
    const expectedAfter = normalizeExpectation(item.expected_after);
    const rawArtifact = item.artifact && typeof item.artifact === "object" && !Array.isArray(item.artifact)
      ? item.artifact as Record<string, unknown>
      : null;
    const artifactPath = boundedText(rawArtifact?.path, 200);
    const artifactContent = typeof rawArtifact?.content === "string" && rawArtifact.content.length > 0 && rawArtifact.content.length <= 4_000
      ? rawArtifact.content
      : null;
    const artifact = artifactPath && /^\.hunch-probes\/[A-Za-z0-9._/-]+$/.test(artifactPath)
      && !artifactPath.split("/").includes("..") && artifactContent
      ? { path: artifactPath, content: artifactContent }
      : undefined;
    if (rawArtifact && !artifact) continue;
    if (!id || !/^[A-Za-z0-9._:-]+$/.test(id) || seen.has(id) || !claim || !falsifier || !command) continue;
    if (origin !== "memory" && origin !== "episode" && origin !== "manual") continue;
    if (!(EXECUTION_OBLIGATION_CATEGORIES as readonly unknown[]).includes(category)) continue;
    if (!alternatives.length || !expectedBefore || !expectedAfter) continue;
    seen.add(id);
    probes.push({
      id,
      origin,
      category: category as ExecutionObligationCategory,
      claim,
      falsifier,
      command,
      ...(artifact ? { artifact } : {}),
      command_alternatives: alternatives,
      expected_before: expectedBefore,
      expected_after: expectedAfter,
    });
  }
  return probes;
}

/** Compile one probe into two independently observed receipts. The baseline is
 * eligible only before a product edit; validation is eligible only afterwards. */
export function compileExecutableProbes(value: unknown): ExecutionObligation[] {
  return normalizeExecutableProbes(value).flatMap((probe) => {
    const binding = (stage: ExecutionProbeBinding["stage"]): ExecutionProbeBinding => ({
      id: probe.id,
      stage,
      claim: probe.claim,
      falsifier: probe.falsifier,
      command: probe.command,
    });
    return [
      {
        id: `${probe.id}:baseline`,
        origin: probe.origin,
        category: probe.category,
        phase: "before-edit",
        description: `Establish the pre-change result for: ${probe.claim.slice(0, 260)}`,
        command_alternatives: probe.command_alternatives,
        expected: probe.expected_before,
        probe: binding("baseline"),
      },
      {
        id: `${probe.id}:validation`,
        origin: probe.origin,
        category: probe.category,
        phase: "after-edit",
        description: `Re-run the same falsification probe after the latest edit: ${probe.claim.slice(0, 230)}`,
        command_alternatives: probe.command_alternatives,
        expected: probe.expected_after,
        probe: binding("validation"),
      },
    ];
  });
}

function sameObligation(left: ExecutionObligation, right: ExecutionObligation): boolean {
  const shape = (item: ExecutionObligation): ExecutionObligation => ({
    id: item.id,
    origin: item.origin,
    category: item.category,
    phase: item.phase,
    description: item.description,
    command_alternatives: item.command_alternatives,
    expected: item.expected,
    ...(item.probe ? { probe: item.probe } : {}),
  });
  return JSON.stringify(shape(left)) === JSON.stringify(shape(right));
}

/** Add/refresh controller obligations. Replacing an origin lets a newer
 * hunch_context task discard stale memory obligations without disturbing a
 * benchmark episode or a manually supplied plan. */
export function armExecutionObligations(
  state: PipelineState,
  input: unknown,
  options: { replaceOrigin?: ExecutionObligationOrigin } = {},
): PipelineState {
  const specs = normalizeExecutionObligations(input);
  const existing = new Map(state.obligations.map((item) => [item.id, item]));
  const retained = options.replaceOrigin
    ? state.obligations.filter((item) => item.origin !== options.replaceOrigin)
    : [...state.obligations];
  const byId = new Map(retained.map((item) => [item.id, item]));
  for (const spec of specs) {
    const previous = existing.get(spec.id);
    const tracked: TrackedExecutionObligation = previous && sameObligation(previous, spec)
      ? previous
      : { ...spec, status: "pending" };
    byId.set(spec.id, tracked);
  }
  return { ...state, obligations: [...byId.values()].slice(0, MAX_OBLIGATIONS) };
}

export function pendingExecutionObligations(state: PipelineState): TrackedExecutionObligation[] {
  return state.obligations.filter((item) => item.status !== "satisfied");
}

export interface BeforeEditProbeVerdict {
  block: boolean;
  state: PipelineState;
  reason?: string;
  /** The host cannot report command results, so the evidence is unverifiable:
   * the gate is advisory and `reason` says why instead of denying. */
  unverifiable?: boolean;
}

/** Before-edit evidence is useful only before implementation. At firm/strict,
 * deny at most two product edits per prompt until all such receipts exist;
 * then fail open so a broken probe or discriminator cannot deadlock the agent.
 * A host whose hooks carry no command outcome (`commandOutcomes: false`) can
 * never produce a receipt, so its gate is advisory: it never denies. */
export function beforeEditProbeVerdict(state: PipelineState, opts: { commandOutcomes?: boolean } = {}): BeforeEditProbeVerdict {
  const pending = state.obligations.filter((item) => item.phase === "before-edit" && item.status !== "satisfied");
  if (!pending.length) return { block: false, state };
  if (opts.commandOutcomes === false) {
    return {
      block: false, state, unverifiable: true,
      reason: `Hunch evidence gate is advisory here: this host's hooks do not report command results, so ${pending.length} pre-edit evidence obligation(s) cannot be verified and do not block edits. Run them anyway and check their output yourself.`,
    };
  }
  if (state.probeBlocks >= 1) return { block: false, state };
  const instructions = pending.slice(0, 3).map((item) => {
    const command = item.probe?.command ?? firstCommand(item);
    const markers = item.expected.output_includes?.length ? ` with output including ${item.expected.output_includes.join(" + ")}` : "";
    return `[${item.category}] ${item.description}: run exactly ${command}; expect ${item.expected.success ? "success" : "failure"}${markers}`;
  }).join(". ");
  return {
    block: true,
    state: { ...state, probeBlocks: state.probeBlocks + 1 },
    reason: `Hunch evidence gate — complete all pre-edit evidence before editing product code. ${instructions}. ` +
      `A failed command for the wrong reason does not count.`,
  };
}

export function executionObligationBrief(state: PipelineState): string {
  const pending = pendingExecutionObligations(state);
  if (!pending.length) return "";
  return [
    `Hunch Execution Controller — ${pending.length} observable obligation(s) must be evidenced before completion:`,
    ...pending.map((item, index) => {
      const expectation = `expected result: ${item.expected.success ? "success" : "failure"}` +
        `${item.expected.output_includes?.length ? `; output includes ${item.expected.output_includes.join(" + ")}` : ""}` +
        `${item.expected.output_excludes?.length ? `; output excludes ${item.expected.output_excludes.join(" + ")}` : ""}`;
      if (item.probe?.stage === "baseline") {
        return `${index + 1}. [probe/before-edit] BASELINE — ${item.probe.claim} ` +
          `(run exactly before any product edit: ${item.probe.command}; ${expectation}). ` +
          `Disproof condition: ${item.probe.falsifier}`;
      }
      if (item.probe?.stage === "validation") {
        return `${index + 1}. [probe/after-edit] VALIDATION — re-run probe ${item.probe.id} after the final product edit (${expectation}).`;
      }
      return `${index + 1}. [${item.category}/${item.phase}] ${item.description} ` +
        `(accepted command: ${item.command_alternatives.map((alternative) => alternative.join(" + ")).join(" OR ")}; ${expectation})`;
    }),
    "Before-edit probe baselines cannot be credited after implementation starts. After-edit obligations reset whenever product code changes again. Running a command is not enough: its observed result must satisfy the expectation.",
  ].join("\n");
}

/** Harness/orchestrator injection. Malformed input returns no obligations. */
export function environmentExecutionObligations(value = process.env.HUNCH_EXECUTION_OBLIGATIONS): ExecutionObligation[] {
  if (!value) return [];
  try {
    return normalizeExecutionObligations(JSON.parse(value));
  } catch {
    return [];
  }
}

/** Harness/orchestrator probe injection. Malformed input returns no probes. */
export function environmentExecutableProbes(value = process.env.HUNCH_EXECUTABLE_PROBES): ExecutableProbe[] {
  if (!value) return [];
  try {
    return normalizeExecutableProbes(JSON.parse(value));
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ profiles
/** What counts as verification, per domain. Paths activate a domain; verify
 *  patterns are matched against Bash/PowerShell commands run AFTER an edit.
 *  Test, build and lint commands of any language count everywhere (testRunners.ts);
 *  `verify` adds what else shows the change works in that domain. */
export interface DomainProfile {
  paths: RegExp;
  verify: RegExp;
}

export const DEFAULT_PROFILES: Record<string, DomainProfile> = {
  backend: {
    paths: /(^|\/)(src|lib|server|api|core|store|services?)\/|\.(ts|mts|cts|js|mjs|cjs|py|go|rs|java|kt|scala|cs|fs|rb|php|ex|exs|erl|c|cc|cpp|h|hpp|swift|dart|zig|lua|hs)$/i,
    verify: /\btypecheck\b/i,
  },
  frontend: {
    paths: /\.(tsx|jsx|css|scss|html|vue|svelte)$|(^|\/)(components|pages|site|app|ui)\//i,
    verify: /\bvite(?=\s|$)|next (build|dev)|npm run (build|dev)|pnpm (run )?(build|dev)|\bplaywright (?!install)|storybook/i,
  },
  tests: {
    paths: /(^|\/)(test|tests|__tests__|e2e|spec)\/|\.(test|spec)\.|_test\.(exs|go|py|rb|dart)$|Tests?\.(php|java|kt|cs|swift)$|(^|\/)test_[^/]+\.py$/i,
    verify: /\bplaywright (?!install)/i,
  },
  infra: {
    paths: /Dockerfile|docker-compose|\.tf$|\.tfvars$|(^|\/)(\.github|k8s|helm|terraform|infra|deploy)\/|\.ya?ml$/i,
    verify: /terraform (plan|validate)|docker (build|compose)|kubectl .*--dry-run|helm (lint|template)|actionlint|npm run build/i,
  },
};

/** Product code = behavior that ships. Docs, hunch's own graph, and .claude
 *  config are not gated — editing THIS machinery must never trip it. */
export function isProductPath(p: string): boolean {
  const norm = String(p).replace(/\\/g, "/");
  if (/\.(md|mdx|txt)$/i.test(norm)) return false;
  if (/(^|\/)\.(claude|hunch)(\/|$)/.test(norm)) return false;
  return true;
}

export function classifyDomains(path: string, profiles = DEFAULT_PROFILES): string[] {
  const norm = path.replace(/\\/g, "/");
  return Object.entries(profiles)
    .filter(([, d]) => d.paths.test(norm))
    .map(([name]) => name);
}

function verifyPattern(state: PipelineState, profiles = DEFAULT_PROFILES): RegExp {
  const active = Object.keys(state.domains).filter((d) => profiles[d]);
  const src = (active.length ? active : Object.keys(profiles)).map((d) => profiles[d]!.verify.source).join("|");
  return new RegExp(src, "i");
}

// ------------------------------------------------------- state transitions
/** New user prompt: fresh block budget. */
export function onPrompt(state: PipelineState): PipelineState {
  return { ...state, turn: state.turn + 1, blocks: 0, probeBlocks: 0, vetoBlocks: 0, vetoLogged: [] };
}

/** Edit/Write/MultiEdit landed on `path`. */
export function onEdit(state: PipelineState, path: string, profiles = DEFAULT_PROFILES): PipelineState {
  if (!path || !isProductPath(path)) return state;
  const domains = { ...state.domains };
  for (const d of classifyDomains(path, profiles)) domains[d] = true;
  const editGeneration = state.editGeneration + 1;
  return {
    ...state,
    domains,
    verifyAfterEdit: false,
    editGeneration,
    obligations: state.obligations.map((item) => item.phase === "after-edit"
      ? { ...item, status: "pending", satisfied_by: undefined, satisfied_at_edit: undefined, last_attempt: undefined }
      : item),
    editedFiles: state.editedFiles.includes(path) ? state.editedFiles : [...state.editedFiles, path],
  };
}

/** A node invocation in check shape: any option flags (`--experimental-strip-types`,
 *  `--import=tsx`, `--import tsx`, `--no-warnings`) may precede the check flag. */
const NODE_CHECK_SOURCE = String.raw`\bnode(?:\s+(?:(?:--import|--require|-r|--loader)\s+[^\s-]\S*|--?\w[\w-]*(?:=\S+)?))*\s+(?:--test\b|-e\b|--eval\b|-p\b|--print\b|--check\b|-c\b)`;
export const NODE_CHECK = new RegExp(NODE_CHECK_SOURCE);
/** Hunch's own verify launcher: `<launcher> task verify [options] <id> [options] -- <cmd>`. */
export const TASK_VERIFY_LAUNCHER = /\btask\s+verify(?:\s+(?!--(?:\s|$))\S+)*?\s+--(?:\s|$)/;

/** Programs that show, move, store or fetch files: naming a file or a test runner to one checks nothing. */
const NO_CHECK = /^(?:cat|bat|head|tail|less|more|ls|tree|stat|wc|file|du|grep|egrep|fgrep|rg|ag|find|fd|sed|awk|sort|cut|diff|cmp|echo|printf|tee|cp|mv|rm|ln|mkdir|touch|chmod|chown|cd|pushd|popd|pwd|which|type|export|code|vim?|nano|open|git|gh|curl|wget|(?:npm|pnpm|yarn|bun|pip3?|cargo|go|gem|composer|apt(?:-get)?|brew)\s+(?:i|install|ci|add|remove|uninstall|update|upgrade|view|info|get)|Get-Content|Select-String|Copy-Item|Move-Item|Set-Content)(?:\s|$)/i;
/** Asking a runner about itself. */
const ABOUT = /\s(?:--help|-h|--version)(?:\s|$)/;
/** The parts of a command line that could be a check. */
function checkingParts(command: string): string[] {
  const parts = (command.length > 20_000 ? null : shellSegments(command)?.map((s) => s.text)) ?? command.split(/&&|\|\||[;|\n]/);
  return parts.map((p) => p.trim()).filter((p) => p && !NO_CHECK.test(p.replace(/^(?:sudo\s+|\w+=\S*\s+)+/, "")) && !ABOUT.test(p));
}
/** What a finished check's output gives away when the host says nothing of its result. */
const FAILED_OUTPUT = /\berror TS\d+:|^npm (?:ERR!|error) /m;
/** `state` once a check passed: every file edited so far is covered. */
function verified(state: PipelineState): PipelineState {
  return { ...state, verifyAfterEdit: true, editedFiles: [], domains: {}, running: undefined };
}

/** The host reports that a background command ended (Claude Code's task notification, its own
 *  words and not the user's). It speaks for the edits made before the check started. */
export function onBackgroundResult(state: PipelineState, notice: string | undefined): PipelineState {
  if (!state.running || !notice || !/^\s*<task-notification>/i.test(notice)) return state;
  const code = /\(exit code (-?\d+)\)/.exec(notice)?.[1];
  if (code === undefined) return state;
  return code === "0" && state.running.generation === state.editGeneration ? verified(state) : { ...state, running: undefined };
}

/** A shell command ran. After an edit, it counts as verification when it finished
 *  without failing and is verify-shaped for an active domain, a generic runner (`node --test`,
 *  `node -e` assertions), or names an edited file — a bespoke check on the
 *  thing you changed is verification, and uncredited real checks are how a
 *  gate gets disabled out of annoyance (first live false-negative: an HTML
 *  structure assertion via `node -e` was blocked on 2026-07-08). */
export function onCommand(
  state: PipelineState,
  command: string,
  outcome: { status: "success" | "failure" | "unknown"; output: string; running?: true } = { status: "unknown", output: "" },
  profiles = DEFAULT_PROFILES,
): PipelineState {
  const normalizedCommand = command.replace(/\s+/g, " ").trim().toLowerCase();
  const obligations = state.obligations.map((item): TrackedExecutionObligation => {
    const eligible = item.phase === "session"
      || (item.phase === "before-edit" && state.editGeneration === 0)
      || (item.phase === "after-edit" && state.editGeneration > 0);
    const matched = eligible && item.command_alternatives.some((alternative) =>
      alternative.every((token) => normalizedCommand.includes(token.toLowerCase()))
    );
    if (!matched) return item;
    const normalizedOutput = outcome.output.toLowerCase();
    const missingOutput = (item.expected.output_includes ?? []).filter((marker) => !normalizedOutput.includes(marker.toLowerCase()));
    const forbiddenOutput = (item.expected.output_excludes ?? []).filter((marker) => normalizedOutput.includes(marker.toLowerCase()));
    const expectedOutcome = outcome.status !== "unknown" && (outcome.status === "success") === item.expected.success;
    const expectationMet = expectedOutcome && missingOutput.length === 0 && forbiddenOutput.length === 0;
    const lastAttempt: ExecutionAttempt = {
      command: command.slice(0, 500),
      outcome: outcome.status,
      expectation_met: expectationMet,
      ...(missingOutput.length ? { missing_output: missingOutput } : {}),
      ...(forbiddenOutput.length ? { forbidden_output: forbiddenOutput } : {}),
    };
    // A probe receipt is a phase-bound observation, not the status of the last
    // arbitrary runner experiment. Once red/green is observed, later command
    // wrappers or infrastructure failures cannot erase it; a later product edit
    // still resets validation through onEdit above.
    if (!expectationMet && item.status === "satisfied" && item.probe) return item;
    return expectationMet ? {
      ...item,
      status: "satisfied",
      satisfied_by: command.slice(0, 500),
      satisfied_at_edit: state.editGeneration,
      last_attempt: lastAttempt,
    } : {
      ...item,
      status: "pending",
      satisfied_by: undefined,
      satisfied_at_edit: undefined,
      last_attempt: lastAttempt,
    };
  });
  if (!state.editedFiles.length) return { ...state, obligations };
  const parts = checkingParts(command);
  const names = state.editedFiles.map((f) => f.replace(/\\/g, "/").split("/").pop()).filter((n): n is string => !!n);
  const editedFileNamed = parts.some((part) => names.some((name) => part.includes(name)));
  const verifyShaped = TASK_VERIFY_LAUNCHER.test(command) || parts.some((part) => runsCheck(part) || verifyPattern(state, profiles).test(part) || NODE_CHECK.test(part));
  if (!verifyShaped && !editedFileNamed) {
    // The output file of a check that ran in the background, read once it was done.
    const result = state.running?.generation === state.editGeneration ? summaryResult(outcome.output) : null;
    return result === null ? { ...state, obligations } : result ? verified({ ...state, obligations }) : { ...state, obligations, running: undefined };
  }
  if (outcome.running || shellSegments(command)?.some((s) => s.after === "&")) return { ...state, obligations, running: { command: command.slice(0, 120), generation: state.editGeneration } };
  const check = observedCheck(command, outcome);
  const passed = check ? check.passed
    : outcome.status !== "failure" && summaryResult(outcome.output) !== false && !(outcome.status === "unknown" && FAILED_OUTPUT.test(outcome.output));
  return passed ? verified({ ...state, obligations }) : { ...state, obligations };
}

/** A verification-class skill ran (/verify, /code-review) — counts as coverage. */
export function onSkill(state: PipelineState, skill: string): PipelineState {
  if (/code-review|verify|review/i.test(skill)) return verified(state);
  return state;
}

export type ProofActivity =
  | { kind: "edit" }
  | { kind: "command"; command: string }
  | { kind: "skill" };

export interface ProofCheckpoint {
  state: PipelineState;
  reminder?: string;
  reason?: "evidence-handoff" | "first-edit" | "proof-invalidated" | "falsifier-pivot" | "attempt-mismatch" | "cadence";
}

const PROOF_CHECKPOINT_INTERVAL = 6;
const MAX_PROOF_REMINDERS = 8;

function firstCommand(item: TrackedExecutionObligation): string {
  return item.probe?.command ?? item.command_alternatives[0]?.join(" ") ?? "the supplied proof command";
}

/** Schedule bounded proof reminders while work is still happening. Stop is too
 * late for clients that terminate at a hard turn budget, so the controller also
 * injects checkpoints at the evidence→implementation handoff, after the first
 * product edit, invalidated proof receipts, mismatched proof attempts, and a
 * small activity cadence. */
export function proofCheckpoint(before: PipelineState, after: PipelineState, activity: ProofActivity): ProofCheckpoint {
  if (!after.obligations.length) return { state: after };
  const proofActivity = Math.max(0, after.proofActivity) + 1;
  let state = { ...after, proofActivity };
  const pending = pendingExecutionObligations(state);
  if (!pending.length || state.proofReminders >= MAX_PROOF_REMINDERS) return { state };

  const attempted = activity.kind === "command"
    ? pending.find((item) => item.last_attempt?.command === activity.command.slice(0, 500) && !item.last_attempt.expectation_met)
    : undefined;
  const attemptedProbe = attempted?.probe;
  const attempt = attempted?.last_attempt;
  const baseline = attemptedProbe?.stage === "validation"
    ? after.obligations.find((item) => item.probe?.id === attemptedProbe.id && item.probe?.stage === "baseline")
    : undefined;
  const baselineMarkers = new Set((baseline?.expected.output_includes ?? []).map((marker) => marker.toLowerCase()));
  const changedMarkers = (attempted?.expected.output_includes ?? [])
    .filter((marker) => !baselineMarkers.has(marker.toLowerCase()));
  const missingMarkers = new Set((attempted?.last_attempt?.missing_output ?? []).map((marker) => marker.toLowerCase()));
  const observedChanges = changedMarkers.filter((marker) => !missingMarkers.has(marker.toLowerCase()));
  const survivingFailures = changedMarkers.filter((marker) => missingMarkers.has(marker.toLowerCase()));
  const markerKey = (marker: string): string | undefined => marker.match(/^([^=\s]+)=/)?.[1]?.toLowerCase();
  const forbiddenMarkers = attempt?.forbidden_output ?? [];
  const regressedControls = (attempt?.missing_output ?? []).flatMap((missing) => {
    if (!baselineMarkers.has(missing.toLowerCase())) return [];
    const key = markerKey(missing);
    const observed = key ? forbiddenMarkers.find((marker) => markerKey(marker) === key) : undefined;
    return observed ? [`${missing} → ${observed}`] : [];
  });
  const expectedOutcomeObserved = !!attempt && attempt.outcome !== "unknown"
    && (attempt.outcome === "success") === attempted?.expected.success;
  const falsifierPivot = attemptedProbe?.stage === "validation"
    && baseline?.status === "satisfied"
    && expectedOutcomeObserved
    && observedChanges.length > 0
    && survivingFailures.length > 0;
  const invalidated = activity.kind === "edit"
    ? before.obligations.filter((item) => item.phase === "after-edit" && item.status === "satisfied").length
    : 0;
  const firstEdit = activity.kind === "edit" && before.editGeneration === 0 && after.editGeneration > 0;
  const pendingBeforeEdit = after.editGeneration === 0 && pending.some((item) => item.phase === "before-edit");
  const evidenceHandoff = after.editGeneration === 0
    && before.obligations.some((item) => item.phase === "before-edit" && item.status === "pending")
    && !after.obligations.some((item) => item.phase === "before-edit" && item.status === "pending")
    && pending.some((item) => item.phase === "after-edit");
  const cadenceDue = (after.editGeneration > 0 || pendingBeforeEdit)
    && proofActivity - Math.max(0, after.proofReminderActivity) >= PROOF_CHECKPOINT_INTERVAL;

  const reason: ProofCheckpoint["reason"] = falsifierPivot
    ? "falsifier-pivot"
    : attempted
      ? "attempt-mismatch"
    : invalidated > 0
      ? "proof-invalidated"
      : firstEdit
        ? "first-edit"
        : evidenceHandoff
          ? "evidence-handoff"
        : cadenceDue
          ? "cadence"
          : undefined;
  if (!reason) return { state };

  const completed = state.obligations.length - pending.length;
  const ordered = [...pending].sort((left, right) => Number(right.phase === "after-edit") - Number(left.phase === "after-edit"));
  const next = ordered.slice(0, 3)
    .map((item) => `[${item.category}] ${item.description} — run: ${firstCommand(item)}`)
    .join("; ");
  let headline: string;
  if (falsifierPivot && attempted?.probe) {
    const regression = regressedControls.length
      ? ` A baseline control regressed (${regressedControls.join(" + ")}).`
      : "";
    headline = `Hunch falsifier pivot: this edit made part of the contrast newly green (${observedChanges.join(" + ")}), while the result is still missing ${survivingFailures.join(" + ")}.${regression} Preserve the newly green behavior and inspect the first mechanism or ownership boundary unique to the surviving control. Do not rerun unchanged, broaden the same fix, or revert to baseline unless you can name a replacement mechanism and test it in the next edit. If another check conflicts, classify it against the current task and provenance as an invariant or a stale expectation; a pre-fix snapshot is not an automatic veto. Make one targeted edit, then rerun the exact probe. Falsifier: ${attempted.probe.falsifier}`;
  } else if (attempted?.last_attempt) {
    const attempt = attempted.last_attempt;
    const mismatch = [
      `observed ${attempt.outcome}`,
      ...(attempt.missing_output?.length ? [`missing output: ${attempt.missing_output.join(" + ")}`] : []),
      ...(attempt.forbidden_output?.length ? [`forbidden output present: ${attempt.forbidden_output.join(" + ")}`] : []),
    ].join("; ");
    headline = `Hunch proof attempt did not satisfy [${attempted.category}] ${attempted.description} (${mismatch}).`;
  } else if (invalidated > 0) {
    headline = `Hunch proof checkpoint: the latest product edit invalidated ${invalidated} after-edit receipt(s).`;
  } else if (firstEdit) {
    headline = "Hunch proof checkpoint: product implementation has started; reserve a verification block before the turn ends.";
  } else if (evidenceHandoff) {
    headline = "Hunch phase handoff: pre-edit evidence is complete. Stop expanding the diagnosis; make the smallest chosen product edit now, then prove the pending contract.";
  } else if (pendingBeforeEdit) {
    headline = "Hunch evidence checkpoint: investigation is consuming the pre-edit budget; finish the narrowest prerequisite before changing product code.";
  } else {
    headline = "Hunch proof checkpoint: investigation is consuming the work budget; run the narrowest pending proof now.";
  }
  state = {
    ...state,
    proofReminderActivity: proofActivity,
    proofReminders: state.proofReminders + 1,
  };
  return {
    state,
    reason,
    reminder: `${headline} ${completed}/${state.obligations.length} expected result(s) proved. Pending: ${next}. ` +
      "A matching command alone does not count, and turn-budget exhaustion is unresolved—not completion.",
  };
}

// ------------------------------------------------------------------- gates
export const PIPELINE_LOOP = [
  "Hunch operating loop (judged on observable facts, not claims):",
  "1. SCOPE — define done as something observable (a passing test, a number).",
  "2. EVIDENCE — before editing, run the failing thing or read the real code path.",
  "3. CHANGE — smallest edit that fixes the root cause.",
  "4. VERIFY — after the last edit, RUN the relevant check; no exit code, no result.",
  "5. ATTACK — what would make this conclusion wrong?",
  "6. REPORT — what ran, what passed, what stays unverified; failures verbatim.",
].join("\n");

export const UNVERIFIED_NAG =
  "Hunch pipeline: earlier product edits are still UNVERIFIED — run the relevant test/build/typecheck before claiming anything about them.";

export function unverifiedNag(state: PipelineState): string {
  const pending = pendingExecutionObligations(state);
  const generic = !state.verifyAfterEdit ? UNVERIFIED_NAG : "Hunch Execution Controller: completion evidence is still incomplete.";
  if (!pending.length) return generic;
  return `${generic} Controller obligations still pending: ${pending.slice(0, 4).map((item) => `[${item.category}] ${item.description}`).join("; ")}.`;
}

const MAX_LESSONS = 6;
const MAX_RECALLED = 50;
const PROFILE_CHECK = new RegExp([...Object.values(DEFAULT_PROFILES).map((p) => p.verify.source), NODE_CHECK_SOURCE].join("|"), "i");
/** Any profile's check shape: the reminder fires when the agent starts proving
 *  its work, whatever the domain. */
export const CHECK_SHAPE = { test: (command: string): boolean => runsCheck(command) || PROFILE_CHECK.test(command) };

/** Record lessons the grounding just delivered (dedup by id; first delivery keeps its baseline). */
export function onLessonsDelivered(state: PipelineState, lessons: readonly Omit<PendingLesson, "reminded">[]): PipelineState {
  const known = new Set(state.lessons.map((l) => l.id));
  const added = lessons.filter((l) => !known.has(l.id)).map((l) => ({ ...l, reminded: false }));
  return added.length ? { ...state, lessons: [...state.lessons, ...added].slice(-MAX_LESSONS) } : state;
}

/** The one follow-up an advisory lesson gets. It fires when the agent runs a
 *  check (test/build/typecheck) while a delivered lesson's function is still
 *  untouched: the moment the agent thinks it is done, which is when an ignored
 *  lesson would otherwise ship. Once per lesson, never a block. `hashOf`
 *  returns the function's current body hash (null: cannot tell, stay silent). */
export function lessonReminder(
  state: PipelineState,
  command: string,
  hashOf: (lesson: PendingLesson) => string | null,
): { state: PipelineState; reminder: string } {
  if (!CHECK_SHAPE.test(command) || !state.lessons.some((l) => !l.reminded)) return { state, reminder: "" };
  const due: PendingLesson[] = [];
  const lessons = state.lessons.map((l) => {
    if (l.reminded) return l;
    const now = hashOf(l);
    if (now === null || l.hash === null) return l;
    if (now !== l.hash) return { ...l, reminded: true };
    due.push(l);
    return { ...l, reminded: true };
  });
  if (!due.length) return { state: { ...state, lessons }, reminder: "" };
  const lines = due.map((l) => {
    const via = l.callers.length ? ` ${l.callers.slice(0, 3).map((c) => `\`${c}\``).join(", ")} call${l.callers.length === 1 ? "s" : ""} it, so your change runs through the copy that lacks the fix.` : "";
    return `- \`${l.symbol}\` (${l.file}) is unchanged since Hunch showed you the change its same-shaped sibling \`${l.sibling}\` (${l.siblingFile}) received: ${l.change}.${via}`;
  });
  return {
    state: { ...state, lessons },
    reminder: [
      "Hunch — before you finish: a lesson delivered earlier is still open.",
      ...lines,
      "The checks you are running were written before this lesson; unless one feeds this function the input the sibling's change handles, they do not show it is covered. Carry the change with a test. It does not apply only if that input cannot reach the function or is already handled another way; then say which in your final answer. \"Pre-existing\" or \"outside this task\" does not count: your change runs through this copy, so leaving it ships the gap again inside your change.",
    ].join("\n"),
  };
}

/** Stop-gate verdict. Blocks only at firm/strict, only with unverified product
 *  edits, and once per turn: a reminder, not a wall. */
export function stopVerdict(state: PipelineState, firmness: Firmness): { block: false } | { block: true; reason: string; state: PipelineState } {
  const gated = firmness === "firm" || firmness === "strict";
  const pending = pendingExecutionObligations(state);
  const genericPending = !state.verifyAfterEdit && state.editedFiles.length > 0;
  if (!gated || (!genericPending && !pending.length) || state.blocks >= 1) return { block: false };
  const domains = Object.keys(state.domains).join(", ") || "generic";
  const obligationReason = pending.length
    ? ` Specific obligations still pending: ${pending.slice(0, 6).map((item) => `[${item.category}/${item.phase}] ${item.description}`).join("; ")}. Run command evidence matching the supplied alternatives after the latest edit where required.`
    : "";
  return {
    block: true,
    state: { ...state, blocks: state.blocks + 1 },
    reason:
      `Hunch pipeline gate — VERIFY unsatisfied.${genericPending ? ` Product files were edited (${state.editedFiles.slice(-5).join(", ")}) but ${state.running?.generation === state.editGeneration ? `\`${state.running.command}\` was still running: wait for its result` : "no check has passed since"} (domain: ${domains}).` : ""}` +
      obligationReason.replace("Run command evidence matching the supplied alternatives", "Run a supplied command and obtain its expected result") + ` Do now, in order: ` +
      `(1) run the relevant test/build/typecheck for those files; ` +
      `(2) one honest paragraph attacking your own conclusion — what would make it wrong; ` +
      `(3) report what ran, what passed, what stays unverified. ` +
      `If verification is truly impossible here, say so explicitly and why.`,
  };
}

// ------------------------------------------------------------------ storage
/** Read per call, never at module load: a hook daemon serves each request under that
 * request's TEMP/TMP/TMPDIR. */
const stateDir = (): string => join(tmpdir(), "hunch-pipeline");
const SWEEP_AGE_MS = 48 * 3600 * 1000;

export function pipelineEnabled(): boolean {
  return process.env.HUNCH_PIPELINE !== "0";
}

/** Hooks stay silent when retrieval finds nothing relevant. On by default; env
 * HUNCH_QUIET_EMPTY or `.hunch/config.json` hooks.quiet_empty turns it off (see
 * hookSwitches.ts). Read at call time, never at module load (a hook may run in a daemon). */
export function quietEmptyEnabled(root?: string): boolean {
  return hookSwitch("quiet_empty", root).value === true;
}

/** The SessionStart operating-loop text (PIPELINE_LOOP). Opt-in, default off: env
 * HUNCH_LOOP or `.hunch/config.json` hooks.loop turns it on. */
export function loopEnabled(root?: string): boolean {
  return pipelineEnabled() && hookSwitch("loop", root).value === true;
}

/** Load session state; on ANY problem return a fresh state (never throw). */
/** Session shell-written paths kept for the Stop-time Veto. */
export const MAX_SHELL_WRITTEN = 500;
export const MAX_COMMITTED_HITS = 20;

export function loadPipelineState(sessionId: string): PipelineState {
  try {
    const raw = JSON.parse(readFileSync(stateFile(sessionId), "utf8")) as Partial<PipelineState>;
    const state = { ...emptyState(), ...raw };
    state.proofActivity = Number.isSafeInteger(raw.proofActivity) && raw.proofActivity! >= 0 ? raw.proofActivity! : 0;
    state.proofReminderActivity = Number.isSafeInteger(raw.proofReminderActivity) && raw.proofReminderActivity! >= 0 ? raw.proofReminderActivity! : 0;
    state.proofReminders = Number.isSafeInteger(raw.proofReminders) && raw.proofReminders! >= 0 ? raw.proofReminders! : 0;
    state.probeBlocks = Number.isSafeInteger(raw.probeBlocks) && raw.probeBlocks! >= 0 ? raw.probeBlocks! : 0;
    state.vetoBlocks = Number.isSafeInteger(raw.vetoBlocks) && raw.vetoBlocks! >= 0 ? raw.vetoBlocks! : 0;
    state.running = typeof raw.running?.command === "string" && Number.isSafeInteger(raw.running.generation) ? raw.running : undefined;
    state.committedHits = (Array.isArray(raw.committedHits) ? raw.committedHits : []).filter((h) => typeof h?.file === "string" && /^[0-9a-f]+$/.test(h?.base)).slice(-MAX_COMMITTED_HITS);
    state.shellWritten = (Array.isArray(raw.shellWritten) ? raw.shellWritten : []).filter((f): f is string => typeof f === "string").slice(-MAX_SHELL_WRITTEN);
    state.blockStreak = raw.blockStreak && typeof raw.blockStreak === "object" && typeof raw.blockStreak.key === "string"
      && Number.isSafeInteger(raw.blockStreak.count) && raw.blockStreak.count > 0
      ? { key: raw.blockStreak.key, count: raw.blockStreak.count } : undefined;
    state.vetoLogged = (Array.isArray(raw.vetoLogged) ? raw.vetoLogged : []).filter((k): k is string => typeof k === "string");
    state.lessons = (Array.isArray(raw.lessons) ? raw.lessons : []).filter((l): l is PendingLesson => !!l && typeof l === "object"
      && typeof l.id === "string" && typeof l.file === "string" && typeof l.symbol === "string" && typeof l.sibling === "string"
      && typeof l.siblingFile === "string" && typeof l.change === "string" && Array.isArray(l.callers)
      && (l.hash === null || typeof l.hash === "string") && typeof l.reminded === "boolean").slice(-MAX_LESSONS);
    state.recalled = (Array.isArray(raw.recalled) ? raw.recalled : []).filter((id): id is string => typeof id === "string").slice(-MAX_RECALLED);
    const specs = normalizeExecutionObligations(raw.obligations);
    const tracked = new Map((Array.isArray(raw.obligations) ? raw.obligations : []).map((item) => {
      const candidate = item as Partial<TrackedExecutionObligation>;
      return [candidate.id, candidate];
    }));
    state.obligations = specs.map((spec) => {
      const previous = tracked.get(spec.id);
      const rawAttempt = previous?.last_attempt && typeof previous.last_attempt === "object"
        ? previous.last_attempt as Partial<ExecutionAttempt>
        : null;
      const attempt: ExecutionAttempt | null = rawAttempt
        && typeof rawAttempt.command === "string"
        && (rawAttempt.outcome === "success" || rawAttempt.outcome === "failure" || rawAttempt.outcome === "unknown")
        && typeof rawAttempt.expectation_met === "boolean"
        ? {
          command: rawAttempt.command.slice(0, 500),
          outcome: rawAttempt.outcome,
          expectation_met: rawAttempt.expectation_met,
          ...(Array.isArray(rawAttempt.missing_output)
            ? { missing_output: rawAttempt.missing_output.filter((item): item is string => typeof item === "string").slice(0, MAX_OUTPUT_MARKERS) }
            : {}),
          ...(Array.isArray(rawAttempt.forbidden_output)
            ? { forbidden_output: rawAttempt.forbidden_output.filter((item): item is string => typeof item === "string").slice(0, MAX_OUTPUT_MARKERS) }
            : {}),
        }
        : null;
      return {
        ...spec,
        status: previous?.status === "satisfied" && attempt?.expectation_met ? "satisfied" : "pending",
        ...(previous?.status === "satisfied" && attempt?.expectation_met && typeof previous.satisfied_by === "string"
          ? { satisfied_by: previous.satisfied_by.slice(0, 500) }
          : {}),
        ...(previous?.status === "satisfied" && attempt?.expectation_met && Number.isSafeInteger(previous.satisfied_at_edit)
          ? { satisfied_at_edit: previous.satisfied_at_edit }
          : {}),
        ...(attempt ? { last_attempt: attempt } : {}),
      };
    });
    return state;
  } catch {
    return emptyState();
  }
}

/** Persist session state (best effort — scratch data, single writer). */
export function savePipelineState(sessionId: string, state: PipelineState): void {
  try {
    mkdirSync(stateDir(), { recursive: true });
    sweep();
    writeFileSync(stateFile(sessionId), JSON.stringify(state));
  } catch {
    /* losing scratch state beats breaking the hook */
  }
}

function stateFile(sessionId: string): string {
  return join(stateDir(), `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
}

function sweep(): void {
  try {
    const dir = stateDir();
    for (const f of readdirSync(dir)) {
      try {
        if (Date.now() - statSync(join(dir, f)).mtimeMs > SWEEP_AGE_MS) rmSync(join(dir, f), { force: true });
      } catch {
        /* raced — skip */
      }
    }
  } catch {
    /* dir unreadable — skip */
  }
}
