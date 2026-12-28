// Changing records and rules by hand, and what a project has switched on: edit, rule, new, switches, status.
import type { Command } from "commander";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { leftOutNote, recordWithoutSecrets } from "../core/redaction.js";
import { basename, resolve } from "node:path";
import { hunchPaths, hunchPathsForDir, findRoot } from "../core/paths.js";
import { sameRule } from "../core/correction.js";
import { runDailyCheck } from "../core/leftovers.js";
import { docEchoNote } from "../integrations/docEcho.js";
import { HunchStore } from "../store/hunchStore.js";
import { readSynthesisPreference, resolveSynthesisProvider, SYNTH_PREFERENCES, writeSynthesisPreference, normalizeProviderName, type SynthPreference } from "../synthesis/provider.js";
import { endpointLeftOut } from "../synthesis/openaiCompatEndpoint.js";
import { foreignRepoEnv, isGitRepo, lastChangeDate } from "../extractors/git.js";
import { rulesWithoutFiles } from "../extractors/moves.js";
import { withHumanSignature } from "../core/countersign.js";
import { machineMade } from "../core/statedReason.js";
import { adoptedNote, backToDraft, knownAdopted, changedInHistory, mayGoBackToDraft, replacers } from "../core/adoptedDrafts.js";
import { effectiveForbids } from "../core/constraintmatch.js";
import { personTokenVerified } from "../core/personGate.js";
import { replacedRules, appendRuleLog, challengeRule, clearChallenge, currentRunContext, replaceRule, ruleDetail, ruleView } from "../core/lifecycle.js";
import { hunchDirHasChanges } from "../extractors/git.js";
import { missingScopeNote } from "../core/ruleInput.js";
import { partitionReview, isReviewDraft, READY_MIN_GROUNDED } from "../core/reviewqueue.js";
import { preCommitFoldMissing } from "../integrations/hooks.js";
import { workLine } from "./workCommand.js";
import { notTheirs, pendingSignoffs, signerName } from "../integrations/signoffSession.js";
import { signAs } from "../core/approvers.js";
import { flushMemoryHome, type MemoryHome } from "../integrations/sync.js";
import { refreshExistingGrounding } from "../integrations/providers.js";
import { HOOK_SWITCH_ENV, HOOK_SWITCH_NAMES, hookSwitch, ignoredHookSwitchValues, hookConfigProblems, parseHookSwitch, type HookSwitchName } from "../core/hookSwitches.js";
import { readConfig, readAutoCommitPolicy, readSharedConfig, firmnessHere, writeFirmnessHere, writeConfig, writeHookSwitchConfig, FIRMNESS_LEVELS, isFirmness } from "../core/config.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { readEvents } from "../core/events.js";
import { computeStats, formatStats } from "../core/stats.js";
import { servedSummary } from "../core/served.js";
import { reportActivity } from "../core/taskReport.js";
import { pipelineEnabled } from "../core/pipeline.js";
import { mayReplace, takesRejected } from "../core/dupdetect.js";
import { kindOfId, editRecord, linkRecord, removeRecord, restoreRecord, type EditResult, type MemoryKind, type MemoryRecord } from "../core/memoryEdit.js";
import { NEW_KINDS, isNewKind, newRecord } from "../core/memoryNew.js";
import { confirmCommand, resign } from "../core/countersign.js";
import { dropChat } from "../core/chatNotes.js";
import { SEEN_BY_ALL } from "../store/privateGate.js";
import { knownRepoDeps } from "../synthesis/tripwires.js";
import { watchLines } from "../core/tripwires.js";
import { constraintId } from "../core/ids.js";
import type { Constraint, Decision } from "../core/types.js";
import { dim } from "./invocation.js";
import { runHookCommand } from "./hookCommand.js";
import { teamRefresh } from "./teamStore.js";
import {
  staleBatched, storeFor, publicFlushCommitsGrounding, pumpMemoryHome, pumpMemoryHomes, brokenRecords,
  unpushedLine, heldByAll, decisionMemoryHome, putDecisionInHome, signsNew, gatePerson, fail,
} from "./commandShared.js";

/** The subjects of Hunch's own commits in the repository `dir` is in. An error is not "none". */
const ownSubjects = (dir: string): string => isGitRepo(dir)
  ? execFileSync("git", ["log", "--all", "--format=%s", "--grep=^hunch: "], { cwd: dir, env: foreignRepoEnv(process.env), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024, windowsHide: true }) : "";

/** The record with the person's `--reason` on it, and for a draft always that it was changed on purpose. The commit body carries it too, but a repository
 *  whose memory rides the person's own commits, or that never commits it, has no such body. */
const withNote = <T extends { provenance: { evidence: string[] } }>(record: T, did: string, reason: string | undefined): T =>
  reason?.trim() || did !== "removed" && "decision" in record && machineMade(record as unknown as Decision) ? { ...record, provenance: { ...record.provenance, evidence: [...record.provenance.evidence, `${did} ${new Date().toISOString()}: ${(reason ?? "").replace(/\s+/g, " ").trim()}`.replace(/: $/, "")] } } : record;

const notCommitted = (home: MemoryHome): string => `saved, but not committed: git was busy, or other staged work or a stray file blocked the auto-commit. Check git status${home === "private" ? " in the memory overlay repo" : ""}, then commit it yourself. A later memory change tries again.`;

/** A flush's null also means auto-commit is off or there was nothing to commit: only changes left behind mean it failed. */
function commitFailed(store: HunchStore, root: string, home: MemoryHome, flush: ReturnType<typeof flushMemoryHome>): boolean {
  if (flush !== null) return false;
  if (home === "private") return store.privateAutoCommit && !!store.privateDir && hunchDirHasChanges(store.privateDir);
  return store.autoCommit && hunchDirHasChanges(hunchPaths(root).hunch);
}

/** Shared wiring for the four single-record verbs: resolve the id's kind, run the pure
 *  transform (src/core/memoryEdit.ts), write into the home the record already lives in,
 *  reindex, refresh grounding, and auto-commit as ONE move. The subject is fixed
 *  (`hunch: <verb> <id>`, no user text; `hunch log` files it under "edit"); `--reason`
 *  rides the body only. `--json` prints exactly one object so a tool can undo by issuing
 *  the inverse command from `before`/`after`. */
async function runMemoryMove(
  verb: "edit" | "link" | "remove" | "restore",
  id: string,
  opts: { json?: boolean; reason?: string; english?: string },
  transform: (kind: MemoryKind, rec: MemoryRecord, store: HunchStore, now: string, home: MemoryHome) => EditResult,
): Promise<void> {
  const target = kindOfId(id);
  if (!target) return fail(`"${id}" is not a memory id — expected a dec_, con_, bug_ or fnd_ prefix`);
  const { store, root } = storeFor();
  try {
    const existing = store.getRec(target.collection, id) as MemoryRecord | undefined;
    if (!existing) return fail(`${target.kind} "${id}" not found`);
    if (heldByAll(store, target.collection, id)) return fail(SEEN_BY_ALL);
    // Rules (constraints) are person-only: decided by the resolved record, not the id's spelling. Gate before any write.
    // A verified person's edit is their own wording, so their signature stays on it.
    const byPerson = target.collection === "constraints" ? true : verb === "edit" && personTokenVerified() && !notTheirs(store, [id]);
    // A missing English line only helps to find the rule, so an assistant may add it.
    const findable = opts.english !== undefined && !(existing as Constraint).english;
    if (target.collection === "constraints" && !findable && !await gatePerson(verb === "edit" ? "edit a rule (a signature on it stays, now on your new text)" : `${verb} a rule`, id)) return;
    const home: MemoryHome = (target.collection === "decisions" ? decisionMemoryHome(store, id) : store.getPrivateRec(target.collection, id) ? "private" : "public");
    const result = transform(target.kind, existing, store, new Date().toISOString(), home);
    if (!result.ok) return fail(result.reason);
    if (!result.changed) {
      if (opts.json) console.log(JSON.stringify({ changed: false, id, kind: target.kind, home, before: existing, after: existing, flush: null }));
      else console.log(`${id} unchanged — nothing to write.`);
      return;
    }
    // Accepting what a capture drafted is a person's to do, by whatever command.
    if (verb === "restore" && target.collection === "decisions" && (result.record as Decision).status === "accepted" && machineMade(result.record as Decision)) {
      if (!await gatePerson("bring a draft back as accepted, with your signature on it (--status proposed brings it back as a draft)", id)) return;
      result.record = { ...result.record, provenance: { ...result.record.provenance, source: withHumanSignature(result.record.provenance.source), confidence: 0.95 } };
    }
    const wasSigned = isHumanConfirmed(existing.provenance.source);
    if (byPerson && target.collection !== "constraints") signAs(signerName(root));
    if (verb === "edit" && byPerson && wasSigned && !isHumanConfirmed(result.record.provenance.source)) {
      result.record = resign(target.kind, existing, result.record);
    }
    const after = store.putWhereItLives(target.collection, withNote(result.record, { edit: "edited", link: "relinked", remove: "removed", restore: "restored" }[verb], opts.reason) as never) as MemoryRecord;
    // What a removed rule was going to replace stands as before.
    if (verb === "remove" && target.collection === "constraints") for (const old of replacedRules(store, id)) store.putWhereItLives("constraints", { ...old, challenge: null });
    store.reindex();
    // A public flush that won't commit the tracked grounding docs must still refresh them on disk,
    // or a retired rule keeps showing as enforced.
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    const flush = pumpMemoryHome(store, root, home, `hunch: ${verb} ${id}${opts.reason ? `\n\n${opts.reason}` : ""}`);
    const uncommitted = commitFailed(store, root, home, flush);
    if (opts.json) {
      console.log(JSON.stringify({ changed: true, id, kind: target.kind, home, before: existing, after, flush, uncommitted }));
      return;
    }
    console.log(`✓ ${id} ${verb === "edit" ? "edited" : verb === "link" ? "relinked" : verb === "remove" ? "removed (retired, not deleted)" : "restored"}.`);
    if (wasSigned && !isHumanConfirmed(after.provenance.source)) console.log(`  ⚠ The person's signature came off, because the words changed. To sign the new text: hunch review --confirm ${id}${home === "private" ? " --private" : ""}`);
    if (target.collection === "constraints") publicCopyNote(store, id);
    if (verb === "remove" && target.collection === "decisions") {
      const gone = after as Decision, note = docEchoNote(root, gone, gone.superseded_by ? store.getRec("decisions", gone.superseded_by) ?? null : null).trim();
      if (note) console.log(note);
    }
    if (uncommitted) console.log(`  ⚠ ${notCommitted(home)}`);
  } finally {
    store.close();
  }
}

const collectOption = (value: string, previous: string[]): string[] => [...previous, value];

/** Run one rule-lifecycle mutation, then reindex and flush it like other memory moves. */
/** A rule can also have a public copy, which CI reads. Terminal commands write the private one,
 *  so say when the two now differ. */
function publicCopyNote(store: HunchStore, id: string): void {
  if (!store.getPrivateRec("constraints", id) || !store.json.get("constraints", id)) return;
  console.log(`  ⚠ Only the private copy of ${id} changed. Its public copy, the one CI reads, is as it was.`);
}

function runRuleMove(verb: string, id: string, reason: string, mutate: (store: HunchStore) => unknown, logKind?: "challenge" | "challenge_clear"): void {
  const { store, root } = storeFor();
  try {
    const result = mutate(store);
    if (logKind) {
      const ctx = currentRunContext();
      appendRuleLog(root, { kind: logKind, at: new Date().toISOString(), rule_id: id, reason, session_id: ctx.session_id, run_id: ctx.run_id });
    }
    store.reindex();
    const home: MemoryHome = store.getPrivateRec("constraints", id) ? "private" : "public";
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    pumpMemoryHome(store, root, home, `hunch: ${verb} ${id}

${reason}`);
    console.log(`✓ ${verb} ${id}`);
    publicCopyNote(store, id);
    void result;
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  } finally {
    store.close();
  }
}

// ---- hook (multi-agent lifecycle hook handler) ----------------------------
function parseStatsSince(value: string): { ms: number; label: string } {
  const match = /^(\d+)\s*([mhdw])$/.exec(value.trim());
  if (!match) throw new Error(`--since takes a number and a unit, like 7d, 24h or 2w (got "${value}")`);
  const units = { m: 6e4, h: 36e5, d: 864e5, w: 7 * 864e5 } as const;
  const unit = match[2] as keyof typeof units;
  return { ms: Number(match[1]) * units[unit], label: `${match[1]}${unit}` };
}

/** `hunch adopt-drafts --undo`: accepted decisions that only a capture wrote wait for a person again. */
async function undoAdoption(store: HunchStore, root: string, opts: { dryRun?: boolean; private?: boolean; only?: string[]; keep?: string[] }): Promise<void> {
  const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
  let subjects: string;
  try { subjects = [hunchPaths(root).root, opts.private ? store.privateDir : ""].filter(Boolean).map((dir) => ownSubjects(dir!)).join("\n"); }
  catch { return fail("git could not say which decisions somebody changed by hand, so nothing was changed. Run it again."); }
  const byHand = changedInHistory(subjects);
  const mayGo = (d: Decision): boolean => mayGoBackToDraft(d, replaces, byHand);
  const replaces = replacers(all), byId = new Map(all.map((d) => [d.id, d]));
  const unknown = [...opts.only ?? [], ...opts.keep ?? []].filter((id) => !byId.has(id));
  if (unknown.length) return fail(`no such decision here: ${unknown.join(", ")}. Nothing was changed.`);
  const refused = (opts.only ?? []).filter((id) => byId.get(id)!.status !== "proposed" && !mayGo(byId.get(id)!));
  if (refused.length) return fail(`${refused.join(", ")}: a person confirmed it, somebody recorded or changed it on purpose, or it is no longer in force. Nothing was changed.`);
  const back = all.filter((d) => mayGo(d) && !heldByAll(store, "decisions", d.id) && !opts.keep?.includes(d.id) && (!opts.only || opts.only.includes(d.id)));
  if (!back.length) { console.log("✓ Nothing to take back: no accepted decision here was written by a capture alone."); return; }
  const known = back.filter(knownAdopted), other = back.filter((d) => !knownAdopted(d));
  console.log(`${opts.dryRun ? "Would make" : "This makes"} ${back.length} accepted decision(s) drafts again. A person confirmed none of them:`);
  const list = (title: string, ds: Decision[]): void => { if (ds.length) { console.log(`\n${title}`); for (const d of ds) console.log(`  ${d.id}  ${d.title}`); } };
  list("Accepted by `hunch adopt-drafts`:", known);
  list("Accepted before Hunch 2.5 noted how, by `hunch adopt-drafts` or when they were captured. Hunch can't tell which:", other);
  console.log("\nTo leave some accepted: --keep <ids...>. A decision you confirmed or recorded yourself is never in this list.");
  if (other.length) console.log("One you changed by hand before 2.5 is left out only where Hunch made a commit for that change, so look through the list.");
  if (opts.dryRun) { console.log(dim("Dry run — nothing changed.")); return; }
  if (!await gatePerson(`make these ${back.length} accepted decision(s) drafts again`, `undo-${back.length}`, back.map((d) => d.id))) return;
  const now = new Date().toISOString(), homes = new Set<MemoryHome>();
  let changed = 0;
  for (const shown of back) {
    // The question may have stood there for a while: only what the person saw goes back.
    const d = opts.private ? store.getRec("decisions", shown.id) : store.json.get("decisions", shown.id);
    if (!d || JSON.stringify(d) !== JSON.stringify(shown)) { console.log(`  ⚠ ${shown.id} changed in the meantime and was left alone.`); continue; }
    const home: MemoryHome = opts.private ? decisionMemoryHome(store, d.id) : "public";
    homes.add(home);
    putDecisionInHome(store, backToDraft(d, now), home);
    changed++;
  }
  store.reindex();
  pumpMemoryHomes(store, root, homes, "hunch: take back adopted drafts");
  console.log(`✓ ${changed} decision(s) wait for you as drafts again. One by one: hunch review --accept <id>, or --reject <id>.`);
}

export function registerRuleCommands(program: Command): void {
  program
    .command("edit")
    .description("Change the text of a record.")
    .argument("<id>", "record id (dec_*, con_*, bug_*, fnd_*)")
    .option("--title <text>", "new title (decision, bug, finding)")
    .option("--text <text>", "new decision / statement / symptom / observation")
    .option("--context <text>", "new context (decisions only)")
    .option("--rationale <text>", "new rationale (constraints only)")
    .option("--english <line>", "for a decision or rule in another language: one line in English, so that work in English finds it")
    .option("--keep-current", "two people changed it at once: keep the text as it is and drop the other")
    .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
    .action(async (id: string, opts: { title?: string; text?: string; context?: string; rationale?: string; english?: string; keepCurrent?: boolean; json?: boolean }) => {
      return runMemoryMove("edit", id, opts, (kind, rec, _store, now) => editRecord(kind, rec, opts, now));
    });

  program
    .command("link")
    .description("Connect a record to files, parts of the code or a topic.")
    .argument("<id>", "record id (dec_*, con_*, bug_*, fnd_*)")
    .option("--feature <topic>", "set the decision's topic (one live decision per topic)")
    .option("--clear-feature", "unset the decision's topic")
    .option("--add-file <path>", "link a file (repeatable)", collectOption, [] as string[])
    .option("--remove-file <path>", "unlink a file (repeatable)", collectOption, [] as string[])
    .option("--add-component <cmp_id>", "link a component (decisions only; repeatable)", collectOption, [] as string[])
    .option("--remove-component <cmp_id>", "unlink a component (decisions only; repeatable)", collectOption, [] as string[])
    .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
    .action(async (id: string, opts: { feature?: string; clearFeature?: boolean; addFile: string[]; removeFile: string[]; addComponent: string[]; removeComponent: string[]; json?: boolean }) => {
      return runMemoryMove("link", id, opts, (kind, rec, store, now, home) => linkRecord(kind, rec, {
        feature: opts.feature,
        clearFeature: opts.clearFeature,
        addFiles: opts.addFile,
        removeFiles: opts.removeFile,
        addComponents: opts.addComponent,
        removeComponents: opts.removeComponent,
        knownComponents: new Set(store.recs("components").map((c) => c.id)),
        decisions: store.recs("decisions"),
        home,
      }, now));
    });

  program
    .command("remove")
    .description("Retire a record. It stays in the history.")
    .argument("<id>", "record id (dec_*, con_*, fnd_*)")
    .option("--reason <text>", "why — kept on the record and in the commit's text")
    .option("--superseded-by <dec_id>", "decisions only: record the live decision that already says it replaces this one")
    .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
    .action(async (id: string, opts: { reason?: string; supersededBy?: string; json?: boolean }) => {
      return runMemoryMove("remove", id, opts, (kind, rec, store, now, home) => removeRecord(kind, rec, now, {
        supersededBy: opts.supersededBy,
        successor: opts.supersededBy === undefined ? undefined : store.decisionInStore(opts.supersededBy, home === "private"),
      }));
    });

  program
    .command("rules")
    .description("List the rules and the state each one is in.")
    .option("--status <state>", "only rules in this state: draft|active|challenged|retired")
    .option("--json", "print a JSON array of rule views")
    .action((opts: { status?: string; json?: boolean }) => {
      if (opts.status && !["draft", "active", "challenged", "retired"].includes(opts.status)) return fail("--status must be one of: draft, active, challenged, retired");
      const { store } = storeFor();
      try {
        const views = store.allRecs("constraints").map((c) => ruleView(store, c)).filter((v) => !opts.status || v.status === opts.status);
        if (opts.json) { console.log(JSON.stringify(views)); return; }
        if (!views.length) { console.log("no rules"); return; }
        for (const v of views) console.log(`${v.id}  ${v.status.padEnd(10)} ${v.severity.padEnd(9)} ${v.scope.join(",")}  ${v.statement}`);
      } finally { store.close(); }
    });

  const ruleCmd = program.command("rule").description("Look at one rule.");
  ruleCmd
    .command("show")
    .description("Show a rule with the decision behind it.")
    .argument("<id>", "constraint id (con_*)")
    .option("--json", "print the rule detail as JSON")
    .action((id: string, opts: { json?: boolean }) => {
      const { store } = storeFor();
      try {
        const d = ruleDetail(store, id);
        if (opts.json) { console.log(JSON.stringify(d)); return; }
        console.log(`${d.id}  ${d.status}  ${d.severity}
${d.statement}
scope: ${d.scope.join(", ")}`);
        if (d.challenge) console.log(`challenged: ${d.challenge.reason}`);
        if (d.why_detail) console.log(`why: ${d.why_detail.id} ${d.why_detail.title}`);
      } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
      finally { store.close(); }
    });

  program
    .command("challenge")
    .description("Dispute a rule. It stays in force until a person decides.")
    .argument("<id>", "constraint id (con_*), or `clear` followed by the id")
    .argument("[clearId]", "the constraint id when the first argument is `clear`")
    .option("--reason <text>", "why the rule looks wrong (or, with clear, why it stands)")
    .action(async (first: string, second: string | undefined, opts: { reason?: string }) => {
      if (!opts.reason?.trim()) return fail("--reason <text> is required");
      const reason = opts.reason;
      if (first === "clear") {
        if (!second) return fail("usage: hunch challenge clear <id> --reason <text>");
        if (!await gatePerson("clear a challenge", second)) return;
        runRuleMove("challenge clear", second, reason, (store) => clearChallenge(store, second, { reason }), "challenge_clear");
        return;
      }
      const ctx = currentRunContext();
      runRuleMove("challenge", first, reason, (store) => challengeRule(store, first, { reason, by_session: ctx.session_id, by_run: ctx.run_id }), "challenge");
    });

  program
    .command("replace")
    .description("Retire a rule in favour of another one.")
    .argument("<old>", "constraint id being replaced")
    .requiredOption("--with <new>", "constraint id that replaces it")
    .requiredOption("--reason <text>", "why")
    .action(async (oldId: string, opts: { with: string; reason: string }) => {
      if (!await gatePerson("replace a rule", oldId)) return;
      runRuleMove("replace", oldId, opts.reason, (store) => replaceRule(store, oldId, opts.with, { reason: opts.reason }));
    });

  program
    .command("restore")
    .description("Bring a retired record back.")
    .argument("<id>", "record id (dec_*, con_*, fnd_*)")
    .option("--status <status>", "decision: proposed|accepted (default: the status before remove); finding: open|accepted-risk|scheduled (default open)")
    .option("--clear-superseded-by", "decisions only: also forget who replaced it, undoing `remove --superseded-by`")
    .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
    .action(async (id: string, opts: { status?: string; clearSupersededBy?: boolean; json?: boolean }) => {
      return runMemoryMove("restore", id, opts, (kind, rec, store, now) => restoreRecord(kind, rec, { status: opts.status, decisions: store.recs("decisions"), clearSupersededBy: opts.clearSupersededBy }, now));
    });

  program
    .command("new")
    .description("Add a decision, a rule or a finding by hand.")
    .argument("<kind>", `what to add: ${NEW_KINDS.join(" | ")}`)
    .option("--title <text>", "title (decision, finding)")
    .option("--text <text>", "the decision / statement / observation")
    .option("--context <text>", "why it came up (decisions only)")
    .option("--rationale <text>", "why it must hold (constraints only)")
    .option("--rejected <text>", "an alternative the decision rejected (repeatable)", collectOption, [] as string[])
    .option("--evidence <text>", "what showed it: a command and its output (findings only; repeatable)", collectOption, [] as string[])
    .option("--feature <topic>", "the decision's topic (one live decision per topic)")
    .option("--supersedes <dec_id>", "the decision this one replaces; it takes over that one's topic")
    .option("--file <path>", "a file or glob it concerns; a constraint without one applies repo-wide (repeatable)", collectOption, [] as string[])
    .option("--component <cmp_id>", "a component it concerns (decisions only; repeatable)", collectOption, [] as string[])
    .option("--severity <s>", "constraint: advisory | warning (blocking is granted on confirm); finding: low | medium | high | critical")
    .option("--status <status>", "decision: accepted (default) | proposed")
    .option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object")
    .action(async (kind: string, opts: { title?: string; text?: string; context?: string; rationale?: string; rejected: string[]; evidence: string[]; feature?: string; supersedes?: string; file: string[]; component: string[]; severity?: string; status?: string; json?: boolean }) => {
      if (!isNewKind(kind)) return fail(`"${kind}" can't be added — choose ${NEW_KINDS.join(", ")}`);
      if (opts.text === undefined) return fail("--text is required");
      const leftOut = new Set<string>();
      const text = recordWithoutSecrets(opts.text, leftOut);
      opts = recordWithoutSecrets(opts, leftOut);
      if (leftOut.size) console.error(leftOutNote(leftOut));
      const collection = `${kind}s` as "decisions" | "constraints" | "findings";
      // A rule enforces only once a person added it; otherwise it lands as an unapproved draft.
      const { store, root } = storeFor();
      try {
        const home = store.captureHome(false, collection);
        const byPerson = kind === "constraint" ? await signsNew(store, "constraints", false, "add a rule", constraintId(text)) : false;
        const said = kind === "constraint" ? sameRule(store.allRecs("constraints"), text) : undefined;
        if (said) return fail(`${said.id} already exists ("${said.statement}") — edit it instead of adding it again`);
        if (opts.supersedes && heldByAll(store, "decisions", opts.supersedes)) return fail(SEEN_BY_ALL);
        if (opts.supersedes && store.getRec("decisions", opts.supersedes) && !store.decisionInStore(opts.supersedes, home === "private")) {
          return fail(`"${opts.supersedes}" is not in the ${home} memory this decision goes to, so it can't be replaced from here`);
        }
        const result = newRecord(kind, {
          title: opts.title, text, context: opts.context, rationale: opts.rationale, rejected: opts.rejected,
          evidence: opts.evidence, feature: opts.feature, supersedes: opts.supersedes, files: opts.file, components: opts.component, severity: opts.severity, status: opts.status,
        }, {
          now: new Date().toISOString(), root, knownDeps: kind === "constraint" ? knownRepoDeps(root) : undefined,
          knownComponents: new Set(store.recs("components").map((c) => c.id)), decisions: store.recs("decisions"), home, byPerson,
          existing: (_k, id) => (store.getRec(collection, id) ?? store.json.get(collection, id) ?? store.getPrivateRec(collection, id)) as { title?: string; statement?: string; status?: string; triage?: string } | undefined,
          unreadable: (_k, id) => store.json.hasRecordFile(collection, id) || store.hasPrivateRecordFile(collection, id),
        });
        if (!result.ok) return fail(result.reason);
        store.json.ensureDirs();
        const after = store.createCapture(collection, result.record as never) as MemoryRecord | null;
        if (!after) return fail(`${result.record.id} was just added by another run — edit it instead of adding it again`);
        const closed = !opts.supersedes ? null : home === "private" ? store.supersedePrivate(opts.supersedes, after as Decision) : store.supersede(opts.supersedes, after as Decision);
        store.reindex();
        // Same grounding gap as runMemoryMove: a public flush that won't commit the docs must still refresh them.
        if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        const flush = pumpMemoryHome(store, root, home, `hunch: capture ${after.id}`);
        const uncommitted = commitFailed(store, root, home, flush);
        if (opts.json) {
          console.log(JSON.stringify({ changed: true, id: after.id, kind, home, before: null, after, flush, uncommitted }));
          return;
        }
        if (kind === "constraint" && !byPerson) console.log(`✓ added constraint ${after.id}, recorded as a DRAFT: it warns, and is enforced once a person signs it: ${confirmCommand(after.id, { private: home === "private" })}`);
        else if (kind === "finding") console.log(`✓ added finding ${after.id}`); // an observation: nobody signs it
        else console.log(`✓ added ${kind} ${after.id} (unconfirmed). To sign it as yours: ${confirmCommand(after.id, { private: home === "private" })}`);
        const nowhere = kind === "constraint" ? missingScopeNote(root, (after as Constraint).scope) : null;
        if (nowhere) console.log(`  ⚠ ${nowhere}`);
        const gone = kind === "constraint" ? [] : opts.file.filter((f) => !/[*?[{]/.test(f) && !existsSync(resolve(root, f)));
        if (gone.length) console.log(`  ⚠ there is no ${gone.join(" or ")} here yet; if that is a typing error: hunch edit ${after.id} --remove-file ${gone[0]}`);
        if (closed) console.log(`✓ ${closed.id} superseded by ${after.id}.${docEchoNote(root, closed, after as Decision)}`);
        if (kind === "decision") for (const l of watchLines(after as Decision)) console.log(`  watching for ${l}`);
        if (kind === "decision") {
          const others = store.recsInHome("decisions", home), taken = takesRejected(after as Decision, others);
          const older = taken.length ? taken.map((x) => x.of) : mayReplace(after as Decision, others);
          for (const { of, option } of taken) console.log(`  ⚠ ${of.id} "${of.title}" turned this down: ${option}`);
          if (older.length) console.log(`  Does it replace ${older.map((d) => `${d.id} "${d.title}"`).join(" or ")}? Then: hunch supersede ${older[0]!.id} --by ${after.id}. If both stand, do nothing.`);
        }
        if (uncommitted) console.log(`  ⚠ ${notCommitted(home)}`);
        const waiting = home === "private" && flush === "committed" ? unpushedLine(store) : "";
        if (waiting) console.log(`  ⚠ ${waiting}`);
      } finally {
        store.close();
      }
    });

  // ---- firmness (agent-hook enforcement level) ------------------------------
  program
    .command("firmness")
    .description("Show or set how firmly Hunch acts before an edit.")
    .argument("[level]", "off | advisory | firm | strict (omit to print the current level)")
    .option("--here", "only for this copy of the project on this machine; nothing the team shares changes")
    .option("--json", "print the current level + choices as JSON (for the VS Code switch)")
    .action((level: string | undefined, opts: { json?: boolean; here?: boolean }) => {
      const paths = hunchPaths(findRoot());
      if (!level) {
        if (opts.json) { console.log(JSON.stringify({ firmness: readConfig(paths).firmness, levels: FIRMNESS_LEVELS })); return; }
        console.log(`firmness: ${readConfig(paths).firmness}${firmnessHere(paths) ? ` (this copy only; the project's is ${readSharedConfig(paths).firmness})` : ""}`);
        console.log(`levels:   ${FIRMNESS_LEVELS.join(" | ")}  (set with: hunch firmness <level>)`);
        return;
      }
      if (!isFirmness(level)) {
        return fail(`firmness must be one of: ${FIRMNESS_LEVELS.join(", ")}`);
      }
      const now = "(takes effect on the next agent edit — no restart needed)";
      try {
        if (opts.here) {
          // Back at the project's own level there is nothing left to keep apart.
          writeFirmnessHere(paths, level === readSharedConfig(paths).firmness ? null : level);
          console.log(`✓ firmness set to ${level} in this copy of the project only ${now}.`);
          return;
        }
        writeConfig(paths, { firmness: level }, "person");
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      console.log(`✓ firmness set to ${level} ${now}.`);
      console.log(`  It holds for everybody once you commit .hunch/config.json; Hunch won't. For this copy only: hunch firmness ${level} --here`);
      const here = firmnessHere(paths);
      if (here && here !== level) console.log(`  ⚠ this copy stays at ${here}, set with --here. To follow the project: hunch firmness ${level} --here`);
    });

  // ---- switches (hook-overhead switches) ------------------------------------
  program
    .command("switches")
    .description("Show or set the small switches for what Hunch does in a conversation.")
    .argument("[name]", HOOK_SWITCH_NAMES.join(" | "))
    .argument("[value]", "on | off | default (lean_grounding also: preserve)")
    .option("--json", "print every switch with its value and source as JSON")
    .action((name: string | undefined, value: string | undefined, opts: { json?: boolean }) => {
      const root = findRoot();
      const paths = hunchPaths(root);
      const show = () => {
        const rows = HOOK_SWITCH_NAMES.map((n) => ({ name: n, env: HOOK_SWITCH_ENV[n], ...hookSwitch(n, root), ignored: ignoredHookSwitchValues(n, root) }));
        const problems = hookConfigProblems(root);
        if (opts.json) { console.log(JSON.stringify({ switches: rows, problems })); return; }
        for (const p of problems) console.log(`⚠ ${p}`);
        for (const r of rows) {
          const shown = r.name === "lean_grounding" && r.source === "default" ? "auto" : r.value === true ? "on" : r.value === false ? "off" : r.value;
          const note = r.name === "lean_grounding" && r.source === "default" ? "; lean for new blocks, existing blocks keep their form"
            : r.name === "loop" && r.value === true && !pipelineEnabled() ? "; inactive: HUNCH_PIPELINE=0 disables the pipeline" : "";
          console.log(`${r.name.padEnd(15)} ${String(shown).padEnd(9)} (${r.source === "env" ? `env ${r.env}` : r.source === "config" ? ".hunch/config.json" : "default"}${note})`);
          for (const bad of r.ignored) console.log(`  ⚠ ignored unrecognized value ${bad}; use on/off${r.name === "lean_grounding" ? "/preserve" : ""}`);
        }
      };
      if (!name) { show(); return; }
      if (!(HOOK_SWITCH_NAMES as readonly string[]).includes(name)) return fail(`switch must be one of: ${HOOK_SWITCH_NAMES.join(", ")}`);
      const n = name as HookSwitchName;
      if (value === undefined) return fail(`give a value: on | off | default${n === "lean_grounding" ? " | preserve" : ""}`);
      const clear = value.trim().toLowerCase() === "default";
      const parsed = clear ? undefined : parseHookSwitch(n, value);
      if (!clear && parsed === undefined) return fail(`value must be on, off or default${n === "lean_grounding" ? ", or preserve" : ""}`);
      try {
        writeHookSwitchConfig(paths, n, clear ? undefined : parsed);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      console.log(`✓ ${n} ${clear ? "reset to the default" : `set to ${value.trim().toLowerCase()}`} in .hunch/config.json (it holds for everybody once you commit it; Hunch won't).`);
      if (n === "chat_notes" && hookSwitch(n, root).value !== true) dropChat(root);
      if (hookSwitch(n, root).source === "env") console.log(`  note: ${HOOK_SWITCH_ENV[n]} is set in this environment and overrides the config here.`);
      if (n === "lean_grounding") console.log("  run `hunch grounding --refresh` to rewrite the grounding blocks; MCP instructions change on the next server start.");
    });

  // ---- provider (per-user synthesis provider choice) -----------------------
  program
    .command("provider")
    .description("Show or choose which assistant on this machine may help write drafts. Applies to this machine only.")
    .argument("[name]", `auto | ${SYNTH_PREFERENCES.filter((p) => p !== "auto").join(" | ")} (omit to inspect)`)
    .action(async (value: string | undefined) => {
      const root = findRoot();
      if (value != null) {
        const trimmed = value.trim();
        const preference = normalizeProviderName(trimmed) || trimmed;
        if (!(SYNTH_PREFERENCES as readonly string[]).includes(preference)) {
          return fail(`provider must be one of: ${SYNTH_PREFERENCES.join(", ")}`);
        }
        try {
          writeSynthesisPreference(root, preference as SynthPreference);
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error));
        }
        console.log(`✓ local synthesis preference set to ${preference} (gitignored; it never changes a teammate's billing choice).`);
      }

      const resolution = await resolveSynthesisProvider({ root });
      const envValue = normalizeProviderName((process.env.HUNCH_SYNTH_PROVIDER ?? "").trim()) || undefined;
      const local = readSynthesisPreference(root);
      const hasValidEnv = !!envValue && (SYNTH_PREFERENCES as readonly string[]).includes(envValue);
      console.log(`selected:    ${resolution.provider.name} (${resolution.source})`);
      console.log(`preference:  ${hasValidEnv ? `environment: ${envValue}` : `local: ${local}`}`);
      if (envValue && !hasValidEnv) console.log(dim(`HUNCH_SYNTH_PROVIDER=${envValue} is unknown and is being ignored.`));
      if ((hasValidEnv ? envValue : local) === "openai-compat" && endpointLeftOut) console.log(dim(endpointLeftOut));
      console.log("available:");
      for (const status of resolution.statuses) {
        const billing = status.subscription ? ` — ${status.subscription}` : "";
        console.log(`  ${status.available ? "✓" : "·"} ${status.name}: ${status.label}${billing}`);
      }
      if (resolution.source === "ambiguous") {
        const choices = resolution.statuses.filter((s) => s.name !== "deterministic" && s.available).map((s) => `hunch provider ${s.name}`);
        console.log(dim("Multiple LLM providers are available, so Hunch uses the free deterministic fallback rather than guessing which subscription or endpoint to use."));
        console.log(`choose one:  ${choices.join("  or  ")}`);
      } else if (resolution.source === "unavailable-preference") {
        console.log(dim(`Your ${resolution.preference} preference is not available; Hunch is using the local deterministic fallback.`));
      }
    });

  // ---- status (enforcement readiness at a glance) ---------------------------
  program
    .command("status")
    .description("Show what is enforced, what waits for you and what went out of date.")
    .action(async () => {
      const { store, root } = storeFor();
      const firmness = readConfig(hunchPaths(root)).firmness;
      const vouchedSrc = (s?: string) => !!s && (s.includes("human_confirmed") || s === "derived");
      const blocking = store.recs("constraints").filter((c) => c.status === "active" && c.severity === "blocking" && vouchedSrc(c.provenance?.source));
      const precise = blocking.filter((c) => !!effectiveForbids(c));
      const scopeOnly = blocking.filter((c) => !effectiveForbids(c));
      const drafts = store.inUseRecs("decisions").filter(isReviewDraft);
      const { ready, scrutiny } = partitionReview(drafts, READY_MIN_GROUNDED);
      const stale = (await staleBatched(store, root)).filter((s) => s.kind === "constraint");

      const fnote: Record<string, string> = {
        off: "not enforcing — `hunch firmness advisory` to start",
        advisory: "surfaces context to the agent; never blocks",
        firm: "surfaces + warns on a violating edit",
        strict: "edit-time DENY + CI guard — the teeth are on",
      };
      console.log(`\nHunch — enforcement status (${basename(root)})\n`);
      console.log(`  ${reportActivity(root)}\n`);
      const work = workLine(store, root);
      if (work) console.log(`  ${work}`);
      const waiting = unpushedLine(store);
      if (waiting) console.log(`  ⚠ ${waiting}\n`);
      for (const b of brokenRecords(store)) console.log(`  ⚠ ${b.what}. ${b.todo}\n`);
      console.log(`  firmness: ${firmness}   ← ${fnote[firmness] ?? ""}\n`);
      console.log(blocking.length ? `  ✓ ARMED        ${blocking.length} confirmed blocking invariant(s) — held against every assistant` : "  · ARMED        no signed blocking rule yet");
      const empty = isGitRepo(root) ? rulesWithoutFiles(store, root) : [];
      if (empty.length) console.log(`  ⚠ ${empty.length} rule(s) cover no file any more: ${empty.slice(0, 5).join(", ")}   → hunch drift`);
      if (blocking.length) {
        console.log(`       ${precise.length} precise (block the actual violation, immune to staleness)`);
        console.log(`       ${scopeOnly.length} scope-only (shown, never blocks)${scopeOnly.length ? "  → harden with --forbid-dep" : ""}`);
      }
      if (ready.length || scrutiny.length) {
        console.log(`\n  ⏳ TO CONFIRM   ${ready.length} ready · ${scrutiny.length} need scrutiny   → hunch review${ready.length ? " --accept-verified" : ""}`);
      }
      const toSign = pendingSignoffs(store).needed.length;
      if (toSign) console.log(`\n  ✎ TO SIGN      ${toSign} waiting for you   → hunch signoff`);
      if (stale.length) {
        console.log(`\n  ♻ STALE        ${stale.length} rule(s) whose guarded code moved since last verified   → re-confirm to keep the teeth`);
      }
      if (firmness !== "strict" && precise.length) {
        console.log(`\n  ⚡ ${precise.length} precise rule(s) are armed but firmness is "${firmness}" — set \`hunch firmness strict\` to hard-block them.`);
      }
      if (readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && isGitRepo(root) && preCommitFoldMissing(root)) {
        console.log("\n  ⚠ auto_commit is \"next-commit\" but the pre-commit hook has no fold-held line (or there is no pre-commit hook): held .hunch/ records never reach your commits → hunch init");
      }
      console.log("");
      store.close();
    });

  program
    .command("stats")
    .description("Show how much memory there is and what it caught.")
    .option("--json", "emit the hunch.stats/1 machine contract")
    .option("--since <duration>", "recent return window (7d, 24h, 2w)", "7d")
    .option("--private", "include the local private/shared overlay")
    .action((opts: { json?: boolean; since: string; private?: boolean }) => {
      const { store, root } = storeFor();
      try {
        if (opts.private && !store.readsPrivate) return fail("--private needs a configured private/shared overlay");
        const load = <K extends "decisions" | "constraints" | "bugs" | "components" | "runbooks">(kind: K) =>
          opts.private ? store.allRecs(kind) : store.inUseRecs(kind);
        const events = readEvents(hunchPaths(root));
        if (store.privateDir && (opts.private || store.memoryOverlayDir)) events.push(...readEvents(hunchPathsForDir(store.privateDir)));
        const since = parseStatsSince(opts.since);
        const now = Date.now();
        const constraints = load("constraints");
        const staleConstraints = constraints.filter((constraint) => {
          const verified = constraint.provenance.last_verified;
          if (!verified || Number.isNaN(Date.parse(verified))) return false;
          return constraint.scope.some((file) => {
            const changed = lastChangeDate(file, root);
            return !!changed && Date.parse(changed) > Date.parse(verified);
          });
        }).length;
        const stats = computeStats({
          decisions: store.told(load("decisions")), constraints, bugs: load("bugs"),
          componentIds: load("components").map((component) => component.id),
          runbooksCount: load("runbooks").length, events,
          staleConstraints,
          now, windowStart: now - since.ms, windowLabel: since.label,
        });
        console.log(opts.json ? JSON.stringify(stats, null, 2) : formatStats(stats));
      } finally { store.close(); }
    });

  program
    .command("served")
    .description("Show which records reached an assistant, and which never did.")
    .option("--json", "emit the raw ledger summary")
    .action((opts: { json?: boolean }) => {
      const { store, root } = storeFor();
      try {
        const summary = servedSummary(root);
        if (opts.json) {
          console.log(JSON.stringify(summary, null, 2));
          return;
        }
        if (!summary.total) {
          console.log("No delivery receipts yet — they accrue as the pre-edit hook and subagent grounding fire on this machine.");
          return;
        }
        console.log(`\nHunch — delivery receipts (this machine)\n`);
        console.log(`  ${summary.total} deliveries · ${summary.distinct_records} distinct record(s) · ${summary.distinct_sessions} session(s) · ${summary.first_at?.slice(0, 10)} → ${summary.last_at?.slice(0, 10)}\n`);
        const titleOf = (row: { kind: string; record_id: string }): string => {
          if (row.kind === "decisions") return store.recs("decisions").find((r) => r.id === row.record_id)?.title ?? row.record_id;
          if (row.kind === "constraints") return store.recs("constraints").find((r) => r.id === row.record_id)?.statement.slice(0, 70) ?? row.record_id;
          return row.record_id;
        };
        console.log("  Most delivered:");
        for (const row of summary.rows.slice(0, 10)) {
          const delivery = row.best_rank == null ? "" : ` · best rank ${row.best_rank}`;
          const cost = row.average_token_cost == null ? "" : ` · ~${row.average_token_cost} tokens`;
          console.log(`    ${String(row.serves).padStart(4)}× (+${row.refreshes} still-current) ${row.record_id}${delivery}${cost} — ${titleOf(row)}`);
        }
        const servedIds = new Set(summary.rows.map((r) => r.record_id));
        const neverServed = [
          ...store.recs("constraints").filter((c) => c.status !== "retired" && !servedIds.has(c.id)).map((c) => c.id),
          ...store.recs("decisions").filter((d) => d.status === "accepted" && !d.superseded_by && !servedIds.has(d.id)).map((d) => d.id),
        ];
        console.log(`\n  Never delivered on this machine: ${neverServed.length} in-force record(s)${neverServed.length ? ` — compact candidates start here (${neverServed.slice(0, 5).join(", ")}${neverServed.length > 5 ? ", …" : ""})` : ""}`);
        console.log(`  Prevented violations live in \`hunch stats\` (events ledger); receipts here are the delivery half.\n`);
      } finally {
        store.close();
      }
    });

  // Internal: the detached worker an edit hook spawns when its last team pull is over a minute old.
  program
    .command("team-refresh", { hidden: true })
    .description("Internal: pull the shared team memory once (background worker; silent, always exits 0).")
    .action(() => { teamRefresh(findRoot()); });

  // Internal: the detached worker the prompt hook starts once a day.
  program
    .command("daily-check", { hidden: true })
    .description("Internal: look for text that still follows a replaced decision (background worker).")
    .action(() => {
      const { store, root } = storeFor();
      try { runDailyCheck(store, root); } finally { store.close(); }
    });

  program
    .command("hook")
    .description("Answer an assistant's event. Your assistant runs this.")
    .option("--provider <provider>", "hook event dialect: claude | vscode | cursor | windsurf | antigravity", "claude")
    .action(async (opts: { provider?: string }) => { await runHookCommand(opts); });

  program
    .command("adopt-drafts")
    .description("Accept every waiting draft at once, as advice. Asks you first.")
    .option("--dry-run", "list what would be adopted; change nothing")
    .option("--private", "include local private/shared-overlay drafts")
    .option("--undo", "the other way: make accepted decisions that no person confirmed drafts again. Shows them and asks first")
    .option("--only <ids...>", "with --undo: only these decisions")
    .option("--keep <ids...>", "with --undo: leave these decisions accepted")
    .action(async (opts: { dryRun?: boolean; private?: boolean; undo?: boolean; only?: string[]; keep?: string[] }) => {
      if (!opts.undo && (opts.only || opts.keep)) return fail("--only and --keep go with --undo");
      const { store, root } = storeFor();
      try {
        if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
        if (store.memoryOverlayDir) opts.private = true; // the drafts are where the memory is
        if (opts.undo) return await undoAdoption(store, root, opts);
        const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
        const drafts = all.filter(isReviewDraft);
        if (!drafts.length) { console.log("✓ No drafts are waiting for you."); return; }
        if (opts.dryRun) {
          console.log(`Would adopt ${drafts.length} draft(s) as advice (they still never block):`);
          for (const d of drafts) console.log(`  ${d.id}  [${d.provenance.source} ${d.provenance.confidence}]  ${d.title}`);
          console.log(`\n${dim("Dry run — nothing changed. Re-run without --dry-run to adopt. Roadmap intent? Re-declare it with hunch_record_decision(status:proposed).")}`);
          return;
        }
        // A draft becomes a decision only by a person's word, one at a time or all at once.
        // The person sees what they are accepting before they are asked.
        for (const d of drafts) console.log(`  ${d.id}  ${d.title}`);
        if (!await gatePerson(`accept these ${drafts.length} draft(s)`, `adopt-${drafts.length}`, drafts.map((d) => d.id))) return;
        // Flip status proposed → accepted (in-force advisory). Source/confidence are
        // UNCHANGED: it stays llm_draft-sourced, so the veto/strict gates (which key on
        // human_confirmed, not status) keep treating it as advisory — never blocking.
        let adopted = 0;
        const now = new Date().toISOString();
        const touchedHomes = new Set<MemoryHome>();
        for (const d of drafts) {
          const home: MemoryHome = opts.private ? decisionMemoryHome(store, d.id) : "public";
          touchedHomes.add(home);
          putDecisionInHome(store, { ...d, status: "accepted", provenance: { ...d.provenance, last_verified: now, evidence: [...d.provenance.evidence, adoptedNote(now)] } }, home);
          adopted++;
        }
        store.reindex();
        pumpMemoryHomes(store, root, touchedHomes, "hunch: adopt advisory decisions");
        console.log(`✓ Adopted ${adopted} draft(s) as advice. None of them can block an edit until you confirm it by itself.`);
      } finally {
        store.close();
      }
    });
}
