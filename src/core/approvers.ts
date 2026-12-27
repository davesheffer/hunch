/** Who in a team may sign: the optional `approvers` list in the project's committed settings.
 *
 *  Without a list everybody may, and nothing here says or records anything. With one, what counts
 *  for everyone is signed only by a person whose Git address is on it. An address in Git can be set
 *  to anything, so on a person's machine this guards against mistakes; `hunch check --base` compares
 *  a change with the list of the base branch, which the change itself cannot alter. */
import { withoutBom } from "./jsonc.js";
import { isHumanConfirmed } from "./strictgate.js";

/** `problem`: why (part of) the list can't be read. What can't be read lets nobody sign. */
export interface Approvers { list: string[]; problem?: string }

const ADDRESS = /^(?:\*@[^\s@*,;]+\.[^\s@*,;]+|[^\s@*,;]+@[^\s@*,;]+)$/;
/** One address or `*@company.com`, in the one spelling that is compared; null when it is neither. */
export function approverEntry(raw: unknown): string | null {
  const entry = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return ADDRESS.test(entry) ? entry : null;
}

const HOW = 'it has to look like "approvers": ["dana@example.com", "*@company.com"]';
/** The list in the text of a config.json (null: no such file). Null when there is none. */
export function approversIn(text: string | null): Approvers | null {
  if (text === null) return null;
  let config: unknown;
  // A file that can't be read may have held a list: then it lets nobody sign.
  try { config = JSON.parse(withoutBom(text)); }
  catch { return /"approvers?"/i.test(text) ? { list: [], problem: ".hunch/config.json can't be read, and it names approvers" } : null; }
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  if (!("approvers" in config)) {
    const meant = Object.keys(config).find((key) => /^approvers?$/i.test(key));
    return meant ? { list: [], problem: `.hunch/config.json has "${meant}", but the setting is called "approvers"` } : null;
  }
  const raw = (config as { approvers: unknown }).approvers;
  if (!Array.isArray(raw) || !raw.length) return { list: [], problem: `"approvers" in .hunch/config.json names nobody; ${HOW}` };
  const list = [...new Set(raw.map(approverEntry).filter((e): e is string => e !== null))];
  const bad = raw.filter((e) => approverEntry(e) === null);
  return { list, ...(bad.length ? { problem: `"approvers" in .hunch/config.json has ${bad.map((b) => JSON.stringify(b)).join(", ")}; ${HOW}` } : {}) };
}

export function mayApprove(approvers: Approvers | null, email: string | null | undefined): boolean {
  if (!approvers) return true;
  const me = (email ?? "").trim().toLowerCase();
  return !!approverEntry(me) && !me.startsWith("*") && approvers.list.some((e) => (e.startsWith("*") ? me.endsWith(e.slice(1)) : e === me));
}

const NAMED = 3;
/** "dana@example.com, lior@example.com or anyone at company.com" */
export function whoApproves({ list }: Approvers): string {
  const names = list.map((e) => (e.startsWith("*@") ? `anyone at ${e.slice(2)}` : e));
  const shown = names.length > NAMED ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} or ${shown.at(-1)}` : shown[0] ?? "nobody";
}

/** Why this person can't sign, in one sentence without its full stop. */
export function notAnApprover(approvers: Approvers, email: string): string {
  if (!approvers.list.length) return `nobody can sign for this project until its list of approvers is mended: ${approvers.problem}`;
  return `${whoApproves(approvers)} ${approvers.list.length === 1 ? "signs" : "sign"} for this project, and Git here ${email ? `says ${email}` : "knows no e-mail address"}`;
}

// ---- who signed, kept with the record ---------------------------------------

const MARK = /^signed-off-by: (\S+) (\d{4}-\d\d-\d\dT\S+)$/;
/** Whether an evidence line is the name of who signed, and no evidence about the record itself. */
export const isSignoffMark = (line: string): boolean => MARK.test(line);
type Signable = { provenance: { source: string; evidence: string[] }; status?: string; valid_to?: string | null };

/** Who last signed off what this record says, when the project had a list then. */
export function signedOffBy(rec: { provenance: { evidence: readonly string[] } }): { email: string; at: string } | null {
  // Two people signing on two branches leave two lines: the later one counts.
  return rec.provenance.evidence.map((e) => MARK.exec(e)).filter((m) => m !== null)
    .map((m) => ({ email: m[1]!, at: m[2]! })).sort((a, b) => a.at.localeCompare(b.at)).at(-1) ?? null;
}
export const withoutSignoffMark = (evidence: readonly string[]): string[] => evidence.filter((e) => !isSignoffMark(e));

let signing: { email: string; at: string } | null = null;
/** From here on this process writes for a person who proved to be `email` and is on the list. */
export function signAs(email: string | null): void { signing = email ? { email, at: new Date().toISOString() } : null; }
/** The same for one piece of work of a process that goes on. */
export function signingAs<T>(email: string | null, work: () => T): T {
  const before = signing;
  signAs(email);
  try { return work(); } finally { signing = before; }
}

/** The store passes every record through this: what is signed, or closed, gets the name. */
export function withSignoffMark<R>(kind: string, record: R): R {
  if (!signing || (kind !== "constraints" && kind !== "decisions")) return record;
  const rec = record as R & Signable, kept = withoutSignoffMark(rec.provenance.evidence ?? []);
  const closed = !!rec.valid_to || /^(?:retired|rejected|superseded)$/.test(rec.status ?? "");
  if (closed || isHumanConfirmed(rec.provenance.source)) kept.push(`signed-off-by: ${signing.email} ${signing.at}`);
  return { ...rec, provenance: { ...rec.provenance, evidence: kept } };
}
