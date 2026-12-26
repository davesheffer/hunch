import { basename } from "node:path";
import { DRIFT_PLAIN } from "../core/driftAdvice.js";
import { computeDrift, type DriftFinding } from "../core/drift.js";
import { hunchPaths } from "../core/paths.js";
import { topicCollisions } from "../core/topics.js";
import { isGitRepo, isLinkedWorktree, lastRemovalOf, syncExistingHunch, unpushedMemory } from "../extractors/git.js";
import { isParserLoadError } from "../extractors/nativeTreeSitter.js";
import { memoryStranded, refreshLocalIndex } from "../integrations/gitFootprint.js";
import { refreshGitHooks } from "../integrations/hooks.js";
import { refreshMadrCorpus } from "../integrations/madrManifest.js";
import { refreshExistingGrounding } from "../integrations/providers.js";
import { sharedRemoteFor } from "../integrations/sharedRoute.js";
import { pendingSignoffs } from "../integrations/signoffSession.js";
import { flushMemoryHomes, type MemoryHome } from "../integrations/sync.js";
import type { HunchStore } from "../store/hunchStore.js";
import { markCaptured, missedCommits } from "../synthesis/catchup.js";
import { syncCommit } from "../synthesis/synthesize.js";
import { many } from "./homeCommand.js";
import { resolveInvocation } from "./invocation.js";

/** `hunch sync` with nothing after it: brings memory, documents and team in line where only one
 *  answer is possible, and says in plain words what a person has to decide. */
export async function putInOrder(store: HunchStore, root: string, pulled: string | null, repair: (sha: string, only: ReadonlySet<string>) => { count: number; homes: MemoryHome[] }): Promise<string> {
  const did: string[] = [], failed: string[] = [];
  const attempt = async (what: string, step: () => void | Promise<void>): Promise<void> => {
    try { await step(); } catch (e) { failed.push(`${what}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`); }
  };
  const alone = store.workingPrivately, git = isGitRepo(root), homes = new Set<MemoryHome>();

  if (pulled === "updated") did.push("Got your team's latest memory");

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

  if (git && !isLinkedWorktree(root)) await attempt("Git hooks", () => {
    const fixed = refreshGitHooks(root, resolveInvocation().shell);
    if (fixed.length) did.push(`Brought Hunch's Git hooks up to date: ${fixed.join(", ")}`);
  });

  if (git && !alone) await attempt("Moved files", () => {
    let moved = 0;
    // A file can have moved more than once.
    for (let round = 0; round < 3; round++) {
      const gone = new Set(computeDrift(store, root, { recordsOnly: true }).findings.filter((f) => f.kind === "dead-ref" && f.path).map((f) => f.path!));
      let now = 0;
      for (const path of [...gone].slice(0, 50)) {
        const sha = lastRemovalOf(path, root);
        if (!sha) continue;
        const r = repair(sha, new Set([path]));
        now += r.count;
        for (const home of r.homes) homes.add(home);
      }
      if (!now) break;
      moved += now;
    }
    if (moved) did.push(`Corrected ${many(moved, "file name")} after a move`);
  });

  await attempt("The search index", () => {
    try { if (refreshLocalIndex(store, root, { force: true })) return; }
    // The plugin carries no parser: it works from the records alone, and that is nothing to report.
    catch (e) { if (!isParserLoadError(e)) throw e; }
    store.reindexIfMoved();
  });

  await attempt("Generated documents", () => {
    const refreshed = refreshExistingGrounding(root, store);
    if (refreshed.length) did.push(`Updated ${refreshed.join(", ")}`);
    const adr = refreshMadrCorpus(store.json.loadAll("decisions"), root, new Date().toISOString());
    if (adr && (adr.written || adr.removed)) did.push(`Updated the decision documents in ${adr.dir}/`);
  });

  await attempt("Saving", () => {
    if (store.autoCommit && homes.size) flushMemoryHomes(store, hunchPaths(root).hunch, homes, "hunch: put memory in order");
    const waiting = store.privateDir && !alone ? unpushedMemory(store.privateDir) : 0;
    if (!waiting) return;
    const sent = syncExistingHunch(store.privateDir!, root, undefined, sharedRemoteFor(store));
    if (sent === "failed") failed.push(`${many(waiting, "saved change")} could not be sent to your team. Hunch keeps trying`);
    else did.push(`Sent ${many(waiting, "saved change")} to your team`);
  });

  const left = plainly(computeDrift(store, root).findings);
  for (const [topic, both] of topicCollisions(store.told())) left.push(`"${topic}" has ${both.length} current decisions: ${both.map((d) => d.id).join(", ")}`);
  if (memoryStranded(root)) left.push("New memory goes along only with your assistant's commits, not with yours: hunch init adds the Git hook, or prints the lines for your hook manager");
  const sign = pendingSignoffs(store).needed.length;

  const lines = [`🧠 hunch sync in ${basename(root)}`, "", ...did.map((d) => `  ✓ ${d}`), ...failed.map((f) => `  ⚠ ${f}`)];
  if (!left.length && !sign) return [...lines, `  ✓ ${failed.length ? "Nothing else needs you" : did.length ? "Everything else is in order" : "Everything is in order"}`].join("\n");
  if (did.length || failed.length) lines.push("");
  lines.push("  Needs you:");
  for (const l of left) lines.push(`  • ${l}`);
  if (sign) lines.push(`  • ${many(sign, "rule or decision", "rules or decisions")} to sign. Tell your assistant: "what needs my sign-off?"`);
  if (left.length) lines.push("", "  Tell your assistant: \"fix what hunch drift lists\".");
  return lines.join("\n");
}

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
