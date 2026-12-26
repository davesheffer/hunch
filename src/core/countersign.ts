/** Human countersign: turn agent testimony into a human-confirmed record.
 *
 *  A capture token proves an interview protocol was issued, not that a human answered
 *  (see capturetoken.ts), so agent-written decisions and corrections land as
 *  `agent_recorded` testimony. This is the pure record transform behind the human act
 *  that upgrades them — `hunch review --confirm <id>` (and, for a correction, the
 *  severity the human grants). It never changes a record's content or status: confirming
 *  a proposed decision is not shipping it. Pure (caller passes `now`) so it is testable. */
import type { Constraint, Decision } from "./types.js";
import type { MemoryRecord } from "./memoryEdit.js";
import { scanDecision, scanInstructionLike } from "./injectionScan.js";
import { isHumanConfirmed } from "./strictgate.js";
import { isImportedAdrDecision } from "./importReview.js";
import { TESTIMONY_CORRECTION_RATIONALE, VOUCHED_CORRECTION_RATIONALE } from "./correction.js";

/** Is this record agent testimony awaiting a human countersign? Token-aware ("+"-joined
 *  sources), and a record carrying a human signature is never testimony. */
export function isAgentTestimony(source: string | undefined): boolean {
  const tokens = (source ?? "").split("+");
  return tokens.includes("agent_recorded") && !tokens.includes("human_confirmed");
}

/** The exact command a HUMAN runs to countersign agent testimony (outside the agent
 *  channel). `private` targets the overlay home; `severity` grants a correction's authority. */
export function confirmCommand(id: string, opts: { private?: boolean; severity?: string } = {}): string {
  return `hunch review --confirm ${id}${opts.severity ? ` --severity ${opts.severity}` : ""}${opts.private ? " --private" : ""}`;
}

/** Replace the agent testimony tier with the human signature, keeping every other
 *  "+"-joined source token ("llm_draft+agent_recorded" → "llm_draft+human_confirmed"). */
export function withHumanSignature(source: string): string {
  const tokens = source.split("+").filter((t) => t && t !== "agent_recorded");
  if (!tokens.includes("human_confirmed")) tokens.push("human_confirmed");
  return tokens.join("+");
}

/** The inverse of `withHumanSignature`: drop the human signature and mark the record as
 *  agent testimony again ("llm_draft+human_confirmed" → "llm_draft+agent_recorded"). */
export function withoutHumanSignature(source: string): string {
  const tokens = source.split("+").filter((t) => t && t !== "human_confirmed");
  if (!tokens.includes("agent_recorded")) tokens.push("agent_recorded");
  return tokens.join("+");
}

/** Countersign a decision. Same tier + confidence the capture path grants a human-confirmed
 *  write; status, content, and tripwires are untouched (`hunch review --accept` is the path
 *  that ships a draft and arms its tripwires). */
export function countersignDecision(d: Decision, now: string): Decision {
  return {
    ...d,
    provenance: {
      ...d.provenance,
      source: withHumanSignature(d.provenance.source),
      confidence: Math.max(d.provenance.confidence ?? 0, 0.95),
      last_verified: now,
    },
  };
}

/** The testimony wording, with or without a note after it, is wrong once a person signed. */
const signedReason = (rationale: string): string => rationale.startsWith(TESTIMONY_CORRECTION_RATIONALE) ? VOUCHED_CORRECTION_RATIONALE + rationale.slice(TESTIMONY_CORRECTION_RATIONALE.length) : rationale;

/** Countersign a correction. `severity`, when given, is the authority the human grants
 *  (an unconfirmed "blocking" request was capped to "warning"); otherwise it is kept. */
export function countersignConstraint(c: Constraint, now: string, severity?: Constraint["severity"]): Constraint {
  return {
    ...c,
    severity: severity ?? c.severity,
    rationale: signedReason(c.rationale),
    provenance: {
      ...c.provenance,
      source: withHumanSignature(c.provenance.source),
      confidence: 1,
      last_verified: now,
    },
  };
}

/** Put a person's signature back on a record they edited themselves: same signature source,
 *  confidence and severity as before, on the new words. */
export function resign(kind: string, before: MemoryRecord, after: MemoryRecord): MemoryRecord {
  const provenance = { ...after.provenance, source: before.provenance.source, confidence: before.provenance.confidence };
  if (kind !== "constraint") return { ...after, provenance } as MemoryRecord;
  const rule = after as Constraint;
  return { ...rule, provenance, rationale: signedReason(rule.rationale) };
}

export interface BatchConfirm {
  ready: Array<{ id: string; kind: "decisions" | "constraints"; label: string; rec: Decision | Constraint }>;
  signed: string[];
  skipped: Array<{ id: string; why: string }>;
}

/** Sort a list of ids (one or more per line, # starts a comment) into what one approval can sign. */
export function planBatchConfirm(text: string, find: (kind: "decisions" | "constraints", id: string) => Decision | Constraint | undefined): BatchConfirm {
  const out: BatchConfirm = { ready: [], signed: [], skipped: [] };
  const ids = new Set(text.split(/\r?\n/).flatMap((line) => line.replace(/^\uFEFF/, "").replace(/#.*/, "").split(/[\s,]+/)).filter(Boolean));
  for (const id of ids) {
    const kind = id.startsWith("dec_") ? "decisions" : id.startsWith("con_") ? "constraints" : null;
    const rec = kind ? find(kind, id) : undefined;
    if (!kind || !rec) out.skipped.push({ id, why: "no such decision or rule here (add --private for private memory)" });
    else if (isHumanConfirmed(rec.provenance.source)) out.signed.push(id);
    else if (rec.status === "retired" || rec.status === "rejected" || rec.status === "superseded") out.skipped.push({ id, why: `it is ${rec.status}` });
    else if (kind === "decisions" && isImportedAdrDecision(rec as Decision)) out.skipped.push({ id, why: "an imported ADR is approved with hunch review --approve-import" });
    else if (scanInstructionLike("statement" in rec ? `${rec.statement} ${rec.rationale ?? ""}` : "").length || ("title" in rec && scanDecision(rec as Decision).length)) out.skipped.push({ id, why: "its text reads as instructions to an agent; read it, then hunch review --confirm it alone" });
    else out.ready.push({ id, kind, rec, label: "statement" in rec ? `[${rec.severity}] ${rec.statement}` : (rec as Decision).title });
  }
  return out;
}
