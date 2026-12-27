/** `hunch work`: whether this clone works privately, and sharing one private record on purpose.
 *  Anyone may turn private on. Turning it off, or sharing a record, is a person's act. */
import type { Command } from "commander";
import { EXIT_PERSON_REQUIRED, requirePerson } from "../core/personGate.js";
import { findRoot, hunchPaths } from "../core/paths.js";
import { captureConflicts } from "../core/topics.js";
import type { Constraint, Decision, EntityKind } from "../core/types.js";
import { signAs } from "../core/approvers.js";
import { withoutHumanSignature } from "../core/countersign.js";
import { unsign } from "../core/memoryEdit.js";
import { isHumanConfirmed } from "../core/strictgate.js";
import { signerHere } from "../integrations/approval.js";
import { flushCapture } from "../integrations/sync.js";
import { ownDesigns, shareDesign } from "../store/designHome.js";
import { HunchStore } from "../store/hunchStore.js";
import { personalDir, privateSince, startWorkingPrivately, stopWorkingPrivately } from "../store/personalHome.js";

const KINDS = ["decisions", "findings", "constraints", "bugs", "runbooks", "thoughts"] as const satisfies readonly EntityKind[];
type Kept = { kind: EntityKind | "design"; id: string; text: string };

const kept = (store: HunchStore): Kept[] => [...KINDS.flatMap((kind): Kept[] => store.personalRecs(kind).map((r) => {
  const x = r as unknown as { id: string; title?: string; statement?: string; task?: string; question?: string };
  return { kind, id: x.id, text: x.title ?? x.statement ?? x.task ?? x.question ?? "" };
})), ...ownDesigns(store).map((d): Kept => ({ kind: "design", id: d.source, text: `design "${d.title}" and its answers` }))];

/** One line for `hunch status`, `hunch doctor` and `hunch work`; null when nothing was ever kept. */
export function workLine(store: HunchStore, root: string): string | null {
  const n = kept(store).length;
  const count = `${n} private record${n === 1 ? "" : "s"} on this machine`;
  if (!store.workingPrivately) return n ? `memory: shared; ${count} (hunch work)` : null;
  const since = privateSince(personalDir(root))?.slice(0, 10);
  return `memory: WORKING PRIVATELY${since ? ` since ${since}` : ""}, nothing new is shared; ${count} (hunch work)`;
}

/** A signed record as nobody has signed it yet, what it blocks included. */
const asDraft = (rec: Constraint | Decision): Constraint | Decision => {
  const bare = unsign(rec, false);
  return "statement" in bare ? { ...bare, status: "draft" } : { ...bare, rejected_tripwires: bare.rejected_tripwires.map((tw) => ({ ...tw, provenance: { ...tw.provenance, source: withoutHumanSignature(tw.provenance.source) } })) };
};

const share = (store: HunchStore, root: string, id: string): string => {
  const found = kept(store).find((r) => r.id === id);
  if (!found) throw new Error(`no private record ${id} on this machine (hunch work lists them)`);
  if (found.kind === "design") {
    shareDesign(store, root, id);
    const sent = store.memoryOverlayDir ? flushCapture(store, hunchPaths(root).hunch, true, "hunch: design answers") : null;
    return `✓ ${id} and its answers are shared: ${sent === "pushed" ? "sent to the team's memory" : store.memoryOverlayDir ? "in the team's memory, sent with the next sync" : "in .hunch/, they travel with your next push"}.`;
  }
  let closes: string | null = null;
  if (found.kind === "decisions") {
    const d = store.personalRecs("decisions").find((x) => x.id === id) as Decision;
    const home = store.captureHome(false, "decisions");
    closes = d.supersedes && store.decisionInStore(d.supersedes, home === "private") ? d.supersedes : null;
    const live = d.topic && d.status === "accepted" ? captureConflicts(store.recs("decisions"), d.topic, id, closes) : [];
    if (live.length) throw new Error(`the team already has a live decision on "${d.topic}": ${live.map((x) => x.id).join(", ")}. Record a new decision that replaces it instead`);
  }
  // What a person signed for themself counts for everyone once shared: that is an approver's to sign.
  const here = signerHere(root), signs = found.kind === "constraints" || found.kind === "decisions";
  const waits = !here.may && signs && isHumanConfirmed((store.personalRecs(found.kind as "constraints").find((r) => r.id === id))!.provenance.source);
  if (here.may && signs) signAs(here.email);
  let { record, home } = store.sharePersonal(found.kind, id);
  if (waits) record = store.putWhereItLives(found.kind as "constraints", asDraft(record as Constraint | Decision) as Constraint);
  if (closes) { if (home === "private") store.supersedePrivate(closes, record as Decision); else store.supersede(closes, record as Decision); }
  const others = kept(store).filter((r) => JSON.stringify(record).includes(r.id)).map((r) => r.id);
  store.reindex();
  const flushed = flushCapture(store, hunchPaths(root).hunch, false, `hunch: capture ${id}`, undefined, undefined, found.kind);
  return `✓ ${id} is shared: ${flushed === "pushed" ? "sent to the team's memory" : home === "private" ? "in the team's memory, sent with the next sync" : "in .hunch/, it travels with your next push"}.`
    + (waits ? `\n  Your signature doesn't count for the others: ${here.why}. It waits for them as a draft.` : "")
    + (others.length ? `\n  It mentions ${others.join(", ")}, which stay private: others see the id, not the record.` : "");
};

export function registerWorkCommand(program: Command): void {
  program.command("work")
    .description("Work privately for a while, or share again. `hunch work private` starts it, `hunch work shared` ends it, `hunch work share <id>` shares one record.")
    .argument("[action]", "private | shared | share")
    .argument("[id]", "with share: the private record, or the design file, to share")
    .action(async (action: string | undefined, id: string | undefined) => {
      const root = findRoot();
      const fail = (m: string, code = 1): void => { console.error(`✗ ${m}`); process.exitCode = code; };
      let store: HunchStore | null = null;
      try {
        if (action === "private") {
          startWorkingPrivately(root);
          console.log("✓ Working privately in this clone and its worktrees. New records stay on this machine; what was already shared stays shared.\n  Back to shared: hunch work shared");
          return;
        }
        if (action === "shared") {
          store = new HunchStore(hunchPaths(root));
          if (!store.workingPrivately) return void console.log("✓ Already shared.");
          const person = await requirePerson("share new records again", "shared");
          if (!person.ok) return fail(person.message, EXIT_PERSON_REQUIRED);
          stopWorkingPrivately(root);
          const n = kept(store).length;
          console.log(`✓ New records are shared again. Nothing you recorded privately was published${n ? `: ${n} record${n === 1 ? " stays" : "s stay"} on this machine.\n  Share one on purpose: hunch work share <id>   (hunch work lists them)` : "."}`);
          return;
        }
        store = new HunchStore(hunchPaths(root));
        if (action === "share") {
          if (!id) return fail("name the record: hunch work share <id>");
          const person = await requirePerson("share a private record", id);
          if (!person.ok) return fail(person.message, EXIT_PERSON_REQUIRED);
          return void console.log(share(store, root, id));
        }
        if (action !== undefined) return fail("use: hunch work [private | shared | share <id>]");
        console.log(workLine(store, root) ?? "memory: shared (the default). Work privately: hunch work private");
        const list = kept(store);
        for (const r of list.slice(0, 30)) console.log(`  ${r.id}  ${r.text.slice(0, 90)}`);
        if (list.length > 30) console.log(`  and ${list.length - 30} more`);
      } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
      } finally { store?.close(); }
    });
}
