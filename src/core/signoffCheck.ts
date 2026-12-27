/** What a change does that only an approver of the project may do, and whether one did.
 *
 *  The list of the BASE branch counts, so a change can't write itself in. The name comes from the
 *  record, or from the commit where there is no record to hold one (a deleted rule, a policy, the
 *  list itself). Both are only as true as Git: this shows who said they signed. */
import type { DiffStatus, RuleFileChange } from "../extractors/diff.js";
import { approversIn, mayApprove, signedOffBy, whoApproves } from "./approvers.js";
import { effectiveForbids } from "./constraintmatch.js";
import { loosened, parseRecord, signedParts, type OnlyMoved } from "./ruleChanges.js";
import { isHumanConfirmed, isStrictBlocker } from "./strictgate.js";
import { isInForce } from "./topics.js";
import type { Constraint, Decision } from "./types.js";

/** `fails`: a rule that blocks, or the list itself. Anything else is worth a look. */
export interface SignoffProblem { id: string; text: string; statement: string; fails: boolean }

/** Whether a rule holds because somebody signed it, or stops work as if somebody had. */
const counts = (c: Constraint | null): boolean => !!c && c.status !== "draft" && c.status !== "retired" && !c.valid_to && (isHumanConfirmed(c.provenance.source) || isStrictBlocker(c, false));
const terms = (c: Constraint): string => JSON.stringify([c.statement, c.severity, effectiveForbids(c), isHumanConfirmed(c.provenance.source)]);
const sameScope = (was: readonly string[], now: readonly string[], moved: OnlyMoved): boolean =>
  was.length === now.length && was.every((g) => now.includes(g) || moved(g, now));

/** The name on the record, if this change put it there. */
function newName(was: Constraint | Decision | null, now: Constraint | Decision): string | null {
  const name = signedOffBy(now), before = was && signedOffBy(was);
  return name && !(before && before.email === name.email && before.at === name.at) ? name.email : null;
}

interface Policy { id?: string; statement?: string; state?: string; severity?: string; revision?: unknown; assertion?: unknown; scope?: unknown }
const policy = (text: string): Policy | null => { try { return JSON.parse(text) as Policy; } catch { return null; } };
const active = (p: Policy | null): boolean => !!p?.state?.startsWith("active_");

export function judgeSignoffs(gate: Pick<DiffStatus, "rules" | "decisions" | "policies" | "signoffs"> | undefined, moved: OnlyMoved): SignoffProblem[] {
  const facts = gate?.signoffs?.();
  const approvers = facts ? approversIn(facts.config.base) : null;
  if (!facts || !approvers) return [];
  const ask = approvers.list.length ? `Ask ${whoApproves(approvers)}` : "The list on the base branch can't be read, so nobody can yet";
  const out: SignoffProblem[] = [];
  /** `who`: null when nobody is named. `then`: what an approver does about it. */
  const judge = (id: string, does: string, who: string | null, statement: string, fails: boolean, then: string): void => {
    if (mayApprove(approvers, who) && who) return;
const text = who ? `${who}, who isn't on the list, ${does} in this change` : `This change ${does} and names nobody who signed that off`;
    out.push({ id, statement, fails, text: `${text}. ${ask}: ${then}` });
  };
  const file = (f: RuleFileChange): string => f.name.replace(/\.json$/, "");
  const of = (kind: "constraints" | "decisions" | "policies", changed: readonly RuleFileChange[] | undefined): RuleFileChange[] =>
    [...(changed ?? []).filter((f) => f.touched), ...facts.added.filter((f) => f.kind === kind)];

  for (const f of of("constraints", gate!.rules)) {
    const was = f.base.trim() ? parseRecord("constraints", f.base, f.version) : null, now = f.head.trim() ? parseRecord("constraints", f.head, f.version) : null;
    const before = counts(was), after = counts(now);
    if (!before && !after) continue;
    if (before && after && terms(was!) === terms(now!) && sameScope(was!.scope, now!.scope, moved)) continue;
    const how = !before ? "signs a rule" : !now ? "removes a signed rule" : !after ? now.status === "retired" || now.valid_to ? "retires a signed rule" : "takes a rule out of force" : `${loosened(was!, now, moved) ? "loosens or rewords" : "changes"} a signed rule`;
    const fails = [before && was, after && now].some((c) => !!c && c.severity === "blocking");
    judge(file(f), how, now ? newName(was, now) : facts.lastBy(`constraints/${f.name}`), (now ?? was)!.statement, fails, after ? `hunch review --confirm ${file(f)}` : "it takes a commit of theirs");
  }
  for (const f of of("decisions", gate!.decisions)) {
    const was = f.base.trim() ? parseRecord("decisions", f.base, f.version) : null, now = f.head.trim() ? parseRecord("decisions", f.head, f.version) : null;
    const parts = (d: Decision | null): string => JSON.stringify(d && isInForce(d) ? signedParts(d) : []);
    if (parts(was) === parts(now)) continue;
    judge(file(f), "alters what a signed decision blocks", now ? newName(was, now) : facts.lastBy(`decisions/${f.name}`), (now ?? was)!.title, false, now ? `hunch review --confirm ${file(f)}` : "it takes a commit of theirs");
  }
  for (const f of of("policies", gate!.policies)) {
    const was = policy(f.base), now = policy(f.head);
    if (!active(was) && !active(now)) continue;
    const what = (p: Policy | null): string => JSON.stringify(p ? [p.state, p.severity, p.assertion, p.scope] : null);
    if (what(was) === what(now)) continue;
    judge(file(f), active(was) ? "changes or ends an active policy" : "turns a policy on", facts.lastBy(`policies/${f.name}`), (now ?? was)!.statement ?? "", [was, now].some((p) => p?.state === "active_blocking"), "it takes a commit of theirs");
  }

  const list = (text: string | null): string => JSON.stringify(approversIn(text));
  if (list(facts.config.start) !== list(facts.config.head)) {
    const by = facts.configCommits.filter((c) => list(c.before) !== list(c.after)).map((c) => c.by.toLowerCase());
    const stranger = by.length ? by.find((who) => !mayApprove(approvers, who)) : null;
    // A list nobody can read can't be mended by anybody on it: that is for the reviewers to see.
    if (stranger !== undefined) judge(".hunch/config.json", "changes who may sign", stranger, "", approvers.list.length > 0, "it takes a commit of theirs");
  }
  return out;
}
