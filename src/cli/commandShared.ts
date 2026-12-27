// What more than one group of commands needs: opening the store, sending memory on, asking the person.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname, basename, resolve } from "node:path";
import { hunchPaths, findRoot, realpathNorm } from "../core/paths.js";
import { plainWords } from "./plainError.js";
import { findingsWait, settleWaiting } from "../integrations/findingState.js";
import { cameAlong, committedAt, HunchStore } from "../store/hunchStore.js";
import { parallelLastChange, unpushedMemory, mainWorktreeRoot, type HunchPullStatus, type HunchPullFailureDetail, foreignRepoEnv } from "../extractors/git.js";
import { footing, planRepair, repairAffected, repairDecision, repairConstraint, type RepairPlan } from "../core/repair.js";
import { commitMoves, followMoves, movedWhole, stagedMoves, under, type Moves } from "../extractors/moves.js";
import { planPolicyRepair, repairPolicySpec, type PolicyBindingRewrite } from "../constitution/repairPolicies.js";
import type { EntityFor } from "../core/types.js";
import { EXIT_PERSON_REQUIRED, requirePerson, personTokenVerified } from "../core/personGate.js";
import { isPrivateRecord, signerName } from "../integrations/signoffSession.js";
import { signerHere } from "../integrations/approval.js";
import { signAs } from "../core/approvers.js";
import { flushMemoryHome, flushMemoryHomes, holdsOnDefaultBranch, heldNotice, recordHeldCaptures, commitsSomething, foldHeldCaptures, foldsMemory, type MemoryHome } from "../integrations/sync.js";
import { replacedHistoryNote } from "../integrations/replacedHistory.js";
import { healClaudeConfigCaseSplit } from "../integrations/claudeConfig.js";
import { ConstitutionService } from "../constitution/service.js";
import type { Constraint, Decision, EntityKind } from "../core/types.js";
import { ENTITY_KINDS } from "../core/types.js";
import { dim } from "./invocation.js";
import { openTeamStore, type TeamStoreOptions } from "./teamStore.js";

/** Where `hunch private`/`shared` anchor the default overlay store: the MAIN worktree
 *  root, shared by the write and the opt-out gate so they cannot diverge. */
export function overlayAnchor(root: string): string {
  return mainWorktreeRoot(root);
}

// `--public-only` on any command: only this repository's committed records, whatever this machine has.
let publicOnly = false;

/** What `--public-only` on the running command said; the CLI's own hook sets it. */
export function setPublicOnly(on: boolean): void { publicOnly = on; }

/** `only`: the record ids whose staleness will be shown; every file asked about is a git spawn. */
export async function staleBatched(store: HunchStore, root: string, only?: ReadonlySet<string>) {
  const b = parallelLastChange(root);
  await b.prefetch(store.stalenessFiles(only));
  const found = store.changedSince(b.lastChange, only);
  await b.prefetch(found.map(committedAt));
  return found.filter((s) => !cameAlong(s, b.lastChange));
}

export function storeFor(opts: TeamStoreOptions = {}): { store: HunchStore; root: string; teamPullStatus: HunchPullStatus | null; teamPullDetail?: HunchPullFailureDetail } {
  const root = findRoot();
  const { store, teamPullStatus, teamPullDetail } = openTeamStore(root, { publicOnly, ...opts });
  let said = false;
  store.onIndexBusy = () => {
    if (said) return;
    said = true;
    console.error("⚠ another Hunch process is using this project's index. Records and rules are read from their files; search and dependents come from the last index and may miss the newest changes.");
  };
  return { store, root, teamPullStatus, teamPullDetail };
}

/** Whether a public memory flush commits the tracked grounding docs itself. When it
 *  won't (auto-commit off, or held on this branch), a by-hand command refreshes them on disk
 *  instead, so CLAUDE.md never keeps enforcing what the command just changed. Where memory rides
 *  the user's own commits, refreshExistingGrounding leaves them and says which are outdated. */
export function publicFlushCommitsGrounding(store: HunchStore, root: string): boolean {
  return store.autoCommit && !holdsOnDefaultBranch(hunchPaths(root).hunch);
}

// A held public flush says so once per command, on stderr: stdout may be a --json payload.
let heldNoticePrinted = false;
export function noteHeld(publicHunchDir: string): void {
  if (heldNoticePrinted) return;
  heldNoticePrinted = true;
  console.error(`  ↳ ${heldNotice(publicHunchDir)}`);
}

export function pumpMemoryHome(store: HunchStore, root: string, home: MemoryHome, message: string): ReturnType<typeof flushMemoryHome> {
  const flush = flushMemoryHome(store, hunchPaths(root).hunch, home, message);
  if (flush === "held") noteHeld(hunchPaths(root).hunch);
  return flush;
}

export function pumpMemoryHomes(store: HunchStore, root: string, homes: Iterable<MemoryHome>, message: string): void {
  const flushes = flushMemoryHomes(store, hunchPaths(root).hunch, homes, message);
  if (flushes.public === "held") noteHeld(hunchPaths(root).hunch);
}

/** Parse a `--samples` flag into a finite positive count, or undefined so the ensemble
 *  uses its default depth. A typo'd value (`--samples abc`) must NOT become NaN — that
 *  would silently collapse --deep to the deterministic fallback. */
export function parseSamples(v: string | undefined): number | undefined {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? Math.trunc(n) : undefined;
}

export function foldHeld(root: string, quiet: boolean): void {
  try {
    if (foldsMemory(hunchPaths(root).hunch)) {
      if (!commitsSomething(hunchPaths(root).hunch)) return;
      correctStagedMoves(root);
      settleEarlierFixes(root);
    }
    const folded = foldHeldCaptures(hunchPaths(root).hunch);
    if (folded.notice) console.error(`hunch: ${folded.notice}`);
    if (folded.reason) console.error(`hunch: ${folded.reason}`);
    else if (folded.staged.length && !quiet) console.log(`hunch: staged ${folded.staged.length} held .hunch/ file(s) into this commit`);
  } catch { /* a fold never blocks a commit */ }
}

/** The commit that renames a file corrects what the records name too, so every clone gets both at
 *  once. The rest of the memory's homes follow after the commit. */
export function correctStagedMoves(root: string): void {
  const moves = stagedMoves(root);
  if (!moves.renames.length) return;
  const { store } = storeFor();
  try {
    if (!store.workingPrivately && runRepair(store, root, moves, true, { commitMode: "deferred", publicOnly: true })?.publicTouched) recordHeldCaptures(hunchPaths(root).hunch);
  } finally { store.close(); }
}

/** Findings an earlier commit fixed (integrations/findingState.ts). */
export function settleEarlierFixes(root: string): void {
  if (!findingsWait(root)) return;
  const { store } = storeFor();
  try { if (settleWaiting(store, root)) recordHeldCaptures(hunchPaths(root).hunch); } finally { store.close(); }
}

export function readOverlaySetupLocal(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("not an object");
  return parsed as Record<string, unknown>;
}

/** Records on this machine that can't be read: which file, and how to get the last good copy back. */
export function brokenRecords(store: HunchStore): Array<{ what: string; todo: string }> {
  return store.damagedFiles().map(({ file, why, loads }) => {
    const dir = dirname(file), name = basename(file);
    const git = (...args: string[]): string => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env: foreignRepoEnv(process.env) }).stdout ?? "";
    // The committed copy may be the damaged one.
    const good = ["HEAD", ...git("log", "-n", "50", "--format=%h", "--", name).split("\n").filter(Boolean)].find((rev) => loads(git("show", `${rev}:./${name}`)));
    return { what: `${file} can't be read, so Hunch doesn't use it (${why})`, todo: good ? `Correct it, or get the last good copy back: git -C ${JSON.stringify(dir)} checkout ${good} -- ${name}` : "Git has no good copy of it: repair the JSON by hand" };
  });
}

/** Memory saved here that the remote does not have, or "". */
export function unpushedLine(store: HunchStore): string {
  const replaced = store.privateDir ? replacedHistoryNote(store.privateDir, store.mode) : "";
  if (replaced) return replaced;
  const n = store.privateDir ? unpushedMemory(store.privateDir) : 0;
  return n ? `${n} memory commit(s) on this machine only, not pushed yet. ${store.privateAutoCommit ? "Hunch keeps trying; to" : "To"} try now: hunch ${store.mode === "shared" ? "shared" : "private"} --sync` : "";
}

// ---- edit / link / remove / restore (one memory record, human channel) -----
/** A shared record while this clone works privately. The write itself would be refused too
 *  (privateGate.ts); this says so before a lookup or a question that no longer matters. */
export const heldByAll = (store: HunchStore, kind: EntityKind, id: string): boolean => store.workingPrivately && !store.isPersonal(kind, id) && !!store.sharedRec(kind, id);

// ---- review (curate loop) -------------------------------------------------
export function decisionMemoryHome(store: HunchStore, id: string): MemoryHome {
  return store.getPrivateRec("decisions", id) ? "private" : "public";
}

export function putDecisionInHome(store: HunchStore, d: Decision, home: MemoryHome): void {
  if (home === "private") store.putPrivate("decisions", d);
  else store.json.put("decisions", d);
}

/** Self-repair (Phase 5): heal exact-path memory bindings after a commit's renames.
 *  Returns the plan (null when the commit renamed nothing that memory binds).
 *  Apply mode rewrites the records in their homes and reindexes. Standalone repair
 *  auto-commits each touched home as a revertable `repair` move; automatic sync
 *  defers those commits into its final per-home flush. */
export type RepairResult = {
  plan: RepairPlan;
  policyRewrites: PolicyBindingRewrite[];
  applied: boolean;
  publicTouched: boolean;
  privateTouched: boolean;
};

export function runRepair(
  store: HunchStore,
  root: string,
  moves: Moves,
  apply: boolean,
  options: { commitMode?: "immediate" | "deferred"; only?: ReadonlySet<string>; mayGrow?: ReadonlySet<string>; publicOnly?: boolean } = {},
): RepairResult | null {
  const only = options.only && [...options.only].map(footing);
  const renames = moves.renames.filter((r) => !only || only.some((p) => r.before === p || r.before.startsWith(`${p}/`)));
  if (!renames.length) return null;
  const whole = movedWhole(moves, root);
  const from = <K extends "decisions" | "constraints" | "bugs" | "findings">(kind: K) => (options.publicOnly ? store.recsInHome(kind, "public") : store.recs(kind));
  const plan = planRepair(renames, from("decisions"), from("constraints"), { bugs: from("bugs"), findings: from("findings"), movedWhole: whole, under: under(moves, root), mayGrow: (c) => !options.mayGrow || options.mayGrow.has(c.id) });
  // Policy bindings heal under the same zero-guessing contract; a broken policy
  // store must never take graph-record repair down (fail open).
  let service: ConstitutionService | null = null;
  let policyRewrites: PolicyBindingRewrite[] = [];
  try {
    service = new ConstitutionService(store, root);
    policyRewrites = planPolicyRepair(renames, service.list({ publicOnly: !!options.publicOnly }), whole);
  } catch { service = null; }
  if (!plan.rewrites.length && !policyRewrites.length) return null;
  if (!apply) return { plan, policyRewrites, applied: false, publicTouched: false, privateTouched: false };
  let privateTouched = false, publicTouched = false;
  const touchedHomes = new Set<MemoryHome>();
  const heal = <K extends "decisions" | "constraints" | "bugs" | "findings">(kind: K, fix: (r: EntityFor[K]) => EntityFor[K]): void => {
    for (const r of from(kind)) {
      const healed = fix(r);
      if (healed === r) continue;
      const home: MemoryHome = !options.publicOnly && store.getPrivateRec(kind, r.id) ? "private" : "public";
      if (options.publicOnly) store.json.put(kind, healed); else store.putWhereItLives(kind, healed);
      touchedHomes.add(home);
      if (home === "private") privateTouched = true; else publicTouched = true;
    }
  };
  heal("decisions", (d) => repairDecision(d, plan));
  heal("constraints", (c) => repairConstraint(c, plan));
  heal("bugs", (b) => repairAffected("bugs", b, plan));
  heal("findings", (f) => repairAffected("findings", f, plan));
  if (service && policyRewrites.length) {
    const at = new Date().toISOString();
    for (const p of service.list({ publicOnly: !!options.publicOnly })) {
      const healed = repairPolicySpec(p, policyRewrites, at);
      if (healed === p) continue;
      const home = service.repository.homeOfPolicy(p.id);
      if (!home) throw new Error(`policy ${p.id} has no exact storage home during repair`);
      service.repository.putPolicy(healed);
      touchedHomes.add(home);
      if (home === "public") publicTouched = true; else privateTouched = true;
    }
  }
  store.reindex();
  if (store.autoCommit && options.commitMode !== "deferred") {
    const total = plan.rewrites.length + policyRewrites.length;
    const message = `hunch: repair ${total} binding(s) after rename (${moves.after?.slice(0, 7) ?? "staged"})`;
    pumpMemoryHomes(store, root, touchedHomes, message);
  }
  return { plan, policyRewrites, applied: true, publicTouched, privateTouched };
}

/** Correct what records name after moves already in the history (extractors/moves.ts). */
export function catchUpMoves(store: HunchStore, root: string): { count: number; homes: Set<MemoryHome> } {
  const homes = new Set<MemoryHome>();
  const count = followMoves(store, root, (commit, only, mayGrow) => {
    const r = runRepair(store, root, commitMoves(commit, root), true, { commitMode: "deferred", only, mayGrow });
    if (r?.publicTouched) homes.add("public");
    if (r?.privateTouched) homes.add("private");
    return r?.applied ? r.plan.rewrites.length + r.policyRewrites.length : 0;
  });
  return { count, homes };
}

export function rel(root: string, p: string): string {
  return p.startsWith(root) ? p.slice(root.length + 1) : p;
}

export const NO_OVERLAY_POLICY_LINE = "memory policy: ⛔ requires an overlay but none is configured — captures are REFUSED (nothing is written public). Fix: hunch private <dir> | hunch shared --repo <url> | HUNCH_PRIVATE_DIR";

export function unreadablePolicyLine(problem: string): string {
  return `memory policy: ⛔ ${problem} — captures are REFUSED (their home is unknown; nothing is written public). Fix the file, then re-run hunch doctor`;
}

export function unknownPublicKindsWarning(names: string[]): string {
  return `memory policy: ⚠ unknown kind(s) in public_kinds: ${names.join(", ")} — ignored, so those names stay overlay-homed (policies are always public). Known kinds: ${ENTITY_KINDS.join(", ")}`;
}

/** Same location whatever the separators or a trailing slash; the same real directory
 *  (through symlinks, and in its canonical case on Windows) also counts. */
export function samePathLoose(a: string, b: string): boolean {
  const norm = (p: string): string => resolve(p).replace(/[\\/]+$/, "");
  if (norm(a) === norm(b)) return true;
  return norm(realpathNorm(a)) === norm(realpathNorm(b));
}

/** Run the Windows ~/.claude.json drive-letter case-split heal and print what it
 *  did. Silent + no-op off Windows. A parse refusal is surfaced as a warning, never
 *  thrown out of doctor/init (those commands must still complete). `say` lets `init`
 *  route the lines into its buffered output (shown with --details; warnings always). */
export function reportClaudeConfigHeal(say: (text: string) => void = (text) => console.log(text)): void {
  let res;
  try {
    res = healClaudeConfigCaseSplit();
  } catch (e) {
    say(`  ⚠ Claude config: ${(e as Error).message}`);
    return;
  }
  if (!res.applicable) return; // non-Windows: the case-split bug can't occur
  if (!res.changed) {
    say(dim(`Claude config: no drive-letter project split (${res.file})`));
    return;
  }
  for (const g of res.groups) {
    say(`✓ healed Claude Code project case-split: mirrored [${g.servers.join(", ")}] across ${g.casings.join("  ·  ")}`);
  }
  say(dim(`  ↳ backup: ${res.backup}`));
}
/** Lifecycle state an automated rewrite of an existing rule must not reset (draft/challenged/retired, who recorded it). */
export function keepLifecycle(prev: Constraint | undefined): Partial<Constraint> {
  if (!prev) return {};
  const keep: Partial<Constraint> = { status: prev.status, valid_to: prev.valid_to };
  if (prev.challenge !== undefined) keep.challenge = prev.challenge;
  if (prev.retired_from !== undefined) keep.retired_from = prev.retired_from;
  if (prev.replaces !== undefined) keep.replaces = prev.replaces;
  if (prev.source_session !== undefined) keep.source_session = prev.source_session;
  if (prev.source_run !== undefined) keep.source_run = prev.source_run;
  return keep;
}
/** Whether all of these are records only this person has, which need no approver of the project. */
export function allPrivate(ids: readonly string[]): boolean {
  const store = new HunchStore(hunchPaths(findRoot()));
  const privatePolicy = (id: string): boolean => !store.unified && !!store.privateDir && existsSync(join(store.privateDir, "policies", `${id}.json`));
  try { return ids.length > 0 && ids.every((id) => isPrivateRecord(store, id) || privatePolicy(id)); } finally { store.close(); }
}
/** Whether this person signs what they save now; if not, a sentence that says who does. */
export function signsOwn(store: HunchStore, kind: "constraints" | "decisions", isPrivate: boolean | undefined): string | null {
  const here = signerHere(findRoot());
  return here.may || store.keepsPersonal(kind, isPrivate) || (!store.unified && store.captureHome(!!isPrivate, kind) === "private") ? null : here.why;
}
/** Whether a record saved now is signed: by a person, and where the project says who signs, by one
 *  of those. Otherwise it is kept as a draft. */
export async function signsNew(store: HunchStore, kind: "constraints" | "decisions", isPrivate: boolean | undefined, action: string, id: string): Promise<boolean> {
  const others = signsOwn(store, kind, isPrivate);
  if (others) { console.error(`· ${others}: this is kept as a draft and waits for them`); return false; }
  const person = (await requirePerson(action, id)).ok;
  if (person) signAs(signerName(findRoot()));
  return person;
}
/** The same where nobody is asked: only a person's token counts. */
export function tokenSigns(store: HunchStore, isPrivate: boolean | undefined): boolean {
  if (!personTokenVerified() || signsOwn(store, "constraints", isPrivate)) return false;
  signAs(signerName(findRoot()));
  return true;
}
/** Gate a person-only action inside the CLI; call BEFORE any store mutation. False means refused (exit 4). */
export async function gatePerson(action: string, ruleId: string, touches: readonly string[] = [ruleId]): Promise<boolean> {
  const here = signerHere(findRoot());
  if (!here.may && !allPrivate(touches)) {
    console.error(`error: ${here.why}; nothing was changed, and it waits for them`);
    process.exitCode = EXIT_PERSON_REQUIRED;
    return false;
  }
  const r = await requirePerson(action, ruleId);
  if (here.may && r.ok) signAs(here.email);
  if (r.ok) return true;
  console.error(`error: ${r.message}`);
  process.exitCode = EXIT_PERSON_REQUIRED;
  return false;
}

export function fail(msg: string): void {
  console.error(`error: ${plainWords(msg)}`);
  process.exitCode = 1;
}
