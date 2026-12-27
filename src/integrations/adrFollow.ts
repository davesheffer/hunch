/** Decision documents somebody imported, and what became of them since: a new status is taken over
 *  by itself on a record nobody signed; anything else is only said. Never imports a document. */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { importedAdrReview, isImportedAdrDecision } from "../core/importReview.js";
import { bareTitle } from "../core/standing.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { liveForTopic } from "../core/topics.js";
import type { Decision } from "../core/types.js";
import { ADR_FILE_RE, adrDecisionId, isAdrCorpusTemplate, keptOutOfMemory, mapAdrCorpus, parseAdrMarkdown } from "../extractors/adrImport.js";
import { asOfDate, commitsOf, currentBranch, fileAtRef, gitCleanPaths, isGitRepo, lastChangeDate } from "../extractors/git.js";
import { resolveDefaultBranch } from "../extractors/workspaces.js";
import type { HunchStore } from "../store/hunchStore.js";
import { isRegenerableMadr } from "./madrExport.js";

type Home = "public" | "private";
export interface AdrChange {
  rel: string;
  home: Home;
  /** The record as its document has it now; null when a person has to import it again. */
  next: Decision | null;
  text: string;
}

const evidence = (d: Decision, prefix: string): string => d.provenance.evidence.find((e) => e.startsWith(prefix)) ?? "";
const says = (d: Decision): string => JSON.stringify([bareTitle(d.title), d.context, d.decision, d.consequences, d.alternatives_rejected]);

export function adrChanges(store: HunchStore, root: string): AdrChange[] {
  const out: AdrChange[] = [], git = isGitRepo(root);
  // What is kept outside is everybody's: it follows the main branch, not whatever is checked out.
  const onMain = (): boolean => { const main = git ? resolveDefaultBranch(root) : null; return !main || currentBranch(root) === main.name; };
  const homes = (["public", "private"] as const).map((home) => ({ home, records: store.recsInHome("decisions", home).filter(isImportedAdrDecision) }));
  const known = new Set(homes.flatMap((h) => h.records.map((d) => d.id)));
  for (const { home, records } of homes) {
    if (!records.length || (home === "private" && !onMain())) continue;
    const byRel = new Map(records.map((d) => [d.provenance.evidence[0] ?? "", d] as const).filter(([rel, d]) => ADR_FILE_RE.test(posix.basename(rel)) && adrDecisionId(rel) === d.id));
    for (const dir of new Set([...byRel.keys()].map((rel) => posix.dirname(rel)))) {
      if (!existsSync(join(root, dir))) continue;
      const files = readdirSync(join(root, dir)).filter((f) => ADR_FILE_RE.test(f) && !isAdrCorpusTemplate(f)).sort().map((f) => posix.join(dir, f));
      const sources = files.map((relPath) => ({ relPath, text: readFileSync(join(root, relPath), "utf8") }));
      const hash = new Map(sources.map((s) => [s.relPath, `sha256:${parseAdrMarkdown(s.text, s.relPath)?.sourceHash ?? ""}`]));
      const moved = files.filter((rel) => byRel.has(rel) && hash.get(rel) !== evidence(byRel.get(rel)!, "sha256:"));
      const fresh = sources.filter((s) => !known.has(adrDecisionId(s.relPath)) && s.text.trim() && !isRegenerableMadr(s.text) && !keptOutOfMemory(s.text)).map((s) => s.relPath);
      if (!moved.length && !fresh.length) continue;
      // Half-written text is nobody's decision yet.
      const settled = git ? gitCleanPaths(root, [...moved, ...fresh]) : new Set([...moved, ...fresh]);
      const added = fresh.filter((rel) => settled.has(rel));
      if (added.length) out.push({ rel: dir, home, next: null, text: `${added.length === 1 ? `${posix.basename(added[0]!)} is` : `${added.length} documents (${posix.basename(added[0]!)}, …) are`} not in the memory, while others of this folder are` });
      const mapped = new Map(moved.length ? mapAdrCorpus(sources).decisions.map((d) => [d.id, d] as const) : []);
      for (const rel of moved) {
        const had = byRel.get(rel)!, now = mapped.get(had.id);
        if (!now || !settled.has(rel) || (home === "private" && git && !isLater(rel, evidence(had, "sha256:"), root))) continue;
        const status = evidence(now, "status: "), sameText = says(now) === says(had), newStatus = status.toLowerCase() !== evidence(had, "status: ").toLowerCase();
        if (newStatus && now.status !== had.status) out.push(change(store, root, git, rel, home, had, now, sameText));
        else if (!sameText || newStatus) out.push({ rel, home, next: null, text: `it changed since it was imported as ${had.id}` });
      }
    }
  }
  return out;
}

function change(store: HunchStore, root: string, git: boolean, rel: string, home: Home, had: Decision, now: Decision, sameText: boolean): AdrChange {
  const text = `it says "${evidence(now, "status: ").slice("status: ".length)}" now, and the memory has ${had.id} as ${had.status}`;
  if (isHumanConfirmed(had.provenance.source) || importedAdrReview(had)?.disposition === "approve") return { rel, home, next: null, text: `${text}, signed by a person` };
  const next = now.superseded_by && store.decisionInStore(now.superseded_by, home === "private") ? now.superseded_by : null;
  const closed = now.status === "superseded" || now.status === "rejected";
  const day = (git ? lastChangeDate(rel, root) : "") || new Date().toISOString();
  const live = now.status === "accepted" && had.topic && liveForTopic(store.recs("decisions").filter((d) => d.id !== had.id), had.topic).length;
  return { rel, home, text, next: {
    ...had, status: now.status, superseded_by: next, ...(live ? { topic: null } : {}),
    valid_to: !closed ? null : now.superseded_by && now.valid_to ? now.valid_to : day,
    provenance: { ...had.provenance, evidence: had.provenance.evidence.map((e) => e.startsWith("status: ") ? evidence(now, "status: ") : sameText && e.startsWith("sha256:") ? evidence(now, "sha256:") : e) },
  } };
}

/** Is the document here a later version of the imported one? A clone that is behind has an earlier. */
function isLater(rel: string, imported: string, root: string): boolean {
  return commitsOf(rel, 50, root).some((sha) => `sha256:${parseAdrMarkdown(fileAtRef(sha, rel, root) ?? "", rel)?.sourceHash ?? ""}` === imported);
}

/** Take over what a document says about its own standing. */
export function followAdrs(store: HunchStore, root: string): { did: string[]; homes: Set<Home> } {
  const did: string[] = [], homes = new Set<Home>();
  if (store.workingPrivately) return { did, homes };
  for (const { rel, home, next } of adrChanges(store, root)) {
    if (!next) continue;
    if (home === "private") store.putPrivate("decisions", next); else store.json.put("decisions", next);
    homes.add(home);
    did.push(`Took over from ${rel}: ${next.id} is ${next.status} now`);
  }
  return { did, homes };
}
