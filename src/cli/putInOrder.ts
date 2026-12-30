import { basename, relative } from "node:path";
import { DRIFT_PLAIN } from "../core/driftAdvice.js";
import { computeDrift, type DriftFinding } from "../core/drift.js";
import { isImportedAdrDecision } from "../core/importReview.js";
import { collisionText } from "../core/leftovers.js";
import { configNeeds, holdsEveryWrite, readAutoCommitPolicy, savingStopped } from "../core/config.js";
import { cannotWriteIn } from "../core/io.js";
import { hunchPaths } from "../core/paths.js";
import { carriedByPlugin } from "../core/version.js";
import { notEnglish } from "../core/saidRules.js";
import { topicCollisions } from "../core/topics.js";
import { isGitRepo, isLinkedWorktree, syncExistingHunch, unpushedMemory } from "../extractors/git.js";
import { isParserLoadError } from "../extractors/nativeTreeSitter.js";
import { bringBackReverted } from "../extractors/revertedAway.js";
import { followAdrs } from "../integrations/adrFollow.js";
import { refreshHlds } from "../integrations/generatedExports.js";
import { cloneHooksLine } from "../integrations/cloneHooks.js";
import { settledLine, settleFindings } from "../integrations/findingState.js";
import { hooksWaitForLines, memoryStranded, refreshLocalIndex } from "../integrations/gitFootprint.js";
import { assistantNeeds, hooksToRenew } from "../integrations/health.js";
import { refreshGitHooks } from "../integrations/hooks.js";
import { renewClaudeHooks } from "../integrations/scaffold.js";
import { mendLeftConflicts } from "../integrations/leftConflicts.js";
import { bringBackEnglish } from "../integrations/lostEnglish.js";
import { moveCameBack } from "../integrations/homePolicy.js";
import { refreshMadrCorpus } from "../integrations/madrManifest.js";
import { refreshExistingGrounding } from "../integrations/providers.js";
import { sharedRemoteFor } from "../integrations/sharedRoute.js";
import { pendingSignoffs } from "../integrations/signoffSession.js";
import { flushMemoryHomes, inNextCommitMode, type MemoryHome } from "../integrations/sync.js";
import { ELSEWHERE, memoryElsewhere } from "../integrations/team.js";
import { committedRecords } from "../store/committedRecords.js";
import type { HunchStore } from "../store/hunchStore.js";
import { markCaptured, missedCommits } from "../synthesis/catchup.js";
import { syncCommit } from "../synthesis/synthesize.js";
import { many, toSign } from "./homeCommand.js";
import { resolveInvocation } from "./invocation.js";

/** `hunch sync` with nothing after it: brings memory, documents and team in line where only one
 *  answer is possible, and says in plain words what a person has to decide. */
export async function putInOrder(store: HunchStore, root: string, { pulled, why = "" }: { pulled: string | null; why?: string }, followMoves: () => { count: number; homes: Iterable<MemoryHome> }): Promise<string> {
  const did: string[] = [], failed: string[] = [], notes: string[] = [];
  const attempt = async (what: string, step: () => void | Promise<void>): Promise<void> => {
    try { await step(); } catch (e) { failed.push(`${what}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`); }
  };
  const paths = hunchPaths(root);
  if (cannotWriteIn(paths.hunch)) return `🧠 hunch sync in ${basename(root)}\n\n  ⚠ Nothing can be written in this folder, so nothing was put in order. What is remembered can still be read.`;
  const stopped = !!savingStopped(paths);
  const alone = store.workingPrivately || stopped, git = isGitRepo(root), homes = new Set<MemoryHome>();

  const theirs = store.mode === "private" ? "your private memory's repository" : "your team";
  if (pulled === "updated") did.push(store.mode === "private" ? "Got what you saved on another computer" : "Got your team's latest memory");

  if (git && !alone) await attempt("Your latest commits", async () => {
    const missed = missedCommits(root);
    let saved = 0;
    for (const c of missed) {
      const r = await syncCommit(store, root, c.sha, { private: store.unified, localOnly: true, from: { branch: c.branch } });
      if (r.status === "written") { saved++; homes.add(r.home === "private" ? "private" : "public"); }
    }
    if (missed.length) markCaptured(root, missed.map((c) => c.sha));
    if (saved) did.push(`Added ${many(saved, "commit")} that ${saved === 1 ? "was" : "were"} not in the memory yet`);
  });

  if (git) await attempt("Git hooks", () => {
    // A clone, or a folder that became a Git project after the setup: what the first assistant session would do.
    if (!carriedByPlugin() && cloneHooksLine(root, () => store)) { did.push("Added Hunch's Git hooks to this copy: what is saved here goes along with your commits"); return; }
    // The plugin's own copy is not what this project's hooks should run.
    if (isLinkedWorktree(root) || carriedByPlugin()) return;
    const fixed = refreshGitHooks(root, resolveInvocation().shell);
    if (fixed.length) did.push(`Brought Hunch's Git hooks up to date: ${fixed.join(", ")}`);
  });

  await attempt("Claude Code's hooks", () => {
    const changed = renewClaudeHooks(root);
    if (changed.length) did.push(`Fitted Hunch's hooks to your version of Claude Code: ${changed.join(", ")}`);
  });

  if (!stopped) await attempt("Records with two versions in them", () => {
    const { mended, homes: touched } = mendLeftConflicts(store);
    for (const home of touched) homes.add(home);
    if (mended.length) did.push(`Put ${many(mended.length, "record")} together that a Git merge had left with two versions in it: ${listed(mended)}`);
  });

  if (git && !alone) await attempt("English lines", () => {
    const back = bringBackEnglish(store, paths.hunch);
    for (const home of back.homes) homes.add(home);
    if (back.count) did.push(`Brought back the English line of ${many(back.count, "record")}, which an older Hunch had dropped`);
  });

  let cameBack: string | null = null;
  if (!stopped) await attempt("Records an older branch brought back", () => {
    const back = moveCameBack(store, root);
    if (back?.did) { did.push(back.did); homes.add("private"); }
    cameBack = back?.needs ?? null;
  });

  if (git && !alone) await attempt("Records a revert took along", () => {
    const { back, name } = bringBackReverted(store, root);
    if (back.length) did.push(`Brought back ${many(back.length, "record")} a revert deleted along the way: ${listed(back)}`);
    if (name.length) notes.push(`A revert also deleted ${listed(name)}. If it still holds, that command brings it back`);
  });

  if (git && !alone) await attempt("Moved files", () => {
    const moved = followMoves();
    for (const home of moved.homes) homes.add(home);
    if (moved.count) did.push(`Corrected ${many(moved.count, "file name")} after a move`);
  });

  if (git && !alone) await attempt("Findings", () => {
    const { settled, homes: touched } = settleFindings(store, root);
    for (const home of touched) homes.add(home);
    did.push(...settled.map(settledLine));
  });

  if (!alone) await attempt("Imported decision documents", () => {
    const followed = followAdrs(store, root);
    for (const home of followed.homes) homes.add(home);
    did.push(...followed.did);
  });

  await attempt("The search index", () => {
    try { if (refreshLocalIndex(store, root, { force: true })) return; }
    // The plugin carries no parser: it works from the records alone, and that is nothing to report.
    catch (e) { if (!isParserLoadError(e)) throw e; }
    store.reindexIfMoved();
  });

  if (!stopped) await attempt("Generated documents", () => {
    // The person asked for order, so a document left as it was until now is written too.
    const refreshed = refreshExistingGrounding(root, store, { asked: "text" });
    if (refreshed.length) did.push(`Updated ${refreshed.join(", ")}${inNextCommitMode(paths.hunch) ? " for you to commit" : ""}`);
    const adr = refreshMadrCorpus(committedRecords(store, root)("decisions"), root, new Date().toISOString());
    if (adr && (adr.written || adr.removed)) did.push(`Updated the decision documents in ${adr.dir}/`);
    const hld = store.graphMissing() ? [] : refreshHlds(store, root).changed;
    if (hld.length) did.push(`Updated ${hld.join(", ")}`);
  });

  await attempt("Saving", () => {
    if (store.autoCommit && homes.size) flushMemoryHomes(store, paths.hunch, homes, "hunch: put memory in order");
    const waiting = store.privateDir && !store.workingPrivately ? unpushedMemory(store.privateDir) : 0;
    if (pulled === "failed") failed.push(`${store.mode === "private" ? "Your private memory's repository" : "Your team's memory"} could not be reached, so newer records may be missing here${waiting ? ` and ${many(waiting, "saved change")} ${waiting === 1 ? "waits" : "wait"} to be sent. Hunch keeps trying` : ""}${why ? ` (${why})` : ""}`);
    if (!waiting || pulled === "failed") return;
    const sent = syncExistingHunch(store.privateDir!, root, undefined, sharedRemoteFor(store));
    if (sent === "failed") failed.push(`${many(waiting, "saved change")} could not be sent to ${theirs}. Hunch keeps trying`);
    else did.push(`Sent ${many(waiting, "saved change")} to ${theirs}`);
  });

  const drift = computeDrift(store, root), left = plainly(drift.findings);
  const forAssistant = left.length > 0;
  for (const [topic, both] of topicCollisions(store.told())) left.push(`${collisionText(topic, both)}. Tell your assistant which one stands`);
  left.unshift(...configNeeds(paths));
  const byHand = hooksWaitForLines(root);
  if (byHand) left.push(`Hunch doesn't run at your commits yet, because another tool runs this project's Git hooks: hunch init prints the lines to add to ${relative(root, byHand.path)}`);
  else if (memoryStranded(root)) left.push("New memory goes along only with your assistant's commits, not with yours: hunch init adds the Git hook, or prints the lines for your hook manager");
  const behind = assistantNeeds(root);
  left.push(...behind.map((n) => n[0]!.toUpperCase() + n.slice(1)));
  const older = behind.some((n) => n.endsWith("hunch update")) ? [] : hooksToRenew(root).map((name) => ({ cursor: "Cursor", vscode: "Copilot", antigravity: "Antigravity" })[name]);
  if (older.length) left.push(`${older.join(" and ")} ${older.length === 1 ? "doesn't" : "don't"} tell this version everything it listens to: hunch update`);
  if (cameBack) left.push(cameBack);
  const broken = store.damagedFiles();
  const sign = toSign(pendingSignoffs(store).needed);

  const lines = [`🧠 hunch sync in ${basename(root)}`, "", ...did.map((d) => `  ✓ ${d}`), ...failed.map((f) => `  ⚠ ${f}`),
    ...withoutEnglish(store),
    ...notes.map((n) => `  · ${n}`),
    ...(drift.early.length ? [`  · ${notHereYet(drift.early.length)}`] : [])];
  const away = memoryElsewhere(root);
  if (!left.length && !sign && !away && !broken.length) return [...lines, `  ✓ ${failed.length ? "Nothing else needs you" : did.length ? "Everything else is in order" : "Everything is in order"}`].join("\n");
  if (did.length || failed.length) lines.push("");
  lines.push("  Needs you:");
  if (away) lines.push(`  • ${ELSEWHERE}`);
  if (broken.length) lines.push(`  • ${many(broken.length, "saved record")} can't be read and ${broken.length === 1 ? "is" : "are"} not used: hunch doctor says how to get ${broken.length === 1 ? "it" : "them"} back`,
    ...broken.slice(0, 5).map((b) => `      ${basename(b.file)}: ${b.why}`), ...(broken.length > 5 ? [`      and ${broken.length - 5} more`] : []));
  for (const l of left) lines.push(`  • ${l}`);
  if (sign) lines.push(`  • ${sign} to sign. Tell your assistant: "what needs my sign-off?"`);
  if (forAssistant) lines.push("", "  Tell your assistant: \"fix what hunch drift lists\".");
  return lines.join("\n");
}

/** Records in another language that work in English can't find by their words. The assistant that runs this adds the line. */
function withoutEnglish(store: HunchStore): string[] {
  const ids = [
    ...store.told().filter((d) => d.status === "accepted" && !d.english && !isImportedAdrDecision(d) && notEnglish(`${d.title}. ${d.decision}`)),
    ...store.recs("constraints").filter((c) => c.status === "active" && !c.english && notEnglish(c.statement)),
  ].map((r) => r.id);
  return ids.length ? [`  · ${many(ids.length, "memory has", "memories have")} no line in English, so work in English can miss ${ids.length === 1 ? "it" : "them"}. Your assistant adds one with hunch edit <id> --english "<one line>": ${ids.slice(0, 10).join(", ")}${ids.length > 10 ? ` and ${ids.length - 10} more` : ""}`] : [];
}
const listed = (all: readonly string[]): string => all.slice(0, 3).join("; ") + (all.length > 3 ? `; and ${all.length - 3} more` : "");

export const notHereYet = (n: number): string => `${many(n, "saved record is", "saved records are")} about code that hasn't reached this copy yet`;

/** One line for each kind, with the first few places. */
function plainly(findings: readonly DriftFinding[]): string[] {
  const out: string[] = [];
  for (const kind of new Set(findings.map((f) => f.kind))) {
    const these = findings.filter((f) => f.kind === kind);
    out.push(these.length === 1 ? `${DRIFT_PLAIN[kind]}: ${these[0]!.id}, ${these[0]!.detail}`
      : [`${DRIFT_PLAIN[kind]} (${these.length}):`, ...these.slice(0, 3).map((f) => `      ${f.id}: ${f.detail}`), ...(these.length > 3 ? [`      and ${these.length - 3} more`] : [])].join("\n"));
  }
  return out;
}
